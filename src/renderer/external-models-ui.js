const {
  createExternalModelsController,
  buildExternalModelsCenterCss
} = (function () {
  'use strict';

  const MODEL_SPRITE_RAW = /* @INSERT_MODEL_ICON_SPRITE */ '';

  const LOCAL_HTTP_FALLBACK_KEY = 'sk-local-http';

  function isValidIpv4Client(host) {
    const parts = String(host || '').split('.');
    if (parts.length !== 4) return false;
    for (const p of parts) {
      if (!/^\d{1,3}$/.test(p)) return false;
      const n = Number(p);
      if (n < 0 || n > 255) return false;
    }
    return true;
  }

  function classifyHttpHostClient(rawBaseUrl) {
    try {
      const u = new URL(String(rawBaseUrl || '').trim());
      if (u.protocol !== 'http:' || u.username || u.password || u.search || u.hash) return 'none';
      const rawHost = String(u.hostname || '').trim();
      const clean = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
      if (!clean) return 'none';
      if (
        clean === 'localhost' ||
        clean.endsWith('.localhost') ||
        clean === '::1' ||
        clean === '0:0:0:0:0:0:0:1' ||
        clean === '0.0.0.0' ||
        (isValidIpv4Client(clean) && clean.startsWith('127.'))
      ) {
        return 'loopback';
      }
      if (isValidIpv4Client(clean)) return 'ip_literal';
      if (rawHost.startsWith('[') && rawHost.endsWith(']') && clean.includes(':') && /^[0-9a-f:.]+$/i.test(clean)) {
        return 'ip_literal';
      }
      return 'other_http';
    } catch {
      return 'none';
    }
  }

  function isAllowedLocalHttpClient(rawBaseUrl, allowLanHttp) {
    const kind = classifyHttpHostClient(rawBaseUrl);
    if (kind === 'loopback') return true;
    return allowLanHttp === true && kind === 'ip_literal';
  }

  function hasReusableSavedKey(p) {
    if (!p || p._unsaved) return false;
    if (p._savedBaseUrl !== undefined && String(p.baseUrl || '') !== String(p._savedBaseUrl || '')) {
      return false;
    }
    return true;
  }

  const BRAND_PATTERNS = [
    ['deepseek', /(?:^|[\s/_.-])deepseek(?:[-_.:\s\d]|$)/i],
    ['claude', /(?:^|[\s/_.-])(?:claude|anthropic)(?:[-_.:\s\d]|$)/i],
    ['openai', /(?:^|[\s/_.-])(?:chatgpt|gpt|o1|o3|o4|codex|openai)(?:[-_.:\s\d]|$)/i],
    ['gemini', /(?:^|[\s/_.-])(?:gemini|gemma)(?:[-_.:\s\d]|$)/i],
    ['grok', /(?:^|[\s/_.-])grok(?:[-_.:\s\d]|$)/i],
    ['qwen', /(?:^|[\s/_.-])(?:qwen|qwq)(?:[-_.:\s\d]|$)/i],
    ['kimi', /(?:^|[\s/_.-])(?:kimi|moonshot)(?:[-_.:\s\d]|$)/i],
    ['minimax', /(?:^|[\s/_.-])minimax(?:[-_.:\s\d]|$)/i],
    ['zhipu', /(?:^|[\s/_.-])(?:glm|chatglm|zhipu)(?:[-_.:\s\d]|$)/i],
    ['mistral', /(?:^|[\s/_.-])(?:mistral|mixtral|codestral|devstral)(?:[-_.:\s\d]|$)/i],
    ['meta', /(?:^|[\s/_.-])(?:meta-)?llama(?:[-_.:\s\d]|$)/i]
  ];

  const ALL_EFFORT_KEYS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

  const EFFORT_I18N_KEY = {
    none: 'extModels.effort.none',
    minimal: 'extModels.effort.minimal',
    low: 'extModels.effort.low',
    medium: 'extModels.effort.medium',
    high: 'extModels.effort.high',
    xhigh: 'extModels.effort.xhigh',
    max: 'extModels.effort.max'
  };

  function trExt(key, vars, fallback) {
    if (typeof t === 'function') {
      const val = t(key, vars);
      if (val && val !== key) return val;
    }
    let out = String(fallback || key);
    if (vars && typeof vars === 'object') {
      out = out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return out;
  }

  let parsedSpriteDoc = null;
  function getSpriteDoc() {
    if (parsedSpriteDoc) return parsedSpriteDoc;
    if (!MODEL_SPRITE_RAW || typeof DOMParser !== 'function') return null;
    try {
      parsedSpriteDoc = new DOMParser().parseFromString(MODEL_SPRITE_RAW, 'image/svg+xml');
      return parsedSpriteDoc;
    } catch {
      return null;
    }
  }

  const THINKING_SUFFIX_CLIENT_RE = /\s*(?:[\u00b7\u2022\-\u2014]\s*|\()?(?:Extra\s+High|Off|Minimal|Low|Medium|High|XHigh|Max|\u5173\u95ed|\u95dc\u9589|\u6781\u4f4e|\u6975\u4f4e|\u6700\u5c0f|\u4f4e\u601d\u8003|\u4f4e|\u4e2d\u7b49|\u4e2d|\u9ad8\u601d\u8003|\u9ad8|\u8d85\u9ad8|\u6700\u9ad8|\u6700\u5927)\)?\s*$/i;
  const KNOWN_BRAND_KEYS = new Set(['openai', 'deepseek', 'claude', 'gemini', 'qwen', 'grok', 'kimi', 'minimax', 'zhipu', 'mistral', 'meta']);
  let brandSvgGradientSeq = 0;
  let extUiElementSeq = 0;

  function stripThinkingSuffixClient(raw) {
    let text = raw == null ? '' : String(raw).trim();
    for (let i = 0; i < 3; i += 1) {
      const next = text.replace(THINKING_SUFFIX_CLIENT_RE, '').trim();
      if (!next || next === text) break;
      text = next;
    }
    return text;
  }

  function resolveBrandClient(meta) {
    const input = typeof meta === 'string' ? { id: meta } : (meta && typeof meta === 'object' ? meta : {});
    const explicitBrand = String(input.brand || '').trim().toLowerCase();
    if (explicitBrand && KNOWN_BRAND_KEYS.has(explicitBrand)) {
      return explicitBrand;
    }
    const cands = [input.upstreamId, input.id, input.label].map((v) => String(v || '').trim()).filter(Boolean);
    for (const raw of cands) {
      const cleaned = stripThinkingSuffixClient(raw);
      const tail = cleaned.includes('/') ? cleaned.split('/').pop() : cleaned;
      for (const c of [tail, cleaned]) {
        for (const [b, re] of BRAND_PATTERNS) {
          if (re.test(c)) return b;
        }
      }
    }
    const preset = String(input.preset || '').trim().toLowerCase();
    if (preset && KNOWN_BRAND_KEYS.has(preset)) {
      return preset;
    }
    const pText = `${input.baseUrl || ''} ${input.providerName || ''} ${input.providerId || ''}`.toLowerCase();
    const proto = String(input.protocol || '').toLowerCase();
    if (/deepseek\.com|\bdeepseek\b/.test(pText)) return 'deepseek';
    if (/openai\.com|\bopenai\b/.test(pText)) return 'openai';
    if (/anthropic\.com|\bclaude\b|\banthropic\b/.test(pText) || proto === 'claude') return 'claude';
    if (/(?:^|[/.])x\.ai(?:[/:]|$)|\bxai\b|\bgrok\b/.test(pText)) return 'grok';
    if (/dashscope|aliyuncs\.com|\bqwen\b/.test(pText)) return 'qwen';
    if (/moonshot\.cn|moonshot\.ai|\bkimi\b/.test(pText)) return 'kimi';
    if (/minimax/.test(pText)) return 'minimax';
    if (/bigmodel\.cn|zhipuai|\bzhipu\b|\bglm\b/.test(pText)) return 'zhipu';
    if (/mistral\.ai|\bmistral\b/.test(pText)) return 'mistral';
    if (/googleapis\.com|generativelanguage|\bgemini\b/.test(pText)) return 'gemini';
    if (/meta\.ai|\bmeta\b|\bllama\b/.test(pText)) return 'meta';
    return 'custom';
  }

  function rewriteSvgSubtreeIds(rootSvg) {
    const idMap = new Map();
    const nodes = [];
    const stack = Array.from(rootSvg.children || []);
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) continue;
      nodes.push(node);
      const kids = Array.from(node.children || []);
      for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
    }
    let suffix = '';
    for (const node of nodes) {
      const oldId = typeof node.getAttribute === 'function' ? node.getAttribute('id') : (node.id || '');
      if (oldId) {
        if (!suffix) suffix = `-cv${++brandSvgGradientSeq}`;
        const nextId = `${oldId}${suffix}`;
        idMap.set(oldId, nextId);
        if (typeof node.setAttribute === 'function') node.setAttribute('id', nextId);
        else node.id = nextId;
      }
    }
    if (idMap.size === 0) return;
    const refAttrNames = ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'href', 'xlink:href', 'style'];
    const replaceUrlRefs = (rawVal) => String(rawVal).replace(/url\(\s*(['"]?)#([^)'"]+)\1\s*\)/g, (full, quote, refId) => {
      const mapped = idMap.get(refId);
      return mapped ? `url(${quote}#${mapped}${quote})` : full;
    });
    for (const node of nodes) {
      const attrNames = new Set(refAttrNames);
      if (node.attributes && typeof node.attributes.length === 'number') {
        for (let i = 0; i < node.attributes.length; i += 1) {
          const attr = node.attributes[i];
          if (attr && attr.name) attrNames.add(attr.name);
        }
      }
      for (const attrName of attrNames) {
        if (attrName === 'id' || typeof node.getAttribute !== 'function') continue;
        const val = node.getAttribute(attrName);
        if (!val || typeof val !== 'string') continue;
        let nextVal = val;
        if (val.includes('url(')) {
          nextVal = replaceUrlRefs(nextVal);
        } else if ((attrName === 'href' || attrName === 'xlink:href') && val.startsWith('#')) {
          const mapped = idMap.get(val.slice(1));
          if (mapped) nextVal = `#${mapped}`;
        }
        if (nextVal !== val && typeof node.setAttribute === 'function') {
          node.setAttribute(attrName, nextVal);
        }
      }
    }
  }

  function createBrandSvgElement(doc, brand, sizePx = 16) {
    const spriteDoc = getSpriteDoc();
    const targetDoc = doc || document;
    const key = brand || 'custom';
    const sym = spriteDoc?.getElementById('cv-logo-' + key) || spriteDoc?.getElementById('cv-logo-custom');
    const svg = targetDoc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-cv-brand', key);
    svg.classList.add('ctx-ext-brand-svg');
    svg.style.width = `${sizePx}px`;
    svg.style.height = `${sizePx}px`;
    if (sym) {
      for (const attr of ['fill', 'fill-rule']) {
        if (sym.hasAttribute(attr)) svg.setAttribute(attr, sym.getAttribute(attr));
      }
      for (const child of Array.from(sym.children)) {
        svg.appendChild(targetDoc.importNode(child, true));
      }
      rewriteSvgSubtreeIds(svg);
    }
    return svg;
  }

  const MAX_EXT_TOKENS = 100000000;
  const MAX_EXT_PRICE = 100000;

  function sanitizeExtPositiveInt(raw, minVal = 1, maxVal = MAX_EXT_TOKENS) {
    if (raw === '' || raw === null || raw === undefined) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return Math.max(minVal, Math.min(maxVal, Math.round(n)));
  }

  function sanitizeExtPrice(raw, maxVal = MAX_EXT_PRICE) {
    if (raw === '' || raw === null || raw === undefined) return undefined;
    const str = String(raw).replace(/,/g, '').trim();
    if (!str || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(str)) return undefined;
    const n = Number(str);
    if (!Number.isFinite(n) || n < 0) return undefined;
    const clamped = Math.min(n, maxVal);
    return clamped === 0 ? 0 : Number(clamped.toFixed(6));
  }

  function fmtCompactTokens(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '128K';
    const clamped = Math.min(num, MAX_EXT_TOKENS);
    if (clamped >= 1000000) {
      const m = clamped / 1000000;
      return `${Number.isInteger(m) ? m : m.toFixed(2).replace(/\.?0+$/, '')}M`;
    }
    if (clamped >= 1000) return `${Math.round(clamped / 1000)}K`;
    return String(Math.round(clamped));
  }

  function extractCompactHostClient(rawBaseUrl) {
    const raw = String(rawBaseUrl || '').trim();
    if (!raw) return '';
    try {
      const u = new URL(raw);
      if (u.host) return u.host;
    } catch { }
    return raw.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].trim();
  }

  function getModelDuplicateKey(model) {
    return String(model?.label || model?.id || '').trim().toLowerCase();
  }

  function prepareDetectEntriesSearchIndex(entries, stats = null) {
    if (!Array.isArray(entries)) return [];
    for (let i = 0; i < entries.length; i += 1) {
      const item = entries[i];
      if (!item || typeof item !== 'object') continue;
      if (typeof item._searchNorm !== 'string') {
        const m = item.model || item;
        const idPart = String(m?.id || '').trim();
        const labelPart = String(m?.label || m?.name || '').trim();
        const upPart = String(m?.upstreamId || '').trim();
        let combined = idPart;
        if (labelPart && labelPart !== idPart) {
          combined = combined ? `${combined} ${labelPart}` : labelPart;
        }
        if (upPart && upPart !== idPart && upPart !== labelPart) {
          combined = combined ? `${combined} ${upPart}` : upPart;
        }
        item._searchNorm = combined.toLowerCase();
        if (stats && typeof stats === 'object') {
          stats.precomputeCount = (Number(stats.precomputeCount) || 0) + 1;
        }
      }
    }
    return entries;
  }

  function filterDetectEntries(entries, rawQuery, memoBox = null) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    prepareDetectEntriesSearchIndex(entries, memoBox);
    const normQuery = String(rawQuery || '').trim().toLowerCase();
    if (
      memoBox
      && memoBox.entriesRef === entries
      && memoBox.entriesLen === entries.length
      && memoBox.normQuery === normQuery
    ) {
      memoBox.cacheHits = (Number(memoBox.cacheHits) || 0) + 1;
      return memoBox.result;
    }
    let filtered;
    if (!normQuery) {
      filtered = entries;
    } else if (!normQuery.includes(' ')) {
      filtered = [];
      for (let i = 0; i < entries.length; i += 1) {
        const item = entries[i];
        if (item && typeof item._searchNorm === 'string' && item._searchNorm.includes(normQuery)) {
          filtered.push(item);
        }
      }
    } else {
      const tokens = normQuery.split(' ').filter(Boolean);
      filtered = [];
      for (let i = 0; i < entries.length; i += 1) {
        const item = entries[i];
        const hay = item && typeof item._searchNorm === 'string' ? item._searchNorm : '';
        if (!hay) continue;
        if (hay.includes(normQuery)) {
          filtered.push(item);
          continue;
        }
        let allHit = true;
        for (let tIdx = 0; tIdx < tokens.length; tIdx += 1) {
          if (!hay.includes(tokens[tIdx])) {
            allHit = false;
            break;
          }
        }
        if (allHit) filtered.push(item);
      }
    }
    if (memoBox && typeof memoBox === 'object') {
      memoBox.entriesRef = entries;
      memoBox.entriesLen = entries.length;
      memoBox.normQuery = normQuery;
      memoBox.result = filtered;
    }
    return filtered;
  }

  function buildExternalModelsCenterCss() {
    return `
      .ctx-ext-center,
      .ctx-ext-center * {
        box-sizing: border-box;
      }
      .ctx-ext-center {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin-top: 0;
        margin-bottom: 14px;
        padding: 16px;
        border-radius: 12px;
        border: 1px solid var(--ag-ns-border, var(--border, rgba(127, 127, 127, 0.2)));
        background: var(--ag-ns-card-bg, var(--card-bg, rgba(127, 127, 127, 0.04)));
        color: var(--ag-ns-text, var(--text, inherit));
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .ctx-ext-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        cursor: pointer;
        border-radius: 8px;
        transition: background-color 110ms ease;
      }
      .ctx-ext-header:hover {
        background-color: color-mix(in srgb, var(--ag-ns-bg-card-subtle, rgba(128, 128, 128, 0.08)) 85%, transparent);
      }
      .ctx-ext-header:active {
        background-color: color-mix(in srgb, var(--ag-ns-bg-card-subtle, rgba(128, 128, 128, 0.12)) 130%, transparent);
      }
      .ctx-ext-header:focus-visible {
        outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff));
        outline-offset: 2px;
      }
      .ctx-ext-head-text {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
        flex: 1 1 280px;
      }
      .ctx-ext-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .ctx-ext-title {
        font-size: 14px;
        font-weight: 450;
        letter-spacing: -0.01em;
        color: var(--ag-ns-text, var(--text, inherit));
        margin: 0;
      }
      .ctx-ext-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 400;
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 14%, transparent);
        color: var(--ag-ns-accent, #60a5fa);
      }
      .ctx-ext-desc {
        font-size: 12px;
        line-height: 1.5;
        color: var(--ag-ns-muted, var(--ag-text-muted, var(--muted-foreground, rgba(161, 161, 170, 0.92))));
        margin: 0;
      }
      .ctx-ext-master-switch-wrap {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex: none;
        padding-top: 2px;
      }
      .ctx-ext-switch {
        position: relative;
        width: 40px;
        height: 22px;
        border-radius: 999px;
        border: 0;
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.16);
        cursor: pointer;
        padding: 0;
        flex: none;
        transition: background-color 180ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      :host([data-theme="light"]) .ctx-ext-switch,
      :host([data-panel-tone="light"]) .ctx-ext-switch,
      [data-theme="light"] .ctx-ext-switch {
        background: rgba(15, 23, 42, 0.16);
        box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.14);
      }
      .ctx-ext-switch::before {
        content: "";
        position: absolute;
        inset: -3px -2px;
        border-radius: 999px;
      }
      .ctx-ext-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 18px;
        height: 18px;
        border-radius: 999px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.26);
        transform: translate3d(0, 0, 0);
        transition: transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1), width 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
        will-change: transform;
      }
      .ctx-ext-switch[aria-checked="true"],
      :host([data-theme="light"]) .ctx-ext-switch[aria-checked="true"],
      :host([data-panel-tone="light"]) .ctx-ext-switch[aria-checked="true"],
      [data-theme="light"] .ctx-ext-switch[aria-checked="true"] {
        background: var(--ag-ns-accent, #3b82f6);
        box-shadow: none;
      }
      .ctx-ext-switch[aria-checked="true"]::after {
        transform: translate3d(18px, 0, 0);
      }
      .ctx-ext-switch:active:not(:disabled):not([aria-disabled="true"])::after {
        width: 21px;
      }
      .ctx-ext-switch[aria-checked="true"]:active:not(:disabled):not([aria-disabled="true"])::after {
        width: 21px;
        transform: translate3d(15px, 0, 0);
      }
      .ctx-ext-switch-sm {
        width: 34px;
        height: 19px;
      }
      .ctx-ext-switch-sm::after {
        top: 2px;
        left: 2px;
        width: 15px;
        height: 15px;
      }
      .ctx-ext-switch-sm[aria-checked="true"]::after {
        transform: translate3d(15px, 0, 0);
      }
      .ctx-ext-switch-sm:active:not(:disabled):not([aria-disabled="true"])::after {
        width: 17.5px;
      }
      .ctx-ext-switch-sm[aria-checked="true"]:active:not(:disabled):not([aria-disabled="true"])::after {
        width: 17.5px;
        transform: translate3d(12.5px, 0, 0);
      }
      .ctx-ext-switch:focus-visible,
      .ctx-ext-provider-pill:focus-visible,
      .ctx-ext-provider-add-btn:focus-visible,
      .ctx-ext-btn:focus-visible,
      .ctx-ext-model-quick-remove:focus-visible,
      .ctx-ext-effort-pill:focus-visible,
      .ctx-ext-subagent-mode-btn:focus-visible,
      .ctx-ext-detect-item input[type="checkbox"]:focus-visible,
      .ctx-ext-check input[type="checkbox"]:focus-visible,
      .ctx-ext-pricing-details > summary:focus-visible {
        outline: 2px solid var(--ag-host-accent, #4f8cff);
        outline-offset: 2px;
      }
      .ctx-ext-input:focus-visible {
        outline: none;
        box-shadow: none;
      }
      @media (prefers-reduced-motion: reduce) {
        .ctx-ext-switch,
        .ctx-ext-switch::after,
        .ctx-ext-switch-sm::after,
        .ctx-ext-provider-pill,
        .ctx-ext-provider-add-btn,
        .ctx-ext-btn,
        .ctx-ext-model-card,
        .ctx-ext-model-head,
        .ctx-ext-model-drawer,
        .ctx-ext-model-chevron,
        .ctx-ext-model-quick-remove,
        .ctx-ext-select-menu,
        .ctx-ext-select-chevron,
        .ctx-ext-detect-item,
        .ctx-ext-effort-pill,
        .ctx-ext-subagent-mode-btn {
          transition: none !important;
          animation: none !important;
        }
        .ctx-ext-provider-pill:active,
        .ctx-ext-provider-add-btn:active,
        .ctx-ext-btn:active:not(:disabled),
        .ctx-ext-model-quick-remove:active,
        .ctx-ext-detect-item:active,
        .ctx-ext-effort-pill:active,
        .ctx-ext-subagent-mode-btn:active {
          transform: none !important;
        }
      }
      .ctx-ext-ls-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 9px 12px;
        border-radius: 9px;
        border: 1px solid color-mix(in srgb, #f59e0b 32%, var(--ag-ns-border, rgba(127, 127, 127, 0.2)));
        background: color-mix(in srgb, #f59e0b 8%, transparent);
        font-size: 12px;
      }
      .ctx-ext-ls-banner.is-connected {
        border-color: color-mix(in srgb, #10b981 32%, var(--ag-ns-border, rgba(127, 127, 127, 0.2)));
        background: color-mix(in srgb, #10b981 8%, transparent);
      }
      .ctx-ext-ls-banner[hidden] { display: none !important; }
      .ctx-ext-ls-status {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 200px;
      }
      .ctx-ext-pulse-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #f59e0b;
        box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.2);
        flex: none;
      }
      .ctx-ext-ls-banner.is-connected .ctx-ext-pulse-dot {
        background: #10b981;
        box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
      }
      .ctx-ext-provider-tabs-header {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ctx-ext-provider-tabs {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ctx-ext-provider-pill,
      .ctx-ext-provider-add-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 11px;
        border-radius: 999px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.22));
        background: var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.08));
        color: var(--ag-ns-text, var(--text, inherit));
        font-size: 12px;
        font-weight: 400;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 150ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease, transform 120ms ease;
      }
      .ctx-ext-provider-pill:hover,
      .ctx-ext-provider-add-btn:hover {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 10%, var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.12)));
      }
      .ctx-ext-provider-pill:active,
      .ctx-ext-provider-add-btn:active {
        transform: scale(0.97);
      }
      .ctx-ext-provider-pill.is-active {
        border-color: var(--ag-ns-accent, #3b82f6);
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 14%, transparent);
        font-weight: 450;
      }
      .ctx-ext-provider-count {
        font-size: 10.5px;
        padding: 1px 5px;
        border-radius: 999px;
        background: rgba(127, 127, 127, 0.18);
        color: var(--ag-ns-muted, inherit);
      }
      .ctx-ext-provider-pill.is-active .ctx-ext-provider-count {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 22%, transparent);
        color: var(--ag-ns-accent, #60a5fa);
      }
      .ctx-ext-provider-name {
        min-width: 0;
        max-width: 160px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-brand-svg {
        flex: none;
        display: inline-block;
        vertical-align: middle;
      }
      .ctx-ext-provider-panel {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 14px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
        background: color-mix(in srgb, var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.06)) 65%, transparent);
        overflow: visible !important;
      }
      .ctx-ext-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px 12px;
      }
      @media (max-width: 640px) {
        .ctx-ext-form-grid { grid-template-columns: 1fr; }
      }
      .ctx-ext-field {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
        margin: 0;
      }
      .ctx-ext-field-wide {
        grid-column: 1 / -1;
      }
      .ctx-ext-label {
        font-size: 11.5px;
        line-height: 16px;
        font-weight: 400;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.92));
      }
      .ctx-ext-input,
      .ctx-ext-select-trigger {
        width: 100%;
        height: 36px;
        margin: 0;
        padding: 0 11px;
        border-radius: 8px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.26));
        background: var(--ag-ns-input-bg, rgba(0, 0, 0, 0.2));
        color: var(--ag-ns-text, var(--text, inherit));
        font-size: 12.5px;
        line-height: 1;
        font-family: inherit;
        outline: none;
        box-sizing: border-box;
        transition: border-color 140ms ease, background-color 140ms ease;
      }
      [data-theme="light"] .ctx-ext-input,
      [data-theme="light"] .ctx-ext-select-trigger,
      .vscode-light .ctx-ext-input,
      .vscode-light .ctx-ext-select-trigger,
      .th-light .ctx-ext-input,
      .th-light .ctx-ext-select-trigger {
        background: var(--ag-ns-input-bg, #ffffff);
        border-color: var(--ag-ns-border, rgba(15, 23, 42, 0.14));
        color: var(--ag-ns-text, #18181b);
      }
      [data-theme="light"] .ctx-ext-detect-item input[type="checkbox"],
      [data-theme="light"] .ctx-ext-check input[type="checkbox"],
      .vscode-light .ctx-ext-detect-item input[type="checkbox"],
      .vscode-light .ctx-ext-check input[type="checkbox"],
      .th-light .ctx-ext-detect-item input[type="checkbox"],
      .th-light .ctx-ext-check input[type="checkbox"] {
        background: var(--ag-ns-input-bg, #ffffff);
        border-color: var(--ag-ns-border-strong, rgba(15, 23, 42, 0.28));
      }
      .ctx-ext-input:focus {
        outline: none;
        box-shadow: none;
        border-color: var(--ag-ns-border-hover, rgba(127, 127, 127, 0.36));
      }
      .ctx-ext-select-trigger:focus-visible,
      .ctx-ext-select-wrap.is-open .ctx-ext-select-trigger {
        outline: none;
        box-shadow: none;
        border-color: var(--ag-ns-accent, #3b82f6);
      }
      .ctx-ext-select-wrap {
        position: relative;
        width: 100%;
        margin: 0;
        overflow: visible !important;
      }
      .ctx-ext-select-trigger {
        appearance: none;
        -webkit-appearance: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        text-align: left;
        cursor: pointer;
      }
      .ctx-ext-select-trigger:hover {
        border-color: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 55%, var(--ag-ns-border, rgba(127, 127, 127, 0.32)));
      }
      .ctx-ext-select-value {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        flex: 1 1 auto;
      }
      .ctx-ext-select-chevron {
        width: 14px;
        height: 14px;
        flex: none;
        color: var(--ag-ns-muted, rgba(161, 161, 170, 0.9));
        transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ctx-ext-select-wrap.is-open .ctx-ext-select-chevron {
        transform: rotate(180deg);
        color: var(--ag-ns-accent, #3b82f6);
      }
      .ctx-ext-select-menu {
        position: absolute;
        top: calc(100% + 6px);
        left: 0;
        right: 0;
        z-index: 80;
        padding: 5px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(255, 255, 255, 0.16));
        background: var(--ag-ns-popover-bg, var(--ag-surface-elevated, #1f2028));
        color: var(--ag-ns-text, var(--ag-text-primary, #f3f4f6));
        box-shadow: 0 16px 38px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(255, 255, 255, 0.06);
        display: flex;
        flex-direction: column;
        gap: 2px;
        overflow: visible !important;
        will-change: transform, opacity;
        animation: ctx-ext-menu-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both;
      }
      @keyframes ctx-ext-menu-in {
        0% { opacity: 0; transform: translate3d(0, -4px, 0) scale(0.98); }
        100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
      }
      [data-theme="light"] .ctx-ext-select-menu,
      .vscode-light .ctx-ext-select-menu,
      .th-light .ctx-ext-select-menu {
        background: var(--ag-ns-popover-bg, #ffffff);
        border-color: var(--ag-ns-border, rgba(15, 23, 42, 0.14));
        color: var(--ag-ns-text, #18181b);
        box-shadow: 0 16px 36px rgba(15, 23, 42, 0.16), 0 0 0 1px rgba(15, 23, 42, 0.05);
      }
      .ctx-ext-select-menu[hidden] {
        display: none !important;
      }
      .ctx-ext-select-option {
        appearance: none;
        -webkit-appearance: none;
        width: 100%;
        min-height: 32px;
        margin: 0;
        padding: 6px 9px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--ag-ns-text, var(--ag-text-primary, #f3f4f6));
        font-size: 12.5px;
        line-height: 1.25;
        font-family: inherit;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        text-align: left;
        cursor: pointer;
        transition: background-color 120ms ease, color 120ms ease;
      }
      .ctx-ext-select-option:hover,
      .ctx-ext-select-option:focus-visible {
        outline: none;
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 16%, transparent);
      }
      .ctx-ext-select-option.is-selected {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 14%, transparent);
        font-weight: 450;
      }
      .ctx-ext-select-check {
        width: 14px;
        height: 14px;
        flex: none;
        color: var(--ag-ns-accent, #3b82f6);
        opacity: 0;
      }
      .ctx-ext-select-option.is-selected .ctx-ext-select-check {
        opacity: 1;
      }
      .ctx-ext-endpoint-preview {
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
        max-width: 100%;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-lan-http-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 4px;
        padding: 6px 9px;
        border-radius: 7px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.04));
        cursor: pointer;
      }
      .ctx-ext-lan-http-label {
        font-size: 11.5px;
        line-height: 1.35;
        font-weight: 400;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.92));
        user-select: none;
      }
      .ctx-ext-toolbar {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .ctx-ext-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 30px;
        padding: 0 12px;
        border-radius: 7px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.24));
        background: var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.1));
        color: var(--ag-ns-text, var(--text, inherit));
        font-size: 12px;
        font-weight: 400;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 150ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease, transform 120ms ease;
      }
      .ctx-ext-btn:hover:not(:disabled) {
        background: rgba(127, 127, 127, 0.2);
      }
      .ctx-ext-btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .ctx-ext-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .ctx-ext-btn-primary {
        border-color: transparent;
        background: var(--ag-ns-accent, #3b82f6);
        color: #ffffff;
      }
      .ctx-ext-btn-primary:hover:not(:disabled) {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 88%, #ffffff);
      }
      .ctx-ext-btn-applied,
      .ctx-ext-btn-applied:disabled {
        opacity: 1;
        cursor: default;
        border-color: color-mix(in srgb, #10b981 42%, var(--ag-ns-border, rgba(127, 127, 127, 0.25)));
        background: color-mix(in srgb, #10b981 14%, transparent);
        color: #10b981;
        font-weight: 450;
      }
      .ctx-ext-btn-idle,
      .ctx-ext-btn-idle:disabled {
        opacity: 0.56;
        cursor: not-allowed;
        border-color: var(--ag-ns-border, rgba(127, 127, 127, 0.24));
        background: var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.08));
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.88));
        font-weight: 400;
      }
      .ctx-ext-btn-danger {
        color: #f87171;
        border-color: rgba(248, 113, 113, 0.28);
      }
      .ctx-ext-detect-box {
        display: flex;
        flex-direction: column;
        gap: 9px;
        padding: 11px 12px;
        border-radius: 9px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.22));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.05));
        overflow: visible !important;
      }
      .ctx-ext-detect-toolbar {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin: 0;
      }
      .ctx-ext-detect-search {
        flex: 0 1 220px;
        width: 220px;
        max-width: 220px;
        height: 32px;
        margin: 0;
        padding: 0 10px;
        border-radius: 8px;
        box-sizing: border-box;
        line-height: 1;
      }
      .ctx-ext-detect-btn {
        height: 32px;
        margin: 0;
        padding: 0 12px;
        border-radius: 8px;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        line-height: 1;
      }
      .ctx-ext-detect-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      @media (max-width: 560px) {
        .ctx-ext-detect-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .ctx-ext-model-chevron {
        width: 14px;
        height: 14px;
        flex: none;
        display: block;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.88));
        transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), color 140ms ease;
      }
      .ctx-ext-model-head:hover .ctx-ext-model-chevron {
        color: var(--ag-ns-text, var(--text, inherit));
      }
      .ctx-ext-model-chevron.is-open {
        transform: rotate(90deg);
        color: var(--ag-ns-accent, #3b82f6);
      }
      .ctx-ext-btn-clear-all {
        margin-left: auto;
      }
      .ctx-ext-model-quick-remove {
        appearance: none;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
        font-size: 16px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex: none;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ctx-ext-model-quick-remove:active {
        transform: scale(0.92);
      }
      .ctx-ext-model-quick-remove:hover {
        color: #f87171;
        background: color-mix(in srgb, #ef4444 12%, transparent);
        border-color: color-mix(in srgb, #ef4444 30%, transparent);
      }
      .ctx-ext-detect-item {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        min-height: 32px;
        padding: 6px 9px;
        margin: 0;
        border-radius: 7px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.18));
        font-size: 12px;
        line-height: 1.25;
        cursor: pointer;
        overflow: hidden;
        transition: border-color 140ms ease, background-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ctx-ext-detect-item:active {
        transform: scale(0.98);
      }
      .ctx-ext-detect-item:hover {
        border-color: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 42%, var(--ag-ns-border, rgba(127, 127, 127, 0.22)));
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 6%, transparent);
      }
      .ctx-ext-detect-item-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 16px;
      }
      .ctx-ext-detect-item input[type="checkbox"],
      .ctx-ext-check input[type="checkbox"] {
        appearance: none;
        -webkit-appearance: none;
        flex: none;
        width: 16px;
        height: 16px;
        margin: 0;
        padding: 0;
        border-radius: 5px;
        border: 1.5px solid var(--ag-ns-border-strong, rgba(161, 161, 170, 0.48));
        background: var(--ag-ns-input-bg, rgba(0, 0, 0, 0.2));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-sizing: border-box;
        transition: background-color 140ms ease, border-color 140ms ease, transform 110ms ease;
      }
      .ctx-ext-detect-item input[type="checkbox"]:hover,
      .ctx-ext-check input[type="checkbox"]:hover {
        border-color: var(--ag-ns-accent, #3b82f6);
      }
      .ctx-ext-detect-item input[type="checkbox"]:checked,
      .ctx-ext-check input[type="checkbox"]:checked {
        border-color: var(--ag-ns-accent, #3b82f6);
        background-color: var(--ag-ns-accent, #3b82f6);
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M2.4 6.2L4.9 8.7L9.6 3.5' stroke='%23ffffff' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: center;
        background-size: 11px 11px;
      }
      .ctx-ext-detect-item .ctx-ext-brand-svg {
        display: block;
        flex: none;
      }
      .ctx-ext-models-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow: visible !important;
      }
      .ctx-ext-model-card {
        min-width: 0;
        border-radius: 9px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.2));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.04));
        overflow: visible !important;
        transition: border-color 150ms ease, background-color 150ms ease;
      }
      .ctx-ext-model-card:hover {
        border-color: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 34%, var(--ag-ns-border, rgba(127, 127, 127, 0.24)));
      }
      .ctx-ext-model-head-row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        padding: 9px 12px;
        border-radius: 8px;
      }
      .ctx-ext-model-head {
        appearance: none;
        -webkit-appearance: none;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1 1 auto;
        min-width: 0;
        margin: 0;
        padding: 0;
        border-radius: 6px;
        cursor: pointer;
        user-select: none;
        transition: background-color 140ms ease;
      }
      .ctx-ext-model-head:focus-visible {
        outline: 2px solid var(--ag-ns-accent, #3b82f6);
        outline-offset: 2px;
      }
      .ctx-ext-model-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ctx-ext-model-title-line {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        max-width: 100%;
        flex-wrap: nowrap;
        overflow: hidden;
      }
      .ctx-ext-model-name {
        font-size: 13px;
        font-weight: 450;
        color: var(--ag-ns-text, var(--text, inherit));
        min-width: 0;
        flex: 0 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-model-id {
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
        min-width: 0;
        flex: 0 1 240px;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-model-tags {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }
      .ctx-ext-chip {
        display: inline-flex;
        align-items: center;
        padding: 1.5px 6px;
        border-radius: 5px;
        font-size: 10.5px;
        background: rgba(127, 127, 127, 0.14);
        color: var(--ag-ns-muted, inherit);
      }
      .ctx-ext-chip.is-effort {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 14%, transparent);
        color: var(--ag-ns-accent, #60a5fa);
      }
      .ctx-ext-chip.is-provider {
        background: color-mix(in srgb, #10b981 14%, transparent);
        color: #10b981;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-model-drawer {
        padding: 12px;
        border-top: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.14));
        display: flex;
        flex-direction: column;
        gap: 10px;
        overflow: visible !important;
        will-change: transform, opacity;
        animation: ctx-ext-drawer-in 170ms cubic-bezier(0.23, 1, 0.32, 1) both;
      }
      @keyframes ctx-ext-drawer-in {
        0% { opacity: 0; transform: translate3d(0, -4px, 0); }
        100% { opacity: 1; transform: translate3d(0, 0, 0); }
      }
      .ctx-ext-model-drawer[hidden] { display: none !important; }
      .ctx-ext-effort-pills {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ctx-ext-effort-pill {
        appearance: none;
        padding: 4px 9px;
        border-radius: 6px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.24));
        background: transparent;
        color: var(--ag-ns-muted, inherit);
        font-size: 11.5px;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 140ms ease, border-color 140ms ease, transform 110ms ease;
      }
      .ctx-ext-effort-pill:active { transform: scale(0.96); }
      .ctx-ext-effort-pill.is-selected {
        border-color: var(--ag-ns-accent, #3b82f6);
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 16%, transparent);
        color: var(--ag-ns-text, inherit);
        font-weight: 450;
      }
      .ctx-ext-flags-row {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
        font-size: 12px;
      }
      .ctx-ext-check {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        line-height: 16px;
        cursor: pointer;
      }
      .ctx-ext-pricing-details {
        border-radius: 8px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
        padding: 8px 10px;
      }
      .ctx-ext-pricing-details > summary {
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 400;
        color: var(--ag-ns-muted, inherit);
        user-select: none;
        transition: color 140ms ease;
      }
      .ctx-ext-pricing-details > summary::-webkit-details-marker { display: none; }
      .ctx-ext-pricing-details > summary:hover { color: var(--ag-ns-text, var(--ag-ns-text-primary, inherit)); }
      .ctx-ext-pricing-details > summary::after {
        content: "";
        display: inline-block;
        width: 6px;
        height: 6px;
        flex: 0 0 auto;
        border-right: 1.5px solid currentColor;
        border-bottom: 1.5px solid currentColor;
        opacity: 0.72;
        transform: translateY(-1.5px) rotate(45deg);
        transition: transform 160ms ease, opacity 140ms ease;
      }
      .ctx-ext-pricing-details[open] > summary::after { transform: translateY(1.5px) rotate(225deg); opacity: 0.95; }
      @media (prefers-reduced-motion: reduce) { .ctx-ext-pricing-details > summary::after { transition: none; } }
      .ctx-ext-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-top: 6px;
        border-top: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
      }
      .ctx-ext-feedback {
        font-size: 12px;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.9));
        min-height: 18px;
      }
      .ctx-ext-feedback.is-error { color: #f87171; }
      .ctx-ext-feedback.is-ok { color: #10b981; }
      .ctx-ext-subagent-card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.18));
        background: color-mix(in srgb, var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.06)) 55%, transparent);
        overflow: visible !important;
      }
      .ctx-ext-subagent-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .ctx-ext-subagent-head {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1 1 240px;
      }
      .ctx-ext-subagent-title {
        font-size: 13px;
        font-weight: 450;
        color: var(--ag-ns-text, var(--text, inherit));
        margin: 0;
      }
      .ctx-ext-subagent-modes {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        padding: 3px;
        margin: 0;
        box-sizing: border-box;
        border-radius: 999px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.2));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.06));
        flex-wrap: wrap;
      }
      .ctx-ext-subagent-mode-btn {
        appearance: none;
        margin: 0;
        box-sizing: border-box;
        border: 1px solid transparent;
        border-radius: 999px;
        background: transparent;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.92));
        padding: 4px 11px;
        font-size: 11.5px;
        font-weight: 400;
        line-height: 1.3;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ctx-ext-subagent-mode-btn:active {
        transform: scale(0.96);
      }
      .ctx-ext-subagent-mode-btn:hover {
        color: var(--ag-ns-text, var(--text, inherit));
      }
      .ctx-ext-subagent-mode-btn.is-active {
        border-color: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 45%, transparent);
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 16%, transparent);
        color: var(--ag-ns-text, var(--text, inherit));
        font-weight: 450;
      }
      .ctx-ext-subagent-body {
        display: flex;
        flex-direction: column;
        gap: 9px;
        overflow: visible !important;
      }
      .ctx-ext-subagent-slots-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px 10px;
        margin-top: 8px;
      }
      @media (max-width: 680px) {
        .ctx-ext-subagent-slots-grid {
          grid-template-columns: 1fr;
        }
      }
      .ctx-ext-select-opt-main {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ctx-ext-select-opt-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-select-opt-sub {
        font-size: 10.5px;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
        flex: none;
        max-width: 220px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-ext-select-menu.is-scrollable {
        max-height: 240px;
        overflow-y: auto !important;
      }
    `;
  }

  function createExternalModelsController(options = {}) {
    const callApi = options.callCustomModelsApi;
    const onRestartLs = options.onRestartLanguageServer;
    const getContainer = options.getContainer;
    const detectTimeoutMs = Number.isFinite(Number(options.detectTimeoutMs)) && Number(options.detectTimeoutMs) > 0
      ? Number(options.detectTimeoutMs)
      : 20000;

    let draftConfig = { enabled: false, providers: [], subagentRouting: { mode: 'default', targetModelId: '', slotOverrides: {} } };
    let presets = [];
    let prices = {};
    let lsAttached = false;
    let needsLsRestart = false;
    let activeProviderKey = 'deepseek';
    let expandedModelKeys = new Set();
    let subagentSlotsExpanded = false;
    let detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
    let detectReqSeq = 0;
    let detectTimeoutId = null;
    let editEpoch = 0;
    let removedRecords = [];
    let feedbackText = '';
    let feedbackTone = '';
    let saving = false;
    let syncingModels = false;
    let loadedOnce = false;
    let loading = false;
    let isDirty = false;
    let hasAppliedOnce = false;
    let userExplicitlyDisabledMaster = false;
    let outsideClickCleanup = null;
    let lastRenderSignature = '';
    let renderCount = 0;
    let lastRenderSkipped = false;
    let inPlacePatchCount = 0;
    let disposed = false;
    let detectSearchRafId = 0;
    let detectSearchWin = null;
    const toggleClassSafe = (el, cls, active) => {
      if (!el?.classList) return;
      if (typeof el.classList.toggle === 'function') {
        el.classList.toggle(cls, Boolean(active));
      } else if (active) {
        el.classList.add?.(cls);
      } else {
        el.classList.remove?.(cls);
      }
    };

    const expandedPricingKeys = new Set();
    let modelUiKeySeq = 0;

    function ensureModelUiKey(model) {
      if (!model || typeof model !== 'object') return '';
      if (!model._uiKey) {
        const nextKey = `u${++modelUiKeySeq}`;
        try {
          Object.defineProperty(model, '_uiKey', {
            value: nextKey,
            writable: true,
            enumerable: false,
            configurable: true
          });
        } catch {
          model._uiKey = nextKey;
        }
      }
      return model._uiKey;
    }

    function getModelCardKey(providerKey, model, fallbackIdx) {
      if (model && model.slot != null) return `${providerKey}:${model.slot}`;
      const uiKey = ensureModelUiKey(model);
      return `${providerKey}:${uiKey || fallbackIdx}`;
    }

    function findElementByAttr(container, attrName, expectedValue) {
      if (!container || typeof container.querySelectorAll !== 'function') return null;
      const target = String(expectedValue);
      for (const el of container.querySelectorAll(`[${attrName}]`)) {
        if (el.getAttribute?.(attrName) === target) return el;
      }
      return null;
    }

    let inPlaceSwitchProviderFn = null;
    const detectFilterMemo = {
      entriesRef: null,
      entriesLen: -1,
      normQuery: null,
      result: [],
      precomputeCount: 0,
      cacheHits: 0,
      gridRenderCount: 0
    };

    function resetDetectFilterMemo() {
      detectFilterMemo.entriesRef = null;
      detectFilterMemo.entriesLen = -1;
      detectFilterMemo.normQuery = null;
      detectFilterMemo.result = [];
    }

    function clearDetectTimeout() {
      if (detectTimeoutId !== null) {
        clearTimeout(detectTimeoutId);
        detectTimeoutId = null;
      }
    }

    function invalidatePendingDetect() {
      detectReqSeq += 1;
      clearDetectTimeout();
    }

    function cancelDetectSearchRaf() {
      if (detectSearchRafId && detectSearchWin && typeof detectSearchWin.cancelAnimationFrame === 'function') {
        try { detectSearchWin.cancelAnimationFrame(detectSearchRafId); } catch { }
      }
      detectSearchRafId = 0;
      detectSearchWin = null;
    }

    function computeRenderSignature() {
      const langMarker = trExt('extModels.title', null, 'External Models & Independent Billing');
      const provSig = workingProviders.map((p) => {
        const modelsSig = (p.models || []).map((m, idx) => [
          m.slot != null ? m.slot : (ensureModelUiKey(m) || idx),
          m.id || '',
          m.upstreamId || '',
          m.label || '',
          m.enabled !== false ? 1 : 0,
          m.context || '',
          m.output || '',
          m.budget || '',
          typeof m.thinking === 'boolean' ? (m.thinking ? 1 : 0) : '',
          typeof m.codex === 'boolean' ? (m.codex ? 1 : 0) : '',
          m.effort || '',
          Array.isArray(m.levels) ? m.levels.join(',') : '',
          m.tools !== false ? 1 : 0,
          m.vision ? 1 : 0,
          Array.isArray(m.roles) ? m.roles.join(',') : '',
          m.pricing ? JSON.stringify(m.pricing) : ''
        ].join('|')).join(';');
        return [
          p._key,
          p.id,
          p.name || '',
          p.protocol || '',
          p.baseUrl || '',
          p.enabled !== false ? 1 : 0,
          p.allowLanHttp ? 1 : 0,
          p._unsaved ? 1 : 0,
          modelsSig
        ].join('~');
      }).join('||');
      const detectSig = [
        detectState.providerKey || '',
        detectState.loading ? 1 : 0,
        detectState.error || '',
        Array.isArray(detectState.entries) ? detectState.entries.length : -1,
        Array.isArray(detectState.entries) && detectState.entries.length > 0
          ? `${detectState.entries[0]?.model?.id || ''}:${detectState.entries[detectState.entries.length - 1]?.model?.id || ''}`
          : ''
      ].join('|');
      return JSON.stringify([
        langMarker,
        Boolean(draftConfig.enabled),
        normalizeSubagentDraft(draftConfig.subagentRouting),
        activeProviderKey,
        Array.from(expandedModelKeys).sort(),
        subagentSlotsExpanded,
        lsAttached,
        needsLsRestart,
        saving,
        syncingModels,
        loading,
        isDirty,
        hasAppliedOnce,
        feedbackTone,
        feedbackText,
        detectSig,
        provSig
      ]);
    }

    function captureFocusSnapshot(container) {
      if (!container) return null;
      const rootNode = typeof container.getRootNode === 'function' ? container.getRootNode() : container.ownerDocument;
      const active = rootNode?.activeElement || container.ownerDocument?.activeElement || null;
      if (!active || !container.contains?.(active)) return null;
      let selector = '';
      let attrName = '';
      let attrValue = '';
      if (active.id) {
        selector = `#${active.id}`;
      } else if (active.getAttribute?.('data-ext-field')) {
        attrName = 'data-ext-field';
        attrValue = active.getAttribute('data-ext-field');
      } else if (active.getAttribute?.('data-provider-tab')) {
        attrName = 'data-provider-tab';
        attrValue = active.getAttribute('data-provider-tab');
      } else if (active.getAttribute?.('data-subagent-mode')) {
        attrName = 'data-subagent-mode';
        attrValue = active.getAttribute('data-subagent-mode');
      } else if (active.classList?.contains?.('ctx-ext-detect-search')) {
        selector = '.ctx-ext-detect-search';
      } else if (active.getAttribute?.('data-ext-model-input')) {
        attrName = 'data-ext-model-input';
        attrValue = active.getAttribute('data-ext-model-input');
      }
      if (!selector && !attrName) return null;
      let selStart = null;
      let selEnd = null;
      try {
        if (typeof active.selectionStart === 'number') {
          selStart = active.selectionStart;
          selEnd = active.selectionEnd;
        }
      } catch { }
      return { selector, attrName, attrValue, selStart, selEnd };
    }

    function restoreFocusSnapshot(container, snap) {
      if (!container || !snap || (!snap.selector && !snap.attrName)) return;
      try {
        const nextEl = snap.attrName
          ? findElementByAttr(container, snap.attrName, snap.attrValue)
          : container.querySelector?.(snap.selector);
        if (!nextEl || typeof nextEl.focus !== 'function') return;
        nextEl.focus({ preventScroll: true });
        if (snap.selStart !== null && typeof nextEl.setSelectionRange === 'function') {
          try { nextEl.setSelectionRange(snap.selStart, snap.selEnd ?? snap.selStart); } catch { }
        }
      } catch { }
    }

    function syncLsBannerInPlace(container) {
      if (!container) return false;
      const banner = container.querySelector?.('#ctx-ext-ls-banner');
      if (!banner) return false;
      const doc = container.ownerDocument || document;
      const connected = Boolean(lsAttached && !needsLsRestart);
      banner.hidden = !draftConfig.enabled;
      banner.className = 'ctx-ext-ls-banner' + (connected ? ' is-connected' : '');
      const statusTextEl = banner.querySelector?.('[data-ext-ls-text="true"]') || banner.querySelector?.('.ctx-ext-ls-status span:last-child');
      if (statusTextEl) {
        statusTextEl.textContent = connected
          ? trExt('extModels.lsAttached', null, 'Language Server attached · external models ready in native model picker')
          : trExt('extModels.lsRestartNeeded', null, 'Save and restart Language Server to activate external models in the native model picker');
      }
      const existingRestartBtn = banner.querySelector?.('#ctx-ext-btn-restart-ls');
      if (connected) {
        if (existingRestartBtn) existingRestartBtn.remove();
      } else if (!existingRestartBtn) {
        const restartBtn = doc.createElement('button');
        restartBtn.type = 'button';
        restartBtn.id = 'ctx-ext-btn-restart-ls';
        restartBtn.className = 'ctx-ext-btn';
        restartBtn.textContent = trExt('enhance.btn.restartLsNow', null, 'Restart Language Server');
        restartBtn.addEventListener('click', async () => {
          if (typeof onRestartLs === 'function') {
            restartBtn.disabled = true;
            try { await onRestartLs(); } finally { restartBtn.disabled = false; }
          }
        });
        banner.appendChild(restartBtn);
      }
      inPlacePatchCount += 1;
      return true;
    }

    function syncProviderCountInPlace(container, provider) {
      if (!container || !provider) return;
      const doc = container.ownerDocument || document;
      const activePill = findElementByAttr(container, 'data-provider-tab', provider._key);
      if (!activePill) return;
      const enabledCnt = (provider.models || []).filter((item) => item.enabled !== false).length;
      let cntEl = activePill.querySelector?.('.ctx-ext-provider-count');
      if (enabledCnt > 0) {
        if (!cntEl) {
          cntEl = doc.createElement('span');
          cntEl.className = 'ctx-ext-provider-count';
          activePill.appendChild(cntEl);
        }
        cntEl.textContent = String(enabledCnt);
      } else if (cntEl) {
        cntEl.remove();
      }
    }

    function syncSaveButtonEl(btn) {
      if (!btn) return;
      if (saving) {
        btn.disabled = true;
        btn.className = 'ctx-ext-btn ctx-ext-btn-primary is-busy';
        btn.setAttribute('data-apply-state', syncingModels ? 'syncing' : 'busy');
        btn.textContent = syncingModels
          ? trExt('extModels.btn.syncing', null, 'Syncing models…')
          : trExt('extModels.btn.applying', null, 'Applying…');
        btn.title = btn.textContent;
        return;
      }
      if (loading) {
        btn.disabled = true;
        btn.className = 'ctx-ext-btn ctx-ext-btn-idle';
        btn.setAttribute('data-apply-state', 'loading');
        btn.textContent = trExt('extModels.btn.apply', null, 'Apply External Model Settings');
        btn.title = trExt('extModels.btn.detecting', null, 'Loading…');
        return;
      }
      if (feedbackTone === 'error') {
        btn.disabled = false;
        btn.className = 'ctx-ext-btn ctx-ext-btn-primary';
        btn.setAttribute('data-apply-state', 'error');
        btn.textContent = trExt('extModels.btn.apply', null, 'Apply External Model Settings');
        btn.removeAttribute('title');
        return;
      }
      if (!isDirty) {
        if (draftConfig.enabled === true || hasAppliedOnce === true) {
          btn.disabled = true;
          btn.className = 'ctx-ext-btn ctx-ext-btn-applied';
          btn.setAttribute('data-apply-state', 'applied');
          btn.textContent = trExt('btn.appliedCheck', null, '✓ Applied');
          btn.title = trExt('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
          return;
        }
        btn.disabled = true;
        btn.className = 'ctx-ext-btn ctx-ext-btn-idle';
        btn.setAttribute('data-apply-state', 'clean-idle');
        btn.textContent = trExt('extModels.btn.apply', null, 'Apply External Model Settings');
        btn.title = trExt('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
        return;
      }
      btn.disabled = false;
      btn.className = 'ctx-ext-btn ctx-ext-btn-primary';
      btn.setAttribute('data-apply-state', 'dirty');
      btn.textContent = trExt('extModels.btn.apply', null, 'Apply External Model Settings');
      btn.removeAttribute('title');
    }

    function markDirtyInPlace() {
      isDirty = true;
      editEpoch += 1;
      if (feedbackTone === 'ok') {
        feedbackTone = '';
        feedbackText = '';
      }
      const container = typeof getContainer === 'function' ? getContainer() : null;
      const saveBtn = container?.querySelector?.('#ctx-ext-btn-save');
      syncSaveButtonEl(saveBtn);
      const fb = container?.querySelector?.('#ctx-ext-feedback');
      if (fb && feedbackTone === '') {
        fb.textContent = '';
        fb.className = 'ctx-ext-feedback';
      }
      lastRenderSignature = computeRenderSignature();
    }

    function markDirty() {
      isDirty = true;
      editEpoch += 1;
      if (feedbackTone === 'ok') {
        feedbackTone = '';
        feedbackText = '';
      }
    }

    function ensureProviderDrafts() {
      const result = [];
      const presetOrder = ['deepseek', 'openai', 'claude'];
      const sortedPresets = [...presets].sort((a, b) => {
        const ia = presetOrder.indexOf(a.preset);
        const ib = presetOrder.indexOf(b.preset);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      for (const preset of sortedPresets) {
        const existing = (draftConfig.providers || []).find((p) => p.preset === preset.preset);
        if (existing) {
          result.push({
            ...existing,
            allowLanHttp: existing.allowLanHttp === true,
            _savedBaseUrl: existing.baseUrl,
            _savedProtocol: existing.protocol,
            _preset: preset,
            _key: preset.preset
          });
        } else {
          result.push({
            id: 'official_' + preset.preset,
            name: preset.name,
            preset: preset.preset,
            protocol: preset.protocol,
            baseUrl: preset.baseUrl,
            enabled: true,
            allowLanHttp: false,
            apiKey: '',
            models: [],
            _preset: preset,
            _key: preset.preset,
            _unsaved: true
          });
        }
      }
      const matchedPresetIds = new Set(result.map((item) => item.id));
      for (const p of (draftConfig.providers || [])) {
        if (!p.preset || !matchedPresetIds.has(p.id)) {
          result.push({
            ...p,
            allowLanHttp: p.allowLanHttp === true,
            _savedBaseUrl: p.baseUrl,
            _savedProtocol: p.protocol,
            _preset: null,
            _key: p.id
          });
        }
      }
      return result;
    }

    let workingProviders = [];

    function normalizeSubagentDraft(raw) {
      const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
      const mode = ['default', 'follow_active', 'custom'].includes(src.mode) ? src.mode : 'default';
      const targetModelId = typeof src.targetModelId === 'string' ? src.targetModelId.trim() : '';
      const rawSlots = (src.slotOverrides && typeof src.slotOverrides === 'object' && !Array.isArray(src.slotOverrides))
        ? src.slotOverrides
        : {};
      const slotOverrides = {};
      for (const slotKey of ['flash_lite', 'flash', 'pro']) {
        if (typeof rawSlots[slotKey] === 'string' && rawSlots[slotKey].trim()) {
          slotOverrides[slotKey] = rawSlots[slotKey].trim();
        }
      }
      return { mode, targetModelId, slotOverrides };
    }

    function computeCrossProviderModelContext() {
      const enabledProviders = workingProviders.filter((p) => p && p.enabled !== false);
      const providerIdsByModelKey = new Map();
      const nameCount = new Map();
      for (const p of enabledProviders) {
        const rawName = String(p.name || p._preset?.name || '').trim();
        if (rawName) {
          const nameKey = rawName.toLowerCase();
          nameCount.set(nameKey, (nameCount.get(nameKey) || 0) + 1);
        }
        const seenKeysInProvider = new Set();
        for (const m of (p.models || [])) {
          const mid = String(m?.id || '').trim();
          if (!mid || m.enabled === false) continue;
          const dupKey = getModelDuplicateKey(m);
          if (!dupKey || seenKeysInProvider.has(dupKey)) continue;
          seenKeysInProvider.add(dupKey);
          if (!providerIdsByModelKey.has(dupKey)) providerIdsByModelKey.set(dupKey, new Set());
          providerIdsByModelKey.get(dupKey).add(p.id || p._key);
        }
      }
      const duplicateModelKeys = new Set();
      for (const [dupKey, provSet] of providerIdsByModelKey.entries()) {
        if (provSet.size > 1) duplicateModelKeys.add(dupKey);
      }
      const tagCount = new Map();
      const initialTags = new Map();
      for (const p of enabledProviders) {
        const pKey = p.id || p._key;
        const rawName = String(p.name || p._preset?.name || '').trim();
        const compactHost = extractCompactHostClient(p.baseUrl);
        let tag;
        if (!rawName) {
          tag = compactHost || String(p.id || '').trim();
        } else if ((nameCount.get(rawName.toLowerCase()) || 0) > 1) {
          tag = compactHost ? `${rawName} (${compactHost})` : rawName;
        } else {
          tag = rawName;
        }
        initialTags.set(pKey, tag);
        const normTag = tag.toLowerCase();
        tagCount.set(normTag, (tagCount.get(normTag) || 0) + 1);
      }
      const providerTagById = new Map();
      for (const p of enabledProviders) {
        const pKey = p.id || p._key;
        let tag = initialTags.get(pKey) || '';
        if (tag && (tagCount.get(tag.toLowerCase()) || 0) > 1 && p.id && !tag.includes(p.id)) {
          tag = `${tag} [${p.id}]`;
        }
        providerTagById.set(pKey, tag);
      }
      return { duplicateModelKeys, providerTagById };
    }

    function collectEnabledExternalModelChoices() {
      const { duplicateModelKeys, providerTagById } = computeCrossProviderModelContext();
      const list = [];
      for (const p of workingProviders) {
        if (!p || p.enabled === false) continue;
        const provLabel = providerTagById.get(p.id || p._key)
          || String(p.name || p._preset?.name || extractCompactHostClient(p.baseUrl) || p.id || '').trim();
        for (const m of (p.models || [])) {
          const mid = String(m?.id || '').trim();
          if (!mid || m.enabled === false) continue;
          const label = String(m.label || m.upstreamId || mid).trim();
          const dupKey = getModelDuplicateKey(m);
          const isDuplicateAcrossProviders = Boolean(dupKey && duplicateModelKeys.has(dupKey));
          const brand = resolveBrandClient({
            id: mid,
            upstreamId: m.upstreamId,
            label,
            preset: p.preset,
            providerId: p.id,
            providerName: provLabel,
            baseUrl: p.baseUrl,
            protocol: p.protocol
          });
          const bareId = mid.startsWith('cv-') ? mid.slice(3) : mid;
          const cvId = mid.startsWith('cv-') ? mid : `cv-${mid}`;
          const upBare = m?.upstreamId ? String(m.upstreamId).trim() : '';
          const aliases = [
            `${p.id}::${mid}`,
            `${p.id}::${bareId}`,
            `${p.id}::${cvId}`,
            mid,
            bareId,
            cvId
          ];
          if (upBare) {
            aliases.push(upBare, `cv-${upBare}`, `${p.id}::${upBare}`);
          }
          list.push({
            value: `${p.id}::${mid}`,
            aliases,
            label,
            triggerLabel: isDuplicateAcrossProviders && provLabel ? `${label} \u00b7 ${provLabel}` : label,
            subLabel: provLabel,
            isDuplicateAcrossProviders,
            brand
          });
        }
      }
      return list;
    }

    function syncWorkingFromConfig() {
      draftConfig.subagentRouting = normalizeSubagentDraft(draftConfig.subagentRouting);
      if (Object.keys(draftConfig.subagentRouting.slotOverrides).length > 0) {
        subagentSlotsExpanded = true;
      }
      workingProviders = ensureProviderDrafts();
      if (!workingProviders.some((p) => p._key === activeProviderKey)) {
        activeProviderKey = workingProviders[0]?._key || 'deepseek';
      }
    }

    function buildBrandMetaFromDraft() {
      if (!draftConfig.enabled) return [];
      const out = [];
      for (const p of workingProviders) {
        if (p.enabled === false) continue;
        for (const m of (p.models || [])) {
          if (m.enabled === false) continue;
          const label = String(m.label || m.id || '').trim();
          if (!label) continue;
          const brand = resolveBrandClient({
            id: m.id,
            upstreamId: m.upstreamId,
            label,
            preset: p.preset,
            providerId: p.id,
            providerName: p.name,
            baseUrl: p.baseUrl,
            protocol: p.protocol
          });
          out.push({
            label,
            id: m.id,
            upstreamId: m.upstreamId || m.id,
            brand,
            preset: p.preset || '',
            providerId: p.id,
            providerName: p.name || '',
            baseUrl: p.baseUrl || '',
            protocol: p.protocol || '',
            slot: m.slot,
            effort: m.effort || 'high',
            levels: Array.isArray(m.levels) ? m.levels.slice() : [],
            grouped: Array.isArray(m.levels) && m.levels.length > 1,
            supportsEffort: Boolean((Array.isArray(m.levels) && m.levels.length > 1) || m.effort || p.preset)
          });
        }
      }
      return out;
    }

    function render(opts = {}) {
      if (disposed) return;
      const container = typeof getContainer === 'function' ? getContainer() : null;
      if (!container) return;
      const forceRender = Boolean(opts && opts.force);
      const nextSignature = computeRenderSignature();
      if (!forceRender && container.getAttribute?.('data-ext-rendered') === 'true' && nextSignature === lastRenderSignature) {
        lastRenderSkipped = true;
        syncLsBannerInPlace(container);
        syncSaveButtonEl(container.querySelector?.('#ctx-ext-btn-save'));
        return;
      }
      lastRenderSkipped = false;
      const focusSnap = captureFocusSnapshot(container);
      cancelDetectSearchRaf();
      if (typeof outsideClickCleanup === 'function') {
        try { outsideClickCleanup(); } catch { }
        outsideClickCleanup = null;
      }
      const doc = container.ownerDocument || document;
      container.replaceChildren();
      container.className = 'ctx-ext-center';
      container.setAttribute?.('data-ext-rendered', 'true');
      renderCount += 1;
      lastRenderSignature = nextSignature;

      const managedSelects = [];
      const removeSelectEntriesByScope = (scopeName) => {
        for (let idx = managedSelects.length - 1; idx >= 0; idx -= 1) {
          if (managedSelects[idx]._scope === scopeName) {
            managedSelects.splice(idx, 1);
          }
        }
      };
      const closeAllSelectMenus = (exceptEntry = null) => {
        for (const entry of managedSelects) {
          if (entry !== exceptEntry) entry.close();
        }
      };
      const onGlobalSelectPointerDown = (ev) => {
        const pathList = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
        for (const entry of managedSelects) {
          if (entry.isOpen() && !entry.wrap.contains(ev.target) && !pathList.includes(entry.wrap)) {
            entry.close();
          }
        }
      };
      const onGlobalSelectKeyDown = (ev) => {
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key !== 'Escape') return;
        let closedAny = false;
        for (const entry of managedSelects) {
          if (entry.isOpen()) {
            closedAny = true;
            entry.close();
            entry.trigger.focus?.({ preventScroll: true });
          }
        }
        if (closedAny) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
        }
      };
      doc.addEventListener('pointerdown', onGlobalSelectPointerDown, true);
      doc.addEventListener('keydown', onGlobalSelectKeyDown, true);
      outsideClickCleanup = () => {
        doc.removeEventListener('pointerdown', onGlobalSelectPointerDown, true);
        doc.removeEventListener('keydown', onGlobalSelectKeyDown, true);
      };

      const createFlatSelect = ({
        id,
        menuId,
        dataAttrName,
        value,
        choices,
        placeholder,
        emptyText,
        scrollable = false,
        scope = 'root',
        onChange
      }) => {
        const wrap = doc.createElement('div');
        wrap.className = 'ctx-ext-select-wrap';
        if (dataAttrName) wrap.setAttribute(dataAttrName, 'true');

        const matchesChoiceValue = (c, v) => {
          if (!c) return false;
          if (c.value === v) return true;
          if (!v) return false;
          return Array.isArray(c.aliases) && c.aliases.includes(v);
        };
        const selectedItem = choices.find((c) => matchesChoiceValue(c, value)) || null;
        const resolvedMenuId = menuId || `ctx-ext-select-menu-${++extUiElementSeq}`;
        const trigger = doc.createElement('button');
        trigger.type = 'button';
        if (id) trigger.id = id;
        trigger.className = 'ctx-ext-select-trigger';
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', resolvedMenuId);
        trigger.setAttribute('data-value', selectedItem ? selectedItem.value : (value || ''));

        const valMain = doc.createElement('span');
        valMain.className = 'ctx-ext-select-opt-main';
        if (selectedItem?.brand) {
          valMain.appendChild(createBrandSvgElement(doc, selectedItem.brand, 14));
        }
        const valText = doc.createElement('span');
        valText.className = 'ctx-ext-select-value';
        const initialDisplayText = selectedItem
          ? (selectedItem.triggerLabel || selectedItem.label)
          : (value ? value : (placeholder || ''));
        valText.textContent = initialDisplayText;
        valText.title = initialDisplayText;
        valMain.appendChild(valText);
        trigger.appendChild(valMain);

        const chevronSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        chevronSvg.setAttribute('viewBox', '0 0 16 16');
        chevronSvg.setAttribute('fill', 'none');
        chevronSvg.setAttribute('aria-hidden', 'true');
        chevronSvg.classList.add('ctx-ext-select-chevron');
        const chevronPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        chevronPath.setAttribute('d', 'M4.2 6.2L8 10L11.8 6.2');
        chevronPath.setAttribute('stroke', 'currentColor');
        chevronPath.setAttribute('stroke-width', '1.6');
        chevronPath.setAttribute('stroke-linecap', 'round');
        chevronPath.setAttribute('stroke-linejoin', 'round');
        chevronSvg.appendChild(chevronPath);
        trigger.appendChild(chevronSvg);

        const menu = doc.createElement('div');
        menu.id = resolvedMenuId;
        menu.className = 'ctx-ext-select-menu' + (scrollable ? ' is-scrollable' : '');
        menu.setAttribute('role', 'listbox');
        menu.hidden = true;

        const entry = {
          _scope: scope,
          wrap,
          trigger,
          isOpen: () => !menu.hidden,
          close: () => {
            wrap.classList.remove('is-open');
            trigger.setAttribute('aria-expanded', 'false');
            menu.hidden = true;
          },
          open: () => {
            closeAllSelectMenus(entry);
            wrap.classList.add('is-open');
            trigger.setAttribute('aria-expanded', 'true');
            menu.hidden = false;
          }
        };
        managedSelects.push(entry);

        if (!choices.length && emptyText) {
          const emptyHint = doc.createElement('div');
          emptyHint.className = 'ctx-ext-desc';
          emptyHint.style.padding = '6px 8px';
          emptyHint.textContent = emptyText;
          menu.appendChild(emptyHint);
        } else {
          for (const item of choices) {
            const optBtn = doc.createElement('button');
            optBtn.type = 'button';
            const isSel = selectedItem ? (item.value === selectedItem.value) : (item.value === value);
            optBtn.className = 'ctx-ext-select-option' + (isSel ? ' is-selected' : '');
            optBtn.setAttribute('role', 'option');
            optBtn.setAttribute('aria-selected', String(isSel));
            optBtn.setAttribute('data-value', item.value);

            const left = doc.createElement('span');
            left.className = 'ctx-ext-select-opt-main';
            if (item.brand) left.appendChild(createBrandSvgElement(doc, item.brand, 14));
            const optLabel = doc.createElement('span');
            optLabel.className = 'ctx-ext-select-opt-label';
            optLabel.textContent = item.label;
            left.appendChild(optLabel);
            if (item.subLabel) {
              const subEl = doc.createElement('span');
              subEl.className = 'ctx-ext-select-opt-sub';
              subEl.textContent = item.subLabel;
              subEl.title = item.subLabel;
              if (item.isDuplicateAcrossProviders) {
                subEl.setAttribute('data-ext-provider-disambig', 'true');
              }
              left.appendChild(subEl);
            }
            optBtn.appendChild(left);

            const checkSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
            checkSvg.setAttribute('viewBox', '0 0 16 16');
            checkSvg.setAttribute('fill', 'none');
            checkSvg.setAttribute('aria-hidden', 'true');
            checkSvg.classList.add('ctx-ext-select-check');
            const checkPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
            checkPath.setAttribute('d', 'M3.5 8.2L6.6 11.3L12.6 5');
            checkPath.setAttribute('stroke', 'currentColor');
            checkPath.setAttribute('stroke-width', '1.8');
            checkPath.setAttribute('stroke-linecap', 'round');
            checkPath.setAttribute('stroke-linejoin', 'round');
            checkSvg.appendChild(checkPath);
            optBtn.appendChild(checkSvg);

            optBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              trigger.setAttribute('data-value', item.value);
              valMain.replaceChildren();
              if (item.brand) valMain.appendChild(createBrandSvgElement(doc, item.brand, 14));
              const nextDisplayText = item.triggerLabel || item.label;
              valText.textContent = nextDisplayText;
              valText.title = nextDisplayText;
              valMain.appendChild(valText);
              for (const b of menu.querySelectorAll('.ctx-ext-select-option')) {
                const isNow = b === optBtn;
                toggleClassSafe(b, 'is-selected', isNow);
                b.setAttribute('aria-selected', String(isNow));
              }
              entry.close();
              trigger.focus?.({ preventScroll: true });
              if (typeof onChange === 'function') onChange(item.value, item);
            });
            optBtn.addEventListener('keydown', (ev) => {
              if (ev.isComposing || ev.keyCode === 229) return;
              const allOpts = Array.from(menu.querySelectorAll('.ctx-ext-select-option'));
              const curIdx = allOpts.indexOf(optBtn);
              if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Home' || ev.key === 'End') {
                ev.preventDefault();
                ev.stopPropagation();
                if (!allOpts.length) return;
                const nextIdx = ev.key === 'Home'
                  ? 0
                  : ev.key === 'End'
                    ? allOpts.length - 1
                    : (curIdx + (ev.key === 'ArrowDown' ? 1 : -1) + allOpts.length) % allOpts.length;
                allOpts[nextIdx]?.focus?.({ preventScroll: true });
              } else if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation?.();
                entry.close();
                trigger.focus?.({ preventScroll: true });
              } else if (ev.key === 'Tab') {
                entry.close();
              }
            });
            menu.appendChild(optBtn);
          }
        }

        trigger.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (menu.hidden) entry.open();
          else entry.close();
        });
        trigger.addEventListener('keydown', (ev) => {
          if (ev.isComposing || ev.keyCode === 229) return;
          if (ev.key === 'Escape') {
            if (!menu.hidden) {
              ev.preventDefault();
              ev.stopPropagation();
              ev.stopImmediatePropagation?.();
              entry.close();
              trigger.focus?.({ preventScroll: true });
            }
          } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') {
            if (menu.hidden) {
              ev.preventDefault();
              entry.open();
              const focusTarget = menu.querySelector('.ctx-ext-select-option.is-selected') || menu.querySelector('.ctx-ext-select-option');
              focusTarget?.focus?.({ preventScroll: true });
            }
          }
        });

        wrap.appendChild(trigger);
        wrap.appendChild(menu);
        return wrap;
      };

      const header = doc.createElement('div');
      header.className = 'ctx-ext-header';

      const headText = doc.createElement('div');
      headText.className = 'ctx-ext-head-text';
      const titleRow = doc.createElement('div');
      titleRow.className = 'ctx-ext-title-row';
      const h3 = doc.createElement('h3');
      h3.className = 'ctx-ext-title';
      h3.textContent = trExt('extModels.title', null, 'External Models & Independent Billing');
      const badge = doc.createElement('span');
      badge.className = 'ctx-ext-badge';
      badge.textContent = trExt('extModels.experimentalBadge', null, 'Local API Routing');
      titleRow.appendChild(h3);
      titleRow.appendChild(badge);

      const desc = doc.createElement('p');
      desc.className = 'ctx-ext-desc';
      desc.textContent = trExt('extModels.desc', null, 'Off by default. Only selected external models route to your API endpoint; built-in models stay direct. Keys remain local in context-viewer-models.json and are never echoed.');
      headText.appendChild(titleRow);
      headText.appendChild(desc);

      const switchWrap = doc.createElement('div');
      switchWrap.className = 'ctx-ext-master-switch-wrap';
      const switchLbl = doc.createElement('span');
      switchLbl.className = 'ctx-ext-label';
      switchLbl.textContent = draftConfig.enabled
        ? trExt('extModels.enabled', null, 'Enabled')
        : trExt('extModels.disabled', null, 'Off');
      const masterSw = doc.createElement('button');
      masterSw.type = 'button';
      masterSw.id = 'ctx-ext-master-switch';
      masterSw.className = 'ctx-ext-switch';
      masterSw.setAttribute('role', 'switch');
      masterSw.setAttribute('aria-checked', String(Boolean(draftConfig.enabled)));
      masterSw.setAttribute('aria-label', trExt('extModels.title', null, 'External Models'));
      masterSw.addEventListener('click', () => {
        draftConfig.enabled = !draftConfig.enabled;
        userExplicitlyDisabledMaster = !draftConfig.enabled;
        masterSw.setAttribute('aria-checked', String(Boolean(draftConfig.enabled)));
        switchLbl.textContent = draftConfig.enabled
          ? trExt('extModels.enabled', null, 'Enabled')
          : trExt('extModels.disabled', null, 'Off');
        const bannerEl = container.querySelector('#ctx-ext-ls-banner');
        if (bannerEl) bannerEl.hidden = !draftConfig.enabled;
        markDirtyInPlace();
      });
      switchWrap.appendChild(switchLbl);
      switchWrap.appendChild(masterSw);

      header.appendChild(headText);
      header.appendChild(switchWrap);
      header.addEventListener('click', (ev) => {
        const tNode = ev && ev.target;
        if (tNode === masterSw) return;
        if (tNode && typeof tNode.closest === 'function') {
          if (tNode.closest('button, input, select, textarea, a, label, [role="switch"], [role="combobox"]')) {
            return;
          }
        }
        try {
          const winObj = doc.defaultView || (typeof window !== 'undefined' ? window : null);
          if (String(winObj?.getSelection?.()?.toString?.() || '').trim().length > 0) return;
        } catch { }
        if (masterSw.disabled || masterSw.getAttribute('aria-disabled') === 'true') return;
        masterSw.click();
      });
      container.appendChild(header);

      const lsBanner = doc.createElement('div');
      lsBanner.className = 'ctx-ext-ls-banner' + (lsAttached && !needsLsRestart ? ' is-connected' : '');
      lsBanner.id = 'ctx-ext-ls-banner';
      lsBanner.hidden = !draftConfig.enabled;
      const lsStatus = doc.createElement('div');
      lsStatus.className = 'ctx-ext-ls-status';
      const dot = doc.createElement('span');
      dot.className = 'ctx-ext-pulse-dot';
      const lsText = doc.createElement('span');
      lsText.setAttribute('data-ext-ls-text', 'true');
      lsText.textContent = (lsAttached && !needsLsRestart)
        ? trExt('extModels.lsAttached', null, 'Language Server attached · external models ready in native model picker')
        : trExt('extModels.lsRestartNeeded', null, 'Save and restart Language Server to activate external models in the native model picker');
      lsStatus.appendChild(dot);
      lsStatus.appendChild(lsText);
      lsBanner.appendChild(lsStatus);
      if (needsLsRestart || !lsAttached) {
        const restartBtn = doc.createElement('button');
        restartBtn.type = 'button';
        restartBtn.id = 'ctx-ext-btn-restart-ls';
        restartBtn.className = 'ctx-ext-btn';
        restartBtn.textContent = trExt('enhance.btn.restartLsNow', null, 'Restart Language Server');
        restartBtn.addEventListener('click', async () => {
          if (typeof onRestartLs === 'function') {
            restartBtn.disabled = true;
            try { await onRestartLs(); } finally { restartBtn.disabled = false; }
          }
        });
        lsBanner.appendChild(restartBtn);
      }
      container.appendChild(lsBanner);

      draftConfig.subagentRouting = normalizeSubagentDraft(draftConfig.subagentRouting);
      const subCfg = draftConfig.subagentRouting;
      const subCard = doc.createElement('div');
      subCard.className = 'ctx-ext-subagent-card';
      subCard.id = 'ctx-ext-subagent-card';
      subCard.setAttribute('data-subagent-mode-current', subCfg.mode);

      const subTop = doc.createElement('div');
      subTop.className = 'ctx-ext-subagent-top';

      const subHead = doc.createElement('div');
      subHead.className = 'ctx-ext-subagent-head';
      const subTitle = doc.createElement('div');
      subTitle.className = 'ctx-ext-subagent-title';
      subTitle.textContent = trExt('extModels.subagent.title', null, 'Subagent Model Routing');
      const subDesc = doc.createElement('p');
      subDesc.className = 'ctx-ext-desc';
      subDesc.textContent = trExt('extModels.subagent.desc', null, 'Customize which external model subagent calls use; lightweight internal host checks stay direct.');
      subHead.appendChild(subTitle);
      subHead.appendChild(subDesc);

      const subModes = doc.createElement('div');
      subModes.className = 'ctx-ext-subagent-modes';
      subModes.setAttribute('role', 'radiogroup');
      subModes.setAttribute('aria-label', subTitle.textContent);
      const subModeBtns = [];
      const subDynamicWrap = doc.createElement('div');
      subDynamicWrap.className = 'ctx-ext-subagent-dynamic';

      const renderSubagentBodyInPlace = () => {
        removeSelectEntriesByScope('subagent');
        subDynamicWrap.replaceChildren();
        subCard.setAttribute('data-subagent-mode-current', subCfg.mode);
        const enabledChoices = collectEnabledExternalModelChoices();
        if (subCfg.mode === 'follow_active') {
          const followHint = doc.createElement('div');
          followHint.className = 'ctx-ext-desc';
          followHint.setAttribute('data-subagent-follow-hint', 'true');
          followHint.textContent = trExt('extModels.subagent.followHint', null, 'Subagents inherit the active external model from the main chat; native sessions and internal host requests stay direct.');
          subDynamicWrap.appendChild(followHint);
        } else if (subCfg.mode === 'custom') {
          const subBody = doc.createElement('div');
          subBody.className = 'ctx-ext-subagent-body';

          const targetField = doc.createElement('div');
          targetField.className = 'ctx-ext-field';
          const targetLbl = doc.createElement('span');
          targetLbl.className = 'ctx-ext-label';
          targetLbl.textContent = trExt('extModels.subagent.targetLabel', null, 'Default Subagent Model');
          targetField.appendChild(targetLbl);
          targetField.appendChild(createFlatSelect({
            id: 'ctx-ext-subagent-target-trigger',
            menuId: 'ctx-ext-subagent-target-menu',
            dataAttrName: 'data-ext-subagent-target-select',
            value: subCfg.targetModelId,
            choices: enabledChoices,
            placeholder: enabledChoices.length
              ? trExt('extModels.subagent.selectPlaceholder', null, 'Select an enabled external model')
              : trExt('extModels.subagent.noModelsHint', null, 'Enable at least one external model below first'),
            emptyText: trExt('extModels.subagent.noModelsHint', null, 'Enable at least one external model below first'),
            scrollable: true,
            scope: 'subagent',
            onChange: (nextVal) => {
              if (subCfg.targetModelId === nextVal) return;
              subCfg.targetModelId = nextVal;
              inPlacePatchCount += 1;
              markDirtyInPlace();
            }
          }));
          subBody.appendChild(targetField);

          const slotsDetails = doc.createElement('details');
          slotsDetails.className = 'ctx-ext-pricing-details ctx-ext-subagent-slots';
          slotsDetails.open = subagentSlotsExpanded;
          slotsDetails.addEventListener('toggle', () => {
            subagentSlotsExpanded = slotsDetails.open;
          });
          const slotsSum = doc.createElement('summary');
          slotsSum.textContent = trExt('extModels.subagent.slotOverridesToggle', null, 'Per-Tier Slot Overrides (Optional)');
          slotsDetails.appendChild(slotsSum);

          const slotsGrid = doc.createElement('div');
          slotsGrid.className = 'ctx-ext-subagent-slots-grid';
          const inheritLabel = trExt('extModels.subagent.inheritDefault', null, 'Follow Default Subagent Model');
          const slotChoices = [{ value: '', label: inheritLabel }, ...enabledChoices];
          const slotDefs = [
            ['flash_lite', trExt('extModels.subagent.slotFlashLite', null, 'Flash Lite Slot')],
            ['flash', trExt('extModels.subagent.slotFlash', null, 'Flash Slot')],
            ['pro', trExt('extModels.subagent.slotPro', null, 'Pro Slot')]
          ];
          for (const [slotKey, slotLabel] of slotDefs) {
            const sField = doc.createElement('div');
            sField.className = 'ctx-ext-field';
            const sLbl = doc.createElement('span');
            sLbl.className = 'ctx-ext-label';
            sLbl.textContent = slotLabel;
            sField.appendChild(sLbl);
            sField.appendChild(createFlatSelect({
              id: `ctx-ext-subagent-slot-${slotKey}-trigger`,
              menuId: `ctx-ext-subagent-slot-${slotKey}-menu`,
              dataAttrName: `data-ext-subagent-slot-${slotKey}`,
              value: subCfg.slotOverrides[slotKey] || '',
              choices: slotChoices,
              placeholder: inheritLabel,
              scrollable: true,
              scope: 'subagent',
              onChange: (nextVal) => {
                const prevVal = subCfg.slotOverrides[slotKey] || '';
                if (prevVal === nextVal) return;
                if (nextVal) subCfg.slotOverrides[slotKey] = nextVal;
                else delete subCfg.slotOverrides[slotKey];
                inPlacePatchCount += 1;
                markDirtyInPlace();
              }
            }));
            slotsGrid.appendChild(sField);
          }
          slotsDetails.appendChild(slotsGrid);
          subBody.appendChild(slotsDetails);
          subDynamicWrap.appendChild(subBody);
        }
      };

      const modeSpecs = [
        ['default', trExt('extModels.subagent.modeDefault', null, 'Host Default')],
        ['follow_active', trExt('extModels.subagent.modeFollowActive', null, 'Follow Active External')],
        ['custom', trExt('extModels.subagent.modeCustom', null, 'Custom DIY')]
      ];
      for (const [mVal, mLabel] of modeSpecs) {
        const mBtn = doc.createElement('button');
        mBtn.type = 'button';
        const isAct = subCfg.mode === mVal;
        mBtn.className = 'ctx-ext-subagent-mode-btn' + (isAct ? ' is-active' : '');
        mBtn.setAttribute('role', 'radio');
        mBtn.setAttribute('aria-checked', String(isAct));
        mBtn.setAttribute('data-subagent-mode', mVal);
        mBtn.textContent = mLabel;
        mBtn.addEventListener('click', () => {
          if (subCfg.mode === mVal) return;
          subCfg.mode = mVal;
          const curChoices = collectEnabledExternalModelChoices();
          if (mVal === 'custom' && !subCfg.targetModelId && curChoices.length > 0) {
            subCfg.targetModelId = curChoices[0].value;
          }
          for (const b of subModeBtns) {
            const sel = b === mBtn;
            toggleClassSafe(b, 'is-active', sel);
            b.setAttribute('aria-checked', String(sel));
          }
          renderSubagentBodyInPlace();
          inPlacePatchCount += 1;
          markDirtyInPlace();
        });
        subModeBtns.push(mBtn);
        subModes.appendChild(mBtn);
      }

      subTop.appendChild(subHead);
      subTop.appendChild(subModes);
      subCard.appendChild(subTop);
      renderSubagentBodyInPlace();
      subCard.appendChild(subDynamicWrap);
      container.appendChild(subCard);

      const toProviderDomIdPart = (rawKey) => String(rawKey || '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const getProviderTabId = (key) => `ctx-ext-provider-tab-${toProviderDomIdPart(key)}`;
      const getProviderPanelId = (key) => `ctx-ext-provider-panel-${toProviderDomIdPart(key)}`;

      const tabsHeader = doc.createElement('div');
      tabsHeader.className = 'ctx-ext-provider-tabs-header';
      const tabsBar = doc.createElement('div');
      tabsBar.className = 'ctx-ext-provider-tabs';
      tabsBar.setAttribute('role', 'tablist');
      const providerHost = doc.createElement('div');
      providerHost.className = 'ctx-ext-provider-host';

      const syncProviderTabPillsInPlace = () => {
        for (const pBtn of tabsBar.querySelectorAll('[role="tab"][data-provider-tab]')) {
          const isAct = pBtn.getAttribute('data-provider-tab') === activeProviderKey;
          toggleClassSafe(pBtn, 'is-active', isAct);
          pBtn.setAttribute('aria-selected', String(isAct));
          pBtn.tabIndex = isAct ? 0 : -1;
        }
      };

      const switchProviderInPlace = (nextKey) => {
        if (activeProviderKey === nextKey && !detectState.providerKey) return;
        invalidatePendingDetect();
        cancelDetectSearchRaf();
        resetDetectFilterMemo();
        activeProviderKey = nextKey;
        detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
        syncProviderTabPillsInPlace();
        renderActiveProviderPanelInPlace();
        inPlacePatchCount += 1;
        lastRenderSignature = computeRenderSignature();
      };
      inPlaceSwitchProviderFn = switchProviderInPlace;

      for (const p of workingProviders) {
        const isActiveTab = p._key === activeProviderKey;
        const pill = doc.createElement('button');
        pill.type = 'button';
        pill.id = getProviderTabId(p._key);
        pill.className = 'ctx-ext-provider-pill' + (isActiveTab ? ' is-active' : '');
        pill.setAttribute('role', 'tab');
        pill.setAttribute('aria-selected', String(isActiveTab));
        pill.setAttribute('aria-controls', getProviderPanelId(p._key));
        pill.tabIndex = isActiveTab ? 0 : -1;
        pill.setAttribute('data-provider-tab', p._key);
        const brand = resolveBrandClient({ preset: p.preset, baseUrl: p.baseUrl, providerName: p.name, providerId: p.id, protocol: p.protocol });
        pill.appendChild(createBrandSvgElement(doc, brand, 15));
        const nameSpan = doc.createElement('span');
        nameSpan.className = 'ctx-ext-provider-name';
        const provDisplayName = p.name || p._preset?.name || p.id;
        nameSpan.textContent = provDisplayName;
        nameSpan.title = provDisplayName;
        pill.appendChild(nameSpan);
        const enabledCnt = (p.models || []).filter((m) => m.enabled !== false).length;
        if (enabledCnt > 0) {
          const cnt = doc.createElement('span');
          cnt.className = 'ctx-ext-provider-count';
          cnt.textContent = String(enabledCnt);
          pill.appendChild(cnt);
        }
        pill.addEventListener('click', () => {
          switchProviderInPlace(p._key);
        });
        tabsBar.appendChild(pill);
      }
      tabsBar.addEventListener('keydown', (ev) => {
        const key = ev?.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        const tabs = Array.from(tabsBar.querySelectorAll('[role="tab"][data-provider-tab]'));
        if (tabs.length === 0) return;
        const eventTab = ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('[role="tab"][data-provider-tab]')
          : null;
        const focusedIdx = tabs.indexOf(eventTab || doc.activeElement);
        const activeIdx = tabs.findIndex((t) => t.getAttribute('data-provider-tab') === activeProviderKey);
        const curIdx = focusedIdx >= 0 ? focusedIdx : (activeIdx >= 0 ? activeIdx : 0);
        let nextIdx = curIdx;
        if (key === 'ArrowRight') nextIdx = (curIdx + 1) % tabs.length;
        else if (key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
        else if (key === 'Home') nextIdx = 0;
        else if (key === 'End') nextIdx = tabs.length - 1;
        ev.preventDefault();
        const targetTab = tabs[nextIdx];
        if (!targetTab) return;
        const nextKey = targetTab.getAttribute('data-provider-tab');
        if (nextKey) switchProviderInPlace(nextKey);
        targetTab.focus?.({ preventScroll: true });
      });
      const addCustomBtn = doc.createElement('button');
      addCustomBtn.type = 'button';
      addCustomBtn.className = 'ctx-ext-provider-add-btn';
      addCustomBtn.setAttribute('data-action', 'add-custom-provider');
      addCustomBtn.textContent = '+ ' + trExt('extModels.addCustomProvider', null, 'Custom Provider');
      addCustomBtn.addEventListener('click', () => {
        invalidatePendingDetect();
        detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
        const newId = 'custom_' + Math.random().toString(36).slice(2, 8);
        workingProviders.push({
          id: newId,
          name: trExt('extModels.newProviderName', null, 'Custom Provider'),
          protocol: 'chat',
          baseUrl: 'https://api.example.com/v1',
          enabled: true,
          allowLanHttp: false,
          apiKey: '',
          models: [],
          _preset: null,
          _key: newId,
          _unsaved: true
        });
        activeProviderKey = newId;
        markDirty();
        render();
      });
      const attachExtGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
        || globalThis?.attachMagneticSegmentedGlider
        || null;
      if (attachExtGlider) attachExtGlider(tabsBar, '.ctx-ext-provider-pill[role="tab"]');
      tabsHeader.appendChild(tabsBar);
      tabsHeader.appendChild(addCustomBtn);
      container.appendChild(tabsHeader);

      const renderActiveProviderPanelInPlace = () => {
        cancelDetectSearchRaf();
        removeSelectEntriesByScope('provider');
        providerHost.replaceChildren();
        const cur = workingProviders.find((p) => p._key === activeProviderKey);
        if (!cur) return;
        const panel = doc.createElement('div');
        panel.id = getProviderPanelId(cur._key);
        panel.className = 'ctx-ext-provider-panel';
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', getProviderTabId(cur._key));
        panel.setAttribute('data-active-provider', cur._key);

        const grid = doc.createElement('div');
        grid.className = 'ctx-ext-form-grid';

        const makeField = (labelText, inputEl, wide = false, useDiv = false) => {
          const wrap = doc.createElement(useDiv ? 'div' : 'label');
          wrap.className = 'ctx-ext-field' + (wide ? ' ctx-ext-field-wide' : '');
          const lbl = doc.createElement('span');
          lbl.className = 'ctx-ext-label';
          lbl.textContent = labelText;
          wrap.appendChild(lbl);
          wrap.appendChild(inputEl);
          return wrap;
        };

        const nameInp = doc.createElement('input');
        nameInp.type = 'text';
        nameInp.className = 'ctx-ext-input';
        nameInp.setAttribute('data-ext-field', 'provider-name');
        nameInp.value = cur.name || '';
        nameInp.addEventListener('input', () => {
          cur.name = nameInp.value;
          syncModelProviderBadgesInPlace();
          if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
          markDirtyInPlace();
        });
        grid.appendChild(makeField(trExt('extModels.field.providerName', null, 'Provider Name'), nameInp));

        const baseInp = doc.createElement('input');
        baseInp.type = 'url';
        baseInp.className = 'ctx-ext-input';
        baseInp.setAttribute('data-ext-field', 'base-url');
        baseInp.placeholder = 'https://api.example.com/v1';
        baseInp.value = cur.baseUrl || '';
        const endpointPreview = doc.createElement('div');
        endpointPreview.className = 'ctx-ext-endpoint-preview';
        const updateEndpointText = () => {
          const clean = String(cur.baseUrl || '').trim().replace(/\/+$/, '');
          const suffix = cur.protocol === 'responses' ? 'responses' : (cur.protocol === 'claude' ? 'messages' : 'chat/completions');
          const fullUrl = clean ? `${clean}/${suffix}` : '';
          endpointPreview.textContent = fullUrl;
          endpointPreview.title = fullUrl;
        };
        updateEndpointText();

        const protoChoices = cur._preset?.preset === 'openai'
          ? [['responses', 'OpenAI Responses'], ['chat', 'OpenAI Chat Completions']]
          : (cur._preset?.preset === 'claude'
            ? [['claude', 'Anthropic Messages']]
            : [['chat', 'OpenAI Chat Completions'], ['responses', 'OpenAI Responses'], ['claude', 'Anthropic Messages']]);
        const curProtoChoice = protoChoices.find(([val]) => val === cur.protocol) || protoChoices[0];
        const protoWrap = createFlatSelect({
          id: 'ctx-ext-protocol-trigger',
          menuId: 'ctx-ext-protocol-menu',
          dataAttrName: 'data-ext-protocol-select',
          value: curProtoChoice[0],
          choices: protoChoices.map(([val, text]) => ({ value: val, label: text })),
          scope: 'provider',
          onChange: (val) => {
            const changed = cur.protocol !== val;
            cur.protocol = val;
            if (cur._preset?.bases && cur._preset.bases[cur.protocol]) {
              cur.baseUrl = cur._preset.bases[cur.protocol];
              baseInp.value = cur.baseUrl;
            }
            updateEndpointText();
            if (changed) {
              inPlacePatchCount += 1;
              markDirtyInPlace();
            }
          }
        });
        grid.appendChild(makeField(trExt('extModels.field.protocol', null, 'Protocol'), protoWrap, false, true));

        const lanHttpRow = doc.createElement('div');
        lanHttpRow.className = 'ctx-ext-lan-http-row';
        const lanHttpLbl = doc.createElement('span');
        lanHttpLbl.className = 'ctx-ext-lan-http-label';
        lanHttpLbl.textContent = trExt('sidecar.cm.allowLanHttp', null, 'Allow plaintext LAN HTTP');
        const lanHttpSw = doc.createElement('button');
        lanHttpSw.type = 'button';
        lanHttpSw.id = 'ctx-ext-allow-lan-http';
        lanHttpSw.className = 'ctx-ext-switch ctx-ext-switch-sm';
        lanHttpSw.setAttribute('role', 'switch');
        lanHttpSw.setAttribute('data-ext-field', 'allow-lan-http');
        lanHttpSw.setAttribute('aria-checked', String(cur.allowLanHttp === true));
        lanHttpSw.setAttribute('aria-label', lanHttpLbl.textContent);
        const toggleLanHttp = () => {
          cur.allowLanHttp = !(cur.allowLanHttp === true);
          cur._userDisabledLanHttp = !cur.allowLanHttp;
          lanHttpSw.setAttribute('aria-checked', String(cur.allowLanHttp === true));
          markDirtyInPlace();
        };
        lanHttpSw.addEventListener('click', (ev) => {
          ev.stopPropagation();
          toggleLanHttp();
        });
        lanHttpRow.addEventListener('click', () => {
          toggleLanHttp();
        });
        lanHttpRow.appendChild(lanHttpLbl);
        lanHttpRow.appendChild(lanHttpSw);

        baseInp.addEventListener('input', () => {
          cur.baseUrl = baseInp.value.trim();
          updateEndpointText();
          if (
            !cur._userDisabledLanHttp &&
            cur.allowLanHttp !== true &&
            classifyHttpHostClient(cur.baseUrl) === 'ip_literal'
          ) {
            cur.allowLanHttp = true;
            lanHttpSw.setAttribute('aria-checked', 'true');
          }
          syncModelProviderBadgesInPlace();
          if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
          markDirtyInPlace();
        });
        const baseWrap = makeField(trExt('extModels.field.baseUrl', null, 'API Base URL'), baseInp, false, true);
        baseWrap.appendChild(endpointPreview);
        baseWrap.appendChild(lanHttpRow);
        grid.appendChild(baseWrap);

        const keyInp = doc.createElement('input');
        keyInp.type = 'password';
        keyInp.className = 'ctx-ext-input';
        keyInp.setAttribute('data-ext-field', 'api-key');
        keyInp.autocomplete = 'new-password';
        keyInp.value = cur.apiKey || '';
        keyInp.placeholder = cur._unsaved
          ? trExt('extModels.field.apiKeyPlaceholderNew', null, 'Enter API key')
          : trExt('extModels.field.apiKeyPlaceholderKeep', null, 'Leave blank to keep saved key');
        keyInp.addEventListener('input', () => {
          cur.apiKey = keyInp.value.trim();
          markDirtyInPlace();
        });
        grid.appendChild(makeField(trExt('extModels.field.apiKey', null, 'API Key'), keyInp));

        panel.appendChild(grid);

        const toolbar = doc.createElement('div');
        toolbar.className = 'ctx-ext-toolbar';

        const detectBtn = doc.createElement('button');
        detectBtn.type = 'button';
        detectBtn.className = 'ctx-ext-btn';
        const syncDetectBtnState = (isDetecting) => {
          detectBtn.disabled = false;
          detectBtn.setAttribute('data-action', isDetecting ? 'cancel-detect' : 'detect-models');
          detectBtn.setAttribute('data-detect-loading', isDetecting ? 'true' : 'false');
          detectBtn.textContent = isDetecting
            ? `${trExt('extModels.btn.detecting', null, 'Detecting…')} · ${trExt('plan.form.cancel', null, 'Cancel')}`
            : trExt('extModels.btn.detect', null, 'Detect Models');
        };
        syncDetectBtnState(Boolean(detectState.loading && detectState.providerKey === cur._key));
        detectBtn.addEventListener('click', async () => {
          if (detectState.loading && detectState.providerKey === cur._key) {
            invalidatePendingDetect();
            cancelDetectSearchRaf();
            resetDetectFilterMemo();
            detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
            renderActiveProviderPanelInPlace();
            inPlacePatchCount += 1;
            lastRenderSignature = computeRenderSignature();
            return;
          }
          if (typeof callApi !== 'function') return;
          cancelDetectSearchRaf();
          resetDetectFilterMemo();
          const reqSeq = ++detectReqSeq;
          const targetProviderKey = cur._key;
          clearDetectTimeout();
          detectState = { providerKey: targetProviderKey, loading: true, query: '', entries: null, error: '' };
          syncDetectBtnState(true);
          const prevDetectBox = panel.querySelector?.('.ctx-ext-detect-box');
          if (prevDetectBox) prevDetectBox.remove();
          let timedOut = false;
          try {
            const effectiveAllowLan = cur.allowLanHttp === true;
            const detectApiKey = cur.apiKey || (
              !hasReusableSavedKey(cur) && isAllowedLocalHttpClient(cur.baseUrl, effectiveAllowLan)
                ? LOCAL_HTTP_FALLBACK_KEY
                : undefined
            );
            const detectPromise = (async () => callApi({
              detect: {
                id: cur.id,
                preset: cur.preset,
                protocol: cur.protocol,
                baseUrl: cur.baseUrl,
                apiKey: detectApiKey,
                allowLanHttp: effectiveAllowLan
              }
            }))();
            detectPromise.catch(() => {});
            const timeoutPromise = new Promise((_, reject) => {
              detectTimeoutId = setTimeout(() => {
                detectTimeoutId = null;
                timedOut = true;
                const timeoutErr = new Error(trExt('diag.net.defDiag', null, 'Connection dropped or timed out'));
                timeoutErr.code = 'ETIMEDOUT';
                reject(timeoutErr);
              }, detectTimeoutMs);
            });
            const res = await Promise.race([detectPromise, timeoutPromise]);
            if (disposed || reqSeq !== detectReqSeq) return;
            clearDetectTimeout();
            if (!res?.ok) throw new Error(res?.error || trExt('extModels.err.detectFailed', null, 'Detection failed'));
            const detectedEntries = prepareDetectEntriesSearchIndex(Array.isArray(res.entries) ? res.entries : [], detectFilterMemo);
            resetDetectFilterMemo();
            detectState = { providerKey: targetProviderKey, loading: false, query: '', entries: detectedEntries, error: '' };
          } catch (err) {
            if (disposed || reqSeq !== detectReqSeq) return;
            if (timedOut) {
              detectReqSeq += 1;
            }
            clearDetectTimeout();
            resetDetectFilterMemo();
            detectState = {
              providerKey: targetProviderKey,
              loading: false,
              query: '',
              entries: null,
              error: err?.message || trExt('extModels.err.detectFailed', null, 'Detection failed')
            };
          }
          if (!disposed && activeProviderKey === targetProviderKey) {
            renderActiveProviderPanelInPlace();
            lastRenderSignature = computeRenderSignature();
          }
        });
        toolbar.appendChild(detectBtn);

        if (cur._preset) {
          const resetPresetBtn = doc.createElement('button');
          resetPresetBtn.type = 'button';
          resetPresetBtn.className = 'ctx-ext-btn';
          resetPresetBtn.textContent = trExt('extModels.btn.restorePreset', null, 'Load Official Presets');
          resetPresetBtn.addEventListener('click', () => {
            cur.baseUrl = cur._preset.baseUrl;
            cur.protocol = cur._preset.protocol;
            baseInp.value = cur.baseUrl;
            updateEndpointText();
            const existingById = new Map((cur.models || []).map((m) => [m.id, m]));
            for (const pm of (cur._preset.models || []).slice(0, 6)) {
              if (!existingById.has(pm.id)) {
                cur.models.push({ ...pm, enabled: true });
              }
            }
            syncProviderCountInPlace(container, cur);
            renderModelsListInPlace();
            if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
            inPlacePatchCount += 1;
            markDirtyInPlace();
          });
          toolbar.appendChild(resetPresetBtn);
        }

        const addModelBtn = doc.createElement('button');
        addModelBtn.type = 'button';
        addModelBtn.className = 'ctx-ext-btn';
        addModelBtn.textContent = '+ ' + trExt('extModels.btn.addModel', null, 'Add Model');
        addModelBtn.addEventListener('click', () => {
          const draftId = '';
          const m = {
            id: draftId,
            label: '',
            context: 128000,
            output: 8192,
            effort: 'high',
            levels: ['none', 'low', 'high', 'max'],
            tools: true,
            vision: true,
            enabled: true,
            roles: []
          };
          cur.models = cur.models || [];
          cur.models.push(m);
          expandedModelKeys.add(getModelCardKey(cur._key, m, cur.models.length - 1));
          syncProviderCountInPlace(container, cur);
          renderModelsListInPlace();
          if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
          inPlacePatchCount += 1;
          markDirtyInPlace();
        });
        toolbar.appendChild(addModelBtn);

        const clearAllBtn = doc.createElement('button');
        clearAllBtn.type = 'button';
        clearAllBtn.id = 'ctx-ext-btn-clear-all';
        clearAllBtn.className = 'ctx-ext-btn ctx-ext-btn-danger ctx-ext-btn-clear-all';
        clearAllBtn.setAttribute('data-action', 'clear-all-models');
        clearAllBtn.textContent = trExt('extModels.btn.clearAllModels', null, 'Remove All Models');
        clearAllBtn.disabled = !(Array.isArray(cur.models) && cur.models.length > 0);
        clearAllBtn.addEventListener('click', () => {
          const list = Array.isArray(cur.models) ? cur.models : [];
          if (list.length === 0) return;
          for (const rm of list) {
            if (rm && rm.slot != null) {
              removedRecords.push({ provider: cur.id, id: rm.id, slot: rm.slot });
            }
          }
          cur.models = [];
          const keyPrefix = `${cur._key}:`;
          for (const ek of Array.from(expandedModelKeys)) {
            if (String(ek).startsWith(keyPrefix)) expandedModelKeys.delete(ek);
          }
          for (const pk of Array.from(expandedPricingKeys)) {
            if (String(pk).startsWith(keyPrefix)) expandedPricingKeys.delete(pk);
          }
          syncProviderCountInPlace(container, cur);
          renderModelsListInPlace();
          if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
          inPlacePatchCount += 1;
          markDirtyInPlace();
        });
        toolbar.appendChild(clearAllBtn);

        if (!cur._preset && cur._unsaved) {
          const delProvBtn = doc.createElement('button');
          delProvBtn.type = 'button';
          delProvBtn.className = 'ctx-ext-btn ctx-ext-btn-danger';
          delProvBtn.textContent = trExt('extModels.btn.removeDraft', null, 'Remove Draft');
          delProvBtn.addEventListener('click', () => {
            invalidatePendingDetect();
            detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
            workingProviders = workingProviders.filter((x) => x._key !== cur._key);
            activeProviderKey = workingProviders[0]?._key || 'deepseek';
            markDirty();
            render();
          });
          toolbar.appendChild(delProvBtn);
        }
        panel.appendChild(toolbar);

        const modelsList = doc.createElement('div');
        modelsList.className = 'ctx-ext-models-list';
        let renderedModelCards = [];

        const syncModelProviderBadgesInPlace = () => {
          const { duplicateModelKeys, providerTagById } = computeCrossProviderModelContext();
          const provTag = providerTagById.get(cur.id || cur._key)
            || String(cur.name || cur._preset?.name || extractCompactHostClient(cur.baseUrl) || cur.id || '').trim();
          for (const row of renderedModelCards) {
            const dupKey = getModelDuplicateKey(row.m);
            const shouldShow = cur.enabled !== false
              && row.m.enabled !== false
              && Boolean(dupKey)
              && duplicateModelKeys.has(dupKey)
              && Boolean(provTag);
            let badgeEl = row.tags.querySelector('[data-ext-provider-badge="true"]');
            if (shouldShow) {
              if (!badgeEl) {
                badgeEl = doc.createElement('span');
                badgeEl.className = 'ctx-ext-chip is-provider';
                badgeEl.setAttribute('data-ext-provider-badge', 'true');
                row.tags.appendChild(badgeEl);
              }
              badgeEl.textContent = provTag;
              badgeEl.title = provTag;
            } else if (badgeEl) {
              badgeEl.remove();
            }
          }
        };

        const populateModelDrawer = (drawer, m, idx, cardKey, headRefs) => {
          drawer.replaceChildren();
          const mGrid = doc.createElement('div');
          mGrid.className = 'ctx-ext-form-grid';

          const idInp = doc.createElement('input');
          idInp.type = 'text';
          idInp.className = 'ctx-ext-input';
          idInp.setAttribute('data-ext-model-input', `${cardKey}:id`);
          idInp.value = m.upstreamId || m.id || '';
          idInp.addEventListener('input', () => {
            const trimmed = idInp.value.trim();
            if (m.slot != null) m.upstreamId = trimmed;
            else m.id = trimmed;
            if (headRefs?.idSpan) {
              headRefs.idSpan.textContent = m.upstreamId || m.id || '';
              headRefs.idSpan.title = headRefs.idSpan.textContent;
            }
            syncModelProviderBadgesInPlace();
            if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
            markDirtyInPlace();
          });
          mGrid.appendChild(makeField(trExt('extModels.field.modelId', null, 'Model ID'), idInp));

          const lblInp = doc.createElement('input');
          lblInp.type = 'text';
          lblInp.className = 'ctx-ext-input';
          lblInp.setAttribute('data-ext-model-input', `${cardKey}:label`);
          lblInp.value = m.label || '';
          lblInp.addEventListener('input', () => {
            m.label = lblInp.value;
            if (headRefs?.nameSpan) {
              const nextTitle = m.label || m.upstreamId || m.id || trExt('extModels.untitledModel', null, 'New Model');
              headRefs.nameSpan.textContent = nextTitle;
              headRefs.nameSpan.title = nextTitle;
            }
            syncModelProviderBadgesInPlace();
            if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
            markDirtyInPlace();
          });
          mGrid.appendChild(makeField(trExt('extModels.field.displayName', null, 'Display Name'), lblInp));

          const ctxInp = doc.createElement('input');
          ctxInp.type = 'number';
          ctxInp.min = '1024';
          ctxInp.className = 'ctx-ext-input';
          ctxInp.setAttribute('data-ext-model-input', `${cardKey}:context`);
          ctxInp.value = m.context || '';
          ctxInp.placeholder = '128000';
          ctxInp.addEventListener('input', () => {
            m.context = sanitizeExtPositiveInt(ctxInp.value, 1024, MAX_EXT_TOKENS);
            if (headRefs?.ctxChip) {
              headRefs.ctxChip.textContent = fmtCompactTokens(m.context || 128000);
            }
            markDirtyInPlace();
          });
          mGrid.appendChild(makeField(trExt('extModels.field.contextWindow', null, 'Context Window'), ctxInp));

          const outInp = doc.createElement('input');
          outInp.type = 'number';
          outInp.min = '256';
          outInp.className = 'ctx-ext-input';
          outInp.setAttribute('data-ext-model-input', `${cardKey}:output`);
          outInp.value = m.output || '';
          outInp.placeholder = '8192';
          outInp.addEventListener('input', () => {
            m.output = sanitizeExtPositiveInt(outInp.value, 256, MAX_EXT_TOKENS);
            markDirtyInPlace();
          });
          mGrid.appendChild(makeField(trExt('extModels.field.maxOutput', null, 'Max Output'), outInp));

          drawer.appendChild(mGrid);

          const effWrap = doc.createElement('div');
          effWrap.className = 'ctx-ext-field';
          const effLbl = doc.createElement('span');
          effLbl.className = 'ctx-ext-label';
          effLbl.textContent = trExt('extModels.field.thinkingLevels', null, 'Native Thinking Effort Levels (select 2+ to show native submenu)');
          effWrap.appendChild(effLbl);
          const pillRow = doc.createElement('div');
          pillRow.className = 'ctx-ext-effort-pills';
          for (const lvl of ALL_EFFORT_KEYS) {
            const selected = Array.isArray(m.levels) && m.levels.includes(lvl);
            const pBtn = doc.createElement('button');
            pBtn.type = 'button';
            pBtn.className = 'ctx-ext-effort-pill' + (selected ? ' is-selected' : '');
            pBtn.setAttribute('aria-pressed', String(selected));
            pBtn.textContent = trExt(EFFORT_I18N_KEY[lvl], null, lvl);
            pBtn.addEventListener('click', () => {
              const set = new Set(Array.isArray(m.levels) ? m.levels : []);
              if (set.has(lvl)) set.delete(lvl);
              else set.add(lvl);
              m.levels = ALL_EFFORT_KEYS.filter((k) => set.has(k));
              if (m.levels.length > 0 && !m.levels.includes(m.effort)) {
                m.effort = m.levels.includes('high') ? 'high' : m.levels[0];
              }
              const nextSel = set.has(lvl);
              pBtn.classList.toggle('is-selected', nextSel);
              pBtn.setAttribute('aria-pressed', String(nextSel));
              if (headRefs?.syncEffortChip) headRefs.syncEffortChip();
              inPlacePatchCount += 1;
              markDirtyInPlace();
            });
            pillRow.appendChild(pBtn);
          }
          effWrap.appendChild(pillRow);
          drawer.appendChild(effWrap);

          const flagsRow = doc.createElement('div');
          flagsRow.className = 'ctx-ext-flags-row';
          const addToggle = (labelTxt, checked, onChange) => {
            const l = doc.createElement('label');
            l.className = 'ctx-ext-check';
            const c = doc.createElement('input');
            c.type = 'checkbox';
            c.checked = Boolean(checked);
            c.addEventListener('change', () => {
              onChange(c.checked);
              markDirtyInPlace();
            });
            l.appendChild(c);
            const s = doc.createElement('span');
            s.textContent = labelTxt;
            l.appendChild(s);
            flagsRow.appendChild(l);
          };
          addToggle(trExt('extModels.flag.tools', null, 'Tools'), m.tools !== false, (v) => { m.tools = v; });
          addToggle(trExt('extModels.flag.vision', null, 'Vision'), Boolean(m.vision), (v) => { m.vision = v; });
          addToggle(trExt('extModels.flag.orchestrator', null, 'Orchestrator'), Array.isArray(m.roles) && m.roles.includes('orchestrator'), (v) => {
            const s = new Set(Array.isArray(m.roles) ? m.roles : []);
            if (v) s.add('orchestrator'); else s.delete('orchestrator');
            m.roles = [...s];
          });
          addToggle(trExt('extModels.flag.executor', null, 'Executor'), Array.isArray(m.roles) && m.roles.includes('executor'), (v) => {
            const s = new Set(Array.isArray(m.roles) ? m.roles : []);
            if (v) s.add('executor'); else s.delete('executor');
            m.roles = [...s];
          });
          drawer.appendChild(flagsRow);

          const pricingDetails = doc.createElement('details');
          pricingDetails.className = 'ctx-ext-pricing-details';
          pricingDetails.open = expandedPricingKeys.has(cardKey);
          pricingDetails.addEventListener('toggle', () => {
            if (pricingDetails.open) expandedPricingKeys.add(cardKey);
            else expandedPricingKeys.delete(cardKey);
            inPlacePatchCount += 1;
          });
          const pricingSum = doc.createElement('summary');
          const idRateKey = String(m.id || '').toLowerCase();
          const upRateKey = String(m.upstreamId || '').toLowerCase();
          const baseRate = Object.prototype.hasOwnProperty.call(prices, idRateKey)
            ? prices[idRateKey]
            : (upRateKey && Object.prototype.hasOwnProperty.call(prices, upRateKey) ? prices[upRateKey] : null);
          const hasValidCustomPricing = (pricingObj) => Boolean(
            pricingObj && typeof pricingObj === 'object'
            && Object.values(pricingObj).some((val) => sanitizeExtPrice(val) !== undefined)
          );
          if (m.pricing && !hasValidCustomPricing(m.pricing)) {
            m.pricing = undefined;
          }
          const syncPricingSummary = () => {
            const isCustom = hasValidCustomPricing(m.pricing);
            pricingSum.textContent = trExt('extModels.pricing.title', null, 'API Pricing ($ / 1M tokens)') +
              ' · ' + (isCustom
                ? trExt('extModels.pricing.custom', null, 'Custom')
                : (baseRate ? trExt('extModels.pricing.reference', null, 'Reference') : trExt('extModels.pricing.unpriced', null, 'Unpriced')));
          };
          const customPricing = hasValidCustomPricing(m.pricing) ? m.pricing : null;
          syncPricingSummary();
          pricingDetails.appendChild(pricingSum);
          const pGrid = doc.createElement('div');
          pGrid.className = 'ctx-ext-form-grid';
          pGrid.style.marginTop = '8px';
          const priceInputs = {};
          const syncPricingFromInputs = () => {
            const nextPricing = {};
            let hasAny = false;
            for (const [k, inpEl] of Object.entries(priceInputs)) {
              const sp = sanitizeExtPrice(inpEl.value);
              if (sp !== undefined) {
                nextPricing[k] = sp;
                hasAny = true;
              }
            }
            m.pricing = hasAny ? nextPricing : undefined;
            syncPricingSummary();
            markDirtyInPlace();
          };
          for (const [pk, pKey] of [['input', 'extModels.pricing.input'], ['output', 'extModels.pricing.output'], ['cache', 'extModels.pricing.cache'], ['write', 'extModels.pricing.write']]) {
            const pInp = doc.createElement('input');
            pInp.type = 'number';
            pInp.min = '0';
            pInp.step = 'any';
            pInp.className = 'ctx-ext-input';
            pInp.setAttribute('data-ext-model-input', `${cardKey}:price:${pk}`);
            const customVal = customPricing ? sanitizeExtPrice(customPricing[pk]) : undefined;
            pInp.value = customVal !== undefined ? String(customVal) : '';
            const refVal = baseRate ? sanitizeExtPrice(baseRate[pk]) : undefined;
            if (refVal !== undefined) pInp.placeholder = String(refVal);
            priceInputs[pk] = pInp;
            pInp.addEventListener('input', syncPricingFromInputs);
            pGrid.appendChild(makeField(trExt(pKey, null, pk), pInp));
          }
          pricingDetails.appendChild(pGrid);
          drawer.appendChild(pricingDetails);

          const rowActions = doc.createElement('div');
          rowActions.className = 'ctx-ext-toolbar';
          const rmBtn = doc.createElement('button');
          rmBtn.type = 'button';
          rmBtn.className = 'ctx-ext-btn ctx-ext-btn-danger';
          rmBtn.textContent = trExt('extModels.btn.removeModel', null, 'Remove Model');
          rmBtn.addEventListener('click', () => {
            if (m.slot != null) removedRecords.push({ provider: cur.id, id: m.id, slot: m.slot });
            const curIdx = (cur.models || []).indexOf(m);
            if (curIdx >= 0) cur.models.splice(curIdx, 1);
            expandedModelKeys.delete(cardKey);
            expandedPricingKeys.delete(cardKey);
            syncProviderCountInPlace(container, cur);
            renderModelsListInPlace();
            if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
            inPlacePatchCount += 1;
            markDirtyInPlace();
          });
          rowActions.appendChild(rmBtn);
          drawer.appendChild(rowActions);
        };

        const renderModelsListInPlace = () => {
          modelsList.replaceChildren();
          renderedModelCards = [];
          const rows = cur.models || [];
          clearAllBtn.disabled = rows.length === 0;
          if (rows.length === 0) {
            const empty = doc.createElement('div');
            empty.className = 'ctx-ext-desc';
            empty.style.padding = '8px 4px';
            empty.textContent = trExt('extModels.emptyModels', null, 'No models added for this provider yet. Use Detect Models, Load Official Presets, or Add Model.');
            modelsList.appendChild(empty);
            return;
          }
          rows.forEach((m, idx) => {
            const cardKey = getModelCardKey(cur._key, m, idx);
            const isOpen = expandedModelKeys.has(cardKey);
            const card = doc.createElement('div');
            card.className = 'ctx-ext-model-card';
            card.setAttribute('data-ext-model-id', m.id || '');

            const drawerId = `ctx-ext-model-drawer-${++extUiElementSeq}`;
            const displayName = m.label || m.upstreamId || m.id || trExt('extModels.untitledModel', null, 'New Model');

            const headRow = doc.createElement('div');
            headRow.className = 'ctx-ext-model-head-row';

            const sw = doc.createElement('button');
            sw.type = 'button';
            sw.className = 'ctx-ext-switch ctx-ext-switch-sm';
            sw.setAttribute('role', 'switch');
            sw.setAttribute('aria-checked', String(m.enabled !== false));
            sw.setAttribute('aria-label', displayName);
            sw.addEventListener('click', (ev) => {
              ev.stopPropagation();
              m.enabled = !(m.enabled !== false);
              sw.setAttribute('aria-checked', String(m.enabled !== false));
              syncProviderCountInPlace(container, cur);
              syncModelProviderBadgesInPlace();
              if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
              inPlacePatchCount += 1;
              markDirtyInPlace();
            });
            headRow.appendChild(sw);

            const head = doc.createElement('button');
            head.type = 'button';
            head.className = 'ctx-ext-model-head';
            head.setAttribute('aria-expanded', String(isOpen));
            head.setAttribute('aria-controls', drawerId);

            const brand = resolveBrandClient({
              id: m.id,
              upstreamId: m.upstreamId,
              label: m.label,
              preset: cur.preset,
              providerId: cur.id,
              providerName: cur.name,
              baseUrl: cur.baseUrl,
              protocol: cur.protocol
            });
            head.appendChild(createBrandSvgElement(doc, brand, 16));

            const meta = doc.createElement('div');
            meta.className = 'ctx-ext-model-meta';
            const titleLine = doc.createElement('div');
            titleLine.className = 'ctx-ext-model-title-line';
            const nameSpan = doc.createElement('span');
            nameSpan.className = 'ctx-ext-model-name';
            nameSpan.textContent = displayName;
            nameSpan.title = displayName;
            titleLine.appendChild(nameSpan);
            let idSpan = null;
            if (m.id) {
              idSpan = doc.createElement('span');
              idSpan.className = 'ctx-ext-model-id';
              const idText = m.upstreamId || m.id;
              idSpan.textContent = idText;
              idSpan.title = idText;
              titleLine.appendChild(idSpan);
            }
            meta.appendChild(titleLine);

            const tags = doc.createElement('div');
            tags.className = 'ctx-ext-model-tags';
            const ctxChip = doc.createElement('span');
            ctxChip.className = 'ctx-ext-chip';
            ctxChip.textContent = fmtCompactTokens(m.context || 128000);
            tags.appendChild(ctxChip);

            let effChip = null;
            const syncEffortChip = () => {
              const lvls = Array.isArray(m.levels) && m.levels.length > 1 ? m.levels : (m.effort ? [m.effort] : []);
              if (lvls.length > 0) {
                if (!effChip) {
                  effChip = doc.createElement('span');
                  effChip.className = 'ctx-ext-chip is-effort';
                  tags.appendChild(effChip);
                }
                effChip.textContent = trExt('extModels.thinkingLabel', null, 'Thinking') + ': ' +
                  lvls.map((l) => trExt(EFFORT_I18N_KEY[l] || l, null, l)).join(' / ');
              } else if (effChip) {
                effChip.remove();
                effChip = null;
              }
            };
            syncEffortChip();
            meta.appendChild(tags);
            head.appendChild(meta);

            const caretSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
            caretSvg.setAttribute('viewBox', '0 0 16 16');
            caretSvg.setAttribute('fill', 'none');
            caretSvg.setAttribute('aria-hidden', 'true');
            caretSvg.classList.add('ctx-ext-model-chevron');
            if (isOpen) caretSvg.classList.add('is-open');
            const caretPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
            caretPath.setAttribute('d', 'M6 4L10 8L6 12');
            caretPath.setAttribute('stroke', 'currentColor');
            caretPath.setAttribute('stroke-width', '1.7');
            caretPath.setAttribute('stroke-linecap', 'round');
            caretPath.setAttribute('stroke-linejoin', 'round');
            caretSvg.appendChild(caretPath);
            head.appendChild(caretSvg);
            headRow.appendChild(head);

            const quickRmBtn = doc.createElement('button');
            quickRmBtn.type = 'button';
            quickRmBtn.className = 'ctx-ext-model-quick-remove';
            quickRmBtn.setAttribute('data-action', 'quick-remove-model');
            const rmLabel = trExt('extModels.btn.removeModel', null, 'Remove Model');
            quickRmBtn.setAttribute('aria-label', rmLabel);
            quickRmBtn.title = rmLabel;
            quickRmBtn.textContent = '×';
            quickRmBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              if (m.slot != null) removedRecords.push({ provider: cur.id, id: m.id, slot: m.slot });
              const curIdx = (cur.models || []).indexOf(m);
              if (curIdx >= 0) cur.models.splice(curIdx, 1);
              expandedModelKeys.delete(cardKey);
              expandedPricingKeys.delete(cardKey);
              syncProviderCountInPlace(container, cur);
              renderModelsListInPlace();
              if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
              inPlacePatchCount += 1;
              markDirtyInPlace();
            });
            headRow.appendChild(quickRmBtn);

            const drawer = doc.createElement('div');
            drawer.id = drawerId;
            drawer.className = 'ctx-ext-model-drawer';
            drawer.hidden = !isOpen;
            let drawerPopulated = false;
            const headRefs = { nameSpan, idSpan, ctxChip, syncEffortChip };
            if (isOpen) {
              populateModelDrawer(drawer, m, idx, cardKey, headRefs);
              drawerPopulated = true;
            }

            const toggleDrawerInPlace = () => {
              const nextOpen = !expandedModelKeys.has(cardKey);
              if (nextOpen) {
                expandedModelKeys.add(cardKey);
                if (!drawerPopulated) {
                  populateModelDrawer(drawer, m, idx, cardKey, headRefs);
                  drawerPopulated = true;
                }
              } else {
                expandedModelKeys.delete(cardKey);
              }
              drawer.hidden = !nextOpen;
              head.setAttribute('aria-expanded', String(nextOpen));
              caretSvg.classList.toggle('is-open', nextOpen);
              inPlacePatchCount += 1;
              lastRenderSignature = computeRenderSignature();
            };

            head.addEventListener('click', toggleDrawerInPlace);
            head.addEventListener('keydown', (ev) => {
              if (ev.isComposing || ev.keyCode === 229) return;
              if (ev.key === 'Escape' && expandedModelKeys.has(cardKey)) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation?.();
                toggleDrawerInPlace();
              }
            });

            card.appendChild(headRow);
            card.appendChild(drawer);
            renderedModelCards.push({ card, tags, m });
            modelsList.appendChild(card);
          });
          syncModelProviderBadgesInPlace();
        };

        if (detectState.providerKey === cur._key && (detectState.error || Array.isArray(detectState.entries))) {
          const dBox = doc.createElement('div');
          dBox.className = 'ctx-ext-detect-box';
          if (detectState.error) {
            const errEl = doc.createElement('div');
            errEl.className = 'ctx-ext-feedback is-error';
            errEl.textContent = detectState.error;
            dBox.appendChild(errEl);
          } else {
            const dTop = doc.createElement('div');
            dTop.className = 'ctx-ext-detect-toolbar';
            const qInp = doc.createElement('input');
            qInp.type = 'search';
            qInp.className = 'ctx-ext-input ctx-ext-detect-search';
            qInp.placeholder = trExt('extModels.detect.search', null, 'Filter models…');
            qInp.value = detectState.query || '';

            const dGrid = doc.createElement('div');
            dGrid.className = 'ctx-ext-detect-grid';

            prepareDetectEntriesSearchIndex(detectState.entries, detectFilterMemo);
            const getFilteredEntries = () => filterDetectEntries(detectState.entries, detectState.query, detectFilterMemo);
            const detectItemPool = new Map();
            let lastDetectVisibleSig = '';

            const getOrCreateDetectItem = (mData) => {
              let cached = detectItemPool.get(mData.id);
              if (cached) return cached;
              const lbl = doc.createElement('label');
              lbl.className = 'ctx-ext-detect-item';
              const cb = doc.createElement('input');
              cb.type = 'checkbox';
              cb.addEventListener('change', () => {
                if (cb.checked) {
                  if (!cur.models.some((m) => m.id === mData.id)) {
                    cur.models.push({ ...mData, enabled: true });
                  }
                } else {
                  const idx = cur.models.findIndex((m) => m.id === mData.id);
                  if (idx >= 0) {
                    const rm = cur.models[idx];
                    if (rm.slot != null) removedRecords.push({ provider: cur.id, id: rm.id, slot: rm.slot });
                    const rmCardKey = getModelCardKey(cur._key, rm, idx);
                    expandedModelKeys.delete(rmCardKey);
                    expandedPricingKeys.delete(rmCardKey);
                    cur.models.splice(idx, 1);
                  }
                }
                syncProviderCountInPlace(container, cur);
                renderModelsListInPlace();
                if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
                inPlacePatchCount += 1;
                markDirtyInPlace();
              });
              const b = resolveBrandClient({ id: mData.id, label: mData.label, preset: cur.preset, baseUrl: cur.baseUrl, protocol: cur.protocol });
              lbl.appendChild(cb);
              lbl.appendChild(createBrandSvgElement(doc, b, 14));
              const sp = doc.createElement('span');
              sp.className = 'ctx-ext-detect-item-label';
              sp.textContent = mData.id;
              sp.title = mData.label && mData.label !== mData.id ? `${mData.label} (${mData.id})` : mData.id;
              lbl.appendChild(sp);
              cached = { lbl, cb };
              detectItemPool.set(mData.id, cached);
              return cached;
            };

            const renderDetectGrid = () => {
              detectFilterMemo.gridRenderCount += 1;
              const selectedIds = new Set((cur.models || []).map((m) => m?.id));
              const slice = getFilteredEntries().slice(0, 60);
              const visibleSig = slice.map((item) => item.model.id).join('\u0001');
              if (visibleSig === lastDetectVisibleSig && dGrid.children.length === slice.length) {
                for (const item of slice) {
                  const cached = detectItemPool.get(item.model.id);
                  if (cached) cached.cb.checked = selectedIds.has(item.model.id);
                }
                return;
              }
              lastDetectVisibleSig = visibleSig;
              const nextNodes = [];
              for (const item of slice) {
                const entry = getOrCreateDetectItem(item.model);
                entry.cb.checked = selectedIds.has(item.model.id);
                nextNodes.push(entry.lbl);
              }
              dGrid.replaceChildren(...nextNodes);
            };

            const scheduleDetectFilterUpdate = (ev) => {
              if (ev && (ev.isComposing || ev.keyCode === 229)) return;
              const nextQuery = qInp.value;
              if (detectState.query === nextQuery && !detectSearchRafId) return;
              detectState.query = nextQuery;
              const winRef = doc.defaultView || (typeof window !== 'undefined' ? window : null);
              if (!winRef || typeof winRef.requestAnimationFrame !== 'function') {
                renderDetectGrid();
                return;
              }
              if (detectSearchRafId) return;
              detectSearchWin = winRef;
              detectSearchRafId = winRef.requestAnimationFrame(() => {
                detectSearchRafId = 0;
                detectSearchWin = null;
                if (disposed || dGrid.isConnected === false) return;
                renderDetectGrid();
              });
            };
            qInp.addEventListener('input', scheduleDetectFilterUpdate);
            qInp.addEventListener('compositionend', () => scheduleDetectFilterUpdate(null));
            qInp.addEventListener('keydown', (ev) => {
              if (ev.isComposing || ev.keyCode === 229) return;
              if (ev.key === 'Escape' && (qInp.value || detectState.query)) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation?.();
                cancelDetectSearchRaf();
                qInp.value = '';
                detectState.query = '';
                renderDetectGrid();
              }
            });
            dTop.appendChild(qInp);

            const selAllBtn = doc.createElement('button');
            selAllBtn.type = 'button';
            selAllBtn.className = 'ctx-ext-btn ctx-ext-detect-btn';
            selAllBtn.textContent = trExt('extModels.detect.selectAll', null, 'Select All');
            selAllBtn.addEventListener('click', () => {
              cancelDetectSearchRaf();
              const existingIds = new Set((cur.models || []).map((m) => m?.id));
              for (const item of getFilteredEntries()) {
                if (!existingIds.has(item.model.id)) {
                  existingIds.add(item.model.id);
                  cur.models.push({ ...item.model, enabled: true });
                }
              }
              syncProviderCountInPlace(container, cur);
              renderDetectGrid();
              renderModelsListInPlace();
              if (subCfg.mode === 'custom') renderSubagentBodyInPlace();
              inPlacePatchCount += 1;
              markDirtyInPlace();
            });
            dTop.appendChild(selAllBtn);

            const doneBtn = doc.createElement('button');
            doneBtn.type = 'button';
            doneBtn.className = 'ctx-ext-btn ctx-ext-detect-btn';
            doneBtn.textContent = trExt('extModels.detect.done', null, 'Done');
            doneBtn.addEventListener('click', () => {
              invalidatePendingDetect();
              cancelDetectSearchRaf();
              resetDetectFilterMemo();
              detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
              renderActiveProviderPanelInPlace();
              inPlacePatchCount += 1;
              lastRenderSignature = computeRenderSignature();
            });
            dTop.appendChild(doneBtn);
            dBox.appendChild(dTop);

            renderDetectGrid();
            dBox.appendChild(dGrid);
          }
          panel.appendChild(dBox);
        }

        renderModelsListInPlace();
        panel.appendChild(modelsList);
        providerHost.appendChild(panel);
      };

      renderActiveProviderPanelInPlace();
      container.appendChild(providerHost);

      const footer = doc.createElement('div');
      footer.className = 'ctx-ext-footer';
      const fb = doc.createElement('div');
      fb.id = 'ctx-ext-feedback';
      fb.className = 'ctx-ext-feedback' + (feedbackTone ? ' is-' + feedbackTone : '');
      fb.setAttribute('role', 'status');
      fb.textContent = feedbackText;
      footer.appendChild(fb);

      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.id = 'ctx-ext-btn-save';
      syncSaveButtonEl(saveBtn);
      saveBtn.addEventListener('click', () => { void save(); });
      footer.appendChild(saveBtn);
      container.appendChild(footer);

      restoreFocusSnapshot(container, focusSnap);
    }

    async function load(force = false) {
      if (disposed || loading || (loadedOnce && !force)) return;
      if (typeof callApi !== 'function') return;
      const loadStartEpoch = editEpoch;
      loading = true;
      try {
        const res = await callApi({});
        if (disposed) return;
        if (res && res.ok && res.config) {
          const nextLsAttached = Boolean(res.lsAttached || res.connected);
          const nextNeedsLsRestart = Boolean(res.needsLsRestart);
          const nextPresets = Array.isArray(res.presets) ? res.presets : presets;
          const nextPrices = res.prices || prices;
          const containerNow = typeof getContainer === 'function' ? getContainer() : null;
          if ((!force && isDirty) || saving || editEpoch !== loadStartEpoch) {
            if (!presets.length && nextPresets.length) presets = nextPresets;
            if (!Object.keys(prices).length && nextPrices) prices = nextPrices;
            lsAttached = nextLsAttached;
            needsLsRestart = nextNeedsLsRestart;
            loadedOnce = true;
            loading = false;
            lastRenderSkipped = true;
            syncLsBannerInPlace(containerNow);
            syncSaveButtonEl(containerNow?.querySelector?.('#ctx-ext-btn-save'));
            lastRenderSignature = computeRenderSignature();
            return;
          }
          const prevConfigJson = loadedOnce ? JSON.stringify(draftConfig) : '';
          const prevPresetsJson = loadedOnce ? JSON.stringify(presets) : '';
          const prevPricesJson = loadedOnce ? JSON.stringify(prices) : '';
          const configUnchanged = loadedOnce
            && !isDirty
            && prevConfigJson === JSON.stringify(res.config)
            && prevPresetsJson === JSON.stringify(nextPresets)
            && prevPricesJson === JSON.stringify(nextPrices);
          if (configUnchanged && containerNow?.getAttribute?.('data-ext-rendered') === 'true') {
            lsAttached = nextLsAttached;
            needsLsRestart = nextNeedsLsRestart;
            loading = false;
            lastRenderSkipped = true;
            syncLsBannerInPlace(containerNow);
            syncSaveButtonEl(containerNow.querySelector?.('#ctx-ext-btn-save'));
            lastRenderSignature = computeRenderSignature();
          } else {
            invalidatePendingDetect();
            detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
            draftConfig = structuredClone(res.config);
            presets = nextPresets;
            prices = nextPrices;
            lsAttached = nextLsAttached;
            needsLsRestart = nextNeedsLsRestart;
            removedRecords = [];
            isDirty = false;
            hasAppliedOnce = false;
            userExplicitlyDisabledMaster = false;
            loadedOnce = true;
            loading = false;
            syncWorkingFromConfig();
            render();
          }
          try {
            window.dispatchEvent(new CustomEvent('cv:models-updated', { detail: res.brandMeta || buildBrandMetaFromDraft() }));
          } catch { }
        }
      } catch { } finally {
        loading = false;
      }
    }

    async function save() {
      if (disposed || saving || typeof callApi !== 'function') return;
      saving = true;
      syncingModels = false;
      feedbackText = '';
      feedbackTone = '';
      try { window.__AG_PLANNED_LS_SYNC_UNTIL__ = Math.max(Number(window.__AG_PLANNED_LS_SYNC_UNTIL__ || 0), Date.now() + 8000); } catch { }
      const saveBtnNow = typeof getContainer === 'function' ? getContainer()?.querySelector?.('#ctx-ext-btn-save') : null;
      if (saveBtnNow) syncSaveButtonEl(saveBtnNow);
      else render();
      let saveSucceeded = false;
      try {
        const providersToSave = [];
        for (const p of workingProviders) {
          const cleanModels = (p.models || [])
            .filter((m) => m && String(m.id || '').trim())
            .map((m) => {
              const out = {
                id: String(m.id).trim(),
                enabled: m.enabled !== false,
                tools: m.tools !== false,
                vision: Boolean(m.vision)
              };
              if (m.slot != null) out.slot = Number(m.slot);
              if (m.label) out.label = String(m.label).trim();
              if (m.upstreamId) out.upstreamId = String(m.upstreamId).trim();
              const safeContext = sanitizeExtPositiveInt(m.context, 1, MAX_EXT_TOKENS);
              const safeOutput = sanitizeExtPositiveInt(m.output, 1, MAX_EXT_TOKENS);
              const safeBudget = sanitizeExtPositiveInt(m.budget, 1, MAX_EXT_TOKENS);
              if (safeContext !== undefined) out.context = safeContext;
              if (safeOutput !== undefined) out.output = safeOutput;
              if (typeof m.thinking === 'boolean') out.thinking = m.thinking;
              if (safeBudget !== undefined) out.budget = safeBudget;
              if (typeof m.codex === 'boolean') out.codex = m.codex;
              if (Array.isArray(m.levels) && m.levels.length > 1) {
                out.levels = m.levels.slice();
                out.effort = m.levels.includes(m.effort) ? m.effort : (m.levels.includes('high') ? 'high' : m.levels[0]);
              } else if (m.effort) {
                out.effort = m.effort;
              }
              if (Array.isArray(m.roles) && m.roles.length > 0) out.roles = m.roles.slice();
              if (m.pricing && typeof m.pricing === 'object') {
                const cleanPrice = {};
                for (const [k, v] of Object.entries(m.pricing)) {
                  const sp = sanitizeExtPrice(v);
                  if (sp !== undefined) cleanPrice[k] = sp;
                }
                if (Object.keys(cleanPrice).length > 0) out.pricing = cleanPrice;
              }
              return out;
            });
          const isLocalHttpAllowed = isAllowedLocalHttpClient(p.baseUrl, p.allowLanHttp === true);
          const needsFallbackKey = !p.apiKey && !hasReusableSavedKey(p) && isLocalHttpAllowed && (
            cleanModels.length > 0 || String(p.baseUrl || '').trim() !== String(p._preset?.baseUrl || '').trim()
          );
          const effectiveApiKey = p.apiKey || (needsFallbackKey ? LOCAL_HTTP_FALLBACK_KEY : '');
          if (p._unsaved && !effectiveApiKey && cleanModels.length === 0) continue;
          const entry = {
            id: p.id,
            name: p.name,
            protocol: p.protocol,
            baseUrl: p.baseUrl,
            enabled: p.enabled !== false,
            allowLanHttp: p.allowLanHttp === true,
            models: cleanModels
          };
          if (p.preset) entry.preset = p.preset;
          if (effectiveApiKey) entry.apiKey = effectiveApiKey;
          providersToSave.push(entry);
        }
        const hasConfiguredIntent = providersToSave.some((entry) => {
          if (entry.enabled === false) return false;
          const wp = workingProviders.find((item) => item.id === entry.id);
          const hasStoredOrNewKey = Boolean(entry.apiKey) || Boolean(wp && !wp._unsaved);
          const hasEnabledModel = Array.isArray(entry.models) && entry.models.some((m) => m.enabled !== false);
          return Boolean(entry.apiKey) || (hasStoredOrNewKey && hasEnabledModel);
        });
        if (!draftConfig.enabled && !userExplicitlyDisabledMaster && hasConfiguredIntent) {
          draftConfig.enabled = true;
        }
        const res = await callApi({
          save: {
            enabled: Boolean(draftConfig.enabled),
            subagentRouting: normalizeSubagentDraft(draftConfig.subagentRouting),
            providers: providersToSave,
            removed: removedRecords
          }
        });
        if (!res?.ok) throw new Error(res?.error || trExt('extModels.err.saveFailed', null, 'Save failed'));
        if (res.lsRestartScheduled || res.lsRestarted) {
          syncingModels = true;
          try { window.__AG_PLANNED_LS_SYNC_UNTIL__ = Math.max(Number(window.__AG_PLANNED_LS_SYNC_UNTIL__ || 0), Date.now() + 6000); } catch { }
          const curBtn = typeof getContainer === 'function' ? getContainer()?.querySelector?.('#ctx-ext-btn-save') : null;
          if (curBtn) syncSaveButtonEl(curBtn);
        }
        invalidatePendingDetect();
        detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
        draftConfig = structuredClone(res.config);
        presets = Array.isArray(res.presets) ? res.presets : presets;
        prices = res.prices || prices;
        lsAttached = Boolean(res.lsAttached || res.connected);
        needsLsRestart = Boolean(res.needsLsRestart);
        removedRecords = [];
        isDirty = false;
        hasAppliedOnce = true;
        userExplicitlyDisabledMaster = false;
        syncWorkingFromConfig();
        feedbackTone = '';
        feedbackText = '';
        try {
          window.dispatchEvent(new CustomEvent('cv:models-updated', { detail: res.brandMeta || buildBrandMetaFromDraft() }));
        } catch { }
        if (typeof window.__AG_METER_REFRESH_HOST_MODELS__ === 'function') {
          try {
            await window.__AG_METER_REFRESH_HOST_MODELS__({
              lsRestarted: Boolean(res.lsRestarted || res.lsRestartScheduled),
              lsReady: Boolean(res.lsReady),
              expectedLabels: buildBrandMetaFromDraft().map((item) => item.label)
            });
          } catch { }
        }
        saveSucceeded = true;
      } catch (err) {
        feedbackTone = 'error';
        feedbackText = err?.message || trExt('extModels.err.saveFailed', null, 'Save failed');
      } finally {
        saving = false;
        syncingModels = false;
        const containerNow = typeof getContainer === 'function' ? getContainer() : null;
        if (!saveSucceeded && containerNow?.getAttribute?.('data-ext-rendered') === 'true') {
          const fbEl = containerNow.querySelector?.('#ctx-ext-feedback');
          if (fbEl) {
            fbEl.textContent = feedbackText;
            fbEl.className = 'ctx-ext-feedback' + (feedbackTone ? ' is-' + feedbackTone : '');
          }
          syncSaveButtonEl(containerNow.querySelector?.('#ctx-ext-btn-save'));
          inPlacePatchCount += 1;
          lastRenderSignature = computeRenderSignature();
        } else {
          render();
        }
      }
    }

    function unmount() {
      invalidatePendingDetect();
      cancelDetectSearchRaf();
      inPlaceSwitchProviderFn = null;
      if (typeof outsideClickCleanup === 'function') {
        try { outsideClickCleanup(); } catch { }
        outsideClickCleanup = null;
      }
      resetDetectFilterMemo();
      lastRenderSignature = '';
      const container = typeof getContainer === 'function' ? getContainer() : null;
      if (container) {
        try { container.removeAttribute?.('data-ext-rendered'); } catch { }
        try { container.replaceChildren?.(); } catch { }
      }
    }

    function destroy() {
      disposed = true;
      unmount();
    }

    return {
      load,
      render,
      save,
      unmount,
      destroy,
      setActiveProvider: (key) => {
        if (disposed) return;
        if (activeProviderKey === key && !detectState.providerKey) return;
        if (typeof inPlaceSwitchProviderFn === 'function') {
          inPlaceSwitchProviderFn(key);
          return;
        }
        invalidatePendingDetect();
        cancelDetectSearchRaf();
        resetDetectFilterMemo();
        detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
        activeProviderKey = key;
        render();
      },
      getState: () => ({
        enabled: draftConfig.enabled,
        subagentRouting: normalizeSubagentDraft(draftConfig.subagentRouting),
        activeProviderKey,
        lsAttached,
        needsLsRestart,
        isDirty,
        editEpoch,
        detectReqSeq,
        detectLoading: Boolean(detectState.loading),
        providerCount: workingProviders.length,
        renderCount,
        lastRenderSkipped,
        inPlacePatchCount,
        disposed,
        hasPendingDetectRaf: Boolean(detectSearchRafId),
        hasGlobalListeners: Boolean(outsideClickCleanup),
        detectFilterStats: {
          precomputeCount: detectFilterMemo.precomputeCount,
          cacheHits: detectFilterMemo.cacheHits,
          gridRenderCount: detectFilterMemo.gridRenderCount
        }
      })
    };
  }

  const exported = {
    createExternalModelsController,
    buildExternalModelsCenterCss,
    prepareDetectEntriesSearchIndex,
    filterDetectEntries,
    resolveBrandClient,
    createBrandSvgElement
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }

  return exported;
})();
