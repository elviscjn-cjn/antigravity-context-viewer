'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');
const AGInsightsAndViews = require('../src/renderer/insights-and-views');

function loadI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const fileName of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'))) {
    bundles[fileName.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, fileName), 'utf8'));
  }
  const marker = '\x2f* @INSERT_PANEL_LOCALES *\x2f {}';
  const patched = i18nSrc.replace(marker, () => JSON.stringify(bundles));
  const sandbox = {
    console,
    Intl,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Object,
    Array,
    RegExp,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Date,
    window: {},
    globalThis: {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(
    `${patched}\nthis.__I18N_API__ = { PANEL_LANGUAGES, normalizePanelLanguage, isRtlPanelLanguage, getPanelDateLocale, localizeDictForLang, tForLang: (lng, key, vars) => { const prev = currentPanelLanguage; currentPanelLanguage = normalizePanelLanguage(lng); try { return t(key, vars); } finally { currentPanelLanguage = prev; } } };`,
    sandbox
  );
  return sandbox.__I18N_API__;
}

function withGlobalI18nHooks(i18nApi, fn) {
  const keys = [
    '__AG_NORMALIZE_PANEL_LANG__',
    '__AG_LOCALIZE_DICT__',
    '__AG_IS_RTL_PANEL_LANG__',
    '__AG_GET_PANEL_DATE_LOCALE__',
    '__AG_T_FOR_LANG__'
  ];
  const saved = {};
  for (const k of keys) saved[k] = globalThis[k];
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = i18nApi.normalizePanelLanguage;
  globalThis.__AG_LOCALIZE_DICT__ = i18nApi.localizeDictForLang;
  globalThis.__AG_IS_RTL_PANEL_LANG__ = i18nApi.isRtlPanelLanguage;
  globalThis.__AG_GET_PANEL_DATE_LOCALE__ = i18nApi.getPanelDateLocale;
  globalThis.__AG_T_FOR_LANG__ = i18nApi.tForLang;
  try {
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete globalThis[k];
      else globalThis[k] = saved[k];
    }
  }
}

