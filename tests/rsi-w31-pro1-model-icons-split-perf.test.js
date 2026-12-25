'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const customModels = require('../lib/custom-models');
const modelIcons = require('../lib/model-icons');

function createInstrumentedDomEnv() {
  const counters = {
    querySelector: 0,
    querySelectorAll: 0,
    closest: 0,
    matches: 0,
    domWrites: 0
  };
  let trackDomWrites = false;

  const createNode = (tagName, nodeType = 1, textValue = '') => {
    const attrMap = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = {
      tagName: nodeType === 1 ? String(tagName || 'div') : undefined,
      nodeName: nodeType === 1 ? String(tagName || 'div') : '#text',
      nodeType,
      children: [],
      childNodes: [],
      parentElement: null,
      parentNode: null,
      dataset: {},
      style: { cssText: '' },
      disabled: false,
      hidden: false,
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
        add(...cs) {
          if (trackDomWrites) counters.domWrites += 1;
          cs.forEach((c) => classes.add(c));
        },
        remove(...cs) {
          if (trackDomWrites) counters.domWrites += 1;
          cs.forEach((c) => classes.delete(c));
        },
        contains(c) {
          return classes.has(c);
        },
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on === classes.has(c)) return;
          if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
        attrMap.delete(String(name));
      },
      get innerHTML() {
        return '';
      },
      set innerHTML(markup) {
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
        if (child.parentElement) child.remove();
        child.parentElement = node;
        child.parentNode = node;
        node.childNodes.unshift(child);
        if (child.nodeType === 1) node.children.unshift(child);
      },
      before(newNode) {
        if (!node.parentElement || !newNode) return;
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
        if (trackDomWrites) counters.domWrites += 1;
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
      matches(sel) {
        counters.matches += 1;
        return matchesSelectorList(node, sel);
      },
      closest(sel) {
        counters.closest += 1;
        let cur = node;
        while (cur && cur.nodeType === 1) {
          if (matchesSelectorList(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        counters.querySelectorAll += 1;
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
        counters.querySelector += 1;
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchesSelectorList(ch, sel)) return ch;
            const hit = walk(ch);
            if (hit) return hit;
          }
          return null;
        };
        return walk(node);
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
        if (k === 'xlink:href') {
          el.setAttributeNS('http://www.w3.org/1999/xlink', k, v);
        } else {
          el.setAttribute(k, v);
        }
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) stack.push(el);
    }
    return root;
  }

  const documentElement = createNode('html', 1);
  documentElement.lang = 'en';
  const head = createNode('head', 1);
  const body = createNode('body', 1);
  documentElement.appendChild(head);
  documentElement.appendChild(body);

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
    takeRecords() {
      return [];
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
    counters,
    resetCounters() {
      counters.querySelector = 0;
      counters.querySelectorAll = 0;
      counters.closest = 0;
      counters.matches = 0;
      counters.domWrites = 0;
    },
    setTrackDomWrites(on) {
      trackDomWrites = Boolean(on);
    },
    getRafCount: () => rafScheduledCount,
    resetRafCount: () => { rafScheduledCount = 0; }
  };
}

