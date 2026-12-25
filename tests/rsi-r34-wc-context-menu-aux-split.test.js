'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGContextMenuHub = require('../src/renderer/context-menu-hub');
const AGAuxQuickSwitch = require('../src/renderer/aux-quick-switch');

function createR34MockDom(initialWinCoords = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  let activeElement = null;

  function matchesSelector(el, selector) {
    const raw = String(selector || '').trim();
    if (!raw || !el || el.nodeType !== 1) return false;
    if (raw.includes(',')) {
      return raw.split(',').some((part) => matchesSelector(el, part));
    }
    if (raw.includes(' ')) {
      const parts = raw.split(/\s+/).filter(Boolean);
      let cur = el;
      if (!matchesSelector(cur, parts[parts.length - 1])) return false;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        cur = cur.parentElement;
        while (cur && !matchesSelector(cur, parts[i])) {
          cur = cur.parentElement;
        }
        if (!cur) return false;
      }
      return true;
    }
    let rest = raw;
    const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const idMatch = rest.match(/^#([a-zA-Z0-9_:-]+)/);
        if (!idMatch || el.id !== idMatch[1]) return false;
        rest = rest.slice(idMatch[0].length);
        continue;
      }
      if (rest.startsWith('.')) {
        const clsMatch = rest.match(/^\.([a-zA-Z0-9_:-]+)/);
        if (!clsMatch) return false;
        const classes = String(el.className || '').split(/\s+/).filter(Boolean);
        if (!classes.includes(clsMatch[1])) return false;
        rest = rest.slice(clsMatch[0].length);
        continue;
      }
      if (rest.startsWith('[')) {
        const attrMatch = rest.match(/^\[([^=\]^$*~|]+)(?:([*^$]?=)"([^"]*)")?\]/);
        if (!attrMatch) return false;
        const val = el.getAttribute(attrMatch[1]);
        const op = attrMatch[2];
        const expected = attrMatch[3];
        if (!op) {
          if (val === null) return false;
        } else {
          if (val === null) return false;
          if (op === '=' && val !== expected) return false;
          if (op === '^=' && !val.startsWith(expected)) return false;
          if (op === '*=' && !val.includes(expected)) return false;
          if (op === '$=' && !val.endsWith(expected)) return false;
        }
        rest = rest.slice(attrMatch[0].length);
        continue;
      }
      return false;
    }
    return true;
  }

  function makeEl(tag = 'div', initialAttrs = {}) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    let innerHtmlValue = '';

    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      title: '',
      type: '',
      value: '',
      textContent: '',
      hidden: false,
      disabled: false,
      isConnected: true,
      parentElement: null,
      children,
      shadowRoot: null,
      focusCount: 0,
      style: {
        cssText: '',
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; },
        getPropertyValue(k) { return this[k] || ''; }
      },
      classList: {
        contains(c) {
          return String(el.className || '').split(/\s+/).filter(Boolean).includes(c);
        },
        add(...cs) {
          const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cs) set.add(c);
          el.setAttribute('class', Array.from(set).join(' '));
        },
        remove(...cs) {
          const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cs) set.delete(c);
          el.setAttribute('class', Array.from(set).join(' '));
        }
      },
      get childElementCount() {
        return children.length;
      },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get previousElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? (el.parentElement.children[idx - 1] || null) : null;
      },
      get innerHTML() {
        return innerHtmlValue;
      },
      set innerHTML(v) {
        innerHtmlValue = String(v || '');
        children.length = 0;
        if (innerHtmlValue.includes('ag-cm-item-label')) {
          const iconSpan = makeEl('span', { class: 'ag-cm-item-icon' });
          const labelSpan = makeEl('span', { class: 'ag-cm-item-label' });
          el.appendChild(iconSpan);
          el.appendChild(labelSpan);
        }
      },
      setAttribute(k, v) {
        const s = String(v);
        attrs.set(k, s);
        if (k === 'id') el.id = s;
        if (k === 'class') el.className = s;
        if (k === 'title') el.title = s;
      },
      getAttribute(k) {
        if (k === 'id') return el.id || (attrs.has('id') ? attrs.get('id') : null);
        if (k === 'class') return el.className || (attrs.has('class') ? attrs.get('class') : null);
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) {
        return el.getAttribute(k) !== null;
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'id') el.id = '';
        if (k === 'class') el.className = '';
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) {
          const prevIdx = child.parentElement.children.indexOf(child);
          if (prevIdx >= 0) child.parentElement.children.splice(prevIdx, 1);
        }
        child.parentElement = el;
        markSubtreeConnected(child, el.isConnected);
        children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) {
          const prevIdx = child.parentElement.children.indexOf(child);
          if (prevIdx >= 0) child.parentElement.children.splice(prevIdx, 1);
        }
        child.parentElement = el;
        markSubtreeConnected(child, el.isConnected);
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      after(node) {
        if (!el.parentElement || !node) return;
        const next = el.nextSibling;
        if (next) el.parentElement.insertBefore(node, next);
        else el.parentElement.appendChild(node);
      },
      remove() {
        markSubtreeConnected(el, false);
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        }
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesSelector(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      attachShadow() {
        const sr = makeEl('#shadow-root');
        sr.nodeType = 11;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      focus() {
        el.focusCount += 1;
        activeElement = el;
        let p = el.parentElement;
        while (p) {
          if (p.nodeType === 11) p.activeElement = el;
          p = p.parentElement;
        }
      },
      getBoundingClientRect() {
        return { left: 24, top: 24, right: 204, bottom: 56, width: 180, height: 32 };
      },
      addEventListener(type, fn, capture = false) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, capture: Boolean(capture) });
      },
      removeEventListener(type, fn, capture = false) {
        const list = listeners.get(type);
        if (!list) return;
        const cap = Boolean(capture);
        const idx = list.findIndex((entry) => entry.fn === fn && entry.capture === cap);
        if (idx >= 0) list.splice(idx, 1);
      },
      getListeners(type) {
        return listeners.get(type) || [];
      },
      dispatchEvent(rawEv) {
        const ev = typeof rawEv === 'string' ? { type: rawEv } : { ...rawEv };
        const pathChain = [];
        let cur = el;
        while (cur) {
          pathChain.push(cur);
          cur = cur.parentElement;
        }
        let defaultPrevented = Boolean(ev.defaultPrevented);
        let propagationStopped = false;
        let immediateStopped = false;
        const eventObj = {
          ...ev,
          target: ev.target || el,
          currentTarget: null,
          button: ev.button ?? 0,
          get defaultPrevented() { return defaultPrevented; },
          preventDefault() { defaultPrevented = true; },
          stopPropagation() { propagationStopped = true; },
          stopImmediatePropagation() { propagationStopped = true; immediateStopped = true; },
          composedPath() {
            return [...pathChain, doc, win];
          }
        };

        const docCaptures = (docListeners.get(eventObj.type) || []).filter((e) => e.capture);
        if (el.isConnected) {
          eventObj.currentTarget = doc;
          for (const entry of [...docCaptures]) {
            entry.fn(eventObj);
            if (immediateStopped) break;
          }
        }
        if (!propagationStopped) {
          for (let i = pathChain.length - 1; i >= 1; i -= 1) {
            const ancestor = pathChain[i];
            eventObj.currentTarget = ancestor;
            for (const entry of [...ancestor.getListeners(eventObj.type).filter((e) => e.capture)]) {
              entry.fn(eventObj);
              if (immediateStopped) break;
            }
            if (propagationStopped) break;
          }
        }
        if (!propagationStopped) {
          eventObj.currentTarget = el;
          for (const entry of [...el.getListeners(eventObj.type)]) {
            entry.fn(eventObj);
            if (immediateStopped) break;
          }
        }
        if (!propagationStopped && eventObj.bubbles !== false) {
          for (let i = 1; i < pathChain.length; i += 1) {
            const ancestor = pathChain[i];
            eventObj.currentTarget = ancestor;
            for (const entry of [...ancestor.getListeners(eventObj.type).filter((e) => !e.capture)]) {
              entry.fn(eventObj);
              if (immediateStopped) break;
            }
            if (propagationStopped) break;
          }
        }
        if (!propagationStopped && el.isConnected && eventObj.bubbles !== false) {
          const docBubbles = (docListeners.get(eventObj.type) || []).filter((e) => !e.capture);
          eventObj.currentTarget = doc;
          for (const entry of [...docBubbles]) {
            entry.fn(eventObj);
            if (immediateStopped) break;
          }
        }
        return eventObj;
      },
      click() {
        return el.dispatchEvent({ type: 'click', button: 0, bubbles: true });
      }
    };

    for (const [k, v] of Object.entries(initialAttrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  function markSubtreeConnected(node, connected) {
    if (!node) return;
    node.isConnected = Boolean(connected);
    for (const ch of node.children || []) {
      markSubtreeConnected(ch, connected);
    }
  }

  const documentElement = makeEl('html');
  const head = makeEl('head');
  const body = makeEl('body');
  documentElement.append(head, body);

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
    }
    observe() {
      this.connected = true;
      activeMutationObservers.add(this);
    }
    disconnect() {
      this.connected = false;
      activeMutationObservers.delete(this);
    }
    trigger(records = []) {
      if (this.connected) this.cb(records);
    }
  }

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
    }
    observe() {
      this.connected = true;
      activeResizeObservers.add(this);
    }
    disconnect() {
      this.connected = false;
      activeResizeObservers.delete(this);
    }
    trigger(entries = []) {
      if (this.connected) this.cb(entries);
    }
  }

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    screenX: initialWinCoords.screenX ?? 80,
    screenY: initialWinCoords.screenY ?? 60,
    MutationObserver: FakeMutationObserver,
    ResizeObserver: FakeResizeObserver,
    getComputedStyle: () => ({ position: 'relative', paddingLeft: '0px', paddingRight: '0px' }),
    addEventListener(type, fn, capture = false) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const list = winListeners.get(type);
      if (!list) return;
      const cap = Boolean(capture);
      const idx = list.findIndex((entry) => entry.fn === fn && entry.capture === cap);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(rawEv) {
      const ev = typeof rawEv === 'string' ? { type: rawEv } : { ...rawEv };
      for (const entry of [...(winListeners.get(ev.type) || [])]) {
        entry.fn(ev);
      }
      return ev;
    }
  };

  const doc = {
    nodeType: 9,
    defaultView: win,
    hidden: false,
    visibilityState: 'visible',
    documentElement,
    head,
    body,
    get activeElement() {
      return activeElement;
    },
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    getElementById(id) {
      if (!id) return null;
      return documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn, capture = false) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const list = docListeners.get(type);
      if (!list) return;
      const cap = Boolean(capture);
      const idx = list.findIndex((entry) => entry.fn === fn && entry.capture === cap);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(typeOrEv, extra = {}) {
      const base = typeof typeOrEv === 'string' ? { type: typeOrEv, ...extra } : { ...typeOrEv };
      let defaultPrevented = Boolean(base.defaultPrevented);
      let stopped = false;
      const ev = {
        ...base,
        target: base.target || body,
        button: base.button ?? 0,
        get defaultPrevented() { return defaultPrevented; },
        preventDefault() { defaultPrevented = true; },
        stopPropagation() { stopped = true; },
        composedPath() {
          if (typeof base.composedPath === 'function') return base.composedPath();
          return [base.target || body, body, documentElement, doc, win];
        }
      };
      for (const entry of [...(docListeners.get(ev.type) || [])]) {
        entry.fn(ev);
        if (stopped) break;
      }
      return ev;
    }
  };

  function countListeners() {
    let docTotal = 0;
    let winTotal = 0;
    for (const list of docListeners.values()) docTotal += list.length;
    for (const list of winListeners.values()) winTotal += list.length;
    return { doc: docTotal, win: winTotal };
  }

  function collectAllDomIds() {
    const ids = [];
    const walk = (node) => {
      if (node.nodeType === 1 && node.id) ids.push(node.id);
      for (const ch of node.children || []) walk(ch);
    };
    walk(documentElement);
    return ids;
  }

  return {
    doc,
    win,
    makeEl,
    activeMutationObservers,
    activeResizeObservers,
    countListeners,
    collectAllDomIds
  };
}

