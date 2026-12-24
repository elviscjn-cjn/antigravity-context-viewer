'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  bindLiquidGlassPillTabs,
  enhanceNativeSelect,
  closeAllNativeDropdowns
} = require('../src/renderer/context-settings-ui.js');

const {
  HOST_SETTINGS_NAV_IDS,
  buildAlignedHostSettingsNavCss,
  hasForbiddenNavBoldOverride,
  alignHostSettingsNavTypography,
  getNavAlignStyleCacheStats,
  clearNavAlignStyleCacheForTest
} = require('../src/renderer/host-settings-nav-align.js');

function createClassList(node) {
  const tokens = () => String(node.className || '').split(/\s+/).filter(Boolean);
  const save = (set) => {
    node.className = Array.from(set).join(' ');
  };
  return {
    add(...names) {
      const set = new Set(tokens());
      for (const n of names) {
        if (n) set.add(n);
      }
      save(set);
    },
    remove(...names) {
      const set = new Set(tokens());
      for (const n of names) set.delete(n);
      save(set);
    },
    contains(name) {
      return tokens().includes(name);
    },
    toggle(name, force) {
      const set = new Set(tokens());
      const has = set.has(name);
      const next = force === undefined ? !has : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      save(set);
      return next;
    }
  };
}

function createMiniDomEnv() {
  const winListeners = [];
  const mutationObservers = [];
  const resizeObservers = [];
  const mqlListeners = [];

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      this.disconnectCount = 0;
      mutationObservers.push(this);
    }
    observe() {
      this.connected = true;
    }
    disconnect() {
      this.connected = false;
      this.disconnectCount += 1;
    }
    trigger(records = []) {
      if (this.connected) this.cb(records);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      this.disconnectCount = 0;
      resizeObservers.push(this);
    }
    observe() {
      this.connected = true;
    }
    disconnect() {
      this.connected = false;
      this.disconnectCount += 1;
    }
    trigger(entries = []) {
      if (this.connected) this.cb(entries);
    }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.parentElement = null;
      this.children = [];
      this.childNodes = [];
      this.attrs = new Map();
      this.listeners = [];
      this.className = '';
      this.id = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.title = '';
      this.type = '';
      this._textContent = '';
      this._innerHTML = '';
      this._isConnected = true;
      this._rect = { left: 0, top: 0, right: 120, bottom: 32, width: 120, height: 32 };
      this.offsetWidth = 120;
      this.offsetHeight = 32;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this.clientLeft = 0;
      this.clientTop = 0;
      this.focused = false;
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
        removeProperty(k) { this._props.delete(k); }
      };
      this.classList = createClassList(this);
    }
    get isConnected() {
      if (this._isConnected === false) return false;
      let cur = this;
      while (cur) {
        if (cur._isConnected === false) return false;
        if (cur === doc.documentElement || cur === doc.body || cur === doc.shadowRoot) return true;
        cur = cur.parentNode;
      }
      return this._isConnected;
    }
    set isConnected(v) {
      this._isConnected = Boolean(v);
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get options() {
      if (this.tagName !== 'SELECT') return undefined;
      return this.querySelectorAll('option');
    }
    get textContent() {
      if (this.childNodes.length === 0) return this._textContent;
      return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
      this.childNodes = [];
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      if (v === '') {
        this.children = [];
        this.childNodes = [];
      }
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.getAttribute(k) !== null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.remove === 'function') child.remove();
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode && typeof child.remove === 'function') child.remove();
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      const cIdx = this.childNodes.indexOf(ref);
      if (cIdx >= 0) this.childNodes.splice(cIdx, 0, child);
      else this.childNodes.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      const cIdx = this.parentNode.childNodes.indexOf(this);
      if (cIdx >= 0) this.parentNode.childNodes.splice(cIdx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() {
      this.focused = true;
    }
    scrollIntoView() {}
    addEventListener(type, fn, capture = false) {
      this.listeners.push({ type, fn, capture: Boolean(capture) });
    }
    removeEventListener(type, fn, capture = false) {
      const cap = Boolean(capture);
      for (let i = this.listeners.length - 1; i >= 0; i -= 1) {
        if (this.listeners[i].type === type && this.listeners[i].fn === fn && this.listeners[i].capture === cap) {
          this.listeners.splice(i, 1);
        }
      }
    }
    dispatchEvent(ev) {
      const eventObj = Object.assign({
        target: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() {}
      }, ev || {});
      for (const item of this.listeners.slice()) {
        if (item.type === eventObj.type) item.fn(eventObj);
      }
      return eventObj;
    }
    matches(selector) {
      const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      return groups.some((raw) => {
        const sel = raw.replace(/^:scope\s*>\s*/, '');
        const tagMatch = sel.match(/^([a-z0-9-]+)/i);
        if (tagMatch && this.tagName !== tagMatch[1].toUpperCase()) return false;
        const idMatches = sel.match(/#[a-zA-Z0-9_-]+/g) || [];
        for (const idTok of idMatches) {
          if (this.id !== idTok.slice(1)) return false;
        }
        const clsMatches = sel.match(/\.[a-zA-Z0-9_-]+/g) || [];
        for (const clsTok of clsMatches) {
          if (!this.classList.contains(clsTok.slice(1))) return false;
        }
        const attrMatches = sel.match(/\[[^\]]+\]/g) || [];
        for (const attrTok of attrMatches) {
          const inner = attrTok.slice(1, -1);
          const eqIdx = inner.indexOf('=');
          if (eqIdx === -1) {
            if (!this.hasAttribute(inner)) return false;
          } else {
            const k = inner.slice(0, eqIdx).trim();
            const v = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
            if (this.getAttribute(k) !== v) return false;
          }
        }
        return true;
      });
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
      const directOnly = String(selector || '').trim().startsWith(':scope >');
      const out = [];
      const walk = (node, depth) => {
        for (const ch of node.children) {
          if (!directOnly || depth === 0) {
            if (ch.matches(selector)) out.push(ch);
          }
          if (!directOnly) walk(ch, depth + 1);
        }
      };
      walk(this, 0);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const win = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame: null,
    cancelAnimationFrame() {},
    setTimeout(fn) {
      fn();
      return 1;
    },
    clearTimeout() {},
    matchMedia() {
      return {
        matches: false,
        addEventListener(type, fn) {
          mqlListeners.push({ type, fn });
        },
        removeEventListener(type, fn) {
          for (let i = mqlListeners.length - 1; i >= 0; i -= 1) {
            if (mqlListeners[i].type === type && mqlListeners[i].fn === fn) {
              mqlListeners.splice(i, 1);
            }
          }
        }
      };
    },
    addEventListener(type, fn, capture = false) {
      winListeners.push({ type, fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const cap = Boolean(capture);
      for (let i = winListeners.length - 1; i >= 0; i -= 1) {
        if (winListeners[i].type === type && winListeners[i].fn === fn && winListeners[i].capture === cap) {
          winListeners.splice(i, 1);
        }
      }
    },
    dispatchEvent(ev) {
      for (const item of winListeners.slice()) {
        if (item.type === ev.type) item.fn(ev);
      }
    }
  };

  const doc = {
    defaultView: win,
    documentElement: null,
    body: null,
    shadowRoot: null,
    createElement(tag) {
      return new MiniElement(tag, doc);
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        nodeValue: String(text ?? ''),
        textContent: String(text ?? ''),
        parentNode: null,
        parentElement: null,
        remove() {
          if (!this.parentNode) return;
          const idx = this.parentNode.childNodes.indexOf(this);
          if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
          this.parentNode = null;
        }
      };
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.shadowRoot = new MiniElement('div', doc);
  doc.shadowRoot.host = new MiniElement('section', doc);
  doc.body.appendChild(doc.shadowRoot.host);

  return {
    win,
    doc,
    winListeners,
    mutationObservers,
    resizeObservers,
    mqlListeners,
    MockMutationObserver,
    MockResizeObserver
  };
}

function createTrackWithTabs(doc, root, leftBase = 0) {
  const track = doc.createElement('nav');
  track.className = 'ag-ns-flat-tabs';
  track._rect = { left: leftBase, top: 0, right: leftBase + 300, bottom: 36, width: 300, height: 36 };
  track.offsetWidth = 300;
  track.offsetHeight = 36;

  const btnA = doc.createElement('button');
  btnA.className = 'ag-ns-flat-tab is-active';
  btnA.setAttribute('aria-selected', 'true');
  btnA._rect = { left: leftBase + 4, top: 4, right: leftBase + 144, bottom: 32, width: 140, height: 28 };
  btnA.offsetWidth = 140;
  btnA.offsetHeight = 28;
  btnA.offsetLeft = 4;
  btnA.offsetTop = 4;

  const btnB = doc.createElement('button');
  btnB.className = 'ag-ns-flat-tab';
  btnB.setAttribute('aria-selected', 'false');
  btnB._rect = { left: leftBase + 152, top: 4, right: leftBase + 292, bottom: 32, width: 140, height: 28 };
  btnB.offsetWidth = 140;
  btnB.offsetHeight = 28;
  btnB.offsetLeft = 152;
  btnB.offsetTop = 4;

  track.appendChild(btnA);
  track.appendChild(btnB);
  root.appendChild(track);
  return { track, btnA, btnB };
}

function makeMockNavStyle() {
  const priorities = new Map();
  const vars = new Map();
  return new Proxy({ _priorities: priorities, _vars: vars, writeCount: 0 }, {
    set(target, prop, val) {
      target[prop] = val;
      if (typeof prop === 'string' && !prop.startsWith('_') && prop !== 'writeCount') {
        target.writeCount += 1;
        priorities.set(prop, '');
      }
      return true;
    },
    get(target, prop) {
      if (prop === 'setProperty') {
        return (kebab, val, priority = '') => {
          const strVal = String(val);
          const camel = kebab.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          target[camel] = strVal;
          target[kebab] = strVal;
          vars.set(kebab, strVal);
          priorities.set(kebab, priority);
          target.writeCount += 1;
        };
      }
      if (prop === 'getPropertyValue') {
        return (kebab) => vars.get(kebab) || '';
      }
      if (prop === 'getPropertyPriority') {
        return (kebab) => priorities.get(kebab) || '';
      }
      if (prop === 'removeProperty') {
        return (kebab) => {
          vars.delete(kebab);
          delete target[kebab];
          target.writeCount += 1;
        };
      }
      return target[prop];
    }
  });
}

test('R8-10: bindLiquidGlassPillTabs 节点断连后在 window 全局捕获事件与 MutationObserver 中立即自毁零泄漏', (t) => {
  const env = createMiniDomEnv();
  const origMO = globalThis.MutationObserver;
  const origRO = globalThis.ResizeObserver;
  globalThis.MutationObserver = env.MockMutationObserver;
  globalThis.ResizeObserver = env.MockResizeObserver;
  t.after(() => {
    globalThis.MutationObserver = origMO;
    globalThis.ResizeObserver = origRO;
  });

  const { track: track1 } = createTrackWithTabs(env.doc, env.doc.shadowRoot);
  const ctrl1 = bindLiquidGlassPillTabs(track1, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-glass-pill',
    readyTrackClass: 'has-glass-pill'
  });
  const baseWinListenerCount = env.winListeners.length;
  assert.ok(baseWinListenerCount >= 5);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 1);
  assert.equal(env.resizeObservers.filter((o) => o.connected).length, 1);
  assert.equal(env.mqlListeners.length, 1);

  track1.remove();
  track1.isConnected = false;
  env.win.dispatchEvent({ type: 'pointerdown', isTrusted: true, button: 0, clientX: 5, clientY: 5 });

  assert.equal(ctrl1.isDestroyed(), true);
  assert.equal(track1._agGlassPillCtrl, undefined);
  assert.equal(env.winListeners.length, 0);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 0);
  assert.equal(env.resizeObservers.filter((o) => o.connected).length, 0);
  assert.equal(env.mqlListeners.length, 0);

  const { track: track2 } = createTrackWithTabs(env.doc, env.doc.shadowRoot);
  const ctrl2 = bindLiquidGlassPillTabs(track2, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-glass-pill',
    readyTrackClass: 'has-glass-pill'
  });
  const activeMo = env.mutationObservers.find((o) => o.connected);
  assert.ok(activeMo);

  track2.remove();
  track2.isConnected = false;
  activeMo.trigger([]);

  assert.equal(ctrl2.isDestroyed(), true);
  assert.equal(env.winListeners.length, 0);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 0);
  assert.equal(env.resizeObservers.filter((o) => o.connected).length, 0);
  assert.equal(env.mqlListeners.length, 0);

  let latestCtrl = null;
  for (let i = 0; i < 20; i += 1) {
    const prevNodes = env.doc.shadowRoot.children.slice();
    for (const old of prevNodes) {
      old.remove();
      old.isConnected = false;
    }
    const { track } = createTrackWithTabs(env.doc, env.doc.shadowRoot);
    latestCtrl = bindLiquidGlassPillTabs(track, {
      itemSelector: '.ag-ns-flat-tab',
      pillClass: 'ag-ns-glass-pill',
      readyTrackClass: 'has-glass-pill'
    });
  }
  assert.equal(env.winListeners.length, baseWinListenerCount);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 1);
  assert.equal(env.resizeObservers.filter((o) => o.connected).length, 1);
  assert.equal(env.mqlListeners.length, 1);

  latestCtrl.destroy();
  assert.equal(env.winListeners.length, 0);
});

