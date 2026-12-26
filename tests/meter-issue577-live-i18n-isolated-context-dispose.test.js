'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const liveI18n = require('../lib/live-i18n');

function countJsOrdinaryComments(source) {
  let count = 0;
  const len = source.length;
  let i = 0;
  while (i < len) {
    const ch = source.charCodeAt(i);
    if (ch === 39 || ch === 34 || ch === 96) {
      const q = ch;
      i += 1;
      while (i < len) {
        const c2 = source.charCodeAt(i);
        if (c2 === 92) { i += 2; continue; }
        i += 1;
        if (c2 === q) break;
      }
      continue;
    }
    if (ch === 47 && i + 1 < len) {
      const next = source.charCodeAt(i + 1);
      if (next === 47) {
        const start = i;
        i += 2;
        while (i < len && source.charCodeAt(i) !== 10 && source.charCodeAt(i) !== 13) i += 1;
        const text = source.slice(start, i);
        if (!/@INSERT_|@ag-ide-exclude/.test(text)) count += 1;
        continue;
      }
      if (next === 42) {
        const start = i;
        i += 2;
        while (i + 1 < len && !(source.charCodeAt(i) === 42 && source.charCodeAt(i + 1) === 47)) i += 1;
        i += 2;
        const text = source.slice(start, i);
        if (!/@INSERT_|@ag-ide-exclude|Licensed under the MIT License/.test(text)) count += 1;
        continue;
      }
    }
    i += 1;
  }
  return count;
}

