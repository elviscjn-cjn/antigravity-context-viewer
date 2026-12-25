const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const SIDECAR_MAIN_PATH = path.join(ROOT, 'sidecars', 'panel', 'main.mjs');
const SIDECAR_UI_PATH = path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.js');
const { fetchQuotaSnapshotFromHost } = require('../lib/meter-collector');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createSidecarDomSandbox({
  initialWidth = 420,
  initialHeight = 720,
  initialHidden = false,
  fetchImpl
} = {}) {
  let activeElement = null;
  const docListeners = new Map();
  const winListeners = new Map();
  const resizeObservers = [];
  let intervalIdSeed = 1;
  const activeIntervals = new Map();
  let intervalStartCount = 0;
  let intervalClearCount = 0;
  let timeoutIdSeed = 1;
  const activeTimeouts = new Map();

  function dispatchListenerMap(map, type, event) {
    const list = map.get(type);
    if (!list) return;
    for (const fn of [...list]) {
      fn.call(event.currentTarget, event);
    }
  }

  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncToString() {
      this._el._className = [...this._set].join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._syncToString();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._syncToString();
    }
    contains(name) {
      return this._set.has(name);
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._syncToString();
      return next;
    }
  }

  class FakeEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = Boolean(opts.bubbles);
      this.cancelable = opts.cancelable !== false;
      this.key = opts.key || '';
      this.isTrusted = opts.isTrusted !== false;
      this.defaultPrevented = false;
      this._propagationStopped = false;
      this.target = null;
      this.currentTarget = null;
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
    stopPropagation() {
      this._propagationStopped = true;
    }
  }

  class FakeElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeName = this.tagName;
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.style = {};
      this.dataset = {};
      this._className = '';
      this.classList = new FakeClassList(this);
      this._textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.open = false;
      this.type = '';
      this.name = '';
      this.placeholder = '';
      this.tabIndex = 0;
      this.offsetWidth = 100;
      this.scrollTop = 0;
      this.validity = { valid: true };
      this._listeners = new Map();
      this.onclick = null;
      this.onchange = null;
      this.oninput = null;
      this.ontoggle = null;
    }
    get id() {
      return this.attrs.get('id') || '';
    }
    set id(v) {
      this.attrs.set('id', String(v || ''));
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }
    get parentElement() {
      return this.parentNode instanceof FakeElement ? this.parentNode : null;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) {
      const str = String(v ?? '');
      this.attrs.set(k, str);
      if (k === 'class') this.className = str;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = str;
      }
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (Object.prototype.hasOwnProperty.call(this.dataset, camel)) return this.dataset[camel];
      }
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n instanceof FakeElement) this.appendChild(n);
      }
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
        this.parentNode.removeChild(this);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) {
        if (n instanceof FakeElement) this.appendChild(n);
      }
    }
    focus() {
      if (!this.disabled && this.isConnected) {
        activeElement = this;
      }
    }
    getBoundingClientRect() {
      return { width: 100, height: 28, top: 0, left: 0, right: 100, bottom: 28 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    matchesSimple(sel) {
      const trimmed = sel.trim();
      if (!trimmed) return false;
      const parts = trimmed.split(/\s+/);
      if (parts.length > 1) {
        if (!this.matchesSimple(parts[parts.length - 1])) return false;
        let cur = this.parentElement;
        let idx = parts.length - 2;
        while (cur && idx >= 0) {
          if (cur.matchesSimple(parts[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        return idx < 0;
      }
      let rest = trimmed;
      const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
      if (tagMatch) {
        if (this.tagName !== tagMatch[0].toUpperCase()) return false;
        rest = rest.slice(tagMatch[0].length);
      }
      const attrRe = /\[([^\]=]+)(?:=["']?([^\]"']+)["']?)?\]/g;
      let m;
      while ((m = attrRe.exec(rest)) !== null) {
        const attrName = m[1].trim();
        const attrVal = m[2];
        const actual = attrName === 'name'
          ? this.name
          : (attrName === 'type' ? this.type : this.getAttribute(attrName));
        if (attrVal === undefined) {
          if (actual === null || actual === undefined || actual === '') return false;
        } else if (String(actual) !== attrVal) {
          return false;
        }
      }
      rest = rest.replace(attrRe, '');
      const pseudoRe = /:([a-zA-Z0-9_-]+)/g;
      while ((m = pseudoRe.exec(rest)) !== null) {
        if (m[1] === 'checked' && !this.checked) return false;
      }
      rest = rest.replace(pseudoRe, '');
      const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
      if (idMatch && this.id !== idMatch[1]) return false;
      const clsRe = /\.([a-zA-Z0-9_-]+)/g;
      while ((m = clsRe.exec(rest)) !== null) {
        if (!this.classList.contains(m[1])) return false;
      }
      return true;
    }
    matches(selector) {
      return String(selector || '').split(',').some((s) => this.matchesSimple(s));
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    dispatchEvent(event) {
      event.target = this;
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const propHandler = cur['on' + event.type];
        if (typeof propHandler === 'function') propHandler.call(cur, event);
        const set = cur._listeners.get(event.type);
        if (set) {
          for (const fn of [...set]) fn.call(cur, event);
        }
        if (event._propagationStopped || !event.bubbles) return !event.defaultPrevented;
        cur = cur.parentElement;
      }
      if (!event._propagationStopped && event.bubbles) {
        event.currentTarget = document;
        dispatchListenerMap(docListeners, event.type, event);
      }
      if (!event._propagationStopped && event.bubbles) {
        event.currentTarget = windowObj;
        dispatchListenerMap(winListeners, event.type, event);
      }
      return !event.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      const ev = new FakeEvent('click', { bubbles: true });
      this.dispatchEvent(ev);
    }
  }

  const documentElement = new FakeElement('html');
  const body = new FakeElement('body');
  documentElement.appendChild(body);
  const byId = new Map();

  function addEl(tag, id, parent = body) {
    const el = new FakeElement(tag);
    if (id) {
      el.id = id;
      byId.set(id, el);
    }
    parent.appendChild(el);
    return el;
  }

  const knownIds = [
    ['div', 'ag-sc-subtitle'],
    ['span', 'ag-sc-mode-pill'],
    ['button', 'ag-sc-refresh-btn'],
    ['div', 'ag-sc-banner'],
    ['div', 'ag-sc-migration-banner'],
    ['div', 'ag-sc-ctx-model'],
    ['div', 'ag-sc-ctx-pct'],
    ['div', 'ag-sc-ctx-ratio'],
    ['div', 'ag-sc-ctx-bar'],
    ['div', 'ag-sc-ctx-legend'],
    ['div', 'ag-sc-ctx-rem'],
    ['div', 'ag-sc-ctx-headroom'],
    ['div', 'ag-sc-ctx-segs'],
    ['span', 'ag-sc-plan-tag'],
    ['div', 'ag-sc-quota-rows'],
    ['span', 'ag-sc-acc-count'],
    ['div', 'ag-sc-acc-list'],
    ['span', 'ag-sc-version-tag'],
    ['div', 'ag-sc-dual-desc'],
    ['button', 'ag-sc-toggle-dual'],
    ['div', 'ag-sc-proxy-desc'],
    ['button', 'ag-sc-toggle-proxy'],
    ['input', 'ag-sc-proxy-url'],
    ['button', 'ag-sc-save-proxy'],
    ['div', 'ag-sc-cc-desc'],
    ['button', 'ag-sc-toggle-cc'],
    ['button', 'ag-sc-toggle-cc-rebind'],
    ['input', 'ag-sc-cc-limit'],
    ['button', 'ag-sc-save-cc'],
    ['button', 'ag-sc-sync-shortcut'],
    ['button', 'ag-sc-relaunch-btn'],
    ['div', 'ag-sc-toast'],
    ['details', 'cv-model-panel'],
    ['div', 'cv-providers'],
    ['div', 'cv-provider-tabs'],
    ['fieldset', 'cv-controls'],
    ['div', 'cv-footer-bar'],
    ['div', 'cv-feedback'],
    ['input', 'cv-model-enabled'],
    ['div', 'cv-model-status']
  ];
  for (const [tag, id] of knownIds) {
    const el = addEl(tag, id);
    if (id === 'cv-model-enabled') el.type = 'checkbox';
  }
  byId.get('ag-sc-banner').hidden = true;
  byId.get('ag-sc-migration-banner').hidden = true;
  byId.get('ag-sc-toast').hidden = true;

  const document = {
    documentElement,
    body,
    hidden: initialHidden,
    get activeElement() {
      return activeElement || body;
    },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      return documentElement.querySelector(`#${id}`);
    },
    createElement(tag) {
      return new FakeElement(tag);
    },
    createElementNS(_ns, tag) {
      return new FakeElement(tag);
    },
    querySelectorAll(sel) {
      return documentElement.querySelectorAll(sel);
    },
    querySelector(sel) {
      return documentElement.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      event.target = document;
      event.currentTarget = document;
      dispatchListenerMap(docListeners, event.type, event);
      if (!event._propagationStopped && event.bubbles) {
        event.currentTarget = windowObj;
        dispatchListenerMap(winListeners, event.type, event);
      }
      return !event.defaultPrevented;
    }
  };

  class FakeResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      resizeObservers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {
      this.targets = [];
    }
    trigger() {
      this._cb([{ target: this.targets[0] || documentElement }], this);
    }
  }

  const windowObj = {
    document,
    innerWidth: initialWidth,
    innerHeight: initialHeight,
    location: { search: '' },
    __ANTIGRAVITY_SIDECAR_CONFIG__: { token: 'test-token', conversationId: 'conv-1' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      event.target = windowObj;
      event.currentTarget = windowObj;
      dispatchListenerMap(winListeners, event.type, event);
      return !event.defaultPrevented;
    },
    ResizeObserver: FakeResizeObserver,
    KeyboardEvent: FakeEvent,
    Event: FakeEvent,
    URLSearchParams,
    fetch: fetchImpl,
    requestAnimationFrame: (cb) => cb(),
    getComputedStyle: () => ({ height: '28px' }),
    setInterval: (fn, ms) => {
      const id = intervalIdSeed++;
      intervalStartCount += 1;
      activeIntervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => {
      if (activeIntervals.delete(id)) intervalClearCount += 1;
    },
    setTimeout: (fn, ms) => {
      const id = timeoutIdSeed++;
      const handle = setTimeout(() => {
        activeTimeouts.delete(id);
        fn();
      }, Math.min(ms, 5));
      activeTimeouts.set(id, handle);
      return id;
    },
    clearTimeout: (id) => {
      const handle = activeTimeouts.get(id);
      if (handle) {
        clearTimeout(handle);
        activeTimeouts.delete(id);
      }
    }
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;

  const sandbox = {
    window: windowObj,
    self: windowObj,
    globalThis: windowObj,
    document,
    ResizeObserver: FakeResizeObserver,
    KeyboardEvent: FakeEvent,
    Event: FakeEvent,
    URLSearchParams,
    fetch: fetchImpl,
    requestAnimationFrame: windowObj.requestAnimationFrame,
    getComputedStyle: windowObj.getComputedStyle,
    setInterval: windowObj.setInterval,
    clearInterval: windowObj.clearInterval,
    setTimeout: windowObj.setTimeout,
    clearTimeout: windowObj.clearTimeout,
    console
  };

  const uiCode = fs.readFileSync(SIDECAR_UI_PATH, 'utf8');
  vm.runInNewContext(uiCode, sandbox, { filename: SIDECAR_UI_PATH });

  return {
    window: windowObj,
    document,
    byId,
    FakeEvent,
    resizeObservers,
    getIntervalStats: () => ({
      activeCount: activeIntervals.size,
      startCount: intervalStartCount,
      clearCount: intervalClearCount
    }),
    cleanup: () => {
      for (const handle of activeTimeouts.values()) clearTimeout(handle);
      activeTimeouts.clear();
      activeIntervals.clear();
    }
  };
}

function makeSnapshot(overrides = {}) {
  return {
    ok: true,
    version: overrides.version || '1.1.25',
    panelLanguage: 'zh-CN',
    isRtl: false,
    i18n: {
      'sidecar.on': '已开启',
      'sidecar.off': '已关闭',
      'sidecar.restoreAsar': '恢复原始 ASAR',
      'sidecar.legacyAsarBanner': '检测到旧版 ASAR'
    },
    nativeBridgeState: {
      mountMode: overrides.mountMode || 'dual',
      cdpConnected: true,
      injectedWindowCount: 1
    },
    scan: {
      latest: { used: 10000, budget: 200000, percent: 5, model: 'Gemini' }
    },
    quota: {
      ok: true,
      snapshot: { planTierName: 'Pro', pools: [] }
    },
    accounts: {
      activeAccountEmail: 'active@example.com',
      accounts: [
        { email: 'active@example.com', planLabel: 'Pro' },
        { email: 'backup@example.com', planLabel: 'Free' }
      ]
    },
    modules: {
      data: {
        modules: {
          proxy: {
            enabled: overrides.proxyEnabled ?? false,
            proxyUrl: overrides.proxyUrl || 'http://127.0.0.1:7897'
          }
        }
      }
    },
    cloudCodeContext: {
      enabled: overrides.ccEnabled ?? false,
      running: overrides.ccEnabled ?? false,
      savedEnabled: overrides.ccEnabled ?? false,
      autoRebind: overrides.ccAutoRebind ?? false,
      savedAutoRebind: overrides.ccAutoRebind ?? false,
      savedOverrides: { '*': overrides.ccSpec || 'dynamic' },
      languageServerConnected: true
    },
    migration: {
      legacyAsarPatched: overrides.legacyAsarPatched ?? true,
      restoreScheduled: false
    }
  };
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => setImmediate(r));
  }
}

test('R3-01 后端: buildSidecarSnapshot 解耦 bypassCache 与 manualQuota，非手动刷新绝不穿透自动查额度总开关且不广播', async () => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mainMod = await import(pathToFileURL(SIDECAR_MAIN_PATH).href);

  const invokeCalls = [];
  const broadcastCalls = [];
  let remoteConnectCalls = 0;
  let launcherCalls = 0;
  let rt = null;

  const stubEmbeddedHost = {
    port: 49999,
    async invokeLocal(route, body) {
      invokeCalls.push({ route, body: body ? { ...body } : {} });
      if (route === '/quota') {
        const res = await fetchQuotaSnapshotFromHost({
          origin: 'http://127.0.0.1:49999',
          force: body?.force === true,
          manual: body?.manual === true,
          source: body?.source,
          enforceAutoQuotaGate: true,
          autoQuotaRefreshEnabled: false,
          connect: async () => {
            remoteConnectCalls += 1;
            return {
              userStatus: {
                planStatus: { planInfo: { planName: 'Pro' } },
                cascadeModelConfigData: { clientModelConfigs: [] }
              }
            };
          }
        });
        return {
          ...res,
          ok: true,
          snapshot: res.snapshot || { planTierName: 'CachedPlan', pools: [] }
        };
      }
      if (route === '/scan') {
        return { ok: true, data: { conversation: body?.id || 'c1', latest: { used: 100, budget: 1000 } } };
      }
      if (route === '/get-settings') {
        return { ok: true, data: { panelLanguage: 'zh-CN', autoQuotaRefreshEnabled: false } };
      }
      return { ok: true };
    },
    async broadcastQuotaSnapshot(quotaData) {
      broadcastCalls.push(quotaData);
      return { ok: true };
    },
    async stop() { }
  };

  try {
    rt = await mainMod.bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      embeddedHost: stubEmbeddedHost,
      inspectLauncherStatusFn: () => {
        launcherCalls += 1;
        return { ok: true, entries: [] };
      }
    });

    const conversationId = 'acc00000-0000-4000-8000-000000000003';
    await rt.dispatchPanelApi('/api/snapshot', { conversationId, force: false });
    const firstQuotaCall = invokeCalls.find((c) => c.route === '/quota');
    assert.ok(firstQuotaCall);
    assert.equal(firstQuotaCall.body.force, false);
    assert.notEqual(firstQuotaCall.body.manual, true);
    assert.equal(firstQuotaCall.body.source, 'sidecar_snapshot');
    assert.equal(remoteConnectCalls, 0);
    assert.equal(broadcastCalls.length, 0);
    assert.equal(launcherCalls, 1);

    await rt.dispatchPanelApi('/api/snapshot', { conversationId, force: false });
    assert.equal(launcherCalls, 1);

    invokeCalls.length = 0;
    await rt.dispatchPanelApi('/api/snapshot', {
      conversationId,
      bypassCache: true,
      manualQuota: false
    });
    const configBypassQuotaCall = invokeCalls.find((c) => c.route === '/quota');
    const configBypassScanCall = invokeCalls.find((c) => c.route === '/scan');
    assert.equal(launcherCalls, 2);
    assert.equal(configBypassScanCall?.body?.id, conversationId);
    assert.equal(configBypassScanCall?.body?.force, true);
    assert.equal(configBypassQuotaCall?.body?.force, false);
    assert.notEqual(configBypassQuotaCall?.body?.manual, true);
    assert.equal(configBypassQuotaCall?.body?.source, 'sidecar_snapshot');
    assert.equal(remoteConnectCalls, 0);
    assert.equal(broadcastCalls.length, 0);

    invokeCalls.length = 0;
    await rt.dispatchPanelApi('/api/snapshot', {
      conversationId,
      force: true,
      manualQuota: false
    });
    const legacyForceBypassQuotaCall = invokeCalls.find((c) => c.route === '/quota');
    assert.equal(launcherCalls, 3);
    assert.equal(legacyForceBypassQuotaCall?.body?.force, false);
    assert.notEqual(legacyForceBypassQuotaCall?.body?.manual, true);
    assert.equal(remoteConnectCalls, 0);
    assert.equal(broadcastCalls.length, 0);

    invokeCalls.length = 0;
    await rt.dispatchPanelApi('/api/snapshot', {
      conversationId,
      bypassCache: true,
      manualQuota: true
    });
    const manualQuotaCall = invokeCalls.find((c) => c.route === '/quota');
    assert.equal(launcherCalls, 4);
    assert.equal(manualQuotaCall?.body?.force, true);
    assert.equal(manualQuotaCall?.body?.manual, true);
    assert.equal(manualQuotaCall?.body?.source, 'sidecar_manual_refresh');
    assert.equal(remoteConnectCalls, 1);
    assert.equal(broadcastCalls.length, 1);
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('R3-01 前端: 仅顶部刷新按钮传 manualQuota=true，全部 9 处配置修改回调均传 bypassCache=true 且 manualQuota=false', async () => {
  const snapshotPayloads = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (url === '/api/snapshot') {
      snapshotPayloads.push(body);
      return {
        ok: true,
        status: 200,
        async json() {
          return makeSnapshot({ legacyAsarPatched: true });
        }
      };
    }
    if (url === '/api/custom-models') {
      return {
        ok: true,
        status: 200,
        async json() {
          return { ok: true, config: { enabled: false, providers: [] }, presets: [], prices: {} };
        }
      };
    }
    if (url === '/api/configure-launcher') {
      return { ok: true, status: 200, async json() { return { ok: true, updated: ['a'] }; } };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, restored: true, savedOverrides: { '*': '128000' } };
      }
    };
  };

  const env = createSidecarDomSandbox({ fetchImpl });
  try {
    await flushMicrotasks();
    assert.equal(snapshotPayloads.length, 1);
    assert.equal(snapshotPayloads[0].bypassCache, false);
    assert.equal(snapshotPayloads[0].manualQuota, false);

    snapshotPayloads.length = 0;
    env.byId.get('ag-sc-refresh-btn').click();
    await flushMicrotasks();
    assert.equal(snapshotPayloads.length, 1);
    assert.equal(snapshotPayloads[0].bypassCache, true);
    assert.equal(snapshotPayloads[0].manualQuota, true);

    const nonQuotaActions = [
      {
        name: 'account-switch',
        trigger: () => env.byId.get('ag-sc-acc-list').querySelector('.ag-sc-acc-switch-btn').click()
      },
      {
        name: 'restore-asar',
        trigger: () => env.byId.get('ag-sc-migration-banner').querySelector('button').click()
      },
      {
        name: 'toggle-dual',
        trigger: () => env.byId.get('ag-sc-toggle-dual').click()
      },
      {
        name: 'toggle-proxy',
        trigger: () => env.byId.get('ag-sc-toggle-proxy').click()
      },
      {
        name: 'save-proxy',
        trigger: () => {
          env.byId.get('ag-sc-proxy-url').value = 'http://127.0.0.1:7890';
          env.byId.get('ag-sc-save-proxy').click();
        }
      },
      {
        name: 'toggle-cc',
        trigger: () => env.byId.get('ag-sc-toggle-cc').click()
      },
      {
        name: 'toggle-cc-rebind',
        trigger: () => env.byId.get('ag-sc-toggle-cc-rebind').click()
      },
      {
        name: 'save-cc',
        trigger: () => {
          env.byId.get('ag-sc-cc-limit').value = '128000';
          env.byId.get('ag-sc-save-cc').click();
        }
      },
      {
        name: 'sync-shortcut',
        trigger: () => env.byId.get('ag-sc-sync-shortcut').click()
      }
    ];

    assert.equal(nonQuotaActions.length, 9);
    for (const act of nonQuotaActions) {
      snapshotPayloads.length = 0;
      act.trigger();
      await flushMicrotasks();
      assert.equal(snapshotPayloads.length, 1, `${act.name} should trigger one snapshot refresh`);
      assert.equal(snapshotPayloads[0].bypassCache, true, `${act.name} should bypass sidecar snapshot cache`);
      assert.equal(snapshotPayloads[0].manualQuota, false, `${act.name} must not set manualQuota=true`);
    }
  } finally {
    env.cleanup();
  }
});

