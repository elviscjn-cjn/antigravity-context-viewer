'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const pluginGateMod = require(path.join(ROOT, 'src/renderer/plugin-gate.js'));
const AGOrbPositioning = require(path.join(ROOT, 'src/renderer/orb-positioning.js'));

function createPluginGateStreamHarness() {
  let rafSeq = 1;
  const rafQueue = new Map();
  const docListeners = [];
  const createdObservers = [];
  const activeObservers = new Set();
  let rafScheduledCount = 0;
  let getAttrCalls = 0;

  function createEl(tagName, id = '') {
    const attrs = new Map();
    if (id) attrs.set('id', id);
    const children = [];
    const el = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      children,
      parentNode: null,
      parentElement: null,
      textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === htmlEl) return true;
          cur = cur.parentNode || cur.parentElement || null;
        }
        return false;
      },
      getAttribute(k) {
        getAttrCalls += 1;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode || cur.parentElement || null;
        }
        return false;
      }
    };
    return el;
  }

  function createTextNode(text, parent) {
    return {
      nodeType: 3,
      nodeValue: String(text || ''),
      parentNode: parent || null,
      parentElement: parent || null
    };
  }

  const htmlEl = createEl('html', 'html-root');
  const headEl = createEl('head', 'head-root');
  const bodyEl = createEl('body', 'body-root');
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  function findById(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const ch of (node.children || [])) {
      const hit = findById(ch, id);
      if (hit) return hit;
    }
    return null;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: htmlEl,
    head: headEl,
    body: bodyEl,
    createElement: (tag) => createEl(tag),
    getElementById: (id) => findById(htmlEl, id),
    addEventListener(type, fn, opts) {
      docListeners.push({ type, fn, opts });
    },
    removeEventListener(type, fn) {
      for (let i = docListeners.length - 1; i >= 0; i -= 1) {
        if (docListeners[i].type === type && docListeners[i].fn === fn) {
          docListeners.splice(i, 1);
        }
      }
    }
  };

  class TrackedMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observing = false;
      this.target = null;
      this.config = null;
      this.observeHistory = [];
      createdObservers.push(this);
    }
    observe(target, config) {
      this.observing = true;
      this.target = target;
      this.config = config;
      this.observeHistory.push({ target, config });
      activeObservers.add(this);
    }
    disconnect() {
      this.observing = false;
      activeObservers.delete(this);
    }
    trigger(records = []) {
      if (this.observing) this.cb(records, this);
    }
  }

  return {
    doc,
    htmlEl,
    headEl,
    bodyEl,
    createEl,
    createTextNode,
    createdObservers,
    activeObservers,
    MutationObserver: TrackedMutationObserver,
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafScheduledCount += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    flushRaf() {
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb(Date.now());
      return batch.length;
    },
    resetGetAttrCalls() {
      getAttrCalls = 0;
    },
    getStats() {
      return {
        rafScheduledCount,
        activeRafCount: rafQueue.size,
        activeObserverCount: activeObservers.size,
        createdObserverCount: createdObservers.length,
        getAttrCalls,
        docListenerCount: docListeners.length
      };
    }
  };
}

