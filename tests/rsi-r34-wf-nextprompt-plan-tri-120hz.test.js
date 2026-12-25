'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const NEXT_PROMPT_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js'), 'utf8');
const NEXT_PROMPT_ALIGN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt-alignment.js'), 'utf8');
const THEME_TRI_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
const planRedesign = require('../src/renderer/plan-page-redesign');

function matchesSingleSimpleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel || !el || el.nodeType !== 1) return false;
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\*=|\^=|=)"([^"]*)")?\]/);
      if (!m) return false;
      const attrName = m[1];
      const op = m[2];
      const val = m[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== val) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(val)) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.startsWith(val)) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesDescendantSelector(el, rawSelector) {
  const parts = String(rawSelector || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSingleSimpleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let matched = false;
    while (cur && cur.nodeType === 1) {
      if (matchesSingleSimpleSelector(cur, parts[i])) {
        matched = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!matched) return false;
  }
  return true;
}

function matchesComplexSelectorList(el, selector) {
  const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (matchesDescendantSelector(el, part)) return true;
  }
  return false;
}

function createNpDomNode(tagName = 'DIV') {
  const attrs = new Map();
  const props = new Map();
  const listeners = new Map();
  let rectValue = { left: 100, top: 100, width: 320, height: 42, right: 420, bottom: 142 };
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    parentNode: null,
    childNodes: [],
    children: [],
    hidden: false,
    disabled: false,
    isConnected: true,
    value: undefined,
    scrollHeight: 24,
    _ownText: '',
    rectReads: 0,
    style: {
      display: '',
      opacity: '',
      visibility: '',
      top: '',
      left: '',
      width: '',
      height: '',
      minHeight: '',
      maxHeight: '',
      fontSize: '',
      lineHeight: '',
      fontFamily: '',
      letterSpacing: '',
      paddingTop: '',
      paddingRight: '',
      paddingBottom: '',
      paddingLeft: '',
      setProperty(k, v) { props.set(k, String(v)); this[k] = String(v); },
      removeProperty(k) { props.delete(k); this[k] = ''; },
      getPropertyValue(k) { return props.get(k) || this[k] || ''; }
    },
    setRect(nextRect) {
      rectValue = {
        left: nextRect.left,
        top: nextRect.top,
        width: nextRect.width,
        height: nextRect.height,
        right: nextRect.right ?? (nextRect.left + nextRect.width),
        bottom: nextRect.bottom ?? (nextRect.top + nextRect.height)
      };
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return attrs.get('class') || ''; },
    set className(v) { attrs.set('class', String(v || '')); },
    classList: {
      add(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
        for (const c of cs) {
          if (c && !cur.includes(c)) cur.push(c);
        }
        attrs.set('class', cur.join(' '));
      },
      remove(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter((x) => x && !cs.includes(x));
        attrs.set('class', cur.join(' '));
      },
      contains(c) {
        return (attrs.get('class') || '').split(/\s+/).includes(c);
      }
    },
    get textContent() {
      if (node.childNodes.length > 0) {
        return node.childNodes.map((ch) => (ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || ''))).join('');
      }
      return node._ownText;
    },
    set textContent(v) {
      node._ownText = String(v ?? '');
      node.childNodes = [];
      node.children = [];
    },
    hasAttribute(k) { return attrs.has(k); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = node;
      child.parentNode = node;
      child.isConnected = node.isConnected;
      node.childNodes.push(child);
      if (child.nodeType !== 3) node.children.push(child);
      return child;
    },
    remove() {
      if (node.parentElement) {
        const p = node.parentElement;
        p.childNodes = p.childNodes.filter((x) => x !== node);
        p.children = p.children.filter((x) => x !== node);
      }
      node.parentElement = null;
      node.parentNode = null;
      node.isConnected = false;
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    closest(selector) {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (matchesComplexSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children) {
          if (matchesComplexSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(selector) {
      return node.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = listeners.get(ev?.type) || [];
      for (const fn of arr.slice()) fn(ev);
    },
    getBoundingClientRect() {
      node.rectReads += 1;
      return { ...rectValue };
    },
    focus() {}
  };
  return node;
}

function createNextPromptHarness({
  pathname = '/c/11111111-1111-1111-1111-111111111111',
  search = '',
  withAlignmentModule = true,
  predictNextPromptImpl = null
} = {}) {
  const html = createNpDomNode('HTML');
  const head = createNpDomNode('HEAD');
  const body = createNpDomNode('BODY');
  html.appendChild(head);
  html.appendChild(body);

  const docListeners = new Map();
  const winListeners = new Map();
  let activeEl = body;
  let rafSeq = 0;
  const rafQueue = new Map();
  const cancelledRafIds = [];
  const predictCalls = [];
  const roInstances = [];
  let typingPredictorDismissCalls = 0;

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnectCount = 0;
      roInstances.push(this);
    }
    observe(target) {
      if (target) this.targets.add(target);
    }
    unobserve(target) {
      this.targets.delete(target);
    }
    disconnect() {
      this.disconnectCount += 1;
      this.targets.clear();
    }
    trigger(entries = []) {
      if (this.targets.size === 0) return;
      this.cb(entries, this);
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
    }
    observe(target) {
      if (target) this.targets.add(target);
    }
    disconnect() {
      this.targets.clear();
    }
  }

  const doc = {
    head,
    body,
    documentElement: html,
    hidden: false,
    visibilityState: 'visible',
    defaultView: null,
    get activeElement() { return activeEl; },
    setActiveElement(el) { activeEl = el; },
    createElement(tag) {
      const el = createNpDomNode(tag);
      el.ownerDocument = doc;
      return el;
    },
    getElementById(id) { return html.querySelector(`#${id}`); },
    querySelector(sel) { return html.querySelector(sel); },
    querySelectorAll(sel) { return html.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) {
        fn(ev);
      }
    }
  };

  const requestAnimationFrame = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    if (rafQueue.has(id)) {
      cancelledRafIds.push(id);
      rafQueue.delete(id);
    }
  };
  const flushRaf = (ts = 16) => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(ts);
    return entries.length;
  };

  const loc = { protocol: 'https:', hostname: '127.0.0.1', pathname, search };
  const win = {
    location: loc,
    document: doc,
    screenX: 120,
    screenY: 80,
    screenLeft: 120,
    screenTop: 80,
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el) => ({
      position: 'relative',
      display: el?.style?.display || 'block',
      visibility: el?.style?.visibility || 'visible',
      opacity: el?.style?.opacity || '1',
      fontSize: '14px',
      lineHeight: '21px',
      fontFamily: 'Inter, sans-serif',
      fontWeight: '400',
      letterSpacing: '0px',
      textIndent: '0px',
      paddingTop: '8px',
      paddingRight: '12px',
      paddingBottom: '8px',
      paddingLeft: '12px',
      borderTopWidth: '0px',
      borderLeftWidth: '0px'
    }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) {
        fn(ev);
      }
    },
    contextMeterAPI: {
      predictNextPrompt: async (payload) => {
        predictCalls.push(payload);
        if (typeof predictNextPromptImpl === 'function') {
          return predictNextPromptImpl(payload, predictCalls.length);
        }
        return { ok: true, suggestion: `next-step-${predictCalls.length}`, model: 'gemini-3-flash' };
      }
    }
  };
  doc.defaultView = win;

  const state = {
    disposed: false,
    route: '11111111-1111-1111-1111-111111111111',
    livePendingRequest: false,
    compacting: false,
    lastDomCompactingActive: false,
    awaitingAutoRecovery: false,
    count: 1,
    latest: null,
    sessionCalls: [],
    sessionTimeline: null,
    timelineData: null
  };

  const sandbox = {
    window: win,
    document: doc,
    location: loc,
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    WeakMap,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    Promise,
    state,
    accountsUiState: { overview: { activeAccountEmail: 'dev@example.com', activeAccountScopeKey: 'acct:dev@example.com' } },
    quotaState: { accountScopeKey: 'acct:dev@example.com', snapshot: null },
    lastComputedQuotaView: null,
    ANTIGRAVITY_TOKEN_DATA: { rawPayload: {}, planStatus: {} },
    currentPanelLanguage: 'zh-CN',
    activeDisposers: new Set(),
    typingPredictorCtrl: {
      isEnabled: () => false,
      dismiss: () => { typingPredictorDismissCalls += 1; }
    },
    sameRouteId: (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(),
    t: (k) => k,
    setTimeout,
    clearTimeout,
    queueMicrotask
  };
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);
  if (withAlignmentModule) {
    vm.runInContext(NEXT_PROMPT_ALIGN_SRC, sandbox);
  }
  vm.runInContext(`${NEXT_PROMPT_SRC}
  this.__npExports = {
    setEnabled(v) { nextPromptEnabled = Boolean(v); },
    getState() { return nextPromptState; },
    bindNextPromptComposerListeners,
    renderNextPromptGhost,
    maybeRequestNextPromptPrediction,
    dismissNextPromptSuggestion,
    disposeNextPrompt
  };`, sandbox);

  return {
    exports: sandbox.__npExports,
    doc,
    win,
    body,
    loc,
    state,
    rafQueue,
    cancelledRafIds,
    flushRaf,
    predictCalls,
    roInstances,
    docListeners,
    winListeners,
    getTypingPredictorDismissCalls: () => typingPredictorDismissCalls
  };
}

