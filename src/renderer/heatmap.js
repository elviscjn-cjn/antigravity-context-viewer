  var cumLockedKey = null;
  var cumHoveredKey = null;
  var cumExpandedWeekKey = null;
  var cumLinkedDailyDate = null;
  var _lastCumSummary = null;

  var _compactGeomCache = {
    scrollBoxW: new WeakMap(),
    colsGeom: new WeakMap(),
    nodeRects: new WeakMap(),
    rectEpoch: 0,
    sizeEpoch: 0,
    tipSize: null,
    tipSig: '',
    viewportDirty: true,
    vw: 0,
    vh: 0,
    bound: false
  };

  function invalidateCompactHeatRects() {
    _compactGeomCache.rectEpoch += 1;
  }

  function invalidateCompactHeatGeom() {
    _compactGeomCache.sizeEpoch += 1;
    _compactGeomCache.rectEpoch += 1;
    _compactGeomCache.tipSize = null;
    _compactGeomCache.tipSig = '';
    _compactGeomCache.viewportDirty = true;
  }

  var _compactScrollBoxRo = null;
  var _compactObservedScrollBoxes = new Set();

  function isCompactScrollTargetRelatedToNode(target, node) {
    if (!target || !node) return false;
    if (node.isConnected === false) return false;
    if (target === node) return true;
    const canContains = typeof target.contains === 'function';
    if (canContains) {
      try {
        if (target.contains(node)) return true;
      } catch { }
    }
    let cur = node;
    let depth = 0;
    while (cur && depth < 6 && typeof cur.getRootNode === 'function') {
      depth += 1;
      let host = null;
      try {
        const rootNode = cur.getRootNode();
        host = rootNode && rootNode.host;
      } catch {
        host = null;
      }
      if (!host || host === cur) break;
      if (target === host) return true;
      if (canContains) {
        try {
          if (target.contains(host)) return true;
        } catch { }
      }
      cur = host;
    }
    return false;
  }

  function isCompactHeatScrollRelevant(ev) {
    if (!ev || !ev.target) return true;
    const target = ev.target;
    if (typeof window !== 'undefined' && target === window) return true;
    if (typeof document !== 'undefined' && target === document) return true;
    if (target.nodeType !== 1) return true;
    const scrollBox = typeof el === 'function' ? el('h-scroll-box') : null;
    if (isCompactScrollTargetRelatedToNode(target, scrollBox)) return true;
    const colsBox = typeof el === 'function' ? el('h-grid-cols') : null;
    if (colsBox && colsBox !== scrollBox && isCompactScrollTargetRelatedToNode(target, colsBox)) return true;
    for (const obsNode of _compactObservedScrollBoxes) {
      if (obsNode && obsNode !== scrollBox && isCompactScrollTargetRelatedToNode(target, obsNode)) return true;
    }
    return false;
  }

  function handleCompactHeatScroll(ev) {
    if (!isCompactHeatScrollRelevant(ev)) return;
    invalidateCompactHeatRects();
  }

  function flushCompactHeatPendingIfVisible() {
    const colsBox = typeof el === 'function' ? el('h-grid-cols') : null;
    if (!colsBox || !colsBox._pendingHiddenRender) return;
    if (!isCompactHeatVisible(colsBox)) return;
    colsBox._pendingHiddenRender = false;
    renderHeatmapGrid(false);
  }

  function ensureCompactHeatGeomListeners() {
    if (_compactGeomCache.bound) return;
    _compactGeomCache.bound = true;
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', invalidateCompactHeatGeom, { passive: true });
        window.addEventListener('scroll', handleCompactHeatScroll, { passive: true });
        window.addEventListener('focus', flushCompactHeatPendingIfVisible, { passive: true });
      }
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('scroll', handleCompactHeatScroll, { passive: true, capture: true });
        document.addEventListener('visibilitychange', flushCompactHeatPendingIfVisible, { passive: true });
      }
    } catch { }
  }

  function unobserveCompactScrollBoxNode(node) {
    if (!node) return;
    try {
      if (_compactScrollBoxRo && typeof _compactScrollBoxRo.unobserve === 'function') {
        _compactScrollBoxRo.unobserve(node);
      }
    } catch { }
    _compactObservedScrollBoxes.delete(node);
    _compactGeomCache.scrollBoxW.delete(node);
  }

  function pruneCompactObservedScrollBoxes(activeScrollBox) {
    if (!_compactObservedScrollBoxes.size) return;
    if (
      activeScrollBox
      && _compactObservedScrollBoxes.size === 1
      && _compactObservedScrollBoxes.has(activeScrollBox)
      && activeScrollBox.isConnected !== false
    ) {
      return;
    }
    for (const prev of _compactObservedScrollBoxes) {
      if (!prev) {
        _compactObservedScrollBoxes.delete(prev);
        continue;
      }
      const isDisconnected = prev.isConnected === false;
      const isReplacedSameId = Boolean(
        activeScrollBox
        && prev !== activeScrollBox
        && prev.id
        && activeScrollBox.id
        && prev.id === activeScrollBox.id
      );
      if (isDisconnected || isReplacedSameId) {
        unobserveCompactScrollBoxNode(prev);
      }
    }
  }

  function ensureCompactScrollBoxResizeObserver(scrollBox) {
    if (!scrollBox || typeof ResizeObserver !== 'function') return;
    pruneCompactObservedScrollBoxes(scrollBox);
    if (scrollBox.isConnected === false) return;
    if (_compactObservedScrollBoxes.has(scrollBox)) return;
    try {
      if (!_compactScrollBoxRo) {
        _compactScrollBoxRo = new ResizeObserver((entries) => {
          let anyUpdated = false;
          for (const entry of entries || []) {
            const target = entry && entry.target;
            if (!target) continue;
            if (target.isConnected === false) {
              unobserveCompactScrollBoxNode(target);
              continue;
            }
            const nextW = entry.contentRect && Number.isFinite(entry.contentRect.width)
              ? Number(entry.contentRect.width)
              : 0;
            if (nextW > 0) {
              _compactGeomCache.scrollBoxW.set(target, { epoch: _compactGeomCache.sizeEpoch, width: nextW });
            } else {
              _compactGeomCache.scrollBoxW.delete(target);
            }
            anyUpdated = true;
          }
          if (anyUpdated) {
            _compactGeomCache.rectEpoch += 1;
            flushCompactHeatPendingIfVisible();
          }
        });
      }
      _compactScrollBoxRo.observe(scrollBox);
      _compactObservedScrollBoxes.add(scrollBox);
    } catch { }
  }

  function readCompactScrollBoxWidth(scrollBox, fallback, forceMeasure = false) {
    ensureCompactHeatGeomListeners();
    if (!scrollBox) return fallback;
    if (forceMeasure) {
      _compactGeomCache.scrollBoxW.delete(scrollBox);
    } else {
      const cached = _compactGeomCache.scrollBoxW.get(scrollBox);
      if (cached && cached.epoch === _compactGeomCache.sizeEpoch && Number.isFinite(cached.width) && cached.width > 0) {
        if (_compactObservedScrollBoxes.size > 1) pruneCompactObservedScrollBoxes(scrollBox);
        return cached.width;
      }
    }
    ensureCompactScrollBoxResizeObserver(scrollBox);
    const rect = typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect() : null;
    if (rect && Number.isFinite(rect.width) && rect.width > 0) {
      _compactGeomCache.scrollBoxW.set(scrollBox, { epoch: _compactGeomCache.sizeEpoch, width: rect.width });
      return rect.width;
    }
    return fallback;
  }

  function readCompactNodeRect(node, fallbackRect) {
    ensureCompactHeatGeomListeners();
    if (!node) return fallbackRect;
    const cached = _compactGeomCache.nodeRects.get(node);
    if (cached && cached.epoch === _compactGeomCache.rectEpoch) return cached.rect;
    const raw = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
    const rect = (raw && Number.isFinite(raw.left) && Number.isFinite(raw.top))
      ? { left: raw.left, top: raw.top, width: Number(raw.width) || 0, height: Number(raw.height) || 0 }
      : fallbackRect;
    _compactGeomCache.nodeRects.set(node, { epoch: _compactGeomCache.rectEpoch, rect });
    return rect;
  }

  function measureCompactTipTextLen(node) {
    if (!node) return 0;
    const raw = typeof node.textContent === 'string' ? node.textContent : '';
    if (raw.length > 0) return raw.length;
    const kids = node.children;
    if (!kids || !kids.length) return 0;
    let total = 0;
    for (let i = 0; i < kids.length; i++) {
      total += measureCompactTipTextLen(kids[i]);
    }
    return total;
  }

  function computeCompactHeatPopSig(popEl) {
    if (!popEl) return '';
    const childCount = typeof popEl.childElementCount === 'number'
      ? popEl.childElementCount
      : (popEl.children ? popEl.children.length : 0);
    const textLen = measureCompactTipTextLen(popEl);
    const detEl = typeof heatPopDet !== 'undefined' ? heatPopDet : null;
    if (!detEl) return `${childCount}:${textLen >> 4}`;
    const detVisible = detEl.style?.display === 'none' ? 0 : 1;
    const detChildCount = typeof detEl.childElementCount === 'number'
      ? detEl.childElementCount
      : (detEl.children ? detEl.children.length : 0);
    const detLen = detVisible
      ? (measureCompactTipTextLen(detEl) || (typeof detEl.innerHTML === 'string' ? detEl.innerHTML.length : 0))
      : 0;
    return `${childCount}:${textLen >> 4}:${detVisible}:${detChildCount}:${detLen >> 4}`;
  }

  function positionCompactHeatPop(anchorRect) {
    if (typeof heatPop === 'undefined' || !heatPop) return;
    ensureCompactHeatGeomListeners();
    if (_compactGeomCache.viewportDirty) {
      const winRef = typeof window !== 'undefined' ? window : null;
      _compactGeomCache.vw = Number(winRef?.innerWidth || 0);
      _compactGeomCache.vh = Number(winRef?.innerHeight || 0);
      _compactGeomCache.viewportDirty = false;
    }
    const vw = _compactGeomCache.vw;
    const vh = _compactGeomCache.vh;
    const r = anchorRect || { left: 0, top: 0, width: 10, height: 10 };
    const rawX = (Number(r.left) || 0) + (Number(r.width) || 0) / 2;
    const rawTop = (Number(r.top) || 0);
    const rawBottom = rawTop + (Number(r.height) || 10);
    const pad = 8;
    heatPop.hidden = false;
    heatPop.setAttribute?.('aria-hidden', 'false');
    const nextTipSig = computeCompactHeatPopSig(heatPop);
    if (!_compactGeomCache.tipSize || _compactGeomCache.tipSig !== nextTipSig) {
      const offW = Number(heatPop.offsetWidth);
      const offH = Number(heatPop.offsetHeight);
      let measuredW = offW > 20 ? offW : 0;
      let measuredH = offH > 16 ? offH : 0;
      if ((!(measuredW > 20) || !(measuredH > 16)) && typeof heatPop.getBoundingClientRect === 'function') {
        const tr = heatPop.getBoundingClientRect();
        if (tr && Number(tr.width) > 20 && !(measuredW > 20)) measuredW = Number(tr.width);
        if (tr && Number(tr.height) > 16 && !(measuredH > 16)) measuredH = Number(tr.height);
      }
      if (measuredW > 20 && measuredH > 16) {
        _compactGeomCache.tipSize = { width: measuredW, height: measuredH };
        _compactGeomCache.tipSig = nextTipSig;
      }
    }
    const halfW = _compactGeomCache.tipSize ? _compactGeomCache.tipSize.width / 2 : 96;
    const tipH = _compactGeomCache.tipSize ? _compactGeomCache.tipSize.height : 62;
    let cx = Number.isFinite(rawX) ? rawX : pad;
    if (vw > 0) {
      const minX = Math.min(pad + halfW, Math.max(pad, vw / 2));
      const maxX = Math.max(minX, vw - pad - halfW);
      cx = Math.max(minX, Math.min(maxX, cx));
    } else {
      cx = Math.max(0, cx);
    }
    const topRequired = pad + tipH + 6;
    const bottomRequired = tipH + pad + 8;
    const canFitAbove = rawTop >= topRequired;
    const canFitBelow = vh <= 0 || (rawBottom + bottomRequired <= vh);
    const flipBelow = !canFitAbove && (canFitBelow || (vh > 0 && (vh - rawBottom) >= rawTop));
    let cy = flipBelow ? rawBottom : rawTop;
    if (!Number.isFinite(cy)) cy = flipBelow ? pad : topRequired;
    if (vh > 0) {
      if (flipBelow) {
        const maxBelowCy = Math.max(pad, vh - tipH - pad - 8);
        cy = Math.max(pad, Math.min(maxBelowCy, cy));
      } else {
        const minAboveCy = pad + tipH + 6;
        const maxAboveCy = Math.max(minAboveCy, vh - pad);
        cy = Math.max(minAboveCy, Math.min(maxAboveCy, cy));
      }
    } else {
      cy = flipBelow ? Math.max(0, cy) : Math.max(topRequired, cy);
    }
    heatPop.style.left = '0px';
    heatPop.style.top = '0px';
    heatPop.style.transform = flipBelow
      ? `translate3d(${Math.round(cx)}px, ${Math.round(cy)}px, 0) translate(-50%, 0%) translateY(8px)`
      : `translate3d(${Math.round(cx)}px, ${Math.round(cy)}px, 0) translate(-50%, -100%) translateY(-6px)`;
    heatPop.style.opacity = '1';
  }

  function resetCumSelectionState() {
    cumLockedKey = null;
    cumHoveredKey = null;
    cumExpandedWeekKey = null;
    cumLinkedDailyDate = null;
  }

  function hasActiveCumLock() {
    return Boolean(cumLockedKey);
  }

  function clearCumLockAndRefresh() {
    if (!cumLockedKey) return false;
    cumLockedKey = null;
    cumExpandedWeekKey = null;
    cumLinkedDailyDate = null;
    if (typeof hidePopover === 'function') hidePopover();
    if (activeHeatView === 'cum') renderHeatmapCum();
    return true;
  }

  function formatCumShortDate(ymd, includeYear) {
    const parts = String(ymd || '').split('-');
    if (parts.length !== 3) return String(ymd || '');
    let withYear = false;
    if (typeof includeYear === 'boolean') {
      withYear = includeYear;
    } else if (typeof includeYear === 'string' || typeof includeYear === 'number') {
      const refYear = String(includeYear).slice(0, 4);
      withYear = Boolean(refYear && parts[0] !== refYear);
    } else if (_lastCumSummary?.startDate && _lastCumSummary?.endDate) {
      withYear = String(_lastCumSummary.startDate).slice(0, 4) !== String(_lastCumSummary.endDate).slice(0, 4);
    }
    return withYear ? `${parts[0]}.${parts[1]}.${parts[2]}` : `${parts[1]}.${parts[2]}`;
  }

  function locateDayInDailyHeatmap(ymd) {
    if (!ymd) return;
    cumLinkedDailyDate = ymd;
    switchHeatView('daily');
    const colsBox = el('h-grid-cols');
    if (colsBox) {
      const cells = [];
      for (const col of Array.from(colsBox.children || [])) {
        for (const c of Array.from(col.children || [])) {
          if (c.getAttribute?.('data-date') === ymd) cells.push(c);
        }
      }
      if (cells.length === 0 && typeof heatPageOffset !== 'undefined') {
        heatPageOffset = 0;
        renderHeatmapGrid(true);
      }
      const targetCell = (Array.from(colsBox.children || [])
        .flatMap(col => Array.from(col.children || []))
        .find(c => c.getAttribute?.('data-date') === ymd));
      if (targetCell) {
        targetCell.scrollIntoView?.({ inline: 'center', block: 'nearest' });
        targetCell.click?.();
      }
    }
  }

  function resolveHeatDailyPromptTokens(rec) {
    if (!rec || typeof rec !== 'object') return 0;
    const rawIn = Number(rec.input ?? rec.inputTokens ?? rec.freshInput ?? rec.freshInputTokens ?? 0);
    const safeIn = Number.isFinite(rawIn) && rawIn > 0 ? rawIn : 0;
    const cwRaw = Number(
      rec.cacheWrite
      ?? rec.cacheCreation
      ?? rec.cacheCreationTokens
      ?? rec.cacheWriteTokens
      ?? rec.cacheCreationInputTokens
      ?? rec.cacheWriteInputTokens
      ?? 0
    );
    const safeCw = Number.isFinite(cwRaw) && cwRaw > 0 ? cwRaw : 0;
    const cacheRaw = Number(rec.cache ?? rec.cacheRead ?? rec.cacheReadTokens ?? 0);
    const safeCache = Number.isFinite(cacheRaw) && cacheRaw > 0 ? cacheRaw : 0;
    const inc = rec.cacheCreationTokensIncluded;
    const incNum = typeof inc === 'number' && Number.isFinite(inc) && inc > 0 ? Math.min(safeCw, inc) : 0;
    const cwAlreadyIncluded = rec.freshInputIncludesCacheWrite === true
      || inc === true
      || (incNum > 0 && incNum >= safeCw)
      || (rec.inputIncludesCache === true && inc !== false);
    let pureFresh = safeIn;
    if (rec.inputIncludesCache === true) {
      pureFresh = Math.max(0, pureFresh - safeCache - (inc !== false ? (incNum > 0 ? incNum : safeCw) : 0));
    } else if (cwAlreadyIncluded) {
      pureFresh = Math.max(0, pureFresh - safeCw);
    } else if (incNum > 0) {
      pureFresh = Math.max(0, pureFresh - incNum);
    }
    return pureFresh + safeCw;
  }

  function resolveHeatDailyBreakdown(rec, fallbackTotal = 0) {
    const prompt = resolveHeatDailyPromptTokens(rec);
    const outRaw = Number(rec?.output ?? rec?.outputTokens ?? 0);
    const output = Number.isFinite(outRaw) && outRaw > 0 ? outRaw : 0;
    const cacheRaw = Number(rec?.cache ?? rec?.cacheRead ?? rec?.cacheReadTokens ?? 0);
    const cache = Number.isFinite(cacheRaw) && cacheRaw > 0 ? cacheRaw : 0;
    const partsTotal = prompt + output + cache;
    const baseTotal = Number.isFinite(Number(fallbackTotal)) && Number(fallbackTotal) > 0 ? Number(fallbackTotal) : 0;
    const total = Math.max(baseTotal, partsTotal);
    return { prompt, output, cache, total };
  }

  function isCompactHeatVisible(node) {
    if (typeof document !== 'undefined' && (document.hidden === true || document.visibilityState === 'hidden')) {
      return false;
    }
    if (!node || node.isConnected === false) return false;
    let cur = node;
    const seen = new Set();
    let hops = 0;
    while (cur && !seen.has(cur) && hops < 24) {
      seen.add(cur);
      hops += 1;
      if (cur.hidden === true || cur.getAttribute?.('hidden') != null) return false;
      if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
      let next = cur.parentElement || cur.parentNode || null;
      if (next && (next.nodeType === 11 || !next.parentNode) && next.host) {
        next = next.host;
      } else if (!next && typeof cur.getRootNode === 'function') {
        try {
          const rn = cur.getRootNode();
          if (rn && rn !== cur && rn.host) next = rn.host;
        } catch { }
      }
      if (typeof document !== 'undefined' && next === document) break;
      cur = next;
    }
    if (typeof node.getBoundingClientRect === 'function') {
      try {
        const r = node.getBoundingClientRect();
        if (r && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width <= 0 && r.height <= 0) {
          return false;
        }
      } catch { }
    }
    return true;
  }

  function compactEstimateMonthWidthPx(text, fontSizePx = 10) {
    const str = String(text || '');
    if (!str) return 0;
    let units = 0;
    for (let i = 0; i < str.length; i++) {
      const cp = str.codePointAt(i);
      if (cp > 0xffff) i += 1;
      if ((cp >= 0x3000 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef)) {
        units += 1.02;
      } else if (cp >= 0x0600 && cp <= 0x06ff) {
        units += 0.62;
      } else if ((cp >= 0x0900 && cp <= 0x0dff) || (cp >= 0x0e00 && cp <= 0x0e7f)) {
        const isMark = (cp >= 0x093c && cp <= 0x094f) || (cp >= 0x09bc && cp <= 0x09cd) || (cp >= 0x0dca && cp <= 0x0ddf) || (cp >= 0x0e31 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e);
        units += isMark ? 0.14 : 0.72;
      } else if (cp === 0x20 || cp === 0x2e || cp === 0x2c || cp === 0x27 || cp === 0x69 || cp === 0x6c || cp === 0x49 || cp === 0x6a || cp === 0x74 || cp === 0x66) {
        units += 0.36;
      } else if (cp === 0x57 || cp === 0x4d || cp === 0x6d || cp === 0x77 || cp === 0x0416 || cp === 0x0428 || cp === 0x0429 || cp === 0x042e) {
        units += 0.84;
      } else {
        units += 0.58;
      }
    }
    return Math.ceil(units * fontSizePx * 1.06 + 2);
  }

  function compactSelectSafeMonthMarkers(rawMonthStarts, opts = {}) {
    const colCount = Math.max(1, Number(opts.colCount) || 52);
    const colPitchPx = Math.max(8, Number(opts.colPitchPx) || 13);
    const fontSizePx = Number(opts.fontSizePx) || 10;
    const minColGap = Math.max(1, Number(opts.minColGap) || 3);
    const minGapPx = Number.isFinite(Number(opts.minGapPx)) ? Number(opts.minGapPx) : 6;
    const formatLabel = typeof opts.formatLabel === 'function' ? opts.formatLabel : (m => String(m));
    const totalWidthPx = colCount * colPitchPx;
    const candidates = (Array.isArray(rawMonthStarts) ? rawMonthStarts : []).map(mm => {
      const text = formatLabel(mm.month);
      const widthPx = compactEstimateMonthWidthPx(text, fontSizePx);
      return { month: mm.month, colIdx: mm.colIdx, text, widthPx };
    });
    if (!candidates.length) return [];
    let startIdx = 0;
    if (candidates.length > 1) {
      const first = candidates[0];
      const second = candidates[1];
      const deltaCols = second.colIdx - first.colIdx;
      const deltaPx = deltaCols * colPitchPx;
      if (deltaCols < minColGap || deltaPx < first.widthPx + minGapPx) {
        startIdx = 1;
      }
    }
    const out = [];
    let lastCol = -100;
    let lastRightPx = -1000;
    const minTailCols = colPitchPx >= 24 ? 1 : 2;
    for (let i = startIdx; i < candidates.length; i++) {
      const c = candidates[i];
      const leftPx = c.colIdx * colPitchPx;
      if (c.colIdx - lastCol < minColGap) continue;
      if (colCount - c.colIdx < minTailCols) continue;
      if (leftPx < lastRightPx + minGapPx) continue;
      if (leftPx + c.widthPx > totalWidthPx + 2) continue;
      out.push(c);
      lastCol = c.colIdx;
      lastRightPx = leftPx + c.widthPx;
    }
    return out;
  }

  function compactComputeEntriesFastSig(entries) {
    if (!Array.isArray(entries)) return '0';
    const len = entries.length;
    if (len === 0) return '0';
    const idxs = len <= 5 ? Array.from({ length: len }, (_, i) => i) : [0, len >> 2, len >> 1, (len * 3) >> 2, len - 1];
    const parts = [String(len)];
    for (let i = 0; i < idxs.length; i++) {
      const e = entries[idxs[i]];
      if (!e || typeof e !== 'object') {
        parts.push('x');
      } else {
        const ts = e.ts ?? e.timestamp ?? e.date ?? e.day ?? 0;
        const tok = e.tokens ?? e.total ?? ((Number(e.input) || 0) + (Number(e.output) || 0) + (Number(e.cache) || 0) + (Number(e.cacheWrite) || 0));
        const cost = e.costUSD ?? e.cost ?? 0;
        parts.push(`${ts}:${tok}:${cost}:${e.model || ''}`);
      }
    }
    return parts.join(';');
  }

  function mixDailySigValue(h, val) {
    const num = Number.isFinite(val) ? val : 0;
    const lo = num >>> 0;
    const hi = Math.floor(num / 4294967296) >>> 0;
    h ^= lo;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= hi;
    return Math.imul(h, 16777619) >>> 0;
  }

  function computeDailyMapSig() {
    const map = ANTIGRAVITY_TOKEN_DATA?.dailyMap;
    if (!map) return '0:0';
    const keys = Object.keys(map);
    const len = keys.length;
    if (len === 0) return '0:0';
    let sumH = 0;
    let xorH = 2166136261 >>> 0;
    for (let i = 0; i < len; i++) {
      const k = keys[i];
      const rec = map[k];
      let h = 2166136261 >>> 0;
      for (let j = 0; j < k.length; j++) {
        h ^= k.charCodeAt(j);
        h = Math.imul(h, 16777619) >>> 0;
      }
      if (rec) {
        const tot = Number(rec.total ?? rec.tokens ?? 0) || 0;
        const inp = Number(rec.input ?? rec.inputTokens ?? rec.freshInput ?? 0) || 0;
        const cwRaw = Number(
          rec.cacheWrite
          ?? rec.cacheCreation
          ?? rec.cacheCreationTokens
          ?? rec.cacheWriteTokens
          ?? rec.cacheCreationInputTokens
          ?? rec.cacheWriteInputTokens
          ?? 0
        );
        const cw = Number.isFinite(cwRaw) && cwRaw > 0 ? cwRaw : 0;
        const out = Number(rec.output ?? rec.outputTokens ?? 0) || 0;
        const cacRaw = Number(rec.cache ?? rec.cacheRead ?? rec.cacheReadTokens ?? 0);
        const cac = Number.isFinite(cacRaw) && cacRaw > 0 ? cacRaw : 0;
        const stepsRaw = Number(rec.steps ?? 0);
        const steps = Number.isFinite(stepsRaw) && stepsRaw > 0 ? stepsRaw : 0;
        const callsRaw = Number(rec.calls ?? 0);
        const calls = Number.isFinite(callsRaw) && callsRaw > 0 ? callsRaw : 0;
        const costBits = Math.round((Number(rec.costUSD ?? rec.cost ?? 0) || 0) * 10000);
        h = mixDailySigValue(h, tot);
        h = mixDailySigValue(h, inp);
        h = mixDailySigValue(h, cw);
        h = mixDailySigValue(h, out);
        h = mixDailySigValue(h, cac);
        h = mixDailySigValue(h, steps);
        h = mixDailySigValue(h, calls);
        h = mixDailySigValue(h, costBits);
      }
      sumH = (sumH + h) >>> 0;
      xorH = (xorH ^ Math.imul(h ^ 0x9e3779b9, 2246822519)) >>> 0;
    }
    return `${len}:${sumH.toString(36)}:${xorH.toString(36)}`;
  }

  function buildHeatRenderSig(viewName, win, extra = '', scale = null) {
    const scaleStr = (scale || (typeof getEffectiveHeatmapScale === 'function' ? getEffectiveHeatmapScale() : [])).join(',');
    const themeStr = typeof resolveEffectiveTheme === 'function' ? resolveEffectiveTheme() : '';
    const accentStr = (typeof customColors !== 'undefined' && customColors && customColors.tokenAccent) ? customColors.tokenAccent : '';
    const currencyStr = ANTIGRAVITY_TOKEN_DATA?.customPlanSettings?.currency
      || (typeof activeDisplayCurrency !== 'undefined' ? activeDisplayCurrency : '')
      || (typeof state !== 'undefined' && state?.currency ? state.currency : '');
    const planKey = `${ANTIGRAVITY_TOKEN_DATA?.planStatus?.planName || ''}:${ANTIGRAVITY_TOKEN_DATA?.customPlanSettings?.actualPricePaid ?? ''}:${currencyStr}`;
    const csiSelDate = (typeof state !== 'undefined' && state?.csiSelectedDate) ? state.csiSelectedDate : '';
    const entriesSig = compactComputeEntriesFastSig(ANTIGRAVITY_TOKEN_DATA?.entries);
    const sumObj = ANTIGRAVITY_TOKEN_DATA?.summary;
    const sumSig = sumObj ? `${sumObj.grandTotalTokens ?? sumObj.totalTokens ?? ''}:${sumObj.totalCostUSD ?? ''}` : '';
    return [
      viewName,
      win.firstStr || '',
      formatLocalYmd(win.winStart),
      formatLocalYmd(win.winEnd),
      formatLocalYmd(win.today),
      win.totalDays || 364,
      win.calendarYear || '',
      entriesSig,
      sumSig,
      computeDailyMapSig(),
      typeof activeTokenSource !== 'undefined' ? activeTokenSource : '',
      typeof activeTokenAccountFilter !== 'undefined' ? activeTokenAccountFilter : '',
      typeof activeCostModel !== 'undefined' ? activeCostModel : '',
      typeof activeCostMode !== 'undefined' ? activeCostMode : '',
      typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : '',
      themeStr,
      scaleStr,
      accentStr,
      planKey,
      cumLinkedDailyDate || '',
      csiSelDate,
      cumLockedKey || '',
      cumExpandedWeekKey || '',
      extra
    ].join('|');
  }

  function syncCompactHeatLegend(ranges) {
    for (let i = 0; i < 5; i++) {
      const swatch = el(`heat-leg-${i}`);
      if (!swatch) continue;
      const title = t(`colors.lvl${i}Title`);
      if (ranges) {
        swatch.setAttribute('data-range-label', ranges[i]);
        const unit = ranges[i] === '∅' ? '' : ` ${t('composer.daily.rowTokens')}`;
        swatch.title = `${title} · ${ranges[i]}${unit}`;
      } else {
        swatch.removeAttribute('data-range-label');
        swatch.title = title;
      }
    }
  }

  function renderHeatmapGrid(forceRebuild = false, explicitCfg = null) {
    const colsBox = el('h-grid-cols');
    const monthsBox = el('h-months');
    if (!colsBox || !monthsBox) return;
    if (!forceRebuild && !isCompactHeatVisible(colsBox)) {
      colsBox._pendingHiddenRender = true;
      ensureCompactHeatGeomListeners();
      ensureCompactScrollBoxResizeObserver(el('h-scroll-box') || colsBox.parentElement || colsBox);
      return;
    }
    colsBox._pendingHiddenRender = false;
    const win = computeTimelineWindow();
    const totalDays = Math.max(7, Number(win.totalDays) || 364);
    const colCount = Math.max(1, Math.ceil(totalDays / 7));
    const csiSelDate = (typeof state !== 'undefined' && state?.csiSelectedDate) ? state.csiSelectedDate : '';
    const config = omHmLoadHeatThresholdConfig(explicitCfg);
    const palette = typeof getEffectiveHeatmapScale === 'function' ? getEffectiveHeatmapScale() : [];
    const sig = buildHeatRenderSig('daily', win, [config.mode, ...config.thresholdsM].join(','), palette);
    if (!forceRebuild && colsBox.children.length === colCount && colsBox.getAttribute('data-sig') === sig) {
      syncCompactHeatLegend(colsBox._classicRanges);
      if (colsBox._lastSummarySig !== sig) {
        updateSummaryBar('daily', colsBox._cachedSummaryDates || []);
        colsBox._lastSummarySig = sig;
      }
      return;
    }

    monthsBox.replaceChildren();
    colsBox.setAttribute('data-sig', sig);

    const todayKey = formatLocalYmd(win.today);
    const dailyMap = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const dailyValues = Object.entries(dailyMap)
      .filter(([k]) => !todayKey || k <= todayKey)
      .map(([, rec]) => rec?.total);
    const spec = omHmBuildClassicScaleSpec(dailyValues, config);
    const useLevels = !spec.fallbackToAbsolute && palette.length === 5;
    colsBox._classicRanges = useLevels ? spec.exactLabels : null;
    syncCompactHeatLegend(colsBox._classicRanges);

    const firstKey = win.firstStr && win.firstStr !== '--' ? win.firstStr : '';
    const list = [];
    for (let i = 0; i < colCount * 7; i++) {
      const d = addDays(win.winStart, i);
      const key = formatLocalYmd(d);
      const isFuture = Boolean(todayKey && key > todayKey);
      const rec = dailyMap[key];
      const tokens = rec ? rec.total : 0;
      const isUnactivated = !isFuture && tokens === 0 && Boolean(firstKey && key < firstKey);
      list.push({ date: d, key, tokens, rec, isFuture, isToday: key === todayKey, isUnactivated });
    }

    const measureColsGridGeom = () => {
      ensureCompactHeatGeomListeners();
      const cached = _compactGeomCache.colsGeom.get(colsBox);
      if (cached && cached.epoch === _compactGeomCache.rectEpoch) return cached.geom;
      const firstCol = colsBox.children?.[0];
      const secondCol = colsBox.children?.[1];
      const firstCell = firstCol?.children?.[0];
      const secondCell = firstCol?.children?.[1];
      const boxRect = typeof colsBox.getBoundingClientRect === 'function' ? colsBox.getBoundingClientRect() : null;
      const c0Rect = typeof firstCell?.getBoundingClientRect === 'function' ? firstCell.getBoundingClientRect() : null;
      if (!c0Rect || !Number.isFinite(c0Rect.left) || !Number.isFinite(c0Rect.top)) return null;
      const c1Rect = typeof secondCol?.children?.[0]?.getBoundingClientRect === 'function' ? secondCol.children[0].getBoundingClientRect() : null;
      const r1Rect = typeof secondCell?.getBoundingClientRect === 'function' ? secondCell.getBoundingClientRect() : null;
      const colPitch = (c1Rect && Number.isFinite(c1Rect.left) && c1Rect.left > c0Rect.left)
        ? (c1Rect.left - c0Rect.left)
        : ((Number(c0Rect.width) || 10) + 3);
      const rowPitch = (r1Rect && Number.isFinite(r1Rect.top) && r1Rect.top > c0Rect.top)
        ? (r1Rect.top - c0Rect.top)
        : ((Number(c0Rect.height) || 10) + 3);
      const g = {
        originLeft: c0Rect.left,
        originTop: c0Rect.top,
        cellW: Number(c0Rect.width) || 10,
        cellH: Number(c0Rect.height) || 10,
        colPitch,
        rowPitch,
        boxRect
      };
      _compactGeomCache.colsGeom.set(colsBox, { epoch: _compactGeomCache.rectEpoch, geom: g });
      return g;
    };

    const showPopForCell = (cell) => {
      const meta = cell?._meta;
      if (!meta) return;
      const d = meta.date;
      const dateLabel = (() => {
        try {
          const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(currentPanelLanguage) : currentPanelLanguage;
          const formatted = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
          return typeof isolateRtlNumericSegments === 'function' ? isolateRtlNumericSegments(formatted, currentPanelLanguage) : formatted;
        } catch {
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
      })();
      heatPopDate.textContent = `${dateLabel}${meta.isToday ? t('heat.today') : (meta.key === meta.firstStr ? t('heat.firstUse') : '')}`;
      const costInfo = getDailyModelCost(meta.rec, meta.key, activeCostModel, { mode: activeCostMode });
      const costStr = costInfo.costUSD > 0 ? ` · ${formatUsdMetricDisplay(costInfo.costUSD, { detail: true })}` : '';
      const breakdown = meta.rec ? resolveHeatDailyBreakdown(meta.rec, meta.tokens) : null;
      const displayTokens = breakdown ? breakdown.total : meta.tokens;
      heatPopVal.textContent = displayTokens > 0
        ? `${fmtYi(displayTokens)} Tokens${costStr}`
        : (meta.isFuture ? t('heat.future') : (meta.isUnactivated ? t('tokens.heat.unactivatedTip') : '0 Tokens'));
      if (meta.rec && breakdown) {
        heatPopDet.innerHTML = `
          <div class="pop-det-col"><span class="pop-det-val">Prompt: ${fmtYi(breakdown.prompt)}</span><span class="pop-det-trans">${t('heat.prompt')}</span></div>
          <div class="pop-det-col"><span class="pop-det-val">Output: ${fmtYi(breakdown.output)}</span><span class="pop-det-trans">${t('heat.output')}</span></div>
          <div class="pop-det-col"><span class="pop-det-val">Cache: ${fmtYi(breakdown.cache)}</span><span class="pop-det-trans">${t('heat.cache')}</span></div>
        `.trim();
        heatPopDet.style.display = 'flex';
      } else {
        heatPopDet.style.display = 'none';
      }
      const g = measureColsGridGeom();
      const colIndex = Number(cell._colIdx) || 0;
      const rowIndex = Number(cell._rowIdx) || 0;
      const r = g
        ? {
          left: g.originLeft + colIndex * g.colPitch,
          top: g.originTop + rowIndex * g.rowPitch,
          width: g.cellW,
          height: g.cellH
        }
        : readCompactNodeRect(cell, { left: 0, top: 0, width: 10, height: 10 });
      positionCompactHeatPop(r);
    };

    const resolveDelegatedCell = (ev) => {
      const tNode = ev?.target;
      if (!tNode) return null;
      if (tNode._meta) return tNode;
      if (typeof tNode.closest === 'function') {
        const hit = tNode.closest('.heat-cell');
        if (hit && hit._meta) return hit;
      }
      return null;
    };

    if (!colsBox._compactDelegatedBound) {
      colsBox._compactDelegatedBound = true;
      colsBox._compactGeomBound = true;
      let lastHoveredCell = null;
      colsBox.addEventListener('pointerenter', () => { measureColsGridGeom(); });
      colsBox.addEventListener('mouseover', (ev) => {
        const cell = resolveDelegatedCell(ev);
        if (!cell) return;
        if (cell === lastHoveredCell) return;
        lastHoveredCell = cell;
        showPopForCell(cell);
      });
      colsBox.addEventListener('mouseleave', () => {
        lastHoveredCell = null;
        if (typeof hidePopover === 'function') hidePopover();
      });
      colsBox.addEventListener('click', (ev) => {
        const cell = resolveDelegatedCell(ev);
        if (!cell) return;
        const meta = cell._meta;
        if (!meta) return;
        showPopForCell(cell);
        if (!meta.isFuture && typeof handleHeatmapDaySelected === 'function') {
          handleHeatmapDaySelected(meta.key);
        }
      });
    }

    let pool = colsBox._cellPool;
    if (!pool || colsBox.children.length !== colCount) {
      colsBox.replaceChildren();
      pool = [];
      for (let c = 0; c < colCount; c++) {
        const col = document.createElement('div');
        col.className = 'heat-week-col';
        const colCells = [];
        for (let rIdx = 0; rIdx < 7; rIdx++) {
          const cell = document.createElement('div');
          cell.className = 'heat-cell lvl-0';
          cell._meta = null;
          cell._colIdx = c;
          cell._rowIdx = rIdx;
          col.appendChild(cell);
          colCells.push(cell);
        }
        colsBox.appendChild(col);
        pool.push(colCells);
      }
      colsBox._cellPool = pool;
    }

    const rawMonthStarts = [];
    let lastM = -1;

    for (let c = 0; c < colCount; c++) {
      const colCells = pool[c];
      const slice = list.slice(c * 7, (c + 1) * 7);
      const mNum = slice[0].date.getMonth() + 1;
      if (mNum !== lastM) {
        rawMonthStarts.push({ month: mNum, colIdx: c });
        lastM = mNum;
      }

      for (let rIdx = 0; rIdx < 7; rIdx++) {
        const item = slice[rIdx];
        const cell = colCells[rIdx];
        cell._meta = { ...item, firstStr: win.firstStr };
        cell._colIdx = c;
        cell._rowIdx = rIdx;
        const lvl = (!item.isFuture && item.tokens > 0) ? (useLevels ? spec.resolveLevel(item.tokens) : getLvl(item.tokens)) : 0;
        cell.setAttribute('data-level', String(lvl));
        const isLinked = Boolean(cumLinkedDailyDate && item.key === cumLinkedDailyDate);
        const isDayFiltered = Boolean(csiSelDate && item.key === csiSelDate);
        cell.className = `heat-cell lvl-${lvl}${item.isFuture ? ' is-future' : ''}${item.isUnactivated ? ' is-unactivated' : ''}${item.isToday ? ' is-today' : ''}${isLinked ? ' is-cum-linked' : ''}${isDayFiltered ? ' is-day-filtered' : ''}`;
        if (!item.isFuture && item.tokens > 0 && (useLevels || typeof getContinuousHeatColor === 'function')) {
          const contCol = useLevels ? palette[lvl] : getContinuousHeatColor(item.tokens, 'heat');
          if (contCol) {
            cell.style.backgroundColor = contCol;
            cell.setAttribute('data-heat-color', contCol);
          } else {
            cell.style.backgroundColor = '';
            cell.removeAttribute('data-heat-color');
          }
        } else {
          cell.style.backgroundColor = '';
          cell.removeAttribute('data-heat-color');
        }
        cell.setAttribute('data-date', item.key);
        cell.setAttribute('data-tokens', String(item.tokens));
      }
    }

    const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fmtMonthShort = (m1To12) => {
      try {
        const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(currentPanelLanguage) : currentPanelLanguage;
        return new Intl.DateTimeFormat(loc, { month: 'short' }).format(new Date(2024, m1To12 - 1, 15));
      } catch {
        return shortMonthsEn[m1To12 - 1] || `${m1To12}`;
      }
    };
    const monthMarkers = compactSelectSafeMonthMarkers(rawMonthStarts, {
      colCount,
      colPitchPx: 13,
      fontSizePx: 10,
      minColGap: 3,
      minGapPx: 6,
      formatLabel: fmtMonthShort
    });
    monthMarkers.forEach(mm => {
      const lbl = document.createElement('span');
      lbl.className = 'heat-month-item';
      lbl.style.left = `${mm.colIdx * 13}px`;
      lbl.setAttribute('data-month-col', String(mm.colIdx));
      lbl.setAttribute('data-est-width', String(mm.widthPx));
      lbl.textContent = mm.text;
      monthsBox.appendChild(lbl);
    });

    const summaryDates = list.slice(0, totalDays).map(x => x.key);
    colsBox._cachedSummaryDates = summaryDates;
    colsBox._lastSummarySig = sig;
    updateSummaryBar('daily', summaryDates);
  }

  function renderHeatmapWeekly() {
    const forceRebuild = arguments[0] === true;
    const box = el('h-weekly-box');
    if (!box) return;

    const scale = getEffectiveHeatmapScale();
    const [cEmpty] = scale;
    const win = computeTimelineWindow();
    const sig = buildHeatRenderSig('weekly', win, String(win.totalDays || 364), scale);
    if (!forceRebuild && box.children.length > 0 && box.getAttribute('data-sig') === sig) {
      updateSummaryBar('weekly', box._cachedSummaryDates || []);
      return;
    }
    box.replaceChildren();
    box.setAttribute('data-sig', sig);
    const todayKey = formatLocalYmd(win.today);
    const totalWeeks = Math.max(1, Math.ceil((Number(win.totalDays) || 364) / 7));
    const weeksData = [];
    let maxWeekTokens = 0;

    for (let c = 0; c < totalWeeks; c++) {
      let sum = 0;
      let sDate = null, eDate = null;
      for (let r = 0; r < 7; r++) {
        const d = addDays(win.winStart, c * 7 + r);
        const k = formatLocalYmd(d);
        if (!sDate) sDate = d;
        eDate = d;
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) sum += rec.total;
      }
      const startKey = formatLocalYmd(sDate);
      const isFutureWeek = Boolean(startKey && todayKey && startKey > todayKey && sum === 0);
      if (!isFutureWeek && sum > maxWeekTokens) maxWeekTokens = sum;
      weeksData.push({ sum, sDate, eDate, startKey, isFutureWeek });
    }

    const core = globalThis.__AGContextMeterCore || {};
    const chartPxHeight = 96;
    const env = typeof core.resolveScaleEnvelope === 'function'
      ? core.resolveScaleEnvelope(maxWeekTokens, 'weekly')
      : { tier: '400M', anchor: 400e6, hCap: 0.84, refTicks: [4e6, 40e6, 400e6], overflowThreshold: 2e9 };
    box.setAttribute('data-scale-tier', env.tier || '');

    const ticks = Array.isArray(env.refTicks) ? env.refTicks : [];
    const lastTickVal = ticks.length ? ticks[ticks.length - 1] : 0;
    const visibleTicks = ticks.length > 3 ? [ticks[0], ticks[ticks.length - 2], lastTickVal] : ticks;
    visibleTicks.forEach(tickVal => {
      if (!(tickVal > 0) || typeof core.mapBarHeightPx !== 'function') return;
      const tickRes = core.mapBarHeightPx(tickVal, env, chartPxHeight, { minPx: 3.0, scaleKind: 'weekly' });
      const line = document.createElement('div');
      line.className = 'w-ref-line';
      line.style.bottom = `${(3 + tickRes.height).toFixed(2)}px`;
      const lbl = document.createElement('span');
      lbl.className = 'w-ref-lbl';
      const isCeilingOverflowTick = Boolean(env.overflow && tickVal === lastTickVal);
      lbl.textContent = isCeilingOverflowTick ? `${formatCompactTokenCount(tickVal)}+` : formatCompactTokenCount(tickVal);
      line.appendChild(lbl);
      box.appendChild(line);
    });

    weeksData.forEach(w => {
      const col = document.createElement('div');
      col.className = 'w-bar-col';
      col.setAttribute('data-week-start', w.startKey);
      col.setAttribute('data-tokens', String(w.sum));
      const fill = document.createElement('div');
      if (w.sum <= 0 || w.isFutureWeek) {
        fill.className = 'w-bar-fill is-empty';
        fill.style.height = '1px';
        fill.style.backgroundColor = cEmpty;
      } else {
        const barRes = typeof core.mapBarHeightPx === 'function'
          ? core.mapBarHeightPx(w.sum, env, chartPxHeight, { minPx: 3.0, scaleKind: 'weekly' })
          : { height: Math.max(3, (w.sum / Math.max(1, maxWeekTokens)) * chartPxHeight), overflow: false };
        fill.className = `w-bar-fill${barRes.overflow ? ' is-overflow' : ''}`;
        fill.style.height = `${barRes.height.toFixed(2)}px`;
        const colHex = typeof getContinuousHeatColor === 'function'
          ? getContinuousHeatColor(w.sum, 'weekly')
          : scale[4];
        fill.style.backgroundColor = colHex || scale[4];
      }
      col.appendChild(fill);

      const showPop = () => {
        const weekDates = [];
        for (let r = 0; r < 7; r++) weekDates.push(formatLocalYmd(addDays(w.sDate, r)));
        const costAgg = calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, weekDates, activeCostModel, {
          mode: activeCostMode,
          todayStr: formatLocalYmd(win.today)
        });
        const costStr = costAgg.totalCostUSD > 0 ? ` · ${formatUsdMetricDisplay(costAgg.totalCostUSD, { detail: true })}` : '';
        const sYmd = formatLocalYmd(w.sDate);
        const eYmd = formatLocalYmd(w.eDate);
        const sParts = sYmd.split('-');
        const eParts = eYmd.split('-');
        const sYear = w.sDate.getFullYear();
        const eYear = w.eDate.getFullYear();
        heatPopDate.textContent = sYear !== eYear
          ? `${sParts[0]}.${sParts[1]}.${sParts[2]} - ${eParts[0]}.${eParts[1]}.${eParts[2]}`
          : `${sParts[0]}.${sParts[1]}.${sParts[2]} - ${eParts[1]}.${eParts[2]}`;
        heatPopVal.textContent = w.sum > 0 ? `${fmtYi(w.sum)} Tokens${costStr}` : (w.isFutureWeek ? t('tokens.heat.futureTip') : '0 Tokens');
        heatPopDet.innerHTML = `<span>${t('heat.weeklyTotal', { avg: costAgg.dailyAverageUSD.toFixed(2) })}</span>`;
        heatPopDet.style.display = 'block';
        const r = readCompactNodeRect(col, { left: 0, top: 0, width: 10, height: 96 });
        positionCompactHeatPop(r);
      };

      col.addEventListener('mouseenter', showPop);
      col.addEventListener('mouseleave', hidePopover);
      col.addEventListener('click', showPop);

      box.appendChild(col);
    });

    const allWinDates = [];
    for (let i = 0; i < win.totalDays; i++) allWinDates.push(formatLocalYmd(addDays(win.winStart, i)));
    box._cachedSummaryDates = allWinDates;
    updateSummaryBar('weekly', allWinDates);
  }

  function renderHeatmapCum() {
    const forceRebuild = arguments[0] === true;
    const box = el('h-cum-box');
    if (!box) return;

    const core = globalThis.__AGContextMeterCore || {};
    const win = computeTimelineWindow();
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const todayKey = formatLocalYmd(win.today);
    const activeEnd = win.winEnd.getTime() > win.today.getTime() ? win.today : win.winEnd;
    const startKey = formatLocalYmd(win.winStart);
    const endKey = formatLocalYmd(activeEnd);

    const rawR = `${formatDotYmd(win.winStart)} – ${formatDotYmd(activeEnd)}`;
    const formattedRange = typeof isolateRtlNumericSegments === 'function' ? isolateRtlNumericSegments(rawR, currentPanelLanguage) : rawR;
    const rangeEl = el('h-win-range');
    if (rangeEl) {
      rangeEl.textContent = formattedRange;
    }

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rawW = readCompactScrollBoxWidth(scrollBox, 670, forceRebuild);
    const W = rawW > 120 ? rawW : 670;
    const isNarrow = W < 460;

    const widthSig = `${Math.round(W)}:${isNarrow ? 1 : 0}`;
    const sig = buildHeatRenderSig('cum', win, widthSig);
    if (!forceRebuild && box.children.length > 0 && box.getAttribute('data-sig') === sig) {
      updateSummaryBar('cum', box._cachedRangeDates || []);
      return;
    }
    box.replaceChildren();
    box.setAttribute('data-sig', sig);

    const summary = typeof core.computeCumulativeStripSummary === 'function'
      ? core.computeCumulativeStripSummary(map, startKey, endKey)
      : {
        startDate: startKey, endDate: endKey, totalDays: 0, activeDays: 0, zeroDays: 0,
        intervalTotal: 0, grouping: 'daily', dailyEntries: [], segments: [], topPeaks: [],
        mergedPeakSpans: [], peakDay: null, peakWeek: null, concentration: null,
        concentrationOmittedReason: 'empty', ruler: { status: 'zero', pct: 0, value: 0, ticks: [] }
      };
    _lastCumSummary = summary;

    if (cumLockedKey && !summary.segments.some(s => s.key === cumLockedKey)) {
      cumLockedKey = null;
      cumExpandedWeekKey = null;
      box.setAttribute('data-sig', buildHeatRenderSig('cum', win, widthSig));
    }
    if (cumHoveredKey && !summary.segments.some(s => s.key === cumHoveredKey)) {
      cumHoveredKey = null;
    }

    const rangeDates = summary.dailyEntries.map(d => d.date);
    box._cachedRangeDates = rangeDates;
    const costAgg = calculateIntervalCost(map, rangeDates, activeCostModel, {
      mode: activeCostMode,
      todayStr: todayKey
    });
    const costText = formatUsdMetricDisplay(costAgg.totalCostUSD);

    const rootEl = document.createElement('div');
    rootEl.className = `cum-root${isNarrow ? ' is-narrow' : ''}`;
    rootEl.setAttribute('data-grouping', summary.grouping);
    rootEl.setAttribute('data-total-days', String(summary.totalDays));
    rootEl.setAttribute('data-interval-total', String(summary.intervalTotal));

    const headRow = document.createElement('div');
    headRow.className = 'cum-summary-head';

    const headLeft = document.createElement('div');
    headLeft.className = 'cum-head-left';

    const totalBig = document.createElement('span');
    totalBig.className = 'cum-total-big';
    totalBig.id = 'cum-head-total';
    totalBig.textContent = `${fmtYi(summary.intervalTotal)} Tokens`;
    totalBig.title = `${summary.intervalTotal.toLocaleString()} Tokens`;

    const metaText = document.createElement('span');
    metaText.className = 'cum-meta-text';
    metaText.id = 'cum-head-meta';
    const rangeTxt = t('tokens.cum.daysMeta', {
      start: formatCumShortDate(summary.startDate),
      end: formatCumShortDate(summary.endDate),
      total: summary.totalDays
    });
    const activeTxt = t('tokens.cum.activeMeta', { active: summary.activeDays, zero: summary.zeroDays });
    metaText.textContent = summary.totalDays < 7
      ? `${rangeTxt} · ${t('tokens.cum.recordDaysShort', { total: summary.totalDays })} · ${activeTxt}`
      : `${rangeTxt} · ${activeTxt}`;

    headLeft.appendChild(totalBig);
    headLeft.appendChild(metaText);

    const headCost = document.createElement('span');
    headCost.className = 'cum-head-cost';
    headCost.id = 'cum-head-cost';
    headCost.textContent = costText;
    headCost.title = formatUsdMetricTooltip(costAgg.totalCostUSD);

    headRow.appendChild(headLeft);
    headRow.appendChild(headCost);
    rootEl.appendChild(headRow);

    const rulerCard = document.createElement('div');
    rulerCard.className = 'cum-ruler-card';
    rulerCard.setAttribute('data-ruler-status', summary.ruler.status);

    const rulerTop = document.createElement('div');
    rulerTop.className = 'cum-ruler-top';
    const rulerLbl = document.createElement('span');
    rulerLbl.textContent = t('tokens.cum.rulerLabel');
    const rulerBadge = document.createElement('span');
    rulerBadge.className = 'cum-ruler-badge';
    rulerBadge.id = 'cum-ruler-badge';
    if (summary.ruler.status === 'zero') {
      rulerBadge.classList.add('is-zero');
      rulerBadge.textContent = t('tokens.cum.zeroVal');
    } else if (summary.ruler.status === 'below_min') {
      rulerBadge.classList.add('is-below-min');
      rulerBadge.textContent = t('tokens.cum.belowMin', { val: fmtYi(summary.intervalTotal) });
    } else if (summary.ruler.status === 'above_max') {
      rulerBadge.classList.add('is-above-max');
      rulerBadge.textContent = t('tokens.cum.aboveMax', { val: fmtYi(summary.intervalTotal) });
    } else {
      rulerBadge.textContent = fmtYi(summary.intervalTotal);
    }
    rulerTop.appendChild(rulerLbl);
    rulerTop.appendChild(rulerBadge);
    rulerCard.appendChild(rulerTop);

    const rulerWrap = document.createElement('div');
    rulerWrap.className = 'cum-ruler-track-wrap';
    const rulerTrack = document.createElement('div');
    rulerTrack.className = 'cum-ruler-track';
    rulerWrap.appendChild(rulerTrack);

    (summary.ruler.ticks || []).forEach((tk, idx, arr) => {
      const tickEl = document.createElement('div');
      tickEl.className = 'cum-ruler-tick';
      tickEl.style.left = `${tk.pct}%`;
      if (idx === 0) tickEl.setAttribute('data-edge', 'start');
      else if (idx === arr.length - 1) tickEl.setAttribute('data-edge', 'end');
      if (idx === 1 || idx === 3) tickEl.setAttribute('data-mid', 'true');
      const tickLbl = document.createElement('span');
      tickLbl.className = 'cum-ruler-tick-lbl';
      tickLbl.textContent = tk.label;
      tickEl.appendChild(tickLbl);
      rulerWrap.appendChild(tickEl);
    });

    const marker = document.createElement('div');
    marker.className = `cum-ruler-marker${summary.ruler.status === 'below_min' ? ' is-below-min' : ''}${summary.ruler.status === 'above_max' ? ' is-above-max' : ''}${summary.ruler.status === 'zero' ? ' is-zero' : ''}`;
    marker.id = 'cum-ruler-marker';
    marker.style.left = `${summary.ruler.pct.toFixed(2)}%`;
    marker.setAttribute('data-ruler-pct', summary.ruler.pct.toFixed(2));
    marker.setAttribute('data-ruler-status', summary.ruler.status);
    const tri = document.createElement('div');
    tri.className = 'cum-ruler-tri';
    marker.appendChild(tri);
    rulerWrap.appendChild(marker);
    rulerCard.appendChild(rulerWrap);
    rootEl.appendChild(rulerCard);

    if (summary.intervalTotal <= 0) {
      const emptyBox = document.createElement('div');
      emptyBox.className = 'cum-empty-state';
      emptyBox.id = 'cum-empty-state';
      const emptyTitle = document.createElement('div');
      emptyTitle.className = 'cum-empty-title';
      emptyTitle.textContent = t('tokens.cum.emptyTitle');
      const emptySub = document.createElement('div');
      emptySub.className = 'cum-empty-sub';
      emptySub.textContent = t('tokens.cum.emptySub', { days: summary.totalDays });
      emptyBox.appendChild(emptyTitle);
      emptyBox.appendChild(emptySub);
      rootEl.appendChild(emptyBox);
      box.appendChild(rootEl);
      updateSummaryBar('cum', rangeDates);
      return;
    }

    const stripSection = document.createElement('div');
    stripSection.className = 'cum-strip-section';

    const peakChipsRow = document.createElement('div');
    peakChipsRow.className = 'cum-peak-chips';
    peakChipsRow.id = 'cum-peak-chips';
    summary.mergedPeakSpans.forEach(sp => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `cum-peak-chip${cumLockedKey && sp.itemKeys.includes(cumLockedKey) ? ' is-active' : ''}`;
      const rangeStr = sp.startDate === sp.endDate
        ? formatCumShortDate(sp.startDate)
        : `${formatCumShortDate(sp.startDate)}–${formatCumShortDate(sp.endDate)}`;
      chip.textContent = t('tokens.cum.peakSpanFmt', {
        range: rangeStr,
        pct: sp.sharePct >= 10 ? sp.sharePct.toFixed(0) : sp.sharePct.toFixed(1)
      });
      chip.addEventListener('click', () => {
        const firstKey = sp.itemKeys[0];
        cumLockedKey = (cumLockedKey === firstKey) ? null : firstKey;
        if (summary.grouping === 'weekly') cumExpandedWeekKey = cumLockedKey;
        renderHeatmapCum();
      });
      peakChipsRow.appendChild(chip);
    });
    if (summary.grouping === 'weekly') {
      const grpHint = document.createElement('span');
      grpHint.className = 'cum-group-hint';
      grpHint.textContent = t('tokens.cum.weekGroupHint', { n: summary.segments.length });
      peakChipsRow.appendChild(grpHint);
    }
    stripSection.appendChild(peakChipsRow);

    const stripEl = document.createElement('div');
    stripEl.className = 'cum-strip';
    stripEl.id = 'cum-strip';

    const createSvgNode = tag => {
      if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
        return document.createElementNS('http://www.w3.org/2000/svg', tag);
      }
      return document.createElement(tag);
    };
    const connSvg = createSvgNode('svg');
    connSvg.setAttribute('class', 'cum-connectors-svg');
    connSvg.setAttribute('viewBox', '0 0 1000 18');
    connSvg.setAttribute('preserveAspectRatio', 'none');

    const axisRow = document.createElement('div');
    axisRow.className = 'cum-axis-row';
    axisRow.id = 'cum-axis-row';

    const isLight = typeof resolveEffectiveTheme === 'function' && resolveEffectiveTheme() === 'light';
    const segPaletteDark = [
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 42%, #0f172a)',
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 60%, #0f172a)',
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 78%, #0f172a)',
      'var(--ag-host-accent, var(--primary, #3274f6))'
    ];
    const segPaletteLight = [
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 58%, #ffffff)',
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 74%, #ffffff)',
      'color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 88%, #ffffff)',
      'var(--ag-host-accent, var(--primary, #3274f6))'
    ];
    const segPalette = isLight ? segPaletteLight : segPaletteDark;

    const showSegPop = (seg, anchorNode) => {
      const segDates = seg.days.map(d => d.date);
      const segCost = calculateIntervalCost(map, segDates, activeCostModel, { mode: activeCostMode, todayStr: todayKey });
      const costSuffix = segCost.totalCostUSD > 0 ? ` · ${formatUsdMetricDisplay(segCost.totalCostUSD, { detail: true })}` : '';
      const dateTitle = seg.startDate === seg.endDate
        ? seg.startDate
        : `${seg.startDate} – ${seg.endDate} (${seg.daysCount}d)`;
      heatPopDate.textContent = `${dateTitle}${t('heat.cumSuffix')}`;
      const deltaPrefix = summary.grouping === 'weekly' ? t('tokens.cum.weekSumLbl') : t('tokens.heat.cumDeltaLbl');
      heatPopVal.textContent = seg.tokens > 0
        ? `${deltaPrefix}: +${fmtYi(seg.tokens)} (${seg.sharePct.toFixed(1)}%)${costSuffix}`
        : `0 Tokens (0.0%)`;
      heatPopDet.innerHTML = `<span>${t('tokens.heat.cumTotalLbl')}: ${fmtYi(seg.cumulativeTokens)} Tokens (${summary.intervalTotal > 0 ? ((seg.cumulativeTokens / summary.intervalTotal) * 100).toFixed(1) : '0.0'}%)</span>`;
      heatPopDet.style.display = 'block';
      const r = readCompactNodeRect(anchorNode, { left: 100, top: 100, width: 20, height: 24 });
      positionCompactHeatPop(r);
    };

    const segNodeMap = new Map();
    const axisNodeMap = new Map();
    const connNodeMap = new Map();

    const syncCumActiveVisuals = () => {
      const focusKey = cumHoveredKey || cumLockedKey || null;
      summary.segments.forEach(s => {
        const segEl = segNodeMap.get(s.key);
        const axEl = axisNodeMap.get(s.key);
        const lnEl = connNodeMap.get(s.key);
        const isAct = Boolean(focusKey && s.key === focusKey);
        const isDim = Boolean(focusKey && s.key !== focusKey);
        if (segEl) {
          segEl.classList?.toggle?.('is-active', isAct);
          if (!segEl.classList?.toggle) {
            if (isAct) segEl.classList?.add?.('is-active'); else segEl.classList?.remove?.('is-active');
          }
          if (isDim) segEl.classList?.add?.('is-dimmed'); else segEl.classList?.remove?.('is-dimmed');
        }
        if (axEl) {
          if (isAct) axEl.classList?.add?.('is-active'); else axEl.classList?.remove?.('is-active');
        }
        if (lnEl) {
          const curCls = lnEl.getAttribute('class') || 'cum-conn-line';
          lnEl.setAttribute('class', isAct ? 'cum-conn-line is-active' : 'cum-conn-line');
        }
      });
    };

    let activeBarIdx = 0;
    let lastShownLblPct = -999;
    const totalSegs = summary.segments.length;

    summary.segments.forEach((seg, sIdx) => {
      const isActiveFocus = Boolean((cumHoveredKey || cumLockedKey) === seg.key);

      if (seg.tokens > 0 && seg.stripWidthPct > 0) {
        const segBtn = document.createElement('button');
        segBtn.type = 'button';
        segBtn.className = `cum-seg${seg.isPeak ? ' is-peak' : ''}${isActiveFocus ? ' is-active' : ''}`;
        segBtn.style.width = `${seg.stripWidthPct.toFixed(6)}%`;
        const colBg = seg.isPeak
          ? 'var(--ag-host-accent, var(--primary, #3274f6))'
          : segPalette[(seg.weekIdx * 2 + (activeBarIdx % 2)) % segPalette.length];
        segBtn.style.backgroundColor = colBg;
        segBtn.setAttribute('data-cum-key', seg.key);
        segBtn.setAttribute('data-tokens', String(seg.tokens));
        segBtn.setAttribute('data-width-pct', seg.stripWidthPct.toFixed(4));
        segBtn.setAttribute('data-cum-tokens', String(seg.cumulativeTokens));
        segBtn.setAttribute('aria-label', `${seg.startDate === seg.endDate ? seg.startDate : `${seg.startDate}–${seg.endDate}`}: ${fmtYi(seg.tokens)} (${seg.sharePct.toFixed(1)}%), ${t('tokens.heat.cumTotalLbl')} ${fmtYi(seg.cumulativeTokens)}`);

        if (!isNarrow && seg.stripWidthPct >= 10) {
          const lbl = document.createElement('span');
          lbl.className = 'cum-seg-lbl';
          lbl.textContent = seg.isPeak
            ? `${formatCumShortDate(seg.startDate)} ${seg.sharePct.toFixed(0)}%`
            : formatCumShortDate(seg.startDate);
          segBtn.appendChild(lbl);
        }

        const onEnter = () => {
          cumHoveredKey = seg.key;
          syncCumActiveVisuals();
          showSegPop(seg, segBtn);
        };
        const onLeave = () => {
          if (cumHoveredKey === seg.key) cumHoveredKey = null;
          syncCumActiveVisuals();
          hidePopover();
        };
        const onClick = () => {
          cumLockedKey = (cumLockedKey === seg.key) ? null : seg.key;
          cumExpandedWeekKey = cumLockedKey && summary.grouping === 'weekly' ? cumLockedKey : null;
          renderHeatmapCum();
        };
        segBtn.addEventListener('mouseenter', onEnter);
        segBtn.addEventListener('focus', onEnter);
        segBtn.addEventListener('mouseleave', onLeave);
        segBtn.addEventListener('blur', onLeave);
        segBtn.addEventListener('click', onClick);

        stripEl.appendChild(segBtn);
        segNodeMap.set(seg.key, segBtn);
        activeBarIdx += 1;

        const connLine = createSvgNode('line');
        connLine.setAttribute('class', `cum-conn-line${isActiveFocus ? ' is-active' : ''}`);
        connLine.setAttribute('data-cum-key', seg.key);
        connLine.setAttribute('x1', (seg.stripCenterPct * 10).toFixed(2));
        connLine.setAttribute('y1', '0');
        connLine.setAttribute('x2', (seg.equidistantPct * 10).toFixed(2));
        connLine.setAttribute('y2', '18');
        connSvg.appendChild(connLine);
        connNodeMap.set(seg.key, connLine);
      }

      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = `cum-axis-slot${seg.isZero ? ' is-zero' : ''}${isActiveFocus ? ' is-active' : ''}`;
      slotBtn.style.left = `${seg.equidistantPct.toFixed(4)}%`;
      slotBtn.setAttribute('data-cum-key', seg.key);
      if (seg.isZero) slotBtn.setAttribute('data-zero', 'true');
      slotBtn.setAttribute('aria-label', `${seg.startDate}: ${seg.isZero ? '0 Tokens' : fmtYi(seg.tokens)}`);

      if (seg.isZero) {
        const zMark = document.createElement('span');
        zMark.className = 'cum-axis-zero';
        zMark.textContent = '✕';
        slotBtn.appendChild(zMark);
      } else {
        const dot = document.createElement('span');
        dot.className = `cum-axis-dot${seg.isPeak ? ' is-peak' : ''}`;
        slotBtn.appendChild(dot);
      }

      const isFirst = sIdx === 0;
      const isLast = sIdx === totalSegs - 1;
      const canPlaceMid = !isFirst && !isLast && (seg.equidistantPct - lastShownLblPct >= 14) && (100 - seg.equidistantPct >= 11);
      if (isFirst || isLast || (canPlaceMid && (seg.isZero || seg.isPeak))) {
        const lbl = document.createElement('span');
        lbl.className = 'cum-axis-lbl';
        lbl.textContent = seg.isZero ? `${formatCumShortDate(seg.startDate)}(0)` : formatCumShortDate(seg.startDate);
        slotBtn.appendChild(lbl);
        lastShownLblPct = seg.equidistantPct;
      }

      const onAxisEnter = () => {
        cumHoveredKey = seg.key;
        syncCumActiveVisuals();
        showSegPop(seg, slotBtn);
      };
      const onAxisLeave = () => {
        if (cumHoveredKey === seg.key) cumHoveredKey = null;
        syncCumActiveVisuals();
        hidePopover();
      };
      const onAxisClick = () => {
        cumLockedKey = (cumLockedKey === seg.key) ? null : seg.key;
        cumExpandedWeekKey = cumLockedKey && summary.grouping === 'weekly' ? cumLockedKey : null;
        renderHeatmapCum();
      };
      slotBtn.addEventListener('mouseenter', onAxisEnter);
      slotBtn.addEventListener('focus', onAxisEnter);
      slotBtn.addEventListener('mouseleave', onAxisLeave);
      slotBtn.addEventListener('blur', onAxisLeave);
      slotBtn.addEventListener('click', onAxisClick);

      axisRow.appendChild(slotBtn);
      axisNodeMap.set(seg.key, slotBtn);
    });

    stripSection.appendChild(stripEl);
    stripSection.appendChild(connSvg);
    stripSection.appendChild(axisRow);
    rootEl.appendChild(stripSection);

    const concRow = document.createElement('div');
    concRow.className = `cum-conclusion-row${summary.concentrationOmittedReason === 'insufficient_days' ? ' is-insufficient' : ''}`;
    concRow.id = 'cum-conclusion-row';
    const concParts = [];
    if (summary.concentration) {
      concParts.push(t('tokens.cum.concLine', {
        start: formatCumShortDate(summary.concentration.startDate),
        end: formatCumShortDate(summary.concentration.endDate),
        n: summary.concentration.daysCount,
        pct: summary.concentration.sharePct.toFixed(1)
      }));
    } else if (summary.concentrationOmittedReason === 'insufficient_days') {
      concParts.push(t('tokens.cum.concInsufficient'));
    }
    if (summary.grouping === 'weekly' && summary.peakWeek) {
      concParts.push(t('tokens.cum.peakWeekFmt', {
        range: `${formatCumShortDate(summary.peakWeek.startDate)}–${formatCumShortDate(summary.peakWeek.endDate)}`,
        val: fmtYi(summary.peakWeek.tokens),
        pct: summary.peakWeek.sharePct.toFixed(1)
      }));
    } else if (summary.peakDay) {
      concParts.push(t('tokens.cum.peakDayFmt', {
        date: formatCumShortDate(summary.peakDay.date),
        val: fmtYi(summary.peakDay.tokens),
        pct: summary.peakDay.sharePct.toFixed(1)
      }));
    }
    concRow.textContent = concParts.join(' · ');
    rootEl.appendChild(concRow);

    const lockedSeg = cumLockedKey ? summary.segments.find(s => s.key === cumLockedKey) : null;
    if (lockedSeg) {
      const insp = document.createElement('div');
      insp.className = 'cum-inspector';
      insp.id = 'cum-inspector';

      const inspTop = document.createElement('div');
      inspTop.className = 'cum-insp-top';

      const metrics = document.createElement('div');
      metrics.className = 'cum-insp-metrics';
      const titleDate = lockedSeg.startDate === lockedSeg.endDate
        ? lockedSeg.startDate
        : `${lockedSeg.startDate} – ${lockedSeg.endDate}`;
      const deltaTitle = summary.grouping === 'weekly' ? t('tokens.cum.weekSumLbl') : t('tokens.heat.cumDeltaLbl');
      metrics.innerHTML = `<strong>${titleDate}</strong><span>${deltaTitle}: <strong>+${fmtYi(lockedSeg.tokens)}</strong></span><span>${t('tokens.cum.shareLbl')}: <strong>${lockedSeg.sharePct.toFixed(1)}%</strong></span><span>${t('tokens.heat.cumTotalLbl')}: <strong>${fmtYi(lockedSeg.cumulativeTokens)}</strong></span>`;

      const actions = document.createElement('div');
      actions.className = 'cum-insp-actions';

      if (summary.grouping === 'weekly' && lockedSeg.days.length > 0) {
        const isExpanded = cumExpandedWeekKey === lockedSeg.key;
        const expBtn = document.createElement('button');
        expBtn.type = 'button';
        expBtn.className = 'cum-mini-btn';
        expBtn.id = 'cum-btn-expand-days';
        expBtn.textContent = isExpanded
          ? t('tokens.cum.collapseDays')
          : t('tokens.cum.expandDays', { n: lockedSeg.days.length });
        expBtn.addEventListener('click', () => {
          cumExpandedWeekKey = isExpanded ? null : lockedSeg.key;
          renderHeatmapCum();
        });
        actions.appendChild(expBtn);
      }

      const locBtn = document.createElement('button');
      locBtn.type = 'button';
      locBtn.className = 'cum-mini-btn';
      locBtn.id = 'cum-btn-locate-daily';
      locBtn.textContent = t('tokens.cum.locateDaily');
      locBtn.addEventListener('click', () => {
        const targetDay = lockedSeg.days && lockedSeg.days.length
          ? lockedSeg.days.slice().sort((a, b) => b.tokens - a.tokens)[0].date
          : lockedSeg.startDate;
        locateDayInDailyHeatmap(targetDay);
      });
      actions.appendChild(locBtn);

      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'cum-mini-btn';
      clrBtn.id = 'cum-btn-clear-lock';
      clrBtn.textContent = t('tokens.cum.clearLock');
      clrBtn.addEventListener('click', () => { clearCumLockAndRefresh(); });
      actions.appendChild(clrBtn);

      inspTop.appendChild(metrics);
      inspTop.appendChild(actions);
      insp.appendChild(inspTop);

      if (summary.grouping === 'weekly' && cumExpandedWeekKey === lockedSeg.key && lockedSeg.days.length > 0) {
        const daysList = document.createElement('div');
        daysList.className = 'cum-week-days';
        daysList.id = 'cum-week-days';
        lockedSeg.days.forEach(dayObj => {
          const dayBtn = document.createElement('button');
          dayBtn.type = 'button';
          dayBtn.className = `cum-day-row-btn${cumLinkedDailyDate === dayObj.date ? ' is-active' : ''}`;
          dayBtn.setAttribute('data-day-date', dayObj.date);
          const leftD = document.createElement('span');
          leftD.textContent = formatCumShortDate(dayObj.date);
          const rightD = document.createElement('span');
          rightD.textContent = dayObj.tokens > 0
            ? `${fmtYi(dayObj.tokens)} (${dayObj.sharePct.toFixed(1)}%)`
            : t('tokens.cum.zeroDayBadge');
          dayBtn.appendChild(leftD);
          dayBtn.appendChild(rightD);
          dayBtn.addEventListener('click', () => locateDayInDailyHeatmap(dayObj.date));
          daysList.appendChild(dayBtn);
        });
        insp.appendChild(daysList);
      }

      rootEl.appendChild(insp);
    }

    box.appendChild(rootEl);
    updateSummaryBar('cum', rangeDates);
  }

  function updateSummaryBar(viewType, dateKeys = []) {
    const sumTokensEl = el('h-sum-tokens');
    const sumCostEl = el('h-sum-cost');
    const sumTokensWrap = el('h-sum-tokens-wrap');
    const sumCostWrap = el('h-sum-cost-wrap');
    const sumDailyAvgEl = el('h-sum-daily-avg');
    const sumActiveAvgEl = el('h-sum-active-avg');
    const subRatioWrapEl = el('h-sum-sub-ratio-wrap');
    const subRatioEl = el('h-sum-sub-ratio');
    if (!sumTokensEl || !sumCostEl) return;

    const isCum = viewType === 'cum';
    if (sumTokensWrap) sumTokensWrap.style.display = isCum ? 'none' : '';
    if (sumCostWrap) sumCostWrap.style.display = isCum ? 'none' : '';

    const win = computeTimelineWindow();
    const todayStr = formatLocalYmd(win.today);
    const costAgg = calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, dateKeys, activeCostModel, {
      mode: activeCostMode,
      todayStr
    });

    sumTokensEl.textContent = `${fmtYi(costAgg.totalTokens)} Tokens`;
    sumCostEl.textContent = formatUsdMetricDisplay(costAgg.totalCostUSD);
    sumCostEl.title = formatUsdMetricTooltip(costAgg.totalCostUSD);
    sumDailyAvgEl.textContent = `$${costAgg.dailyAverageUSD.toFixed(2)}`;
    sumActiveAvgEl.textContent = t('heat.activeDays', { avg: costAgg.activeDailyAverageUSD.toFixed(2), days: costAgg.activeDays });

    if ((viewType === 'monthly' || viewType === 'yearly') && subRatioWrapEl && subRatioEl) {
      const plan = resolveEffectivePlanStatus(ANTIGRAVITY_TOKEN_DATA.planStatus, ANTIGRAVITY_TOKEN_DATA.customPlanSettings);
      const paidVal = plan.actualPricePaid ?? plan.pricePaid ?? plan.officialPriceMonthly ?? null;
      const isZeroCost = plan.isZeroExtraCost || paidVal === 0;
      if (!isZeroCost && paidVal > 0 && costAgg.totalCostUSD > 0) {
        const subMonthlyUSD = convertCurrencyUi(paidVal, plan.currency || 'USD', 'USD', plan.region)
          ?? (plan.actualPricePaidUSD || (plan.actualPricePaidCNY ? plan.actualPricePaidCNY / 6.72 : paidVal));
        if (subMonthlyUSD > 0) {
          const ratio = (costAgg.totalCostUSD / (viewType === 'yearly' ? subMonthlyUSD * 12 : subMonthlyUSD)).toFixed(1);
          subRatioEl.textContent = t('heat.roi', { ratio });
          subRatioWrapEl.style.display = 'inline-flex';
        } else {
          subRatioWrapEl.style.display = 'none';
        }
      } else {
        subRatioWrapEl.style.display = 'none';
      }
    } else if (subRatioWrapEl) {
      subRatioWrapEl.style.display = 'none';
    }
  }

  function renderHeatmapMonthly(forceRebuild = false, explicitCfg = null) {
    const box = el('h-monthly-box');
    if (!box) return;

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rawW = readCompactScrollBoxWidth(scrollBox, 0, Boolean(forceRebuild));
    const W = rawW > 200 ? Math.floor(rawW - 16) : 670;
    const H = 95;

    const config = omHmLoadHeatThresholdConfig(explicitCfg);
    const palette = typeof getEffectiveHeatmapScale === 'function' ? getEffectiveHeatmapScale() : [];
    const win = computeTimelineWindow();
    const sig = buildHeatRenderSig('monthly', win, `${heatMonthOffset}:${W}:${config.mode},${config.thresholdsM.join(',')}`, palette);
    if (!forceRebuild && box.children.length > 0 && box.getAttribute('data-sig') === sig) {
      syncCompactHeatLegend(box._classicRanges);
      updateSummaryBar('monthly', box._cachedSummaryDates || []);
      return;
    }
    box.replaceChildren();
    box.setAttribute('data-sig', sig);

    const today = win.today;
    const todayKey = formatLocalYmd(today);
    const dailyValues = Object.entries(ANTIGRAVITY_TOKEN_DATA.dailyMap || {})
      .filter(([k]) => !todayKey || k <= todayKey)
      .map(([, rec]) => rec?.total);
    const spec = omHmBuildClassicScaleSpec(dailyValues, config);
    const useLevels = !spec.fallbackToAbsolute && palette.length === 5;
    box._classicRanges = useLevels ? spec.exactLabels : null;
    syncCompactHeatLegend(box._classicRanges);

    const targetDate = new Date(today.getFullYear(), today.getMonth() + heatMonthOffset, 1);
    const targetYear = targetDate.getFullYear();
    const targetMonth = targetDate.getMonth();
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();

    const gap = 5;
    let bestR = 1, bestC = daysInMonth, bestS = 0;
    for (let r = 1; r <= 7; r++) {
      const c = Math.ceil(daysInMonth / r);
      const s = Math.min((W - (c - 1) * gap) / c, (H - (r - 1) * gap) / r);
      if (s > bestS) {
        bestS = s;
        bestR = r;
        bestC = c;
      }
    }
    bestS = Math.floor(bestS);
    const showDayNum = bestS >= 22;

    const grid = document.createElement('div');
    grid.className = 'heat-month-grid';
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${bestC}, ${bestS}px)`;
    grid.style.gridAutoRows = `${bestS}px`;
    grid.style.gap = `${gap}px`;
    grid.style.justifyContent = 'center';
    grid.style.alignContent = 'center';
    grid.style.height = `${H}px`;

    const dateKeys = [];
    const firstKey = win.firstStr && win.firstStr !== '--' ? win.firstStr : '';
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(targetYear, targetMonth, day);
      const k = formatLocalYmd(d);
      dateKeys.push(k);
      const isFuture = Boolean(todayKey && k > todayKey);
      const isToday = k === todayKey;
      const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
      const tokens = rec ? rec.total : 0;
      const isUnactivated = !isFuture && tokens === 0 && Boolean(firstKey && k < firstKey);
      const lvl = (!isFuture && tokens > 0) ? (useLevels ? spec.resolveLevel(tokens) : getLvl(tokens)) : 0;
      const contCol = (!isFuture && tokens > 0 && (useLevels || typeof getContinuousHeatColor === 'function'))
        ? (useLevels ? palette[lvl] : getContinuousHeatColor(tokens, 'heat'))
        : null;

      const isDayFiltered = Boolean(typeof state !== 'undefined' && state?.csiSelectedDate && k === state.csiSelectedDate);
      const cell = document.createElement('div');
      cell.className = `heat-month-cell heat-cell lvl-${lvl}${isFuture ? ' is-future' : ''}${isUnactivated ? ' is-unactivated' : ''}${isToday ? ' is-today' : ''}${isDayFiltered ? ' is-day-filtered' : ''}`;
      cell.setAttribute('data-level', String(lvl));
      cell.style.width = `${bestS}px`;
      cell.style.height = `${bestS}px`;
      cell.style.backgroundColor = contCol || (palette[lvl] || '');
      if (contCol) cell.setAttribute('data-heat-color', contCol);
      cell.setAttribute('data-date', k);
      cell.setAttribute('data-tokens', String(tokens));

      if (showDayNum) {
        const numSpan = document.createElement('span');
        numSpan.className = 'heat-month-cell-num';
        numSpan.textContent = String(day);
        cell.appendChild(numSpan);
      }

      const showPop = () => {
        const costInfo = getDailyModelCost(rec, k, activeCostModel, { mode: activeCostMode });
        const costStr = costInfo.costUSD > 0 ? ` · ${formatUsdMetricDisplay(costInfo.costUSD, { detail: true })}` : '';
        const mDateLabel = (() => {
          try {
            const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(currentPanelLanguage) : currentPanelLanguage;
            const formatted = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(targetYear, targetMonth, day));
            return typeof isolateRtlNumericSegments === 'function' ? isolateRtlNumericSegments(formatted, currentPanelLanguage) : formatted;
          } catch {
            return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          }
        })();
        heatPopDate.textContent = `${mDateLabel}${isToday ? t('heat.today') : ''}`;
        const mBreakdown = rec ? resolveHeatDailyBreakdown(rec, tokens) : null;
        const mDisplayTokens = mBreakdown ? mBreakdown.total : tokens;
        heatPopVal.textContent = mDisplayTokens > 0
          ? `${fmtYi(mDisplayTokens)} Tokens${costStr}`
          : (isFuture ? t('heat.future') : (isUnactivated ? t('tokens.heat.unactivatedTip') : '0 Tokens'));
        if (rec && mBreakdown) {
          heatPopDet.innerHTML = `
            <div class="pop-det-col"><span class="pop-det-val">Prompt: ${fmtYi(mBreakdown.prompt)}</span><span class="pop-det-trans">${t('heat.prompt')}</span></div>
            <div class="pop-det-col"><span class="pop-det-val">Output: ${fmtYi(mBreakdown.output)}</span><span class="pop-det-trans">${t('heat.output')}</span></div>
            <div class="pop-det-col"><span class="pop-det-val">Cache: ${fmtYi(mBreakdown.cache)}</span><span class="pop-det-trans">${t('heat.cache')}</span></div>
          `.trim();
          heatPopDet.style.display = 'flex';
        } else {
          heatPopDet.style.display = 'none';
        }
        const r = readCompactNodeRect(cell, { left: 0, top: 0, width: bestS, height: bestS });
        positionCompactHeatPop(r);
      };

      cell.addEventListener('mouseenter', showPop);
      cell.addEventListener('mouseleave', hidePopover);
      cell.addEventListener('click', () => {
        showPop();
        if (!isFuture && typeof handleHeatmapDaySelected === 'function') {
          handleHeatmapDaySelected(k);
        }
      });

      grid.appendChild(cell);
    }

    box.appendChild(grid);
    box._cachedSummaryDates = dateKeys;
    updateSummaryBar('monthly', dateKeys);
  }

  function renderHeatmapYearly(forceRebuild = false) {
    const box = el('h-yearly-box');
    if (!box) return;

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rawW = readCompactScrollBoxWidth(scrollBox, 0, Boolean(forceRebuild));
    const W = rawW > 200 ? Math.floor(rawW - 16) : 670;
    const H = 98;

    const scale = getEffectiveHeatmapScale();
    const win = computeTimelineWindow();
    const sig = buildHeatRenderSig('yearly', win, `${heatYearOffset}:${W}`);
    if (!forceRebuild && box.children.length > 0 && box.getAttribute('data-sig') === sig) {
      updateSummaryBar('yearly', box._cachedSummaryDates || []);
      return;
    }
    box.replaceChildren();
    box.setAttribute('data-sig', sig);
    const today = win.today;
    const thisYear = today.getFullYear();
    const thisMonth = today.getMonth();
    const targetYear = thisYear + heatYearOffset;
    const firstYm = (win.firstStr && win.firstStr.length >= 7 && win.firstStr !== '--') ? win.firstStr.slice(0, 7) : '';

    const monthsData = [];
    const allYearDates = [];
    let maxMonthTokens = 0;

    for (let m = 0; m < 12; m++) {
      const daysCount = new Date(targetYear, m + 1, 0).getDate();
      let mTokens = 0;
      const mDates = [];
      for (let d = 1; d <= daysCount; d++) {
        const dateObj = new Date(targetYear, m, d);
        const k = formatLocalYmd(dateObj);
        mDates.push(k);
        allYearDates.push(k);
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) mTokens += rec.total;
      }
      const isCurrent = (targetYear === thisYear && m === thisMonth);
      const isFuture = (targetYear > thisYear || (targetYear === thisYear && m > thisMonth));
      const ym = `${targetYear}-${String(m + 1).padStart(2, '0')}`;
      const isUnactivated = !isFuture && mTokens === 0 && Boolean(firstYm && ym < firstYm);
      if (!isFuture && mTokens > maxMonthTokens) {
        maxMonthTokens = mTokens;
      }
      const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const localizedMonth = (() => {
        try {
          const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(currentPanelLanguage) : currentPanelLanguage;
          return new Intl.DateTimeFormat(loc, { month: 'short' }).format(new Date(targetYear, m, 15));
        } catch {
          return shortMonthsEn[m] || `${m + 1}`;
        }
      })();
      monthsData.push({
        monthIndex: m,
        monthName: localizedMonth,
        tokens: mTokens,
        dates: mDates,
        isCurrent,
        isFuture,
        isUnactivated
      });
    }

    const core = globalThis.__AGContextMeterCore || {};
    const env = typeof core.resolveScaleEnvelope === 'function'
      ? core.resolveScaleEnvelope(maxMonthTokens, 'yearly')
      : { tier: '1B', label: '1B', anchor: 1e9, dCap: 58, refRings: [1e6, 10e6, 100e6, 1e9], overflowThreshold: 1e9 };
    box.setAttribute('data-scale-tier', env.tier || '');

    const createSvgNode = tag => {
      if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
        return document.createElementNS('http://www.w3.org/2000/svg', tag);
      }
      return document.createElement(tag);
    };

    const svg = createSvgNode('svg');
    svg.setAttribute('class', 'heat-yearly-svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));

    const refZoneW = Math.min(70, Math.max(52, Math.round(W * 0.11)));
    const monthsWidth = Math.max(200, W - refZoneW);
    const colW = monthsWidth / 12;
    const cy = 40;
    const labelY = H - 7;

    const nonFutureTokens = monthsData.filter(x => !x.isFuture).map(x => x.tokens);
    const allowPeak = typeof core.shouldShowYearlyPeakBadge === 'function'
      ? core.shouldShowYearlyPeakBadge(nonFutureTokens)
      : false;

    let rawPeakIdx = -1;
    let peakTokens = 0;
    monthsData.forEach(item => {
      if (!item.isFuture && item.tokens > peakTokens) {
        peakTokens = item.tokens;
        rawPeakIdx = item.monthIndex;
      }
    });
    const peakMonthIndex = allowPeak ? rawPeakIdx : -1;

    const refGroup = createSvgNode('g');
    refGroup.setAttribute('class', 'yearly-ref-rings');
    const refCx = monthsWidth + refZoneW / 2;
    const ringsList = Array.isArray(env.refRings) && env.refRings.length ? env.refRings : [env.anchor];
    ringsList.forEach(ringVal => {
      const rInfo = typeof core.mapBubbleDiameter === 'function'
        ? core.mapBubbleDiameter(ringVal, env)
        : { radius: 20 };
      const ringCircle = createSvgNode('circle');
      ringCircle.setAttribute('cx', String(refCx));
      ringCircle.setAttribute('cy', String(cy));
      ringCircle.setAttribute('r', rInfo.radius.toFixed(2));
      ringCircle.setAttribute('fill', 'none');
      ringCircle.setAttribute('stroke', 'rgba(148,163,184,0.28)');
      ringCircle.setAttribute('stroke-width', '1');
      ringCircle.setAttribute('stroke-dasharray', '2,2');
      refGroup.appendChild(ringCircle);
    });
    const refCaption = createSvgNode('text');
    refCaption.setAttribute('x', String(refCx));
    refCaption.setAttribute('y', String(labelY));
    refCaption.setAttribute('text-anchor', 'middle');
    refCaption.setAttribute('font-size', '9');
    refCaption.setAttribute('fill', 'var(--ag-text-muted)');
    refCaption.textContent = env.label || '';
    refGroup.appendChild(refCaption);
    svg.appendChild(refGroup);

    monthsData.forEach((item, idx) => {
      const cx = colW * idx + colW / 2;
      const g = createSvgNode('g');
      g.setAttribute('class', 'heat-yearly-bubble-group');
      g.setAttribute('data-month', String(item.monthIndex + 1));
      g.setAttribute('data-tokens', String(item.tokens));
      g.style.animationDelay = `${idx * 20}ms`;

      const hitRect = createSvgNode('rect');
      hitRect.setAttribute('class', 'bubble-hit-area');
      hitRect.setAttribute('x', String(colW * idx));
      hitRect.setAttribute('y', '0');
      hitRect.setAttribute('width', String(colW));
      hitRect.setAttribute('height', String(H));
      hitRect.setAttribute('fill', 'transparent');
      g.appendChild(hitRect);

      let radius = 2.5;
      let fillCol = scale[0] || '#27272a';
      let isOverflow = false;
      if (item.isFuture) {
        radius = 8.0;
        fillCol = 'transparent';
      } else if (item.tokens > 0) {
        const bInfo = typeof core.mapBubbleDiameter === 'function'
          ? core.mapBubbleDiameter(item.tokens, env)
          : { radius: 14, diameter: 28, overflow: false };
        radius = bInfo.radius;
        isOverflow = Boolean(bInfo.overflow);
        fillCol = (typeof getContinuousHeatColor === 'function' ? getContinuousHeatColor(item.tokens, 'yearly') : null) || scale[2];
      }

      if (isOverflow) {
        const glowRing = createSvgNode('circle');
        glowRing.setAttribute('class', 'bubble-overflow-glow');
        glowRing.setAttribute('cx', String(cx));
        glowRing.setAttribute('cy', String(cy));
        glowRing.setAttribute('r', (radius + 2.5).toFixed(2));
        glowRing.setAttribute('fill', 'none');
        glowRing.setAttribute('stroke', 'var(--om-hm-outline, #ffffff)');
        glowRing.setAttribute('stroke-width', '2');
        glowRing.setAttribute('opacity', '0.78');
        g.appendChild(glowRing);
      }

      const circle = createSvgNode('circle');
      circle.setAttribute('class', 'bubble-main');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', radius.toFixed(2));
      circle.setAttribute('data-diameter', (radius * 2).toFixed(2));
      circle.setAttribute('fill', fillCol);
      if (item.isUnactivated) {
        circle.setAttribute('opacity', '0.35');
      }
      circle.setAttribute('stroke', item.isFuture
        ? '#3F3F46'
        : (item.monthIndex === peakMonthIndex ? 'var(--ag-text-primary)' : 'rgba(255,255,255,0.10)'));
      circle.setAttribute('stroke-width', item.monthIndex === peakMonthIndex ? '2' : '1');

      if (item.isFuture) {
        circle.setAttribute('stroke-dasharray', '2,2');
      }

      g.appendChild(circle);

      if (item.isCurrent) {
        const activeRing = createSvgNode('circle');
        activeRing.setAttribute('class', 'bubble-current-ring');
        activeRing.setAttribute('cx', String(cx));
        activeRing.setAttribute('cy', String(cy));
        activeRing.setAttribute('r', (radius + 3.5).toFixed(2));
        activeRing.setAttribute('fill', 'none');
        activeRing.setAttribute('stroke', 'var(--ag-custom-token-accent, var(--ag-host-accent, var(--primary, #3274f6)))');
        activeRing.setAttribute('stroke-width', '1.5');
        activeRing.setAttribute('stroke-dasharray', '3,3');
        g.appendChild(activeRing);
      }

      if (item.monthIndex === peakMonthIndex && item.tokens > 0) {
        const peakBadge = createSvgNode('text');
        peakBadge.setAttribute('class', 'bubble-peak-badge');
        peakBadge.setAttribute('x', String(cx));
        peakBadge.setAttribute('y', String(Math.max(8, cy - radius - 4)));
        peakBadge.setAttribute('text-anchor', 'middle');
        peakBadge.setAttribute('font-size', '8.5');
        peakBadge.setAttribute('font-weight', '600');
        peakBadge.setAttribute('fill', 'var(--ag-custom-token-accent, var(--ag-host-accent, var(--primary, #3274f6)))');
        peakBadge.textContent = t('tokens.heat.peakBadge');
        g.appendChild(peakBadge);
      }

      const text = createSvgNode('text');
      text.setAttribute('class', 'bubble-month-lbl');
      text.setAttribute('x', String(cx));
      text.setAttribute('y', String(labelY));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', colW < 34 ? '8.5' : '10');
      text.setAttribute('fill', item.isCurrent ? 'var(--ag-text-primary)' : 'var(--ag-text-muted)');
      text.setAttribute('font-weight', item.isCurrent ? '600' : '400');
      text.textContent = item.monthName;
      g.appendChild(text);

      const showPop = () => {
        const costAgg = calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, item.dates, activeCostModel, {
          mode: activeCostMode,
          todayStr: formatLocalYmd(win.today)
        });
        const costStr = costAgg.totalCostUSD > 0 ? ` · ${formatUsdMetricDisplay(costAgg.totalCostUSD, { detail: true })}` : '';
        const yearMonthLabel = (() => {
          try {
            const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(currentPanelLanguage) : currentPanelLanguage;
            return new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short' }).format(new Date(targetYear, item.monthIndex, 15));
          } catch {
            return `${item.monthName} ${targetYear}`;
          }
        })();
        heatPopDate.textContent = `${yearMonthLabel}${item.isCurrent ? t('heatmap.pop.inProgress') : (item.monthIndex === peakMonthIndex ? t('heatmap.pop.peak') : '')}`;
        heatPopVal.textContent = item.tokens > 0
          ? `${fmtYi(item.tokens)} Tokens${costStr}`
          : (item.isFuture ? t('heatmap.pop.future') : (item.isUnactivated ? t('tokens.heat.unactivatedTip') : '0 Tokens'));
        heatPopDet.innerHTML = `<span>${t('heatmap.pop.monthlyDet', { avg: costAgg.dailyAverageUSD.toFixed(2), days: costAgg.activeDays })}</span>`;
        heatPopDet.style.display = 'block';

        const r = readCompactNodeRect(g, { left: cx, top: cy, width: radius * 2, height: radius * 2 });
        positionCompactHeatPop(r);
      };

      g.addEventListener('mouseenter', showPop);
      g.addEventListener('mouseleave', hidePopover);
      g.addEventListener('click', showPop);

      svg.appendChild(g);
    });

    box.appendChild(svg);
    box._cachedSummaryDates = allYearDates;
    updateSummaryBar('yearly', allYearDates);
  }

  computeTimelineWindow();
  void syncTokenHistoryFromHost();

  function resolveDisplayStatus(d, session) {
    const ec = d?.errorClassification;
    let kind = ec?.kind || (d?.exceeded ? 'context_overflow' : d?.network ? 'network_error' : d?.error ? 'unknown' : 'none');

    if (d?.exceeded) kind = 'context_overflow';

    if (kind === 'context_overflow' || d?.exceeded) {
      const sLimit = d?.serviceLimit || ec?.serviceLimit;
      const limStatus = sLimit ? t('diag.ctx.statusLim', { lim: short(sLimit) }) : '';
      const limTakeaway = sLimit ? t('diag.ctx.statusLim', { lim: fmt(sLimit) }) : '';
      return {
        kind: 'context_overflow',
        badgeText: t('diag.ctx.badge'),
        amountText: t('diag.ctx.amount'),
        keyBadgeText: t('diag.ctx.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.ctx.hover'),
        tipTitle: t('diag.ctx.tipTitle'),
        tipPct: t('diag.ctx.tipPct'),
        tipDetail: sLimit ? t('diag.ctx.tipDetailLim', { lim: fmtBubbleToken(sLimit) }) : t('diag.ctx.tipDetailDef'),
        statusText: t('diag.ctx.status', { lim: limStatus }),
        keyTakeaway: t('diag.ctx.takeaway', { lim: limTakeaway }),
        isError: true,
        isOverflow: true
      };
    }

    if (kind === 'quota_exhausted') {
      const pool = ec?.modelOrPool || d?.model || t('diag.quota.defPool');
      const resetStr = ec?.resetTimeZh ? t('diag.quota.reset', { time: ec.resetTimeZh }) : '';
      return {
        kind: 'quota_exhausted',
        badgeText: t('diag.quota.badge'),
        amountText: t('diag.quota.amount'),
        keyBadgeText: t('diag.quota.badge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.quota.hover'),
        tipTitle: t('diag.quota.tipTitle'),
        tipPct: t('diag.quota.tipPct'),
        tipDetail: t('diag.quota.tipDetail', { pool, reset: resetStr }),
        statusText: t('diag.quota.status', { pool, reset: resetStr }),
        keyTakeaway: t('diag.quota.takeaway', { pool, reset: resetStr }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'rate_limited') {
      const retryStr = ec?.retryAfterSec ? t('diag.rate.retry', { sec: ec.retryAfterSec }) : '';
      return {
        kind: 'rate_limited',
        badgeText: t('diag.rate.badge'),
        amountText: t('diag.rate.amount'),
        keyBadgeText: t('diag.rate.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.rate.hover'),
        tipTitle: t('diag.rate.tipTitle'),
        tipPct: t('diag.rate.tipPct'),
        tipDetail: t('diag.rate.tipDetail', { retry: retryStr }),
        statusText: t('diag.rate.status', { retry: retryStr }),
        keyTakeaway: t('diag.rate.takeaway', { retry: retryStr }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'network_error' || d?.network) {
      const cleanDiag = ec?.diagnostic || t('diag.net.defDiag');
      return {
        kind: 'network_error',
        badgeText: t('diag.net.badge'),
        amountText: t('diag.net.amount'),
        keyBadgeText: t('diag.net.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.net.hover'),
        tipTitle: t('diag.net.tipTitle'),
        tipPct: t('diag.net.tipPct'),
        tipDetail: t('diag.net.tipDetail', { diag: cleanDiag }),
        statusText: t('diag.net.status', { diag: cleanDiag }),
        keyTakeaway: t('diag.net.takeaway', { diag: cleanDiag }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'auth_error') {
      return {
        kind: 'auth_error',
        badgeText: t('diag.auth.badge'),
        amountText: t('diag.auth.amount'),
        keyBadgeText: t('diag.auth.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.auth.hover'),
        tipTitle: t('diag.auth.tipTitle'),
        tipPct: t('diag.auth.tipPct'),
        tipDetail: t('diag.auth.tipDetail'),
        statusText: t('diag.auth.status'),
        keyTakeaway: t('diag.auth.takeaway'),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'service_unavailable') {
      return {
        kind: 'service_unavailable',
        badgeText: t('diag.svc.badge'),
        amountText: t('diag.svc.amount'),
        keyBadgeText: t('diag.svc.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.svc.hover'),
        tipTitle: t('diag.svc.tipTitle'),
        tipPct: t('diag.svc.tipPct'),
        tipDetail: t('diag.svc.tipDetail'),
        statusText: t('diag.svc.status'),
        keyTakeaway: t('diag.svc.takeaway'),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'canceled') {
      return {
        kind: 'canceled',
        badgeText: t('diag.cancel.badge'),
        amountText: t('diag.cancel.amount'),
        keyBadgeText: t('diag.cancel.badge'),
        pillClass: 'key-pill pill-muted',
        hoverExtra: t('diag.cancel.hover'),
        tipTitle: t('diag.cancel.tipTitle'),
        tipPct: t('diag.cancel.tipPct'),
        tipDetail: t('diag.cancel.tipDetail'),
        statusText: t('diag.cancel.status'),
        keyTakeaway: t('diag.cancel.takeaway'),
        isError: false,
        isOverflow: false
      };
    }

    if (d?.error) {
      const diag = ec?.diagnostic || d.error;
      return {
        kind: 'unknown',
        badgeText: t('diag.unknown.badge'),
        amountText: t('diag.unknown.amount'),
        keyBadgeText: t('diag.unknown.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.unknown.hover'),
        tipTitle: t('diag.unknown.tipTitle'),
        tipPct: t('diag.unknown.tipPct'),
        tipDetail: t('diag.unknown.tipDetail', { diag }),
        statusText: t('diag.unknown.status', { diag }),
        keyTakeaway: t('diag.unknown.takeaway', { diag }),
        isError: true,
        isOverflow: false
      };
    }

    return {
      kind: 'none',
      badgeText: '',
      amountText: '',
      keyBadgeText: '',
      pillClass: 'key-pill pill-good',
      hoverExtra: '',
      tipTitle: '',
      tipPct: '',
      tipDetail: '',
      statusText: '',
      keyTakeaway: '',
      isError: false,
      isOverflow: false
    };
  }

const OM_PROFILE_HM_STYLE_ID = 'ag-om-profile-heatmap-style';
const OM_PROFILE_HM_STYLE_VER = 'v1.1.2-sliders-host-css-immunity';
const OM_PROFILE_HM_STORAGE_KEY = 'ag_om_profile_hm_levels_v1';
const OM_PROFILE_MONTH_PREFS_KEY = 'ag_om_profile_month_prefs_v1';
const OM_ACTIVITY_SUBVIEW_STORAGE_KEY = 'token_activity_subview_v1';
function omHmDefaultThresholdsM() {
  return [3, 15, 60];
}

function omHmThresholdCache(config) {
  const key = 'ag_heat_threshold_config_v1';
  try {
    if (!config) return omHmValidThresholdConfig(JSON.parse(localStorage.getItem(key)));
    localStorage.setItem(key, JSON.stringify(config));
  } catch {  }
  return null;
}

const OM_HEAT_THRESHOLD_PRESETS = Object.freeze({
  light: Object.freeze([1, 5, 20]),
  standard: Object.freeze(omHmDefaultThresholdsM()),
  ultra: Object.freeze([80, 240, 600])
});

function omHmParseThresholdInputM(value) {
  const raw = String(value).trim();
  const grouped = /^\d{1,3}(?:,\d{3}){2,}$/.test(raw);
  const parts = grouped ? null : /^(\d*\.?\d+|\d+\.)\s*([KMB]?)$/i.exec(raw);
  if (!grouped && !parts) return NaN;
  const [whole, fraction = ''] = grouped ? [raw.replace(/,/g, '')] : parts[1].split('.');
  const decimals = grouped ? 0 : { K: 3, M: 6, B: 9 }[(parts[2] || 'M').toUpperCase()];
  if (fraction.length > decimals) return NaN;
  const tokens = Number(whole + fraction.padEnd(decimals, '0'));
  const m = tokens / 1e6;
  return Number.isSafeInteger(tokens) && Math.round(m * 1e6) === tokens ? m : NaN;
}

function omHmReadThresholdsM(values) {
  if (!Array.isArray(values) || values.length !== 3) return null;
  const parsed = values.map(value => {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string' || !/^(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) return NaN;
    return Number(value);
  });
  if (!parsed.every(m => {
    const tokens = Math.round(m * 1e6);
    return Number.isSafeInteger(tokens) && tokens > 0 && tokens / 1e6 === m;
  })) return null;
  return parsed[0] < parsed[1] && parsed[1] < parsed[2] ? parsed : null;
}

function omHmValidThresholdConfig(raw) {
  if (!raw || (raw.mode !== 'absolute' && raw.mode !== 'quantile')) return null;
  const thresholdsM = omHmReadThresholdsM(raw.thresholdsM);
  return thresholdsM ? { mode: raw.mode, thresholdsM } : null;
}

function omHmSameThresholds(a, b) {
  return a?.mode === b?.mode && a.thresholdsM.every((m, i) => m === b.thresholdsM[i]);
}

var omHmEditedThresholds;
let omHmPendingThresholdSave = null;
let omHmSavingThresholds = false;
let omHmThresholdSaveFailed = false;

function omHmLoadHeatThresholdConfig(explicitCfg = null) {
  const boot = (typeof window !== 'undefined' && window.__AGContextMeterSettings) || globalThis.__AGContextMeterSettings;
  const config = omHmValidThresholdConfig(explicitCfg)
    || omHmValidThresholdConfig(omHmEditedThresholds)
    || omHmValidThresholdConfig(boot?.uiPreferences?.heatThresholdConfig);
  return config || omHmThresholdCache() || { mode: 'quantile', thresholdsM: omHmDefaultThresholdsM() };
}

function omHmUpdateBootThresholds(config) {
  if (typeof window === 'undefined') return;
  try {
    const settings = window.__AGContextMeterSettings ||= {};
    const prefs = settings.uiPreferences ||= {};
    prefs.heatThresholdConfig = { mode: config.mode, thresholdsM: config.thresholdsM.slice() };
  } catch {  }
}

async function omHmPersistThresholds(config) {
  if (typeof saveSettingsPayloadBridge !== 'function') return;
  omHmPendingThresholdSave = config;
  if (omHmSavingThresholds) return;
  omHmSavingThresholds = true;
  try {
    while (omHmPendingThresholdSave) {
      const heatThresholdConfig = omHmPendingThresholdSave;
      omHmPendingThresholdSave = null;
      omHmThresholdSaveFailed = false;
      try {
        const write = saveSettingsPayloadBridge({ uiPreferences: { heatThresholdConfig } });
        const result = write?.then ? await write : write;
        omHmThresholdSaveFailed = result?.ok === false;
        if (result?.ok && !omHmPendingThresholdSave) {

          omHmUpdateBootThresholds(heatThresholdConfig);
          if (typeof userActionSeq === 'number') userActionSeq++;
          omHmEditedThresholds = null;
        }
      } catch {
        omHmThresholdSaveFailed = true;
      }
    }
  } finally {
    omHmSavingThresholds = false;
  }
}

function omHmSyncCompactHeatThresholds(explicitCfg = null) {
  const valid = omHmValidThresholdConfig(explicitCfg);
  if (valid && !omHmSameThresholds(omHmLoadHeatThresholdConfig(), valid)) {
    omHmThresholdCache(valid);
    omHmUpdateBootThresholds(valid);
    if (omHmEditedThresholds) omHmEditedThresholds = valid;
  }
  if (typeof activeHeatView === 'undefined'
      || typeof ANTIGRAVITY_TOKEN_DATA === 'undefined' || !ANTIGRAVITY_TOKEN_DATA?.dailyMap) return;
  if (activeHeatView === 'daily' && typeof renderHeatmapGrid === 'function') renderHeatmapGrid(false, valid);
  else if (activeHeatView === 'monthly' && typeof renderHeatmapMonthly === 'function') renderHeatmapMonthly(false, valid);
}

function omHmPublishThresholds(config, persist) {
  omHmThresholdCache(config);
  omHmUpdateBootThresholds(config);
  if (persist) {
    if (typeof userActionSeq === 'number') userActionSeq++;
    omHmEditedThresholds = omHmValidThresholdConfig(config);
    void omHmPersistThresholds(config);
  }
  if (typeof window === 'undefined') return;
  let compactSynced = false;
  if (typeof CustomEvent === 'function') {
    const ev = new CustomEvent('ag-heatmap-threshold-change', { detail: config });
    window.dispatchEvent?.(ev);
    compactSynced = Boolean(ev.__agCompactSynced);
  }
  if (!compactSynced) omHmSyncCompactHeatThresholds(config);
}

function omHmRestoreHeatThresholdConfig(raw) {
  if (omHmEditedThresholds) return;
  const config = omHmValidThresholdConfig(raw);
  if (config) omHmPublishThresholds(config, false);
}

function omHmScaledTokens(tokens, decimals) {
  if (!Number.isSafeInteger(tokens)) return String(tokens / 10 ** decimals);
  const digits = String(tokens).padStart(decimals + 1, '0');
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return digits.slice(0, -decimals) + (fraction ? '.' + fraction : '');
}

function omHmFormatRangeBoundTokens(tokens) {
  if (!(tokens > 0)) return '0';
  if (tokens >= 1e9) return omHmScaledTokens(tokens, 9) + 'B';
  if (tokens >= 1e6) return omHmScaledTokens(tokens, 6) + 'M';
  if (tokens >= 1e3) return omHmScaledTokens(tokens, 3) + 'K';
  return String(tokens);
}

function omHmBuildClassicScaleSpec(positiveValues, thresholdCfg) {
  const cfg = omHmValidThresholdConfig(thresholdCfg) || { mode: 'quantile', thresholdsM: omHmDefaultThresholdsM() };
  const vals = (Array.isArray(positiveValues) ? positiveValues : [])
    .map(Number)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  let effectiveMode = cfg.mode;
  let fallbackToAbsolute = false;
  let cuts;
  if (cfg.mode === 'absolute') {
    cuts = cfg.thresholdsM.map((m) => Math.round(m * 1e6));
  } else if (vals.length < 4) {
    effectiveMode = 'quantile_fallback';
    fallbackToAbsolute = true;
    cuts = omHmDefaultThresholdsM().map((m) => Math.round(m * 1e6));
  } else {
    const interpQ = (p) => {
      const pos = p * (vals.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.min(vals.length - 1, Math.ceil(pos));
      const frac = pos - lo;
      return Math.round(vals[lo] + (vals[hi] - vals[lo]) * frac);
    };
    let c1 = interpQ(0.25);
    let c2 = interpQ(0.50);
    let c3 = interpQ(0.75);
    if (vals[0] === vals[vals.length - 1]) {
      const vOnly = vals[0];
      c1 = Math.max(1, Math.round(vOnly * 0.5));
      c2 = Math.max(c1 + 1, Math.round(vOnly * 0.85));
      c3 = Math.max(c2 + 1, Math.round(vOnly * 1.15));
    } else {
      if (c2 < c1) c2 = c1;
      if (c3 < c2) c3 = c2;
    }
    cuts = [c1, c2, c3];
  }

  const labels = ([b1, b2, b3]) => [
    '0',
    `>0 – ${b1}`,
    cuts[0] === cuts[1] ? '∅' : `${b1} – ${b2}`,
    cuts[1] === cuts[2] ? '∅' : `${b2} – ${b3}`,
    `> ${b3}`
  ];
  const exactBounds = cuts.map(omHmFormatRangeBoundTokens);
  const exactLabels = labels(exactBounds);
  const rounded = cuts.map(v => {
    const step = v >= 1e9 ? 1e7 : v >= 1e6 ? 1e4 : v >= 1e3 ? 10 : 1;
    return Math.round(v / step) * step;
  });
  const shorten = effectiveMode === 'quantile' && new Set(rounded).size === new Set(cuts).size;
  const displayBounds = shorten ? rounded.map(omHmFormatRangeBoundTokens) : exactBounds;
  const rangeLabels = shorten ? labels(displayBounds)
    .map((label, i) => label === exactLabels[i] ? label : '≈ ' + label) : exactLabels;
  const tierRangeLabels = exactLabels.map((range, level) => `L${level}: ${range}`);
  const normalExactRange = `>0 – ${exactBounds[1]}`;
  const normalRangeLabel = (shorten && displayBounds[1] !== exactBounds[1])
    ? `≈ >0 – ${displayBounds[1]}`
    : normalExactRange;
  const resolveLevel = (tokens) => {
    const v = Number(tokens || 0);
    if (!(v > 0)) return 0;
    if (v <= cuts[0]) return 1;
    if (v <= cuts[1]) return 2;
    if (v <= cuts[2]) return 3;
    return 4;
  };
  return {
    mode: cfg.mode,
    effectiveMode,
    fallbackToAbsolute,
    thresholdsM: cfg.thresholdsM.slice(),
    cuts,
    sampleCount: vals.length,
    rangeLabels,
    exactLabels,
    tierRangeLabels,
    normalRangeLabel,
    normalExactRange,
    resolveLevel
  };
}

function omHmViewUsesDailyThresholdScale(rangeKey, subviewId) {
  if (rangeKey === 'day') {
    return subviewId === 'daily_classic' || subviewId === 'daily_1' || subviewId === 'daily_2';
  }
  if (rangeKey === 'week') {
    return subviewId === 'weekly_1' || subviewId === 'weekly_2';
  }
  if (rangeKey === 'all') {
    return subviewId === 'cum_3' || subviewId === 'cum_4';
  }
  return false;
}

// @ag-ide-exclude-start: profile-heatmap
const OM_ACTIVITY_SUBVIEW_I18N = {
  'zh-CN': {
    daily_classic_label: '经典热力图',
    daily_classic_desc: '原版左起年度热力图，按天记录每日消耗',
    daily_1_label: '近19周热力+柱图',
    daily_1_desc: '近 19 周大格热力图与每日用量柱图',
    daily_2_label: '近四月日历',
    daily_2_desc: '近 4 个月按日历排布查看每日用量',
    daily_slots_line_label: '分时段折线',
    daily_slots_line_desc: '对比每天 4 个时段，或查看各时段的跨日趋势',
    weekly_1_label: '每周排行',
    weekly_1_desc: '按周倒序查看最近 10 周用量进度条与七日热力格',
    weekly_2_label: '近16周对比',
    weekly_2_desc: '近 16 周占比条与每日热力对比',
    yearly_1_label: '月度占比+季度详情',
    yearly_1_desc: '全年各月占比条与当前活跃季度逐月对比',
    yearly_2_label: '季度月历+月底预估',
    yearly_2_desc: '按四季度分组查看各月用量与当月底预估',
    cum_1_label: '时间占比条',
    cum_1_desc: '用量刻度尺与各时段占比分布',
    cum_2_label: '阶段里程碑',
    cum_2_desc: '按总量拆分为 5 个阶段并预估下一目标达成日',
    cum_3_label: '分类占比与趋势',
    cum_3_desc: '按模型、缓存、月份、周次拆分占比与每日累计进度',
    cum_3_quota_desc: '按月份、周次拆分占比与每日累计进度',
    cum_4_label: '按用量分档',
    cum_4_desc: '按单日用量高低分 4 档统计与排序分布',
    cum_4_quota_desc: '按单日用量分档统计与排序分布'
  },
  'zh-TW': {
    daily_classic_label: '經典熱力圖',
    daily_classic_desc: '原版左起年度熱力圖，按天記錄每日消耗',
    daily_1_label: '近19週熱力+柱圖',
    daily_1_desc: '近 19 週大格熱力圖與每日用量柱圖',
    daily_2_label: '近四月日曆',
    daily_2_desc: '近 4 個月按日曆排布檢視每日用量',
    daily_slots_line_label: '分時段折線',
    daily_slots_line_desc: '比較每天 4 個時段，或檢視各時段的跨日趨勢',
    weekly_1_label: '每週排行',
    weekly_1_desc: '按週倒序檢視最近 10 週用量進度條與七日熱力格',
    weekly_2_label: '近16週對比',
    weekly_2_desc: '近 16 週佔比條與每日熱力對比',
    yearly_1_label: '月度佔比+季度詳情',
    yearly_1_desc: '全年各月佔比條與當前活躍季度逐月對比',
    yearly_2_label: '季度月曆+月底預估',
    yearly_2_desc: '按四季度分組檢視各月用量與當月底預估',
    cum_1_label: '時間佔比條',
    cum_1_desc: '用量刻度尺與各時段佔比分布',
    cum_2_label: '階段里程碑',
    cum_2_desc: '按總量拆分為 5 個階段並預估下一目標達成日',
    cum_3_label: '分類佔比與趨勢',
    cum_3_desc: '按模型、快取、月份、週次拆分佔比與每日累計進度',
    cum_3_quota_desc: '按月份、週次拆分佔比與每日累計進度',
    cum_4_label: '按用量分檔',
    cum_4_desc: '按單日用量高低分 4 檔統計與排序分布',
    cum_4_quota_desc: '按單日用量分檔統計與排序分布'
  },
  en: {
    daily_classic_label: 'Classic Heatmap',
    daily_classic_desc: 'Classic left-aligned yearly daily heatmap',
    daily_1_label: '19W Heatmap + Bars',
    daily_1_desc: 'Recent 19-week large heatmap with daily usage bars',
    daily_2_label: '4-Month Calendar',
    daily_2_desc: 'Recent 4-month calendar cards with daily numbers',
    daily_slots_line_label: 'Time slots',
    daily_slots_line_desc: 'Compare four 6-hour periods or track their daily trends',
    weekly_1_label: 'Weekly Ranking',
    weekly_1_desc: 'Horizontal weekly ranking with 7-day cells',
    weekly_2_label: '16-Week Breakdown',
    weekly_2_desc: '16-week share strip and daily heatmap columns',
    yearly_1_label: 'Monthly Share & Quarter',
    yearly_1_desc: 'Annual monthly share bar and active quarter details',
    yearly_2_label: 'Quarterly Cards & Estimate',
    yearly_2_desc: '4-quarter breakdown cards with month-end estimate',
    cum_1_label: 'Timeline Share',
    cum_1_desc: 'Scale ruler and timeline share breakdown',
    cum_2_label: 'Usage Milestones',
    cum_2_desc: '5-stage usage milestones with next target estimate',
    cum_3_label: 'Breakdown & Trend',
    cum_3_desc: 'Breakdown by model, cache, month, week with cumulative trend',
    cum_3_quota_desc: 'Breakdown by month and week with cumulative trend',
    cum_4_label: 'Usage Tiers',
    cum_4_desc: '4 usage tiers with ranked and chronological bars',
    cum_4_quota_desc: 'Usage tiers with ranked and chronological bars'
  }
};

function omHmGetActivitySubviewCopy(lang) {
  const norm = omHmResolveLang(lang);
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
    return globalThis.__AG_LOCALIZE_DICT__(norm, OM_ACTIVITY_SUBVIEW_I18N, 'activitySubview');
  }
  return OM_ACTIVITY_SUBVIEW_I18N[norm] || OM_ACTIVITY_SUBVIEW_I18N.en;
}

const OM_ACTIVITY_SUBVIEW_CATALOG = {
  day: [
    { id: 'daily_classic', labelZh: '经典热力图', labelTw: '經典熱力圖', labelEn: 'Classic Heatmap', descZh: '原版左起年度热力图，按天记录每日消耗', descTw: '原版左起年度熱力圖，按天記錄每日消耗', descEn: 'Classic left-aligned yearly daily heatmap' },
    { id: 'daily_1', labelZh: '近19周热力+柱图', labelTw: '近19週熱力+柱圖', labelEn: '19W Heatmap + Bars', descZh: '近 19 周大格热力图与每日用量柱图', descTw: '近 19 週大格熱力圖與每日用量柱圖', descEn: 'Recent 19-week large heatmap with daily usage bars' },
    { id: 'daily_2', labelZh: '近四月日历', labelTw: '近四月日曆', labelEn: '4-Month Calendar', descZh: '近 4 个月按日历排布查看每日用量', descTw: '近 4 個月按日曆排布檢視每日用量', descEn: 'Recent 4-month calendar cards with daily numbers' },
    { id: 'daily_slots_line', labelZh: '分时段折线', labelTw: '分時段折線', labelEn: 'Time slots', descZh: '对比每天 4 个时段，或查看各时段的跨日趋势', descTw: '比較每天 4 個時段，或檢視各時段的跨日趨勢', descEn: 'Compare four daily periods or track their daily trends' }
  ],
  week: [
    { id: 'weekly_1', labelZh: '每周排行', labelTw: '每週排行', labelEn: 'Weekly Ranking', descZh: '按周倒序查看最近 10 周用量进度条与七日热力格', descTw: '按週倒序檢視最近 10 週用量進度條與七日熱力格', descEn: 'Horizontal weekly ranking with 7-day cells' },
    { id: 'weekly_2', labelZh: '近16周对比', labelTw: '近16週對比', labelEn: '16-Week Breakdown', descZh: '近 16 周占比条与每日热力对比', descTw: '近 16 週佔比條與每日熱力對比', descEn: '16-week share strip and daily heatmap columns' }
  ],
  year: [
    { id: 'yearly_1', labelZh: '月度占比+季度详情', labelTw: '月度佔比+季度詳情', labelEn: 'Monthly Share & Quarter', descZh: '全年各月占比条与当前活跃季度逐月对比', descTw: '全年各月佔比條與當前活躍季度逐月對比', descEn: 'Annual monthly share bar and active quarter details' },
    { id: 'yearly_2', labelZh: '季度月历+月底预估', labelTw: '季度月曆+月底預估', labelEn: 'Quarterly Cards & Estimate', descZh: '按四季度分组查看各月用量与当月底预估', descTw: '按四季度分組檢視各月用量與當月底預估', descEn: '4-quarter breakdown cards with month-end estimate' }
  ],
  all: [
    { id: 'cum_1', labelZh: '时间占比条', labelTw: '時間佔比條', labelEn: 'Timeline Share', descZh: '用量刻度尺与各时段占比分布', descTw: '用量刻度尺與各時段佔比分布', descEn: 'Scale ruler and timeline share breakdown' },
    { id: 'cum_2', labelZh: '阶段里程碑', labelTw: '階段里程碑', labelEn: 'Usage Milestones', descZh: '按总量拆分为 5 个阶段并预估下一目标达成日', descTw: '按總量拆分為 5 個階段並預估下一目標達成日', descEn: '5-stage usage milestones with next target estimate' },
    { id: 'cum_3', labelZh: '分类占比与趋势', labelTw: '分類佔比與趨勢', labelEn: 'Breakdown & Trend', descZh: '按模型、缓存、月份、周次拆分占比与每日累计进度', descTw: '按模型、快取、月份、週次拆分佔比與每日累計進度', descEn: 'Breakdown by model, cache, month, week with cumulative trend' },
    { id: 'cum_4', labelZh: '按用量分档', labelTw: '按用量分檔', labelEn: 'Usage Tiers', descZh: '按单日用量高低分 4 档统计与排序分布', descTw: '按單日用量高低分 4 檔統計與排序分布', descEn: '4 usage tiers with ranked and chronological bars' }
  ]
};

const OM_ACTIVITY_DEFAULT_SUBVIEWS = {
  day: 'daily_classic',
  week: 'weekly_1',
  year: 'yearly_1',
  all: 'cum_1'
};

function omHmLoadActivitySubviews() {
  const out = { ...OM_ACTIVITY_DEFAULT_SUBVIEWS };
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = localStorage.getItem(OM_ACTIVITY_SUBVIEW_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const pk of Object.keys(OM_ACTIVITY_SUBVIEW_CATALOG)) {
        const cand = parsed[pk];
        if (typeof cand === 'string' && OM_ACTIVITY_SUBVIEW_CATALOG[pk].some(s => s.id === cand)) {
          out[pk] = cand;
        }
      }
    }
  } catch { }
  return out;
}

function omHmSaveActivitySubviews(map) {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = { ...OM_ACTIVITY_DEFAULT_SUBVIEWS };
    for (const pk of Object.keys(OM_ACTIVITY_SUBVIEW_CATALOG)) {
      const cand = map?.[pk];
      if (typeof cand === 'string' && OM_ACTIVITY_SUBVIEW_CATALOG[pk].some(s => s.id === cand)) {
        clean[pk] = cand;
      }
    }
    localStorage.setItem(OM_ACTIVITY_SUBVIEW_STORAGE_KEY, JSON.stringify(clean));
  } catch { }
}

function omHmGetIsoWeekNum(dt) {
  const target = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
}

function omHmGetIsoWeekday(dt) {
  const d = dt.getDay();
  return d === 0 ? 7 : d;
}

function omHmGetMondayOfWeek(dt) {
  const wd = omHmGetIsoWeekday(dt);
  return omHmAddDays(dt, -(wd - 1));
}

function omHmBuildViewThemeVars(effectiveScale, isLight, hasCustomZero) {
  const s = Array.isArray(effectiveScale) && effectiveScale.length === 5
    ? effectiveScale
    : (isLight ? OM_HM_FALLBACK_PRESETS.blue.light : OM_HM_FALLBACK_PRESETS.blue.dark);
  const interp = typeof interpolateHex === 'function' ? interpolateHex : omHmFallbackInterpolateHex;
  const unusedHex = hasCustomZero ? s[0] : (isLight ? '#e4e4e7' : '#1f1f24');
  const unusedBorder = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.038)';
  const l1 = s[1];
  const l2 = interp(s[1], s[2], 0.55);
  const l3 = s[2];
  const l4 = s[3];
  const l5 = s[4];
  const peakColor = isLight ? interp(s[4], '#000000', 0.14) : interp(s[1], '#ffffff', 0.35);
  const barGrad = `linear-gradient(90deg, ${l2}, ${l4})`;
  const peakGrad = isLight
    ? `linear-gradient(90deg, ${l3}, ${l5})`
    : `linear-gradient(90deg, ${l4}, ${l1})`;
  const accent = isLight ? s[3] : s[1];
  return {
    unusedHex,
    unusedBorder,
    levels: [unusedHex, l1, l2, l3, l4, l5],
    peakColor,
    barGrad,
    peakGrad,
    accent
  };
}

function omHmCreateQuantileLevelFn(positiveValues) {
  const vals = (Array.isArray(positiveValues) ? positiveValues : [])
    .map(Number)
    .filter(v => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (vals.length < 4) {
    return (v) => {
      const n = Number(v || 0);
      if (!(n > 0)) return 0;
      const base = omHmResolveLvl(n);
      return Math.max(1, Math.min(5, base + (n >= 150e6 ? 1 : 0)));
    };
  }
  const pick = (q) => vals[Math.min(vals.length - 1, Math.floor(q * (vals.length - 1)))];
  const q20 = pick(0.2);
  const q40 = pick(0.4);
  const q60 = pick(0.6);
  const q80 = pick(0.8);
  return (v) => {
    const n = Number(v || 0);
    if (!(n > 0)) return 0;
    if (n <= q20) return 1;
    if (n <= q40) return 2;
    if (n <= q60) return 3;
    if (n <= q80) return 4;
    return 5;
  };
}

function omHmNiceMilestoneLabel(v) {
  const n = Number(v || 0);
  if (n <= 0) return '0';
  if (n >= 1e9) {
    const g = n / 1e9;
    return `${Math.abs(g - Math.round(g)) < 0.01 ? Math.round(g) : Number(g.toFixed(2))}B`;
  }
  if (n >= 1e6) {
    const m = n / 1e6;
    return `${Math.abs(m - Math.round(m)) < 0.01 ? Math.round(m) : Number(m.toFixed(1))}M`;
  }
  if (n >= 1e3) {
    const k = n / 1e3;
    return `${Math.abs(k - Math.round(k)) < 0.01 ? Math.round(k) : Number(k.toFixed(1))}K`;
  }
  return String(Math.round(n));
}

function omHmComputeAdaptiveMilestones(totalTokens) {
  const T = Math.max(0, Number(totalTokens) || 0);
  if (T <= 0) return { cuts: [], nextTarget: 1e6 };
  const presets = [
    { min: 10e9, cuts: [1e9, 3e9, 6e9, 10e9], step: 5e9 },
    { min: 5e9, cuts: [500e6, 1.5e9, 3e9, 5e9], step: 2e9 },
    { min: 2e9, cuts: [200e6, 600e6, 1.2e9, 2e9], step: 1e9 },
    { min: 1e9, cuts: [100e6, 300e6, 600e6, 1e9], step: 500e6 },
    { min: 400e6, cuts: [50e6, 150e6, 250e6, 400e6], step: 200e6 },
    { min: 100e6, cuts: [10e6, 30e6, 60e6, 100e6], step: 50e6 },
    { min: 10e6, cuts: [1e6, 3e6, 6e6, 10e6], step: 5e6 },
    { min: 1e6, cuts: [100e3, 300e3, 600e3, 1e6], step: 500e3 },
    { min: 100e3, cuts: [10e3, 30e3, 60e3, 100e3], step: 50e3 }
  ];
  let chosen = presets.find(p => T > p.min * 1.05);
  let cuts;
  let nextTarget;
  if (chosen) {
    cuts = [...chosen.cuts, T];
    nextTarget = Math.ceil((T + 1) / chosen.step) * chosen.step;
    if (nextTarget <= T * 1.05) nextTarget += chosen.step;
  } else {
    const step = Math.max(1, Math.pow(10, Math.floor(Math.log10(T))));
    cuts = [
      Math.round(T * 0.1),
      Math.round(T * 0.28),
      Math.round(T * 0.52),
      Math.round(T * 0.8),
      T
    ];
    nextTarget = Math.ceil((T * 1.25) / step) * step;
  }
  return { cuts, nextTarget };
}

const OM_HM_FALLBACK_PRESETS = {
  purple: {
    dark: ['#27272a', '#c084fc', '#9053f8', '#652ab7', '#4c1d95'],
    light: ['#e4e4e7', '#e9d5ff', '#c084fc', '#9333ea', '#6b21a8']
  },
  yellow: {
    dark: ['#27272a', '#fde047', '#eab308', '#ca8a04', '#92400e'],
    light: ['#e4e4e7', '#fef08a', '#facc15', '#ca8a04', '#854d0e']
  },
  green: {
    dark: ['#27272a', '#86efac', '#22c55e', '#15803d', '#166534'],
    light: ['#e4e4e7', '#bbf7d0', '#4ade80', '#16a34a', '#14532d']
  },
  blue: {
    dark: ['#27272a', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e40af'],
    light: ['#e4e4e7', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a']
  },
  red: {
    dark: ['#27272a', '#fca5a5', '#f87171', '#dc2626', '#991b1b'],
    light: ['#e4e4e7', '#fecaca', '#f87171', '#dc2626', '#7f1d1d']
  }
};

const OM_PROFILE_MONTH_VALID_VIEWS = new Set(['pulse', 'ridgeline', 'dial']);
const OM_PROFILE_MONTH_VALID_SCALES = new Set(['hybrid', 'linear']);

const OM_PROFILE_MONTH_I18N_FALLBACK = {
  'profile.month.viewPulse': { 'zh-CN': '每日柱状图', 'zh-TW': '每日柱狀圖', en: 'Daily Bars' },
  'profile.month.viewRidgeline': { 'zh-CN': '每周趋势', 'zh-TW': '每週趨勢', en: 'Weekly Trend' },
  'profile.month.viewDial': { 'zh-CN': '环形日历', 'zh-TW': '環形日曆', en: 'Circular Calendar' },
  'profile.month.scaleHybrid': { 'zh-CN': '量级刻度', 'zh-TW': '量級刻度', en: 'Magnitude Scale' },
  'profile.month.scaleLinear': { 'zh-CN': '线性比例', 'zh-TW': '線性比例', en: 'Linear Scale' },
  'profile.month.toggleCumulative': { 'zh-CN': '叠加累计线', 'zh-TW': '疊加累計線', en: 'Cumulative Line' },
  'profile.month.alignNaturalWeek': { 'zh-CN': '自然周对齐', 'zh-TW': '自然週對齊', en: 'Calendar Weeks' },
  'profile.month.alignRolling7': { 'zh-CN': '连续 7 天组', 'zh-TW': '連續 7 天組', en: '7-Day Groups' },
  'profile.month.dialHint': { 'zh-CN': '悬停或点击刻度与峰值日联动中央读数', 'zh-TW': '懸停或點擊刻度與峰值日聯動中央讀數', en: 'Hover or click rays and peaks to inspect' },
  'profile.month.hoverHintPulse': { 'zh-CN': '悬停查看当日构成，点击锁定并展开明细', 'zh-TW': '懸停檢視當日構成，點擊鎖定並展開明細', en: 'Hover to preview day, click to pin details' },
  'profile.month.hoverHintRidgeline': { 'zh-CN': '悬停高亮整周并对比同星期，点击有效日期查看明细', 'zh-TW': '懸停高亮整週並對比同星期，點擊有效日期檢視明細', en: 'Hover to focus week and weekday peers, click day for details' },
  'profile.month.hoverHintDial': { 'zh-CN': '悬停或点击刻度与峰值日联动中央读数与明细', 'zh-TW': '懸停或點擊刻度與峰值日聯動中央讀數與明細', en: 'Hover or click rays and peak rows to sync HUD and details' },
  'profile.month.monthTotal': { 'zh-CN': '本月总消耗', 'zh-TW': '本月總消耗', en: 'Monthly Total' },
  'profile.month.activeDaysFmt': { 'zh-CN': '{active}/{elapsed} 天活跃', 'zh-TW': '{active}/{elapsed} 天活躍', en: '{active}/{elapsed} active days' },
  'profile.month.todayShort': { 'zh-CN': '今', 'zh-TW': '今', en: 'Now' },
  'profile.month.avgShortFmt': { 'zh-CN': '均 {val}', 'zh-TW': '均 {val}', en: 'Avg {val}' },
  'profile.month.sumShortFmt': { 'zh-CN': '累计 {val}', 'zh-TW': '累計 {val}', en: 'Sum {val}' },
  'profile.month.pinnedFmt': { 'zh-CN': '已锁定 {date}', 'zh-TW': '已鎖定 {date}', en: 'Pinned {date}' },
  'profile.month.unpinHint': { 'zh-CN': '点击解除锁定', 'zh-TW': '點擊解除鎖定', en: 'Click to unpin' },
  'profile.month.futureDate': { 'zh-CN': '未来日期', 'zh-TW': '未來日期', en: 'Future date' },
  'profile.month.futureHint': { 'zh-CN': '尚未到来，不绘制活动曲线', 'zh-TW': '尚未到來，不繪製活動曲線', en: 'Upcoming date, no activity plotted' },
  'profile.month.futureWeek': { 'zh-CN': '未来周', 'zh-TW': '未來週', en: 'Upcoming' },
  'profile.month.noRecord': { 'zh-CN': '无记录', 'zh-TW': '無記錄', en: 'No record' },
  'profile.month.zeroUsage': { 'zh-CN': '零用量', 'zh-TW': '零用量', en: 'Zero usage' },
  'profile.month.vsAvgFmt': { 'zh-CN': '{sign}{pct}% 对比日均', 'zh-TW': '{sign}{pct}% 對比日均', en: '{sign}{pct}% vs daily avg' },
  'profile.month.cumToDay': { 'zh-CN': '截至当日累计', 'zh-TW': '截至當日累計', en: 'Month cumulative' },
  'profile.month.sameWeekdayFmt': { 'zh-CN': '对比同星期 · {count} 周均值 {val}', 'zh-TW': '對比同星期 · {count} 週均值 {val}', en: 'Same weekday · {count}w avg {val}' },
  'profile.month.firstActiveWeekday': { 'zh-CN': '本月同星期首次活跃', 'zh-TW': '本月同星期首次活躍', en: 'First active occurrence' },
  'profile.month.peakDistTitle': { 'zh-CN': '高峰时段分布', 'zh-TW': '高峰時段分佈', en: 'Peak Distribution' },
  'profile.month.weekdayVsWeekend': { 'zh-CN': '工作日对比周末', 'zh-TW': '工作日對比週末', en: 'Weekday vs Weekend' },
  'profile.month.weekdayLabel': { 'zh-CN': '工作日', 'zh-TW': '工作日', en: 'Weekday' },
  'profile.month.weekendLabel': { 'zh-CN': '周末', 'zh-TW': '週末', en: 'Weekend' },
  'profile.month.topPeaksTitle': { 'zh-CN': 'Top 3 峰值日', 'zh-TW': 'Top 3 峰值日', en: 'Top 3 Peak Days' },
  'profile.month.topPeaksHint': { 'zh-CN': '点击联动刻盘', 'zh-TW': '點擊聯動刻盤', en: 'Click to sync dial' },
  'profile.month.noActiveRecords': { 'zh-CN': '本月暂无活跃记录', 'zh-TW': '本月暫無活躍記錄', en: 'No active days this month' },
  'profile.month.emptyTitle': { 'zh-CN': '本月暂无 Token 消耗记录', 'zh-TW': '本月暫無 Token 消耗記錄', en: 'No token usage recorded this month' },
  'profile.month.emptySub': { 'zh-CN': '可切换上下月份查看历史趋势', 'zh-TW': '可切換上下月份檢視歷史趨勢', en: 'Use previous or next month to browse history' },
  'profile.month.sharePrefix': { 'zh-CN': '占比', 'zh-TW': '佔比', en: 'Share' },
  'profile.month.cachePrefix': { 'zh-CN': '缓存', 'zh-TW': '快取', en: 'Cache' },
  'profile.month.uncachedPrefix': { 'zh-CN': '未缓存输入', 'zh-TW': '未快取輸入', en: 'Uncached input' },
  'profile.month.outputPrefix': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
  'profile.month.costPrefix': { 'zh-CN': 'API 参考金额', 'zh-TW': 'API 參考金額', en: 'API Reference' },
  'profile.month.envelopeLight': { 'zh-CN': '轻度包络 10M', 'zh-TW': '輕度包絡 10M', en: 'Light envelope 10M' },
  'profile.month.envelopeHeavyFmt': { 'zh-CN': '全局包络 {val}', 'zh-TW': '全域包絡 {val}', en: 'Global envelope {val}' },
  'profile.month.envelopeLinearFmt': { 'zh-CN': '线性上限 {val}', 'zh-TW': '線性上限 {val}', en: 'Linear cap {val}' },
  'profile.month.legendPulse': { 'zh-CN': '当日脉冲', 'zh-TW': '當日脈衝', en: 'Daily pulse' },
  'profile.month.legendZero': { 'zh-CN': '零消耗', 'zh-TW': '零消耗', en: 'Zero usage' },
  'profile.month.legendFuture': { 'zh-CN': '未来日期', 'zh-TW': '未來日期', en: 'Future date' },
  'profile.month.legendAvg': { 'zh-CN': '月日均线', 'zh-TW': '月日均線', en: 'Monthly daily avg' },
  'profile.month.legendLatestWeek': { 'zh-CN': '最新活跃周', 'zh-TW': '最新活躍週', en: 'Latest active week' },
  'profile.month.legendPastWeeks': { 'zh-CN': '历史周叠影', 'zh-TW': '歷史週疊影', en: 'Earlier weeks' },
  'profile.month.legendDialStart': { 'zh-CN': '12 点方向顺时针起算 1 日', 'zh-TW': '12 點方向順時針起算 1 日', en: 'Day 1 starts clockwise near 12 o clock' },
  'profile.month.weekdays': { 'zh-CN': '周日,周一,周二,周三,周四,周五,周六', 'zh-TW': '週日,週一,週二,週三,週四,週五,週六', en: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat' },
  'profile.month.rollingDays': { 'zh-CN': '第1日,第2日,第3日,第4日,第5日,第6日,第7日', 'zh-TW': '第1日,第2日,第3日,第4日,第5日,第6日,第7日', en: 'Day 1,Day 2,Day 3,Day 4,Day 5,Day 6,Day 7' },
  'profile.month.dateShortFmt': { 'zh-CN': '{m}月{d}日', 'zh-TW': '{m}月{d}日', en: '{m}/{d}' },
  'profile.month.openViewBtn': { 'zh-CN': '查看该月视图', 'zh-TW': '檢視該月視圖', en: 'Open Monthly View' },
  'profile.month.scaleLabelLow': { 'zh-CN': '低', 'zh-TW': '低', en: 'Low' },
  'profile.month.scaleLabelPeak': { 'zh-CN': '峰', 'zh-TW': '峰', en: 'Peak' },
  'profile.month.colorBtn': { 'zh-CN': '月度配色', 'zh-TW': '月度配色', en: 'Month Color' },
  'profile.month.colorTitle': { 'zh-CN': '月度图表主色', 'zh-TW': '月度圖表主色', en: 'Monthly Chart Color' },
  'profile.month.colorFollowHeat': { 'zh-CN': '跟随热力色阶', 'zh-TW': '跟隨熱力色階', en: 'Follow Heatmap' },
  'profile.month.colorFollowShort': { 'zh-CN': '跟随色阶', 'zh-TW': '跟隨色階', en: 'Follow' },
  'profile.month.colorCustomBadge': { 'zh-CN': '已自定义', 'zh-TW': '已自訂', en: 'Custom' },
  'profile.month.colorBtnTipFollow': { 'zh-CN': '当前跟随热力色阶主色，点击为每月单独配色', 'zh-TW': '目前跟隨熱力色階主色，點擊為每月單獨配色', en: 'Following heatmap color, click to set custom monthly color' },
  'profile.month.colorBtnTipCustom': { 'zh-CN': '已为每月单独配色，点击修改或点击右侧按钮恢复跟随', 'zh-TW': '已為每月單獨配色，點擊修改或點擊右側按鈕恢復跟隨', en: 'Custom monthly color active, click to edit or reset to follow heatmap' }
};

function omHmMonthT(lang, key, vars = null) {
  const normLang = omHmResolveLang(lang);
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function' && normLang !== 'zh-CN' && normLang !== 'zh-TW' && normLang !== 'en') {
    const dict = (typeof PANEL_I18N === 'object' && PANEL_I18N && PANEL_I18N[key])
      ? PANEL_I18N[key]
      : OM_PROFILE_MONTH_I18N_FALLBACK[key];
    if (dict) {
      if (typeof t === 'function' && typeof currentPanelLanguage !== 'undefined' && currentPanelLanguage === normLang && typeof PANEL_I18N === 'object' && PANEL_I18N && PANEL_I18N[key]) {
        return t(key, vars);
      }
      return globalThis.__AG_TR__(normLang, dict['zh-CN'], dict['zh-TW'], dict.en, vars);
    }
  }
  const dict = (typeof PANEL_I18N === 'object' && PANEL_I18N && PANEL_I18N[key])
    ? PANEL_I18N[key]
    : OM_PROFILE_MONTH_I18N_FALLBACK[key];
  let tpl = dict ? (dict[normLang] ?? dict.en ?? dict['zh-CN'] ?? key) : key;
  if (vars && typeof vars === 'object') {
    tpl = omHmFmtTpl(tpl, vars);
  }
  return tpl;
}

function omHmLoadMonthPrefs() {
  const defaults = {
    view: 'pulse',
    scaleMode: 'hybrid',
    showCumulative: false,
    alignMonSun: true,
    accentColor: ''
  };
  try {
    let parsed = null;
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(OM_PROFILE_MONTH_PREFS_KEY) : null;
    if (raw) {
      parsed = JSON.parse(raw);
    } else {
      const bootPm = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences?.profileMonthPrefs)
        || (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterSettings?.uiPreferences?.profileMonthPrefs)
        || null;
      if (bootPm && typeof bootPm === 'object') parsed = bootPm;
    }
    if (!parsed || typeof parsed !== 'object') return defaults;
    const parsedAccent = omHmNormalizeColorToHex(parsed.accentColor);
    return {
      view: OM_PROFILE_MONTH_VALID_VIEWS.has(parsed.view) ? parsed.view : defaults.view,
      scaleMode: OM_PROFILE_MONTH_VALID_SCALES.has(parsed.scaleMode) ? parsed.scaleMode : defaults.scaleMode,
      showCumulative: typeof parsed.showCumulative === 'boolean' ? parsed.showCumulative : defaults.showCumulative,
      alignMonSun: typeof parsed.alignMonSun === 'boolean' ? parsed.alignMonSun : defaults.alignMonSun,
      accentColor: parsedAccent || ''
    };
  } catch {
    return defaults;
  }
}

function omHmSaveMonthPrefs(prefs) {
  try {
    const payload = {
      view: OM_PROFILE_MONTH_VALID_VIEWS.has(prefs?.view) ? prefs.view : 'pulse',
      scaleMode: OM_PROFILE_MONTH_VALID_SCALES.has(prefs?.scaleMode) ? prefs.scaleMode : 'hybrid',
      showCumulative: Boolean(prefs?.showCumulative),
      alignMonSun: prefs?.alignMonSun !== false,
      accentColor: omHmNormalizeColorToHex(prefs?.accentColor) || ''
    };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OM_PROFILE_MONTH_PREFS_KEY, JSON.stringify(payload));
    }
    if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
      if (!window.__AGContextMeterSettings.uiPreferences || typeof window.__AGContextMeterSettings.uiPreferences !== 'object') {
        window.__AGContextMeterSettings.uiPreferences = {};
      }
      window.__AGContextMeterSettings.uiPreferences.profileMonthPrefs = payload;
    }
    if (typeof saveSettingsPayloadBridge === 'function') {
      void saveSettingsPayloadBridge({ uiPreferences: { profileMonthPrefs: payload } });
    }
  } catch { }
}

function omHmMonthFormatTokens(v, compactInt = false) {
  if (v === null || v === undefined) return '—';
  const num = Number(v);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1e12) return (num / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
  if (num >= 1e9) return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (num >= 1e6) {
    const n = num / 1e6;
    if (compactInt && Math.abs(n - Math.round(n)) < 0.01) return Math.round(n) + 'M';
    return (n >= 100 ? n.toFixed(1) : n.toFixed(2)).replace(/\.?0+$/, '') + 'M';
  }
  if (num >= 1e3) {
    const n = num / 1e3;
    if (compactInt && Math.abs(n - Math.round(n)) < 0.01) return Math.round(n) + 'K';
    return (n >= 100 ? n.toFixed(0) : n.toFixed(1)).replace(/\.?0+$/, '') + 'K';
  }
  return Math.round(num).toLocaleString('en-US');
}

function omHmGetScaleContext(days, scaleMode, lang, isQuota = false) {
  if (isQuota && typeof omQuotaBuildMonthScaleContext === 'function') {
    return omQuotaBuildMonthScaleContext(days, scaleMode, lang);
  }
  const elapsed = (days || []).filter(d => !d.isFuture);
  const maxVal = Math.max(0, ...elapsed.map(d => {
    const n = Number(d.tokens || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }));

  if (scaleMode === 'linear') {
    const ceiling = maxVal > 0 ? maxVal : 1;
    const mid = ceiling / 2;
    return {
      mode: 'linear',
      ceiling,
      isLightEnvelope: false,
      envelopeLabel: omHmMonthT(lang, 'profile.month.envelopeLinearFmt', { val: omHmMonthFormatTokens(ceiling, true) }),
      ticks: maxVal > 0 ? [
        { value: ceiling, label: omHmMonthFormatTokens(ceiling, true), norm: 1.0 },
        { value: mid, label: omHmMonthFormatTokens(mid, true), norm: 0.5 }
      ] : [],
      map: (v) => {
        const val = Number(v);
        if (!Number.isFinite(val) || val <= 0) return 0;
        return Math.min(1, val / ceiling);
      }
    };
  }

  const isLightEnvelope = maxVal <= 10000000;
  const Vref = isLightEnvelope ? 10000000 : Math.max(450000000, maxVal * 1.06);
  const logMin = 1;
  const logMax = Math.max(logMin + 0.001, Math.log10(Math.max(100, Vref)));

  const mapHybrid = (v) => {
    const val = Number(v);
    if (!Number.isFinite(val) || val <= 0) return 0;
    const logComp = Math.max(0, Math.min(1, (Math.log10(Math.max(val, 10)) - logMin) / (logMax - logMin)));
    const powComp = Math.max(0, Math.min(1, Math.pow(val / Vref, 0.42)));
    return Math.min(1, 0.35 * logComp + 0.65 * powComp);
  };

  const tickValues = isLightEnvelope
    ? [10000, 100000, 1000000, 10000000]
    : (Vref > 600000000
      ? [100000, 10000000, 100000000, Vref]
      : [10000, 1000000, 10000000, 100000000]);

  const ticks = tickValues.map(tv => ({
    value: tv,
    label: omHmMonthFormatTokens(tv, true),
    norm: mapHybrid(tv)
  }));

  return {
    mode: 'hybrid',
    ceiling: Vref,
    isLightEnvelope,
    envelopeLabel: isLightEnvelope
      ? omHmMonthT(lang, 'profile.month.envelopeLight')
      : omHmMonthT(lang, 'profile.month.envelopeHeavyFmt', { val: omHmMonthFormatTokens(Vref, true) }),
    ticks,
    map: mapHybrid
  };
}

function omHmMonotoneSplinePath(points) {
  if (!Array.isArray(points) || !points.length) return '';
  const validPts = points.filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!validPts.length) return '';
  if (validPts.length === 1) return `M ${validPts[0].x.toFixed(2)} ${validPts[0].y.toFixed(2)}`;
  if (validPts.length === 2) {
    return `M ${validPts[0].x.toFixed(2)} ${validPts[0].y.toFixed(2)} L ${validPts[1].x.toFixed(2)} ${validPts[1].y.toFixed(2)}`;
  }

  const n = validPts.length;
  const d = [];
  const m = new Array(n).fill(0);

  for (let i = 0; i < n - 1; i++) {
    const dx = validPts[i + 1].x - validPts[i].x;
    const dy = validPts[i + 1].y - validPts[i].y;
    d.push(dx === 0 ? 0 : dy / dx);
  }

  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else m[i] = (d[i - 1] + d[i]) / 2;
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }

  let pathStr = `M ${validPts[0].x.toFixed(2)} ${validPts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = validPts[i];
    const p1 = validPts[i + 1];
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = p0.y + m[i] * dx;
    const cp2x = p1.x - dx;
    const cp2y = p1.y - m[i + 1] * dx;
    pathStr += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return pathStr;
}

function omHmGroupDaysIntoWeeks(days, alignMonSun, isQuota = false) {
  const weeks = [];
  if (alignMonSun) {
    let currentSlots = new Array(7).fill(null);
    for (const d of days) {
      if (d.monIndex === 0 && currentSlots.some(Boolean)) {
        weeks.push(currentSlots);
        currentSlots = new Array(7).fill(null);
      }
      currentSlots[d.monIndex] = d;
    }
    if (currentSlots.some(Boolean)) weeks.push(currentSlots);
  } else {
    for (let i = 0; i < days.length; i += 7) {
      const slice = days.slice(i, i + 7);
      const slots = new Array(7).fill(null);
      slice.forEach((d, idx) => { slots[idx] = d; });
      weeks.push(slots);
    }
  }
  return weeks.map((slots, idx) => {
    const validDays = slots.filter(Boolean);
    const first = validDays[0];
    const last = validDays[validDays.length - 1];
    const elapsed = validDays.filter(d => !d.isFuture);
    const observed = isQuota ? elapsed.filter(d => d.observed && Number.isFinite(d.tokens)) : elapsed;
    const total = observed.reduce((acc, d) => acc + (d.tokens || 0), 0);
    const isAllFuture = elapsed.length === 0;
    const hasToday = validDays.some(d => d.isToday);
    const rangeLabel = first && last
      ? (first.day === last.day ? `${first.month}/${first.day}` : `${first.month}/${first.day}-${last.month}/${last.day}`)
      : '';
    return {
      weekNum: idx + 1,
      slots,
      rangeLabel,
      total,
      isAllFuture,
      hasToday,
      elapsedCount: elapsed.length,
      observedCount: observed.length,
      hasEstimated: observed.some(d => d.estimated),
      hasReset: observed.some(d => d.resetCrossed)
    };
  });
}

function omHmComputeMonthStats(days, isQuota = false) {
  const elapsed = (days || []).filter(d => !d.isFuture);
  const observed = isQuota ? elapsed.filter(d => d.observed && Number.isFinite(d.tokens)) : elapsed;
  const active = observed.filter(d => (d.tokens || 0) > 0);
  const totalTokens = observed.reduce((acc, d) => acc + (d.tokens || 0), 0);
  const totalCost = elapsed.reduce((acc, d) => acc + (d.costUSD || 0), 0);
  const totalInput = elapsed.reduce((acc, d) => acc + (d.input || 0), 0);
  const totalCache = elapsed.reduce((acc, d) => acc + (d.cache || 0), 0);
  const totalOutput = elapsed.reduce((acc, d) => acc + (d.output || 0), 0);
  const dailyAvg = observed.length > 0 ? totalTokens / observed.length : 0;

  let peakDay = null;
  for (const d of observed) {
    if ((d.tokens || 0) > 0 && (!peakDay || d.tokens > peakDay.tokens)) peakDay = d;
  }

  const cacheDenom = totalInput + totalCache;
  const cacheRate = cacheDenom > 0 ? (totalCache / cacheDenom) * 100 : 0;
  const top3 = active.slice().sort((a, b) => (b.tokens - a.tokens) || (a.day - b.day)).slice(0, 3);

  let weekdayTokens = 0;
  let weekendTokens = 0;
  let weekdayCount = 0;
  let weekendCount = 0;
  for (const d of observed) {
    if (d.isWeekend) {
      weekendTokens += d.tokens || 0;
      weekendCount += 1;
    } else {
      weekdayTokens += d.tokens || 0;
      weekdayCount += 1;
    }
  }

  return {
    elapsedCount: elapsed.length,
    observedCount: observed.length,
    activeCount: active.length,
    hasEstimated: observed.some(d => d.estimated),
    hasReset: observed.some(d => d.resetCrossed),
    totalTokens,
    totalCost,
    totalInput,
    totalCache,
    totalOutput,
    dailyAvg,
    peakDay,
    cacheRate,
    top3,
    weekdayTokens,
    weekendTokens,
    weekdayAvg: weekdayCount > 0 ? weekdayTokens / weekdayCount : 0,
    weekendAvg: weekendCount > 0 ? weekendTokens / weekendCount : 0
  };
}

function omHmHexToRgbTuple(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(clean)) return { r: 50, g: 116, b: 246 };
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function omHmRelativeLuminance(hex) {
  const { r, g, b } = omHmHexToRgbTuple(hex);
  const lin = [r, g, b].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function omHmPickContrastText(bgHex) {
  const lum = omHmRelativeLuminance(bgHex);
  const whiteContrast = 1.05 / (lum + 0.05);
  const darkContrast = (lum + 0.05) / 0.056;
  return whiteContrast >= darkContrast ? '#ffffff' : '#111115';
}

function omHmNormalizeColorToHex(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (typeof normalizeHex === 'function') {
    const h = normalizeHex(raw);
    if (h) return h;
  }
  const s = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    const to2 = v => Math.max(0, Math.min(255, Number(v) || 0)).toString(16).padStart(2, '0');
    return `#${to2(m[1])}${to2(m[2])}${to2(m[3])}`;
  }
  return '';
}

function omHmResolveDynamicAccent(containerEl, wrapEl, isLight) {
  const fallback = isLight ? '#2563eb' : '#3274f6';
  try {
    if (typeof customColors === 'object' && customColors && customColors.tokenAccent) {
      const c = omHmNormalizeColorToHex(customColors.tokenAccent);
      if (c) return c;
    }
  } catch { }
  try {
    if (typeof resolveHostAccentColor === 'function') {
      const h = omHmNormalizeColorToHex(resolveHostAccentColor());
      if (h) return h;
    }
  } catch { }
  try {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const target = wrapEl || containerEl || document.documentElement;
      if (target) {
        const cs = window.getComputedStyle(target);
        for (const prop of ['--om-hm-accent', '--ag-host-accent', '--primary', '--accent']) {
          const val = omHmNormalizeColorToHex(cs.getPropertyValue(prop));
          if (val) return val;
        }
      }
    }
  } catch { }
  return fallback;
}

function omHmResolveMonthAccent(effectiveScale, customMonthColor, containerEl, wrapEl, isLight) {
  const customHex = omHmNormalizeColorToHex(customMonthColor);
  if (customHex) return { color: customHex, mode: 'custom' };
  if (Array.isArray(effectiveScale) && effectiveScale.length >= 5) {
    const picked = omHmNormalizeColorToHex(effectiveScale[isLight ? 3 : 2])
      || omHmNormalizeColorToHex(effectiveScale[2])
      || omHmNormalizeColorToHex(effectiveScale[3])
      || omHmNormalizeColorToHex(effectiveScale[4]);
    if (picked) return { color: picked, mode: 'follow' };
  }
  return { color: omHmResolveDynamicAccent(containerEl, wrapEl, isLight), mode: 'follow' };
}

const OM_HM_PRESET_ORDER = ['purple', 'yellow', 'green', 'blue', 'red'];

function omHmFallbackInterpolateHex(hexA, hexB, t) {
  const parse = (h) => {
    const clean = String(h || '').trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
    const n = parseInt(clean, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  };
  const a = parse(hexA) || { r: 39, g: 39, b: 42 };
  const b = parse(hexB) || { r: 50, g: 116, b: 246 };
  const ratio = Math.max(0, Math.min(1, Number(t) || 0));
  const to2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to2(a.r + (b.r - a.r) * ratio)}${to2(a.g + (b.g - a.g) * ratio)}${to2(a.b + (b.b - a.b) * ratio)}`;
}

const OM_PROFILE_HM_I18N = {
  'zh-CN': {
    title: 'Token 活动',
    firstUsePrefix: '首次使用',
    firstUseNone: '首次使用：--',
    rangeDay: '每天',
    rangeWeek: '每周',
    rangeMonth: '每月',
    rangeYear: '今年',
    rangeAll: '累计总量',
    navPrevTitle: '查看更早区间',
    navNextTitle: '查看更新区间',
    less: '少',
    more: '多',
    hoverHint: '点击格子查看当日明细，再点一次收起',
    hoverHintWeek: '点击周柱查看该周 7 日明细，再点一次收起',
    hoverHintYear: '悬停预览月份概况，点击查看该月明细并可跳转月视图',
    hoverHintAll: '点击分段或日期刻度锁定详情，支持联动定位到每天',
    paletteBtn: '色阶自定义',
    paletteReset: '恢复默认',
    paletteLevelPrefix: '档位',
    palettePresetLabel: '5 档色阶预设：',
    presetPurple: '紫色系',
    presetYellow: '黄色系',
    presetGreen: '绿色系',
    presetBlue: '蓝色系',
    presetRed: '红色系',
    paletteCustomTitle: '5 档逐格独立自定义（点击任意一格或图例「少 ▢▢▢▢▢ 多」单独调色，可设 5 种不同颜色）：',
    paletteResetLvls: '恢复 5 档预设',
    paletteLvlLabels: ['1档 · 少/无', '2档 · 低', '3档 · 中', '4档 · 高', '5档 · 多/峰'],
    paletteLvlSwatchLabels: [
      '色阶第 1 档（少/无用量）',
      '色阶第 2 档（低用量）',
      '色阶第 3 档（中等用量）',
      '色阶第 4 档（高用量）',
      '色阶第 5 档（多/峰值用量）'
    ],
    paletteLegendTitle: '点击任一色块单独修改该档位颜色',
    paletteBtnPreset: '预设',
    paletteBtnRestore: '恢复',
    paletteBtnRestorePreset: '恢复预设',
    paletteLowEnd: '色阶「少」端颜色（自动插值）',
    paletteHighEnd: '色阶「多」端颜色（自动插值）',
    paletteLowEndSwatch: '热力图「少」端颜色',
    paletteHighEndSwatch: '热力图「多」端颜色',
    thresholdBaseLabel: '分档基准：',
    thresholdModeQuantile: '自动分位（相对）',
    thresholdModeAbsolute: '固定阈值（绝对）',
    thresholdCutsLabel: '分界阈值 (M)：',
    thresholdPresetsLabel: '快捷预设：',
    thresholdPresetLight: '轻量 (1M / 5M / 20M)',
    thresholdPresetStandard: '标准 (3M / 15M / 60M)',
    thresholdPresetUltra: '重度 Ultra (80M / 240M / 600M)',
    thresholdInvalid: '请按递增顺序输入 3 个正数（单位 M），使用小数点，最多保留 6 位小数。',
    detailTotal: '总用量',
    detailInput: '新输入未缓存',
    detailCache: '缓存读取',
    detailOutput: '输出',
    detailCacheHit: '缓存命中率',
    detailCost: '估算费用',
    detailModelsTitle: '分模型消耗',
    detailNoModels: '暂无分模型明细',
    detailEmptyDay: '当日无使用记录',
    detailClose: '关闭',
    weekDetailTitle: '周明细',
    weekDailyAvg: '周日均',
    weekActiveDays: '活跃天数',
    weekDaysList: '本周 7 日拆解（点击跳转至每天视图）',
    monthDetailTitle: '月度明细',
    monthOpenView: '查看该月视图',
    summaryTotalPrefix: '区间合计',
    summaryCostPrefix: '预估费用',
    summaryDailyAvgPrefix: '折合每天',
    summaryActiveAvgPrefix: '活跃日均',
    summaryDaysSuffix: '天活跃',
    todayBadge: '（今天）',
    firstUseBadge: '（首次使用）',
    futureTip: '未来日期',
    unactivatedTip: '尚未开始使用',
    yearToTodayFmt: '{y}年（至今）',
    yearFmt: '{y}年',
    monthFmt: '{y}年{m}月',
    peakBadge: '峰值',
    cumRulerLabel: '跨账号量级尺 (10M – 100B)',
    cumZeroVal: '0 Tokens',
    cumBelowMin: '< 10M（当前 {val}）',
    cumAboveMax: '> 100B（当前 {val}）',
    cumEmptyTitle: '当前区间暂无 Token 消耗记录',
    cumEmptySub: '区间共 {days} 天，活跃 0 天',
    cumDaysMeta: '{start}–{end} · 共 {total} 天',
    cumRecordShort: '记录不足 7 天（{total} 天）',
    cumActiveMeta: '活跃 {active} 天 · 零用量 {zero} 天',
    cumPeakSpan: '{range} 占 {pct}%',
    cumWeekGroupHint: '按周聚合（共 {n} 周）',
    cumWeekSum: '当周合计',
    cumDayDelta: '当日新增',
    cumTotalLbl: '截至累计',
    cumShareLbl: '占比',
    cumConcLine: '{start}–{end}（{n}天）贡献了 {pct}% 用量',
    cumConcInsufficient: '记录少于 7 天，暂不统计集中窗口',
    cumPeakWeek: '峰值周 {range}：{val}（{pct}%）',
    cumPeakDay: '峰值日 {date}：{val}（{pct}%）',
    cumExpandDays: '展开 {n} 天',
    cumCollapseDays: '收起逐日',
    cumLocateDaily: '定位到每天',
    cumClearLock: '取消锁定',
    cumZeroDayBadge: '0'
  },
  'zh-TW': {
    title: 'Token 活動',
    firstUsePrefix: '首次使用',
    firstUseNone: '首次使用：--',
    rangeDay: '每天',
    rangeWeek: '每週',
    rangeMonth: '每月',
    rangeYear: '今年',
    rangeAll: '累計總量',
    navPrevTitle: '檢視更早區間',
    navNextTitle: '檢視更新區間',
    less: '少',
    more: '多',
    hoverHint: '點擊格子查看當日明細，再點一次收起',
    hoverHintWeek: '點擊週柱查看該週 7 日明細，再點一次收起',
    hoverHintYear: '懸停預覽月份概況，點擊檢視該月明細並可跳轉月視圖',
    hoverHintAll: '點擊分段或日期刻度鎖定詳情，支援聯動定位到每天',
    paletteBtn: '色階自訂',
    paletteReset: '恢復預設',
    paletteLevelPrefix: '檔位',
    palettePresetLabel: '5 檔色階預設：',
    presetPurple: '紫色系',
    presetYellow: '黃色系',
    presetGreen: '綠色系',
    presetBlue: '藍色系',
    presetRed: '紅色系',
    paletteCustomTitle: '5 檔逐格獨立自訂（點擊任意一格或圖例「少 ▢▢▢▢▢ 多」單獨調色，可設 5 種不同顏色）：',
    paletteResetLvls: '恢復 5 檔預設',
    paletteLvlLabels: ['1檔 · 少/無', '2檔 · 低', '3檔 · 中', '4檔 · 高', '5檔 · 多/峰'],
    paletteLvlSwatchLabels: [
      '色階第 1 檔（少/無用量）',
      '色階第 2 檔（低用量）',
      '色階第 3 檔（中等用量）',
      '色階第 4 檔（高用量）',
      '色階第 5 檔（多/峰值用量）'
    ],
    paletteLegendTitle: '點擊任一色塊單獨修改該檔位顏色',
    paletteBtnPreset: '預設',
    paletteBtnRestore: '恢復',
    paletteBtnRestorePreset: '恢復預設',
    paletteLowEnd: '色階「少」端顏色（自動插值）',
    paletteHighEnd: '色階「多」端顏色（自動插值）',
    paletteLowEndSwatch: '熱力圖「少」端顏色',
    paletteHighEndSwatch: '熱力圖「多」端顏色',
    thresholdBaseLabel: '分檔基準：',
    thresholdModeQuantile: '自動分位（相對）',
    thresholdModeAbsolute: '固定閾值（絕對）',
    thresholdCutsLabel: '分界閾值 (M)：',
    thresholdPresetsLabel: '快捷預設：',
    thresholdPresetLight: '輕量 (1M / 5M / 20M)',
    thresholdPresetStandard: '標準 (3M / 15M / 60M)',
    thresholdPresetUltra: '重度 Ultra (80M / 240M / 600M)',
    thresholdInvalid: '請依遞增順序輸入 3 個正數（單位 M），使用小數點，最多保留 6 位小數。',
    detailTotal: '總用量',
    detailInput: '新輸入未快取',
    detailCache: '快取讀取',
    detailOutput: '輸出',
    detailCacheHit: '快取命中率',
    detailCost: '估算費用',
    detailModelsTitle: '依模型消耗',
    detailNoModels: '暫無依模型明細',
    detailEmptyDay: '當日無使用記錄',
    detailClose: '關閉',
    weekDetailTitle: '週明細',
    weekDailyAvg: '週日均',
    weekActiveDays: '活躍天數',
    weekDaysList: '本週 7 日拆解（點擊跳轉至每天視圖）',
    monthDetailTitle: '月度明細',
    monthOpenView: '檢視該月視圖',
    summaryTotalPrefix: '區間合計',
    summaryCostPrefix: '預估費用',
    summaryDailyAvgPrefix: '折合每天',
    summaryActiveAvgPrefix: '活躍日均',
    summaryDaysSuffix: '天活躍',
    todayBadge: '（今天）',
    firstUseBadge: '（首次使用）',
    futureTip: '未來日期',
    unactivatedTip: '尚未開始使用',
    yearToTodayFmt: '{y}年（至今）',
    yearFmt: '{y}年',
    monthFmt: '{y}年{m}月',
    peakBadge: '峰值',
    cumRulerLabel: '跨帳號量級尺 (10M – 100B)',
    cumZeroVal: '0 Tokens',
    cumBelowMin: '< 10M（目前 {val}）',
    cumAboveMax: '> 100B（目前 {val}）',
    cumEmptyTitle: '目前區間尚無 Token 消耗記錄',
    cumEmptySub: '區間共 {days} 天，活躍 0 天',
    cumDaysMeta: '{start}–{end} · 共 {total} 天',
    cumRecordShort: '記錄不足 7 天（{total} 天）',
    cumActiveMeta: '活躍 {active} 天 · 零用量 {zero} 天',
    cumPeakSpan: '{range} 佔 {pct}%',
    cumWeekGroupHint: '按週彙總（共 {n} 週）',
    cumWeekSum: '當週合計',
    cumDayDelta: '當日新增',
    cumTotalLbl: '截至累計',
    cumShareLbl: '佔比',
    cumConcLine: '{start}–{end}（{n}天）貢獻了 {pct}% 用量',
    cumConcInsufficient: '記錄少於 7 天，暫不統計集中視窗',
    cumPeakWeek: '峰值週 {range}：{val}（{pct}%）',
    cumPeakDay: '峰值日 {date}：{val}（{pct}%）',
    cumExpandDays: '展開 {n} 天',
    cumCollapseDays: '收起逐日',
    cumLocateDaily: '定位到每天',
    cumClearLock: '取消鎖定',
    cumZeroDayBadge: '0'
  },
  en: {
    title: 'Token Activity',
    firstUsePrefix: 'First Use',
    firstUseNone: 'First Use: --',
    rangeDay: 'Daily',
    rangeWeek: 'Weekly',
    rangeMonth: 'Monthly',
    rangeYear: 'This Year',
    rangeAll: 'Cumulative',
    navPrevTitle: 'Previous window',
    navNextTitle: 'Next window',
    less: 'Less',
    more: 'More',
    hoverHint: 'Click a cell to see that day, click again to close',
    hoverHintWeek: 'Click a weekly bar to inspect its 7-day breakdown',
    hoverHintYear: 'Hover to preview a month, or click to inspect and open month view',
    hoverHintAll: 'Click a strip segment or date tick to lock details',
    paletteBtn: 'Scale Colors',
    paletteReset: 'Reset',
    paletteLevelPrefix: 'Level',
    palettePresetLabel: '5-Stop Presets:',
    presetPurple: 'Purple',
    presetYellow: 'Yellow',
    presetGreen: 'Green',
    presetBlue: 'Blue',
    presetRed: 'Red',
    paletteCustomTitle: 'Per-Level Custom Colors (click any stop or legend swatch to edit):',
    paletteResetLvls: 'Reset 5-Stop Preset',
    paletteLvlLabels: ['L1 · Less/0', 'L2 · Low', 'L3 · Mid', 'L4 · High', 'L5 · Peak'],
    paletteLvlSwatchLabels: [
      'Heatmap Stop 1 (Less / 0)',
      'Heatmap Stop 2 (Low)',
      'Heatmap Stop 3 (Medium)',
      'Heatmap Stop 4 (High)',
      'Heatmap Stop 5 (More / Peak)'
    ],
    paletteLegendTitle: 'Click any legend swatch to customize that level',
    paletteBtnPreset: 'Preset',
    paletteBtnRestore: 'Restore',
    paletteBtnRestorePreset: 'Reset Preset',
    paletteLowEnd: 'Scale "Less" Endpoint (Auto-Interpolate)',
    paletteHighEnd: 'Scale "More" Endpoint (Auto-Interpolate)',
    paletteLowEndSwatch: 'Heatmap "Less" Endpoint',
    paletteHighEndSwatch: 'Heatmap "More" Endpoint',
    thresholdBaseLabel: 'Tiering Mode:',
    thresholdModeQuantile: 'Auto Quantile (Relative)',
    thresholdModeAbsolute: 'Fixed Thresholds (Absolute)',
    thresholdCutsLabel: 'Cutoffs (M):',
    thresholdPresetsLabel: 'Quick Presets:',
    thresholdPresetLight: 'Light (1M / 5M / 20M)',
    thresholdPresetStandard: 'Standard (3M / 15M / 60M)',
    thresholdPresetUltra: 'Heavy Ultra (80M / 240M / 600M)',
    thresholdInvalid: 'Enter 3 increasing positive values in M. Use a decimal point and up to 6 decimal places.',
    detailTotal: 'Total Tokens',
    detailInput: 'Uncached Input',
    detailCache: 'Cache Read',
    detailOutput: 'Output',
    detailCacheHit: 'Cache Hit',
    detailCost: 'Estimated Cost',
    detailModelsTitle: 'By Model',
    detailNoModels: 'No per-model records',
    detailEmptyDay: 'No usage recorded on this day',
    detailClose: 'Close',
    weekDetailTitle: 'Weekly Breakdown',
    weekDailyAvg: 'Daily Avg',
    weekActiveDays: 'Active Days',
    weekDaysList: '7-Day Breakdown (click a day to jump to Daily view)',
    monthDetailTitle: 'Monthly Breakdown',
    monthOpenView: 'Open Monthly View',
    summaryTotalPrefix: 'Range Total',
    summaryCostPrefix: 'Estimated Cost',
    summaryDailyAvgPrefix: 'Daily Avg',
    summaryActiveAvgPrefix: 'Active Day Avg',
    summaryDaysSuffix: 'active days',
    todayBadge: ' (Today)',
    firstUseBadge: ' (First Use)',
    futureTip: 'Future date',
    unactivatedTip: 'Before first use',
    yearToTodayFmt: '{y} (YTD)',
    yearFmt: '{y}',
    monthFmt: '{y}-{m}',
    peakBadge: 'Peak',
    cumRulerLabel: 'Cross-Account Log Ruler (10M – 100B)',
    cumZeroVal: '0 Tokens',
    cumBelowMin: '< 10M ({val})',
    cumAboveMax: '> 100B ({val})',
    cumEmptyTitle: 'No token usage recorded in this window',
    cumEmptySub: '{days} days in window, 0 active days',
    cumDaysMeta: '{start}–{end} · {total}d',
    cumRecordShort: 'Short history ({total}d < 7d)',
    cumActiveMeta: '{active} active · {zero} zero days',
    cumPeakSpan: '{range} ({pct}%)',
    cumWeekGroupHint: 'Grouped by week ({n}w)',
    cumWeekSum: 'Week Total',
    cumDayDelta: 'Daily Delta',
    cumTotalLbl: 'Cumulative',
    cumShareLbl: 'Share',
    cumConcLine: '{start}–{end} ({n}d) accounted for {pct}% of usage',
    cumConcInsufficient: 'Under 7 days recorded; concentration window omitted',
    cumPeakWeek: 'Peak week {range}: {val} ({pct}%)',
    cumPeakDay: 'Peak day {date}: {val} ({pct}%)',
    cumExpandDays: 'Expand {n} days',
    cumCollapseDays: 'Collapse days',
    cumLocateDaily: 'Locate in Daily',
    cumClearLock: 'Clear Lock',
    cumZeroDayBadge: '0'
  }
};

function omHmFmtTpl(tpl, vars = {}) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
}

function omHmResolveLang(lang) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
    return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN'));
  }
  const raw = String(lang || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN') || 'zh-CN').toLowerCase();
  if (raw.includes('tw') || raw.includes('hk') || raw.includes('hant')) return 'zh-TW';
  if (raw.startsWith('en')) return 'en';
  return 'zh-CN';
}

function omHmGetCopy(lang) {
  const norm = omHmResolveLang(lang);
  if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
    return globalThis.__AG_LOCALIZE_DICT__(norm, OM_PROFILE_HM_I18N, 'heatmap');
  }
  return OM_PROFILE_HM_I18N[norm] || OM_PROFILE_HM_I18N['zh-CN'];
}

function omHmFormatYmd(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function omHmFormatDotYmd(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function omHmFormatShortDot(ymd, includeYear = false) {
  const parts = String(ymd || '').split('-');
  if (parts.length !== 3) return String(ymd || '');
  return includeYear ? `${parts[0]}.${parts[1]}.${parts[2]}` : `${parts[1]}.${parts[2]}`;
}

function omHmFormatDotRange(startYmd, endYmd, sep = ' - ', forceYear = false) {
  const sYear = String(startYmd || '').slice(0, 4);
  const eYear = String(endYmd || '').slice(0, 4);
  const includeYear = Boolean(forceYear || (sYear && eYear && sYear !== eYear));
  return `${omHmFormatShortDot(startYmd, includeYear)}${sep}${omHmFormatShortDot(endYmd, includeYear)}`;
}

function omHmDiffCalendarDays(startDate, endDate) {
  const sUtc = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const eUtc = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  return Math.round((eUtc - sUtc) / 86400000);
}

function omHmParseYmd(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function omHmAddDays(dt, delta) {
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta);
}

function omHmEstimateMonthWidthPx(text, fontSizePx = 10.5) {
  const str = String(text || '');
  if (!str) return 0;
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const cp = str.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if ((cp >= 0x3000 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef)) {
      units += 1.02;
    } else if (cp >= 0x0600 && cp <= 0x06ff) {
      units += 0.62;
    } else if ((cp >= 0x0900 && cp <= 0x0dff) || (cp >= 0x0e00 && cp <= 0x0e7f)) {
      const isMark = (cp >= 0x093c && cp <= 0x094f) || (cp >= 0x09bc && cp <= 0x09cd) || (cp >= 0x0dca && cp <= 0x0ddf) || (cp >= 0x0e31 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e);
      units += isMark ? 0.14 : 0.72;
    } else if (cp === 0x20 || cp === 0x2e || cp === 0x2c || cp === 0x27 || cp === 0x69 || cp === 0x6c || cp === 0x49 || cp === 0x6a || cp === 0x74 || cp === 0x66) {
      units += 0.36;
    } else if (cp === 0x57 || cp === 0x4d || cp === 0x6d || cp === 0x77 || cp === 0x0416 || cp === 0x0428 || cp === 0x0429 || cp === 0x042e) {
      units += 0.84;
    } else {
      units += 0.58;
    }
  }
  return Math.ceil(units * fontSizePx * 1.06 + 2);
}

function omHmSelectSafeMonthMarkers(rawMonthStarts, opts = {}) {
  const colCount = Math.max(1, Number(opts.colCount) || 52);
  const colPitchPx = Math.max(8, Number(opts.colPitchPx) || 14);
  const fontSizePx = Number(opts.fontSizePx) || 10.5;
  const minColGap = Math.max(1, Number(opts.minColGap) || 3);
  const minGapPx = Number.isFinite(Number(opts.minGapPx)) ? Number(opts.minGapPx) : 6;
  const formatLabel = typeof opts.formatLabel === 'function' ? opts.formatLabel : (m => String(m));
  const totalWidthPx = colCount * colPitchPx;
  const candidates = (Array.isArray(rawMonthStarts) ? rawMonthStarts : []).map(mm => {
    const text = formatLabel(mm.month);
    const widthPx = omHmEstimateMonthWidthPx(text, fontSizePx);
    return { month: mm.month, colIdx: mm.colIdx, text, widthPx };
  });
  if (!candidates.length) return [];
  let startIdx = 0;
  if (candidates.length > 1) {
    const first = candidates[0];
    const second = candidates[1];
    const deltaCols = second.colIdx - first.colIdx;
    const deltaPx = deltaCols * colPitchPx;
    if (deltaCols < minColGap || deltaPx < first.widthPx + minGapPx) {
      startIdx = 1;
    }
  }
  const out = [];
  let lastCol = -100;
  let lastRightPx = -1000;
  const minTailCols = colPitchPx >= 24 ? 1 : 2;
  for (let i = startIdx; i < candidates.length; i++) {
    const c = candidates[i];
    const leftPx = c.colIdx * colPitchPx;
    if (c.colIdx - lastCol < minColGap) continue;
    if (colCount - c.colIdx < minTailCols) continue;
    if (leftPx < lastRightPx + minGapPx) continue;
    if (leftPx + c.widthPx > totalWidthPx + 2) continue;
    out.push(c);
    lastCol = c.colIdx;
    lastRightPx = leftPx + c.widthPx;
  }
  return out;
}

function omHmComputeEntriesFastSig(entries) {
  if (!Array.isArray(entries)) return '0';
  const len = entries.length;
  if (len === 0) return '0';
  const idxs = len <= 5 ? Array.from({ length: len }, (_, i) => i) : [0, len >> 2, len >> 1, (len * 3) >> 2, len - 1];
  const parts = [String(len)];
  for (let i = 0; i < idxs.length; i++) {
    const e = entries[idxs[i]];
    if (Array.isArray(e)) {
      parts.push(`${e[0] || 0}:${e[7] || 0}:${e[8] || 0}:${e[9] || 0}:${e[10] ?? ''}:${e[11] || 0}`);
    } else if (e && typeof e === 'object') {
      const ts = e.ts ?? e.timestamp ?? e.date ?? e.day ?? 0;
      const tok = e.tokens ?? e.total ?? ((Number(e.input) || 0) + (Number(e.output) || 0) + (Number(e.cache) || 0) + (Number(e.cacheWrite) || 0));
      const cost = e.costUSD ?? e.cost ?? 0;
      parts.push(`${ts}:${tok}:${cost}:${e.model || ''}`);
    } else {
      parts.push('x');
    }
  }
  return parts.join(';');
}

function omHmMixHash64(h, val) {
  const num = Number.isFinite(val) ? val : 0;
  const lo = num >>> 0;
  const hi = Math.floor(num / 4294967296) >>> 0;
  h ^= lo;
  h = Math.imul(h, 16777619) >>> 0;
  h ^= hi;
  return Math.imul(h, 16777619) >>> 0;
}

function omHmComputeObjMapFastSig(map) {
  if (!map || typeof map !== 'object') return '0';
  const keys = Object.keys(map);
  const len = keys.length;
  if (len === 0) return '0';
  let sumH = 0;
  let xorH = 2166136261 >>> 0;
  for (let i = 0; i < len; i++) {
    const k = keys[i];
    const rec = map[k];
    let h = 2166136261 >>> 0;
    for (let j = 0; j < k.length; j++) {
      h ^= k.charCodeAt(j);
      h = Math.imul(h, 16777619) >>> 0;
    }
    if (rec && typeof rec === 'object') {
      const v0 = Number(rec.total ?? rec.tokens ?? 0) || 0;
      const v1 = Number(rec.input ?? rec.inputTokens ?? rec.freshInput ?? 0) || 0;
      const v2 = Number(rec.cacheWrite ?? rec.cacheCreation ?? rec.cacheCreationTokens ?? rec.cacheWriteTokens ?? rec.cacheCreationInputTokens ?? 0) || 0;
      const v3 = Number(rec.cache ?? rec.cacheRead ?? rec.cacheReadTokens ?? 0) || 0;
      const v4 = Number(rec.output ?? rec.outputTokens ?? 0) || 0;
      const v5 = Math.round((Number(rec.costUSD ?? rec.cost ?? 0) || 0) * 10000);
      const v6 = Number(rec.steps ?? 0) || 0;
      const v7 = Number(rec.calls ?? 0) || 0;
      h = omHmMixHash64(h, v0);
      h = omHmMixHash64(h, v1);
      h = omHmMixHash64(h, v2);
      h = omHmMixHash64(h, v3);
      h = omHmMixHash64(h, v4);
      h = omHmMixHash64(h, v5);
      h = omHmMixHash64(h, v6);
      h = omHmMixHash64(h, v7);
    }
    sumH = (sumH + h) >>> 0;
    xorH = (xorH ^ Math.imul(h ^ 0x9e3779b9, 2246822519)) >>> 0;
  }
  return `${len}:${sumH.toString(36)}:${xorH.toString(36)}`;
}

function omHmComputePayloadFastSig(data, opts = {}) {
  const src = data && typeof data === 'object' ? data : {};
  const isDirectDailyMap = Object.keys(src).some(k => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const dailyMap = isDirectDailyMap
    ? src
    : (src.dailyMap || src.allDailyMap || src.filteredDailyMap || null);
  const dailyInsights = src.dailyInsights || src.crossSessionInsights?.dailyInsights || null;
  const dailyModelMap = src.dailyModelMap || src.dailyModelMapBySource?.all || null;
  const entries = Array.isArray(src.entries) ? src.entries : (Array.isArray(src.usageBilling?.calls) ? src.usageBilling.calls : null);
  const todayStr = String(opts.todayStr || src.todayStr || omHmFormatYmd(new Date()));
  const firstStr = String(src.firstUseDate || opts.firstUseDate || '').trim();
  const modelFilter = String(opts.modelFilter || src.modelFilter || '').trim().toLowerCase();
  const sumObj = src.summary || null;
  const sumSig = sumObj ? `${sumObj.grandTotalTokens ?? sumObj.totalTokens ?? ''}:${sumObj.totalCostUSD ?? sumObj.totalCost ?? ''}:${sumObj.updatedAt ?? ''}` : '';
  const ql = src.quotaLedger;
  let qlSig = '';
  if (ql && typeof ql === 'object') {
    const byPool = ql.byPool && typeof ql.byPool === 'object' ? ql.byPool : null;
    const poolKeys = byPool ? Object.keys(byPool).sort() : [];
    const poolParts = poolKeys.map(pk => {
      const pObj = byPool[pk] || {};
      const dmSig = omHmComputeObjMapFastSig(pObj.dailyMap);
      const wc = pObj.weeklyCapacity;
      const wcSig = wc && typeof wc === 'object'
        ? `${wc.approxTotalTokens ?? ''}:${wc.tokensPerPp ?? ''}:${wc.matchedPp ?? ''}:${wc.pricedPp ?? ''}:${wc.unmatchedPp ?? ''}:${wc.intervals ?? ''}:${Array.isArray(wc.models) ? wc.models.length : 0}`
        : '';
      const snapLen = Array.isArray(pObj.recentSnapshots) ? pObj.recentSnapshots.length : 0;
      return `${pk}:${dmSig}:${wcSig}:${snapLen}`;
    }).join(',');
    const tsObj = ql.tokenSlots && typeof ql.tokenSlots === 'object' ? ql.tokenSlots : null;
    let tsSig = '';
    if (tsObj) {
      const tKeys = Object.keys(tsObj);
      let tsSum = 0;
      for (let ti = 0; ti < tKeys.length; ti++) {
        const tk = tKeys[ti];
        const slotsArr = tsObj[tk];
        let h = tKeys[ti].length;
        if (Array.isArray(slotsArr)) {
          for (let si = 0; si < slotsArr.length; si++) {
            const sl = slotsArr[si];
            const sv = Number(sl?.tokens ?? sl?.total ?? sl ?? 0) || 0;
            h = ((h * 31) + (sv >>> 0)) >>> 0;
          }
        }
        tsSum = (tsSum + h) >>> 0;
      }
      tsSig = `${tKeys.length}:${tsSum.toString(36)}`;
    }
    const poolsArrSig = Array.isArray(ql.pools) ? ql.pools.join(',') : '';
    qlSig = `${ql.accountScopeKey || ''}:${ql.windowKey || ''}:${ql.startDayYmd || ''}:${ql.endDayYmd || ''}:${ql.tokenStartDayYmd || ''}:${ql.tokenEndDayYmd || ''}:${ql.samplingHint || ''}:${ql.hasInsufficientHistory ? 1 : 0}:${poolsArrSig}:${poolParts}:${tsSig}`;
  }
  const dmmKeys = dailyModelMap && typeof dailyModelMap === 'object' ? Object.keys(dailyModelMap).length : 0;
  return [
    todayStr,
    firstStr,
    modelFilter,
    sumSig,
    omHmComputeEntriesFastSig(entries),
    omHmComputeObjMapFastSig(dailyMap),
    omHmComputeObjMapFastSig(dailyInsights),
    String(dmmKeys),
    qlSig
  ].join('|');
}

const _omHmNormCache = { sig: '', result: null };

function omHmShortTok(n) {
  if (typeof short === 'function') return short(n);
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

function omHmCompactTick(n) {
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e12) return `${parseFloat((v / 1e12).toFixed(2))}T`;
  if (v >= 1e9) return `${parseFloat((v / 1e9).toFixed(2))}B`;
  if (v >= 1e6) return `${parseFloat((v / 1e6).toFixed(1))}M`;
  if (v >= 1e3) return `${parseFloat((v / 1e3).toFixed(0))}K`;
  return String(Math.round(v));
}

function omHmIsolateRtl(text, lang) {
  if (typeof text !== 'string' || !text) return text;
  const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
  const effLang = lang || (g && g.__AG_PANEL_LANG__) || (typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'en');
  if (g && typeof g.__AG_ISOLATE_RTL_TOKENS__ === 'function') {
    return g.__AG_ISOLATE_RTL_TOKENS__(text, effLang);
  }
  return text;
}

function omHmFormatUsd(val, lang) {
  const v = Number(val || 0);
  let out = '$0.00';
  if (Number.isFinite(v) && v > 0) {
    out = v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`;
  }
  return omHmIsolateRtl(out, lang);
}

function omHmResolveLvl(tokens) {
  const v = Number(tokens || 0);
  if (!(v > 0)) return 0;
  if (v < 3e6) return 1;
  if (v < 15e6) return 2;
  if (v < 60e6) return 3;
  return 4;
}

function omHmResolveWeeklyLvl(tokens, maxVal) {
  const v = Number(tokens || 0);
  if (!(v > 0)) return 0;
  if (v < 10e6) return 1;
  if (v < 60e6) return 2;
  if (v < 250e6) return 3;
  return maxVal > 0 && v < maxVal * 0.2 ? 2 : 4;
}

function omHmFallbackResolveScaleEnvelope(windowMax, mode = 'yearly') {
  const maxVal = Math.max(0, Number(windowMax) || 0);
  if (mode === 'weekly') {
    if (maxVal <= 400e3) return { mode: 'weekly', tier: '400K', label: '400K', anchor: 400e3, hCap: 0.38, overflow: false, overflowThreshold: 2e9, refTicks: [40e3, 400e3] };
    if (maxVal <= 4e6) return { mode: 'weekly', tier: '4M', label: '4M', anchor: 4e6, hCap: 0.52, overflow: false, overflowThreshold: 2e9, refTicks: [400e3, 4e6] };
    if (maxVal <= 40e6) return { mode: 'weekly', tier: '40M', label: '40M', anchor: 40e6, hCap: 0.68, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6] };
    if (maxVal <= 400e6) return { mode: 'weekly', tier: '400M', label: '400M', anchor: 400e6, hCap: 0.84, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6] };
    if (maxVal <= 2e9) return { mode: 'weekly', tier: '2B', label: '2B', anchor: 2e9, hCap: 1.0, overflow: false, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6, 2e9] };
    return { mode: 'weekly', tier: '2B+', label: '2B+', anchor: 2e9, hCap: 1.0, overflow: true, overflowThreshold: 2e9, refTicks: [4e6, 40e6, 400e6, 2e9] };
  }
  if (maxVal <= 100e3) return { mode: 'yearly', tier: '100K', label: '100K', anchor: 100e3, dCap: 24, hCap: 0.38, overflow: false, overflowThreshold: 1e9, refRings: [100e3] };
  if (maxVal <= 1e6) return { mode: 'yearly', tier: '1M', label: '1M', anchor: 1e6, dCap: 32, hCap: 0.52, overflow: false, overflowThreshold: 1e9, refRings: [100e3, 1e6] };
  if (maxVal <= 10e6) return { mode: 'yearly', tier: '10M', label: '10M', anchor: 10e6, dCap: 40, hCap: 0.68, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6] };
  if (maxVal <= 100e6) return { mode: 'yearly', tier: '100M', label: '100M', anchor: 100e6, dCap: 49, hCap: 0.84, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6] };
  if (maxVal <= 1e9) return { mode: 'yearly', tier: '1B', label: '1B', anchor: 1e9, dCap: 58, hCap: 1.0, overflow: false, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6, 1e9] };
  return { mode: 'yearly', tier: '1B+', label: '1B+', anchor: 1e9, dCap: 58, hCap: 1.0, overflow: true, overflowThreshold: 1e9, refRings: [1e6, 10e6, 100e6, 1e9] };
}

function omHmFallbackPiecewiseScale(value, anchors, minSize, zeroSize) {
  const v = Number(value) || 0;
  if (v <= 0) return { size: zeroSize, response: 0, overflow: false };
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (v <= first.anchor) {
    const t = Math.pow(Math.max(0, v / first.anchor), 0.5);
    const size = minSize + (first.size - minSize) * t;
    return { size, response: size / last.size, overflow: false };
  }
  if (v >= last.anchor) {
    return { size: last.size, response: 1, overflow: v > last.anchor };
  }
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (v <= b.anchor) {
      const logT = (Math.log10(v) - Math.log10(a.anchor)) / (Math.log10(b.anchor) - Math.log10(a.anchor));
      const size = a.size + (b.size - a.size) * Math.max(0, Math.min(1, logT));
      return { size, response: size / last.size, overflow: false };
    }
  }
  return { size: last.size, response: 1, overflow: false };
}

function omHmFallbackMapBarHeightPx(value, env, chartHeightPx = 96, opts = {}) {
  const v = Number(value) || 0;
  const minPx = Number.isFinite(Number(opts.minPx)) ? Number(opts.minPx) : 3.0;
  if (v <= 0) return { height: 0, response: 0, overflow: false };
  const anchors = [
    { anchor: 400e3, size: Math.max(minPx, 0.38 * chartHeightPx) },
    { anchor: 4e6, size: Math.max(minPx, 0.52 * chartHeightPx) },
    { anchor: 40e6, size: Math.max(minPx, 0.68 * chartHeightPx) },
    { anchor: 400e6, size: Math.max(minPx, 0.84 * chartHeightPx) },
    { anchor: 2e9, size: Math.max(minPx, 1.0 * chartHeightPx) }
  ];
  const r = omHmFallbackPiecewiseScale(v, anchors, minPx, 0);
  return { height: r.size, response: r.response, overflow: r.overflow };
}

function omHmFallbackMapBubbleDiameter(value) {
  const v = Number(value) || 0;
  if (v <= 0) return { diameter: 5.0, radius: 2.5, response: 0, overflow: false };
  const anchors = [
    { anchor: 100e3, size: 24 },
    { anchor: 1e6, size: 32 },
    { anchor: 10e6, size: 40 },
    { anchor: 100e6, size: 49 },
    { anchor: 1e9, size: 58 }
  ];
  const r = omHmFallbackPiecewiseScale(v, anchors, 8.0, 5.0);
  return { diameter: r.size, radius: r.size / 2, response: r.response, overflow: r.overflow };
}

function omHmFallbackLogRuler(totalTokens) {
  const v = Math.max(0, Number(totalTokens) || 0);
  const ticks = [
    { value: 10e6, label: '10M', pct: 0 },
    { value: 100e6, label: '100M', pct: 25 },
    { value: 1e9, label: '1B', pct: 50 },
    { value: 10e9, label: '10B', pct: 75 },
    { value: 100e9, label: '100B', pct: 100 }
  ];
  if (v <= 0) return { status: 'zero', pct: 0, value: 0, ticks };
  if (v < 10e6) return { status: 'below_min', pct: 0, value: v, ticks };
  if (v > 100e9) return { status: 'above_max', pct: 100, value: v, ticks };
  const pct = Math.max(0, Math.min(100, ((Math.log10(v) - 7) / 4) * 100));
  return { status: 'in_range', pct, value: v, ticks };
}

function omHmFallbackCumSummary(dailyMap, startYmd, endYmd) {
  const map = dailyMap || {};
  const sDt = omHmParseYmd(startYmd);
  const eDt = omHmParseYmd(endYmd);
  if (!sDt || !eDt || eDt.getTime() < sDt.getTime()) {
    return {
      startDate: startYmd || '', endDate: endYmd || '', totalDays: 0, activeDays: 0, zeroDays: 0,
      intervalTotal: 0, grouping: 'daily', dailyEntries: [], segments: [], topPeaks: [],
      mergedPeakSpans: [], peakDay: null, peakWeek: null, concentration: null,
      concentrationOmittedReason: 'empty', ruler: omHmFallbackLogRuler(0)
    };
  }
  const sMs = Date.UTC(sDt.getFullYear(), sDt.getMonth(), sDt.getDate());
  const eMs = Date.UTC(eDt.getFullYear(), eDt.getMonth(), eDt.getDate());
  const totalDays = Math.floor((eMs - sMs) / 86400000) + 1;
  const dailyEntries = [];
  let intervalTotal = 0;
  let activeDays = 0;
  for (let i = 0; i < totalDays; i++) {
    const dObj = new Date(sMs + i * 86400000);
    const dk = `${dObj.getUTCFullYear()}-${String(dObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dObj.getUTCDate()).padStart(2, '0')}`;
    const rec = map[dk];
    const tokens = Math.max(0, Number(rec?.total) || 0);
    const input = Math.max(0, Number(rec?.input) || 0);
    const cache = Math.max(0, Number(rec?.cache) || 0);
    const output = Math.max(0, Number(rec?.output) || 0);
    intervalTotal += tokens;
    if (tokens > 0) activeDays += 1;
    dailyEntries.push({
      idx: i, key: dk, date: dk, dayNumber: i + 1, tokens, input, cache, output,
      isZero: tokens === 0, cumulativeTokens: intervalTotal, sharePct: 0
    });
  }
  let peakDay = null;
  dailyEntries.forEach(d => {
    d.sharePct = intervalTotal > 0 ? (d.tokens / intervalTotal) * 100 : 0;
    if (d.tokens > 0 && (!peakDay || d.tokens > peakDay.tokens)) {
      peakDay = { date: d.date, tokens: d.tokens, sharePct: d.sharePct, dayNumber: d.dayNumber };
    }
  });
  const zeroDays = totalDays - activeDays;
  const grouping = totalDays > 90 ? 'weekly' : 'daily';
  const rawItems = [];
  if (grouping === 'daily') {
    dailyEntries.forEach((d, idx) => {
      rawItems.push({
        idx, key: d.date, startDate: d.date, endDate: d.date, daysCount: 1,
        dayNumber: d.dayNumber, tokens: d.tokens, cumulativeTokens: d.cumulativeTokens,
        sharePct: d.sharePct, isZero: d.isZero, weekIdx: Math.floor(idx / 7), days: [d]
      });
    });
  } else {
    const weekCount = Math.ceil(totalDays / 7);
    for (let w = 0; w < weekCount; w++) {
      const slice = dailyEntries.slice(w * 7, Math.min((w + 1) * 7, totalDays));
      const weekTokens = slice.reduce((s, x) => s + x.tokens, 0);
      const lastDay = slice[slice.length - 1];
      rawItems.push({
        idx: w, key: slice[0].date, startDate: slice[0].date, endDate: lastDay.date,
        daysCount: slice.length, dayNumber: w + 1, tokens: weekTokens,
        cumulativeTokens: lastDay.cumulativeTokens,
        sharePct: intervalTotal > 0 ? (weekTokens / intervalTotal) * 100 : 0,
        isZero: weekTokens === 0, weekIdx: w, days: slice
      });
    }
  }
  let peakWeek = null;
  if (grouping === 'weekly') {
    rawItems.forEach(wItem => {
      if (wItem.tokens > 0 && (!peakWeek || wItem.tokens > peakWeek.tokens)) {
        peakWeek = { startDate: wItem.startDate, endDate: wItem.endDate, tokens: wItem.tokens, sharePct: wItem.sharePct };
      }
    });
  }
  const itemCount = rawItems.length;
  let accPct = 0;
  const segments = rawItems.map((item, idx) => {
    const equidistantPct = itemCount <= 1 ? 50 : ((idx + 0.5) / itemCount) * 100;
    const widthPct = intervalTotal > 0 && item.tokens > 0 ? (item.tokens / intervalTotal) * 100 : 0;
    const startPct = accPct;
    accPct += widthPct;
    const centerPct = widthPct > 0 ? startPct + widthPct / 2 : equidistantPct;
    return { ...item, equidistantPct, stripWidthPct: widthPct, stripStartPct: startPct, stripEndPct: accPct, stripCenterPct: centerPct, isPeak: false, peakRank: 0 };
  });
  const topPeaks = segments.filter(s => s.tokens > 0).slice().sort((a, b) => (b.tokens - a.tokens) || (a.idx - b.idx)).slice(0, 3);
  topPeaks.forEach((p, rankIdx) => { segments[p.idx].isPeak = true; segments[p.idx].peakRank = rankIdx + 1; });
  const mergedPeakSpans = [];
  for (const seg of topPeaks.slice().sort((a, b) => a.idx - b.idx)) {
    const last = mergedPeakSpans[mergedPeakSpans.length - 1];
    if (last && seg.idx === last._lastIdx + 1) {
      last.endDate = seg.endDate;
      last.tokens += seg.tokens;
      last.sharePct = intervalTotal > 0 ? (last.tokens / intervalTotal) * 100 : 0;
      last.count += 1;
      last.isMerged = true;
      last.itemKeys.push(seg.key);
      last._lastIdx = seg.idx;
    } else {
      mergedPeakSpans.push({
        startDate: seg.startDate, endDate: seg.endDate, tokens: seg.tokens, sharePct: seg.sharePct,
        count: 1, isMerged: false, itemKeys: [seg.key], _lastIdx: seg.idx
      });
    }
  }
  let concentration = null;
  let concentrationOmittedReason = null;
  if (intervalTotal <= 0) {
    concentrationOmittedReason = 'empty';
  } else if (totalDays < 7) {
    concentrationOmittedReason = 'insufficient_days';
  } else {
    const target = intervalTotal * 0.5;
    let best = null;
    let l = 0;
    let run = 0;
    for (let r = 0; r < dailyEntries.length; r++) {
      run += dailyEntries[r].tokens;
      while (l <= r && run - dailyEntries[l].tokens >= target) {
        run -= dailyEntries[l].tokens;
        l += 1;
      }
      if (run >= target) {
        const len = r - l + 1;
        if (!best || len < best.daysCount || (len === best.daysCount && l < best._l)) {
          best = { startDate: dailyEntries[l].date, endDate: dailyEntries[r].date, daysCount: len, tokens: run, sharePct: (run / intervalTotal) * 100, _l: l };
        }
      }
    }
    if (best) {
      const { _l, ...clean } = best;
      concentration = clean;
    }
  }
  return {
    startDate: startYmd, endDate: endYmd, totalDays, activeDays, zeroDays, intervalTotal,
    grouping, dailyEntries, segments, topPeaks,
    mergedPeakSpans: mergedPeakSpans.map(({ _lastIdx, ...rest }) => rest),
    peakDay, peakWeek, concentration, concentrationOmittedReason,
    ruler: omHmFallbackLogRuler(intervalTotal)
  };
}

function omHmLoadSavedLevels() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(OM_PROFILE_HM_STORAGE_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length === 5 && arr.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) {
      return arr;
    }
  } catch { }
  return null;
}

function omHmSaveLevels(levels) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!levels) localStorage.removeItem(OM_PROFILE_HM_STORAGE_KEY);
    else localStorage.setItem(OM_PROFILE_HM_STORAGE_KEY, JSON.stringify(levels));
  } catch { }
}

function omHmDetectLightTheme(containerEl, optsTheme) {
  if (optsTheme === 'light') return true;
  if (optsTheme === 'dark') return false;
  try {
    const pageEl = containerEl?.closest?.('[data-ag-page-theme]');
    const pageAttr = pageEl?.getAttribute?.('data-ag-page-theme');
    if (pageAttr === 'light') return true;
    if (pageAttr === 'dark') return false;
  } catch { }
  try {
    if (typeof resolveEffectiveTheme === 'function') {
      return resolveEffectiveTheme() === 'light';
    }
  } catch { }
  try {
    const doc = containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const deAttr = String(doc?.documentElement?.getAttribute?.('data-theme') || doc?.body?.getAttribute?.('data-theme') || '').toLowerCase();
    if (deAttr === 'light') return true;
    if (deAttr === 'dark') return false;
    const cls = `${doc?.documentElement?.className || ''} ${doc?.body?.className || ''}`.toLowerCase();
    if (cls.includes('light') && !cls.includes('dark')) return true;
  } catch { }
  return false;
}

function omHmEnsureStyles(containerEl) {
  if (!containerEl) return;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const root = typeof containerEl.getRootNode === 'function' ? containerEl.getRootNode() : doc;
  const target = root && root.nodeType === 11 ? root : (doc.head || containerEl);
  if (!target) return;
  let st = target.querySelector?.(`#${OM_PROFILE_HM_STYLE_ID}`) || null;
  if (st && st.getAttribute?.('data-om-style-ver') === OM_PROFILE_HM_STYLE_VER) return;
  if (!st) {
    st = doc.createElement('style');
    st.id = OM_PROFILE_HM_STYLE_ID;
    st.setAttribute('data-om-view-style', 'profile-heatmap');
  }
  st.setAttribute('data-om-style-ver', OM_PROFILE_HM_STYLE_VER);
  st.textContent = `
    .om-hm-wrap {
      --om-hm-accent: var(--ag-host-accent, var(--primary, #3274f6));
      --om-hm-ctrl-active-border: rgba(255, 255, 255, 0.22);
      --om-hm-ctrl-active-bg: rgba(255, 255, 255, 0.08);
      --om-hm-ctrl-hover-border: rgba(255, 255, 255, 0.28);
      --om-hm-ctrl-hover-bg: rgba(255, 255, 255, 0.06);
      --om-hm-ctrl-focus-ring: rgba(255, 255, 255, 0.34);
      --om-hm-popover-bg: var(--ag-panel-popover-bg, #18191D);
      --om-hm-popover-border: var(--ag-host-control-border, rgba(255, 255, 255, 0.14));
      --om-hm-popover-shadow: 0 14px 36px -6px rgba(0, 0, 0, 0.64), 0 4px 12px rgba(0, 0, 0, 0.36);
      --om-hm-popover-item-hover: color-mix(in srgb, var(--ag-host-fg, #ffffff) 7%, transparent);
      --om-hm-popover-item-active-bg: color-mix(in srgb, var(--ag-host-fg, #ffffff) 13%, transparent);
      --om-hm-popover-item-active-border: color-mix(in srgb, var(--ag-host-control-border, rgba(255, 255, 255, 0.24)) 80%, transparent);
      --om-hm-bg: var(--ag-panel-card, var(--card, rgba(255, 255, 255, 0.035)));
      --om-hm-surface: rgba(148, 163, 184, 0.09);
      --om-hm-border: var(--ag-host-border, var(--border, rgba(148, 163, 184, 0.22)));
      --om-hm-text: var(--ag-host-fg, var(--foreground, #ececef));
      --om-hm-muted: var(--ag-host-fg-secondary, var(--muted-foreground, #94a3b8));
      --om-hm-lvl-0: #27272a;
      --unused-cell: #1f1f24;
      --unused-border: rgba(255, 255, 255, 0.038);
      --om-v-panel-bg: var(--om-hm-m-inset);
      --om-v-subbar-bg: transparent;
      --om-v-subbar-active: var(--om-hm-ctrl-active-bg);
      --om-v-subbar-active-border: var(--om-hm-ctrl-active-border);
      --om-v-subbar-active-text: var(--om-hm-text);
      --om-v-card-elev: var(--om-hm-m-elev);
      --om-v-card-sel: var(--om-hm-ctrl-active-bg);
      --om-v-future-border: rgba(255, 255, 255, 0.12);
      --om-v-hairline: var(--om-hm-border);
      --om-v-lvl-1: var(--om-hm-lvl-1);
      --om-v-lvl-2: var(--om-hm-lvl-2);
      --om-v-lvl-3: var(--om-hm-lvl-2);
      --om-v-lvl-4: var(--om-hm-lvl-3);
      --om-v-lvl-5: var(--om-hm-lvl-4);
      --om-v-accent: var(--om-hm-lvl-1);
      --om-v-peak: #f4f4f5;
      --om-v-bar-grad: linear-gradient(90deg, var(--om-v-lvl-2), var(--om-v-lvl-4));
      --om-v-peak-grad: linear-gradient(90deg, var(--om-v-lvl-4), var(--om-v-lvl-1));
      --om-hm-lvl-1: color-mix(in srgb, var(--om-hm-accent) 42%, #ffffff);
      --om-hm-lvl-2: color-mix(in srgb, var(--om-hm-accent) 72%, #ffffff);
      --om-hm-lvl-3: var(--om-hm-accent);
      --om-hm-lvl-4: color-mix(in srgb, var(--om-hm-accent) 68%, #0f172a);
      --om-hm-outline: #ffffff;
      --om-hm-cell-num: rgba(255, 255, 255, 0.92);
      --om-hm-cell-num-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
      --om-hm-m-card: var(--ag-panel-card, var(--card, #141418));
      --om-hm-m-inset: rgba(255, 255, 255, 0.03);
      --om-hm-m-elev: rgba(255, 255, 255, 0.065);
      --om-hm-m-hover: rgba(255, 255, 255, 0.11);
      --om-hm-m-grid: rgba(255, 255, 255, 0.075);
      --om-hm-m-future: rgba(255, 255, 255, 0.18);
      --om-hm-m-zero: #3a3a46;
      --om-hm-m-faint: #5c5c6b;
      --om-hm-m-tip-bg: var(--om-hm-popover-bg, rgba(18, 18, 24, 0.96));
      --om-hm-m-tip-shadow: var(--om-hm-popover-shadow, 0 12px 30px -6px rgba(0, 0, 0, 0.68));
      --om-hm-m-btn-active-bg: var(--ag-panel-elevated, var(--ag-panel-surface, #1e1e26));
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: 100%;
      min-width: 0;
      container-type: inline-size;
      container-name: om-hm-wrap;
      box-sizing: border-box;
      color: var(--om-hm-text);
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
    }
    .om-hm-wrap[data-theme="light"],
    [data-ag-page-theme="light"] .om-hm-wrap {
      --om-hm-ctrl-active-border: rgba(17, 19, 28, 0.22);
      --om-hm-ctrl-active-bg: rgba(17, 19, 28, 0.06);
      --om-hm-ctrl-hover-border: rgba(17, 19, 28, 0.28);
      --om-hm-ctrl-hover-bg: rgba(17, 19, 28, 0.045);
      --om-hm-ctrl-focus-ring: rgba(17, 19, 28, 0.3);
      --om-hm-popover-bg: var(--ag-panel-popover-bg, #ffffff);
      --om-hm-popover-border: var(--ag-host-control-border, rgba(17, 19, 28, 0.14));
      --om-hm-popover-shadow: 0 12px 30px -6px rgba(15, 23, 42, 0.16), 0 3px 10px rgba(15, 23, 42, 0.08);
      --om-hm-popover-item-hover: color-mix(in srgb, var(--ag-host-fg, #11131c) 5.5%, transparent);
      --om-hm-popover-item-active-bg: color-mix(in srgb, var(--ag-host-fg, #11131c) 10%, transparent);
      --om-hm-popover-item-active-border: color-mix(in srgb, var(--ag-host-control-border, rgba(17, 19, 28, 0.24)) 80%, transparent);
      --om-hm-surface: rgba(15, 23, 42, 0.045);
      --om-hm-border: var(--ag-host-border, var(--border, rgba(15, 23, 42, 0.14)));
      --om-hm-text: var(--ag-host-fg, var(--foreground, #18181b));
      --om-hm-muted: var(--ag-host-fg-secondary, var(--muted-foreground, #64748b));
      --om-hm-lvl-0: #e4e4e7;
      --unused-cell: #e4e4e7;
      --unused-border: rgba(15, 23, 42, 0.08);
      --om-v-panel-bg: var(--om-hm-m-inset);
      --om-v-subbar-bg: transparent;
      --om-v-subbar-active: var(--om-hm-ctrl-active-bg);
      --om-v-subbar-active-border: var(--om-hm-ctrl-active-border);
      --om-v-subbar-active-text: var(--om-hm-text);
      --om-v-card-elev: var(--om-hm-m-elev);
      --om-v-card-sel: var(--om-hm-ctrl-active-bg);
      --om-v-future-border: rgba(15, 23, 42, 0.16);
      --om-v-hairline: var(--om-hm-border);
      --om-v-peak: #18181b;
      --om-hm-lvl-1: color-mix(in srgb, var(--om-hm-accent) 26%, #ffffff);
      --om-hm-lvl-2: color-mix(in srgb, var(--om-hm-accent) 52%, #ffffff);
      --om-hm-lvl-3: var(--om-hm-accent);
      --om-hm-lvl-4: color-mix(in srgb, var(--om-hm-accent) 68%, #0f172a);
      --om-hm-outline: #18181b;
      --om-hm-cell-num: #18181b;
      --om-hm-cell-num-shadow: none;
      --om-hm-m-card: var(--ag-panel-card, var(--card, #ffffff));
      --om-hm-m-inset: rgba(15, 23, 42, 0.032);
      --om-hm-m-elev: rgba(15, 23, 42, 0.055);
      --om-hm-m-hover: rgba(15, 23, 42, 0.085);
      --om-hm-m-grid: rgba(15, 23, 42, 0.08);
      --om-hm-m-future: rgba(15, 23, 42, 0.2);
      --om-hm-m-zero: #cbd5e1;
      --om-hm-m-faint: #94a3b8;
      --om-hm-m-tip-bg: var(--om-hm-popover-bg, rgba(255, 255, 255, 0.97));
      --om-hm-m-tip-shadow: var(--om-hm-popover-shadow, 0 10px 26px -6px rgba(15, 23, 42, 0.16));
      --om-hm-m-btn-active-bg: var(--ag-panel-elevated, var(--ag-panel-surface, #ffffff));
    }
    .om-hm-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
      flex-wrap: wrap;
    }
    .om-hm-title-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .om-hm-title {
      font-size: 14px;
      font-weight: 450;
      color: var(--om-hm-text);
      white-space: nowrap;
    }
    .om-hm-first-badge {
      font-size: 11px;
      color: var(--om-hm-muted);
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
      border-radius: 6px;
      padding: 2px 7px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-hm-win-nav {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
    }
    .om-hm-nav-btn {
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--om-hm-border) !important;
      background: var(--om-hm-surface) !important;
      background-color: var(--om-hm-surface) !important;
      color: var(--om-hm-text) !important;
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 11px;
      line-height: 1.3;
      cursor: pointer;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms ease, background-color 140ms ease, opacity 140ms ease;
    }
    .om-hm-nav-btn:hover:not(:disabled) {
      border-color: var(--om-hm-ctrl-hover-border) !important;
      background: var(--om-hm-ctrl-hover-bg) !important;
      background-color: var(--om-hm-ctrl-hover-bg) !important;
    }
    .om-hm-nav-btn:active:not(:disabled) {
      transform: scale(0.95);
    }
    .om-hm-nav-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }
    .om-hm-meta {
      font-size: 11.5px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
    }
    .om-hm-ranges {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      flex-wrap: wrap;
    }
    .om-hm-range-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11.5px;
      font-weight: 400;
      cursor: pointer;
      white-space: nowrap;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, color 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-range-btn,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-range-btn {
      color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
    }
    .om-hm-range-btn:hover {
      color: var(--om-hm-text, #ffffff) !important;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-range-btn:hover,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-range-btn:hover {
      color: #111827 !important;
    }
    .om-hm-range-btn:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-hm-range-btn.is-active {
      background: rgba(255, 255, 255, 0.14) !important;
      background-color: rgba(255, 255, 255, 0.14) !important;
      border-color: rgba(255, 255, 255, 0.14) !important;
      color: var(--ag-seg-active-fg, #ffffff) !important;
      font-weight: 450;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-range-btn.is-active,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-range-btn.is-active {
      background: #ffffff !important;
      background-color: #ffffff !important;
      border-color: rgba(15, 23, 42, 0.12) !important;
      color: var(--ag-seg-active-fg-light, #111827) !important;
    }
    .om-hm-ranges[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-hm-range-btn.is-active,
    .om-hm-wrap[data-theme="light"] .om-hm-ranges[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-hm-range-btn.is-active,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-ranges[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-hm-range-btn.is-active {
      background: transparent !important;
      background-color: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
    .om-hm-stage {
      width: 100%;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 6px 4px 4px;
      box-sizing: border-box;
    }
    .om-hm-stage.is-cum-active,
    .om-hm-stage.is-month-active {
      overflow: visible;
      overflow-x: hidden;
      padding: 2px 0 2px;
    }
    .om-hm-stage.is-v10-active[data-om-v-classic-scroll] {
      overflow-x: auto;
      overflow-y: hidden;
      direction: ltr;
    }
    .om-hm-daily-shell {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      min-width: max-content;
      direction: ltr;
      unicode-bidi: isolate;
    }
    .om-hm-tooltip {
      position: absolute;
      left: 0;
      top: 0;
      pointer-events: none;
      z-index: 20;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 10.5px;
      line-height: 1.35;
      white-space: nowrap;
      background: var(--om-hm-bg, #18181b);
      color: var(--om-hm-text, #f4f4f5);
      border: 1px solid var(--om-hm-border, rgba(255, 255, 255, 0.12));
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
      will-change: transform;
    }
    .om-hm-tooltip[hidden] {
      display: none;
    }
    .om-hm-grid-cols {
      display: flex;
      gap: 3px;
      direction: ltr;
    }
    .om-hm-week-col {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .om-hm-cell {
      appearance: none;
      border: 0;
      padding: 0;
      margin: 0;
      width: 11px;
      height: 11px;
      border-radius: 2.5px;
      background: var(--om-hm-lvl-0);
      cursor: pointer;
      box-sizing: border-box;
      transition: transform 110ms ease, outline-color 110ms ease, box-shadow 110ms ease;
    }
    .om-hm-cell[data-level="0"] { background: var(--om-hm-lvl-0); }
    .om-hm-cell[data-level="1"] { background: var(--om-hm-lvl-1); }
    .om-hm-cell[data-level="2"] { background: var(--om-hm-lvl-2); }
    .om-hm-cell[data-level="3"] { background: var(--om-hm-lvl-3); }
    .om-hm-cell[data-level="4"] { background: var(--om-hm-lvl-4); }
    .om-hm-wrap[data-theme="dark"] .om-hm-cell:not([data-level="0"]) {
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
    }
    .om-hm-cell.is-future { opacity: 0.36; }
    .om-hm-cell.is-unactivated { opacity: 0.34; }
    .om-hm-cell.is-outside-year { opacity: 0.16; }
    .om-hm-cell.is-today {
      outline: 1.5px solid var(--om-hm-outline);
      outline-offset: 0.5px;
    }
    .om-hm-cell.is-cum-linked {
      outline: 2px solid var(--om-hm-outline);
      outline-offset: 1px;
      transform: scale(1.24);
      z-index: 6;
      box-shadow: 0 0 0 3px var(--om-hm-ctrl-active-border);
    }
    .om-hm-cell:is(:hover, :focus-visible) {
      transform: scale(1.25);
      z-index: 5;
      outline: 1.5px solid var(--om-hm-outline);
    }
    .om-hm-cell[data-selected="true"] {
      outline: 2px solid var(--om-hm-outline);
      box-shadow: 0 0 0 2px var(--om-hm-ctrl-focus-ring);
      transform: scale(1.2);
      z-index: 6;
    }
    .om-hm-months {
      position: relative;
      height: 18px;
      margin-top: 5px;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      overflow: hidden;
      direction: ltr;
    }
    .om-hm-month-item {
      position: absolute;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-weekly-wrap {
      width: 100%;
      min-width: 340px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .om-hm-weekly-box {
      position: relative;
      display: flex;
      height: 112px;
      align-items: flex-end;
      gap: 3px;
      border-bottom: 1px solid var(--om-hm-border);
      padding: 8px 38px 3px 0;
      box-sizing: border-box;
    }
    .om-hm-w-col {
      appearance: none;
      border: 0;
      background: transparent;
      padding: 0;
      margin: 0;
      flex: 1;
      height: 100%;
      display: flex;
      align-items: flex-end;
      cursor: pointer;
      position: relative;
      z-index: 1;
    }
    .om-hm-w-fill {
      position: relative;
      width: 100%;
      border-radius: 2.5px 2.5px 0 0;
      background: var(--om-hm-lvl-0);
      transition: height 180ms ease, filter 120ms ease;
    }
    .om-hm-w-fill.is-empty {
      height: 1px !important;
      background: rgba(148, 163, 184, 0.25);
      border-radius: 0;
    }
    .om-hm-w-fill.is-overflow::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      height: 2px;
      background: var(--om-hm-outline);
      box-shadow: 0 -1px 4px rgba(0, 0, 0, 0.35);
    }
    .om-hm-w-col:is(:hover, :focus-visible) .om-hm-w-fill:not(.is-empty) {
      filter: brightness(1.16);
    }
    .om-hm-w-col[data-selected="true"] .om-hm-w-fill {
      outline: 1.5px solid var(--om-hm-outline);
      box-shadow: 0 0 0 1.5px var(--om-hm-ctrl-focus-ring);
    }
    .om-hm-w-ref-line {
      position: absolute;
      left: 0;
      right: 0;
      border-top: 1px dashed rgba(148, 163, 184, 0.25);
      pointer-events: none;
    }
    .om-hm-w-ref-lbl {
      position: absolute;
      right: 0;
      top: -10px;
      font-size: 9px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
      opacity: 0.85;
    }
    .om-hm-weekly-axis {
      position: relative;
      height: 16px;
      padding-right: 38px;
      font-size: 10px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
      overflow: hidden;
    }
    .om-hm-weekly-axis-lbl {
      position: absolute;
      white-space: nowrap;
      transform: translateX(-15%);
    }
    .om-hm-month-shell {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-sizing: border-box;
      overflow-x: hidden;
    }
    .om-hm-month-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 8px;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }
    .om-hm-month-toolbar-left,
    .om-hm-month-toolbar-right {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      min-width: 0;
      max-width: 100%;
    }
    .om-hm-m-seg-group {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-m-elev);
      max-width: 100%;
      flex-wrap: wrap;
    }
    .om-hm-m-seg-btn {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--om-hm-text);
      opacity: 0.78;
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11.5px;
      font-weight: 400;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }
    .om-hm-m-seg-btn:hover {
      opacity: 1;
    }
    .om-hm-m-seg-btn.is-active {
      opacity: 1;
      background: var(--om-hm-ctrl-active-bg);
      color: var(--om-hm-text);
      border-color: var(--om-hm-ctrl-active-border);
      font-weight: 450;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
    }
    .om-hm-m-toggle {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-m-elev);
      color: var(--om-hm-text);
      font-size: 11px;
      font-weight: 400;
      line-height: 1.3;
      cursor: pointer;
      white-space: nowrap;
      transition: border-color 140ms ease, background-color 140ms ease;
    }
    .om-hm-m-toggle:hover {
      border-color: var(--om-hm-ctrl-hover-border);
    }
    .om-hm-m-toggle.is-active {
      border-color: var(--om-hm-ctrl-active-border);
      background: var(--om-hm-ctrl-active-bg);
      color: var(--om-hm-text);
      font-weight: 450;
    }
    .om-hm-m-toggle-dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 999px;
      background: var(--om-hm-m-faint);
      flex-shrink: 0;
      transition: background-color 140ms ease;
    }
    .om-hm-m-toggle.is-active .om-hm-m-toggle-dot {
      background: var(--om-hm-text);
    }
    .om-hm-m-dial-hint {
      font-size: 11px;
      color: var(--om-hm-muted);
      line-height: 1.35;
    }
    .om-hm-m-stage {
      position: relative;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      border-radius: 10px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-m-inset);
      padding: 8px 8px 6px;
      overflow: hidden;
    }
    .om-hm-m-svg {
      width: 100%;
      max-width: 100%;
      height: auto;
      display: block;
      user-select: none;
    }
    .om-hm-m-pinned-pill {
      position: absolute;
      top: 8px;
      left: 8px;
      z-index: 12;
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--om-hm-ctrl-active-border);
      background: var(--om-hm-m-btn-active-bg);
      color: var(--om-hm-text);
      font-size: 11px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .om-hm-m-pinned-pill[hidden] {
      display: none;
    }
    .om-hm-m-pinned-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--om-hm-text);
    }
    .om-hm-m-tooltip {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 20;
      pointer-events: none;
      min-width: 184px;
      max-width: 248px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-m-tip-bg);
      box-shadow: var(--om-hm-m-tip-shadow);
      color: var(--om-hm-text);
      font-size: 11px;
      line-height: 1.4;
      opacity: 0;
      will-change: transform, opacity;
      transform: translate3d(var(--om-tip-x, 6px), calc(var(--om-tip-y, 6px) + 4px), 0);
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 110ms ease;
      box-sizing: border-box;
    }
    .om-hm-m-tooltip.is-visible {
      opacity: 1;
      transform: translate3d(var(--om-tip-x, 6px), var(--om-tip-y, 6px), 0);
    }
    .om-hm-m-tip-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 4px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-m-tip-main {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 5px;
      margin-bottom: 5px;
      border-bottom: 1px solid var(--om-hm-border);
      font-variant-numeric: tabular-nums;
    }
    .om-hm-m-tip-val {
      font-size: 15px;
      font-weight: 500;
      color: var(--om-hm-text);
    }
    .om-hm-m-tip-sub {
      font-size: 10.5px;
      color: var(--om-hm-muted);
    }
    .om-hm-m-tip-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 3px 10px;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-m-tip-kv {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      min-width: 0;
    }
    .om-hm-m-tip-k {
      color: var(--om-hm-muted);
      white-space: nowrap;
    }
    .om-hm-m-tip-v {
      color: var(--om-hm-text);
      font-weight: 450;
      white-space: nowrap;
    }
    .om-hm-m-tip-extra {
      margin-top: 5px;
      padding-top: 5px;
      border-top: 1px solid var(--om-hm-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
    }
    @keyframes omHmBeaconPulse {
      0% { transform: scale(1); opacity: 0.78; }
      70% { transform: scale(2.35); opacity: 0; }
      100% { transform: scale(2.35); opacity: 0; }
    }
    .om-hm-m-today-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: omHmBeaconPulse 2.2s cubic-bezier(0.2, 0.7, 0.3, 1) infinite;
    }
    .om-hm-m-ridge-group {
      transition: opacity 150ms ease;
    }
    .om-hm-m-ridge-group.is-dimmed {
      opacity: 0.26;
    }
    .om-hm-m-dial-layout {
      display: grid;
      grid-template-columns: minmax(220px, 1fr) minmax(220px, 1fr);
      gap: 12px;
      align-items: center;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }
    .om-hm-month-shell.is-narrow .om-hm-m-dial-layout {
      grid-template-columns: 1fr;
    }
    .om-hm-m-dial-left {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
    }
    .om-hm-m-dial-wrap {
      position: relative;
      width: 248px;
      max-width: 100%;
      aspect-ratio: 1 / 1;
    }
    .om-hm-month-shell.is-narrow .om-hm-m-dial-wrap {
      width: 228px;
    }
    .om-hm-m-dial-hud {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      pointer-events: none;
      padding: 24px 18px;
      box-sizing: border-box;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-m-dial-hud-lbl {
      font-size: 9.5px;
      color: var(--om-hm-muted);
      line-height: 1.3;
    }
    .om-hm-m-dial-hud-val {
      font-size: 18px;
      font-weight: 500;
      color: var(--om-hm-text);
      line-height: 1.15;
      margin-top: 2px;
    }
    .om-hm-m-dial-hud-sub {
      font-size: 9.2px;
      color: var(--om-hm-muted);
      margin-top: 3px;
      line-height: 1.3;
    }
    .om-hm-m-dial-panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .om-hm-m-dist-card,
    .om-hm-m-peaks-card {
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-m-card);
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
      box-sizing: border-box;
    }
    .om-hm-m-card-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      font-weight: 450;
      color: var(--om-hm-text);
    }
    .om-hm-m-card-sub {
      font-size: 10px;
      font-weight: 400;
      color: var(--om-hm-muted);
      white-space: nowrap;
    }
    .om-hm-m-dist-bar {
      display: flex;
      width: 100%;
      height: 7px;
      border-radius: 999px;
      overflow: hidden;
      gap: 2px;
      background: var(--om-hm-m-elev);
    }
    .om-hm-m-dist-seg {
      height: 100%;
      transition: width 220ms ease;
    }
    .om-hm-m-dist-rows {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 10px;
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-m-dist-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--om-hm-text);
      min-width: 0;
    }
    .om-hm-m-dist-dot {
      width: 7px;
      height: 7px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    .om-hm-m-peaks-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .om-hm-m-peak-row {
      appearance: none;
      width: 100%;
      text-align: left;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: var(--om-hm-m-inset);
      color: var(--om-hm-text);
      cursor: pointer;
      box-sizing: border-box;
      font-variant-numeric: tabular-nums;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .om-hm-m-peak-row:hover,
    .om-hm-m-peak-row.is-active {
      background: var(--om-hm-m-hover);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-hm-m-peak-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .om-hm-m-peak-rank {
      width: 17px;
      height: 17px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      font-weight: 500;
      flex-shrink: 0;
      background: var(--om-hm-m-elev);
      color: var(--om-hm-text);
    }
    .om-hm-m-peak-info {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .om-hm-m-peak-date {
      font-size: 11.5px;
      font-weight: 450;
      color: var(--om-hm-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-hm-m-peak-bar-track {
      width: 72px;
      height: 3.5px;
      border-radius: 999px;
      background: var(--om-hm-m-elev);
      overflow: hidden;
    }
    .om-hm-m-peak-bar-fill {
      height: 100%;
      border-radius: 999px;
    }
    .om-hm-m-peak-right {
      text-align: right;
      flex-shrink: 0;
    }
    .om-hm-m-peak-val {
      font-size: 12px;
      font-weight: 500;
      color: var(--om-hm-text);
    }
    .om-hm-m-peak-share {
      font-size: 10px;
      color: var(--om-hm-muted);
    }
    .om-hm-m-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-height: 156px;
      padding: 18px 12px;
      text-align: center;
      border-radius: 8px;
      border: 1px dashed var(--om-hm-border);
      background: var(--om-hm-surface);
    }
    .om-hm-m-empty-title {
      font-size: 12.5px;
      font-weight: 450;
      color: var(--om-hm-text);
    }
    .om-hm-m-empty-sub {
      font-size: 11px;
      color: var(--om-hm-muted);
    }
    .om-hm-m-legend-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 12px;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      padding-top: 2px;
    }
    .om-hm-m-legend-items {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 12px;
    }
    .om-hm-m-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .om-hm-m-envelope-badge {
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 5px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-hm-month-shell.is-narrow .om-hm-m-seg-btn {
      padding: 3px 7px;
      font-size: 11px;
    }
    .om-hm-month-shell.is-narrow .om-hm-m-toggle {
      padding: 3px 7px;
      font-size: 10.5px;
    }
    .om-hm-yearly-box {
      width: 100%;
      min-height: 108px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
    }
    .om-hm-yearly-svg {
      width: 100%;
      height: 108px;
      display: block;
      overflow: visible;
    }
    .om-hm-yearly-bubble-group {
      cursor: pointer;
    }
    .om-hm-yearly-bubble-group:hover circle.bubble-main {
      filter: brightness(1.14);
    }
    .om-hm-cum-root {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      box-sizing: border-box;
    }
    .om-hm-cum-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px 12px;
    }
    .om-hm-cum-head-left {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px 10px;
    }
    .om-hm-cum-total-big {
      font-size: 20px;
      font-weight: 500;
      color: var(--om-hm-text);
      letter-spacing: -0.3px;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-head-cost {
      font-size: 12.5px;
      font-weight: 450;
      color: var(--om-hm-accent);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .om-hm-cum-ruler-card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
    }
    .om-hm-cum-ruler-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      gap: 6px;
    }
    .om-hm-cum-ruler-badge {
      font-weight: 450;
      color: var(--om-hm-text);
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-ruler-badge.is-below-min { color: #eab308; }
    .om-hm-cum-ruler-badge.is-above-max { color: var(--om-hm-text); }
    .om-hm-cum-ruler-badge.is-zero { color: var(--om-hm-muted); }
    .om-hm-cum-ruler-track-wrap {
      position: relative;
      height: 28px;
      margin: 2px 8px 0;
    }
    .om-hm-cum-ruler-track {
      position: absolute;
      left: 0;
      right: 0;
      top: 10px;
      height: 4px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.25);
    }
    .om-hm-cum-ruler-tick {
      position: absolute;
      top: 7px;
      width: 1px;
      height: 10px;
      background: rgba(148, 163, 184, 0.55);
      transform: translateX(-0.5px);
    }
    .om-hm-cum-ruler-tick-lbl {
      position: absolute;
      top: 13px;
      left: 50%;
      transform: translateX(-50%);
      font-size: 9.5px;
      color: var(--om-hm-muted);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-ruler-tick[data-edge="start"] .om-hm-cum-ruler-tick-lbl { left: 0; transform: none; }
    .om-hm-cum-ruler-tick[data-edge="end"] .om-hm-cum-ruler-tick-lbl { left: auto; right: 0; transform: none; }
    .om-hm-cum-ruler-marker {
      position: absolute;
      top: 0;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      pointer-events: none;
    }
    .om-hm-cum-ruler-tri {
      width: 0;
      height: 0;
      border-left: 5px solid transparent;
      border-right: 5px solid transparent;
      border-top: 7px solid var(--om-hm-accent);
      filter: drop-shadow(0 0 4px color-mix(in srgb, var(--om-hm-accent) 65%, transparent));
    }
    .om-hm-cum-ruler-marker.is-below-min .om-hm-cum-ruler-tri { border-top-color: #eab308; filter: none; }
    .om-hm-cum-ruler-marker.is-above-max .om-hm-cum-ruler-tri { border-top-color: var(--om-hm-text); filter: none; }
    .om-hm-cum-ruler-marker.is-zero { opacity: 0.45; }
    .om-hm-cum-strip-section {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .om-hm-cum-peak-chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
      min-height: 18px;
    }
    .om-hm-cum-peak-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
      color: var(--om-hm-text);
      cursor: pointer;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-peak-chip:hover,
    .om-hm-cum-peak-chip.is-active {
      background: var(--om-hm-ctrl-active-bg);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-hm-cum-group-hint {
      margin-left: auto;
      font-size: 10px;
      color: var(--om-hm-muted);
    }
    .om-hm-cum-strip {
      display: flex;
      width: 100%;
      height: 28px;
      border-radius: 6px;
      overflow: hidden;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
      box-sizing: border-box;
    }
    .om-hm-cum-seg {
      position: relative;
      height: 100%;
      min-width: 1px;
      border: 0;
      padding: 0;
      margin: 0;
      cursor: pointer;
      box-sizing: border-box;
      border-right: 1px solid rgba(15, 23, 42, 0.28);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      transition: filter 120ms ease, opacity 120ms ease;
      outline: none;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-cum-seg,
    [data-ag-page-theme="light"] .om-hm-cum-seg {
      border-right: 1px solid rgba(255, 255, 255, 0.55);
    }
    .om-hm-cum-seg:last-child { border-right: 0; }
    .om-hm-cum-seg-lbl {
      font-size: 9.5px;
      font-weight: 450;
      color: rgba(255, 255, 255, 0.94);
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
      white-space: nowrap;
      padding: 0 3px;
      pointer-events: none;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-hm-cum-seg.is-peak { box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.45); }
    .om-hm-cum-seg:hover,
    .om-hm-cum-seg:focus-visible { filter: brightness(1.14); z-index: 2; box-shadow: inset 0 0 0 1.5px #ffffff; }
    .om-hm-cum-seg.is-active { filter: brightness(1.2); z-index: 3; box-shadow: inset 0 0 0 1.5px var(--om-hm-outline); }
    .om-hm-cum-seg.is-dimmed { opacity: 0.42; }
    .om-hm-cum-connectors-svg {
      width: 100%;
      height: 18px;
      display: block;
      overflow: visible;
    }
    .om-hm-cum-conn-line {
      stroke: rgba(148, 163, 184, 0.34);
      stroke-width: 1;
      fill: none;
      transition: stroke 120ms ease, stroke-width 120ms ease;
    }
    .om-hm-cum-conn-line.is-active {
      stroke: var(--om-hm-outline);
      stroke-width: 1.8;
    }
    .om-hm-cum-axis-row {
      position: relative;
      width: 100%;
      height: 26px;
    }
    .om-hm-cum-axis-slot {
      position: absolute;
      top: 0;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      cursor: pointer;
      padding: 0 2px;
      border: 0;
      background: transparent;
      color: var(--om-hm-muted);
      outline: none;
    }
    .om-hm-cum-axis-dot {
      width: 4px;
      height: 4px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.65);
      margin-top: 2px;
      transition: transform 120ms ease, background-color 120ms ease;
    }
    .om-hm-cum-axis-dot.is-peak { width: 5px; height: 5px; background: var(--om-hm-text); }
    .om-hm-cum-axis-slot:is(:hover, :focus-visible, .is-active) .om-hm-cum-axis-dot {
      transform: scale(1.6);
      background: var(--om-hm-outline);
    }
    .om-hm-cum-axis-zero {
      font-size: 9px;
      line-height: 10px;
      font-weight: 500;
      color: var(--om-hm-muted);
      margin-top: -1px;
    }
    .om-hm-cum-axis-slot:is(:hover, :focus-visible, .is-active) .om-hm-cum-axis-zero { color: var(--om-hm-text); }
    .om-hm-cum-axis-lbl {
      font-size: 9px;
      color: var(--om-hm-muted);
      white-space: nowrap;
      margin-top: 3px;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-conclusion {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 12px;
      font-size: 11px;
      color: var(--om-hm-text);
      padding: 6px 9px;
      border-radius: 7px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-ctrl-active-border);
    }
    .om-hm-cum-conclusion.is-insufficient {
      color: var(--om-hm-muted);
      background: var(--om-hm-surface);
      border-color: var(--om-hm-border);
    }
    .om-hm-cum-inspector {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-ctrl-active-border);
      font-size: 11.5px;
    }
    .om-hm-cum-insp-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .om-hm-cum-insp-metrics {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 12px;
      font-variant-numeric: tabular-nums;
      color: var(--om-hm-muted);
    }
    .om-hm-cum-insp-metrics strong { color: var(--om-hm-text); }
    .om-hm-cum-insp-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .om-hm-cum-week-days {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
      gap: 5px;
      padding-top: 6px;
      border-top: 1px dashed var(--om-hm-border);
    }
    .om-hm-cum-day-btn {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      padding: 4px 7px;
      border-radius: 5px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-bg);
      color: var(--om-hm-muted);
      font-size: 10.5px;
      cursor: pointer;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-cum-day-btn:hover,
    .om-hm-cum-day-btn.is-active {
      border-color: var(--om-hm-ctrl-active-border);
      color: var(--om-hm-text);
      background: var(--om-hm-ctrl-active-bg);
    }
    .om-hm-cum-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 18px 12px;
      border-radius: 8px;
      background: var(--om-hm-surface);
      border: 1px dashed var(--om-hm-border);
      text-align: center;
    }
    .om-hm-cum-empty-title { font-size: 12.5px; font-weight: 450; color: var(--om-hm-text); }
    .om-hm-cum-empty-sub { font-size: 11px; color: var(--om-hm-muted); }
    .om-hm-cum-root.is-narrow .om-hm-cum-connectors-svg,
    .om-hm-cum-root.is-narrow .om-hm-cum-axis-row,
    .om-hm-cum-root.is-narrow .om-hm-cum-seg-lbl,
    .om-hm-cum-root.is-narrow .om-hm-cum-ruler-tick[data-mid="true"] .om-hm-cum-ruler-tick-lbl {
      display: none;
    }
    .om-hm-summary-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 14px;
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
    }
    .om-hm-sum-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .om-hm-sum-lbl { color: var(--om-hm-muted); }
    .om-hm-sum-val { font-weight: 450; color: var(--om-hm-text); }
    .om-hm-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 11.5px;
      color: var(--om-hm-muted);
    }
    .om-hm-legend {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .om-hm-legend-swatch {
      appearance: none;
      width: 11px;
      height: 11px;
      padding: 0;
      margin: 0;
      border-radius: 2.5px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-lvl-0);
      display: inline-block;
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 120ms ease, border-color 120ms ease, box-shadow 120ms ease;
    }
    .om-hm-legend-swatch:hover,
    .om-hm-legend-swatch:focus-visible {
      transform: scale(1.32);
      z-index: 2;
      border-color: var(--om-hm-text);
      box-shadow: 0 0 0 1px var(--om-hm-text);
      outline: none;
    }
    .om-hm-legend-swatch[data-custom="true"] {
      border-color: var(--om-hm-text);
    }
    .om-hm-btn {
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--om-hm-border) !important;
      background: var(--om-hm-surface) !important;
      background-color: var(--om-hm-surface) !important;
      color: var(--om-hm-text) !important;
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11px;
      cursor: pointer;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), border-color 120ms ease, background-color 120ms ease, opacity 120ms ease;
    }
    .om-hm-btn:hover { border-color: var(--om-hm-ctrl-hover-border) !important; }
    .om-hm-btn:active:not(:disabled) { transform: scale(0.97); }
    .om-hm-btn[aria-expanded="true"] {
      border-color: var(--om-hm-ctrl-active-border) !important;
      background: var(--om-hm-ctrl-active-bg) !important;
      background-color: var(--om-hm-ctrl-active-bg) !important;
    }
    @keyframes omHmDrawerIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0) scale(0.99); }
      to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }
    .om-hm-palette-editor {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      transform-origin: top center;
      will-change: transform, opacity;
      animation: omHmDrawerIn 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .om-hm-month-color-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .om-hm-month-color-btn[data-mode="custom"] {
      border-color: var(--om-hm-month-btn-accent, var(--om-hm-accent));
      color: var(--om-hm-text);
    }
    .om-hm-month-color-dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      flex-shrink: 0;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.28);
    }
    .om-hm-month-color-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 9px;
      border-radius: 7px;
      background: var(--om-hm-bg);
      border: 1px solid var(--om-hm-border);
    }
    .om-hm-month-color-meta {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .om-hm-month-color-tag {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--om-hm-border);
      color: var(--om-hm-muted);
      background: var(--om-hm-surface);
      white-space: nowrap;
    }
    .om-hm-month-color-tag[data-mode="custom"] {
      color: var(--om-hm-text);
      border-color: var(--om-hm-month-btn-accent, var(--om-hm-accent));
    }
    .om-hm-preset-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .om-hm-preset-lbl {
      font-size: 11px;
      color: var(--om-hm-muted);
      font-weight: 400;
    }
    .om-hm-preset-group {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .om-hm-preset-btn {
      appearance: none !important;
      -webkit-appearance: none !important;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--om-hm-border) !important;
      background: var(--om-hm-surface) !important;
      background-color: var(--om-hm-surface) !important;
      color: rgba(228, 228, 235, 0.86) !important;
      font-size: 11px;
      cursor: pointer;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-preset-btn,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-preset-btn {
      background: #ffffff !important;
      background-color: #ffffff !important;
      color: rgba(24, 24, 27, 0.80) !important;
    }
    .om-hm-preset-btn:hover {
      color: var(--om-hm-text) !important;
      border-color: color-mix(in srgb, var(--om-hm-text) 35%, var(--om-hm-border)) !important;
    }
    .om-hm-preset-btn[data-active="true"] {
      color: var(--om-hm-text) !important;
      border-color: var(--om-hm-ctrl-active-border) !important;
      font-weight: 450;
      background: var(--om-hm-ctrl-active-bg) !important;
      background-color: var(--om-hm-ctrl-active-bg) !important;
    }
    .om-hm-preset-dots {
      display: inline-flex;
      gap: 2px;
    }
    .om-hm-preset-dots i {
      width: 7px;
      height: 7px;
      border-radius: 1.5px;
      display: inline-block;
    }
    .om-hm-lvl-custom-bar {
      padding: 8px 9px;
      border-radius: 7px;
      background: var(--om-hm-bg);
      border: 1px solid var(--om-hm-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .om-hm-lvl-custom-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .om-hm-lvl-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
      gap: 6px;
    }
    .om-hm-lvl-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      padding: 5px 7px;
      border-radius: 6px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
    }
    .om-hm-lvl-meta {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      overflow: hidden;
    }
    .om-hm-lvl-lbl {
      font-size: 10.5px;
      color: var(--om-hm-muted);
      font-weight: 400;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .om-hm-lvl-range {
      font-size: 10.5px;
      color: var(--om-hm-text);
      font-variant-numeric: tabular-nums;
      overflow-wrap: break-word;
      white-space: normal;
    }
    .om-hm-threshold-bar .om-hm-preset-lbl,
    .om-hm-threshold-bar .om-hm-preset-btn,
    .om-hm-threshold-error {
      color: var(--om-hm-text);
    }
    .om-hm-threshold-error {
      font-size: 11px;
    }
    .om-hm-threshold-error:empty {
      display: none;
    }
    .om-hm-threshold-bar {
      padding: 7px 9px;
      border-radius: 7px;
      background: var(--om-hm-bg);
      border: 1px solid var(--om-hm-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .om-hm-threshold-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .om-hm-threshold-inputs {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .om-hm-threshold-inp-wrap {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px 5px;
      border-radius: 5px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      font-size: 10.5px;
      color: var(--om-hm-text);
    }
    .om-hm-threshold-inp-wrap:focus-within {
      border-color: currentColor;
    }
    .om-hm-threshold-inp[aria-invalid="true"] {
      text-decoration: underline wavy;
    }
    .om-hm-threshold-inp {
      width: 11ch;
      border: none;
      outline: none;
      background: transparent;
      color: var(--om-hm-text);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      padding: 1px 0;
      text-align: right;
    }
    .om-hm-color-ctrls {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .om-hm-swatch-btn {
      appearance: none;
      width: 22px;
      height: 18px;
      padding: 0;
      border-radius: 4px;
      border: 1px solid var(--om-hm-border);
      background: var(--swatch-color, #3b82f6);
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 110ms ease, border-color 110ms ease, box-shadow 110ms ease;
    }
    .om-hm-swatch-btn:hover,
    .om-hm-swatch-btn:focus-visible {
      transform: scale(1.08);
      border-color: var(--om-hm-text);
      box-shadow: 0 0 0 1px var(--om-hm-text);
      outline: none;
    }
    .om-hm-reset-btn {
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid var(--om-hm-border) !important;
      background: var(--om-hm-surface) !important;
      background-color: var(--om-hm-surface) !important;
      color: rgba(228, 228, 235, 0.84) !important;
      border-radius: 5px;
      padding: 2px 6px;
      font-size: 10px;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      transition: border-color 120ms ease, color 120ms ease;
    }
    .om-hm-wrap[data-theme="light"] .om-hm-reset-btn,
    [data-ag-page-theme="light"] .om-hm-wrap .om-hm-reset-btn {
      background: #ffffff !important;
      background-color: #ffffff !important;
      color: rgba(24, 24, 27, 0.78) !important;
    }
    .om-hm-reset-btn:hover {
      color: var(--om-hm-text) !important;
      border-color: var(--om-hm-ctrl-hover-border) !important;
    }
    .om-hm-reset-btn[data-mode="custom"] {
      color: var(--om-hm-text) !important;
      border-color: var(--om-hm-ctrl-active-border) !important;
    }
    .om-hm-endpoint-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 6px;
    }
    .om-hm-endpoint-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 6px;
      background: var(--om-hm-bg);
      border: 1px solid var(--om-hm-border);
    }
    .om-hm-color-input-hidden {
      position: absolute;
      width: 0;
      height: 0;
      opacity: 0;
      pointer-events: none;
    }
    .om-hm-day-detail {
      border-radius: 10px;
      border: 1px solid var(--om-hm-ctrl-active-border);
      background: var(--om-hm-surface);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .om-hm-detail-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .om-hm-detail-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
      gap: 8px;
    }
    .om-hm-detail-stat {
      padding: 7px 9px;
      border-radius: 7px;
      background: var(--om-hm-surface);
      border: 1px solid var(--om-hm-border);
    }
    .om-hm-detail-k { font-size: 10.5px; color: var(--om-hm-muted); }
    .om-hm-detail-v {
      font-size: 14px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--om-hm-text);
      margin-top: 2px;
    }
    .om-hm-models-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .om-hm-model-chip {
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }

    .om-hm-stage.is-v10-active {
      overflow: visible;
      padding: 2px 0 2px;
    }
    .om-v-subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 10px;
      padding: 0;
      background: transparent;
      border: none;
    }
    .om-v-subbar-left {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      min-width: 0;
      max-width: 100%;
    }
    .om-v-subbar-pills {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--om-hm-border);
      background: var(--om-hm-surface);
      max-width: 100%;
      flex-wrap: wrap;
    }
    .om-v-subbar-lbl {
      font-size: 11px;
      color: var(--om-hm-muted);
      margin-right: 0;
      white-space: nowrap;
    }
    .om-v-subbar-btn {
      position: relative;
      z-index: 2;
      appearance: none !important;
      -webkit-appearance: none !important;
      border: 1px solid transparent !important;
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11.5px;
      font-weight: 400;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease, color 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }
    .om-hm-wrap[data-theme="light"] .om-v-subbar-btn,
    [data-ag-page-theme="light"] .om-hm-wrap .om-v-subbar-btn {
      color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
    }
    .om-v-subbar-btn:hover {
      color: var(--om-hm-text, #ffffff) !important;
    }
    .om-hm-wrap[data-theme="light"] .om-v-subbar-btn:hover,
    [data-ag-page-theme="light"] .om-hm-wrap .om-v-subbar-btn:hover {
      color: #111827 !important;
    }
    .om-v-subbar-btn:active:not(:disabled) {
      transform: scale(0.97);
    }
    .om-v-subbar-btn.is-active {
      background: rgba(255, 255, 255, 0.14) !important;
      background-color: rgba(255, 255, 255, 0.14) !important;
      border-color: rgba(255, 255, 255, 0.14) !important;
      color: var(--ag-seg-active-fg, #ffffff) !important;
      font-weight: 450;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14) !important;
    }
    .om-hm-wrap[data-theme="light"] .om-v-subbar-btn.is-active,
    [data-ag-page-theme="light"] .om-hm-wrap .om-v-subbar-btn.is-active {
      background: #ffffff !important;
      background-color: #ffffff !important;
      border-color: rgba(15, 23, 42, 0.12) !important;
      color: var(--ag-seg-active-fg-light, #111827) !important;
    }
    .om-v-subbar-pills[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-v-subbar-btn.is-active,
    .om-hm-wrap[data-theme="light"] .om-v-subbar-pills[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-v-subbar-btn.is-active,
    [data-ag-page-theme="light"] .om-hm-wrap .om-v-subbar-pills[data-ag-magnetic-active="true"][data-glider-ready="true"] > .om-v-subbar-btn.is-active {
      background: transparent !important;
      background-color: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
    .om-v-subbar-desc {
      font-size: 11px;
      color: var(--om-hm-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 320px;
    }
    .om-v-hatch {
      background-image: repeating-linear-gradient(135deg, rgba(148,163,184,0.22) 0px, rgba(148,163,184,0.22) 4px, rgba(255,255,255,0.03) 4px, rgba(255,255,255,0.03) 8px);
      border: 1px dashed var(--om-hm-ctrl-active-border);
    }
    .om-v-panel {
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      box-sizing: border-box;
    }
    .om-v-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .om-v-topbar-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11.5px;
      color: var(--om-hm-muted);
    }
    .om-v-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 5px;
      font-size: 10.5px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
      background: color-mix(in srgb, var(--om-v-accent) 18%, transparent);
      color: var(--om-v-accent);
      border: 1px solid color-mix(in srgb, var(--om-v-accent) 34%, transparent);
    }
    .om-v-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      background: var(--om-hm-m-elev);
      border: 1px solid var(--om-hm-border);
      flex-wrap: wrap;
    }
    .om-v-seg-btn {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--om-hm-text);
      opacity: 0.78;
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11px;
      font-weight: 400;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease, opacity 120ms ease;
    }
    .om-v-seg-btn:hover { opacity: 1; color: var(--om-hm-text); }
    .om-v-seg-btn.is-active {
      opacity: 1;
      background: var(--om-hm-ctrl-active-bg);
      border-color: var(--om-hm-ctrl-active-border);
      color: var(--om-hm-text);
      font-weight: 450;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
    }
    .om-v-banner {
      margin-top: 10px;
      padding: 8px 12px;
      border-radius: 9px;
      background: var(--om-v-card-sel);
      border: 1px solid var(--om-hm-ctrl-active-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
    }
    .om-v-banner-main {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 12px;
    }
    .om-v-banner-title {
      font-weight: 500;
      color: var(--om-hm-text);
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .om-v-banner-s1 { color: var(--om-hm-text); font-weight: 400; }
    .om-v-banner-sub { color: var(--om-hm-muted); }
    .om-v-banner-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .om-v-mini-btn {
      appearance: none;
      border: 1px solid var(--om-v-hairline);
      background: rgba(255, 255, 255, 0.06);
      color: var(--om-hm-text);
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
      white-space: nowrap;
    }
    .om-hm-wrap[data-theme="light"] .om-v-mini-btn {
      background: rgba(15, 23, 42, 0.06);
    }
    .om-v-mini-btn:hover {
      border-color: var(--om-hm-ctrl-hover-border);
    }

    .om-v-d1-body {
      display: flex;
      gap: 10px;
      align-items: stretch;
    }
    .om-v-d1-weekdays {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding-top: 20px;
      padding-bottom: 2px;
      font-size: 10px;
      color: var(--om-hm-muted);
      flex-shrink: 0;
      user-select: none;
    }
    .om-v-d1-weekdays span {
      height: 15px;
      display: flex;
      align-items: center;
    }
    .om-v-d1-grid-area {
      flex: 1;
      min-width: 0;
    }
    .om-v-d1-months {
      display: grid;
      gap: 4px;
      height: 16px;
      margin-bottom: 4px;
      font-size: 10px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
    }
    .om-v-d1-month-cell {
      overflow: visible;
      white-space: nowrap;
      line-height: 16px;
    }
    .om-v-d1-cols {
      display: grid;
      gap: 5px;
    }
    .om-v-d1-cols.is-full {
      gap: 2.5px;
    }
    .om-v-d1-col {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .om-v-d1-cols.is-full .om-v-d1-col {
      gap: 2.5px;
    }
    .om-v-d1-cell {
      appearance: none;
      width: 100%;
      aspect-ratio: 1 / 1;
      max-height: 21px;
      border-radius: 4px;
      border: none;
      padding: 0;
      margin: 0;
      position: relative;
      cursor: pointer;
      box-sizing: border-box;
      transition: transform 110ms ease, box-shadow 110ms ease;
    }
    .om-v-d1-cols.is-full .om-v-d1-cell {
      border-radius: 2.5px;
      max-height: 14px;
    }
    .om-v-d1-cell:hover {
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45);
      z-index: 4;
    }
    .om-v-d1-cell.is-selected,
    .om-v-d1-cell[data-selected="true"] {
      box-shadow: 0 0 0 2px var(--om-hm-outline);
      transform: scale(1.12);
      z-index: 6;
    }
    .om-v-d1-cell.is-future {
      background: transparent !important;
      border: 1px dashed var(--om-v-future-border) !important;
    }
    .om-v-d1-cell.is-unused {
      background: var(--om-hm-lvl-0);
      border: 1px solid var(--unused-border);
    }
    .om-v-peak-inset {
      position: absolute;
      inset: 2px;
      border-radius: 2px;
      border: 1px solid rgba(255, 255, 255, 0.85);
      pointer-events: none;
    }
    .om-v-zero-dot {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 9px;
      color: var(--om-hm-muted);
      pointer-events: none;
    }
    .om-v-micro-wrap {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--om-v-hairline);
    }
    .om-v-micro-hdr {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      margin-bottom: 6px;
      font-variant-numeric: tabular-nums;
      gap: 8px;
      flex-wrap: wrap;
    }
    .om-v-micro-bars {
      height: 38px;
      display: flex;
      align-items: flex-end;
      gap: 2.5px;
    }
    .om-v-micro-btn {
      appearance: none;
      border: none;
      background: transparent;
      padding: 0;
      margin: 0;
      flex: 1;
      min-width: 2px;
      height: 100%;
      display: flex;
      align-items: flex-end;
      cursor: pointer;
    }
    .om-v-micro-bar {
      width: 100%;
      border-radius: 2px 2px 0 0;
      transition: opacity 110ms ease, filter 110ms ease;
    }
    .om-v-micro-bar.is-zero {
      height: 5px !important;
      border-radius: 2px;
      background: var(--om-hm-lvl-0);
      border: 1px solid var(--unused-border);
    }

    .om-v-d2-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @container om-hm-wrap (max-width: 820px) {
      .om-v-d2-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @container om-hm-wrap (max-width: 480px) {
      .om-v-d2-grid { grid-template-columns: 1fr; }
    }
    .om-v-d2-card {
      padding: 11px;
      border-radius: 12px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .om-v-d2-card-hdr {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
      padding-bottom: 7px;
      margin-bottom: 8px;
      border-bottom: 1px solid var(--om-v-hairline);
    }
    .om-v-d2-wkhdr {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 3px;
      text-align: center;
      font-size: 9.5px;
      color: var(--om-hm-muted);
      margin-bottom: 4px;
    }
    .om-v-d2-days {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 3.5px;
    }
    .om-v-d2-day {
      appearance: none;
      aspect-ratio: 1 / 1;
      border-radius: 5px;
      border: none;
      padding: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      position: relative;
      cursor: pointer;
      color: var(--om-hm-muted);
      box-sizing: border-box;
    }
    .om-v-d2-day.is-active-day { color: #ffffff; font-weight: 400; }
    .om-v-d2-day.is-selected {
      box-shadow: 0 0 0 2px var(--om-hm-outline);
      transform: scale(1.06);
      z-index: 4;
      font-weight: 500;
    }
    .om-v-d2-day.is-future {
      background: transparent !important;
      border: 1px dashed var(--om-v-future-border) !important;
      color: var(--om-hm-muted);
      opacity: 0.65;
    }
    .om-v-d2-day.is-unused {
      background: var(--om-hm-lvl-0);
      border: 1px solid var(--unused-border);
    }
    .om-v-d2-peak-dot {
      width: 3.5px;
      height: 3.5px;
      border-radius: 99px;
      background: #ffffff;
      position: absolute;
      bottom: 2px;
    }
    .om-v-d2-foot {
      margin-top: 9px;
      padding-top: 6px;
      border-top: 1px solid var(--om-v-hairline);
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: var(--om-hm-muted);
      font-variant-numeric: tabular-nums;
    }

    .om-v-w1-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .om-v-w1-row {
      display: grid;
      grid-template-columns: minmax(128px, 2.5fr) auto minmax(110px, 3.6fr) minmax(98px, 1.8fr);
      align-items: center;
      gap: 10px 12px;
      padding: 9px 12px;
      border-radius: 10px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .om-v-w1-row:hover {
      background: var(--om-v-card-elev);
    }
    .om-v-w1-row.is-selected {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }
    @container om-hm-wrap (max-width: 640px) {
      .om-v-w1-row {
        grid-template-columns: 1fr auto;
      }
    }
    .om-v-w1-days {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .om-v-w1-cell {
      width: 15px;
      height: 15px;
      border-radius: 3px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 8px;
      color: #ffffff;
      box-sizing: border-box;
    }
    .om-v-w1-cell.is-future {
      background: transparent !important;
      border: 1px dashed var(--om-v-future-border) !important;
    }
    .om-v-w1-cell.is-unused {
      background: var(--om-hm-lvl-0);
      border: 1px solid var(--unused-border);
    }
    .om-v-w1-track-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .om-v-track {
      flex: 1;
      height: 9px;
      border-radius: 999px;
      background: var(--unused-cell);
      border: 1px solid var(--unused-border);
      overflow: hidden;
      display: flex;
      align-items: center;
    }
    .om-v-track-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--om-v-bar-grad);
    }
    .om-v-track-fill.is-peak {
      background: var(--om-v-peak-grad);
    }
    .om-v-w1-wow {
      width: 44px;
      text-align: right;
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      color: var(--om-hm-muted);
      flex-shrink: 0;
    }
    .om-v-w1-wow.is-up { color: var(--om-v-accent); font-weight: 450; }

    .om-v-spectrum {
      height: 28px;
      border-radius: 8px;
      overflow: hidden;
      display: flex;
      padding: 2px;
      gap: 1.5px;
      background: var(--om-v-subbar-bg);
      border: 1px solid var(--om-v-hairline);
      box-sizing: border-box;
    }
    .om-v-spec-seg {
      appearance: none;
      border: none;
      height: 100%;
      padding: 0 5px;
      border-radius: 3px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 9.5px;
      font-weight: 450;
      color: #ffffff;
      cursor: pointer;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      min-width: 3px;
      box-sizing: border-box;
    }
    .om-v-spec-seg-lbl {
      display: block;
      max-width: 100%;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .om-v-spec-seg.is-selected {
      box-shadow: inset 0 0 0 1.5px #ffffff;
      z-index: 3;
    }
    .om-v-w2-runway {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--om-v-hairline);
      display: flex;
      gap: 8px;
      align-items: flex-start;
    }
    .om-v-w2-labels {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 2px;
      font-size: 10px;
      color: var(--om-hm-muted);
      flex-shrink: 0;
      user-select: none;
    }
    .om-v-w2-labels span {
      height: 16px;
      display: flex;
      align-items: center;
    }
    .om-v-w2-labels .is-vol {
      height: 24px;
      margin-top: 4px;
      color: var(--om-hm-text);
      font-weight: 400;
    }
    .om-v-w2-cols {
      flex: 1;
      min-width: 0;
      display: grid;
      grid-template-columns: repeat(16, minmax(0, 1fr));
      gap: 4px;
    }
    .om-v-w2-col {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      padding: 2px;
      border-radius: 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      cursor: pointer;
      min-width: 0;
    }
    .om-v-w2-col:hover {
      background: rgba(255, 255, 255, 0.035);
    }
    .om-v-w2-col.is-selected {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-v-w2-cell {
      width: 100%;
      height: 16px;
      border-radius: 3px;
      box-sizing: border-box;
    }
    .om-v-w2-cell.is-future {
      background: transparent !important;
      border: 1px dashed var(--om-v-future-border) !important;
    }
    .om-v-w2-cell.is-unused {
      background: var(--om-hm-lvl-0);
      border: 1px solid var(--unused-border);
    }
    .om-v-w2-vol-slot {
      width: 100%;
      height: 24px;
      margin-top: 4px;
      border-radius: 3px;
      background: var(--unused-cell);
      border: 1px solid var(--unused-border);
      display: flex;
      align-items: flex-end;
      overflow: hidden;
      box-sizing: border-box;
    }
    .om-v-w2-vol-fill {
      width: 100%;
      border-radius: 2px 2px 0 0;
      background: var(--om-v-bar-grad);
    }
    .om-v-w2-vol-fill.is-peak {
      background: var(--om-v-peak-grad);
    }
    .om-v-w2-wk {
      height: 14px;
      font-size: 9px;
      color: var(--om-hm-muted);
      text-align: center;
      line-height: 14px;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
    }
    .om-v-w2-col.is-selected .om-v-w2-wk {
      color: var(--om-hm-text);
      font-weight: 500;
    }

    .om-v-y1-trio {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    @container om-hm-wrap (max-width: 680px) {
      .om-v-y1-trio { grid-template-columns: 1fr; }
    }
    .om-v-y1-card {
      padding: 12px 13px;
      border-radius: 12px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .om-v-y1-card:hover { border-color: var(--om-hm-ctrl-hover-border); }
    .om-v-y1-card.is-selected {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-v-y1-wk-row {
      display: grid;
      grid-template-columns: 44px 1fr 48px;
      align-items: center;
      gap: 6px;
      font-size: 10px;
      font-variant-numeric: tabular-nums;
    }
    .om-v-y2-grid {
      display: grid;
      grid-template-columns: 5fr 7fr;
      gap: 10px;
    }
    @container om-hm-wrap (max-width: 740px) {
      .om-v-y2-grid { grid-template-columns: 1fr; }
    }
    .om-v-y2-left {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
    }
    .om-v-y2-qcard {
      padding: 11px 12px;
      border-radius: 12px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .om-v-y2-qmonths {
      display: flex;
      gap: 5px;
    }
    .om-v-y2-mbtn {
      appearance: none;
      width: 48px;
      padding: 7px 4px;
      border-radius: 7px;
      font-size: 10.5px;
      color: var(--om-hm-muted);
      background: var(--unused-cell);
      border: 1px solid var(--unused-border);
      cursor: pointer;
      text-align: center;
    }
    .om-v-y2-mbtn.is-selected {
      box-shadow: 0 0 0 1.5px var(--om-hm-outline);
      color: var(--om-hm-text);
      font-weight: 450;
    }
    .om-v-y2-active {
      padding: 13px 14px;
      border-radius: 12px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-hm-ctrl-active-border);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
    }
    .om-v-y2-mrow {
      padding: 10px 11px;
      border-radius: 9px;
      background: var(--om-v-card-elev);
      border: 1px solid var(--om-v-hairline);
      cursor: pointer;
    }
    .om-v-y2-mrow.is-selected {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }

    .om-v-c2-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    @container om-hm-wrap (max-width: 780px) {
      .om-v-c2-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .om-v-c2-card {
      appearance: none;
      text-align: left;
      padding: 10px 11px;
      border-radius: 11px;
      background: var(--om-v-panel-bg);
      border: 1px solid var(--om-v-hairline);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      cursor: pointer;
      color: var(--om-hm-text);
    }
    .om-v-c2-card.is-selected {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-v-c3-cards {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .om-v-c3-cards.is-cols-3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    @container om-hm-wrap (max-width: 680px) {
      .om-v-c3-cards, .om-v-c3-cards.is-cols-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .om-v-c3-card {
      padding: 9px 10px;
      border-radius: 8px;
      background: var(--om-v-card-elev);
      border: 1px solid var(--om-v-hairline);
      min-width: 0;
    }
    .om-v-c3-water-wrap {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid var(--om-v-hairline);
    }
    .om-v-c3-water {
      height: 58px;
      display: flex;
      align-items: flex-end;
      gap: 2.5px;
    }
    .om-v-c3-wcol {
      appearance: none;
      border: none;
      background: transparent;
      padding: 0;
      margin: 0;
      flex: 1;
      min-width: 2px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      gap: 2px;
      cursor: pointer;
    }
    .om-v-c3-wbar-box {
      width: 100%;
      flex: 1;
      display: flex;
      align-items: flex-end;
    }
    .om-v-c3-wbar {
      width: 100%;
      border-radius: 2px 2px 0 0;
    }
    .om-v-c3-wcell {
      width: 100%;
      height: 11px;
      border-radius: 2px;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .om-v-c4-buckets {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    @container om-hm-wrap (max-width: 680px) {
      .om-v-c4-buckets { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .om-v-c4-bcard {
      appearance: none;
      text-align: left;
      padding: 10px 11px;
      border-radius: 10px;
      background: var(--om-v-card-elev);
      border: 1px solid var(--om-v-hairline);
      cursor: pointer;
      color: var(--om-hm-text);
    }
    .om-v-c4-bcard.is-active {
      background: var(--om-v-card-sel);
      border-color: var(--om-hm-ctrl-active-border);
    }
    .om-v-c4-timegrid {
      display: grid;
      gap: 3px;
    }
    .om-v-c4-tcell {
      appearance: none;
      border: none;
      height: 22px;
      border-radius: 3px;
      padding: 0;
      cursor: pointer;
      box-sizing: border-box;
    }
    .om-v-c4-tcell.is-selected {
      box-shadow: 0 0 0 2px var(--om-hm-outline);
      z-index: 4;
    }
    @media (prefers-reduced-motion: reduce) {
      .om-hm-palette-editor,
      .om-hm-m-tooltip,
      .om-hm-m-today-ring,
      .om-hm-nav-btn,
      .om-hm-range-btn,
      .om-hm-btn,
      .om-hm-preset-btn,
      .om-hm-legend-swatch,
      .om-hm-swatch-btn,
      .om-v-subbar-btn {
        animation: none !important;
        transition: none !important;
      }
      .om-hm-nav-btn:active:not(:disabled),
      .om-hm-range-btn:active:not(:disabled),
      .om-hm-btn:active:not(:disabled),
      .om-hm-preset-btn:active:not(:disabled),
      .om-v-subbar-btn:active:not(:disabled) {
        transform: none !important;
      }
    }
  `;
  if (typeof omQuotaActivityStyles === 'function') st.textContent += omQuotaActivityStyles();
  if (!st.parentNode) target.appendChild(st);
}

function omHmFiniteNumOrNull(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && !val.trim()) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function omHmExtractCacheWriteTokens(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const raw = rec.cacheWrite
    ?? rec.cacheCreation
    ?? rec.cacheCreationTokens
    ?? rec.cacheWriteTokens
    ?? rec.cacheCreationInputTokens
    ?? rec.cacheWriteInputTokens
    ?? rec.cache_creation_input_tokens
    ?? rec.cache_creation_tokens
    ?? rec.cache_write_tokens
    ?? (typeof rec.cacheCreationTokensIncluded === 'number' ? rec.cacheCreationTokensIncluded : null);
  const n = omHmFiniteNumOrNull(raw);
  return n !== null && n > 0 ? n : 0;
}

function omHmExtractCacheReadTokens(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const raw = rec.cache
    ?? rec.cacheRead
    ?? rec.cacheReadTokens
    ?? rec.cacheReadInputTokens
    ?? rec.cache_read_input_tokens
    ?? rec.cache_read_tokens
    ?? rec.cachedTokens
    ?? rec.cacheTokens;
  return omHmFiniteNumOrNull(raw);
}

function omHmHasExplicitFreshOrCacheFlag(rec) {
  if (!rec || typeof rec !== 'object') return false;
  if (omHmFiniteNumOrNull(rec.uncachedInput ?? rec.uncachedInputTokens ?? rec.freshInput ?? rec.freshInputTokens) !== null) {
    return true;
  }
  return typeof rec.inputIncludesCache === 'boolean'
    || rec.cacheCreationTokensIncluded !== undefined
    || typeof rec.freshInputIncludesCacheWrite === 'boolean';
}

function omHmResolveIncludedCacheWrite(rec, cacheWrite) {
  if (!rec || typeof rec !== 'object' || !(cacheWrite > 0)) return 0;
  const inc = rec.cacheCreationTokensIncluded;
  if (inc === false) return 0;
  if (inc === true || rec.freshInputIncludesCacheWrite === true) return cacheWrite;
  const incNum = typeof inc === 'number' && Number.isFinite(inc) ? inc : null;
  if (incNum !== null) {
    return incNum > 0 ? Math.min(cacheWrite, incNum) : 0;
  }
  return rec.inputIncludesCache === true ? cacheWrite : 0;
}

function omHmResolvePureFreshInput(rec, cacheWrite, cacheRead) {
  if (!rec || typeof rec !== 'object') return null;
  const explicitUncached = omHmFiniteNumOrNull(rec.uncachedInput ?? rec.uncachedInputTokens);
  if (explicitUncached !== null) {
    return Math.max(0, explicitUncached);
  }
  const cw = Math.max(0, Number(cacheWrite) || 0);
  const cr = Math.max(0, Number(cacheRead) || 0);
  const inc = rec.cacheCreationTokensIncluded;
  const incNum = typeof inc === 'number' && Number.isFinite(inc) ? inc : null;
  const hasCacheIncludedFlag = rec.inputIncludesCache === true
    || inc === true
    || rec.freshInputIncludesCacheWrite === true
    || (incNum !== null && incNum > 0);
  const includedCw = omHmResolveIncludedCacheWrite(rec, cw);
  const explicitFresh = omHmFiniteNumOrNull(rec.freshInput ?? rec.freshInputTokens);
  const rawIn = omHmFiniteNumOrNull(rec.input ?? rec.inputTokens);
  if (explicitFresh !== null) {
    const safeFresh = Math.max(0, explicitFresh);
    if (rec.freshInputIncludesCacheWrite === true) {
      const deductCw = incNum !== null && incNum > 0 ? Math.min(cw, incNum) : cw;
      return Math.max(0, safeFresh - deductCw);
    }
    if (hasCacheIncludedFlag && (rawIn === null || explicitFresh === rawIn)) {
      const deductCr = rec.inputIncludesCache === true ? cr : 0;
      return Math.max(0, safeFresh - deductCr - includedCw);
    }
    return safeFresh;
  }
  if (rawIn === null) return null;
  const baseIn = Math.max(0, rawIn);
  if (rec.inputIncludesCache === true) {
    return Math.max(0, baseIn - cr - includedCw);
  }
  if (includedCw > 0) {
    return Math.max(0, baseIn - includedCw);
  }
  return baseIn;
}

function omHmResolveCacheDenom(dayRec) {
  if (!dayRec || typeof dayRec !== 'object') return 0;
  const cache = Math.max(0, omHmFiniteNumOrNull(dayRec.cache) ?? 0);
  const fresh = omHmFiniteNumOrNull(dayRec.freshInput);
  if (fresh !== null) {
    const cw = Math.max(0, omHmFiniteNumOrNull(dayRec.cacheWrite) ?? 0);
    return Math.max(0, fresh) + cw + cache;
  }
  return Math.max(0, omHmFiniteNumOrNull(dayRec.input) ?? 0) + cache;
}

function omHmNormalizePayload(data, opts = {}) {
  const src = data && typeof data === 'object' ? data : {};
  const cacheSig = omHmComputePayloadFastSig(src, opts);
  if (_omHmNormCache.result && _omHmNormCache.sig === cacheSig) {
    return _omHmNormCache.result;
  }
  const isDirectDailyMap = Object.keys(src).some(k => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const dailyMap = isDirectDailyMap
    ? src
    : (src.dailyMap || src.allDailyMap || src.filteredDailyMap || {});
  const dailyInsights = src.dailyInsights
    || src.crossSessionInsights?.dailyInsights
    || {};
  const dailyModelMap = src.dailyModelMap
    || src.dailyModelMapBySource?.all
    || {};
  const modelMetaByKey = src.modelMetaByKey || {};
  const todayStr = String(
    opts.todayStr || src.todayStr || omHmFormatYmd(new Date())
  );
  const modelFilter = String(opts.modelFilter || src.modelFilter || '').trim().toLowerCase();

  const merged = {};
  let earliestActive = '';
  let accEntryTokens = 0;
  let accEntryCostUSD = 0;
  let entryCount = 0;
  let firstEntryTs = null;
  let lastEntryTs = null;

  const rawEntries = Array.isArray(src.entries) ? src.entries : null;
  if (rawEntries && rawEntries.length > 0) {
    let cachedDayStart = NaN;
    let cachedDayEnd = NaN;
    let cachedYmd = '';
    const resolveYmdFromTs = (ts) => {
      if (ts >= cachedDayStart && ts < cachedDayEnd) return cachedYmd;
      const d = new Date(ts);
      const y = d.getFullYear();
      const m = d.getMonth();
      const day = d.getDate();
      cachedDayStart = new Date(y, m, day).getTime();
      cachedDayEnd = new Date(y, m, day + 1).getTime();
      cachedYmd = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return cachedYmd;
    };
    for (let i = 0; i < rawEntries.length; i++) {
      const e = rawEntries[i];
      if (!e || typeof e !== 'object') continue;
      if (modelFilter) {
        const em = String(e.model || e.modelKey || '').trim().toLowerCase();
        if (em !== modelFilter) continue;
      }
      let dk = '';
      let tsNum = NaN;
      if (typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
        dk = e.date;
        tsNum = Number(e.ts ?? e.timestamp);
      } else {
        tsNum = Number(e.ts ?? e.timestamp);
        if (Number.isFinite(tsNum)) {
          dk = resolveYmdFromTs(tsNum);
        } else if (typeof e.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.day)) {
          dk = e.day;
        }
      }
      if (!dk || dk > todayStr) continue;
      const cw = Math.max(0, Number(e.cacheWrite ?? e.cacheCreation ?? 0) || 0);
      const cac = Math.max(0, Number(e.cache ?? e.cacheRead ?? 0) || 0);
      const inpRaw = Math.max(0, Number(e.input ?? e.freshInput ?? 0) || 0);
      const out = Math.max(0, Number(e.output ?? 0) || 0);
      const explTot = Math.max(0, Number(e.tokens ?? e.total ?? 0) || 0);
      const sumParts = inpRaw + cw + cac + out;
      const total = Math.max(explTot, sumParts);
      const freshInput = sumParts === 0 && explTot > 0 ? explTot : inpRaw;
      const cost = Math.max(0, Number(e.costUSD ?? e.cost ?? 0) || 0);
      let slot = merged[dk];
      if (!slot) {
        slot = {
          date: dk,
          total: 0,
          input: 0,
          freshInput: 0,
          cacheWrite: 0,
          cache: 0,
          output: 0,
          costUSD: 0,
          calls: 0,
          sessions: 0
        };
        merged[dk] = slot;
      }
      slot.total += total;
      slot.freshInput += freshInput;
      slot.cacheWrite += cw;
      slot.input += freshInput + cw;
      slot.cache += cac;
      slot.output += out;
      slot.costUSD += cost;
      slot.calls += 1;
      accEntryTokens += total;
      accEntryCostUSD += cost;
      entryCount += 1;
      if (Number.isFinite(tsNum)) {
        if (firstEntryTs === null || tsNum < firstEntryTs) firstEntryTs = tsNum;
        if (lastEntryTs === null || tsNum > lastEntryTs) lastEntryTs = tsNum;
      }
      if (total > 0 && (!earliestActive || dk < earliestActive)) earliestActive = dk;
    }
  }

  const allKeys = new Set([
    ...Object.keys(dailyMap || {}),
    ...Object.keys(dailyInsights || {})
  ]);
  for (const dk of Array.from(allKeys).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || dk > todayStr) continue;
    if (merged[dk] && rawEntries && rawEntries.length > 0 && modelFilter) continue;
    const dRec = dailyMap?.[dk] || null;
    const iRec = dailyInsights?.[dk] || null;
    const dCw = omHmExtractCacheWriteTokens(dRec);
    const iCw = omHmExtractCacheWriteTokens(iRec);
    const cacheWrite = Math.max(dCw, iCw);
    const dCacheVal = omHmExtractCacheReadTokens(dRec);
    const iCacheVal = omHmExtractCacheReadTokens(iRec);
    const cache = Math.max(0, dCacheVal ?? iCacheVal ?? 0);
    const dCache = dCacheVal !== null && dCacheVal > 0 ? dCacheVal : cache;
    const iCache = iCacheVal !== null && iCacheVal > 0 ? iCacheVal : cache;
    const dHasFlag = omHmHasExplicitFreshOrCacheFlag(dRec);
    const iHasFlag = omHmHasExplicitFreshOrCacheFlag(iRec);
    const dFresh = omHmResolvePureFreshInput(dRec, dCw > 0 ? dCw : cacheWrite, dCache);
    const iFresh = omHmResolvePureFreshInput(iRec, iCw > 0 ? iCw : cacheWrite, iCache);
    let freshInput = 0;
    if (dFresh !== null) {
      if (!dHasFlag && iHasFlag) {
        const iHasExplicitFresh = omHmFiniteNumOrNull(
          iRec?.uncachedInput ?? iRec?.uncachedInputTokens ?? iRec?.freshInput ?? iRec?.freshInputTokens
        ) !== null;
        if (iHasExplicitFresh && iFresh !== null) {
          freshInput = iFresh;
        } else if (iFresh !== null) {
          const dRawIn = omHmFiniteNumOrNull(dRec?.input ?? dRec?.inputTokens);
          const iRawIn = omHmFiniteNumOrNull(iRec?.input ?? iRec?.inputTokens);
          if (dRawIn === iRawIn || dRawIn === iFresh + cacheWrite || dRawIn === iFresh + cacheWrite + cache) {
            freshInput = iFresh;
          } else {
            freshInput = dFresh;
          }
        } else {
          freshInput = omHmResolvePureFreshInput({
            input: dRec?.input ?? dRec?.inputTokens,
            inputIncludesCache: iRec?.inputIncludesCache,
            cacheCreationTokensIncluded: iRec?.cacheCreationTokensIncluded,
            freshInputIncludesCacheWrite: iRec?.freshInputIncludesCacheWrite
          }, cacheWrite, cache) ?? dFresh;
        }
      } else {
        freshInput = dFresh;
      }
    } else if (iFresh !== null) {
      if (!iHasFlag && dHasFlag) {
        freshInput = omHmResolvePureFreshInput({
          input: iRec?.input ?? iRec?.inputTokens,
          inputIncludesCache: dRec?.inputIncludesCache,
          cacheCreationTokensIncluded: dRec?.cacheCreationTokensIncluded,
          freshInputIncludesCacheWrite: dRec?.freshInputIncludesCacheWrite
        }, cacheWrite, cache) ?? iFresh;
      } else {
        freshInput = iFresh;
      }
    }
    const input = freshInput + cacheWrite;
    const output = Math.max(0, omHmFiniteNumOrNull(dRec?.output ?? dRec?.outputTokens ?? iRec?.output ?? iRec?.outputTokens ?? 0) ?? 0);
    const recordedTotal = Math.max(0, omHmFiniteNumOrNull(dRec?.total ?? iRec?.tokens ?? iRec?.total ?? 0) ?? 0);
    const total = Math.max(recordedTotal, freshInput + cacheWrite + cache + output);
    const exactCost = (iRec && Number.isFinite(Number(iRec.costUSD)) && Number(iRec.costUSD) > 0)
      ? Number(iRec.costUSD)
      : ((dRec && Number.isFinite(Number(dRec.costUSD)) && Number(dRec.costUSD) > 0) ? Number(dRec.costUSD) : 0);
    if (merged[dk]) {
      merged[dk].total += total;
      merged[dk].input += input;
      merged[dk].freshInput += freshInput;
      merged[dk].cacheWrite += cacheWrite;
      merged[dk].cache += cache;
      merged[dk].output += output;
      merged[dk].costUSD += exactCost;
      merged[dk].calls += Number(iRec?.calls ?? dRec?.steps ?? 0);
      merged[dk].sessions += Number(iRec?.sessions ?? 0);
    } else {
      merged[dk] = {
        date: dk,
        total,
        input,
        freshInput,
        cacheWrite,
        cache,
        output,
        costUSD: exactCost,
        calls: Number(iRec?.calls ?? dRec?.steps ?? 0),
        sessions: Number(iRec?.sessions ?? 0)
      };
    }
    if (merged[dk].total > 0 && (!earliestActive || dk < earliestActive)) earliestActive = dk;
  }

  const explicitFirst = String(src.firstUseDate || opts.firstUseDate || '').trim();
  const validExplicitFirst = /^\d{4}-\d{2}-\d{2}$/.test(explicitFirst) && explicitFirst <= todayStr ? explicitFirst : '';
  let earliestDate = earliestActive || validExplicitFirst || '';
  if (validExplicitFirst && earliestActive && validExplicitFirst < earliestActive) {
    earliestDate = validExplicitFirst;
  }

  const normalized = {
    merged,
    dailyInsights,
    dailyModelMap,
    modelMetaByKey,
    cacheOverview: src.cacheOverview || null,
    summary: src.summary || null,
    earliestDate: earliestDate || todayStr,
    hasFirstUse: Boolean(earliestDate),
    todayStr,
    entryMeta: { count: entryCount, tokens: accEntryTokens, costUSD: accEntryCostUSD, firstTs: firstEntryTs, lastTs: lastEntryTs }
  };
  _omHmNormCache.sig = cacheSig;
  _omHmNormCache.result = normalized;
  return normalized;
}

function renderProfileHeatmapInto(containerEl, data, opts = {}) {
  if (!containerEl) return null;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;

  if (containerEl.__omProfileHmCtrl && typeof containerEl.__omProfileHmCtrl.update === 'function') {
    containerEl.__omProfileHmCtrl.update(data, opts);
    return containerEl.__omProfileHmCtrl;
  }

  omHmEnsureStyles(containerEl);

  const validRanges = ['day', 'week', 'month', 'year', 'all'];
  const initSelectedDate = (typeof opts.selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.selectedDate.trim()))
    ? opts.selectedDate.trim()
    : null;
  const initNav = opts.navState && typeof opts.navState === 'object' ? opts.navState : {};
  const initMonthPrefs = omHmLoadMonthPrefs();
  const initSubviews = omHmLoadActivitySubviews();
  if (opts.subviews && typeof opts.subviews === 'object') {
    for (const pk of Object.keys(OM_ACTIVITY_SUBVIEW_CATALOG)) {
      const cand = opts.subviews[pk];
      if (typeof cand === 'string' && OM_ACTIVITY_SUBVIEW_CATALOG[pk].some(s => s.id === cand)) {
        initSubviews[pk] = cand;
      }
    }
  }
  const st = {
    lang: omHmResolveLang(opts.lang),
    range: validRanges.includes(opts.range) ? opts.range : 'day',
    subviews: initSubviews,
    cumSliceDim: ['model', 'cache', 'month', 'week'].includes(initNav.cumSliceDim) ? initNav.cumSliceDim : 'model',
    cumStageIdx: Number.isInteger(Number(initNav.cumStageIdx)) ? Number(initNav.cumStageIdx) : 4,
    cumWaterLockedDate: typeof initNav.cumWaterLockedDate === 'string' ? initNav.cumWaterLockedDate : null,
    cumBucketFilter: ['all', 'burst', 'high', 'normal', 'zero'].includes(initNav.cumBucketFilter) ? initNav.cumBucketFilter : 'all',
    cumBucketSelectedDate: typeof initNav.cumBucketSelectedDate === 'string' ? initNav.cumBucketSelectedDate : null,
    selectedDate: initSelectedDate,
    selectedWeekStart: typeof initNav.selectedWeekStart === 'string' ? initNav.selectedWeekStart : null,
    selectedMonthKey: typeof initNav.selectedMonthKey === 'string' ? initNav.selectedMonthKey : null,
    pageOffset: Number.isFinite(Number(initNav.pageOffset)) ? Math.min(0, Math.trunc(Number(initNav.pageOffset))) : 0,
    monthOffset: Number.isFinite(Number(initNav.monthOffset)) ? Math.min(0, Math.trunc(Number(initNav.monthOffset))) : 0,
    yearOffset: Number.isFinite(Number(initNav.yearOffset)) ? Math.min(0, Math.trunc(Number(initNav.yearOffset))) : 0,
    calendarYear: Number.isInteger(Number(opts.calendarYear)) && Number(opts.calendarYear) >= 1970 && Number(opts.calendarYear) <= 9999
      ? Number(opts.calendarYear)
      : null,
    rollingWeeks: Number(opts.rollingWeeks) === 53 ? 53 : 52,
    lastRenderSig: '',
    pendingHiddenRender: false,
    visibilityCleanup: null,
    monthView: OM_PROFILE_MONTH_VALID_VIEWS.has(opts.monthView) ? opts.monthView : initMonthPrefs.view,
    monthScaleMode: OM_PROFILE_MONTH_VALID_SCALES.has(opts.monthScaleMode) ? opts.monthScaleMode : initMonthPrefs.scaleMode,
    monthShowCumulative: typeof opts.monthShowCumulative === 'boolean' ? opts.monthShowCumulative : initMonthPrefs.showCumulative,
    monthAlignMonSun: typeof opts.monthAlignMonSun === 'boolean' ? opts.monthAlignMonSun : initMonthPrefs.alignMonSun,
    monthAccentColor: omHmNormalizeColorToHex(opts.monthAccentColor) || initMonthPrefs.accentColor || '',
    instanceUid: `omhm${Math.random().toString(36).slice(2, 8)}`,
    onMonthSelectionChange: null,
    cumLockedKey: typeof initNav.cumLockedKey === 'string' ? initNav.cumLockedKey : null,
    cumHoveredKey: null,
    cumExpandedWeekKey: typeof initNav.cumExpandedWeekKey === 'string' ? initNav.cumExpandedWeekKey : null,
    cumLinkedDailyDate: typeof initNav.cumLinkedDailyDate === 'string' ? initNav.cumLinkedDailyDate : null,
    paletteOpen: Boolean(initNav.paletteOpen),
    heatThresholdConfig: omHmLoadHeatThresholdConfig(opts.heatThresholdConfig),
    lastClassicScaleSpec: null,
    fallbackPreset: 'blue',
    fallbackHeatLow: '',
    fallbackHeatHigh: '',
    fallbackHeatLvls: ['', '', '', '', ''],
    customLevels: Array.isArray(opts.customLevels) && opts.customLevels.length === 5
      ? opts.customLevels.slice()
      : (Array.isArray(data?.customLevels) && data.customLevels.length === 5 ? data.customLevels.slice() : omHmLoadSavedLevels()),
    data: data || {},
    opts: { ...opts },
    disposed: false,
    dayByDate: new Map(),
    lastContainerWidth: 0,
    stageWidthDirty: true,
    resizeObserver: null,
    resizeRafId: null,
    hoverRafId: null,
    monthGeomCleanup: null,
    paletteEventCleanup: null,
    keydownCleanup: null
  };

  function scheduleFrame(cb) {
    const winRef = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (winRef && typeof winRef.requestAnimationFrame === 'function') {
      return winRef.requestAnimationFrame(cb);
    }
    if (typeof globalThis.requestAnimationFrame === 'function') {
      return globalThis.requestAnimationFrame(cb);
    }
    if (typeof setTimeout === 'function') {
      return setTimeout(cb, 16);
    }
    cb();
    return null;
  }

  function cancelFrame(id) {
    if (id == null) return;
    const winRef = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (winRef && typeof winRef.cancelAnimationFrame === 'function') {
      winRef.cancelAnimationFrame(id);
      return;
    }
    if (typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(id);
      return;
    }
    if (typeof clearTimeout === 'function') {
      clearTimeout(id);
    }
  }

  function persistMonthPrefs() {
    omHmSaveMonthPrefs({
      view: st.monthView,
      scaleMode: st.monthScaleMode,
      showCumulative: st.monthShowCumulative,
      alignMonSun: st.monthAlignMonSun,
      accentColor: st.monthAccentColor
    });
  }

  const hasHostColorEngine = () => (
    typeof getEffectiveHeatmapScale === 'function'
    && typeof setHeatPreset === 'function'
    && typeof setCustomColor === 'function'
    && typeof customColors === 'object'
    && customColors !== null
  );

  if (Array.isArray(st.customLevels) && st.customLevels.length === 5) {
    if (hasHostColorEngine()) {
      const hasMainHeat = Boolean(
        customColors.heatLow || customColors.heatHigh ||
        customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4
      );
      if (!hasMainHeat) {
        for (let i = 0; i < 5; i++) {
          customColors[`heatLvl${i}`] = st.customLevels[i];
        }
        try { if (typeof saveCustomColors === 'function') saveCustomColors(); } catch { }
        try { if (typeof applyCustomColors === 'function') applyCustomColors(); } catch { }
      }
      st.customLevels = null;
    } else {
      st.fallbackHeatLvls = st.customLevels.slice();
    }
  }

  const wrap = doc.createElement('div');
  wrap.className = 'om-hm-wrap';
  wrap.setAttribute('data-om-profile-heatmap', 'true');
  wrap.setAttribute('data-heatmap-direction', 'ltr');
  containerEl.replaceChildren(wrap);

  const activity = typeof omCreateQuotaActivity === 'function'
    ? omCreateQuotaActivity({ doc, wrap, st, renderAll, notifyNavState, createSvgNode }) : null;
  function notifyNavState() {
    st.opts.onNavChange?.({
      ...activity?.nav(),
      pageOffset: st.pageOffset,
      monthOffset: st.monthOffset,
      yearOffset: st.yearOffset,
      selectedWeekStart: st.selectedWeekStart,
      selectedMonthKey: st.selectedMonthKey,
      cumLockedKey: st.cumLockedKey,
      cumExpandedWeekKey: st.cumExpandedWeekKey,
      cumLinkedDailyDate: st.cumLinkedDailyDate,
      paletteOpen: st.paletteOpen
    });
  }

  function getActivePresetMap() {
    if (typeof HEAT_PRESETS === 'object' && HEAT_PRESETS) return HEAT_PRESETS;
    return OM_HM_FALLBACK_PRESETS;
  }

  function getCurrentPresetName() {
    const map = getActivePresetMap();
    if (hasHostColorEngine() && typeof heatPreset === 'string' && map[heatPreset]) {
      return heatPreset;
    }
    return map[st.fallbackPreset] ? st.fallbackPreset : 'blue';
  }

  function getSlotCustomValue(slotKey) {
    if (slotKey === 'monthAccent') {
      if (hasHostColorEngine() && Object.prototype.hasOwnProperty.call(customColors, 'monthAccent')) {
        return omHmNormalizeColorToHex(customColors.monthAccent) || '';
      }
      return omHmNormalizeColorToHex(st.monthAccentColor) || '';
    }
    if (hasHostColorEngine()) {
      return String(customColors[slotKey] || '').trim();
    }
    if (slotKey === 'heatLow') return st.fallbackHeatLow || '';
    if (slotKey === 'heatHigh') return st.fallbackHeatHigh || '';
    if (slotKey.startsWith('heatLvl')) {
      const idx = Number(slotKey.slice(7));
      return Number.isInteger(idx) && idx >= 0 && idx < 5 ? (st.fallbackHeatLvls[idx] || '') : '';
    }
    return '';
  }

  function hasAnyHeatCustomization() {
    return Boolean(
      getSlotCustomValue('heatLow')
      || getSlotCustomValue('heatHigh')
      || getSlotCustomValue('heatLvl0')
      || getSlotCustomValue('heatLvl1')
      || getSlotCustomValue('heatLvl2')
      || getSlotCustomValue('heatLvl3')
      || getSlotCustomValue('heatLvl4')
    );
  }

  function resolvePresetScale(isLight) {
    const map = getActivePresetMap();
    const pName = getCurrentPresetName();
    const pObj = map[pName] || map.blue || OM_HM_FALLBACK_PRESETS.blue;
    return (isLight ? pObj.light : pObj.dark).slice();
  }

  function resolveBaseScale(isLight) {
    if (hasHostColorEngine() && typeof getBaseHeatmapScale === 'function') {
      try {
        return getBaseHeatmapScale(isLight ? 'light' : 'dark').slice();
      } catch { }
    }
    const base = resolvePresetScale(isLight);
    const lowC = getSlotCustomValue('heatLow');
    const highC = getSlotCustomValue('heatHigh');
    if (lowC || highC) {
      const c0 = lowC || base[0];
      const c4 = highC || base[4];
      const interp = typeof interpolateHex === 'function' ? interpolateHex : omHmFallbackInterpolateHex;
      return [c0, interp(c0, c4, 0.25), interp(c0, c4, 0.5), interp(c0, c4, 0.75), c4];
    }
    return base;
  }

  function resolveEffectiveScale(isLight) {
    if (hasHostColorEngine()) {
      try {
        return getEffectiveHeatmapScale(isLight ? 'light' : 'dark').slice();
      } catch { }
    }
    if (Array.isArray(st.customLevels) && st.customLevels.length === 5) {
      return st.customLevels.slice();
    }
    const scale = resolveBaseScale(isLight);
    for (let i = 0; i < 5; i++) {
      const c = st.fallbackHeatLvls[i];
      if (c) scale[i] = c;
    }
    return scale;
  }

  function resolveEffectiveSlotHex(slotKey, isLight) {
    if (slotKey === 'monthAccent') {
      const effScale = resolveEffectiveScale(isLight);
      return omHmResolveMonthAccent(effScale, getSlotCustomValue('monthAccent'), containerEl, wrap, isLight).color;
    }
    const customVal = getSlotCustomValue(slotKey);
    if (customVal) return customVal;
    const presetScale = resolvePresetScale(isLight);
    const baseScale = resolveBaseScale(isLight);
    if (slotKey === 'heatLow') return presetScale[0];
    if (slotKey === 'heatHigh') return presetScale[4];
    if (slotKey.startsWith('heatLvl')) {
      const idx = Number(slotKey.slice(7));
      if (Number.isInteger(idx) && idx >= 0 && idx < 5) return baseScale[idx];
    }
    return baseScale[4];
  }

  function applyCustomLevelVars(isLightOverride) {
    const isLight = typeof isLightOverride === 'boolean'
      ? isLightOverride
      : omHmDetectLightTheme(containerEl, st.opts.theme);
    const scale = resolveEffectiveScale(isLight);
    for (let i = 0; i < 5; i++) {
      wrap.style.setProperty(`--om-hm-lvl-${i}`, scale[i]);
      wrap.style.setProperty(`--ag-heat-lvl-${i}`, scale[i]);
      try { containerEl.style?.setProperty?.(`--ag-heat-lvl-${i}`, scale[i]); } catch { }
    }
    const hasCustomZero = Boolean(getSlotCustomValue('heatLvl0') || getSlotCustomValue('heatLow'));
    const vt = omHmBuildViewThemeVars(scale, isLight, hasCustomZero);
    wrap.style.setProperty('--unused-cell', vt.unusedHex);
    wrap.style.setProperty('--unused-border', vt.unusedBorder);
    for (let i = 1; i <= 5; i++) {
      wrap.style.setProperty(`--om-v-lvl-${i}`, vt.levels[i]);
    }
    wrap.style.setProperty('--om-v-peak', vt.peakColor);
    wrap.style.setProperty('--om-v-bar-grad', vt.barGrad);
    wrap.style.setProperty('--om-v-peak-grad', vt.peakGrad);
    wrap.style.setProperty('--om-v-accent', vt.accent);
    return scale;
  }

  function applySlotColorChange(slotKey, value) {
    const raw = value ? String(value).trim() : '';
    if (slotKey === 'monthAccent') {
      const normHex = raw ? (omHmNormalizeColorToHex(raw) || '') : '';
      st.monthAccentColor = normHex;
      persistMonthPrefs();
      if (hasHostColorEngine() && Object.prototype.hasOwnProperty.call(customColors, 'monthAccent')) {
        setCustomColor('monthAccent', normHex);
        return;
      }
      syncPaletteUiInPlace();
      return;
    }
    if (hasHostColorEngine()) {
      setCustomColor(slotKey, raw);
      const eff = resolveEffectiveScale(omHmDetectLightTheme(containerEl, st.opts.theme));
      st.opts.onCustomLevelsChange?.(hasAnyHeatCustomization() ? eff.slice() : null);
      return;
    }
    if (slotKey === 'heatLow') {
      st.fallbackHeatLow = raw;
      if (raw) st.fallbackHeatLvls[0] = '';
    } else if (slotKey === 'heatHigh') {
      st.fallbackHeatHigh = raw;
      if (raw) st.fallbackHeatLvls[4] = '';
    } else if (slotKey.startsWith('heatLvl')) {
      const idx = Number(slotKey.slice(7));
      if (Number.isInteger(idx) && idx >= 0 && idx < 5) {
        st.fallbackHeatLvls[idx] = raw;
      }
    }
    st.customLevels = null;
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    const eff = resolveEffectiveScale(isLight);
    omHmSaveLevels(hasAnyHeatCustomization() ? eff : null);
    applyCustomLevelVars(isLight);
    st.opts.onCustomLevelsChange?.(hasAnyHeatCustomization() ? eff.slice() : null);
    syncPaletteUiInPlace();
  }

  function applyPresetChange(presetName) {
    const map = getActivePresetMap();
    if (!map[presetName]) return;
    if (hasHostColorEngine()) {
      setHeatPreset(presetName);
      st.opts.onCustomLevelsChange?.(null);
      return;
    }
    st.fallbackPreset = presetName;
    st.fallbackHeatLow = '';
    st.fallbackHeatHigh = '';
    st.fallbackHeatLvls = ['', '', '', '', ''];
    st.customLevels = null;
    omHmSaveLevels(null);
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    applyCustomLevelVars(isLight);
    st.opts.onCustomLevelsChange?.(null);
    syncPaletteUiInPlace();
  }

  function applyResetAllHeatLevels() {
    if (hasHostColorEngine() && typeof resetHeatmapLevels === 'function') {
      resetHeatmapLevels();
      st.opts.onCustomLevelsChange?.(null);
      return;
    }
    st.fallbackHeatLow = '';
    st.fallbackHeatHigh = '';
    st.fallbackHeatLvls = ['', '', '', '', ''];
    st.customLevels = null;
    omHmSaveLevels(null);
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    applyCustomLevelVars(isLight);
    st.opts.onCustomLevelsChange?.(null);
    syncPaletteUiInPlace();
  }

  function syncPaletteUiInPlace() {
    if (st.disposed) return;
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    const scale = applyCustomLevelVars(isLight);
    const copy = omHmGetCopy(st.lang);
    const pName = getCurrentPresetName();
    const hasCustom = hasAnyHeatCustomization();

    for (let l = 0; l < 5; l++) {
      const legBtn = wrap.querySelector?.(`[data-om-hm-legend-lvl="${l}"]`);
      if (legBtn) {
        legBtn.style.background = scale[l];
        legBtn.style.setProperty('--swatch-color', scale[l]);
        legBtn.setAttribute('data-custom', String(Boolean(getSlotCustomValue(`heatLvl${l}`))));
      }
    }
    const allCells = wrap.querySelectorAll?.('[data-om-hm-cell="true"]');
    if (allCells) {
      for (const cEl of allCells) {
        const lvl = Number(cEl.getAttribute?.('data-level') || 0);
        if (lvl >= 0 && lvl < 5) {
          cEl.setAttribute('data-heat-color', scale[lvl]);
          if (cEl.classList?.contains?.('om-v-d2-day') && cEl.getAttribute?.('data-observed') === 'true' && typeof omQuotaCellText === 'function') {
            cEl.style.color = omQuotaCellText(scale[lvl]);
          }
        }
      }
    }
    const allMicroBars = wrap.querySelectorAll?.('[data-om-hm-micro-bar="true"]');
    if (allMicroBars) {
      for (const bEl of allMicroBars) {
        const lvl = Number(bEl.getAttribute?.('data-level') || 0);
        if (lvl >= 0 && lvl < 5) {
          bEl.setAttribute('data-heat-color', scale[lvl]);
        }
      }
    }
    const extraQuotaCells = wrap.querySelectorAll?.('[data-quota-day-cell="true"]');
    if (extraQuotaCells) {
      for (const qEl of extraQuotaCells) {
        const lvl = Number(qEl.getAttribute?.('data-level') || 0);
        if (lvl >= 0 && lvl < 5) qEl.setAttribute('data-heat-color', scale[lvl]);
      }
    }
    if (st.range === 'week' || st.range === 'month' || st.range === 'year' || st.range === 'all') {
      renderAll();
      return;
    }
    const editor = wrap.querySelector?.('[data-om-hm-palette-editor="true"]');
    if (!editor) return;
    const presetBtns = editor.querySelectorAll?.('[data-om-hm-preset]') || [];
    for (const btn of presetBtns) {
      const key = btn.getAttribute('data-om-hm-preset');
      btn.setAttribute('data-active', String(!hasCustom && key === pName));
    }
    const resetAllBtn = editor.querySelector?.('[data-om-hm-reset-lvls="true"]');
    if (resetAllBtn) resetAllBtn.setAttribute('data-mode', hasCustom ? 'custom' : 'auto');

    for (const slotKey of ['heatLvl0', 'heatLvl1', 'heatLvl2', 'heatLvl3', 'heatLvl4', 'heatLow', 'heatHigh']) {
      const val = getSlotCustomValue(slotKey);
      const eff = resolveEffectiveSlotHex(slotKey, isLight);
      const sw = editor.querySelector?.(`[data-om-hm-swatch="${slotKey}"]`);
      if (sw) {
        sw.style.setProperty('--swatch-color', eff);
        sw.style.background = eff;
      }
      const inp = editor.querySelector?.(`[data-om-hm-input="${slotKey}"]`);
      if (inp) inp.value = eff;
      const rBtn = editor.querySelector?.(`[data-om-hm-reset-slot="${slotKey}"]`);
      if (rBtn) {
        rBtn.setAttribute('data-mode', val ? 'custom' : 'auto');
        if (slotKey === 'heatLow' || slotKey === 'heatHigh') {
          rBtn.textContent = val ? copy.paletteBtnRestorePreset : copy.paletteBtnPreset;
        } else {
          rBtn.textContent = val ? copy.paletteBtnRestore : copy.paletteBtnPreset;
        }
      }
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onExternalPaletteChange = () => {
      if (!st.disposed) syncPaletteUiInPlace();
    };
    const onThresholdChange = (event) => {
      if (st.disposed || !acceptThresholdConfig(event.detail, false)) return;
      const activeSub = st.subviews[st.range] || OM_ACTIVITY_SUBVIEW_CATALOG[st.range]?.[0]?.id || null;
      if (omHmViewUsesDailyThresholdScale(st.range, activeSub)) renderAll();
    };
    const onExternalQuotaThresholdChange = (ev) => {
      if (!st.disposed && activity?.syncExternalThresholdConfig) {
        activity.syncExternalThresholdConfig(ev?.detail || null);
      }
    };
    window.addEventListener('ag-heatmap-threshold-change', onThresholdChange);
    window.addEventListener('ag-heatmap-palette-change', onExternalPaletteChange);
    window.addEventListener('ag-quota-heatmap-threshold-change', onExternalQuotaThresholdChange);
    st.paletteEventCleanup = () => {
      window.removeEventListener('ag-heatmap-threshold-change', onThresholdChange);
      try { window.removeEventListener('ag-heatmap-palette-change', onExternalPaletteChange); } catch { }
      try { window.removeEventListener('ag-quota-heatmap-threshold-change', onExternalQuotaThresholdChange); } catch { }
    };
  }

  function computeDayCost(dayRec, dateStr, norm) {
    if (!dayRec || dayRec.total <= 0) return 0;
    if (dayRec.costUSD > 0) return dayRec.costUSD;
    if (typeof calculateIntervalCost === 'function') {
      try {
        const calc = calculateIntervalCost(
          { [dateStr]: dayRec },
          [dateStr],
          (typeof activeCostModel !== 'undefined' && activeCostModel) ? activeCostModel : 'gemini-3.8-flash',
          { todayStr: norm.todayStr, dailyInsights: norm.dailyInsights }
        );
        return Number(calc?.totalCostUSD || 0);
      } catch { }
    }
    return 0;
  }

  function computeRangeStats(dateKeys, norm) {
    let totalTokens = 0;
    let totalCostUSD = 0;
    let activeDays = 0;
    const todayStr = norm.todayStr;
    let elapsedDays = 0;
    for (const dk of dateKeys) {
      if (dk <= todayStr) elapsedDays += 1;
      const rec = norm.merged[dk];
      if (rec && rec.total > 0) {
        totalTokens += rec.total;
        totalCostUSD += computeDayCost(rec, dk, norm);
        activeDays += 1;
      }
    }
    const denom = Math.max(1, elapsedDays || dateKeys.length);
    return {
      totalTokens,
      totalCostUSD,
      activeDays,
      elapsedDays: denom,
      dailyAverageUSD: totalCostUSD / denom,
      activeDailyAverageUSD: activeDays > 0 ? totalCostUSD / activeDays : 0
    };
  }

  function computeWindow(norm, copy) {
    const today = omHmParseYmd(norm.todayStr) || new Date();
    const isClassicQuota = Boolean(activity?.isQuota() && st.range === 'day' && st.subviews.day === 'daily_classic');
    const classicFirstStr = (isClassicQuota && norm.tokenEarliestDate && (!norm.hasFirstUse || norm.tokenEarliestDate < norm.earliestDate))
      ? norm.tokenEarliestDate
      : norm.earliestDate;
    const firstDate = omHmParseYmd(classicFirstStr) || today;
    const calendar = activity?.quotaWindow(today, norm.earliestDate, omHmParseYmd(norm.earliestDate) || today);
    if (calendar) return calendar;
    const totalDays = (st.rollingWeeks === 53 ? 53 : 52) * 7;
    const elapsedDays = Math.max(0, omHmDiffCalendarDays(firstDate, today)) + 1;
    const waitingAsyncQuota = Boolean(activity?.isQuota() && !st.data?.quotaLedger);

    let winStart;
    let winEnd;
    let canPrev = false;
    let canNext = false;
    let activeCalendarYear = null;
    let yearStartKey = '';
    let yearEndKey = '';

    if (st.range === 'day' && Number.isInteger(st.calendarYear)) {
      activeCalendarYear = st.calendarYear;
      const jan1 = new Date(activeCalendarYear, 0, 1);
      const dec31 = new Date(activeCalendarYear, 11, 31);
      winStart = omHmGetMondayOfWeek(jan1);
      winEnd = omHmAddDays(omHmGetMondayOfWeek(dec31), 6);
      yearStartKey = `${activeCalendarYear}-01-01`;
      yearEndKey = `${activeCalendarYear}-12-31`;
      canPrev = activeCalendarYear > firstDate.getFullYear();
      canNext = activeCalendarYear < today.getFullYear();
    } else if (elapsedDays <= totalDays) {
      if (!waitingAsyncQuota) st.pageOffset = 0;
      winStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
      winEnd = omHmAddDays(winStart, totalDays - 1);
    } else {
      const latestStart = omHmAddDays(today, -(totalDays - 1));
      const stepDays = 26 * 7;
      let candidateStart = omHmAddDays(latestStart, st.pageOffset * stepDays);
      if (omHmDiffCalendarDays(firstDate, candidateStart) <= 0) {
        candidateStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
        const maxBackSteps = -Math.ceil(omHmDiffCalendarDays(firstDate, latestStart) / stepDays);
        if (!waitingAsyncQuota && st.pageOffset < maxBackSteps) st.pageOffset = maxBackSteps;
      }
      winStart = candidateStart;
      winEnd = omHmAddDays(winStart, totalDays - 1);
      canPrev = omHmDiffCalendarDays(firstDate, winStart) > 0;
      canNext = st.pageOffset < 0;
    }

    const actualTotalDays = Math.max(7, omHmDiffCalendarDays(winStart, winEnd) + 1);
    const activeEnd = omHmDiffCalendarDays(today, winEnd) > 0 ? today : winEnd;
    let rangeText = activeCalendarYear
      ? (activeCalendarYear === today.getFullYear()
        ? omHmFmtTpl(copy.yearToTodayFmt, { y: activeCalendarYear })
        : omHmFmtTpl(copy.yearFmt, { y: activeCalendarYear }))
      : omHmIsolateRtl(`${omHmFormatDotYmd(winStart)} – ${omHmFormatDotYmd(winEnd)}`, st.lang);
    let targetYear = activeCalendarYear || today.getFullYear();
    let targetMonth = today.getMonth();

    if (st.range === 'month') {
      const targetMonthDate = new Date(today.getFullYear(), today.getMonth() + st.monthOffset, 1);
      targetYear = targetMonthDate.getFullYear();
      targetMonth = targetMonthDate.getMonth();
      const targetMonthKey = targetYear * 12 + targetMonth;
      const firstMonthKey = firstDate.getFullYear() * 12 + firstDate.getMonth();
      if (targetMonthKey < firstMonthKey) {
        st.monthOffset = firstMonthKey - (today.getFullYear() * 12 + today.getMonth());
        const clamped = new Date(today.getFullYear(), today.getMonth() + st.monthOffset, 1);
        targetYear = clamped.getFullYear();
        targetMonth = clamped.getMonth();
      }
      canPrev = (targetYear * 12 + targetMonth) > firstMonthKey;
      canNext = st.monthOffset < 0;
      const mDisp = String(targetMonth + 1).padStart(2, '0');
      rangeText = omHmFmtTpl(copy.monthFmt, { y: targetYear, m: mDisp });
    } else if (st.range === 'year') {
      const thisY = today.getFullYear();
      targetYear = thisY + st.yearOffset;
      const firstY = firstDate.getFullYear();
      if (targetYear < firstY) {
        st.yearOffset = firstY - thisY;
        targetYear = firstY;
      }
      canPrev = targetYear > firstY;
      canNext = st.yearOffset < 0;
      rangeText = targetYear === thisY
        ? omHmFmtTpl(copy.yearToTodayFmt, { y: targetYear })
        : omHmFmtTpl(copy.yearFmt, { y: targetYear });
    } else if (st.range === 'all') {
      rangeText = omHmIsolateRtl(`${omHmFormatDotYmd(winStart)} – ${omHmFormatDotYmd(activeEnd)}`, st.lang);
    }

    return {
      today,
      todayKey: norm.todayStr,
      firstStr: norm.hasFirstUse ? norm.earliestDate : '',
      firstDate,
      winStart,
      winEnd,
      activeEnd,
      totalDays: actualTotalDays,
      colCount: Math.max(1, Math.ceil(actualTotalDays / 7)),
      calendarYear: activeCalendarYear,
      yearStartKey,
      yearEndKey,
      targetYear,
      targetMonth,
      canPrev,
      canNext,
      rangeText
    };
  }

  function resolveStageWidth(forceMeasure = false) {
    if (!forceMeasure && !st.stageWidthDirty && st.lastContainerWidth > 160) {
      return st.lastContainerWidth;
    }
    try {
      const r = wrap.getBoundingClientRect?.() || containerEl.getBoundingClientRect?.();
      if (r && Number.isFinite(r.width) && r.width > 160) {
        st.lastContainerWidth = Math.floor(r.width);
        st.stageWidthDirty = false;
        return st.lastContainerWidth;
      }
    } catch { }
    return st.lastContainerWidth > 160 ? st.lastContainerWidth : 680;
  }

  function createSvgNode(tag) {
    if (doc && typeof doc.createElementNS === 'function') {
      return doc.createElementNS('http://www.w3.org/2000/svg', tag);
    }
    return doc.createElement(tag);
  }

  function resolveSeriesColor(tokens, mode, lvl, scaleOverride = null) {
    const scale = Array.isArray(scaleOverride) && scaleOverride.length === 5
      ? scaleOverride
      : resolveEffectiveScale(omHmDetectLightTheme(containerEl, st.opts.theme));
    const idx = Math.max(0, Math.min(4, Number(lvl) || 0));
    if (tokens > 0 && idx > 0) return scale[idx];
    return scale[0] || `var(--om-hm-lvl-${idx})`;
  }

  function locateDayInDaily(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return;
    const tokens = omHmNormalizePayload(st.data, st.opts);
    const norm = activity?.bounds(tokens) || tokens;
    const targetDt = omHmParseYmd(ymd);
    const todayDt = omHmParseYmd(norm.todayStr) || new Date();
    const firstDt = omHmParseYmd(norm.earliestDate) || todayDt;
    if (st.subviews.day === 'daily_slots_line') {
      st.subviews.day = 'daily_classic';
      omHmSaveActivitySubviews(st.subviews);
    }
    if (activity?.isQuota() && targetDt) {
      if (st.subviews.day === 'daily_2') {
        const diffMonths = (todayDt.getFullYear() - targetDt.getFullYear()) * 12 + (todayDt.getMonth() - targetDt.getMonth());
        st.pageOffset = diffMonths >= 4 ? -Math.floor(diffMonths / 4) : 0;
      } else {
        const spanDays = st.subviews.day === 'daily_1' ? 133 : 364;
        const diffDays = omHmDiffCalendarDays(targetDt, todayDt);
        st.pageOffset = diffDays >= spanDays ? -Math.floor(diffDays / spanDays) : 0;
      }
    } else {
      const elapsedDays = Math.max(0, omHmDiffCalendarDays(firstDt, todayDt)) + 1;
      if (elapsedDays > 364 && targetDt) {
        const latestStart = omHmAddDays(todayDt, -363);
        if (omHmDiffCalendarDays(targetDt, latestStart) > 0) {
          const stepDays = 26 * 7;
          const diffDays = omHmDiffCalendarDays(targetDt, latestStart);
          st.pageOffset = -Math.ceil(diffDays / stepDays);
        } else {
          st.pageOffset = 0;
        }
      }
    }
    st.cumLinkedDailyDate = ymd;
    st.range = 'day';
    st.selectedDate = ymd;
    st.opts.onRangeChange?.('day');
    st.opts.onSelectDate?.(ymd, st.dayByDate.get(ymd) || norm.merged[ymd] || null);
    notifyNavState();
    renderAll();
  }

  function appendClassicThresholdEditor(editor, copy, onPreview) {
    const threshBar = doc.createElement('div');
    threshBar.className = 'om-hm-threshold-bar';
    threshBar.setAttribute('data-om-hm-threshold-bar', 'true');
    threshBar.setAttribute('data-threshold-mode', st.heatThresholdConfig.mode);

    const threshTopRow = doc.createElement('div');
    threshTopRow.className = 'om-hm-threshold-row';
    const threshLbl = doc.createElement('span');
    threshLbl.className = 'om-hm-preset-lbl';
    threshLbl.textContent = copy.thresholdBaseLabel;
    const threshModeGroup = doc.createElement('div');
    threshModeGroup.className = 'om-hm-preset-group';
    threshModeGroup.setAttribute('data-om-hm-threshold-mode-group', 'true');

    const threshInputEls = [];
    const readDraft = () => omHmReadThresholdsM(threshInputEls.map(el => omHmParseThresholdInputM(el.value)));
    for (const mSpec of [
      { mode: 'quantile', label: copy.thresholdModeQuantile },
      { mode: 'absolute', label: copy.thresholdModeAbsolute }
    ]) {
      const mBtn = doc.createElement('button');
      mBtn.type = 'button';
      mBtn.className = 'om-hm-preset-btn';
      mBtn.setAttribute('data-om-hm-threshold-mode', mSpec.mode);
      mBtn.setAttribute('data-active', String(st.heatThresholdConfig.mode === mSpec.mode));
      mBtn.setAttribute('aria-pressed', String(st.heatThresholdConfig.mode === mSpec.mode));
      mBtn.textContent = mSpec.label;
      mBtn.addEventListener('mousedown', ev => {
        if (ev.button === 0 && st.heatThresholdConfig.mode !== mSpec.mode) ev.preventDefault();
      });
      mBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (st.heatThresholdConfig.mode === mSpec.mode) {
          acceptThresholdConfig(st.heatThresholdConfig, true);
          return;
        }
        setHeatThresholdConfig({ mode: mSpec.mode, thresholdsM: readDraft() || st.heatThresholdConfig.thresholdsM });
        wrap.querySelector(`[data-om-hm-threshold-mode="${mSpec.mode}"]`)?.focus?.({ preventScroll: true });
      });
      threshModeGroup.appendChild(mBtn);
    }
    threshTopRow.appendChild(threshLbl);
    threshTopRow.appendChild(threshModeGroup);
    threshBar.appendChild(threshTopRow);

    if (st.heatThresholdConfig.mode === 'absolute') {
      const threshCustomRow = doc.createElement('div');
      threshCustomRow.className = 'om-hm-threshold-row';
      threshCustomRow.setAttribute('data-om-hm-threshold-custom', 'true');

      const inputsGroup = doc.createElement('div');
      inputsGroup.className = 'om-hm-threshold-inputs';
      const cutsLbl = doc.createElement('span');
      cutsLbl.className = 'om-hm-preset-lbl';
      cutsLbl.textContent = copy.thresholdCutsLabel;
      inputsGroup.appendChild(cutsLbl);

      const boundaryNames = ['L1/L2', 'L2/L3', 'L3/L4'];
      const error = doc.createElement('div');
      error.className = 'om-hm-threshold-error';
      error.setAttribute('role', 'alert');
      const updateDraft = (commit) => {
        const thresholdsM = readDraft();
        const message = thresholdsM ? '' : copy.thresholdInvalid;
        if (error.textContent !== message) error.textContent = message;
        for (const el of threshInputEls) el.setAttribute('aria-invalid', String(!thresholdsM));
        const next = thresholdsM ? { mode: 'absolute', thresholdsM } : st.heatThresholdConfig;
        if (thresholdsM && commit) {
          threshInputEls.forEach((el, i) => {
            const value = omHmScaledTokens(Math.round(thresholdsM[i] * 1e6), 6);
            if (el.value !== value) el.value = value;
          });
          acceptThresholdConfig(next, true);
        }
        if (next.thresholdsM.some((m, i) => m !== st.lastClassicScaleSpec.thresholdsM[i])) {
          onPreview(next);
        }
      };
      for (let ti = 0; ti < 3; ti++) {
        const inpWrap = doc.createElement('label');
        inpWrap.className = 'om-hm-threshold-inp-wrap';
        const bTag = doc.createElement('span');
        bTag.textContent = boundaryNames[ti];
        const numInp = doc.createElement('input');
        numInp.type = 'text';
        numInp.inputMode = 'decimal';
        numInp.autocomplete = 'off';
        numInp.className = 'om-hm-threshold-inp';
        numInp.setAttribute('data-om-hm-threshold-input', String(ti));
        numInp.setAttribute('aria-label', `${boundaryNames[ti]} (M Tokens)`);
        numInp.value = omHmScaledTokens(Math.round(st.heatThresholdConfig.thresholdsM[ti] * 1e6), 6);
        const unitSpan = doc.createElement('span');
        unitSpan.textContent = 'M';
        numInp.addEventListener('input', () => updateDraft(false));
        numInp.addEventListener('change', () => updateDraft(true));
        numInp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' && !ev.isComposing) {
            ev.preventDefault();
            updateDraft(true);
          }
        });
        threshInputEls.push(numInp);
        inpWrap.appendChild(bTag);
        inpWrap.appendChild(numInp);
        inpWrap.appendChild(unitSpan);
        inputsGroup.appendChild(inpWrap);
      }

      const quickGroup = doc.createElement('div');
      quickGroup.className = 'om-hm-preset-group';
      quickGroup.setAttribute('data-om-hm-threshold-presets', 'true');
      const quickDefs = [
        { key: 'light', vals: OM_HEAT_THRESHOLD_PRESETS.light, label: copy.thresholdPresetLight },
        { key: 'standard', vals: OM_HEAT_THRESHOLD_PRESETS.standard, label: copy.thresholdPresetStandard },
        { key: 'ultra', vals: OM_HEAT_THRESHOLD_PRESETS.ultra, label: copy.thresholdPresetUltra }
      ];
      for (const qd of quickDefs) {
        const qBtn = doc.createElement('button');
        qBtn.type = 'button';
        qBtn.className = 'om-hm-preset-btn';
        qBtn.setAttribute('data-om-hm-threshold-preset', qd.key);
        const isMatched = st.heatThresholdConfig.thresholdsM[0] === qd.vals[0]
          && st.heatThresholdConfig.thresholdsM[1] === qd.vals[1]
          && st.heatThresholdConfig.thresholdsM[2] === qd.vals[2];
        qBtn.setAttribute('data-active', String(isMatched));
        qBtn.setAttribute('aria-pressed', String(isMatched));
        qBtn.textContent = qd.label;

        qBtn.addEventListener('mousedown', ev => {
          if (ev.button === 0) ev.preventDefault();
        });
        qBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          threshInputEls.forEach((el, i) => { el.value = String(qd.vals[i]); });
          updateDraft(true);
          qBtn.focus?.({ preventScroll: true });
        });
        quickGroup.appendChild(qBtn);
      }

      threshCustomRow.appendChild(inputsGroup);
      threshCustomRow.appendChild(quickGroup);
      threshBar.appendChild(threshCustomRow);
      threshBar.appendChild(error);
    }

    editor.appendChild(threshBar);
  }

  function isProfileHostVisible() {
    if (doc.hidden === true || doc.visibilityState === 'hidden') return false;
    const winRef = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    if (winRef && (Number(winRef.screenX) <= -30000 || Number(winRef.screenY) <= -30000)) return false;
    if (!containerEl || containerEl.isConnected === false) return false;
    let cur = wrap;
    const seen = new Set();
    let hops = 0;
    while (cur && !seen.has(cur) && hops < 24) {
      seen.add(cur);
      hops += 1;
      if (cur.hidden === true || cur.getAttribute?.('hidden') != null) return false;
      if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
      let next = cur.parentElement || cur.parentNode || null;
      if (next && (next.nodeType === 11 || !next.parentNode) && next.host) {
        next = next.host;
      } else if (!next && typeof cur.getRootNode === 'function') {
        try {
          const rn = cur.getRootNode();
          if (rn && rn !== cur && rn.host) next = rn.host;
        } catch { }
      }
      if (next === doc) break;
      cur = next;
    }
    const checkZeroRect = (node) => {
      if (!node || typeof node.getBoundingClientRect !== 'function') return false;
      try {
        const r = node.getBoundingClientRect();
        return Boolean(r && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width <= 0 && r.height <= 0);
      } catch {
        return false;
      }
    };
    if (checkZeroRect(wrap) || checkZeroRect(containerEl)) return false;
    return true;
  }

  function formatProfileCostDisplay(usdVal) {
    const rawCurrency = String(st.opts.currency || st.data?.currency || 'USD').trim().toUpperCase();
    const rate = Number(st.opts.exchangeRate);
    if (rawCurrency && rawCurrency !== 'USD' && /^[A-Z]{3}$/.test(rawCurrency)) {
      const converted = (Number(usdVal) || 0) * (Number.isFinite(rate) && rate > 0 ? rate : 1);
      try {
        const loc = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_GET_PANEL_DATE_LOCALE__ === 'function')
          ? globalThis.__AG_GET_PANEL_DATE_LOCALE__(st.lang)
          : (st.lang || 'en-US');
        return omHmIsolateRtl(new Intl.NumberFormat(loc, { style: 'currency', currency: rawCurrency, maximumFractionDigits: converted > 0 && converted < 0.01 ? 4 : 2 }).format(converted), st.lang);
      } catch { }
    }
    return omHmFormatUsd(usdVal, st.lang);
  }

  function buildProfileRenderSig(isLight, effectiveScale, stageW) {
    const payloadSig = omHmComputePayloadFastSig(st.data, st.opts);
    const activeSub = st.subviews[st.range] || OM_ACTIVITY_SUBVIEW_CATALOG[st.range]?.[0]?.id || '';
    const bpBucket = stageW < 460 ? 'n' : (stageW < 560 ? 'c' : 'w');
    const stageSig = (st.range === 'month' || st.range === 'year' || st.range === 'all' || st.range === 'week')
      ? String(Math.floor(stageW / 24))
      : bpBucket;
    const threshSig = `${st.heatThresholdConfig?.mode || ''}:${(st.heatThresholdConfig?.thresholdsM || []).join(',')}`;
    const qThresh = activity?.getThresholdConfig?.();
    const qThreshSig = qThresh ? `${qThresh.mode || ''}:${(qThresh.thresholdsPct || []).join(',')}` : '';
    const actNav = activity?.nav?.();
    const actNavSig = actNav ? JSON.stringify(actNav) : '';
    const currencySig = `${st.opts.currency || st.data?.currency || ''}:${st.opts.exchangeRate || ''}`;
    const modelSig = `${st.opts.modelFilter || st.data?.modelFilter || ''}:${st.opts.costModel || ''}:${st.opts.costMode || ''}:${typeof activeCostModel !== 'undefined' ? activeCostModel : ''}:${typeof activeCostMode !== 'undefined' ? activeCostMode : ''}`;
    return [
      payloadSig,
      st.lang,
      isLight ? '1' : '0',
      effectiveScale.join(','),
      getCurrentPresetName(),
      st.range,
      activeSub,
      st.calendarYear ?? '',
      st.rollingWeeks,
      st.pageOffset,
      st.monthOffset,
      st.yearOffset,
      st.selectedDate || '',
      st.selectedWeekStart || '',
      st.selectedMonthKey || '',
      st.cumLockedKey || '',
      st.cumExpandedWeekKey || '',
      st.cumLinkedDailyDate || '',
      st.cumSliceDim,
      st.cumStageIdx,
      st.cumWaterLockedDate || '',
      st.cumBucketFilter,
      st.cumBucketSelectedDate || '',
      st.paletteOpen ? '1' : '0',
      st.monthView,
      st.monthScaleMode,
      st.monthShowCumulative ? '1' : '0',
      st.monthAlignMonSun ? '1' : '0',
      st.monthAccentColor || '',
      stageSig,
      threshSig,
      qThreshSig,
      currencySig,
      modelSig,
      actNavSig
    ].join('||');
  }

  function renderAll(forceRebuild = false) {
    if (st.disposed) return;
    if (!forceRebuild && !isProfileHostVisible()) {
      st.pendingHiddenRender = true;
      return;
    }
    st.pendingHiddenRender = false;
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    const effectiveScale = resolveEffectiveScale(isLight);
    const stageW = resolveStageWidth();
    const nextRenderSig = buildProfileRenderSig(isLight, effectiveScale, stageW);
    if (!forceRebuild && wrap.children.length > 0 && st.lastRenderSig === nextRenderSig) {
      return;
    }
    if (st.hoverRafId !== null) {
      cancelFrame(st.hoverRafId);
      st.hoverRafId = null;
    }
    wrap.setAttribute('data-theme', isLight ? 'light' : 'dark');
    applyCustomLevelVars(isLight);

    const copy = omHmGetCopy(st.lang);
    const tokens = omHmNormalizePayload(st.data, st.opts);
    const norm = activity?.bounds(tokens) || tokens;
    const win = computeWindow(norm, copy);
    const core = (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterCore) ? globalThis.__AGContextMeterCore : {};
    const isNarrow = stageW < 460;

    st.dayByDate.clear();
    const ensureDayRecord = (dk) => {
      if (st.dayByDate.has(dk)) return st.dayByDate.get(dk);
      const base = norm.merged[dk] || { date: dk, total: 0, input: 0, freshInput: 0, cacheWrite: 0, cache: 0, output: 0, costUSD: 0, calls: 0, sessions: 0 };
      const rec = { ...base, costUSD: computeDayCost(base, dk, norm) };
      st.dayByDate.set(dk, rec);
      return rec;
    };

    wrap.setAttribute('data-om-hm-active-range', st.range);
    wrap.setAttribute('data-earliest-date', norm.earliestDate);
    wrap.setAttribute('data-today-date', norm.todayStr);

    const frag = doc.createDocumentFragment();

    const hdr = doc.createElement('div');
    hdr.className = 'om-hm-header';

    const titleGrp = doc.createElement('div');
    titleGrp.className = 'om-hm-title-group';
    const titleEl = doc.createElement('div');
    titleEl.className = 'om-hm-title';
    titleEl.textContent = copy.title;

    const firstBadge = doc.createElement('span');
    firstBadge.className = 'om-hm-first-badge';
    firstBadge.setAttribute('data-om-hm-first-use', 'true');
    firstBadge.textContent = omHmIsolateRtl(
      norm.hasFirstUse ? `${copy.firstUsePrefix} ${norm.earliestDate}` : copy.firstUseNone,
      st.lang
    );

    const winNav = doc.createElement('div');
    winNav.className = 'om-hm-win-nav';
    const prevBtn = doc.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'om-hm-nav-btn';
    prevBtn.setAttribute('data-om-hm-nav', 'prev');
    prevBtn.title = copy.navPrevTitle;
    prevBtn.textContent = '‹';
    prevBtn.disabled = !win.canPrev;
    prevBtn.addEventListener('click', () => {
      if (st.range === 'month') {
        st.monthOffset -= 1;
        if (st.selectedDate !== null) {
          st.selectedDate = null;
          st.opts.onSelectDate?.(null, null);
        }
      } else if (st.range === 'year') {
        st.yearOffset -= 1;
      } else {
        st.pageOffset -= 1;
      }
      notifyNavState();
      renderAll();
    });

    const rangeLbl = doc.createElement('span');
    rangeLbl.setAttribute('data-om-hm-win-range', 'true');
    rangeLbl.textContent = win.rangeText;

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'om-hm-nav-btn';
    nextBtn.setAttribute('data-om-hm-nav', 'next');
    nextBtn.title = copy.navNextTitle;
    nextBtn.textContent = '›';
    nextBtn.disabled = !win.canNext;
    nextBtn.addEventListener('click', () => {
      if (st.range === 'month') {
        if (st.monthOffset < 0) {
          st.monthOffset += 1;
          if (st.selectedDate !== null) {
            st.selectedDate = null;
            st.opts.onSelectDate?.(null, null);
          }
        }
      } else if (st.range === 'year') {
        if (st.yearOffset < 0) st.yearOffset += 1;
      } else {
        if (st.pageOffset < 0) st.pageOffset += 1;
      }
      notifyNavState();
      renderAll();
    });

    winNav.appendChild(prevBtn);
    winNav.appendChild(rangeLbl);
    winNav.appendChild(nextBtn);

    titleGrp.appendChild(titleEl);
    titleGrp.appendChild(firstBadge);
    titleGrp.appendChild(winNav);

    const rangeWrap = doc.createElement('div');
    rangeWrap.className = 'om-hm-ranges ag-hm-seg';
    rangeWrap.setAttribute('role', 'tablist');
    const rangeDefs = [
      ['day', copy.rangeDay],
      ['week', copy.rangeWeek],
      ['month', copy.rangeMonth],
      ['year', copy.rangeYear],
      ['all', copy.rangeAll]
    ];
    for (const [rk, rlbl] of rangeDefs) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `om-hm-range-btn${st.range === rk ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-om-hm-range', rk);
      btn.setAttribute('aria-selected', st.range === rk ? 'true' : 'false');
      btn.textContent = rlbl;
      btn.addEventListener('click', () => {
        if (st.range === rk) return;
        st.range = rk;
        if (st.selectedDate !== null) {
          st.selectedDate = null;
          st.opts.onSelectDate?.(null, null);
        }
        st.opts.onRangeChange?.(rk);
        notifyNavState();
        renderAll();
      });
      rangeWrap.appendChild(btn);
    }
    const attachHmGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
      || globalThis?.attachMagneticSegmentedGlider
      || null;
    if (attachHmGlider) attachHmGlider(rangeWrap, '.om-hm-range-btn');
    hdr.appendChild(titleGrp);
    activity?.header(hdr, winNav, titleEl, firstBadge);
    hdr.appendChild(rangeWrap);
    frag.appendChild(hdr);

    const subviews = OM_ACTIVITY_SUBVIEW_CATALOG[st.range];
    const activeSubviewList = !activity && st.range === 'day'
      ? subviews.filter(s => s.id !== 'daily_slots_line')
      : (subviews || null);
    const activeSubviewId = activeSubviewList
      ? (activeSubviewList.some(s => s.id === st.subviews[st.range]) ? st.subviews[st.range] : activeSubviewList[0].id)
      : null;
    if (activeSubviewList && activeSubviewList.length > 1) {
      const subBar = doc.createElement('div');
      subBar.className = 'om-v-subbar';
      subBar.setAttribute('data-om-v-subbar', 'true');
      subBar.setAttribute('data-period', st.range);
      subBar.setAttribute('data-active-subview', activeSubviewId);

      const subLeft = doc.createElement('div');
      subLeft.className = 'om-v-subbar-left';
      const subPills = doc.createElement('div');
      subPills.className = 'om-v-subbar-pills';

      let activeDesc = '';
      const subCopy = omHmGetActivitySubviewCopy(st.lang);
      for (const sc of activeSubviewList) {
        const isAct = sc.id === activeSubviewId;
        const lbl = subCopy[`${sc.id}_label`] || sc.labelEn;
        const desc = subCopy[`${sc.id}_desc`] || sc.descEn;
        if (isAct) activeDesc = desc;
        const sBtn = doc.createElement('button');
        sBtn.type = 'button';
        sBtn.className = `om-v-subbar-btn${isAct ? ' is-active' : ''}`;
        sBtn.setAttribute('data-om-v-subview', sc.id);
        sBtn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        sBtn.textContent = lbl;
        sBtn.addEventListener('click', () => {
          if (st.subviews[st.range] === sc.id) return;
          st.subviews[st.range] = sc.id;
          omHmSaveActivitySubviews(st.subviews);
          notifyNavState();
          renderAll();
        });
        subPills.appendChild(sBtn);
      }
      subLeft.appendChild(subPills);
      if (attachHmGlider) attachHmGlider(subPills, '.om-v-subbar-btn');
      subBar.appendChild(subLeft);
      if (!isNarrow && activeDesc) {
        const resolvedDesc = (activity?.isQuota() && subCopy[`${activeSubviewId}_quota_desc`]) || activeDesc;
        const descEl = doc.createElement('span');
        descEl.className = 'om-v-subbar-desc';
        descEl.textContent = resolvedDesc;
        subBar.appendChild(descEl);
      }
      frag.appendChild(subBar);
    }

    const qm = activity?.isQuota() ? activity.createMetricAdapter(win.todayKey, effectiveScale) : null;
    const isQuota = Boolean(qm);
    const isSlotsLine = Boolean(activity && st.range === 'day' && activeSubviewId === 'daily_slots_line');
    activity?.renderBanners?.(frag, win.todayKey);

    const hoverBar = doc.createElement('span');
    hoverBar.className = 'om-hm-meta';
    hoverBar.setAttribute('data-om-hm-hover-bar', 'true');
    const monthHoverHint = st.monthView === 'ridgeline'
      ? omHmMonthT(st.lang, 'profile.month.hoverHintRidgeline')
      : (st.monthView === 'dial'
        ? omHmMonthT(st.lang, 'profile.month.hoverHintDial')
        : omHmMonthT(st.lang, 'profile.month.hoverHintPulse'));
    const defaultHoverText = st.range === 'week'
      ? copy.hoverHintWeek
      : (st.range === 'month'
        ? monthHoverHint
        : (st.range === 'year' ? copy.hoverHintYear : (st.range === 'all' ? copy.hoverHintAll : copy.hoverHint)));
    hoverBar.textContent = isSlotsLine ? '' : defaultHoverText;
    if (isSlotsLine) hoverBar.hidden = true;
    const bindHoverPreview = (el, textOrGetter) => {
      if (!el) return;
      const show = () => {
        const msg = typeof textOrGetter === 'function' ? textOrGetter() : textOrGetter;
        if (msg) hoverBar.textContent = msg;
      };
      const reset = (ev) => {
        if (ev?.type === 'mouseleave') {
          const root = typeof wrap.getRootNode === 'function' ? wrap.getRootNode() : doc;
          const activeEl = (root && root.activeElement) || doc.activeElement;
          if (activeEl === el) return;
        }
        hoverBar.textContent = defaultHoverText;
      };
      el.addEventListener('mouseenter', show);
      el.addEventListener('mouseleave', reset);
      el.addEventListener('focus', show);
      el.addEventListener('blur', reset);
    };

    const detailSlot = doc.createElement('div');
    detailSlot.setAttribute('data-om-hm-detail-slot', 'true');

    const cellByDate = new Map();
    st.onMonthSelectionChange = null;
    if (typeof st.monthGeomCleanup === 'function') {
      try { st.monthGeomCleanup(); } catch { }
      st.monthGeomCleanup = null;
    }

    const renderDayDetailInPlace = () => {
      detailSlot.replaceChildren();
      if (!st.selectedDate || (st.range !== 'day' && st.range !== 'month')) return;
      if (isSlotsLine) return;
      const selDay = ensureDayRecord(st.selectedDate);
      const isFutureSel = selDay.date > win.todayKey;
      const hasRawRecord = isQuota ? qm.isObserved(selDay.date) : Boolean(norm.merged[selDay.date]);
      const detail = doc.createElement('section');
      detail.className = 'om-hm-day-detail';
      detail.setAttribute('data-om-hm-day-detail', 'true');
      detail.setAttribute('data-selected-date', selDay.date);

      const dHdr = doc.createElement('div');
      dHdr.className = 'om-hm-detail-hdr';
      const dTitle = doc.createElement('strong');
      if (isFutureSel) {
        dTitle.textContent = `${selDay.date} · ${omHmMonthT(st.lang, 'profile.month.futureDate')}`;
      } else if (isQuota) {
        const qVal = qm.getDayValue(selDay.date);
        const qMeta = qm.getDayMeta(selDay.date);
        dTitle.textContent = qMeta.observed
          ? `${selDay.date} · ${qm.formatAnnotated(qVal, qMeta)}`
          : `${selDay.date} · ${qm.label('missing')}`;
      } else if (selDay.total > 0) {
        dTitle.textContent = selDay.date;
      } else {
        const zeroTag = hasRawRecord ? omHmMonthT(st.lang, 'profile.month.zeroUsage') : copy.detailEmptyDay;
        dTitle.textContent = `${selDay.date} · ${zeroTag}`;
      }
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'om-hm-btn';
      closeBtn.setAttribute('data-om-hm-detail-close', 'true');
      closeBtn.textContent = copy.detailClose;
      closeBtn.addEventListener('click', () => { syncSelectionInPlace(null); });
      dHdr.appendChild(dTitle);
      dHdr.appendChild(closeBtn);
      detail.appendChild(dHdr);

      if (isQuota) {
        qm.renderDayDetailBody(detail, selDay.date, isFutureSel);
        detailSlot.appendChild(detail);
        return;
      }

      const inpDenom = omHmResolveCacheDenom(selDay);
      const cachePct = inpDenom > 0 ? `${Math.min(100, Math.max(0, (selDay.cache / inpDenom) * 100)).toFixed(1)}%` : '0%';
      const statGrid = doc.createElement('div');
      statGrid.className = 'om-hm-detail-grid';
      for (const [k, v] of [
        [copy.detailTotal, omHmShortTok(selDay.total)],
        [copy.detailInput, omHmShortTok(selDay.input)],
        [copy.detailCache, omHmShortTok(selDay.cache)],
        [copy.detailOutput, omHmShortTok(selDay.output)],
        [copy.detailCacheHit, cachePct],
        [copy.detailCost, formatProfileCostDisplay(selDay.costUSD)]
      ]) {
        const box = doc.createElement('div');
        box.className = 'om-hm-detail-stat';
        const kEl = doc.createElement('div');
        kEl.className = 'om-hm-detail-k';
        kEl.textContent = k;
        const vEl = doc.createElement('div');
        vEl.className = 'om-hm-detail-v';
        vEl.textContent = v;
        box.appendChild(kEl);
        box.appendChild(vEl);
        statGrid.appendChild(box);
      }
      detail.appendChild(statGrid);

      const resolveHmModelLabel = (mk, metaObj) => {
        const raw = String(mk || '').trim();
        const cand = String(metaObj?.displayName || metaObj?.label || raw).trim();
        const isUnattr = raw.toLowerCase() === '__unattributed__' || raw.toLowerCase() === 'unattributed' || cand.toLowerCase() === '__unattributed__';
        if (isUnattr) {
          const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
          const tr = g && typeof g.__AG_T_FOR_LANG__ === 'function' ? g.__AG_T_FOR_LANG__(st.lang, 'modelsUsage.unattributed') : '';
          return { label: (tr && tr !== 'modelsUsage.unattributed') ? tr : 'Unattributed', isUnattributed: true };
        }
        return { label: cand || raw, isUnattributed: false };
      };
      const resolveHmUnattributedNote = () => {
        const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
        const tr = g && typeof g.__AG_T_FOR_LANG__ === 'function' ? g.__AG_T_FOR_LANG__(st.lang, 'modelsUsage.unattributedNote') : '';
        return (tr && tr !== 'modelsUsage.unattributedNote')
          ? tr
          : '"Unattributed" means local records contain no model metadata and does not prove requests were routed to another model.';
      };
      const dayModelsObj = norm.dailyModelMap?.[selDay.date] || null;
      const modelEntries = dayModelsObj && typeof dayModelsObj === 'object'
        ? Object.entries(dayModelsObj)
          .map(([mk, rec]) => {
            const meta = norm.modelMetaByKey?.[mk];
            const res = resolveHmModelLabel(mk, meta);
            const tot = Number(rec?.total || 0) || (Number(rec?.input || 0) + Number(rec?.cache || 0) + Number(rec?.output || 0));
            return { label: res.label, isUnattributed: res.isUnattributed, total: tot };
          })
          .filter(m => m.total > 0)
          .sort((a, b) => b.total - a.total)
        : [];

      const mTitle = doc.createElement('div');
      mTitle.className = 'om-hm-detail-k';
      mTitle.textContent = copy.detailModelsTitle;
      detail.appendChild(mTitle);

      if (modelEntries.length) {
        const mList = doc.createElement('div');
        mList.className = 'om-hm-models-list';
        for (const me of modelEntries.slice(0, 8)) {
          const chip = doc.createElement('span');
          chip.className = 'om-hm-model-chip';
          chip.textContent = `${me.label} · ${omHmShortTok(me.total)}`;
          mList.appendChild(chip);
        }
        detail.appendChild(mList);
        if (modelEntries.some(me => me.isUnattributed)) {
          const noteEl = doc.createElement('div');
          noteEl.className = 'om-hm-meta';
          noteEl.setAttribute('data-ag-unattributed-note', '1');
          noteEl.style.marginTop = '4px';
          noteEl.textContent = resolveHmUnattributedNote();
          detail.appendChild(noteEl);
        }
      } else {
        const noM = doc.createElement('div');
        noM.className = 'om-hm-meta';
        noM.textContent = copy.detailNoModels;
        detail.appendChild(noM);
      }
      const history = st.data?.quotaLedger;
      if (st.range === 'day' && (history?.tokenSlots?.[selDay.date] || (history?.loadDay && history.tokenStartDayYmd))) {
        activity?.detail(detail, selDay.date);
      }
      detailSlot.appendChild(detail);
    };

    const syncSelectionInPlace = (nextDate) => {
      st.selectedDate = nextDate || null;
      if (!st.selectedDate) st.cumLinkedDailyDate = null;
      for (const [dk, cEl] of cellByDate.entries()) {
        const active = st.selectedDate === dk;
        cEl.setAttribute('data-selected', active ? 'true' : 'false');
        cEl.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (typeof st.onMonthSelectionChange === 'function') {
        try { st.onMonthSelectionChange(st.selectedDate); } catch { }
      }
      renderDayDetailInPlace();
      if (st.lastRenderSig) {
        const curLight = omHmDetectLightTheme(containerEl, st.opts.theme);
        st.lastRenderSig = buildProfileRenderSig(curLight, resolveEffectiveScale(curLight), resolveStageWidth());
      }
      const detailRec = st.selectedDate
        ? (isQuota ? (qm.getDayRecord(st.selectedDate) || null) : ensureDayRecord(st.selectedDate))
        : null;
      st.opts.onSelectDate?.(st.selectedDate, detailRec);
    };
    st.syncSelectionInPlace = syncSelectionInPlace;

    const stageEl = doc.createElement('div');
    stageEl.className = `om-hm-stage${st.range === 'all' ? ' is-cum-active' : ''}${st.range === 'month' ? ' is-month-active' : ''}${st.range !== 'month' ? ' is-v10-active' : ''}`;
    stageEl.setAttribute('data-om-hm-stage', st.range);
    if (activeSubviewId) stageEl.setAttribute('data-om-v-active-subview', activeSubviewId);

    const hasCustomZeroNow = Boolean(getSlotCustomValue('heatLvl0') || getSlotCustomValue('heatLow'));
    const viewTheme = omHmBuildViewThemeVars(effectiveScale, isLight, hasCustomZeroNow);
    const omHmTr = (key, vars = null, fbEn = '') => {
      const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
      if (g && typeof g.__AG_T_FOR_LANG__ === 'function') {
        const hit = g.__AG_T_FOR_LANG__(st.lang, key, vars);
        if (hit && hit !== key) return hit;
      }
      let out = fbEn || key;
      if (vars && typeof vars === 'object') {
        out = String(out).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
      }
      return omHmIsolateRtl(out, st.lang);
    };
    const omHmDateLocale = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_GET_PANEL_DATE_LOCALE__ === 'function')
      ? globalThis.__AG_GET_PANEL_DATE_LOCALE__(st.lang)
      : (st.lang || 'en-US');
    const omHmFormatMonthShort = (m1To12) => {
      try {
        return new Intl.DateTimeFormat(omHmDateLocale, { month: 'short' }).format(new Date(2024, m1To12 - 1, 15));
      } catch {
        return shortMonthsEn[m1To12 - 1] || String(m1To12);
      }
    };
    const omHmFormatYearMonth = (y, m1To12) => {
      try {
        return omHmIsolateRtl(new Intl.DateTimeFormat(omHmDateLocale, { year: 'numeric', month: 'short' }).format(new Date(y, m1To12 - 1, 15)), st.lang);
      } catch {
        return omHmIsolateRtl(`${omHmFormatMonthShort(m1To12)} ${y}`, st.lang);
      }
    };
    const weekdayShortArr = (() => {
      try {
        const fmt = new Intl.DateTimeFormat(omHmDateLocale, { weekday: 'short' });
        return [0, 1, 2, 3, 4, 5, 6].map((d) => fmt.format(new Date(2024, 0, 1 + d)));
      } catch {
        return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      }
    })();
    const weekdayCharArr = (() => {
      try {
        const fmt = new Intl.DateTimeFormat(omHmDateLocale, { weekday: 'narrow' });
        return [0, 1, 2, 3, 4, 5, 6].map((d) => fmt.format(new Date(2024, 0, 1 + d)));
      } catch {
        return ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
      }
    })();

    const createDetailBanner = ({ title, badge, s1, s2, s3, isLocked, onClear, extraButtons = [] }) => {
      const bar = doc.createElement('div');
      bar.className = 'om-v-banner';
      bar.setAttribute('data-om-v-banner', 'true');
      const main = doc.createElement('div');
      main.className = 'om-v-banner-main';
      const tEl = doc.createElement('span');
      tEl.className = 'om-v-banner-title';
      if (isLocked) {
        const lockWrap = doc.createElement('span');
        lockWrap.setAttribute('aria-hidden', 'true');
        lockWrap.style.display = 'inline-flex';
        lockWrap.style.alignItems = 'center';
        lockWrap.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7.2" width="9" height="6.3" rx="1.4"></rect><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 5.2 0v2.1"></path></svg>';
        tEl.appendChild(lockWrap);
        const txtSpan = doc.createElement('span');
        txtSpan.textContent = title;
        tEl.appendChild(txtSpan);
      } else {
        tEl.textContent = `✦ ${title}`;
      }
      main.appendChild(tEl);
      if (badge) {
        const bEl = doc.createElement('span');
        bEl.className = 'om-v-badge';
        bEl.textContent = badge;
        main.appendChild(bEl);
      }
      if (s1) {
        const e1 = doc.createElement('span');
        e1.className = 'om-v-banner-s1';
        e1.textContent = s1;
        main.appendChild(e1);
      }
      if (s2) {
        const e2 = doc.createElement('span');
        e2.className = 'om-v-banner-sub';
        e2.textContent = s2;
        main.appendChild(e2);
      }
      if (s3) {
        const e3 = doc.createElement('span');
        e3.className = 'om-v-banner-sub';
        e3.textContent = s3;
        main.appendChild(e3);
      }
      bar.appendChild(main);
      if ((isLocked && typeof onClear === 'function') || extraButtons.length > 0) {
        const acts = doc.createElement('div');
        acts.className = 'om-v-banner-actions';
        for (const eb of extraButtons) {
          const b = doc.createElement('button');
          b.type = 'button';
          b.className = 'om-v-mini-btn';
          if (eb.attr) b.setAttribute(eb.attr, 'true');
          b.textContent = eb.label;
          b.addEventListener('click', eb.onClick);
          acts.appendChild(b);
        }
        if (isLocked && typeof onClear === 'function') {
          const clr = doc.createElement('button');
          clr.type = 'button';
          clr.className = 'om-v-mini-btn';
          clr.textContent = omHmTr('hmDyn.unlock', null, 'Unlock');
          clr.addEventListener('click', onClear);
          acts.appendChild(clr);
        }
        bar.appendChild(acts);
      }
      return bar;
    };

    const createPersistentDetailBanner = () => {
      const bar = doc.createElement('div');
      bar.className = 'om-v-banner';
      bar.setAttribute('data-om-v-banner', 'true');
      const main = doc.createElement('div');
      main.className = 'om-v-banner-main';
      const titleWrap = doc.createElement('span');
      titleWrap.className = 'om-v-banner-title';
      const lockWrap = doc.createElement('span');
      lockWrap.setAttribute('aria-hidden', 'true');
      lockWrap.style.display = 'none';
      lockWrap.style.alignItems = 'center';
      lockWrap.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7.2" width="9" height="6.3" rx="1.4"></rect><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 5.2 0v2.1"></path></svg>';
      const titleText = doc.createElement('span');
      titleWrap.appendChild(lockWrap);
      titleWrap.appendChild(titleText);

      const badgeEl = doc.createElement('span');
      badgeEl.className = 'om-v-badge';
      badgeEl.style.display = 'none';
      const s1El = doc.createElement('span');
      s1El.className = 'om-v-banner-s1';
      s1El.style.display = 'none';
      const s2El = doc.createElement('span');
      s2El.className = 'om-v-banner-sub';
      s2El.style.display = 'none';
      const s3El = doc.createElement('span');
      s3El.className = 'om-v-banner-sub';
      s3El.style.display = 'none';

      main.appendChild(titleWrap);
      main.appendChild(badgeEl);
      main.appendChild(s1El);
      main.appendChild(s2El);
      main.appendChild(s3El);
      bar.appendChild(main);

      const actionsEl = doc.createElement('div');
      actionsEl.className = 'om-v-banner-actions';
      actionsEl.style.display = 'none';
      const unlockBtn = doc.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'om-v-mini-btn';
      unlockBtn.textContent = omHmTr('hmDyn.unlock', null, 'Unlock');
      let currentOnClear = null;
      unlockBtn.addEventListener('click', () => {
        if (typeof currentOnClear === 'function') currentOnClear();
      });
      actionsEl.appendChild(unlockBtn);
      bar.appendChild(actionsEl);

      const update = ({ title, badge, s1, s2, s3, isLocked, onClear }) => {
        const locked = Boolean(isLocked);
        lockWrap.style.display = locked ? 'inline-flex' : 'none';
        titleText.textContent = locked ? String(title || '') : `✦ ${String(title || '')}`;
        badgeEl.textContent = badge ? String(badge) : '';
        badgeEl.style.display = badge ? '' : 'none';
        s1El.textContent = s1 ? String(s1) : '';
        s1El.style.display = s1 ? '' : 'none';
        s2El.textContent = s2 ? String(s2) : '';
        s2El.style.display = s2 ? '' : 'none';
        s3El.textContent = s3 ? String(s3) : '';
        s3El.style.display = s3 ? '' : 'none';
        currentOnClear = typeof onClear === 'function' ? onClear : null;
        actionsEl.style.display = (locked && currentOnClear) ? '' : 'none';
      };

      return { el: bar, update };
    };

    const allPositiveInLedger = Object.values(norm.merged).map(r => Number(r?.total || 0)).filter(v => v > 0);
    const isClassicDay = st.range === 'day' && activeSubviewId === 'daily_classic';
    const usesDailyThresholdScale = omHmViewUsesDailyThresholdScale(st.range, activeSubviewId);
    const classicScaleSpec = omHmBuildClassicScaleSpec(allPositiveInLedger, st.heatThresholdConfig);
    st.lastClassicScaleSpec = classicScaleSpec;
    const thresholdSyncHooks = [];
    const activeScaleSpec = isQuota ? qm.scaleSpec : classicScaleSpec;
    st.lastQuotaScaleSpec = isQuota ? qm.scaleSpec : null;
    const quotaThresholdSyncHooks = [];
    const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    let summaryDateKeys = [];

    if (st.range === 'day' && isSlotsLine) {
      const lineSpan = activity.nav().activityChart?.lineMode === 'trend'
        ? (activity.nav().activityChart?.dayCount || 7)
        : 7;
      summaryDateKeys = Array.from({ length: lineSpan }, (_, i) => omHmFormatYmd(omHmAddDays(win.today, i + 1 - lineSpan)));
      activity.drawLines(stageEl, win, isLight);
    } else if (st.range === 'day') {
      const winDatesAll = [];
      for (let i = 0; i < win.totalDays; i++) {
        const d = omHmAddDays(win.winStart, i);
        const k = omHmFormatYmd(d);
        winDatesAll.push(k);
        summaryDateKeys.push(k);
      }

      const firstDt = omHmParseYmd(win.firstStr || omHmFormatYmd(win.winStart)) || win.winStart;
      const spanStartDt = isQuota && firstDt < win.winStart ? win.winStart : firstDt;
      const spanEndDt = win.activeEnd;
      const effSpanStart = spanStartDt.getTime() > spanEndDt.getTime() ? spanEndDt : spanStartDt;
      const spanDays = [];
      let peakDayObj = null;
      let spanTotalTok = 0;
      let spanRunningCum = 0;
      const spanLen = Math.min(366, Math.max(1, omHmDiffCalendarDays(effSpanStart, spanEndDt) + 1));
      const actualSpanStart = spanLen >= 366 ? omHmAddDays(spanEndDt, -365) : effSpanStart;
      for (let i = 0; i < spanLen; i++) {
        const dt = omHmAddDays(actualSpanStart, i);
        const dk = omHmFormatYmd(dt);
        const rec = ensureDayRecord(dk);
        const isFuture = dk > win.todayKey;
        const observed = isQuota ? (!isFuture && qm.isObserved(dk)) : !isFuture;
        const val = isQuota ? (observed ? qm.getDayValue(dk) : 0) : rec.total;
        const meta = isQuota ? qm.getDayMeta(dk) : null;
        if (observed) {
          spanRunningCum += val;
          spanTotalTok += val;
        }
        const baseLv = observed ? activeScaleSpec.resolveLevel(val) : 0;
        const item = {
          date: dt,
          key: dk,
          shortStr: omHmFormatShortDot(dk),
          month: dt.getMonth() + 1,
          day: dt.getDate(),
          isoWeekday: omHmGetIsoWeekday(dt),
          rec,
          val,
          observed,
          meta,
          baseLevel: baseLv,
          cumTokens: spanRunningCum,
          isFuture,
          isToday: dk === win.todayKey,
          isInActiveSpan: true
        };
        spanDays.push(item);
        if (observed && val > 0 && (!peakDayObj || val > peakDayObj.val)) {
          peakDayObj = item;
        }
      }
      const peakKey = peakDayObj ? peakDayObj.key : '';
      const peakTokens = peakDayObj ? peakDayObj.val : 1;
      const observedSpanDays = isQuota ? spanDays.filter(d => d.observed) : spanDays;
      const activeSpanCount = observedSpanDays.filter(d => d.val > 0).length;
      const zeroSpanDays = observedSpanDays.filter(d => !d.isFuture && d.val === 0);
      const activeRatePct = observedSpanDays.length > 0 ? ((activeSpanCount / observedSpanDays.length) * 100).toFixed(1) : '0.0';

      const formatDayHover = (dk) => {
        if (isQuota) {
          if (dk > win.todayKey) return `${dk} · ${copy.futureTip}`;
          const meta = qm.getDayMeta(dk);
          if (!meta.observed) return `${dk} · ${qm.label('missing')}`;
          return `${dk} · ${qm.formatAnnotated(qm.getDayValue(dk), meta)}`;
        }
        const d = ensureDayRecord(dk);
        return `${d.date} · ${omHmShortTok(d.total)} tok · ${formatProfileCostDisplay(d.costUSD)}`;
      };

      if (activeSubviewId === 'daily_classic') {
        const dailyShell = doc.createElement('div');
        dailyShell.className = 'om-hm-daily-shell';
        dailyShell.setAttribute('data-om-v-daily-classic', 'true');
        const colCount = Math.max(1, Number(win.colCount) || Math.ceil((Number(win.totalDays) || 364) / 7));
        const colsBox = doc.createElement('div');
        colsBox.className = 'om-hm-grid-cols';
        colsBox.setAttribute('data-om-hm-grid', 'true');
        colsBox.setAttribute('data-col-count', String(colCount));
        const monthsBox = doc.createElement('div');
        monthsBox.className = 'om-hm-months';
        const tipEl = doc.createElement('div');
        tipEl.className = 'om-hm-tooltip';
        tipEl.setAttribute('data-om-hm-tooltip', 'true');
        tipEl.setAttribute('role', 'tooltip');
        tipEl.hidden = true;

        const list = [];
        for (let i = 0; i < colCount * 7; i++) {
          const d = omHmAddDays(win.winStart, i);
          const key = omHmFormatYmd(d);
          const isOutsideYear = Boolean(win.calendarYear && ((win.yearStartKey && key < win.yearStartKey) || (win.yearEndKey && key > win.yearEndKey)));
          const isFuture = key > win.todayKey;
          const rec = isOutsideYear
            ? { date: key, total: 0, input: 0, freshInput: 0, cacheWrite: 0, cache: 0, output: 0, costUSD: 0, calls: 0, sessions: 0 }
            : ensureDayRecord(key);
          const observed = isOutsideYear ? false : (isQuota ? (!isFuture && qm.isObserved(key)) : !isFuture);
          const val = isOutsideYear ? 0 : (isQuota ? (observed ? qm.getDayValue(key) : 0) : rec.total);
          const meta = (!isOutsideYear && isQuota) ? qm.getDayMeta(key) : null;
          const isUnactivated = !isOutsideYear && !isQuota && !isFuture && rec.total === 0 && Boolean(win.firstStr && key < win.firstStr);
          list.push({ date: d, key, rec, val, observed, meta, isFuture, isToday: key === win.todayKey, isUnactivated, isOutsideYear });
        }

        if (st.selectedDate && !list.some(x => x.key === st.selectedDate)) {
          st.selectedDate = null;
          st.opts.onSelectDate?.(null, null);
        }

        const rawMonthStarts = [];
        let lastM = -1;
        const rovingEntries = [];
        const resolveHmCellTarget = (ev) => {
          const tEl = ev?.target;
          if (!tEl) return null;
          if (tEl.getAttribute?.('data-om-hm-cell') === 'true') return tEl;
          return tEl.closest?.('[data-om-hm-cell="true"]') || null;
        };
        const onClassicDelegatedClick = (ev) => {
          if (ev && ev.__omHmCellHandled) return;
          const targetCell = resolveHmCellTarget(ev);
          if (!targetCell || targetCell.disabled) return;
          const dk = targetCell.getAttribute('data-date');
          if (!dk) return;
          if (ev) ev.__omHmCellHandled = true;
          syncSelectionInPlace(st.selectedDate === dk ? null : dk);
        };

        for (let c = 0; c < colCount; c++) {
          const col = doc.createElement('div');
          col.className = 'om-hm-week-col';
          col.setAttribute('data-week-col', String(c));
          const slice = list.slice(c * 7, (c + 1) * 7);
          const monthAnchorItem = win.calendarYear
            ? (slice.find(x => !x.isOutsideYear && x.date.getDate() === 1) || slice.find(x => !x.isOutsideYear) || slice[0])
            : slice[0];
          const mNum = monthAnchorItem.date.getMonth() + 1;
          if (mNum !== lastM) {
            rawMonthStarts.push({ month: mNum, colIdx: c });
            lastM = mNum;
          }

          for (let rIdx = 0; rIdx < 7; rIdx++) {
            const item = slice[rIdx];
            const lvl = item.observed ? activeScaleSpec.resolveLevel(item.val) : 0;
            const isSel = st.selectedDate === item.key;
            const isLinked = Boolean(st.cumLinkedDailyDate && item.key === st.cumLinkedDailyDate);
            const isUnobs = !item.isOutsideYear && isQuota && !item.isFuture && !item.observed;
            const cell = doc.createElement('button');
            cell.type = 'button';
            cell.className = `om-hm-cell${item.isOutsideYear ? ' is-outside-year' : ''}${item.isFuture ? ' is-future' : ''}${isUnobs ? ' is-unobserved' : ''}${item.isUnactivated ? ' is-unactivated' : ''}${item.isToday ? ' is-today' : ''}${isLinked ? ' is-cum-linked' : ''}`;
            cell.setAttribute('data-om-hm-cell', 'true');
            cell.setAttribute('data-date', item.key);
            cell.setAttribute('data-col', String(c));
            cell.setAttribute('data-row', String(rIdx));
            if (item.isOutsideYear) cell.setAttribute('data-outside-year', 'true');
            cell.setAttribute('data-level', String(lvl));
            cell.setAttribute('data-tokens', String(isQuota ? item.val : item.rec.total));
            cell.setAttribute('data-selected', isSel ? 'true' : 'false');
            cell.setAttribute('data-has-data', item.observed && item.val > 0 ? 'true' : 'false');
            cell.setAttribute('aria-pressed', isSel ? 'true' : 'false');
            const statusSuffix = item.isToday ? copy.todayBadge : (item.key === win.firstStr ? copy.firstUseBadge : '');
            if (isQuota) {
              qm.decorateDayCell(cell, item, copy, statusSuffix, 'classic');
              cell.addEventListener('click', onClassicDelegatedClick);
            } else {
              cell.title = item.rec.total > 0
                ? `${item.key}${statusSuffix} · ${omHmShortTok(item.rec.total)} Tokens · ${formatProfileCostDisplay(item.rec.costUSD)}`
                : `${item.key}${statusSuffix} · ${item.isFuture ? copy.futureTip : (item.isUnactivated ? copy.unactivatedTip : '0 Tokens')}`;
            }
            cell.setAttribute('data-heat-color', effectiveScale[lvl] || '');
            cellByDate.set(item.key, cell);
            rovingEntries.push({ key: item.key, cell });
            col.appendChild(cell);
          }
          colsBox.appendChild(col);
        }

        if (isQuota) qm.bindRovingGrid(rovingEntries, 'daily_classic');

        const monthMarkers = omHmSelectSafeMonthMarkers(rawMonthStarts, {
          colCount,
          colPitchPx: 14,
          fontSizePx: 10.5,
          minColGap: 3,
          minGapPx: 6,
          formatLabel: omHmFormatMonthShort
        });

        monthMarkers.forEach(mm => {
          const lbl = doc.createElement('span');
          lbl.className = 'om-hm-month-item';
          lbl.style.left = `${mm.colIdx * 14}px`;
          lbl.setAttribute('data-month-col', String(mm.colIdx));
          lbl.setAttribute('data-est-width', String(mm.widthPx));
          lbl.textContent = mm.text;
          monthsBox.appendChild(lbl);
        });

        colsBox.addEventListener('click', onClassicDelegatedClick);
        let lastClassicHoverKey = null;
        const gridTotalPx = colCount * 14;
        const updateHovered = (ev) => {
          const targetCell = resolveHmCellTarget(ev);
          if (!targetCell) return;
          const dk = targetCell.getAttribute('data-date');
          if (!dk || dk === lastClassicHoverKey) return;
          lastClassicHoverKey = dk;
          const hoverMsg = formatDayHover(dk);
          hoverBar.textContent = hoverMsg;
          tipEl.textContent = hoverMsg;
          tipEl.hidden = false;
          const cIdx = Number(targetCell.getAttribute('data-col')) || 0;
          const rIdx = Number(targetCell.getAttribute('data-row')) || 0;
          const estTipW = omHmEstimateMonthWidthPx(hoverMsg, 10.5) + 16;
          const rawX = cIdx * 14 + 5 - estTipW / 2;
          const clampedX = Math.max(0, Math.min(Math.max(0, gridTotalPx - estTipW), Math.round(rawX)));
          const rawY = rIdx <= 2 ? (rIdx * 14 + 16) : Math.max(0, rIdx * 14 - 28);
          tipEl.style.transform = `translate3d(${clampedX}px, ${Math.round(rawY)}px, 0)`;
        };
        const resetHovered = () => {
          lastClassicHoverKey = null;
          hoverBar.textContent = copy.hoverHint;
          tipEl.hidden = true;
        };
        colsBox.addEventListener('mouseover', updateHovered);
        colsBox.addEventListener('focusin', updateHovered);
        colsBox.addEventListener('mouseleave', resetHovered);
        colsBox.addEventListener('focusout', resetHovered);

        dailyShell.appendChild(colsBox);
        dailyShell.appendChild(monthsBox);
        dailyShell.appendChild(tipEl);
        stageEl.setAttribute('data-om-v-classic-scroll', 'true');
        stageEl.appendChild(dailyShell);
        thresholdSyncHooks.push((nextSpec, currentScale) => {
          for (const [dk, cellNode] of cellByDate.entries()) {
            if (!cellNode) continue;
            const rec = ensureDayRecord(dk);
            const isFut = dk > win.todayKey;
            const nextLvl = isFut ? 0 : nextSpec.resolveLevel(rec.total);
            cellNode.setAttribute('data-level', String(nextLvl));
            cellNode.setAttribute('data-heat-color', currentScale[nextLvl] || '');
          }
        });
        renderDayDetailInPlace();
      } else if (activeSubviewId === 'daily_2') {
        const endMonthAnchor = new Date(win.activeEnd.getFullYear(), win.activeEnd.getMonth(), 1);
        const months4 = [];
        let max4Tok = 0;
        let peakMonthIdx = -1;
        const rovingEntries = [];
        for (let offset = -3; offset <= 0; offset++) {
          const mStart = new Date(endMonthAnchor.getFullYear(), endMonthAnchor.getMonth() + offset, 1);
          const y = mStart.getFullYear();
          const m = mStart.getMonth();
          const ymStr = `${y}-${String(m + 1).padStart(2, '0')}`;
          const daysInM = new Date(y, m + 1, 0).getDate();
          const mDays = [];
          let mTok = 0;
          let mCost = 0;
          let mAct = 0;
          let mObs = 0;
          let mHasEst = false;
          let mHasReset = false;
          for (let d = 1; d <= daysInM; d++) {
            const dt = new Date(y, m, d);
            const dk = omHmFormatYmd(dt);
            const rec = ensureDayRecord(dk);
            const isFut = dk > win.todayKey;
            const observed = isQuota ? (!isFut && qm.isObserved(dk)) : !isFut;
            const val = isQuota ? (observed ? qm.getDayValue(dk) : 0) : rec.total;
            const meta = isQuota ? qm.getDayMeta(dk) : null;
            if (observed) {
              mObs += 1;
              if (meta?.estimated) mHasEst = true;
              if (meta?.resetCrossed) mHasReset = true;
            }
            if (!isFut && observed && val > 0) {
              mTok += val;
              mCost += rec.costUSD;
              mAct += 1;
            }
            const baseLv = observed ? activeScaleSpec.resolveLevel(val) : 0;
            mDays.push({
              date: dt,
              key: dk,
              day: d,
              isoWeekday: omHmGetIsoWeekday(dt),
              rec,
              val,
              observed,
              meta,
              baseLevel: baseLv,
              isFuture: isFut,
              isToday: dk === win.todayKey,
              isPeak: Boolean(peakKey && dk === peakKey)
            });
          }
          if (mTok > max4Tok) {
            max4Tok = mTok;
            peakMonthIdx = months4.length;
          }
          months4.push({ y, m: m + 1, ymStr, daysCount: daysInM, days: mDays, total: mTok, costUSD: mCost, activeCount: mAct, observedCount: mObs, hasEstimated: mHasEst, hasReset: mHasReset });
        }

        const gridEl = doc.createElement('div');
        gridEl.className = 'om-v-d2-grid';
        gridEl.setAttribute('data-om-hm-grid', 'true');
        gridEl.setAttribute('data-om-v-daily-bento', 'true');
        gridEl.setAttribute('data-stage-bp', stageW < 460 ? 'narrow' : (stageW < 560 ? 'compact' : 'wide'));

        const bannerSlot = doc.createElement('div');
        const d2Banner = createPersistentDetailBanner();
        bannerSlot.appendChild(d2Banner.el);
        const focusKeyInit = st.selectedDate || peakKey || win.todayKey;
        const renderD2Banner = (dk) => {
          const dt = omHmParseYmd(dk) || win.today;
          const wdText = weekdayShortArr[omHmGetIsoWeekday(dt) - 1] || '';
          const isFut = dk > win.todayKey;
          if (isQuota) {
            d2Banner.update(qm.buildDayBannerProps(dk, {
              copy, tr: omHmTr, peakKey, spanTotalTok, isFut, isD2: true, wdText,
              isLocked: Boolean(st.selectedDate),
              onClear: st.selectedDate ? () => syncSelectionInPlace(null) : null
            }));
            return;
          }
          const rec = ensureDayRecord(dk);
          const badge = (peakKey && dk === peakKey)
            ? omHmTr('hmDyn.peakSummary', { date: dk, val: omHmShortTok(rec.total) }, `Peak ${omHmShortTok(rec.total)}`)
            : (isFut ? copy.futureTip : (rec.total === 0 ? omHmTr('hmDyn.zeroCellShort', null, 'Zero usage') : (copy.activeDaysLabel || omHmTr('hmDyn.activeShort', null, 'Active'))));
          d2Banner.update({
            title: `${dk} (${wdText})`,
            badge,
            s1: `${copy.detailTotal}: ${omHmShortTok(rec.total)}`,
            s2: `${copy.detailCost}: ${omHmFormatUsd(rec.costUSD)}`,
            s3: spanTotalTok > 0 && rec.total > 0 ? `${copy.cumShareLbl} ${((rec.total / spanTotalTok) * 100).toFixed(1)}%` : '',
            isLocked: Boolean(st.selectedDate),
            onClear: st.selectedDate ? () => syncSelectionInPlace(null) : null
          });
        };

        let pendingD2Hover = null;
        const cancelPendingD2Hover = () => {
          pendingD2Hover = null;
          if (st.hoverRafId !== null) {
            cancelFrame(st.hoverRafId);
            st.hoverRafId = null;
          }
        };
        const flushD2HoverFrame = () => {
          st.hoverRafId = null;
          if (st.disposed || !pendingD2Hover) return;
          const job = pendingD2Hover;
          pendingD2Hover = null;
          if (job.type === 'leave') {
            hoverBar.textContent = copy.hoverHint;
            renderD2Banner(st.selectedDate || peakKey || win.todayKey);
            return;
          }
          hoverBar.textContent = formatDayHover(job.dk);
          renderD2Banner(job.dk);
        };
        const scheduleD2Hover = (job) => {
          pendingD2Hover = job;
          if (st.hoverRafId !== null) return;
          st.hoverRafId = scheduleFrame(flushD2HoverFrame);
        };

        months4.forEach((mObj, mIdx) => {
          const card = doc.createElement('div');
          card.className = 'om-v-d2-card';
          const top = doc.createElement('div');
          const cHdr = doc.createElement('div');
          cHdr.className = 'om-v-d2-card-hdr';
          const titleL = doc.createElement('div');
          titleL.style.cssText = 'display:flex;align-items:center;gap:5px;min-width:0;';
          const mTitle = doc.createElement('span');
          mTitle.style.cssText = 'font-size:12px;font-weight:500;color:var(--om-hm-text);white-space:nowrap;';
          mTitle.textContent = omHmFormatYearMonth(mObj.y, mObj.m);
          titleL.appendChild(mTitle);
          if (mIdx === peakMonthIdx && mObj.total > 0) {
            const pb = doc.createElement('span');
            pb.className = 'om-v-badge';
            pb.textContent = omHmTr('hmDyn.peak', null, 'Peak');
            titleL.appendChild(pb);
          }
          const mVal = doc.createElement('span');
          mVal.style.cssText = `font-size:11.5px;font-weight:450;font-variant-numeric:tabular-nums;color:${mObj.total > 0 ? 'var(--om-v-accent)' : 'var(--om-hm-muted)'};`;
          if (isQuota) {
            mVal.setAttribute('data-qa-month-total', mObj.ymStr);
            mVal.textContent = mObj.observedCount > 0
              ? qm.formatTotal(mObj.total, mObj.hasEstimated, true)
              : '—';
          } else {
            mVal.textContent = mObj.total > 0 ? omHmShortTok(mObj.total) : omHmTr('hmDyn.unused', null, 'Unused');
          }
          cHdr.appendChild(titleL);
          cHdr.appendChild(mVal);
          top.appendChild(cHdr);

          const wkRow = doc.createElement('div');
          wkRow.className = 'om-v-d2-wkhdr';
          for (const ch of weekdayCharArr) {
            const s = doc.createElement('span');
            s.textContent = ch;
            wkRow.appendChild(s);
          }
          top.appendChild(wkRow);

          const daysGrid = doc.createElement('div');
          daysGrid.className = 'om-v-d2-days';
          const blanks = mObj.days[0].isoWeekday - 1;
          for (let b = 0; b < blanks; b++) {
            const sp = doc.createElement('div');
            daysGrid.appendChild(sp);
          }
          for (const cellItem of mObj.days) {
            const isSel = st.selectedDate === cellItem.key;
            const isUnobs = isQuota && !cellItem.isFuture && !cellItem.observed;
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = `om-v-d2-day${cellItem.isFuture ? ' is-future' : (isUnobs ? ' is-unobserved' : (cellItem.val > 0 ? ' is-active-day' : ' is-unused'))}${isSel ? ' is-selected' : ''}`;
            btn.setAttribute('data-om-hm-cell', 'true');
            btn.setAttribute('data-date', cellItem.key);
            btn.setAttribute('data-level', String(cellItem.baseLevel));
            btn.setAttribute('data-tokens', String(isQuota ? cellItem.val : cellItem.rec.total));
            btn.setAttribute('data-selected', isSel ? 'true' : 'false');
            btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
            btn.setAttribute('data-heat-color', effectiveScale[cellItem.baseLevel] || '');
            if (isQuota) {
              qm.decorateDayCell(btn, cellItem, copy, '', 'd2');
            } else {
              btn.title = `${cellItem.key} · ${cellItem.isFuture ? copy.futureTip : `${omHmShortTok(cellItem.rec.total)} Tokens · ${omHmFormatUsd(cellItem.rec.costUSD)}`}`;
              if (!cellItem.isFuture && cellItem.rec.total > 0) {
                btn.style.backgroundColor = `var(--om-hm-lvl-${cellItem.baseLevel})`;
              }
            }
            const numSpan = doc.createElement('span');
            numSpan.textContent = String(cellItem.day);
            btn.appendChild(numSpan);
            if (cellItem.isPeak) {
              const pd = doc.createElement('span');
              pd.className = 'om-v-d2-peak-dot';
              btn.appendChild(pd);
            }
            btn.addEventListener('mouseenter', () => {
              scheduleD2Hover({ type: 'hover', dk: cellItem.key });
            });
            btn.addEventListener('focus', () => {
              scheduleD2Hover({ type: 'hover', dk: cellItem.key });
            });
            btn.addEventListener('mouseleave', () => {
              scheduleD2Hover({ type: 'leave' });
            });
            btn.addEventListener('click', (ev) => {
              if (btn.disabled) return;
              if (ev) ev.__omHmCellHandled = true;
              cancelPendingD2Hover();
              const next = st.selectedDate === cellItem.key ? null : cellItem.key;
              syncSelectionInPlace(next);
              renderD2Banner(next || peakKey || win.todayKey);
            });
            cellByDate.set(cellItem.key, btn);
            rovingEntries.push({ key: cellItem.key, cell: btn });
            daysGrid.appendChild(btn);
          }
          top.appendChild(daysGrid);

          const footRow = doc.createElement('div');
          footRow.className = 'om-v-d2-foot';
          const fL = doc.createElement('span');
          fL.textContent = isQuota
            ? (mObj.observedCount ? omHmTr('hmDyn.activeRatio', { active: mObj.activeCount, total: mObj.observedCount }, `Active ${mObj.activeCount}/${mObj.observedCount}d`) : '—')
            : omHmTr('hmDyn.activeRatio', { active: mObj.activeCount, total: mObj.daysCount }, `Active ${mObj.activeCount}/${mObj.daysCount}d`);
          const fR = doc.createElement('span');
          fR.textContent = isQuota
            ? (mObj.observedCount > 0 ? `${qm.formatCompact(mObj.total / mObj.observedCount)}/d${mObj.hasReset ? ' · ' + qm.label('reset') : ''}` : '—')
            : omHmFormatUsd(mObj.costUSD);
          footRow.appendChild(fL);
          footRow.appendChild(fR);

          card.appendChild(top);
          card.appendChild(footRow);
          gridEl.appendChild(card);
        });

        if (isQuota) qm.bindRovingGrid(rovingEntries, 'daily_2');

        stageEl.appendChild(gridEl);
        renderD2Banner(focusKeyInit);
        stageEl.appendChild(bannerSlot);
        thresholdSyncHooks.push((nextSpec, currentScale) => {
          for (const [dk, btnEl] of cellByDate.entries()) {
            if (!btnEl) continue;
            const rec = ensureDayRecord(dk);
            const isFut = dk > win.todayKey;
            const nextLvl = isFut ? 0 : nextSpec.resolveLevel(rec.total);
            btnEl.setAttribute('data-level', String(nextLvl));
            btnEl.setAttribute('data-heat-color', currentScale[nextLvl] || '');
            if (!isFut && rec.total > 0) {
              btnEl.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
            }
          }
        });
        renderDayDetailInPlace();
      } else {
        const topBar = doc.createElement('div');
        topBar.className = 'om-v-topbar';
        const tbLeft = doc.createElement('div');
        tbLeft.className = 'om-v-topbar-left';
        const rateBadge = doc.createElement('span');
        rateBadge.className = 'om-v-badge';
        rateBadge.setAttribute('data-om-v-active-rate', activeRatePct);
        rateBadge.textContent = isQuota && !observedSpanDays.length ? qm.label('missing')
          : omHmIsolateRtl(`${activeRatePct}% (${omHmTr('hmDyn.activeRatio', { active: activeSpanCount, total: observedSpanDays.length }, `${activeSpanCount}/${observedSpanDays.length}d`)})`, st.lang);
        tbLeft.appendChild(rateBadge);
        const subHint = doc.createElement('span');
        if (zeroSpanDays.length > 0) {
          const sampleZero = zeroSpanDays[0].shortStr;
          subHint.textContent = omHmIsolateRtl(`${omHmTr('hmDyn.zeroPastDays', { n: zeroSpanDays.length }, `Zero past days: ${zeroSpanDays.length}`)} (${sampleZero})`, st.lang);
        } else if (peakDayObj) {
          const pkDisp = isQuota ? qm.formatShort(peakDayObj.val) : omHmShortTok(peakDayObj.rec.total);
          subHint.textContent = omHmTr('hmDyn.peakSummary', { date: peakDayObj.shortStr, val: pkDisp }, `Peak ${peakDayObj.shortStr} · ${pkDisp}`);
        }
        tbLeft.appendChild(subHint);
        topBar.appendChild(tbLeft);
        stageEl.appendChild(topBar);

        const colCount = 19;
        const endWeekMonday = omHmGetMondayOfWeek(win.activeEnd);
        const gridStartMonday = omHmAddDays(endWeekMonday, -(colCount - 1) * 7);
        const cols = [];
        const d1RawMonthStarts = [];
        let lastM = -1;
        for (let w = 0; w < colCount; w++) {
          const cells = [];
          for (let r = 0; r < 7; r++) {
            const dt = omHmAddDays(gridStartMonday, w * 7 + r);
            const dk = omHmFormatYmd(dt);
            const rec = ensureDayRecord(dk);
            const isFut = dk > win.todayKey;
            const observed = isQuota ? (!isFut && qm.isObserved(dk)) : !isFut;
            const val = isQuota ? (observed ? qm.getDayValue(dk) : 0) : rec.total;
            const meta = isQuota ? qm.getDayMeta(dk) : null;
            const isInSpan = Boolean(win.firstStr && dk >= win.firstStr && dk <= win.todayKey);
            const mNum = dt.getMonth() + 1;
            const dayNum = dt.getDate();
            if ((dayNum <= 7 && mNum !== lastM) || (w === 0 && r === 0)) {
              if (d1RawMonthStarts.length && d1RawMonthStarts[d1RawMonthStarts.length - 1].colIdx === w) {
                d1RawMonthStarts[d1RawMonthStarts.length - 1].month = mNum;
              } else {
                d1RawMonthStarts.push({ month: mNum, colIdx: w });
              }
              lastM = mNum;
            }
            const baseLv = observed ? activeScaleSpec.resolveLevel(val) : 0;
            cells.push({
              date: dt,
              key: dk,
              rec,
              val,
              observed,
              meta,
              isFuture: isFut,
              isToday: dk === win.todayKey,
              isInActiveSpan: isInSpan,
              isPeak: Boolean(peakKey && dk === peakKey),
              baseLevel: baseLv
            });
          }
          cols.push({ w, mTag: '', cells });
        }
        const d1ColPitchPx = Math.max(12, Math.floor((Math.max(320, stageW) - 52) / colCount));
        const d1SafeMarkers = omHmSelectSafeMonthMarkers(d1RawMonthStarts, {
          colCount,
          colPitchPx: d1ColPitchPx,
          fontSizePx: 10,
          minColGap: d1ColPitchPx >= 26 ? 2 : 3,
          minGapPx: 6,
          formatLabel: omHmFormatMonthShort
        });
        for (const mm of d1SafeMarkers) {
          if (cols[mm.colIdx]) {
            cols[mm.colIdx].mTag = mm.text;
            cols[mm.colIdx].mWidthPx = mm.widthPx;
          }
        }

        const panel = doc.createElement('div');
        panel.className = 'om-v-panel';
        const bodyRow = doc.createElement('div');
        bodyRow.className = 'om-v-d1-body';

        const wkCol = doc.createElement('div');
        wkCol.className = 'om-v-d1-weekdays';
        for (const wd of weekdayShortArr) {
          const sp = doc.createElement('span');
          sp.textContent = wd;
          wkCol.appendChild(sp);
        }
        bodyRow.appendChild(wkCol);

        const gridArea = doc.createElement('div');
        gridArea.className = 'om-v-d1-grid-area';

        const monthsRow = doc.createElement('div');
        monthsRow.className = 'om-v-d1-months';
        monthsRow.style.gridTemplateColumns = `repeat(${colCount}, minmax(0, 1fr))`;
        for (const c of cols) {
          const mEl = doc.createElement('div');
          mEl.className = 'om-v-d1-month-cell';
          if (c.mTag) {
            mEl.setAttribute('data-month-col', String(c.w));
            mEl.setAttribute('data-est-width', String(c.mWidthPx || 0));
          }
          mEl.textContent = c.mTag;
          monthsRow.appendChild(mEl);
        }
        gridArea.appendChild(monthsRow);

        const colsBox = doc.createElement('div');
        colsBox.className = `om-v-d1-cols${stageW < 460 ? ' is-full' : ''}`;
        colsBox.style.gridTemplateColumns = `repeat(${colCount}, minmax(0, 1fr))`;
        colsBox.setAttribute('data-om-hm-grid', 'true');
        colsBox.setAttribute('data-col-count', String(colCount));
        colsBox.setAttribute('data-stage-bp', stageW < 460 ? 'narrow' : (stageW < 560 ? 'compact' : 'wide'));

        const bannerSlot = doc.createElement('div');
        const d1Banner = createPersistentDetailBanner();
        bannerSlot.appendChild(d1Banner.el);
        const microBarMap = new Map();
        const spanLookup = new Map(spanDays.map(x => [x.key, x]));
        let activeMicroFocusDate = st.selectedDate || peakKey || win.todayKey;

        const applySingleMicroBarColor = (dk, isFocused, activeSpec) => {
          const barEl = microBarMap.get(dk);
          const spItem = spanLookup.get(dk);
          if (!barEl || !spItem || !spItem.observed || spItem.val <= 0) return;
          const curLvl = isQuota ? spItem.baseLevel : activeSpec.resolveLevel(spItem.rec.total);
          barEl.style.backgroundColor = isFocused ? 'var(--om-v-peak)' : `var(--om-hm-lvl-${curLvl})`;
        };

        const syncMicroHighlight = (focusDate, forceAll = false) => {
          const prevDate = activeMicroFocusDate;
          if (!forceAll && focusDate === prevDate) return;
          activeMicroFocusDate = focusDate;
          const activeSpec = st.lastClassicScaleSpec || classicScaleSpec;
          if (!forceAll) {
            if (prevDate) applySingleMicroBarColor(prevDate, false, activeSpec);
            if (focusDate) applySingleMicroBarColor(focusDate, true, activeSpec);
            return;
          }
          for (const dk of microBarMap.keys()) {
            applySingleMicroBarColor(dk, dk === focusDate, activeSpec);
          }
        };

        const renderD1Banner = (focusDate, isHoverPreview) => {
          const dk = focusDate || st.selectedDate || peakKey || win.todayKey;
          const spItem = spanLookup.get(dk);
          const isFut = dk > win.todayKey;
          if (isQuota) {
            d1Banner.update(qm.buildDayBannerProps(dk, {
              copy, tr: omHmTr, peakKey, spanTotalTok, isFut, isD2: false, spItem,
              isLocked: Boolean(st.selectedDate && !isHoverPreview),
              onClear: (st.selectedDate && !isHoverPreview) ? () => {
                syncSelectionInPlace(null);
                syncMicroHighlight(peakKey || win.todayKey);
                renderD1Banner(null, false);
              } : null
            }));
            return;
          }
          const rec = ensureDayRecord(dk);
          const curLvl = isFut ? 0 : (st.lastClassicScaleSpec || classicScaleSpec).resolveLevel(rec.total);
          const badge = (peakKey && dk === peakKey)
            ? omHmTr('hmDyn.peakDay', null, 'Peak Day')
            : (isFut ? copy.futureTip : (rec.total === 0 ? omHmTr('hmDyn.zeroUsage', null, 'Zero Usage') : `${omHmTr('hmDyn.activeShort', null, 'Active')} · L${curLvl}`));
          const s3Text = spItem && spanTotalTok > 0
            ? omHmIsolateRtl(`${((rec.total / spanTotalTok) * 100).toFixed(1)}% · ${copy.cumTotalLbl} ${omHmShortTok(spItem.cumTokens)}`, st.lang)
            : omHmTr('hmDyn.noRecords', null, 'No records in active span');
          d1Banner.update({
            title: dk,
            badge,
            s1: `${copy.detailTotal}: ${omHmShortTok(rec.total)}`,
            s2: `${copy.detailCost}: ${omHmFormatUsd(rec.costUSD)}`,
            s3: s3Text,
            isLocked: Boolean(st.selectedDate && !isHoverPreview),
            onClear: (st.selectedDate && !isHoverPreview) ? () => {
              syncSelectionInPlace(null);
              syncMicroHighlight(peakKey || win.todayKey);
              renderD1Banner(null, false);
            } : null
          });
        };

        let lastD1HoverKey = null;
        let pendingD1Hover = null;
        const cancelPendingD1Hover = () => {
          pendingD1Hover = null;
          if (st.hoverRafId !== null) {
            cancelFrame(st.hoverRafId);
            st.hoverRafId = null;
          }
        };
        const flushD1HoverFrame = () => {
          st.hoverRafId = null;
          if (st.disposed || !pendingD1Hover) return;
          const job = pendingD1Hover;
          pendingD1Hover = null;
          if (job.type === 'leave') {
            lastD1HoverKey = null;
            hoverBar.textContent = copy.hoverHint;
            syncMicroHighlight(st.selectedDate || peakKey || win.todayKey);
            renderD1Banner(null, false);
            return;
          }
          const dk = job.dk;
          if (!dk || dk === lastD1HoverKey) return;
          lastD1HoverKey = dk;
          hoverBar.textContent = formatDayHover(dk);
          syncMicroHighlight(dk);
          renderD1Banner(dk, true);
        };
        const scheduleD1Hover = (job) => {
          pendingD1Hover = job;
          if (st.hoverRafId !== null) return;
          st.hoverRafId = scheduleFrame(flushD1HoverFrame);
        };

        const resolveD1CellTarget = (ev) => {
          const tEl = ev?.target;
          if (!tEl) return null;
          if (tEl.getAttribute?.('data-om-hm-cell') === 'true') return tEl;
          return tEl.closest?.('[data-om-hm-cell="true"]') || null;
        };
        const onD1DelegatedClick = (ev) => {
          if (ev && ev.__omHmCellHandled) return;
          const targetCell = resolveD1CellTarget(ev);
          if (!targetCell || targetCell.disabled) return;
          const dk = targetCell.getAttribute('data-date');
          if (!dk) return;
          if (ev) ev.__omHmCellHandled = true;
          cancelPendingD1Hover();
          lastD1HoverKey = null;
          const next = st.selectedDate === dk ? null : dk;
          syncSelectionInPlace(next);
          syncMicroHighlight(next || peakKey || win.todayKey);
          renderD1Banner(next, false);
        };

        const rovingEntries = [];
        for (const c of cols) {
          const colEl = doc.createElement('div');
          colEl.className = 'om-v-d1-col';
          for (const cellItem of c.cells) {
            const isSel = st.selectedDate === cellItem.key;
            const isUnobs = isQuota && !cellItem.isFuture && !cellItem.observed;
            const cell = doc.createElement('button');
            cell.type = 'button';
            cell.className = `om-v-d1-cell${cellItem.isFuture ? ' is-future' : (isUnobs ? ' is-unobserved' : (cellItem.val > 0 ? '' : ' is-unused'))}${isSel ? ' is-selected' : ''}`;
            cell.setAttribute('data-om-hm-cell', 'true');
            cell.setAttribute('data-date', cellItem.key);
            cell.setAttribute('data-level', String(cellItem.baseLevel));
            cell.setAttribute('data-tokens', String(isQuota ? cellItem.val : cellItem.rec.total));
            cell.setAttribute('data-selected', isSel ? 'true' : 'false');
            cell.setAttribute('data-has-data', cellItem.observed && cellItem.val > 0 ? 'true' : 'false');
            cell.setAttribute('aria-pressed', isSel ? 'true' : 'false');
            cell.setAttribute('data-heat-color', effectiveScale[cellItem.baseLevel] || '');
            if (isQuota) {
              qm.decorateDayCell(cell, cellItem, copy, '', 'd1');
            } else {
              cell.title = cellItem.rec.total > 0
                ? `${cellItem.key} · ${omHmShortTok(cellItem.rec.total)} Tokens · ${omHmFormatUsd(cellItem.rec.costUSD)}`
                : `${cellItem.key} · ${cellItem.isFuture ? copy.futureTip : '0 Tokens'}`;
              if (!cellItem.isFuture && cellItem.rec.total > 0) {
                cell.style.backgroundColor = `var(--om-hm-lvl-${cellItem.baseLevel})`;
              }
            }
            if (cellItem.isPeak) {
              const inset = doc.createElement('span');
              inset.className = 'om-v-peak-inset';
              cell.appendChild(inset);
            } else if (cellItem.isInActiveSpan && !cellItem.isFuture && cellItem.observed && cellItem.val === 0) {
              const dot = doc.createElement('span');
              dot.className = 'om-v-zero-dot';
              dot.textContent = '·';
              cell.appendChild(dot);
            }
            cell.addEventListener('click', onD1DelegatedClick);
            cellByDate.set(cellItem.key, cell);
            rovingEntries.push({ key: cellItem.key, cell });
            colEl.appendChild(cell);
          }
          colsBox.appendChild(colEl);
        }

        if (isQuota) qm.bindRovingGrid(rovingEntries, 'daily_1');

        const onD1CellHover = (ev) => {
          const targetCell = resolveD1CellTarget(ev);
          if (!targetCell) return;
          const dk = targetCell.getAttribute('data-date');
          if (!dk || (dk === lastD1HoverKey && !pendingD1Hover)) return;
          scheduleD1Hover({ type: 'hover', dk });
        };
        colsBox.addEventListener('mouseover', onD1CellHover);
        colsBox.addEventListener('focusin', onD1CellHover);
        colsBox.addEventListener('mouseleave', () => {
          scheduleD1Hover({ type: 'leave' });
        });
        colsBox.addEventListener('click', onD1DelegatedClick);

        gridArea.appendChild(colsBox);
        bodyRow.appendChild(gridArea);
        panel.appendChild(bodyRow);

        const microDays = spanDays.length > 90 ? spanDays.slice(spanDays.length - 90) : spanDays;
        const microWrap = doc.createElement('div');
        microWrap.className = 'om-v-micro-wrap';
        microWrap.setAttribute('data-om-v-microbars', 'true');
        const microHdr = doc.createElement('div');
        microHdr.className = 'om-v-micro-hdr';
        const mHdrL = doc.createElement('span');
        mHdrL.textContent = microDays.length
          ? omHmIsolateRtl(`${microDays[0]?.shortStr || ''} – ${microDays[microDays.length - 1]?.shortStr || ''} · ${microDays.length}d`, st.lang)
          : omHmIsolateRtl('0d', st.lang);
        const mHdrR = doc.createElement('span');
        mHdrR.style.color = 'var(--om-v-accent)';
        mHdrR.textContent = peakDayObj
          ? omHmTr('hmDyn.peakSummary', { date: peakDayObj.shortStr, val: isQuota ? qm.formatShort(peakDayObj.val) : omHmShortTok(peakDayObj.rec.total) }, `Peak ${peakDayObj.shortStr} · ${isQuota ? qm.formatShort(peakDayObj.val) : omHmShortTok(peakDayObj.rec.total)}`)
          : '';
        microHdr.appendChild(mHdrL);
        microHdr.appendChild(mHdrR);
        microWrap.appendChild(microHdr);

        const microBarsEl = doc.createElement('div');
        microBarsEl.className = 'om-v-micro-bars';
        const initFocusKey = st.selectedDate || peakKey || win.todayKey;
        for (const md of microDays) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'om-v-micro-btn';
          btn.setAttribute('data-micro-date', md.key);
          if (isQuota) btn.setAttribute('data-observed', String(md.observed));
          btn.title = isQuota
            ? `${md.key} · ${md.observed ? qm.formatAnnotated(md.val, md.meta) : qm.label('missing')}`
            : `${md.key} · ${omHmShortTok(md.rec.total)} Tokens`;
          const bar = doc.createElement('div');
          bar.setAttribute('data-om-hm-micro-bar', 'true');
          bar.setAttribute('data-date', md.key);
          bar.setAttribute('data-level', String(md.baseLevel));
          bar.setAttribute('data-tokens', String(isQuota ? md.val : md.rec.total));
          bar.setAttribute('data-heat-color', effectiveScale[md.baseLevel] || '');
          if (isQuota && !md.observed) {
            bar.className = 'om-v-micro-bar is-unobserved';
          } else if (md.val <= 0) {
            bar.className = 'om-v-micro-bar is-zero';
          } else {
            const hPct = Math.max(10, Math.round((md.val / Math.max(0.01, peakTokens)) * 100));
            bar.className = 'om-v-micro-bar';
            bar.style.height = `${hPct}%`;
            bar.style.backgroundColor = md.key === initFocusKey ? 'var(--om-v-peak)' : `var(--om-hm-lvl-${md.baseLevel})`;
          }
          microBarMap.set(md.key, bar);
          btn.appendChild(bar);
          btn.addEventListener('mouseenter', () => {
            scheduleD1Hover({ type: 'hover', dk: md.key });
          });
          btn.addEventListener('mouseleave', () => {
            scheduleD1Hover({ type: 'leave' });
          });
          btn.addEventListener('click', () => {
            cancelPendingD1Hover();
            lastD1HoverKey = null;
            const next = st.selectedDate === md.key ? null : md.key;
            syncSelectionInPlace(next);
            syncMicroHighlight(next || peakKey || win.todayKey);
            renderD1Banner(next, false);
          });
          microBarsEl.appendChild(btn);
        }
        microWrap.appendChild(microBarsEl);
        panel.appendChild(microWrap);

        stageEl.appendChild(panel);
        if (isQuota) {
          quotaThresholdSyncHooks.push((nextSpec) => {
            for (const sp of spanDays) sp.baseLevel = sp.observed ? nextSpec.resolveLevel(sp.val) : 0;
            syncMicroHighlight(st.selectedDate || peakKey || win.todayKey, true);
            renderD1Banner(null, false);
          });
        }
        renderD1Banner(null, false);
        stageEl.appendChild(bannerSlot);
        thresholdSyncHooks.push((nextSpec, currentScale) => {
          for (const [dk, cellEl] of cellByDate.entries()) {
            if (!cellEl) continue;
            const rec = ensureDayRecord(dk);
            const isFut = dk > win.todayKey;
            const nextLvl = isFut ? 0 : nextSpec.resolveLevel(rec.total);
            cellEl.setAttribute('data-level', String(nextLvl));
            cellEl.setAttribute('data-heat-color', currentScale[nextLvl] || '');
            if (!isFut && rec.total > 0) {
              cellEl.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
            }
          }
          for (const [dk, barEl] of microBarMap.entries()) {
            const spItem = spanLookup.get(dk);
            if (!spItem) continue;
            const nextLvl = spItem.isFuture ? 0 : nextSpec.resolveLevel(spItem.rec.total);
            barEl.setAttribute('data-level', String(nextLvl));
            barEl.setAttribute('data-heat-color', currentScale[nextLvl] || '');
            if (spItem.rec.total > 0) {
              barEl.style.backgroundColor = dk === activeMicroFocusDate ? 'var(--om-v-peak)' : `var(--om-hm-lvl-${nextLvl})`;
            }
          }
          renderD1Banner(activeMicroFocusDate, false);
        });
        renderDayDetailInPlace();
      }
    } else if (st.range === 'week') {
      const endWeekMonday = omHmGetMondayOfWeek(win.activeEnd);
      const weeks16 = [];
      let maxWeekTok = 0;
      let peakWeekStartKey = '';
      let globalPeakDayKey = '';
      let globalPeakDayTok = 0;
      let sum16Tok = 0;

      const weekCount = isQuota ? win.weeks : 16;
      for (let w = 0; w < weekCount; w++) {
        const mon = omHmAddDays(endWeekMonday, -(weekCount - 1 - w) * 7);
        const sun = omHmAddDays(mon, 6);
        const weekNum = omHmGetIsoWeekNum(mon);
        const weekCode = `W${String(weekNum).padStart(2, '0')}`;
        const startKey = omHmFormatYmd(mon);
        const endKey = omHmFormatYmd(sun);
        const days = [];
        let wTok = 0;
        let wCost = 0;
        let actCnt = 0;
        let obsCnt = 0;
        let hasEst = false;
        let hasReset = false;
        for (let r = 0; r < 7; r++) {
          const dt = omHmAddDays(mon, r);
          const dk = omHmFormatYmd(dt);
          summaryDateKeys.push(dk);
          const rec = ensureDayRecord(dk);
          const isFut = dk > win.todayKey;
          const observed = isQuota ? (!isFut && qm.isObserved(dk)) : !isFut;
          const val = isQuota ? (observed ? qm.getDayValue(dk) : 0) : rec.total;
          const meta = isQuota ? qm.getDayMeta(dk) : null;
          if (observed) {
            obsCnt += 1;
            if (meta?.estimated) hasEst = true;
            if (meta?.resetCrossed) hasReset = true;
          }
          if (!isFut && observed && val > 0) {
            wTok += val;
            wCost += rec.costUSD;
            actCnt += 1;
            if (val > globalPeakDayTok) {
              globalPeakDayTok = val;
              globalPeakDayKey = dk;
            }
          }
          const baseLv = observed ? activeScaleSpec.resolveLevel(val) : 0;
          days.push({
            date: dt,
            key: dk,
            shortStr: omHmFormatShortDot(dk),
            rec,
            val,
            observed,
            meta,
            level: baseLv,
            baseLevel: baseLv,
            isFuture: isFut
          });
        }
        if (wTok > maxWeekTok) {
          maxWeekTok = wTok;
          peakWeekStartKey = startKey;
        }
        sum16Tok += wTok;
        weeks16.push({
          weekCode,
          weekNum,
          startKey,
          endKey,
          rangeLabel: omHmFormatDotRange(startKey, endKey, ' - '),
          total: wTok,
          costUSD: wCost,
          activeDays: actCnt,
          observedDays: obsCnt,
          hasEstimated: hasEst,
          hasReset,
          days,
          wow: null,
          isPeakWeek: false
        });
      }
      weeks16.forEach((wk, idx) => {
        wk.isPeakWeek = Boolean(peakWeekStartKey && wk.startKey === peakWeekStartKey && wk.total > 0);
        const prev = weeks16[idx - 1];
        const prevValid = prev && prev.total > 0 && (!isQuota || prev.observedDays > 0);
        const curValid = wk.total > 0 && (!isQuota || wk.observedDays > 0);
        if (prevValid && curValid) {
          wk.wow = Math.round(((wk.total - prev.total) / prev.total) * 100);
        }
      });

      const fmtWkTotal = (wk) => isQuota
        ? qm.formatTotal(wk.total, wk.hasEstimated, wk.observedDays > 0)
        : omHmShortTok(wk.total);
      const fmtWkVal = (v) => isQuota ? qm.formatShort(v) : omHmShortTok(v);

      const defaultSelWeek = weeks16.find(w => w.startKey === st.selectedWeekStart)
        || weeks16.find(w => w.isPeakWeek)
        || weeks16[weeks16.length - 1];
      const activeWkStart = st.selectedWeekStart && weeks16.some(w => w.startKey === st.selectedWeekStart)
        ? st.selectedWeekStart
        : defaultSelWeek.startKey;

      const renderWeekDetailCard = (wk) => {
        detailSlot.replaceChildren();
        if (!wk || !st.selectedWeekStart) return;
        const detail = doc.createElement('section');
        detail.className = 'om-hm-day-detail';
        detail.setAttribute('data-om-hm-week-detail', 'true');
        detail.setAttribute('data-week-start', wk.startKey);
        const dHdr = doc.createElement('div');
        dHdr.className = 'om-hm-detail-hdr';
        const dTitle = doc.createElement('strong');
        dTitle.textContent = `${copy.weekDetailTitle} · ${wk.weekCode} (${wk.startKey} – ${wk.endKey})`;
        const closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'om-hm-btn';
        closeBtn.textContent = copy.detailClose;
        closeBtn.addEventListener('click', () => {
          st.selectedWeekStart = null;
          notifyNavState();
          renderAll();
        });
        dHdr.appendChild(dTitle);
        dHdr.appendChild(closeBtn);
        detail.appendChild(dHdr);

        const dayGrid = doc.createElement('div');
        dayGrid.className = 'om-hm-cum-week-days';
        wk.days.forEach(dItem => {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'om-hm-cum-day-btn';
          btn.setAttribute('data-day-date', dItem.key);
          const lSpan = doc.createElement('span');
          lSpan.textContent = dItem.key;
          const rSpan = doc.createElement('span');
          if (isQuota) {
            if (dItem.isFuture) {
              rSpan.textContent = copy.futureTip;
            } else if (!dItem.observed) {
              rSpan.textContent = qm.label('missing');
            } else {
              const share = wk.total > 0 && dItem.val > 0 ? ` (${((dItem.val / wk.total) * 100).toFixed(0)}%)` : '';
              rSpan.textContent = `${qm.formatAnnotated(dItem.val, dItem.meta)}${share}`;
            }
          } else {
            const pct = wk.total > 0 && dItem.rec.total > 0 ? ` (${((dItem.rec.total / wk.total) * 100).toFixed(0)}%)` : '';
            rSpan.textContent = dItem.isFuture ? copy.futureTip : (dItem.rec.total > 0 ? `${omHmShortTok(dItem.rec.total)}${pct}` : '0');
          }
          btn.appendChild(lSpan);
          btn.appendChild(rSpan);
          btn.addEventListener('click', () => locateDayInDaily(dItem.key));
          dayGrid.appendChild(btn);
        });
        detail.appendChild(dayGrid);
        detailSlot.appendChild(detail);
      };

      if (activeSubviewId === 'weekly_2') {
        const panel = doc.createElement('div');
        panel.className = 'om-v-panel';
        panel.setAttribute('data-om-hm-weekly', 'true');
        panel.setAttribute('data-om-v-weekly-runway', 'true');

        const peakWkObj = weeks16.find(w => w.isPeakWeek);
        const peakShare = sum16Tok > 0 && peakWkObj ? ((peakWkObj.total / sum16Tok) * 100).toFixed(1) : '0.0';
        const topInfo = doc.createElement('div');
        topInfo.className = 'om-v-micro-hdr';
        const tL = doc.createElement('span');
        tL.textContent = omHmIsolateRtl(`${copy.cumShareLbl}${peakWkObj ? ` (${peakWkObj.weekCode} ${peakShare}%)` : ''}`, st.lang);
        const tR = doc.createElement('span');
        tR.textContent = omHmTr('hmDyn.clickSyncHint', null, 'Click bar or week column to sync');
        topInfo.appendChild(tL);
        topInfo.appendChild(tR);
        panel.appendChild(topInfo);

        const baseAnchor = Math.max(maxWeekTok * 0.045, isQuota ? 0.5 : 1);
        const weights = weeks16.map(w => (w.total > 0 ? Math.max(w.total, baseAnchor) : baseAnchor));
        const wSum = weights.reduce((a, b) => a + b, 0) || 1;
        const wkQLevel = omHmCreateQuantileLevelFn(weeks16.map(w => w.total).filter(v => v > 0));

        const specBar = doc.createElement('div');
        specBar.className = 'om-v-spectrum';
        weeks16.forEach((wk, idx) => {
          const wPct = (weights[idx] / wSum) * 100;
          const lv = wk.total > 0 ? (isQuota ? Math.max(1, Math.min(4, activeScaleSpec.resolveLevel(wk.total / 4) || wkQLevel(wk.total) - 1)) : wkQLevel(wk.total)) : 0;
          const isSel = wk.startKey === activeWkStart;
          const seg = doc.createElement('button');
          seg.type = 'button';
          seg.className = `om-v-spec-seg${isSel ? ' is-selected' : ''}`;
          seg.setAttribute('data-om-hm-week-bar', 'true');
          seg.setAttribute('data-week-start', wk.startKey);
          seg.setAttribute('data-tokens', String(wk.total));
          if (isQuota) seg.setAttribute('data-quota-pp', wk.observedDays > 0 ? String(wk.total) : '');
          seg.style.width = `${wPct.toFixed(3)}%`;
          seg.style.backgroundColor = lv === 0
            ? 'var(--unused-cell)'
            : (isQuota ? `var(--om-hm-lvl-${Math.min(4, lv)})` : `var(--om-v-lvl-${lv})`);
          if (lv === 0) seg.style.border = '1px solid var(--unused-border)';
          seg.title = isQuota
            ? `${wk.weekCode} (${wk.rangeLabel}) · ${fmtWkTotal(wk)}${wk.hasReset ? ' · ' + qm.label('reset') : ''}`
            : `${wk.weekCode} (${wk.rangeLabel}) · ${omHmShortTok(wk.total)} Tokens`;
          if (wPct >= 7.5 && wk.total > 0) seg.textContent = wk.weekCode;
          bindHoverPreview(seg, () => seg.title);
          seg.addEventListener('click', () => {
            st.selectedWeekStart = st.selectedWeekStart === wk.startKey ? null : wk.startKey;
            notifyNavState();
            renderAll();
          });
          specBar.appendChild(seg);
        });
        panel.appendChild(specBar);

        const runway = doc.createElement('div');
        runway.className = 'om-v-w2-runway';
        const lblCol = doc.createElement('div');
        lblCol.className = 'om-v-w2-labels';
        for (const wd of weekdayShortArr) {
          const s = doc.createElement('span');
          s.textContent = wd;
          lblCol.appendChild(s);
        }
        const volLbl = doc.createElement('span');
        volLbl.className = 'is-vol';
        volLbl.textContent = omHmTr('hmDyn.weekVol', null, 'Vol');
        lblCol.appendChild(volLbl);
        const wkSpace = doc.createElement('span');
        wkSpace.style.height = '14px';
        lblCol.appendChild(wkSpace);
        runway.appendChild(lblCol);

        const colsGrid = doc.createElement('div');
        colsGrid.className = 'om-v-w2-cols';
        const week2DayCells = [];
        for (const wk of weeks16) {
          const isSel = wk.startKey === activeWkStart;
          const colBtn = doc.createElement('button');
          colBtn.type = 'button';
          colBtn.className = `om-v-w2-col${isSel ? ' is-selected' : ''}`;
          colBtn.setAttribute('data-week-col', wk.weekCode);
          colBtn.title = `${wk.weekCode} (${wk.rangeLabel}) · ${fmtWkTotal(wk)}`;
          for (const d of wk.days) {
            const isUnobs = isQuota && !d.isFuture && !d.observed;
            const c = doc.createElement('span');
            c.className = `om-v-w2-cell${d.isFuture ? ' is-future' : (isUnobs ? ' is-unobserved' : (d.val > 0 ? '' : ' is-unused'))}`;
            c.setAttribute('data-om-hm-week-day-cell', 'true');
            c.setAttribute('data-date', d.key);
            c.setAttribute('data-level', String(d.level));
            c.setAttribute('data-tokens', String(isQuota ? d.val : d.rec.total));
            c.setAttribute('data-heat-color', effectiveScale[d.level] || '');
            if (isQuota) {
              qm.decorateExtraDayCell(c, d.key, d.observed, d.baseLevel, d.isFuture, null);
            } else if (!d.isFuture && d.rec.total > 0) {
              c.style.backgroundColor = `var(--om-hm-lvl-${d.level})`;
            }
            week2DayCells.push({ el: c, day: d });
            colBtn.appendChild(c);
          }
          const vSlot = doc.createElement('div');
          vSlot.className = 'om-v-w2-vol-slot';
          if (wk.total > 0 && maxWeekTok > 0) {
            const vf = doc.createElement('div');
            vf.className = `om-v-w2-vol-fill${wk.isPeakWeek ? ' is-peak' : ''}`;
            vf.style.height = `${Math.max(18, Math.round((wk.total / maxWeekTok) * 100))}%`;
            vSlot.appendChild(vf);
          }
          colBtn.appendChild(vSlot);
          const wkLbl = doc.createElement('span');
          wkLbl.className = 'om-v-w2-wk';
          wkLbl.textContent = wk.weekCode;
          colBtn.appendChild(wkLbl);
          bindHoverPreview(colBtn, () => colBtn.title);
          colBtn.addEventListener('click', () => {
            st.selectedWeekStart = st.selectedWeekStart === wk.startKey ? null : wk.startKey;
            notifyNavState();
            renderAll();
          });
          colsGrid.appendChild(colBtn);
        }
        runway.appendChild(colsGrid);
        panel.appendChild(runway);
        stageEl.appendChild(panel);
        thresholdSyncHooks.push((nextSpec, currentScale) => {
          for (const entry of week2DayCells) {
            const nextLvl = entry.day.isFuture ? 0 : nextSpec.resolveLevel(entry.day.rec.total);
            entry.el.setAttribute('data-level', String(nextLvl));
            entry.el.setAttribute('data-heat-color', currentScale[nextLvl] || '');
            if (!entry.day.isFuture && entry.day.rec.total > 0) {
              entry.el.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
            }
          }
        });

        const selWkObj = weeks16.find(w => w.startKey === activeWkStart) || defaultSelWeek;
        const shareTxt = sum16Tok > 0 && selWkObj.total > 0
          ? omHmTr('hmDyn.pctOf16w', { pct: ((selWkObj.total / sum16Tok) * 100).toFixed(1) }, `${((selWkObj.total / sum16Tok) * 100).toFixed(1)}% of 16W`)
          : (isQuota && selWkObj.observedDays === 0 ? qm.label('missing') : omHmTr('hmDyn.zeroWeek', null, 'Zero Week'));
        stageEl.appendChild(createDetailBanner({
          title: `${selWkObj.weekCode} (${selWkObj.rangeLabel})`,
          badge: shareTxt,
          s1: `${isQuota ? qm.label('total') : copy.detailTotal}: ${fmtWkTotal(selWkObj)}${isQuota && selWkObj.hasReset ? ' · ' + qm.label('reset') : ''}`,
          s2: isQuota
            ? `${copy.summaryDailyAvgPrefix}: ${selWkObj.observedDays > 0 ? qm.formatCompact(selWkObj.total / selWkObj.observedDays) : '—'}`
            : `${copy.detailCost}: ${omHmFormatUsd(selWkObj.costUSD)}`,
          s3: isQuota
            ? (selWkObj.observedDays ? `${copy.weekActiveDays}: ${selWkObj.activeDays}/${selWkObj.observedDays}d` : qm.label('missing'))
            : `${copy.weekActiveDays}: ${selWkObj.activeDays}/7`,
          isLocked: Boolean(st.selectedWeekStart),
          onClear: st.selectedWeekStart ? () => { st.selectedWeekStart = null; notifyNavState(); renderAll(); } : null
        }));
        renderWeekDetailCard(selWkObj);
      } else {
        const rows10 = weeks16.slice(-10).reverse();
        const maxRowTok = Math.max(isQuota ? 0.01 : 1, ...rows10.map(r => r.total));
        const listEl = doc.createElement('div');
        listEl.className = 'om-v-w1-list';
        listEl.setAttribute('data-om-hm-weekly', 'true');
        listEl.setAttribute('data-om-v-weekly-list', 'true');
        const week1DayCells = [];

        for (const wk of rows10) {
          const isSel = wk.startKey === activeWkStart;
          const row = doc.createElement('div');
          row.className = `om-v-w1-row${isSel ? ' is-selected' : ''}`;
          row.setAttribute('data-om-hm-week-bar', 'true');
          row.setAttribute('data-week-start', wk.startKey);
          row.setAttribute('data-week-end', wk.endKey);
          row.setAttribute('data-tokens', String(wk.total));
          if (isQuota) row.setAttribute('data-quota-pp', wk.observedDays > 0 ? String(wk.total) : '');
          row.setAttribute('data-active-days', String(wk.activeDays));
          row.setAttribute('data-selected', st.selectedWeekStart === wk.startKey ? 'true' : 'false');

          const col1 = doc.createElement('div');
          col1.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;';
          const wCode = doc.createElement('span');
          wCode.style.cssText = `font-size:12px;font-weight:500;font-variant-numeric:tabular-nums;color:${wk.total > 0 ? 'var(--om-hm-text)' : 'var(--om-hm-muted)'};`;
          wCode.textContent = wk.weekCode;
          const wRng = doc.createElement('span');
          wRng.style.cssText = 'font-size:11px;color:var(--om-hm-muted);font-variant-numeric:tabular-nums;white-space:nowrap;';
          wRng.textContent = wk.rangeLabel;
          col1.appendChild(wCode);
          col1.appendChild(wRng);

          const col2 = doc.createElement('div');
          col2.className = 'om-v-w1-days';
          for (const d of wk.days) {
            const isUnobs = isQuota && !d.isFuture && !d.observed;
            const c = doc.createElement('span');
            c.className = `om-v-w1-cell${d.isFuture ? ' is-future' : (isUnobs ? ' is-unobserved' : (d.val > 0 ? '' : ' is-unused'))}`;
            c.setAttribute('data-om-hm-week-day-cell', 'true');
            c.setAttribute('data-date', d.key);
            c.setAttribute('data-level', String(d.level));
            c.setAttribute('data-tokens', String(isQuota ? d.val : d.rec.total));
            c.setAttribute('data-heat-color', effectiveScale[d.level] || '');
            if (isQuota) {
              const cTitle = d.isFuture ? `${d.key} · ${copy.futureTip}` : (d.observed ? `${d.key} · ${qm.formatAnnotated(d.val, d.meta)}` : `${d.key} · ${qm.label('missing')}`);
              qm.decorateExtraDayCell(c, d.key, d.observed, d.baseLevel, d.isFuture, cTitle);
            } else {
              c.title = `${d.key} · ${d.isFuture ? copy.futureTip : `${omHmShortTok(d.rec.total)} Tokens`}`;
              if (!d.isFuture && d.rec.total > 0) c.style.backgroundColor = `var(--om-hm-lvl-${d.level})`;
            }
            if (globalPeakDayKey && d.key === globalPeakDayKey && d.observed && d.val > 0) c.textContent = '★';
            week1DayCells.push({ el: c, day: d });
            col2.appendChild(c);
          }

          const col3 = doc.createElement('div');
          col3.className = 'om-v-w1-track-wrap';
          const track = doc.createElement('div');
          track.className = 'om-v-track';
          if (wk.total > 0) {
            const fill = doc.createElement('div');
            fill.className = `om-v-track-fill${wk.isPeakWeek ? ' is-peak' : ''}`;
            fill.style.width = `${Math.max(4, (wk.total / maxRowTok) * 100).toFixed(1)}%`;
            track.appendChild(fill);
          }
          const wowEl = doc.createElement('span');
          wowEl.className = `om-v-w1-wow${wk.wow !== null && wk.wow >= 0 ? ' is-up' : ''}`;
          wowEl.textContent = wk.wow !== null ? (wk.wow >= 0 ? `+${wk.wow}%` : `${wk.wow}%`) : '';
          col3.appendChild(track);
          col3.appendChild(wowEl);

          const col4 = doc.createElement('div');
          col4.style.cssText = 'text-align:right;font-variant-numeric:tabular-nums;';
          const tokEl = doc.createElement('div');
          tokEl.style.cssText = `font-size:12px;font-weight:500;color:${wk.total > 0 ? 'var(--om-hm-text)' : 'var(--om-hm-muted)'};`;
          tokEl.textContent = fmtWkTotal(wk);
          const subEl = doc.createElement('div');
          subEl.style.cssText = 'font-size:10px;color:var(--om-hm-muted);';
          subEl.textContent = isQuota
            ? (wk.observedDays ? omHmIsolateRtl(`${wk.activeDays}/${wk.observedDays}d${wk.hasReset ? ' · ' + qm.label('reset') : ''}`, st.lang) : '')
            : omHmIsolateRtl(`${omHmFormatUsd(wk.costUSD, st.lang)} · ${wk.activeDays}/7d`, st.lang);
          col4.appendChild(tokEl);
          col4.appendChild(subEl);

          row.appendChild(col1);
          row.appendChild(col2);
          row.appendChild(col3);
          row.appendChild(col4);
          row.addEventListener('mouseenter', () => {
            hoverBar.textContent = isQuota
              ? (wk.observedDays ? `${wk.weekCode} (${wk.rangeLabel}) · ${fmtWkTotal(wk)} (${wk.activeDays}/${wk.observedDays}d)` : `${wk.weekCode} (${wk.rangeLabel}) · ${qm.label('missing')}`)
              : `${wk.weekCode} (${wk.rangeLabel}) · ${omHmShortTok(wk.total)} tok · ${omHmFormatUsd(wk.costUSD)} (${wk.activeDays}/7)`;
          });
          row.addEventListener('mouseleave', () => { hoverBar.textContent = copy.hoverHintWeek; });
          row.addEventListener('click', () => {
            st.selectedWeekStart = st.selectedWeekStart === wk.startKey ? null : wk.startKey;
            notifyNavState();
            renderAll();
          });
          listEl.appendChild(row);
        }

        stageEl.appendChild(listEl);
        thresholdSyncHooks.push((nextSpec, currentScale) => {
          for (const entry of week1DayCells) {
            const nextLvl = entry.day.isFuture ? 0 : nextSpec.resolveLevel(entry.day.rec.total);
            entry.el.setAttribute('data-level', String(nextLvl));
            entry.el.setAttribute('data-heat-color', currentScale[nextLvl] || '');
            if (!entry.day.isFuture && entry.day.rec.total > 0) {
              entry.el.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
            }
          }
        });
        const selWkObj = weeks16.find(w => w.startKey === st.selectedWeekStart) || null;
        renderWeekDetailCard(selWkObj);
      }
    } else if (st.range === 'month') {
      const isMonthNarrow = stageW < 560;
      const monthAccentInfo = omHmResolveMonthAccent(effectiveScale, getSlotCustomValue('monthAccent'), containerEl, wrap, isLight);
      const accentColor = monthAccentInfo.color;
      const monthColorMode = monthAccentInfo.mode;
      const accentRgb = omHmHexToRgbTuple(accentColor);
      const accentRgbStr = `${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}`;
      const accentOnSolid = omHmPickContrastText(accentColor);
      const weekdayLabels = omHmMonthT(st.lang, 'profile.month.weekdays').split(',');
      const monFirstLabels = [
        weekdayLabels[1] || 'Mon',
        weekdayLabels[2] || 'Tue',
        weekdayLabels[3] || 'Wed',
        weekdayLabels[4] || 'Thu',
        weekdayLabels[5] || 'Fri',
        weekdayLabels[6] || 'Sat',
        weekdayLabels[0] || 'Sun'
      ];
      const rollingDayLabels = omHmMonthT(st.lang, 'profile.month.rollingDays').split(',');
      const fmtMShort = (v) => isQuota ? qm.formatShort(v) : omHmShortTok(v);
      const fmtMCompact = (v) => isQuota ? qm.formatCompact(v) : omHmMonthFormatTokens(v, true);

      const daysInMonth = new Date(win.targetYear, win.targetMonth + 1, 0).getDate();
      const monthDays = [];
      for (let day = 1; day <= daysInMonth; day++) {
        const dt = new Date(win.targetYear, win.targetMonth, day);
        const k = omHmFormatYmd(dt);
        summaryDateKeys.push(k);
        const isFuture = k > win.todayKey;
        const isToday = k === win.todayKey;
        const rec = ensureDayRecord(k);
        const qMeta = isQuota ? qm.getDayMeta(k) : null;
        const observed = isQuota ? (!isFuture && qMeta.observed) : !isFuture;
        const hasRecord = isQuota ? observed : Boolean(norm.merged[k]);
        const jsDay = dt.getDay();
        const monIndex = (jsDay + 6) % 7;
        const cacheDenom = omHmResolveCacheDenom(rec);
        const cacheRate = !isFuture && rec.total > 0 && cacheDenom > 0
          ? Math.min(100, Math.max(0, (rec.cache / cacheDenom) * 100))
          : null;
        monthDays.push({
          day,
          date: k,
          year: win.targetYear,
          month: win.targetMonth + 1,
          jsDay,
          monIndex,
          weekday: weekdayLabels[jsDay] || String(jsDay),
          isWeekend: jsDay === 0 || jsDay === 6,
          isFuture,
          isToday,
          observed,
          hasRecord,
          estimated: Boolean(qMeta?.estimated),
          resetCrossed: Boolean(qMeta?.resetCrossed),
          subagentTokenSharePct: qMeta?.subagentTokenSharePct ?? null,
          tokens: isFuture ? null : (isQuota ? (observed ? qm.getDayValue(k) : null) : rec.total),
          input: isFuture ? null : rec.input,
          cache: isFuture ? null : rec.cache,
          output: isFuture ? null : rec.output,
          cacheRate,
          costUSD: isFuture ? null : rec.costUSD
        });
      }

      if (st.selectedDate && !summaryDateKeys.includes(st.selectedDate)) {
        st.selectedDate = null;
        st.opts.onSelectDate?.(null, null);
      }

      const monthStats = omHmComputeMonthStats(monthDays, isQuota);
      const scaleCtx = omHmGetScaleContext(monthDays, st.monthScaleMode, st.lang, isQuota);

      const shell = doc.createElement('div');
      shell.className = `om-hm-month-shell${isMonthNarrow ? ' is-narrow' : ''}`;
      shell.style.setProperty('--om-hm-accent', accentColor);
      shell.setAttribute('data-om-hm-monthly', 'true');
      shell.setAttribute('data-om-hm-month-shell', 'true');
      shell.setAttribute('data-om-hm-month-view', st.monthView);
      shell.setAttribute('data-om-hm-month-scale', st.monthScaleMode);
      shell.setAttribute('data-om-hm-month-color', accentColor);
      shell.setAttribute('data-om-hm-month-color-mode', monthColorMode);
      shell.setAttribute('data-narrow', isMonthNarrow ? 'true' : 'false');
      shell.setAttribute('data-month-total', String(monthStats.totalTokens));
      if (isQuota) shell.setAttribute('data-month-observed', String(monthStats.observedCount));

      const toolbar = doc.createElement('div');
      toolbar.className = 'om-hm-month-toolbar';
      toolbar.setAttribute('data-om-hm-month-toolbar', 'true');

      const tbLeft = doc.createElement('div');
      tbLeft.className = 'om-hm-month-toolbar-left';
      const viewGroup = doc.createElement('div');
      viewGroup.className = 'om-hm-m-seg-group';
      viewGroup.setAttribute('role', 'tablist');
      const viewDefs = [
        ['pulse', omHmMonthT(st.lang, 'profile.month.viewPulse')],
        ['ridgeline', omHmMonthT(st.lang, 'profile.month.viewRidgeline')],
        ['dial', omHmMonthT(st.lang, 'profile.month.viewDial')]
      ];
      for (const [vk, vlbl] of viewDefs) {
        const vb = doc.createElement('button');
        vb.type = 'button';
        vb.className = `om-hm-m-seg-btn${st.monthView === vk ? ' is-active' : ''}`;
        vb.setAttribute('role', 'tab');
        vb.setAttribute('aria-selected', st.monthView === vk ? 'true' : 'false');
        vb.setAttribute('data-om-hm-month-view-btn', vk);
        vb.textContent = vlbl;
        vb.addEventListener('click', () => {
          if (st.monthView === vk) return;
          st.monthView = vk;
          persistMonthPrefs();
          renderAll();
        });
        viewGroup.appendChild(vb);
      }
      tbLeft.appendChild(viewGroup);

      const tbRight = doc.createElement('div');
      tbRight.className = 'om-hm-month-toolbar-right';

      const scaleGroup = doc.createElement('div');
      scaleGroup.className = 'om-hm-m-seg-group';
      scaleGroup.setAttribute('role', 'group');
      const scaleDefs = [
        ['hybrid', omHmMonthT(st.lang, 'profile.month.scaleHybrid')],
        ['linear', omHmMonthT(st.lang, 'profile.month.scaleLinear')]
      ];
      for (const [sk, slbl] of scaleDefs) {
        const sb = doc.createElement('button');
        sb.type = 'button';
        sb.className = `om-hm-m-seg-btn${st.monthScaleMode === sk ? ' is-active' : ''}`;
        sb.setAttribute('aria-pressed', st.monthScaleMode === sk ? 'true' : 'false');
        sb.setAttribute('data-om-hm-month-scale-btn', sk);
        sb.textContent = slbl;
        sb.addEventListener('click', () => {
          if (st.monthScaleMode === sk) return;
          st.monthScaleMode = sk;
          persistMonthPrefs();
          renderAll();
        });
        scaleGroup.appendChild(sb);
      }
      tbRight.appendChild(scaleGroup);

      if (st.monthView === 'pulse') {
        const cumBtn = doc.createElement('button');
        cumBtn.type = 'button';
        cumBtn.className = `om-hm-m-toggle${st.monthShowCumulative ? ' is-active' : ''}`;
        cumBtn.setAttribute('aria-pressed', st.monthShowCumulative ? 'true' : 'false');
        cumBtn.setAttribute('data-om-hm-month-toggle', 'cumulative');
        const dot = doc.createElement('span');
        dot.className = 'om-hm-m-toggle-dot';
        const txt = doc.createElement('span');
        txt.textContent = omHmMonthT(st.lang, 'profile.month.toggleCumulative');
        cumBtn.appendChild(dot);
        cumBtn.appendChild(txt);
        cumBtn.addEventListener('click', () => {
          st.monthShowCumulative = !st.monthShowCumulative;
          persistMonthPrefs();
          renderAll();
        });
        tbRight.appendChild(cumBtn);
      } else if (st.monthView === 'ridgeline') {
        const alignGroup = doc.createElement('div');
        alignGroup.className = 'om-hm-m-seg-group';
        alignGroup.setAttribute('role', 'group');
        const alignDefs = [
          [true, 'natural', omHmMonthT(st.lang, 'profile.month.alignNaturalWeek')],
          [false, 'rolling', omHmMonthT(st.lang, 'profile.month.alignRolling7')]
        ];
        for (const [aVal, aKey, aLbl] of alignDefs) {
          const ab = doc.createElement('button');
          ab.type = 'button';
          ab.className = `om-hm-m-seg-btn${st.monthAlignMonSun === aVal ? ' is-active' : ''}`;
          ab.setAttribute('aria-pressed', st.monthAlignMonSun === aVal ? 'true' : 'false');
          ab.setAttribute('data-om-hm-month-align-btn', aKey);
          ab.textContent = aLbl;
          ab.addEventListener('click', () => {
            if (st.monthAlignMonSun === aVal) return;
            st.monthAlignMonSun = aVal;
            persistMonthPrefs();
            renderAll();
          });
          alignGroup.appendChild(ab);
        }
        tbRight.appendChild(alignGroup);
      } else {
        const hintEl = doc.createElement('span');
        hintEl.className = 'om-hm-m-dial-hint';
        hintEl.textContent = omHmMonthT(st.lang, 'profile.month.dialHint');
        tbRight.appendChild(hintEl);
      }

      toolbar.appendChild(tbLeft);
      toolbar.appendChild(tbRight);
      shell.appendChild(toolbar);

      const isMonthEmpty = !isQuota && monthStats.totalTokens <= 0;
      if (isMonthEmpty) {
        const emptyBox = doc.createElement('div');
        emptyBox.className = 'om-hm-m-empty';
        emptyBox.setAttribute('data-om-hm-month-empty', 'true');
        const et = doc.createElement('div');
        et.className = 'om-hm-m-empty-title';
        et.textContent = omHmMonthT(st.lang, 'profile.month.emptyTitle');
        const es = doc.createElement('div');
        es.className = 'om-hm-m-empty-sub';
        es.textContent = omHmMonthT(st.lang, 'profile.month.emptySub');
        emptyBox.appendChild(et);
        emptyBox.appendChild(es);
        shell.appendChild(emptyBox);
        stageEl.appendChild(shell);
        renderDayDetailInPlace();
      } else {
        const mStage = doc.createElement('div');
        mStage.className = 'om-hm-m-stage';
        mStage.setAttribute('data-om-hm-month-stage', st.monthView);

        const tipEl = doc.createElement('div');
        tipEl.className = 'om-hm-m-tooltip';
        tipEl.setAttribute('data-om-hm-month-tooltip', 'true');

        const pinnedPill = doc.createElement('button');
        pinnedPill.type = 'button';
        pinnedPill.className = 'om-hm-m-pinned-pill';
        pinnedPill.setAttribute('data-om-hm-month-pinned', 'true');
        pinnedPill.hidden = true;
        pinnedPill.title = omHmMonthT(st.lang, 'profile.month.unpinHint');
        const pDot = doc.createElement('span');
        pDot.className = 'om-hm-m-pinned-dot';
        const pTxt = doc.createElement('span');
        const pClose = doc.createElement('span');
        pClose.textContent = '×';
        pinnedPill.appendChild(pDot);
        pinnedPill.appendChild(pTxt);
        pinnedPill.appendChild(pClose);
        pinnedPill.addEventListener('click', () => {
          syncSelectionInPlace(null);
        });

        const winRef = typeof window !== 'undefined' ? window : null;
        const mGeom = {
          dirty: true,
          stageRect: null,
          svgRect: null,
          svgEl: null,
          tipW: 0,
          tipH: 0,
          tipSig: '',
          rafId: 0,
          lastX: 6,
          lastY: 6
        };
        const invalidateMonthGeom = () => {
          mGeom.dirty = true;
          mGeom.stageRect = null;
          mGeom.svgRect = null;
          mGeom.tipW = 0;
          mGeom.tipH = 0;
          mGeom.tipSig = '';
        };
        const readMonthStageRect = () => {
          if (!mGeom.dirty && mGeom.stageRect) return mGeom.stageRect;
          const raw = mStage.getBoundingClientRect ? mStage.getBoundingClientRect() : null;
          const sW = (raw && Number.isFinite(raw.width) && raw.width > 80) ? raw.width : 640;
          const sH = (raw && Number.isFinite(raw.height) && raw.height > 80) ? raw.height : 240;
          const sL = (raw && Number.isFinite(raw.left)) ? raw.left : 0;
          const sT = (raw && Number.isFinite(raw.top)) ? raw.top : 0;
          mGeom.stageRect = { width: sW, height: sH, left: sL, top: sT };
          if (mGeom.svgEl) {
            const sr = mGeom.svgEl.getBoundingClientRect ? mGeom.svgEl.getBoundingClientRect() : null;
            if (sr && Number.isFinite(sr.width) && sr.width > 0) {
              mGeom.svgRect = {
                width: sr.width,
                height: Number.isFinite(sr.height) && sr.height > 0 ? sr.height : sH,
                left: Number.isFinite(sr.left) ? sr.left : sL,
                top: Number.isFinite(sr.top) ? sr.top : sT
              };
            }
          }
          mGeom.dirty = false;
          return mGeom.stageRect;
        };
        const readMonthSvgRect = (svgNode, fallbackW, fallbackH) => {
          mGeom.svgEl = svgNode;
          if (!mGeom.dirty && mGeom.svgRect) return mGeom.svgRect;
          readMonthStageRect();
          if (!mGeom.svgRect) {
            const raw = svgNode && svgNode.getBoundingClientRect ? svgNode.getBoundingClientRect() : null;
            mGeom.svgRect = {
              width: (raw && Number.isFinite(raw.width) && raw.width > 0) ? raw.width : fallbackW,
              height: (raw && Number.isFinite(raw.height) && raw.height > 0) ? raw.height : fallbackH,
              left: (raw && Number.isFinite(raw.left)) ? raw.left : 0,
              top: (raw && Number.isFinite(raw.top)) ? raw.top : 0
            };
          }
          return mGeom.svgRect;
        };
        const onMonthStageEnter = () => { readMonthStageRect(); };
        mStage.addEventListener('pointerenter', onMonthStageEnter);
        const rootNodeForMonth = typeof wrap.getRootNode === 'function' ? wrap.getRootNode() : doc;
        const monthScrollTargets = new Set();
        if (rootNodeForMonth && typeof rootNodeForMonth.addEventListener === 'function') monthScrollTargets.add(rootNodeForMonth);
        if (doc && typeof doc.addEventListener === 'function') monthScrollTargets.add(doc);
        for (const mt of monthScrollTargets) {
          mt.addEventListener('scroll', invalidateMonthGeom, { passive: true, capture: true });
        }
        if (winRef && typeof winRef.addEventListener === 'function') {
          winRef.addEventListener('resize', invalidateMonthGeom, { passive: true });
          winRef.addEventListener('scroll', invalidateMonthGeom, { passive: true });
        }
        st.monthGeomCleanup = () => {
          if (mGeom.rafId) {
            const caf = (winRef && typeof winRef.cancelAnimationFrame === 'function')
              ? winRef.cancelAnimationFrame.bind(winRef)
              : (typeof globalThis.cancelAnimationFrame === 'function' ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
            try { caf?.(mGeom.rafId); } catch { }
            mGeom.rafId = 0;
          }
          try { mStage.removeEventListener('pointerenter', onMonthStageEnter); } catch { }
          for (const mt of monthScrollTargets) {
            try { mt.removeEventListener('scroll', invalidateMonthGeom, true); } catch { }
          }
          if (winRef && typeof winRef.removeEventListener === 'function') {
            try { winRef.removeEventListener('resize', invalidateMonthGeom); } catch { }
            try { winRef.removeEventListener('scroll', invalidateMonthGeom); } catch { }
          }
        };

        const hideMonthTooltip = () => {
          tipEl.classList.remove('is-visible');
          tipEl.style.transform = `translate3d(${mGeom.lastX.toFixed(1)}px, ${(mGeom.lastY + 4).toFixed(1)}px, 0)`;
        };

        const measureMonthTipTextLen = (node) => {
          if (!node) return 0;
          const raw = typeof node.textContent === 'string' ? node.textContent : '';
          if (raw.length > 0) return raw.length;
          const kids = node.children;
          if (!kids || !kids.length) return 0;
          let sum = 0;
          for (let i = 0; i < kids.length; i++) sum += measureMonthTipTextLen(kids[i]);
          return sum;
        };
        const computeMonthTipSig = (node) => {
          if (!node) return '';
          const childCount = typeof node.childElementCount === 'number'
            ? node.childElementCount
            : (node.children ? node.children.length : 0);
          let nestedCount = 0;
          const kids = node.children;
          if (kids && kids.length) {
            for (let i = 0; i < kids.length; i++) {
              const gc = kids[i];
              nestedCount += typeof gc?.childElementCount === 'number'
                ? gc.childElementCount
                : (gc?.children ? gc.children.length : 0);
            }
          }
          const textLen = measureMonthTipTextLen(node);
          return `${childCount}:${nestedCount}:${textLen >> 4}`;
        };

        const positionMonthTooltip = (pxX, pxY) => {
          const stageRect = readMonthStageRect();
          const sW = stageRect.width > 80 ? stageRect.width : 640;
          const sH = stageRect.height > 80 ? stageRect.height : 240;
          const nextTipSig = computeMonthTipSig(tipEl);
          if (!(mGeom.tipW > 40) || !(mGeom.tipH > 40) || mGeom.tipSig !== nextTipSig) {
            const measuredW = Number(tipEl.offsetWidth);
            const measuredH = Number(tipEl.offsetHeight);
            mGeom.tipW = (measuredW > 40 ? measuredW : 212);
            mGeom.tipH = (measuredH > 40 ? measuredH : 116);
            mGeom.tipSig = nextTipSig;
          }
          const pad = 6;
          const tipW = Math.min(mGeom.tipW, Math.max(80, sW - pad * 2));
          const tipH = Math.min(mGeom.tipH, Math.max(60, sH - pad * 2));
          const safePxX = Number.isFinite(pxX) ? pxX : pad;
          const safePxY = Number.isFinite(pxY) ? pxY : pad;
          const maxLeft = Math.max(0, sW - tipW - pad);
          const minLeft = Math.min(pad, maxLeft);
          let left = safePxX + 12;
          if (left + tipW > sW - pad) left = safePxX - tipW - 12;
          left = Math.max(minLeft, Math.min(maxLeft, left));
          const maxTop = Math.max(0, sH - tipH - pad);
          const minTop = Math.min(pad, maxTop);
          let top = safePxY - tipH * 0.45;
          top = Math.max(minTop, Math.min(maxTop, top));
          mGeom.lastX = left;
          mGeom.lastY = top;
          tipEl.style.setProperty('--om-tip-x', `${left.toFixed(1)}px`);
          tipEl.style.setProperty('--om-tip-y', `${top.toFixed(1)}px`);
          tipEl.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
        };

        const fillDayTooltip = (dayObj, extraLeft = '', extraRight = '') => {
          tipEl.replaceChildren();
          const dateShort = omHmMonthT(st.lang, 'profile.month.dateShortFmt', { m: dayObj.month, d: dayObj.day });
          const hdrRow = doc.createElement('div');
          hdrRow.className = 'om-hm-m-tip-hdr';
          const hdrTitle = doc.createElement('span');
          hdrTitle.textContent = `${dateShort} · ${dayObj.weekday}`;
          hdrRow.appendChild(hdrTitle);
          if (dayObj.isToday) {
            const tg = doc.createElement('span');
            tg.textContent = omHmMonthT(st.lang, 'profile.month.todayShort');
            tg.style.cssText = `padding:1px 5px;border-radius:4px;font-size:9.5px;background:${accentColor};color:${accentOnSolid};`;
            hdrRow.appendChild(tg);
          } else if (dayObj.isFuture) {
            const fg = doc.createElement('span');
            fg.textContent = omHmMonthT(st.lang, 'profile.month.futureDate');
            fg.className = 'om-hm-m-tip-sub';
            hdrRow.appendChild(fg);
          }
          tipEl.appendChild(hdrRow);

          if (dayObj.isFuture) {
            const fBody = doc.createElement('div');
            fBody.className = 'om-hm-m-tip-sub';
            fBody.textContent = omHmMonthT(st.lang, 'profile.month.futureHint');
            tipEl.appendChild(fBody);
            return;
          }

          if (isQuota) {
            qm.fillMonthTooltip(tipEl, dayObj, monthStats, extraLeft, extraRight);
            return;
          }

          const tokens = dayObj.tokens || 0;
          const mainRow = doc.createElement('div');
          mainRow.className = 'om-hm-m-tip-main';
          const mainVal = doc.createElement('span');
          mainVal.className = 'om-hm-m-tip-val';
          mainVal.textContent = `${omHmShortTok(tokens)} Tokens`;
          const mainSub = doc.createElement('span');
          mainSub.className = 'om-hm-m-tip-sub';
          if (tokens === 0) {
            mainSub.textContent = dayObj.hasRecord
              ? omHmMonthT(st.lang, 'profile.month.zeroUsage')
              : omHmMonthT(st.lang, 'profile.month.noRecord');
          } else {
            const vsAvg = monthStats.dailyAvg > 0 ? ((tokens - monthStats.dailyAvg) / monthStats.dailyAvg) * 100 : 0;
            mainSub.textContent = omHmMonthT(st.lang, 'profile.month.vsAvgFmt', {
              sign: vsAvg >= 0 ? '+' : '',
              pct: Math.round(vsAvg)
            });
          }
          mainRow.appendChild(mainVal);
          mainRow.appendChild(mainSub);
          tipEl.appendChild(mainRow);

          const kvGrid = doc.createElement('div');
          kvGrid.className = 'om-hm-m-tip-grid';
          const cacheStr = dayObj.cacheRate !== null
            ? `${omHmShortTok(dayObj.cache)} · ${dayObj.cacheRate.toFixed(1)}%`
            : '0 · 0%';
          const rows = [
            [omHmMonthT(st.lang, 'profile.month.cachePrefix'), cacheStr],
            [omHmMonthT(st.lang, 'profile.month.costPrefix'), omHmFormatUsd(dayObj.costUSD)],
            [omHmMonthT(st.lang, 'profile.month.uncachedPrefix'), omHmShortTok(dayObj.input)],
            [omHmMonthT(st.lang, 'profile.month.outputPrefix'), omHmShortTok(dayObj.output)]
          ];
          for (const [kTxt, vTxt] of rows) {
            const kv = doc.createElement('div');
            kv.className = 'om-hm-m-tip-kv';
            const kEl = doc.createElement('span');
            kEl.className = 'om-hm-m-tip-k';
            kEl.textContent = kTxt;
            const vEl = doc.createElement('span');
            vEl.className = 'om-hm-m-tip-v';
            vEl.textContent = vTxt;
            kv.appendChild(kEl);
            kv.appendChild(vEl);
            kvGrid.appendChild(kv);
          }
          tipEl.appendChild(kvGrid);

          if (extraLeft || extraRight) {
            const ex = doc.createElement('div');
            ex.className = 'om-hm-m-tip-extra';
            const exL = doc.createElement('span');
            exL.textContent = extraLeft;
            const exR = doc.createElement('span');
            exR.className = 'om-hm-m-tip-v';
            exR.textContent = extraRight;
            ex.appendChild(exL);
            ex.appendChild(exR);
            tipEl.appendChild(ex);
          }
        };

        const updatePinnedPill = (dateStr) => {
          if (dateStr && st.monthView !== 'dial') {
            pTxt.textContent = omHmMonthT(st.lang, 'profile.month.pinnedFmt', { date: dateStr });
            pinnedPill.hidden = false;
          } else {
            pinnedPill.hidden = true;
          }
        };

        const syncHoverBarForDay = (dayObj) => {
          if (!dayObj) {
            hoverBar.textContent = monthHoverHint;
            return;
          }
          if (dayObj.isFuture) {
            hoverBar.textContent = `${dayObj.date} · ${omHmMonthT(st.lang, 'profile.month.futureDate')}`;
            return;
          }
          if (isQuota) {
            hoverBar.textContent = dayObj.observed
              ? `${dayObj.date} · ${qm.formatAnnotated(dayObj.tokens, dayObj)}`
              : `${dayObj.date} · ${qm.label('missing')}`;
            return;
          }
          const cacheDisp = dayObj.cacheRate !== null ? `${dayObj.cacheRate.toFixed(1)}%` : '0%';
          hoverBar.textContent = `${dayObj.date} · ${omHmShortTok(dayObj.tokens)} Tokens · ${omHmMonthT(st.lang, 'profile.month.cachePrefix')} ${cacheDisp} · ${omHmFormatUsd(dayObj.costUSD)}`;
        };

        if (st.monthView === 'pulse') {
          const W = isMonthNarrow ? 500 : 716;
          const H = isMonthNarrow ? 226 : 244;
          const pad = { top: 26, right: isMonthNarrow ? 56 : 64, bottom: 28, left: 14 };
          const plotW = W - pad.left - pad.right;
          const plotH = H - pad.top - pad.bottom;
          const baseY = pad.top + plotH;
          const stepX = plotW / Math.max(1, monthDays.length - 1);
          const xOf = (idx) => pad.left + idx * stepX;
          const yOfVal = (v) => baseY - scaleCtx.map(v) * (plotH - 8);

          const elapsedDays = monthDays.filter(d => !d.isFuture);
          const elapsedPts = elapsedDays.map((d, idx) => ({
            day: d,
            idx,
            x: xOf(idx),
            y: yOfVal(d.tokens || 0)
          }));

          const lineRuns = [];
          if (isQuota) {
            let run = [];
            for (const pt of elapsedPts) {
              if (!pt.day.observed) {
                if (run.length) { lineRuns.push(run); run = []; }
                continue;
              }
              run.push(pt);
            }
            if (run.length) lineRuns.push(run);
          } else if (elapsedPts.length) {
            lineRuns.push(elapsedPts);
          }

          const linePathParts = [];
          const areaPathParts = [];
          for (const run of lineRuns) {
            if (run.length < 2 && isQuota) continue;
            const subLine = omHmMonotoneSplinePath(run);
            if (!subLine) continue;
            linePathParts.push(subLine);
            const firstP = run[0];
            const lastP = run[run.length - 1];
            areaPathParts.push(`${subLine} L ${lastP.x.toFixed(2)} ${baseY.toFixed(2)} L ${firstP.x.toFixed(2)} ${baseY.toFixed(2)} Z`);
          }
          const linePath = linePathParts.join(' ');
          const areaPath = areaPathParts.join(' ');
          const lastPt = elapsedPts[elapsedPts.length - 1] || null;

          let cumPts = [];
          const cumByIdx = new Map();
          let cumPath = '';
          if (st.monthShowCumulative && monthStats.totalTokens > 0) {
            let running = 0;
            const cumRuns = [];
            let curCumRun = [];
            elapsedDays.forEach((d, idx) => {
              if (isQuota && !d.observed) {
                if (curCumRun.length) { cumRuns.push(curCumRun); curCumRun = []; }
                return;
              }
              running += d.tokens || 0;
              const cPt = {
                x: xOf(idx),
                y: baseY - (running / monthStats.totalTokens) * (plotH - 12),
                cum: running
              };
              cumPts.push(cPt);
              cumByIdx.set(idx, cPt);
              curCumRun.push(cPt);
            });
            if (curCumRun.length) cumRuns.push(curCumRun);
            cumPath = cumRuns.filter(r => r.length >= (isQuota ? 2 : 1)).map(omHmMonotoneSplinePath).join(' ');
          }

          const svg = createSvgNode('svg');
          svg.setAttribute('class', 'om-hm-m-svg');
          svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
          svg.setAttribute('data-om-hm-pulse-svg', 'true');
          svg.setAttribute('data-elapsed-count', String(elapsedDays.length));
          svg.setAttribute('role', 'img');
          svg.setAttribute('aria-label', omHmMonthT(st.lang, 'profile.month.viewPulse'));

          const gradId = `${st.instanceUid}-pulse-grad`;
          const defs = createSvgNode('defs');
          const lg = createSvgNode('linearGradient');
          lg.setAttribute('id', gradId);
          lg.setAttribute('x1', '0');
          lg.setAttribute('y1', '0');
          lg.setAttribute('x2', '0');
          lg.setAttribute('y2', '1');
          for (const [off, op] of [
            ['0%', isLight ? '0.26' : '0.32'],
            ['68%', '0.07'],
            ['100%', '0.01']
          ]) {
            const stop = createSvgNode('stop');
            stop.setAttribute('offset', off);
            stop.setAttribute('stop-color', accentColor);
            stop.setAttribute('stop-opacity', op);
            lg.appendChild(stop);
          }
          defs.appendChild(lg);
          svg.appendChild(defs);

          for (const tk of scaleCtx.ticks) {
            const ty = baseY - tk.norm * (plotH - 8);
            const gLine = createSvgNode('line');
            gLine.setAttribute('x1', String(pad.left));
            gLine.setAttribute('y1', ty.toFixed(1));
            gLine.setAttribute('x2', String(W - pad.right + 4));
            gLine.setAttribute('y2', ty.toFixed(1));
            gLine.setAttribute('stroke', 'var(--om-hm-m-grid)');
            gLine.setAttribute('stroke-width', '1');
            svg.appendChild(gLine);

            const tLbl = createSvgNode('text');
            tLbl.setAttribute('x', String(W - pad.right + 8));
            tLbl.setAttribute('y', (ty + 3.5).toFixed(1));
            tLbl.setAttribute('fill', 'var(--om-hm-muted)');
            tLbl.setAttribute('font-size', '9.5');
            tLbl.textContent = tk.label;
            svg.appendChild(tLbl);
          }

          const elapsedBase = createSvgNode('line');
          elapsedBase.setAttribute('x1', String(pad.left));
          elapsedBase.setAttribute('y1', baseY.toFixed(1));
          elapsedBase.setAttribute('x2', (lastPt ? lastPt.x : pad.left).toFixed(1));
          elapsedBase.setAttribute('y2', baseY.toFixed(1));
          elapsedBase.setAttribute('stroke', 'var(--om-hm-border)');
          elapsedBase.setAttribute('stroke-width', '1');
          svg.appendChild(elapsedBase);

          if (elapsedDays.length < monthDays.length) {
            const fStart = lastPt ? lastPt.x + stepX * 0.5 : pad.left;
            const fLine = createSvgNode('line');
            fLine.setAttribute('x1', fStart.toFixed(1));
            fLine.setAttribute('y1', baseY.toFixed(1));
            fLine.setAttribute('x2', xOf(monthDays.length - 1).toFixed(1));
            fLine.setAttribute('y2', baseY.toFixed(1));
            fLine.setAttribute('stroke', 'var(--om-hm-m-future)');
            fLine.setAttribute('stroke-width', '1.2');
            fLine.setAttribute('stroke-dasharray', '3 4');
            fLine.setAttribute('data-om-hm-future-track', 'true');
            svg.appendChild(fLine);
          }

          if (monthStats.dailyAvg > 0) {
            const avgY = yOfVal(monthStats.dailyAvg);
            const avgLine = createSvgNode('line');
            avgLine.setAttribute('x1', String(pad.left));
            avgLine.setAttribute('y1', avgY.toFixed(1));
            avgLine.setAttribute('x2', String(W - pad.right + 4));
            avgLine.setAttribute('y2', avgY.toFixed(1));
            avgLine.setAttribute('stroke', accentColor);
            avgLine.setAttribute('stroke-width', '1');
            avgLine.setAttribute('stroke-dasharray', '3 3');
            avgLine.setAttribute('stroke-opacity', '0.52');
            avgLine.setAttribute('data-om-hm-avg-line', 'true');
            svg.appendChild(avgLine);

            const avgBadgeG = createSvgNode('g');
            avgBadgeG.setAttribute('transform', `translate(${(W - pad.right + 5).toFixed(1)}, ${(avgY - 8).toFixed(1)})`);
            const avgRect = createSvgNode('rect');
            avgRect.setAttribute('width', String(pad.right - 6));
            avgRect.setAttribute('height', '16');
            avgRect.setAttribute('rx', '4');
            avgRect.setAttribute('fill', `rgba(${accentRgbStr}, ${isLight ? '0.12' : '0.18'})`);
            avgRect.setAttribute('stroke', accentColor);
            avgRect.setAttribute('stroke-opacity', '0.45');
            avgRect.setAttribute('stroke-width', '0.8');
            const avgTxt = createSvgNode('text');
            avgTxt.setAttribute('x', String((pad.right - 6) / 2));
            avgTxt.setAttribute('y', '11');
            avgTxt.setAttribute('text-anchor', 'middle');
            avgTxt.setAttribute('fill', 'var(--om-hm-text)');
            avgTxt.setAttribute('font-size', '8.5');
            avgTxt.textContent = omHmMonthT(st.lang, 'profile.month.avgShortFmt', { val: fmtMCompact(monthStats.dailyAvg) });
            avgBadgeG.appendChild(avgRect);
            avgBadgeG.appendChild(avgTxt);
            svg.appendChild(avgBadgeG);
          }

          if (areaPath) {
            const areaEl = createSvgNode('path');
            areaEl.setAttribute('d', areaPath);
            areaEl.setAttribute('fill', `url(#${gradId})`);
            areaEl.setAttribute('data-om-hm-pulse-area', 'true');
            svg.appendChild(areaEl);
          }
          if (linePath) {
            const strokeEl = createSvgNode('path');
            strokeEl.setAttribute('d', linePath);
            strokeEl.setAttribute('fill', 'none');
            strokeEl.setAttribute('stroke', accentColor);
            strokeEl.setAttribute('stroke-width', '2');
            strokeEl.setAttribute('stroke-linecap', 'round');
            strokeEl.setAttribute('stroke-linejoin', 'round');
            strokeEl.setAttribute('data-om-hm-pulse-line', 'true');
            svg.appendChild(strokeEl);
          }

          if (st.monthShowCumulative && cumPath && cumPts.length) {
            const cumLineEl = createSvgNode('path');
            cumLineEl.setAttribute('d', cumPath);
            cumLineEl.setAttribute('fill', 'none');
            cumLineEl.setAttribute('stroke', 'var(--om-hm-muted)');
            cumLineEl.setAttribute('stroke-width', '1.4');
            cumLineEl.setAttribute('stroke-dasharray', '4 3');
            cumLineEl.setAttribute('stroke-opacity', '0.82');
            cumLineEl.setAttribute('data-om-hm-cum-line', 'true');
            svg.appendChild(cumLineEl);

            const cLast = cumPts[cumPts.length - 1];
            const cDot = createSvgNode('circle');
            cDot.setAttribute('cx', cLast.x.toFixed(1));
            cDot.setAttribute('cy', cLast.y.toFixed(1));
            cDot.setAttribute('r', '3.2');
            cDot.setAttribute('fill', 'var(--om-hm-text)');
            cDot.setAttribute('stroke', 'var(--om-hm-m-card)');
            cDot.setAttribute('stroke-width', '1.2');
            svg.appendChild(cDot);
          }

          monthDays.forEach((d, idx) => {
            const cx = xOf(idx);
            if (d.isFuture) {
              const fDot = createSvgNode('circle');
              fDot.setAttribute('cx', cx.toFixed(1));
              fDot.setAttribute('cy', baseY.toFixed(1));
              fDot.setAttribute('r', '1.5');
              fDot.setAttribute('fill', 'var(--om-hm-m-faint)');
              fDot.setAttribute('opacity', '0.6');
              fDot.setAttribute('data-om-hm-future-dot', d.date);
              svg.appendChild(fDot);
              return;
            }
            if (isQuota && !d.observed) {
              qm.appendUnobservedDot(svg, createSvgNode, cx, baseY, d.date);
              return;
            }
            if (!d.tokens || d.tokens <= 0) {
              const zDot = createSvgNode('circle');
              zDot.setAttribute('cx', cx.toFixed(1));
              zDot.setAttribute('cy', baseY.toFixed(1));
              zDot.setAttribute('r', '2.2');
              zDot.setAttribute('fill', 'var(--om-hm-m-zero)');
              if (isQuota) zDot.setAttribute('data-om-hm-observed-zero', d.date);
              svg.appendChild(zDot);
              return;
            }
            const cy = yOfVal(d.tokens);
            const normV = scaleCtx.map(d.tokens);
            const r = 2.2 + normV * 2.2;
            const stem = createSvgNode('line');
            stem.setAttribute('x1', cx.toFixed(1));
            stem.setAttribute('y1', baseY.toFixed(1));
            stem.setAttribute('x2', cx.toFixed(1));
            stem.setAttribute('y2', (cy + r).toFixed(1));
            stem.setAttribute('stroke', accentColor);
            stem.setAttribute('stroke-width', '1.25');
            stem.setAttribute('stroke-opacity', (0.24 + normV * 0.44).toFixed(2));
            stem.setAttribute('stroke-linecap', 'round');
            stem.setAttribute('data-om-hm-pulse-stem', d.date);
            svg.appendChild(stem);

            const dot = createSvgNode('circle');
            dot.setAttribute('cx', cx.toFixed(1));
            dot.setAttribute('cy', cy.toFixed(1));
            dot.setAttribute('r', r.toFixed(2));
            dot.setAttribute('fill', accentColor);
            dot.setAttribute('stroke', 'var(--om-hm-m-card)');
            dot.setAttribute('stroke-width', '1.25');
            svg.appendChild(dot);
          });

          const todayIdx = monthDays.findIndex(d => d.isToday);
          if (todayIdx >= 0) {
            const tx = xOf(todayIdx);
            const todayItem = monthDays[todayIdx];
            const ty = (isQuota && !todayItem.observed) ? baseY : yOfVal(todayItem.tokens || 0);
            const todayG = createSvgNode('g');
            todayG.setAttribute('data-om-hm-today-beacon', todayItem.date);

            const tLine = createSvgNode('line');
            tLine.setAttribute('x1', tx.toFixed(1));
            tLine.setAttribute('y1', String(pad.top - 4));
            tLine.setAttribute('x2', tx.toFixed(1));
            tLine.setAttribute('y2', baseY.toFixed(1));
            tLine.setAttribute('stroke', accentColor);
            tLine.setAttribute('stroke-width', '1');
            tLine.setAttribute('stroke-dasharray', '2.5 3');
            tLine.setAttribute('stroke-opacity', '0.6');
            todayG.appendChild(tLine);

            const ring = createSvgNode('circle');
            ring.setAttribute('class', 'om-hm-m-today-ring');
            ring.setAttribute('cx', tx.toFixed(1));
            ring.setAttribute('cy', ty.toFixed(1));
            ring.setAttribute('r', '5');
            ring.setAttribute('fill', 'none');
            ring.setAttribute('stroke', accentColor);
            ring.setAttribute('stroke-width', '1.4');
            todayG.appendChild(ring);

            const coreDot = createSvgNode('circle');
            coreDot.setAttribute('cx', tx.toFixed(1));
            coreDot.setAttribute('cy', ty.toFixed(1));
            coreDot.setAttribute('r', '4');
            coreDot.setAttribute('fill', (isQuota && !todayItem.observed) ? 'var(--om-hm-m-card)' : accentColor);
            coreDot.setAttribute('stroke', (isQuota && !todayItem.observed) ? accentColor : 'var(--om-hm-m-card)');
            coreDot.setAttribute('stroke-width', '1.5');
            todayG.appendChild(coreDot);

            const badgeW = String(copy.todayShort || 'Today').length > 2 ? 32 : 20;
            const badgeX = Math.max(pad.left, Math.min(W - pad.right - badgeW, tx - badgeW / 2));
            const badgeG = createSvgNode('g');
            badgeG.setAttribute('transform', `translate(${badgeX.toFixed(1)}, ${(pad.top - 19).toFixed(1)})`);
            const bRect = createSvgNode('rect');
            bRect.setAttribute('width', String(badgeW));
            bRect.setAttribute('height', '15');
            bRect.setAttribute('rx', '4');
            bRect.setAttribute('fill', accentColor);
            const bTxt = createSvgNode('text');
            bTxt.setAttribute('x', String(badgeW / 2));
            bTxt.setAttribute('y', '10.6');
            bTxt.setAttribute('text-anchor', 'middle');
            bTxt.setAttribute('fill', accentOnSolid);
            bTxt.setAttribute('font-size', '9');
            bTxt.setAttribute('font-weight', '600');
            bTxt.textContent = omHmMonthT(st.lang, 'profile.month.todayShort');
            badgeG.appendChild(bRect);
            badgeG.appendChild(bTxt);
            todayG.appendChild(badgeG);

            svg.appendChild(todayG);
          }

          const chG = createSvgNode('g');
          chG.style.opacity = '0';
          chG.style.pointerEvents = 'none';
          const chLine = createSvgNode('line');
          chLine.setAttribute('x1', '0');
          chLine.setAttribute('y1', String(pad.top - 4));
          chLine.setAttribute('x2', '0');
          chLine.setAttribute('y2', baseY.toFixed(1));
          chLine.setAttribute('stroke', 'var(--om-hm-muted)');
          chLine.setAttribute('stroke-width', '1');
          chLine.setAttribute('stroke-dasharray', '2 2');
          const chHalo = createSvgNode('circle');
          chHalo.setAttribute('cx', '0');
          chHalo.setAttribute('cy', '0');
          chHalo.setAttribute('r', '7.5');
          chHalo.setAttribute('fill', accentColor);
          chHalo.setAttribute('fill-opacity', '0.22');
          const chDot = createSvgNode('circle');
          chDot.setAttribute('cx', '0');
          chDot.setAttribute('cy', '0');
          chDot.setAttribute('r', '4.2');
          chDot.setAttribute('fill', accentColor);
          chDot.setAttribute('stroke', 'var(--om-hm-m-card)');
          chDot.setAttribute('stroke-width', '1.6');
          chG.appendChild(chLine);
          chG.appendChild(chHalo);
          chG.appendChild(chDot);
          svg.appendChild(chG);

          const xLabelSet = new Set([1, 5, 10, 15, 20, 25, monthDays.length]);
          monthDays.forEach((d, idx) => {
            if (!xLabelSet.has(d.day)) return;
            const xl = createSvgNode('text');
            xl.setAttribute('x', xOf(idx).toFixed(1));
            xl.setAttribute('y', String(H - 8));
            xl.setAttribute('text-anchor', 'middle');
            xl.setAttribute('fill', d.isFuture ? 'var(--om-hm-m-faint)' : (d.isToday ? accentColor : 'var(--om-hm-muted)'));
            xl.setAttribute('font-size', '9.5');
            xl.textContent = String(d.day);
            svg.appendChild(xl);
          });

          const highlightPulseDay = (dayObj, showTip = true) => {
            if (!dayObj) {
              chG.style.opacity = '0';
              hideMonthTooltip();
              return;
            }
            const idx = dayObj.day - 1;
            const cx = xOf(idx);
            const isMissing = isQuota && !dayObj.observed;
            const cy = (dayObj.isFuture || isMissing) ? baseY : yOfVal(dayObj.tokens || 0);
            chLine.setAttribute('x1', cx.toFixed(1));
            chLine.setAttribute('x2', cx.toFixed(1));
            chHalo.setAttribute('cx', cx.toFixed(1));
            chHalo.setAttribute('cy', cy.toFixed(1));
            chHalo.setAttribute('opacity', (dayObj.isFuture || isMissing) ? '0' : '1');
            chDot.setAttribute('cx', cx.toFixed(1));
            chDot.setAttribute('cy', cy.toFixed(1));
            chDot.setAttribute('fill', (dayObj.isFuture || isMissing || !dayObj.tokens) ? 'var(--om-hm-muted)' : accentColor);
            chG.style.opacity = '1';

            if (showTip) {
              let exL = '';
              let exR = '';
              const cumEntry = cumByIdx.get(idx);
              if (st.monthShowCumulative && !dayObj.isFuture && cumEntry) {
                exL = omHmMonthT(st.lang, 'profile.month.cumToDay');
                exR = fmtMShort(cumEntry.cum);
              }
              fillDayTooltip(dayObj, exL, exR);
              tipEl.classList.add('is-visible');
              const svgRect = readMonthSvgRect(svg, W, H);
              const stageRect = readMonthStageRect();
              const pxX = (cx / W) * (svgRect.width || W) + ((svgRect.left || 0) - (stageRect.left || 0));
              const pxY = (cy / H) * (svgRect.height || H) + ((svgRect.top || 0) - (stageRect.top || 0));
              positionMonthTooltip(pxX, pxY);
            }
          };

          let pulsePendingIdx = null;
          let pulseLastHoverIdx = -1;
          svg.addEventListener('pointermove', (ev) => {
            const clientX = Number(ev?.clientX);
            if (!Number.isFinite(clientX)) return;
            const svgRect = readMonthSvgRect(svg, W, H);
            if (!svgRect || !(svgRect.width > 0)) return;
            const svgX = ((clientX - (svgRect.left || 0)) / svgRect.width) * W;
            const rawIdx = stepX > 0 ? Math.round((svgX - pad.left) / stepX) : 0;
            const idx = Math.max(0, Math.min(monthDays.length - 1, rawIdx));
            if (idx === pulseLastHoverIdx && tipEl.classList.contains('is-visible')) return;
            pulsePendingIdx = idx;
            const raf = (winRef && typeof winRef.requestAnimationFrame === 'function')
              ? winRef.requestAnimationFrame.bind(winRef)
              : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
            const flush = () => {
              mGeom.rafId = 0;
              const targetIdx = pulsePendingIdx;
              pulsePendingIdx = null;
              if (targetIdx === null || !monthDays[targetIdx]) return;
              pulseLastHoverIdx = targetIdx;
              highlightPulseDay(monthDays[targetIdx], true);
              syncHoverBarForDay(monthDays[targetIdx]);
            };
            if (!raf) { flush(); return; }
            if (!mGeom.rafId) mGeom.rafId = raf(flush);
          });

          monthDays.forEach((d, idx) => {
            const cx = xOf(idx);
            const hit = createSvgNode('rect');
            hit.setAttribute('x', (cx - stepX / 2).toFixed(1));
            hit.setAttribute('y', String(pad.top - 8));
            hit.setAttribute('width', Math.max(8, stepX).toFixed(1));
            hit.setAttribute('height', String(plotH + 22));
            hit.setAttribute('fill', 'transparent');
            hit.style.cursor = 'pointer';
            hit.setAttribute('data-om-hm-month-day', d.date);
            hit.setAttribute('data-date', d.date);
            hit.setAttribute('data-tokens', String(d.tokens ?? 0));
            if (isQuota) hit.setAttribute('data-observed', String(d.observed));
            hit.setAttribute('data-cost-usd', String(d.costUSD ?? 0));
            hit.setAttribute('data-future', d.isFuture ? 'true' : 'false');
            hit.addEventListener('mouseenter', () => {
              highlightPulseDay(d, true);
              syncHoverBarForDay(d);
            });
            hit.addEventListener('click', () => {
              if (d.isFuture) return;
              syncSelectionInPlace(st.selectedDate === d.date ? null : d.date);
            });
            svg.appendChild(hit);
          });

          svg.addEventListener('mouseleave', () => {
            const pinnedObj = st.selectedDate ? monthDays.find(x => x.date === st.selectedDate) : null;
            if (pinnedObj) {
              highlightPulseDay(pinnedObj, false);
              hideMonthTooltip();
              syncHoverBarForDay(pinnedObj);
            } else {
              highlightPulseDay(null, false);
              syncHoverBarForDay(null);
            }
          });

          st.onMonthSelectionChange = (nextDate) => {
            updatePinnedPill(nextDate);
            const targetObj = nextDate ? monthDays.find(x => x.date === nextDate) : null;
            highlightPulseDay(targetObj, false);
            hideMonthTooltip();
            syncHoverBarForDay(targetObj);
          };

          mStage.appendChild(pinnedPill);
          mStage.appendChild(svg);
          mStage.appendChild(tipEl);

          if (st.selectedDate) {
            const initObj = monthDays.find(x => x.date === st.selectedDate);
            if (initObj) {
              updatePinnedPill(st.selectedDate);
              highlightPulseDay(initObj, false);
            }
          }
        } else if (st.monthView === 'ridgeline') {
          const weeks = omHmGroupDaysIntoWeeks(monthDays, st.monthAlignMonSun, isQuota);
          const maxWeekTotal = Math.max(isQuota ? 0.01 : 1, ...weeks.map(w => w.total));
          let latestElapsedIdx = weeks.length - 1;
          for (let i = weeks.length - 1; i >= 0; i--) {
            if (!weeks[i].isAllFuture) { latestElapsedIdx = i; break; }
          }

          const W = isMonthNarrow ? 480 : 716;
          const rowPitch = weeks.length > 5 ? 38 : 44;
          const ridgeHeight = isMonthNarrow ? 42 : 50;
          const topPad = 42;
          const bottomPad = 26;
          const H = topPad + Math.max(0, weeks.length - 1) * rowPitch + bottomPad + 12;

          const leftColW = isMonthNarrow ? 82 : 104;
          const rightColW = isMonthNarrow ? 64 : 112;
          const plotLeft = leftColW;
          const plotRight = W - rightColW;
          const plotW = Math.max(180, plotRight - plotLeft);
          const colStep = plotW / 6;
          const colX = (cIdx) => plotLeft + cIdx * colStep;
          const xHeaders = st.monthAlignMonSun ? monFirstLabels : rollingDayLabels;

          const weekdayPeers = {};
          for (const d of monthDays) {
            if (!d.isFuture && (!isQuota || d.observed)) {
              if (!weekdayPeers[d.weekday]) weekdayPeers[d.weekday] = [];
              weekdayPeers[d.weekday].push(d);
            }
          }

          const svg = createSvgNode('svg');
          svg.setAttribute('class', 'om-hm-m-svg');
          svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
          svg.setAttribute('data-om-hm-ridge-svg', 'true');
          svg.setAttribute('data-align-mode', st.monthAlignMonSun ? 'natural' : 'rolling');
          svg.setAttribute('role', 'img');
          svg.setAttribute('aria-label', omHmMonthT(st.lang, 'profile.month.viewRidgeline'));

          xHeaders.forEach((lbl, cIdx) => {
            const x = colX(cIdx);
            const gLine = createSvgNode('line');
            gLine.setAttribute('x1', x.toFixed(1));
            gLine.setAttribute('y1', String(topPad - 20));
            gLine.setAttribute('x2', x.toFixed(1));
            gLine.setAttribute('y2', String(H - bottomPad + 2));
            gLine.setAttribute('stroke', 'var(--om-hm-m-grid)');
            gLine.setAttribute('stroke-width', '1');
            svg.appendChild(gLine);

            const isWknd = st.monthAlignMonSun && (cIdx === 5 || cIdx === 6);
            const hTxt = createSvgNode('text');
            hTxt.setAttribute('x', x.toFixed(1));
            hTxt.setAttribute('y', String(H - 7));
            hTxt.setAttribute('text-anchor', 'middle');
            hTxt.setAttribute('fill', isWknd ? 'var(--om-hm-text)' : 'var(--om-hm-muted)');
            hTxt.setAttribute('font-size', isMonthNarrow ? '9.5' : '10.5');
            hTxt.setAttribute('font-weight', '500');
            hTxt.textContent = lbl;
            svg.appendChild(hTxt);
          });

          const ridgeGroups = [];
          const hitByDate = new Map();

          weeks.forEach((w, wIdx) => {
            const baseY = topPad + wIdx * rowPitch + 8;
            const isLatest = wIdx === latestElapsedIdx;
            const gradId = `${st.instanceUid}-ridge-grad-${wIdx}`;

            const grp = createSvgNode('g');
            grp.setAttribute('class', 'om-hm-m-ridge-group');
            grp.setAttribute('data-om-hm-ridge-week', String(wIdx));
            grp.setAttribute('data-week-total', String(w.total));

            const defs = createSvgNode('defs');
            const lg = createSvgNode('linearGradient');
            lg.setAttribute('id', gradId);
            lg.setAttribute('x1', '0');
            lg.setAttribute('y1', '0');
            lg.setAttribute('x2', '0');
            lg.setAttribute('y2', '1');
            const st0 = createSvgNode('stop');
            st0.setAttribute('offset', '0%');
            st0.setAttribute('stop-color', accentColor);
            st0.setAttribute('stop-opacity', isLatest ? (isLight ? '0.34' : '0.42') : (isLight ? '0.16' : '0.22'));
            const st1 = createSvgNode('stop');
            st1.setAttribute('offset', '100%');
            st1.setAttribute('stop-color', accentColor);
            st1.setAttribute('stop-opacity', '0.02');
            lg.appendChild(st0);
            lg.appendChild(st1);
            defs.appendChild(lg);
            grp.appendChild(defs);

            const bLine = createSvgNode('line');
            bLine.setAttribute('x1', String(plotLeft - 6));
            bLine.setAttribute('y1', baseY.toFixed(1));
            bLine.setAttribute('x2', String(plotRight + 6));
            bLine.setAttribute('y2', baseY.toFixed(1));
            bLine.setAttribute('stroke', 'var(--om-hm-m-grid)');
            bLine.setAttribute('stroke-width', '1');
            grp.appendChild(bLine);

            const ridgeRuns = [];
            let curRun = [];
            let lastElapsedSlotIdx = -1;
            let firstFutureSlotIdx = -1;
            let lastValidSlotIdx = -1;

            w.slots.forEach((d, cIdx) => {
              if (!d) {
                if (curRun.length) { ridgeRuns.push(curRun); curRun = []; }
                return;
              }
              lastValidSlotIdx = cIdx;
              if (!d.isFuture) {
                lastElapsedSlotIdx = cIdx;
                if (isQuota && !d.observed) {
                  if (curRun.length) { ridgeRuns.push(curRun); curRun = []; }
                  return;
                }
                const normV = scaleCtx.map(d.tokens || 0);
                curRun.push({ cIdx, day: d, x: colX(cIdx), y: baseY - normV * ridgeHeight });
              } else {
                if (curRun.length) { ridgeRuns.push(curRun); curRun = []; }
                if (firstFutureSlotIdx === -1) firstFutureSlotIdx = cIdx;
              }
            });
            if (curRun.length) ridgeRuns.push(curRun);

            const ridgeLineParts = [];
            const ridgeAreaParts = [];
            for (const run of ridgeRuns) {
              if (run.length === 1) {
                const p = run[0];
                if (isQuota && !(p.day.tokens > 0)) continue;
                const spread = isMonthNarrow ? 16 : 22;
                const lx = Math.max(plotLeft - 6, p.x - spread);
                const rx = Math.min(plotRight + 6, p.x + spread);
                const bellPath = `M ${lx.toFixed(1)} ${baseY.toFixed(1)} C ${(lx + spread * 0.45).toFixed(1)} ${baseY.toFixed(1)}, ${(p.x - spread * 0.35).toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)} C ${(p.x + spread * 0.35).toFixed(1)} ${p.y.toFixed(1)}, ${(rx - spread * 0.45).toFixed(1)} ${baseY.toFixed(1)}, ${rx.toFixed(1)} ${baseY.toFixed(1)}`;
                ridgeLineParts.push(bellPath);
                ridgeAreaParts.push(`${bellPath} Z`);
              } else if (run.length > 1) {
                const pathStr = omHmMonotoneSplinePath(run);
                const firstP = run[0];
                const lastP = run[run.length - 1];
                ridgeLineParts.push(pathStr);
                ridgeAreaParts.push(`${pathStr} L ${lastP.x.toFixed(1)} ${baseY.toFixed(1)} L ${firstP.x.toFixed(1)} ${baseY.toFixed(1)} Z`);
              }
            }
            if (ridgeAreaParts.length) {
              const aEl = createSvgNode('path');
              aEl.setAttribute('d', ridgeAreaParts.join(' '));
              aEl.setAttribute('fill', `url(#${gradId})`);
              grp.appendChild(aEl);
            }
            if (ridgeLineParts.length) {
              const lEl = createSvgNode('path');
              lEl.setAttribute('d', ridgeLineParts.join(' '));
              lEl.setAttribute('fill', 'none');
              lEl.setAttribute('stroke', accentColor);
              lEl.setAttribute('stroke-width', isLatest ? '2' : '1.45');
              lEl.setAttribute('stroke-opacity', isLatest ? '1' : '0.62');
              lEl.setAttribute('stroke-linecap', 'round');
              lEl.setAttribute('data-om-hm-ridge-line', String(wIdx));
              grp.appendChild(lEl);
            }

            if (w.isAllFuture) {
              const firstSlot = w.slots.findIndex(Boolean);
              if (firstSlot >= 0) {
                const fLine = createSvgNode('line');
                fLine.setAttribute('x1', colX(firstSlot).toFixed(1));
                fLine.setAttribute('y1', baseY.toFixed(1));
                fLine.setAttribute('x2', colX(lastValidSlotIdx).toFixed(1));
                fLine.setAttribute('y2', baseY.toFixed(1));
                fLine.setAttribute('stroke', 'var(--om-hm-m-future)');
                fLine.setAttribute('stroke-width', '1.2');
                fLine.setAttribute('stroke-dasharray', '3 4');
                grp.appendChild(fLine);
              }
            } else if (firstFutureSlotIdx >= 0 && lastElapsedSlotIdx >= 0) {
              const fLine = createSvgNode('line');
              fLine.setAttribute('x1', colX(lastElapsedSlotIdx).toFixed(1));
              fLine.setAttribute('y1', baseY.toFixed(1));
              fLine.setAttribute('x2', colX(lastValidSlotIdx).toFixed(1));
              fLine.setAttribute('y2', baseY.toFixed(1));
              fLine.setAttribute('stroke', 'var(--om-hm-m-future)');
              fLine.setAttribute('stroke-width', '1.2');
              fLine.setAttribute('stroke-dasharray', '3 4');
              grp.appendChild(fLine);
            }

            w.slots.forEach((d, cIdx) => {
              if (!d) return;
              const cx = colX(cIdx);
              const isMissing = isQuota && !d.isFuture && !d.observed;
              const cy = (d.isFuture || isMissing) ? baseY : (baseY - scaleCtx.map(d.tokens || 0) * ridgeHeight);

              if (d.isFuture) {
                const fDot = createSvgNode('circle');
                fDot.setAttribute('cx', cx.toFixed(1));
                fDot.setAttribute('cy', baseY.toFixed(1));
                fDot.setAttribute('r', '1.7');
                fDot.setAttribute('fill', 'var(--om-hm-m-faint)');
                fDot.setAttribute('opacity', '0.55');
                grp.appendChild(fDot);
              } else if (isMissing) {
                qm.appendUnobservedDot(grp, createSvgNode, cx, baseY, d.date);
              } else {
                const normV = scaleCtx.map(d.tokens || 0);
                const r = d.tokens > 0 ? (2.3 + normV * 2.1) : 2.1;
                if (d.isToday) {
                  const tRing = createSvgNode('circle');
                  tRing.setAttribute('class', 'om-hm-m-today-ring');
                  tRing.setAttribute('cx', cx.toFixed(1));
                  tRing.setAttribute('cy', cy.toFixed(1));
                  tRing.setAttribute('r', '4.8');
                  tRing.setAttribute('fill', 'none');
                  tRing.setAttribute('stroke', accentColor);
                  tRing.setAttribute('stroke-width', '1.3');
                  tRing.setAttribute('data-om-hm-today-beacon', d.date);
                  grp.appendChild(tRing);
                }
                if (st.selectedDate === d.date) {
                  const pHalo = createSvgNode('circle');
                  pHalo.setAttribute('cx', cx.toFixed(1));
                  pHalo.setAttribute('cy', cy.toFixed(1));
                  pHalo.setAttribute('r', '7.2');
                  pHalo.setAttribute('fill', accentColor);
                  pHalo.setAttribute('fill-opacity', '0.24');
                  grp.appendChild(pHalo);
                }
                const dot = createSvgNode('circle');
                dot.setAttribute('cx', cx.toFixed(1));
                dot.setAttribute('cy', cy.toFixed(1));
                dot.setAttribute('r', r.toFixed(2));
                dot.setAttribute('fill', d.tokens > 0 ? accentColor : 'var(--om-hm-m-zero)');
                dot.setAttribute('fill-opacity', d.tokens > 0 ? (isLatest ? '1' : '0.82') : '1');
                dot.setAttribute('stroke', 'var(--om-hm-m-card)');
                dot.setAttribute('stroke-width', '1.25');
                grp.appendChild(dot);
              }

              const hit = createSvgNode('circle');
              hit.setAttribute('cx', cx.toFixed(1));
              hit.setAttribute('cy', cy.toFixed(1));
              hit.setAttribute('r', isMonthNarrow ? '13' : '16');
              hit.setAttribute('fill', 'transparent');
              hit.style.cursor = 'pointer';
              hit.setAttribute('data-om-hm-month-day', d.date);
              hit.setAttribute('data-date', d.date);
              hit.setAttribute('data-week-idx', String(wIdx));
              hit.setAttribute('data-tokens', String(d.tokens ?? 0));
              if (isQuota) hit.setAttribute('data-observed', String(d.observed));
              hit.setAttribute('data-cost-usd', String(d.costUSD ?? 0));
              hit.setAttribute('data-future', d.isFuture ? 'true' : 'false');
              hitByDate.set(d.date, { hit, wIdx, dayObj: d, cx, cy });
              grp.appendChild(hit);
            });

            const leftG = createSvgNode('g');
            leftG.setAttribute('transform', `translate(6, ${baseY.toFixed(1)})`);
            if (w.hasToday) {
              const td = createSvgNode('circle');
              td.setAttribute('cx', '3');
              td.setAttribute('cy', '-3.5');
              td.setAttribute('r', '2.5');
              td.setAttribute('fill', accentColor);
              leftG.appendChild(td);
            }
            const wNumTxt = createSvgNode('text');
            wNumTxt.setAttribute('x', w.hasToday ? '9' : '0');
            wNumTxt.setAttribute('y', '0');
            wNumTxt.setAttribute('fill', w.isAllFuture ? 'var(--om-hm-m-faint)' : (isLatest ? 'var(--om-hm-text)' : 'var(--om-hm-muted)'));
            wNumTxt.setAttribute('font-size', isMonthNarrow ? '10' : '10.5');
            wNumTxt.setAttribute('font-weight', isLatest ? '600' : '500');
            wNumTxt.textContent = `W${w.weekNum}`;
            leftG.appendChild(wNumTxt);

            const wRangeTxt = createSvgNode('text');
            wRangeTxt.setAttribute('x', w.hasToday ? (isMonthNarrow ? '27' : '29') : (isMonthNarrow ? '19' : '21'));
            wRangeTxt.setAttribute('y', '0');
            wRangeTxt.setAttribute('fill', 'var(--om-hm-muted)');
            wRangeTxt.setAttribute('font-size', isMonthNarrow ? '8.5' : '9.5');
            wRangeTxt.textContent = w.rangeLabel;
            leftG.appendChild(wRangeTxt);
            grp.appendChild(leftG);

            const rightG = createSvgNode('g');
            rightG.setAttribute('transform', `translate(${(plotRight + 10).toFixed(1)}, ${baseY.toFixed(1)})`);
            if (w.isAllFuture) {
              const futTxt = createSvgNode('text');
              futTxt.setAttribute('x', '0');
              futTxt.setAttribute('y', '0');
              futTxt.setAttribute('fill', 'var(--om-hm-m-faint)');
              futTxt.setAttribute('font-size', '9.5');
              futTxt.textContent = omHmMonthT(st.lang, 'profile.month.futureWeek');
              rightG.appendChild(futTxt);
            } else {
              const totTxt = createSvgNode('text');
              totTxt.setAttribute('x', '46');
              totTxt.setAttribute('y', '0');
              totTxt.setAttribute('text-anchor', 'end');
              totTxt.setAttribute('fill', isLatest ? 'var(--om-hm-text)' : 'var(--om-hm-muted)');
              totTxt.setAttribute('font-size', isMonthNarrow ? '10' : '10.5');
              totTxt.setAttribute('font-weight', isLatest ? '600' : '500');
              totTxt.setAttribute('data-om-hm-ridge-total', 'true');
              totTxt.textContent = isQuota
                ? qm.formatTotal(w.total, w.hasEstimated, w.observedCount > 0)
                : omHmMonthFormatTokens(w.total);
              rightG.appendChild(totTxt);

              if (!isMonthNarrow) {
                const sparkMaxW = 42;
                const sparkW = Math.max(w.total > 0 ? 3 : 0, (w.total / maxWeekTotal) * sparkMaxW);
                const track = createSvgNode('rect');
                track.setAttribute('x', '52');
                track.setAttribute('y', '-6');
                track.setAttribute('width', String(sparkMaxW));
                track.setAttribute('height', '4.8');
                track.setAttribute('rx', '2.4');
                track.setAttribute('fill', 'var(--om-hm-m-elev)');
                track.setAttribute('data-om-hm-ridge-spark', 'true');
                const bar = createSvgNode('rect');
                bar.setAttribute('x', '52');
                bar.setAttribute('y', '-6');
                bar.setAttribute('width', sparkW.toFixed(1));
                bar.setAttribute('height', '4.8');
                bar.setAttribute('rx', '2.4');
                bar.setAttribute('fill', accentColor);
                bar.setAttribute('fill-opacity', isLatest ? '0.95' : '0.55');
                rightG.appendChild(track);
                rightG.appendChild(bar);
              }
            }
            grp.appendChild(rightG);

            svg.appendChild(grp);
            ridgeGroups.push(grp);
          });

          const focusRidge = (wIdx, dayObj, cx, cy, showTip = true) => {
            ridgeGroups.forEach((g, idx) => {
              if (idx === wIdx) g.classList.remove('is-dimmed');
              else g.classList.add('is-dimmed');
            });
            if (!dayObj) return;
            syncHoverBarForDay(dayObj);
            if (!showTip) return;

            let exL = '';
            let exR = '';
            if (!dayObj.isFuture && (!isQuota || dayObj.observed)) {
              const peers = (weekdayPeers[dayObj.weekday] || []).filter(p => p.date !== dayObj.date);
              if (peers.length > 0) {
                const peerAvg = peers.reduce((a, b) => a + (b.tokens || 0), 0) / peers.length;
                const diffPct = peerAvg > 0 ? Math.round(((dayObj.tokens - peerAvg) / peerAvg) * 100) : null;
                exL = omHmMonthT(st.lang, 'profile.month.sameWeekdayFmt', {
                  count: peers.length,
                  val: fmtMCompact(peerAvg)
                });
                exR = diffPct !== null
                  ? `${diffPct >= 0 ? '+' : ''}${diffPct}%`
                  : omHmMonthT(st.lang, 'profile.month.firstActiveWeekday');
              }
            }
            fillDayTooltip(dayObj, exL, exR);
            tipEl.classList.add('is-visible');
            const svgRect = readMonthSvgRect(svg, W, H);
            const stageRect = readMonthStageRect();
            const pxX = (cx / W) * (svgRect.width || W) + ((svgRect.left || 0) - (stageRect.left || 0));
            const pxY = (cy / H) * (svgRect.height || H) + ((svgRect.top || 0) - (stageRect.top || 0));
            positionMonthTooltip(pxX, pxY);
          };

          let ridgePendingEntry = null;
          let ridgeLastHoverDate = '';
          const ridgeEntries = Array.from(hitByDate.values());
          svg.addEventListener('pointermove', (ev) => {
            const clientX = Number(ev?.clientX);
            const clientY = Number(ev?.clientY);
            if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || !ridgeEntries.length) return;
            const svgRect = readMonthSvgRect(svg, W, H);
            if (!svgRect || !(svgRect.width > 0) || !(svgRect.height > 0)) return;
            const svgX = ((clientX - (svgRect.left || 0)) / svgRect.width) * W;
            const svgY = ((clientY - (svgRect.top || 0)) / svgRect.height) * H;
            let best = null;
            let bestDist = Infinity;
            for (const entry of ridgeEntries) {
              const dx = entry.cx - svgX;
              const dy = entry.cy - svgY;
              const dist = dx * dx + dy * dy;
              if (dist < bestDist) {
                bestDist = dist;
                best = entry;
              }
            }
            if (!best || (best.dayObj.date === ridgeLastHoverDate && tipEl.classList.contains('is-visible'))) return;
            ridgePendingEntry = best;
            const raf = (winRef && typeof winRef.requestAnimationFrame === 'function')
              ? winRef.requestAnimationFrame.bind(winRef)
              : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
            const flush = () => {
              mGeom.rafId = 0;
              const target = ridgePendingEntry;
              ridgePendingEntry = null;
              if (!target) return;
              ridgeLastHoverDate = target.dayObj.date;
              focusRidge(target.wIdx, target.dayObj, target.cx, target.cy, true);
            };
            if (!raf) { flush(); return; }
            if (!mGeom.rafId) mGeom.rafId = raf(flush);
          });

          const clearRidgeFocus = () => {
            ridgeGroups.forEach(g => g.classList.remove('is-dimmed'));
            hideMonthTooltip();
            syncHoverBarForDay(null);
          };

          for (const entry of hitByDate.values()) {
            entry.hit.addEventListener('mouseenter', () => {
              focusRidge(entry.wIdx, entry.dayObj, entry.cx, entry.cy, true);
            });
            entry.hit.addEventListener('click', () => {
              if (entry.dayObj.isFuture) return;
              syncSelectionInPlace(st.selectedDate === entry.dayObj.date ? null : entry.dayObj.date);
            });
          }

          svg.addEventListener('mouseleave', () => {
            const pinned = st.selectedDate ? hitByDate.get(st.selectedDate) : null;
            if (pinned) {
              focusRidge(pinned.wIdx, pinned.dayObj, pinned.cx, pinned.cy, false);
              hideMonthTooltip();
            } else {
              clearRidgeFocus();
            }
          });

          st.onMonthSelectionChange = (nextDate) => {
            updatePinnedPill(nextDate);
            const target = nextDate ? hitByDate.get(nextDate) : null;
            if (target) focusRidge(target.wIdx, target.dayObj, target.cx, target.cy, false);
            else clearRidgeFocus();
          };

          mStage.appendChild(pinnedPill);
          mStage.appendChild(svg);
          mStage.appendChild(tipEl);

          if (st.selectedDate && hitByDate.has(st.selectedDate)) {
            const initEntry = hitByDate.get(st.selectedDate);
            updatePinnedPill(st.selectedDate);
            focusRidge(initEntry.wIdx, initEntry.dayObj, initEntry.cx, initEntry.cy, false);
          }
        } else {
          const size = 296;
          const cx = size / 2;
          const cy = size / 2;
          const rInner = 68;
          const rMaxLen = 50;
          const rOuterTick = rInner + rMaxLen + 8;
          const startDeg = -84;
          const totalSweep = 342;
          const angleForIdx = (idx) => ((startDeg + (idx / Math.max(1, monthDays.length - 1)) * totalSweep) * Math.PI) / 180;

          const dialLayout = doc.createElement('div');
          dialLayout.className = 'om-hm-m-dial-layout';
          dialLayout.setAttribute('data-om-hm-dial-layout', isMonthNarrow ? 'stacked' : 'split');

          const dialLeft = doc.createElement('div');
          dialLeft.className = 'om-hm-m-dial-left';
          const dialWrap = doc.createElement('div');
          dialWrap.className = 'om-hm-m-dial-wrap';

          const svg = createSvgNode('svg');
          svg.setAttribute('class', 'om-hm-m-svg');
          svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
          svg.setAttribute('data-om-hm-dial-svg', 'true');
          svg.setAttribute('data-sweep-deg', String(totalSweep));
          svg.setAttribute('role', 'img');
          svg.setAttribute('aria-label', omHmMonthT(st.lang, 'profile.month.viewDial'));

          const outerBezel = createSvgNode('circle');
          outerBezel.setAttribute('cx', String(cx));
          outerBezel.setAttribute('cy', String(cy));
          outerBezel.setAttribute('r', String(rOuterTick - 2));
          outerBezel.setAttribute('fill', 'none');
          outerBezel.setAttribute('stroke', 'var(--om-hm-m-grid)');
          outerBezel.setAttribute('stroke-width', '1');
          svg.appendChild(outerBezel);

          const innerDisk = createSvgNode('circle');
          innerDisk.setAttribute('cx', String(cx));
          innerDisk.setAttribute('cy', String(cy));
          innerDisk.setAttribute('r', String(rInner));
          innerDisk.setAttribute('fill', 'var(--om-hm-m-card)');
          innerDisk.setAttribute('stroke', 'var(--om-hm-border)');
          innerDisk.setAttribute('stroke-width', '1.2');
          svg.appendChild(innerDisk);

          for (const tk of scaleCtx.ticks.slice(0, 3)) {
            const rr = rInner + tk.norm * rMaxLen;
            const rCircle = createSvgNode('circle');
            rCircle.setAttribute('cx', String(cx));
            rCircle.setAttribute('cy', String(cy));
            rCircle.setAttribute('r', rr.toFixed(1));
            rCircle.setAttribute('fill', 'none');
            rCircle.setAttribute('stroke', 'var(--om-hm-m-grid)');
            rCircle.setAttribute('stroke-width', '1');
            rCircle.setAttribute('stroke-dasharray', '2 3');
            svg.appendChild(rCircle);
          }

          const innerGlow = createSvgNode('circle');
          innerGlow.setAttribute('cx', String(cx));
          innerGlow.setAttribute('cy', String(cy));
          innerGlow.setAttribute('r', String(rInner - 3));
          innerGlow.setAttribute('fill', 'none');
          innerGlow.setAttribute('stroke', accentColor);
          innerGlow.setAttribute('stroke-width', '1.5');
          innerGlow.setAttribute('stroke-opacity', '0');
          svg.appendChild(innerGlow);

          const dialLabelDays = new Set([1, 5, 10, 15, 20, 25, 30]);
          if (monthDays.length === 31) dialLabelDays.add(31);

          const rayGroups = [];
          monthDays.forEach((d, idx) => {
            const ang = angleForIdx(idx);
            const cos = Math.cos(ang);
            const sin = Math.sin(ang);
            const x1 = cx + cos * rInner;
            const y1 = cy + sin * rInner;

            const g = createSvgNode('g');
            g.style.cursor = 'pointer';
            g.setAttribute('data-om-hm-month-day', d.date);
            g.setAttribute('data-date', d.date);
            g.setAttribute('data-tokens', String(d.tokens ?? 0));
            if (isQuota) g.setAttribute('data-observed', String(d.observed));
            g.setAttribute('data-cost-usd', String(d.costUSD ?? 0));
            g.setAttribute('data-future', d.isFuture ? 'true' : 'false');

            if (d.isFuture) {
              const fRay = createSvgNode('line');
              fRay.setAttribute('x1', x1.toFixed(1));
              fRay.setAttribute('y1', y1.toFixed(1));
              fRay.setAttribute('x2', (cx + cos * (rInner + 6)).toFixed(1));
              fRay.setAttribute('y2', (cy + sin * (rInner + 6)).toFixed(1));
              fRay.setAttribute('stroke', 'var(--om-hm-m-future)');
              fRay.setAttribute('stroke-width', '1.5');
              fRay.setAttribute('stroke-linecap', 'round');
              fRay.setAttribute('stroke-dasharray', '1.5 2.5');
              g.appendChild(fRay);
            } else if (isQuota && !d.observed) {
              qm.appendUnobservedDot(g, createSvgNode, cx + cos * (rInner + 3), cy + sin * (rInner + 3), d.date, 2, '1.4 1.4');
            } else if (!d.tokens || d.tokens <= 0) {
              const zDot = createSvgNode('circle');
              zDot.setAttribute('cx', (cx + cos * (rInner + 3)).toFixed(1));
              zDot.setAttribute('cy', (cy + sin * (rInner + 3)).toFixed(1));
              zDot.setAttribute('r', '2');
              zDot.setAttribute('fill', 'var(--om-hm-m-zero)');
              g.appendChild(zDot);
            } else {
              const normV = scaleCtx.map(d.tokens);
              const len = Math.max(5.5, normV * rMaxLen);
              const x2 = cx + cos * (rInner + len);
              const y2 = cy + sin * (rInner + len);
              const ray = createSvgNode('line');
              ray.setAttribute('x1', x1.toFixed(1));
              ray.setAttribute('y1', y1.toFixed(1));
              ray.setAttribute('x2', x2.toFixed(1));
              ray.setAttribute('y2', y2.toFixed(1));
              ray.setAttribute('stroke', accentColor);
              ray.setAttribute('stroke-opacity', (0.36 + normV * 0.64).toFixed(2));
              ray.setAttribute('stroke-width', (2.7 + normV * 2.1).toFixed(2));
              ray.setAttribute('stroke-linecap', 'round');
              ray.setAttribute('data-om-hm-dial-ray', d.date);
              g.appendChild(ray);

              if (d.isToday) {
                const tRing = createSvgNode('circle');
                tRing.setAttribute('class', 'om-hm-m-today-ring');
                tRing.setAttribute('cx', x2.toFixed(1));
                tRing.setAttribute('cy', y2.toFixed(1));
                tRing.setAttribute('r', '4.4');
                tRing.setAttribute('fill', 'none');
                tRing.setAttribute('stroke', accentColor);
                tRing.setAttribute('stroke-width', '1.2');
                tRing.setAttribute('data-om-hm-today-beacon', d.date);
                const tTip = createSvgNode('circle');
                tTip.setAttribute('cx', x2.toFixed(1));
                tTip.setAttribute('cy', y2.toFixed(1));
                tTip.setAttribute('r', '3.1');
                tTip.setAttribute('fill', 'var(--om-hm-m-card)');
                tTip.setAttribute('stroke', accentColor);
                tTip.setAttribute('stroke-width', '1.7');
                g.appendChild(tRing);
                g.appendChild(tTip);
              }
            }

            if (dialLabelDays.has(d.day) && !(monthDays.length === 31 && d.day === 30)) {
              const fillCol = d.isFuture ? 'var(--om-hm-m-faint)' : (d.isToday ? accentColor : 'var(--om-hm-muted)');
              const tickL = createSvgNode('line');
              tickL.setAttribute('x1', (cx + cos * (rOuterTick - 2)).toFixed(1));
              tickL.setAttribute('y1', (cy + sin * (rOuterTick - 2)).toFixed(1));
              tickL.setAttribute('x2', (cx + cos * (rOuterTick + 2)).toFixed(1));
              tickL.setAttribute('y2', (cy + sin * (rOuterTick + 2)).toFixed(1));
              tickL.setAttribute('stroke', fillCol);
              tickL.setAttribute('stroke-width', '1');
              g.appendChild(tickL);

              const tLbl = createSvgNode('text');
              tLbl.setAttribute('x', (cx + cos * (rOuterTick + 10)).toFixed(1));
              tLbl.setAttribute('y', (cy + sin * (rOuterTick + 10) + 3.2).toFixed(1));
              tLbl.setAttribute('text-anchor', 'middle');
              tLbl.setAttribute('fill', fillCol);
              tLbl.setAttribute('font-size', '9.2');
              tLbl.textContent = String(d.day);
              g.appendChild(tLbl);
            }

            const hitRay = createSvgNode('line');
            hitRay.setAttribute('x1', (cx + cos * (rInner - 4)).toFixed(1));
            hitRay.setAttribute('y1', (cy + sin * (rInner - 4)).toFixed(1));
            hitRay.setAttribute('x2', (cx + cos * (rOuterTick + 4)).toFixed(1));
            hitRay.setAttribute('y2', (cy + sin * (rOuterTick + 4)).toFixed(1));
            hitRay.setAttribute('stroke', 'transparent');
            hitRay.setAttribute('stroke-width', '11');
            g.appendChild(hitRay);

            svg.appendChild(g);
            rayGroups.push({ g, dayObj: d });
          });

          const hudEl = doc.createElement('div');
          hudEl.className = 'om-hm-m-dial-hud';
          hudEl.setAttribute('data-om-hm-dial-hud', 'true');

          dialWrap.appendChild(svg);
          dialWrap.appendChild(hudEl);
          dialLeft.appendChild(dialWrap);
          dialLayout.appendChild(dialLeft);

          const dialPanel = doc.createElement('div');
          dialPanel.className = 'om-hm-m-dial-panel';

          const totalWW = monthStats.weekdayTokens + monthStats.weekendTokens;
          const wkdayPct = totalWW > 0 ? Math.round((monthStats.weekdayTokens / totalWW) * 100) : 0;
          const wkndPct = totalWW > 0 ? (100 - wkdayPct) : 0;

          const distCard = doc.createElement('div');
          distCard.className = 'om-hm-m-dist-card';
          distCard.setAttribute('data-om-hm-dial-dist', 'true');

          const distHdr = doc.createElement('div');
          distHdr.className = 'om-hm-m-card-hdr';
          const distTitle = doc.createElement('span');
          distTitle.textContent = omHmMonthT(st.lang, 'profile.month.peakDistTitle');
          const distSub = doc.createElement('span');
          distSub.className = 'om-hm-m-card-sub';
          distSub.textContent = omHmMonthT(st.lang, 'profile.month.weekdayVsWeekend');
          distHdr.appendChild(distTitle);
          distHdr.appendChild(distSub);
          distCard.appendChild(distHdr);

          const distBar = doc.createElement('div');
          distBar.className = 'om-hm-m-dist-bar';
          const segWd = doc.createElement('div');
          segWd.className = 'om-hm-m-dist-seg';
          segWd.style.width = `${wkdayPct}%`;
          segWd.style.background = accentColor;
          const segWe = doc.createElement('div');
          segWe.className = 'om-hm-m-dist-seg';
          segWe.style.width = `${wkndPct}%`;
          segWe.style.background = `rgba(${accentRgbStr}, 0.36)`;
          distBar.appendChild(segWd);
          distBar.appendChild(segWe);
          distCard.appendChild(distBar);

          const distRows = doc.createElement('div');
          distRows.className = 'om-hm-m-dist-rows';
          for (const [label, pctVal, tok, bgCol] of [
            [omHmMonthT(st.lang, 'profile.month.weekdayLabel'), wkdayPct, monthStats.weekdayTokens, accentColor],
            [omHmMonthT(st.lang, 'profile.month.weekendLabel'), wkndPct, monthStats.weekendTokens, `rgba(${accentRgbStr}, 0.38)`]
          ]) {
            const item = doc.createElement('span');
            item.className = 'om-hm-m-dist-item';
            const dot = doc.createElement('span');
            dot.className = 'om-hm-m-dist-dot';
            dot.style.background = bgCol;
            const txt = doc.createElement('span');
            txt.textContent = `${label} ${pctVal}% · ${fmtMCompact(tok)}`;
            item.appendChild(dot);
            item.appendChild(txt);
            distRows.appendChild(item);
          }
          distCard.appendChild(distRows);
          dialPanel.appendChild(distCard);

          const peaksCard = doc.createElement('div');
          peaksCard.className = 'om-hm-m-peaks-card';
          peaksCard.setAttribute('data-om-hm-dial-peaks', 'true');
          const peaksHdr = doc.createElement('div');
          peaksHdr.className = 'om-hm-m-card-hdr';
          const peaksTitle = doc.createElement('span');
          peaksTitle.textContent = omHmMonthT(st.lang, 'profile.month.topPeaksTitle');
          const peaksSub = doc.createElement('span');
          peaksSub.className = 'om-hm-m-card-sub';
          peaksSub.textContent = omHmMonthT(st.lang, 'profile.month.topPeaksHint');
          peaksHdr.appendChild(peaksTitle);
          peaksHdr.appendChild(peaksSub);
          peaksCard.appendChild(peaksHdr);

          const peaksList = doc.createElement('div');
          peaksList.className = 'om-hm-m-peaks-list';
          const peakRowRefs = [];
          const peakMax = monthStats.top3.length ? Math.max(0.01, monthStats.top3[0].tokens) : 1;

          if (monthStats.top3.length) {
            monthStats.top3.forEach((pd, rankIdx) => {
              const rowBtn = doc.createElement('button');
              rowBtn.type = 'button';
              rowBtn.className = `om-hm-m-peak-row${st.selectedDate === pd.date ? ' is-active' : ''}`;
              rowBtn.setAttribute('data-om-hm-peak-day', pd.date);
              rowBtn.setAttribute('data-tokens', String(pd.tokens));
              rowBtn.setAttribute('data-cost-usd', String(pd.costUSD));

              const left = doc.createElement('div');
              left.className = 'om-hm-m-peak-left';
              const rank = doc.createElement('span');
              rank.className = 'om-hm-m-peak-rank';
              if (rankIdx === 0) {
                rank.style.background = accentColor;
                rank.style.color = accentOnSolid;
              }
              rank.textContent = String(rankIdx + 1);

              const info = doc.createElement('div');
              info.className = 'om-hm-m-peak-info';
              const dateEl = doc.createElement('div');
              dateEl.className = 'om-hm-m-peak-date';
              const shortDate = omHmMonthT(st.lang, 'profile.month.dateShortFmt', { m: pd.month, d: pd.day });
              dateEl.textContent = `${shortDate} · ${pd.weekday}`;
              const track = doc.createElement('div');
              track.className = 'om-hm-m-peak-bar-track';
              const fill = doc.createElement('div');
              fill.className = 'om-hm-m-peak-bar-fill';
              fill.style.width = `${Math.max(8, Math.round((pd.tokens / peakMax) * 100))}%`;
              fill.style.background = accentColor;
              fill.style.opacity = String(Math.max(0.45, 1 - rankIdx * 0.22));
              track.appendChild(fill);
              info.appendChild(dateEl);
              info.appendChild(track);
              left.appendChild(rank);
              left.appendChild(info);

              const right = doc.createElement('div');
              right.className = 'om-hm-m-peak-right';
              const valEl = doc.createElement('div');
              valEl.className = 'om-hm-m-peak-val';
              valEl.textContent = isQuota ? qm.formatAnnotated(pd.tokens, pd) : omHmShortTok(pd.tokens);
              const shareEl = doc.createElement('div');
              shareEl.className = 'om-hm-m-peak-share';
              const sharePct = monthStats.totalTokens > 0 ? ((pd.tokens / monthStats.totalTokens) * 100).toFixed(1) : '0.0';
              shareEl.textContent = isQuota
                ? `${sharePct}%`
                : `${sharePct}% · ${omHmFormatUsd(pd.costUSD)}`;
              right.appendChild(valEl);
              right.appendChild(shareEl);

              rowBtn.appendChild(left);
              rowBtn.appendChild(right);
              peaksList.appendChild(rowBtn);
              peakRowRefs.push({ btn: rowBtn, dayObj: pd });
            });
          } else {
            const noP = doc.createElement('div');
            noP.className = 'om-hm-m-card-sub';
            noP.textContent = omHmMonthT(st.lang, 'profile.month.noActiveRecords');
            peaksList.appendChild(noP);
          }

          peaksCard.appendChild(peaksList);
          dialPanel.appendChild(peaksCard);
          dialLayout.appendChild(dialPanel);
          mStage.appendChild(dialLayout);

          const monthDayByDate = new Map(monthDays.map(x => [x.date, x]));
          const hudLblEl = doc.createElement('div');
          hudLblEl.className = 'om-hm-m-dial-hud-lbl';
          const hudValEl = doc.createElement('div');
          hudValEl.className = 'om-hm-m-dial-hud-val';
          const hudSub1El = doc.createElement('div');
          hudSub1El.className = 'om-hm-m-dial-hud-sub';
          const hudSub2El = doc.createElement('div');
          hudSub2El.className = 'om-hm-m-dial-hud-sub';
          hudSub2El.style.display = 'none';
          hudEl.appendChild(hudLblEl);
          hudEl.appendChild(hudValEl);
          hudEl.appendChild(hudSub1El);
          hudEl.appendChild(hudSub2El);

          const hudInitSentinel = Symbol('hud-init');
          let lastHudDate = hudInitSentinel;

          const renderCenterHud = (dateStr) => {
            const normDate = dateStr || '';
            if (normDate === lastHudDate) return;
            if (!normDate) {
              lastHudDate = '';
              innerGlow.setAttribute('stroke-opacity', '0');
              for (let i = 0; i < rayGroups.length; i++) {
                rayGroups[i].g.style.opacity = '1';
              }
              for (let i = 0; i < peakRowRefs.length; i++) {
                peakRowRefs[i].btn.classList.remove('is-active');
              }
              hudEl.setAttribute('data-hud-date', '');
              hudLblEl.textContent = omHmMonthT(st.lang, 'profile.month.monthTotal');
              hudValEl.style.fontSize = '';
              hudValEl.textContent = isQuota
                ? qm.formatTotal(monthStats.totalTokens, monthStats.hasEstimated, monthStats.observedCount > 0)
                : omHmShortTok(monthStats.totalTokens);
              hudSub1El.textContent = isQuota && !monthStats.observedCount ? qm.label('missing') : omHmMonthT(st.lang, 'profile.month.activeDaysFmt', {
                active: monthStats.activeCount,
                elapsed: isQuota ? monthStats.observedCount : monthStats.elapsedCount
              });
              hudSub1El.style.display = '';
              hudSub2El.textContent = '';
              hudSub2El.style.display = 'none';
              return;
            }

            const d = monthDayByDate.get(normDate);
            if (!d) return;
            lastHudDate = d.date;
            hudEl.setAttribute('data-hud-date', d.date);
            innerGlow.setAttribute('stroke-opacity', d.isFuture || (isQuota && !d.observed) ? '0.18' : '0.68');
            for (let i = 0; i < rayGroups.length; i++) {
              const item = rayGroups[i];
              item.g.style.opacity = item.dayObj.date === d.date ? '1' : '0.28';
            }
            for (let i = 0; i < peakRowRefs.length; i++) {
              const r = peakRowRefs[i];
              r.btn.classList.toggle('is-active', r.dayObj.date === d.date);
            }

            const shortDate = omHmMonthT(st.lang, 'profile.month.dateShortFmt', { m: d.month, d: d.day });
            hudLblEl.textContent = `${shortDate} · ${d.weekday}`;

            if (d.isFuture) {
              hudValEl.style.fontSize = '13px';
              hudValEl.textContent = omHmMonthT(st.lang, 'profile.month.futureDate');
              hudSub1El.textContent = omHmMonthT(st.lang, 'profile.month.noRecord');
              hudSub1El.style.display = '';
              hudSub2El.textContent = '';
              hudSub2El.style.display = 'none';
              return;
            }

            if (isQuota && !d.observed) {
              hudValEl.style.fontSize = '13px';
              hudValEl.textContent = '—';
              hudSub1El.textContent = qm.label('missing');
              hudSub1El.style.display = '';
              hudSub2El.textContent = '';
              hudSub2El.style.display = 'none';
              return;
            }

            const sharePct = monthStats.totalTokens > 0 ? ((d.tokens / monthStats.totalTokens) * 100).toFixed(1) : '0.0';
            hudValEl.style.fontSize = '';
            hudValEl.textContent = isQuota ? qm.formatAnnotated(d.tokens, d) : omHmShortTok(d.tokens);
            hudSub1El.style.display = '';
            if (isQuota) {
              hudSub1El.textContent = `${omHmMonthT(st.lang, 'profile.month.sharePrefix')} ${sharePct}%`;
              if (Number.isFinite(d.subagentTokenSharePct)) {
                hudSub2El.textContent = `${qm.label('child')} ${qm.pct(d.subagentTokenSharePct)}`;
                hudSub2El.style.display = '';
              } else {
                hudSub2El.textContent = '';
                hudSub2El.style.display = 'none';
              }
            } else {
              const cacheDisp = d.cacheRate !== null ? `${d.cacheRate.toFixed(0)}%` : '0%';
              hudSub1El.textContent = `${omHmMonthT(st.lang, 'profile.month.sharePrefix')} ${sharePct}% · ${omHmFormatUsd(d.costUSD)}`;
              hudSub2El.textContent = `${omHmMonthT(st.lang, 'profile.month.cachePrefix')} ${cacheDisp}`;
              hudSub2El.style.display = '';
            }
          };

          let pendingHudPayload = null;
          let hasPendingHud = false;
          const cancelPendingHud = () => {
            pendingHudPayload = null;
            hasPendingHud = false;
            if (st.hoverRafId !== null) {
              cancelFrame(st.hoverRafId);
              st.hoverRafId = null;
            }
          };
          const flushCenterHudFrame = () => {
            st.hoverRafId = null;
            if (st.disposed || !hasPendingHud) return;
            const next = pendingHudPayload;
            pendingHudPayload = null;
            hasPendingHud = false;
            renderCenterHud(next.dateStr);
            syncHoverBarForDay(next.dayObj);
          };
          const scheduleCenterHud = (dateStr, dayObj) => {
            pendingHudPayload = { dateStr, dayObj };
            hasPendingHud = true;
            if (st.hoverRafId !== null) return;
            st.hoverRafId = scheduleFrame(flushCenterHudFrame);
          };

          rayGroups.forEach(({ g, dayObj }) => {
            g.addEventListener('mouseenter', () => {
              scheduleCenterHud(dayObj.date, dayObj);
            });
            g.addEventListener('click', () => {
              if (dayObj.isFuture) return;
              cancelPendingHud();
              syncSelectionInPlace(st.selectedDate === dayObj.date ? null : dayObj.date);
            });
          });

          svg.addEventListener('mouseleave', () => {
            const pinnedObj = st.selectedDate ? (monthDayByDate.get(st.selectedDate) || null) : null;
            scheduleCenterHud(st.selectedDate, pinnedObj);
          });

          peakRowRefs.forEach(({ btn, dayObj }) => {
            btn.addEventListener('mouseenter', () => {
              scheduleCenterHud(dayObj.date, dayObj);
            });
            btn.addEventListener('mouseleave', () => {
              const pinnedObj = st.selectedDate ? (monthDayByDate.get(st.selectedDate) || null) : null;
              scheduleCenterHud(st.selectedDate, pinnedObj);
            });
            btn.addEventListener('click', () => {
              cancelPendingHud();
              syncSelectionInPlace(st.selectedDate === dayObj.date ? null : dayObj.date);
            });
          });

          st.onMonthSelectionChange = (nextDate) => {
            cancelPendingHud();
            renderCenterHud(nextDate);
            const targetObj = nextDate ? (monthDayByDate.get(nextDate) || null) : null;
            syncHoverBarForDay(targetObj);
          };

          renderCenterHud(st.selectedDate);
        }

        shell.appendChild(mStage);

        const mLegBar = doc.createElement('div');
        mLegBar.className = 'om-hm-m-legend-bar';
        const mLegLeft = doc.createElement('div');
        mLegLeft.className = 'om-hm-m-legend-items';
        const addLeg = (dotStyle, label) => {
          const sp = doc.createElement('span');
          sp.className = 'om-hm-m-legend-item';
          const sw = doc.createElement('span');
          sw.style.cssText = dotStyle;
          const tx = doc.createElement('span');
          tx.textContent = label;
          sp.appendChild(sw);
          sp.appendChild(tx);
          mLegLeft.appendChild(sp);
        };
        if (st.monthView === 'pulse') {
          addLeg(`display:inline-block;width:10px;height:2.5px;border-radius:99px;background:${accentColor};`, omHmMonthT(st.lang, 'profile.month.legendPulse'));
          addLeg('display:inline-block;width:7px;height:7px;border-radius:99px;background:var(--om-hm-m-zero);', omHmMonthT(st.lang, 'profile.month.legendZero'));
          if (isQuota) addLeg('display:inline-block;width:7px;height:7px;border-radius:99px;border:1px dashed var(--om-hm-m-future);', qm.label('unobserved'));
          addLeg('display:inline-block;width:12px;height:0;border-top:1.5px dashed var(--om-hm-m-future);', omHmMonthT(st.lang, 'profile.month.legendFuture'));
          addLeg(`display:inline-block;width:12px;height:0;border-top:1.5px dashed ${accentColor};`, omHmMonthT(st.lang, 'profile.month.legendAvg'));
        } else if (st.monthView === 'ridgeline') {
          addLeg(`display:inline-block;width:10px;height:7px;border-radius:2px;background:${accentColor};`, omHmMonthT(st.lang, 'profile.month.legendLatestWeek'));
          addLeg(`display:inline-block;width:10px;height:7px;border-radius:2px;background:${accentColor};opacity:0.35;`, omHmMonthT(st.lang, 'profile.month.legendPastWeeks'));
          if (isQuota) addLeg('display:inline-block;width:7px;height:7px;border-radius:99px;border:1px dashed var(--om-hm-m-future);', qm.label('unobserved'));
          addLeg('display:inline-block;width:12px;height:0;border-top:1.5px dashed var(--om-hm-m-future);', omHmMonthT(st.lang, 'profile.month.legendFuture'));
        } else {
          addLeg(`display:inline-block;width:7px;height:7px;border-radius:99px;background:${accentColor};`, omHmMonthT(st.lang, 'profile.month.legendDialStart'));
          addLeg('display:inline-block;width:7px;height:7px;border-radius:99px;background:var(--om-hm-m-zero);', omHmMonthT(st.lang, 'profile.month.legendZero'));
          if (isQuota) addLeg('display:inline-block;width:7px;height:7px;border-radius:99px;border:1px dashed var(--om-hm-m-future);', qm.label('unobserved'));
          addLeg('display:inline-block;width:12px;height:0;border-top:1.5px dashed var(--om-hm-m-future);', omHmMonthT(st.lang, 'profile.month.legendFuture'));
        }

        const envBadge = doc.createElement('span');
        envBadge.className = 'om-hm-m-envelope-badge';
        envBadge.setAttribute('data-om-hm-month-envelope', 'true');
        envBadge.textContent = scaleCtx.envelopeLabel;

        mLegBar.appendChild(mLegLeft);
        mLegBar.appendChild(envBadge);
        shell.appendChild(mLegBar);

        stageEl.appendChild(shell);
        renderDayDetailInPlace();
      }
    } else if (st.range === 'year') {
      const thisYear = win.today.getFullYear();
      const thisMonth = win.today.getMonth();
      const monthsData = [];
      let yearTotalTok = 0;
      let yearTotalCost = 0;
      let yearObservedDays = 0;
      let yearHasEstimated = false;
      let yearHasReset = false;
      let maxMonthTok = 0;
      let peakMonthIdx = -1;

      for (let m = 0; m < 12; m++) {
        const daysCount = new Date(win.targetYear, m + 1, 0).getDate();
        let mTokens = 0;
        let mCost = 0;
        let mActiveDays = 0;
        let mObservedDays = 0;
        let mZeroPastDays = 0;
        let mElapsedDays = 0;
        let mHasEst = false;
        let mHasReset = false;
        let mPeakDay = null;
        const mDays = [];
        for (let d = 1; d <= daysCount; d++) {
          const dateObj = new Date(win.targetYear, m, d);
          const k = omHmFormatYmd(dateObj);
          summaryDateKeys.push(k);
          const rec = ensureDayRecord(k);
          const isFut = k > win.todayKey;
          const qMeta = isQuota ? qm.getDayMeta(k) : null;
          const observed = isQuota ? (!isFut && qMeta.observed) : !isFut;
          const val = isQuota ? (observed ? qm.getDayValue(k) : 0) : rec.total;
          if (!isFut) mElapsedDays += 1;
          if (observed) {
            mObservedDays += 1;
            if (qMeta?.estimated) mHasEst = true;
            if (qMeta?.resetCrossed) mHasReset = true;
          }
          if (!isFut && observed && val > 0) {
            mTokens += val;
            mCost += rec.costUSD;
            mActiveDays += 1;
            if (!mPeakDay || val > mPeakDay.tokens) {
              mPeakDay = { date: k, shortStr: omHmFormatShortDot(k), tokens: val };
            }
          } else if (!isFut && observed && val === 0 && (!win.firstStr || k >= win.firstStr)) {
            mZeroPastDays += 1;
          }
          mDays.push({ date: k, day: d, tokens: isFut || !observed ? 0 : val, observed, isFuture: isFut });
        }
        const fiveWeeks = [0, 1, 2, 3, 4]
          .map((wi) => {
            const sub = mDays.slice(wi * 7, (wi + 1) * 7);
            const sumW = sub.reduce((s, x) => s + (x.observed ? x.tokens : 0), 0);
            const obsW = sub.filter(x => x.observed).length;
            return {
              label: `W${wi + 1}`,
              tokens: sumW,
              observedCount: obsW,
              allFuture: sub.length > 0 && sub.every(x => x.isFuture)
            };
          })
          .filter((_, wi) => mDays.length > wi * 7);

        const isCurrent = (win.targetYear === thisYear && m === thisMonth);
        const isFuture = (win.targetYear > thisYear || (win.targetYear === thisYear && m > thisMonth));
        const ym = `${win.targetYear}-${String(m + 1).padStart(2, '0')}`;
        yearTotalTok += mTokens;
        yearTotalCost += mCost;
        yearObservedDays += mObservedDays;
        if (mHasEst) yearHasEstimated = true;
        if (mHasReset) yearHasReset = true;
        if (!isFuture && mTokens > maxMonthTok) {
          maxMonthTok = mTokens;
          peakMonthIdx = m;
        }
        monthsData.push({
          ym,
          monthIndex: m,
          monthNum: m + 1,
          monthName: omHmFormatMonthShort(m + 1),
          tokens: mTokens,
          costUSD: mCost,
          activeDays: mActiveDays,
          observedDays: mObservedDays,
          zeroPastDays: mZeroPastDays,
          elapsedDays: mElapsedDays,
          daysCount,
          fiveWeeks,
          peakDay: mPeakDay,
          hasEstimated: mHasEst,
          hasReset: mHasReset,
          isCurrent,
          isFuture,
          isPeak: false,
          mom: null
        });
      }

      const prevYearDec = (() => {
        const prevY = win.targetYear - 1;
        let decTokens = 0;
        let decObservedDays = 0;
        for (let d = 1; d <= 31; d++) {
          const k = omHmFormatYmd(new Date(prevY, 11, d));
          const isFut = k > win.todayKey;
          if (isQuota) {
            const qMeta = qm.getDayMeta(k);
            const observed = !isFut && qMeta.observed;
            if (observed) {
              decObservedDays += 1;
              const val = qm.getDayValue(k);
              if (val > 0) decTokens += val;
            }
          } else if (!isFut) {
            decObservedDays += 1;
            const base = norm.merged[k];
            const val = Number(base?.total || 0);
            if (val > 0) decTokens += val;
          }
        }
        return { tokens: decTokens, observedDays: decObservedDays };
      })();

      monthsData.forEach((m, idx) => {
        m.isPeak = Boolean(idx === peakMonthIdx && m.tokens > 0);
        const prev = idx === 0 ? prevYearDec : monthsData[idx - 1];
        const prevOk = prev && prev.tokens > 0 && (!isQuota || prev.observedDays > 0);
        const curOk = m.tokens > 0 && (!isQuota || m.observedDays > 0);
        if (prevOk && curOk) {
          m.mom = Math.round(((m.tokens - prev.tokens) / prev.tokens) * 100);
        }
      });

      const fmtYVal = (v) => isQuota ? qm.formatShort(v) : omHmShortTok(v);
      const fmtYCompact = (v) => isQuota ? qm.formatCompact(v) : omHmShortTok(v);
      const fmtYTotal = (v, est, hasObs = true) => isQuota
        ? qm.formatTotal(v, est, hasObs)
        : omHmShortTok(v);

      const curMonthObj = monthsData.find(m => m.isCurrent) || null;
      let curMonthRemDays = 0;
      let projectedRemainTok = 0;
      let paceMethodLabel = '';
      if (curMonthObj && curMonthObj.daysCount > curMonthObj.elapsedDays) {
        curMonthRemDays = curMonthObj.daysCount - curMonthObj.elapsedDays;
        const collectRecentPace = (lookbackDays) => {
          let sumT = 0;
          let cnt = 0;
          for (let i = 0; i < lookbackDays; i++) {
            const dk = omHmFormatYmd(omHmAddDays(win.today, -i));
            if (isQuota) {
              if (qm.isObserved(dk)) {
                sumT += qm.getDayValue(dk) || 0;
                cnt += 1;
              }
            } else {
              const r = ensureDayRecord(dk);
              if (r.total > 0) { sumT += r.total; cnt += 1; }
            }
          }
          return cnt > 0 ? (sumT / cnt) : 0;
        };
        const avg30 = collectRecentPace(30);
        const avg7 = collectRecentPace(7);
        const avgMonth = isQuota
          ? (curMonthObj.observedDays > 0 ? (curMonthObj.tokens / curMonthObj.observedDays) : 0)
          : (curMonthObj.activeDays > 0 ? (curMonthObj.tokens / curMonthObj.activeDays) : 0);
        const dailyPace = avg30 > 0 ? avg30 : (avg7 > 0 ? avg7 : avgMonth);
        paceMethodLabel = avg30 > 0
          ? omHmTr('hmDyn.pace30d', null, '30d active pace')
          : (avg7 > 0 ? omHmTr('hmDyn.pace7d', null, '7d active pace') : omHmTr('hmDyn.paceMonth', null, 'Month pace'));
        if (dailyPace > 0) {
          projectedRemainTok = isQuota
            ? Number((dailyPace * curMonthRemDays).toFixed(2))
            : Math.round(dailyPace * curMonthRemDays);
        }
      }
      const projectedYearTok = yearTotalTok + projectedRemainTok;

      const quarters = [0, 1, 2, 3].map((qi) => {
        const qMonths = monthsData.slice(qi * 3, qi * 3 + 3);
        const qTok = qMonths.reduce((s, x) => s + x.tokens, 0);
        const qCost = qMonths.reduce((s, x) => s + x.costUSD, 0);
        const qObs = qMonths.reduce((s, x) => s + x.observedDays, 0);
        const qEst = qMonths.some(x => x.hasEstimated);
        const qRange = `${qMonths[0]?.monthName || ''}–${qMonths[qMonths.length - 1]?.monthName || ''}`;
        return {
          qIdx: qi,
          code: `Q${qi + 1}`,
          title: omHmIsolateRtl(`Q${qi + 1} · ${qRange}`, st.lang),
          months: qMonths,
          tokens: qTok,
          costUSD: qCost,
          observedDays: qObs,
          hasEstimated: qEst
        };
      });
      let activeQIdx = Math.floor(thisMonth / 3);
      let maxQTok = -1;
      for (const q of quarters) {
        if (q.tokens > maxQTok && q.tokens > 0) {
          maxQTok = q.tokens;
          activeQIdx = q.qIdx;
        }
      }
      const activeQuarter = quarters[activeQIdx];
      const monthQLevel = omHmCreateQuantileLevelFn(monthsData.map(m => m.tokens).filter(v => v > 0));

      const defaultSelYm = (st.selectedMonthKey && monthsData.some(m => m.ym === st.selectedMonthKey))
        ? st.selectedMonthKey
        : ((curMonthObj && curMonthObj.tokens > 0) ? curMonthObj.ym : (monthsData[peakMonthIdx]?.ym || activeQuarter.months[2].ym));

      const renderYearMonthDetail = () => {
        detailSlot.replaceChildren();
        if (!st.selectedMonthKey) return;
        const mItem = monthsData.find(x => x.ym === st.selectedMonthKey);
        if (!mItem) return;
        const detail = doc.createElement('section');
        detail.className = 'om-hm-day-detail';
        detail.setAttribute('data-om-hm-month-detail', 'true');
        detail.setAttribute('data-month-key', mItem.ym);
        const dHdr = doc.createElement('div');
        dHdr.className = 'om-hm-detail-hdr';
        const dTitle = doc.createElement('strong');
        dTitle.textContent = `${copy.monthDetailTitle} · ${mItem.ym}`;
        const actWrap = doc.createElement('div');
        actWrap.style.cssText = 'display:flex;align-items:center;gap:6px;';
        if (!mItem.isFuture) {
          const jumpBtn = doc.createElement('button');
          jumpBtn.type = 'button';
          jumpBtn.className = 'om-hm-btn';
          jumpBtn.textContent = copy.monthOpenView;
          jumpBtn.addEventListener('click', () => {
            const targetMonthOffset = (win.targetYear - thisYear) * 12 + (mItem.monthIndex - thisMonth);
            st.monthOffset = Math.min(0, targetMonthOffset);
            st.range = 'month';
            st.selectedDate = null;
            st.opts.onRangeChange?.('month');
            notifyNavState();
            renderAll();
          });
          actWrap.appendChild(jumpBtn);
        }
        const closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'om-hm-btn';
        closeBtn.textContent = copy.detailClose;
        closeBtn.addEventListener('click', () => {
          st.selectedMonthKey = null;
          notifyNavState();
          renderAll();
        });
        actWrap.appendChild(closeBtn);
        dHdr.appendChild(dTitle);
        dHdr.appendChild(actWrap);
        detail.appendChild(dHdr);

        const statGrid = doc.createElement('div');
        statGrid.className = 'om-hm-detail-grid';
        const detailRows = isQuota ? [
          [qm.label('total'), fmtYTotal(mItem.tokens, mItem.hasEstimated, mItem.observedDays > 0)],
          [copy.summaryDailyAvgPrefix, mItem.observedDays > 0 ? fmtYCompact(mItem.tokens / mItem.observedDays) : '—'],
          [copy.weekActiveDays, `${mItem.activeDays} / ${mItem.observedDays}`],
          [qm.label('reset'), mItem.hasReset ? qm.label('reset') : '—']
        ] : [
          [copy.detailTotal, omHmShortTok(mItem.tokens)],
          [copy.detailCost, omHmFormatUsd(mItem.costUSD)],
          [copy.weekDailyAvg, omHmFormatUsd(mItem.costUSD / Math.max(1, mItem.elapsedDays || mItem.daysCount))],
          [copy.weekActiveDays, `${mItem.activeDays} / ${mItem.daysCount}`]
        ];
        for (const [k, v] of detailRows) {
          const sb = doc.createElement('div');
          sb.className = 'om-hm-detail-stat';
          const ke = doc.createElement('div');
          ke.className = 'om-hm-detail-k';
          ke.textContent = k;
          const ve = doc.createElement('div');
          ve.className = 'om-hm-detail-v';
          ve.textContent = v;
          sb.appendChild(ke);
          sb.appendChild(ve);
          statGrid.appendChild(sb);
        }
        detail.appendChild(statGrid);
        detailSlot.appendChild(detail);
      };

      const yearContainer = doc.createElement('div');
      yearContainer.setAttribute('data-om-hm-yearly', 'true');
      yearContainer.setAttribute('data-year-total', String(yearTotalTok));

      if (activeSubviewId === 'yearly_2') {
        yearContainer.setAttribute('data-om-v-yearly-bento', 'true');
        const grid = doc.createElement('div');
        grid.className = 'om-v-y2-grid';

        const leftCol = doc.createElement('div');
        leftCol.className = 'om-v-y2-left';
        const otherQuarters = quarters.filter(q => q.qIdx !== activeQIdx);
        for (const qItem of otherQuarters) {
          const qCard = doc.createElement('div');
          qCard.className = 'om-v-y2-qcard';
          const info = doc.createElement('div');
          const qt = doc.createElement('div');
          qt.style.cssText = 'font-size:12px;font-weight:450;color:var(--om-hm-text);';
          qt.textContent = qItem.title;
          const qs = doc.createElement('div');
          qs.style.cssText = 'font-size:11px;color:var(--om-hm-muted);margin-top:2px;font-variant-numeric:tabular-nums;';
          qs.textContent = isQuota
            ? (qItem.observedDays > 0
              ? omHmIsolateRtl(`${fmtYTotal(qItem.tokens, qItem.hasEstimated, true)} · ${qm.label('observedDays', { observed: qItem.observedDays })}`, st.lang)
              : qm.label('missing'))
            : (qItem.tokens > 0
              ? omHmIsolateRtl(`${omHmShortTok(qItem.tokens)} · ${omHmFormatUsd(qItem.costUSD, st.lang)}`, st.lang)
              : omHmTr('hmDyn.inactive0', null, '0 tok · Inactive'));
          info.appendChild(qt);
          info.appendChild(qs);

          const mRow = doc.createElement('div');
          mRow.className = 'om-v-y2-qmonths';
          for (const m of qItem.months) {
            const mb = doc.createElement('button');
            mb.type = 'button';
            mb.className = `om-v-y2-mbtn${defaultSelYm === m.ym ? ' is-selected' : ''}`;
            mb.setAttribute('data-om-hm-year-month', m.ym);
            mb.setAttribute('data-month', String(m.monthNum));
            mb.setAttribute('data-tokens', String(m.tokens));
            if (m.isFuture) {
              mb.style.background = 'transparent';
              mb.style.border = '1px dashed var(--om-v-future-border)';
            } else if (m.tokens > 0) {
              mb.style.background = `var(--om-v-lvl-${monthQLevel(m.tokens)})`;
              mb.style.color = '#ffffff';
              mb.style.border = 'none';
            }
            mb.textContent = m.monthName;
            mb.title = isQuota
              ? `${m.ym} · ${fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0)}`
              : `${m.ym} · ${omHmShortTok(m.tokens)} Tokens`;
            bindHoverPreview(mb, () => mb.title);
            mb.addEventListener('click', () => {
              st.selectedMonthKey = st.selectedMonthKey === m.ym ? null : m.ym;
              notifyNavState();
              renderAll();
            });
            mRow.appendChild(mb);
          }
          qCard.appendChild(info);
          qCard.appendChild(mRow);
          leftCol.appendChild(qCard);
        }

        const rightCol = doc.createElement('div');
        rightCol.className = 'om-v-y2-active';
        const rHdr = doc.createElement('div');
        rHdr.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:8px;';
        const rHdrL = doc.createElement('div');
        const rTitleRow = doc.createElement('div');
        rTitleRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
        const rTitle = doc.createElement('span');
        rTitle.style.cssText = 'font-size:13.5px;font-weight:500;color:var(--om-hm-text);';
        rTitle.textContent = activeQuarter.title;
        const qSharePct = yearTotalTok > 0 ? ((activeQuarter.tokens / yearTotalTok) * 100).toFixed(1) : '0.0';
        const rBadge = doc.createElement('span');
        rBadge.className = 'om-v-badge';
        rBadge.textContent = omHmTr('hmDyn.pctOfYear', { pct: qSharePct }, `${qSharePct}% of year`);
        rTitleRow.appendChild(rTitle);
        rTitleRow.appendChild(rBadge);
        const rSub = doc.createElement('div');
        rSub.style.cssText = 'font-size:11px;color:var(--om-hm-muted);margin-top:3px;';
        rSub.textContent = norm.hasFirstUse
          ? omHmTr('hmDyn.firstActiveQ', { date: norm.earliestDate }, `First active ${norm.earliestDate}`)
          : omHmTr('hmDyn.activeQOverview', null, 'Active quarter overview');
        rHdrL.appendChild(rTitleRow);
        rHdrL.appendChild(rSub);

        const rHdrR = doc.createElement('div');
        rHdrR.style.cssText = 'text-align:right;font-variant-numeric:tabular-nums;';
        const rTot = doc.createElement('div');
        rTot.style.cssText = 'font-size:15px;font-weight:500;color:var(--om-hm-text);';
        if (isQuota) rTot.setAttribute('data-qa-period-total', 'true');
        rTot.textContent = fmtYTotal(activeQuarter.tokens, activeQuarter.hasEstimated, activeQuarter.observedDays > 0);
        const rCost = doc.createElement('div');
        rCost.style.cssText = 'font-size:11px;color:var(--om-v-accent);';
        rCost.textContent = isQuota
          ? qm.label('observedDays', { observed: activeQuarter.observedDays })
          : omHmFormatUsd(activeQuarter.costUSD);
        rHdrR.appendChild(rTot);
        rHdrR.appendChild(rCost);
        rHdr.appendChild(rHdrL);
        rHdr.appendChild(rHdrR);
        rightCol.appendChild(rHdr);

        const maxQuarterBarScale = Math.max(isQuota ? 0.01 : 1, ...activeQuarter.months.map(m => m.tokens + (m.isCurrent ? projectedRemainTok : 0)));
        const mList = doc.createElement('div');
        mList.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
        for (const m of activeQuarter.months) {
          const mRow = doc.createElement('div');
          mRow.className = `om-v-y2-mrow${defaultSelYm === m.ym ? ' is-selected' : ''}`;
          mRow.setAttribute('data-om-hm-year-month', m.ym);
          mRow.setAttribute('data-month', String(m.monthNum));
          mRow.setAttribute('data-tokens', String(m.tokens));

          const topLine = doc.createElement('div');
          topLine.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;margin-bottom:6px;flex-wrap:wrap;font-variant-numeric:tabular-nums;';
          const tl = doc.createElement('div');
          tl.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
          const ml = doc.createElement('strong');
          ml.style.color = 'var(--om-hm-text)';
          ml.textContent = m.monthName;
          const meta = doc.createElement('span');
          meta.style.cssText = 'font-size:10.5px;color:var(--om-hm-muted);';
          const mShare = yearTotalTok > 0 ? ((m.tokens / yearTotalTok) * 100).toFixed(1) : '0.0';
          meta.textContent = isQuota && !m.observedDays ? qm.label('missing')
            : omHmIsolateRtl(`${omHmTr('hmDyn.activeRatio', { active: m.activeDays, total: isQuota ? m.observedDays : m.daysCount }, `Active ${m.activeDays}/${isQuota ? m.observedDays : m.daysCount}d`)} · ${mShare}%`, st.lang);
          tl.appendChild(ml);
          tl.appendChild(meta);
          if (m.mom !== null) {
            const momB = doc.createElement('span');
            momB.className = 'om-v-badge';
            momB.textContent = omHmIsolateRtl(`${omHmTr('hmDyn.momPrefix', null, 'MoM ')}${m.mom >= 0 ? '+' : ''}${m.mom}%`, st.lang);
            tl.appendChild(momB);
          }
          const tr = doc.createElement('span');
          tr.style.cssText = 'font-weight:500;color:var(--om-hm-text);';
          tr.textContent = isQuota
            ? `${fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0)}${m.hasReset ? ' · ' + qm.label('reset') : ''}`
            : `${omHmShortTok(m.tokens)} (${omHmFormatUsd(m.costUSD)})`;
          topLine.appendChild(tl);
          topLine.appendChild(tr);
          mRow.appendChild(topLine);

          const track = doc.createElement('div');
          track.className = 'om-v-track';
          track.style.height = '11px';
          if (m.isFuture) {
            track.style.background = 'transparent';
            track.style.border = '1px dashed var(--om-v-future-border)';
          } else {
            const barPct = m.tokens > 0 ? Math.max(3, Math.min(100, (m.tokens / maxQuarterBarScale) * 100)) : 0;
            if (barPct > 0) {
              const fill = doc.createElement('div');
              fill.className = `om-v-track-fill${m.isPeak ? ' is-peak' : ''}`;
              fill.style.width = `${barPct.toFixed(1)}%`;
              if (m.isCurrent && projectedRemainTok > 0) fill.style.borderRadius = '999px 0 0 999px';
              track.appendChild(fill);
            }
            if (m.isCurrent && projectedRemainTok > 0) {
              const projPct = Math.max(4, Math.min(100 - barPct, (projectedRemainTok / maxQuarterBarScale) * 100));
              const hatch = doc.createElement('div');
              hatch.className = 'om-v-hatch';
              hatch.style.cssText = `height:100%;width:${projPct.toFixed(1)}%;border-radius:0 999px 999px 0;border-left:none;box-sizing:border-box;`;
              track.appendChild(hatch);
            }
          }
          mRow.appendChild(track);

          if (m.isCurrent && projectedRemainTok > 0) {
            const prevM = m.monthIndex === 0 ? prevYearDec : monthsData[m.monthIndex - 1];
            const vsPrevTxt = prevM && prevM.tokens > 0
              ? omHmIsolateRtl(`${omHmTr('hmDyn.daysElapsed', { elapsed: m.elapsedDays, total: m.daysCount }, `${m.elapsedDays}/${m.daysCount}d`)} · ${((m.tokens / prevM.tokens) * 100).toFixed(1)}%`, st.lang)
              : omHmTr('hmDyn.daysElapsed', { elapsed: m.elapsedDays, total: m.daysCount }, `${m.elapsedDays}/${m.daysCount} days elapsed`);
            const projLine = doc.createElement('div');
            projLine.style.cssText = 'margin-top:5px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:10px;color:var(--om-v-accent);font-variant-numeric:tabular-nums;';
            const pL = doc.createElement('span');
            pL.textContent = vsPrevTxt;
            const pR = doc.createElement('span');
            pR.textContent = omHmIsolateRtl(`${paceMethodLabel} · ~${fmtYCompact(m.tokens + projectedRemainTok)}`, st.lang);
            projLine.appendChild(pL);
            projLine.appendChild(pR);
            mRow.appendChild(projLine);
          }

          const mRowHover = isQuota
            ? `${m.ym} · ${fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0)}${m.hasReset ? ' · ' + qm.label('reset') : ''}`
            : `${m.ym} · ${omHmShortTok(m.tokens)} Tokens (${omHmFormatUsd(m.costUSD)})`;
          bindHoverPreview(mRow, mRowHover);
          mRow.addEventListener('click', () => {
            st.selectedMonthKey = st.selectedMonthKey === m.ym ? null : m.ym;
            notifyNavState();
            renderAll();
          });
          mList.appendChild(mRow);
        }
        rightCol.appendChild(mList);

        grid.appendChild(leftCol);
        grid.appendChild(rightCol);
        yearContainer.appendChild(grid);

        const selM = monthsData.find(m => m.ym === defaultSelYm) || activeQuarter.months[0];
        const activeMonthBadge = omHmTr('hmDyn.activeMonth', { q: activeQuarter.code }, `${activeQuarter.code} Active`);
        const idleMonthBadge = omHmTr('hmDyn.idleMonth', null, 'No usage');
        yearContainer.appendChild(createDetailBanner({
          title: omHmFormatYearMonth(win.targetYear, selM.monthNum),
          badge: selM.tokens > 0 ? activeMonthBadge : (selM.isFuture ? copy.futureTip : (isQuota && selM.observedDays === 0 ? qm.label('missing') : idleMonthBadge)),
          s1: `${isQuota ? qm.label('total') : copy.detailTotal}: ${fmtYTotal(selM.tokens, selM.hasEstimated, selM.observedDays > 0)}`,
          s2: isQuota
            ? `${copy.summaryDailyAvgPrefix}: ${selM.observedDays > 0 ? fmtYCompact(selM.tokens / selM.observedDays) : '—'}`
            : `${copy.detailCost}: ${omHmFormatUsd(selM.costUSD, st.lang)}`,
          s3: isQuota
            ? qm.label('observedDays', { observed: selM.observedDays })
            : omHmTr('hmDyn.zeroPastDays', { n: selM.zeroPastDays }, `Zero past days: ${selM.zeroPastDays}`),
          isLocked: Boolean(st.selectedMonthKey),
          onClear: st.selectedMonthKey ? () => { st.selectedMonthKey = null; notifyNavState(); renderAll(); } : null
        }));
      } else {
        yearContainer.setAttribute('data-om-v-yearly-trio', 'true');
        const topPanel = doc.createElement('div');
        topPanel.className = 'om-v-panel';
        const topHdr = doc.createElement('div');
        topHdr.className = 'om-v-micro-hdr';
        const thL = doc.createElement('span');
        const yTotalText = fmtYTotal(yearTotalTok, yearHasEstimated, yearObservedDays > 0);
        if (isQuota) {
          const yrLead = doc.createElement('span');
          yrLead.textContent = `${win.targetYear} · `;
          const yrTotSpan = doc.createElement('span');
          yrTotSpan.setAttribute('data-qa-period-total', 'true');
          yrTotSpan.textContent = yTotalText;
          thL.appendChild(yrLead);
          thL.appendChild(yrTotSpan);
          if (projectedRemainTok > 0) {
            const yrProjSpan = doc.createElement('span');
            yrProjSpan.setAttribute('data-qa-year-projected', 'true');
            yrProjSpan.textContent = omHmIsolateRtl(` · ~${fmtYCompact(projectedYearTok)}`, st.lang);
            thL.appendChild(yrProjSpan);
          }
        } else {
          thL.textContent = omHmIsolateRtl(`${win.targetYear} · ${yTotalText}${projectedRemainTok > 0 ? ` · ~${fmtYCompact(projectedYearTok)}` : ''}`, st.lang);
        }
        const thR = doc.createElement('span');
        thR.style.color = 'var(--om-hm-text)';
        const qSummaryParts = quarters.filter(q => q.tokens > 0).map(q => `${q.code} ${yearTotalTok > 0 ? ((q.tokens / yearTotalTok) * 100).toFixed(0) : 0}%`);
        thR.textContent = qSummaryParts.length ? qSummaryParts.join(' · ') : '0%';
        topHdr.appendChild(thL);
        topHdr.appendChild(thR);
        topPanel.appendChild(topHdr);

        const spec = doc.createElement('div');
        spec.className = 'om-v-spectrum';
        spec.style.height = '32px';

        let firstActiveMIdx = monthsData.findIndex(m => m.tokens > 0);
        if (firstActiveMIdx === -1) firstActiveMIdx = 12;
        const hasLeadZero = firstActiveMIdx > 0;
        const leadWidthPct = hasLeadZero ? (firstActiveMIdx === 12 ? 100 : 12) : 0;
        const activeWidthBudget = 100 - leadWidthPct;
        const denomTok = Math.max(isQuota ? 0.01 : 1, projectedYearTok);

        if (hasLeadZero) {
          const leadBtn = doc.createElement('button');
          leadBtn.type = 'button';
          leadBtn.className = 'om-v-spec-seg';
          leadBtn.style.width = `${leadWidthPct}%`;
          leadBtn.style.backgroundColor = 'var(--unused-cell)';
          leadBtn.style.border = '1px solid var(--unused-border)';
          leadBtn.style.color = 'var(--om-hm-muted)';
          const endM = firstActiveMIdx;
          leadBtn.textContent = endM === 1
            ? `${omHmFormatMonthShort(1)} (0)`
            : omHmIsolateRtl(`${omHmFormatMonthShort(1)}–${omHmFormatMonthShort(endM)} (0)`, st.lang);
          leadBtn.addEventListener('click', () => {
            st.selectedMonthKey = monthsData[endM - 1].ym;
            notifyNavState();
            renderAll();
          });
          spec.appendChild(leadBtn);
        }

        for (let mIdx = firstActiveMIdx; mIdx < 12; mIdx++) {
          const m = monthsData[mIdx];
          if (m.tokens <= 0 && !m.isCurrent) continue;
          const wPct = Math.max(4, (m.tokens / denomTok) * activeWidthBudget);
          const lv = m.tokens > 0 ? monthQLevel(m.tokens) : 0;
          const mBtn = doc.createElement('button');
          mBtn.type = 'button';
          mBtn.className = `om-v-spec-seg${defaultSelYm === m.ym ? ' is-selected' : ''}`;
          mBtn.style.width = `${wPct.toFixed(2)}%`;
          mBtn.style.backgroundColor = lv === 0 ? 'var(--unused-cell)' : `var(--om-v-lvl-${lv})`;
          mBtn.title = isQuota
            ? `${m.ym} · ${fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0)}`
            : `${m.ym} · ${omHmShortTok(m.tokens)} Tokens (${omHmFormatUsd(m.costUSD)})`;
          const mShare = yearTotalTok > 0 ? ((m.tokens / yearTotalTok) * 100).toFixed(1) : '0.0';
          const mDisp = fmtYCompact(m.tokens);
          if (wPct >= 18) mBtn.textContent = `${m.monthName} ${mDisp} (${mShare}%)`;
          else if (wPct >= 9) mBtn.textContent = `${m.monthName} ${mDisp}`;
          else mBtn.textContent = m.monthName;
          bindHoverPreview(mBtn, () => mBtn.title);
          mBtn.addEventListener('click', () => {
            st.selectedMonthKey = st.selectedMonthKey === m.ym ? null : m.ym;
            notifyNavState();
            renderAll();
          });
          spec.appendChild(mBtn);

          if (m.isCurrent && projectedRemainTok > 0) {
            const pWidth = Math.max(6, (projectedRemainTok / denomTok) * activeWidthBudget);
            const pBtn = doc.createElement('button');
            pBtn.type = 'button';
            pBtn.className = 'om-v-spec-seg om-v-hatch';
            pBtn.style.width = `${pWidth.toFixed(2)}%`;
            pBtn.style.color = 'var(--om-v-accent)';
            pBtn.title = `${paceMethodLabel} +${fmtYCompact(projectedRemainTok)}`;
            pBtn.textContent = omHmIsolateRtl(`+${fmtYCompact(projectedRemainTok)} (${curMonthRemDays}d) ↗`, st.lang);
            pBtn.addEventListener('click', () => {
              st.selectedMonthKey = m.ym;
              notifyNavState();
              renderAll();
            });
            spec.appendChild(pBtn);
          }
        }
        topPanel.appendChild(spec);
        yearContainer.appendChild(topPanel);

        const trio = doc.createElement('div');
        trio.className = 'om-v-y1-trio';
        const maxWeekInTrio = Math.max(isQuota ? 0.01 : 1, ...activeQuarter.months.flatMap(m => m.fiveWeeks.map(fw => fw.tokens)));
        const activeMonthIndicesInQ = activeQuarter.months.map((m, i) => (m.tokens > 0 ? i : -1)).filter(i => i >= 0);

        activeQuarter.months.forEach((m, idx) => {
          const isSel = defaultSelYm === m.ym;
          let stageTag;
          if (m.isFuture) stageTag = omHmTr('hmDyn.upcoming', null, 'Upcoming');
          else if (m.isCurrent) stageTag = omHmTr('hmDyn.inProgress', null, 'In Progress');
          else if (m.isPeak) stageTag = omHmTr('hmDyn.peakMonth', null, 'Peak Month');
          else if (idx === activeMonthIndicesInQ[0]) stageTag = omHmTr('hmDyn.firstMonth', null, 'First Month');
          else if (m.tokens > 0) stageTag = omHmTr('hmDyn.activeShort', null, 'Active');
          else stageTag = isQuota && m.observedDays === 0 ? qm.label('missing') : omHmTr('hmDyn.noUsageShort', null, 'No Usage');

          const avgBase = isQuota
            ? (m.observedDays > 0 ? (m.tokens / m.observedDays) : 0)
            : (m.activeDays > 0 ? (m.tokens / m.activeDays) : 0);
          const card = doc.createElement('div');
          card.className = `om-v-y1-card${isSel ? ' is-selected' : ''}`;
          card.setAttribute('data-om-hm-year-month', m.ym);
          card.setAttribute('data-month', String(m.monthNum));
          card.setAttribute('data-tokens', String(m.tokens));

          const top = doc.createElement('div');
          const cHdr = doc.createElement('div');
          cHdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;';
          const cTitle = doc.createElement('span');
          cTitle.style.cssText = 'font-size:12px;font-weight:500;color:var(--om-hm-text);';
          cTitle.textContent = `${m.monthName} · ${stageTag}`;
          const cBadge = doc.createElement('span');
          cBadge.className = 'om-v-badge';
          const avgDisp = isQuota ? (m.observedDays > 0 ? fmtYCompact(avgBase) : '—') : omHmShortTok(avgBase);
          cBadge.textContent = omHmTr('hmDyn.avgActive', { val: avgDisp }, `Avg ${avgDisp}`);
          cHdr.appendChild(cTitle);
          cHdr.appendChild(cBadge);
          top.appendChild(cHdr);

          const bigRow = doc.createElement('div');
          bigRow.style.cssText = 'display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px;font-variant-numeric:tabular-nums;';
          const bigVal = doc.createElement('span');
          bigVal.style.cssText = 'font-size:17px;font-weight:500;color:var(--om-hm-text);';
          bigVal.textContent = fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0);
          const bigCost = doc.createElement('span');
          bigCost.style.cssText = 'font-size:11.5px;color:var(--om-hm-muted);';
          bigCost.textContent = isQuota
            ? (m.observedDays ? `${m.activeDays}/${m.observedDays}d${m.hasReset ? ' · ' + qm.label('reset') : ''}` : '')
            : omHmFormatUsd(m.costUSD);
          bigRow.appendChild(bigVal);
          bigRow.appendChild(bigCost);
          top.appendChild(bigRow);

          const wksBox = doc.createElement('div');
          wksBox.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
          for (const fw of m.fiveWeeks) {
            const wRow = doc.createElement('div');
            wRow.className = 'om-v-y1-wk-row';
            const wLbl = doc.createElement('span');
            wLbl.style.color = 'var(--om-hm-muted)';
            wLbl.textContent = fw.label;
            const wTrack = doc.createElement('div');
            wTrack.className = 'om-v-track';
            wTrack.style.height = '7px';
            if (fw.allFuture) {
              wTrack.style.background = 'transparent';
              wTrack.style.border = '1px dashed var(--om-v-future-border)';
            } else if (fw.tokens > 0) {
              const wf = doc.createElement('div');
              wf.className = 'om-v-track-fill';
              wf.style.width = `${Math.max(4, Math.min(100, Math.round((fw.tokens / maxWeekInTrio) * 100)))}%`;
              wTrack.appendChild(wf);
            }
            const wVal = doc.createElement('span');
            wVal.style.cssText = `text-align:right;color:${fw.tokens > 0 ? 'var(--om-hm-text)' : 'var(--om-hm-muted)'};`;
            wVal.textContent = fw.allFuture
              ? omHmTr('hmDyn.soon', null, 'Soon')
              : (isQuota ? (fw.observedCount > 0 ? fmtYCompact(fw.tokens) : '—') : omHmShortTok(fw.tokens));
            wRow.appendChild(wLbl);
            wRow.appendChild(wTrack);
            wRow.appendChild(wVal);
            wksBox.appendChild(wRow);
          }
          top.appendChild(wksBox);

          const foot = doc.createElement('div');
          foot.style.cssText = 'margin-top:10px;padding-top:7px;border-top:1px solid var(--om-v-hairline);display:flex;justify-content:space-between;font-size:10.5px;color:var(--om-hm-muted);font-variant-numeric:tabular-nums;';
          const fL = doc.createElement('span');
          fL.textContent = omHmTr('hmDyn.peakDayColon', null, 'Peak day:');
          const fR = doc.createElement('span');
          fR.style.cssText = 'color:var(--om-hm-text);font-weight:450;';
          fR.textContent = m.peakDay ? `${m.peakDay.shortStr} · ${fmtYVal(m.peakDay.tokens)}` : '--';
          foot.appendChild(fL);
          foot.appendChild(fR);

          card.appendChild(top);
          card.appendChild(foot);
          const y1Hover = isQuota
            ? `${m.ym} · ${fmtYTotal(m.tokens, m.hasEstimated, m.observedDays > 0)}${m.hasReset ? ' · ' + qm.label('reset') : ''}`
            : `${m.ym} · ${omHmShortTok(m.tokens)} Tokens (${omHmFormatUsd(m.costUSD)})`;
          bindHoverPreview(card, y1Hover);
          card.addEventListener('click', () => {
            st.selectedMonthKey = st.selectedMonthKey === m.ym ? null : m.ym;
            notifyNavState();
            renderAll();
          });
          trio.appendChild(card);
        });
        yearContainer.appendChild(trio);
      }

      stageEl.appendChild(yearContainer);
      renderYearMonthDetail();
    } else if (st.range === 'all') {
      const startKey = omHmFormatYmd(win.winStart);
      const endKey = omHmFormatYmd(win.activeEnd);
      const summary = isQuota
        ? qm.buildCumSummary(startKey, endKey)
        : (typeof core.computeCumulativeStripSummary === 'function'
          ? core.computeCumulativeStripSummary(norm.merged, startKey, endKey)
          : omHmFallbackCumSummary(norm.merged, startKey, endKey));

      summaryDateKeys = summary.dailyEntries.map(d => d.date);
      const rangeStats = computeRangeStats(summaryDateKeys, norm);
      const fmtCShort = (v) => isQuota ? qm.formatShort(v) : omHmShortTok(v);
      const fmtCCompact = (v) => isQuota ? qm.formatCompact(v) : omHmShortTok(v);
      const fmtCMilestone = (v) => isQuota ? qm.formatCompact(v) : omHmNiceMilestoneLabel(v);

      if (st.cumLockedKey && !summary.segments.some(s => s.key === st.cumLockedKey)) {
        st.cumLockedKey = null;
        st.cumExpandedWeekKey = null;
      }
      if (st.cumHoveredKey && !summary.segments.some(s => s.key === st.cumHoveredKey)) {
        st.cumHoveredKey = null;
      }

      const rootEl = doc.createElement('div');
      rootEl.className = `om-hm-cum-root${isNarrow ? ' is-narrow' : ''}`;
      rootEl.setAttribute('data-om-hm-cum', 'true');
      rootEl.setAttribute('data-grouping', summary.grouping);
      rootEl.setAttribute('data-total-days', String(summary.totalDays));
      rootEl.setAttribute('data-interval-total', String(summary.intervalTotal));

      const cumSpansMultiYear = Boolean(
        summary.startDate && summary.endDate
        && String(summary.startDate).slice(0, 4) !== String(summary.endDate).slice(0, 4)
      );
      const fmtCumShort = (ymd) => omHmFormatShortDot(ymd, cumSpansMultiYear);

      let runCum = 0;
      const spanEntries = summary.dailyEntries.map((de, idx) => {
        const fullRec = ensureDayRecord(de.date);
        const observed = isQuota ? Boolean(de.observed) : true;
        const tok = isQuota ? (observed ? Number(de.tokens || 0) : 0) : Number(de.tokens || fullRec.total || 0);
        if (observed) runCum += tok;
        const baseLv = observed ? activeScaleSpec.resolveLevel(tok) : 0;
        return {
          idx,
          date: de.date,
          shortStr: fmtCumShort(de.date),
          tokens: tok,
          observed,
          estimated: Boolean(de.estimated),
          resetCrossed: Boolean(de.resetCrossed),
          input: fullRec.input || 0,
          cache: fullRec.cache || 0,
          output: fullRec.output || 0,
          costUSD: fullRec.costUSD || 0,
          cumTokens: runCum,
          level: baseLv,
          baseLevel: baseLv
        };
      });

      const renderCumEmpty = () => {
        const emptyBox = doc.createElement('div');
        emptyBox.className = 'om-hm-cum-empty';
        emptyBox.setAttribute('data-om-hm-cum-empty', 'true');
        const et = doc.createElement('div');
        et.className = 'om-hm-cum-empty-title';
        et.textContent = isQuota ? qm.label('missing') : copy.cumEmptyTitle;
        const es = doc.createElement('div');
        es.className = 'om-hm-cum-empty-sub';
        es.textContent = isQuota ? qm.label('empty') : omHmFmtTpl(copy.cumEmptySub, { days: summary.totalDays });
        emptyBox.appendChild(et);
        emptyBox.appendChild(es);
        rootEl.appendChild(emptyBox);
      };

      if (activeSubviewId === 'cum_2') {
        rootEl.setAttribute('data-om-v-cum-milestones', 'true');
        if (summary.intervalTotal <= 0) {
          renderCumEmpty();
        } else {
          const { cuts, nextTarget } = isQuota
            ? qm.buildAdaptiveMilestones(summary.intervalTotal)
            : omHmComputeAdaptiveMilestones(summary.intervalTotal);
          const stages = [];
          let prevCut = 0;
          let prevIdx = 0;
          for (let si = 0; si < cuts.length; si++) {
            const targetCut = cuts[si];
            let endIdx = spanEntries.length - 1;
            if (si < cuts.length - 1) {
              const found = spanEntries.findIndex((e, idx) => idx >= prevIdx && e.cumTokens >= targetCut);
              endIdx = found >= 0 ? found : Math.min(spanEntries.length - 1, prevIdx);
            }
            const slice = spanEntries.slice(prevIdx, Math.max(prevIdx + 1, endIdx + 1));
            const obsInSlice = isQuota ? slice.filter(x => x.observed).length : slice.length;
            const sDays = Math.max(1, isQuota ? (obsInSlice || slice.length) : slice.length);
            const addedTok = slice.reduce((s, x) => s + (x.observed ? x.tokens : 0), 0);
            const addedCost = slice.reduce((s, x) => s + x.costUSD, 0);
            const avgTok = addedTok / sDays;
            const spanLbl = slice.length > 0
              ? omHmIsolateRtl(`${slice[0].shortStr} – ${slice[slice.length - 1].shortStr}`, st.lang)
              : '--';
            const rangeLbl = omHmIsolateRtl(`${fmtCMilestone(prevCut)} → ${si === cuts.length - 1 ? fmtCCompact(summary.intervalTotal) : fmtCMilestone(targetCut)}`, st.lang);
            stages.push({
              id: si,
              range: rangeLbl,
              tag: `#${si + 1}`,
              span: spanLbl,
              days: slice.length,
              observedDays: obsInSlice,
              addedTokens: addedTok,
              costUSD: addedCost,
              avgTokens: avgTok,
              level: Math.min(5, si + 1)
            });
            prevCut = targetCut;
            prevIdx = Math.min(spanEntries.length - 1, endIdx + 1);
          }

          const selIdx = Math.max(0, Math.min(stages.length - 1, st.cumStageIdx));
          const maxAvgTok = Math.max(isQuota ? 0.01 : 1, ...stages.map(s => s.avgTokens));

          const grid = doc.createElement('div');
          grid.className = 'om-v-c2-grid';
          for (const stg of stages) {
            const isSel = stg.id === selIdx;
            const card = doc.createElement('button');
            card.type = 'button';
            card.className = `om-v-c2-card${isSel ? ' is-selected' : ''}`;
            card.setAttribute('data-milestone-stage', String(stg.id));

            const top = doc.createElement('div');
            const hdrRow = doc.createElement('div');
            hdrRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:4px;';
            const tagEl = doc.createElement('span');
            tagEl.className = 'om-v-badge';
            tagEl.textContent = stg.tag;
            const daysEl = doc.createElement('span');
            daysEl.style.cssText = 'font-size:10px;color:var(--om-hm-muted);font-variant-numeric:tabular-nums;';
            daysEl.textContent = omHmIsolateRtl(`${stg.days}d`, st.lang);
            hdrRow.appendChild(tagEl);
            hdrRow.appendChild(daysEl);
            const rngEl = doc.createElement('div');
            rngEl.style.cssText = 'font-size:12.5px;font-weight:500;color:var(--om-hm-text);font-variant-numeric:tabular-nums;margin-top:3px;';
            rngEl.textContent = stg.range;
            const spanEl = doc.createElement('div');
            spanEl.style.cssText = 'font-size:10px;color:var(--om-hm-muted);font-variant-numeric:tabular-nums;margin-top:2px;';
            spanEl.textContent = stg.span;
            top.appendChild(hdrRow);
            top.appendChild(rngEl);
            top.appendChild(spanEl);

            const bot = doc.createElement('div');
            bot.style.cssText = 'margin-top:10px;padding-top:7px;border-top:1px solid var(--om-v-hairline);';
            const rLine = doc.createElement('div');
            rLine.style.cssText = 'display:flex;justify-content:space-between;font-size:10.5px;font-variant-numeric:tabular-nums;margin-bottom:4px;';
            const rLbl = doc.createElement('span');
            rLbl.style.color = 'var(--om-hm-muted)';
            rLbl.textContent = omHmTr('hmDyn.dailyRate', null, 'Daily rate');
            const rVal = doc.createElement('span');
            rVal.style.cssText = `font-weight:500;color:${stg.id === stages.length - 1 ? 'var(--om-v-accent)' : 'var(--om-hm-text)'};`;
            rVal.textContent = `${fmtCCompact(stg.avgTokens)}/d`;
            rLine.appendChild(rLbl);
            rLine.appendChild(rVal);
            const pTrack = doc.createElement('div');
            pTrack.className = 'om-v-track';
            pTrack.style.height = '5px';
            const pFill = doc.createElement('div');
            pFill.style.cssText = `height:100%;border-radius:999px;width:${Math.max(8, Math.round((stg.avgTokens / maxAvgTok) * 100))}%;background:var(--om-v-lvl-${stg.level});`;
            pTrack.appendChild(pFill);
            bot.appendChild(rLine);
            bot.appendChild(pTrack);

            card.appendChild(top);
            card.appendChild(bot);
            const stageHover = `${stg.tag} (${stg.span}) · ${stg.range} · ${fmtCCompact(stg.avgTokens)}/d`;
            bindHoverPreview(card, stageHover);
            card.addEventListener('click', () => {
              st.cumStageIdx = stg.id;
              notifyNavState();
              renderAll();
            });
            grid.appendChild(card);
          }
          rootEl.appendChild(grid);

          const remainToNext = Math.max(0, nextTarget - summary.intervalTotal);
          const donePct = nextTarget > 0 ? ((summary.intervalTotal / nextTarget) * 100).toFixed(1) : '100.0';
          const recent7 = spanEntries.slice(-7);
          const recent7Sample = isQuota
            ? recent7.filter(x => x.observed)
            : recent7.filter(x => x.tokens > 0);
          const recent7Sum = recent7Sample.reduce((s, x) => s + x.tokens, 0);
          const pace7 = recent7Sample.length > 0 && recent7Sum > 0
            ? (recent7Sum / recent7Sample.length)
            : (isQuota
              ? (summary.observedDays > 0 ? summary.intervalTotal / summary.observedDays : 0)
              : (summary.activeDays > 0 ? summary.intervalTotal / summary.activeDays : 0));
          const estDaysLeft = pace7 > 0 ? Math.max(1, Math.ceil(remainToNext / pace7)) : null;
          const estEtaStr = estDaysLeft !== null ? omHmFormatShortDot(omHmFormatYmd(omHmAddDays(win.today, estDaysLeft))) : '--';

          const midPanel = doc.createElement('div');
          midPanel.className = 'om-v-panel';
          const midHdr = doc.createElement('div');
          midHdr.className = 'om-v-micro-hdr';
          const mL = doc.createElement('span');
          mL.textContent = omHmIsolateRtl(`${fmtCMilestone(nextTarget)} (${donePct}% · ${fmtCCompact(remainToNext)}${estDaysLeft ? ` · ~${estEtaStr}` : ''})`, st.lang);
          const mR = doc.createElement('span');
          mR.style.cssText = 'font-weight:500;color:var(--om-hm-text);';
          mR.textContent = `${fmtCCompact(summary.intervalTotal)} / ${fmtCMilestone(nextTarget)}`;
          midHdr.appendChild(mL);
          midHdr.appendChild(mR);
          midPanel.appendChild(midHdr);

          const progSpec = doc.createElement('div');
          progSpec.className = 'om-v-spectrum';
          for (const stg of stages) {
            const wPct = Math.max(3, (stg.addedTokens / Math.max(0.01, nextTarget)) * 100);
            const seg = doc.createElement('button');
            seg.type = 'button';
            seg.className = `om-v-spec-seg${stg.id === selIdx ? ' is-selected' : ''}`;
            seg.style.width = `${wPct.toFixed(2)}%`;
            seg.style.backgroundColor = `var(--om-v-lvl-${stg.level})`;
            seg.title = `${stg.range}: +${fmtCShort(stg.addedTokens)}`;
            if (wPct >= 10) seg.textContent = stg.range;
            seg.addEventListener('click', () => {
              st.cumStageIdx = stg.id;
              notifyNavState();
              renderAll();
            });
            progSpec.appendChild(seg);
          }
          if (remainToNext > 0) {
            const rPct = Math.max(8, (remainToNext / Math.max(0.01, nextTarget)) * 100);
            const hatch = doc.createElement('div');
            hatch.className = 'om-v-spec-seg om-v-hatch';
            hatch.style.width = `${rPct.toFixed(2)}%`;
            hatch.style.color = 'var(--om-v-accent)';
            hatch.style.cursor = 'default';
            hatch.textContent = omHmIsolateRtl(`${fmtCCompact(remainToNext)} → ${fmtCMilestone(nextTarget)} ↗`, st.lang);
            progSpec.appendChild(hatch);
          }
          midPanel.appendChild(progSpec);
          rootEl.appendChild(midPanel);

          const curSt = stages[selIdx];
          const baseAvg = stages[0]?.avgTokens || 0;
          const speedRatio = baseAvg > 0 ? (curSt.avgTokens / baseAvg) : 1;
          const noteTxt = omHmIsolateRtl(`${omHmTr('hmDyn.dailyAvg', null, 'Daily Avg')} ${speedRatio.toFixed(2)}×`, st.lang);
          rootEl.appendChild(createDetailBanner({
            title: omHmIsolateRtl(`${omHmTr('hmDyn.selectedStage', null, 'Selected Stage')}: ${curSt.range} (${curSt.span})`, st.lang),
            badge: omHmIsolateRtl(`${omHmTr('hmDyn.dailyAvg', null, 'Daily Avg')} ${fmtCCompact(curSt.avgTokens)}/d`, st.lang),
            s1: omHmIsolateRtl(`${omHmTr('hmDyn.added', null, 'Added')}: +${fmtCShort(curSt.addedTokens)}`, st.lang),
            s2: isQuota
              ? qm.label('observedDays', { observed: curSt.observedDays })
              : `${omHmTr('hmDyn.cost', null, 'Cost')}: ${omHmFormatUsd(curSt.costUSD, st.lang)}`,
            s3: noteTxt,
            isLocked: true
          }));
        }
      } else if (activeSubviewId === 'cum_3') {
        rootEl.setAttribute('data-om-v-cum-slicer', 'true');
        if (summary.intervalTotal <= 0) {
          renderCumEmpty();
        } else {
          const dimDefs = isQuota
            ? qm.getCumSliceDims(omHmTr)
            : [
              ['model', omHmTr('hmDyn.byModel', null, 'By Model')],
              ['cache', omHmTr('hmDyn.byCache', null, 'Cache / I/O')],
              ['month', omHmTr('hmDyn.byMonth', null, 'By Month')],
              ['week', omHmTr('hmDyn.byWeek', null, 'By Week')]
            ];
          const activeDim = isQuota
            ? (dimDefs.some(([k]) => k === qm.getCumSliceDim()) ? qm.getCumSliceDim() : dimDefs[0][0])
            : st.cumSliceDim;

          const topBar = doc.createElement('div');
          topBar.className = 'om-v-topbar';
          const titleSpan = doc.createElement('span');
          titleSpan.style.cssText = 'font-size:12px;font-weight:500;color:var(--om-hm-text);font-variant-numeric:tabular-nums;';
          titleSpan.textContent = omHmIsolateRtl(`${fmtCShort(summary.intervalTotal)} · ${copy.cumShareLbl}`, st.lang);
          const dimSeg = doc.createElement('div');
          dimSeg.className = 'om-v-seg';
          for (const [dk, dl] of dimDefs) {
            const db = doc.createElement('button');
            db.type = 'button';
            db.className = `om-v-seg-btn${activeDim === dk ? ' is-active' : ''}`;
            db.setAttribute('data-om-v-slice-dim', dk);
            db.setAttribute('aria-pressed', activeDim === dk ? 'true' : 'false');
            db.textContent = dl;
            db.addEventListener('click', () => {
              if (activeDim === dk) return;
              if (isQuota) qm.setCumSliceDim(dk);
              else st.cumSliceDim = dk;
              notifyNavState();
              renderAll();
            });
            dimSeg.appendChild(db);
          }
          topBar.appendChild(titleSpan);
          topBar.appendChild(dimSeg);
          rootEl.appendChild(topBar);

          const totalRef = Math.max(isQuota ? 0.0001 : 1, summary.intervalTotal);
          let slices = [];
          if (isQuota) {
            slices = qm.buildCumSlices(activeDim, spanEntries, totalRef, {
              tr: omHmTr,
              formatYearMonth: omHmFormatYearMonth
            });
          } else {
            const pctStr = (v) => `${((v / totalRef) * 100).toFixed(1)}%`;
            if (activeDim === 'model') {
              const byModel = new Map();
              const unattrModelLabel = omHmTr('modelsUsage.unattributed', null, 'Unattributed');
              const normHmSliceModel = (mk, metaObj) => {
                const raw = String(mk || '').trim();
                const cand = String(metaObj?.displayName || metaObj?.label || raw).trim();
                const isUnattr = raw.toLowerCase() === '__unattributed__' || raw.toLowerCase() === 'unattributed' || cand.toLowerCase() === '__unattributed__';
                return { label: isUnattr ? unattrModelLabel : (cand || raw), isUnattributed: isUnattr };
              };
              const dateSet = new Set(summaryDateKeys);
              for (const [dk, dayModels] of Object.entries(norm.dailyModelMap || {})) {
                if (!dateSet.has(dk) || !dayModels || typeof dayModels !== 'object') continue;
                for (const [mk, rec] of Object.entries(dayModels)) {
                  const meta = norm.modelMetaByKey?.[mk];
                  const resolved = normHmSliceModel(mk, meta);
                  const label = resolved.label;
                  const inp = Number(rec?.input || 0);
                  const cap = Number(rec?.cache || 0);
                  const out = Number(rec?.output || 0);
                  const tot = Math.max(Number(rec?.total || 0), inp + cap + out);
                  if (tot <= 0) continue;
                  const cur = byModel.get(label) || { name: label, isUnattributed: resolved.isUnattributed, tokens: 0, input: 0, cache: 0 };
                  if (resolved.isUnattributed) cur.isUnattributed = true;
                  cur.tokens += tot;
                  cur.input += inp;
                  cur.cache += cap;
                  byModel.set(label, cur);
                }
              }
              if (byModel.size === 0 && Array.isArray(norm.cacheOverview?.byModel)) {
                for (const m of norm.cacheOverview.byModel) {
                  const tot = Number(m.total || (Number(m.input || 0) + Number(m.cache || 0) + Number(m.output || 0)));
                  const resolved = normHmSliceModel(m.model, null);
                  if (tot > 0) byModel.set(resolved.label, { name: resolved.label, isUnattributed: Boolean(m.isUnattributed || resolved.isUnattributed), tokens: tot, input: Number(m.input || 0), cache: Number(m.cache || 0) });
                }
              }
              const sortedM = Array.from(byModel.values()).sort((a, b) => b.tokens - a.tokens);
              const mSum = sortedM.reduce((s, x) => s + x.tokens, 0) || totalRef;
              const lvMap = [5, 4, 3, 2];
              if (sortedM.length === 0) {
                slices.push({ name: omHmTr('hmDyn.allModels', null, 'All Models'), tokens: summary.intervalTotal, pct: '100.0%', lv: 4, sub: copy.detailNoModels });
              } else {
                const top3 = sortedM.slice(0, 3);
                top3.forEach((m, idx) => {
                  const den = m.input + m.cache;
                  const hit = den > 0 ? `${((m.cache / den) * 100).toFixed(1)}%` : '--';
                  slices.push({
                    name: m.name,
                    tokens: m.tokens,
                    pct: `${((m.tokens / mSum) * 100).toFixed(1)}%`,
                    lv: lvMap[idx] || 2,
                    sub: m.isUnattributed
                      ? omHmTr('modelsUsage.unattributedNote', null, '"Unattributed" means local records contain no model metadata and does not prove requests were routed to another model.')
                      : omHmTr('hmDyn.cacheHitSub', { hit }, `Cache ${hit}`)
                  });
                });
                if (sortedM.length > 3) {
                  const rest = sortedM.slice(3);
                  const rTok = rest.reduce((s, x) => s + x.tokens, 0);
                  const rInp = rest.reduce((s, x) => s + x.input, 0);
                  const rCap = rest.reduce((s, x) => s + x.cache, 0);
                  const hit = (rInp + rCap) > 0 ? `${((rCap / (rInp + rCap)) * 100).toFixed(1)}%` : '--';
                  slices.push({
                    name: omHmTr('hmDyn.othersModels', { n: rest.length }, `Others (${rest.length})`),
                    tokens: rTok,
                    pct: `${((rTok / mSum) * 100).toFixed(1)}%`,
                    lv: 2,
                    sub: omHmTr('hmDyn.cacheHitSub', { hit }, `Cache ${hit}`)
                  });
                }
              }
            } else if (activeDim === 'cache') {
              const sumCache = spanEntries.reduce((s, x) => s + x.cache, 0);
              const sumInput = spanEntries.reduce((s, x) => s + x.input, 0);
              const sumOutput = spanEntries.reduce((s, x) => s + x.output, 0);
              const ioTotal = Math.max(1, sumCache + sumInput + sumOutput);
              const savedUsd = norm.cacheOverview?.savedUsd != null && norm.cacheOverview.savedUsd > 0
                ? norm.cacheOverview.savedUsd
                : (sumCache / 1e6) * (1.25 * 0.9);
              slices.push({
                name: omHmTr('hmDyn.cacheReadTotal', null, 'Cache Read'),
                tokens: sumCache,
                pct: `${((sumCache / ioTotal) * 100).toFixed(1)}%`,
                lv: 5,
                sub: omHmTr('hmDyn.savedCost', { val: omHmFormatUsd(savedUsd, st.lang) }, `Saved ~${omHmFormatUsd(savedUsd, st.lang)}`)
              });
              slices.push({
                name: omHmTr('hmDyn.uncachedInput', null, 'Uncached Input'),
                tokens: sumInput,
                pct: `${((sumInput / ioTotal) * 100).toFixed(1)}%`,
                lv: 3,
                sub: omHmTr('hmDyn.promptInputSub', null, 'Prompt input')
              });
              slices.push({
                name: omHmTr('hmDyn.modelOutput', null, 'Model Output'),
                tokens: sumOutput,
                pct: `${((sumOutput / ioTotal) * 100).toFixed(1)}%`,
                lv: 2,
                sub: omHmTr('hmDyn.completionSub', null, 'Completion & reasoning')
              });
            } else if (activeDim === 'month') {
              const byMonth = new Map();
              for (const e of spanEntries) {
                if (e.tokens <= 0) continue;
                const ym = e.date.slice(0, 7);
                const cur = byMonth.get(ym) || { ym, tokens: 0, costUSD: 0 };
                cur.tokens += e.tokens;
                cur.costUSD += e.costUSD;
                byMonth.set(ym, cur);
              }
              const sortedMo = Array.from(byMonth.values()).sort((a, b) => b.tokens - a.tokens);
              const top3 = sortedMo.slice(0, 3);
              top3.forEach((m, idx) => {
                const [yy, mm] = m.ym.split('-');
                slices.push({
                  name: omHmFormatYearMonth(Number(yy), Number(mm)),
                  tokens: m.tokens,
                  pct: pctStr(m.tokens),
                  lv: [5, 4, 3][idx] || 2,
                  sub: omHmFormatUsd(m.costUSD, st.lang)
                });
              });
              if (sortedMo.length > 3) {
                const rest = sortedMo.slice(3);
                const rTok = rest.reduce((s, x) => s + x.tokens, 0);
                const rCost = rest.reduce((s, x) => s + x.costUSD, 0);
                slices.push({
                  name: omHmTr('hmDyn.otherMonths', { n: rest.length }, `Other ${rest.length} months`),
                  tokens: rTok,
                  pct: pctStr(rTok),
                  lv: 2,
                  sub: omHmFormatUsd(rCost, st.lang)
                });
              }
            } else {
              const byWeek = new Map();
              for (const e of spanEntries) {
                if (e.tokens <= 0) continue;
                const dt = omHmParseYmd(e.date);
                if (!dt) continue;
                const mon = omHmGetMondayOfWeek(dt);
                const wkKey = omHmFormatYmd(mon);
                const wn = omHmGetIsoWeekNum(mon);
                const cur = byWeek.get(wkKey) || { wkKey, wn, sun: omHmFormatYmd(omHmAddDays(mon, 6)), tokens: 0, activeDays: 0 };
                cur.tokens += e.tokens;
                cur.activeDays += 1;
                byWeek.set(wkKey, cur);
              }
              const sortedWk = Array.from(byWeek.values()).sort((a, b) => b.tokens - a.tokens);
              const top3 = sortedWk.slice(0, 3);
              top3.forEach((w, idx) => {
                const tag = idx === 0 ? omHmTr('hmDyn.peakWeek', null, 'Peak') : (idx === 1 ? omHmTr('hmDyn.runnerUpWeek', null, '2nd') : omHmTr('hmDyn.activeShort', null, 'High'));
                slices.push({
                  name: `W${String(w.wn).padStart(2, '0')} ${tag}`,
                  tokens: w.tokens,
                  pct: pctStr(w.tokens),
                  lv: [5, 4, 3][idx] || 2,
                  sub: omHmIsolateRtl(omHmFormatDotRange(w.wkKey, w.sun, '–', cumSpansMultiYear), st.lang)
                });
              });
              if (sortedWk.length > 3) {
                const rest = sortedWk.slice(3);
                const rTok = rest.reduce((s, x) => s + x.tokens, 0);
                const rDays = rest.reduce((s, x) => s + x.activeDays, 0);
                slices.push({
                  name: omHmTr('hmDyn.otherWeeks', { n: rest.length }, `Other ${rest.length} weeks`),
                  tokens: rTok,
                  pct: pctStr(rTok),
                  lv: 2,
                  sub: omHmTr('hmDyn.activeDaysCount', { n: rDays }, `${rDays} active days`)
                });
              }
            }
          }

          const panel = doc.createElement('div');
          panel.className = 'om-v-panel';
          panel.style.cssText = 'display:flex;flex-direction:column;gap:10px;';

          const sliceTotal = Math.max(isQuota ? 0.0001 : 1, slices.reduce((s, x) => s + x.tokens, 0));
          const spec = doc.createElement('div');
          spec.className = 'om-v-spectrum';
          for (const sl of slices) {
            const w = Math.max(4, (sl.tokens / sliceTotal) * 100);
            const seg = doc.createElement('div');
            seg.className = 'om-v-spec-seg';
            seg.style.width = `${w.toFixed(2)}%`;
            seg.style.backgroundColor = `var(--om-v-lvl-${sl.lv})`;
            seg.style.cursor = 'default';
            seg.title = `${sl.name}: ${fmtCShort(sl.tokens)} (${sl.pct})`;
            const baseLabel = sl.name.split(':')[0];
            const fullText = `${baseLabel} · ${sl.pct}`;
            let visualUnits = 0;
            for (const ch of fullText) visualUnits += /[\u4e00-\u9fa5]/.test(ch) ? 1.8 : 1;
            const segLabel = doc.createElement('span');
            segLabel.className = 'om-v-spec-seg-lbl';
            if (w >= Math.max(22, visualUnits * 0.92)) {
              segLabel.textContent = fullText;
            } else if (w >= 7) {
              segLabel.textContent = sl.pct;
            }
            if (segLabel.textContent) seg.appendChild(segLabel);
            spec.appendChild(seg);
          }
          panel.appendChild(spec);

          const cardsGrid = doc.createElement('div');
          cardsGrid.className = `om-v-c3-cards${slices.length === 3 ? ' is-cols-3' : ''}`;
          for (const sl of slices) {
            const card = doc.createElement('div');
            card.className = 'om-v-c3-card';
            const nRow = doc.createElement('div');
            nRow.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:11px;color:var(--om-hm-text);';
            const dot = doc.createElement('span');
            dot.style.cssText = `width:9px;height:9px;border-radius:2px;flex-shrink:0;background:var(--om-v-lvl-${sl.lv});`;
            const nTxt = doc.createElement('span');
            nTxt.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;';
            nTxt.textContent = sl.name;
            nTxt.title = sl.name;
            nRow.appendChild(dot);
            nRow.appendChild(nTxt);

            const vRow = doc.createElement('div');
            vRow.style.cssText = 'display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-top:5px;font-variant-numeric:tabular-nums;';
            const vTok = doc.createElement('span');
            vTok.style.cssText = 'font-size:13px;font-weight:500;color:var(--om-hm-text);';
            vTok.textContent = fmtCShort(sl.tokens);
            const vSub = doc.createElement('span');
            vSub.style.cssText = 'font-size:10px;color:var(--om-hm-muted);white-space:nowrap;';
            vSub.textContent = `${sl.pct} · ${sl.sub}`;
            vRow.appendChild(vTok);
            vRow.appendChild(vSub);

            card.appendChild(nRow);
            card.appendChild(vRow);
            cardsGrid.appendChild(card);
          }
          panel.appendChild(cardsGrid);

          const waterDays = spanEntries.length > 90 ? spanEntries.slice(spanEntries.length - 90) : spanEntries;
          const lockedDay = (st.cumWaterLockedDate && waterDays.find(d => d.date === st.cumWaterLockedDate))
            || waterDays[waterDays.length - 1];

          const waterWrap = doc.createElement('div');
          waterWrap.className = 'om-v-c3-water-wrap';
          waterWrap.setAttribute('data-om-v-water-track', 'true');
          const waterHdr = doc.createElement('div');
          waterHdr.className = 'om-v-micro-hdr';
          const whL = doc.createElement('span');
          whL.textContent = omHmIsolateRtl(`${waterDays.length}d · ${omHmTr('hmDyn.cumulative', null, 'Cumulative')}`, st.lang);
          const whR = doc.createElement('span');
          whR.style.color = 'var(--om-v-accent)';
          const bannerSlot = doc.createElement('div');

          const waterBarRefs = new Map();
          const renderWaterFocus = (dayObj, isHover) => {
            const pctVal = ((dayObj.cumTokens / totalRef) * 100).toFixed(1);
            whR.textContent = omHmIsolateRtl(`${dayObj.date} · ${omHmTr('hmDyn.cumulative', null, 'Cumulative')} ${pctVal}%`, st.lang);
            for (const [dk, refs] of waterBarRefs.entries()) {
              const sel = dk === dayObj.date;
              refs.wBar.style.backgroundColor = sel ? '#ffffff' : 'var(--om-v-lvl-3)';
              refs.wBar.style.opacity = sel ? '0.9' : '0.3';
              refs.wCell.style.boxShadow = sel ? '0 0 0 1.5px var(--om-hm-outline)' : 'none';
            }
            bannerSlot.replaceChildren();
            bannerSlot.appendChild(createDetailBanner({
              title: omHmIsolateRtl(`${dayObj.date} · ${omHmTr('hmDyn.dailyProgress', null, 'Daily Progress')}`, st.lang),
              badge: omHmIsolateRtl(`${omHmTr('hmDyn.cumulative', null, 'Cumulative')} ${pctVal}%`, st.lang),
              s1: isQuota
                ? `${copy.cumDayDelta}: ${dayObj.observed ? qm.formatSignedAnnotated(dayObj.tokens, dayObj) : qm.label('missing')}`
                : `${copy.cumDayDelta}: +${omHmShortTok(dayObj.tokens)}`,
              s2: `${copy.cumTotalLbl}: ${fmtCShort(dayObj.cumTokens)}`,
              s3: isQuota ? '' : `${copy.detailCost}: ${omHmFormatUsd(dayObj.costUSD)}`,
              isLocked: !isHover
            }));
          };

          waterHdr.appendChild(whL);
          waterHdr.appendChild(whR);
          waterWrap.appendChild(waterHdr);

          const waterTrack = doc.createElement('div');
          waterTrack.className = 'om-v-c3-water';
          for (const wd of waterDays) {
            const colBtn = doc.createElement('button');
            colBtn.type = 'button';
            colBtn.className = 'om-v-c3-wcol';
            colBtn.title = isQuota
              ? `${wd.date} · ${wd.observed ? qm.formatSignedAnnotated(wd.tokens, wd) : qm.label('missing')} · ${copy.cumTotalLbl} ${qm.formatShort(wd.cumTokens)}`
              : `${wd.date} · +${omHmShortTok(wd.tokens)} · ${copy.cumTotalLbl} ${omHmShortTok(wd.cumTokens)}`;
            const barBox = doc.createElement('div');
            barBox.className = 'om-v-c3-wbar-box';
            const wBar = doc.createElement('div');
            wBar.className = 'om-v-c3-wbar';
            wBar.style.height = `${Math.max(8, Math.round((wd.cumTokens / totalRef) * 100))}%`;
            barBox.appendChild(wBar);
            const wCell = doc.createElement('div');
            const isUnobs = isQuota && !wd.observed;
            wCell.className = `om-v-c3-wcell${isUnobs ? ' is-unobserved' : ''}`;
            wCell.setAttribute('data-om-hm-water-cell', 'true');
            wCell.setAttribute('data-date', wd.date);
            wCell.setAttribute('data-level', String(wd.level));
            wCell.setAttribute('data-tokens', String(wd.tokens));
            wCell.setAttribute('data-heat-color', effectiveScale[wd.level] || '');
            if (isQuota) {
              qm.decorateExtraDayCell(wCell, wd.date, wd.observed, wd.baseLevel, false, null);
            } else {
              wCell.style.backgroundColor = `var(--om-hm-lvl-${wd.level})`;
              if (wd.tokens <= 0) wCell.style.border = '1px solid var(--unused-border)';
            }
            colBtn.appendChild(barBox);
            colBtn.appendChild(wCell);
            waterBarRefs.set(wd.date, { wBar, wCell, day: wd });
            colBtn.addEventListener('mouseenter', () => renderWaterFocus(wd, true));
            colBtn.addEventListener('mouseleave', () => renderWaterFocus(lockedDay, false));
            colBtn.addEventListener('click', () => {
              st.cumWaterLockedDate = wd.date;
              notifyNavState();
              renderAll();
            });
            waterTrack.appendChild(colBtn);
          }
          waterWrap.appendChild(waterTrack);
          panel.appendChild(waterWrap);
          rootEl.appendChild(panel);
          thresholdSyncHooks.push((nextSpec, currentScale) => {
            for (const refs of waterBarRefs.values()) {
              const nextLvl = nextSpec.resolveLevel(refs.day.tokens);
              refs.wCell.setAttribute('data-level', String(nextLvl));
              refs.wCell.setAttribute('data-heat-color', currentScale[nextLvl] || '');
              refs.wCell.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
            }
          });
          renderWaterFocus(lockedDay, false);
          rootEl.appendChild(bannerSlot);
        }
      } else if (activeSubviewId === 'cum_4') {
        rootEl.setAttribute('data-om-v-cum-buckets', 'true');
        if (summary.intervalTotal <= 0) {
          renderCumEmpty();
        } else {
          const totalRef = Math.max(isQuota ? 0.0001 : 1, summary.intervalTotal);
          const sumTok = (arr) => arr.reduce((s, x) => s + (x.observed ? x.tokens : 0), 0);
          const classifyBucket = (tok, spec) => {
            const lvl = spec.resolveLevel(tok);
            if (lvl === 4) return 'burst';
            if (lvl === 3) return 'high';
            if (lvl >= 1) return 'normal';
            return 'zero';
          };
          const buildBucketDefs = (spec) => {
            const bGroups = { burst: [], high: [], normal: [], zero: [] };
            for (const d of spanEntries) bGroups[classifyBucket(d.tokens, spec)].push(d);
            const burstDisp = spec.rangeLabels[4];
            const highDisp = spec.rangeLabels[3];
            const normalDisp = spec.normalRangeLabel;
            const burstExact = spec.exactLabels[4];
            const highExact = spec.exactLabels[3];
            const normalExact = spec.normalExactRange;
            return [
              {
                id: 'burst',
                name: omHmIsolateRtl(omHmTr('hmDyn.tierBurstRange', { range: burstDisp }, `Peak (${burstDisp})`), st.lang),
                title: omHmIsolateRtl(omHmTr('hmDyn.tierBurstRange', { range: burstExact }, `Peak (${burstExact})`), st.lang),
                exactRange: burstExact,
                arr: bGroups.burst,
                dot: 'var(--om-hm-lvl-4)'
              },
              {
                id: 'high',
                name: omHmIsolateRtl(omHmTr('hmDyn.tierHighRange', { range: highDisp }, `High (${highDisp})`), st.lang),
                title: omHmIsolateRtl(omHmTr('hmDyn.tierHighRange', { range: highExact }, `High (${highExact})`), st.lang),
                exactRange: highExact,
                arr: bGroups.high,
                dot: 'var(--om-hm-lvl-3)'
              },
              {
                id: 'normal',
                name: omHmIsolateRtl(omHmTr('hmDyn.tierNormalRange', { range: normalDisp }, `Regular (${normalDisp})`), st.lang),
                title: omHmIsolateRtl(omHmTr('hmDyn.tierNormalRange', { range: normalExact }, `Regular (${normalExact})`), st.lang),
                exactRange: normalExact,
                arr: bGroups.normal,
                dot: 'var(--om-hm-lvl-2)'
              },
              {
                id: 'zero',
                name: omHmIsolateRtl(omHmTr('hmDyn.tierZero', null, 'Zero Usage Days (0)'), st.lang),
                title: omHmIsolateRtl(omHmTr('hmDyn.tierZero', null, 'Zero Usage Days (0)'), st.lang),
                exactRange: '0',
                arr: bGroups.zero,
                dot: 'var(--om-hm-lvl-0)'
              }
            ].map(b => {
              const tok = sumTok(b.arr);
              return { ...b, days: b.arr.length, tokens: tok, pct: ((tok / totalRef) * 100).toFixed(1) };
            });
          };

          let bucketDefs;
          let classifyEntry;
          let activeBucketFilter;
          if (isQuota) {
            const qBuckets = qm.buildCumBuckets(spanEntries, totalRef);
            bucketDefs = qBuckets.bucketDefs;
            classifyEntry = qBuckets.classify;
            activeBucketFilter = qm.getCumBucketFilter();
          } else {
            bucketDefs = buildBucketDefs(classicScaleSpec);
            classifyEntry = (entry) => classifyBucket(entry.tokens, classicScaleSpec);
            activeBucketFilter = st.cumBucketFilter;
          }
          const bucketCardRefs = new Map();

          const bGrid = doc.createElement('div');
          bGrid.className = `om-v-c4-buckets${isQuota ? ' is-cols-5' : ''}`;
          for (const b of bucketDefs) {
            const isAct = activeBucketFilter === b.id;
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = `om-v-c4-bcard${isAct ? ' is-active' : ''}`;
            btn.setAttribute('data-om-v-bucket', b.id);
            btn.setAttribute('data-bucket-tokens', String(b.tokens));
            btn.setAttribute('data-bucket-days', String(b.days));
            if (b.exactRange) btn.setAttribute('data-range-label', b.exactRange);
            if (b.title) btn.title = b.title;
            const hRow = doc.createElement('div');
            hRow.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:11px;color:var(--om-hm-muted);margin-bottom:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
            const dot = doc.createElement('span');
            dot.style.cssText = `width:9px;height:9px;border-radius:2.5px;flex-shrink:0;background:${b.dot};${b.id === 'zero' ? 'border:1px solid var(--unused-border);' : ''}`;
            const nm = doc.createElement('span');
            nm.style.cssText = 'overflow:hidden;text-overflow:ellipsis;';
            nm.setAttribute('data-om-v-bucket-name', 'true');
            nm.textContent = b.name;
            hRow.appendChild(dot);
            hRow.appendChild(nm);

            const vRow = doc.createElement('div');
            vRow.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;font-variant-numeric:tabular-nums;';
            const vT = doc.createElement('span');
            vT.style.cssText = 'font-size:13.5px;font-weight:500;color:var(--om-hm-text);';
            vT.setAttribute('data-om-v-bucket-val', 'true');
            vT.textContent = fmtCCompact(b.tokens);
            const vS = doc.createElement('span');
            vS.style.cssText = 'font-size:10.5px;color:var(--om-v-accent);';
            vS.setAttribute('data-om-v-bucket-sub', 'true');
            vS.textContent = omHmIsolateRtl(`${b.days}d · ${b.pct}%`, st.lang);
            vRow.appendChild(vT);
            vRow.appendChild(vS);

            btn.appendChild(hRow);
            btn.appendChild(vRow);
            const bucketHover = `${b.title || b.name} · ${fmtCCompact(b.tokens)} (${b.days}d · ${b.pct}%)`;
            bindHoverPreview(btn, bucketHover);
            btn.addEventListener('click', () => {
              const nextF = activeBucketFilter === b.id ? 'all' : b.id;
              if (isQuota) qm.setCumBucketFilter(nextF);
              else st.cumBucketFilter = nextF;
              notifyNavState();
              renderAll();
            });
            bucketCardRefs.set(b.id, { btn, nm, vT, vS });
            bGrid.appendChild(btn);
          }
          rootEl.appendChild(bGrid);

          const rankPool = isQuota ? spanEntries.filter(d => d.observed) : spanEntries;
          const sortedObservedDesc = rankPool.slice().sort((a, b) => b.tokens - a.tokens);
          const sortedDesc = isQuota
            ? [...sortedObservedDesc, ...spanEntries.filter(d => !d.observed)]
            : sortedObservedDesc;
          const top5N = Math.min(5, sortedObservedDesc.length);
          const top5Share = ((sumTok(sortedObservedDesc.slice(0, top5N)) / totalRef) * 100).toFixed(1);
          const selDay = (st.cumBucketSelectedDate && spanEntries.find(d => d.date === st.cumBucketSelectedDate))
            || sortedObservedDesc[0]
            || spanEntries[spanEntries.length - 1];
          const matchFilter = (d, spec) => activeBucketFilter === 'all' || (isQuota ? classifyEntry(d) : classifyBucket(d.tokens, spec || classicScaleSpec)) === activeBucketFilter;

          const tracksPanel = doc.createElement('div');
          tracksPanel.className = 'om-v-panel';
          tracksPanel.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

          const t1Box = doc.createElement('div');
          const t1Lbl = doc.createElement('div');
          t1Lbl.className = 'om-v-micro-hdr';
          t1Lbl.textContent = omHmIsolateRtl(`${omHmTr('hmDyn.rank', null, 'Rank')} (Top ${top5N} = ${top5Share}%)`, st.lang);
          t1Box.appendChild(t1Lbl);

          const baseW = Math.max((sortedDesc[0]?.tokens || 1) * 0.04, isQuota ? 0.2 : 1);
          const wTotal = sortedDesc.reduce((s, d) => s + Math.max(d.observed ? d.tokens : 0, baseW), 0) || 1;
          const paretoBar = doc.createElement('div');
          paretoBar.className = 'om-v-spectrum';
          const paretoRefs = [];
          for (const d of sortedDesc) {
            const isUnobs = isQuota && !d.observed;
            const wPct = (Math.max(d.observed ? d.tokens : 0, baseW) / wTotal) * 100;
            const seg = doc.createElement('button');
            seg.type = 'button';
            seg.className = `om-v-spec-seg${d.date === selDay.date ? ' is-selected' : ''}${isUnobs ? ' is-unobserved' : ''}`;
            seg.setAttribute('data-om-v-pareto-seg', 'true');
            seg.setAttribute('data-date', d.date);
            seg.setAttribute('data-level', String(d.level));
            seg.setAttribute('data-tokens', String(d.tokens));
            seg.setAttribute('data-heat-color', effectiveScale[d.level] || '');
            seg.style.width = `${wPct.toFixed(3)}%`;
            if (isQuota) {
              qm.decorateExtraDayCell(seg, d.date, d.observed, d.baseLevel, false, `${d.date} · ${d.observed ? qm.formatAnnotated(d.tokens, d) : qm.label('missing')}`, true);
            } else {
              seg.style.backgroundColor = `var(--om-hm-lvl-${d.level})`;
              seg.title = `${d.date} · ${omHmShortTok(d.tokens)} Tokens`;
            }
            seg.style.opacity = matchFilter(d, classicScaleSpec) ? '1' : '0.15';
            bindHoverPreview(seg, () => seg.title);
            seg.addEventListener('click', () => {
              st.cumBucketSelectedDate = d.date;
              notifyNavState();
              renderAll();
            });
            paretoRefs.push({ el: seg, day: d });
            paretoBar.appendChild(seg);
          }
          t1Box.appendChild(paretoBar);
          tracksPanel.appendChild(t1Box);

          const t2Days = spanEntries.length > 90 ? spanEntries.slice(spanEntries.length - 90) : spanEntries;
          const t2Box = doc.createElement('div');
          const t2Lbl = doc.createElement('div');
          t2Lbl.className = 'om-v-micro-hdr';
          t2Lbl.textContent = omHmIsolateRtl(`${t2Days[0]?.shortStr || ''} – ${t2Days[t2Days.length - 1]?.shortStr || ''} · ${t2Days.length}d`, st.lang);
          t2Box.appendChild(t2Lbl);

          const t2Grid = doc.createElement('div');
          t2Grid.className = 'om-v-c4-timegrid';
          t2Grid.style.gridTemplateColumns = `repeat(${Math.max(1, t2Days.length)}, minmax(0, 1fr))`;
          const timeCellRefs = [];
          for (const d of t2Days) {
            const isUnobs = isQuota && !d.observed;
            const cell = doc.createElement('button');
            cell.type = 'button';
            cell.className = `om-v-c4-tcell${d.date === selDay.date ? ' is-selected' : ''}${isUnobs ? ' is-unobserved' : ''}`;
            cell.setAttribute('data-om-v-time-cell', 'true');
            cell.setAttribute('data-date', d.date);
            cell.setAttribute('data-level', String(d.level));
            cell.setAttribute('data-tokens', String(d.tokens));
            cell.setAttribute('data-heat-color', effectiveScale[d.level] || '');
            if (isQuota) {
              qm.decorateExtraDayCell(cell, d.date, d.observed, d.baseLevel, false, `${d.date} · ${d.observed ? qm.formatAnnotated(d.tokens, d) : qm.label('missing')}`);
            } else {
              cell.style.backgroundColor = `var(--om-hm-lvl-${d.level})`;
              if (d.tokens <= 0) cell.style.border = '1px solid var(--unused-border)';
              cell.title = `${d.date} · ${omHmShortTok(d.tokens)} Tokens`;
            }
            cell.style.opacity = matchFilter(d, classicScaleSpec) ? '1' : '0.15';
            bindHoverPreview(cell, () => cell.title);
            cell.addEventListener('click', () => {
              st.cumBucketSelectedDate = d.date;
              notifyNavState();
              renderAll();
            });
            timeCellRefs.push({ el: cell, day: d });
            t2Grid.appendChild(cell);
          }
          t2Box.appendChild(t2Grid);
          tracksPanel.appendChild(t2Box);
          rootEl.appendChild(tracksPanel);
          if (isQuota) {
            quotaThresholdSyncHooks.push((nextSpec) => {
              qm.syncCum4Preview(bGrid, tracksPanel, spanEntries, totalRef, activeBucketFilter, nextSpec);
            });
          }

          if (!isQuota) {
            thresholdSyncHooks.push((nextSpec, currentScale) => {
              const nextDefs = buildBucketDefs(nextSpec);
              for (const b of nextDefs) {
                const refs = bucketCardRefs.get(b.id);
                if (!refs) continue;
                refs.btn.setAttribute('data-bucket-tokens', String(b.tokens));
                refs.btn.setAttribute('data-bucket-days', String(b.days));
                refs.btn.setAttribute('data-range-label', b.exactRange);
                refs.btn.title = b.title;
                refs.nm.textContent = b.name;
                refs.vT.textContent = omHmShortTok(b.tokens);
                refs.vS.textContent = omHmIsolateRtl(`${b.days}d · ${b.pct}%`, st.lang);
              }
              for (const entry of paretoRefs) {
                const nextLvl = nextSpec.resolveLevel(entry.day.tokens);
                entry.el.setAttribute('data-level', String(nextLvl));
                entry.el.setAttribute('data-heat-color', currentScale[nextLvl] || '');
                entry.el.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
                entry.el.style.opacity = matchFilter(entry.day, nextSpec) ? '1' : '0.15';
              }
              for (const entry of timeCellRefs) {
                const nextLvl = nextSpec.resolveLevel(entry.day.tokens);
                entry.el.setAttribute('data-level', String(nextLvl));
                entry.el.setAttribute('data-heat-color', currentScale[nextLvl] || '');
                entry.el.style.backgroundColor = `var(--om-hm-lvl-${nextLvl})`;
                entry.el.style.opacity = matchFilter(entry.day, nextSpec) ? '1' : '0.15';
              }
            });
          }

          const obsRankIdx = sortedObservedDesc.findIndex(x => x.date === selDay.date);
          const rankBadge = obsRankIdx >= 0
            ? omHmIsolateRtl(`${omHmTr('hmDyn.rank', null, 'Rank')} #${obsRankIdx + 1} / ${sortedObservedDesc.length}`, st.lang)
            : (isQuota ? qm.label('missing') : '');
          rootEl.appendChild(createDetailBanner({
            title: omHmIsolateRtl(`${omHmTr('hmDyn.selectedDay', null, 'Selected Day')}: ${selDay.date}`, st.lang),
            badge: rankBadge,
            s1: `${isQuota ? qm.label('total') : copy.detailTotal}: ${isQuota ? (selDay.observed ? qm.formatAnnotated(selDay.tokens, selDay) : '—') : omHmShortTok(selDay.tokens)}`,
            s2: `${copy.cumShareLbl}: ${selDay.observed ? ((selDay.tokens / totalRef) * 100).toFixed(2) + '%' : '—'}`,
            s3: isQuota ? '' : `${copy.detailCost}: ${omHmFormatUsd(selDay.costUSD)}`,
            isLocked: true,
            extraButtons: [{
              label: copy.cumLocateDaily,
              onClick: () => locateDayInDaily(selDay.date)
            }]
          }));
        }
      } else {

        const headRow = doc.createElement('div');
        headRow.className = 'om-hm-cum-head';
        const headLeft = doc.createElement('div');
        headLeft.className = 'om-hm-cum-head-left';
        const totalBig = doc.createElement('span');
        totalBig.className = 'om-hm-cum-total-big';
        totalBig.setAttribute('data-om-hm-cum-total', String(summary.intervalTotal));
        if (isQuota) {
          totalBig.setAttribute('data-qa-period-total', 'true');
          totalBig.textContent = qm.formatTotal(summary.intervalTotal, summary.hasEstimated, summary.observedDays > 0);
          totalBig.title = totalBig.textContent;
        } else {
          totalBig.textContent = `${omHmShortTok(summary.intervalTotal)} Tokens`;
          totalBig.title = `${summary.intervalTotal.toLocaleString()} Tokens`;
        }

        const metaText = doc.createElement('span');
        metaText.className = 'om-hm-meta';
        const rangeTxt = omHmFmtTpl(copy.cumDaysMeta, {
          start: fmtCumShort(summary.startDate),
          end: fmtCumShort(summary.endDate),
          total: summary.totalDays
        });
        const activeTxt = omHmFmtTpl(copy.cumActiveMeta, { active: summary.activeDays, zero: summary.zeroDays });
        metaText.textContent = summary.totalDays < 7
          ? `${rangeTxt} · ${omHmFmtTpl(copy.cumRecordShort, { total: summary.totalDays })} · ${activeTxt}`
          : `${rangeTxt} · ${activeTxt}`;
        headLeft.appendChild(totalBig);
        headLeft.appendChild(metaText);

        const headCost = doc.createElement('span');
        headCost.className = 'om-hm-cum-head-cost';
        headCost.textContent = isQuota
          ? qm.label('weekEquiv', { n: (summary.intervalTotal / 100).toFixed(2) })
          : omHmFormatUsd(rangeStats.totalCostUSD);
        headRow.appendChild(headLeft);
        headRow.appendChild(headCost);
        rootEl.appendChild(headRow);

        const rulerCard = doc.createElement('div');
        rulerCard.className = 'om-hm-cum-ruler-card';
        rulerCard.setAttribute('data-om-hm-cum-ruler', 'true');
        rulerCard.setAttribute('data-ruler-status', summary.ruler.status);
        if (isQuota) rulerCard.setAttribute('data-ruler-metric', 'quota');

        const rulerTop = doc.createElement('div');
        rulerTop.className = 'om-hm-cum-ruler-top';
        const rulerLbl = doc.createElement('span');
        rulerLbl.textContent = isQuota ? qm.rulerTitle(copy.cumRulerLabel) : copy.cumRulerLabel;
        const rulerBadge = doc.createElement('span');
        rulerBadge.className = 'om-hm-cum-ruler-badge';
        if (summary.ruler.status === 'zero') {
          rulerBadge.classList.add('is-zero');
          rulerBadge.textContent = isQuota ? '0%' : copy.cumZeroVal;
        } else if (summary.ruler.status === 'below_min') {
          rulerBadge.classList.add('is-below-min');
          rulerBadge.textContent = omHmFmtTpl(copy.cumBelowMin, { val: fmtCShort(summary.intervalTotal) });
        } else if (summary.ruler.status === 'above_max') {
          rulerBadge.classList.add('is-above-max');
          rulerBadge.textContent = omHmFmtTpl(copy.cumAboveMax, { val: fmtCShort(summary.intervalTotal) });
        } else {
          rulerBadge.textContent = fmtCShort(summary.intervalTotal);
        }
        rulerTop.appendChild(rulerLbl);
        rulerTop.appendChild(rulerBadge);
        rulerCard.appendChild(rulerTop);

        const rulerWrap = doc.createElement('div');
        rulerWrap.className = 'om-hm-cum-ruler-track-wrap';
        const rulerTrack = doc.createElement('div');
        rulerTrack.className = 'om-hm-cum-ruler-track';
        if (summary.intervalTotal > 0 && summary.ruler.pct > 0) {
          const fillBar = doc.createElement('div');
          fillBar.style.cssText = `height:100%;width:${Math.min(100, Math.max(0, summary.ruler.pct)).toFixed(2)}%;border-radius:999px;background:var(--om-v-peak-grad);`;
          rulerTrack.appendChild(fillBar);
        }
        rulerWrap.appendChild(rulerTrack);

        (summary.ruler.ticks || []).forEach((tk, idx, arr) => {
          const tickEl = doc.createElement('div');
          tickEl.className = 'om-hm-cum-ruler-tick';
          tickEl.style.left = `${tk.pct}%`;
          if (idx === 0) tickEl.setAttribute('data-edge', 'start');
          else if (idx === arr.length - 1) tickEl.setAttribute('data-edge', 'end');
          if (idx === 1 || idx === 3) tickEl.setAttribute('data-mid', 'true');
          const tickLbl = doc.createElement('span');
          tickLbl.className = 'om-hm-cum-ruler-tick-lbl';
          tickLbl.textContent = tk.label;
          tickEl.appendChild(tickLbl);
          rulerWrap.appendChild(tickEl);
        });

        const marker = doc.createElement('div');
        marker.className = `om-hm-cum-ruler-marker${summary.ruler.status === 'below_min' ? ' is-below-min' : ''}${summary.ruler.status === 'above_max' ? ' is-above-max' : ''}${summary.ruler.status === 'zero' ? ' is-zero' : ''}`;
        marker.style.left = `${summary.ruler.pct.toFixed(2)}%`;
        marker.setAttribute('data-ruler-pct', summary.ruler.pct.toFixed(2));
        marker.setAttribute('data-ruler-status', summary.ruler.status);
        const tri = doc.createElement('div');
        tri.className = 'om-hm-cum-ruler-tri';
        marker.appendChild(tri);
        rulerWrap.appendChild(marker);
        rulerCard.appendChild(rulerWrap);
        rootEl.appendChild(rulerCard);

        if (summary.intervalTotal <= 0) {
          renderCumEmpty();
        } else {
          const stripSection = doc.createElement('div');
          stripSection.className = 'om-hm-cum-strip-section';

          const peakChipsRow = doc.createElement('div');
          peakChipsRow.className = 'om-hm-cum-peak-chips';
          summary.mergedPeakSpans.forEach(sp => {
            const chip = doc.createElement('button');
            chip.type = 'button';
            chip.className = `om-hm-cum-peak-chip${st.cumLockedKey && sp.itemKeys.includes(st.cumLockedKey) ? ' is-active' : ''}`;
            const rStr = sp.startDate === sp.endDate
              ? fmtCumShort(sp.startDate)
              : omHmFormatDotRange(sp.startDate, sp.endDate, '–', cumSpansMultiYear);
            chip.textContent = omHmFmtTpl(copy.cumPeakSpan, {
              range: rStr,
              pct: sp.sharePct >= 10 ? sp.sharePct.toFixed(0) : sp.sharePct.toFixed(1)
            });
            chip.addEventListener('click', () => {
              const firstKey = sp.itemKeys[0];
              st.cumLockedKey = st.cumLockedKey === firstKey ? null : firstKey;
              if (summary.grouping === 'weekly') st.cumExpandedWeekKey = st.cumLockedKey;
              notifyNavState();
              renderAll();
            });
            peakChipsRow.appendChild(chip);
          });
          const firstZeroSeg = summary.segments.find(s => s.isZero && (!isQuota || !s.isUnobserved));
          if (firstZeroSeg) {
            const zChip = doc.createElement('button');
            zChip.type = 'button';
            zChip.className = `om-hm-cum-peak-chip${st.cumLockedKey === firstZeroSeg.key ? ' is-active' : ''}`;
            zChip.textContent = omHmIsolateRtl(`${fmtCumShort(firstZeroSeg.startDate)} ${omHmTr('hmDyn.zeroDayChip', null, 'Zero Day')}`, st.lang);
            zChip.addEventListener('click', () => {
              st.cumLockedKey = st.cumLockedKey === firstZeroSeg.key ? null : firstZeroSeg.key;
              notifyNavState();
              renderAll();
            });
            peakChipsRow.appendChild(zChip);
          }
          if (summary.grouping === 'weekly') {
            const grpHint = doc.createElement('span');
            grpHint.className = 'om-hm-cum-group-hint';
            grpHint.textContent = omHmFmtTpl(copy.cumWeekGroupHint, { n: summary.segments.length });
            peakChipsRow.appendChild(grpHint);
          }
          stripSection.appendChild(peakChipsRow);

          const stripEl = doc.createElement('div');
          stripEl.className = 'om-hm-cum-strip';
          stripEl.setAttribute('data-om-hm-cum-strip', 'true');

          const connSvg = createSvgNode('svg');
          connSvg.setAttribute('class', 'om-hm-cum-connectors-svg');
          connSvg.setAttribute('viewBox', '0 0 1000 18');
          connSvg.setAttribute('preserveAspectRatio', 'none');

          const axisRow = doc.createElement('div');
          axisRow.className = 'om-hm-cum-axis-row';
          axisRow.setAttribute('data-om-hm-cum-axis', 'true');

          const segVarPalette = ['var(--om-v-lvl-1)', 'var(--om-v-lvl-2)', 'var(--om-v-lvl-3)', 'var(--om-v-lvl-4)'];
          const segNodeMap = new Map();
          const axisNodeMap = new Map();
          const connNodeMap = new Map();

          const syncCumActive = () => {
            const focusKey = st.cumHoveredKey || st.cumLockedKey || null;
            summary.segments.forEach(s => {
              const se = segNodeMap.get(s.key);
              const ae = axisNodeMap.get(s.key);
              const le = connNodeMap.get(s.key);
              const isAct = Boolean(focusKey && s.key === focusKey);
              const isDim = Boolean(focusKey && s.key !== focusKey);
              if (se) {
                if (isAct) se.classList.add('is-active'); else se.classList.remove('is-active');
                if (isDim) se.classList.add('is-dimmed'); else se.classList.remove('is-dimmed');
              }
              if (ae) {
                if (isAct) ae.classList.add('is-active'); else ae.classList.remove('is-active');
              }
              if (le) {
                le.setAttribute('class', isAct ? 'om-hm-cum-conn-line is-active' : 'om-hm-cum-conn-line');
              }
            });
          };

          let activeBarIdx = 0;
          let lastShownLblPct = -999;
          const totalSegs = summary.segments.length;

          summary.segments.forEach((seg, sIdx) => {
            const isAct = Boolean((st.cumHoveredKey || st.cumLockedKey) === seg.key);
            const dateTitle = seg.startDate === seg.endDate
              ? seg.startDate
              : `${seg.startDate} – ${seg.endDate} (${seg.daysCount}d)`;
            const deltaLbl = summary.grouping === 'weekly' ? copy.cumWeekSum : copy.cumDayDelta;

            if (seg.tokens > 0 && seg.stripWidthPct > 0) {
              const segBtn = doc.createElement('button');
              segBtn.type = 'button';
              segBtn.className = `om-hm-cum-seg${seg.isPeak ? ' is-peak' : ''}${isAct ? ' is-active' : ''}`;
              segBtn.style.width = `${seg.stripWidthPct.toFixed(6)}%`;
              segBtn.style.backgroundColor = seg.isPeak
                ? 'var(--om-v-lvl-5)'
                : segVarPalette[(seg.weekIdx * 2 + (activeBarIdx % 2)) % segVarPalette.length];
              segBtn.setAttribute('data-om-hm-cum-seg', 'true');
              segBtn.setAttribute('data-cum-key', seg.key);
              segBtn.setAttribute('data-tokens', String(seg.tokens));
              segBtn.setAttribute('data-width-pct', seg.stripWidthPct.toFixed(4));
              segBtn.title = `${dateTitle} · ${deltaLbl}: +${fmtCShort(seg.tokens)} (${seg.sharePct.toFixed(1)}%) · ${copy.cumTotalLbl}: ${fmtCShort(seg.cumulativeTokens)}`;

              if (!isNarrow && seg.stripWidthPct >= 10) {
                const lbl = doc.createElement('span');
                lbl.className = 'om-hm-cum-seg-lbl';
                lbl.textContent = seg.isPeak
                  ? `${fmtCumShort(seg.startDate)} ${seg.sharePct.toFixed(0)}%`
                  : fmtCumShort(seg.startDate);
                segBtn.appendChild(lbl);
              }

              const onEnter = () => {
                st.cumHoveredKey = seg.key;
                syncCumActive();
                hoverBar.textContent = `${dateTitle} · +${fmtCShort(seg.tokens)} (${seg.sharePct.toFixed(1)}%) · ${copy.cumTotalLbl} ${fmtCShort(seg.cumulativeTokens)}`;
              };
              const onLeave = () => {
                if (st.cumHoveredKey === seg.key) st.cumHoveredKey = null;
                syncCumActive();
                hoverBar.textContent = copy.hoverHintAll;
              };
              segBtn.addEventListener('mouseenter', onEnter);
              segBtn.addEventListener('focus', onEnter);
              segBtn.addEventListener('mouseleave', onLeave);
              segBtn.addEventListener('blur', onLeave);
              segBtn.addEventListener('click', () => {
                st.cumLockedKey = st.cumLockedKey === seg.key ? null : seg.key;
                st.cumExpandedWeekKey = st.cumLockedKey && summary.grouping === 'weekly' ? st.cumLockedKey : null;
                notifyNavState();
                renderAll();
              });
              stripEl.appendChild(segBtn);
              segNodeMap.set(seg.key, segBtn);
              activeBarIdx += 1;

              const connLine = createSvgNode('line');
              connLine.setAttribute('class', `om-hm-cum-conn-line${isAct ? ' is-active' : ''}`);
              connLine.setAttribute('x1', (seg.stripCenterPct * 10).toFixed(2));
              connLine.setAttribute('y1', '0');
              connLine.setAttribute('x2', (seg.equidistantPct * 10).toFixed(2));
              connLine.setAttribute('y2', '18');
              connSvg.appendChild(connLine);
              connNodeMap.set(seg.key, connLine);
            }

            const slotBtn = doc.createElement('button');
            slotBtn.type = 'button';
            slotBtn.className = `om-hm-cum-axis-slot${seg.isZero ? ' is-zero' : ''}${isAct ? ' is-active' : ''}`;
            slotBtn.style.left = `${seg.equidistantPct.toFixed(4)}%`;
            slotBtn.setAttribute('data-cum-key', seg.key);
            if (seg.isZero) slotBtn.setAttribute('data-zero', 'true');
            if (isQuota && seg.isUnobserved) slotBtn.setAttribute('data-unobserved', 'true');
            slotBtn.title = isQuota
              ? `${seg.startDate}: ${seg.isUnobserved ? qm.label('missing') : fmtCShort(seg.tokens)}`
              : `${seg.startDate}: ${seg.isZero ? '0 Tokens' : omHmShortTok(seg.tokens)}`;

            if (isQuota && seg.isUnobserved) {
              const um = doc.createElement('span');
              um.className = 'om-hm-cum-axis-zero';
              um.textContent = '○';
              slotBtn.appendChild(um);
            } else if (seg.isZero) {
              const zm = doc.createElement('span');
              zm.className = 'om-hm-cum-axis-zero';
              zm.textContent = '✕';
              slotBtn.appendChild(zm);
            } else {
              const dot = doc.createElement('span');
              dot.className = `om-hm-cum-axis-dot${seg.isPeak ? ' is-peak' : ''}`;
              slotBtn.appendChild(dot);
            }

            const isFirst = sIdx === 0;
            const isLast = sIdx === totalSegs - 1;
            const canPlaceMid = !isFirst && !isLast && (seg.equidistantPct - lastShownLblPct >= 14) && (100 - seg.equidistantPct >= 11);
            if (isFirst || isLast || (canPlaceMid && (seg.isZero || seg.isPeak))) {
              const lbl = doc.createElement('span');
              lbl.className = 'om-hm-cum-axis-lbl';
              lbl.textContent = seg.isZero && !(isQuota && seg.isUnobserved)
                ? `${fmtCumShort(seg.startDate)}(0)`
                : fmtCumShort(seg.startDate);
              slotBtn.appendChild(lbl);
              lastShownLblPct = seg.equidistantPct;
            }

            const onAxisEnter = () => {
              st.cumHoveredKey = seg.key;
              syncCumActive();
              hoverBar.textContent = isQuota
                ? `${dateTitle} · ${seg.isUnobserved ? qm.label('missing') : `+${fmtCShort(seg.tokens)} (${seg.sharePct.toFixed(1)}%)`}`
                : `${dateTitle} · ${seg.isZero ? '0 Tokens' : `+${omHmShortTok(seg.tokens)} (${seg.sharePct.toFixed(1)}%)`}`;
            };
            const onAxisLeave = () => {
              if (st.cumHoveredKey === seg.key) st.cumHoveredKey = null;
              syncCumActive();
              hoverBar.textContent = copy.hoverHintAll;
            };
            slotBtn.addEventListener('mouseenter', onAxisEnter);
            slotBtn.addEventListener('focus', onAxisEnter);
            slotBtn.addEventListener('mouseleave', onAxisLeave);
            slotBtn.addEventListener('blur', onAxisLeave);
            slotBtn.addEventListener('click', () => {
              st.cumLockedKey = st.cumLockedKey === seg.key ? null : seg.key;
              st.cumExpandedWeekKey = st.cumLockedKey && summary.grouping === 'weekly' ? st.cumLockedKey : null;
              notifyNavState();
              renderAll();
            });
            axisRow.appendChild(slotBtn);
            axisNodeMap.set(seg.key, slotBtn);
          });

          stripSection.appendChild(stripEl);
          stripSection.appendChild(connSvg);
          stripSection.appendChild(axisRow);
          rootEl.appendChild(stripSection);

          const peakSeg = summary.segments.reduce((best, cur) => (cur.tokens > (best?.tokens || -1) ? cur : best), summary.segments[0]);
          const todaySeg = summary.segments.find(s => s.endDate === win.todayKey || s.startDate === win.todayKey) || summary.segments[summary.segments.length - 1];
          const displaySeg = (st.cumLockedKey && summary.segments.find(s => s.key === st.cumLockedKey)) || peakSeg || todaySeg;

          if (displaySeg) {
            const insp = doc.createElement('div');
            insp.className = 'om-hm-cum-inspector';
            insp.setAttribute('data-om-hm-cum-inspector', 'true');

            const inspTop = doc.createElement('div');
            inspTop.className = 'om-hm-cum-insp-top';
            const metrics = doc.createElement('div');
            metrics.className = 'om-hm-cum-insp-metrics';
            const titleDate = displaySeg.startDate === displaySeg.endDate
              ? displaySeg.startDate
              : `${displaySeg.startDate} – ${displaySeg.endDate}`;
            const deltaLbl = summary.grouping === 'weekly' ? copy.cumWeekSum : copy.cumDayDelta;
            for (const piece of [
              { strong: titleDate },
              { lbl: `${deltaLbl}: `, strong: (isQuota && displaySeg.isUnobserved) ? qm.label('missing') : `+${fmtCShort(displaySeg.tokens)}` },
              { lbl: `${copy.cumShareLbl}: `, strong: `${displaySeg.sharePct.toFixed(1)}%` },
              { lbl: `${copy.cumTotalLbl}: `, strong: fmtCShort(displaySeg.cumulativeTokens) }
            ]) {
              const sp = doc.createElement('span');
              if (piece.lbl) {
                const lEl = doc.createElement('span');
                lEl.textContent = piece.lbl;
                sp.appendChild(lEl);
              }
              const stEl = doc.createElement('strong');
              stEl.textContent = piece.strong;
              sp.appendChild(stEl);
              metrics.appendChild(sp);
            }

            const actions = doc.createElement('div');
            actions.className = 'om-hm-cum-insp-actions';
            if (summary.grouping === 'weekly' && displaySeg.days.length > 0) {
              const isExp = st.cumExpandedWeekKey === displaySeg.key;
              const expBtn = doc.createElement('button');
              expBtn.type = 'button';
              expBtn.className = 'om-hm-btn';
              expBtn.textContent = isExp ? copy.cumCollapseDays : omHmFmtTpl(copy.cumExpandDays, { n: displaySeg.days.length });
              expBtn.addEventListener('click', () => {
                st.cumLockedKey = displaySeg.key;
                st.cumExpandedWeekKey = isExp ? null : displaySeg.key;
                notifyNavState();
                renderAll();
              });
              actions.appendChild(expBtn);
            }

            if (todaySeg) {
              const todayBtn = doc.createElement('button');
              todayBtn.type = 'button';
              todayBtn.className = 'om-hm-btn';
              todayBtn.setAttribute('data-om-v-cum-today', 'true');
              todayBtn.textContent = omHmTr('hmDyn.jumpToday', null, 'Jump to Today');
              todayBtn.addEventListener('click', () => {
                st.cumLockedKey = todaySeg.key;
                notifyNavState();
                renderAll();
              });
              actions.appendChild(todayBtn);
            }
            if (peakSeg) {
              const peakBtn = doc.createElement('button');
              peakBtn.type = 'button';
              peakBtn.className = 'om-hm-btn';
              peakBtn.setAttribute('data-om-v-cum-peak', 'true');
              peakBtn.textContent = omHmTr('hmDyn.jumpPeak', null, 'Jump to Peak');
              peakBtn.addEventListener('click', () => {
                st.cumLockedKey = peakSeg.key;
                notifyNavState();
                renderAll();
              });
              actions.appendChild(peakBtn);
            }

            const locBtn = doc.createElement('button');
            locBtn.type = 'button';
            locBtn.className = 'om-hm-btn';
            locBtn.setAttribute('data-om-hm-cum-locate', 'true');
            locBtn.textContent = copy.cumLocateDaily;
            locBtn.addEventListener('click', () => {
              const targetDay = displaySeg.days && displaySeg.days.length
                ? displaySeg.days.slice().sort((a, b) => b.tokens - a.tokens)[0].date
                : displaySeg.startDate;
              locateDayInDaily(targetDay);
            });
            actions.appendChild(locBtn);

            inspTop.appendChild(metrics);
            inspTop.appendChild(actions);
            insp.appendChild(inspTop);

            if (summary.grouping === 'weekly' && st.cumExpandedWeekKey === displaySeg.key && displaySeg.days.length > 0) {
              const daysList = doc.createElement('div');
              daysList.className = 'om-hm-cum-week-days';
              displaySeg.days.forEach(dayObj => {
                const dayBtn = doc.createElement('button');
                dayBtn.type = 'button';
                dayBtn.className = `om-hm-cum-day-btn${st.cumLinkedDailyDate === dayObj.date ? ' is-active' : ''}`;
                dayBtn.setAttribute('data-day-date', dayObj.date);
                const lD = doc.createElement('span');
                lD.textContent = fmtCumShort(dayObj.date);
                const rD = doc.createElement('span');
                if (isQuota) {
                  rD.textContent = !dayObj.observed
                    ? qm.label('missing')
                    : (dayObj.tokens > 0 ? `${qm.formatShort(dayObj.tokens)} (${dayObj.sharePct.toFixed(1)}%)` : '0%');
                } else {
                  rD.textContent = dayObj.tokens > 0
                    ? `${omHmShortTok(dayObj.tokens)} (${dayObj.sharePct.toFixed(1)}%)`
                    : copy.cumZeroDayBadge;
                }
                dayBtn.appendChild(lD);
                dayBtn.appendChild(rD);
                dayBtn.addEventListener('click', () => locateDayInDaily(dayObj.date));
                daysList.appendChild(dayBtn);
              });
              insp.appendChild(daysList);
            }
            rootEl.appendChild(insp);
          }
        }
      }

      stageEl.appendChild(rootEl);
    }

    frag.appendChild(stageEl);

    activity?.renderFooterExtras?.(frag, st.range, activeSubviewId, win.todayKey);

    const sumBar = doc.createElement('div');
    sumBar.className = 'om-hm-summary-bar';
    sumBar.setAttribute('data-om-hm-summary', 'true');

    const addSumItem = (lbl, val, attrName) => {
      const it = doc.createElement('span');
      it.className = 'om-hm-sum-item';
      if (attrName) it.setAttribute(attrName, 'true');
      const lEl = doc.createElement('span');
      lEl.className = 'om-hm-sum-lbl';
      lEl.textContent = `${lbl}:`;
      const vEl = doc.createElement('span');
      vEl.className = 'om-hm-sum-val';
      vEl.textContent = omHmIsolateRtl(val, st.lang);
      it.appendChild(lEl);
      it.appendChild(vEl);
      sumBar.appendChild(it);
    };

    if (isQuota) {
      qm.populateSummaryBar(sumBar, summaryDateKeys, st.range, activeSubviewId, copy, addSumItem);
    } else {
      const sumStats = computeRangeStats(summaryDateKeys, norm);
      sumBar.setAttribute('data-summary-tokens', String(sumStats.totalTokens));
      sumBar.setAttribute('data-summary-active-days', String(sumStats.activeDays));
      if (st.range !== 'all' || activeSubviewId !== 'cum_1') {
        addSumItem(copy.summaryTotalPrefix, `${omHmShortTok(sumStats.totalTokens)} Tokens`, 'data-om-hm-sum-tokens');
        addSumItem(copy.summaryCostPrefix, omHmFormatUsd(sumStats.totalCostUSD, st.lang), 'data-om-hm-sum-cost');
      }
      addSumItem(copy.summaryDailyAvgPrefix, omHmFormatUsd(sumStats.dailyAverageUSD, st.lang), 'data-om-hm-sum-daily-avg');
      addSumItem(copy.summaryActiveAvgPrefix, `${omHmFormatUsd(sumStats.activeDailyAverageUSD, st.lang)} (${sumStats.activeDays} ${copy.summaryDaysSuffix})`, 'data-om-hm-sum-active-avg');
    }
    frag.appendChild(sumBar);

    const foot = doc.createElement('div');
    foot.className = 'om-hm-footer';
    const footLeft = doc.createElement('div');
    footLeft.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;';
    if (!isSlotsLine) footLeft.appendChild(hoverBar);

    const openSlotPickerFromProfile = (slotKey, anchorNode, labelText, fallbackInputEl = null) => {
      if (typeof openColorPicker === 'function') {
        openColorPicker(slotKey, anchorNode, labelText);
        return;
      }
      if (fallbackInputEl && typeof fallbackInputEl.click === 'function') {
        fallbackInputEl.click();
      }
    };

    const syncClassicThresholdsInPlace = (nextSpec) => {
      st.lastClassicScaleSpec = nextSpec;
      if (isQuota) return;
      const currentScale = resolveEffectiveScale(isLight);
      for (const hook of thresholdSyncHooks) {
        hook(nextSpec, currentScale);
      }
      for (let l = 0; l < 5; l++) {
        const swNode = wrap.querySelector?.(`[data-om-hm-legend-lvl="${l}"]`);
        if (swNode) {
          const lvlLabel = (copy.paletteLvlSwatchLabels && copy.paletteLvlSwatchLabels[l]) || `${copy.paletteLevelPrefix} ${l + 1}`;
          const tierRange = nextSpec.tierRangeLabels[l] || '';
          swNode.setAttribute('data-range-label', tierRange);
          swNode.title = `${lvlLabel} · ${tierRange} · ${copy.paletteLegendTitle}`;
        }
        const rangeNode = wrap.querySelector?.(`[data-om-hm-lvl-range="${l}"]`);
        if (rangeNode) {
          rangeNode.textContent = nextSpec.rangeLabels[l] || '';
          rangeNode.title = nextSpec.exactLabels[l];
        }
      }
      for (const [pKey, pVals] of Object.entries(OM_HEAT_THRESHOLD_PRESETS)) {
        const pBtnNode = wrap.querySelector?.(`[data-om-hm-threshold-preset="${pKey}"]`);
        if (pBtnNode) {
          const matched = nextSpec.thresholdsM[0] === pVals[0]
            && nextSpec.thresholdsM[1] === pVals[1]
            && nextSpec.thresholdsM[2] === pVals[2];
          pBtnNode.setAttribute('data-active', String(matched));
          pBtnNode.setAttribute('aria-pressed', String(matched));
        }
      }
    };

    const syncQuotaThresholdsInPlace = (nextSpec) => {
      if (isQuota) qm.syncThresholdsInPlace(cellByDate, nextSpec, copy, quotaThresholdSyncHooks, resolveEffectiveScale(isLight));
    };

    const footRight = doc.createElement('div');
    footRight.style.cssText = 'display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;';
    if (!isSlotsLine) {
      const legend = doc.createElement('span');
      legend.className = 'om-hm-legend';
      legend.setAttribute('data-om-hm-legend', 'true');
      legend.title = copy.paletteLegendTitle;
      const lessTxt = doc.createElement('span');
      lessTxt.textContent = copy.less;
      legend.appendChild(lessTxt);
      for (let l = 0; l < 5; l++) {
        const slotKey = `heatLvl${l}`;
        const sw = doc.createElement('button');
        sw.type = 'button';
        sw.className = 'om-hm-legend-swatch heat-leg-swatch';
        sw.setAttribute('data-om-hm-legend-lvl', String(l));
        sw.setAttribute('data-color-slot', slotKey);
        sw.setAttribute('data-custom', String(Boolean(getSlotCustomValue(slotKey))));
        if (isQuota) sw.setAttribute('data-quota-range', String(l));
        const lvlLabel = (copy.paletteLvlSwatchLabels && copy.paletteLvlSwatchLabels[l]) || `${copy.paletteLevelPrefix} ${l + 1}`;
        sw.setAttribute('data-color-label', lvlLabel);
        if (isQuota || usesDailyThresholdScale) {
          const tierRangeLabel = activeScaleSpec.tierRangeLabels[l] || '';
          sw.setAttribute('data-range-label', tierRangeLabel);
          sw.title = `${lvlLabel} · ${tierRangeLabel} · ${copy.paletteLegendTitle}`;
        } else {
          sw.title = `${lvlLabel} · ${copy.paletteLegendTitle}`;
        }
        sw.style.background = effectiveScale[l];
        sw.style.setProperty('--swatch-color', effectiveScale[l]);
        sw.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (!st.paletteOpen) {
            st.paletteOpen = true;
            notifyNavState();
            renderAll();
            const swInEditor = wrap.querySelector?.(`[data-om-hm-swatch="${slotKey}"]`) || wrap.querySelector?.(`[data-om-hm-legend-lvl="${l}"]`) || sw;
            const inpInEditor = wrap.querySelector?.(`[data-om-hm-input="${slotKey}"]`) || null;
            openSlotPickerFromProfile(slotKey, swInEditor, lvlLabel, inpInEditor);
            return;
          }
          const swInEditor = wrap.querySelector?.(`[data-om-hm-swatch="${slotKey}"]`) || sw;
          const inpInEditor = wrap.querySelector?.(`[data-om-hm-input="${slotKey}"]`) || null;
          openSlotPickerFromProfile(slotKey, swInEditor, lvlLabel, inpInEditor);
        });
        legend.appendChild(sw);
      }
      const moreTxt = doc.createElement('span');
      moreTxt.textContent = copy.more;
      legend.appendChild(moreTxt);
      footRight.appendChild(legend);
    }

    if (st.opts.showPaletteEditor !== false) {
      if (st.range === 'month') {
        const monthCustomVal = getSlotCustomValue('monthAccent');
        const monthEffInfo = omHmResolveMonthAccent(effectiveScale, monthCustomVal, containerEl, wrap, isLight);
        const monthColorTitle = omHmMonthT(st.lang, 'profile.month.colorTitle');

        const hiddenMonthInp = doc.createElement('input');
        hiddenMonthInp.type = 'color';
        hiddenMonthInp.className = 'om-hm-color-input-hidden';
        hiddenMonthInp.setAttribute('data-om-hm-input', 'monthAccent');
        hiddenMonthInp.value = monthEffInfo.color;
        hiddenMonthInp.setAttribute('aria-label', monthColorTitle);
        hiddenMonthInp.addEventListener('input', () => applySlotColorChange('monthAccent', hiddenMonthInp.value));
        hiddenMonthInp.addEventListener('change', () => applySlotColorChange('monthAccent', hiddenMonthInp.value));
        footRight.appendChild(hiddenMonthInp);

        const monthColorBtn = doc.createElement('button');
        monthColorBtn.type = 'button';
        monthColorBtn.className = 'om-hm-btn om-hm-month-color-btn';
        monthColorBtn.setAttribute('data-om-hm-month-color-btn', 'true');
        monthColorBtn.setAttribute('data-color-slot', 'monthAccent');
        monthColorBtn.setAttribute('data-color-label', monthColorTitle);
        monthColorBtn.setAttribute('data-mode', monthEffInfo.mode);
        monthColorBtn.setAttribute('data-color', monthEffInfo.color);
        monthColorBtn.style.setProperty('--om-hm-month-btn-accent', monthEffInfo.color);
        monthColorBtn.title = omHmMonthT(
          st.lang,
          monthEffInfo.mode === 'custom' ? 'profile.month.colorBtnTipCustom' : 'profile.month.colorBtnTipFollow'
        );
        const colorDot = doc.createElement('span');
        colorDot.className = 'om-hm-month-color-dot';
        colorDot.style.background = monthEffInfo.color;
        const colorBtnTxt = doc.createElement('span');
        colorBtnTxt.textContent = omHmMonthT(st.lang, 'profile.month.colorBtn');
        monthColorBtn.appendChild(colorDot);
        monthColorBtn.appendChild(colorBtnTxt);
        monthColorBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          openSlotPickerFromProfile('monthAccent', monthColorBtn, monthColorTitle, hiddenMonthInp);
        });
        footRight.appendChild(monthColorBtn);

        if (monthEffInfo.mode === 'custom') {
          const monthFollowBtn = doc.createElement('button');
          monthFollowBtn.type = 'button';
          monthFollowBtn.className = 'om-hm-reset-btn color-reset-btn';
          monthFollowBtn.setAttribute('data-om-hm-month-color-reset', 'true');
          monthFollowBtn.setAttribute('data-mode', 'custom');
          monthFollowBtn.textContent = omHmMonthT(st.lang, 'profile.month.colorFollowShort');
          monthFollowBtn.title = omHmMonthT(st.lang, 'profile.month.colorFollowHeat');
          monthFollowBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            applySlotColorChange('monthAccent', '');
          });
          footRight.appendChild(monthFollowBtn);
        }
      }

      const palBtn = doc.createElement('button');
      palBtn.type = 'button';
      palBtn.className = 'om-hm-btn';
      palBtn.setAttribute('data-om-hm-palette-toggle', 'true');
      palBtn.setAttribute('aria-expanded', st.paletteOpen ? 'true' : 'false');
      palBtn.textContent = copy.paletteBtn;
      palBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        st.paletteOpen = !st.paletteOpen;
        notifyNavState();
        if (!st.paletteOpen && typeof closeColorPicker === 'function') {
          try { closeColorPicker(true); } catch { }
        }
        renderAll();
      });
      footRight.appendChild(palBtn);
    }

    if ((footLeft.children?.length || footLeft.childNodes?.length || 0) > 0 || (footRight.children?.length || footRight.childNodes?.length || 0) > 0) {
      foot.appendChild(footLeft);
      foot.appendChild(footRight);
      frag.appendChild(foot);
    }

    if (st.paletteOpen) {
      const presetMap = getActivePresetMap();
      const activePresetName = getCurrentPresetName();
      const hasCustom = hasAnyHeatCustomization();
      const editor = doc.createElement('div');
      editor.className = 'om-hm-palette-editor';
      editor.setAttribute('data-om-hm-palette-editor', 'true');

      if (st.range === 'month') {
        const monthCustomVal = getSlotCustomValue('monthAccent');
        const monthEffInfo = omHmResolveMonthAccent(effectiveScale, monthCustomVal, containerEl, wrap, isLight);
        const monthColorTitle = omHmMonthT(st.lang, 'profile.month.colorTitle');

        const mColorBar = doc.createElement('div');
        mColorBar.className = 'om-hm-month-color-bar';
        mColorBar.setAttribute('data-om-hm-month-color-row', 'true');
        mColorBar.setAttribute('data-mode', monthEffInfo.mode);

        const mMeta = doc.createElement('div');
        mMeta.className = 'om-hm-month-color-meta';
        const mLbl = doc.createElement('span');
        mLbl.className = 'om-hm-preset-lbl';
        mLbl.textContent = monthColorTitle;
        const mTag = doc.createElement('span');
        mTag.className = 'om-hm-month-color-tag';
        mTag.setAttribute('data-mode', monthEffInfo.mode);
        mTag.style.setProperty('--om-hm-month-btn-accent', monthEffInfo.color);
        mTag.textContent = omHmMonthT(
          st.lang,
          monthEffInfo.mode === 'custom' ? 'profile.month.colorCustomBadge' : 'profile.month.colorFollowHeat'
        );
        mMeta.appendChild(mLbl);
        mMeta.appendChild(mTag);

        const mCtrls = doc.createElement('div');
        mCtrls.className = 'om-hm-color-ctrls';

        const mInp = doc.createElement('input');
        mInp.type = 'color';
        mInp.className = 'om-hm-color-input-hidden';
        mInp.setAttribute('data-om-hm-input', 'monthAccent-drawer');
        mInp.value = monthEffInfo.color;
        mInp.setAttribute('aria-label', monthColorTitle);
        mInp.addEventListener('input', () => applySlotColorChange('monthAccent', mInp.value));
        mInp.addEventListener('change', () => applySlotColorChange('monthAccent', mInp.value));

        const mSw = doc.createElement('button');
        mSw.type = 'button';
        mSw.className = 'om-hm-swatch-btn color-swatch-btn';
        mSw.setAttribute('data-om-hm-swatch', 'monthAccent');
        mSw.setAttribute('data-color-slot', 'monthAccent');
        mSw.setAttribute('data-color-label', monthColorTitle);
        mSw.style.setProperty('--swatch-color', monthEffInfo.color);
        mSw.style.background = monthEffInfo.color;
        mSw.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          openSlotPickerFromProfile('monthAccent', mSw, monthColorTitle, mInp);
        });

        const mReset = doc.createElement('button');
        mReset.type = 'button';
        mReset.className = 'om-hm-reset-btn color-reset-btn';
        mReset.setAttribute('data-om-hm-reset-slot', 'monthAccent');
        mReset.setAttribute('data-mode', monthEffInfo.mode === 'custom' ? 'custom' : 'auto');
        mReset.textContent = omHmMonthT(
          st.lang,
          monthEffInfo.mode === 'custom' ? 'profile.month.colorFollowShort' : 'profile.month.colorFollowHeat'
        );
        mReset.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applySlotColorChange('monthAccent', '');
        });

        mCtrls.appendChild(mInp);
        mCtrls.appendChild(mSw);
        mCtrls.appendChild(mReset);
        mColorBar.appendChild(mMeta);
        mColorBar.appendChild(mCtrls);
        editor.appendChild(mColorBar);
      }

      const presetBar = doc.createElement('div');
      presetBar.className = 'om-hm-preset-bar';
      const presetLbl = doc.createElement('span');
      presetLbl.className = 'om-hm-preset-lbl';
      presetLbl.textContent = copy.palettePresetLabel;
      const presetGroup = doc.createElement('div');
      presetGroup.className = 'om-hm-preset-group';
      presetGroup.setAttribute('data-om-hm-preset-group', 'true');

      const presetNameI18n = {
        purple: copy.presetPurple,
        yellow: copy.presetYellow,
        green: copy.presetGreen,
        blue: copy.presetBlue,
        red: copy.presetRed
      };
      for (const pKey of OM_HM_PRESET_ORDER) {
        const pDef = presetMap[pKey] || OM_HM_FALLBACK_PRESETS[pKey];
        if (!pDef) continue;
        const pBtn = doc.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'om-hm-preset-btn heat-preset-btn';
        pBtn.setAttribute('data-om-hm-preset', pKey);
        pBtn.setAttribute('data-heat-preset', pKey);
        pBtn.setAttribute('data-active', String(!hasCustom && activePresetName === pKey));

        const dots = doc.createElement('span');
        dots.className = 'om-hm-preset-dots heat-preset-dots';
        const previewScale = (isLight ? pDef.light : pDef.dark) || pDef.dark;
        for (let di = 0; di < 5; di++) {
          const dot = doc.createElement('i');
          dot.style.background = previewScale[di];
          dots.appendChild(dot);
        }
        const nameSpan = doc.createElement('span');
        nameSpan.textContent = presetNameI18n[pKey] || pKey;
        pBtn.appendChild(dots);
        pBtn.appendChild(nameSpan);
        pBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyPresetChange(pKey);
        });
        presetGroup.appendChild(pBtn);
      }
      presetBar.appendChild(presetLbl);
      presetBar.appendChild(presetGroup);
      editor.appendChild(presetBar);

      if (isQuota) {
        activity.renderPaletteThresholdBar(editor, win.todayKey, {
          copy,
          onPreview: syncQuotaThresholdsInPlace,
          onCommit: (focusSel) => {
            renderAll();
            if (focusSel) wrap.querySelector?.(focusSel)?.focus?.({ preventScroll: true });
          }
        });
      } else if (usesDailyThresholdScale) {
        appendClassicThresholdEditor(editor, copy, next => {
          syncClassicThresholdsInPlace(omHmBuildClassicScaleSpec(allPositiveInLedger, next));
        });
      }

      const lvlBar = doc.createElement('div');
      lvlBar.className = 'om-hm-lvl-custom-bar';
      const lvlHdr = doc.createElement('div');
      lvlHdr.className = 'om-hm-lvl-custom-hdr';
      const lvlHdrLbl = doc.createElement('span');
      lvlHdrLbl.className = 'om-hm-preset-lbl';
      lvlHdrLbl.textContent = copy.paletteCustomTitle;
      const resetAllBtn = doc.createElement('button');
      resetAllBtn.type = 'button';
      resetAllBtn.className = 'om-hm-reset-btn color-reset-btn';
      resetAllBtn.setAttribute('data-om-hm-reset-lvls', 'true');
      resetAllBtn.setAttribute('data-mode', hasCustom ? 'custom' : 'auto');
      resetAllBtn.textContent = copy.paletteResetLvls;
      resetAllBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyResetAllHeatLevels();
        if (typeof closeColorPicker === 'function') {
          try { closeColorPicker(false); } catch { }
        }
      });
      lvlHdr.appendChild(lvlHdrLbl);
      lvlHdr.appendChild(resetAllBtn);
      lvlBar.appendChild(lvlHdr);

      const lvlGrid = doc.createElement('div');
      lvlGrid.className = 'om-hm-lvl-grid';
      lvlGrid.setAttribute('data-om-hm-lvl-grid', 'true');

      for (let i = 0; i < 5; i++) {
        const slotKey = `heatLvl${i}`;
        const customVal = getSlotCustomValue(slotKey);
        const effHex = resolveEffectiveSlotHex(slotKey, isLight);
        const lvlLabel = (copy.paletteLvlLabels && copy.paletteLvlLabels[i]) || `${copy.paletteLevelPrefix} ${i + 1}`;
        const swatchLabel = (copy.paletteLvlSwatchLabels && copy.paletteLvlSwatchLabels[i]) || lvlLabel;

        const item = doc.createElement('div');
        item.className = 'om-hm-lvl-item';
        const metaWrap = doc.createElement('div');
        metaWrap.className = 'om-hm-lvl-meta';
        const lbl = doc.createElement('span');
        lbl.className = 'om-hm-lvl-lbl';
        lbl.textContent = lvlLabel;
        metaWrap.appendChild(lbl);
        if (isQuota || usesDailyThresholdScale) {
          const rangeSub = doc.createElement('span');
          rangeSub.className = 'om-hm-lvl-range';
          rangeSub.setAttribute('data-om-hm-lvl-range', String(i));
          rangeSub.textContent = activeScaleSpec.rangeLabels[i] || '';
          if (activeScaleSpec.exactLabels?.[i]) rangeSub.title = activeScaleSpec.exactLabels[i];
          metaWrap.appendChild(rangeSub);
        }

        const ctrls = doc.createElement('div');
        ctrls.className = 'om-hm-color-ctrls';

        const hiddenInp = doc.createElement('input');
        hiddenInp.type = 'color';
        hiddenInp.className = 'om-hm-color-input-hidden';
        hiddenInp.setAttribute('data-om-hm-input', slotKey);
        hiddenInp.value = effHex;
        hiddenInp.setAttribute('aria-label', swatchLabel);
        hiddenInp.addEventListener('input', () => applySlotColorChange(slotKey, hiddenInp.value));
        hiddenInp.addEventListener('change', () => applySlotColorChange(slotKey, hiddenInp.value));

        const swBtn = doc.createElement('button');
        swBtn.type = 'button';
        swBtn.className = 'om-hm-swatch-btn color-swatch-btn';
        swBtn.setAttribute('data-om-hm-swatch', slotKey);
        swBtn.setAttribute('data-color-slot', slotKey);
        swBtn.setAttribute('data-color-label', swatchLabel);
        swBtn.style.setProperty('--swatch-color', effHex);
        swBtn.style.background = effHex;
        swBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          openSlotPickerFromProfile(slotKey, swBtn, swatchLabel, hiddenInp);
        });

        const resetBtn = doc.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'om-hm-reset-btn color-reset-btn';
        resetBtn.setAttribute('data-om-hm-reset-slot', slotKey);
        resetBtn.setAttribute('data-mode', customVal ? 'custom' : 'auto');
        resetBtn.textContent = customVal ? copy.paletteBtnRestore : copy.paletteBtnPreset;
        resetBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applySlotColorChange(slotKey, '');
        });

        ctrls.appendChild(hiddenInp);
        ctrls.appendChild(swBtn);
        ctrls.appendChild(resetBtn);
        item.appendChild(metaWrap);
        item.appendChild(ctrls);
        lvlGrid.appendChild(item);
      }
      lvlBar.appendChild(lvlGrid);
      editor.appendChild(lvlBar);

      const endpointGrid = doc.createElement('div');
      endpointGrid.className = 'om-hm-endpoint-grid';
      endpointGrid.setAttribute('data-om-hm-endpoints', 'true');
      const endpointDefs = [
        { slotKey: 'heatLow', lbl: copy.paletteLowEnd, swatchLabel: copy.paletteLowEndSwatch },
        { slotKey: 'heatHigh', lbl: copy.paletteHighEnd, swatchLabel: copy.paletteHighEndSwatch }
      ];
      for (const ep of endpointDefs) {
        const customVal = getSlotCustomValue(ep.slotKey);
        const effHex = resolveEffectiveSlotHex(ep.slotKey, isLight);

        const row = doc.createElement('div');
        row.className = 'om-hm-endpoint-item';
        const lbl = doc.createElement('span');
        lbl.className = 'om-hm-lvl-lbl';
        lbl.textContent = ep.lbl;

        const ctrls = doc.createElement('div');
        ctrls.className = 'om-hm-color-ctrls';

        const hiddenInp = doc.createElement('input');
        hiddenInp.type = 'color';
        hiddenInp.className = 'om-hm-color-input-hidden';
        hiddenInp.setAttribute('data-om-hm-input', ep.slotKey);
        hiddenInp.value = effHex;
        hiddenInp.setAttribute('aria-label', ep.swatchLabel);
        hiddenInp.addEventListener('input', () => applySlotColorChange(ep.slotKey, hiddenInp.value));
        hiddenInp.addEventListener('change', () => applySlotColorChange(ep.slotKey, hiddenInp.value));

        const swBtn = doc.createElement('button');
        swBtn.type = 'button';
        swBtn.className = 'om-hm-swatch-btn color-swatch-btn';
        swBtn.setAttribute('data-om-hm-swatch', ep.slotKey);
        swBtn.setAttribute('data-color-slot', ep.slotKey);
        swBtn.setAttribute('data-color-label', ep.swatchLabel);
        swBtn.style.setProperty('--swatch-color', effHex);
        swBtn.style.background = effHex;
        swBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          openSlotPickerFromProfile(ep.slotKey, swBtn, ep.swatchLabel, hiddenInp);
        });

        const resetBtn = doc.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'om-hm-reset-btn color-reset-btn';
        resetBtn.setAttribute('data-om-hm-reset-slot', ep.slotKey);
        resetBtn.setAttribute('data-mode', customVal ? 'custom' : 'auto');
        resetBtn.textContent = customVal ? copy.paletteBtnRestorePreset : copy.paletteBtnPreset;
        resetBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applySlotColorChange(ep.slotKey, '');
        });

        ctrls.appendChild(hiddenInp);
        ctrls.appendChild(swBtn);
        ctrls.appendChild(resetBtn);
        row.appendChild(lbl);
        row.appendChild(ctrls);
        endpointGrid.appendChild(row);
      }
      editor.appendChild(endpointGrid);
      frag.appendChild(editor);
    }

    frag.appendChild(detailSlot);

    const computeClassicDefaultScroll = (el, ratio) => {
      const sw = Number(el?.scrollWidth) || 0;
      if (!sw) return 0;
      const r = Number.isFinite(ratio) ? ratio : 1;
      if (r >= 0.999) return sw;
      const cw = Number(el?.clientWidth) || 0;
      const todayPx = Math.round(sw * Math.max(0, Math.min(1, r)));
      if (cw > 0 && todayPx > cw - 16) {
        return Math.max(0, Math.min(sw - cw, todayPx - cw + 24));
      }
      return 0;
    };

    const previousGrid = isClassicDay && wrap.querySelector?.('[data-om-v-classic-scroll]');
    const previousAnchor = previousGrid?.getAttribute?.('data-om-scroll-anchor') || null;
    const previousScroll = previousGrid?.hasAttribute?.('data-om-scroll-pending') ? null : previousGrid?.scrollLeft;
    const winSpanDays = (win.winEnd && win.winStart)
      ? Math.max(1, omHmDiffCalendarDays(win.winStart, win.winEnd) + 1)
      : 364;
    const todayRatio = (!win.winEnd || !win.today || omHmDiffCalendarDays(win.today, win.winEnd) <= 0)
      ? 1
      : Math.max(0, Math.min(1, (omHmDiffCalendarDays(win.winStart, win.today) + 1) / winSpanDays));
    const scrollAnchor = todayRatio < 0.999 ? 'start' : 'end';
    wrap.replaceChildren(frag);
    st.lastRenderSig = nextRenderSig;
    if (isClassicDay) {
      stageEl.setAttribute('data-om-scroll-anchor', scrollAnchor);
      stageEl.setAttribute('data-om-scroll-ratio', todayRatio.toFixed(4));

      if (previousScroll != null && previousAnchor === scrollAnchor) {
        stageEl.scrollLeft = previousScroll;
      } else if (stageEl.scrollWidth) {
        stageEl.scrollLeft = computeClassicDefaultScroll(stageEl, todayRatio);
      } else {
        stageEl.setAttribute('data-om-scroll-pending', 'true');
      }
    }
  }

  if (typeof ResizeObserver === 'function') {
    try {
      let latestResizeEntries = null;
      const flushResizeFrame = () => {
        st.resizeRafId = null;
        if (st.disposed) return;
        const entries = latestResizeEntries;
        latestResizeEntries = null;
        if (wrap.hidden || containerEl.hidden || wrap.style?.display === 'none' || containerEl.style?.display === 'none') {
          return;
        }
        const lastEntry = Array.isArray(entries) && entries.length ? entries[entries.length - 1] : null;
        const entryW = lastEntry?.contentRect && Number.isFinite(lastEntry.contentRect.width)
          ? Number(lastEntry.contentRect.width)
          : null;
        if (entryW !== null && entryW <= 0) return;
        const rawRect = wrap.getBoundingClientRect?.() || containerEl.getBoundingClientRect?.();
        const rectW = rawRect && Number.isFinite(rawRect.width) ? Number(rawRect.width) : null;
        if (rectW !== null && rectW <= 0) return;
        const measuredW = (entryW !== null && entryW > 0)
          ? entryW
          : (rectW !== null && rectW > 0 ? rectW : 0);

        const pending = wrap.querySelector?.('[data-om-scroll-pending]');
        if (pending?.scrollWidth) {
          const ratioAttr = Number(pending.getAttribute('data-om-scroll-ratio'));
          const ratio = Number.isFinite(ratioAttr) ? ratioAttr : (pending.getAttribute('data-om-scroll-anchor') === 'start' ? 0 : 1);
          const sw = Number(pending.scrollWidth) || 0;
          const cw = Number(pending.clientWidth) || 0;
          if (ratio >= 0.999) {
            pending.scrollLeft = sw;
          } else {
            const todayPx = Math.round(sw * Math.max(0, Math.min(1, ratio)));
            pending.scrollLeft = (cw > 0 && todayPx > cw - 16)
              ? Math.max(0, Math.min(sw - cw, todayPx - cw + 24))
              : 0;
          }
          pending.removeAttribute('data-om-scroll-pending');
        }
        if (!(measuredW > 0)) return;
        if (st.pendingHiddenRender && isProfileHostVisible()) {
          st.pendingHiddenRender = false;
          st.lastContainerWidth = Math.floor(measuredW);
          st.stageWidthDirty = false;
          renderAll(true);
          return;
        }
        const prevW = st.lastContainerWidth;
        const effPrevW = prevW > 0 ? prevW : 680;
        const nextW = Math.floor(measuredW);
        st.stageWidthDirty = false;
        const crossed460 = (nextW < 460) !== (effPrevW < 460);
        const crossed560 = (nextW < 560) !== (effPrevW < 560);
        if (Math.abs(nextW - effPrevW) >= 24 || crossed460 || crossed560) {
          st.lastContainerWidth = nextW;
          const isResponsiveDaily = st.range === 'day'
            && (st.subviews.day === 'daily_1' || st.subviews.day === 'daily_2');
          if (
            st.range === 'month'
            || st.range === 'year'
            || st.range === 'all'
            || st.range === 'week'
            || (isResponsiveDaily && (crossed460 || crossed560))
          ) {
            renderAll();
          }
        }
      };
      st.resizeObserver = new ResizeObserver((entries) => {
        if (st.disposed) return;
        latestResizeEntries = entries;
        if (st.resizeRafId !== null) return;
        st.resizeRafId = scheduleFrame(flushResizeFrame);
      });
      st.resizeObserver.observe(wrap);
    } catch { }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onMonthKeydown = (ev) => {
      if (st.disposed) return;
      if (ev && ev.key === 'Escape' && st.range === 'month' && st.selectedDate) {
        if (typeof st.syncSelectionInPlace === 'function') st.syncSelectionInPlace(null);
      }
    };
    window.addEventListener('keydown', onMonthKeydown);
    st.keydownCleanup = () => {
      try { window.removeEventListener('keydown', onMonthKeydown); } catch { }
    };
    const onVisibilityWake = () => {
      if (st.disposed || !st.pendingHiddenRender) return;
      if (!isProfileHostVisible()) return;
      st.pendingHiddenRender = false;
      st.stageWidthDirty = true;
      renderAll(true);
    };
    window.addEventListener('focus', onVisibilityWake);
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onVisibilityWake);
    }
    st.visibilityCleanup = () => {
      try { window.removeEventListener('focus', onVisibilityWake); } catch { }
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityWake); } catch { }
    };
  }

  function update(nextData, nextOpts = {}) {
    if (st.disposed) return;
    if (nextData !== undefined) st.data = nextData || {};
    if (nextOpts && typeof nextOpts === 'object') {
      const prevRange = st.range;
      st.opts = { ...st.opts, ...nextOpts };
      if (nextOpts.lang) st.lang = omHmResolveLang(nextOpts.lang);
      if (Object.prototype.hasOwnProperty.call(nextOpts, 'calendarYear')) {
        const y = Number(nextOpts.calendarYear);
        st.calendarYear = (Number.isInteger(y) && y >= 1970 && y <= 9999) ? y : null;
      }
      if (Object.prototype.hasOwnProperty.call(nextOpts, 'rollingWeeks')) {
        st.rollingWeeks = Number(nextOpts.rollingWeeks) === 53 ? 53 : 52;
      }
      if (validRanges.includes(nextOpts.range) && nextOpts.range !== prevRange) {
        st.range = nextOpts.range;
        if (st.selectedDate !== null) {
          st.selectedDate = null;
          st.opts.onSelectDate?.(null, null);
        }
      }
      if (typeof nextOpts.selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(nextOpts.selectedDate.trim())) {
        st.selectedDate = nextOpts.selectedDate.trim();
      }
      if (Array.isArray(nextOpts.customLevels) && nextOpts.customLevels.length === 5) {
        st.customLevels = nextOpts.customLevels.slice();
      }
      if (nextOpts.heatThresholdConfig && typeof nextOpts.heatThresholdConfig === 'object') {
        acceptThresholdConfig(nextOpts.heatThresholdConfig, true);
      }
      if (nextOpts.quotaHeatThresholdConfig && typeof nextOpts.quotaHeatThresholdConfig === 'object' && activity?.setThresholdConfig) {
        activity.setThresholdConfig(nextOpts.quotaHeatThresholdConfig, { rerender: false });
      }
    }
    renderAll();
  }

  function acceptThresholdConfig(raw, persist) {
    const next = omHmValidThresholdConfig(raw);
    if (!next) return false;
    if (omHmSameThresholds(st.heatThresholdConfig, next)) {

      if (persist && omHmThresholdSaveFailed && !omHmSavingThresholds
          && omHmEditedThresholds && omHmSameThresholds(omHmEditedThresholds, next)) {
        void omHmPersistThresholds(next);
      }
      return false;
    }
    st.heatThresholdConfig = next;
    if (persist) omHmPublishThresholds(getHeatThresholdConfig(), true);
    return true;
  }

  function setQuotaHeatThresholdConfig(nextCfg) {
    if (st.disposed || !activity?.setThresholdConfig) return null;
    return activity.setThresholdConfig(nextCfg);
  }

  function getQuotaHeatThresholdConfig() {
    return activity?.getThresholdConfig ? activity.getThresholdConfig() : null;
  }

  function setHeatThresholdConfig(nextCfg) {
    if (st.disposed) return null;
    const config = nextCfg && !Object.prototype.hasOwnProperty.call(nextCfg, 'thresholdsM')
      ? { mode: nextCfg.mode, thresholdsM: st.heatThresholdConfig.thresholdsM } : nextCfg;
    if (acceptThresholdConfig(config, true)) renderAll();
    return getHeatThresholdConfig();
  }

  function getHeatThresholdConfig() {
    return {
      mode: st.heatThresholdConfig.mode,
      thresholdsM: st.heatThresholdConfig.thresholdsM.slice()
    };
  }

  function setRange(rangeKey) {
    if (st.disposed || !validRanges.includes(rangeKey)) return;
    if (st.range === rangeKey) return;
    st.range = rangeKey;
    if (st.selectedDate !== null) {
      st.selectedDate = null;
      st.opts.onSelectDate?.(null, null);
    }
    st.opts.onRangeChange?.(rangeKey);
    notifyNavState();
    renderAll();
  }

  function setSubview(periodKey, subviewId) {
    if (st.disposed) return;
    const list = OM_ACTIVITY_SUBVIEW_CATALOG[periodKey];
    if (!list || !list.some(s => s.id === subviewId)) return;
    st.subviews[periodKey] = subviewId;
    omHmSaveActivitySubviews(st.subviews);
    notifyNavState();
    renderAll();
  }

  function setLang(nextLang) {
    if (st.disposed) return;
    st.lang = omHmResolveLang(nextLang);
    renderAll();
  }

  function setCalendarYear(yearVal) {
    if (st.disposed) return;
    const y = Number(yearVal);
    st.calendarYear = (yearVal != null && Number.isInteger(y) && y >= 1970 && y <= 9999) ? y : null;
    notifyNavState();
    renderAll();
  }

  function setCurrency(currencyCode, exchangeRate = 1) {
    if (st.disposed) return;
    st.opts.currency = currencyCode ? String(currencyCode).trim().toUpperCase() : 'USD';
    st.opts.exchangeRate = Number.isFinite(Number(exchangeRate)) && Number(exchangeRate) > 0 ? Number(exchangeRate) : 1;
    renderAll();
  }

  function setModelFilter(modelFilter) {
    if (st.disposed) return;
    st.opts.modelFilter = modelFilter ? String(modelFilter).trim() : '';
    renderAll();
  }

  function getSelectedDate() {
    return st.selectedDate;
  }

  function clearSelection() {
    if (st.disposed) return;
    if (typeof st.syncSelectionInPlace === 'function') st.syncSelectionInPlace(null);
    else {
      st.selectedDate = null;
      st.opts.onSelectDate?.(null, null);
      renderAll();
    }
  }

  function setCustomLevels(levels) {
    if (st.disposed) return;
    if (hasHostColorEngine()) {
      if (Array.isArray(levels) && levels.length === 5) {
        for (let i = 0; i < 5; i++) customColors[`heatLvl${i}`] = levels[i];
        try { if (typeof saveCustomColors === 'function') saveCustomColors(); } catch { }
        try { if (typeof applyCustomColors === 'function') applyCustomColors(); } catch { }
      } else {
        applyResetAllHeatLevels();
      }
      renderAll();
      return;
    }
    if (Array.isArray(levels) && levels.length === 5) {
      st.customLevels = levels.slice();
      st.fallbackHeatLvls = levels.slice();
      omHmSaveLevels(st.customLevels);
    } else {
      st.customLevels = null;
      st.fallbackHeatLow = '';
      st.fallbackHeatHigh = '';
      st.fallbackHeatLvls = ['', '', '', '', ''];
      omHmSaveLevels(null);
    }
    renderAll();
  }

  function getCustomLevels() {
    if (hasHostColorEngine()) {
      return hasAnyHeatCustomization()
        ? resolveEffectiveScale(omHmDetectLightTheme(containerEl, st.opts.theme)).slice()
        : null;
    }
    if (st.customLevels) return st.customLevels.slice();
    return hasAnyHeatCustomization()
      ? resolveEffectiveScale(omHmDetectLightTheme(containerEl, st.opts.theme)).slice()
      : null;
  }

  function getState() {
    const isLight = omHmDetectLightTheme(containerEl, st.opts.theme);
    const effScale = resolveEffectiveScale(isLight);
    const monthAccentInfo = omHmResolveMonthAccent(effScale, getSlotCustomValue('monthAccent'), containerEl, wrap, isLight);
    return {
      range: st.range,
      selectedDate: st.selectedDate,
      selectedWeekStart: st.selectedWeekStart,
      selectedMonthKey: st.selectedMonthKey,
      pageOffset: st.pageOffset,
      monthOffset: st.monthOffset,
      yearOffset: st.yearOffset,
      monthView: st.monthView,
      monthScaleMode: st.monthScaleMode,
      monthShowCumulative: st.monthShowCumulative,
      monthAlignMonSun: st.monthAlignMonSun,
      monthAccentColor: monthAccentInfo.color,
      monthColorMode: monthAccentInfo.mode,
      cumLockedKey: st.cumLockedKey,
      subviews: { ...st.subviews },
      cumSliceDim: st.cumSliceDim,
      heatPreset: getCurrentPresetName(),
      paletteOpen: st.paletteOpen,
      heatThresholdConfig: getHeatThresholdConfig(),
      ...activity?.nav(),
      classicScaleSpec: st.lastClassicScaleSpec ? {
        mode: st.lastClassicScaleSpec.mode,
        effectiveMode: st.lastClassicScaleSpec.effectiveMode,
        fallbackToAbsolute: st.lastClassicScaleSpec.fallbackToAbsolute,
        thresholdsM: st.lastClassicScaleSpec.thresholdsM.slice(),
        cuts: st.lastClassicScaleSpec.cuts.slice(),
        sampleCount: st.lastClassicScaleSpec.sampleCount,
        rangeLabels: st.lastClassicScaleSpec.rangeLabels.slice(),
        tierRangeLabels: st.lastClassicScaleSpec.tierRangeLabels.slice(),
        normalRangeLabel: st.lastClassicScaleSpec.normalRangeLabel,
        normalExactRange: st.lastClassicScaleSpec.normalExactRange
      } : null,
      quotaScaleSpec: st.lastQuotaScaleSpec ? {
        mode: st.lastQuotaScaleSpec.mode,
        effectiveMode: st.lastQuotaScaleSpec.effectiveMode,
        fallbackToAbsolute: st.lastQuotaScaleSpec.fallbackToAbsolute,
        thresholdsPct: st.lastQuotaScaleSpec.thresholdsPct.slice(),
        cuts: st.lastQuotaScaleSpec.cuts.slice(),
        sampleCount: st.lastQuotaScaleSpec.sampleCount,
        rangeLabels: st.lastQuotaScaleSpec.rangeLabels.slice(),
        tierRangeLabels: st.lastQuotaScaleSpec.tierRangeLabels.slice()
      } : null,
      effectiveScale: effScale
    };
  }

  function destroy() {
    if (st.disposed) return;
    st.disposed = true;
    if (st.resizeRafId !== null) {
      cancelFrame(st.resizeRafId);
      st.resizeRafId = null;
    }
    if (st.hoverRafId !== null) {
      cancelFrame(st.hoverRafId);
      st.hoverRafId = null;
    }
    try { activity?.destroy?.(); } catch { }
    try { st.resizeObserver?.disconnect?.(); } catch { }
    st.resizeObserver = null;
    try { st.monthGeomCleanup?.(); } catch { }
    st.monthGeomCleanup = null;
    try { st.paletteEventCleanup?.(); } catch { }
    st.paletteEventCleanup = null;
    try { st.keydownCleanup?.(); } catch { }
    st.keydownCleanup = null;
    try { st.visibilityCleanup?.(); } catch { }
    st.visibilityCleanup = null;
    if (containerEl.__omProfileHmCtrl === handle) {
      delete containerEl.__omProfileHmCtrl;
    }
  }

  const handle = {
    update,
    setQuotaLedger(data) {
      if (st.disposed) return;
      st.data = { ...st.data, quotaLedger: data };
      if (activity?.isQuota() || activity?.isLine() || st.selectedDate) renderAll(true);
    },
    setRange,
    setSubview,
    setLang,
    setCalendarYear,
    setCurrency,
    setModelFilter,
    isHostVisible: isProfileHostVisible,
    getSelectedDate,
    clearSelection,
    setCustomLevels,
    getCustomLevels,
    setHeatThresholdConfig,
    getHeatThresholdConfig,
    setQuotaHeatThresholdConfig,
    getQuotaHeatThresholdConfig,
    getState,
    destroy
  };

  containerEl.__omProfileHmCtrl = handle;
  renderAll();
  return handle;
}

if (typeof window !== 'undefined') {
  window.renderProfileHeatmapInto = renderProfileHeatmapInto;
}
// @ag-ide-exclude-end: profile-heatmap