test('R8-10: bindLiquidGlassPillTabs 重复初始化记录控制器并在重建时先销毁旧实例', (t) => {
  const env = createMiniDomEnv();
  const origMO = globalThis.MutationObserver;
  const origRO = globalThis.ResizeObserver;
  globalThis.MutationObserver = env.MockMutationObserver;
  globalThis.ResizeObserver = env.MockResizeObserver;
  t.after(() => {
    globalThis.MutationObserver = origMO;
    globalThis.ResizeObserver = origRO;
  });

  const { track } = createTrackWithTabs(env.doc, env.doc.shadowRoot);
  const first = bindLiquidGlassPillTabs(track, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-glass-pill',
    readyTrackClass: 'has-glass-pill'
  });
  const baseWinCount = env.winListeners.length;
  assert.equal(track._agGlassPillCtrl, first);

  const reused = bindLiquidGlassPillTabs(track, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-glass-pill',
    readyTrackClass: 'has-glass-pill',
    containClicks: true
  });
  assert.equal(reused, first);
  assert.equal(env.winListeners.length, baseWinCount);

  const recreated = bindLiquidGlassPillTabs(track, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-glass-pill',
    readyTrackClass: 'has-glass-pill',
    reinit: true
  });
  assert.notEqual(recreated, first);
  assert.equal(first.isDestroyed(), true);
  assert.equal(recreated.isDestroyed(), false);
  assert.equal(track._agGlassPillCtrl, recreated);
  assert.equal(env.winListeners.length, baseWinCount);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 1);

  const changedCfg = bindLiquidGlassPillTabs(track, {
    itemSelector: '.ag-ns-flat-tab',
    pillClass: 'ag-ns-seg-indicator',
    readyTrackClass: 'has-slider'
  });
  assert.notEqual(changedCfg, recreated);
  assert.equal(recreated.isDestroyed(), true);
  assert.equal(track._agGlassPillCtrl, changedCfg);
  assert.equal(env.winListeners.length, baseWinCount);
  assert.equal(env.mutationObservers.filter((o) => o.connected).length, 1);

  changedCfg.destroy();
  assert.equal(env.winListeners.length, 0);
});

