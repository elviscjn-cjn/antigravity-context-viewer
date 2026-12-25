'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const modelIcons = require('../lib/model-icons');
const morphToolbarMod = require('../src/renderer/morph-indicator-toolbar.js');

function createModelIconsHarness({ computedStyles = new Map(), rects = new Map(), trackSyncAlignmentOps = false } = {}) {
  const opLog = [];
  let recordingOps = false;
  let readCount = 0;
  let writeCount = 0;

  const createNode = (tagName, nodeType = 1, textValue = '') => {
    const attrMap = new Map();
    const listeners = new Map();
    const classes = new Set();
    const rawStyle = { cssText: '' };
    const styleProxy = new Proxy(rawStyle, {
      set(target, prop, value) {
        const next = String(value ?? '');
        if (recordingOps && trackSyncAlignmentOps && prop !== 'cssText') {
          writeCount += 1;
          opLog.push(`write:style.${String(prop)}`);
        }
        target[prop] = next;
        return true;
      },
      get(target, prop) {
        return target[prop] ?? '';
      }
    });

    const node = {
      tagName: nodeType === 1 ? String(tagName || 'div') : undefined,
      nodeName: nodeType === 1 ? String(tagName || 'div') : '#text',
      nodeType,
      children: [],
      childNodes: [],
      parentElement: null,
      parentNode: null,
      dataset: {},
      style: styleProxy,
      disabled: false,
      _text: nodeType === 3 ? String(textValue || '') : '',
      get id() {
        return attrMap.get('id')?.value || '';
      },
      set id(v) {
        node.setAttribute('id', v);
      },
      get className() {
        return Array.from(classes).join(' ');
      },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        attrMap.set('class', { name: 'class', value: Array.from(classes).join(' '), namespaceURI: null });
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
        }
      },
      get attributes() {
        return Array.from(attrMap.values());
      },
      setAttribute(name, value) {
        const k = String(name);
        const v = String(value);
        if (recordingOps && trackSyncAlignmentOps && k === 'stroke-width') {
          writeCount += 1;
          opLog.push(`write:attr.${k}`);
        }
        attrMap.set(k, { name: k, value: v, namespaceURI: null });
        if (k === 'class') {
          classes.clear();
          v.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        }
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          node.dataset[camel] = v;
        }
      },
      setAttributeNS(ns, name, value) {
        const k = String(name);
        const v = String(value);
        attrMap.set(k, { name: k, value: v, namespaceURI: ns || null });
      },
      getAttribute(name) {
        const rec = attrMap.get(String(name));
        return rec ? rec.value : null;
      },
      hasAttribute(name) {
        return attrMap.has(String(name));
      },
      removeAttribute(name) {
        attrMap.delete(String(name));
      },
      get innerHTML() {
        return '';
      },
      set innerHTML(markup) {
        node.children = [];
        node.childNodes = [];
        const parsed = parseXmlTree(String(markup || ''), createNode);
        for (const ch of parsed.children) {
          node.appendChild(ch);
        }
      },
      get textContent() {
        if (node.nodeType === 3) return node._text;
        if (node.childNodes.length === 0) return node._text;
        return node.childNodes.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        node._text = String(v ?? '');
        if (node.nodeType === 1) {
          node.children = [];
          node.childNodes = [];
        }
      },
      get firstChild() {
        return node.childNodes[0] || null;
      },
      get lastElementChild() {
        return node.children[node.children.length - 1] || null;
      },
      get previousElementSibling() {
        if (!node.parentElement) return null;
        const idx = node.parentElement.children.indexOf(node);
        return idx > 0 ? node.parentElement.children[idx - 1] : null;
      },
      get nextElementSibling() {
        if (!node.parentElement) return null;
        const idx = node.parentElement.children.indexOf(node);
        return idx >= 0 && idx + 1 < node.parentElement.children.length ? node.parentElement.children[idx + 1] : null;
      },
      get isConnected() {
        let cur = node;
        while (cur.parentElement) cur = cur.parentElement;
        return Boolean(cur.tagName && ['html', 'body', 'head'].includes(cur.tagName.toLowerCase()));
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = node;
        child.parentNode = node;
        node.childNodes.push(child);
        if (child.nodeType === 1) node.children.push(child);
        return child;
      },
      append(...items) {
        for (const it of items) node.appendChild(it);
      },
      prepend(child) {
        if (!child) return;
        if (child.parentElement) child.remove();
        child.parentElement = node;
        child.parentNode = node;
        node.childNodes.unshift(child);
        if (child.nodeType === 1) node.children.unshift(child);
      },
      before(newNode) {
        if (!node.parentElement || !newNode) return;
        const p = node.parentElement;
        if (newNode.parentElement) newNode.remove();
        newNode.parentElement = p;
        newNode.parentNode = p;
        const ci = p.childNodes.indexOf(node);
        p.childNodes.splice(ci >= 0 ? ci : p.childNodes.length, 0, newNode);
        if (newNode.nodeType === 1) {
          const ei = p.children.indexOf(node);
          p.children.splice(ei >= 0 ? ei : p.children.length, 0, newNode);
        }
      },
      after(newNode) {
        if (!node.parentElement || !newNode) return;
        const p = node.parentElement;
        if (newNode.parentElement) newNode.remove();
        newNode.parentElement = p;
        newNode.parentNode = p;
        const ci = p.childNodes.indexOf(node);
        p.childNodes.splice(ci >= 0 ? ci + 1 : p.childNodes.length, 0, newNode);
        if (newNode.nodeType === 1) {
          const ei = p.children.indexOf(node);
          p.children.splice(ei >= 0 ? ei + 1 : p.children.length, 0, newNode);
        }
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return node.appendChild(newNode);
        refNode.before(newNode);
        return newNode;
      },
      remove() {
        const p = node.parentElement;
        if (!p) return;
        const ci = p.childNodes.indexOf(node);
        if (ci >= 0) p.childNodes.splice(ci, 1);
        const ei = p.children.indexOf(node);
        if (ei >= 0) p.children.splice(ei, 1);
        node.parentElement = null;
        node.parentNode = null;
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
      click() {
        for (const fn of (listeners.get('click') || [])) {
          fn({ target: node, stopPropagation() {}, preventDefault() {} });
        }
      },
      getBoundingClientRect() {
        if (recordingOps && trackSyncAlignmentOps) {
          readCount += 1;
          opLog.push('read:rect');
        }
        return rects.get(node) || { left: 0, top: 0, width: 200, height: 32, right: 200, bottom: 32 };
      },
      matches(sel) {
        return matchesSelectorList(node, sel);
      },
      closest(sel) {
        let cur = node;
        while (cur && cur.nodeType === 1) {
          if (matchesSelectorList(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchesSelectorList(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      },
      cloneDeep() {
        const cl = createNode(node.tagName, node.nodeType, node._text);
        for (const a of attrMap.values()) {
          if (a.namespaceURI) cl.setAttributeNS(a.namespaceURI, a.name, a.value);
          else cl.setAttribute(a.name, a.value);
        }
        for (const ch of node.childNodes) cl.appendChild(ch.cloneDeep());
        return cl;
      }
    };
    return node;
  };

  function matchesSimple(el, part) {
    if (!el || el.nodeType !== 1) return false;
    let rest = part.trim();
    if (!rest) return false;
    if (rest.includes(':not(')) {
      const notMatches = [];
      rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
        notMatches.push(inner);
        return '';
      });
      for (const neg of notMatches) {
        if (matchesSimple(el, neg)) return false;
      }
    }
    if (rest.endsWith(':empty')) {
      if (el.children.length > 0 || el.textContent.length > 0) return false;
      rest = rest.slice(0, -6);
    }
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[1].length);
    }
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    let m;
    while ((m = idRe.exec(rest)) !== null) {
      if (el.id !== m[1]) return false;
    }
    rest = rest.replace(idRe, '');
    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    while ((m = clsRe.exec(rest)) !== null) {
      if (!el.classList.contains(m[1])) return false;
    }
    rest = rest.replace(clsRe, '');
    const attrRe = /\[([^\]=*^$]+)(?:(\*|\^|\$)?="([^"]*)")?\]/g;
    while ((m = attrRe.exec(rest)) !== null) {
      const val = el.getAttribute(m[1]);
      if (m[3] !== undefined) {
        if (val === null) return false;
        if (m[2] === '*') {
          if (!val.includes(m[3])) return false;
        } else if (m[2] === '^') {
          if (!val.startsWith(m[3])) return false;
        } else if (m[2] === '$') {
          if (!val.endsWith(m[3])) return false;
        } else if (val !== m[3]) {
          return false;
        }
      } else if (val === null) {
        return false;
      }
    }
    return true;
  }

  function matchesSelectorList(el, sel) {
    const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts.some((p) => matchesSimple(el, p));
  }

  function parseXmlTree(markup, factory) {
    const root = factory('document', 1);
    const stack = [root];
    const tokenRe = /<(\/?)([a-zA-Z0-9:_-]+)([^>]*?)(\/?)>/g;
    let m;
    while ((m = tokenRe.exec(markup)) !== null) {
      const isClose = m[1] === '/';
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClosing = m[4] === '/';
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = factory(tag, 1);
      const attrRe = /([a-zA-Z0-9:_-]+)="([^"]*)"/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2];
        if (k === 'xlink:href') el.setAttributeNS('http://www.w3.org/1999/xlink', k, v);
        else el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) stack.push(el);
    }
    return root;
  }

  const documentElement = createNode('html', 1);
  documentElement.lang = 'zh-CN';
  const head = createNode('head', 1);
  const body = createNode('body', 1);
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  let qsaCalls = 0;
  const document = {
    documentElement,
    head,
    body,
    createElement(tag) { return createNode(tag, 1); },
    createElementNS(_ns, tag) { return createNode(tag, 1); },
    createTextNode(txt) { return createNode('#text', 3, txt); },
    importNode(node) { return node.cloneDeep(); },
    getElementById(id) {
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.id === id) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(documentElement);
    },
    querySelectorAll(sel) {
      qsaCalls += 1;
      return documentElement.querySelectorAll(sel);
    },
    querySelector(sel) {
      return documentElement.querySelector(sel);
    },
    dispatchEvent() {}
  };

  const observers = [];
  class MutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
    emit(records) {
      if (!this.disconnected) this._cb(records);
    }
  }

  const windowListeners = new Map();
  const dispatchedEvents = [];
  let rafSeq = 0;
  let rafScheduledCount = 0;
  const pendingRafs = new Map();

  const windowObj = {
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = windowListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      for (const fn of (windowListeners.get(ev.type) || [])) fn(ev);
    },
    getComputedStyle(el) {
      if (recordingOps && trackSyncAlignmentOps) {
        readCount += 1;
        opLog.push('read:style');
      }
      return computedStyles.get(el) || { opacity: '1' };
    }
  };

  const requestAnimationFrame = (cb) => {
    rafSeq += 1;
    rafScheduledCount += 1;
    const id = rafSeq;
    pendingRafs.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id) => {
    pendingRafs.delete(id);
  };
  const flushRaf = () => {
    const entries = Array.from(pendingRafs.entries());
    pendingRafs.clear();
    for (const [, cb] of entries) cb();
  };

  class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  class KeyboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  }

  const ctx = vm.createContext({
    document,
    window: windowObj,
    DOMParser: class DOMParser {
      parseFromString(str) {
        const root = parseXmlTree(str, createNode);
        return {
          getElementById(id) {
            const walk = (n) => {
              for (const ch of n.children) {
                if (ch.id === id) return ch;
                const hit = walk(ch);
                if (hit) return hit;
              }
              return null;
            };
            return walk(root);
          }
        };
      }
    },
    MutationObserver,
    CustomEvent,
    KeyboardEvent,
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout,
    clearTimeout,
    Date,
    console
  });

  return {
    ctx,
    document,
    windowObj,
    observers,
    dispatchedEvents,
    createNode,
    flushRaf,
    startRecordingOps() {
      opLog.length = 0;
      readCount = 0;
      writeCount = 0;
      recordingOps = true;
    },
    stopRecordingOps() {
      recordingOps = false;
    },
    getOpMetrics() {
      return { opLog: opLog.slice(), readCount, writeCount };
    },
    getRafCount: () => rafScheduledCount,
    resetRafCount: () => { rafScheduledCount = 0; },
    getQsaCalls: () => qsaCalls,
    resetQsaCalls: () => { qsaCalls = 0; }
  };
}