test('W31-Pro1-01: multi-provider duplicate model disambiguation in rewrite, status and brandMeta while single-provider stays unchanged', () => {
  const singleConfig = {
    enabled: true,
    providers: [
      {
        id: 'prov-a',
        name: 'RelayAlpha',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.alpha.example/v1',
        apiKey: 'sk-a',
        enabled: true,
        models: [
          { id: 'deepseek-v4.1-flash', slot: 1640, effort: 'high', thinking: true },
          { id: 'deepseek-grouped', slot: 1641, effort: 'high', thinking: true, levels: ['low', 'high'], levelSlots: { low: 1642 } }
        ]
      },
      {
        id: 'prov-disabled',
        name: 'RelayDisabled',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.disabled.example/v1',
        apiKey: 'sk-disabled',
        enabled: false,
        models: [
          { id: 'deepseek-v4.1-flash', slot: 1643, effort: 'high', thinking: true }
        ]
      }
    ]
  };

  const singleCm = customModels.createModels(singleConfig);
  const singleRewritten = JSON.parse(singleCm.rewrite('{"models":{}}', false));
  const singleDisplayNames = Object.values(singleRewritten.models).map((m) => m.displayName);
  assert.ok(singleDisplayNames.includes('deepseek-v4.1-flash'));
  assert.ok(singleDisplayNames.includes('deepseek-grouped (High)'));
  assert.ok(singleDisplayNames.includes('deepseek-grouped (Low)'));
  const singleGroup = Object.values(singleRewritten.groupedModels)[0];
  assert.equal(singleGroup.displayName, 'deepseek-grouped');
  const singleMeta = customModels.extractCustomModelBrandMeta(singleConfig);
  assert.equal(singleMeta[0].label, 'deepseek-v4.1-flash');
  assert.equal(singleMeta[0].baseLabel, 'deepseek-v4.1-flash');
  assert.equal(singleMeta[0].providerBadge, '');
  assert.equal(singleMeta[1].label, 'deepseek-grouped');
  assert.equal(singleMeta[1].providerBadge, '');

  const multiConfig = {
    enabled: true,
    providers: [
      {
        id: 'prov-a',
        name: 'RelayA',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.relay-a.example/v1',
        apiKey: 'sk-a',
        enabled: true,
        models: [
          { id: 'deepseek-v4.1-flash', slot: 1649, effort: 'high', thinking: true },
          { id: 'claude-sonnet-4-6', slot: 1645, effort: 'high', thinking: true },
          { id: 'gpt-6.3-astra', slot: 1646, effort: 'high', thinking: true, levels: ['low', 'high'], levelSlots: { low: 1647 } }
        ]
      },
      {
        id: 'prov-b',
        name: 'RelayB',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.relay-b.example/v1',
        apiKey: 'sk-b',
        enabled: true,
        models: [
          { id: 'deepseek-v4.1-flash', slot: 1650, effort: 'high', thinking: true },
          { id: 'gpt-6.3-astra', slot: 1648, effort: 'high', thinking: true, levels: ['low', 'high'], levelSlots: { low: 1644 } }
        ]
      }
    ]
  };

  const multiCm = customModels.createModels(multiConfig);
  const multiRewritten = JSON.parse(multiCm.rewrite('{"models":{}}', false));
  const multiModelsByPlaceholder = new Map(Object.values(multiRewritten.models).map((v) => [v.model, v.displayName]));
  assert.equal(multiModelsByPlaceholder.get('MODEL_PLACEHOLDER_M1649'), 'deepseek-v4.1-flash \u00b7 RelayA');
  assert.equal(multiModelsByPlaceholder.get('MODEL_PLACEHOLDER_M1650'), 'deepseek-v4.1-flash \u00b7 RelayB');
  assert.equal(multiModelsByPlaceholder.get('MODEL_PLACEHOLDER_M1645'), 'claude-sonnet-4-6');
  assert.equal(multiModelsByPlaceholder.get('MODEL_PLACEHOLDER_M1646'), 'gpt-6.3-astra \u00b7 RelayA (High)');
  assert.equal(multiModelsByPlaceholder.get('MODEL_PLACEHOLDER_M1648'), 'gpt-6.3-astra \u00b7 RelayB (High)');
  const groupedDisplayNames = Object.values(multiRewritten.groupedModels).map((g) => g.displayName).sort();
  assert.deepEqual(groupedDisplayNames, [
    'gpt-6.3-astra \u00b7 RelayA',
    'gpt-6.3-astra \u00b7 RelayB'
  ]);
  assert.equal(modelIcons.stripThinkingEffortSuffix('gpt-6.3-astra \u00b7 RelayA (High)'), 'gpt-6.3-astra \u00b7 RelayA');
  assert.equal(modelIcons.stripThinkingEffortSuffix('deepseek-v4.1-flash \u00b7 RelayMax'), 'deepseek-v4.1-flash \u00b7 RelayMax');

  const multiStatusNames = multiCm.status().map((s) => s.name);
  assert.deepEqual(multiStatusNames, [
    'deepseek-v4.1-flash \u00b7 RelayA',
    'claude-sonnet-4-6',
    'gpt-6.3-astra \u00b7 RelayA',
    'deepseek-v4.1-flash \u00b7 RelayB',
    'gpt-6.3-astra \u00b7 RelayB'
  ]);

  const multiMeta = customModels.extractCustomModelBrandMeta(multiConfig);
  assert.equal(multiMeta.length, 5);
  assert.equal(multiMeta[0].label, 'deepseek-v4.1-flash \u00b7 RelayA');
  assert.equal(multiMeta[0].baseLabel, 'deepseek-v4.1-flash');
  assert.equal(multiMeta[0].providerBadge, 'RelayA');
  assert.equal(multiMeta[1].label, 'claude-sonnet-4-6');
  assert.equal(multiMeta[1].providerBadge, '');
  assert.equal(multiMeta[3].label, 'deepseek-v4.1-flash \u00b7 RelayB');
  assert.equal(multiMeta[3].baseLabel, 'deepseek-v4.1-flash');
  assert.equal(multiMeta[3].providerBadge, 'RelayB');

  const fallbackConfig = {
    enabled: true,
    providers: [
      {
        id: 'local-1',
        name: '',
        protocol: 'chat',
        baseUrl: 'http://127.0.0.1:8000/v1',
        apiKey: 'sk-1',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1630, effort: 'high' }]
      },
      {
        id: 'cloud-2',
        name: '',
        protocol: 'chat',
        baseUrl: 'https://api.relay-cloud.io/v1',
        apiKey: 'sk-2',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1631, effort: 'high' }]
      },
      {
        id: 'same-name-1',
        name: 'SharedRelay',
        protocol: 'chat',
        baseUrl: 'https://api.node1.example/v1',
        apiKey: 'sk-3',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1632, effort: 'high' }]
      },
      {
        id: 'same-name-2',
        name: 'SharedRelay',
        protocol: 'chat',
        baseUrl: 'https://api.node2.example/v1',
        apiKey: 'sk-4',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1633, effort: 'high' }]
      }
    ]
  };
  const fallbackMeta = customModels.extractCustomModelBrandMeta(fallbackConfig);
  assert.equal(fallbackMeta[0].providerBadge, '127.0.0.1:8000');
  assert.equal(fallbackMeta[0].label, 'deepseek-v4.1-flash \u00b7 127.0.0.1:8000');
  assert.equal(fallbackMeta[1].providerBadge, 'relay-cloud.io');
  assert.equal(fallbackMeta[1].label, 'deepseek-v4.1-flash \u00b7 relay-cloud.io');
  assert.equal(fallbackMeta[2].providerBadge, 'SharedRelay (node1.example)');
  assert.equal(fallbackMeta[3].providerBadge, 'SharedRelay (node2.example)');
  assert.equal(new Set(fallbackMeta.map((x) => x.providerBadge)).size, 4);
});

