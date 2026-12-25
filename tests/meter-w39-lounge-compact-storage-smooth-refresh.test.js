'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const loungeMod = require(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'));
const compactMod = require(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'));
const sidebarAccountMod = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));
const storageUiMod = require(path.join(ROOT, 'src', 'renderer', 'session-storage-ui.js'));
const planPageRedesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function splitSelectorGroup(selectorList) {
  const parts = [];
  let buf = '';
  let depth = 0;
  for (const ch of String(selectorList || '')) {
    if (ch === '[' || ch === '(') depth += 1;
    else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (buf.trim()) parts.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function matchCompoundToken(el, token) {
  if (!el || el.nodeType !== 1) return false;
  let rest = String(token || '').trim();
  if (!rest) return false;
  const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
      continue;
    }
    if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
      continue;
    }
    if (rest.startsWith('[')) {
      const closeIdx = rest.indexOf(']');
      if (closeIdx < 0) return false;
      const inner = rest.slice(1, closeIdx).trim();
      rest = rest.slice(closeIdx + 1);
      const m = inner.match(/^([a-zA-Z0-9_:-]+)(?:(\^=|\*=|=)"([^"]*)"(?:\s+([iI]))?)?$/);
      if (!m) return false;
      const [, attrName, op, expected, caseInsensitive] = m;
      if (!op) {
        if (attrName === 'hidden') {
          if (!el.hidden) return false;
        } else if (attrName === 'disabled') {
          if (!el.disabled && !el.hasAttribute('disabled')) return false;
        } else if (!el.hasAttribute(attrName)) {
          return false;
        }
        continue;
      }
      const rawActual = el.getAttribute(attrName);
      if (rawActual === null) return false;
      const actual = caseInsensitive ? rawActual.toLowerCase() : rawActual;
      const exp = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=' && actual !== exp) return false;
      if (op === '*=' && !actual.includes(exp)) return false;
      if (op === '^=' && !actual.startsWith(exp)) return false;
      continue;
    }
    if (rest.startsWith(':not(')) {
      const closeIdx = rest.indexOf(')');
      if (closeIdx < 0) return false;
      const negInner = rest.slice(5, closeIdx);
      if (matchCompoundToken(el, negInner)) return false;
      rest = rest.slice(closeIdx + 1);
      continue;
    }
    if (rest.startsWith(':last-child')) {
      const siblings = el.parentElement ? el.parentElement.children : [];
      if (!siblings.length || siblings[siblings.length - 1] !== el) return false;
      rest = rest.slice(':last-child'.length);
      continue;
    }
    if (rest.startsWith(':first-child')) {
      const siblings = el.parentElement ? el.parentElement.children : [];
      if (!siblings.length || siblings[0] !== el) return false;
      rest = rest.slice(':first-child'.length);
      continue;
    }
    return false;
  }
  return true;
}

function matchFullSelector(el, selector) {
  for (const group of splitSelectorGroup(selector)) {
    const rawParts = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < group.length; i += 1) {
      const ch = group[i];
      if (ch === '[' || ch === '(') depth += 1;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && ch === '>') {
        if (cur.trim()) rawParts.push({ token: cur.trim(), direct: false });
        cur = '';
        while (i + 1 < group.length && /\s/.test(group[i + 1])) i += 1;
        let nextTok = '';
        let d2 = 0;
        let j = i + 1;
        for (; j < group.length; j += 1) {
          const c2 = group[j];
          if (c2 === '[' || c2 === '(') d2 += 1;
          else if (c2 === ']' || c2 === ')') d2 = Math.max(0, d2 - 1);
          if (d2 === 0 && (/\s/.test(c2) || c2 === '>')) break;
          nextTok += c2;
        }
        if (nextTok.trim()) rawParts.push({ token: nextTok.trim(), direct: true });
        i = j - 1;
        continue;
      }
      if (depth === 0 && /\s/.test(ch)) {
        if (cur.trim()) rawParts.push({ token: cur.trim(), direct: false });
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) rawParts.push({ token: cur.trim(), direct: false });
    if (rawParts.length === 0) continue;
    if (!matchCompoundToken(el, rawParts[rawParts.length - 1].token)) continue;
    let node = el;
    let ok = true;
    for (let k = rawParts.length - 1; k >= 1; k -= 1) {
      const needDirect = rawParts[k].direct;
      const targetTok = rawParts[k - 1].token;
      if (needDirect) {
        const p = node.parentElement;
        if (!p || !matchCompoundToken(p, targetTok)) {
          ok = false;
          break;
        }
        node = p;
      } else {
        let anc = node.parentElement;
        while (anc && !matchCompoundToken(anc, targetTok)) {
          anc = anc.parentElement;
        }
        if (!anc) {
          ok = false;
          break;
        }
        node = anc;
      }
    }
    if (ok) return true;
  }
  return false;
}

function parseSimpleHtmlInto(parent, html, doc) {
  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'stop']);
  const stack = [parent];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(String(html || ''))) !== null) {
    if (m[5] !== undefined) {
      const txt = m[5];
      if (txt) {
        const top = stack[stack.length - 1];
        if (top && top._children.length === 0 && !top._textContent) {
          top._textContent = txt;
        } else if (top) {
          top.appendChild(doc.createTextNode(txt));
        }
      }
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2];
    const attrStr = m[3] || '';
    const selfClose = m[4] === '/' || VOID_TAGS.has(tag.toLowerCase());
    if (isClose) {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tagName.toLowerCase() === tag.toLowerCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = doc.createElement(tag);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const aName = am[1];
      const aVal = am[2] ?? am[3] ?? am[4] ?? '';
      el.setAttribute(aName, aVal);
    }
    stack[stack.length - 1].appendChild(el);
    if (!selfClose) {
      stack.push(el);
    }
  }
}

