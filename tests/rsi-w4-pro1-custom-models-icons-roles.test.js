'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const modelIcons = require('../lib/model-icons');
const customModels = require('../lib/custom-models');
const rolePicker = require('../lib/role-picker');
const { acquireSyncFileLock } = require('../lib/meter-storage');

function createMiniXmlAndDomEnv() {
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
        return cur.tagName && (cur.tagName.toLowerCase() === 'html' || cur.tagName.toLowerCase() === 'body' || cur.tagName.toLowerCase() === 'head');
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
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    while ((m = attrRe.exec(rest)) !== null) {
      const val = el.getAttribute(m[1]);
      if (m[2] !== undefined) {
        if (val !== m[2]) return false;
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

  function parseSvgXml(markup) {
    const root = createNode('document', 1);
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
      const el = createNode(tag, 1);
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
    return {
      getElementById(id) {
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.id === id) return ch;
            const found = walk(ch);
            if (found) return found;
          }
          return null;
        };
        return walk(root);
      }
    };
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
      parseFromString(str) { return parseSvgXml(str); }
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
    createNode,
    flushRaf,
    getRafCount: () => rafScheduledCount,
    resetRafCount: () => { rafScheduledCount = 0; },
    getQsaCalls: () => qsaCalls,
    resetQsaCalls: () => { qsaCalls = 0; }
  };
}

function collectSvgIdsAndRefs(svgEl) {
  const ids = [];
  const urlRefs = [];
  const hrefRefs = [];
  const walk = (n) => {
    for (const ch of n.children) {
      const id = ch.getAttribute('id');
      if (id) ids.push(id);
      for (const attr of ch.attributes) {
        if (attr.name === 'id') continue;
        const val = String(attr.value || '');
        const re = /url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g;
        let m;
        while ((m = re.exec(val)) !== null) urlRefs.push(m[1]);
        if ((attr.name === 'href' || attr.name === 'xlink:href') && val.startsWith('#')) {
          hrefRefs.push(val.slice(1));
        }
      }
      walk(ch);
    }
  };
  walk(svgEl);
  return { ids, urlRefs, hrefRefs };
}