test('W31-Pro1-02: duplicate rows render provider badges, target isolated slots on inline effort click, and stay idempotent across repaints', () => {
  const cfg = {
    enabled: true,
    providers: [
      {
        id: 'prov-a',
        name: 'RelayA',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.relay-a.example/v1',
        apiKey: 'sk-a',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1649, effort: 'high', thinking: true }]
      },
      {
        id: 'prov-b',
        name: 'RelayB',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.relay-b.example/v1',
        apiKey: 'sk-b',
        enabled: true,
        models: [{ id: 'deepseek-v4.1-flash', slot: 1650, effort: 'high', thinking: true }]
      }
    ]
  };
  const metaList = customModels.extractCustomModelBrandMeta(cfg);
  const env = createInstrumentedDomEnv();

  const trigger = env.createNode('button');
  trigger.setAttribute('data-testid', 'model-selector-trigger');
  const triggerLabel = env.createNode('span');
  triggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  const triggerText = env.document.createTextNode('deepseek-v4.1-flash \u00b7 RelayB');
  triggerLabel.appendChild(triggerText);
  trigger.appendChild(triggerLabel);
  env.document.body.appendChild(trigger);

  const menu = env.createNode('div');
  menu.setAttribute('data-testid', 'model-selector-panel');

  const row1 = env.createNode('div');
  row1.setAttribute('data-testid', 'model-selector-item');
  const label1 = env.createNode('span');
  label1.setAttribute('data-testid', 'model-selector-row-label-text');
  label1.appendChild(env.document.createTextNode('deepseek-v4.1-flash \u00b7 RelayA'));
  row1.appendChild(label1);
  menu.appendChild(row1);

  const row2 = env.createNode('div');
  row2.setAttribute('data-testid', 'model-selector-item');
  const label2 = env.createNode('span');
  label2.setAttribute('data-testid', 'model-selector-row-label-text');
  label2.appendChild(env.document.createTextNode('deepseek-v4.1-flash \u00b7 RelayB'));
  row2.appendChild(label2);
  menu.appendChild(row2);

  env.document.body.appendChild(menu);

  const quickCalls = [];
  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = metaList;
  env.ctx.__opts = {
    onQuickEffort(payload) {
      quickCalls.push(payload);
      return { ok: true };
    }
  };

  const handle = vm.runInContext(
    `(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels, __opts)`,
    env.ctx
  );

  const pill1 = row1.querySelector('[data-cv-provider-badge]');
  const pill2 = row2.querySelector('[data-cv-provider-badge]');
  const trigPill = trigger.querySelector('[data-cv-provider-badge]');
  assert.ok(pill1 && pill1.getAttribute('data-cv-provider-badge') === 'RelayA');
  assert.ok(pill2 && pill2.getAttribute('data-cv-provider-badge') === 'RelayB');
  assert.ok(trigPill && trigPill.getAttribute('data-cv-provider-badge') === 'RelayB');
  assert.equal(row1.dataset.cvMatchedLabel, 'deepseek-v4.1-flash \u00b7 RelayA');
  assert.equal(row2.dataset.cvMatchedLabel, 'deepseek-v4.1-flash \u00b7 RelayB');

  const bar1 = row1.querySelector('[data-cv-inline-effort-bar="true"]');
  const bar2 = row2.querySelector('[data-cv-inline-effort-bar="true"]');
  assert.equal(bar1.dataset.cvSlot, '1649');
  assert.equal(bar2.dataset.cvSlot, '1650');

  env.resetCounters();
  env.setTrackDomWrites(true);
  handle.repaint();
  handle.repaint();
  env.setTrackDomWrites(false);
  assert.equal(env.counters.domWrites, 0);

  const row2LowBtn = bar2.querySelectorAll('.cv-inline-effort-pill').find((b) => b.dataset.cvEffortLevel === 'low');
  assert.ok(row2LowBtn);
  row2LowBtn.click();
  assert.equal(quickCalls.length, 1);
  assert.equal(quickCalls[0].slot, 1650);
  assert.equal(quickCalls[0].effort, 'low');
  assert.equal(bar2.dataset.cvEffort, 'low');
  assert.equal(bar1.dataset.cvEffort, 'high');

  handle.repaint();
  const row2MaxBtn = row2.querySelectorAll('.cv-inline-effort-pill').find((b) => b.dataset.cvEffortLevel === 'max');
  assert.ok(row2MaxBtn);
  row2MaxBtn.click();
  assert.equal(quickCalls.length, 2);
  assert.equal(quickCalls[1].slot, 1650);
  assert.equal(quickCalls[1].effort, 'max');

  triggerText.textContent = 'deepseek-v4.1-flash \u00b7 RelayA';
  handle.repaint();
  assert.equal(trigger.querySelector('[data-cv-provider-badge]')?.getAttribute('data-cv-provider-badge'), 'RelayA');

  handle.dispose();
});

