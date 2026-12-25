'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const morphToolbarMod = require(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'));
const orbPosMod = require(path.join(ROOT, 'src', 'renderer', 'orb-positioning.js'));
const typingFxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));
const composerDraftsMod = require(path.join(ROOT, 'src', 'renderer', 'composer-drafts.js'));

function splitTopLevelSelectors(raw) {
  const out = [];
  let cur = '';
  let bDepth = 0;
  let pDepth = 0;
  const s = String(raw || '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '[') bDepth += 1;
    else if (ch === ']') bDepth = Math.max(0, bDepth - 1);
    else if (ch === '(') pDepth += 1;
    else if (ch === ')') pDepth = Math.max(0, pDepth - 1);
    if (ch === ',' && bDepth === 0 && pDepth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function matchSimpleToken(el, rawToken) {
  if (!el || el.nodeType !== 1) return false;
  let rest = String(rawToken || '').trim();
  if (!rest) return false;
  if (rest === '*') return true;
  if (rest === ':popover-open') return Boolean(el._popoverOpen);

  const negs = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    negs.push(inner);
    return '';
  });
  for (const neg of negs) {
    if (matchSimpleToken(el, neg)) return false;
  }

  if (rest.includes(':popover-open')) {
    if (!el._popoverOpen) return false;
    rest = rest.replace(/:popover-open/g, '');
  }

  const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)["']?([^"'\]]*?)["']?(?:\s+i)?)?\]/g;
  const attrs = [];
  rest = rest.replace(attrRe, (_, name, op, val) => {
    attrs.push({ name: name.trim(), op: op || '', val: val !== undefined ? val : '', ci: /\s+i\]$/i.test(_) });
    return '';
  });

  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  const reqId = idMatch ? idMatch[1] : '';
  rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');

  const reqClasses = [];
  rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    reqClasses.push(cls);
    return '';
  });

  const reqTag = rest.trim().toUpperCase();
  if (reqTag && reqTag !== '*' && el.tagName !== reqTag) return false;
  if (reqId && el.id !== reqId) return false;
  for (const cls of reqClasses) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const a of attrs) {
    const actual = el.getAttribute(a.name);
    if (!a.op) {
      if (actual === null) return false;
    } else {
      if (actual === null) return false;
      const lhs = a.ci ? String(actual).toLowerCase() : String(actual);
      const rhs = a.ci ? String(a.val).toLowerCase() : String(a.val);
      if (a.op === '=' && lhs !== rhs) return false;
      if (a.op === '*=' && !lhs.includes(rhs)) return false;
      if (a.op === '^=' && !lhs.startsWith(rhs)) return false;
      if (a.op === '$=' && !lhs.endsWith(rhs)) return false;
    }
  }
  return true;
}