function buildDualPaneSheet(env, paneKey, opts = {}) {
  const sheet = env.makeEl('div', { class: 'agy-sheet', 'data-sheet-key': paneKey });
  const sidePanel = env.makeEl('div', {
    'data-side-panel-open': 'true',
    'data-side-panel-focus-scope': 'true'
  });
  const strip = env.makeEl('div', {
    'data-side-panel-strip': 'true',
    'data-active-tab-id': opts.activeTabId || `browser-${paneKey}`
  });
  const browserTab = env.makeEl('button', {
    'data-tab-id': opts.activeTabId || `browser-${paneKey}`
  });
  browserTab.textContent = 'Browser';

  const plusBtn = env.makeEl('button', {
    id: `plus-trigger-${paneKey}`,
    'data-testid': 'aux-panel-plus-dropdown-trigger'
  });
  plusBtn.textContent = '+';
  if (opts.plusAriaControls) {
    plusBtn.setAttribute('aria-controls', opts.plusAriaControls);
  }
  strip.append(browserTab, plusBtn);

  const body = env.makeEl('div', { 'data-side-panel-body': 'true' });
  const browserView = env.makeEl('div', { 'data-testid': `browser-pane-${paneKey}` });
  body.appendChild(browserView);

  let newTabView = null;
  if (opts.withNewTabView) {
    newTabView = env.makeEl('div', { 'data-testid': 'side-panel-new-tab-view' });
    const listWrap = env.makeEl('div');
    const hostCard = env.makeEl('button', { 'data-testid': 'new-tab-card-browser' });
    listWrap.appendChild(hostCard);
    newTabView.appendChild(listWrap);
    body.appendChild(newTabView);
  }

  let inlinePlusMenu = null;
  let inlineOpenFileBtn = null;
  if (opts.withInlineMenu) {
    inlinePlusMenu = env.makeEl('div', { role: 'menu', 'data-menu-pane': paneKey });
    inlineOpenFileBtn = env.makeEl('button', {
      role: 'menuitem',
      'data-testid': 'side-panel-plus-open-file'
    });
    inlineOpenFileBtn.textContent = 'Open File';
    inlinePlusMenu.appendChild(inlineOpenFileBtn);
    sheet.appendChild(inlinePlusMenu);
  }

  sidePanel.append(strip, body);
  sheet.appendChild(sidePanel);
  return {
    sheet,
    sidePanel,
    strip,
    body,
    browserTab,
    plusBtn,
    browserView,
    newTabView,
    inlinePlusMenu,
    inlineOpenFileBtn
  };
}