test('R4-01a: createBrandSvg rewrites unique gradient/clip/mask/href IDs across hidden and visible instances', () => {
  const env = createMiniXmlAndDomEnv();
  const extraSymbol = '<symbol id="cv-logo-custom" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="rg-base"><stop offset="0%" stop-color="#fff"/></radialGradient><radialGradient id="rg-ref" href="#rg-base"/><clipPath id="cp-1"><rect width="24" height="24"/></clipPath><mask id="mk-1"><rect width="24" height="24" fill="#fff"/></mask></defs><g clip-path="url(#cp-1)" mask="url(#mk-1)"><path id="shape-1" fill="url(#rg-ref)" d="M0 0h24v24H0z"/><use xlink:href="#shape-1"/></g></symbol>';
  const customSprite = modelIcons.MODEL_ICON_SPRITE.replace(/<symbol id="cv-logo-custom"[\s\S]*?<\/symbol>/, extraSymbol);

  const hiddenWrap = env.createNode('div');
  hiddenWrap.style.cssText = 'display:none';
  const visibleMenu = env.createNode('div');
  visibleMenu.setAttribute('data-testid', 'model-selector-panel');
  env.document.body.appendChild(hiddenWrap);
  env.document.body.appendChild(visibleMenu);

  const brandFixtures = [
    { label: 'Gemini 4 Pro', id: 'gemini-4-pro', brand: 'gemini' },
    { label: 'Qwen 3 Coder', id: 'qwen-3-coder', brand: 'qwen' },
    { label: 'MiniMax M2', id: 'minimax-m2', brand: 'minimax' },
    { label: 'Meta Relay Model', id: 'open-70b', baseUrl: 'https://api.meta.ai/v1' },
    { label: 'Custom Mask Model', id: 'my-local-model', baseUrl: 'https://relay.example.com/v1' }
  ];

  for (const container of [hiddenWrap, visibleMenu]) {
    for (const item of brandFixtures) {
      const row = env.createNode('div');
      row.setAttribute('data-testid', 'model-selector-item');
      row.setAttribute('data-model-label', item.label);
      const labelEl = env.createNode('span');
      labelEl.setAttribute('data-testid', 'model-selector-row-label-text');
      labelEl.textContent = item.label;
      row.appendChild(labelEl);
      container.appendChild(row);
    }
  }

  env.ctx.__sprite = customSprite;
  env.ctx.__labels = brandFixtures;
  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env.ctx);

  const hiddenSvgs = hiddenWrap.querySelectorAll('svg[data-cv-brand]');
  const visibleSvgs = visibleMenu.querySelectorAll('svg[data-cv-brand]');
  assert.equal(hiddenSvgs.length, brandFixtures.length);
  assert.equal(visibleSvgs.length, brandFixtures.length);

  const allGlobalIds = new Set();
  for (let i = 0; i < brandFixtures.length; i += 1) {
    const hSvg = hiddenSvgs[i];
    const vSvg = visibleSvgs[i];
    const hInfo = collectSvgIdsAndRefs(hSvg);
    const vInfo = collectSvgIdsAndRefs(vSvg);
    assert.ok(hInfo.ids.length > 0, `expected gradient/clip/mask IDs for ${brandFixtures[i].label}`);
    assert.equal(hInfo.ids.length, vInfo.ids.length);

    const hIdSet = new Set(hInfo.ids);
    const vIdSet = new Set(vInfo.ids);
    for (const id of hInfo.ids) {
      assert.equal(vIdSet.has(id), false, `duplicate SVG id leaked across instances: ${id}`);
      assert.equal(allGlobalIds.has(id), false, `duplicate SVG id in document: ${id}`);
      allGlobalIds.add(id);
    }
    for (const id of vInfo.ids) {
      assert.equal(allGlobalIds.has(id), false, `duplicate SVG id in document: ${id}`);
      allGlobalIds.add(id);
    }
    for (const ref of hInfo.urlRefs) assert.equal(hIdSet.has(ref), true, `broken url(#${ref}) in hidden SVG`);
    for (const ref of vInfo.urlRefs) assert.equal(vIdSet.has(ref), true, `broken url(#${ref}) in visible SVG`);
    for (const ref of hInfo.hrefRefs) assert.equal(hIdSet.has(ref), true, `broken href=#${ref} in hidden SVG`);
    for (const ref of vInfo.hrefRefs) assert.equal(vIdSet.has(ref), true, `broken href=#${ref} in visible SVG`);
  }

  const metaHidden = hiddenSvgs[3];
  const metaVisible = visibleSvgs[3];
  assert.equal(metaHidden.getAttribute('data-cv-brand'), 'meta');
  assert.equal(metaVisible.getAttribute('data-cv-brand'), 'meta');

  handle.dispose();
});

test('R4-01b: resolveBrandLocal matches resolveModelBrand for meta.ai and llama providers', () => {
  const cases = [
    { label: 'Relay Alpha', id: 'alpha-1', baseUrl: 'https://api.meta.ai/v1', expected: 'meta' },
    { label: 'Relay Beta', id: 'beta-1', providerName: 'Llama Cloud', expected: 'meta' },
    { label: 'Relay Gamma', id: 'gamma-1', provider: 'llama', expected: 'meta' },
    { label: 'Relay Delta', id: 'delta-1', providerId: 'llama', expected: 'meta' }
  ];

  for (const item of cases) {
    assert.equal(modelIcons.resolveModelBrand(item), item.expected);
  }

  const env = createMiniXmlAndDomEnv();
  const menu = env.createNode('div');
  menu.setAttribute('data-testid', 'model-selector-panel');
  env.document.body.appendChild(menu);

  for (const item of cases) {
    const row = env.createNode('div');
    row.setAttribute('data-testid', 'model-selector-item');
    row.setAttribute('data-model-label', item.label);
    const labelEl = env.createNode('span');
    labelEl.setAttribute('data-testid', 'model-selector-row-label-text');
    labelEl.textContent = item.label;
    row.appendChild(labelEl);
    menu.appendChild(row);
  }

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = cases;
  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env.ctx);

  const svgs = menu.querySelectorAll('svg[data-cv-brand]');
  assert.equal(svgs.length, cases.length);
  for (let i = 0; i < cases.length; i += 1) {
    assert.equal(svgs[i].getAttribute('data-cv-brand'), cases[i].expected);
  }
  handle.dispose();
});

