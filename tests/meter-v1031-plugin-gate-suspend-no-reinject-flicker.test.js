'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

/**
 * 构造支持真实 DOM 树连接/移除与 getElementById 动态查找的轻量浏览器 VM 沙箱。
 * 使 window === globalThis === self，与真实 Electron/Chromium 渲染进程语义一致。
 */
function createBrowserVmHarness({ getPluginState } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const intervals = [];
  let nextTimerId = 1;

  function makeStyleObj() {
    const map = new Map();
    return {
      display: '',
      position: '',
      zIndex: '',
      pointerEvents: '',
      left: '',
      top: '',
      width: '',
      height: '',
      cssText: '',
      setProperty(k, v) { map.set(String(k), String(v)); },
      removeProperty(k) { map.delete(String(k)); },
      getPropertyValue(k) { return map.get(String(k)) || ''; }
    };
  }

  function setSubtreeConnected(node, connected) {
    if (!node || typeof node !== 'object') return;
    node.isConnected = Boolean(connected);
    if (Array.isArray(node.children)) {
      for (const ch of node.children) {
        setSubtreeConnected(ch, connected);
      }
    }
  }

  function makeNode(tagName = 'div', { id = '', className = '', attrs = {} } = {}) {
    const attrMap = new Map();
    if (id) attrMap.set('id', String(id));
    if (className) attrMap.set('class', String(className));
    for (const [k, v] of Object.entries(attrs || {})) {
      attrMap.set(k, String(v));
    }
    const listeners = new Map();
    const classSet = new Set(String(className || '').split(/\s+/).filter(Boolean));
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentNode: null,
      parentElement: null,
      isConnected: false,
      hidden: false,
      textContent: '',
      innerHTML: '',
      value: '',
      checked: false,
      scrollTop: 0,
      clientWidth: 1280,
      clientHeight: 800,
      style: makeStyleObj(),
      dataset: {},
      shadowRoot: null,
      get id() { return attrMap.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrMap.set('id', s);
        else attrMap.delete('id');
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const token of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(token);
        if (classSet.size) attrMap.set('class', Array.from(classSet).join(' '));
        else attrMap.delete('class');
      },
      classList: {
        add(...items) {
          for (const it of items) if (it) classSet.add(String(it));
        },
        remove(...items) {
          for (const it of items) classSet.delete(String(it));
        },
        contains(it) { return classSet.has(String(it)); },
        toggle(it, force) {
          const key = String(it);
          if (force === true) { classSet.add(key); return true; }
          if (force === false) { classSet.delete(key); return false; }
          if (classSet.has(key)) { classSet.delete(key); return false; }
          classSet.add(key);
          return true;
        }
      },
      get firstElementChild() { return this.children[0] || null; },
      get childNodes() { return this.children; },
      setAttribute(k, v) { attrMap.set(String(k), String(v)); },
      getAttribute(k) { return attrMap.has(String(k)) ? attrMap.get(String(k)) : null; },
      hasAttribute(k) { return attrMap.has(String(k)); },
      removeAttribute(k) { attrMap.delete(String(k)); },
      appendChild(child) {
        if (!child || typeof child !== 'object') return child;
        if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        this.children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        setSubtreeConnected(child, this.isConnected);
        return child;
      },
      insertBefore(child, ref) {
        if (!child || typeof child !== 'object') return child;
        if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        setSubtreeConnected(child, this.isConnected);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
          child.parentElement = null;
          setSubtreeConnected(child, false);
        }
        return child;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      },
      replaceChildren(...nodes) {
        while (this.children.length > 0) {
          this.removeChild(this.children[this.children.length - 1]);
        }
        for (const n of nodes) {
          if (n && typeof n === 'object') this.appendChild(n);
        }
      },
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') this.appendChild(n);
        }
      },
      prepend(...nodes) {
        for (let i = nodes.length - 1; i >= 0; i--) {
          const n = nodes[i];
          if (n && typeof n === 'object') this.insertBefore(n, this.children[0] || null);
        }
      },
      focus() {},
      blur() {},
      scrollIntoView() {},
      contains(target) {
        if (!target) return false;
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode || null;
        }
        return false;
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
        const tagLower = this.tagName.toLowerCase();
        for (const p of parts) {
          if (p === tagLower) return true;
          if (p.startsWith('#') && this.id === p.slice(1)) return true;
          if (p.startsWith('.') && classSet.has(p.slice(1))) return true;
          const attrEq = p.match(/^\[([a-zA-Z0-9_-]+)="([^"]+)"\]$/);
          if (attrEq && this.getAttribute(attrEq[1]) === attrEq[2]) return true;
          const attrPresence = p.match(/^\[([a-zA-Z0-9_-]+)\]$/);
          if (attrPresence && this.hasAttribute(attrPresence[1])) return true;
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.matches) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement || null;
        }
        return null;
      },
      querySelector(sel) {
        return findFirstInTree(this, n => n !== this && n.matches(sel));
      },
      querySelectorAll(sel) {
        return findAllInTree(this, n => n !== this && n.matches(sel));
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 120, height: 28, right: 120, bottom: 28 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        for (const fn of Array.from(listeners.get(ev?.type) || [])) fn(ev);
      },
      attachShadow() {
        const shadowEls = new Map();
        const shadowRoot = {
          _html: '',
          get innerHTML() { return this._html; },
          set innerHTML(v) { this._html = String(v || ''); },
          getElementById(sid) {
            if (!shadowEls.has(sid)) {
              const created = makeNode('div', { id: sid });
              created.isConnected = true;
              shadowEls.set(sid, created);
            }
            return shadowEls.get(sid);
          },
          querySelector() { return null; },
          querySelectorAll() { return []; },
          appendChild(c) { return c; }
        };
        this.shadowRoot = shadowRoot;
        return shadowRoot;
      }
    };
    return node;
  }

  function findFirstInTree(root, pred) {
    if (!root) return null;
    if (pred(root)) return root;
    if (Array.isArray(root.children)) {
      for (const ch of root.children) {
        const found = findFirstInTree(ch, pred);
        if (found) return found;
      }
    }
    return null;
  }

  function findAllInTree(root, pred, out = []) {
    if (!root) return out;
    if (pred(root)) out.push(root);
    if (Array.isArray(root.children)) {
      for (const ch of root.children) {
        findAllInTree(ch, pred, out);
      }
    }
    return out;
  }

  const htmlEl = makeNode('html');
  htmlEl.isConnected = true;
  const headEl = makeNode('head');
  const bodyEl = makeNode('body');
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  const docObj = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: htmlEl,
    head: headEl,
    body: bodyEl,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createDocumentFragment: () => makeNode('#fragment'),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || ''), remove() {} }),
    getElementById: (id) => findFirstInTree(htmlEl, n => n.id === String(id)),
    querySelector: (sel) => findFirstInTree(htmlEl, n => n.matches(sel)),
    querySelectorAll: (sel) => findAllInTree(htmlEl, n => n.matches(sel)),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev?.type) || [])) fn(ev);
    }
  };

  const storageMap = new Map();
  const localStorageObj = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); },
    clear() { storageMap.clear(); }
  };

  const sandbox = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { protocol: 'http:', hostname: '127.0.0.1', port: '54321', origin: 'http://127.0.0.1:54321', pathname: '/c/11111111-1111-4111-8111-111111111111', hash: '' },
    navigator: { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    document: docObj,
    localStorage: localStorageObj,
    __APP_CONFIG__: { csrfToken: 'test-csrf-token' },
    contextMeterAPI: {
      scan: () => new Promise(() => {}),
      getPluginState: typeof getPluginState === 'function'
        ? getPluginState
        : () => Promise.resolve({ ok: true, pluginName: 'context-viewer', enabled: true, explicit: false })
    },
    getComputedStyle() {
      return {
        display: 'block',
        visibility: 'visible',
        position: 'static',
        getPropertyValue() { return ''; }
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev?.type) || [])) fn(ev);
    },
    AbortController,
    Date,
    Math,
    URL,
    JSON,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    CustomEvent: function CustomEvent(type, init = {}) { return { type, detail: init.detail }; },
    console: { log() {}, warn() {}, error() {}, debug() {} },
    setTimeout() { return nextTimerId++; },
    clearTimeout() {},
    setInterval(fn, ms) {
      const id = nextTimerId++;
      intervals.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearInterval(id) {
      const item = intervals.find(x => x.id === id);
      if (item) item.cleared = true;
    },
    requestAnimationFrame() { return nextTimerId++; },
    cancelAnimationFrame() {},
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  return {
    sandbox,
    ctx,
    docObj,
    intervals,
    evalCode(code) {
      return vm.runInContext(String(code), ctx);
    },
    cleanup() {
      try { sandbox.__AGContextMeter?.dispose?.(); } catch { }
    }
  };
}

