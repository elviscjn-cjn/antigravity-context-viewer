'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const turnBranchMod = require('../src/renderer/turn-branch.js');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const sessionExportMod = require('../src/renderer/session-export.js');

function normalizeCaptureFlag(options) {
  if (typeof options === 'boolean') return options;
  return Boolean(options && options.capture);
}

function splitTopLevelSelectorGroups(selector) {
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

function splitCombinatorTokens(sel) {
  const tokens = [];
  let buf = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  let quoteChar = '';
  for (let i = 0; i < sel.length; i += 1) {
    const ch = sel[i];
    if (quoteChar) {
      buf += ch;
      if (ch === quoteChar && sel[i - 1] !== '\\') quoteChar = '';
      continue;
    }
    if (ch === '"' || ch === '\'') {
      quoteChar = ch;
      buf += ch;
      continue;
    }
    if (ch === '[') {
      bracketDepth += 1;
      buf += ch;
      continue;
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      buf += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      buf += ch;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      buf += ch;
      continue;
    }
    if (bracketDepth === 0 && parenDepth === 0) {
      if (ch === '>') {
        if (buf.trim()) tokens.push(buf.trim());
        tokens.push('>');
        buf = '';
        continue;
      }
      if (/\s/.test(ch)) {
        if (buf.trim()) tokens.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) tokens.push(buf.trim());
  return tokens;
}

function matchSimpleTokenSelector(el, rawSel) {
  if (!el || el.nodeType !== 1) return false;
  const sel = String(rawSel || '').trim();
  if (!sel) return false;
  if (sel === '*') return true;

  const rawTokens = splitCombinatorTokens(sel);
  if (rawTokens[0] === ':scope') rawTokens.shift();
  if (rawTokens.length === 0) return false;
  if (rawTokens.length > 1) {
    if (rawTokens[0] === '>') {
      if (rawTokens.length !== 2) return false;
      return matchSimpleTokenSelector(el, rawTokens[1]);
    }
    let idx = rawTokens.length - 1;
    if (!matchSimpleTokenSelector(el, rawTokens[idx])) return false;
    idx -= 1;
    let cur = el.parentElement;
    while (idx >= 0) {
      if (rawTokens[idx] === '>') {
        idx -= 1;
        if (idx < 0 || !cur || !matchSimpleTokenSelector(cur, rawTokens[idx])) return false;
        cur = cur.parentElement;
        idx -= 1;
      } else {
        let found = false;
        while (cur) {
          if (matchSimpleTokenSelector(cur, rawTokens[idx])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
        idx -= 1;
      }
    }
    return true;
  }

  let rest = sel;
  const notRe = /:not\(([^)]+)\)/g;
  let nm;
  while ((nm = notRe.exec(rest)) !== null) {
    if (matchSimpleTokenSelector(el, nm[1])) return false;
  }
  rest = rest.replace(/:not\([^)]+\)/g, '');

  const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]/g;
  let am;
  while ((am = attrRe.exec(rest)) !== null) {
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
  }
  rest = rest.replace(/\[[^\]]+\]/g, '');

  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
  }

  const clsRe = /\.([a-zA-Z0-9_@/-]+)/g;
  let cm;
  while ((cm = clsRe.exec(rest)) !== null) {
    if (!el.classList.contains(cm[1])) return false;
  }
  rest = rest.replace(/\.[a-zA-Z0-9_@/-]+/g, '').trim();

  if (rest && rest !== ':scope') {
    if (el.tagName !== rest.toUpperCase()) return false;
  }
  return true;
}