test('R4-01c: MutationObserver filters chat streaming noise and dispose clears autoMenuRefreshTimer', async () => {
  const env = createMiniXmlAndDomEnv();
  const chatArea = env.createNode('div');
  chatArea.setAttribute('data-testid', 'chat-messages');
  const msgParagraph = env.createNode('p');
  const streamText = env.document.createTextNode('hello');
  msgParagraph.appendChild(streamText);
  chatArea.appendChild(msgParagraph);
  env.document.body.appendChild(chatArea);

  const trigger = env.createNode('button');
  trigger.setAttribute('data-testid', 'model-selector-trigger');
  const triggerLabel = env.createNode('span');
  triggerLabel.setAttribute('data-testid', 'model-selector-trigger-label');
  const triggerText = env.document.createTextNode('DeepSeek V4');
  triggerLabel.appendChild(triggerText);
  trigger.appendChild(triggerLabel);
  env.document.body.appendChild(trigger);

  env.ctx.__sprite = modelIcons.MODEL_ICON_SPRITE;
  env.ctx.__labels = [
    { label: 'DeepSeek V4', id: 'deepseek-v4', brand: 'deepseek' },
    { label: 'Gemini 4 Pro', id: 'gemini-4-pro', brand: 'gemini' }
  ];
  const handle = vm.runInContext(`(${modelIcons.installModelIcons.toString()})(__sprite, () => __labels)`, env.ctx);
  const obs = env.observers[0];
  assert.ok(obs);

  env.resetRafCount();
  env.resetQsaCalls();

  for (let i = 0; i < 60; i += 1) {
    streamText.textContent += ' token';
    obs.emit([{ type: 'characterData', target: streamText, addedNodes: [], removedNodes: [] }]);
    const chunkSpan = env.createNode('span');
    chunkSpan.textContent = `chunk-${i}`;
    msgParagraph.appendChild(chunkSpan);
    obs.emit([{ type: 'childList', target: msgParagraph, addedNodes: [chunkSpan], removedNodes: [] }]);
    const rawText = env.document.createTextNode(`t-${i}`);
    msgParagraph.appendChild(rawText);
    obs.emit([{ type: 'childList', target: msgParagraph, addedNodes: [rawText], removedNodes: [] }]);
  }

  assert.equal(env.getRafCount(), 0);
  assert.equal(env.getQsaCalls(), 0);

  triggerText.textContent = 'Gemini 4 Pro';
  obs.emit([{ type: 'characterData', target: triggerText, addedNodes: [], removedNodes: [] }]);
  assert.equal(env.getRafCount(), 1);
  env.flushRaf();
  assert.equal(trigger.querySelector('svg[data-cv-brand]')?.getAttribute('data-cv-brand'), 'gemini');

  env.resetRafCount();
  const portal = env.createNode('div');
  const menuPanel = env.createNode('div');
  menuPanel.setAttribute('data-testid', 'model-selector-panel');
  const nativeRow = env.createNode('div');
  nativeRow.setAttribute('data-testid', 'model-selector-item');
  nativeRow.textContent = 'Built-in Native Model';
  let refreshClickCount = 0;
  const refreshBtn = env.createNode('button');
  refreshBtn.setAttribute('data-testid', 'model-selector-header-refresh');
  refreshBtn.addEventListener('click', () => { refreshClickCount += 1; });
  menuPanel.appendChild(refreshBtn);
  menuPanel.appendChild(nativeRow);
  portal.appendChild(menuPanel);
  env.document.body.appendChild(portal);

  obs.emit([{ type: 'childList', target: env.document.body, addedNodes: [portal], removedNodes: [] }]);
  assert.equal(env.getRafCount(), 1);
  env.flushRaf();

  handle.dispose();
  await new Promise((resolve) => setTimeout(resolve, 140));
  assert.equal(refreshClickCount, 0);

  env.resetQsaCalls();
  env.windowObj.dispatchEvent({ type: 'cv:models-updated', detail: [] });
  assert.equal(env.getQsaCalls(), 0);
});

