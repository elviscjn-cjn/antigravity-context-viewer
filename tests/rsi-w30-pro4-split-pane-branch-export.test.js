'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const sessionExportUi = require('../src/renderer/session-export.js');
const turnBranch = require('../src/renderer/turn-branch.js');

function createExportNode(tag) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: String(tag || 'DIV').toUpperCase(),
    id: '',
    children: [],
    parentElement: null,
    isConnected: true,
    hidden: false,
    disabled: false,
    value: '',
    checked: false,
    shadowRoot: null,
    style: {
      left: '',
      right: '',
      top: '',
      bottom: '',
      setProperty() {},
      getPropertyValue() { return ''; }
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c)
    },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    _text: '',
    _innerHTML: '',
    get textContent() { return el._text; },
    set textContent(v) { el._text = String(v ?? ''); },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) {
      el._innerHTML = String(v || '');
      el.children = [];
      const tagRe = /<(button|input|div|span|label|select|textarea)\b([^>]*)>/gi;
      let m;
      while ((m = tagRe.exec(el._innerHTML)) !== null) {
        const ch = createExportNode(m[1]);
        const attrText = m[2] || '';
        const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrText)) !== null) {
          const k = am[1];
          const val = am[2];
          ch.setAttribute(k, val);
          if (k === 'class') {
            val.split(/\s+/).filter(Boolean).forEach((c) => ch.classList.add(c));
          } else if (k === 'value') {
            ch.value = val;
          }
        }
        if (/\bchecked\b/i.test(attrText)) ch.checked = true;
        if (/\bdisabled\b/i.test(attrText)) ch.disabled = true;
        if (/\bhidden\b/i.test(attrText)) ch.hidden = true;
        el.appendChild(ch);
      }
    },
    attachShadow() {
      const sr = createExportNode('shadow-root');
      el.shadowRoot = sr;
      return sr;
    },
    get firstElementChild() { return el.children[0] || null; },
    get lastElementChild() { return el.children[el.children.length - 1] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 && idx + 1 < el.parentElement.children.length ? el.parentElement.children[idx + 1] : null;
    },
    get previousElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx > 0 ? el.parentElement.children[idx - 1] : null;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') el.className = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : (k === 'id' ? el.id : null); },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); if (k === 'id') el.id = ''; },
    appendChild(c) {
      if (c.parentElement) c.remove();
      c.parentElement = el;
      c.isConnected = true;
      el.children.push(c);
      return c;
    },
    insertBefore(c, ref) {
      if (c.parentElement) c.remove();
      c.parentElement = el;
      c.isConnected = true;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, c);
      else el.children.push(c);
      return c;
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      }
      el.isConnected = false;
    },
    contains(n) {
      if (!n) return false;
      if (n === el) return true;
      return el.children.some((ch) => ch.contains(n));
    },
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((s) => {
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return classes.has(s.slice(1));
        const m = s.match(/^([a-zA-Z0-9_-]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
          return m[3] === undefined ? attrs.has(m[2]) : attrs.get(m[2]) === m[3];
        }
        return el.tagName === s.toUpperCase();
      });
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || el,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(listeners.get(ev.type) || [])]) {
        fn(evt);
      }
      return evt;
    },
    click() {
      return el.dispatchEvent({ type: 'click', target: el });
    },
    focus() {},
    getBoundingClientRect() {
      if (typeof el.__onRect === 'function') el.__onRect();
      return el.__rect || { left: 0, top: 0, width: 640, height: 800, right: 640, bottom: 800 };
    }
  };
  return el;
}

function createExportDoc(head, body) {
  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    head,
    body,
    documentElement: body,
    activeElement: null,
    createElement: (tag) => createExportNode(tag),
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children || []) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const evt = {
        type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || body,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    }
  };
  return doc;
}