function matchSelectorGroup(el, rawGroup) {
  const cleaned = String(rawGroup || '').replace(/^:scope\s*>\s*/, '').trim();
  if (!cleaned) return false;
  const parts = cleaned.split(/\s+/).filter((p) => p && p !== '>');
  if (parts.length === 0) return false;
  if (!matchSimpleToken(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let hit = false;
    while (cur) {
      if (matchSimpleToken(cur, parts[i])) {
        hit = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!hit) return false;
  }
  return true;
}

function matchSelectorList(el, selector) {
  const groups = splitTopLevelSelectors(selector);
  for (let i = 0; i < groups.length; i += 1) {
    if (matchSelectorGroup(el, groups[i])) return true;
  }
  return false;
}

function createR35DomHarness(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = new Map();
  const activeTimers = new Map();
  const activeIntervals = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  const activeIntersectionObservers = new Set();
  let nextRafId = 1;
  let nextTimerId = 1;
  let nowValue = Number(opts.now ?? 10000);
  let rectReads = 0;

  function listenerKey(type, capture) {
    const cap = typeof capture === 'boolean' ? capture : Boolean(capture && capture.capture);
    return `${type}:${cap}`;
  }

  function addListener(store, type, fn, capture) {
    if (typeof fn !== 'function') return;
    const key = listenerKey(type, capture);
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = listenerKey(type, capture);
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function countListeners(store, type) {
    if (!type) {
      let sum = 0;
      for (const s of store.values()) sum += s.size;
      return sum;
    }
    return (store.get(`${type}:true`)?.size || 0) + (store.get(`${type}:false`)?.size || 0);
  }

  function createStyleProxy() {
    const map = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) {
        map.set(String(k), String(v ?? ''));
      },
      removeProperty(k) {
        map.delete(String(k));
      },
      getPropertyValue(k) {
        return map.get(String(k)) || '';
      }
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'string') {
          const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          return map.get(prop) ?? map.get(kebab) ?? '';
        }
        return undefined;
      },
      set(target, prop, val) {
        if (prop === 'cssText') {
          target.cssText = String(val ?? '');
          return true;
        }
        if (typeof prop === 'string') {
          const str = String(val ?? '');
          const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          if (str === '') {
            map.delete(prop);
            map.delete(kebab);
          } else {
            map.set(prop, str);
            map.set(kebab, str);
          }
          return true;
        }
        target[prop] = val;
        return true;
      }
    });
  }

  class MockShadowRoot {
    constructor(host, ownerDoc) {
      this.nodeType = 11;
      this.host = host;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.childNodes = [];
      this.activeElement = null;
    }
    get isConnected() {
      return Boolean(this.host && this.host.isConnected);
    }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentNode && typeof ch.parentNode.removeChild === 'function') {
        ch.parentNode.removeChild(ch);
      }
      ch.parentNode = this;
      ch.parentElement = null;
      ch._rootContainer = this;
      this.childNodes.push(ch);
      if (ch.nodeType === 1) this.children.push(ch);
      return ch;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    removeChild(ch) {
      this.childNodes = this.childNodes.filter((x) => x !== ch);
      this.children = this.children.filter((x) => x !== ch);
      ch.parentNode = null;
      ch._rootContainer = null;
      return ch;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (container) => {
        for (const ch of (container.children || [])) {
          if (matchSelectorList(ch, sel)) out.push(ch);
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
      return this.querySelector(`#${id}`);
    }
  }

  function makeElement(tagName, ownerDoc) {
    const tag = String(tagName || 'div').toUpperCase();
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const style = createStyleProxy();
    let textVal = '';
    let rect = { left: 24, top: 24, width: 220, height: 36, right: 244, bottom: 60 };
    let tabIdx = tag === 'BUTTON' || tag === 'INPUT' ? 0 : -1;

    const dataset = new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const k = `data-${prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
        return attrs.has(k) ? attrs.get(k) : undefined;
      },
      set(_t, prop, val) {
        if (typeof prop === 'string') {
          const k = `data-${prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
          el.setAttribute(k, String(val ?? ''));
        }
        return true;
      }
    });

    const el = {
      nodeType: 1,
      tagName: tag,
      nodeName: tag,
      ownerDocument: ownerDoc,
      parentNode: null,
      parentElement: null,
      _rootContainer: null,
      children: [],
      childNodes: [],
      shadowRoot: null,
      style,
      dataset,
      hidden: false,
      disabled: false,
      multiple: false,
      checked: false,
      indeterminate: false,
      value: '',
      title: '',
      files: null,
      get type() { return attrs.get('type') || ''; },
      set type(v) {
        const s = String(v ?? '');
        if (s) attrs.set('type', s);
        else attrs.delete('type');
      },
      width: 300,
      height: 120,
      offsetWidth: 96,
      offsetHeight: 44,
      scrollTop: 0,
      scrollLeft: 0,
      _popoverOpen: false,
      _popoverShowCount: 0,
      _popoverHideCount: 0,
      open: false,
      get tabIndex() { return tabIdx; },
      set tabIndex(v) { tabIdx = Number(v); },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
        if (classes.size > 0) attrs.set('class', Array.from(classes).join(' '));
        else attrs.delete('class');
      },
      classList: {
        add(...cs) {
          for (const c of cs) if (c) classes.add(String(c));
          if (classes.size > 0) attrs.set('class', Array.from(classes).join(' '));
        },
        remove(...cs) {
          for (const c of cs) classes.delete(String(c));
          if (classes.size > 0) attrs.set('class', Array.from(classes).join(' '));
          else attrs.delete('class');
        },
        contains(c) { return classes.has(String(c)); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(String(c)) : Boolean(force);
          if (next) this.add(c);
          else this.remove(c);
          return next;
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
          if (cur.nodeType === 11 && cur.host) {
            cur = cur.host;
            continue;
          }
          cur = cur.parentElement || cur.parentNode || cur._rootContainer || null;
        }
        return false;
      },
      get firstElementChild() {
        return el.children[0] || null;
      },
      get textContent() {
        if (el.childNodes.length > 0) {
          return el.childNodes.map((n) => n.textContent || '').join('');
        }
        return textVal;
      },
      set textContent(v) {
        const next = v === null || v === undefined ? '' : String(v);
        for (const ch of el.childNodes) {
          ch.parentNode = null;
          ch.parentElement = null;
        }
        el.children = [];
        el.childNodes = [];
        textVal = next;
      },
      get innerText() { return el.textContent; },
      set innerText(v) { el.textContent = v; },
      setAttribute(name, val) {
        const k = String(name);
        const v = String(val ?? '');
        attrs.set(k, v);
        if (k === 'class') {
          classes.clear();
          for (const c of v.split(/\s+/).filter(Boolean)) classes.add(c);
        } else if (k === 'tabindex') {
          tabIdx = Number(v);
        } else if (k === 'open' && tag === 'DIALOG') {
          el.open = true;
        }
      },
      getAttribute(name) {
        const k = String(name);
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(name) {
        return attrs.has(String(name));
      },
      removeAttribute(name) {
        const k = String(name);
        attrs.delete(k);
        if (k === 'class') classes.clear();
        if (k === 'open' && tag === 'DIALOG') el.open = false;
      },
      attachShadow() {
        if (!el.shadowRoot) {
          el.shadowRoot = new MockShadowRoot(el, ownerDoc);
        }
        return el.shadowRoot;
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (typeof ch === 'string') {
          const tn = ownerDoc.createTextNode(ch);
          return el.appendChild(tn);
        }
        if (ch.parentNode && typeof ch.parentNode.removeChild === 'function') {
          ch.parentNode.removeChild(ch);
        }
        ch.parentNode = el;
        ch.parentElement = el;
        el.childNodes.push(ch);
        if (ch.nodeType === 1) el.children.push(ch);
        return ch;
      },
      append(...items) {
        for (const it of items) {
          if (typeof it === 'string') el.appendChild(ownerDoc.createTextNode(it));
          else if (it) el.appendChild(it);
        }
      },
      removeChild(ch) {
        el.childNodes = el.childNodes.filter((x) => x !== ch);
        el.children = el.children.filter((x) => x !== ch);
        ch.parentNode = null;
        ch.parentElement = null;
        return ch;
      },
      remove() {
        if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
          el.parentNode.removeChild(el);
        }
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement || cur.parentNode || null;
        }
        return false;
      },
      getRootNode() {
        let cur = el;
        while (cur.parentElement || cur.parentNode) {
          cur = cur.parentElement || cur.parentNode;
        }
        return cur.nodeType === 11 ? cur : ownerDoc;
      },
      matches(sel) {
        return matchSelectorList(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelectorList(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of (n.children || [])) {
            if (matchSelectorList(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      setRect(nextRect) {
        const l = Number(nextRect.left ?? 0);
        const t = Number(nextRect.top ?? 0);
        const w = Number(nextRect.width ?? 0);
        const h = Number(nextRect.height ?? 0);
        rect = { left: l, top: t, width: w, height: h, right: l + w, bottom: t + h };
      },
      getBoundingClientRect() {
        rectReads += 1;
        return { ...rect };
      },
      getClientRects() {
        return [{ ...rect }];
      },
      focus() {
        const rn = el.getRootNode();
        if (rn && rn.nodeType === 11) {
          rn.activeElement = el;
          ownerDoc.activeElement = rn.host;
        } else {
          ownerDoc.activeElement = el;
        }
      },
      blur() {
        if (ownerDoc.activeElement === el) ownerDoc.activeElement = ownerDoc.body;
      },
      showPopover() {
        el._popoverOpen = true;
        el._popoverShowCount += 1;
      },
      hidePopover() {
        el._popoverOpen = false;
        el._popoverHideCount += 1;
      },
      showModal() {
        el.open = true;
        el.setAttribute('open', '');
      },
      close() {
        if (!el.open && !el.hasAttribute('open')) return;
        el.open = false;
        el.removeAttribute('open');
        el.dispatchEvent({ type: 'close', bubbles: false });
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        const grad = { addColorStop() {} };
        const ctxTarget = {
          globalAlpha: 1,
          globalCompositeOperation: 'source-over',
          fillStyle: '#000',
          strokeStyle: '#000',
          lineWidth: 1,
          lineCap: 'butt',
          lineJoin: 'miter',
          shadowBlur: 0,
          shadowColor: 'transparent',
          filter: 'none',
          createLinearGradient: () => grad,
          createRadialGradient: () => grad,
          measureText: (s) => ({ width: String(s || '').length * 8 })
        };
        return new Proxy(ctxTarget, {
          get(target, prop) {
            if (prop in target) return target[prop];
            return () => {};
          },
          set(target, prop, val) {
            target[prop] = val;
            return true;
          }
        });
      },
      addEventListener(type, fn, capture) { addListener(listeners, type, fn, capture); },
      removeEventListener(type, fn, capture) { removeListener(listeners, type, fn, capture); },
      dispatchEvent(rawEv) {
        const ev = typeof rawEv === 'object' && rawEv ? rawEv : { type: String(rawEv) };
        if (!ev.target) ev.target = el;
        if (ev.isTrusted === undefined) ev.isTrusted = true;
        let stopped = false;
        let immediateStopped = false;
        ev.defaultPrevented = Boolean(ev.defaultPrevented);
        ev.preventDefault = function () { this.defaultPrevented = true; };
        ev.stopPropagation = function () { stopped = true; this.propagationStopped = true; };
        ev.stopImmediatePropagation = function () { stopped = true; immediateStopped = true; this.propagationStopped = true; };

        const chain = [];
        let cur = el;
        while (cur) {
          chain.push(cur);
          if (cur.parentElement) cur = cur.parentElement;
          else if (cur.parentNode && cur.parentNode.nodeType === 11) cur = cur.parentNode;
          else break;
        }
        const inDocument = el.isConnected && chain[chain.length - 1]?.nodeType !== 11;

        if (inDocument) {
          for (const fn of Array.from(docListeners.get(`${ev.type}:true`) || [])) {
            fn(ev);
            if (immediateStopped) break;
          }
        }
        for (let i = chain.length - 1; i >= 1 && !stopped; i -= 1) {
          const anc = chain[i];
          const ls = anc._listeners;
          if (ls) {
            for (const fn of Array.from(ls.get(`${ev.type}:true`) || [])) {
              fn(ev);
              if (immediateStopped) break;
            }
          }
        }
        if (!stopped) {
          for (const fn of Array.from(listeners.get(`${ev.type}:true`) || [])) {
            fn(ev);
            if (immediateStopped) break;
          }
        }
        if (!stopped) {
          for (const fn of Array.from(listeners.get(`${ev.type}:false`) || [])) {
            fn(ev);
            if (immediateStopped) break;
          }
        }
        if (ev.bubbles && !stopped) {
          for (let i = 1; i < chain.length && !stopped; i += 1) {
            const anc = chain[i];
            const ls = anc._listeners;
            if (ls) {
              for (const fn of Array.from(ls.get(`${ev.type}:false`) || [])) {
                fn(ev);
                if (immediateStopped) break;
              }
            }
          }
          if (!stopped && inDocument) {
            for (const fn of Array.from(docListeners.get(`${ev.type}:false`) || [])) {
              fn(ev);
              if (immediateStopped) break;
            }
          }
        }
        return !ev.defaultPrevented;
      },
      click() {
        el.dispatchEvent({ type: 'click', bubbles: true, isTrusted: true });
      },
      _listeners: listeners
    };
    return el;
  }

  class TrackedMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.observing = false;
      this.targets = [];
    }
    observe(target, config) {
      this.observing = true;
      this.targets.push({ target, config });
      activeMutationObservers.add(this);
    }
    disconnect() {
      this.observing = false;
      this.targets = [];
      activeMutationObservers.delete(this);
    }
    trigger(records) {
      if (this.observing) this._cb(records, this);
    }
  }

  class TrackedResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.observing = false;
    }
    observe() {
      this.observing = true;
      activeResizeObservers.add(this);
    }
    disconnect() {
      this.observing = false;
      activeResizeObservers.delete(this);
    }
  }

  class TrackedIntersectionObserver {
    constructor(cb) {
      this._cb = cb;
      this.observing = false;
    }
    observe(target) {
      this.observing = true;
      activeIntersectionObservers.add(this);
      this._target = target;
    }
    disconnect() {
      this.observing = false;
      activeIntersectionObservers.delete(this);
    }
  }

  class MockEvent {
    constructor(type, init = {}) {
      this.type = String(type);
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.isTrusted = init.isTrusted !== undefined ? Boolean(init.isTrusted) : true;
    }
  }

  class MockBlob {
    constructor(parts = [], options = {}) {
      const chunks = [];
      for (const p of parts) {
        if (p instanceof Uint8Array) chunks.push(Buffer.from(p));
        else if (p && p._buf instanceof Buffer) chunks.push(p._buf);
        else chunks.push(Buffer.from(String(p ?? '')));
      }
      this._buf = Buffer.concat(chunks);
      this.size = this._buf.byteLength;
      this.type = String(options.type || '');
    }
    async arrayBuffer() {
      return this._buf.buffer.slice(this._buf.byteOffset, this._buf.byteOffset + this._buf.byteLength);
    }
  }

  class MockFile extends MockBlob {
    constructor(parts, name, options = {}) {
      super(parts, options);
      this.name = String(name || '');
      this.lastModified = Number(options.lastModified || nowValue);
    }
  }

  class MockDataTransfer {
    constructor() {
      const files = [];
      this.files = files;
      this.items = {
        add(file) {
          files.push(file);
        }
      };
    }
  }

  const doc = {
    nodeType: 9,
    hidden: Boolean(opts.hidden),
    visibilityState: opts.hidden ? 'hidden' : 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement(tag) { return makeElement(tag, doc); },
    createElementNS(_ns, tag) { return makeElement(tag, doc); },
    createTextNode(txt) {
      return {
        nodeType: 3,
        nodeValue: String(txt ?? ''),
        parentNode: null,
        parentElement: null,
        get textContent() { return this.nodeValue; },
        set textContent(v) { this.nodeValue = String(v ?? ''); }
      };
    },
    getElementById(id) {
      if (doc.documentElement.id === id) return doc.documentElement;
      return doc.documentElement.querySelector(`#${id}`);
    },
    getElementsByClassName(cls) {
      return doc.documentElement.querySelectorAll(`.${cls}`);
    },
    querySelector(sel) {
      if (matchSelectorList(doc.documentElement, sel)) return doc.documentElement;
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      const out = [];
      if (matchSelectorList(doc.documentElement, sel)) out.push(doc.documentElement);
      out.push(...doc.documentElement.querySelectorAll(sel));
      return out;
    },
    getSelection() {
      return {
        rangeCount: 1,
        isCollapsed: true,
        anchorNode: doc.activeElement,
        focusNode: doc.activeElement,
        getRangeAt() {
          const targetRect = doc.activeElement?.getBoundingClientRect?.() || { left: 40, top: 40, width: 2, height: 18, right: 42, bottom: 58 };
          return {
            collapsed: true,
            startContainer: doc.activeElement,
            startOffset: 0,
            getBoundingClientRect: () => ({ left: targetRect.left + 12, top: targetRect.top + 8, width: 2, height: 18, right: targetRect.left + 14, bottom: targetRect.top + 26 }),
            getClientRects: () => [{ left: targetRect.left + 12, top: targetRect.top + 8, width: 2, height: 18, right: targetRect.left + 14, bottom: targetRect.top + 26 }],
            cloneRange() { return this; },
            selectNodeContents() {},
            setEnd() {},
            toString: () => ''
          };
        }
      };
    },
    execCommand() { return false; },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = { preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, ...rawEv };
      for (const fn of Array.from(docListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(docListeners.get(`${ev.type}:false`) || [])) fn(ev);
      return ev;
    }
  };

  doc.documentElement = makeElement('html', doc);
  doc.documentElement.clientWidth = opts.width ?? 1440;
  doc.documentElement.clientHeight = opts.height ?? 900;
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  doc.activeElement = doc.body;

  const storageData = new Map();
  const localStorage = {
    getItem(k) { return storageData.has(k) ? storageData.get(k) : null; },
    setItem(k, v) { storageData.set(String(k), String(v)); },
    removeItem(k) { storageData.delete(String(k)); }
  };

  const win = {
    document: doc,
    location: { pathname: opts.pathname || '/c/11111111-1111-4111-8111-111111111111', search: opts.search || '' },
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    innerWidth: opts.width ?? 1440,
    innerHeight: opts.height ?? 900,
    devicePixelRatio: 1,
    localStorage,
    Event: MockEvent,
    Blob: MockBlob,
    File: MockFile,
    DataTransfer: MockDataTransfer,
    MutationObserver: TrackedMutationObserver,
    ResizeObserver: TrackedResizeObserver,
    IntersectionObserver: TrackedIntersectionObserver,
    getSelection: () => doc.getSelection(),
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        position: el?.style?.position || 'static',
        fontSize: '14px',
        fontFamily: 'sans-serif',
        lineHeight: '20px',
        paddingTop: '6px',
        paddingRight: '8px',
        paddingBottom: '6px',
        paddingLeft: '8px',
        borderTopWidth: '1px',
        borderLeftWidth: '1px'
      };
    },
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      const id = nextTimerId++;
      activeTimers.set(id, { cb, delay });
      return id;
    },
    clearTimeout(id) {
      activeTimers.delete(id);
    },
    setInterval(cb, delay = 0) {
      const id = nextTimerId++;
      activeIntervals.set(id, { cb, delay });
      return { id, unref() {} };
    },
    clearInterval(handle) {
      const id = typeof handle === 'object' && handle ? handle.id : handle;
      activeIntervals.delete(id);
    },
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = { preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, ...rawEv };
      for (const fn of Array.from(winListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(winListeners.get(`${ev.type}:false`) || [])) fn(ev);
      return ev;
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    localStorage,
    MockFile,
    MockBlob,
    MockDataTransfer,
    MockEvent,
    rafQueue,
    activeTimers,
    activeMutationObservers,
    activeResizeObservers,
    activeIntersectionObservers,
    now: () => nowValue,
    advanceTime(ms) { nowValue += Number(ms || 0); return nowValue; },
    resetRectReads() { rectReads = 0; },
    getRectReads() { return rectReads; },
    countDocListeners: (type) => countListeners(docListeners, type),
    countWinListeners: (type) => countListeners(winListeners, type),
    flushRaf() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(nowValue);
      return entries.length;
    }
  };
}

