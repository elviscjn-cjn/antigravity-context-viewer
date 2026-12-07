/* global __AG_LOCALIZE_DICT__, AGStatusPill */
/**
 * Antigravity 左侧会话栏动态状态图标与状态索引筛选条模块 (sidebar-status.js)
 *
 * 职责：
 * 1. 与 status-pill.js 读写同一份持久化源 ag_session_status_map_v1，共用 buildFaceSvgInner 与纯 CSS
 *    transform/opacity 常驻动效，将状态图标原样渲染至左侧会话标题正左侧（14px 紧凑尺寸）。
 * 2. 未设状态的会话默认不显示图标且不占空位；支持可选子开关「未设状态保留对齐空位」。
 * 3. 在「已置顶」上方渲染紧凑横向状态筛选胶囊条：最左侧提供「待我处理」合并快捷胶囊
 *    (in_review + blocked)，仅展示计数 > 0 的状态；全量未归档计数；全部未标状态时整条自动隐藏。
 * 4. 支持单选、Ctrl/Cmd 多选叠加、自动隐藏空分组标题、防迷路筛选提示与一键清除，以及可选记住筛选。
 * 5. 与 sidebar-quick-pin.js 共用同一套侧栏 MutationObserver，避免重复扫描与强制回流。
 * 6. 暴露幂等 start() / dispose() 供主渲染层与启停门禁统一卸载与恢复。
 */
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
      statusBadgeTitle: '会话状态：{label}'
    },
    'zh-TW': {
      needsAttention: '待我處理',
      filterBannerPrefix: '已依狀態篩選',
      filterCountSummary: '顯示 {visible}/{total}',
      filterHiddenNote: '另有 {hidden} 條在摺疊或未載入分組中',
      clearFilter: '清除',
      filterBarAria: '依工作階段狀態篩選',
      statusBadgeTitle: '工作階段狀態：{label}'
    },
    en: {
      needsAttention: 'Needs attention',
      filterBannerPrefix: 'Filtered by status',
      filterCountSummary: 'Showing {visible}/{total}',
      filterHiddenNote: '{hidden} more in collapsed or unloaded groups',
      clearFilter: 'Clear',
      filterBarAria: 'Filter conversations by status',
      statusBadgeTitle: 'Session status: {label}'
    }
  };

  const STYLE_ID = 'ag-sidebar-status-styles';
  const ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const ICON_ATTR = 'data-ag-sidebar-status';
  const FILTER_ATTR = 'data-ag-sidebar-filter';
  const STORAGE_KEY_DEFAULT = 'ag_session_status_map_v1';
  const FILTER_STORAGE_KEY = 'ag_sidebar_status_filter_v1';
  const NEEDS_ATTENTION_STATUSES = Object.freeze(['in_review', 'blocked']);
  const DEFAULT_STATUS_ORDER = Object.freeze([
    'draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'
  ]);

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
      const entries = Object.entries(mapObj).filter(([k, v]) => {
        if (!k || !v) return false;
        const st = typeof v === 'string' ? v : v.status;
        return typeof st === 'string' && validSet.has(st);
      });
      if (entries.length > 1000) {
        entries.sort((a, b) => Number(a[1]?.updatedAt || 0) - Number(b[1]?.updatedAt || 0));
      }
      store.setItem(getStorageKey(), JSON.stringify(Object.fromEntries(entries.slice(-1000))));
    } catch { }
  }

  /**
   * 仅返回用户显式设置过的状态；未设置过的会话返回 null（不在侧栏显示图标）。
   */
  function getExplicitStatusFromMap(statusMap, sessionId) {
    const sid = String(sessionId || '').trim();
    if (!sid || !statusMap || typeof statusMap !== 'object') return null;
    const rec = statusMap[sid];
    if (!rec) return null;
    const raw = typeof rec === 'string' ? rec : rec.status;
    return getStatusOrder().includes(raw) ? raw : null;
  }

  /**
   * 统计全量未归档会话的各状态分布与「待我处理」计数。
   * 覆盖：1) 当前 DOM 中可见的侧栏会话行；2) 调用方提供的全量未归档会话列表（含折叠分组/项目内会话）；
   *       3) 持久化状态 map 中未标为已归档的会话。
   */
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
    // 仅当未接入宿主全量未归档列表时，才兜底读取持久化 map（避免已归档/已删除会话残留在筛选计数中）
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
    if (direct) return direct;
    const link = row.querySelector?.('a[href*="/c/"]');
    const href = String(link?.getAttribute?.('href') || '');
    const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  /**
   * 从 Antigravity 2.38.0 侧栏容器的 React Fiber 中只读提取全量未归档会话 ID 集合及项目分组映射。
   * 归档或删除的会话会立即从宿主侧栏分组中移除，因此可剔除已归档会话的幽灵计数。
   * 在非宿主 DOM（如单测）中无 React Fiber 时返回 null，保持完全兼容。
   */
  function extractHostSidebarContext(doc) {
    try {
      const sb = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
      if (!sb) return null;
      const fiberKey = Object.keys(sb).find((k) => k.startsWith('__reactFiber'));
      if (!fiberKey || !sb[fiberKey]) return null;

      let groups = null;
      let flatItems = null;
      let f = sb[fiberKey];
      for (let d = 0; d < 24 && f; d += 1, f = f.return) {
        const p = f.memoizedProps;
        if (!flatItems && p && Array.isArray(p.items) && p.items.length > 0 && p.items[0] && typeof p.items[0] === 'object' && 'type' in p.items[0]) {
          flatItems = p.items;
        }
        let st = f.memoizedState;
        for (let h = 0; h < 30 && st; h += 1, st = st.next) {
          const v = st.memoizedState;
          if (!groups && Array.isArray(v) && v.length > 0 && v[0] && typeof v[0] === 'object' && Array.isArray(v[0].conversationIds)) {
            groups = v;
            break;
          }
        }
        if (groups && flatItems) break;
      }

      if (!groups && !flatItems) return null;
      const unarchivedSet = new Set();
      const projectGroups = [];
      if (Array.isArray(groups)) {
        for (const g of groups) {
          if (!g || !Array.isArray(g.conversationIds)) continue;
          const ids = g.conversationIds.map((x) => String(x || '').trim()).filter(Boolean);
          for (const id of ids) unarchivedSet.add(id);
          projectGroups.push({
            id: String(g.id || ''),
            label: String(g.label || '').trim(),
            kind: String(g.kind || ''),
            conversationIds: ids
          });
        }
      }
      if (Array.isArray(flatItems)) {
        for (const it of flatItems) {
          if (!it || it.type !== 'row') continue;
          const cid = String(it.cascadeId || it.id || '').trim();
          if (cid) unarchivedSet.add(cid);
        }
      }
      return {
        unarchivedIds: Array.from(unarchivedSet),
        projectGroups,
        hasHostSource: true
      };
    } catch {
      return null;
    }
  }

  /**
   * 识别侧栏内的分组/项目折叠切换按钮（严格排除操作菜单按钮与插件自身按钮）。
   */
  function isSidebarCollapsibleToggleButton(btn) {
    if (!btn || btn.getAttribute?.('aria-expanded') === null) return false;
    if (btn.closest?.(`[${FILTER_ATTR}]`)) return false;
    if (btn.closest?.(ROW_SELECTOR)) return false;
    if (btn.getAttribute?.('aria-haspopup')) return false;
    const tid = String(btn.getAttribute?.('data-testid') || '');
    if (/customize-sidebar|add-project|menu|option|action/i.test(tid)) return false;
    const aria = String(btn.getAttribute?.('aria-label') || '');
    if (/操作|选项|自定义|新建|option|action|menu|customize|add project/i.test(aria)) return false;
    const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt) return false;
    return true;
  }

  function getCollapsibleButtonKey(btn) {
    const tid = String(btn?.getAttribute?.('data-testid') || '').trim();
    const txt = String(btn?.textContent || '').replace(/\s+/g, ' ').trim();
    return `${tid}::${txt}`;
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
      /* 左侧会话标题正左侧 14px 常驻动态状态图标（独立 GPU 合成层隔离，避免与思考极光毛玻璃层冲突频闪） */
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
      .ag-sb-status-spacer {
        display: inline-block;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }
      /* 筛选隐藏会话行与空分组（兼容常规流式分组与 2.38.0 @tanstack/react-virtual 虚拟滚动容器，筛选后无空白断层） */
      ${ROW_SELECTOR}[data-ag-sb-filtered-out="true"],
      [data-ag-sb-group-empty="true"],
      [data-ag-sb-filtered-item="true"] {
        display: none !important;
      }
      [data-ag-sb-filtering="true"] {
        height: auto !important;
        min-height: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 1px !important;
      }
      [data-ag-sb-filtering="true"] > * {
        position: static !important;
        transform: none !important;
        top: auto !important;
        left: auto !important;
      }
      /* 侧栏状态筛选胶囊条（位于「已置顶」上方，紧凑原生风，横向平滑滚动不折行） */
      .ag-sb-filter-wrap {
        padding: 4px 8px 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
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
        scrollbar-width: none;
        -ms-overflow-style: none;
        scroll-behavior: smooth;
        padding: 1px 0;
      }
      .ag-sb-filter-strip::-webkit-scrollbar { display: none; }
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
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: transform 110ms ease, border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
      }
      .ag-sb-filter-chip:hover {
        filter: brightness(1.08);
      }
      .ag-sb-filter-chip:active {
        transform: scale(0.96);
      }
      .ag-sb-filter-chip[aria-pressed="true"] {
        border-color: var(--ag-status-pill-accent, #60a5fa);
        box-shadow: 0 0 0 1px var(--ag-status-pill-accent, #60a5fa);
        font-weight: 600;
      }
      /* 思考极光毛玻璃期间：纯 CSS 稳定透明毛玻璃并保留各状态原色微光，避免动态属性增删引起的乒乓频闪 */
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
        font-weight: 600;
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
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sb-filter-clear {
        border: 0;
        border-radius: 5px;
        padding: 2px 6px;
        background: rgba(255, 255, 255, 0.12);
        color: inherit;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-clear {
        background: rgba(37, 99, 235, 0.12);
      }
      .ag-sb-filter-clear:hover {
        filter: brightness(1.12);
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

  /**
   * 定位会话行内标题文本的插入宿主及锚点，保证图标紧贴标题正左侧，不影响全行点击遮罩与右侧动作区。
   */
  function resolveRowTitleInsertionPoint(row) {
    if (!row || typeof row.querySelector !== 'function') return null;
    // 2.38.0 真实结构中 a[href^="/c/"] 是 absolute inset-0 全行遮罩，必须跳过它，直接找标题 span.truncate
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

  /**
   * 定位侧栏筛选胶囊条的挂载位置：左侧栏会话分组上方（「已置顶」标题之前）。
   */
  function findFilterBarAnchor(doc) {
    if (!doc) return null;
    // 1. 优先命中 2.38.0 原生侧栏滚动容器 [data-testid="conversation-list-sidebar"]，插在其首位（Pinned 上方）
    const sidebarList = doc.querySelector?.('[data-testid="conversation-list-sidebar"]');
    if (sidebarList) {
      const firstReal = Array.from(sidebarList.children || []).find((ch) => ch.getAttribute?.(FILTER_ATTR) !== 'bar') || null;
      return { parent: sidebarList, beforeNode: firstReal };
    }
    // 2. 兼容显式分组容器（含单测 DOM）
    const explicit = doc.querySelector?.('[data-testid="sidebar-pinned-section"], [data-testid="pinned-conversations-section"]');
    if (explicit && explicit.parentElement) {
      return { parent: explicit.parentElement, beforeNode: explicit };
    }
    const firstRow = doc.querySelector?.(ROW_SELECTOR);
    if (!firstRow) return null;
    return firstRow.parentElement ? { parent: firstRow.parentElement, beforeNode: firstRow } : null;
  }

  /**
   * 同步虚拟滚动列表或普通分组容器的空分组隐藏，确保筛选后无空白断层。
   */
  function syncEmptyGroupVisibility(doc, rows, hasActiveFilter) {
    if (!doc) return;
    for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-group-empty="true"]') || [])) {
      el.removeAttribute('data-ag-sb-group-empty');
    }
    for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-filtered-item="true"]') || [])) {
      el.removeAttribute('data-ag-sb-filtered-item');
    }
    for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-filtering="true"]') || [])) {
      el.removeAttribute('data-ag-sb-filtering');
    }
    if (!hasActiveFilter || !rows.length) return;

    // 路径 A：2.38.0 原生虚拟列表 [data-testid="conversation-list-sidebar"] > div.relative（直接子项为平铺的分组头与绝对定位行）
    const sidebarList = doc.querySelector?.('[data-testid="conversation-list-sidebar"]');
    const virtualInner = sidebarList
      ? Array.from(sidebarList.children || []).find((ch) => ch.getAttribute?.(FILTER_ATTR) !== 'bar' && ch.querySelector?.(ROW_SELECTOR))
      : null;
    if (virtualInner) {
      virtualInner.setAttribute('data-ag-sb-filtering', 'true');
      const items = Array.from(virtualInner.children || []);
      // 第一遍：标记每个平铺项是会话项还是分组头/杂项
      const meta = items.map((item) => {
        const row = item.querySelector?.(ROW_SELECTOR) || (item.matches?.(ROW_SELECTOR) ? item : null);
        if (row) {
          const visible = row.getAttribute('data-ag-sb-filtered-out') !== 'true';
          if (!visible) item.setAttribute('data-ag-sb-filtered-item', 'true');
          return { item, kind: 'row', visible };
        }
        return { item, kind: 'header', visible: false };
      });
      // 第二遍：若某个分组头之后（直到下一个分组头前）没有任何可见会话，隐藏该空分组头
      for (let i = 0; i < meta.length; i += 1) {
        if (meta[i].kind !== 'header') continue;
        let hasVisibleAfter = false;
        for (let j = i + 1; j < meta.length; j += 1) {
          if (meta[j].kind === 'header') break;
          if (meta[j].kind === 'row' && meta[j].visible) {
            hasVisibleAfter = true;
            break;
          }
        }
        if (!hasVisibleAfter) {
          meta[i].item.setAttribute('data-ag-sb-filtered-item', 'true');
        }
      }
      return;
    }

    // 路径 B：常规嵌套分组 DOM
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

    for (const group of groupContainers) {
      const groupRows = Array.from(group.querySelectorAll?.(ROW_SELECTOR) || []);
      if (groupRows.length === 0) continue;
      const anyVisible = groupRows.some((r) => r.getAttribute('data-ag-sb-filtered-out') !== 'true');
      if (!anyVisible) {
        group.setAttribute('data-ag-sb-group-empty', 'true');
      }
    }
  }

  function createSidebarStatusController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);

    let iconEnabled = options.iconEnabled !== false;
    let reserveEmptySpace = options.reserveEmptySpace === true;
    let filterBarEnabled = options.filterBarEnabled !== false;
    let rememberFilter = options.rememberFilter === true;
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let disposed = false;

    let activeStatuses = new Set();
    let filterWrapEl = null;
    let lastFilterRenderSig = '';
    let hasRenderedAnyNode = false;
    let unsubscribeQuickPin = null;
    let fallbackObserver = null;
    let fallbackScanTimer = null;
    // 记录因激活状态筛选而被临时自动展开的折叠分组 key，清除筛选时按逆序恢复原收起态
    const autoExpandedKeys = [];
    const autoExpandedKeySet = new Set();
    const filterExpandTimers = new Set();

    function clearFilterExpandTimers() {
      for (const tid of Array.from(filterExpandTimers)) {
        try { clearTimeout(tid); } catch { }
      }
      filterExpandTimers.clear();
    }

    function getSidebarSearchRoot() {
      return doc?.querySelector?.('[data-testid="conversation-list-sidebar"]') || doc?.body || null;
    }

    /**
     * 筛选优先级高于分组折叠：当用户激活状态筛选时，自动展开所有可能包含目标状态会话的收起分组与项目。
     */
    function expandCollapsedForActiveFilter(statusMap, hostCtx) {
      if (!doc || activeStatuses.size === 0) return false;
      const root = getSidebarSearchRoot();
      if (!root || typeof root.querySelectorAll !== 'function') return false;

      // 计算当前有哪些未归档会话匹配已选状态，以及它们所属的项目名称集合
      const matchedIds = new Set();
      const candidateIds = hostCtx?.hasHostSource
        ? hostCtx.unarchivedIds
        : Object.keys(statusMap || {});
      for (const sid of candidateIds) {
        const st = getExplicitStatusFromMap(statusMap, sid);
        if (st && activeStatuses.has(st)) matchedIds.add(sid);
      }

      const matchedProjectLabels = new Set();
      const hasProjectGroupInfo = Boolean(hostCtx?.projectGroups?.length);
      if (hasProjectGroupInfo) {
        for (const g of hostCtx.projectGroups) {
          if (g.conversationIds.some((id) => matchedIds.has(id))) {
            if (g.label) matchedProjectLabels.add(g.label);
          }
        }
      }

      let clickedAny = false;
      const buttons = Array.from(root.querySelectorAll('button, [role="button"]'));
      for (const btn of buttons) {
        if (!isSidebarCollapsibleToggleButton(btn)) continue;
        if (btn.getAttribute('aria-expanded') !== 'false') continue;

        const isProjectHeader = btn.getAttribute('data-testid') === 'project-header';
        const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim();
        // 对具体项目文件夹：若有宿主项目索引且确定该项目里没有任何匹配会话，则跳过不展开，避免展开无关项目
        if (isProjectHeader && hasProjectGroupInfo && matchedIds.size > 0 && !matchedProjectLabels.has(txt)) {
          continue;
        }

        const key = getCollapsibleButtonKey(btn);
        if (!autoExpandedKeySet.has(key)) {
          autoExpandedKeySet.add(key);
          autoExpandedKeys.push({ key, isProjectHeader });
        }
        try {
          btn.click();
          clickedAny = true;
        } catch { }
      }

      // 若展开后某些分组内仍有「显示其余 N 项」折起按钮，且存在尚未在 DOM 中露出的匹配会话，自动点开显示全部
      const domVisibleIds = new Set(
        Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || []).map(extractRowSessionId).filter(Boolean)
      );
      const hasHiddenMatched = Array.from(matchedIds).some((id) => !domVisibleIds.has(id));
      if (hasHiddenMatched) {
        for (const btn of buttons) {
          if (btn.closest?.(`[${FILTER_ATTR}]`) || btn.closest?.(ROW_SELECTOR)) continue;
          const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim();
          if (/^显示其余\s*\d+\s*项$|^显示全部$|^Show\s+\d+\s+more$|^Show\s+all$/i.test(txt)) {
            try {
              btn.click();
              clickedAny = true;
            } catch { }
          }
        }
      }
      return clickedAny;
    }

    /**
     * 取消筛选后，按「先子项目、后顶层分组」的逆序恢复由筛选临时展开的折叠分组。
     */
    function restoreAutoExpandedSections() {
      clearFilterExpandTimers();
      if (!doc || autoExpandedKeys.length === 0) return;
      const root = getSidebarSearchRoot();
      if (!root || typeof root.querySelectorAll !== 'function') {
        autoExpandedKeys.length = 0;
        autoExpandedKeySet.clear();
        return;
      }
      // 先折叠子项目头，再折叠顶层分组头（避免先关顶层导致子项目节点销毁而未恢复其自身折叠状态）
      const ordered = autoExpandedKeys.slice().reverse().sort((a, b) => Number(b.isProjectHeader) - Number(a.isProjectHeader));
      autoExpandedKeys.length = 0;
      autoExpandedKeySet.clear();

      const collapsePass = (list) => {
        const buttons = Array.from(root.querySelectorAll('button, [role="button"]'));
        const byKey = new Map();
        for (const btn of buttons) {
          if (!isSidebarCollapsibleToggleButton(btn)) continue;
          byKey.set(getCollapsibleButtonKey(btn), btn);
        }
        for (const item of list) {
          const btn = byKey.get(item.key);
          if (btn && btn.getAttribute('aria-expanded') === 'true') {
            try { btn.click(); } catch { }
          }
        }
      };

      const projectOnes = ordered.filter((x) => x.isProjectHeader);
      const sectionOnes = ordered.filter((x) => !x.isProjectHeader);
      if (projectOnes.length) collapsePass(projectOnes);
      if (sectionOnes.length) {
        if (projectOnes.length) {
          const tid = setTimeout(() => {
            filterExpandTimers.delete(tid);
            if (!disposed) collapsePass(sectionOnes);
          }, 30);
          filterExpandTimers.add(tid);
        } else {
          collapsePass(sectionOnes);
        }
      }
    }

    function scheduleFilterExpansionPass() {
      clearFilterExpandTimers();
      if (disposed || !started || activeStatuses.size === 0) return;
      for (const delay of [0, 45, 160]) {
        const tid = setTimeout(() => {
          filterExpandTimers.delete(tid);
          if (disposed || !started || activeStatuses.size === 0) return;
          const statusMap = getStatusMap();
          const hostCtx = extractHostSidebarContext(doc);
          const expanded = expandCollapsedForActiveFilter(statusMap, hostCtx);
          if (expanded || delay > 0) syncAll();
        }, delay);
        filterExpandTimers.add(tid);
      }
    }

    // 若用户开启了「记住侧栏状态筛选」，启动时优先用磁盘传入的筛选条件恢复，否则回退 localStorage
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
      const valid = new Set(getStatusOrder());
      if (Array.isArray(statuses)) {
        for (const st of statuses) {
          if (valid.has(st)) activeStatuses.add(st);
        }
      }
      persistFilterIfEnabled({ notify: Boolean(opts.persist) });
      if (started && !disposed) {
        if (activeStatuses.size > 0) {
          scheduleFilterExpansionPass();
        } else {
          restoreAutoExpandedSections();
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
      try { return Boolean(doc?.hidden); } catch { return false; }
    }

    function isReducedMotionNow() {
      try { return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; }
    }

    function syncRowIcon(row, statusMap, pageHidden, motionAllowed) {
      if (!row || !doc) return;
      const existingIcon = row.querySelector?.(`[${ICON_ATTR}]`) || null;

      if (!iconEnabled) {
        if (existingIcon) existingIcon.remove();
        row.removeAttribute?.('data-ag-sb-st-sig');
        return;
      }

      const sid = extractRowSessionId(row);
      const status = getExplicitStatusFromMap(statusMap, sid);
      const mode = status ? `icon:${status}` : (reserveEmptySpace ? 'spacer' : 'none');
      const sig = `${mode}|${currentTheme}|${currentLang}|${pageHidden ? '1' : '0'}|${motionAllowed ? '1' : '0'}`;

      if (row.getAttribute?.('data-ag-sb-st-sig') === sig && ((mode === 'none' && !existingIcon) || (mode !== 'none' && existingIcon))) {
        return;
      }
      row.setAttribute?.('data-ag-sb-st-sig', sig);

      if (mode === 'none') {
        if (existingIcon) existingIcon.remove();
        return;
      }

      const insertion = resolveRowTitleInsertionPoint(row);
      if (!insertion || !insertion.parent) return;

      if (mode === 'spacer') {
        if (existingIcon && existingIcon.getAttribute(ICON_ATTR) === 'spacer') return;
        if (existingIcon) existingIcon.remove();
        const spacer = doc.createElement('span');
        spacer.className = 'ag-sb-status-spacer';
        spacer.setAttribute(ICON_ATTR, 'spacer');
        spacer.setAttribute('aria-hidden', 'true');
        insertion.parent.insertBefore(spacer, insertion.beforeNode);
        return;
      }

      // 动态状态图标节点
      let badge = (existingIcon && existingIcon.getAttribute(ICON_ATTR) === 'icon') ? existingIcon : null;
      if (!badge) {
        if (existingIcon) existingIcon.remove();
        badge = doc.createElement('span');
        badge.className = 'ag-sb-status-icon ag-status-pill-scope';
        badge.setAttribute(ICON_ATTR, 'icon');
        badge.setAttribute('data-testid', 'ag-sidebar-status-icon');
        badge.innerHTML = buildSvgSafe(14);
        // 锚定墙钟相位，即便宿主在思考期局部重绘会话行导致节点重建，进行中旋转弧也能丝滑接续无闪烁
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
    }

    function applyFilterToRows(rows, statusMap) {
      const hasFilter = filterBarEnabled && activeStatuses.size > 0;
      let visibleCount = 0;
      for (const row of rows) {
        if (!hasFilter) {
          if (row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
            row.removeAttribute('data-ag-sb-filtered-out');
          }
          visibleCount += 1;
          continue;
        }
        const sid = extractRowSessionId(row);
        const st = getExplicitStatusFromMap(statusMap, sid);
        const matched = Boolean(st && activeStatuses.has(st));
        if (matched) {
          if (row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
            row.removeAttribute('data-ag-sb-filtered-out');
          }
          visibleCount += 1;
        } else {
          if (row.getAttribute?.('data-ag-sb-filtered-out') !== 'true') {
            row.setAttribute('data-ag-sb-filtered-out', 'true');
          }
        }
      }
      syncEmptyGroupVisibility(doc, rows, hasFilter);
      return { visibleCount, totalCount: rows.length };
    }

    function toggleStatusSelection(statusOrGroup, multiSelect) {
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
      persistFilterIfEnabled();
      if (activeStatuses.size > 0) {
        const statusMap = getStatusMap();
        const hostCtx = extractHostSidebarContext(doc);
        expandCollapsedForActiveFilter(statusMap, hostCtx);
        syncAll();
        scheduleFilterExpansionPass();
      } else {
        restoreAutoExpandedSections();
        syncAll();
      }
    }

    function clearFilter() {
      if (activeStatuses.size === 0) return;
      activeStatuses.clear();
      persistFilterIfEnabled();
      restoreAutoExpandedSections();
      syncAll();
    }

    function removeFilterBar() {
      if (filterWrapEl) {
        try { filterWrapEl.remove(); } catch { }
        filterWrapEl = null;
      }
      lastFilterRenderSig = '';
    }

    function syncFilterBar(rows, statusMap, filterStats, pageHidden, motionAllowed, hostCtx = null) {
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

      const { counts, totalTagged, needsAttention } = computeStatusCounts(statusMap, {
        domSessionIds,
        knownUnarchivedIds,
        archivedSessionIds,
        hasHostSource
      });

      const hasFilter = activeStatuses.size > 0;
      // 全部未归档会话均未标状态且未处于筛选态时整条自动隐藏
      if (totalTagged === 0 && !hasFilter) {
        if (filterWrapEl) filterWrapEl.hidden = true;
        return;
      }

      const anchor = findFilterBarAnchor(doc);
      if (!anchor || !anchor.parent) return;

      if (!filterWrapEl || !filterWrapEl.isConnected) {
        filterWrapEl = doc.createElement('div');
        filterWrapEl.className = 'ag-sb-filter-wrap';
        filterWrapEl.setAttribute(FILTER_ATTR, 'bar');
        filterWrapEl.setAttribute('data-testid', 'ag-sidebar-status-filter-bar');
        filterWrapEl.setAttribute('data-ag-ws-owned', 'true');
        anchor.parent.insertBefore(filterWrapEl, anchor.beforeNode);
        lastFilterRenderSig = '';
      } else if (filterWrapEl.parentElement !== anchor.parent) {
        anchor.parent.insertBefore(filterWrapEl, anchor.beforeNode);
      }
      filterWrapEl.hidden = false;
      filterWrapEl.setAttribute('data-theme', currentTheme);

      const activeKey = Array.from(activeStatuses).sort().join(',');
      const countsKey = getStatusOrder().map((k) => `${k}:${counts[k] || 0}`).join(',');
      const selectedTotalCount = hasFilter
        ? Array.from(activeStatuses).reduce((sum, s) => sum + (counts[s] || 0), 0)
        : 0;
      const hiddenMatchedCount = hasFilter ? Math.max(0, selectedTotalCount - Number(filterStats.visibleCount || 0)) : 0;
      const sig = `${countsKey}|att:${needsAttention}|act:${activeKey}|v:${filterStats.visibleCount}/${filterStats.totalCount}|h:${hiddenMatchedCount}|${currentTheme}|${currentLang}|${pageHidden ? '1' : '0'}|${motionAllowed ? '1' : '0'}`;
      if (sig === lastFilterRenderSig) return;
      lastFilterRenderSig = sig;

      const copy = getSidebarStatusCopy(currentLang);
      const strip = doc.createElement('div');
      strip.className = 'ag-sb-filter-strip';
      strip.setAttribute('role', 'toolbar');
      strip.setAttribute('aria-label', copy.filterBarAria);

      const isAttentionActive = NEEDS_ATTENTION_STATUSES.every((s) => activeStatuses.has(s));

      // 最左侧「待我处理」合并快捷胶囊 (in_review + blocked)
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

      // 各状态胶囊（仅展示计数 > 0 或当前已被选中的状态）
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

      // 防迷路提示条与一键清除按钮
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

        const clrBtn = doc.createElement('button');
        clrBtn.type = 'button';
        clrBtn.className = 'ag-sb-filter-clear';
        clrBtn.setAttribute('data-testid', 'ag-sb-filter-clear');
        clrBtn.textContent = copy.clearFilter;
        clrBtn.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          clearFilter();
        });

        banner.appendChild(txtSpan);
        banner.appendChild(clrBtn);
      }

      if (typeof filterWrapEl.replaceChildren === 'function') {
        filterWrapEl.replaceChildren(strip, banner);
      } else {
        filterWrapEl.innerHTML = '';
        filterWrapEl.appendChild(strip);
        filterWrapEl.appendChild(banner);
      }
    }

    function syncAll(rowsOverride = null) {
      if (disposed || !started || !doc) return { rowCount: 0 };
      const rows = Array.isArray(rowsOverride)
        ? rowsOverride
        : Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || []);
      const statusMap = getStatusMap();
      const hostCtx = extractHostSidebarContext(doc);
      const hasAnyMapEntry = statusMap && typeof statusMap === 'object' && Object.keys(statusMap).length > 0;
      if (rows.length === 0 && !filterWrapEl && activeStatuses.size === 0 && !hasAnyMapEntry) {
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
        return { rowCount: rows.length, visibleCount: rows.length, activeStatuses: [] };
      }
      const pageHidden = isPageHiddenNow();
      const motionAllowed = !isReducedMotionNow();

      for (const row of rows) {
        syncRowIcon(row, statusMap, pageHidden, motionAllowed);
      }
      const filterStats = applyFilterToRows(rows, statusMap);
      syncFilterBar(rows, statusMap, filterStats, pageHidden, motionAllowed, hostCtx);
      return {
        rowCount: rows.length,
        visibleCount: filterStats.visibleCount,
        activeStatuses: Array.from(activeStatuses)
      };
    }

    function onVisibilityChange() {
      if (!disposed && started) syncAll();
    }

    function onStorageEvent(ev) {
      if (!ev || ev.key === getStorageKey()) {
        if (!disposed && started) syncAll();
      }
    }

    function onCustomStatusChanged() {
      if (!disposed && started) syncAll();
    }

    function onWindowFocus() {
      if (!disposed && started) syncAll();
    }

    function onDocArchiveActionClick(ev) {
      if (disposed || !started) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('button, [role="menuitem"], [role="option"]');
      if (!btn || btn.closest?.(`[${FILTER_ATTR}]`)) return;
      const txt = `${btn.textContent || ''} ${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''}`;
      if (/归档|歸檔|archive|删除|刪除|delete/i.test(txt)) {
        const tid = setTimeout(() => {
          filterExpandTimers.delete(tid);
          if (!disposed && started) syncAll();
        }, 360);
        filterExpandTimers.add(tid);
      }
    }

    function attachSidebarObserver() {
      // 优先复用 sidebar-quick-pin.js 共享 MutationObserver
      const quickPinCtrl = typeof options.getQuickPinController === 'function'
        ? options.getQuickPinController()
        : options.quickPinController;
      if (quickPinCtrl && typeof quickPinCtrl.addMutationListener === 'function') {
        unsubscribeQuickPin = quickPinCtrl.addMutationListener((rows) => {
          if (!disposed && started) syncAll(rows);
        });
        return;
      }
      // 独立运行兜底（例如单测环境未传 quickPinController）
      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc?.body) {
        fallbackObserver = new MO((mutations) => {
          if (disposed || !started) return;
          let needs = false;
          for (const m of mutations) {
            if (m.type !== 'childList') continue;
            const nodes = [...Array.from(m.addedNodes || []), ...Array.from(m.removedNodes || [])];
            const onlySelf = nodes.every((n) => n?.getAttribute?.(ICON_ATTR) || n?.getAttribute?.(FILTER_ATTR));
            if (!onlySelf) {
              needs = true;
              break;
            }
          }
          if (needs && !fallbackScanTimer) {
            fallbackScanTimer = setTimeout(() => {
              fallbackScanTimer = null;
              if (!disposed && started) syncAll();
            }, 40);
          }
        });
        try { fallbackObserver.observe(doc.body, { childList: true, subtree: true }); } catch { }
      }
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      restoreSavedFilterIfEnabled();
      attachSidebarObserver();
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc.addEventListener?.('click', onDocArchiveActionClick, true); } catch { }
      try { win?.addEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.addEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.addEventListener?.('ag-session-status-changed', onCustomStatusChanged); } catch { }
      syncAll();
      if (activeStatuses.size > 0) {
        scheduleFilterExpansionPass();
      }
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
          restoreAutoExpandedSections();
        }
        changed = true;
      }
      if (typeof patch.rememberFilter === 'boolean' && patch.rememberFilter !== rememberFilter) {
        rememberFilter = patch.rememberFilter;
        persistFilterIfEnabled();
        changed = true;
      }
      if (changed && started && !disposed) {
        if (!iconEnabled && !filterBarEnabled) {
          removeAllInjectedNodes();
          removeStyles(doc);
        } else {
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

    function setTheme(nextTheme) {
      if ((nextTheme === 'light' || nextTheme === 'dark') && nextTheme !== currentTheme) {
        currentTheme = nextTheme;
        if (started && !disposed) syncAll();
      }
    }

    function removeAllInjectedNodes() {
      if (!doc) return;
      for (const el of Array.from(doc.querySelectorAll?.(`[${ICON_ATTR}]`) || [])) {
        try { el.remove(); } catch { }
      }
      for (const row of Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || [])) {
        row.removeAttribute?.('data-ag-sb-st-sig');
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
    }

    function dispose() {
      if (disposed && !started) return;
      disposed = true;
      started = false;
      activeStatuses.clear();
      clearFilterExpandTimers();
      autoExpandedKeys.length = 0;
      autoExpandedKeySet.clear();
      if (fallbackScanTimer) { clearTimeout(fallbackScanTimer); fallbackScanTimer = null; }
      if (typeof unsubscribeQuickPin === 'function') {
        try { unsubscribeQuickPin(); } catch { }
        unsubscribeQuickPin = null;
      }
      if (fallbackObserver) {
        try { fallbackObserver.disconnect(); } catch { }
        fallbackObserver = null;
      }
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc?.removeEventListener?.('click', onDocArchiveActionClick, true); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.removeEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.removeEventListener?.('ag-session-status-changed', onCustomStatusChanged); } catch { }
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
      clearFilter,
      setSelectedStatuses,
      getActiveFilterStatuses: () => Array.from(activeStatuses),
      getFilterBarEl: () => filterWrapEl,
      dispose
    };
  }

  const exported = {
    SIDEBAR_STATUS_I18N,
    NEEDS_ATTENTION_STATUSES,
    STYLE_ID,
    FILTER_STORAGE_KEY,
    getSidebarStatusCopy,
    readStatusMapFromStorage,
    writeStatusMapToStorage,
    getExplicitStatusFromMap,
    computeStatusCounts,
    extractRowSessionId,
    extractHostSidebarContext,
    createSidebarStatusController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarStatus = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
