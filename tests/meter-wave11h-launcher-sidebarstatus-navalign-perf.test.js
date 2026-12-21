'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const launcherConfig = require('../lib/launcher-config');
const AGStatusPill = require('../src/renderer/status-pill');
const AGSidebarStatus = require('../src/renderer/sidebar-status');
const AGHostSettingsNavAlign = require('../src/renderer/host-settings-nav-align');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeCountingFs(realFs) {
  const counts = {
    readFileSync: 0,
    statSync: 0
  };
  const proxy = new Proxy(realFs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (prop === 'readFileSync') {
        return function (...args) {
          counts.readFileSync += 1;
          return target.readFileSync(...args);
        };
      }
      if (prop === 'statSync') {
        return function (...args) {
          counts.statSync += 1;
          return target.statSync(...args);
        };
      }
      return val.bind(target);
    }
  });
  return { proxy, counts };
}

function createSidebarHarness(opts = {}) {
  let rafSeq = 1;
  let timerSeq = 1;
  const rafQueue = new Map();
  const timeoutQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = [];

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observing = false;
      this.observeCalls = 0;
      this.disconnectCalls = 0;
      mutationObservers.push(this);
    }
    observe() {
      this.observing = true;
      this.observeCalls += 1;
    }
    disconnect() {
      this.observing = false;
      this.disconnectCalls += 1;
    }
    trigger(records) {
      if (this.observing) {
        this.cb(records);
      }
    }
  }

  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.attrs = new Map();
      this.dataset = {};
      this.children = [];
      this.parentElement = null;
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this.classList = {
        add: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) { if (n) set.add(n); }
          this.className = Array.from(set).join(' ');
        },
        remove: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) set.delete(n);
          this.className = Array.from(set).join(' ');
        },
        contains: (n) => String(this.className || '').split(/\s+/).includes(n)
      };
      this.listeners = new Map();
      this._textContent = '';
      this._innerHTML = '';
      this._hidden = false;
      this.className = '';
      this.id = '';
      this._title = '';
      this.domMutations = 0;
      this.queryCalls = 0;
    }
    get hidden() { return this._hidden; }
    set hidden(v) {
      this._hidden = Boolean(v);
      this.domMutations += 1;
    }
    get title() { return this._title; }
    set title(v) {
      this._title = String(v ?? '');
      this.domMutations += 1;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
      this.domMutations += 1;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      if (v === '') this.children = [];
      this.domMutations += 1;
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
      this.domMutations += 1;
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      if (this.attrs.has(k)) {
        this.attrs.delete(k);
        this.domMutations += 1;
      }
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      this.domMutations += 1;
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) child.remove();
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      this.domMutations += 1;
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this.domMutations += 1;
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (!set) return;
      for (const fn of Array.from(set)) fn({ target: this, ...ev });
    }
    click(extra = {}) {
      this.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {}, ...extra });
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p === '*') return true;
        if (p.startsWith('#') && this.id === p.slice(1)) return true;
        if (p.startsWith('.') && this.className.split(/\s+/).includes(p.slice(1))) return true;
        const mEq = p.match(/^(?:([a-z0-9-]+))?\[([^=\]]+)="([^"]+)"\]$/i);
        if (mEq) {
          if ((!mEq[1] || this.tagName.toLowerCase() === mEq[1].toLowerCase()) && this.getAttribute(mEq[2]) === mEq[3]) {
            return true;
          }
        }
        const mHas = p.match(/^(?:([a-z0-9-]+))?\[([^=\]]+)\]$/i);
        if (mHas) {
          if ((!mHas[1] || this.tagName.toLowerCase() === mHas[1].toLowerCase()) && this.getAttribute(mHas[2]) !== null) {
            return true;
          }
        }
        if (p.toLowerCase() === this.tagName.toLowerCase()) return true;
      }
      return false;
    }
    querySelectorAll(sel) {
      this.queryCalls += 1;
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    resetCounters() {
      this.domMutations = 0;
      this.queryCalls = 0;
      for (const ch of this.children) ch.resetCounters();
    }
    totalTreeMutations() {
      let total = this.domMutations;
      for (const ch of this.children) total += ch.totalTreeMutations();
      return total;
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    hidden: Boolean(opts.hidden),
    visibilityState: opts.hidden ? 'hidden' : 'visible',
    createElement: (tag) => new MiniElement(tag),
    getElementById(id) {
      const all = doc.head.querySelectorAll('*').concat(doc.body.querySelectorAll('*'));
      return all.find((el) => el.id === id) || null;
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      docListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const cap of [true, false]) {
        const set = docListeners.get(`${ev.type}:${cap}`);
        if (set) {
          for (const fn of Array.from(set)) fn(ev);
        }
      }
    }
  };
  doc.documentElement = new MiniElement('html');
  doc.head = new MiniElement('head');
  doc.body = new MiniElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let reducedMotion = Boolean(opts.reducedMotion);
  const win = {
    location: { pathname: '/' },
    history: { pushState() {} },
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      const id = timerSeq++;
      timeoutQueue.set(id, { cb, delay });
      return id;
    },
    clearTimeout(id) {
      timeoutQueue.delete(id);
    },
    matchMedia(query) {
      return { matches: String(query || '').includes('prefers-reduced-motion') ? reducedMotion : false };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };

  const storageMap = new Map();
  const storage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };

  function stepNextRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(16);
    return entries.length;
  }

  function activeListenerCount() {
    let count = 0;
    for (const set of docListeners.values()) count += set.size;
    for (const set of winListeners.values()) count += set.size;
    return count;
  }

  return {
    doc,
    win,
    storage,
    rafQueue,
    timeoutQueue,
    mutationObservers,
    stepNextRaf,
    activeListenerCount,
    setReducedMotion(next) { reducedMotion = Boolean(next); }
  };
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