test('R34-06A: 工作区文件树单击安全小体积 .html/.htm 与探测失败回退时无损重放原生打开，大体积 risky HTML 正常弹出防护条', async () => {
  const env = createR34MockDom();
  const sidebar = env.makeEl('div', {
    'data-testid': 'tab-file-tree-sidebar',
    'data-workspace-root': 'D:\\repo'
  });

  const safeHtmlRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\repo\\index.html' });
  safeHtmlRow.textContent = 'index.html';
  const safeHtmRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\repo\\legacy.htm' });
  safeHtmRow.textContent = 'legacy.htm';
  const syncThrowRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\repo\\sync-err.html' });
  syncThrowRow.textContent = 'sync-err.html';
  const riskyHtmlRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\repo\\bundle-report.html' });
  riskyHtmlRow.textContent = 'bundle-report.html';

  sidebar.append(safeHtmlRow, safeHtmRow, syncThrowRow, riskyHtmlRow);
  env.doc.body.appendChild(sidebar);

  const nativeOpened = [];
  for (const row of [safeHtmlRow, safeHtmRow, syncThrowRow, riskyHtmlRow]) {
    row.addEventListener('click', (ev) => {
      if (!ev.defaultPrevented) {
        nativeOpened.push(row.getAttribute('data-file-path'));
      }
    });
  }

  const probeCalls = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    platform: 'win32',
    lang: 'zh-CN',
    localHtmlGuardEnabled: true,
    workspaceFileTreeSingleClickNewTab: false,
    onProbeLocalHtml: (rawUri) => {
      probeCalls.push(rawUri);
      if (rawUri.endsWith('legacy.htm')) {
        return Promise.reject(new Error('probe_io_failed'));
      }
      if (rawUri.endsWith('sync-err.html')) {
        throw new Error('probe_sync_exception');
      }
      if (rawUri.endsWith('bundle-report.html')) {
        return Promise.resolve({ ok: true, isHtml: true, risky: true, sizeBytes: 720 * 1024 });
      }
      return Promise.resolve({ ok: true, isHtml: true, risky: false, sizeBytes: 1024 });
    },
    onOpenLocalFile: async () => ({ ok: true })
  });
  hub.start();

  const firstClickEv = safeHtmlRow.click();
  assert.equal(firstClickEv.defaultPrevented, true);
  assert.deepEqual(nativeOpened, []);
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(nativeOpened, ['D:\\repo\\index.html']);
  assert.equal(probeCalls.filter((u) => u.endsWith('index.html')).length, 1);
  assert.equal(safeHtmlRow.getAttribute('data-ag-tree-selected'), 'true');
  assert.equal(hub.getHtmlGuardHost(), null);

  safeHtmRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(nativeOpened, ['D:\\repo\\index.html', 'D:\\repo\\legacy.htm']);
  assert.equal(safeHtmRow.getAttribute('data-ag-tree-selected'), 'true');
  assert.equal(safeHtmlRow.getAttribute('data-ag-tree-selected'), null);
  assert.equal(hub.getHtmlGuardHost(), null);

  syncThrowRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(nativeOpened, ['D:\\repo\\index.html', 'D:\\repo\\legacy.htm', 'D:\\repo\\sync-err.html']);
  assert.equal(hub.getHtmlGuardHost(), null);

  riskyHtmlRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(nativeOpened.includes('D:\\repo\\bundle-report.html'), false);
  const guardHost = hub.getHtmlGuardHost();
  assert.ok(guardHost && guardHost.shadowRoot);
  const stillPreviewBtn = guardHost.shadowRoot.querySelector('[data-testid="ag-html-guard-still-preview"]');
  assert.ok(stillPreviewBtn);
  stillPreviewBtn.click();
  assert.equal(nativeOpened.includes('D:\\repo\\bundle-report.html'), true);
  assert.equal(probeCalls.filter((u) => u.endsWith('bundle-report.html')).length, 1);

  hub.dispose();
});

