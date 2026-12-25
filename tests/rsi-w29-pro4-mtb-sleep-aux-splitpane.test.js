'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const morphToolbarMod = require(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'));
const auxQuickSwitchMod = require(path.join(ROOT, 'src', 'renderer', 'aux-quick-switch.js'));

function splitSelectors(raw) {
  const out = [];
  let cur = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    if (ch === ',' && bracketDepth === 0 && parenDepth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseSimpleSelector(sel) {
  let rest = String(sel || '').trim();
  const negations = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    negations.push(parseSimpleSelector(inner));
    return '';
  });
  let tagName = '';
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
  if (tagMatch) {
    tagName = tagMatch[0].toUpperCase();
    rest = rest.slice(tagMatch[0].length);
  }
  let idReq = '';
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    idReq = idMatch[1];
    rest = rest.replace(idMatch[0], '');
  }
  const classes = [];
  rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    classes.push(cls);
    return '';
  });
  const attrs = [];
  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const m = inner.match(/^([^=^~|*$]+)(?:(\*=|\^=|=)["']?([^"']*)["']?)?$/);
    if (m) {
      attrs.push({ name: m[1].trim(), op: m[2] || '', val: m[3] !== undefined ? m[3] : null });
    }
    return '';
  });
  return (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (tagName && node.tagName !== tagName) return false;
    if (idReq && node.id !== idReq) return false;
    for (const cls of classes) {
      if (!node.classList.contains(cls)) return false;
    }
    for (const attr of attrs) {
      const cur = node.getAttribute(attr.name);
      if (attr.op === '=') {
        if (cur !== attr.val) return false;
      } else if (attr.op === '^=') {
        if (cur == null || !String(cur).startsWith(attr.val)) return false;
      } else if (attr.op === '*=') {
        if (cur == null || !String(cur).includes(attr.val)) return false;
      } else if (cur === null) {
        return false;
      }
    }
    for (const negFn of negations) {
      if (negFn(node)) return false;
    }
    return true;
  };
}