test('R3-02 并发安全: 慢速在途旧轮询快照因 mutationEpoch 变化或 reqSeq 落后被丢弃，绝不回滚刚切换的开关与更新后的版本', async () => {
  const pendingSnapshots = [];
  let proxyWriteGate = null;

  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (url === '/api/snapshot') {
      const def = createDeferred();
      pendingSnapshots.push({ body, def });
      const data = await def.promise;
      return { ok: true, status: 200, async json() { return data; } };
    }
    if (url === '/api/invoke' && body.route === '/toggle-module') {
      if (proxyWriteGate) await proxyWriteGate.promise;
      return { ok: true, status: 200, async json() { return { ok: true }; } };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, config: { enabled: false, providers: [] }, presets: [], prices: {} };
      }
    };
  };

  const env = createSidecarDomSandbox({ fetchImpl });
  try {
    await flushMicrotasks();
    assert.equal(pendingSnapshots.length, 1);
    pendingSnapshots.shift().def.resolve(makeSnapshot({ version: '1.1.25', proxyEnabled: false }));
    await flushMicrotasks();
    assert.equal(env.byId.get('ag-sc-toggle-proxy').getAttribute('data-state'), 'off');

    const slowPollPromise = env.window.__AG_SIDECAR_UI_TEST__.refreshSnapshot(false);
    await flushMicrotasks();
    assert.equal(pendingSnapshots.length, 1);
    const slowPoll = pendingSnapshots.shift();

    proxyWriteGate = createDeferred();
    env.byId.get('ag-sc-toggle-proxy').click();
    await flushMicrotasks();

    slowPoll.def.resolve(makeSnapshot({ version: '1.0.0-stale', proxyEnabled: false }));
    const slowApplied = await slowPollPromise;
    assert.equal(slowApplied, false);
    assert.equal(env.byId.get('ag-sc-version-tag').textContent, 'v1.1.25');

    proxyWriteGate.resolve();
    proxyWriteGate = null;
    await flushMicrotasks();
    assert.equal(pendingSnapshots.length, 1);
    pendingSnapshots.shift().def.resolve(makeSnapshot({ version: '1.1.26', proxyEnabled: true }));
    await flushMicrotasks();
    assert.equal(env.byId.get('ag-sc-toggle-proxy').getAttribute('data-state'), 'on');

    const reqA = env.window.__AG_SIDECAR_UI_TEST__.refreshSnapshot(false);
    const reqB = env.window.__AG_SIDECAR_UI_TEST__.refreshSnapshot(false);
    await flushMicrotasks();
    assert.equal(pendingSnapshots.length, 2);
    const [slotA, slotB] = pendingSnapshots.splice(0, 2);

    slotB.def.resolve(makeSnapshot({ version: '1.1.26-newer', proxyEnabled: true }));
    assert.equal(await reqB, true);
    assert.equal(env.byId.get('ag-sc-version-tag').textContent, 'v1.1.26-newer');

    slotA.def.resolve(makeSnapshot({ version: '1.1.25-older', proxyEnabled: false }));
    assert.equal(await reqA, false);
    assert.equal(env.byId.get('ag-sc-version-tag').textContent, 'v1.1.26-newer');
    assert.equal(env.byId.get('ag-sc-toggle-proxy').getAttribute('data-state'), 'on');
  } finally {
    env.cleanup();
  }
});