test('W11-H 1: launcher-config 元数据探测按规范化路径 + (mtimeMs, size) 命中缓存，连续状态检查零重复读盘', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w11h-lc-hit-');
  const stateDir = path.join(tmpDir, 'state');
  const appDataDir = path.join(tmpDir, 'appdata');
  const launcherDir = path.join(stateDir, 'launchers');
  const agyDataDir = path.join(appDataDir, 'Antigravity');
  fs.mkdirSync(launcherDir, { recursive: true });
  fs.mkdirSync(agyDataDir, { recursive: true });

  const cfgPath = path.join(launcherDir, 'launch-config.json');
  const recPath = path.join(launcherDir, 'shortcut-records.json');
  const portPath = path.join(agyDataDir, 'DevToolsActivePort');

  fs.writeFileSync(cfgPath, JSON.stringify({
    version: 3,
    cdpMode: 'enable',
    cdpEnabled: true,
    proxyEnabled: true,
    proxyUrl: 'http://127.0.0.1:7897'
  }), 'utf8');
  fs.writeFileSync(recPath, JSON.stringify({
    sc001: { lnkPath: 'D:\\Desktop\\Antigravity.lnk', targetPath: 'D:\\App\\Antigravity.exe', arguments: '' }
  }), 'utf8');
  fs.writeFileSync(portPath, '9333\n/devtools/browser/mock-uuid\n', 'utf8');

  launcherConfig.clearLauncherConfigCacheForTest();
  t.after(() => launcherConfig.clearLauncherConfigCacheForTest());

  assert.equal(launcherConfig.LAUNCHER_CONFIG_CACHE_MAX, 32);
  assert.equal(launcherConfig.getLauncherConfigCacheStats().maxEntries, 32);

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const commonOpts = {
    platform: 'win32',
    stateDir,
    appDataDir,
    execPath: 'D:\\App\\Antigravity.exe',
    _existsSync: () => true,
    _rawFs: countingFs,
    modulesConfig: { modules: { proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:7897' } } }
  };

  const first = launcherConfig.inspectLauncherStatus(commonOpts);
  assert.equal(first.devToolsPort, 9333);
  assert.equal(first.cdpPortDetected, true);
  assert.equal(first.launchConfig?.cdpEnabled, true);
  assert.equal(first.shortcutRecords?.sc001?.targetPath, 'D:\\App\\Antigravity.exe');
  const readsAfterFirst = counts.readFileSync;
  assert.equal(readsAfterFirst, 3, '首次状态检查应读取端口文件、启动器配置与快捷方式记录共 3 个文件');

  for (let i = 0; i < 6; i += 1) {
    const again = launcherConfig.inspectLauncherStatus(commonOpts);
    assert.equal(again.devToolsPort, 9333);
    assert.equal(again.launchConfig?.proxyUrl, 'http://127.0.0.1:7897');
  }
  assert.equal(counts.readFileSync, readsAfterFirst, '文件未变更时连续状态检查必须零重复 readFileSync');
  assert.equal(launcherConfig.getLauncherConfigCacheStats().hits, 18);

  // 含冗余相对片段与 Windows 大小写差异的路径应归一化命中同一缓存键
  const redundantCfgPath = path.join(launcherDir, '.', 'sub', '..', 'launch-config.json');
  const cfgFromRedundant = launcherConfig.readLauncherJsonCached(redundantCfgPath, {
    platform: 'win32',
    _rawFs: countingFs
  });
  assert.equal(cfgFromRedundant?.version, 3);
  assert.equal(counts.readFileSync, readsAfterFirst);

  if (process.platform === 'win32') {
    const upperCfg = launcherConfig.readLauncherJsonCached(cfgPath.toUpperCase(), {
      platform: 'win32',
      _rawFs: countingFs
    });
    assert.equal(upperCfg?.cdpEnabled, true);
    assert.equal(counts.readFileSync, readsAfterFirst, 'Windows 路径大小写变体应复用同一缓存项');
  }
});

test('W11-H 2: launcher-config 缓存返回深拷贝隔离外部修改，且容量上限 32 按 LRU 淘汰最久未访问项', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w11h-lc-clone-lru-');
  launcherConfig.clearLauncherConfigCacheForTest();
  t.after(() => launcherConfig.clearLauncherConfigCacheForTest());

  const stateDir = path.join(tmpDir, 'state');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(path.join(stateDir, 'launchers'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });

  const recPath = path.join(stateDir, 'launchers', 'shortcut-records.json');
  fs.writeFileSync(recPath, JSON.stringify({
    itemA: { targetPath: 'D:\\Clean\\Antigravity.exe', nested: { flag: true } }
  }), 'utf8');

  const first = launcherConfig.inspectLauncherStatus({
    platform: 'win32',
    stateDir,
    appDataDir,
    execPath: 'D:\\Clean\\Antigravity.exe',
    _existsSync: () => true,
    modulesConfig: { modules: { proxy: { enabled: false } } }
  });
  first.shortcutRecords.itemA.targetPath = 'D:\\Tampered\\Malicious.exe';
  first.shortcutRecords.itemA.nested.flag = false;
  first.proxySpec.proxyUrl = 'http://tampered:9999';

  const second = launcherConfig.inspectLauncherStatus({
    platform: 'win32',
    stateDir,
    appDataDir,
    execPath: 'D:\\Clean\\Antigravity.exe',
    _existsSync: () => true,
    modulesConfig: { modules: { proxy: { enabled: false } } }
  });
  assert.equal(second.shortcutRecords.itemA.targetPath, 'D:\\Clean\\Antigravity.exe', '外部篡改返回对象不得污染缓存');
  assert.equal(second.shortcutRecords.itemA.nested.flag, true, '深层嵌套属性必须深拷贝隔离');
  assert.equal(second.proxySpec.proxyUrl, '');

  // 验证 32 容量有界 LRU 淘汰
  launcherConfig.clearLauncherConfigCacheForTest();
  const files = [];
  for (let i = 0; i < 36; i += 1) {
    const fp = path.join(tmpDir, `cfg-${i}.json`);
    fs.writeFileSync(fp, JSON.stringify({ index: i }), 'utf8');
    files.push(fp);
  }

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  for (let i = 0; i < 32; i += 1) {
    assert.equal(launcherConfig.readLauncherJsonCached(files[i], { _rawFs: countingFs })?.index, i);
  }
  assert.equal(launcherConfig.getLauncherConfigCacheStats().size, 32);

  // 访问 files[0] 刷新其 LRU 热度，再写入 4 个新键 -> 应淘汰 files[1..4]，保留 files[0]
  assert.equal(launcherConfig.readLauncherJsonCached(files[0], { _rawFs: countingFs })?.index, 0);
  for (let i = 32; i < 36; i += 1) {
    assert.equal(launcherConfig.readLauncherJsonCached(files[i], { _rawFs: countingFs })?.index, i);
  }

  const stats = launcherConfig.getLauncherConfigCacheStats();
  assert.equal(stats.size, 32, '缓存大小严禁超过容量上限 32');
  assert.equal(stats.evictions, 4, '超出 32 容量后应精确记录 4 次 LRU 淘汰');

  const readsBeforeHot = counts.readFileSync;
  assert.equal(launcherConfig.readLauncherJsonCached(files[0], { _rawFs: countingFs })?.index, 0);
  assert.equal(counts.readFileSync, readsBeforeHot, '被刷新的热点项 files[0] 应保留在缓存中');

  assert.equal(launcherConfig.readLauncherJsonCached(files[1], { _rawFs: countingFs })?.index, 1);
  assert.equal(counts.readFileSync, readsBeforeHot + 1, '最久未访问的 files[1] 被淘汰后应重新读盘');
});

