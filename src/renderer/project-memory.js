const PROJECT_MEMORY_FALLBACK_COPY = {
  'projMem.title': 'Project memory',
  'projMem.close': 'Close',
  'projMem.disabledCopy': 'Memory is off. Saved notes are kept. Collection and recall are paused.',
  'projMem.noProject': 'Open a conversation in a local project to configure memory.',
  'projMem.conflict': 'Content changed externally or the rule file conflicts. Nothing was overwritten; reopen to refresh.',
  'projMem.scopeChanged': 'The active project changed. Reopen to view memory for the current project.',
  'projMem.standaloneStandardOnly': 'No Project memory requires the standard edition. The plugin edition supports memory inside local project folders only.',
  'projMem.ioFailed': 'Could not read or save project memory.',
  'projMem.noProjectScope': 'No Project',
  'projMem.loading': 'Loading project memory…',
  'projMem.changeInSettings': 'Change in settings',
  'projMem.enable': 'Enable project memory',
  'projMem.turnOff': 'Turn off memory',
  'projMem.autoOn': 'Automatic memory is on',
  'projMem.consolidate': 'Consolidate now',
  'projMem.consolidateHint': 'Rescans the current local chat history to extract conventions. Does not send a message or use quota.',
  'projMem.emptyNotes': 'Project notes saved by the agent during chats will appear here by date.',
  'projMem.savedByAgent': 'Saved by the agent',
  'projMem.savedFromChat': 'Saved from chat',
  'projMem.edit': 'Edit',
  'projMem.save': 'Save',
  'projMem.cancel': 'Cancel',
  'projMem.delete': 'Delete',
  'projMem.confirmDelete': 'Confirm deletion',
  'projMem.settingDesc': 'Create memories from local project chats for future chats in this project.',
  'projMem.manage': 'Manage memory',
  'projMem.gitPrivacyNotice': 'Notes are stored inside the project folder (.agents/) and may be committed to Git. Never save passwords or secrets. .gitignore is not modified automatically.',
  'projMem.editionStandardNote': 'Standard edition supports both local project folders and No Project memory.',
  'projMem.editionPluginNote': 'Plugin edition works via project .agents/rules/ in local folders only (No Project chats excluded).'
};

const PROJECT_MEMORY_STYLE_ID = 'ag-ws-project-memory-style';

