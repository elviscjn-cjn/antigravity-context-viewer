/**
 * 主设置页「外部模型接入与独立计费」配置中心与原生模型选择器品牌增强模块 (external-models-ui.js)
 *
 * 设计规范：
 * 1. 严格遵循零双滚动条原则：所有展开抽屉、检测列表、模型卡片均自然撑开外层唯一滚动容器；
 * 2. 顶部主卡片 + 服务商分段胶囊切换 + 紧凑双列网格 + 圆角模型行卡片 + 默认折叠计费面板；
 * 3. 所有可见文案 100% 通过 t('extModels.*') 读取，支持 21 国语言实时切换。
 */
const {
  createExternalModelsController,
  buildExternalModelsCenterCss
} = (function () {
  'use strict';

  const MODEL_SPRITE_RAW = /* @INSERT_MODEL_ICON_SPRITE */ '';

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

  function resolveBrandClient(meta) {
    const input = typeof meta === 'string' ? { id: meta } : (meta && typeof meta === 'object' ? meta : {});
    const cands = [input.upstreamId, input.id, input.label].map((v) => String(v || '').trim()).filter(Boolean);
    for (const raw of cands) {
      const tail = raw.includes('/') ? raw.split('/').pop() : raw;
      for (const c of [tail, raw]) {
        for (const [b, re] of BRAND_PATTERNS) {
          if (re.test(c)) return b;
        }
      }
    }
    const preset = String(input.preset || '').trim().toLowerCase();
    if (preset && ['openai', 'deepseek', 'claude', 'gemini', 'qwen', 'grok', 'kimi', 'minimax', 'zhipu', 'mistral', 'meta'].includes(preset)) {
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
    return 'custom';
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
    }
    return svg;
  }

  function fmtCompactTokens(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '128K';
    if (num >= 1000000) {
      const m = num / 1000000;
      return `${Number.isInteger(m) ? m : m.toFixed(2).replace(/\.?0+$/, '')}M`;
    }
    if (num >= 1000) return `${Math.round(num / 1000)}K`;
    return String(Math.round(num));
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
        margin-top: 14px;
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
        font-weight: 600;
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
        font-weight: 500;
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
        width: 38px;
        height: 22px;
        border-radius: 999px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.28));
        background: var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.2));
        cursor: pointer;
        padding: 0;
        transition: background-color 160ms cubic-bezier(0.23, 1, 0.32, 1), border-color 160ms ease, transform 120ms ease;
      }
      .ctx-ext-switch:active { transform: scale(0.95); }
      .ctx-ext-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 999px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ctx-ext-switch[aria-checked="true"] {
        background: var(--ag-ns-accent, #3b82f6);
        border-color: transparent;
      }
      .ctx-ext-switch[aria-checked="true"]::after {
        transform: translateX(16px);
      }
      .ctx-ext-switch-sm {
        width: 32px;
        height: 18px;
      }
      .ctx-ext-switch-sm::after {
        width: 12px;
        height: 12px;
      }
      .ctx-ext-switch-sm[aria-checked="true"]::after {
        transform: translateX(14px);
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
      .ctx-ext-provider-tabs {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ctx-ext-provider-pill {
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
        font-weight: 500;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 150ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease, transform 120ms ease;
      }
      .ctx-ext-provider-pill:hover {
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 10%, var(--ag-ns-inset-bg, rgba(127, 127, 127, 0.12)));
      }
      .ctx-ext-provider-pill:active {
        transform: scale(0.97);
      }
      .ctx-ext-provider-pill.is-active {
        border-color: var(--ag-ns-accent, #3b82f6);
        background: color-mix(in srgb, var(--ag-ns-accent, #3b82f6) 14%, transparent);
        font-weight: 600;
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
        gap: 4px;
        min-width: 0;
      }
      .ctx-ext-field-wide {
        grid-column: 1 / -1;
      }
      .ctx-ext-label {
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.92));
      }
      .ctx-ext-input,
      .ctx-ext-select {
        width: 100%;
        height: 32px;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.24));
        background: var(--ag-ns-input-bg, rgba(0, 0, 0, 0.16));
        color: var(--ag-ns-text, var(--text, inherit));
        font-size: 12.5px;
        font-family: inherit;
        outline: none;
        transition: border-color 140ms ease;
      }
      .ctx-ext-input:focus,
      .ctx-ext-select:focus {
        outline: none;
        box-shadow: none;
        border-color: var(--ag-ns-border, rgba(127, 127, 127, 0.36));
      }
      .ctx-ext-endpoint-preview {
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
        word-break: break-all;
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
        font-weight: 500;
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
      .ctx-ext-btn-danger {
        color: #f87171;
        border-color: rgba(248, 113, 113, 0.28);
      }
      .ctx-ext-detect-box {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 11px 12px;
        border-radius: 9px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.22));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.05));
        overflow: visible !important;
      }
      .ctx-ext-detect-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
        gap: 6px;
      }
      .ctx-ext-detect-item {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 8px;
        border-radius: 6px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
        font-size: 12px;
        cursor: pointer;
      }
      .ctx-ext-models-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow: visible !important;
      }
      .ctx-ext-model-card {
        border-radius: 9px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.2));
        background: var(--ag-ns-card-bg, rgba(127, 127, 127, 0.04));
        overflow: visible !important;
      }
      .ctx-ext-model-head {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 9px 12px;
        cursor: pointer;
        user-select: none;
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
        flex-wrap: wrap;
      }
      .ctx-ext-model-name {
        font-size: 13px;
        font-weight: 600;
        color: var(--ag-ns-text, var(--text, inherit));
      }
      .ctx-ext-model-id {
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--ag-ns-muted, rgba(154, 154, 166, 0.85));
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
      .ctx-ext-model-drawer {
        padding: 12px;
        border-top: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.14));
        display: flex;
        flex-direction: column;
        gap: 10px;
        overflow: visible !important;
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
        font-weight: 600;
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
        gap: 5px;
        cursor: pointer;
      }
      .ctx-ext-pricing-details {
        border-radius: 8px;
        border: 1px solid var(--ag-ns-border, rgba(127, 127, 127, 0.16));
        padding: 8px 10px;
      }
      .ctx-ext-pricing-details > summary {
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
        color: var(--ag-ns-muted, inherit);
      }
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
    `;
  }

  function createExternalModelsController(options = {}) {
    const callApi = options.callCustomModelsApi;
    const onRestartLs = options.onRestartLanguageServer;
    const getContainer = options.getContainer;

    let draftConfig = { enabled: false, providers: [] };
    let presets = [];
    let prices = {};
    let lsAttached = false;
    let needsLsRestart = false;
    let activeProviderKey = 'deepseek';
    let expandedModelKeys = new Set();
    let detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
    let removedRecords = [];
    let feedbackText = '';
    let feedbackTone = '';
    let saving = false;
    let loadedOnce = false;
    let loading = false;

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
          result.push({ ...existing, _preset: preset, _key: preset.preset });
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
      for (const p of (draftConfig.providers || [])) {
        if (!p.preset) {
          result.push({ ...p, _preset: null, _key: p.id });
        }
      }
      return result;
    }

    let workingProviders = [];

    function syncWorkingFromConfig() {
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

    function render() {
      const container = typeof getContainer === 'function' ? getContainer() : null;
      if (!container) return;
      const doc = container.ownerDocument || document;
      container.replaceChildren();
      container.className = 'ctx-ext-center';

      // 1. 顶部主卡片 Header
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
        render();
      });
      switchWrap.appendChild(switchLbl);
      switchWrap.appendChild(masterSw);

      header.appendChild(headText);
      header.appendChild(switchWrap);
      container.appendChild(header);

      // 2. LS 挂载状态提示条（启用外部模型后展示）
      const lsBanner = doc.createElement('div');
      lsBanner.className = 'ctx-ext-ls-banner' + (lsAttached && !needsLsRestart ? ' is-connected' : '');
      lsBanner.id = 'ctx-ext-ls-banner';
      lsBanner.hidden = !draftConfig.enabled;
      const lsStatus = doc.createElement('div');
      lsStatus.className = 'ctx-ext-ls-status';
      const dot = doc.createElement('span');
      dot.className = 'ctx-ext-pulse-dot';
      const lsText = doc.createElement('span');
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

      // 3. 服务商分段胶囊栏
      const tabsBar = doc.createElement('div');
      tabsBar.className = 'ctx-ext-provider-tabs';
      tabsBar.setAttribute('role', 'tablist');
      for (const p of workingProviders) {
        const pill = doc.createElement('button');
        pill.type = 'button';
        pill.className = 'ctx-ext-provider-pill' + (p._key === activeProviderKey ? ' is-active' : '');
        pill.setAttribute('role', 'tab');
        pill.setAttribute('aria-selected', String(p._key === activeProviderKey));
        pill.setAttribute('data-provider-tab', p._key);
        const brand = resolveBrandClient({ preset: p.preset, baseUrl: p.baseUrl, providerName: p.name, providerId: p.id, protocol: p.protocol });
        pill.appendChild(createBrandSvgElement(doc, brand, 15));
        const nameSpan = doc.createElement('span');
        nameSpan.textContent = p.name || p._preset?.name || p.id;
        pill.appendChild(nameSpan);
        const enabledCnt = (p.models || []).filter((m) => m.enabled !== false).length;
        if (enabledCnt > 0) {
          const cnt = doc.createElement('span');
          cnt.className = 'ctx-ext-provider-count';
          cnt.textContent = String(enabledCnt);
          pill.appendChild(cnt);
        }
        pill.addEventListener('click', () => {
          activeProviderKey = p._key;
          detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
          render();
        });
        tabsBar.appendChild(pill);
      }
      const addCustomBtn = doc.createElement('button');
      addCustomBtn.type = 'button';
      addCustomBtn.className = 'ctx-ext-provider-pill';
      addCustomBtn.setAttribute('data-action', 'add-custom-provider');
      addCustomBtn.textContent = '+ ' + trExt('extModels.addCustomProvider', null, 'Custom Provider');
      addCustomBtn.addEventListener('click', () => {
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
        render();
      });
      tabsBar.appendChild(addCustomBtn);
      container.appendChild(tabsBar);

      // 4. 当前选中服务商表单面板
      const cur = workingProviders.find((p) => p._key === activeProviderKey);
      if (cur) {
        const panel = doc.createElement('div');
        panel.className = 'ctx-ext-provider-panel';
        panel.setAttribute('data-active-provider', cur._key);

        const grid = doc.createElement('div');
        grid.className = 'ctx-ext-form-grid';

        const makeField = (labelText, inputEl, wide = false) => {
          const wrap = doc.createElement('label');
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
        nameInp.value = cur.name || '';
        nameInp.addEventListener('input', () => { cur.name = nameInp.value; });
        grid.appendChild(makeField(trExt('extModels.field.providerName', null, 'Provider Name'), nameInp));

        const protoSel = doc.createElement('select');
        protoSel.className = 'ctx-ext-select';
        const protoChoices = cur._preset?.preset === 'openai'
          ? [['responses', 'OpenAI Responses'], ['chat', 'OpenAI Chat Completions']]
          : (cur._preset?.preset === 'claude'
            ? [['claude', 'Anthropic Messages']]
            : [['chat', 'OpenAI Chat Completions'], ['responses', 'OpenAI Responses'], ['claude', 'Anthropic Messages']]);
        for (const [val, text] of protoChoices) {
          const opt = doc.createElement('option');
          opt.value = val;
          opt.textContent = text;
          if (cur.protocol === val) opt.selected = true;
          protoSel.appendChild(opt);
        }
        protoSel.addEventListener('change', () => {
          cur.protocol = protoSel.value;
          if (cur._preset?.bases && cur._preset.bases[cur.protocol]) {
            cur.baseUrl = cur._preset.bases[cur.protocol];
          }
          render();
        });
        grid.appendChild(makeField(trExt('extModels.field.protocol', null, 'Protocol'), protoSel));

        const baseInp = doc.createElement('input');
        baseInp.type = 'url';
        baseInp.className = 'ctx-ext-input';
        baseInp.placeholder = 'https://api.example.com/v1';
        baseInp.value = cur.baseUrl || '';
        const endpointPreview = doc.createElement('div');
        endpointPreview.className = 'ctx-ext-endpoint-preview';
        const updateEndpointText = () => {
          const clean = String(cur.baseUrl || '').trim().replace(/\/+$/, '');
          const suffix = cur.protocol === 'responses' ? 'responses' : (cur.protocol === 'claude' ? 'messages' : 'chat/completions');
          endpointPreview.textContent = clean ? `${clean}/${suffix}` : '';
        };
        updateEndpointText();
        baseInp.addEventListener('input', () => {
          cur.baseUrl = baseInp.value.trim();
          updateEndpointText();
        });
        const baseWrap = makeField(trExt('extModels.field.baseUrl', null, 'API Base URL'), baseInp);
        baseWrap.appendChild(endpointPreview);
        grid.appendChild(baseWrap);

        const keyInp = doc.createElement('input');
        keyInp.type = 'password';
        keyInp.className = 'ctx-ext-input';
        keyInp.autocomplete = 'new-password';
        keyInp.value = cur.apiKey || '';
        keyInp.placeholder = cur._unsaved
          ? trExt('extModels.field.apiKeyPlaceholderNew', null, 'Enter API key')
          : trExt('extModels.field.apiKeyPlaceholderKeep', null, 'Leave blank to keep saved key');
        keyInp.addEventListener('input', () => { cur.apiKey = keyInp.value.trim(); });
        grid.appendChild(makeField(trExt('extModels.field.apiKey', null, 'API Key'), keyInp));

        panel.appendChild(grid);

        // 操作栏
        const toolbar = doc.createElement('div');
        toolbar.className = 'ctx-ext-toolbar';

        const detectBtn = doc.createElement('button');
        detectBtn.type = 'button';
        detectBtn.className = 'ctx-ext-btn';
        detectBtn.disabled = detectState.loading && detectState.providerKey === cur._key;
        detectBtn.textContent = (detectState.loading && detectState.providerKey === cur._key)
          ? trExt('extModels.btn.detecting', null, 'Detecting…')
          : trExt('extModels.btn.detect', null, 'Detect Models');
        detectBtn.addEventListener('click', async () => {
          if (typeof callApi !== 'function') return;
          detectState = { providerKey: cur._key, loading: true, query: '', entries: null, error: '' };
          render();
          try {
            const res = await callApi({
              detect: {
                id: cur.id,
                preset: cur.preset,
                protocol: cur.protocol,
                baseUrl: cur.baseUrl,
                apiKey: cur.apiKey || undefined,
                allowLanHttp: cur.allowLanHttp === true
              }
            });
            if (!res?.ok) throw new Error(res?.error || trExt('extModels.err.detectFailed', null, 'Detection failed'));
            detectState = { providerKey: cur._key, loading: false, query: '', entries: res.entries || [], error: '' };
          } catch (err) {
            detectState = { providerKey: cur._key, loading: false, query: '', entries: null, error: err?.message || 'Error' };
          }
          render();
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
            const existingById = new Map((cur.models || []).map((m) => [m.id, m]));
            for (const pm of (cur._preset.models || []).slice(0, 6)) {
              if (!existingById.has(pm.id)) {
                cur.models.push({ ...pm, enabled: true });
              }
            }
            render();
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
          expandedModelKeys.add(`${cur._key}:${cur.models.length - 1}`);
          render();
        });
        toolbar.appendChild(addModelBtn);

        if (!cur._preset && cur._unsaved) {
          const delProvBtn = doc.createElement('button');
          delProvBtn.type = 'button';
          delProvBtn.className = 'ctx-ext-btn ctx-ext-btn-danger';
          delProvBtn.textContent = trExt('extModels.btn.removeDraft', null, 'Remove Draft');
          delProvBtn.addEventListener('click', () => {
            workingProviders = workingProviders.filter((x) => x._key !== cur._key);
            activeProviderKey = workingProviders[0]?._key || 'deepseek';
            render();
          });
          toolbar.appendChild(delProvBtn);
        }
        panel.appendChild(toolbar);

        // 自动检测结果面板（自然撑开，无嵌套滚动条）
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
            dTop.className = 'ctx-ext-toolbar';
            const qInp = doc.createElement('input');
            qInp.type = 'search';
            qInp.className = 'ctx-ext-input';
            qInp.style.maxWidth = '220px';
            qInp.placeholder = trExt('extModels.detect.search', null, 'Filter models…');
            qInp.value = detectState.query || '';
            qInp.addEventListener('input', () => {
              detectState.query = qInp.value;
              render();
            });
            dTop.appendChild(qInp);

            const filtered = detectState.entries.filter((item) => {
              if (!detectState.query) return true;
              return String(item.model?.id || '').toLowerCase().includes(detectState.query.toLowerCase());
            });

            const selAllBtn = doc.createElement('button');
            selAllBtn.type = 'button';
            selAllBtn.className = 'ctx-ext-btn';
            selAllBtn.textContent = trExt('extModels.detect.selectAll', null, 'Select All');
            selAllBtn.addEventListener('click', () => {
              for (const item of filtered) {
                if (!cur.models.some((m) => m.id === item.model.id)) {
                  cur.models.push({ ...item.model, enabled: true });
                }
              }
              render();
            });
            dTop.appendChild(selAllBtn);

            const doneBtn = doc.createElement('button');
            doneBtn.type = 'button';
            doneBtn.className = 'ctx-ext-btn';
            doneBtn.textContent = trExt('extModels.detect.done', null, 'Done');
            doneBtn.addEventListener('click', () => {
              detectState = { providerKey: null, loading: false, query: '', entries: null, error: '' };
              render();
            });
            dTop.appendChild(doneBtn);
            dBox.appendChild(dTop);

            const dGrid = doc.createElement('div');
            dGrid.className = 'ctx-ext-detect-grid';
            for (const item of filtered.slice(0, 60)) {
              const mData = item.model;
              const lbl = doc.createElement('label');
              lbl.className = 'ctx-ext-detect-item';
              const cb = doc.createElement('input');
              cb.type = 'checkbox';
              cb.checked = (cur.models || []).some((m) => m.id === mData.id);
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
                    cur.models.splice(idx, 1);
                  }
                }
                render();
              });
              const b = resolveBrandClient({ id: mData.id, preset: cur.preset, baseUrl: cur.baseUrl, protocol: cur.protocol });
              lbl.appendChild(cb);
              lbl.appendChild(createBrandSvgElement(doc, b, 14));
              const sp = doc.createElement('span');
              sp.textContent = mData.id;
              lbl.appendChild(sp);
              dGrid.appendChild(lbl);
            }
            dBox.appendChild(dGrid);
          }
          panel.appendChild(dBox);
        }

        // 已添加模型行卡片列表
        const modelsList = doc.createElement('div');
        modelsList.className = 'ctx-ext-models-list';
        const rows = cur.models || [];
        if (rows.length === 0) {
          const empty = doc.createElement('div');
          empty.className = 'ctx-ext-desc';
          empty.style.padding = '8px 4px';
          empty.textContent = trExt('extModels.emptyModels', null, 'No models added for this provider yet. Use Detect Models, Load Official Presets, or Add Model.');
          modelsList.appendChild(empty);
        } else {
          rows.forEach((m, idx) => {
            const cardKey = `${cur._key}:${m.slot != null ? m.slot : idx}`;
            const isOpen = expandedModelKeys.has(cardKey);
            const card = doc.createElement('div');
            card.className = 'ctx-ext-model-card';
            card.setAttribute('data-ext-model-id', m.id || '');

            const head = doc.createElement('div');
            head.className = 'ctx-ext-model-head';

            const sw = doc.createElement('button');
            sw.type = 'button';
            sw.className = 'ctx-ext-switch ctx-ext-switch-sm';
            sw.setAttribute('role', 'switch');
            sw.setAttribute('aria-checked', String(m.enabled !== false));
            sw.addEventListener('click', (ev) => {
              ev.stopPropagation();
              m.enabled = !(m.enabled !== false);
              render();
            });
            head.appendChild(sw);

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
            nameSpan.textContent = m.label || m.upstreamId || m.id || trExt('extModels.untitledModel', null, 'New Model');
            titleLine.appendChild(nameSpan);
            if (m.id) {
              const idSpan = doc.createElement('span');
              idSpan.className = 'ctx-ext-model-id';
              idSpan.textContent = m.upstreamId || m.id;
              titleLine.appendChild(idSpan);
            }
            meta.appendChild(titleLine);

            const tags = doc.createElement('div');
            tags.className = 'ctx-ext-model-tags';
            const ctxChip = doc.createElement('span');
            ctxChip.className = 'ctx-ext-chip';
            ctxChip.textContent = fmtCompactTokens(m.context || 128000);
            tags.appendChild(ctxChip);

            const lvls = Array.isArray(m.levels) && m.levels.length > 1 ? m.levels : (m.effort ? [m.effort] : []);
            if (lvls.length > 0) {
              const effChip = doc.createElement('span');
              effChip.className = 'ctx-ext-chip is-effort';
              effChip.textContent = trExt('extModels.thinkingLabel', null, 'Thinking') + ': ' +
                lvls.map((l) => trExt(EFFORT_I18N_KEY[l] || l, null, l)).join(' / ');
              tags.appendChild(effChip);
            }
            meta.appendChild(tags);
            head.appendChild(meta);

            const caret = doc.createElement('span');
            caret.className = 'ctx-ext-label';
            caret.textContent = isOpen ? '▾' : '▸';
            head.appendChild(caret);

            head.addEventListener('click', () => {
              if (expandedModelKeys.has(cardKey)) expandedModelKeys.delete(cardKey);
              else expandedModelKeys.add(cardKey);
              render();
            });
            card.appendChild(head);

            // 展开抽屉
            const drawer = doc.createElement('div');
            drawer.className = 'ctx-ext-model-drawer';
            drawer.hidden = !isOpen;
            if (isOpen) {
              const mGrid = doc.createElement('div');
              mGrid.className = 'ctx-ext-form-grid';

              const idInp = doc.createElement('input');
              idInp.type = 'text';
              idInp.className = 'ctx-ext-input';
              idInp.value = m.upstreamId || m.id || '';
              idInp.addEventListener('input', () => {
                if (m.slot != null) m.upstreamId = idInp.value.trim();
                else m.id = idInp.value.trim();
              });
              mGrid.appendChild(makeField(trExt('extModels.field.modelId', null, 'Model ID'), idInp));

              const lblInp = doc.createElement('input');
              lblInp.type = 'text';
              lblInp.className = 'ctx-ext-input';
              lblInp.value = m.label || '';
              lblInp.addEventListener('input', () => { m.label = lblInp.value; });
              mGrid.appendChild(makeField(trExt('extModels.field.displayName', null, 'Display Name'), lblInp));

              const ctxInp = doc.createElement('input');
              ctxInp.type = 'number';
              ctxInp.min = '1024';
              ctxInp.className = 'ctx-ext-input';
              ctxInp.value = m.context || '';
              ctxInp.placeholder = '128000';
              ctxInp.addEventListener('input', () => { m.context = ctxInp.value ? Number(ctxInp.value) : undefined; });
              mGrid.appendChild(makeField(trExt('extModels.field.contextWindow', null, 'Context Window'), ctxInp));

              const outInp = doc.createElement('input');
              outInp.type = 'number';
              outInp.min = '256';
              outInp.className = 'ctx-ext-input';
              outInp.value = m.output || '';
              outInp.placeholder = '8192';
              outInp.addEventListener('input', () => { m.output = outInp.value ? Number(outInp.value) : undefined; });
              mGrid.appendChild(makeField(trExt('extModels.field.maxOutput', null, 'Max Output'), outInp));

              drawer.appendChild(mGrid);

              // 多档思考强度胶囊多选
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
                pBtn.textContent = trExt(EFFORT_I18N_KEY[lvl], null, lvl);
                pBtn.addEventListener('click', () => {
                  const set = new Set(Array.isArray(m.levels) ? m.levels : []);
                  if (set.has(lvl)) set.delete(lvl);
                  else set.add(lvl);
                  m.levels = ALL_EFFORT_KEYS.filter((k) => set.has(k));
                  if (m.levels.length > 0 && !m.levels.includes(m.effort)) {
                    m.effort = m.levels.includes('high') ? 'high' : m.levels[0];
                  }
                  render();
                });
                pillRow.appendChild(pBtn);
              }
              effWrap.appendChild(pillRow);
              drawer.appendChild(effWrap);

              // 能力与角色开关
              const flagsRow = doc.createElement('div');
              flagsRow.className = 'ctx-ext-flags-row';
              const addToggle = (labelTxt, checked, onChange) => {
                const l = doc.createElement('label');
                l.className = 'ctx-ext-check';
                const c = doc.createElement('input');
                c.type = 'checkbox';
                c.checked = Boolean(checked);
                c.addEventListener('change', () => onChange(c.checked));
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

              // 默认折叠的 API 计费单价子面板
              const pricingDetails = doc.createElement('details');
              pricingDetails.className = 'ctx-ext-pricing-details';
              const pricingSum = doc.createElement('summary');
              const baseRate = Object.prototype.hasOwnProperty.call(prices, String(m.id || '').toLowerCase()) ? prices[String(m.id || '').toLowerCase()] : null;
              const rateSrc = m.pricing || baseRate || {};
              pricingSum.textContent = trExt('extModels.pricing.title', null, 'API Pricing ($ / 1M tokens)') +
                ' · ' + (m.pricing ? trExt('extModels.pricing.custom', null, 'Custom') : (baseRate ? trExt('extModels.pricing.reference', null, 'Reference') : trExt('extModels.pricing.unpriced', null, 'Unpriced')));
              pricingDetails.appendChild(pricingSum);
              const pGrid = doc.createElement('div');
              pGrid.className = 'ctx-ext-form-grid';
              pGrid.style.marginTop = '8px';
              for (const [pk, pKey] of [['input', 'extModels.pricing.input'], ['output', 'extModels.pricing.output'], ['cache', 'extModels.pricing.cache'], ['write', 'extModels.pricing.write']]) {
                const pInp = doc.createElement('input');
                pInp.type = 'number';
                pInp.min = '0';
                pInp.step = 'any';
                pInp.className = 'ctx-ext-input';
                pInp.value = rateSrc[pk] != null ? String(rateSrc[pk]) : '';
                pInp.addEventListener('input', () => {
                  m.pricing = { ...(m.pricing || baseRate || {}), [pk]: pInp.value === '' ? undefined : Number(pInp.value) };
                });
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
                cur.models.splice(idx, 1);
                expandedModelKeys.delete(cardKey);
                render();
              });
              rowActions.appendChild(rmBtn);
              drawer.appendChild(rowActions);
            }
            card.appendChild(drawer);
            modelsList.appendChild(card);
          });
        }
        panel.appendChild(modelsList);
        container.appendChild(panel);
      }

      // 5. 底部保存栏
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
      saveBtn.className = 'ctx-ext-btn ctx-ext-btn-primary';
      saveBtn.disabled = saving || loading;
      if (saveBtn.disabled) {
        saveBtn.title = saving
          ? trExt('extModels.btn.saving', null, 'Saving…')
          : trExt('extModels.btn.detecting', null, 'Loading…');
      }
      saveBtn.textContent = saving
        ? trExt('extModels.btn.saving', null, 'Saving…')
        : trExt('extModels.btn.save', null, 'Save External Model Settings');
      saveBtn.addEventListener('click', () => { void save(); });
      footer.appendChild(saveBtn);
      container.appendChild(footer);
    }

    async function load(force = false) {
      if (loading || (loadedOnce && !force)) return;
      if (typeof callApi !== 'function') return;
      loading = true;
      try {
        const res = await callApi({});
        if (res && res.ok && res.config) {
          draftConfig = structuredClone(res.config);
          presets = Array.isArray(res.presets) ? res.presets : presets;
          prices = res.prices || prices;
          lsAttached = Boolean(res.lsAttached || res.connected);
          needsLsRestart = Boolean(res.needsLsRestart);
          removedRecords = [];
          loadedOnce = true;
          syncWorkingFromConfig();
          render();
          try {
            window.dispatchEvent(new CustomEvent('cv:models-updated', { detail: res.brandMeta || buildBrandMetaFromDraft() }));
          } catch { }
        }
      } catch { } finally {
        loading = false;
      }
    }

    async function save() {
      if (saving || typeof callApi !== 'function') return;
      saving = true;
      feedbackText = '';
      feedbackTone = '';
      render();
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
              if (Number.isSafeInteger(Number(m.context)) && Number(m.context) > 0) out.context = Number(m.context);
              if (Number.isSafeInteger(Number(m.output)) && Number(m.output) > 0) out.output = Number(m.output);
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
                  if (v !== undefined && v !== null && v !== '') cleanPrice[k] = v;
                }
                if (Object.keys(cleanPrice).length > 0) out.pricing = cleanPrice;
              }
              return out;
            });
          if (p._unsaved && !p.apiKey && cleanModels.length === 0) continue;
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
          if (p.apiKey) entry.apiKey = p.apiKey;
          providersToSave.push(entry);
        }
        const res = await callApi({
          save: {
            enabled: Boolean(draftConfig.enabled),
            providers: providersToSave,
            removed: removedRecords
          }
        });
        if (!res?.ok) throw new Error(res?.error || trExt('extModels.err.saveFailed', null, 'Save failed'));
        draftConfig = structuredClone(res.config);
        presets = Array.isArray(res.presets) ? res.presets : presets;
        prices = res.prices || prices;
        lsAttached = Boolean(res.lsAttached || res.connected);
        needsLsRestart = Boolean(res.needsLsRestart);
        removedRecords = [];
        syncWorkingFromConfig();
        feedbackTone = 'ok';
        feedbackText = !res.modelsEnabled
          ? trExt('extModels.msg.savedDisabled', null, 'Saved · External models disabled')
          : (lsAttached
            ? trExt('extModels.msg.savedConnected', null, 'Saved · Local API proxy active')
            : trExt('extModels.msg.savedNeedRestart', null, 'Saved · Restart Language Server to apply'));
        try {
          window.dispatchEvent(new CustomEvent('cv:models-updated', { detail: res.brandMeta || buildBrandMetaFromDraft() }));
        } catch { }
      } catch (err) {
        feedbackTone = 'error';
        feedbackText = err?.message || trExt('extModels.err.saveFailed', null, 'Save failed');
      } finally {
        saving = false;
        render();
      }
    }

    return {
      load,
      render,
      save,
      setActiveProvider: (key) => { activeProviderKey = key; render(); },
      getState: () => ({ enabled: draftConfig.enabled, activeProviderKey, lsAttached, needsLsRestart, providerCount: workingProviders.length })
    };
  }

  return {
    createExternalModelsController,
    buildExternalModelsCenterCss
  };
})();