test('W11-H 3: launcher-config 文件变更、内部写入、文件删除与 bypassCache 即时失效重读', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w11h-lc-inval-');
  launcherConfig.clearLauncherConfigCacheForTest();
  t.after(() => launcherConfig.clearLauncherConfigCacheForTest());

  const stateDir = path.join(tmpDir, 'state');
  const macAppDir = path.join(tmpDir, 'Apps');
  const appPath = launcherConfig.resolveNativeMacLauncherAppPath({ homeDir: tmpDir, macLauncherDir: macAppDir });

  // 1. 安装 macOS 启动器并通过 inspectExistingMacLauncher 建立缓存
  launcherConfig.installNativeMacLauncherApp({
    homeDir: tmpDir,
    macLauncherDir: macAppDir,
    stateDir,
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    sign: false,
    _existsSync: () => true
  });

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const mac1 = launcherConfig.inspectExistingMacLauncher(appPath, stateDir, { _rawFs: countingFs });
  assert.equal(mac1.appExists, true);
  assert.equal(mac1.hasCdp, true);
  assert.equal(mac1.hasProxy, false);
  const readsAfterMac1 = counts.readFileSync;
  assert.equal(readsAfterMac1, 2);

  const mac2 = launcherConfig.inspectExistingMacLauncher(appPath, stateDir, { _rawFs: countingFs });
  assert.equal(mac2.hasCdp, true);
  assert.equal(counts.readFileSync, readsAfterMac1, '未修改时二次探测 macOS 启动器应命中缓存');

  // 2. 重新调用 installNativeMacLauncherApp 开启代理 -> 内部写盘必须立即失效旧缓存
  launcherConfig.installNativeMacLauncherApp({
    homeDir: tmpDir,
    macLauncherDir: macAppDir,
    stateDir,
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    cdpEnabled: true,
    proxySpec: {
      enabled: true,
      proxyUrl: 'http://127.0.0.1:7897',
      chromiumBypass: 'localhost,127.0.0.1',
      envNoProxy: 'localhost,127.0.0.1'
    },
    sign: false,
    _existsSync: () => true
  });

  const mac3 = launcherConfig.inspectExistingMacLauncher(appPath, stateDir, { _rawFs: countingFs });
  assert.equal(mac3.hasProxy, true, '启动器重装开启代理后探测结果必须立即刷新');
  assert.equal(mac3.configObj?.proxyEnabled, true);
  assert.ok(counts.readFileSync > readsAfterMac1);

  // 3. 相同字节长度外部覆写 + mtimeMs 更新 -> 必须失效重读
  const portFile = path.join(tmpDir, 'DevToolsActivePort');
  fs.writeFileSync(portFile, '9222\n', 'utf8');
  assert.equal(launcherConfig.readDevToolsPortCached(portFile, { _rawFs: countingFs }), 9222);
  const readsBeforePortBump = counts.readFileSync;
  assert.equal(launcherConfig.readDevToolsPortCached(portFile, { _rawFs: countingFs }), 9222);
  assert.equal(counts.readFileSync, readsBeforePortBump);

  fs.writeFileSync(portFile, '9444\n', 'utf8');
  const st = fs.statSync(portFile);
  const bumpedSec = Math.floor(st.mtimeMs / 1000) + 5;
  fs.utimesSync(portFile, bumpedSec, bumpedSec);
  assert.equal(launcherConfig.readDevToolsPortCached(portFile, { _rawFs: countingFs }), 9444, '同长度但 mtimeMs 变化必须失效重读');
  assert.equal(counts.readFileSync, readsBeforePortBump + 1);

  // 4. bypassCache: true 强制读盘 & 删除文件后立即返回 null
  assert.equal(launcherConfig.readDevToolsPortCached(portFile, { _rawFs: countingFs, bypassCache: true }), 9444);
  assert.equal(counts.readFileSync, readsBeforePortBump + 2, 'bypassCache: true 必须强制读盘');
  assert.equal(launcherConfig.getLauncherConfigCacheStats().bypasses, 1);

  fs.unlinkSync(portFile);
  assert.equal(launcherConfig.readDevToolsPortCached(portFile, { _rawFs: countingFs }), null, '文件删除后必须返回 null 并清理残留缓存');
});

