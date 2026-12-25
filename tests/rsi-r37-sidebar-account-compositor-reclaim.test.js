'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { createSidebarAccountController } = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));
const planPageRedesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));

function parseCssRules(cssText) {
  const cleaned = String(cssText || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const mediaBlocks = [];

  function walk(str, inMedia = '') {
    let i = 0;
    const len = str.length;
    while (i < len) {
      while (i < len && /[\s;]/.test(str[i])) i += 1;
      if (i >= len) break;

      const headerStart = i;
      let parenDepth = 0;
      let inQuote = '';
      while (i < len) {
        const ch = str[i];
        if (inQuote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inQuote) inQuote = '';
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; i += 1; continue; }
        if (ch === '(') { parenDepth += 1; i += 1; continue; }
        if (ch === ')') { parenDepth = Math.max(0, parenDepth - 1); i += 1; continue; }
        if (parenDepth === 0 && (ch === '{' || ch === ';')) break;
        i += 1;
      }
      if (i >= len) break;
      if (str[i] === ';') { i += 1; continue; }

      const header = str.slice(headerStart, i).trim();
      let depth = 1;
      const bodyStart = i + 1;
      i += 1;
      inQuote = '';
      while (i < len && depth > 0) {
        const ch = str[i];
        if (inQuote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inQuote) inQuote = '';
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; i += 1; continue; }
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        i += 1;
      }
      const body = str.slice(bodyStart, i - 1);
      if (/^@(?:-\w+-)?keyframes\b/i.test(header) || /^@property\b/i.test(header) || /^@font-face\b/i.test(header)) {
        continue;
      }
      if (/^@media\b/i.test(header)) {
        mediaBlocks.push({ header, body });
        walk(body, header);
        continue;
      }
      if (/^@(?:supports|layer|container)\b/i.test(header)) {
        walk(body, inMedia);
        continue;
      }
      if (header) {
        rules.push({ selector: header, body, media: inMedia });
      }
    }
  }

  walk(cleaned);
  return { rules, mediaBlocks };
}

function splitSelectors(selectorList) {
  const parts = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseRgbaAlpha(val) {
  const m = String(val || '').match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)/i);
  return m ? Number(m[1]) : null;
}

