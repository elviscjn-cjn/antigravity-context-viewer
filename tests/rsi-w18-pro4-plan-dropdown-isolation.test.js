'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require('../lib/meter-core');
const redesign = require('../src/renderer/plan-page-redesign');

function createDomHarness() {
  const elementsById = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;

  function matchesSelector(node, sel) {
    if (!node || !sel) return false;
    const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.some((p) => matchesSelector(node, p));
    let rem = sel;
    const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(sel)) !== null) {
      const av = node.getAttribute(am[1]);
      if (av === null || (am[2] !== undefined && av !== am[2])) return false;
      rem = rem.replace(am[0], '');
    }
    const idM = rem.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (node.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!node.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && node.tagName !== tag.toUpperCase()) return false;
    return true;
  }

  function parseHtmlInto(parent, html) {
    parent.children.length = 0;
    const raw = String(html || '');
    if (!raw.trim()) return;
    const stack = [parent];
    const tokenRe = /<(\/)?([a-zA-Z0-9-]+)([^>]*?)(\/)?>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
      const cur = stack[stack.length - 1];
      if (m[5] !== undefined) {
        if (m[5]) cur._textParts.push(m[5]);
        continue;
      }
      const isClose = Boolean(m[1]);
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = Boolean(m[4]) || /^(input|br|hr|img|path|circle|rect|ellipse|polygon)$/i.test(tag);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const node = createEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        node.setAttribute(am[1], am[2] !== undefined ? am[2] : '');
      }
      cur.appendChild(node);
      if (!selfClose) stack.push(node);
    }
  }

  function createEl(tagName = 'div', id = '') {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _className = '';
    let _rawInnerHtml = '';
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      id: '',
      parentNode: null,
      parentElement: null,
      children: [],
      _textParts: [],
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      title: '',
      tabIndex: 0,
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 400,
      clientHeight: 240,
      offsetTop: 0,
      offsetHeight: 30,
      isConnected: true,
      style: {
        display: '',
        opacity: '',
        left: '',
        top: '',
        width: '',
        transform: '',
        transition: '',
        filter: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { styleProps.delete(k); delete this[k]; },
        getPropertyValue(k) { return styleProps.get(k) || this[k] || ''; }
      },
      get firstChild() { return node.children[0] || null; },
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', _className);
      },
      classList: {
        add(...names) {
          for (const n of names) { if (n) classSet.add(n); }
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        toggle(n, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(n);
          if (on) classSet.add(n);
          else classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
          return on;
        },
        contains(n) { return classSet.has(n); }
      },
      get textContent() {
        return node._textParts.join('') + node.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        node.children.length = 0;
        node._textParts = [String(v ?? '')];
        _rawInnerHtml = String(v ?? '');
      },
      get innerHTML() { return _rawInnerHtml; },
      set innerHTML(v) {
        _rawInnerHtml = String(v ?? '');
        node._textParts = [];
        parseHtmlInto(node, _rawInnerHtml);
      },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id') {
          node.id = sv;
          if (sv) elementsById.set(sv, node);
        } else if (k === 'class') {
          node.className = sv;
        } else if (k === 'title') {
          node.title = sv;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11 && !child.host) {
          for (const ch of child.children.slice()) node.appendChild(ch);
          child.children = [];
          return child;
        }
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        const idx = node.children.indexOf(ref);
        if (idx >= 0) node.children.splice(idx, 0, child);
        else node.children.push(child);
        return child;
      },
      replaceChildren(...items) {
        for (const ch of node.children.slice()) ch.remove();
        node._textParts = [];
        for (const it of items) {
          if (typeof it === 'string') node._textParts.push(it);
          else if (it) node.appendChild(it);
        }
      },
      remove() {
        if (node.parentNode) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
          node.parentNode = null;
          node.parentElement = null;
        }
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      getRootNode() {
        let cur = node;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      getBoundingClientRect() {
        return { top: 80, left: 40, right: 260, bottom: 112, width: 220, height: 32 };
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
      dispatch(type, ev = {}) {
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          _stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          composedPath() {
            const p = [];
            let cur = this.target;
            while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
            p.push(doc);
            return p;
          },
          ...ev
        };
        const captureArr = (docListeners.get(type) || []).filter((entry) => entry.capture);
        for (const entry of captureArr.slice()) {
          entry.fn(eventObj);
          if (eventObj._stopped) return eventObj;
        }
        let cur = node;
        while (cur) {
          const arr = cur._getListeners ? cur._getListeners(type) : [];
          for (const fn of arr.slice()) {
            eventObj.currentTarget = cur;
            fn(eventObj);
          }
          if (eventObj._stopped) break;
          cur = cur.parentNode;
        }
        if (!eventObj._stopped) {
          const bubbleArr = (docListeners.get(type) || []).filter((entry) => !entry.capture);
          for (const entry of bubbleArr.slice()) {
            eventObj.currentTarget = doc;
            entry.fn(eventObj);
            if (eventObj._stopped) break;
          }
        }
        return eventObj;
      },
      _getListeners(type) { return listeners.get(type) || []; },
      focus() { activeElement = node; }
    };
    if (id) node.setAttribute('id', id);
    return node;
  }

  const head = createEl('head');
  const body = createEl('body');
  const documentElement = createEl('html');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const doc = {
    nodeType: 9,
    head,
    body,
    documentElement,
    get activeElement() { return activeElement; },
    createElement(tag) { return createEl(tag); },
    createDocumentFragment() {
      const frag = createEl('#fragment');
      frag.nodeType = 11;
      return frag;
    },
    getElementById(id) { return elementsById.get(id) || null; },
    querySelectorAll(sel) { return documentElement.querySelectorAll(sel); },
    querySelector(sel) { return documentElement.querySelector(sel); },
    addEventListener(type, fn, capture = false) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      const isCap = typeof capture === 'object' ? Boolean(capture?.capture) : Boolean(capture);
      docListeners.get(type).push({ fn, capture: isCap });
    },
    removeEventListener(type, fn, capture = false) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const isCap = typeof capture === 'object' ? Boolean(capture?.capture) : Boolean(capture);
      const idx = arr.findIndex((entry) => entry.fn === fn && entry.capture === isCap);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    },
    dispatchDocEvent(type, ev = {}) {
      const eventObj = {
        type,
        target: ev.target || body,
        currentTarget: doc,
        defaultPrevented: false,
        _stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        composedPath() { return [this.target, body, doc]; },
        ...ev
      };
      for (const entry of (docListeners.get(type) || []).slice()) {
        entry.fn(eventObj);
        if (eventObj._stopped) break;
      }
      return eventObj;
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getComputedStyle() {
      return { getPropertyValue: () => '' };
    }
  };

  return { doc, win, createEl, elementsById };
}