function createR33DomEnv(opts = {}) {
  let rafSeq = 0;
  const rafQueue = new Map();
  const activeObservers = new Set();
  const activeResizeObservers = new Set();
  const activeDocListeners = [];
  const activeWinListeners = [];
  const counters = {
    docQsa: 0,
    elQsa: 0,
    rectReads: 0,
    rafRequested: 0,
    rafCancelled: 0
  };
  let perfNow = 1000;
  let visState = opts.visibilityState || 'visible';

  function makeStyleProxy() {
    const store = new Map();
    return new Proxy({}, {
      get(_target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => { store.set(String(k), String(v)); };
        }
        if (prop === 'removeProperty') {
          return (k) => { store.delete(String(k)); };
        }
        if (prop === 'getPropertyValue') {
          return (k) => store.get(String(k)) || '';
        }
        return store.get(String(prop)) || '';
      },
      set(_target, prop, val) {
        store.set(String(prop), String(val ?? ''));
        return true;
      }
    });
  }

  class MockElement {
    constructor(tagName, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.parentElement = null;
      this.children = [];
      this.childNodes = [];
      this._attrs = new Map();
      this._classes = new Set();
      this._listeners = [];
      this._text = '';
      this._html = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.title = '';
      this.tabIndex = -1;
      this.width = 0;
      this.height = 0;
      this.offsetWidth = 188;
      this.offsetHeight = 44;
      this.scrollTop = 0;
      this.scrollHeight = 400;
      this.clientHeight = 200;
      this.shadowRoot = null;
      this.style = makeStyleProxy();
      this._rect = { left: 80, top: 560, width: 600, height: 92, right: 680, bottom: 652 };

      const self = this;
      this.classList = {
        add(...items) {
          for (const it of items) if (it) self._classes.add(String(it));
          self._syncClassAttr();
        },
        remove(...items) {
          for (const it of items) self._classes.delete(String(it));
          self._syncClassAttr();
        },
        contains(it) {
          return self._classes.has(String(it));
        },
        toggle(it, force) {
          const next = force === undefined ? !self._classes.has(String(it)) : Boolean(force);
          if (next) self._classes.add(String(it));
          else self._classes.delete(String(it));
          self._syncClassAttr();
          return next;
        }
      };

      this.dataset = new Proxy({}, {
        get(_t, prop) {
          if (typeof prop !== 'string') return undefined;
          const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          const v = self.getAttribute(attr);
          return v === null ? undefined : v;
        },
        set(_t, prop, val) {
          if (typeof prop !== 'string') return true;
          const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          self.setAttribute(attr, String(val ?? ''));
          return true;
        },
        deleteProperty(_t, prop) {
          if (typeof prop !== 'string') return true;
          const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          self.removeAttribute(attr);
          return true;
        }
      });
    }

    _syncClassAttr() {
      const joined = Array.from(this._classes).join(' ');
      if (joined) this._attrs.set('class', joined);
      else this._attrs.delete('class');
    }

    get id() { return this._attrs.get('id') || ''; }
    set id(v) {
      const s = String(v || '');
      if (s) this._attrs.set('id', s);
      else this._attrs.delete('id');
    }

    get className() { return Array.from(this._classes).join(' '); }
    set className(v) {
      this._classes.clear();
      for (const c of String(v || '').split(/\s+/).filter(Boolean)) {
        this._classes.add(c);
      }
      this._syncClassAttr();
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (
          cur === this.ownerDocument.documentElement
          || cur === this.ownerDocument.body
          || cur === this.ownerDocument.head
        ) {
          return true;
        }
        cur = cur.parentNode || cur.parentElement || cur.host || null;
      }
      return false;
    }

    get childElementCount() { return this.children.length; }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      this._text = String(v ?? '');
    }

    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = String(v ?? '');
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      this._text = '';
      const spanMatch = this._html.match(/<span\s+class="([^"]+)"[^>]*>([^<]*)<\/span>/i);
      if (spanMatch) {
        const sp = new MockElement('span', this.ownerDocument);
        sp.className = spanMatch[1];
        sp.textContent = spanMatch[2] || '';
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'class') {
        this._classes.clear();
        for (const c of val.split(/\s+/).filter(Boolean)) this._classes.add(c);
      }
    }

    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }

    hasAttribute(k) { return this._attrs.has(String(k)); }

    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'class') this._classes.clear();
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      const cIdx = this.childNodes.indexOf(ref);
      if (cIdx < 0) return this.appendChild(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      this.childNodes.splice(cIdx, 0, child);
      if (child.nodeType === 1) {
        const eIdx = this.children.indexOf(ref);
        if (eIdx >= 0) this.children.splice(eIdx, 0, child);
        else this.children.push(child);
      }
      return child;
    }

    removeChild(child) {
      const cIdx = this.childNodes.indexOf(child);
      if (cIdx >= 0) this.childNodes.splice(cIdx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }

    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
        this.parentNode.removeChild(this);
      }
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }

    matches(selector) {
      const groups = splitTopLevelSelectorGroups(selector);
      for (let i = 0; i < groups.length; i += 1) {
        if (matchSimpleTokenSelector(this, groups[i])) return true;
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

    querySelectorAll(selector) {
      counters.elQsa += 1;
      const groups = splitTopLevelSelectorGroups(selector);
      const out = [];
      const walk = (node) => {
        for (let i = 0; i < node.children.length; i += 1) {
          const ch = node.children[i];
          for (let g = 0; g < groups.length; g += 1) {
            if (matchSimpleTokenSelector(ch, groups[g])) {
              out.push(ch);
              break;
            }
          }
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
      counters.rectReads += 1;
      return { ...this._rect };
    }

    getClientRects() {
      return this.hidden ? [] : [{ ...this._rect }];
    }

    getContext() {
      return null;
    }

    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }

    focus() {
      this.ownerDocument.activeElement = this;
      const focusEv = { type: 'focusin', target: this };
      const chain = [];
      let cur = this;
      while (cur) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        chain[i].dispatchEvent(focusEv);
      }
      this.ownerDocument.dispatchEvent(focusEv);
    }

    addEventListener(type, fn, options) {
      this._listeners.push({ type: String(type), fn, capture: normalizeCaptureFlag(options) });
    }

    removeEventListener(type, fn, options) {
      const cap = normalizeCaptureFlag(options);
      const idx = this._listeners.findIndex((r) => r.type === String(type) && r.fn === fn && r.capture === cap);
      if (idx >= 0) this._listeners.splice(idx, 1);
    }

    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || this,
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const rec of this._listeners.slice()) {
        if (rec.type === ev.type) rec.fn(ev);
      }
      return ev;
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
    }
    observe(target, options) {
      this.target = target;
      this.options = options || {};
      activeObservers.add(this);
    }
    disconnect() {
      activeObservers.delete(this);
      this.target = null;
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
    }
    observe(target) {
      this.targets.add(target);
      activeResizeObservers.add(this);
    }
    unobserve(target) {
      this.targets.delete(target);
    }
    disconnect() {
      this.targets.clear();
      activeResizeObservers.delete(this);
    }
  }

  const doc = {
    nodeType: 9,
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    get visibilityState() { return visState; },
    set visibilityState(v) { visState = String(v); },
    get hidden() { return visState === 'hidden'; },
    set hidden(v) { visState = v ? 'hidden' : 'visible'; },
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelectorAll(sel) {
      counters.docQsa += 1;
      return doc.body.querySelectorAll(sel);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel);
    },
    addEventListener(type, fn, options) {
      activeDocListeners.push({ type: String(type), fn, capture: normalizeCaptureFlag(options) });
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCaptureFlag(options);
      const idx = activeDocListeners.findIndex((r) => r.type === String(type) && r.fn === fn && r.capture === cap);
      if (idx >= 0) activeDocListeners.splice(idx, 1);
    },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || doc,
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const rec of activeDocListeners.slice()) {
        if (rec.type === ev.type) rec.fn(ev);
      }
      return ev;
    }
  };

  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: Number(opts.innerWidth || 1440),
    innerHeight: Number(opts.innerHeight || 900),
    devicePixelRatio: 1,
    screenX: Number(opts.screenX ?? 0),
    screenY: Number(opts.screenY ?? 0),
    screenLeft: Number(opts.screenX ?? 0),
    screenTop: Number(opts.screenY ?? 0),
    document: doc,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    performance: { now: () => perfNow },
    location: {
      protocol: 'https:',
      href: opts.href || 'https://localhost/c/session-main',
      pathname: opts.pathname || '/c/session-main',
      search: opts.search || ''
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        position: el?.style?.position || 'relative',
        zIndex: el?.style?.zIndex || 'auto',
        borderRadius: el?.style?.borderRadius || '16px',
        borderTopLeftRadius: el?.style?.borderRadius || '16px',
        transform: el?.style?.transform || 'none',
        getPropertyValue: (k) => el?.style?.getPropertyValue?.(k) || ''
      };
    },
    requestAnimationFrame(cb) {
      counters.rafRequested += 1;
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) counters.rafCancelled += 1;
    },
    setTimeout,
    clearTimeout,
    addEventListener(type, fn, options) {
      activeWinListeners.push({ type: String(type), fn, capture: normalizeCaptureFlag(options), options });
    },
    removeEventListener(type, fn, options) {
      const cap = normalizeCaptureFlag(options);
      const idx = activeWinListeners.findIndex((r) => r.type === String(type) && r.fn === fn && r.capture === cap);
      if (idx >= 0) activeWinListeners.splice(idx, 1);
    },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || win,
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const rec of activeWinListeners.slice()) {
        if (rec.type === ev.type) rec.fn(ev);
      }
      return ev;
    }
  };
  doc.defaultView = win;

  function emitMutations(records) {
    for (const obs of Array.from(activeObservers)) {
      obs.cb(records, obs);
    }
  }

  function flushRaf(stepMs = 16) {
    perfNow += stepMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(perfNow);
    return entries.length;
  }

  function resetCounters() {
    counters.docQsa = 0;
    counters.elQsa = 0;
    counters.rectReads = 0;
    counters.rafRequested = 0;
    counters.rafCancelled = 0;
  }

  return {
    doc,
    win,
    counters,
    activeObservers,
    activeResizeObservers,
    activeDocListeners,
    activeWinListeners,
    emitMutations,
    flushRaf,
    resetCounters,
    advanceTime(ms) { perfNow += ms; }
  };
}