function compileSelector(selector) {
  const parts = splitSelectors(String(selector || ''));
  const matchers = parts.map((part) => {
    const tokens = part.replace(/^:scope\s*>\s*/, '').trim().split(/\s+/).filter((tok) => tok && tok !== '>');
    const fns = tokens.map((tok) => parseSimpleSelector(tok));
    return (node) => {
      if (fns.length === 0) return false;
      if (!fns[fns.length - 1](node)) return false;
      let cur = node.parentElement;
      for (let i = fns.length - 2; i >= 0; i -= 1) {
        let matched = false;
        while (cur) {
          if (fns[i](cur)) {
            matched = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!matched) return false;
      }
      return true;
    };
  });
  return (node) => matchers.some((fn) => fn(node));
}

function extractHiddenFloatingComposerSelectors(cssText) {
  const cleaned = String(cssText || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [];
  const blockRe = /([^{}]+)\{([^{}]+)\}/g;
  let m;
  while ((m = blockRe.exec(cleaned)) !== null) {
    const header = m[1].trim();
    const body = m[2];
    if (!/display\s*:\s*none\s*!important/i.test(body)) continue;
    for (const sel of splitSelectors(header)) {
      if (sel.includes('aux-pane-floating-composer') || sel.includes('agy-floating-composer-host')) {
        selectors.push(sel);
      }
    }
  }
  return selectors;
}

function createDomEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = new Map();
  const activeTimers = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  let nextRafId = 1;
  let nextTimerId = 1;
  let domWrites = 0;

  function addListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function countListeners(store) {
    let total = 0;
    for (const set of store.values()) total += set.size;
    return total;
  }

  function mkNode(tag = 'div', ownerDoc = null) {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    let textVal = '';

    const styleObj = new Proxy({}, {
      set(target, prop, value) {
        const next = String(value ?? '');
        if (target[prop] !== next) domWrites += 1;
        target[prop] = next;
        styleProps.set(String(prop), next);
        return true;
      },
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const next = String(v ?? '');
            if (styleProps.get(k) !== next) domWrites += 1;
            styleProps.set(k, next);
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            target[camel] = next;
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            if (styleProps.has(k)) domWrites += 1;
            styleProps.delete(k);
            const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            delete target[camel];
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => styleProps.get(k) || '';
        }
        return target[prop] || '';
      }
    });

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      ownerDocument: ownerDoc,
      hidden: false,
      disabled: false,
      isConnected: true,
      title: '',
      type: '',
      style: styleObj,
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const next = String(v || '');
        if (attrs.get('id') !== next) domWrites += 1;
        if (next) attrs.set('id', next);
        else attrs.delete('id');
      },
      get className() { return attrs.get('class') || ''; },
      set className(v) {
        const next = String(v || '');
        if (attrs.get('class') !== next) domWrites += 1;
        attrs.set('class', next);
      },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return textVal;
      },
      set textContent(v) {
        const next = String(v ?? '');
        if (el.children.length > 0 || textVal !== next) domWrites += 1;
        for (const ch of el.children) ch.parentElement = null;
        el.children = [];
        textVal = next;
      },
      get previousElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? el.parentElement.children[idx - 1] : null;
      },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      classList: {
        add(...cs) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          for (const c of cs) if (c && !cur.includes(c)) { cur.push(c); domWrites += 1; }
          attrs.set('class', cur.join(' '));
        },
        remove(...cs) {
          const before = attrs.get('class') || '';
          const next = before.split(/\s+/).filter((x) => x && !cs.includes(x)).join(' ');
          if (next !== before) domWrites += 1;
          attrs.set('class', next);
        },
        toggle(c, force) {
          const next = force === undefined ? !this.contains(c) : Boolean(force);
          if (next) this.add(c);
          else this.remove(c);
          return next;
        },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        if (attrs.get(key) !== val) domWrites += 1;
        attrs.set(key, val);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        if (attrs.has(key)) domWrites += 1;
        attrs.delete(key);
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.isConnected = el.isConnected;
        el.children.push(ch);
        return ch;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.isConnected = el.isConnected;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      after(node) {
        if (!el.parentElement || !node) return;
        el.parentElement.insertBefore(node, el.nextSibling);
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter((c) => c !== el);
          el.parentElement = null;
          el.isConnected = false;
        }
      },
      contains(node) {
        if (!node) return false;
        if (node === el) return true;
        return el.children.some((c) => c.contains(node));
      },
      matches(sel) {
        return compileSelector(sel)(el);
      },
      closest(sel) {
        const matcher = compileSelector(sel);
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matcher(cur)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const parts = splitSelectors(String(sel || ''));
        const out = [];
        const seen = new Set();
        for (const part of parts) {
          const directOnly = part.startsWith(':scope');
          const matcher = compileSelector(part);
          if (directOnly) {
            for (const ch of el.children) {
              if (matcher(ch) && !seen.has(ch)) {
                seen.add(ch);
                out.push(ch);
              }
            }
          } else {
            const walk = (node) => {
              for (const ch of node.children) {
                if (matcher(ch) && !seen.has(ch)) {
                  seen.add(ch);
                  out.push(ch);
                }
                walk(ch);
              }
            };
            walk(el);
          }
        }
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getElementById(id) {
        return el.querySelector(`#${id}`);
      },
      getRootNode() {
        return ownerDoc;
      },
      focus() {
        if (ownerDoc) ownerDoc.activeElement = el;
      },
      getBoundingClientRect() {
        return { left: 20, top: 12, width: 64, height: 28, right: 84, bottom: 40 };
      },
      addEventListener(type, fn, capture) { addListener(listeners, type, fn, capture); },
      removeEventListener(type, fn, capture) { removeListener(listeners, type, fn, capture); },
      dispatchEvent(ev) {
        const e = {
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          ...ev
        };
        if (!e.target) e.target = el;
        for (const fn of [...(listeners.get(`${e.type}:true`) || [])]) fn(e);
        for (const fn of [...(listeners.get(`${e.type}:false`) || [])]) fn(e);
        return e;
      },
      click() {
        return el.dispatchEvent({ type: 'click', target: el });
      }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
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
    trigger() {
      if (this.connected) this._cb([{}], this);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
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
    trigger() {
      if (this.connected) this._cb([{}], this);
    }
  }

  const doc = {
    nodeType: 9,
    hidden: Boolean(opts.hidden),
    visibilityState: opts.visibilityState || (opts.hidden ? 'hidden' : 'visible'),
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement(tag) { return mkNode(tag, doc); },
    createElementNS(_ns, tag) { return mkNode(tag, doc); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(ev) {
      const e = {
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const fn of [...(docListeners.get(`${e.type}:true`) || [])]) fn(e);
      for (const fn of [...(docListeners.get(`${e.type}:false`) || [])]) fn(e);
      return e;
    }
  };

  doc.documentElement = mkNode('html', doc);
  doc.head = mkNode('head', doc);
  doc.body = mkNode('body', doc);
  doc.documentElement.append(doc.head, doc.body);

  const win = {
    document: doc,
    screenX: opts.screenX ?? 100,
    screenY: opts.screenY ?? 80,
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(cb, delay = 0) {
      const id = nextTimerId++;
      activeTimers.set(id, { cb, delay });
      return id;
    },
    clearTimeout(id) { activeTimers.delete(id); },
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(ev) {
      const e = {
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const fn of [...(winListeners.get(`${e.type}:true`) || [])]) fn(e);
      for (const fn of [...(winListeners.get(`${e.type}:false`) || [])]) fn(e);
      return e;
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    rafQueue,
    activeTimers,
    activeMutationObservers,
    activeResizeObservers,
    resetDomWrites() { domWrites = 0; },
    getDomWrites() { return domWrites; },
    getListenerCounts() {
      return {
        doc: countListeners(docListeners),
        win: countListeners(winListeners)
      };
    },
    flushRafs() {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) cb(Date.now());
      return entries.length;
    }
  };
}

function buildSplitSheet(doc, sheetId, opts = {}) {
  const sheet = doc.createElement('div');
  sheet.id = sheetId;
  sheet.className = 'agy-sheet';

  const floatingHost = doc.createElement('div');
  floatingHost.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  const floatingInner = doc.createElement('div');
  floatingInner.className = 'agy-floating-composer-host';
  const floatingComposer = doc.createElement('div');
  floatingComposer.setAttribute('data-testid', 'aux-pane-floating-composer');
  floatingInner.appendChild(floatingComposer);
  floatingHost.appendChild(floatingInner);
  sheet.appendChild(floatingHost);

  const sidePanel = doc.createElement('div');
  sidePanel.setAttribute('data-side-panel-open', opts.open === false ? 'false' : 'true');
  sheet.appendChild(sidePanel);

  let focusScope = null;
  let strip = null;
  let body = null;
  let nativeView = null;
  if (opts.open !== false) {
    focusScope = doc.createElement('div');
    focusScope.setAttribute('data-side-panel-focus-scope', 'true');
    strip = doc.createElement('div');
    strip.setAttribute('data-side-panel-strip', 'true');
    strip.setAttribute('data-active-tab-id', opts.activeTabId || 'browser-1');
    const nativeBtn = doc.createElement('button');
    nativeBtn.setAttribute('data-tab-id', opts.activeTabId || 'browser-1');
    nativeBtn.textContent = opts.tabLabel || 'Browser';
    const plusBtn = doc.createElement('button');
    plusBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
    strip.append(nativeBtn, plusBtn);

    body = doc.createElement('div');
    body.setAttribute('data-side-panel-body', 'true');
    nativeView = doc.createElement('div');
    nativeView.setAttribute('data-testid', `${sheetId}-native-view`);
    body.appendChild(nativeView);

    focusScope.append(strip, body);
    sidePanel.appendChild(focusScope);
  }

  return { sheet, sidePanel, focusScope, strip, body, nativeView, floatingHost, floatingInner, floatingComposer };
}

test('R29-04A: Windows -30000 最小化期间 render() 与 renderMorphToolbarUI 保持 data-page-hidden="true" 且短路休眠，focus/resize 恢复正常坐标自动消费补绘', () => {
  const env = createDomEnv({ screenX: 120, screenY: 80 });
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialScopeKey: 'sess-w29'
  });
  const rootEl = ctrl.mount(container);
  assert.ok(rootEl);

  const snapBase = {
    scopeKey: 'sess-w29',
    lang: 'zh-CN',
    auxViewerVisible: true,
    quotaWindowMode: '5h',
    quota5h: { remainingFraction: 0.72 },
    quota7d: { remainingFraction: 0.85 },
    contextUsed: 40000,
    contextBudget: 200000,
    phase: 'waiting',
    ttftElapsedSec: 2,
    tps: 0
  };

  const first = ctrl.render(snapBase);
  assert.equal(first.applied, true);
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');
  assert.equal(rootEl.getAttribute('data-ttft-running'), 'true');
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '20%');

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(morphToolbarMod.isMorphPageHidden(env.doc, env.win), true);
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');

  env.resetDomWrites();
  const minSnap1 = ctrl.render({
    ...snapBase,
    contextUsed: 120000,
    phase: 'streaming',
    ttftElapsedSec: 5,
    tps: 88
  });
  assert.equal(minSnap1.applied, false);
  assert.equal(minSnap1.deferred, true);
  assert.equal(minSnap1.reason, 'hidden');
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);
  assert.equal(ctrl.getState().hasPendingHiddenSnapshot, true);

  const directMinRes = morphToolbarMod.renderMorphToolbarUI(rootEl, {
    ttft: { running: true, elapsedSeconds: 9 },
    tokSpeed: { value: 99, max: 145, unit: 'tok/s', phase: 'streaming' }
  });
  assert.equal(directMinRes.applied, false);
  assert.equal(directMinRes.deferred, true);
  assert.equal(directMinRes.reason, 'hidden');
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');
  assert.equal(env.getDomWrites(), 0);
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '20%');

  env.win.screenX = 160;
  env.win.screenY = 96;
  env.win.dispatchEvent({ type: 'focus' });

  assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().hasPendingHiddenSnapshot, false);
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '60%');

  env.win.screenX = 100;
  env.win.screenY = -31500;
  const minSnap2 = ctrl.render({
    ...snapBase,
    contextUsed: 160000,
    phase: 'streaming',
    tps: 102
  });
  assert.equal(minSnap2.applied, false);
  assert.equal(minSnap2.deferred, true);
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);

  env.win.screenY = 120;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(rootEl.querySelector('#ag-v2-mtb-context-pct').textContent, '80%');

  ctrl.dispose();
  assert.deepEqual(env.getListenerCounts(), { doc: 0, win: 0 });
});