test('R8-10: enhanceNativeSelect 继承 aria-label / 关联 label 文本，分配唯一选项 id 并同步 aria-activedescendant', () => {
  const env = createMiniDomEnv();
  const container = env.doc.createElement('section');
  container.className = 'ag-ns-page';
  env.doc.shadowRoot.appendChild(container);

  const buildSelectWithOpts = (id, optsSpec) => {
    const sel = env.doc.createElement('select');
    if (id) sel.setAttribute('id', id);
    for (const item of optsSpec) {
      const opt = env.doc.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      sel.appendChild(opt);
    }
    sel.value = optsSpec[0].value;
    return sel;
  };

  const row1 = env.doc.createElement('div');
  const selAria = buildSelectWithOpts('sel-aria', [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma' }
  ]);
  selAria.setAttribute('aria-label', 'Plugin language');
  selAria.setAttribute('aria-describedby', 'lang-desc');
  row1.appendChild(selAria);
  container.appendChild(row1);

  const ctrlAria = enhanceNativeSelect(container, selAria);
  assert.equal(ctrlAria.trigger.getAttribute('role'), 'combobox');
  assert.equal(ctrlAria.trigger.getAttribute('aria-label'), 'Plugin language');
  assert.equal(ctrlAria.trigger.getAttribute('aria-describedby'), 'lang-desc');
  assert.equal(ctrlAria.trigger.getAttribute('aria-controls'), ctrlAria.menu.id);
  assert.equal(ctrlAria.wrap._agNsDdCtrl, ctrlAria);

  selAria.setAttribute('aria-label', '插件面板语言');
  ctrlAria.sync();
  assert.equal(ctrlAria.trigger.getAttribute('aria-label'), '插件面板语言');

  const row2 = env.doc.createElement('div');
  const forLabel = env.doc.createElement('label');
  forLabel.setAttribute('for', 'sel-for-label');
  forLabel.textContent = '  Model routing policy  ';
  const selFor = buildSelectWithOpts('sel-for-label', [
    { value: 'auto', label: 'Auto' },
    { value: 'manual', label: 'Manual' }
  ]);
  row2.appendChild(forLabel);
  row2.appendChild(selFor);
  container.appendChild(row2);

  const ctrlFor = enhanceNativeSelect(container, selFor);
  assert.equal(ctrlFor.trigger.getAttribute('aria-label'), 'Model routing policy');

  const row3 = env.doc.createElement('div');
  const wrapLabel = env.doc.createElement('label');
  wrapLabel.appendChild(env.doc.createTextNode('Export format '));
  const selWrapped = buildSelectWithOpts('', [
    { value: 'md', label: 'Markdown' },
    { value: 'html', label: 'HTML' }
  ]);
  wrapLabel.appendChild(selWrapped);
  row3.appendChild(wrapLabel);
  container.appendChild(row3);

  const ctrlWrapped = enhanceNativeSelect(container, selWrapped);
  assert.equal(ctrlWrapped.trigger.getAttribute('aria-label'), 'Export format');

  const selAnon2 = buildSelectWithOpts('', [
    { value: 'x', label: 'Opt X' },
    { value: 'y', label: 'Opt Y' }
  ]);
  selAnon2.setAttribute('aria-labelledby', 'ext-title');
  row3.appendChild(selAnon2);
  const ctrlAnon2 = enhanceNativeSelect(container, selAnon2);
  assert.equal(ctrlAnon2.trigger.getAttribute('aria-labelledby'), 'ext-title');
  assert.notEqual(ctrlWrapped.menu.id, ctrlAnon2.menu.id);

  ctrlAria.open();
  const items = ctrlAria.menu.querySelectorAll('.ag-ns-dd-item');
  assert.equal(items.length, 3);
  const idSet = new Set(items.map((el) => el.id));
  assert.equal(idSet.size, 3);
  assert.ok(items.every((el) => typeof el.id === 'string' && el.id.length > 0));
  assert.equal(ctrlAria.trigger.getAttribute('aria-activedescendant'), items[0].id);

  ctrlAria.trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(ctrlAria.trigger.getAttribute('aria-activedescendant'), items[1].id);
  assert.equal(items[1].classList.contains('is-focus'), true);

  ctrlAria.trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(ctrlAria.trigger.getAttribute('aria-activedescendant'), items[2].id);

  ctrlAria.trigger.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(ctrlAria.trigger.getAttribute('aria-activedescendant'), items[1].id);

  ctrlAria.trigger.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrlAria.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(ctrlAria.trigger.getAttribute('aria-activedescendant'), null);

  ctrlWrapped.open();
  ctrlAnon2.open();
  const wrappedIds = new Set(ctrlWrapped.menu.querySelectorAll('.ag-ns-dd-item').map((el) => el.id));
  const anon2Ids = new Set(ctrlAnon2.menu.querySelectorAll('.ag-ns-dd-item').map((el) => el.id));
  for (const id of wrappedIds) {
    assert.equal(anon2Ids.has(id), false);
  }
});