function createSyntheticDomEnv(options = {}) {
  let reducedMotion = Boolean(options.reducedMotion);
  const observers = new Set();

  class DomClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _fromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _sync() {
      this._owner._className = Array.from(this._set).join(' ');
      this._owner._attrs.set('class', this._owner._className);
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._sync();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._sync();
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._sync();
      return next;
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class DomTextNode {
    constructor(text, ownerDoc) {
      this.nodeType = 3;
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this.nodeValue = String(text ?? '');
    }
    get textContent() { return this.nodeValue; }
    set textContent(v) { this.nodeValue = String(v ?? ''); }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
  }

  class DomFragment {
    constructor(ownerDoc) {
      this.nodeType = 11;
      this._isFragment = true;
      this.ownerDocument = ownerDoc;
      this._children = [];
    }
    get children() { return this._children.filter((c) => c.nodeType === 1); }
    get firstChild() { return this._children[0] || null; }
    appendChild(child) {
      if (!child) return child;
      if (child._isFragment) {
        for (const c of child._children.slice()) this.appendChild(c);
        child._children = [];
        return child;
      }
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = null;
      this._children.push(child);
      return child;
    }
  }

  class DomElement {
    constructor(tagName, ownerDoc, nodeType = 1) {
      this.nodeType = nodeType;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this._children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._textContent = '';
      this._className = '';
      this._innerHTML = '';
      this.classList = new DomClassList(this);
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = String(v ?? ''); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 800;
      this.clientHeight = 400;
      this.clientWidth = 360;
      this.offsetWidth = 240;
      this.offsetHeight = 36;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this._rect = { left: 16, top: 24, right: 376, bottom: 424, width: 360, height: 400 };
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
    set id(v) {
      if (v === '' || v === null || v === undefined) this.removeAttribute('id');
      else this.setAttribute('id', v);
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._fromString(this._className);
      if (this._className) this._attrs.set('class', this._className);
      else this._attrs.delete('class');
    }
    get title() { return this._attrs.get('title') || ''; }
    set title(v) { this.setAttribute('title', v ?? ''); }
    get dir() { return this._attrs.get('dir') || ''; }
    set dir(v) { this.setAttribute('dir', v ?? ''); }
    get lang() { return this._attrs.get('lang') || ''; }
    set lang(v) { this.setAttribute('lang', v ?? ''); }

    get children() { return this._children.filter((c) => c.nodeType === 1); }
    get childNodes() { return this._children; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() {
      const els = this.children;
      return els.length ? els[els.length - 1] : null;
    }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement._children.indexOf(this);
      return idx >= 0 ? (this.parentElement._children[idx + 1] || null) : null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const els = this.parentElement.children;
      const idx = els.indexOf(this);
      return idx >= 0 ? (els[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const els = this.parentElement.children;
      const idx = els.indexOf(this);
      return idx > 0 ? (els[idx - 1] || null) : null;
    }

    get textContent() {
      if (this._children.length === 0) return this._textContent;
      return this._textContent + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const c of this._children) c.parentElement = null;
      this._children = [];
      this._innerHTML = '';
      this._textContent = String(v ?? '');
    }

    get innerHTML() {
      if (this._innerHTML && this._children.length === 0) return this._innerHTML;
      return this._textContent + this._children.map((c) => (c.nodeType === 1 ? c.outerHTML : c.textContent)).join('');
    }
    set innerHTML(html) {
      for (const c of this._children) c.parentElement = null;
      this._children = [];
      this._textContent = '';
      this._innerHTML = String(html ?? '');
      if (this._innerHTML) {
        parseSimpleHtmlInto(this, this._innerHTML, this.ownerDocument);
      }
    }
    get outerHTML() {
      const tag = this.tagName.toLowerCase();
      const attrs = Array.from(this._attrs.entries()).map(([k, v]) => ` ${k}="${v}"`).join('');
      return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
    }

    setAttribute(name, value) {
      const k = String(name);
      const s = String(value ?? '');
      this._attrs.set(k, s);
      if (k === 'class') {
        this._className = s;
        this.classList._fromString(s);
      } else if (k === 'hidden') {
        this.hidden = s !== 'false';
      } else if (k === 'disabled') {
        this.disabled = s !== 'false';
      } else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = s;
      }
      this._notifyMutation({ type: 'attributes', target: this, attributeName: k });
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
      if (k === 'class') {
        this._className = '';
        this.classList._fromString('');
      } else if (k === 'hidden') {
        this.hidden = false;
      } else if (k === 'disabled') {
        this.disabled = false;
      } else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
      this._notifyMutation({ type: 'attributes', target: this, attributeName: k });
    }

    _notifyMutation(record) {
      for (const obs of Array.from(observers)) {
        obs._deliver(record);
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child._isFragment) {
        const moved = child._children.slice();
        child._children = [];
        for (const c of moved) this.appendChild(c);
        return child;
      }
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this._children.push(child);
      this._notifyMutation({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] });
      return child;
    }

    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (!child) return child;
      if (child._isFragment) {
        const moved = child._children.slice();
        child._children = [];
        for (const c of moved) this.insertBefore(c, ref);
        return child;
      }
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = this._children.indexOf(ref);
      child.parentElement = this;
      if (idx >= 0) this._children.splice(idx, 0, child);
      else this._children.push(child);
      this._notifyMutation({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] });
      return child;
    }

    removeChild(child) {
      const idx = this._children.indexOf(child);
      if (idx >= 0) {
        this._children.splice(idx, 1);
        child.parentElement = null;
        this._notifyMutation({ type: 'childList', target: this, addedNodes: [], removedNodes: [child] });
      }
      return child;
    }

    replaceChildren(...nodes) {
      const removed = this._children.slice();
      for (const c of removed) c.parentElement = null;
      this._children = [];
      for (const n of nodes) {
        if (n === null || n === undefined) continue;
        if (typeof n === 'string') this.appendChild(this.ownerDocument.createTextNode(n));
        else this.appendChild(n);
      }
    }

    replaceWith(newNode) {
      if (!this.parentElement) return;
      const p = this.parentElement;
      p.insertBefore(newNode, this);
      p.removeChild(this);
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

    matches(sel) {
      return matchFullSelector(this, sel);
    }

    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchFullSelector(cur, sel)) return cur;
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
          if (matchFullSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }

    getElementById(id) {
      const wanted = String(id || '');
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.id === wanted) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this);
    }

    attachShadow() {
      const sr = new DomElement('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }

    getBoundingClientRect() {
      if (this.hidden || this.style.display === 'none') {
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      }
      return { ...this._rect };
    }

    getClientRects() {
      return this.hidden ? [] : [this.getBoundingClientRect()];
    }

    scrollTo(arg) {
      const topVal = (arg && typeof arg === 'object') ? arg.top : arg;
      if (Number.isFinite(Number(topVal))) {
        this.scrollTop = Number(topVal);
      }
    }

    focus() {
      const root = this.getRootNode();
      if (root && root.nodeType === 11) root.activeElement = this;
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus', bubbles: false });
    }

    blur() {
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = null;
      }
      this.dispatchEvent({ type: 'blur', bubbles: false });
    }

    click() {
      if (this.disabled) return;
      if (this.tagName === 'INPUT' && this.type === 'checkbox') {
        this.checked = !this.checked;
        this.dispatchEvent({ type: 'change', bubbles: true });
      }
      this.dispatchEvent({ type: 'click', bubbles: true });
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev) {
      const eventObj = typeof ev === 'string' ? { type: ev } : { ...(ev || {}) };
      if (eventObj.bubbles === undefined) eventObj.bubbles = true;
      eventObj.defaultPrevented = false;
      eventObj.propagationStopped = false;
      eventObj.preventDefault = function () { this.defaultPrevented = true; };
      eventObj.stopPropagation = function () { this.propagationStopped = true; };
      if (!eventObj.target) eventObj.target = this;

      const chain = [];
      let cur = this;
      while (cur) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      const root = this.getRootNode();
      const extra = root?.host ? [root, root.host] : [];
      if (!eventObj.composedPath) {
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
      if (!eventObj.propagationStopped && eventObj.bubbles && this.ownerDocument && root === this.ownerDocument.documentElement) {
        this.ownerDocument.dispatchEvent(eventObj);
      }
      return !eventObj.defaultPrevented;
    }
  }

  class SyntheticMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
    }
    observe(target, config = {}) {
      this._targets.push({ target, config });
      observers.add(this);
    }
    disconnect() {
      this._targets = [];
      observers.delete(this);
    }
    _deliver(record) {
      for (const entry of this._targets) {
        const hit = entry.target === record.target || (entry.config.subtree && entry.target.contains?.(record.target));
        if (!hit) continue;
        if (record.type === 'attributes') {
          if (!entry.config.attributes) continue;
          if (Array.isArray(entry.config.attributeFilter) && !entry.config.attributeFilter.includes(record.attributeName)) continue;
        }
        if (record.type === 'childList' && !entry.config.childList) continue;
        this._cb([record], this);
        break;
      }
    }
  }

  const winListeners = new Map();
  const docListeners = new Map();
  const storageMap = new Map();

  const localStorageStub = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
    removeItem: (k) => { storageMap.delete(k); }
  };

  const win = {
    innerWidth: 1360,
    innerHeight: 860,
    screenX: 40,
    screenY: 40,
    localStorage: localStorageStub,
    MutationObserver: SyntheticMutationObserver,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: (q) => ({
      matches: String(q || '').includes('prefers-reduced-motion') ? reducedMotion : false,
      addEventListener() {},
      removeEventListener() {}
    }),
    getComputedStyle: (el) => ({
      display: (el?.hidden || el?.style?.display === 'none') ? 'none' : (el?.style?.display || 'flex'),
      visibility: el?.hidden ? 'hidden' : 'visible',
      colorScheme: 'dark',
      backgroundColor: 'rgb(20, 22, 28)',
      color: 'rgb(244, 244, 245)',
      fontFamily: 'Segoe UI, sans-serif'
    }),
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
    }
  };

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement: (tag) => new DomElement(tag, doc, 1),
    createElementNS: (_ns, tag) => new DomElement(tag, doc, 1),
    createTextNode: (txt) => new DomTextNode(txt, doc),
    createDocumentFragment: () => new DomFragment(doc),
    getElementById: (id) => doc.documentElement.getElementById(id),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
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

  doc.documentElement = new DomElement('html', doc, 1);
  doc.head = new DomElement('head', doc, 1);
  doc.body = new DomElement('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  win.document = doc;

  return {
    win,
    doc,
    localStorageStub,
    setReducedMotion: (flag) => { reducedMotion = Boolean(flag); }
  };
}