function createTurnBranchDom(pathname = '/c/pane-left+pane-right', search = '?focused=pane-left') {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];
  let rafSeq = 0;

  const createEl = (tag) => {
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: null,
      parentElement: null,
      children: [],
      attrs: new Map(),
      style: {},
      hidden: false,
      disabled: false,
      className: '',
      offsetWidth: 196,
      offsetHeight: 44,
      _innerHTML: '',
      _textContent: '',
      isConnected: true,
      focused: false,
      classList: {
        add(c) {
          const parts = String(el.className || '').split(/\s+/).filter(Boolean);
          if (!parts.includes(c)) parts.push(c);
          el.className = parts.join(' ');
        },
        contains(c) { return String(el.className || '').split(/\s+/).includes(c); }
      },
      get firstElementChild() { return this.children[0] || null; },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v || ''); },
      get textContent() { return this._textContent; },
      set textContent(v) {
        this._textContent = String(v || '');
        if (this._textContent === '') this.children = [];
      },
      setAttribute(k, v) { this.attrs.set(String(k), String(v)); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
      hasAttribute(k) { return this.attrs.has(String(k)); },
      removeAttribute(k) { this.attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement && child.parentElement !== this) {
          const idx = child.parentElement.children.indexOf(child);
          if (idx >= 0) child.parentElement.children.splice(idx, 1);
        }
        child.parentElement = this;
        child.isConnected = true;
        if (!this.children.includes(child)) this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
        this.parentElement = null;
        this.isConnected = false;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        for (const p of parts) {
          if (p.startsWith('#') && this.id === p.slice(1)) return true;
          if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
          const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])(?::not\(\[([^\]]+)\]\))?$/);
          if (m) {
            const [, tName, aKey, aVal, notAttr] = m;
            if (tName && this.tagName !== tName.toUpperCase()) continue;
            if (notAttr && this.hasAttribute(notAttr)) continue;
            if (aVal !== undefined) {
              if (this.getAttribute(aKey) === aVal) return true;
            } else if (this.hasAttribute(aKey)) {
              return true;
            }
          }
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      focus() { this.focused = true; },
      getBoundingClientRect() {
        return el.__rect || { left: 40, top: 40, bottom: 68, right: 68, width: 28, height: 28 };
      }
    };
    return el;
  };

  const doc = {
    visibilityState: 'visible',
    hidden: false,
    head: createEl('head'),
    body: createEl('body'),
    documentElement: createEl('html'),
    createElement(tag) {
      const el = createEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const evt = {
        type,
        key: ev.key || '',
        keyCode: ev.keyCode || 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || doc.body,
        defaultPrevented: false,
        propagationStopped: false,
        composedPath: () => ev.composedPath || [ev.target || doc.body],
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      for (const fn of [...(docListeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    }
  };
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1400,
    innerHeight: 860,
    screenX: 0,
    screenY: 0,
    location: {
      protocol: 'https:',
      pathname,
      search,
      href: `https://localhost${pathname}${search}`
    },
    requestAnimationFrame(fn) {
      rafSeq += 1;
      rafQueue.push({ id: rafSeq, fn });
      return rafSeq;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    flushRaf() {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.fn();
      return batch.length;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const evt = { type, ...ev };
      for (const fn of [...(winListeners.get(type) || [])]) {
        fn(evt);
      }
      return evt;
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    }
  };

  return { doc, win };
}

function attachFiberChain(tb, { steps, isLatest, conversationId, status = 1, service, router }) {
  const routerProvider = { tag: 10, type: {}, memoizedProps: { value: router }, return: null };
  const serviceProvider = { tag: 10, type: {}, memoizedProps: { value: service }, return: routerProvider };
  const cascadeProvider = {
    tag: 10,
    type: {},
    memoizedProps: {
      value: {
        cascadeContext: {
          state: {
            agentStateProvider: {
              getState: () => ({ conversationId, status })
            }
          }
        }
      }
    },
    return: serviceProvider
  };
  const mjdFiber = {
    tag: 0,
    memoizedProps: { steps, isLatest },
    return: cascadeProvider
  };
  tb.__reactFiber$r30 = { tag: 5, memoizedProps: {}, return: mjdFiber };
}

test('R30-07a: 双栏非聚焦窗格分享不借全局标题，fetchExportMeta 返回真实标题更新弹窗与导出文件名且保留带点号词干', async () => {
  const head = createExportNode('head');
  const body = createExportNode('body');
  const leftId = '11111111-1111-4111-8111-111111111111';
  const rightId = '22222222-2222-4222-8222-222222222222';
  const doc = createExportDoc(head, body);

  let savedPickerRequest = null;
  const win = {
    innerWidth: 1400,
    innerHeight: 860,
    screenX: 0,
    screenY: 0,
    location: {
      pathname: `/c/${leftId}+${rightId}`,
      search: `?focused=${leftId}`
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    showSaveFilePicker: async (opts) => {
      savedPickerRequest = opts;
      return {
        name: opts.suggestedName,
        createWritable: async () => ({
          write: async () => {},
          close: async () => {}
        })
      };
    }
  };

  let resolveMeta = null;
  const runExportPayloads = [];
  const ctrl = sessionExportUi.createSessionExportController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    shareButtonPosition: 'top-right',
    isConversationActive: () => true,
    getActiveSessionId: () => leftId,
    getActiveSessionTitle: () => '左栏聚焦窗格标题',
    fetchExportMeta: (sid) => new Promise((resolve) => {
      resolveMeta = (meta) => resolve(meta);
      resolveMeta.sid = sid;
    }),
    runExport: async (payload) => {
      runExportPayloads.push(payload);
      return {
        ok: true,
        content: '# export markdown'
      };
    }
  });

  ctrl.openExportModal({ sessionId: rightId, initialFormat: 'md' });
  let sr = doc.getElementById('ag-session-export-modal-host').shadowRoot;
  let nameEl = sr.querySelector('#ag-se-sname');
  assert.equal(nameEl.textContent, rightId);
  assert.notEqual(nameEl.textContent, '左栏聚焦窗格标题');

  assert.equal(resolveMeta.sid, rightId);
  resolveMeta({
    ok: true,
    title: 'Antigravity 2.43.1 双栏排障',
    totalTurns: 4
  });
  await new Promise((r) => setImmediate(r));

  assert.equal(nameEl.textContent, 'Antigravity 2.43.1 双栏排障');
  sr.querySelector('#ag-se-submit').click();
  await new Promise((r) => setImmediate(r));

  assert.equal(runExportPayloads.length, 1);
  assert.equal(runExportPayloads[0].conversationId, rightId);
  assert.equal(runExportPayloads[0].sessionTitle, 'Antigravity 2.43.1 双栏排障');
  assert.equal(savedPickerRequest.suggestedName, 'Antigravity 2.43.1 双栏排障.md');

  ctrl.openExportModal({ sessionId: leftId, initialFormat: 'pdf' });
  sr = doc.getElementById('ag-session-export-modal-host').shadowRoot;
  nameEl = sr.querySelector('#ag-se-sname');
  assert.equal(nameEl.textContent, '左栏聚焦窗格标题');
  resolveMeta({
    ok: true,
    title: 'release-v1.1.50',
    totalTurns: 2
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(nameEl.textContent, 'release-v1.1.50');

  ctrl.openExportModal({ sessionId: leftId, sessionTitle: '显式锁定标题', initialFormat: 'pdf' });
  sr = doc.getElementById('ag-session-export-modal-host').shadowRoot;
  nameEl = sr.querySelector('#ag-se-sname');
  assert.equal(nameEl.textContent, '显式锁定标题');
  resolveMeta({
    ok: true,
    title: '不应覆写锁定标题',
    totalTurns: 2
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(nameEl.textContent, '显式锁定标题');

  assert.equal(sessionExportUi.normalizeFallbackExportFilename('Antigravity 2.43.1', 'pdf'), 'Antigravity 2.43.1.pdf');
  assert.equal(sessionExportUi.normalizeFallbackExportFilename('release-v1.1.50', 'md'), 'release-v1.1.50.md');
  assert.equal(sessionExportUi.normalizeFallbackExportFilename('release-v1.1.50.html', 'pdf'), 'release-v1.1.50.pdf');
  assert.equal(sessionExportUi.normalizeFallbackExportFilename('2026.12.25', 'html'), '2026.12.25.html');

  ctrl.dispose();
});

test('R30-07b: filterValidTurnToolbars 排除 .agy-sheet 抽屉与插件根节点，多栏孤儿工具栏不挂载分享按钮，Windows -30000 离屏跳过 resizeHandler 测量', () => {
  const head = createExportNode('head');
  const body = createExportNode('body');
  const leftId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const rightId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const leftView = createExportNode('div');
  leftView.setAttribute('data-testid', 'conversation-view');
  leftView.setAttribute('data-cascade-id', leftId);
  let rectReads = 0;
  leftView.__onRect = () => { rectReads += 1; };
  leftView.__rect = { left: 0, top: 0, width: 700, height: 800, right: 700, bottom: 800 };
  const leftTb = createExportNode('div');
  leftTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  leftView.appendChild(leftTb);

  const rightView = createExportNode('div');
  rightView.setAttribute('data-testid', 'conversation-view');
  rightView.setAttribute('data-cascade-id', rightId);
  const rightTb = createExportNode('div');
  rightTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  rightView.appendChild(rightTb);

  const sheetDrawer = createExportNode('div');
  sheetDrawer.className = 'agy-sheet';
  const sheetTb = createExportNode('div');
  sheetTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  sheetDrawer.appendChild(sheetTb);

  const pluginRoot = createExportNode('div');
  pluginRoot.id = 'ag-context-meter-panel';
  const pluginTb = createExportNode('div');
  pluginTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  pluginRoot.appendChild(pluginTb);

  const orphanTb = createExportNode('div');
  orphanTb.setAttribute('data-testid', 'cascade-system-message-toolbar');

  body.appendChild(leftView);
  body.appendChild(rightView);
  body.appendChild(sheetDrawer);
  body.appendChild(pluginRoot);
  body.appendChild(orphanTb);

  const doc = createExportDoc(head, body);
  const winListeners = new Map();
  let rafCount = 0;
  const rafQueue = [];
  const win = {
    innerWidth: 1400,
    innerHeight: 800,
    screenX: 0,
    screenY: 0,
    location: {
      pathname: `/c/${leftId}+${rightId}`,
      search: `?focused=${leftId}`
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame(fn) {
      rafCount += 1;
      rafQueue.push(fn);
      return rafCount;
    },
    cancelAnimationFrame() {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type) {
      for (const fn of [...(winListeners.get(type) || [])]) fn({ type });
    }
  };

  const ctrl = sessionExportUi.createSessionExportController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    shareButtonPosition: 'bottom-left',
    isConversationActive: () => true,
    getActiveSessionId: () => leftId
  });

  ctrl.start();
  const syncRes = ctrl.syncShareEntrypoints({ force: true });
  assert.equal(syncRes.turnButtonsMounted, 2);
  assert.ok(leftTb.querySelector('[data-ag-turn-share-btn="true"]'));
  assert.ok(rightTb.querySelector('[data-ag-turn-share-btn="true"]'));
  assert.equal(sheetTb.querySelector('[data-ag-turn-share-btn="true"]'), null);
  assert.equal(pluginTb.querySelector('[data-ag-turn-share-btn="true"]'), null);
  assert.equal(orphanTb.querySelector('[data-ag-turn-share-btn="true"]'), null);

  rectReads = 0;
  rafCount = 0;
  win.screenX = -32000;
  win.screenY = -32000;
  win.dispatch('resize');
  assert.equal(rafCount, 0);
  assert.equal(rectReads, 0);

  win.screenX = -11520;
  win.screenY = 0;
  win.dispatch('focus');
  assert.ok(rectReads >= 1);

  ctrl.dispose();
});

test('R30-08a: 双栏含 _new 槽位且 parseLayout 仅返回过滤后的单 UUID 时优先保留 pathSlots 完整拓扑不坍缩', () => {
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const forkId = '99999999-9999-4999-8999-999999999999';

  const rightNewFilteredSlots = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: forkId,
    parseLayout: () => ({ panes: [uuidA], paneSlots: [uuidA] }),
    pathname: `/c/${uuidA}+_new`
  });
  assert.equal(rightNewFilteredSlots.inSplit, true);
  assert.equal(rightNewFilteredSlots.targetParam, `${forkId}+_new`);

  const leftNewFilteredSlots = turnBranch.resolveForkRouteTarget({
    sourceCascadeId: uuidA,
    newCascadeId: forkId,
    parseLayout: () => ({ panes: [uuidA], paneSlots: [uuidA] }),
    pathname: `/c/_new+${uuidA}`
  });
  assert.equal(leftNewFilteredSlots.inSplit, true);
  assert.equal(leftNewFilteredSlots.targetParam, `_new+${forkId}`);
});

test('R30-08b: 分叉飞行期间仅切换双栏 ?focused= 不误判丢弃，原地替换源槽位且不强抢另一侧焦点', async () => {
  const leftId = '11111111-1111-4111-8111-111111111111';
  const rightId = '22222222-2222-4222-8222-222222222222';
  const forkedLeftId = '33333333-3333-4333-8333-333333333333';

  let releaseFork = null;
  const navCalls = [];
  const service = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 } }, step: { case: 'userInput' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }
          ]
        }
      };
    },
    async forkConversation(req) {
      await new Promise((r) => { releaseFork = r; });
      return { newCascadeId: forkedLeftId, newProjectId: 'proj-split', forkedAtStepIndex: req.forkAtStepIndex };
    }
  };
  const router = {
    buildRouteTree() {},
    async navigate(arg) { navCalls.push(arg); }
  };

  const { doc, win } = createTurnBranchDom(`/c/${leftId}+${rightId}`, `?focused=${leftId}`);
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  doc.body.appendChild(tb);
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: leftId,
    status: 1,
    service,
    router
  });

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: win,
    t: (k) => k,
    parseLayout: () => ({ panes: [leftId, rightId], paneSlots: [leftId, rightId] })
  });

  const epochBefore = ctrl.getState().routeEpoch;
  const execPromise = ctrl.executeBranchForToolbar(tb);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(typeof releaseFork, 'function');

  win.location.search = `?focused=${rightId}`;
  win.location.href = `https://localhost/c/${leftId}+${rightId}?focused=${rightId}`;
  ctrl.notifyRouteChange();
  assert.equal(ctrl.getState().routeEpoch, epochBefore);

  releaseFork();
  const res = await execPromise;
  assert.equal(res.ok, true);
  assert.equal(res.deferredByRouteChange, undefined);
  assert.equal(res.navigated, true);
  assert.equal(navCalls.length, 1);
  assert.equal(navCalls[0].params.cascadeId, `${forkedLeftId}+${rightId}`);
  const nextSearch = navCalls[0].search({ focused: rightId, tab: 'chat' });
  assert.equal(nextSearch.focused, rightId);
  assert.equal(nextSearch.tab, 'chat');

  ctrl.dispose();
});