test('R4-02a: saveQuickEffort preserves deepseek protocol, apiKey, subagentRouting and grouped levelSlots', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-r4-02a-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'models.json');

  const initial = {
    enabled: true,
    subagentRouting: {
      mode: 'custom',
      targetModelId: 'ds::deepseek-reasoner',
      slotOverrides: { flash: 'ds::deepseek-reasoner' }
    },
    providers: [
      {
        id: 'ds',
        name: 'DeepSeek Direct',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-ds-original-secret',
        enabled: true,
        models: [
          { id: 'deepseek-reasoner', slot: 1610, effort: 'high', thinking: true, roles: ['orchestrator'] },
          { id: 'deepseek-grouped', slot: 1611, effort: 'high', thinking: true, levels: ['low', 'high'] }
        ]
      }
    ]
  };
  customModels.saveConfig(initial, cfgFile);
  assert.equal(customModels.readConfig(cfgFile).providers[0].protocol, 'deepseek');

  const afterLow = customModels.saveQuickEffort(1610, 'low', cfgFile);
  assert.equal(JSON.stringify(afterLow).includes('sk-ds-original-secret'), false);
  const diskAfterLow = customModels.readConfig(cfgFile);
  assert.equal(diskAfterLow.providers[0].protocol, 'deepseek');
  assert.equal(diskAfterLow.providers[0].apiKey, 'sk-ds-original-secret');
  assert.equal(diskAfterLow.providers[0].models[0].effort, 'low');
  assert.equal(diskAfterLow.providers[0].models[0].thinking, true);
  assert.deepEqual(diskAfterLow.subagentRouting, initial.subagentRouting);

  customModels.saveQuickEffort(1610, 'none', cfgFile);
  const diskAfterOff = customModels.readConfig(cfgFile);
  assert.equal(diskAfterOff.providers[0].protocol, 'deepseek');
  assert.equal(diskAfterOff.providers[0].models[0].effort, 'none');
  assert.equal(diskAfterOff.providers[0].models[0].thinking, false);

  customModels.saveQuickEffort(1610, 'max', cfgFile);
  const diskAfterMax = customModels.readConfig(cfgFile);
  assert.equal(diskAfterMax.providers[0].protocol, 'deepseek');
  assert.equal(diskAfterMax.providers[0].models[0].effort, 'max');
  assert.equal(diskAfterMax.providers[0].models[0].thinking, true);

  customModels.saveQuickEffort(1611, 'medium', cfgFile);
  const diskAfterGrouped = customModels.readConfig(cfgFile);
  const groupedModel = diskAfterGrouped.providers[0].models[1];
  assert.equal(diskAfterGrouped.providers[0].protocol, 'deepseek');
  assert.equal(groupedModel.effort, 'medium');
  assert.equal(groupedModel.baseEffort, 'high');
  assert.deepEqual(groupedModel.levels, ['low', 'high', 'medium']);
  assert.ok(Number.isInteger(groupedModel.levelSlots.medium));
  assert.notEqual(groupedModel.levelSlots.medium, groupedModel.levelSlots.low);
  assert.equal(customModels.createModels(diskAfterGrouped).enabled, true);

  assert.throws(() => customModels.saveQuickEffort(1699, 'low', cfgFile), /Model slot not found/);
  assert.throws(() => customModels.saveQuickEffort(1610, 'turbo', cfgFile), /Invalid quick effort parameters/);
});

