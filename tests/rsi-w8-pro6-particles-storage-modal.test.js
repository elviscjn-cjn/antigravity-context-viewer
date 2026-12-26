'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const particlesMod = require(path.join(ROOT, 'src/renderer/next-prompt-particles.js'));
const alignMod = require(path.join(ROOT, 'src/renderer/next-prompt-alignment.js'));
const storageUi = require(path.join(ROOT, 'src/renderer/session-storage-ui.js'));
const batchUi = require(path.join(ROOT, 'src/renderer/session-batch-manager.js'));

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeTimerHub() {
  let nextId = 1;
  let now = 0;
  const timers = new Map();
  let scheduledCount = 0;
  let clearedCount = 0;

  return {
    setTimeout(fn, delay = 0) {
      scheduledCount += 1;
      const id = nextId++;
      timers.set(id, { fn, runAt: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      if (timers.delete(id)) clearedCount += 1;
    },
    advance(ms) {
      now += Math.max(0, Number(ms) || 0);
      while (true) {
        let dueId = null;
        let dueRunAt = Infinity;
        for (const [id, item] of timers.entries()) {
          if (item.runAt <= now && item.runAt < dueRunAt) {
            dueId = id;
            dueRunAt = item.runAt;
          }
        }
        if (dueId === null) break;
        const item = timers.get(dueId);
        timers.delete(dueId);
        item.fn();
      }
    },
    getPendingCount() { return timers.size; },
    getScheduledCount() { return scheduledCount; },
    getClearedCount() { return clearedCount; }
  };
}

function createParticleAndAlignHarness() {
  const docListeners = new Map();
  const rafCallbacks = new Map();
  const timerHub = createFakeTimerHub();
  let nextRafId = 1;
  let rafScheduledCount = 0;
  let rafCancelledCount = 0;

  const makeClassList = () => {
    const set = new Set();
    return {
      add(...cs) { cs.forEach((c) => c && set.add(c)); },
      remove(...cs) { cs.forEach((c) => set.delete(c)); },
      contains(c) { return set.has(c); }
    };
  };

  const makeStyle = () => {
    const backing = Object.create(null);
    return new Proxy(backing, {
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            target[k] = String(v);
            if (k === 'min-height') target.minHeight = String(v);
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            delete target[k];
            if (k === 'min-height') delete target.minHeight;
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => {
            if (k === 'min-height') return target['min-height'] ?? target.minHeight ?? '';
            return target[k] ?? '';
          };
        }
        return target[prop] ?? '';
      },
      set(target, prop, val) {
        target[prop] = String(val);
        if (prop === 'minHeight') target['min-height'] = String(val);
        return true;
      }
    });
  };

  const makeEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      classList: makeClassList(),
      style: makeStyle(),
      childNodes: [],
      parentElement: null,
      hidden: false,
      width: 0,
      height: 0,
      scrollHeight: 40,
      _connectedOverride: null,
      _rect: { left: 0, top: 0, width: 360, height: 56 },
      _text: '',
      _attrs: new Map(),
      get isConnected() {
        if (el._connectedOverride !== null) return el._connectedOverride;
        let cur = el;
        while (cur) {
          if (cur === body || cur === head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get textContent() {
        return el.childNodes.length ? el.childNodes.map((c) => c.textContent || '').join('') : el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        el.childNodes = [];
      },
      setAttribute(k, v) { el._attrs.set(String(k), String(v)); },
      getAttribute(k) { return el._attrs.has(String(k)) ? el._attrs.get(String(k)) : null; },
      hasAttribute(k) { return el._attrs.has(String(k)); },
      removeAttribute(k) { el._attrs.delete(String(k)); },
      appendChild(child) {
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
      },
      remove() {
        if (el.parentElement) {
          const idx = el.parentElement.childNodes.indexOf(el);
          if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
          el.parentElement = null;
        }
      },
      querySelector(sel) {
        const s = String(sel || '');
        if (s.includes('contenteditable') || s.includes('textarea')) {
          return el.childNodes.find((n) => n === editorEl) || null;
        }
        return null;
      },
      getBoundingClientRect() {
        if (el.className === 'ag-np-glyph-token') {
          return { left: 20, top: 10, width: 32, height: 18 };
        }
        return { ...el._rect };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        return {
          canvas: el,
          setTransform() {},
          clearRect() {},
          fillText() {},
          measureText(t) {
            return { width: Math.max(8, String(t || '').length * 8), fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
          },
          getImageData(_x, _y, w, h) {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 3; i < data.length; i += 16) data[i] = 220;
            return { data };
          },
          createRadialGradient() { return { addColorStop() {} }; },
          fillRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          moveTo() {},
          lineTo() {},
          stroke() {}
        };
      }
    };
    return el;
  };

  const head = makeEl('head');
  const body = makeEl('body');
  const convView = makeEl('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 0, top: 0, width: 800, height: 600 };

  const anchorParent = makeEl('div');
  anchorParent._rect = { left: 100, top: 500, width: 500, height: 64 };

  const editorEl = makeEl('div');
  editorEl.setAttribute('data-lexical-editor', 'true');
  editorEl.setAttribute('contenteditable', 'true');
  editorEl._rect = { left: 112, top: 508, width: 476, height: 48 };
  editorEl.style.setProperty('min-height', '24px');

  const ghostEl = makeEl('div');
  ghostEl._rect = { left: 112, top: 508, width: 476, height: 48 };
  ghostEl.scrollHeight = 110;

  const textEl = makeEl('span');
  textEl.classList.add('ag-np-particle-pending');
  textEl._rect = { left: 112, top: 508, width: 200, height: 20 };

  ghostEl.appendChild(textEl);
  anchorParent.appendChild(editorEl);
  anchorParent.appendChild(ghostEl);
  convView.appendChild(anchorParent);
  body.appendChild(convView);

  const doc = {
    head,
    body,
    documentElement: body,
    visibilityState: 'visible',
    hidden: false,
    getElementById(id) {
      return head.childNodes.find((n) => n.id === id) || null;
    },
    createElement(tag) { return makeEl(tag); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t ?? '') }; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };

  const win = {
    document: doc,
    devicePixelRatio: 1,
    AGNextPromptAlignment: alignMod,
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    getComputedStyle(el) {
      if (el === textEl) {
        return {
          color: 'rgb(154, 154, 154)',
          fontSize: '14px',
          lineHeight: '21px',
          fontWeight: '400',
          fontStyle: 'normal',
          fontFamily: 'sans-serif'
        };
      }
      return {
        color: 'rgb(240, 240, 240)',
        fontSize: '14px',
        lineHeight: '21px',
        fontWeight: '400',
        fontStyle: 'normal',
        fontFamily: 'sans-serif',
        letterSpacing: '0px',
        textIndent: '0px',
        paddingTop: '6px',
        paddingRight: '8px',
        paddingBottom: '6px',
        paddingLeft: '8px',
        borderTopWidth: '0px',
        borderLeftWidth: '0px'
      };
    },
    requestAnimationFrame(cb) {
      rafScheduledCount += 1;
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafCallbacks.delete(id)) rafCancelledCount += 1;
    },
    setTimeout: timerHub.setTimeout,
    clearTimeout: timerHub.clearTimeout
  };

  const stepFrame = (ts) => {
    const entries = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of entries) cb(ts);
  };

  const expandEditorForTest = () => {
    editorEl.setAttribute('data-ag-orig-inline-min-height', '24px');
    editorEl.setAttribute('data-ag-np-orig-min-height', '24px');
    editorEl.setAttribute('data-ag-np-base-height', '48');
    editorEl.setAttribute('data-ag-np-applied-min-height', '114');
    editorEl.setAttribute('data-ag-np-expanded', 'true');
    editorEl.style.setProperty('min-height', '114px');
  };

  return {
    doc,
    win,
    body,
    convView,
    anchorParent,
    editorEl,
    ghostEl,
    textEl,
    timerHub,
    stepFrame,
    expandEditorForTest,
    getCanvasCount: () => body.childNodes.filter((n) => n.className === 'ag-np-particle-canvas').length,
    getPendingRafCount: () => rafCallbacks.size,
    getRafScheduledCount: () => rafScheduledCount,
    getRafCancelledCount: () => rafCancelledCount
  };
}