function createOrbPerfHarness(opts = {}) {
  let rafSeq = 0;
  const rafQueue = new Map();
  let viewportW = Number(opts.width || 1280);
  let viewportH = Number(opts.height || 800);
  let visibilityState = 'visible';
  const winListeners = new Map();
  const docListeners = new Map();
  const counters = {
    getElementById: 0,
    getElementsByClassName: 0,
    querySelector: 0,
    querySelectorAll: 0,
    getBoundingClientRect: 0
  };

  function keyOf(type, capture) {
    return `${type}:${Boolean(capture)}`;
  }

  function addTracked(map, type, fn, captureOrOpts) {
    const capture = typeof captureOrOpts === 'boolean' ? captureOrOpts : Boolean(captureOrOpts && captureOrOpts.capture);
    const k = keyOf(type, capture);
    if (!map.has(k)) map.set(k, new Set());
    map.get(k).add(fn);
  }

  function removeTracked(map, type, fn, captureOrOpts) {
    const capture = typeof captureOrOpts === 'boolean' ? captureOrOpts : Boolean(captureOrOpts && captureOrOpts.capture);
    const k = keyOf(type, capture);
    map.get(k)?.delete(fn);
  }

  function countTracked(map, type, capture = undefined) {
    if (!type) {
      let total = 0;
      for (const s of map.values()) total += s.size;
      return total;
    }
    if (typeof capture === 'boolean') {
      return map.get(keyOf(type, capture))?.size || 0;
    }
    return (map.get(keyOf(type, true))?.size || 0) + (map.get(keyOf(type, false))?.size || 0);
  }

  function matchSingle(el, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const attrM = s.match(/^\[([a-zA-Z0-9_-]+)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]$/);
    if (attrM) {
      const actual = el.getAttribute(attrM[1]);
      if (!attrM[2]) return actual !== null;
      if (attrM[2] === '=') return actual === attrM[3];
      if (attrM[2] === '*=') return actual !== null && actual.toLowerCase().includes(attrM[3].toLowerCase());
    }
    return false;
  }

  function matchAny(el, sel) {
    const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
    for (let i = 0; i < parts.length; i += 1) {
      if (matchSingle(el, parts[i])) return true;
    }
    return false;
  }

  class MockElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._classes = new Set();
      this._id = '';
      this.hidden = false;
      this._rect = { left: 0, top: 0, width: 46, height: 46, right: 46, bottom: 46 };
      this._listeners = new Map();
      this.style = {
        display: '',
        visibility: '',
        left: '',
        top: '',
        transform: '',
        transition: '',
        willChange: '',
        pointerEvents: '',
        backdropFilter: '',
        webkitBackdropFilter: '',
        backgroundColor: ''
      };
      this.classList = {
        add: (...items) => { for (const c of items) if (c) this._classes.add(String(c)); },
        remove: (...items) => { for (const c of items) this._classes.delete(String(c)); },
        contains: (c) => this._classes.has(String(c))
      };
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      if (this._id) this._attrs.set('id', this._id);
      else this._attrs.delete('id');
    }
    get className() { return Array.from(this._classes).join(' '); }
    set className(v) {
      this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean));
    }
    get firstElementChild() { return this.children[0] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    removeAttribute(k) {
      this._attrs.delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this;
      return child;
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    setRect(r) {
      this._rect = {
        left: r.left ?? 0,
        top: r.top ?? 0,
        width: r.width ?? 46,
        height: r.height ?? 46,
        right: (r.left ?? 0) + (r.width ?? 46),
        bottom: (r.top ?? 0) + (r.height ?? 46)
      };
    }
    getBoundingClientRect() {
      counters.getBoundingClientRect += 1;
      return { ...this._rect };
    }
    matches(sel) { return matchAny(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    addEventListener(type, fn, optsOrCapture) {
      addTracked(this._listeners, type, fn, optsOrCapture);
    }
    removeEventListener(type, fn, optsOrCapture) {
      removeTracked(this._listeners, type, fn, optsOrCapture);
    }
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const fn of Array.from(this._listeners.get(keyOf(ev.type, true)) || [])) fn(ev);
      for (const fn of Array.from(this._listeners.get(keyOf(ev.type, false)) || [])) fn(ev);
      return ev;
    }
  }

  function walkTree(root, pred, stopOnFirst) {
    const out = [];
    const walk = (node) => {
      for (const ch of (node.children || [])) {
        if (pred(ch)) {
          out.push(ch);
          if (stopOnFirst) return true;
        }
        if (walk(ch) && stopOnFirst) return true;
      }
      return false;
    };
    walk(root);
    return out;
  }

  const doc = {
    get visibilityState() { return visibilityState; },
    set visibilityState(v) { visibilityState = v; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement(tag) { return new MockElement(tag, doc); },
    getElementById(id) {
      counters.getElementById += 1;
      return walkTree(doc.body, (n) => n.id === id, true)[0] || null;
    },
    getElementsByClassName(cls) {
      counters.getElementsByClassName += 1;
      return walkTree(doc.body, (n) => n.classList.contains(cls), false);
    },
    querySelector(sel) {
      counters.querySelector += 1;
      return walkTree(doc.body, (n) => n.matches(sel), true)[0] || null;
    },
    querySelectorAll(sel) {
      counters.querySelectorAll += 1;
      return walkTree(doc.body, (n) => n.matches(sel), false);
    },
    addEventListener(type, fn, optsOrCapture) { addTracked(docListeners, type, fn, optsOrCapture); },
    removeEventListener(type, fn, optsOrCapture) { removeTracked(docListeners, type, fn, optsOrCapture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const fn of Array.from(docListeners.get(keyOf(ev.type, true)) || [])) fn(ev);
      for (const fn of Array.from(docListeners.get(keyOf(ev.type, false)) || [])) fn(ev);
      return ev;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    get innerWidth() { return viewportW; },
    get innerHeight() { return viewportH; },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener(type, fn, optsOrCapture) { addTracked(winListeners, type, fn, optsOrCapture); },
    removeEventListener(type, fn, optsOrCapture) { removeTracked(winListeners, type, fn, optsOrCapture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const fn of Array.from(winListeners.get(keyOf(ev.type, true)) || [])) fn(ev);
      for (const fn of Array.from(winListeners.get(keyOf(ev.type, false)) || [])) fn(ev);
      return ev;
    }
  };

  return {
    doc,
    win,
    counters,
    resetCounters() {
      for (const k of Object.keys(counters)) counters[k] = 0;
    },
    countWinListeners: (type, capture) => countTracked(winListeners, type, capture),
    countDocListeners: (type, capture) => countTracked(docListeners, type, capture),
    flushRaf() {
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb(16);
      return batch.length;
    }
  };
}

test('R24-05 1/2: plugin-gate 常态启用模式采用根属性精准观察，连续 500 次宿主对话流吐字触发 0 次排序与 0 次 syncDomState', () => {
  const h = createPluginGateStreamHarness();

  const convView = h.createEl('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const autoScroll = h.createEl('div');
  autoScroll.setAttribute('data-testid', 'autoscroll-viewport');
  const turnWrap = h.createEl('div');
  const codeBlock = h.createEl('pre');
  turnWrap.appendChild(codeBlock);
  autoScroll.appendChild(turnWrap);
  convView.appendChild(autoScroll);
  h.bodyEl.appendChild(convView);

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    observeTarget: h.htmlEl
  });

  for (let m = 0; m < 8; m += 1) {
    gate.register(`mod-${m}`, { order: 10 + m, mount() {}, dispose() {} });
  }

  const obs = h.createdObservers[0];
  assert.ok(obs);
  assert.equal(obs.config.subtree, false);
  assert.equal(obs.config.childList, false);
  assert.equal(obs.config.attributes, true);
  assert.ok(Array.isArray(obs.config.attributeFilter));
  assert.equal(obs.config.attributeFilter.includes('data-ag-plugin-enabled'), true);
  assert.equal(gate.getStatus().observerMode, 'enabled');

  const statusBefore = gate.getStatus();
  const rafBefore = h.getStats().rafScheduledCount;
  h.resetGetAttrCalls();

  const origSort = Array.prototype.sort;
  let sortCalls = 0;
  Array.prototype.sort = function trackedSort(...args) {
    sortCalls += 1;
    return origSort.apply(this, args);
  };

  try {
    for (let i = 0; i < 500; i += 1) {
      const target = (i % 3 === 0) ? codeBlock : ((i % 3 === 1) ? turnWrap : convView);
      const tokenNode = (i % 2 === 0) ? h.createEl('span') : h.createTextNode(`tok-${i}`, target);
      if (tokenNode.nodeType === 1) {
        tokenNode.textContent = `tok-${i}`;
        target.appendChild(tokenNode);
      }
      obs.trigger([
        { type: 'childList', target, addedNodes: [tokenNode], removedNodes: [] },
        { type: 'characterData', target: tokenNode }
      ]);
    }

    assert.equal(sortCalls, 0);
    assert.equal(h.getStats().rafScheduledCount, rafBefore);
    assert.equal(h.getStats().activeRafCount, 0);
    assert.equal(gate.getStatus().resumeFlushCount, statusBefore.resumeFlushCount);
    assert.equal(gate.getStatus().domSyncCount, statusBefore.domSyncCount);
    assert.equal(gate.getStatus().domSyncSkippedCount, statusBefore.domSyncSkippedCount);
    assert.ok(h.getStats().getAttrCalls < 20, `缓存命中后不得反复回溯父链，实际 getAttrCalls=${h.getStats().getAttrCalls}`);
  } finally {
    Array.prototype.sort = origSort;
  }

  gate.destroy();
  assert.equal(h.getStats().activeObserverCount, 0);
  assert.equal(h.getStats().docListenerCount, 0);
});

test('R24-05 2/2: plugin-gate 根属性被篡改时单帧自愈，且总开关暂停/恢复动态切换观察模式零回归', () => {
  const h = createPluginGateStreamHarness();
  let mountCalls = 0;
  let disposeCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    observeTarget: h.htmlEl
  });

  gate.register('core-ui', {
    order: 10,
    mount() { mountCalls += 1; },
    dispose() { disposeCalls += 1; }
  });

  const obs = h.createdObservers[0];
  assert.equal(obs.config.subtree, false);
  assert.equal(h.htmlEl.getAttribute('data-ag-plugin-enabled'), 'true');

  h.htmlEl.removeAttribute('data-ag-plugin-enabled');
  h.htmlEl.setAttribute(pluginGateMod.DISABLED_ATTR, 'true');
  obs.trigger([
    { type: 'attributes', target: h.htmlEl, attributeName: 'data-ag-plugin-enabled' },
    { type: 'attributes', target: h.htmlEl, attributeName: pluginGateMod.DISABLED_ATTR }
  ]);
  assert.equal(h.getStats().activeRafCount, 1);

  h.flushRaf();
  assert.equal(h.htmlEl.getAttribute('data-ag-plugin-enabled'), 'true');
  assert.equal(h.htmlEl.getAttribute(pluginGateMod.DISABLED_ATTR), null);

  const suspendRes = gate.setEnabled(false, { reason: 'user_off' });
  assert.equal(suspendRes.changed, true);
  assert.equal(disposeCalls, 1);
  assert.equal(h.getStats().createdObserverCount, 1);
  assert.equal(h.getStats().activeObserverCount, 1);
  assert.equal(obs.config.subtree, true);
  assert.equal(obs.config.childList, true);
  assert.equal(gate.getStatus().observerMode, 'suspended');
  assert.equal(h.htmlEl.getAttribute(pluginGateMod.DISABLED_ATTR), 'true');
  assert.ok(h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID));

  h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID).remove();
  h.htmlEl.removeAttribute(pluginGateMod.DISABLED_ATTR);
  obs.trigger([{ type: 'childList', target: h.headEl, addedNodes: [], removedNodes: [] }]);
  assert.equal(h.getStats().activeRafCount, 1);
  h.flushRaf();
  assert.equal(h.htmlEl.getAttribute(pluginGateMod.DISABLED_ATTR), 'true');
  assert.ok(h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID));

  const resumeRes = gate.setEnabled(true, { reason: 'user_on' });
  assert.equal(resumeRes.changed, true);
  assert.equal(mountCalls, 1);
  assert.equal(h.getStats().createdObserverCount, 1);
  assert.equal(h.getStats().activeObserverCount, 1);
  assert.equal(obs.config.subtree, false);
  assert.equal(obs.config.childList, false);
  assert.equal(obs.config.attributes, true);
  assert.equal(gate.getStatus().observerMode, 'enabled');
  assert.equal(h.htmlEl.getAttribute(pluginGateMod.DISABLED_ATTR), null);
  assert.equal(h.doc.getElementById(pluginGateMod.DISABLED_STYLE_ID), null);

  gate.destroy();
  assert.equal(h.getStats().activeObserverCount, 0);
});