function createMorphDomEnv({ hasPointerEvent = true } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const docAddCalls = [];
  const docRemoveCalls = [];

  function mkNode(tag = 'div') {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    const style = {
      setProperty(k, v) { styleProps.set(String(k), String(v)); },
      removeProperty(k) { styleProps.delete(String(k)); },
      getPropertyValue(k) { return styleProps.get(String(k)) || ''; }
    };
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      ownerDocument: null,
      hidden: false,
      disabled: false,
      tabIndex: 0,
      textContent: '',
      title: '',
      style,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get attributes() {
        return Array.from(attrs.entries()).map(([name, value]) => ({ name, value }));
      },
      classList: {
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); },
        add(...cs) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          for (const c of cs) if (c && !cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(...cs) {
          attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter((x) => x && !cs.includes(x)).join(' '));
        }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      remove() {
        if (!node.parentElement) return;
        node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
        node.parentElement = null;
      },
      contains(target) {
        if (target === node) return true;
        return node.children.some((c) => c.contains(target));
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).some((part) => {
          if (!part) return false;
          if (part.startsWith('#')) return node.id === part.slice(1);
          if (part.startsWith('.')) {
            const bi = part.indexOf('[');
            if (bi > 0) return node.classList.contains(part.slice(1, bi)) && node.matches(part.slice(bi));
            return node.classList.contains(part.slice(1));
          }
          const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) return m[2] !== undefined ? node.getAttribute(m[1]) === m[2] : node.hasAttribute(m[1]);
          return false;
        });
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      getElementById(id) {
        let hit = null;
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.id === id) { hit = ch; return; }
            walk(ch);
            if (hit) return;
          }
        };
        walk(node);
        return hit;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const e = ev || { type: 'click' };
        if (!e.target) e.target = node;
        if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
        if (!e.stopPropagation) e.stopPropagation = () => { e.propagationStopped = true; };
        for (const fn of Array.from(listeners.get(e.type) || [])) fn(e);
        if (node.parentElement && !e.propagationStopped) {
          node.parentElement.dispatchEvent(e);
        }
        return !e.defaultPrevented;
      },
      click() {
        node.dispatchEvent({ type: 'click', target: node });
      },
      getRootNode() {
        return doc;
      },
      get isConnected() {
        let cur = node;
        while (cur.parentElement) cur = cur.parentElement;
        return cur === doc.documentElement;
      }
    };
    return node;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement(tag) {
      const n = mkNode(tag);
      n.ownerDocument = doc;
      return n;
    },
    createElementNS(_ns, tag) {
      const n = mkNode(tag);
      n.ownerDocument = doc;
      return n;
    },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture = false) {
      docAddCalls.push({ type, fn, capture: Boolean(capture) });
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      docRemoveCalls.push({ type, fn, capture: Boolean(capture) });
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    },
    getListenerCountByType(type) {
      return docListeners.get(type)?.size || 0;
    }
  };

  const win = {
    document: doc,
    screenX: 0,
    screenY: 0,
    innerWidth: 1280,
    innerHeight: 800,
    MouseEvent: function MouseEvent() {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };
  if (hasPointerEvent) {
    win.PointerEvent = function PointerEvent() {};
  } else {
    win.PointerEvent = undefined;
  }
  doc.defaultView = win;
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { doc, win, docAddCalls, docRemoveCalls };
}

