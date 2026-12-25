'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const LIGHTBOX_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'media-lightbox.js'), 'utf8');
const PACK_A_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-a.js'), 'utf8');
const PACK_B_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-b.js'), 'utf8');
const PACK_D_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-d.js'), 'utf8');

function createMockCanvasCtx() {
  return {
    save() {},
    restore() {},
    setTransform() {},
    scale() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {},
    clip() {},
    drawImage() {},
    fillText() {},
    setLineDash() {},
    measureText(txt) { return { width: String(txt || '').length * 6 }; },
    createLinearGradient() { return { addColorStop() {} }; }
  };
}

function createMiniDom(initialHref = 'https://antigravity.local/c/left-id+right-id?focused=left-id') {
  const winListeners = new Map();
  const docListeners = new Map();
  let observerInstances = [];
  let rafQueue = [];
  let rafSeq = 0;

  function addListener(map, type, fn) {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  }
  function removeListener(map, type, fn) {
    if (map.has(type)) map.get(type).delete(fn);
  }
  function dispatchToMap(map, type, ev) {
    const set = map.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) fn(ev);
  }

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cls) { cls.filter(Boolean).forEach((c) => set.add(c)); el._syncClassFromSet(); },
      remove(...cls) { cls.filter(Boolean).forEach((c) => set.delete(c)); el._syncClassFromSet(); },
      toggle(c, force) {
        const on = force === undefined ? !set.has(c) : Boolean(force);
        if (on) set.add(c); else set.delete(c);
        el._syncClassFromSet();
        return on;
      },
      contains(c) { return set.has(c); },
      _set: set
    };
  }

  function parseHtmlInto(parent, html) {
    parent.children.forEach((ch) => { ch.parentNode = null; ch.parentElement = null; });
    parent.children.length = 0;
    const str = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'col']);
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m[4] != null) {
        const cur = stack[stack.length - 1];
        if (cur) cur._text = (cur._text || '') + m[4];
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      if (isClose) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const el = createElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        if (!k || k === '/') continue;
        const v = am[2] != null ? am[2] : (am[3] != null ? am[3] : (am[4] != null ? am[4] : ''));
        el.setAttribute(k, v);
      }
      const cur = stack[stack.length - 1];
      cur.appendChild(el);
      if (!voidTags.has(tag) && !attrStr.trim().endsWith('/')) {
        stack.push(el);
      }
    }
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    const parts = s.split(/(?=[.#\[])/);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('.')) {
        if (!el.classList.contains(part.slice(1))) return false;
      } else if (part.startsWith('#')) {
        if (el.id !== part.slice(1)) return false;
      } else if (part.startsWith('[')) {
        const m = part.match(/^\[([^=\]]+)(?:(\^|\$|\*)?=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
        if (!m) return false;
        const attrName = m[1];
        const op = m[2] || '';
        const expected = m[3] ?? m[4] ?? m[5];
        if (!el.hasAttribute(attrName)) return false;
        if (expected !== undefined) {
          const actual = String(el.getAttribute(attrName) || '');
          if (op === '^') { if (!actual.startsWith(expected)) return false; }
          else if (op === '$') { if (!actual.endsWith(expected)) return false; }
          else if (op === '*') { if (!actual.includes(expected)) return false; }
          else if (actual !== expected) return false;
        }
      } else {
        const cleanTag = part.replace(/:not\([^)]*\)/g, '');
        if (cleanTag && el.tagName.toLowerCase() !== cleanTag.toLowerCase()) return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const group of groups) {
      const tokens = group.replace(/:scope\s*>\s*/g, '').split(/\s+/).filter(Boolean);
      if (!tokens.length) continue;
      let idx = tokens.length - 1;
      if (!matchSingleSelector(el, tokens[idx])) continue;
      idx--;
      let cur = el.parentElement;
      let ok = true;
      while (idx >= 0) {
        if (tokens[idx] === '>') {
          idx--;
          if (!cur || !matchSingleSelector(cur, tokens[idx])) { ok = false; break; }
          cur = cur.parentElement;
          idx--;
        } else {
          while (cur && !matchSingleSelector(cur, tokens[idx])) cur = cur.parentElement;
          if (!cur) { ok = false; break; }
          cur = cur.parentElement;
          idx--;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  function walkElements(root, out = []) {
    for (const ch of root.children) {
      out.push(ch);
      walkElements(ch, out);
    }
    return out;
  }

  function createElement(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const datasetRaw = {};
    const dataset = new Proxy(datasetRaw, {
      set(target, prop, val) {
        target[prop] = String(val);
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrs.set(attrKey, String(val));
        return true;
      },
      deleteProperty(target, prop) {
        delete target[prop];
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrs.delete(attrKey);
        return true;
      }
    });
    const styleProps = new Map();
    const style = new Proxy({
      cursor: '',
      transform: '',
      width: '',
      height: '',
      transition: '',
      maxWidth: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); }
    }, {
      set(target, prop, val) { target[prop] = val; return true; }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      children: [],
      parentNode: null,
      parentElement: null,
      style,
      dataset,
      hidden: false,
      disabled: false,
      value: '',
      open: false,
      tabIndex: -1,
      scrollTop: 0,
      clientWidth: 1080,
      clientHeight: 520,
      offsetWidth: 1080,
      offsetHeight: 520,
      offsetLeft: 0,
      offsetTop: 0,
      naturalWidth: 800,
      naturalHeight: 600,
      width: 600,
      height: 240,
      selectionStart: 0,
      _text: '',
      _capturedPointers: new Set(),
      _listeners: listeners,
      _attrs: attrs,
      _syncClassFromSet() {
        const cls = Array.from(el.classList._set).join(' ');
        if (cls) attrs.set('class', cls); else attrs.delete('class');
      },
      get className() { return Array.from(el.classList._set).join(' '); },
      set className(v) {
        el.classList._set.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => el.classList._set.add(c));
        el._syncClassFromSet();
      },
      get isConnected() {
        let p = el;
        while (p) {
          if (p === doc.body || p === doc.documentElement || p === doc) return true;
          if (p._host) p = p._host;
          else p = p.parentNode;
        }
        return false;
      },
      get firstElementChild() { return el.children[0] || null; },
      get childElementCount() { return el.children.length; },
      get textContent() {
        return (el._text || '') + el.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        el.children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() {
        if (el._innerHTML && el.children.length === 0) return el._innerHTML;
        const serialize = (node) => {
          const tag = node.tagName.toLowerCase();
          const attrText = Array.from(node._attrs.entries()).map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join('');
          const inner = (node._text || '') + node.children.map(serialize).join('');
          return `<${tag}${attrText}>${inner}</${tag}>`;
        };
        return (el._text || '') + el.children.map(serialize).join('');
      },
      set innerHTML(v) {
        el._innerHTML = String(v || '');
        el._text = '';
        parseHtmlInto(el, el._innerHTML);
      },
      get src() { return el._src || ''; },
      set src(v) {
        el._src = String(v || '');
        attrs.set('src', el._src);
        if (typeof el.onload === 'function') queueMicrotask(() => { if (typeof el.onload === 'function') el.onload(); });
      },
      get currentSrc() { return el._src || ''; },
      getRootNode() {
        let p = el;
        while (p.parentNode) p = p.parentNode;
        return p._isShadowRoot ? p : doc;
      },
      attachShadow() {
        const sr = createElement('shadow-root');
        sr._isShadowRoot = true;
        sr._host = el;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      setAttribute(name, val) {
        const k = String(name);
        const s = String(val ?? '');
        attrs.set(k, s);
        if (k === 'id') el.id = s;
        else if (k === 'class') el.className = s;
        else if (k === 'value') el.value = s;
        else if (k === 'hidden') el.hidden = true;
        else if (k === 'disabled') el.disabled = true;
        else if (k.startsWith('data-')) {
          const dk = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          dataset[dk] = s;
        }
      },
      getAttribute(name) {
        const k = String(name);
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(name) { return attrs.has(String(name)); },
      removeAttribute(name) {
        const k = String(name);
        attrs.delete(k);
        if (k === 'hidden') el.hidden = false;
        if (k === 'disabled') el.disabled = false;
        if (k === 'src') el._src = '';
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          const idx = child.parentNode.children.indexOf(child);
          if (idx >= 0) child.parentNode.children.splice(idx, 1);
        }
        child.parentNode = el;
        child.parentElement = el._isShadowRoot ? null : el;
        el.children.push(child);
        return child;
      },
      removeChild(child) {
        if (child && child.parentNode === el) child.remove();
        return child;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') el._text = (el._text || '') + n;
          else if (n) el.appendChild(n);
        }
      },
      replaceChildren(...nodes) {
        el.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        el.children.length = 0;
        el.append(...nodes);
      },
      replaceWith(nextNode) {
        if (!el.parentNode || !el.parentNode.children) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx < 0) return;
        el.parentNode.children.splice(idx, 1, nextNode);
        nextNode.parentNode = el.parentNode;
        nextNode.parentElement = el.parentElement;
        el.parentNode = null;
        el.parentElement = null;
      },
      remove() {
        if (!el.parentNode || !el.parentNode.children) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
        el.parentElement = null;
      },
      contains(target) {
        let p = target;
        while (p) {
          if (p === el) return true;
          p = p.parentNode;
        }
        return false;
      },
      matches(sel) { return matchesSelector(el, sel); },
      closest(sel) {
        let p = el;
        while (p && p.nodeType === 1) {
          if (matchesSelector(p, sel)) return p;
          p = p.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        return walkElements(el).filter((node) => matchesSelector(node, sel));
      },
      querySelector(sel) {
        const list = walkElements(el);
        for (const node of list) if (matchesSelector(node, sel)) return node;
        return null;
      },
      addEventListener(type, fn) { addListener(listeners, type, fn); },
      removeEventListener(type, fn) { removeListener(listeners, type, fn); },
      dispatchEvent(ev) {
        const eventObj = Object.assign({
          type: '',
          target: el,
          currentTarget: el,
          bubbles: true,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          stopImmediatePropagation() { this._stopped = true; }
        }, ev);
        let cur = el;
        while (cur) {
          eventObj.currentTarget = cur;
          const propHandler = cur['on' + eventObj.type];
          if (typeof propHandler === 'function') propHandler(eventObj);
          dispatchToMap(cur._listeners || new Map(), eventObj.type, eventObj);
          if (eventObj._stopped || !eventObj.bubbles) break;
          cur = cur.parentNode;
        }
        return !eventObj.defaultPrevented;
      },
      focus() {
        const rn = el.getRootNode();
        if (rn && rn._isShadowRoot) rn.activeElement = el;
        doc.activeElement = el;
      },
      setSelectionRange(a) { el.selectionStart = a; },
      setPointerCapture(pid) { el._capturedPointers.add(pid); },
      releasePointerCapture(pid) { el._capturedPointers.delete(pid); },
      showModal() { el.open = true; },
      close() { el.open = false; if (typeof el.onclose === 'function') el.onclose(); },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: el.clientWidth || 600, height: el.clientHeight || 220, right: el.clientWidth || 600, bottom: el.clientHeight || 220 };
      },
      getContext() { return createMockCanvasCtx(); },
      animate() { return { cancel() {} }; }
    };
    el.classList = makeClassList(el);
    return el;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement,
    addEventListener(type, fn) { addListener(docListeners, type, fn); },
    removeEventListener(type, fn) { removeListener(docListeners, type, fn); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    getElementById(id) { return doc.body.querySelector('#' + id) || doc.documentElement.querySelector('#' + id); },
    getSelection() { return { toString() { return ''; } }; }
  };
  doc.documentElement = createElement('html');
  doc.head = createElement('head');
  doc.body = createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.connected = false;
      observerInstances.push(this);
    }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
    trigger(records) { if (this.connected) this._cb(records); }
  }

  const locationObj = {
    href: initialHref,
    pathname: new URL(initialHref).pathname,
    search: new URL(initialHref).search,
    setHref(nextHref) {
      this.href = nextHref;
      const u = new URL(nextHref);
      this.pathname = u.pathname;
      this.search = u.search;
    }
  };

  const win = {
    location: locationObj,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    document: doc,
    addEventListener(type, fn) { addListener(winListeners, type, fn); },
    removeEventListener(type, fn) { removeListener(winListeners, type, fn); },
    dispatchEvent(ev) { dispatchToMap(winListeners, ev.type, ev); },
    getComputedStyle() {
      return {
        getPropertyValue() { return ''; },
        pointerEvents: 'auto'
      };
    },
    getSelection() { return { toString() { return ''; } }; },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    _listenerCount(type) { return winListeners.has(type) ? winListeners.get(type).size : 0; }
  };

  function requestAnimationFrame(fn) {
    const id = ++rafSeq;
    rafQueue.push({ id, fn });
    return id;
  }
  function cancelAnimationFrame(id) {
    rafQueue = rafQueue.filter((x) => x.id !== id);
  }
  function flushRaf() {
    const cur = rafQueue.splice(0, rafQueue.length);
    for (const item of cur) item.fn(performance.now());
  }

  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    WeakSet,
    JSON,
    RegExp,
    Error,
    TypeError,
    Promise,
    URL,
    URLSearchParams,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    performance,
    requestAnimationFrame,
    cancelAnimationFrame,
    MutationObserver: MockMutationObserver,
    Option: function Option(text, value) {
      const opt = createElement('option');
      opt.textContent = String(text ?? '');
      opt.value = String(value ?? text ?? '');
      return opt;
    },
    window: win,
    document: doc,
    location: locationObj,
    getComputedStyle: win.getComputedStyle
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);

  return {
    sandbox,
    window: win,
    document: doc,
    location: locationObj,
    getObservers: () => observerInstances,
    flushRaf
  };
}