test('W31-Pro1-03: R31-01 inline effort bar supports high -> low -> high round-trip and rolls back to last confirmed effort on secondary failure', async () => {
  const env = createInstrumentedDomEnv();
  const menu = env.createNode('div');
  menu.setAttribute('data-testid', 'model-selector-panel');
  const row = env.createNode('div');
  row.setAttribute('data-testid', 'model-selector-item');
  const label = env.createNode('span');
  label.setAttribute('data-testid', 'model-selector-row-label-text');
  label.textContent = 'DeepSeek V4.1';
  row.appendChild(label);
  menu.appendChild(row);
  env.document.body.appendChild(menu);

  const calls = [];
  let mode = 'ok';
  let deferredResolvers = [];

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = [
    {
      label: 'DeepSeek V4.1',
      id: 'deepseek-v4.1-flash',
      brand: 'deepseek',
      slot: 1648,
      effort: 'high',
      grouped: false,
      supportsEffort: true,
      quickLevels: ['none', 'low', 'high', 'max']
    }
  ];
  env.ctx.__opts = {
    onQuickEffort(payload) {
      calls.push(payload);
      if (mode === 'fail') return Promise.resolve({ ok: false });
      if (mode === 'reject') return Promise.reject(new Error('save_failed'));
      if (mode === 'defer') {
        return new Promise((resolve) => {
          deferredResolvers.push(resolve);
        });
      }
      return { ok: true };
    }
  };

  const handle = vm.runInContext(
    `(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels, __opts)`,
    env.ctx
  );

  const getBtn = (lvl) => row.querySelectorAll('.cv-inline-effort-pill').find((b) => b.dataset.cvEffortLevel === lvl);
  const getBar = () => row.querySelector('[data-cv-inline-effort-bar="true"]');

  assert.equal(getBar().dataset.cvEffort, 'high');
  assert.equal(getBtn('high').classList.contains('is-active'), true);

  getBtn('low').click();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].effort, 'low');
  assert.equal(getBar().dataset.cvEffort, 'low');
  assert.equal(getBtn('low').classList.contains('is-active'), true);
  assert.equal(getBtn('high').classList.contains('is-active'), false);

  handle.repaint();

  getBtn('high').click();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].effort, 'high');
  assert.equal(getBar().dataset.cvEffort, 'high');
  assert.equal(getBtn('high').classList.contains('is-active'), true);

  getBtn('low').click();
  assert.equal(calls.length, 3);
  assert.equal(getBar().dataset.cvEffort, 'low');

  mode = 'fail';
  getBtn('max').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 4);
  assert.equal(calls[3].effort, 'max');
  assert.equal(getBar().dataset.cvEffort, 'low');
  assert.equal(getBtn('low').classList.contains('is-active'), true);
  assert.equal(getBtn('max').classList.contains('is-active'), false);

  mode = 'defer';
  getBtn('high').click();
  assert.equal(getBar().dataset.cvEffort, 'high');
  mode = 'reject';
  getBtn('max').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(getBar().dataset.cvEffort, 'low');
  deferredResolvers.forEach((fn) => fn({ ok: true }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(getBar().dataset.cvEffort, 'low');

  handle.dispose();
});