function createProjectMemory(deps) {
  if (typeof MutationObserver !== 'function' || typeof requestAnimationFrame !== 'function' || !document.body?.ownerDocument?.defaultView) {
    return { dispose() {}, schedule() {} };
  }
  const $ = (sel, scope = document) => scope.querySelector(sel);
  const tid = id => '[data-testid="' + id + '"]';
  const tr = (key, vars) => {
    if (typeof deps?.t === 'function') {
      const out = deps.t(key, vars);
      if (out && out !== key) return out;
    }
    return PROJECT_MEMORY_FALLBACK_COPY[key] || key;
  };
  const getDateLocale = () => {
    try {
      if (typeof deps?.dateLocale === 'function') return deps.dateLocale() || 'en-US';
      return deps?.language?.() || 'en-US';
    } catch {
      return 'en-US';
    }
  };
  const isPluginMode = () => {
    try { return typeof deps?.isPluginMode === 'function' ? Boolean(deps.isPluginMode()) : false; }
    catch { return false; }
  };
  const syncStandaloneSendFlag = (res) => {
    try {
      if (!isPluginMode() && res?.ok && res.scopeKind === 'standalone') {
        globalThis.__AG_METER_STANDALONE_MEMORY_ENABLED__ = Boolean(res.enabled);
      }
    } catch { }
  };
  const el = (tag, cls, copy) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (copy != null) node.textContent = copy;
    return node;
  };
  const markOwned = node => {
    if (!node || node.nodeType !== 1) return node;
    if (typeof markPluginOwnedNode === 'function') return markPluginOwnedNode(node);
    if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') return globalThis.__AG_MARK_PLUGIN_NODE__(node);
    try { node.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
    try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    return node;
  };
  const isRtlLang = () => {
    try {
      const lang = String(deps?.language?.() || '').trim().toLowerCase();
      return lang === 'ar' || lang.startsWith('ar-');
    } catch {
      return false;
    }
  };
  const button = (label, action, cls = 'ag-ws-button') => {
    const node = el('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', event => { event.stopPropagation(); action(node); });
    return node;
  };
  const heading = label => el('h3', 'ag-ws-heading', label);
  const memoryTitle = () => tr('projMem.title');
  const disabledCopy = () => tr('projMem.disabledCopy');
  const noProject = () => tr('projMem.noProject');
  const fail = code => {
    if (code === 'no-project') return noProject();
    if (code === 'conflict') return tr('projMem.conflict');
    if (code === 'scope-changed') return tr('projMem.scopeChanged');
    if (code === 'standalone-unsupported') return tr('projMem.standaloneStandardOnly');
    return tr('projMem.ioFailed');
  };

  let modal = null, modalScopeKey = '', modalScopeTimer = null, modalVisibilityCleanup = null, modalReturnFocusEl = null, refreshModalLang = null, row = null, rowKey = '', frame = 0, disposed = false, lastFocusedPaneEl = null;
  const cachedConvViews = new Set();
  let cachedConvViewsScanAt = 0;
  const CONV_VIEW_ANCESTOR_MAX_DEPTH = 32;

  const trackPaneFocus = (ev) => {
    const target = ev?.target;
    if (!target || target.nodeType !== 1) return;
    if (modal && (target === modal || modal.contains?.(target))) return;
    const pane = target.closest?.('[data-pane-id], [data-testid="conversation-view"]');
    if (pane) lastFocusedPaneEl = pane;
  };
  document.addEventListener('focusin', trackPaneFocus, true);
  document.addEventListener('pointerdown', trackPaneFocus, true);

  function decodeSplitToken(raw) {
    try { return decodeURIComponent(String(raw == null ? '' : raw)).trim(); } catch { return String(raw == null ? '' : raw).trim(); }
  }

  function parseSplitPaneRoute() {
    const loc = document.defaultView?.location || (typeof window !== 'undefined' ? window.location : null);
    let pathname = '';
    let search = '';
    if (loc) {
      pathname = typeof loc.pathname === 'string' ? loc.pathname : '';
      search = typeof loc.search === 'string' ? loc.search : '';
      if ((!pathname || !search) && typeof loc.href === 'string' && loc.href) {
        const href = loc.href;
        const qIdx = href.indexOf('?');
        const hIdx = href.indexOf('#');
        if (!search && qIdx >= 0) {
          const endIdx = hIdx >= 0 && hIdx > qIdx ? hIdx : href.length;
          search = href.slice(qIdx, endIdx);
        }
        if (!pathname) {
          const pathPart = qIdx >= 0 ? href.slice(0, qIdx) : (hIdx >= 0 ? href.slice(0, hIdx) : href);
          const schemeIdx = pathPart.indexOf('://');
          if (schemeIdx >= 0) {
            const slashIdx = pathPart.indexOf('/', schemeIdx + 3);
            pathname = slashIdx >= 0 ? pathPart.slice(slashIdx) : '';
          } else {
            pathname = pathPart;
          }
        }
      }
    }
    let rawSlots = [];
    const match = pathname.match(/\/c\/([^/?#]+)/);
    if (match && match[1]) {
      const seg = decodeSplitToken(match[1]);
      if (seg.includes('+')) rawSlots = seg.split('+').map(p => p.trim());
      else if (seg) rawSlots = [seg];
    }
    let focusedParam = '';
    if (search) {
      try {
        focusedParam = String(new URLSearchParams(search).get('focused') || '').trim();
      } catch {
        const fm = search.match(/[?&]focused=([^&#]*)/i);
        if (fm && fm[1] !== undefined) focusedParam = decodeSplitToken(fm[1]);
      }
    }
    const focusedSlotIndex = (focusedParam && rawSlots.length > 0)
      ? rawSlots.findIndex(s => s && s.toLowerCase() === focusedParam.toLowerCase())
      : -1;
    return { rawSlots, focusedParam, focusedSlotIndex };
  }

  function listPrimaryConversationViews() {
    if (typeof document.querySelectorAll !== 'function') return [];
    const raw = Array.from(document.querySelectorAll('[data-testid="conversation-view"]') || []);
    return raw.filter(v => (
      v
      && v.isConnected !== false
      && v.hidden !== true
      && !v.closest?.('#ag-context-meter')
      && !v.closest?.('[role="dialog"]')
      && !v.closest?.('.settings-modal-container')
      && !v.closest?.('[data-testid="side-question-tab-conversation"]')
      && !v.closest?.('[data-subagent-id]')
      && !v.closest?.('[data-testid*="subagent"]')
    ));
  }

  function pickFocusedProjectTrigger(candidates) {
    if (!candidates || candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];
    const paneSelector = '[data-pane-id], [data-testid="conversation-view"]';
    const matchInPane = (pane) => {
      if (!pane || pane.isConnected === false) return null;
      const inPane = candidates.filter((c) => pane.contains?.(c) || c.closest?.(paneSelector) === pane);
      return inPane.length === 1 ? inPane[0] : null;
    };
    const activeEl = document.activeElement;
    if (activeEl && activeEl.nodeType === 1) {
      const hitActive = matchInPane(activeEl.closest?.(paneSelector));
      if (hitActive) return hitActive;
    }
    const explicitFocusedPane = document.querySelector?.(
      '[data-pane-id][data-focused="true"], [data-pane-id][data-active="true"], [data-pane-id][aria-current="true"], [data-testid="conversation-view"][data-focused="true"], [data-testid="conversation-view"][data-active="true"]'
    );
    const hitExplicit = matchInPane(explicitFocusedPane);
    if (hitExplicit) return hitExplicit;
    try {
      const { rawSlots, focusedParam, focusedSlotIndex } = parseSplitPaneRoute();
      if (focusedParam) {
        const focusedLower = focusedParam.toLowerCase();
        const paneMatch = candidates.filter((c) => {
          const p = c.closest?.('[data-pane-id], [data-cascade-id], [data-session-id]');
          if (!p) return false;
          const pid = String(p.getAttribute?.('data-pane-id') || '').trim().toLowerCase();
          const cid = String(p.getAttribute?.('data-cascade-id') || '').trim().toLowerCase();
          const sid = String(p.getAttribute?.('data-session-id') || '').trim().toLowerCase();
          return pid === focusedLower || cid === focusedLower || sid === focusedLower;
        });
        if (paneMatch.length === 1) return paneMatch[0];
      }
      if (focusedSlotIndex >= 0) {
        const views = listPrimaryConversationViews();
        if (focusedSlotIndex < views.length) {
          const hitSlotView = matchInPane(views[focusedSlotIndex]);
          if (hitSlotView) return hitSlotView;
        }
        if (views.length === 0 && candidates.length === rawSlots.length && candidates[focusedSlotIndex]) {
          return candidates[focusedSlotIndex];
        }
      }
    } catch { }
    const hitLastFocused = matchInPane(lastFocusedPaneEl);
    if (hitLastFocused) return hitLastFocused;
    return null;
  }

  function detectStandaloneProjectTrigger(project, display) {
    if (!project) return false;
    if (project.querySelector?.('[data-project-icon]')) return false;
    const origLabel = String(project.getAttribute?.('data-agy-original-aria-label') || '').trim();
    const label = String(project.getAttribute?.('aria-label') || '').trim();
    for (const candidateLabel of [origLabel, label]) {
      if (!candidateLabel) continue;
      const currentMatch = /^Select project,\s*current:\s*(.+)$/i.exec(candidateLabel);
      if (currentMatch) {
        return /^no\s+project$/i.test(currentMatch[1].trim());
      }
      if (/^no\s+project$/i.test(candidateLabel)) return true;
    }
    if (
      project.getAttribute?.('data-no-project') === 'true'
      || project.getAttribute?.('data-project-scope') === 'standalone'
      || project.getAttribute?.('data-project-scope') === 'none'
    ) {
      return true;
    }
    if (project.querySelector?.('[data-no-project-icon], [data-testid="no-project-icon"], svg[data-icon*="folder-off" i], svg[data-icon*="no-project" i], svg.lucide-folder-off, svg.lucide-circle-dashed')) {
      return true;
    }
    const truncateEl = project.querySelector?.('.truncate');
    if (truncateEl) {
      const icons = Array.from(project.querySelectorAll?.('svg, img') || []);
      if (icons.length > 0 && typeof truncateEl.compareDocumentPosition === 'function') {
        const hasLeadingIcon = icons.some((ic) => (ic.compareDocumentPosition(truncateEl) & 4) !== 0);
        const hasTrailingIcon = icons.some((ic) => (truncateEl.compareDocumentPosition(ic) & 4) !== 0);
        if (!hasLeadingIcon && hasTrailingIcon) return true;
      }
    }
    return display === 'No Project' || display === '\u65e0\u9879\u76ee' || display === '\u7121\u5c08\u6848';
  }

  function memoryDraft(scopeNode = null) {
    const scoped = scopeNode?.closest?.('[data-pane-id], [data-testid="conversation-view"]') || null;
    const all = (scoped || document).querySelectorAll(tid('project-selector-trigger'));
    const allArr = [...all];
    const candidates = allArr.length > 1
      ? allArr.filter(n => typeof n.getClientRects !== 'function' || n.getClientRects().length > 0)
      : allArr;
    const project = pickFocusedProjectTrigger(candidates);
    if (!project) return null;
    const paneScope = project.closest?.('[data-pane-id], [data-testid="conversation-view"]') || document;
    const location = $(tid('location-selector-trigger'), paneScope) || $(tid('location-selector-trigger'), document);
    if (!location) return null;
    const remote = /cloud|remote|ssh|\u8fdc\u7a0b|\u9060\u7aef/i.test([
      location.textContent,
      location.getAttribute?.('aria-label'),
      location.getAttribute?.('data-agy-original-aria-label')
    ].join(' '));
    const display = project.querySelector('.truncate')?.textContent.trim() || project.textContent.trim();
    const standalone = detectStandaloneProjectTrigger(project, display);
    return { kind: standalone ? 'standalone' : 'project', name: display, remote };
  }

  function currentScopeSignature() {
    const conv = deps.conversation();
    const draft = conv ? null : memoryDraft();
    return JSON.stringify([conv || '', draft]);
  }

  const memoryLabel = res => res.scopeKind === 'standalone' ? tr('projMem.noProjectScope') : res.project;

  const request = async (action, conversation, params) => {
    try {
      const payload = {
        ...params,
        action,
        conversation,
        ...(!conversation && ['read', 'toggle', 'edit', 'delete'].includes(action)
          ? { draft: params?.draft ?? memoryDraft() }
          : {})
      };
      const res = await deps.request(payload) || { ok: false };
      syncStandaloneSendFlag(res);
      return res;
    } catch {
      return { ok: false };
    }
  };

  async function goSettings(tab, destination = null) {
    closeMemory({ restoreFocus: false });
    if (!$(tid('settings-sidebar'))) deps.openSettings();
    const wait = async find => {
      for (let i = 0; i < 50 && !disposed; i++) {
        const node = find();
        if (node) return node;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    (await wait(() => $(tid('settings-nav-item-' + tab))))?.click();
    if (!destination) return;
    const target = await wait(() => { syncSetting(); return $('#ag-ws-memory-setting'); });
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
      target.dispatchEvent(new CustomEvent('ag-settings-target', { bubbles: true, composed: true }));
    }
  }

  function restoreModalFocus() {
    const target = modalReturnFocusEl;
    modalReturnFocusEl = null;
    if (target && target.isConnected !== false && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { } }
    }
  }

  function clearModalProbeHandles() {
    if (modalScopeTimer) {
      clearInterval(modalScopeTimer);
      modalScopeTimer = null;
    }
    if (modalVisibilityCleanup) {
      try { modalVisibilityCleanup(); } catch { }
      modalVisibilityCleanup = null;
    }
  }

  function closeMemory(opts = {}) {
    clearModalProbeHandles();
    if (!modal) {
      if (opts?.restoreFocus === false) modalReturnFocusEl = null;
      return;
    }
    const closingDialog = modal;
    const shouldRestore = opts?.restoreFocus !== false;
    if (!shouldRestore) modalReturnFocusEl = null;
    modal = null;
    modalScopeKey = '';
    refreshModalLang = null;
    if (closingDialog.open) closingDialog.close();
    closingDialog.remove();
    if (shouldRestore) restoreModalFocus();
  }

  function showNoteBody(container, note) {
    let list;
    for (const raw of String(note.text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line === '# ' + note.title) { list = null; continue; }
      const bullet = /^[-*]\s+(.+)/.exec(line);
      if (bullet && !list) { list = el('ul'); container.append(list); }
      if (!bullet) list = null;
      const section = /^#{1,6}\s+(.+)/.exec(line);
      const node = el(bullet ? 'li' : section ? 'h4' : 'p');
      const content = bullet?.[1] || section?.[1] || line;
      for (const part of content.split(/(\*\*[^*]+\*\*)/)) {
        node.append(part.startsWith('**') && part.endsWith('**') ? el('strong', '', part.slice(2, -2)) : document.createTextNode(part));
      }
      (list || container).append(node);
    }
  }

  async function showMemory(conversation, triggerEl = null) {
    const activeBeforeOpen = document.activeElement
      && document.activeElement !== document.body
      && document.activeElement !== document.documentElement
      && document.activeElement !== modal
      ? document.activeElement
      : null;
    const nextReturnFocusEl = (triggerEl && triggerEl.nodeType === 1) ? triggerEl : activeBeforeOpen;
    closeMemory({ restoreFocus: false });
    modalReturnFocusEl = nextReturnFocusEl;
    const scope = conversation;
    const draft = scope ? null : memoryDraft();
    const openedScopeKey = JSON.stringify([scope || '', draft]);
    const dialog = markOwned(el('dialog', 'ag-ws-memory'));
    dialog.setAttribute('dir', isRtlLang() ? 'rtl' : 'ltr');
    modal = dialog;
    modalScopeKey = openedScopeKey;
    let selected = '', busy = false, boundWorkspacePath = '', lastData = null;
    let lastModalRenderSig = '', lastEnabledListSig = '', lastEnabledDetailSig = '';
    let interactiveState = null;
    let enabledShell = null;
    const noteButtonMap = new Map();

    const tryCloseModal = () => {
      if (busy) return;
      closeMemory({ restoreFocus: true });
    };

    const top = el('header', 'ag-ws-line');
    const titleHeading = heading(memoryTitle());
    const closeBtn = button('×', tryCloseModal);
    closeBtn.setAttribute('aria-label', tr('projMem.close'));
    top.append(titleHeading, closeBtn);
    dialog.setAttribute('aria-label', memoryTitle());
    const body = el('div', 'ag-ws-memory-body');
    dialog.append(top, body);
    document.body.append(dialog);
    dialog.showModal();
    dialog.addEventListener('close', () => {
      if (modal === dialog) {
        clearModalProbeHandles();
        modal = null;
        modalScopeKey = '';
        refreshModalLang = null;
        dialog.remove();
        restoreModalFocus();
      } else {
        dialog.remove();
      }
    });

    const isDocHiddenNow = () => (
      typeof document.visibilityState === 'string'
        ? document.visibilityState === 'hidden'
        : document.hidden === true
    );
    const stopScopeProbe = () => {
      if (modalScopeTimer) {
        clearInterval(modalScopeTimer);
        modalScopeTimer = null;
      }
    };
    const startScopeProbe = () => {
      if (modalScopeTimer || disposed || modal !== dialog || isDocHiddenNow()) return;
      modalScopeTimer = setInterval(() => {
        if (isDocHiddenNow()) {
          stopScopeProbe();
          return;
        }
        if (disposed || modal !== dialog || currentScopeSignature() !== openedScopeKey) {
          closeMemory({ restoreFocus: true });
        }
      }, 300);
    };
    const onVisibilityChange = () => {
      if (disposed || modal !== dialog) {
        stopScopeProbe();
        return;
      }
      if (isDocHiddenNow()) {
        stopScopeProbe();
        return;
      }
      if (currentScopeSignature() !== openedScopeKey) {
        closeMemory({ restoreFocus: true });
        return;
      }
      startScopeProbe();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    modalVisibilityCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
    startScopeProbe();

    let lastEscapeExitAt = 0;
    let isImeComposing = false;
    let lastImeEscapeAt = 0;
    const isImeCompositionEvent = (ev) => Boolean(ev && (ev.isComposing || ev.keyCode === 229 || isImeComposing));
    const handleEscapeOrCancel = (ev, fromCancelEvent = false) => {
      if (fromCancelEvent && (isImeComposing || (Date.now() - lastImeEscapeAt) < 200)) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        return;
      }
      if (busy) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        return;
      }
      if (interactiveState && (interactiveState.mode === 'edit' || interactiveState.mode === 'delete')) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        if (!fromCancelEvent) lastEscapeExitAt = Date.now();
        isImeComposing = false;
        interactiveState = null;
        if (lastData) render(lastData, { forceDetail: true, exitInteractive: true });
        return;
      }
      if (fromCancelEvent && (Date.now() - lastEscapeExitAt) < 120) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
      }
    };
    dialog.addEventListener('cancel', (ev) => handleEscapeOrCancel(ev, true));
    dialog.addEventListener('keydown', (ev) => {
      if (ev.isComposing || ev.keyCode === 229) {
        if (ev.key === 'Escape' || ev.keyCode === 229) {
          lastImeEscapeAt = Date.now();
          ev.stopPropagation?.();
        }
        return;
      }
      if (isImeComposing && ev.key === 'Escape') {
        lastImeEscapeAt = Date.now();
        ev.stopPropagation?.();
        return;
      }
      if (ev.key === 'Escape') {
        if (busy || (interactiveState && (interactiveState.mode === 'edit' || interactiveState.mode === 'delete'))) {
          handleEscapeOrCancel(ev, false);
        }
      }
    });

    dialog.addEventListener('click', e => {
      if (e.target === dialog) {
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) tryCloseModal();
      }
    });

    body.append(el('p', 'ag-ws-muted', tr('projMem.loading')));

    const isStaleScope = () => modal !== dialog || currentScopeSignature() !== openedScopeKey;

    const hashNoteText = (str) => {
      const s = String(str || '');
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return `${s.length}:${(h >>> 0).toString(36)}`;
    };

    const setTextIfDiff = (node, val) => {
      const next = String(val ?? '');
      if (node && node.textContent !== next) node.textContent = next;
    };

    const setAttrIfDiff = (node, name, val) => {
      const next = String(val ?? '');
      if (node && node.getAttribute?.(name) !== next) node.setAttribute(name, next);
    };

    refreshModalLang = () => {
      if (modal !== dialog || !dialog.isConnected) return;
      setAttrIfDiff(dialog, 'dir', isRtlLang() ? 'rtl' : 'ltr');
      setAttrIfDiff(dialog, 'aria-label', memoryTitle());
      setTextIfDiff(titleHeading, memoryTitle());
      setAttrIfDiff(closeBtn, 'aria-label', tr('projMem.close'));
      if (lastData) {
        render(lastData);
      } else {
        body.replaceChildren(el('p', 'ag-ws-muted', tr('projMem.loading')));
      }
    };

    async function change(action, params) {
      if (busy) return;
      if (isStaleScope()) {
        closeMemory();
        return;
      }
      busy = true;
      const reqParams = { ...params, draft };
      if (boundWorkspacePath && ['toggle', 'edit', 'delete', 'consolidate'].includes(action)) {
        reqParams.expectedWorkspacePath = boundWorkspacePath;
      }
      const next = await request(action, scope, reqParams);
      busy = false;
      if (modal !== dialog) return;
      if (isStaleScope()) {
        closeMemory();
        return;
      }
      rowKey = '';
      schedule();
      if (next.ok) {
        if (next.workspacePath) boundWorkspacePath = next.workspacePath;
        body.querySelector('.ag-ws-error')?.remove();
        if (action === 'edit' && Array.isArray(next.notes) && params?.id && selected === params.id && !next.notes.some(n => n.id === selected)) {
          const normalizedEdited = String(params.text ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
          const matched = next.notes.find(n => n.text === normalizedEdited || n.text === params.text);
          if (matched) selected = matched.id;
        }
        const exitInteractive = action === 'edit' || action === 'delete' || action === 'toggle';
        if (exitInteractive) {
          isImeComposing = false;
          interactiveState = null;
        }
        render(next, { forceDetail: exitInteractive, exitInteractive });
      } else {
        let msg = $('.ag-ws-error', body);
        if (!msg) { msg = el('p', 'ag-ws-error'); msg.setAttribute('role', 'alert'); body.append(msg); }
        setTextIfDiff(msg, fail(next.code));
      }
    }

    function render(data, renderOpts = {}) {
      lastData = data;
      const langTag = String(deps?.language?.() || '');
      const pluginFlag = isPluginMode() ? '1' : '0';
      const dateLocale = getDateLocale();
      const noticeText = tr('projMem.gitPrivacyNotice');
      const editionNoteText = tr(isPluginMode() ? 'projMem.editionPluginNote' : 'projMem.editionStandardNote');

      if (!data.ok) {
        const errSig = `err|${data.code || ''}|${langTag}|${pluginFlag}`;
        if (!renderOpts.force && lastModalRenderSig === errSig) return;
        lastModalRenderSig = errSig;
        lastEnabledListSig = '';
        lastEnabledDetailSig = '';
        enabledShell = null;
        noteButtonMap.clear();
        interactiveState = null;
        dialog.setAttribute('data-ag-pm-sig', errSig);
        body.replaceChildren();
        const empty = el('div', 'ag-ws-memory-empty');
        empty.append(
          el('p', 'ag-ws-muted', fail(data.code)),
          el('small', 'ag-ws-muted ag-ws-memory-notice', editionNoteText),
          button(tr('projMem.changeInSettings'), () => goSettings('General', true))
        );
        body.append(empty);
        return;
      }
      if (data.workspacePath) boundWorkspacePath = data.workspacePath;

      if (!data.enabled) {
        const offSig = `off|${data.scopeKind || ''}|${data.project || ''}|${langTag}|${pluginFlag}`;
        if (!renderOpts.force && lastModalRenderSig === offSig) return;
        lastModalRenderSig = offSig;
        lastEnabledListSig = '';
        lastEnabledDetailSig = '';
        enabledShell = null;
        noteButtonMap.clear();
        interactiveState = null;
        dialog.setAttribute('data-ag-pm-sig', offSig);
        body.replaceChildren();
        const list = el('aside', 'ag-ws-notes');
        const detail = el('article', 'ag-ws-detail');
        body.append(list, detail);
        list.append(el('small', 'ag-ws-muted', memoryLabel(data)));
        const settings = button(tr('projMem.changeInSettings'), () => goSettings('General', true));
        list.append(
          el('p', 'ag-ws-muted', disabledCopy()),
          button(tr('projMem.enable'), () => change('toggle', { enabled: true })),
          settings
        );
        detail.append(
          el('p', 'ag-ws-muted ag-ws-memory-notice', noticeText),
          el('small', 'ag-ws-muted ag-ws-memory-notice', editionNoteText)
        );
        return;
      }

      const dayOf = note => new Date(note.day ? note.day + 'T12:00:00' : note.at);
      const notes = [...(data.notes || [])].sort((a, b) => {
        const byDay = dayOf(b).setHours(0, 0, 0, 0) - dayOf(a).setHours(0, 0, 0, 0);
        return byDay || b.at - a.at || a.id.localeCompare(b.id);
      });
      const current = notes.find(n => n.id === selected) || notes[0] || null;
      const currentId = current ? current.id : '';
      const showConsolidate = Boolean(scope && scope === conversation);
      const notesDigest = notes.map(n => `${n.id}|${n.day || ''}|${n.at || 0}|${n.title || ''}|${n.source || ''}|${n.path || ''}|${hashNoteText(n.text)}`).join(';;');
      const fullSig = `on|${data.scopeKind || ''}|${data.project || ''}|${langTag}|${dateLocale}|${pluginFlag}|${showConsolidate ? '1' : '0'}|${currentId}|${notesDigest}`;
      const hasShell = Boolean(enabledShell && enabledShell.list.parentElement === body && enabledShell.detail.parentElement === body);
      const activeDetail = hasShell ? enabledShell.detail : null;
      const isSameNoteEdit = Boolean(
        !renderOpts.exitInteractive
        && interactiveState
        && interactiveState.mode === 'edit'
        && current
        && interactiveState.noteId === current.id
        && activeDetail
        && interactiveState.textarea
        && interactiveState.textarea.isConnected
        && activeDetail.contains(interactiveState.textarea)
      );
      const isSameNoteDelete = Boolean(
        !renderOpts.exitInteractive
        && interactiveState
        && interactiveState.mode === 'delete'
        && current
        && interactiveState.noteId === current.id
        && activeDetail
        && interactiveState.confirmBtn
        && interactiveState.confirmBtn.isConnected
        && activeDetail.contains(interactiveState.confirmBtn)
      );
      const syncInteractiveLabels = () => {
        if (isSameNoteEdit) {
          setAttrIfDiff(interactiveState.textarea, 'aria-label', memoryTitle());
          setTextIfDiff(interactiveState.saveBtn, tr('projMem.save'));
          setTextIfDiff(interactiveState.cancelBtn, tr('projMem.cancel'));
        } else if (isSameNoteDelete) {
          const authorText = current.source === 'agent' ? tr('projMem.savedByAgent') : tr('projMem.savedFromChat');
          setTextIfDiff(interactiveState.metaEl, authorText + ' · ' + dayOf(current).toLocaleDateString(dateLocale));
          setTextIfDiff(interactiveState.confirmBtn, tr('projMem.confirmDelete'));
          setTextIfDiff(interactiveState.cancelBtn, tr('projMem.cancel'));
        }
      };
      if (!renderOpts.force && !renderOpts.forceDetail && !renderOpts.exitInteractive && lastModalRenderSig === fullSig) {
        syncInteractiveLabels();
        return;
      }
      lastModalRenderSig = fullSig;
      dialog.setAttribute('data-ag-pm-sig', fullSig);

      if (!hasShell) {
        body.replaceChildren();
        const list = el('aside', 'ag-ws-notes');
        const detail = el('article', 'ag-ws-detail');
        body.append(list, detail);
        enabledShell = { list, detail };
        lastEnabledListSig = '';
        lastEnabledDetailSig = '';
        noteButtonMap.clear();
        interactiveState = null;
      }
      const { list, detail } = enabledShell;

      const listDigest = notes.map(n => `${n.id}|${n.day || ''}|${n.at || 0}|${n.title || ''}|${String(n.text || '').split('\n')[0]}`).join(';;');
      const listSig = `${memoryLabel(data)}|${langTag}|${dateLocale}|${pluginFlag}|${showConsolidate ? '1' : '0'}|${listDigest}`;
      if (lastEnabledListSig !== listSig) {
        lastEnabledListSig = listSig;
        const prevScrollTop = list.scrollTop;
        const activeIdSet = new Set(notes.map(n => n.id));
        for (const oldId of Array.from(noteButtonMap.keys())) {
          if (!activeIdSet.has(oldId)) noteButtonMap.delete(oldId);
        }
        const frag = document.createDocumentFragment();
        frag.append(el('small', 'ag-ws-muted', memoryLabel(data)));
        let groupDay = '';
        for (const note of notes) {
          const label = dayOf(note).toLocaleDateString(dateLocale, { year: 'numeric', month: 'long', day: 'numeric' });
          if (groupDay !== label) {
            frag.append(el('h4', 'ag-ws-note-day', label));
            groupDay = label;
          }
          const noteTitle = note.title || String(note.text || '').split('\n')[0];
          let link = noteButtonMap.get(note.id);
          if (!link) {
            const noteId = note.id;
            link = button(noteTitle, () => {
              if (interactiveState && interactiveState.noteId === noteId) {
                selected = noteId;
                return;
              }
              selected = noteId;
              interactiveState = null;
              if (lastData) render(lastData, { forceDetail: true, exitInteractive: true });
            }, 'ag-ws-note');
            link.setAttribute('data-note-id', noteId);
            noteButtonMap.set(noteId, link);
          } else {
            setTextIfDiff(link, noteTitle);
          }
          if (link.title !== noteTitle) link.title = noteTitle;
          setAttrIfDiff(link, 'aria-pressed', String(note === current));
          frag.append(link);
        }
        const settings = button(tr('projMem.changeInSettings'), () => goSettings('General', true));
        frag.append(
          el('div', 'ag-ws-spacer'),
          el('small', 'ag-ws-muted ag-ws-memory-notice', noticeText),
          el('small', 'ag-ws-muted', tr('projMem.autoOn')),
          settings,
          button(tr('projMem.turnOff'), () => change('toggle', { enabled: false }))
        );
        if (showConsolidate) {
          const consolidateBtn = button(tr('projMem.consolidate'), () => change('consolidate'));
          consolidateBtn.title = tr('projMem.consolidateHint');
          frag.append(consolidateBtn, el('small', 'ag-ws-muted ag-ws-memory-notice', tr('projMem.consolidateHint')));
        }
        list.replaceChildren(frag);
        list.scrollTop = prevScrollTop;
      } else {
        for (const [nid, link] of noteButtonMap.entries()) {
          setAttrIfDiff(link, 'aria-pressed', String(nid === currentId));
        }
      }

      if (isSameNoteEdit || isSameNoteDelete) {
        syncInteractiveLabels();
        return;
      }

      const detailSig = current
        ? `${current.id}|${current.title || ''}|${current.path || ''}|${current.source || ''}|${current.day || ''}|${current.at || 0}|${hashNoteText(current.text)}|${langTag}|${dateLocale}`
        : `empty|${langTag}|${pluginFlag}`;
      if (!renderOpts.force && !renderOpts.forceDetail && !renderOpts.exitInteractive && lastEnabledDetailSig === detailSig) {
        return;
      }
      lastEnabledDetailSig = detailSig;
      interactiveState = null;
      const prevDetailScrollTop = detail.scrollTop;
      detail.replaceChildren();

      if (!current) {
        detail.append(
          el('p', 'ag-ws-muted', tr('projMem.emptyNotes')),
          el('small', 'ag-ws-muted ag-ws-memory-notice', editionNoteText)
        );
        return;
      }
      const titleText = current.title || String(current.text || '').split('\n')[0];
      detail.append(heading(titleText));
      if (current.path) detail.append(el('code', 'ag-ws-note-path', current.path));
      const author = current.source === 'agent' ? tr('projMem.savedByAgent') : tr('projMem.savedFromChat');
      const metaEl = el('small', 'ag-ws-muted', author + ' · ' + dayOf(current).toLocaleDateString(dateLocale));
      detail.append(metaEl);
      const actions = el('div', 'ag-ws-tabs');
      detail.append(actions);
      actions.append(
        button(tr('projMem.edit'), () => {
          const edit = el('textarea', 'ag-ws-edit');
          edit.value = current.text;
          edit.maxLength = current.source === 'agent' ? 32768 : 600;
          edit.setAttribute('aria-label', memoryTitle());
          edit.addEventListener('compositionstart', () => { isImeComposing = true; });
          edit.addEventListener('compositionend', () => { isImeComposing = false; });
          edit.addEventListener('keydown', (ev) => {
            if (ev.isComposing || ev.keyCode === 229 || isImeCompositionEvent(ev)) {
              if (ev.key === 'Escape' || ev.keyCode === 229) {
                lastImeEscapeAt = Date.now();
                ev.stopPropagation?.();
              }
              return;
            }
            if (ev.key === 'Escape') {
              handleEscapeOrCancel(ev, false);
            }
          });
          const saveBtn = button(tr('projMem.save'), () => change('edit', { id: current.id, previous: current.text, text: edit.value }));
          const cancelBtn = button(tr('projMem.cancel'), () => {
            isImeComposing = false;
            interactiveState = null;
            render(lastData || data, { forceDetail: true, exitInteractive: true });
          });
          interactiveState = {
            mode: 'edit',
            noteId: current.id,
            textarea: edit,
            saveBtn,
            cancelBtn
          };
          detail.replaceChildren(edit, saveBtn, cancelBtn);
          edit.focus();
        }),
        button(tr('projMem.delete'), () => {
          const confirmBtn = button(tr('projMem.confirmDelete'), () => change('delete', { id: current.id, previous: current.text }));
          const cancelBtn = button(tr('projMem.cancel'), () => {
            interactiveState = null;
            render(lastData || data, { forceDetail: true, exitInteractive: true });
          });
          interactiveState = {
            mode: 'delete',
            noteId: current.id,
            textarea: null,
            metaEl,
            confirmBtn,
            cancelBtn
          };
          actions.replaceChildren(confirmBtn, cancelBtn);
        })
      );
      const content = el('div', 'ag-ws-note-body');
      showNoteBody(content, current);
      detail.append(content);
      detail.scrollTop = prevDetailScrollTop;
    }

    const data = await request('read', scope, { draft });
    if (modal === dialog && !isStaleScope()) render(data);
    else if (modal === dialog) closeMemory();
  }

  function applySettingResult(targetRow, res, expectedScopeKey, expectedEpoch) {
    const refs = targetRow?.__agPmRefs;
    if (!refs || row !== targetRow || currentScopeSignature() !== expectedScopeKey) return;
    if (expectedEpoch !== refs.opEpoch) return;
    if (res.ok && res.workspacePath) refs.boundWorkspacePath = res.workspacePath;
    const nextMsg = res.ok ? memoryLabel(res) : fail(res.code);
    if (refs.msg.textContent !== nextMsg) refs.msg.textContent = nextMsg;
    const nextDisabled = !res.ok;
    if (refs.toggle.disabled !== nextDisabled) refs.toggle.disabled = nextDisabled;
    if (refs.manage.disabled !== nextDisabled) refs.manage.disabled = nextDisabled;
    const nextChecked = !!res.enabled;
    if (refs.toggle.checked !== nextChecked) refs.toggle.checked = nextChecked;
  }

  function syncSetting() {
    if (modal && modalScopeKey && currentScopeSignature() !== modalScopeKey) {
      closeMemory();
    }
    const permissions = $('#agent-permissions');
    const card = permissions && ($('.agy-card', permissions) || permissions);
    if (!card) { row = null; rowKey = ''; return; }
    const id = deps.conversation();
    const draft = id ? null : memoryDraft();
    const scopeKey = JSON.stringify([id || '', draft]);
    const key = JSON.stringify([id || '', draft, deps.language?.() || '']);
    if (row?.parentElement === card && rowKey === key) return;

    const patchInPlace = Boolean(row && row.parentElement === card && row.__agPmRefs);
    let current = row;
    let refs = patchInPlace ? row.__agPmRefs : null;
    let scopeChanged = !patchInPlace;

    if (!patchInPlace) {
      row?.remove();
      current = markOwned(el('section', 'ag-ws-memory-setting'));
      current.id = 'ag-ws-memory-setting';
      current.tabIndex = -1;

      const copy = el('div');
      const headingEl = heading(memoryTitle());
      const descEl = el('p', 'ag-ws-muted', tr('projMem.settingDesc'));
      const privacyEl = el('small', 'ag-ws-muted ag-ws-memory-notice', tr('projMem.gitPrivacyNotice'));
      const editionEl = el('small', 'ag-ws-muted ag-ws-memory-notice', tr(isPluginMode() ? 'projMem.editionPluginNote' : 'projMem.editionStandardNote'));
      const msg = el('small', 'ag-ws-muted');
      copy.append(headingEl, descEl, privacyEl, editionEl, msg);

      const toggle = el('input', 'ag-ws-check');
      toggle.type = 'checkbox';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-label', memoryTitle());
      toggle.disabled = true;

      const controls = el('div', 'ag-ws-tabs');
      const manage = button(tr('projMem.manage'), (btnNode) => showMemory(current.__agPmRefs.id, btnNode));
      manage.disabled = true;
      controls.append(manage, toggle);
      current.append(copy, controls);
      const custom = $('.ag-personal-instructions', card);
      if (custom) custom.after(current); else card.prepend(current);

      refs = {
        id,
        draft,
        scopeKey,
        boundWorkspacePath: '',
        opEpoch: 0,
        togglePending: false,
        headingEl,
        descEl,
        privacyEl,
        editionEl,
        msg,
        toggle,
        manage
      };
      current.__agPmRefs = refs;
      toggle.addEventListener('change', async () => {
        const st = current.__agPmRefs;
        if (row !== current || currentScopeSignature() !== st.scopeKey) {
          rowKey = '';
          schedule();
          return;
        }
        const opEpoch = ++st.opEpoch;
        st.togglePending = true;
        toggle.disabled = true;
        const params = { enabled: toggle.checked, draft: st.draft };
        if (st.boundWorkspacePath) params.expectedWorkspacePath = st.boundWorkspacePath;
        const res = await request('toggle', st.id, params);
        if (st.opEpoch === opEpoch) st.togglePending = false;
        applySettingResult(current, res, st.scopeKey, opEpoch);
      });
    } else {
      refs.id = id;
      refs.draft = draft;
      if (refs.scopeKey !== scopeKey) {
        refs.scopeKey = scopeKey;
        refs.boundWorkspacePath = '';
        refs.togglePending = false;
        scopeChanged = true;
      }
      const nextTitle = memoryTitle();
      if (refs.headingEl.textContent !== nextTitle) refs.headingEl.textContent = nextTitle;
      const nextDesc = tr('projMem.settingDesc');
      if (refs.descEl.textContent !== nextDesc) refs.descEl.textContent = nextDesc;
      const nextPrivacy = tr('projMem.gitPrivacyNotice');
      if (refs.privacyEl.textContent !== nextPrivacy) refs.privacyEl.textContent = nextPrivacy;
      const nextEdition = tr(isPluginMode() ? 'projMem.editionPluginNote' : 'projMem.editionStandardNote');
      if (refs.editionEl.textContent !== nextEdition) refs.editionEl.textContent = nextEdition;
      const nextManage = tr('projMem.manage');
      if (refs.manage.textContent !== nextManage) refs.manage.textContent = nextManage;
      if (refs.toggle.getAttribute('aria-label') !== nextTitle) refs.toggle.setAttribute('aria-label', nextTitle);
    }

    const nextDir = isRtlLang() ? 'rtl' : 'ltr';
    if (current.getAttribute('dir') !== nextDir) current.setAttribute('dir', nextDir);
    row = current;
    rowKey = key;

    if (!scopeChanged && refs.togglePending) return;
    const readEpoch = ++refs.opEpoch;
    request('read', id, { draft }).then(res => applySettingResult(current, res, scopeKey, readEpoch));
  }

  function schedule() {
    if (!disposed && !frame) frame = requestAnimationFrame(() => { frame = 0; syncSetting(); });
  }

  function mountEnvironment(event) {
    const { container, conversation, remote, close } = event.detail || {};
    if (!container || remote) return;
    const link = button(memoryTitle(), (btnNode) => { close?.(); showMemory(conversation, btnNode); }, 'ag-ws-action ag-ws-env-row');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<path d="M12 5c-1-4-7-3-7 1-3 1-3 6-1 7-2 4 2 7 5 6 1 4 3 2 3 0V5zm0 0c1-4 7-3 7 1 3 1 3 6 1 7 2 4-2 7-5 6-1 4-3 2-3 0" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    link.prepend(icon);
    const memoryRow = markOwned(el('div', 'ag-ws-line'));
    const toggle = el('input', 'ag-ws-check');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-label', memoryTitle());
    toggle.disabled = true;
    const draft = conversation ? null : memoryDraft(container);
    const boundScopeKey = JSON.stringify([conversation || '', draft]);
    let boundWorkspacePath = '';
    let opEpoch = 0;

    function reflect(result, expectedEpoch) {
      if (!toggle.isConnected) return;
      if (expectedEpoch !== opEpoch) return;
      if (result.ok && result.workspacePath) boundWorkspacePath = result.workspacePath;
      toggle.checked = Boolean(result.enabled);
      toggle.disabled = !result.ok;
      toggle.title = result.ok ? memoryTitle() : fail(result.code);
    }
    toggle.addEventListener('change', async () => {
      if (!toggle.isConnected) return;
      if (!conversation && currentScopeSignature() !== boundScopeKey) {
        toggle.disabled = true;
        return;
      }
      const changeEpoch = ++opEpoch;
      toggle.disabled = true;
      const params = { enabled: toggle.checked, draft };
      if (boundWorkspacePath) params.expectedWorkspacePath = boundWorkspacePath;
      reflect(await request('toggle', conversation, params), changeEpoch);
      rowKey = '';
      schedule();
    });
    memoryRow.append(link, toggle);
    container.append(memoryRow);
    const readEpoch = ++opEpoch;
    request('read', conversation, { draft }).then(res => reflect(res, readEpoch));
  }

  const isTypingActive = () => {
    const ts = Number(globalThis.__AG_METER_LAST_TYPING_AT__ || 0);
    if (!ts) return false;
    const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
    return (now - ts) >= 0 && (now - ts) < 400;
  };
  const HIGH_FREQ_PLUGIN_ROOT_IDS = new Set([
    'ag-context-meter',
    'context-meter-root',
    'ag-meter-root',
    'ag-context-meter-panel',
    'ag-community-lounge-page',
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-compact-right-pane-root',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-ns-root'
  ]);
  const isHighFreqPluginNode = (node) => {
    if (!node) return false;
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    let guard = 0;
    while (cur && guard < 16) {
      if (cur.nodeType === 1) {
        const id = cur.id;
        if (id && (
          HIGH_FREQ_PLUGIN_ROOT_IDS.has(id) ||
          id.startsWith('ag-sidebar-account-') ||
          id.startsWith('ag-sidebar-quota-') ||
          id.startsWith('ag-cm-host-')
        )) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
          if (cur.getAttribute('data-ag-plugin-i18n') === 'true') return true;
          if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
          if (cur.getAttribute('data-ag-code-collapse-bar') === 'true') return true;
          if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
          if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
          if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
        }
      }
      cur = cur.parentElement || cur.parentNode;
      guard += 1;
    }
    return false;
  };
  const CHAT_CONTAINER_TESTIDS = new Set([
    'conversation-view',
    'message-list',
    'agent-response',
    'user-message',
    'user-input-step',
    'cascade-message',
    'assistant-message',
    'autoscroll-viewport'
  ]);
  const getPerfNowMs = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  );
  const pruneDisconnectedConvViews = () => {
    let pruned = false;
    for (const view of cachedConvViews) {
      if (!view || view.isConnected === false) {
        cachedConvViews.delete(view);
        pruned = true;
      }
    }
    return pruned;
  };
  const refreshCachedConvViews = (force = false) => {
    const pruned = pruneDisconnectedConvViews();
    const now = getPerfNowMs();
    if (force || pruned || cachedConvViews.size === 0 || (now - cachedConvViewsScanAt) >= 400) {
      cachedConvViewsScanAt = now;
      try {
        if (typeof document.querySelectorAll === 'function') {
          const list = document.querySelectorAll('[data-testid="conversation-view"]') || [];
          for (const view of list) {
            if (view && view.isConnected !== false) cachedConvViews.add(view);
          }
        } else if (typeof document.querySelector === 'function') {
          const one = document.querySelector('[data-testid="conversation-view"]');
          if (one && one.isConnected !== false) cachedConvViews.add(one);
        }
      } catch { }
    }
    return cachedConvViews;
  };
  const isSelectorTriggerOrSettingsFast = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.id === 'agent-permissions' || el.id === 'ag-ws-memory-setting') return true;
    const directTid = el.getAttribute?.('data-testid');
    if (directTid === 'settings-sidebar' || directTid === 'project-selector-trigger' || directTid === 'location-selector-trigger') {
      return true;
    }
    const parent = el.parentElement;
    if (parent && parent.nodeType === 1) {
      const parentTid = parent.getAttribute?.('data-testid');
      if (parentTid === 'project-selector-trigger' || parentTid === 'location-selector-trigger') {
        return true;
      }
    }
    return false;
  };
  const isInConversationViewFast = (node) => {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    if (!el || el.nodeType !== 1) return false;
    if (isSelectorTriggerOrSettingsFast(el)) return false;
    const directTid = el.getAttribute?.('data-testid');
    if (directTid && CHAT_CONTAINER_TESTIDS.has(directTid)) {
      if (directTid === 'conversation-view' && el.isConnected !== false) cachedConvViews.add(el);
      return true;
    }
    for (const view of cachedConvViews) {
      if (!view || view.isConnected === false) {
        cachedConvViews.delete(view);
        continue;
      }
      if (el === view || view.contains?.(el)) return true;
    }
    let cur = el.parentElement;
    for (let step = 0; step < CONV_VIEW_ANCESTOR_MAX_DEPTH && cur && cur.nodeType === 1; step += 1) {
      if (cur === document.body || cur === document.documentElement) return false;
      if (isSelectorTriggerOrSettingsFast(cur)) return false;
      const tid = cur.getAttribute?.('data-testid');
      if (tid === 'conversation-view') {
        if (cur.isConnected !== false) cachedConvViews.add(cur);
        return true;
      }
      if (tid && CHAT_CONTAINER_TESTIDS.has(tid)) return true;
      cur = cur.parentElement;
    }
    return false;
  };
  const isChatContainerNodeFast = (node) => {
    if (!node || node.nodeType !== 1) return false;
    const tid = node.getAttribute?.('data-testid');
    if (tid && CHAT_CONTAINER_TESTIDS.has(tid)) {
      if (tid === 'conversation-view' && node.isConnected !== false) cachedConvViews.add(node);
      return true;
    }
    return false;
  };
  const watchedSettingsAndSelectors = '#agent-permissions,[data-testid="project-selector-trigger"],[data-testid="location-selector-trigger"]';
  const isRelevantSettingOrModalNode = (n, watchModalOrRow) => {
    if (!n || n.nodeType !== 1) return false;
    if (n === modal || n === row) return true;
    if (n.id === 'agent-permissions' || n.id === 'ag-ws-memory-setting') return true;
    const tid = n.getAttribute?.('data-testid');
    if (tid === 'settings-sidebar' || tid === 'project-selector-trigger' || tid === 'location-selector-trigger') return true;
    if (watchModalOrRow && tid === 'conversation-view' && n.hasAttribute?.('data-cascade-id')) return true;
    if (isHighFreqPluginNode(n) || isChatContainerNodeFast(n)) return false;
    if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) return false;
    if (n.matches?.(watchedSettingsAndSelectors)) return true;
    if (n.childElementCount > 0) {
      if (n.querySelector?.(watchedSettingsAndSelectors)) return true;
      if (watchModalOrRow && n.querySelector?.('[data-testid="conversation-view"][data-cascade-id]')) return true;
    }
    return false;
  };
  const observer = new MutationObserver(records => {
    if (disposed || frame || !records || records.length === 0) return;
    const activeEl = document.activeElement;
    const activeEditable = activeEl && activeEl.nodeType === 1 && (activeEl.isContentEditable === true || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') ? activeEl : null;
    const typing = isTypingActive();
    const watchModalOrRow = Boolean(modal || row?.isConnected);
    if (typing && !watchModalOrRow) return;

    pruneDisconnectedConvViews();
    let shouldSchedule = false;
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const target = r && r.target;
      if (!target) continue;

      if (r.type === 'attributes') {
        if (target.nodeType !== 1) continue;
        if (r.attributeName === 'data-cascade-id') {
          if (watchModalOrRow && !isHighFreqPluginNode(target)) {
            shouldSchedule = true;
            break;
          }
          continue;
        }
        if (r.attributeName === 'aria-label') {
          const tid = target.getAttribute?.('data-testid');
          if (tid === 'project-selector-trigger' || tid === 'location-selector-trigger') {
            shouldSchedule = true;
            break;
          }
        }
        continue;
      }

      if (r.type === 'childList') {
        if (isInConversationViewFast(target)) continue;
        if (isHighFreqPluginNode(target)) continue;
        if (activeEditable && (target === activeEditable || activeEditable.contains?.(target))) continue;

        const added = r.addedNodes;
        const removed = r.removedNodes;
        const addedLen = added ? added.length : 0;
        const removedLen = removed ? removed.length : 0;
        if (addedLen > 0 || removedLen > 0) {
          let allOwnOrChat = true;
          for (let a = 0; a < addedLen; a++) {
            const n = added[a];
            if (!isHighFreqPluginNode(n) && !isChatContainerNodeFast(n)) { allOwnOrChat = false; break; }
          }
          if (allOwnOrChat) {
            for (let d = 0; d < removedLen; d++) {
              const n = removed[d];
              if (!isHighFreqPluginNode(n) && !isChatContainerNodeFast(n)) { allOwnOrChat = false; break; }
            }
          }
          if (allOwnOrChat) {
            if (watchModalOrRow) {
              for (let a = 0; a < addedLen; a++) {
                const n = added[a];
                if (n && n.nodeType === 1 && n.getAttribute?.('data-testid') === 'conversation-view' && n.hasAttribute?.('data-cascade-id')) {
                  shouldSchedule = true;
                  break;
                }
              }
            }
            if (shouldSchedule) break;
            continue;
          }
        }

        if (target.nodeType === 1 && (
          target.id === 'agent-permissions'
          || target.closest?.(watchedSettingsAndSelectors)
          || (watchModalOrRow && (
            target === modal
            || target === row
            || target === row?.parentElement
            || target.getAttribute?.('data-testid') === 'settings-sidebar'
          ))
        )) {
          shouldSchedule = true;
          break;
        }
        for (let j = 0; j < addedLen; j++) {
          if (isRelevantSettingOrModalNode(added[j], watchModalOrRow)) {
            shouldSchedule = true;
            break;
          }
        }
        if (shouldSchedule) break;
        if (watchModalOrRow) {
          for (let k = 0; k < removedLen; k++) {
            if (isRelevantSettingOrModalNode(removed[k], true)) {
              shouldSchedule = true;
              break;
            }
          }
        }
        if (shouldSchedule) break;
      }
    }
    if (shouldSchedule) {
      schedule();
    }
  });
  document.addEventListener('ag-conversation-environment', mountEnvironment);
  refreshCachedConvViews(true);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label', 'data-cascade-id'] });

  document.getElementById(PROJECT_MEMORY_STYLE_ID)?.remove();
  const style = el('style');
  style.id = PROJECT_MEMORY_STYLE_ID;
  style.textContent = projectMemoryCss;
  document.head.append(style);
  syncSetting();

  if (!isPluginMode()) {
    Promise.resolve(deps.request({ action: 'standalone-status' }))
      .then(res => {
        if (!disposed && res?.ok && res.supported !== false) {
          globalThis.__AG_METER_STANDALONE_MEMORY_ENABLED__ = Boolean(res.enabled);
        }
      })
      .catch(() => { });
  }

  function setLang() {
    if (disposed) return;
    syncSetting();
    try { refreshModalLang?.(); } catch { }
  }

  return {
    schedule,
    sync: syncSetting,
    setLang,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      frame = 0;
      observer.disconnect();
      document.removeEventListener('ag-conversation-environment', mountEnvironment);
      document.removeEventListener('focusin', trackPaneFocus, true);
      document.removeEventListener('pointerdown', trackPaneFocus, true);
      closeMemory({ restoreFocus: false });
      row?.remove();
      row = null;
      rowKey = '';
      cachedConvViews.clear();
      cachedConvViewsScanAt = 0;
      lastFocusedPaneEl = null;
      refreshModalLang = null;
      style.remove();
    }
  };
}

