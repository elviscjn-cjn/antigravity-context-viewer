'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const batchUi = require('../src/renderer/session-batch-manager.js');

function createR34BatchDomEnv(options = {}) {
  const counters = {
    rectCalls: 0,
    closestCalls: 0,
    elementFromPointCalls: 0
  };
  let rafIdSeq = 1;
  const rafQueue = new Map();
  let timerIdSeq = 1;
  const timerQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const activeObservers = new Set();
  let hitElement = null;
  let visibilityStateValue = options.visibilityState || 'visible';

  function splitSelectorGroups(selector) {
    const out = [];
    let buf = '';
    let depth = 0;
    const raw = String(selector || '');
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (ch === '[' || ch === '(') depth += 1;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function matchesSimpleToken(el, part) {
    if (!el || el.nodeType !== 1) return false;
    const token = String(part || '').trim();
    if (!token) return false;
    if (token === '*') return true;

    let rest = token;
    const attrRe = /\[([^\]=*^$~]+)(?:([*^$~]?=)"([^"]*)"(?:\s*i)?)?\]/g;
    let am;
    while ((am = attrRe.exec(token)) !== null) {
      const attrName = am[1].trim();
      const op = am[2];
      const expected = am[3] ?? '';
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (actual === null) {
        return false;
      } else if (op === '=' && actual !== expected) {
        return false;
      } else if (op === '*=' && !actual.toLowerCase().includes(expected.toLowerCase())) {
        return false;
      } else if (op === '^=' && !actual.toLowerCase().startsWith(expected.toLowerCase())) {
        return false;
      } else if (op === '$=' && !actual.toLowerCase().endsWith(expected.toLowerCase())) {
        return false;
      }
      rest = rest.replace(am[0], '');
    }

    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      rest = rest.replace(idMatch[0], '');
    }

    const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsToken of clsMatches) {
      const clsName = clsToken.slice(1);
      const classTokens = String(el.className || '').split(/\s+/).filter(Boolean);
      if (!classTokens.includes(clsName)) return false;
      rest = rest.replace(clsToken, '');
    }

    const tagName = rest.trim();
    if (tagName && el.tagName.toLowerCase() !== tagName.toLowerCase()) {
      return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = splitSelectorGroups(selector);
    for (const grp of groups) {
      if (!grp.includes(' ')) {
        if (matchesSimpleToken(el, grp)) return true;
        continue;
      }
      const parts = grp.split(/\s+/).filter(Boolean);
      if (!matchesSimpleToken(el, parts[parts.length - 1])) continue;
      let ancestor = el.parentElement;
      let idx = parts.length - 2;
      while (ancestor && idx >= 0) {
        if (matchesSimpleToken(ancestor, parts[idx])) idx -= 1;
        ancestor = ancestor.parentElement;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
    }
    observe(target, obsOpts) {
      this.target = target;
      this.options = obsOpts || {};
      activeObservers.add(this);
    }
    disconnect() {
      activeObservers.delete(this);
      this.target = null;
    }
  }

  class MockElement {
    constructor(tagName, rect = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.id = '';
      this.className = '';
      this._text = '';
      this._html = '';
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.style = {};
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.listeners = new Map();
      this._rect = rect || { left: 0, top: 0, right: 260, bottom: 720, width: 260, height: 720 };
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

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((ch) => ch.textContent).join('');
    }

    set textContent(v) {
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = String(v ?? '');
      this._html = this._text;
    }

    get innerHTML() {
      return this._html;
    }

    set innerHTML(v) {
      this._html = String(v ?? '');
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = this._html.replace(/<[^>]+>/g, '');
      const spanRe = /<span\b([^>]*)>([^<]*)<\/span>/gi;
      let sm;
      while ((sm = spanRe.exec(this._html)) !== null) {
        const sp = new MockElement('span');
        const attrBlock = sm[1] || '';
        const attrPairRe = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
        let ap;
        while ((ap = attrPairRe.exec(attrBlock)) !== null) {
          sp.setAttribute(ap[1], ap[2]);
        }
        sp.textContent = sm[2] || '';
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'id' && this.id) return this.id;
      if (key === 'class' && this.className) return this.className;
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }

    hasAttribute(k) {
      return this.getAttribute(k) !== null;
    }

    removeAttribute(k) {
      const key = String(k);
      this.attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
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
      counters.closestCalls += 1;
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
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

    addEventListener(type, fn) {
      const key = String(type);
      if (!this.listeners.has(key)) this.listeners.set(key, new Set());
      this.listeners.get(key).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(String(type))?.delete(fn);
    }

    dispatchEvent(ev) {
      const event = {
        target: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.immediateStopped = true; },
        ...ev
      };
      for (const fn of Array.from(this.listeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }

    getBoundingClientRect() {
      counters.rectCalls += 1;
      return { ...this._rect };
    }

    focus() {
      doc.activeElement = this;
    }

    click() {
      return this.dispatchEvent({ type: 'click' });
    }
  }

  const doc = {
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    get visibilityState() {
      return visibilityStateValue;
    },
    set visibilityState(val) {
      visibilityStateValue = String(val || 'visible');
    },
    get hidden() {
      return visibilityStateValue === 'hidden';
    },
    set hidden(flag) {
      visibilityStateValue = flag ? 'hidden' : 'visible';
    },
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
      counters.elementFromPointCalls += 1;
      return hitElement;
    },
    addEventListener(type, fn) {
      const key = String(type);
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(String(type))?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = {
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.immediateStopped = true; },
        ...ev
      };
      for (const fn of Array.from(docListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };

  const innerWidth = options.innerWidth || 1440;
  const innerHeight = options.innerHeight || 900;

  doc.documentElement = new MockElement('html', { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight });
  doc.head = new MockElement('head');
  doc.body = new MockElement('body', { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight });
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = innerWidth;
  doc.documentElement.clientHeight = innerHeight;

  const win = {
    innerWidth,
    innerHeight,
    screenX: Number(options.screenX ?? 40),
    screenY: Number(options.screenY ?? 40),
    screenLeft: Number(options.screenLeft ?? options.screenX ?? 40),
    screenTop: Number(options.screenTop ?? options.screenY ?? 40),
    navigator: Object.prototype.hasOwnProperty.call(options, 'navigator')
      ? options.navigator
      : { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    document: doc,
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
      const key = String(type);
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(String(type))?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = { ...ev };
      for (const fn of Array.from(winListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };
  doc.defaultView = win;

  const leftSidebar = new MockElement('aside', { left: 0, top: 0, right: 260, bottom: innerHeight, width: 260, height: innerHeight });
  leftSidebar.setAttribute('data-testid', 'left-sidebar');
  doc.body.appendChild(leftSidebar);

  const sidebarList = new MockElement('div', { left: 0, top: 36, right: 260, bottom: innerHeight, width: 260, height: innerHeight - 36 });
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  leftSidebar.appendChild(sidebarList);

  function addSidebarRow(sessionId, index = 0, title = sessionId) {
    const top = 48 + index * 34;
    const row = new MockElement('div', { left: 8, top, right: 252, bottom: top + 30, width: 244, height: 30 });
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sessionId);
    const titleSpan = new MockElement('span', { left: 32, top: top + 4, right: 230, bottom: top + 24, width: 198, height: 20 });
    titleSpan.className = 'truncate';
    titleSpan.textContent = title;
    row.appendChild(titleSpan);
    sidebarList.appendChild(row);
    return row;
  }

  function emitMutations(records) {
    for (const obs of Array.from(activeObservers)) {
      obs.cb(records, obs);
    }
  }

  function flushOneRafFrame() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(Date.now());
    }
    return entries.length;
  }

  function flushAllTimers() {
    const entries = Array.from(timerQueue.entries());
    timerQueue.clear();
    for (const [, item] of entries) {
      item.cb();
    }
    return entries.length;
  }

  function resetCounters() {
    counters.rectCalls = 0;
    counters.closestCalls = 0;
    counters.elementFromPointCalls = 0;
  }

  return {
    doc,
    win,
    MockElement,
    leftSidebar,
    sidebarList,
    counters,
    addSidebarRow,
    emitMutations,
    flushOneRafFrame,
    flushAllTimers,
    resetCounters,
    setHitElement(el) { hitElement = el; },
    getPendingRafCount() { return rafQueue.size; },
    getPendingTimerCount() { return timerQueue.size; },
    getWinListenerCount(type) { return winListeners.get(type)?.size || 0; },
    getDocListenerCount(type) { return docListeners.get(type)?.size || 0; }
  };
}

test('R34-09 P1-1a: 主编辑区与代码区按住修饰键 120Hz 高刷移动鼠标通过 X 轴缓存边界 O(1) 快跳，零 closest 与零回流', () => {
  const env = createR34BatchDomEnv({ innerWidth: 1440, innerHeight: 900 });
  const row1 = env.addSidebarRow('a1111111-1111-4111-8111-000000000001', 0, 'Session One');
  const row2 = env.addSidebarRow('a1111111-1111-4111-8111-000000000002', 1, 'Session Two');

  const mainPane = new env.MockElement('div', { left: 260, top: 0, right: 1440, bottom: 900, width: 1180, height: 900 });
  mainPane.setAttribute('data-testid', 'conversation-view');
  const editorRoot = new env.MockElement('div', { left: 280, top: 40, right: 1420, bottom: 740, width: 1140, height: 700 });
  editorRoot.className = 'monaco-editor';
  const lineLayer = new env.MockElement('div', { left: 280, top: 100, right: 1400, bottom: 124, width: 1120, height: 24 });
  const codeToken = new env.MockElement('span', { left: 420, top: 102, right: 510, bottom: 122, width: 90, height: 20 });
  codeToken.className = 'mtk1';
  codeToken.textContent = 'const fastSkip = true;';
  lineLayer.appendChild(codeToken);
  editorRoot.appendChild(lineLayer);
  mainPane.appendChild(editorRoot);
  env.doc.body.appendChild(mainPane);

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();
  env.resetCounters();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });

  for (let frame = 0; frame < 240; frame += 1) {
    const clientX = 320 + ((frame * 17) % 1060);
    const clientY = 80 + ((frame * 11) % 620);
    env.doc.dispatchEvent({
      type: 'pointermove',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      buttons: frame % 3 === 0 ? 1 : 0,
      clientX,
      clientY,
      target: codeToken
    });
    env.doc.dispatchEvent({
      type: 'pointerover',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      buttons: 0,
      clientX,
      clientY,
      target: codeToken
    });
  }

  assert.equal(env.counters.closestCalls, 0);
  assert.equal(env.counters.elementFromPointCalls, 0);
  assert.equal(env.counters.rectCalls, 0);
  assert.equal(ctrl.getSelectedIds().length, 0);

  env.setHitElement(row1);
  env.doc.dispatchEvent({
    type: 'pointermove',
    ctrlKey: true,
    buttons: 0,
    clientX: 110,
    clientY: 60,
    target: row1
  });
  env.setHitElement(row2);
  env.doc.dispatchEvent({
    type: 'pointermove',
    ctrlKey: true,
    buttons: 0,
    clientX: 112,
    clientY: 96,
    target: row2
  });

  assert.deepEqual(ctrl.getSelectedIds(), [
    'a1111111-1111-4111-8111-000000000001',
    'a1111111-1111-4111-8111-000000000002'
  ]);

  ctrl.dispose();
});

test('R34-09 P1-1b: MutationObserver 识别 Windows screenX/Y <= -30000 离屏最小化休眠并在 focus / visibilitychange 唤醒补刷', () => {
  const env = createR34BatchDomEnv({ innerWidth: 1440, innerHeight: 900, screenX: 80, screenY: 60 });
  env.addSidebarRow('b1111111-1111-4111-8111-000000000001', 0, 'Initial Row');

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();
  assert.equal(ctrl.getStats().isWindowSleeping, false);
  assert.equal(env.getWinListenerCount('focus'), 1);
  assert.equal(env.getDocListenerCount('visibilitychange'), 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  assert.equal(env.doc.visibilityState, 'visible');
  assert.equal(ctrl.getStats().isWindowSleeping, true);

  env.resetCounters();
  const rowAddedWhileMinimized = env.addSidebarRow('b1111111-1111-4111-8111-000000000002', 1, 'Minimized New Row');
  env.emitMutations([{ target: env.sidebarList, addedNodes: [rowAddedWhileMinimized] }]);

  assert.equal(ctrl.getStats().deferredMutationSyncOnWake, true);
  assert.equal(env.getPendingTimerCount(), 0);
  assert.equal(env.getPendingRafCount(), 0);
  assert.equal(env.counters.closestCalls, 0);
  assert.equal(rowAddedWhileMinimized.querySelector('[data-ag-batch-checkbox="true"]'), null);

  env.win.screenX = 100;
  env.win.screenY = 90;
  env.win.screenLeft = 100;
  env.win.screenTop = 90;
  env.win.dispatchEvent({ type: 'focus' });

  assert.equal(env.getPendingRafCount(), 1);
  env.flushOneRafFrame();

  assert.ok(rowAddedWhileMinimized.querySelector('[data-ag-batch-checkbox="true"]'));
  assert.equal(ctrl.getStats().deferredMutationSyncOnWake, false);

  env.doc.visibilityState = 'hidden';
  assert.equal(ctrl.getStats().isWindowSleeping, true);
  const rowAddedWhileHidden = env.addSidebarRow('b1111111-1111-4111-8111-000000000003', 2, 'Hidden Tab Row');
  env.emitMutations([{ target: env.sidebarList, addedNodes: [rowAddedWhileHidden] }]);
  assert.equal(env.getPendingTimerCount(), 0);
  assert.equal(rowAddedWhileHidden.querySelector('[data-ag-batch-checkbox="true"]'), null);

  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.getPendingRafCount(), 1);
  env.flushOneRafFrame();
  assert.ok(rowAddedWhileHidden.querySelector('[data-ag-batch-checkbox="true"]'));

  ctrl.dispose();
  assert.equal(env.getWinListenerCount('focus'), 0);
  assert.equal(env.getDocListenerCount('visibilitychange'), 0);
});

test('R34-09 P1-2: Antigravity 2.43.1 左右双栏动作坞按联合视口 [minLeft, maxRight] 居中并按最高 .surface-composer 防遮挡抬升', () => {
  const env = createR34BatchDomEnv({ innerWidth: 1440, innerHeight: 900 });
  const rowA = env.addSidebarRow('c1111111-1111-4111-8111-000000000001', 0, 'Split Pane Session');

  const leftConv = new env.MockElement('div', { left: 260, top: 0, right: 850, bottom: 900, width: 590, height: 900 });
  leftConv.setAttribute('data-testid', 'conversation-view');
  const leftSurfaceComposer = new env.MockElement('div', { left: 280, top: 804, right: 830, bottom: 880, width: 550, height: 76 });
  leftSurfaceComposer.className = 'surface-composer rounded-2xl';
  const leftTextarea = new env.MockElement('textarea', { left: 292, top: 816, right: 818, bottom: 868, width: 526, height: 52 });
  leftSurfaceComposer.appendChild(leftTextarea);
  leftConv.appendChild(leftSurfaceComposer);
  env.doc.body.appendChild(leftConv);

  const rightConv = new env.MockElement('div', { left: 850, top: 0, right: 1440, bottom: 900, width: 590, height: 900 });
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightSurfaceComposer = new env.MockElement('div', { left: 870, top: 560, right: 1420, bottom: 880, width: 550, height: 320 });
  rightSurfaceComposer.className = 'surface-composer rounded-2xl';
  const rightTextarea = new env.MockElement('textarea', { left: 882, top: 572, right: 1408, bottom: 868, width: 526, height: 296 });
  rightSurfaceComposer.appendChild(rightTextarea);
  rightConv.appendChild(rightSurfaceComposer);
  env.doc.body.appendChild(rightConv);

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();
  ctrl.enterSelectionMode();
  ctrl.selectSession(rowA.getAttribute('data-cascade-id'));
  env.flushOneRafFrame();

  const dockEl = env.doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.ok(dockEl);
  assert.equal(dockEl.getAttribute('data-open'), 'true');
  assert.equal(dockEl.style.left, '850px');
  assert.equal(dockEl.style.bottom, '354px');

  const dockBottomFromTop = 900 - 354;
  assert.ok(dockBottomFromTop <= rightSurfaceComposer._rect.top - 14);

  const overviewPanel = new env.MockElement('aside', { left: 1200, top: 0, right: 1440, bottom: 900, width: 240, height: 900 });
  overviewPanel.setAttribute('data-testid', 'overview-panel');
  rightConv._rect = { left: 850, top: 0, right: 1200, bottom: 900, width: 350, height: 900 };
  rightSurfaceComposer._rect = { left: 866, top: 640, right: 1184, bottom: 880, width: 318, height: 240 };
  env.doc.body.appendChild(overviewPanel);

  const posWithOverview = ctrl.syncDockSafePosition();
  assert.equal(posWithOverview.leftPx, 730);
  assert.equal(dockEl.style.left, '730px');
  assert.equal(dockEl.style.bottom, '274px');

  ctrl.dispose();
});

test('R34-09 P1-3a: macOS 平台识别 navigator.platform / userAgent 允许 Cmd (metaKey) 无左键与按左键扫选，键帽自适应显示 \\u2318 Cmd', () => {
  const macEnv = createR34BatchDomEnv({
    innerWidth: 1440,
    innerHeight: 900,
    navigator: {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36'
    }
  });
  const r1 = macEnv.addSidebarRow('d1111111-1111-4111-8111-000000000001', 0, 'Mac Row 1');
  const r2 = macEnv.addSidebarRow('d1111111-1111-4111-8111-000000000002', 1, 'Mac Row 2');
  const r3 = macEnv.addSidebarRow('d1111111-1111-4111-8111-000000000003', 2, 'Mac Row 3');

  const ctrl = batchUi.createSessionBatchController({
    document: macEnv.doc,
    window: macEnv.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();

  assert.equal(ctrl.getStats().isMacPlatform, true);
  const keycapEl = macEnv.doc.querySelector('[data-testid="ag-batch-ctrl-keycap"]');
  const hintEl = macEnv.doc.querySelector('[data-testid="ag-batch-ctrl-hint"]');
  const headerBarEl = macEnv.doc.querySelector('[data-testid="ag-batch-header-bar"]');
  assert.ok(keycapEl);
  assert.ok(keycapEl.textContent.includes('\u2318'));
  assert.ok(keycapEl.textContent.includes('Cmd'));
  assert.ok(hintEl.getAttribute('title').includes('\u2318'));
  assert.ok(hintEl.getAttribute('title').includes('Cmd'));
  assert.equal(/\p{Extended_Pictographic}/u.test(keycapEl.textContent), false);

  ctrl.setLang('en');
  assert.ok(hintEl.getAttribute('title').includes('\u2318 Cmd'));

  macEnv.doc.dispatchEvent({ type: 'keydown', key: 'Meta', metaKey: true, ctrlKey: false });
  assert.equal(headerBarEl.getAttribute('data-ctrl-pressed'), 'true');

  macEnv.setHitElement(r1);
  macEnv.doc.dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 80, clientY: 58, target: r1 });
  macEnv.setHitElement(r2);
  macEnv.doc.dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 82, clientY: 94, target: r2 });
  macEnv.setHitElement(r3);
  macEnv.doc.dispatchEvent({ type: 'pointerover', metaKey: true, ctrlKey: false, buttons: 0, clientX: 84, clientY: 128, target: r3 });

  assert.deepEqual(ctrl.getSelectedIds(), [
    'd1111111-1111-4111-8111-000000000001',
    'd1111111-1111-4111-8111-000000000002',
    'd1111111-1111-4111-8111-000000000003'
  ]);

  macEnv.doc.dispatchEvent({ type: 'keyup', key: 'Meta', metaKey: false, ctrlKey: false });
  assert.equal(headerBarEl.getAttribute('data-ctrl-pressed'), null);

  ctrl.exitSelectionMode();
  assert.deepEqual(ctrl.getSelectedIds(), []);

  macEnv.setHitElement(r1);
  const downEv = macEnv.doc.dispatchEvent({
    type: 'pointerdown',
    button: 0,
    metaKey: true,
    ctrlKey: false,
    clientX: 90,
    clientY: 60,
    target: r1
  });
  assert.equal(downEv.defaultPrevented, true);
  macEnv.setHitElement(r2);
  macEnv.doc.dispatchEvent({
    type: 'pointermove',
    buttons: 1,
    metaKey: true,
    ctrlKey: false,
    clientX: 90,
    clientY: 96,
    target: r2
  });
  macEnv.doc.dispatchEvent({ type: 'pointerup' });

  assert.deepEqual(ctrl.getSelectedIds(), [
    'd1111111-1111-4111-8111-000000000001',
    'd1111111-1111-4111-8111-000000000002'
  ]);

  assert.equal(
    batchUi.detectMacSweepPlatform({
      navigator: { platform: '', userAgent: 'Mozilla/5.0 (Macintosh; ARM Mac OS X 15_0) AppleWebKit/605.1.15' }
    }),
    true
  );

  ctrl.dispose();
});