test('R35-05 P0: flat 平铺模式 ttft 与 tok-speed 共用槽位严格互斥聚焦、清除内联 visibility 并平滑移交焦点，消除透明按钮黑洞', () => {
  const env = createR35DomHarness();
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialScopeKey: 'sess-r35-flat'
  });
  const rootEl = ctrl.mount(container);

  const btnPrimary = rootEl.querySelector('#ag-v2-mtb-slot-ring-primary');
  const btnSecondary = rootEl.querySelector('#ag-v2-mtb-slot-ring-secondary');
  const btnTtft = rootEl.querySelector('#ag-v2-mtb-tool-ttft');
  const btnSpeed = rootEl.querySelector('#ag-v2-mtb-tool-tok-speed');
  const btnAccount = rootEl.querySelector('#ag-v2-mtb-tool-account-switch');

  ctrl.render({
    scopeKey: 'sess-r35-flat',
    layoutMode: 'flat',
    phase: 'waiting',
    ttftElapsedSec: 3,
    quota5h: { remainingFraction: 0.8 },
    quota7d: { remainingFraction: 0.9 },
    contextUsed: 20000,
    contextBudget: 200000
  });

  assert.equal(rootEl.getAttribute('data-layout'), 'flat');
  assert.equal(rootEl.getAttribute('data-status-slot'), 'ttft');
  assert.equal(btnTtft.tabIndex, 0);
  assert.equal(btnTtft.getAttribute('tabindex'), '0');
  assert.equal(btnTtft.hasAttribute('aria-hidden'), false);
  assert.equal(btnTtft.style.visibility, 'visible');

  assert.equal(btnSpeed.tabIndex, -1);
  assert.equal(btnSpeed.getAttribute('tabindex'), '-1');
  assert.equal(btnSpeed.getAttribute('aria-hidden'), 'true');
  assert.equal(btnSpeed.style.visibility, '');

  btnSecondary.focus();
  btnSecondary.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnTtft);
  btnTtft.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
  assert.equal(env.doc.activeElement, btnAccount);

  btnTtft.focus();
  assert.equal(env.doc.activeElement, btnTtft);

  ctrl.render({
    scopeKey: 'sess-r35-flat',
    layoutMode: 'flat',
    phase: 'streaming',
    ttftElapsedSec: 3,
    tps: 92,
    quota5h: { remainingFraction: 0.8 },
    quota7d: { remainingFraction: 0.9 },
    contextUsed: 24000,
    contextBudget: 200000
  });

  assert.equal(rootEl.getAttribute('data-status-slot'), 'tok-speed');
  assert.equal(btnTtft.tabIndex, -1);
  assert.equal(btnTtft.getAttribute('tabindex'), '-1');
  assert.equal(btnTtft.getAttribute('aria-hidden'), 'true');
  assert.equal(btnTtft.style.visibility, '');

  assert.equal(btnSpeed.tabIndex, 0);
  assert.equal(btnSpeed.getAttribute('tabindex'), '0');
  assert.equal(btnSpeed.hasAttribute('aria-hidden'), false);
  assert.equal(btnSpeed.style.visibility, 'visible');
  assert.equal(env.doc.activeElement, btnSpeed);

  btnSpeed.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
  assert.equal(env.doc.activeElement, btnSecondary);
  btnSecondary.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
  assert.equal(env.doc.activeElement, btnPrimary);

  btnSpeed.focus();
  ctrl.render({
    scopeKey: 'sess-r35-flat',
    layoutMode: 'flat',
    phase: 'queued',
    quota5h: { remainingFraction: 0.8 },
    quota7d: { remainingFraction: 0.9 },
    contextUsed: 24000,
    contextBudget: 200000
  });
  assert.equal(rootEl.getAttribute('data-status-slot'), 'ttft');
  assert.equal(env.doc.activeElement, btnTtft);
  assert.equal(btnSpeed.tabIndex, -1);
  assert.equal(btnSpeed.getAttribute('aria-hidden'), 'true');
  assert.equal(btnSpeed.style.visibility, '');

  ctrl.destroy();
});