function createInteractiveDomEnv({ innerWidth = 1280, innerHeight = 800 } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;

  function matchesSimpleSelector(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const raw of parts) {
      const token = raw.split(/\s+/).pop();
      if (!token) continue;
      if (token.startsWith('#')) {
        if (el.id === token.slice(1)) return true;
      } else if (token.startsWith('.')) {
        const clsList = String(el.className || '').split(/\s+/).filter(Boolean);
        if (clsList.includes(token.slice(1))) return true;
      } else if (token.startsWith('[')) {
        const m = token.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = el.getAttribute(m[1]);
          if (m[2] !== undefined ? val === m[2] : val !== null) return true;
        }
      } else {
        const attrMatch = token.match(/^([a-z0-9_-]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const tagOk = !attrMatch[1] || el.tagName.toLowerCase() === attrMatch[1].toLowerCase();
          const val = el.getAttribute(attrMatch[2]);
          const attrOk = attrMatch[3] !== undefined ? val === attrMatch[3] : val !== null;
          if (tagOk && attrOk) return true;
        } else if (el.tagName.toLowerCase() === token.toLowerCase()) {
          return true;
        }
      }
    }
    return false;
  }

  class MockElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.checked = false;
      this.type = '';
      this.placeholder = '';
      this._textContent = '';
      this._innerHTML = '';
      this.listeners = new Map();
      const styleBacking = {};
      this.style = new Proxy(styleBacking, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          if (prop === 'getPropertyValue') return (k) => String(target[k] ?? '');
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          target[prop] = val;
          return true;
        }
      });
      this.classList = {
        add: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.add(n));
          this.className = Array.from(set).join(' ');
        },
        remove: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.delete(n));
          this.className = Array.from(set).join(' ');
        },
        contains: (name) => String(this.className || '').split(/\s+/).includes(name)
      };
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() { return this.children[0] || null; }

    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }

    get nextElementSibling() { return this.nextSibling; }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }

    get innerHTML() { return this._innerHTML; }

    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this.children = [];
      if (this._innerHTML.includes('<span>')) {
        const sp = doc.createElement('span');
        const m = this._innerHTML.match(/<span[^>]*data-role="label"[^>]*>([^<]*)<\/span>/);
        if (m) {
          sp.setAttribute('data-role', 'label');
          sp._textContent = m[1];
        }
        this.appendChild(sp);
      }
      if (this._innerHTML.includes('ag-topbar-storage-text')) {
        const sp = doc.createElement('span');
        sp.className = 'ag-topbar-storage-text';
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      this.attributes.set(key, val);
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      if (key === 'class') return this.className || null;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(k) {
      const key = String(k);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      this.attributes.delete(key);
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }

    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSimpleSelector(ch, selector)) out.push(ch);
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
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev) {
      const evt = ev || {};
      evt.target = evt.target || this;
      evt.preventDefault = evt.preventDefault || (() => { evt.defaultPrevented = true; });
      evt.stopPropagation = evt.stopPropagation || (() => { evt.propagationStopped = true; });
      evt.stopImmediatePropagation = evt.stopImmediatePropagation || (() => { evt.propagationStopped = true; });
      for (const fn of Array.from(this.listeners.get(evt.type) || [])) fn(evt);
      return !evt.defaultPrevented;
    }

    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }

    focus() {
      activeElement = this;
    }

    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }

    getBoundingClientRect() {
      return { left: 100, top: 40, right: 320, bottom: 72, width: 220, height: 32 };
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    get activeElement() { return activeElement || doc.body; },
    set activeElement(el) { activeElement = el; },
    createElement(tag) { return new MockElement(tag); },
    createTextNode(text) {
      const node = new MockElement('#text');
      node.nodeType = 3;
      node._textContent = String(text ?? '');
      return node;
    },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      docListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const phase of [true, false]) {
        const key = `${evt.type}:${phase}`;
        for (const fn of Array.from(docListeners.get(key) || [])) {
          fn(evt);
          if (evt.propagationStopped) return evt;
        }
      }
      return evt;
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = innerWidth;
  doc.documentElement.clientHeight = innerHeight;

  const win = {
    innerWidth,
    innerHeight,
    document: doc,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      winListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = ev || {};
      for (const phase of [true, false]) {
        const key = `${evt.type}:${phase}`;
        for (const fn of Array.from(winListeners.get(key) || [])) fn(evt);
      }
    },
    setInterval,
    clearInterval
  };

  const countListeners = (map) => {
    let total = 0;
    for (const set of map.values()) total += set.size;
    return total;
  };

  return {
    doc,
    win,
    getDocListenerCount: () => countListeners(docListeners),
    getWinListenerCount: () => countListeners(winListeners)
  };
}

