function createDropdownImeGuard(graceMs = 50) {
  let composing = false;
  let lastCompositionEndAt = 0;
  let postCompositionPending = false;
  let suppressedEvent = null;

  function onCompositionStart() {
    composing = true;
    postCompositionPending = false;
    suppressedEvent = null;
  }

  function onCompositionEnd() {
    composing = false;
    lastCompositionEndAt = Date.now();
    postCompositionPending = true;
  }

  function reset() {
    composing = false;
    lastCompositionEndAt = 0;
    postCompositionPending = false;
    suppressedEvent = null;
  }

  function isPostCompositionKeySuppressed(e) {
    if (!e) return false;
    if (e === suppressedEvent) return true;
    if (composing) return true;
    if (!postCompositionPending) return false;
    if ((Date.now() - lastCompositionEndAt) > graceMs) {
      postCompositionPending = false;
      return false;
    }
    if (e.key === 'Enter' || e.key === 'Escape') {
      postCompositionPending = false;
      suppressedEvent = e;
      return true;
    }
    postCompositionPending = false;
    return false;
  }

  function bindInput(inputEl) {
    if (!inputEl || typeof inputEl.addEventListener !== 'function') return () => { };
    inputEl.addEventListener('compositionstart', onCompositionStart);
    inputEl.addEventListener('compositionend', onCompositionEnd);
    return () => {
      try { inputEl.removeEventListener?.('compositionstart', onCompositionStart); } catch { }
      try { inputEl.removeEventListener?.('compositionend', onCompositionEnd); } catch { }
    };
  }

  return {
    reset,
    isPostCompositionKeySuppressed,
    bindInput
  };
}

function isEventInsidePlanWheelOrDropdown(e) {
  try {
    if (
      typeof planPageRedesignCtrl !== 'undefined'
      && planPageRedesignCtrl
      && typeof planPageRedesignCtrl.isWheelPointerActive === 'function'
      && planPageRedesignCtrl.isWheelPointerActive()
    ) {
      return true;
    }
  } catch { }
  const path = typeof e?.composedPath === 'function' ? e.composedPath() : null;
  if (Array.isArray(path) && path.length > 0) {
    for (const node of path) {
      if (!node) continue;
      if (node.classList && (
        node.classList.contains('ag-dropdown-wrapper')
        || node.classList.contains('ag-pw-card')
        || node.classList.contains('ag-plan-wheel-floating')
      )) {
        return true;
      }
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('data-plan-wheel-overlay')) {
        return true;
      }
    }
  }
  try {
    if (e?.target?.closest?.('.ag-dropdown-wrapper, .ag-pw-card, .ag-plan-wheel-floating, [data-plan-wheel-overlay]')) {
      return true;
    }
  } catch { }
  return false;
}

function closeAllDropdowns(exceptWrap = null, opts = {}) {
  const roots = typeof getPluginSearchRoots === 'function'
    ? getPluginSearchRoots()
    : [(typeof shadow !== 'undefined' && shadow && shadow.querySelectorAll) ? shadow : (typeof document !== 'undefined' ? document : null)].filter(Boolean);
  for (const rootScope of roots) {
    try {
      rootScope?.querySelectorAll?.('.ag-dropdown-wrapper.is-open')?.forEach(w => {
        if (w !== exceptWrap) {
          if (w._controller && typeof w._controller.close === 'function') {
            w._controller.close({ restoreFocus: false });
          } else {
            removeClass(w, 'is-open');
            const tr = w.querySelector?.('.ag-dropdown-trigger');
            tr?.setAttribute?.('aria-expanded', 'false');
            tr?.removeAttribute?.('aria-activedescendant');
          }
        }
      });
    } catch { }
  }
  if (typeof closeValidEndDatePicker === 'function') {
    const dpWrap = el('valid-end-picker-wrap');
    if (!exceptWrap || exceptWrap !== dpWrap) {
      closeValidEndDatePicker();
    }
  }
  if (!opts?.keepWheel) {
    try {
      const wheelActive = Boolean(
        typeof planPageRedesignCtrl !== 'undefined'
        && planPageRedesignCtrl
        && typeof planPageRedesignCtrl.isWheelPointerActive === 'function'
        && planPageRedesignCtrl.isWheelPointerActive()
      );
      if (!wheelActive && typeof planPageRedesignCtrl !== 'undefined' && planPageRedesignCtrl && typeof planPageRedesignCtrl.closeWheel === 'function') {
        planPageRedesignCtrl.closeWheel({ restoreFocus: false });
      }
    } catch { }
  }
}