test('R34-06B: 开启 workspaceFileTreeSingleClickNewTab 时单击安全 .html/.htm 与探测异常回退调用 openAuxTabFromTreeInteraction', async () => {
  const env = createR34MockDom();
  const sidebar = env.makeEl('div', {
    'data-testid': 'tab-file-tree-sidebar',
    'data-workspace-root': 'D:\\workspace'
  });
  const safeRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\workspace\\preview.html' });
  safeRow.textContent = 'preview.html';
  const fallbackRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\workspace\\offline.htm' });
  fallbackRow.textContent = 'offline.htm';
  const riskyRow = env.makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\workspace\\heavy.html' });
  riskyRow.textContent = 'heavy.html';
  sidebar.append(safeRow, fallbackRow, riskyRow);
  env.doc.body.appendChild(sidebar);

  let nativePassCount = 0;
  for (const row of [safeRow, fallbackRow, riskyRow]) {
    row.addEventListener('click', (ev) => {
      if (!ev.defaultPrevented) nativePassCount += 1;
    });
  }

  const auxOpened = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    platform: 'win32',
    lang: 'zh-CN',
    localHtmlGuardEnabled: true,
    workspaceFileTreeSingleClickNewTab: true,
    onOpenInAuxTab: async (uri, opts) => {
      auxOpened.push({ uri, opts });
      return { ok: true };
    },
    onProbeLocalHtml: async (uri) => {
      if (uri.endsWith('offline.htm')) throw new Error('probe_unavailable');
      if (uri.endsWith('heavy.html')) return { ok: true, isHtml: true, risky: true, sizeBytes: 900 * 1024 };
      return { ok: true, isHtml: true, risky: false, sizeBytes: 512 };
    }
  });
  hub.start();

  safeRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(auxOpened.length, 1);
  assert.equal(auxOpened[0].uri, 'D:\\workspace\\preview.html');
  assert.equal(auxOpened[0].opts.workspaceRoot, 'D:\\workspace');
  assert.equal(nativePassCount, 0);
  assert.equal(hub.getHtmlGuardHost(), null);

  safeRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(auxOpened.length, 1);

  fallbackRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(auxOpened.length, 2);
  assert.equal(auxOpened[1].uri, 'D:\\workspace\\offline.htm');
  assert.equal(nativePassCount, 0);

  riskyRow.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(auxOpened.length, 2);
  assert.ok(hub.getHtmlGuardHost()?.shadowRoot?.querySelector('[data-testid="ag-html-guard-banner"]'));

  hub.dispose();
});