function loadDropdownRuntime(opts = {}) {
  const { doc, win, createEl, elementsById } = createDomHarness();
  const shadow = createEl('div', 'shadow-root');
  doc.body.appendChild(shadow);

  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const localStorage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); },
    keys() { return Array.from(storageMap.keys()); }
  };

  const activeDisposers = new Set();
  let saveHandler = opts.saveSettings || (async (payload) => ({ ok: true, customPlan: payload.clearPlan ? null : payload.customPlan }));

  win.contextMeterAPI = {
    saveSettings: (payload) => saveHandler(payload)
  };
  if (opts.initialSettings !== undefined) {
    win.__AGContextMeterSettings = opts.initialSettings;
  }

  const context = {
    window: win,
    document: doc,
    shadow,
    localStorage,
    activeDisposers,
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Intl,
    Event: undefined,
    __AGContextMeterCore: core,
    ANTIGRAVITY_TOKEN_DATA: {
      planStatus: opts.initialPlanStatus || { email: '', region: '未知', currency: 'USD', country: '未知' },
      rawPlanStatus: opts.initialPlanStatus || { email: '', region: '未知', currency: 'USD', country: '未知' }
    },
    COUNTRY_OPTIONS: [{ value: '未知', label: '自动检测', labelEn: 'Auto' }, { value: 'US', label: '美国', labelEn: 'US' }],
    CURRENCY_OPTIONS: [{ value: 'USD', code: 'USD', symbol: '$', label: 'USD · $' }, { value: 'JPY', code: 'JPY', symbol: '¥', label: 'JPY · ¥' }],
    currentPanelLanguage: 'zh-CN',
    isHydratingUiControls: false,
    userActionSeq: 0,
    activeTokenView: 'tokens',
    el(id) { return elementsById.get(id) || null; },
    t(key) { return key; },
    translateBackendText(x) { return x || ''; },
    hasClass(node, cls) { return Boolean(node?.classList?.contains?.(cls)); },
    addClass(node, cls) { node?.classList?.add?.(cls); },
    removeClass(node, cls) { node?.classList?.remove?.(cls); },
    runWithUiHydration(fn) { fn(); },
    localizeRegionDisplayValue(v) { return v; },
    getLocalizedPresetName(p) { return typeof p === 'string' ? p : (p?.name || ''); },
    formatPresetRegionLineParts(p) { return { left: p.name, right: '', full: `${p.id} ${p.name}` }; },
    formatSubscriptionSecondaryConversion() { return ''; },
    renderPlanDetail() { },
    renderActiveCostEstimateView() { },
    positionFloatingPanels() { },
    getPluginSearchRoots() { return [shadow, doc]; }
  };
  context.globalThis = context;

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dropdown.js'), 'utf8');
  vm.createContext(context);
  vm.runInContext(src, context, { filename: 'src/renderer/dropdown.js' });

  return {
    ctx: context,
    doc,
    win,
    shadow,
    createEl,
    storageMap,
    activeDisposers,
    setSaveHandler(fn) { saveHandler = fn; }
  };
}