test('R35-05 P0: quotaPreview manual popover 在 syncPageHidden、setActiveScope 与窗口 blur 时自动调用 hideQuotaPreview 防悬空残留', () => {
  const env = createR35DomHarness({ screenX: 100, screenY: 80 });
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialScopeKey: 'sess-q1'
  });
  const rootEl = ctrl.mount(container);
  const quotaSlot = rootEl.querySelector('#ag-v2-mtb-slot-ring-primary');
  const quotaPreview = rootEl.querySelector('#ag-v2-mtb-quota-preview');
  quotaSlot.setRect({ left: 80, top: 12, width: 38, height: 36 });

  ctrl.render({
    scopeKey: 'sess-q1',
    quota5h: { remainingFraction: 0.65 },
    quota7d: { remainingFraction: 0.82 },
    contextUsed: 12000,
    contextBudget: 200000
  });

  const openPreview = () => {
    quotaSlot.dispatchEvent({ type: 'pointerenter', bubbles: false });
    assert.equal(quotaPreview._popoverOpen, true);
    assert.equal(quotaPreview.hidden, false);
    assert.equal(quotaPreview.getAttribute('aria-hidden'), 'false');
  };

  openPreview();
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(quotaPreview._popoverOpen, false);
  assert.equal(quotaPreview.hidden, true);
  assert.equal(quotaPreview.getAttribute('aria-hidden'), 'true');

  openPreview();
  ctrl.setActiveScope('sess-q2');
  assert.equal(quotaPreview._popoverOpen, false);
  assert.equal(quotaPreview.hidden, true);
  assert.equal(quotaPreview.getAttribute('aria-hidden'), 'true');

  ctrl.render({
    scopeKey: 'sess-q2',
    quota5h: { remainingFraction: 0.6 },
    quota7d: { remainingFraction: 0.8 },
    contextUsed: 15000,
    contextBudget: 200000
  });
  openPreview();
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(quotaPreview._popoverOpen, false);
  assert.equal(quotaPreview.hidden, true);
  assert.equal(quotaPreview.getAttribute('aria-hidden'), 'true');

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  openPreview();
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(quotaPreview._popoverOpen, false);
  assert.equal(quotaPreview.hidden, true);
  assert.equal(quotaPreview.getAttribute('aria-hidden'), 'true');

  ctrl.destroy();
});