test('W39-A5-2 T1: community-lounge 已有话题/楼层时同步与刷新本帖不闪回骨架屏、按钮同一 DOM 实例跑满 >=520ms 整圈 + 400ms 对勾微反馈，且右侧回到底部绝不重复显示', async () => {
  const env = createSyntheticDomEnv();
  const { doc, win, localStorageStub, setReducedMotion } = env;

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const navGroup = doc.createElement('div');
  navGroup.setAttribute('data-testid', 'sidebar-navigation-items');
  const newBtn = doc.createElement('button');
  newBtn.setAttribute('data-testid', 'new-conversation-button');
  newBtn.textContent = 'New';
  navGroup.appendChild(newBtn);
  sidebar.appendChild(navGroup);
  doc.body.appendChild(sidebar);

  let nextIndexDeferred = null;
  let nextThreadDeferred = null;
  let indexVersion = 1;
  let threadTitleSuffix = 'v1';
  let forceIndex304 = false;
  let forceThread304 = false;

  const buildThreadsPayload = () => ([
    {
      number: 161,
      kind: 'issue',
      state: 'open',
      title: `Community Hall ${threadTitleSuffix}`,
      body: 'Welcome to the main discussion thread.',
      author: 'elvisc06',
      authorAssociation: 'OWNER',
      commentsCount: indexVersion + 1,
      updatedMs: Date.now(),
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/161',
      isPinned: true
    },
    {
      number: 205,
      kind: 'pr',
      state: 'open',
      title: 'feat(ui): smooth panel refresh',
      body: 'Zero flicker in-place updates.',
      author: 'contributor1',
      authorAssociation: 'CONTRIBUTOR',
      commentsCount: 2,
      updatedMs: Date.now() - 30000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/pull/205'
    }
  ]);

  const buildCommentsPayload = () => ([
    {
      id: 9001,
      author: 'alice',
      body: 'First floor comment stays stable on refresh.',
      createdMs: Date.now() - 60000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/161#issuecomment-9001'
    },
    {
      id: 9002,
      author: 'bob',
      body: `Floor update v${indexVersion}`,
      createdMs: Date.now() - 20000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/161#issuecomment-9002'
    }
  ]);

  win.contextMeterAPI = {
    getCommunityLoungeFeed: async (payload) => {
      if (payload.mode === 'thread') {
        if (nextThreadDeferred) await nextThreadDeferred.promise;
        if (forceThread304) {
          return { ok: true, notModified: true, status: 304, syncedAt: Date.now() };
        }
        return {
          ok: true,
          status: 200,
          syncedAt: Date.now(),
          thread: buildThreadsPayload()[0],
          comments: buildCommentsPayload(),
          totalComments: 2
        };
      }
      if (nextIndexDeferred) await nextIndexDeferred.promise;
      if (forceIndex304) {
        return { ok: true, notModified: true, status: 304, syncedAt: Date.now() };
      }
      return {
        ok: true,
        status: 200,
        syncedAt: Date.now(),
        openIssuesCount: 1,
        openPrsCount: 1,
        threads: buildThreadsPayload(),
        recentComments: buildCommentsPayload()
      };
    }
  };

  let holdInitial = {};
  holdInitial.promise = new Promise((resolve) => { holdInitial.resolve = resolve; });
  nextIndexDeferred = holdInitial;

  const ctrl = loungeMod.createCommunityLoungeController({
    document: doc,
    window: win,
    storage: localStorageStub,
    lang: 'zh-CN'
  });

  try {
    ctrl.syncMount();
    ctrl.openFullPage();
    const pageEl = ctrl.getFullPageEl();
    assert.ok(pageEl, '应挂载社区讨论独立页');

    const initialLoadingCard = pageEl.querySelector('.ag-cl-thread-list .ag-cl-state-card[data-state="loading"]');
    assert.ok(initialLoadingCard, '首次无缓存空态应正常显示加载骨架屏');

    nextIndexDeferred = null;
    holdInitial.resolve();
    await sleep(30);

    const threadListEl = pageEl.querySelector('.ag-cl-thread-list');
    const commentsListHost = pageEl.querySelector('.ag-cl-comments-list');
    const detailScroll = pageEl.querySelector('[data-ag-detail-scroll="true"]');
    assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card').length, 2, '左栏应渲染 2 张话题卡片');
    assert.equal(commentsListHost.querySelectorAll('.ag-cl-msg-row').length, 2, '右栏应渲染 2 层跟帖');

    detailScroll.scrollHeight = 1600;
    detailScroll.clientHeight = 400;
    detailScroll.scrollTop = 0;
    detailScroll.dispatchEvent({ type: 'scroll', bubbles: false });
    const jumpPill = pageEl.querySelector('[data-testid="ag-cl-jump-bottom-btn"]');
    const streamJumpBtn = pageEl.querySelector('[data-testid="ag-cl-stream-jump-bottom"]');
    assert.ok(jumpPill && streamJumpBtn);
    assert.equal(jumpPill.classList.contains('is-visible'), true, '未到底部时悬浮回到底部胶囊应可见');
    assert.equal(streamJumpBtn.hidden, true, '楼层头部重复的第二个回到底部按钮必须隐藏，防止出现两个回到底部按钮');
    const visibleJumpBtns = [jumpPill, streamJumpBtn].filter((b) => !b.hidden && win.getComputedStyle(b).display !== 'none');
    assert.equal(visibleJumpBtns.length, 1, '右侧任何时刻可见的回到底部按钮最多只能有 1 个');

    const syncBtnBefore = pageEl.querySelector('[data-cl-action="sync"]');
    assert.ok(syncBtnBefore, '顶部同步按钮必须带有 [data-cl-action="sync"]');

    let holdSync = {};
    holdSync.promise = new Promise((resolve) => { holdSync.resolve = resolve; });
    nextIndexDeferred = holdSync;
    indexVersion = 2;

    syncBtnBefore.click();
    await sleep(20);

    assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card').length, 2, '已有话题时点同步期间严禁清空话题卡片');
    assert.equal(threadListEl.querySelector('.ag-cl-state-card[data-state="loading"]'), null, '已有话题时点同步严禁闪回骨架屏');
    assert.equal(threadListEl.classList.contains('is-syncing-subtle'), true, '同步在途期间左栏列表应挂载 .is-syncing-subtle 微光呼吸过渡');
    assert.equal(syncBtnBefore.getAttribute('data-refresh-state'), 'spinning');
    assert.equal(syncBtnBefore.classList.contains('is-refreshing'), true);

    nextIndexDeferred = null;
    forceIndex304 = true;
    holdSync.resolve();
    await sleep(40);

    const syncBtnMid = pageEl.querySelector('[data-cl-action="sync"]');
    assert.equal(syncBtnMid === syncBtnBefore, true, '顶部同步按钮刷新前后必须严格 === 同一 DOM 实例');
    assert.equal(threadListEl.classList.contains('is-syncing-subtle'), false, '同步返回后左栏 .is-syncing-subtle 应移除');
    assert.equal(syncBtnBefore.getAttribute('data-refresh-state'), 'spinning', '命中 304 极速返回后未满 520ms 时必须继续转满整圈不闪断');
    assert.equal(syncBtnBefore.classList.contains('is-refreshing'), true);

    await sleep(430);
    assert.equal(syncBtnBefore.getAttribute('data-refresh-state'), 'spinning', '约 490ms 时刻仍处于 >=520ms 整圈旋转周期内');

    await sleep(110);
    assert.equal(syncBtnBefore.getAttribute('data-refresh-state'), 'done', '跑满 >=520ms 整圈后应切入轻量对勾微反馈态 done');
    assert.equal(syncBtnBefore.classList.contains('is-refresh-done'), true);

    await sleep(440);
    assert.equal(syncBtnBefore.getAttribute('data-refresh-state'), 'idle', '约 400ms 对勾微反馈结束后应自动复位至 idle');
    assert.equal(syncBtnBefore.classList.contains('is-refresh-done'), false);
    forceIndex304 = false;

    const refreshThreadBtnBefore = pageEl.querySelector('[data-cl-action="refresh-thread"]');
    assert.ok(refreshThreadBtnBefore, '右栏刷新本帖按钮必须带有 [data-cl-action="refresh-thread"]');

    let holdThread = {};
    holdThread.promise = new Promise((resolve) => { holdThread.resolve = resolve; });
    nextThreadDeferred = holdThread;
    threadTitleSuffix = 'v2-updated-title';
    indexVersion = 3;

    refreshThreadBtnBefore.click();
    await sleep(20);

    assert.equal(commentsListHost.querySelectorAll('.ag-cl-msg-row').length, 2, '右栏已有跟帖时点刷新本帖期间严禁清空楼层');
    assert.equal(commentsListHost.querySelector('.ag-cl-state-card[data-state="loading"]'), null, '右栏已有跟帖时严禁闪回骨架屏');
    assert.equal(commentsListHost.classList.contains('is-syncing-subtle'), true, '刷新本帖期间右栏跟帖容器应挂载 .is-syncing-subtle');
    assert.equal(detailScroll.classList.contains('is-syncing-subtle'), true, '刷新本帖期间右栏详情滚动区应挂载 .is-syncing-subtle');

    nextThreadDeferred = null;
    holdThread.resolve();
    await sleep(35);

    const refreshThreadBtnAfter = pageEl.querySelector('[data-cl-action="refresh-thread"]');
    assert.equal(refreshThreadBtnAfter === refreshThreadBtnBefore, true, '即使主楼标题更新，刷新本帖按钮也必须严格 === 同一 DOM 实例');
    assert.match(pageEl.querySelector('.ag-cl-op-title').textContent, /v2-updated-title/, '主楼标题应原地无损更新');
    assert.equal(commentsListHost.classList.contains('is-syncing-subtle'), false);
    assert.equal(refreshThreadBtnBefore.getAttribute('data-refresh-state'), 'spinning', '极速返回在 <520ms 内仍保持旋转');

    await sleep(530);
    assert.equal(refreshThreadBtnBefore.getAttribute('data-refresh-state'), 'done', '刷新本帖转满 >=520ms 整圈后应呈现对勾微反馈');
    await sleep(430);
    assert.equal(refreshThreadBtnBefore.getAttribute('data-refresh-state'), 'idle', '对勾微反馈结束后复位至 idle');

    setReducedMotion(true);
    forceThread304 = true;
    refreshThreadBtnBefore.click();
    assert.equal(refreshThreadBtnBefore.classList.contains('is-refreshing'), false, 'prefers-reduced-motion 下不播放旋转动画');
    await sleep(25);
    assert.equal(refreshThreadBtnBefore.getAttribute('data-refresh-state'), 'done');
    await sleep(430);
    assert.equal(refreshThreadBtnBefore.getAttribute('data-refresh-state'), 'idle');
  } finally {
    ctrl.destroy();
  }
});