test('W11-H 4: launcher-config Windows 子进程 100% 携带 windowsHide: true 与钳制超时保护', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w11h-lc-winhide-');
  launcherConfig.clearLauncherConfigCacheForTest();
  t.after(() => launcherConfig.clearLauncherConfigCacheForTest());

  const syncCalls = [];
  const cfgRes = launcherConfig.configureDesktopLaunchEntries({
    platform: 'win32',
    stateDir: tmpDir,
    homeDir: tmpDir,
    execPath: 'D:\\MockApp\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    timeoutMs: 120000, // 超过上限时应钳制到 60000ms
    _existsSync: () => true,
    _spawnSync: (cmd, args, opts) => {
      syncCalls.push({ cmd, args, opts });
      return {
        status: 0,
        stdout: JSON.stringify({ ok: true, updated: [], configured: ['D:\\Desktop\\Antigravity.lnk'], readOnly: [] }),
        stderr: ''
      };
    }
  });
  assert.equal(cfgRes.ok, true);
  assert.equal(syncCalls.length, 1);
  assert.equal(syncCalls[0].opts.windowsHide, true, 'configureDesktopLaunchEntries PowerShell 调用必须携带 windowsHide: true');
  assert.equal(syncCalls[0].opts.timeout, 60000, '超时参数必须受 clampTimeoutMs 上界保护');
  assert.ok(syncCalls[0].args.includes('-WindowStyle') && syncCalls[0].args.includes('Hidden'));

  const asyncCalls = [];
  const relRes = launcherConfig.relaunchDesktopHost({
    platform: 'win32',
    stateDir: tmpDir,
    homeDir: tmpDir,
    appDataDir: tmpDir,
    execPath: 'D:\\MockApp\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    timeoutMs: 12000,
    _nodePath: '',
    _existsSync: () => true,
    _spawn: (cmd, args, opts) => {
      asyncCalls.push({ cmd, args, opts });
      return { unref() {} };
    }
  });
  assert.equal(relRes.ok, true);
  assert.equal(asyncCalls.length, 1);
  assert.equal(asyncCalls[0].opts.windowsHide, true, 'relaunchDesktopHost Windows PowerShell 派发必须携带 windowsHide: true');
  assert.equal(asyncCalls[0].opts.timeout, 12000, 'relaunchDesktopHost Windows PowerShell 派发必须携带合理超时保护');
  assert.ok(asyncCalls[0].args.includes('-WindowStyle') && asyncCalls[0].args.includes('Hidden'));
});

test('W11-H 5: sidebar-status 紧凑快照签名未变时 O(1) 短路零 DOM 重写，数值/色调档位/主题/语种变化即时更新', () => {
  const h = createSidebarHarness();
  const sidebar = h.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const groupA = h.doc.createElement('div');
  groupA.setAttribute('data-testid', 'sidebar-pinned-section');
  const groupB = h.doc.createElement('div');
  groupB.setAttribute('data-testid', 'sidebar-normal-section');

  const makeRow = (id, title) => {
    const row = h.doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const span = h.doc.createElement('span');
    span.setAttribute('data-testid', 'conversation-title');
    span.textContent = title;
    row.appendChild(span);
    return row;
  };

  const r1 = makeRow('s-1', '会话 1');
  const r2 = makeRow('s-2', '会话 2');
  const r3 = makeRow('s-3', '会话 3');
  groupA.appendChild(r1);
  groupB.appendChild(r2);
  groupB.appendChild(r3);
  sidebar.appendChild(groupA);
  sidebar.appendChild(groupB);
  h.doc.body.appendChild(sidebar);

  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-1': { status: 'in_review', updatedAt: 100 },
    's-2': { status: 'in_progress', updatedAt: 200 }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage: h.storage,
    lang: 'zh-CN',
    theme: 'dark'
  });
  ctrl.start();

  // 校验色调档位辅助函数与快照签名构建
  assert.equal(AGSidebarStatus.resolveSidebarStatusTone('blocked'), 'danger');
  assert.equal(AGSidebarStatus.resolveSidebarStatusTone('in_review'), 'warning');
  assert.equal(AGSidebarStatus.resolveSidebarStatusTone('in_progress'), 'active');
  assert.equal(AGSidebarStatus.resolveSidebarStatusTone('completed'), 'positive');
  assert.equal(AGSidebarStatus.resolveSidebarAttentionTone({ in_review: 1, blocked: 0 }), 'review');
  assert.equal(AGSidebarStatus.resolveSidebarAttentionTone({ in_review: 1, blocked: 1 }), 'critical');

  // 重置全树 DOM 变更与查询计数器，连续执行 5 次无变化 syncAll
  h.doc.body.resetCounters();
  for (let i = 0; i < 5; i += 1) {
    const res = ctrl.syncAll();
    assert.equal(res.skippedBySnapshot, true, '紧凑快照签名一致时必须走 O(1) 快照短路');
  }
  assert.equal(ctrl.getPerfStats().snapshotSkipCount, 5);
  assert.equal(sidebar.totalTreeMutations(), 0, '快照短路期间侧栏子树 DOM 属性与文本重写次数必须为 0');
  assert.equal(r1.queryCalls + r2.queryCalls + r3.queryCalls, 0, '快照短路期间会话行 querySelector 次数必须为 0');

  // 1. 色调档位与状态数值变化（in_review -> blocked，attentionTone 从 review 升为 critical）-> 立即更新 DOM
  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-1': { status: 'blocked', updatedAt: 300 },
    's-2': { status: 'in_progress', updatedAt: 200 }
  }));
  const afterStatusChange = ctrl.syncAll();
  assert.notEqual(afterStatusChange.skippedBySnapshot, true);
  assert.equal(r1.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'blocked');
  assert.ok(ctrl.getFilterBarEl()?.querySelector('[data-testid="ag-sb-filter-chip-blocked"]'));

  // 2. 主题切换 (dark -> light) -> 立即更新 data-theme，随后再次调用恢复 O(1) 短路
  ctrl.setTheme('light');
  assert.equal(ctrl.getFilterBarEl()?.getAttribute('data-theme'), 'light');
  assert.equal(r1.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-theme'), 'light');

  // 3. 语种切换 (zh-CN -> en) -> 立即更新国际化标签，随后再次调用恢复 O(1) 短路
  ctrl.setLang('en');
  const attBtnEn = ctrl.getFilterBarEl()?.querySelector('[data-testid="ag-sb-filter-needs-attention"]');
  assert.ok(attBtnEn?.textContent.includes('Needs attention'));

  h.doc.body.resetCounters();
  const afterStable = ctrl.syncAll();
  assert.equal(afterStable.skippedBySnapshot, true);
  assert.equal(sidebar.totalTreeMutations(), 0);

  ctrl.dispose();
});