test('R35-06 P1: orb-positioning 补齐全部独立页遮罩与媒体灯箱退避检测，且 attach/detach 对称绑定 win blur 在 -30000 最小化瞬间挂起观察器与 rAF', () => {
  const env = createR35DomHarness({ screenX: 120, screenY: 80 });
  const orb = env.doc.createElement('button');
  orb.id = 'ctx-radial-orb';
  orb.setRect({ left: 600, top: 400, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const requiredPageEntries = [
    ['ag-cm-host-models-page', 'fullpage-overlay'],
    ['ag-cm-host-compact-progress-page', 'fullpage-overlay'],
    ['ag-cm-host-composer-glow-page', 'fullpage-overlay'],
    ['ag-cm-host-usage-billing-page', 'fullpage-overlay'],
    ['ag-om-session-views-stage', 'fullpage-overlay'],
    ['ag-dual-mode-showcase-overlay', 'fullpage-overlay']
  ];

  for (const [pageId, expectedReason] of requiredPageEntries) {
    const pageEl = env.doc.createElement('section');
    pageEl.id = pageId;
    pageEl.hidden = true;
    pageEl.setRect({ left: 0, top: 0, width: 1440, height: 900 });
    env.doc.body.appendChild(pageEl);

    orbPosMod.invalidateModalProbeCache(env.doc);
    assert.equal(orbPosMod.detectBlockingHostModal(env.doc, { now: env.now }).blocked, false);

    env.advanceTime(10);
    pageEl.hidden = false;
    const activeProbe = orbPosMod.detectBlockingHostModal(env.doc, { now: env.now });
    assert.equal(activeProbe.blocked, true, `${pageId} 显式激活时悬浮球必须退避`);
    assert.equal(activeProbe.reason, expectedReason);

    pageEl.remove();
  }

  const stageAttrNode = env.doc.createElement('div');
  stageAttrNode.setAttribute('data-om-session-views-stage', 'true');
  stageAttrNode.setRect({ left: 0, top: 0, width: 1440, height: 900 });
  env.doc.body.appendChild(stageAttrNode);
  orbPosMod.invalidateModalProbeCache(env.doc);
  assert.deepEqual(orbPosMod.detectBlockingHostModal(env.doc, { now: env.now }), {
    blocked: true,
    reason: 'fullpage-overlay'
  });
  stageAttrNode.remove();

  const lightboxHost = env.doc.createElement('div');
  lightboxHost.setAttribute('data-ag-media-lightbox', '');
  lightboxHost.setRect({ left: 0, top: 0, width: 0, height: 0 });
  const lbShadow = lightboxHost.attachShadow({ mode: 'open' });
  const lbDialog = env.doc.createElement('dialog');
  lbShadow.appendChild(lbDialog);
  env.doc.body.appendChild(lightboxHost);

  orbPosMod.invalidateModalProbeCache(env.doc);
  assert.equal(orbPosMod.detectBlockingHostModal(env.doc, { now: env.now }).blocked, false);

  lbDialog.showModal();
  orbPosMod.invalidateModalProbeCache(env.doc);
  assert.deepEqual(orbPosMod.detectBlockingHostModal(env.doc, { now: env.now }), {
    blocked: true,
    reason: 'attachment-preview'
  });
  lbDialog.close();
  lightboxHost.remove();
  orbPosMod.invalidateModalProbeCache(env.doc);

  const ctrl = orbPosMod.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 600, y: 400 },
    now: env.now
  });
  ctrl.attach(orb);

  assert.equal(env.countWinListeners('blur'), 1);
  assert.equal(env.countWinListeners('focus'), 1);
  assert.equal(env.activeMutationObservers.size, 1);
  assert.equal(ctrl.getState().thinkingObserverActive, true);

  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.size, 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });

  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.activeMutationObservers.size, 0);
  assert.equal(ctrl.getState().thinkingObserverActive, false);

  env.doc.documentElement.setAttribute(orbPosMod.THINKING_ACTIVE_ATTR, 'true');
  assert.equal(ctrl.getState().thinkingCalmActive, false);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });

  assert.equal(env.activeMutationObservers.size, 1);
  assert.equal(ctrl.getState().thinkingObserverActive, true);
  assert.equal(env.rafQueue.size, 1);
  env.flushRaf();
  assert.equal(ctrl.getState().thinkingCalmActive, true);
  assert.equal(ctrl.getState().metrics.resizeRelayouts, 1);

  ctrl.detach();
  assert.equal(env.countWinListeners('blur'), 0);
  assert.equal(env.countWinListeners('focus'), 0);
  assert.equal(env.countWinListeners('resize'), 0);
  assert.equal(env.countDocListeners('visibilitychange'), 0);
  assert.equal(env.activeMutationObservers.size, 0);
  ctrl.destroy();
});