test('R18-06.1: persistSettingsToHost 浅合并既有全局设置且保存失败精准回滚 customPlan 字段', async () => {
  const initialSettings = {
    ok: true,
    uiPreferences: { language: 'ja', compactHeader: true },
    themeMode: 'dark',
    colors: { accent: '#38bdf8', surface: '#111827' },
    customPlan: { region: 'US 美国', currency: 'USD', actualPricePaid: 19.99 }
  };
  const rt = loadDropdownRuntime({
    initialSettings,
    initialPlanStatus: { email: 'alice@example.com', region: 'US 美国', currency: 'USD', actualPricePaid: 19.99 }
  });

  const jpPlan = { region: 'JP 日本', subscriptionRegion: 'JP 日本', currency: 'JPY', actualPricePaid: 2900, priceMode: 'custom' };
  const okRes = await rt.ctx.persistSettingsToHost({ email: 'alice@example.com', customPlan: jpPlan });
  assert.equal(okRes.ok, true);
  assert.deepEqual(rt.win.__AGContextMeterSettings.uiPreferences, { language: 'ja', compactHeader: true });
  assert.equal(rt.win.__AGContextMeterSettings.themeMode, 'dark');
  assert.deepEqual(rt.win.__AGContextMeterSettings.colors, { accent: '#38bdf8', surface: '#111827' });
  assert.equal(rt.win.__AGContextMeterSettings.customPlan.region, 'JP 日本');
  assert.equal(rt.win.__AGContextMeterSettings.customPlan.actualPricePaid, 2900);

  rt.setSaveHandler(async () => {
    rt.win.__AGContextMeterSettings = {
      ...rt.win.__AGContextMeterSettings,
      themeMode: 'light',
      customPlan: { region: 'KR 韩国', actualPricePaid: 29000 }
    };
    return { ok: false, error: 'DISK_FULL' };
  });

  const failRes = await rt.ctx.persistSettingsToHost({
    email: 'alice@example.com',
    customPlan: { region: 'KR 韩国', currency: 'KRW', actualPricePaid: 29000 }
  });
  assert.equal(failRes.ok, false);
  assert.equal(rt.win.__AGContextMeterSettings.customPlan.region, 'JP 日本');
  assert.equal(rt.win.__AGContextMeterSettings.customPlan.actualPricePaid, 2900);
  assert.equal(rt.win.__AGContextMeterSettings.themeMode, 'light');
  assert.deepEqual(rt.win.__AGContextMeterSettings.uiPreferences, { language: 'ja', compactHeader: true });
  assert.deepEqual(rt.win.__AGContextMeterSettings.colors, { accent: '#38bdf8', surface: '#111827' });

  rt.setSaveHandler(async () => ({ ok: true, customPlan: null }));
  const clearRes = await rt.ctx.persistSettingsToHost({ email: 'alice@example.com', clearPlan: true });
  assert.equal(clearRes.ok, true);
  assert.equal(rt.win.__AGContextMeterSettings.customPlan, null);
  assert.deepEqual(rt.win.__AGContextMeterSettings.uiPreferences, { language: 'ja', compactHeader: true });
  assert.deepEqual(rt.win.__AGContextMeterSettings.colors, { accent: '#38bdf8', surface: '#111827' });
});