function createMockEnv(opts = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const activeObservers = new Set();
  const reducedMotion = Boolean(opts.reducedMotion);

  function parseMarkupInto(parent, html, ownerDoc) {
    const src = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'ellipse', 'line', 'polygon', 'polyline']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt.trim()) {
          const cur = stack[stack.length - 1];
          if (cur && cur._children.length === 0) cur._textContent += txt;
        }
        continue;
      }
      const isClosing = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClosing = m[4] === '/' || voidTags.has(tag);
      if (isClosing) {
        while (stack.length > 1) {
          const top = stack.pop();
          if (String(top.tagName || '').toLowerCase() === tag) break;
        }
        continue;
      }
      const el = ownerDoc.createElement(tag);
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const name = am[1];
        const val = am[2] ?? am[3] ?? am[4] ?? '';
        el.setAttribute(name, val);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) stack.push(el);
    }
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    let rest = s;
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (String(el.tagName || '').toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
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
        const m = rest.match(/^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
        if (!m) return false;
        const attrName = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        if (expected === undefined) {
          if (attrName === 'hidden') {
            if (!el.hidden) return false;
          } else if (attrName === 'disabled') {
            if (!el.disabled && !el.hasAttribute('disabled')) return false;
          } else if (!el.hasAttribute(attrName)) {
            return false;
          }
        } else if (el.getAttribute(attrName) !== expected) {
          return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const end = rest.indexOf(')');
        if (end < 0) return false;
        const inner = rest.slice(5, end);
        if (matchSingleSelector(el, inner)) return false;
        rest = rest.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesSelectorList(el, selector) {
    if (!selector) return false;
    for (const part of String(selector).split(',')) {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingleSelector(el, tokens[0])) return true;
      } else if (tokens.length > 1) {
        if (!matchSingleSelector(el, tokens[tokens.length - 1])) continue;
        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingleSelector(cur, tokens[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class MockClassList {
    constructor(node) {
      this._node = node;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncToNode() {
      this._node._className = Array.from(this._set).join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._syncToNode();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._syncToNode();
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._syncToNode();
      return next;
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
    }
    observe(target, config = {}) {
      this._targets.push({ target, config });
      activeObservers.add(this);
    }
    disconnect() {
      this._targets = [];
      activeObservers.delete(this);
    }
    _notifyAttribute(target, attrName) {
      for (const entry of this._targets) {
        if (entry.target !== target) continue;
        if (!entry.config.attributes) continue;
        const filter = entry.config.attributeFilter;
        if (Array.isArray(filter) && !filter.includes(attrName)) continue;
        this._cb([{ type: 'attributes', target, attributeName: attrName }], this);
      }
    }
  }

  function emitAttrMutation(target, attrName) {
    for (const obs of Array.from(activeObservers)) {
      obs._notifyAttribute(target, attrName);
    }
  }

  class MockElement {
    constructor(tagName, ownerDoc, nodeType = 1) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = ownerDoc;
      this._attrs = new Map();
      this._listeners = new Map();
      this._children = [];
      this._textContent = '';
      this._className = '';
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this.dataset = {};
      this.scrollTop = 0;
      this.offsetWidth = 244;
      this.offsetHeight = 220;
      this.offsetTop = 0;
      this.offsetLeft = 0;
      this.clientHeight = 220;
      this.clientWidth = 244;
      this._rect = { left: 16, top: 600, right: 260, bottom: 636, width: 244, height: 36 };
      this.classList = new MockClassList(this);
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.shadowRoot = null;
      this.host = null;
      this.activeElement = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
        cur = cur.parentElement || cur.host;
      }
      return false;
    }

    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }
    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v); }
    get dir() { return this._attrs.get('dir') || ''; }
    set dir(v) { this.setAttribute('dir', v); }
    get lang() { return this._attrs.get('lang') || ''; }
    set lang(v) { this.setAttribute('lang', v); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    }
    get children() { return this._children.filter((c) => c.nodeType === 1); }
    get childNodes() { return this._children; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this._children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const ch = this.parentElement.children;
      const idx = ch.indexOf(this);
      return idx >= 0 ? (ch[idx + 1] || null) : null;
    }
    get textContent() {
      if (this._children.length === 0) return this._textContent;
      return this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      for (const ch of this._children) ch.parentElement = null;
      this._children = [];
      parseMarkupInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(name, val) {
      const k = String(name);
      const s = String(val);
      this._attrs.set(k, s);
      if (k === 'class') this.className = s;
      if (k === 'hidden') this.hidden = true;
      if (k === 'disabled') this.disabled = true;
      emitAttrMutation(this, k);
    }
    getAttribute(name) {
      const k = String(name);
      if (k === 'hidden') return this.hidden ? '' : null;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(name) {
      const k = String(name);
      if (k === 'hidden') return Boolean(this.hidden);
      return this._attrs.has(k);
    }
    removeAttribute(name) {
      const k = String(name);
      this._attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
      emitAttrMutation(this, k);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this._children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = ref ? this._children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx >= 0) this._children.splice(idx, 0, child);
      else this._children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this._children.indexOf(child);
      if (idx >= 0) {
        this._children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) { return matchesSelectorList(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) {
      const target = String(id || '');
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.id === target) return ch;
          const found = walk(ch);
          if (found) return found;
        }
        return null;
      };
      return walk(this);
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() { return { ...this._rect }; }
    focus() {
      const root = this.getRootNode();
      if (root && root.nodeType === 11) root.activeElement = this;
      this.ownerDocument.activeElement = this;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, bubbles: true });
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = {
        bubbles: true,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...ev
      };
      if (!eventObj.target) eventObj.target = this;
      const chain = [];
      let cur = this;
      while (cur) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      if (!eventObj.composedPath) {
        const root = this.getRootNode();
        const extra = root?.host ? [root, root.host] : [];
        eventObj.composedPath = () => chain.concat(extra);
      }
      for (const node of chain) {
        eventObj.currentTarget = node;
        const set = node._listeners.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(eventObj);
        }
        if (eventObj.propagationStopped || !eventObj.bubbles) break;
      }
      return !eventObj.defaultPrevented;
    }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 0,
    screenY: 0,
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    },
    matchMedia(q) {
      if (String(q || '').includes('prefers-reduced-motion')) return { matches: reducedMotion };
      return { matches: false };
    },
    getComputedStyle() {
      return {
        colorScheme: 'dark',
        backgroundColor: 'rgb(18, 18, 22)',
        color: 'rgb(240, 240, 245)',
        display: 'block',
        visibility: 'visible'
      };
    }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    createElement(tag) { return new MockElement(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc, 1); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.documentElement = new MockElement('html', doc, 1);
  doc.body = new MockElement('body', doc, 1);
  doc.documentElement.appendChild(doc.body);

  const prevWindow = global.window;
  const prevDocument = global.document;
  const prevGetComputedStyle = global.getComputedStyle;
  const prevMutationObserver = global.MutationObserver;
  const prevRedesign = globalThis.AGPlanPageRedesign;
  global.window = win;
  global.document = doc;
  global.getComputedStyle = win.getComputedStyle;
  global.MutationObserver = MockMutationObserver;
  if (opts.withRedesign !== false) {
    globalThis.AGPlanPageRedesign = planPageRedesign;
  }

  function restore() {
    global.window = prevWindow;
    global.document = prevDocument;
    global.getComputedStyle = prevGetComputedStyle;
    global.MutationObserver = prevMutationObserver;
    if (prevRedesign === undefined) delete globalThis.AGPlanPageRedesign;
    else globalThis.AGPlanPageRedesign = prevRedesign;
  }

  return { win, doc, activeObservers, restore };
}