function initDropdownController(cfg) {
  const wrap = el(cfg.wrapId);
  const trigger = el(cfg.triggerId);
  const label = el(cfg.labelId);
  const menu = el(cfg.menuId);
  const linkedSelect = cfg.selectId ? el(cfg.selectId) : null;
  if (!wrap || !trigger || !label || !menu) return null;
  if (trigger._bound) return wrap._controller || null;
  trigger._bound = true;

  trigger.setAttribute?.('role', 'combobox');
  trigger.setAttribute?.('aria-haspopup', 'listbox');
  trigger.setAttribute?.('aria-expanded', 'false');
  const ariaLbl = cfg.ariaLabel || linkedSelect?.getAttribute?.('aria-label');
  if (ariaLbl) trigger.setAttribute?.('aria-label', ariaLbl);
  menu.setAttribute?.('role', 'listbox');

  let keyboardFocusIndex = -1;
  let listScrollTimer = null;
  let searchDebounceTimer = null;
  let pendingSearchFlush = null;
  let lastClosedMenuSig = '';
  let cachedPlacementGeom = null;
  const hasExplicitSearchDebounce = typeof cfg.searchDebounceMs === 'number';
  const searchDebounceMs = hasExplicitSearchDebounce
    ? Math.max(0, Math.round(cfg.searchDebounceMs))
    : 70;
  const renderedItemMap = new Map();
  const optionNodePool = new Map();
  const groupHeaderPool = new Map();
  let emptyStateNode = null;
  let lastAppliedSearchKey = null;
  let lastRenderedSeqSig = '';
  const searchImeGuard = createDropdownImeGuard();
  let activeSearchImeUnbind = null;

  function clearListScrollTimer() {
    if (listScrollTimer) {
      clearTimeout(listScrollTimer);
      listScrollTimer = null;
    }
  }

  function clearSearchDebounceTimer() {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    pendingSearchFlush = null;
  }

  function flushPendingSearch() {
    if (typeof pendingSearchFlush === 'function') {
      const fn = pendingSearchFlush;
      clearSearchDebounceTimer();
      fn();
    }
  }

  function focusNoScroll(targetEl) {
    if (!targetEl || typeof targetEl.focus !== 'function') return;
    try {
      targetEl.focus({ preventScroll: true });
    } catch {
      targetEl.focus();
    }
  }

  function scrollChildInContainer(scrollBox, childEl, align = 'nearest') {
    if (!scrollBox || !childEl) return;
    try {
      const searchBar = menu.querySelector ? menu.querySelector('.ag-dropdown-search-wrap') : null;
      const rawStickyTopH = (searchBar && typeof searchBar.getBoundingClientRect === 'function')
        ? Math.max(0, Math.round(searchBar.getBoundingClientRect().height || 0))
        : (Number(searchBar?.offsetHeight) || 0);
      const curScroll = Number(scrollBox.scrollTop) || 0;
      const maxScrollTop = Math.max(0, (Number(scrollBox.scrollHeight) || 0) - (Number(scrollBox.clientHeight) || 0));

      const hasRects = typeof scrollBox.getBoundingClientRect === 'function' && typeof childEl.getBoundingClientRect === 'function';
      const boxRect = hasRects ? scrollBox.getBoundingClientRect() : null;
      const itemRect = hasRects ? childEl.getBoundingClientRect() : null;
      const validRects = Boolean(boxRect && itemRect && boxRect.height > 0 && itemRect.height > 0);
      const refBoxH = validRects ? boxRect.height : (Number(scrollBox.clientHeight) || 0);
      const stickyTopH = refBoxH > 0 ? Math.min(rawStickyTopH, Math.floor(refBoxH * 0.5)) : rawStickyTopH;

      if (validRects) {
        const visTop = boxRect.top + stickyTopH;
        const visBottom = boxRect.bottom;
        const visHeight = Math.max(1, visBottom - visTop);
        if (align === 'center') {
          const itemCenter = itemRect.top + itemRect.height / 2;
          const visCenter = visTop + visHeight / 2;
          const targetScroll = curScroll + (itemCenter - visCenter);
          scrollBox.scrollTop = Math.max(0, maxScrollTop > 0 ? Math.min(maxScrollTop, Math.round(targetScroll)) : Math.round(targetScroll));
          return;
        }
        if (itemRect.top < visTop) {
          scrollBox.scrollTop = Math.max(0, Math.round(curScroll - (visTop - itemRect.top + 4)));
        } else if (itemRect.bottom > visBottom) {
          scrollBox.scrollTop = Math.round(curScroll + (itemRect.bottom - visBottom + 4));
        }
        return;
      }

      const boxH = Number(scrollBox.clientHeight) || 0;
      const itemTop = Number(childEl.offsetTop);
      const itemH = Number(childEl.offsetHeight) || 30;
      if (boxH > 0 && Number.isFinite(itemTop)) {
        const visH = Math.max(1, boxH - stickyTopH);
        if (align === 'center') {
          const target = itemTop - stickyTopH - (visH - itemH) / 2;
          scrollBox.scrollTop = Math.max(0, maxScrollTop > 0 ? Math.min(maxScrollTop, Math.round(target)) : Math.round(target));
        } else if (itemTop < curScroll + stickyTopH) {
          scrollBox.scrollTop = Math.max(0, Math.round(itemTop - stickyTopH - 4));
        } else if (itemTop + itemH > curScroll + boxH) {
          scrollBox.scrollTop = Math.max(0, Math.round(itemTop + itemH - boxH + 4));
        }
      }
    } catch { }
  }

  function closeMenu(opts = {}) {
    clearListScrollTimer();
    clearInputFocusTimer();
    clearSearchDebounceTimer();
    searchImeGuard.reset();
    keyboardFocusIndex = -1;
    cachedPlacementGeom = null;
    removeClass(wrap, 'is-open');
    trigger.setAttribute?.('aria-expanded', 'false');
    trigger.removeAttribute?.('aria-activedescendant');
    if (opts.restoreFocus) {
      focusNoScroll(trigger);
    }
  }

  function applyDropdownPlacement(allItems) {
    try {
      const rect = trigger.getBoundingClientRect?.() || { bottom: 0, top: 0, left: 0, right: 0, width: 0 };
      const winH = (typeof window !== 'undefined' && Number(window.innerHeight) > 0) ? Number(window.innerHeight) : 800;
      const winW = (typeof window !== 'undefined' && Number(window.innerWidth) > 0) ? Number(window.innerWidth) : 1000;
      const selectableCount = Array.isArray(allItems) ? allItems.filter(x => x && !x.isGroupHeader).length : 8;
      const showSearch = cfg.searchable === true || (cfg.searchable !== false && selectableCount > 6);
      const estMenuHeight = Math.min(260, Math.max(120, selectableCount * 32 + (showSearch ? 44 : 12)));
      const spaceBelow = Math.max(0, winH - (Number(rect.bottom) || 0) - 8);
      const spaceAbove = Math.max(0, (Number(rect.top) || 0) - 8);

      const shouldOpenUp = spaceBelow < estMenuHeight && spaceAbove > spaceBelow;
      if (shouldOpenUp) {
        addClass(wrap, 'open-up');
        wrap.setAttribute?.('data-placement', 'top');
      } else {
        removeClass(wrap, 'open-up');
        wrap.setAttribute?.('data-placement', 'bottom');
      }

      const containerEl = wrap.closest?.('#panel, #panel-tokens, #panel-quota, #panel-settings') || null;
      const cRect = containerEl?.getBoundingClientRect?.() || { left: 8, right: winW - 8 };
      const estW = Math.max(Number(rect.width) || 0, cfg.minMenuWidth || 190);
      if ((Number(rect.left) || 0) + estW > cRect.right - 6 && ((Number(rect.right) || 0) - estW) >= cRect.left - 6) {
        addClass(wrap, 'align-right');
      } else {
        removeClass(wrap, 'align-right');
      }
      cachedPlacementGeom = { spaceBelow, spaceAbove, estMenuHeight, openUp: shouldOpenUp };
    } catch {
      removeClass(wrap, 'open-up');
      removeClass(wrap, 'align-right');
      wrap.setAttribute?.('data-placement', 'bottom');
      cachedPlacementGeom = null;
    }
  }

  function renderMenu(kw = '', menuOpts = {}) {
    clearListScrollTimer();
    clearSearchDebounceTimer();
    if (typeof activeSearchImeUnbind === 'function') {
      activeSearchImeUnbind();
      activeSearchImeUnbind = null;
    }
    searchImeGuard.reset();
    menu.innerHTML = '';
    if (typeof menu.replaceChildren === 'function') menu.replaceChildren();
    keyboardFocusIndex = -1;
    trigger.removeAttribute?.('aria-activedescendant');

    const allItemsForSearch = Array.isArray(menuOpts.prefetchedOptions) ? menuOpts.prefetchedOptions : cfg.getOptions();
    const selectableCount = allItemsForSearch.filter(x => x && !x.isGroupHeader).length;
    const showSearch = cfg.searchable === true || (cfg.searchable !== false && selectableCount > 6);

    let searchInput = null;
    if (showSearch) {
      const searchWrap = document.createElement('div');
      searchWrap.className = 'ag-dropdown-search-wrap';
      searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'ag-dropdown-search-input';
      searchInput.placeholder = (typeof cfg.searchPlaceholder === 'function' ? cfg.searchPlaceholder() : cfg.searchPlaceholder) || t('dropdown.searchPlaceholder');
      searchInput.value = kw;
      searchWrap.appendChild(searchInput);
      menu.appendChild(searchWrap);

      activeSearchImeUnbind = searchImeGuard.bindInput(searchInput);
      searchInput.addEventListener('click', (e) => e?.stopPropagation?.());
      searchInput.addEventListener('input', (e) => {
        const nextKey = String(e?.target?.value ?? searchInput.value ?? '').trim().toLowerCase();
        if (nextKey === lastAppliedSearchKey && !pendingSearchFlush) return;
        clearSearchDebounceTimer();
        const isSmallList = !hasExplicitSearchDebounce && selectableCount <= 80;
        if (searchDebounceMs <= 0 || !nextKey || isSmallList) {
          renderList(nextKey, { scrollSelected: false });
          return;
        }
        pendingSearchFlush = () => {
          renderList(nextKey, { scrollSelected: false });
        };
        searchDebounceTimer = setTimeout(() => {
          flushPendingSearch();
        }, searchDebounceMs);
      });
    }

    const listContainer = document.createElement('div');
    listContainer.className = 'ag-dropdown-list-container';
    menu.appendChild(listContainer);

    let visibleItems = [];
    let visibleItemEls = [];
    lastAppliedSearchKey = null;
    lastRenderedSeqSig = '';

    function getOptionSearchBlob(it) {
      if (!it || typeof it !== 'object') return '';
      if (typeof it._agSearchBlob === 'string') return it._agSearchBlob;
      const parts = [it.label, it.value, it.code, it.currency, it.symbol, it.name];
      if (Array.isArray(it.aliases) && it.aliases.length) {
        for (let i = 0; i < it.aliases.length; i++) parts.push(it.aliases[i]);
      }
      const blob = parts.filter(Boolean).join(' ').toLowerCase();
      try { it._agSearchBlob = blob; } catch { }
      return blob;
    }

    function getOrBuildOptionNode(opt) {
      const key = String(opt.value ?? '');
      const hasCustomExtras = typeof cfg.renderOptionExtras === 'function';
      const contentSig = `${opt.displayLeft || opt.label || ''}|${opt.badgeText || ''}|${opt.displayRight || ''}|${opt.tooltip || ''}`;
      let entry = !hasCustomExtras ? optionNodePool.get(key) : null;
      if (entry && entry.contentSig === contentSig) {
        entry.opt = opt;
        return entry;
      }

      const itemEl = document.createElement('div');
      itemEl.setAttribute?.('role', 'option');
      itemEl.setAttribute?.('data-value', key);
      itemEl.title = opt.tooltip || opt.displayLeft || opt.label || '';

      const leftSpan = document.createElement('span');
      leftSpan.className = 'ag-dropdown-item-text';
      leftSpan.textContent = opt.displayLeft || opt.label;
      itemEl.appendChild(leftSpan);

      if (opt.badgeText) {
        const b = document.createElement('span');
        b.className = 'ag-dropdown-badge';
        b.textContent = opt.badgeText;
        itemEl.appendChild(b);
      }

      const rightSpan = document.createElement('span');
      rightSpan.className = 'ag-dropdown-item-sub';
      if (opt.displayRight) {
        rightSpan.textContent = opt.displayRight;
      }

      const extraEl = hasCustomExtras ? cfg.renderOptionExtras(opt) : null;

      const check = document.createElement('span');
      check.className = 'ag-dropdown-item-check';
      check.textContent = '✓';

      if (extraEl) {
        const rightGroup = document.createElement('span');
        rightGroup.className = 'ag-dropdown-item-right';
        rightGroup.appendChild(extraEl);
        if (opt.displayRight) rightGroup.appendChild(rightSpan);
        itemEl.appendChild(rightGroup);
      } else if (opt.displayRight) {
        itemEl.appendChild(rightSpan);
      }
      itemEl.appendChild(check);

      entry = { itemEl, extraEl, opt, contentSig };
      itemEl.addEventListener('mousedown', (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
      });
      itemEl.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        selectOption(entry.opt);
      });

      if (!hasCustomExtras) {
        optionNodePool.set(key, entry);
      }
      return entry;
    }

    function getOrBuildGroupHeaderNode(opt) {
      const gKey = `${opt.dotColor || ''}|${opt.label || ''}`;
      const cached = groupHeaderPool.get(gKey);
      if (cached) return cached;
      const groupEl = document.createElement('div');
      groupEl.className = 'ag-dropdown-group-title';
      groupEl.setAttribute?.('role', 'presentation');
      if (opt.dotColor) {
        const dot = document.createElement('span');
        dot.className = 'ag-vendor-dot';
        dot.style.backgroundColor = opt.dotColor;
        groupEl.appendChild(dot);
      }
      const lbl = document.createElement('span');
      lbl.textContent = opt.label || '';
      groupEl.appendChild(lbl);
      groupHeaderPool.set(gKey, groupEl);
      return groupEl;
    }

    function updateKeyboardHighlight(newIdx, hiOpts = {}) {
      const itemEls = visibleItemEls.length
        ? visibleItemEls
        : (listContainer.querySelectorAll ? Array.from(listContainer.querySelectorAll('.ag-dropdown-item')) : Array.from(listContainer.children || []));
      const len = itemEls.length;
      if (!len) {
        keyboardFocusIndex = -1;
        trigger.removeAttribute?.('aria-activedescendant');
        return;
      }
      const wrapAround = hiOpts.wrapAround !== false;
      keyboardFocusIndex = wrapAround
        ? ((newIdx % len) + len) % len
        : Math.max(0, Math.min(newIdx, len - 1));
      const align = hiOpts.align || 'center';
      for (let idx = 0; idx < len; idx++) {
        const elNode = itemEls[idx];
        if (idx === keyboardFocusIndex) {
          addClass(elNode, 'is-keyboard-focus');
          if (elNode.id) trigger.setAttribute?.('aria-activedescendant', elNode.id);
          scrollChildInContainer(menu, elNode, align);
        } else {
          removeClass(elNode, 'is-keyboard-focus');
        }
      }
    }

    function renderList(searchKey = '', listOpts = {}) {
      clearListScrollTimer();
      const normKey = String(searchKey || '');
      const allItems = Array.isArray(listOpts.prefetchedOptions) ? listOpts.prefetchedOptions : cfg.getOptions();
      const selectedVal = cfg.getSelectedValue();

      const matchesItem = it => {
        if (!normKey) return true;
        if (cfg.filterItem) return cfg.filterItem(it, normKey);
        return getOptionSearchBlob(it).includes(normKey);
      };

      const renderEntries = [];
      let pendingHeader = null;
      visibleItems = [];
      for (let i = 0; i < allItems.length; i++) {
        const it = allItems[i];
        if (it && it.isGroupHeader) {
          pendingHeader = it;
          continue;
        }
        if (matchesItem(it)) {
          if (pendingHeader) {
            renderEntries.push(pendingHeader);
            pendingHeader = null;
          }
          renderEntries.push(it);
          visibleItems.push(it);
        }
      }

      lastAppliedSearchKey = normKey;
      keyboardFocusIndex = -1;
      trigger.removeAttribute?.('aria-activedescendant');

      if (!visibleItems.length) {
        renderedItemMap.clear();
        visibleItemEls = [];
        const emptyMsg = (typeof cfg.emptyText === 'function' ? cfg.emptyText() : cfg.emptyText) || t('dropdown.empty');
        const emptySig = `__empty__|${emptyMsg}`;
        if (lastRenderedSeqSig !== emptySig) {
          if (!emptyStateNode) {
            emptyStateNode = document.createElement('div');
            emptyStateNode.style.cssText = 'padding:10px;text-align:center;color:var(--ag-text-muted);font-size:11px';
          }
          emptyStateNode.textContent = emptyMsg;
          if (typeof listContainer.replaceChildren === 'function') listContainer.replaceChildren(emptyStateNode);
          else {
            listContainer.innerHTML = '';
            listContainer.appendChild(emptyStateNode);
          }
          lastRenderedSeqSig = emptySig;
        }
        return;
      }

      const seqParts = new Array(renderEntries.length);
      const nextNodes = new Array(renderEntries.length);
      visibleItemEls = new Array(visibleItems.length);
      renderedItemMap.clear();

      let selectableIdx = 0;
      for (let i = 0; i < renderEntries.length; i++) {
        const opt = renderEntries[i];
        if (opt && opt.isGroupHeader) {
          const groupEl = getOrBuildGroupHeaderNode(opt);
          nextNodes[i] = groupEl;
          seqParts[i] = `G:${opt.label || ''}`;
          continue;
        }

        const idx = selectableIdx++;
        const entry = getOrBuildOptionNode(opt);
        const itemEl = entry.itemEl;
        const isSelected = cfg.isItemSelected ? cfg.isItemSelected(opt, selectedVal) : (opt.value === selectedVal);
        const nextId = `${cfg.menuId}-opt-${idx}`;
        if (itemEl.id !== nextId) itemEl.id = nextId;
        const nextCls = isSelected ? 'ag-dropdown-item is-selected' : 'ag-dropdown-item';
        if (itemEl.className !== nextCls) itemEl.className = nextCls;
        itemEl.setAttribute?.('aria-selected', isSelected ? 'true' : 'false');
        itemEl.setAttribute?.('data-index', String(idx));

        renderedItemMap.set(opt.value, { itemEl, extraEl: entry.extraEl });
        visibleItemEls[idx] = itemEl;
        nextNodes[i] = itemEl;
        seqParts[i] = `I:${opt.value ?? ''}`;
      }

      const nextSeqSig = seqParts.join('\x1f');
      if (nextSeqSig !== lastRenderedSeqSig || (listContainer.children && listContainer.children.length !== nextNodes.length)) {
        const frag = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
        if (frag) {
          for (let i = 0; i < nextNodes.length; i++) frag.appendChild(nextNodes[i]);
          if (typeof listContainer.replaceChildren === 'function') listContainer.replaceChildren(frag);
          else {
            listContainer.innerHTML = '';
            listContainer.appendChild(frag);
          }
        } else {
          if (typeof listContainer.replaceChildren === 'function') listContainer.replaceChildren();
          else listContainer.innerHTML = '';
          for (let i = 0; i < nextNodes.length; i++) listContainer.appendChild(nextNodes[i]);
        }
        lastRenderedSeqSig = nextSeqSig;
      }

      if (listOpts.scrollSelected === true) {
        listScrollTimer = setTimeout(() => {
          listScrollTimer = null;
          if (!hasClass(wrap, 'is-open')) return;
          const selNode = listContainer.querySelector ? listContainer.querySelector('.ag-dropdown-item.is-selected') : null;
          scrollChildInContainer(menu, selNode, 'center');
        }, 30);
      }
    }

    function selectOption(opt) {
      closeMenu({ restoreFocus: false });
      const text = cfg.getLabelText ? cfg.getLabelText(opt) : (opt.label || opt.value);
      label.textContent = text;
      label.title = text || '';
      if (linkedSelect) {
        runWithUiHydration(() => {
          linkedSelect.value = opt.value;
        });
      }
      if (cfg.onSelect) cfg.onSelect(opt);
      focusNoScroll(trigger);
    }

    renderList(String(kw || '').trim().toLowerCase(), menuOpts);

    const keyHandler = (e) => {
      if (!e || e.isComposing || e.keyCode === 229) return;
      if (searchImeGuard.isPostCompositionKeySuppressed(e)) {
        e.stopPropagation?.();
        return;
      }
      if (!hasClass(wrap, 'is-open')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault?.();
        e.stopPropagation?.();
        flushPendingSearch();
        const nextIdx = keyboardFocusIndex < 0 ? 0 : keyboardFocusIndex + 1;
        updateKeyboardHighlight(nextIdx, { wrapAround: true, align: 'center' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault?.();
        e.stopPropagation?.();
        flushPendingSearch();
        const prevIdx = keyboardFocusIndex <= 0 ? (visibleItems.length - 1) : (keyboardFocusIndex - 1);
        updateKeyboardHighlight(prevIdx, { wrapAround: true, align: 'center' });
      } else if (e.key === 'Home') {
        e.preventDefault?.();
        e.stopPropagation?.();
        flushPendingSearch();
        updateKeyboardHighlight(0, { wrapAround: false, align: 'center' });
      } else if (e.key === 'End') {
        e.preventDefault?.();
        e.stopPropagation?.();
        flushPendingSearch();
        updateKeyboardHighlight(visibleItems.length - 1, { wrapAround: false, align: 'center' });
      } else if (e.key === 'Enter') {
        e.preventDefault?.();
        e.stopPropagation?.();
        flushPendingSearch();
        if (keyboardFocusIndex >= 0 && visibleItems[keyboardFocusIndex]) {
          selectOption(visibleItems[keyboardFocusIndex]);
        } else if (visibleItems.length === 1) {
          selectOption(visibleItems[0]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault?.();
        e.stopPropagation?.();
        closeMenu({ restoreFocus: true });
      }
    };

    if (typeof wrap._activeKeyHandler === 'function') {
      menu.removeEventListener?.('keydown', wrap._activeKeyHandler);
    }
    if (searchInput) searchInput.addEventListener('keydown', keyHandler);
    menu.addEventListener('keydown', keyHandler);
    wrap._activeKeyHandler = keyHandler;
  }

  let inputFocusTimer = null;
  function clearInputFocusTimer() {
    if (inputFocusTimer) {
      clearTimeout(inputFocusTimer);
      inputFocusTimer = null;
    }
  }

  function computeMenuSig(val, opts) {
    const langTag = typeof currentPanelLanguage !== 'undefined' ? currentPanelLanguage : 'zh-CN';
    return `${langTag}|${val || ''}|` + opts.map(o => `${o.value || ''}:${o.label || ''}:${o.displayLeft || ''}:${o.displayRight || ''}:${o.badgeText || ''}:${o.tooltip || ''}:${o.isGroupHeader ? 1 : 0}`).join(';');
  }

  renderMenu('', { scrollSelected: false });

  function toggleOpen() {
    const isOpen = hasClass(wrap, 'is-open');
    if (!isOpen) {
      closeAllDropdowns(wrap);
      clearInputFocusTimer();

      const optsSnapshot = cfg.getOptions();
      applyDropdownPlacement(optsSnapshot);

      addClass(wrap, 'is-open');
      trigger.setAttribute?.('aria-expanded', 'true');
      lastClosedMenuSig = computeMenuSig(cfg.getSelectedValue(), optsSnapshot);
      renderMenu('', { scrollSelected: true, prefetchedOptions: optsSnapshot });
      inputFocusTimer = setTimeout(() => {
        inputFocusTimer = null;
        if (!hasClass(wrap, 'is-open')) return;
        const input = menu.querySelector ? menu.querySelector('.ag-dropdown-search-input') : null;
        if (input) focusNoScroll(input);
      }, 50);
    } else {
      closeMenu({ restoreFocus: false });
    }
  }

  trigger.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    toggleOpen();
  });

  trigger.addEventListener('keydown', (e) => {
    if (!e || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault?.();
      if (hasClass(wrap, 'is-open') && e.key === 'Enter' && typeof wrap._activeKeyHandler === 'function') {
        wrap._activeKeyHandler(e);
      } else {
        toggleOpen();
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!hasClass(wrap, 'is-open')) {
        e.preventDefault?.();
        toggleOpen();
      }
      if (typeof wrap._activeKeyHandler === 'function') {
        wrap._activeKeyHandler(e);
      }
    } else if (e.key === 'Escape') {
      if (hasClass(wrap, 'is-open')) {
        e.preventDefault?.();
        e.stopPropagation?.();
        closeMenu({ restoreFocus: true });
      }
    }
  });

  const controller = {
    refresh: () => {
      const val = cfg.getSelectedValue();
      const opts = cfg.getOptions();
      const found = opts.find(o => !o.isGroupHeader && o.value === val);
      const nextText = found
        ? (cfg.getLabelText ? cfg.getLabelText(found) : (found.label || found.value))
        : (typeof cfg.emptyLabel === 'function' ? cfg.emptyLabel() : cfg.emptyLabel);
      if (nextText != null && label.textContent !== nextText) {
        label.textContent = nextText;
      }
      label.title = label.textContent || '';
      const nextAria = cfg.getAriaLabel ? cfg.getAriaLabel() : (linkedSelect?.getAttribute?.('aria-label') || cfg.ariaLabel);
      if (nextAria) trigger.setAttribute?.('aria-label', nextAria);
      const isOpenNow = hasClass(wrap, 'is-open');
      const optsSig = computeMenuSig(val, opts);
      const needsRender = optsSig !== lastClosedMenuSig || (isOpenNow && typeof cfg.renderOptionExtras === 'function');
      if (needsRender) {
        lastClosedMenuSig = optsSig;
        if (isOpenNow) {
          const prevInput = menu.querySelector ? menu.querySelector('.ag-dropdown-search-input') : null;
          const prevSearchVal = prevInput ? String(prevInput.value || '') : '';
          const rootActive = typeof wrap.getRootNode === 'function' ? wrap.getRootNode()?.activeElement : null;
          const docActive = typeof document !== 'undefined' ? document.activeElement : null;
          const wasSearchFocused = Boolean(prevInput && (prevInput === rootActive || prevInput === docActive));
          const selStart = wasSearchFocused && typeof prevInput.selectionStart === 'number' ? prevInput.selectionStart : null;
          const selEnd = wasSearchFocused && typeof prevInput.selectionEnd === 'number' ? prevInput.selectionEnd : null;
          renderMenu(prevSearchVal, { scrollSelected: false, prefetchedOptions: opts });
          if (wasSearchFocused) {
            const nextInput = menu.querySelector ? menu.querySelector('.ag-dropdown-search-input') : null;
            if (nextInput) {
              focusNoScroll(nextInput);
              if (selStart !== null && selEnd !== null && typeof nextInput.setSelectionRange === 'function') {
                try { nextInput.setSelectionRange(selStart, selEnd); } catch { }
              }
            }
          }
        } else {
          renderMenu('', { scrollSelected: false, prefetchedOptions: opts });
        }
      }
    },
    isOpen: () => hasClass(wrap, 'is-open'),
    getPlacementGeom: () => (cachedPlacementGeom ? { ...cachedPlacementGeom } : null),
    updateItemsInPlace: (updater) => {
      if (typeof updater !== 'function') return;
      for (const [val, entry] of renderedItemMap.entries()) {
        updater(val, entry.itemEl, entry.extraEl);
      }
    },
    close: (closeOpts = {}) => {
      closeMenu({ restoreFocus: Boolean(closeOpts.restoreFocus) });
    },
    open: () => toggleOpen(),
    wrap
  };
  wrap._controller = controller;
  return controller;
}

