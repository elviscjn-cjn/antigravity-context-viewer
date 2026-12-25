(function () {
  'use strict';

  const els = {
    subtitle: document.getElementById('ag-sc-subtitle'),
    modePill: document.getElementById('ag-sc-mode-pill'),
    refreshBtn: document.getElementById('ag-sc-refresh-btn'),
    banner: document.getElementById('ag-sc-banner'),
    migrationBanner: document.getElementById('ag-sc-migration-banner'),
    ctxModel: document.getElementById('ag-sc-ctx-model'),
    ctxPct: document.getElementById('ag-sc-ctx-pct'),
    ctxRatio: document.getElementById('ag-sc-ctx-ratio'),
    ctxBar: document.getElementById('ag-sc-ctx-bar'),
    ctxLegend: document.getElementById('ag-sc-ctx-legend'),
    ctxRem: document.getElementById('ag-sc-ctx-rem'),
    ctxHeadroom: document.getElementById('ag-sc-ctx-headroom'),
    ctxSegs: document.getElementById('ag-sc-ctx-segs'),
    planTag: document.getElementById('ag-sc-plan-tag'),
    quotaRows: document.getElementById('ag-sc-quota-rows'),
    accCount: document.getElementById('ag-sc-acc-count'),
    accList: document.getElementById('ag-sc-acc-list'),
    versionTag: document.getElementById('ag-sc-version-tag'),
    dualDesc: document.getElementById('ag-sc-dual-desc'),
    toggleDualBtn: document.getElementById('ag-sc-toggle-dual'),
    proxyDesc: document.getElementById('ag-sc-proxy-desc'),
    toggleProxyBtn: document.getElementById('ag-sc-toggle-proxy'),
    proxyUrlInput: document.getElementById('ag-sc-proxy-url'),
    saveProxyBtn: document.getElementById('ag-sc-save-proxy'),
    ccDesc: document.getElementById('ag-sc-cc-desc'),
    toggleCcBtn: document.getElementById('ag-sc-toggle-cc'),
    toggleCcRebindBtn: document.getElementById('ag-sc-toggle-cc-rebind'),
    ccLimitInput: document.getElementById('ag-sc-cc-limit'),
    saveCcBtn: document.getElementById('ag-sc-save-cc'),
    syncShortcutBtn: document.getElementById('ag-sc-sync-shortcut'),
    relaunchBtn: document.getElementById('ag-sc-relaunch-btn'),
    toast: document.getElementById('ag-sc-toast')
  };

  const DEFAULT_CC_OVERRIDE_SPEC = 'dynamic';
  let latestSnapshot = null;
  let snapshotReqSeq = 0;
  let appliedSnapshotSeq = 0;
  let mutationEpoch = 0;
  let activeMutations = 0;
  let getRemovedDraftCount = () => 0;
  let toastTimer = null;

  async function runWithMutationGuard(fn) {
    activeMutations += 1;
    mutationEpoch += 1;
    try {
      return await fn();
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
      mutationEpoch += 1;
    }
  }
  let activeI18n = {};
  let activeLang = 'zh-CN';
  let lastI18nSig = '';
  let lastContextSig = '';
  let lastContextStructSig = '';
  let lastQuotaSig = '';
  let lastQuotaStructSig = '';
  let lastAccountsSig = '';
  let lastAccountsStructSig = '';
  let lastModelStatusText = null;
  const renderStats = {
    i18nSkips: 0,
    contextSkips: 0,
    contextPatches: 0,
    contextRebuilds: 0,
    quotaSkips: 0,
    quotaPatches: 0,
    quotaRebuilds: 0,
    accountsSkips: 0,
    accountsPatches: 0,
    accountsRebuilds: 0
  };
  let resolveInitialI18n = null;
  const initialI18nReady = new Promise((resolve) => {
    resolveInitialI18n = resolve;
    setTimeout(resolve, 450);
  });

  function setTextIfChanged(el, nextText) {
    if (!el) return false;
    const str = String(nextText ?? '');
    if (el.textContent === str) return false;
    el.textContent = str;
    return true;
  }

  function setAttrIfChanged(el, attr, nextVal) {
    if (!el || typeof el.setAttribute !== 'function') return false;
    const str = String(nextVal ?? '');
    if (el.getAttribute?.(attr) === str) return false;
    el.setAttribute(attr, str);
    return true;
  }

  function setStyleIfChanged(el, prop, nextVal) {
    if (!el || !el.style) return false;
    const str = String(nextVal ?? '');
    if (el.style[prop] === str) return false;
    el.style[prop] = str;
    return true;
  }

  function st(key, vars = null, fallback = '') {
    let text = Object.prototype.hasOwnProperty.call(activeI18n, key) ? activeI18n[key] : (fallback || key);
    if (vars && typeof vars === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return String(text);
  }

  function applyI18nToSubtree(rootNode) {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return;
    for (const node of rootNode.querySelectorAll('[data-i18n]')) {
      const k = node.getAttribute('data-i18n');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) {
        const prefix = node.getAttribute('data-i18n-prefix') || '';
        setTextIfChanged(node, prefix + st(k));
      }
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-title]')) {
      const k = node.getAttribute('data-i18n-title');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) setAttrIfChanged(node, 'title', st(k));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-placeholder]')) {
      const k = node.getAttribute('data-i18n-placeholder');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) setAttrIfChanged(node, 'placeholder', st(k));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-aria]')) {
      const k = node.getAttribute('data-i18n-aria');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) setAttrIfChanged(node, 'aria-label', st(k));
    }
  }

  let syncCustomModelsDynamicText = null;

  function applyStaticSidecarI18n(snap) {
    const nextLang = snap && snap.panelLanguage ? String(snap.panelLanguage) : activeLang;
    const nextDir = snap && snap.isRtl ? 'rtl' : 'ltr';
    const hasDict = Boolean(snap && snap.i18n && typeof snap.i18n === 'object');
    let nextSig = `${nextLang}|${nextDir}|0`;
    if (hasDict) {
      try { nextSig = `${nextLang}|${nextDir}|${JSON.stringify(snap.i18n)}`; } catch { nextSig = `${nextLang}|${nextDir}|${Object.keys(snap.i18n).length}`; }
    }
    if (hasDict) {
      activeI18n = snap.i18n;
      if (resolveInitialI18n) {
        const fn = resolveInitialI18n;
        resolveInitialI18n = null;
        fn();
      }
    }
    if (nextSig === lastI18nSig) {
      renderStats.i18nSkips += 1;
      return;
    }
    lastI18nSig = nextSig;
    if (snap && snap.panelLanguage) {
      activeLang = nextLang;
      if (document.documentElement.lang !== activeLang) document.documentElement.lang = activeLang;
      if (document.documentElement.dir !== nextDir) document.documentElement.dir = nextDir;
    }
    applyI18nToSubtree(document);
    if (typeof syncCustomModelsDynamicText === 'function') {
      syncCustomModelsDynamicText();
    }
  }

  function getSidecarToken() {
    try {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.token === 'string' && injected.token) return injected.token;
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('token') || '';
    } catch {
      return '';
    }
  }

  function getConversationId() {
    try {
      if (window.sidecar && typeof window.sidecar.conversationId === 'string' && window.sidecar.conversationId) {
        return window.sidecar.conversationId;
      }
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.conversationId === 'string' && injected.conversationId) {
        return injected.conversationId;
      }
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('conversationId') || '';
    } catch {
      return '';
    }
  }

  async function apiPost(path, body) {
    const token = getSidecarToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-sidecar-token'] = token;
    const fetchFn = (window.sidecar && typeof window.sidecar.fetch === 'function')
      ? window.sidecar.fetch
      : fetch;
    const res = await fetchFn(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    let data = null;
    try { data = await res.json(); } catch { }
    if (!res.ok) {
      return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
    }
    return data || { ok: false, error: st('common.emptyResponse', null, 'Empty response') };
  }

  function bindActionButton(btn, fn) {
    if (!btn) return;
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await fn();
      } catch (err) {
        showToast(st('sidecar.opFailed', { err: err?.message || err }, `Error: ${err?.message || err}`));
      } finally {
        btn.disabled = false;
      }
    };
  }

  const modelPanel = document.getElementById('cv-model-panel');
  if (modelPanel) {
    const field = (name) => document.getElementById('cv-' + name);
    const list = field('providers');
    const tabsBar = field('provider-tabs');
    const controls = field('controls');
    const footerBar = field('footer-bar');
    const message = field('feedback');
    const protocols = {
      responses: 'OpenAI Responses',
      chat: 'OpenAI Chat Completions',
      claude: 'Anthropic Messages'
    };
    let loaded = false;
    let activeProviderTab = '';
    let saveFlashTimer = null;
    const refreshHooks = [];
    const closeChoicesHooks = [];

    function node(parent, tag, text = '', cls = '') {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }

    function i18nNode(parent, tag, i18nKey, fallback = '', cls = '', prefix = '') {
      const el = node(parent, tag, prefix + st(i18nKey, null, fallback), cls);
      if (i18nKey) {
        el.setAttribute('data-i18n', i18nKey);
        if (prefix) el.setAttribute('data-i18n-prefix', prefix);
      }
      return el;
    }

    function action(parent, labelOrKey, run, opts = {}) {
      const isKey = typeof labelOrKey === 'string' && labelOrKey.startsWith('sidecar.');
      const prefix = opts.prefix || '';
      const txt = isKey ? (prefix + st(labelOrKey, null, opts.fallback || '')) : String(labelOrKey || '');
      const btn = node(parent, 'button', txt, opts.cls || 'ag-sc-btn');
      btn.type = 'button';
      if (isKey) {
        btn.setAttribute('data-i18n', labelOrKey);
        if (prefix) btn.setAttribute('data-i18n-prefix', prefix);
      }
      btn.onclick = run;
      return btn;
    }

    function input(parent, key, labelSpec, value, kind = 'text', choices = null, extraCls = '') {
      const isCheck = kind === 'checkbox';
      const groupCls = (isCheck ? 'cv-check' : 'cv-field') + (extraCls ? ' ' + extraCls : '');
      const group = node(parent, 'label', '', groupCls);
      const isKey = labelSpec && typeof labelSpec === 'object' && labelSpec.key;
      const lblText = isKey ? st(labelSpec.key, null, labelSpec.fallback || '') : String(labelSpec || '');
      const el = document.createElement(choices ? 'select' : 'input');
      if (!isCheck) el.className = 'ag-sc-input';
      el.name = key;
      if (choices) {
        for (const [id, titleSpec] of Object.entries(choices)) {
          const optIsKey = titleSpec && typeof titleSpec === 'object' && titleSpec.key;
          const optTxt = optIsKey ? st(titleSpec.key, null, titleSpec.fallback || '') : String(titleSpec || '');
          const opt = node(el, 'option', optTxt);
          opt.value = id;
          if (optIsKey) opt.setAttribute('data-i18n', titleSpec.key);
        }
      } else {
        el.type = kind;
      }
      if (isCheck) el.checked = Boolean(value);
      else el.value = value ?? '';
      if (kind === 'number') el.min = '1';
      if (kind === 'password') el.autocomplete = 'new-password';

      const lblSpan = document.createElement('span');
      lblSpan.className = isCheck ? 'cv-check-text' : 'cv-field-label';
      lblSpan.textContent = lblText;
      if (isKey) lblSpan.setAttribute('data-i18n', labelSpec.key);

      if (isCheck) {
        group.append(el, lblSpan);
      } else {
        group.append(lblSpan, el);
      }
      return el;
    }

    const brands = [
      ['openai', /^(?:chatgpt|gpt|o[134]|codex|openai)(?:[-_.:\d]|$)/],
      ['claude', /^claude/],
      ['deepseek', /^deepseek/],
      ['gemini', /^gemini/],
      ['qwen', /^(?:qwen|qwq)/],
      ['grok', /^grok/],
      ['kimi', /^(kimi|moonshot)/],
      ['minimax', /^minimax/],
      ['zhipu', /^(glm|chatglm)/],
      ['mistral', /^(mistral|mixtral|codestral|devstral)/],
      ['meta', /^(meta-)?llama/]
    ];

    function attachBrandSvg(parent, brandKey) {
      const key = brandKey || 'custom';
      const old = parent.querySelector('.cv-logo');
      if (old?.dataset.brand === key) return;
      old?.remove();
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'cv-logo');
      svg.setAttribute('aria-hidden', 'true');
      svg.dataset.brand = key;
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', '#cv-logo-' + key);
      svg.append(use);
      parent.append(svg);
    }

    function modelLogo(parent, id) {
      const name = (id || '').trim().toLowerCase().split('/').pop();
      const brand = brands.find(([, pattern]) => pattern.test(name))?.[0] || 'custom';
      attachBrandSvg(parent, brand);
    }

    function createChevronSvg() {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'cv-chevron');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', 'M6 4l4 4-4 4');
      svg.append(p);
      return svg;
    }

    function fmtCompactCtx(val) {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return '';
      if (n >= 1000000) return `${Number((n / 1000000).toFixed(2))}M`;
      if (n >= 1000) return `${Math.round(n / 1000)}K`;
      return String(n);
    }

    let presets = [];
    let custom = null;
    let prices = {};
    const removed = new Map();
    getRemovedDraftCount = () => removed.size;
    const deepBases = () => presets.find((p) => p.preset === 'deepseek')?.bases || {};
    const officialDeep = (url) => Object.values(deepBases()).includes(url);
    const longGPT = (id) => /^(?:openai\/)?gpt-(?:5\.[6-9]|6)(?:[.-]|$)/i.test(id) && !/image/i.test(id);
    const effortKeys = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    const effortFallbacks = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max' };
    const getEffortSpecs = () => Object.fromEntries(effortKeys.map((k) => [k, { key: 'sidecar.cm.effort.' + k, fallback: effortFallbacks[k] }]));

    function countPaneItems(tabKey) {
      if (!list) return 0;
      const pane = list.querySelector(`.cv-tab-pane[data-tab-key="${tabKey}"]`);
      if (!pane) return 0;
      if (tabKey === 'custom') {
        return pane.querySelectorAll('[data-destination]').length;
      }
      return pane.querySelectorAll('.cv-models > details [name="enabled"]:checked').length;
    }

    function switchProviderTab(nextKey, { focusTab = false } = {}) {
      if (!list) return;
      const panes = Array.from(list.querySelectorAll(':scope > .cv-tab-pane'));
      if (!panes.length) return;
      const targetKey = panes.some((p) => p.dataset.tabKey === nextKey)
        ? nextKey
        : panes[0].dataset.tabKey;
      activeProviderTab = targetKey;
      for (const pane of panes) {
        const active = pane.dataset.tabKey === targetKey;
        pane.classList.toggle('is-tab-active', active);
        if (active && pane.tagName === 'DETAILS') pane.open = true;
      }
      if (tabsBar) {
        for (const btn of tabsBar.querySelectorAll('.cv-tab-pill')) {
          const active = btn.dataset.tabTarget === targetKey;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-selected', active ? 'true' : 'false');
          btn.tabIndex = active ? 0 : -1;
          if (active && focusTab && typeof btn.focus === 'function') {
            btn.focus();
          }
        }
      }
    }

    function updateProviderTabCounts() {
      if (!tabsBar) return;
      for (const btn of tabsBar.querySelectorAll('.cv-tab-pill')) {
        const key = btn.dataset.tabTarget;
        const badge = btn.querySelector('.cv-tab-count');
        if (!badge) continue;
        const cnt = countPaneItems(key);
        const cntStr = String(cnt);
        if (badge.textContent !== cntStr) badge.textContent = cntStr;
        const nextHidden = cnt <= 0;
        if (badge.hidden !== nextHidden) badge.hidden = nextHidden;
      }
    }

    function rebuildProviderTabs() {
      if (!tabsBar || !list) return;
      tabsBar.replaceChildren();
      const panes = Array.from(list.querySelectorAll(':scope > .cv-tab-pane'));
      for (const pane of panes) {
        const key = pane.dataset.tabKey;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cv-tab-pill';
        btn.setAttribute('role', 'tab');
        btn.tabIndex = -1;
        btn.dataset.tabTarget = key;
        const iconHolder = node(btn, 'span');
        const brandKey = ['openai', 'deepseek', 'claude'].includes(key) ? key : 'custom';
        attachBrandSvg(iconHolder, brandKey);
        if (key === 'custom') {
          i18nNode(btn, 'span', 'sidecar.cm.customProviders', 'Custom Providers');
        } else {
          const presetObj = presets.find((x) => x.preset === key);
          node(btn, 'span', presetObj?.name || key);
        }
        const countBadge = node(btn, 'span', '0', 'cv-tab-count');
        countBadge.hidden = true;
        btn.onclick = () => switchProviderTab(key);
        btn.addEventListener('keydown', (ev) => {
          const pills = Array.from(tabsBar.querySelectorAll('.cv-tab-pill'));
          if (pills.length <= 1) return;
          const curIdx = pills.indexOf(btn);
          if (curIdx < 0) return;
          const isRtl = document.documentElement?.dir === 'rtl';
          let nextIdx = -1;
          if (ev.key === 'ArrowRight') {
            nextIdx = (curIdx + (isRtl ? -1 : 1) + pills.length) % pills.length;
          } else if (ev.key === 'ArrowLeft') {
            nextIdx = (curIdx + (isRtl ? 1 : -1) + pills.length) % pills.length;
          } else if (ev.key === 'Home') {
            nextIdx = 0;
          } else if (ev.key === 'End') {
            nextIdx = pills.length - 1;
          }
          if (nextIdx < 0) return;
          ev.preventDefault();
          const nextBtn = pills[nextIdx];
          if (nextBtn?.dataset?.tabTarget) {
            switchProviderTab(nextBtn.dataset.tabTarget, { focusTab: true });
          }
        });
        tabsBar.append(btn);
      }
      updateProviderTabCounts();
      if (!activeProviderTab || !panes.some((p) => p.dataset.tabKey === activeProviderTab)) {
        const withActiveModels = panes.find((p) => p.dataset.tabKey !== 'custom' && countPaneItems(p.dataset.tabKey) > 0)
          || panes.find((p) => p.dataset.tabKey === 'custom' && countPaneItems('custom') > 0)
          || panes[0];
        activeProviderTab = withActiveModels ? withActiveModels.dataset.tabKey : '';
      }
      if (activeProviderTab) switchProviderTab(activeProviderTab);
    }

    function addProvider(p = {}, preset = null) {
      const effortSpecs = getEffortSpecs();
      const parentContainer = preset ? list : custom;
      const card = node(parentContainer, 'details', '', preset ? 'cv-provider cv-tab-pane' : 'cv-provider');
      const summary = node(card, 'summary', '', preset ? 'cv-pane-summary' : '');
      if (!preset) summary.append(createChevronSvg());
      const title = node(summary, 'span', p.name || preset?.name || p.id || st('sidecar.cm.newProvider', null, 'New provider'));
      if (!preset && !p.name && !p.id) title.setAttribute('data-i18n', 'sidecar.cm.newProvider');

      card.open = Boolean(preset) || !p.id;
      card.dataset.destination = JSON.stringify([p.protocol, p.baseUrl]);
      if (preset) {
        card.dataset.preset = preset.preset;
        card.dataset.tabKey = preset.preset;
      }
      if (p.deepseek) card.dataset.deepseek = '1';
      if (p.id) card.dataset.saved = '1';

      const fields = node(card, 'div', '', 'cv-fields');
      const id = input(
        fields,
        'id',
        { key: 'sidecar.cm.providerId', fallback: 'Provider ID' },
        p.id || (preset ? 'official_' + preset.preset : 'custom_' + crypto.randomUUID().slice(0, 8)),
        'text',
        null,
        preset ? 'cv-field-preset-id' : ''
      );
      id.readOnly = Boolean(p.id || preset);

      const name = input(
        fields,
        'name',
        { key: 'sidecar.cm.providerName', fallback: 'Provider Name' },
        p.name || preset?.name || p.id
      );
      name.oninput = () => {
        title.removeAttribute('data-i18n');
        title.textContent = name.value.trim() || id.value;
      };

      const choices = preset?.preset === 'openai'
        ? { responses: 'Responses', chat: 'Chat Completions' }
        : (preset?.preset === 'deepseek'
          ? protocols
          : (preset ? { [preset.protocol]: protocols[preset.protocol] } : protocols));
      const protocol = input(
        fields,
        'protocol',
        { key: 'sidecar.cm.protocol', fallback: 'Protocol' },
        p.protocol || preset?.protocol || 'responses',
        'text',
        choices
      );

      const base = input(
        fields,
        'baseUrl',
        { key: 'sidecar.cm.baseUrl', fallback: 'API Base URL' },
        p.baseUrl || preset?.baseUrl,
        'url'
      );
      base.placeholder = 'https://example.com/v1';

      const key = input(
        fields,
        'apiKey',
        { key: 'sidecar.cm.apiKeyLabel', fallback: 'API Key' },
        '',
        'password'
      );
      const initialKeyKey = p.id ? 'sidecar.cm.keyKeep' : 'sidecar.cm.keyEnter';
      key.placeholder = st(initialKeyKey, null, p.id ? 'Leave blank to keep key' : 'Enter API key');
      key.setAttribute('data-i18n-placeholder', initialKeyKey);

      const metaBar = node(fields, 'div', '', 'cv-provider-meta-bar');
      const endpointWrap = node(metaBar, 'div', '', 'cv-endpoint-wrap');
      i18nNode(endpointWrap, 'span', 'sidecar.cm.endpointPreview', 'Endpoint', 'cv-endpoint-tag');
      const endpoint = node(endpointWrap, 'div', '', 'cv-endpoint');

      const togglesWrap = node(metaBar, 'div', '', 'cv-provider-toggles');
      input(togglesWrap, 'enabled', { key: 'sidecar.cm.enableProvider', fallback: 'Enable provider' }, p.enabled !== false, 'checkbox');
      const lan = input(togglesWrap, 'allowLanHttp', { key: 'sidecar.cm.allowLanHttp', fallback: 'Allow plaintext LAN HTTP' }, p.allowLanHttp, 'checkbox');

      if (preset?.preset === 'openai') {
        i18nNode(fields, 'div', 'sidecar.cm.openaiToolsNote', 'Some models only support tool calls over Responses API.', 'ag-sc-row-desc cv-note-line');
      }

      const actions = node(card, 'div', '', 'cv-actions');
      const hint = node(card, 'div', '', 'ag-sc-row-desc');
      const choicesList = document.createElement('div');
      choicesList.className = 'cv-choice';
      choicesList.setAttribute('aria-label', st('sidecar.cm.detectedModels', null, 'Detected models'));
      choicesList.setAttribute('data-i18n-aria', 'sidecar.cm.detectedModels');
      const models = node(card, 'div', '', 'cv-models');
      const emptyHint = i18nNode(card, 'div', 'sidecar.cm.emptyModelsHint', 'No models configured yet. Use Auto-Detect Models or Add Model.', 'cv-empty-hint');

      function syncEmptyHintAndCounts() {
        emptyHint.hidden = models.children.length > 0;
        updateProviderTabCounts();
      }

      let detection = 0;
      let choicesTriggerBtn = null;
      let choicesDocKeyHandler = null;
      let choicesLocalKeyHandler = null;
      function closeChoices(opts = null) {
        const restoreFocus = Boolean(opts && opts.restoreFocus === true);
        const triggerBtn = choicesTriggerBtn;
        detection++;
        if (choicesLocalKeyHandler) {
          choicesList.removeEventListener('keydown', choicesLocalKeyHandler);
          choicesLocalKeyHandler = null;
        }
        if (choicesDocKeyHandler) {
          document.removeEventListener('keydown', choicesDocKeyHandler);
          choicesDocKeyHandler = null;
        }
        choicesTriggerBtn = null;
        choicesList.remove();
        choicesList.replaceChildren();
        hint.textContent = '';
        if (restoreFocus && triggerBtn && triggerBtn.isConnected && typeof triggerBtn.focus === 'function') {
          triggerBtn.focus();
        }
      }
      closeChoicesHooks.push(() => closeChoices());
      card.addEventListener('toggle', () => { if (!card.open) closeChoices(); });

      function showChoices(entries, triggerBtn = null) {
        if (choicesLocalKeyHandler) {
          choicesList.removeEventListener('keydown', choicesLocalKeyHandler);
          choicesLocalKeyHandler = null;
        }
        if (choicesDocKeyHandler) {
          document.removeEventListener('keydown', choicesDocKeyHandler);
          choicesDocKeyHandler = null;
        }
        choicesTriggerBtn = triggerBtn || choicesTriggerBtn || autoDetectBtn || null;
        choicesList.replaceChildren();
        choicesList.tabIndex = -1;
        const toolbar = node(choicesList, 'div', '', 'cv-actions');
        const results = node(choicesList, 'div', '', 'cv-results');
        const count = node(choicesList, 'div', '', 'ag-sc-row-desc');
        const rowsFor = (mid) => [...models.children].filter((row) => row.querySelector('[name=id]').value.trim() === mid);
        const items = entries.map(({ model }) => {
          const mid = model.id;
          const label = node(results, 'label', '', 'cv-check');
          const box = node(label, 'input');
          box.type = 'checkbox';
          box.checked = rowsFor(mid).length > 0;
          modelLogo(label, mid);
          node(label, 'span', mid);
          return { box, model };
        });
        function update() {
          for (const { box, model } of items) {
            const rows = rowsFor(model.id);
            if (!box.checked) rows.forEach(removeModel);
            else if (!rows.length) {
              const restore = [...removed.values()].filter((x) => x.owner === models && x.id === model.id);
              if (restore.length) for (const x of restore) x.undo();
              else addModel({ ...model, enabled: true });
            }
          }
          count.textContent = st(
            'sidecar.cm.detectCount',
            { total: items.length, selected: items.filter((x) => x.box.checked).length },
            `${items.length} total, ${items.filter((x) => x.box.checked).length} selected`
          );
          syncEmptyHintAndCounts();
        }
        action(toolbar, 'sidecar.cm.selectAll', () => {
          for (const { box } of items) box.checked = true;
          update();
        }, { fallback: 'Select All', cls: 'ag-sc-btn ag-sc-btn-ghost' });
        action(toolbar, 'sidecar.cm.deselectAll', () => {
          for (const { box } of items) box.checked = false;
          update();
        }, { fallback: 'Deselect All', cls: 'ag-sc-btn ag-sc-btn-ghost' });
        action(toolbar, 'sidecar.cm.done', () => closeChoices({ restoreFocus: true }), { fallback: 'Done', cls: 'ag-sc-btn ag-sc-btn-primary' });
        results.onchange = update;
        update();
        card.insertBefore(choicesList, models);
        update();
        const handleEscape = (ev) => {
          if (!ev || ev.isComposing || ev.keyCode === 229 || ev.key !== 'Escape') return;
          if (!choicesList.isConnected) {
            closeChoices();
            return;
          }
          ev.preventDefault();
          ev.stopPropagation();
          closeChoices({ restoreFocus: true });
        };
        choicesLocalKeyHandler = handleEscape;
        choicesDocKeyHandler = handleEscape;
        choicesList.addEventListener('keydown', choicesLocalKeyHandler);
        document.addEventListener('keydown', choicesDocKeyHandler);
        const firstInteractive = choicesList.querySelector('input[type="checkbox"], button') || choicesList;
        if (firstInteractive && typeof firstInteractive.focus === 'function') {
          firstInteractive.focus();
        }
      }

      const autoDetectBtn = action(actions, 'sidecar.cm.autoDetect', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        closeChoices();
        const request = detection;
        hint.textContent = st('sidecar.cm.detectingCatalog', null, 'Loading model catalog…');
        try {
          const provider = { ...read(fields), preset: preset?.preset };
          const result = await apiPost('/api/custom-models', { detect: provider });
          if (request !== detection) return;
          if (!result.ok) throw Error(result.error);
          if (JSON.stringify(provider) !== JSON.stringify({ ...read(fields), preset: preset?.preset })) {
            throw Error(st('sidecar.cm.configChangedRedetect', null, 'Settings changed, please detect again'));
          }
          showChoices(result.entries, btn);
          hint.textContent = st('sidecar.cm.detectHint', null, 'Check to add, uncheck to remove. Click Save to apply.');
        } catch (err) {
          if (request === detection) hint.textContent = err.message || st('sidecar.cm.detectFailed', null, 'Detection failed');
        } finally {
          btn.disabled = false;
        }
      }, { fallback: 'Auto-Detect Models', cls: 'ag-sc-btn ag-sc-btn-ghost' });

      if (preset) {
        action(actions, 'sidecar.cm.restorePreset', () => {
          base.value = preset.baseUrl;
          protocol.value = preset.protocol;
          resetDestination();
          for (const m of preset.models) {
            const row = [...models.children].find((el) => el.dataset.originalId === m.id);
            const current = row || [...models.children].find((el) => el.querySelector('[name=id]').value.trim() === m.id);
            if (!current) continue;
            const prior = current ? read(current) : {};
            current?.remove();
            addModel({
              ...m,
              pricing: customRates(current, prior),
              slot: current.dataset.slot != null ? Number(current.dataset.slot) : undefined,
              enabled: prior.enabled ?? false,
              roles: ['orchestrator', 'executor'].filter((k) => prior[k])
            });
          }
          syncEmptyHintAndCounts();
          hint.textContent = st('sidecar.cm.presetRestored', null, 'Restored official URL and model specs while keeping enabled state and extra models.');
        }, { fallback: 'Restore Official Presets', cls: 'ag-sc-btn ag-sc-btn-ghost' });
      }

      action(actions, 'sidecar.cm.manualAddModel', () => {
        closeChoices();
        addModel({}, true);
        syncEmptyHintAndCounts();
      }, { fallback: 'Add Model', prefix: '+ ', cls: 'ag-sc-btn ag-sc-btn-ghost' });

      if (!p.id && !preset) {
        action(actions, 'sidecar.cm.removeDraft', () => {
          closeChoices();
          for (const [rowKey, entry] of removed.entries()) {
            if (entry && entry.owner === models) {
              removed.delete(rowKey);
            }
          }
          card.remove();
          updateProviderTabCounts();
          syncCustomEmptyState();
        }, { fallback: 'Remove Draft', cls: 'ag-sc-btn cv-btn-danger' });
      }

      function refresh() {
        if (!/^http:\/\//i.test(base.value)) lan.checked = false;
        const url = base.value.trim().replace(/\/+$/, '');
        const routeSuffix = {
          responses: 'responses',
          chat: 'chat/completions',
          claude: url === deepBases().claude ? 'v1/messages' : 'messages'
        };
        endpoint.textContent = url ? `${url}/${routeSuffix[protocol.value] || ''}` : '--';
        const changed = !(officialDeep(p.baseUrl) && officialDeep(base.value))
          && (p.baseUrl !== base.value.trim() || (p.protocol !== protocol.value && !(preset?.preset === 'openai' && base.value === preset.baseUrl)));
        const phKey = changed ? 'sidecar.cm.keyRequiredNew' : (p.id ? 'sidecar.cm.keyKeep' : 'sidecar.cm.keyEnter');
        key.placeholder = st(phKey, null, changed ? 'API key required for new URL or protocol' : 'Leave blank to keep key');
        key.setAttribute('data-i18n-placeholder', phKey);
        lan.parentElement.hidden = !base.value.startsWith('http://');
        for (const el of models.querySelectorAll('[data-protocol]')) {
          el.hidden = !el.dataset.protocol.split(' ').includes(protocol.value);
        }
        syncEmptyHintAndCounts();
      }
      refreshHooks.push(refresh);

      function resetDestination(keepKey = false) {
        closeChoices();
        if (key.value && !keepKey && !(preset?.preset === 'openai' && base.value === preset.baseUrl && document.activeElement === protocol)) {
          key.value = '';
          message.textContent = st('sidecar.cm.destChangedReenterKey', null, 'Destination changed, please re-enter API key');
        }
        lan.checked = false;
        refresh();
      }

      protocol.onchange = () => {
        const deep = officialDeep(base.value);
        if (deep) base.value = deepBases()[protocol.value];
        resetDestination(deep);
      };
      base.oninput = () => resetDestination();
      key.oninput = closeChoices;

      function removeModel(row) {
        const mid = row.querySelector('[name=id]').value.trim();
        const undo = action(
          card,
          st('sidecar.cm.undoRemove', { name: mid || st('sidecar.cm.draft', null, 'draft') }, `Undo remove ${mid || 'draft'}`),
          () => {
            removed.delete(row);
            models.append(row);
            undo.remove();
            refresh();
          },
          { cls: 'ag-sc-btn ag-sc-btn-ghost' }
        );
        removed.set(row, {
          owner: models,
          id: mid,
          undo: () => undo.click(),
          record: row.dataset.slot == null ? null : { provider: p.id, id: row.dataset.originalId, slot: Number(row.dataset.slot) }
        });
        undo.addEventListener('click', (e) => { if (e.isTrusted) closeChoices(); });
        row.remove();
        syncEmptyHintAndCounts();
      }

      function customRates(row, data) {
        const entries = Object.entries(data).filter(([k]) => k.startsWith('price_'));
        for (const [k] of entries) delete data[k];
        if (row.querySelector('.cv-pricing')?.dataset.custom) {
          return Object.fromEntries(entries.map(([k, v]) => [k.slice(6), v]));
        }
      }

      function addModel(m = {}, open = false) {
        const row = node(models, 'details', '', 'cv-fields cv-model-card');
        row.open = open || !m.id;
        const summary = node(row, 'summary', '', 'cv-model-summary');
        const sumLeft = node(summary, 'span', '', 'cv-model-summary-left');
        sumLeft.append(createChevronSvg());
        const logo = node(sumLeft, 'span');
        const caption = node(sumLeft, 'span', m.label || m.upstreamId || m.id || st('sidecar.cm.addModelTitle', null, 'New model'));
        if (!m.label && !m.upstreamId && !m.id) caption.setAttribute('data-i18n', 'sidecar.cm.addModelTitle');
        const sumMeta = node(summary, 'span', '', 'cv-model-summary-meta');
        const ctxChip = node(sumMeta, 'span', '', 'cv-model-chip');

        modelLogo(logo, m.upstreamId || m.id);
        if (m.slot != null) {
          row.dataset.slot = m.slot;
          row.dataset.originalId = m.id;
        }
        if (m.upstreamId) {
          row.dataset.upstreamId = m.upstreamId;
        }

        const bodyGrid = node(row, 'div', '', 'cv-model-body');
        const modelId = input(bodyGrid, 'id', { key: 'sidecar.cm.modelId', fallback: 'Model ID' }, m.upstreamId || m.id);
        const labelInp = input(bodyGrid, 'label', { key: 'sidecar.cm.displayName', fallback: 'Display Name' }, m.label);
        const context = input(bodyGrid, 'context', { key: 'sidecar.cm.contextLength', fallback: 'Context Length' }, m.context, 'number');
        context.placeholder = '128000';

        const mode = input(bodyGrid, '', { key: 'sidecar.cm.gptCtxMode', fallback: 'GPT Context Mode' }, '', 'text', {
          '272000': { key: 'sidecar.cm.gptCtx272', fallback: '272K (default)' },
          '1050000': { key: 'sidecar.cm.gptCtx1m', fallback: '1.05M (long context)' },
          custom: { key: 'sidecar.cm.custom', fallback: 'Custom' }
        });
        const warning = i18nNode(bodyGrid, 'div', 'sidecar.cm.gptCtxWarn', 'Above 272K may incur 2x pricing. Verify endpoint supports long context.', 'ag-sc-row-desc cv-field-wide');

        function syncChip() {
          const cTxt = fmtCompactCtx(context.value);
          ctxChip.textContent = cTxt;
          ctxChip.hidden = !cTxt;
        }

        function syncContext() {
          const gpt = longGPT(modelId.value.trim());
          mode.parentElement.hidden = warning.hidden = !gpt;
          if (gpt && !context.value) context.value = '272000';
          mode.value = ['272000', '1050000'].includes(context.value) ? context.value : 'custom';
          syncChip();
        }
        mode.onchange = () => {
          if (mode.value === 'custom') context.focus();
          else { context.value = mode.value; syncChip(); }
        };
        context.onchange = syncContext;
        modelId.oninput = syncContext;
        syncContext();

        input(bodyGrid, 'output', { key: 'sidecar.cm.maxOutput', fallback: 'Max Output' }, m.output, 'number').placeholder = '8192';

        const effortOptions = { '': { key: 'sidecar.cm.providerDefault', fallback: 'Provider default' }, ...effortSpecs };
        if (m.effort && !Object.hasOwn(effortOptions, m.effort)) effortOptions[m.effort] = m.effort;
        input(bodyGrid, 'effort', { key: 'sidecar.cm.defaultEffort', fallback: 'Default Thinking Effort' }, m.effort, 'text', effortOptions);

        const budget = input(bodyGrid, 'budget', { key: 'sidecar.cm.thinkingBudget', fallback: 'Thinking Budget' }, m.budget, 'number');
        budget.parentElement.dataset.protocol = 'claude';
        if (modelId.value === 'claude-opus-4-5-20251101') {
          const dl = node(bodyGrid, 'datalist');
          dl.id = 'budget-' + crypto.randomUUID();
          for (const n of [5000, 13000, 18000]) node(dl, 'option').value = n;
          budget.setAttribute('list', dl.id);
        }

        const thinking = input(bodyGrid, 'thinking', { key: 'sidecar.cm.deepseekThinking', fallback: 'DeepSeek Thinking' }, m.thinking == null ? '' : String(m.thinking), 'text', {
          '': { key: 'sidecar.cm.default', fallback: 'Default' },
          true: { key: 'sidecar.cm.on', fallback: 'On' },
          false: { key: 'sidecar.cm.off', fallback: 'Off' }
        });
        function updateThinking() {
          thinking.parentElement.hidden = !(p.deepseek || preset?.preset === 'deepseek' || /deepseek/i.test(modelId.value));
        }
        modelId.addEventListener('input', updateThinking);
        updateThinking();

        i18nNode(bodyGrid, 'div', 'sidecar.cm.levelsHint', 'Native picker effort levels (select at least 2 including default)', 'ag-sc-row-desc cv-field-wide');
        const levels = node(bodyGrid, 'div', '', 'cv-flags');
        for (const [eid, spec] of Object.entries(effortSpecs)) {
          input(levels, 'level_' + eid, spec, m.levels?.includes(eid), 'checkbox');
        }

        const flags = node(bodyGrid, 'div', '', 'cv-flags');
        const enabledBox = input(flags, 'enabled', { key: 'sidecar.cm.flagEnabled', fallback: 'Enabled' }, m.enabled !== false, 'checkbox');
        enabledBox.addEventListener('change', updateProviderTabCounts);
        input(flags, 'tools', { key: 'sidecar.cm.allowTools', fallback: 'Allow tool calls' }, m.tools !== false, 'checkbox');
        input(flags, 'vision', { key: 'sidecar.cm.flagVision', fallback: 'Vision' }, m.vision, 'checkbox');
        input(flags, 'orchestrator', { key: 'sidecar.cm.flagOrchestrator', fallback: 'Orchestrator' }, m.roles?.includes('orchestrator'), 'checkbox');
        input(flags, 'executor', { key: 'sidecar.cm.flagExecutor', fallback: 'Executor' }, m.roles?.includes('executor'), 'checkbox');
        input(flags, 'codex', { key: 'sidecar.cm.codexCompat', fallback: 'Codex compatibility mode' }, m.codex, 'checkbox').parentElement.dataset.protocol = 'responses';

        const pricing = node(bodyGrid, 'details', '', 'cv-pricing');
        const priceTitle = node(pricing, 'summary');
        let currentPriceCustom = Boolean(m.pricing);
        function syncPriceSummaryText() {
          const mid = modelId.value.trim().toLowerCase().split('/').pop();
          const hasDefaults = Object.hasOwn(prices, mid);
          const tag = currentPriceCustom
            ? st('sidecar.cm.custom', null, 'Custom')
            : (hasDefaults ? st('sidecar.cm.priceRef', null, 'Reference') : st('sidecar.cm.priceUnset', null, 'Unpriced'));
          priceTitle.replaceChildren(createChevronSvg());
          node(priceTitle, 'span', `${st('sidecar.cm.apiPricing', null, 'API Pricing')} · ${tag}`);
        }
        refreshHooks.push(syncPriceSummaryText);

        function priceFields(override) {
          const mid = modelId.value.trim().toLowerCase().split('/').pop();
          const defaults = Object.hasOwn(prices, mid) ? prices[mid] : null;
          const values = override || defaults || {};
          pricing.replaceChildren(priceTitle);
          function mark(isCustom) {
            currentPriceCustom = Boolean(isCustom);
            pricing.dataset.custom = isCustom ? '1' : '';
            syncPriceSummaryText();
          }
          mark(Boolean(override));
          i18nNode(pricing, 'div', 'sidecar.cm.pricingNote', 'USD / 1M tokens · Re-estimates history with current rates. Blank cache rate uses input rate.', 'ag-sc-row-desc');
          const pFields = node(pricing, 'div', '', 'cv-fields');
          const priceSpecs = {
            input: { key: 'sidecar.cm.priceInput', fallback: 'Input' },
            output: { key: 'sidecar.cm.priceOutput', fallback: 'Output' },
            cache: { key: 'sidecar.cm.priceCache', fallback: 'Cache Read' },
            write: { key: 'sidecar.cm.priceWrite', fallback: 'Cache Write' },
            threshold: { key: 'sidecar.cm.priceThreshold', fallback: 'Input threshold (incl. cache, blank to disable)' },
            inputFactor: { key: 'sidecar.cm.priceInputFactor', fallback: 'Over-threshold input multiplier' },
            outputFactor: { key: 'sidecar.cm.priceOutputFactor', fallback: 'Over-threshold output multiplier' },
            peakFactor: { key: 'sidecar.cm.pricePeakFactor', fallback: 'Scheduled window multiplier' }
          };
          for (const [pk, spec] of Object.entries(priceSpecs)) {
            const el = input(pFields, 'price_' + pk, spec, values[pk], 'number');
            el.min = '0';
            el.step = pk === 'threshold' ? '1' : 'any';
            if (pk.endsWith('Factor')) el.placeholder = '1';
          }
          input(pFields, 'price_scope', { key: 'sidecar.cm.priceScope', fallback: 'Long-context billing scope' }, values.scope || 'whole', 'text', {
            whole: { key: 'sidecar.cm.scopeWhole', fallback: 'Whole request' },
            excess: { key: 'sidecar.cm.scopeExcess', fallback: 'Excess input only (pro-rated)' }
          });
          input(pFields, 'price_windows', { key: 'sidecar.cm.priceWindows', fallback: 'UTC billing windows (comma-separated)' }, values.windows).placeholder = '01:00-04:00,06:00-10:00';
          input(pFields, 'price_workdays', { key: 'sidecar.cm.priceWorkdays', fallback: 'Mon–Fri only, excluding CN holidays (2026–2027)' }, values.workdays, 'checkbox', null, 'cv-field-wide');
          if (defaults?.windows) {
            i18nNode(pricing, 'div', 'sidecar.cm.deepseekPeakNote', 'DeepSeek default peak hours: Beijing time 09:00–12:00, 14:00–18:00.', 'ag-sc-row-desc');
          }
          pFields.oninput = () => mark(true);
          action(pricing, 'sidecar.cm.restoreRefPrice', () => priceFields(), { fallback: 'Restore Reference Price', cls: 'ag-sc-btn ag-sc-btn-ghost' });
        }
        priceFields(m.pricing);
        modelId.addEventListener('change', () => { if (!pricing.dataset.custom) priceFields(); });

        const modelActions = node(bodyGrid, 'div', '', 'cv-actions cv-field-wide');
        action(modelActions, 'sidecar.cm.removeModel', () => {
          closeChoices();
          removeModel(row);
        }, { fallback: 'Remove Model', cls: 'ag-sc-btn cv-btn-danger' });

        row.oninput = (e) => {
          const nextTitle = labelInp.value || modelId.value;
          if (nextTitle) {
            caption.removeAttribute('data-i18n');
            caption.textContent = nextTitle;
          } else {
            caption.setAttribute('data-i18n', 'sidecar.cm.addModelTitle');
            caption.textContent = st('sidecar.cm.addModelTitle', null, 'New model');
          }
          if (e.target === modelId) {
            const trimmedModelId = modelId.value.trim();
            if (row.dataset.originalId && trimmedModelId === row.dataset.originalId) {
              delete row.dataset.upstreamId;
            }
            modelLogo(logo, modelId.value);
            closeChoices();
          }
          syncChip();
        };
        refresh();
      }

      for (const m of p.models || []) addModel(m);
      refresh();
    }

    let customEmptyHint = null;
    let lastModelsConfigSig = '';
    function syncCustomEmptyState() {
      if (!custom || !customEmptyHint) return;
      const nextHidden = custom.querySelectorAll('[data-destination]').length > 0;
      if (customEmptyHint.hidden !== nextHidden) customEmptyHint.hidden = nextHidden;
    }

    function render(config, { force = false } = {}) {
      let nextCfgSig = '';
      try { nextCfgSig = JSON.stringify({ config, presets }); } catch { nextCfgSig = String(Date.now()); }
      if (!force && nextCfgSig && nextCfgSig === lastModelsConfigSig && list.children.length > 0) {
        updateProviderTabCounts();
        controls.disabled = false;
        return;
      }
      for (const fn of closeChoicesHooks) {
        try { fn(); } catch { }
      }
      closeChoicesHooks.length = 0;
      lastModelsConfigSig = nextCfgSig;
      removed.clear();
      refreshHooks.length = 0;
      field('model-enabled').checked = Boolean(config.enabled);
      list.replaceChildren();
      for (const preset of presets) {
        addProvider(config.providers.find((x) => x.preset === preset.preset) || {}, preset);
      }
      custom = node(list, 'div', '', 'cv-provider cv-custom-group cv-tab-pane');
      custom.dataset.tabKey = 'custom';
      customEmptyHint = i18nNode(custom, 'div', 'sidecar.cm.emptyCustomHint', 'No custom providers yet. Add a compatible endpoint below.', 'cv-empty-hint');
      for (const p of config.providers.filter((x) => !x.preset)) {
        addProvider(p);
      }
      const addCustomBar = node(custom, 'div', '', 'cv-actions');
      action(addCustomBar, 'sidecar.cm.addCustomProvider', () => {
        addProvider();
        syncCustomEmptyState();
        updateProviderTabCounts();
      }, { fallback: 'Add Custom Provider', prefix: '+ ', cls: 'ag-sc-btn ag-sc-btn-ghost' });
      syncCustomEmptyState();
      rebuildProviderTabs();
      controls.disabled = false;
    }

    syncCustomModelsDynamicText = () => {
      for (const fn of refreshHooks) {
        try { fn(); } catch { }
      }
      updateProviderTabCounts();
    };

    function read(container) {
      const out = {};
      for (const el of container.querySelectorAll('input,select')) {
        if (!el.name || el.parentElement.hidden) continue;
        if (el.type === 'checkbox') out[el.name] = el.checked;
        else if (el.value.trim()) out[el.name] = el.type === 'number' ? Number(el.value) : el.value.trim();
        if (!el.validity.valid) throw Error(st('sidecar.cm.errInvalidUrlOrNum', null, 'Please check URL and number ranges'));
      }
      return out;
    }

    async function loadCustomModelsOnce() {
      if (!modelPanel.open || loaded) return;
      loaded = true;
      try {
        await initialI18nReady;
        const result = await apiPost('/api/custom-models', {});
        if (!result.config) throw Error();
        prices = result.prices || prices;
        presets = result.presets || presets;
        render(result.config, { force: true });
        message.textContent = '';
      } catch {
        loaded = false;
        message.textContent = st('sidecar.cm.errLoadFailed', null, 'Failed to load settings. Check config and expand again.');
      }
    }

    modelPanel.ontoggle = () => {
      if (modelPanel.open) void loadCustomModelsOnce();
    };

    const saveBtn = action(footerBar || controls, 'sidecar.cm.saveConfig', async () => {
      if (controls.disabled) return;
      try {
        const providers = Array.from(list.querySelectorAll('[data-destination]'), (card) => {
          try {
            const p = read(card.querySelector('.cv-fields'));
            if (card.dataset.deepseek) p.deepseek = true;
            if (card.dataset.preset) p.preset = card.dataset.preset;
            if (card.dataset.preset && !card.dataset.saved && !p.apiKey && !card.querySelector('.cv-models [name=enabled]:checked')) return null;
            if (!p.id || !p.baseUrl) throw Error(st('sidecar.cm.errNeedIdAndUrl', null, 'Provider ID and Base URL are required'));
            if (!/^[a-zA-Z0-9_-]{1,64}$/.test(p.id)) throw Error(st('sidecar.cm.errInvalidId', null, 'Provider ID allows 1–64 letters, digits, underscores or hyphens'));
            const sameOfficial = (officialDeep(p.baseUrl) && officialDeep(JSON.parse(card.dataset.destination)[1]))
              || (p.preset === 'openai' && p.baseUrl === 'https://api.openai.com/v1' && JSON.parse(card.dataset.destination)[1] === p.baseUrl);
            if (!sameOfficial && card.dataset.destination !== JSON.stringify([p.protocol, p.baseUrl]) && !p.apiKey) {
              throw Error(st('sidecar.cm.errNeedKey', { id: p.id }, `${p.id} requires an API key`));
            }
            p.models = Array.from(card.querySelector('.cv-models').children, (row) => {
              const m = read(row);
              const pricing = customRates(row, m);
              if (pricing) m.pricing = pricing;
              if (row.dataset.slot == null && !m.enabled && card.dataset.preset) return null;
              if (!m.id) throw Error(st('sidecar.cm.errNeedModelId', { id: p.id }, `${p.id} is missing a Model ID`));
              if (row.dataset.originalId && row.dataset.originalId !== m.id) {
                m.upstreamId = m.id;
                m.id = row.dataset.originalId;
              } else {
                delete m.upstreamId;
                delete row.dataset.upstreamId;
              }
              if (row.dataset.slot != null) m.slot = Number(row.dataset.slot);
              m.levels = effortKeys.filter((k) => m['level_' + k]);
              for (const k of Object.keys(m)) if (k.startsWith('level_')) delete m[k];
              if (m.levels.length === 1) throw Error(st('sidecar.cm.errMinTwoLevels', null, 'Select at least 2 effort levels, or deselect all for fixed effort'));
              m.roles = ['orchestrator', 'executor'].filter((role) => m[role]);
              delete m.orchestrator;
              delete m.executor;
              if (m.thinking != null) m.thinking = m.thinking === 'true';
              return m;
            }).filter(Boolean);
            if (!p.models.length && !p.preset && !card.dataset.saved) {
              throw Error(st('sidecar.cm.errNeedOneModel', null, 'Please enable at least one model'));
            }
            return p;
          } catch (cardErr) {
            const ownerTab = card.closest('.cv-tab-pane')?.dataset.tabKey;
            if (ownerTab) switchProviderTab(ownerTab);
            throw cardErr;
          }
        }).filter(Boolean);

        function customRates(row, data) {
          const entries = Object.entries(data).filter(([k]) => k.startsWith('price_'));
          for (const [k] of entries) delete data[k];
          if (row.querySelector('.cv-pricing')?.dataset.custom) {
            return Object.fromEntries(entries.map(([k, v]) => [k.slice(6), v]));
          }
        }

        controls.disabled = true;
        const result = await runWithMutationGuard(() => apiPost('/api/custom-models', {
          save: {
            removed: [...removed.values()].map((x) => x.record).filter(Boolean),
            enabled: field('model-enabled').checked,
            providers
          }
        }));
        if (!result.ok) throw Error(result.error);
        prices = result.prices || prices;
        presets = result.presets || presets;
        render(result.config, { force: true });
        message.textContent = !result.modelsEnabled
          ? st('sidecar.cm.savedDisabled', null, 'Saved · custom models disabled')
          : (result.connected
            ? st('sidecar.cm.savedConnected', null, 'Saved · catalog connected')
            : st('sidecar.cm.savedPendingLs', null, 'Saved · Language Server not connected yet'));
        saveBtn.classList.add('is-saved');
        saveBtn.setAttribute('data-i18n', 'sidecar.cm.savedShort');
        saveBtn.setAttribute('data-i18n-prefix', '✓ ');
        saveBtn.textContent = '✓ ' + st('sidecar.cm.savedShort', null, 'Saved');
        if (saveFlashTimer) clearTimeout(saveFlashTimer);
        saveFlashTimer = setTimeout(() => {
          saveBtn.classList.remove('is-saved');
          saveBtn.setAttribute('data-i18n', 'sidecar.cm.saveConfig');
          saveBtn.removeAttribute('data-i18n-prefix');
          saveBtn.textContent = st('sidecar.cm.saveConfig', null, 'Save Settings');
        }, 1800);
      } catch (err) {
        message.textContent = err.message || st('sidecar.cm.saveFailed', null, 'Save failed');
      } finally {
        controls.disabled = false;
      }
    }, { fallback: 'Save Settings', cls: 'ag-sc-btn cv-save-btn' });
    saveBtn.id = 'cv-save-btn';

    modelPanel.open = true;
    void loadCustomModelsOnce();
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = String(msg || '');
    els.toast.hidden = !msg;
    if (toastTimer) clearTimeout(toastTimer);
    if (msg) {
      toastTimer = setTimeout(() => { els.toast.hidden = true; }, 4500);
    }
  }

  function fmtNum(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return '--';
    if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function maskEmail(email) {
    const s = String(email || '');
    const at = s.indexOf('@');
    if (at <= 2) return s || st('sidecar.notSignedIn', null, 'Not signed in');
    return `${s.slice(0, 2)}***${s.slice(at)}`;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function renderBannerContent(bannerEl, text, actionLabel, onAction) {
    if (!bannerEl) return;
    const hasAction = Boolean(actionLabel && typeof onAction === 'function');
    const sig = `${text || ''}|${hasAction ? actionLabel : ''}`;
    bannerEl.__agBannerAction = hasAction ? onAction : null;
    const prevSig = bannerEl.dataset ? bannerEl.dataset.agBannerSig : bannerEl.getAttribute?.('data-ag-banner-sig');
    if (prevSig === sig && bannerEl.children && bannerEl.children.length > 0) {
      return;
    }
    if (bannerEl.dataset) bannerEl.dataset.agBannerSig = sig;
    else bannerEl.setAttribute?.('data-ag-banner-sig', sig);

    clearChildren(bannerEl);
    const lead = document.createElement('div');
    lead.className = 'ag-sc-banner-lead';
    const dot = document.createElement('span');
    dot.className = 'ag-sc-banner-dot';
    const txt = document.createElement('span');
    txt.textContent = text;
    lead.appendChild(dot);
    lead.appendChild(txt);
    bannerEl.appendChild(lead);
    if (hasAction) {
      const btn = document.createElement('button');
      btn.className = 'ag-sc-btn ag-sc-btn-primary';
      btn.type = 'button';
      btn.textContent = actionLabel;
      bindActionButton(btn, async () => {
        if (typeof bannerEl.__agBannerAction === 'function') {
          await bannerEl.__agBannerAction();
        }
      });
      bannerEl.appendChild(btn);
    }
  }

  function clearBanner(bannerEl) {
    if (!bannerEl) return;
    bannerEl.hidden = true;
    bannerEl.__agBannerAction = null;
    if (bannerEl.dataset) bannerEl.dataset.agBannerSig = '';
    else bannerEl.removeAttribute?.('data-ag-banner-sig');
    clearChildren(bannerEl);
  }

  function renderContext(scan) {
    const latest = scan?.latest || scan || {};
    const used = Number(
      latest?.used ?? latest?.actual ?? latest?.inp ?? latest?.input
      ?? latest?.contextTokens ?? latest?.usedTokens ?? latest?.totalTokens ?? 0
    );
    const limit = Number(
      latest?.budget ?? latest?.cap ?? latest?.contextLimit
      ?? latest?.serviceLimit ?? latest?.maxTokens ?? latest?.windowLimit ?? 0
    );
    const pctRaw = Number(latest?.percent);
    const pct = limit > 0
      ? Math.min(100, Math.max(0, Number.isFinite(pctRaw) ? pctRaw : (used / limit) * 100))
      : 0;
    const modelText = latest?.modelLabel || latest?.model || st('sidecar.waitingSession', null, 'Waiting for active session');
    const pctText = limit > 0 ? `${pct.toFixed(1)}%` : '--%';
    const ratioText = limit > 0 ? `${fmtNum(used)} / ${fmtNum(limit)}` : '-- / --';

    const sessionTotal = scan?.session?.total || null;
    const sessionGroups = scan?.session?.groups || null;
    const groupEst = (g) => {
      if (!g || typeof g !== 'object') return 0;
      const low = Number(g.low);
      const high = Number(g.high);
      if (Number.isFinite(low) && Number.isFinite(high) && (low > 0 || high > 0)) {
        return Math.round((low + high) / 2);
      }
      return Number(g.tokens || g.high || g.low || 0) || 0;
    };
    const rawSegs = [];
    if (sessionTotal && typeof sessionTotal === 'object') {
      const msgVal = Number(sessionTotal.user || 0) + Number(sessionTotal.assistant || 0);
      const sysToolVal = Number(sessionTotal.tools || sessionTotal.toolOutput || 0);
      const mcpVal = Number(sessionTotal.mcp || 0);
      const sysPromptVal = Number(sessionTotal.system || sessionTotal.systemPrompt || 0);
      if (msgVal > 0) rawSegs.push({ key: 'msg', label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#338CED' });
      if (sysToolVal > 0) rawSegs.push({ key: 'tools', label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#F97316' });
      if (mcpVal > 0) rawSegs.push({ key: 'mcp', label: 'MCP', val: mcpVal, color: '#14B8A6' });
      if (sysPromptVal > 0) rawSegs.push({ key: 'sys', label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#EAB308' });
    }
    if (rawSegs.length === 0 && sessionGroups && typeof sessionGroups === 'object') {
      const msgVal = groupEst(sessionGroups.user) + groupEst(sessionGroups.assistant) + groupEst(sessionGroups.thinking);
      const sysToolVal = groupEst(sessionGroups.tools);
      const defVal = groupEst(sessionGroups.definitions);
      const sysPromptVal = groupEst(sessionGroups.system);
      if (msgVal > 0) rawSegs.push({ key: 'msg', label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#338CED' });
      if (sysToolVal > 0) rawSegs.push({ key: 'tools', label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#F97316' });
      if (defVal > 0) rawSegs.push({ key: 'mcp', label: 'MCP', val: defVal, color: '#14B8A6' });
      if (sysPromptVal > 0) rawSegs.push({ key: 'sys', label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#EAB308' });
    }
    const segments = rawSegs.length > 0
      ? rawSegs
      : (used > 0 ? [{ key: 'used', label: st('sidecar.segUsed', null, 'Used'), val: used, color: '#338CED' }] : []);
    const segSum = segments.reduce((acc, s) => acc + s.val, 0);
    const denom = limit > 0 ? Math.max(limit, segSum) : Math.max(1, segSum);
    const remText = limit > 0 ? fmtNum(Math.max(0, limit - used)) : '--';
    const headroomText = limit > 0 ? `${Math.max(0, 100 - pct).toFixed(1)}%` : '--%';
    const segsCountText = segments.length > 0
      ? st('sidecar.ctxSegUnit', { n: segments.length }, `${segments.length}`)
      : '--';

    const structSig = segments.map((s) => s.key).join('|');
    const dataSig = `${modelText}|${pctText}|${ratioText}|${remText}|${headroomText}|${segsCountText}|${segments.map((s) => `${s.key}:${s.label}:${s.val}:${s.color}`).join(',')}`;
    if (dataSig === lastContextSig) {
      renderStats.contextSkips += 1;
      return;
    }
    lastContextSig = dataSig;

    setTextIfChanged(els.ctxModel, modelText);
    setTextIfChanged(els.ctxPct, pctText);
    setTextIfChanged(els.ctxRatio, ratioText);

    const canPatchInPlace = structSig === lastContextStructSig
      && els.ctxBar.children.length === segments.length
      && els.ctxLegend.children.length === segments.length;

    if (canPatchInPlace) {
      renderStats.contextPatches += 1;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const widthPct = `${Math.min(100, (seg.val / denom) * 100)}%`;
        const barEl = els.ctxBar.children[i];
        setStyleIfChanged(barEl, 'width', widthPct);
        setStyleIfChanged(barEl, 'background', seg.color);
        const legendItem = els.ctxLegend.children[i];
        const refs = legendItem?.__agLegendRefs;
        if (refs) {
          setStyleIfChanged(refs.dot, 'background', seg.color);
          setTextIfChanged(refs.label, `${seg.label} ${fmtNum(seg.val)}`);
        }
      }
    } else {
      renderStats.contextRebuilds += 1;
      lastContextStructSig = structSig;
      clearChildren(els.ctxBar);
      clearChildren(els.ctxLegend);
      for (const seg of segments) {
        const div = document.createElement('div');
        div.className = 'ag-sc-bar-seg';
        div.setAttribute('data-seg-key', seg.key);
        div.style.width = `${Math.min(100, (seg.val / denom) * 100)}%`;
        div.style.background = seg.color;
        els.ctxBar.appendChild(div);

        const item = document.createElement('span');
        item.className = 'ag-sc-legend-item';
        const dot = document.createElement('span');
        dot.className = 'ag-sc-dot';
        dot.style.background = seg.color;
        const lbl = document.createElement('span');
        lbl.textContent = `${seg.label} ${fmtNum(seg.val)}`;
        item.appendChild(dot);
        item.appendChild(lbl);
        item.__agLegendRefs = { dot, label: lbl };
        els.ctxLegend.appendChild(item);
      }
    }

    setTextIfChanged(els.ctxRem, remText);
    setTextIfChanged(els.ctxHeadroom, headroomText);
    setTextIfChanged(els.ctxSegs, segsCountText);
  }

  function renderQuota(quota) {
    const view = quota?.snapshot || quota || {};
    const planLabel = String(view?.planTierName || quota?.planTierSummary?.label || quota?.planName || quota?.planStatus?.tier || st('sidecar.unknownPlan', null, 'Unknown plan'));
    const pools = Array.isArray(view?.pools) && view.pools.length
      ? view.pools
      : (Array.isArray(quota?.pools) ? quota.pools : []);

    const flatRows = [];
    for (const pool of pools) {
      if (!pool) continue;
      const poolTitle = pool.title || pool.label || pool.key || st('sidecar.quotaPool', null, 'Quota pool');
      if (Array.isArray(pool.buckets) && pool.buckets.length > 0) {
        for (const b of pool.buckets) {
          if (!b) continue;
          const winTag = b.windowShort || (b.windowKey === '5h' ? '5H' : (b.windowKey === 'weekly' ? '7D' : (b.windowKey || '')));
          const pctRaw = b.remainingPercent ?? (Number.isFinite(Number(b.remainingFraction)) ? Number(b.remainingFraction) * 100 : null);
          flatRows.push({
            key: `${pool.key || poolTitle}:${b.windowKey || winTag}`,
            label: winTag ? `${poolTitle} · ${winTag}` : poolTitle,
            pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
            resetText: b.resetText || ''
          });
        }
      } else {
        const pctRaw = pool.remainingPercent ?? pool.remainingPct ?? (Number.isFinite(Number(pool.remainingFraction)) ? Number(pool.remainingFraction) * 100 : null);
        flatRows.push({
          key: String(pool.key || poolTitle),
          label: poolTitle,
          pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
          resetText: pool.resetText || ''
        });
      }
    }

    const visibleRows = flatRows.slice(0, 6);
    const emptyMsg = visibleRows.length === 0
      ? (quota?.error ? String(quota.error) : st('sidecar.waitingQuota', null, 'Waiting for quota snapshot'))
      : '';
    const structSig = visibleRows.length === 0
      ? '__empty__'
      : visibleRows.map((r) => r.key).join('|');
    const dataSig = `${planLabel}|${emptyMsg}|${visibleRows.map((r) => `${r.key}:${r.label}:${r.pct === null ? 'n' : r.pct.toFixed(1)}:${r.resetText}`).join(',')}`;

    if (dataSig === lastQuotaSig) {
      renderStats.quotaSkips += 1;
      return;
    }
    lastQuotaSig = dataSig;
    setTextIfChanged(els.planTag, planLabel);

    if (visibleRows.length === 0) {
      if (lastQuotaStructSig === '__empty__' && els.quotaRows.children.length === 1) {
        renderStats.quotaPatches += 1;
        setTextIfChanged(els.quotaRows.children[0], emptyMsg);
        return;
      }
      renderStats.quotaRebuilds += 1;
      lastQuotaStructSig = '__empty__';
      clearChildren(els.quotaRows);
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = emptyMsg;
      els.quotaRows.appendChild(empty);
      return;
    }

    const canPatchInPlace = structSig === lastQuotaStructSig
      && els.quotaRows.children.length === visibleRows.length
      && Boolean(els.quotaRows.children[0]?.__agQuotaRefs);

    if (canPatchInPlace) {
      renderStats.quotaPatches += 1;
      for (let i = 0; i < visibleRows.length; i++) {
        const item = visibleRows[i];
        const refs = els.quotaRows.children[i].__agQuotaRefs;
        const rightText = `${item.pct !== null ? `${item.pct.toFixed(0)}%` : '--'}${item.resetText ? ` · ${item.resetText}` : ''}`;
        const color = item.pct === null ? '#64748B' : (item.pct <= 10 ? '#EF4444' : (item.pct <= 30 ? '#F59E0B' : '#10B981'));
        setTextIfChanged(refs.left, item.label);
        setTextIfChanged(refs.right, rightText);
        setStyleIfChanged(refs.seg, 'width', `${item.pct ?? 0}%`);
        setStyleIfChanged(refs.seg, 'background', color);
      }
      return;
    }

    renderStats.quotaRebuilds += 1;
    lastQuotaStructSig = structSig;
    clearChildren(els.quotaRows);
    for (const item of visibleRows) {
      const row = document.createElement('div');
      row.className = 'ag-sc-quota-item';
      row.setAttribute('data-quota-key', item.key);
      const head = document.createElement('div');
      head.className = 'ag-sc-quota-head';
      const left = document.createElement('span');
      left.textContent = item.label;
      const right = document.createElement('span');
      right.className = 'ag-sc-mono';
      right.textContent = `${item.pct !== null ? `${item.pct.toFixed(0)}%` : '--'}${item.resetText ? ` · ${item.resetText}` : ''}`;
      head.appendChild(left);
      head.appendChild(right);
      const bar = document.createElement('div');
      bar.className = 'ag-sc-bar';
      const seg = document.createElement('div');
      seg.className = 'ag-sc-bar-seg';
      const color = item.pct === null ? '#64748B' : (item.pct <= 10 ? '#EF4444' : (item.pct <= 30 ? '#F59E0B' : '#10B981'));
      seg.style.width = `${item.pct ?? 0}%`;
      seg.style.background = color;
      bar.appendChild(seg);
      row.appendChild(head);
      row.appendChild(bar);
      row.__agQuotaRefs = { left, right, seg };
      els.quotaRows.appendChild(row);
    }
  }

  function snapAccountListRowHeight() {
    const box = els.accList;
    if (!box || !box.style || !box.children || box.children.length <= 5) {
      if (box && box.style) box.style.maxHeight = '';
      return;
    }
    box.style.maxHeight = '';
    const first = box.children[0];
    const fifth = box.children[4];
    if (!first || !fifth) return;
    const hFirst = Number(first.offsetHeight || 0);
    const fifthBottom = Number(fifth.offsetTop || 0) - Number(first.offsetTop || 0) + Number(fifth.offsetHeight || 0);
    if (hFirst > 0 && fifthBottom > 0) {
      box.style.maxHeight = `${Math.ceil(fifthBottom)}px`;
    }
  }

  function renderAccounts(accountsRes) {
    const list = Array.isArray(accountsRes?.accounts)
      ? accountsRes.accounts
      : (Array.isArray(accountsRes?.data?.accounts) ? accountsRes.data.accounts : []);
    const activeEmail = accountsRes?.activeAccountEmail || accountsRes?.data?.activeAccountEmail || '';
    const countText = st('sidecar.accCount', { n: list.length }, `${list.length}`);
    const visibleList = list.slice(0, 12).map((acc) => {
      const email = acc.email || '';
      const isActive = Boolean(activeEmail && email.toLowerCase() === activeEmail.toLowerCase());
      return {
        email,
        masked: maskEmail(email),
        isActive,
        tier: String(acc.planLabel || acc.tier || st('sidecar.authorized', null, 'Authorized')),
        actionLabel: isActive ? st('sidecar.current', null, 'Current') : st('sidecar.switch', null, 'Switch')
      };
    });
    const emptyText = visibleList.length === 0 ? st('sidecar.noAccounts', null, 'No registered accounts detected') : '';
    const structSig = visibleList.length === 0
      ? '__empty__'
      : visibleList.map((a) => `${a.email.toLowerCase()}:${a.isActive ? '1' : '0'}`).join('|');
    const dataSig = `${countText}|${emptyText}|${visibleList.map((a) => `${a.email.toLowerCase()}:${a.isActive ? '1' : '0'}:${a.masked}:${a.tier}:${a.actionLabel}`).join(',')}`;

    if (dataSig === lastAccountsSig) {
      renderStats.accountsSkips += 1;
      return;
    }
    lastAccountsSig = dataSig;
    setTextIfChanged(els.accCount, countText);

    if (visibleList.length === 0) {
      if (lastAccountsStructSig === '__empty__' && els.accList.children.length === 1) {
        renderStats.accountsPatches += 1;
        setTextIfChanged(els.accList.children[0], emptyText);
        return;
      }
      renderStats.accountsRebuilds += 1;
      lastAccountsStructSig = '__empty__';
      clearChildren(els.accList);
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = emptyText;
      els.accList.appendChild(empty);
      return;
    }

    const canPatchInPlace = structSig === lastAccountsStructSig
      && els.accList.children.length === visibleList.length
      && Boolean(els.accList.children[0]?.__agAccRefs);

    if (canPatchInPlace) {
      renderStats.accountsPatches += 1;
      for (let i = 0; i < visibleList.length; i++) {
        const acc = visibleList[i];
        const refs = els.accList.children[i].__agAccRefs;
        setTextIfChanged(refs.emailEl, acc.masked);
        setTextIfChanged(refs.tierEl, acc.tier);
        setTextIfChanged(refs.tailEl, acc.actionLabel);
      }
      return;
    }

    renderStats.accountsRebuilds += 1;
    lastAccountsStructSig = structSig;
    const savedScrollTop = Number(els.accList?.scrollTop || 0);
    clearChildren(els.accList);
    for (const acc of visibleList) {
      const email = acc.email;
      const item = document.createElement('div');
      item.className = `ag-sc-acc-item${acc.isActive ? ' active' : ''}`;
      item.setAttribute('data-account-email', email.toLowerCase());

      const mainRow = document.createElement('div');
      mainRow.className = 'ag-sc-acc-main';
      const dot = document.createElement('span');
      dot.className = 'ag-sc-acc-dot';
      const emailEl = document.createElement('span');
      emailEl.className = 'ag-sc-acc-email';
      emailEl.textContent = acc.masked;
      const tierEl = document.createElement('span');
      tierEl.className = 'ag-sc-acc-tier';
      tierEl.textContent = acc.tier;
      mainRow.appendChild(dot);
      mainRow.appendChild(emailEl);
      mainRow.appendChild(tierEl);
      item.appendChild(mainRow);

      let tailEl = null;
      if (acc.isActive) {
        const curTag = document.createElement('span');
        curTag.className = 'ag-sc-acc-badge-current';
        curTag.textContent = acc.actionLabel;
        item.appendChild(curTag);
        tailEl = curTag;
      } else {
        const btn = document.createElement('button');
        btn.className = 'ag-sc-btn ag-sc-btn-ghost ag-sc-acc-switch-btn';
        btn.type = 'button';
        btn.textContent = acc.actionLabel;
        bindActionButton(btn, async () => {
          const out = await runWithMutationGuard(() => apiPost('/api/invoke', { route: '/accounts-action', body: { action: 'switch', email } }));
          showToast(out?.ok ? st('sidecar.switchingTo', { email: maskEmail(email) }, maskEmail(email)) : st('sidecar.opFailed', { err: out?.error || '' }));
          await refreshSnapshot({ bypassCache: true, manualQuota: false });
        });
        item.appendChild(btn);
        tailEl = btn;
      }
      item.__agAccRefs = { emailEl, tierEl, tailEl };
      els.accList.appendChild(item);
    }
    if (savedScrollTop > 0 && els.accList) {
      try { els.accList.scrollTop = savedScrollTop; } catch { }
    }
    snapAccountListRowHeight();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(snapAccountListRowHeight);
    }
  }

  function renderControls(snap) {
    const bridge = snap?.nativeBridgeState || {};
    const isDual = bridge.mountMode !== 'sidecar-only';
    const cdpOk = Boolean(bridge.cdpConnected);
    const winCnt = Number(bridge.injectedWindowCount || 0);

    setTextIfChanged(els.versionTag, `v${snap?.version || '--'}`);
    const nextModeCls = `ag-sc-pill ${isDual ? (cdpOk ? 'ok' : 'warn') : 'ok'}`;
    if (els.modePill.className !== nextModeCls) els.modePill.className = nextModeCls;
    setTextIfChanged(els.modePill, isDual
      ? (cdpOk ? st('sidecar.hostMounted', { n: winCnt }, `Mounted · ${winCnt}`) : st('sidecar.pendingRestart', null, 'Restart required'))
      : st('sidecar.sidebarOnly', null, 'Sidebar only'));
    setTextIfChanged(els.subtitle, st('sidecar.subtitle', null, 'Context & quota monitor'));

    setTextIfChanged(els.toggleDualBtn, isDual ? st('sidecar.switchSidebarOnly', null, 'Sidebar only') : st('sidecar.enableHostUi', null, 'Enable main window UI'));
    setAttrIfChanged(els.toggleDualBtn, 'data-state', isDual ? (cdpOk ? 'on' : 'warn') : 'off');
    setTextIfChanged(els.dualDesc, isDual
      ? (cdpOk
        ? st('sidecar.hostMountedDesc', { n: winCnt })
        : st('sidecar.shortcutReadyDesc'))
      : st('sidecar.sidebarOnlyDesc'));

    if (isDual && !cdpOk) {
      els.banner.hidden = false;
      renderBannerContent(
        els.banner,
        st('sidecar.noDebugBanner'),
        st('sidecar.relaunch'),
        async () => {
          showToast(st('sidecar.relaunching'));
          const res = await apiPost('/api/relaunch', { cdpEnabled: true });
          showToast(res?.ok ? st('sidecar.relaunchTriggered') : st('sidecar.opFailed', { err: res?.error || '' }));
        }
      );
    } else {
      clearBanner(els.banner);
    }

    const mig = snap?.migration || {};
    if (mig.legacyAsarPatched) {
      els.migrationBanner.hidden = false;
      const migText = mig.restoreScheduled
        ? st('sidecar.restoreAsarScheduledBanner')
        : st('sidecar.legacyAsarBanner');
      renderBannerContent(
        els.migrationBanner,
        migText,
        mig.restoreScheduled ? '' : st('sidecar.restoreAsar'),
        mig.restoreScheduled ? null : async () => {
          const res = await runWithMutationGuard(() => apiPost('/api/invoke', { route: '/native-migration-restore-asar', body: {} }));
          if (res?.restored) {
            showToast(st('sidecar.restoreAsarSuccess'));
          } else if (res?.scheduledAfterExit) {
            showToast(st('sidecar.restoreAsarScheduled'));
          } else if (res?.code === 'backup_missing') {
            showToast(st('sidecar.restoreAsarNoBackup'));
          } else if (res?.code === 'backup_checksum_mismatch') {
            showToast(st('sidecar.restoreAsarBackupCorrupt'));
          } else if (res?.code === 'backup_version_mismatch') {
            showToast(st('sidecar.restoreAsarVersionMismatch', {
              backupVer: res.backupHostVer || '--',
              targetVer: res.targetHostVer || '--'
            }));
          } else if (res?.code === 'file_in_use') {
            showToast(st('sidecar.restoreAsarNeedExit'));
          } else {
            showToast(st('sidecar.opFailed', { err: res?.error || '' }));
          }
          await refreshSnapshot({ bypassCache: true, manualQuota: false });
        }
      );
    } else {
      clearBanner(els.migrationBanner);
    }

    const proxyMod = snap?.modules?.data?.modules?.proxy || {};
    setTextIfChanged(els.toggleProxyBtn, proxyMod.enabled ? st('sidecar.on') : st('sidecar.off'));
    setAttrIfChanged(els.toggleProxyBtn, 'data-state', proxyMod.enabled ? 'on' : 'off');
    if (document.activeElement !== els.proxyUrlInput && proxyMod.proxyUrl && els.proxyUrlInput.value !== proxyMod.proxyUrl) {
      els.proxyUrlInput.value = proxyMod.proxyUrl;
    }
    const launchProxyStatus = snap?.modules?.launchProxyStatus || null;
    if (launchProxyStatus && launchProxyStatus.bypassed) {
      const safeProxyAddr = launchProxyStatus.proxyUrlRedacted || '';
      setTextIfChanged(els.proxyDesc, st('sidecar.proxyBypassedNotice', { url: safeProxyAddr }));
      if (els.banner && els.banner.hidden) {
        renderBannerContent(els.banner, st('sidecar.proxyBypassedNotice', { url: safeProxyAddr }), '', null);
        els.banner.hidden = false;
      }
    } else {
      setTextIfChanged(els.proxyDesc, proxyMod.enabled
        ? st('sidecar.localProxyOn', { url: proxyMod.proxyUrl || '127.0.0.1' })
        : st('sidecar.localProxyDesc'));
    }

    const cc = snap?.cloudCodeContext || {};
    const stats = document.getElementById('cv-model-status');
    if (stats) {
      const lines = (cc.customModels || []).map((m) => {
        const u = m.usage;
        if (m.conflict) return m.name + ' · ' + st('sidecar.cm.statusConflict', null, 'Slot conflict');
        if (!m.enabled) return m.name + ' · ' + st('sidecar.cm.statusDisabled', null, 'Disabled');
        if (!cc.languageServerConnected) return m.name + ' · ' + st('sidecar.cm.statusNoLs', null, 'LS disconnected') + (cc.lastErrorCode ? ' ' + cc.lastErrorCode : '');
        const attempt = m.lastAttempt;
        if (attempt?.state === 'pending') return m.name + ' · ' + st('sidecar.cm.statusPending', null, 'Generation request pending');
        if (attempt?.state === 'failed') return m.name + ' · ' + (attempt.providerStatus
          ? st('sidecar.cm.statusHttpErr', { status: attempt.providerStatus }, `Provider HTTP ${attempt.providerStatus}`)
          : st('sidecar.cm.statusGenFailed', null, 'Generation failed, check connection or request format'));
        if (attempt?.state === 'cancelled') return m.name + ' · ' + st('sidecar.cm.statusCancelled', null, 'Request cancelled');
        if (!u && attempt?.state === 'completed') return m.name + ' · ' + st('sidecar.cm.statusDoneNoUsage', null, 'Completed, provider returned no usage');
        if (!u) return m.name + ' · ' + (m.catalogReady ? st('sidecar.cm.statusCatalogReady', null, 'In model catalog') : st('sidecar.cm.statusWaitCatalog', null, 'Connected, waiting for catalog refresh'))
          + (m.rolesReady ? ' · ' + st('sidecar.cm.statusRolesReady', null, 'In role list') : '') + ' · ' + st('sidecar.cm.statusNoGenYet', null, 'No generation requests yet');
        const rate = u.promptTokenCount && u.cachedContentTokenCount != null
          ? (100 * u.cachedContentTokenCount / u.promptTokenCount).toFixed(1) + '%' : '—';
        return m.name + ' · ' + st('sidecar.cm.statusUsageLine', { inp: u.promptTokenCount, out: u.candidatesTokenCount, cache: rate }, `In ${u.promptTokenCount} · Out ${u.candidatesTokenCount} · Cache ${rate}`);
      });
      const nextStatusText = lines.length > 0
        ? lines.join('\n')
        : st('sidecar.cm.emptyUsageHint', null, 'No external model calls recorded yet');
      if (nextStatusText !== lastModelStatusText) {
        lastModelStatusText = nextStatusText;
        setTextIfChanged(stats, nextStatusText);
      }
    }

    const ccRunning = Boolean(cc.enabled && cc.running && cc.savedEnabled !== false);
    const ccTempPaused = Boolean(cc.savedEnabled && !cc.enabled);
    setTextIfChanged(els.toggleCcBtn, ccRunning
      ? st('sidecar.on')
      : (ccTempPaused ? st('sidecar.ctxProxyPaused', null, 'Paused') : st('sidecar.off')));
    setAttrIfChanged(els.toggleCcBtn, 'data-state', ccRunning ? 'on' : (ccTempPaused ? 'warn' : 'off'));
    const ccAutoRebind = Boolean(cc.savedAutoRebind ?? cc.autoRebind);
    setTextIfChanged(els.toggleCcRebindBtn, ccAutoRebind ? st('sidecar.on') : st('sidecar.off'));
    setAttrIfChanged(els.toggleCcRebindBtn, 'data-state', ccAutoRebind ? 'on' : 'off');
    const savedStar = cc.savedOverrides?.['*'] ?? cc.overrides?.['*'] ?? '';
    if (document.activeElement !== els.ccLimitInput) {
      if (savedStar !== '' && els.ccLimitInput.value !== String(savedStar)) {
        els.ccLimitInput.value = String(savedStar);
      } else if (savedStar === '' && !els.ccLimitInput.value.trim()) {
        els.ccLimitInput.value = DEFAULT_CC_OVERRIDE_SPEC;
      }
    }
    const formatCcErrorReason = (code, httpStatus, fallbackErr) => {
      if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, fallbackErr || 'Untrusted upstream TLS certificate');
      if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, fallbackErr || 'Upstream request timed out');
      if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus || 502 }, fallbackErr || `Upstream returned HTTP ${httpStatus || 502}`);
      if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, fallbackErr || 'Failed to connect to upstream');
      return fallbackErr || '';
    };
    const ccReason = formatCcErrorReason(cc.lastErrorCode, cc.lastErrorHttpStatus, cc.lastError);
    let nextCcDesc = '';
    if (ccRunning) {
      nextCcDesc = ccReason
        ? `${st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 })} · ${ccReason}`
        : st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 });
    } else if (cc.restoreFailed) {
      const detail = ccReason || cc.lastRestoreError || '';
      nextCcDesc = st('sidecar.ctxProxyRestoreFailed', { reason: detail }, detail);
    } else if (ccTempPaused && cc.bootRetryPending) {
      nextCcDesc = st('sidecar.ctxProxyBootRetrying', { reason: ccReason }, ccReason);
    } else if (ccTempPaused) {
      nextCcDesc = st('sidecar.ctxProxyTempPaused', { reason: ccReason }, ccReason || st('sidecar.ctxProxyPaused'));
    } else if (ccReason) {
      nextCcDesc = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${ccReason}`;
    } else {
      nextCcDesc = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${st('sidecar.ctxProxyDesc')}`;
    }
    setTextIfChanged(els.ccDesc, nextCcDesc);
  }

  function applySnapshot(snap) {
    if (!snap || snap.ok === false) return false;
    latestSnapshot = snap;
    applyStaticSidecarI18n(snap);
    renderContext(snap.scan);
    renderQuota(snap.quota);
    renderAccounts(snap.accounts);
    renderControls(snap);
    return true;
  }

  async function refreshSnapshot(opts = false) {
    const normalized = (opts && typeof opts === 'object')
      ? {
          bypassCache: Boolean(opts.bypassCache || opts.force || opts.manualQuota),
          manualQuota: opts.manualQuota === true
        }
      : {
          bypassCache: opts === true,
          manualQuota: opts === true
        };
    if (!normalized.bypassCache && !normalized.manualQuota && activeMutations > 0) {
      return false;
    }
    const reqSeq = ++snapshotReqSeq;
    const reqEpoch = mutationEpoch;
    try {
      const snap = await apiPost('/api/snapshot', {
        conversationId: getConversationId(),
        force: normalized.bypassCache,
        bypassCache: normalized.bypassCache,
        manualQuota: normalized.manualQuota
      });
      if (reqEpoch !== mutationEpoch || reqSeq < appliedSnapshotSeq || (!normalized.bypassCache && !normalized.manualQuota && activeMutations > 0)) {
        return false;
      }
      if (!snap || snap.ok === false) {
        if (normalized.bypassCache || normalized.manualQuota) {
          showToast(st('sidecar.opFailed', { err: snap?.error || '' }));
        }
        return false;
      }
      appliedSnapshotSeq = reqSeq;
      return applySnapshot(snap);
    } catch (err) {
      if (reqEpoch !== mutationEpoch || reqSeq < appliedSnapshotSeq || (!normalized.bypassCache && !normalized.manualQuota && activeMutations > 0)) {
        return false;
      }
      showToast(st('sidecar.opFailed', { err: err?.message || err }));
      return false;
    }
  }

  let refreshSpinTimer = null;
  bindActionButton(els.refreshBtn, async () => {
    const startedAt = Date.now();
    if (els.refreshBtn) {
      if (refreshSpinTimer) { clearTimeout(refreshSpinTimer); refreshSpinTimer = null; }
      els.refreshBtn.setAttribute('aria-busy', 'true');
      if (els.refreshBtn.classList) {
        els.refreshBtn.classList.remove('is-spinning');
        void els.refreshBtn.offsetWidth;
        els.refreshBtn.classList.add('is-spinning');
      }
    }
    try {
      await refreshSnapshot({ bypassCache: true, manualQuota: true });
    } finally {
      if (els.refreshBtn) {
        els.refreshBtn.removeAttribute('aria-busy');
        const remain = Math.max(0, 520 - (Date.now() - startedAt));
        refreshSpinTimer = setTimeout(() => {
          refreshSpinTimer = null;
          els.refreshBtn?.classList?.remove('is-spinning');
        }, remain);
      }
    }
  });

  bindActionButton(els.toggleDualBtn, async () => {
    const curMode = latestSnapshot?.nativeBridgeState?.mountMode === 'sidecar-only' ? 'sidecar-only' : 'dual';
    const nextMode = curMode === 'dual' ? 'sidecar-only' : 'dual';
    const res = await runWithMutationGuard(() => apiPost('/api/mount-mode', { mode: nextMode }));
    showToast(res?.ok ? (nextMode === 'dual' ? st('sidecar.enableHostUi') : st('sidecar.switchSidebarOnly')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.toggleProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim() || latestSnapshot?.modules?.data?.modules?.proxy?.proxyUrl || 'http://127.0.0.1:7897';
    const res = await runWithMutationGuard(() => apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: !cur, opts: { proxyUrl } }
    }));
    showToast(res?.ok ? (cur ? st('sidecar.off') : st('sidecar.on')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.saveProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim();
    const res = await runWithMutationGuard(() => apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: cur, opts: { proxyUrl } }
    }));
    showToast(res?.ok ? st('sidecar.saveProxy') : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  function formatCcSaveError(res) {
    const code = res?.errorCode || res?.lastErrorCode || '';
    const httpStatus = res?.httpStatus || res?.lastErrorHttpStatus || 502;
    if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, res?.error || '');
    if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, res?.error || '');
    if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus }, res?.error || '');
    if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, res?.error || '');
    return res?.error || '';
  }

  function parseCcInputSpec(rawVal) {
    const s = String(rawVal ?? '').trim();
    if (!s) return null;
    const lower = s.toLowerCase();
    if (lower === 'dynamic' || lower === 'auto') return 'dynamic';
    const pctMatch = lower.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      return Number.isFinite(pct) && pct >= 10 && pct <= 100 ? `${Number(pct.toFixed(2))}%` : null;
    }
    const unitMatch = lower.replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (unitMatch) {
      const mult = unitMatch[2] === 'm' ? 1000000 : (unitMatch[2] === 'k' ? 1000 : 1);
      const tokens = Math.round(Number(unitMatch[1]) * mult);
      return Number.isSafeInteger(tokens) && tokens >= 32000 && tokens <= 2000000 ? tokens : null;
    }
    return null;
  }

  function buildMergedCcOverrides(starSpec) {
    const prev = latestSnapshot?.cloudCodeContext?.savedOverrides;
    const base = (prev && typeof prev === 'object' && !Array.isArray(prev)) ? { ...prev } : {};
    if (starSpec !== null) base['*'] = starSpec;
    return base;
  }

  bindActionButton(els.toggleCcBtn, async () => {
    const cur = Boolean(latestSnapshot?.cloudCodeContext?.savedEnabled ?? latestSnapshot?.cloudCodeContext?.enabled);
    const rawCandidate = els.ccLimitInput.value.trim()
      || latestSnapshot?.cloudCodeContext?.savedOverrides?.['*']
      || latestSnapshot?.cloudCodeContext?.overrides?.['*']
      || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawCandidate);
    if (!cur && spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    const res = await runWithMutationGuard(() => apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: !cur, overrides: buildMergedCcOverrides(spec ?? DEFAULT_CC_OVERRIDE_SPEC) }
    }));
    showToast(res?.ok ? (!cur ? st('sidecar.on') : st('sidecar.off')) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.toggleCcRebindBtn, async () => {
    const cur = Boolean(latestSnapshot?.cloudCodeContext?.savedAutoRebind ?? latestSnapshot?.cloudCodeContext?.autoRebind);
    const res = await runWithMutationGuard(() => apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { autoRebind: !cur }
    }));
    showToast(res?.ok ? (!cur ? st('sidecar.on') : st('sidecar.off')) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.saveCcBtn, async () => {
    const rawInput = els.ccLimitInput.value.trim() || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawInput);
    if (spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    els.ccLimitInput.value = String(spec);
    const res = await runWithMutationGuard(() => apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: true, overrides: buildMergedCcOverrides(spec) }
    }));
    const appliedLabel = res?.savedOverrides?.['*'] ?? spec;
    showToast(res?.ok ? st('sidecar.limitApplied', { val: appliedLabel }) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.syncShortcutBtn, async () => {
    const res = await runWithMutationGuard(() => apiPost('/api/configure-launcher', { cdpEnabled: true }));
    showToast(res?.ok ? st('sidecar.shortcutSynced', { n: res.updated?.length || 0 }) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot({ bypassCache: true, manualQuota: false });
  });

  bindActionButton(els.relaunchBtn, async () => {
    const res = await apiPost('/api/relaunch', { cdpEnabled: true });
    showToast(res?.ok ? st('sidecar.relaunching') : st('sidecar.opFailed', { err: res?.error || '' }));
  });

  const SIDECAR_POLL_INTERVAL_MS = 20000;
  let snapshotPollTimer = null;
  let lastViewportVisible = false;

  function isPanelViewportVisible() {
    return !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
  }

  function stopSnapshotPolling() {
    if (snapshotPollTimer) {
      clearInterval(snapshotPollTimer);
      snapshotPollTimer = null;
    }
  }

  function startSnapshotPolling() {
    if (snapshotPollTimer || !isPanelViewportVisible()) return;
    snapshotPollTimer = setInterval(() => {
      if (!isPanelViewportVisible()) {
        stopSnapshotPolling();
        return;
      }
      if (activeMutations > 0) return;
      void refreshSnapshot({ bypassCache: false, manualQuota: false });
    }, SIDECAR_POLL_INTERVAL_MS);
  }

  function syncSnapshotPollingVisibility() {
    const visible = isPanelViewportVisible();
    if (!visible) {
      lastViewportVisible = false;
      stopSnapshotPolling();
      return;
    }
    if (!lastViewportVisible) {
      lastViewportVisible = true;
      void refreshSnapshot({ bypassCache: false, manualQuota: false });
    }
    startSnapshotPolling();
  }

  document.addEventListener('visibilitychange', syncSnapshotPollingVisibility);
  window.addEventListener('resize', () => {
    syncSnapshotPollingVisibility();
    snapAccountListRowHeight();
  }, { passive: true });
  if (typeof ResizeObserver === 'function' && document.documentElement) {
    try {
      const ro = new ResizeObserver(() => {
        const nextVisible = isPanelViewportVisible();
        if (nextVisible === lastViewportVisible) return;
        syncSnapshotPollingVisibility();
      });
      ro.observe(document.documentElement);
    } catch { }
  }

  if (typeof window !== 'undefined') {
    window.__AG_SIDECAR_UI_TEST__ = {
      applySnapshot,
      refreshSnapshot,
      syncSnapshotPollingVisibility,
      getRenderStats: () => ({ ...renderStats }),
      getSyncState: () => ({
        snapshotReqSeq,
        appliedSnapshotSeq,
        mutationEpoch,
        activeMutations,
        removedDraftCount: getRemovedDraftCount(),
        lastViewportVisible
      })
    };
  }

  syncSnapshotPollingVisibility();
})();