test('R29-04B: handleKeyDown Escape 分支具备 IME 组字守卫并在收起展开胶囊组时调用 stopPropagation', () => {
  const env = createDomEnv();
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialScopeKey: 'sess-esc'
  });
  const rootEl = ctrl.mount(container);

  ctrl.openGroup('stats-group');
  assert.equal(ctrl.getState().openGroupId, 'stats-group');

  const composingEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(ctrl.getState().openGroupId, 'stats-group');
  assert.notEqual(composingEvt.propagationStopped, true);

  const ime229Evt = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.getState().openGroupId, 'stats-group');
  assert.notEqual(ime229Evt.propagationStopped, true);

  const normalCloseEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.getState().openGroupId, null);
  assert.equal(normalCloseEvt.propagationStopped, true);

  const idleEscEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.notEqual(idleEscEvt.propagationStopped, true);

  rootEl.setAttribute('data-merged-expanded', 'true');
  const mergedCloseEvt = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(rootEl.getAttribute('data-merged-expanded'), 'false');
  assert.equal(mergedCloseEvt.propagationStopped, true);

  ctrl.dispose();
  assert.deepEqual(env.getListenerCounts(), { doc: 0, win: 0 });
});

test('R29-05A: 2.43.1 双 .agy-sheet 分屏仅在当前激活 sheet 标记 data-ag-cm-aux-tab-active 且清理全局 html，不误伤兄弟分屏浮动输入框', () => {
  const env = createDomEnv();
  const left = buildSplitSheet(env.doc, 'sheet-left', { activeTabId: 'browser-left', tabLabel: 'Browser' });
  const right = buildSplitSheet(env.doc, 'sheet-right', { activeTabId: 'swarm-right', tabLabel: 'Swarm' });
  env.doc.body.append(left.sheet, right.sheet);

  env.doc.documentElement.setAttribute('data-ag-cm-aux-tab-active', 'true');

  const pluginHostLeft = env.doc.createElement('div');
  pluginHostLeft.id = 'ag-context-meter-left';
  const pluginHostRight = env.doc.createElement('div');
  pluginHostRight.id = 'ag-context-meter-right';

  const leftCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: left.sheet,
    getPluginHost: () => pluginHostLeft
  });
  const rightCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: right.sheet,
    getPluginHost: () => pluginHostRight
  });

  leftCtrl.sync(left.sidePanel, pluginHostLeft, { forceActive: true, lang: 'zh-CN' });

  assert.equal(left.sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');
  assert.equal(right.sheet.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null);

  const hideSelectors = extractHiddenFloatingComposerSelectors(auxQuickSwitchMod.AUX_NATIVE_TAB_CSS);
  assert.ok(hideSelectors.length >= 6);
  const isNodeHiddenByCss = (node) => hideSelectors.some((sel) => compileSelector(sel)(node));

  assert.equal(isNodeHiddenByCss(left.floatingHost), true);
  assert.equal(isNodeHiddenByCss(left.floatingInner), true);
  assert.equal(isNodeHiddenByCss(left.floatingComposer), true);

  assert.equal(isNodeHiddenByCss(right.floatingHost), false);
  assert.equal(isNodeHiddenByCss(right.floatingInner), false);
  assert.equal(isNodeHiddenByCss(right.floatingComposer), false);

  const repeatLeft = leftCtrl.sync(left.sidePanel, pluginHostLeft, { forceActive: true, lang: 'zh-CN' });
  assert.equal(repeatLeft.skippedDomWrite, true);

  rightCtrl.sync(right.sidePanel, pluginHostRight, { forceActive: true, lang: 'zh-CN' });
  assert.equal(left.sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');
  assert.equal(right.sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null);

  leftCtrl.deactivate('host-tab-click');
  assert.equal(left.sheet.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(right.sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');
  assert.equal(isNodeHiddenByCss(left.floatingHost), false);
  assert.equal(isNodeHiddenByCss(right.floatingHost), true);

  leftCtrl.destroy();
  rightCtrl.destroy();
  assert.equal(left.sheet.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(right.sheet.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.deepEqual(env.getListenerCounts(), { doc: 0, win: 0 });
});

test('R29-05A-fallback: 无 .agy-sheet 的旧单栏 DOM 正确走 html[data-ag-cm-aux-tab-active="true"] 兜底并干净清理', () => {
  const env = createDomEnv();
  const legacyWrap = env.doc.createElement('div');
  const sidePanel = env.doc.createElement('div');
  sidePanel.setAttribute('data-side-panel-focus-scope', 'true');
  const strip = env.doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  const body = env.doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  const floatingHost = env.doc.createElement('div');
  floatingHost.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  sidePanel.append(strip, body);
  legacyWrap.append(floatingHost, sidePanel);
  env.doc.body.appendChild(legacyWrap);

  const pluginHost = env.doc.createElement('div');
  const ctrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    getPluginHost: () => pluginHost
  });

  ctrl.sync(sidePanel, pluginHost, { forceActive: true });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), 'true');
  const hideSelectors = extractHiddenFloatingComposerSelectors(auxQuickSwitchMod.AUX_NATIVE_TAB_CSS);
  assert.equal(hideSelectors.some((sel) => compileSelector(sel)(floatingHost)), true);

  ctrl.deactivate('host-tab-click');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(hideSelectors.some((sel) => compileSelector(sel)(floatingHost)), false);

  ctrl.destroy();
});