const CURRENCY_DISPLAY_NAMES_CACHE = new Map();
function getIntlCurrencyName(code, lang) {
  try {
    if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return '';
    const c = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(c)) return '';
    const loc = typeof getPanelDateLocale === 'function' ? getPanelDateLocale(lang) : 'en-US';
    let dn = CURRENCY_DISPLAY_NAMES_CACHE.get(loc);
    if (!dn) {
      dn = new Intl.DisplayNames([loc], { type: 'currency' });
      CURRENCY_DISPLAY_NAMES_CACHE.set(loc, dn);
    }
    const name = dn.of(c);
    return (name && name !== c) ? name : '';
  } catch {
    return '';
  }
}

function formatOptionLabelByLang(opt) {
  if (!opt) return '';
  if (opt.value === 'auto') return t('plan.tier.auto');
  if (opt.value === 'free') return t('plan.tier.free');
  if (currentPanelLanguage === 'zh-CN') return opt.label;
  if (currentPanelLanguage === 'zh-TW') return opt.labelTw || opt.label;
  if (currentPanelLanguage === 'en') {
    if (opt.labelEn) return opt.labelEn;
    if (opt.code && opt.symbol) return `${opt.code} · ${opt.symbol}${opt.nameEn ? ' ' + opt.nameEn : ''}`;
    if (opt.value && opt.value !== '未知') {
      return `${opt.code || opt.value}`;
    }
    return t('plan.country.auto');
  }
  if (opt.code && opt.symbol) {
    const locCur = getIntlCurrencyName(opt.code, currentPanelLanguage) || opt.nameEn || '';
    return `${opt.code} · ${opt.symbol}${locCur ? ' ' + locCur : ''}`;
  }
  if (opt.value === '未知') return t('plan.country.auto');
  if (opt.code && typeof getLocalizedPresetName === 'function') {
    const locName = getLocalizedPresetName(opt.code, currentPanelLanguage);
    return `${opt.code} ${locName || ''}`.trim();
  }
  return opt.labelEn || opt.label;
}

const PLAN_TIER_OPTIONS = [
  { value: 'auto', label: '自动检测', labelZh: '自动检测', labelTw: '自動檢測', labelEn: 'Auto-detect' },
  { value: 'free', label: '免费版', labelZh: '免费版', labelTw: '免費版', labelEn: 'Free' },
  { value: 'plus', label: 'Google AI Plus', labelZh: 'Google AI Plus', labelTw: 'Google AI Plus', labelEn: 'Google AI Plus' },
  { value: 'pro', label: 'Google AI Pro', labelZh: 'Google AI Pro', labelTw: 'Google AI Pro', labelEn: 'Google AI Pro' },
  { value: 'ultra_5x', label: 'Google AI Ultra 5x', labelZh: 'Google AI Ultra 5x', labelTw: 'Google AI Ultra 5x', labelEn: 'Google AI Ultra 5x' },
  { value: 'ultra_20x', label: 'Google AI Ultra 20x', labelZh: 'Google AI Ultra 20x', labelTw: 'Google AI Ultra 20x', labelEn: 'Google AI Ultra 20x' },
  { value: 'ultra', label: 'Google AI Ultra', labelZh: 'Google AI Ultra', labelTw: 'Google AI Ultra', labelEn: 'Google AI Ultra' },
  { value: 'team_standard', label: 'Team Standard', labelZh: 'Team Standard', labelTw: 'Team Standard', labelEn: 'Team Standard' },
  { value: 'team_premium', label: 'Team Premium', labelZh: 'Team Premium', labelTw: 'Team Premium', labelEn: 'Team Premium' },
  { value: 'enterprise', label: 'Gemini Enterprise', labelZh: 'Gemini Enterprise', labelTw: 'Gemini Enterprise', labelEn: 'Gemini Enterprise' },
  { value: 'payg', label: 'Workspace / Cloud 按量计费', labelZh: 'Workspace / Cloud 按量计费', labelTw: 'Workspace / Cloud 按量計費', labelEn: 'Workspace / Cloud PAYG' }
];

function getActivePlanSpecKeyForDropdown() {
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const ps = ANTIGRAVITY_TOKEN_DATA?.planStatus || {};
  if (core && typeof core.resolvePlanSpecKey === 'function') {
    const sk = core.resolvePlanSpecKey(
      ps.planTierOverride && ps.planTierOverride !== 'auto' ? ps.planTierOverride : (ps.tierKey || 'pro'),
      ps.multiplier,
      ps.planTierOverride && ps.planTierOverride !== 'auto' ? ps.planTierOverride : (ps.tierName || '')
    );
    return (sk === 'unknown' || sk === 'custom') ? 'pro' : sk;
  }
  if (ps.planTierOverride && ps.planTierOverride !== 'auto') return ps.planTierOverride;
  return (!ps.tierKey || ps.tierKey === 'unknown' || ps.tierKey === 'custom') ? 'pro' : ps.tierKey;
}

function refreshDirectPlanTierDisplay(currentVal) {
  const label = el('direct-tier-label');
  const tag = el('p-det-tier-tag');
  if (!label) return;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const effectiveCustom = (typeof getStoredCustomPlanSnapshot === 'function') ? getStoredCustomPlanSnapshot(email) : null;
  const override = currentVal || ps.planTierOverride || effectiveCustom?.planTierOverride || 'auto';
  const matched = PLAN_TIER_OPTIONS.find(o => o.value === override);
  if (override && override !== 'auto') {
    label.textContent = matched ? formatOptionLabelByLang(matched) : override;
    if (tag) tag.style.display = 'inline-block';
  } else {
    label.textContent = formatOptionLabelByLang(PLAN_TIER_OPTIONS[0]);
    if (tag) tag.style.display = 'none';
  }
}

function refreshDirectCountryDisplay(currentCountryVal) {
  const label = el('direct-country-label');
  if (!label) return;
  const rawVal = currentCountryVal || ANTIGRAVITY_TOKEN_DATA.planStatus?.country || '';
  const val = (!rawVal || rawVal === '未知' || rawVal === 'Unknown') ? '未知' : String(rawVal).trim();
  const matched = COUNTRY_OPTIONS.find(o => o.value === val || o.label === val || o.labelTw === val || o.labelEn === val)
    || (val !== '未知' ? COUNTRY_OPTIONS.find(o => o.value !== '未知' && localizeRegionDisplayValue(o.value, currentPanelLanguage) === localizeRegionDisplayValue(val, currentPanelLanguage)) : null);
  if (matched) {
    label.textContent = formatOptionLabelByLang(matched);
  } else if (val !== '未知') {
    label.textContent = localizeRegionDisplayValue(val) || val;
  } else {
    label.textContent = t('plan.country.auto');
  }
}

function refreshDirectRegionDisplay(currentRegionText) {
  const directLabel = el('direct-region-label');
  if (!directLabel) return;
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const presets = core?.SUBSCRIPTION_REGIONS_PRESET || [];
  const reg = currentRegionText || ANTIGRAVITY_TOKEN_DATA.planStatus?.region || '未知';
  const isUnk = !reg || reg === '未知' || reg === 'Unknown' || String(reg).includes('未在当前会话中获取');
  const matched = !isUnk
    ? (core?.findRegionPreset ? core.findRegionPreset(reg) : presets.find(p => p.id === reg || p.name === reg || p.nameTw === reg || p.nameEn === reg))
    : null;
  if (matched) {
    const activeSpecKey = getActivePlanSpecKeyForDropdown();
    directLabel.textContent = formatPresetRegionLineParts(matched, currentPanelLanguage, activeSpecKey).full;
  } else if (!isUnk) {
    directLabel.textContent = localizeRegionDisplayValue(reg) || reg;
  } else {
    directLabel.textContent = t('dropdown.regionUnknownShort');
  }
}

function refreshDirectCurrencyDisplay(currentCurrencyVal) {
  const label = el('direct-currency-label');
  if (!label) return;
  let val = currentCurrencyVal || ANTIGRAVITY_TOKEN_DATA.planStatus?.currency || 'USD';
  if (val === 'NTD') val = 'TWD';
  const matched = CURRENCY_OPTIONS.find(o => o.value === val);
  label.textContent = matched ? formatOptionLabelByLang(matched) : val;
}

function renderDirectRegionMenu(filterText = '') {
  const directWrap = el('direct-region-wrap');
  if (directWrap?._controller) {
    directWrap._controller.open();
  }
}

let planDetailExpanded = false;
const savedCustomPlanByEmail = new Map();
let lastSavedCustomPlan = null;
let lastSavedCustomPlanEmailKey = '';
let lastSaveResult = { ok: true, error: '' };
let saveFeedbackTimer = null;

function normalizeCustomPlanEmailKey(email) {
  const raw = String(email || '').trim().toLowerCase();
  return (!raw || raw === 'default') ? 'default' : raw;
}

function isExplicitCustomPlanEmail(emailKey) {
  return Boolean(emailKey && emailKey !== 'default');
}

function getCustomPlanStorageKey(emailKey) {
  return isExplicitCustomPlanEmail(emailKey)
    ? ('ag_custom_plan_' + emailKey)
    : 'ag_custom_plan_default';
}

function setSavedCustomPlanCache(email, planObj) {
  const emailKey = normalizeCustomPlanEmailKey(email);
  if (planObj && typeof planObj === 'object') {
    const copy = { ...planObj };
    savedCustomPlanByEmail.set(emailKey, copy);
    lastSavedCustomPlan = { ...copy };
    lastSavedCustomPlanEmailKey = emailKey;
  } else {
    savedCustomPlanByEmail.delete(emailKey);
    if (!isExplicitCustomPlanEmail(emailKey) || lastSavedCustomPlanEmailKey === emailKey) {
      lastSavedCustomPlan = null;
      lastSavedCustomPlanEmailKey = '';
    }
  }
  return emailKey;
}

function captureWindowCustomPlanSnapshot() {
  if (typeof window === 'undefined') {
    return { hasWindow: false, hadSettingsObj: false, hadCustomPlan: false, prevCustomPlan: undefined };
  }
  const cur = window.__AGContextMeterSettings;
  const hadSettingsObj = Boolean(cur && typeof cur === 'object');
  const hadCustomPlan = hadSettingsObj && Object.prototype.hasOwnProperty.call(cur, 'customPlan');
  const prevCustomPlan = hadCustomPlan
    ? ((cur.customPlan && typeof cur.customPlan === 'object') ? { ...cur.customPlan } : cur.customPlan)
    : undefined;
  return { hasWindow: true, hadSettingsObj, hadCustomPlan, prevCustomPlan };
}