test('R18-06.2: getStoredCustomPlanSnapshot 按规范化小写 email 分桶严格隔离且不污染全局默认键', async () => {
  const rt = loadDropdownRuntime({
    initialStorage: {
      ag_custom_plan_default: JSON.stringify({ region: 'GB 英国', currency: 'GBP', actualPricePaid: 18.99, priceMode: 'custom' })
    },
    initialPlanStatus: { email: 'Alice@Example.com', region: '未知', currency: 'USD' }
  });

  const alicePlan = { region: 'JP 日本', subscriptionRegion: 'JP 日本', currency: 'JPY', actualPricePaid: 2900, priceMode: 'custom' };
  const saveAlice = await rt.ctx.persistSettingsToHost({ email: 'Alice@Example.com', customPlan: alicePlan });
  assert.equal(saveAlice.ok, true);
  assert.equal(rt.storageMap.has('ag_custom_plan_alice@example.com'), true);
  assert.equal(JSON.parse(rt.storageMap.get('ag_custom_plan_default')).region, 'GB 英国');

  const readAliceUpper = rt.ctx.getStoredCustomPlanSnapshot('ALICE@EXAMPLE.COM');
  assert.equal(readAliceUpper.region, 'JP 日本');
  assert.equal(readAliceUpper.actualPricePaid, 2900);

  rt.ctx.ANTIGRAVITY_TOKEN_DATA.planStatus = {
    email: 'Alice@Example.com',
    region: 'JP 日本',
    currency: 'JPY',
    actualPricePaid: 2900,
    priceMode: 'custom'
  };

  const readBobUnconfigured = rt.ctx.getStoredCustomPlanSnapshot('Bob@Example.com');
  assert.notEqual(readBobUnconfigured.region, 'JP 日本');
  assert.notEqual(readBobUnconfigured.region, 'GB 英国');
  assert.equal(readBobUnconfigured.actualPricePaid, null);
  assert.equal(readBobUnconfigured.customActualPrice, null);

  const bobPlan = { region: 'KR 韩国', subscriptionRegion: 'KR 韩国', currency: 'KRW', actualPricePaid: 29000, priceMode: 'custom' };
  await rt.ctx.persistSettingsToHost({ email: 'Bob@Example.com', customPlan: bobPlan });
  assert.equal(rt.ctx.getStoredCustomPlanSnapshot('alice@example.com').region, 'JP 日本');
  assert.equal(rt.ctx.getStoredCustomPlanSnapshot('bob@example.com').region, 'KR 韩国');
  assert.equal(rt.ctx.getStoredCustomPlanSnapshot('default').region, 'GB 英国');

  await rt.ctx.persistSettingsToHost({ email: 'Alice@Example.com', clearPlan: true });
  assert.equal(rt.storageMap.has('ag_custom_plan_alice@example.com'), false);
  assert.equal(rt.storageMap.has('ag_custom_plan_bob@example.com'), true);
  assert.equal(rt.storageMap.has('ag_custom_plan_default'), true);
});

