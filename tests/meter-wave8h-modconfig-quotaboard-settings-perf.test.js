'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const modulesConfig = require('../lib/modules-config');
const meterCore = require('../lib/meter-core');
const settingsUi = require('../src/renderer/context-settings-ui');

const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
const SETTINGS_UI_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
const LOCALES_DIR = path.join(ROOT, 'src', 'renderer', 'locales');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function loadI18nHelper() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`${I18N_SRC}\nthis.__I18N = PANEL_I18N;`, ctx);
  const baseDict = ctx.__I18N;
  const localeCache = new Map();

  function translate(lang, key, vars = {}) {
    let ext = null;
    if (!['zh-CN', 'zh-TW', 'en'].includes(lang)) {
      if (!localeCache.has(lang)) {
        const p = path.join(LOCALES_DIR, `${lang}.json`);
        localeCache.set(lang, fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {});
      }
      ext = localeCache.get(lang);
    }
    const raw = (ext && Object.prototype.hasOwnProperty.call(ext, key))
      ? ext[key]
      : (baseDict[key]?.[lang] ?? baseDict[key]?.en ?? baseDict[key]?.['zh-CN'] ?? key);
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  }

  return { translate };
}

const I18N_HELPER = loadI18nHelper();

function createQuotaBoardTestEnv({ lang = 'zh-CN', surfaceTone = 'dark', visibilityState = 'visible' } = {}) {
  const metrics = {
    createElementCalls: 0,
    createSvgCalls: 0,
    replaceChildrenCalls: 0,
    dashOffsetWrites: 0,
    cellStyleWrites: 0,
    rafRequests: 0,
    timerRequests: 0
  };
  const docListeners = new Map();
  const rafCallbacks = new Map();
  let rafSeq = 0;
  let currentLang = lang;
  let currentTone = surfaceTone;
  let reducedMotion = false;

  function makeTrackedStyle(onPropWrite) {
    const store = {};
    return new Proxy(store, {
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            target[k] = String(v);
            if (onPropWrite) onPropWrite(k, v);
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => target[k] || '';
        }
        if (prop === 'removeProperty') {
          return (k) => { delete target[k]; };
        }
        return target[prop];
      },
      set(target, prop, value) {
        target[prop] = value;
        if (onPropWrite) onPropWrite(String(prop), value);
        return true;
      }
    });
  }

  function createNode(tag, ownerDoc, isSvg = false) {
    if (isSvg) metrics.createSvgCalls += 1;
    else metrics.createElementCalls += 1;
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();

    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children: [],
      hidden: false,
      title: '',
      type: '',
      _text: '',
      style: null,
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ''); },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
      },
      classList: {
        add(...tokens) { for (const tok of tokens) if (tok) classSet.add(tok); },
        remove(...tokens) { for (const tok of tokens) classSet.delete(tok); },
        contains(tok) { return classSet.has(tok); },
        toggle(tok, force) {
          const next = force !== undefined ? Boolean(force) : !classSet.has(tok);
          if (next) classSet.add(tok);
          else classSet.delete(tok);
          return next;
        }
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        if (key === 'class') {
          node.className = val;
        }
        if (key === 'stroke-dashoffset') {
          metrics.dashOffsetWrites += 1;
        }
        attrs.set(key, val);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return node.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== this) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      replaceChildren(...nodes) {
        metrics.replaceChildrenCalls += 1;
        for (const ch of this.children) ch.parentNode = null;
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      getRootNode() { return ownerDoc; },
      querySelectorAll(sel) {
        const s = String(sel || '').trim();
        const out = [];
        const matchNode = (el) => {
          if (s.startsWith('#')) return el.getAttribute('id') === s.slice(1) || el.id === s.slice(1);
          if (s.startsWith('.')) return el.classList.contains(s.slice(1));
          return el.tagName === s.toUpperCase();
        };
        const walk = (parent) => {
          for (const ch of parent.children || []) {
            if (matchNode(ch)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      }
    };

    node.style = makeTrackedStyle(() => {
      if (classSet.has('seg-fill')) {
        metrics.cellStyleWrites += 1;
      }
    });
    return node;
  }

  const doc = {
    visibilityState,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return createNode(tag, doc, false); },
    createElementNS(_ns, tag) { return createNode(tag, doc, true); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const fns = Array.from(docListeners.get(ev.type) || []);
      for (const fn of fns) fn(ev);
    }
  };
  doc.documentElement = createNode('html', doc, false);
  doc.head = createNode('head', doc, false);
  doc.body = createNode('body', doc, false);

  const boardEl = doc.createElement('div');
  boardEl.setAttribute('data-panel-tone', currentTone);
  doc.body.appendChild(boardEl);

  const sandbox = {
    document: doc,
    window: {
      matchMedia: () => ({ matches: reducedMotion }),
      getComputedStyle: () => ({
        backgroundColor: currentTone === 'light' ? 'rgb(255, 255, 255)' : 'rgb(24, 24, 28)',
        getPropertyValue: () => ''
      })
    },
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Date,
    RegExp,
    Promise,
    performance: { now: () => 1000 },
    requestAnimationFrame(cb) {
      metrics.rafRequests += 1;
      const id = ++rafSeq;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafCallbacks.delete(id);
    },
    setTimeout(fn, ms) {
      metrics.timerRequests += 1;
      return setTimeout(fn, ms);
    },
    clearTimeout,
    __AGContextMeterCore: meterCore,
    currentPanelLanguage: currentLang,
    t: (key, vars) => I18N_HELPER.translate(currentLang, key, vars),
    formatCountdownMsCompact: (ms) => {
      const mins = Math.max(1, Math.floor(Number(ms || 0) / 60000));
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return h > 0 ? `${h}h ${m}m` : `${m}m`;
    },
    formatQuotaWindowTitle: (b) => String(b?.windowKey || '5h')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${QUOTA_BOARD_SRC}\nthis.__qb = { buildQuotaBoardItemsFromView, createQuotaBoardController };`,
    sandbox
  );

  return {
    doc,
    boardEl,
    metrics,
    docListeners,
    qb: sandbox.__qb,
    setLang(nextLang) {
      currentLang = nextLang;
      sandbox.currentPanelLanguage = nextLang;
    },
    setSurfaceTone(nextTone) {
      currentTone = nextTone;
      boardEl.setAttribute('data-panel-tone', nextTone);
    },
    setVisibility(nextState) {
      doc.visibilityState = nextState;
      doc.dispatchEvent({ type: 'visibilitychange' });
    },
    setReducedMotion(val) {
      reducedMotion = Boolean(val);
    }
  };
}

function buildSampleQuotaView(nowMs, gem7dFrac = 0.78, gem5hFrac = 0.64, sh7dFrac = 0.46, sh5hFrac = 0.10) {
  return {
    accountScopeKey: 'acct_1234567890abcdef',
    currentModel: { poolKey: 'shared_gemini_main' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        models: ['gemini-4-neon-high', 'gemini-4-helium-high'],
        buckets: [
          {
            bucketId: 'gemini_weekly',
            windowKey: 'weekly',
            windowShort: '7d',
            remainingFraction: gem7dFrac,
            hasResetTime: true,
            resetAtMs: nowMs + (5 * 24 + 4) * 3600000 + 45000,
            resetTimeText: '12-26 14:00'
          },
          {
            bucketId: 'gemini_5h',
            windowKey: '5h',
            windowShort: '5h',
            remainingFraction: gem5hFrac,
            hasResetTime: true,
            resetAtMs: nowMs + 4 * 3600000 + 30 * 60000 + 45000,
            resetTimeText: '14:30'
          }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        models: ['claude-sonnet-4-6'],
        buckets: [
          {
            bucketId: '3p_weekly',
            windowKey: 'weekly',
            windowShort: '7d',
            remainingFraction: sh7dFrac,
            hasResetTime: true,
            resetAtMs: nowMs + 7 * 24 * 3600000 + 45000,
            resetTimeText: '12-28 10:00'
          },
          {
            bucketId: '3p_5h',
            windowKey: '5h',
            windowShort: '5h',
            remainingFraction: sh5hFrac,
            hasResetTime: true,
            resetAtMs: nowMs + 42 * 60000 + 45000,
            resetTimeText: '10:42'
          }
        ]
      }
    ]
  };
}

function createAccountsDomHarness() {
  const rafQueue = [];
  let rafIdCounter = 0;

  class HarnessElement {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.title = '';
      this._text = '';
      this._html = '';
      this._listeners = new Map();
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.selectionDirection = 'none';
      this.focusCalls = 0;
      const classSet = new Set();
      this.classList = {
        add: (...names) => { for (const n of names) if (n) classSet.add(n); },
        remove: (...names) => { for (const n of names) classSet.delete(n); },
        contains: (n) => classSet.has(n),
        toggle: (n, force) => {
          const next = force !== undefined ? Boolean(force) : !classSet.has(n);
          if (next) classSet.add(n);
          else classSet.delete(n);
          return next;
        },
        toString: () => Array.from(classSet).join(' ')
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }
    get className() { return this.classList.toString(); }
    set className(v) {
      const existing = this.className.split(/\s+/).filter(Boolean);
      for (const e of existing) this.classList.remove(e);
      for (const tok of String(v || '').split(/\s+/).filter(Boolean)) this.classList.add(tok);
      this.attrs.set('class', this.classList.toString());
    }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = String(v ?? '');
      this._text = '';
      this.children = [];
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this.attrs.set(key, val);
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      const key = String(k);
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }
    removeAttribute(k) { this.attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        target: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...ev
      };
      for (const fn of this._listeners.get(evt.type) || []) fn(evt);
      return evt;
    }
    focus() {
      this.focusCalls += 1;
      this.ownerDocument.activeElement = this;
    }
    setSelectionRange(start, end, dir) {
      this.selectionStart = start;
      this.selectionEnd = end;
      if (dir) this.selectionDirection = dir;
    }
    getRootNode() { return this.ownerDocument; }
    querySelectorAll(sel) {
      const out = [];
      const s = String(sel || '').trim();
      const matches = (el) => {
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s === '.ag-ac-item[data-account-id]') {
          return el.classList.contains('ag-ac-item') && el.getAttribute('data-account-id') !== null;
        }
        if (s.startsWith('.')) return el.classList.contains(s.slice(1));
        if (s === '[data-ac-view]') return el.getAttribute('data-ac-view') !== null;
        return false;
      };
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (matches(ch)) out.push(ch);
          walk(ch);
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
    requestAnimationFrame(cb) {
      const id = ++rafIdCounter;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    }
  };

  const doc = {
    defaultView: win,
    activeElement: null,
    createElement: (tag) => new HarnessElement(tag, doc),
    createElementNS: (_ns, tag) => new HarnessElement(tag, doc),
    addEventListener() {},
    removeEventListener() {},
    getElementById(id) {
      return root.querySelector(`#${id}`);
    }
  };

  const root = new HarnessElement('div', doc);
  const container = new HarnessElement('section', doc);
  container.id = 'ag-ac-root';
  const searchInput = new HarnessElement('input', doc);
  searchInput.id = 'ag-ac-search';
  searchInput.className = 'ag-ac-search-input';
  const filtersEl = new HarnessElement('div', doc);
  filtersEl.id = 'ag-ac-plan-filters';
  const rowsBox = new HarnessElement('div', doc);
  rowsBox.id = 'ag-ac-rows';
  const pagination = new HarnessElement('div', doc);
  pagination.id = 'ag-ac-pagination';

  container.appendChild(searchInput);
  container.appendChild(filtersEl);
  container.appendChild(rowsBox);
  container.appendChild(pagination);
  root.appendChild(container);
  root.getElementById = (id) => (id === 'ag-ac-root' ? container : root.querySelector(`#${id}`));

  return {
    doc,
    win,
    root,
    container,
    searchInput,
    rowsBox,
    rafQueue,
    flushNextAnimationFrame() {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(16.7);
      return batch.length;
    }
  };
}