test('R35-08 P1: typing-prediction-fx 设置页预览控制器与主光效控制器在 Windows -30000 最小化后通过 win focus/resize 立即唤醒动画循环，并保留聊天流 O(1) 快跳', () => {
  const env = createR35DomHarness({ screenX: 120, screenY: 80 });

  const sec = env.doc.createElement('section');
  sec.id = 'ag-ns-sec-typing-fx';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  const cardEl = env.doc.createElement('div');
  cardEl.id = 'ag-tfx-preview-card';
  const stageEl = env.doc.createElement('div');
  stageEl.id = 'ag-tfx-preview-stage';
  const editorBoxEl = env.doc.createElement('div');
  editorBoxEl.id = 'ag-tfx-preview-editor';
  editorBoxEl.setRect({ left: 20, top: 20, width: 420, height: 54 });
  const canvasEl = env.doc.createElement('canvas');
  canvasEl.id = 'ag-tfx-preview-canvas';
  const typedEl = env.doc.createElement('span');
  typedEl.id = 'ag-tfx-preview-typed';
  typedEl.setRect({ left: 32, top: 34, width: 80, height: 20 });
  const ghostEl = env.doc.createElement('span');
  ghostEl.id = 'ag-tfx-preview-ghost';
  const tabEl = env.doc.createElement('span');
  tabEl.id = 'ag-tfx-preview-tab';

  editorBoxEl.append(typedEl, ghostEl, tabEl);
  stageEl.append(canvasEl, editorBoxEl);
  cardEl.appendChild(stageEl);
  advBody.appendChild(cardEl);
  sec.appendChild(advBody);
  env.doc.body.appendChild(sec);

  const previewCtrl = typingFxMod.createTypingPredictionPreviewController(env.doc, {
    document: env.doc,
    window: env.win,
    nowMs: env.now,
    requestAnimationFrame: (cb) => env.win.requestAnimationFrame(cb),
    cancelAnimationFrame: (id) => env.win.cancelAnimationFrame(id),
    initialConfig: { enabled: true, predictEnabled: true, palette: 'starlight' }
  });
  assert.ok(previewCtrl);
  assert.equal(previewCtrl.getMetrics().rafActive, true);
  const framesBeforeMin = previewCtrl.getMetrics().frameCount;

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(previewCtrl.getMetrics().rafActive, false);
  assert.equal(previewCtrl.getMetrics().pausedReason, 'document_hidden');

  env.win.screenX = 140;
  env.win.screenY = 90;
  env.advanceTime(120);
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(previewCtrl.getMetrics().rafActive, true);
  assert.equal(previewCtrl.getMetrics().pausedReason, '');
  assert.ok(previewCtrl.getMetrics().frameCount > framesBeforeMin);

  previewCtrl.dispose();
  assert.equal(env.countWinListeners('focus'), 0);
  assert.equal(env.countWinListeners('blur'), 0);
  assert.equal(env.countWinListeners('resize'), 0);
  assert.equal(env.countDocListeners('visibilitychange'), 0);

  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const streamBox = env.doc.createElement('div');
  streamBox.setAttribute('data-testid', 'agent-response');
  const composerBox = env.doc.createElement('div');
  composerBox.className = 'surface-composer';
  composerBox.setRect({ left: 40, top: 700, width: 680, height: 84 });
  const lexicalEd = env.doc.createElement('div');
  lexicalEd.setAttribute('contenteditable', 'true');
  lexicalEd.setAttribute('data-lexical-editor', 'true');
  lexicalEd.setAttribute('role', 'textbox');
  lexicalEd.setRect({ left: 52, top: 712, width: 640, height: 48 });
  composerBox.appendChild(lexicalEd);
  convView.append(streamBox, composerBox);
  env.doc.body.appendChild(convView);

  const mainFx = typingFxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, predictEnabled: true, triggerMode: 'always-focus', palette: 'starlight' },
    getExtraEditors: () => [lexicalEd]
  });
  mainFx.start();
  assert.equal(mainFx.getMetrics().sessionCount, 1);

  lexicalEd.focus();
  lexicalEd.dispatchEvent({ type: 'focus', bubbles: false });
  assert.equal(mainFx.getMetrics().activeRafCount, 1);

  const sess = mainFx.getSessionForTest(lexicalEd);
  assert.ok(sess);
  for (const mo of env.activeMutationObservers) {
    const msgChunk = env.doc.createElement('div');
    msgChunk.setAttribute('data-testid', 'assistant-message');
    streamBox.appendChild(msgChunk);
    mo.trigger([{ type: 'childList', target: streamBox, addedNodes: [msgChunk], removedNodes: [] }]);
  }
  assert.ok(sess.getStateForTest().metrics.chatFlowSkippedMutations >= 1);
  assert.equal(sess.getStateForTest().metrics.siblingLayoutTriggers, 0);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(mainFx.getMetrics().activeRafCount, 0);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(mainFx.getMetrics().activeRafCount, 1);

  mainFx.dispose();
  assert.equal(env.countWinListeners('focus'), 0);
  assert.equal(env.countWinListeners('blur'), 0);
  assert.equal(env.countWinListeners('resize'), 0);
});

