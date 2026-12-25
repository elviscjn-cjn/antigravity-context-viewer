/*
 * Antigravity Context Meter — Turn Branching Controller («分支到新聊天»)
 *
 * React Fiber context provider discovery and forkPoint boundary lookup are adapted from
 * agy-powertools (lib/native-client.js) under the MIT License:
 *
 * MIT License
 * Copyright (c) 2026 WhiteBr1ck and contributors
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 */
(function (rootScope) {
  'use strict';

  const MORE_BTN_ATTR = 'data-ag-turn-more-btn';
  const READY_STATE_ATTR = 'data-ag-turn-branch-state';
  const TOOLBAR_SEL = '[data-testid="cascade-system-message-toolbar"]';
  const SIDE_QUESTION_SEL = '[data-testid="side-question-tab-conversation"], [data-side-question], .side-question-container';
  const MENU_ID = 'ag-turn-branch-menu';
  const TOAST_ID = 'ag-turn-branch-toast';
  const STYLE_ID = 'ag-turn-branch-styles';
  const MORE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.2" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.8" cy="8" r="1.25"/></svg>';
  const CASCADE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

  function createBranchIconEl(doc) {
    const svgNs = 'http://www.w3.org/2000/svg';
    const makeEl = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(svgNs, tag) : doc.createElement(tag));
    const svg = makeEl('svg');
    svg.setAttribute('xmlns', svgNs);
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.45');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const circles = [
      ['4.5', '3.5', '1.75'],
      ['4.5', '12.5', '1.75'],
      ['11.5', '6.5', '1.75']
    ];
    for (let i = 0; i < circles.length; i++) {
      const c = makeEl('circle');
      c.setAttribute('cx', circles[i][0]);
      c.setAttribute('cy', circles[i][1]);
      c.setAttribute('r', circles[i][2]);
      svg.appendChild(c);
    }
    const paths = ['M4.5 5.25v5.5', 'M11.5 8.25c0 2.1-1.6 3-7 3'];
    for (let i = 0; i < paths.length; i++) {
      const p = makeEl('path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    return svg;
  }
  const HOST_PROVIDER_CACHE_TTL_MS = 5000;
  const SLICE_BUDGET_MS = 6;
  const MAX_PENDING_DIRTY_NODES = 1200;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const hostServiceCache = new WeakMap();
  const hostRouterCache = new WeakMap();

  function getReactFiber(element) {
    if (!element || typeof element !== 'object') return null;
    try {
      const keys = Object.keys(element);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
          return element[k] || null;
        }
      }
    } catch { }
    return null;
  }

  function collectReactProviders(element) {
    const result = [];
    let hops = 0;
    for (let node = getReactFiber(element); node && hops < 400; node = node.return, hops++) {
      if (node.tag === 10 && node.memoizedProps && node.memoizedProps.value !== undefined) {
        result.push({ type: node.type, value: node.memoizedProps.value });
      }
    }
    return result;
  }

  function getPageFallbackElement(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    return doc.querySelector('[aria-label="Message input"],[data-agy-original-aria-label="Message input"]')
      || doc.querySelector('a[href="/customizations"]')
      || doc.querySelector('#root')?.firstElementChild
      || doc.body?.firstElementChild
      || null;
  }

  function findHostService(sourceEl, doc) {
    const cacheableDoc = doc && typeof doc === 'object' ? doc : null;
    const now = Date.now();
    if (cacheableDoc) {
      const cached = hostServiceCache.get(cacheableDoc);
      if (cached && cached.hostEl && cached.hostEl.isConnected === false) {
        hostServiceCache.delete(cacheableDoc);
      } else if (
        cached
        && now >= cached.at
        && (now - cached.at) < HOST_PROVIDER_CACHE_TTL_MS
        && typeof cached.value?.forkConversation === 'function'
      ) {
        return cached.value;
      }
    }
    const candidates = [sourceEl, getPageFallbackElement(doc)].filter((el) => el && el.isConnected !== false);
    for (const el of candidates) {
      const entry = collectReactProviders(el).find(p => typeof p.value?.forkConversation === 'function');
      if (entry) {
        if (cacheableDoc) {
          hostServiceCache.set(cacheableDoc, { value: entry.value, at: now, hostEl: el });
        }
        return entry.value;
      }
    }
    return null;
  }

  function findHostRouter(sourceEl, doc) {
    const cacheableDoc = doc && typeof doc === 'object' ? doc : null;
    const now = Date.now();
    if (cacheableDoc) {
      const cached = hostRouterCache.get(cacheableDoc);
      if (cached && cached.hostEl && cached.hostEl.isConnected === false) {
        hostRouterCache.delete(cacheableDoc);
      } else if (
        cached
        && now >= cached.at
        && (now - cached.at) < HOST_PROVIDER_CACHE_TTL_MS
        && typeof cached.value?.navigate === 'function'
        && typeof cached.value?.buildRouteTree === 'function'
      ) {
        return cached.value;
      }
    }
    const candidates = [sourceEl, getPageFallbackElement(doc)].filter((el) => el && el.isConnected !== false);
    for (const el of candidates) {
      const entry = collectReactProviders(el).find(
        p => typeof p.value?.navigate === 'function' && typeof p.value?.buildRouteTree === 'function'
      );
      if (entry) {
        if (cacheableDoc) {
          hostRouterCache.set(cacheableDoc, { value: entry.value, at: now, hostEl: el });
        }
        return entry.value;
      }
    }
    return null;
  }

  function extractStepIndex(step) {
    if (!step || typeof step !== 'object') return -1;
    const raw = step.metadata?.sourceTrajectoryStepInfo?.stepIndex
      ?? step.metadata?.index
      ?? step.stepIndex
      ?? step.step_index;
    const num = Number(raw);
    return Number.isInteger(num) && num >= 0 ? num : -1;
  }

  function isUserInputStep(step) {
    if (!step || typeof step !== 'object') return false;
    if (step.step?.case === 'userInput') return true;
    if (step.userInput && typeof step.userInput === 'object') return true;
    const rawType = String(step.type || '').trim().toUpperCase();
    return rawType === 'CORTEX_STEP_TYPE_USER_INPUT' || rawType === 'USER_INPUT';
  }

  const PLUGIN_OWNED_ROOT_IDS = new Set([
    'ag-context-meter',
    'context-meter-root',
    'ag-meter-root',
    'ag-context-meter-panel',
    'ag-compact-right-pane-root',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-ns-root',
    MENU_ID,
    TOAST_ID
  ]);

  function isPluginOwnedSubtreeNode(node) {
    if (!node) return false;
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    let hops = 0;
    while (cur && hops < 16) {
      if (cur.nodeType === 1) {
        const tag = cur.tagName;
        if (tag === 'BODY' || tag === 'HTML') return false;
        const id = cur.id;
        if (id && (
          PLUGIN_OWNED_ROOT_IDS.has(id)
          || id.startsWith('ag-sidebar-account-')
          || id.startsWith('ag-sidebar-quota-')
          || id.startsWith('ag-cm-host-')
        )) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
          const meterUi = cur.getAttribute('data-ag-meter-ui');
          if (meterUi !== null && meterUi !== undefined && meterUi !== 'false') return true;
          const pluginI18n = cur.getAttribute('data-ag-plugin-i18n');
          if (pluginI18n !== null && pluginI18n !== undefined && pluginI18n !== 'false') return true;
        }
      }
      cur = cur.parentElement || cur.parentNode;
      hops += 1;
    }
    return false;
  }

  function isStepIncomplete(step) {
    if (!step || typeof step !== 'object') return false;
    const st = step.status;
    if (st === 2 || st === 4 || st === 9) return true;
    if (typeof st === 'string' && /^(running|streaming|pending|waiting|in_progress)$/i.test(st)) return true;
    return false;
  }

  function readAgentStateSnapshot(provider) {
    if (!provider || typeof provider !== 'object') return null;
    try {
      if (typeof provider.getState === 'function') return provider.getState() || null;
      if (provider.state && typeof provider.state === 'object') return provider.state;
    } catch { }
    return null;
  }

  function resolveTurnTargetFromToolbar(tb, opts = {}) {
    if (!tb) return { ok: false, code: 'no_toolbar' };
    let turnSteps = null;
    let isLatest = null;
    let agentState = null;

    let hops = 0;
    for (let node = getReactFiber(tb); node && hops < 240; node = node.return, hops++) {
      const props = node.memoizedProps;
      if (!turnSteps && props && Array.isArray(props.steps) && props.steps.length > 0 && typeof props.isLatest === 'boolean') {
        turnSteps = props.steps;
        isLatest = props.isLatest;
      }
      if (!agentState && node.tag === 10 && props?.value?.cascadeContext?.state?.agentStateProvider) {
        agentState = readAgentStateSnapshot(props.value.cascadeContext.state.agentStateProvider);
      }
      if (turnSteps && agentState) break;
    }

    let sourceCascadeId = String(agentState?.conversationId || '').trim();
    if (!sourceCascadeId && typeof opts.resolvePaneSessionId === 'function') {
      try {
        sourceCascadeId = String(opts.resolvePaneSessionId(tb) || '').trim();
      } catch { }
    }
    if (!sourceCascadeId) {
      const viewEl = tb.closest?.('[data-testid="conversation-view"][data-cascade-id], [data-cascade-id], [data-session-id]');
      sourceCascadeId = String(
        viewEl?.getAttribute?.('data-cascade-id')
        || viewEl?.getAttribute?.('data-session-id')
        || ''
      ).trim();
    }

    if (!sourceCascadeId || !CASCADE_ID_RE.test(sourceCascadeId)) {
      return { ok: false, code: 'no_session' };
    }
    if (!Array.isArray(turnSteps) || turnSteps.length === 0) {
      return { ok: false, code: 'boundary_unknown', sourceCascadeId };
    }

    const hostStatus = Number(agentState?.status || 0);
    if ((isLatest === true && (hostStatus === 2 || hostStatus === 4)) || turnSteps.some(isStepIncomplete)) {
      return { ok: false, code: 'incomplete_turn', sourceCascadeId, isLatest: Boolean(isLatest) };
    }

    let lastStepIndex = -1;
    for (let i = turnSteps.length - 1; i >= 0; i--) {
      const idx = extractStepIndex(turnSteps[i]);
      if (idx >= 0) {
        lastStepIndex = idx;
        break;
      }
    }
    if (lastStepIndex < 0) {
      return { ok: false, code: 'boundary_unknown', sourceCascadeId, isLatest: Boolean(isLatest) };
    }

    return {
      ok: true,
      sourceCascadeId,
      lastStepIndex,
      isLatest: Boolean(isLatest),
      turnStepCount: turnSteps.length
    };
  }

  async function resolveSafeForkStepIndex(service, target) {
    const baseIdx = target?.lastStepIndex;
    const isLatest = Boolean(target?.isLatest);
    const sourceCascadeId = String(target?.sourceCascadeId || '').trim();
    if (!CASCADE_ID_RE.test(sourceCascadeId) || !Number.isInteger(baseIdx) || baseIdx < 0) {
      const err = new Error('无法确定当前回复的轮次边界');
      err.code = 'boundary_unknown';
      throw err;
    }

    if (!service || typeof service.getCascadeTrajectory !== 'function') {
      return { forkAtStepIndex: baseIdx, adjusted: false, source: 'fiber_exact' };
    }

    let data = null;
    try {
      data = await service.getCascadeTrajectory({ cascadeId: sourceCascadeId });
    } catch {
      return { forkAtStepIndex: baseIdx, adjusted: false, source: 'fiber_fallback' };
    }

    const steps = Array.isArray(data?.trajectory?.steps) ? data.trajectory.steps : null;
    if (!steps || steps.length === 0) {
      if (!isLatest) {
        const err = new Error('轨迹数据为空，无法安全确认历史轮次边界');
        err.code = 'boundary_unknown';
        throw err;
      }
      return { forkAtStepIndex: baseIdx, adjusted: false, source: 'fiber_empty_trajectory' };
    }

    let maxStepIdx = -1;
    let foundBaseStep = false;
    let nextUserIdx = -1;
    let hasExplicitIndex = false;
    for (let i = 0; i < steps.length; i++) {
      if (extractStepIndex(steps[i]) >= 0) {
        hasExplicitIndex = true;
        break;
      }
    }
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const idx = hasExplicitIndex ? extractStepIndex(st) : i;
      if (idx < 0) continue;
      if (idx > maxStepIdx) maxStepIdx = idx;
      if (idx === baseIdx) foundBaseStep = true;
      if (idx > baseIdx && isUserInputStep(st)) {
        if (nextUserIdx < 0 || idx < nextUserIdx) nextUserIdx = idx;
      }
    }

    if (nextUserIdx >= 0) {
      const aligned = nextUserIdx - 1;
      if (aligned >= baseIdx) {
        return {
          forkAtStepIndex: aligned,
          adjusted: aligned !== baseIdx,
          nextUserStepIndex: nextUserIdx,
          source: 'trajectory_before_next_user'
        };
      }
    }

    if (isLatest) {
      const latestIdx = maxStepIdx >= baseIdx ? maxStepIdx : baseIdx;
      return {
        forkAtStepIndex: latestIdx,
        adjusted: latestIdx !== baseIdx,
        source: 'trajectory_latest_exact'
      };
    }

    if (foundBaseStep && maxStepIdx > baseIdx) {
      return {
        forkAtStepIndex: baseIdx,
        adjusted: false,
        source: 'trajectory_historical_exact'
      };
    }

    const err = new Error('历史轮次边界与宿主轨迹不一致，已取消分支以防误建到最新一轮');
    err.code = 'boundary_unknown';
    throw err;
  }

  function extractPanesFromPathname(pathname) {
    let raw = String(pathname || '').trim();
    if (!raw) return [];
    if (raw.includes('://')) {
      try { raw = new URL(raw).pathname || ''; } catch { }
    }
    const match = raw.match(/^\/c\/([^/?#]+)/);
    if (!match || !match[1]) return [];
    return match[1]
      .split('+')
      .map((seg) => {
        try { return decodeURIComponent(seg).trim(); } catch { return seg.trim(); }
      })
      .filter(Boolean);
  }

  function extractFocusedFromSearch(search) {
    const raw = String(search || '');
    if (!raw) return '';
    try {
      const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
      return String(params.get('focused') || '').trim();
    } catch {
      const m = raw.match(/[?&]focused=([^&#]*)/i);
      if (!m || !m[1]) return '';
      try { return decodeURIComponent(m[1]).trim(); } catch { return m[1].trim(); }
    }
  }

  function normalizeSearchWithoutFocused(search) {
    const raw = String(search || '');
    if (!raw) return '';
    try {
      const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
      params.delete('focused');
      const entries = Array.from(params.entries()).sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
      return entries.map(([k, v]) => `${k}=${v}`).join('&');
    } catch {
      return raw.replace(/([?&])focused=[^&#]*&?/gi, '$1').replace(/[?&]+$/, '');
    }
  }

  function resolveForkRouteTarget(opts = {}) {
    const sourceCascadeId = String(opts.sourceCascadeId || '').trim();
    const newCascadeId = String(opts.newCascadeId || '').trim();
    const newProjectId = String(opts.newProjectId || '').trim();
    const preserveFocusedId = String(opts.preserveFocusedId || '').trim();
    const layout = typeof opts.parseLayout === 'function' ? opts.parseLayout() : null;
    const sameId = typeof opts.sameRouteId === 'function'
      ? opts.sameRouteId
      : (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

    const layoutSlots = Array.isArray(layout?.paneSlots)
      ? layout.paneSlots.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const layoutPanes = Array.isArray(layout?.panes)
      ? layout.panes.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const pathSlots = extractPanesFromPathname(opts.pathname || layout?.pathname || opts.href);
    const hasValidSplit = (slots) => slots.length > 1 && (!sourceCascadeId || slots.some((p) => sameId(p, sourceCascadeId)));
    const layoutSlotsHasNew = layoutSlots.some((p) => sameId(p, '_new'));
    const pathSlotsHasNew = pathSlots.some((p) => sameId(p, '_new'));

    let panes = [];
    if (hasValidSplit(layoutSlots) && (!pathSlotsHasNew || layoutSlotsHasNew || layoutSlots.length >= pathSlots.length)) {
      panes = layoutSlots;
    } else if (hasValidSplit(pathSlots)) {
      panes = pathSlots;
    } else if (hasValidSplit(layoutPanes)) {
      panes = layoutPanes;
    } else if (layoutSlots.length > 0) {
      panes = layoutSlots;
    } else if (layoutPanes.length > 0) {
      panes = layoutPanes;
    } else {
      panes = pathSlots;
    }
    const inSplit = panes.length > 1 && Boolean(sourceCascadeId) && panes.some(p => sameId(p, sourceCascadeId));
    const targetParam = inSplit
      ? panes.map(p => (sameId(p, sourceCascadeId) ? newCascadeId : p)).join('+')
      : newCascadeId;
    const effectivePreserveFocusedId = (
      inSplit
      && preserveFocusedId
      && !sameId(preserveFocusedId, sourceCascadeId)
      && panes.some(p => sameId(p, preserveFocusedId))
    ) ? preserveFocusedId : '';
    return {
      sourceCascadeId,
      newCascadeId,
      newProjectId,
      inSplit,
      targetParam,
      panes,
      preserveFocusedId: effectivePreserveFocusedId
    };
  }

  function buildForkFallbackUrl(routeTarget, currentSearch = '') {
    const targetPath = routeTarget.targetParam || routeTarget.newCascadeId;
    let params;
    try {
      params = new URLSearchParams(String(currentSearch || ''));
    } catch {
      params = new URLSearchParams();
    }
    params.delete('q');
    if (routeTarget.inSplit) {
      params.set('focused', routeTarget.preserveFocusedId || routeTarget.newCascadeId);
    } else {
      params.delete('focused');
    }
    if (routeTarget.newProjectId) {
      params.set('project', routeTarget.newProjectId);
    }
    const qs = params.toString();
    return qs ? `/c/${targetPath}?${qs}` : `/c/${targetPath}`;
  }

  async function navigateToForkedConversation(router, opts = {}) {
    const routeTarget = resolveForkRouteTarget(opts);
    const { newCascadeId, newProjectId, inSplit, targetParam, preserveFocusedId } = routeTarget;
    if (!newCascadeId) return { ok: false, error: 'missing_new_cascade_id' };
    if (!router || typeof router.navigate !== 'function') {
      return { ok: false, error: 'router_unavailable', inSplit, targetParam, preserveFocusedId };
    }

    try {
      await router.navigate({
        to: '/c/$cascadeId',
        params: { cascadeId: targetParam },
        search: (prev) => {
          const next = { ...(prev && typeof prev === 'object' ? prev : {}) };
          delete next.q;
          if (inSplit) next.focused = preserveFocusedId || newCascadeId;
          else delete next.focused;
          if (newProjectId) next.project = newProjectId;
          return next;
        }
      });
      return { ok: true, inSplit, targetParam, preserveFocusedId };
    } catch (err) {
      return { ok: false, error: String(err?.message || err || 'navigate_failed'), inSplit, targetParam, preserveFocusedId };
    }
  }

  function describeForkFailure(err, tFn) {
    const raw = String(err?.message || err || '').trim();
    if (err?.code === 'incomplete_turn') return tFn('turnBranch.errIncomplete');
    if (err?.code === 'boundary_unknown') return raw || tFn('turnBranch.errBoundary');
    if (/invoked subagents/i.test(raw)) return tFn('turnBranch.errSubagents');
    if (/unavailable|not supported|unimplemented/i.test(raw)) {
      return tFn('turnBranch.errUnsupported', { reason: raw || 'forkConversation unavailable' });
    }
    return tFn('turnBranch.errFailed', { reason: raw || 'unknown' });
  }

  function hasNativeTurnForkOrMore(row) {
    if (!row || typeof row.querySelector !== 'function') return { hasNativeFork: false, hasNativeMore: false };
    const nativeFork = row.querySelector(
      'button[aria-label="Fork Conversation"], button[aria-label="Fork"], button[aria-label="创建分支会话"], button[aria-label="派生分支会话"], button[aria-label="分支会话"], button[aria-label="分支对话"], button[data-agy-original-aria-label="Fork Conversation"], button[data-agy-original-aria-label="Fork"], [data-testid="fork-target-option"], [data-testid*="fork-conversation"]'
    ) || (typeof row.querySelectorAll === 'function'
      ? Array.from(row.querySelectorAll('button') || []).find((b) => {
        if (!b || b.getAttribute?.(MORE_BTN_ATTR)) return false;
        const orig = String(b.getAttribute?.('data-agy-original-aria-label') || '').trim();
        const aria = String(b.getAttribute?.('aria-label') || '').trim();
        return /^fork(?:\s+conversation)?$/i.test(orig) || /^fork(?:\s+conversation)?$/i.test(aria);
      })
      : null);
    const nativeMore = row.querySelector(`button[data-agy-original-aria-label="More options"]:not([${MORE_BTN_ATTR}]), button[data-agy-original-aria-label="More actions"]:not([${MORE_BTN_ATTR}]), button[aria-label="More options"]:not([${MORE_BTN_ATTR}]), button[aria-label="More actions"]:not([${MORE_BTN_ATTR}]), button[aria-label="更多操作"]:not([${MORE_BTN_ATTR}])`);
    return { hasNativeFork: Boolean(nativeFork), hasNativeMore: Boolean(nativeMore) };
  }

  function createTurnBranchController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    const tFn = typeof deps.t === 'function' ? deps.t : ((k) => k);
    const parseLayout = typeof deps.parseLayout === 'function' ? deps.parseLayout : null;
    const sameRouteId = typeof deps.sameRouteId === 'function' ? deps.sameRouteId : null;
    const resolvePaneSessionId = typeof deps.resolvePaneSessionId === 'function' ? deps.resolvePaneSessionId : null;
    const isLightTheme = typeof deps.isLightTheme === 'function' ? deps.isLightTheme : (() => false);

    let disposed = false;
    let inFlight = false;
    let activeMenuAnchor = null;
    let activeMenuToolbar = null;
    let menuOpenedAtMs = 0;
    let menuEl = null;
    let toastEl = null;
    let toastTimer = null;
    let lastForkResult = null;
    let pendingNavRecord = null;
    let syncRafHandle = null;
    let pendingFullSync = false;
    let pendingWhileHidden = false;
    let routeEpoch = 0;
    let lastKnownHref = '';
    let lastKnownRouteSnap = null;
    let lastRawLocHref = '';
    let lastRawLocPathname = '';
    let lastRawLocSearch = '';
    const pendingDirtyNodes = new Set();
    const pendingToolbarQueue = [];
    const pendingToolbarSet = new Set();
    let domObserver = null;
    let listenersBound = false;
    const disposers = [];

    const sameId = typeof sameRouteId === 'function'
      ? sameRouteId
      : (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

    function nowPerfMs() {
      return (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();
    }

    function readCurrentHref() {
      try {
        const loc = win?.location || null;
        if (!loc) return '';
        const rawHref = typeof loc.href === 'string' ? loc.href : '';
        const rawPathname = typeof loc.pathname === 'string' ? loc.pathname : '';
        const rawSearch = typeof loc.search === 'string' ? loc.search : '';
        if (!rawHref) return `${rawPathname}${rawSearch}`;
        if ((rawPathname && rawPathname !== lastRawLocPathname) || (rawSearch !== lastRawLocSearch && rawHref === lastRawLocHref)) {
          return `${rawPathname || ''}${rawSearch || ''}`;
        }
        return rawHref;
      } catch {
        return '';
      }
    }

    function readCurrentRouteSnapshot() {
      const loc = win?.location || null;
      const rawHref = typeof loc?.href === 'string' ? loc.href : '';
      const rawPathname = typeof loc?.pathname === 'string' ? loc.pathname : '';
      const rawSearch = typeof loc?.search === 'string' ? loc.search : '';
      let parsedPathname = '';
      let parsedSearch = '';
      if (rawHref) {
        try {
          const parsed = new URL(rawHref, 'http://localhost');
          parsedPathname = parsed.pathname || '';
          parsedSearch = parsed.search || '';
        } catch { }
      }
      const hrefChanged = Boolean(rawHref && rawHref !== lastRawLocHref);
      const pathname = (hrefChanged && rawPathname === lastRawLocPathname && parsedPathname)
        ? parsedPathname
        : (rawPathname || parsedPathname);
      const search = (hrefChanged && rawSearch === lastRawLocSearch && rawHref.includes('?'))
        ? parsedSearch
        : (rawSearch || parsedSearch);
      const href = (pathname || search)
        ? `${pathname}${search}`
        : rawHref;
      lastRawLocHref = rawHref;
      lastRawLocPathname = rawPathname;
      lastRawLocSearch = rawSearch;
      const pathSlots = extractPanesFromPathname(pathname || rawHref);
      const focusedId = extractFocusedFromSearch(search);
      return {
        href,
        pathname,
        search,
        focusedId,
        pathSlots,
        nonFocusedSearch: normalizeSearchWithoutFocused(search)
      };
    }

    function isFocusOnlySplitRouteChange(prevSnap, nextSnap) {
      if (!prevSnap || !nextSnap) return false;
      if (prevSnap.pathSlots.length <= 1 || nextSnap.pathSlots.length !== prevSnap.pathSlots.length) return false;
      for (let i = 0; i < prevSnap.pathSlots.length; i += 1) {
        if (!sameId(prevSnap.pathSlots[i], nextSnap.pathSlots[i])) return false;
      }
      return prevSnap.nonFocusedSearch === nextSnap.nonFocusedSearch;
    }

    lastKnownRouteSnap = readCurrentRouteSnapshot();
    lastKnownHref = lastKnownRouteSnap.href;

    function enqueueToolbarForSlice(tb) {
      if (!tb || tb.isConnected === false || pendingToolbarSet.has(tb)) return;
      pendingToolbarSet.add(tb);
      pendingToolbarQueue.push(tb);
    }

    function notifyRouteChange() {
      const curSnap = readCurrentRouteSnapshot();
      const curHref = curSnap.href;
      if (curHref && lastKnownRouteSnap && isFocusOnlySplitRouteChange(lastKnownRouteSnap, curSnap)) {
        lastKnownRouteSnap = curSnap;
        lastKnownHref = curHref;
        closeMenu({ restoreFocus: false });
        return;
      }
      routeEpoch += 1;
      lastKnownRouteSnap = curSnap;
      lastKnownHref = curHref;
      pendingFullSync = false;
      pendingDirtyNodes.clear();
      pendingToolbarQueue.length = 0;
      pendingToolbarSet.clear();
      cancelFrame(syncRafHandle);
      syncRafHandle = null;
      closeMenu({ restoreFocus: false });
    }

    function checkRouteChangedAndDiscard() {
      const curSnap = readCurrentRouteSnapshot();
      const curHref = curSnap.href;
      if (curHref && lastKnownHref && curHref !== lastKnownHref) {
        if (lastKnownRouteSnap && isFocusOnlySplitRouteChange(lastKnownRouteSnap, curSnap)) {
          lastKnownRouteSnap = curSnap;
          lastKnownHref = curHref;
          return false;
        }
        notifyRouteChange();
        return true;
      }
      if (curHref) {
        lastKnownRouteSnap = curSnap;
        lastKnownHref = curHref;
      }
      return false;
    }

    function isDocHidden() {
      if (doc) {
        if (typeof doc.visibilityState === 'string' && doc.visibilityState === 'hidden') return true;
        if (doc.hidden === true) return true;
      }
      const w = win || doc?.defaultView || null;
      if (w) {
        const sx = Number(w.screenX);
        const sy = Number(w.screenY);
        if ((Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
        const sl = Number(w.screenLeft);
        const st = Number(w.screenTop);
        if ((Number.isFinite(sl) && sl <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(st) && st <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
      }
      return false;
    }

    function scheduleFrame(fn) {
      if (typeof win?.requestAnimationFrame === 'function') {
        return { kind: 'raf', id: win.requestAnimationFrame(fn) };
      }
      return { kind: 'timer', id: setTimeout(fn, 16) };
    }

    function cancelFrame(handle) {
      if (!handle) return;
      try {
        if (handle.kind === 'raf') win?.cancelAnimationFrame?.(handle.id);
        else clearTimeout(handle.id);
      } catch { }
    }

    function setToolbarReadyState(tb, state) {
      if (!tb) return;
      try {
        if (tb.dataset) tb.dataset.agTurnBranchState = state;
        tb.setAttribute?.(READY_STATE_ATTR, state);
      } catch { }
    }

    function getToolbarReadyState(tb) {
      if (!tb) return '';
      try {
        if (tb.dataset && tb.dataset.agTurnBranchState) return tb.dataset.agTurnBranchState;
        return tb.getAttribute?.(READY_STATE_ATTR) || '';
      } catch { return ''; }
    }

    function ensureStyles() {
      if (!doc || !doc.head || doc.getElementById?.(STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = STYLE_ID;
      st.textContent = [
        `[${MORE_BTN_ATTR}="true"]{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:6px;background:transparent;color:inherit;opacity:0.72;cursor:pointer;transition:transform 130ms cubic-bezier(0.22,1,0.36,1),background-color 120ms ease,opacity 120ms ease;}`,
        `[${MORE_BTN_ATTR}="true"]:hover,[${MORE_BTN_ATTR}="true"][aria-expanded="true"]{opacity:1;background:rgba(128,128,128,0.14);}`,
        `[${MORE_BTN_ATTR}="true"]:active{transform:scale(0.92);}`,
        `[${MORE_BTN_ATTR}="true"]:focus-visible{outline:2px solid var(--ag-accent,#338ced);outline-offset:-2px;opacity:1;}`,
        `@keyframes agTbMenuIn{from{opacity:0;transform:translate3d(0,-4px,0) scale(0.97);}to{opacity:1;transform:translate3d(0,0,0) scale(1);}}`,
        `@keyframes agTbMenuInTop{from{opacity:0;transform:translate3d(0,4px,0) scale(0.97);}to{opacity:1;transform:translate3d(0,0,0) scale(1);}}`,
        `@keyframes agTbToastIn{from{opacity:0;transform:translate3d(0,6px,0) scale(0.98);}to{opacity:1;transform:translate3d(0,0,0) scale(1);}}`,
        `#${MENU_ID}{position:fixed;z-index:2147483640;-webkit-app-region:no-drag;app-region:no-drag;min-width:172px;padding:4px;border-radius:10px;border:1px solid var(--ag-host-border,rgba(255,255,255,0.12));background:color-mix(in srgb,var(--ag-panel-elevated,var(--ag-host-surface-elevated,var(--ag-host-card,#1c1e24))) 97%,transparent);color:var(--ag-host-fg,#f4f4f5);box-shadow:0 10px 28px rgba(0,0,0,0.36);font-size: 12.5px; line-height: 1.35; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);box-sizing:border-box;transform-origin:top left;will-change:transform,opacity;transition:opacity 140ms ease,transform 150ms cubic-bezier(0.22,1,0.36,1);animation:agTbMenuIn 150ms cubic-bezier(0.22,1,0.36,1) both;}`,
        `#${MENU_ID}[data-placement="top"]{transform-origin:bottom left;animation-name:agTbMenuInTop;}`,
        `#${MENU_ID}[data-theme="light"]{background:color-mix(in srgb,var(--ag-panel-elevated,var(--ag-host-surface-elevated,var(--ag-host-card,#ffffff))) 98%,transparent);color:var(--ag-host-fg,#18181b);border-color:var(--ag-host-border,rgba(15,23,42,0.12));box-shadow:0 10px 28px rgba(15,23,42,0.16);}`,
        `#${MENU_ID}:focus{outline:none;}`,
        `#${MENU_ID}:focus-visible{outline:2px solid var(--ag-accent,#338ced);outline-offset:-1px;}`,
        `#${MENU_ID}[hidden]{display:none !important;}`,
        `#${MENU_ID} .ag-tb-item{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:none;border-radius:7px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;white-space:nowrap;transition:transform 120ms cubic-bezier(0.22,1,0.36,1),background-color 120ms ease;}`,
        `#${MENU_ID} .ag-tb-item:hover:not(:disabled){background:rgba(128,128,128,0.18);}`,
        `#${MENU_ID} .ag-tb-item:active:not(:disabled){transform:scale(0.97);}`,
        `#${MENU_ID} .ag-tb-item:focus-visible:not(:disabled){background:rgba(128,128,128,0.18);outline:2px solid var(--ag-accent,#338ced);outline-offset:-2px;}`,
        `#${MENU_ID} .ag-tb-item:disabled{opacity:0.45;cursor:not-allowed;}`,
        `#${MENU_ID} .ag-tb-hint{padding:4px 10px 6px;font-size:11px;opacity:0.68;max-width:240px;white-space:normal;line-height:1.35;}`,
        `#${TOAST_ID}{position:fixed;right:20px;bottom:24px;z-index:2147483641;-webkit-app-region:no-drag;app-region:no-drag;display:flex;align-items:center;gap:10px;max-width:420px;padding:10px 14px;border-radius:10px;border:1px solid var(--ag-host-border,rgba(255,255,255,0.14));background:color-mix(in srgb,var(--ag-panel-elevated,var(--ag-host-surface-elevated,var(--ag-host-card,#181a20))) 96%,transparent);color:var(--ag-host-fg,#f4f4f5);box-shadow:0 12px 30px rgba(0,0,0,0.38);font-size: 12.5px; line-height: 1.4; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);will-change:transform,opacity;transition:opacity 150ms ease,transform 170ms cubic-bezier(0.22,1,0.36,1);animation:agTbToastIn 170ms cubic-bezier(0.22,1,0.36,1) both;}`,
        `#${TOAST_ID}[data-theme="light"]{background:color-mix(in srgb,var(--ag-panel-elevated,var(--ag-host-surface-elevated,var(--ag-host-card,#ffffff))) 98%,transparent);color:var(--ag-host-fg,#18181b);border-color:var(--ag-host-border,rgba(15,23,42,0.14));box-shadow:0 12px 30px rgba(15,23,42,0.16);}`,
        `#${TOAST_ID}[hidden]{display:none !important;}`,
        `#${TOAST_ID} .ag-tb-toast-btn{padding:4px 10px;border-radius:6px;border:1px solid rgba(128,128,128,0.35);background:rgba(59,130,246,0.18);color:inherit;font: 400 12px/1.2 inherit;cursor:pointer;white-space:nowrap;transition:transform 120ms cubic-bezier(0.22,1,0.36,1),background-color 120ms ease;}`,
        `#${TOAST_ID} .ag-tb-toast-btn:active{transform:scale(0.96);}`,
        `#${TOAST_ID} .ag-tb-toast-btn:focus-visible,#${TOAST_ID} .ag-tb-toast-close:focus-visible{outline:2px solid var(--ag-accent,#338ced);outline-offset:1px;}`,
        `#${TOAST_ID} .ag-tb-toast-close{border:none;background:transparent;color:inherit;opacity:0.65;cursor:pointer;padding:2px 4px;font-size:14px;line-height:1;transition:opacity 120ms ease,transform 120ms ease;}`,
        `#${TOAST_ID} .ag-tb-toast-close:hover{opacity:1;}`,
        `#${TOAST_ID} .ag-tb-toast-close:active{transform:scale(0.9);}`,
        `@media (prefers-reduced-motion: reduce){[${MORE_BTN_ATTR}="true"],#${MENU_ID},#${TOAST_ID},#${MENU_ID} .ag-tb-item,#${TOAST_ID} .ag-tb-toast-btn,#${TOAST_ID} .ag-tb-toast-close{transition:none !important;}[${MORE_BTN_ATTR}="true"]:active,#${MENU_ID} .ag-tb-item:active,#${TOAST_ID} .ag-tb-toast-btn:active,#${TOAST_ID} .ag-tb-toast-close:active{transform:none !important;}#${MENU_ID},#${TOAST_ID}{animation:none !important;will-change:auto;}}`
      ].join('\n');
      doc.head.appendChild(st);
    }

    function hideToast() {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (toastEl) toastEl.hidden = true;
    }

    function showToast(message, opts = {}) {
      if (!doc || !doc.body) return;
      ensureStyles();
      if (!toastEl || !toastEl.isConnected) {
        toastEl = doc.getElementById?.(TOAST_ID) || doc.createElement('div');
        toastEl.id = TOAST_ID;
        toastEl.setAttribute('data-ag-ws-owned', 'true');
        toastEl.setAttribute('data-ag-plugin-i18n', 'true');
        toastEl.classList?.add?.('ag-i18n-skip-editor-instance');
        toastEl.setAttribute('role', 'status');
        if (!toastEl.parentElement) doc.body.appendChild(toastEl);
      }
      toastEl.setAttribute('data-theme', isLightTheme() ? 'light' : 'dark');
      toastEl.textContent = '';
      const msgSpan = doc.createElement('span');
      msgSpan.textContent = String(message || '');
      toastEl.appendChild(msgSpan);

      if (opts.actionLabel && typeof opts.onAction === 'function') {
        const actBtn = doc.createElement('button');
        actBtn.type = 'button';
        actBtn.className = 'ag-tb-toast-btn';
        actBtn.setAttribute('data-ag-turn-branch-open-created', 'true');
        actBtn.textContent = opts.actionLabel;
        actBtn.addEventListener('click', (ev) => {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          void opts.onAction();
        });
        toastEl.appendChild(actBtn);
      }

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-tb-toast-close';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => hideToast());
      toastEl.appendChild(closeBtn);
      toastEl.hidden = false;

      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      const duration = opts.durationMs !== undefined ? Number(opts.durationMs) : 4500;
      if (duration > 0) {
        toastTimer = setTimeout(() => {
          toastTimer = null;
          if (toastEl) toastEl.hidden = true;
        }, duration);
      }
    }

    function closeMenu(opts = {}) {
      const prevAnchor = activeMenuAnchor;
      if (prevAnchor) {
        prevAnchor.setAttribute('aria-expanded', 'false');
      }
      activeMenuAnchor = null;
      activeMenuToolbar = null;
      if (menuEl) {
        menuEl.hidden = true;
        menuEl.textContent = '';
      }
      if (opts.restoreFocus && prevAnchor && prevAnchor.isConnected !== false) {
        try { prevAnchor.focus?.(); } catch { }
      }
    }

    async function openExistingFork(record) {
      if (!record || !record.newCascadeId) return { ok: false, error: 'no_record' };
      const router = findHostRouter(record.toolbarEl, doc);
      const navOpts = {
        sourceCascadeId: record.sourceCascadeId,
        newCascadeId: record.newCascadeId,
        newProjectId: record.newProjectId,
        parseLayout,
        sameRouteId,
        pathname: win?.location?.pathname
      };
      const navRes = await navigateToForkedConversation(router, navOpts);
      if (navRes.ok) {
        pendingNavRecord = null;
        hideToast();
        return navRes;
      }
      const locProtocol = String(win?.location?.protocol || '').toLowerCase();
      const canUseLocationAssign = locProtocol === 'http:' || locProtocol === 'https:';
      if (canUseLocationAssign && win?.location && typeof win.location.assign === 'function') {
        try {
          const fallbackTarget = resolveForkRouteTarget(navOpts);
          const resolvedInSplit = typeof navRes.inSplit === 'boolean' ? navRes.inSplit : fallbackTarget.inSplit;
          const resolvedParam = navRes.targetParam || fallbackTarget.targetParam || record.newCascadeId;
          const targetUrl = buildForkFallbackUrl(
            {
              newCascadeId: record.newCascadeId,
              newProjectId: record.newProjectId,
              inSplit: resolvedInSplit,
              targetParam: resolvedParam
            },
            win.location.search
          );
          win.location.assign(targetUrl);
          pendingNavRecord = null;
          hideToast();
          return { ok: true, viaLocationAssign: true, inSplit: resolvedInSplit, targetParam: resolvedParam, url: targetUrl };
        } catch { }
      }
      return navRes;
    }

    async function executeBranchForToolbar(tb) {
      if (disposed || !tb) return { ok: false, skipped: true };
      if (inFlight) {
        showToast(tFn('turnBranch.busy'), { durationMs: 2200 });
        return { ok: false, busy: true };
      }

      const target = resolveTurnTargetFromToolbar(tb, { resolvePaneSessionId });
      if (!target.ok) {
        const err = new Error('');
        err.code = target.code;
        const msg = describeForkFailure(err, tFn);
        showToast(msg, { durationMs: 4500 });
        return { ok: false, error: msg, code: target.code };
      }

      const service = findHostService(tb, doc);
      if (!service || typeof service.forkConversation !== 'function') {
        const msg = tFn('turnBranch.errUnsupported', { reason: 'forkConversation service unavailable' });
        showToast(msg, { durationMs: 5000 });
        return { ok: false, error: msg, code: 'service_unavailable' };
      }

      if (
        pendingNavRecord
        && pendingNavRecord.sourceCascadeId === target.sourceCascadeId
        && pendingNavRecord.selectedStepIndex === target.lastStepIndex
        && pendingNavRecord.newCascadeId
      ) {
        return openExistingFork(pendingNavRecord);
      }

      const startSnap = readCurrentRouteSnapshot();
      if (startSnap.href) {
        lastKnownRouteSnap = startSnap;
        lastKnownHref = startSnap.href;
      }
      const startEpoch = routeEpoch;

      inFlight = true;
      showToast(tFn('turnBranch.creating'), { durationMs: 0 });
      try {
        const point = await resolveSafeForkStepIndex(service, target);
        if (disposed) return { ok: false, skipped: true, disposed: true };
        const requestPayload = {
          sourceCascadeId: target.sourceCascadeId,
          forkAtStepIndex: point.forkAtStepIndex,
          targetForkWorkspace: 1
        };
        const response = await service.forkConversation(requestPayload);
        if (disposed) return { ok: false, skipped: true, disposed: true };
        const newCascadeId = String(response?.newCascadeId || '').trim();
        const newProjectId = String(response?.newProjectId || '').trim();
        if (!newCascadeId) {
          throw new Error('The server returned no conversation to fork into.');
        }

        const resultRecord = {
          ok: true,
          sourceCascadeId: target.sourceCascadeId,
          newCascadeId,
          newProjectId,
          selectedStepIndex: target.lastStepIndex,
          requestedStepIndex: point.forkAtStepIndex,
          forkedAtStepIndex: response?.forkedAtStepIndex ?? null,
          isLatest: target.isLatest,
          warnings: Array.isArray(response?.warnings) ? response.warnings : [],
          pointSource: point.source,
          toolbarEl: tb
        };
        lastForkResult = resultRecord;

        checkRouteChangedAndDiscard();
        const curSnap = readCurrentRouteSnapshot();
        const curRouteProbe = resolveForkRouteTarget({
          sourceCascadeId: target.sourceCascadeId,
          newCascadeId,
          newProjectId,
          parseLayout,
          sameRouteId,
          pathname: curSnap.pathname,
          href: curSnap.href
        });
        const sourceStillInSplit = curRouteProbe.inSplit;
        const focusOnlyShiftInSplit = sourceStillInSplit && isFocusOnlySplitRouteChange(startSnap, curSnap);
        if (routeEpoch !== startEpoch && !focusOnlyShiftInSplit) {
          resultRecord.navigated = false;
          resultRecord.deferredByRouteChange = true;
          pendingNavRecord = resultRecord;
          const deferredMsg = resultRecord.warnings.length > 0
            ? tFn('turnBranch.createdWithWarning', { warning: resultRecord.warnings.join(' ') })
            : (typeof rootScope?.__AG_TR__ === 'function'
              ? rootScope.__AG_TR__(null, '新分支聊天已创建', '新分支聊天已建立', 'New branched chat created')
              : tFn('turnBranch.openCreated'));
          showToast(deferredMsg, {
            durationMs: 0,
            actionLabel: tFn('turnBranch.openCreated'),
            onAction: () => openExistingFork(resultRecord)
          });
          return resultRecord;
        }

        const curFocusedId = curSnap.focusedId;
        const preserveFocusedId = (
          sourceStillInSplit
          && curFocusedId
          && !sameId(curFocusedId, target.sourceCascadeId)
          && curRouteProbe.panes.some((p) => sameId(p, curFocusedId))
        ) ? curFocusedId : '';

        const router = findHostRouter(tb, doc);
        const navRes = await navigateToForkedConversation(router, {
          sourceCascadeId: target.sourceCascadeId,
          newCascadeId,
          newProjectId,
          preserveFocusedId,
          parseLayout,
          sameRouteId,
          pathname: curSnap.pathname,
          href: curSnap.href
        });
        if (disposed) return { ok: false, skipped: true, disposed: true };
        resultRecord.navigated = Boolean(navRes.ok);
        resultRecord.navDetail = navRes;

        if (!navRes.ok) {
          pendingNavRecord = resultRecord;
          showToast(tFn('turnBranch.navFailed'), {
            durationMs: 0,
            actionLabel: tFn('turnBranch.openCreated'),
            onAction: () => openExistingFork(resultRecord)
          });
          return resultRecord;
        }

        pendingNavRecord = null;
        if (resultRecord.warnings.length > 0) {
          showToast(tFn('turnBranch.createdWithWarning', { warning: resultRecord.warnings.join(' ') }), { durationMs: 5000 });
        } else {
          hideToast();
        }
        return resultRecord;
      } catch (err) {
        if (disposed) return { ok: false, skipped: true, disposed: true };
        const msg = describeForkFailure(err, tFn);
        showToast(msg, { durationMs: 5500 });
        return { ok: false, error: msg, code: err?.code || 'fork_failed' };
      } finally {
        inFlight = false;
      }
    }

    function openMenuForButton(btn, tb) {
      if (!doc || !doc.body || !btn || !tb) return;
      ensureStyles();
      if (activeMenuAnchor === btn && menuEl && !menuEl.hidden) {
        closeMenu({ restoreFocus: false });
        return;
      }
      closeMenu({ restoreFocus: false });

      if (!menuEl || !menuEl.isConnected) {
        menuEl = doc.getElementById?.(MENU_ID) || doc.createElement('div');
        menuEl.id = MENU_ID;
        menuEl.setAttribute('role', 'menu');
        menuEl.tabIndex = -1;
        menuEl.setAttribute('tabindex', '-1');
        menuEl.setAttribute('data-ag-ws-owned', 'true');
        menuEl.setAttribute('data-ag-plugin-i18n', 'true');
        menuEl.classList?.add?.('ag-i18n-skip-editor-instance');
        if (!menuEl.parentElement) doc.body.appendChild(menuEl);
      } else {
        menuEl.tabIndex = -1;
        menuEl.setAttribute('tabindex', '-1');
      }

      const target = resolveTurnTargetFromToolbar(tb, { resolvePaneSessionId });
      const canBranch = Boolean(target.ok) && !inFlight;
      const disabledReason = inFlight
        ? tFn('turnBranch.busy')
        : (!target.ok ? describeForkFailure({ code: target.code }, tFn) : '');

      menuEl.setAttribute('data-theme', isLightTheme() ? 'light' : 'dark');
      menuEl.textContent = '';

      const itemBtn = doc.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = 'ag-tb-item';
      itemBtn.setAttribute('role', 'menuitem');
      itemBtn.setAttribute('data-ag-turn-branch-action', 'branch');
      itemBtn.disabled = !canBranch;
      itemBtn.appendChild(createBranchIconEl(doc));
      const labelSpan = doc.createElement('span');
      labelSpan.textContent = String(tFn('turnBranch.actionLabel') || '');
      itemBtn.appendChild(labelSpan);
      itemBtn.addEventListener('click', (ev) => {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (itemBtn.disabled) return;
        const targetTb = activeMenuToolbar || tb;
        closeMenu({ restoreFocus: false });
        void executeBranchForToolbar(targetTb);
      });
      menuEl.appendChild(itemBtn);

      if (!canBranch && disabledReason) {
        const hint = doc.createElement('div');
        hint.className = 'ag-tb-hint';
        hint.textContent = disabledReason;
        menuEl.appendChild(hint);
      }

      menuEl.hidden = false;
      const rect = btn.getBoundingClientRect?.() || { left: 16, top: 16, bottom: 44, right: 44 };
      const vw = Math.max(200, Number(win?.innerWidth || 1280));
      const vh = Math.max(120, Number(win?.innerHeight || 720));
      const pad = 8;
      const menuW = Math.min(vw - pad * 2, Math.max(180, Number(menuEl.offsetWidth || 180)));
      const menuH = Math.min(vh - pad * 2, Math.max(44, Number(menuEl.offsetHeight || 44)));
      let boundLeft = pad;
      let boundRight = vw - pad;
      const paneCandidates = [
        tb.closest?.('[data-testid="conversation-view"]'),
        tb.closest?.('[data-pane-id]'),
        tb.closest?.('[data-testid="chat-pane"]'),
        btn.closest?.('[data-testid="conversation-view"]'),
        btn.closest?.('[data-pane-id]')
      ].filter(Boolean);
      for (let i = 0; i < paneCandidates.length; i += 1) {
        const paneEl = paneCandidates[i];
        const pr = paneEl.getBoundingClientRect?.();
        if (pr && Number.isFinite(Number(pr.left)) && Number.isFinite(Number(pr.right))) {
          const paneW = Number(pr.right) - Number(pr.left);
          if (paneW >= 160) {
            boundLeft = Math.max(pad, Number(pr.left) + pad);
            boundRight = Math.min(vw - pad, Number(pr.right) - pad);
            break;
          }
        }
      }
      const maxLeft = Math.max(pad, boundRight - menuW);
      const minLeft = Math.min(boundLeft, maxLeft);
      const left = Math.max(minLeft, Math.min(Number(rect.left || 0), maxLeft));
      const spaceBelow = vh - Number(rect.bottom || 0) - pad;
      const spaceAbove = Number(rect.top || 0) - pad;
      const openAbove = spaceBelow < menuH + 6 && spaceAbove > spaceBelow;
      const rawTop = openAbove ? (Number(rect.top || 0) - menuH - 6) : (Number(rect.bottom || 0) + 6);
      const top = Math.max(pad, Math.min(rawTop, Math.max(pad, vh - menuH - pad)));
      menuEl.setAttribute('data-placement', openAbove ? 'top' : 'bottom');
      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(top)}px`;

      btn.setAttribute('aria-expanded', 'true');
      activeMenuAnchor = btn;
      activeMenuToolbar = tb;
      menuOpenedAtMs = Date.now();
      const focusTarget = itemBtn.disabled ? menuEl : itemBtn;
      try { focusTarget.focus?.({ preventScroll: true }); } catch {
        try { focusTarget.focus?.(); } catch { }
      }
    }

    function ensureButtonOnToolbar(tb) {
      if (!tb || tb.isConnected === false) return null;
      const row = tb.firstElementChild || tb;
      const rowChildCount = Number(row.children?.length || 0);
      const readyState = getToolbarReadyState(tb);
      const label = tFn('turnBranch.moreLabel');

      if (readyState === 'mounted') {
        const cachedBtn = tb.__agTurnMoreBtn;
        const cachedContainer = tb.__agTurnBtnContainer;
        const containerCount = Number(cachedContainer?.children?.length || 0);
        if (
          cachedBtn
          && cachedBtn.isConnected !== false
          && tb.__agTurnRowRef === row
          && tb.__agTurnRowChildCount === rowChildCount
          && tb.__agTurnContainerChildCount === containerCount
        ) {
          if (tb.__agTurnLabel !== label) {
            cachedBtn.setAttribute('aria-label', label);
            cachedBtn.title = label;
            tb.__agTurnLabel = label;
          }
          return cachedBtn;
        }
      } else if (readyState === 'native' && tb.__agTurnRowRef === row && tb.__agTurnRowChildCount === rowChildCount) {
        return null;
      }

      const copyBtn = row.querySelector?.('button[data-agy-original-aria-label="Copy"], button[data-agy-original-aria-label="Copied"], button[aria-label="Copy"], button[aria-label="Copied"], button[aria-label="复制"], button[aria-label="已复制"], button[aria-label="複製"], button.agy-button-icon:not([data-ag-turn-ctx-btn]):not([data-ag-turn-more-btn])') || null;
      const hasFiber = Boolean(getReactFiber(tb));
      if (!copyBtn && !hasFiber) return null;
      const btnContainer = (copyBtn && copyBtn.parentElement && row.contains?.(copyBtn.parentElement)) ? copyBtn.parentElement : row;

      const existing = (tb.__agTurnMoreBtn && tb.__agTurnMoreBtn.isConnected !== false)
        ? tb.__agTurnMoreBtn
        : (tb.querySelector?.(`[${MORE_BTN_ATTR}="true"]`) || row.querySelector?.(`[${MORE_BTN_ATTR}="true"]`) || null);
      const { hasNativeFork } = hasNativeTurnForkOrMore(tb);
      if (hasNativeFork) {
        if (existing) existing.remove?.();
        tb.__agTurnMoreBtn = null;
        tb.__agTurnBtnContainer = null;
        tb.__agTurnRowRef = row;
        tb.__agTurnRowChildCount = Number(row.children?.length || 0);
        tb.__agTurnContainerChildCount = 0;
        setToolbarReadyState(tb, 'native');
        return null;
      }

      let btn = existing;
      if (!btn) {
        ensureStyles();
        btn = doc.createElement('button');
        btn.type = 'button';
        btn.setAttribute(MORE_BTN_ATTR, 'true');
        btn.setAttribute('data-ag-ws-owned', 'true');
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        if (copyBtn && copyBtn.className) {
          btn.className = copyBtn.className;
          btn.classList.add('ag-cm-turn-more-btn');
        } else {
          btn.className = 'ag-cm-turn-more-btn';
        }
        btn.innerHTML = MORE_SVG;
        btnContainer.appendChild?.(btn);
      }

      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
      btn.__agTurnToolbar = tb;
      tb.__agTurnMoreBtn = btn;
      tb.__agTurnBtnContainer = btnContainer;
      tb.__agTurnRowRef = row;
      tb.__agTurnRowChildCount = Number(row.children?.length || 0);
      tb.__agTurnContainerChildCount = Number(btnContainer.children?.length || 0);
      tb.__agTurnLabel = label;
      setToolbarReadyState(tb, 'mounted');
      return btn;
    }

    function syncToolbarCandidates(candidates) {
      if (disposed || !Array.isArray(candidates) || candidates.length === 0) return 0;
      let mounted = 0;
      for (let i = 0; i < candidates.length; i++) {
        const tb = candidates[i];
        if (!tb || tb.isConnected === false) continue;
        if (tb.__agTurnSideQuestion === true) continue;
        if (
          tb.getAttribute?.('data-side-question') === 'true'
          || tb.closest?.(SIDE_QUESTION_SEL)
        ) {
          tb.__agTurnSideQuestion = true;
          continue;
        }
        if (ensureButtonOnToolbar(tb)) mounted += 1;
      }
      if (activeMenuAnchor && activeMenuAnchor.isConnected === false) {
        closeMenu({ restoreFocus: false });
      }
      return mounted;
    }

    const NON_TOOLBAR_INLINE_OR_LEAF_TAGS = new Set([
      'SPAN', 'CODE', 'PRE', 'P', 'BR', 'WBR', 'HR',
      'STRONG', 'EM', 'B', 'I', 'U', 'S', 'DEL', 'INS',
      'SMALL', 'SUB', 'SUP', 'MARK', 'KBD', 'SAMP', 'VAR',
      'ABBR', 'CITE', 'DFN', 'Q', 'TIME', 'IMG',
      'SVG', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON', 'G', 'DEFS', 'USE',
      'STYLE', 'SCRIPT', 'LINK', 'META'
    ]);

    function isToolbarElement(node) {
      if (!node || node.nodeType !== 1) return false;
      if (typeof node.getAttribute === 'function') {
        return node.getAttribute('data-testid') === 'cascade-system-message-toolbar';
      }
      return Boolean(node.matches?.(TOOLBAR_SEL));
    }

    function isCodeBlockSubtreeNode(node) {
      if (!node) return false;
      let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
      let hops = 0;
      while (cur && hops < 24) {
        if (cur.nodeType === 1) {
          const tag = String(cur.tagName || '').toUpperCase();
          if (tag === 'BODY' || tag === 'HTML') return false;
          if (isToolbarElement(cur)) return false;
          if (tag === 'PRE' || tag === 'CODE') return true;
        }
        cur = cur.parentElement || cur.parentNode;
        hops += 1;
      }
      return false;
    }

    function isPluginOwnedElementSelf(el) {
      if (!el || el.nodeType !== 1) return false;
      const id = el.id;
      if (id && (
        PLUGIN_OWNED_ROOT_IDS.has(id)
        || id.startsWith('ag-sidebar-account-')
        || id.startsWith('ag-sidebar-quota-')
        || id.startsWith('ag-cm-host-')
      )) {
        return true;
      }
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-ag-ws-owned') === 'true') return true;
        const meterUi = el.getAttribute('data-ag-meter-ui');
        if (meterUi !== null && meterUi !== undefined && meterUi !== 'false') return true;
        const pluginI18n = el.getAttribute('data-ag-plugin-i18n');
        if (pluginI18n !== null && pluginI18n !== undefined && pluginI18n !== 'false') return true;
      }
      return false;
    }

    function findEnclosingToolbarFast(node) {
      if (!node) return null;
      let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
      let hops = 0;
      while (cur && hops < 16) {
        if (cur.nodeType === 1) {
          const tag = String(cur.tagName || '').toUpperCase();
          if (tag === 'BODY' || tag === 'HTML' || tag === 'PRE' || tag === 'CODE') return null;
          if (isToolbarElement(cur)) return cur;
        }
        cur = cur.parentElement || cur.parentNode;
        hops += 1;
      }
      if (cur && node.nodeType === 1 && typeof node.closest === 'function') {
        return node.closest(TOOLBAR_SEL) || null;
      }
      return null;
    }

    function hasZeroElementChildren(node) {
      if (!node || node.nodeType !== 1) return false;
      if (typeof node.childElementCount === 'number') return node.childElementCount === 0;
      const ch = node.children;
      if (Array.isArray(ch) || (ch && typeof ch.length === 'number')) return ch.length === 0;
      if ('firstElementChild' in node) return !node.firstElementChild;
      return false;
    }

    function shouldSkipNonToolbarMutationNode(node, assumeOutsideToolbar, assumeOutsideCodeBlock) {
      if (!node || node.nodeType !== 1) return true;
      if (isToolbarElement(node)) return false;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'PRE' || tag === 'CODE') return true;
      if (!assumeOutsideCodeBlock && isCodeBlockSubtreeNode(node)) return true;
      if (!assumeOutsideToolbar && findEnclosingToolbarFast(node)) return false;
      if (hasZeroElementChildren(node)) return true;
      if (NON_TOOLBAR_INLINE_OR_LEAF_TAGS.has(tag)) {
        const ch = node.children;
        if (ch && typeof ch.length === 'number' && ch.length <= 16) {
          for (let i = 0; i < ch.length; i += 1) {
            const child = ch[i];
            if (!child || isToolbarElement(child) || !hasZeroElementChildren(child)) {
              return false;
            }
          }
          return true;
        }
      }
      return false;
    }

    function collectToolbarsInSubtree(node, outSet) {
      if (!node || node.nodeType !== 1 || node.isConnected === false) return;
      if (isPluginOwnedSubtreeNode(node)) return;
      if (isToolbarElement(node)) {
        outSet.add(node);
        return;
      }
      if (isCodeBlockSubtreeNode(node)) return;
      const ancestorTb = findEnclosingToolbarFast(node);
      if (ancestorTb) {
        outSet.add(ancestorTb);
        return;
      }
      if (shouldSkipNonToolbarMutationNode(node, true, true)) return;
      if (typeof node.querySelectorAll === 'function') {
        const nested = node.querySelectorAll(TOOLBAR_SEL);
        for (let i = 0; i < nested.length; i++) outSet.add(nested[i]);
      }
    }

    function syncToolbars(rootOrCandidates) {
      if (disposed || !doc) return 0;
      if (Array.isArray(rootOrCandidates)) {
        return syncToolbarCandidates(rootOrCandidates);
      }
      const scope = (rootOrCandidates && typeof rootOrCandidates.querySelectorAll === 'function')
        ? rootOrCandidates
        : doc;
      if (typeof scope.querySelectorAll !== 'function') return 0;
      const allTbs = Array.from(scope.querySelectorAll(TOOLBAR_SEL) || []);
      return syncToolbarCandidates(allTbs);
    }

    function flushScheduledSync() {
      syncRafHandle = null;
      if (disposed) {
        pendingFullSync = false;
        pendingWhileHidden = false;
        pendingDirtyNodes.clear();
        pendingToolbarQueue.length = 0;
        pendingToolbarSet.clear();
        return;
      }
      if (isDocHidden()) {
        if (pendingFullSync || pendingDirtyNodes.size > 0 || pendingToolbarQueue.length > 0) {
          pendingWhileHidden = true;
        }
        return;
      }
      if (checkRouteChangedAndDiscard()) return;

      pendingWhileHidden = false;
      const sliceStart = nowPerfMs();
      const epochAtStart = routeEpoch;

      if (pendingFullSync) {
        pendingFullSync = false;
        pendingDirtyNodes.clear();
        const allTbs = typeof doc?.querySelectorAll === 'function'
          ? Array.from(doc.querySelectorAll(TOOLBAR_SEL) || [])
          : [];
        for (let i = 0; i < allTbs.length; i += 1) {
          enqueueToolbarForSlice(allTbs[i]);
        }
      }

      if (pendingDirtyNodes.size > 0 && (nowPerfMs() - sliceStart) < SLICE_BUDGET_MS) {
        const extracted = new Set();
        for (const node of pendingDirtyNodes) {
          pendingDirtyNodes.delete(node);
          if (node && node.isConnected !== false) {
            collectToolbarsInSubtree(node, extracted);
          }
          if ((nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
        }
        for (const tb of extracted) {
          enqueueToolbarForSlice(tb);
        }
      }

      if (routeEpoch !== epochAtStart || checkRouteChangedAndDiscard()) return;

      let processedAny = false;
      let processedCount = 0;
      while (pendingToolbarQueue.length > 0) {
        const tb = pendingToolbarQueue.shift();
        pendingToolbarSet.delete(tb);
        if (tb && tb.isConnected !== false && tb.__agTurnSideQuestion !== true) {
          if (tb.getAttribute?.('data-side-question') === 'true' || tb.closest?.(SIDE_QUESTION_SEL)) {
            tb.__agTurnSideQuestion = true;
          } else {
            ensureButtonOnToolbar(tb);
            processedAny = true;
            processedCount += 1;
          }
        }
        if (processedCount >= 32 && (nowPerfMs() - sliceStart) >= SLICE_BUDGET_MS) break;
      }

      if (activeMenuAnchor && activeMenuAnchor.isConnected === false) {
        closeMenu({ restoreFocus: false });
      }

      if (routeEpoch !== epochAtStart || checkRouteChangedAndDiscard()) return;
      if (pendingFullSync || pendingDirtyNodes.size > 0 || pendingToolbarQueue.length > 0) {
        if (!syncRafHandle) {
          syncRafHandle = scheduleFrame(flushScheduledSync);
        }
      } else if (!processedAny && activeMenuAnchor && activeMenuAnchor.isConnected === false) {
        closeMenu({ restoreFocus: false });
      }
    }

    function scheduleSyncToolbars(dirtyNodes) {
      if (disposed) return;
      if (!dirtyNodes) {
        pendingFullSync = true;
      } else {
        const list = Array.isArray(dirtyNodes) ? dirtyNodes : [dirtyNodes];
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (!n || n.nodeType !== 1 || isPluginOwnedSubtreeNode(n)) continue;
          if (isToolbarElement(n)) {
            if (getToolbarReadyState(n) === 'mounted' && n.__agTurnMoreBtn?.isConnected !== false) continue;
            enqueueToolbarForSlice(n);
            continue;
          }
          if (isCodeBlockSubtreeNode(n)) continue;
          const enclosingTb = findEnclosingToolbarFast(n);
          if (enclosingTb) {
            enqueueToolbarForSlice(enclosingTb);
            continue;
          }
          if (shouldSkipNonToolbarMutationNode(n, true, true)) continue;
          if (pendingDirtyNodes.size < MAX_PENDING_DIRTY_NODES) {
            pendingDirtyNodes.add(n);
          } else {
            pendingFullSync = true;
          }
        }
        if (pendingDirtyNodes.size === 0 && pendingToolbarQueue.length === 0 && !pendingFullSync) return;
      }
      if (isDocHidden()) {
        if (syncRafHandle) {
          cancelFrame(syncRafHandle);
          syncRafHandle = null;
        }
        pendingWhileHidden = true;
        return;
      }
      if (syncRafHandle) return;
      syncRafHandle = scheduleFrame(flushScheduledSync);
    }

    function observe(rootContainer) {
      if (disposed) return null;
      if (domObserver) {
        try { domObserver.disconnect(); } catch { }
        domObserver = null;
      }
      const targetRoot = rootContainer || doc?.body || doc?.documentElement;
      if (!targetRoot || typeof win?.MutationObserver !== 'function') return null;
      lastKnownRouteSnap = readCurrentRouteSnapshot();
      lastKnownHref = lastKnownRouteSnap.href;
      domObserver = new win.MutationObserver((records) => {
        if (disposed || !Array.isArray(records) || records.length === 0) return;
        if (checkRouteChangedAndDiscard()) return;
        let dirtyCount = 0;
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (rec.type !== 'childList') continue;
          const target = rec.target;
          if (isPluginOwnedSubtreeNode(target) || isCodeBlockSubtreeNode(target)) continue;
          const targetToolbar = (target && target.nodeType === 1) ? findEnclosingToolbarFast(target) : null;
          if (targetToolbar) {
            const addedInTb = rec.addedNodes || [];
            let hasNonPluginChange = Boolean(rec.removedNodes && rec.removedNodes.length > 0);
            if (!hasNonPluginChange) {
              for (let j = 0; j < addedInTb.length; j++) {
                const an = addedInTb[j];
                if (an && an.nodeType === 1 && !isPluginOwnedElementSelf(an)) {
                  hasNonPluginChange = true;
                  break;
                }
              }
            }
            if (hasNonPluginChange) {
              enqueueToolbarForSlice(targetToolbar);
              dirtyCount += 1;
            }
            continue;
          }
          if (pendingFullSync) continue;
          const added = rec.addedNodes || [];
          for (let j = 0; j < added.length; j++) {
            const an = added[j];
            if (!an || an.nodeType !== 1) continue;
            if (isPluginOwnedElementSelf(an)) continue;
            if (isToolbarElement(an)) {
              if (getToolbarReadyState(an) === 'mounted' && an.__agTurnMoreBtn?.isConnected !== false) continue;
              enqueueToolbarForSlice(an);
              dirtyCount += 1;
              continue;
            }
            if (shouldSkipNonToolbarMutationNode(an, true, true)) continue;
            if (pendingDirtyNodes.size < MAX_PENDING_DIRTY_NODES) {
              pendingDirtyNodes.add(an);
              dirtyCount += 1;
            } else {
              pendingFullSync = true;
              dirtyCount += 1;
              break;
            }
          }
        }
        if (dirtyCount > 0) {
          if (isDocHidden()) {
            if (syncRafHandle) {
              cancelFrame(syncRafHandle);
              syncRafHandle = null;
            }
            pendingWhileHidden = true;
            return;
          }
          if (!syncRafHandle) {
            syncRafHandle = scheduleFrame(flushScheduledSync);
          }
        }
      });
      try {
        domObserver.observe(targetRoot, { childList: true, subtree: true });
      } catch {
        domObserver = null;
      }
      return domObserver;
    }

    function bindGlobalListeners() {
      if (listenersBound) return;
      const canBindDoc = Boolean(doc && typeof doc.addEventListener === 'function');
      const canBindWin = Boolean(win && typeof win.addEventListener === 'function');
      if (!canBindDoc && !canBindWin) return;
      listenersBound = true;
      const onClick = (ev) => {
        if (disposed) return;
        const moreBtn = ev.target?.closest?.(`[${MORE_BTN_ATTR}="true"]`);
        if (moreBtn) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          const tb = moreBtn.__agTurnToolbar || moreBtn.closest?.('[data-testid="cascade-system-message-toolbar"]');
          openMenuForButton(moreBtn, tb);
          return;
        }
        if (menuEl && !menuEl.hidden) {
          const inMenu = ev.target === menuEl || menuEl.contains?.(ev.target);
          if (!inMenu) closeMenu({ restoreFocus: false });
        }
      };
      const onPointerDown = (ev) => {
        if (disposed || !menuEl || menuEl.hidden) return;
        const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : null;
        const target = ev?.target;
        const inMenu = (path && path.includes(menuEl)) || target === menuEl || Boolean(menuEl.contains?.(target));
        if (inMenu) return;
        const onAnchor = Boolean(
          activeMenuAnchor && (
            (path && path.includes(activeMenuAnchor))
            || target === activeMenuAnchor
            || activeMenuAnchor.contains?.(target)
          )
        );
        if (onAnchor) return;
        closeMenu({ restoreFocus: false });
      };
      const onKeyDown = (ev) => {
        if (disposed || !ev) return;
        if (ev.isComposing || ev.keyCode === 229) return;
        if ((ev.key === 'Escape' || ev.key === 'Tab') && menuEl && !menuEl.hidden) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeMenu({ restoreFocus: true });
          return;
        }
        const moreBtn = ev.target?.closest?.(`[${MORE_BTN_ATTR}="true"]`);
        if (moreBtn && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowDown')) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          const tb = moreBtn.__agTurnToolbar || moreBtn.closest?.('[data-testid="cascade-system-message-toolbar"]');
          openMenuForButton(moreBtn, tb);
        }
      };
      const onContextMenu = (ev) => {
        if (disposed || !menuEl || menuEl.hidden) return;
        const target = ev?.target;
        const inMenu = target === menuEl || Boolean(menuEl.contains?.(target));
        if (!inMenu) closeMenu({ restoreFocus: false });
      };
      const onVisibilityChange = () => {
        if (disposed) return;
        if (isDocHidden()) {
          if (syncRafHandle) {
            cancelFrame(syncRafHandle);
            syncRafHandle = null;
          }
          if (pendingFullSync || pendingDirtyNodes.size > 0 || pendingToolbarQueue.length > 0) {
            pendingWhileHidden = true;
          }
          return;
        }
        if (pendingWhileHidden || pendingFullSync || pendingDirtyNodes.size > 0 || pendingToolbarQueue.length > 0) {
          pendingWhileHidden = false;
          if (!syncRafHandle) {
            syncRafHandle = scheduleFrame(flushScheduledSync);
          }
        }
      };
      const onScrollOrResize = (ev) => {
        if (ev && ev.type === 'resize') {
          onVisibilityChange();
        }
        if (!menuEl || menuEl.hidden) return;
        if (ev && ev.type === 'scroll') {
          if (Date.now() - menuOpenedAtMs < 240) return;
          if (ev.target === menuEl || menuEl.contains?.(ev.target)) return;
        }
        closeMenu({ restoreFocus: false });
      };
      if (canBindDoc) {
        doc.addEventListener('pointerdown', onPointerDown, true);
        doc.addEventListener('click', onClick, true);
        doc.addEventListener('contextmenu', onContextMenu, true);
        doc.addEventListener('keydown', onKeyDown, true);
        doc.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
        doc.addEventListener('visibilitychange', onVisibilityChange);
      }
      if (canBindWin) {
        win.addEventListener('resize', onScrollOrResize);
        win.addEventListener('focus', onVisibilityChange);
      }
      disposers.push(() => {
        listenersBound = false;
        if (canBindDoc) {
          doc.removeEventListener?.('pointerdown', onPointerDown, true);
          doc.removeEventListener?.('click', onClick, true);
          doc.removeEventListener?.('contextmenu', onContextMenu, true);
          doc.removeEventListener?.('keydown', onKeyDown, true);
          doc.removeEventListener?.('scroll', onScrollOrResize, { capture: true });
          doc.removeEventListener?.('visibilitychange', onVisibilityChange);
        }
        if (canBindWin) {
          win.removeEventListener?.('resize', onScrollOrResize);
          win.removeEventListener?.('focus', onVisibilityChange);
        }
      });
    }

    bindGlobalListeners();

    function dispose() {
      disposed = true;
      routeEpoch += 1;
      cancelFrame(syncRafHandle);
      syncRafHandle = null;
      pendingFullSync = false;
      pendingWhileHidden = false;
      pendingDirtyNodes.clear();
      pendingToolbarQueue.length = 0;
      pendingToolbarSet.clear();
      try { domObserver?.disconnect?.(); } catch { }
      domObserver = null;
      closeMenu({ restoreFocus: false });
      hideToast();
      for (const fn of disposers) {
        try { fn(); } catch { }
      }
      disposers.length = 0;
      listenersBound = false;
      try { menuEl?.remove?.(); } catch { }
      try { toastEl?.remove?.(); } catch { }
      try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }
      try { doc?.querySelectorAll?.(`[${MORE_BTN_ATTR}="true"]`)?.forEach?.(n => n.remove?.()); } catch { }
      try { doc?.querySelectorAll?.(`[${READY_STATE_ATTR}]`)?.forEach?.(n => n.removeAttribute?.(READY_STATE_ATTR)); } catch { }
    }

    return {
      syncToolbars,
      scheduleSyncToolbars,
      observe,
      mount: observe,
      start: observe,
      notifyRouteChange,
      openMenuForButton,
      closeMenu,
      executeBranchForToolbar,
      openExistingFork,
      getState: () => ({
        inFlight,
        menuOpen: Boolean(menuEl && !menuEl.hidden),
        lastForkResult,
        observerActive: Boolean(domObserver),
        listenersBound,
        pendingDirtyCount: pendingDirtyNodes.size,
        pendingToolbarCount: pendingToolbarQueue.length,
        pendingFullSync,
        pendingWhileHidden,
        routeEpoch,
        pendingNavRecord: pendingNavRecord ? { newCascadeId: pendingNavRecord.newCascadeId, sourceCascadeId: pendingNavRecord.sourceCascadeId } : null
      }),
      dispose
    };
  }

  const exported = {
    MORE_BTN_ATTR,
    MENU_ID,
    TOAST_ID,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    getReactFiber,
    collectReactProviders,
    findHostService,
    findHostRouter,
    extractStepIndex,
    resolveTurnTargetFromToolbar,
    resolveSafeForkStepIndex,
    resolveForkRouteTarget,
    buildForkFallbackUrl,
    navigateToForkedConversation,
    describeForkFailure,
    hasNativeTurnForkOrMore,
    createTurnBranchController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGTurnBranch = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