test('R4-02b: saveQuickEffort and saveConfig share target file lock across concurrent processes', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-r4-02b-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'models.json');

  customModels.saveConfig({
    enabled: true,
    providers: [
      {
        id: 'ds',
        preset: 'deepseek',
        protocol: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-ds-concurrent',
        enabled: true,
        models: [
          { id: 'deepseek-a', slot: 1610, effort: 'high', thinking: true },
          { id: 'deepseek-b', slot: 1611, effort: 'high', thinking: true }
        ]
      }
    ]
  }, cfgFile);

  const workerPath = path.resolve(__dirname, '..', 'lib', 'custom-models.js');
  const runWorker = (script) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script], {
      env: { ...process.env, AG_METER_TEST_MODE: '1', WORKER_MOD: workerPath, CFG_FILE: cfgFile },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`worker exit ${code}: ${stderr}`));
    });
  });

  const heldLock = acquireSyncFileLock(cfgFile, { timeoutMs: 2000 });
  const waitingWorker = runWorker(`
    const cm = require(process.env.WORKER_MOD);
    cm.saveQuickEffort(1610, 'low', process.env.CFG_FILE);
  `);
  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(customModels.readConfig(cfgFile).providers[0].models[0].effort, 'high');
  heldLock.release();
  await waitingWorker;
  assert.equal(customModels.readConfig(cfgFile).providers[0].models[0].effort, 'low');

  const jobs = [];
  for (let i = 0; i < 4; i += 1) {
    jobs.push(runWorker(`
      const cm = require(process.env.WORKER_MOD);
      const levels = ['low', 'medium', 'high', 'max'];
      for (let k = 0; k < 5; k += 1) {
        cm.saveQuickEffort(${i % 2 === 0 ? 1610 : 1611}, levels[(k + ${i}) % levels.length], process.env.CFG_FILE);
      }
    `));
  }
  jobs.push(runWorker(`
    const cm = require(process.env.WORKER_MOD);
    for (let k = 0; k < 4; k += 1) {
      const cur = cm.readConfig(process.env.CFG_FILE);
      cur.enabled = true;
      cm.saveConfig(cur, process.env.CFG_FILE);
    }
  `));

  await Promise.all(jobs);

  const finalDisk = customModels.readConfig(cfgFile);
  assert.equal(finalDisk.providers[0].protocol, 'deepseek');
  assert.equal(finalDisk.providers[0].apiKey, 'sk-ds-concurrent');
  assert.equal(finalDisk.providers[0].models.length, 2);
  assert.equal(fs.existsSync(`${path.resolve(cfgFile)}.lock`), false);
});

