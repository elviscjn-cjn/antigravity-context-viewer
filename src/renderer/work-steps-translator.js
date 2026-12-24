(function (root) {
  'use strict';

  const FRONTEND_CACHE_LIMIT = 1000;
  const MICRO_BATCH_DELAY_MS = 80;
  const STREAM_DEBOUNCE_MS = 240;
  const MAX_BATCH_SIZE = 24;
  const SLICE_BUDGET_MS = 6;
  const MAX_TRACKED_NODES = 2000;
  const MAX_MARKED_ELEMENTS = 1500;
  const MAX_PENDING_SCAN_ROOTS = 1000;

  const ACTION_PREFIX_MAP = {
    running: '正在运行',
    ran: '已运行',
    analyzing: '正在分析',
    analyzed: '已分析',
    editing: '正在编辑',
    edited: '已编辑',
    exploring: '正在探索',
    explored: '已探索',
    searching: '正在搜索',
    searched: '已搜索',
    reading: '正在读取',
    read: '已读取',
    writing: '正在写入',
    wrote: '已写入',
    fetching: '正在获取',
    fetched: '已获取',
    viewing: '正在查看',
    viewed: '已查看',
    checking: '正在检查',
    checked: '已检查',
    creating: '正在创建',
    created: '已创建',
    updating: '正在更新',
    updated: '已更新',
    deleting: '正在删除',
    deleted: '已删除',
    opening: '正在打开',
    opened: '已打开',
    listing: '正在列出',
    listed: '已列出',
    finding: '正在查找',
    found: '已查找',
    calling: '正在调用',
    called: '已调用',
    invoking: '正在调用',
    invoked: '已调用',
    executing: '正在执行',
    executed: '已执行',
    starting: '正在启动',
    started: '已启动'
  };

  const ACTION_VERBS_PATTERN = Object.keys(ACTION_PREFIX_MAP)
    .sort((a, b) => b.length - a.length)
    .join('|');

  const SINGLE_ACTION_LINE_RE = new RegExp(
    `^(${ACTION_VERBS_PATTERN})\\s+(.+?)(\\s*[›>⌄v])?$`,
    'i'
  );
  const BARE_ACTION_LABEL_RE = new RegExp(`^(${ACTION_VERBS_PATTERN})(\\s*[›>⌄v])?$`, 'i');

  const FIXED_SUMMARY_CLAUSE_MAP = {
    'explored files': '已探索文件',
    'explored codebase': '已探索代码库',
    'ran command': '运行命令',
    'ran commands': '运行命令',
    'ran background command': '运行后台命令',
    'running command': '正在运行命令',
    'edited file': '编辑文件',
    'edited files': '编辑文件',
    'searched files': '搜索文件',
    'searched codebase': '搜索代码库',
    'read file': '读取文件',
    'read files': '读取文件',
    'viewed file': '查看文件',
    'viewed files': '查看文件',
    'analyzed file': '分析文件',
    'analyzed files': '分析文件',
    'wrote file': '写入文件',
    'wrote files': '写入文件',
    'created file': '创建文件',
    'created files': '创建文件',
    'updated file': '更新文件',
    'updated files': '更新文件',
    'deleted file': '删除文件',
    'deleted files': '删除文件',
    'listed files': '列出文件',
    'checked status': '检查状态'
  };

  const SUBAGENT_TYPE_MAP = {
    research: '研究代理',
    self: '同构代理',
    'image-generator': '图像代理',
    planner: '规划代理',
    reviewer: '审查代理',
    coder: '编码代理',
    explorer: '探索代理'
  };

  const WORK_STEPS_ZH_DICT = {
    lessThanOneMin: '不到 1 分钟',
    hourUnit: '小时',
    minuteFullUnit: '分钟',
    minuteShortUnit: '分',
    secondUnit: '秒',
    thinking: '思考中',
    thought: '已思考',
    working: '工作中',
    workedFor: '已工作',
    fromDir: '来自',
    toDir: '发往',
    messageSuffix: '的消息',
    messageWord: '消息',
    startedPrefix: '已启动',
    clauseJoiner: '、'
  };

  const THOUGHT_FOR_RE = /^(Thought|Thinking)\s+for\s+(<\s*1\s*m(?:in(?:ute)?s?)?|\d+\s*h(?:(?:ou)?rs?)?(?:\s*\d+\s*m(?:in(?:ute)?s?)?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+\s*m(?:in(?:ute)?s?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)(\s*[›>⌄v])?$/i;
  const THOUGHT_BARE_RE = /^(Thought|Thinking)(\.{3}|…)?(\s*[›>⌄v])?$/i;
  const WORKING_RE = /^(Working)(\.{3}|…)?(\s*[›>⌄v])?$/i;
  const WORKED_FOR_RE = /^Worked\s+for\s+(<\s*1\s*m(?:in(?:ute)?s?)?|\d+\s*h(?:(?:ou)?rs?)?(?:\s*\d+\s*m(?:in(?:ute)?s?)?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+\s*m(?:in(?:ute)?s?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)(\s*[›>⌄v])?$/i;
  const STANDALONE_DURATION_RE = /^(?:<\s*1\s*m|\d+\s*h(?:\s*\d+\s*m)?(?:\s*\d+\s*s)?|\d+\s*m\s*\d+(?:\.\d+)?\s*s|\d+\s*m|\d+(?:\.\d+)?\s*s)$/i;
  const MESSAGE_LINE_RE = /^Message\s+(from|to)\s+(.+?)(?:\s*\(([^)]+)\))?(\s*[›>⌄v])?$/i;
  const MESSAGE_PREFIX_ONLY_RE = /^Message\s+(from|to)$/i;
  const STARTED_LINE_RE = /^Started(?:\s+(☉))?\s+(.+?)(\s*[›>⌄v])?$/i;
  const PAREN_SUBAGENT_TYPE_RE = /^\(\s*([a-zA-Z][a-zA-Z0-9_-]{1,32})\s*\)$/;

  const FORBIDDEN_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'PRE', 'CODE', 'KBD', 'SAMP', 'SVG', 'PATH', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'IFRAME'
  ]);

  const FORBIDDEN_SELECTORS = [
    '.surface-composer',
    '[contenteditable="true"]',
    '[data-testid="user-message"]',
    '[data-testid="user-input-step"]',
    '[data-testid="user-message-content"]',
    '[data-role="user"]',
    '[data-bubble-side="right"]',
    '#ag-context-meter',
    '#context-meter-root',
    '#ag-meter-root',
    '#ag-context-meter-panel',
    '#ag-community-lounge-page',
    '#ag-context-insights-page',
    '#ag-profile-home-page',
    '#ag-compact-right-pane-root',
    '#ag-sidebar-account-host',
    '#ag-sidebar-account-popover-host',
    '#ag-sidebar-quota-portal-host',
    '#ag-context-meter-radial-host',
    '#ag-context-meter-csb-float-host',
    '#ag-context-meter-modal-host',
    '[data-ag-radial-top-layer]',
    '[data-ag-csb-float-top-layer]',
    '[data-ag-modal-top-layer]',
    '[data-ag-plugin-i18n="true"]',
    '[data-ag-plugin-i18n]',
    '[data-ag-meter-ui="true"]',
    '[data-ag-ws-owned="true"]',
    '[data-ag-code-collapse-bar="true"]',
    '[data-ag-composer-glow]',
    '[data-ag-media-gallery]',
    '[data-ag-media-lightbox]',
    '#ag-cm-host-settings-nav',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-settings-accounts-nav',
    '#ag-cm-host-settings-compact-nav',
    '#ag-cm-host-accounts-page',
    '[id^="ag-cm-host-"]',
    '#ag-ns-root',
    '.monaco-editor',
    '.xterm',
    '.hljs',
    '[data-language]',
    '[data-code]',
    '[class*="terminal-output"]',
    '[class*="command-output"]',
    '[class*="tool-output"]',
    '[data-testid*="terminal" i]',
    '[data-testid*="code-block" i]',
    '[data-ag-work-steps-ignore="true"]'
  ].join(', ');

  const PLUGIN_OWNED_ROOT_IDS = new Set([
    'ag-context-meter',
    'context-meter-root',
    'ag-meter-root',
    'ag-context-meter-panel',
    'ag-community-lounge-page',
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-compact-right-pane-root',
    'ag-sidebar-account-host',
    'ag-sidebar-account-popover-host',
    'ag-sidebar-quota-portal-host',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-ns-root'
  ]);

  function isPluginOwnedSubtree(node) {
    if (!node) return false;
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    let depth = 0;
    while (cur && depth < 24) {
      if (cur.nodeType === 1) {
        const id = cur.id;
        if (id && (PLUGIN_OWNED_ROOT_IDS.has(id) || id.startsWith('ag-cm-host-') || id.startsWith('ag-sidebar-account-') || id.startsWith('ag-sidebar-quota-'))) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('data-ag-plugin-i18n') !== null) return true;
          if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
          if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
          if (cur.getAttribute('data-ag-work-steps-ignore') === 'true') return true;
          if (cur.getAttribute('data-ag-code-collapse-bar') === 'true') return true;
          if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
          if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
          if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
          if (cur.getAttribute('data-ag-radial-top-layer') !== null) return true;
          if (cur.getAttribute('data-ag-csb-float-top-layer') !== null) return true;
          if (cur.getAttribute('data-ag-modal-top-layer') !== null) return true;
        }
      }
      cur = cur.parentElement || cur.parentNode;
      depth += 1;
    }
    return false;
  }

  const MARKDOWN_BODY_SELECTORS = [
    '.markdown-body',
    '[data-markdown-root]',
    '[data-testid="assistant-markdown"]',
    '[data-testid="response-markdown"]',
    '[data-testid="final-response"]',
    '[class*="markdown-body" i]',
    '[class*="markdown-content" i]'
  ].join(', ');

  const THOUGHT_BODY_SELECTORS = [
    '[data-testid*="thought-content" i]',
    '[data-testid*="thought-body" i]',
    '[data-testid*="thinking-content" i]',
    '[data-testid*="thinking-body" i]',
    '[class*="thought-content" i]',
    '[class*="thought-body" i]',
    '[class*="thinking-content" i]',
    '[class*="thinking-body" i]',
    '[data-ag-thought-body="true"]'
  ].join(', ');

  const THOUGHT_CONTAINER_SELECTORS = [
    '[data-testid*="thought" i]',
    '[data-testid*="thinking" i]',
    '[class*="thought" i]',
    '[class*="thinking" i]',
    '[data-testid="worked-for-collapsible"]'
  ].join(', ');

  const STEP_SCOPE_SELECTORS = [
    '[data-testid="agent-response"]',
    '[data-testid="assistant-message"]',
    '[data-testid="worked-for-collapsible"]',
    '[data-testid="mcp-tool-step"]',
    '[data-role="assistant"]',
    '[data-bubble-side="left"]',
    '[data-testid*="work-step" i]',
    '[data-testid*="tool-step" i]',
    '[data-testid*="thought" i]',
    '[data-testid*="thinking" i]',
    '[class*="work-step" i]',
    '[class*="tool-step" i]',
    '[class*="agent-step" i]',
    '[data-ag-work-steps-scope="true"]'
  ].join(', ');

  function formatDurationZh(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^<\s*1\s*m(?:in(?:ute)?s?)?$/i.test(s)) return WORK_STEPS_ZH_DICT.lessThanOneMin;
    const hasMin = /\d+\s*m(?:in(?:ute)?s?)?\b/i.test(s);
    const hasSec = /\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?\b/i.test(s);
    const hasHour = /\d+\s*h(?:(?:ou)?rs?)?\b/i.test(s);
    const minUnit = hasSec || hasHour ? WORK_STEPS_ZH_DICT.minuteShortUnit : WORK_STEPS_ZH_DICT.minuteFullUnit;
    const out = s
      .replace(/(\d+)\s*h(?:(?:ou)?rs?)?\b/gi, `$1 ${WORK_STEPS_ZH_DICT.hourUnit} `)
      .replace(/(\d+)\s*m(?:in(?:ute)?s?)?\b/gi, `$1 ${minUnit} `)
      .replace(/(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?\b/gi, `$1 ${WORK_STEPS_ZH_DICT.secondUnit} `)
      .replace(/\s+/g, ' ')
      .trim();
    if (!hasMin && !hasSec && !hasHour) return s;
    return out;
  }

  function translateFixedSummaryPhrases(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return null;
    const arrowMatch = trimmed.match(/^(.*?)(\s*[›>⌄v])?$/);
    const body = (arrowMatch ? arrowMatch[1] : trimmed).trim();
    const arrow = arrowMatch && arrowMatch[2] ? arrowMatch[2] : '';
    const clauses = body.split(/\s*,\s*/).filter(Boolean);
    if (clauses.length === 0) return null;
    const translatedClauses = [];
    for (let i = 0; i < clauses.length; i++) {
      const key = clauses[i].toLowerCase().replace(/\s+/g, ' ').trim();
      if (!Object.prototype.hasOwnProperty.call(FIXED_SUMMARY_CLAUSE_MAP, key)) {
        return null;
      }
      translatedClauses.push(FIXED_SUMMARY_CLAUSE_MAP[key]);
    }
    return translatedClauses.join(WORK_STEPS_ZH_DICT.clauseJoiner) + arrow;
  }

  function countEnglishWords(text) {
    const m = String(text || '').match(/\b[A-Za-z]{2,}\b/g);
    return m ? m.length : 0;
  }

  function isAlreadyMostlyChinese(text) {
    const s = String(text || '').trim();
    if (!s) return true;
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    const enWords = countEnglishWords(s);
    if (enWords < 2) return cjk > 0 || enWords === 0;
    return cjk >= enWords * 1.5;
  }

  function safeClosest(el, selector) {
    if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return null;
    try {
      return el.closest(selector);
    } catch {
      return null;
    }
  }

  function isInsideThoughtBody(el) {
    if (!el || el.nodeType !== 1) return false;
    if (safeClosest(el, THOUGHT_BODY_SELECTORS)) return true;
    const thoughtHost = safeClosest(el, THOUGHT_CONTAINER_SELECTORS);
    if (!thoughtHost) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'P' || tag === 'LI' || safeClosest(el, 'p, li')) return true;
    return false;
  }

  function isForbiddenElement(el) {
    if (!el || el.nodeType !== 1) return true;
    let cur = el;
    let depth = 0;
    while (cur && depth < 40) {
      if (cur.nodeType === 1) {
        const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) return true;
        if (cur.isContentEditable === true) return true;
      }
      cur = cur.parentElement;
      depth++;
    }
    if (safeClosest(el, FORBIDDEN_SELECTORS)) return true;
    if (safeClosest(el, MARKDOWN_BODY_SELECTORS) && !isInsideThoughtBody(el)) {
      return true;
    }
    return false;
  }

  function isInStepScope(el) {
    if (!el || el.nodeType !== 1) return false;
    return Boolean(safeClosest(el, STEP_SCOPE_SELECTORS));
  }

  function preserveOuterWhitespace(rawText, innerTranslated) {
    const lead = rawText.match(/^\s*/)?.[0] || '';
    const trail = rawText.match(/\s*$/)?.[0] || '';
    return `${lead}${innerTranslated}${trail}`;
  }

  function getDirectTextNodes(el) {
    const out = [];
    if (!el || !el.childNodes) return out;
    for (let i = 0; i < el.childNodes.length; i++) {
      const ch = el.childNodes[i];
      if (ch && ch.nodeType === 3 && String(ch.nodeValue || '').trim()) {
        out.push(ch);
      }
    }
    return out;
  }

  function findRowContainer(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.children && el.children.length > 0) return el;
    const parent = el.parentElement;
    if (!parent) return el;
    const pTag = parent.tagName ? parent.tagName.toUpperCase() : '';
    if (pTag === 'BODY' || pTag === 'HTML' || pTag === 'MAIN' || pTag === 'SECTION' || pTag === 'UL' || pTag === 'OL') {
      return el;
    }
    return parent;
  }

  function findFollowingTextNodesInRow(rowEl, afterNode) {
    if (!rowEl || typeof rowEl.ownerDocument?.createTreeWalker !== 'function') return [];
    const doc = rowEl.ownerDocument;
    const walker = doc.createTreeWalker(rowEl, 4 );
    const out = [];
    let seenAnchor = false;
    let cur = walker.nextNode();
    while (cur) {
      if (cur === afterNode) {
        seenAnchor = true;
      } else if (seenAnchor) {
        const parentEl = cur.parentElement;
        if (parentEl && !isForbiddenElement(parentEl) && String(cur.nodeValue || '').trim()) {
          out.push(cur);
        }
      }
      cur = walker.nextNode();
    }
    return out;
  }

  function isChineseClientOrPanelActive(opts = {}) {
    if (opts.forceActiveForTest === true) return true;
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    try {
      if (win && win.__AGY_I18N_STATE__ && win.__AGY_I18N_STATE__.enabled === true) return true;
    } catch { }
    try {
      const ls = win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (ls && ls.getItem('agy_i18n_enabled') === 'true') return true;
    } catch { }
    try {
      const clientLang = typeof opts.getClientLanguage === 'function' ? String(opts.getClientLanguage() || '') : '';
      if (/^zh/i.test(clientLang)) return true;
    } catch { }
    try {
      const panelLang = typeof opts.getPanelLanguage === 'function' ? String(opts.getPanelLanguage() || '') : '';
      if (/^zh/i.test(panelLang)) return true;
    } catch { }
    return false;
  }

  function createWorkStepsTranslatorController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const translateBatchFn = typeof options.translateBatch === 'function' ? options.translateBatch : null;
    const getTargetLang = typeof options.getTargetLang === 'function'
      ? options.getTargetLang
      : () => 'zh-CN';
    const microBatchDelayMs = Number.isFinite(Number(options.microBatchDelayMs))
      ? Math.max(0, Number(options.microBatchDelayMs))
      : MICRO_BATCH_DELAY_MS;
    const streamDebounceMs = Number.isFinite(Number(options.streamDebounceMs))
      ? Math.max(0, Number(options.streamDebounceMs))
      : STREAM_DEBOUNCE_MS;
    const sliceBudgetMs = Number.isFinite(Number(options.sliceBudgetMs)) && Number(options.sliceBudgetMs) > 0
      ? Number(options.sliceBudgetMs)
      : SLICE_BUDGET_MS;

    let enabled = Boolean(options.enabled);
    let started = false;
    let disposed = false;
    let isApplyingTranslation = false;
    let sessionEpoch = 0;
    let translationEpoch = 0;
    let observer = null;
    let visibilityListenerAttached = false;
    let scanScheduled = false;
    let scanTimer = null;
    let sliceRafHandle = null;
    let batchTimer = null;
    let lastKnownHref = '';
    let activeWalker = null;
    let activeWalkStack = null;

    function readOptionTargetLang() {
      try {
        return resolveWorkStepsTargetLang(getTargetLang());
      } catch {
        return 'zh-CN';
      }
    }

    let lastOptionTargetLang = readOptionTargetLang();
    let explicitTargetLang = null;
    let currentTargetLang = lastOptionTargetLang;

    function getEffectiveTargetLang() {
      const optLang = readOptionTargetLang();
      if (optLang !== lastOptionTargetLang) {
        lastOptionTargetLang = optLang;
        explicitTargetLang = null;
        currentTargetLang = optLang;
      }
      return explicitTargetLang || currentTargetLang || optLang;
    }

    function makeTranslationCacheKey(text, targetLang) {
      const langKey = resolveWorkStepsTargetLang(targetLang || getEffectiveTargetLang());
      return `${langKey}\u0000${String(text || '').trim()}`;
    }

    const origTextByNode = new WeakMap();
    const lastAppliedByNode = new WeakMap();
    const queuedSnapshotByNode = new WeakMap();
    const processedStateByNode = new WeakMap();
    const streamBaseByNode = new WeakMap();
    let forbiddenByElement = new WeakMap();
    const trackedNodes = new Set();
    const markedElements = new Set();
    const streamDebounceTimers = new Map();
    const pendingScanRoots = new Set();
    let fastSkipHits = 0;
    let regexEvalCount = 0;
    let forbiddenEvalCount = 0;

    function nowPerfMs() {
      if (typeof options.now === 'function') return options.now();
      return (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();
    }

    function isDocumentHidden() {
      return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
    }

    function isElementForbiddenCached(el) {
      if (!el || el.nodeType !== 1) return true;
      const cached = forbiddenByElement.get(el);
      if (cached !== undefined) return cached;
      forbiddenEvalCount++;
      const forbidden = isForbiddenElement(el);
      forbiddenByElement.set(el, forbidden);
      return forbidden;
    }

    function mergeOriginalWithAppendedSuffix(origBase, appendedSuffix) {
      const base = String(origBase || '');
      const suffix = String(appendedSuffix || '');
      if (!suffix) return base;
      if (!base) return suffix;
      if (/[A-Za-z0-9]$/.test(base) && /^[A-Za-z0-9]/.test(suffix)) {
        return `${base} ${suffix}`;
      }
      return `${base}${suffix}`;
    }

    function tryReconstructStreamAppendedOriginal(node, curNodeVal) {
      const existingBase = streamBaseByNode.get(node);
      const prevProcessed = processedStateByNode.get(node);
      const appliedPrefix = existingBase?.appliedPrefix
        || lastAppliedByNode.get(node)
        || prevProcessed?.translatedText
        || '';
      const origBase = existingBase?.origBase
        || origTextByNode.get(node)
        || prevProcessed?.rawText
        || '';
      if (
        !appliedPrefix
        || !origBase
        || appliedPrefix === origBase
        || curNodeVal.length <= appliedPrefix.length
        || !curNodeVal.startsWith(appliedPrefix)
      ) {
        return null;
      }
      const appendedSuffix = curNodeVal.slice(appliedPrefix.length);
      if (!appendedSuffix) return null;
      const hasEnglishSuffix = /[A-Za-z]/.test(appendedSuffix);
      if (!hasEnglishSuffix && appendedSuffix.trim() !== '') {
        return null;
      }
      streamBaseByNode.set(node, { appliedPrefix, origBase });
      return {
        reconstructed: mergeOriginalWithAppendedSuffix(origBase, appendedSuffix),
        hasEnglishSuffix
      };
    }

    function readCurrentHref() {
      try {
        return String(win?.location?.href || '');
      } catch {
        return '';
      }
    }

    lastKnownHref = readCurrentHref();

    function scheduleSliceCallback(fn) {
      if (win && typeof win.requestAnimationFrame === 'function') {
        return { kind: 'raf', id: win.requestAnimationFrame(fn) };
      }
      if (typeof requestAnimationFrame === 'function') {
        return { kind: 'raf', id: requestAnimationFrame(fn) };
      }
      const tid = setTimeout(fn, 0);
      tid?.unref?.();
      return { kind: 'timer', id: tid };
    }

    function cancelSliceCallback() {
      if (!sliceRafHandle) return;
      const h = sliceRafHandle;
      sliceRafHandle = null;
      try {
        if (h.kind === 'raf') {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(h.id);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(h.id);
        } else {
          clearTimeout(h.id);
        }
      } catch { }
    }

    function pruneDisconnectedTrackedRefs(forceTrim = false) {
      for (const node of trackedNodes) {
        if (!node || node.isConnected === false) {
          trackedNodes.delete(node);
        }
      }
      for (const el of markedElements) {
        if (!el || el.isConnected === false) {
          markedElements.delete(el);
        }
      }
      for (const [node, tmr] of streamDebounceTimers.entries()) {
        if (!node || node.isConnected === false) {
          clearTimeout(tmr);
          streamDebounceTimers.delete(node);
        }
      }
      if (forceTrim || trackedNodes.size > MAX_TRACKED_NODES) {
        while (trackedNodes.size > MAX_TRACKED_NODES) {
          const oldest = trackedNodes.values().next().value;
          if (!oldest) break;
          trackedNodes.delete(oldest);
        }
      }
      if (forceTrim || markedElements.size > MAX_MARKED_ELEMENTS) {
        while (markedElements.size > MAX_MARKED_ELEMENTS) {
          const oldest = markedElements.values().next().value;
          if (!oldest) break;
          markedElements.delete(oldest);
        }
      }
    }

    function notifyRouteChange() {
      sessionEpoch++;
      translationEpoch++;
      lastKnownHref = readCurrentHref();
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      cancelSliceCallback();
      activeWalker = null;
      activeWalkStack = null;
      pendingScanRoots.clear();
      pendingJobsByText.clear();
      inFlightTexts.clear();
      forbiddenByElement = new WeakMap();
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      pruneDisconnectedTrackedRefs(true);
    }

    function checkRouteChangedAndDiscard() {
      const curHref = readCurrentHref();
      if (curHref && lastKnownHref && curHref !== lastKnownHref) {
        notifyRouteChange();
        return true;
      }
      if (curHref) lastKnownHref = curHref;
      return false;
    }

    const translationCache = new Map();
    const pendingJobsByText = new Map();
    const inFlightTexts = new Map();

    function cacheGet(text, targetLang) {
      const cacheKey = makeTranslationCacheKey(text, targetLang);
      if (!translationCache.has(cacheKey)) return undefined;
      const v = translationCache.get(cacheKey);
      translationCache.delete(cacheKey);
      translationCache.set(cacheKey, v);
      return v;
    }

    function cacheSet(text, val, targetLang) {
      if (!text || !val) return;
      const cacheKey = makeTranslationCacheKey(text, targetLang);
      if (translationCache.has(cacheKey)) translationCache.delete(cacheKey);
      translationCache.set(cacheKey, val);
      while (translationCache.size > FRONTEND_CACHE_LIMIT) {
        const oldest = translationCache.keys().next().value;
        if (oldest === undefined) break;
        translationCache.delete(oldest);
      }
    }

    function captureOriginalIfNeeded(node) {
      if (!origTextByNode.has(node)) {
        const raw = typeof node._agyOriginal === 'string' && lastAppliedByNode.has(node)
          ? node._agyOriginal
          : String(node.nodeValue || '');
        origTextByNode.set(node, raw);
      }
      return origTextByNode.get(node);
    }

    function recordProcessedNode(node, rawText, translatedText, targetLang) {
      if (!node) return;
      processedStateByNode.set(node, {
        rawText: String(rawText ?? ''),
        translatedText: String(translatedText ?? ''),
        epoch: sessionEpoch,
        translationEpoch,
        targetLang: resolveWorkStepsTargetLang(targetLang || getEffectiveTargetLang())
      });
    }

    function applyTranslatedValue(node, newValue) {
      if (!node || disposed || !enabled) return false;
      const orig = captureOriginalIfNeeded(node);
      if (node.nodeValue === newValue) {
        streamBaseByNode.delete(node);
        lastAppliedByNode.set(node, newValue);
        recordProcessedNode(node, orig, newValue);
        trackedNodes.add(node);
        isApplyingTranslation = true;
        try {
          markParentOwned(node.parentElement);
        } finally {
          isApplyingTranslation = false;
        }
        return false;
      }
      streamBaseByNode.delete(node);
      lastAppliedByNode.set(node, newValue);
      recordProcessedNode(node, orig, newValue);
      trackedNodes.add(node);
      if (trackedNodes.size > MAX_TRACKED_NODES + 200) {
        pruneDisconnectedTrackedRefs(true);
      }
      isApplyingTranslation = true;
      try {
        markParentOwned(node.parentElement);
        node._agyOriginal = newValue;
        node.nodeValue = newValue;
      } finally {
        isApplyingTranslation = false;
      }
      if (!origTextByNode.has(node)) origTextByNode.set(node, orig);
      return true;
    }

    function markParentOwned(el) {
      if (!el || el.nodeType !== 1) return;
      if (!el.hasAttribute('data-ag-ws-i18n')) {
        el.setAttribute('data-ag-ws-i18n', '1');
      }
      markedElements.add(el);
      if (markedElements.size > MAX_MARKED_ELEMENTS + 150) {
        pruneDisconnectedTrackedRefs(true);
      }
    }

    function isActivelyEnabled() {
      return Boolean(!disposed && enabled && isChineseClientOrPanelActive(options));
    }

    function enqueueTranslation(sourceText, job) {
      const cleanKey = String(sourceText || '').trim();
      if (!cleanKey) return;
      const targetLang = resolveWorkStepsTargetLang(job?.targetLang || getEffectiveTargetLang());
      const cacheKey = makeTranslationCacheKey(cleanKey, targetLang);
      const jobWithMeta = {
        ...job,
        epoch: Number.isFinite(job?.epoch) ? job.epoch : sessionEpoch,
        translationEpoch: Number.isFinite(job?.translationEpoch) ? job.translationEpoch : translationEpoch,
        targetLang
      };
      if (jobWithMeta.node && typeof jobWithMeta.origSnapshot === 'string') {
        queuedSnapshotByNode.set(
          jobWithMeta.node,
          `${sessionEpoch}|${translationEpoch}|${targetLang}|${jobWithMeta.origSnapshot}`
        );
        recordProcessedNode(jobWithMeta.node, jobWithMeta.origSnapshot, jobWithMeta.node.nodeValue, targetLang);
      }
      const cached = cacheGet(cleanKey, targetLang);
      if (cached) {
        applyJobWithTranslation(jobWithMeta, cached);
        return;
      }
      if (!translateBatchFn) return;

      const existingFlight = inFlightTexts.get(cacheKey);
      if (existingFlight && existingFlight.translationEpoch === translationEpoch && existingFlight.epoch === sessionEpoch) {
        existingFlight.jobs.push(jobWithMeta);
        return;
      }
      if (!pendingJobsByText.has(cacheKey)) {
        pendingJobsByText.set(cacheKey, { text: cleanKey, targetLang, jobs: [] });
      }
      pendingJobsByText.get(cacheKey).jobs.push(jobWithMeta);

      if (!batchTimer) {
        batchTimer = setTimeout(() => {
          batchTimer = null;
          void flushMicroBatch();
        }, microBatchDelayMs);
      }
    }

    function applyJobWithTranslation(job, zhText) {
      if (!job || !zhText || !isActivelyEnabled()) return;
      if (job.epoch !== sessionEpoch || job.translationEpoch !== translationEpoch) return;
      if (job.targetLang && job.targetLang !== getEffectiveTargetLang()) return;
      const node = job.node;
      if (!node || (node.isConnected === false)) return;
      if (origTextByNode.get(node) !== job.origSnapshot) return;

      const formatted = job.format(zhText);
      if (formatted) {
        applyTranslatedValue(node, preserveOuterWhitespace(job.origSnapshot, formatted));
      }
    }

    async function flushMicroBatch() {
      if (!isActivelyEnabled() || !translateBatchFn) {
        pendingJobsByText.clear();
        return;
      }
      const batchTargetLang = getEffectiveTargetLang();
      const sliceEntries = [];
      for (const [cacheKey, entry] of pendingJobsByText.entries()) {
        if (!entry || entry.targetLang !== batchTargetLang) {
          pendingJobsByText.delete(cacheKey);
          continue;
        }
        if (sliceEntries.length < MAX_BATCH_SIZE) {
          sliceEntries.push({ cacheKey, text: entry.text, jobs: entry.jobs });
          pendingJobsByText.delete(cacheKey);
        }
      }
      if (sliceEntries.length === 0) return;

      const epochAtSend = sessionEpoch;
      const translationEpochAtSend = translationEpoch;
      const batchJobs = new Map();
      const sliceTexts = [];
      for (const item of sliceEntries) {
        sliceTexts.push(item.text);
        batchJobs.set(item.cacheKey, item.jobs);
        const existingFlight = inFlightTexts.get(item.cacheKey);
        const mergedJobs = (
          existingFlight
          && existingFlight.epoch === epochAtSend
          && existingFlight.translationEpoch === translationEpochAtSend
        )
          ? existingFlight.jobs.concat(item.jobs)
          : item.jobs.slice();
        inFlightTexts.set(item.cacheKey, {
          epoch: epochAtSend,
          translationEpoch: translationEpochAtSend,
          targetLang: batchTargetLang,
          jobs: mergedJobs
        });
      }

      if (pendingJobsByText.size > 0 && !batchTimer) {
        batchTimer = setTimeout(() => {
          batchTimer = null;
          void flushMicroBatch();
        }, microBatchDelayMs);
      }

      try {
        const res = await translateBatchFn({
          texts: sliceTexts,
          targetLang: batchTargetLang
        });
        const map = (res && res.translations && typeof res.translations === 'object') ? res.translations : {};
        const isStale = (
          translationEpochAtSend !== translationEpoch
          || epochAtSend !== sessionEpoch
          || batchTargetLang !== getEffectiveTargetLang()
          || !isActivelyEnabled()
        );
        for (const item of sliceEntries) {
          const curFlight = inFlightTexts.get(item.cacheKey);
          const allWaiting = (
            curFlight
            && curFlight.epoch === epochAtSend
            && curFlight.translationEpoch === translationEpochAtSend
          )
            ? curFlight.jobs
            : (batchJobs.get(item.cacheKey) || []);
          if (curFlight && curFlight.epoch === epochAtSend && curFlight.translationEpoch === translationEpochAtSend) {
            inFlightTexts.delete(item.cacheKey);
          }
          if (isStale) continue;
          const zh = typeof map[item.text] === 'string' ? map[item.text].trim() : '';
          if (!zh) continue;
          cacheSet(item.text, zh, batchTargetLang);
          for (const job of allWaiting) {
            applyJobWithTranslation(job, zh);
          }
        }
      } catch {
        const isStale = (
          translationEpochAtSend !== translationEpoch
          || epochAtSend !== sessionEpoch
          || batchTargetLang !== getEffectiveTargetLang()
        );
        for (const item of sliceEntries) {
          const curFlight = inFlightTexts.get(item.cacheKey);
          const failedJobs = (
            curFlight
            && curFlight.epoch === epochAtSend
            && curFlight.translationEpoch === translationEpochAtSend
          )
            ? curFlight.jobs
            : (batchJobs.get(item.cacheKey) || []);
          if (curFlight && curFlight.epoch === epochAtSend && curFlight.translationEpoch === translationEpochAtSend) {
            inFlightTexts.delete(item.cacheKey);
          }
          if (isStale) continue;
          for (const job of failedJobs) {
            if (job?.node) {
              queuedSnapshotByNode.delete(job.node);
              processedStateByNode.delete(job.node);
            }
          }
        }
      }
    }

    function processTextNode(node, ctx = {}) {
      if (!node || node.nodeType !== 3 || !isActivelyEnabled()) return;

      const curTargetLang = getEffectiveTargetLang();
      const curNodeVal = String(node.nodeValue ?? '');
      const prevProcessed = processedStateByNode.get(node);
      if (
        prevProcessed &&
        prevProcessed.epoch === sessionEpoch &&
        prevProcessed.translationEpoch === translationEpoch &&
        prevProcessed.targetLang === curTargetLang &&
        (curNodeVal === prevProcessed.translatedText || curNodeVal === prevProcessed.rawText)
      ) {
        fastSkipHits++;
        return;
      }

      if (lastAppliedByNode.has(node) && curNodeVal === lastAppliedByNode.get(node)) {
        recordProcessedNode(node, origTextByNode.get(node) ?? curNodeVal, curNodeVal, curTargetLang);
        fastSkipHits++;
        return;
      }

      const parentEl = node.parentElement;
      if (!parentEl || isElementForbiddenCached(parentEl)) return;

      const streamReconstructed = tryReconstructStreamAppendedOriginal(node, curNodeVal);
      if (streamReconstructed) {
        if (!streamReconstructed.hasEnglishSuffix) return;
        origTextByNode.set(node, streamReconstructed.reconstructed);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
        processedStateByNode.delete(node);
      } else if (
        (prevProcessed && curNodeVal !== prevProcessed.translatedText && curNodeVal !== prevProcessed.rawText)
        || (lastAppliedByNode.has(node) && curNodeVal !== lastAppliedByNode.get(node))
      ) {
        streamBaseByNode.delete(node);
        origTextByNode.set(node, curNodeVal);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
      }

      const rawOriginal = captureOriginalIfNeeded(node);
      if (queuedSnapshotByNode.get(node) === `${sessionEpoch}|${translationEpoch}|${curTargetLang}|${rawOriginal}`) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        fastSkipHits++;
        return;
      }
      const trimmed = rawOriginal.trim();
      if (!trimmed) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        return;
      }

      if (isAlreadyMostlyChinese(trimmed)) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        return;
      }

      regexEvalCount++;

      const inStepScope = ctx.inStepScope === true || isInStepScope(parentEl);
      const inThoughtBody = ctx.inThoughtBody === true || isInsideThoughtBody(parentEl);

      let m = trimmed.match(THOUGHT_FOR_RE);
      if (m) {
        const verb = m[1].toLowerCase() === 'thinking' ? WORK_STEPS_ZH_DICT.thinking : WORK_STEPS_ZH_DICT.thought;
        const dur = formatDurationZh(m[2]);
        const arrow = m[3] || '';
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${verb} ${dur}${arrow}`));
        return;
      }
      m = trimmed.match(THOUGHT_BARE_RE);
      if (m && (inStepScope || safeClosest(parentEl, 'button, summary, [role="button"], [data-testid*="thought" i], [class*="thought" i]'))) {
        const verb = m[1].toLowerCase() === 'thinking' ? WORK_STEPS_ZH_DICT.thinking : WORK_STEPS_ZH_DICT.thought;
        const dots = m[2] || '';
        const arrow = m[3] || '';
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${verb}${dots}${arrow}`));
        return;
      }

      m = trimmed.match(WORKING_RE);
      if (m && inStepScope) {
        const dots = m[2] || '';
        const arrow = m[3] || '';
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${WORK_STEPS_ZH_DICT.working}${dots}${arrow}`));
        return;
      }
      m = trimmed.match(WORKED_FOR_RE);
      if (m) {
        const dur = formatDurationZh(m[1]);
        const arrow = m[2] || '';
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${WORK_STEPS_ZH_DICT.workedFor} ${dur}${arrow}`));
        return;
      }
      if (STANDALONE_DURATION_RE.test(trimmed) && (inStepScope || ctx.allowDuration === true)) {
        const dur = formatDurationZh(trimmed);
        if (dur && dur !== trimmed) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, dur));
        }
        return;
      }

      m = trimmed.match(MESSAGE_LINE_RE);
      if (m && (inStepScope || m[3])) {
        const dirZh = m[1].toLowerCase() === 'to' ? WORK_STEPS_ZH_DICT.toDir : WORK_STEPS_ZH_DICT.fromDir;
        const roleRaw = m[2].trim();
        const rawType = m[3] ? m[3].trim() : '';
        const typeZh = rawType ? (SUBAGENT_TYPE_MAP[rawType.toLowerCase()] || rawType) : '';
        const typeSuffix = typeZh ? ` (${typeZh})` : '';
        const arrow = m[4] || '';

        const formatMsg = (roleText) => `${dirZh} ${roleText}${typeSuffix} ${WORK_STEPS_ZH_DICT.messageSuffix}${arrow}`;
        const cachedRole = cacheGet(roleRaw);
        if (cachedRole) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatMsg(cachedRole)));
          return;
        }
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatMsg(roleRaw)));
        if (countEnglishWords(roleRaw) >= 1 && !isAlreadyMostlyChinese(roleRaw)) {
          enqueueTranslation(roleRaw, {
            node,
            epoch: sessionEpoch,
            origSnapshot: rawOriginal,
            format: formatMsg
          });
        }
        return;
      }

      m = trimmed.match(MESSAGE_PREFIX_ONLY_RE);
      if (m && inStepScope) {
        const dirZh = m[1].toLowerCase() === 'to' ? WORK_STEPS_ZH_DICT.toDir : WORK_STEPS_ZH_DICT.fromDir;
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${dirZh}${WORK_STEPS_ZH_DICT.messageWord}`));
        const row = findRowContainer(parentEl);
        const siblings = findFollowingTextNodesInRow(row, node);
        for (const sib of siblings) {
          const sibRaw = captureOriginalIfNeeded(sib);
          const sibTrim = sibRaw.trim();
          const typeMatch = sibTrim.match(PAREN_SUBAGENT_TYPE_RE);
          if (typeMatch) {
            const mapped = SUBAGENT_TYPE_MAP[typeMatch[1].toLowerCase()];
            if (mapped) applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, `(${mapped})`));
            continue;
          }
          if (STANDALONE_DURATION_RE.test(sibTrim)) {
            applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, formatDurationZh(sibTrim)));
            continue;
          }
          if (countEnglishWords(sibTrim) >= 1 && !isAlreadyMostlyChinese(sibTrim)) {
            enqueueTranslation(sibTrim, {
              node: sib,
              epoch: sessionEpoch,
              origSnapshot: sibRaw,
              format: (zh) => zh
            });
          }
        }
        return;
      }

      m = trimmed.match(STARTED_LINE_RE);
      if (m && inStepScope) {
        const icon = m[1] ? `${m[1]} ` : '';
        const roleRaw = m[2].trim();
        const arrow = m[3] || '';
        const formatStarted = (roleText) => `${WORK_STEPS_ZH_DICT.startedPrefix} ${icon}${roleText}${arrow}`;
        const cachedRole = cacheGet(roleRaw);
        if (cachedRole) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStarted(cachedRole)));
          return;
        }
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStarted(roleRaw)));
        if (countEnglishWords(roleRaw) >= 1 && !isAlreadyMostlyChinese(roleRaw)) {
          enqueueTranslation(roleRaw, {
            node,
            epoch: sessionEpoch,
            origSnapshot: rawOriginal,
            format: formatStarted
          });
        }
        return;
      }

      if (inStepScope) {
        const fixedSummary = translateFixedSummaryPhrases(trimmed);
        if (fixedSummary) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, fixedSummary));
          return;
        }
      }

      m = trimmed.match(BARE_ACTION_LABEL_RE);
      if (m && inStepScope) {
        const verbKey = m[1].toLowerCase();
        const zhVerb = ACTION_PREFIX_MAP[verbKey];
        const arrow = m[2] || '';
        if (zhVerb) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${zhVerb}${arrow}`));
          const row = findRowContainer(parentEl);
          const siblings = findFollowingTextNodesInRow(row, node);
          for (const sib of siblings) {
            const sibRaw = captureOriginalIfNeeded(sib);
            const sibTrim = sibRaw.trim();
            if (!sibTrim || /^[›>⌄v☉•·|-]+$/.test(sibTrim)) continue;
            if (STANDALONE_DURATION_RE.test(sibTrim)) {
              applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, formatDurationZh(sibTrim)));
              continue;
            }
            const fixedSib = translateFixedSummaryPhrases(sibTrim);
            if (fixedSib) {
              applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, fixedSib));
              continue;
            }
            if (countEnglishWords(sibTrim) >= 1 && !isAlreadyMostlyChinese(sibTrim)) {
              const sibArrowM = sibTrim.match(/^(.*?)(\s*[›>⌄v])?$/);
              const sibBody = (sibArrowM ? sibArrowM[1] : sibTrim).trim();
              const sibArrow = sibArrowM && sibArrowM[2] ? sibArrowM[2] : '';
              enqueueTranslation(sibBody, {
                node: sib,
                epoch: sessionEpoch,
                origSnapshot: sibRaw,
                format: (zh) => `${zh}${sibArrow}`
              });
            }
          }
          return;
        }
      }

      m = trimmed.match(SINGLE_ACTION_LINE_RE);
      if (m && inStepScope && !inThoughtBody) {
        const verbKey = m[1].toLowerCase();
        const zhPrefix = ACTION_PREFIX_MAP[verbKey];
        const descRaw = m[2].trim();
        const arrow = m[3] || '';
        if (zhPrefix && descRaw) {
          const formatStep = (zhDesc) => `${zhPrefix} ${zhDesc}${arrow}`;
          const cachedDesc = cacheGet(descRaw);
          if (cachedDesc) {
            applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStep(cachedDesc)));
            return;
          }
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStep(descRaw)));
          if (countEnglishWords(descRaw) >= 2 && !isAlreadyMostlyChinese(descRaw)) {
            enqueueTranslation(descRaw, {
              node,
              epoch: sessionEpoch,
              origSnapshot: rawOriginal,
              format: formatStep
            });
          }
          return;
        }
      }

      if (inThoughtBody && countEnglishWords(trimmed) >= 3 && !isAlreadyMostlyChinese(trimmed)) {
        const cachedThought = cacheGet(trimmed);
        if (cachedThought) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, cachedThought));
          return;
        }
        enqueueTranslation(trimmed, {
          node,
          epoch: sessionEpoch,
          origSnapshot: rawOriginal,
          format: (zh) => zh
        });
        return;
      }

      recordProcessedNode(node, rawOriginal, curNodeVal);
    }

    function enqueueRootForScan(rootNode) {
      if (!rootNode) return;
      if (rootNode.nodeType === 1) {
        const tag = rootNode.tagName ? String(rootNode.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) return;
      }
      if (pendingScanRoots.size >= MAX_PENDING_SCAN_ROOTS) {
        const oldest = pendingScanRoots.values().next().value;
        if (oldest !== undefined) pendingScanRoots.delete(oldest);
      }
      pendingScanRoots.add(rootNode);
    }

    function drainScanSlice() {
      sliceRafHandle = null;
      if (!isActivelyEnabled() || !doc) {
        pendingScanRoots.clear();
        activeWalker = null;
        activeWalkStack = null;
        return;
      }
      if (isDocumentHidden()) {
        cancelSliceCallback();
        return;
      }
      if (checkRouteChangedAndDiscard()) return;

      const sliceStart = nowPerfMs();
      const epochAtStart = sessionEpoch;

      while ((nowPerfMs() - sliceStart) < sliceBudgetMs) {
        if (isDocumentHidden()) {
          cancelSliceCallback();
          return;
        }
        if (activeWalker) {
          let steps = 0;
          let cur = activeWalker.nextNode();
          while (cur) {
            processTextNode(cur);
            steps++;
            if (isDocumentHidden()) {
              cancelSliceCallback();
              return;
            }
            if ((steps & 7) === 0 && (nowPerfMs() - sliceStart) >= sliceBudgetMs) {
              break;
            }
            cur = activeWalker.nextNode();
          }
          if (!cur) {
            activeWalker = null;
          } else {
            break;
          }
          continue;
        }

        if (activeWalkStack && activeWalkStack.length > 0) {
          let steps = 0;
          while (activeWalkStack.length > 0) {
            const n = activeWalkStack.pop();
            if (!n || n.isConnected === false) continue;
            if (n.nodeType === 3) {
              processTextNode(n);
            } else if (n.nodeType === 1 || n.nodeType === 11) {
              if (n.nodeType === 1 && (isPluginOwnedSubtree(n) || isElementForbiddenCached(n))) continue;
              const children = n.childNodes || n.children || [];
              for (let i = children.length - 1; i >= 0; i--) {
                activeWalkStack.push(children[i]);
              }
            }
            steps++;
            if (isDocumentHidden()) {
              cancelSliceCallback();
              return;
            }
            if ((steps & 7) === 0 && (nowPerfMs() - sliceStart) >= sliceBudgetMs) {
              break;
            }
          }
          if (activeWalkStack.length === 0) {
            activeWalkStack = null;
          } else {
            break;
          }
          continue;
        }

        const nextRoot = pendingScanRoots.values().next().value;
        if (!nextRoot) break;
        pendingScanRoots.delete(nextRoot);
        if (nextRoot.isConnected === false) continue;
        if (nextRoot.nodeType === 3) {
          processTextNode(nextRoot);
          continue;
        }
        if (nextRoot.nodeType !== 1 && nextRoot.nodeType !== 11) continue;
        if (nextRoot.nodeType === 1 && (isPluginOwnedSubtree(nextRoot) || isElementForbiddenCached(nextRoot))) continue;

        if (typeof doc.createTreeWalker === 'function') {
          activeWalker = doc.createTreeWalker(nextRoot, 4 );
        } else {
          activeWalkStack = [nextRoot];
        }
      }

      if (routeEpochChangedOrInactive(epochAtStart) || isDocumentHidden()) return;
      if (activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0) {
        if (!sliceRafHandle) {
          sliceRafHandle = scheduleSliceCallback(drainScanSlice);
        }
      } else if (trackedNodes.size > MAX_TRACKED_NODES || markedElements.size > MAX_MARKED_ELEMENTS) {
        pruneDisconnectedTrackedRefs(true);
      }
    }

    function routeEpochChangedOrInactive(epochAtStart) {
      if (!isActivelyEnabled() || sessionEpoch !== epochAtStart) return true;
      return checkRouteChangedAndDiscard();
    }

    function scheduleScan(dirtyRoot = null) {
      if (!isActivelyEnabled()) return;
      if (dirtyRoot) {
        enqueueRootForScan(dirtyRoot);
      } else {
        const bodyRoot = doc?.body || doc?.documentElement;
        if (bodyRoot) enqueueRootForScan(bodyRoot);
      }
      if (isDocumentHidden() || scanScheduled || sliceRafHandle) return;
      scanScheduled = true;
      scanTimer = setTimeout(() => {
        scanScheduled = false;
        scanTimer = null;
        if (!isActivelyEnabled()) {
          pendingScanRoots.clear();
          activeWalker = null;
          activeWalkStack = null;
          return;
        }
        if (isDocumentHidden()) return;
        drainScanSlice();
      }, 40);
      scanTimer?.unref?.();
    }

    function handleCharacterDataMutation(textNode) {
      if (!isActivelyEnabled() || !textNode || textNode.nodeType !== 3) return;
      const curVal = String(textNode.nodeValue ?? '');
      const prevProcessed = processedStateByNode.get(textNode);
      if (
        (prevProcessed && prevProcessed.epoch === sessionEpoch && prevProcessed.translationEpoch === translationEpoch && curVal === prevProcessed.translatedText) ||
        (lastAppliedByNode.has(textNode) && curVal === lastAppliedByNode.get(textNode))
      ) {
        fastSkipHits++;
        return;
      }
      const parentEl = textNode.parentElement;
      if (!parentEl) return;
      if (forbiddenByElement.get(parentEl) === true) return;

      const oldTimer = streamDebounceTimers.get(textNode);
      if (oldTimer) clearTimeout(oldTimer);
      const tmr = setTimeout(() => {
        streamDebounceTimers.delete(textNode);
        if (!isActivelyEnabled() || textNode.isConnected === false) return;
        if (isDocumentHidden()) {
          enqueueRootForScan(textNode);
          return;
        }
        const liveParent = textNode.parentElement;
        if (!liveParent || isElementForbiddenCached(liveParent)) return;
        processTextNode(textNode);
      }, streamDebounceMs);
      streamDebounceTimers.set(textNode, tmr);
    }

    function restoreAllOriginalText() {
      sessionEpoch++;
      translationEpoch++;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      cancelSliceCallback();
      activeWalker = null;
      activeWalkStack = null;
      pendingScanRoots.clear();
      forbiddenByElement = new WeakMap();
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      for (const tmr of streamDebounceTimers.values()) {
        clearTimeout(tmr);
      }
      streamDebounceTimers.clear();
      pendingJobsByText.clear();
      inFlightTexts.clear();

      isApplyingTranslation = true;
      try {
        for (const node of trackedNodes) {
          try {
            if (origTextByNode.has(node)) {
              const orig = origTextByNode.get(node);
              if (node.nodeValue !== orig) {
                node.nodeValue = orig;
              }
              node._agyOriginal = orig;
            }
            streamBaseByNode.delete(node);
            lastAppliedByNode.delete(node);
            queuedSnapshotByNode.delete(node);
            processedStateByNode.delete(node);
          } catch { }
        }
        trackedNodes.clear();

        for (const el of markedElements) {
          try {
            el.removeAttribute('data-ag-ws-i18n');
          } catch { }
        }
        markedElements.clear();
      } finally {
        isApplyingTranslation = false;
      }
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isDocumentHidden()) {
        if (scanTimer) {
          clearTimeout(scanTimer);
          scanTimer = null;
        }
        scanScheduled = false;
        cancelSliceCallback();
        return;
      }
      if (!isActivelyEnabled()) return;
      if (activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0) {
        if (!sliceRafHandle) {
          drainScanSlice();
        }
      }
    }

    function attachVisibilityListener() {
      if (visibilityListenerAttached || !doc || typeof doc.addEventListener !== 'function') return;
      doc.addEventListener('visibilitychange', onVisibilityChange);
      visibilityListenerAttached = true;
    }

    function detachVisibilityListener() {
      if (!visibilityListenerAttached || !doc || typeof doc.removeEventListener !== 'function') return;
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      visibilityListenerAttached = false;
    }

    function ensureObserver() {
      attachVisibilityListener();
      if (observer || !doc || typeof MutationObserver === 'undefined') return;
      const observeTarget = doc.body || doc.documentElement;
      if (!observeTarget) return;
      lastKnownHref = readCurrentHref();
      observer = new MutationObserver((mutations) => {
        if (isApplyingTranslation || !isActivelyEnabled()) return;
        if (checkRouteChangedAndDiscard()) return;
        let hasChildAdditions = false;
        for (let i = 0; i < mutations.length; i++) {
          const mut = mutations[i];
          const mutTarget = mut && mut.target;
          if (!mutTarget || isPluginOwnedSubtree(mutTarget)) continue;
          if (mut.type === 'characterData') {
            handleCharacterDataMutation(mutTarget);
          } else if (mut.type === 'childList' && mut.addedNodes && mut.addedNodes.length > 0) {
            for (let j = 0; j < mut.addedNodes.length; j++) {
              const added = mut.addedNodes[j];
              if (!added || isPluginOwnedSubtree(added)) continue;
              if (added.nodeType === 1) {
                forbiddenByElement.delete(added);
                const tag = added.tagName ? String(added.tagName).toUpperCase() : '';
                if (FORBIDDEN_TAGS.has(tag)) continue;
              }
              enqueueRootForScan(added);
              hasChildAdditions = true;
            }
          }
        }
        if (hasChildAdditions && !isDocumentHidden() && !scanScheduled && !sliceRafHandle) {
          scanScheduled = true;
          scanTimer = setTimeout(() => {
            scanScheduled = false;
            scanTimer = null;
            if (isDocumentHidden()) return;
            drainScanSlice();
          }, 40);
          scanTimer?.unref?.();
        }
      });
      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }

    function disconnectObserver() {
      detachVisibilityListener();
      if (!observer) return;
      try { observer.disconnect(); } catch { }
      observer = null;
    }

    function start() {
      if (disposed) return;
      if (started) {
        if (isActivelyEnabled()) ensureObserver();
        return;
      }
      started = true;
      lastKnownHref = readCurrentHref();
      if (isActivelyEnabled()) {
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          enqueueRootForScan(rootEl);
          if (!isDocumentHidden()) drainScanSlice();
        }
      }
    }

    function setEnabled(nextEnabled) {
      const next = Boolean(nextEnabled);
      if (next === enabled) {
        if (next && started && isActivelyEnabled()) {
          ensureObserver();
          const rootEl = doc?.body || doc?.documentElement;
          if (rootEl) {
            enqueueRootForScan(rootEl);
            if (!isDocumentHidden()) drainScanSlice();
          }
        }
        return enabled;
      }
      enabled = next;
      if (!enabled) {
        disconnectObserver();
        restoreAllOriginalText();
      } else if (started && isActivelyEnabled()) {
        sessionEpoch++;
        translationEpoch++;
        forbiddenByElement = new WeakMap();
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          enqueueRootForScan(rootEl);
          if (!isDocumentHidden()) drainScanSlice();
        }
      }
      return enabled;
    }

    function notifyLanguageChange(nextLang) {
      if (disposed) return currentTargetLang;
      const optLang = readOptionTargetLang();
      lastOptionTargetLang = optLang;
      if (nextLang !== undefined && nextLang !== null && String(nextLang).trim() !== '') {
        explicitTargetLang = resolveWorkStepsTargetLang(nextLang);
        currentTargetLang = explicitTargetLang;
      } else {
        explicitTargetLang = null;
        currentTargetLang = optLang;
      }
      restoreAllOriginalText();
      if (started && isActivelyEnabled()) {
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          enqueueRootForScan(rootEl);
          if (!isDocumentHidden()) drainScanSlice();
        }
      } else if (!isActivelyEnabled()) {
        disconnectObserver();
      }
      return currentTargetLang;
    }

    function scanNow(rootNode) {
      if (!isActivelyEnabled() || !doc) return;
      const target = rootNode || doc.body || doc.documentElement;
      if (!target) return;
      enqueueRootForScan(target);
      if (isDocumentHidden()) return;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      cancelSliceCallback();
      drainScanSlice();
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      started = false;
      disconnectObserver();
      restoreAllOriginalText();
    }

    function getStats() {
      return {
        enabled,
        active: isActivelyEnabled(),
        observerActive: Boolean(observer),
        visibilityListenerAttached,
        pausedByVisibility: isDocumentHidden(),
        trackedNodeCount: trackedNodes.size,
        markedElementCount: markedElements.size,
        pendingScanRootCount: pendingScanRoots.size,
        hasActiveSliceWork: Boolean(activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0),
        cacheSize: translationCache.size,
        pendingCount: pendingJobsByText.size,
        sessionEpoch,
        translationEpoch,
        targetLang: getEffectiveTargetLang(),
        fastSkipHits,
        regexEvalCount,
        forbiddenEvalCount
      };
    }

    return {
      start,
      mount: start,
      setEnabled,
      notifyLanguageChange,
      scanNow,
      notifyRouteChange,
      dispose,
      restoreAllOriginalText,
      getStats
    };
  }

  function resolveWorkStepsTargetLang(rawLang) {
    const s = String(rawLang || '').trim().toLowerCase();
    return (s.startsWith('zh-tw') || s.startsWith('zh-hk') || s.startsWith('zh-hant')) ? 'zh-TW' : 'zh-CN';
  }

  const exported = {
    ACTION_PREFIX_MAP,
    SUBAGENT_TYPE_MAP,
    formatDurationZh,
    translateFixedSummaryPhrases,
    isChineseClientOrPanelActive,
    resolveWorkStepsTargetLang,
    createWorkStepsTranslatorController
  };

  if (root) {
    root.AGWorkStepsTranslator = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
