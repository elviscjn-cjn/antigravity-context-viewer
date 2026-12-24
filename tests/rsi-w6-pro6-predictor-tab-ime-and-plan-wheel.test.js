'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const predMod = require('../src/renderer/typing-predictor.js');
const redesignMod = require('../src/renderer/plan-page-redesign.js');
const NP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
const TRI_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');

function loadThemeTriSwitchModule() {
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${TRI_SRC}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

function createInteractiveDomEnv(opts = {}) {
  let now = 20000;
  let timerSeq = 1;
  const timers = new Map();
  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
  const docListeners = new Map();
  const winListeners = new Map();
  let dprValue = Number(opts.devicePixelRatio || 1);
  const dprMediaListeners = new Set();

  function parseHtmlInto(parent, html) {
    parent.childNodes = [];
    const src = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'ellipse', 'line', 'polygon', 'polyline']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt) {
          const tn = makeText(txt);
          stack[stack.length - 1].appendChild(tn);
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClose = m[4] === '/' || voidTags.has(tag);
      if (isClose) {
        while (stack.length > 1) {
          const top = stack.pop();
          if (String(top.tagName || '').toLowerCase() === tag) break;
        }
        continue;
      }
      const el = makeEl(tag);
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const name = am[1];
        const val = am[2] ?? am[3] ?? am[4] ?? '';
        el.setAttribute(name, val);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  function matchSingle(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel || !el || el.nodeType !== 1) return false;
    if (sel === '*') return true;
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const attrRe = /\[([^\]=^$*~|]+)(?:([*^$|~]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?(?:\s+i)?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const attrName = m[1].trim();
      const op = m[2] || '';
      const expected = m[3] ?? m[4] ?? m[5];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '^=') {
        if (actual === null || !String(actual).startsWith(expected)) return false;
      } else if (op === '*=') {
        if (actual === null || !String(actual).toLowerCase().includes(String(expected).toLowerCase())) return false;
      }
    }
    rest = rest.replace(attrRe, '');
    const idMatches = rest.match(/#[a-zA-Z0-9_\\.-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1).replace(/\\/g, '')) return false;
    }
    rest = rest.replace(/#[a-zA-Z0-9_\\.-]+/g, '');
    const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsTok of clsMatches) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }
    return true;
  }

  function matchSelector(el, sel) {
    return String(sel || '').split(',').some((part) => {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) return false;
      if (!matchSingle(el, tokens[tokens.length - 1])) return false;
      if (tokens.length === 1) return true;
      let cur = el.parentElement;
      let idx = tokens.length - 2;
      while (cur && idx >= 0) {
        if (matchSingle(cur, tokens[idx])) idx -= 1;
        cur = cur.parentElement;
      }
      return idx < 0;
    });
  }

  function makeText(val) {
    return {
      nodeType: 3,
      nodeValue: String(val ?? ''),
      ownerDocument: doc,
      parentElement: null,
      get textContent() { return this.nodeValue; },
      set textContent(v) { this.nodeValue = String(v ?? ''); },
      remove() {
        if (!this.parentElement) return;
        const idx = this.parentElement.childNodes.indexOf(this);
        if (idx >= 0) this.parentElement.childNodes.splice(idx, 1);
        this.parentElement = null;
      }
    };
  }

  function makeEl(tagName, nodeType = 1) {
    const attrs = new Map();
    const classes = new Set();
    const styleMap = new Map();
    const elListeners = new Map();
    const activeCaptures = new Set();
    let explicitTabIndex = null;

    const styleProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'setProperty') return (k, v) => styleMap.set(String(k), String(v));
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => styleMap.delete(String(k));
        return styleMap.get(String(prop)) || '';
      },
      set(_t, prop, v) {
        styleMap.set(String(prop), String(v));
        return true;
      }
    });

    const el = {
      nodeType,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      scrollTop: 0,
      scrollLeft: 0,
      width: 0,
      height: 0,
      value: (String(tagName || '').toUpperCase() === 'INPUT' || String(tagName || '').toUpperCase() === 'TEXTAREA' || String(tagName || '').toUpperCase() === 'SELECT') ? '' : undefined,
      selectionStart: 0,
      selectionEnd: 0,
      shadowRoot: null,
      host: null,
      activeElement: null,
      pointerCaptureLog: [],
      releasedCaptureLog: [],
      _rect: { left: 100, top: 100, width: 600, height: 40, right: 700, bottom: 140 },
      _computedStyle: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        fontFamily: 'Inter, sans-serif',
        fontSize: '15px',
        lineHeight: '22px',
        letterSpacing: '0px',
        paddingLeft: '8px',
        paddingTop: '8px',
        paddingRight: '8px',
        paddingBottom: '8px',
        backgroundColor: 'rgb(24, 24, 24)',
        color: 'rgb(244, 244, 246)'
      },
      style: styleProxy,
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
      get firstChild() { return el.childNodes[0] || null; },
      get lastChild() { return el.childNodes[el.childNodes.length - 1] || null; },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get tabIndex() {
        if (explicitTabIndex !== null) return explicitTabIndex;
        if (attrs.has('tabindex')) {
          const parsed = Number(attrs.get('tabindex'));
          return Number.isFinite(parsed) ? parsed : -1;
        }
        const t = el.tagName;
        if (t === 'BUTTON' || t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA' || (t === 'A' && attrs.has('href'))) {
          return 0;
        }
        return -1;
      },
      set tabIndex(v) {
        const parsed = Number(v);
        explicitTabIndex = Number.isFinite(parsed) ? parsed : -1;
        attrs.set('tabindex', String(explicitTabIndex));
      },
      classList: {
        add(...cs) { cs.forEach((c) => { if (c) classes.add(c); }); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement || cur.host;
        }
        return false;
      },
      get textContent() {
        return el.childNodes.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el.childNodes = [];
        const s = String(v ?? '');
        if (s.length > 0) {
          const tn = makeText(s);
          tn.parentElement = el;
          el.childNodes.push(tn);
        }
      },
      get innerHTML() { return el._innerHTML || ''; },
      set innerHTML(html) {
        el._innerHTML = String(html || '');
        parseHtmlInto(el, el._innerHTML);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'class') el.className = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'disabled') el.disabled = true;
        if (key === 'tabindex') {
          const parsed = Number(val);
          explicitTabIndex = Number.isFinite(parsed) ? parsed : -1;
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        if (key === 'hidden') return el.hidden ? '' : null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return el.getAttribute(k) !== null; },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
        if (key === 'disabled') el.disabled = false;
        if (key === 'tabindex') explicitTabIndex = null;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove?.();
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
      },
      append(...items) {
        for (const it of items) el.appendChild(it);
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.childNodes.indexOf(el);
        if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
        el.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getRootNode() {
        let cur = el;
        while (cur.parentElement) cur = cur.parentElement;
        return cur;
      },
      attachShadow() {
        const sr = makeEl('#shadow-root', 11);
        sr.host = el;
        el.shadowRoot = sr;
        return sr;
      },
      getBoundingClientRect() { return { ...el._rect }; },
      matches(sel) { return matchSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      setPointerCapture(pid) {
        activeCaptures.add(pid);
        el.pointerCaptureLog.push(pid);
      },
      hasPointerCapture(pid) {
        return activeCaptures.has(pid);
      },
      releasePointerCapture(pid) {
        activeCaptures.delete(pid);
        el.releasedCaptureLog.push(pid);
      },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      getListenerCount() {
        let n = 0;
        for (const set of elListeners.values()) n += set.size;
        return n;
      },
      focus() {
        const root = el.getRootNode();
        if (root && root.nodeType === 11 && root.host) {
          root.activeElement = el;
          doc.activeElement = root.host;
        } else {
          doc.activeElement = el;
        }
      },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = el;
        if (typeof e.preventDefault !== 'function') {
          e.defaultPrevented = false;
          e.preventDefault = () => { e.defaultPrevented = true; };
        }
        if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => { e._stopped = true; };
        if (typeof e.stopImmediatePropagation !== 'function') {
          e.stopImmediatePropagation = () => { e._stopped = true; e._stoppedImmediate = true; };
        }
        const chain = [];
        let cur = el;
        while (cur) {
          chain.push(cur);
          cur = cur.parentElement;
        }
        const root = el.getRootNode();
        if (root && root.nodeType === 11 && root.host) {
          chain.push(root);
          let h = root.host;
          while (h) {
            chain.push(h);
            h = h.parentElement;
          }
        }
        if (typeof e.composedPath !== 'function') {
          e.composedPath = () => chain.slice();
        }
        const winSet = winListeners.get(e.type);
        if (winSet) {
          for (const fn of Array.from(winSet)) {
            fn(e);
            if (e._stoppedImmediate) return !e.defaultPrevented;
          }
          if (e._stopped) return !e.defaultPrevented;
        }
        const docSet = docListeners.get(e.type);
        if (docSet) {
          for (const fn of Array.from(docSet)) {
            fn(e);
            if (e._stoppedImmediate) return !e.defaultPrevented;
          }
          if (e._stopped) return !e.defaultPrevented;
        }
        for (const node of chain) {
          const set = node._getListeners?.(e.type);
          if (set) {
            for (const fn of Array.from(set)) {
              fn(e);
              if (e._stoppedImmediate) return !e.defaultPrevented;
            }
          }
          if (e._stopped) break;
        }
        return !e.defaultPrevented;
      },
      _getListeners(type) { return elListeners.get(type) || null; }
    };

    if (el.tagName === 'CANVAS') {
      const transformCalls = [];
      const ctx2d = {
        canvas: el,
        transformCalls,
        setTransform(a, b, c, d, e, f) { transformCalls.push([a, b, c, d, e, f]); },
        clearRect() { },
        save() { },
        restore() { },
        beginPath() { },
        rect() { },
        roundRect() { },
        fill() { }
      };
      el._ctx2d = ctx2d;
      el.getContext = (k) => (k === '2d' ? ctx2d : null);
    }
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => makeEl(tag),
    createTextNode: (v) => makeText(v),
    createRange() {
      return {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(n, o) {
          this.startContainer = n;
          this.startOffset = o;
          if (!this.endContainer) { this.endContainer = n; this.endOffset = o; }
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        setEnd(n, o) {
          this.endContainer = n;
          this.endOffset = o;
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        collapse(toStart) {
          if (toStart) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; }
          else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; }
          this.collapsed = true;
        },
        selectNodeContents(n) {
          this.startContainer = n;
          this.startOffset = 0;
          this.endContainer = n;
          this.endOffset = (n.childNodes || []).length;
          this.collapsed = false;
        },
        toString() {
          if (this.startContainer === this.endContainer && this.startContainer?.nodeType === 3) {
            return String(this.startContainer.nodeValue || '').slice(this.startOffset, this.endOffset);
          }
          return '';
        }
      };
    },
    execCommand(cmd, _ui, val) {
      if (cmd === 'insertText' && doc.activeElement && doc.activeElement.getAttribute?.('contenteditable') === 'true') {
        doc.activeElement.textContent += String(val || '');
        return true;
      }
      return false;
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of (n.children || [])) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    getListenerCount() {
      let n = 0;
      for (const set of docListeners.values()) n += set.size;
      return n;
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (typeof e.preventDefault !== 'function') {
        e.defaultPrevented = false;
        e.preventDefault = () => { e.defaultPrevented = true; };
      }
      if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => { e._stopped = true; };
      if (typeof e.stopImmediatePropagation !== 'function') {
        e.stopImmediatePropagation = () => { e._stopped = true; e._stoppedImmediate = true; };
      }
      const winSet = winListeners.get(e.type);
      if (winSet) {
        for (const fn of Array.from(winSet)) {
          fn(e);
          if (e._stoppedImmediate) return !e.defaultPrevented;
        }
        if (e._stopped) return !e.defaultPrevented;
      }
      const set = docListeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) {
          fn(e);
          if (e._stoppedImmediate) return !e.defaultPrevented;
        }
      }
      return !e.defaultPrevented;
    }
  };

  doc.documentElement = makeEl('html');
  doc.head = makeEl('head');
  doc.body = makeEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    get devicePixelRatio() { return dprValue; },
    set devicePixelRatio(v) { dprValue = Number(v) || 1; },
    performance: { now: () => now },
    getComputedStyle: (el) => el?._computedStyle || {},
    getSelection: () => ({
      get rangeCount() { return selectionState.rangeCount; },
      get isCollapsed() { return Boolean(selectionState.range?.collapsed); },
      get anchorNode() { return selectionState.range?.startContainer || null; },
      getRangeAt: () => selectionState.range,
      removeAllRanges() { selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 }; },
      addRange(r) { selectionState = { rangeCount: 1, range: r, focusNode: r.endContainer, focusOffset: r.endOffset }; }
    }),
    matchMedia(query) {
      const q = String(query || '');
      if (q.includes('resolution:')) {
        return {
          matches: true,
          addEventListener(_t, fn) { dprMediaListeners.add(fn); },
          removeEventListener(_t, fn) { dprMediaListeners.delete(fn); }
        };
      }
      return {
        matches: false,
        addEventListener() { },
        removeEventListener() { }
      };
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => { },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    getListenerCount() {
      let n = 0;
      for (const set of winListeners.values()) n += set.size;
      return n;
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      const set = winListeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) fn(e);
      }
    },
    setTimeout(fn, ms) {
      const id = timerSeq++;
      timers.set(id, { fn, runAt: now + Number(ms || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };

  function advanceTime(ms) {
    now += ms;
    const ready = [];
    for (const [id, t] of Array.from(timers.entries())) {
      if (t.runAt <= now) {
        timers.delete(id);
        ready.push(t.fn);
      }
    }
    for (const fn of ready) fn();
  }

  function triggerDprChange(nextDpr) {
    dprValue = nextDpr;
    for (const fn of Array.from(dprMediaListeners)) fn({ matches: false });
  }

  return {
    doc,
    win,
    advanceTime,
    getNow: () => now,
    getDprMediaListenerCount: () => dprMediaListeners.size,
    triggerDprChange,
    setSelectionRange(r) {
      if (!r) { selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 }; return; }
      selectionState = { rangeCount: 1, range: r, focusNode: r.endContainer, focusOffset: r.endOffset };
    }
  };
}

function buildComposerFixture(env, routeId = 'conv-r6-10') {
  const { doc } = env;
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', routeId);
  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  const p = doc.createElement('p');
  const txt = doc.createTextNode('');
  p.appendChild(txt);
  editor.appendChild(p);
  const micBtn = doc.createElement('button');
  micBtn.id = 'composer-mic-btn';
  micBtn.textContent = 'Mic';
  composer.appendChild(editor);
  composer.appendChild(micBtn);
  conv.appendChild(composer);
  doc.body.appendChild(conv);
  return { conv, composer, editor, p, txt, micBtn };
}

function createNextPromptSandbox(env, routeId = 'conv-np-r6-10') {
  const state = {
    route: routeId,
    disposed: false,
    count: 2,
    latest: {
      cascadeId: routeId,
      promptText: 'Review changes',
      responseText: 'Changes verified.',
      completedAtMs: 1766238000000
    },
    sessionCalls: [{ callId: 'c1', status: 'final' }]
  };
  const activeDisposers = new Set();
  const sandbox = {
    window: env.win,
    document: env.doc,
    state,
    activeDisposers,
    localStorage: { getItem: () => null, setItem: () => { } },
    t: (k) => k,
    sameRouteId: (a, b) => Boolean(a && b && String(a).toLowerCase() === String(b).toLowerCase()),
    hasLiveHttpBridge: () => false,
    console,
    Set, Map, Array, Object, String, Number, Boolean, Date, Math, RegExp, Promise,
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id)
  };
  vm.runInNewContext(
    `${NP_SRC}\n;bindNextPromptComposerListeners();globalThis.__npApi = { nextPromptState, renderNextPromptGhost, dismissNextPromptSuggestion, maybeRequestNextPromptPrediction, disposeNextPrompt, setEnabled(v) { nextPromptEnabled = Boolean(v); } };`,
    sandbox
  );
  return { state, api: sandbox.__npApi };
}