function createTurnToolbarWithCopy(doc, container) {
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  copyBtn.className = 'agy-button-icon';
  row.appendChild(copyBtn);
  tb.appendChild(row);
  if (container) container.appendChild(tb);
  return tb;
}

test('R33-08a: turn-branch 快速过滤 pre/code 内部 1600 个语法高亮 span 与纯内联叶子突变防冲爆脏队列，真实插入 toolbar 即时挂载分支按钮', () => {
  const env = createR33DomEnv();
  const chatRoot = env.doc.createElement('div');
  chatRoot.setAttribute('data-testid', 'conversation-view');
  env.doc.body.appendChild(chatRoot);

  const msgStep = env.doc.createElement('div');
  msgStep.setAttribute('data-testid', 'agent-response');
  const markdownBody = env.doc.createElement('div');
  markdownBody.className = 'markdown-body';
  const preEl = env.doc.createElement('pre');
  const codeEl = env.doc.createElement('code');
  preEl.appendChild(codeEl);
  markdownBody.appendChild(preEl);
  msgStep.appendChild(markdownBody);
  chatRoot.appendChild(msgStep);

  const ctrl = turnBranchMod.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: (k) => k
  });
  ctrl.observe(chatRoot);
  env.resetCounters();

  const highlightSpans = [];
  const lineWrappers = [];
  for (let i = 0; i < 1550; i += 1) {
    const tokSpan = env.doc.createElement('span');
    tokSpan.className = 'shiki-token';
    tokSpan.textContent = `tok_${i}`;
    codeEl.appendChild(tokSpan);
    highlightSpans.push(tokSpan);
  }
  for (let ln = 0; ln < 80; ln += 1) {
    const lineSpan = env.doc.createElement('span');
    lineSpan.className = 'line';
    const innerTok = env.doc.createElement('span');
    innerTok.textContent = `nested_${ln}`;
    lineSpan.appendChild(innerTok);
    codeEl.appendChild(lineSpan);
    lineWrappers.push(lineSpan);
  }

  const inlineLeafRecords = [];
  for (const tag of ['span', 'code', 'p', 'br']) {
    const leaf = env.doc.createElement(tag);
    if (tag !== 'br') leaf.textContent = `stream-${tag}`;
    markdownBody.appendChild(leaf);
    inlineLeafRecords.push(leaf);
  }
  const formattedPara = env.doc.createElement('p');
  const inlineCode = env.doc.createElement('code');
  inlineCode.textContent = 'inlineFn()';
  const inlineSpan = env.doc.createElement('span');
  inlineSpan.textContent = 'result';
  formattedPara.appendChild(inlineCode);
  formattedPara.appendChild(inlineSpan);
  markdownBody.appendChild(formattedPara);
  inlineLeafRecords.push(formattedPara);

  env.emitMutations([
    { type: 'childList', target: codeEl, addedNodes: highlightSpans, removedNodes: [] },
    { type: 'childList', target: codeEl, addedNodes: lineWrappers, removedNodes: [] },
    { type: 'childList', target: markdownBody, addedNodes: inlineLeafRecords, removedNodes: [] }
  ]);

  const stateAfterStream = ctrl.getState();
  assert.equal(stateAfterStream.pendingDirtyCount, 0);
  assert.equal(stateAfterStream.pendingToolbarCount, 0);
  assert.equal(stateAfterStream.pendingFullSync, false);
  assert.equal(env.counters.rafRequested, 0);
  assert.equal(env.counters.docQsa, 0);

  const directTb = createTurnToolbarWithCopy(env.doc, msgStep);
  const wrappedStep = env.doc.createElement('div');
  wrappedStep.setAttribute('data-testid', 'agent-response');
  const wrappedTb = createTurnToolbarWithCopy(env.doc, wrappedStep);
  chatRoot.appendChild(wrappedStep);

  const lateShellTb = env.doc.createElement('div');
  lateShellTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const lateRow = env.doc.createElement('div');
  lateShellTb.appendChild(lateRow);
  msgStep.appendChild(lateShellTb);

  env.emitMutations([
    { type: 'childList', target: msgStep, addedNodes: [directTb, lateShellTb], removedNodes: [] },
    { type: 'childList', target: chatRoot, addedNodes: [wrappedStep], removedNodes: [] }
  ]);

  assert.equal(ctrl.getState().pendingFullSync, false);
  assert.equal(env.counters.rafRequested, 1);
  for (let frameGuard = 0; frameGuard < 4 && env.flushRaf() > 0; frameGuard += 1) {}

  assert.ok(directTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));
  assert.ok(wrappedTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));
  assert.equal(lateShellTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`), null);
  assert.equal(env.counters.docQsa, 0);

  const lateCopyBtn = env.doc.createElement('button');
  lateCopyBtn.setAttribute('aria-label', 'Copy');
  lateRow.appendChild(lateCopyBtn);
  env.emitMutations([
    { type: 'childList', target: lateRow, addedNodes: [lateCopyBtn], removedNodes: [] }
  ]);
  for (let frameGuard = 0; frameGuard < 4 && env.flushRaf() > 0; frameGuard += 1) {}
  assert.ok(lateShellTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));
  assert.equal(env.counters.docQsa, 0);

  ctrl.dispose();
  assert.equal(env.activeDocListeners.length, 0);
  assert.equal(env.activeWinListeners.length, 0);
  assert.equal(env.activeObservers.size, 0);
});

test('R33-08b: turn-branch Windows screenX/Y <= -30000 最小化延迟合并刷新、取消挂起帧并通过 focus 与 resize 唤醒单帧补刷', () => {
  const env = createR33DomEnv({ screenX: -11520, screenY: 0 });
  const chatRoot = env.doc.createElement('div');
  env.doc.body.appendChild(chatRoot);

  const ctrl = turnBranchMod.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: (k) => k
  });
  ctrl.observe(chatRoot);

  const sideMonitorTb = createTurnToolbarWithCopy(env.doc, chatRoot);
  env.emitMutations([{ type: 'childList', target: chatRoot, addedNodes: [sideMonitorTb], removedNodes: [] }]);
  assert.equal(env.counters.rafRequested, 1);
  env.flushRaf();
  assert.ok(sideMonitorTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));

  env.resetCounters();
  const pendingBeforeMinTb = createTurnToolbarWithCopy(env.doc, chatRoot);
  ctrl.scheduleSyncToolbars(pendingBeforeMinTb);
  assert.equal(env.counters.rafRequested, 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.screenLeft = -32000;
  env.win.screenTop = -32000;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.counters.rafCancelled, 1);
  assert.equal(ctrl.getState().pendingWhileHidden, true);

  env.resetCounters();
  const minTbs = [];
  for (let i = 0; i < 6; i += 1) {
    const tb = createTurnToolbarWithCopy(env.doc, chatRoot);
    minTbs.push(tb);
    env.emitMutations([{ type: 'childList', target: chatRoot, addedNodes: [tb], removedNodes: [] }]);
  }
  const scheduledMinTb = createTurnToolbarWithCopy(env.doc, chatRoot);
  ctrl.scheduleSyncToolbars(scheduledMinTb);

  assert.equal(env.counters.rafRequested, 0);
  assert.equal(ctrl.getState().pendingWhileHidden, true);
  assert.equal(pendingBeforeMinTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`), null);
  for (const tb of minTbs) {
    assert.equal(tb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`), null);
  }
  assert.equal(scheduledMinTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`), null);

  env.win.screenX = 160;
  env.win.screenY = 90;
  env.win.screenLeft = 160;
  env.win.screenTop = 90;
  env.win.dispatchEvent({ type: 'focus' });

  assert.equal(env.counters.rafRequested, 1);
  assert.equal(env.flushRaf(), 1);
  assert.equal(ctrl.getState().pendingWhileHidden, false);
  assert.ok(pendingBeforeMinTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));
  for (const tb of minTbs) {
    assert.ok(tb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));
  }
  assert.ok(scheduledMinTb.querySelector(`[${turnBranchMod.MORE_BTN_ATTR}="true"]`));

  ctrl.dispose();
  assert.equal(env.activeDocListeners.length, 0);
  assert.equal(env.activeWinListeners.length, 0);
});