test('R8-10: closeAllNativeDropdowns 通过 .ag-ns-dd-wrap._agNsDdCtrl 统一调用 ctrl.close(false) 并干净收起外部语言滚轮浮层', (t) => {
  const env = createMiniDomEnv();
  const container = env.doc.createElement('section');
  container.className = 'ag-ns-page';
  env.doc.shadowRoot.appendChild(container);

  const overlayCloseCalls = [];
  const origRedesign = globalThis.AGPlanPageRedesign;
  globalThis.AGPlanPageRedesign = {
    openLanguageWheelPopover(opts) {
      return {
        close(closeOpts) {
          overlayCloseCalls.push({ closeOpts, triggerEl: opts.triggerEl });
        }
      };
    }
  };
  t.after(() => {
    if (origRedesign === undefined) delete globalThis.AGPlanPageRedesign;
    else globalThis.AGPlanPageRedesign = origRedesign;
  });

  const langSel = env.doc.createElement('select');
  langSel.setAttribute('id', 'ag-ns-sel-panelLanguage');
  langSel.setAttribute('data-ag-ns-select', 'panelLanguage');
  langSel.setAttribute('aria-label', 'Panel language');
  const optZh = env.doc.createElement('option');
  optZh.value = 'zh-CN';
  optZh.textContent = '简体中文';
  langSel.appendChild(optZh);
  langSel.value = 'zh-CN';
  container.appendChild(langSel);

  const otherSel = env.doc.createElement('select');
  otherSel.setAttribute('id', 'ag-ns-sel-other');
  otherSel.setAttribute('data-ag-ns-select', 'otherKey');
  const opt1 = env.doc.createElement('option');
  opt1.value = 'v1';
  opt1.textContent = 'Option 1';
  otherSel.appendChild(opt1);
  otherSel.value = 'v1';
  container.appendChild(otherSel);

  const langCtrl = enhanceNativeSelect(container, langSel);
  const otherCtrl = enhanceNativeSelect(container, otherSel);
  assert.equal(langCtrl.wrap._agNsDdCtrl, langCtrl);
  assert.equal(otherCtrl.wrap._agNsDdCtrl, otherCtrl);

  langCtrl.open();
  assert.equal(langCtrl.wrap.classList.contains('is-open'), true);
  assert.equal(langCtrl.wrap.classList.contains('is-external-popover'), true);
  assert.equal(langCtrl.menu.hidden, true);
  assert.equal(langCtrl.trigger.getAttribute('aria-expanded'), 'true');

  closeAllNativeDropdowns(container, null);
  assert.equal(overlayCloseCalls.length, 1);
  assert.deepEqual(overlayCloseCalls[0].closeOpts, { restoreFocus: false });
  assert.equal(langCtrl.wrap.classList.contains('is-open'), false);
  assert.equal(langCtrl.wrap.classList.contains('is-external-popover'), false);
  assert.equal(langCtrl.menu.hidden, false);
  assert.equal(langCtrl.trigger.getAttribute('aria-expanded'), 'false');

  langCtrl.open();
  assert.equal(langCtrl.wrap.classList.contains('is-external-popover'), true);
  otherCtrl.open();
  assert.equal(overlayCloseCalls.length, 2);
  assert.equal(langCtrl.wrap.classList.contains('is-open'), false);
  assert.equal(langCtrl.wrap.classList.contains('is-external-popover'), false);
  assert.equal(otherCtrl.wrap.classList.contains('is-open'), true);
});