test('W8-H 1: loadModulesConfig 未变更配置命中 (mtimeMs, size) 缓存并返回深拷贝隔离外部修改', (t) => {
  const tmpDir = makeTempDir('acm-w8h-modcfg-hit-');
  t.after(() => {
    modulesConfig.clearModulesConfigCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  modulesConfig.clearModulesConfigCacheForTest();
  const cfgPath = path.join(tmpDir, 'modules.json');
  const seeded = JSON.parse(JSON.stringify(modulesConfig.DEFAULT_CONFIG));
  seeded.modules.proxy.enabled = true;
  seeded.modules.proxy.proxyUrl = 'http://127.0.0.1:17890';
  seeded.modules.enhance.targetBuilds = { win32: 'build-a' };
  modulesConfig.saveModulesConfig(seeded, { configPath: cfgPath });

  modulesConfig.clearModulesConfigCacheForTest();
  let targetReadCount = 0;
  const origReadFileSync = fs.readFileSync;
  fs.readFileSync = function patchedReadFileSync(filePath, ...rest) {
    if (path.resolve(String(filePath)) === path.resolve(cfgPath)) {
      targetReadCount += 1;
    }
    return origReadFileSync.call(fs, filePath, ...rest);
  };
  t.after(() => {
    fs.readFileSync = origReadFileSync;
  });

  const first = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  assert.equal(first.modules.proxy.enabled, true);
  assert.equal(first.modules.proxy.proxyUrl, 'http://127.0.0.1:17890');
  assert.equal(targetReadCount, 1);
  assert.equal(modulesConfig.getModulesConfigCacheStats().misses, 1);
  assert.equal(modulesConfig.getModulesConfigCacheStats().hits, 0);

  // 原地篡改首次 miss 返回对象的嵌套字段，验证缓存内部快照不受污染
  first.modules.proxy.enabled = false;
  first.modules.proxy.proxyUrl = 'http://tampered-on-miss:9999';
  first.modules.enhance.targetBuilds.win32 = 'mutated-build';

  for (let i = 0; i < 25; i += 1) {
    const variantPath = (process.platform === 'win32' && i % 2 === 1)
      ? cfgPath.toUpperCase()
      : cfgPath;
    const hitCfg = modulesConfig.loadModulesConfig({ configPath: variantPath });
    assert.equal(hitCfg.modules.proxy.enabled, true);
    assert.equal(hitCfg.modules.proxy.proxyUrl, 'http://127.0.0.1:17890');
    assert.equal(hitCfg.modules.enhance.targetBuilds.win32, 'build-a');
    if (i === 0) {
      // 再次篡改 hit 返回的副本，确认每次命中均返回独立深拷贝
      hitCfg.modules.proxy.proxyUrl = 'http://tampered-on-hit:8888';
      hitCfg.modules.enhance.targetBuilds.darwin = 'injected';
    }
    assert.equal(hitCfg.modules.enhance.targetBuilds.darwin, i === 0 ? 'injected' : undefined);
  }

  assert.equal(targetReadCount, 1, '连续 25 次未变更读取不应重复触发磁盘 readFileSync');
  const stats = modulesConfig.getModulesConfigCacheStats();
  assert.equal(stats.misses, 1);
  assert.equal(stats.hits, 25);
  assert.equal(stats.size, 1);
});

test('W8-H 2: loadModulesConfig 在 saveModulesConfig 写入、外部改盘与文件删除后即时失效重读', (t) => {
  const tmpDir = makeTempDir('acm-w8h-modcfg-inval-');
  t.after(() => {
    modulesConfig.clearModulesConfigCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  modulesConfig.clearModulesConfigCacheForTest();
  const cfgPath = path.join(tmpDir, 'modules.json');

  const initCfg = modulesConfig.loadModulesConfig({ configPath: cfgPath, allowLegacyMigration: false });
  assert.equal(initCfg.modules.proxy.enabled, false);

  // 预热缓存并命中一次
  modulesConfig.loadModulesConfig({ configPath: cfgPath });
  const hitsBeforeSave = modulesConfig.getModulesConfigCacheStats().hits;

  // 1) 通过 saveModulesConfig 更新配置，缓存应立即按 cfgPath 失效
  const updated = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  updated.modules.proxy.enabled = true;
  updated.modules.proxy.proxyUrl = 'http://127.0.0.1:7897';
  modulesConfig.saveModulesConfig(updated, { configPath: cfgPath });

  const afterSave = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  assert.equal(afterSave.modules.proxy.enabled, true);
  assert.equal(afterSave.modules.proxy.proxyUrl, 'http://127.0.0.1:7897');
  assert.ok(modulesConfig.getModulesConfigCacheStats().invalidations >= 1);
  assert.ok(modulesConfig.getModulesConfigCacheStats().hits > hitsBeforeSave);

  // 2) 外部进程直接改写磁盘文件（size 与内容变化），应立即穿透缓存读取新值
  const extRaw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  extRaw.modules.proxy.proxyUrl = 'socks5://127.0.0.1:10808';
  extRaw.modules.autoguard = { enabled: true, mode: 'strict' };
  fs.writeFileSync(cfgPath, JSON.stringify(extRaw, null, 2) + '\n\n', 'utf8');

  const afterExternalWrite = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  assert.equal(afterExternalWrite.modules.proxy.proxyUrl, 'socks5://127.0.0.1:10808');
  assert.equal(afterExternalWrite.modules.autoguard.enabled, true);
  assert.equal(afterExternalWrite.modules.autoguard.mode, 'strict');

  // 3) 配置文件被外部删除后，不命中旧缓存，恢复默认并重新落盘
  fs.unlinkSync(cfgPath);
  const afterDelete = modulesConfig.loadModulesConfig({ configPath: cfgPath, allowLegacyMigration: false });
  assert.equal(afterDelete.modules.proxy.enabled, false);
  assert.equal(fs.existsSync(cfgPath), true);
});

test('W8-H 3: loadModulesConfig 有界 Map 容量 32 上限与 LRU 淘汰策略', (t) => {
  const tmpDir = makeTempDir('acm-w8h-modcfg-lru-');
  t.after(() => {
    modulesConfig.clearModulesConfigCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  modulesConfig.clearModulesConfigCacheForTest();
  const paths = [];
  for (let i = 0; i < 36; i += 1) {
    const p = path.join(tmpDir, `sub-${i}`, 'modules.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const c = JSON.parse(JSON.stringify(modulesConfig.DEFAULT_CONFIG));
    c.modules.proxy.proxyUrl = `http://127.0.0.1:${18000 + i}`;
    fs.writeFileSync(p, JSON.stringify(c), 'utf8');
    paths.push(p);
    const loaded = modulesConfig.loadModulesConfig({ configPath: p });
    assert.equal(loaded.modules.proxy.proxyUrl, `http://127.0.0.1:${18000 + i}`);
  }

  const stats = modulesConfig.getModulesConfigCacheStats();
  assert.equal(stats.maxEntries, 32);
  assert.equal(stats.size, 32, '缓存条目数不得超过容量上限 32');
  assert.equal(stats.evictions, 4, '超出 32 条后应淘汰最早的 4 个条目');

  // 最近访问的第 35 号仍在缓存中（hit +1），最早的第 0 号已被淘汰（miss +1）
  modulesConfig.loadModulesConfig({ configPath: paths[35] });
  assert.equal(modulesConfig.getModulesConfigCacheStats().hits, 1);
  modulesConfig.loadModulesConfig({ configPath: paths[0] });
  assert.equal(modulesConfig.getModulesConfigCacheStats().misses, 37);
});

test('W8-H 4: loadModulesConfig 损坏 JSON 与非法 schema 不进入正常缓存并保持 __configCorrupted fail-closed 语义', (t) => {
  const tmpDir = makeTempDir('acm-w8h-modcfg-corrupt-');
  t.after(() => {
    modulesConfig.clearModulesConfigCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  modulesConfig.clearModulesConfigCacheForTest();
  const cfgPath = path.join(tmpDir, 'modules.json');

  // 先写入合法配置进缓存
  const valid = JSON.parse(JSON.stringify(modulesConfig.DEFAULT_CONFIG));
  valid.modules.proxy.enabled = true;
  fs.writeFileSync(cfgPath, JSON.stringify(valid, null, 2), 'utf8');
  assert.equal(modulesConfig.loadModulesConfig({ configPath: cfgPath }).modules.proxy.enabled, true);
  assert.equal(modulesConfig.getModulesConfigCacheStats().size, 1);

  // 外部写坏 JSON：旧缓存失效、不缓存损坏态、保持默认关闭并保留原损坏文件
  const brokenRaw = '{ "schemaVersion": "0.8.8", "modules": { broken_json ';
  fs.writeFileSync(cfgPath, brokenRaw, 'utf8');

  const c1 = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  const c2 = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  assert.equal(c1.__configCorrupted, true);
  assert.equal(c2.__configCorrupted, true);
  assert.equal(c1.modules.proxy.enabled, false);
  assert.equal(c2.modules.proxy.enabled, false);
  assert.equal(modulesConfig.getModulesConfigCacheStats().size, 0);
  assert.equal(modulesConfig.getModulesConfigCacheStats().hits, 0);
  assert.equal(fs.readFileSync(cfgPath, 'utf8'), brokenRaw, '损坏原文件必须原样保留不被覆盖');

  // schema 非法同样保持 fail-closed
  const badSchemaRaw = JSON.stringify({ schemaVersion: '0.8.8', modules: { proxy: 'invalid-string' } });
  fs.writeFileSync(cfgPath, badSchemaRaw, 'utf8');
  const c3 = modulesConfig.loadModulesConfig({ configPath: cfgPath });
  assert.equal(c3.__configCorrupted, true);
  assert.equal(modulesConfig.getModulesConfigCacheStats().size, 0);
});

test('W8-H 5: quota-board 相同快照二次渲染命中紧凑签名短路，色阶/主题/语种/展开态/强制刷新正常更新', () => {
  const nowMs = Date.UTC(2026, 11, 21, 10, 0, 0);
  const env = createQuotaBoardTestEnv({ lang: 'zh-CN', surfaceTone: 'dark', visibilityState: 'visible' });
  const ctrl = env.qb.createQuotaBoardController(env.boardEl, {});

  const view = buildSampleQuotaView(nowMs);
  const spec1 = env.qb.buildQuotaBoardItemsFromView(view, nowMs, {});
  assert.equal(ctrl.syncStatic(spec1.items, { forceStatic: true }), true);
  assert.ok(env.boardEl.__agQbLastRenderSig && env.boardEl.getAttribute('data-qb-render-sig'));

  const snapAfterFirst = { ...env.metrics };
  const firstRowNode = env.boardEl.querySelector('.quota-row');
  assert.ok(firstRowNode);

  // 相同快照二次渲染以及同一分钟窗口内 +3 秒常规轮询 -> 均命中容器签名短路
  assert.equal(ctrl.syncStatic(spec1.items, { forceStatic: true }), false);
  const specSame = env.qb.buildQuotaBoardItemsFromView(view, nowMs + 3000, {});
  assert.equal(ctrl.syncStatic(specSame.items, { forceStatic: true }), false);
  assert.equal(env.metrics.createElementCalls, snapAfterFirst.createElementCalls, '签名命中不得新建 HTML 节点');
  assert.equal(env.metrics.createSvgCalls, snapAfterFirst.createSvgCalls, '签名命中不得新建 SVG 圆盘节点');
  assert.equal(env.metrics.replaceChildrenCalls, snapAfterFirst.replaceChildrenCalls, '签名命中不得触发 replaceChildren');
  assert.equal(env.metrics.dashOffsetWrites, snapAfterFirst.dashOffsetWrites, '签名命中不得重复写 stroke-dashoffset');
  assert.equal(env.metrics.cellStyleWrites, snapAfterFirst.cellStyleWrites, '签名命中不得重写 20 格填充样式');
  assert.strictEqual(env.boardEl.querySelector('.quota-row'), firstRowNode);
  assert.equal(ctrl.getDebugState().skippedBySigCount, 2);

  // 强制刷新 (forceRefresh: true) 可显式穿透签名重刷
  assert.equal(ctrl.syncStatic(spec1.items, { forceStatic: true, forceRefresh: true }), true);

  // 展开态、色阶模式、主题、语种、百分比变化均能产出新签名并正确刷新
  const sigBeforeExpand = ctrl.getRenderSignature();
  ctrl.setRowExpanded('gemini-7d', true);
  const sigAfterExpand = ctrl.getRenderSignature();
  assert.notEqual(sigAfterExpand, sigBeforeExpand);
  assert.equal(firstRowNode.classList.contains('is-expanded'), true);

  ctrl.setColorMode('progressive');
  assert.notEqual(ctrl.getRenderSignature(), sigAfterExpand);

  const sigBeforeLight = ctrl.getRenderSignature();
  env.setSurfaceTone('light');
  ctrl.syncSurfaceTone('light');
  assert.notEqual(ctrl.getRenderSignature(), sigBeforeLight);

  const sigBeforeEn = ctrl.getRenderSignature();
  env.setLang('en');
  const specEn = env.qb.buildQuotaBoardItemsFromView(view, nowMs, {});
  assert.equal(ctrl.syncStatic(specEn.items, { forceStatic: true }), true);
  assert.notEqual(ctrl.getRenderSignature(), sigBeforeEn);

  ctrl.destroy();
});

test('W8-H 6: quota-board 后台隐藏态跳过圆盘 SVG 与动画定时器启动，恢复可见后自动补刷', async () => {
  const nowMs = Date.UTC(2026, 11, 21, 10, 0, 0);
  const env = createQuotaBoardTestEnv({ lang: 'en', surfaceTone: 'dark', visibilityState: 'visible' });
  const ctrl = env.qb.createQuotaBoardController(env.boardEl, {});

  // 首次可见渲染正常落盘
  const initView = buildSampleQuotaView(nowMs, 0.80, 0.70, 0.50, 0.30);
  const initSpec = env.qb.buildQuotaBoardItemsFromView(initView, nowMs, {});
  assert.equal(ctrl.syncStatic(initSpec.items, { forceStatic: true }), true);
  assert.equal(ctrl.getDebugState().rows[0].pctText, '80%');

  // 切换到后台隐藏态
  env.setVisibility('hidden');
  const snapHiddenStart = { ...env.metrics };

  // 1) 隐藏态收到新配额快照轮询：跳过 DOM 与圆盘重写
  const updatedView = buildSampleQuotaView(nowMs + 60000, 0.25, 0.40, 0.50, 0.08);
  const updatedSpec = env.qb.buildQuotaBoardItemsFromView(updatedView, nowMs + 60000, {});
  assert.equal(ctrl.syncStatic(updatedSpec.items, { forceStatic: true }), false);

  // 2) 隐藏态 1 秒倒计时 tick：跳过圆盘更新
  assert.equal(ctrl.tickLiveCountdowns(nowMs + 61000), false);

  // 3) 隐藏态手动刷新周期：不启动 rAF 或动画定时器，延后至可见补刷
  let settledCalled = false;
  const runId = ctrl.beginManualRefreshCycle(1, updatedSpec.items);
  await ctrl.completeManualRefreshCycle(runId, updatedSpec.items, {
    onSettled: () => { settledCalled = true; }
  });
  assert.equal(settledCalled, true);
  assert.equal(env.metrics.rafRequests, snapHiddenStart.rafRequests, '隐藏态不得启动 rAF 动画循环');
  assert.equal(env.metrics.timerRequests, snapHiddenStart.timerRequests, '隐藏态不得启动动画定时器');
  assert.equal(env.metrics.dashOffsetWrites, snapHiddenStart.dashOffsetWrites, '隐藏态不得写入圆盘 stroke-dashoffset');
  assert.equal(env.metrics.cellStyleWrites, snapHiddenStart.cellStyleWrites, '隐藏态不得重写 20 格 DOM');
  assert.equal(ctrl.getDebugState().hasPendingHiddenSync, true);

  // 恢复可见后通过 visibilitychange 自动补刷最新快照
  env.setVisibility('visible');
  const afterVisibleState = ctrl.getDebugState();
  assert.equal(afterVisibleState.hasPendingHiddenSync, false);
  assert.equal(afterVisibleState.rows[0].pctText, '25%');
  assert.equal(afterVisibleState.rows[3].isRedAlert, true);

  ctrl.destroy();
  assert.equal(env.docListeners.get('visibilitychange')?.size || 0, 0, 'destroy 应移除 visibilitychange 监听');
});

test('W8-H 7: buildPluginSettingsSearchIndex 同语种连续击键复用规范化小写索引表且 0 重复构建', () => {
  settingsUi.clearPluginSettingsSearchIndexCacheForTest();
  let translateCalls = 0;
  const zhTranslator = (key) => {
    translateCalls += 1;
    return I18N_HELPER.translate('zh-CN', key);
  };

  const idx1 = settingsUi.buildPluginSettingsSearchIndex({
    lang: 'zh-CN',
    t: zhTranslator,
    capabilities: { toolsAvailable: true, profileHomeEnabled: true }
  });
  assert.ok(Array.isArray(idx1) && idx1.length > 40);
  const callsAfterColdBuild = translateCalls;
  assert.ok(callsAfterColdBuild > 50);

  // 模拟连续输入 6 个字符查询，每次读取索引均直接命中缓存，0 次额外翻译调用
  const queries = ['c', 'co', 'col', 'colo', 'color', '主题'];
  for (const q of queries) {
    const idxHit = settingsUi.buildPluginSettingsSearchIndex({
      lang: 'zh-CN',
      t: zhTranslator,
      capabilities: { toolsAvailable: true, profileHomeEnabled: true }
    });
    assert.strictEqual(idxHit, idx1, '同语种同能力下应直接复用已构建索引引用');
    const matched = settingsUi.matchPluginSettingsSearch(idxHit, q);
    assert.ok(matched.length > 0, `查询词 "${q}" 应正常命中设置项`);
  }

  assert.equal(translateCalls, callsAfterColdBuild, '同语种缓存命中时不应重复调用翻译函数重建检索树');
  assert.equal(typeof idx1[0]._labelLow, 'string', '索引项应预置规范化小写 _labelLow');
  assert.equal(typeof idx1[0]._metaLow, 'string', '索引项应预置规范化小写 _metaLow');
  assert.equal(Object.keys(idx1[0]).includes('_labelLow'), false, '内部小写缓存字段应为不可枚举属性以保持原有对象契约');

  const stats = settingsUi.getPluginSettingsSearchIndexCacheStats();
  assert.equal(stats.misses, 1);
  assert.equal(stats.hits, queries.length);
});

test('W8-H 8: buildPluginSettingsSearchIndex 跨语种切换严格隔离且有界缓存上限最多 8 个语种', () => {
  settingsUi.clearPluginSettingsSearchIndexCacheForTest();
  const nineLangs = ['zh-CN', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'ru', 'ar'];
  const panelLangLabels = new Map();

  for (const lang of nineLangs) {
    const tFn = (k) => I18N_HELPER.translate(lang, k);
    const idx = settingsUi.buildPluginSettingsSearchIndex({
      lang,
      t: tFn,
      capabilities: { toolsAvailable: true, profileHomeEnabled: true }
    });
    const entry = idx.find((e) => e.id === 'appearance.panelLanguage');
    assert.ok(entry);
    assert.equal(entry.label, I18N_HELPER.translate(lang, 'ns.panelLang.title'), `${lang} 标题应匹配该语种译文`);
    panelLangLabels.set(lang, entry.label);

    const hits = settingsUi.matchPluginSettingsSearch(idx, entry.label);
    assert.ok(hits.some((h) => h.id === 'appearance.panelLanguage'));
  }

  assert.notEqual(panelLangLabels.get('zh-CN'), panelLangLabels.get('en'));
  assert.notEqual(panelLangLabels.get('en'), panelLangLabels.get('ja'));
  assert.notEqual(panelLangLabels.get('ja'), panelLangLabels.get('ar'));

  const stats = settingsUi.getPluginSettingsSearchIndexCacheStats();
  assert.equal(stats.maxEntries, 8);
  assert.equal(stats.size, 8, '设置搜索索引缓存最多保留 8 个语种');
  assert.equal(stats.evictions, 1, '加载第 9 个语种时应按 LRU 淘汰最早语种');
});

test('W8-H 9: 账号管理页搜索框连续输入通过单帧 requestAnimationFrame 合并重绘并保持焦点与光标位置', () => {
  const h = createAccountsDomHarness();
  const sampleData = {
    lang: 'zh-CN',
    nowMs: Date.UTC(2026, 11, 21, 10, 0, 0),
    hideEmail: false,
    busy: false,
    accounts: [
      { accountId: 'acc-1', email: 'alpha.pro@example.com', name: 'Alpha Pro', isActive: true, tierName: 'Google AI Pro' },
      { accountId: 'acc-2', email: 'beta.ultra@example.com', name: 'Beta Ultra', isActive: false, tierName: 'Google AI Ultra' },
      { accountId: 'acc-3', email: 'gamma.free@example.com', name: 'Gamma Free', isActive: false, tierName: 'Free' }
    ]
  };

  settingsUi.initHostAccountsPage(h.root, {});
  settingsUi.renderHostAccountsPage(h.root, sampleData);
  assert.equal(h.rowsBox.querySelectorAll('.ag-ac-item[data-account-id]').length, 3);

  // 聚焦搜索框并模拟同一帧内连续击键 5 次
  h.searchInput.focus();
  let rowsReplaceCalls = 0;
  const origReplace = h.rowsBox.replaceChildren.bind(h.rowsBox);
  h.rowsBox.replaceChildren = (...args) => {
    rowsReplaceCalls += 1;
    return origReplace(...args);
  };

  const strokes = ['b', 'be', 'bet', 'beta', 'beta.ultra'];
  for (const s of strokes) {
    h.searchInput.value = s;
    h.searchInput.setSelectionRange(s.length, s.length);
    h.searchInput.dispatchEvent({ type: 'input' });
  }

  assert.equal(rowsReplaceCalls, 0, '同一帧动画触发前不应同步逐字符重排账号列表');
  assert.equal(h.rafQueue.length, 1, '连续 5 次输入应合并为单个 requestAnimationFrame 回调');

  h.flushNextAnimationFrame();
  assert.equal(rowsReplaceCalls, 1, '单帧到达后精确执行 1 次列表过滤重绘');
  const renderedItems = h.rowsBox.querySelectorAll('.ag-ac-item[data-account-id]');
  assert.equal(renderedItems.length, 1);
  assert.equal(renderedItems[0].getAttribute('data-account-email'), 'beta.ultra@example.com');
  assert.strictEqual(h.doc.activeElement, h.searchInput, '过滤重绘后必须保持搜索输入框焦点稳定');
  assert.equal(h.searchInput.selectionStart, 'beta.ultra'.length, '过滤重绘后必须保持光标起始位置稳定');
  assert.equal(h.searchInput.selectionEnd, 'beta.ultra'.length, '过滤重绘后必须保持光标结束位置稳定');

  // Escape 一键清空应取消挂起帧并立即恢复全列表且保持焦点
  h.searchInput.value = 'gamma';
  h.searchInput.setSelectionRange(5, 5);
  h.searchInput.dispatchEvent({ type: 'input' });
  assert.equal(h.rafQueue.length, 1);
  h.searchInput.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(h.rafQueue.length, 0, 'Escape 应取消未执行的挂起 rAF');
  assert.equal(h.searchInput.value, '');
  assert.equal(h.rowsBox.querySelectorAll('.ag-ac-item[data-account-id]').length, 3);
  assert.strictEqual(h.doc.activeElement, h.searchInput);
});

test('W8-H 10: 视觉样式契约红线（电光蓝紫 PRO 徽标、官方会员头像圆环、原生模型隔离、输入框无聚焦外圈框与清洁度门禁）', () => {
  const css = settingsUi.buildNativeSettingsPageCss();

  // 1) 原版电光蓝紫渐变 PRO 胶囊徽标契约完好
  assert.match(
    css,
    /--ag-ac-pro-bg:\s*linear-gradient\(135deg,\s*#2563eb\s+0%,\s*#4f46e5\s+48%,\s*#7c3aed\s+100%\)/i,
    '深色电光蓝紫渐变 PRO 胶囊徽标配色不得被修改'
  );
  assert.match(
    css,
    /--ag-ac-pro-bg:\s*linear-gradient\(135deg,\s*#dbeafe\s+0%,\s*#c7d2fe\s+48%,\s*#ddd6fe\s+100%\)/i,
    '浅色电光蓝紫渐变 PRO 胶囊徽标配色不得被修改'
  );
  assert.match(css, /\.ag-ac-plan-pill\.is-pro:not\(\.ag-plan-tier-badge\)\s*\{[\s\S]*?var\(--ag-ac-pro-bg\)/);
  assert.match(css, /\.ag-ac-mini-tag\.is-pro:not\(\.ag-plan-tier-badge\)\s*\{[\s\S]*?var\(--ag-ac-pro-bg\)/);

  // 2) 付费会员头像官方蓝+淡薰衣草渐变圆环 (#6995ff / #a9a8ff / #3186ff) 完好
  assert.match(
    css,
    /\.ag-ac-avatar-ring\.is-paid-ring\s*\{[\s\S]*?conic-gradient\([\s\S]*?#6995ff[\s\S]*?#a9a8ff[\s\S]*?#3186ff[\s\S]*?\)/i,
    '付费会员头像渐变圆环色值 (#6995ff / #a9a8ff / #3186ff) 不得被修改'
  );

  // 3) 账号搜索输入框聚焦无外圈框
  assert.match(
    css,
    /\.ag-ac-search-input:focus,\s*\.ag-ac-search-input:focus-visible\s*\{[^}]*outline:\s*none;[^}]*box-shadow:\s*none;/,
    '账号搜索输入框聚焦不得引入外圈框'
  );

  // 4) 账号可用模型列表原生白名单与外接模型隔离完好
  const verifiedMeta = settingsUi.resolveAccountVerifiedModelsMeta({
    quotaSnapshot: {
      fetchedAtMs: Date.now(),
      availableModels: [
        'Gemini 4 Neon',
        'Gemini 4 Helium',
        'Claude 4.6',
        'DeepSeek-R1',
        'cv-custom-ext1234',
        'Qwen-2.5-Coder',
        { label: 'Custom-OpenRouter', isCustom: true, vendor: 'openrouter' },
        'Gemini 2.5 Flash'
      ]
    }
  }, {}, 'zh-CN', Date.now());
  assert.equal(verifiedMeta.verified, true);
  assert.ok(verifiedMeta.families.includes('Neon'));
  assert.ok(verifiedMeta.families.includes('Helium'));
  assert.ok(verifiedMeta.families.includes('Claude 4.6'));
  assert.equal(
    verifiedMeta.models.some((m) => /deepseek|qwen|cv-custom|openrouter|flash/i.test(m)),
    false,
    '外接模型与下架 Flash 模型应保持隔离'
  );

  // 5) 四个边界文件字重与禁用词清洁度扫描
  const heavyFontRe = /font-weight['"\s:=]+(?:[6-9]00|bold)\b/i;
  assert.equal(heavyFontRe.test(QUOTA_BOARD_SRC), false, 'quota-board.js 不得引入 font-weight >= 600');
  assert.equal(heavyFontRe.test(SETTINGS_UI_SRC), false, 'context-settings-ui.js 不得引入 font-weight >= 600');

  const bannedTermA = String.fromCharCode(0x9a7e, 0x9a76, 0x8231);
  const bannedTermB = String.fromCharCode(99, 111, 99, 107, 112, 105, 116);
  const bannedTermC = String.fromCharCode(0x5723, 0x8bde);
  const bannedRe = new RegExp(`${bannedTermA}|${bannedTermB}|${bannedTermC}`, 'i');

  const boundaryFiles = [
    'lib/modules-config.js',
    'src/renderer/quota-board.js',
    'src/renderer/context-settings-ui.js',
    'tests/meter-wave8h-modconfig-quotaboard-settings-perf.test.js'
  ];
  for (const rel of boundaryFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(bannedRe.test(content), false, `${rel} 不得包含禁用词`);
  }
});
