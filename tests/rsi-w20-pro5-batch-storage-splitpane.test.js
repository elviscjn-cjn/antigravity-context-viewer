'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AG_METER_TEST_MODE = '1';

const batchUi = require('../src/renderer/session-batch-manager.js');
const storageUi = require('../src/renderer/session-storage-ui.js');

function createRichDomEnv(options = {}) {
  let rectCallCount = 0;
  let elementFromPointCallCount = 0;
  let hitElement = null;
  let rafIdSeq = 1;
  const rafQueue = new Map();
  let timerIdSeq = 1;
  const timerQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const activeObservers = [];

  function parseSelector(selector) {
    return String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  function matchesSingleToken(el, token) {
    if (!el || el.nodeType !== 1 || !token) return false;
    const raw = token.trim();
    if (!raw) return false;

    const attrParts = [];
    let rest = raw.replace(/\[([^\]]+)\]/g, (_, inner) => {
      attrParts.push(inner);
      return '';
    });

    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      rest = rest.replace(idMatch[0], '');
    }

    const classMatches = Array.from(rest.matchAll(/\.([a-zA-Z0-9_@:/-]+)/g));
    if (classMatches.length > 0) {
      const elClasses = String(el.className || '').split(/\s+/).filter(Boolean);
      for (const cm of classMatches) {
        if (!elClasses.includes(cm[1])) return false;
      }
      rest = rest.replace(/\.([a-zA-Z0-9_@:/-]+)/g, '');
    }

    const tagName = rest.trim();
    if (tagName && tagName !== '*' && el.tagName.toLowerCase() !== tagName.toLowerCase()) {
      return false;
    }

    for (const part of attrParts) {
      const exact = part.match(/^([^=\]*~]+)="([^"]*)"(?:\s+i)?$/);
      if (exact) {
        const val = el.getAttribute(exact[1]);
        if (val === null) return false;
        const caseInsensitive = /\si$/.test(part);
        if (caseInsensitive) {
          if (String(val).toLowerCase() !== exact[2].toLowerCase()) return false;
        } else if (val !== exact[2]) {
          return false;
        }
        continue;
      }
      const contains = part.match(/^([^=\]*~]+)\*="([^"]*)"(?:\s+i)?$/);
      if (contains) {
        const val = el.getAttribute(contains[1]);
        if (val === null) return false;
        if (!String(val).toLowerCase().includes(contains[2].toLowerCase())) return false;
        continue;
      }
      if (el.getAttribute(part.trim()) === null) return false;
    }

    return true;
  }

  function matchesSelector(el, selector) {
    const groups = parseSelector(selector);
    for (const grp of groups) {
      const tokens = grp.split(/\s+/).filter(Boolean);
      if (tokens.length === 0) continue;
      if (!matchesSingleToken(el, tokens[tokens.length - 1])) continue;
      if (tokens.length === 1) return true;
      let ancestor = el.parentNode;
      let idx = tokens.length - 2;
      while (ancestor && idx >= 0) {
        if (matchesSingleToken(ancestor, tokens[idx])) idx -= 1;
        ancestor = ancestor.parentNode;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  class MockElement {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
      this._text = '';
      this._innerHTML = '';
      this._rect = rect || { left: 0, top: 0, right: 200, bottom: 32, width: 200, height: 32 };
      this.classList = {
        contains: (cls) => String(this.className || '').split(/\s+/).includes(cls),
        add: (...items) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const item of items) if (item) set.add(item);
          this.className = Array.from(set).join(' ');
        },
        remove: (...items) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const item of items) set.delete(item);
          this.className = Array.from(set).join(' ');
        }
      };
    }

    get parentElement() {
      return this.parentNode;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }

    get id() {
      return this.attrs.get('id') || '';
    }

    set id(val) {
      if (!val) this.attrs.delete('id');
      else this.attrs.set('id', String(val));
    }

    get className() {
      return this.attrs.get('class') || '';
    }

    set className(val) {
      if (!val) this.attrs.delete('class');
      else this.attrs.set('class', String(val));
    }

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._innerHTML = '';
      this._text = String(val ?? '');
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = '';
      const raw = String(val ?? '');
      this._innerHTML = raw;
      const tagRe = /<(svg|span|div|button)([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match;
      while ((match = tagRe.exec(raw)) !== null) {
        const child = new MockElement(match[1]);
        const attrPart = match[2] || '';
        const innerPart = match[3] || '';
        for (const am of attrPart.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
          child.setAttribute(am[1], am[2]);
        }
        if (match[1].toLowerCase() === 'svg') child._innerHTML = innerPart;
        else child.textContent = innerPart.replace(/<[^>]+>/g, '');
        this.appendChild(child);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this.attrs.set(key, val);
    }

    getAttribute(k) {
      const key = String(k);
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }

    removeAttribute(k) {
      this.attrs.delete(String(k));
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      if (!ref) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(ref);
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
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
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    getBoundingClientRect() {
      rectCallCount += 1;
      return { ...this._rect };
    }

    focus() {
      doc.activeElement = this;
    }

    blur() {
      if (doc.activeElement === this) doc.activeElement = doc.body;
      this.dispatchEvent({ type: 'blur', target: this });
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
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const fn of Array.from(this.listeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      this.options = null;
    }
    observe(target, opts) {
      this.target = target;
      this.options = opts || {};
      this.connected = true;
      if (!activeObservers.includes(this)) activeObservers.push(this);
    }
    disconnect() {
      this.connected = false;
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      return new MockElement(tag);
    },
    getElementById(id) {
      return this.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return this.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return this.documentElement.querySelectorAll(sel);
    },
    elementFromPoint() {
      elementFromPointCallCount += 1;
      return hitElement;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const fn of Array.from(docListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  doc.documentElement.clientWidth = options.innerWidth || 1440;
  doc.documentElement.clientHeight = options.innerHeight || 900;

  const win = {
    innerWidth: options.innerWidth || 1440,
    innerHeight: options.innerHeight || 900,
    document: doc,
    location: {
      pathname: options.pathname || '/',
      search: options.search || '',
      hash: options.hash || ''
    },
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = rafIdSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = timerIdSeq++;
      timerQueue.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = { ...ev };
      for (const fn of Array.from(winListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };

  return {
    MockElement,
    doc,
    win,
    activeObservers,
    setHitElement(el) { hitElement = el; },
    getRectCallCount() { return rectCallCount; },
    resetRectCallCount() { rectCallCount = 0; },
    getElementFromPointCallCount() { return elementFromPointCallCount; },
    resetElementFromPointCallCount() { elementFromPointCallCount = 0; },
    getPendingRafCount() { return rafQueue.size; },
    flushOneRafFrame() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(Date.now());
      return entries.length;
    },
    flushAllTimers() {
      const entries = Array.from(timerQueue.entries());
      timerQueue.clear();
      for (const [, item] of entries) item.cb();
      return entries.length;
    },
    triggerAttributeMutation(target, attributeName) {
      for (const obs of activeObservers) {
        if (!obs.connected) continue;
        if (obs.options?.attributes) {
          const filter = obs.options.attributeFilter;
          if (!Array.isArray(filter) || filter.includes(attributeName)) {
            obs.cb([{ type: 'attributes', target, attributeName, addedNodes: [] }]);
          }
        }
      }
    }
  };
}

test('R20-11: 主聊天区与代码编辑器按住 Ctrl 高频移动时零 elementFromPoint 与零同步布局回流', () => {
  const env = createRichDomEnv();
  const sidebar = new env.MockElement('div', { left: 0, top: 0, right: 260, bottom: 900, width: 260, height: 900 });
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  env.doc.body.appendChild(sidebar);

  const row = new env.MockElement('div', { left: 8, top: 48, right: 252, bottom: 84, width: 244, height: 36 });
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001');
  row.textContent = 'Sidebar Session';
  sidebar.appendChild(row);

  const convView = new env.MockElement('div', { left: 260, top: 0, right: 1440, bottom: 900, width: 1180, height: 900 });
  convView.setAttribute('data-testid', 'conversation-view');
  const codeEditor = new env.MockElement('div', { left: 320, top: 120, right: 1380, bottom: 780, width: 1060, height: 660 });
  codeEditor.className = 'monaco-editor';
  const codeToken = new env.MockElement('span', { left: 420, top: 240, right: 520, bottom: 260, width: 100, height: 20 });
  codeEditor.appendChild(codeToken);
  convView.appendChild(codeEditor);
  env.doc.body.appendChild(convView);

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.start();
  env.setHitElement(row);
  env.resetRectCallCount();
  env.resetElementFromPointCallCount();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });

  for (let i = 0; i < 80; i += 1) {
    const x = 420 + (i % 40) * 4;
    const y = 240 + (i % 20) * 6;
    env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: x, clientY: y, target: codeToken });
    env.doc.dispatchEvent({ type: 'pointerover', ctrlKey: true, buttons: 0, clientX: x, clientY: y, target: codeToken });
  }

  assert.equal(env.getElementFromPointCallCount(), 0);
  assert.equal(env.getRectCallCount(), 0);
  assert.equal(ctrl.getStats().hasPendingCtrlHoverSweep, false);
  assert.equal(ctrl.getSelectedIds().length, 0);

  for (let i = 0; i < 50; i += 1) {
    const x = 680 + i * 3;
    const y = 320 + i * 2;
    env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: x, clientY: y, target: env.doc.body });
    env.doc.dispatchEvent({ type: 'pointerover', ctrlKey: true, buttons: 0, clientX: x, clientY: y, target: env.doc.body });
  }

  assert.equal(env.getElementFromPointCallCount(), 0);
  assert.ok(env.getRectCallCount() <= 2);
  assert.equal(ctrl.getStats().hasPendingCtrlHoverSweep, false);

  ctrl.dispose();
});

