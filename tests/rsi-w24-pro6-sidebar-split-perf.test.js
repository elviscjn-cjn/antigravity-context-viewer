'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin');
const AGSidebarStatus = require('../src/renderer/sidebar-status');
const AGSidebarRecent = require('../src/renderer/sidebar-recent');

function createDomHarness(initialUrl = 'https://app.local/c/conv-only') {
  const winListeners = new Map();
  const docListeners = new Map();
  const dispatchedWinEvents = [];
  const pushStateCalls = [];
  let getComputedStyleCalls = 0;
  let docQsaCalls = [];
  let scopedQsaCalls = [];
  let nextRafId = 1;
  let nextTimerId = 1;

  function makeClassList(el) {
    const getSet = () => new Set(String(el.className || '').split(/\s+/).filter(Boolean));
    const save = (set) => { el.className = Array.from(set).join(' '); };
    return {
      add(...cls) { const s = getSet(); cls.forEach((c) => c && s.add(c)); save(s); },
      remove(...cls) { const s = getSet(); cls.forEach((c) => s.delete(c)); save(s); },
      contains(c) { return getSet().has(c); },
      toggle(c, force) {
        const s = getSet();
        const next = force === undefined ? !s.has(c) : Boolean(force);
        if (next) s.add(c); else s.delete(c);
        save(s);
        return next;
      }
    };
  }

  function matchSingleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const raw = String(sel || '').trim();
    if (!raw) return false;
    let rest = raw;
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[1].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
      rest = rest.replace(idTok, '');
    }
    const attrRe = /\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const k = m[1].trim();
      const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
      const actual = el.getAttribute(k);
      if (val === undefined) {
        if (actual === null) return false;
      } else if (actual !== val) {
        return false;
      }
    }
    rest = rest.replace(attrRe, '');
    const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const c of clsMatches) {
      if (!el.classList.contains(c.slice(1))) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingleSelector(el, tokens[0])) return true;
      } else if (tokens.length >= 2) {
        if (!matchSingleSelector(el, tokens[tokens.length - 1])) continue;
        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingleSelector(cur, tokens[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  let doc;

  function createEl(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      disabled: false,
      style: {},
      dataset: {},
      parentElement: null,
      get parentNode() { return this.parentElement; },
      get children() { return children; },
      get childNodes() { return children; },
      get childElementCount() { return children.length; },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get lastChild() { return children[children.length - 1] || null; },
      get nextSibling() {
        if (!this.parentElement) return null;
        const arr = this.parentElement.children;
        const idx = arr.indexOf(this);
        return idx >= 0 ? (arr[idx + 1] || null) : null;
      },
      get previousSibling() {
        if (!this.parentElement) return null;
        const arr = this.parentElement.children;
        const idx = arr.indexOf(this);
        return idx > 0 ? arr[idx - 1] : null;
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      _text: '',
      get textContent() {
        if (children.length === 0) return this._text;
        return this._text + children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        this._text = String(v ?? '');
        for (const c of children) c.parentElement = null;
        children.length = 0;
      },
      set innerHTML(v) {
        this._innerHTML = String(v ?? '');
        if (!v) {
          for (const c of children) c.parentElement = null;
          children.length = 0;
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        if (key === 'id') this.id = val;
        if (key === 'class') this.className = val;
        attrs.set(key, val);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'id' && this.id) return this.id;
        if (key === 'class' && this.className) return this.className;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        return this.getAttribute(k) !== null;
      },
      removeAttribute(k) {
        const key = String(k);
        if (key === 'id') this.id = '';
        if (key === 'class') this.className = '';
        attrs.delete(key);
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
      },
      replaceChildren(...nodes) {
        for (const c of children) c.parentElement = null;
        children.length = 0;
        for (const n of nodes) this.appendChild(n);
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesSelector(this, sel);
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        if (this !== doc.documentElement) {
          scopedQsaCalls.push({ root: this, selector: String(sel || '') });
        }
        const out = [];
        const walk = (node) => {
          for (const c of node.children) {
            if (matchesSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) {
        const out = this.querySelectorAll(sel);
        return out[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const evt = { target: this, currentTarget: this, preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }, ...ev };
        for (const fn of Array.from(listeners.get(evt.type) || [])) fn(evt);
        return true;
      },
      click(extra = {}) {
        this.dispatchEvent({ type: 'click', ...extra });
      },
      getBoundingClientRect() {
        return { top: 0, left: 0, right: 240, bottom: 32, width: 240, height: 32 };
      }
    };
    el.classList = makeClassList(el);
    return el;
  }

  class MockMutationObserver {
    observe() { }
    disconnect() { }
  }

  const parsedInitial = new URL(initialUrl);
  const locationObj = {
    protocol: parsedInitial.protocol,
    origin: parsedInitial.origin,
    pathname: parsedInitial.pathname,
    search: parsedInitial.search,
    href: parsedInitial.href
  };

  function applyUrlUpdate(rawUrl) {
    const resolved = new URL(String(rawUrl || '/'), locationObj.origin);
    locationObj.pathname = resolved.pathname;
    locationObj.search = resolved.search;
    locationObj.href = resolved.href;
  }

  const win = {
    location: locationObj,
    history: {
      pushState(state, title, url) {
        pushStateCalls.push(String(url || ''));
        applyUrlUpdate(url);
      }
    },
    MutationObserver: MockMutationObserver,
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    KeyboardEvent: class MockKeyboardEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.key = init.key || '';
        this.code = init.code || '';
        this.ctrlKey = Boolean(init.ctrlKey);
        this.metaKey = Boolean(init.metaKey);
        this.altKey = Boolean(init.altKey);
        this.shiftKey = Boolean(init.shiftKey);
      }
    },
    getComputedStyle(el) {
      getComputedStyleCalls += 1;
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        overflowY: 'auto'
      };
    },
    matchMedia() {
      return { matches: false };
    },
    requestAnimationFrame() {
      return nextRafId++;
    },
    cancelAnimationFrame() { },
    setTimeout() {
      return nextTimerId++;
    },
    clearTimeout() { },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      dispatchedWinEvents.push(ev);
      for (const fn of Array.from(winListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };

  doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    createElement: createEl,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };
  win.document = doc;
  doc.documentElement = createEl('html');
  doc.head = createEl('head');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.querySelectorAll = (sel) => {
    docQsaCalls.push(String(sel || ''));
    return doc.documentElement.querySelectorAll(sel);
  };
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);

  function makeSidebarRow(sid, title) {
    const row = createEl('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sid);
    const link = createEl('a');
    link.setAttribute('href', `/c/${encodeURIComponent(sid)}`);
    let nativeLinkClicks = 0;
    link.addEventListener('click', () => { nativeLinkClicks += 1; });
    const titleSpan = createEl('span');
    titleSpan.className = 'truncate';
    titleSpan.textContent = title || sid;
    link.appendChild(titleSpan);
    row.appendChild(link);
    return { row, link, getNativeLinkClicks: () => nativeLinkClicks };
  }

  return {
    doc,
    win,
    dispatchedWinEvents,
    pushStateCalls,
    applyUrlUpdate,
    makeSidebarRow,
    resetMetrics() {
      getComputedStyleCalls = 0;
      docQsaCalls = [];
      scopedQsaCalls = [];
      dispatchedWinEvents.length = 0;
    },
    getMetrics() {
      return {
        getComputedStyleCalls,
        docQsaCalls: docQsaCalls.slice(),
        scopedQsaCalls: scopedQsaCalls.slice()
      };
    }
  };
}

test('R24-08a: 2.43.1 双栏跳过 _new 占位与 data-focused="true" 聚焦槽位回退', () => {
  const h = createDomHarness('https://app.local/c/_new');
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), '');

  h.applyUrlUpdate('/c/_new+pane-right-1');
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), 'pane-right-1');

  h.applyUrlUpdate('/c/_new+_new');
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), '');

  h.applyUrlUpdate('/c/pane-left-1+pane-right-1');
  const leftView = h.doc.createElement('div');
  leftView.setAttribute('data-testid', 'conversation-view');
  leftView.setAttribute('data-focused', 'false');
  const rightView = h.doc.createElement('div');
  rightView.setAttribute('data-testid', 'conversation-view');
  rightView.setAttribute('data-focused', 'true');
  h.doc.body.appendChild(leftView);
  h.doc.body.appendChild(rightView);

  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), 'pane-right-1');

  const navRightTarget = AGSidebarStatus.resolveSplitPaneNavigationTarget(h.win, 'pane-next', null, h.doc);
  assert.equal(navRightTarget.inSplit, true);
  assert.equal(navRightTarget.cascadeParam, 'pane-left-1+pane-next');
  assert.equal(navRightTarget.url, '/c/pane-left-1+pane-next?focused=pane-next');

  h.applyUrlUpdate('/c/pane-left-1+_new');
  leftView.setAttribute('data-focused', 'true');
  rightView.setAttribute('data-focused', 'false');
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), 'pane-left-1');
  const navPreserveNew = AGSidebarStatus.resolveSplitPaneNavigationTarget(h.win, 'pane-other', null, h.doc);
  assert.equal(navPreserveNew.cascadeParam, 'pane-other+_new');
  assert.equal(navPreserveNew.url, '/c/pane-other+_new?focused=pane-other');

  leftView.setAttribute('data-focused', 'false');
  rightView.setAttribute('data-focused', 'true');
  assert.equal(AGSidebarStatus.resolveActiveRouteSessionId(h.win, h.doc), '');
  const navFillNew = AGSidebarStatus.resolveSplitPaneNavigationTarget(h.win, 'pane-other', null, h.doc);
  assert.equal(navFillNew.cascadeParam, 'pane-left-1+pane-other');
  assert.equal(navFillNew.url, '/c/pane-left-1+pane-other?focused=pane-other');

  rightView.setAttribute('data-focused', 'false');
  const navFallbackNew = AGSidebarStatus.resolveSplitPaneNavigationTarget(h.win, 'pane-filled', null, h.doc);
  assert.equal(navFallbackNew.cascadeParam, 'pane-left-1+pane-filled');
  assert.equal(navFallbackNew.url, '/c/pane-left-1+pane-filled?focused=pane-filled');

  const hRecent = createDomHarness('https://app.local/c/rec-left+rec-right');
  const recWrap = hRecent.doc.createElement('div');
  const recSidebarList = hRecent.doc.createElement('div');
  recSidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  recWrap.appendChild(recSidebarList);
  hRecent.doc.body.appendChild(recWrap);
  const recLeftView = hRecent.doc.createElement('div');
  recLeftView.setAttribute('data-testid', 'conversation-view');
  recLeftView.setAttribute('data-focused', 'false');
  const recRightView = hRecent.doc.createElement('div');
  recRightView.setAttribute('data-testid', 'conversation-view');
  recRightView.setAttribute('data-focused', 'true');
  hRecent.doc.body.appendChild(recLeftView);
  hRecent.doc.body.appendChild(recRightView);

  const savedGlobalStatus = globalThis.AGSidebarStatus;
  globalThis.AGSidebarStatus = undefined;
  let recentCtrl = null;
  try {
    recentCtrl = AGSidebarRecent.createSidebarRecentController({
      document: hRecent.doc,
      window: hRecent.win,
      lang: 'zh-CN',
      enabled: true,
      limit: 5,
      readStatusMap: () => ({}),
      getFallbackCandidates: () => [
        { id: 'rec-left', title: 'Rec Left', lastActiveMs: 9000 },
        { id: 'rec-right', title: 'Rec Right', lastActiveMs: 8000 },
        { id: 'rec-third', title: 'Rec Third', lastActiveMs: 7000 }
      ]
    });
    recentCtrl.start();

    const rows = Array.from(hRecent.doc.querySelectorAll('[data-ag-recent-row="true"]'));
    const leftRow = rows.find((r) => r.getAttribute('data-cascade-id') === 'rec-left');
    const rightRow = rows.find((r) => r.getAttribute('data-cascade-id') === 'rec-right');
    const thirdRow = rows.find((r) => r.getAttribute('data-cascade-id') === 'rec-third');
    assert.equal(rightRow?.getAttribute('data-selected'), 'true');
    assert.equal(leftRow?.getAttribute('data-selected'), 'false');

    thirdRow.click();
    assert.equal(hRecent.win.location.pathname, '/c/rec-left+rec-third');
    assert.equal(hRecent.win.location.search, '?focused=rec-third');

    hRecent.applyUrlUpdate('/c/_new+rec-right');
    recRightView.setAttribute('data-focused', 'false');
    recentCtrl.refresh();
    const refreshedRows = Array.from(hRecent.doc.querySelectorAll('[data-ag-recent-row="true"]'));
    const activeAfterNew = refreshedRows.find((r) => r.getAttribute('data-selected') === 'true');
    assert.equal(activeAfterNew?.getAttribute('data-cascade-id'), 'rec-right');
  } finally {
    recentCtrl?.dispose();
    globalThis.AGSidebarStatus = savedGlobalStatus;
  }
});