function collectMorphSvgDefsAndRefs(root) {
  const gradIds = [];
  const maskIds = [];
  const urlRefs = [];
  const walk = (node) => {
    const tag = String(node.tagName || '').toLowerCase();
    const id = node.getAttribute?.('id');
    if (tag === 'lineargradient' && id) gradIds.push(id);
    if (tag === 'mask' && id) maskIds.push(id);
    for (const attr of (node.attributes || [])) {
      const val = String(attr.value || '');
      const re = /url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g;
      let m;
      while ((m = re.exec(val)) !== null) urlRefs.push(m[1]);
    }
    for (const ch of (node.children || [])) walk(ch);
  };
  walk(root);
  return { gradIds, maskIds, allDefIds: [...gradIds, ...maskIds], urlRefs };
}

test('R18-04a: 收窄菜单扫描作用域，排除 IDE 顶部应用菜单栏、插件右键菜单及普通上下文菜单，保留模型选择器与 aria-controls 菜单', () => {
  const env = createModelIconsHarness();
  const labels = [
    { label: 'DeepSeek V4', id: 'deepseek-v4', brand: 'deepseek' },
    { label: 'Claude Opus 4.6', id: 'claude-opus-4-6', brand: 'claude' }
  ];

  const trigger = env.createNode('button');
  trigger.setAttribute('data-testid', 'model-selector-trigger');
  trigger.setAttribute('aria-controls', 'ms-controlled-listbox');
  const triggerLabel = env.createNode('span');
  triggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  triggerLabel.textContent = 'DeepSeek V4';
  trigger.appendChild(triggerLabel);
  env.document.body.appendChild(trigger);

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = labels;
  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env.ctx);
  const obs = env.observers[0];
  assert.ok(obs);
  assert.ok(trigger.querySelector('svg[data-cv-brand="deepseek"]'));

  env.resetRafCount();
  env.resetQsaCalls();

  const menubar = env.createNode('div');
  menubar.setAttribute('role', 'menubar');
  menubar.className = 'menubar monaco-menubar';
  const appMenu = env.createNode('div');
  appMenu.setAttribute('role', 'menu');
  const appMenuItem = env.createNode('div');
  appMenuItem.setAttribute('role', 'menuitem');
  const appSpan = env.createNode('span');
  appSpan.textContent = 'DeepSeek V4';
  appMenuItem.appendChild(appSpan);
  appMenu.appendChild(appMenuItem);
  menubar.appendChild(appMenu);
  env.document.body.appendChild(menubar);
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [menubar], removedNodes: [] }]);

  const pluginCmMenu = env.createNode('div');
  pluginCmMenu.id = 'ag-cm-quick-context';
  pluginCmMenu.setAttribute('role', 'menu');
  const pluginCmItem = env.createNode('div');
  pluginCmItem.setAttribute('role', 'menuitem');
  const pluginCmSpan = env.createNode('span');
  pluginCmSpan.textContent = 'DeepSeek V4';
  pluginCmItem.appendChild(pluginCmSpan);
  pluginCmMenu.appendChild(pluginCmItem);
  env.document.body.appendChild(pluginCmMenu);
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [pluginCmMenu], removedNodes: [] }]);

  const dataAgMenu = env.createNode('div');
  dataAgMenu.setAttribute('data-ag-context-menu', 'true');
  dataAgMenu.setAttribute('role', 'menu');
  const dataAgItem = env.createNode('div');
  dataAgItem.setAttribute('role', 'menuitem');
  const dataAgSpan = env.createNode('span');
  dataAgSpan.textContent = 'Claude Opus 4.6';
  dataAgItem.appendChild(dataAgSpan);
  dataAgMenu.appendChild(dataAgItem);
  env.document.body.appendChild(dataAgMenu);
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [dataAgMenu], removedNodes: [] }]);

  const genericContextMenu = env.createNode('div');
  genericContextMenu.setAttribute('role', 'menu');
  const genericItem = env.createNode('div');
  genericItem.setAttribute('role', 'menuitem');
  const genericSpan = env.createNode('span');
  genericSpan.textContent = 'DeepSeek V4';
  genericItem.appendChild(genericSpan);
  genericContextMenu.appendChild(genericItem);
  env.document.body.appendChild(genericContextMenu);
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [genericContextMenu], removedNodes: [] }]);

  assert.equal(env.getRafCount(), 0);
  assert.equal(env.getQsaCalls(), 0);

  handle.repaint();
  assert.equal(menubar.querySelectorAll('svg[data-cv-brand]').length, 0);
  assert.equal(pluginCmMenu.querySelectorAll('svg[data-cv-brand]').length, 0);
  assert.equal(dataAgMenu.querySelectorAll('svg[data-cv-brand]').length, 0);
  assert.equal(genericContextMenu.querySelectorAll('svg[data-cv-brand]').length, 0);
  assert.equal(genericContextMenu.querySelector('[data-cv-external-models-footer="true"]'), null);

  const controlledListbox = env.createNode('div');
  controlledListbox.id = 'ms-controlled-listbox';
  controlledListbox.setAttribute('role', 'listbox');
  const controlledOption = env.createNode('div');
  controlledOption.setAttribute('role', 'option');
  const controlledSpan = env.createNode('span');
  controlledSpan.textContent = 'Claude Opus 4.6';
  controlledOption.appendChild(controlledSpan);
  controlledListbox.appendChild(controlledOption);
  env.document.body.appendChild(controlledListbox);
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [controlledListbox], removedNodes: [] }]);

  assert.equal(env.getRafCount(), 1);
  env.flushRaf();
  assert.ok(controlledOption.querySelector('svg[data-cv-brand="claude"]'));
  assert.ok(controlledListbox.querySelector('[data-cv-external-models-footer="true"]'));

  handle.dispose();
});