test('R20-11: 侧栏容器内 pointermove 与 pointerover 双通道经单帧 rAF 合并且松开 Ctrl 立即取消', () => {
  const env = createRichDomEnv();
  const sidebar = new env.MockElement('div', { left: 0, top: 0, right: 260, bottom: 900, width: 260, height: 900 });
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  env.doc.body.appendChild(sidebar);

  const r1 = new env.MockElement('div', { left: 8, top: 48, right: 252, bottom: 84, width: 244, height: 36 });
  r1.setAttribute('data-testid', 'conversation-row-sidebar');
  r1.setAttribute('data-cascade-id', 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001');
  r1.textContent = 'Row 1';
  const r2 = new env.MockElement('div', { left: 8, top: 88, right: 252, bottom: 124, width: 244, height: 36 });
  r2.setAttribute('data-testid', 'conversation-row-sidebar');
  r2.setAttribute('data-cascade-id', 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002');
  r2.textContent = 'Row 2';
  sidebar.appendChild(r1);
  sidebar.appendChild(r2);

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.start();
  env.resetElementFromPointCallCount();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setHitElement(r1);

  for (let i = 0; i < 12; i += 1) {
    env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 60 + i, target: sidebar });
    env.doc.dispatchEvent({ type: 'pointerover', ctrlKey: true, buttons: 0, clientX: 60, clientY: 60 + i, target: sidebar });
  }

  assert.equal(env.getElementFromPointCallCount(), 0);
  assert.equal(env.getPendingRafCount(), 1);
  assert.equal(ctrl.getStats().hasPendingCtrlHoverSweep, true);

  env.flushOneRafFrame();
  assert.equal(env.getElementFromPointCallCount(), 1);

  env.setHitElement(r2);
  for (let i = 0; i < 8; i += 1) {
    env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 100 + i, target: sidebar });
    env.doc.dispatchEvent({ type: 'pointerover', ctrlKey: true, buttons: 0, clientX: 60, clientY: 100 + i, target: sidebar });
  }
  env.flushOneRafFrame();

  assert.equal(env.getElementFromPointCallCount(), 2);
  assert.deepEqual(ctrl.getSelectedIds(), [
    'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',
    'bbbbbbbb-bbbb-4bbb-8bbb-000000000002'
  ]);

  env.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 112, target: sidebar });
  assert.equal(ctrl.getStats().hasPendingCtrlHoverSweep, true);
  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(ctrl.getStats().hasPendingCtrlHoverSweep, false);
  env.flushOneRafFrame();
  assert.equal(env.getElementFromPointCallCount(), 2);

  ctrl.dispose();
});