test('W39-A5-2 T2: compact-right-pane 配额刷新按钮与进度条保持同一 DOM 引用、>=520ms 整圈旋转 + 对勾微反馈，且不先归零跳闪', async () => {
  const cpSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  assert.match(cpSrc, /ag-cp-spin\s+540ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/, '精简右栏刷新图标必须使用 >=520ms 的 cubic-bezier(0.22, 1, 0.36, 1) 整圈旋转');
  assert.match(cpSrc, /const OVERVIEW_MODE_TOGGLE_ID = 'ag-overview-mode-toggle-btn';/);

  const env = createSyntheticDomEnv();
  const { doc, win } = env;

  const overviewPanel = doc.createElement('div');
  overviewPanel.setAttribute('data-testid', 'overview-panel');
  const scrollBox = doc.createElement('div');
  scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
  overviewPanel.appendChild(scrollBox);
  doc.body.appendChild(overviewPanel);

  let refreshTriggered = 0;
  const ctrl = compactMod.createCompactRightPaneController({
    document: doc,
    window: win,
    onRefreshQuota: () => { refreshTriggered += 1; }
  });

  try {
    const makeCtxModel = (used) => compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: used, budget: 512000, model: 'Gemini 4 Neon' }
    });

    const now = Date.now();
    const qInitial = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN',
      accountEmail: 'elvis2006@gmail.com',
      quotaView: {
        syncState: 'ok',
        fetchedAtMs: now - 30000,
        planTierName: 'PRO',
        activePool: {
          key: 'gemini',
          title: 'Gemini',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.72, resetAtMs: now + 7200000 },
            { windowKey: 'weekly', remainingFraction: 0.85, resetAtMs: now + 86400000 * 4 }
          ]
        }
      },
      nowMs: now
    });

    ctrl.render(makeCtxModel(210000), qInitial);

    const refreshBtnBefore = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    const bar5hBefore = doc.querySelector('[data-testid="ag-compact-quota-bar-5h"]');
    const fills5hBefore = bar5hBefore.querySelectorAll('.ag-cp-q-cell-fill');
    assert.ok(refreshBtnBefore && bar5hBefore);
    assert.equal(fills5hBefore.length, 10);
    const width7Before = fills5hBefore[7].style.width;
    assert.equal(width7Before, '20%');

    refreshBtnBefore.click();
    assert.equal(refreshTriggered, 1);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning');

    const qTransientRefreshingEmpty = {
      ...compactMod.buildCompactQuotaModel({
        lang: 'zh-CN',
        accountEmail: 'elvis2006@gmail.com',
        quotaView: { syncState: 'loading', pools: [] },
        nowMs: now
      }),
      refreshing: true
    };
    ctrl.render(makeCtxModel(212000), qTransientRefreshingEmpty, { force: true });

    const refreshBtnDuring = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    const fills5hDuring = doc.querySelector('[data-testid="ag-compact-quota-bar-5h"]').querySelectorAll('.ag-cp-q-cell-fill');
    const qListEl = doc.querySelector('.ag-cp-q-list');
    assert.equal(refreshBtnDuring === refreshBtnBefore, true, '刷新中即便 force 重绘，配额刷新按钮也必须严格 === 同一 DOM 引用');
    assert.equal(fills5hDuring[7] === fills5hBefore[7], true, '配额条分段节点必须原地保活 === 同一 DOM 引用');
    assert.equal(fills5hDuring[7].style.width, '20%', '刷新在途期间配额条必须保持原宽度，绝不先归零跳闪');
    assert.equal(qListEl.classList.contains('is-syncing-subtle'), true, '刷新期间配额列表应挂载 .is-syncing-subtle');

    await sleep(15);
    const qUpdated = {
      ...compactMod.buildCompactQuotaModel({
        lang: 'zh-CN',
        accountEmail: 'elvis2006@gmail.com',
        quotaView: {
          syncState: 'ok',
          fetchedAtMs: now,
          planTierName: 'PRO',
          activePool: {
            key: 'gemini',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.54, resetAtMs: now + 7100000 },
              { windowKey: 'weekly', remainingFraction: 0.80, resetAtMs: now + 86400000 * 4 }
            ]
          }
        },
        nowMs: now
      }),
      refreshing: false
    };
    ctrl.render(makeCtxModel(214000), qUpdated, { force: true });

    const refreshBtnAfter = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    const fills5hAfter = doc.querySelector('[data-testid="ag-compact-quota-bar-5h"]').querySelectorAll('.ag-cp-q-cell-fill');
    assert.equal(refreshBtnAfter === refreshBtnBefore, true, '刷新完成后配额刷新按钮仍严格 === 同一 DOM 引用');
    assert.equal(fills5hAfter[5] === fills5hBefore[5], true, '进度条单元原地平滑过渡到新百分比，不重建节点');
    assert.equal(fills5hAfter[5].style.width, '40%');
    assert.equal(fills5hAfter[7].style.width, '0%');
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning', '极速返回后 <520ms 内仍保持整圈旋转态不闪断');

    await sleep(480);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning', '约 495ms 时仍在跑满 >=520ms 整圈');

    await sleep(75);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'done', '满 >=520ms 后应呈现完成态对勾微反馈');
    assert.equal(refreshBtnBefore.classList.contains('is-refresh-done'), true);

    await sleep(430);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'idle', '约 400ms 后完成态微反馈自动复位');
  } finally {
    ctrl.dispose();
    assert.equal(ctrl.getListenerStats().timerCount, 0);
  }
});