test('R33-09: composer-glow 捕获阶段 scroll 对聊天消息流 120Hz 滚底 O(1) 短路零 getBoundingClientRect，且仅在可见态发生真实几何位移/尺寸变化时启动脉冲与唤醒', () => {
  const env = createR33DomEnv();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevMO = globalThis.MutationObserver;
  const prevRO = globalThis.ResizeObserver;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevCAF = globalThis.cancelAnimationFrame;
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.MutationObserver = env.win.MutationObserver;
  globalThis.ResizeObserver = env.win.ResizeObserver;
  globalThis.requestAnimationFrame = env.win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = env.win.cancelAnimationFrame;

  try {
    const outerPaneScroller = env.doc.createElement('div');
    outerPaneScroller.setAttribute('data-testid', 'conversation-view');
    outerPaneScroller._rect = { left: 0, top: 0, width: 1200, height: 860, right: 1200, bottom: 860 };

    const chatScrollViewport = env.doc.createElement('div');
    chatScrollViewport.setAttribute('data-testid', 'autoscroll-viewport');
    const codePreScroller = env.doc.createElement('pre');
    chatScrollViewport.appendChild(codePreScroller);

    const sidebarScroller = env.doc.createElement('aside');
    sidebarScroller.setAttribute('data-testid', 'sidebar');

    const composerShell = env.doc.createElement('div');
    composerShell.className = 'surface-composer';
    composerShell._rect = { left: 100, top: 680, width: 640, height: 96, right: 740, bottom: 776 };
    const textarea = env.doc.createElement('textarea');
    textarea.setAttribute('aria-label', 'Message input');
    composerShell.appendChild(textarea);

    outerPaneScroller.appendChild(chatScrollViewport);
    outerPaneScroller.appendChild(composerShell);
    env.doc.body.appendChild(sidebarScroller);
    env.doc.body.appendChild(outerPaneScroller);

    const ctrl = composerGlowMod.createComposerGlowController({
      document: env.doc,
      window: env.win,
      initialConfig: { enabled: true, trigger: 'on-focus' }
    });
    ctrl.start();
    assert.equal(ctrl.syncTargets(), 1);

    env.resetCounters();
    ctrl.resetMetrics();

    composerShell._rect = { left: 100, top: 640, width: 640, height: 96, right: 740, bottom: 736 };
    env.win.dispatchEvent({ type: 'scroll', target: outerPaneScroller });
    env.win.dispatchEvent({ type: 'resize', target: env.win });
    assert.equal(env.counters.rectReads, 0);
    assert.equal(ctrl.getMetrics().wakeCount, 0);

    textarea.focus();
    env.flushRaf();
    env.resetCounters();
    ctrl.resetMetrics();

    for (let frame = 0; frame < 120; frame += 1) {
      env.win.dispatchEvent({ type: 'scroll', target: chatScrollViewport });
      env.win.dispatchEvent({ type: 'scroll', target: codePreScroller });
      env.win.dispatchEvent({ type: 'scroll', target: sidebarScroller });
      env.win.dispatchEvent({ type: 'scroll', target: textarea });
    }
    assert.equal(env.counters.rectReads, 0);
    assert.equal(ctrl.getMetrics().wakeCount, 0);

    env.resetCounters();
    ctrl.resetMetrics();
    env.win.dispatchEvent({ type: 'scroll', target: outerPaneScroller });
    env.win.dispatchEvent({ type: 'resize', target: env.win });
    assert.ok(env.counters.rectReads >= 1);
    assert.equal(ctrl.getMetrics().wakeCount, 0);

    env.resetCounters();
    ctrl.resetMetrics();
    composerShell._rect = { left: 100, top: 612, width: 680, height: 104, right: 780, bottom: 716 };
    env.win.dispatchEvent({ type: 'scroll', target: outerPaneScroller });
    assert.ok(env.counters.rectReads >= 1);
    assert.ok(ctrl.getMetrics().wakeCount >= 1);
    assert.equal(ctrl.getMetrics().lastWakeReason, 'viewport_change');

    ctrl.dispose();
    assert.equal(env.activeWinListeners.length, 0);
    assert.equal(env.activeDocListeners.length, 0);
    assert.equal(env.activeObservers.size, 0);
    assert.equal(env.activeResizeObservers.size, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.MutationObserver = prevMO;
    globalThis.ResizeObserver = prevRO;
    globalThis.requestAnimationFrame = prevRAF;
    globalThis.cancelAnimationFrame = prevCAF;
  }
});

test('R33-10: session-export 双栏并排焦点在左栏、非焦点右栏虚拟化消息列表等量滚动时 unmountedCount > 0 及各栏首尾签名禁止 400ms 误短路', () => {
  const leftId = '11111111-1111-4111-8111-111111111111';
  const rightId = '22222222-2222-4222-8222-222222222222';
  const env = createR33DomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${leftId}`,
    href: `https://localhost/c/${leftId}+${rightId}?focused=${leftId}`
  });

  function buildSplitPane(paneSid, rectLeft) {
    const paneHost = env.doc.createElement('div');
    paneHost.setAttribute('data-pane-id', paneSid);

    const header = env.doc.createElement('div');
    header.setAttribute('data-testid', 'conversation-header');
    const rightGroup = env.doc.createElement('div');
    const moreActions = env.doc.createElement('button');
    moreActions.setAttribute('data-testid', 'titlebar-more-actions');
    rightGroup.appendChild(moreActions);
    header.appendChild(rightGroup);
    paneHost.appendChild(header);

    const convView = env.doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', paneSid);
    convView.setAttribute('data-virtualized', 'true');
    convView._rect = { left: rectLeft, top: 40, width: 700, height: 820, right: rectLeft + 700, bottom: 860 };
    paneHost.appendChild(convView);
    env.doc.body.appendChild(paneHost);
    return { paneHost, header, convView };
  }

  function appendVirtualTurn(convView, virtualIndex, turnNumber) {
    const vItem = env.doc.createElement('div');
    vItem.setAttribute('data-index', String(virtualIndex));
    vItem.setAttribute('data-turn-number', String(turnNumber));
    const tb = createTurnToolbarWithCopy(env.doc, vItem);
    tb.setAttribute('data-turn-number', String(turnNumber));
    convView.appendChild(vItem);
    return { vItem, tb };
  }

  const leftPane = buildSplitPane(leftId, 0);
  const rightPane = buildSplitPane(rightId, 720);

  const leftInput = env.doc.createElement('textarea');
  leftPane.convView.appendChild(leftInput);
  env.doc.activeElement = leftInput;

  const leftTurns = [
    appendVirtualTurn(leftPane.convView, 0, 1),
    appendVirtualTurn(leftPane.convView, 1, 2),
    appendVirtualTurn(leftPane.convView, 2, 3)
  ];
  const rightTurns = [
    appendVirtualTurn(rightPane.convView, 0, 1),
    appendVirtualTurn(rightPane.convView, 1, 2),
    appendVirtualTurn(rightPane.convView, 2, 3)
  ];

  const realDateNow = Date.now;
  let fakeNowMs = 1_780_000_000_000;
  Date.now = () => fakeNowMs;

  try {
    const ctrl = sessionExportMod.createSessionExportController({
      document: env.doc,
      window: env.win,
      lang: 'zh-CN',
      shareButtonPosition: 'top-right',
      isConversationActive: () => true,
      getActiveSessionId: () => leftId
    });
    ctrl.start();

    assert.ok(env.doc.getElementById('ag-topbar-share-btn'));
    for (const item of leftTurns) {
      const btn = item.tb.querySelector('[data-ag-turn-share-btn="true"]');
      assert.ok(btn);
      assert.equal(btn.getAttribute('data-ag-turn-session-id'), leftId);
    }
    for (const item of rightTurns) {
      const btn = item.tb.querySelector('[data-ag-turn-share-btn="true"]');
      assert.ok(btn);
      assert.equal(btn.getAttribute('data-ag-turn-session-id'), rightId);
    }

    fakeNowMs += 80;
    const idleThrottleRes = ctrl.syncShareEntrypoints();
    assert.equal(idleThrottleRes.skipped, true);
    assert.equal(idleThrottleRes.turnButtonsMounted, -1);

    fakeNowMs += 60;
    rightTurns[0].vItem.remove();
    rightTurns[1].vItem.remove();
    const scrolledRight4 = appendVirtualTurn(rightPane.convView, 3, 4);
    const scrolledRight5 = appendVirtualTurn(rightPane.convView, 4, 5);

    assert.equal(env.doc.querySelectorAll('[data-testid="cascade-system-message-toolbar"]').length, 6);
    assert.equal(env.doc.activeElement, leftInput);

    const afterVirtualScrollRes = ctrl.syncShareEntrypoints();
    assert.notEqual(afterVirtualScrollRes.skipped, true);
    assert.equal(afterVirtualScrollRes.turnButtonsMounted, 6);

    const btnRight4 = scrolledRight4.tb.querySelector('[data-ag-turn-share-btn="true"]');
    const btnRight5 = scrolledRight5.tb.querySelector('[data-ag-turn-share-btn="true"]');
    assert.ok(btnRight4);
    assert.ok(btnRight5);
    assert.equal(btnRight4.getAttribute('data-ag-turn-session-id'), rightId);
    assert.equal(btnRight5.getAttribute('data-ag-turn-session-id'), rightId);
    assert.equal(btnRight4.getAttribute('data-ag-turn-order'), '4');
    assert.equal(btnRight5.getAttribute('data-ag-turn-order'), '5');

    fakeNowMs += 50;
    const activeRightItems = [rightTurns[2], scrolledRight4, scrolledRight5];
    const reusedOrders = [6, 7, 8];
    for (let i = 0; i < activeRightItems.length; i += 1) {
      activeRightItems[i].vItem.setAttribute('data-index', String(reusedOrders[i] - 1));
      activeRightItems[i].vItem.setAttribute('data-turn-number', String(reusedOrders[i]));
      activeRightItems[i].tb.setAttribute('data-turn-number', String(reusedOrders[i]));
    }
    const afterInPlaceReuseRes = ctrl.syncShareEntrypoints();
    assert.notEqual(afterInPlaceReuseRes.skipped, true);
    assert.equal(
      scrolledRight5.tb.querySelector('[data-ag-turn-share-btn="true"]').getAttribute('data-ag-turn-order'),
      '8'
    );

    fakeNowMs += 40;
    const middleBtn = scrolledRight4.tb.querySelector('[data-ag-turn-share-btn="true"]');
    assert.ok(middleBtn);
    middleBtn.remove();
    const afterMiddleRemountRes = ctrl.syncShareEntrypoints();
    assert.notEqual(afterMiddleRemountRes.skipped, true);
    assert.ok(scrolledRight4.tb.querySelector('[data-ag-turn-share-btn="true"]'));

    ctrl.dispose();
  } finally {
    Date.now = realDateNow;
  }
});