test('R21-11A: media-lightbox preserves connected pending queue on 2.43.1 split-pane focus switch and clears on real route change', () => {
  const env = createMiniDom('https://antigravity.local/c/conv-left+conv-right?focused=conv-left');
  vm.runInContext(LIGHTBOX_SRC, env.sandbox, { filename: 'media-lightbox.js' });
  const viewer = env.sandbox.AGMediaLightbox.createMediaLightbox({
    t: (k) => k,
    readMedia: async () => ({ ok: false })
  });
  viewer.start();

  const bodyObserver = env.getObservers()[0];
  assert.ok(bodyObserver, 'body MutationObserver should be active');

  const connectedNode = env.document.createElement('div');
  env.document.body.appendChild(connectedNode);
  const detachedNode = env.document.createElement('div');

  bodyObserver.trigger([
    { type: 'childList', target: env.document.body, addedNodes: [connectedNode, detachedNode], removedNodes: [] }
  ]);
  assert.equal(viewer.getStats().pendingAddedCount, 2);
  const epochBeforeFocusSwitch = viewer.getStats().routeEpoch;

  env.location.setHref('https://antigravity.local/c/conv-left+conv-right?focused=conv-right');
  const clearedSameSplit = viewer.notifyRouteChange();
  assert.equal(clearedSameSplit, false);
  assert.equal(viewer.getStats().routeEpoch, epochBeforeFocusSwitch);
  assert.equal(viewer.getStats().pendingAddedCount, 1);

  env.location.setHref('https://antigravity.local/c/conv-right+conv-left?focused=conv-left');
  const clearedSwappedSplit = viewer.notifyRouteChange();
  assert.equal(clearedSwappedSplit, false);
  assert.equal(viewer.getStats().routeEpoch, epochBeforeFocusSwitch);
  assert.equal(viewer.getStats().pendingAddedCount, 1);

  env.location.setHref('https://antigravity.local/c/conv-left+conv-third?focused=conv-third');
  const clearedDifferentSplit = viewer.notifyRouteChange();
  assert.equal(clearedDifferentSplit, true);
  assert.equal(viewer.getStats().routeEpoch, epochBeforeFocusSwitch + 1);
  assert.equal(viewer.getStats().pendingAddedCount, 0);

  viewer.dispose();
});