test('R34-09 P1-3b: Windows 与 Linux 平台严格保持 ctrlKey && !metaKey 不变，按 metaKey 绝不误触发扫选且键帽保持 Ctrl', () => {
  const winEnv = createR34BatchDomEnv({
    innerWidth: 1440,
    innerHeight: 900,
    navigator: {
      platform: 'Win32',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  });
  const r1 = winEnv.addSidebarRow('e1111111-1111-4111-8111-000000000001', 0, 'Win Row 1');
  const r2 = winEnv.addSidebarRow('e1111111-1111-4111-8111-000000000002', 1, 'Win Row 2');

  const ctrl = batchUi.createSessionBatchController({
    document: winEnv.doc,
    window: winEnv.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true, transactions: [] })
  });
  ctrl.start();

  assert.equal(ctrl.getStats().isMacPlatform, false);
  const keycapEl = winEnv.doc.querySelector('[data-testid="ag-batch-ctrl-keycap"]');
  assert.equal(keycapEl.textContent, 'Ctrl');

  winEnv.doc.dispatchEvent({ type: 'keydown', key: 'Meta', metaKey: true, ctrlKey: false });
  winEnv.setHitElement(r1);
  winEnv.doc.dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 80, clientY: 60, target: r1 });
  winEnv.setHitElement(r2);
  winEnv.doc.dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 82, clientY: 96, target: r2 });
  winEnv.doc.dispatchEvent({ type: 'pointerdown', button: 0, metaKey: true, ctrlKey: false, clientX: 82, clientY: 96, target: r2 });
  winEnv.doc.dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: true, buttons: 0, clientX: 80, clientY: 60, target: r1 });

  assert.equal(ctrl.isSelectionMode(), false);
  assert.deepEqual(ctrl.getSelectedIds(), []);

  winEnv.setHitElement(r1);
  winEnv.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, metaKey: false, buttons: 0, clientX: 80, clientY: 60, target: r1 });
  winEnv.setHitElement(r2);
  winEnv.doc.dispatchEvent({ type: 'pointermove', ctrlKey: true, metaKey: false, buttons: 0, clientX: 82, clientY: 96, target: r2 });

  assert.deepEqual(ctrl.getSelectedIds(), [
    'e1111111-1111-4111-8111-000000000001',
    'e1111111-1111-4111-8111-000000000002'
  ]);

  ctrl.dispose();
});