test('R4-02c: installRolePicker allows companion metadata keys, supports updateRoles and idempotent dispose', () => {
  const ctx = vm.createContext({ roles: { orchestrators: ['cv-o1'], executors: ['cv-e1'] } });
  const nativeParse = vm.runInContext('JSON.parse', ctx);

  const defaultRet = vm.runInContext(`(${rolePicker.installRolePicker.toString()})(roles)`, ctx);
  assert.equal(defaultRet, undefined);

  const parse1 = vm.runInContext('JSON.parse', ctx);
  assert.notEqual(parse1, nativeParse);
  const handle1 = parse1.__agRolePickerHandle;
  assert.ok(handle1 && typeof handle1.updateRoles === 'function' && typeof handle1.dispose === 'function');

  const withMetadata = {
    orchestrators: ['native-o'],
    executors: ['native-e'],
    version: 3,
    schemaVersion: '2026-12',
    updatedAt: 1735000000,
    metadata: { source: 'mendel' }
  };
  const parsedMeta = parse1(JSON.stringify(withMetadata));
  assert.deepEqual([...parsedMeta.orchestrators], ['native-o', 'cv-o1']);
  assert.deepEqual([...parsedMeta.executors], ['native-e', 'cv-e1']);
  assert.equal(parsedMeta.version, 3);
  assert.equal(parsedMeta.schemaVersion, '2026-12');
  assert.equal(JSON.stringify(parsedMeta.metadata), JSON.stringify({ source: 'mendel' }));

  const unrelated = { orchestrators: ['native-o'], executors: ['native-e'], other: 1 };
  assert.equal(JSON.stringify(parse1(JSON.stringify(unrelated))), JSON.stringify(unrelated));

  const nextRoles = { orchestrators: ['cv-o2'], executors: ['cv-e2', 'cv-e2'] };
  assert.equal(handle1.updateRoles(nextRoles), true);
  nextRoles.orchestrators.push('mutated-after-update');
  const afterUpdate = parse1(JSON.stringify({ orchestrators: ['native-o'], executors: ['native-e'], version: 4 }));
  assert.deepEqual([...afterUpdate.orchestrators], ['native-o', 'cv-o2']);
  assert.deepEqual([...afterUpdate.executors], ['native-e', 'cv-e2']);

  assert.equal(handle1.dispose(), true);
  assert.equal(handle1.disposed, true);
  assert.equal(vm.runInContext('JSON.parse', ctx), nativeParse);
  assert.equal(handle1.dispose(), false);
  assert.equal(handle1.updateRoles({ orchestrators: ['cv-o3'], executors: [] }), false);
  assert.equal(JSON.stringify(parse1(JSON.stringify({ orchestrators: ['native-o'], executors: ['native-e'] }))), JSON.stringify({
    orchestrators: ['native-o'],
    executors: ['native-e']
  }));

  const directHandle = vm.runInContext(
    `(${rolePicker.installRolePicker.toString()})({ orchestrators: ['cv-o9'], executors: [] }, { returnHandle: true })`,
    ctx
  );
  assert.ok(directHandle && typeof directHandle.updateRoles === 'function' && typeof directHandle.dispose === 'function');
  const parse2 = vm.runInContext('JSON.parse', ctx);
  assert.deepEqual([...parse2(JSON.stringify({ orchestrators: ['n'], executors: [], version: 5 })).orchestrators], ['n', 'cv-o9']);

  const directHandleNext = vm.runInContext(
    `(${rolePicker.installRolePicker.toString()})({ orchestrators: ['cv-o10'], executors: [] }, { returnHandle: true })`,
    ctx
  );
  assert.equal(directHandle.dispose(), true);
  assert.notEqual(vm.runInContext('JSON.parse', ctx), nativeParse);
  assert.equal(directHandleNext.dispose(), true);
  assert.equal(vm.runInContext('JSON.parse', ctx), nativeParse);

  const origGlobalParse = JSON.parse;
  const hostHandle = rolePicker.installRolePickerWithHandle({ orchestrators: ['cv-host-1'], executors: ['cv-host-2'] });
  try {
    const res = JSON.parse(JSON.stringify({ orchestrators: ['o'], executors: ['e'], version: 7 }));
    assert.deepEqual(res.orchestrators, ['o', 'cv-host-1']);
    assert.deepEqual(res.executors, ['e', 'cv-host-2']);
    assert.equal(res.version, 7);
    assert.equal(hostHandle.dispose(), true);
    assert.equal(JSON.parse, origGlobalParse);
    assert.equal(hostHandle.dispose(), false);
  } finally {
    if (JSON.parse !== origGlobalParse) JSON.parse = origGlobalParse;
  }
});