function mergeWindowMeterSettings(patch) {
  if (typeof window === 'undefined') return null;
  const prev = (window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object')
    ? window.__AGContextMeterSettings
    : {};
  const next = { ...prev, ...patch };
  window.__AGContextMeterSettings = next;
  return next;
}

function restoreWindowCustomPlanSnapshot(winSnap) {
  if (!winSnap || !winSnap.hasWindow || typeof window === 'undefined') return;
  const cur = window.__AGContextMeterSettings;
  if (!cur || typeof cur !== 'object') {
    if (winSnap.hadSettingsObj && winSnap.hadCustomPlan) {
      window.__AGContextMeterSettings = {
        customPlan: (winSnap.prevCustomPlan && typeof winSnap.prevCustomPlan === 'object')
          ? { ...winSnap.prevCustomPlan }
          : winSnap.prevCustomPlan
      };
    }
    return;
  }
  const next = { ...cur };
  if (winSnap.hadCustomPlan) {
    next.customPlan = (winSnap.prevCustomPlan && typeof winSnap.prevCustomPlan === 'object')
      ? { ...winSnap.prevCustomPlan }
      : winSnap.prevCustomPlan;
  } else {
    delete next.customPlan;
  }
  window.__AGContextMeterSettings = next;
}

function showPlanSaveFeedback(ok, message) {
  lastSaveResult = { ok: Boolean(ok), error: ok ? '' : (message || t('dropdown.saveFailed')) };
  const fb = el('plan-save-feedback');
  if (!fb) return;
  if (saveFeedbackTimer) {
    clearTimeout(saveFeedbackTimer);
    saveFeedbackTimer = null;
  }
  fb.style.display = 'inline-block';
  fb.style.color = ok ? '#22c55e' : '#ef4444';
  fb.textContent = ok ? (message || t('dropdown.autoSaved')) : t('dropdown.saveFailedDetail', { msg: message || t('dropdown.writeCfgFailed') });
  if (ok) {
    saveFeedbackTimer = setTimeout(() => {
      if (fb) fb.style.display = 'none';
      saveFeedbackTimer = null;
    }, 2800);
  }
}

function closeOpenRegionDropdowns() {
  const roots = typeof getPluginSearchRoots === 'function'
    ? getPluginSearchRoots()
    : [(typeof shadow !== 'undefined' && shadow && shadow.querySelectorAll) ? shadow : (typeof document !== 'undefined' ? document : null)].filter(Boolean);
  for (const rootScope of roots) {
    try {
      rootScope?.querySelectorAll?.('.ag-dropdown-wrapper.is-open')?.forEach(w => {
        if (w._controller && typeof w._controller.close === 'function') {
          w._controller.close({ restoreFocus: false });
        } else {
          removeClass(w, 'is-open');
          const tr = w.querySelector?.('.ag-dropdown-trigger');
          tr?.setAttribute?.('aria-expanded', 'false');
          tr?.removeAttribute?.('aria-activedescendant');
        }
      });
    } catch { }
  }
  if (typeof closeValidEndDatePicker === 'function') {
    try { closeValidEndDatePicker(); } catch { }
  }
  try {
    if (
      typeof planPageRedesignCtrl !== 'undefined'
      && planPageRedesignCtrl
      && typeof planPageRedesignCtrl.closeWheel === 'function'
    ) {
      planPageRedesignCtrl.closeWheel({ restoreFocus: false });
    }
  } catch { }
}

function setPlanDetailExpanded(expanded, options = {}) {
  const card = el('plan-detail-card');
  const inPortal = Boolean(card && card.closest?.('.ag-ph-plan-portal-body'));
  if (inPortal && options.ignoreWhenInPortal) {
    return planDetailExpanded;
  }
  const next = Boolean(expanded) && (inPortal || activeTokenView === 'tokens');
  if (!options.force && next === planDetailExpanded && card && card.getAttribute?.('data-expanded') === String(next)) {
    return planDetailExpanded;
  }
  planDetailExpanded = next;
  const btn = el('btn-plan-detail-toggle');
  const form = el('plan-custom-form');

  if (card) {
    card.style.display = next ? 'block' : 'none';
    card.classList?.toggle?.('is-expanded', next);
    card.setAttribute?.('data-expanded', String(next));
    if (!next) {
      try { card.scrollTop = 0; } catch { }
    }
  }
  if (btn) {
    btn.textContent = next ? t('plan.detail.toggleClose') : t('plan.detail.toggleOpen');
    btn.setAttribute?.('aria-expanded', String(next));
  }
  if (!next) {
    if (form) form.style.display = 'none';
    closeOpenRegionDropdowns();
  }
  if (!options.skipReposition) {
    positionFloatingPanels();
  }
  return planDetailExpanded;
}

let currentSaveSeq = 0;

function getStoredCustomPlanSnapshot(email = 'default') {
  const emailKey = normalizeCustomPlanEmailKey(email);
  const explicitEmail = isExplicitCustomPlanEmail(emailKey);
  const cachedForEmail = savedCustomPlanByEmail.get(emailKey);
  if (cachedForEmail && typeof cachedForEmail === 'object') {
    return { ...cachedForEmail };
  }
  try {
    const key = getCustomPlanStorageKey(emailKey);
    const raw = localStorage?.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        savedCustomPlanByEmail.set(emailKey, { ...parsed });
        return { ...parsed };
      }
    }
  } catch { }
  const rawPs = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const psEmailKey = normalizeCustomPlanEmailKey(rawPs.email);
  const psMatchesEmail = explicitEmail
    ? (!isExplicitCustomPlanEmail(psEmailKey) || psEmailKey === emailKey)
    : !isExplicitCustomPlanEmail(psEmailKey);
  const ps = psMatchesEmail ? rawPs : {};
  const hasExplicitCustomPaid = Boolean(ps.isZeroExtraCost || (ps.actualPricePaid !== null && ps.actualPricePaid !== undefined && ps.actualPricePaid !== ''));
  const pm = (ps.priceMode === 'custom' || ps.priceMode === 'preset')
    ? ps.priceMode
    : (ps.priceSource === 'custom' && hasExplicitCustomPaid ? 'custom' : 'preset');
  return {
    ...(ps.planTierOverride && ps.planTierOverride !== 'auto' ? { planTierOverride: ps.planTierOverride } : {}),
    accountRegion: (ps.accountRegion && !ps.accountRegion.includes('未知')) ? ps.accountRegion : ((ps.country && !ps.country.includes('未知')) ? ps.country : undefined),
    country: (ps.country && !ps.country.includes('未知')) ? ps.country : undefined,
    subscriptionCountry: (ps.subscriptionCountry && !ps.subscriptionCountry.includes('未知')) ? ps.subscriptionCountry : ((ps.subscriptionRegion && !ps.subscriptionRegion.includes('未知')) ? ps.subscriptionRegion : ((ps.region && !ps.region.includes('未知')) ? ps.region : undefined)),
    subscriptionRegion: (ps.subscriptionRegion && !ps.subscriptionRegion.includes('未知')) ? ps.subscriptionRegion : ((ps.region && !ps.region.includes('未知')) ? ps.region : undefined),
    region: (ps.region && !ps.region.includes('未知')) ? ps.region : undefined,
    subscriptionCurrency: ps.subscriptionCurrency || ps.currency || 'USD',
    currency: ps.currency || 'USD',
    currencySource: ps.currencySource || 'default',
    currencySymbol: ps.currencySymbol || '$',
    actualPricePaid: ps.actualPricePaid ?? null,
    customActualPrice: (pm === 'custom' && ps.actualPricePaid !== null) ? ps.actualPricePaid : null,
    priceMode: pm,
    billingCycle: (ps.billingCycle && !ps.billingCycle.includes('未知')) ? ps.billingCycle : '月付',
    acquisitionSource: ps.acquisitionSource || 'normal_paid',
    acquisitionSourceName: ps.acquisitionSourceName || undefined,
    isZeroExtraCost: Boolean(ps.isZeroExtraCost),
    validEndDate: ps.validEndDate || null,
    customNote: ps.customNote || '',
    priceSource: ps.priceSource || (pm === 'preset' ? 'preset_region' : 'custom')
  };
}