test('R8-11: alignHostSettingsNavTypography 缓存命中完全跳过 getBoundingClientRect 同步回流，且属性或主题变化即时失效', (t) => {
  clearNavAlignStyleCacheForTest();
  t.after(() => clearNavAlignStyleCacheForTest());

  let gbrCalls = 0;
  let csCalls = 0;
  let perfNow = 1000;
  let fontSize = '13px';

  const rootEl = {
    className: 'dark',
    attrs: { 'data-theme': 'dark' },
    getAttribute(k) { return this.attrs[k] || ''; },
    style: makeMockNavStyle()
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: rootEl,
    body: { className: '', getAttribute: () => '' }
  };
  const nativeBtn = {
    id: 'settings-nav-item-Browser',
    className: 'host-nav-btn',
    isConnected: true,
    getBoundingClientRect() {
      gbrCalls += 1;
      return { width: 220, height: 32, left: 10, top: 80 };
    },
    querySelector: () => null,
    style: makeMockNavStyle()
  };
  const pluginBtn = {
    style: makeMockNavStyle(),
    querySelector: () => ({ style: makeMockNavStyle() })
  };
  const win = {
    document: doc,
    performance: { now: () => perfNow },
    getComputedStyle(el) {
      csCalls += 1;
      if (el === nativeBtn) {
        return {
          fontFamily: 'Inter, sans-serif',
          fontSize,
          fontWeight: '400',
          lineHeight: '18px',
          letterSpacing: '0px',
          color: 'rgb(160, 160, 170)',
          opacity: '1',
          paddingLeft: '10px',
          borderRadius: '8px',
          gap: '6px'
        };
      }
      return {};
    }
  };

  const r1 = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(r1.applied, true);
  assert.equal(r1.fromCache, false);
  assert.equal(gbrCalls, 0);
  const csAfterFirst = csCalls;

  for (const offset of [100, 500, 1200, 1999]) {
    perfNow = 1000 + offset;
    const hit = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
    assert.equal(hit.applied, true);
    assert.equal(hit.fromCache, true);
  }
  assert.equal(gbrCalls, 0);
  assert.equal(csCalls, csAfterFirst);
  assert.equal(getNavAlignStyleCacheStats().hits, 4);

  perfNow = 1500;
  nativeBtn.className = 'host-nav-btn compact';
  fontSize = '12px';
  const rClass = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rClass.fromCache, false);
  assert.equal(pluginBtn.style.fontSize, '12px');
  assert.equal(gbrCalls, 0);

  perfNow = 1700;
  nativeBtn.style.paddingLeft = '14px';
  const rInline = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rInline.fromCache, false);
  assert.equal(gbrCalls, 0);

  perfNow = 1900;
  rootEl.attrs['data-theme'] = 'light';
  const rTheme = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rTheme.fromCache, false);
  assert.equal(gbrCalls, 0);
});

