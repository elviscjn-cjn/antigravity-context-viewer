// =========================================================================
// 模块 3D: 官方上下文分段归一化（gen_metadata -> context_window_metadata.breakdown）
// 真实分组与子项 -> 展示模型 / 旧 7 分类映射。纯函数, 可单测。
// =========================================================================
(function (rootScope) {
  const GROUP_META = [
    { key: 'system', match: 'system prompt', color: 'var(--ag-viz-system-mid, #8693A8)', label: { 'zh-CN': '系统提示', 'zh-TW': '系統提示', en: 'System prompt' } },
    { key: 'mcp', match: 'mcp tools', color: 'var(--ag-viz-tool-defs-mid, #BA8A28)', label: { 'zh-CN': 'MCP 工具', 'zh-TW': 'MCP 工具', en: 'MCP tools' } },
    { key: 'subagents', match: 'subagents', color: 'var(--ag-viz-injection-mid, #8A9947)', label: { 'zh-CN': '子代理', 'zh-TW': '子代理', en: 'Subagents' } },
    { key: 'skills', match: 'skills', color: 'var(--ag-viz-skills-mid, #B68B3C)', label: { 'zh-CN': '技能', 'zh-TW': '技能', en: 'Skills' } },
    { key: 'plugins', match: 'plugins', color: 'var(--ag-viz-injection-mid, #8A9947)', label: { 'zh-CN': '插件', 'zh-TW': '外掛', en: 'Plugins' } },
    { key: 'rules', match: 'rules', color: 'var(--ag-viz-injection-mid, #8A9947)', label: { 'zh-CN': '规则', 'zh-TW': '規則', en: 'Rules' } },
    { key: 'tools', match: 'tools', color: 'var(--ag-viz-tool-defs-mid, #BA8A28)', label: { 'zh-CN': '工具定义', 'zh-TW': '工具定義', en: 'Tools' } },
    { key: 'messages', match: 'chat messages', color: 'var(--ag-viz-user-mid, #59A167)', label: { 'zh-CN': '对话消息', 'zh-TW': '對話訊息', en: 'Chat messages' } },
    { key: 'other', match: '', color: 'var(--ag-viz-system-mid, #8693A8)', label: { 'zh-CN': '其它', 'zh-TW': '其它', en: 'Other' } }
  ];

  const CATEGORY_KEY_BY_GROUP = {
    system: 'system',
    tools: 'tools',
    mcp: 'tools',
    skills: 'skills',
    rules: 'injection',
    plugins: 'injection',
    subagents: 'injection',
    messages: 'messages',
    other: 'injection'
  };

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || '').toLowerCase();
    if (raw === 'en' || raw.startsWith('en-')) return 'en';
    if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
    return 'zh-CN';
  }

  function localizeCategoryLabel(cat, lang) {
    if (!cat || !cat.label) return '';
    const norm = resolveLang(lang);
    const i18nKey = cat.key ? `ctxBreakdown.${cat.key}` : '';
    if (i18nKey && typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {
      const hit = globalThis.__AG_T_FOR_LANG__(norm, i18nKey);
      if (hit && hit !== i18nKey) return hit;
    }
    if (norm === 'zh-CN' || norm === 'zh-TW' || norm === 'en') return cat.label[norm] || cat.label.en || cat.label['zh-CN'] || '';
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function') {
      return globalThis.__AG_TR__(norm, cat.label['zh-CN'], cat.label['zh-TW'], cat.label.en);
    }
    return cat.label.en || cat.label['zh-CN'] || '';
  }

  function toTokens(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  function groupMetaOf(label) {
    const key = String(label || '').trim().toLowerCase();
    for (const meta of GROUP_META) {
      if (meta.match && meta.match === key) return meta;
    }
    return GROUP_META[GROUP_META.length - 1];
  }

  function childCategoryKey(label) {
    const raw = String(label || '');
    const idx = raw.lastIndexOf(': ');
    const type = String(idx >= 0 ? raw.slice(idx + 2) : raw).trim().toUpperCase();
    if (type.includes('USER_INPUT')) return 'user';
    if (type.includes('CHECKPOINT')) return 'injection';
    if (type.includes('ERROR') || type.includes('TOOL')) return 'toolResults';
    return 'assistant';
  }

  function normalizeChildren(children, parentTokens) {
    const list = Array.isArray(children) ? children : [];
    const out = [];
    for (const child of list) {
      const tokens = toTokens(child?.tokens);
      const label = String(child?.label || '').trim();
      if (!label && !tokens) continue;
      out.push({
        label,
        tokens,
        pct: parentTokens > 0 ? Math.round((tokens / parentTokens) * 1000) / 10 : 0
      });
    }
    out.sort((a, b) => b.tokens - a.tokens || a.label.localeCompare(b.label));
    return out;
  }

  /**
   * @param {{usedTokens?:number,maxTokens?:number,groups?:Array}} dbContext
   * @param {string} lang
   */
  function normalizeDbContext(dbContext, lang) {
    const rawGroups = Array.isArray(dbContext?.groups) ? dbContext.groups : [];
    if (!rawGroups.length) return null;
    const langKey = resolveLang(lang);
    const sumTokens = rawGroups.reduce((sum, g) => sum + toTokens(g?.tokens), 0);
    const used = toTokens(dbContext?.usedTokens) || sumTokens;
    const max = toTokens(dbContext?.maxTokens) || null;
    const groups = rawGroups.map((group) => {
      const meta = groupMetaOf(group?.label);
      const tokens = toTokens(group?.tokens);
      const localizedLabel = localizeCategoryLabel(meta, langKey);
      return {
        key: meta.key,
        color: meta.color,
        label: String(group?.label || '').trim() || localizedLabel,
        displayLabel: localizedLabel,
        tokens,
        pct: used > 0 ? Math.round((tokens / used) * 1000) / 10 : 0,
        children: normalizeChildren(group?.children, tokens)
      };
    });
    groups.sort((a, b) => b.tokens - a.tokens);
    return {
      used,
      max,
      pct: max ? Math.round((used / max) * 1000) / 10 : null,
      total: sumTokens,
      groups
    };
  }

  /**
   * 旧 7 分类映射（system/tools/user/injection/skills/assistant/toolResults），供既有构成条复用。
   * Chat Messages 按子项类型拆分到 user/assistant/toolResults/injection。
   */
  function mapDbContextToCategories(dbContext) {
    const view = normalizeDbContext(dbContext, 'zh-CN');
    if (!view) return null;
    const bucket = new Map();
    const push = (key, tokens, count) => {
      const prev = bucket.get(key) || { key, tokens: 0, count: 0 };
      prev.tokens += Math.max(0, Number(tokens) || 0);
      prev.count += Math.max(0, Number(count) || 0);
      bucket.set(key, prev);
    };
    for (const raw of Array.isArray(dbContext.groups) ? dbContext.groups : []) {
      const meta = groupMetaOf(raw?.label);
      const tokens = toTokens(raw?.tokens);
      const children = Array.isArray(raw?.children) ? raw.children : [];
      if (meta.key === 'messages' && children.length) {
        let childrenSum = 0;
        for (const child of children) {
          const childTokens = toTokens(child?.tokens);
          childrenSum += childTokens;
          push(childCategoryKey(child?.label), childTokens, 1);
        }
        const residual = tokens - childrenSum;
        if (residual > 0) push('assistant', residual, 1);
        continue;
      }
      push(CATEGORY_KEY_BY_GROUP[meta.key] || 'injection', tokens, children.length || 1);
    }
    const items = Array.from(bucket.values()).map((it) => ({
      key: it.key,
      tokens: it.tokens,
      median: it.tokens,
      count: it.count,
      estimated: false
    }));
    const totalTokens = items.reduce((sum, it) => sum + it.tokens, 0);
    return {
      items,
      totalTokens,
      estimatedSum: totalTokens,
      actualTotal: view.used || null,
      groups: view.groups,
      source: 'host_db'
    };
  }

  /**
   * 矩形树图布局（squarified）。给定宽高与 [{key,tokens}], 返回 [{key,x,y,w,h}],
   * 坐标为逻辑像素, 调用方按百分比换算即可。总量为 0 或空输入返回 []。
   */
  function layoutTreemap(items, options) {
    const width = Math.max(1, Number(options?.width) || 320);
    const height = Math.max(1, Number(options?.height) || 160);
    const list = (Array.isArray(items) ? items : [])
      .map((it) => ({ key: String(it?.key ?? ''), value: Math.max(0, Number(it?.tokens ?? it?.value ?? 0)) }))
      .filter((it) => it.key && it.value > 0);
    if (!list.length) return [];
    list.sort((a, b) => b.value - a.value);
    const totalValue = list.reduce((sum, it) => sum + it.value, 0);
    if (!(totalValue > 0)) return [];
    const scale = (width * height) / totalValue;
    const scaled = list.map((it) => ({ key: it.key, area: it.value * scale }));

    const worstRatio = (row, side) => {
      if (!row.length || !(side > 0)) return Infinity;
      const sum = row.reduce((acc, it) => acc + it.area, 0);
      if (!(sum > 0)) return Infinity;
      let max = row[0].area;
      let min = row[0].area;
      for (const it of row) {
        if (it.area > max) max = it.area;
        if (it.area < min) min = it.area;
      }
      if (min <= 0) return Infinity;
      const s2 = sum * sum;
      const side2 = side * side;
      return Math.max((side2 * max) / s2, s2 / (side2 * min));
    };

    const rects = [];
    let x = 0;
    let y = 0;
    let w = width;
    let h = height;
    let i = 0;
    while (i < scaled.length && w > 0 && h > 0) {
      const side = Math.min(w, h);
      const row = [scaled[i]];
      let j = i + 1;
      let rowRatio = worstRatio(row, side);
      while (j < scaled.length) {
        const candidate = row.concat(scaled[j]);
        const ratio = worstRatio(candidate, side);
        if (ratio > rowRatio) break;
        row.push(scaled[j]);
        rowRatio = ratio;
        j += 1;
      }
      const rowArea = row.reduce((acc, it) => acc + it.area, 0);
      if (w >= h) {
        const stripW = h > 0 ? Math.min(w, rowArea / h) : 0;
        let offset = 0;
        for (const it of row) {
          const ih = stripW > 0 ? Math.min(h - offset, it.area / stripW) : 0;
          rects.push({ key: it.key, x, y: y + offset, w: stripW, h: Math.max(0, ih) });
          offset += ih;
        }
        x += stripW;
        w -= stripW;
      } else {
        const stripH = w > 0 ? Math.min(h, rowArea / w) : 0;
        let offset = 0;
        for (const it of row) {
          const iw = stripH > 0 ? Math.min(w - offset, it.area / stripH) : 0;
          rects.push({ key: it.key, x: x + offset, y, w: Math.max(0, iw), h: stripH });
          offset += iw;
        }
        y += stripH;
        h -= stripH;
      }
      i = j;
    }
    return rects;
  }

  const exported = {
    GROUP_META,
    resolveLang,
    normalizeDbContext,
    mapDbContextToCategories,
    childCategoryKey,
    layoutTreemap
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGContextBreakdown = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