test('R24-07 1/3: 悬浮球空闲期 window 拖拽与按键监听严格归 0，按需挂载并在各种收尾路径即时卸载', () => {
  const env = createOrbPerfHarness({ width: 1280, height: 800 });
  const orb = env.doc.createElement('button');
  orb.id = 'ctx-radial-orb';
  orb.setRect({ left: 600, top: 400, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 600, y: 400 }
  });
  ctrl.attach(orb);

  const assertZeroDragWindowListeners = (stage) => {
    assert.equal(env.countWinListeners('pointermove'), 0, `${stage}: pointermove 必须为 0`);
    assert.equal(env.countWinListeners('pointerup'), 0, `${stage}: pointerup 必须为 0`);
    assert.equal(env.countWinListeners('pointercancel'), 0, `${stage}: pointercancel 必须为 0`);
    assert.equal(env.countWinListeners('blur'), 0, `${stage}: blur 必须为 0`);
    assert.equal(env.countWinListeners('keydown', true), 0, `${stage}: keydown(capture) 必须为 0`);
  };

  assertZeroDragWindowListeners('attach 后空闲态');
  assert.equal(env.countWinListeners('resize'), 1);

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 620, clientY: 420, timeStamp: 10 });
  assert.equal(env.countWinListeners('pointermove'), 1);
  assert.equal(env.countWinListeners('pointerup'), 1);
  assert.equal(env.countWinListeners('pointercancel'), 1);
  assert.equal(env.countWinListeners('blur'), 1);
  assert.equal(env.countWinListeners('keydown', true), 1);

  env.win.dispatchEvent({ type: 'pointermove', pointerId: 1, buttons: 1, clientX: 540, clientY: 360, timeStamp: 30 });
  env.flushRaf();
  env.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 540, clientY: 360, timeStamp: 50 });
  assertZeroDragWindowListeners('pointerup 结束拖拽后');

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 2, clientX: 540, clientY: 360, timeStamp: 80 });
  assert.equal(env.countWinListeners('pointermove'), 1);
  env.win.dispatchEvent({ type: 'pointercancel', pointerId: 2 });
  assertZeroDragWindowListeners('pointercancel 取消后');

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 3, clientX: 540, clientY: 360, timeStamp: 120 });
  assert.equal(env.countWinListeners('blur'), 1);
  env.win.dispatchEvent({ type: 'blur' });
  assertZeroDragWindowListeners('window blur 取消后');

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 4, clientX: 540, clientY: 360, timeStamp: 160 });
  orb.dispatchEvent({ type: 'lostpointercapture', pointerId: 4 });
  assertZeroDragWindowListeners('lostpointercapture 后');

  for (let i = 0; i < 30; i += 1) {
    orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 100 + i, clientX: 540, clientY: 360, timeStamp: 200 + i * 20 });
    env.win.dispatchEvent({ type: 'pointermove', pointerId: 100 + i, buttons: 1, clientX: 560, clientY: 380, timeStamp: 205 + i * 20 });
    env.flushRaf();
    env.win.dispatchEvent({ type: 'pointerup', pointerId: 100 + i, clientX: 560, clientY: 380, timeStamp: 210 + i * 20 });
  }
  assertZeroDragWindowListeners('30 轮拖拽循环后');

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 999, clientX: 560, clientY: 380, timeStamp: 900 });
  assert.equal(env.countWinListeners('keydown', true), 1);
  ctrl.detach();
  assertZeroDragWindowListeners('detach 后');
  assert.equal(env.countWinListeners('resize'), 0);
  assert.equal(env.countDocListeners('visibilitychange'), 0);

  ctrl.destroy();
});