test('R8-11: alignHostSettingsNavTypography 统一时钟域，防止 performance.now 与 Date.now / opts.nowMs 混用错算年龄', (t) => {
  clearNavAlignStyleCacheForTest();
  t.after(() => clearNavAlignStyleCacheForTest());

  let perfNow = 500;
  let perfAvailable = true;
  const origDateNow = Date.now;
  let fakeEpoch = 1700000000500;
  Date.now = () => fakeEpoch;
  t.after(() => {
    Date.now = origDateNow;
  });

  const rootEl = {
    className: 'dark',
    attrs: { 'data-theme': 'dark' },
    getAttribute(k) { return this.attrs[k] || ''; },
    style: makeMockNavStyle()
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: rootEl,
    body: { className: '', getAttribute: () => '' }
  };
  const nativeBtn = {
    id: 'settings-nav-item-Browser',
    className: 'host-nav-btn',
    isConnected: true,
    querySelector: () => null,
    style: makeMockNavStyle()
  };
  const pluginBtn = {
    style: makeMockNavStyle(),
    querySelector: () => ({ style: makeMockNavStyle() })
  };
  const win = {
    document: doc,
    performance: {
      now() {
        if (!perfAvailable) throw new Error('clock unavailable');
        return perfNow;
      }
    },
    getComputedStyle(el) {
      if (el === nativeBtn) {
        return {
          fontFamily: 'Inter, sans-serif',
          fontSize: '13px',
          fontWeight: '400',
          lineHeight: '18px',
          color: 'rgb(180, 180, 190)',
          paddingLeft: '10px'
        };
      }
      return {};
    }
  };

  const rPerf1 = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rPerf1.fromCache, false);

  perfNow = 900;
  const rPerfHit = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rPerfHit.fromCache, true);

  const rOptsCrossDomain = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win, { nowMs: 950 });
  assert.equal(rOptsCrossDomain.fromCache, false);

  const rOptsHit = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win, { nowMs: 1200 });
  assert.equal(rOptsHit.fromCache, true);

  perfAvailable = false;
  fakeEpoch = 1700000001000;
  const rDateCrossDomain = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rDateCrossDomain.fromCache, false);

  fakeEpoch = 1700000001500;
  const rDateHit = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rDateHit.fromCache, true);

  perfAvailable = true;
  perfNow = 1600;
  const rBackToPerf = alignHostSettingsNavTypography(nativeBtn, [pluginBtn], win);
  assert.equal(rBackToPerf.fromCache, false);
});