test('R18-06.3: document 外部点击关闭监听仅注册一次且销毁时干净解绑', () => {
  const rt = loadDropdownRuntime();
  assert.equal(rt.doc.getListenerCount('click'), 1);
  assert.equal(rt.shadow._getListeners('click').length, 1);

  const wrap = rt.createEl('div', 'test-dd-wrap');
  wrap.className = 'ag-dropdown-wrapper';
  const trigger = rt.createEl('div', 'test-dd-trigger');
  const label = rt.createEl('span', 'test-dd-label');
  const menu = rt.createEl('div', 'test-dd-menu');
  wrap.appendChild(trigger);
  trigger.appendChild(label);
  wrap.appendChild(menu);
  rt.shadow.appendChild(wrap);

  const ctrl = rt.ctx.initDropdownController({
    wrapId: 'test-dd-wrap',
    triggerId: 'test-dd-trigger',
    labelId: 'test-dd-label',
    menuId: 'test-dd-menu',
    getOptions: () => [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
    getSelectedValue: () => 'a',
    onSelect: () => { }
  });

  ctrl.open();
  assert.equal(ctrl.isOpen(), true);

  const outsideEl = rt.createEl('div', 'outside-target');
  rt.doc.body.appendChild(outsideEl);
  rt.doc.dispatchDocEvent('click', { target: outsideEl });
  assert.equal(ctrl.isOpen(), false);

  for (const fn of Array.from(rt.activeDisposers)) fn();
  rt.activeDisposers.clear();

  assert.equal(rt.doc.getListenerCount('click'), 0);
  assert.equal(rt.shadow._getListeners('click').length, 0);

  ctrl.open();
  assert.equal(ctrl.isOpen(), true);
  rt.doc.dispatchDocEvent('click', { target: outsideEl });
  assert.equal(ctrl.isOpen(), true);
});

test('R18-07.1: dropdown.js 搜索框 CJK IME 守卫阻止组合态及同帧 compositionend 误选与误关窗', () => {
  const rt = loadDropdownRuntime();
  const wrap = rt.createEl('div', 'ime-dd-wrap');
  wrap.className = 'ag-dropdown-wrapper';
  const trigger = rt.createEl('div', 'ime-dd-trigger');
  const label = rt.createEl('span', 'ime-dd-label');
  const menu = rt.createEl('div', 'ime-dd-menu');
  wrap.appendChild(trigger);
  trigger.appendChild(label);
  wrap.appendChild(menu);
  rt.shadow.appendChild(wrap);

  const selected = [];
  const ctrl = rt.ctx.initDropdownController({
    wrapId: 'ime-dd-wrap',
    triggerId: 'ime-dd-trigger',
    labelId: 'ime-dd-label',
    menuId: 'ime-dd-menu',
    searchable: true,
    getOptions: () => [
      { value: 'JP', label: '日本 Japan' },
      { value: 'KR', label: '韩国 Korea' },
      { value: 'US', label: '美国 USA' }
    ],
    getSelectedValue: () => 'US',
    onSelect: (opt) => selected.push(opt.value)
  });

  ctrl.open();
  const searchInput = menu.querySelector('.ag-dropdown-search-input');
  assert.ok(searchInput);

  searchInput.value = '日本';
  searchInput.dispatch('input');

  const evComposingEnter = searchInput.dispatch('keydown', { key: 'Enter', isComposing: true, keyCode: 13 });
  assert.equal(evComposingEnter.defaultPrevented, false);
  assert.equal(selected.length, 0);
  assert.equal(ctrl.isOpen(), true);

  const evKeyCode229 = searchInput.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(evKeyCode229.defaultPrevented, false);
  assert.equal(selected.length, 0);
  assert.equal(ctrl.isOpen(), true);

  searchInput.dispatch('compositionstart');
  searchInput.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.isOpen(), true);

  searchInput.dispatch('compositionend');
  const evSameFrameEnter = searchInput.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(evSameFrameEnter.defaultPrevented, false);
  assert.equal(selected.length, 0);
  assert.equal(ctrl.isOpen(), true);

  const evRealEnter = searchInput.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(evRealEnter.defaultPrevented, true);
  assert.deepEqual(selected, ['JP']);
  assert.equal(ctrl.isOpen(), false);

  ctrl.open();
  const searchInput2 = menu.querySelector('.ag-dropdown-search-input');
  searchInput2.dispatch('compositionstart');
  searchInput2.dispatch('compositionend');
  searchInput2.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.isOpen(), true);

  searchInput2.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.isOpen(), false);
});