test('W39-A5-2 T3: sidebar-account 左下角浮层 #ag-sa-act-refresh 刷新时账号卡与配额环原地稳定不销毁、>=520ms 整圈旋转 + 配额平滑插值 + 对勾微反馈', async () => {
  const env = createSyntheticDomEnv();
  const { doc, win } = env;

  const prevWin = global.window;
  const prevDoc = global.document;
  const prevGcs = global.getComputedStyle;
  const prevMO = global.MutationObserver;
  const prevRedesign = globalThis.AGPlanPageRedesign;
  global.window = win;
  global.document = doc;
  global.getComputedStyle = win.getComputedStyle;
  global.MutationObserver = win.MutationObserver;
  globalThis.AGPlanPageRedesign = planPageRedesign;

  const leftSidebar = doc.createElement('aside');
  leftSidebar.setAttribute('data-testid', 'left-sidebar');
  const nativeSettingsBtn = doc.createElement('button');
  nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
  leftSidebar.appendChild(nativeSettingsBtn);
  doc.body.appendChild(leftSidebar);

  let pct5h = 0.76;
  let pctWeek = 0.88;
  let transientEmpty = false;

  const buildAccountState = () => ({
    lang: 'zh-CN',
    hideEmail: false,
    busy: false,
    accounts: [
      {
        accountId: 'acc-1',
        accountScopeKey: 'scope-acc-1',
        email: 'elvis@example.com',
        name: 'Elvis Main',
        tierCode: 'PRO',
        planLabel: 'PRO',
        isActive: true,
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: Date.now(),
        quotaSnapshot: transientEmpty ? { pools: [] } : {
          fetchedAtMs: Date.now(),
          pools: [{
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: pct5h, countdownText: '3h 20m' },
              { windowKey: 'weekly', remainingFraction: pctWeek, countdownText: '4d 12h' }
            ]
          }]
        }
      },
      {
        accountId: 'acc-2',
        accountScopeKey: 'scope-acc-2',
        email: 'backup@example.com',
        name: 'Backup Ultra',
        tierCode: 'ULTRA',
        planLabel: 'ULTRA',
        isActive: false,
        hasRefreshToken: true,
        quotaSnapshot: {
          fetchedAtMs: Date.now(),
          pools: [{
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            buckets: [{ windowKey: '5h', remainingFraction: 0.95 }]
          }]
        }
      }
    ],
    quotaView: transientEmpty ? { syncState: 'loading', accountScopeKey: 'scope-acc-1', email: 'elvis@example.com', pools: [] } : {
      syncState: 'ok',
      identityVerified: true,
      accountScopeKey: 'scope-acc-1',
      email: 'elvis@example.com',
      fetchedAtMs: Date.now(),
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: pct5h, countdownText: '3h 20m' },
          { windowKey: 'weekly', remainingFraction: pctWeek, countdownText: '4d 12h' }
        ]
      }]
    }
  });

  let refreshHold = null;
  const ctrl = sidebarAccountMod.createSidebarAccountController({
    t: (k) => k,
    getState: buildAccountState,
    onRefreshActive: async () => {
      if (refreshHold) await refreshHold.promise;
      pct5h = 0.52;
      pctWeek = 0.70;
      transientEmpty = false;
      return { ok: true };
    }
  });

  try {
    ctrl.start();
    ctrl.openMenu();
    ctrl.render(true);

    const sr = ctrl.getShadowRoot();
    const popSr = ctrl.getPopoverShadowRoot() || sr;

    const refreshBtnBefore = popSr.getElementById('ag-sa-act-refresh');
    const optRowsBefore = popSr.querySelectorAll('.sa-opt-row');
    const activeFillBefore = optRowsBefore[0].querySelector('.sa-opt-fill');
    const arc5hBefore = sr.getElementById('ag-sa-quota-5h-fill');
    const arcWeekBefore = sr.getElementById('ag-sa-quota-week-fill');

    assert.ok(refreshBtnBefore && activeFillBefore && arc5hBefore && arcWeekBefore);
    assert.equal(optRowsBefore.length, 2);
    assert.equal(activeFillBefore.style.width, '76%');
    assert.equal(arc5hBefore.getAttribute('stroke-dasharray'), '76.0 100');

    refreshHold = {};
    refreshHold.promise = new Promise((resolve) => { refreshHold.resolve = resolve; });
    transientEmpty = true;

    refreshBtnBefore.click();
    ctrl.render(true);
    await sleep(15);

    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning');
    assert.equal(arc5hBefore.getAttribute('stroke-dasharray'), '76.0 100', '刷新在途瞬时空快照期间配额环保持原弧度不归零闪跳');
    assert.equal(popSr.getElementById('ag-sa-list').classList.contains('is-syncing-subtle'), true);

    const holdRef = refreshHold;
    refreshHold = null;
    holdRef.resolve();
    await sleep(25);

    const refreshBtnAfter = popSr.getElementById('ag-sa-act-refresh');
    const optRowsAfter = popSr.querySelectorAll('.sa-opt-row');
    const activeFillAfter = optRowsAfter[0].querySelector('.sa-opt-fill');
    const arc5hAfter = sr.getElementById('ag-sa-quota-5h-fill');

    assert.equal(refreshBtnAfter === refreshBtnBefore, true, '#ag-sa-act-refresh 刷新前后必须严格 === 同一 DOM 节点');
    assert.equal(optRowsAfter[0] === optRowsBefore[0], true, '浮层账号卡行必须原地复用不销毁重建');
    assert.equal(optRowsAfter[1] === optRowsBefore[1], true, '其余账号卡行也必须原地稳定不闪白');
    assert.equal(activeFillAfter === activeFillBefore, true, '账号卡配额进度条节点保持同一实例平滑插值');
    assert.equal(activeFillAfter.style.width, '52%');
    assert.equal(arc5hAfter === arc5hBefore, true, '配额环圆弧保持同一 SVG path 节点平滑插值');
    assert.equal(arc5hAfter.getAttribute('stroke-dasharray'), '52.0 100');
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning', '极速返回在 <520ms 内继续跑满整圈旋转');

    await sleep(480);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning');

    await sleep(75);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'done', '跑满 >=520ms 整圈后呈现对勾微反馈');
    assert.equal(refreshBtnBefore.classList.contains('is-refresh-done'), true);

    await sleep(430);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'idle', '对勾微反馈约 400ms 后复位');
  } finally {
    ctrl.dispose();
    global.window = prevWin;
    global.document = prevDoc;
    global.getComputedStyle = prevGcs;
    global.MutationObserver = prevMO;
    if (prevRedesign === undefined) delete globalThis.AGPlanPageRedesign;
    else globalThis.AGPlanPageRedesign = prevRedesign;
  }
});