test('R29-05B: 显式分屏 scopeRoot 下 detectNativeAuxPanelStructure 与 resolvePaneSheetScope 严禁越界回退 doc.querySelector 误抓兄弟分屏', () => {
  const env = createDomEnv();
  const leftClosed = buildSplitSheet(env.doc, 'sheet-closed', { open: false });
  const rightOpen = buildSplitSheet(env.doc, 'sheet-open', { open: true, activeTabId: 'browser-r' });
  env.doc.body.append(leftClosed.sheet, rightOpen.sheet);

  const resFromClosedSheet = auxQuickSwitchMod.detectNativeAuxPanelStructure(leftClosed.sheet, env.doc);
  assert.equal(resFromClosedSheet.supported, false);
  assert.equal(resFromClosedSheet.stripEl, null);
  assert.equal(resFromClosedSheet.bodyEl, null);

  const resFromClosedPanel = auxQuickSwitchMod.detectNativeAuxPanelStructure(leftClosed.sidePanel, env.doc);
  assert.equal(resFromClosedPanel.supported, false);
  assert.equal(resFromClosedPanel.stripEl, null);

  const resFromOpenSheet = auxQuickSwitchMod.detectNativeAuxPanelStructure(rightOpen.sheet, env.doc);
  assert.equal(resFromOpenSheet.supported, true);
  assert.equal(resFromOpenSheet.stripEl, rightOpen.strip);
  assert.equal(resFromOpenSheet.bodyEl, rightOpen.body);

  const orphanPane = env.doc.createElement('div');
  orphanPane.setAttribute('data-side-panel-focus-scope', 'true');
  env.doc.body.appendChild(orphanPane);
  assert.equal(auxQuickSwitchMod.resolvePaneSheetScope(orphanPane, env.doc), null);
  assert.equal(auxQuickSwitchMod.resolvePaneSheetScope(null, env.doc), null);
  assert.equal(auxQuickSwitchMod.resolvePaneSheetScope(rightOpen.strip, env.doc), rightOpen.sheet);

  leftClosed.sheet.remove();
  assert.equal(auxQuickSwitchMod.resolvePaneSheetScope(null, env.doc), rightOpen.sheet);
  assert.equal(auxQuickSwitchMod.resolvePaneSheetScope(orphanPane, env.doc), null);
});