test('W11-H 6: sidebar-status 隐藏态挂起 MutationObserver 与定时器零唤醒休眠，可见恢复单帧 rAF 合并补刷', () => {
  const h = createSidebarHarness();
  const sidebar = h.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const makeRow = (id, title) => {
    const row = h.doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const span = h.doc.createElement('span');
    span.setAttribute('data-testid', 'conversation-title');
    span.textContent = title;
    row.appendChild(span);
    return row;
  };
  const r1 = makeRow('s-h1', '初始会话');
  sidebar.appendChild(r1);
  h.doc.body.appendChild(sidebar);

  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-h1': { status: 'todo', updatedAt: 100 }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage: h.storage
  });
  ctrl.start();
  assert.equal(h.mutationObservers.length, 1);
  assert.equal(h.mutationObservers[0].observing, true);

  // 先在可见态制造一个未决增量行 rAF，随即切入 hidden -> 必须立即取消已挂起 rAF 并断开 MutationObserver
  const rPending = makeRow('s-h2', '切换前新增会话');
  sidebar.appendChild(rPending);
  h.mutationObservers[0].trigger([{ type: 'childList', target: sidebar, addedNodes: [rPending], removedNodes: [] }]);
  assert.equal(h.rafQueue.size, 1, '可见态增量突变应挂起 1 个 rAF');

  h.doc.hidden = true;
  h.doc.visibilityState = 'hidden';
  h.doc.dispatchEvent({ type: 'visibilitychange' });

  assert.equal(h.rafQueue.size, 0, '进入 hidden 态必须立即取消已挂起的 rAF');
  assert.equal(h.timeoutQueue.size, 0, '进入 hidden 态必须清空挂起定时器');
  assert.equal(h.mutationObservers[0].observing, false, '进入 hidden 态必须挂起 MutationObserver');
  assert.equal(ctrl.getPerfStats().observerSuspended, true);
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);

  // 在 hidden 期间连续触发 storage 更新、自定义状态事件、窗口 focus、归档点击与静默 DOM 新增行
  h.doc.body.resetCounters();
  const r3 = makeRow('s-h3', '后台新增阻塞会话');
  sidebar.appendChild(r3);
  h.doc.body.resetCounters();

  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-h1': { status: 'completed', updatedAt: 200 },
    's-h2': { status: 'in_progress', updatedAt: 210 },
    's-h3': { status: 'blocked', updatedAt: 220 }
  }));
  h.win.dispatchEvent({ type: 'storage', key: AGStatusPill.STATUS_STORAGE_KEY });
  h.win.dispatchEvent({ type: 'ag-session-status-changed' });
  h.win.dispatchEvent({ type: 'focus' });
  ctrl.refresh();

  const archiveBtn = h.doc.createElement('button');
  archiveBtn.textContent = '归档';
  h.doc.dispatchEvent({ type: 'click', target: archiveBtn });

  assert.equal(h.rafQueue.size, 0, 'hidden 休眠期间不得调度任何 requestAnimationFrame');
  assert.equal(h.timeoutQueue.size, 0, 'hidden 休眠期间不得启动归档或轮询定时器');
  assert.equal(sidebar.totalTreeMutations(), 0, 'hidden 休眠期间侧栏 DOM 重绘次数必须为 0');
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);
  assert.ok(ctrl.getPerfStats().hiddenDeferCount >= 4);

  // 恢复可见：即使连续收到两次 visibilitychange，也只应调度单帧 rAF 合并补刷一次
  const fullSyncBeforeResume = ctrl.getPerfStats().fullSyncCount;
  h.doc.hidden = false;
  h.doc.visibilityState = 'visible';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  h.doc.dispatchEvent({ type: 'visibilitychange' });

  assert.equal(h.mutationObservers[0].observing, true, '恢复可见时必须重新挂载 MutationObserver');
  assert.equal(h.rafQueue.size, 1, '恢复可见时必须合并为单帧 requestAnimationFrame 补刷');
  assert.equal(ctrl.getPerfStats().fullSyncCount, fullSyncBeforeResume, 'rAF 触发前不应同步阻塞重绘');

  // 推进单帧 rAF 完成合并补刷
  const flushedFrames = h.stepNextRaf();
  assert.equal(flushedFrames, 1);
  assert.equal(ctrl.getPerfStats().hiddenResumeFlushCount, 1);
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, false);
  assert.equal(ctrl.getPerfStats().fullSyncCount, fullSyncBeforeResume + 1, '恢复可见后单帧仅执行 1 次全量补刷');
  assert.equal(r1.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'completed');
  assert.equal(rPending.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'in_progress');
  assert.equal(r3.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'blocked');

  ctrl.dispose();
});

