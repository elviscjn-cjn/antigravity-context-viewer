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

  function resolveActiveLang(lang) {
    if (lang !== undefined && lang !== null && String(lang).trim()) {
      return resolveLang(lang);
    }
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    const active = (g && typeof g.__AG_PANEL_LANG__ === 'string' && g.__AG_PANEL_LANG__.trim())
      ? g.__AG_PANEL_LANG__
      : (typeof document !== 'undefined' && document?.documentElement?.getAttribute?.('lang')) || 'zh-CN';
    return resolveLang(active);
  }

  function localizeCategoryLabel(cat, lang) {
    if (!cat || !cat.label) return '';
    const norm = resolveLang(lang);
    const lookupKey = cat.baseKey || cat.key;
    const i18nKey = lookupKey ? `ctxBreakdown.${lookupKey}` : '';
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
    const raw = String(label || '').trim();
    const key = raw.toLowerCase();
    for (const meta of GROUP_META) {
      if (meta.match && meta.match === key) return meta;
    }
    const fallback = GROUP_META[GROUP_META.length - 1];
    if (!key || key === 'other') return fallback;
    return {
      key: `other:${key}`,
      baseKey: 'other',
      match: '',
      color: fallback.color,
      label: fallback.label
    };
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

  const BREAKDOWN_MEMO_CAPACITY = 16;
  const dbContextViewMemo = new Map();
  const dbContextCatMemo = new Map();
  const breakdownPatchState = typeof WeakMap === 'function' ? new WeakMap() : null;
  let breakdownMemoHits = 0;
  let breakdownMemoMisses = 0;

  const BREAKDOWN_MOTION_CSS = [
    '.ctx-breakdown-seg {',
    '  transition: width 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease, transform 150ms cubic-bezier(0.22, 1, 0.36, 1);',
    '  will-change: transform, opacity;',
    '}',
    '.ctx-breakdown-seg:hover {',
    '  opacity: 0.92;',
    '}',
    '.ctx-breakdown-legend-item {',
    '  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease;',
    '}',
    '.ctx-breakdown-legend-item:active {',
    '  transform: scale(0.97);',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  .ctx-breakdown-seg,',
    '  .ctx-breakdown-legend-item {',
    '    transition: none !important;',
    '    animation: none !important;',
    '    transform: none !important;',
    '  }',
    '}'
  ].join('\n');

  function memoGet(map, key) {
    if (!key || !map.has(key)) {
      breakdownMemoMisses += 1;
      return undefined;
    }
    const val = map.get(key);
    map.delete(key);
    map.set(key, val);
    breakdownMemoHits += 1;
    return val;
  }

  function memoSet(map, key, val) {
    if (!key) return val;
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > BREAKDOWN_MEMO_CAPACITY) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    return val;
  }

  function clearBreakdownCache() {
    dbContextViewMemo.clear();
    dbContextCatMemo.clear();
    breakdownMemoHits = 0;
    breakdownMemoMisses = 0;
  }

  function getBreakdownCacheStats() {
    return {
      viewSize: dbContextViewMemo.size,
      categorySize: dbContextCatMemo.size,
      maxSize: BREAKDOWN_MEMO_CAPACITY,
      hits: breakdownMemoHits,
      misses: breakdownMemoMisses
    };
  }

  function buildDbContextSignature(dbContext, langKey) {
    const rawGroups = Array.isArray(dbContext?.groups) ? dbContext.groups : [];
    let sig = `${langKey || ''}|u:${toTokens(dbContext?.usedTokens)}|m:${toTokens(dbContext?.maxTokens)}|g:`;
    for (let i = 0; i < rawGroups.length; i += 1) {
      const g = rawGroups[i];
      if (i > 0) sig += ';';
      sig += `${String(g?.label || '').trim()}=${toTokens(g?.tokens)}`;
      const ch = Array.isArray(g?.children) ? g.children : [];
      if (ch.length) {
        sig += '[';
        for (let j = 0; j < ch.length; j += 1) {
          if (j > 0) sig += ',';
          sig += `${String(ch[j]?.label || '').trim()}:${toTokens(ch[j]?.tokens)}`;
        }
        sig += ']';
      }
    }
    return sig;
  }

  function ensureBreakdownMotionStyle(containerEl) {
    if (!containerEl) return false;
    const rootNode = typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : null;
    const ownerDoc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const targetParent = (rootNode && rootNode !== ownerDoc && typeof rootNode.appendChild === 'function')
      ? rootNode
      : (ownerDoc?.head || null);
    if (!targetParent || typeof ownerDoc?.createElement !== 'function') return false;
    if (typeof targetParent.querySelector === 'function' && targetParent.querySelector('#ag-ctx-breakdown-motion-style')) {
      return true;
    }
    if (targetParent.__agCtxBreakdownStyleInjected) return true;
    const styleEl = ownerDoc.createElement('style');
    styleEl.id = 'ag-ctx-breakdown-motion-style';
    styleEl.setAttribute?.('data-ag-breakdown-motion', 'true');
    styleEl.textContent = BREAKDOWN_MOTION_CSS;
    targetParent.appendChild(styleEl);
    targetParent.__agCtxBreakdownStyleInjected = true;
    return true;
  }

  function normalizePatchSegments(segments, options = {}) {
    const list = Array.isArray(segments) ? segments : [];
    const budget = toTokens(options.budget ?? options.maxTokens ?? 0);
    let totalTokens = 0;
    const raw = [];
    const byKey = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const key = String(item.key ?? item.id ?? item.label ?? `seg_${i}`).trim();
      if (!key) continue;
      const tokens = toTokens(item.tokens ?? item.value ?? 0);
      totalTokens += tokens;
      const explicitWidth = Number(item.widthPct);
      const validWidth = Number.isFinite(explicitWidth) && explicitWidth >= 0;
      const explicitPct = Number(item.pct);
      const validPct = Number.isFinite(explicitPct) && explicitPct >= 0;
      const existing = byKey.get(key);
      if (existing) {
        existing.tokens += tokens;
        existing.count += 1;
        if (validWidth) {
          existing.explicitWidthSum = (existing.hasExplicitWidth ? existing.explicitWidthSum : 0) + explicitWidth;
          existing.hasExplicitWidth = true;
        }
        if (validPct) {
          existing.explicitPctSum = (existing.hasExplicitPct ? existing.explicitPctSum : 0) + explicitPct;
          existing.hasExplicitPct = true;
        }
      } else {
        const entry = {
          item,
          key,
          tokens,
          count: 1,
          hasExplicitWidth: validWidth,
          explicitWidthSum: validWidth ? explicitWidth : 0,
          hasExplicitPct: validPct,
          explicitPctSum: validPct ? explicitPct : 0
        };
        byKey.set(key, entry);
        raw.push(entry);
      }
    }
    const usedTotal = toTokens(options.used ?? options.usedTokens ?? 0) || totalTokens;
    const widthDenom = Math.max(1, budget > 0 ? Math.max(budget, usedTotal) : usedTotal);
    const pctDenom = Math.max(1, usedTotal);
    const out = [];
    for (let i = 0; i < raw.length; i += 1) {
      const { item, key, tokens, count, hasExplicitWidth, explicitWidthSum, hasExplicitPct, explicitPctSum } = raw[i];
      const merged = count > 1;
      const widthPct = hasExplicitWidth
        ? Math.min(100, explicitWidthSum)
        : (tokens > 0 ? Math.min(100, (tokens / widthDenom) * 100) : 0);
      const pct = hasExplicitPct
        ? Math.min(100, explicitPctSum)
        : (tokens > 0 ? (tokens / pctDenom) * 100 : 0);
      const widthStr = `${Number(widthPct.toFixed(2))}%`;
      const pctStr = !merged && typeof item.pctText === 'string' && item.pctText.trim()
        ? item.pctText.trim()
        : `${(Math.round(pct * 10) / 10).toFixed(1)}%`;
      const meta = groupMetaOf(item.label || key);
      const color = String(item.color || meta.color || 'var(--ag-viz-system-mid, #8693A8)');
      const label = String(item.displayLabel || item.label || key);
      const title = !merged && typeof item.title === 'string' && item.title
        ? item.title
        : `${label} · ${pctStr}`;
      out.push({ key, tokens, widthPct, widthStr, pct, pctStr, color, label, title });
    }
    return out;
  }

  function buildBreakdownVisualSignature(segments, options = {}) {
    const normalized = normalizePatchSegments(segments, options);
    let sig = '';
    for (let i = 0; i < normalized.length; i += 1) {
      const s = normalized[i];
      if (i > 0) sig += '|';
      sig += `${s.key}:${s.widthStr}:${s.pctStr}:${s.color}:${s.label}`;
    }
    return sig;
  }

  function getContainerPatchPool(container) {
    if (!container) return null;
    if (breakdownPatchState) {
      let pool = breakdownPatchState.get(container);
      if (!pool) {
        pool = { nodesByKey: new Map(), statesByKey: new Map(), orderSig: '' };
        breakdownPatchState.set(container, pool);
      }
      return pool;
    }
    if (!container.__agBreakdownPool) {
      container.__agBreakdownPool = { nodesByKey: new Map(), statesByKey: new Map(), orderSig: '' };
    }
    return container.__agBreakdownPool;
  }

  function removeChildSafely(parent, child) {
    if (!child) return;
    if (typeof child.remove === 'function') {
      child.remove();
      if (parent && Array.isArray(parent.children)) {
        const idx = parent.children.indexOf(child);
        if (idx >= 0) parent.children.splice(idx, 1);
      }
      return;
    }
    if (parent && typeof parent.removeChild === 'function') {
      parent.removeChild(child);
    }
  }

  function patchBreakdownBarAndLegend(barEl, legendEl, segments, options = {}) {
    const normalized = normalizePatchSegments(segments, options);
    const ownerDoc = barEl?.ownerDocument || legendEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (barEl) ensureBreakdownMotionStyle(barEl);
    else if (legendEl) ensureBreakdownMotionStyle(legendEl);

    const report = {
      signature: buildBreakdownVisualSignature(normalized, options),
      reusedSegments: 0,
      createdSegments: 0,
      removedSegments: 0,
      updatedWidths: 0,
      skippedWidths: 0,
      reusedLegend: 0,
      createdLegend: 0,
      removedLegend: 0,
      updatedLegendPct: 0,
      skippedLegendPct: 0,
      segments: normalized
    };

    const nextKeys = new Set(normalized.map(s => s.key));
    const nextOrderSig = normalized.map(s => s.key).join('|');

    if (barEl && ownerDoc && typeof ownerDoc.createElement === 'function') {
      const pool = getContainerPatchPool(barEl);
      for (const [oldKey, oldNode] of Array.from(pool.nodesByKey.entries())) {
        if (!nextKeys.has(oldKey)) {
          removeChildSafely(barEl, oldNode);
          pool.nodesByKey.delete(oldKey);
          pool.statesByKey.delete(oldKey);
          report.removedSegments += 1;
        }
      }

      const segClass = String(options.segmentClass || 'ctx-breakdown-seg');
      const orderChanged = pool.orderSig !== nextOrderSig;

      for (let i = 0; i < normalized.length; i += 1) {
        const seg = normalized[i];
        let node = pool.nodesByKey.get(seg.key);
        const prev = pool.statesByKey.get(seg.key) || null;
        if (!node) {
          node = ownerDoc.createElement('div');
          node.className = segClass;
          node.setAttribute?.('data-seg-key', seg.key);
          pool.nodesByKey.set(seg.key, node);
          barEl.appendChild(node);
          report.createdSegments += 1;
        } else {
          report.reusedSegments += 1;
        }

        if (!prev || prev.widthStr !== seg.widthStr) {
          if (node.style) node.style.width = seg.widthStr;
          node.setAttribute?.('data-seg-width', seg.widthStr);
          report.updatedWidths += 1;
        } else {
          report.skippedWidths += 1;
        }

        if (!prev || prev.color !== seg.color) {
          if (node.style) node.style.background = seg.color;
        }
        if (!prev || prev.title !== seg.title) {
          node.title = seg.title;
          node.setAttribute?.('aria-label', seg.title);
        }

        pool.statesByKey.set(seg.key, {
          widthStr: seg.widthStr,
          color: seg.color,
          title: seg.title
        });
      }

      if (orderChanged && normalized.length > 1) {
        for (let i = 0; i < normalized.length; i += 1) {
          const node = pool.nodesByKey.get(normalized[i].key);
          if (!node) continue;
          const currentAtPos = barEl.children ? barEl.children[i] : null;
          if (currentAtPos !== node) {
            if (typeof barEl.insertBefore === 'function' && currentAtPos) {
              barEl.insertBefore(node, currentAtPos);
            } else {
              if (Array.isArray(barEl.children)) {
                const oldIdx = barEl.children.indexOf(node);
                if (oldIdx >= 0) barEl.children.splice(oldIdx, 1);
                barEl.children.splice(i, 0, node);
              }
            }
          }
        }
      }
      pool.orderSig = nextOrderSig;
    }

    if (legendEl && ownerDoc && typeof ownerDoc.createElement === 'function') {
      const pool = getContainerPatchPool(legendEl);
      for (const [oldKey, entry] of Array.from(pool.nodesByKey.entries())) {
        if (!nextKeys.has(oldKey)) {
          removeChildSafely(legendEl, entry.root);
          pool.nodesByKey.delete(oldKey);
          pool.statesByKey.delete(oldKey);
          report.removedLegend += 1;
        }
      }

      const itemClass = String(options.legendItemClass || 'ctx-breakdown-legend-item');
      const orderChanged = pool.orderSig !== nextOrderSig;

      for (let i = 0; i < normalized.length; i += 1) {
        const seg = normalized[i];
        let entry = pool.nodesByKey.get(seg.key);
        const prev = pool.statesByKey.get(seg.key) || null;
        if (!entry) {
          const root = ownerDoc.createElement('span');
          root.className = itemClass;
          root.setAttribute?.('data-legend-key', seg.key);
          const dot = ownerDoc.createElement('span');
          dot.className = 'ctx-breakdown-legend-dot';
          const labelEl = ownerDoc.createElement('span');
          labelEl.className = 'ctx-breakdown-legend-label';
          const pctEl = ownerDoc.createElement('span');
          pctEl.className = 'ctx-breakdown-legend-pct';
          if (pctEl.style) pctEl.style.fontVariantNumeric = 'tabular-nums';
          root.appendChild(dot);
          root.appendChild(labelEl);
          root.appendChild(pctEl);
          entry = { root, dot, labelEl, pctEl };
          pool.nodesByKey.set(seg.key, entry);
          legendEl.appendChild(root);
          report.createdLegend += 1;
        } else {
          report.reusedLegend += 1;
        }

        if (!prev || prev.color !== seg.color) {
          if (entry.dot.style) entry.dot.style.background = seg.color;
        }
        if (!prev || prev.label !== seg.label) {
          entry.labelEl.textContent = seg.label;
        }
        if (!prev || prev.pctStr !== seg.pctStr) {
          entry.pctEl.textContent = seg.pctStr;
          entry.root.setAttribute?.('data-legend-pct', seg.pctStr);
          report.updatedLegendPct += 1;
        } else {
          report.skippedLegendPct += 1;
        }
        if (!prev || prev.title !== seg.title) {
          entry.root.title = seg.title;
        }

        pool.statesByKey.set(seg.key, {
          color: seg.color,
          label: seg.label,
          pctStr: seg.pctStr,
          title: seg.title
        });
      }

      if (orderChanged && normalized.length > 1) {
        for (let i = 0; i < normalized.length; i += 1) {
          const entry = pool.nodesByKey.get(normalized[i].key);
          if (!entry) continue;
          const currentAtPos = legendEl.children ? legendEl.children[i] : null;
          if (currentAtPos !== entry.root) {
            if (typeof legendEl.insertBefore === 'function' && currentAtPos) {
              legendEl.insertBefore(entry.root, currentAtPos);
            } else if (Array.isArray(legendEl.children)) {
              const oldIdx = legendEl.children.indexOf(entry.root);
              if (oldIdx >= 0) legendEl.children.splice(oldIdx, 1);
              legendEl.children.splice(i, 0, entry.root);
            }
          }
        }
      }
      pool.orderSig = nextOrderSig;
    }

    return report;
  }

  function normalizeDbContext(dbContext, lang) {
    const rawGroups = Array.isArray(dbContext?.groups) ? dbContext.groups : [];
    if (!rawGroups.length) return null;
    const langKey = resolveLang(lang);
    const sig = buildDbContextSignature(dbContext, langKey);
    const cached = memoGet(dbContextViewMemo, sig);
    if (cached) return cached;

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
    return memoSet(dbContextViewMemo, sig, {
      used,
      max,
      pct: max ? Math.round((used / max) * 1000) / 10 : null,
      total: sumTokens,
      groups
    });
  }

  function cloneMappedCategories(entry) {
    if (!entry) return null;
    return {
      ...entry,
      items: Array.isArray(entry.items) ? entry.items.map((it) => ({ ...it })) : [],
      groups: Array.isArray(entry.groups)
        ? entry.groups.map((g) => ({
            ...g,
            children: Array.isArray(g.children) ? g.children.map((c) => ({ ...c })) : []
          }))
        : []
    };
  }

  function mapDbContextToCategories(dbContext, lang) {
    const rawGroups = Array.isArray(dbContext?.groups) ? dbContext.groups : [];
    if (!rawGroups.length) return null;
    const langKey = resolveActiveLang(lang);
    const sig = buildDbContextSignature(dbContext, langKey);
    const cached = memoGet(dbContextCatMemo, sig);
    if (cached) return cloneMappedCategories(cached);

    const view = normalizeDbContext(dbContext, langKey);
    if (!view) return null;
    const bucket = new Map();
    const push = (key, tokens, count) => {
      const prev = bucket.get(key) || { key, tokens: 0, count: 0 };
      prev.tokens += Math.max(0, Number(tokens) || 0);
      prev.count += Math.max(0, Number(count) || 0);
      bucket.set(key, prev);
    };
    for (const raw of rawGroups) {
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
      push(CATEGORY_KEY_BY_GROUP[meta.baseKey || meta.key] || 'injection', tokens, children.length || 1);
    }
    const items = Array.from(bucket.values()).map((it) => ({
      key: it.key,
      tokens: it.tokens,
      median: it.tokens,
      count: it.count,
      estimated: false
    }));
    const totalTokens = items.reduce((sum, it) => sum + it.tokens, 0);
    const result = memoSet(dbContextCatMemo, sig, {
      items,
      totalTokens,
      estimatedSum: totalTokens,
      actualTotal: view.used || null,
      groups: view.groups,
      source: 'host_db'
    });
    return cloneMappedCategories(result);
  }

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
    BREAKDOWN_MOTION_CSS,
    resolveLang,
    normalizeDbContext,
    mapDbContextToCategories,
    childCategoryKey,
    layoutTreemap,
    buildDbContextSignature,
    buildBreakdownVisualSignature,
    patchBreakdownBarAndLegend,
    getBreakdownCacheStats,
    clearBreakdownCache
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGContextBreakdown = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