async function persistSettingsToHost(payload = {}) {
  const thisSeq = ++currentSaveSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = payload.email || ps.email || 'default';
  const emailKey = normalizeCustomPlanEmailKey(email);
  const storageKey = getCustomPlanStorageKey(emailKey);
  const customObj = payload.customPlan || null;
  const prevWinCustomPlanSnap = captureWindowCustomPlanSnapshot();

  const hasIpc = typeof window !== 'undefined' && typeof window.contextMeterAPI?.saveSettings === 'function';
  const hasLive = typeof window !== 'undefined' && Boolean(window.__AGContextMeterLive?.port);
  if (!hasIpc && !hasLive) {
    showPlanSaveFeedback(false, t('dropdown.noPersistBridge'));
    return { ok: false, error: 'NO_HOST_BRIDGE' };
  }

  try {
    let res = null;
    const savePayload = { ...payload, email, saveSeq: thisSeq };
    if (typeof callBackendWithPriority === 'function') {
      const out = await callBackendWithPriority({
        ipcCall: hasIpc ? () => window.contextMeterAPI.saveSettings(savePayload) : null,
        liveRoute: '/save-settings',
        liveBody: savePayload
      });
      res = out.result;
    } else if (hasIpc) {
      res = await window.contextMeterAPI.saveSettings(savePayload);
    } else if (hasLive) {
      const live = window.__AGContextMeterLive;
      const resp = await fetch(`http://127.0.0.1:${live.port}/save-settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
        body: JSON.stringify(savePayload)
      });
      if (!resp.ok) {
        if (thisSeq >= currentSaveSeq) {
          restoreWindowCustomPlanSnapshot(prevWinCustomPlanSnap);
        }
        showPlanSaveFeedback(false, `HTTP ${resp.status}`);
        return { ok: false, error: `HTTP ${resp.status}` };
      }
      res = await resp.json().catch(() => null);
    }

    if (thisSeq < currentSaveSeq) {
      return { ok: true, superseded: true };
    }

    if (!res || res.ok === false) {
      restoreWindowCustomPlanSnapshot(prevWinCustomPlanSnap);
      const errMsg = translateBackendText(res?.error) || t('dropdown.writeCfgFailed');
      showPlanSaveFeedback(false, errMsg);
      return { ok: false, error: errMsg };
    }

    if (payload.clearPlan) {
      setSavedCustomPlanCache(emailKey, null);
      mergeWindowMeterSettings({ ok: true, customPlan: null });
      try {
        localStorage?.removeItem(storageKey);
      } catch { }
    } else {
      const savedPlan = res.customPlan || customObj;
      if (savedPlan && typeof savedPlan === 'object') {
        setSavedCustomPlanCache(emailKey, savedPlan);
        mergeWindowMeterSettings({ ok: true, customPlan: { ...savedPlan } });
        try {
          const jsonStr = JSON.stringify(savedPlan);
          localStorage?.setItem(storageKey, jsonStr);
        } catch { }
      } else {
        setSavedCustomPlanCache(emailKey, null);
        mergeWindowMeterSettings({ ok: true, customPlan: null });
      }
    }

    showPlanSaveFeedback(true, t('dropdown.autoSaved'));
    return res;
  } catch (err) {
    if (thisSeq >= currentSaveSeq) {
      restoreWindowCustomPlanSnapshot(prevWinCustomPlanSnap);
      showPlanSaveFeedback(false, err?.message || t('dropdown.persistErr'));
    }
    return { ok: false, error: err?.message || t('dropdown.persistErr') };
  }
}

function capturePlanRollbackSnapshot(email = 'default') {
  const emailKey = normalizeCustomPlanEmailKey(email);
  const ps = ANTIGRAVITY_TOKEN_DATA?.planStatus ? { ...ANTIGRAVITY_TOKEN_DATA.planStatus } : null;
  const hadBucketEntry = savedCustomPlanByEmail.has(emailKey);
  const bucketVal = hadBucketEntry ? savedCustomPlanByEmail.get(emailKey) : null;
  const prevBucketEntry = (bucketVal && typeof bucketVal === 'object') ? { ...bucketVal } : null;
  const prevLastSaved = (lastSavedCustomPlan && typeof lastSavedCustomPlan === 'object') ? { ...lastSavedCustomPlan } : null;
  return {
    email,
    emailKey,
    prevPlanStatus: ps,
    hadBucketEntry,
    prevBucketEntry,
    prevSavedCustomPlan: prevBucketEntry,
    prevLastSavedCustomPlan: prevLastSaved,
    prevLastSavedEmailKey: lastSavedCustomPlanEmailKey,
    prevWindowCustomPlanSnap: captureWindowCustomPlanSnapshot()
  };
}

function rollbackOptimisticPlanState(snap, onRollback) {
  if (!snap) return;
  const emailKey = snap.emailKey || normalizeCustomPlanEmailKey(snap.email);
  if (snap.hadBucketEntry && snap.prevBucketEntry && typeof snap.prevBucketEntry === 'object') {
    savedCustomPlanByEmail.set(emailKey, { ...snap.prevBucketEntry });
  } else {
    savedCustomPlanByEmail.delete(emailKey);
  }
  lastSavedCustomPlan = snap.prevLastSavedCustomPlan ? { ...snap.prevLastSavedCustomPlan } : null;
  lastSavedCustomPlanEmailKey = snap.prevLastSavedEmailKey || '';
  restoreWindowCustomPlanSnapshot(snap.prevWindowCustomPlanSnap);
  if (snap.prevPlanStatus) {
    ANTIGRAVITY_TOKEN_DATA.planStatus = { ...snap.prevPlanStatus };
  }
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  refreshDirectPlanTierDisplay(ps.planTierOverride || 'auto');
  refreshDirectCountryDisplay(ps.country);
  refreshDirectRegionDisplay(ps.region);
  refreshDirectCurrencyDisplay(ps.currency);
  el('direct-tier-wrap')?._controller?.refresh?.();
  el('direct-country-wrap')?._controller?.refresh?.();
  el('direct-region-wrap')?._controller?.refresh?.();
  el('direct-currency-wrap')?._controller?.refresh?.();
  renderPlanDetail(ps, { skipPriceAnimation: true });
  renderActiveCostEstimateView();
  try {
    if (typeof window !== 'undefined' && typeof window.__agContextMeterViews?.syncProfilePlanPriceCard === 'function') {
      window.__agContextMeterViews.syncProfilePlanPriceCard();
    }
  } catch { }
  if (typeof onRollback === 'function') {
    try { onRollback(ps); } catch { }
  }
}

function persistPlanAsyncWithRollback(payload, rollbackSnap, onRollback = null) {
  const expectedSeq = currentSaveSeq + 1;
  return persistSettingsToHost(payload).then((res) => {
    if (
      res
      && res.ok === false
      && !res.superseded
      && res.error !== 'NO_HOST_BRIDGE'
      && expectedSeq === currentSaveSeq
    ) {
      rollbackOptimisticPlanState(rollbackSnap, onRollback);
    }
    return res;
  });
}

function applyCustomPlanObjectLocally(customObj, email = 'default', renderOpts = {}) {
  if (customObj && typeof customObj === 'object') {
    setSavedCustomPlanCache(email, customObj);
  }
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const rawLive = ANTIGRAVITY_TOKEN_DATA.rawPlanStatus || null;
  const cleanLive = rawLive
    ? { ...rawLive, region: '未知', subscriptionRegion: '未知', country: '未知', actualPricePaid: null, regionSource: 'unknown', priceSource: 'unknown' }
    : null;

  if (core && core.resolveEffectivePlanStatus) {
    ANTIGRAVITY_TOKEN_DATA.planStatus = core.resolveEffectivePlanStatus(cleanLive, customObj, { currentEmail: email });
  } else if (customObj) {
    const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
    const sym = (core?.CURRENCY_SYMBOLS && customObj.currency) ? (core.CURRENCY_SYMBOLS[customObj.currency] || customObj.currencySymbol || '$') : (customObj.currencySymbol || '$');
    ANTIGRAVITY_TOKEN_DATA.planStatus = {
      ...ps,
      country: customObj.country || ps.country || '未知',
      countrySource: customObj.country ? 'custom' : (ps.countrySource || 'unknown'),
      region: customObj.subscriptionRegion || customObj.region || ps.region || '未知',
      subscriptionRegion: customObj.subscriptionRegion || customObj.region || ps.subscriptionRegion || '未知',
      regionSource: (customObj.subscriptionRegion || customObj.region) ? 'custom' : (ps.regionSource || 'unknown'),
      currency: customObj.currency || ps.currency || 'USD',
      currencySource: customObj.currency ? 'custom' : (ps.currencySource || 'default'),
      currencySymbol: sym,
      actualPricePaid: customObj.actualPricePaid !== undefined ? customObj.actualPricePaid : ps.actualPricePaid,
      priceSource: customObj.priceSource || 'custom'
    };
  }
  renderPlanDetail(ANTIGRAVITY_TOKEN_DATA.planStatus, renderOpts);
  renderActiveCostEstimateView();
  try {
    if (typeof window !== 'undefined' && typeof window.__agContextMeterViews?.syncProfilePlanPriceCard === 'function') {
      window.__agContextMeterViews.syncProfilePlanPriceCard();
    }
  } catch { }
}

function switchPlanPriceMode(newMode) {
  try { if (typeof planPageRedesignCtrl !== 'undefined') planPageRedesignCtrl?.cancelInlinePriceEdit?.(); } catch { }
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const targetMode = newMode === 'custom' ? 'custom' : 'preset';

  let customObj = null;
  if (targetMode === 'preset') {
    const activeSpecKey = getActivePlanSpecKeyForDropdown();
    const currentReg = prevCustom.subscriptionCountry || prevCustom.subscriptionRegion || prevCustom.region || ps.region || '';
    const matched = core?.findRegionPreset
      ? core.findRegionPreset(currentReg)
      : core?.SUBSCRIPTION_REGIONS_PRESET?.find(p => p.id === currentReg || p.name === currentReg);
    const refLookup = (matched && typeof core?.getRegionPlanReferencePrice === 'function')
      ? core.getRegionPlanReferencePrice(matched, activeSpecKey)
      : null;
    const curCode = refLookup?.currency || matched?.currency || prevCustom.subscriptionCurrency || prevCustom.currency || 'USD';
    const curSymbol = refLookup?.symbol || matched?.symbol || core?.CURRENCY_SYMBOLS?.[curCode] || '$';
    const paid = (refLookup && refLookup.available && refLookup.monthlyPrice !== null && refLookup.monthlyPrice !== undefined)
      ? refLookup.monthlyPrice
      : null;

    customObj = {
      ...prevCustom,
      priceMode: 'preset',
      priceSource: paid !== null ? (refLookup?.source || 'preset_region') : 'unknown',
      resetCustomPaid: true,
      subscriptionCurrency: curCode,
      currency: curCode,
      currencySource: matched ? 'preset_region' : (prevCustom.currencySource || 'default'),
      currencySymbol: curSymbol,
      billingCycle: activeSpecKey === 'free' ? '免费/赠送' : '月付',
      isZeroExtraCost: activeSpecKey === 'free',
      updatedAt: new Date().toISOString()
    };
    delete customObj.customActualPrice;
    if (paid !== null) customObj.actualPricePaid = paid;
    else delete customObj.actualPricePaid;
    applyCustomPlanObjectLocally(customObj, email);
    void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
  } else {
    const isZero = Boolean(prevCustom.isZeroExtraCost || prevCustom.actualPricePaid === 0);
    const paid = isZero ? 0 : (prevCustom.actualPricePaid !== null && prevCustom.actualPricePaid !== undefined ? prevCustom.actualPricePaid : (prevCustom.customActualPrice ?? null));

    customObj = {
      ...prevCustom,
      priceMode: 'custom',
      priceSource: 'custom',
      actualPricePaid: paid,
      customActualPrice: paid,
      updatedAt: new Date().toISOString()
    };
    applyCustomPlanObjectLocally(customObj, email);
    togglePlanCustomForm(true);
    void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
  }
}

function applyDirectRegionSelection(regionItem) {
  if (!regionItem) return;
  try { if (typeof planPageRedesignCtrl !== 'undefined') planPageRedesignCtrl?.cancelInlinePriceEdit?.(); } catch { }
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  const localizedName = getLocalizedPresetName(regionItem, currentPanelLanguage).trim();
  const regionName = `${regionItem.id} ${localizedName}`;
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const activeSpecKey = getActivePlanSpecKeyForDropdown();

  const hasExplicitCustomPaid = Boolean(prevCustom.isZeroExtraCost || (prevCustom.actualPricePaid !== null && prevCustom.actualPricePaid !== undefined && prevCustom.actualPricePaid !== ''));
  const currentPriceMode = (prevCustom.priceMode === 'custom' || prevCustom.priceMode === 'preset')
    ? prevCustom.priceMode
    : (prevCustom.priceSource === 'custom' && hasExplicitCustomPaid ? 'custom' : 'preset');

  let curCode = regionItem.currency;
  let curSymbol = core?.CURRENCY_SYMBOLS?.[curCode] || regionItem.symbol || '$';
  let paid = null;
  let priceSource = 'preset_region';
  let isZero = false;
  let cycle = '月付';

  if (currentPriceMode === 'custom') {
    isZero = Boolean(prevCustom.isZeroExtraCost || prevCustom.actualPricePaid === 0);
    curCode = prevCustom.subscriptionCurrency || prevCustom.currency || regionItem.currency;
    curSymbol = core?.CURRENCY_SYMBOLS?.[curCode] || '$';
    paid = isZero ? 0 : (prevCustom.actualPricePaid !== null && prevCustom.actualPricePaid !== undefined ? prevCustom.actualPricePaid : null);
    priceSource = 'custom';
    cycle = isZero ? '免费/赠送' : (prevCustom.billingCycle || '月付');
  } else {
    const refLookup = typeof core?.getRegionPlanReferencePrice === 'function'
      ? core.getRegionPlanReferencePrice(regionItem, activeSpecKey)
      : null;
    curCode = refLookup?.currency || regionItem.currency;
    curSymbol = refLookup?.symbol || core?.CURRENCY_SYMBOLS?.[curCode] || regionItem.symbol || '$';
    paid = (refLookup && refLookup.available && refLookup.monthlyPrice !== null && refLookup.monthlyPrice !== undefined)
      ? refLookup.monthlyPrice
      : (activeSpecKey === 'pro' ? regionItem.monthlyPrice : null);
    priceSource = paid !== null ? (refLookup?.source || 'preset_region') : 'unknown';
    isZero = activeSpecKey === 'free';
    cycle = activeSpecKey === 'free' ? '免费/赠送' : '月付';
  }

  const customObj = {
    ...prevCustom,
    accountRegion: prevCustom.accountRegion || prevCustom.country || undefined,
    country: prevCustom.country || prevCustom.accountRegion || undefined,
    subscriptionCountry: regionName,
    subscriptionRegion: regionName,
    region: regionName,
    acquisitionSource: prevCustom.acquisitionSource || ps.acquisitionSource || 'normal_paid',
    acquisitionSourceName: prevCustom.acquisitionSourceName || ps.acquisitionSourceName || undefined,
    isZeroExtraCost: isZero,
    actualPricePaid: paid,
    customActualPrice: currentPriceMode === 'custom' ? paid : null,
    ...(currentPriceMode === 'preset' ? { resetCustomPaid: true } : {}),
    priceMode: currentPriceMode,
    subscriptionCurrency: curCode,
    currency: curCode,
    currencySource: currentPriceMode === 'custom' ? 'custom' : 'preset_region',
    currencySymbol: curSymbol,
    billingCycle: isZero ? '免费/赠送' : cycle,
    priceSource,
    updatedAt: new Date().toISOString()
  };

  refreshDirectRegionDisplay(regionName);
  refreshDirectCurrencyDisplay(curCode);
  applyCustomPlanObjectLocally(customObj, email);

  runWithUiHydration(() => {
    const directCurSel = el('direct-currency-select');
    if (directCurSel) directCurSel.value = curCode === 'TWD' ? 'TWD' : curCode;
    const form = el('plan-custom-form');
    if (form) {
      const regInput = el('input-custom-region');
      const curSelect = el('select-custom-currency');
      const paidInput = el('input-custom-paid');
      const zeroCheck = el('check-zero-extra');
      if (regInput) regInput.value = localizeRegionDisplayValue(regionName) || regionName;
      if (curSelect) {
        curSelect.value = curCode;
        enhancedDropdowns.get('select-custom-currency')?.refresh?.();
      }
      if (paidInput && !zeroCheck?.checked) {
        paidInput.value = (paid !== null && paid !== undefined) ? paid : '';
      }
      const prevEl = el('region-cny-preview');
      if (prevEl) {
        if (paid !== null && paid !== undefined && Number(paid) > 0) {
          prevEl.textContent = formatSubscriptionSecondaryConversion(paid, curCode, regionItem.name, { perMonth: true, detail: true }) || '';
        } else {
          prevEl.textContent = '';
        }
      }
    }
  });

  void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
}

function clearDirectRegionSelection() {
  try { if (typeof planPageRedesignCtrl !== 'undefined') planPageRedesignCtrl?.cancelInlinePriceEdit?.(); } catch { }
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  const activeSpecKey = getActivePlanSpecKeyForDropdown();
  const hasExplicitCustomPaid = Boolean(prevCustom.isZeroExtraCost || (prevCustom.actualPricePaid !== null && prevCustom.actualPricePaid !== undefined && prevCustom.actualPricePaid !== ''));
  const currentPriceMode = (prevCustom.priceMode === 'custom' || prevCustom.priceMode === 'preset')
    ? prevCustom.priceMode
    : (prevCustom.priceSource === 'custom' && hasExplicitCustomPaid ? 'custom' : 'preset');

  const cleanObj = {
    ...prevCustom,
    priceMode: currentPriceMode,
    updatedAt: new Date().toISOString()
  };
  cleanObj.subscriptionCountry = '';
  cleanObj.subscriptionRegion = '';
  cleanObj.region = '';

  if (currentPriceMode !== 'custom') {
    cleanObj.priceSource = activeSpecKey === 'free' ? 'free' : 'unknown';
    cleanObj.resetCustomPaid = true;
    cleanObj.isZeroExtraCost = activeSpecKey === 'free';
    cleanObj.billingCycle = activeSpecKey === 'free' ? '免费/赠送' : '月付';
    delete cleanObj.actualPricePaid;
    delete cleanObj.customActualPrice;
    if (!cleanObj.currencySource || cleanObj.currencySource === 'preset_region') {
      cleanObj.subscriptionCurrency = 'USD';
      cleanObj.currency = 'USD';
      cleanObj.currencySymbol = '$';
      cleanObj.currencySource = 'default';
    }
  }

  refreshDirectRegionDisplay('未知');
  refreshDirectCurrencyDisplay(cleanObj.currency || ps.currency || 'USD');
  applyCustomPlanObjectLocally(cleanObj, email);
  runWithUiHydration(() => {
    const form = el('plan-custom-form');
    if (form) {
      const regInput = el('input-custom-region');
      const paidInput = el('input-custom-paid');
      if (regInput) regInput.value = '';
      if (paidInput && currentPriceMode !== 'custom') paidInput.value = '';
      const prevEl = el('region-cny-preview');
      if (prevEl && currentPriceMode !== 'custom') prevEl.textContent = '';
    }
  });
  void persistPlanAsyncWithRollback({ email, customPlan: cleanObj }, rollbackSnap);
}

function applyDirectCountrySelection(newCountryVal) {
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  const cleanCountry = (newCountryVal && newCountryVal !== '未知' && newCountryVal !== 'Unknown') ? String(newCountryVal).trim() : '';

  const customObj = {
    ...prevCustom,
    accountRegion: cleanCountry || undefined,
    country: cleanCountry || undefined,
    updatedAt: new Date().toISOString()
  };
  if (!cleanCountry) {
    delete customObj.accountRegion;
    delete customObj.country;
  }

  refreshDirectCountryDisplay(cleanCountry || '未知');

  runWithUiHydration(() => {
    const countryInput = el('input-custom-country');
    if (countryInput) countryInput.value = cleanCountry ? (localizeRegionDisplayValue(cleanCountry) || cleanCountry) : '';
    const directCountrySel = el('direct-country-select');
    if (directCountrySel) directCountrySel.value = cleanCountry || '未知';
  });

  applyCustomPlanObjectLocally(customObj, email, { skipPriceAnimation: true });
  void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
}

function applyDirectCurrencySelection(newCurrencyVal) {
  if (!newCurrencyVal) return;
  try { if (typeof planPageRedesignCtrl !== 'undefined') planPageRedesignCtrl?.cancelInlinePriceEdit?.(); } catch { }
  ++userActionSeq;
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  let curCode = String(newCurrencyVal).trim().toUpperCase();
  if (curCode === 'NTD') curCode = 'TWD';
  const curSymbol = core?.CURRENCY_SYMBOLS?.[curCode] || '$';

  refreshDirectCurrencyDisplay(curCode);

  const hasExplicitCustomPaid = Boolean(prevCustom.isZeroExtraCost || (prevCustom.actualPricePaid !== null && prevCustom.actualPricePaid !== undefined && prevCustom.actualPricePaid !== ''));
  const currentPriceMode = (prevCustom.priceMode === 'custom' || prevCustom.priceMode === 'preset')
    ? prevCustom.priceMode
    : (prevCustom.priceSource === 'custom' && hasExplicitCustomPaid ? 'custom' : 'preset');
  let paid = prevCustom.actualPricePaid;
  let priceSource = currentPriceMode === 'custom' ? 'custom' : 'preset_region';
  const isZero = Boolean(prevCustom.isZeroExtraCost || prevCustom.actualPricePaid === 0);

  if (isZero) {
    paid = 0;
    priceSource = 'custom';
  } else if (currentPriceMode === 'preset') {
    const activeSpecKey = getActivePlanSpecKeyForDropdown();
    const curSubCountry = prevCustom.subscriptionCountry || prevCustom.subscriptionRegion || prevCustom.region || ps.region || '';
    const matchedSubPreset = (curSubCountry && curSubCountry !== '未知' && curSubCountry !== 'Unknown' && core?.findRegionPreset)
      ? core.findRegionPreset(curSubCountry)
      : null;
    const redesignApi = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    if (matchedSubPreset && redesignApi && typeof redesignApi.calcPlanPriceForCountryAndCurrency === 'function') {
      const conv = redesignApi.calcPlanPriceForCountryAndCurrency(core, matchedSubPreset.id, curCode, activeSpecKey);
      paid = conv.available ? conv.amount : null;
      priceSource = paid !== null ? (conv.source || 'preset_converted') : 'unknown';
    } else {
      const matchedNewPreset = core?.SUBSCRIPTION_REGIONS_PRESET?.find(p => p.currency === curCode);
      if (matchedNewPreset) {
        const refLookup = typeof core?.getRegionPlanReferencePrice === 'function'
          ? core.getRegionPlanReferencePrice(matchedNewPreset, activeSpecKey)
          : null;
        paid = (refLookup && refLookup.available && refLookup.monthlyPrice !== null && refLookup.monthlyPrice !== undefined)
          ? refLookup.monthlyPrice
          : (activeSpecKey === 'pro' ? matchedNewPreset.monthlyPrice : null);
        priceSource = paid !== null ? (refLookup?.source || 'preset_region') : 'unknown';
      } else {
        paid = prevCustom.actualPricePaid;
      }
    }
  } else {
    paid = prevCustom.actualPricePaid;
    priceSource = 'custom';
  }

  const customObj = {
    ...prevCustom,
    accountRegion: prevCustom.accountRegion || prevCustom.country || undefined,
    country: prevCustom.country || prevCustom.accountRegion || undefined,
    subscriptionCountry: prevCustom.subscriptionCountry || prevCustom.subscriptionRegion || prevCustom.region || undefined,
    subscriptionRegion: prevCustom.subscriptionRegion || prevCustom.region || undefined,
    region: prevCustom.subscriptionRegion || prevCustom.region || undefined,
    subscriptionCurrency: curCode,
    currency: curCode,
    currencySource: 'custom',
    currencySymbol: curSymbol,
    actualPricePaid: paid,
    customActualPrice: currentPriceMode === 'custom' ? paid : (prevCustom.customActualPrice ?? null),
    priceMode: currentPriceMode,
    priceSource,
    updatedAt: new Date().toISOString()
  };

  runWithUiHydration(() => {
    const formCurSel = el('select-custom-currency');
    if (formCurSel) {
      formCurSel.value = curCode;
      enhancedDropdowns.get('select-custom-currency')?.refresh?.();
    }
    const directCurSel = el('direct-currency-select');
    if (directCurSel) directCurSel.value = curCode;
    const paidInput = el('input-custom-paid');
    if (paidInput && !isZero) {
      paidInput.value = (paid !== null && paid !== undefined) ? paid : '';
    }
    const prevEl = el('region-cny-preview');
    if (prevEl) {
      if (!isZero && paid !== null && paid !== undefined && Number(paid) > 0) {
        prevEl.textContent = formatSubscriptionSecondaryConversion(paid, curCode, customObj.region, { perMonth: true, detail: true }) || '';
      } else {
        prevEl.textContent = '';
      }
    }
  });

  applyCustomPlanObjectLocally(customObj, email);
  void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
}

function applyDirectPlanTierSelection(tierVal) {
  try { if (typeof planPageRedesignCtrl !== 'undefined') planPageRedesignCtrl?.cancelInlinePriceEdit?.(); } catch { }
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = (typeof getStoredCustomPlanSnapshot === 'function') ? getStoredCustomPlanSnapshot(email) : null;
  const customObj = {
    ...(prevCustom || {})
  };
  if (tierVal && tierVal !== 'auto') {
    customObj.planTierOverride = tierVal;
  } else {
    customObj.planTierOverride = null;
  }
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const rawLiveTier = ANTIGRAVITY_TOKEN_DATA.rawPlanStatus?.tierKey || ps.tierKey || 'pro';
  const targetSpecKey = (core && typeof core.resolvePlanSpecKey === 'function')
    ? core.resolvePlanSpecKey(tierVal && tierVal !== 'auto' ? tierVal : rawLiveTier)
    : (tierVal && tierVal !== 'auto' ? tierVal : rawLiveTier);

  customObj.priceMode = 'preset';
  customObj.priceSource = targetSpecKey === 'ultra' ? 'unknown' : 'preset_region';
  customObj.resetCustomPaid = true;
  customObj.isZeroExtraCost = targetSpecKey === 'free';
  customObj.billingCycle = targetSpecKey === 'free' ? '免费/赠送' : '月付';
  delete customObj.actualPricePaid;
  delete customObj.customActualPrice;
  customObj.updatedAt = new Date().toISOString();

  refreshDirectPlanTierDisplay(tierVal);
  applyCustomPlanObjectLocally(customObj, email, { triggerGlint: true });
  void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
  const updatedPs = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  refreshDirectRegionDisplay(updatedPs.region);
  refreshDirectCurrencyDisplay(updatedPs.currency);
  el('direct-region-wrap')?._controller?.refresh?.();
  el('direct-currency-wrap')?._controller?.refresh?.();
  if (typeof refreshRegionPresetSelectOptions === 'function') refreshRegionPresetSelectOptions();

  runWithUiHydration(() => {
    const form = el('plan-custom-form');
    if (form) {
      const paidInput = el('input-custom-paid');
      const zeroCheck = el('check-zero-extra');
      const curSel = el('select-custom-currency');
      if (zeroCheck) zeroCheck.checked = Boolean(updatedPs.isZeroExtraCost);
      if (paidInput) {
        paidInput.disabled = Boolean(updatedPs.isZeroExtraCost);
        paidInput.value = (updatedPs.actualPricePaid !== null && updatedPs.actualPricePaid !== undefined)
          ? String(updatedPs.actualPricePaid)
          : '';
      }
      if (curSel && updatedPs.currency) {
        curSel.value = updatedPs.currency === 'NTD' ? 'TWD' : updatedPs.currency;
        enhancedDropdowns.get('select-custom-currency')?.refresh?.();
      }
      if (typeof updateRegionCnyPreviewFromForm === 'function') updateRegionCnyPreviewFromForm();
    }
  });
}

el('direct-tier-select')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  applyDirectPlanTierSelection(e.target?.value || 'auto');
});

function initDirectPlanTierDropdown() {
  return initDropdownController({
    wrapId: 'direct-tier-wrap',
    triggerId: 'direct-tier-trigger',
    labelId: 'direct-tier-label',
    menuId: 'direct-tier-menu',
    selectId: 'direct-tier-select',
    getAriaLabel: () => t('plan.tier.aria'),
    searchPlaceholder: () => t('dropdown.tierSearch'),
    getOptions: () => {
      const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
      const ps = ANTIGRAVITY_TOKEN_DATA?.planStatus || {};
      const redesignApi = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
      return PLAN_TIER_OPTIONS.map(o => {
        const lbl = formatOptionLabelByLang(o);
        const meta = redesignApi?.buildTierOptionDisplayMeta
          ? redesignApi.buildTierOptionDisplayMeta(o.value, ps, core, currentPanelLanguage)
          : null;
        return {
          ...o,
          label: lbl,
          displayLeft: lbl,
          badgeText: meta?.badgeText || '',
          displayRight: meta?.priceText || ''
        };
      });
    },
    getSelectedValue: () => {
      const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
      const email = ps.email || 'default';
      const effectiveCustom = (typeof getStoredCustomPlanSnapshot === 'function') ? getStoredCustomPlanSnapshot(email) : null;
      return ps.planTierOverride || effectiveCustom?.planTierOverride || 'auto';
    },
    getLabelText: (opt) => formatOptionLabelByLang(opt),
    onSelect: (opt) => {
      applyDirectPlanTierSelection(opt.value);
    },
    emptyText: () => t('dropdown.tierEmpty')
  });
}

el('direct-country-select')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  applyDirectCountrySelection(e.target?.value || '');
});

el('direct-currency-select')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  applyDirectCurrencySelection(e.target?.value || 'USD');
});

function initDirectCountryDropdown() {
  return initDropdownController({
    wrapId: 'direct-country-wrap',
    triggerId: 'direct-country-trigger',
    labelId: 'direct-country-label',
    menuId: 'direct-country-menu',
    selectId: 'direct-country-select',
    getAriaLabel: () => t('plan.form.countryLabel'),
    searchPlaceholder: () => t('dropdown.countrySearch'),
    getOptions: () => COUNTRY_OPTIONS.map(o => ({ ...o, label: formatOptionLabelByLang(o) })),
    getSelectedValue: () => {
      const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
      return (ps.country && !String(ps.country).includes('未知')) ? String(ps.country).trim() : '未知';
    },
    getLabelText: (opt) => formatOptionLabelByLang(opt),
    onSelect: (opt) => {
      applyDirectCountrySelection(opt.value);
    },
    emptyText: () => t('dropdown.countryEmpty')
  });
}

function initDirectRegionDropdown() {
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const presets = core?.SUBSCRIPTION_REGIONS_PRESET || [];
  return initDropdownController({
    wrapId: 'direct-region-wrap',
    triggerId: 'direct-region-trigger',
    labelId: 'direct-region-label',
    menuId: 'direct-region-menu',
    getAriaLabel: () => t('plan.form.regionLabel'),
    searchPlaceholder: () => t('dropdown.regionSearch'),
    getOptions: () => {
      const activeSpecKey = getActivePlanSpecKeyForDropdown();
      const autoLabel = t('plan.region.autoReset');
      const autoOpt = {
        value: '__auto__',
        isAutoReset: true,
        rawItem: null,
        label: autoLabel,
        displayLeft: autoLabel,
        displayRight: '',
        code: 'AUTO',
        currency: '',
        aliases: ['auto', 'unknown', '自动检测', '未知', '自动', '自動偵測']
      };
      return [
        autoOpt,
        ...presets.map(p => {
          const curCode = p.currency === 'TWD' ? 'NTD' : p.currency;
          const parts = formatPresetRegionLineParts(p, currentPanelLanguage, activeSpecKey);
          return {
            value: p.id,
            rawItem: p,
            label: parts.left,
            displayLeft: parts.left,
            displayRight: parts.right,
            code: p.id,
            currency: curCode,
            aliases: [p.name, p.nameTw, p.nameEn, ...(p.aliases || [])].filter(Boolean)
          };
        })
      ];
    },
    getSelectedValue: () => {
      const currentReg = ANTIGRAVITY_TOKEN_DATA.planStatus?.region || '';
      const matched = core?.findRegionPreset ? core.findRegionPreset(currentReg) : presets.find(p => p.id === currentReg || p.name === currentReg);
      return matched ? matched.id : '__auto__';
    },
    filterItem: (it, kw) => {
      const curCode = String(it.currency || '').toLowerCase();
      const name = String(it.label || '').toLowerCase();
      const id = String(it.code || '').toLowerCase();
      const aliases = (it.aliases || []).map(a => String(a).toLowerCase());
      return name.includes(kw) || id.includes(kw) || curCode.includes(kw) || aliases.some(a => a.includes(kw));
    },
    getLabelText: (opt) => {
      if (opt.isAutoReset) return t('dropdown.regionUnknownShort');
      const p = opt.rawItem;
      if (!p) return opt.label;
      const activeSpecKey = getActivePlanSpecKeyForDropdown();
      return formatPresetRegionLineParts(p, currentPanelLanguage, activeSpecKey).full;
    },
    onSelect: (opt) => {
      if (opt.isAutoReset) {
        clearDirectRegionSelection();
        return;
      }
      if (opt.rawItem) applyDirectRegionSelection(opt.rawItem);
    },
    emptyText: () => t('dropdown.regionEmpty')
  });
}

function initDirectCurrencyDropdown() {
  return initDropdownController({
    wrapId: 'direct-currency-wrap',
    triggerId: 'direct-currency-trigger',
    labelId: 'direct-currency-label',
    menuId: 'direct-currency-menu',
    selectId: 'direct-currency-select',
    getAriaLabel: () => String(t('plan.dt.currency') || 'Currency').replace(/[：:]\s*$/, ''),
    searchPlaceholder: () => t('dropdown.currencySearch'),
    getOptions: () => CURRENCY_OPTIONS.map(o => ({ ...o, label: formatOptionLabelByLang(o) })),
    getSelectedValue: () => {
      const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
      let cur = ps.currency || 'USD';
      if (cur === 'NTD') cur = 'TWD';
      return cur;
    },
    filterItem: (it, kw) => {
      const name = String(it.name || '').toLowerCase();
      const code = String(it.code || '').toLowerCase();
      const sym = String(it.symbol || '').toLowerCase();
      const label = String(it.label || '').toLowerCase();
      const aliases = (it.aliases || []).map(a => String(a).toLowerCase());
      return name.includes(kw) || code.includes(kw) || sym.includes(kw) || label.includes(kw) || aliases.some(a => a.includes(kw));
    },
    getLabelText: (opt) => formatOptionLabelByLang(opt),
    onSelect: (opt) => {
      applyDirectCurrencySelection(opt.value);
    },
    emptyText: () => t('dropdown.currencyEmpty')
  });
}

initDirectPlanTierDropdown();
initDirectCountryDropdown();
initDirectRegionDropdown();
initDirectCurrencyDropdown();

let dropdownOutsideClickBound = false;
let dropdownOutsideClickHandler = null;
let dropdownOutsideShadowTarget = null;
let dropdownOutsideDocumentTarget = null;

function handleDropdownOutsideClick(e) {
  try {
    if (!isEventInsidePlanWheelOrDropdown(e)) {
      closeAllDropdowns();
    }
  } catch { }
}

function disposeDropdownOutsideClickListeners() {
  if (dropdownOutsideShadowTarget && dropdownOutsideClickHandler) {
    try {
      dropdownOutsideShadowTarget.removeEventListener?.('click', dropdownOutsideClickHandler);
    } catch { }
  }
  if (dropdownOutsideDocumentTarget && dropdownOutsideClickHandler) {
    try {
      dropdownOutsideDocumentTarget.removeEventListener?.('click', dropdownOutsideClickHandler);
    } catch { }
  }
  dropdownOutsideShadowTarget = null;
  dropdownOutsideDocumentTarget = null;
  dropdownOutsideClickHandler = null;
  dropdownOutsideClickBound = false;
}

function bindDropdownOutsideClickListeners() {
  if (dropdownOutsideClickBound) return disposeDropdownOutsideClickListeners;
  dropdownOutsideClickBound = true;
  dropdownOutsideClickHandler = handleDropdownOutsideClick;
  const docRef = typeof document !== 'undefined' ? document : null;
  if (typeof shadow !== 'undefined' && shadow && shadow !== docRef && typeof shadow.addEventListener === 'function') {
    shadow.addEventListener('click', dropdownOutsideClickHandler);
    dropdownOutsideShadowTarget = shadow;
  }
  if (docRef && typeof docRef.addEventListener === 'function') {
    docRef.addEventListener('click', dropdownOutsideClickHandler);
    dropdownOutsideDocumentTarget = docRef;
  }
  if (typeof activeDisposers !== 'undefined' && activeDisposers && typeof activeDisposers.add === 'function') {
    activeDisposers.add(disposeDropdownOutsideClickListeners);
  }
  return disposeDropdownOutsideClickListeners;
}

bindDropdownOutsideClickListeners();

el('btn-plan-detail-toggle')?.addEventListener('click', (ev) => {
  ev?.stopPropagation?.();
  const card = el('plan-detail-card');
  const currentlyHidden = !card || card.style.display === 'none' || !card.style.display;
  setPlanDetailExpanded(currentlyHidden);
});
el('btn-plan-detail-collapse')?.addEventListener('click', (ev) => {
  ev?.stopPropagation?.();
  setPlanDetailExpanded(false);
});

const enhancedDropdowns = new Map();
const NATIVE_DROPDOWN_SPECS = [
  { selectId: 'token-account-select', wrapId: 'token-account-dropdown-wrap', triggerId: 'token-account-dropdown-trigger', labelId: 'token-account-dropdown-label', menuId: 'token-account-dropdown-menu', compact: true },
  { selectId: 'select-custom-acq', wrapId: 'select-custom-acq-dropdown-wrap', triggerId: 'select-custom-acq-dropdown-trigger', labelId: 'select-custom-acq-dropdown-label', menuId: 'select-custom-acq-dropdown-menu', compact: true },
  { selectId: 'select-custom-region-preset', wrapId: 'select-custom-region-preset-dropdown-wrap', triggerId: 'select-custom-region-preset-dropdown-trigger', labelId: 'select-custom-region-preset-dropdown-label', menuId: 'select-custom-region-preset-dropdown-menu', compact: true, searchable: true },
  { selectId: 'select-custom-currency', wrapId: 'select-custom-currency-dropdown-wrap', triggerId: 'select-custom-currency-dropdown-trigger', labelId: 'select-custom-currency-dropdown-label', menuId: 'select-custom-currency-dropdown-menu', compact: true, searchable: true, minMenuWidth: 130 },
  { selectId: 'select-custom-cycle', wrapId: 'select-custom-cycle-dropdown-wrap', triggerId: 'select-custom-cycle-dropdown-trigger', labelId: 'select-custom-cycle-dropdown-label', menuId: 'select-custom-cycle-dropdown-menu', compact: true },
  { selectId: 'sel-auto-switch-target', wrapId: 'sel-auto-switch-target-dropdown-wrap', triggerId: 'sel-auto-switch-target-dropdown-trigger', labelId: 'sel-auto-switch-target-dropdown-label', menuId: 'sel-auto-switch-target-dropdown-menu', compact: true },
  { selectId: 'sel-auto-switch-mode', wrapId: 'sel-auto-switch-mode-dropdown-wrap', triggerId: 'sel-auto-switch-mode-dropdown-trigger', labelId: 'sel-auto-switch-mode-dropdown-label', menuId: 'sel-auto-switch-mode-dropdown-menu', compact: true }
];

function initNativeSelectDropdown(selectId, opts = {}) {
  const sel = el(selectId);
  if (!sel) return null;
  if (enhancedDropdowns.has(selectId)) {
    const existing = enhancedDropdowns.get(selectId);
    existing?.refresh?.();
    return existing;
  }

  if (sel.style) sel.style.display = 'none';
  sel.setAttribute?.('aria-hidden', 'true');
  sel.setAttribute?.('tabindex', '-1');

  const preset = NATIVE_DROPDOWN_SPECS.find(s => s.selectId === selectId) || {};
  const wrapId = opts.wrapId || preset.wrapId || `${selectId}-dropdown-wrap`;
  const triggerId = opts.triggerId || preset.triggerId || `${selectId}-dropdown-trigger`;
  const labelId = opts.labelId || preset.labelId || `${selectId}-dropdown-label`;
  const menuId = opts.menuId || preset.menuId || `${selectId}-dropdown-menu`;

  let wrap = el(wrapId);
  if (!wrap && sel.parentNode && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    wrap = document.createElement('div');
    wrap.id = wrapId;
    wrap.className = `ag-dropdown-wrapper${opts.compact !== false && preset.compact !== false ? ' ag-dropdown-compact' : ''}`;
    wrap.setAttribute?.('data-target-select', selectId);

    const trigger = document.createElement('div');
    trigger.id = triggerId;
    trigger.className = 'ag-dropdown-trigger';
    trigger.setAttribute?.('tabindex', '0');

    const label = document.createElement('span');
    label.id = labelId;
    label.className = 'ag-dropdown-label';

    const arrow = document.createElement('div');
    arrow.className = 'ag-dropdown-arrow';
    arrow.innerHTML = '<svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l4 4 4-4"/></svg>';

    trigger.appendChild?.(label);
    trigger.appendChild?.(arrow);
    wrap.appendChild?.(trigger);

    const menu = document.createElement('div');
    menu.id = menuId;
    menu.className = 'ag-dropdown-menu';
    wrap.appendChild?.(menu);

    sel.parentNode.insertBefore?.(wrap, sel.nextSibling);
  }

  if (!wrap || !el(triggerId) || !el(labelId) || !el(menuId)) {
    return null;
  }

  wrap.setAttribute?.('data-target-select', selectId);
  const controller = initDropdownController({
    wrapId,
    triggerId,
    labelId,
    menuId,
    selectId,
    searchable: opts.searchable ?? preset.searchable,
    minMenuWidth: opts.minMenuWidth ?? preset.minMenuWidth,
    ariaLabel: sel.getAttribute?.('aria-label') || opts.ariaLabel || '',
    getAriaLabel: () => sel.getAttribute?.('aria-label') || opts.ariaLabel || '',
    emptyLabel: () => (sel.selectedOptions?.[0]?.textContent || sel.options?.[0]?.textContent || ''),
    getSelectedValue: () => sel.value || '',
    getOptions: () => {
      const items = [];
      const pushOption = (o) => {
        if (!o || o.hidden || o.disabled) return;
        const rawText = String(o.textContent || o.text || o.value || '').trim();
        const dotIdx = rawText.indexOf(' · ');
        items.push({
          value: o.value,
          label: rawText,
          displayLeft: dotIdx > 0 ? rawText.slice(0, dotIdx) : rawText,
          displayRight: dotIdx > 0 ? rawText.slice(dotIdx + 3) : '',
          tooltip: rawText
        });
      };
      const directChildren = Array.from(sel.children || []);
      if (directChildren.length > 0) {
        for (const child of directChildren) {
          const tag = String(child?.tagName || '').toUpperCase();
          if (tag === 'OPTGROUP') {
            const grpOpts = Array.from(child.children || []).filter(o => o && !o.hidden && !o.disabled);
            if (grpOpts.length > 0) {
              const grpLabel = String(child.getAttribute?.('label') || child.label || '').trim();
              if (grpLabel) items.push({ isGroupHeader: true, label: grpLabel });
              for (const o of grpOpts) pushOption(o);
            }
          } else if (tag === 'OPTION') {
            pushOption(child);
          }
        }
      }
      if (items.length === 0) {
        for (const o of Array.from(sel.options || [])) {
          pushOption(o);
        }
      }
      return items;
    },
    onSelect: (opt) => {
      const legacyOpt = sel.querySelector?.('option[value=""][disabled]');
      const hadVisibleLegacy = Boolean(legacyOpt && !legacyOpt.hidden);
      if (legacyOpt && opt.value) legacyOpt.hidden = true;
      const prevVal = sel.value;
      sel.value = opt.value;
      if (prevVal !== opt.value || hadVisibleLegacy) {
        if (typeof Event !== 'undefined') sel.dispatchEvent?.(new Event('change', { bubbles: true }));
        else sel.dispatchEvent?.({ type: 'change', target: sel });
      }
    }
  });

  if (controller) {
    if (!sel._dropdownSyncBound) {
      sel._dropdownSyncBound = true;
      sel.addEventListener?.('change', () => controller.refresh());
    }
    controller.refresh();
    enhancedDropdowns.set(selectId, controller);
  }
  return controller;
}

function enhanceCustomSelect(selectId) {
  return initNativeSelectDropdown(selectId);
}

function syncAllNativeSelectDropdowns() {
  for (const spec of NATIVE_DROPDOWN_SPECS) {
    const ctrl = enhancedDropdowns.get(spec.selectId) || initNativeSelectDropdown(spec.selectId, spec);
    ctrl?.refresh?.();
  }
  for (const wrapId of ['direct-country-wrap', 'direct-region-wrap', 'direct-currency-wrap', 'direct-tier-wrap']) {
    el(wrapId)?._controller?.refresh?.();
  }
}

syncAllNativeSelectDropdowns();

function updateRegionCnyPreviewFromForm() {
  const prevEl = el('region-cny-preview');
  if (!prevEl) return;
  const isZero = Boolean(el('check-zero-extra')?.checked);
  const rawPaidVal = el('input-custom-paid')?.value;
  const rawPaid = (rawPaidVal !== undefined && rawPaidVal !== null) ? String(rawPaidVal).trim() : '';
  const paid = isZero ? 0 : (rawPaid !== '' && !Number.isNaN(Number(rawPaid)) ? Number(rawPaid) : null);
  const cur = el('select-custom-currency')?.value || 'USD';
  const regVal = el('input-custom-region')?.value;
  const reg = (regVal !== undefined && regVal !== null) ? String(regVal).trim() : '';
  if (isZero || paid === null || paid <= 0) {
    prevEl.textContent = '';
    return;
  }
  prevEl.textContent = formatSubscriptionSecondaryConversion(paid, cur, reg, { perMonth: true, detail: true }) || '';
}

function normalizeBillingCycleValue(rawCycle) {
  if (!rawCycle) return '';
  const cleaned = String(rawCycle).replace(/[（(].*[）)]/g, '').trim();
  if (!cleaned || cleaned === '未知' || cleaned === 'Unknown') return '';
  if (cleaned === '月付' || cleaned === '月繳' || cleaned === 'Monthly' || cleaned === 'monthly') return '月付';
  if (cleaned === '年付' || cleaned === '年繳' || cleaned === 'Yearly' || cleaned === 'yearly') return '年付';
  if (cleaned === '免费/赠送' || cleaned === '免費/贈送' || cleaned === 'Free / Promo' || cleaned === '随套餐赠送/免费') return '免费/赠送';
  if (cleaned === '随套餐包含' || cleaned === '隨方案包含' || cleaned === 'Included in bundle') return '随套餐包含';
  if (cleaned === '其他周期' || cleaned === '其他週期' || cleaned === 'Other cycle') return '其他周期';
  return cleaned;
}

const DP_EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let validEndDpState = null;

function formatLocalYmdDate(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function closeValidEndDatePicker() {
  if (!validEndDpState) return;
  validEndDpState.isOpen = false;
  removeClass(validEndDpState.wrap, 'is-open');
  removeClass(validEndDpState.wrap, 'open-up');
  if (validEndDpState.popover) validEndDpState.popover.style.display = 'none';
  validEndDpState.trigger?.setAttribute?.('aria-expanded', 'false');
}

function syncValidEndDatePickerLabel() {
  const labelEl = el('valid-end-label');
  const hiddenEl = el('input-valid-end');
  const triggerEl = el('valid-end-trigger');
  if (triggerEl) triggerEl.setAttribute?.('aria-label', t('datePicker.ariaLabel'));
  if (!labelEl) return;
  const raw = String(hiddenEl?.value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    labelEl.textContent = raw;
    removeClass(labelEl, 'is-placeholder');
  } else {
    labelEl.textContent = t('datePicker.placeholder');
    addClass(labelEl, 'is-placeholder');
  }
}

function refreshValidEndDatePicker() {
  syncValidEndDatePickerLabel();
  if (validEndDpState?.isOpen) {
    validEndDpState.renderCalendar();
  }
}

function initValidEndDatePicker() {
  const wrap = el('valid-end-picker-wrap');
  const trigger = el('valid-end-trigger');
  const popover = el('valid-end-popover');
  const hiddenInput = el('input-valid-end');
  if (!wrap || !trigger || !popover || !hiddenInput) return null;
  if (trigger._dpBound) {
    refreshValidEndDatePicker();
    return validEndDpState;
  }
  trigger._dpBound = true;

  const now = new Date();
  validEndDpState = {
    wrap,
    trigger,
    popover,
    hiddenInput,
    isOpen: false,
    viewYear: now.getFullYear(),
    viewMonth: now.getMonth(),
    renderCalendar: () => { }
  };

  const dispatchHiddenChange = () => {
    if (typeof Event !== 'undefined') hiddenInput.dispatchEvent?.(new Event('change', { bubbles: true }));
    else hiddenInput.dispatchEvent?.({ type: 'change', target: hiddenInput });
  };

  const commitDateValue = (ymd) => {
    hiddenInput.value = ymd || '';
    syncValidEndDatePickerLabel();
    dispatchHiddenChange();
    closeValidEndDatePicker();
  };

  const renderCalendar = () => {
    const y = validEndDpState.viewYear;
    const m = validEndDpState.viewMonth;
    const todayYmd = formatLocalYmdDate(new Date());
    const selRaw = String(hiddenInput.value || '').trim();
    const selectedYmd = /^\d{4}-\d{2}-\d{2}$/.test(selRaw) ? selRaw : '';

    if (typeof popover.replaceChildren === 'function') popover.replaceChildren();
    else popover.innerHTML = '';

    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;

    const header = document.createElement('div');
    header.className = 'ag-dp-header';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'ag-dp-nav-btn';
    prevBtn.textContent = '‹';
    prevBtn.setAttribute('aria-label', t('datePicker.prevMonth'));
    prevBtn.title = t('datePicker.prevMonth');
    prevBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      if (validEndDpState.viewMonth === 0) {
        validEndDpState.viewMonth = 11;
        validEndDpState.viewYear -= 1;
      } else {
        validEndDpState.viewMonth -= 1;
      }
      renderCalendar();
    });

    const titleSpan = document.createElement('span');
    titleSpan.className = 'ag-dp-month-title';
    let localizedMonth = DP_EN_MONTHS[m];
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function' && typeof getPanelDateLocale === 'function') {
        const loc = getPanelDateLocale();
        if (loc && !/^en\b/i.test(loc)) {
          localizedMonth = new Intl.DateTimeFormat(loc, { month: 'long' }).format(new Date(y, m, 1));
        }
      }
    } catch { }
    titleSpan.textContent = t('datePicker.monthTitle', { y, m: m + 1, monthEn: localizedMonth });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ag-dp-nav-btn';
    nextBtn.textContent = '›';
    nextBtn.setAttribute('aria-label', t('datePicker.nextMonth'));
    nextBtn.title = t('datePicker.nextMonth');
    nextBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      if (validEndDpState.viewMonth === 11) {
        validEndDpState.viewMonth = 0;
        validEndDpState.viewYear += 1;
      } else {
        validEndDpState.viewMonth += 1;
      }
      renderCalendar();
    });

    header.appendChild(prevBtn);
    header.appendChild(titleSpan);
    header.appendChild(nextBtn);
    popover.appendChild(header);

    const weekdaysRow = document.createElement('div');
    weekdaysRow.className = 'ag-dp-weekdays';
    const wkLabels = String(t('datePicker.weekdays')).split(',');
    for (const wk of wkLabels) {
      const wCell = document.createElement('div');
      wCell.className = 'ag-dp-weekday';
      wCell.textContent = wk;
      weekdaysRow.appendChild(wCell);
    }
    popover.appendChild(weekdaysRow);

    const grid = document.createElement('div');
    grid.className = 'ag-dp-grid';
    const firstDow = new Date(y, m, 1).getDay();
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(y, m, 1 - firstDow + i);
      const ymd = formatLocalYmdDate(cellDate);
      const inCurMonth = cellDate.getMonth() === m && cellDate.getFullYear() === y;
      const btn = document.createElement('button');
      btn.type = 'button';
      let cls = 'ag-dp-day';
      if (!inCurMonth) cls += ' is-outside';
      if (ymd === todayYmd) cls += ' is-today';
      if (ymd === selectedYmd) cls += ' is-selected';
      btn.className = cls;
      btn.setAttribute('data-date', ymd);
      btn.setAttribute('aria-label', ymd);
      btn.textContent = String(cellDate.getDate());
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        commitDateValue(ymd);
      });
      grid.appendChild(btn);
    }
    popover.appendChild(grid);

    const footer = document.createElement('div');
    footer.className = 'ag-dp-footer';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ag-dp-action-btn';
    clearBtn.setAttribute('data-dp-action', 'clear');
    clearBtn.textContent = t('datePicker.clear');
    clearBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      commitDateValue('');
    });

    const todayBtn = document.createElement('button');
    todayBtn.type = 'button';
    todayBtn.className = 'ag-dp-action-btn is-today-btn';
    todayBtn.setAttribute('data-dp-action', 'today');
    todayBtn.textContent = t('datePicker.today');
    todayBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      const tNow = new Date();
      validEndDpState.viewYear = tNow.getFullYear();
      validEndDpState.viewMonth = tNow.getMonth();
      commitDateValue(formatLocalYmdDate(tNow));
    });

    footer.appendChild(clearBtn);
    footer.appendChild(todayBtn);
    popover.appendChild(footer);
  };

  validEndDpState.renderCalendar = renderCalendar;

  const openPicker = () => {
    closeAllDropdowns(wrap);
    const curVal = String(hiddenInput.value || '').trim();
    const m = curVal.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      validEndDpState.viewYear = Number(m[1]);
      validEndDpState.viewMonth = Math.max(0, Math.min(11, Number(m[2]) - 1));
    } else {
      const curNow = new Date();
      validEndDpState.viewYear = curNow.getFullYear();
      validEndDpState.viewMonth = curNow.getMonth();
    }
    renderCalendar();
    validEndDpState.isOpen = true;
    addClass(wrap, 'is-open');
    try {
      const tRect = trigger.getBoundingClientRect?.();
      if (tRect && typeof window !== 'undefined' && window.innerHeight && tRect.bottom + 240 > window.innerHeight && tRect.top > 240) {
        addClass(wrap, 'open-up');
      } else {
        removeClass(wrap, 'open-up');
      }
    } catch { }
    popover.style.display = 'block';
    trigger.setAttribute?.('aria-expanded', 'true');
  };

  trigger.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (validEndDpState.isOpen) closeValidEndDatePicker();
    else openPicker();
  });

  trigger.addEventListener('keydown', (e) => {
    if (!e || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (validEndDpState.isOpen) closeValidEndDatePicker();
      else openPicker();
    } else if (e.key === 'Escape' && validEndDpState.isOpen) {
      e.preventDefault();
      closeValidEndDatePicker();
    }
  });

  popover.addEventListener('keydown', (e) => {
    if (!e || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeValidEndDatePicker();
      trigger.focus?.();
    }
  });

  popover.addEventListener('click', (e) => {
    e?.stopPropagation?.();
  });

  syncValidEndDatePickerLabel();
  return validEndDpState;
}

initValidEndDatePicker();

function togglePlanCustomForm(forceOpen) {
  const form = el('plan-custom-form');
  if (!form) return;
  const curHidden = form.style.display === 'none' || !form.style.display;
  const next = typeof forceOpen === 'boolean' ? forceOpen : curHidden;
  form.style.display = next ? 'block' : 'none';
  if (!next) {
    closeValidEndDatePicker();
  }
  if (next) {
    const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
    const acqSelect = el('select-custom-acq');
    const acqNameInput = el('input-custom-acq-name');
    const zeroCheck = el('check-zero-extra');
    const countryInput = el('input-custom-country');
    const regInput = el('input-custom-region');
    const paidInput = el('input-custom-paid');
    const curSelect = el('select-custom-currency');
    const cycleSelect = el('select-custom-cycle');
    const validEndInput = el('input-valid-end');
    const noteInput = el('input-custom-note');

    runWithUiHydration(() => {
      if (acqSelect && ps.acquisitionSource) acqSelect.value = ps.acquisitionSource;
      if (acqNameInput) acqNameInput.value = (ps.acquisitionSourceName && ps.acquisitionSourceName !== '正常付费订阅') ? ps.acquisitionSourceName : '';
      if (zeroCheck) zeroCheck.checked = Boolean(ps.isZeroExtraCost || ps.actualPricePaid === 0);
      if (countryInput) {
        const cVal = (ps.country && !String(ps.country).includes('未知') && ps.country !== 'Unknown') ? ps.country : '';
        countryInput.value = cVal ? (localizeRegionDisplayValue(cVal) || cVal) : '';
      }
      if (regInput) {
        const rVal = (ps.region && !String(ps.region).includes('未知') && ps.region !== 'Unknown') ? ps.region : '';
        regInput.value = rVal ? (localizeRegionDisplayValue(rVal) || rVal) : '';
      }
      if (paidInput) {
        paidInput.value = (ps.actualPricePaid !== null && ps.actualPricePaid !== undefined) ? ps.actualPricePaid : (zeroCheck?.checked ? '0' : '');
        paidInput.disabled = Boolean(zeroCheck?.checked);
      }
      if (curSelect && ps.currency) curSelect.value = ps.currency;
      if (cycleSelect && ps.billingCycle) {
        const normCycle = normalizeBillingCycleValue(ps.billingCycle);
        if (normCycle) cycleSelect.value = normCycle;
      }
      if (validEndInput) validEndInput.value = ps.validEndDate || '';
      initValidEndDatePicker();
      refreshValidEndDatePicker();
      if (noteInput) noteInput.value = ps.customNote || '';
      updateRegionCnyPreviewFromForm();
      ['select-custom-acq', 'select-custom-region-preset', 'select-custom-currency', 'select-custom-cycle'].forEach(id => enhanceCustomSelect(id));
    });
    regInput?.focus?.();
  }
  positionFloatingPanels();
}

el('input-custom-paid')?.addEventListener('input', () => {
  if (!isHydratingUiControls) updateRegionCnyPreviewFromForm();
});
el('select-custom-currency')?.addEventListener('change', () => {
  if (!isHydratingUiControls) updateRegionCnyPreviewFromForm();
});
el('input-custom-region')?.addEventListener('input', () => {
  if (!isHydratingUiControls) updateRegionCnyPreviewFromForm();
});

el('select-custom-region-preset')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  const presetId = e.target?.value || '';
  if (!presetId || presetId === 'custom') return;
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  const matched = core?.SUBSCRIPTION_REGIONS_PRESET?.find(p => p.id === presetId);
  if (matched) {
    applyDirectRegionSelection(matched);
  }
});

el('check-zero-extra')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  const paidInput = el('input-custom-paid');
  if (e.target.checked) {
    if (paidInput) {
      paidInput.value = '0';
      paidInput.disabled = true;
    }
  } else {
    if (paidInput) {
      paidInput.disabled = false;
      if (paidInput.value === '0') paidInput.value = '';
    }
  }
  updateRegionCnyPreviewFromForm();
});

el('select-custom-acq')?.addEventListener('change', (e) => {
  if (isHydratingUiControls) return;
  const val = e.target.value;
  const zeroCheck = el('check-zero-extra');
  const paidInput = el('input-custom-paid');
  const cycleSelect = el('select-custom-cycle');
  const freeBundlePresets = ['student_offer', 'pixel_bundle', 'chromebook_bundle', 'samsung_galaxy', 'jio_offer', 'official_promo'];
  if (freeBundlePresets.includes(val)) {
    if (zeroCheck) zeroCheck.checked = true;
    if (paidInput) {
      paidInput.value = '0';
      paidInput.disabled = true;
    }
    if (cycleSelect) cycleSelect.value = '免费/赠送';
  } else if (val === 'normal_paid') {
    if (zeroCheck) zeroCheck.checked = false;
    if (paidInput) {
      paidInput.disabled = false;
      const curTierKey = ANTIGRAVITY_TOKEN_DATA?.planStatus?.tierKey;
      if ((!paidInput.value || paidInput.value === '0') && curTierKey !== 'ultra') paidInput.value = '19.99';
    }
    if (cycleSelect) {
      cycleSelect.value = '月付';
      enhancedDropdowns.get('select-custom-cycle')?.refresh?.();
    }
  }
  enhancedDropdowns.get('select-custom-acq')?.refresh?.();
  enhancedDropdowns.get('select-custom-cycle')?.refresh?.();
});

el('btn-mode-preset')?.addEventListener('click', () => switchPlanPriceMode('preset'));
el('btn-mode-custom')?.addEventListener('click', () => switchPlanPriceMode('custom'));
el('btn-edit-plan-custom')?.addEventListener('click', () => togglePlanCustomForm());
el('btn-custom-plan-cancel')?.addEventListener('click', () => togglePlanCustomForm(false));

el('btn-custom-plan-save')?.addEventListener('click', () => {
  ++userActionSeq;
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const prevCustom = getStoredCustomPlanSnapshot(email);
  const acq = el('select-custom-acq')?.value || 'normal_paid';
  const acqName = String(el('input-custom-acq-name')?.value ?? '').trim();
  const isZero = Boolean(el('check-zero-extra')?.checked);
  const countryInputEl = el('input-custom-country');
  const countryVal = countryInputEl ? String(countryInputEl.value ?? '').trim() : (prevCustom.accountRegion || prevCustom.country || '');
  const regInputEl = el('input-custom-region');
  const reg = regInputEl ? String(regInputEl.value ?? '').trim() : (prevCustom.subscriptionCountry || prevCustom.subscriptionRegion || prevCustom.region || '');
  const rawPaidVal = el('input-custom-paid')?.value;
  const rawPaid = (rawPaidVal !== undefined && rawPaidVal !== null) ? String(rawPaidVal).trim() : '';
  const paid = isZero ? 0 : (rawPaid !== '' && !Number.isNaN(Number(rawPaid)) ? Number(rawPaid) : null);
  const cur = el('select-custom-currency')?.value || prevCustom.subscriptionCurrency || prevCustom.currency || 'USD';
  const cycle = el('select-custom-cycle')?.value || (isZero ? '随套餐赠送/免费' : '月付');
  const validEnd = String(el('input-valid-end')?.value ?? '').trim();
  const note = String(el('input-custom-note')?.value ?? '').trim();

  const customObj = {
    ...prevCustom,
    accountRegion: countryVal || undefined,
    country: countryVal || undefined,
    subscriptionCountry: reg || undefined,
    subscriptionRegion: reg || undefined,
    region: reg || undefined,
    acquisitionSource: acq,
    acquisitionSourceName: acqName || undefined,
    isZeroExtraCost: isZero,
    actualPricePaid: paid,
    customActualPrice: paid,
    priceMode: 'custom',
    subscriptionCurrency: cur,
    currency: cur,
    currencySource: 'custom',
    billingCycle: cycle,
    validEndDate: validEnd || null,
    customNote: note,
    priceSource: 'custom',
    updatedAt: new Date().toISOString()
  };
  if (!countryVal) {
    delete customObj.accountRegion;
    delete customObj.country;
  }
  if (!reg) {
    delete customObj.subscriptionCountry;
    delete customObj.subscriptionRegion;
    delete customObj.region;
  }

  applyCustomPlanObjectLocally(customObj, email);
  togglePlanCustomForm(false);
  void persistPlanAsyncWithRollback({ email, customPlan: customObj }, rollbackSnap);
});

el('btn-custom-plan-clear')?.addEventListener('click', () => {
  ++userActionSeq;
  const validEndInput = el('input-valid-end');
  if (validEndInput) validEndInput.value = '';
  refreshValidEndDatePicker();
  const ps = ANTIGRAVITY_TOKEN_DATA.planStatus || {};
  const email = ps.email || 'default';
  const rollbackSnap = capturePlanRollbackSnapshot(email);
  const rawLive = ANTIGRAVITY_TOKEN_DATA.rawPlanStatus || null;
  const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
  if (core && core.resolveEffectivePlanStatus) {
    ANTIGRAVITY_TOKEN_DATA.planStatus = core.resolveEffectivePlanStatus(rawLive, { priceMode: 'preset' }, { currentEmail: email });
  }
  togglePlanCustomForm(false);
  renderPlanDetail(ANTIGRAVITY_TOKEN_DATA.planStatus);
  renderActiveCostEstimateView();
  void persistPlanAsyncWithRollback({ email, clearPlan: true }, rollbackSnap);
});

let lastBadgePriceState = null;
let activeBadgeRafId = null;
let activeBadgeTimerId = null;
let activeCnyTimerId = null;