test('R24-08b: 双栏模式下优先保留分栏路由跳转，严禁模拟点击原生单栏链接导致塌缩', () => {
  const hSplit = createDomHarness('https://app.local/c/pane-a+pane-b?focused=pane-b');
  const sidebarList = hSplit.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const rowA = hSplit.makeSidebarRow('pane-a', 'Pane A');
  const rowB = hSplit.makeSidebarRow('pane-b', 'Pane B');
  const rowC = hSplit.makeSidebarRow('pane-c', 'Pane C');
  sidebarList.appendChild(rowA.row);
  sidebarList.appendChild(rowB.row);
  sidebarList.appendChild(rowC.row);
  hSplit.doc.body.appendChild(sidebarList);

  const routerCalls = [];
  const fakeRouter = {
    state: {
      location: {
        pathname: '/c/pane-a+pane-b',
        search: { focused: 'pane-b' }
      }
    },
    navigate(opts) {
      routerCalls.push(opts);
      return Promise.resolve();
    }
  };

  assert.equal(AGSidebarStatus.navigateToConversation(hSplit.doc, hSplit.win, 'pane-c', { router: fakeRouter }), true);
  assert.equal(rowC.getNativeLinkClicks(), 0);
  assert.equal(routerCalls.length, 1);
  assert.equal(routerCalls[0].params.cascadeId, 'pane-a+pane-c');
  assert.deepEqual(routerCalls[0].search({ focused: 'pane-b' }), { focused: 'pane-c' });

  assert.equal(AGSidebarStatus.navigateToConversation(hSplit.doc, hSplit.win, 'pane-c', null), true);
  assert.equal(rowC.getNativeLinkClicks(), 0);
  assert.equal(hSplit.win.location.pathname, '/c/pane-a+pane-c');
  assert.equal(hSplit.win.location.search, '?focused=pane-c');

  hSplit.applyUrlUpdate('/c/pane-a+_new?focused=pane-a');
  assert.equal(AGSidebarStatus.navigateToConversation(hSplit.doc, hSplit.win, 'pane-b', null), true);
  assert.equal(rowB.getNativeLinkClicks(), 0);
  assert.equal(hSplit.win.location.pathname, '/c/pane-b+_new');
  assert.equal(hSplit.win.location.search, '?focused=pane-b');

  hSplit.applyUrlUpdate('/c/pane-a');
  assert.equal(AGSidebarStatus.navigateToConversation(hSplit.doc, hSplit.win, 'pane-c', null), true);
  assert.equal(rowC.getNativeLinkClicks(), 1);

  const hRecent = createDomHarness('https://app.local/c/pane-a+pane-b?focused=pane-b');
  const recWrap = hRecent.doc.createElement('div');
  const recList = hRecent.doc.createElement('div');
  recList.setAttribute('data-testid', 'conversation-list-sidebar');
  const recNativeC = hRecent.makeSidebarRow('pane-c', 'Pane C');
  recList.appendChild(recNativeC.row);
  recWrap.appendChild(recList);
  hRecent.doc.body.appendChild(recWrap);

  const savedGlobalStatus = globalThis.AGSidebarStatus;
  globalThis.AGSidebarStatus = undefined;
  let recentCtrl = null;
  try {
    recentCtrl = AGSidebarRecent.createSidebarRecentController({
      document: hRecent.doc,
      window: hRecent.win,
      lang: 'zh-CN',
      enabled: true,
      limit: 5,
      readStatusMap: () => ({}),
      getFallbackCandidates: () => [
        { id: 'pane-c', title: 'Pane C', lastActiveMs: 9000 },
        { id: 'pane-b', title: 'Pane B', lastActiveMs: 8000 }
      ]
    });
    recentCtrl.start();
    const recentRowC = Array.from(hRecent.doc.querySelectorAll('[data-ag-recent-row="true"]'))
      .find((r) => r.getAttribute('data-cascade-id') === 'pane-c');
    assert.ok(recentRowC);
    recentRowC.click();
    assert.equal(recNativeC.getNativeLinkClicks(), 0);
    assert.equal(hRecent.win.location.pathname, '/c/pane-a+pane-c');
    assert.equal(hRecent.win.location.search, '?focused=pane-c');
  } finally {
    recentCtrl?.dispose();
    globalThis.AGSidebarStatus = savedGlobalStatus;
  }
});