test('R8-12 粒子引擎：ghost 隐藏/断开与会话区零宽高时立即停转并恢复编辑器 min-height', () => {
  const h1 = createParticleAndAlignHarness();
  h1.expandEditorForTest();
  const c1 = particlesMod.startParticleCompose({
    document: h1.doc,
    window: h1.win,
    ghostEl: h1.ghostEl,
    textEl: h1.textEl,
    editorEl: h1.editorEl,
    text: '检查 面板 隐藏 停转'
  });
  assert.ok(c1 && c1.isRunning());
  h1.stepFrame(16);
  assert.equal(h1.getPendingRafCount(), 1);

  h1.ghostEl.hidden = true;
  h1.stepFrame(32);
  assert.equal(c1.isRunning(), false);
  assert.equal(c1.hasActiveFrame(), false);
  assert.equal(h1.getPendingRafCount(), 0);
  assert.equal(h1.getCanvasCount(), 0);
  assert.equal(h1.editorEl.getAttribute('data-ag-np-expanded'), null);
  assert.equal(h1.editorEl.style.getPropertyValue('min-height'), '24px');

  const h2 = createParticleAndAlignHarness();
  h2.expandEditorForTest();
  const c2 = particlesMod.startParticleCompose({
    document: h2.doc,
    window: h2.win,
    ghostEl: h2.ghostEl,
    textEl: h2.textEl,
    editorEl: h2.editorEl,
    text: '检查 节点 断开 停转'
  });
  h2.stepFrame(16);
  h2.ghostEl.remove();
  h2.stepFrame(32);
  assert.equal(c2.isRunning(), false);
  assert.equal(h2.getPendingRafCount(), 0);
  assert.equal(h2.editorEl.getAttribute('data-ag-np-expanded'), null);
  assert.equal(h2.editorEl.style.getPropertyValue('min-height'), '24px');

  const h3 = createParticleAndAlignHarness();
  h3.expandEditorForTest();
  const c3 = particlesMod.startParticleCompose({
    document: h3.doc,
    window: h3.win,
    ghostEl: h3.ghostEl,
    textEl: h3.textEl,
    editorEl: h3.editorEl,
    text: '检查 会话区 零宽高 停转'
  });
  h3.stepFrame(16);
  h3.convView._rect = { left: 0, top: 0, width: 0, height: 0 };
  h3.stepFrame(32);
  assert.equal(c3.isRunning(), false);
  assert.equal(h3.getPendingRafCount(), 0);
  assert.equal(h3.getCanvasCount(), 0);
  assert.equal(h3.editorEl.getAttribute('data-ag-np-expanded'), null);
  assert.equal(h3.editorEl.style.getPropertyValue('min-height'), '24px');
});