test('R34-06C: previewObserver 与 schedulePreviewHeaderSync 支持 Windows -30000 离屏最小化休眠及 focus/resize 唤醒补刷，onGlobalKeyDown 拦截 IME 组合键', async () => {
  const env = createR34MockDom({ screenX: 100, screenY: 80 });
  const convRow = env.makeEl('div', {
    'data-testid': 'conversation-row-sidebar',
    'data-cascade-id': 'sess-r34'
  });
  convRow.textContent = 'Session R34';
  env.doc.body.appendChild(convRow);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    platform: 'win32',
    lang: 'zh-CN',
    fileLinkContextMenuEnabled: true,
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true })
  });
  hub.start();

  convRow.dispatchEvent({ type: 'contextmenu', clientX: 80, clientY: 90, bubbles: true });
  assert.equal(hub.isMenuOpen(), true);

  const imeEsc = env.doc.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(imeEsc.defaultPrevented, false);
  assert.equal(hub.isMenuOpen(), true);

  const ime229Enter = env.doc.dispatchEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(ime229Enter.defaultPrevented, false);
  assert.equal(hub.isMenuOpen(), true);

  const imeArrow = env.doc.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true, keyCode: 229 });
  assert.equal(imeArrow.defaultPrevented, false);

  const realEsc = env.doc.dispatchEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(realEsc.defaultPrevented, true);
  assert.equal(hub.isMenuOpen(), false);

  env.win.screenX = -32000;
  env.win.screenY = -32000;

  const headerA = env.makeEl('div', {
    'data-testid': 'file-preview-header',
    'data-file-path': 'D:\\repo\\readme.md'
  });
  env.doc.body.appendChild(headerA);
  for (const mo of env.activeMutationObservers) {
    mo.trigger([{ target: env.doc.body, addedNodes: [headerA] }]);
  }
  await new Promise((r) => setTimeout(r, 170));
  assert.equal(headerA.querySelector('[data-testid="ag-file-preview-actions"]'), null);

  env.win.screenX = 120;
  env.win.screenY = 90;
  env.win.dispatchEvent({ type: 'focus' });
  await new Promise((r) => setTimeout(r, 170));
  assert.ok(headerA.querySelector('[data-testid="ag-file-preview-actions"]'));

  env.win.screenY = -30000;
  const headerB = env.makeEl('div', {
    'data-testid': 'file-preview-header',
    'data-file-path': 'D:\\repo\\chart.html'
  });
  env.doc.body.appendChild(headerB);
  for (const mo of env.activeMutationObservers) {
    mo.trigger([{ target: env.doc.body, addedNodes: [headerB] }]);
  }
  await new Promise((r) => setTimeout(r, 170));
  assert.equal(headerB.querySelector('[data-testid="ag-file-preview-actions"]'), null);

  env.win.screenY = 110;
  env.win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 170));
  assert.ok(headerB.querySelector('[data-testid="ag-file-preview-actions"]'));

  hub.dispose();
  assert.deepEqual(env.countListeners(), { doc: 0, win: 0 });
  assert.equal(env.activeMutationObservers.size, 0);
});