function createSmoothMockDom(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = new Set();
  const resizeObservers = new Set();
  let rafSeq = 1;
  const rafCallbacks = new Map();
  let viewportW = Number(opts.width || 1280);
  let viewportH = Number(opts.height || 860);

  function addEv(store, type, fn, capture) {
    const k = `${type}:${Boolean(capture)}`;
    if (!store.has(k)) store.set(k, new Set());
    store.get(k).add(fn);
  }

  function removeEv(store, type, fn, capture) {
    const k = `${type}:${Boolean(capture)}`;
    const set = store.get(k);
    if (!set) return;
    set.delete(fn);
    if (!set.size) store.delete(k);
  }

  function countEv(store) {
    let total = 0;
    for (const s of store.values()) total += s.size;
    return total;
  }

  function dispatchEv(store, rawEv) {
    const ev = {
      type: rawEv?.type || '',
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.propagationStopped = true; this.immediateStopped = true; },
      ...rawEv
    };
    for (const cap of [true, false]) {
      const set = store.get(`${ev.type}:${cap}`);
      if (!set) continue;
      for (const fn of Array.from(set)) {
        if (ev.immediateStopped) break;
        fn(ev);
      }
      if (ev.propagationStopped) break;
    }
    return ev;
  }

  function notifyAttrMutation(target, attributeName) {
    for (const obs of Array.from(mutationObservers)) {
      if (!obs.active) continue;
      for (const rec of obs.targets) {
        if (rec.node === target && rec.options?.attributes) {
          const filter = rec.options.attributeFilter;
          if (!Array.isArray(filter) || filter.includes(attributeName)) {
            obs.cb([{ type: 'attributes', target, attributeName }], obs);
          }
        }
      }
    }
  }

  function triggerResizeFor(target) {
    for (const obs of Array.from(resizeObservers)) {
      if (!obs.active) continue;
      if (!target || obs.targets.has(target)) {
        obs.cb([{ target: target || null }], obs);
      }
    }
  }

  function decodeEntities(raw) {
    return String(raw || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function makeStyleProxy(ownerEl) {
    const map = new Map();
    return new Proxy({
      setProperty(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        map.set(key, val);
        this[key] = val;
        const camel = key.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (camel !== key) this[camel] = val;
        notifyAttrMutation(ownerEl, 'style');
      },
      getPropertyValue(k) {
        const key = String(k);
        return map.has(key) ? map.get(key) : (this[key] || '');
      },
      removeProperty(k) {
        const key = String(k);
        map.delete(key);
        delete this[key];
        notifyAttrMutation(ownerEl, 'style');
      }
    }, {
      set(target, prop, value) {
        const val = String(value ?? '');
        target[prop] = val;
        if (typeof prop === 'string') {
          map.set(prop, val);
          const kebab = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          if (kebab !== prop) map.set(kebab, val);
          if (prop === 'cssText') {
            for (const chunk of val.split(';')) {
              const idx = chunk.indexOf(':');
              if (idx > 0) {
                const ck = chunk.slice(0, idx).trim();
                const cv = chunk.slice(idx + 1).trim();
                map.set(ck, cv);
                target[ck] = cv;
              }
            }
          }
          notifyAttrMutation(ownerEl, 'style');
        }
        return true;
      }
    });
  }

  function matchesSingle(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchesSingle(el, p));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchesSingle(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (cur && !matchesSingle(cur, parts[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    }
    let rest = parts[0];
    const negs = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      negs.push(inner);
      return '';
    });
    for (const n of negs) {
      if (matchesSingle(el, n)) return false;
    }
    const attrs = [];
    rest = rest.replace(/\[([^\]=*^]+)(?:(\^?=|\*=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, op, v1, v2, v3) => {
      const expected = v1 !== undefined ? v1 : (v2 !== undefined ? v2 : v3);
      attrs.push([k.trim(), op || null, expected]);
      return '';
    });
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    const clsMatches = Array.from(rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
    const tag = rest.replace(/#[a-zA-Z0-9_-]+/g, '').replace(/\.[a-zA-Z0-9_-]+/g, '').trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    if (idMatch && el.id !== idMatch[1]) return false;
    for (const c of clsMatches) {
      if (!el.classList.contains(c)) return false;
    }
    for (const [k, op, expected] of attrs) {
      if (k === 'hidden') {
        if (!(el.hidden || el.hasAttribute('hidden'))) return false;
        continue;
      }
      if (!el.hasAttribute(k)) return false;
      const actual = String(el.getAttribute(k) ?? '');
      if (op === '=' && actual !== String(expected)) return false;
      if (op === '*=' && !actual.includes(String(expected))) return false;
      if (op === '^=' && !actual.startsWith(String(expected))) return false;
    }
    return true;
  }

  function parseHtml(html, ownerDoc) {
    const roots = [];
    const stack = [];
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'path', 'line', 'circle', 'rect', 'stop', 'polygon', 'polyline']);
    const re = /<\/?([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = re.exec(String(html || ''))) !== null) {
      const full = m[0];
      if (m[3] !== undefined) {
        const txt = decodeEntities(m[3]);
        if (stack.length > 0 && txt) {
          stack[stack.length - 1]._ownText += txt;
        }
        continue;
      }
      const tag = m[1];
      const attrRaw = m[2] || '';
      if (full.startsWith('</')) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tagName.toLowerCase() === tag.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const node = createEl(tag, ownerDoc);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrRaw)) !== null) {
        const ak = am[1];
        const av = decodeEntities(am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : '')));
        if (ak === 'style') {
          node.style.cssText = av;
        } else {
          node.setAttribute(ak, av);
        }
      }
      if (stack.length > 0) stack[stack.length - 1].appendChild(node);
      else roots.push(node);
      const isSelfClose = full.endsWith('/>') || voidTags.has(tag.toLowerCase());
      if (!isSelfClose) stack.push(node);
    }
    return roots;
  }

  function serializeNode(el) {
    return el.children.map((c) => {
      const attrStr = Array.from(c._attrs.entries()).map(([k, v]) => ` ${k}="${v}"`).join('');
      const inner = c.children.length ? serializeNode(c) : c._ownText;
      return `<${c.tagName.toLowerCase()}${attrStr}>${inner}</${c.tagName.toLowerCase()}>`;
    }).join('');
  }

  function createEl(tag, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    let hiddenVal = false;
    let customRect = null;
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      ownerDocument: ownerDoc,
      _attrs: attrs,
      children: [],
      parentElement: null,
      parentNode: null,
      _ownText: '',
      _rawHtml: '',
      disabled: false,
      value: '',
      checked: false,
      title: '',
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 600,
      scrollWidth: 960,
      clientWidth: 960,
      clientHeight: 600,
      offsetWidth: 180,
      offsetHeight: 32,
      offsetLeft: 0,
      offsetTop: 0,
      dataset: {},
      style: null,
      get hidden() { return hiddenVal; },
      set hidden(v) {
        const next = Boolean(v);
        if (hiddenVal !== next) {
          hiddenVal = next;
          if (next) attrs.set('hidden', '');
          else attrs.delete('hidden');
          notifyAttrMutation(el, 'hidden');
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === ownerDoc.body || cur === ownerDoc.head || cur === ownerDoc.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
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
        attrs.set('class', Array.from(classes).join(' '));
        notifyAttrMutation(el, 'class');
      },
      classList: {
        add(...cs) {
          for (const c of cs) if (c) classes.add(c);
          attrs.set('class', Array.from(classes).join(' '));
          notifyAttrMutation(el, 'class');
        },
        remove(...cs) {
          for (const c of cs) classes.delete(c);
          attrs.set('class', Array.from(classes).join(' '));
          notifyAttrMutation(el, 'class');
        },
        toggle(c, force) {
          const on = force !== undefined ? Boolean(force) : !classes.has(c);
          if (on) classes.add(c);
          else classes.delete(c);
          attrs.set('class', Array.from(classes).join(' '));
          notifyAttrMutation(el, 'class');
          return on;
        },
        contains(c) { return classes.has(c); }
      },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get textContent() {
        if (!el.children.length) return el._ownText;
        return el._ownText + el.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        for (const c of el.children) { c.parentElement = null; c.parentNode = null; }
        el.children = [];
        el._rawHtml = '';
        el._ownText = String(v ?? '');
      },
      get innerHTML() {
        return el.children.length ? serializeNode(el) : (el._rawHtml || el._ownText);
      },
      set innerHTML(v) {
        for (const c of el.children) { c.parentElement = null; c.parentNode = null; }
        el.children = [];
        el._ownText = '';
        el._rawHtml = String(v ?? '');
        for (const p of parseHtml(el._rawHtml, ownerDoc)) el.appendChild(p);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        if (key === 'class') { el.className = val; return; }
        if (key === 'hidden') { hiddenVal = true; attrs.set('hidden', val); notifyAttrMutation(el, 'hidden'); return; }
        if (key === 'value') el.value = val;
        if (key === 'viewBox') {
          const nums = val.split(/\s+/).map(Number);
          if (nums.length === 4 && nums.every(Number.isFinite)) {
            el.viewBox = { baseVal: { x: nums[0], y: nums[1], width: nums[2], height: nums[3] } };
          }
        }
        attrs.set(key, val);
        notifyAttrMutation(el, key);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        if (k === 'hidden') return Boolean(hiddenVal || attrs.has('hidden'));
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') hiddenVal = false;
        notifyAttrMutation(el, key);
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.parentElement.removeChild(ch);
        ch.parentElement = el;
        ch.parentNode = el;
        el.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.parentElement.removeChild(ch);
        ch.parentElement = el;
        ch.parentNode = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentElement = null;
          ch.parentNode = null;
        }
        return ch;
      },
      replaceChildren(...nodes) {
        while (el.firstChild) el.removeChild(el.firstChild);
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) { return matchesSingle(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSingle(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (matchesSingle(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn, cap) { addEv(listeners, type, fn, cap); },
      removeEventListener(type, fn, cap) { removeEv(listeners, type, fn, cap); },
      dispatchEvent(rawEv) {
        const ev = {
          type: rawEv?.type || 'click',
          target: rawEv?.target || el,
          currentTarget: el,
          bubbles: rawEv?.bubbles !== false,
          clientX: rawEv?.clientX ?? 180,
          clientY: rawEv?.clientY ?? 120,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          ...rawEv
        };
        let cur = el;
        while (cur) {
          ev.currentTarget = cur;
          for (const cap of [true, false]) {
            const set = cur._getListeners?.().get(`${ev.type}:${cap}`);
            if (set) {
              for (const fn of Array.from(set)) fn(ev);
            }
          }
          if (!ev.bubbles || ev.propagationStopped) break;
          cur = cur.parentElement;
        }
        return true;
      },
      _getListeners() { return listeners; },
      click() { el.dispatchEvent({ type: 'click', target: el, bubbles: true }); },
      focus() { ownerDoc.activeElement = el; },
      setRect(r) {
        customRect = r ? { ...r } : null;
        if (customRect && Number.isFinite(customRect.width)) el.clientWidth = customRect.width;
        if (customRect && Number.isFinite(customRect.height)) el.clientHeight = customRect.height;
      },
      getBoundingClientRect() {
        if (customRect) {
          const w = Number(customRect.width ?? 0);
          const h = Number(customRect.height ?? 0);
          const l = Number(customRect.left ?? 0);
          const t = Number(customRect.top ?? 0);
          return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
        }
        const w = el.viewBox?.baseVal?.width || el.clientWidth || viewportW;
        const h = el.viewBox?.baseVal?.height || el.clientHeight || 480;
        return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
      }
    };
    el.style = makeStyleProxy(el);
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.active = false;
    }
    observe(node, options = {}) {
      this.active = true;
      this.targets.push({ node, options });
      mutationObservers.add(this);
    }
    disconnect() {
      this.active = false;
      this.targets = [];
      mutationObservers.delete(this);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.active = false;
    }
    observe(node) {
      this.active = true;
      this.targets.add(node);
      resizeObservers.add(this);
    }
    unobserve(node) {
      this.targets.delete(node);
    }
    disconnect() {
      this.active = false;
      this.targets.clear();
      resizeObservers.delete(this);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return createEl(tag, doc); },
    createElementNS(_ns, tag) { return createEl(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, cap) { addEv(docListeners, type, fn, cap); },
    removeEventListener(type, fn, cap) { removeEv(docListeners, type, fn, cap); },
    dispatchEvent(ev) { return dispatchEv(docListeners, ev); },
    execCommand() { return true; }
  };
  doc.documentElement = createEl('html', doc);
  doc.head = createEl('head', doc);
  doc.body = createEl('body', doc);
  doc.body.clientWidth = viewportW;
  doc.body.clientHeight = viewportH;
  doc.documentElement.clientWidth = viewportW;
  doc.documentElement.clientHeight = viewportH;
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: viewportW,
    innerHeight: viewportH,
    screenX: 0,
    screenY: 0,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    performance: { now: () => performance.now() },
    addEventListener(type, fn, cap) { addEv(winListeners, type, fn, cap); },
    removeEventListener(type, fn, cap) { removeEv(winListeners, type, fn, cap); },
    dispatchEvent(ev) { return dispatchEv(winListeners, ev); },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafCallbacks.delete(id);
    },
    getComputedStyle(node) {
      const disp = node?.style?.display || 'block';
      const vis = node?.style?.visibility || 'visible';
      const isLight = doc.documentElement.getAttribute('data-theme') === 'light';
      return {
        display: disp,
        visibility: vis,
        backgroundColor: isLight ? 'rgb(255, 255, 255)' : 'rgb(21, 21, 24)',
        getPropertyValue(k) {
          if (k === '--background') return isLight ? '#ffffff' : '#151518';
          return node?.style?.getPropertyValue?.(k) || '';
        }
      };
    },
    matchMedia() { return { matches: false }; },
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval
  };
  doc.defaultView = win;

  function flushRaf(ts = performance.now()) {
    let guard = 0;
    while (rafCallbacks.size > 0 && guard < 16) {
      const batch = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      for (const [, cb] of batch) cb(ts);
      guard += 1;
    }
  }

  return {
    doc,
    win,
    flushRaf,
    triggerResizeFor,
    getActiveCounts: () => ({
      docListeners: countEv(docListeners),
      winListeners: countEv(winListeners),
      mutationObservers: mutationObservers.size,
      resizeObservers: resizeObservers.size,
      pendingRafs: rafCallbacks.size
    })
  };
}

