// =========================================================================
// 模块 1B: 完整上下文面板 Soft Ink 浅墨语义色板 (chart-palette.js)
// 唯一语义色彩真源：集中定义浅色(#FCFCFD)与深色(#151517)双主题数据可视化 Token，
// 彻底与宿主强调色(--ag-host-accent / --primary)解耦，所有 strong >= 4.5:1、mid >= 3.0:1。
// =========================================================================
const __AG_CHART_PALETTE__ = (function (rootScope) {
  'use strict';

  const VIZ_SEMANTIC_KEYS = Object.freeze([
    'fresh',
    'cache',
    'cacheWrite',
    'output',
    'thinking',
    'tool',
    'toolDefs',
    'skills',
    'injection',
    'summary',
    'user',
    'system',
    'error'
  ]);

  const VIZ_CSS_SLUG = Object.freeze({
    fresh: 'fresh',
    cache: 'cache',
    cacheWrite: 'cache-write',
    output: 'output',
    thinking: 'thinking',
    tool: 'tool',
    toolDefs: 'tool-defs',
    skills: 'skills',
    injection: 'injection',
    summary: 'summary',
    user: 'user',
    system: 'system',
    error: 'error'
  });

  const VIZ_SEMANTIC_ALIASES = Object.freeze({
    fresh: 'fresh',
    input: 'fresh',
    cache: 'cache',
    cacheread: 'cache',
    prune: 'cache',
    trim: 'cache',
    files: 'cache',
    cachewrite: 'cacheWrite',
    cache_write: 'cacheWrite',
    'cache-write': 'cacheWrite',
    cwrite: 'cacheWrite',
    output: 'output',
    assistant: 'output',
    stream: 'output',
    model: 'output',
    switch: 'output',
    thinking: 'thinking',
    think: 'thinking',
    tool: 'tool',
    tools: 'tool',
    toolresults: 'tool',
    command: 'tool',
    compaction: 'tool',
    compact: 'tool',
    tooldefs: 'toolDefs',
    'tool-defs': 'toolDefs',
    definitions: 'toolDefs',
    mcp: 'toolDefs',
    search: 'toolDefs',
    skills: 'skills',
    skill: 'skills',
    injection: 'injection',
    injections: 'injection',
    inject: 'injection',
    subagent: 'injection',
    subagents: 'injection',
    rules: 'injection',
    plugins: 'injection',
    summary: 'summary',
    summaries: 'summary',
    user: 'user',
    dialogue: 'user',
    messages: 'user',
    system: 'system',
    wait: 'system',
    ttft: 'system',
    other: 'system',
    background: 'system',
    unknown_drop: 'system',
    drop: 'system',
    error: 'error',
    err: 'error',
    failed: 'error'
  });

  /**
   * 浅色（卡片底 #FCFCFD）与深色（卡片底 #151517）Soft Ink 语义色表。
   * 浅色所有 strong 对 #FCFCFD >= 4.5:1，所有 mid 对 #FCFCFD >= 3.0:1；
   * 深色对齐视觉参考 preview.html .dark .pal-new，所有 strong 对 #151517 >= 4.5:1，mid >= 3.0:1。
   */
  const VIZ_PALETTES = Object.freeze({
    light: Object.freeze({
      theme: 'light',
      surface: Object.freeze({
        canvas: '#F2F2F4',
        card: '#FCFCFD',
        sub: '#F6F6F8',
        border: '#E6E6EA',
        track: '#EAEAEF'
      }),
      semantics: Object.freeze({
        fresh: Object.freeze({ mid: '#5B8DEF', strong: '#3B6FD8', tint: 'rgba(91, 141, 239, 0.12)' }),
        cache: Object.freeze({ mid: '#389A8B', strong: '#23766C', tint: 'rgba(56, 154, 139, 0.12)' }),
        cacheWrite: Object.freeze({ mid: '#C0872A', strong: '#9A6B16', tint: 'rgba(192, 135, 42, 0.12)' }),
        output: Object.freeze({ mid: '#9B82E0', strong: '#7A5AC8', tint: 'rgba(155, 130, 224, 0.12)' }),
        thinking: Object.freeze({ mid: '#D56C9E', strong: '#B0477A', tint: 'rgba(213, 108, 158, 0.12)' }),
        tool: Object.freeze({ mid: '#BF8128', strong: '#946014', tint: 'rgba(191, 129, 40, 0.12)' }),
        toolDefs: Object.freeze({ mid: '#BA8A28', strong: '#8C6D23', tint: 'rgba(186, 138, 40, 0.12)' }),
        skills: Object.freeze({ mid: '#B68B3C', strong: '#876524', tint: 'rgba(182, 139, 60, 0.12)' }),
        injection: Object.freeze({ mid: '#8A9947', strong: '#606E22', tint: 'rgba(138, 153, 71, 0.12)' }),
        summary: Object.freeze({ mid: '#88994B', strong: '#5E6B34', tint: 'rgba(136, 153, 75, 0.12)' }),
        user: Object.freeze({ mid: '#59A167', strong: '#2F7A40', tint: 'rgba(89, 161, 103, 0.12)' }),
        system: Object.freeze({ mid: '#8693A8', strong: '#64748B', tint: 'rgba(134, 147, 168, 0.12)' }),
        error: Object.freeze({ mid: '#E06464', strong: '#C53030', tint: '#FDECEC' })
      }),
      status: Object.freeze({
        ok: '#2F7A40',
        warn: '#946014',
        error: '#C53030',
        errorTint: '#FDECEC'
      }),
      trendDrop: '#B8C2D1',
      tab: Object.freeze({
        bg: '#EEF1F5',
        fg: '#334155',
        border: 'rgba(51, 65, 85, 0.16)'
      })
    }),
    dark: Object.freeze({
      theme: 'dark',
      surface: Object.freeze({
        canvas: '#0C0C0D',
        card: '#151517',
        sub: '#1D1D20',
        border: '#27272A',
        track: '#2D2D31'
      }),
      semantics: Object.freeze({
        fresh: Object.freeze({ mid: '#5F8DE8', strong: '#8DB0F5', tint: 'rgba(95, 141, 232, 0.14)' }),
        cache: Object.freeze({ mid: '#3E9E8F', strong: '#6CC5B6', tint: 'rgba(62, 158, 143, 0.14)' }),
        cacheWrite: Object.freeze({ mid: '#C9973F', strong: '#E6B86A', tint: 'rgba(201, 151, 63, 0.14)' }),
        output: Object.freeze({ mid: '#8C72D8', strong: '#B7A2F0', tint: 'rgba(140, 114, 216, 0.14)' }),
        thinking: Object.freeze({ mid: '#C76293', strong: '#E58AB6', tint: 'rgba(199, 98, 147, 0.14)' }),
        tool: Object.freeze({ mid: '#B9832F', strong: '#E2B266', tint: 'rgba(185, 131, 47, 0.14)' }),
        toolDefs: Object.freeze({ mid: '#A8864A', strong: '#D9BA7E', tint: 'rgba(168, 134, 74, 0.14)' }),
        skills: Object.freeze({ mid: '#96773F', strong: '#CFAF74', tint: 'rgba(150, 119, 63, 0.14)' }),
        injection: Object.freeze({ mid: '#7E8F3C', strong: '#B3C46A', tint: 'rgba(126, 143, 60, 0.14)' }),
        summary: Object.freeze({ mid: '#6E7A45', strong: '#B5C288', tint: 'rgba(110, 122, 69, 0.14)' }),
        user: Object.freeze({ mid: '#4F9A60', strong: '#86C994', tint: 'rgba(79, 154, 96, 0.14)' }),
        system: Object.freeze({ mid: '#6F7C91', strong: '#A3AFC2', tint: 'rgba(111, 124, 145, 0.14)' }),
        error: Object.freeze({ mid: '#E06464', strong: '#F08A8A', tint: 'rgba(208, 85, 85, 0.16)' })
      }),
      status: Object.freeze({
        ok: '#86C994',
        warn: '#E2B266',
        error: '#F08A8A',
        errorTint: 'rgba(208, 85, 85, 0.16)'
      }),
      trendDrop: '#4A5466',
      tab: Object.freeze({
        bg: 'rgba(255, 255, 255, 0.07)',
        fg: '#E4E4E7',
        border: 'rgba(255, 255, 255, 0.14)'
      })
    })
  });

  function resolveIsLight(themeOrIsLight) {
    if (typeof themeOrIsLight === 'boolean') return themeOrIsLight;
    if (typeof themeOrIsLight === 'string') {
      const s = themeOrIsLight.trim().toLowerCase();
      if (s === 'light') return true;
      if (s === 'dark') return false;
    }
    try {
      if (typeof resolveTheme === 'function') return resolveTheme() === 'light';
    } catch { }
    try {
      if (typeof document !== 'undefined') {
        const doc = document.documentElement;
        const t = String(doc?.getAttribute?.('data-theme') || '').toLowerCase();
        if (t === 'light') return true;
        if (t === 'dark') return false;
      }
    } catch { }
    return false;
  }

  const PALETTE_LRU_MAX = 128;
  const _PALETTE_LRU_MISS = Symbol('palette_lru_miss');
  function createPaletteLru(maxSize = PALETTE_LRU_MAX) {
    const limit = Math.max(16, Number(maxSize) || PALETTE_LRU_MAX);
    const store = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;
    return {
      get(key) {
        if (!store.has(key)) {
          misses += 1;
          return _PALETTE_LRU_MISS;
        }
        hits += 1;
        const val = store.get(key);
        store.delete(key);
        store.set(key, val);
        return val;
      },
      set(key, val) {
        if (store.has(key)) {
          store.delete(key);
        } else if (store.size >= limit) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) {
            store.delete(oldestKey);
            evictions += 1;
          }
        }
        store.set(key, val);
        return val;
      },
      clear() {
        store.clear();
        hits = 0;
        misses = 0;
        evictions = 0;
      },
      stats() {
        return Object.freeze({
          size: store.size,
          maxEntries: limit,
          hits,
          misses,
          evictions
        });
      }
    };
  }

  const _lruSemantic = createPaletteLru(PALETTE_LRU_MAX);
  const _lruVizToken = createPaletteLru(PALETTE_LRU_MAX);
  const _lruVizCssVarName = createPaletteLru(PALETTE_LRU_MAX);
  const _lruVizCssVar = createPaletteLru(PALETTE_LRU_MAX);
  const _lruCatColor = createPaletteLru(PALETTE_LRU_MAX);
  const _lruEventColor = createPaletteLru(PALETTE_LRU_MAX);
  const _lruDerivedColor = createPaletteLru(PALETTE_LRU_MAX);
  const _lruHexRgb = createPaletteLru(PALETTE_LRU_MAX);
  const _lruColorRgb = createPaletteLru(PALETTE_LRU_MAX);
  const _lruLuminance = createPaletteLru(PALETTE_LRU_MAX);
  const _lruContrast = createPaletteLru(PALETTE_LRU_MAX);
  const _allPaletteLrus = Object.freeze({
    semantic: _lruSemantic,
    token: _lruVizToken,
    cssVarName: _lruVizCssVarName,
    cssVar: _lruVizCssVar,
    categoryColor: _lruCatColor,
    eventColor: _lruEventColor,
    derivedColor: _lruDerivedColor,
    hexRgb: _lruHexRgb,
    colorRgb: _lruColorRgb,
    luminance: _lruLuminance,
    contrast: _lruContrast
  });
  const _vizCssVarsMapCache = { light: null, dark: null };
  const _vizCssVarsBlockCache = { light: null, dark: null };

  function normalizeVizSemanticRaw(semantic) {
    const raw = String(semantic || '').trim();
    if (!raw) return 'system';
    if (VIZ_PALETTES.light.semantics[raw]) return raw;
    const lower = raw.toLowerCase();
    return VIZ_SEMANTIC_ALIASES[lower] || 'system';
  }

  function normalizeVizSemantic(semantic) {
    const key = typeof semantic === 'string' ? semantic : String(semantic || '');
    const useCache = key.length <= 64;
    if (useCache) {
      const hit = _lruSemantic.get(key);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const res = normalizeVizSemanticRaw(key);
    return useCache ? _lruSemantic.set(key, res) : res;
  }

  function getVizPalette(themeOrIsLight) {
    return resolveIsLight(themeOrIsLight) ? VIZ_PALETTES.light : VIZ_PALETTES.dark;
  }

  function computeVizTokenRaw(semantic, tier, isLight) {
    const pal = isLight ? VIZ_PALETTES.light : VIZ_PALETTES.dark;
    if (semantic === 'status' || semantic === 'ok' || semantic === 'warn' || semantic === 'errorTint') {
      if (semantic === 'ok') return pal.status.ok;
      if (semantic === 'warn') return pal.status.warn;
      if (semantic === 'errorTint') return pal.status.errorTint;
      return pal.status[tier] || pal.status.ok;
    }
    if (semantic === 'trendDrop' || semantic === 'trend-drop') return pal.trendDrop;
    const key = normalizeVizSemanticRaw(semantic);
    const entry = pal.semantics[key] || pal.semantics.system;
    if (tier === 'strong') return entry.strong;
    if (tier === 'tint') return entry.tint;
    return entry.mid;
  }

  function getVizToken(semantic, tier = 'mid', themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const sKey = typeof semantic === 'string' ? semantic : String(semantic || '');
    const tKey = typeof tier === 'string' ? tier : String(tier || 'mid');
    const useCache = sKey.length <= 64 && tKey.length <= 32;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|${sKey}|${tKey}` : '';
    if (useCache) {
      const hit = _lruVizToken.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const res = computeVizTokenRaw(semantic, tier, isLight);
    return useCache ? _lruVizToken.set(cacheKey, res) : res;
  }

  function getVizCssVarName(semantic, tier = 'mid') {
    const sKey = String(semantic);
    const tKey = String(tier);
    const useCache = sKey.length <= 64 && tKey.length <= 32;
    const cacheKey = useCache ? `${sKey}|${tKey}` : '';
    if (useCache) {
      const hit = _lruVizCssVarName.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    let res;
    if (semantic === 'trendDrop' || semantic === 'trend-drop') res = '--ag-viz-trend-drop';
    else if (semantic === 'ok') res = '--ag-viz-status-ok';
    else if (semantic === 'warn') res = '--ag-viz-status-warn';
    else if (semantic === 'errorTint' || semantic === 'error-tint') res = '--ag-viz-status-error-tint';
    else if (semantic === 'status') {
      if (tier === 'warn') res = '--ag-viz-status-warn';
      else if (tier === 'error') res = '--ag-viz-status-error';
      else if (tier === 'errorTint' || tier === 'error-tint') res = '--ag-viz-status-error-tint';
      else res = '--ag-viz-status-ok';
    } else {
      const key = normalizeVizSemanticRaw(semantic);
      const slug = VIZ_CSS_SLUG[key] || 'system';
      const t = (tier === 'strong' || tier === 'tint') ? tier : 'mid';
      res = `--ag-viz-${slug}-${t}`;
    }
    return useCache ? _lruVizCssVarName.set(cacheKey, res) : res;
  }

  function getVizCssVar(semantic, tier = 'mid') {
    const sKey = String(semantic);
    const tKey = String(tier);
    const useCache = sKey.length <= 64 && tKey.length <= 32;
    const cacheKey = useCache ? `${sKey}|${tKey}` : '';
    if (useCache) {
      const hit = _lruVizCssVar.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const varName = getVizCssVarName(semantic, tier);
    const fallback = computeVizTokenRaw(semantic, tier, false);
    const res = `var(${varName}, ${fallback})`;
    return useCache ? _lruVizCssVar.set(cacheKey, res) : res;
  }

  function getFrozenVizCssVarsMap(isLight) {
    const bucket = isLight ? 'light' : 'dark';
    if (_vizCssVarsMapCache[bucket]) return _vizCssVarsMapCache[bucket];
    const pal = isLight ? VIZ_PALETTES.light : VIZ_PALETTES.dark;
    const out = {};
    for (const key of VIZ_SEMANTIC_KEYS) {
      const slug = VIZ_CSS_SLUG[key];
      const tok = pal.semantics[key];
      out[`--ag-viz-${slug}-mid`] = tok.mid;
      out[`--ag-viz-${slug}-strong`] = tok.strong;
      out[`--ag-viz-${slug}-tint`] = tok.tint;
    }
    out['--ag-viz-status-ok'] = pal.status.ok;
    out['--ag-viz-status-warn'] = pal.status.warn;
    out['--ag-viz-status-error'] = pal.status.error;
    out['--ag-viz-status-error-tint'] = pal.status.errorTint;
    out['--ag-viz-trend-drop'] = pal.trendDrop;
    _vizCssVarsMapCache[bucket] = Object.freeze(out);
    return _vizCssVarsMapCache[bucket];
  }

  function buildVizCssVarsMap(themeOrIsLight) {
    return { ...getFrozenVizCssVarsMap(resolveIsLight(themeOrIsLight)) };
  }

  function buildVizCssVarsBlock(themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const bucket = isLight ? 'light' : 'dark';
    if (_vizCssVarsBlockCache[bucket] !== null) return _vizCssVarsBlockCache[bucket];
    const vars = getFrozenVizCssVarsMap(isLight);
    _vizCssVarsBlockCache[bucket] = Object.entries(vars).map(([k, v]) => `${k}: ${v};`).join('\n');
    return _vizCssVarsBlockCache[bucket];
  }

  /**
   * 上下文构成类别 -> Soft Ink 语义映射（兼顾 full-session-panel 8 类、main.js 9 类与 ctx-breakdown 9 类）。
   */
  const CONTEXT_CATEGORY_TO_SEMANTIC = Object.freeze({
    system: 'system',
    tools: 'toolDefs',
    definitions: 'toolDefs',
    toolDefs: 'toolDefs',
    mcp: 'toolDefs',
    skills: 'skills',
    rules: 'injection',
    plugins: 'injection',
    subagents: 'injection',
    injections: 'injection',
    injection: 'injection',
    summaries: 'summary',
    summary: 'summary',
    user: 'user',
    dialogue: 'user',
    messages: 'user',
    assistant: 'output',
    thinking: 'thinking',
    toolResults: 'tool',
    files: 'cache',
    other: 'system'
  });

  function resolveContextCategorySemantic(catKey) {
    const k = String(catKey || '').trim();
    return CONTEXT_CATEGORY_TO_SEMANTIC[k] || normalizeVizSemanticRaw(k);
  }

  function resolveContextCategoryColor(catKey, themeOrIsLight, tier = 'mid') {
    const isLight = resolveIsLight(themeOrIsLight);
    const cKey = String(catKey);
    const tKey = String(tier);
    const useCache = cKey.length <= 64 && tKey.length <= 32;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|${cKey}|${tKey}` : '';
    if (useCache) {
      const hit = _lruCatColor.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const val = computeVizTokenRaw(resolveContextCategorySemantic(catKey), tier, isLight);
    return useCache ? _lruCatColor.set(cacheKey, val) : val;
  }

  /**
   * 上下文事件类型 -> Soft Ink 语义映射（B 条规范）。
   */
  const EVENT_TYPE_TO_SEMANTIC = Object.freeze({
    compaction: 'tool',
    compact: 'tool',
    prune: 'cache',
    trim: 'cache',
    inject: 'injection',
    injection: 'injection',
    model: 'output',
    switch: 'output',
    mode: 'fresh',
    unknown_drop: 'system',
    drop: 'system',
    other: 'system',
    cache_break: 'tool',
    error: 'error',
    retry: 'error'
  });

  function resolveEventVizColor(eventType, themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const eKey = String(eventType);
    const useCache = eKey.length <= 64;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|${eKey}` : '';
    if (useCache) {
      const hit = _lruEventColor.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const tp = eKey.trim().toLowerCase();
    let val;
    if (tp === 'error' || tp === 'retry') val = computeVizTokenRaw('error', 'strong', isLight);
    else if (tp === 'cache_break') val = computeVizTokenRaw('warn', 'strong', isLight);
    else {
      const sem = EVENT_TYPE_TO_SEMANTIC[tp] || 'system';
      // 视觉真源 preview.html：浅色事件点用 mid，深色事件点用 strong 以在深底高可读
      val = computeVizTokenRaw(sem, isLight ? 'mid' : 'strong', isLight);
    }
    return useCache ? _lruEventColor.set(cacheKey, val) : val;
  }

  function parseHexRgbRaw(raw) {
    const clean = raw.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(clean)) return null;
    const full = clean.length === 3 ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2] : clean;
    const n = parseInt(full, 16);
    return Object.freeze({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
  }

  function parseHexRgb(hex) {
    const raw = typeof hex === 'string' ? hex : String(hex || '');
    const useCache = raw.length <= 32;
    if (useCache) {
      const hit = _lruHexRgb.get(raw);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const frozen = parseHexRgbRaw(raw);
    return useCache ? _lruHexRgb.set(raw, frozen) : frozen;
  }

  function parseColorRgb(color) {
    const raw = typeof color === 'string' ? color : String(color || '');
    const useCache = raw.length <= 64;
    if (useCache) {
      const hit = _lruColorRgb.get(raw);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const hexParsed = parseHexRgbRaw(raw);
    if (hexParsed) {
      return useCache ? _lruColorRgb.set(raw, hexParsed) : hexParsed;
    }
    const m = raw.trim().match(/^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*[\d.%]+)?\s*\)$/i);
    if (!m) {
      return useCache ? _lruColorRgb.set(raw, null) : null;
    }
    const clampByte = (v) => Math.max(0, Math.min(255, parseInt(v, 10) || 0));
    const frozen = Object.freeze({
      r: clampByte(m[1]),
      g: clampByte(m[2]),
      b: clampByte(m[3])
    });
    return useCache ? _lruColorRgb.set(raw, frozen) : frozen;
  }

  function normalizeVizAlpha(alpha, fallback = 0.16) {
    const num = Number(alpha);
    if (!Number.isFinite(num)) return fallback;
    if (num <= 0) return 0;
    if (num >= 1) return 1;
    return Math.round(num * 10000) / 10000;
  }

  function resolveBaseColorAndRgb(semanticOrColor, tier, isLight) {
    const raw = String(semanticOrColor || '').trim();
    const isDirectColor = raw.startsWith('#') || /^rgba?\(/i.test(raw);
    const baseColor = isDirectColor ? raw : computeVizTokenRaw(raw, tier, isLight);
    let rgb = parseColorRgb(baseColor);
    if (!rgb) {
      const fallbackHex = (isLight ? VIZ_PALETTES.light : VIZ_PALETTES.dark).semantics.system.mid;
      rgb = parseHexRgbRaw(fallbackHex) || Object.freeze({ r: 128, g: 128, b: 128 });
      return { baseColor: fallbackHex, rgb };
    }
    return { baseColor, rgb };
  }

  /**
   * 按「主题 + 调色板键/色值 + 档位 + 透明度参数」记忆化派生 rgba 色值（有界 LRU 容量 128）。
   */
  function getVizAlphaColor(semanticOrColor, alpha = 0.16, tier = 'mid', themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const normAlpha = normalizeVizAlpha(alpha, 0.16);
    const sKey = String(semanticOrColor ?? '');
    const tKey = String(tier ?? 'mid');
    const useCache = sKey.length <= 64 && tKey.length <= 32;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|alpha|${sKey}|${tKey}|${normAlpha}` : '';
    if (useCache) {
      const hit = _lruDerivedColor.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const { rgb } = resolveBaseColorAndRgb(semanticOrColor, tKey, isLight);
    const rgba = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${normAlpha})`;
    return useCache ? _lruDerivedColor.set(cacheKey, rgba) : rgba;
  }

  /**
   * 按「主题 + 调色板键 + 渐变断点签名」记忆化生成 Canvas/SVG 渐变色标（返回深冻结对象防篡改）。
   */
  function getVizGradientStops(semanticOrColor, options = {}, themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const sKey = String(semanticOrColor ?? '');
    const isNumOpt = typeof options === 'number';
    const optObj = (!isNumOpt && options && typeof options === 'object') ? options : null;
    const tier = optObj && optObj.tier ? String(optObj.tier) : 'mid';

    let stopSpecs;
    let stopsSig;
    if (optObj && Array.isArray(optObj.stops) && optObj.stops.length > 0 && optObj.stops.length <= 8) {
      stopSpecs = optObj.stops.map((st) => ({
        offset: normalizeVizAlpha(st?.offset ?? 0, 0),
        alpha: normalizeVizAlpha(st?.alpha ?? 0, 0)
      }));
      stopsSig = `c:${stopSpecs.map((st) => `${st.offset}@${st.alpha}`).join(',')}`;
    } else {
      const topAlpha = isNumOpt
        ? normalizeVizAlpha(options, 0.28)
        : normalizeVizAlpha(optObj?.topAlpha ?? 0.28, 0.28);
      const bottomAlpha = isNumOpt
        ? 0
        : normalizeVizAlpha(optObj?.bottomAlpha ?? 0, 0);
      const hasMid = Boolean(optObj && optObj.midAlpha !== undefined && optObj.midAlpha !== null);
      if (hasMid) {
        const midOffset = normalizeVizAlpha(optObj.midOffset ?? 0.5, 0.5);
        const midAlpha = normalizeVizAlpha(optObj.midAlpha, 0.12);
        stopSpecs = [
          { offset: 0, alpha: topAlpha },
          { offset: midOffset, alpha: midAlpha },
          { offset: 1, alpha: bottomAlpha }
        ];
        stopsSig = `s:${topAlpha}:${midOffset}@${midAlpha}:${bottomAlpha}`;
      } else {
        stopSpecs = [
          { offset: 0, alpha: topAlpha },
          { offset: 1, alpha: bottomAlpha }
        ];
        stopsSig = `s:${topAlpha}:-:${bottomAlpha}`;
      }
    }

    const useCache = sKey.length <= 64 && tier.length <= 32 && stopsSig.length <= 128;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|grad|${sKey}|${tier}|${stopsSig}` : '';
    if (useCache) {
      const hit = _lruDerivedColor.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }

    const { baseColor, rgb } = resolveBaseColorAndRgb(semanticOrColor, tier, isLight);
    const frozenStops = Object.freeze(
      stopSpecs.map((st) => Object.freeze({
        offset: st.offset,
        alpha: st.alpha,
        color: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${st.alpha})`
      }))
    );
    const result = Object.freeze({
      theme: isLight ? 'light' : 'dark',
      stroke: baseColor,
      topColor: frozenStops[0].color,
      bottomColor: frozenStops[frozenStops.length - 1].color,
      stops: frozenStops
    });
    return useCache ? _lruDerivedColor.set(cacheKey, result) : result;
  }

  /**
   * 按「主题 + 语义键 + 参数签名」记忆化生成图表序列完整派生色包（深冻结防外部污染）。
   */
  function getVizDerivedTokens(semantic, options = {}, themeOrIsLight) {
    const isLight = resolveIsLight(themeOrIsLight);
    const sKey = String(semantic ?? '');
    const optObj = (options && typeof options === 'object') ? options : {};
    const tier = optObj.tier ? String(optObj.tier) : 'mid';
    const fillAlpha = normalizeVizAlpha(optObj.fillAlpha ?? 0.14, 0.14);
    const strokeAlpha = normalizeVizAlpha(optObj.strokeAlpha ?? 0.85, 0.85);
    const topAlpha = normalizeVizAlpha(optObj.topAlpha ?? 0.28, 0.28);
    const bottomAlpha = normalizeVizAlpha(optObj.bottomAlpha ?? 0, 0);
    const paramSig = `${tier}|${fillAlpha}:${strokeAlpha}:${topAlpha}:${bottomAlpha}`;
    const useCache = sKey.length <= 64 && paramSig.length <= 96;
    const cacheKey = useCache ? `${isLight ? 'light' : 'dark'}|derived|${sKey}|${paramSig}` : '';
    if (useCache) {
      const hit = _lruDerivedColor.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }

    const pal = isLight ? VIZ_PALETTES.light : VIZ_PALETTES.dark;
    const normKey = normalizeVizSemanticRaw(sKey);
    const semEntry = pal.semantics[normKey] || pal.semantics.system;
    const base = computeVizTokenRaw(sKey, tier, isLight);
    const rgb = parseColorRgb(base) || parseHexRgbRaw(semEntry.mid) || Object.freeze({ r: 128, g: 128, b: 128 });
    const stops = Object.freeze([
      Object.freeze({ offset: 0, alpha: topAlpha, color: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${topAlpha})` }),
      Object.freeze({ offset: 1, alpha: bottomAlpha, color: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${bottomAlpha})` })
    ]);
    const bundle = Object.freeze({
      theme: isLight ? 'light' : 'dark',
      semantic: normKey,
      mid: semEntry.mid,
      strong: semEntry.strong,
      tint: semEntry.tint,
      base,
      fill: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${fillAlpha})`,
      stroke: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${strokeAlpha})`,
      gradient: Object.freeze({
        topColor: stops[0].color,
        bottomColor: stops[1].color,
        stops
      })
    });
    return useCache ? _lruDerivedColor.set(cacheKey, bundle) : bundle;
  }

  function getRelativeLuminanceRaw(raw) {
    const rgb = parseHexRgb(raw);
    if (!rgb) return null;
    const toLin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
  }

  function getRelativeLuminance(hex) {
    const raw = typeof hex === 'string' ? hex : String(hex || '');
    const useCache = raw.length <= 32;
    if (useCache) {
      const hit = _lruLuminance.get(raw);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const lum = getRelativeLuminanceRaw(raw);
    return useCache ? _lruLuminance.set(raw, lum) : lum;
  }

  function getContrastRatio(fgHex, bgHex) {
    const a = typeof fgHex === 'string' ? fgHex : String(fgHex || '');
    const b = typeof bgHex === 'string' ? bgHex : String(bgHex || '');
    const useCache = a.length <= 32 && b.length <= 32;
    const cacheKey = useCache ? (a <= b ? `${a}\0${b}` : `${b}\0${a}`) : '';
    if (useCache) {
      const hit = _lruContrast.get(cacheKey);
      if (hit !== _PALETTE_LRU_MISS) return hit;
    }
    const l1 = getRelativeLuminance(a);
    const l2 = getRelativeLuminance(b);
    if (l1 == null || l2 == null) return useCache ? _lruContrast.set(cacheKey, null) : null;
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    const ratio = (lighter + 0.05) / (darker + 0.05);
    return useCache ? _lruContrast.set(cacheKey, ratio) : ratio;
  }

  function getPaletteCacheStats() {
    const caches = {};
    let totalSize = 0;
    let hits = 0;
    let misses = 0;
    let evictions = 0;
    for (const [name, lru] of Object.entries(_allPaletteLrus)) {
      const st = lru.stats();
      caches[name] = st;
      totalSize += st.size;
      hits += st.hits;
      misses += st.misses;
      evictions += st.evictions;
    }
    return Object.freeze({
      maxEntries: PALETTE_LRU_MAX,
      totalSize,
      hits,
      misses,
      evictions,
      caches: Object.freeze(caches)
    });
  }

  function clearPaletteCacheForTest() {
    for (const lru of Object.values(_allPaletteLrus)) {
      lru.clear();
    }
    _vizCssVarsMapCache.light = null;
    _vizCssVarsMapCache.dark = null;
    _vizCssVarsBlockCache.light = null;
    _vizCssVarsBlockCache.dark = null;
  }

  const api = Object.freeze({
    PALETTE_LRU_MAX,
    VIZ_SEMANTIC_KEYS,
    VIZ_CSS_SLUG,
    VIZ_SEMANTIC_ALIASES,
    VIZ_PALETTES,
    CONTEXT_CATEGORY_TO_SEMANTIC,
    EVENT_TYPE_TO_SEMANTIC,
    normalizeVizSemantic,
    getVizPalette,
    getVizToken,
    getVizCssVarName,
    getVizCssVar,
    getVizAlphaColor,
    getVizGradientStops,
    getVizDerivedTokens,
    parseColorRgb,
    buildVizCssVarsMap,
    buildVizCssVarsBlock,
    resolveContextCategorySemantic,
    resolveContextCategoryColor,
    resolveEventVizColor,
    getRelativeLuminance,
    getContrastRatio,
    getPaletteCacheStats,
    clearPaletteCacheForTest
  });

  try {
    if (rootScope && typeof rootScope === 'object') {
      rootScope.__AGChartPalette = api;
    }
  } catch { }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  return api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

const getVizPalette = __AG_CHART_PALETTE__.getVizPalette;
const getVizToken = __AG_CHART_PALETTE__.getVizToken;
const getVizCssVar = __AG_CHART_PALETTE__.getVizCssVar;
const getVizAlphaColor = __AG_CHART_PALETTE__.getVizAlphaColor;
const getVizGradientStops = __AG_CHART_PALETTE__.getVizGradientStops;
const resolveContextCategoryColor = __AG_CHART_PALETTE__.resolveContextCategoryColor;
const resolveEventVizColor = __AG_CHART_PALETTE__.resolveEventVizColor;