test('W11-H 7: sidebar-status 销毁对称解绑监听与清理挂起帧零泄漏，且微过渡遵守 GPU 合成层与 reduced-motion', () => {
  const h = createSidebarHarness({ reducedMotion: true });
  const sidebar = h.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = h.doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 's-dispose-1');
  const span = h.doc.createElement('span');
  span.setAttribute('data-testid', 'conversation-title');
  span.textContent = '待销毁会话';
  row.appendChild(span);
  sidebar.appendChild(row);
  h.doc.body.appendChild(sidebar);

  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-dispose-1': { status: 'in_progress', updatedAt: 100 }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage: h.storage
  });
  ctrl.start();
  assert.ok(h.activeListenerCount() >= 5, '启动后应注册 visibilitychange/click/focus/storage/custom 监听');

  // 验证 prefers-reduced-motion: reduce 下动态图标标记 data-animated="false" 且样式表提供降级保护
  const icon = row.querySelector('[data-ag-sidebar-status="icon"]');
  assert.equal(icon?.getAttribute('data-animated'), 'false');
  const cssText = h.doc.getElementById(AGSidebarStatus.STYLE_ID)?.textContent || '';
  assert.match(cssText, /prefers-reduced-motion:\s*reduce/);
  assert.match(cssText, /backface-visibility:\s*hidden/);
  assert.match(cssText, /translateZ\(0\)/);

  // 制造可见恢复挂起帧 + 归档定时器，然后在帧执行前直接 dispose()
  const archiveBtn = h.doc.createElement('button');
  archiveBtn.textContent = 'archive';
  h.doc.dispatchEvent({ type: 'click', target: archiveBtn });
  assert.equal(h.timeoutQueue.size, 1);

  h.doc.hidden = true;
  h.doc.visibilityState = 'hidden';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  h.doc.hidden = false;
  h.doc.visibilityState = 'visible';
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(h.rafQueue.size, 1, '此时应存在挂起的可见恢复 rAF');

  ctrl.dispose();
  assert.equal(h.rafQueue.size, 0, 'dispose 必须取消挂起的可见恢复 rAF');
  assert.equal(h.timeoutQueue.size, 0, 'dispose 必须清理所有挂起定时器');
  assert.equal(h.activeListenerCount(), 0, 'dispose 必须对称移除 doc 与 win 上的全部事件监听');
  assert.equal(h.mutationObservers.every((mo) => !mo.observing), true, 'dispose 必须断开 MutationObserver');
  assert.equal(h.doc.getElementById(AGSidebarStatus.STYLE_ID), null, 'dispose 必须卸载注入样式表');
  assert.equal(h.doc.querySelectorAll('[data-ag-sidebar-status]').length, 0, 'dispose 必须移除所有状态图标');
});