test('R18-04b: syncFooterNativeAlignment 严格先批量读取样式与几何、后统一批量写入 DOM，消除写后即读强制回流', () => {
  const computedStyles = new Map();
  const rects = new Map();
  const env = createModelIconsHarness({ computedStyles, rects, trackSyncAlignmentOps: true });

  const panel = env.createNode('div');
  panel.setAttribute('data-testid', 'model-selector-panel');
  const list = env.createNode('div');
  list.setAttribute('data-testid', 'model-selector-list');
  const planFooter = env.createNode('div');
  planFooter.setAttribute('data-testid', 'model-selector-plan-footer');
  const planBtn = env.createNode('button');
  const leftGroup = env.createNode('span');
  const leadSvg = env.createNode('svg');
  leadSvg.setAttribute('stroke-width', '1.6');
  const labelSpan = env.createNode('span');
  labelSpan.textContent = '查看用量明细';
  leftGroup.appendChild(leadSvg);
  leftGroup.appendChild(labelSpan);
  const trailSvg = env.createNode('svg');
  trailSvg.setAttribute('class', 'chevron-right');
  trailSvg.setAttribute('stroke-width', '1.7');
  const trailPath = env.createNode('path');
  trailPath.setAttribute('stroke-width', '1.7');
  trailSvg.appendChild(trailPath);
  planBtn.appendChild(leftGroup);
  planBtn.appendChild(trailSvg);
  planFooter.appendChild(planBtn);
  panel.appendChild(list);
  panel.appendChild(planFooter);
  env.document.body.appendChild(panel);

  computedStyles.set(planFooter, {
    paddingLeft: '4px',
    paddingRight: '4px',
    paddingBottom: '6px',
    borderTopWidth: '1px',
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    opacity: '1'
  });
  computedStyles.set(planBtn, {
    fontFamily: 'Inter, sans-serif',
    fontSize: '13px',
    fontWeight: '400',
    lineHeight: '18px',
    letterSpacing: '0.01em',
    color: 'rgb(228, 228, 231)',
    paddingTop: '7px',
    paddingBottom: '7px',
    paddingLeft: '10px',
    paddingRight: '10px',
    borderRadius: '8px',
    minHeight: 'auto',
    opacity: '1'
  });
  computedStyles.set(labelSpan, {
    fontFamily: 'Inter, sans-serif',
    fontSize: '13px',
    fontWeight: '400',
    lineHeight: '18px',
    letterSpacing: '0.01em',
    color: 'rgb(212, 212, 216)',
    opacity: '1'
  });
  computedStyles.set(leftGroup, {
    columnGap: '8px',
    gap: '8px',
    opacity: '0.9'
  });
  computedStyles.set(leadSvg, {
    width: '15px',
    height: '15px',
    stroke: 'rgb(161, 161, 170)',
    color: 'rgb(161, 161, 170)',
    opacity: '0.85'
  });
  computedStyles.set(trailSvg, {
    width: '14px',
    height: '14px',
    stroke: 'rgb(161, 161, 170)',
    color: 'rgb(161, 161, 170)',
    opacity: '0.7'
  });
  computedStyles.set(trailPath, {
    stroke: 'rgb(161, 161, 170)',
    opacity: '1'
  });

  rects.set(planBtn, { left: 0, top: 0, width: 320, height: 34, right: 320, bottom: 34 });
  rects.set(leadSvg, { left: 10, top: 9, width: 15, height: 15, right: 25, bottom: 24 });
  rects.set(trailSvg, { left: 296, top: 10, width: 14, height: 14, right: 310, bottom: 24 });

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = [{ label: 'DeepSeek V4', id: 'deepseek-v4', brand: 'deepseek' }];

  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env.ctx);
  env.startRecordingOps();
  handle.repaint();
  env.stopRecordingOps();

  const metrics = env.getOpMetrics();
  assert.ok(metrics.readCount > 0);
  assert.ok(metrics.writeCount > 0);
  const firstWriteIdx = metrics.opLog.findIndex((op) => op.startsWith('write:'));
  let lastReadIdx = -1;
  for (let i = 0; i < metrics.opLog.length; i += 1) {
    if (metrics.opLog[i].startsWith('read:')) lastReadIdx = i;
  }
  assert.ok(firstWriteIdx > 0);
  assert.ok(lastReadIdx < firstWriteIdx, `检测到写后即读回流顺序: ${metrics.opLog.join(' -> ')}`);

  const extBtn = panel.querySelector('[data-testid="cv-open-external-models-btn"]');
  assert.ok(extBtn);
  assert.equal(extBtn.style.fontFamily, 'Inter, sans-serif');
  assert.equal(extBtn.style.fontSize, '13px');
  assert.equal(extBtn.style.minHeight, '34px');
  assert.equal(extBtn.style.paddingLeft, '10px');
  const extRobot = extBtn.querySelector('.cv-picker-ext-robot-icon');
  const extChevron = extBtn.querySelector('.cv-picker-ext-chevron');
  assert.equal(extRobot.style.width, '15px');
  assert.equal(extRobot.getAttribute('stroke-width'), '1.6');
  assert.equal(extChevron.style.width, '14px');
  assert.equal(extChevron.getAttribute('stroke-width'), '1.7');

  handle.dispose();
});