test('R3-02 无障碍: 模型自动检测候选框按 Escape 收起、阻止冒泡并将焦点归还触发按钮', async () => {
  const mockPresets = [
    {
      preset: 'openai',
      name: 'OpenAI',
      protocol: 'responses',
      baseUrl: 'https://api.openai.com/v1',
      models: []
    }
  ];

  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (url === '/api/snapshot') {
      return { ok: true, status: 200, async json() { return makeSnapshot(); } };
    }
    if (url === '/api/custom-models') {
      if (body.detect) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              ok: true,
              entries: [
                { model: { id: 'gpt-5.4', context: 272000, output: 32768 } },
                { model: { id: 'gpt-5.4-mini', context: 128000, output: 16384 } }
              ]
            };
          }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            presets: mockPresets,
            prices: {},
            config: { enabled: true, providers: [] }
          };
        }
      };
    }
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  };

  const env = createSidecarDomSandbox({ fetchImpl });
  try {
    await flushMicrotasks(12);
    const providerCard = env.byId.get('cv-providers').querySelector('[data-destination]');
    assert.ok(providerCard);
    const autoDetectBtn = providerCard.querySelector('[data-i18n="sidecar.cm.autoDetect"]');
    assert.ok(autoDetectBtn);

    autoDetectBtn.click();
    await flushMicrotasks(12);

    const choicesEl = providerCard.querySelector('.cv-choice');
    assert.ok(choicesEl);
    assert.equal(choicesEl.isConnected, true);

    let cardSawEscape = 0;
    let docSawEscape = 0;
    providerCard.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') cardSawEscape += 1;
    });
    env.document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') docSawEscape += 1;
    });

    const firstCheckbox = choicesEl.querySelector('input[type="checkbox"]');
    assert.ok(firstCheckbox);
    const escEv = new env.FakeEvent('keydown', { key: 'Escape', bubbles: true });
    firstCheckbox.dispatchEvent(escEv);

    assert.equal(escEv.defaultPrevented, true);
    assert.equal(cardSawEscape, 0);
    assert.equal(choicesEl.isConnected, false);
    assert.equal(providerCard.querySelector('.cv-choice'), null);
    assert.equal(env.document.activeElement, autoDetectBtn);

    autoDetectBtn.click();
    await flushMicrotasks(12);
    assert.ok(providerCard.querySelector('.cv-choice'));

    const docEscEv = new env.FakeEvent('keydown', { key: 'Escape', bubbles: true });
    env.document.dispatchEvent(docEscEv);
    assert.equal(docEscEv.defaultPrevented, true);
    assert.equal(providerCard.querySelector('.cv-choice'), null);
    assert.equal(env.document.activeElement, autoDetectBtn);

    const afterCloseCount = docSawEscape;
    const unrelatedEsc = new env.FakeEvent('keydown', { key: 'Escape', bubbles: true });
    env.document.dispatchEvent(unrelatedEsc);
    assert.equal(unrelatedEsc.defaultPrevented, false);
    assert.equal(docSawEscape, afterCloseCount + 1);
  } finally {
    env.cleanup();
  }
});