test('W11-H 8: host-settings-nav-align 隐藏态短路与 2000ms 内 getComputedStyle 快照复用零重复强制回流', (t) => {
  AGHostSettingsNavAlign.clearNavAlignStyleCacheForTest();
  t.after(() => AGHostSettingsNavAlign.clearNavAlignStyleCacheForTest());

  assert.equal(AGHostSettingsNavAlign.NAV_ALIGN_STYLE_CACHE_TTL_MS, 2000);

  let csCalls = 0;
  let nowMs = 10000;
  let rect = { width: 224, height: 32, left: 10, top: 140 };

  const rootEl = {
    className: 'dark',
    attrs: { 'data-theme': 'dark' },
    getAttribute(k) { return this.attrs[k] || ''; },
    style: makeMockNavStyle()
  };
  const mockDoc = {
    hidden: true,
    visibilityState: 'hidden',
    documentElement: rootEl,
    body: { className: '', getAttribute: () => '' }
  };

  const nativeBrowser = {
    id: 'settings-nav-item-Browser',
    className: 'host-nav-btn',
    isConnected: true,
    getBoundingClientRect: () => ({ ...rect }),
    querySelector: () => null,
    style: makeMockNavStyle()
  };
  const nativeGeneral = {
    id: 'settings-nav-item-General',
    className: 'host-nav-btn bg-sidebar-secondary',
    isConnected: true,
    querySelector: () => null,
    style: makeMockNavStyle()
  };
  const makePluginBtn = () => {
    const labelStyle = makeMockNavStyle();
    return {
      style: makeMockNavStyle(),
      querySelector: (sel) => (sel === '.ag-hs-nav-label' ? { style: labelStyle } : null)
    };
  };

  const mockWin = {
    document: mockDoc,
    performance: { now: () => nowMs },
    getComputedStyle(el) {
      csCalls += 1;
      if (el === nativeBrowser) {
        return {
          fontFamily: '"Segoe UI Variable", sans-serif',
          fontSize: '13px',
          fontWeight: '400',
          lineHeight: '18px',
          letterSpacing: '0px',
          color: 'rgb(161, 161, 170)',
          opacity: '1',
          paddingLeft: '10px',
          paddingRight: '10px',
          paddingTop: '6px',
          paddingBottom: '6px',
          height: '32px',
          borderRadius: '8px',
          columnGap: '6px'
        };
      }
      if (el === nativeGeneral) {
        return {
          backgroundColor: 'rgb(39, 39, 44)',
          color: 'rgb(236, 236, 239)'
        };
      }
      if (el === rootEl) {
        return {
          getPropertyValue(name) {
            if (name === '--foreground') return '#ececef';
            if (name === '--secondary-foreground') return '#a1a1aa';
            return '';
          }
        };
      }
      return {};
    }
  };

  const btn1 = makePluginBtn();
  const btn2 = makePluginBtn();

  // 1. hidden 态直接短路：零 getComputedStyle 调用
  const hiddenRes = AGHostSettingsNavAlign.alignHostSettingsNavTypography(
    nativeBrowser,
    [btn1],
    mockWin,
    { activeNativeRefBtn: nativeGeneral }
  );
  assert.equal(hiddenRes.applied, false);
  assert.equal(hiddenRes.skippedHidden, true);
  assert.equal(csCalls, 0, 'document.visibilityState === "hidden" 时不得调用 getComputedStyle');
  assert.equal(AGHostSettingsNavAlign.getNavAlignStyleCacheStats().hiddenSkips, 1);

  // 2. 切回 visible 首次采样：建立快照缓存
  mockDoc.hidden = false;
  mockDoc.visibilityState = 'visible';
  const firstRes = AGHostSettingsNavAlign.alignHostSettingsNavTypography(
    nativeBrowser,
    [btn1],
    mockWin,
    { activeNativeRefBtn: nativeGeneral }
  );
  assert.equal(firstRes.applied, true);
  assert.equal(firstRes.fromCache, false);
  assert.equal(btn1.style.fontWeight, '400');
  assert.equal(btn1.style.getPropertyPriority('font-weight'), 'important');
  const csAfterFirst = csCalls;
  assert.ok(csAfterFirst >= 2, '首次可见测量应调用 getComputedStyle 采集基准项与根节点样式');

  // 3. 2000ms 窗口内（含侧栏纵向滚动改变 top 但未改变按钮几何宽高/左偏移）连续调用 + 新挂载按钮 btn2：零新增 getComputedStyle
  const btn1WritesAfterFirst = btn1.style.writeCount;
  for (const stepMs of [120, 480, 950, 1850]) {
    nowMs = 10000 + stepMs;
    rect = { ...rect, top: 140 + stepMs * 0.1 }; // 仅纵向滚动偏移变化，按钮自身尺寸与水平缩进未变
    const cachedRes = AGHostSettingsNavAlign.alignHostSettingsNavTypography(
      nativeBrowser,
      [btn1, btn2],
      mockWin,
      { activeNativeRefBtn: nativeGeneral }
    );
    assert.equal(cachedRes.applied, true);
    assert.equal(cachedRes.fromCache, true, `窗口内 (${stepMs}ms) 应复用计算样式快照`);
  }
  assert.equal(csCalls, csAfterFirst, '2000ms 短窗口内同主题同几何连续对齐必须零重复 getComputedStyle');
  assert.equal(btn1.style.writeCount, btn1WritesAfterFirst, '已对齐按钮在快照复用下不应重复写入相同内联样式');
  assert.equal(btn2.style.fontWeight, '400', '新挂载的插件导航按钮应从缓存快照完整获得排版样式');
  assert.equal(btn2.style.paddingLeft, '10px');
  assert.equal(AGHostSettingsNavAlign.getNavAlignStyleCacheStats().hits, 4);
});