test('R24-07 2/3: 拖拽中 Escape 遵守 IME 守卫并阻断传播防误关底层面板', () => {
  const env = createOrbPerfHarness({ width: 1280, height: 800 });
  const orb = env.doc.createElement('button');
  orb.id = 'ctx-radial-orb';
  orb.setRect({ left: 500, top: 320, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 500, y: 320 }
  });
  ctrl.attach(orb);

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 520, clientY: 340, timeStamp: 10 });
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 1, buttons: 1, clientX: 620, clientY: 420, timeStamp: 40 });
  env.flushRaf();
  assert.equal(ctrl.getState().isDragging, true);

  const imeEv1 = env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true });
  assert.equal(imeEv1.defaultPrevented, false);
  assert.equal(imeEv1.propagationStopped, false);
  assert.equal(ctrl.getState().isDragging, true);

  const imeEv2 = env.win.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 229 });
  assert.equal(imeEv2.defaultPrevented, false);
  assert.equal(imeEv2.propagationStopped, false);
  assert.equal(ctrl.getState().isDragging, true);

  const escEv = env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(escEv.defaultPrevented, true);
  assert.equal(escEv.propagationStopped, true);
  assert.equal(ctrl.getState().isDragging, false);
  assert.deepEqual(ctrl.getState().displayPos, { x: 500, y: 320 });
  assert.equal(env.countWinListeners('keydown', true), 0);
  assert.equal(env.countWinListeners('pointermove'), 0);

  ctrl.destroy();
});