test('R3-02 性能: ResizeObserver 仅在计算出的可见性布尔值实际变化时触发轮询同步', async () => {
  let snapshotCount = 0;
  const fetchImpl = async (url) => {
    if (url === '/api/snapshot') {
      snapshotCount += 1;
      return { ok: true, status: 200, async json() { return makeSnapshot(); } };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, config: { enabled: false, providers: [] }, presets: [], prices: {} };
      }
    };
  };

  const env = createSidecarDomSandbox({ initialWidth: 420, initialHeight: 720, fetchImpl });
  try {
    await flushMicrotasks();
    assert.equal(env.resizeObservers.length, 1);
    const ro = env.resizeObservers[0];
    assert.equal(snapshotCount, 1);
    assert.equal(env.getIntervalStats().activeCount, 1);
    assert.equal(env.getIntervalStats().startCount, 1);

    for (let i = 0; i < 5; i++) {
      env.window.innerWidth = 420 + i * 20;
      env.window.innerHeight = 720 + i * 10;
      ro.trigger();
    }
    await flushMicrotasks();
    assert.equal(snapshotCount, 1);
    assert.equal(env.getIntervalStats().startCount, 1);
    assert.equal(env.getIntervalStats().clearCount, 0);

    env.window.innerWidth = 0;
    env.window.innerHeight = 0;
    ro.trigger();
    await flushMicrotasks();
    assert.equal(env.getIntervalStats().activeCount, 0);
    assert.equal(env.getIntervalStats().clearCount, 1);
    assert.equal(env.window.__AG_SIDECAR_UI_TEST__.getSyncState().lastViewportVisible, false);

    for (let i = 0; i < 3; i++) {
      env.window.innerWidth = 0;
      env.window.innerHeight = i * 5;
      ro.trigger();
    }
    await flushMicrotasks();
    assert.equal(snapshotCount, 1);
    assert.equal(env.getIntervalStats().activeCount, 0);

    env.window.innerWidth = 460;
    env.window.innerHeight = 760;
    ro.trigger();
    await flushMicrotasks();
    assert.equal(snapshotCount, 2);
    assert.equal(env.getIntervalStats().activeCount, 1);
    assert.equal(env.getIntervalStats().startCount, 2);
    assert.equal(env.window.__AG_SIDECAR_UI_TEST__.getSyncState().lastViewportVisible, true);
  } finally {
    env.cleanup();
  }
});