test('R8-12 几何对齐引擎：隐藏/断开/会话区零宽高不调度空转 rAF 并恢复编辑器 min-height', () => {
  const h = createParticleAndAlignHarness();
  const geo = alignMod.syncAlignedInlineGhostGeometry(h.ghostEl, h.editorEl, h.anchorParent, h.win);
  assert.ok(geo && geo.width > 0);
  assert.equal(h.editorEl.getAttribute('data-ag-np-expanded'), 'true');
  assert.notEqual(h.editorEl.style.getPropertyValue('min-height'), '24px');

  const scheduled = alignMod.scheduleAlignedInlineGhostGeometry(h.ghostEl, h.editorEl, h.anchorParent, h.win);
  assert.equal(scheduled, true);
  assert.equal(h.getPendingRafCount(), 1);

  h.convView._rect = { left: 0, top: 0, width: 0, height: 0 };
  const skipped = alignMod.scheduleAlignedInlineGhostGeometry(h.ghostEl, h.editorEl, h.anchorParent, h.win);
  assert.equal(skipped, false);
  assert.equal(h.getPendingRafCount(), 0);
  assert.equal(h.editorEl.getAttribute('data-ag-np-expanded'), null);
  assert.equal(h.editorEl.style.getPropertyValue('min-height'), '24px');

  h.convView._rect = { left: 0, top: 0, width: 800, height: 600 };
  alignMod.syncAlignedInlineGhostGeometry(h.ghostEl, h.editorEl, h.anchorParent, h.win);
  assert.equal(h.editorEl.getAttribute('data-ag-np-expanded'), 'true');

  h.ghostEl._connectedOverride = false;
  const syncWhenDetached = alignMod.syncAlignedInlineGhostGeometry(h.ghostEl, h.editorEl, h.anchorParent, h.win);
  assert.equal(syncWhenDetached, null);
  assert.equal(h.editorEl.getAttribute('data-ag-np-expanded'), null);
  assert.equal(h.editorEl.style.getPropertyValue('min-height'), '24px');
});