function createSharedDomWithDualWorlds() {
  const observers = [];
  const docListeners = new Map();

  function makeElement(tag, attrs = {}) {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      isContentEditable: false,
      parentElement: null,
      parentNode: null,
      firstChild: null,
      lastChild: null,
      nextSibling: null,
      previousSibling: null,
      childNodes: [],
      children: [],
      style: {},
      hasAttribute: (k) => attrMap.has(k),
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => {
        attrMap.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = String(v);
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (sel.includes('workbench') && c.id === 'workbench') out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      get textContent() {
        return this.childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent)).join('');
      },
      closest(selList) {
        const sels = String(selList || '').split(',').map((s) => s.trim()).filter(Boolean);
        let cur = this;
        while (cur && cur.nodeType === 1) {
          for (const s of sels) {
            if (s.startsWith('#') && cur.id === s.slice(1)) return cur;
            if (s.startsWith('.') && (cur.className || '').split(/\s+/).includes(s.slice(1))) return cur;
            const mAttr = s.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
            if (mAttr) {
              const [, tg, at, vl] = mAttr;
              if ((!tg || cur.tagName === tg.toUpperCase()) && cur.hasAttribute(at)) {
                if (vl === undefined || cur.getAttribute(at) === vl) return cur;
              }
              continue;
            }
          }
          cur = cur.parentElement;
        }
        return null;
      }
    };
    return el;
  }

  function makeText(val) {
    return {
      nodeType: 3,
      nodeValue: String(val ?? ''),
      parentElement: null,
      parentNode: null,
      previousSibling: null,
      nextSibling: null,
      get textContent() { return this.nodeValue; }
    };
  }

  function appendChild(parent, child) {
    child.parentElement = parent;
    child.parentNode = parent;
    child.previousSibling = parent.lastChild;
    child.nextSibling = null;
    if (parent.lastChild) parent.lastChild.nextSibling = child;
    else parent.firstChild = child;
    parent.lastChild = child;
    parent.childNodes.push(child);
    if (child.nodeType === 1) parent.children.push(child);
    for (const obs of observers.slice()) {
      if (obs.active) {
        obs.cb([{ type: 'childList', target: parent, addedNodes: [child], removedNodes: [] }]);
      }
    }
    return child;
  }

  const html = makeElement('html');
  const body = makeElement('body');
  const workbench = makeElement('div', { id: 'workbench', class: 'monaco-workbench' });
  const brandParent = makeElement('div', { 'data-testid': 'title-menu-bar-item' });
  const brandText = makeText('Antigravity');
  brandParent.childNodes.push(brandText);
  brandParent.firstChild = brandText;
  brandParent.lastChild = brandText;
  brandText.parentElement = brandParent;
  brandText.parentNode = brandParent;

  workbench.children.push(brandParent);
  workbench.childNodes.push(brandParent);
  workbench.firstChild = brandParent;
  workbench.lastChild = brandParent;
  brandParent.parentElement = workbench;
  brandParent.parentNode = workbench;

  body.children.push(workbench);
  body.childNodes.push(workbench);
  body.firstChild = workbench;
  body.lastChild = workbench;
  workbench.parentElement = body;
  workbench.parentNode = body;

  html.children.push(body);
  html.childNodes.push(body);
  html.firstChild = body;
  html.lastChild = body;
  body.parentElement = html;
  body.parentNode = html;

  function createWorldDoc(worldTag) {
    return {
      title: 'Antigravity',
      readyState: 'complete',
      documentElement: html,
      body,
      getElementById: (id) => (id === 'workbench' ? workbench : null),
      querySelector: (sel) => (sel.includes('monaco-workbench') ? workbench : null),
      querySelectorAll: () => [],
      addEventListener(type, fn) {
        const key = `${worldTag}:${type}`;
        if (!docListeners.has(key)) docListeners.set(key, new Set());
        docListeners.get(key).add(fn);
      },
      removeEventListener(type, fn) {
        const key = `${worldTag}:${type}`;
        docListeners.get(key)?.delete(fn);
      }
    };
  }

  function makeWorldSandbox(worldTag) {
    const worldObservers = [];
    class WorldMutationObserver {
      constructor(cb) {
        this.cb = cb;
        this.active = false;
        this.worldTag = worldTag;
        observers.push(this);
        worldObservers.push(this);
      }
      observe() { this.active = true; }
      disconnect() { this.active = false; }
    }
    const worldDoc = createWorldDoc(worldTag);
    const sb = {
      window: null,
      globalThis: null,
      document: worldDoc,
      NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 },
      MutationObserver: WorldMutationObserver,
      requestAnimationFrame: (fn) => { fn(); return 1; },
      setTimeout: (fn) => { fn(); return 1; },
      clearTimeout: () => {},
      Date,
      Math,
      Object,
      Array,
      String,
      Number,
      Boolean,
      RegExp,
      Set,
      Map,
      WeakMap,
      WeakSet,
      JSON,
      console
    };
    sb.window = sb;
    sb.globalThis = sb;
    vm.createContext(sb);
    return { sb, worldObservers };
  }

  const mainWorld = makeWorldSandbox('main');
  const isolatedWorld = makeWorldSandbox('isolated');

  function createDualWorldCdpClient() {
    const eventHandlers = new Set();
    let runtimeDisableCalls = 0;
    return {
      getRuntimeDisableCalls: () => runtimeDisableCalls,
      onEvent(fn) {
        eventHandlers.add(fn);
        return () => eventHandlers.delete(fn);
      },
      async evaluateValue(expression) {
        return vm.runInContext(expression, mainWorld.sb);
      },
      async call(method, params = {}) {
        if (method === 'Runtime.enable') {
          for (const fn of Array.from(eventHandlers)) {
            fn({
              method: 'Runtime.executionContextCreated',
              params: {
                context: { id: 1, origin: 'http://127.0.0.1:59000', name: '', auxData: { isDefault: true, type: 'default', frameId: 'F1' } }
              }
            });
            fn({
              method: 'Runtime.executionContextCreated',
              params: {
                context: { id: 2, origin: '', name: 'Electron Isolated Context', auxData: { isDefault: false, type: 'isolated', frameId: 'F1' } }
              }
            });
          }
          return {};
        }
        if (method === 'Runtime.disable') {
          runtimeDisableCalls += 1;
          return {};
        }
        if (method === 'Runtime.evaluate') {
          const targetWorld = params.contextId === 2 ? isolatedWorld.sb : mainWorld.sb;
          const value = vm.runInContext(params.expression, targetWorld);
          return { result: { type: typeof value, value } };
        }
        return {};
      },
      close() {}
    };
  }

  return {
    workbench,
    brandText,
    makeElement,
    makeText,
    appendChild,
    mainWorld,
    isolatedWorld,
    observers,
    docListeners,
    createDualWorldCdpClient
  };
}