const projectMemoryCss = `
.ag-ws-memory{box-sizing:border-box;container-type:inline-size;container-name:ag-ws-memory;color:var(--foreground,CanvasText);background:var(--background,Canvas);border:1px solid var(--border,#8884);font:inherit;position:fixed;inset:0;margin:auto;padding:20px;border-radius:15px;width:min(1040px,94vw);height:min(640px,85dvh);box-shadow:0 12px 45px #0003}
.ag-ws-memory::backdrop{background:#0005}
.ag-ws-memory .ag-ws-line,.ag-ws-memory .ag-ws-tabs,.ag-ws-memory-setting .ag-ws-tabs{display:flex;align-items:center;gap:6px}
.ag-ws-memory .ag-ws-line{justify-content:space-between}
.ag-ws-memory .ag-ws-heading,.ag-ws-memory-setting .ag-ws-heading{font-size:inherit;font-weight:450;line-height:1.45;margin:0}
.ag-ws-memory .ag-ws-button,.ag-ws-memory .ag-ws-note,.ag-ws-memory-setting .ag-ws-button{font:inherit;cursor:pointer;text-align:start;padding:4px 8px;border-radius:7px;transform:translate3d(0,0,0);transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease,transform 110ms cubic-bezier(.22,1,.36,1)}
.ag-ws-memory .ag-ws-button:active:not(:disabled),.ag-ws-memory .ag-ws-note:active:not(:disabled),.ag-ws-memory-setting .ag-ws-button:active:not(:disabled){transform:translate3d(0,0,0) scale(.97)}
.ag-ws-check{appearance:none;display:inline-block;flex:none;width:36px;height:22px;border-radius:20px;cursor:pointer;background:var(--muted-foreground,#888);position:relative;transition:background-color 140ms ease}
.ag-ws-check::after{content:'';position:absolute;inset-block-start:3px;inset-inline-start:3px;width:16px;height:16px;border-radius:50%;background:white;transform:translate3d(0,0,0);transition:transform 150ms cubic-bezier(.22,1,.36,1)}
.ag-ws-check:checked{background:#3278de}
.ag-ws-check:checked::after{transform:translate3d(14px,0,0)}
[dir="rtl"] .ag-ws-check:checked::after{transform:translate3d(-14px,0,0)}
.ag-ws-check:disabled{opacity:.45;cursor:default}
.ag-ws-memory-body{display:grid;min-height:0;box-sizing:border-box;grid-template-columns:minmax(145px,32%) minmax(0,1fr);gap:18px;height:calc(100% - 38px);padding-top:16px}
.ag-ws-memory-empty{grid-column:1 / -1;display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.ag-ws-notes,.ag-ws-detail{overflow:auto;min-width:0}
.ag-ws-notes{display:flex;flex-direction:column;align-items:stretch;gap:5px;border-inline-end:1px solid var(--border,#8884);padding-inline-end:12px}
.ag-ws-spacer{flex:1}
.ag-ws-note{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ag-ws-note-day{margin:12px 6px 2px;font-size:12px;color:var(--muted-foreground,GrayText);font-weight:450}
.ag-ws-notes .ag-ws-note{flex:none;padding:7px 9px;border:0;background:transparent;color:inherit}
.ag-ws-note[aria-pressed=true],.ag-ws-note:hover{background:var(--secondary,#8882)}
.ag-ws-detail{display:flex;flex-direction:column;gap:8px}
.ag-ws-detail h3{overflow-wrap:anywhere}
.ag-ws-note-path{color:var(--muted-foreground,GrayText);font-size:12px;overflow-wrap:anywhere;user-select:text}
.ag-ws-note-body{overflow:auto;overflow-wrap:anywhere;border:1px solid var(--border,#8884);border-radius:12px;padding:12px 14px;min-height:40px;line-height:1.55}
.ag-ws-note-body :is(p,h4,ul){margin:.4em 0}
.ag-ws-note-body ul{list-style:disc;padding-inline-start:20px}
.ag-ws-edit{display:block;width:100%;flex:1;box-sizing:border-box;resize:vertical;min-height:120px;padding:8px;border:1px solid var(--border,#8885);border-radius:8px;color:inherit;background:transparent}
.ag-ws-memory .ag-ws-error{color:#c84942}
.ag-ws-memory .ag-ws-muted,.ag-ws-memory-setting .ag-ws-muted{color:var(--muted-foreground,GrayText)}
.ag-ws-memory-notice{display:block;font-size:12px;line-height:1.45;margin:2px 0;overflow-wrap:anywhere}
.ag-ws-memory-setting{display:flex;align-items:center;justify-content:space-between;gap:12px;isolation:isolate;position:relative;padding:14px 16px;border-bottom:1px solid var(--border,#8883);outline:none}
.ag-ws-memory-setting p{font-size:13px;margin:3px 0}
.ag-ws-memory-setting small{display:block}
@container ag-ws-memory (max-width:560px){.ag-ws-memory-body{grid-template-columns:1fr;grid-template-rows:minmax(110px,35%) 1fr}.ag-ws-notes{border-inline-end:0;padding-inline-end:0;border-bottom:1px solid var(--border,#8884);padding-bottom:10px}}
@media(max-width:600px){.ag-ws-memory-body{grid-template-columns:1fr;grid-template-rows:minmax(110px,35%) 1fr}.ag-ws-notes{border-inline-end:0;padding-inline-end:0;border-bottom:1px solid var(--border,#8884);padding-bottom:10px}}
@media(prefers-reduced-motion:reduce){.ag-ws-check,.ag-ws-check::after,.ag-ws-memory .ag-ws-button,.ag-ws-memory .ag-ws-note,.ag-ws-memory-setting .ag-ws-button{transition:none}.ag-ws-memory .ag-ws-button:active:not(:disabled),.ag-ws-memory .ag-ws-note:active:not(:disabled),.ag-ws-memory-setting .ag-ws-button:active:not(:disabled){transform:none}}`;