test('W11-H 9: host-settings-nav-align 主题切换、参考节点几何尺寸变化与超过 2000ms TTL 时即时失效重采', (t) => {
  AGHostSettingsNavAlign.clearNavAlignStyleCacheForTest();
  t.after(() => AGHostSettingsNavAlign.clearNavAlignStyleCacheForTest());

  let csCalls = 0;
  let nowMs = 5000;
  let currentFontSize = '13px';
  let currentPaddingLeft = '10px';
  let rect = { width: 220, height: 32, left: 8, top: 100 };

  const rootEl = {
    className: 'dark',
    attrs: { 'data-theme': 'dark' },
    getAttribute(k) { return this.attrs[k] || ''; },
    style: makeMockNavStyle()
  };
  const mockDoc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: rootEl,
    body: { className: '', getAttribute: () => '' }
  };
  const nativeBrowser = {
    id: 'settings-nav-item-Browser',
    className: 'host-nav-btn',
    isConnected: true,
    getBoundingClientRect: () => ({ ...rect }),
    querySelector: () => null,
    style: makeMockNavStyle()
  };
  const pluginBtn = {
    style: makeMockNavStyle(),
    querySelector: () => ({ style: makeMockNavStyle() })
  };
  const mockWin = {
    document: mockDoc,
    performance: { now: () => nowMs },
    getComputedStyle(el) {
      csCalls += 1;
      if (el === nativeBrowser) {
        return {
          fontFamily: 'Inter, sans-serif',
          fontSize: currentFontSize,
          fontWeight: '400',
          lineHeight: '18px',
          letterSpacing: '0px',
          color: rootEl.attrs['data-theme'] === 'light' ? 'rgb(63, 63, 70)' : 'rgb(161, 161, 170)',
          opacity: '1',
          paddingLeft: currentPaddingLeft,
          borderRadius: '8px',
          gap: '6px'
        };
      }
      return {};
    }
  };

  // 初始采样
  const r1 = AGHostSettingsNavAlign.alignHostSettingsNavTypography(nativeBrowser, [pluginBtn], mockWin);
  assert.equal(r1.fromCache, false);
  assert.equal(pluginBtn.style['--ag-hs-inactive-color'], 'rgb(161, 161, 170)');
  const callsAfterInit = csCalls;

  // 1. 仅过 200ms 但宿主切换为浅色主题 -> 立即失效重采
  nowMs += 200;
  rootEl.attrs['data-theme'] = 'light';
  rootEl.className = 'light';
  const rTheme = AGHostSettingsNavAlign.alignHostSettingsNavTypography(nativeBrowser, [pluginBtn], mockWin);
  assert.equal(rTheme.fromCache, false, '主题变化必须立即失效缓存重新采样');
  assert.equal(pluginBtn.style['--ag-hs-inactive-color'], 'rgb(63, 63, 70)');
  assert.ok(csCalls > callsAfterInit);
  const callsAfterTheme = csCalls;

  // 2. 仅过 200ms 但参考兄弟节点几何尺寸变化 (width 220 -> 248) -> 立即失效重采
  nowMs += 200;
  rect = { width: 248, height: 34, left: 12, top: 100 };
  currentPaddingLeft = '14px';
  const rGeom = AGHostSettingsNavAlign.alignHostSettingsNavTypography(nativeBrowser, [pluginBtn], mockWin);
  assert.equal(rGeom.fromCache, false, '参考兄弟节点几何变化必须立即失效重采');
  assert.equal(pluginBtn.style.paddingLeft, '14px');
  assert.ok(csCalls > callsAfterTheme);
  const callsAfterGeom = csCalls;

  // 3. 同主题同几何推进超过 2000ms TTL (nowMs += 2050) -> 到期重采
  nowMs += 2050;
  currentFontSize = '14px';
  const rTtl = AGHostSettingsNavAlign.alignHostSettingsNavTypography(nativeBrowser, [pluginBtn], mockWin);
  assert.equal(rTtl.fromCache, false, '超过 2000ms 窗口后应刷新计算样式快照');
  assert.equal(pluginBtn.style.fontSize, '14px');
  assert.ok(csCalls > callsAfterGeom);
});

test('W11-H 10: 静态门禁：四个边界文件零永久禁用词、渲染样式零 font-weight >= 600、零 transition: all 与零刺眼紫色', () => {
  const targetRelFiles = [
    'lib/launcher-config.js',
    'src/renderer/sidebar-status.js',
    'src/renderer/host-settings-nav-align.js',
    'tests/meter-wave11h-launcher-sidebarstatus-navalign-perf.test.js'
  ];
  const bannedWords = ['\u9a7e\u9a76\u8231', 'cock\x70it', '\u5723\u8bde'];

  for (const rel of targetRelFiles) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const lower = src.toLowerCase();
    for (const word of bannedWords) {
      assert.equal(
        lower.includes(word.toLowerCase()),
        false,
        `${rel} 严禁包含永久禁用词 ${word}`
      );
    }
  }

  // 检查两个渲染模块源码与生成样式的字重、过渡属性与配色门禁
  const rendererFiles = [
    'src/renderer/sidebar-status.js',
    'src/renderer/host-settings-nav-align.js'
  ];
  const harshPurpleHexRe = /#(?:7849d1|8b5cf6|a855f7|9333ea|7c3aed|6d28d9)\b/i;

  for (const rel of rendererFiles) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.equal(
      /transition\s*:\s*all\b/i.test(src),
      false,
      `${rel} 严禁使用 transition: all`
    );
    assert.equal(
      harshPurpleHexRe.test(src),
      false,
      `${rel} 严禁包含刺眼紫色色值`
    );
  }

  const navCss = AGHostSettingsNavAlign.buildAlignedHostSettingsNavCss();
  assert.equal(AGHostSettingsNavAlign.hasForbiddenNavBoldOverride(navCss), false);
  assert.equal(/font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i.test(navCss), false, 'nav-align 样式严禁包含 font-weight >= 600');
  assert.equal(/transition\s*:\s*all\b/i.test(navCss), false, 'nav-align 样式严禁使用 transition: all');
  assert.equal(harshPurpleHexRe.test(navCss), false, 'nav-align 样式严禁包含刺眼紫色');

  const h = createSidebarHarness();
  const sidebar = h.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = h.doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 's-css-gate');
  row.appendChild(h.doc.createElement('span'));
  sidebar.appendChild(row);
  h.doc.body.appendChild(sidebar);
  h.storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    's-css-gate': { status: 'in_progress', updatedAt: 1 }
  }));
  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: h.doc,
    window: h.win,
    storage: h.storage
  });
  ctrl.start();
  const sidebarCss = h.doc.getElementById(AGSidebarStatus.STYLE_ID)?.textContent || '';
  assert.ok(sidebarCss.length > 0);
  // 剔除来自外部共享 token 的引用，仅或连同整体核验侧栏自身全部规则无 >=600 与无 transition: all
  assert.equal(/font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i.test(sidebarCss), false, 'sidebar-status 样式严禁包含 font-weight >= 600');
  assert.equal(/transition\s*:\s*all\b/i.test(sidebarCss), false, 'sidebar-status 样式严禁使用 transition: all');
  assert.equal(harshPurpleHexRe.test(sidebarCss), false, 'sidebar-status 样式严禁包含刺眼紫色');
  ctrl.dispose();
});