test('R24-07 3/3: detectBlockingHostModal 在 120ms 负缓存窗口内对原地 hidden/display/visibility 切换即时避让', () => {
  const env = createOrbPerfHarness({ width: 1280, height: 800 });
  let fakeNow = 20_000;

  const orb = env.doc.createElement('button');
  orb.id = 'ctx-radial-orb';
  orb.setRect({ left: 600, top: 400, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const insightsPage = env.doc.createElement('section');
  insightsPage.id = 'ag-context-insights-page';
  insightsPage.hidden = true;
  insightsPage.setRect({ left: 0, top: 0, width: 1280, height: 800 });
  env.doc.body.appendChild(insightsPage);

  const profilePage = env.doc.createElement('section');
  profilePage.id = 'ag-profile-home-page';
  profilePage.style.display = 'none';
  profilePage.setRect({ left: 0, top: 0, width: 1280, height: 800 });
  env.doc.body.appendChild(profilePage);

  const communityAttrPage = env.doc.createElement('section');
  communityAttrPage.setAttribute('data-ag-community-page', 'true');
  communityAttrPage.hidden = true;
  communityAttrPage.setRect({ left: 0, top: 0, width: 1280, height: 800 });
  env.doc.body.appendChild(communityAttrPage);

  const settingsModal = env.doc.createElement('div');
  settingsModal.className = 'settings-modal-container';
  settingsModal.style.visibility = 'hidden';
  settingsModal.setRect({ left: 100, top: 80, width: 720, height: 520 });
  env.doc.body.appendChild(settingsModal);

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 600, y: 400 },
    now: () => fakeNow
  });
  ctrl.attach(orb);

  assert.equal(ctrl.getState().hiddenByModal, false);
  assert.equal(orb.hidden, false);

  fakeNow += 10;
  insightsPage.hidden = false;
  const r1 = ctrl.syncVisibilityAndPosition();
  assert.equal(r1.visible, false);
  assert.equal(r1.reason, 'context-insights');
  assert.equal(orb.hidden, true);
  assert.equal(orb.style.display, 'none');

  fakeNow += 10;
  insightsPage.hidden = true;
  const r1Clear = ctrl.syncVisibilityAndPosition();
  assert.equal(r1Clear.visible, true);
  assert.equal(orb.hidden, false);

  fakeNow += 10;
  profilePage.style.display = 'flex';
  const r2 = ctrl.syncVisibilityAndPosition();
  assert.equal(r2.visible, false);
  assert.equal(r2.reason, 'profile-home');
  assert.equal(orb.hidden, true);

  fakeNow += 10;
  profilePage.style.display = 'none';
  ctrl.syncVisibilityAndPosition();
  assert.equal(orb.hidden, false);

  fakeNow += 10;
  communityAttrPage.hidden = false;
  const r3 = ctrl.syncVisibilityAndPosition();
  assert.equal(r3.visible, false);
  assert.equal(r3.reason, 'community-lounge');
  assert.equal(orb.hidden, true);

  fakeNow += 10;
  communityAttrPage.hidden = true;
  ctrl.syncVisibilityAndPosition();
  assert.equal(orb.hidden, false);

  fakeNow += 10;
  settingsModal.style.visibility = 'visible';
  const r4 = ctrl.syncVisibilityAndPosition();
  assert.equal(r4.visible, false);
  assert.equal(r4.reason, 'host-settings');
  assert.equal(orb.hidden, true);

  fakeNow += 10;
  settingsModal.style.visibility = 'hidden';
  ctrl.syncVisibilityAndPosition();
  assert.equal(orb.hidden, false);

  const deepHost = env.doc.createElement('div');
  const deepInner = env.doc.createElement('div');
  deepHost.appendChild(deepInner);
  env.doc.body.appendChild(deepHost);

  AGOrbPositioning.invalidateModalProbeCache(env.doc);
  assert.equal(AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow }).blocked, false);

  fakeNow += 15;
  const lateCommunity = env.doc.createElement('section');
  lateCommunity.id = 'ag-community-lounge-page';
  lateCommunity.setRect({ left: 0, top: 0, width: 1280, height: 800 });
  deepInner.appendChild(lateCommunity);

  const r5 = ctrl.syncVisibilityAndPosition();
  assert.equal(r5.visible, false);
  assert.equal(r5.reason, 'community-lounge');
  assert.equal(orb.hidden, true);

  lateCommunity.remove();
  insightsPage.remove();
  profilePage.remove();
  communityAttrPage.remove();
  settingsModal.remove();
  AGOrbPositioning.invalidateModalProbeCache(env.doc);
  env.resetCounters();
  for (let i = 0; i < 20; i += 1) {
    const idleRes = AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow });
    assert.equal(idleRes.blocked, false);
    fakeNow += 4;
  }
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  assert.ok(env.counters.querySelector <= 2);

  ctrl.destroy();
});