test('Issue #577 (1): CDP hot-update disposes Electron Isolated Context preload observer so dynamic 2.42+ nodes do not revert to legacy translations', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const env = createSharedDomWithDualWorlds();
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'zh-CN.json'), 'utf8'));
  const currentRt = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');
  const legacyPreloadRt = currentRt
    .replace("testId === 'model-selector-effort-group-row' ||", '')
    .replace(', [data-testid="model-selector-effort-group-row"]', '');

  env.isolatedWorld.sb.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-CN', brandTitle: 'hidden' };
  env.isolatedWorld.sb.__AGY_I18N_DATA__ = dict;
  vm.runInContext(legacyPreloadRt, env.isolatedWorld.sb);

  assert.equal(env.isolatedWorld.sb.__AGY_I18N_INITIALIZED__, true);
  assert.equal(env.isolatedWorld.worldObservers.some((o) => o.active), true);
  assert.equal(env.brandText.nodeValue, '');

  const probeBefore = await liveI18n.probeRuntimeI18nTargets({
    force: true,
    _discoverCdp: async () => ({
      port: 59232,
      pages: [{ id: 'p1', type: 'page', url: 'http://127.0.0.1:59000/workbench.html', webSocketDebuggerUrl: 'ws://127.0.0.1:59232/devtools/page/p1' }]
    }),
    _createCdpClient: async () => env.createDualWorldCdpClient()
  });
  assert.equal(probeBefore.activeTargets, 1);
  assert.equal(probeBefore.targets[0].mode, 'preload-isolated');

  let lastClient = null;
  const bundleInfo = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true }
  });
  const res = await liveI18n.injectRuntimeI18nTarget(
    { id: 'p1', type: 'page', url: 'http://127.0.0.1:59000/workbench.html', webSocketDebuggerUrl: 'ws://127.0.0.1:59232/devtools/page/p1' },
    bundleInfo,
    {
      force: true,
      _createCdpClient: async () => {
        lastClient = env.createDualWorldCdpClient();
        return lastClient;
      }
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.isolatedDisposedCount, 1);
  assert.equal(env.isolatedWorld.sb.__AGY_I18N_INITIALIZED__, false);
  assert.equal(env.isolatedWorld.worldObservers.every((o) => !o.active), true);
  assert.equal(env.mainWorld.sb.__AGY_I18N_INITIALIZED__, true);
  assert.equal(env.brandText.nodeValue, 'Antigravity');
  assert.ok(lastClient.getRuntimeDisableCalls() >= 1);

  const effortRow = env.appendChild(env.workbench, env.makeElement('div', { 'data-testid': 'model-selector-effort-group-row' }));
  const highSpan = env.appendChild(effortRow, env.makeElement('span'));
  const highTxt = env.appendChild(highSpan, env.makeText('High'));
  assert.equal(highTxt.nodeValue, '高思考');
});

test('Issue #577 (2): CDP disable turns off and disposes Isolated Context preload observer without leaving active observers in either world', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const env = createSharedDomWithDualWorlds();
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'zh-CN.json'), 'utf8'));
  const currentRt = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');

  env.isolatedWorld.sb.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-CN', brandTitle: 'hidden' };
  env.isolatedWorld.sb.__AGY_I18N_DATA__ = dict;
  vm.runInContext(currentRt, env.isolatedWorld.sb);
  assert.equal(env.brandText.nodeValue, '');

  const disableBundle = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: false, language: 'en', brandTitle: 'english', shouldInject: true }
  });
  const res = await liveI18n.injectRuntimeI18nTarget(
    { id: 'p2', type: 'page', url: 'http://127.0.0.1:59000/workbench.html', webSocketDebuggerUrl: 'ws://127.0.0.1:59232/devtools/page/p2' },
    disableBundle,
    {
      force: true,
      _createCdpClient: async () => env.createDualWorldCdpClient()
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.isolatedDisposedCount, 1);
  assert.equal(env.isolatedWorld.sb.__AGY_I18N_INITIALIZED__, false);
  assert.equal(env.isolatedWorld.worldObservers.every((o) => !o.active), true);
  assert.equal(env.mainWorld.sb.__AGY_I18N_INITIALIZED__, undefined);
  assert.equal(env.brandText.nodeValue, 'Antigravity');

  const menuBtn = env.appendChild(env.workbench, env.makeElement('button'));
  const menuTxt = env.appendChild(menuBtn, env.makeText('Settings'));
  assert.equal(menuTxt.nodeValue, 'Settings');
});

test('Issue #577 (3): legacy Isolated Context instance without hot-update or dispose reports reloadRequired honestly', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const env = createSharedDomWithDualWorlds();
  env.isolatedWorld.sb.__AGY_I18N_INITIALIZED__ = true;

  const bundleInfo = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true }
  });
  const res = await liveI18n.injectRuntimeI18nTarget(
    { id: 'p3', type: 'page', url: 'http://127.0.0.1:59000/workbench.html', webSocketDebuggerUrl: 'ws://127.0.0.1:59232/devtools/page/p3' },
    bundleInfo,
    {
      force: true,
      _createCdpClient: async () => env.createDualWorldCdpClient()
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.reloadRequired, true);
  assert.equal(res.reason, 'already_initialized_reload_required');
});

test('Issue #577 (4): byte parity of i18n-runtime.js and zero ordinary comments across modified files and test', () => {
  const rtA = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');
  const rtB = fs.readFileSync(path.join(ROOT_DIR, 'src', 'i18n', 'i18n-runtime.js'), 'utf8');
  assert.equal(rtA, rtB);
  assert.equal(countJsOrdinaryComments(fs.readFileSync(__filename, 'utf8')), 0);
  assert.equal(countJsOrdinaryComments(fs.readFileSync(path.join(ROOT_DIR, 'lib', 'live-i18n.js'), 'utf8')), 0);
});