test('R8-11: hasForbiddenNavBoldOverride 完整覆盖 ${NAV_BILLING_ID}、billing-nav 与 usage-billing-nav', () => {
  assert.ok(HOST_SETTINGS_NAV_IDS.includes('ag-cm-host-settings-billing-nav'));
  assert.equal(hasForbiddenNavBoldOverride(buildAlignedHostSettingsNavCss()), false);
  assert.equal(
    hasForbiddenNavBoldOverride('#${NAV_BILLING_ID}[data-active="true"] { font-weight: 600 !important; }'),
    true
  );
  assert.equal(
    hasForbiddenNavBoldOverride('#ag-cm-host-settings-billing-nav[data-active="true"] { font-weight: bold; }'),
    true
  );
  assert.equal(
    hasForbiddenNavBoldOverride('#${NAV_USAGE_BILLING_ID}[data-active="true"] { font-weight: 700; }'),
    true
  );
  assert.equal(
    hasForbiddenNavBoldOverride('#ag-cm-host-settings-usage-billing-nav[data-active="true"] { font-weight: bolder; }'),
    true
  );
  assert.equal(
    hasForbiddenNavBoldOverride('#${NAV_BILLING_ID}[data-active="true"] { font-weight: inherit !important; }'),
    false
  );
  assert.equal(
    hasForbiddenNavBoldOverride('#ag-cm-host-settings-billing-nav[data-active="true"] { font-weight: 400; }'),
    false
  );
});