test('R20-11: extractRowSessionId 禁止对无真实 UUID 同名行回退生成 title 伪 ID 并隔离勾选与批量删除', () => {
  const env = createRichDomEnv();
  const sidebar = new env.MockElement('div', { left: 0, top: 0, right: 260, bottom: 900, width: 260, height: 900 });
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  env.doc.body.appendChild(sidebar);

  const dupNoIdA = new env.MockElement('div');
  dupNoIdA.setAttribute('data-testid', 'conversation-row-sidebar');
  const titleA = new env.MockElement('span');
  titleA.className = 'truncate';
  titleA.textContent = '同名未解析会话';
  dupNoIdA.appendChild(titleA);

  const dupNoIdB = new env.MockElement('div');
  dupNoIdB.setAttribute('data-testid', 'conversation-row-sidebar');
  const titleB = new env.MockElement('span');
  titleB.className = 'truncate';
  titleB.textContent = '同名未解析会话';
  dupNoIdB.appendChild(titleB);

  const blankHrefRow = new env.MockElement('div');
  blankHrefRow.setAttribute('data-testid', 'conversation-row-sidebar');
  const blankLink = new env.MockElement('a');
  blankLink.setAttribute('href', '/c/_new');
  blankLink.textContent = '新建会话';
  blankHrefRow.appendChild(blankLink);

  const realRow = new env.MockElement('div');
  realRow.setAttribute('data-testid', 'conversation-row-sidebar');
  realRow.setAttribute('data-cascade-id', 'cccccccc-cccc-4ccc-8ccc-000000000001');
  const realTitle = new env.MockElement('span');
  realTitle.className = 'truncate';
  realTitle.textContent = '同名未解析会话';
  realRow.appendChild(realTitle);

  sidebar.appendChild(dupNoIdA);
  sidebar.appendChild(dupNoIdB);
  sidebar.appendChild(blankHrefRow);
  sidebar.appendChild(realRow);

  assert.equal(batchUi.extractRowSessionId(dupNoIdA), '');
  assert.equal(batchUi.extractRowSessionId(dupNoIdB), '');
  assert.equal(batchUi.extractRowSessionId(blankHrefRow), '');
  assert.equal(batchUi.extractRowSessionId(realRow), 'cccccccc-cccc-4ccc-8ccc-000000000001');

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.start();

  assert.equal(dupNoIdA.querySelector('[data-ag-batch-checkbox="true"]'), null);
  assert.equal(dupNoIdB.querySelector('[data-ag-batch-checkbox="true"]'), null);
  assert.equal(blankHrefRow.querySelector('[data-ag-batch-checkbox="true"]'), null);
  assert.ok(realRow.querySelector('[data-ag-batch-checkbox="true"]'));

  ctrl.selectAllVisible();
  assert.deepEqual(ctrl.getSelectedIds(), ['cccccccc-cccc-4ccc-8ccc-000000000001']);

  ctrl.dispose();
});