test('R34-07A: Antigravity 2.43.1 双栏模式按 data-ag-aux-owner-id 独立注入与激活双栏 + 菜单、避免静态 ID 碰撞且单栏 unmount 不误删兄弟分栏', () => {
  const env = createR34MockDom();
  const left = buildDualPaneSheet(env, 'left', { withNewTabView: true, withInlineMenu: true });
  const right = buildDualPaneSheet(env, 'right', { withNewTabView: true, withInlineMenu: true });
  env.doc.body.append(left.sheet, right.sheet);

  const hostLeft = env.makeEl('div', { id: 'ag-context-meter-pane-left' });
  const hostRight = env.makeEl('div', { id: 'ag-context-meter-pane-right' });

  const leftEvents = [];
  const rightEvents = [];

  const leftCtrl = AGAuxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: left.sheet,
    initialActive: false,
    getPluginHost: () => hostLeft,
    onActiveChange: (isActive, meta) => leftEvents.push({ isActive, reason: meta.reason })
  });
  const rightCtrl = AGAuxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: right.sheet,
    initialActive: false,
    getPluginHost: () => hostRight,
    onActiveChange: (isActive, meta) => rightEvents.push({ isActive, reason: meta.reason })
  });

  leftCtrl.sync(left.sidePanel, hostLeft);
  rightCtrl.sync(right.sidePanel, hostRight);

  const leftOwnerId = leftCtrl.getState().ownerId;
  const rightOwnerId = rightCtrl.getState().ownerId;
  assert.ok(leftOwnerId && rightOwnerId);
  assert.notEqual(leftOwnerId, rightOwnerId);

  const leftMenuItem = left.inlinePlusMenu.querySelector('[data-testid="side-panel-plus-context-meter"]');
  const rightMenuItem = right.inlinePlusMenu.querySelector('[data-testid="side-panel-plus-context-meter"]');
  assert.ok(leftMenuItem);
  assert.ok(rightMenuItem);
  assert.equal(leftMenuItem.getAttribute('data-ag-aux-owner-id'), leftOwnerId);
  assert.equal(rightMenuItem.getAttribute('data-ag-aux-owner-id'), rightOwnerId);
  assert.notEqual(leftMenuItem.id, rightMenuItem.id);

  const leftCard = left.newTabView.querySelector('[data-testid="new-tab-card-context-meter"]');
  const rightCard = right.newTabView.querySelector('[data-testid="new-tab-card-context-meter"]');
  assert.ok(leftCard && rightCard);
  assert.equal(leftCard.getAttribute('data-ag-aux-owner-id'), leftOwnerId);
  assert.equal(rightCard.getAttribute('data-ag-aux-owner-id'), rightOwnerId);
  assert.notEqual(leftCard.id, rightCard.id);

  const allDomIds = env.collectAllDomIds();
  assert.equal(new Set(allDomIds).size, allDomIds.length);

  rightMenuItem.click();
  assert.equal(rightCtrl.getState().active, true);
  assert.equal(leftCtrl.getState().active, false);
  assert.equal(hostRight.hidden, false);
  assert.equal(hostLeft.hidden, true);

  leftMenuItem.click();
  assert.equal(leftCtrl.getState().active, true);
  assert.equal(rightCtrl.getState().active, true);

  right.inlineOpenFileBtn.click();
  assert.equal(rightCtrl.getState().active, false);
  assert.equal(leftCtrl.getState().active, true);

  leftCtrl.unmount();
  assert.equal(left.inlinePlusMenu.querySelector('[data-testid="side-panel-plus-context-meter"]'), null);
  assert.equal(left.newTabView.querySelector('[data-testid="new-tab-card-context-meter"]'), null);

  const survivingRightItem = right.inlinePlusMenu.querySelector('[data-testid="side-panel-plus-context-meter"]');
  const survivingRightCard = right.newTabView.querySelector('[data-testid="new-tab-card-context-meter"]');
  assert.ok(survivingRightItem);
  assert.ok(survivingRightCard);
  assert.equal(survivingRightItem.getAttribute('data-ag-aux-owner-id'), rightOwnerId);

  survivingRightItem.click();
  assert.equal(rightCtrl.getState().active, true);
  assert.equal(rightEvents.at(-1)?.reason, 'plus-dropdown-menu');

  leftCtrl.destroy();
  rightCtrl.destroy();
  assert.equal(right.inlinePlusMenu.querySelector('[data-testid="side-panel-plus-context-meter"]'), null);
  assert.deepEqual(env.countListeners(), { doc: 0, win: 0 });
});