function scanRegularCommentsLexical(sourceText) {
  const s = String(sourceText || '');
  const len = s.length;
  const lineCommentSlash = '\x2f\x2f';
  const blockOpen = '\x2f*';
  const blockClose = '*\x2f';
  const htmlOpen = '<' + '!--';
  const htmlClose = '--' + '>';
  const hits = [];
  let i = 0;
  let line = 1;
  let prevSigToken = '(';

  const canStartRegex = (tok) => {
    if (!tok) return true;
    if (['(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>'].includes(tok)) {
      return true;
    }
    return ['return', 'throw', 'case', 'typeof', 'void', 'delete', 'in', 'of', 'instanceof', 'new', 'yield', 'await', 'else'].includes(tok);
  };

  const scanTemplateExpr = (startIdx) => {
    let idx = startIdx;
    let depth = 1;
    while (idx < len && depth > 0) {
      const ch = s[idx];
      if (ch === '\n') { line += 1; idx += 1; continue; }
      if (s.startsWith(lineCommentSlash, idx)) {
        hits.push({ kind: 'js-line', line });
        idx += 2;
        while (idx < len && s[idx] !== '\n') idx += 1;
        continue;
      }
      if (s.startsWith(blockOpen, idx)) {
        hits.push({ kind: 'js-block', line });
        idx += 2;
        while (idx < len && !s.startsWith(blockClose, idx)) {
          if (s[idx] === '\n') line += 1;
          idx += 1;
        }
        idx += 2;
        continue;
      }
      if (ch === "'" || ch === '"') {
        const q = ch;
        idx += 1;
        while (idx < len) {
          if (s[idx] === '\\') { if (s[idx + 1] === '\n') line += 1; idx += 2; continue; }
          if (s[idx] === '\n') line += 1;
          if (s[idx] === q) { idx += 1; break; }
          idx += 1;
        }
        continue;
      }
      if (ch === '`') {
        idx = scanTemplateLiteral(idx + 1);
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      idx += 1;
    }
    return idx;
  };

  const scanTemplateLiteral = (startIdx) => {
    let idx = startIdx;
    while (idx < len) {
      if (s[idx] === '\\') {
        if (s[idx + 1] === '\n') line += 1;
        idx += 2;
        continue;
      }
      if (s.startsWith(htmlOpen, idx)) {
        hits.push({ kind: 'html-comment', line });
        const endHtml = s.indexOf(htmlClose, idx + 4);
        if (endHtml < 0) return len;
        for (let k = idx; k < endHtml + 3; k++) if (s[k] === '\n') line += 1;
        idx = endHtml + 3;
        continue;
      }
      if (s[idx] === '$' && s[idx + 1] === '{') {
        idx = scanTemplateExpr(idx + 2);
        continue;
      }
      if (s[idx] === '\n') line += 1;
      if (s[idx] === '`') return idx + 1;
      idx += 1;
    }
    return idx;
  };

  while (i < len) {
    const ch = s[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (s.startsWith(lineCommentSlash, i)) {
      hits.push({ kind: 'js-line', line });
      i += 2;
      while (i < len && s[i] !== '\n') i += 1;
      continue;
    }
    if (s.startsWith(blockOpen, i)) {
      hits.push({ kind: 'js-block', line });
      i += 2;
      while (i < len && !s.startsWith(blockClose, i)) {
        if (s[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    if (s.startsWith(htmlOpen, i)) {
      hits.push({ kind: 'html-comment', line });
      i += 4;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (s[i] === '\\') {
          if (s[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (s[i] === '\n') line += 1;
        if (s[i] === q) { i += 1; break; }
        i += 1;
      }
      prevSigToken = 'str';
      continue;
    }
    if (ch === '`') {
      i = scanTemplateLiteral(i + 1);
      prevSigToken = 'tpl';
      continue;
    }
    if (ch === '/' && canStartRegex(prevSigToken)) {
      i += 1;
      let inClass = false;
      while (i < len) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === '[') inClass = true;
        else if (s[i] === ']') inClass = false;
        else if (s[i] === '/' && !inClass) { i += 1; break; }
        else if (s[i] === '\n') { line += 1; break; }
        i += 1;
      }
      while (i < len && /[a-z]/i.test(s[i])) i += 1;
      prevSigToken = 'regex';
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(s[i])) i += 1;
      prevSigToken = s.slice(start, i);
      continue;
    }
    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9a-fA-FxXoObBeE._]/.test(s[i])) i += 1;
      prevSigToken = 'num';
      continue;
    }
    prevSigToken = ch;
    i += 1;
  }
  return hits;
}

test('1. 异常离群与休眠畸变样本稳健清洗：剔除 NaN/Infinity/0 耗时/空输出/休眠 TTFT/99999 tok/s 伪峰值，保持比例尺正常与优雅空状态', () => {
  const { doc, win } = createSmoothMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const validRecords = [
    {
      callId: 'valid-neon-1',
      source: 'desktop',
      accountScopeKey: 'acct-a',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T10:00:00Z'),
      inputTokens: 4000,
      cacheReadTokens: 12000,
      outputTokens: 950,
      durationSec: 11.2,
      ttftSec: 1.2,
      streamingSec: 10.0,
      tps: 84.8,
      streamingTps: 95.0,
      costUSD: 0.019,
      isPriced: true
    },
    {
      callId: 'valid-neon-2',
      source: 'desktop',
      accountScopeKey: 'acct-a',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T10:05:00Z'),
      inputTokens: 3600,
      outputTokens: 1000,
      durationSec: 10.0,
      ttftSec: 0,
      streamingSec: 10.0,
      tps: 100.0,
      streamingTps: 100.0,
      costUSD: 0.02,
      isPriced: true
    },
    {
      callId: 'valid-carbon-1',
      source: 'cli',
      accountScopeKey: 'acct-a',
      model: 'Gemini 4 Carbon (Medium)',
      modelKey: 'gemini-4-carbon',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T10:10:00Z'),
      inputTokens: 2800,
      outputTokens: 760,
      durationSec: 11.0,
      ttftSec: 1.0,
      streamingSec: 10.0,
      tps: 69.1,
      streamingTps: 76.0,
      costUSD: 0.009,
      isPriced: true
    }
  ];

  const dirtyOutliers = [
    {
      callId: 'dirty-nan-dur',
      source: 'desktop',
      model: 'Gemini 4 Carbon (Medium)',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:01:00Z'),
      outputTokens: 500,
      durationSec: NaN,
      ttftSec: 0.8,
      streamingTps: 88
    },
    {
      callId: 'dirty-inf-tps',
      source: 'desktop',
      model: 'Gemini 4 Carbon (Medium)',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:02:00Z'),
      outputTokens: 500,
      durationSec: Infinity,
      ttftSec: Infinity,
      streamingTps: Infinity,
      tps: Infinity
    },
    {
      callId: 'dirty-zero-dur',
      source: 'desktop',
      model: 'Gemini 4 Carbon (Medium)',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:03:00Z'),
      outputTokens: 320,
      durationSec: 0,
      ttftSec: 0.2,
      streamingTps: 140
    },
    {
      callId: 'dirty-neg-dur',
      source: 'cli',
      model: 'Gemini 4 Neon (High)',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:04:00Z'),
      outputTokens: 400,
      durationSec: -2.5,
      ttftSec: 0.5,
      streamingTps: 90
    },
    {
      callId: 'dirty-zero-output',
      source: 'desktop',
      model: 'Gemini 4 Carbon (Medium)',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:05:00Z'),
      outputTokens: 0,
      durationSec: 1.8,
      ttftSec: 0.4,
      streamingTps: 210,
      tps: 180
    },
    {
      callId: 'dirty-neg-ttft',
      source: 'desktop',
      model: 'Gemini 4 Neon (High)',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:06:00Z'),
      outputTokens: 600,
      durationSec: 5.0,
      ttftSec: -0.3,
      streamingTps: 120
    },
    {
      callId: 'dirty-sleep-ttft',
      source: 'desktop',
      model: 'Gemini 4 Neon (High)',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:07:00Z'),
      outputTokens: 600,
      durationSec: 10.0,
      ttftSec: 11.2,
      streamingTps: 110
    },
    {
      callId: 'dirty-jitter-99999',
      source: 'cli',
      model: 'Outlier Ghost (High)',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:08:00Z'),
      outputTokens: 900,
      durationSec: 2.0,
      streamingSec: 0.5,
      ttftSec: 0.4,
      streamingTps: 99999,
      tps: 450
    },
    {
      callId: 'dirty-ms-clock-jitter',
      source: 'desktop',
      model: 'Gemini 4 Carbon (Medium)',
      effort: 'Medium',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T11:09:00Z'),
      outputTokens: 80,
      durationSec: 0.5,
      streamingSec: 0.001,
      ttftSec: 0.499
    }
  ];

  const ctrl = AGModelSpeedCompare.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: {
      speedRecords: [validRecords[0], validRecords[1], ...dirtyOutliers.slice(0, 5)],
      sessionCalls: [validRecords[2], ...dirtyOutliers.slice(5)]
    },
    filters: { todayStr: '2026-12-20', dateRange: 'all' }
  });

  const st = ctrl.getState();
  assert.equal(st.meta.validSpeedSamples, 3);
  assert.equal(st.modelCount, 2);

  const speedFills = host.querySelectorAll('[data-fill]').filter((el) => String(el.getAttribute('data-fill')).endsWith(':speed'));
  assert.equal(speedFills.length, 2);
  for (const fillEl of speedFills) {
    const rightStr = fillEl.style.getPropertyValue('--right');
    assert.equal(rightStr.includes('NaN'), false);
    assert.equal(rightStr.includes('Infinity'), false);
    const rightNum = parseFloat(rightStr);
    const widthPct = 100 - rightNum;
    assert.ok(widthPct >= 70, `正常模型进度条宽度不得被伪峰值压扁: widthPct=${widthPct}`);
  }

  for (const viewId of AGModelSpeedCompare.ALL_VIEW_IDS) {
    ctrl.setView(viewId);
    const txt = host.textContent;
    assert.equal(txt.includes('NaN'), false, `视图 ${viewId} 出现 NaN`);
    assert.equal(txt.includes('Infinity'), false, `视图 ${viewId} 出现 Infinity`);
    for (const fillEl of host.querySelectorAll('.ag-spd-bar-fill')) {
      const rightVal = fillEl.style.getPropertyValue('--right');
      assert.equal(rightVal.includes('NaN'), false);
      assert.equal(rightVal.includes('Infinity'), false);
      if (!fillEl.hasAttribute('data-progress')) {
        assert.notEqual(rightVal, '100%');
      }
    }
  }

  ctrl.setView('leaderboard');
  ctrl.update({
    records: {
      speedRecords: dirtyOutliers.slice(0, 5),
      sessionCalls: dirtyOutliers.slice(5)
    }
  });
  assert.equal(ctrl.getState().modelCount, 0);
  assert.ok(host.querySelector('[data-spd-insufficient="true"]'));
  assert.equal(host.querySelectorAll('.ag-spd-bar-fill').length, 0);
  assert.equal(host.textContent.includes('NaN'), false);
  assert.equal(host.textContent.includes('Infinity'), false);
  ctrl.destroy();

  const snap = AGInsightsAndViews.resolveUnifiedLedgerSnapshot({
    tokenData: {
      dailyMap: { '2026-12-20': { total: 50000, input: 20000, cache: 25000, output: 5000, calls: 3 } },
      speedRecords: [validRecords[0], ...dirtyOutliers],
      sessionCalls: [validRecords[2], ...dirtyOutliers]
    }
  }, { dateRange: 'all', todayStr: '2026-12-20' });

  assert.ok(Number.isFinite(snap.summary.avgTps));
  assert.ok(snap.summary.avgTps > 70 && snap.summary.avgTps < 110);
  assert.ok(Number.isFinite(snap.summary.avgTtftMs));
  assert.ok(snap.summary.avgTtftMs > 900 && snap.summary.avgTtftMs < 1500);
});