test('R21-11B: media-lightbox pan drag self-heals on buttons===0, lostpointercapture, pointercancel, window blur, and guards IME keydown', async () => {
  const env = createMiniDom('https://antigravity.local/c/single-conv');
  vm.runInContext(LIGHTBOX_SRC, env.sandbox, { filename: 'media-lightbox.js' });
  const viewer = env.sandbox.AGMediaLightbox.createMediaLightbox({
    t: (k) => k,
    readMedia: async () => ({
      ok: true,
      kind: 'image',
      mime: 'image/png',
      base64: 'iVBORw0KGgo=',
      name: 'sample.png',
      bytes: 128
    })
  });
  viewer.start();

  const blurListenersBefore = env.window._listenerCount('blur');
  viewer.openLocalPath('C:/tmp/sample.png');
  await new Promise((r) => setTimeout(r, 15));

  const host = env.document.documentElement.querySelector('[data-ag-media-lightbox]');
  assert.ok(host && host.shadowRoot, 'lightbox dialog host should be mounted');
  assert.equal(env.window._listenerCount('blur'), blurListenersBefore + 1);

  const dialog = host.shadowRoot.querySelector('dialog');
  const stage = host.shadowRoot.querySelector('[data-stage]');
  const img = stage.querySelector('img');
  assert.ok(dialog && stage && img, 'dialog, stage, and img should exist');

  dialog.dispatchEvent({ type: 'keydown', key: '+', isComposing: false, keyCode: 187 });
  dialog.dispatchEvent({ type: 'keydown', key: '+', isComposing: false, keyCode: 187 });

  const startDrag = () => {
    stage.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      pointerId: 7,
      clientX: 100,
      clientY: 100,
      target: img
    });
    assert.equal(stage.style.cursor, 'grabbing');
  };

  startDrag();
  stage.dispatchEvent({
    type: 'pointermove',
    isTrusted: true,
    pointerType: 'mouse',
    buttons: 0,
    pointerId: 7,
    clientX: 140,
    clientY: 140,
    target: img
  });
  assert.equal(stage.style.cursor, '');
  assert.equal(img.style.cursor, 'grab');

  startDrag();
  stage.dispatchEvent({ type: 'lostpointercapture', pointerId: 7, target: stage });
  assert.equal(stage.style.cursor, '');

  startDrag();
  stage.dispatchEvent({ type: 'pointercancel', pointerId: 7, target: stage });
  assert.equal(stage.style.cursor, '');

  startDrag();
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(stage.style.cursor, '');

  dialog.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(dialog.open, true);
  dialog.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(dialog.open, true);

  dialog.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(dialog.open, false);
  assert.equal(env.window._listenerCount('blur'), blurListenersBefore);

  viewer.dispose();
});