test('R34-07B: 双栏模式下顶层 Portal + 下拉菜单按触发分栏与 ARIA 归属精准绑定且单栏卸载零误删', () => {
  const env = createR34MockDom();
  const left = buildDualPaneSheet(env, 'portal-left', { withInlineMenu: false });
  const right = buildDualPaneSheet(env, 'portal-right', { withInlineMenu: false });
  env.doc.body.append(left.sheet, right.sheet);

  const hostLeft = env.makeEl('div', { id: 'ag-cm-portal-left' });
  const hostRight = env.makeEl('div', { id: 'ag-cm-portal-right' });

  const leftCtrl = AGAuxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: left.sheet,
    initialActive: false,
    getPluginHost: () => hostLeft
  });
  const rightCtrl = AGAuxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: right.sheet,
    initialActive: false,
    getPluginHost: () => hostRight
  });

  leftCtrl.sync(left.sidePanel, hostLeft);
  rightCtrl.sync(right.sidePanel, hostRight);

  right.plusBtn.click();
  const portalMenuRight = env.makeEl('div', { role: 'menu' });
  const portalOpenFileRight = env.makeEl('button', {
    role: 'menuitem',
    'data-testid': 'side-panel-plus-open-file'
  });
  portalMenuRight.appendChild(portalOpenFileRight);
  env.doc.body.appendChild(portalMenuRight);

  leftCtrl.sync(left.sidePanel, hostLeft);
  assert.equal(portalMenuRight.querySelector('[data-testid="side-panel-plus-context-meter"]'), null);

  rightCtrl.syncPlusMenuLaunchers();
  const rightPortalItem = portalMenuRight.querySelector('[data-testid="side-panel-plus-context-meter"]');
  assert.ok(rightPortalItem);
  assert.equal(rightPortalItem.getAttribute('data-ag-aux-owner-id'), rightCtrl.getState().ownerId);

  rightPortalItem.click();
  assert.equal(rightCtrl.getState().active, true);
  assert.equal(leftCtrl.getState().active, false);

  leftCtrl.unmount();
  assert.ok(portalMenuRight.querySelector('[data-testid="side-panel-plus-context-meter"]'));

  leftCtrl.destroy();
  rightCtrl.destroy();
  assert.equal(portalMenuRight.querySelector('[data-testid="side-panel-plus-context-meter"]'), null);
});