test('R6-10A: typing-predictor 全局 Tab 门禁严禁劫持编辑器外交互控件与 Shadow DOM 深层焦点，编辑器与壳层内正常采纳', async () => {
  const env = createInteractiveDomEnv();
  const fixture = buildComposerFixture(env, 'conv-tp-tab');

  const sidebar = env.doc.createElement('aside');
  const sessionItem = env.doc.createElement('div');
  sessionItem.setAttribute('tabindex', '0');
  sessionItem.setAttribute('role', 'listitem');
  sidebar.appendChild(sessionItem);
  const navLink = env.doc.createElement('a');
  navLink.setAttribute('href', '#settings');
  const toggleSwitch = env.doc.createElement('div');
  toggleSwitch.setAttribute('role', 'switch');
  const codeBlock = env.doc.createElement('pre');
  const copyBtn = env.doc.createElement('button');
  codeBlock.appendChild(copyBtn);
  const otherInput = env.doc.createElement('input');
  const menuItem = env.doc.createElement('div');
  menuItem.setAttribute('role', 'menuitem');
  const shadowHost = env.doc.createElement('div');
  const sr = shadowHost.attachShadow({ mode: 'open' });
  const shadowBtn = env.doc.createElement('button');
  sr.appendChild(shadowBtn);
  env.doc.body.append(sidebar, navLink, toggleSwitch, codeBlock, otherInput, menuItem, shadowHost);

  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    getRouteId: () => 'conv-tp-tab',
    getRecentTurns: () => [
      { role: 'user', text: 'Check tests' },
      { role: 'assistant', text: 'All tests passed.' }
    ],
    requestPrediction: async () => ({ ok: true, suggestion: 'Run lint and verify build' })
  });
  predictor.start();

  const res = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    editorEl: fixture.editor
  });
  assert.equal(res.ok, true);
  assert.equal(predictor.getActiveSuggestion(fixture.editor), 'Run lint and verify build');

  const externalControls = [
    fixture.micBtn,
    sessionItem,
    navLink,
    toggleSwitch,
    copyBtn,
    otherInput,
    menuItem,
    shadowBtn
  ];

  for (const ctrl of externalControls) {
    ctrl.focus();
    const tabEv = { type: 'keydown', key: 'Tab', target: ctrl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    ctrl.dispatchEvent(tabEv);
    assert.equal(tabEv.defaultPrevented, false);
    assert.equal(fixture.editor.textContent, '');
    assert.equal(predictor.getActiveSuggestion(fixture.editor), 'Run lint and verify build');
  }

  fixture.composer.focus();
  const shellTab = { type: 'keydown', key: 'Tab', target: fixture.composer, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.composer.dispatchEvent(shellTab);
  assert.equal(shellTab.defaultPrevented, true);
  assert.equal(fixture.editor.textContent, 'Run lint and verify build');

  fixture.editor.textContent = '';
  const res2 = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    editorEl: fixture.editor,
    turnHint: 'turn-2'
  });
  assert.equal(res2.ok, true);
  fixture.editor.focus();
  const editorTab = { type: 'keydown', key: 'Tab', target: fixture.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.editor.dispatchEvent(editorTab);
  assert.equal(editorTab.defaultPrevented, true);
  assert.equal(fixture.editor.textContent, 'Run lint and verify build');

  predictor.dispose();
});