test('R21-12A: proto-pack-a and proto-pack-b include cacheWrite in fallback total context and cacheHitPct denominators', () => {
  const env = createMiniDom('https://antigravity.local/c/conv-metrics');
  vm.runInContext(PACK_A_SRC, env.sandbox, { filename: 'proto-pack-a.js' });
  vm.runInContext(PACK_B_SRC, env.sandbox, { filename: 'proto-pack-b.js' });

  const packA = env.sandbox.__AGProtoPackA;
  const packB = env.sandbox.__AGProtoPackB;
  assert.ok(packA && packB);

  const sampleCalls = [
    {
      n: 1,
      freshInputTokens: 1000,
      cacheReadTokens: 9000,
      cacheWriteTokens: 90000,
      outputTokens: 500,
      ttftSec: 1.2,
      totalDurationSec: 2.5,
      modelDurationSec: 2.5
    },
    {
      n: 2,
      freshInputTokens: 91000,
      freshInputIncludesCacheWrite: true,
      cacheReadTokens: 9000,
      cacheWriteTokens: 90000,
      outputTokens: 600,
      ttftSec: 1.0,
      totalDurationSec: 2.0,
      modelDurationSec: 2.0
    }
  ];

  const normA = packA.normalizeLiveData({ calls: sampleCalls, contextBudget: 200000 });
  assert.equal(normA.calls[0].inp, 100000);
  assert.equal(normA.calls[0].ctx, 100000);
  assert.equal(normA.calls[0].hit, 9);
  assert.equal(normA.calls[1].fresh, 1000);
  assert.equal(normA.calls[1].inp, 100000);
  assert.equal(normA.calls[1].hit, 9);

  const c01Host = env.document.createElement('div');
  env.document.body.appendChild(c01Host);
  const c01 = packA.mountCard01(c01Host, { calls: sampleCalls, contextBudget: 200000 }, { width: 920, height: 420, disableResizeObserver: true });
  assert.ok(c01Host.innerHTML.includes('9.0%'), 'card 01 summary should compute 9.0% cache hit with cacheWrite in denominator');
  c01.destroy();

  const c02Host = env.document.createElement('div');
  env.document.body.appendChild(c02Host);
  const c02 = packA.mountCard02(c02Host, { calls: sampleCalls, contextBudget: 200000 }, { width: 920, height: 420, disableResizeObserver: true });
  assert.ok(c02Host.innerHTML.includes('9.0%'), 'card 02 aggregate footer should compute 9.0% hit with cacheWrite');
  c02.destroy();

  const c04Host = env.document.createElement('div');
  env.document.body.appendChild(c04Host);
  const c04 = packB.mountCard04(c04Host, {
    asc: [
      {
        n: 1,
        freshInputTokens: 1500,
        cacheReadTokens: 8500,
        cacheWriteTokens: 90000,
        outputTokens: 300,
        ttftSec: 1.4,
        modelDurationSec: 2.4,
        model: 'gemini-3.1-pro-high'
      }
    ]
  }, { width: 980, height: 480, disableResizeObserver: true });

  const geo04 = c04.getGeo();
  assert.ok(geo04 && Array.isArray(geo04.bars));
  const ttftBar = geo04.bars.find((b) => b.s && b.s.kind === 'ttft');
  assert.ok(ttftBar, 'ttft segment should be generated');
  assert.equal(ttftBar.s.ctx, 100000);
  assert.ok(Math.abs(ttftBar.s.hit - 0.085) < 1e-6);
  c04.destroy();
});

