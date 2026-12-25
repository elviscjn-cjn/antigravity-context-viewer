(function (rootScope) {
  'use strict';

  const COMPOSER_DRAFTS_I18N = {
    'zh-CN': {
      restoreLabel: '恢复上次未发送草稿',
      charCount: '{count} 字',
      ageJustNow: '刚刚',
      ageMinutes: '{n} 分钟前',
      ageHours: '{n} 小时前',
      ageDays: '{n} 天前',
      btnRestore: '恢复',
      btnPreview: '预览',
      btnHidePreview: '收起',
      btnDiscard: '丢弃',
      restoredToast: '已恢复未发送草稿',
      discardedToast: '已丢弃草稿',
      clearedAllToast: '已清空全部草稿',
      clearFailedToast: '未能清空所有草稿，请重试',
      fileSelectAll: '全选',
      fileCount: '{n} 个附件',
      fileSkipped: '部分附件未备份，请检查文件类型和可用容量。',
      fileConfirm: '选择要重新附加的文件。恢复不会发送消息。',
      fileRestore: '恢复并重新附加',
      fileTextOnly: '仅恢复文字',
      fileCancel: '取消',
      fileFailed: '未能重新附加。请检查已有附件、保存目录和输入框，或仅恢复文字。',
      fileCheck: '请在发送前核对输入框中的附件。',
      writeFailedToast: '草稿未能保存或删除，请检查保存目录后重试。',
      restoreSkippedNonEmpty: '输入框已有内容，未覆盖当前文字'
    },
    'zh-TW': {
      restoreLabel: '恢復上次未發送草稿',
      charCount: '{count} 字',
      ageJustNow: '剛剛',
      ageMinutes: '{n} 分鐘前',
      ageHours: '{n} 小時前',
      ageDays: '{n} 天前',
      btnRestore: '恢復',
      btnPreview: '預覽',
      btnHidePreview: '收起',
      btnDiscard: '捨棄',
      restoredToast: '已恢復未發送草稿',
      discardedToast: '已捨棄草稿',
      clearedAllToast: '已清空全部草稿',
      clearFailedToast: '無法清空所有草稿，請重試',
      fileSelectAll: '全選',
      fileCount: '{n} 個附件',
      fileSkipped: '部分附件未備份，請檢查檔案類型和可用容量。',
      fileConfirm: '要將下列備份重新附加到目前輸入框嗎？請核對檔案，復原操作不會傳送訊息。',
      fileRestore: '復原並重新附加',
      fileTextOnly: '僅復原文字',
      fileCancel: '取消',
      fileFailed: '無法重新附加。請檢查已有附件、儲存目錄與輸入框，或僅復原文字。',
      fileCheck: '傳送前請核對輸入框中的附件。',
      writeFailedToast: '無法儲存或刪除草稿，請檢查儲存目錄後重試。',
      restoreSkippedNonEmpty: '輸入框已有內容，未覆蓋目前文字'
    },
    en: {
      restoreLabel: 'Restore unsent draft',
      charCount: '{count} chars',
      ageJustNow: 'just now',
      ageMinutes: '{n}m ago',
      ageHours: '{n}h ago',
      ageDays: '{n}d ago',
      btnRestore: 'Restore',
      btnPreview: 'Preview',
      btnHidePreview: 'Hide',
      btnDiscard: 'Discard',
      restoredToast: 'Unsent draft restored',
      discardedToast: 'Draft discarded',
      clearedAllToast: 'All drafts cleared',
      clearFailedToast: 'Unable to clear all drafts. Please try again.',
      fileSelectAll: 'Select all',
      fileCount: '{n} files',
      fileSkipped: 'Some files were skipped. Check file types and limits.',
      fileConfirm: 'Reattach these backups to this composer? Check the files first. This will not send a message.',
      fileRestore: 'Restore with files',
      fileTextOnly: 'Text only',
      fileCancel: 'Cancel',
      fileFailed: 'Could not reattach. Check existing files, the folder and the composer, or restore text only.',
      fileCheck: 'Check the attachments in the composer before sending.',
      writeFailedToast: 'Could not save or remove the draft. Check the drafts folder and try again.',
      restoreSkippedNonEmpty: 'The composer already contains text. Your input was preserved.'
    }
  };

  const LOCAL_CACHE_KEY = 'ag_composer_drafts_cache_v1';
  const DRAFTS_CHANGED_EVENT = 'ag:composer-drafts-changed';
  const DRAFTS_WILL_RECLAIM_EVENT = 'ag:composer-drafts-will-reclaim';
  const DEFAULT_DEBOUNCE_MS = 600;
  const DEFAULT_DRAFT_POLICY = Object.freeze({ autoSaveSeconds: 15, maxAgeDays: 7, maxEntries: 40, maxMiB: 256, includeAttachments: false });
  function normalizeDraftPolicy(raw = {}) {
    const p = raw || {};
    const number = (key, max) => Number.isInteger(p[key]) && p[key] > 0 && p[key] <= max ? p[key] : DEFAULT_DRAFT_POLICY[key];
    return {
      autoSaveSeconds: [5, 15, 30, 60, 120].includes(p.autoSaveSeconds) ? p.autoSaveSeconds : DEFAULT_DRAFT_POLICY.autoSaveSeconds,
      maxAgeDays: number('maxAgeDays', 90), maxEntries: number('maxEntries', 200), maxMiB: number('maxMiB', 4096),
      includeAttachments: p.includeAttachments === true
    };
  }
  const MAX_DRAFT_BYTES = 100 * 1024;
  const MAX_DRAFT_ENTRIES = 40;
  const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
  const SEND_PENDING_WINDOW_MS = 6000;
  const SEND_PENDING_CHECK_DELAYS_MS = Object.freeze([160, 600, 1800]);
  const IN_FLIGHT_NEW_CHAT_WINDOW_MS = 8000;
  const IN_FLIGHT_NEW_CHAT_CHECK_DELAYS_MS = Object.freeze([30, 120, 350, 900, 2200, 5000, IN_FLIGHT_NEW_CHAT_WINDOW_MS + 50]);
  const FIRST_TURN_RECONCILE_WINDOW_MS = 15000;
  const FIRST_TURN_RECONCILE_DELAYS_MS = Object.freeze([250, 800, 2000, 4500, 8000, 12000, FIRST_TURN_RECONCILE_WINDOW_MS + 50]);
  const SCOPE_PENDING_FALLBACK_MS = 1600;
  const SCOPE_ALIGN_CHECK_DELAYS_MS = Object.freeze([0, 30, 100, 260, 650, 1200, SCOPE_PENDING_FALLBACK_MS + 50]);
  const RECENT_SUBMIT_FINGERPRINT_TTL_MS = 10 * 60 * 1000;
  const RECENT_SUBMIT_FINGERPRINT_MAX = 64;
  const HOST_NATIVE_MAX_FILE_BYTES = 20 * 1024 * 1024;
  const HOST_NATIVE_DECIMAL_MAX_FILE_BYTES = 20 * 1000 * 1000;
  const FILE_ACCEPT_WAIT_MS = 380;
  const FILE_ACCEPT_SETTLE_MS = 60;
  const FILE_ACCEPT_FULL_SETTLE_MS = 20;
  const PROGRAMMATIC_SUBMIT_COOLDOWN_MS = 10000;

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SEARCH_LABEL_RE = /search|\u641c\u7d22|\u641c\u5c0b|\u67e5\u627e/i;
  const SEND_BTN_WHITELIST_TESTIDS = new Set([
    'send-button',
    'chat-composer-send',
    'chat-composer-stop-and-send'
  ]);
  const STOP_OR_CANCEL_ONLY_RE = /\b(?:stop|cancel|abort)\b|\u505c\u6b62|\u53d6\u6d88/i;
  const HAS_SEND_WORD_RE = /\b(?:send|submit)\b|\u53d1\u9001|\u767c\u9001|\u63d0\u4ea4/i;
  const NON_REAL_PROJECT_KEYS = new Set([
    'outside-of-project',
    'standalone',
    'magic-workspace',
    'magicworkspace',
    'none',
    'default'
  ]);
  const GENERIC_PROJECT_TRIGGER_LABEL_RE = /^(?:select project|choose project|no project|project|standalone|none|default|\u9009\u62e9\u9879\u76ee|\u9078\u64c7\u5c08\u6848|\u4e0d\u4f7f\u7528\u9879\u76ee|\u4e0d\u4f7f\u7528\u5c08\u6848|\u65e0\u9879\u76ee|\u7121\u5c08\u6848)$/i;
  const USER_MSG_BUBBLE_SELECTOR = '[data-testid="user-message"], [data-testid="user-input-step"], [data-testid="user-message-bubble"], [data-testid="user-message-content"], [data-message-author-role="user"], [data-bubble-side="user"]';
  const EXPLICIT_CONVERSATION_NAV_SELECTOR = 'a[href], [data-cascade-id], [data-session-id], [data-testid="new-conversation-button"]';
  const SIDEBAR_NON_NAV_CONTROL_SELECTOR = '[data-testid="project-header"], [data-project-card], [data-project-label], [aria-expanded], [aria-haspopup]';
  const CONVERSATION_NAV_TARGET_SELECTOR = '[role="link"], .left-nav-item, [data-testid*="conversation-item"], [data-testid*="session-item"], [data-testid*="history-item"]';
  const SIDEBAR_SESSION_LIST_SELECTOR = '[data-sidebar-section-drop-id], [data-testid="conversation-list-sidebar"], [data-testid*="conversation-list"]';
  const SIDEBAR_INTERACTIVE_ROW_SELECTOR = 'button, a, [role="button"], [role="listitem"], [role="treeitem"], [role="option"], .left-nav-item, .cursor-pointer';
  const SIDEBAR_UTILITY_CONTROL_RE = /\b(?:filter|search|menu|more|sort|collapse|expand|toggle|pin|unpin|rename|delete|archive|settings?|options?|actions?|close)\b|\u641c\u7d22|\u641c\u5c0b|\u7b5b\u9009|\u7be9\u9078|\u8fc7\u6ee4|\u904e\u6ffe|\u83dc\u5355|\u9078\u55ae|\u66f4\u591a|\u6392\u5e8f|\u6298\u53e0|\u5c55\u5f00|\u5c55\u958b|\u6536\u8d77|\u8bbe\u7f6e|\u8a2d\u5b9a/i;
  const SEND_BTN_EXCLUDE_RE = /\b(?:stop|cancel|abort|attach|upload|add\s+file|mic|voice|dictat|record|audio|close|remove|delete|clear|discard|edit|copy|retry|regenerate)\b|\u505c\u6b62|\u53d6\u6d88|\u9644\u4ef6|\u4e0a\u4f20|\u4e0a\u50b3|\u8bed\u97f3|\u8a9e\u97f3|\u9ea6\u514b\u98ce|\u9ea5\u514b\u98a8|\u5f55\u97f3|\u9304\u97f3|\u5220\u9664|\u522a\u9664|\u6e05\u7a7a|\u4e22\u5f03|\u6368\u68c4|\u5173\u95ed|\u95dc\u9589/i;
  const SEND_BTN_LABEL_RE = /^(?:send(?:\s+(?:message|prompt|chat|now))?(?:\s*\([^)]{0,24}\))?|submit(?:\s+(?:message|prompt))?(?:\s*\([^)]{0,24}\))?|\u53d1\u9001(?:\u6d88\u606f|\u63d0\u793a\u8bcd)?(?:\s*[\(\uff08][^\)\uff09]{0,24}[\)\uff09])?|\u767c\u9001(?:\u8a0a\u606f|\u6d88\u606f)?(?:\s*[\(\uff08][^\)\uff09]{0,24}[\)\uff09])?|\u63d0\u4ea4(?:\s*[\(\uff08][^\)\uff09]{0,24}[\)\uff09])?)$/i;
  const TOOL_CARD_TESTID_RE = /(?:ask[-_]?question|question[-_]?card|multi[-_]?choice|choice[-_]?card|poll|quiz|approval|permission|tool[-_]?card|tool[-_]?call|tool[-_]?use|mcp[-_]?tool)/i;
  const MAIN_COMPOSER_CHROME_RE = /\b(?:claude|gemini|gpt|opus|sonnet|haiku|flash|planning|fast|auto)\b/i;
  const COMPOSER_OVERLAP_BAR_SELECTOR = '#ag-cm-turn-footer, .ag-cm-turn-footer, [data-ag-np-bar], #ag-composer-status-bar, #composer-status-bar, .ag-csb-pane-clone, [data-ag-composer-overlay]';
  const VOICE_BUTTON_SELECTOR = 'button, [role="button"]';
  const VOICE_ATTRS = ['aria-label', 'title', 'data-testid'];
  const VOICE_LABEL_RE = /voice|dictat|mic|record|\u8BED\u97F3|\u9EA6\u514B\u98CE|\u5F55\u97F3|\u542C\u5199/i;
  const VOICE_STOP_LABEL_RE = /stop.*(?:record|dictat|listening|voice)|\u505C\u6B62.*(?:\u8BED\u97F3|\u5F55\u97F3|\u542C\u5199)/i;

  function getTypingPredictorApi() {
    try {
      if (rootScope && rootScope.AGTypingPredictor && typeof rootScope.AGTypingPredictor === 'object') {
        return rootScope.AGTypingPredictor;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AGTypingPredictor && typeof globalThis.AGTypingPredictor === 'object') {
        return globalThis.AGTypingPredictor;
      }
    } catch { }
    return null;
  }

  function markDraftPluginNode(node) {
    if (!node) return node;
    if (typeof markPluginOwnedNode === 'function') {
      try { markPluginOwnedNode(node); } catch { }
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') {
      try { globalThis.__AG_MARK_PLUGIN_NODE__(node); } catch { }
    }
    try {
      if (node.getAttribute?.('data-ag-plugin-i18n') !== 'true') {
        node.setAttribute?.('data-ag-plugin-i18n', 'true');
      }
    } catch { }
    try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    return node;
  }

  function createFallbackVoiceGuard() {
    const sessions = new WeakSet();
    const resolveComposer = (node) => {
      const direct = node?.closest?.('.surface-composer, [data-testid="agent-input-box"]');
      if (direct) return direct;
      const form = node?.closest?.('form');
      if (form && !form.querySelector?.('[data-testid="conversation-view"], [data-testid="message-list"]')) {
        return form;
      }
      return node || null;
    };
    const isVoiceBtn = (btn) => Boolean(btn && VOICE_ATTRS.some((attr) => VOICE_LABEL_RE.test(btn.getAttribute?.(attr) || '')));
    return {
      press(target) {
        const el = target?.nodeType === 1 ? target : target?.parentElement;
        const button = el?.closest?.(VOICE_BUTTON_SELECTOR);
        const composer = isVoiceBtn(button) ? resolveComposer(button) : null;
        if (composer) sessions.add(composer);
        return composer;
      },
      resume(target) {
        const composer = resolveComposer(target?.nodeType === 1 ? target : target?.parentElement);
        if (composer) sessions.delete(composer);
      },
      active(editor) {
        const composer = resolveComposer(editor);
        if (!composer) return false;
        if (sessions.has(composer)) return true;
        for (const button of composer.querySelectorAll?.(VOICE_BUTTON_SELECTOR) || []) {
          if (!isVoiceBtn(button)) continue;
          if (
            button.getAttribute?.('aria-pressed') === 'true'
            || /^(recording|active|listening)$/i.test(String(button.getAttribute?.('data-state') || ''))
            || VOICE_ATTRS.some((attr) => VOICE_STOP_LABEL_RE.test(String(button.getAttribute?.(attr) || '')))
          ) {
            return true;
          }
        }
        return false;
      },
      observe(observer, editor) {
        const composer = resolveComposer(editor);
        if (composer && composer !== editor && typeof observer?.observe === 'function') {
          try {
            observer.observe(composer, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeFilter: ['aria-pressed', 'data-state', ...VOICE_ATTRS]
            });
          } catch { }
        }
      }
    };
  }

  function getDraftsCopy(lang) {
    const norm = typeof lang === 'string' && lang ? lang : 'zh-CN';
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, COMPOSER_DRAFTS_I18N, 'composerDrafts');
    }
    return Object.prototype.hasOwnProperty.call(COMPOSER_DRAFTS_I18N, norm)
      ? COMPOSER_DRAFTS_I18N[norm]
      : COMPOSER_DRAFTS_I18N.en;
  }

  function formatTpl(tpl, vars) {
    let out = String(tpl || '');
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v ?? ''));
      }
    }
    return out;
  }

  const UTF8_ENCODER = typeof TextEncoder === 'function' ? new TextEncoder() : null;

  function utf8ByteLength(str) {
    const s = String(str || '');
    if (UTF8_ENCODER) {
      return UTF8_ENCODER.encode(s).length;
    }
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code <= 0x7f) bytes += 1;
      else if (code <= 0x7ff) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    }
    return bytes;
  }

  function clampDraftTextUtf8(rawText, maxBytes = MAX_DRAFT_BYTES) {
    const str = String(rawText || '').replace(/\r\n?/g, '\n');
    const limit = Math.max(1, Number(maxBytes) || MAX_DRAFT_BYTES);
    if (utf8ByteLength(str) <= limit) return { text: str, truncated: false };
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (utf8ByteLength(str.slice(0, mid)) <= limit) lo = mid;
      else hi = mid - 1;
    }
    let end = lo;
    if (end > 0) {
      const lastCode = str.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1;
    }
    return { text: str.slice(0, end), truncated: true };
  }

  const FORBIDDEN_SCOPE_KEYS = new Set([
    '__proto__',
    'constructor',
    'prototype'
  ]);

  function isForbiddenScopeKey(key) {
    if (!key || typeof key !== 'string') return true;
    if (FORBIDDEN_SCOPE_KEYS.has(key) || FORBIDDEN_SCOPE_KEYS.has(key.toLowerCase())) return true;
    return key in Object.prototype;
  }

  function createSafeCacheMap() {
    return Object.create(null);
  }

  function getOwnCacheEntry(map, key) {
    if (!map || typeof map !== 'object' || isForbiddenScopeKey(key)) return null;
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  }

  function normalizeStrictScopeKey(rawKey) {
    if (typeof rawKey !== 'string') return '';
    const s = rawKey.replace(/[\x00-\x1f\x7f]/g, '').trim();
    if (!s || s.length > 160) return '';
    if (s.includes('..') || s.includes('\\')) return '';
    if (isForbiddenScopeKey(s)) return '';
    if (UUID_RE.test(s)) return s.toLowerCase();
    if (!/^[a-zA-Z0-9._:@/-]+$/.test(s)) return '';
    return s;
  }

  function normalizeScopeKey(rawScope, fallbackProjectId = 'default') {
    const strict = normalizeStrictScopeKey(rawScope);
    if (strict && strict !== 'default') return strict;
    const project = typeof fallbackProjectId === 'string' ? fallbackProjectId.trim() : '';
    if (isForbiddenScopeKey(project)) return 'draft:new:default';
    if (/^[a-zA-Z0-9._@-]{1,96}$/.test(project) && !project.includes('..')) return 'draft:new:' + project;

    let hash = 0xcbf29ce484222325n;
    for (let i = 0; i < project.length; i++) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(project.charCodeAt(i))) * 0x100000001b3n);
    }
    return 'draft:new:project:' + hash.toString(16);
  }

  function editorProjectId(editor) {
    const owner = editor?.closest?.('[data-project-id], [data-workspace-id], [data-workspace-path], [data-project-path], [data-workspace-uri]');
    if (!owner) return '';
    for (const attr of ['data-project-id', 'data-workspace-id', 'data-workspace-path', 'data-project-path', 'data-workspace-uri']) {
      const value = owner.getAttribute?.(attr)?.trim();
      if (value) return value;
    }
    return '';
  }

  function isNonRealProjectId(val) {
    const s = String(val || '').trim().toLowerCase();
    return !s || NON_REAL_PROJECT_KEYS.has(s);
  }

  function unwrapSearchParamString(raw) {
    if (raw == null || typeof raw !== 'string') return '';
    let val = raw.trim();
    for (let i = 0; i < 2; i++) {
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

  function normalizeRouteProjectSentinel(raw) {
    const val = unwrapSearchParamString(raw);
    if (!val) return '';
    const lower = val.toLowerCase();
    if (lower === 'standalone' || lower === 'outside-of-project') return 'outside-of-project';
    if (lower === 'magicworkspace' || lower === 'magic-workspace') return 'magic-workspace';
    if (lower === 'none') return 'none';
    return val;
  }

  function extractProjectFromSearch(searchSource) {
    if (searchSource == null) return '';
    if (typeof searchSource === 'string') {
      const str = searchSource.trim();
      if (!str) return '';
      try {
        const params = new URLSearchParams(str.startsWith('?') ? str.slice(1) : str);
        const proj = normalizeRouteProjectSentinel(params.get('project'));
        if (proj) return proj;
        const sec = normalizeRouteProjectSentinel(params.get('section'));
        if (sec) return sec;
      } catch { }
      return '';
    }
    if (typeof searchSource === 'object') {
      const proj = normalizeRouteProjectSentinel(searchSource.project);
      if (proj) return proj;
      const sec = normalizeRouteProjectSentinel(searchSource.section);
      if (sec) return sec;
    }
    return '';
  }

  function readProjectFromRouterLoc(loc) {
    if (!loc || typeof loc !== 'object') return '';
    if (loc.search !== undefined && loc.search !== null) {
      const fromSearch = extractProjectFromSearch(loc.search);
      if (fromSearch) return fromSearch;
    }
    if (typeof loc.searchStr === 'string' && loc.searchStr) {
      const fromStr = extractProjectFromSearch(loc.searchStr);
      if (fromStr) return fromStr;
    }
    if (typeof loc.href === 'string' && loc.href.includes('?')) {
      const qIdx = loc.href.indexOf('?');
      const hashIdx = loc.href.indexOf('#', qIdx);
      const qs = hashIdx >= 0 ? loc.href.slice(qIdx, hashIdx) : loc.href.slice(qIdx);
      const fromHref = extractProjectFromSearch(qs);
      if (fromHref) return fromHref;
    }
    return '';
  }

  function isConversationRouterPathname(pathname) {
    const p = String(pathname || '').trim();
    return /^\/c\/[^/?#]+/i.test(p);
  }

  function getLiveRouterLocation(win) {
    try {
      const router = win?.__TSR_ROUTER__;
      if (!router || typeof router !== 'object') return null;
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
      return null;
    } catch {
      return null;
    }
  }

  function getLiveRouterSearchString(routerLoc, fallbackSearch = '') {
    if (!routerLoc || typeof routerLoc !== 'object') return String(fallbackSearch || '');
    if (typeof routerLoc.searchStr === 'string') return routerLoc.searchStr;
    if (routerLoc.search && typeof routerLoc.search === 'object') {
      try {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(routerLoc.search)) {
          if (v === undefined || v === null) continue;
          params.set(k, typeof v === 'string' ? v : JSON.stringify(v));
        }
        const serialized = params.toString();
        return serialized ? `?${serialized}` : '';
      } catch {
        return '';
      }
    }
    if (typeof routerLoc.search === 'string') {
      const s = routerLoc.search.trim();
      return s ? (s.startsWith('?') ? s : `?${s}`) : '';
    }
    if (typeof routerLoc.href === 'string') {
      const qIdx = routerLoc.href.indexOf('?');
      if (qIdx < 0) return '';
      const hashIdx = routerLoc.href.indexOf('#', qIdx);
      return hashIdx >= 0 ? routerLoc.href.slice(qIdx, hashIdx) : routerLoc.href.slice(qIdx);
    }
    return String(fallbackSearch || '');
  }

  function readLiveRouterHomeProject(win) {
    try {
      const router = win?.__TSR_ROUTER__;
      if (!router || typeof router !== 'object') return { hasRouterHomeState: false, project: '' };
      const st = (router.state && typeof router.state === 'object') ? router.state : null;
      const candidates = [
        router.pendingBuiltLocation,
        st?.pendingBuiltLocation,
        st?.pendingLocation,
        st?.location,
        st?.resolvedLocation
      ].filter((loc) => loc && typeof loc === 'object');
      for (const loc of candidates) {
        const proj = readProjectFromRouterLoc(loc);
        if (proj) return { hasRouterHomeState: true, project: proj };
        const hasSearchField = loc.search !== undefined || typeof loc.searchStr === 'string' || typeof loc.href === 'string';
        if (hasSearchField && !isConversationRouterPathname(loc.pathname)) {
          return { hasRouterHomeState: true, project: '' };
        }
      }
    } catch { }
    return { hasRouterHomeState: false, project: '' };
  }

  function findProjectSelectorTrigger(doc, editorEl) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const scopeRoots = [];
    const pane = editorEl?.closest?.('[data-pane-id], .agy-home, [data-testid="conversation-view"]');
    if (pane) scopeRoots.push(pane);
    const splitPanes = pane ? collectSplitPaneContainers(doc) : [];
    const restrictToOwnPane = Boolean(pane && splitPanes.length >= 2);
    if (!restrictToOwnPane) scopeRoots.push(doc);
    for (const root of scopeRoots) {
      let nodes = [];
      try {
        nodes = Array.from(root.querySelectorAll?.('[data-testid="project-selector-trigger"]') || []);
      } catch { nodes = []; }
      if (!nodes.length) continue;
      const connected = nodes.filter((n) => n && n.isConnected !== false);
      if (!connected.length) continue;
      const visibleWithAttr = connected.filter((n) => n.getAttribute?.('data-project-selection') != null && isVisibleComposerNode(n));
      if (visibleWithAttr.length) return visibleWithAttr[0];
      const withAttr = connected.filter((n) => n.getAttribute?.('data-project-selection') != null);
      if (withAttr.length) return withAttr[0];
      const visible = connected.filter((n) => isVisibleComposerNode(n));
      if (visible.length) return visible[0];
    }
    return null;
  }

  function readTriggerExplicitProjectId(trigger) {
    if (!trigger) return '';
    for (const attr of ['data-project-id', 'data-workspace-id', 'data-pseudo-project', 'data-workspace-path', 'data-project-path', 'data-workspace-uri']) {
      const val = unwrapSearchParamString(trigger.getAttribute?.(attr));
      if (val) return val;
    }
    return editorProjectId(trigger);
  }

  function readTriggerDisplayLabel(trigger) {
    if (!trigger) return '';
    try {
      const trunc = trigger.querySelector?.('.truncate');
      const txt = String(trunc?.textContent || trigger.textContent || '').trim();
      if (txt) return txt;
      const aria = String(trigger.getAttribute?.('aria-label') || '').trim();
      if (aria) return aria;
    } catch { }
    return '';
  }

  function readProjectTriggerSelection(trigger) {
    if (!trigger) return '';
    const own = String(trigger.getAttribute?.('data-project-selection') || '').trim();
    if (own) return own;
    try {
      const child = trigger.querySelector?.('[data-project-selection]');
      const childVal = String(child?.getAttribute?.('data-project-selection') || '').trim();
      if (childVal) return childVal;
      const ancestor = trigger.closest?.('[data-project-selection]');
      const ancVal = String(ancestor?.getAttribute?.('data-project-selection') || '').trim();
      if (ancVal) return ancVal;
    } catch { }
    return '';
  }

  function readTriggerFallbackProjectLabel(trigger) {
    const label = readTriggerDisplayLabel(trigger).replace(/\s+/g, ' ').trim();
    if (!label || label.length > 120) return '';
    if (GENERIC_PROJECT_TRIGGER_LABEL_RE.test(label)) return '';
    return label;
  }

  function resolveHomeProjectScope(ctx = {}) {
    const doc = ctx.document || (typeof document !== 'undefined' ? document : null);
    const win = ctx.window || (typeof window !== 'undefined' ? window : null);
    const editorEl = ctx.editorEl || null;

    const routerRes = readLiveRouterHomeProject(win);
    const urlProject = extractProjectFromSearch(String(win?.location?.search || ''));
    const routeProject = routerRes.hasRouterHomeState ? routerRes.project : urlProject;
    const explicitEditorProject = editorProjectId(editorEl);
    const trigger = findProjectSelectorTrigger(doc, editorEl);
    const rawSelection = readProjectTriggerSelection(trigger);
    const selection = rawSelection.toLowerCase();

    if (selection === 'standalone') {
      return { projectId: 'outside-of-project', pending: false, source: 'dom:standalone' };
    }
    if (selection === 'magicworkspace' || selection === 'magic-workspace') {
      return { projectId: 'magic-workspace', pending: false, source: 'dom:magicWorkspace' };
    }
    if (selection === 'none') {
      return { projectId: 'none', pending: false, source: 'dom:none' };
    }
    if (selection === 'pseudoproject' || selection === 'pseudo-project') {
      const explicitPseudo = readTriggerExplicitProjectId(trigger) || explicitEditorProject;
      const candidate = (!isNonRealProjectId(explicitPseudo) ? explicitPseudo : '')
        || (!isNonRealProjectId(routeProject) ? routeProject : '')
        || readTriggerDisplayLabel(trigger);
      const safePseudo = candidate
        ? (/^[a-zA-Z0-9._@-]{1,80}$/.test(candidate) && !candidate.includes('..') ? `pseudo-${candidate}` : `pseudo:${candidate}`)
        : 'pseudo-project';
      return { projectId: safePseudo, pending: false, source: 'dom:pseudoProject' };
    }
    if (selection === 'project') {
      const explicitTrig = readTriggerExplicitProjectId(trigger);
      const realProject = (!isNonRealProjectId(explicitEditorProject) ? explicitEditorProject : '')
        || (!isNonRealProjectId(explicitTrig) ? explicitTrig : '')
        || (!isNonRealProjectId(routeProject) ? routeProject : '')
        || (!routerRes.hasRouterHomeState && !isNonRealProjectId(urlProject) ? urlProject : '');
      if (realProject) {
        return { projectId: realProject, pending: false, source: 'dom:project' };
      }
      const conflictWithNonProject = Boolean(
        (routeProject && isNonRealProjectId(routeProject))
        || (!routerRes.hasRouterHomeState && urlProject && isNonRealProjectId(urlProject))
      );
      return {
        projectId: '',
        pending: true,
        source: 'dom:project-pending',
        reason: 'project_selection_unsettled',
        conflictWithNonProject,
        fallbackLabel: readTriggerFallbackProjectLabel(trigger)
      };
    }

    if (explicitEditorProject) {
      return { projectId: explicitEditorProject, pending: false, source: 'dom:editor-attr' };
    }
    if (routeProject) {
      return { projectId: routeProject, pending: false, source: routerRes.hasRouterHomeState ? 'router:search' : 'url:search' };
    }
    return { projectId: 'default', pending: false, source: 'fallback:default' };
  }

  function normalizePromptForMatch(rawText) {
    return String(rawText || '')
      .replace(/\u200B/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hashPromptFingerprint(rawText) {
    const norm = normalizePromptForMatch(rawText);
    if (!norm) return '';
    let hash = 0xcbf29ce484222325n;
    for (let i = 0; i < norm.length; i++) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(norm.charCodeAt(i))) * 0x100000001b3n);
    }
    return `${norm.length}:${hash.toString(16)}`;
  }

  function matchesFirstUserMessage(draftText, candidateText, previewOpts = false) {
    const draftNorm = normalizePromptForMatch(draftText);
    const candNorm = normalizePromptForMatch(candidateText);
    if (!draftNorm || !candNorm) return false;
    if (draftNorm === candNorm) return true;
    const isPreview = typeof previewOpts === 'object' && previewOpts !== null
      ? Boolean(previewOpts.isPreview)
      : Boolean(previewOpts);
    const maxLen = typeof previewOpts === 'object' && previewOpts !== null && Number.isFinite(Number(previewOpts.maxLen))
      ? Number(previewOpts.maxLen)
      : 0;
    const hasEllipsis = /(?:\.\.\.|\u2026)+$/.test(candNorm);
    if (hasEllipsis) {
      const prefix = candNorm.replace(/(?:\.\.\.|\u2026)+$/, '').trim();
      if (!prefix) return false;
      if (prefix === draftNorm) return true;
      if (prefix.length >= 16 && draftNorm.startsWith(prefix)) return true;
      return false;
    }
    if (isPreview) {

      const minTruncatedPrefixLen = maxLen > 0 ? Math.max(16, maxLen - 6) : 48;
      if (candNorm.length >= minTruncatedPrefixLen && draftNorm.startsWith(candNorm)) return true;
    }
    return false;
  }

  function formatRelativeAge(updatedAt, nowMs, copy) {
    const diffMs = Math.max(0, Number(nowMs || Date.now()) - Number(updatedAt || 0));
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return copy.ageJustNow;
    if (mins < 60) return formatTpl(copy.ageMinutes, { n: mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return formatTpl(copy.ageHours, { n: hours });
    const days = Math.max(1, Math.floor(hours / 24));
    return formatTpl(copy.ageDays, { n: days });
  }

  function isTextArea(el) {
    return Boolean(el && String(el.tagName || '').toUpperCase() === 'TEXTAREA');
  }

  function readEditorText(editorEl) {
    if (!editorEl) return '';
    const tp = getTypingPredictorApi();
    if (tp && typeof tp.readEditorText === 'function') {
      try {
        return String(tp.readEditorText(editorEl) || '').replace(/\r\n?/g, '\n');
      } catch { }
    }
    if (isTextArea(editorEl)) {
      return String(editorEl.value || '').replace(/\r\n?/g, '\n');
    }
    const raw = typeof editorEl.innerText === 'string'
      ? editorEl.innerText
      : String(editorEl.textContent || '');
    return raw.replace(/\u200B/g, '').replace(/\r\n?/g, '\n');
  }

  function hasMainComposerToolbarChrome(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return false;
    try {
      let hits = 0;
      const btns = container.querySelectorAll('button, [role="button"]');
      for (const b of btns) {
        const txt = String(b?.textContent || '').trim();
        if (txt && MAIN_COMPOSER_CHROME_RE.test(txt)) {
          hits += 1;
          if (hits >= 2) return true;
        }
      }
    } catch { }
    return false;
  }

  function isInlineToolCardInput(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      const ownerDoc = node.ownerDocument || (typeof document !== 'undefined' ? document : null);
      let scan = node;
      let depth = 0;
      while (scan && scan.nodeType === 1 && depth < 14) {
        const tid = String(scan.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (tid === 'conversation-view' || scan === ownerDoc?.body || scan === ownerDoc?.documentElement) break;
        if (
          tid === 'agent-response'
          || tid === 'assistant-message'
          || tid === 'user-message'
          || tid === 'user-input-step'
          || (tid && tid !== 'side-question-tab-conversation' && TOOL_CARD_TESTID_RE.test(tid))
          || scan.getAttribute?.('data-turn-index') !== null
          || scan.getAttribute?.('data-message-id') !== null
          || scan.getAttribute?.('data-bubble-side') !== null
          || scan.getAttribute?.('data-message-author-role') !== null
        ) {
          return true;
        }
        scan = scan.parentElement;
        depth += 1;
      }

      let cur = node;
      let hops = 0;
      while (cur && cur.nodeType === 1 && hops < 8) {
        const curTag = String(cur.tagName || '').toUpperCase();
        if (curTag === 'BODY' || curTag === 'HTML' || cur === ownerDoc?.body || cur === ownerDoc?.documentElement || !cur.parentElement) break;
        const curTid = String(cur.getAttribute?.('data-testid') || '').trim().toLowerCase();
        const curCls = String(cur.className || '');
        if (
          curTid === 'conversation-view'
          || curTid === 'autoscroll-viewport'
          || curTid === 'side-question-tab-conversation'
          || curTid === 'agent-input-box'
          || curCls.split(/\s+/).includes('surface-composer')
        ) break;
        if (!hasMainComposerToolbarChrome(cur) && typeof cur.querySelectorAll === 'function') {
          const choices = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
          if (choices && choices.length >= 2) return true;
        }
        cur = cur.parentElement;
        hops += 1;
      }
    } catch { }
    return false;
  }

  function isVisibleComposerNode(el) {
    if (!el || el.isConnected === false || el.hidden || el.closest?.('[hidden], [inert], [aria-hidden="true"]')) return false;
    if (typeof el.getClientRects === 'function' && !el.getClientRects().length) return false;
    const style = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
    return !style || (style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none');
  }

  function isManagedComposerEditor(el) {
    if (!el || el.nodeType !== 1 || el.disabled || el.readOnly) return false;
    if (!el.closest?.('.surface-composer, [data-testid="agent-input-box"]')) return false;
    if (el.closest?.(
      '#ag-context-meter, #ag-cm-host-settings-page, #ag-cm-host-composer-glow-page, [data-ag-hs-page], [data-ag-ws-owned="true"], [role="dialog"], [role="alertdialog"], dialog, [aria-modal="true"], .settings-modal-container, [role="search"], [role="searchbox"], [data-testid*="search"], #composer-status-bar'
    )) {
      return false;
    }
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT') return false;
    const role = String(el.getAttribute?.('role') || '').trim().toLowerCase();
    const tid = String(el.getAttribute?.('data-testid') || '').trim().toLowerCase();
    const aria = String(el.getAttribute?.('aria-label') || '').trim().toLowerCase();
    const placeholder = el.getAttribute?.('placeholder') || el.getAttribute?.('aria-placeholder') || '';
    if (role === 'searchbox' || tid.includes('search') || SEARCH_LABEL_RE.test(aria + ' ' + placeholder)) return false;
    if (el.closest('[data-testid="user-input-step"], [data-testid="agent-response"], [data-testid="assistant-message"], [data-testid="user-message"]')) return false;
    if (isInlineToolCardInput(el) || !isVisibleComposerNode(el)) return false;
    return el.getAttribute?.('contenteditable') === 'true' || isTextArea(el);
  }

  function nodeContains(ancestor, node) {
    if (!ancestor || !node) return false;
    if (ancestor === node) return true;
    if (typeof ancestor.contains === 'function') {
      try { if (ancestor.contains(node)) return true; } catch { }
    }
    let cur = node.parentElement;
    for (let hops = 0; cur && hops < 128; hops += 1) {
      if (cur === ancestor) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function extractFocusedScopeFromSearch(searchSource) {
    if (searchSource == null) return '';
    if (typeof searchSource === 'string') {
      const str = searchSource.trim();
      if (!str) return '';
      try {
        const params = new URLSearchParams(str.startsWith('?') ? str.slice(1) : str);
        return unwrapSearchParamString(params.get('focused'));
      } catch {
        return '';
      }
    }
    if (typeof searchSource === 'object') {
      return unwrapSearchParamString(searchSource.focused);
    }
    return '';
  }

  function normalizeSplitSlotToken(raw) {
    const val = unwrapSearchParamString(typeof raw === 'string' ? raw : String(raw ?? ''));
    if (!val) return '';
    if (val === '_new') return '_new';
    const strict = normalizeStrictScopeKey(val);
    return strict && strict !== 'default' ? strict : '';
  }

  const STANDALONE_OVERLAY_PAGE_IDS = Object.freeze([
    'ag-community-lounge-page',
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-cm-host-settings-page',
    'ag-cm-host-accounts-page',
    'ag-cm-host-models-page',
    'ag-cm-host-compact-progress-page',
    'ag-cm-host-composer-glow-page',
    'ag-cm-host-usage-billing-page'
  ]);

  function isOverlayElementVisibleQuick(el) {
    if (!el || el.isConnected === false || el.hidden === true) return false;
    if (el.getAttribute?.('aria-hidden') === 'true') return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
    return true;
  }

  function isStandaloneSecondaryPageActive(doc) {
    if (!doc) return false;
    const docEl = doc.documentElement;
    if (docEl && typeof docEl.getAttribute === 'function') {
      if (docEl.getAttribute('data-om-fullpage-active') === 'true') return true;
      if (docEl.getAttribute('data-ag-cm-host-open') === 'true') return true;
      if (docEl.getAttribute('data-ag-standalone-page-active') === 'true') return true;
    }
    if (typeof doc.getElementById === 'function') {
      const meterEl = doc.getElementById('ag-context-meter');
      if (meterEl && meterEl.getAttribute?.('data-dock') === 'page' && isOverlayElementVisibleQuick(meterEl)) {
        return true;
      }
      for (let i = 0; i < STANDALONE_OVERLAY_PAGE_IDS.length; i += 1) {
        const pageEl = doc.getElementById(STANDALONE_OVERLAY_PAGE_IDS[i]);
        if (isOverlayElementVisibleQuick(pageEl)) return true;
      }
    }
    return false;
  }

  function isDocOrWindowMinimized(doc, win) {
    if (!doc || doc.hidden === true || doc.visibilityState === 'hidden') return true;
    if (win) {
      const sx = Number(win.screenX);
      const sy = Number(win.screenY);
      if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
      const sl = Number(win.screenLeft);
      const st = Number(win.screenTop);
      if ((Number.isFinite(sl) && sl <= -30000) || (Number.isFinite(st) && st <= -30000)) return true;
    }
    return false;
  }

  function isBackgroundPollSuspended(doc, win) {
    if (isDocOrWindowMinimized(doc, win)) return true;
    return isStandaloneSecondaryPageActive(doc);
  }

  function parseSplitPaneRoute(win) {
    const routerLoc = getLiveRouterLocation(win);
    const pathname = String(
      (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
        ? routerLoc.pathname
        : (win?.location?.pathname || '')
    );
    const searchStr = routerLoc
      ? getLiveRouterSearchString(routerLoc, String(win?.location?.search || ''))
      : String(win?.location?.search || '');
    const focusedRaw = extractFocusedScopeFromSearch(routerLoc?.search)
      || extractFocusedScopeFromSearch(searchStr);
    const focusedSlot = normalizeSplitSlotToken(focusedRaw);
    let slots = [];
    const match = pathname.match(/\/c\/([^/?#]+)/i);
    if (match && match[1]) {
      let decodedSeg = match[1];
      try { decodedSeg = decodeURIComponent(match[1]); } catch { }
      if (decodedSeg.includes('+')) {
        slots = decodedSeg.split('+').map(normalizeSplitSlotToken).filter(Boolean);
      } else {
        const single = normalizeSplitSlotToken(decodedSeg);
        if (single) slots = [single];
      }
    }
    const isSplit = slots.length >= 2;
    const focusedSlotCount = focusedSlot ? slots.filter((s) => s === focusedSlot).length : 0;
    const hasDuplicateSlots = slots.length > 1 && new Set(slots).size < slots.length;
    const focusedSlotAmbiguous = Boolean(focusedSlot && focusedSlotCount > 1);
    const targetSlotIndex = focusedSlot
      ? (focusedSlotCount === 1 ? slots.indexOf(focusedSlot) : -1)
      : (isSplit ? -1 : (slots.length ? 0 : -1));
    return {
      pathname,
      slots,
      isSplit,
      focusedSlot,
      targetSlotIndex,
      focusedSlotAmbiguous,
      hasDuplicateSlots
    };
  }

  function readContainerSessionId(container, validSplitSlots = null) {
    if (!container || typeof container.getAttribute !== 'function') return '';
    for (const attr of ['data-cascade-id', 'data-conversation-id', 'data-session-id']) {
      const val = normalizeStrictScopeKey(String(container.getAttribute(attr) || '').trim());
      if (val && val !== 'default') return val;
    }
    const paneAttr = normalizeStrictScopeKey(String(container.getAttribute('data-pane-id') || '').trim());
    if (paneAttr && paneAttr !== 'default') {
      if (UUID_RE.test(paneAttr)) return paneAttr;
      if (Array.isArray(validSplitSlots) && validSplitSlots.includes(paneAttr) && paneAttr !== '_new') {
        return paneAttr;
      }
    }
    return '';
  }

  function readEditorPaneCascadeId(editorEl, validSplitSlots = null) {
    if (!editorEl) return '';
    try {
      const ancestorOwner = editorEl.parentElement?.closest?.('[data-cascade-id], [data-conversation-id], [data-session-id]');
      const ancestorId = readContainerSessionId(ancestorOwner, validSplitSlots);
      if (ancestorId) return ancestorId;
      const pane = editorEl.closest?.('[data-pane-id], [data-testid="conversation-view"]');
      if (pane) {
        const directPaneId = readContainerSessionId(pane, validSplitSlots);
        if (directPaneId) return directPaneId;
        const innerTagged = pane.querySelector?.('[data-cascade-id], [data-conversation-id], [data-session-id]');
        const innerId = readContainerSessionId(innerTagged, validSplitSlots);
        if (innerId) return innerId;
      }
    } catch { }
    return '';
  }

  function collectManagedComposerEditors(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const rawCandidates = Array.from(doc.querySelectorAll(
      'div[data-lexical-editor="true"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"], .surface-composer [contenteditable="true"], [data-testid="agent-input-box"] [contenteditable="true"], .surface-composer textarea, [data-testid="agent-input-box"] textarea'
    ) || []);
    const valid = [];
    for (const cand of rawCandidates) {
      if (cand && cand.isConnected !== false && isManagedComposerEditor(cand) && !valid.includes(cand)) {
        valid.push(cand);
      }
    }
    return valid;
  }

  function collectSplitPaneContainers(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    let raw = [];
    try {
      raw = Array.from(doc.querySelectorAll('[data-testid="conversation-view"], [data-pane-id], .agy-home') || []);
    } catch {
      raw = [];
    }
    const candidates = [];
    for (const node of raw) {
      if (!node || node.isConnected === false || !isVisibleComposerNode(node)) continue;
      if (node.closest?.('#ag-context-meter, [data-ag-ws-owned="true"], #composer-status-bar, .ag-csb-pane-clone')) continue;
      const tid = String(node.getAttribute?.('data-testid') || '').trim();
      const clsList = String(node.className || '').split(/\s+/);
      const isCorePane = tid === 'conversation-view' || clsList.includes('agy-home');
      if (!isCorePane) {
        const hasSessionAttr = Boolean(
          node.getAttribute?.('data-cascade-id')
          || node.getAttribute?.('data-conversation-id')
          || node.getAttribute?.('data-session-id')
          || node.getAttribute?.('data-focused')
          || node.getAttribute?.('data-active')
        );
        const hasComposerChild = Boolean(
          node.querySelector?.('.surface-composer, [data-testid="agent-input-box"], [data-testid="conversation-view"], .agy-home, [data-lexical-editor="true"]')
        );
        if (!hasSessionAttr && !hasComposerChild) continue;
      }
      if (!candidates.includes(node)) candidates.push(node);
    }
    return candidates.filter((node) => !candidates.some((other) => other !== node && nodeContains(other, node)));
  }

  function resolveEditorSplitSlotIndex(doc, editorEl, validEditors = null) {
    if (!doc || !editorEl) return -1;
    const panes = collectSplitPaneContainers(doc);
    if (panes.length >= 2) {
      const paneIdx = panes.findIndex((pane) => nodeContains(pane, editorEl));
      if (paneIdx >= 0) return paneIdx;
    }
    const editors = Array.isArray(validEditors) ? validEditors : collectManagedComposerEditors(doc);
    if (editors.length >= 2) {
      const edIdx = editors.indexOf(editorEl);
      if (edIdx >= 0) return edIdx;
    }
    return -1;
  }

  function editorMatchesSplitTarget(ed, targetScope, routeSlots) {
    if (!ed) return false;
    const edCascade = readEditorPaneCascadeId(ed, routeSlots);
    if (!targetScope) return true;
    if (targetScope === '_new') return !edCascade;
    return !edCascade || edCascade === targetScope;
  }

  function findEditorForSplitTarget(doc, valid, panes, targetScope, slotIndex, routeSlots) {
    const normTarget = normalizeSplitSlotToken(targetScope);
    if (normTarget && normTarget !== '_new') {
      const directMatch = valid.find((ed) => readEditorPaneCascadeId(ed, routeSlots) === normTarget);
      if (directMatch) return directMatch;
      const taggedPane = panes.find((pane) => {
        const directId = readContainerSessionId(pane, routeSlots);
        if (directId === normTarget) return true;
        const inner = pane.querySelector?.('[data-cascade-id], [data-conversation-id], [data-session-id]');
        return readContainerSessionId(inner, routeSlots) === normTarget;
      });
      if (taggedPane) {
        return valid.find((ed) => nodeContains(taggedPane, ed)) || null;
      }
    }

    if (normTarget === '_new' && slotIndex < 0) {
      const blankMatches = valid.filter((ed) => {
        if (readEditorPaneCascadeId(ed, routeSlots)) return false;
        const pane = ed.closest?.('[data-pane-id], .agy-home');
        return Boolean(pane && (String(pane.className || '').split(/\s+/).includes('agy-home') || pane.querySelector?.('[data-testid="project-selector-trigger"]')));
      });
      if (blankMatches.length === 1) return blankMatches[0];
    }

    if (slotIndex >= 0) {
      if (panes.length >= 2) {
        if (slotIndex >= panes.length) return null;
        const targetPane = panes[slotIndex];
        const paneId = readContainerSessionId(targetPane, routeSlots);
        if (paneId && normTarget && (normTarget === '_new' || paneId !== normTarget)) return null;
        const edInPane = valid.find((ed) => nodeContains(targetPane, ed)) || null;
        return editorMatchesSplitTarget(edInPane, normTarget, routeSlots) ? edInPane : null;
      }
      if (panes.length === 0 && valid.length >= 2) {
        if (slotIndex >= valid.length) return null;
        const cand = valid[slotIndex];
        return editorMatchesSplitTarget(cand, normTarget, routeSlots) ? cand : null;
      }
      if (panes.length === 1) {
        if (slotIndex > 0) return null;
        const targetPane = panes[0];
        const paneId = readContainerSessionId(targetPane, routeSlots);
        if (paneId && normTarget && (normTarget === '_new' || paneId !== normTarget)) return null;
        const edInPane = valid.find((ed) => nodeContains(targetPane, ed)) || null;
        return editorMatchesSplitTarget(edInPane, normTarget, routeSlots) ? edInPane : null;
      }
      if (valid.length === 1) {
        if (slotIndex > 0) return null;
        return editorMatchesSplitTarget(valid[0], normTarget, routeSlots) ? valid[0] : null;
      }
    }

    return null;
  }

  function findEditorInContainer(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return null;
    const list = Array.from(container.querySelectorAll(
      'div[data-lexical-editor="true"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"], [contenteditable="true"], textarea'
    ) || []);
    for (const node of list) {
      if (node && node.isConnected !== false && isManagedComposerEditor(node)) return node;
    }
    return null;
  }

  function resolveBoundEditorFromBannerNode(node, preferredPool) {
    if (!node || typeof node !== 'object' || !Array.isArray(preferredPool) || preferredPool.length === 0) return null;
    const directBound = node.__agBoundEditor;
    if (directBound && preferredPool.includes(directBound)) return directBound;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (el) {
      if (el.__agBoundEditor && preferredPool.includes(el.__agBoundEditor)) return el.__agBoundEditor;
      const bannerEl = typeof el.closest === 'function'
        ? el.closest('#ag-composer-drafts-host, [data-testid="ag-composer-draft-banner"], [data-ag-draft-banner="true"]')
        : null;
      if (bannerEl && bannerEl.__agBoundEditor && preferredPool.includes(bannerEl.__agBoundEditor)) {
        return bannerEl.__agBoundEditor;
      }
      try {
        const rootNode = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
        const shadowHost = rootNode && rootNode.host ? rootNode.host : null;
        if (shadowHost && shadowHost.__agBoundEditor && preferredPool.includes(shadowHost.__agBoundEditor)) {
          return shadowHost.__agBoundEditor;
        }
      } catch { }
    }
    return null;
  }

  function findEditorFromNodeContext(node, preferredPool, panes) {
    if (!node || typeof node !== 'object' || !Array.isArray(preferredPool) || preferredPool.length === 0) return null;
    const bannerBound = resolveBoundEditorFromBannerNode(node, preferredPool);
    if (bannerBound) return bannerBound;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return null;
    if (preferredPool.includes(el)) return el;
    const containingNode = preferredPool.find((ed) => nodeContains(ed, el));
    if (containingNode) return containingNode;
    const composerBox = typeof el.closest === 'function'
      ? el.closest('.surface-composer, [data-testid="agent-input-box"]')
      : null;
    if (composerBox) {
      const inComposer = preferredPool.find((ed) => (
        (typeof ed.closest === 'function' && ed.closest('.surface-composer, [data-testid="agent-input-box"]') === composerBox)
        || nodeContains(composerBox, ed)
      ));
      if (inComposer) return inComposer;
    }
    if (Array.isArray(panes) && panes.length > 0) {
      const ownerPane = panes.find((pane) => pane === el || nodeContains(pane, el));
      if (ownerPane) {
        const inPane = preferredPool.find((ed) => nodeContains(ownerPane, ed));
        if (inPane) return inPane;
      }
    }
    const closestPane = typeof el.closest === 'function'
      ? el.closest('[data-pane-id], [data-testid="conversation-view"], .agy-home')
      : null;
    if (closestPane) {
      const inClosestPane = preferredPool.find((ed) => nodeContains(closestPane, ed));
      if (inClosestPane) return inClosestPane;
    }
    return null;
  }

  function findEditorFromExplicitHints(doc, preferredPool, panes, opts = {}) {
    if (!opts || typeof opts !== 'object' || !Array.isArray(preferredPool) || preferredPool.length === 0) return null;
    for (const directEd of [opts.boundEditor, opts.anchorEditor, opts.editorEl]) {
      if (directEd && preferredPool.includes(directEd)) return directEd;
    }
    for (const hintNode of [opts.triggerEl, opts.sourceEl, opts.originEl, opts.eventTarget, opts.paneEl, opts.container]) {
      const matched = findEditorFromNodeContext(hintNode, preferredPool, panes);
      if (matched) return matched;
    }
    return null;
  }

  function findEditorFromActiveElement(doc, preferredPool) {
    const activeEl = doc.activeElement;
    if (!activeEl || activeEl === doc.body || activeEl === doc.documentElement) return null;
    const bannerBound = resolveBoundEditorFromBannerNode(activeEl, preferredPool);
    if (bannerBound) return bannerBound;
    if (preferredPool.includes(activeEl)) return activeEl;
    const containingActive = preferredPool.find((ed) => nodeContains(ed, activeEl));
    if (containingActive) return containingActive;
    const focusedComposer = typeof activeEl.closest === 'function'
      ? activeEl.closest('.surface-composer, [data-testid="agent-input-box"]')
      : null;
    if (focusedComposer) {
      const inFocused = preferredPool.find((ed) => (
        (typeof ed.closest === 'function' && ed.closest('.surface-composer, [data-testid="agent-input-box"]') === focusedComposer)
        || nodeContains(focusedComposer, ed)
      ));
      if (inFocused) return inFocused;
    }
    return null;
  }

  function isPaneMarkedFocused(pane, allPanes) {
    if (!pane) return false;
    if (
      pane.getAttribute?.('data-focused') === 'true'
      || pane.getAttribute?.('data-active') === 'true'
      || pane.getAttribute?.('aria-current') === 'true'
    ) {
      return true;
    }
    try {
      const focusedAncestor = pane.parentElement?.closest?.('[data-focused="true"], [data-active="true"]');
      if (focusedAncestor && Array.isArray(allPanes) && allPanes.length > 0) {
        const coveredCount = allPanes.filter((other) => other === focusedAncestor || nodeContains(focusedAncestor, other)).length;
        if (coveredCount === 1) return true;
      }
      if (pane.querySelector?.('[data-focused="true"]')) return true;
    } catch { }
    return false;
  }

  function findEditorInFocusedPane(doc, preferredPool, panes) {
    const activeEl = doc.activeElement;
    if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
      const bannerBound = resolveBoundEditorFromBannerNode(activeEl, preferredPool);
      if (bannerBound) return bannerBound;
      const activePane = panes.find((pane) => pane === activeEl || nodeContains(pane, activeEl));
      if (activePane) {
        const hit = preferredPool.find((ed) => nodeContains(activePane, ed));
        if (hit) return hit;
      }
    }
    const directFocusedPane = panes.find((pane) => (
      pane.getAttribute?.('data-focused') === 'true'
      || pane.getAttribute?.('data-active') === 'true'
      || pane.getAttribute?.('aria-current') === 'true'
    ));
    if (directFocusedPane) {
      const hit = preferredPool.find((ed) => nodeContains(directFocusedPane, ed));
      if (hit) return hit;
    }
    const nestedFocusedPane = panes.find((pane) => isPaneMarkedFocused(pane, panes));
    if (nestedFocusedPane) {
      const hit = preferredPool.find((ed) => nodeContains(nestedFocusedPane, ed));
      if (hit) return hit;
    }
    return null;
  }

  function disambiguateSplitCandidates(doc, candidates, panes, opts = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const hinted = findEditorFromExplicitHints(doc, candidates, panes, opts);
    if (hinted) return hinted;
    const activeDirect = findEditorFromActiveElement(doc, candidates);
    if (activeDirect) return activeDirect;
    const activeEl = doc.activeElement;
    if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
      const activeNodeEditor = findEditorFromNodeContext(activeEl, candidates, panes);
      if (activeNodeEditor) return activeNodeEditor;
    }
    const focusedPaneEditor = findEditorInFocusedPane(doc, candidates, panes);
    if (focusedPaneEditor) return focusedPaneEditor;
    if (opts.preferredEditor && candidates.includes(opts.preferredEditor)) {
      return opts.preferredEditor;
    }
    return null;
  }

  function findMainComposerEditor(doc, opts = {}) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const valid = collectManagedComposerEditors(doc);
    if (valid.length === 0) return null;

    const effWin = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const route = parseSplitPaneRoute(effWin);
    const explicitTarget = normalizeSplitSlotToken(opts.targetScope);
    const panes = (route.isSplit || explicitTarget || valid.length > 1) ? collectSplitPaneContainers(doc) : [];

    if (explicitTarget) {
      if (explicitTarget.startsWith('draft:new:') && route.isSplit && route.slots.includes('_new')) {
        const blankPool = valid.filter((ed) => editorMatchesSplitTarget(ed, '_new', route.slots));
        if (blankPool.length > 0) {
          const projectMatched = blankPool.filter((ed) => {
            const scoped = resolveHomeProjectScope({ document: doc, window: effWin, editorEl: ed });
            return !scoped.pending && normalizeScopeKey('', scoped.projectId || 'default') === explicitTarget;
          });
          if (projectMatched.length === 1) return projectMatched[0];
          if (projectMatched.length > 1) {
            const pickedProject = disambiguateSplitCandidates(doc, projectMatched, panes, opts);
            if (pickedProject) return pickedProject;
          }
          const pickedBlank = disambiguateSplitCandidates(doc, blankPool, panes, opts);
          if (pickedBlank) return pickedBlank;
          if (blankPool.length === 1 && opts.strictTarget !== true) return blankPool[0];
        }
        if (opts.strictTarget === true) return null;
      }
      const explicitSlotCount = route.isSplit ? route.slots.filter((s) => s === explicitTarget).length : 0;
      const explicitSlotIndex = (route.isSplit && explicitSlotCount === 1) ? route.slots.indexOf(explicitTarget) : -1;
      if (route.isSplit && explicitSlotCount > 1) {
        const slotCandidates = valid.filter((ed) => editorMatchesSplitTarget(ed, explicitTarget, route.slots));
        const disambiguated = disambiguateSplitCandidates(doc, slotCandidates, panes, opts);
        if (disambiguated) return disambiguated;
        if (slotCandidates.length === 1) return slotCandidates[0];
        if (opts.strictTarget === true) return null;
        return slotCandidates[0] || null;
      }
      if (route.isSplit || valid.length > 1 || opts.strictTarget === true) {
        const matched = findEditorForSplitTarget(doc, valid, panes, explicitTarget, explicitSlotIndex, route.slots);
        if (matched) return matched;
        if (route.isSplit || opts.strictTarget === true) return null;
      }
    }

    const hintedEditor = findEditorFromExplicitHints(doc, valid, panes, opts);
    if (hintedEditor) return hintedEditor;

    if (route.isSplit) {
      const activeComposerEditor = findEditorFromActiveElement(doc, valid);
      if (activeComposerEditor) return activeComposerEditor;
      const activeEl = doc.activeElement;
      if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
        const activePaneEditor = findEditorFromNodeContext(activeEl, valid, panes);
        if (activePaneEditor) return activePaneEditor;
      }
      if (route.focusedSlotAmbiguous) {
        const slotCandidates = valid.filter((ed) => editorMatchesSplitTarget(ed, route.focusedSlot, route.slots));
        const disambiguated = disambiguateSplitCandidates(doc, slotCandidates, panes, opts);
        if (disambiguated) return disambiguated;
        if (slotCandidates.length === 1) return slotCandidates[0];
      } else if (route.focusedSlot) {
        return findEditorForSplitTarget(doc, valid, panes, route.focusedSlot, route.targetSlotIndex, route.slots);
      }
      const focusedPaneEditor = findEditorInFocusedPane(doc, valid, panes);
      if (focusedPaneEditor) return focusedPaneEditor;
      if (opts.preferredEditor && valid.includes(opts.preferredEditor)) {
        return opts.preferredEditor;
      }
    }

    if (valid.length === 1) return valid[0];

    const preferredPool = valid;
    const activeComposerEditor = findEditorFromActiveElement(doc, preferredPool);
    if (activeComposerEditor) return activeComposerEditor;

    const focusedPaneEditor = findEditorInFocusedPane(doc, preferredPool, panes);
    if (focusedPaneEditor) return focusedPaneEditor;

    const statusBar = typeof doc.getElementById === 'function' ? doc.getElementById('composer-status-bar') : null;
    if (isVisibleComposerNode(statusBar)) {
      let sib = statusBar.previousElementSibling;
      for (let hops = 0; sib && hops < 3; hops++) {
        const inSib = preferredPool.find((ed) => ed === sib || nodeContains(sib, ed));
        if (inSib) return inSib;
        sib = sib.previousElementSibling;
      }
      if (statusBar.parentElement) {
        const nearComposer = statusBar.parentElement.querySelector?.('.surface-composer, [data-testid="agent-input-box"]');
        if (nearComposer) {
          const inNear = preferredPool.find((ed) => (
            (typeof ed.closest === 'function' && ed.closest('.surface-composer, [data-testid="agent-input-box"]') === nearComposer)
            || nodeContains(nearComposer, ed)
          ));
          if (inNear) return inNear;
        }
      }
    }

    return preferredPool[0];
  }

  function placeCaretAtEnd(editorEl, doc, win) {
    if (!editorEl) return;
    try {
      if (isTextArea(editorEl)) {
        const len = String(editorEl.value || '').length;
        editorEl.setSelectionRange?.(len, len);
        return;
      }
      if (doc && typeof doc.createRange === 'function' && win && typeof win.getSelection === 'function') {
        const r = doc.createRange();
        r.selectNodeContents(editorEl);
        r.collapse(false);
        const sel = win.getSelection();
        sel?.removeAllRanges?.();
        sel?.addRange?.(r);
      }
    } catch { }
  }

  function restoreDraftIntoEditor(editorEl, draftText, opts = {}) {
    const text = String(draftText || '');
    if (!editorEl || !text.trim()) return { ok: false, reason: 'empty_draft' };
    if (readEditorText(editorEl).trim() !== '') {
      return { ok: false, reason: 'editor_not_empty' };
    }
    const doc = opts.document || editorEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || (typeof window !== 'undefined' ? window : null);

    if (typeof opts.onBeforeRestore === 'function') {
      try { opts.onBeforeRestore(editorEl, text); } catch { }
    }

    const finalize = (res) => {
      if (typeof opts.onAfterRestore === 'function') {
        try { opts.onAfterRestore(editorEl, text, res); } catch { }
      }
      return res;
    };

    const tp = getTypingPredictorApi();
    if (tp && typeof tp.insertTextAtomically === 'function') {
      try {
        const atomicRes = tp.insertTextAtomically(editorEl, text, { document: doc, window: win });
        if (atomicRes && atomicRes.ok) {
          const dedupLeftEmpty = atomicRes.channel === 'dedup-guarded' && readEditorText(editorEl).trim() === '';
          if (!dedupLeftEmpty) {
            return finalize({
              ok: true,
              channel: atomicRes.channel || 'typing-predictor-atomic',
              viaTypingPredictor: true
            });
          }
        }
      } catch { }
    }

    try { editorEl.focus?.({ preventScroll: true }); } catch { }
    placeCaretAtEnd(editorEl, doc, win);

    if (isTextArea(editorEl)) {
      if (doc && typeof doc.execCommand === 'function') {
        try {
          if (doc.execCommand('insertText', false, text) && readEditorText(editorEl).trim()) {
            return finalize({ ok: true, channel: 'textarea-execCommand' });
          }
        } catch { }
      }
      if (typeof editorEl.setRangeText === 'function') {
        editorEl.setRangeText(text, 0, String(editorEl.value || '').length, 'end');
      } else {
        const proto = Object.getPrototypeOf(editorEl);
        const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
        if (desc && typeof desc.set === 'function') desc.set.call(editorEl, text);
        else editorEl.value = text;
      }
      try {
        const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
        editorEl.dispatchEvent?.(InputEv
          ? new InputEv('input', { bubbles: true, data: text, inputType: 'insertFromPaste' })
          : { type: 'input', target: editorEl });
      } catch { }
      return finalize({ ok: true, channel: 'textarea-direct' });
    }

    const lex = editorEl.__lexicalEditor;
    if (lex && typeof lex.update === 'function' && typeof lex.__agInsertText === 'function') {
      try {
        let inserted = false;
        lex.update(() => { inserted = Boolean(lex.__agInsertText(text)); });
        if (inserted) return finalize({ ok: true, channel: 'lexical-update' });
      } catch { }
    }

    const dispatchSyntheticPaste = () => {
      try {
        const ClipEv = win?.ClipboardEvent || (typeof ClipboardEvent === 'function' ? ClipboardEvent : null);
        const DT = win?.DataTransfer || (typeof DataTransfer === 'function' ? DataTransfer : null);
        if (ClipEv && DT && typeof editorEl.dispatchEvent === 'function') {
          const dt = new DT();
          dt.setData('text/plain', text);
          const pasteEv = new ClipEv('paste', { bubbles: true, cancelable: true, clipboardData: dt });
          editorEl.dispatchEvent(pasteEv);
          return Boolean(pasteEv.defaultPrevented) || readEditorText(editorEl).trim() !== '';
        }
      } catch { }
      return false;
    };

    const isLexicalHost = editorEl.getAttribute?.('data-lexical-editor') === 'true';
    if (isLexicalHost && dispatchSyntheticPaste()) {
      placeCaretAtEnd(editorEl, doc, win);
      return finalize({ ok: true, channel: 'clipboard-paste' });
    }

    if (doc && typeof doc.execCommand === 'function') {
      try {
        if (doc.execCommand('insertText', false, text) && readEditorText(editorEl).trim() !== '') {
          placeCaretAtEnd(editorEl, doc, win);
          return finalize({ ok: true, channel: 'execCommand-insertText' });
        }
      } catch { }
    }

    if (!isLexicalHost && dispatchSyntheticPaste()) {
      placeCaretAtEnd(editorEl, doc, win);
      return finalize({ ok: true, channel: 'clipboard-paste' });
    }

    try {
      const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
      if (InputEv && typeof editorEl.dispatchEvent === 'function') {
        const bi = new InputEv('beforeinput', { bubbles: true, cancelable: true, data: text, inputType: 'insertFromPaste' });
        editorEl.dispatchEvent(bi);
        if (bi.defaultPrevented || readEditorText(editorEl).trim() !== '') {
          placeCaretAtEnd(editorEl, doc, win);
          return finalize({ ok: true, channel: 'beforeinput' });
        }
      }
    } catch { }

    editorEl.textContent = text;
    placeCaretAtEnd(editorEl, doc, win);
    try {
      const InputEv = win?.InputEvent || (typeof InputEvent === 'function' ? InputEvent : null);
      editorEl.dispatchEvent?.(InputEv
        ? new InputEv('input', { bubbles: true, data: text, inputType: 'insertFromPaste' })
        : { type: 'input', target: editorEl });
    } catch { }
    return finalize({ ok: true, channel: 'dom-fallback' });
  }

  function sanitizeLocalCache(rawObj, nowMs = Date.now()) {
    if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return createSafeCacheMap();
    const safeNow = Math.round(Number.isFinite(nowMs) ? nowMs : Date.now());
    const cutoff = safeNow - DRAFT_TTL_MS;
    const maxTs = safeNow + MAX_FUTURE_SKEW_MS;
    const deduped = new Map();
    for (const [rawKey, v] of Object.entries(rawObj)) {
      const k = normalizeStrictScopeKey(rawKey);
      if (!k || !v || typeof v !== 'object') continue;
      const text = typeof v.text === 'string' ? v.text : '';
      const validFiles = Array.isArray(v.files)
        ? v.files.filter((f) => f && typeof f === 'object' && (typeof f.id === 'string' || typeof f.name === 'string')).map((f) => ({ ...f }))
        : [];
      if (typeof v.updatedAt !== 'number' && typeof v.updatedAt !== 'string') continue;
      if (typeof v.updatedAt === 'string' && !v.updatedAt.trim()) continue;
      const rawUpdatedAt = Number(v.updatedAt);
      if ((!text.trim() && validFiles.length === 0) || !Number.isFinite(rawUpdatedAt) || rawUpdatedAt <= 0 || rawUpdatedAt < cutoff || rawUpdatedAt > maxTs) continue;
      const updatedAt = Math.round(rawUpdatedAt);
      const clamped = clampDraftTextUtf8(text, MAX_DRAFT_BYTES);
      if (!clamped.text.trim() && validFiles.length === 0) continue;
      const prev = deduped.get(k);
      if (!prev || updatedAt >= prev.updatedAt) {
        deduped.set(k, {
          text: clamped.text,
          updatedAt,
          charCount: clamped.text.length,
          ...(validFiles.length ? { files: validFiles } : {}),
          truncated: clamped.truncated || Boolean(v.truncated)
        });
      }
    }
    const items = Array.from(deduped.entries());
    const kept = items.length > MAX_DRAFT_ENTRIES
      ? items.sort((a, b) => a[1].updatedAt - b[1].updatedAt).slice(items.length - MAX_DRAFT_ENTRIES)
      : items;
    const out = createSafeCacheMap();
    for (const [k, v] of kept) {
      out[k] = v;
    }
    return out;
  }

  function buildBannerCss() {
    return `
      :host {
        all: initial;
        position: fixed;
        top: 0;
        left: 0;
        width: 0;
        height: 0;
        margin: 0;
        padding: 0;
        border: 0;
        background: transparent;
        box-shadow: none;
        overflow: visible;
        z-index: 2147483638;
        pointer-events: none;
        font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      }
      :host([hidden]) {
        display: none !important;
      }
      * { box-sizing: border-box; }
      .ag-cd-files {
        pointer-events: auto;
        width: min(476px, calc(100vw - 32px));
        max-height: calc(100vh - 32px);
        overflow-wrap: anywhere;
        overflow: auto;
        padding: 18px;
        border-radius: 14px;
        border: 1px solid var(--ag-host-border, #686875);
        background: var(--ag-custom-panel-bg, var(--ag-host-card, #242429));
        color: var(--ag-host-fg, #ededf0);
        font-size: 14px;
        line-height: 1.55;
      }
      .ag-cd-files::backdrop { background: rgba(0,0,0,.54); }
      .ag-cd-files p { margin: 0; }
      .ag-cd-file-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; margin-top: 10px; }
      .ag-cd-files, .ag-cd-files ul { scrollbar-width: thin; scrollbar-color: color-mix(in srgb,currentColor 32%,transparent) transparent; overscroll-behavior: contain; }
      .ag-cd-files input[type="checkbox"]:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
      .ag-cd-files ul {
        max-height: min(40vh, 280px);
        margin: 4px 0;
        padding: 4px 0;
        list-style: none;
        overflow: auto;
        border-block: 1px solid color-mix(in srgb,currentColor 14%,transparent);
      }
      .ag-cd-files label { display: flex; gap: 10px; align-items: center; min-height: 36px; padding: 4px 6px; cursor: pointer; border-radius: 7px; user-select: none; -webkit-user-select: none; }
      .ag-cd-files label:hover, .ag-cd-files label:focus-within { background: color-mix(in srgb, currentColor 8%, transparent); }
      .ag-cd-files input[type="checkbox"] {
        appearance: none;
        -webkit-appearance: none;
        width: 15px;
        height: 15px;
        min-width: 15px;
        min-height: 15px;
        flex: none;
        margin: 0;
        padding: 0;
        border-radius: 4px;
        border: 1px solid color-mix(in srgb, currentColor 28%, transparent);
        background-color: color-mix(in srgb, currentColor 4%, transparent);
        display: inline-grid;
        place-content: center;
        cursor: pointer;
        box-sizing: border-box;
        transition: background-color 140ms ease, border-color 140ms ease;
      }
      .ag-cd-files input[type="checkbox"]:hover:not(:disabled) {
        border-color: color-mix(in srgb, var(--ag-host-accent, #ececef) 65%, currentColor);
      }
      .ag-cd-files input[type="checkbox"]:checked {
        background-color: var(--ag-host-accent, #3274f6);
        border-color: var(--ag-host-accent, #3274f6);
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: center;
        background-size: 10.5px 10.5px;
      }
      .ag-cd-files bdi { flex: 1 1 auto; min-width: 0; }
      .ag-cd-files li span, .ag-cd-file-total { font-size: 12px; font-variant-numeric: tabular-nums; opacity: .86; }
      .ag-cd-files li span { flex: none; }
      .ag-cd-files .ag-cd-actions { flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 16px; }
      .ag-cd-files button { min-height: 32px; }
      .ag-cd-files button:disabled { opacity: .5; cursor: default; }
      .ag-cd-files button:focus-visible { outline: 2px solid var(--ag-host-accent, #70bfff); outline-offset: 2px; }
      .ag-cd-wrap {
        position: fixed;
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-width: min(620px, calc(100vw - 32px));
        pointer-events: auto;
        user-select: none;
        animation: agCdIn 140ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .ag-cd-pill {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        padding: 7px 10px;
        border-radius: 10px;
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(29, 30, 35, 0.96))));
        border: 1px solid color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 34%, var(--ag-host-border, rgba(255, 255, 255, 0.14)));
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.25);
        color: var(--ag-host-fg, #f4f4f6);
        font-size: 12px;
        line-height: 1.35;
      }
      :host([data-panel-tone="light"]) .ag-cd-pill,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cd-pill,
      :host(:not([data-panel-tone="dark"])) .ag-cd-wrap[data-theme="light"] .ag-cd-pill {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(255, 255, 255, 0.97))));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 28%, var(--ag-host-border, rgba(15, 23, 42, 0.14)));
        box-shadow: 0 10px 24px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.08);
        color: var(--ag-host-fg, #18181b);
      }
      :host([data-panel-tone="dark"]) .ag-cd-pill {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(29, 30, 35, 0.96))));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 34%, var(--ag-host-border, rgba(255, 255, 255, 0.14)));
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.25);
        color: var(--ag-host-fg, #f4f4f6);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cd-pill {
        background: var(--ag-custom-panel-bg, rgba(255, 255, 255, 0.97));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 28%, rgba(15, 23, 42, 0.16));
        box-shadow: 0 10px 24px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
        color: #18181b;
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cd-pill {
        background: var(--ag-custom-panel-bg, rgba(29, 30, 35, 0.96));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 34%, rgba(255, 255, 255, 0.16));
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.25);
        color: #f4f4f6;
      }
      .ag-cd-summary {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: 1 1 200px;
        min-width: 0;
      }
      .ag-cd-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: var(--ag-host-accent, var(--primary, #60a5fa));
        flex-shrink: 0;
      }
      .ag-cd-meta {
        opacity: 0.72;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .ag-cd-actions {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .ag-cd-btn {
        border: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.14));
        background: color-mix(in srgb, var(--ag-host-fg, #ffffff) 7%, transparent);
        color: inherit;
        border-radius: 6px;
        padding: 3px 8px;
        font-family: inherit;
        font-size: 11.5px;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 110ms ease, filter 110ms ease;
      }
      .ag-cd-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 52%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 20%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #93c5fd)));
        font-weight: 500;
      }
      .ag-cd-btn.is-danger {
        color: #fca5a5;
      }
      :host([data-panel-tone="light"]) .ag-cd-btn,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cd-btn,
      :host(:not([data-panel-tone="dark"])) .ag-cd-wrap[data-theme="light"] .ag-cd-btn {
        border-color: var(--ag-host-border, rgba(15, 23, 42, 0.14));
        background: color-mix(in srgb, var(--ag-host-fg, #0f172a) 5%, transparent);
      }
      :host([data-panel-tone="light"]) .ag-cd-btn.is-primary,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cd-btn.is-primary,
      :host(:not([data-panel-tone="dark"])) .ag-cd-wrap[data-theme="light"] .ag-cd-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 36%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 11%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #1d4ed8)));
      }
      :host([data-panel-tone="light"]) .ag-cd-btn.is-danger,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cd-btn.is-danger,
      :host(:not([data-panel-tone="dark"])) .ag-cd-wrap[data-theme="light"] .ag-cd-btn.is-danger {
        color: #dc2626;
      }
      :host([data-panel-tone="dark"]) .ag-cd-btn {
        border-color: var(--ag-host-border, rgba(255, 255, 255, 0.14));
        background: color-mix(in srgb, var(--ag-host-fg, #ffffff) 7%, transparent);
      }
      :host([data-panel-tone="dark"]) .ag-cd-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 52%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 20%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #93c5fd)));
      }
      :host([data-panel-tone="dark"]) .ag-cd-btn.is-danger {
        color: #fca5a5;
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cd-btn {
        border-color: rgba(15, 23, 42, 0.16);
        background: rgba(15, 23, 42, 0.05);
        color: #18181b;
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cd-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 40%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 12%, transparent);
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #1d4ed8)) 35%, #0f172a);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cd-btn.is-danger {
        color: #dc2626;
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cd-btn {
        border-color: rgba(255, 255, 255, 0.16);
        background: rgba(255, 255, 255, 0.08);
        color: #f4f4f6;
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cd-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 52%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 20%, transparent);
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #93c5fd)) 78%, #ffffff);
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cd-btn.is-danger {
        color: #fca5a5;
      }
      .ag-cd-files .ag-cd-actions .ag-cd-btn.is-primary {
        color: inherit;
        background: color-mix(in srgb, var(--ag-host-accent, #8054df) 22%, transparent);
      }
      .ag-cd-btn:hover { filter: brightness(1.12); }
      .ag-cd-btn:focus-visible { outline: 1.5px solid var(--ag-host-accent, var(--primary, #60a5fa)); outline-offset: 1px; }
      .ag-cd-preview {
        margin: 0;
        padding: 8px 10px;
        max-height: 180px;
        overflow: auto;
        border-radius: 9px;
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(20, 21, 26, 0.96))));
        border: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.12));
        color: var(--ag-host-fg, #e4e4e7);
        font-family: inherit;
        font-size: 12px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }
      :host([data-panel-tone="light"]) .ag-cd-preview,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cd-preview,
      :host(:not([data-panel-tone="dark"])) .ag-cd-wrap[data-theme="light"] .ag-cd-preview {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, #f8fafc)));
        border-color: var(--ag-host-border, rgba(15, 23, 42, 0.12));
        color: var(--ag-host-fg, #18181b);
      }
      :host([data-panel-tone="dark"]) .ag-cd-preview {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(20, 21, 26, 0.96))));
        border-color: var(--ag-host-border, rgba(255, 255, 255, 0.12));
        color: var(--ag-host-fg, #e4e4e7);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cd-preview {
        background: var(--ag-custom-panel-bg, #f8fafc);
        border-color: rgba(15, 23, 42, 0.14);
        color: #18181b;
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cd-preview {
        background: var(--ag-custom-panel-bg, rgba(20, 21, 26, 0.96));
        border-color: rgba(255, 255, 255, 0.14);
        color: #e4e4e7;
      }
      .ag-cd-preview[hidden] { display: none !important; }
      @keyframes agCdIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-cd-wrap { animation: none !important; transition: none !important; }
      }
    `;
  }

  function createComposerDraftsController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const storage = options.storage || null;
    let memory = createSafeCacheMap();
    let lastSaveAt = null;
    let policy = normalizeDraftPolicy(options.policy);
    let writeErrorVisible = false;
    const debounceMs = Math.max(50, Number(options.debounceMs ?? DEFAULT_DEBOUNCE_MS) || DEFAULT_DEBOUNCE_MS);
    const fileAcceptWaitMs = Math.max(40, Number(options.fileAcceptWaitMs ?? FILE_ACCEPT_WAIT_MS) || FILE_ACCEPT_WAIT_MS);
    const fileAcceptSettleMs = Math.max(0, Number(options.fileAcceptSettleMs ?? FILE_ACCEPT_SETTLE_MS) || FILE_ACCEPT_SETTLE_MS);
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();

    let enabled = options.enabled === true;
    let started = false;
    let disposed = false;
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';

    let activeScopeKey = '';
    let activeEditor = null;
    let scopePending = false;
    let scopePendingSince = 0;
    let recoverySettledScope = '';
    let isComposing = false;
    let pendingTimer = null;
    let pendingDraftPayload = null;
    let editorSampleTimer = null;
    let pendingSend = null;
    const pendingSendTimers = new Set();
    let inFlightNewChatSend = null;
    const inFlightSendTimers = new Set();
    let inFlightSendObserver = null;
    let inFlightSendCheckRaf = null;
    let inFlightSendCheckTimer = null;
    const scopeAlignmentTimers = new Set();
    const cachedConvViews = new Set();
    let cachedConvViewsScanAt = 0;
    let projectSelectorObserver = null;
    let projectSelectorObservedRoot = null;
    const firstTurnReconciles = new Map();
    const recentlySubmittedFingerprints = new Map();
    let recentUuidReturnToHome = null;
    let lastKnownMessageCount = null;
    let bannerHost = null;
    let activeBannerWrap = null;
    let activeBannerPreview = null;
    let activeBannerEditor = null;
    let bannerScopeKey = '';
    let bannerUpdatedAt = 0;
    let previewExpanded = false;
    let remoteFetchSeq = 0;
    let routePollTimer = null;
    let voiceGuard = null;
    let bannerVoiceObserver = null;
    let bannerLayoutObserver = null;
    let bannerPortalObserver = null;
    let bannerResizeObserver = null;
    let bannerRepositionHandle = null;
    let bannerRepositionDeferredWhileHidden = false;
    let activeDraftObserver = null;
    let activeDraftObservedEditor = null;
    let activeDraftObservedScope = '';
    let isRestoring = false;
    let lastProgrammaticSubmitAt = 0;
    let clearAllInFlight = null;
    const writes = new Map();
    const restoredScopes = new Set();
    const chipFileIdMap = new WeakMap();
    const knownScopeFiles = new Map();
    const chipBindTimers = new Set();
    const pendingChipWaitCleanups = new Set();
    let scopeVisitSeq = 0;
    let consentEpoch = 0;
    let externalWriteEpoch = 0;
    const scopeWriteEpochs = new Map();

    function getScopeWriteEpoch(key) {
      const k = String(key || '').toLowerCase();
      return k ? (scopeWriteEpochs.get(k) || 0) : 0;
    }

    function bumpScopeWriteEpoch(key) {
      const k = String(key || '').toLowerCase();
      if (!k) return 0;
      const next = (scopeWriteEpochs.get(k) || 0) + 1;
      scopeWriteEpochs.set(k, next);
      if (scopeWriteEpochs.size > 128) {
        const oldest = scopeWriteEpochs.keys().next().value;
        if (oldest !== undefined) scopeWriteEpochs.delete(oldest);
      }
      return next;
    }

    function enqueueWrite(key, action) {
      const previous = writes.get(key) || clearAllInFlight;
      const epoch = consentEpoch;
      const extEpoch = externalWriteEpoch;
      const scopeEpoch = getScopeWriteEpoch(key);
      const run = async () => {
        if (!enabled || epoch !== consentEpoch || extEpoch !== externalWriteEpoch || scopeEpoch !== getScopeWriteEpoch(key)) {
          return { ok: true, skipped: true };
        }
        let result;
        try { result = await action(); } catch { result = { ok: false }; }
        if (enabled && !disposed && epoch === consentEpoch && extEpoch === externalWriteEpoch && scopeEpoch === getScopeWriteEpoch(key)) {
          if (result?.ok === false && !writeErrorVisible) {
            emitToast(getDraftsCopy(getLangNow()).writeFailedToast, 'err', { persistent: true, key: 'composer-draft-write' });
          } else if (result?.ok !== false && writeErrorVisible) {
            try { options.onDismissToast?.('composer-draft-write'); } catch { }
          }
          writeErrorVisible = result?.ok === false;
        }
        return result;
      };
      const current = previous ? previous.then(run) : run();
      writes.set(key, current);
      void current.then(() => { if (writes.get(key) === current) writes.delete(key); });
      return current;
    }
    const dismissedSignatures = new Set();
    const remoteKnownScopes = new Set();

    const getLangNow = () => (typeof options.getLang === 'function' ? (options.getLang() || currentLang) : currentLang);
    const getThemeNow = () => (typeof options.getTheme === 'function' ? (options.getTheme() === 'light' ? 'light' : 'dark') : currentTheme);
    const isProgrammaticSubmitNow = () => {
      if (typeof options.isProgrammaticSubmitActive !== 'function') return false;
      try {
        const active = Boolean(options.isProgrammaticSubmitActive());
        if (active) lastProgrammaticSubmitAt = nowFn();
        return active;
      } catch {
        return false;
      }
    };
    const isInProgrammaticSubmitGraceWindow = () => (
      isProgrammaticSubmitNow()
      || (lastProgrammaticSubmitAt > 0 && (nowFn() - lastProgrammaticSubmitAt) <= PROGRAMMATIC_SUBMIT_COOLDOWN_MS)
    );

    function noteProgrammaticSubmit() {
      cancelEditorSample();
      lastProgrammaticSubmitAt = nowFn();
    }

    function isProgrammaticResidue(text) {
      return isInProgrammaticSubmitGraceWindow() && /^(?:\/compact|\[\/compact\]\(slashCommand;compact\))?$/i.test(text.trim());
    }

    function resolveVoiceComposer(node) {
      const el = node && node.nodeType === 1 ? node : node?.parentElement;
      if (!el || typeof el.closest !== 'function') return null;
      return el.closest('.surface-composer, [data-testid="agent-input-box"]') || null;
    }

    function getVoiceGuard() {
      if (!voiceGuard) {
        const tp = getTypingPredictorApi();
        voiceGuard = (tp && typeof tp.createVoiceGuard === 'function')
          ? tp.createVoiceGuard()
          : createFallbackVoiceGuard();
      }
      return voiceGuard;
    }

    function cancelBannerReposition() {
      if (bannerRepositionHandle === null) return;
      if (bannerRepositionHandle.frame != null) win?.cancelAnimationFrame?.(bannerRepositionHandle.frame);
      clearTimeout(bannerRepositionHandle.timer);
      bannerRepositionHandle = null;
    }

    function isBannerModalDialogOpen() {
      if (!bannerHost || bannerHost.isConnected === false) return false;
      if (bannerHost.shadowRoot && typeof bannerHost.shadowRoot.querySelector === 'function') {
        if (bannerHost.shadowRoot.querySelector('dialog[open]')) return true;
      }
      if (!bannerHost.shadowRoot && typeof bannerHost.querySelector === 'function') {
        if (bannerHost.querySelector('dialog[open]')) return true;
      }
      return false;
    }

    function scheduleBannerReposition() {
      if (disposed || !started || !bannerHost || !activeBannerWrap) return;
      if (isDocOrWindowMinimized(doc, win)) {
        cancelBannerReposition();
        bannerRepositionDeferredWhileHidden = true;
        return;
      }
      if (bannerRepositionHandle !== null) return;
      const run = () => {
        cancelBannerReposition();
        if (isDocOrWindowMinimized(doc, win)) {
          bannerRepositionDeferredWhileHidden = true;
          return;
        }
        bannerRepositionDeferredWhileHidden = false;
        onWindowResize();
      };
      bannerRepositionHandle = { timer: setTimeout(run, 32) };
      if (typeof win?.requestAnimationFrame === 'function') bannerRepositionHandle.frame = win.requestAnimationFrame(run);
    }

    function detachBannerLayoutObservers() {
      cancelBannerReposition();
      bannerRepositionDeferredWhileHidden = false;
      if (bannerLayoutObserver) {
        try { bannerLayoutObserver.disconnect(); } catch { }
        bannerLayoutObserver = null;
      }
      if (bannerPortalObserver) {
        try { bannerPortalObserver.disconnect(); } catch { }
        bannerPortalObserver = null;
      }
      if (bannerResizeObserver) {
        try { bannerResizeObserver.disconnect(); } catch { }
        bannerResizeObserver = null;
      }
    }

    const CHAT_FLOW_TESTIDS = new Set([
      'conversation-view',
      'message-list',
      'agent-response',
      'user-message',
      'user-input-step',
      'cascade-message',
      'assistant-message',
      'autoscroll-viewport'
    ]);

    function pruneDisconnectedConvViews() {
      let pruned = false;
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          pruned = true;
        }
      }
      return pruned;
    }

    function refreshCachedConvViews(force = false, allowTtlRescan = true) {
      const pruned = pruneDisconnectedConvViews();
      const now = nowFn();
      const shouldScan = force || pruned || cachedConvViews.size === 0 || (allowTtlRescan && (now - cachedConvViewsScanAt) >= 400);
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
    }

    function getPrimaryCachedConvView() {
      refreshCachedConvViews();
      for (const view of cachedConvViews) {
        if (view && view.isConnected !== false) return view;
      }
      return null;
    }

    function isChatMessageNodeFast(node) {
      if (!node || node.nodeType !== 1) return false;
      const tid = node.getAttribute?.('data-testid');
      if (tid && CHAT_FLOW_TESTIDS.has(tid)) {
        if (tid === 'conversation-view' && node.isConnected !== false) cachedConvViews.add(node);
        return true;
      }
      return false;
    }

    function isInChatMessagesOutsideAnchorFast(target, anchorEl) {
      if (!target) return false;
      const el = target.nodeType === 1 ? target : (target.parentElement || target.parentNode);
      if (!el || el.nodeType !== 1) return false;
      if (anchorEl && (el === anchorEl || nodeContains(anchorEl, el) || nodeContains(el, anchorEl))) {
        return false;
      }
      const directTid = el.getAttribute?.('data-testid');
      if (directTid && CHAT_FLOW_TESTIDS.has(directTid)) {
        if (directTid === 'conversation-view' && el.isConnected !== false) cachedConvViews.add(el);
        return true;
      }
      for (const view of cachedConvViews) {
        if (!view || view.isConnected === false) {
          cachedConvViews.delete(view);
          continue;
        }
        if (el === view || nodeContains(view, el)) return true;
      }
      let cur = el.parentElement;
      for (let step = 0; step < 16 && cur && cur.nodeType === 1; step += 1) {
        if (cur === doc?.body || cur === doc?.documentElement) return false;
        if (anchorEl && (cur === anchorEl || nodeContains(cur, anchorEl))) return false;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'conversation-view') {
          cachedConvViews.add(cur);
          return true;
        }
        if (tid && CHAT_FLOW_TESTIDS.has(tid)) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function isPotentialOverlayNode(node) {
      if (!node || node.nodeType !== 1) return false;
      if (node === bannerHost || node === activeBannerWrap) return false;
      if (isChatMessageNodeFast(node)) return false;
      try {
        if (typeof node.matches === 'function' && node.matches(COMPOSER_OVERLAP_BAR_SELECTOR)) return true;
        if (typeof node.closest === 'function' && node.closest(COMPOSER_OVERLAP_BAR_SELECTOR)) return true;
        if (node.childElementCount > 0) {
          if (node.childElementCount === 1 && isChatMessageNodeFast(node.firstElementChild)) return false;
          if (typeof node.querySelector === 'function' && node.querySelector(COMPOSER_OVERLAP_BAR_SELECTOR)) return true;
        }
      } catch { }
      return false;
    }

    function resolveBannerLayoutObserverRoot(editorEl, anchor) {
      const fallback = anchor || editorEl || null;
      if (!fallback || !doc) return fallback;
      const docBody = doc.body || null;
      const docEl = doc.documentElement || null;
      const isDocRoot = (node) => !node || node === doc || node === docBody || node === docEl;
      const managedEditors = collectManagedComposerEditors(doc);
      const hasOtherEditor = (container) => {
        if (!container || managedEditors.length <= 1) return false;
        for (let i = 0; i < managedEditors.length; i += 1) {
          const other = managedEditors[i];
          if (other && other !== editorEl && nodeContains(container, other)) return true;
        }
        return false;
      };

      const splitPanes = collectSplitPaneContainers(doc);
      if (splitPanes.length >= 2) {
        const ownPane = splitPanes.find((pane) => !isDocRoot(pane) && nodeContains(pane, fallback) && !hasOtherEditor(pane));
        if (ownPane) return ownPane;
      }

      const preferredSelectors = ['[data-pane-id]', '[data-testid="conversation-view"]', '.agy-home'];
      for (let i = 0; i < preferredSelectors.length; i += 1) {
        let matched = null;
        try {
          matched = fallback.closest?.(preferredSelectors[i]) || editorEl?.closest?.(preferredSelectors[i]) || null;
        } catch {
          matched = null;
        }
        if (matched && !isDocRoot(matched) && !hasOtherEditor(matched)) {
          return matched;
        }
      }

      let best = fallback;
      let cur = fallback.parentElement || null;
      for (let step = 0; step < 3 && cur && !isDocRoot(cur); step += 1) {
        if (hasOtherEditor(cur)) break;
        best = cur;
        cur = cur.parentElement || null;
      }
      return best;
    }

    function attachBannerLayoutObservers(editorEl) {
      detachBannerLayoutObservers();
      if (!doc || !bannerHost) return;
      refreshCachedConvViews(true);
      const anchor = editorEl?.closest?.('.surface-composer, [data-testid="agent-input-box"]') || editorEl;
      const observeRoot = resolveBannerLayoutObserverRoot(editorEl, anchor);
      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (Observer && observeRoot) {
        try {
          bannerLayoutObserver = new Observer((records) => {
            if (disposed || !started || !bannerHost || !activeBannerWrap || bannerRepositionHandle !== null) return;
            if (!records || records.length === 0) return;
            pruneDisconnectedConvViews();
            let overlayChecks = 0;
            for (let i = 0; i < records.length; i += 1) {
              const rec = records[i];
              if (!rec) continue;
              const tgt = rec.target;
              if (!tgt) continue;
              if (tgt === bannerHost || bannerHost?.contains?.(tgt)) continue;
              if (isInChatMessagesOutsideAnchorFast(tgt, anchor)) continue;
              if (rec.type === 'attributes') {
                if (tgt === anchor || isPotentialOverlayNode(tgt)) {
                  scheduleBannerReposition();
                  return;
                }
              } else if (rec.type === 'childList') {
                const added = rec.addedNodes;
                const removed = rec.removedNodes;
                const addedLen = added ? added.length : 0;
                const removedLen = removed ? removed.length : 0;
                for (let j = 0; j < addedLen; j += 1) {
                  const n = added[j];
                  if (!n || n.nodeType !== 1) continue;
                  if (n === anchor || n.contains?.(anchor)) {
                    scheduleBannerReposition();
                    return;
                  }
                  if (isChatMessageNodeFast(n)) continue;
                  if (overlayChecks < 32) {
                    overlayChecks += 1;
                    if (isPotentialOverlayNode(n)) {
                      scheduleBannerReposition();
                      return;
                    }
                  }
                }
                for (let j = 0; j < removedLen; j += 1) {
                  const n = removed[j];
                  if (!n || n.nodeType !== 1) continue;
                  if (n === anchor || n.contains?.(anchor)) {
                    scheduleBannerReposition();
                    return;
                  }
                  if (isChatMessageNodeFast(n)) continue;
                  if (overlayChecks < 32) {
                    overlayChecks += 1;
                    if (isPotentialOverlayNode(n)) {
                      scheduleBannerReposition();
                      return;
                    }
                  }
                }
              }
            }
          });
          bannerLayoutObserver.observe(observeRoot, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['hidden', 'style', 'class', 'aria-hidden']
          });
        } catch {
          bannerLayoutObserver = null;
        }
      }
      if (Observer && doc.body && observeRoot !== doc.body) {
        try {
          bannerPortalObserver = new Observer((records) => {
            if (disposed || !started || !bannerHost || !activeBannerWrap || bannerRepositionHandle !== null) return;
            if (!records || records.length === 0) return;
            let overlayChecks = 0;
            for (let i = 0; i < records.length; i += 1) {
              const rec = records[i];
              if (!rec || rec.type !== 'childList') continue;
              const lists = [rec.addedNodes, rec.removedNodes];
              for (let k = 0; k < lists.length; k += 1) {
                const nodes = lists[k];
                const len = nodes ? nodes.length : 0;
                for (let j = 0; j < len; j += 1) {
                  const n = nodes[j];
                  if (!n || n.nodeType !== 1 || n === bannerHost || bannerHost?.contains?.(n)) continue;
                  if (n === anchor || n.contains?.(anchor)) {
                    scheduleBannerReposition();
                    return;
                  }
                  if (overlayChecks < 32) {
                    overlayChecks += 1;
                    if (isPotentialOverlayNode(n)) {
                      scheduleBannerReposition();
                      return;
                    }
                  }
                }
              }
            }
          });
          bannerPortalObserver.observe(doc.body, { childList: true });
        } catch {
          bannerPortalObserver = null;
        }
      }
      const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (RO && anchor && typeof anchor === 'object') {
        try {
          bannerResizeObserver = new RO(() => { scheduleBannerReposition(); });
          bannerResizeObserver.observe(anchor);
        } catch {
          bannerResizeObserver = null;
        }
      }
    }

    function detachBannerVoiceObserver() {
      if (bannerVoiceObserver) {
        try { bannerVoiceObserver.disconnect(); } catch { }
        bannerVoiceObserver = null;
      }
    }

    function attachBannerVoiceObserver(editorEl) {
      detachBannerVoiceObserver();
      if (!editorEl) return;
      refreshCachedConvViews(true);
      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!Observer) return;
      const composerRoot = composerFor(editorEl) || editorEl;
      try {
        bannerVoiceObserver = new Observer((records) => {
          if (disposed || !started || !bannerHost || isProgrammaticSubmitNow()) return;
          if (editorEl.isConnected === false) {
            detachBannerVoiceObserver();
            return;
          }
          if (Array.isArray(records) && records.length > 0) {
            pruneDisconnectedConvViews();
            let relevant = false;
            for (let i = 0; i < records.length; i += 1) {
              const tgt = records[i]?.target;
              if (!tgt || tgt === bannerHost || bannerHost?.contains?.(tgt)) continue;
              if (isInChatMessagesOutsideAnchorFast(tgt, composerRoot)) continue;
              relevant = true;
              break;
            }
            if (!relevant) return;
          }
          const current = readEditorText(editorEl);
          if (isProgrammaticResidue(current)) return;
          if (getVoiceGuard().active(editorEl) || current.trim() !== '') {
            hideRecoveryBanner();
          }
        });
        bannerVoiceObserver.observe(editorEl, { characterData: true, childList: true, subtree: true });
        getVoiceGuard().observe(bannerVoiceObserver, editorEl);
      } catch {
        bannerVoiceObserver = null;
      }
    }

    function syncBannerHostTheme(opts = {}) {
      if (!bannerHost || bannerHost.isConnected === false) return;
      const theme = getThemeNow();
      if (!opts?.skipHostTarget) {
        try { bannerHost.setAttribute?.('data-theme', theme); } catch { }
        if (typeof options.syncThemeTarget === 'function') {
          try { options.syncThemeTarget(bannerHost); } catch { }
        }
      }
      const wrap = activeBannerWrap || bannerHost.shadowRoot?.querySelector?.('[data-testid="ag-composer-draft-banner"]');
      try { wrap?.setAttribute?.('data-theme', theme); } catch { }
    }

    function onHostThemePaletteChange() {
      if (!started || disposed) return;
      syncBannerHostTheme();
    }

    function detachActiveDraftObserver() {
      if (activeDraftObserver) {
        try { activeDraftObserver.disconnect(); } catch { }
        activeDraftObserver = null;
      }
      activeDraftObservedEditor = null;
      activeDraftObservedScope = '';
    }

    function attachActiveDraftObserver(scopeKey, editorEl) {
      if (!enabled || disposed || !started || !scopeKey || !editorEl) {
        detachActiveDraftObserver();
        return;
      }
      if (activeDraftObserver && activeDraftObservedEditor === editorEl && activeDraftObservedScope === scopeKey) {
        return;
      }
      detachActiveDraftObserver();
      refreshCachedConvViews(true);
      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!Observer) return;
      try {
        activeDraftObservedEditor = editorEl;
        activeDraftObservedScope = scopeKey;
        const observedRoot = composerFor(editorEl) || editorEl;
        activeDraftObserver = new Observer((records) => {
          if (!enabled || disposed || !started || isRestoring || isComposing || scopePending || isProgrammaticSubmitNow()) return;
          if (editorEl.isConnected === false || editorEl !== activeEditor) return;
          if (Array.isArray(records) && records.length > 0) {
            pruneDisconnectedConvViews();
            let relevant = false;
            for (let i = 0; i < records.length; i += 1) {
              const tgt = records[i]?.target;
              if (!tgt || tgt === bannerHost || bannerHost?.contains?.(tgt)) continue;
              if (isInChatMessagesOutsideAnchorFast(tgt, observedRoot)) continue;
              relevant = true;
              break;
            }
            if (!relevant) return;
          }
          const liveScope = resolveCurrentScopeKey(editorEl);
          if (!liveScope || liveScope !== scopeKey || activeScopeKey !== scopeKey) {
            if (pendingSend && pendingSend.scopeKey === scopeKey && scopeKey.startsWith('draft:new:')) {
              syncScope();
            }
            return;
          }
          const text = readEditorText(editorEl);
          if (isProgrammaticResidue(text)) return;
          if (!text.trim() && !hasNativeFiles(editorEl)) {
            handleEmptyEditor(editorEl);
          }
        });
        activeDraftObserver.observe(observedRoot, { characterData: true, childList: true, subtree: true });
      } catch {
        detachActiveDraftObserver();
      }
    }

    function emitToast(message, tone = 'info', toastOpts = null) {
      if (typeof options.onToast === 'function') {
        try {
          if (toastOpts && typeof toastOpts === 'object' && Object.keys(toastOpts).length > 0) {
            options.onToast(String(message || ''), tone, toastOpts);
          } else {
            options.onToast(String(message || ''), tone);
          }
        } catch { }
      }
    }

    function readLocalCache() {
      try {
        if (!storage) return memory;
        if (typeof storage.getItem !== 'function') return createSafeCacheMap();
        const raw = storage.getItem(LOCAL_CACHE_KEY);
        if (!raw) return createSafeCacheMap();
        return sanitizeLocalCache(JSON.parse(raw), nowFn());
      } catch {
        return createSafeCacheMap();
      }
    }

    function writeLocalCache(map) {
      try {
        if (!storage) {
          memory = map;
          if (Object.keys(memory).length > policy.maxEntries) memory = Object.assign(createSafeCacheMap(),
            Object.fromEntries(Object.entries(memory).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, policy.maxEntries)));
          return;
        }
        if (typeof storage.setItem !== 'function') return;
        const clean = sanitizeLocalCache(map, nowFn());
        storage.setItem(LOCAL_CACHE_KEY, JSON.stringify(clean));
      } catch { }
    }

    function applyScopePendingFallback(rawState) {
      if (!rawState || !rawState.pending) return rawState;
      if (scopePendingSince > 0 && (nowFn() - scopePendingSince) >= SCOPE_PENDING_FALLBACK_MS) {
        if (rawState.fallbackLabel) {
          return {
            scopeKey: normalizeScopeKey('', `project-label:${rawState.fallbackLabel}`),
            pending: false,
            settledByFallback: true
          };
        }
        return {
          scopeKey: normalizeScopeKey('', 'project-unscoped'),
          pending: false,
          settledByFallback: true
        };
      }
      return rawState;
    }

    function resolveScopeState(editorEl = findMainComposerEditor(doc, { window: win })) {
      let rawScope = '';
      if (typeof options.getScopeKey === 'function') {
        try { rawScope = String(options.getScopeKey(editorEl) || '').trim(); } catch { }
      } else {
        try {
          const route = parseSplitPaneRoute(win);
          const paneCascadeId = readEditorPaneCascadeId(editorEl, route.slots);
          if (paneCascadeId) {
            rawScope = paneCascadeId;
          } else if (route.focusedSlot === '_new' && !route.slots.includes('_new')) {
            rawScope = '';
          } else if (route.isSplit && editorEl) {
            const slotIdx = resolveEditorSplitSlotIndex(doc, editorEl);
            if (slotIdx >= 0 && slotIdx < route.slots.length) {
              const slotScope = route.slots[slotIdx];
              rawScope = slotScope === '_new' ? '' : slotScope;
            } else if (route.focusedSlot === '_new') {
              rawScope = '';
            } else if (route.focusedSlot) {
              rawScope = route.focusedSlot;
            } else if (route.slots.length > 0) {
              rawScope = route.slots[0] === '_new' ? '' : route.slots[0];
            }
          } else if (route.focusedSlot === '_new') {
            rawScope = '';
          } else if (route.focusedSlot) {
            rawScope = route.focusedSlot;
          } else if (route.slots.length > 0) {
            rawScope = route.slots[0] === '_new' ? '' : route.slots[0];
          }
        } catch { }
      }
      const strictScope = normalizeStrictScopeKey(rawScope);
      if (strictScope && strictScope !== 'default') {
        return { scopeKey: strictScope, pending: false };
      }
      if (typeof options.resolveProjectScope === 'function') {
        try {
          const res = options.resolveProjectScope(editorEl);
          if (res && typeof res === 'object') {
            if (res.pending) {
              return applyScopePendingFallback({
                scopeKey: '',
                pending: true,
                conflictWithNonProject: Boolean(res.conflictWithNonProject),
                fallbackLabel: String(res.fallbackLabel || '').trim()
              });
            }
            const pid = String(res.projectId || '').trim() || 'default';
            return { scopeKey: normalizeScopeKey('', pid), pending: false };
          }
        } catch { }
      }
      if (typeof options.getProjectId === 'function') {
        const explicitAttr = editorProjectId(editorEl);
        if (explicitAttr) return { scopeKey: normalizeScopeKey('', explicitAttr), pending: false };
        try {
          const res = options.getProjectId(editorEl);
          if (res && typeof res === 'object') {
            if (res.pending) {
              return applyScopePendingFallback({
                scopeKey: '',
                pending: true,
                conflictWithNonProject: Boolean(res.conflictWithNonProject),
                fallbackLabel: String(res.fallbackLabel || '').trim()
              });
            }
            const pid = String(res.projectId || '').trim() || 'default';
            return { scopeKey: normalizeScopeKey('', pid), pending: false };
          }
          const pid = String(res || '').trim() || 'default';
          return { scopeKey: normalizeScopeKey('', pid), pending: false };
        } catch { }
        return { scopeKey: normalizeScopeKey('', 'default'), pending: false };
      }
      const resolved = resolveHomeProjectScope({ document: doc, window: win, editorEl });
      if (resolved.pending) {
        return applyScopePendingFallback({
          scopeKey: '',
          pending: true,
          conflictWithNonProject: Boolean(resolved.conflictWithNonProject),
          fallbackLabel: String(resolved.fallbackLabel || '').trim()
        });
      }
      return { scopeKey: normalizeScopeKey('', resolved.projectId || 'default'), pending: false };
    }

    function resolveCurrentScopeKey(editorEl = findMainComposerEditor(doc, { window: win })) {
      const st = resolveScopeState(editorEl);
      return st.pending ? '' : st.scopeKey;
    }

    function clearScopeAlignmentTimers() {
      for (const t of scopeAlignmentTimers) clearTimeout(t);
      scopeAlignmentTimers.clear();
    }

    function scheduleScopeAlignmentCheck() {
      if (!enabled || disposed || !started || scopeAlignmentTimers.size > 0) return;
      for (const delay of SCOPE_ALIGN_CHECK_DELAYS_MS) {
        const timer = setTimeout(() => {
          scopeAlignmentTimers.delete(timer);
          if (!enabled || disposed || !started || !scopePending) return;
          syncScope();
        }, delay);
        timer.unref?.();
        scopeAlignmentTimers.add(timer);
      }
    }

    function detachProjectSelectorObserver() {
      if (projectSelectorObserver) {
        try { projectSelectorObserver.disconnect(); } catch { }
        projectSelectorObserver = null;
      }
      projectSelectorObservedRoot = null;
    }

    function syncProjectSelectorObserver(editorEl) {
      if (!enabled || disposed || !started || !doc) {
        detachProjectSelectorObserver();
        return;
      }
      const isHomeContext = Boolean(
        scopePending
        || (activeScopeKey && activeScopeKey.startsWith('draft:new:'))
        || editorEl?.closest?.('.agy-home')
      );
      if (!isHomeContext) {
        detachProjectSelectorObserver();
        return;
      }
      const trigger = findProjectSelectorTrigger(doc, editorEl);
      const observeRoot = editorEl?.closest?.('.agy-home') || trigger || null;
      if (!observeRoot) {
        detachProjectSelectorObserver();
        return;
      }
      if (projectSelectorObserver && projectSelectorObservedRoot === observeRoot) return;
      detachProjectSelectorObserver();
      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!Observer) return;
      try {
        projectSelectorObservedRoot = observeRoot;
        let queued = false;
        projectSelectorObserver = new Observer((records) => {
          if (!enabled || disposed || !started || doc?.hidden === true || !records || records.length === 0) return;
          refreshCachedConvViews();
          let relevant = false;
          let changedTarget = null;
          for (let i = 0; i < records.length; i += 1) {
            const rec = records[i];
            if (!rec) continue;
            const t = rec.target;
            if (!t) continue;
            if (isInChatMessagesOutsideAnchorFast(t, trigger)) continue;
            if (rec.type === 'attributes') {
              if (t.getAttribute?.('data-testid') === 'project-selector-trigger' || t === trigger) {
                relevant = true;
                changedTarget = t;
                break;
              }
            } else if (rec.type === 'childList') {
              const added = rec.addedNodes;
              const removed = rec.removedNodes;
              const addedLen = added ? added.length : 0;
              const removedLen = removed ? removed.length : 0;
              for (let j = 0; j < addedLen; j += 1) {
                const n = added[j];
                if (!n || n.nodeType !== 1 || isChatMessageNodeFast(n)) continue;
                if (n.getAttribute?.('data-testid') === 'project-selector-trigger' || (n.childElementCount > 0 && n.querySelector?.('[data-testid="project-selector-trigger"]'))) {
                  relevant = true;
                  changedTarget = n;
                  break;
                }
              }
              if (relevant) break;
              for (let j = 0; j < removedLen; j += 1) {
                const n = removed[j];
                if (!n || n.nodeType !== 1 || isChatMessageNodeFast(n)) continue;
                if (n.getAttribute?.('data-testid') === 'project-selector-trigger' || (n.childElementCount > 0 && n.querySelector?.('[data-testid="project-selector-trigger"]'))) {
                  relevant = true;
                  changedTarget = t;
                  break;
                }
              }
              if (relevant) break;
            }
          }
          if (!relevant || queued) return;
          queued = true;
          const run = () => {
            queued = false;
            if (!enabled || disposed || !started) return;
            const targetEd = findEditorFromNodeContext(
              changedTarget || observeRoot,
              collectManagedComposerEditors(doc),
              collectSplitPaneContainers(doc)
            ) || ((editorEl && editorEl.isConnected !== false) ? editorEl : undefined);
            syncScope({ editorEl: targetEd, triggerEl: changedTarget || observeRoot });
          };
          if (typeof queueMicrotask === 'function') queueMicrotask(run);
          else Promise.resolve().then(run);
        });
        const isTriggerItself = observeRoot === trigger;
        projectSelectorObserver.observe(observeRoot, {
          attributes: true,
          attributeFilter: ['data-project-selection', 'data-project-id', 'data-workspace-id'],
          ...(isTriggerItself ? {} : { subtree: true, childList: true })
        });
      } catch {
        detachProjectSelectorObserver();
      }
    }

    function pruneSubmittedFingerprints(now = nowFn()) {
      for (const [fp, entry] of recentlySubmittedFingerprints.entries()) {
        if (!entry || (now - entry.at) > RECENT_SUBMIT_FINGERPRINT_TTL_MS) {
          recentlySubmittedFingerprints.delete(fp);
        }
      }
      while (recentlySubmittedFingerprints.size > RECENT_SUBMIT_FINGERPRINT_MAX) {
        const oldestKey = recentlySubmittedFingerprints.keys().next().value;
        if (!oldestKey) break;
        recentlySubmittedFingerprints.delete(oldestKey);
      }
    }

    function recordSubmittedFingerprint(rawText, scopeKey = '') {
      const fp = hashPromptFingerprint(rawText);
      if (!fp) return;
      const now = nowFn();
      pruneSubmittedFingerprints(now);
      recentlySubmittedFingerprints.set(fp, { at: now, scopeKey: String(scopeKey || '') });
    }

    function unmarkSubmittedFingerprint(rawText) {
      const fp = hashPromptFingerprint(rawText);
      if (fp) recentlySubmittedFingerprints.delete(fp);
    }

    function isRecentlySubmittedDraft(scopeKey, draft) {
      if (!draft || typeof draft.text !== 'string' || !draft.text.trim()) return false;
      if (draft.files && draft.files.length > 0) return false;
      const fp = hashPromptFingerprint(draft.text);
      if (!fp) return false;
      const now = nowFn();
      pruneSubmittedFingerprints(now);
      const entry = recentlySubmittedFingerprints.get(fp);
      if (!entry) return false;
      if (scopeKey && !scopeKey.startsWith('draft:new:') && entry.scopeKey && entry.scopeKey !== scopeKey) {
        return false;
      }
      const draftTs = Number(draft.updatedAt || 0);
      if (Number.isFinite(draftTs) && draftTs > entry.at + 2000) {
        return false;
      }
      return true;
    }

    function cancelInFlightNewChatSend() {
      for (const t of inFlightSendTimers) clearTimeout(t);
      inFlightSendTimers.clear();
      if (inFlightSendCheckRaf !== null) {
        try { (win?.cancelAnimationFrame || cancelAnimationFrame)?.(inFlightSendCheckRaf); } catch { }
        inFlightSendCheckRaf = null;
      }
      if (inFlightSendCheckTimer !== null) {
        clearTimeout(inFlightSendCheckTimer);
        inFlightSendCheckTimer = null;
      }
      if (inFlightSendObserver) {
        try { inFlightSendObserver.disconnect(); } catch { }
        inFlightSendObserver = null;
      }
      inFlightNewChatSend = null;
    }

    function readFirstDomUserMessageText(targetUuid) {
      if (!doc || typeof doc.querySelector !== 'function') return '';
      let root = null;
      if (targetUuid) {
        try {
          root = doc.querySelector?.(`[data-cascade-id="${targetUuid}"], [data-conversation-id="${targetUuid}"], [data-session-id="${targetUuid}"]`) || null;
        } catch { root = null; }
      }
      if (!root) {
        try { root = getPrimaryCachedConvView() || doc; } catch { root = doc; }
      }
      try {
        const first = root.querySelector?.(USER_MSG_BUBBLE_SELECTOR);
        if (first && first.isConnected !== false) {
          if (!first.closest?.('#ag-context-meter, [data-ag-ws-owned="true"], .surface-composer, [data-testid="agent-input-box"]')) {
            const txt = String(first.innerText ?? first.textContent ?? '').trim();
            if (txt) return txt;
          }
          if (typeof root.querySelectorAll === 'function') {
            const nodes = root.querySelectorAll(USER_MSG_BUBBLE_SELECTOR) || [];
            const limit = Math.min(nodes.length, 16);
            for (let i = 0; i < limit; i += 1) {
              const node = nodes[i];
              if (!node || node.isConnected === false) continue;
              if (node.closest?.('#ag-context-meter, [data-ag-ws-owned="true"], .surface-composer, [data-testid="agent-input-box"]')) continue;
              const txt = String(node.innerText ?? node.textContent ?? '').trim();
              if (txt) return txt;
            }
          }
        }
      } catch { }
      return '';
    }

    function readFirstUserMessageCandidates(targetUuid) {
      const list = [];
      const pushCand = (text, isPreview, maxLen, source) => {
        const s = String(text || '').trim();
        if (!s) return;
        list.push({ text: s, isPreview: Boolean(isPreview), maxLen: Number(maxLen) || 0, source });
      };
      const domText = readFirstDomUserMessageText(targetUuid);
      if (domText) pushCand(domText, false, 0, 'dom');
      if (typeof options.getFirstUserMessage === 'function') {
        try {
          const hostMsg = options.getFirstUserMessage(targetUuid);
          if (typeof hostMsg === 'string') {
            pushCand(hostMsg, false, 0, 'host');
          } else if (Array.isArray(hostMsg)) {
            for (const item of hostMsg) {
              if (typeof item === 'string') pushCand(item, false, 0, 'host');
              else if (item && typeof item === 'object') pushCand(item.text, item.isPreview, item.maxLen, 'host');
            }
          } else if (hostMsg && typeof hostMsg === 'object') {
            if (Array.isArray(hostMsg.candidates) && hostMsg.candidates.length) {
              for (const item of hostMsg.candidates) {
                if (typeof item === 'string') pushCand(item, false, 0, 'host');
                else if (item && typeof item === 'object') pushCand(item.text, item.isPreview, item.maxLen, 'host');
              }
            } else if (typeof hostMsg.text === 'string') {
              pushCand(hostMsg.text, hostMsg.isPreview, hostMsg.maxLen, 'host');
            }
          }
        } catch { }
      }
      return list;
    }

    function matchesAnyFirstUserMessage(draftText, candidates) {
      if (!Array.isArray(candidates) || !candidates.length) return false;
      for (const c of candidates) {
        if (!c || !c.text) continue;
        if (matchesFirstUserMessage(draftText, c.text, { isPreview: c.isPreview, maxLen: c.maxLen })) {
          return true;
        }
      }
      return false;
    }

    function confirmInFlightNewChatSend() {
      if (!inFlightNewChatSend) return false;
      const rec = inFlightNewChatSend;
      cancelInFlightNewChatSend();
      if (rec.submittedText) recordSubmittedFingerprint(rec.submittedText, rec.prevScope);
      deleteDraftForScope(rec.prevScope, { forceRemote: true });
      removeFirstTurnReconcile(rec.targetUuid);
      return true;
    }

    function checkInFlightNewChatSend(currentEditor = activeEditor) {
      if (!inFlightNewChatSend) return false;
      const rec = inFlightNewChatSend;
      const outgoing = rec.outgoingEditor;
      const outgoingGoneOrEmpty = Boolean(
        !outgoing
        || isDisconnectedNode(outgoing)
        || !isVisibleComposerNode(outgoing)
        || (readEditorText(outgoing).trim() === '' && !hasNativeFiles(outgoing))
      );
      const liveEd = currentEditor || findMainComposerEditor(doc, { window: win });
      const newEditorEmpty = Boolean(
        liveEd
        && liveEd.isConnected !== false
        && readEditorText(liveEd).trim() === ''
        && !hasNativeFiles(liveEd)
      );
      const newDistinctEditorEmpty = Boolean(
        UUID_RE.test(activeScopeKey)
        && activeScopeKey === rec.targetUuid
        && liveEd
        && liveEd !== outgoing
        && newEditorEmpty
      );
      if ((outgoingGoneOrEmpty && (newEditorEmpty || !liveEd)) || newDistinctEditorEmpty) {
        return confirmInFlightNewChatSend();
      }
      if (liveEd && liveEd === outgoing && newEditorEmpty) {
        return confirmInFlightNewChatSend();
      }
      const candidates = readFirstUserMessageCandidates(rec.targetUuid);
      if (candidates.length && (!rec.submittedText || matchesAnyFirstUserMessage(rec.submittedText, candidates))) {
        return confirmInFlightNewChatSend();
      }
      if ((nowFn() - rec.startedAt) >= IN_FLIGHT_NEW_CHAT_WINDOW_MS) {
        if (UUID_RE.test(activeScopeKey) && newEditorEmpty) {
          return confirmInFlightNewChatSend();
        }
        cancelInFlightNewChatSend();
        return false;
      }
      return false;
    }

    function startInFlightNewChatSend(info) {
      cancelInFlightNewChatSend();
      inFlightNewChatSend = {
        ...info,
        startedAt: nowFn()
      };
      if (checkInFlightNewChatSend(info.newEditor)) return;
      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (Observer) {
        const scheduleInFlightCheck = () => {
          if (inFlightSendCheckRaf !== null || inFlightSendCheckTimer !== null) return;
          const runCheck = () => {
            inFlightSendCheckRaf = null;
            inFlightSendCheckTimer = null;
            if (!enabled || disposed || !started || !inFlightNewChatSend) return;
            checkInFlightNewChatSend();
          };
          const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
          if (typeof rafFn === 'function') {
            inFlightSendCheckRaf = rafFn(runCheck);
          } else {
            inFlightSendCheckTimer = setTimeout(runCheck, 0);
            inFlightSendCheckTimer.unref?.();
          }
        };
        try {
          inFlightSendObserver = new Observer(() => {
            if (!enabled || disposed || !started || !inFlightNewChatSend) return;
            scheduleInFlightCheck();
          });
          const targets = new Set();
          if (info.outgoingEditor && !isDisconnectedNode(info.outgoingEditor)) {
            targets.add(composerFor(info.outgoingEditor) || info.outgoingEditor);
          }
          if (info.newEditor && !isDisconnectedNode(info.newEditor)) {
            targets.add(composerFor(info.newEditor) || info.newEditor);
          }
          const convView = doc?.querySelector?.(`[data-cascade-id="${info.targetUuid}"], [data-testid="conversation-view"]`);
          if (convView && convView.isConnected !== false) targets.add(convView);
          for (const t of targets) {
            try { inFlightSendObserver.observe(t, { childList: true, subtree: true, characterData: true }); } catch { }
          }
        } catch {
          if (inFlightSendObserver) { try { inFlightSendObserver.disconnect(); } catch { } }
          inFlightSendObserver = null;
        }
      }
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => { if (inFlightNewChatSend) checkInFlightNewChatSend(); });
      }
      for (const delay of IN_FLIGHT_NEW_CHAT_CHECK_DELAYS_MS) {
        const timer = setTimeout(() => {
          inFlightSendTimers.delete(timer);
          if (!enabled || disposed || !started || !inFlightNewChatSend) return;
          checkInFlightNewChatSend();
        }, delay);
        timer.unref?.();
        inFlightSendTimers.add(timer);
      }
    }

    function removeFirstTurnReconcile(targetUuid) {
      const entry = firstTurnReconciles.get(targetUuid);
      if (!entry) return;
      for (const t of entry.timers) clearTimeout(t);
      entry.timers.clear();
      if (entry.reconcileRaf !== null && entry.reconcileRaf !== undefined) {
        try { (win?.cancelAnimationFrame || cancelAnimationFrame)?.(entry.reconcileRaf); } catch { }
        entry.reconcileRaf = null;
      }
      if (entry.reconcileTimer !== null && entry.reconcileTimer !== undefined) {
        clearTimeout(entry.reconcileTimer);
        entry.reconcileTimer = null;
      }
      if (entry.observer) {
        try { entry.observer.disconnect(); } catch { }
        entry.observer = null;
      }
      firstTurnReconciles.delete(targetUuid);
    }

    function clearAllFirstTurnReconciles() {
      for (const key of Array.from(firstTurnReconciles.keys())) {
        removeFirstTurnReconcile(key);
      }
    }

    function evaluateFirstTurnReconcile(entry) {
      if (!entry || !enabled || disposed || !started) return false;
      const expired = (nowFn() - entry.startedAt) >= FIRST_TURN_RECONCILE_WINDOW_MS;
      if (entry.draftText) {
        const candidates = readFirstUserMessageCandidates(entry.targetUuid);
        if (candidates.length && matchesAnyFirstUserMessage(entry.draftText, candidates)) {
          const prevScope = entry.prevScope;
          const matchedText = entry.draftText;
          removeFirstTurnReconcile(entry.targetUuid);
          recordSubmittedFingerprint(matchedText, prevScope);
          if (inFlightNewChatSend && inFlightNewChatSend.prevScope === prevScope) {
            cancelInFlightNewChatSend();
          }
          deleteDraftForScope(prevScope, { forceRemote: true });
          return true;
        }
      }
      if (expired) {
        removeFirstTurnReconcile(entry.targetUuid);
      }
      return false;
    }

    function checkFirstTurnReconciles(targetUuid = '') {
      if (!firstTurnReconciles.size) return false;
      let matched = false;
      if (targetUuid) {
        const entry = firstTurnReconciles.get(String(targetUuid).toLowerCase());
        if (entry && evaluateFirstTurnReconcile(entry)) matched = true;
        return matched;
      }
      for (const entry of Array.from(firstTurnReconciles.values())) {
        if (evaluateFirstTurnReconcile(entry)) matched = true;
      }
      return matched;
    }

    function startFirstTurnReconcile(prevScope, targetUuid, initialDraftText = '') {
      const safePrev = normalizeStrictScopeKey(prevScope);
      const safeTarget = normalizeStrictScopeKey(targetUuid);
      if (!safePrev || !safePrev.startsWith('draft:new:') || !UUID_RE.test(safeTarget)) return;
      removeFirstTurnReconcile(safeTarget);
      while (firstTurnReconciles.size >= 3) {
        const oldest = firstTurnReconciles.keys().next().value;
        if (!oldest) break;
        removeFirstTurnReconcile(oldest);
      }
      const cachedText = getOwnCacheEntry(readLocalCache(), safePrev)?.text || '';
      const entry = {
        prevScope: safePrev,
        targetUuid: safeTarget,
        draftText: String(initialDraftText || cachedText || '').trim(),
        startedAt: nowFn(),
        timers: new Set(),
        observer: null
      };
      firstTurnReconciles.set(safeTarget, entry);

      if (!entry.draftText && typeof options.getDraftRemote === 'function') {
        const epoch = consentEpoch;
        void Promise.resolve(options.getDraftRemote(safePrev)).then((res) => {
          if (!enabled || disposed || !started || epoch !== consentEpoch) return;
          if (firstTurnReconciles.get(safeTarget) !== entry) return;
          const remoteText = String(res?.ok ? (res?.draft?.text || '') : '').trim();
          if (remoteText) {
            entry.draftText = remoteText;
            evaluateFirstTurnReconcile(entry);
          } else if (!entry.draftText) {
            removeFirstTurnReconcile(safeTarget);
          }
        }).catch(() => { });
      } else if (evaluateFirstTurnReconcile(entry)) {
        return;
      }

      const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (Observer && doc) {
        try {
          const convRoot = doc.querySelector?.(`[data-cascade-id="${safeTarget}"], [data-testid="conversation-view"]`);
          if (convRoot && convRoot.isConnected !== false) {
            const scheduleEntryReconcile = () => {
              if (entry.reconcileRaf != null || entry.reconcileTimer != null) return;
              const runEval = () => {
                entry.reconcileRaf = null;
                entry.reconcileTimer = null;
                if (!enabled || disposed || !started) return;
                evaluateFirstTurnReconcile(entry);
              };
              const rafFn = win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
              if (typeof rafFn === 'function') {
                entry.reconcileRaf = rafFn(runEval);
              } else {
                entry.reconcileTimer = setTimeout(runEval, 0);
                entry.reconcileTimer.unref?.();
              }
            };
            entry.observer = new Observer(() => {
              if (!enabled || disposed || !started) return;
              scheduleEntryReconcile();
            });
            entry.observer.observe(convRoot, { childList: true, subtree: true, characterData: true });
          }
        } catch {
          entry.observer = null;
        }
      }

      for (const delay of FIRST_TURN_RECONCILE_DELAYS_MS) {
        const timer = setTimeout(() => {
          entry.timers.delete(timer);
          if (!enabled || disposed || !started) return;
          evaluateFirstTurnReconcile(entry);
        }, delay);
        timer.unref?.();
        entry.timers.add(timer);
      }
    }

    function readCurrentMessageCount(scopeKey) {
      if (typeof options.getMessageCount === 'function') {
        try {
          const count = options.getMessageCount(scopeKey);
          if (count == null || count === '') return null;
          const n = Number(count);
          if (Number.isFinite(n) && n >= 0) return n;
        } catch { }
      }
      return null;
    }

    function cancelDebounceTimer() {
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    }

    function cancelPendingSendTimer() {
      for (const timer of pendingSendTimers) clearTimeout(timer);
      pendingSendTimers.clear();
    }

    function cancelPendingSend() {
      pendingSend = null;
      cancelPendingSendTimer();
    }

    function closeOpenDialogsInRoot(root) {
      if (!root || typeof root.querySelectorAll !== 'function') return;
      let dialogs = [];
      try {
        dialogs = Array.from(root.querySelectorAll('dialog') || []);
      } catch {
        dialogs = [];
      }
      for (let i = 0; i < dialogs.length; i += 1) {
        const dlg = dialogs[i];
        if (!dlg) continue;
        const isOpen = dlg.open === true || dlg.hasAttribute?.('open') || dlg.getAttribute?.('open') !== null;
        if (isOpen && typeof dlg.close === 'function') {
          try { dlg.close(); } catch { }
        }
      }
    }

    function hideRecoveryBanner() {
      detachBannerVoiceObserver();
      detachBannerLayoutObservers();
      previewExpanded = false;
      bannerScopeKey = '';
      bannerUpdatedAt = 0;
      activeBannerWrap = null;
      activeBannerPreview = null;
      activeBannerEditor = null;
      const hostToRemove = bannerHost;
      bannerHost = null;
      if (hostToRemove) {
        try { hostToRemove.__agBoundEditor = null; } catch { }
        try {
          if (hostToRemove.shadowRoot && hostToRemove.shadowRoot !== hostToRemove) {
            closeOpenDialogsInRoot(hostToRemove.shadowRoot);
          }
          closeOpenDialogsInRoot(hostToRemove);
        } catch { }
        try { hostToRemove.remove(); } catch { }
      }
    }

    function deleteDraftForScope(scopeKey, opts = {}) {
      const key = normalizeStrictScopeKey(scopeKey);
      if (!key) return;
      invalidateFileWrites(key);
      knownScopeFiles.delete(key);
      const wasRestored = restoredScopes.delete(key);
      if (activeDraftObservedScope === key) detachActiveDraftObserver();
      if (key === activeScopeKey) remoteFetchSeq += 1;
      if (pendingDraftPayload && pendingDraftPayload.scopeKey === key) {
        pendingDraftPayload = null;
        cancelDebounceTimer();
      }
      const cache = readLocalCache();
      const hadLocal = Object.prototype.hasOwnProperty.call(cache, key);
      if (hadLocal) {
        delete cache[key];
        writeLocalCache(cache);
      }
      const hadRemote = remoteKnownScopes.delete(key);
      if (bannerScopeKey === key) hideRecoveryBanner();
      if (
        opts.syncRemote !== false
        && typeof options.deleteDraftRemote === 'function'
        && (opts.forceRemote === true || hadLocal || hadRemote || wasRestored)
      ) {
        return enqueueWrite(key, () => options.deleteDraftRemote(key));
      }
    }

    function hasBoundAttachmentsForScope(scopeKey, editorEl) {
      if (!policy?.includeAttachments) return false;
      if (hasNativeFiles(editorEl)) return true;
      const key = normalizeStrictScopeKey(scopeKey);
      if (!key) return false;
      const known = knownScopeFiles.get(key);
      if (Array.isArray(known) && known.length > 0) return true;
      const existing = getOwnCacheEntry(readLocalCache(), key);
      return Boolean(Array.isArray(existing?.files) && existing.files.length > 0);
    }

    function syncCachedScopeFiles(scopeKey, files) {
      const key = normalizeStrictScopeKey(scopeKey);
      if (!key) return;
      const cache = readLocalCache();
      const existing = getOwnCacheEntry(cache, key);
      if (!existing) return;
      const nextFiles = Array.isArray(files) && files.length > 0 ? files.map((f) => ({ ...f })) : null;
      if (!nextFiles && !String(existing.text || '').trim()) {
        delete cache[key];
      } else {
        const nextEntry = { ...existing };
        if (nextFiles) nextEntry.files = nextFiles;
        else delete nextEntry.files;
        cache[key] = nextEntry;
      }
      writeLocalCache(cache);
    }

    function commitDraftNow(scopeKey, rawText, opts = {}) {
      const key = normalizeStrictScopeKey(scopeKey);
      if (!key || !enabled) return;
      const text = String(rawText || '').replace(/\r\n?/g, '\n');
      if (!text.trim() && !(opts.keepAttachments && policy.includeAttachments)) {
        deleteDraftForScope(key, opts);
        return;
      }
      const clamped = clampDraftTextUtf8(text, MAX_DRAFT_BYTES);
      const updatedAt = Math.round(nowFn());
      const cache = readLocalCache();
      const existing = getOwnCacheEntry(cache, key);
      const inheritedFiles = opts.keepAttachments
        ? (Array.isArray(existing?.files) && existing.files.length > 0
          ? existing.files
          : (Array.isArray(knownScopeFiles.get(key)) && knownScopeFiles.get(key).length > 0
            ? knownScopeFiles.get(key)
            : null))
        : null;
      const sameFilesPresence = Boolean(existing?.files?.length) === Boolean(inheritedFiles?.length);
      if (existing?.text === clamped.text && sameFilesPresence && !existing.retry && updatedAt - existing.updatedAt < policy.maxAgeDays * 86400000) return;
      lastSaveAt = updatedAt;
      cache[key] = {
        text: clamped.text,
        updatedAt,
        charCount: clamped.text.length,
        ...(inheritedFiles?.length ? { files: inheritedFiles.map((f) => ({ ...f })) } : {}),
        truncated: clamped.truncated
      };
      writeLocalCache(cache);
      if (opts.syncRemote !== false && typeof options.saveDraftRemote === 'function') {
        remoteKnownScopes.add(key);
        const saved = cache[key];
        void enqueueWrite(key, () => options.saveDraftRemote(key, clamped.text, updatedAt, clamped.truncated, Boolean(opts.keepAttachments))).then(result => {
          if (!storage && memory[key] === saved && result?.ok === false) saved.retry = true;
        });
      }
    }

    function flushPendingDraft(opts = {}) {
      cancelDebounceTimer();
      if (!pendingDraftPayload) return false;
      if (inFlightNewChatSend && inFlightNewChatSend.prevScope === pendingDraftPayload.scopeKey) {
        pendingDraftPayload = null;
        return false;
      }
      if (
        pendingSend
        && pendingSend.scopeKey === pendingDraftPayload.scopeKey
        && (nowFn() - pendingSend.at) <= SEND_PENDING_WINDOW_MS
      ) {
        if (checkPendingSendCleared()) return false;
        if (pendingSend && pendingSend.scopeKey.startsWith('draft:new:')) return false;
      }
      const payload = pendingDraftPayload;
      pendingDraftPayload = null;

      const liveEditor = Object.prototype.hasOwnProperty.call(opts, 'editorEl') ? opts.editorEl : activeEditor;
      const liveScope = Object.prototype.hasOwnProperty.call(opts, 'scopeKey') ? opts.scopeKey : activeScopeKey;
      if (
        opts.skipLiveCheck !== true
        && payload.scopeKey === liveScope
        && liveEditor
        && liveEditor.isConnected !== false
        && isManagedComposerEditor(liveEditor)
        && resolveCurrentScopeKey(liveEditor) === payload.scopeKey
      ) {
        const liveText = readEditorText(liveEditor);
        if (!liveText.trim() && !(payload.keepAttachments && policy.includeAttachments && hasNativeFiles(liveEditor))) {
          deleteDraftForScope(payload.scopeKey, { ...opts, forceRemote: true });
          return false;
        }
      }
      commitDraftNow(payload.scopeKey, payload.text, { ...opts, keepAttachments: payload.keepAttachments });
      return true;
    }

    function scheduleDraftSave(scopeKey, text, keepAttachments = false) {
      if (!enabled || disposed || !started) return;
      const key = normalizeStrictScopeKey(scopeKey);
      if (!key) return;
      if (pendingDraftPayload && pendingDraftPayload.scopeKey !== key) {
        const prevPendingKey = pendingDraftPayload.scopeKey;
        const blockedByActiveSend = Boolean(
          (pendingSend && pendingSend.scopeKey === prevPendingKey && (nowFn() - pendingSend.at) <= SEND_PENDING_WINDOW_MS)
          || (inFlightNewChatSend && inFlightNewChatSend.prevScope === prevPendingKey)
        );
        if (blockedByActiveSend) {
          pendingDraftPayload = null;
          cancelDebounceTimer();
        } else {
          flushPendingDraft({ skipLiveCheck: true });
        }
      }
      remoteFetchSeq += 1;
      const now = nowFn();
      const period = policy.autoSaveSeconds * 1000;
      const interval = lastSaveAt === null ? 0 : Math.max(0, Math.min(period, lastSaveAt + period - now));
      const deadline = (pendingDraftPayload?.scopeKey === key ? pendingDraftPayload.deadline : null)
        ?? now + (interval || period);
      pendingDraftPayload = { scopeKey: key, text: String(text || ''), deadline, keepAttachments };
      cancelDebounceTimer();
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        flushPendingDraft();
      }, Math.max(0, Math.min(deadline - now, Math.max(interval, debounceMs))));
    }

    function computeClearanceTopAboveComposer(anchor, editorEl, wrapEl, rect, left, width) {
      let clearanceTop = Number(rect?.top || 0);
      if (!doc || typeof doc.querySelectorAll !== 'function') return clearanceTop;
      const measuredBannerH = typeof wrapEl?.getBoundingClientRect === 'function'
        ? Number(wrapEl.getBoundingClientRect()?.height || 0)
        : 0;
      const bannerH = measuredBannerH > 16 ? measuredBannerH : 44;
      const gapPx = 8;
      const anchorBottom = Number.isFinite(Number(rect?.bottom))
        ? Number(rect.bottom)
        : (Number(rect?.top || 0) + Number(rect?.height || 0));

      const blockers = [];
      try {
        const nodes = Array.from(doc.querySelectorAll(COMPOSER_OVERLAP_BAR_SELECTOR) || []);
        for (const node of nodes) {
          if (!node || node === bannerHost || node === wrapEl || node === anchor || node === editorEl) continue;
          if (node.hidden === true || node.getAttribute?.('aria-hidden') === 'true') continue;
          if (typeof win?.getComputedStyle === 'function') {
            try {
              const cs = win.getComputedStyle(node);
              if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || (cs.opacity !== '' && Number.parseFloat(String(cs.opacity)) <= 0.01))) {
                continue;
              }
            } catch { }
          }
          const r = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
          if (!r) continue;
          const rW = Number(r.width || 0);
          const rH = Number(r.height || 0);
          if (rW <= 0 || rH <= 0 || rH > 140) continue;
          const rLeft = Number(r.left || 0);
          const rRight = Number.isFinite(Number(r.right)) ? Number(r.right) : (rLeft + rW);
          if (Math.min(left + width, rRight) <= Math.max(left, rLeft)) continue;
          const rTop = Number(r.top || 0);
          const rBottom = Number.isFinite(Number(r.bottom)) ? Number(r.bottom) : (rTop + rH);
          if (rTop >= anchorBottom - 4) continue;
          blockers.push({ top: rTop, bottom: rBottom });
        }
      } catch { }

      if (!blockers.length) return clearanceTop;
      blockers.sort((a, b) => b.bottom - a.bottom);
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        const slotTop = clearanceTop - gapPx - bannerH;
        for (const b of blockers) {
          if (b.top < clearanceTop && b.bottom >= slotTop) {
            clearanceTop = b.top;
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
      return clearanceTop;
    }

    function positionBannerAboveEditor(wrapEl, editorEl, previewEl = null) {
      if (!wrapEl) return;
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 800);
      let bottomOffset = 84;
      try {
        const anchor = editorEl?.closest?.('.surface-composer, [data-testid="agent-input-box"]') || editorEl;
        const rect = typeof anchor?.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
        if (rect && rect.width > 20 && rect.height > 10) {
          const maxAvailW = Math.max(160, Math.round(vw - 24));
          const width = Math.min(maxAvailW, Math.min(620, Math.max(280, Math.round(rect.width))));
          const left = Math.max(12, Math.min(Math.round(rect.left), Math.max(12, vw - width - 12)));
          const clearanceTop = computeClearanceTopAboveComposer(anchor, editorEl, wrapEl, rect, left, width);
          bottomOffset = Math.max(16, Math.min(vh - 64, Math.round(vh - clearanceTop + 8)));
          wrapEl.style.left = `${left}px`;
          wrapEl.style.bottom = `${bottomOffset}px`;
          wrapEl.style.width = `${width}px`;
          wrapEl.style.transform = '';
          if (previewEl && previewEl.style) {
            previewEl.style.maxHeight = `${Math.max(88, Math.min(200, vh - bottomOffset - 64))}px`;
          }
          return;
        }
      } catch { }
      wrapEl.style.left = '50%';
      wrapEl.style.bottom = `${bottomOffset}px`;
      wrapEl.style.width = '';
      wrapEl.style.transform = 'translateX(-50%)';
      if (previewEl && previewEl.style) {
        previewEl.style.maxHeight = `${Math.max(88, Math.min(200, vh - bottomOffset - 64))}px`;
      }
    }

    function onWindowResize() {
      if (!started || disposed || !bannerHost || !activeBannerWrap) return;
      if (isDocOrWindowMinimized(doc, win)) {
        cancelBannerReposition();
        bannerRepositionDeferredWhileHidden = true;
        return;
      }
      if (!isManagedComposerEditor(activeBannerEditor) || resolveCurrentScopeKey(activeBannerEditor) !== bannerScopeKey) {
        hideRecoveryBanner();
        recoverySettledScope = '';
        return;
      }
      bannerRepositionDeferredWhileHidden = false;
      positionBannerAboveEditor(activeBannerWrap, activeBannerEditor, activeBannerPreview);
    }

    function renderRecoveryBanner(scopeKey, draft, editorEl) {
      if (!enabled || disposed || !started || !doc || !draft || (!draft.text?.trim() && !(policy.includeAttachments && draft.files?.length))) {
        hideRecoveryBanner();
        return;
      }
      if (!isManagedComposerEditor(editorEl) || resolveCurrentScopeKey(editorEl) !== scopeKey
          || readEditorText(editorEl).trim() !== '' || getVoiceGuard().active(editorEl)) {
        hideRecoveryBanner();
        return;
      }
      const sig = `${scopeKey}|${draft.updatedAt}`;
      if (dismissedSignatures.has(sig)) return;
      if (bannerHost && activeBannerEditor === editorEl && bannerScopeKey === scopeKey && bannerUpdatedAt === draft.updatedAt) return;

      hideRecoveryBanner();
      bannerScopeKey = scopeKey;
      bannerUpdatedAt = draft.updatedAt;
      previewExpanded = false;

      const copy = getDraftsCopy(getLangNow());
      const theme = getThemeNow();
      bannerHost = doc.createElement('div');
      bannerHost.id = 'ag-composer-drafts-host';
      bannerHost.setAttribute('data-ag-ws-owned', 'true');
      bannerHost.setAttribute('data-ag-draft-banner', 'true');
      bannerHost.__agBoundEditor = editorEl;
      markDraftPluginNode(bannerHost);
      const sr = bannerHost.attachShadow ? bannerHost.attachShadow({ mode: 'open' }) : bannerHost;

      const st = doc.createElement('style');
      st.textContent = buildBannerCss();
      sr.appendChild(st);

      const wrap = doc.createElement('div');
      wrap.className = 'ag-cd-wrap';
      wrap.setAttribute('data-theme', theme);
      wrap.setAttribute('data-testid', 'ag-composer-draft-banner');
      wrap.setAttribute('role', 'region');
      wrap.setAttribute('aria-label', copy.restoreLabel);

      const previewBox = doc.createElement('pre');
      previewBox.className = 'ag-cd-preview';
      previewBox.setAttribute('data-testid', 'ag-composer-draft-preview-box');
      previewBox.hidden = true;
      previewBox.textContent = [draft.text, ...(draft.files || []).map(file => file.name)].filter(Boolean).join('\n');

      const pill = doc.createElement('div');
      pill.className = 'ag-cd-pill';

      const summary = doc.createElement('div');
      summary.className = 'ag-cd-summary';
      const dot = doc.createElement('span');
      dot.className = 'ag-cd-dot';
      dot.setAttribute('aria-hidden', 'true');
      const lbl = doc.createElement('span');
      lbl.textContent = copy.restoreLabel;
      const meta = doc.createElement('span');
      meta.className = 'ag-cd-meta';
      const charText = [draft.text.trim() ? formatTpl(copy.charCount, { count: draft.text.length }) : '',
        draft.files?.length ? formatTpl(copy.fileCount, { n: draft.files.length }) : ''].filter(Boolean).join(' · ');
      const ageText = formatRelativeAge(draft.updatedAt, nowFn(), copy);
      meta.textContent = `· ${charText} · ${ageText}`;
      summary.appendChild(dot);
      summary.appendChild(lbl);
      summary.appendChild(meta);

      const actions = doc.createElement('div');
      actions.className = 'ag-cd-actions';

      const restoreBtn = doc.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'ag-cd-btn is-primary';
      restoreBtn.setAttribute('data-testid', 'ag-composer-draft-restore');
      restoreBtn.textContent = copy.btnRestore;
      const owner = bannerHost;
      const matchesSplitRouteFocus = () => {
        const splitRoute = parseSplitPaneRoute(win);
        if (!splitRoute.isSplit || !splitRoute.focusedSlot) return true;
        const targetSlot = splitRoute.focusedSlot;
        if (targetSlot === '_new') {
          if (!String(scopeKey || '').startsWith('draft:new:')) return false;
        } else if (scopeKey !== targetSlot) {
          return false;
        }
        if (splitRoute.targetSlotIndex >= 0) {
          const uniqueTargetInSlots = splitRoute.slots.filter((s) => s === targetSlot).length === 1;
          if (uniqueTargetInSlots) {
            const editorSlotIdx = resolveEditorSplitSlotIndex(doc, editorEl);
            if (editorSlotIdx >= 0 && editorSlotIdx !== splitRoute.targetSlotIndex) return false;
          }
        }
        return true;
      };
      const isCurrentBanner = () => {
        if (owner !== bannerHost || disposed || !started || !enabled || clearAllInFlight) return false;
        const focused = resolveEditorFromEventTarget(doc.activeElement);
        if (activeScopeKey !== scopeKey || !isManagedComposerEditor(editorEl)
            || resolveCurrentScopeKey(editorEl) !== scopeKey
            || !matchesSplitRouteFocus()
            || (focused && focused !== editorEl)) {
          hideRecoveryBanner();
          recoverySettledScope = '';
          syncScope();
          return false;
        }
        return true;
      };
      const restoreText = () => {
        if (!isCurrentBanner() || readEditorText(editorEl).trim()) return false;
        isRestoring = true;
        let res;
        try {
          res = draft.text.trim() ? restoreDraftIntoEditor(editorEl, draft.text, {
            document: doc, window: win, onBeforeRestore: options.onBeforeRestore, onAfterRestore: options.onAfterRestore
          }) : { ok: true };
        } finally {
          isRestoring = false;
        }
        if (res.ok) {
          dismissedSignatures.add(sig);
          restoredScopes.add(scopeKey);
          remoteKnownScopes.add(scopeKey);
          if (pendingDraftPayload && pendingDraftPayload.scopeKey === scopeKey) {
            pendingDraftPayload = null;
            cancelDebounceTimer();
          }
          hideRecoveryBanner();
          attachActiveDraftObserver(scopeKey, editorEl);
          if (draft.text.trim()) emitToast(copy.restoredToast, 'ok');
        } else if (res.reason === 'editor_not_empty') {
          hideRecoveryBanner();
          emitToast(copy.restoreSkippedNonEmpty, 'info');
        }
        return Boolean(res.ok);
      };
      restoreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        if (!isCurrentBanner()) return;
        if (!draft.files?.length || !policy.includeAttachments) {
          if (draft.text.trim()) restoreText();
          return;
        }
        if (sr.querySelector?.('dialog[open]')) return;
        const dialog = doc.createElement('dialog');
        if (!dialog.showModal) { emitToast(copy.fileFailed, 'err'); return; }
        dialog.className = 'ag-cd-files';
        dialog.setAttribute('aria-label', copy.fileConfirm);
        const title = doc.createElement('p');
        title.textContent = copy.fileConfirm;
        const list = doc.createElement('ul');
        const choices = [];
        const selected = () => draft.files.filter((_, i) => choices[i].checked);
        const total = doc.createElement('div');
        total.className = 'ag-cd-file-total';
        total.setAttribute('role', 'status');
        const fileSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : Math.ceil(n / 1024) + ' KiB';
        for (const item of draft.files) {
          const li = doc.createElement('li');
          const label = doc.createElement('label');
          const check = doc.createElement('input');
          check.type = 'checkbox';
          check.checked = true;
          check.addEventListener('change', () => updateSelection());
          choices.push(check);
          const name = doc.createElement('bdi');
          name.textContent = item.name;
          name.title = item.name;
          const size = doc.createElement('span');
          size.textContent = fileSize(item.size);
          label.append(check, name, size);
          li.appendChild(label);
          list.appendChild(li);
        }
        const actions = doc.createElement('div');
        actions.className = 'ag-cd-actions';
        const toolbar = doc.createElement('div');
        toolbar.className = 'ag-cd-file-bar';
        const all = doc.createElement('input');
        all.type = 'checkbox';
        all.setAttribute('data-testid', 'ag-cd-files-all');
        if (choices.length > 1) {
          const allLabel = doc.createElement('label');
          allLabel.append(all, copy.fileSelectAll);
          toolbar.appendChild(allLabel);
          all.addEventListener('change', () => {
            for (const input of choices) input.checked = all.checked;
            updateSelection();
          });
        }
        toolbar.appendChild(total);
        dialog.append(title, toolbar, list, actions);

        const button = (id, label, action) => {
          const el = doc.createElement('button');
          el.type = 'button';
          el.className = 'ag-cd-btn';
          el.textContent = label;
          el.setAttribute('data-testid', 'ag-cd-files-' + id);
          el.addEventListener('click', action);
          actions.appendChild(el);
          return el;
        };
        const returnFocusEl = restoreBtn;
        let isReattaching = false;
        let skipReturnFocus = false;
        const cancel = button('cancel', copy.fileCancel, () => {
          if (isReattaching) return;
          dialog.close();
        });
        const textOnlyBtn = draft.text.trim()
          ? button('text', copy.fileTextOnly, () => {
            if (isReattaching) return;
            skipReturnFocus = true;
            dialog.close();
            restoreText();
          })
          : null;
        const confirm = button('confirm', copy.fileRestore, async event => {
          if (!event.isTrusted || !dialog.open || confirm.disabled || isReattaching || !isCurrentBanner()) return;
          const files = selected();
          if (!files.length) return;
          isReattaching = true;
          confirm.disabled = true;
          cancel.disabled = true;
          if (textOnlyBtn) textOnlyBtn.disabled = true;
          dialog.setAttribute?.('aria-busy', 'true');
          let ok = false;
          let dispatchPhaseEntered = false;
          try {
            all.disabled = true;
            for (const input of choices) input.disabled = true;
            const bytes = files.reduce((n, item) => n + item.size, 0);
            let done = 0;
            const restoreForReattach = () => {
              const restored = restoreText();
              if (restored) dispatchPhaseEntered = true;
              return restored;
            };
            ok = await reattachFiles(scopeKey, { ...draft, files }, editorEl,
              () => dialog.open && isCurrentBanner(), restoreForReattach, n => {
                done += n;
                total.textContent = fileSize(done) + ' / ' + fileSize(bytes);
              });
          } catch { } finally {
            isReattaching = false;
            dialog.removeAttribute?.('aria-busy');
          }
          if (!dialog.open && !ok && !dispatchPhaseEntered) return;
          if (ok || dispatchPhaseEntered) skipReturnFocus = true;
          if (dialog.open) dialog.close();
          emitToast(ok ? copy.fileCheck : copy.fileFailed, ok ? 'info' : 'err');
        });
        dialog.addEventListener('cancel', (cancelEv) => {
          if (isReattaching) {
            cancelEv.preventDefault?.();
          }
        });
        dialog.addEventListener('keydown', (keyEv) => {
          if (isReattaching && keyEv?.key === 'Escape') {
            keyEv.preventDefault?.();
          }
        });
        function updateSelection() {
          const files = selected();
          total.textContent = copy.fileCount.replace('{n}', String(files.length)) + ' · ' +
            fileSize(files.reduce((n, item) => n + item.size, 0));
          all.checked = files.length === choices.length;
          all.indeterminate = files.length > 0 && files.length < choices.length;
          confirm.disabled = !files.length;
        }
        updateSelection();
        confirm.classList.add('is-primary');
        dialog.addEventListener('close', () => {
          dialog.removeAttribute?.('open');
          dialog.remove();
          if (!skipReturnFocus && returnFocusEl && returnFocusEl.isConnected !== false && !returnFocusEl.disabled && owner === bannerHost) {
            try { returnFocusEl.focus?.({ preventScroll: true }); } catch {
              try { returnFocusEl.focus?.(); } catch { }
            }
          }
        }, { once: true });
        sr.appendChild(dialog);
        dialog.showModal();
        if (!dialog.hasAttribute?.('open')) dialog.setAttribute?.('open', '');
        cancel.focus();
      });

      const previewBtn = doc.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'ag-cd-btn';
      previewBtn.setAttribute('data-testid', 'ag-composer-draft-preview');
      previewBtn.setAttribute('aria-expanded', 'false');
      previewBtn.textContent = copy.btnPreview;
      previewBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        if (!isCurrentBanner()) return;
        previewExpanded = !previewExpanded;
        previewBox.hidden = !previewExpanded;
        previewBtn.setAttribute('aria-expanded', previewExpanded ? 'true' : 'false');
        previewBtn.textContent = previewExpanded ? copy.btnHidePreview : copy.btnPreview;
        positionBannerAboveEditor(wrap, activeBannerEditor || editorEl, previewBox);
      });

      const discardBtn = doc.createElement('button');
      discardBtn.type = 'button';
      discardBtn.className = 'ag-cd-btn is-danger';
      discardBtn.setAttribute('data-testid', 'ag-composer-draft-discard');
      discardBtn.textContent = copy.btnDiscard;
      discardBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        if (!isCurrentBanner()) return;
        dismissedSignatures.add(sig);
        const deleted = deleteDraftForScope(scopeKey, { forceRemote: true });
        void Promise.resolve(deleted).then(result => {
          if (result?.ok === false) {
            dismissedSignatures.delete(sig);
            if (enabled && !disposed && activeScopeKey === scopeKey) recoverySettledScope = '';
          } else if (!disposed) emitToast(copy.discardedToast, 'info');
        });
      });

      actions.appendChild(restoreBtn);
      actions.appendChild(previewBtn);
      actions.appendChild(discardBtn);
      pill.appendChild(summary);
      pill.appendChild(actions);
      wrap.appendChild(previewBox);
      wrap.appendChild(pill);
      activeBannerWrap = wrap;
      activeBannerPreview = previewBox;
      activeBannerEditor = editorEl;
      sr.appendChild(wrap);
      (doc.body || doc.documentElement)?.appendChild?.(bannerHost);
      syncBannerHostTheme();
      positionBannerAboveEditor(wrap, editorEl, previewBox);
      attachBannerVoiceObserver(editorEl);
      attachBannerLayoutObservers(editorEl);
    }

    function pickBestValidDraft(localDraft, remoteDraft) {
      const safeNow = Math.round(nowFn());
      const cutoff = safeNow - policy.maxAgeDays * 86400000;
      const maxTs = safeNow + MAX_FUTURE_SKEW_MS;
      const normalized = [];
      for (const d of [localDraft, remoteDraft]) {
        if (!d || typeof d !== 'object') continue;
        const files = policy.includeAttachments && Array.isArray(d.files) ? d.files.filter(item =>
          typeof item?.name === 'string' && typeof item.id === 'string' && /^[a-f0-9]{32}$/.test(item.id)
          && Number.isSafeInteger(item.size) && item.size > 0 && item.size <= policy.maxMiB * 1024 * 1024) : [];
        if (typeof d.text !== 'string' || (!d.text.trim() && !files.length)) continue;
        if (typeof d.updatedAt !== 'number' && typeof d.updatedAt !== 'string') continue;
        if (typeof d.updatedAt === 'string' && !d.updatedAt.trim()) continue;
        const rawTs = Number(d.updatedAt);
        if (!Number.isFinite(rawTs) || rawTs <= 0 || rawTs < cutoff || rawTs > maxTs) continue;
        const clamped = clampDraftTextUtf8(d.text, MAX_DRAFT_BYTES);
        if (!clamped.text.trim() && !files.length) continue;
        normalized.push({
          ...(files.length ? { files } : {}),
          text: clamped.text,
          updatedAt: Math.round(rawTs),
          charCount: clamped.text.length,
          truncated: clamped.truncated || Boolean(d.truncated)
        });
      }
      if (!normalized.length) return null;
      normalized.sort((a, b) => b.updatedAt - a.updatedAt);
      return normalized[0];
    }

    async function checkRecoveryForScope(scopeKey, editorEl = findMainComposerEditor(doc, { window: win, targetScope: scopeKey })) {
      const safeScope = normalizeStrictScopeKey(scopeKey);
      if (isProgrammaticSubmitNow()) return null;
      if (scopePending) {
        hideRecoveryBanner();
        return null;
      }
      if (!safeScope || !enabled || disposed || !started || !doc || clearAllInFlight) {
        hideRecoveryBanner();
        return null;
      }
      const liveScopeState = resolveScopeState(editorEl);
      if (!editorEl || liveScopeState.pending || liveScopeState.scopeKey !== safeScope) {
        hideRecoveryBanner();
        return null;
      }
      activeEditor = editorEl;
      recoverySettledScope = safeScope;
      if (readEditorText(editorEl).trim() !== '' || hasNativeFiles(editorEl) || getVoiceGuard().active(editorEl)) {
        hideRecoveryBanner();
        return null;
      }

      const seq = ++remoteFetchSeq;

      const cached = getOwnCacheEntry(readLocalCache(), safeScope);
      let localDraft = storage || !options.getDraftRemote || cached?.retry ? cached : null;
      if (localDraft && isRecentlySubmittedDraft(safeScope, localDraft)) {
        deleteDraftForScope(safeScope, { forceRemote: true });
        localDraft = null;
      }
      if (localDraft) {
        renderRecoveryBanner(safeScope, localDraft, editorEl);
      }

      if (typeof options.getDraftRemote === 'function') {
        try {
          if (writes.has(safeScope)) await writes.get(safeScope);
          if (disposed || !started || !enabled || clearAllInFlight || seq !== remoteFetchSeq || scopePending) return null;
          const remoteRes = await options.getDraftRemote(safeScope);
          const afterState = resolveScopeState(editorEl);
          if (disposed || !started || !enabled || clearAllInFlight || seq !== remoteFetchSeq || scopePending || activeScopeKey !== safeScope
              || activeEditor !== editorEl || !isManagedComposerEditor(editorEl) || afterState.pending || afterState.scopeKey !== safeScope) {
            return null;
          }
          if (isProgrammaticSubmitNow()) {
            recoverySettledScope = '';
            return null;
          }
          const remoteDraft = (remoteRes && remoteRes.ok && remoteRes.draft) ? remoteRes.draft : null;
          if (remoteDraft && (remoteDraft.text?.trim() || remoteDraft.files?.length)) {
            remoteKnownScopes.add(safeScope);
          }
          if (!storage && remoteRes?.ok && !remoteDraft && !localDraft) delete memory[safeScope];
          const best = pickBestValidDraft(localDraft, remoteDraft);
          if (best && isRecentlySubmittedDraft(safeScope, best)) {
            hideRecoveryBanner();
            deleteDraftForScope(safeScope, { forceRemote: true });
            return null;
          }
          if (best) {
            const cache = readLocalCache();
            const existingCached = getOwnCacheEntry(cache, safeScope);
            if (!existingCached || !storage || Number(best.updatedAt) > Number(existingCached.updatedAt || 0)) {
              cache[safeScope] = {
                text: best.text,
                updatedAt: best.updatedAt,
                charCount: best.text.length,
                ...(best.files?.length ? { files: best.files } : {}),
                truncated: Boolean(best.truncated)
              };
              writeLocalCache(cache);
            }
            if (!readEditorText(editorEl).trim() && !hasNativeFiles(editorEl) && !getVoiceGuard().active(editorEl)) {
              renderRecoveryBanner(safeScope, best, editorEl);
            }
            return best;
          }
          if (!localDraft) hideRecoveryBanner();
        } catch { }
      }
      return localDraft;
    }

    function isInsidePendingSendComposer(target) {
      if (!pendingSend || !target) return false;
      const el = target.nodeType === 1 ? target : target.parentElement;
      if (!el) return false;
      if (pendingSend.composerEl && nodeContains(pendingSend.composerEl, el)) return true;
      if (pendingSend.editorEl && nodeContains(pendingSend.editorEl, el)) return true;
      const targetComposer = composerFor(el);
      if (targetComposer && pendingSend.composerEl && targetComposer === pendingSend.composerEl) return true;
      return false;
    }

    function isDisabledControl(el) {
      if (!el) return false;
      if (el.disabled === true) return true;
      const disabledAttr = el.getAttribute?.('disabled');
      if (disabledAttr !== null && disabledAttr !== undefined) return true;
      return String(el.getAttribute?.('aria-disabled') || '').toLowerCase() === 'true';
    }

    function isSidebarUtilityControl(node) {
      if (!node || typeof node.getAttribute !== 'function') return false;
      const tid = String(node.getAttribute('data-testid') || '').trim();
      const aria = String(node.getAttribute('aria-label') || '').trim();
      const title = String(node.getAttribute('title') || '').trim();
      const meta = `${tid} ${aria} ${title}`.trim();
      return Boolean(meta && SIDEBAR_UTILITY_CONTROL_RE.test(meta));
    }

    function isConversationNavTarget(el) {
      if (!el || typeof el.closest !== 'function') return false;
      if (el.closest('[data-testid="sidebar-toggle"]')) return false;
      const explicitNav = el.closest(EXPLICIT_CONVERSATION_NAV_SELECTOR);
      const nonNavControl = el.closest(SIDEBAR_NON_NAV_CONTROL_SELECTOR);
      if (explicitNav && !composerFor(explicitNav)) {
        if (!nonNavControl || explicitNav === nonNavControl || nodeContains(nonNavControl, explicitNav)) {
          return true;
        }
        return false;
      }
      if (nonNavControl) return false;
      const semanticNav = el.closest(CONVERSATION_NAV_TARGET_SELECTOR);
      if (semanticNav && !composerFor(semanticNav) && !isSidebarUtilityControl(semanticNav)) return true;
      const listRoot = el.closest(SIDEBAR_SESSION_LIST_SELECTOR);
      if (listRoot) {
        const hit = el.closest(SIDEBAR_INTERACTIVE_ROW_SELECTOR);
        if (hit && hit !== listRoot && !composerFor(hit) && !isSidebarUtilityControl(hit)) return true;
      }
      return false;
    }

    function looksLikeSendButton(btn) {
      if (!btn) return false;
      const tid = String(btn.getAttribute?.('data-testid') || '').trim().toLowerCase();
      const aria = String(btn.getAttribute?.('aria-label') || '').trim();
      const title = String(btn.getAttribute?.('title') || '').trim();
      const txt = String(btn.textContent || '').trim();
      const clsList = String(btn.className || '').split(/\s+/);
      if (SEND_BTN_WHITELIST_TESTIDS.has(tid)) {
        const combinedLabel = `${aria} ${title} ${txt}`.trim();
        if (tid !== 'chat-composer-stop-and-send' && combinedLabel && STOP_OR_CANCEL_ONLY_RE.test(combinedLabel) && !HAS_SEND_WORD_RE.test(combinedLabel)) {
          return false;
        }
        return true;
      }
      if (clsList.includes('agy-send-button')) {
        const combined = `${tid} ${aria} ${title} ${txt}`.trim();
        if (combined && STOP_OR_CANCEL_ONLY_RE.test(combined) && !HAS_SEND_WORD_RE.test(combined)) {
          return false;
        }
        return true;
      }
      if (SEND_BTN_EXCLUDE_RE.test(`${tid} ${aria} ${title} ${txt}`)) return false;
      const isSubmit = String(btn.getAttribute?.('type') || '').toLowerCase() === 'submit';
      return isSubmit
        || tid.includes('send')
        || SEND_BTN_LABEL_RE.test(aria)
        || SEND_BTN_LABEL_RE.test(title)
        || SEND_BTN_LABEL_RE.test(txt);
    }

    function hasOnlyDisabledSendButton(editorEl) {
      const area = composerFor(editorEl);
      if (!area || typeof area.querySelectorAll !== 'function') return false;
      let foundSendBtn = false;
      for (const btn of Array.from(area.querySelectorAll('button, [role="button"]') || [])) {
        if (!looksLikeSendButton(btn)) continue;
        foundSendBtn = true;
        if (!isDisabledControl(btn)) return false;
      }
      return foundSendBtn;
    }

    function isDisconnectedNode(node) {
      if (!node || node.isConnected === false) return true;
      let cur = node.parentElement;
      for (let hops = 0; cur && hops < 64; hops++) {
        if (cur.isConnected === false) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function checkPendingSendCleared() {
      if (isProgrammaticSubmitNow()) return false;
      if (!pendingSend) return false;
      const elapsed = nowFn() - pendingSend.at;
      if (elapsed > SEND_PENDING_WINDOW_MS) {
        cancelPendingSend();
        return false;
      }
      const ed = pendingSend.editorEl;

      if (pendingSend.scopeKey.startsWith('draft:new:') && isDisconnectedNode(ed)) {
        return false;
      }
      if (!isManagedComposerEditor(ed) || ed !== activeEditor) {
        cancelPendingSend();
        return false;
      }
      if (resolveCurrentScopeKey(ed) === pendingSend.scopeKey && readEditorText(ed).trim() === ''
          && !hasNativeFiles(ed)) {
        const sentScope = pendingSend.scopeKey;
        const sentText = pendingSend.initialText;
        cancelPendingSend();
        if (sentText) recordSubmittedFingerprint(sentText, sentScope);
        deleteDraftForScope(sentScope, { forceRemote: true });
        return true;
      }
      return false;
    }

    function markPotentialSend(scopeKey, editorEl, event) {
      if (!enabled || scopePending || !scopeKey || event?.defaultPrevented || isProgrammaticSubmitNow() || isProgrammaticResidue(readEditorText(editorEl))) return;
      lastProgrammaticSubmitAt = 0;
      pendingSend = {
        scopeKey,
        editorEl,
        composerEl: composerFor(editorEl) || null,
        initialText: readEditorText(editorEl),
        hadFiles: hasNativeFiles(editorEl),
        at: nowFn()
      };
      cancelPendingSendTimer();
      const runCheck = () => {
        if (!pendingSend) return;
        if (checkPendingSendCleared()) return;
        if (pendingSend && pendingSend.scopeKey.startsWith('draft:new:')) {
          const edNow = pendingSend.editorEl;
          if (isDisconnectedNode(edNow) || resolveCurrentScopeKey(edNow) !== pendingSend.scopeKey) {
            syncScope();
          }
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => { checkPendingSendCleared(); });
      }
      for (const delay of SEND_PENDING_CHECK_DELAYS_MS) {
        const timer = setTimeout(() => {
          pendingSendTimers.delete(timer);
          runCheck();
        }, delay);
        pendingSendTimers.add(timer);
      }
    }

    function resolveEditorFromEventTarget(target) {
      if (!target || typeof target !== 'object') return null;
      const el = target.nodeType === 1 ? target : target.parentElement;
      if (!el) return null;
      if (isManagedComposerEditor(el)) return el;
      const closest = el.closest?.(
        'div[data-lexical-editor="true"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"], [contenteditable="true"], textarea'
      );
      return (closest && isManagedComposerEditor(closest)) ? closest : null;
    }

    const composerFor = el => el?.closest?.('.surface-composer, [data-testid="agent-input-box"]');
    const fileSelector = 'input[type="file"]:not([webkitdirectory]):not([data-testid="chat-composer-folder-input"])';
    const ATTACHMENT_CHIP_SELECTOR = '[data-testid="input-attachment"], [data-attachment-id], [data-testid="chat-composer-attachment"], .composer-attachment';
    const queryAttachmentChips = area => (
      area && typeof area.querySelectorAll === 'function'
        ? Array.from(area.querySelectorAll(ATTACHMENT_CHIP_SELECTOR) || []).filter(c => c && c.isConnected !== false)
        : []
    );
    const hasNativeFiles = editor => queryAttachmentChips(composerFor(editor)).length > 0;
    const fileWrites = new Map();
    let fileEpoch = 0;
    function clearChipBindTimers() {
      for (const timer of chipBindTimers) clearTimeout(timer);
      chipBindTimers.clear();
    }
    function clearPendingChipWaits(targetScopeKeysLower = null) {
      const hasFilter = targetScopeKeysLower instanceof Set && targetScopeKeysLower.size > 0;
      for (const cancel of Array.from(pendingChipWaitCleanups)) {
        if (hasFilter && (!cancel.scopeKeyLower || !targetScopeKeysLower.has(cancel.scopeKeyLower))) {
          continue;
        }
        try { cancel(); } catch { }
      }
      if (!hasFilter) pendingChipWaitCleanups.clear();
    }
    function invalidateFileWrites(scopeKey) {
      fileWrites.delete(scopeKey);
    }
    function resetFileCapture() {
      fileEpoch++;
      fileWrites.clear();
      knownScopeFiles.clear();
      clearChipBindTimers();
      clearPendingChipWaits();
    }

    function waitForComposerChips(area, beforeChips, opts = {}) {
      const expectedCount = Math.max(1, Number(opts.expectedCount) || 1);
      const maxWaitMs = Math.max(40, Number(opts.maxWaitMs ?? fileAcceptWaitMs) || fileAcceptWaitMs);
      const settleMs = Math.max(0, Number(opts.settleMs ?? fileAcceptSettleMs) || fileAcceptSettleMs);
      const fullSettleMs = Math.min(settleMs, FILE_ACCEPT_FULL_SETTLE_MS);
      const isStillValid = typeof opts.isStillValid === 'function' ? opts.isStillValid : () => true;
      const collectAdded = () => queryAttachmentChips(area).filter(chip => !beforeChips.has(chip));

      return new Promise(resolve => {
        if (!area || area.isConnected === false || !isStillValid()) {
          resolve([]);
          return;
        }
        let settled = false;
        let observer = null;
        let maxTimer = null;
        let settleTimer = null;
        let pollTimer = null;

        const finish = (chips) => {
          if (settled) return;
          settled = true;
          pendingChipWaitCleanups.delete(cancel);
          if (observer) { try { observer.disconnect(); } catch { } observer = null; }
          if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null; }
          if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
          if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
          resolve(chips);
        };
        const cancel = () => finish([]);
        if (typeof opts.scopeKey === 'string' && opts.scopeKey.trim()) {
          cancel.scopeKeyLower = opts.scopeKey.trim().toLowerCase();
        }
        pendingChipWaitCleanups.add(cancel);

        const inspect = () => {
          if (settled) return;
          if (!area || area.isConnected === false || !isStillValid()) {
            finish([]);
            return;
          }
          const added = collectAdded();
          if (added.length > 0) {
            if (settleTimer !== null) clearTimeout(settleTimer);
            const waitForBatch = added.length >= expectedCount ? fullSettleMs : settleMs;
            if (waitForBatch <= 0) {
              finish(added);
            } else {
              settleTimer = setTimeout(() => {
                settleTimer = null;
                finish(isStillValid() && area.isConnected !== false ? collectAdded() : []);
              }, waitForBatch);
            }
          }
        };

        const Observer = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
        if (Observer) {
          try {
            observer = new Observer(() => { inspect(); });
            observer.observe(area, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['data-testid', 'data-attachment-id', 'class']
            });
          } catch {
            observer = null;
          }
        }
        if (!observer) {
          pollTimer = setInterval(inspect, 20);
        }
        maxTimer = setTimeout(() => {
          maxTimer = null;
          finish(isStillValid() && area.isConnected !== false ? collectAdded() : []);
        }, maxWaitMs);

        setTimeout(inspect, 0);
      });
    }

    function normalizeFileMatchName(raw) {
      return String(raw || '').replace(/[\u00d7\u2715\u2716]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function isImageFileLike(file) {
      const mime = String(file?.type || '').toLowerCase();
      return mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(String(file?.name || ''));
    }

    function isVideoFileLike(file) {
      const mime = String(file?.type || '').toLowerCase();
      return mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(String(file?.name || ''));
    }

    function matchAcceptedFiles(files, addedChips) {
      if (!Array.isArray(files) || !files.length || !Array.isArray(addedChips) || !addedChips.length) return [];
      if (addedChips.length >= files.length) {
        return files.map((file, i) => ({ file, chip: addedChips[i] || null }));
      }
      const slots = files.map((file, idx) => ({
        file,
        idx,
        normName: normalizeFileMatchName(file?.name),
        baseName: normalizeFileMatchName(String(file?.name || '').replace(/\.[^.]+$/, '')),
        used: false
      }));
      const matched = [];
      const unmatchedChips = [];

      for (const chip of addedChips) {
        const labels = extractChipCandidateLabels(chip).map(normalizeFileMatchName).filter(Boolean);
        const exact = slots.find(s => !s.used && s.normName && labels.includes(s.normName));
        if (exact) {
          exact.used = true;
          matched.push({ file: exact.file, chip, idx: exact.idx });
        } else {
          unmatchedChips.push({ chip, labels });
        }
      }

      const stillUnmatched = [];
      for (const entry of unmatchedChips) {
        const candidates = slots.filter(s => !s.used && (
          (s.normName && s.normName.length >= 3 && entry.labels.some(l => l.includes(s.normName)))
          || (s.baseName && s.baseName.length >= 3 && entry.labels.some(l => l.includes(s.baseName)))
        ));
        candidates.sort((a, b) => Number(a.file.size > HOST_NATIVE_MAX_FILE_BYTES) - Number(b.file.size > HOST_NATIVE_MAX_FILE_BYTES));
        if (candidates.length > 0 && candidates[0].file.size <= HOST_NATIVE_MAX_FILE_BYTES) {
          candidates[0].used = true;
          matched.push({ file: candidates[0].file, chip: entry.chip, idx: candidates[0].idx });
        } else {
          stillUnmatched.push(entry);
        }
      }

      for (const entry of stillUnmatched) {
        if (matched.length >= addedChips.length) break;
        const eligible = slots.filter(s => !s.used && s.file && s.file.size > 0 && s.file.size <= HOST_NATIVE_MAX_FILE_BYTES);
        if (!eligible.length) break;
        const hasImg = Boolean(entry.chip?.querySelector?.('img'));
        const hasVideo = Boolean(entry.chip?.querySelector?.('video'));
        eligible.sort((a, b) => {
          const aDec = a.file.size <= HOST_NATIVE_DECIMAL_MAX_FILE_BYTES ? 0 : 1;
          const bDec = b.file.size <= HOST_NATIVE_DECIMAL_MAX_FILE_BYTES ? 0 : 1;
          if (aDec !== bDec) return aDec - bDec;
          if (hasImg) {
            const diff = Number(!isImageFileLike(a.file)) - Number(!isImageFileLike(b.file));
            if (diff !== 0) return diff;
          } else if (hasVideo) {
            const diff = Number(!isVideoFileLike(a.file)) - Number(!isVideoFileLike(b.file));
            if (diff !== 0) return diff;
          }
          return a.idx - b.idx;
        });
        eligible[0].used = true;
        matched.push({ file: eligible[0].file, chip: entry.chip, idx: eligible[0].idx });
      }

      matched.sort((a, b) => a.idx - b.idx);
      return matched.map(({ file, chip }) => ({ file, chip }));
    }
    function extractChipCandidateLabels(chip) {
      if (!chip) return [];
      const raw = [];
      const push = (val) => {
        if (typeof val !== 'string') return;
        const cleaned = val.replace(/[\u00d7\u2715\u2716]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleaned) raw.push(cleaned);
      };
      push(chip.getAttribute?.('data-filename'));
      push(chip.getAttribute?.('data-name'));
      push(chip.getAttribute?.('title'));
      push(chip.getAttribute?.('aria-label'));
      push(chip.textContent);
      try {
        const subNodes = chip.querySelectorAll?.('[title], [aria-label], img[alt], [data-filename], [data-name], span, bdi') || [];
        for (const node of subNodes) {
          if (node.closest?.('[data-testid="input-attachment-remove"]')) continue;
          push(node.getAttribute?.('data-filename'));
          push(node.getAttribute?.('data-name'));
          push(node.getAttribute?.('title'));
          push(node.getAttribute?.('aria-label'));
          push(node.getAttribute?.('alt'));
          if (node.children?.length === 0) push(node.textContent);
        }
      } catch { }
      return Array.from(new Set(raw));
    }
    function bindChipsToFiles(scopeKey, editor, files) {
      if (!scopeKey || !Array.isArray(files) || !files.length) return;
      knownScopeFiles.set(scopeKey, files.map(f => ({ id: f.id, name: f.name, size: f.size })));
      const area = composerFor(editor);
      if (!area || typeof area.querySelectorAll !== 'function') return;
      const chips = Array.from(area.querySelectorAll(ATTACHMENT_CHIP_SELECTOR) || []);
      if (!chips.length) return;
      const validIds = new Set(files.map(f => f.id));
      const claimedIds = new Set();
      const unboundChips = [];
      for (const chip of chips) {
        const existing = chipFileIdMap.get(chip);
        if (existing && validIds.has(existing) && !claimedIds.has(existing)) {
          claimedIds.add(existing);
        } else {
          unboundChips.push(chip);
        }
      }
      const remainingFiles = files.filter(f => !claimedIds.has(f.id));
      const stillUnbound = [];
      for (const chip of unboundChips) {
        const labels = extractChipCandidateLabels(chip);
        const exactIdx = remainingFiles.findIndex(f => labels.includes(f.name));
        if (exactIdx !== -1) {
          const picked = remainingFiles.splice(exactIdx, 1)[0];
          chipFileIdMap.set(chip, picked.id);
          try { chip.setAttribute?.('data-ag-draft-file-id', picked.id); } catch { }
        } else {
          stillUnbound.push(chip);
        }
      }
      if (stillUnbound.length && stillUnbound.length === remainingFiles.length) {
        for (let i = 0; i < stillUnbound.length; i++) {
          const picked = remainingFiles[i];
          chipFileIdMap.set(stillUnbound[i], picked.id);
          try { stillUnbound[i].setAttribute?.('data-ag-draft-file-id', picked.id); } catch { }
        }
      }
    }
    function scheduleChipBinding(scopeKey, editor, files, reconcile = null) {
      if (!scopeKey || !Array.isArray(files) || !files.length) return;
      const visitSeq = scopeVisitSeq;
      bindChipsToFiles(scopeKey, editor, files);
      for (const delay of [60, 220]) {
        const timer = setTimeout(() => {
          chipBindTimers.delete(timer);
          if (!enabled || disposed || !started || visitSeq !== scopeVisitSeq) return;
          if (isDisconnectedNode(editor) || resolveCurrentScopeKey(editor) !== scopeKey) return;
          const area = composerFor(editor);
          if (reconcile && reconcile.fileId && area && !isDisconnectedNode(area)) {
            const liveChips = queryAttachmentChips(area);
            const latestFiles = knownScopeFiles.get(scopeKey) || files;
            const expectedChipCount = Array.isArray(latestFiles) && latestFiles.length ? latestFiles.length : 1;
            const matchedChipGone = Boolean(
              reconcile.chip && isDisconnectedNode(reconcile.chip) && liveChips.length < expectedChipCount
            );
            if ((liveChips.length === 0 || matchedChipGone) && !pendingSend) {
              if (!reconcile.rolledBack) {
                reconcile.rolledBack = true;
                void rollbackOrphanAttachment(scopeKey, editor, reconcile.fileId);
              }
              return;
            }
          }
          bindChipsToFiles(scopeKey, editor, knownScopeFiles.get(scopeKey) || files);
        }, delay);
        chipBindTimers.add(timer);
      }
    }

    function rollbackOrphanAttachment(scopeKey, editor, fileId) {
      if (!scopeKey || !fileId || !options.fileAction) return Promise.resolve({ ok: true });
      return enqueueWrite(scopeKey, async () => {
        if (!enabled || !policy.includeAttachments) return { ok: true };
        const res = await options.fileAction({ action: 'forgetAttachments', scopeKey, id: fileId });
        if (res?.ok) {
          const remaining = Array.isArray(res.files) ? res.files : [];
          if (remaining.length) {
            knownScopeFiles.set(scopeKey, remaining);
            syncCachedScopeFiles(scopeKey, remaining);
          } else {
            knownScopeFiles.delete(scopeKey);
            syncCachedScopeFiles(scopeKey, []);
            if (editor && editor.isConnected !== false && resolveCurrentScopeKey(editor) === scopeKey && !readEditorText(editor).trim()) {
              const cache = readLocalCache();
              if (Object.prototype.hasOwnProperty.call(cache, scopeKey)) {
                delete cache[scopeKey];
                writeLocalCache(cache);
              }
              remoteKnownScopes.delete(scopeKey);
              if (bannerScopeKey === scopeKey) hideRecoveryBanner();
            }
          }
        }
        return res;
      });
    }

    const chunkBytes = 1024 * 1024;
    async function uploadDraftFile(key, file, draft, updatedAt, current) {
      const call = payload => options.fileAction({ ...payload, scopeKey: key });
      const meta = { name: file.name, size: file.size, updatedAt, text: draft.text, truncated: draft.truncated };
      if (file.size <= chunkBytes) {
        const data = new Uint8Array(await file.arrayBuffer());
        if (!current()) return;
        if (data.byteLength !== file.size) return { ok: false };
        return call({ ...meta, action: 'attach', data });
      }
      const begin = await call({ ...meta, action: 'beginAttachment' });
      if (!begin?.ok || !begin.token) return { ok: false };
      const token = begin.token;
      let complete = false;
      try {
        for (let offset = 0; offset < file.size; offset += chunkBytes) {
          if (!current()) return;
          const end = Math.min(offset + chunkBytes, file.size);
          const data = new Uint8Array(await file.slice(offset, end).arrayBuffer());
          if (!current()) return;
          if (data.byteLength !== end - offset) return { ok: false };
          const written = await call({ action: 'appendAttachment', token, data, offset });
          if (!written?.ok || written.offset !== end) return { ok: false };
        }
        if (!current()) return;
        const result = await call({ action: 'finishAttachment', token });
        complete = Boolean(result?.ok);
        return result;
      } finally {
        if (!complete) {
          try { await call({ action: 'cancelAttachment', token }); } catch {  }
        }
      }
    }

    function onComposerFiles(event) {
      if (!enabled || !started || disposed || !policy.includeAttachments || !options.fileAction
          || !event.isTrusted || clearAllInFlight || isProgrammaticSubmitNow()) return;
      const target = event.target;
      const area = composerFor(target);
      if (!area || isInlineToolCardInput(target) || target.closest?.('[data-ag-ws-owned="true"], [role="dialog"]')) return;
      if (event.type === 'change' && !target.matches?.(fileSelector)) return;
      const editor = resolveEditorFromEventTarget(target) || findEditorInContainer(area);
      if (!editor || composerFor(editor) !== area || !isManagedComposerEditor(editor)) return;
      const list = event.type === 'change' ? target.files : (event.clipboardData || event.dataTransfer)?.files;
      if (!list?.length) return;
      const rawFiles = Array.from(list).filter(Boolean);
      if (!rawFiles.length) return;
      syncScope({ editorEl: editor });
      if (scopePending || !activeScopeKey) return;
      const key = resolveCurrentScopeKey(editor);
      if (!key || key !== activeScopeKey) return;
      const beforeChips = new Set(queryAttachmentChips(area));
      const startEpoch = fileEpoch;
      const startConsentEpoch = consentEpoch;
      const startExtEpoch = externalWriteEpoch;
      const startScopeEpoch = getScopeWriteEpoch(key);

      const isWaitStillValid = () => (
        enabled && started && !disposed && !scopePending && policy.includeAttachments && !clearAllInFlight && !isProgrammaticSubmitNow()
        && startEpoch === fileEpoch && startConsentEpoch === consentEpoch
        && startExtEpoch === externalWriteEpoch && startScopeEpoch === getScopeWriteEpoch(key)
        && editor.isConnected !== false && area.isConnected !== false
        && resolveCurrentScopeKey(editor) === key && activeScopeKey === key
      );

      void waitForComposerChips(area, beforeChips, {
        expectedCount: rawFiles.length,
        scopeKey: key,
        isStillValid: isWaitStillValid
      }).then(addedChips => {
        if (!isWaitStillValid()) return;
        if (!addedChips.length) return;
        const acceptedEntries = matchAcceptedFiles(rawFiles, addedChips);
        if (!acceptedEntries.length) return;
        const text = readEditorText(editor);
        if (isProgrammaticResidue(text)) return;
        remoteFetchSeq++;
        hideRecoveryBanner();
        const draft = clampDraftTextUtf8(text, MAX_DRAFT_BYTES);
        const ticket = fileWrites.get(key) || { pending: 0 };
        const current = () => (
          enabled && !disposed && policy.includeAttachments && !clearAllInFlight
          && startEpoch === fileEpoch && startConsentEpoch === consentEpoch
          && startExtEpoch === externalWriteEpoch && startScopeEpoch === getScopeWriteEpoch(key)
          && fileWrites.get(key) === ticket
        );
        const rejected = [];
        const skipped = file => {
          rejected.push(file?.name?.slice(0, 48) || '…');
          const count = getDraftsCopy(getLangNow()).fileCount.replace('{n}', String(rejected.length));
          emitToast(getDraftsCopy(getLangNow()).fileSkipped + ' ' + count + ' (' + rejected.slice(0, 2).join(', ') +
            (rejected.length > 2 ? '…' : '') + ')', 'err');
        };
        for (const { file, chip: matchedChip } of acceptedEntries) {
          if (!file || !file.name || file.webkitRelativePath || !file.size || file.size > policy.maxMiB * 1024 * 1024
              || typeof file.arrayBuffer !== 'function' || !/\.(png|jpe?g|gif|webp|avif|mp3|wav|ogg|flac|m4a|aac|mp4|webm|mov|mkv|pdf|md|txt|csv|docx|xlsx|pptx)$/i.test(file.name)) {
            skipped(file);
            continue;
          }
          const updatedAt = nowFn();
          remoteKnownScopes.add(key);
          fileWrites.set(key, ticket);
          ticket.pending++;
          void enqueueWrite(key, async () => {
            if (!current()) return;
            const prevIds = new Set((knownScopeFiles.get(key) || []).map(f => f.id));
            let result;
            try { result = await uploadDraftFile(key, file, draft, updatedAt, current); } catch { result = { ok: false }; }
            if (current()) {
              if (result?.ok && Array.isArray(result.files)) {
                const findNewestUploadedItem = (items) => {
                  for (let i = items.length - 1; i >= 0; i--) {
                    const f = items[i];
                    if (f?.id && !prevIds.has(f.id) && f.name === file.name && f.size === file.size) return f;
                  }
                  for (let i = items.length - 1; i >= 0; i--) {
                    const f = items[i];
                    if (f?.id && !prevIds.has(f.id)) return f;
                  }
                  return items.at(-1) || null;
                };
                const uploadedItem = result.duplicate ? null : findNewestUploadedItem(result.files);
                const sameLiveComposer = !scopePending && editor.isConnected !== false && area.isConnected !== false
                  && resolveCurrentScopeKey(editor) === key;
                if (sameLiveComposer && uploadedItem?.id) {
                  const liveChips = queryAttachmentChips(area);
                  const expectedChipCount = result.files.length;
                  const chipRemovedInFlight = Boolean(
                    matchedChip && isDisconnectedNode(matchedChip) && liveChips.length < expectedChipCount
                  );
                  if (liveChips.length === 0 || chipRemovedInFlight) {
                    const forgetRes = await options.fileAction({ action: 'forgetAttachments', scopeKey: key, id: uploadedItem.id });
                    if (forgetRes?.ok) {
                      const remaining = Array.isArray(forgetRes.files) ? forgetRes.files : [];
                      if (remaining.length) {
                        knownScopeFiles.set(key, remaining);
                      } else {
                        knownScopeFiles.delete(key);
                        if (!readEditorText(editor).trim()) {
                          const cache = readLocalCache();
                          if (Object.prototype.hasOwnProperty.call(cache, key)) {
                            delete cache[key];
                            writeLocalCache(cache);
                          }
                          remoteKnownScopes.delete(key);
                          if (bannerScopeKey === key) hideRecoveryBanner();
                        }
                      }
                    }
                    return;
                  }
                  if (matchedChip && matchedChip.isConnected !== false) {
                    chipFileIdMap.set(matchedChip, uploadedItem.id);
                    try { matchedChip.setAttribute?.('data-ag-draft-file-id', uploadedItem.id); } catch { }
                  }
                }
                if (sameLiveComposer && activeScopeKey === key) {
                  attachActiveDraftObserver(key, editor);
                }
                const reconcile = uploadedItem?.id
                  ? { fileId: uploadedItem.id, chip: matchedChip || null, rolledBack: false }
                  : null;
                scheduleChipBinding(key, editor, result.files, reconcile);
              } else if (!result?.ok) {
                skipped(file);
              }
            }
          }).finally(() => {
            if (--ticket.pending === 0 && fileWrites.get(key) === ticket) fileWrites.delete(key);
          });
        }
      });
    }

    function forgetRemovedAttachment(button) {
      if (!policy.includeAttachments || !options.fileAction || !button.closest?.('[data-testid="input-attachment-remove"]')) return;
      const area = composerFor(button);
      const editor = findEditorInContainer(area);
      if (!editor || !isManagedComposerEditor(editor)) return;
      const key = resolveCurrentScopeKey(editor);
      if (!key) return;
      const chip = button.closest(ATTACHMENT_CHIP_SELECTOR);
      const allChips = area && typeof area.querySelectorAll === 'function'
        ? Array.from(area.querySelectorAll(ATTACHMENT_CHIP_SELECTOR) || [])
        : (chip ? [chip] : []);
      const chipIndex = chip ? allChips.indexOf(chip) : -1;
      const totalChips = allChips.length;
      const mappedId = (chip && chipFileIdMap.get(chip))
        || chip?.getAttribute?.('data-ag-draft-file-id')
        || chip?.getAttribute?.('data-attachment-id')
        || '';
      const labels = extractChipCandidateLabels(chip);
      const sameLabelRank = (() => {
        if (!chip || !labels.length || allChips.length <= 1) return -1;
        let rank = 0;
        for (const c of allChips) {
          if (c === chip) return rank;
          const cLabels = extractChipCandidateLabels(c);
          if (cLabels.some(l => labels.includes(l))) rank += 1;
        }
        return -1;
      })();
      void enqueueWrite(key, async () => {
        const latest = await options.getDraftRemote?.(key);
        if (latest?.ok === false) return latest;
        const files = latest?.draft?.files || [];
        if (!files.length) return { ok: true };
        let targetId = '';
        if (mappedId && files.some(item => item.id === mappedId)) {
          targetId = mappedId;
        } else {
          const exactMatches = files.filter(item => labels.includes(item.name));
          if (exactMatches.length === 1) {
            targetId = exactMatches[0].id;
          } else if (exactMatches.length > 1 && sameLabelRank >= 0 && sameLabelRank < exactMatches.length) {
            targetId = exactMatches[sameLabelRank].id;
          } else if (!exactMatches.length) {
            const subMatches = files.filter(item => item.name && item.name.length >= 3 && labels.some(l => l.includes(item.name)));
            if (subMatches.length === 1) {
              targetId = subMatches[0].id;
            } else if (subMatches.length > 1 && sameLabelRank >= 0 && sameLabelRank < subMatches.length) {
              targetId = subMatches[sameLabelRank].id;
            }
          }
          if (!targetId && files.length === 1 && totalChips <= 1) {
            targetId = files[0].id;
          } else if (!targetId && totalChips === files.length && chipIndex >= 0 && chipIndex < files.length) {
            targetId = files[chipIndex].id;
          }
        }
        if (!enabled || !policy.includeAttachments) return;
        if (!targetId) return { ok: true, skippedAmbiguous: true };
        const res = await options.fileAction({ action: 'forgetAttachments', scopeKey: key, id: targetId });
        if (res?.ok && Array.isArray(res.files)) {
          if (res.files.length) knownScopeFiles.set(key, res.files);
          else knownScopeFiles.delete(key);
          syncCachedScopeFiles(key, res.files);
        }
        return res;
      });
    }

    async function reattachFiles(scopeKey, draft, editor, stillCurrent, restoreText, progress) {
      const area = composerFor(editor);
      const control = area?.querySelector?.(fileSelector);
      const startEpoch = fileEpoch;
      const valid = () => stillCurrent() && startEpoch === fileEpoch && policy.includeAttachments
        && !hasNativeFiles(editor) && !readEditorText(editor).trim() && !control?.files?.length;
      if (!valid() || !win?.DataTransfer || !win?.File || !control || !Array.isArray(draft?.files) || !draft.files.length
          || (draft.files.length > 1 && !control.multiple) || !options.fileAction) return false;
      const transfer = new win.DataTransfer();
      for (const item of draft.files) {
        if (!valid()) return false;
        const parts = [];
        for (let offset = 0; offset < item.size; offset += chunkBytes) {
          if (!valid()) return false;
          const result = await options.fileAction({ action: 'readAttachment', scopeKey, id: item.id, offset });
          if (!valid() || !result?.ok || result.id !== item.id || result.name !== item.name
              || result.size !== item.size || (result.offset ?? 0) !== offset || !(result.data instanceof Uint8Array)
              || result.data.byteLength !== Math.min(chunkBytes, item.size - offset)) return false;
          parts.push(new win.Blob([result.data]));
          progress?.(result.data.byteLength);
        }
        transfer.items.add(new win.File(parts, item.name, { type: item.type }));

      }
      if (!valid() || !control.isConnected || !nodeContains(area, control) || !restoreText()) return false;
      if (resolveCurrentScopeKey(editor) !== scopeKey || !control.isConnected || hasNativeFiles(editor)) return false;
      const beforeChips = new Set(queryAttachmentChips(area));
      isRestoring = true;
      try {
        control.files = transfer.files;
        control.dispatchEvent(new win.Event('change', { bubbles: true }));
      } finally {
        isRestoring = false;
      }
      const addedChips = await waitForComposerChips(area, beforeChips, {
        expectedCount: draft.files.length,
        isStillValid: () => !disposed && started && enabled && startEpoch === fileEpoch
          && editor.isConnected !== false && area.isConnected !== false
          && resolveCurrentScopeKey(editor) === scopeKey
      });
      if (!addedChips.length) return false;
      scheduleChipBinding(scopeKey, editor, draft.files);
      attachActiveDraftObserver(scopeKey, editor);
      return true;
    }

    function isNativeCompletionPopupOpen() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return false;
      try {
        const items = doc.querySelectorAll('[role="option"][id^="typeahead-item-"]');
        for (const item of (items || [])) {
          if (item && !item.hidden && item.getAttribute?.('aria-hidden') !== 'true') return true;
        }
      } catch { }
      return false;
    }

    function onCompositionStart(ev) {
      if (!enabled || !started || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev?.target);
      if (!editorEl) return;
      isComposing = true;
    }

    function migrateRetargetedDraftWithFiles(prevScope, nextScope, liveText, editorEl) {
      const safePrev = normalizeStrictScopeKey(prevScope);
      const safeNext = normalizeStrictScopeKey(nextScope);
      if (!safePrev || !safeNext || safePrev === safeNext) return;
      const epoch = consentEpoch;
      const visitSeq = scopeVisitSeq;
      const priorPrevWrite = writes.get(safePrev);
      const initialClamped = clampDraftTextUtf8(liveText, MAX_DRAFT_BYTES);
      const startedAt = Math.round(nowFn());

      const isEditorOnSafeNext = () => Boolean(
        editorEl
        && editorEl.isConnected !== false
        && !isDisconnectedNode(editorEl)
        && !scopePending
        && activeScopeKey === safeNext
        && resolveCurrentScopeKey(editorEl) === safeNext
      );

      const readFreshSnapshot = () => {
        const cache = readLocalCache();
        const existing = getOwnCacheEntry(cache, safeNext);
        const existingAt = Number(existing?.updatedAt || 0);
        const nowTs = Math.round(nowFn());
        let text = initialClamped.text;
        let truncated = initialClamped.truncated;
        let updatedAt = Math.max(startedAt, existingAt);

        if (isEditorOnSafeNext()) {
          const liveNow = readEditorText(editorEl);
          if (!isProgrammaticResidue(liveNow)) {
            const liveClamped = clampDraftTextUtf8(liveNow, MAX_DRAFT_BYTES);
            text = liveClamped.text;
            truncated = liveClamped.truncated;
            updatedAt = Math.max(startedAt, existingAt, nowTs);
          }
        } else if (existing && typeof existing.text === 'string' && existingAt >= startedAt) {
          text = existing.text;
          truncated = Boolean(existing.truncated);
          updatedAt = existingAt;
        }
        return { text, truncated, updatedAt, existing, existingAt };
      };

      const checkAbortState = (snapshotText = '') => {
        if (!enabled || disposed || epoch !== consentEpoch || clearAllInFlight) {
          return { aborted: true, submitted: false };
        }
        let submitted = Boolean(
          (inFlightNewChatSend && inFlightNewChatSend.prevScope === safeNext)
          || (pendingSend && pendingSend.scopeKey === safeNext)
        );
        if (!submitted) {
          for (const rec of firstTurnReconciles.values()) {
            if (rec && rec.prevScope === safeNext) {
              submitted = true;
              break;
            }
          }
        }
        const checkTexts = [snapshotText, initialClamped.text].filter((s) => typeof s === 'string' && s.trim() !== '');
        if (!submitted) {
          for (const candidate of checkTexts) {
            if (isRecentlySubmittedDraft(safeNext, { text: candidate, updatedAt: startedAt })) {
              submitted = true;
              break;
            }
          }
        }
        if (!submitted) {
          pruneSubmittedFingerprints(nowFn());
          for (const entry of recentlySubmittedFingerprints.values()) {
            if (entry && entry.scopeKey === safeNext && Number(entry.at || 0) >= startedAt) {
              submitted = true;
              break;
            }
          }
        }
        if (submitted) return { aborted: true, submitted: true };
        if (visitSeq !== scopeVisitSeq) {
          const existing = getOwnCacheEntry(readLocalCache(), safeNext);
          const hasSavedContent = Boolean(
            existing
            && ((typeof existing.text === 'string' && existing.text.trim() !== '') || (Array.isArray(existing.files) && existing.files.length > 0))
          );
          const hasPendingForNext = Boolean(
            pendingDraftPayload
            && pendingDraftPayload.scopeKey === safeNext
            && (String(pendingDraftPayload.text || '').trim() !== '' || pendingDraftPayload.keepAttachments)
          );
          if (!hasSavedContent && !hasPendingForNext && !remoteKnownScopes.has(safeNext)) {
            return { aborted: true, submitted: false };
          }
        }
        if (isEditorOnSafeNext()) {
          const liveNow = readEditorText(editorEl);
          if (!liveNow.trim() && !hasNativeFiles(editorEl)) {
            return { aborted: true, submitted: false };
          }
        }
        return { aborted: false, submitted: false };
      };

      const discardAbortedMigration = async (uploadedToNext, submitted) => {
        if (
          uploadedToNext
          && enabled
          && !disposed
          && epoch === consentEpoch
          && !clearAllInFlight
          && typeof options.deleteDraftRemote === 'function'
        ) {
          try { await options.deleteDraftRemote(safeNext); } catch { }
        }
        if (submitted && enabled && !disposed && epoch === consentEpoch && !clearAllInFlight) {
          deleteDraftForScope(safePrev, { forceRemote: true });
        }
        return { ok: false, aborted: true };
      };

      void enqueueWrite(safeNext, async () => {
        if (priorPrevWrite) {
          try { await priorPrevWrite; } catch { }
        }
        let abortState = checkAbortState();
        if (abortState.aborted) return discardAbortedMigration(false, abortState.submitted);

        if (!policy.includeAttachments || typeof options.fileAction !== 'function' || typeof options.getDraftRemote !== 'function') {
          const snap = readFreshSnapshot();
          abortState = checkAbortState(snap.text);
          if (abortState.aborted) return discardAbortedMigration(false, abortState.submitted);
          if (snap.text.trim()) {
            const cache = readLocalCache();
            const cur = getOwnCacheEntry(cache, safeNext);
            if (!cur || Number(cur.updatedAt || 0) <= snap.updatedAt) {
              cache[safeNext] = {
                text: snap.text,
                updatedAt: snap.updatedAt,
                charCount: snap.text.length,
                ...(cur?.files?.length ? { files: cur.files } : {}),
                truncated: snap.truncated
              };
              writeLocalCache(cache);
            }
            if (typeof options.saveDraftRemote === 'function') {
              remoteKnownScopes.add(safeNext);
              await options.saveDraftRemote(safeNext, snap.text, snap.updatedAt, snap.truncated, false);
            }
          }
          deleteDraftForScope(safePrev, { forceRemote: true });
          return { ok: true };
        }
        const prevRes = await options.getDraftRemote(safePrev);
        abortState = checkAbortState();
        if (abortState.aborted) return discardAbortedMigration(false, abortState.submitted);
        const prevFiles = (prevRes?.ok && Array.isArray(prevRes?.draft?.files)) ? prevRes.draft.files : [];
        if (!prevFiles.length) {
          const snap = readFreshSnapshot();
          abortState = checkAbortState(snap.text);
          if (abortState.aborted) return discardAbortedMigration(false, abortState.submitted);
          if (snap.text.trim()) {
            const cache = readLocalCache();
            const cur = getOwnCacheEntry(cache, safeNext);
            if (!cur || Number(cur.updatedAt || 0) <= snap.updatedAt) {
              cache[safeNext] = {
                text: snap.text,
                updatedAt: snap.updatedAt,
                charCount: snap.text.length,
                ...(cur?.files?.length ? { files: cur.files } : {}),
                truncated: snap.truncated
              };
              writeLocalCache(cache);
            }
            if (typeof options.saveDraftRemote === 'function') {
              remoteKnownScopes.add(safeNext);
              await options.saveDraftRemote(safeNext, snap.text, snap.updatedAt, snap.truncated, false);
            }
          }
          deleteDraftForScope(safePrev, { forceRemote: true });
          return { ok: true };
        }
        const callNext = payload => options.fileAction({ ...payload, scopeKey: safeNext });
        let latestFiles = [];
        let uploadedToNext = false;
        let lastUploadedText = null;
        for (const item of prevFiles) {
          const itemSnap = readFreshSnapshot();
          abortState = checkAbortState(itemSnap.text);
          if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
          const meta = {
            name: item.name,
            size: item.size,
            updatedAt: itemSnap.updatedAt,
            text: itemSnap.text,
            truncated: itemSnap.truncated
          };
          if (item.size <= chunkBytes) {
            const readRes = await options.fileAction({ action: 'readAttachment', scopeKey: safePrev, id: item.id, offset: 0 });
            const postReadSnap = readFreshSnapshot();
            abortState = checkAbortState(postReadSnap.text);
            if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
            if (!readRes?.ok || !(readRes.data instanceof Uint8Array) || readRes.data.byteLength !== item.size) {
              return { ok: false };
            }
            const upMeta = {
              name: item.name,
              size: item.size,
              updatedAt: postReadSnap.updatedAt,
              text: postReadSnap.text,
              truncated: postReadSnap.truncated
            };
            const upRes = await callNext({ ...upMeta, action: 'attach', data: readRes.data });
            if (!upRes?.ok || !Array.isArray(upRes.files)) return { ok: false };
            uploadedToNext = true;
            latestFiles = upRes.files;
            lastUploadedText = upMeta.text;
          } else {
            const begin = await callNext({ ...meta, action: 'beginAttachment' });
            if (!begin?.ok || !begin.token) return { ok: false };
            const token = begin.token;
            let complete = false;
            try {
              for (let offset = 0; offset < item.size; offset += chunkBytes) {
                abortState = checkAbortState();
                if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
                const readRes = await options.fileAction({ action: 'readAttachment', scopeKey: safePrev, id: item.id, offset });
                abortState = checkAbortState();
                if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
                const expectedLen = Math.min(chunkBytes, item.size - offset);
                if (!readRes?.ok || !(readRes.data instanceof Uint8Array) || readRes.data.byteLength !== expectedLen) {
                  return { ok: false };
                }
                const appRes = await callNext({ action: 'appendAttachment', token, data: readRes.data, offset });
                if (!appRes?.ok || appRes.offset !== offset + expectedLen) return { ok: false };
              }
              const finSnap = readFreshSnapshot();
              abortState = checkAbortState(finSnap.text);
              if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
              const finRes = await callNext({
                action: 'finishAttachment',
                token,
                updatedAt: Math.max(meta.updatedAt, finSnap.updatedAt),
                text: finSnap.text,
                truncated: finSnap.truncated
              });
              if (!finRes?.ok || !Array.isArray(finRes.files)) return { ok: false };
              complete = true;
              uploadedToNext = true;
              latestFiles = finRes.files;
              lastUploadedText = finSnap.text;
            } finally {
              if (!complete) {
                try { await callNext({ action: 'cancelAttachment', token }); } catch { }
              }
            }
          }
        }
        const finalSnap = readFreshSnapshot();
        abortState = checkAbortState(finalSnap.text);
        if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);

        if (typeof options.saveDraftRemote === 'function' && lastUploadedText !== null && finalSnap.text !== lastUploadedText) {
          try {
            await options.saveDraftRemote(safeNext, finalSnap.text, finalSnap.updatedAt, finalSnap.truncated, true);
          } catch { }
          abortState = checkAbortState(finalSnap.text);
          if (abortState.aborted) return discardAbortedMigration(uploadedToNext, abortState.submitted);
        }

        remoteKnownScopes.add(safeNext);
        const cache = readLocalCache();
        const existingCache = getOwnCacheEntry(cache, safeNext);
        const existingCacheAt = Number(existingCache?.updatedAt || 0);
        const keepExistingCache = Boolean(
          existingCache
          && existingCacheAt > finalSnap.updatedAt
          && typeof existingCache.text === 'string'
        );
        const mergedText = keepExistingCache ? existingCache.text : finalSnap.text;
        const mergedUpdatedAt = keepExistingCache ? existingCacheAt : Math.max(finalSnap.updatedAt, existingCacheAt);
        const mergedTruncated = keepExistingCache ? Boolean(existingCache.truncated) : finalSnap.truncated;
        cache[safeNext] = {
          text: mergedText,
          updatedAt: mergedUpdatedAt,
          charCount: mergedText.length,
          ...(latestFiles.length ? { files: latestFiles } : {}),
          truncated: mergedTruncated
        };
        writeLocalCache(cache);
        if (latestFiles.length) {
          knownScopeFiles.set(safeNext, latestFiles.map(f => ({ id: f.id, name: f.name, size: f.size })));
          if (isEditorOnSafeNext()) {
            scheduleChipBinding(safeNext, editorEl, latestFiles);
          }
        }
        deleteDraftForScope(safePrev, { forceRemote: true });
        return { ok: true, files: latestFiles };
      });
    }

    function onCompositionEnd(ev) {
      if (!enabled || !started || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev?.target);
      if (!editorEl) return;
      isComposing = false;
      syncScope({ editorEl });
      const text = readEditorText(editorEl);
      if (isProgrammaticResidue(text)) return;
      if (!text.trim()) {
        handleEmptyEditor(editorEl);
        return;
      }
      if (scopePending || !activeScopeKey) {
        hideRecoveryBanner();
        if (scopePending) scheduleScopeAlignmentCheck();
        return;
      }
      lastProgrammaticSubmitAt = 0;
      if (pendingSend && pendingSend.editorEl === editorEl && text !== pendingSend.initialText) {
        cancelPendingSend();
      }
      if (!pendingSend) unmarkSubmittedFingerprint(text);
      hideRecoveryBanner();
      attachActiveDraftObserver(activeScopeKey, editorEl);
      scheduleDraftSave(activeScopeKey, text, hasBoundAttachmentsForScope(activeScopeKey, editorEl));
    }

    function handleEmptyEditor(editorEl) {
      if (isRestoring) return;
      if (checkInFlightNewChatSend(editorEl)) return;
      if (checkPendingSendCleared()) return;
      if (scopePending || !activeScopeKey) return;
      if (editorEl && activeEditor && editorEl !== activeEditor) return;
      if (policy.includeAttachments && hasNativeFiles(editorEl)) {
        scheduleDraftSave(activeScopeKey, '', true);
      } else {
        deleteDraftForScope(activeScopeKey, { forceRemote: restoredScopes.has(activeScopeKey) });
      }
    }

    function onPointerDown(ev) {
      if (!enabled || !started || !ev || isProgrammaticSubmitNow()) return;
      const targetEl = ev.target?.nodeType === 1 ? ev.target : ev.target?.parentElement;
      if (pendingSend && targetEl && !targetEl.closest?.('[data-ag-ws-owned="true"]') && !isInsidePendingSendComposer(targetEl)) {

        if (!pendingSend.scopeKey.startsWith('draft:new:') || isConversationNavTarget(targetEl)) {
          cancelPendingSend();
        }
      }
      const pressedComposer = targetEl ? getVoiceGuard().press(targetEl) : null;
      if (pressedComposer && bannerHost) {
        const bannerComposer = resolveVoiceComposer(activeBannerEditor);
        if (!bannerComposer || pressedComposer === bannerComposer) {
          hideRecoveryBanner();
        }
      }
      if (targetEl && !targetEl.closest?.('[data-ag-ws-owned="true"]') && targetEl.closest?.('[data-testid="project-selector-trigger"]')) {
        const triggerEd = findEditorFromNodeContext(targetEl, collectManagedComposerEditors(doc), collectSplitPaneContainers(doc));
        if (triggerEd && triggerEd !== activeEditor) {
          syncScope({ editorEl: triggerEd, triggerEl: targetEl });
        }
      }
    }

    function cancelEditorSample() {
      if (editorSampleTimer !== null) clearTimeout(editorSampleTimer);
      editorSampleTimer = null;
    }

    function onBeforeEdit(ev) {
      if (!enabled || !started || isRestoring || ev?.isTrusted === false || ev?.isComposing || isComposing || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev?.target);
      if (!editorEl) return;
      cancelEditorSample();
      const scopeState = resolveScopeState(editorEl);
      if (scopeState.pending) {
        syncScope({ editorEl });
        return;
      }
      const scope = scopeState.scopeKey;
      if (!scope) return;
      const before = readEditorText(editorEl);
      const sampleVisitSeq = scopeVisitSeq;
      const timer = setTimeout(() => {
        if (editorSampleTimer !== timer) return;
        editorSampleTimer = null;
        if (!enabled || !started || disposed || isRestoring || isComposing || scopePending
          || sampleVisitSeq !== scopeVisitSeq
          || editorEl.isConnected === false
          || (activeEditor && activeEditor !== editorEl)
          || (activeScopeKey && activeScopeKey !== scope)
          || resolveCurrentScopeKey(editorEl) !== scope
          || readEditorText(editorEl) === before) return;
        onInput({ target: editorEl });
      }, 0);
      editorSampleTimer = timer;
    }

    function onInput(ev) {
      if (!enabled || !started || isRestoring || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev?.target);
      if (!editorEl) return;
      cancelEditorSample();
      getVoiceGuard().resume(editorEl);
      syncScope({ editorEl });
      if (isComposing || ev?.isComposing) return;
      const text = readEditorText(editorEl);
      if (isProgrammaticResidue(text)) return;
      if (!text.trim()) {
        handleEmptyEditor(editorEl);
        return;
      }
      if (scopePending || !activeScopeKey) {
        hideRecoveryBanner();
        if (scopePending) scheduleScopeAlignmentCheck();
        return;
      }
      lastProgrammaticSubmitAt = 0;
      if (pendingSend && pendingSend.editorEl === editorEl && text !== pendingSend.initialText) {
        cancelPendingSend();
      }
      if (!pendingSend) unmarkSubmittedFingerprint(text);
      hideRecoveryBanner();
      attachActiveDraftObserver(activeScopeKey, editorEl);
      scheduleDraftSave(activeScopeKey, text, hasBoundAttachmentsForScope(activeScopeKey, editorEl));
    }

    function onFocusIn(ev) {
      if (!enabled || !started || disposed || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev?.target);
      if (!editorEl) return;
      syncScope({ editorEl });
      if (scopePending || !activeScopeKey) return;
      if (recoverySettledScope !== activeScopeKey && readEditorText(editorEl).trim() === '' && !getVoiceGuard().active(editorEl)) {
        void checkRecoveryForScope(activeScopeKey, editorEl);
      }
    }

    function onKeyDown(ev) {
      if (!enabled || !started || !ev || isProgrammaticSubmitNow()) return;
      const editorEl = resolveEditorFromEventTarget(ev.target);
      if (editorEl && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
        getVoiceGuard().resume(editorEl);
      }
      if (editorEl && (ev.key === 'Backspace' || ev.key === 'Delete')) {
        if (scopePending || resolveScopeState(editorEl).pending) {
          syncScope({ editorEl });
          return;
        }
        onBeforeEdit(ev);
        return;
      }
      if (ev.defaultPrevented) return;
      if (ev.key !== 'Enter' || ev.shiftKey) return;
      if (isComposing || ev.isComposing || ev.keyCode === 229) return;
      if (!editorEl) return;
      if (isNativeCompletionPopupOpen() || hasOnlyDisabledSendButton(editorEl)) return;
      syncScope({ editorEl });
      if (scopePending || !activeScopeKey) return;
      if (readEditorText(editorEl).trim() !== '' || hasNativeFiles(editorEl)) {
        markPotentialSend(activeScopeKey, editorEl, ev);
      }
    }

    function onSubmit(ev) {
      if (!enabled || !started || !ev || ev.defaultPrevented || isProgrammaticSubmitNow()) return;
      const targetEl = ev.target?.nodeType === 1 ? ev.target : ev.target?.parentElement;
      if (!targetEl) return;
      const area = composerFor(targetEl) || targetEl;
      const editorEl = resolveEditorFromEventTarget(targetEl) || findEditorInContainer(area);
      if (!editorEl || !isManagedComposerEditor(editorEl)) return;
      if (composerFor(editorEl) !== area && !nodeContains(area, editorEl)) return;
      syncScope({ editorEl });
      if (scopePending || !activeScopeKey) return;
      if (readEditorText(editorEl).trim() !== '' || hasNativeFiles(editorEl)) {
        markPotentialSend(activeScopeKey, editorEl, ev);
      }
    }

    function isInsideComposerActionArea(btn, editorEl) {
      if (!btn || typeof btn.closest !== 'function') return false;
      if (btn.closest('.surface-composer, [data-testid="agent-input-box"], form')) return true;
      if (!editorEl) return false;
      let cur = btn.parentElement;
      for (let hops = 0; cur && hops < 6; hops++) {
        if (typeof cur.contains === 'function' && cur.contains(editorEl)) return true;
        if (cur.children && Array.prototype.includes.call(cur.children, editorEl)) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function onClick(ev) {
      if (!enabled || !started || !ev || isProgrammaticSubmitNow()) return;
      const targetEl = ev.target?.nodeType === 1 ? ev.target : ev.target?.parentElement;
      const pressedComposer = targetEl ? getVoiceGuard().press(targetEl) : null;
      if (pressedComposer) {
        if (bannerHost) {
          const bannerComposer = resolveVoiceComposer(activeBannerEditor);
          if (!bannerComposer || pressedComposer === bannerComposer) {
            hideRecoveryBanner();
          }
        }
        return;
      }
      const el = targetEl;
      if (!el || typeof el.closest !== 'function') return;
      if (el.closest('[data-ag-ws-owned="true"]')) return;
      if (pendingSend && !isInsidePendingSendComposer(el)) {
        if (!pendingSend.scopeKey.startsWith('draft:new:') || isConversationNavTarget(el)) {
          cancelPendingSend();
        }
      }
      const btn = el.closest('button, [role="button"]');
      if (!btn) return;
      if (btn.getAttribute?.('data-testid') === 'project-selector-trigger' || el.closest?.('[data-testid="project-selector-trigger"]')) {
        const triggerEd = findEditorFromNodeContext(btn, collectManagedComposerEditors(doc), collectSplitPaneContainers(doc));
        if (triggerEd) {
          syncScope({ editorEl: triggerEd, triggerEl: btn });
        }
        return;
      }
      if (ev.isTrusted) forgetRemovedAttachment(btn);
      const btnComposer = btn.closest?.('.surface-composer, [data-testid="agent-input-box"]');
      const editorEl = btnComposer ? findEditorInContainer(btnComposer) : findMainComposerEditor(doc, { window: win, triggerEl: btn });
      if (!editorEl || !isInsideComposerActionArea(btn, editorEl)) return;
      if (isDisabledControl(btn) || !looksLikeSendButton(btn)) return;
      getVoiceGuard().resume(btn);
      syncScope({ editorEl });
      if (scopePending || !activeScopeKey) return;
      if (editorEl && (readEditorText(editorEl).trim() !== '' || hasNativeFiles(editorEl))) {
        markPotentialSend(activeScopeKey, editorEl, ev);
      }
    }

    function onVisibilityChange() {
      if (!started || !enabled) return;
      if (isDocOrWindowMinimized(doc, win)) {
        if (bannerRepositionHandle !== null) {
          cancelBannerReposition();
          bannerRepositionDeferredWhileHidden = true;
        }
        flushPendingDraft();
      } else if (bannerRepositionDeferredWhileHidden) {
        bannerRepositionDeferredWhileHidden = false;
        scheduleBannerReposition();
      }
    }

    function onWindowBlur() {
      if (!started || !enabled || disposed) return;
      if (isDocOrWindowMinimized(doc, win)) {
        if (bannerRepositionHandle !== null || (bannerHost && activeBannerWrap)) {
          cancelBannerReposition();
          bannerRepositionDeferredWhileHidden = true;
        }
        flushPendingDraft();
      }
    }

    function onWindowFocus() {
      if (!started || !enabled || disposed) return;
      if (isDocOrWindowMinimized(doc, win)) return;
      if (bannerRepositionDeferredWhileHidden) {
        bannerRepositionDeferredWhileHidden = false;
        scheduleBannerReposition();
      }
    }

    function onPageHide() {
      if (!started || !enabled) return;
      flushPendingDraft();
    }

    function syncScope(opts = {}) {
      if (!started || disposed || !enabled) return activeScopeKey;
      refreshCachedConvViews(true);
      const activeDomEl = doc?.activeElement;
      const focusOnBody = !activeDomEl || activeDomEl === doc?.body || activeDomEl === doc?.documentElement;
      const bannerModalOpen = isBannerModalDialogOpen();
      const focusOnBanner = Boolean(
        bannerHost
        && (
          bannerModalOpen
          || (activeDomEl && (activeDomEl === bannerHost || nodeContains(bannerHost, activeDomEl)))
        )
      );
      const lockBannerOwnerForModal = Boolean(
        bannerModalOpen
        && !opts.editorEl
        && !opts.triggerEl
        && !opts.sourceEl
        && !opts.paneEl
        && bannerScopeKey
        && activeBannerEditor
        && activeBannerEditor.isConnected !== false
        && isManagedComposerEditor(activeBannerEditor)
        && resolveCurrentScopeKey(activeBannerEditor) === bannerScopeKey
      );
      if (lockBannerOwnerForModal) {
        activeEditor = activeBannerEditor;
        activeScopeKey = bannerScopeKey;
      }
      const splitRoute = parseSplitPaneRoute(win);
      const routeFocusedTarget = splitRoute.isSplit ? splitRoute.focusedSlot : '';
      const currentEditorMatchesRouteFocus = lockBannerOwnerForModal
        || !routeFocusedTarget
        || (routeFocusedTarget === '_new'
          ? activeScopeKey.startsWith('draft:new:')
          : activeScopeKey === routeFocusedTarget);
      const splitFocusedPaneMismatch = Boolean(
        !lockBannerOwnerForModal
        && splitRoute.isSplit
        && splitRoute.focusedSlotAmbiguous
        && focusOnBody
        && !focusOnBanner
        && activeEditor
        && (() => {
          const curValid = collectManagedComposerEditors(doc);
          const curPanes = collectSplitPaneContainers(doc);
          const markedEd = findEditorInFocusedPane(doc, curValid, curPanes);
          return Boolean(markedEd && markedEd !== activeEditor);
        })()
      );
      const keepCurrentEditor = Boolean(
        lockBannerOwnerForModal
        || (
          !opts.editorEl
          && !opts.triggerEl
          && !opts.sourceEl
          && !opts.paneEl
          && !splitFocusedPaneMismatch
          && (focusOnBody || (focusOnBanner && activeBannerEditor && activeEditor === activeBannerEditor))
          && activeScopeKey
          && activeEditor
          && activeEditor.isConnected !== false
          && isManagedComposerEditor(activeEditor)
          && currentEditorMatchesRouteFocus
          && resolveCurrentScopeKey(activeEditor) === activeScopeKey
        )
      );
      const ed = opts.editorEl || (keepCurrentEditor ? activeEditor : findMainComposerEditor(doc, {
        window: win,
        triggerEl: opts.triggerEl,
        sourceEl: opts.sourceEl,
        paneEl: opts.paneEl,
        boundEditor: opts.boundEditor || (focusOnBanner ? activeBannerEditor : undefined),
        preferredEditor: (activeEditor && activeEditor.isConnected !== false && currentEditorMatchesRouteFocus)
          ? activeEditor
          : undefined
      }));
      const scopeState = resolveScopeState(ed);
      if (scopeState.pending) {
        if (!scopePendingSince) scopePendingSince = nowFn();
        scopePending = true;
        if (ed && ed !== activeEditor) {
          const prevScope = activeScopeKey;
          const prevEditor = activeEditor;
          const pendingHomeText = readEditorText(ed);
          if (inFlightNewChatSend) {
            if (prevScope === inFlightNewChatSend.targetUuid) {
              const looksLikeRollback = Boolean(
                pendingHomeText.trim() !== ''
                && !isProgrammaticResidue(pendingHomeText)
                && (!inFlightNewChatSend.submittedText || matchesFirstUserMessage(inFlightNewChatSend.submittedText, pendingHomeText, false))
              );
              if (looksLikeRollback) {
                cancelInFlightNewChatSend();
                removeFirstTurnReconcile(prevScope);
                unmarkSubmittedFingerprint(pendingHomeText);
              } else if (!checkInFlightNewChatSend(prevEditor)) {
                cancelInFlightNewChatSend();
              }
            } else {
              checkInFlightNewChatSend(ed);
            }
          } else if (UUID_RE.test(prevScope) && pendingHomeText.trim() !== '' && !isProgrammaticResidue(pendingHomeText)) {
            removeFirstTurnReconcile(prevScope);
            unmarkSubmittedFingerprint(pendingHomeText);
          }
          const prevPendingNewChatSend = Boolean(
            pendingSend
            && pendingSend.scopeKey === prevScope
            && prevScope.startsWith('draft:new:')
            && (nowFn() - pendingSend.at) <= SEND_PENDING_WINDOW_MS
          );
          if (prevPendingNewChatSend || (inFlightNewChatSend && inFlightNewChatSend.prevScope === prevScope)) {
            if (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope) {
              pendingDraftPayload = null;
              cancelDebounceTimer();
            }
          } else if (prevScope) {
            flushPendingDraft({ editorEl: prevEditor, scopeKey: prevScope });
          }
          if (pendingSend && pendingSend.editorEl !== ed) {
            cancelPendingSend();
          }
          recentUuidReturnToHome = null;
          isComposing = false;
          cancelEditorSample();
          scopeVisitSeq += 1;
          clearChipBindTimers();
          clearPendingChipWaits();
          detachActiveDraftObserver();
          activeEditor = ed;
          activeScopeKey = '';
          lastKnownMessageCount = null;
          scopePendingSince = nowFn();
          clearScopeAlignmentTimers();
        } else if (inFlightNewChatSend) {
          checkInFlightNewChatSend(ed);
        }
        remoteFetchSeq += 1;
        hideRecoveryBanner();
        recoverySettledScope = '';
        syncProjectSelectorObserver(ed || activeEditor);
        scheduleScopeAlignmentCheck();
        return activeScopeKey;
      }
      const wasScopePending = scopePending;
      scopePending = false;
      if (!scopeState.settledByFallback) scopePendingSince = 0;
      clearScopeAlignmentTimers();
      const nextScope = scopeState.scopeKey;
      const nextMsgCount = readCurrentMessageCount(nextScope);
      if (nextScope !== activeScopeKey || ed !== activeEditor) {
        isComposing = false;
        cancelEditorSample();
        const prevScope = activeScopeKey;
        const prevEditor = activeEditor;
        const pendingNewChatSendActive = Boolean(
          pendingSend
          && pendingSend.scopeKey === prevScope
          && prevScope.startsWith('draft:new:')
          && (nowFn() - pendingSend.at) <= SEND_PENDING_WINDOW_MS
        );
        if (!ed && pendingNewChatSendActive) {
          remoteFetchSeq += 1;
          activeEditor = null;
          detachActiveDraftObserver();
          hideRecoveryBanner();
          return activeScopeKey;
        }

        let rolledBackDraftText = '';
        if (inFlightNewChatSend && prevScope === inFlightNewChatSend.targetUuid && nextScope !== prevScope) {
          const rec = inFlightNewChatSend;
          if (nextScope.startsWith('draft:new:')) {
            const liveHomeText = ed ? readEditorText(ed) : '';
            const isHostRollback = Boolean(
              liveHomeText.trim() !== ''
              && !isProgrammaticResidue(liveHomeText)
              && (
                nextScope === rec.prevScope
                || (rec.submittedText && matchesFirstUserMessage(rec.submittedText, liveHomeText, false))
              )
            );
            if (isHostRollback) {
              rolledBackDraftText = liveHomeText;
              cancelInFlightNewChatSend();
              removeFirstTurnReconcile(rec.targetUuid);
            } else {
              confirmInFlightNewChatSend();
            }
          } else {

            if (!checkInFlightNewChatSend(prevEditor)) {
              cancelInFlightNewChatSend();
            }
          }
        }
        if (!rolledBackDraftText && UUID_RE.test(prevScope) && nextScope.startsWith('draft:new:') && ed && !isProgrammaticSubmitNow()) {
          const liveHomeText = readEditorText(ed);
          if (liveHomeText.trim() !== '' && !isProgrammaticResidue(liveHomeText)) {
            rolledBackDraftText = liveHomeText;
            removeFirstTurnReconcile(prevScope);
          }
        }

        const outgoingEditor = pendingSend?.editorEl || prevEditor;
        const outgoingClearedOrUnmounted = Boolean(
          outgoingEditor && (
            isDisconnectedNode(outgoingEditor)
            || !isVisibleComposerNode(outgoingEditor)
            || (readEditorText(outgoingEditor).trim() === '' && !hasNativeFiles(outgoingEditor))
          )
        );
        const sendConfirmedByRoute = Boolean(
          pendingNewChatSendActive
          && UUID_RE.test(nextScope)
          && outgoingClearedOrUnmounted
          && ed
          && readEditorText(ed).trim() === ''
          && !hasNativeFiles(ed)
        );
        const sendDeferredByRoute = Boolean(
          pendingNewChatSendActive
          && UUID_RE.test(nextScope)
          && !sendConfirmedByRoute
        );
        const isSameConnectedHomeSwitch = Boolean(
          !pendingNewChatSendActive
          && prevScope.startsWith('draft:new:')
          && nextScope.startsWith('draft:new:')
          && prevScope !== nextScope
          && ed
          && prevEditor
          && ed === prevEditor
          && ed.isConnected !== false
          && !isProgrammaticSubmitNow()
        );
        const liveRetargetText = isSameConnectedHomeSwitch ? readEditorText(ed) : '';
        const hasRetargetFiles = Boolean(isSameConnectedHomeSwitch && policy.includeAttachments && hasNativeFiles(ed));
        const isSameEditorProjectRetarget = Boolean(
          isSameConnectedHomeSwitch
          && (liveRetargetText.trim() !== '' || hasRetargetFiles)
          && !isProgrammaticResidue(liveRetargetText)
        );
        const submittedTextSnapshot = pendingSend?.initialText
          || (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope ? pendingDraftPayload.text : '')
          || (outgoingEditor ? readEditorText(outgoingEditor) : '')
          || getOwnCacheEntry(readLocalCache(), prevScope)?.text
          || '';
        const hadPendingFiles = Boolean(pendingSend?.hadFiles);
        const deferredPayload = (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope)
          ? { ...pendingDraftPayload }
          : null;

        scopeVisitSeq += 1;
        clearChipBindTimers();
        clearPendingChipWaits();
        remoteFetchSeq += 1;
        cancelPendingSend();

        if (sendConfirmedByRoute) {
          if (submittedTextSnapshot) recordSubmittedFingerprint(submittedTextSnapshot, prevScope);
          deleteDraftForScope(prevScope, { forceRemote: true });
        } else if (sendDeferredByRoute) {

          if (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope) {
            pendingDraftPayload = null;
            cancelDebounceTimer();
          }
          startInFlightNewChatSend({
            prevScope,
            targetUuid: nextScope,
            outgoingEditor,
            newEditor: ed,
            submittedText: submittedTextSnapshot,
            hadFiles: hadPendingFiles,
            pendingPayload: deferredPayload
          });
          startFirstTurnReconcile(prevScope, nextScope, submittedTextSnapshot);
        } else if (isSameEditorProjectRetarget) {
          if (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope) {
            pendingDraftPayload = null;
            cancelDebounceTimer();
          }
          if (hasRetargetFiles && typeof options.fileAction === 'function' && typeof options.getDraftRemote === 'function') {
            migrateRetargetedDraftWithFiles(prevScope, nextScope, liveRetargetText, ed);
          } else {
            commitDraftNow(nextScope, liveRetargetText);
            deleteDraftForScope(prevScope, { forceRemote: true });
          }
        } else {

          if (pendingNewChatSendActive) {
            if (pendingDraftPayload && pendingDraftPayload.scopeKey === prevScope) {
              pendingDraftPayload = null;
              cancelDebounceTimer();
            }
          } else {
            flushPendingDraft({ editorEl: prevEditor, scopeKey: prevScope });
          }
          if (prevScope.startsWith('draft:new:') && UUID_RE.test(nextScope)) {
            startFirstTurnReconcile(prevScope, nextScope, submittedTextSnapshot);
          }
        }

        activeEditor = ed;
        detachActiveDraftObserver();
        hideRecoveryBanner();
        recoverySettledScope = '';
        activeScopeKey = nextScope;
        lastKnownMessageCount = nextMsgCount;
        recentUuidReturnToHome = (
          !rolledBackDraftText
          && UUID_RE.test(prevScope)
          && nextScope.startsWith('draft:new:')
          && ed
          && !isProgrammaticSubmitNow()
        )
          ? { scopeKey: nextScope, editorEl: ed, fromUuid: prevScope, at: nowFn() }
          : null;
        syncProjectSelectorObserver(ed);

        if (isSameEditorProjectRetarget && ed) {
          attachActiveDraftObserver(activeScopeKey, ed);
        } else if (rolledBackDraftText && ed) {
          lastSaveAt = null;
          unmarkSubmittedFingerprint(rolledBackDraftText);
          attachActiveDraftObserver(activeScopeKey, ed);
          scheduleDraftSave(activeScopeKey, rolledBackDraftText, hasBoundAttachmentsForScope(activeScopeKey, ed));
        } else if (wasScopePending && ed && readEditorText(ed).trim() !== '' && !isProgrammaticResidue(readEditorText(ed))) {
          const settledText = readEditorText(ed);
          lastSaveAt = null;
          unmarkSubmittedFingerprint(settledText);
          attachActiveDraftObserver(activeScopeKey, ed);
          scheduleDraftSave(activeScopeKey, settledText, hasBoundAttachmentsForScope(activeScopeKey, ed));
        } else if (enabled && !clearAllInFlight && opts.checkRecovery !== false && ed) {
          void checkRecoveryForScope(activeScopeKey, ed);
        }
        return activeScopeKey;
      }

      if (pendingSend) {
        checkPendingSendCleared();
      }
      if (inFlightNewChatSend) {
        checkInFlightNewChatSend(ed);
      }
      if (firstTurnReconciles.size) {
        checkFirstTurnReconciles();
      }
      syncProjectSelectorObserver(ed);
      if (wasScopePending && ed && readEditorText(ed).trim() !== '' && !isProgrammaticResidue(readEditorText(ed))) {
        const settledText = readEditorText(ed);
        lastSaveAt = null;
        unmarkSubmittedFingerprint(settledText);
        attachActiveDraftObserver(activeScopeKey, ed);
        scheduleDraftSave(activeScopeKey, settledText, hasBoundAttachmentsForScope(activeScopeKey, ed));
      } else if (
        recentUuidReturnToHome
        && recentUuidReturnToHome.scopeKey === activeScopeKey
        && recentUuidReturnToHome.editorEl === ed
      ) {
        if ((nowFn() - recentUuidReturnToHome.at) > 4000) {
          recentUuidReturnToHome = null;
        } else if (ed && !isRestoring && !pendingSend && !isProgrammaticSubmitNow()) {
          const lateRestoredText = readEditorText(ed);
          if (lateRestoredText.trim() !== '' && !isProgrammaticResidue(lateRestoredText)) {
            const fromUuid = recentUuidReturnToHome.fromUuid;
            recentUuidReturnToHome = null;
            if (fromUuid) removeFirstTurnReconcile(fromUuid);
            lastSaveAt = null;
            unmarkSubmittedFingerprint(lateRestoredText);
            hideRecoveryBanner();
            attachActiveDraftObserver(activeScopeKey, ed);
            scheduleDraftSave(activeScopeKey, lateRestoredText, hasBoundAttachmentsForScope(activeScopeKey, ed));
          }
        }
      }

      if (
        nextMsgCount !== null
        && lastKnownMessageCount !== null
        && nextMsgCount > lastKnownMessageCount
      ) {
        lastKnownMessageCount = nextMsgCount;
        const hasUnrestoredRecoveryPill = Boolean(
          bannerHost
          && bannerHost.isConnected !== false
          && bannerScopeKey === activeScopeKey
          && !pendingSend
        );
        if (!isInProgrammaticSubmitGraceWindow() && !hasUnrestoredRecoveryPill) {
          if (ed && readEditorText(ed).trim() === '' && !hasNativeFiles(ed) && (pendingSend || pendingDraftPayload?.scopeKey === activeScopeKey
              || remoteKnownScopes.has(activeScopeKey) || getOwnCacheEntry(readLocalCache(), activeScopeKey))) {
            deleteDraftForScope(activeScopeKey, { forceRemote: true });
          }
        }
      } else if (nextMsgCount !== null) {
        lastKnownMessageCount = nextMsgCount;
      }

      if (enabled && !clearAllInFlight && !isProgrammaticSubmitNow() && opts.checkRecovery !== false && recoverySettledScope !== activeScopeKey && ed) {
        void checkRecoveryForScope(activeScopeKey, ed);
      }
      return activeScopeKey;
    }

    let listening = false;
    let listeningForFiles = false;
    let listeningExternalDraftsEvent = false;

    function getLiveScopeKey(editorEl = undefined) {
      if (disposed || !started) return '';
      const ed = editorEl !== undefined
        ? editorEl
        : findMainComposerEditor(doc, { window: win });
      const st = resolveScopeState(ed);
      if (st.pending) return '';
      return st.scopeKey || '';
    }

    function onExternalDraftsWillReclaim(ev) {
      if (disposed || !started) return;
      const detail = ev && typeof ev === 'object' ? (ev.detail || ev) : null;
      if (!detail || typeof detail !== 'object' || detail.source === 'composer-drafts') return;
      const waiters = Array.isArray(detail.waiters) ? detail.waiters : null;

      if (detail.clearedAll === true || detail.mode === 'all') {
        externalWriteEpoch += 1;
        cancelDebounceTimer();
        pendingDraftPayload = null;
        resetFileCapture();
        if (waiters) {
          for (const p of writes.values()) {
            if (p && typeof p.then === 'function') waiters.push(p.catch(() => {}));
          }
        }
        return;
      }

      const rawKeys = Array.isArray(detail.scopeKeys) ? detail.scopeKeys : [];
      if (rawKeys.length === 0) return;
      const targetLower = new Set(
        rawKeys.map((k) => normalizeStrictScopeKey(String(k || ''))).filter(Boolean).map((k) => k.toLowerCase())
      );
      if (targetLower.size === 0) return;

      for (const lower of targetLower) {
        bumpScopeWriteEpoch(lower);
      }
      clearPendingChipWaits(targetLower);
      if (pendingDraftPayload && targetLower.has(String(pendingDraftPayload.scopeKey || '').toLowerCase())) {
        pendingDraftPayload = null;
        cancelDebounceTimer();
      }
      for (const existingKey of Array.from(fileWrites.keys())) {
        if (targetLower.has(existingKey.toLowerCase())) {
          invalidateFileWrites(existingKey);
        }
      }
      if (waiters) {
        for (const [wKey, p] of writes.entries()) {
          if (targetLower.has(String(wKey || '').toLowerCase()) && p && typeof p.then === 'function') {
            waiters.push(p.catch(() => {}));
          }
        }
      }
    }

    function onExternalDraftsChanged(ev) {
      if (disposed || !started) return;
      const detail = ev && typeof ev === 'object' ? (ev.detail || ev) : null;
      if (!detail || typeof detail !== 'object' || detail.source === 'composer-drafts') return;
      if (detail.restored === true) {
        const restoredKeys = Array.isArray(detail.scopeKeys)
          ? detail.scopeKeys.map((k) => normalizeStrictScopeKey(String(k || ''))).filter(Boolean)
          : [];
        const restoredLower = new Set(restoredKeys.map((k) => k.toLowerCase()));
        for (const sig of Array.from(dismissedSignatures)) {
          const sep = sig.indexOf('|');
          const sigKey = sep > 0 ? sig.slice(0, sep) : sig;
          if (restoredLower.size === 0 || restoredLower.has(sigKey.toLowerCase())) {
            dismissedSignatures.delete(sig);
          }
        }
        if (enabled && !scopePending) {
          // Strictly use live scope (NEVER fall back to stale 900ms-polled activeScopeKey when pending/empty)
          // to prevent session A's recovery banner from bleeding onto session B's editor mid-switch.
          const liveScope = getLiveScopeKey();
          if (liveScope && (restoredLower.size === 0 || restoredLower.has(liveScope.toLowerCase()))) {
            recoverySettledScope = '';
            const targetEditor = activeEditor && activeEditor.isConnected !== false && resolveCurrentScopeKey(activeEditor) === liveScope
              ? activeEditor
              : findMainComposerEditor(doc, { window: win, targetScope: liveScope });
            if (targetEditor) {
              void checkRecoveryForScope(liveScope, targetEditor);
            }
          }
        }
        return;
      }

      if (detail.clearedAll === true || detail.mode === 'all') {
        externalWriteEpoch += 1;
        clearAllLocal({ settleCurrentScope: true });
        return;
      }

      const rawKeys = Array.isArray(detail.scopeKeys) ? detail.scopeKeys : [];
      if (rawKeys.length === 0) return;
      const targetLower = new Set(
        rawKeys.map((k) => normalizeStrictScopeKey(String(k || ''))).filter(Boolean).map((k) => k.toLowerCase())
      );
      if (targetLower.size === 0) return;

      for (const lower of targetLower) {
        bumpScopeWriteEpoch(lower);
      }
      clearPendingChipWaits(targetLower);

      const cache = readLocalCache();
      const matchedKeys = new Set(rawKeys.map((k) => normalizeStrictScopeKey(String(k || ''))).filter(Boolean));
      for (const k of Object.keys(cache)) {
        if (targetLower.has(k.toLowerCase())) matchedKeys.add(k);
      }
      if (activeScopeKey && targetLower.has(activeScopeKey.toLowerCase())) {
        matchedKeys.add(activeScopeKey);
      }
      if (bannerScopeKey && targetLower.has(bannerScopeKey.toLowerCase())) {
        matchedKeys.add(bannerScopeKey);
      }
      for (const key of matchedKeys) {
        deleteDraftForScope(key, { syncRemote: false });
        for (const sig of Array.from(dismissedSignatures)) {
          if (sig.toLowerCase().startsWith(key.toLowerCase() + '|')) {
            dismissedSignatures.delete(sig);
          }
        }
      }
      if (activeScopeKey && targetLower.has(activeScopeKey.toLowerCase())) {
        recoverySettledScope = activeScopeKey;
      }
    }

    function onCrossWindowStorage(ev) {
      if (disposed || !started || !enabled || !ev) return;
      if (ev.key !== null && ev.key !== LOCAL_CACHE_KEY) return;
      if (ev.key === null || !ev.newValue) {
        externalWriteEpoch += 1;
        cancelDebounceTimer();
        pendingDraftPayload = null;
        resetFileCapture();
        memory = createSafeCacheMap();
        lastSaveAt = null;
        remoteKnownScopes.clear();
        restoredScopes.clear();
        dismissedSignatures.clear();
        if (activeDraftObservedScope) detachActiveDraftObserver();
        if (bannerScopeKey) hideRecoveryBanner();
        return;
      }
      let prevObj = null;
      let nextObj = null;
      try { prevObj = ev.oldValue ? JSON.parse(ev.oldValue) : null; } catch { prevObj = null; }
      try { nextObj = JSON.parse(ev.newValue); } catch { nextObj = null; }
      if (!prevObj || typeof prevObj !== 'object' || Array.isArray(prevObj)) return;
      const nextLower = new Set(
        nextObj && typeof nextObj === 'object' && !Array.isArray(nextObj)
          ? Object.keys(nextObj).map((k) => k.toLowerCase())
          : []
      );
      const removedLower = new Set();
      for (const k of Object.keys(prevObj)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (!nextLower.has(k.toLowerCase())) removedLower.add(k.toLowerCase());
      }
      if (removedLower.size === 0) return;
      for (const lower of removedLower) {
        bumpScopeWriteEpoch(lower);
      }
      clearPendingChipWaits(removedLower);
      if (pendingDraftPayload && removedLower.has(String(pendingDraftPayload.scopeKey || '').toLowerCase())) {
        pendingDraftPayload = null;
        cancelDebounceTimer();
      }
      for (const existingKey of Array.from(fileWrites.keys())) {
        if (removedLower.has(existingKey.toLowerCase())) invalidateFileWrites(existingKey);
      }
      for (const existingKey of Array.from(knownScopeFiles.keys())) {
        if (removedLower.has(existingKey.toLowerCase())) knownScopeFiles.delete(existingKey);
      }
      for (const existingKey of Array.from(remoteKnownScopes)) {
        if (removedLower.has(existingKey.toLowerCase())) remoteKnownScopes.delete(existingKey);
      }
      for (const existingKey of Array.from(restoredScopes)) {
        if (removedLower.has(existingKey.toLowerCase())) restoredScopes.delete(existingKey);
      }
      for (const existingKey of Object.keys(memory)) {
        if (removedLower.has(existingKey.toLowerCase())) delete memory[existingKey];
      }
      if (activeDraftObservedScope && removedLower.has(activeDraftObservedScope.toLowerCase())) {
        detachActiveDraftObserver();
      }
      if (bannerScopeKey && removedLower.has(bannerScopeKey.toLowerCase())) {
        hideRecoveryBanner();
      }
    }

    function syncExternalDraftsEventListener(shouldListen) {
      if (shouldListen === listeningExternalDraftsEvent) return;
      listeningExternalDraftsEvent = shouldListen;
      const method = shouldListen ? 'addEventListener' : 'removeEventListener';
      try { win?.[method]?.(DRAFTS_WILL_RECLAIM_EVENT, onExternalDraftsWillReclaim); } catch { }
      try { win?.[method]?.(DRAFTS_CHANGED_EVENT, onExternalDraftsChanged); } catch { }
      try { win?.[method]?.('storage', onCrossWindowStorage); } catch { }
    }
    function syncListeners() {
      const active = started && enabled && !disposed;
      syncExternalDraftsEventListener(active);
      const captureFiles = active && policy.includeAttachments;
      if (captureFiles !== listeningForFiles) {
        listeningForFiles = captureFiles;
        const method = captureFiles ? 'addEventListener' : 'removeEventListener';
        for (const type of ['paste', 'drop', 'change']) {
          doc?.[method]?.(type, onComposerFiles, true);
        }
      }
      if (active === listening) return;
      listening = active;
      const method = active ? 'addEventListener' : 'removeEventListener';
      for (const [type, handler] of [
        ['pointerdown', onPointerDown], ['compositionstart', onCompositionStart],
        ['compositionend', onCompositionEnd], ['paste', onBeforeEdit], ['cut', onBeforeEdit], ['beforeinput', onBeforeEdit],
        ['input', onInput], ['focusin', onFocusIn], ['keydown', onKeyDown], ['submit', onSubmit], ['click', onClick]
      ]) doc?.[method]?.(type, handler, true);
      doc?.[method]?.('visibilitychange', onVisibilityChange);
      win?.[method]?.('pagehide', onPageHide);
      win?.[method]?.('resize', onWindowResize);
      win?.[method]?.('focus', onWindowFocus);
      win?.[method]?.('blur', onWindowBlur);
      win?.[method]?.('ag-host-theme-palette-change', onHostThemePaletteChange);
      win?.[method]?.('ag-host-theme-config-updated', onHostThemePaletteChange);
      if (routePollTimer) {
        clearInterval(routePollTimer);
        routePollTimer = null;
      }
      if (active && options.enableScopePoll !== false) {
        routePollTimer = setInterval(() => {
          if (isBackgroundPollSuspended(doc, win)) return;
          syncScope();
        }, 900);
        routePollTimer.unref?.();
      }
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      syncListeners();
      if (!enabled) return;
      recoverySettledScope = '';
      refreshCachedConvViews(true);
      activeEditor = findMainComposerEditor(doc, { window: win });
      const initScope = resolveScopeState(activeEditor);
      if (initScope.pending) {
        scopePending = true;
        scopePendingSince = nowFn();
        activeScopeKey = '';
        lastKnownMessageCount = null;
        syncProjectSelectorObserver(activeEditor);
        scheduleScopeAlignmentCheck();
        return;
      }
      scopePending = false;
      scopePendingSince = 0;
      activeScopeKey = initScope.scopeKey;
      lastKnownMessageCount = readCurrentMessageCount(activeScopeKey);
      syncProjectSelectorObserver(activeEditor);
      if (activeEditor) void checkRecoveryForScope(activeScopeKey, activeEditor);
    }

    function setConfig(patch = {}) {
      if (patch.policy) {
        const next = normalizeDraftPolicy(patch.policy);
        if (policy.includeAttachments !== next.includeAttachments) {
          resetFileCapture();
          hideRecoveryBanner();
          recoverySettledScope = '';
        }
        if (policy.autoSaveSeconds !== next.autoSaveSeconds && pendingDraftPayload && patch.enabled !== false) flushPendingDraft();
        policy = next;
      }
      if (typeof patch.enabled === 'boolean' && patch.enabled !== enabled) {
        enabled = patch.enabled;
        if (!enabled) {
          activeEditor = null;
          scopePending = false;
          scopePendingSince = 0;
          clearScopeAlignmentTimers();
          detachProjectSelectorObserver();
          detachActiveDraftObserver();
          cancelInFlightNewChatSend();
          clearAllFirstTurnReconciles();
          recentlySubmittedFingerprints.clear();
          recentUuidReturnToHome = null;
          restoredScopes.clear();
          voiceGuard = null;
          consentEpoch += 1;
          resetFileCapture();
          memory = createSafeCacheMap();
          lastSaveAt = null;
          remoteKnownScopes.clear();
          cancelEditorSample();
          isComposing = false;
          remoteFetchSeq += 1;
          cancelPendingSendTimer();
          pendingSend = null;
          cancelDebounceTimer();
          pendingDraftPayload = null;
          recoverySettledScope = '';
          hideRecoveryBanner();
        } else if (started && !disposed) {
          recoverySettledScope = '';
          refreshCachedConvViews(true);
          activeEditor = findMainComposerEditor(doc, { window: win });
          const initScope = resolveScopeState(activeEditor);
          if (initScope.pending) {
            scopePending = true;
            scopePendingSince = nowFn();
            activeScopeKey = '';
            lastKnownMessageCount = null;
            syncProjectSelectorObserver(activeEditor);
            scheduleScopeAlignmentCheck();
          } else {
            scopePending = false;
            scopePendingSince = 0;
            activeScopeKey = initScope.scopeKey;
            lastKnownMessageCount = readCurrentMessageCount(activeScopeKey);
            syncProjectSelectorObserver(activeEditor);
            if (activeEditor) void checkRecoveryForScope(activeScopeKey, activeEditor);
          }
        }
      }
      syncListeners();
    }

    function setLang(nextLang) {
      if (typeof nextLang !== 'string' || !nextLang || nextLang === currentLang) return;
      currentLang = nextLang;
      if (bannerHost && bannerScopeKey) {
        const cache = readLocalCache();
        const d = getOwnCacheEntry(cache, bannerScopeKey);
        const ed = activeBannerEditor;
        if (d && ed) {
          bannerUpdatedAt = 0;
          renderRecoveryBanner(bannerScopeKey, d, ed);
        }
      }
    }

    function setTheme(nextTheme) {
      if ((nextTheme === 'light' || nextTheme === 'dark') && nextTheme !== currentTheme) {
        currentTheme = nextTheme;
        syncBannerHostTheme();
      }
    }

    function clearAllLocal(opts = {}) {
      resetFileCapture();
      cancelEditorSample();
      scopePendingSince = 0;
      clearScopeAlignmentTimers();
      cancelInFlightNewChatSend();
      clearAllFirstTurnReconciles();
      recentlySubmittedFingerprints.clear();
      recentUuidReturnToHome = null;
      remoteFetchSeq += 1;
      cancelDebounceTimer();
      cancelPendingSendTimer();
      pendingSend = null;
      pendingDraftPayload = null;
      recoverySettledScope = opts?.settleCurrentScope ? activeScopeKey : '';
      dismissedSignatures.clear();
      restoredScopes.clear();
      remoteKnownScopes.clear();
      detachActiveDraftObserver();
      hideRecoveryBanner();
      try {
        memory = createSafeCacheMap();
        lastSaveAt = null;
        storage?.removeItem?.(LOCAL_CACHE_KEY);
        if (!storage) win?.localStorage?.removeItem?.(LOCAL_CACHE_KEY);
        return true;
      } catch { return false; }
    }

    function clearAllDrafts() {
      if (clearAllInFlight) return clearAllInFlight;
      const localOk = clearAllLocal({ settleCurrentScope: true });
      const previous = Array.from(writes.values());
      writes.clear();
      clearAllInFlight = Promise.all(previous).then(async () => {
        let remote;
        try {
          remote = typeof options.clearDraftsRemote === 'function'
            ? await options.clearDraftsRemote() : { ok: true, count: 0 };
        } catch { remote = { ok: false }; }
        const ok = localOk && remote?.ok === true;
        if (ok && win && typeof win.dispatchEvent === 'function') {
          try {
            const detail = { source: 'composer-drafts', mode: 'all', clearedAll: true, restored: false, scopeKeys: [] };
            if (typeof win.CustomEvent === 'function') win.dispatchEvent(new win.CustomEvent(DRAFTS_CHANGED_EVENT, { detail }));
            else if (typeof CustomEvent === 'function') win.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT, { detail }));
            else win.dispatchEvent({ type: DRAFTS_CHANGED_EVENT, detail });
          } catch { }
        }
        if (!disposed) {
          const copy = getDraftsCopy(getLangNow());
          emitToast(ok ? copy.clearedAllToast : copy.clearFailedToast, ok ? 'ok' : 'err');
        }
        return ok ? remote : { ok: false, error: 'clear_failed' };
      }).finally(() => {
        clearAllInFlight = null;
        remoteFetchSeq += 1;
        recoverySettledScope = '';
      });
      return clearAllInFlight;
    }

    function dispose() {
      if (disposed && !started) return;
      if (started && enabled) {
        flushPendingDraft();
      }
      disposed = true;
      scopePending = false;
      scopePendingSince = 0;
      cancelEditorSample();
      clearScopeAlignmentTimers();
      detachProjectSelectorObserver();
      detachActiveDraftObserver();
      cancelInFlightNewChatSend();
      clearAllFirstTurnReconciles();
      recentlySubmittedFingerprints.clear();
      recentUuidReturnToHome = null;
      restoredScopes.clear();
      remoteFetchSeq += 1;
      activeEditor = null;
      started = false;
      isComposing = false;
      pendingSend = null;
      recoverySettledScope = '';
      cancelDebounceTimer();
      cancelPendingSendTimer();
      syncExternalDraftsEventListener(false);
      syncListeners();
      resetFileCapture();
      voiceGuard = null;
      cachedConvViews.clear();
      cachedConvViewsScanAt = 0;
      hideRecoveryBanner();
    }

    function reconcileFromHostScan(targetUuid = '') {
      if (!started || disposed || !enabled) return false;
      let hit = false;
      if (inFlightNewChatSend && checkInFlightNewChatSend()) hit = true;
      if (firstTurnReconciles.size && checkFirstTurnReconciles(targetUuid)) hit = true;
      return hit;
    }

    function getStatus() {
      return {
        started,
        disposed,
        enabled,
        activeScopeKey,
        scopePending,
        inFlightNewChatSendActive: Boolean(inFlightNewChatSend),
        activeReconcileCount: firstTurnReconciles.size,
        isComposing,
        hasPendingDebounce: Boolean(pendingTimer || pendingDraftPayload),
        bannerVisible: Boolean(bannerHost && bannerHost.isConnected !== false),
        cachedCount: enabled ? Object.keys(readLocalCache()).length : 0
      };
    }

    return {
      start,
      dispose,
      getStatus,
      getLiveScopeKey,
      setConfig,
      setLang,
      setTheme,
      syncTheme: syncBannerHostTheme,
      syncScope,
      reconcileFromHostScan,
      noteProgrammaticSubmit,
      flushPendingDraft,
      checkRecovery: () => {
        const targetScope = activeScopeKey || resolveCurrentScopeKey();
        const targetEditor = activeEditor && activeEditor.isConnected !== false && resolveCurrentScopeKey(activeEditor) === targetScope
          ? activeEditor
          : findMainComposerEditor(doc, { window: win, targetScope });
        return checkRecoveryForScope(targetScope, targetEditor);
      },
      deleteDraftForScope,
      clearAllLocal,
      clearAllDrafts,
      getBannerHost: () => bannerHost
    };
  }

  const exported = {
    COMPOSER_DRAFTS_I18N,
    LOCAL_CACHE_KEY,
    DEFAULT_DEBOUNCE_MS,
    DEFAULT_DRAFT_POLICY,
    HOST_NATIVE_MAX_FILE_BYTES,
    normalizeDraftPolicy,
    MAX_DRAFT_BYTES,
    MAX_DRAFT_ENTRIES,
    DRAFT_TTL_MS,
    getDraftsCopy,
    utf8ByteLength,
    clampDraftTextUtf8,
    isForbiddenScopeKey,
    normalizeStrictScopeKey,
    normalizeScopeKey,
    unwrapSearchParamString,
    isBackgroundPollSuspended,
    parseSplitPaneRoute,
    getLiveRouterLocation,
    getLiveRouterSearchString,
    resolveHomeProjectScope,
    normalizePromptForMatch,
    hashPromptFingerprint,
    matchesFirstUserMessage,
    sanitizeLocalCache,
    readEditorText,
    isManagedComposerEditor,
    findMainComposerEditor,
    restoreDraftIntoEditor,
    createComposerDraftsController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGComposerDrafts = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