test('R20-11: 批量标签输入框与迁移弹窗补齐 isComposing 与 keyCode 229 输入法守卫', async () => {
  const env = createRichDomEnv();
  const sidebar = new env.MockElement('div', { left: 0, top: 0, right: 260, bottom: 900, width: 260, height: 900 });
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = new env.MockElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'dddddddd-dddd-4ddd-8ddd-000000000001');
  sidebar.appendChild(row);
  env.doc.body.appendChild(sidebar);

  const actions = [];
  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async (payload) => {
      actions.push(payload);
      return { ok: true, count: 1, confirmToken: 'tok-1', preview: { count: 1, totalBytes: 1024, backupDir: 'D:/tmp/bak' } };
    }
  });
  ctrl.start();
  ctrl.selectSession('dddddddd-dddd-4ddd-8ddd-000000000001');

  const tagsBtn = env.doc.querySelector('[data-testid="ag-batch-act-tags"]');
  tagsBtn.dispatchEvent({ type: 'click' });
  const tagInput = env.doc.querySelector('[data-testid="ag-batch-tag-input"]');
  const tagsPanel = env.doc.querySelector('[data-testid="ag-batch-tags-panel"]');
  assert.equal(tagsPanel.hidden, false);

  tagInput.focus();
  tagInput.value = '核心标签';
  tagInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  tagInput.dispatchEvent({ type: 'keydown', key: 'Enter', keyCode: 229 });
  tagInput.dispatchEvent({ type: 'compositionstart' });
  tagInput.dispatchEvent({ type: 'keydown', key: 'Enter' });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229, target: tagInput });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: tagInput });

  assert.equal(actions.length, 0);
  assert.equal(tagsPanel.hidden, false);
  assert.equal(ctrl.isSelectionMode(), true);

  tagInput.blur();
  tagInput.dispatchEvent({ type: 'keydown', key: 'Enter' });
  await new Promise((resolve) => setImmediate(resolve));
  const tagActions = actions.filter((a) => a.action === 'update_tags');
  assert.equal(tagActions.length, 1);
  assert.deepEqual(tagActions[0].tags, ['核心标签']);

  if (ctrl.getSelectedIds().length === 0) {
    ctrl.selectSession('dddddddd-dddd-4ddd-8ddd-000000000001');
  }
  await ctrl.openConfirmDialog('migrate');
  const modalBackdrop = env.doc.querySelector('[data-testid="ag-batch-confirm-dialog"]');
  const migrateInput = env.doc.querySelector('[data-testid="ag-batch-migrate-target-input"]');
  assert.equal(modalBackdrop.hidden, false);

  migrateInput.focus();
  migrateInput.dispatchEvent({ type: 'compositionstart' });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229, target: migrateInput });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: migrateInput });
  assert.equal(modalBackdrop.hidden, false);

  migrateInput.dispatchEvent({ type: 'compositionend' });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: migrateInput });
  assert.equal(modalBackdrop.hidden, true);

  ctrl.dispose();
});