test('W31-Pro1-04: R31-02 120Hz streaming fast-skip runs 500 characterData mutations with zero deep queries while keeping trigger responsive', () => {
  const env = createInstrumentedDomEnv();
  const messageList = env.createNode('div');
  messageList.setAttribute('data-testid', 'message-list');
  const agentResp = env.createNode('div');
  agentResp.className = 'agent-response';
  const assistantMsg = env.createNode('div');
  assistantMsg.className = 'assistant-message';
  const para = env.createNode('p');
  const streamText = env.document.createTextNode('init');
  para.appendChild(streamText);
  const pre = env.createNode('pre');
  pre.className = 'code-block';
  const code = env.createNode('code');
  const codeText = env.document.createTextNode('const x = 1;');
  code.appendChild(codeText);
  pre.appendChild(code);
  assistantMsg.appendChild(para);
  assistantMsg.appendChild(pre);
  agentResp.appendChild(assistantMsg);
  messageList.appendChild(agentResp);
  env.document.body.appendChild(messageList);

  const composer = env.createNode('div');
  composer.className = 'surface-composer';
  const trigger = env.createNode('button');
  trigger.setAttribute('data-testid', 'model-selector-trigger');
  const triggerLabel = env.createNode('span');
  triggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  const triggerText = env.document.createTextNode('DeepSeek V4');
  triggerLabel.appendChild(triggerText);
  trigger.appendChild(triggerLabel);
  composer.appendChild(trigger);
  env.document.body.appendChild(composer);

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = [
    { label: 'DeepSeek V4', id: 'deepseek-v4', brand: 'deepseek' },
    { label: 'Claude Opus 4.6', id: 'claude-opus-4-6', brand: 'claude' }
  ];

  const handle = vm.runInContext(
    `(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`,
    env.ctx
  );
  const obs = env.observers[0];
  assert.ok(obs);

  env.resetRafCount();
  env.resetCounters();

  for (let i = 0; i < 250; i += 1) {
    streamText.textContent = `tok-${i}`;
    obs.emit([{ type: 'characterData', target: streamText, addedNodes: [], removedNodes: [] }]);
    codeText.textContent = `const x = ${i};`;
    obs.emit([{ type: 'characterData', target: codeText, addedNodes: [], removedNodes: [] }]);
  }

  assert.equal(env.getRafCount(), 0);
  assert.equal(env.counters.querySelector, 0);
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.closest, 0);
  assert.equal(env.counters.matches, 0);

  const extraCodeBlock = env.createNode('pre');
  extraCodeBlock.className = 'code-block';
  extraCodeBlock.appendChild(env.document.createTextNode('fn()'));
  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [extraCodeBlock], removedNodes: [] }]);
  assert.equal(env.getRafCount(), 0);
  assert.equal(env.counters.querySelector, 0);
  assert.equal(env.counters.querySelectorAll, 0);

  triggerText.textContent = 'Claude Opus 4.6';
  obs.emit([{ type: 'characterData', target: triggerText, addedNodes: [], removedNodes: [] }]);
  assert.equal(env.getRafCount(), 1);
  env.flushRaf();
  assert.equal(trigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'claude');

  handle.dispose();
});