test('R8-12 粒子引擎：代次号与受管定时器杜绝 450ms 内前轮恢复回调抹除新合成节点，dispose 立即清定时器', () => {
  const h = createParticleAndAlignHarness();
  let firstDoneCalls = 0;

  const first = particlesMod.startParticleCompose({
    document: h.doc,
    window: h.win,
    ghostEl: h.ghostEl,
    textEl: h.textEl,
    editorEl: h.editorEl,
    text: '第一轮旧文案',
    onDone: () => { firstDoneCalls += 1; }
  });
  assert.ok(first);
  first.finishNow();
  assert.ok(first.getPendingTimerCount() >= 2);

  h.timerHub.advance(120);
  const second = particlesMod.startParticleCompose({
    document: h.doc,
    window: h.win,
    ghostEl: h.ghostEl,
    textEl: h.textEl,
    editorEl: h.editorEl,
    text: '第二轮全新文案'
  });
  assert.ok(second);
  assert.ok(second.getGeneration() > first.getGeneration());
  assert.equal(first.getPendingTimerCount(), 0);
  assert.equal(h.getCanvasCount(), 1);
  assert.equal(h.textEl.classList.contains('ag-np-composing'), true);
  assert.equal(h.textEl.textContent, '第二轮全新文案');

  h.timerHub.advance(600);
  assert.equal(firstDoneCalls, 0);
  assert.equal(h.textEl.classList.contains('ag-np-composing'), true);
  assert.equal(h.textEl.textContent, '第二轮全新文案');
  assert.ok(h.textEl.childNodes.some((n) => n.className === 'ag-np-glyph-token'));

  second.finishNow();
  assert.ok(second.getPendingTimerCount() >= 2);
  second.dispose();
  assert.equal(second.getPendingTimerCount(), 0);
  assert.equal(h.timerHub.getPendingCount(), 0);
  assert.equal(h.getCanvasCount(), 0);
  assert.equal(h.textEl.textContent, '第二轮全新文案');
});