function mountFixture(env, overrides = {}) {
  const sidebar = env.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  sidebar._rect = { left: 0, top: 0, right: 240, bottom: 800, width: 240, height: 800 };
  const nativeSettings = env.doc.createElement('button');
  nativeSettings.setAttribute('data-testid', 'settings-button');
  nativeSettings._rect = { left: 12, top: 730, right: 228, bottom: 766, width: 216, height: 36 };
  sidebar.appendChild(nativeSettings);
  env.doc.body.appendChild(sidebar);

  const selectedLanguages = [];
  const stateObj = overrides.state || {
    lang: 'zh-CN',
    accounts: [
      {
        accountId: 'acc-1',
        name: 'Elvis',
        email: 'elvis@example.com',
        isActive: true,
        tierCode: 'PRO',
        planLabel: 'Google AI Pro',
        hasRefreshToken: true,
        quotaSnapshot: {
          pools: [{
            poolKey: 'gemini_main',
            title: 'Gemini Pro',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.78, countdownText: '3h 10m' },
              { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '5d 2h' }
            ]
          }]
        }
      }
    ],
    quotaView: {
      currentModel: { productLabel: 'Gemini 3.1 Pro', poolKey: 'gemini_main' },
      pools: [{
        poolKey: 'gemini_main',
        title: 'Gemini Pro',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.78, countdownText: '3h 10m' },
          { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '5d 2h' }
        ]
      }]
    }
  };

  const ctrl = createSidebarAccountController({
    t: (k) => k,
    getState: () => stateObj,
    onSelectLanguage: (code) => {
      selectedLanguages.push(code);
      stateObj.lang = code;
    },
    ...(overrides.callbacks || {})
  });
  assert.equal(ctrl.start({ watchDom: false }), true);
  return { ctrl, stateObj, selectedLanguages };
}