test('R18-04c: mountInlineEffortBar 保存失败自动回滚 entry.effort、激活样式与 aria-pressed，并防范并发竞态', async () => {
  const env = createModelIconsHarness();
  const panel = env.createNode('div');
  panel.setAttribute('data-testid', 'model-selector-panel');
  const row = env.createNode('div');
  row.setAttribute('data-testid', 'model-selector-item');
  row.setAttribute('data-model-label', 'DeepSeek Reasoner');
  const span = env.createNode('span');
  span.setAttribute('data-testid', 'model-selector-row-label-text');
  span.textContent = 'DeepSeek Reasoner';
  row.appendChild(span);
  panel.appendChild(row);
  env.document.body.appendChild(panel);

  let mode = 'reject';
  let deferredReject = null;
  const quickEffortCalls = [];
  const entry = {
    label: 'DeepSeek Reasoner',
    id: 'deepseek-reasoner',
    brand: 'deepseek',
    grouped: false,
    supportsEffort: true,
    slot: 3,
    quickLevels: ['low', 'medium', 'high', 'max'],
    effort: 'medium'
  };

  env.windowObj.contextMeterAPI = {
    customModels: ({ saveQuickEffort }) => {
      if (mode === 'api-false') return Promise.resolve({ ok: false, slot: saveQuickEffort.slot });
      return Promise.resolve({ ok: true });
    }
  };

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = [entry];
  env.ctx.__opts = {
    onQuickEffort: ({ effort }) => {
      quickEffortCalls.push(effort);
      if (mode === 'reject') return Promise.reject(new Error('save-failed'));
      if (mode === 'ok-false') return Promise.resolve({ ok: false });
      if (mode === 'sync-throw') throw new Error('sync-boom');
      if (mode === 'deferred-reject' && effort === 'low') {
        return new Promise((_resolve, reject) => { deferredReject = reject; });
      }
      return Promise.resolve({ ok: true });
    }
  };

  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels, __opts)`, env.ctx);
  const bar = row.querySelector('[data-cv-inline-effort-bar="true"]');
  assert.ok(bar);
  const getPill = (lvl) => Array.from(bar.querySelectorAll('.cv-inline-effort-pill')).find((b) => b.dataset.cvEffortLevel === lvl);
  const assertActiveLevel = (expected) => {
    assert.equal(bar.dataset.cvEffort, expected);
    for (const lvl of ['low', 'medium', 'high', 'max']) {
      const pill = getPill(lvl);
      const isAct = lvl === expected;
      assert.equal(pill.classList.contains('is-active'), isAct);
      assert.equal(pill.getAttribute('aria-pressed'), isAct ? 'true' : 'false');
    }
  };

  assertActiveLevel('medium');

  mode = 'reject';
  getPill('high').click();
  await new Promise((r) => setImmediate(r));
  assertActiveLevel('medium');
  assert.equal(env.dispatchedEvents.filter((e) => e.type === 'cv:quick-effort-changed').length, 0);

  mode = 'ok-false';
  getPill('high').click();
  await new Promise((r) => setImmediate(r));
  assertActiveLevel('medium');
  assert.equal(quickEffortCalls.filter((x) => x === 'high').length, 2);
  assert.equal(env.dispatchedEvents.filter((e) => e.type === 'cv:quick-effort-changed').length, 0);

  mode = 'sync-throw';
  getPill('low').click();
  assertActiveLevel('medium');
  assert.equal(env.dispatchedEvents.filter((e) => e.type === 'cv:quick-effort-changed').length, 0);

  mode = 'deferred-reject';
  getPill('low').click();
  assert.equal(bar.dataset.cvEffort, 'low');
  mode = 'ok';
  getPill('max').click();
  await new Promise((r) => setImmediate(r));
  assertActiveLevel('max');
  assert.ok(typeof deferredReject === 'function');
  deferredReject(new Error('late-fail'));
  await new Promise((r) => setImmediate(r));
  assertActiveLevel('max');

  handle.repaint();
  assertActiveLevel('max');

  const changedEvents = env.dispatchedEvents.filter((e) => e.type === 'cv:quick-effort-changed');
  assert.equal(changedEvents.length, 1);
  assert.equal(changedEvents[0].detail.effort, 'max');

  handle.dispose();

  const env2 = createModelIconsHarness();
  const panel2 = env2.createNode('div');
  panel2.setAttribute('data-testid', 'model-selector-panel');
  const row2 = env2.createNode('div');
  row2.setAttribute('data-testid', 'model-selector-item');
  row2.setAttribute('data-model-label', 'DeepSeek Reasoner');
  const span2 = env2.createNode('span');
  span2.setAttribute('data-testid', 'model-selector-row-label-text');
  span2.textContent = 'DeepSeek Reasoner';
  row2.appendChild(span2);
  panel2.appendChild(row2);
  env2.document.body.appendChild(panel2);

  let apiCalls = 0;
  const entry2 = {
    label: 'DeepSeek Reasoner',
    id: 'deepseek-reasoner',
    brand: 'deepseek',
    grouped: false,
    supportsEffort: true,
    slot: 4,
    quickLevels: ['low', 'medium', 'high'],
    effort: 'high'
  };
  env2.windowObj.contextMeterAPI = {
    customModels: () => {
      apiCalls += 1;
      return Promise.resolve({ ok: false });
    }
  };
  env2.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env2.ctx.__labels = [entry2];
  const handle2 = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env2.ctx);
  const bar2 = row2.querySelector('[data-cv-inline-effort-bar="true"]');
  const lowPill2 = Array.from(bar2.querySelectorAll('.cv-inline-effort-pill')).find((b) => b.dataset.cvEffortLevel === 'low');
  const highPill2 = Array.from(bar2.querySelectorAll('.cv-inline-effort-pill')).find((b) => b.dataset.cvEffortLevel === 'high');
  lowPill2.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(bar2.dataset.cvEffort, 'high');
  assert.equal(lowPill2.classList.contains('is-active'), false);
  assert.equal(lowPill2.getAttribute('aria-pressed'), 'false');
  assert.equal(highPill2.classList.contains('is-active'), true);
  assert.equal(highPill2.getAttribute('aria-pressed'), 'true');
  lowPill2.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(apiCalls, 2);
  assert.equal(bar2.dataset.cvEffort, 'high');
  handle2.dispose();
});

test('R18-05a: Morph 顶栏双栏多实例与过渡克隆并存时 SVG linearGradient 与 mask ID 全局唯一不冲突', () => {
  const { doc } = createMorphDomEnv({ hasPointerEvent: true });
  const leftHost = doc.createElement('div');
  const rightHost = doc.createElement('div');
  const cloneHost = doc.createElement('div');
  doc.body.appendChild(leftHost);
  doc.body.appendChild(rightHost);
  doc.body.appendChild(cloneHost);

  const leftCtrl = morphToolbarMod.createMorphIndicatorToolbarController({ document: doc, lang: 'zh-CN', initialScopeKey: 'pane-left' });
  const rightCtrl = morphToolbarMod.createMorphIndicatorToolbarController({ document: doc, lang: 'zh-CN', initialScopeKey: 'pane-right' });
  const leftRoot = leftCtrl.mount(leftHost);
  const rightRoot = rightCtrl.mount(rightHost);
  const cloneRoot = morphToolbarMod.buildMorphToolbarDom(doc, morphToolbarMod.getMtbCopy('zh-CN'));
  cloneHost.appendChild(cloneRoot);

  const instances = [leftRoot, rightRoot, cloneRoot];
  const globalIdSet = new Set();

  for (const inst of instances) {
    const info = collectMorphSvgDefsAndRefs(inst);
    assert.equal(info.gradIds.length, 2);
    assert.equal(info.maskIds.length, 1);
    assert.ok(info.urlRefs.length >= 5);
    const localSet = new Set(info.allDefIds);
    for (const id of info.allDefIds) {
      assert.equal(globalIdSet.has(id), false, `检测到跨实例重复 SVG ID: ${id}`);
      globalIdSet.add(id);
    }
    for (const ref of info.urlRefs) {
      assert.equal(localSet.has(ref), true, `url(#${ref}) 未指向当前实例专属 defs ID`);
    }
  }

  leftRoot.hidden = true;
  const leftInfo = collectMorphSvgDefsAndRefs(leftRoot);
  const rightInfo = collectMorphSvgDefsAndRefs(rightRoot);
  const leftIdSet = new Set(leftInfo.allDefIds);
  for (const ref of rightInfo.urlRefs) {
    assert.equal(leftIdSet.has(ref), false);
  }

  leftCtrl.dispose();
  rightCtrl.dispose();
});