test('R8-12 session-storage-ui：后台回包保留搜索框实例/选区/焦点、失败清除旧撤销、aria-expanded 同步与 Tab 焦点陷阱', async () => {
  const env = createInteractiveDomEnv();
  const header = env.doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  env.doc.body.appendChild(header);

  const css = storageUi.buildSessionStorageCss();
  const searchFocusBlock = css.match(/\.ag-scc-search-input:focus[\s\S]*?\}/);
  assert.ok(searchFocusBlock);
  assert.match(searchFocusBlock[0], /outline:\s*none/);
  assert.match(searchFocusBlock[0], /box-shadow:\s*none/);

  const initialSnap = {
    totals: {
      totalBytes: 40 * 1024 * 1024,
      transcriptBytes: 20 * 1024 * 1024,
      mediaBytes: 5 * 1024 * 1024,
      tempSystemBytes: 12 * 1024 * 1024,
      artifactOtherBytes: 3 * 1024 * 1024,
      reclaimableBytes: 12 * 1024 * 1024,
      reclaimableFileCount: 4,
      fileCount: 12,
      sessionCount: 2
    },
    sessions: [
      {
        conversationId: 'alpha-1',
        title: 'Alpha Session',
        totalBytes: 25 * 1024 * 1024,
        transcriptBytes: 12 * 1024 * 1024,
        mediaBytes: 3 * 1024 * 1024,
        tempSystemBytes: 8 * 1024 * 1024,
        artifactOtherBytes: 2 * 1024 * 1024,
        reclaimableBytes: 8 * 1024 * 1024,
        reclaimableFileCount: 2,
        fileCount: 6
      },
      {
        conversationId: 'beta-2',
        title: 'Beta Session',
        totalBytes: 15 * 1024 * 1024,
        transcriptBytes: 8 * 1024 * 1024,
        mediaBytes: 2 * 1024 * 1024,
        tempSystemBytes: 4 * 1024 * 1024,
        artifactOtherBytes: 1 * 1024 * 1024,
        reclaimableBytes: 4 * 1024 * 1024,
        reclaimableFileCount: 2,
        fileCount: 6
      }
    ]
  };

  let fetchCount = 0;
  const openFetchDef = createDeferred();
  let reclaimMode = 'ok';

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    activeConversationId: 'alpha-1',
    initialSnapshot: initialSnap,
    observeMutations: false,
    fetchStorageStats: () => {
      fetchCount += 1;
      if (fetchCount === 1) return Promise.resolve(initialSnap);
      if (fetchCount === 2) return openFetchDef.promise;
      return Promise.resolve({
        ...initialSnap,
        sessions: initialSnap.sessions.map((s) => ({ ...s, reclaimableBytes: 4 * 1024 * 1024 }))
      });
    },
    onReclaimStorage: async () => {
      if (reclaimMode === 'ok') {
        return { ok: true, txId: 'tx-stale-999', reclaimedBytes: 8 * 1024 * 1024, deletedFileCount: 2 };
      }
      if (reclaimMode === 'fail') {
        return { ok: false, error: 'vault write locked' };
      }
      throw new Error('disk io failure');
    }
  });

  ctrl.start();
  await Promise.resolve();
  const pill = env.doc.getElementById('ag-topbar-storage-pill');
  assert.equal(pill.getAttribute('aria-expanded'), 'false');

  ctrl.openTopbarPopover();
  assert.equal(pill.getAttribute('aria-expanded'), 'true');
  ctrl.closeTopbarPopover();
  assert.equal(pill.getAttribute('aria-expanded'), 'false');

  pill.focus();
  ctrl.openCleanupCenter({ refreshOnOpen: true });
  const searchBefore = env.doc.getElementById('ag-scc-search-input');
  assert.ok(searchBefore);
  searchBefore.focus();
  searchBefore.dispatchEvent({ type: 'compositionstart' });
  searchBefore.value = 'Alpha';
  searchBefore.setSelectionRange(1, 5);
  searchBefore.dispatchEvent({ type: 'input' });

  openFetchDef.resolve({
    ...initialSnap,
    totals: { ...initialSnap.totals, totalBytes: 66 * 1024 * 1024, sessionCount: 3 },
    sessions: [
      ...initialSnap.sessions,
      {
        conversationId: 'alpha-3',
        title: 'Alpha Fresh Background',
        totalBytes: 26 * 1024 * 1024,
        transcriptBytes: 20 * 1024 * 1024,
        mediaBytes: 2 * 1024 * 1024,
        tempSystemBytes: 3 * 1024 * 1024,
        artifactOtherBytes: 1 * 1024 * 1024,
        reclaimableBytes: 3 * 1024 * 1024,
        reclaimableFileCount: 1,
        fileCount: 4
      }
    ]
  });
  await openFetchDef.promise;
  await Promise.resolve();

  const searchAfter = env.doc.getElementById('ag-scc-search-input');
  assert.equal(searchAfter, searchBefore);
  assert.equal(searchAfter.value, 'Alpha');
  assert.equal(searchAfter.selectionStart, 1);
  assert.equal(searchAfter.selectionEnd, 5);
  assert.equal(env.doc.activeElement, searchBefore);
  assert.ok(env.doc.getElementById('ag-scc-session-list').textContent.includes('Alpha Fresh Background'));

  searchAfter.dispatchEvent({ type: 'compositionend' });
  searchAfter.value = '';
  searchAfter.dispatchEvent({ type: 'input' });

  const reclaimBtn = env.doc.getElementById('ag-scc-reclaim-btn');
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(env.doc.getElementById('ag-scc-undo-restore-btn'));

  const selectAllBtn = env.doc.getElementById('ag-scc-select-all-btn');
  selectAllBtn.click();
  reclaimMode = 'fail';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.doc.getElementById('ag-scc-undo-restore-btn'), null);

  reclaimMode = 'ok';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(env.doc.getElementById('ag-scc-undo-restore-btn'));

  selectAllBtn.click();
  reclaimMode = 'throw';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.doc.getElementById('ag-scc-undo-restore-btn'), null);

  const firstFocusable = env.doc.getElementById('ag-scc-refresh-btn') || env.doc.getElementById('ag-scc-close-btn');
  const closeBtn = env.doc.getElementById('ag-scc-close-btn');
  assert.ok(firstFocusable && closeBtn);
  firstFocusable.focus();
  const shiftTabEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
  assert.equal(shiftTabEvt.defaultPrevented, true);
  assert.equal(shiftTabEvt.propagationStopped, true);
  const lastFocusable = env.doc.activeElement;
  assert.notEqual(lastFocusable, firstFocusable);
  assert.notEqual(lastFocusable, closeBtn);

  const forwardTabEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(forwardTabEvt.defaultPrevented, true);
  assert.equal(forwardTabEvt.propagationStopped, true);
  assert.equal(env.doc.activeElement, firstFocusable);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.isCleanupCenterOpen(), false);
  assert.equal(env.doc.activeElement, pill);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
});