test('2. 1,500 条测速与洞察样本重复轮询命中 O(1) FNV-1a 短路 < 1.5ms，保持 DOM 节点同一引用与悬停零闪烁', () => {
  const { doc, win, flushRaf } = createSmoothMockDom();
  const speedHost = doc.createElement('div');
  doc.body.appendChild(speedHost);

  const models = [
    ['Gemini 4 Neon (High)', 'gemini-4-neon', 'High', 105, 1.1, 0.018],
    ['Gemini 4 Carbon (Medium)', 'gemini-4-carbon', 'Medium', 84, 0.85, 0.009],
    ['Gemini 3.8 Flash (Low)', 'gemini-3.8-flash', 'Low', 162, 0.45, 0.003]
  ];
  const build1500SpeedSamples = () => {
    const out = new Array(1500);
    const baseTs = Date.parse('2026-12-18T08:00:00Z');
    for (let i = 0; i < 1500; i++) {
      const m = models[i % models.length];
      out[i] = {
        callId: `spd-1500-${i}`,
        source: i % 3 === 0 ? 'cli' : 'desktop',
        accountScopeKey: 'acct-main',
        model: m[0],
        modelKey: m[1],
        effort: m[2],
        date: '2026-12-18',
        timestamp: baseTs + i * 3000,
        inputTokens: 3200 + (i % 50) * 20,
        cacheReadTokens: 16000 + (i % 40) * 100,
        outputTokens: 600 + (i % 30) * 15,
        durationSec: 6.8 + (i % 7) * 0.2,
        ttftSec: m[4] + (i % 5) * 0.05,
        streamingSec: 5.5 + (i % 6) * 0.15,
        tps: m[3] * 0.86,
        streamingTps: m[3] + (i % 9),
        costUSD: m[5],
        isPriced: true
      };
    }
    return out;
  };

  const samplesA = build1500SpeedSamples();
  const spdCtrl = AGModelSpeedCompare.mount(speedHost, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: { speedRecords: samplesA },
    filters: { todayStr: '2026-12-20', dateRange: 'all' }
  });

  const rowsBefore = speedHost.querySelectorAll('[data-row]');
  const kpiCardsBefore = speedHost.querySelectorAll('[data-spd-kpi-card]');
  const firstBarBefore = speedHost.querySelector('[data-spd-readout-bar]');
  assert.equal(rowsBefore.length, 3);
  assert.equal(kpiCardsBefore.length, 4);
  assert.ok(firstBarBefore);

  firstBarBefore.dispatchEvent({ type: 'pointerenter', clientX: 120, clientY: 60 });
  firstBarBefore.dispatchEvent({ type: 'pointermove', clientX: 140, clientY: 60 });
  flushRaf();
  const tooltipEl = speedHost.querySelector('[data-spd-tooltip]');
  assert.equal(tooltipEl.classList.contains('is-open'), true);

  spdCtrl.update({ records: { speedRecords: samplesA }, filters: { todayStr: '2026-12-20', dateRange: 'all' } });

  const ROUNDS = 20;
  const t0 = performance.now();
  for (let r = 0; r < ROUNDS; r++) {
    spdCtrl.update({
      lang: 'zh-CN',
      theme: 'dark',
      records: { speedRecords: samplesA },
      filters: { todayStr: '2026-12-20', dateRange: 'all' }
    });
  }
  const avgSameRefMs = (performance.now() - t0) / ROUNDS;
  assert.ok(avgSameRefMs < 1.5, `1,500 条测速样本轮询短路均值应 < 1.5ms，实测 ${avgSameRefMs.toFixed(3)}ms`);

  const clonedSamples = build1500SpeedSamples();
  const tClone0 = performance.now();
  spdCtrl.update({
    lang: 'zh-CN',
    theme: 'dark',
    records: { speedRecords: clonedSamples },
    filters: { todayStr: '2026-12-20', dateRange: 'all' }
  });
  const cloneShortCircuitMs = performance.now() - tClone0;
  assert.ok(cloneShortCircuitMs < 1.5, `1,500 条克隆样本 FNV-1a 短路应 < 1.5ms，实测 ${cloneShortCircuitMs.toFixed(3)}ms`);
  assert.ok(spdCtrl.getActiveDiagnostics().pollShortCircuitHits >= ROUNDS + 1);
  assert.equal(tooltipEl.classList.contains('is-open'), true);

  const rowsAfterPoll = speedHost.querySelectorAll('[data-row]');
  const kpisAfterPoll = speedHost.querySelectorAll('[data-spd-kpi-card]');
  for (let i = 0; i < rowsBefore.length; i++) assert.equal(rowsAfterPoll[i], rowsBefore[i]);
  for (let i = 0; i < kpiCardsBefore.length; i++) assert.equal(kpisAfterPoll[i], kpiCardsBefore[i]);
  assert.equal(speedHost.querySelector('[data-spd-readout-bar]'), firstBarBefore);

  const incrementalSamples = [
    ...clonedSamples,
    {
      callId: 'spd-1500-extra',
      source: 'desktop',
      accountScopeKey: 'acct-main',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      effort: 'High',
      date: '2026-12-20',
      timestamp: Date.parse('2026-12-20T15:00:00Z'),
      inputTokens: 4000,
      outputTokens: 1200,
      durationSec: 8.0,
      ttftSec: 0.9,
      streamingSec: 7.1,
      tps: 150,
      streamingTps: 169,
      costUSD: 0.022,
      isPriced: true
    }
  ];
  spdCtrl.update({
    records: { speedRecords: incrementalSamples },
    filters: { todayStr: '2026-12-20', dateRange: 'all' }
  });
  assert.equal(spdCtrl.getState().meta.validSpeedSamples, 1501);
  const rowsAfterInc = speedHost.querySelectorAll('[data-row]');
  const rowSetBefore = new Set(rowsBefore);
  for (const rNode of rowsAfterInc) assert.equal(rowSetBefore.has(rNode), true);
  assert.equal(tooltipEl.classList.contains('is-open'), true);
  spdCtrl.destroy();

  const sidebar = doc.createElement('aside');
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = 'Customizations';
  sidebar.appendChild(pluginsBtn);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const build1500InsightsPayload = () => {
    const sessions = new Array(200);
    const baseTs = Date.parse('2026-12-19T09:00:00Z');
    for (let i = 0; i < 200; i++) {
      sessions[i] = {
        sessionId: `sess-w45-${i}`,
        title: `工程会话 #${i}`,
        workspaceTag: i % 2 === 0 ? 'AntigravityContextViewer' : 'CoreEngine',
        source: i % 4 === 0 ? 'cli' : 'desktop',
        accountScopeKey: 'acct-main',
        date: '2026-12-19',
        updatedAt: baseTs + i * 10000,
        totalTokens: 80000 + i * 500,
        inputTokens: 20000 + i * 100,
        cacheReadTokens: 55000 + i * 350,
        outputTokens: 5000 + i * 50,
        costUSD: 0.12 + i * 0.002,
        callCount: 8,
        turnCount: 6,
        toolCount: 12,
        durationMs: 18000,
        ttftMs: 950,
        streamingTps: 98
      };
    }
    const speedRecs = build1500SpeedSamples().slice(0, 1300);
    return {
      revision: 'rev-1500',
      dailyMap: {
        '2026-12-18': { total: 4200000, input: 800000, cache: 3100000, output: 300000, costUSD: 9.4, sessions: 90, calls: 700 },
        '2026-12-19': { total: 5600000, input: 1100000, cache: 4100000, output: 400000, costUSD: 12.8, sessions: 110, calls: 800 }
      },
      summary: { grandTotalTokens: 9800000, apiCostUSD: 22.2, totalCalls: 1500, totalConversations: 200 },
      crossSessionInsights: {
        sessionArchives: sessions,
        topTools: [{ name: 'read_file', count: 420 }, { name: 'edit_file', count: 180 }],
        topSkills: [{ name: 'diagnosing-bugs', count: 24 }],
        topCommands: [{ name: 'node', count: 95 }]
      },
      speedRecords: speedRecs
    };
  };

  let liveTokenData = build1500InsightsPayload();
  const insCtrl = AGInsightsAndViews.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => liveTokenData
  });
  insCtrl.syncMount('zh-CN');
  insCtrl.openContextDetails();

  const pageEl = insCtrl.getPageEl();
  const kpiNodesBefore = pageEl.querySelectorAll('.ag-ci-kpi-card');
  const sessCardsBefore = pageEl.querySelectorAll('.ag-ci-session-card');
  assert.equal(kpiNodesBefore.length, 6);
  assert.equal(sessCardsBefore.length, 12);

  const hoverTarget = pageEl.querySelector('[data-ag-chart-hover]');
  assert.ok(hoverTarget);
  hoverTarget.dispatchEvent({ type: 'pointerover', target: hoverTarget, bubbles: true, clientX: 240, clientY: 160 });
  flushRaf();
  const hoverTip = doc.getElementById('ag-ci-hover-tip');
  assert.ok(hoverTip);
  assert.equal(hoverTip.hidden, false);
  assert.equal(hoverTip.classList.contains('is-visible'), true);

  insCtrl.syncMount('zh-CN');
  const tIns0 = performance.now();
  for (let r = 0; r < ROUNDS; r++) {
    insCtrl.syncMount('zh-CN');
  }
  const avgInsPollMs = (performance.now() - tIns0) / ROUNDS;
  assert.ok(avgInsPollMs < 1.5, `1,500 条洞察样本重复轮询应 < 1.5ms，实测 ${avgInsPollMs.toFixed(3)}ms`);

  liveTokenData = build1500InsightsPayload();
  const tInsClone0 = performance.now();
  insCtrl.syncMount('zh-CN');
  const insCloneMs = performance.now() - tInsClone0;
  assert.ok(insCloneMs < 1.5, `1,500 条洞察克隆样本 FNV-1a 短路应 < 1.5ms，实测 ${insCloneMs.toFixed(3)}ms`);
  assert.ok(insCtrl.getState().fullPageShortCircuitHits >= ROUNDS + 1);
  assert.equal(hoverTip.hidden, false);
  assert.equal(hoverTip.classList.contains('is-visible'), true);

  const kpiNodesAfter = pageEl.querySelectorAll('.ag-ci-kpi-card');
  const sessCardsAfter = pageEl.querySelectorAll('.ag-ci-session-card');
  for (let i = 0; i < 6; i++) assert.equal(kpiNodesAfter[i], kpiNodesBefore[i]);
  for (let i = 0; i < 12; i++) assert.equal(sessCardsAfter[i], sessCardsBefore[i]);

  insCtrl.destroy();
});

