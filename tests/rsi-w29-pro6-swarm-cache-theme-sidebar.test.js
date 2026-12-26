'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const swarmBridge = require(path.join(ROOT, 'lib', 'swarm-native-bridge.js'));
const { createSidebarAccountController } = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));

const AGENT_COLLAB_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
const THEME_TRI_SWITCH_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function loadThemeTriSwitchModule() {
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${THEME_TRI_SWITCH_SRC}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

function createCollabMockEnv(initialScreen = { screenX: 120, screenY: 80, visibilityState: 'visible' }) {
  const docListeners = new Map();
  const winListeners = new Map();

  function matchSingle(node, sel) {
    if (!node || node.nodeType !== 1 || !sel) return false;
    let rest = sel.trim();
    const tagM = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
    if (tagM) {
      if (node.tagName !== tagM[0].toUpperCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (node.id !== idM[1]) return false;
      rest = rest.replace(idM[0], '');
    }
    const classes = [];
    rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, c) => { classes.push(c); return ''; });
    for (const c of classes) {
      if (!node.classList.contains(c)) return false;
    }
    const attrs = [];
    rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
      const m = inner.match(/^([^=^~|*$]+)(?:(\^=|=)["']?([^"']*)["']?)?$/);
      if (m) attrs.push({ k: m[1].trim(), op: m[2] || '', v: m[3] !== undefined ? m[3] : null });
      return '';
    });
    for (const a of attrs) {
      const val = node.getAttribute(a.k);
      if (a.op === '=' && val !== a.v) return false;
      if (a.op === '^=' && (val == null || !String(val).startsWith(a.v))) return false;
      if (!a.op && val === null) return false;
    }
    return true;
  }

  function matchSelector(node, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingle(node, tokens[0])) return true;
      } else if (tokens.length > 1 && matchSingle(node, tokens[tokens.length - 1])) {
        let cur = node.parentNode;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingle(cur, tokens[idx])) idx -= 1;
          cur = cur.parentNode;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class CollabEl {
    constructor(tag, ownerDoc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.hidden = false;
      this.scrollTop = 0;
      this._text = '';
      this.className = '';
      this.classList = {
        add: (...names) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) if (n) s.add(n);
          this.className = Array.from(s).join(' ');
        },
        remove: (...names) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) s.delete(n);
          this.className = Array.from(s).join(' ');
        },
        toggle: (n, force) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          const next = force !== undefined ? Boolean(force) : !s.has(n);
          if (next) s.add(n);
          else s.delete(n);
          this.className = Array.from(s).join(' ');
          return next;
        },
        contains: (n) => String(this.className || '').split(/\s+/).includes(n)
      };
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.nodeType === 11) {
        const list = ch.children.slice();
        ch.children = [];
        for (const item of list) this.appendChild(item);
        return ch;
      }
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      if (!this.listeners.has(type)) return;
      this.listeners.set(type, this.listeners.get(type).filter((f) => f !== fn));
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (root) => {
        for (const c of root.children || []) {
          if (matchSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const win = {
    screenX: initialScreen.screenX,
    screenY: initialScreen.screenY,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = (winListeners.get(ev.type) || []).slice();
      for (const fn of list) fn(ev);
    },
    getListenerCount(type) {
      return (winListeners.get(type) || []).length;
    }
  };

  const doc = {
    visibilityState: initialScreen.visibilityState || 'visible',
    hidden: initialScreen.visibilityState === 'hidden',
    defaultView: win,
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) { return new CollabEl(tag, doc); },
    createElementNS(_ns, tag) { return new CollabEl(tag, doc); },
    createDocumentFragment() { return { nodeType: 11, children: [], appendChild(c) { this.children.push(c); return c; } }; },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`) || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = (docListeners.get(ev.type) || []).slice();
      for (const fn of list) fn(ev);
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    }
  };
  doc.head = new CollabEl('head', doc);
  doc.body = new CollabEl('body', doc);

  const ctx = vm.createContext({
    window: win,
    document: doc,
    t: (k) => k,
    CSS: { escape: (s) => String(s) },
    setTimeout,
    clearTimeout
  });
  vm.runInContext(AGENT_COLLAB_SRC, ctx);
  return { doc, win, renderAgentCollabInto: win.renderAgentCollabInto };
}

function createTriSwitchMockEnv(initialOpts = {}) {
  let nowMs = 1000;
  let nextTimerId = 1;
  let nextRafId = 1;
  const timers = new Map();
  const rafs = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const observers = [];
  let schemeLight = Boolean(initialOpts.prefersLight);
  let reducedMotion = Boolean(initialOpts.reducedMotion);
  let canvasDrawCalls = 0;
  let computedStyleCalls = 0;
  const schemeListeners = [];
  const reducedListeners = [];

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) {
      this.targets.push({ target, options });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    notifyFor(targetNode, attrName = 'data-theme') {
      if (this.disconnected) return;
      const hit = this.targets.some((entry) => entry.target === targetNode);
      if (hit) {
        this._cb([{ type: 'attributes', target: targetNode, attributeName: attrName }], this);
      }
    }
  }

  function makeStyleObj(initial = {}) {
    const props = { ...initial };
    return {
      color: initial.color || '',
      backgroundColor: initial.backgroundColor || '',
      colorScheme: initial.colorScheme || '',
      transform: initial.transform || '',
      cssText: initial.cssText || '',
      setProperty(k, v) { props[k] = String(v); this[k] = String(v); },
      getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : (this[k] || ''); },
      removeProperty(k) { delete props[k]; delete this[k]; }
    };
  }

  function makeNode(tag, ownerDoc) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const clsSet = new Set();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentElement: null,
      children,
      isConnected: true,
      id: '',
      className: '',
      title: '',
      type: '',
      width: 0,
      height: 0,
      innerHTML: '',
      textContent: '',
      shadowRoot: null,
      style: makeStyleObj(),
      classList: {
        add(...cs) { for (const c of cs) if (c) clsSet.add(c); el.className = Array.from(clsSet).join(' '); },
        remove(...cs) { for (const c of cs) clsSet.delete(c); el.className = Array.from(clsSet).join(' '); },
        contains(c) { return clsSet.has(c); }
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') el.id = val;
        if (key === 'class') {
          clsSet.clear();
          for (const c of val.split(/\s+/).filter(Boolean)) clsSet.add(c);
          el.className = val;
        }
        for (const obs of observers) {
          obs.notifyFor(el, key);
        }
      },
      getAttribute(k) {
        if (k === 'class') return el.className;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        for (const obs of observers) {
          obs.notifyFor(el, key);
        }
      },
      appendChild(c) {
        if (!c) return c;
        c.parentElement = el;
        c.isConnected = el.isConnected;
        children.push(c);
        return c;
      },
      append(...list) {
        for (const item of list) el.appendChild(item);
      },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        }
      },
      attachShadow() {
        const sr = makeNode('shadow-root', ownerDoc);
        el.shadowRoot = sr;
        return sr;
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        return {
          canvas: el,
          setTransform() {},
          clearRect() { canvasDrawCalls += 1; },
          save() {},
          restore() {},
          beginPath() {},
          roundRect() {},
          rect() {},
          fill() {}
        };
      },
      getBoundingClientRect() {
        return el._rect || { left: 10, top: 10, width: 62, height: 26, right: 72, bottom: 36 };
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel === '[data-stop]' && cur.hasAttribute?.('data-stop')) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        if (sel === '[data-ag-theme-tri-switch]') {
          const walk = (n) => {
            for (const c of n.children || []) {
              if (c.hasAttribute?.('data-ag-theme-tri-switch')) return c;
              const hit = walk(c);
              if (hit) return hit;
            }
            return null;
          };
          return walk(el);
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      focus() {}
    };
    return el;
  }

  const doc = {
    hidden: initialOpts.visibilityState === 'hidden',
    visibilityState: initialOpts.visibilityState || 'visible',
    documentElement: null,
    body: null,
    defaultView: null,
    createElement(tag) { return makeNode(tag, doc); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (docListeners.get(ev.type) || []).slice()) fn(ev);
    }
  };
  doc.documentElement = makeNode('html', doc);
  doc.body = makeNode('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    devicePixelRatio: 1,
    screenX: initialOpts.screenX ?? 100,
    screenY: initialOpts.screenY ?? 100,
    MutationObserver: MockMutationObserver,
    performance: { now: () => nowMs },
    setTimeout(fn, delay = 0) {
      const id = nextTimerId++;
      timers.set(id, { fn, due: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafs.delete(id); },
    getComputedStyle(el) {
      computedStyleCalls += 1;
      if (el === doc.__agTriColorProbe) {
        const raw = String(el.style.color || '').trim();
        return makeStyleObj({ color: raw.startsWith('rgb') || raw.startsWith('#') ? raw : 'rgb(80, 120, 220)' });
      }
      return el?.style || makeStyleObj();
    },
    matchMedia(query) {
      if (String(query).includes('prefers-color-scheme')) {
        return {
          get matches() { return schemeLight; },
          addEventListener(type, fn) { if (type === 'change') schemeListeners.push(fn); },
          removeEventListener(type, fn) {
            const idx = schemeListeners.indexOf(fn);
            if (idx >= 0) schemeListeners.splice(idx, 1);
          }
        };
      }
      if (String(query).includes('prefers-reduced-motion')) {
        return {
          get matches() { return reducedMotion; },
          addEventListener(type, fn) { if (type === 'change') reducedListeners.push(fn); },
          removeEventListener(type, fn) {
            const idx = reducedListeners.indexOf(fn);
            if (idx >= 0) reducedListeners.splice(idx, 1);
          }
        };
      }
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || []).slice()) fn(ev);
    }
  };
  doc.defaultView = win;

  function stepTime(deltaMs) {
    const target = nowMs + deltaMs;
    while (nowMs < target) {
      nowMs = Math.min(target, nowMs + 16);
      const dueTimers = Array.from(timers.entries())
        .filter(([, item]) => item.due <= nowMs)
        .sort((a, b) => a[1].due - b[1].due);
      for (const [id, item] of dueTimers) {
        timers.delete(id);
        item.fn();
      }
      const queuedRafs = Array.from(rafs.entries());
      rafs.clear();
      for (const [, fn] of queuedRafs) {
        fn(nowMs);
      }
    }
  }

  return {
    doc,
    win,
    observers,
    stepTime,
    setSchemeLight(val) {
      schemeLight = Boolean(val);
      doc.documentElement.style.backgroundColor = schemeLight ? 'rgb(250, 250, 252)' : 'rgb(24, 24, 27)';
      doc.body.style.backgroundColor = schemeLight ? 'rgb(255, 255, 255)' : 'rgb(24, 24, 24)';
      for (const fn of schemeListeners.slice()) fn({ matches: schemeLight });
    },
    getMetrics: () => ({ canvasDrawCalls, computedStyleCalls }),
    resetMetrics: () => { canvasDrawCalls = 0; computedStyleCalls = 0; }
  };
}

function createSidebarMockEnv() {
  const winListeners = new Map();
  const docListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();

  function parseHtmlInto(parent, html, ownerDoc) {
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
          const popped = stack.pop();
          if (String(popped.tagName || '').toLowerCase() === tag) break;
        }
        continue;
      }
      const el = ownerDoc.createElement(tag);
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? '');
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) stack.push(el);
    }
  }

  function matchSingle(el, sel) {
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
        if (matchSingle(el, rest.slice(5, end))) return false;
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
        if (matchSingle(el, tokens[0])) return true;
      } else if (tokens.length > 1 && matchSingle(el, tokens[tokens.length - 1])) {
        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingle(cur, tokens[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class MockElement {
    constructor(tag, ownerDoc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
      this._attrs = new Map();
      this._listeners = new Map();
      this._children = [];
      this._textContent = '';
      this._className = '';
      this._innerHTML = '';
      this.parentElement = null;
      this.shadowRoot = null;
      this.isConnected = true;
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.value = '';
      this.dataset = {};
      this.offsetWidth = 0;
      this.offsetHeight = 0;
      this._rect = { left: 16, top: 720, right: 216, bottom: 760, width: 200, height: 40 };
      const styleStore = {};
      this.style = new Proxy(styleStore, {
        set(target, prop, val) {
          target[prop] = String(val ?? '');
          return true;
        },
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v ?? ''); };
          if (prop === 'getPropertyValue') return (k) => target[k] || '';
          if (prop === 'getPropertyPriority') return () => 'important';
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          return target[prop] || '';
        }
      });
      const clsSet = new Set();
      this.classList = {
        _sync: (str) => {
          clsSet.clear();
          for (const c of String(str || '').split(/\s+/).filter(Boolean)) clsSet.add(c);
          this._className = Array.from(clsSet).join(' ');
        },
        add: (...ns) => { for (const n of ns) if (n) clsSet.add(n); this._className = Array.from(clsSet).join(' '); },
        remove: (...ns) => { for (const n of ns) clsSet.delete(n); this._className = Array.from(clsSet).join(' '); },
        toggle: (n, f) => {
          const next = f === undefined ? !clsSet.has(n) : Boolean(f);
          if (next) clsSet.add(n); else clsSet.delete(n);
          this._className = Array.from(clsSet).join(' ');
          return next;
        },
        contains: (n) => clsSet.has(n)
      };
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) {
      if (!v) this._attrs.delete('id');
      else this._attrs.set('id', String(v));
    }
    get className() { return this._className; }
    set className(v) { this.classList._sync(v); }
    get children() { return this._children; }
    get childElementCount() { return this._children.length; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this._children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement._children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement._children.length ? this.parentElement._children[idx + 1] : null;
    }
    get textContent() {
      if (!this._children.length) return this._textContent;
      return this._textContent + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this._children = [];
      this._textContent = '';
      if (this._innerHTML) parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(name, val) {
      const k = String(name);
      const s = String(val ?? '');
      if (k === 'class') { this.className = s; return; }
      if (k === 'hidden') { this.hidden = true; }
      this._attrs.set(k, s);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = s;
      }
    }
    getAttribute(name) {
      if (name === 'class') return this._className || null;
      if (name === 'hidden') return this.hidden ? '' : null;
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }
    hasAttribute(name) {
      if (name === 'hidden') return Boolean(this.hidden);
      return this._attrs.has(name);
    }
    removeAttribute(name) {
      if (name === 'hidden') this.hidden = false;
      this._attrs.delete(name);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) {
        const idx = child.parentElement._children.indexOf(child);
        if (idx >= 0) child.parentElement._children.splice(idx, 1);
      }
      child.parentElement = this;
      child.isConnected = this.isConnected;
      this._children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const oldIdx = child.parentElement._children.indexOf(child);
        if (oldIdx >= 0) child.parentElement._children.splice(oldIdx, 1);
      }
      const idx = this._children.indexOf(ref);
      child.parentElement = this;
      child.isConnected = this.isConnected;
      if (idx >= 0) this._children.splice(idx, 0, child);
      else this._children.push(child);
      return child;
    }
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        const idx = this.parentElement._children.indexOf(this);
        if (idx >= 0) this.parentElement._children.splice(idx, 1);
        this.parentElement = null;
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (root) => {
        for (const ch of root._children) {
          if (matchesSelectorList(ch, sel)) out.push(ch);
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
    attachShadow() {
      const sr = new MockElement('shadow-root', this.ownerDocument);
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() {
      return this._rect;
    }
    focus() {
      let root = this.parentElement;
      while (root && root.parentElement) root = root.parentElement;
      if (root && root.tagName === 'SHADOW-ROOT') root.activeElement = this;
      this.ownerDocument.activeElement = this;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      if (!this._listeners.has(type)) return;
      this._listeners.set(type, this._listeners.get(type).filter((f) => f !== fn));
    }
    dispatchEvent(rawEv) {
      const ev = rawEv || {};
      if (!ev.target) ev.target = this;
      let stopped = false;
      ev.stopPropagation = () => { stopped = true; };
      ev.preventDefault = () => { ev.defaultPrevented = true; };
      let cur = this;
      while (cur && !stopped) {
        const list = (cur._listeners.get(ev.type) || []).slice();
        for (const fn of list) fn(ev);
        if (cur.tagName === 'SHADOW-ROOT') break;
        cur = cur.parentElement;
      }
      return !ev.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', button: 0 });
    }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 60,
    screenY: 40,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: (el) => ({
      display: el?.style?.display || 'block',
      visibility: el?.style?.visibility || 'visible',
      opacity: el?.style?.opacity || '1'
    }),
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || []).slice()) fn(ev);
    }
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter((f) => f !== fn));
    },
    dispatchDocumentClick(target, extra = {}) {
      const path = [];
      let cur = target;
      while (cur) {
        path.push(cur);
        if (cur.tagName === 'SHADOW-ROOT') {
          const host = doc.documentElement.querySelectorAll('*').find((n) => n.shadowRoot === cur);
          cur = host || null;
        } else {
          cur = cur.parentElement;
        }
      }
      path.push(doc, win);
      let outerTarget = target;
      for (const node of path) {
        if (node && node.nodeType === 1 && (node.parentElement === doc.body || doc.body.contains(node))) {
          outerTarget = node;
          break;
        }
      }
      let stopped = false;
      const ev = {
        type: 'click',
        target: outerTarget,
        composedPath: () => path,
        stopPropagation: () => { stopped = true; },
        preventDefault: () => {},
        ...extra
      };
      for (const fn of (docListeners.get('click') || []).slice()) {
        if (stopped) break;
        fn(ev);
      }
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const savedGlobals = {
    document: global.document,
    window: global.window,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    getComputedStyle: global.getComputedStyle
  };
  global.document = doc;
  global.window = win;
  global.requestAnimationFrame = win.requestAnimationFrame;
  global.cancelAnimationFrame = win.cancelAnimationFrame;
  global.getComputedStyle = win.getComputedStyle;

  return {
    doc,
    win,
    getPendingWheelRafCount: () => rafQueue.size,
    flushWheelRaf(ts = 16) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, fn] of entries) fn(ts);
    },
    restore() {
      global.document = savedGlobals.document;
      global.window = savedGlobals.window;
      global.requestAnimationFrame = savedGlobals.requestAnimationFrame;
      global.cancelAnimationFrame = savedGlobals.cancelAnimationFrame;
      global.getComputedStyle = savedGlobals.getComputedStyle;
    }
  };
}

test('R29-11.1: swarm-native-bridge caches (mtimeMs, size) fingerprint with zero readSync on TTL expiry and incrementally scans pure appends from previous size offset', (t) => {
  swarmBridge.clearSwarmDiskCacheForTest();
  t.after(() => swarmBridge.clearSwarmDiskCacheForTest());

  const appDataDir = makeTempDir(t, 'ag-w29-swarm-cache-');
  const convId = 'conv-w29-coord-0001';
  const swarmDir = path.join(appDataDir, 'brain', convId, '.system_generated', 'swarm');
  fs.mkdirSync(swarmDir, { recursive: true });

  const membersFile = path.join(swarmDir, 'members.json');
  const swarmJsonFile = path.join(swarmDir, 'swarm.json');
  const boardFile = path.join(swarmDir, 'board.jsonl');

  fs.writeFileSync(swarmJsonFile, JSON.stringify({ id: convId, title: 'Wave29 Swarm', coordinatorId: convId }), 'utf8');
  fs.writeFileSync(membersFile, JSON.stringify({
    members: [
      { name: 'coordinator', role: 'coordinator', conversationId: convId, status: 'active' },
      { name: 'worker-a', role: 'worker', conversationId: 'conv-w29-worker-a', status: 'working' }
    ]
  }), 'utf8');

  const initialLines = [];
  for (let i = 0; i < 1200; i += 1) {
    initialLines.push(JSON.stringify({
      id: `msg-${i}`,
      swarmId: convId,
      sender: i % 2 === 0 ? 'coordinator' : 'worker-a',
      recipient: i % 2 === 0 ? 'worker-a' : 'coordinator',
      timestampMs: 1700000000000 + i,
      text: `payload-${i}-${'x'.repeat(110)}`
    }));
  }
  fs.writeFileSync(boardFile, `${initialLines.join('\n')}\n`, 'utf8');
  const initialSize = fs.statSync(boardFile).size;
  assert.ok(initialSize > 150 * 1024);

  const origReadSync = fs.readSync;
  const origReadFileSync = fs.readFileSync;
  const origDateNow = Date.now;
  let fakeNow = 1800000000000;
  let readSyncCalls = 0;
  let readSyncBytes = 0;
  const readSyncOffsets = [];
  let readFileSyncCalls = 0;

  Date.now = () => fakeNow;
  fs.readSync = function patchedReadSync(fd, buffer, offset, length, position) {
    readSyncCalls += 1;
    readSyncOffsets.push(position);
    const n = origReadSync.call(fs, fd, buffer, offset, length, position);
    readSyncBytes += Math.max(0, Number(n) || 0);
    return n;
  };
  fs.readFileSync = function patchedReadFileSync(target, ...rest) {
    if (typeof target === 'string' && target.startsWith(swarmDir)) {
      readFileSyncCalls += 1;
    }
    return origReadFileSync.call(fs, target, ...rest);
  };

  t.after(() => {
    fs.readSync = origReadSync;
    fs.readFileSync = origReadFileSync;
    Date.now = origDateNow;
  });

  const state1 = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convId, appDataDir });
  assert.equal(state1.hasSwarm, true);
  assert.equal(state1.boardSummary.messageCount, 1200);
  const topo1 = swarmBridge.loadSwarmTopologyFromDisk(swarmDir, { coordinatorId: convId });
  assert.equal(topo1.nodeCount, 2);
  assert.equal(topo1.messageCount, 1200);
  assert.ok(readSyncCalls > 0);

  topo1.nodes[0].name = 'mutated-externally';

  readSyncCalls = 0;
  readSyncBytes = 0;
  readSyncOffsets.length = 0;
  readFileSyncCalls = 0;
  fakeNow += 5000;

  const state2 = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convId, appDataDir });
  const lineCountCached = swarmBridge.countJsonlLines(boardFile);
  const topo2 = swarmBridge.loadSwarmTopologyFromDisk(swarmDir, { coordinatorId: convId });

  assert.equal(state2.boardSummary.messageCount, 1200);
  assert.equal(lineCountCached, 1200);
  assert.equal(topo2.nodes[0].name, 'coordinator');
  assert.equal(readSyncCalls, 0);
  assert.equal(readSyncBytes, 0);
  assert.equal(readFileSyncCalls, 0);

  const nextMembersTime = new Date(fs.statSync(membersFile).mtimeMs + 2000);
  origReadFileSync;
  fs.writeFileSync(membersFile, JSON.stringify({
    members: [
      { name: 'coordinator', role: 'coordinator', conversationId: convId, status: 'active' },
      { name: 'worker-a', role: 'worker', conversationId: 'conv-w29-worker-a', status: 'waiting' },
      { name: 'worker-b', role: 'worker', conversationId: 'conv-w29-worker-b', status: 'working' }
    ]
  }), 'utf8');
  fs.utimesSync(membersFile, nextMembersTime, nextMembersTime);

  readSyncCalls = 0;
  readSyncBytes = 0;
  fakeNow += 5000;
  const topoAfterMemberEdit = swarmBridge.loadSwarmTopologyFromDisk(swarmDir, { coordinatorId: convId });
  assert.equal(topoAfterMemberEdit.nodeCount, 3);
  assert.equal(readSyncCalls, 0);

  const appendedLines = [];
  for (let i = 1200; i < 1207; i += 1) {
    appendedLines.push(JSON.stringify({ id: `msg-${i}`, sender: 'worker-a', recipient: 'coordinator', text: 'delta' }));
  }
  const appendedPayload = `${appendedLines.join('\n')}`;
  fs.appendFileSync(boardFile, appendedPayload, 'utf8');
  const bumpTime1 = new Date(fs.statSync(boardFile).mtimeMs + 2000);
  fs.utimesSync(boardFile, bumpTime1, bumpTime1);

  readSyncCalls = 0;
  readSyncBytes = 0;
  readSyncOffsets.length = 0;
  const countAfterAppendNoTrailingNl = swarmBridge.countJsonlLines(boardFile);
  assert.equal(countAfterAppendNoTrailingNl, 1207);
  assert.ok(readSyncOffsets.includes(initialSize));
  assert.ok(readSyncBytes < 2048);

  const sizeBeforeContinuation = fs.statSync(boardFile).size;
  fs.appendFileSync(boardFile, '\n{"id":"msg-1207","sender":"coordinator"}\n', 'utf8');
  const bumpTime2 = new Date(fs.statSync(boardFile).mtimeMs + 4000);
  fs.utimesSync(boardFile, bumpTime2, bumpTime2);

  readSyncOffsets.length = 0;
  const countAfterContinuation = swarmBridge.countJsonlLines(boardFile);
  const countFullForce = swarmBridge.countJsonlLines(boardFile, { force: true });
  assert.equal(countAfterContinuation, 1208);
  assert.equal(countFullForce, 1208);
  assert.ok(readSyncOffsets.includes(sizeBeforeContinuation));

  const rewrittenLines = Array.from({ length: 15 }, (_, idx) => JSON.stringify({ rewritten: idx, pad: 'z'.repeat(200) }));
  const corruptedLargerContent = `${rewrittenLines.join('\n')}\n${' '.repeat(fs.statSync(boardFile).size)}`;
  fs.writeFileSync(boardFile, corruptedLargerContent, 'utf8');
  const bumpTime3 = new Date(fs.statSync(boardFile).mtimeMs + 6000);
  fs.utimesSync(boardFile, bumpTime3, bumpTime3);
  assert.equal(swarmBridge.countJsonlLines(boardFile), 15);
});

test('R29-11.2: countJsonlLines enforces SWARM_LINE_SCAN_EXACT_MAX_BYTES safety cap and bounded cache eviction', (t) => {
  swarmBridge.clearSwarmDiskCacheForTest();
  t.after(() => swarmBridge.clearSwarmDiskCacheForTest());

  assert.equal(swarmBridge.SWARM_LINE_SCAN_EXACT_MAX_BYTES, 128 * 1024 * 1024);

  const dir = makeTempDir(t, 'ag-w29-swarm-cap-');
  const largeBoard = path.join(dir, 'huge-board.jsonl');
  const totalLines = 2000;
  const fixedLine = `${JSON.stringify({ k: 'item', payload: 'a'.repeat(96) })}\n`;
  fs.writeFileSync(largeBoard, fixedLine.repeat(totalLines), 'utf8');
  const fileBytes = fs.statSync(largeBoard).size;
  assert.ok(fileBytes > 200 * 1024);

  const origReadSync = fs.readSync;
  let bytesRead = 0;
  let readCalls = 0;
  fs.readSync = function spyRead(fd, buf, off, len, pos) {
    readCalls += 1;
    const n = origReadSync.call(fs, fd, buf, off, len, pos);
    bytesRead += Math.max(0, Number(n) || 0);
    return n;
  };
  t.after(() => { fs.readSync = origReadSync; });

  const exactMaxBytes = 8192;
  const estimated = swarmBridge.countJsonlLines(largeBoard, { hardExactMaxBytes: exactMaxBytes });
  assert.ok(bytesRead <= exactMaxBytes);
  assert.equal(estimated, totalLines);

  readCalls = 0;
  bytesRead = 0;
  const cachedEstimated = swarmBridge.countJsonlLines(largeBoard, { hardExactMaxBytes: exactMaxBytes });
  assert.equal(cachedEstimated, estimated);
  assert.equal(readCalls, 0);

  const manyFiles = [];
  for (let i = 0; i < 135; i += 1) {
    const fp = path.join(dir, `f-${i}.jsonl`);
    fs.writeFileSync(fp, '{"a":1}\n{"b":2}\n', 'utf8');
    manyFiles.push(fp);
    assert.equal(swarmBridge.countJsonlLines(fp), 2);
  }

  readCalls = 0;
  assert.equal(swarmBridge.countJsonlLines(manyFiles[134]), 2);
  assert.equal(readCalls, 0);

  assert.equal(swarmBridge.countJsonlLines(manyFiles[0]), 2);
  assert.ok(readCalls > 0);
});

test('R29-11.3: agent-collab-hub detects Windows -30000 offscreen minimization and flushes pending render on visibilitychange, focus, and resize', () => {
  const env = createCollabMockEnv({ screenX: 100, screenY: 80, visibilityState: 'visible' });
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const makeData = (turnCount) => ({
    agentCollabHub: {
      mainAgent: { role: 'Main', status: 'running', totalTokens: turnCount * 1000, turnCount, stepCount: turnCount * 2 },
      subagents: [{ id: 'sub-1', role: 'Worker', status: 'running', totalTokens: 500, turnCount: 1, stepCount: 2 }],
      delegatedTasks: [],
      interactionReceipts: [],
      collaborationTimeline: []
    }
  });

  const ctrl = env.renderAgentCollabInto(container, makeData(1), { lang: 'zh-CN', window: env.win });
  assert.equal(ctrl.getState().renderCount, 1);
  assert.equal(ctrl.getState().motionPaused, false);

  env.win.screenX = -29999;
  ctrl.update(makeData(2));
  assert.equal(ctrl.getState().renderCount, 2);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);

  env.win.screenX = -32000;
  ctrl.update(makeData(3));
  assert.equal(ctrl.getState().renderCount, 2);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);
  assert.equal(ctrl.getState().motionPaused, true);

  env.win.screenX = 120;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(ctrl.getState().renderCount, 3);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);
  assert.equal(ctrl.getState().motionPaused, false);

  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.getState().renderCount, 3);

  env.win.screenY = -30000;
  ctrl.setLang('en');
  assert.equal(ctrl.getState().renderCount, 3);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);
  assert.equal(ctrl.getState().motionPaused, true);

  env.win.screenY = 60;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.getState().renderCount, 4);
  assert.equal(ctrl.getState().lang, 'en');
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);

  env.doc.visibilityState = 'hidden';
  env.doc.hidden = true;
  ctrl.setActive(false);
  ctrl.setActive(true);
  assert.equal(ctrl.getState().renderCount, 4);
  assert.equal(ctrl.getState().pendingRenderOnVisible, true);

  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getState().renderCount, 5);
  assert.equal(ctrl.getState().pendingRenderOnVisible, false);

  ctrl.cleanup();
  assert.equal(env.win.getListenerCount('focus'), 0);
  assert.equal(env.win.getListenerCount('resize'), 0);
  assert.equal(env.doc.getListenerCount('visibilitychange'), 0);
});

test('R29-10.1: theme-tri-switch converges pendingSyncMode after transition, defers hidden/-30000/suspended onScheme probes & canvas redraws, and observes 6 ancestor layers', () => {
  const triMod = loadThemeTriSwitchModule();
  const env = createTriSwitchMockEnv({ screenX: 100, screenY: 100, prefersLight: false });

  let ancestorRoot = env.doc.body;
  const ancestors = [];
  for (let i = 1; i <= 6; i += 1) {
    const layer = env.doc.createElement('div');
    layer.id = `layer-${i}`;
    ancestorRoot.appendChild(layer);
    ancestors.push(layer);
    ancestorRoot = layer;
  }

  let selectedMode = 'dark';
  const sw = triMod.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'Auto', light: 'Light' },
    getMode: () => selectedMode,
    onSelect: (m) => { selectedMode = m; }
  });
  ancestorRoot.appendChild(sw.host);
  env.stepTime(16);

  sw.choose('auto');
  assert.equal(sw.getState().mode, 'auto');
  assert.equal(sw.getState().animating, true);

  env.stepTime(80);
  assert.equal(sw.getState().animating, true);
  sw.sync('light', 'light');
  assert.equal(sw.getState().pendingSyncMode, 'light');
  assert.equal(sw.getState().mode, 'auto');

  env.stepTime(280);
  assert.equal(sw.getState().animating, false);
  assert.equal(sw.getState().pendingSyncMode, null);
  assert.equal(sw.getState().mode, 'light');
  assert.equal(sw.getState().progress, 1);
  assert.equal(sw.host.getAttribute('data-mode'), 'light');

  sw.choose('dark');
  env.stepTime(64);
  sw.sync('light', 'light');
  assert.equal(sw.getState().pendingSyncMode, 'light');
  sw.sync('dark', 'dark');
  assert.equal(sw.getState().pendingSyncMode, null);
  env.stepTime(280);
  assert.equal(sw.getState().mode, 'dark');

  sw.sync('auto', 'dark');
  env.stepTime(260);
  assert.equal(sw.getState().mode, 'auto');
  assert.equal(sw.host.getAttribute('data-effective'), 'dark');

  env.win.screenX = -32000;
  env.win.dispatchEvent({ type: 'blur' });
  env.stepTime(100);
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'true');

  env.resetMetrics();
  env.setSchemeLight(true);
  env.stepTime(500);
  assert.equal(env.getMetrics().computedStyleCalls, 0);
  assert.equal(env.getMetrics().canvasDrawCalls, 0);
  assert.equal(sw.getState().pendingSchemeRefresh, true);

  env.win.screenX = 120;
  env.win.dispatchEvent({ type: 'focus' });
  assert.ok(env.getMetrics().computedStyleCalls > 0);
  assert.ok(env.getMetrics().canvasDrawCalls > 0);
  assert.equal(sw.host.getAttribute('data-effective'), 'light');
  assert.equal(sw.getState().pendingSchemeRefresh, false);

  sw.suspend();
  env.resetMetrics();
  env.setSchemeLight(false);
  env.stepTime(500);
  assert.equal(env.getMetrics().computedStyleCalls, 0);
  assert.equal(env.getMetrics().canvasDrawCalls, 0);
  assert.equal(sw.getState().pendingSchemeRefresh, true);

  sw.resume();
  assert.ok(env.getMetrics().computedStyleCalls > 0);
  assert.ok(env.getMetrics().canvasDrawCalls > 0);
  assert.equal(sw.host.getAttribute('data-effective'), 'dark');

  const topSixthAncestor = ancestors[0];
  assert.equal(ancestors.length, 6);
  env.resetMetrics();
  topSixthAncestor.style.backgroundColor = 'rgb(242, 244, 248)';
  topSixthAncestor.setAttribute('data-theme', 'light');
  env.stepTime(250);
  assert.ok(env.getMetrics().computedStyleCalls > 0);

  sw.dispose();
});

test('R29-10.2: sidebar-account short-circuits both hidden checks at -30000, clamps 2.43.1 right-pane .agy-sheet popovers to viewport, mutually closes quotaCardOpen, and preserves 32-flag 3D wheel & HK flag', () => {
  const env = createSidebarMockEnv();
  try {
    const leftSidebar = env.doc.createElement('aside');
    leftSidebar.setAttribute('data-testid', 'left-sidebar');
    leftSidebar._rect = { left: 0, top: 36, right: 240, bottom: 800, width: 240, height: 764 };
    const nativeSettingsBtn = env.doc.createElement('button');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    leftSidebar.appendChild(nativeSettingsBtn);
    env.doc.body.appendChild(leftSidebar);

    const rightSheet = env.doc.createElement('div');
    rightSheet.className = 'agy-sheet';
    rightSheet._rect = { left: 680, top: 36, right: 1420, bottom: 840, width: 740, height: 804 };
    const rightTopAcctBtn = env.doc.createElement('button');
    rightTopAcctBtn.setAttribute('data-testid', 'sidebar-account-button');
    rightTopAcctBtn._rect = { left: 1180, top: 44, right: 1272, bottom: 72, width: 92, height: 28 };
    const rightEdgeLowBtn = env.doc.createElement('button');
    rightEdgeLowBtn._rect = { left: 1210, top: 760, right: 1274, bottom: 790, width: 64, height: 30 };
    rightSheet.appendChild(rightTopAcctBtn);
    rightSheet.appendChild(rightEdgeLowBtn);
    env.doc.body.appendChild(rightSheet);

    let currentLang = 'zh-TW';
    let profileHomeCalls = 0;
    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        lang: currentLang,
        theme: 'dark',
        account: { name: 'Elvis', email: 'elvis@example.com', planLabel: 'Google AI Ultra' },
        accounts: [
          { name: 'Elvis', email: 'elvis@example.com', isActive: true, planLabel: 'Google AI Ultra' },
          { name: 'Backup', email: 'backup@example.com', isActive: false, planLabel: 'Free' }
        ],
        quotaView: {
          currentModel: { productLabel: 'Gemini Carbon', poolKey: 'gemini_main' },
          pools: [{
            poolKey: 'gemini_main',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.82, countdownText: '3h' },
              { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '4d' }
            ]
          }]
        }
      }),
      onSelectLanguage: (code) => { currentLang = code; },
      onOpenProfileHome: () => { profileHomeCalls += 1; }
    });

    assert.equal(ctrl.start({ watchDom: false }), true);
    const hostEl = ctrl.getHostElement();
    const sr = ctrl.getShadowRoot();
    const popHost = ctrl.getPopoverHostElement();
    const popSr = ctrl.getPopoverShadowRoot();
    const pop = popSr.getElementById('ag-sa-popover');
    pop.offsetWidth = 274;
    pop.offsetHeight = 340;
    pop._rect = { left: 0, top: 0, right: 274, bottom: 340, width: 274, height: 340 };

    env.win.screenX = -32000;
    ctrl.scheduleSync({ forceScan: true });
    assert.equal(ctrl.getStateForTest().hasSyncTimer, false);
    leftSidebar._rect = { left: 0, top: 36, right: 72, bottom: 800, width: 72, height: 764 };
    hostEl._rect = { left: 8, top: 720, right: 64, bottom: 760, width: 56, height: 40 };
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(ctrl.getStateForTest().compactMode, false);

    env.win.screenX = 80;
    env.win.dispatchEvent({ type: 'focus' });
    assert.equal(ctrl.getStateForTest().compactMode, true);

    env.win.screenY = -30000;
    leftSidebar._rect = { left: 0, top: 36, right: 240, bottom: 800, width: 240, height: 764 };
    hostEl._rect = { left: 12, top: 720, right: 224, bottom: 760, width: 212, height: 40 };
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(ctrl.getStateForTest().compactMode, true);

    env.win.screenY = 40;
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(ctrl.getStateForTest().compactMode, false);

    assert.equal(ctrl.openMenu(rightEdgeLowBtn), true);
    const lowLeft = parseFloat(pop.style.left);
    const lowBottom = parseFloat(pop.style.bottom);
    const lowWidth = parseFloat(popHost.style.width);
    const lowTop = parseFloat(popHost.style.top);
    const lowHeight = parseFloat(popHost.style.height);
    assert.ok(lowLeft >= 688, `expected left(${lowLeft}) >= rightSheet.left + 8`);
    assert.ok(lowLeft + lowWidth <= env.win.innerWidth - 8, `expected right(${lowLeft + lowWidth}) <= vw - 8`);
    assert.ok(lowTop >= 44 && lowTop + lowHeight <= env.win.innerHeight - 8);
    assert.ok(lowBottom >= 8);
    ctrl.closeMenu(false, true);

    assert.equal(ctrl.openMenu(rightTopAcctBtn), true);
    const topAnchorLeft = parseFloat(pop.style.left);
    const topAnchorTop = parseFloat(popHost.style.top);
    const topAnchorW = parseFloat(popHost.style.width);
    const topAnchorH = parseFloat(popHost.style.height);
    assert.ok(topAnchorLeft >= 688 && topAnchorLeft + topAnchorW <= env.win.innerWidth - 8);
    assert.ok(topAnchorTop >= 44 && topAnchorTop + topAnchorH <= env.win.innerHeight - 8);
    ctrl.closeMenu(false, true);

    const ringBtn = sr.getElementById('ag-sa-quota-ring');
    const trig = sr.getElementById('ag-sa-trigger');
    const avatarBtn = sr.getElementById('ag-sa-avatar-btn');
    const anchorEl = sr.getElementById('ag-sa-anchor');
    ringBtn._rect = { left: 170, top: 726, right: 190, bottom: 746, width: 20, height: 20 };

    ringBtn.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, true);
    avatarBtn.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
    assert.equal(profileHomeCalls, 1);

    ringBtn.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, true);
    anchorEl.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);

    ringBtn.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, true);
    trig.click();
    assert.equal(ctrl.getStateForTest().quotaCardOpen, false);
    assert.equal(ctrl.getStateForTest().menuOpen, true);

    const langPreviewBefore = popSr.getElementById('ag-sa-lang-preview');
    assert.equal(langPreviewBefore.hidden, true);
    const popStyleCss = popSr.querySelector('style')?.textContent || '';
    assert.match(popStyleCss, /#ag-sa-lang-preview[\s\S]*?display:\s*none\s*!important/);

    const actLangBtn = popSr.getElementById('ag-sa-act-language');
    actLangBtn.click();
    const langView = popSr.getElementById('ag-sa-language-view');
    assert.equal(langView.hidden, false);
    assert.equal(langView.classList.contains('sa-language-wheel-overlay'), true);

    const wheelItems = langView.querySelectorAll('.sa-lw-item');
    assert.equal(wheelItems.length, 32);
    for (const item of wheelItems) {
      const fc = item.getAttribute('data-flag-code');
      assert.ok(fc && fc !== 'AUTO');
    }
    const hkFlag = langView.querySelector('[data-lang-code="zh-TW"]');
    assert.ok(hkFlag);
    assert.equal(hkFlag.getAttribute('data-flag-code'), 'HK');

    const vpEl = langView.querySelector('#ag-sa-lw-viewport');
    env.win.screenX = -32000;
    vpEl.dispatchEvent({ type: 'wheel', deltaY: 120, deltaMode: 0 });
    assert.equal(env.getPendingWheelRafCount(), 0);
    env.win.screenX = 80;

    const pillEl = langView.querySelector('#ag-sa-lw-pill');
    pillEl.click();
    assert.equal(popSr.getElementById('ag-sa-lang-preview').hidden, true);

    ctrl.dispose();
  } finally {
    env.restore();
  }
});