test('R35-09 P1: composer-drafts 非 multiple 控件支持单文件附件恢复并拦截多文件、体积上限统一为 >、2.43.1 双栏 dialog[open] 锁定横幅归属及最小化唤醒重排', async () => {
  const UUID_LEFT = '11111111-1111-4111-8111-111111111111';
  const UUID_RIGHT = '22222222-2222-4222-8222-222222222222';
  const env = createR35DomHarness({
    pathname: `/c/${UUID_LEFT}+${UUID_RIGHT}`,
    search: `?focused=${UUID_LEFT}`,
    screenX: 100,
    screenY: 80
  });

  function buildSplitPane(uuid, leftPx) {
    const pane = env.doc.createElement('div');
    pane.className = 'agy-sheet';
    pane.setAttribute('data-conversation-id', uuid);
    pane.setRect({ left: leftPx, top: 0, width: 700, height: 900 });

    const conv = env.doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-conversation-id', uuid);
    pane.appendChild(conv);

    const composer = env.doc.createElement('div');
    composer.className = 'surface-composer';
    composer.setRect({ left: leftPx + 20, top: 760, width: 640, height: 90 });

    const editor = env.doc.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('role', 'textbox');
    editor.setRect({ left: leftPx + 32, top: 772, width: 600, height: 48 });

    const fileInput = env.doc.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = false;
    fileInput.files = [];

    composer.append(editor, fileInput);
    pane.appendChild(composer);
    env.doc.body.appendChild(pane);
    return { pane, conv, composer, editor, fileInput };
  }

  const left = buildSplitPane(UUID_LEFT, 0);
  const right = buildSplitPane(UUID_RIGHT, 720);

  const fileBytesA = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const fileBytesB = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const uploadedRecords = [];
  const toasts = [];

  const FILE_ID_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const FILE_ID_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  const remoteDrafts = new Map([
    [UUID_LEFT, {
      text: 'left split draft with attachments',
      updatedAt: env.now() - 500,
      files: [
        { id: FILE_ID_A, name: 'diagram.png', type: 'image/png', size: fileBytesA.byteLength },
        { id: FILE_ID_B, name: 'notes.pdf', type: 'application/pdf', size: fileBytesB.byteLength }
      ]
    }]
  ]);

  left.fileInput.addEventListener('change', () => {
    const incoming = Array.from(left.fileInput.files || []);
    for (const f of incoming) {
      const chip = env.doc.createElement('div');
      chip.setAttribute('data-testid', 'input-attachment');
      chip.textContent = f.name;
      left.composer.appendChild(chip);
    }
  });

  const ctrl = composerDraftsMod.createComposerDraftsController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    enabled: true,
    policy: { autoSaveSeconds: 15, maxAgeDays: 7, maxEntries: 40, maxMiB: 1, includeAttachments: true },
    enableScopePoll: false,
    now: env.now,
    onToast: (msg, kind) => toasts.push({ msg, kind }),
    getDraftRemote: async (scopeKey) => ({
      ok: true,
      draft: remoteDrafts.get(scopeKey) || null
    }),
    saveDraftRemote: async () => ({ ok: true }),
    deleteDraftRemote: async () => ({ ok: true }),
    fileAction: async (req) => {
      if (req.action === 'readAttachment') {
        if (req.id === FILE_ID_A) {
          return { ok: true, id: FILE_ID_A, name: 'diagram.png', size: fileBytesA.byteLength, offset: 0, data: fileBytesA };
        }
        if (req.id === FILE_ID_B) {
          return { ok: true, id: FILE_ID_B, name: 'notes.pdf', size: fileBytesB.byteLength, offset: 0, data: fileBytesB };
        }
        return { ok: false };
      }
      if (req.action === 'attach') {
        uploadedRecords.push({ name: req.name, size: req.size });
        return {
          ok: true,
          files: [{ id: 'cccccccccccccccccccccccccccccccc', name: req.name, size: req.size, type: 'image/png' }]
        };
      }
      if (req.action === 'beginAttachment') {
        uploadedRecords.push({ name: req.name, size: req.size });
        return { ok: true, token: `up-${uploadedRecords.length}` };
      }
      if (req.action === 'writeAttachment') {
        return { ok: true };
      }
      if (req.action === 'commitAttachment') {
        const last = uploadedRecords[uploadedRecords.length - 1];
        return {
          ok: true,
          files: [{ id: `saved-${uploadedRecords.length}`, name: last.name, size: last.size, type: 'image/png' }]
        };
      }
      return { ok: true, files: [] };
    }
  });

  ctrl.start();
  await Promise.resolve();
  await Promise.resolve();

  const bannerHost = ctrl.getBannerHost();
  assert.ok(bannerHost);
  assert.equal(ctrl.getStatus().bannerVisible, true);
  assert.equal(ctrl.getStatus().activeScopeKey, UUID_LEFT);

  const restoreBtn = bannerHost.shadowRoot.querySelector('[data-testid="ag-composer-draft-restore"]');
  assert.ok(restoreBtn);
  restoreBtn.click();

  const dialog = bannerHost.shadowRoot.querySelector('dialog[open]');
  assert.ok(dialog);

  env.win.location.search = `?focused=${UUID_RIGHT}`;
  right.pane.setAttribute('data-focused', 'true');
  env.doc.activeElement = env.doc.body;

  const syncedWhileModalOpen = ctrl.syncScope();
  assert.equal(syncedWhileModalOpen, UUID_LEFT);
  assert.equal(ctrl.getBannerHost(), bannerHost);
  assert.equal(Boolean(bannerHost.shadowRoot.querySelector('dialog[open]')), true);

  env.win.location.search = `?focused=${UUID_LEFT}`;
  right.pane.removeAttribute('data-focused');
  const confirmMulti = dialog.querySelector('[data-testid="ag-cd-files-confirm"]');
  confirmMulti.dispatchEvent({ type: 'click', bubbles: true, isTrusted: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(left.composer.querySelectorAll('[data-testid="input-attachment"]').length, 0);
  assert.equal(left.editor.textContent, '');
  assert.equal(ctrl.getBannerHost(), bannerHost);

  restoreBtn.click();
  const dialogSingle = bannerHost.shadowRoot.querySelector('dialog[open]');
  assert.ok(dialogSingle);
  const checkboxes = dialogSingle.querySelectorAll('ul input[type="checkbox"]');
  assert.equal(checkboxes.length, 2);
  checkboxes[1].checked = false;
  checkboxes[1].dispatchEvent({ type: 'change', bubbles: true });

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  env.resetRectReads();
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.getRectReads(), 0);
  assert.equal( env.rafQueue.size, 0);

  env.win.screenX = 100;
  env.win.screenY = 80;
  left.composer.setRect({ left: 20, top: 720, width: 640, height: 90 });
  env.win.dispatchEvent({ type: 'focus' });
  assert.ok(env.rafQueue.size >= 1);
  env.flushRaf();
  assert.ok(env.getRectReads() > 0);

  const confirmSingle = dialogSingle.querySelector('[data-testid="ag-cd-files-confirm"]');
  confirmSingle.dispatchEvent({ type: 'click', bubbles: true, isTrusted: true });
  for (let i = 0; i < 8; i += 1) {
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(left.fileInput.files.length, 1);
  assert.equal(left.fileInput.files[0].name, 'diagram.png');
  assert.equal(left.composer.querySelectorAll('[data-testid="input-attachment"]').length, 1);
  assert.equal(left.editor.textContent, 'left split draft with attachments');

  env.win.location.pathname = `/c/${UUID_RIGHT}`;
  env.win.location.search = `?focused=${UUID_RIGHT}`;
  right.editor.focus();
  ctrl.syncScope({ editorEl: right.editor });
  assert.equal(ctrl.getStatus().activeScopeKey, UUID_RIGHT);

  const exactMaxBytes = 1 * 1024 * 1024;
  const exactFile = new env.MockFile([new Uint8Array(exactMaxBytes)], 'exact-limit.png', { type: 'image/png' });
  const overFile = new env.MockFile([new Uint8Array(exactMaxBytes + 1)], 'over-limit.png', { type: 'image/png' });

  right.fileInput.multiple = true;
  right.fileInput.files = [exactFile, overFile];
  right.fileInput.dispatchEvent({ type: 'change', bubbles: true, isTrusted: true });
  for (const f of right.fileInput.files) {
    const chip = env.doc.createElement('div');
    chip.setAttribute('data-testid', 'input-attachment');
    chip.textContent = f.name;
    right.composer.appendChild(chip);
  }
  for (const mo of env.activeMutationObservers) {
    mo.trigger([{ type: 'childList', target: right.composer, addedNodes: right.composer.children, removedNodes: [] }]);
  }
  await new Promise((r) => setTimeout(r, 120));

  assert.equal(uploadedRecords.length, 1);
  assert.equal(uploadedRecords[0].name, 'exact-limit.png');
  assert.equal(uploadedRecords[0].size, exactMaxBytes);

  ctrl.dispose();
  assert.equal(env.countWinListeners('focus'), 0);
  assert.equal(env.countWinListeners('blur'), 0);
  assert.equal(env.countWinListeners('resize'), 0);
});