test('R30-08c: 分叉菜单在双栏左窗格按所属窗格右边界收敛防越过分割线，并支持 Windows -30000 最小化短路与 focus 唤醒', () => {
  const { doc, win } = createTurnBranchDom('/c/pane-left+pane-right', '?focused=pane-left');
  win.innerWidth = 1400;
  win.innerHeight = 860;

  const leftPane = doc.createElement('div');
  leftPane.setAttribute('data-testid', 'conversation-view');
  leftPane.setAttribute('data-cascade-id', 'pane-left');
  leftPane.__rect = { left: 0, top: 0, right: 700, bottom: 860, width: 700, height: 860 };

  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  leftPane.appendChild(tb);
  doc.body.appendChild(leftPane);

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: win,
    t: (k) => k
  });

  assert.equal(ctrl.syncToolbars(), 1);
  const moreBtn = tb.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`);
  assert.ok(moreBtn);
  moreBtn.__rect = { left: 620, top: 180, right: 648, bottom: 208, width: 28, height: 28 };

  ctrl.openMenuForButton(moreBtn, tb);
  const menuEl = doc.getElementById(turnBranch.MENU_ID);
  assert.ok(menuEl && !menuEl.hidden);
  const leftPos = parseInt(menuEl.style.left, 10);
  const menuWidth = Number(menuEl.offsetWidth || 180);
  assert.ok(leftPos + menuWidth <= 700 - 8, `左窗格菜单右边界 ${leftPos + menuWidth} 不得越过分割线`);
  assert.ok(leftPos >= 8);

  const tbLate = doc.createElement('div');
  tbLate.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const lateRow = doc.createElement('div');
  const lateCopy = doc.createElement('button');
  lateCopy.setAttribute('aria-label', 'Copy');
  lateRow.appendChild(lateCopy);
  tbLate.appendChild(lateRow);
  leftPane.appendChild(tbLate);

  win.screenX = -32000;
  win.screenY = -32000;
  ctrl.scheduleSyncToolbars(tbLate);
  assert.equal(win.flushRaf(), 0);
  assert.equal(tbLate.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`), null);

  win.screenX = -11520;
  win.screenY = 0;
  win.dispatch('focus');
  assert.ok(win.flushRaf() >= 1);
  assert.ok(tbLate.querySelector(`[${turnBranch.MORE_BTN_ATTR}="true"]`));

  ctrl.dispose();
  assert.equal(win.getListenerCount('focus'), 0);
});