function writeOfficialConfig(configPath, enabled) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(
    configPath,
    JSON.stringify({ plugins: { 'context-viewer': { enabled: Boolean(enabled) } } }, null, 2),
    'utf8'
  );
  // 推进 mtime 以确保 readOfficialPluginEnabledState 的 stat 缓存立即刷新
  const future = new Date(Date.now() + (enabled ? 4000 : 2000));
  fs.utimesSync(configPath, future, future);
}

test('v1.0.31 回归：官方 Plugins enabled:false 同步零闪现挂起 + 全事件零重注抽搐 + 开启后无缝恢复与刷新生效', async () => {
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevOfficialConfig = process.env.AG_OFFICIAL_CONFIG_PATH;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1031-plugin-gate-'));
  const tmpStateDir = path.join(tmpRoot, 'state');
  const tmpConfigPath = path.join(tmpRoot, 'gemini-config', 'config.json');
  fs.mkdirSync(tmpStateDir, { recursive: true });

  process.env.AG_METER_STATE_DIR = tmpStateDir;
  process.env.AG_OFFICIAL_CONFIG_PATH = tmpConfigPath;

  const mainPath = require.resolve('../lib/meter-main');
  const hostGuardPath = require.resolve('../lib/host-guard');
  const liveHostPath = require.resolve('../lib/live-host');
  delete require.cache[mainPath];
  delete require.cache[hostGuardPath];
  delete require.cache[liveHostPath];

  const { readOfficialPluginEnabledState } = require('../lib/host-guard');
  const {
    getMeterSource,
    ensureMeterInjected,
    installContextMeter,
    clearMeterSourceCacheForTest,
    flushDiagnosticLogsForTest
  } = require('../lib/meter-main');
  const { evaluatePageNeedsReinject } = require('../lib/live-host');

  let harness = null;
  try {
    // 静态回归检查：确认 activate / second-instance / focusHook 不再强行 force:true 重注
    const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
    const modInstallerSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modular-installer.js'), 'utf8');
    const activateMatch = meterMainSrc.match(/app\.on\('activate'[\s\S]{0,420}ensureMeterInjected\([^)]+\)/);
    const secondInstMatch = meterMainSrc.match(/app\.on\('second-instance'[\s\S]{0,480}ensureMeterInjected\([^)]+\)/);
    assert.ok(activateMatch && activateMatch[0].includes('force: false'), 'app.on(activate) 必须使用 force: false');
    assert.ok(secondInstMatch && secondInstMatch[0].includes('force: false'), 'app.on(second-instance) 必须使用 force: false');
    assert.ok(
      /ensureMeterInjected\(wins\[0\],\s*\{\s*force:\s*false\b/.test(modInstallerSrc),
      'modular-installer focusHook 必须使用 force: false'
    );

    // =========================================================================
    // 场景 A：config.json 为 enabled:false -> getMeterSource() 同步注入快照，首帧 0ms 零闪现挂起
    // =========================================================================
    writeOfficialConfig(tmpConfigPath, false);
    clearMeterSourceCacheForTest();

    const bootSource = getMeterSource();
    assert.ok(bootSource.length > 0, 'getMeterSource 必须返回非空脚本');
    assert.ok(
      bootSource.includes('window.__AGContextMeterOfficialPluginState = '),
      'getMeterSource 必须同步注入 window.__AGContextMeterOfficialPluginState'
    );
    const snapMatch = bootSource.match(/window\.__AGContextMeterOfficialPluginState\s*=\s*(\{[^\n]+\});/);
    assert.ok(snapMatch, '同步注入的官方开关快照必须是合法 JSON 对象');
    const parsedBootSnap = JSON.parse(snapMatch[1]);
    assert.equal(parsedBootSnap.enabled, false, '启动快照中 enabled 必须为 false');

    harness = createBrowserVmHarness({
      getPluginState: async () => readOfficialPluginEnabledState({ configPath: tmpConfigPath, bypassCache: true })
    });

    let probeCount = 0;
    let probeTrueCount = 0;
    let fullInjectCount = 0;
    const winEvents = new Map();
    const wcEvents = new Map();

    const mockWc = {
      id: 1031,
      isDestroyed: () => false,
      getURL: () => 'http://127.0.0.1:54321/c/11111111-1111-4111-8111-111111111111',
      on(evt, fn) {
        if (!wcEvents.has(evt)) wcEvents.set(evt, []);
        wcEvents.get(evt).push(fn);
      },
      async executeJavaScript(code) {
        const str = String(code || '');
        const isProbe = str.includes('window.__AGContextMeter && document.getElementById');
        const result = harness.evalCode(str);
        if (isProbe) {
          probeCount += 1;
          if (result === true) probeTrueCount += 1;
        } else {
          fullInjectCount += 1;
        }
        return result;
      }
    };
    const mockWin = {
      id: 31,
      isDestroyed: () => false,
      webContents: mockWc,
      on(evt, fn) {
        if (!winEvents.has(evt)) winEvents.set(evt, []);
        winEvents.get(evt).push(fn);
      },
      once() {}
    };

    installContextMeter(mockWin);

    // 首次注入（同一同步宏任务内渲染器执行完应直接处于挂起态且 DOM 中无 #ag-context-meter）
    const firstInjected = await ensureMeterInjected(mockWin, { force: false });
    assert.equal(
      firstInjected,
      true,
      `首次注入应成功返回 true (fatal=${harness.sandbox.__AGContextMeterFatalError || 'none'})`
    );
    assert.equal(fullInjectCount, 1, '首次加载应仅执行 1 次全量注入');

    const meterApi = harness.sandbox.__AGContextMeter;
    const gateApi = harness.sandbox.__AGContextMeterPluginGate;
    assert.ok(meterApi, '挂起态下 __AGContextMeter 实例必须存活');
    assert.ok(gateApi, '挂起态下 __AGContextMeterPluginGate 必须存活');
    assert.equal(meterApi.isPluginSuspended(), true, '同步启动后 isPluginSuspended() 必须立即为 true');
    assert.equal(gateApi.isSuspended(), true, 'pluginToggleGate.isSuspended() 必须立即为 true');
    assert.equal(
      harness.docObj.getElementById('ag-context-meter'),
      null,
      'enabled:false 首帧必须零残留，DOM 中不得存在 #ag-context-meter'
    );
    assert.equal(
      harness.sandbox.__AGContextMeterOfficialPluginState,
      undefined,
      '启动快照消费后应清理全局变量，避免污染后续热重载或离线单测'
    );
    assert.equal(gateApi.getStatus().polling, true, 'pluginToggleGate 轮询哨兵必须保持运行以便后续恢复');

    // ensureAlive 在挂起态下必须返回 true 且绝不把 #ag-context-meter 重新塞回 DOM
    assert.equal(meterApi.ensureAlive(), true, '挂起态下 ensureAlive() 必须报告实例健康存活');
    assert.equal(
      harness.docObj.getElementById('ag-context-meter'),
      null,
      '挂起态下调用 ensureAlive() 不得把 #ag-context-meter 重新挂回 DOM'
    );

    // =========================================================================
    // 场景 B：挂起态下连续触发 focus/show/restore/did-navigate-in-page/activate/second-instance -> 0 次重注
    // =========================================================================
    const probeBaseline = probeCount;
    const emitWin = (name) => {
      for (const fn of (winEvents.get(name) || [])) fn();
    };
    const emitWc = (name) => {
      for (const fn of (wcEvents.get(name) || [])) fn();
    };

    // 清除 softEvent 3s 节流时间戳，强制每次窗口/路由事件都真实进入 wc.executeJavaScript 存活探针
    for (const evtName of ['focus', 'show', 'restore']) {
      mockWc.__agLastAliveConfirmedAt = 0;
      emitWin(evtName);
      await new Promise(r => setImmediate(r));
      await new Promise(r => setTimeout(r, 10));
    }
    for (const evtName of ['did-navigate-in-page', 'dom-ready', 'did-navigate']) {
      mockWc.__agLastAliveConfirmedAt = 0;
      emitWc(evtName);
      await new Promise(r => setImmediate(r));
      await new Promise(r => setTimeout(r, 10));
    }
    // 模拟 app.on('activate') 与 app.on('second-instance') 触发的非强制注入
    mockWc.__agLastAliveConfirmedAt = 0;
    await ensureMeterInjected(mockWin, { force: false });
    mockWc.__agLastAliveConfirmedAt = 0;
    await ensureMeterInjected(mockWin, { force: false });

    assert.ok(probeCount >= probeBaseline + 8, `应真实执行至少 8 次主进程探活，实际 ${probeCount - probeBaseline}`);
    assert.equal(probeTrueCount, probeCount - 1, '首次注入前 1 次探活为 false，后续所有挂起态探活必须全部返回 true');
    assert.equal(fullInjectCount, 1, '挂起态下连续触发全量窗口与路由事件必须 0 次重复执行 runtimeSource 重注');
    assert.equal(harness.docObj.getElementById('ag-context-meter'), null, '挂起态全事件后 DOM 依然保持零闪现');

    await flushDiagnosticLogsForTest();
    const diagPath = path.join(tmpStateDir, 'meter-stage-diagnostics.log');
    assert.equal(fs.existsSync(diagPath), true, '诊断日志应已写入隔离沙箱');
    const diagText = fs.readFileSync(diagPath, 'utf8');
    assert.match(diagText, /inject:alive_already/, '主进程日志必须记录命中 inject:alive_already');

    // 验证 live-host / CDP 探活同样识别挂起态，绝不误判 missing 触发重注
    harness.sandbox.__AGContextMeterLive = {
      version: meterApi.version,
      port: 49999,
      pid: process.pid,
      token: 'tok-v1031'
    };
    const cdpCheck = await evaluatePageNeedsReinject(
      { url: 'http://127.0.0.1:54321/', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' },
      {
        expectedVer: meterApi.version,
        expectedPort: 49999,
        cdpClientFactory: async () => ({
          evaluateValue: async (expr) => harness.evalCode(expr),
          close() {}
        }),
        probeOwnerHealthFn: async () => true
      }
    );
    assert.equal(cdpCheck.needsInject, false, 'live-host 探活遇到挂起态必须判定 needsInject: false');
    assert.equal(cdpCheck.status, 'owned_by_self', 'live-host 探活遇到挂起态应返回 owned_by_self');

    // =========================================================================
    // 场景 C：用户将官方 Plugins 切回 enabled:true -> pollOnce() 无缝恢复，整页刷新按新配置注入
    // =========================================================================
    writeOfficialConfig(tmpConfigPath, true);
    const pollRes = await gateApi.pollOnce();
    assert.equal(pollRes.ok, true, 'pollOnce 应成功');
    assert.equal(pollRes.changed, true, '从 false 切回 true 必须触发状态切换');
    assert.equal(pollRes.enabled, true);
    assert.equal(pollRes.suspended, false);
    assert.equal(meterApi.isPluginSuspended(), false, '恢复后 isPluginSuspended() 必须为 false');
    assert.equal(gateApi.isSuspended(), false, '恢复后 pluginToggleGate.isSuspended() 必须为 false');
    assert.ok(
      harness.docObj.getElementById('ag-context-meter'),
      '恢复后 #ag-context-meter 必须重新挂载到 DOM 中'
    );
    assert.equal(meterApi.ensureAlive(), true, '恢复后 ensureAlive() 必须为 true');

    // 模拟整页刷新 did-finish-load (force: true)，验证按磁盘最新 enabled:true 正常注入
    emitWc('did-finish-load');
    await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fullInjectCount, 2, 'did-finish-load 整页刷新应正常执行 1 次 force 注入');
    assert.equal(harness.sandbox.__AGContextMeter.isPluginSuspended(), false, '刷新后应按最新 enabled:true 处于激活态');
    assert.ok(
      harness.docObj.getElementById('ag-context-meter'),
      '刷新后 #ag-context-meter 必须挂载在 DOM 中'
    );

    // 反向复核：若再次关闭开关并触发整页刷新 did-finish-load，新实例也同步零闪现进入挂起态
    writeOfficialConfig(tmpConfigPath, false);
    emitWc('did-finish-load');
    await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fullInjectCount, 3, '第二次 did-finish-load 应执行 force 注入');
    assert.equal(harness.sandbox.__AGContextMeter.isPluginSuspended(), true, '关闭后整页刷新应立即同步挂起');
    assert.equal(
      harness.docObj.getElementById('ag-context-meter'),
      null,
      '关闭后整页刷新 DOM 中不得残留 #ag-context-meter'
    );
  } finally {
    try { harness?.cleanup?.(); } catch { }
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    if (prevOfficialConfig === undefined) delete process.env.AG_OFFICIAL_CONFIG_PATH;
    else process.env.AG_OFFICIAL_CONFIG_PATH = prevOfficialConfig;
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { }
  }
});

test('v1.0.31 回归：旧键 context-meter enabled:false 同样首帧零闪现挂起，且启动快照消费后不污染后续离线渲染器注入', () => {
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevOfficialConfig = process.env.AG_OFFICIAL_CONFIG_PATH;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1031-legacy-key-'));
  const tmpStateDir = path.join(tmpRoot, 'state');
  const tmpConfigPath = path.join(tmpRoot, 'gemini-config', 'config.json');
  fs.mkdirSync(path.dirname(tmpConfigPath), { recursive: true });
  fs.mkdirSync(tmpStateDir, { recursive: true });
  fs.writeFileSync(
    tmpConfigPath,
    JSON.stringify({ plugins: { 'context-meter': { enabled: false } } }, null, 2),
    'utf8'
  );

  process.env.AG_METER_STATE_DIR = tmpStateDir;
  process.env.AG_OFFICIAL_CONFIG_PATH = tmpConfigPath;

  const mainPath = require.resolve('../lib/meter-main');
  const hostGuardPath = require.resolve('../lib/host-guard');
  delete require.cache[mainPath];
  delete require.cache[hostGuardPath];

  const { getMeterSource, clearMeterSourceCacheForTest } = require('../lib/meter-main');
  let harness = null;
  try {
    clearMeterSourceCacheForTest();
    const src = getMeterSource();
    assert.ok(src.includes('window.__AGContextMeterOfficialPluginState = '), '应注入旧键官方状态快照');
    const snap = JSON.parse(src.match(/window\.__AGContextMeterOfficialPluginState\s*=\s*(\{[^\n]+\});/)[1]);
    assert.equal(snap.pluginName, 'context-meter');
    assert.equal(snap.enabled, false);

    harness = createBrowserVmHarness();
    const ok = harness.evalCode(src);
    assert.equal(ok, true);
    assert.equal(harness.sandbox.__AGContextMeter.isPluginSuspended(), true);
    assert.equal(harness.docObj.getElementById('ag-context-meter'), null);
    assert.equal(harness.sandbox.__AGContextMeterOfficialPluginState, undefined);

    // 模拟不注入 __AGContextMeterOfficialPluginState 的离线单测/热重载：不应受上次残留影响
    const rawCore = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
    const rawRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
    harness.evalCode(`${rawCore}\n${rawRenderer}`);
    assert.equal(harness.sandbox.__AGContextMeter.isPluginSuspended(), false, '未再注入禁用快照时应默认激活');
    assert.ok(harness.docObj.getElementById('ag-context-meter'), '未再注入禁用快照时应正常挂载 DOM');
  } finally {
    try { harness?.cleanup?.(); } catch { }
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    if (prevOfficialConfig === undefined) delete process.env.AG_OFFICIAL_CONFIG_PATH;
    else process.env.AG_OFFICIAL_CONFIG_PATH = prevOfficialConfig;
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { }
  }
});