test('R20-11: Antigravity 2.43.1 双栏右屏存储体积胶囊精准挂载右栏并在焦点切换时干净迁移', () => {
  const leftId = '11111111-2222-4333-8444-aaaaaaaaaaaa';
  const rightId = '55555555-6666-4777-8888-bbbbbbbbbbbb';
  const env = createRichDomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });

  const leftPane = new env.MockElement('div');
  leftPane.setAttribute('data-pane-id', 'pane-left');
  leftPane.setAttribute('data-cascade-id', leftId);
  leftPane.setAttribute('data-focused', 'false');
  const leftHeader = new env.MockElement('div');
  leftHeader.className = 'flex items-center @container/titlebar';
  const leftToolbar = new env.MockElement('div');
  leftToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  leftHeader.appendChild(leftToolbar);
  leftPane.appendChild(leftHeader);

  const rightPane = new env.MockElement('div');
  rightPane.setAttribute('data-pane-id', 'pane-right');
  rightPane.setAttribute('data-cascade-id', rightId);
  rightPane.setAttribute('data-focused', 'true');
  const rightHeader = new env.MockElement('div');
  rightHeader.className = 'flex items-center @container/titlebar';
  const rightToolbar = new env.MockElement('div');
  rightToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  rightHeader.appendChild(rightToolbar);
  rightPane.appendChild(rightHeader);

  env.doc.body.appendChild(leftPane);
  env.doc.body.appendChild(rightPane);

  const snapshot = {
    totals: {
      totalBytes: 15 * 1024 * 1024,
      transcriptBytes: 5 * 1024 * 1024,
      mediaBytes: 6 * 1024 * 1024,
      tempSystemBytes: 2 * 1024 * 1024,
      artifactOtherBytes: 2 * 1024 * 1024,
      reclaimableBytes: 8 * 1024 * 1024,
      sessionCount: 2
    },
    sessions: [
      {
        conversationId: leftId,
        title: 'Left Pane Session',
        totalBytes: 3 * 1024 * 1024,
        transcriptBytes: 1 * 1024 * 1024,
        mediaBytes: 1 * 1024 * 1024,
        tempSystemBytes: 512 * 1024,
        artifactOtherBytes: 512 * 1024,
        reclaimableBytes: 1536 * 1024,
        fileCount: 4
      },
      {
        conversationId: rightId,
        title: 'Right Pane Session',
        totalBytes: 12 * 1024 * 1024,
        transcriptBytes: 4 * 1024 * 1024,
        mediaBytes: 5 * 1024 * 1024,
        tempSystemBytes: 1536 * 1024,
        artifactOtherBytes: 1536 * 1024,
        reclaimableBytes: 6656 * 1024,
        fileCount: 11
      }
    ]
  };

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    initialSnapshot: snapshot
  });
  ctrl.start();

  const pillWrap = env.doc.getElementById('ag-topbar-storage-wrap');
  assert.ok(pillWrap);
  assert.equal(pillWrap.parentElement, rightToolbar);
  assert.equal(leftToolbar.querySelector('#ag-topbar-storage-wrap'), null);
  assert.equal(pillWrap.getAttribute('data-session-id'), rightId);
  assert.match(pillWrap.textContent, /12\.0 MB/);

  rightPane.setAttribute('data-focused', 'false');
  leftPane.setAttribute('data-focused', 'true');
  env.win.location.search = `?focused=${leftId}`;
  env.triggerAttributeMutation(leftPane, 'data-focused');
  env.flushAllTimers();
  env.flushOneRafFrame();

  const migratedWrap = env.doc.getElementById('ag-topbar-storage-wrap');
  assert.ok(migratedWrap);
  assert.equal(migratedWrap.parentElement, leftToolbar);
  assert.equal(rightToolbar.querySelector('#ag-topbar-storage-wrap'), null);
  assert.equal(migratedWrap.getAttribute('data-session-id'), leftId);
  assert.match(migratedWrap.textContent, /3\.0 MB/);

  env.win.location.search = '';
  leftPane.setAttribute('data-focused', 'false');
  rightPane.setAttribute('data-focused', 'true');
  ctrl.syncTopbarPill();
  assert.equal(migratedWrap.parentElement, rightToolbar);
  assert.equal(leftToolbar.querySelector('#ag-topbar-storage-wrap'), null);
  assert.equal(migratedWrap.getAttribute('data-session-id'), rightId);
  assert.match(migratedWrap.textContent, /12\.0 MB/);

  ctrl.dispose();
});