test('R6-10B: next-prompt 全局 Tab 门禁严禁劫持非编辑器交互控件与 Shadow DOM 焦点，空框补全弹窗打开时让位', () => {
  const env = createInteractiveDomEnv();
  const fixture = buildComposerFixture(env, 'conv-np-tab');
  const { api } = createNextPromptSandbox(env, 'conv-np-tab');
  api.setEnabled(true);

  const sidebarBtn = env.doc.createElement('button');
  const linkEl = env.doc.createElement('a');
  linkEl.setAttribute('href', '#doc');
  const switchEl = env.doc.createElement('div');
  switchEl.setAttribute('role', 'switch');
  const shadowHost = env.doc.createElement('div');
  const sr = shadowHost.attachShadow({ mode: 'open' });
  const shadowRadio = env.doc.createElement('button');
  shadowRadio.setAttribute('role', 'radio');
  sr.appendChild(shadowRadio);
  const typeaheadItem = env.doc.createElement('div');
  typeaheadItem.setAttribute('role', 'option');
  typeaheadItem.id = 'typeahead-item-0';
  typeaheadItem.hidden = true;
  env.doc.body.append(sidebarBtn, linkEl, switchEl, shadowHost, typeaheadItem);

  api.renderNextPromptGhost(fixture.composer, 'Inspect remaining warnings');
  assert.equal(api.nextPromptState.suggestion, 'Inspect remaining warnings');

  for (const ctrl of [fixture.micBtn, sidebarBtn, linkEl, switchEl, shadowRadio]) {
    ctrl.focus();
    const ev = { type: 'keydown', key: 'Tab', target: ctrl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    ctrl.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false);
    assert.equal(fixture.editor.textContent, '');
  }

  fixture.editor.focus();
  typeaheadItem.hidden = false;
  const blockedTab = { type: 'keydown', key: 'Tab', target: fixture.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.editor.dispatchEvent(blockedTab);
  assert.equal(blockedTab.defaultPrevented, false);
  assert.equal(fixture.editor.textContent, '');

  typeaheadItem.hidden = true;
  const okTab = { type: 'keydown', key: 'Tab', target: fixture.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.editor.dispatchEvent(okTab);
  assert.equal(okTab.defaultPrevented, true);
  assert.equal(fixture.editor.textContent, 'Inspect remaining warnings');

  api.disposeNextPrompt();
});

test('R6-10C: typing-predictor 空框 followup 模式下无条件执行原生补全菜单打开检测', async () => {
  const env = createInteractiveDomEnv();
  const fixture = buildComposerFixture(env, 'conv-tp-typeahead');
  const popupItem = env.doc.createElement('div');
  popupItem.setAttribute('role', 'option');
  popupItem.id = 'typeahead-item-1';
  popupItem.hidden = true;
  env.doc.body.appendChild(popupItem);

  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    getRouteId: () => 'conv-tp-typeahead',
    getRecentTurns: () => [
      { role: 'user', text: 'Build renderer' },
      { role: 'assistant', text: 'Build succeeded.' }
    ],
    requestPrediction: async () => ({ ok: true, suggestion: 'Run strict i18n check' })
  });
  predictor.start();

  fixture.editor.focus();
  const res = await predictor.notifyTurnCompleted({ source: 'poll-final', editorEl: fixture.editor });
  assert.equal(res.ok, true);
  assert.equal(predictor.getActiveSuggestion(fixture.editor), 'Run strict i18n check');

  popupItem.hidden = false;
  const tabWhenMenuOpen = { type: 'keydown', key: 'Tab', target: fixture.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.editor.dispatchEvent(tabWhenMenuOpen);
  assert.equal(tabWhenMenuOpen.defaultPrevented, false);
  assert.equal(fixture.editor.textContent, '');

  const directAcceptBlocked = predictor.acceptActiveSuggestion(fixture.editor);
  assert.equal(directAcceptBlocked.ok, false);
  assert.equal(directAcceptBlocked.reason, 'native_completion_open');

  popupItem.hidden = true;
  const tabAfterClose = { type: 'keydown', key: 'Tab', target: fixture.editor, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  fixture.editor.dispatchEvent(tabAfterClose);
  assert.equal(tabAfterClose.defaultPrevented, true);
  assert.equal(fixture.editor.textContent, 'Run strict i18n check');

  predictor.dispose();
});

test('R6-10D: typing-predictor 与 next-prompt 在 focusout、编辑器重挂载与路由切换时强制复位 isComposing', async () => {
  const env = createInteractiveDomEnv();
  const fixtureA = buildComposerFixture(env, 'conv-ime-a');

  let aiCount = 0;
  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    debounceMs: 60,
    getRouteId: () => 'conv-ime-a',
    getRecentTurns: () => [
      { role: 'user', text: 'Check logs' },
      { role: 'assistant', text: 'Logs look clean.' }
    ],
    requestPrediction: async () => {
      aiCount += 1;
      return { ok: true, suggestion: 'and run full verification' };
    }
  });
  predictor.start();

  fixtureA.editor.focus();
  fixtureA.editor.dispatchEvent({ type: 'compositionstart', target: fixtureA.editor });
  assert.equal(predictor.getState().isComposing, true);

  const outsideBtn = env.doc.createElement('button');
  env.doc.body.appendChild(outsideBtn);
  fixtureA.editor.dispatchEvent({ type: 'focusout', target: fixtureA.editor, relatedTarget: outsideBtn });
  assert.equal(predictor.getState().isComposing, false);

  fixtureA.editor.focus();
  fixtureA.editor.dispatchEvent({ type: 'compositionstart', target: fixtureA.editor });
  assert.equal(predictor.getState().isComposing, true);
  predictor.notifyRouteChanged();
  assert.equal(predictor.getState().isComposing, false);

  fixtureA.editor.focus();
  fixtureA.editor.dispatchEvent({ type: 'compositionstart', target: fixtureA.editor });
  assert.equal(predictor.getState().isComposing, true);
  fixtureA.conv.remove();
  const fixtureB = buildComposerFixture(env, 'conv-ime-b');
  fixtureB.editor.focus();
  fixtureB.editor.dispatchEvent({ type: 'focusin', target: fixtureB.editor });
  assert.equal(predictor.getState().isComposing, false);

  fixtureB.txt.nodeValue = 'Please check ';
  const r = env.doc.createRange();
  r.setStart(fixtureB.txt, fixtureB.txt.nodeValue.length);
  r.collapse(true);
  env.setSelectionRange(r);
  fixtureB.editor.dispatchEvent({ type: 'input', target: fixtureB.editor });
  env.advanceTime(80);
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(aiCount >= 1);
  assert.equal(predictor.getActiveSuggestion(fixtureB.editor), 'and run full verification');
  predictor.dispose();

  const envNp = createInteractiveDomEnv();
  const npFixA = buildComposerFixture(envNp, 'conv-np-ime-a');
  const { state, api } = createNextPromptSandbox(envNp, 'conv-np-ime-a');
  api.setEnabled(true);

  npFixA.editor.focus();
  npFixA.editor.dispatchEvent({ type: 'compositionstart', target: npFixA.editor });
  assert.equal(api.nextPromptState.isComposing, true);

  const otherBtn = envNp.doc.createElement('button');
  envNp.doc.body.appendChild(otherBtn);
  npFixA.editor.dispatchEvent({ type: 'focusout', target: npFixA.editor, relatedTarget: otherBtn });
  assert.equal(api.nextPromptState.isComposing, false);

  npFixA.editor.focus();
  npFixA.editor.dispatchEvent({ type: 'compositionstart', target: npFixA.editor });
  assert.equal(api.nextPromptState.isComposing, true);
  api.dismissNextPromptSuggestion(true);
  assert.equal(api.nextPromptState.isComposing, false);

  npFixA.editor.focus();
  npFixA.editor.dispatchEvent({ type: 'compositionstart', target: npFixA.editor });
  assert.equal(api.nextPromptState.isComposing, true);
  npFixA.conv.remove();
  const npFixB = buildComposerFixture(envNp, 'conv-np-ime-b');
  state.route = 'conv-np-ime-b';
  npFixB.editor.focus();
  npFixB.editor.dispatchEvent({ type: 'focusin', target: npFixB.editor });
  assert.equal(api.nextPromptState.isComposing, false);
  api.disposeNextPrompt();
});

