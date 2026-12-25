  let nextPromptEnabled = (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem('ag_next_prompt_enabled') === 'true';
      }
    } catch { }
    return false;
  })();

  const NEXT_PROMPT_STYLE_ID = 'ag-next-prompt-style';
  const NEXT_PROMPT_LRU_MAX = 32;
  const NEXT_PROMPT_LRU_TTL_MS = 3 * 60 * 1000;
  const nextPromptLruCache = new Map();
  const nextPromptInFlightBySig = new Map();

  function hashNextPromptContextString(str) {
    const s = String(str || '');
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (ch + ((i & 0xff) << 1));
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  function resolveRendererActiveAccountKey(explicitAccount = '') {
    const pick = (val) => {
      if (typeof val !== 'string') return '';
      return val.trim().toLowerCase();
    };
    const direct = pick(explicitAccount);
    if (direct) return direct;
    try {
      if (typeof accountsUiState !== 'undefined' && accountsUiState?.overview) {
        const fromOverview = pick(accountsUiState.overview.activeAccountScopeKey)
          || pick(accountsUiState.overview.activeAccountEmail);
        if (fromOverview) return fromOverview;
      }
    } catch { }
    try {
      if (typeof quotaState !== 'undefined' && quotaState) {
        const fromQuota = pick(quotaState.accountScopeKey)
          || pick(quotaState.snapshot?.accountScopeKey)
          || pick(quotaState.snapshot?.accountEmail)
          || pick(quotaState.snapshot?.email);
        if (fromQuota) return fromQuota;
      }
    } catch { }
    try {
      if (typeof state !== 'undefined' && state) {
        const fromState = pick(state.accountScopeKey)
          || pick(state.activeAccountScopeKey)
          || pick(state.activeAccountEmail)
          || pick(state.currentAccountEmail);
        if (fromState) return fromState;
      }
    } catch { }
    try {
      if (typeof ANTIGRAVITY_TOKEN_DATA !== 'undefined' && ANTIGRAVITY_TOKEN_DATA) {
        const fromTokenData = pick(ANTIGRAVITY_TOKEN_DATA.rawPayload?.accountScopeKey)
          || pick(ANTIGRAVITY_TOKEN_DATA.rawPayload?.currentAccountEmail)
          || pick(ANTIGRAVITY_TOKEN_DATA.planStatus?.email);
        if (fromTokenData) return fromTokenData;
      }
    } catch { }
    try {
      if (typeof lastComputedQuotaView !== 'undefined' && lastComputedQuotaView) {
        const fromView = pick(lastComputedQuotaView.accountScopeKey)
          || pick(lastComputedQuotaView.accountEmail)
          || pick(lastComputedQuotaView.email);
        if (fromView) return fromView;
      }
    } catch { }
    return 'anonymous';
  }

  function buildRendererNextPromptSignature({ turns, model, lang, taskMarkdown, accountKey, accountScopeKey, accountEmail }) {
    const recent = Array.isArray(turns)
      ? turns.slice(-6).map(tr => `${tr?.role || ''}:${tr?.sourceType || ''}:${String(tr?.text || '').slice(-420)}`).join('\n')
      : '';
    const taskPart = typeof taskMarkdown === 'string' ? taskMarkdown.slice(-400) : '';
    const contextHash = hashNextPromptContextString(`${recent}\n#task#\n${taskPart}`);
    const modelDim = String(model || 'default').trim().toLowerCase();
    const langDim = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN')).trim().toLowerCase();
    const resolvedAccount = resolveRendererActiveAccountKey(accountKey || accountScopeKey || accountEmail || '');
    const accountDim = hashNextPromptContextString(resolvedAccount);
    return `${accountDim}|${contextHash}|${modelDim}|${langDim}`;
  }

  function readRendererNextPromptLru(sig, nowMs = Date.now()) {
    if (!sig) return null;
    const hit = nextPromptLruCache.get(sig);
    if (!hit) return null;
    if (hit.expiresAt <= nowMs) {
      nextPromptLruCache.delete(sig);
      return null;
    }
    nextPromptLruCache.delete(sig);
    nextPromptLruCache.set(sig, hit);
    return hit.entry;
  }

  function writeRendererNextPromptLru(sig, entry, nowMs = Date.now()) {
    if (!sig || !entry || !entry.suggestion) return;
    if (nextPromptLruCache.has(sig)) nextPromptLruCache.delete(sig);
    nextPromptLruCache.set(sig, {
      entry: { ...entry },
      expiresAt: nowMs + NEXT_PROMPT_LRU_TTL_MS
    });
    while (nextPromptLruCache.size > NEXT_PROMPT_LRU_MAX) {
      const oldest = nextPromptLruCache.keys().next().value;
      if (oldest === undefined) break;
      nextPromptLruCache.delete(oldest);
    }
  }

  function isNextPromptReducedMotion() {
    try {
      return Boolean(typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      return false;
    }
  }

  let nextPromptVoice;
  function getNextPromptVoice() {
    return nextPromptVoice ??= globalThis.AGTypingPredictor?.createVoiceGuard?.();
  }
  const NEXT_PROMPT_MINIMIZED_COORD_THRESHOLD = -30000;
  let nextPromptObserver = null;
  let nextPromptResizeObserver = null;
  let nextPromptResizeRafId = null;
  let nextPromptResizeTimerIsTimeout = false;
  const cachedNextPromptConvViews = new Set();
  let cachedNextPromptConvViewsScanAt = 0;
  const NEXT_PROMPT_CONV_ANCESTOR_MAX_DEPTH = 32;
  const NEXT_PROMPT_TURN_KEY_MAX = 256;
  let unbindNextPromptListeners = null;

  function isNextPromptWindowHiddenOrMinimized() {
    try {
      if (typeof document !== 'undefined' && document && (document.hidden === true || document.visibilityState === 'hidden')) {
        return true;
      }
      const winObj = typeof window !== 'undefined'
        ? window
        : (typeof document !== 'undefined' ? document?.defaultView : null);
      if (winObj) {
        const sx = Number(winObj.screenX);
        const sy = Number(winObj.screenY);
        if ((Number.isFinite(sx) && sx <= NEXT_PROMPT_MINIMIZED_COORD_THRESHOLD) || (Number.isFinite(sy) && sy <= NEXT_PROMPT_MINIMIZED_COORD_THRESHOLD)) {
          return true;
        }
        const sl = Number(winObj.screenLeft);
        const st = Number(winObj.screenTop);
        if ((Number.isFinite(sl) && sl <= NEXT_PROMPT_MINIMIZED_COORD_THRESHOLD) || (Number.isFinite(st) && st <= NEXT_PROMPT_MINIMIZED_COORD_THRESHOLD)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function addBoundedSetEntry(set, key, maxSize = NEXT_PROMPT_TURN_KEY_MAX) {
    if (!set || key === undefined || key === null || key === '') return;
    if (set.has(key)) set.delete(key);
    set.add(key);
    while (set.size > maxSize) {
      const oldest = set.keys().next().value;
      if (oldest === undefined) break;
      set.delete(oldest);
    }
  }

  let nextPromptState = {
    seq: 0,
    inFlight: false,
    suggestion: '',
    routeId: null,
    turnKey: null,
    activeAccountKey: '',
    model: null,
    composerEl: null,
    editorEl: null,
    ghostEl: null,
    ghostTextEl: null,
    anchorHostEl: null,
    enterRafId: null,
    resizeObserver: null,
    resizeRafId: null,
    pendingWakePrediction: null,
    pendingWakeByRoute: new Map(),
    isComposing: false,
    attemptedTurnKeys: new Set(),
    _retriedTurnKeys: new Set(),
    lastDiagnostics: null,
    accepting: null,
    tabHintEl: null,
    diagLog: [],
    metrics: {
      shownCount: 0,
      acceptedCount: 0,
      sentCount: 0,
      cacheHits: 0,
      singleFlightHits: 0,
      lastAcceptedText: ''
    }
  };

  function recordNextPromptDiag(entry) {
    try {
      const row = {
        at: new Date().toISOString(),
        source: entry.source || 'unknown',
        route: String(entry.routeId || '').slice(0, 8),
        stage: entry.stage || '',
        reason: entry.reason ? String(entry.reason).replace(/[\w.+-]+@[\w.-]+/g, '***').slice(0, 140) : '',
        model: entry.model || '',
        latencyMs: Number.isFinite(entry.latencyMs) ? entry.latencyMs : null,
        shown: Boolean(entry.shown),
        suggestionChars: Number(entry.suggestionChars) || 0
      };
      nextPromptState.diagLog.push(row);
      if (nextPromptState.diagLog.length > 30) nextPromptState.diagLog.splice(0, nextPromptState.diagLog.length - 30);
    } catch { }
  }

  function resolveNextPromptModelAlias() {
    try {
      const pools = Array.isArray(lastComputedQuotaView?.pools) ? lastComputedQuotaView.pools : [];
      const models = [];
      for (const p of pools) {
        if (!p || p.noPermission) continue;
        for (const m of (p.models || [])) {
          if (!m || m.noPermission || m.isExhausted) continue;
          if (Number.isFinite(Number(m.remainingFraction)) && Number(m.remainingFraction) <= 0) continue;
          models.push(m);
        }
      }
      const pickAlias = (m) => {
        const aliases = Array.isArray(m.aliases) ? m.aliases : [];
        const efforts = Array.isArray(m.efforts) ? m.efforts : [];
        const lowIdx = efforts.findIndex(e => /^low$/i.test(String(e)));
        const alias = lowIdx >= 0 ? aliases[lowIdx] : aliases[aliases.length - 1];
        return typeof alias === 'string' && /^MODEL_/.test(alias) ? alias : null;
      };
      const isGoogle = (m) => /google/i.test(String(m.vendor || '')) || /gemini/i.test(String(m.productLabel || ''));
      const flash = models.find(m => isGoogle(m) && /flash/i.test(String(m.productLabel || '')) && pickAlias(m));
      if (flash) return pickAlias(flash);
      const gem = models.find(m => isGoogle(m) && pickAlias(m));
      if (gem) return pickAlias(gem);
    } catch { }
    try {
      const calls = Array.isArray(state.sessionCalls) ? state.sessionCalls : [];
      for (let i = calls.length - 1; i >= 0; i--) {
        const id = String(calls[i]?.requestedModel || calls[i]?.requestedModelId || '');
        if (/^MODEL_/.test(id)) return id;
      }
    } catch { }
    return undefined;
  }

  function ensureNextPromptStyles() {
    try {
      if (typeof document === 'undefined' || !document.head) return;
      if (document.getElementById(NEXT_PROMPT_STYLE_ID)) return;
      const st = document.createElement('style');
      st.id = NEXT_PROMPT_STYLE_ID;
      const alignMod = typeof window !== 'undefined' ? window.AGNextPromptAlignment : null;
      const baseCss = (alignMod && typeof alignMod.ALIGNED_GHOST_CSS === 'string' && alignMod.ALIGNED_GHOST_CSS.trim())
        ? alignMod.ALIGNED_GHOST_CSS
        : `
        .ag-np-inline-host.ag-np-inline-host-relative {
          position: relative;
        }
        .ag-np-inline-host.ag-np-has-suggestion [class*="placeholder" i]:not(.ag-np-ghost):not(.ag-np-ghost-text),
        .ag-np-inline-host.ag-np-has-suggestion [data-placeholder]:not(.ag-np-ghost)::before,
        .ag-np-inline-host.ag-np-has-suggestion [data-lexical-editor="true"]::before {
          opacity: 0 !important;
          color: transparent !important;
        }
        .ag-np-ghost.ag-np-inline-ghost {
          position: absolute;
          top: 0;
          left: 0;
          z-index: 4;
          display: block;
          margin: 0;
          padding: 0;
          border: none;
          background: transparent;
          color: var(--ag-np-ghost-color, #9A9A9A);
          pointer-events: none;
          user-select: none;
          overflow: hidden;
          white-space: pre-wrap;
          word-break: break-word;
          box-sizing: border-box;
        }
        [data-theme="light"] .ag-np-ghost.ag-np-inline-ghost,
        .light .ag-np-ghost.ag-np-inline-ghost {
          --ag-np-ghost-color: #767676;
        }
        .ag-np-ghost[hidden] {
          display: none !important;
        }
        .ag-np-ghost-text {
          display: inline;
          font: inherit;
          line-height: inherit;
          letter-spacing: inherit;
          color: inherit;
        }
        /* 建议左侧的「Tab 填入」提示：按 Tab 后隐藏并播放组字 */
        .ag-np-tab-hint {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          margin-right: 7px;
          padding: 0 5px;
          border-radius: 5px;
          border: 1px solid rgba(154, 154, 154, 0.28);
          border: 1px solid color-mix(in srgb, currentColor 32%, transparent);
          background: rgba(154, 154, 154, 0.08);
          background: color-mix(in srgb, currentColor 8%, transparent);
          font-size: 0.76em;
          line-height: 1.45;
          vertical-align: 1px;
          opacity: 0.92;
          white-space: nowrap;
        }
        .ag-np-tab-hint[hidden] {
          display: none !important;
        }
        .ag-np-tab-hint kbd {
          font: inherit;
          font-weight: 450;
        }
      `;
      const gpuMotionCss = `
        .ag-np-ghost.ag-np-inline-ghost.ag-np-entering {
          opacity: 0 !important;
          transform: translate3d(0, 3px, 0) !important;
          will-change: transform, opacity;
        }
        .ag-np-ghost.ag-np-inline-ghost.ag-np-visible {
          opacity: 1 !important;
          transform: translate3d(0, 0, 0) !important;
          transition: opacity 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1) !important;
          will-change: transform, opacity;
        }
        .ag-np-ghost.ag-np-inline-ghost.ag-np-dismissed,
        .ag-np-ghost.ag-np-inline-ghost[hidden] {
          opacity: 0 !important;
          transform: none !important;
          transition: none !important;
          will-change: auto !important;
        }
        @media (prefers-reduced-motion: reduce) {
          .ag-np-ghost.ag-np-inline-ghost,
          .ag-np-ghost.ag-np-inline-ghost.ag-np-entering,
          .ag-np-ghost.ag-np-inline-ghost.ag-np-visible {
            transition: none !important;
            animation: none !important;
            transform: none !important;
            will-change: auto !important;
          }
        }
      `;
      st.textContent = `${baseCss}\n${gpuMotionCss}`;
      document.head.appendChild(st);
    } catch { }
  }

  function resolveComposerEditorEl(composer) {
    if (!composer || typeof composer.querySelector !== 'function') return null;
    return composer.querySelector('[data-lexical-editor="true"][contenteditable="true"], textarea, [contenteditable="true"]');
  }

  function readEditorDraftText(editor) {
    if (!editor) return '';
    if (typeof editor.value === 'string') return editor.value;
    return globalThis.AGTypingPredictor?.readEditorText?.(editor) ?? String(editor.textContent || '').replace(/\u200B/g, '');
  }

  const NEXT_PROMPT_TOOL_CARD_TESTID_RE = /(?:ask|question|elicitation|approval|permission|tool-call)/i;
  const NEXT_PROMPT_TOOL_CARD_ACTION_BTN_RE = /^(?:\u8df3\u8fc7|\u7ee7\u7eed|\u63d0\u4ea4|\u53d6\u6d88|Skip|Continue|Submit|Dismiss|Cancel|Next|Back|Previous)(?:\s*[↵↩⏎→←])?$/i;
  const NEXT_PROMPT_MAIN_COMPOSER_CHROME_RE = /\b(?:Orchestrator|Gemini|Claude|GPT|Planning|Fast|Auto)\b/i;

  function hasMainComposerToolbarChrome(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return false;
    try {
      const btns = Array.from(container.querySelectorAll('button') || []);
      let modelHits = 0;
      for (const b of btns) {
        const tid = String(b.getAttribute?.('data-testid') || '').trim().toLowerCase();
        const aria = String(b.getAttribute?.('aria-label') || '').trim();
        if (
          tid === 'send-button'
          || tid.includes('model')
          || tid.includes('mode-selector')
          || /send|\u53d1\u9001|\u767c\u9001/i.test(aria)
        ) {
          return true;
        }
        const txt = String(b.textContent || '').trim();
        if (txt && NEXT_PROMPT_MAIN_COMPOSER_CHROME_RE.test(txt)) {
          modelHits += 1;
          if (modelHits >= 2) return true;
        }
      }
    } catch { }
    return false;
  }

  function isInlineConversationToolCardInput(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      let scan = node;
      let depth = 0;
      while (scan && scan.nodeType === 1 && depth < 14) {
        const tid = String(scan.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (tid === 'conversation-view' || scan === document.body || scan === document.documentElement) break;
        if (
          tid === 'agent-response'
          || tid === 'assistant-message'
          || tid === 'user-message'
          || tid === 'user-input-step'
          || (tid && tid !== 'side-question-tab-conversation' && NEXT_PROMPT_TOOL_CARD_TESTID_RE.test(tid))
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
        if (cur === document.body || cur === document.documentElement) break;
        const curTid = String(cur.getAttribute?.('data-testid') || '').trim().toLowerCase();
        if (curTid === 'conversation-view' || curTid === 'autoscroll-viewport' || curTid === 'side-question-tab-conversation') break;
        if (!hasMainComposerToolbarChrome(cur) && typeof cur.querySelectorAll === 'function') {
          const choiceInputs = cur.querySelectorAll('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]');
          if (choiceInputs && choiceInputs.length >= 2) return true;
          const btns = Array.from(cur.querySelectorAll('button') || []);
          const hasQaActionBtn = btns.some(b => NEXT_PROMPT_TOOL_CARD_ACTION_BTN_RE.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
          if (hasQaActionBtn) {
            if (choiceInputs && choiceInputs.length >= 1) return true;
            if (cur.querySelector?.('[role="radiogroup"], [role="option"], [data-option-index]')) return true;
            const badgeEls = Array.from(cur.querySelectorAll('span, div, button') || []);
            const numberedBadges = new Set();
            for (const el of badgeEls) {
              if (el.children && el.children.length > 0) continue;
              const txt = String(el.textContent || '').trim();
              if (/^[1-9]$/.test(txt)) numberedBadges.add(txt);
            }
            if (numberedBadges.size >= 2) return true;
          }
        }
        cur = cur.parentElement;
        hops += 1;
      }
    } catch { }
    return false;
  }

  function isElementVisiblyShown(el) {
    if (!el || el.nodeType !== 1 || el.isConnected === false) return false;
    if (el.hidden === true || el.getAttribute?.('aria-hidden') === 'true') return false;
    try {
      if (typeof window?.getComputedStyle === 'function') {
        const cs = window.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
      }
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (!r || r.width <= 4 || r.height <= 4) return false;
      }
    } catch { }
    return true;
  }

  function hasVisibleBlockingModalOverlay() {
    try {
      if (typeof document?.querySelectorAll !== 'function') return false;
      const modals = Array.from(document.querySelectorAll(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"], .settings-modal-container, #ag-cm-host-settings-page, #ag-cm-host-composer-glow-page, #ag-direct-api-guard-modal'
      ) || []);
      for (const m of modals) {
        if (isElementVisiblyShown(m)) return true;
      }
    } catch { }
    return false;
  }

  function isHostNativeCompletionOpen(editor) {
    try {
      if (!editor) return false;
      if (typeof document?.querySelectorAll === 'function') {
        const items = Array.from(document.querySelectorAll('[role="option"][id^="typeahead-item-"]') || []);
        for (const item of items) {
          if (item && !item.closest?.('#ag-context-meter') && isElementVisiblyShown(item)) {
            return true;
          }
        }
      }
    } catch { }
    return false;
  }

  function isValidSplitSlotRouteId(raw) {
    const value = String(raw == null ? '' : raw).trim();
    if (!value) return false;
    const lower = value.toLowerCase();
    if (lower === 'default' || lower === '_new' || lower === '.' || lower === '..') return false;
    if (value.includes('+') || value.includes('/') || value.includes('?') || value.includes('#') || value.includes('..')) {
      return false;
    }
    return true;
  }

  function decodeRouteTokenSafe(raw) {
    try { return decodeURIComponent(String(raw == null ? '' : raw)).trim(); } catch { return String(raw == null ? '' : raw).trim(); }
  }

  function readActiveLocationForNextPrompt() {
    try {
      if (typeof window !== 'undefined' && window.location) return window.location;
    } catch { }
    try {
      if (typeof document !== 'undefined' && document.defaultView?.location) return document.defaultView.location;
    } catch { }
    try {
      if (typeof location !== 'undefined' && location) return location;
    } catch { }
    return null;
  }

  function parseSplitPaneRouteInfo() {
    const loc = readActiveLocationForNextPrompt();
    let pathname = '';
    let search = '';
    if (loc) {
      pathname = typeof loc.pathname === 'string' ? loc.pathname : '';
      search = typeof loc.search === 'string' ? loc.search : '';
      if ((!pathname || !search) && typeof loc.href === 'string' && loc.href) {
        const href = loc.href;
        const qIdx = href.indexOf('?');
        const hIdx = href.indexOf('#');
        if (!search && qIdx >= 0) {
          const endIdx = hIdx >= 0 && hIdx > qIdx ? hIdx : href.length;
          search = href.slice(qIdx, endIdx);
        }
        if (!pathname) {
          const pathPart = qIdx >= 0 ? href.slice(0, qIdx) : (hIdx >= 0 ? href.slice(0, hIdx) : href);
          const schemeIdx = pathPart.indexOf('://');
          if (schemeIdx >= 0) {
            const slashIdx = pathPart.indexOf('/', schemeIdx + 3);
            pathname = slashIdx >= 0 ? pathPart.slice(slashIdx) : '';
          } else {
            pathname = pathPart;
          }
        }
      }
    }
    let rawSlots = [];
    let hasPlusInPath = false;
    const match = pathname.match(/\/c\/([^/?#]+)/);
    if (match && match[1]) {
      const decodedSeg = decodeRouteTokenSafe(match[1]);
      if (decodedSeg.includes('+')) {
        hasPlusInPath = true;
        rawSlots = decodedSeg.split('+').map(part => part.trim());
      } else if (decodedSeg) {
        rawSlots = [decodedSeg];
      }
    }
    const slotIds = rawSlots.map(s => (isValidSplitSlotRouteId(s) ? s : ''));
    let rawFocused = '';
    if (search) {
      const focusMatch = search.match(/[?&]focused=([^&#]*)/i);
      if (focusMatch && focusMatch[1] !== undefined) {
        rawFocused = decodeRouteTokenSafe(focusMatch[1]);
      }
    }
    const focusedId = isValidSplitSlotRouteId(rawFocused) ? rawFocused : '';
    let focusedSlotIndex = -1;
    if (rawFocused && rawSlots.length > 0) {
      const targetLower = rawFocused.toLowerCase();
      focusedSlotIndex = rawSlots.findIndex(s => s && s.toLowerCase() === targetLower);
    }
    if (focusedSlotIndex < 0 && focusedId && slotIds.length > 0) {
      const targetLower = focusedId.toLowerCase();
      focusedSlotIndex = slotIds.findIndex(s => s && s.toLowerCase() === targetLower);
    }
    if (focusedSlotIndex < 0 && rawSlots.length === 1 && !hasPlusInPath) {
      focusedSlotIndex = 0;
    }
    const isSplit = hasPlusInPath || rawSlots.length > 1;
    return { isSplit, rawSlots, slotIds, rawFocused, focusedId, focusedSlotIndex };
  }

  function isExcludedNextPromptConvView(view) {
    if (!view || view.isConnected === false || view.hidden === true) return true;
    try {
      if (
        view.closest?.('#ag-context-meter')
        || view.closest?.('[role="dialog"]')
        || view.closest?.('.settings-modal-container')
        || view.closest?.('[data-testid="side-question-tab-conversation"]')
        || view.closest?.('[data-subagent-id]')
        || view.closest?.('[data-testid*="subagent"]')
      ) {
        return true;
      }
    } catch { }
    return false;
  }

  function listPrimaryConversationViews() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return [];
    const raw = Array.from(document.querySelectorAll('[data-testid="conversation-view"]') || []);
    return raw.filter(v => !isExcludedNextPromptConvView(v));
  }

  function resolveViewSlotContext(convView, viewsOpt = null, routeInfoOpt = null) {
    const routeInfo = routeInfoOpt || parseSplitPaneRouteInfo();
    const views = Array.isArray(viewsOpt) ? viewsOpt : listPrimaryConversationViews();
    const slotIndex = convView ? views.indexOf(convView) : -1;
    let slotRouteId = '';
    let hasExplicitBlankSlot = false;
    if (slotIndex >= 0 && slotIndex < routeInfo.rawSlots.length) {
      const rawToken = routeInfo.rawSlots[slotIndex];
      const validId = routeInfo.slotIds[slotIndex] || '';
      if (validId) {
        slotRouteId = validId;
      } else if (rawToken) {
        hasExplicitBlankSlot = true;
      }
    } else if (views.length === 1 && convView === views[0]) {
      if (routeInfo.focusedId) slotRouteId = routeInfo.focusedId;
      else if (routeInfo.slotIds.length === 1 && routeInfo.slotIds[0]) slotRouteId = routeInfo.slotIds[0];
    }
    return { views, routeInfo, slotIndex, slotRouteId, hasExplicitBlankSlot };
  }

  function normalizeSingleRouteForNextPrompt(raw, routeInfoOpt = null) {
    const value = String(raw == null ? '' : raw).trim();
    if (!value) return '';
    if (isValidSplitSlotRouteId(value)) return value;
    if (value.includes('+')) {
      const routeInfo = routeInfoOpt || parseSplitPaneRouteInfo();
      if (routeInfo.rawFocused && !routeInfo.focusedId) return '';
      const parts = value.split('+').map(p => p.trim()).filter(isValidSplitSlotRouteId);
      if (routeInfo.focusedId && parts.some(p => sameRouteId(p, routeInfo.focusedId))) {
        return routeInfo.focusedId;
      }
      if (routeInfo.focusedId) return routeInfo.focusedId;
      return parts[0] || '';
    }
    return '';
  }

  function resolveFocusedTargetRouteId(explicitRoute = null) {
    const routeInfo = parseSplitPaneRouteInfo();
    const cleanExplicit = normalizeSingleRouteForNextPrompt(explicitRoute, routeInfo);
    if (cleanExplicit) return cleanExplicit;
    if (routeInfo.focusedId) return routeInfo.focusedId;
    if (routeInfo.isSplit && routeInfo.rawFocused && !routeInfo.focusedId) return null;
    const cleanStateRoute = normalizeSingleRouteForNextPrompt(state.route, routeInfo);
    if (cleanStateRoute) return cleanStateRoute;
    if (!routeInfo.isSplit && routeInfo.slotIds[0]) return routeInfo.slotIds[0];
    return null;
  }

  function findActiveVisibleComposer(targetRoute) {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const composers = Array.from(document.querySelectorAll('.surface-composer') || [])
      .filter(c => (
        c
        && c.isConnected !== false
        && !c.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container')
        && !isInlineConversationToolCardInput(c)
      ));
    if (!composers.length) return null;

    const routeInfo = parseSplitPaneRouteInfo();
    const views = listPrimaryConversationViews();
    const explicitTargetRoute = normalizeSingleRouteForNextPrompt(targetRoute, routeInfo);
    const desiredRoute = explicitTargetRoute || routeInfo.focusedId || '';

    const activeEl = getNextPromptDeepActiveElement() || document.activeElement;
    if (activeEl) {
      const focusedComp = activeEl.closest?.('.surface-composer') || composers.find(c => c.contains?.(activeEl));
      if (focusedComp && composers.includes(focusedComp)) {
        if (!explicitTargetRoute || composers.length <= 1) {
          return focusedComp;
        }
        const focusedScope = resolveComposerSessionScope(focusedComp, null);
        if (!focusedScope?.routeId || sameRouteId(focusedScope.routeId, explicitTargetRoute)) {
          return focusedComp;
        }
      }
    }

    const matchComposerInView = (view) => {
      if (!view) return null;
      return composers.find(c => view.contains?.(c) || c.closest?.('[data-testid="conversation-view"]') === view) || null;
    };

    if (desiredRoute) {
      const matchedByDomAttr = composers.find(c => {
        const conv = c.closest?.('[data-testid="conversation-view"], [data-cascade-id], [data-session-id], [data-conversation-id]');
        const cid = readElementSessionId(conv);
        return cid && isValidSplitSlotRouteId(cid) && sameRouteId(cid, desiredRoute);
      });
      if (matchedByDomAttr) return matchedByDomAttr;

      const slotIdx = routeInfo.slotIds.findIndex(id => id && sameRouteId(id, desiredRoute));
      if (slotIdx >= 0) {
        if (slotIdx < views.length) {
          const slotComp = matchComposerInView(views[slotIdx]);
          if (slotComp) return slotComp;
        }
        if (views.length === 0 && composers.length === routeInfo.rawSlots.length && composers[slotIdx]) {
          return composers[slotIdx];
        }
      }
    }

    if (routeInfo.focusedSlotIndex >= 0) {
      if (routeInfo.focusedSlotIndex < views.length) {
        const focusedSlotComp = matchComposerInView(views[routeInfo.focusedSlotIndex]);
        if (focusedSlotComp) return focusedSlotComp;
      }
      if (views.length === 0 && composers.length === routeInfo.rawSlots.length && composers[routeInfo.focusedSlotIndex]) {
        return composers[routeInfo.focusedSlotIndex];
      }
    }

    if (views.length > 1) {
      const markedFocusedView = views.find(v => (
        v.getAttribute?.('data-focused') === 'true'
        || v.getAttribute?.('data-active') === 'true'
        || v.getAttribute?.('aria-current') === 'true'
      ));
      if (markedFocusedView) {
        const markedComp = matchComposerInView(markedFocusedView);
        if (markedComp) return markedComp;
      }
    }

    if (composers.length === 1) return composers[0];
    return null;
  }

  function isOtherSplitPaneActivelyDrafting(targetComposer, targetRouteId = null) {
    try {
      if (typeof document === 'undefined') return false;
      const activeEl = getNextPromptDeepActiveElement() || document.activeElement;
      if (!activeEl || activeEl === document.body || activeEl === document.documentElement) return false;
      const focusedComp = activeEl.closest?.('.surface-composer') || null;
      if (!focusedComp || focusedComp.isConnected === false) return false;
      if (focusedComp.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container')) return false;
      if (isInlineConversationToolCardInput(focusedComp)) return false;
      if (targetComposer && focusedComp === targetComposer) return false;
      const focusedEditor = resolveComposerEditorEl(focusedComp);
      if (!focusedEditor || focusedEditor.isConnected === false) return false;
      if (targetRouteId) {
        const focusedScope = resolveComposerSessionScope(focusedEditor || focusedComp, null);
        if (focusedScope?.routeId && sameRouteId(focusedScope.routeId, targetRouteId)) return false;
      }
      if (!targetComposer && !targetRouteId) return false;
      const hasDraft = readEditorDraftText(focusedEditor).trim() !== '';
      const hasIme = Boolean(
        nextPromptState.isComposing
        && (nextPromptState.composerEl === focusedComp || nextPromptState.editorEl === focusedEditor)
      );
      return hasDraft || hasIme;
    } catch {
      return false;
    }
  }

  const NEXT_PROMPT_STOP_BTN_SELECTOR = 'button[data-testid="input-cancel-button"], button[data-testid="stop-button"], button[aria-label^="Stop"], button[aria-label^="Cancel"]';
  const NEXT_PROMPT_APPROVAL_SELECTOR = '[data-testid*="approval"], [data-testid*="permission-prompt"]';

  function resolveNextPromptBusyScopeContainer(composer) {
    const ownView = composer?.closest?.('[data-testid="conversation-view"]') || null;
    if (ownView) return ownView;
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      const focusedView = document.querySelector('[data-testid="conversation-view"][data-focused="true"]');
      if (focusedView && !isExcludedNextPromptConvView(focusedView)) return focusedView;
    }
    return null;
  }

  function isNodeActiveInBusyCheck(el) {
    if (!el || el.hidden === true || el.getAttribute?.('aria-hidden') === 'true') return false;
    if (el.closest?.('#ag-context-meter')) return false;
    return true;
  }

  function doesGlobalBusyStateApplyToComposer(composer, scopeContainer = null) {
    const scopeTarget = composer || scopeContainer;
    if (!scopeTarget) return true;
    try {
      const compScope = resolveComposerSessionScope(scopeTarget, null);
      const hasDistinctPaneRoute = Boolean(compScope?.routeId && (compScope.domSessionId || compScope.slotRouteId));
      if (!hasDistinctPaneRoute) return true;
      const latestGlobalId = String(
        state.latest?.cascadeId
        || state.latest?.conversationId
        || state.latest?.sessionId
        || state.sessionTimeline?.cascadeId
        || ''
      ).trim();
      if (latestGlobalId) {
        return sameRouteId(latestGlobalId, compScope.routeId);
      }
      const focusedGlobalRoute = resolveFocusedTargetRouteId(state.route || null);
      if (focusedGlobalRoute) {
        return sameRouteId(focusedGlobalRoute, compScope.routeId);
      }
    } catch { }
    return true;
  }

  function hasPendingHostApprovalOrQueue(composer) {
    try {
      const scopeContainer = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? resolveNextPromptBusyScopeContainer(composer)
        : null;
      const globalStateApplies = doesGlobalBusyStateApplyToComposer(composer, scopeContainer);
      if (globalStateApplies && state.livePendingRequest) return true;
      if (globalStateApplies && (state.compacting || state.lastDomCompactingActive)) return true;
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const composerStopBtn = composer?.querySelector?.(NEXT_PROMPT_STOP_BTN_SELECTOR) || null;
        if (isNodeActiveInBusyCheck(composerStopBtn)) return true;
        if (scopeContainer) {
          const scopedStopBtn = scopeContainer.querySelector?.(NEXT_PROMPT_STOP_BTN_SELECTOR) || null;
          if (isNodeActiveInBusyCheck(scopedStopBtn)) return true;
          const scopedApproval = scopeContainer.querySelector?.(`${NEXT_PROMPT_APPROVAL_SELECTOR}, [role="alertdialog"]`) || null;
          if (isNodeActiveInBusyCheck(scopedApproval)) return true;
          const globalAlert = document.querySelector('[role="alertdialog"]');
          if (isNodeActiveInBusyCheck(globalAlert) && !globalAlert.closest?.('[data-testid="conversation-view"]')) {
            return true;
          }
        } else {
          const primaryViews = listPrimaryConversationViews();
          if (!composer && primaryViews.length === 0) {
            const fallbackStopBtn = document.querySelector('.surface-composer button[data-testid="input-cancel-button"], .surface-composer button[data-testid="stop-button"]');
            if (isNodeActiveInBusyCheck(fallbackStopBtn)) return true;
          } else if (composer && primaryViews.length === 0) {
            const allComposers = typeof document.querySelectorAll === 'function'
              ? Array.from(document.querySelectorAll('.surface-composer') || [])
              : [];
            if (allComposers.length <= 1) {
              const fallbackStopBtn = document.querySelector('.surface-composer button[data-testid="input-cancel-button"], .surface-composer button[data-testid="stop-button"]');
              if (isNodeActiveInBusyCheck(fallbackStopBtn)) return true;
            }
          }
          const approvalBtn = primaryViews.length === 0
            ? document.querySelector(`${NEXT_PROMPT_APPROVAL_SELECTOR}, [role="alertdialog"]`)
            : document.querySelector('[role="alertdialog"]');
          if (isNodeActiveInBusyCheck(approvalBtn) && (primaryViews.length === 0 || !approvalBtn.closest?.('[data-testid="conversation-view"]'))) {
            return true;
          }
        }
      }
      if (globalStateApplies && (state.latest?.error || state.awaitingAutoRecovery)) return true;
    } catch { }
    return false;
  }

  function toggleHostNativePlaceholderNodes(anchorParent, editor, hide, opts = {}) {
    try {
      if (!anchorParent || typeof anchorParent.querySelectorAll !== 'function') return;
      if (!hide) {
        if (!opts.forceRestore && editor && readEditorDraftText(editor).trim() !== '') {
          return;
        }
        const hiddenNodes = Array.from(anchorParent.querySelectorAll('[data-ag-np-hidden-placeholder="true"]') || []);
        for (const n of hiddenNodes) {
          const origOpacity = n.getAttribute?.('data-ag-np-orig-opacity') ?? '';
          const origVis = n.getAttribute?.('data-ag-np-orig-vis') ?? '';
          if (n.style) {
            n.style.opacity = origOpacity;
            n.style.visibility = origVis;
          }
          n.removeAttribute?.('data-ag-np-hidden-placeholder');
          n.removeAttribute?.('data-ag-np-orig-opacity');
          n.removeAttribute?.('data-ag-np-orig-vis');
        }
        return;
      }
      const candidates = Array.from(anchorParent.querySelectorAll('div, span, p') || []);
      for (const n of candidates) {
        if (!n || n === editor || n.contains?.(editor) || editor?.contains?.(n)) continue;
        if (n.classList?.contains?.('ag-np-ghost') || n.closest?.('.ag-np-ghost')) continue;
        const cls = String(n.className || '');
        const txt = String(n.textContent || '').trim();
        const looksPlaceholder = /placeholder/i.test(cls)
          || (/pointer-events-none/i.test(cls) && txt.length > 0 && txt.length <= 120)
          || /Ask anything|@ to mention|\/ for actions|输入消息|輸入訊息/i.test(txt);
        if (!looksPlaceholder) continue;
        if (n.getAttribute?.('data-ag-np-hidden-placeholder') !== 'true') {
          n.setAttribute?.('data-ag-np-orig-opacity', n.style?.opacity || '');
          n.setAttribute?.('data-ag-np-orig-vis', n.style?.visibility || '');
          n.setAttribute?.('data-ag-np-hidden-placeholder', 'true');
        }
        if (n.style) {
          n.style.opacity = '0';
          n.style.visibility = 'hidden';
        }
      }
    } catch { }
  }

  const NEXT_PROMPT_CHAT_FLOW_TESTIDS = new Set([
    'conversation-view',
    'message-list',
    'agent-response',
    'user-message',
    'user-input-step',
    'cascade-message',
    'assistant-message',
    'autoscroll-viewport'
  ]);

  function pruneDisconnectedNextPromptConvViews() {
    let pruned = false;
    for (const view of cachedNextPromptConvViews) {
      if (!view || view.isConnected === false) {
        cachedNextPromptConvViews.delete(view);
        pruned = true;
      }
    }
    return pruned;
  }

  function refreshCachedNextPromptConvViews(force = false) {
    const pruned = pruneDisconnectedNextPromptConvViews();
    const now = Date.now();
    const shouldScan = force || pruned || cachedNextPromptConvViews.size === 0 || (now - cachedNextPromptConvViewsScanAt) >= 400;
    if (shouldScan && typeof document !== 'undefined') {
      cachedNextPromptConvViewsScanAt = now;
      try {
        if (typeof document.querySelectorAll === 'function') {
          const list = document.querySelectorAll('[data-testid="conversation-view"]') || [];
          for (const view of list) {
            if (view && view.isConnected !== false) cachedNextPromptConvViews.add(view);
          }
        } else if (typeof document.querySelector === 'function') {
          const one = document.querySelector('[data-testid="conversation-view"]');
          if (one && one.isConnected !== false) cachedNextPromptConvViews.add(one);
        }
      } catch { }
    }
    return cachedNextPromptConvViews;
  }

  function isNextPromptChatTargetOutsideEditorFast(tgt, editor, composer) {
    if (!tgt) return false;
    const el = tgt.nodeType === 1 ? tgt : (tgt.parentElement || tgt.parentNode);
    if (!el || el.nodeType !== 1) return false;
    if (el === editor || editor?.contains?.(el)) return false;
    if (composer && (el === composer || composer.contains?.(el))) return false;
    const directTid = el.getAttribute?.('data-testid');
    if (directTid && NEXT_PROMPT_CHAT_FLOW_TESTIDS.has(directTid)) {
      if (directTid === 'conversation-view' && el.isConnected !== false) cachedNextPromptConvViews.add(el);
      return true;
    }
    for (const view of cachedNextPromptConvViews) {
      if (!view || view.isConnected === false) {
        cachedNextPromptConvViews.delete(view);
        continue;
      }
      if (el === view || view.contains?.(el)) return true;
    }
    let cur = el.parentElement;
    for (let step = 0; step < NEXT_PROMPT_CONV_ANCESTOR_MAX_DEPTH && cur && cur.nodeType === 1; step += 1) {
      if (cur === document?.body || cur === document?.documentElement) return false;
      if (composer && cur === composer) return false;
      const tid = cur.getAttribute?.('data-testid');
      if (tid === 'conversation-view') {
        if (cur.isConnected !== false) cachedNextPromptConvViews.add(cur);
        return true;
      }
      if (tid && NEXT_PROMPT_CHAT_FLOW_TESTIDS.has(tid)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function watchNextPromptDraft(editor) {
    nextPromptObserver?.disconnect();
    const Observer = globalThis.MutationObserver || globalThis.window?.MutationObserver;
    if (!Observer) return;
    const composer = editor?.closest?.('.surface-composer, [data-testid="agent-input-box"]') || nextPromptState.composerEl || null;
    nextPromptObserver = new Observer((records) => {
      if ((typeof state !== 'undefined' && state?.disposed) || nextPromptState.editorEl !== editor || !nextPromptState.suggestion) return;
      if (editor?.isConnected === false) {
        nextPromptState.isComposing = false;
        dismissNextPromptSuggestion(true);
        return;
      }
      if (Array.isArray(records) && records.length > 0) {
        refreshCachedNextPromptConvViews();
        let relevant = false;
        for (let i = 0; i < records.length; i += 1) {
          const rec = records[i];
          const tgt = rec?.target;
          if (!tgt) continue;
          if (tgt === editor || editor.contains?.(tgt)) {
            relevant = true;
            break;
          }
          if (isNextPromptChatTargetOutsideEditorFast(tgt, editor, composer)) continue;
          if (rec.type === 'attributes') {
            if (tgt.nodeType === 1 && (tgt.tagName === 'BUTTON' || tgt.getAttribute?.('role') === 'button')) {
              relevant = true;
              break;
            }
          } else if (rec.type === 'childList' && (!composer || tgt === composer || composer.contains?.(tgt))) {
            relevant = true;
            break;
          }
        }
        if (!relevant) return;
      }
      if (readEditorDraftText(editor).trim() !== '' || getNextPromptVoice()?.active(editor)) {
        dismissNextPromptSuggestion(false);
      }
    });
    nextPromptObserver.observe(editor, { characterData: true, childList: true, subtree: true });
    getNextPromptVoice()?.observe(nextPromptObserver, editor);
  }

  function cancelNextPromptGhostResizeRaf() {
    if (nextPromptResizeRafId === null || nextPromptResizeRafId === undefined) return;
    const id = nextPromptResizeRafId;
    const isTimeout = nextPromptResizeTimerIsTimeout;
    nextPromptResizeRafId = null;
    nextPromptResizeTimerIsTimeout = false;
    nextPromptState.resizeRafId = null;
    try {
      if (isTimeout) {
        clearTimeout(id);
      } else if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(id);
      } else if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(id);
      } else {
        clearTimeout(id);
      }
    } catch { }
  }

  function disconnectNextPromptGhostResizeObserver() {
    cancelNextPromptGhostResizeRaf();
    if (nextPromptResizeObserver) {
      try { nextPromptResizeObserver.disconnect(); } catch { }
      nextPromptResizeObserver = null;
    }
    nextPromptState.resizeObserver = null;
  }

  function scheduleNextPromptGhostGeometrySync() {
    if ((typeof state !== 'undefined' && state?.disposed) || !nextPromptState.suggestion) {
      disconnectNextPromptGhostResizeObserver();
      return;
    }
    const ghost = nextPromptState.ghostEl;
    if (!ghost || ghost.hidden) return;
    if (isNextPromptWindowHiddenOrMinimized()) return;
    if (nextPromptResizeRafId !== null && nextPromptResizeRafId !== undefined) return;
    const runSync = () => {
      nextPromptResizeRafId = null;
      nextPromptResizeTimerIsTimeout = false;
      nextPromptState.resizeRafId = null;
      if ((typeof state !== 'undefined' && state?.disposed) || !nextPromptState.suggestion) {
        disconnectNextPromptGhostResizeObserver();
        return;
      }
      if (isNextPromptWindowHiddenOrMinimized()) return;
      const curGhost = nextPromptState.ghostEl;
      if (!curGhost || curGhost.hidden) return;
      const curEditor = nextPromptState.editorEl;
      const curComp = nextPromptState.composerEl;
      if (!curEditor || curEditor.isConnected === false || !curComp || curComp.isConnected === false) {
        const reboundComp = findActiveVisibleComposer(nextPromptState.routeId || state.route || null);
        const reboundEditor = reboundComp ? resolveComposerEditorEl(reboundComp) : null;
        if (reboundComp && reboundEditor && readEditorDraftText(reboundEditor).trim() === '') {
          renderNextPromptGhost(reboundComp, nextPromptState.suggestion);
          return;
        }
        disconnectNextPromptGhostResizeObserver();
        return;
      }
      const curAnchor = nextPromptState.anchorHostEl || curEditor.parentElement || curComp;
      if (curAnchor && curGhost.parentElement !== curAnchor) {
        renderNextPromptGhost(curComp, nextPromptState.suggestion);
        return;
      }
      syncInlineGhostGeometry(curGhost, curEditor, curAnchor);
    };
    const rafFn = (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function')
      ? window.requestAnimationFrame.bind(window)
      : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    if (rafFn) {
      nextPromptResizeTimerIsTimeout = false;
      nextPromptResizeRafId = rafFn(runSync);
    } else {
      nextPromptResizeTimerIsTimeout = true;
      nextPromptResizeRafId = setTimeout(runSync, 16);
    }
    nextPromptState.resizeRafId = nextPromptResizeRafId;
  }

  function watchNextPromptGhostResize(ghost, editor, anchorParent) {
    cancelNextPromptGhostResizeRaf();
    if (!ghost || ghost.hidden || !editor) {
      disconnectNextPromptGhostResizeObserver();
      return;
    }
    const ResizeObserverCtor = (typeof window !== 'undefined' && typeof window.ResizeObserver === 'function')
      ? window.ResizeObserver
      : (typeof ResizeObserver === 'function' ? ResizeObserver : globalThis.ResizeObserver);
    if (typeof ResizeObserverCtor !== 'function') return;
    if (!nextPromptResizeObserver) {
      nextPromptResizeObserver = new ResizeObserverCtor(() => {
        scheduleNextPromptGhostGeometrySync();
      });
    } else {
      try { nextPromptResizeObserver.disconnect(); } catch { }
    }
    nextPromptState.resizeObserver = nextPromptResizeObserver;
    try { nextPromptResizeObserver.observe(editor); } catch { }
    if (anchorParent && anchorParent !== editor) {
      try { nextPromptResizeObserver.observe(anchorParent); } catch { }
    }
  }

  function dismissNextPromptSuggestion(invalidateInFlight = false, opts = {}) {
    disconnectNextPromptGhostResizeObserver();
    nextPromptObserver?.disconnect();
    nextPromptObserver = null;
    if (nextPromptState.enterRafId !== null && nextPromptState.enterRafId !== undefined) {
      try { cancelAnimationFrame(nextPromptState.enterRafId); } catch { }
      nextPromptState.enterRafId = null;
    }
    cancelNextPromptAccepting();
    if (invalidateInFlight) {
      if (opts?.keepComposing !== true) nextPromptState.isComposing = false;
      nextPromptState.seq++;
      nextPromptState.inFlight = false;
    }
    nextPromptState.suggestion = '';
    try { nextPromptState.particleComposer?.cancel?.(); } catch { }
    nextPromptState.particleComposer = null;
    nextPromptState.particleText = '';
    if (nextPromptState.ghostTextEl) {
      nextPromptState.ghostTextEl.textContent = '';
      nextPromptState.ghostTextEl.classList?.remove?.('ag-np-particle-pending');
    }
    if (nextPromptState.ghostEl) {
      nextPromptState.ghostEl.classList?.remove?.('ag-np-entering');
      nextPromptState.ghostEl.classList?.remove?.('ag-np-visible');
      nextPromptState.ghostEl.classList?.add?.('ag-np-dismissed');
      nextPromptState.ghostEl.hidden = true;
    }
    try {
      const alignMod = typeof window !== 'undefined' ? window.AGNextPromptAlignment : null;
      if (alignMod && typeof alignMod.restoreNextPromptEditorHeight === 'function') {
        alignMod.restoreNextPromptEditorHeight(nextPromptState.editorEl);
      } else if (nextPromptState.editorEl?.getAttribute?.('data-ag-np-expanded') === 'true') {
        const origMinH = nextPromptState.editorEl.getAttribute('data-ag-orig-inline-min-height')
          ?? nextPromptState.editorEl.getAttribute('data-ag-np-orig-min-height')
          ?? '';
        if (nextPromptState.editorEl.style) {
          if (origMinH) nextPromptState.editorEl.style.setProperty?.('min-height', origMinH);
          else nextPromptState.editorEl.style.removeProperty?.('min-height');
        }
        nextPromptState.editorEl.removeAttribute('data-ag-np-expanded');
        nextPromptState.editorEl.removeAttribute('data-ag-np-orig-min-height');
        nextPromptState.editorEl.removeAttribute('data-ag-np-base-height');
        nextPromptState.editorEl.removeAttribute('data-ag-np-applied-min-height');
        if (nextPromptState.editorEl.getAttribute?.('data-ag-tfx-expanded') !== 'true') {
          nextPromptState.editorEl.removeAttribute('data-ag-orig-inline-min-height');
        }
      }
    } catch { }
    if (nextPromptState.anchorHostEl) {
      nextPromptState.anchorHostEl.classList?.remove?.('ag-np-has-suggestion');
      nextPromptState.anchorHostEl.classList?.remove?.('ag-np-inline-host-relative');
      toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, nextPromptState.editorEl, false);
    }
  }

  function syncInlineGhostGeometry(ghost, editor, anchorParent) {
    try {
      if (!ghost || !editor) return;
      const alignMod = typeof window !== 'undefined' ? window.AGNextPromptAlignment : null;
      if (alignMod && typeof alignMod.syncAlignedInlineGhostGeometry === 'function') {
        alignMod.syncAlignedInlineGhostGeometry(ghost, editor, anchorParent);
        if (typeof alignMod.createNextPromptColorDebugController === 'function') {
          let debugColor = null;
          try { debugColor = typeof localStorage !== 'undefined' ? localStorage.getItem('ag_np_debug_color') : null; } catch { }
          if (debugColor) {
            const dbgCtrl = alignMod.createNextPromptColorDebugController({ initialColor: debugColor, ghostEl: ghost });
            dbgCtrl?.setColor?.(debugColor);
          }
        }
        return;
      }
      const cs = typeof window?.getComputedStyle === 'function' ? window.getComputedStyle(editor) : null;
      if (cs) {
        if (cs.fontSize) ghost.style.fontSize = cs.fontSize;
        if (cs.lineHeight) ghost.style.lineHeight = cs.lineHeight;
        if (cs.fontFamily) ghost.style.fontFamily = cs.fontFamily;
        if (cs.letterSpacing) ghost.style.letterSpacing = cs.letterSpacing;
        ghost.style.paddingTop = cs.paddingTop || '0px';
        ghost.style.paddingRight = cs.paddingRight || '0px';
        ghost.style.paddingBottom = cs.paddingBottom || '0px';
        ghost.style.paddingLeft = cs.paddingLeft || '0px';
      }
      if (
        anchorParent &&
        typeof anchorParent.getBoundingClientRect === 'function' &&
        typeof editor.getBoundingClientRect === 'function'
      ) {
        const pr = anchorParent.getBoundingClientRect();
        const er = editor.getBoundingClientRect();
        if (pr.width > 0 && er.width > 0) {
          ghost.style.top = `${Math.max(0, er.top - pr.top)}px`;
          ghost.style.left = `${Math.max(0, er.left - pr.left)}px`;
          ghost.style.width = `${er.width}px`;
          ghost.style.height = `${er.height}px`;
        }
      }
    } catch { }
  }

  function findCaretTailNode(editor) {
    if (!editor) return editor;
    try {
      if (typeof editor.querySelectorAll === 'function') {
        const ps = editor.querySelectorAll('p');
        if (ps && ps.length > 0) return ps[ps.length - 1];
      }
    } catch { }
    return editor;
  }

  function placeCaretAtEnd(editor) {
    try {
      if (typeof editor.setSelectionRange === 'function' && typeof editor.value === 'string') {
        const len = editor.value.length;
        editor.setSelectionRange(len, len);
        return;
      }
      if (typeof document?.createRange === 'function' && typeof window?.getSelection === 'function') {
        const targetNode = findCaretTailNode(editor);
        const range = document.createRange();
        range.selectNodeContents(targetNode);
        range.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges?.();
        sel?.addRange?.(range);
      }
    } catch { }
  }

  function isOtherEditableInputEl(node, targetEditor) {
    if (!node || node.nodeType !== 1) return false;
    if (targetEditor && (node === targetEditor || targetEditor.contains?.(node))) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    const ce = node.getAttribute?.('contenteditable');
    if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
    const editableAncestor = node.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
    if (!editableAncestor) return false;
    if (targetEditor && (editableAncestor === targetEditor || targetEditor.contains?.(editableAncestor))) return false;
    return true;
  }

  function isInsideBlockingOverlayEl(node) {
    if (!node || node.nodeType !== 1) return false;
    return Boolean(node.closest?.(
      '[role="dialog"], [role="alertdialog"], .settings-modal-container, #ag-context-meter, #ag-cm-host-settings-page, #ag-cm-host-composer-glow-page, #ag-direct-api-guard-modal'
    ));
  }

  const NP_INTERACTIVE_TAGS = new Set([
    'BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION',
    'SUMMARY', 'DETAILS', 'AREA', 'AUDIO', 'VIDEO', 'IFRAME'
  ]);
  const NP_NON_INTERACTIVE_ROLES = new Set(['presentation', 'none']);

  function getNextPromptDeepActiveElement() {
    if (typeof document === 'undefined') return null;
    let cur = document.activeElement || null;
    let depth = 0;
    while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && depth < 10) {
      const next = cur.shadowRoot.activeElement;
      if (!next || next === cur) break;
      cur = next;
      depth += 1;
    }
    return cur && cur.nodeType === 1 ? cur : null;
  }

  function getNextPromptDeepEventTarget(e) {
    try {
      if (typeof e?.composedPath === 'function') {
        const path = e.composedPath();
        if (Array.isArray(path)) {
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] && path[i].nodeType === 1) return path[i];
          }
        }
      }
    } catch { }
    const t = e?.target;
    if (!t) return null;
    if (t.nodeType === 1) return t;
    return t.parentElement && t.parentElement.nodeType === 1 ? t.parentElement : null;
  }

  function isInsideDifferentShadowRootForNextPrompt(node, targetEditor) {
    if (!node) return false;
    try {
      const nodeRoot = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
      if (!nodeRoot || !nodeRoot.host) return false;
      const targetRoot = typeof targetEditor?.getRootNode === 'function' ? targetEditor.getRootNode() : null;
      return !targetRoot || nodeRoot !== targetRoot;
    } catch {
      return false;
    }
  }

  function isInteractiveControlOutsideNextPromptEditor(node, targetEditor) {
    if (!node || node.nodeType !== 1) return false;
    if (targetEditor && (node === targetEditor || targetEditor.contains?.(node))) return false;
    if (typeof document !== 'undefined' && (node === document.body || node === document.documentElement)) return false;
    if (isOtherEditableInputEl(node, targetEditor)) return true;
    if (isInsideBlockingOverlayEl(node)) return true;
    if (isInsideDifferentShadowRootForNextPrompt(node, targetEditor)) return true;
    const composerShell = targetEditor?.closest?.('.surface-composer, [data-testid="agent-input-box"]') || null;
    let cur = node;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 16) {
      if (typeof document !== 'undefined' && (cur === document.body || cur === document.documentElement)) break;
      if (targetEditor && (cur === targetEditor || cur.contains?.(targetEditor))) {
        if (composerShell && cur === composerShell) break;
        if (cur.contains?.(targetEditor)) break;
      }
      const tag = String(cur.tagName || '').toUpperCase();
      if (NP_INTERACTIVE_TAGS.has(tag)) return true;
      if (tag === 'ASIDE' || tag === 'NAV' || tag === 'HEADER' || tag === 'PRE' || tag === 'CODE') return true;
      const ce = cur.getAttribute?.('contenteditable');
      if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
      const role = String(cur.getAttribute?.('role') || '').trim().toLowerCase();
      if (role && !NP_NON_INTERACTIVE_ROLES.has(role)) return true;
      const tabAttr = cur.getAttribute?.('tabindex');
      if (tabAttr !== null && tabAttr !== undefined && String(tabAttr).trim() !== '') return true;
      const tid = String(cur.getAttribute?.('data-testid') || '').toLowerCase();
      if (tid && /(?:sidebar|conversation-item|session-item|menu|popover|dropdown|toolbar|code-block|tab-)/.test(tid)) {
        return true;
      }
      cur = cur.parentElement;
      depth += 1;
    }
    return false;
  }

  function canSafelyInterceptGlobalKeyForNextPrompt(e, targetEditor) {
    if (!targetEditor) return false;
    const evTarget = getNextPromptDeepEventTarget(e);
    const rawActiveEl = typeof document !== 'undefined' && document.activeElement && document.activeElement.nodeType === 1
      ? document.activeElement
      : null;
    const deepActiveEl = getNextPromptDeepActiveElement();
    if (rawActiveEl && deepActiveEl && deepActiveEl !== rawActiveEl) {
      if (deepActiveEl !== targetEditor && !targetEditor.contains?.(deepActiveEl)) return false;
    }
    if (isInteractiveControlOutsideNextPromptEditor(evTarget, targetEditor)) return false;
    if (isInteractiveControlOutsideNextPromptEditor(rawActiveEl, targetEditor)) return false;
    if (isInteractiveControlOutsideNextPromptEditor(deepActiveEl, targetEditor)) return false;
    if (hasVisibleBlockingModalOverlay()) return false;
    if (isHostNativeCompletionOpen(targetEditor)) return false;
    return true;
  }

  function dispatchSyntheticPaste(editor, text) {
    try {
      if (typeof ClipboardEvent === 'function' && typeof DataTransfer === 'function' && typeof editor?.dispatchEvent === 'function') {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEv = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
        editor.dispatchEvent(pasteEv);
        return Boolean(pasteEv.defaultPrevented);
      }
    } catch { }
    return false;
  }

  function acceptNextPromptIntoComposer(composer = null) {
    const text = nextPromptState.suggestion;
    let targetComp = composer || nextPromptState.composerEl;
    if (!text) return false;
    if (!targetComp || targetComp.isConnected === false || !resolveComposerEditorEl(targetComp)) {
      targetComp = findActiveVisibleComposer(nextPromptState.routeId || state.route || null);
      if (targetComp) nextPromptState.composerEl = targetComp;
    }
    if (!targetComp) return false;
    const editor = resolveComposerEditorEl(targetComp);
    if (!editor || editor.isConnected === false) return false;
    nextPromptState.editorEl = editor;
    const beforeDraft = readEditorDraftText(editor);
    if (beforeDraft.trim() !== '') {
      dismissNextPromptSuggestion(true);
      return false;
    }
    const didTextLand = () => {
      const cur = readEditorDraftText(editor);
      return cur !== beforeDraft && (cur.includes(text) || cur.trim() === text);
    };
    try {
      editor.focus?.({ preventScroll: true });
      placeCaretAtEnd(editor);
      if (typeof editor.value === 'string') {
        const proto = Object.getPrototypeOf(editor);
        const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
        if (desc && typeof desc.set === 'function') desc.set.call(editor, text);
        else editor.value = text;
      } else {
        try {
          const guardRoot = typeof window !== 'undefined' ? window : globalThis;
          const nowTs = Date.now();
          const prevAccept = guardRoot?.__agLastTabPredictAccept;
          if (prevAccept && prevAccept.editor === editor && prevAccept.text === text && (nowTs - Number(prevAccept.at || 0)) < 260) {
            dismissNextPromptSuggestion(true);
            return true;
          }
          if (guardRoot) {
            guardRoot.__agLastTabPredictAccept = { editor, text, at: nowTs };
          }
        } catch { }

        let applied = false;
        let asyncFrameworkClaimed = false;
        const isLexicalHost = editor.getAttribute?.('data-lexical-editor') === 'true';
        if (isLexicalHost) {
          const lexicalPastePrevented = dispatchSyntheticPaste(editor, text);
          if (lexicalPastePrevented || didTextLand()) {
            applied = true;
            asyncFrameworkClaimed = Boolean(lexicalPastePrevented && !didTextLand());
          }
        }
        if (!applied && typeof document?.execCommand === 'function') {
          try {
            const cmdOk = Boolean(document.execCommand('insertText', false, text));
            if (cmdOk && didTextLand()) {
              applied = true;
            }
          } catch { applied = false; }
        }
        if (!applied && !isLexicalHost) {
          const pastePrevented = dispatchSyntheticPaste(editor, text);
          if (pastePrevented || didTextLand()) {
            applied = true;
            asyncFrameworkClaimed = Boolean(pastePrevented && !didTextLand());
          }
        }
        if (!applied) {
          try {
            if (typeof InputEvent === 'function' && typeof editor.dispatchEvent === 'function') {
              const biEv = new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: text, inputType: 'insertText' });
              editor.dispatchEvent(biEv);
              if (biEv.defaultPrevented || didTextLand()) {
                applied = true;
                asyncFrameworkClaimed = Boolean(biEv.defaultPrevented && !didTextLand());
              }
            }
          } catch { }
        }
        if (!applied) {
          editor.textContent = text;
          try {
            if (typeof editor.dispatchEvent === 'function') {
              editor.dispatchEvent(typeof InputEvent === 'function'
                ? new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' })
                : { type: 'input', target: editor });
            }
          } catch { }
        }
        const dedupeDoubleLanding = () => {
          try {
            if (!editor.isConnected || text.length < 2) return false;
            const curTxt = readEditorDraftText(editor);
            if (curTxt !== text + text) return false;
            const tail = findCaretTailNode(editor);
            if (tail && tail !== editor && tail.childNodes?.length === 1 && tail.firstChild?.nodeType === 3) {
              tail.firstChild.nodeValue = text;
            } else {
              editor.textContent = text;
            }
            placeCaretAtEnd(editor);
            return true;
          } catch {
            return false;
          }
        };
        if (typeof queueMicrotask === 'function') {
          queueMicrotask(() => { dedupeDoubleLanding(); });
        }
        setTimeout(() => { dedupeDoubleLanding(); }, 64);
        let userMutatedOrSent = false;
        const markUserMutated = (ev) => {
          const it = String(ev?.inputType || '');
          if (it.startsWith('delete') || ev?.type === 'click' || ev?.key === 'Enter' || ev?.key === 'Backspace' || ev?.key === 'Delete') {
            userMutatedOrSent = true;
          }
        };
        try {
          editor.addEventListener?.('beforeinput', markUserMutated, true);
          editor.addEventListener?.('keydown', markUserMutated, true);
        } catch { }
        const verifyLater = () => {
          try {
            editor.removeEventListener?.('beforeinput', markUserMutated, true);
            editor.removeEventListener?.('keydown', markUserMutated, true);
            if (!editor.isConnected || userMutatedOrSent) return;
            if (dedupeDoubleLanding()) return;
            const sel = typeof window?.getSelection === 'function' ? window.getSelection() : null;
            if (sel && (!sel.isCollapsed || (sel.anchorNode && !editor.contains?.(sel.anchorNode) && sel.anchorNode !== editor))) {
              placeCaretAtEnd(editor);
            }
            void asyncFrameworkClaimed;
          } catch { }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(verifyLater));
        else setTimeout(verifyLater, 24);
        placeCaretAtEnd(editor);
        nextPromptState.metrics.acceptedCount += 1;
        nextPromptState.metrics.lastAcceptedText = text;
        dismissNextPromptSuggestion(true);
        try {
          if (typeof typingFxCtrl !== 'undefined' && typingFxCtrl && typeof typingFxCtrl.triggerAcceptSweep === 'function') {
            const afterCaret = typingFxCtrl.getCaretSnapshot?.(editor) || null;
            typingFxCtrl.triggerAcceptSweep(editor, null, afterCaret, text);
          }
        } catch { }
        return true;
      }
      try {
        if (typeof editor.dispatchEvent === 'function') {
          editor.dispatchEvent(typeof InputEvent === 'function'
            ? new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' })
            : { type: 'input', target: editor });
        }
      } catch { }
      const readback = readEditorDraftText(editor).trim();
      const confirmed = readback === text || readback.includes(text);
      if (confirmed) {
        placeCaretAtEnd(editor);
        nextPromptState.metrics.acceptedCount += 1;
        nextPromptState.metrics.lastAcceptedText = text;
        dismissNextPromptSuggestion(true);
        return true;
      }
      dismissNextPromptSuggestion(true);
      return false;
    } catch {
      return false;
    }
  }

  function cancelNextPromptAccepting() {
    const acc = nextPromptState.accepting;
    if (!acc) return;
    nextPromptState.accepting = null;
    try { acc.controller?.cancel?.(); } catch { }
    try { nextPromptState.ghostEl?.removeAttribute?.('data-ag-np-accepting'); } catch { }
  }

  function resolveComposerStageEl(composer, ghost) {
    try {
      const box = composer?.closest?.('[class*="rounded"]') || composer;
      const r = box?.getBoundingClientRect?.();
      if (r && r.width > 0 && r.height > 0) return box;
    } catch { }
    return ghost;
  }

  function beginAcceptNextPrompt(composer) {
    const text = nextPromptState.suggestion;
    if (!text) return false;
    let liveComp = composer || nextPromptState.composerEl;
    if (!liveComp || liveComp.isConnected === false || !resolveComposerEditorEl(liveComp)) {
      liveComp = findActiveVisibleComposer(nextPromptState.routeId || state.route || null);
      if (liveComp) nextPromptState.composerEl = liveComp;
    }
    if (!liveComp) return false;
    if (nextPromptState.accepting) {
      cancelNextPromptAccepting();
    }
    const targetEd = resolveComposerEditorEl(liveComp);
    try {
      targetEd?.focus?.({ preventScroll: true });
      if (targetEd) placeCaretAtEnd(targetEd);
    } catch { }
    return acceptNextPromptIntoComposer(liveComp);
  }

  function renderNextPromptGhost(composer, suggestionText) {
    if (!composer || !suggestionText) {
      dismissNextPromptSuggestion(false);
      return;
    }
    if (isOtherSplitPaneActivelyDrafting(composer, nextPromptState.routeId)) {
      return;
    }
    try {
      if (typeof typingPredictorCtrl !== 'undefined' && typingPredictorCtrl && typeof typingPredictorCtrl.dismiss === 'function') {
        typingPredictorCtrl.dismiss('legacy_next_prompt_shown');
      }
    } catch { }
    const editor = resolveComposerEditorEl(composer);
    if (!editor || readEditorDraftText(editor).trim() !== '' || getNextPromptVoice()?.active(editor)) {
      dismissNextPromptSuggestion(false);
      return;
    }
    ensureNextPromptStyles();
    const anchorParent = editor.parentElement || composer;
    anchorParent.classList?.add?.('ag-np-inline-host');
    try {
      const anchorPos = typeof window?.getComputedStyle === 'function'
        ? String(window.getComputedStyle(anchorParent)?.position || '').trim().toLowerCase()
        : '';
      if (!anchorPos || anchorPos === 'static') {
        anchorParent.classList?.add?.('ag-np-inline-host-relative');
      } else {
        anchorParent.classList?.remove?.('ag-np-inline-host-relative');
      }
    } catch { }

    let ghost = nextPromptState.ghostEl;
    let textSpan = nextPromptState.ghostTextEl;
    if (!ghost || ghost.parentElement !== anchorParent || !textSpan || textSpan.parentElement !== ghost) {
      if (ghost) try { ghost.remove?.(); } catch { }
      ghost = document.createElement('div');
      ghost.className = 'ag-np-ghost ag-np-inline-ghost';
      ghost.setAttribute('data-ag-next-prompt-ghost', 'true');
      ghost.setAttribute('aria-hidden', 'true');
      const hint = document.createElement('span');
      hint.className = 'ag-np-tab-hint';
      hint.setAttribute('data-ag-np-tab-hint', 'true');
      const kbd = document.createElement('kbd');
      kbd.textContent = 'Tab';
      hint.appendChild(kbd);
      const hintLabel = document.createElement('span');
      hintLabel.textContent = typeof t === 'function' ? t('nextPrompt.tabToFill') : 'to fill';
      hint.appendChild(hintLabel);
      ghost.appendChild(hint);
      nextPromptState.tabHintEl = hint;
      textSpan = document.createElement('span');
      textSpan.className = 'ag-np-ghost-text';
      ghost.appendChild(textSpan);
      anchorParent.appendChild?.(ghost);
      nextPromptState.ghostEl = ghost;
      nextPromptState.ghostTextEl = textSpan;
    }
    textSpan.textContent = suggestionText;
    if (nextPromptState.tabHintEl) nextPromptState.tabHintEl.hidden = false;
    ghost.removeAttribute?.('data-ag-np-accepting');
    if (nextPromptState.enterRafId !== null && nextPromptState.enterRafId !== undefined) {
      try { cancelAnimationFrame(nextPromptState.enterRafId); } catch { }
      nextPromptState.enterRafId = null;
    }
    ghost.classList?.remove?.('ag-np-dismissed');
    const reduceMotion = isNextPromptReducedMotion();
    if (reduceMotion || typeof requestAnimationFrame !== 'function') {
      ghost.classList?.remove?.('ag-np-entering');
      ghost.classList?.add?.('ag-np-visible');
    } else {
      ghost.classList?.remove?.('ag-np-visible');
      ghost.classList?.add?.('ag-np-entering');
    }
    ghost.hidden = false;
    syncInlineGhostGeometry(ghost, editor, anchorParent);
    if (!reduceMotion && typeof requestAnimationFrame === 'function') {
      const targetGhost = ghost;
      nextPromptState.enterRafId = requestAnimationFrame(() => {
        nextPromptState.enterRafId = null;
        if (!targetGhost || targetGhost.hidden || nextPromptState.ghostEl !== targetGhost || !nextPromptState.suggestion) return;
        targetGhost.classList?.remove?.('ag-np-entering');
        targetGhost.classList?.add?.('ag-np-visible');
      });
    }
    if (nextPromptState.anchorHostEl && nextPromptState.anchorHostEl !== anchorParent) {
      nextPromptState.anchorHostEl.classList?.remove?.('ag-np-has-suggestion');
      toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, nextPromptState.editorEl, false);
    }
    anchorParent.classList?.add?.('ag-np-has-suggestion');
    toggleHostNativePlaceholderNodes(anchorParent, editor, true);
    nextPromptState.anchorHostEl = anchorParent;
    nextPromptState.composerEl = composer;
    nextPromptState.editorEl = editor;
    nextPromptState.suggestion = suggestionText;
    watchNextPromptDraft(editor);
    watchNextPromptGhostResize(ghost, editor, anchorParent);
    nextPromptState.metrics.shownCount += 1;
    try {
      const guardRoot = typeof window !== 'undefined' ? window : globalThis;
      if (guardRoot && guardRoot.__agLastTabPredictAccept) {
        guardRoot.__agLastTabPredictAccept = null;
      }
    } catch { }
  }

  function readElementSessionId(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    for (const attr of ['data-cascade-id', 'data-session-id', 'data-conversation-id', 'data-subagent-id']) {
      const v = String(el.getAttribute(attr) || '').trim();
      if (v) return v;
    }
    return '';
  }

  function readElementProjectKey(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    for (const attr of ['data-workspace-path', 'data-project-path', 'data-workspace-uri', 'data-project-id']) {
      const v = String(el.getAttribute(attr) || '').trim();
      if (v) return v;
    }
    return '';
  }

  function resolveComposerSessionScope(editorOrComposer = null, explicitRouteId = null) {
    const targetNode = editorOrComposer || (typeof document !== 'undefined' ? document.activeElement : null);
    const subagentRoot = targetNode?.closest?.('[data-testid="side-question-tab-conversation"], [data-subagent-id], [data-testid*="subagent"]') || null;
    const convRoot = subagentRoot
      || targetNode?.closest?.('[data-testid="conversation-view"], [data-cascade-id], [data-session-id], [data-conversation-id]')
      || null;
    const idHost = targetNode?.closest?.('[data-cascade-id], [data-session-id], [data-conversation-id], [data-subagent-id]') || convRoot;
    const rawDomSessionId = readElementSessionId(idHost);
    const domSessionId = isValidSplitSlotRouteId(rawDomSessionId) ? rawDomSessionId : '';
    const projHost = targetNode?.closest?.('[data-workspace-path], [data-project-path], [data-workspace-uri], [data-project-id]') || convRoot;
    const domProjectKey = readElementProjectKey(projHost);
    const fallbackProjectKey = String(
      state.projectKey
      || state.workspacePath
      || state.scan?.workspacePath
      || state.scan?.projectPath
      || state.sessionTimeline?.workspacePath
      || ''
    ).trim();

    const isSubagent = Boolean(subagentRoot);
    const slotCtx = !isSubagent ? resolveViewSlotContext(convRoot) : {
      views: [],
      routeInfo: parseSplitPaneRouteInfo(),
      slotIndex: -1,
      slotRouteId: '',
      hasExplicitBlankSlot: false
    };
    const cleanExplicit = normalizeSingleRouteForNextPrompt(explicitRouteId, slotCtx.routeInfo);
    const slotRouteId = slotCtx.slotRouteId || '';
    let routeId = null;
    if (domSessionId) {
      routeId = domSessionId;
    } else if (isSubagent) {
      routeId = null;
    } else if (slotRouteId) {
      routeId = slotRouteId;
    } else if (slotCtx.hasExplicitBlankSlot) {
      routeId = null;
    } else if (cleanExplicit && (slotCtx.views.length <= 1 || !slotCtx.routeInfo.isSplit)) {
      routeId = cleanExplicit;
    } else if (slotCtx.views.length <= 1) {
      routeId = resolveFocusedTargetRouteId(cleanExplicit || state.route || null);
    } else {
      routeId = null;
    }

    const projectKey = domProjectKey || (isSubagent ? '' : fallbackProjectKey);
    const projNorm = projectKey.replace(/[\\/]+$/, '').toLowerCase();
    const scopeKey = routeId
      ? `session|${projNorm}|${routeId.toLowerCase()}`
      : `new|${projNorm}|${isSubagent ? 'sub' : 'main'}|slot:${slotCtx.slotIndex}`;

    return {
      convRoot,
      isSubagent,
      domSessionId,
      slotRouteId,
      slotIndex: slotCtx.slotIndex,
      routeId,
      projectKey,
      scopeKey
    };
  }

  const NEXT_PROMPT_SEMANTIC_TURN_SELECTOR = '[data-testid="user-message"], [data-testid="user-input-step"], [data-testid="agent-response"], [data-testid="assistant-message"], [data-bubble-side], [data-message-author-role]';
  const NEXT_PROMPT_EXCLUDED_CONTAINER_SELECTOR = '#ag-context-meter, .ag-cm-turn-footer, .surface-composer, [data-testid="conversation-navigator-turn"]';
  const NEXT_PROMPT_PURE_TIMESTAMP_RE = /^(?:刚刚|just now|\d+\s*(?:秒|分钟|小时|天|s|sec|secs|m|min|mins|h|hr|hrs|d)s?\s*(?:前|ago))$/i;
  const NEXT_PROMPT_SR_PREFIX_RE = /^(?:You said|Agent said|您说|助手说)\s*/i;
  const NEXT_PROMPT_THOUGHT_PREFIX_RE = /^(?:Thought for \d+(?:\.\d+)?s|Worked for \d+(?:\.\d+)?(?:s|m|ms)?)\s*/i;
  const NEXT_PROMPT_THOUGHT_ONLY_RE = /^(?:Thought for \d+(?:\.\d+)?s|Worked for \d+(?:\.\d+)?(?:s|m|ms)?)$/i;
  const NEXT_PROMPT_NOISE_BUTTON_RE = /^(?:Thought for \d+(?:\.\d+)?s|Worked for \d+(?:\.\d+)?(?:s|m|ms)?|思考了?\s*\d+[\d.\s秒分]*|已思考|展开|收起|折叠|Collapse|Expand|Copy|复制|Show more|Show less)$/i;

  function resolveTurnMessageRole(node) {
    if (!node || typeof node.getAttribute !== 'function') return '';
    const testId = String(node.getAttribute('data-testid') || '').trim().toLowerCase();
    const side = String(node.getAttribute('data-bubble-side') || node.getAttribute('data-message-author-role') || '').trim().toLowerCase();
    if (testId === 'user-message' || testId === 'user-input-step' || side === 'right' || side === 'user') {
      return 'user';
    }
    if (testId === 'agent-response' || testId === 'assistant-message' || side === 'left' || side === 'assistant' || side === 'model') {
      return 'assistant';
    }
    return '';
  }

  function isTurnNoiseSubtree(el) {
    if (!el || typeof el !== 'object') return false;
    const id = String(el.id || el.getAttribute?.('id') || '');
    if (id === 'ag-context-meter') return true;
    const cls = String(el.className || el.getAttribute?.('class') || '');
    if (
      el.classList?.contains?.('ag-cm-turn-footer')
      || el.classList?.contains?.('surface-composer')
      || /\bag-cm-turn-footer\b|\bsurface-composer\b|\bag-cb-collapse\b|\bag-cb-toggle\b|\bag-code-collapse\b/.test(cls)
    ) {
      return true;
    }
    const testId = String(el.getAttribute?.('data-testid') || '').toLowerCase();
    if (
      testId === 'cascade-system-message-toolbar'
      || testId === 'worked-for-collapsible'
      || testId === 'conversation-navigator-turn'
      || testId.includes('thought')
    ) {
      return true;
    }
    if (el.getAttribute?.('data-ag-cb-toggle') != null || el.getAttribute?.('data-ag-code-collapse') != null) {
      return true;
    }
    const tag = String(el.tagName || '').toUpperCase();
    const ownTrimmed = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (tag === 'BUTTON' && (!ownTrimmed || NEXT_PROMPT_NOISE_BUTTON_RE.test(ownTrimmed))) {
      return true;
    }
    if (ownTrimmed && NEXT_PROMPT_THOUGHT_ONLY_RE.test(ownTrimmed)) {
      return true;
    }
    return false;
  }

  function extractCleanTurnMessageText(node, role = '') {
    if (!node) return '';
    const collectText = (cur, isRoot) => {
      if (!cur) return '';
      if (cur.nodeType === 3) {
        return String(cur.nodeValue ?? cur.textContent ?? '');
      }
      if (!isRoot && isTurnNoiseSubtree(cur)) {
        return '';
      }
      const childNodes = cur.childNodes && cur.childNodes.length > 0 ? Array.from(cur.childNodes) : null;
      if (childNodes) {
        const parts = [];
        for (const ch of childNodes) {
          const piece = collectText(ch, false);
          if (piece && piece.trim()) parts.push(piece);
        }
        return parts.join(' ');
      }
      const elemChildren = cur.children && cur.children.length > 0 ? Array.from(cur.children) : null;
      if (elemChildren) {
        const keptParts = [];
        const noiseParts = [];
        for (const ch of elemChildren) {
          if (isTurnNoiseSubtree(ch)) {
            const nt = String(ch.textContent || '').trim();
            if (nt) noiseParts.push(nt);
          } else {
            const kt = collectText(ch, false);
            if (kt && kt.trim()) keptParts.push(kt);
          }
        }
        const rawCur = String(cur.textContent || '');
        if (!rawCur.trim()) {
          return keptParts.join(' ');
        }
        let cleanedRaw = rawCur;
        for (const nt of noiseParts) {
          cleanedRaw = cleanedRaw.replace(nt, ' ');
        }
        if (keptParts.length > 0) {
          const keptJoin = keptParts.join(' ').trim();
          const normClean = cleanedRaw.replace(/\s+/g, ' ').trim();
          if (!normClean) return keptJoin;
          if (!normClean.includes(keptJoin)) {
            return `${cleanedRaw} ${keptJoin}`;
          }
        }
        return cleanedRaw;
      }
      return String(cur.textContent || '');
    };

    let text = collectText(node, true).replace(/\s+/g, ' ').trim();
    if (!text) return '';
    for (let pass = 0; pass < 3; pass++) {
      const before = text;
      text = text.replace(NEXT_PROMPT_SR_PREFIX_RE, '').trim();
      text = text.replace(NEXT_PROMPT_THOUGHT_PREFIX_RE, '').trim();
      if (text === before) break;
    }
    if (!text || NEXT_PROMPT_PURE_TIMESTAMP_RE.test(text)) return '';
    const maxLen = role === 'user' ? 1500 : 1500;
    return text.slice(0, maxLen).trim();
  }

  function extractTurnsFromVisibleConversationDom(opts = {}) {
    try {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return [];
      const anchorNode = opts?.editorEl || opts?.composerEl || null;
      const requestedRouteId = typeof opts?.routeId === 'string' ? opts.routeId.trim() : '';
      let convRoot = null;
      let isSubagentContainer = false;

      if (anchorNode) {
        const subRoot = anchorNode.closest?.('[data-testid="side-question-tab-conversation"], [data-subagent-id], [data-testid*="subagent"]') || null;
        convRoot = subRoot
          || anchorNode.closest?.('[data-testid="conversation-view"], [data-cascade-id], [data-session-id], [data-conversation-id]')
          || null;
        isSubagentContainer = Boolean(subRoot);
        if (!convRoot) return [];
        const rawRootId = readElementSessionId(convRoot);
        const rootId = isValidSplitSlotRouteId(rawRootId)
          ? rawRootId
          : (!isSubagentContainer ? resolveViewSlotContext(convRoot).slotRouteId : '');
        if (requestedRouteId && rootId && !sameRouteId(rootId, requestedRouteId)) {
          return [];
        }
      } else {
        const views = listPrimaryConversationViews();
        const routeInfo = parseSplitPaneRouteInfo();
        const normRequested = normalizeSingleRouteForNextPrompt(requestedRouteId, routeInfo);
        if (normRequested) {
          convRoot = views.find(v => {
            const vid = readElementSessionId(v);
            if (vid && isValidSplitSlotRouteId(vid)) return sameRouteId(vid, normRequested);
            const slotId = resolveViewSlotContext(v, views, routeInfo).slotRouteId;
            return slotId && sameRouteId(slotId, normRequested);
          }) || null;
          if (!convRoot && views.length === 1) {
            const soleId = readElementSessionId(views[0]);
            if (!soleId || sameRouteId(soleId, normRequested)) convRoot = views[0];
          }
        } else if (views.length === 1) {
          convRoot = views[0];
        } else if (routeInfo.focusedSlotIndex >= 0 && routeInfo.focusedSlotIndex < views.length) {
          convRoot = views[routeInfo.focusedSlotIndex];
        }
        if (!convRoot) return [];
      }

      if (!convRoot || typeof convRoot.querySelectorAll !== 'function') return [];

      const rawSemanticNodes = convRoot.querySelectorAll(NEXT_PROMPT_SEMANTIC_TURN_SELECTOR) || [];
      const TAIL_NODE_WINDOW = 20;
      const tailCandidatesRev = [];
      for (let i = rawSemanticNodes.length - 1; i >= 0 && tailCandidatesRev.length < TAIL_NODE_WINDOW; i -= 1) {
        const n = rawSemanticNodes[i];
        if (!n) continue;
        if (n.closest?.(NEXT_PROMPT_EXCLUDED_CONTAINER_SELECTOR)) continue;
        if (!isSubagentContainer && n.closest?.('[data-testid="side-question-tab-conversation"]')) continue;
        if (!resolveTurnMessageRole(n)) continue;
        tailCandidatesRev.push(n);
      }

      if (tailCandidatesRev.length > 0) {
        const tailCandidates = tailCandidatesRev.reverse();
        const matchedSet = new Set(tailCandidates);
        const topLevelNodes = tailCandidates.filter(n => {
          let parent = n.parentElement;
          while (parent && parent !== convRoot) {
            if (matchedSet.has(parent)) return false;
            parent = parent.parentElement;
          }
          return true;
        });

        const out = [];
        for (const n of topLevelNodes) {
          const role = resolveTurnMessageRole(n);
          if (!role) continue;
          const text = extractCleanTurnMessageText(n, role);
          if (!text || text.length < 1) continue;
          if (out.length > 0 && out[out.length - 1].role === role) {
            out[out.length - 1].text = `${out[out.length - 1].text}\n${text}`.slice(-1500);
          } else {
            out.push({ role, sourceType: role, text, status: 'completed' });
          }
        }
        return out.slice(-6);
      }

      const toolbars = Array.from(convRoot.querySelectorAll('[data-testid="cascade-system-message-toolbar"]') || [])
        .filter(tb => tb && !tb.closest?.('#ag-context-meter') && (isSubagentContainer || !tb.closest?.('[data-testid="side-question-tab-conversation"]')));
      if (toolbars.length > 0) {
        const lastTb = toolbars[toolbars.length - 1];
        const toolbarBlock = lastTb.closest?.('fieldset, [data-message-id], [data-step-index], article, section') || lastTb.parentElement?.parentElement || lastTb.parentElement;
        const isFieldsetShell = String(toolbarBlock?.tagName || '').toUpperCase() === 'FIELDSET';
        const blockCleanTxt = extractCleanTurnMessageText(toolbarBlock, 'assistant');
        let aTxt = (!isFieldsetShell && blockCleanTxt) ? blockCleanTxt : '';
        let uTxt = '';

        let prev = toolbarBlock?.previousElementSibling || null;
        for (let step = 0; step < 8 && prev && (!aTxt || !uTxt); step++) {
          if (prev.closest?.(NEXT_PROMPT_EXCLUDED_CONTAINER_SELECTOR) || isTurnNoiseSubtree(prev)) {
            prev = prev.previousElementSibling || null;
            continue;
          }
          if (prev.querySelector?.('[data-testid="cascade-system-message-toolbar"]')) {
            break;
          }
          const explicitRole = resolveTurnMessageRole(prev);
          if (explicitRole === 'assistant') {
            if (!aTxt) aTxt = extractCleanTurnMessageText(prev, 'assistant');
          } else if (explicitRole === 'user') {
            if (!uTxt) uTxt = extractCleanTurnMessageText(prev, 'user');
          } else {
            const candidate = extractCleanTurnMessageText(prev, aTxt ? 'user' : 'assistant');
            if (candidate) {
              if (!aTxt) aTxt = candidate;
              else if (!uTxt) uTxt = candidate;
            }
          }
          prev = prev.previousElementSibling || null;
        }
        const fallbackOut = [];
        if (uTxt) fallbackOut.push({ role: 'user', sourceType: 'user', text: uTxt, status: 'completed' });
        if (aTxt) fallbackOut.push({ role: 'assistant', sourceType: 'assistant', text: aTxt, status: 'completed' });
        if (fallbackOut.length > 0) return fallbackOut;
      }
      return [];
    } catch {
      return [];
    }
  }

  function doesGlobalSessionDataMatchScope(scope, recordId = '') {
    if (!scope || !scope.routeId) return false;
    if (scope.isSubagent && !scope.domSessionId) return false;
    const cleanRecId = String(recordId || '').trim();
    if (cleanRecId) {
      return sameRouteId(cleanRecId, scope.routeId);
    }
    const focusedGlobalRoute = resolveFocusedTargetRouteId(state.route || null);
    return Boolean(focusedGlobalRoute && sameRouteId(focusedGlobalRoute, scope.routeId));
  }

  function extractRecentTurnsFromActiveSession(opts = {}) {
    const scope = resolveComposerSessionScope(opts?.editorEl || opts?.composerEl || null, opts?.routeId || null);
    const tlId = String(
      state.sessionTimeline?.cascadeId
      || state.sessionTimeline?.conversationId
      || state.sessionTimeline?.sessionId
      || ''
    ).trim();
    const canUseTimeline = doesGlobalSessionDataMatchScope(scope, tlId);

    if (canUseTimeline) {
      const recentTlTurns = Array.isArray(state.sessionTimeline?.recentConversationTurns)
        ? state.sessionTimeline.recentConversationTurns
        : [];
      if (recentTlTurns.length > 0 && recentTlTurns.some(tr => tr && tr.role === 'assistant' && tr.text)) {
        return recentTlTurns.slice(-8);
      }
      const rawSteps = Array.isArray(state.sessionTimeline?.rawSteps) ? state.sessionTimeline.rawSteps : [];
      if (rawSteps.length > 0) {
        const collectStepText = (val, out, depth = 0) => {
          if (val === null || val === undefined || depth > 6) return;
          if (typeof val === 'string') {
            if (val.trim()) out.push(val.trim());
            return;
          }
          if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i += 1) collectStepText(val[i], out, depth + 1);
            return;
          }
          if (typeof val !== 'object') return;
          const kind = String(val.type || val.kind || '').trim().toLowerCase();
          if (val.thought === true || kind === 'thinking' || kind === 'thought' || kind === 'reasoning') return;
          if (val.item && typeof val.item === 'object') {
            collectStepText(val.item.value ?? val.item.text ?? val.item, out, depth + 1);
          }
          if (typeof val.text === 'string' && val.text.trim()) out.push(val.text.trim());
          if (typeof val.markdown === 'string' && val.markdown.trim() && val.markdown.trim() !== String(val.text || '').trim()) out.push(val.markdown.trim());
          if (val.content !== undefined && val.content !== val) collectStepText(val.content, out, depth + 1);
          if (Array.isArray(val.parts)) collectStepText(val.parts, out, depth + 1);
          if (Array.isArray(val.items)) collectStepText(val.items, out, depth + 1);
        };
        const readItemsText = (val) => {
          if (val === null || val === undefined) return '';
          const acc = [];
          collectStepText(val, acc, 0);
          return acc.join(' ').replace(/\s+/g, ' ').trim();
        };
        const MAX_RECENT_TURNS = 8;
        const reversedTurns = [];
        let openAssistant = null;
        const finalizeToolSummary = (pendingRev) => pendingRev.slice().reverse().join(' | ').slice(0, 320);
        const flushOpenAssistant = () => {
          if (!openAssistant) return;
          if (!openAssistant.toolsLocked && openAssistant.pendingToolsRev.length > 0) {
            openAssistant.toolSummary = finalizeToolSummary(openAssistant.pendingToolsRev);
            openAssistant.toolsLocked = true;
            openAssistant.pendingToolsRev.length = 0;
          }
          reversedTurns.push({
            role: 'assistant',
            sourceType: 'assistant',
            text: openAssistant.textPartsRev.reverse().join('\n').trim(),
            status: openAssistant.status,
            ...(openAssistant.toolSummary ? { toolSummary: openAssistant.toolSummary } : {})
          });
          openAssistant = null;
        };
        for (let idx = rawSteps.length - 1; idx >= 0; idx -= 1) {
          const st = rawSteps[idx];
          if (!st || typeof st !== 'object') continue;
          const normType = String(st.type || '').trim().toUpperCase().replace(/^CORTEX_STEP_TYPE_/, '');
          const uTxt = (typeof st.userInput?.userResponse === 'string' && st.userInput.userResponse.trim())
            ? st.userInput.userResponse.trim()
            : ((st.userInput ? (readItemsText(st.userInput.items) || readItemsText(st.userInput.parts)) : '')
              || (normType === 'USER_INPUT' ? (readItemsText(st.items) || readItemsText(st.parts) || readItemsText(st.content)) : ''));
          if (uTxt) {
            flushOpenAssistant();
            if (reversedTurns.length >= MAX_RECENT_TURNS) break;
            reversedTurns.push({ role: 'user', sourceType: 'user', text: uTxt, status: 'completed' });
            if (reversedTurns.length >= MAX_RECENT_TURNS) break;
            continue;
          }
          if (normType === 'TOOL_RESULT' || normType === 'TOOL_CALL') {
            if (openAssistant && !openAssistant.toolsLocked && openAssistant.pendingToolsRev.length < 3) {
              const toolTxt = readItemsText(st.content ?? st.output ?? st.items);
              if (toolTxt) openAssistant.pendingToolsRev.push(toolTxt.slice(0, 120));
            }
            continue;
          }
          const aTxt = (typeof st.plannerResponse?.modifiedResponse === 'string' && st.plannerResponse.modifiedResponse.trim())
            ? st.plannerResponse.modifiedResponse.trim()
            : ((typeof st.plannerResponse?.response === 'string' && st.plannerResponse.response.trim())
              ? st.plannerResponse.response.trim()
              : ((st.plannerResponse ? (readItemsText(st.plannerResponse.items) || readItemsText(st.plannerResponse.parts)) : '')
                || ((normType === 'PLANNER_RESPONSE' || normType === 'ASSISTANT' || st.role === 'assistant')
                  ? (readItemsText(st.items) || readItemsText(st.parts) || readItemsText(st.content))
                  : '')));
          if (aTxt) {
            if (openAssistant) {
              if (!openAssistant.toolsLocked && openAssistant.pendingToolsRev.length > 0) {
                openAssistant.toolSummary = finalizeToolSummary(openAssistant.pendingToolsRev);
                openAssistant.toolsLocked = true;
                openAssistant.pendingToolsRev.length = 0;
              }
              openAssistant.textPartsRev.push(aTxt);
            } else {
              const normStatus = String(st.status || st.metadata?.status || '').trim().toUpperCase().replace(/^CORTEX_STEP_STATUS_/, '');
              const stStatus = (normStatus === 'RUNNING' || normStatus === 'GENERATING' || normStatus === 'STREAMING' || normStatus === 'PENDING' || normStatus === 'WAITING')
                ? 'streaming'
                : ((normStatus === 'ERROR' || normStatus === 'FAILED' || st.error) ? 'error' : 'completed');
              openAssistant = {
                textPartsRev: [aTxt],
                status: stStatus,
                toolSummary: '',
                pendingToolsRev: [],
                toolsLocked: false
              };
            }
          }
        }
        flushOpenAssistant();
        if (reversedTurns.length > 0) {
          if (reversedTurns.length > MAX_RECENT_TURNS) reversedTurns.length = MAX_RECENT_TURNS;
          return reversedTurns.reverse();
        }
      }
      const timelineTurns = Array.isArray(state.sessionTimeline?.turns) && state.sessionTimeline.turns.length > 0
        ? state.sessionTimeline.turns
        : (Array.isArray(state.timelineData?.turns) ? state.timelineData.turns : []);
      if (timelineTurns.length > 0) {
        const mapped = timelineTurns.slice(-8).map(tr => ({
          role: tr.role || (tr.isAssistant ? 'assistant' : 'user'),
          sourceType: tr.sourceType || (tr.isAssistant ? 'assistant' : 'user'),
          text: tr.text || tr.promptText || tr.responseText || tr.summary || '',
          status: tr.status || 'completed',
          toolSummary: tr.toolSummary || '',
          verificationEvidence: tr.verificationEvidence || ''
        })).filter(tr => tr.text || tr.toolSummary || tr.verificationEvidence);
        if (mapped.some(tr => tr.role === 'assistant')) return mapped;
      }
    }

    const domTurns = extractTurnsFromVisibleConversationDom({
      editorEl: opts?.editorEl || null,
      composerEl: opts?.composerEl || null,
      routeId: scope.routeId || ''
    });
    if (domTurns.length > 0) return domTurns;

    const latestId = String(
      state.latest?.cascadeId
      || state.latest?.conversationId
      || state.latest?.sessionId
      || ''
    ).trim();
    if (!doesGlobalSessionDataMatchScope(scope, latestId)) {
      return [];
    }
    const out = [];
    if (state.latest?.promptText) out.push({ role: 'user', sourceType: 'user', text: state.latest.promptText, status: 'completed' });
    if (state.latest?.responseText || state.latest?.lastText) {
      out.push({
        role: 'assistant',
        sourceType: 'assistant',
        text: state.latest.responseText || state.latest.lastText || '',
        status: state.latest?.isStreaming ? 'streaming' : (state.latest?.error ? 'error' : 'completed')
      });
    }
    return out;
  }

  function recordPendingWakePrediction(routeId, opts = {}) {
    bindNextPromptComposerListeners();
    const cleanRoute = normalizeSingleRouteForNextPrompt(routeId)
      || String(routeId || state.route || '').trim()
      || null;
    const key = String(cleanRoute || '__default__').toLowerCase();
    const entry = {
      routeId: cleanRoute,
      turnKey: opts.turnKey || null,
      turns: Array.isArray(opts.turns) ? opts.turns.slice(-8) : undefined,
      taskMarkdown: opts.taskMarkdown,
      model: opts.model,
      language: opts.language,
      accountKey: opts.accountKey || opts.accountScopeKey || opts.accountEmail || '',
      source: opts.source || 'deferred-wake',
      at: Date.now()
    };
    if (nextPromptState.pendingWakeByRoute.has(key)) {
      nextPromptState.pendingWakeByRoute.delete(key);
    }
    nextPromptState.pendingWakeByRoute.set(key, entry);
    while (nextPromptState.pendingWakeByRoute.size > 16) {
      const oldestKey = nextPromptState.pendingWakeByRoute.keys().next().value;
      if (oldestKey === undefined) break;
      nextPromptState.pendingWakeByRoute.delete(oldestKey);
    }
    nextPromptState.pendingWakePrediction = entry;
    return entry;
  }

  function clearPendingWakePrediction(routeId = null) {
    if (!routeId) {
      nextPromptState.pendingWakeByRoute.clear();
      nextPromptState.pendingWakePrediction = null;
      return;
    }
    const key = String(routeId).trim().toLowerCase();
    nextPromptState.pendingWakeByRoute.delete(key);
    nextPromptState.pendingWakeByRoute.delete('__default__');
    const remaining = Array.from(nextPromptState.pendingWakeByRoute.values());
    nextPromptState.pendingWakePrediction = remaining.length > 0 ? remaining[remaining.length - 1] : null;
  }

  function maybeFlushPendingWakePrediction(candidateComposer = null) {
    if ((typeof state !== 'undefined' && state?.disposed) || !nextPromptEnabled) return false;
    if (!nextPromptState.pendingWakeByRoute || nextPromptState.pendingWakeByRoute.size === 0) return false;
    if (isNextPromptWindowHiddenOrMinimized()) return false;
    if (nextPromptState.inFlight) return false;

    const activeEl = getNextPromptDeepActiveElement()
      || (typeof document !== 'undefined' ? document.activeElement : null);
    const focusedComp = candidateComposer
      || (activeEl && activeEl !== document?.body && activeEl !== document?.documentElement
        ? activeEl.closest?.('.surface-composer')
        : null);
    if (!focusedComp || focusedComp.isConnected === false) return false;
    if (focusedComp.closest?.('#ag-context-meter, [role="dialog"], .settings-modal-container')) return false;
    if (isInlineConversationToolCardInput(focusedComp)) return false;

    const editor = resolveComposerEditorEl(focusedComp);
    if (!editor || editor.isConnected === false || editor.disabled || editor.getAttribute?.('aria-disabled') === 'true') {
      return false;
    }
    if (nextPromptState.isComposing || getNextPromptVoice()?.active(editor)) return false;
    if (readEditorDraftText(editor).trim() !== '') return false;

    const scope = resolveComposerSessionScope(editor || focusedComp, null);
    const scopeRoute = scope?.routeId || resolveFocusedTargetRouteId(state.route || null) || '';
    const routeKey = scopeRoute ? String(scopeRoute).trim().toLowerCase() : '';
    const matched = (routeKey && nextPromptState.pendingWakeByRoute.get(routeKey))
      || nextPromptState.pendingWakeByRoute.get('__default__')
      || null;
    if (!matched) return false;
    if (matched.routeId && scopeRoute && !sameRouteId(matched.routeId, scopeRoute)) {
      return false;
    }

    clearPendingWakePrediction(matched.routeId || scopeRoute);
    const replayOpts = {
      routeId: scopeRoute || matched.routeId || undefined,
      composer: focusedComp,
      ...(matched.turnKey ? { turnKey: matched.turnKey } : {}),
      ...(Array.isArray(matched.turns) ? { turns: matched.turns } : {}),
      ...(matched.taskMarkdown !== undefined ? { taskMarkdown: matched.taskMarkdown } : {}),
      ...(matched.model ? { model: matched.model } : {}),
      ...(matched.language ? { language: matched.language } : {}),
      ...(matched.accountKey ? { accountKey: matched.accountKey } : {}),
      source: 'wake-focus'
    };
    void maybeRequestNextPromptPrediction(replayOpts);
    return true;
  }

  function bindNextPromptComposerListeners() {
    if (unbindNextPromptListeners) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const onCompStart = (e) => {
      const comp = e.target?.closest?.('.surface-composer');
      if (comp) {
        nextPromptState.composerEl = comp;
        nextPromptState.editorEl = resolveComposerEditorEl(comp);
        nextPromptState.isComposing = true;
        dismissNextPromptSuggestion(true, { keepComposing: true });
      }
    };
    const onCompEnd = (e) => {
      if (e.target?.closest?.('.surface-composer')) {
        nextPromptState.isComposing = false;
      }
    };
    const onInput = (e) => {
      const comp = e.target?.closest?.('.surface-composer');
      if (!comp || comp.closest?.('#ag-context-meter')) return;
      const editor = resolveComposerEditorEl(comp);
      if (!editor) return;
      if (readEditorDraftText(editor).trim() !== '') {
        dismissNextPromptSuggestion(true);
      } else if (!nextPromptState.suggestion) {
        toggleHostNativePlaceholderNodes(editor.parentElement || comp, editor, false, { forceRestore: true });
      }
    };
    const onFocusOut = (e) => {
      const nextTarget = e.relatedTarget;
      const curComp = nextPromptState.composerEl || e.target?.closest?.('.surface-composer') || null;
      if (nextPromptState.isComposing && (!nextTarget || !curComp || !curComp.contains?.(nextTarget))) {
        nextPromptState.isComposing = false;
      }
      if (!nextPromptState.suggestion || !nextPromptState.composerEl) return;
      if (!nextTarget || nextTarget === document.body || nextTarget === document.documentElement) return;
      if (nextPromptState.composerEl.contains?.(nextTarget)) return;
      const nextComp = nextTarget.closest?.('.surface-composer');
      const shouldHide = Boolean(
        (nextComp && nextComp !== nextPromptState.composerEl)
        || isOtherEditableInputEl(nextTarget, nextPromptState.editorEl)
        || isInsideBlockingOverlayEl(nextTarget)
      );
      if (!shouldHide) return;
      if (nextPromptState.ghostEl) nextPromptState.ghostEl.hidden = true;
      disconnectNextPromptGhostResizeObserver();
      if (nextPromptState.anchorHostEl) {
        nextPromptState.anchorHostEl.classList?.remove?.('ag-np-has-suggestion');
        toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, nextPromptState.editorEl, false);
      }
    };
    const onFocusIn = (e) => {
      const comp = e.target?.closest?.('.surface-composer');
      if (nextPromptState.isComposing) {
        const remountedOrSwitched = Boolean(
          !comp
          || (nextPromptState.composerEl && comp !== nextPromptState.composerEl)
          || (nextPromptState.editorEl && nextPromptState.editorEl.isConnected === false)
        );
        if (remountedOrSwitched) nextPromptState.isComposing = false;
      }
      if (!nextPromptState.suggestion || !nextPromptState.composerEl) {
        if (comp) maybeFlushPendingWakePrediction(comp);
        return;
      }
      if (comp && comp === nextPromptState.composerEl) {
        const editor = resolveComposerEditorEl(comp);
        if (editor && readEditorDraftText(editor).trim() === '' && nextPromptState.ghostEl) {
          const hostAnchor = nextPromptState.anchorHostEl || editor.parentElement || comp;
          syncInlineGhostGeometry(nextPromptState.ghostEl, editor, hostAnchor);
          nextPromptState.ghostEl.hidden = false;
          watchNextPromptGhostResize(nextPromptState.ghostEl, editor, hostAnchor);
          if (nextPromptState.anchorHostEl) {
            nextPromptState.anchorHostEl.classList?.add?.('ag-np-has-suggestion');
            toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, editor, true);
          }
        }
        return;
      }
      const shouldHide = Boolean(
        (comp && comp !== nextPromptState.composerEl)
        || isOtherEditableInputEl(e.target, nextPromptState.editorEl)
        || isInsideBlockingOverlayEl(e.target)
      );
      if (shouldHide && nextPromptState.ghostEl) {
        nextPromptState.ghostEl.hidden = true;
        disconnectNextPromptGhostResizeObserver();
        if (nextPromptState.anchorHostEl) {
          nextPromptState.anchorHostEl.classList?.remove?.('ag-np-has-suggestion');
          toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, nextPromptState.editorEl, false);
        }
      }
      if (comp) maybeFlushPendingWakePrediction(comp);
    };
    const onKeyResume = (e) => getNextPromptVoice()?.resume(e.target);
    const onBeforeInput = (e) => {
      onKeyResume(e);
      if (!nextPromptState.suggestion) return;
      const comp = e.target?.closest?.('.surface-composer');
      if (!comp || comp.closest?.('#ag-context-meter')) return;
      if (nextPromptState.composerEl && comp !== nextPromptState.composerEl) return;
      const inputType = String(e.inputType || '');
      const hasInsertedPayload = (typeof e.data === 'string' && e.data.length > 0)
        || inputType.startsWith('insert');
      if (hasInsertedPayload) {
        dismissNextPromptSuggestion(true);
      }
    };
    const onKeyDown = (e) => {
      onKeyResume(e);
      if (!nextPromptState.suggestion) return;
      const ghost = nextPromptState.ghostEl;
      if (!ghost || ghost.hidden) return;
      let comp = nextPromptState.composerEl;
      let editor = comp && comp.isConnected !== false ? resolveComposerEditorEl(comp) : null;
      if (!comp || comp.isConnected === false || !editor || editor.isConnected === false) {
        nextPromptState.isComposing = false;
        comp = findActiveVisibleComposer(nextPromptState.routeId || state.route || null);
        editor = comp ? resolveComposerEditorEl(comp) : null;
        if (comp && editor) {
          nextPromptState.composerEl = comp;
          nextPromptState.editorEl = editor;
        }
      }
      if (!comp || !editor || editor.isConnected === false) return;
      if (e.key === 'Escape') {
        if (!canSafelyInterceptGlobalKeyForNextPrompt(e, editor)) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        dismissNextPromptSuggestion(true);
        return;
      }
      const inIme = Boolean(e.isComposing || e.keyCode === 229 || nextPromptState.isComposing);
      const isDirectTypingKey = !e.ctrlKey && !e.metaKey && !e.altKey
        && ((typeof e.key === 'string' && e.key.length === 1) || e.key === 'Process' || inIme);
      if (isDirectTypingKey) {
        const evTarget = e.target;
        const targetInActiveComposer = Boolean(
          evTarget === editor
          || editor.contains?.(evTarget)
          || comp.contains?.(evTarget)
          || evTarget?.closest?.('.surface-composer') === comp
        );
        if (targetInActiveComposer) {
          dismissNextPromptSuggestion(true);
          return;
        }
      }
      if (e.key === 'Tab' && !e.repeat && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !inIme) {
        if (readEditorDraftText(editor).trim() !== '') return;
        if (!canSafelyInterceptGlobalKeyForNextPrompt(e, editor)) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        e.stopImmediatePropagation?.();
        try {
          editor.focus?.({ preventScroll: true });
          placeCaretAtEnd(editor);
        } catch { }
        beginAcceptNextPrompt(comp);
      }
    };
    const onVoicePress = (e) => {
      const composer = getNextPromptVoice()?.press(e.target);
      if (composer && composer === nextPromptState.composerEl) dismissNextPromptSuggestion(false);
    };
    const onClickSend = (e) => {
      const sendBtn = e.target?.closest?.('button[data-testid="send-button"]');
      if (sendBtn) getNextPromptVoice()?.resume(sendBtn);
      else onVoicePress(e);
      if (sendBtn && nextPromptState.metrics.lastAcceptedText) {
        nextPromptState.metrics.sentCount += 1;
        nextPromptState.metrics.lastAcceptedText = '';
      }
    };
    const onWindowOrVisibilityWake = () => {
      if (isNextPromptWindowHiddenOrMinimized()) return;
      if (nextPromptState.suggestion && nextPromptState.ghostEl && !nextPromptState.ghostEl.hidden) {
        scheduleNextPromptGhostGeometrySync();
      }
      maybeFlushPendingWakePrediction(null);
    };
    const winTarget = (typeof window !== 'undefined' && typeof window.addEventListener === 'function') ? window : null;
    const keyTarget = winTarget || document;
    document.addEventListener('compositionstart', onCompStart, true);
    document.addEventListener('compositionend', onCompEnd, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    keyTarget.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClickSend, true);
    document.addEventListener('pointerdown', onVoicePress, true);
    document.addEventListener('beforeinput', onBeforeInput, true);
    document.addEventListener('visibilitychange', onWindowOrVisibilityWake);
    winTarget?.addEventListener('focus', onWindowOrVisibilityWake);
    unbindNextPromptListeners = () => {
      activeDisposers.delete(unbindNextPromptListeners);
      unbindNextPromptListeners = null;
      try {
        document.removeEventListener('compositionstart', onCompStart, true);
        document.removeEventListener('compositionend', onCompEnd, true);
        document.removeEventListener('input', onInput, true);
        document.removeEventListener('focusout', onFocusOut, true);
        document.removeEventListener('focusin', onFocusIn, true);
        keyTarget.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('click', onClickSend, true);
        document.removeEventListener('pointerdown', onVoicePress, true);
        document.removeEventListener('beforeinput', onBeforeInput, true);
        document.removeEventListener('visibilitychange', onWindowOrVisibilityWake);
        winTarget?.removeEventListener?.('focus', onWindowOrVisibilityWake);
      } catch { }
    };
    activeDisposers.add(unbindNextPromptListeners);
  }

  async function maybeRequestNextPromptPrediction(opts = {}) {
    if (state.disposed) return { skipped: true, reason: 'disposed' };
    if (
      (opts.source === 'poll-final' || opts.source === 'scan-done')
      && opts.force !== true
      && typeof typingPredictorCtrl !== 'undefined'
      && typingPredictorCtrl
      && typeof typingPredictorCtrl.isEnabled === 'function'
      && typingPredictorCtrl.isEnabled()
    ) {
      return typingPredictorCtrl.notifyTurnCompleted({
        source: opts.source,
        requireFocus: false,
        forceShowWhenUnfocused: true,
        routeId: resolveFocusedTargetRouteId(opts.routeId || state.route || null),
        hasCompletedSessionActivity: Boolean(
          state.count > 0
          || (Array.isArray(state.sessionCalls) && state.sessionCalls.some(c => c && c.status === 'final'))
        ),
        turnHint: String(
          state.latest?.completedAtMs
          || state.latest?.turnId
          || state.sessionCalls?.at?.(-1)?.callId
          || state.count
          || ''
        )
      });
    }
    if (!nextPromptEnabled && opts.force !== true) return { skipped: true, reason: 'disabled' };
    const activePredictBackend = (typeof typingPredictionFxConfig !== 'undefined' && typingPredictionFxConfig && typeof typingPredictionFxConfig.predictBackend === 'string')
      ? typingPredictionFxConfig.predictBackend
      : 'host_account';
    if (activePredictBackend === 'local_only' && opts.force !== true) {
      return { ok: true, skipped: true, reason: 'local_only_mode' };
    }
    if (opts.force !== true && isNextPromptWindowHiddenOrMinimized()) {
      const deferredRoute = normalizeSingleRouteForNextPrompt(opts.routeId)
        || resolveFocusedTargetRouteId(opts.routeId || state.route || null)
        || opts.routeId
        || state.route
        || null;
      recordPendingWakePrediction(deferredRoute, opts);
      nextPromptState.lastDiagnostics = {
        at: Date.now(),
        routeId: deferredRoute,
        stage: 'deferred',
        reason: 'window_hidden_or_minimized'
      };
      recordNextPromptDiag({
        source: opts.source,
        routeId: deferredRoute,
        stage: 'deferred',
        reason: 'window_hidden_or_minimized'
      });
      return { skipped: true, deferred: true, reason: 'window_hidden_or_minimized' };
    }
    const initialRoute = resolveFocusedTargetRouteId(opts.routeId || state.route || null);
    const composer = opts.composer || findActiveVisibleComposer(initialRoute);
    if (!composer) return { skipped: true, reason: 'no_composer' };
    const editor = resolveComposerEditorEl(composer);
    const scope = resolveComposerSessionScope(editor || composer, opts.routeId || null);
    const routeId = scope.routeId || null;
    if (!routeId) return { skipped: true, reason: 'no_route' };
    if (opts.force !== true && isOtherSplitPaneActivelyDrafting(composer, routeId)) {
      recordPendingWakePrediction(routeId, opts);
      nextPromptState.lastDiagnostics = {
        at: Date.now(),
        routeId,
        stage: 'skipped',
        reason: 'other_pane_draft_active'
      };
      recordNextPromptDiag({
        source: opts.source,
        routeId,
        stage: 'skipped',
        reason: 'other_pane_draft_active'
      });
      return { skipped: true, reason: 'other_pane_draft_active' };
    }
    if (
      nextPromptState.isComposing
      && (
        (nextPromptState.routeId && !sameRouteId(nextPromptState.routeId, routeId))
        || (nextPromptState.editorEl && (nextPromptState.editorEl !== editor || nextPromptState.editorEl.isConnected === false))
        || (nextPromptState.composerEl && (nextPromptState.composerEl !== composer || nextPromptState.composerEl.isConnected === false))
      )
    ) {
      nextPromptState.isComposing = false;
    }
    if (nextPromptState.isComposing) return { skipped: true, reason: 'ime_composing' };
    if (!editor || editor.disabled || editor.getAttribute?.('aria-disabled') === 'true') {
      return { skipped: true, reason: 'editor_disabled' };
    }
    if (getNextPromptVoice()?.active(editor)) return { skipped: true, reason: 'voice_active' };
    if (readEditorDraftText(editor).trim() !== '') {
      dismissNextPromptSuggestion(true);
      return { skipped: true, reason: 'draft_non_empty' };
    }
    if (hasPendingHostApprovalOrQueue(composer)) {
      return { skipped: true, reason: 'busy_approval_or_queue' };
    }

    const turns = Array.isArray(opts.turns)
      ? opts.turns
      : extractRecentTurnsFromActiveSession({ editorEl: editor, composerEl: composer, routeId });
    const hasExplicitTurns = Array.isArray(opts.turns);
    const hasCompletedSessionActivity = Boolean(
      !hasExplicitTurns
      && doesGlobalSessionDataMatchScope(scope, '')
      && (state.count > 0 || (Array.isArray(state.sessionCalls) && state.sessionCalls.some(c => c && c.status === 'final')))
      && state.sessionCalls?.at?.(-1)?.status !== 'streaming'
    );
    if (!turns.length && !hasCompletedSessionActivity) {
      nextPromptState.lastDiagnostics = { at: Date.now(), routeId, stage: 'skipped', reason: 'no_turns' };
      return { skipped: true, reason: 'no_turns' };
    }
    if (turns.length > 0) {
      const lastTurn = turns[turns.length - 1];
      if (lastTurn.role !== 'assistant' || lastTurn.status === 'streaming' || lastTurn.status === 'error') {
        nextPromptState.lastDiagnostics = { at: Date.now(), routeId, stage: 'skipped', reason: 'turn_not_ready' };
        return { skipped: true, reason: 'turn_not_ready' };
      }
    }

    const lastCallId = state.sessionCalls?.at?.(-1)?.callId || '';
    const lastTurnTail = turns.length > 0 ? String(turns[turns.length - 1]?.text || '').slice(-60) : '';
    const activeAccountKey = resolveRendererActiveAccountKey(opts.accountKey || opts.accountScopeKey || opts.accountEmail || '');
    if (nextPromptState.activeAccountKey && nextPromptState.activeAccountKey !== activeAccountKey) {
      nextPromptState.attemptedTurnKeys.clear();
      nextPromptState._retriedTurnKeys?.clear?.();
    }
    nextPromptState.activeAccountKey = activeAccountKey;
    const turnKey = opts.turnKey || `${routeId}::${state.latest?.completedAtMs || state.latest?.turnId || lastCallId || lastTurnTail || state.count || turns.length}`;
    if (nextPromptState.attemptedTurnKeys.has(turnKey) && opts.force !== true) {
      return { skipped: true, reason: 'already_predicted_for_turn' };
    }

    const resolvedModel = opts.model || resolveNextPromptModelAlias();
    const resolvedLang = opts.language || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN');
    const contextSig = turns.length > 0
      ? buildRendererNextPromptSignature({
          turns,
          model: resolvedModel,
          lang: resolvedLang,
          taskMarkdown: opts.taskMarkdown,
          accountKey: activeAccountKey
        })
      : '';
    const canUseLru = Boolean(contextSig && opts.bypassCache !== true);

    clearPendingWakePrediction(routeId);

    if (canUseLru) {
      const cached = readRendererNextPromptLru(contextSig);
      if (cached && cached.suggestion) {
        addBoundedSetEntry(nextPromptState.attemptedTurnKeys, turnKey, NEXT_PROMPT_TURN_KEY_MAX);
        nextPromptState.routeId = routeId;
        nextPromptState.turnKey = turnKey;
        nextPromptState.model = cached.model || resolvedModel || null;
        nextPromptState.metrics.cacheHits += 1;
        nextPromptState.lastDiagnostics = {
          at: Date.now(),
          routeId,
          turnKey,
          stage: 'shown',
          model: nextPromptState.model,
          cacheHit: true,
          latencyMs: 0
        };
        renderNextPromptGhost(composer, cached.suggestion);
        recordNextPromptDiag({
          source: opts.source,
          routeId,
          stage: 'cache_hit',
          model: nextPromptState.model || '',
          latencyMs: 0,
          shown: Boolean(nextPromptState.ghostEl && !nextPromptState.ghostEl.hidden),
          suggestionChars: cached.suggestion.length
        });
        return {
          ok: true,
          abstained: false,
          suggestion: cached.suggestion,
          model: nextPromptState.model,
          cacheHit: true,
          requestCount: 0
        };
      }
    }

    recordNextPromptDiag({ source: opts.source, routeId, stage: 'requested' });
    addBoundedSetEntry(nextPromptState.attemptedTurnKeys, turnKey, NEXT_PROMPT_TURN_KEY_MAX);

    const reqSeq = ++nextPromptState.seq;
    const reqStartedAt = Date.now();
    nextPromptState.inFlight = true;
    nextPromptState.routeId = routeId;
    nextPromptState.turnKey = turnKey;
    nextPromptState.lastDiagnostics = { at: reqStartedAt, routeId, turnKey, stage: 'requested', turnsCount: turns.length };

    try {
      const payload = {
        cascadeId: routeId,
        turnId: turnKey,
        turns,
        ...(opts.taskMarkdown !== undefined ? { taskMarkdown: opts.taskMarkdown } : {}),
        ...(resolvedModel ? { model: opts.model || resolveNextPromptModelAlias() } : {}),
        allowWhenDisabled: opts.force === true
      };

      const dispatchTransportRequest = async () => {
        const ipcPredictFn = typeof window?.contextMeterAPI?.predictNextPrompt === 'function'
          ? () => window.contextMeterAPI.predictNextPrompt(payload)
          : null;
        const canUseLivePredict = Boolean(
          (typeof hasHostTransport === 'function' && hasHostTransport())
          || (typeof hasLiveHttpBridge === 'function' && hasLiveHttpBridge())
        );
        const preferLivePredict = canUseLivePredict && (
          !ipcPredictFn
          || (typeof shouldPreferLiveHost === 'function' && shouldPreferLiveHost(Boolean(ipcPredictFn), '/predict-next-prompt'))
        );
        const invokeLivePredict = async () => {
          if (typeof postLiveHttpEndpoint === 'function') {
            const out = await postLiveHttpEndpoint('/predict-next-prompt', payload);
            return (out && typeof out === 'object') ? out : { ok: false, error: 'empty_prediction_response' };
          }
          const live = typeof window !== 'undefined' ? window.__AGContextMeterLive : null;
          const url = typeof resolveLiveHttpUrl === 'function'
            ? resolveLiveHttpUrl('/predict-next-prompt')
            : (live?.port ? `http://127.0.0.1:${live.port}/predict-next-prompt` : '');
          if (!url) return { ok: false, error: 'LIVE_BRIDGE_UNAVAILABLE' };
          const headers = { 'Content-Type': 'application/json' };
          if (live?.token) headers['X-AG-Context-Token'] = live.token;
          const httpRes = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload)
          });
          return httpRes.ok ? await httpRes.json() : { ok: false, error: `HTTP ${httpRes.status}` };
        };
        if (preferLivePredict) {
          try {
            return await invokeLivePredict();
          } catch (liveErr) {
            if (ipcPredictFn) {
              try {
                return await ipcPredictFn();
              } catch (ipcErr) {
                return { ok: false, error: ipcErr?.message || liveErr?.message || 'prediction_request_failed' };
              }
            }
            return { ok: false, error: liveErr?.message || 'prediction_request_failed' };
          }
        }
        if (ipcPredictFn) {
          try {
            return await ipcPredictFn();
          } catch (ipcErr) {
            if (canUseLivePredict) {
              try {
                return await invokeLivePredict();
              } catch (liveErr) {
                return { ok: false, error: liveErr?.message || ipcErr?.message || 'prediction_request_failed' };
              }
            }
            return { ok: false, error: ipcErr?.message || 'prediction_request_failed' };
          }
        }
        if (canUseLivePredict) {
          try {
            return await invokeLivePredict();
          } catch (liveErr) {
            return { ok: false, error: liveErr?.message || 'prediction_request_failed' };
          }
        }
        return { ok: false, error: 'no_prediction_transport' };
      };

      let res = null;
      let singleFlightHit = false;
      if (contextSig && opts.bypassSingleFlight !== true && nextPromptInFlightBySig.has(contextSig)) {
        singleFlightHit = true;
        nextPromptState.metrics.singleFlightHits += 1;
        res = await nextPromptInFlightBySig.get(contextSig);
      } else {
        const reqPromise = dispatchTransportRequest();
        if (contextSig && opts.bypassSingleFlight !== true) {
          nextPromptInFlightBySig.set(contextSig, reqPromise);
        }
        try {
          res = await reqPromise;
        } finally {
          if (contextSig && nextPromptInFlightBySig.get(contextSig) === reqPromise) {
            nextPromptInFlightBySig.delete(contextSig);
          }
        }
      }

      if (state.disposed || reqSeq !== nextPromptState.seq || (!nextPromptEnabled && opts.force !== true)) {
        return { skipped: true, stale: true, reason: 'superseded_or_disposed' };
      }
      if (res?.cascadeId && !sameRouteId(res.cascadeId, routeId)) {
        dismissNextPromptSuggestion(false);
        return { skipped: true, stale: true, reason: 'response_route_mismatch' };
      }
      const inflightSug = String(res?.suggestion || '').trim();
      if (opts.force !== true && isNextPromptWindowHiddenOrMinimized()) {
        nextPromptState.inFlight = false;
        if (res?.ok && inflightSug && canUseLru) {
          writeRendererNextPromptLru(contextSig, { suggestion: inflightSug, model: res.model || null });
        }
        nextPromptState.attemptedTurnKeys.delete(turnKey);
        recordPendingWakePrediction(routeId, opts);
        return { skipped: true, deferred: true, stale: true, reason: 'window_hidden_or_minimized' };
      }
      if (opts.force !== true && isOtherSplitPaneActivelyDrafting(composer, routeId)) {
        nextPromptState.inFlight = false;
        if (res?.ok && inflightSug && canUseLru) {
          writeRendererNextPromptLru(contextSig, { suggestion: inflightSug, model: res.model || null });
        }
        nextPromptState.attemptedTurnKeys.delete(turnKey);
        recordPendingWakePrediction(routeId, opts);
        const curActiveEl = getNextPromptDeepActiveElement() || (typeof document !== 'undefined' ? document.activeElement : null);
        const curFocusedComp = curActiveEl?.closest?.('.surface-composer') || null;
        if (nextPromptState.ghostEl && !nextPromptState.ghostEl.hidden && (!curFocusedComp || nextPromptState.composerEl !== curFocusedComp)) {
          nextPromptState.ghostEl.hidden = true;
          disconnectNextPromptGhostResizeObserver();
        }
        return { skipped: true, stale: true, reason: 'other_pane_draft_active' };
      }
      const postScope = resolveComposerSessionScope(editor || composer, null);
      const activeElNow = typeof document !== 'undefined' ? document.activeElement : null;
      const activeComposerNow = activeElNow?.closest?.('.surface-composer') || null;
      const switchedComposer = Boolean(activeComposerNow && activeComposerNow !== composer);
      const focusMovedElsewhere = Boolean(
        activeElNow
        && activeElNow !== document.body
        && activeElNow !== editor
        && !composer.contains?.(activeElNow)
      );
      const activeScopeRoute = focusMovedElsewhere ? (resolveComposerSessionScope(activeElNow, null)?.routeId || '') : '';
      const normalizedStateRoute = resolveFocusedTargetRouteId(state.route || null);
      const hasBoundPaneRoute = Boolean(postScope.domSessionId || postScope.slotRouteId);
      if (
        switchedComposer
        || (postScope.routeId && !sameRouteId(postScope.routeId, routeId))
        || (normalizedStateRoute && !sameRouteId(normalizedStateRoute, routeId) && (!hasBoundPaneRoute || focusMovedElsewhere))
        || (focusMovedElsewhere && (!activeScopeRoute || !sameRouteId(activeScopeRoute, routeId)))
      ) {
        dismissNextPromptSuggestion(false);
        return { skipped: true, stale: true, reason: 'route_changed' };
      }
      const currentComp = (composer && composer.isConnected !== false) ? composer : findActiveVisibleComposer(routeId);
      const currentEditor = resolveComposerEditorEl(currentComp);
      if (!currentEditor || readEditorDraftText(currentEditor).trim() !== '' || getNextPromptVoice()?.active(currentEditor) || nextPromptState.isComposing || hasPendingHostApprovalOrQueue(currentComp)) {
        dismissNextPromptSuggestion(false);
        return { skipped: true, stale: true, reason: 'draft_changed_while_inflight' };
      }

      nextPromptState.inFlight = false;
      const sug = String(res?.suggestion || '').trim();
      if (!res?.ok || !sug) {
        const failReason = res?.reason || res?.error || 'empty';
        const isTransientMissing = failReason !== 'prediction_output_limit'
          && (failReason === 'missing_assistant_reply' || failReason === 'missing_real_user_turn' || !res?.ok);
        if (isTransientMissing && !nextPromptState._retriedTurnKeys?.has?.(turnKey)) {
          if (!nextPromptState._retriedTurnKeys) nextPromptState._retriedTurnKeys = new Set();
          addBoundedSetEntry(nextPromptState._retriedTurnKeys, turnKey, NEXT_PROMPT_TURN_KEY_MAX);
          nextPromptState.attemptedTurnKeys.delete(turnKey);
        }
        nextPromptState.lastDiagnostics = {
          at: Date.now(),
          routeId,
          turnKey,
          stage: res?.ok ? 'abstained' : 'failed',
          reason: failReason,
          turnsSource: res?.turnsSource || 'unknown',
          authRefreshed: Boolean(res?.authRefreshed),
          latencyMs: Date.now() - reqStartedAt
        };
        recordNextPromptDiag({ source: opts.source, routeId, stage: res?.ok ? 'abstained' : 'failed', reason: failReason, model: res?.model || payload.model || '', latencyMs: Date.now() - reqStartedAt });
        dismissNextPromptSuggestion(false);
        return { ok: Boolean(res?.ok), abstained: true, suggestion: '', reason: failReason };
      }

      nextPromptState.model = res.model || null;
      if (canUseLru && sug) {
        writeRendererNextPromptLru(contextSig, { suggestion: sug, model: nextPromptState.model });
      }
      nextPromptState.lastDiagnostics = {
        at: Date.now(),
        routeId,
        turnKey,
        stage: 'shown',
        model: nextPromptState.model,
        singleFlightHit,
        latencyMs: Date.now() - reqStartedAt
      };
      renderNextPromptGhost(currentComp, sug);
      recordNextPromptDiag({ source: opts.source, routeId, stage: 'shown', model: nextPromptState.model || payload.model || '', latencyMs: Date.now() - reqStartedAt, shown: Boolean(nextPromptState.ghostEl && !nextPromptState.ghostEl.hidden), suggestionChars: sug.length });
      return { ok: true, abstained: false, suggestion: sug, model: nextPromptState.model, ...(singleFlightHit ? { singleFlightHit: true, deduped: true } : {}) };
    } catch (e) {
      nextPromptState.inFlight = false;
      recordNextPromptDiag({ source: opts.source, routeId, stage: 'failed', reason: e?.message || 'predict_failed', latencyMs: Date.now() - reqStartedAt });
      return { ok: false, abstained: true, suggestion: '', error: e?.message || 'predict_failed' };
    }
  }

  function disposeNextPrompt() {
    disconnectNextPromptGhostResizeObserver();
    clearPendingWakePrediction();
    unbindNextPromptListeners?.();
    nextPromptVoice = null;
    dismissNextPromptSuggestion(true);
    if (nextPromptState.anchorHostEl) {
      toggleHostNativePlaceholderNodes(nextPromptState.anchorHostEl, nextPromptState.editorEl, false, { forceRestore: true });
    }
    nextPromptState.attemptedTurnKeys.clear();
    nextPromptState._retriedTurnKeys?.clear?.();
    nextPromptState.activeAccountKey = '';
    nextPromptLruCache.clear();
    nextPromptInFlightBySig.clear();
    try { nextPromptState.ghostEl?.remove?.(); } catch { }
    nextPromptState.ghostEl = null;
    nextPromptState.ghostTextEl = null;
    nextPromptState.composerEl = null;
    nextPromptState.editorEl = null;
    nextPromptState.anchorHostEl = null;
    nextPromptState.isComposing = false;
    nextPromptState.tabHintEl = null;
    nextPromptState.accepting = null;
    cachedNextPromptConvViews.clear();
    cachedNextPromptConvViewsScanAt = 0;
    try { document.getElementById(NEXT_PROMPT_STYLE_ID)?.remove?.(); } catch { }
  }
