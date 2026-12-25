'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const requestsTable = require('../src/renderer/requests-table.js');
const contextSettingsUi = require('../src/renderer/context-settings-ui.js');

function createTrackedMockDom() {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...cls) {
      cls.forEach((c) => c && this.set.add(c));
      this.sync();
    }
    remove(...cls) {
      cls.forEach((c) => this.set.delete(c));
      this.sync();
    }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) {
      return this.set.has(c);
    }
    sync() {
      this.el._className = Array.from(this.set).join(' ');
    }
    setFromString(s) {
      this.set = new Set(String(s || '').split(/\s+/).filter(Boolean));
      this.el._className = Array.from(this.set).join(' ');
    }
  }

  class MockNode {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || '').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.value = '';
      this.title = '';
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 1200;
      this.shadowRoot = null;
      this.host = null;
      this.activeElement = null;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this._isConnectedOverride = undefined;
    }
    get isConnected() {
      if (this._isConnectedOverride !== undefined) return this._isConnectedOverride;
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    set isConnected(val) {
      this._isConnectedOverride = Boolean(val);
    }
    get id() {
      return this.attrs.get('id') || '';
    }
    set id(v) {
      this.attrs.set('id', String(v || ''));
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this.classList.setFromString(v);
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get lastElementChild() {
      return this.children[this.children.length - 1] || null;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'open') this.open = true;
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'open') this.open = false;
    }
    attachShadow() {
      const sh = new MockNode('#shadow-root', this.ownerDocument, 11);
      sh.host = this;
      this.shadowRoot = sh;
      return sh;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getBoundingClientRect() {
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0 };
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        for (const ch of child.children.slice()) this.appendChild(ch);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    focus() {
      const rootNode = this.getRootNode();
      if (rootNode && rootNode.nodeType === 11 && rootNode.host) {
        rootNode.activeElement = this;
        this.ownerDocument.activeElement = rootNode.host;
      } else {
        this.ownerDocument.activeElement = this;
      }
    }
    blur() {
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = this.ownerDocument.body;
      }
      this.dispatchEvent({ type: 'blur', target: this });
    }
    showModal() {
      this.open = true;
      this.setAttribute('open', '');
    }
    close() {
      this.open = false;
      this.removeAttribute('open');
    }
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        keyCode: ev.keyCode,
        isComposing: Boolean(ev.isComposing),
        shiftKey: Boolean(ev.shiftKey),
        ctrlKey: Boolean(ev.ctrlKey),
        altKey: Boolean(ev.altKey),
        metaKey: Boolean(ev.metaKey),
        isTrusted: ev.isTrusted !== false,
        target: ev.target || this,
        stopped: false,
        immediateStopped: false,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.stopped = true;
        },
        stopImmediatePropagation() {
          this.stopped = true;
          this.immediateStopped = true;
        },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) {
            p.push(cur);
            cur = cur.parentNode || cur.host || null;
          }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) {
          fn(event);
          if (event.immediateStopped) break;
        }
        cur = cur.parentNode;
      }
      return event;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    matches(selector) {
      return String(selector).split(',').map((s) => s.trim()).some((sel) => matchSingle(this, sel));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (cur && !matchSimple(cur, parts[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  function matchSimple(el, sel) {
    let rem = sel;
    if (rem.includes(':popover-open')) return false;
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const [, attr, expected] = m;
      const actual = el.getAttribute(attr);
      if (actual == null) return false;
      if (expected !== undefined && actual !== expected) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  const listenerRecords = [];
  const docListeners = new Map();

  const doc = {
    nodeType: 9,
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement(tag) {
      return new MockNode(tag, doc, 1);
    },
    createElementNS(_ns, tag) {
      return new MockNode(tag, doc, 1);
    },
    createDocumentFragment() {
      return new MockNode('#fragment', doc, 11);
    },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    querySelectorAll(sel) {
      return doc.body.querySelectorAll(sel);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel);
    },
    addEventListener(type, fn, capture = false) {
      const cap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      const key = `${type}:${cap ? '1' : '0'}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
      listenerRecords.push({ op: 'add', type, capture: cap, fn });
    },
    removeEventListener(type, fn, capture = false) {
      const cap = typeof capture === 'boolean' ? capture : Boolean(capture?.capture);
      const key = `${type}:${cap ? '1' : '0'}`;
      docListeners.get(key)?.delete(fn);
      listenerRecords.push({ op: 'remove', type, capture: cap, fn });
    },
    getListenerCount(type, capture = false) {
      const cap = Boolean(capture);
      const key = `${type}:${cap ? '1' : '0'}`;
      return docListeners.get(key)?.size || 0;
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        keyCode: ev.keyCode,
        isComposing: Boolean(ev.isComposing),
        shiftKey: Boolean(ev.shiftKey),
        ctrlKey: Boolean(ev.ctrlKey),
        altKey: Boolean(ev.altKey),
        metaKey: Boolean(ev.metaKey),
        target: ev.target || doc.activeElement || doc.body,
        stopped: false,
        immediateStopped: false,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.stopped = true;
        },
        stopImmediatePropagation() {
          this.stopped = true;
          this.immediateStopped = true;
        },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) {
            p.push(cur);
            cur = cur.parentNode || cur.host || null;
          }
          return p;
        }
      };
      for (const cap of [true, false]) {
        const key = `${event.type}:${cap ? '1' : '0'}`;
        for (const fn of Array.from(docListeners.get(key) || [])) {
          fn(event);
          if (event.immediateStopped) return event;
        }
      }
      return event;
    },
    listenerRecords
  };

  doc.documentElement = new MockNode('html', doc, 1);
  doc.head = new MockNode('head', doc, 1);
  doc.body = new MockNode('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    navigator: { clipboard: { writeText: async () => { } } },
    addEventListener() { },
    removeEventListener() { }
  };
  doc.defaultView = win;
  return { doc, win, MockNode };
}

function makeSampleRecord() {
  const now = Date.now();
  return {
    callId: 'call-r25-1',
    cascadeId: 'sess-r25-1',
    sessionTitle: 'R25 Escape Regression',
    timestamp: now - 5000,
    created_at: new Date(now - 5000).toISOString(),
    dateSource: 'transcript',
    dateIsProvisional: false,
    source: 'desktop',
    model: 'gemini-4-neon',
    modelKey: 'gemini-4-neon',
    inputTokens: 1200,
    cacheReadTokens: 8800,
    outputTokens: 320,
    durationSec: 4.2,
    ttftSec: 0.8,
    status: 'final',
    outcomeStatus: 'success'
  };
}

test('R25-11: requests-table 120Hz typing short-circuit has zero DOM traversal overhead and respects IME 229', () => {
  const { doc, win } = createTrackedMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const table = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => [makeSampleRecord()]
  });

  table.shadow.querySelector('tr.rt-row').click();
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  let domProbeReads = 0;
  const origQueryAll = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = (sel) => {
    domProbeReads += 1;
    return origQueryAll(sel);
  };
  const origRect = table.host.getBoundingClientRect.bind(table.host);
  table.host.getBoundingClientRect = () => {
    domProbeReads += 1;
    return origRect();
  };
  Object.defineProperty(table.host, 'isConnected', {
    configurable: true,
    get() {
      domProbeReads += 1;
      return true;
    }
  });

  const keys = ['a', 'b', 'c', 'Enter', 'Backspace', 'ArrowDown', ' '];
  for (let i = 0; i < 500; i++) {
    const ev = doc.dispatchEvent({ type: 'keydown', key: keys[i % keys.length] });
    assert.equal(ev.defaultPrevented, false);
    assert.equal(ev.immediateStopped, false);
  }
  assert.equal(domProbeReads, 0);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  const imeEsc1 = doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  const imeEsc2 = doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(imeEsc1.defaultPrevented, false);
  assert.equal(imeEsc1.immediateStopped, false);
  assert.equal(imeEsc2.defaultPrevented, false);
  assert.equal(imeEsc2.immediateStopped, false);
  assert.equal(domProbeReads, 0);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  table.destroy();
});

test('R25-11: requests-table never hijacks host Escape from external input, command palette, dialog, menu or dropdown', () => {
  const { doc, win } = createTrackedMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const table = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => [makeSampleRecord()]
  });

  const expandFirstRow = () => {
    if (!table.getState().expandedCallId) {
      table.shadow.querySelector('tr.rt-row').click();
    }
    assert.equal(table.getState().expandedCallId, 'call-r25-1');
  };

  expandFirstRow();
  const chatInput = doc.createElement('textarea');
  doc.body.appendChild(chatInput);
  chatInput.focus();
  let ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: chatInput });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  const quickInputWrap = doc.createElement('div');
  quickInputWrap.className = 'monaco-quick-input-widget';
  const quickInput = doc.createElement('input');
  quickInputWrap.appendChild(quickInput);
  doc.body.appendChild(quickInputWrap);
  quickInput.focus();
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: quickInput });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  doc.activeElement = doc.body;
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');
  quickInputWrap.hidden = true;

  const modalDialog = doc.createElement('dialog');
  modalDialog.showModal();
  doc.body.appendChild(modalDialog);
  doc.activeElement = doc.body;
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');
  modalDialog.close();

  const roleDialog = doc.createElement('div');
  roleDialog.setAttribute('role', 'dialog');
  doc.body.appendChild(roleDialog);
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');
  roleDialog.hidden = true;

  const roleMenu = doc.createElement('div');
  roleMenu.setAttribute('role', 'menu');
  doc.body.appendChild(roleMenu);
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');
  roleMenu.style.display = 'none';

  const ddMenu = doc.createElement('div');
  ddMenu.className = 'ag-ns-dd-menu';
  doc.body.appendChild(ddMenu);
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(ev.immediateStopped, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');
  ddMenu.remove();

  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ev.immediateStopped, true);
  assert.equal(table.getState().expandedCallId, null);

  expandFirstRow();
  roleDialog.hidden = false;
  const copyBtn = table.shadow.querySelector('.rt-copy-btn');
  copyBtn.focus();
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: table.host });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ev.immediateStopped, true);
  assert.equal(table.getState().expandedCallId, null);

  expandFirstRow();
  table.host.hidden = true;
  doc.activeElement = doc.body;
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(table.getState().expandedCallId, 'call-r25-1');

  table.destroy();
});

test('R25-11: detail row copy feedback timers are tracked and cleared on destroy', async () => {
  const { doc, win } = createTrackedMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);

  const activeTimers = new Set();
  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  let seq = 1000;
  let created1500Count = 0;

  global.setTimeout = (fn, ms) => {
    const id = ++seq;
    if (ms === 1500) {
      created1500Count += 1;
      activeTimers.add(id);
    }
    return id;
  };
  global.clearTimeout = (id) => {
    activeTimers.delete(id);
  };

  try {
    const table = requestsTable.createRequestsTable(box, {
      document: doc,
      window: win,
      sortDropdownMod: reqSortDropdown,
      initialWidth: 1200,
      copyText: async () => { },
      getRecords: () => [makeSampleRecord()]
    });

    table.shadow.querySelector('tr.rt-row').click();
    const copyBtn = table.shadow.querySelector('.rt-copy-btn');
    assert.ok(copyBtn);

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(created1500Count, 1);
    assert.equal(activeTimers.size, 1);

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(created1500Count, 2);
    assert.equal(activeTimers.size, 1);

    table.destroy();
    assert.equal(activeTimers.size, 0);
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
  }
});

function createSettingsPageMount(doc) {
  const root = doc.createElement('div');
  const container = doc.createElement('div');
  container.id = 'ag-ns-root';
  const dqModal = doc.createElement('div');
  dqModal.id = 'ag-ns-direct-query-confirm';
  dqModal.hidden = true;
  const dqCancel = doc.createElement('button');
  dqCancel.id = 'ag-ns-dq-confirm-cancel';
  const dqOk = doc.createElement('button');
  dqOk.id = 'ag-ns-dq-confirm-ok';
  dqModal.appendChild(dqCancel);
  dqModal.appendChild(dqOk);

  const panelDialog = doc.createElement('dialog');
  panelDialog.id = 'ag-ns-panel-rescue-dialog';
  const panelOpen = doc.createElement('button');
  panelOpen.id = 'ag-ns-btn-panel-rescue';
  const panelCancel = doc.createElement('button');
  panelCancel.id = 'ag-ns-panel-rescue-cancel';
  const panelApply = doc.createElement('button');
  panelApply.id = 'ag-ns-panel-rescue-apply';
  panelDialog.appendChild(panelCancel);
  panelDialog.appendChild(panelApply);

  container.appendChild(dqModal);
  container.appendChild(panelOpen);
  container.appendChild(panelDialog);
  root.appendChild(container);
  doc.body.appendChild(root);
  return { root, container, dqModal, panelDialog, panelOpen };
}

function createAccountsPageMount(doc) {
  const root = doc.createElement('div');
  const container = doc.createElement('div');
  container.id = 'ag-ac-root';

  const searchEl = doc.createElement('input');
  searchEl.id = 'ag-ac-search';

  const dqModal = doc.createElement('div');
  dqModal.id = 'ag-ac-direct-query-confirm';
  dqModal.hidden = true;
  const dqCancel = doc.createElement('button');
  dqCancel.id = 'ag-ac-dq-confirm-cancel';
  dqModal.appendChild(dqCancel);

  const blockedModal = doc.createElement('div');
  blockedModal.id = 'ag-ac-add-blocked-modal';
  blockedModal.hidden = true;
  const blockedCancel = doc.createElement('button');
  blockedCancel.id = 'ag-ac-add-blocked-cancel';
  blockedModal.appendChild(blockedCancel);

  container.appendChild(searchEl);
  container.appendChild(dqModal);
  container.appendChild(blockedModal);
  root.appendChild(container);
  doc.body.appendChild(root);
  return { root, container, searchEl, dqModal, blockedModal };
}

test('R25-12: reopening settings and accounts pages 20 times keeps constant global listeners and zero detached DOM retention', () => {
  const { doc } = createTrackedMockDom();
  const detachedSettingsContainers = [];
  const detachedAccountsContainers = [];
  let lastSettings = null;
  let lastAccounts = null;

  for (let i = 0; i < 20; i++) {
    if (lastSettings) {
      lastSettings.root.remove();
      detachedSettingsContainers.push(lastSettings.container);
    }
    if (lastAccounts) {
      lastAccounts.root.remove();
      detachedAccountsContainers.push(lastAccounts.container);
    }
    lastSettings = createSettingsPageMount(doc);
    lastAccounts = createAccountsPageMount(doc);
    contextSettingsUi.initContextSettingsUI(lastSettings.root, {});
    contextSettingsUi.initHostAccountsPage(lastAccounts.root, {});
  }

  assert.equal(doc.getListenerCount('keydown', true), 1);
  assert.equal(doc.getListenerCount('click', false), 1);
  assert.equal(doc._agNsActiveContainers.size, 2);
  assert.equal(doc._agNsModalKeydownEntries.size, 2);

  for (const oldContainer of detachedSettingsContainers) {
    assert.equal(doc._agNsActiveContainers.has(oldContainer), false);
  }
  for (const oldContainer of detachedAccountsContainers) {
    assert.equal(doc._agNsActiveContainers.has(oldContainer), false);
  }
  assert.equal(doc._agNsActiveContainers.has(lastSettings.container), true);
  assert.equal(doc._agNsActiveContainers.has(lastAccounts.container), true);

  lastSettings.dqModal.hidden = false;
  let ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(lastSettings.dqModal.hidden, true);

  lastAccounts.dqModal.hidden = false;
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(lastAccounts.dqModal.hidden, true);

  lastAccounts.blockedModal.hidden = false;
  ev = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(lastAccounts.blockedModal.hidden, true);

  lastSettings.root.remove();
  lastAccounts.root.remove();
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  doc.dispatchEvent({ type: 'click', target: doc.body });
  assert.equal(doc._agNsActiveContainers.size, 0);
  assert.equal(doc._agNsModalKeydownEntries.size, 0);
  assert.equal(doc.getListenerCount('keydown', true), 0);
  assert.equal(doc.getListenerCount('click', false), 0);
});

test('R25-12: IME 229 guards protect accounts search Escape, blur resets composition state, and confirm modals ignore IME Escape', () => {
  const { doc } = createTrackedMockDom();
  const settingsMount = createSettingsPageMount(doc);
  const accountsMount = createAccountsPageMount(doc);

  contextSettingsUi.initContextSettingsUI(settingsMount.root, {});
  contextSettingsUi.initHostAccountsPage(accountsMount.root, {});

  settingsMount.panelOpen.click();
  assert.equal(settingsMount.panelDialog.open, true);
  let ev = settingsMount.panelDialog.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(settingsMount.panelDialog.open, true);
  ev = settingsMount.panelDialog.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(settingsMount.panelDialog.open, true);
  ev = settingsMount.panelDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(settingsMount.panelDialog.open, false);

  settingsMount.dqModal.hidden = false;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(settingsMount.dqModal.hidden, false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(settingsMount.dqModal.hidden, false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(settingsMount.dqModal.hidden, true);

  accountsMount.dqModal.hidden = false;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(accountsMount.dqModal.hidden, false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(accountsMount.dqModal.hidden, false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(accountsMount.dqModal.hidden, true);

  const searchEl = accountsMount.searchEl;
  const localState = accountsMount.container._agAcLocalState;
  searchEl.focus();
  searchEl.value = 'demo';
  searchEl.dispatchEvent({ type: 'input' });
  assert.equal(localState.searchQuery, 'demo');

  searchEl.dispatchEvent({ type: 'compositionstart' });
  ev = searchEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(searchEl.value, 'demo');
  assert.equal(localState.searchQuery, 'demo');

  searchEl.blur();
  ev = searchEl.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(searchEl.value, 'demo');

  ev = searchEl.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(ev.defaultPrevented, false);
  assert.equal(searchEl.value, 'demo');

  ev = searchEl.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(searchEl.value, '');
  assert.equal(localState.searchQuery, '');
});