test('R18-05b: 外部点击关闭收敛为单一 pointerdown 捕获监听，无 PointerEvent 环境回退单一 mousedown 捕获监听', () => {
  const ptrEnv = createMorphDomEnv({ hasPointerEvent: true });
  const ptrHost = ptrEnv.doc.createElement('div');
  ptrEnv.doc.body.appendChild(ptrHost);
  const ptrCtrl = morphToolbarMod.createMorphIndicatorToolbarController({ document: ptrEnv.doc, lang: 'zh-CN' });
  const ptrRoot = ptrCtrl.mount(ptrHost);

  const ptrCaptureTypes = ptrEnv.docAddCalls.filter((c) => c.capture).map((c) => c.type);
  assert.deepEqual(ptrCaptureTypes, ['pointerdown']);
  assert.equal(ptrEnv.doc.getListenerCountByType('pointerdown'), 1);
  assert.equal(ptrEnv.doc.getListenerCountByType('mousedown'), 0);
  assert.equal(ptrEnv.doc.getListenerCountByType('click'), 0);

  ptrCtrl.openGroup('ttft-group');
  assert.equal(ptrRoot.querySelector('#ag-v2-mtb-group-ttft').getAttribute('data-open'), 'true');
  ptrEnv.doc.dispatchEvent({ type: 'pointerdown', target: ptrEnv.doc.body, composedPath: () => [ptrEnv.doc.body] });
  assert.equal(ptrRoot.querySelector('#ag-v2-mtb-group-ttft').getAttribute('data-open'), 'false');

  ptrCtrl.dispose();
  assert.equal(ptrEnv.doc.getListenerCountByType('pointerdown'), 0);

  const mouseEnv = createMorphDomEnv({ hasPointerEvent: false });
  const mouseHost = mouseEnv.doc.createElement('div');
  mouseEnv.doc.body.appendChild(mouseHost);
  const mouseCtrl = morphToolbarMod.createMorphIndicatorToolbarController({ document: mouseEnv.doc, lang: 'zh-CN' });
  const mouseRoot = mouseCtrl.mount(mouseHost);

  const mouseCaptureTypes = mouseEnv.docAddCalls.filter((c) => c.capture).map((c) => c.type);
  assert.deepEqual(mouseCaptureTypes, ['mousedown']);
  assert.equal(mouseEnv.doc.getListenerCountByType('mousedown'), 1);
  assert.equal(mouseEnv.doc.getListenerCountByType('pointerdown'), 0);
  assert.equal(mouseEnv.doc.getListenerCountByType('click'), 0);

  mouseCtrl.openGroup('stats-group');
  assert.equal(mouseRoot.querySelector('#ag-v2-mtb-group-stats').getAttribute('data-open'), 'true');
  mouseEnv.doc.dispatchEvent({ type: 'mousedown', target: mouseEnv.doc.body, composedPath: () => [mouseEnv.doc.body] });
  assert.equal(mouseRoot.querySelector('#ag-v2-mtb-group-stats').getAttribute('data-open'), 'false');

  mouseCtrl.dispose();
  assert.equal(mouseEnv.doc.getListenerCountByType('mousedown'), 0);
});