test('R6-12A: theme-tri-switch 移除非法 aria-valuemin/max、失焦拖拽收尾恢复 sync 且跨屏 DPR 重校验画布像素', () => {
  const AGThemeTriSwitch = loadThemeTriSwitchModule();
  const env = createInteractiveDomEnv({ devicePixelRatio: 1 });
  let mode = 'auto';
  let cancelCount = 0;

  const sw = AGThemeTriSwitch.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'Auto', light: 'Light' },
    getMode: () => mode,
    getEffective: () => (mode === 'light' ? 'light' : 'dark'),
    onSelect: (m) => { mode = m; },
    onDragCancel: () => { cancelCount += 1; }
  });
  env.doc.body.appendChild(sw.host);

  const sr = sw.host.shadowRoot;
  const track = sr.querySelector('.track');
  const canvas = sr.querySelector('canvas');

  assert.equal(track.getAttribute('role'), 'radiogroup');
  assert.equal(track.getAttribute('aria-valuemin'), null);
  assert.equal(track.getAttribute('aria-valuemax'), null);
  assert.equal(canvas.width, 68);
  assert.equal(canvas.height, 68);

  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 10, clientX: 50 });
  assert.equal(sw.getState().dragging, true);
  track.dispatchEvent({ type: 'lostpointercapture', pointerId: 10 });
  assert.equal(sw.getState().dragging, false);
  assert.equal(cancelCount, 1);
  sw.sync('light', 'light');
  assert.equal(sw.getState().mode, 'light');

  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 11, clientX: 50 });
  assert.equal(sw.getState().dragging, true);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(sw.getState().dragging, false);
  assert.equal(cancelCount, 2);
  sw.sync('dark', 'dark');
  assert.equal(sw.getState().mode, 'dark');

  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 12, clientX: 50 });
  assert.equal(sw.getState().dragging, true);
  track.dispatchEvent({ type: 'pointermove', pointerId: 12, buttons: 0, clientX: 80 });
  assert.equal(sw.getState().dragging, false);
  assert.equal(cancelCount, 3);
  sw.sync('auto', 'dark');
  assert.equal(sw.getState().mode, 'auto');

  env.win.devicePixelRatio = 2;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(canvas.width, 136);
  assert.equal(canvas.height, 136);
  assert.deepEqual(canvas._ctx2d.transformCalls.at(-1), [2, 0, 0, 2, 0, 0]);

  env.triggerDprChange(1.5);
  assert.equal(canvas.width, 102);
  assert.equal(canvas.height, 102);
  assert.deepEqual(canvas._ctx2d.transformCalls.at(-1), [1.5, 0, 0, 1.5, 0, 0]);

  sw.dispose();
  assert.equal(env.getDprMediaListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);
  assert.equal(env.win.getListenerCount(), 0);
});