test('R18-07.2: PlanBlurWheel CJK IME 守卫阻止输入法选词回车误确认及 Esc 误关窗', () => {
  const { doc, win, createEl } = createDomHarness();
  const mount = createEl('div', 'plan-wheel-mount');
  doc.body.appendChild(mount);

  const confirmed = [];
  const closed = [];
  const wheel = new redesign.PlanBlurWheel(mount, {
    doc,
    win,
    target: 'country',
    lang: 'zh-CN',
    core,
    initialCode: 'US',
    onConfirm: (item) => confirmed.push(item),
    onClose: (reason) => closed.push(reason)
  });

  const qEl = wheel.qEl;
  assert.ok(qEl);

  const ev1 = qEl.dispatch('keydown', { key: 'Enter', isComposing: true, keyCode: 13 });
  assert.equal(ev1.defaultPrevented, false);
  assert.equal(confirmed.length, 0);

  const ev2 = qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ev2.defaultPrevented, false);
  assert.equal(closed.length, 0);

  qEl.dispatch('compositionstart');
  qEl.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(confirmed.length, 0);
  assert.equal(closed.length, 0);

  qEl.dispatch('compositionend');
  const evSameFrameEsc = qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(evSameFrameEsc.defaultPrevented, false);
  assert.equal(closed.length, 0);

  qEl.dispatch('compositionstart');
  qEl.dispatch('compositionend');
  const evSameFrameEnter = qEl.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(evSameFrameEnter.defaultPrevented, false);
  assert.equal(confirmed.length, 0);

  const evRealEnter = qEl.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(evRealEnter.defaultPrevented, true);
  assert.equal(confirmed.length, 1);

  const evRealEsc = qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(evRealEsc.defaultPrevented, true);
  assert.equal(closed.length, 1);

  wheel.destroy();
});

test('R18-07.3: LanguageBlurWheel 与弹窗外层文档监听 CJK IME 守卫完整生效', () => {
  const { doc, win, createEl } = createDomHarness();
  const triggerEl = createEl('button', 'lang-trigger');
  doc.body.appendChild(triggerEl);

  const confirmed = [];
  let closeCount = 0;
  const pop = redesign.openLanguageWheelPopover({
    doc,
    win,
    triggerEl,
    currentLang: 'zh-CN',
    onConfirm: (item) => confirmed.push(item),
    onClose: () => { closeCount += 1; }
  });

  assert.ok(pop);
  const qEl = doc.querySelector('[data-r="q"]');
  assert.ok(qEl);

  qEl.dispatch('keydown', { key: 'Enter', isComposing: true, keyCode: 13 });
  assert.equal(confirmed.length, 0);
  assert.equal(closeCount, 0);

  qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(closeCount, 0);

  qEl.dispatch('compositionstart');
  qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(closeCount, 0);

  qEl.dispatch('compositionend');
  qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(closeCount, 0);

  qEl.dispatch('compositionstart');
  qEl.dispatch('compositionend');
  qEl.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(confirmed.length, 0);
  assert.equal(closeCount, 0);

  qEl.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(closeCount, 1);
});