test('W39-A5-2 T4: session-storage-ui 存储清理中心平滑重扫不清空列表、按钮同一实例 >=520ms 整圈 + 对勾反馈、搜索 IME 保护与 80ms 防抖、最小化检测及移除静态 will-change', async () => {
  const css = storageUiMod.buildSessionStorageCss();
  const badgeRuleMatch = css.match(/span\[data-ag-session-storage-badge="true"\]\s*\{([^}]*)\}/);
  assert.ok(badgeRuleMatch, '应包含侧栏常驻存储微标规则');
  assert.doesNotMatch(badgeRuleMatch[1], /will-change\s*:\s*transform/i, '常驻侧栏存储微标不得包含静态 will-change: transform');

  const searchFocusMatch = css.match(/\.ag-scc-search-input:focus,\s*\.ag-scc-search-input:focus-visible\s*\{([^}]*)\}/);
  assert.ok(searchFocusMatch);
  assert.match(searchFocusMatch[1], /outline:\s*none/);
  assert.match(searchFocusMatch[1], /box-shadow:\s*none/);

  const env = createSyntheticDomEnv();
  const { doc, win } = env;

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const row1 = doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-alpha');
  row1.setAttribute('aria-selected', 'true');
  const row1Span = doc.createElement('span');
  row1Span.className = 'truncate';
  row1Span.textContent = '性能优化架构讨论';
  row1.appendChild(row1Span);
  sidebar.appendChild(row1);
  doc.body.appendChild(sidebar);

  const MB = 1024 * 1024;
  let alphaTempBytes = 12 * MB;
  let fetchDeferred = null;

  const makeSnapshot = () => ({
    sessions: [
      {
        conversationId: 'sess-alpha',
        title: '性能优化架构讨论',
        totalBytes: 20 * MB + alphaTempBytes,
        transcriptBytes: 6 * MB,
        mediaBytes: 10 * MB,
        tempSystemBytes: alphaTempBytes,
        artifactOtherBytes: 4 * MB,
        reclaimableBytes: alphaTempBytes,
        fileCount: 24
      },
      {
        conversationId: 'sess-beta',
        title: '前端动画防抖实验',
        totalBytes: 9 * MB,
        transcriptBytes: 4 * MB,
        mediaBytes: 2 * MB,
        tempSystemBytes: 2 * MB,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 2 * MB,
        fileCount: 11
      }
    ]
  });

  const ctrl = storageUiMod.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    initialSnapshot: makeSnapshot(),
    fetchStorageStats: async () => {
      if (fetchDeferred) await fetchDeferred.promise;
      return makeSnapshot();
    }
  });

  try {
    ctrl.start();
    await sleep(15);

    ctrl.openCleanupCenter({ refreshOnOpen: false });
    const modal = doc.getElementById('ag-storage-cleanup-modal');
    const listContainer = doc.getElementById('ag-scc-session-list');
    const refreshBtnBefore = doc.getElementById('ag-scc-refresh-btn');
    assert.ok(modal && listContainer && refreshBtnBefore, '存储清理中心应挂载重新扫描按钮 #ag-scc-refresh-btn');

    const rowsBefore = listContainer.querySelectorAll('.ag-scc-row');
    assert.equal(rowsBefore.length, 2);
    const alphaRowBefore = rowsBefore[0];
    const betaRowBefore = rowsBefore[1];
    const alphaSegBefore = alphaRowBefore.querySelector('.ag-st-seg-part[data-cat="temp"]');
    assert.ok(alphaSegBefore);

    fetchDeferred = {};
    fetchDeferred.promise = new Promise((resolve) => { fetchDeferred.resolve = resolve; });
    alphaTempBytes = 18 * MB;

    refreshBtnBefore.click();
    await sleep(20);

    assert.equal(listContainer.querySelectorAll('.ag-scc-row').length, 2, '重新扫描在途期间不得清空现有会话条目列表');
    assert.equal(listContainer.classList.contains('is-syncing-subtle'), true, '重新扫描在途期间列表应挂载 .is-syncing-subtle 微光更新');
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning');

    const pendingRef = fetchDeferred;
    fetchDeferred = null;
    pendingRef.resolve();
    await sleep(25);

    const refreshBtnAfter = doc.getElementById('ag-scc-refresh-btn');
    const rowsAfter = listContainer.querySelectorAll('.ag-scc-row');
    assert.equal(refreshBtnAfter === refreshBtnBefore, true, '重新扫描按钮前后必须严格 === 同一 DOM 实例');
    assert.equal(rowsAfter[0] === alphaRowBefore, true, '会话行节点必须原地复用 === 同一 DOM 实例，不先清空抽搐');
    assert.equal(rowsAfter[1] === betaRowBefore, true);
    assert.equal(rowsAfter[0].querySelector('.ag-st-seg-part[data-cat="temp"]') === alphaSegBefore, true, '分段进度条节点原地平滑更新宽度');
    assert.match(rowsAfter[0].querySelector('.ag-scc-row-size').textContent, /38\.0 MB/);
    assert.equal(listContainer.classList.contains('is-syncing-subtle'), false);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning', '极速返回后 <520ms 内仍保持整圈旋转');

    await sleep(480);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'spinning');

    await sleep(75);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'done', '满 >=520ms 整圈后呈现对勾微反馈');
    assert.equal(refreshBtnBefore.classList.contains('is-refresh-done'), true);

    await sleep(430);
    assert.equal(refreshBtnBefore.getAttribute('data-refresh-state'), 'idle', '约 400ms 后对勾微反馈自动复位');

    const searchInput = doc.getElementById('ag-scc-search-input');
    assert.ok(searchInput);

    searchInput.dispatchEvent({ type: 'compositionstart', bubbles: true });
    searchInput.value = 'qian';
    searchInput.dispatchEvent({ type: 'input', isComposing: true, inputType: 'insertCompositionText', bubbles: true });
    assert.equal(listContainer.querySelectorAll('.ag-scc-row').length, 2, 'IME 拼音组词 isComposing 期间严禁提前过滤列表');

    searchInput.value = 'qianduan';
    searchInput.dispatchEvent({ type: 'input', keyCode: 229, which: 229, bubbles: true });
    assert.equal(listContainer.querySelectorAll('.ag-scc-row').length, 2, 'keyCode === 229 组词事件期间严禁过滤重绘');

    searchInput.value = '前端';
    searchInput.dispatchEvent({ type: 'compositionend', bubbles: true });
    assert.deepEqual(
      listContainer.querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')),
      ['sess-beta'],
      'compositionend 选词落定后应立即过滤到匹配会话'
    );

    searchInput.value = '';
    searchInput.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(listContainer.querySelectorAll('.ag-scc-row').length, 2);

    searchInput.value = '性能';
    searchInput.dispatchEvent({ type: 'input', bubbles: true });
    assert.deepEqual(
      listContainer.querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')),
      ['sess-alpha']
    );

    searchInput.value = '前端';
    searchInput.dispatchEvent({ type: 'input', bubbles: true });
    assert.deepEqual(
      listContainer.querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')),
      ['sess-alpha'],
      '80ms 防抖窗口内连续高频击键不应立即重复重排 DOM'
    );

    await sleep(105);
    assert.deepEqual(
      listContainer.querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')),
      ['sess-beta'],
      '80ms 防抖窗口到期后应精确冲刷最新搜索结果'
    );

    win.screenX = -32000;
    win.screenY = -32000;
    const row2 = doc.createElement('div');
    row2.setAttribute('data-testid', 'conversation-row-sidebar');
    row2.setAttribute('data-cascade-id', 'sess-beta');
    sidebar.appendChild(row2);
    assert.equal(ctrl.getStats().dirtyWhileHidden, true, '窗口最小化 screenX/screenY <= -30000 时应识别为隐藏态并延后 DOM 同步');
    assert.equal(row2.querySelector('span[data-ag-session-storage-badge="true"]'), null);

    win.screenX = 60;
    win.screenY = 60;
    win.dispatchEvent({ type: 'focus' });
    assert.equal(ctrl.getStats().dirtyWhileHidden, false, '窗口从最小化恢复聚焦后应立即冲刷脏标记并补齐徽章');
    assert.equal(row2.querySelector('span[data-ag-session-storage-badge="true"]')?.textContent, '9M');
  } finally {
    ctrl.dispose();
  }
});