test('R20-11: 双栏仅存在扁平多 pane-titlebar-toolbar 时按 focused 路由槽位精准落位右栏', () => {
  const leftId = '22222222-3333-4444-8555-cccccccccccc';
  const rightId = '66666666-7777-4888-8999-dddddddddddd';
  const env = createRichDomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });

  const leftHeader = new env.MockElement('div');
  leftHeader.className = 'flex @container/titlebar';
  const leftToolbar = new env.MockElement('div');
  leftToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  leftHeader.appendChild(leftToolbar);

  const rightHeader = new env.MockElement('div');
  rightHeader.className = 'flex @container/titlebar';
  const rightToolbar = new env.MockElement('div');
  rightToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  rightHeader.appendChild(rightToolbar);

  env.doc.body.appendChild(leftHeader);
  env.doc.body.appendChild(rightHeader);

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    initialSnapshot: {
      totals: { totalBytes: 9 * 1024 * 1024, sessionCount: 2 },
      sessions: [
        { conversationId: leftId, title: 'Slot 0', totalBytes: 2 * 1024 * 1024, fileCount: 2 },
        { conversationId: rightId, title: 'Slot 1', totalBytes: 7 * 1024 * 1024, fileCount: 6 }
      ]
    }
  });
  ctrl.start();

  const pillWrap = env.doc.getElementById('ag-topbar-storage-wrap');
  assert.ok(pillWrap);
  assert.equal(pillWrap.parentElement, rightToolbar);
  assert.equal(leftToolbar.querySelector('#ag-topbar-storage-wrap'), null);
  assert.equal(pillWrap.getAttribute('data-session-id'), rightId);

  env.win.location.search = `?focused=${leftId}`;
  ctrl.syncTopbarPill();
  assert.equal(pillWrap.parentElement, leftToolbar);
  assert.equal(rightToolbar.querySelector('#ag-topbar-storage-wrap'), null);
  assert.equal(pillWrap.getAttribute('data-session-id'), leftId);

  ctrl.dispose();
});

test('R20-11: 存储清理中心 searchInput 失焦重置 searchComposing 且 Escape 遵循 isComposing 与 keyCode 229 守卫', () => {
  const sid = '77777777-8888-4999-8aaa-eeeeeeeeeeee';
  const env = createRichDomEnv({ pathname: `/c/${sid}` });

  const header = new env.MockElement('div');
  header.className = 'flex @container/titlebar';
  const toolbar = new env.MockElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  header.appendChild(toolbar);
  env.doc.body.appendChild(header);

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    initialSnapshot: {
      totals: { totalBytes: 4 * 1024 * 1024, reclaimableBytes: 2 * 1024 * 1024, sessionCount: 1 },
      sessions: [
        { conversationId: sid, title: '清理测试会话', totalBytes: 4 * 1024 * 1024, reclaimableBytes: 2 * 1024 * 1024, fileCount: 5 }
      ]
    }
  });
  ctrl.start();

  const topbarPill = env.doc.getElementById('ag-topbar-storage-pill');
  const topbarPopover = env.doc.getElementById('ag-topbar-storage-popover');
  topbarPill.dispatchEvent({ type: 'click' });
  assert.equal(topbarPopover.getAttribute('data-open'), 'true');
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(topbarPopover.getAttribute('data-open'), 'true');
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(topbarPopover.getAttribute('data-open'), null);

  ctrl.openCleanupCenter({ refreshOnOpen: false });
  const modalRoot = env.doc.getElementById('ag-storage-cleanup-modal');
  const searchInput = env.doc.getElementById('ag-scc-search-input');
  assert.ok(modalRoot);
  assert.ok(searchInput);

  searchInput.focus();
  searchInput.dispatchEvent({ type: 'compositionstart' });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, target: searchInput });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229, target: searchInput });
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: searchInput });
  assert.ok(env.doc.getElementById('ag-storage-cleanup-modal'));

  searchInput.blur();
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: env.doc.body });
  assert.equal(env.doc.getElementById('ag-storage-cleanup-modal'), null);

  ctrl.dispose();
});