test('R18-05c: 语言切换增量刷新分支同步刷新 nav、ttftClose、statsClose、btnTtft、btnSpeed 全部 5 处 aria-label', () => {
  const { doc } = createMorphDomEnv({ hasPointerEvent: true });
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const ctrl = morphToolbarMod.createMorphIndicatorToolbarController({
    document: doc,
    lang: 'zh-CN',
    initialScopeKey: 'sess-i18n'
  });
  const root = ctrl.mount(host);

  const baseSnap = {
    scopeKey: 'sess-i18n',
    auxViewerVisible: true,
    quota5h: { remainingFraction: 0.8 },
    quota7d: { remainingFraction: 0.9 },
    contextUsed: 12000,
    contextBudget: 200000,
    phase: 'idle',
    tps: 40
  };

  for (const targetLang of ['zh-CN', 'en', 'zh-TW', 'zh-CN']) {
    ctrl.render({ ...baseSnap, lang: targetLang });
    const expected = morphToolbarMod.getMtbCopy(targetLang);
    assert.equal(root.querySelector('#ag-v2-mtb-shell').getAttribute('aria-label'), expected.toolbarAria);
    assert.equal(root.querySelector('#ag-v2-mtb-close-ttft').getAttribute('aria-label'), expected.closeSubmenuAria);
    assert.equal(root.querySelector('#ag-v2-mtb-close-stats').getAttribute('aria-label'), expected.closeStatsSubmenuAria);
    assert.equal(root.querySelector('#ag-v2-mtb-tool-ttft').getAttribute('aria-label'), expected.ttftAria);
    assert.equal(root.querySelector('#ag-v2-mtb-tool-tok-speed').getAttribute('aria-label'), expected.speedAria);
  }

  ctrl.dispose();
});