test('W31-Pro1-05: R31-02 split-view mounts both triggers and both scoped menus independently with per-menu missing-model refresh', async () => {
  const env = createInstrumentedDomEnv();

  const leftPane = env.createNode('div');
  const leftTrigger = env.createNode('button');
  leftTrigger.setAttribute('data-testid', 'model-selector-trigger');
  const leftTriggerLabel = env.createNode('span');
  leftTriggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  const leftTriggerText = env.document.createTextNode('DeepSeek V4');
  leftTriggerLabel.appendChild(leftTriggerText);
  leftTrigger.appendChild(leftTriggerLabel);
  leftPane.appendChild(leftTrigger);

  const leftMenu = env.createNode('div');
  leftMenu.setAttribute('data-testid', 'model-selector-panel');
  const leftCustomRow = env.createNode('div');
  leftCustomRow.setAttribute('data-testid', 'model-selector-item');
  const leftCustomLabel = env.createNode('span');
  leftCustomLabel.setAttribute('data-testid', 'model-selector-row-label-text');
  leftCustomLabel.textContent = 'DeepSeek V4';
  leftCustomRow.appendChild(leftCustomLabel);
  let leftRefreshClicks = 0;
  const leftRefreshBtn = env.createNode('button');
  leftRefreshBtn.setAttribute('data-testid', 'model-selector-header-refresh');
  leftRefreshBtn.addEventListener('click', () => { leftRefreshClicks += 1; });
  leftMenu.appendChild(leftRefreshBtn);
  leftMenu.appendChild(leftCustomRow);
  leftPane.appendChild(leftMenu);

  const rightPane = env.createNode('div');
  const rightTrigger = env.createNode('button');
  rightTrigger.setAttribute('data-testid', 'model-selector-trigger');
  const rightTriggerLabel = env.createNode('span');
  rightTriggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  const rightTriggerText = env.document.createTextNode('Claude Opus 4.6');
  rightTriggerLabel.appendChild(rightTriggerText);
  rightTrigger.appendChild(rightTriggerLabel);
  rightPane.appendChild(rightTrigger);

  const rightMenu = env.createNode('div');
  rightMenu.setAttribute('data-testid', 'model-selector-panel');
  const rightNativeRow = env.createNode('div');
  rightNativeRow.setAttribute('data-testid', 'model-selector-item');
  const rightNativeLabel = env.createNode('span');
  rightNativeLabel.setAttribute('data-testid', 'model-selector-row-label-text');
  rightNativeLabel.textContent = 'Built-in Native Model';
  rightNativeRow.appendChild(rightNativeLabel);
  let rightRefreshClicks = 0;
  const rightRefreshBtn = env.createNode('button');
  rightRefreshBtn.setAttribute('data-testid', 'model-selector-header-refresh');
  rightRefreshBtn.addEventListener('click', () => { rightRefreshClicks += 1; });
  rightMenu.appendChild(rightRefreshBtn);
  rightMenu.appendChild(rightNativeRow);
  rightPane.appendChild(rightMenu);

  env.document.body.appendChild(leftPane);
  env.document.body.appendChild(rightPane);

  let getLabelsCount = 0;
  let currentLabels = [
    { label: 'DeepSeek V4', id: 'deepseek-v4', brand: 'deepseek' },
    { label: 'Claude Opus 4.6', id: 'claude-opus-4-6', brand: 'claude' }
  ];

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__getLabels = () => {
    getLabelsCount += 1;
    return currentLabels;
  };

  const handle = vm.runInContext(
    `(${modelIcons.installModelIcons.toString()})(__sprite, __getLabels)`,
    env.ctx
  );

  assert.equal(leftTrigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'deepseek');
  assert.equal(rightTrigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'claude');
  assert.ok(leftMenu.querySelector('[data-cv-external-models-footer="true"]'));
  assert.ok(rightMenu.querySelector('[data-cv-external-models-footer="true"]'));

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(leftRefreshClicks, 0);
  assert.equal(rightRefreshClicks, 1);

  const callsBeforeSecondTriggerChange = getLabelsCount;
  currentLabels = [
    ...currentLabels,
    { label: 'Gemini 4 Pro', id: 'gemini-4-pro', brand: 'gemini' }
  ];
  rightTriggerText.textContent = 'Gemini 4 Pro';
  handle.repaint();
  assert.ok(getLabelsCount > callsBeforeSecondTriggerChange);
  assert.equal(rightTrigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'gemini');
  assert.equal(leftTrigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'deepseek');

  handle.dispose();
});