test('R37-05A: 三大 Portal 浮层基础规则零常驻 will-change 与前景 filter:blur(4px)，仅活跃动画期按需晋升', () => {
  const env = createMockEnv();
  try {
    const { ctrl } = mountFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    const cssText = popSr.querySelector('style').textContent;
    const { rules, mediaBlocks } = parseCssRules(cssText);

    const getRuleByExactSelector = (targetSel) => rules.find((r) => !r.media && splitSelectors(r.selector).includes(targetSel));

    const tipBase = getRuleByExactSelector('.sa-quota-tip');
    assert.ok(tipBase);
    assert.match(tipBase.body, /will-change\s*:\s*auto\s*;/i);
    assert.doesNotMatch(tipBase.body, /will-change\s*:\s*(?:transform|opacity|filter)/i);
    assert.doesNotMatch(tipBase.body, /\banimation\s*:/i);

    const tipVisible = getRuleByExactSelector('.sa-quota-tip.is-visible');
    assert.ok(tipVisible);
    assert.match(tipVisible.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);

    const tipHidden = getRuleByExactSelector('.sa-quota-tip[hidden]');
    assert.ok(tipHidden);
    assert.match(tipHidden.body, /display\s*:\s*none\s*!important/i);
    assert.match(tipHidden.body, /will-change\s*:\s*auto\s*;/i);

    const cardBase = getRuleByExactSelector('.sa-quota-card');
    assert.ok(cardBase);
    assert.match(cardBase.body, /will-change\s*:\s*auto\s*;/i);
    assert.doesNotMatch(cardBase.body, /will-change\s*:\s*(?:transform|opacity|filter)/i);

    const cardOpen = getRuleByExactSelector('.sa-quota-card.is-open');
    const cardClosing = getRuleByExactSelector('.sa-quota-card.is-closing');
    assert.ok(cardOpen && cardClosing);
    assert.match(cardOpen.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);
    assert.match(cardClosing.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);

    const cardHidden = getRuleByExactSelector('.sa-quota-card[hidden]');
    assert.ok(cardHidden);
    assert.match(cardHidden.body, /display\s*:\s*none\s*!important/i);
    assert.match(cardHidden.body, /will-change\s*:\s*auto\s*;/i);

    const popBase = getRuleByExactSelector('.sa-popover');
    assert.ok(popBase);
    assert.match(popBase.body, /will-change\s*:\s*auto\s*;/i);
    assert.doesNotMatch(popBase.body, /will-change\s*:\s*(?:transform|opacity|filter)/i);
    assert.doesNotMatch(popBase.body, /(?:^|[\s;])filter\s*:\s*blur\(/i);

    const popOpen = getRuleByExactSelector('.sa-popover.is-open');
    const popClosing = getRuleByExactSelector('.sa-popover.is-closing');
    assert.ok(popOpen && popClosing);
    assert.match(popOpen.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);
    assert.match(popClosing.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);
    assert.doesNotMatch(popOpen.body, /will-change\s*:[^;]*\bfilter\b/i);
    assert.doesNotMatch(popClosing.body, /will-change\s*:[^;]*\bfilter\b/i);
    assert.doesNotMatch(popOpen.body, /(?:^|[\s;])filter\s*:/i);
    assert.doesNotMatch(popClosing.body, /(?:^|[\s;])filter\s*:/i);
    assert.doesNotMatch(popOpen.body, /transition\s*:[^;]*\bfilter\b/i);
    assert.doesNotMatch(popClosing.body, /transition\s*:[^;]*\bfilter\b/i);

    const popHidden = getRuleByExactSelector('.sa-popover[hidden]');
    assert.ok(popHidden);
    assert.match(popHidden.body, /display\s*:\s*none\s*!important/i);
    assert.match(popHidden.body, /will-change\s*:\s*auto\s*;/i);

    const hoverPillBase = getRuleByExactSelector('.sa-hover-pill');
    assert.ok(hoverPillBase);
    assert.match(hoverPillBase.body, /will-change\s*:\s*auto\s*;/i);

    const wheelBase = getRuleByExactSelector('.sa-language-wheel');
    assert.ok(wheelBase);
    assert.match(wheelBase.body, /will-change\s*:\s*auto\s*;/i);

    const wheelVisible = getRuleByExactSelector('.sa-language-wheel.is-visible');
    assert.ok(wheelVisible);
    assert.match(wheelVisible.body, /will-change\s*:\s*transform,\s*opacity\s*;/i);

    const reducedBlock = mediaBlocks.find((b) => /prefers-reduced-motion\s*:\s*reduce/i.test(b.header) && b.body.includes('.sa-popover'));
    assert.ok(reducedBlock);
    assert.match(reducedBlock.body, /will-change\s*:\s*auto\s*!important/i);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R37-05B: 思考极光期 CSS 收敛三大浮层 backdrop-filter 至 blur(10px) 并同步提高深浅双色底板不透明度', () => {
  const env = createMockEnv();
  try {
    const { ctrl } = mountFixture(env);
    const cssText = ctrl.getPopoverShadowRoot().querySelector('style').textContent;
    const { rules } = parseCssRules(cssText);

    const extractVar = (body, name) => {
      const m = String(body || '').match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
      return m ? m[1].trim() : '';
    };

    const hostBase = rules.find((r) => !r.media && splitSelectors(r.selector).includes(':host'));
    const hostLight = rules.find((r) => !r.media && splitSelectors(r.selector).includes(':host([data-theme="light"])'));
    const hostThinkingDark = rules.find((r) => !r.media && splitSelectors(r.selector).includes(':host([data-thinking-active="true"])'));
    const hostThinkingLight = rules.find((r) => !r.media && splitSelectors(r.selector).includes(':host([data-thinking-active="true"][data-theme="light"])'));
    const hostThinkingPanelLight = rules.find((r) => !r.media && splitSelectors(r.selector).includes(':host([data-thinking-active="true"][data-panel-tone="light"])'));

    assert.ok(hostBase && hostLight && hostThinkingDark && hostThinkingLight && hostThinkingPanelLight);

    const baseDarkPopAlpha = parseRgbaAlpha(extractVar(hostBase.body, '--sa-pop-glass'));
    const thinkingDarkPopAlpha = parseRgbaAlpha(extractVar(hostThinkingDark.body, '--sa-pop-glass'));
    const baseLightPopAlpha = parseRgbaAlpha(extractVar(hostLight.body, '--sa-pop-glass'));
    const thinkingLightPopAlpha = parseRgbaAlpha(extractVar(hostThinkingLight.body, '--sa-pop-glass'));

    assert.ok(baseDarkPopAlpha !== null && thinkingDarkPopAlpha !== null);
    assert.ok(baseLightPopAlpha !== null && thinkingLightPopAlpha !== null);
    assert.ok(thinkingDarkPopAlpha > baseDarkPopAlpha && thinkingDarkPopAlpha >= 0.9);
    assert.ok(thinkingLightPopAlpha > baseLightPopAlpha && thinkingLightPopAlpha >= 0.92);

    const baseDarkCardAlpha = parseRgbaAlpha(extractVar(hostBase.body, '--sa-quota-card-bg'));
    const thinkingDarkCardAlpha = parseRgbaAlpha(extractVar(hostThinkingDark.body, '--sa-quota-card-bg'));
    const baseLightCardAlpha = parseRgbaAlpha(extractVar(hostLight.body, '--sa-quota-card-bg'));
    const thinkingLightCardAlpha = parseRgbaAlpha(extractVar(hostThinkingLight.body, '--sa-quota-card-bg'));
    assert.ok(thinkingDarkCardAlpha > baseDarkCardAlpha);
    assert.ok(thinkingLightCardAlpha > baseLightCardAlpha);

    const thinkingBackdropRule = rules.find((r) => (
      !r.media
      && splitSelectors(r.selector).includes(':host([data-thinking-active="true"]) .sa-popover')
      && splitSelectors(r.selector).includes(':host([data-thinking-active="true"]) .sa-quota-card')
      && splitSelectors(r.selector).includes(':host([data-thinking-active="true"]) .sa-quota-tip')
    ));
    assert.ok(thinkingBackdropRule);
    assert.match(thinkingBackdropRule.body, /backdrop-filter\s*:\s*blur\(10px\)/i);
    assert.match(thinkingBackdropRule.body, /-webkit-backdrop-filter\s*:\s*blur\(10px\)/i);
    assert.ok(splitSelectors(thinkingBackdropRule.selector).includes(':host-context(html[data-ag-thinking-active="true"]) .sa-popover'));
    assert.ok(splitSelectors(thinkingBackdropRule.selector).includes(':host-context(html[data-ag-thinking-active="true"]) .sa-quota-card'));
    assert.ok(splitSelectors(thinkingBackdropRule.selector).includes(':host-context(html[data-ag-thinking-active="true"]) .sa-quota-tip'));

    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R37-05C: 三大 Portal 浮层收起过渡后 100% 落位 hidden=true 并回收合成层类与定时器', async () => {
  const env = createMockEnv({ reducedMotion: false });
  try {
    const { ctrl } = mountFixture(env);
    const popHost = ctrl.getPopoverHostElement();
    const popSr = ctrl.getPopoverShadowRoot();
    const pop = popSr.getElementById('ag-sa-popover');
    const quotaHost = ctrl.getQuotaPortalHostElement();
    const quotaSr = ctrl.getQuotaPortalShadowRoot();
    const card = quotaSr.getElementById('ag-sa-quota-card');
    const tip = quotaSr.getElementById('ag-sa-quota-tooltip');

    assert.equal(popHost.hidden, true);
    assert.equal(pop.hidden, true);
    assert.equal(pop.classList.contains('is-open'), false);
    assert.equal(pop.classList.contains('is-closing'), false);
    assert.equal(quotaHost.hidden, true);
    assert.equal(card.hidden, true);
    assert.equal(tip.hidden, true);
    assert.equal(tip.classList.contains('is-visible'), false);
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);

    ctrl.openMenu();
    assert.equal(popHost.hidden, false);
    assert.equal(pop.hidden, false);
    assert.equal(pop.classList.contains('is-open'), true);
    assert.equal(pop.classList.contains('is-closing'), false);

    ctrl.closeMenu(false, false);
    assert.equal(pop.classList.contains('is-open'), false);
    assert.equal(pop.classList.contains('is-closing'), true);
    assert.equal(ctrl.getStateForTest().isClosing, true);

    pop.dispatchEvent({ type: 'transitionend', target: pop, propertyName: 'opacity' });
    assert.equal(pop.classList.contains('is-closing'), false);
    assert.equal(pop.classList.contains('is-open'), false);
    assert.equal(pop.hidden, true);
    assert.equal(popHost.hidden, true);
    assert.equal(ctrl.getStateForTest().isClosing, false);
    assert.equal(ctrl.getStateForTest().pendingTimerCount, 0);

    ctrl.openMenu();
    ctrl.closeMenu(false, false);
    assert.equal(pop.classList.contains('is-closing'), true);
    await new Promise((r) => setTimeout(r, 240));
    assert.equal(pop.classList.contains('is-closing'), false);
    assert.equal(pop.hidden, true);
    assert.equal(popHost.hidden, true);
    assert.equal(ctrl.getStateForTest().isClosing, false);

    ctrl.openMenu();
    ctrl.closeMenu(false, false);
    assert.equal(pop.classList.contains('is-closing'), true);
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(pop.hidden, true);
    assert.equal(popHost.hidden, true);
    assert.equal(pop.classList.contains('is-closing'), false);
    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent({ type: 'visibilitychange' });

    ctrl.openQuotaCard();
    assert.equal(quotaHost.hidden, false);
    assert.equal(card.hidden, false);
    assert.equal(card.classList.contains('is-open'), true);
    assert.equal(card.classList.contains('is-closing'), false);

    ctrl.closeQuotaCard(false, false);
    assert.equal(card.classList.contains('is-open'), false);
    assert.equal(card.classList.contains('is-closing'), true);
    card.dispatchEvent({ type: 'transitionend', target: card, propertyName: 'transform' });
    assert.equal(card.classList.contains('is-closing'), false);
    assert.equal(card.hidden, true);
    assert.equal(quotaHost.hidden, true);

    ctrl.openQuotaCard();
    ctrl.closeQuotaCard(false, false);
    await new Promise((r) => setTimeout(r, 230));
    assert.equal(card.classList.contains('is-closing'), false);
    assert.equal(card.hidden, true);
    assert.equal(quotaHost.hidden, true);

    ctrl.showQuotaTooltip('5h');
    assert.equal(quotaHost.hidden, false);
    assert.equal(tip.hidden, false);
    assert.equal(tip.classList.contains('is-visible'), true);

    ctrl.hideQuotaTooltip();
    assert.equal(tip.classList.contains('is-visible'), false);
    assert.equal(tip.hidden, true);
    assert.equal(quotaHost.hidden, true);

    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);
    ctrl.dispose();
  } finally {
    env.restore();
  }
});

test('R37-05D: html[data-ag-thinking-active="true"] 实时映射到三宿主 data-thinking-active 且浮层收起后自动释放观察器', () => {
  const env = createMockEnv({ reducedMotion: true });
  try {
    const { ctrl } = mountFixture(env);
    const host = ctrl.getHostElement();
    const popHost = ctrl.getPopoverHostElement();
    const quotaHost = ctrl.getQuotaPortalHostElement();

    assert.equal(host.getAttribute('data-thinking-active'), null);
    assert.equal(popHost.getAttribute('data-thinking-active'), null);
    assert.equal(quotaHost.getAttribute('data-thinking-active'), null);
    assert.equal(ctrl.getStateForTest().thinkingActive, false);
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);

    env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
    ctrl.openMenu();
    assert.equal(host.getAttribute('data-thinking-active'), 'true');
    assert.equal(popHost.getAttribute('data-thinking-active'), 'true');
    assert.equal(quotaHost.getAttribute('data-thinking-active'), 'true');
    assert.equal(ctrl.getStateForTest().thinkingActive, true);
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, true);

    env.doc.documentElement.removeAttribute('data-ag-thinking-active');
    assert.equal(host.getAttribute('data-thinking-active'), null);
    assert.equal(popHost.getAttribute('data-thinking-active'), null);
    assert.equal(quotaHost.getAttribute('data-thinking-active'), null);
    assert.equal(ctrl.getStateForTest().thinkingActive, false);

    env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
    assert.equal(popHost.getAttribute('data-thinking-active'), 'true');
    assert.equal(quotaHost.getAttribute('data-thinking-active'), 'true');

    ctrl.closeMenu(false, true);
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);

    ctrl.openQuotaCard();
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, true);
    assert.equal(quotaHost.getAttribute('data-thinking-active'), 'true');
    env.doc.documentElement.removeAttribute('data-ag-thinking-active');
    assert.equal(quotaHost.getAttribute('data-thinking-active'), null);
    ctrl.closeQuotaCard(false, true);
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);

    ctrl.showQuotaTooltip('weekly');
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, true);
    env.doc.documentElement.setAttribute('data-ag-thinking-active', 'true');
    assert.equal(quotaHost.getAttribute('data-thinking-active'), 'true');
    ctrl.hideQuotaTooltip();
    assert.equal(ctrl.getStateForTest().thinkingObserverActive, false);

    ctrl.dispose();
    assert.equal(env.activeObservers.size, 0);
  } finally {
    env.restore();
  }
});