test('R24-08c: 修饰键松键与失焦徽标治愈严格收敛左侧边栏容器、跨模块零重复扫描且对无关节点零 getComputedStyle', (t) => {
  const h = createDomHarness('https://app.local/c/conv-a');
  const sidebarWrap = h.doc.createElement('aside');
  sidebarWrap.setAttribute('data-testid', 'left-sidebar');
  const sidebarList = h.doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarWrap.appendChild(sidebarList);
  h.doc.body.appendChild(sidebarWrap);

  const nonShortcutTextNode = h.doc.createElement('span');
  nonShortcutTextNode.className = 'agy-shortcut-keycap';
  nonShortcutTextNode.textContent = 'Copied to clipboard';
  sidebarList.appendChild(nonShortcutTextNode);

  const emptyKeycapNode = h.doc.createElement('span');
  emptyKeycapNode.className = 'agy-shortcut-keycap';
  emptyKeycapNode.textContent = '';
  sidebarList.appendChild(emptyKeycapNode);

  const relativeTimeKeycap = h.doc.createElement('span');
  relativeTimeKeycap.className = 'agy-row-shortcut-badge';
  relativeTimeKeycap.textContent = '12m ago';
  sidebarList.appendChild(relativeTimeKeycap);

  const hiddenBadge = h.doc.createElement('span');
  hiddenBadge.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  hiddenBadge.className = 'agy-row-shortcut-badge';
  hiddenBadge.textContent = 'Ctrl+1';
  hiddenBadge.hidden = true;
  sidebarList.appendChild(hiddenBadge);

  const displayNoneBadge = h.doc.createElement('span');
  displayNoneBadge.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  displayNoneBadge.textContent = 'Ctrl+2';
  displayNoneBadge.style.display = 'none';
  sidebarList.appendChild(displayNoneBadge);

  const mainEditor = h.doc.createElement('main');
  for (const label of ['Ctrl+C', 'Ctrl+V', 'Cmd+K', '1', 'Alt+1']) {
    const outsideBadge = h.doc.createElement('span');
    outsideBadge.className = 'agy-shortcut-keycap';
    outsideBadge.textContent = label;
    mainEditor.appendChild(outsideBadge);
  }
  h.doc.body.appendChild(mainEditor);

  h.win.AGSidebarQuickPin = AGSidebarQuickPin;
  const qpCtrl = AGSidebarQuickPin.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  const stCtrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN',
    iconEnabled: true,
    filterBarEnabled: false,
    readStatusMap: () => ({})
  });
  qpCtrl.start();
  stCtrl.start();
  t.after(() => {
    stCtrl.dispose();
    qpCtrl.dispose();
  });

  h.resetMetrics();

  const ctrlReleaseEv = { type: 'keyup', key: 'Control', code: 'ControlLeft', ctrlKey: false, metaKey: false };
  h.win.dispatchEvent(ctrlReleaseEv);
  const mAfterCtrl = h.getMetrics();
  assert.equal(mAfterCtrl.getComputedStyleCalls, 0);
  assert.equal(
    mAfterCtrl.docQsaCalls.filter((s) => s.includes('shortcut-badge') || s.includes('shortcut-keycap')).length,
    0
  );
  assert.equal(
    mAfterCtrl.scopedQsaCalls.filter((c) => c.root === sidebarWrap && c.selector.includes('shortcut-badge')).length,
    1
  );
  assert.equal(
    h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft' && e !== ctrlReleaseEv).length,
    0
  );

  const blurEv = { type: 'blur' };
  h.resetMetrics();
  h.win.dispatchEvent(blurEv);
  const mAfterBlur = h.getMetrics();
  assert.equal(mAfterBlur.getComputedStyleCalls, 0);
  assert.equal(
    mAfterBlur.docQsaCalls.filter((s) => s.includes('shortcut-badge') || s.includes('shortcut-keycap')).length,
    0
  );
  assert.equal(
    mAfterBlur.scopedQsaCalls.filter((c) => c.root === sidebarWrap && c.selector.includes('shortcut-badge')).length,
    1
  );

  const stuckBadge = h.doc.createElement('span');
  stuckBadge.setAttribute('data-testid', 'sidebar-row-shortcut-badge');
  stuckBadge.className = 'agy-row-shortcut-badge';
  stuckBadge.textContent = 'Ctrl+1';
  sidebarList.appendChild(stuckBadge);

  const healState = h.win.__AG_SHORTCUT_HEAL_STATE__;
  if (healState) {
    healState.lastScanAt = 0;
    healState.lastHealAt = 0;
  }

  h.resetMetrics();
  const realReleaseEv = { type: 'keyup', key: 'Control', code: 'ControlRight', ctrlKey: false, metaKey: false };
  h.win.dispatchEvent(realReleaseEv);
  const mAfterHeal = h.getMetrics();
  assert.equal(
    mAfterHeal.docQsaCalls.filter((s) => s.includes('shortcut-badge') || s.includes('shortcut-keycap')).length,
    0
  );
  assert.equal(
    mAfterHeal.scopedQsaCalls.filter((c) => c.root === sidebarWrap && c.selector.includes('shortcut-badge')).length,
    1
  );
  assert.equal(mAfterHeal.getComputedStyleCalls, 1);
  assert.equal(
    h.dispatchedWinEvents.filter((e) => e.type === 'keyup' && e.code === 'ControlLeft').length,
    1
  );
});