test('R6-12B: PlanBlurWheel 与 LanguageBlurWheel 在 pointerdown 即刻捕获且失焦/lostpointercapture/buttons===0 复位并允许外部点击关窗', () => {
  const env = createInteractiveDomEnv();
  const mountPlan = env.doc.createElement('div');
  env.doc.body.appendChild(mountPlan);
  let planConfirmed = 0;
  let planDragCancels = 0;
  const planWheel = new redesignMod.PlanBlurWheel(mountPlan, {
    doc: env.doc,
    win: env.win,
    target: 'country',
    lang: 'en',
    initialCode: 'US',
    onConfirm: () => { planConfirmed += 1; },
    onDragCancel: () => { planDragCancels += 1; }
  });

  const startPlanDrag = (pid) => {
    planWheel.vpEl.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      buttons: 1,
      pointerId: pid,
      clientX: 120,
      clientY: 160,
      target: planWheel.vpEl
    });
    assert.equal(planWheel.dragging, true);
    assert.ok(planWheel.vpEl.pointerCaptureLog.includes(pid));
  };

  startPlanDrag(21);
  planWheel.vpEl.dispatchEvent({ type: 'lostpointercapture', pointerId: 21 });
  assert.equal(planWheel.dragging, false);
  assert.equal(planConfirmed, 0);
  assert.equal(planDragCancels, 1);

  startPlanDrag(22);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(planWheel.dragging, false);
  assert.equal(planConfirmed, 0);
  assert.equal(planDragCancels, 2);

  startPlanDrag(23);
  planWheel.vpEl.dispatchEvent({ type: 'pointermove', pointerId: 23, buttons: 0, clientX: 120, clientY: 130 });
  assert.equal(planWheel.dragging, false);
  assert.equal(planConfirmed, 0);
  assert.equal(planDragCancels, 3);
  planWheel.destroy();

  const triggerBtn = env.doc.createElement('button');
  const outsideNode = env.doc.createElement('div');
  env.doc.body.append(triggerBtn, outsideNode);

  for (const mode of ['lostpointercapture', 'blur', 'buttons0']) {
    let selectedCount = 0;
    let closedCount = 0;
    const pop = redesignMod.openLanguageWheelPopover({
      doc: env.doc,
      win: env.win,
      triggerEl: triggerBtn,
      currentLang: 'en',
      onSelect: () => { selectedCount += 1; },
      onClose: () => { closedCount += 1; }
    });
    const vp = pop.wheel.vpEl;
    const opt = vp.querySelector('.ag-pw-item');
    vp.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, pointerId: 31, clientX: 120, clientY: 150, target: opt });
    assert.equal(pop.wheel.dragging, true);
    assert.ok(vp.pointerCaptureLog.includes(31));

    if (mode === 'lostpointercapture') {
      vp.dispatchEvent({ type: 'lostpointercapture', pointerId: 31 });
    } else if (mode === 'blur') {
      env.win.dispatchEvent({ type: 'blur' });
    } else {
      vp.dispatchEvent({ type: 'pointermove', pointerId: 31, buttons: 0, clientX: 120, clientY: 130 });
    }
    assert.equal(pop.wheel.dragging, false);
    assert.equal(selectedCount, 0);

    outsideNode.dispatchEvent({ type: 'click', target: outsideNode });
    assert.equal(closedCount, 1);
    assert.equal(selectedCount, 0);
  }
});