test('R8-12 session-batch-manager：确认弹窗 Tab 焦点陷阱、undoInFlight 严格互斥、9 态筛选兼容与 dispose 绝不复活', async () => {
  const env = createInteractiveDomEnv();
  const list = env.doc.createElement('div');
  list.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = env.doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-1');
  const row2 = env.doc.createElement('div');
  row2.setAttribute('data-testid', 'conversation-row-sidebar');
  row2.setAttribute('data-cascade-id', 'sess-2');
  list.appendChild(row1);
  list.appendChild(row2);
  env.doc.body.appendChild(list);

  const filterPanel = env.doc.createElement('div');
  filterPanel.setAttribute('data-testid', 'ag-sidebar-status-filter-results');
  const filterRow1 = env.doc.createElement('div');
  filterRow1.setAttribute('data-ag-sb-result-row', 'true');
  filterRow1.setAttribute('data-cascade-id', 'sess-1');
  filterPanel.appendChild(filterRow1);
  env.doc.body.appendChild(filterPanel);

  const statusUpdates = [];
  const actionsSent = [];
  let undoDef = null;
  let statusDef = null;

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    onBatchStatusApplied: (ev) => statusUpdates.push(ev),
    invokeBatchAction: async (payload) => {
      actionsSent.push(payload.action);
      if (payload.action === 'set_status') {
        if (statusDef) return statusDef.promise;
        return {
          ok: true,
          txId: 'tx-status-1',
          backupDir: '/tmp/bak-status',
          statusBySession: Object.fromEntries(payload.sessionIds.map((id) => [id, payload.status]))
        };
      }
      if (payload.action === 'transactions') {
        return {
          ok: true,
          transactions: [
            { txId: 'tx-status-1', action: 'set_status', sessionCount: 1, summary: 'Status changed' },
            { txId: 'tx-older-2', action: 'set_pinned', sessionCount: 1, summary: 'Pinned' }
          ]
        };
      }
      if (payload.action === 'undo') {
        if (undoDef) return undoDef.promise;
        return {
          ok: true,
          txId: payload.txId || 'tx-status-1',
          action: 'set_status',
          count: 1,
          restoredIds: ['sess-1'],
          restoredStatuses: { 'sess-1': null }
        };
      }
      if (payload.action === 'preview') {
        return { ok: true, sessionCount: 1, totalFiles: 2, humanSize: '1 MB', confirmToken: 'tok-1', backupPathPromise: '/bak/1' };
      }
      return { ok: true, txId: 'tx-generic', backupDir: '/tmp/bak' };
    }
  });

  ctrl.start();
  ctrl.enterSelectionMode();
  const visibleSelected = ctrl.selectAllVisible();
  assert.deepEqual(visibleSelected, ['sess-1']);

  const stRes = await ctrl.executeStatusUpdateBatch('in_review');
  assert.equal(stRes.ok, true);
  assert.equal(statusUpdates.length, 1);
  assert.equal(statusUpdates[0].status, 'in_review');

  const historyBtn = env.doc.querySelector('[data-testid="ag-batch-history-btn"]');
  historyBtn.click();
  await Promise.resolve();
  await Promise.resolve();

  const restoreOldBtn = env.doc.querySelector('[data-testid="ag-batch-restore-tx-older-2"]');
  assert.ok(restoreOldBtn);
  assert.equal(restoreOldBtn.disabled, false);

  undoDef = createDeferred();
  const actionsBeforeUndo = actionsSent.length;
  const undoPromise = ctrl.triggerUndo('tx-status-1');

  const pinBtn = env.doc.querySelector('[data-testid="ag-batch-act-pin"]');
  const statusBtn = env.doc.querySelector('[data-testid="ag-batch-act-status"]');
  const restoreBtnDuringUndo = env.doc.querySelector('[data-testid="ag-batch-restore-tx-older-2"]');
  assert.equal(pinBtn.disabled, true);
  assert.equal(statusBtn.disabled, true);
  assert.equal(restoreBtnDuringUndo.disabled, true);

  assert.equal(await ctrl.executeQuickPinBatch(), null);
  assert.equal(await ctrl.executeStatusUpdateBatch('shipped'), null);
  assert.equal(await ctrl.executeQuickArchiveBatch(), null);
  assert.equal(await ctrl.executeTagUpdateBatch('add', ['v1']), null);
  assert.equal((await ctrl.openConfirmDialog('delete')).code, 'BUSY');
  assert.equal(await ctrl.triggerUndo('tx-older-2'), null);
  restoreBtnDuringUndo.click();
  assert.equal(actionsSent.length, actionsBeforeUndo + 1);

  undoDef.resolve({
    ok: true,
    txId: 'tx-status-1',
    action: 'set_status',
    count: 1,
    restoredIds: ['sess-1'],
    restoredStatuses: { 'sess-1': null }
  });
  await undoPromise;
  undoDef = null;

  assert.equal(pinBtn.disabled, false);
  assert.equal(statusUpdates[1].action, 'undo_status');

  statusDef = createDeferred();
  const busyStatusPromise = ctrl.executeStatusUpdateBatch('shipped');
  assert.equal(await ctrl.triggerUndo('tx-older-2'), null);
  statusDef.resolve({
    ok: true,
    txId: 'tx-status-2',
    backupDir: '/tmp/bak-status-2',
    statusBySession: { 'sess-1': 'shipped' }
  });
  await busyStatusPromise;
  statusDef = null;

  const deleteBtn = env.doc.querySelector('[data-testid="ag-batch-act-delete"]');
  deleteBtn.focus();
  await ctrl.openConfirmDialog('delete');
  const closeModalBtn = env.doc.querySelector('[data-testid="ag-batch-confirm-close"]');
  const submitModalBtn = env.doc.querySelector('[data-testid="ag-batch-confirm-submit"]');

  closeModalBtn.focus();
  const backTab = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
  assert.equal(backTab.defaultPrevented, true);
  assert.equal(env.doc.activeElement, submitModalBtn);

  const fwdTab = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(fwdTab.defaultPrevented, true);
  assert.equal(env.doc.activeElement, closeModalBtn);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(env.doc.activeElement, deleteBtn);

  const migrateBtn = env.doc.querySelector('[data-testid="ag-batch-act-migrate"]');
  migrateBtn.focus();
  await ctrl.openConfirmDialog('migrate', 'D:/TargetRepo');
  const targetInput = env.doc.querySelector('[data-testid="ag-batch-migrate-target-input"]');
  assert.equal(env.doc.activeElement, targetInput);
  submitModalBtn.focus();
  env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(env.doc.activeElement, closeModalBtn);
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(env.doc.activeElement, migrateBtn);

  ctrl.dispose();
  assert.equal(ctrl.getStats().disposed, true);
  assert.equal(env.getDocListenerCount(), 0);

  ctrl.start();
  ctrl.mount();
  ctrl.enterSelectionMode();
  assert.equal(ctrl.toggleSelectionMode(), false);
  ctrl.selectSession('sess-1');
  assert.deepEqual(ctrl.selectAllVisible(), []);
  assert.equal(ctrl.setEntryVisible(true), false);
  assert.equal((await ctrl.openConfirmDialog('delete')).code, 'DISPOSED');

  const statsAfterDispose = ctrl.getStats();
  assert.equal(statsAfterDispose.disposed, true);
  assert.equal(statsAfterDispose.started, false);
  assert.equal(statsAfterDispose.selectionMode, false);
  assert.equal(statsAfterDispose.observerActive, false);
  assert.equal(statsAfterDispose.selectedCount, 0);
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.doc.querySelector('[data-testid="ag-batch-header-bar"]'), null);
});