test('R29-05C: aux-quick-switch 两处 isDocHidden 在 Windows -30000 最小化时短路休眠，focus/resize 恢复后单帧补刷且销毁零泄漏', () => {
  const env = createDomEnv({ screenX: 80, screenY: 60 });
  const pane = buildSplitSheet(env.doc, 'sheet-min', { activeTabId: 'swarm', tabLabel: 'Swarm' });
  env.doc.body.appendChild(pane.sheet);

  const pluginHost = env.doc.createElement('div');
  const nativeCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    scopeRoot: pane.sheet,
    initialActive: true,
    getPluginHost: () => pluginHost
  });
  nativeCtrl.sync(pane.sidePanel, pluginHost, { forceActive: true });

  const qsHost = env.doc.createElement('div');
  env.doc.body.appendChild(qsHost);
  const qsCtrl = auxQuickSwitchMod.createAuxQuickSwitchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN'
  });
  qsCtrl.mount(qsHost);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  assert.equal(auxQuickSwitchMod.isAuxDocHidden(env.doc, env.win), true);

  pane.strip.setAttribute('data-active-tab-id', 'browser-next');
  const hiddenRes = nativeCtrl.sync(pane.sidePanel, pluginHost);
  assert.equal(hiddenRes.hibernated, true);
  assert.equal(nativeCtrl.getState().pendingHiddenSync, true);

  for (const mo of env.activeMutationObservers) mo.trigger();
  for (const ro of env.activeResizeObservers) ro.trigger();
  qsCtrl.sync({ lang: 'en', layoutMode: 'split', mode: 'both' });

  assert.equal(env.rafQueue.size, 0);
  assert.equal(qsCtrl.getState().pendingHiddenSync, true);

  env.win.screenX = 120;
  env.win.screenY = 90;
  env.win.dispatchEvent({ type: 'focus' });
  assert.ok(env.rafQueue.size >= 1);
  env.flushRafs();

  assert.equal(nativeCtrl.getState().pendingHiddenSync, false);
  assert.equal(nativeCtrl.getState().active, false);
  assert.equal(qsCtrl.getState().pendingHiddenSync, false);
  assert.equal(qsHost.querySelector('#ag-aux-quick-switch-bar').getAttribute('data-aux-layout-mode'), 'split');

  env.win.screenY = -31000;
  qsCtrl.sync({ lang: 'zh-CN', layoutMode: 'tab', mode: 'plugin' });
  assert.equal(qsCtrl.getState().pendingHiddenSync, true);
  env.win.screenY = 100;
  env.win.dispatchEvent({ type: 'resize' });
  env.flushRafs();
  assert.equal(qsCtrl.getState().pendingHiddenSync, false);
  assert.equal(qsHost.querySelector('#ag-aux-quick-switch-bar').getAttribute('data-aux-layout-mode'), 'tab');

  nativeCtrl.destroy();
  qsCtrl.destroy();
  assert.deepEqual(env.getListenerCounts(), { doc: 0, win: 0 });
  assert.equal(env.activeMutationObservers.size, 0);
  assert.equal(env.activeResizeObservers.size, 0);
});