test('R21-12B: proto-pack-b preserves active search input during IME composition/typing, removes redundant mousemove, and keeps row toggle', () => {
  assert.equal(PACK_B_SRC.includes('onElMouseMove04'), false);
  assert.equal(PACK_B_SRC.includes("addEventListener('mousemove', onElMouseMove04)"), false);

  const env = createMiniDom('https://antigravity.local/c/conv-ime');
  vm.runInContext(PACK_B_SRC, env.sandbox, { filename: 'proto-pack-b.js' });
  const packB = env.sandbox.__AGProtoPackB;

  const host = env.document.createElement('div');
  env.document.body.appendChild(host);
  const data = {
    segs: [
      { id: 1, kind: 'ttft', g: 1, s: 0, d: 800, name: 'TTFT wait', ctx: 100000, hit: 0.9 },
      { id: 2, kind: 'exec', g: 1, s: 820, d: 450, name: 'read_file · app.js', tool: 'read_file' },
      { id: 3, kind: 'exec', g: 2, s: 1300, d: 350, name: 'grep_search · token', tool: 'grep_search' }
    ],
    now: 1700
  };
  const handle = packB.mountCard04(host, data, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });

  const inputBefore = host.querySelector('input[data-q]');
  assert.ok(inputBefore, 'search input should exist in XL tier');
  inputBefore.focus();
  assert.equal(env.document.activeElement, inputBefore);

  inputBefore.dispatchEvent({ type: 'compositionstart', target: inputBefore, bubbles: true });
  inputBefore.value = 'zhongwen';
  inputBefore.dispatchEvent({ type: 'input', target: inputBefore, isComposing: true, bubbles: true });
  assert.equal(host.querySelector('input[data-q]'), inputBefore);
  assert.equal(handle.getState().q, '');

  handle.update(data, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });
  assert.equal(host.querySelector('input[data-q]'), inputBefore);
  assert.equal(env.document.activeElement, inputBefore);

  inputBefore.dispatchEvent({ type: 'keydown', target: inputBefore, key: 'Escape', isComposing: true, keyCode: 229, bubbles: true });
  assert.equal(host.querySelector('input[data-q]'), inputBefore);

  inputBefore.value = 'read_file';
  inputBefore.dispatchEvent({ type: 'compositionend', target: inputBefore, bubbles: true });
  assert.equal(host.querySelector('input[data-q]'), inputBefore);
  assert.equal(handle.getState().q, 'read_file');

  inputBefore.value = 'grep';
  inputBefore.dispatchEvent({ type: 'input', target: inputBefore, isComposing: false, bubbles: true });
  assert.equal(host.querySelector('input[data-q]'), inputBefore);
  assert.equal(handle.getState().q, 'grep');

  inputBefore.value = '';
  inputBefore.dispatchEvent({ type: 'input', target: inputBefore, isComposing: false, bubbles: true });
  const row = host.querySelector('tr.r[data-sid="2"]');
  assert.ok(row);
  row.dispatchEvent({ type: 'click', target: row, bubbles: true });
  assert.equal(handle.getState().sel, 2);
  const rowAgain = host.querySelector('tr.r[data-sid="2"]');
  rowAgain.dispatchEvent({ type: 'click', target: rowAgain, bubbles: true });
  assert.equal(handle.getState().sel, null);

  handle.destroy();
});