function createPlanTestDom() {
  const elementsById = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let probeMeasureCalls = 0;

  function createEl(tagName = 'div', id = '') {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _className = '';
    let _text = '';
    let rectBox = { left: 80, top: 90, right: 320, bottom: 126, width: 240, height: 36 };
    const node = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      hidden: false,
      isConnected: true,
      parentNode: null,
      parentElement: null,
      children: [],
      rectReadCount: 0,
      style: {
        display: '',
        visibility: '',
        opacity: '',
        left: '',
        top: '',
        width: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { styleProps.delete(k); delete this[k]; },
        getPropertyValue(k) { return styleProps.get(k) || this[k] || ''; }
      },
      setRect(r) {
        rectBox = {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          right: r.right ?? (r.left + r.width),
          bottom: r.bottom ?? (r.top + r.height)
        };
      },
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', _className);
      },
      classList: {
        add(...names) {
          for (const n of names) { if (n) classSet.add(n); }
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        toggle(n, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(n);
          if (on) classSet.add(n);
          else classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
          return on;
        },
        contains(n) { return classSet.has(n); }
      },
      get textContent() {
        return _text + node.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        node.children.length = 0;
        _text = String(v ?? '');
      },
      get innerHTML() { return _text; },
      set innerHTML(v) {
        node.children.length = 0;
        _text = String(v ?? '');
      },
      hasAttribute(k) { return attrs.has(k); },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id') {
          node.id = sv;
          if (sv) elementsById.set(sv, node);
        } else if (k === 'class') {
          node.className = sv;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (!ch) return ch;
        ch.parentNode = node;
        ch.parentElement = node;
        ch.isConnected = node.isConnected;
        node.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        ch.parentNode = node;
        ch.parentElement = node;
        ch.isConnected = node.isConnected;
        const idx = ref ? node.children.indexOf(ref) : -1;
        if (idx >= 0) node.children.splice(idx, 0, ch);
        else node.children.push(ch);
        return ch;
      },
      remove() {
        if (node.parentElement) {
          const idx = node.parentElement.children.indexOf(node);
          if (idx >= 0) node.parentElement.children.splice(idx, 1);
        }
        node.parentElement = null;
        node.parentNode = null;
        node.isConnected = false;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentElement || cur.parentNode || null;
        }
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (sel.split(',').some((s) => {
            const clean = s.trim();
            if (clean.startsWith('.')) return cur.classList?.contains?.(clean.slice(1));
            if (clean.startsWith('#')) return cur.id === clean.slice(1);
            return false;
          })) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      getRootNode() { return rootShadow; },
      getBoundingClientRect() {
        node.rectReadCount += 1;
        if (node.getAttribute('aria-hidden') === 'true' && node.parentElement === body) {
          probeMeasureCalls += 1;
          const len = String(node.textContent || '').length;
          return { left: -9999, top: -9999, right: -9999 + len * 8 + 20, bottom: -9970, width: len * 8 + 20, height: 28 };
        }
        return { ...rectBox };
      },
      focus() {}
    };
    if (id) node.setAttribute('id', id);
    return node;
  }

  const head = createEl('head');
  const body = createEl('body');
  const shadowHost = createEl('div', 'ag-context-meter');
  body.appendChild(shadowHost);
  const rootShadow = createEl('div', 'mock-shadow-root');
  rootShadow.host = shadowHost;
  rootShadow.getElementById = (id) => elementsById.get(id) || null;

  const panelTokens = createEl('section', 'panel-tokens');
  rootShadow.appendChild(panelTokens);
  const summaryBar = createEl('div', 'plan-summary-bar');
  const priceBadge = createEl('div', 'plan-summary-price-badge');
  const priceVal = createEl('span', 'plan-summary-price-val');
  const priceCny = createEl('span', 'plan-summary-price-cny');
  const priceDelta = createEl('span', 'plan-summary-price-delta');
  priceBadge.appendChild(priceVal);
  priceBadge.appendChild(priceCny);
  priceBadge.appendChild(priceDelta);
  summaryBar.appendChild(priceBadge);
  panelTokens.appendChild(summaryBar);

  const doc = {
    head,
    body,
    documentElement: body,
    hidden: false,
    visibilityState: 'visible',
    createElement: (tag) => createEl(tag),
    getElementById: (id) => elementsById.get(id) || null,
    addEventListener(type, fn, capture = false) {
      const key = `${type}::${Boolean(capture)}`;
      if (!docListeners.has(key)) docListeners.set(key, []);
      docListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}::${Boolean(capture)}`;
      const arr = docListeners.get(key);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchDoc(type, ev = {}, capture = false) {
      const key = `${type}::${Boolean(capture)}`;
      for (const fn of (docListeners.get(key) || []).slice()) {
        fn({ type, ...ev });
      }
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 100,
    screenY: 100,
    screenLeft: 100,
    screenTop: 100,
    getComputedStyle: (el) => ({
      display: el?.style?.display || 'block',
      visibility: el?.style?.visibility || 'visible',
      overflowY: el?.style?.overflowY || 'visible',
      overflowX: el?.style?.overflowX || 'visible',
      overflow: el?.style?.overflow || 'visible',
      paddingLeft: '8px',
      paddingRight: '8px',
      fontFamily: 'Inter, sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      letterSpacing: '0px',
      borderLeftWidth: '1.5px',
      borderRightWidth: '1.5px',
      getPropertyValue: () => ''
    }),
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb) => {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchWin(type, ev = {}) {
      for (const fn of (winListeners.get(type) || []).slice()) {
        fn({ type, ...ev });
      }
    }
  };

  const flushRaf = (ts = Date.now()) => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(ts);
    return entries.length;
  };

  return {
    doc,
    win,
    body,
    rootShadow,
    panelTokens,
    priceBadge,
    elementsById,
    rafQueue,
    flushRaf,
    createEl,
    getProbeMeasureCalls: () => probeMeasureCalls,
    resetProbeMeasureCalls: () => { probeMeasureCalls = 0; }
  };
}

function createThemeTriSwitchTestEnv() {
  const modHolder = {};
  const loader = new Function('window', 'module', 'exports', `${THEME_TRI_SRC}\n;`);
  loader(modHolder, {}, {});
  const mod = modHolder.AGThemeTriSwitch;

  function makeNode(tag) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleMap = new Map();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      textContent: '',
      innerHTML: '',
      parentElement: null,
      children: [],
      shadowRoot: null,
      width: 0,
      height: 0,
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        attrs.set('class', node.className);
      },
      style: {
        cssText: '',
        setProperty(k, v) { styleMap.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { styleMap.delete(k); delete this[k]; },
        getPropertyValue(k) { return styleMap.get(k) || this[k] || ''; }
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); node.className = Array.from(classes).join(' '); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); node.className = Array.from(classes).join(' '); },
        contains(c) { return classes.has(c); }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') node.id = String(v);
        if (k === 'class') {
          classes.clear();
          String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
          node.className = String(v);
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (!ch) return ch;
        ch.parentElement = node;
        node.children.push(ch);
        return ch;
      },
      append(...items) {
        for (const it of items) node.appendChild(it);
      },
      attachShadow() {
        const sr = makeNode('shadow-root');
        node.shadowRoot = sr;
        return sr;
      },
      getContext() {
        return {
          canvas: { style: {} },
          setTransform() {},
          clearRect() {},
          save() {},
          restore() {},
          beginPath() {},
          roundRect() {},
          rect() {},
          fill() {}
        };
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (sel === '.track' && ch.classList.contains('track')) out.push(ch);
            else if (sel === '.stop-hint' && ch.classList.contains('stop-hint')) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (sel === '[data-stop]' && cur.getAttribute('data-stop')) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      setPointerCapture() {},
      hasPointerCapture() { return false; },
      releasePointerCapture() {},
      focus() {},
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 62, height: 26, right: 62, bottom: 26 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const arr = listeners.get(ev.type) || [];
        for (const fn of arr.slice()) fn(ev);
      }
    };
    return node;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: makeNode('html'),
    body: makeNode('body'),
    createElement: (tag) => makeNode(tag),
    addEventListener() {},
    removeEventListener() {}
  };
  const win = {
    devicePixelRatio: 1,
    screenX: 100,
    screenY: 100,
    performance: { now: () => 1000 },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({
      backgroundColor: 'rgb(24, 24, 27)',
      color: 'rgb(244, 244, 245)',
      getPropertyValue: () => ''
    }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    addEventListener() {},
    removeEventListener() {}
  };

  return { mod, doc, win };
}

test('R34-10.1: next-prompt mounts single-instance ResizeObserver with rAF coalesced geometry sync and zero leak on dismiss/dispose', async () => {
  const routeId = '11111111-1111-1111-1111-111111111111';
  const harness = createNextPromptHarness({
    pathname: `/c/${routeId}`,
    withAlignmentModule: true
  });
  try {
    harness.exports.setEnabled(true);
    harness.exports.bindNextPromptComposerListeners();

    const conv = harness.doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-cascade-id', routeId);
    const comp = harness.doc.createElement('div');
    comp.classList.add('surface-composer');
    const anchor = harness.doc.createElement('div');
    const editor = harness.doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');

    anchor.setRect({ left: 260, top: 620, width: 720, height: 54 });
    editor.setRect({ left: 274, top: 628, width: 692, height: 38 });

    anchor.appendChild(editor);
    comp.appendChild(anchor);
    conv.appendChild(comp);
    harness.body.appendChild(conv);
    harness.doc.setActiveElement(editor);

    const res = await harness.exports.maybeRequestNextPromptPrediction({
      routeId,
      composer: comp,
      turnKey: 'turn-resize-1',
      turns: [
        { role: 'user', sourceType: 'user', text: 'Inspect layout alignment', status: 'completed' },
        { role: 'assistant', sourceType: 'assistant', text: 'Layout checked.', status: 'completed' }
      ]
    });
    assert.equal(res.ok, true);
    harness.flushRaf();

    const npState = harness.exports.getState();
    const ghost = npState.ghostEl;
    assert.ok(ghost);
    assert.equal(ghost.hidden, false);
    assert.equal(harness.roInstances.length, 1);
    const ro = harness.roInstances[0];
    assert.equal(ro.targets.has(editor), true);
    assert.equal(ro.targets.has(anchor), true);
    assert.equal(ghost.style.left, '14px');
    assert.equal(ghost.style.top, '8px');
    assert.equal(ghost.style.width, '692px');

    harness.exports.renderNextPromptGhost(comp, 'Updated follow-up suggestion');
    harness.flushRaf();
    assert.equal(harness.roInstances.length, 1);
    assert.equal(ro.targets.has(editor), true);
    assert.equal(ro.targets.has(anchor), true);

    anchor.setRect({ left: 640, top: 620, width: 410, height: 54 });
    editor.setRect({ left: 662, top: 632, width: 366, height: 38 });
    const readsBeforeBurst = editor.rectReads;

    ro.trigger([{ target: anchor }]);
    ro.trigger([{ target: editor }]);
    ro.trigger([{ target: anchor }]);
    assert.equal(harness.rafQueue.size, 1);
    assert.equal(editor.rectReads, readsBeforeBurst);

    harness.flushRaf();
    assert.equal(ghost.style.left, '22px');
    assert.equal(ghost.style.top, '12px');
    assert.equal(ghost.style.width, '366px');

    anchor.setRect({ left: 300, top: 620, width: 500, height: 54 });
    editor.setRect({ left: 316, top: 628, width: 468, height: 38 });
    ro.trigger([{ target: editor }]);
    assert.equal(harness.rafQueue.size, 1);

    harness.exports.dismissNextPromptSuggestion(true);
    assert.equal(harness.rafQueue.size, 0);
    assert.ok(harness.cancelledRafIds.length >= 1);
    assert.equal(ro.targets.size, 0);
    assert.equal(npState.resizeObserver, null);
    assert.equal(npState.resizeRafId, null);

    harness.exports.renderNextPromptGhost(comp, 'Second suggestion before dispose');
    harness.flushRaf();
    assert.equal(harness.roInstances.length, 2);
    const ro2 = harness.roInstances[1];
    assert.equal(ro2.targets.size, 2);
    ro2.trigger([{ target: editor }]);
    assert.equal(harness.rafQueue.size, 1);

    harness.exports.disposeNextPrompt();
    assert.equal(harness.rafQueue.size, 0);
    assert.equal(ro2.targets.size, 0);
    assert.equal(npState.resizeObserver, null);
  } finally {
    harness.exports.disposeNextPrompt();
  }
});

test('R34-10.2: next-prompt blocks prediction requests when document.hidden or screenX/Y <= -30000 and triggers on demand upon wake + empty editor focus', async () => {
  const routeId = '22222222-2222-2222-2222-222222222222';
  const harness = createNextPromptHarness({
    pathname: `/c/${routeId}`,
    predictNextPromptImpl: async () => ({
      ok: true,
      suggestion: 'Run verification after wake',
      model: 'gemini-3-flash'
    })
  });
  try {
    harness.exports.setEnabled(true);
    const conv = harness.doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-cascade-id', routeId);
    const comp = harness.doc.createElement('div');
    comp.classList.add('surface-composer');
    const editor = harness.doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    comp.appendChild(editor);
    conv.appendChild(comp);
    harness.body.appendChild(conv);
    harness.doc.setActiveElement(harness.body);

    const turns = [
      { role: 'user', sourceType: 'user', text: 'Run background build', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: 'Background build finished.', status: 'completed' }
    ];

    harness.doc.hidden = true;
    harness.doc.visibilityState = 'hidden';
    const hiddenRes = await harness.exports.maybeRequestNextPromptPrediction({
      routeId,
      composer: comp,
      turnKey: 'turn-bg-1',
      turns,
      source: 'poll-final'
    });
    assert.equal(hiddenRes.skipped, true);
    assert.equal(hiddenRes.deferred, true);
    assert.equal(hiddenRes.reason, 'window_hidden_or_minimized');
    assert.equal(harness.predictCalls.length, 0);
    assert.equal(harness.exports.getState().attemptedTurnKeys.has('turn-bg-1'), false);
    assert.ok(harness.exports.getState().pendingWakePrediction);

    harness.doc.hidden = false;
    harness.doc.visibilityState = 'visible';
    harness.win.screenX = -32000;
    harness.win.screenY = -32000;
    const minRes = await harness.exports.maybeRequestNextPromptPrediction({
      routeId,
      composer: comp,
      turnKey: 'turn-bg-1',
      turns,
      source: 'scan-done'
    });
    assert.equal(minRes.skipped, true);
    assert.equal(minRes.deferred, true);
    assert.equal(minRes.reason, 'window_hidden_or_minimized');
    assert.equal(harness.predictCalls.length, 0);

    harness.win.screenX = 160;
    harness.win.screenY = -30000;
    const edgeMinRes = await harness.exports.maybeRequestNextPromptPrediction({
      routeId,
      composer: comp,
      turnKey: 'turn-bg-1',
      turns,
      source: 'poll-final'
    });
    assert.equal(edgeMinRes.skipped, true);
    assert.equal(harness.predictCalls.length, 0);

    harness.win.screenX = 160;
    harness.win.screenY = 90;
    harness.doc.dispatchEvent({ type: 'visibilitychange' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(harness.predictCalls.length, 0, 'Unfocused wake must not spend quota before empty composer is focused');

    harness.doc.setActiveElement(editor);
    harness.doc.dispatchEvent({ type: 'focusin', target: editor });
    await new Promise((r) => setTimeout(r, 10));
    harness.flushRaf();

    assert.equal(harness.predictCalls.length, 1);
    assert.equal(harness.exports.getState().suggestion, 'Run verification after wake');
    assert.equal(harness.exports.getState().ghostEl?.hidden, false);
    assert.equal(harness.exports.getState().pendingWakePrediction, null);

    harness.exports.dismissNextPromptSuggestion(true);
    harness.win.screenX = -32000;
    const secondTurns = [
      { role: 'user', sourceType: 'user', text: 'Run second background suite', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: 'Second background suite passed.', status: 'completed' }
    ];
    const preFocusedDeferred = await harness.exports.maybeRequestNextPromptPrediction({
      routeId,
      composer: comp,
      turnKey: 'turn-bg-2',
      turns: secondTurns,
      source: 'poll-final'
    });
    assert.equal(preFocusedDeferred.skipped, true);
    assert.equal(harness.predictCalls.length, 1);

    harness.win.screenX = 140;
    harness.win.dispatchEvent({ type: 'focus' });
    await new Promise((r) => setTimeout(r, 10));
    harness.flushRaf();
    assert.equal(harness.predictCalls.length, 2);
    assert.equal(harness.exports.getState().ghostEl?.hidden, false);
  } finally {
    harness.exports.disposeNextPrompt();
  }
});

test('R34-10.3: next-prompt silently skips background split-pane preemption while user focuses non-empty draft in sibling pane', async () => {
  const leftRoute = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const rightRoute = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveInflightRight = null;
  const harness = createNextPromptHarness({
    pathname: `/c/${leftRoute}+${rightRoute}`,
    search: `?focused=${leftRoute}`,
    predictNextPromptImpl: (payload) => {
      if (payload.turnId === 'right-inflight-turn') {
        return new Promise((resolve) => {
          resolveInflightRight = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        suggestion: 'Verify right pane changes',
        model: 'gemini-3-flash'
      });
    }
  });
  try {
    harness.exports.setEnabled(true);
    harness.state.route = `${leftRoute}+${rightRoute}`;

    const leftConv = harness.doc.createElement('div');
    leftConv.setAttribute('data-testid', 'conversation-view');
    leftConv.setAttribute('data-cascade-id', leftRoute);
    const leftComp = harness.doc.createElement('div');
    leftComp.classList.add('surface-composer');
    const leftEd = harness.doc.createElement('div');
    leftEd.setAttribute('data-lexical-editor', 'true');
    leftEd.setAttribute('contenteditable', 'true');
    leftEd.textContent = 'writing active draft in left pane';
    leftComp.appendChild(leftEd);
    leftConv.appendChild(leftComp);

    const rightConv = harness.doc.createElement('div');
    rightConv.setAttribute('data-testid', 'conversation-view');
    rightConv.setAttribute('data-cascade-id', rightRoute);
    const rightComp = harness.doc.createElement('div');
    rightComp.classList.add('surface-composer');
    const rightEd = harness.doc.createElement('div');
    rightEd.setAttribute('data-lexical-editor', 'true');
    rightEd.setAttribute('contenteditable', 'true');
    rightComp.appendChild(rightEd);
    rightConv.appendChild(rightComp);

    harness.body.appendChild(leftConv);
    harness.body.appendChild(rightConv);
    harness.doc.setActiveElement(leftEd);

    const rightTurns = [
      { role: 'user', sourceType: 'user', text: 'Run right pane worker', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: 'Right pane worker completed.', status: 'completed' }
    ];

    const skipByRouteOnly = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: rightRoute,
      turnKey: 'right-turn-1',
      turns: rightTurns,
      source: 'poll-final'
    });
    assert.equal(skipByRouteOnly.skipped, true);
    assert.equal(skipByRouteOnly.reason, 'other_pane_draft_active');
    assert.equal(harness.predictCalls.length, 0);
    assert.equal(harness.getTypingPredictorDismissCalls(), 0);
    assert.equal(leftEd.textContent, 'writing active draft in left pane');

    const skipWithExplicitComp = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: rightRoute,
      composer: rightComp,
      turnKey: 'right-turn-1',
      turns: rightTurns,
      source: 'poll-final'
    });
    assert.equal(skipWithExplicitComp.skipped, true);
    assert.equal(skipWithExplicitComp.reason, 'other_pane_draft_active');
    assert.equal(harness.predictCalls.length, 0);
    assert.equal(harness.getTypingPredictorDismissCalls(), 0);

    leftEd.textContent = '';
    const inflightPromise = harness.exports.maybeRequestNextPromptPrediction({
      routeId: rightRoute,
      composer: rightComp,
      turnKey: 'right-inflight-turn',
      turns: rightTurns,
      source: 'poll-final'
    });
    assert.equal(harness.predictCalls.length, 1);

    leftEd.textContent = 'started typing while right pane request in flight';
    resolveInflightRight({
      ok: true,
      suggestion: 'Cached right pane suggestion',
      model: 'gemini-3-flash'
    });
    const inflightOut = await inflightPromise;
    assert.equal(inflightOut.skipped, true);
    assert.equal(inflightOut.stale, true);
    assert.equal(inflightOut.reason, 'other_pane_draft_active');
    assert.equal(harness.getTypingPredictorDismissCalls(), 0);
    assert.equal(Boolean(harness.exports.getState().ghostEl && !harness.exports.getState().ghostEl.hidden), false);

    harness.loc.search = `?focused=${rightRoute}`;
    harness.doc.setActiveElement(rightEd);
    harness.doc.dispatchEvent({ type: 'focusin', target: rightEd });
    await new Promise((r) => setTimeout(r, 10));
    harness.flushRaf();

    assert.equal(harness.predictCalls.length, 1, 'Focusing right pane should reuse cached response without extra network call');
    assert.equal(harness.exports.getState().suggestion, 'Cached right pane suggestion');
    assert.equal(harness.exports.getState().composerEl, rightComp);
    assert.equal(harness.exports.getState().ghostEl?.hidden, false);
  } finally {
    harness.exports.disposeNextPrompt();
  }
});

test('R34-11.1: plan-page-redesign winResizeHandler short-circuits to dirty with zero probeEl reflow when hidden, minimized (-30000), or badge unmounted/hidden', () => {
  const dom = createPlanTestDom();
  const ctrl = planRedesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getEl: (id) => dom.elementsById.get(id) || null
  });
  try {
    ctrl.bindDomEvents();
    ctrl.animatePriceBadge({
      symbol: '$',
      num: 19.99,
      cycle: '/mo',
      cnyText: '~ 145 CNY',
      cnyNum: 145,
      forceDirect: true
    });
    assert.ok(dom.getProbeMeasureCalls() >= 1);
    assert.equal(ctrl.isPriceBadgeDirty(), false);

    const probesBefore = dom.body.children.filter((c) => c.getAttribute('aria-hidden') === 'true').length;
    dom.resetProbeMeasureCalls();

    dom.doc.hidden = true;
    dom.doc.visibilityState = 'hidden';
    dom.win.dispatchWin('resize');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 0);
    assert.equal(ctrl.isPriceBadgeDirty(), true);

    dom.doc.hidden = false;
    dom.doc.visibilityState = 'visible';
    dom.doc.dispatchDoc('visibilitychange');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 1);
    assert.equal(ctrl.isPriceBadgeDirty(), false);

    dom.resetProbeMeasureCalls();
    dom.win.screenX = -32000;
    dom.win.screenY = -32000;
    dom.win.dispatchWin('resize');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 0);
    assert.equal(ctrl.isPriceBadgeDirty(), true);

    dom.win.screenX = 120;
    dom.win.screenY = 120;
    dom.panelTokens.hidden = true;
    dom.panelTokens.setAttribute('hidden', '');
    dom.win.dispatchWin('resize');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 0);
    assert.equal(ctrl.isPriceBadgeDirty(), true);

    dom.panelTokens.hidden = false;
    dom.panelTokens.removeAttribute('hidden');
    dom.priceBadge.isConnected = false;
    dom.win.dispatchWin('resize');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 0);
    assert.equal(ctrl.isPriceBadgeDirty(), true);

    const probesAfter = dom.body.children.filter((c) => c.getAttribute('aria-hidden') === 'true').length;
    assert.equal(probesAfter, probesBefore);

    dom.priceBadge.isConnected = true;
    dom.win.dispatchWin('focus');
    dom.flushRaf();
    assert.equal(dom.getProbeMeasureCalls(), 1);
    assert.equal(ctrl.isPriceBadgeDirty(), false);
  } finally {
    ctrl.destroy();
  }
});

test('R34-11.2: openLanguageWheelPopover filters unrelated 120Hz scroll containers and throttles ancestor scroll repositioning via rAF', () => {
  const dom = createPlanTestDom();
  const settingsScroller = dom.createEl('div', 'host-settings-scroller');
  const triggerBtn = dom.createEl('button', 'lang-wheel-trigger');
  settingsScroller.appendChild(triggerBtn);
  dom.body.appendChild(settingsScroller);

  const chatScroller = dom.createEl('div', 'background-chat-stream-120hz');
  dom.body.appendChild(chatScroller);

  const pop = planRedesign.openLanguageWheelPopover({
    doc: dom.doc,
    win: dom.win,
    triggerEl: triggerBtn,
    currentLang: 'zh-CN'
  });
  assert.ok(pop);
  try {
    const initialReads = pop.box.rectReadCount;
    assert.ok(initialReads >= 1);

    for (let i = 0; i < 120; i += 1) {
      dom.doc.dispatchDoc('scroll', { target: chatScroller, composedPath: () => [chatScroller, dom.body, dom.doc] }, true);
    }
    assert.equal(dom.rafQueue.size, 0, 'Unrelated chat scroll must not schedule rAF');
    dom.flushRaf();
    assert.equal(pop.box.rectReadCount, initialReads, 'Unrelated chat scroll must trigger zero layout reads');

    for (let i = 0; i < 24; i += 1) {
      dom.doc.dispatchDoc('scroll', { target: settingsScroller, composedPath: () => [settingsScroller, dom.body, dom.doc] }, true);
    }
    assert.equal(dom.rafQueue.size, 1, '24 ancestor scroll events within a frame must coalesce to 1 rAF');
    assert.equal(pop.box.rectReadCount, initialReads, 'Ancestor scroll must not synchronously reflow before rAF');

    dom.flushRaf();
    const afterCoalescedFrameReads = pop.box.rectReadCount;
    assert.ok(afterCoalescedFrameReads > initialReads);
    assert.ok(afterCoalescedFrameReads - initialReads <= 2);

    dom.doc.dispatchDoc('scroll', { target: settingsScroller, composedPath: () => [settingsScroller, dom.body, dom.doc] }, true);
    assert.equal(dom.rafQueue.size, 1);
    pop.close({ restoreFocus: false });
    assert.equal(dom.rafQueue.size, 0, 'Closing popover must cancel pending viewport rAF');
  } finally {
    pop.close({ restoreFocus: false });
  }
});

test('R34-11.3: theme-tri-switch handleKeyDown guards against IME composition (isComposing and keyCode 229)', () => {
  const { mod, doc, win } = createThemeTriSwitchTestEnv();
  let mode = 'auto';
  const selectedModes = [];
  let dragCancelCount = 0;

  const sw = mod.mount({
    document: doc,
    window: win,
    getMode: () => mode,
    onSelect: (next) => {
      mode = next;
      selectedModes.push(next);
    },
    onDragCancel: () => {
      dragCancelCount += 1;
    }
  });

  try {
    const root = sw.host.shadowRoot || sw.host;
    const track = root.querySelector('.track');
    const hints = root.querySelectorAll('.stop-hint');
    assert.ok(track);
    assert.equal(hints.length, 3);

    const imeEvents = [
      { key: 'ArrowRight', isComposing: true, keyCode: 39 },
      { key: 'ArrowLeft', isComposing: false, keyCode: 229 },
      { key: 'Enter', isComposing: true, keyCode: 229 },
      { key: ' ', isComposing: false, keyCode: 229 },
      { key: 'Home', isComposing: true, keyCode: 36 },
      { key: 'End', isComposing: false, keyCode: 229 }
    ];

    let preventedCount = 0;
    for (const evInit of imeEvents) {
      track.dispatchEvent({
        type: 'keydown',
        ...evInit,
        preventDefault() { preventedCount += 1; },
        stopPropagation() {}
      });
      for (const hintBtn of hints) {
        hintBtn.dispatchEvent({
          type: 'keydown',
          ...evInit,
          preventDefault() { preventedCount += 1; },
          stopPropagation() {}
        });
      }
    }

    assert.equal(selectedModes.length, 0);
    assert.equal(preventedCount, 0);
    assert.equal(mode, 'auto');

    track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', clientX: 20, pointerId: 1 });
    track.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      isComposing: true,
      keyCode: 229,
      preventDefault() { preventedCount += 1; }
    });
    assert.equal(dragCancelCount, 0);
    assert.equal(preventedCount, 0);

    track.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      isComposing: false,
      keyCode: 27,
      preventDefault() { preventedCount += 1; }
    });
    assert.equal(dragCancelCount, 1);
    assert.equal(preventedCount, 1);

    track.dispatchEvent({
      type: 'keydown',
      key: 'ArrowRight',
      isComposing: false,
      keyCode: 39,
      preventDefault() { preventedCount += 1; }
    });
    assert.deepEqual(selectedModes, ['light']);
    assert.equal(mode, 'light');
  } finally {
    sw.dispose();
  }
});