test('R6-12C: LanguageBlurWheel 21 项无障碍净化、双滚轮 dialog Tab 循环焦点环与窄视口防溢出样式', () => {
  const env = createInteractiveDomEnv();
  const mountLang = env.doc.createElement('div');
  env.doc.body.appendChild(mountLang);
  const langWheel = new redesignMod.LanguageBlurWheel(mountLang, {
    doc: env.doc,
    win: env.win,
    currentLang: 'zh-CN'
  });

  const options = langWheel.vpEl.querySelectorAll('[role="option"]');
  assert.equal(options.length, 21);
  const seenIds = new Set();
  for (const opt of options) {
    assert.equal(opt.tabIndex, -1);
    assert.equal(opt.getAttribute('tabindex'), '-1');
    assert.equal(opt.getAttribute('aria-pressed'), null);
    assert.ok(opt.id && !seenIds.has(opt.id));
    seenIds.add(opt.id);
  }

  const activeId0 = langWheel.vpEl.getAttribute('aria-activedescendant');
  assert.ok(activeId0 && seenIds.has(activeId0));
  langWheel.vpEl.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  const activeId1 = langWheel.vpEl.getAttribute('aria-activedescendant');
  assert.ok(activeId1 && activeId1 !== activeId0 && seenIds.has(activeId1));

  const langFocusables = langWheel.cardEl.querySelectorAll('button, input, [tabindex]').filter((el) => !el.hidden && !el.disabled && el.tabIndex >= 0);
  assert.equal(langFocusables.some((el) => el.getAttribute('role') === 'option'), false);
  const lastLangEl = langFocusables[langFocusables.length - 1];
  const firstLangEl = langFocusables[0];
  lastLangEl.focus();
  const langWrapFwd = { type: 'keydown', key: 'Tab', shiftKey: false, target: lastLangEl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  lastLangEl.dispatchEvent(langWrapFwd);
  assert.equal(langWrapFwd.defaultPrevented, true);
  assert.equal(env.doc.activeElement, firstLangEl);

  const langWrapBack = { type: 'keydown', key: 'Tab', shiftKey: true, target: firstLangEl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  firstLangEl.dispatchEvent(langWrapBack);
  assert.equal(langWrapBack.defaultPrevented, true);
  assert.equal(env.doc.activeElement, lastLangEl);

  langWheel.qEl.value = 'no-such-lang-xyz';
  langWheel.qEl.dispatchEvent({ type: 'input', target: langWheel.qEl });
  assert.equal(langWheel.vpEl.getAttribute('aria-activedescendant'), null);
  langWheel.destroy();

  const mountPlan = env.doc.createElement('div');
  env.doc.body.appendChild(mountPlan);
  const planWheel = new redesignMod.PlanBlurWheel(mountPlan, {
    doc: env.doc,
    win: env.win,
    target: 'country',
    lang: 'en',
    initialCode: 'US'
  });
  const planFocusables = planWheel.cardEl.querySelectorAll('button, input, [tabindex]').filter((el) => !el.hidden && !el.disabled && el.tabIndex >= 0);
  const firstPlanEl = planFocusables[0];
  const lastPlanEl = planFocusables[planFocusables.length - 1];
  lastPlanEl.focus();
  const planWrapFwd = { type: 'keydown', key: 'Tab', shiftKey: false, target: lastPlanEl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  lastPlanEl.dispatchEvent(planWrapFwd);
  assert.equal(planWrapFwd.defaultPrevented, true);
  assert.equal(env.doc.activeElement, firstPlanEl);

  const planWrapBack = { type: 'keydown', key: 'Tab', shiftKey: true, target: firstPlanEl, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  firstPlanEl.dispatchEvent(planWrapBack);
  assert.equal(planWrapBack.defaultPrevented, true);
  assert.equal(env.doc.activeElement, lastPlanEl);
  planWheel.destroy();

  const css = redesignMod.buildPlanRedesignCss();
  assert.match(css, /\.ag-pw-float-pill\s*\{[^}]*min-width:\s*min\(248px,\s*calc\(100%\s*-\s*24px\)\)/);
  assert.match(css, /\.ag-pw-footer\s*\{[^}]*flex-wrap:\s*wrap/);
});