test('R21-12C: proto-pack-b and proto-pack-d canvas brush self-heals on buttons===0, lostpointercapture, and window blur', () => {
  const env = createMiniDom('https://antigravity.local/c/conv-brush');
  vm.runInContext(PACK_B_SRC, env.sandbox, { filename: 'proto-pack-b.js' });
  vm.runInContext(PACK_D_SRC, env.sandbox, { filename: 'proto-pack-d.js' });
  const packB = env.sandbox.__AGProtoPackB;
  const packD = env.sandbox.__AGProtoPackD;

  const h04 = env.document.createElement('div');
  env.document.body.appendChild(h04);
  const c04 = packB.mountCard04(h04, {
    segs: [
      { id: 1, kind: 'ttft', g: 1, s: 0, d: 600, name: 'TTFT', ctx: 50000, hit: 0.8 },
      { id: 2, kind: 'exec', g: 1, s: 650, d: 500, name: 'read_file', tool: 'read_file' }
    ],
    now: 1200
  }, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });

  const cv04 = h04.querySelector('canvas[data-fsp-v="trace"]');
  assert.ok(cv04);
  const begin04 = () => {
    cv04.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 11, clientX: 140, clientY: 50, target: cv04, bubbles: true });
    assert.ok(c04.getState().brush, 'card04 brush should start');
  };

  begin04();
  env.window.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 11, clientX: 220, clientY: 60 });
  assert.equal(c04.getState().brush, null);

  begin04();
  cv04.dispatchEvent({ type: 'lostpointercapture', pointerId: 11, target: cv04, bubbles: true });
  assert.equal(c04.getState().brush, null);

  begin04();
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(c04.getState().brush, null);
  c04.destroy();

  const h05 = env.document.createElement('div');
  env.document.body.appendChild(h05);
  const c05 = packB.mountCard05(h05, {
    asc: [
      { n: 1, freshInputTokens: 2000, cacheReadTokens: 8000, cacheWriteTokens: 10000, outputTokens: 300, model: 'gemini-3.1-pro-high' },
      { n: 2, freshInputTokens: 1500, cacheReadTokens: 9000, cacheWriteTokens: 2000, outputTokens: 400, model: 'gemini-3.1-pro-high' }
    ]
  }, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });
  const cv05 = h05.querySelector('canvas[data-fsp-v="tokbars"]');
  assert.ok(cv05);
  cv05.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientX: 80, clientY: 40, target: cv05, bubbles: true });
  assert.ok(c05.getState().brush);
  cv05.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 12, clientX: 120, clientY: 45, target: cv05, bubbles: true });
  assert.equal(c05.getState().brush, null);
  cv05.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientX: 80, clientY: 40, target: cv05, bubbles: true });
  cv05.dispatchEvent({ type: 'lostpointercapture', pointerId: 12, target: cv05, bubbles: true });
  assert.equal(c05.getState().brush, null);
  cv05.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientX: 80, clientY: 40, target: cv05, bubbles: true });
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(c05.getState().brush, null);
  c05.destroy();

  const h06 = env.document.createElement('div');
  env.document.body.appendChild(h06);
  const c06 = packB.mountCard06(h06, {
    asc: [
      { n: 1, ttftSec: 1.2, modelDurationSec: 2.5, toolDurationSec: 0.4, totalDurationSec: 2.9, outputTokens: 200 },
      { n: 2, ttftSec: 0.9, modelDurationSec: 2.1, toolDurationSec: 0.3, totalDurationSec: 2.4, outputTokens: 180 }
    ]
  }, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });
  const wf06 = h06.querySelector('canvas[data-fsp-v="wfall"]');
  assert.ok(wf06);
  wf06.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientX: 90, clientY: 30, target: wf06, bubbles: true });
  assert.ok(c06.getState().brush);
  env.window.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 13, clientX: 140, clientY: 40 });
  assert.equal(c06.getState().brush, null);
  wf06.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientX: 90, clientY: 30, target: wf06, bubbles: true });
  wf06.dispatchEvent({ type: 'lostpointercapture', pointerId: 13, target: wf06, bubbles: true });
  assert.equal(c06.getState().brush, null);
  wf06.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientX: 90, clientY: 30, target: wf06, bubbles: true });
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(c06.getState().brush, null);
  c06.destroy();

  const h08 = env.document.createElement('div');
  env.document.body.appendChild(h08);
  const c08 = packB.mountCard08(h08, {
    asc: [
      { n: 1, contextTokens: 50000, freshInputTokens: 1000, cacheReadTokens: 49000 },
      { n: 2, contextTokens: 20000, compactedFrom: 50000, freshInputTokens: 2000, cacheReadTokens: 18000 }
    ]
  }, { width: 960, height: 460, tier: 'XL', disableResizeObserver: true });
  const cv08 = h08.querySelector('canvas[data-fsp-v="evline"]');
  assert.ok(cv08);
  cv08.dispatchEvent({ type: 'pointerdown', button: 0, isPrimary: true, pointerId: 14, clientX: 60, clientY: 30, target: cv08, bubbles: true });
  cv08.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 14, clientX: 110, clientY: 40, target: cv08, bubbles: true });
  assert.equal(env.document.body.classList.contains('agp-b-dragging'), false);
  cv08.dispatchEvent({ type: 'pointerdown', button: 0, isPrimary: true, pointerId: 14, clientX: 60, clientY: 30, target: cv08, bubbles: true });
  cv08.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 1, pointerId: 14, clientX: 110, clientY: 40, target: cv08, bubbles: true });
  assert.equal(env.document.body.classList.contains('agp-b-dragging'), true);
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(env.document.body.classList.contains('agp-b-dragging'), false);
  c08.destroy();

  const h11 = env.document.createElement('div');
  env.document.body.appendChild(h11);
  const blurCountBefore11 = env.window._listenerCount('blur');
  const c11 = packD.mountCard11(h11, {
    requests: [
      { n: 1, agentName: 'main', freshInputTokens: 2000, cacheReadTokens: 8000, cacheWriteTokens: 10000, outputTokens: 300, totalDurationSec: 2, relSec: -20 },
      { n: 2, agentName: 'worker-a', freshInputTokens: 1000, cacheReadTokens: 4000, cacheWriteTokens: 5000, outputTokens: 200, totalDurationSec: 1.5, relSec: -10 }
    ]
  }, { width: 920, height: 420, viz: 'squad', disableResizeObserver: true });
  assert.equal(env.window._listenerCount('blur'), blurCountBefore11 + 1);

  const cv11 = h11.querySelector('canvas[data-fsp-v="agmulti"]');
  assert.ok(cv11);
  const begin11 = () => {
    cv11.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 21, clientX: 220, clientY: 20, target: cv11, bubbles: true });
    cv11.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 1, pointerId: 21, clientX: 280, clientY: 40, target: cv11, bubbles: true });
    assert.equal(cv11.style.cursor, 'grabbing');
  };

  begin11();
  cv11.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 21, clientX: 300, clientY: 50, target: cv11, bubbles: true });
  assert.equal(cv11.style.cursor, 'grab');

  begin11();
  cv11.dispatchEvent({ type: 'lostpointercapture', pointerId: 21, target: cv11, bubbles: true });
  assert.equal(cv11.style.cursor, 'grab');

  begin11();
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(cv11.style.cursor, 'grab');

  c11.destroy();
  assert.equal(env.window._listenerCount('blur'), blurCountBefore11);
});

test('R21-12 guard: proto-pack-a/b/d contain no banned words, no disallowed branding wording, and no banned purple palette', () => {
  const disallowedBrand = 'Pro ' + 'Max';
  const bannedWordRe = new RegExp('驾驶舱|全景驾驶舱|cockpit|圣诞|火焰尺|存储舱|元凶|' + disallowedBrand, 'i');
  const bannedPurpleRe = /#(?:7c5cff|8b5cf6|a855f7|8c72d8|9b82e0|b7a2f0|7a5ac8|c76293|d56c9e)\b|--ag-host-accent\b|--primary\b/i;
  for (const [name, src] of [['proto-pack-a.js', PACK_A_SRC], ['proto-pack-b.js', PACK_B_SRC], ['proto-pack-d.js', PACK_D_SRC]]) {
    assert.equal(bannedWordRe.test(src), false, `${name} must not contain banned words`);
    assert.equal(bannedPurpleRe.test(src), false, `${name} must not contain banned purple tokens`);
  }
});