test('R37-05E: 32 国圆形纯矢量国旗 3D 滚轮、HK 紫荆旗与外层语言行无尾部小国旗 100% 完整保留不回退', () => {
  const env = createMockEnv({ reducedMotion: true, withRedesign: true });
  try {
    const { ctrl, selectedLanguages } = mountFixture(env);
    const popSr = ctrl.getPopoverShadowRoot();
    const cssText = popSr.querySelector('style').textContent;

    ctrl.openMenu();
    const langPreview = popSr.getElementById('ag-sa-lang-preview');
    assert.ok(langPreview);
    assert.equal(langPreview.hidden, true);
    assert.match(cssText, /\.sa-action-lang-preview[\s\S]*#ag-sa-lang-flag[\s\S]*display\s*:\s*none\s*!important/);

    const langBtn = popSr.getElementById('ag-sa-act-language');
    langBtn.click();

    const langView = popSr.getElementById('ag-sa-language-view');
    assert.equal(langView.hidden, false);
    assert.equal(langView.classList.contains('is-visible'), true);

    const items = langView.querySelectorAll('.sa-lw-item');
    assert.equal(items.length, 32);

    const regionalEmojiRe = /[\u{1F1E6}-\u{1F1FF}]/u;
    for (const item of items) {
      const svg = item.querySelector('svg.ag-plan-flag-svg');
      assert.ok(svg);
      assert.equal(regionalEmojiRe.test(item.textContent), false);
    }

    const zhTwItem = items.find((el) => el.getAttribute('data-lang-code') === 'zh-TW');
    assert.ok(zhTwItem);
    assert.equal(zhTwItem.getAttribute('data-flag-code'), 'HK');
    assert.ok(zhTwItem.innerHTML.includes('#de2910'));
    assert.ok(zhTwItem.innerHTML.includes('translate(12 12)'));
    assert.ok(zhTwItem.innerHTML.includes('rotate(288)'));

    const jaItem = items.find((el) => el.getAttribute('data-lang-code') === 'ja');
    assert.ok(jaItem);
    jaItem.click();
    assert.deepEqual(selectedLanguages, ['ja']);
    assert.equal(langView.hidden, true);
    assert.equal(ctrl.getStateForTest().menuOpen, true);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});