test('3. 32 语种与深浅主题即时切换（zh-CN -> en -> ja）、增量样本必刷、隐藏/0x0 容器惰性跳过与恢复可见补绘及销毁零泄漏', () => {
  const i18nApi = loadI18nRuntime();
  withGlobalI18nHooks(i18nApi, () => {
    const { doc, win, flushRaf, triggerResizeFor, getActiveCounts } = createSmoothMockDom();
    const baselineCounts = getActiveCounts();

    const hiddenHost = doc.createElement('div');
    hiddenHost.hidden = true;
    doc.body.appendChild(hiddenHost);

    const baseRecords = [
      {
        callId: 'lang-rec-1',
        source: 'desktop',
        model: 'Gemini 4 Neon (High)',
        effort: 'High',
        date: '2026-12-20',
        timestamp: Date.parse('2026-12-20T09:00:00Z'),
        inputTokens: 3000,
        outputTokens: 900,
        durationSec: 10.0,
        ttftSec: 1.0,
        streamingSec: 9.0,
        tps: 90,
        streamingTps: 100,
        costUSD: 0.015,
        isPriced: true
      }
    ];

    const spdCtrl = AGModelSpeedCompare.mount(hiddenHost, {
      document: doc,
      window: win,
      lang: 'zh-CN',
      records: baseRecords,
      filters: { todayStr: '2026-12-20', dateRange: 'all' }
    });

    assert.equal(spdCtrl.getActiveDiagnostics().pendingVisibleRender, true);
    assert.equal(hiddenHost.querySelectorAll('[data-row]').length, 0);

    const updatedRecords = [
      ...baseRecords,
      {
        callId: 'lang-rec-2',
        source: 'cli',
        model: 'Gemini 4 Carbon (Low)',
        effort: 'Low',
        date: '2026-12-20',
        timestamp: Date.parse('2026-12-20T09:10:00Z'),
        inputTokens: 2000,
        outputTokens: 720,
        durationSec: 7.0,
        ttftSec: 0.6,
        streamingSec: 6.4,
        tps: 102.8,
        streamingTps: 112.5,
        costUSD: 0.006,
        isPriced: true
      }
    ];
    spdCtrl.update({ records: updatedRecords });
    assert.equal(hiddenHost.querySelectorAll('[data-row]').length, 0);

    hiddenHost.hidden = false;
    flushRaf();
    assert.equal(spdCtrl.getActiveDiagnostics().pendingVisibleRender, false);
    assert.equal(hiddenHost.querySelectorAll('[data-row]').length, 2);

    hiddenHost.setRect({ left: 0, top: 0, width: 0, height: 0 });
    spdCtrl.update({
      lang: 'en',
      theme: 'light',
      records: [
        ...updatedRecords,
        {
          callId: 'lang-rec-3',
          source: 'desktop',
          model: 'Gemini 3.8 Flash (Medium)',
          effort: 'Medium',
          date: '2026-12-20',
          timestamp: Date.parse('2026-12-20T09:20:00Z'),
          inputTokens: 1500,
          outputTokens: 600,
          durationSec: 4.5,
          ttftSec: 0.5,
          streamingSec: 4.0,
          tps: 133.3,
          streamingTps: 150,
          costUSD: 0.002,
          isPriced: true
        }
      ]
    });
    assert.equal(spdCtrl.getActiveDiagnostics().pendingVisibleRender, true);
    assert.equal(hiddenHost.querySelectorAll('[data-row]').length, 2);

    hiddenHost.setRect({ left: 0, top: 0, width: 1080, height: 640 });
    triggerResizeFor(hiddenHost);
    flushRaf();
    assert.equal(spdCtrl.getActiveDiagnostics().pendingVisibleRender, false);
    assert.equal(hiddenHost.querySelectorAll('[data-row]').length, 3);
    assert.equal(hiddenHost.querySelector('.ag-spd-root').getAttribute('data-theme'), 'light');

    const enText = hiddenHost.textContent;
    assert.ok(enText.includes(AGModelSpeedCompare.getSpeedCompareCopy('en').viewLeaderboard));

    const rowNodeBeforeJa = hiddenHost.querySelector('[data-row]');
    spdCtrl.update({ lang: 'ja', theme: 'dark' });
    const jaCopy = AGModelSpeedCompare.getSpeedCompareCopy('ja');
    assert.ok(hiddenHost.textContent.includes(jaCopy.viewLeaderboard));
    assert.notEqual(jaCopy.viewLeaderboard, AGModelSpeedCompare.getSpeedCompareCopy('zh-CN').viewLeaderboard);
    assert.equal(hiddenHost.querySelector('.ag-spd-root').getAttribute('data-theme'), 'dark');
    assert.equal(hiddenHost.querySelector('[data-row]'), rowNodeBeforeJa);

    for (const item of i18nApi.PANEL_LANGUAGES) {
      assert.equal(AGModelSpeedCompare.resolveSpeedLang(item.code), item.code);
      const cp = AGModelSpeedCompare.getSpeedCompareCopy(item.code);
      assert.ok(cp && typeof cp.viewLeaderboard === 'string' && cp.viewLeaderboard.length > 0);
    }

    spdCtrl.destroy();
    const diag = spdCtrl.getActiveDiagnostics();
    assert.equal(diag.disposed, true);
    assert.equal(diag.activeGlobalListeners, 0);
    assert.equal(diag.hasResizeObserver, false);
    assert.equal(diag.hasVisibilityAttrObserver, false);
    assert.equal(diag.stripCleanupCount, 0);
    assert.equal(diag.readoutCleanupCount, 0);

    const sidebar = doc.createElement('aside');
    const pluginsBtn = doc.createElement('button');
    pluginsBtn.setAttribute('data-testid', 'plugins-button');
    pluginsBtn.textContent = 'Customizations';
    sidebar.appendChild(pluginsBtn);
    const mainArea = doc.createElement('main');
    mainArea.setAttribute('data-testid', 'main-content');
    doc.body.appendChild(sidebar);
    doc.body.appendChild(mainArea);

    let insightsData = {
      revision: 'r1',
      dailyMap: { '2026-12-20': { total: 120000, input: 30000, cache: 80000, output: 10000, costUSD: 0.45, sessions: 1, calls: 3 } },
      crossSessionInsights: {
        sessionArchives: [{
          sessionId: 'sess-lang-1',
          title: '多语种平滑验证',
          workspaceTag: 'ACV',
          source: 'desktop',
          date: '2026-12-20',
          updatedAt: Date.parse('2026-12-20T10:00:00Z'),
          totalTokens: 120000,
          inputTokens: 30000,
          cacheReadTokens: 80000,
          outputTokens: 10000,
          costUSD: 0.45,
          callCount: 3
        }]
      },
      speedRecords: updatedRecords
    };

    const insCtrl = AGInsightsAndViews.createSidebarInsightsHostController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      getInsightsData: () => insightsData
    });
    insCtrl.syncMount('zh-CN');
    insCtrl.openContextDetails();
    const pageEl = insCtrl.getPageEl();
    assert.ok(pageEl.textContent.includes(AGInsightsAndViews.getInsightsCopy('zh-CN').pageTitle));

    insCtrl.syncMount('en');
    assert.ok(pageEl.textContent.includes(AGInsightsAndViews.getInsightsCopy('en').pageTitle));

    insCtrl.syncMount('ja');
    const jaInsCopy = AGInsightsAndViews.getInsightsCopy('ja');
    assert.ok(pageEl.textContent.includes(jaInsCopy.pageTitle));
    assert.notEqual(jaInsCopy.pageTitle, AGInsightsAndViews.getInsightsCopy('zh-CN').pageTitle);

    doc.documentElement.setAttribute('data-theme', 'light');
    insCtrl.syncMount('ja');
    assert.equal(pageEl.getAttribute('data-ag-page-theme'), 'light');

    pageEl.setRect({ left: 0, top: 0, width: 0, height: 0 });
    insightsData = {
      ...insightsData,
      revision: 'r2',
      crossSessionInsights: {
        sessionArchives: [
          ...insightsData.crossSessionInsights.sessionArchives,
          {
            sessionId: 'sess-lang-2',
            title: '可见恢复补绘会话',
            workspaceTag: 'ACV',
            source: 'cli',
            date: '2026-12-20',
            updatedAt: Date.parse('2026-12-20T10:30:00Z'),
            totalTokens: 64000,
            inputTokens: 14000,
            cacheReadTokens: 45000,
            outputTokens: 5000,
            costUSD: 0.18,
            callCount: 2
          }
        ]
      }
    };
    insCtrl.syncMount('ja');
    assert.equal(insCtrl.getState().pendingHiddenSync, true);
    assert.equal(pageEl.querySelectorAll('.ag-ci-session-card').length, 1);

    pageEl.setRect({ left: 0, top: 0, width: 1100, height: 760 });
    triggerResizeFor(pageEl);
    flushRaf();
    assert.equal(insCtrl.getState().pendingHiddenSync, false);
    assert.equal(pageEl.querySelectorAll('.ag-ci-session-card').length, 2);

    insCtrl.destroy();
    const finalCounts = getActiveCounts();
    assert.equal(finalCounts.docListeners, baselineCounts.docListeners);
    assert.equal(finalCounts.winListeners, baselineCounts.winListeners);
    assert.equal(finalCounts.mutationObservers, baselineCounts.mutationObservers);
    assert.equal(finalCounts.resizeObservers, baselineCounts.resizeObservers);
    assert.equal(finalCounts.pendingRafs, 0);
  });
});

test('4. 词法扫描守卫：改动源码文件与本专项单测文件普通注释数严格等于 0', () => {
  const targetFiles = [
    path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js'),
    path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'),
    __filename
  ];
  for (const filePath of targetFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const comments = scanRegularCommentsLexical(content);
    assert.equal(
      comments.length,
      0,
      `${path.relative(ROOT, filePath)} 检出普通注释: ${JSON.stringify(comments.slice(0, 5))}`
    );
  }
});
