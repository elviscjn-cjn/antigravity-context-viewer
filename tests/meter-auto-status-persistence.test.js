'use strict';
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const collector = require('../lib/meter-collector');
const configSync = require('../lib/meter-config-sync');
const core = require('../lib/meter-core');
const liveHost = require('../lib/live-host');
const meterMain = require('../lib/meter-main');
const sessionBatch = require('../lib/meter-session-batch');
const storage = require('../lib/meter-storage');

const RENDERER_CODE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function waitUntil(pred, timeoutMs = 1500, stepMs = 10) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return Boolean(pred());
}

function createRendererPersistenceSandbox({
  bootSettings = undefined,
  getSettingsImpl = null,
  saveSettingsImpl = null,
  initialLocalStorage = null,
  initialHidden = false,
  liveBridge = undefined,
  fetchImpl = null,
  initialPathname = '/',
  virtualNowMs = null,
  activeConversationPaneSid = ''
} = {}) {
  const elemMap = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const scheduledTimeouts = [];
  let nextTimerId = 1;
  let currentNowMs = Number.isFinite(Number(virtualNowMs)) ? Number(virtualNowMs) : null;

  const makeEl = (id = null, tagName = 'DIV') => {
    const classSet = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      id,
      tagName,
      children: [],
      hidden: false,
      disabled: false,
      checked: false,
      textContent: '',
      innerHTML: '',
      value: '',
      title: '',
      placeholder: '',
      classList: {
        add: (...c) => c.forEach((x) => classSet.add(x)),
        remove: (...c) => c.forEach((x) => classSet.delete(x)),
        contains: (c) => classSet.has(c),
        toggle: (c, f) => {
          const next = f === undefined ? !classSet.has(c) : Boolean(f);
          if (next) classSet.add(c);
          else classSet.delete(c);
          return next;
        }
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((x) => classSet.add(x));
      },
      setAttribute: (k, v) => attrs.set(String(k), String(v)),
      getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
      hasAttribute: (k) => attrs.has(String(k)),
      removeAttribute: (k) => attrs.delete(String(k)),
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener: (ev, fn) => {
        const list = listeners.get(ev);
        if (list) {
          const i = list.indexOf(fn);
          if (i >= 0) list.splice(i, 1);
        }
      },
      dispatchEvent: (ev) => {
        const list = listeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
      },
      appendChild: (c) => { node.children.push(c); return c; },
      replaceChildren: (...nodes) => { node.children = nodes; },
      closest: () => null,
      contains: (t) => t === node,
      cloneNode: () => makeEl(null, tagName),
      getBoundingClientRect: () => ({ left: 100, top: 0, width: 640, height: 600 }),
      querySelector: () => null,
      querySelectorAll: () => [],
      remove: () => { },
      focus: () => { },
      style: { setProperty: () => { }, removeProperty: () => { }, getPropertyValue: () => '' }
    };
    if (id) elemMap.set(id, node);
    return node;
  };

  let activePaneEl = null;
  if (activeConversationPaneSid) {
    activePaneEl = makeEl('mock-active-pane', 'DIV');
    activePaneEl.setAttribute('data-session-id', activeConversationPaneSid);
    activePaneEl.setAttribute('data-focused', 'true');
    activePaneEl.setAttribute('data-testid', 'conversation-view');
    activePaneEl.isConnected = true;
    activePaneEl.offsetParent = {};
  }

  const shadowRoot = {
    getElementById: (id) => elemMap.get(id) || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => { }
  };

  const docObj = {
    hidden: Boolean(initialHidden),
    visibilityState: initialHidden ? 'hidden' : 'visible',
    hasFocus: () => !docObj.hidden,
    documentElement: makeEl('html', 'HTML'),
    head: makeEl('head', 'HEAD'),
    body: makeEl('body', 'BODY'),
    getElementById: () => null,
    querySelectorAll: (sel) => {
      if (activePaneEl && typeof sel === 'string' && (sel.includes('conversation') || sel.includes('data-session-id') || sel.includes('data-focused'))) {
        return [activePaneEl];
      }
      return [];
    },
    querySelector: (sel) => {
      if (activePaneEl && typeof sel === 'string' && (sel.includes('conversation') || sel.includes('data-session-id') || sel.includes('data-focused'))) {
        return activePaneEl;
      }
      return null;
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    },
    createElement: (tag) => {
      const n = makeEl(null, tag);
      n.attachShadow = () => shadowRoot;
      return n;
    }
  };

  const fakeSetTimeout = (fn, delayMs = 0) => {
    const id = nextTimerId++;
    scheduledTimeouts.push({ id, fn, delayMs: Number(delayMs) || 0, active: true });
    return id;
  };
  const fakeClearTimeout = (id) => {
    const entry = scheduledTimeouts.find((t) => t.id === id);
    if (entry) entry.active = false;
  };

  let localStorageSetCount = 0;
  let statusMapStorageSetCount = 0;
  const localStorage = {
    _m: new Map(initialLocalStorage ? Object.entries(initialLocalStorage).map(([k, v]) => [String(k), String(v)]) : []),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) {
      localStorageSetCount += 1;
      if (String(k) === 'ag_session_status_map_v1') statusMapStorageSetCount += 1;
      this._m.set(k, String(v));
    },
    removeItem(k) { this._m.delete(k); }
  };

  const RealDate = Date;
  class VirtualDate extends RealDate {
    constructor(...args) {
      if (args.length === 0 && currentNowMs !== null) {
        super(currentNowMs);
      } else {
        super(...args);
      }
    }
    static now() {
      return currentNowMs !== null ? currentNowMs : RealDate.now();
    }
  }

  const sandbox = {
    URL,
    ...(currentNowMs !== null ? { Date: VirtualDate } : {}),
    localStorage,
    location: { protocol: 'http:', hostname: '127.0.0.1', port: '54981', pathname: initialPathname, search: '' },
    document: docObj,
    matchMedia: () => ({ matches: true, addEventListener() { }, removeEventListener() { } }),
    fetch: fetchImpl || (async () => { throw new Error('network_unavailable'); }),
    WebSocket: function () { },
    XMLHttpRequest: function () { },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    },
    __APP_CONFIG__: { csrfToken: 'test-csrf' },
    __AGContextMeterCore: core,
    ...(bootSettings !== undefined ? { __AGContextMeterSettings: bootSettings } : {}),
    ...(liveBridge !== undefined ? { __AGContextMeterLive: liveBridge } : {}),
    ...(getSettingsImpl || saveSettingsImpl
      ? {
        contextMeterAPI: {
          ...(getSettingsImpl ? { getSettings: getSettingsImpl } : {}),
          ...(saveSettingsImpl ? { saveSettings: saveSettingsImpl } : {})
        }
      }
      : {}),
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: () => 1,
    clearInterval: () => { },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => { },
    MutationObserver: class { observe() { } disconnect() { } },
    ResizeObserver: class { observe() { } disconnect() { } },
    performance: { now: () => (currentNowMs !== null ? currentNowMs : RealDate.now()) },
    AbortController,
    TextEncoder,
    TextDecoder,
    console,
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };
  sandbox.WebSocket.prototype = { send() { } };
  sandbox.XMLHttpRequest.prototype = { open() { }, setRequestHeader() { }, send() { }, addEventListener() { } };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(RENDERER_CODE, sandbox, { filename: 'meter-renderer.js' });

  const flushTimersByDelay = async (predicate) => {
    const due = scheduledTimeouts.filter((t) => t.active && predicate(t));
    for (const item of due) {
      if (!item.active) continue;
      item.active = false;
      item.fn();
    }
    await new Promise((r) => setTimeout(r, 25));
  };

  return {
    sandbox,
    doc: docObj,
    elemMap,
    localStorage,
    getLocalStorageSetCount: () => localStorageSetCount,
    getStatusMapStorageSetCount: () => statusMapStorageSetCount,
    advanceNow: (ms) => {
      if (currentNowMs !== null) currentNowMs += ms;
    },
    api: sandbox.__AGContextMeter,
    scheduledTimeouts,
    flushTimersByDelay
  };
}

test('1. 后端锁定增量合并：多窗口并发 sessionStatusPatch 互不覆写，且纯 patch 不触碰 custom_plan_v1.json', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-merge-');
  try {
    const SID_A1 = '11111111-1111-4111-8111-111111111111';
    const SID_A2 = '22222222-2222-4222-8222-222222222222';
    const SID_B1 = '33333333-3333-4333-8333-333333333333';
    const SID_MAN = '44444444-4444-4444-8444-444444444444';

    const seed = collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true,
      sessionStatusMap: {
        [SID_MAN]: { status: 'todo', updatedAt: 1700000000000, source: 'manual' }
      }
    }, { agDir: tmpDir });
    assert.equal(seed.ok, true);

    const customPlanPath = collector.getCustomPlanPath(tmpDir);
    const customPlanBefore = fs.readFileSync(customPlanPath, 'utf8');

    const [resA, resB] = await Promise.all([
      collector.savePluginSettingsAsync({
        sessionStatusPatch: {
          upsert: {
            [SID_A1]: { status: 'completed', updatedAt: 1700000001000, source: 'auto', reason: 'completed' },
            [SID_A2]: { status: 'in_review', updatedAt: 1700000001100, source: 'auto', reason: 'bg_completed_unread' }
          }
        }
      }, { agDir: tmpDir }),
      collector.savePluginSettingsAsync({
        sessionStatusPatch: {
          upsert: {
            [SID_B1]: { status: 'in_progress', updatedAt: 1700000001200, source: 'auto', reason: 'running' }
          }
        }
      }, { agDir: tmpDir })
    ]);
    assert.equal(resA.ok, true);
    assert.equal(resB.ok, true);
    assert.equal(resA.sessionStatusOnly, true);
    assert.equal(resB.sessionStatusOnly, true);
    assert.equal(fs.readFileSync(customPlanPath, 'utf8'), customPlanBefore, '纯 sessionStatusPatch 落盘不得重写或污染 custom_plan_v1.json');

    const loaded = collector.loadSessionStatusStore(tmpDir);
    assert.equal(loaded.map[SID_MAN]?.status, 'todo');
    assert.equal(loaded.map[SID_A1]?.status, 'completed');
    assert.equal(loaded.map[SID_A1]?.reason, 'completed');
    assert.equal(loaded.map[SID_A2]?.status, 'in_review');
    assert.equal(loaded.map[SID_A2]?.reason, 'bg_completed_unread');
    assert.equal(loaded.map[SID_B1]?.status, 'in_progress');
    assert.equal(loaded.map[SID_B1]?.reason, 'running');

    const staleRes = await collector.savePluginSettingsAsync({
      sessionStatusPatch: {
        upsert: {
          [SID_A1]: { status: 'in_progress', updatedAt: 1700000000500, source: 'auto', reason: 'running' },
          [SID_MAN]: { status: 'blocked', updatedAt: 1700000000000, source: 'auto', reason: 'error_blocked' }
        },
        remove: [SID_A2],
        removeTimestamps: { [SID_A2]: 1700000000900 }
      }
    }, { agDir: tmpDir });
    assert.equal(staleRes.ok, true);

    const afterStale = collector.loadSessionStatusStore(tmpDir);
    assert.equal(afterStale.map[SID_A1]?.status, 'completed', '旧时间戳 auto 不可倒退覆盖较新磁盘状态');
    assert.equal(afterStale.map[SID_MAN]?.status, 'todo', '同时间戳 auto 不可覆盖 manual 状态');
    assert.equal(afterStale.map[SID_A2]?.status, 'in_review', '旧时间戳 remove 不可误删较新写入的状态');

    const delRes = await collector.savePluginSettingsAsync({
      sessionStatusPatch: {
        remove: [SID_A2],
        removeTimestamps: { [SID_A2]: 1700000002000 }
      }
    }, { agDir: tmpDir });
    assert.equal(delRes.ok, true);
    const afterDel = collector.loadSessionStatusStore(tmpDir);
    assert.equal(afterDel.map[SID_A2], undefined);
    assert.equal(afterDel.map[SID_A1]?.status, 'completed');
    assert.equal(afterDel.map[SID_B1]?.status, 'in_progress');
    assert.equal(afterDel.map[SID_MAN]?.status, 'todo');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. 启动期间产生的自动状态不丢失：恢复时与磁盘双向合并、权威就绪后自动补刷，重启后完整留存', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-restart-');
  try {
    const SID_OLD_MAN = 'aaaaaaaa-1111-4111-8111-111111111111';
    const SID_OLD_AUTO = 'bbbbbbbb-2222-4222-8222-222222222222';
    const SID_NEW_AUTO = 'cccccccc-3333-4333-8333-333333333333';

    assert.equal(collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true,
      sessionStatusMap: {
        [SID_OLD_MAN]: { status: 'shipped', updatedAt: 1700000000000, source: 'manual' },
        [SID_OLD_AUTO]: { status: 'completed', updatedAt: 1700000000500, source: 'auto', reason: 'completed' }
      }
    }, { agDir: tmpDir }).ok, true);

    let hostReady = false;
    const savedPayloads = [];
    const h1 = createRendererPersistenceSandbox({
      getSettingsImpl: async (arg) => {
        if (!hostReady) throw new Error('ls_starting');
        return collector.getPluginSettings({ agDir: tmpDir, email: arg?.email });
      },
      saveSettingsImpl: async (payload) => {
        savedPayloads.push(payload);
        return collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
      }
    });

    try {
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(h1.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);

      h1.api.writeSessionStatusForTest(SID_NEW_AUTO, 'completed', { source: 'auto', reason: 'completed' });
      assert.equal(h1.api.hasPendingSessionStatusPatchForTest(), true);

      await h1.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(savedPayloads.length, 0, '权威恢复前不得写盘，防止覆盖磁盘快照');
      assert.equal(h1.api.hasPendingSessionStatusPatchForTest(), true, '被启动门控暂缓的自动状态必须保留在脏队列中');

      hostReady = true;
      await h1.flushTimersByDelay((t) => t.delayMs === 500);
      await waitUntil(() => (
        h1.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore
        && !h1.api.getSessionStatusPatchStateForTest().inFlight
        && !h1.api.hasPendingSessionStatusPatchForTest()
        && Boolean(collector.loadSessionStatusStore(tmpDir).map[SID_NEW_AUTO])
      ));

      assert.equal(h1.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
      const mapAfterRestore = h1.api.readSessionStatusMapForTest();
      assert.equal(mapAfterRestore[SID_OLD_MAN]?.status, 'shipped');
      assert.equal(mapAfterRestore[SID_OLD_AUTO]?.status, 'completed');
      assert.equal(mapAfterRestore[SID_NEW_AUTO]?.status, 'completed', '启动恢复合并后不得覆盖启动期间新产生的自动状态');
      assert.equal(mapAfterRestore[SID_NEW_AUTO]?.reason, 'completed');
      assert.ok(
        savedPayloads.some((p) => p && p.sessionStatusPatch && p.sessionStatusPatch.upsert?.[SID_NEW_AUTO]?.status === 'completed'),
        '权威恢复提交后应自动增量补刷暂存的自动状态'
      );

      const diskAfter = collector.loadSessionStatusStore(tmpDir);
      assert.equal(diskAfter.map[SID_OLD_MAN]?.status, 'shipped');
      assert.equal(diskAfter.map[SID_OLD_AUTO]?.status, 'completed');
      assert.equal(diskAfter.map[SID_NEW_AUTO]?.status, 'completed');
      assert.equal(diskAfter.map[SID_NEW_AUTO]?.reason, 'completed');
    } finally {
      h1.api.dispose();
    }

    const bootSnap = collector.getPluginSettings({ agDir: tmpDir });
    const h2 = createRendererPersistenceSandbox({
      bootSettings: bootSnap,
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => collector.savePluginSettingsAsync(payload, { agDir: tmpDir })
    });
    try {
      await new Promise((r) => setTimeout(r, 40));
      const restartedMap = h2.api.readSessionStatusMapForTest();
      assert.equal(restartedMap[SID_OLD_MAN]?.status, 'shipped');
      assert.equal(restartedMap[SID_OLD_AUTO]?.status, 'completed');
      assert.equal(restartedMap[SID_OLD_AUTO]?.reason, 'completed');
      assert.equal(restartedMap[SID_NEW_AUTO]?.status, 'completed');
      assert.equal(restartedMap[SID_NEW_AUTO]?.reason, 'completed');
    } finally {
      h2.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. 退出与隐藏前同步派发刷盘 + 失败自动重入队列 + 跨窗口 storage 同步', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-unload-');
  try {
    const SID_EXIT = 'dddddddd-4444-4444-8444-444444444444';
    const SID_RETRY = 'eeeeeeee-5555-4555-8555-555555555555';
    const SID_OTHER_WIN = 'ffffffff-6666-4666-8666-666666666666';

    assert.equal(collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true
    }, { agDir: tmpDir }).ok, true);

    let failNextSave = false;
    let syncDispatchCount = 0;
    const h = createRendererPersistenceSandbox({
      bootSettings: collector.getPluginSettings({ agDir: tmpDir }),
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => {
        syncDispatchCount += 1;
        if (failNextSave) {
          failNextSave = false;
          return { ok: false, error: 'transient_io_busy' };
        }
        return collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
      }
    });

    try {
      await new Promise((r) => setTimeout(r, 35));
      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);

      const beforeCount = syncDispatchCount;
      h.api.writeSessionStatusForTest(SID_EXIT, 'completed', { source: 'auto', reason: 'completed' });
      assert.equal(syncDispatchCount, beforeCount, '160ms 防抖内尚未触发落盘');
      h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('pagehide'));
      assert.equal(syncDispatchCount, beforeCount + 1, 'pagehide 必须同步立即派发刷盘，不等 160ms 防抖');
      await new Promise((r) => setTimeout(r, 25));

      const diskAfterUnload = collector.loadSessionStatusStore(tmpDir);
      assert.equal(diskAfterUnload.map[SID_EXIT]?.status, 'completed');
      assert.equal(diskAfterUnload.map[SID_EXIT]?.reason, 'completed');

      failNextSave = true;
      h.api.writeSessionStatusForTest(SID_RETRY, 'blocked', { source: 'auto', reason: 'error_blocked' });
      await h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(h.api.hasPendingSessionStatusPatchForTest(), true, '写盘失败后增量 patch 必须回滚保留在队列');
      await h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(h.api.hasPendingSessionStatusPatchForTest(), false);
      const diskAfterRetry = collector.loadSessionStatusStore(tmpDir);
      assert.equal(diskAfterRetry.map[SID_RETRY]?.status, 'blocked');
      assert.equal(diskAfterRetry.map[SID_RETRY]?.reason, 'error_blocked');

      const currentMap = h.api.readSessionStatusMapForTest();
      const updatedByOtherWindow = {
        ...currentMap,
        [SID_OTHER_WIN]: { status: 'in_review', updatedAt: Date.now(), source: 'auto', reason: 'bg_completed_unread' }
      };
      h.localStorage.setItem('ag_session_status_map_v1', JSON.stringify(updatedByOtherWindow));
      h.sandbox.dispatchEvent({ type: 'storage', key: 'ag_session_status_map_v1' });
      const syncedMap = h.api.readSessionStatusMapForTest();
      assert.equal(syncedMap[SID_OTHER_WIN]?.status, 'in_review');
      assert.equal(syncedMap[SID_OTHER_WIN]?.reason, 'bg_completed_unread');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. 启动期间重试耗尽后可见性恢复可解除 hasAuthoritativeHostRestore 锁死并落盘积压自动态', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-vis-recover-');
  try {
    const SID_RECOVER = '99999999-9999-4999-8999-999999999999';
    assert.equal(collector.savePluginSettings({ panelLanguage: 'zh-CN', autoSessionStatusEnabled: true }, { agDir: tmpDir }).ok, true);

    let hostReady = false;
    const h = createRendererPersistenceSandbox({
      getSettingsImpl: async (arg) => {
        if (!hostReady) throw new Error('bridge_temporarily_down');
        return collector.getPluginSettings({ agDir: tmpDir, email: arg?.email });
      },
      saveSettingsImpl: async (payload) => collector.savePluginSettingsAsync(payload, { agDir: tmpDir })
    });

    try {
      await new Promise((r) => setTimeout(r, 20));
      for (const delay of [500, 1500, 3000, 6000, 12000]) {
        await h.flushTimersByDelay((t) => t.delayMs === delay);
      }
      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);
      assert.equal(h.api.getSettingsRestoreStateForTest().retryScheduled, false);

      h.api.writeSessionStatusForTest(SID_RECOVER, 'canceled', { source: 'auto', reason: 'user_canceled' });
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_RECOVER], undefined);

      hostReady = true;
      h.doc.hidden = false;
      h.doc.visibilityState = 'visible';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      await waitUntil(() => (
        h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore
        && !h.api.getSessionStatusPatchStateForTest().inFlight
        && !h.api.hasPendingSessionStatusPatchForTest()
        && Boolean(collector.loadSessionStatusStore(tmpDir).map[SID_RECOVER])
      ));

      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
      const disk = collector.loadSessionStatusStore(tmpDir);
      assert.equal(disk.map[SID_RECOVER]?.status, 'canceled');
      assert.equal(disk.map[SID_RECOVER]?.reason, 'user_canceled');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. 云配置拉取对 session_status_v1.json 采用条目级合并，较旧云快照不抹杀本机较新自动状态', async () => {
  const stateDir = makeTmpDir('ag-sync-status-state-');
  const syncFolder = makeTmpDir('ag-sync-status-folder-');
  try {
    const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
    const statusPath = path.join(stateDir, 'session_status_v1.json');
    const SID_LOCAL_NEW = '12121212-1212-4121-8121-121212121212';
    const SID_SHARED = '34343434-3434-4343-8343-343434343434';
    const SID_REMOTE_ONLY = '56565656-5656-4565-8565-565656565656';

    fs.writeFileSync(settingsPath, JSON.stringify({
      version: '1.1.0',
      updatedAt: '2026-12-25T10:00:00.000Z',
      lastAccount: 'default',
      accounts: {},
      uiPreferences: { themeMode: 'dark', panelLanguage: 'zh-CN' },
      contextPreferences: {},
      contextScopeMode: 'unified',
      contextUnifiedPreference: { mode: 'default', limitTokens: null }
    }, null, 2));

    fs.writeFileSync(statusPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-25T10:00:00.000Z',
      entries: {
        [SID_LOCAL_NEW]: { status: 'completed', updatedAt: 1798207000000, source: 'auto', reason: 'completed' },
        [SID_SHARED]: { status: 'completed', updatedAt: 1798207000500, source: 'auto', reason: 'completed' }
      }
    }, null, 2));

    const remoteBundle = {
      schema: configSync.CONFIG_BACKUP_SCHEMA,
      version: 1,
      exportedAt: '2026-12-25T09:00:00.000Z',
      appVersion: '1.1.68',
      platform: process.platform,
      includesCredentials: false,
      sections: ['userMetadata'],
      data: {
        userMetadata: {
          sessionStatus: {
            version: '1.0.0',
            updatedAt: '2026-12-25T09:00:00.000Z',
            entries: {
              [SID_SHARED]: { status: 'in_progress', updatedAt: 1798206000000, source: 'auto', reason: 'running' },
              [SID_REMOTE_ONLY]: { status: 'blocked', updatedAt: 1798206500000, source: 'auto', reason: 'error_blocked' }
            }
          }
        }
      }
    };

    fs.writeFileSync(path.join(syncFolder, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(remoteBundle, null, 2));
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      folderPath: syncFolder
    }, { stateDir, settingsPath });

    const pullRes = await configSync.runConfigSync({ action: 'pull' }, { stateDir, settingsPath });
    assert.equal(pullRes.ok, true);

    const merged = collector.loadSessionStatusStore(statusPath).map;
    assert.equal(merged[SID_LOCAL_NEW]?.status, 'completed', '远端缺失的本机新自动状态必须保留');
    assert.equal(merged[SID_LOCAL_NEW]?.reason, 'completed');
    assert.equal(merged[SID_SHARED]?.status, 'completed', '较旧云端快照不得把本机更新的自动状态倒退覆盖为 in_progress');
    assert.equal(merged[SID_REMOTE_ONLY]?.status, 'blocked', '远端新增的有效状态应正常合入');
    assert.equal(merged[SID_REMOTE_ONLY]?.reason, 'error_blocked');
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(syncFolder, { recursive: true, force: true });
  }
});

test('6. userActionSeq 在权威 getSettings 返回夹缝递增绝不永久锁死 + beforeunload/hidden 均立即刷盘', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-userseq-');
  try {
    const SID_LATE = '78787878-7878-4787-8787-787878787878';
    const SID_HIDE = '89898989-8989-4898-8898-898989898989';
    const SID_UNLOAD = '90909090-9090-4909-8909-909090909090';

    assert.equal(collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true
    }, { agDir: tmpDir }).ok, true);

    let reqNum = 0;
    let sandboxApiRef = null;
    let saveCalls = 0;
    const h = createRendererPersistenceSandbox({
      getSettingsImpl: async (arg) => {
        reqNum += 1;
        const base = collector.getPluginSettings({ agDir: tmpDir, email: arg?.email });
        if (reqNum === 1) {
          const mutated = { ...base };
          let hit = 0;
          Object.defineProperty(mutated, 'customPlan', {
            enumerable: true,
            get() {
              hit += 1;
              if (hit === 2 && sandboxApiRef) {
                sandboxApiRef.bumpUserActionSeqForTest();
              }
              return base.customPlan;
            }
          });
          return mutated;
        }
        return base;
      },
      saveSettingsImpl: async (payload) => {
        saveCalls += 1;
        return collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
      }
    });
    sandboxApiRef = h.api;

    try {
      await new Promise((r) => setTimeout(r, 35));
      const stAfterGap = h.api.getSettingsRestoreStateForTest();
      assert.equal(stAfterGap.hasAuthoritativeHostRestore, false, '夹缝中用户操作后本轮恢复不得提交');
      assert.equal(stAfterGap.retryScheduled, true, '即便 authoritativeHostRes 已返回，未提交权威恢复也必须调度重试，绝不永久锁死');

      h.api.writeSessionStatusForTest(SID_LATE, 'completed', { source: 'auto', reason: 'completed' });
      await h.flushTimersByDelay((t) => t.delayMs === 500);
      await waitUntil(() => (
        h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore
        && !h.api.getSessionStatusPatchStateForTest().inFlight
        && !h.api.hasPendingSessionStatusPatchForTest()
        && Boolean(collector.loadSessionStatusStore(tmpDir).map[SID_LATE])
      ));

      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_LATE]?.status, 'completed', '重试恢复提交后应自动落盘此前暂存的自动态');

      const c1 = saveCalls;
      h.api.writeSessionStatusForTest(SID_HIDE, 'in_review', { source: 'auto', reason: 'bg_completed_unread' });
      assert.equal(saveCalls, c1);
      h.doc.hidden = true;
      h.doc.visibilityState = 'hidden';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      assert.equal(saveCalls, c1 + 1, '切后台 hidden 必须同步派发刷盘');
      await waitUntil(() => !h.api.getSessionStatusPatchStateForTest().inFlight && Boolean(collector.loadSessionStatusStore(tmpDir).map[SID_HIDE]));
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_HIDE]?.reason, 'bg_completed_unread');

      const c2 = saveCalls;
      h.api.writeSessionStatusForTest(SID_UNLOAD, 'paused', { source: 'auto', reason: 'paused_resume' });
      assert.equal(saveCalls, c2);
      h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('beforeunload'));
      assert.equal(saveCalls, c2 + 1, 'beforeunload 必须同步派发刷盘');
      await waitUntil(() => !h.api.getSessionStatusPatchStateForTest().inFlight && Boolean(collector.loadSessionStatusStore(tmpDir).map[SID_UNLOAD]));
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_UNLOAD]?.status, 'paused');
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_UNLOAD]?.reason, 'paused_resume');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. [Retry Backoff] 持久写盘失败指数退避并在上限停止，杜绝 160ms 紧循环、隐藏期空转与 UI 错误文案刷屏', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f1-');
  try {
    const SID_FAIL = 'f1111111-1111-4111-8111-111111111111';
    assert.equal(collector.savePluginSettings({ panelLanguage: 'zh-CN', autoSessionStatusEnabled: true }, { agDir: tmpDir }).ok, true);

    let failWrites = true;
    let saveAttempts = 0;
    const h = createRendererPersistenceSandbox({
      bootSettings: collector.getPluginSettings({ agDir: tmpDir }),
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => {
        saveAttempts += 1;
        if (failWrites) return { ok: false, error: 'EROFS_disk_readonly' };
        return collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
      }
    });

    try {
      await new Promise((r) => setTimeout(r, 30));
      const statusEl = h.elemMap.get('prefs-save-status');
      const initialStatusText = statusEl ? statusEl.textContent : '';

      h.api.writeSessionStatusForTest(SID_FAIL, 'completed', { source: 'auto', reason: 'completed' });
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(saveAttempts, 1);

      const active160 = h.scheduledTimeouts.filter((t) => t.active && t.delayMs === 160);
      assert.equal(active160.length, 0, '写盘失败后绝不可无条件重排 160ms 紧循环重试');

      const backoffDelays = [1000, 3000, 8000, 20000, 60000];
      for (let i = 0; i < backoffDelays.length; i += 1) {
        const expectedDelay = backoffDelays[i];
        const due = h.scheduledTimeouts.filter((t) => t.active && t.delayMs === expectedDelay);
        assert.equal(due.length, 1, `第 ${i + 1} 次失败退避应调度 ${expectedDelay}ms 定时器`);
        await h.flushTimersByDelay((t) => t.delayMs === expectedDelay);
      }
      assert.equal(saveAttempts, 1 + backoffDelays.length, '达到最大退避次数后应停止继续重试');
      const stExhausted = h.api.getSessionStatusPatchStateForTest();
      assert.equal(stExhausted.retryTimerScheduled, false, '退避耗尽后不得残留活跃重试定时器');
      assert.equal(stExhausted.pendingVisibleRetry, true);
      if (statusEl) {
        assert.equal(statusEl.textContent, initialStatusText, '后台自动状态写盘失败与退避重试不得刷屏污染 prefs-save-status');
      }

      h.doc.hidden = true;
      h.doc.visibilityState = 'hidden';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(saveAttempts, 1 + backoffDelays.length, '处于失败退避态切后台时不得强制再次刷盘');

      failWrites = false;
      h.doc.hidden = false;
      h.doc.visibilityState = 'visible';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(saveAttempts, 2 + backoffDelays.length);
      assert.equal(h.api.hasPendingSessionStatusPatchForTest(), false);
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 0);
      assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_FAIL]?.status, 'completed');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8. [Cross-Window Sync] 第二窗口启动不以陈旧 boot 覆写共享 localStorage，且 storage 同步保留活跃窗口未落盘与飞行中 patch', async () => {
  const SID_X = 'f2111111-1111-4111-8111-111111111111';
  const SID_Y = 'f2222222-2222-4222-8222-222222222222';
  const SID_OLD = 'f2333333-3333-4333-8333-333333333333';
  const SID_INFLIGHT = 'f2444444-4444-4444-8444-444444444444';
  const SID_PENDING = 'f2555555-5555-4555-8555-555555555555';
  const SID_OTHER = 'f2666666-6666-4666-8666-666666666666';

  const hBoot = createRendererPersistenceSandbox({
    initialLocalStorage: {
      ag_session_status_map_v1: JSON.stringify({
        [SID_X]: { status: 'completed', updatedAt: 1700000002000, source: 'auto', reason: 'completed' },
        [SID_Y]: { status: 'in_review', updatedAt: 1700000002100, source: 'auto', reason: 'bg_completed_unread' }
      })
    },
    bootSettings: {
      ok: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {
        [SID_X]: { status: 'in_progress', updatedAt: 1700000001000, source: 'auto', reason: 'running' },
        [SID_OLD]: { status: 'shipped', updatedAt: 1700000000500, source: 'manual' }
      }
    }
  });
  try {
    const mergedBootMap = JSON.parse(hBoot.localStorage.getItem('ag_session_status_map_v1'));
    assert.equal(mergedBootMap[SID_X]?.status, 'completed', '陈旧 boot 快照绝不可倒退覆盖 localStorage 中较新状态');
    assert.equal(mergedBootMap[SID_Y]?.status, 'in_review', '窗口 A 尚未落盘的新条目必须保留在共享 localStorage');
    assert.equal(mergedBootMap[SID_OLD]?.status, 'shipped', '磁盘独有的历史条目应无损合并');
  } finally {
    hBoot.api.dispose();
  }

  const hNoopBoot = createRendererPersistenceSandbox({
    initialLocalStorage: {
      ag_session_status_map_v1: JSON.stringify({
        [SID_X]: { status: 'completed', updatedAt: 1700000002000, source: 'auto', reason: 'completed' }
      })
    },
    bootSettings: {
      ok: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {
        [SID_X]: { status: 'in_progress', updatedAt: 1700000001000, source: 'auto', reason: 'running' }
      }
    }
  });
  try {
    assert.equal(hNoopBoot.getStatusMapStorageSetCount(), 0, '合并结果与现有 localStorage 一致时不得无谓回写触发跨窗口 storage 广播');
  } finally {
    hNoopBoot.api.dispose();
  }

  let releaseInFlight = null;
  const hActive = createRendererPersistenceSandbox({
    bootSettings: { ok: true, sessionStatusMapPersisted: true, sessionStatusMap: {} },
    getSettingsImpl: async () => ({ ok: true, sessionStatusMapPersisted: true, sessionStatusMap: {} }),
    saveSettingsImpl: async () => new Promise((resolve) => {
      releaseInFlight = () => resolve({ ok: true, sessionStatusOnly: true });
    })
  });
  try {
    await new Promise((r) => setTimeout(r, 30));
    hActive.api.writeSessionStatusForTest(SID_INFLIGHT, 'completed', { source: 'auto', reason: 'completed' });
    const flightP = hActive.api.flushPendingSessionStatusPatchForTest();
    assert.equal(hActive.api.getSessionStatusPatchStateForTest().inFlight, true);

    hActive.api.writeSessionStatusForTest(SID_PENDING, 'paused', { source: 'auto', reason: 'paused_resume' });
    const setCountBeforeSync = hActive.getStatusMapStorageSetCount();

    hActive.localStorage._m.set('ag_session_status_map_v1', JSON.stringify({
      [SID_OTHER]: { status: 'todo', updatedAt: Date.now(), source: 'manual' }
    }));
    hActive.sandbox.dispatchEvent({ type: 'storage', key: 'ag_session_status_map_v1' });

    const synced = hActive.api.readSessionStatusMapForTest();
    assert.equal(synced[SID_OTHER]?.status, 'todo');
    assert.equal(synced[SID_INFLIGHT]?.status, 'completed', 'storage 同步不得抹掉当前窗口飞行中尚未确认落盘的状态');
    assert.equal(synced[SID_PENDING]?.status, 'paused', 'storage 同步不得抹掉当前窗口 pendingSessionStatusPatch 中未落盘状态');
    assert.equal(hActive.getStatusMapStorageSetCount(), setCountBeforeSync, 'storage 同步不得反向写入 localStorage 引发跨窗口乒乓循环');

    releaseInFlight();
    await flightP;
  } finally {
    hActive.api.dispose();
  }
});

test('9. [Security & Key Hygiene] 原型污染/控制字符/default 键拦截、removeTimestamps 上限 1000 且全链路封堵客户端路径覆盖', async () => {
  const trustedDir = makeTmpDir('ag-auto-status-trusted-');
  const evilDir = makeTmpDir('ag-auto-status-evil-');
  const prevAgDir = process.env.AG_DIR;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  try {
    const SID_VALID = 'f3111111-1111-4111-8111-111111111111';
    const badKeys = [
      '__proto__',
      'constructor',
      'prototype',
      'toString',
      'valueOf',
      'hasOwnProperty',
      'default',
      'DEFAULT',
      ' Default ',
      'bad\x00id',
      'bad\nid',
      '\t' + SID_VALID,
      'bad\x1fid',
      'bad\x7fid',
      'x'.repeat(161)
    ];
    for (const k of badKeys) {
      assert.equal(collector.normalizeSessionStatusKey(k), '', `非法键必须被拒绝: ${JSON.stringify(k)}`);
    }

    const pollutedInput = Object.create(null);
    pollutedInput['__proto__'] = { status: 'completed', updatedAt: 1700000000000, source: 'manual', polluted: true };
    pollutedInput.constructor = { status: 'completed', updatedAt: 1700000000000, source: 'manual' };
    pollutedInput.prototype = { status: 'completed', updatedAt: 1700000000000, source: 'manual' };
    pollutedInput.default = { status: 'completed', updatedAt: 1700000000000, source: 'manual' };
    pollutedInput['ctrl\nid'] = { status: 'completed', updatedAt: 1700000000000, source: 'manual' };
    pollutedInput[SID_VALID] = { status: 'completed', updatedAt: 1700000001000, source: 'auto', reason: 'completed' };

    const cleanMap = collector.sanitizeSessionStatusMap(pollutedInput);
    assert.deepEqual(Object.keys(cleanMap), [SID_VALID]);
    assert.equal(({}).polluted, undefined);

    const hugeRemoveTs = Object.create(null);
    hugeRemoveTs['__proto__'] = 9999999999999;
    hugeRemoveTs.default = 9999999999999;
    hugeRemoveTs['bad\x00key'] = 9999999999999;
    for (let i = 1; i <= 1250; i += 1) {
      hugeRemoveTs[`sess-${String(i).padStart(4, '0')}`] = 1700000000000 + i;
    }
    const cleanPatch = collector.sanitizeSessionStatusPatch({ removeTimestamps: hugeRemoveTs });
    assert.equal(Object.getPrototypeOf(cleanPatch.removeTimestamps), null, 'removeTimestamps 必须使用 null 原型对象');
    assert.equal(cleanPatch.remove.length, 1000, 'removeTimestamps 条数必须封顶 1000');
    assert.equal(cleanPatch.removeTimestamps['sess-0001'], undefined, '超限时应淘汰最旧的 remove 记录');
    assert.equal(cleanPatch.removeTimestamps['sess-1250'], 1700000001250, '超限时应保留最新的 remove 记录');
    assert.equal(cleanPatch.removeTimestamps['__proto__'], undefined);
    assert.equal(cleanPatch.removeTimestamps.default, undefined);

    const hKey = createRendererPersistenceSandbox({
      bootSettings: { ok: true, sessionStatusMapPersisted: true, sessionStatusMap: {} }
    });
    try {
      for (const k of badKeys) {
        hKey.api.writeSessionStatusForTest(k, 'completed', { source: 'manual', persist: false });
      }
      assert.deepEqual(Object.keys(hKey.api.readSessionStatusMapForTest()), [], '渲染端不得写入任何保留键/控制字符/default 会话状态');
    } finally {
      hKey.api.dispose();
    }

    process.env.AG_DIR = trustedDir;
    process.env.AG_METER_STATE_DIR = trustedDir;
    const evilFile = path.join(evilDir, 'pwn.json');
    const maliciousPayload = {
      settingsPath: evilFile,
      targetDir: evilDir,
      agDir: evilDir,
      stateDir: evilDir,
      sessionStatusPatch: {
        upsert: {
          [SID_VALID]: { status: 'completed', updatedAt: 1700000005000, source: 'auto', reason: 'completed' }
        }
      }
    };

    const colSyncRes = collector.savePluginSettings(maliciousPayload);
    assert.equal(colSyncRes.ok, true);
    assert.equal(fs.readdirSync(evilDir).length, 0, 'collector.savePluginSettings 绝不可采信 payload 中的路径覆盖');

    const colAsyncRes = await collector.savePluginSettingsAsync(maliciousPayload);
    assert.equal(colAsyncRes.ok, true);
    assert.equal(fs.readdirSync(evilDir).length, 0, 'collector.savePluginSettingsAsync 绝不可采信 payload 中的路径覆盖');

    let seenByLiveHostSave = null;
    const secret = 'f3-live-secret';
    const origin = 'http://127.0.0.1:45199';
    const liveHandler = liveHost.createLiveRequestHandler({
      api: { origin, origins: [origin] },
      secret,
      _savePluginSettings: async (req) => {
        seenByLiveHostSave = req;
        return await collector.savePluginSettingsAsync(req, { agDir: trustedDir });
      }
    });
    const srv = http.createServer(liveHandler);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    try {
      const port = srv.address().port;
      const bodyStr = JSON.stringify(maliciousPayload);
      const resp = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: '/save-settings',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(bodyStr),
            'Origin': origin,
            'X-AG-Context-Token': secret
          }
        }, (res) => {
          let raw = '';
          res.on('data', (c) => { raw += c; });
          res.on('end', () => resolve({ statusCode: res.statusCode, json: JSON.parse(raw || '{}') }));
        });
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
      });
      assert.equal(resp.statusCode, 200);
      assert.equal(resp.json.ok, true);
      assert.equal(seenByLiveHostSave.settingsPath, undefined, 'live-host /save-settings 必须剥离客户端 settingsPath');
      assert.equal(seenByLiveHostSave.targetDir, undefined, 'live-host /save-settings 必须剥离客户端 targetDir');
      assert.equal(seenByLiveHostSave.agDir, undefined, 'live-host /save-settings 必须剥离客户端 agDir');
      assert.equal(seenByLiveHostSave.stateDir, undefined, 'live-host /save-settings 必须剥离客户端 stateDir');
      assert.equal(fs.readdirSync(evilDir).length, 0);
    } finally {
      liveHandler.dispose();
      await new Promise((r) => srv.close(r));
    }

    const fakeIpc = {
      _handlers: new Map(),
      handle(ch, fn) { this._handlers.set(ch, fn); },
      removeHandler(ch) { this._handlers.delete(ch); }
    };
    meterMain.registerMeterIpcHandlers(fakeIpc, { configSyncOptions: { stateDir: trustedDir } });
    try {
      const saveHandler = fakeIpc._handlers.get('context-meter:save-settings');
      const mainFrame = { url: 'http://127.0.0.1:45199/', parent: null };
      const ipcOut = await saveHandler(
        {
          senderFrame: mainFrame,
          sender: { mainFrame, getURL: () => mainFrame.url }
        },
        maliciousPayload
      );
      assert.equal(ipcOut.ok, true);
      assert.equal(fs.readdirSync(evilDir).length, 0, 'IPC context-meter:save-settings 绝不可写入客户端指定的任意目录');
      assert.equal(collector.loadSessionStatusStore(trustedDir).map[SID_VALID]?.status, 'completed');
    } finally {
      meterMain.unregisterMeterIpcHandlers(fakeIpc);
      configSync.cancelPendingAutoSync(trustedDir);
    }
  } finally {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(trustedDir, { recursive: true, force: true });
    fs.rmSync(evilDir, { recursive: true, force: true });
  }
});

test('10. [Single-Flight] sessionStatusPatch 刷新严格 single-flight 串行化，重入不并发双发且飞行期新增修改完成后自动续刷', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f4-');
  try {
    const SID_1 = 'f4111111-1111-4111-8111-111111111111';
    const SID_2 = 'f4222222-2222-4222-8222-222222222222';
    assert.equal(collector.savePluginSettings({ panelLanguage: 'zh-CN', autoSessionStatusEnabled: true }, { agDir: tmpDir }).ok, true);

    let activeCount = 0;
    let maxConcurrent = 0;
    let totalCalls = 0;
    let releaseFirst = null;
    const h = createRendererPersistenceSandbox({
      bootSettings: collector.getPluginSettings({ agDir: tmpDir }),
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => {
        totalCalls += 1;
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        try {
          if (totalCalls === 1) {
            await new Promise((resolve) => { releaseFirst = resolve; });
          }
          return await collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
        } finally {
          activeCount -= 1;
        }
      }
    });

    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_1, 'completed', { source: 'auto', reason: 'completed' });
      const p1 = h.api.flushPendingSessionStatusPatchForTest();
      const p2 = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(p2, p1, '飞行中重入必须复用同一 single-flight Promise');
      assert.equal(totalCalls, 1);

      h.api.writeSessionStatusForTest(SID_2, 'blocked', { source: 'auto', reason: 'error_blocked' });
      const p3 = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(p3, p1);
      assert.equal(totalCalls, 1, '飞行中产生新写入且重入不得发起第二路并发写盘');
      assert.equal(maxConcurrent, 1);

      releaseFirst();
      await p1;
      await h.flushTimersByDelay((t) => t.delayMs === 160);

      assert.equal(maxConcurrent, 1, '全程并发度必须严格为 1');
      assert.equal(totalCalls, 2);
      const disk = collector.loadSessionStatusStore(tmpDir);
      assert.equal(disk.map[SID_1]?.status, 'completed');
      assert.equal(disk.map[SID_2]?.status, 'blocked');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('11. [I/O & Redaction] 异步无阻塞读盘、纯 patch 响应零路径与零全量 UUID 泄露、skipped 与瞬态 in_progress 不误清缓存且不触发云同步', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f5f8-');
  const syncFolder = makeTmpDir('ag-auto-status-f5-sync-');
  try {
    const SID_HIST = 'f5000000-0000-4000-8000-000000000001';
    const SID_RUN = 'f5111111-1111-4111-8111-111111111111';
    const SID_DONE = 'f5222222-2222-4222-8222-222222222222';

    assert.equal(collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true,
      sessionStatusMap: {
        [SID_HIST]: { status: 'shipped', updatedAt: 1700000000000, source: 'manual' }
      }
    }, { agDir: tmpDir }).ok, true);

    let asyncReads = 0;
    let syncReads = 0;
    const asyncOnlyFs = {
      readFileSync() {
        syncReads += 1;
        throw new Error('sync_read_forbidden_in_async_path');
      },
      promises: {
        readFile: async (...args) => {
          asyncReads += 1;
          return await fs.promises.readFile(...args);
        },
        mkdir: (...args) => fs.promises.mkdir(...args),
        writeFile: (...args) => fs.promises.writeFile(...args),
        rename: (...args) => fs.promises.rename(...args),
        unlink: (...args) => fs.promises.unlink(...args),
        stat: (...args) => fs.promises.stat(...args),
        open: (...args) => fs.promises.open(...args)
      }
    };
    const mAsync = await collector.mergeSessionStatusStoreAsync({
      upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000001000, source: 'auto', reason: 'running' } }
    }, tmpDir, { fs: asyncOnlyFs });
    assert.equal(mAsync.ok, true);
    assert.equal(syncReads, 0, 'mergeSessionStatusStoreAsync 严禁调用同步 readFileSync');
    assert.ok(asyncReads >= 1);

    const sAsync = await collector.saveSessionStatusStoreAsync(
      { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000001100, source: 'auto', reason: 'running' } },
      tmpDir,
      { fs: asyncOnlyFs, mergeWithDisk: true }
    );
    assert.equal(sAsync.ok, true);
    assert.equal(syncReads, 0, 'saveSessionStatusStoreAsync(mergeWithDisk) 严禁调用同步 readFileSync');

    const syncPatchRes = collector.savePluginSettings({
      sessionStatusPatch: {
        upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000001200, source: 'auto', reason: 'running' } }
      }
    }, { agDir: tmpDir });
    const asyncPatchRes = await collector.savePluginSettingsAsync({
      sessionStatusPatch: {
        upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000001300, source: 'auto', reason: 'running' } }
      }
    }, { agDir: tmpDir });
    for (const r of [syncPatchRes, asyncPatchRes]) {
      assert.equal(r.ok, true);
      assert.equal(r.sessionStatusOnly, true);
      assert.equal(r.syncRelevant, false, '纯瞬态 auto in_progress 不应标记为需要触发云同步');
      assert.equal('path' in r, false, '纯 patch 响应不得泄露本机绝对路径');
      assert.equal('sessionStatusMap' in r, false, '纯 patch 响应不得回传全量 sessionStatusMap');
      assert.equal(JSON.stringify(r).includes(SID_HIST), false, '响应中不得泄露未改动的历史会话 UUID');
      assert.equal(JSON.stringify(r).includes(path.basename(tmpDir)), false, '响应中不得包含本机目录片段');
    }

    const settingsPath = collector.getCustomPlanPath(tmpDir);
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: true,
      folderPath: syncFolder
    }, { stateDir: tmpDir, settingsPath });

    let scanCalls = 0;
    let settingsCalls = 0;
    let liveAutoSyncTriggers = 0;
    const origNotifyAutoSync = configSync.notifyConfigChangedForAutoSync;
    configSync.notifyConfigChangedForAutoSync = (...args) => {
      liveAutoSyncTriggers += 1;
      return origNotifyAutoSync(...args);
    };
    const prevAgDir = process.env.AG_DIR;
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_DIR = tmpDir;
    process.env.AG_METER_STATE_DIR = tmpDir;
    const secret = 'f5-live-secret';
    const origin = 'http://127.0.0.1:45198';
    const handler = liveHost.createLiveRequestHandler({
      api: { origin, origins: [origin] },
      secret,
      readCacheTtlMs: 5000,
      _configSyncStateDir: tmpDir,
      _collect: async () => { scanCalls += 1; return { scanSeq: scanCalls }; },
      _getPluginSettings: () => { settingsCalls += 1; return collector.getPluginSettings({ agDir: tmpDir }); },
      _savePluginSettings: (req) => collector.savePluginSettingsAsync(req, { agDir: tmpDir })
    });
    const srv = http.createServer(handler);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const post = (route, body) => new Promise((resolve, reject) => {
      const port = srv.address().port;
      const bodyStr = JSON.stringify(body || {});
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: route,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
          'Origin': origin,
          'X-AG-Context-Token': secret
        }
      }, (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => resolve(JSON.parse(raw || '{}')));
      });
      req.on('error', reject);
      req.write(bodyStr);
      req.end();
    });

    try {
      await post('/scan', { id: 'c1' });
      const settingsBeforeWarm = settingsCalls;
      await post('/get-settings', {});
      assert.equal(scanCalls, 1);
      assert.equal(settingsCalls - settingsBeforeWarm, 1);
      const settingsAfterWarm = settingsCalls;

      const skippedRes = await post('/save-settings', {
        sessionStatusPatch: {
          upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000000100, source: 'auto', reason: 'running' } }
        }
      });
      assert.equal(skippedRes.ok, true);
      assert.equal(skippedRes.skipped, true);
      await post('/scan', { id: 'c1' });
      await post('/get-settings', {});
      assert.equal(scanCalls, 1, 'skipped patch 绝不可失效 /scan 热缓存');
      assert.equal(settingsCalls, settingsAfterWarm, 'skipped patch 绝不可失效 /get-settings 热缓存');
      assert.equal(liveAutoSyncTriggers, 0, 'skipped patch 绝不可触发云同步');

      const transientRes = await post('/save-settings', {
        sessionStatusPatch: {
          upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000009000, source: 'auto', reason: 'running' } }
        }
      });
      assert.equal(transientRes.ok, true);
      assert.equal(transientRes.skipped, false);
      assert.equal(transientRes.syncRelevant, false);
      await post('/scan', { id: 'c1' });
      const gsAfterTransient = await post('/get-settings', {});
      assert.equal(scanCalls, 1, '纯 sessionStatusPatch 仅需失效 /get-settings，不应误杀 /scan 缓存');
      assert.equal(settingsCalls, settingsAfterWarm + 1);
      assert.equal(gsAfterTransient.sessionStatusMap?.[SID_RUN]?.updatedAt, 1700000009000);
      assert.equal(liveAutoSyncTriggers, 0, '瞬态 auto in_progress 写入不得触发全量加密云备份推送');

      const terminalRes = await post('/save-settings', {
        sessionStatusPatch: {
          upsert: { [SID_DONE]: { status: 'completed', updatedAt: 1700000009500, source: 'auto', reason: 'completed' } }
        }
      });
      assert.equal(terminalRes.ok, true);
      assert.equal(terminalRes.syncRelevant, true);
      assert.equal(liveAutoSyncTriggers, 1, '自动终态 completed 写入应正常触发云同步');

      configSync.cancelPendingAutoSync(tmpDir);
      let ipcSyncCompleteCount = 0;
      const fakeIpc = {
        _handlers: new Map(),
        handle(ch, fn) { this._handlers.set(ch, fn); },
        removeHandler(ch) { this._handlers.delete(ch); }
      };
      meterMain.registerMeterIpcHandlers(fakeIpc, {
        configSyncOptions: {
          stateDir: tmpDir,
          settingsPath,
          debounceMs: 20,
          onComplete: () => { ipcSyncCompleteCount += 1; }
        }
      });
      try {
        const saveHandler = fakeIpc._handlers.get('context-meter:save-settings');
        const mainFrame = { url: 'http://127.0.0.1:45198/', parent: null };
        const senderEv = { senderFrame: mainFrame, sender: { mainFrame, getURL: () => mainFrame.url } };
        const triggersBeforeIpc = liveAutoSyncTriggers;
        const ipcTransient = await saveHandler(senderEv, {
          sessionStatusPatch: {
            upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000010000, source: 'auto', reason: 'running' } }
          }
        });
        assert.equal(ipcTransient.ok, true);
        assert.equal(ipcTransient.syncRelevant, false);
        assert.equal(liveAutoSyncTriggers, triggersBeforeIpc, 'IPC 瞬态 auto in_progress 不得触发云同步');

        const ipcDone = await saveHandler(senderEv, {
          sessionStatusPatch: {
            upsert: { [SID_DONE]: { status: 'completed', updatedAt: 1700000010500, source: 'auto', reason: 'completed' } }
          }
        });
        assert.equal(ipcDone.ok, true);
        assert.equal(ipcDone.syncRelevant, true);
        assert.equal(liveAutoSyncTriggers, triggersBeforeIpc + 1, 'IPC 自动终态应正常触发云同步');
        await new Promise((r) => setTimeout(r, 80));
        assert.ok(ipcSyncCompleteCount >= 1, 'IPC 触发的云同步应实际写出备份包');
      } finally {
        meterMain.unregisterMeterIpcHandlers(fakeIpc);
      }
    } finally {
      configSync.notifyConfigChangedForAutoSync = origNotifyAutoSync;
      configSync.cancelPendingAutoSync(tmpDir);
      handler.dispose();
      await new Promise((r) => srv.close(r));
      if (prevAgDir === undefined) delete process.env.AG_DIR;
      else process.env.AG_DIR = prevAgDir;
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(syncFolder, { recursive: true, force: true });
  }
});

test('12. [Hydration Grace] 重启后启动水合宽限期内不提前误结算 in_progress / awaiting_user_action / paused_resume，宽限期满后正常结算', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f6-');
  try {
    const SID_BG_RUN = 'f6111111-1111-4111-8111-111111111111';
    const SID_AWAIT = 'f6222222-2222-4222-8222-222222222222';
    const SID_PAUSE = 'f6333333-3333-4333-8333-333333333333';
    const bootNow = 1798300000000;

    assert.equal(collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      autoSessionStatusEnabled: true,
      sessionStatusMap: {
        [SID_BG_RUN]: { status: 'in_progress', updatedAt: bootNow - 30000, source: 'auto', reason: 'running' },
        [SID_AWAIT]: { status: 'in_review', updatedAt: bootNow - 20000, source: 'auto', reason: 'awaiting_user_action' },
        [SID_PAUSE]: { status: 'paused', updatedAt: bootNow - 20000, source: 'auto', reason: 'paused_resume' }
      }
    }, { agDir: tmpDir }).ok, true);

    const h = createRendererPersistenceSandbox({
      virtualNowMs: bootNow,
      initialPathname: `/c/${SID_AWAIT}`,
      activeConversationPaneSid: SID_AWAIT,
      bootSettings: collector.getPluginSettings({ agDir: tmpDir }),
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => collector.savePluginSettingsAsync(payload, { agDir: tmpDir })
    });

    try {
      h.advanceNow(50);
      await new Promise((r) => setTimeout(r, 35));
      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);

      const earlyMap = h.api.readSessionStatusMapForTest();
      assert.equal(earlyMap[SID_BG_RUN]?.status, 'in_progress', '宿主 Redux 未水合的启动宽限期内，不得提前把运行中会话误结算');
      assert.equal(earlyMap[SID_AWAIT]?.status, 'in_review', '启动宽限期内，审批按钮未水合前不得提前把 awaiting_user_action 降级为 completed');
      assert.equal(earlyMap[SID_AWAIT]?.reason, 'awaiting_user_action');
      assert.equal(earlyMap[SID_PAUSE]?.status, 'paused', '启动宽限期内，续跑按钮未水合前不得提前把 paused_resume 降级为 completed');
      assert.equal(earlyMap[SID_PAUSE]?.reason, 'paused_resume');
      assert.equal(h.api.getSessionStatusPatchStateForTest().startupReconcileScheduled, true, '宽限期跳过结算后必须自动安排宽限期满后的补巡检');

      h.advanceNow(3700);
      await h.flushTimersByDelay((t) => t.delayMs >= 3000 && t.delayMs <= 4000);

      const settledMap = h.api.readSessionStatusMapForTest();
      assert.equal(settledMap[SID_BG_RUN]?.status, 'in_review', '宽限期满后确实不再运行的后台会话应正常结转为待确认(后台未读)');
      assert.equal(settledMap[SID_BG_RUN]?.reason, 'bg_completed_unread');
      assert.equal(settledMap[SID_AWAIT]?.status, 'completed', '宽限期满后当前已对齐且无审批按钮的会话应正常结转为 completed');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('13. [Unload & Quit Drain] 卸载刷盘通过 HTTP keepalive:true 派发，且主进程 before-quit 优雅排空在飞写入后再退出', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f7-');
  try {
    const SID_KEEPALIVE = 'f7111111-1111-4111-8111-111111111111';
    const SID_NORMAL = 'f7222222-2222-4222-8222-222222222222';
    const SID_DRAIN = 'f7333333-3333-4333-8333-333333333333';

    const fetchCalls = [];
    const h = createRendererPersistenceSandbox({
      bootSettings: { ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} },
      liveBridge: { port: 45999, token: 'f7-token', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        fetchCalls.push({ url: String(url), opts: { ...(opts || {}) } });
        if (String(url).endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
      }
    });

    try {
      await new Promise((r) => setTimeout(r, 35));
      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);

      h.api.writeSessionStatusForTest(SID_NORMAL, 'completed', { source: 'auto', reason: 'completed' });
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      const normalSaveCall = fetchCalls.find((c) => c.url.endsWith('/save-settings') && c.opts.body?.includes(SID_NORMAL));
      assert.ok(normalSaveCall);
      assert.notEqual(normalSaveCall.opts.keepalive, true);

      h.api.writeSessionStatusForTest(SID_KEEPALIVE, 'paused', { source: 'auto', reason: 'paused_resume' });
      h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('beforeunload'));
      const unloadSaveCalls = fetchCalls.filter((c) => c.url.endsWith('/save-settings') && c.opts.body?.includes(SID_KEEPALIVE));
      assert.equal(unloadSaveCalls.length, 1, 'beforeunload 必须同步通过 Live HTTP 派发 /save-settings');
      assert.equal(unloadSaveCalls[0].opts.keepalive, true, '卸载刷盘必须启用 fetch keepalive: true');
      h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('pagehide'));
      const unloadSaveCallsAfterPagehide = fetchCalls.filter((c) => c.url.endsWith('/save-settings') && c.opts.body?.includes(SID_KEEPALIVE));
      assert.equal(unloadSaveCallsAfterPagehide.length, 1, 'beforeunload 后紧跟 pagehide 不应重复发送 keepalive 请求');
    } finally {
      h.api.dispose();
    }

    meterMain.resetQuitSettingsDrainStateForTest();
    let releaseSlowWrite = null;
    const slowWriteFs = {
      promises: {
        readFile: (...args) => fs.promises.readFile(...args),
        mkdir: (...args) => fs.promises.mkdir(...args),
        writeFile: async (...args) => {
          await new Promise((resolve) => { releaseSlowWrite = resolve; });
          return await fs.promises.writeFile(...args);
        },
        rename: (...args) => fs.promises.rename(...args),
        unlink: (...args) => fs.promises.unlink(...args),
        stat: (...args) => fs.promises.stat(...args),
        open: (...args) => fs.promises.open(...args)
      }
    };
    const inFlightWrite = collector.mergeSessionStatusStoreAsync({
      upsert: { [SID_DRAIN]: { status: 'completed', updatedAt: 1700000099000, source: 'auto', reason: 'completed' } }
    }, tmpDir, { fs: slowWriteFs });

    const deadline = Date.now() + 1000;
    while (!releaseSlowWrite && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(typeof releaseSlowWrite, 'function');
    assert.ok(collector.getPendingSettingsWriteCount() >= 1);

    let prevented = false;
    let quitCalled = 0;
    const fakeEvent = { preventDefault() { prevented = true; } };
    const fakeApp = { quit() { quitCalled += 1; } };

    const intercepted = meterMain.maybeDrainPendingSettingsWritesOnQuit(fakeEvent, fakeApp, { timeoutMs: 1000 });
    assert.equal(intercepted, true, '存在在飞写入时 before-quit 必须拦下退出以排空落盘');
    assert.equal(prevented, true);
    assert.equal(quitCalled, 0, '在飞写入尚未结束前不可提前退出');

    releaseSlowWrite();
    const writeRes = await inFlightWrite;
    assert.equal(writeRes.ok, true);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(quitCalled, 1, '在飞写入排空后必须自动重新调用 app.quit()');
    assert.equal(collector.getPendingSettingsWriteCount(), 0);
    assert.equal(collector.loadSessionStatusStore(tmpDir).map[SID_DRAIN]?.status, 'completed');

    let idlePrevented = false;
    const idleIntercepted = meterMain.maybeDrainPendingSettingsWritesOnQuit(
      { preventDefault() { idlePrevented = true; } },
      fakeApp
    );
    assert.equal(idleIntercepted, false);
    assert.equal(idlePrevented, false);
    meterMain.resetQuitSettingsDrainStateForTest();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. [Cloud Sync Hygiene] 云配置同步 mergeSessionStatusForSync 严格字段白名单清洗（无论本机文件是否存在）', async () => {
  const stateEmpty = makeTmpDir('ag-sync-f9-empty-');
  const stateExisting = makeTmpDir('ag-sync-f9-existing-');
  const syncFolder = makeTmpDir('ag-sync-f9-folder-');
  try {
    const SID_GOOD_AUTO = 'f9111111-1111-4111-8111-111111111111';
    const SID_GOOD_MAN = 'f9222222-2222-4222-8222-222222222222';
    const SID_BAD_STATUS = 'f9333333-3333-4333-8333-333333333333';
    const SID_LOCAL_KEEP = 'f9444444-4444-4444-8444-444444444444';

    const dirtyEntries = Object.create(null);
    dirtyEntries[SID_GOOD_AUTO] = {
      status: 'in_review',
      updatedAt: 1798207001000,
      source: 'auto',
      reason: 'bg_completed_unread',
      evilExtra: 'should_be_stripped',
      nested: { x: 1 }
    };
    dirtyEntries[SID_GOOD_MAN] = {
      status: 'todo',
      updatedAt: 1798207002000,
      source: 'manual',
      reason: 'bg_completed_unread',
      injectedProp: true
    };
    dirtyEntries[SID_BAD_STATUS] = {
      status: 'hacked_status',
      updatedAt: 1798207003000,
      source: 'auto',
      reason: 'completed'
    };
    dirtyEntries['__proto__'] = { status: 'completed', updatedAt: 1798207004000, source: 'manual' };
    dirtyEntries.default = { status: 'completed', updatedAt: 1798207004000, source: 'manual' };
    dirtyEntries['bad\nkey'] = { status: 'completed', updatedAt: 1798207004000, source: 'manual' };

    const remoteBundle = {
      schema: configSync.CONFIG_BACKUP_SCHEMA,
      version: 1,
      exportedAt: '2026-12-25T09:00:00.000Z',
      appVersion: '1.1.68',
      platform: process.platform,
      includesCredentials: false,
      sections: ['userMetadata'],
      data: {
        userMetadata: {
          sessionStatus: {
            version: '1.0.0',
            updatedAt: '2026-12-25T09:00:00.000Z',
            maliciousTopKey: { pwn: 1 },
            entries: dirtyEntries
          }
        }
      }
    };
    fs.writeFileSync(path.join(syncFolder, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(remoteBundle, null, 2));

    const emptySettingsPath = path.join(stateEmpty, 'custom_plan_v1.json');
    configSync.saveSyncSettings({ provider: 'folder', enabled: true, folderPath: syncFolder }, { stateDir: stateEmpty, settingsPath: emptySettingsPath });
    const pullEmpty = await configSync.runConfigSync({ action: 'pull' }, { stateDir: stateEmpty, settingsPath: emptySettingsPath });
    assert.equal(pullEmpty.ok, true);

    const writtenEmptyRaw = JSON.parse(fs.readFileSync(path.join(stateEmpty, 'session_status_v1.json'), 'utf8'));
    assert.deepEqual(Object.keys(writtenEmptyRaw).sort(), ['entries', 'updatedAt', 'version'], '空本机首次拉取也必须剥离外层多余字段');
    assert.deepEqual(Object.keys(writtenEmptyRaw.entries).sort(), [SID_GOOD_AUTO, SID_GOOD_MAN].sort(), '非法状态与非法键必须被彻底过滤');
    assert.deepEqual(writtenEmptyRaw.entries[SID_GOOD_AUTO], {
      status: 'in_review',
      updatedAt: 1798207001000,
      source: 'auto',
      reason: 'bg_completed_unread'
    });
    assert.deepEqual(writtenEmptyRaw.entries[SID_GOOD_MAN], {
      status: 'todo',
      updatedAt: 1798207002000,
      source: 'manual'
    });

    const existSettingsPath = path.join(stateExisting, 'custom_plan_v1.json');
    fs.writeFileSync(path.join(stateExisting, 'session_status_v1.json'), JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-25T10:00:00.000Z',
      entries: {
        [SID_LOCAL_KEEP]: { status: 'completed', updatedAt: 1798207009000, source: 'auto', reason: 'completed', legacyNoise: 'strip_me' }
      }
    }, null, 2));
    configSync.saveSyncSettings({ provider: 'folder', enabled: true, folderPath: syncFolder }, { stateDir: stateExisting, settingsPath: existSettingsPath });
    const pullExist = await configSync.runConfigSync({ action: 'pull' }, { stateDir: stateExisting, settingsPath: existSettingsPath });
    assert.equal(pullExist.ok, true);

    const writtenExistRaw = JSON.parse(fs.readFileSync(path.join(stateExisting, 'session_status_v1.json'), 'utf8'));
    assert.deepEqual(Object.keys(writtenExistRaw).sort(), ['entries', 'updatedAt', 'version']);
    assert.deepEqual(writtenExistRaw.entries[SID_LOCAL_KEEP], {
      status: 'completed',
      updatedAt: 1798207009000,
      source: 'auto',
      reason: 'completed'
    });
    assert.equal(writtenExistRaw.entries[SID_GOOD_AUTO]?.evilExtra, undefined);
    assert.equal(writtenExistRaw.entries[SID_GOOD_MAN]?.reason, undefined);
    assert.equal(writtenExistRaw.entries[SID_BAD_STATUS], undefined);
  } finally {
    fs.rmSync(stateEmpty, { recursive: true, force: true });
    fs.rmSync(stateExisting, { recursive: true, force: true });
    fs.rmSync(syncFolder, { recursive: true, force: true });
  }
});

test('15. [Data-Loss Guard & Error Redaction] 瞬态读错/损坏文件绝不以空基线抹平历史状态，且失败错误消息绝不泄露本机绝对路径', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-readerr-');
  try {
    const SID_KEEP = 'e5111111-1111-4111-8111-111111111111';
    const SID_NEW = 'e5222222-2222-4222-8222-222222222222';
    assert.equal(collector.savePluginSettings({
      sessionStatusMap: {
        [SID_KEEP]: { status: 'shipped', updatedAt: 1700000000000, source: 'manual' }
      }
    }, { agDir: tmpDir }).ok, true);

    let readCalls = 0;
    const transientEbusyFs = {
      promises: {
        readFile: async (...args) => {
          readCalls += 1;
          if (readCalls === 1) {
            const err = new Error(`EBUSY: resource busy or locked, open '${path.join(tmpDir, 'session_status_v1.json')}'`);
            err.code = 'EBUSY';
            throw err;
          }
          return await fs.promises.readFile(...args);
        },
        mkdir: (...a) => fs.promises.mkdir(...a),
        writeFile: (...a) => fs.promises.writeFile(...a),
        rename: (...a) => fs.promises.rename(...a),
        unlink: (...a) => fs.promises.unlink(...a),
        stat: (...a) => fs.promises.stat(...a),
        open: (...a) => fs.promises.open(...a)
      }
    };
    const ebusyRes = await collector.savePluginSettingsAsync({
      sessionStatusPatch: {
        upsert: { [SID_NEW]: { status: 'completed', updatedAt: 1700000005000, source: 'auto', reason: 'completed' } }
      }
    }, { agDir: tmpDir, fs: transientEbusyFs });
    assert.equal(ebusyRes.ok, false, '磁盘瞬态 EBUSY 读取失败必须中止增量合并');
    assert.equal(String(ebusyRes.error || '').includes(path.basename(tmpDir)), false, '失败错误消息不得泄露本机绝对路径');
    assert.ok(String(ebusyRes.error || '').includes('EBUSY'), '脱敏错误应保留诊断错误码');
    const afterEbusy = collector.loadSessionStatusStore(tmpDir).map;
    assert.equal(afterEbusy[SID_KEEP]?.status, 'shipped', '读失败中止后原有历史状态必须完好无损');
    assert.equal(afterEbusy[SID_NEW], undefined);

    const failWriteFs = {
      promises: {
        readFile: (...a) => fs.promises.readFile(...a),
        mkdir: (...a) => fs.promises.mkdir(...a),
        writeFile: async (p) => {
          const err = new Error(`EACCES: permission denied, open '${p}'`);
          err.code = 'EACCES';
          throw err;
        },
        rename: (...a) => fs.promises.rename(...a),
        unlink: (...a) => fs.promises.unlink(...a),
        stat: (...a) => fs.promises.stat(...a),
        open: (...a) => fs.promises.open(...a)
      }
    };
    const writeErrRes = await collector.savePluginSettingsAsync({
      sessionStatusPatch: {
        upsert: { [SID_NEW]: { status: 'paused', updatedAt: 1700000006000, source: 'auto', reason: 'paused_resume' } }
      }
    }, { agDir: tmpDir, fs: failWriteFs });
    assert.equal(writeErrRes.ok, false);
    assert.equal(String(writeErrRes.error || '').includes(path.basename(tmpDir)), false, '写盘失败错误不得泄露本机目录路径');

    const storePath = collector.getSessionStatusStorePath(tmpDir);
    fs.writeFileSync(storePath, '{corrupted_json', 'utf8');
    const corruptMergeRes = await collector.mergeSessionStatusStoreAsync({
      upsert: { [SID_NEW]: { status: 'completed', updatedAt: 1700000007000, source: 'auto', reason: 'completed' } }
    }, tmpDir);
    assert.equal(corruptMergeRes.ok, false);
    assert.equal(corruptMergeRes.error, 'session_status_corrupted');
    assert.equal(fs.readFileSync(storePath, 'utf8'), '{corrupted_json', '损坏文件在未修复前不得被增量合并盲目覆盖');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('16. [Backoff & Hidden Guard] 失败退避与隐藏期间新 autoWrite 入队不得重置退避计数或重排 160ms，手动写入可正常触发重试', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f1deep-');
  try {
    const SID_A = 'e6111111-1111-4111-8111-111111111111';
    const SID_B = 'e6222222-2222-4222-8222-222222222222';
    const SID_MAN = 'e6333333-3333-4333-8333-333333333333';
    assert.equal(collector.savePluginSettings({ panelLanguage: 'zh-CN', autoSessionStatusEnabled: true }, { agDir: tmpDir }).ok, true);

    let failWrites = true;
    let attempts = 0;
    const h = createRendererPersistenceSandbox({
      bootSettings: collector.getPluginSettings({ agDir: tmpDir }),
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => {
        attempts += 1;
        if (failWrites) return { ok: false, error: 'EROFS' };
        return collector.savePluginSettingsAsync(payload, { agDir: tmpDir });
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_A, 'completed', { source: 'auto', reason: 'completed' });
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(attempts, 1);
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 1);

      h.doc.hidden = true;
      h.doc.visibilityState = 'hidden';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      h.api.writeSessionStatusForTest(SID_B, 'in_progress', { source: 'auto', reason: 'running' });
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 1, '退避期间新 autoWrite 不可清零 failureCount');
      assert.equal(h.scheduledTimeouts.filter((t) => t.active && t.delayMs === 160).length, 0, '退避隐藏期间新 autoWrite 不可重排 160ms 紧循环');
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingVisibleRetry, true);

      h.doc.hidden = false;
      h.doc.visibilityState = 'visible';
      h.doc.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(attempts, 2);
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 2);
      h.api.writeSessionStatusForTest(SID_B, 'completed', { source: 'auto', reason: 'completed' });
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 2, '可见态退避期间新 autoWrite 不可清零 failureCount');
      assert.equal(h.scheduledTimeouts.filter((t) => t.active && t.delayMs === 160).length, 0, '可见态退避期间新 autoWrite 不可覆盖退避定时器为 160ms');
      assert.equal(h.scheduledTimeouts.filter((t) => t.active && t.delayMs === 3000).length, 1, '原有 3000ms 指数退避定时器必须保持');

      failWrites = false;
      h.api.writeSessionStatusForTest(SID_MAN, 'todo', { source: 'manual' });
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 0);
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      const disk = collector.loadSessionStatusStore(tmpDir).map;
      assert.equal(disk[SID_A]?.status, 'completed');
      assert.equal(disk[SID_B]?.status, 'completed');
      assert.equal(disk[SID_MAN]?.status, 'todo');
    } finally {
      h.api.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('17. [Cross-Window Tombstone] 跨窗口删除墓碑杜绝陈旧 boot 与 10s freshWindow 复活已删除状态，且重新设置后可正常清除墓碑', async () => {
  const SID_DEL = 'e7111111-1111-4111-8111-111111111111';
  const SID_KEEP = 'e7222222-2222-4222-8222-222222222222';
  const nowMs = 1798400000000;

  const sharedLs = {
    ag_session_status_map_v1: JSON.stringify({
      [SID_DEL]: { status: 'completed', updatedAt: nowMs - 2000, source: 'auto', reason: 'completed' },
      [SID_KEEP]: { status: 'shipped', updatedAt: nowMs - 2000, source: 'manual' }
    })
  };
  const hA = createRendererPersistenceSandbox({
    virtualNowMs: nowMs,
    initialLocalStorage: sharedLs,
    bootSettings: {
      ok: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {
        [SID_DEL]: { status: 'completed', updatedAt: nowMs - 2000, source: 'auto', reason: 'completed' },
        [SID_KEEP]: { status: 'shipped', updatedAt: nowMs - 2000, source: 'manual' }
      }
    }
  });
  let lsAfterDelete = null;
  try {
    hA.advanceNow(1000);
    hA.api.clearSessionStatusForTest(SID_DEL, { persist: false });
    assert.equal(hA.api.readSessionStatusMapForTest()[SID_DEL], undefined);
    lsAfterDelete = Object.fromEntries(hA.localStorage._m.entries());
    assert.ok(lsAfterDelete.ag_session_status_tombstones_v1, '删除状态后应记录短期跨窗口墓碑');
  } finally {
    hA.api.dispose();
  }

  const hB = createRendererPersistenceSandbox({
    virtualNowMs: nowMs + 1500,
    initialLocalStorage: lsAfterDelete,
    bootSettings: {
      ok: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {
        [SID_DEL]: { status: 'completed', updatedAt: nowMs - 2000, source: 'auto', reason: 'completed' },
        [SID_KEEP]: { status: 'shipped', updatedAt: nowMs - 2000, source: 'manual' }
      }
    },
    getSettingsImpl: async () => ({
      ok: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {
        [SID_DEL]: { status: 'completed', updatedAt: nowMs - 2000, source: 'auto', reason: 'completed' },
        [SID_KEEP]: { status: 'shipped', updatedAt: nowMs - 2000, source: 'manual' }
      }
    })
  });
  try {
    assert.equal(hB.getStatusMapStorageSetCount(), 0, '第二窗口启动合并后与现有 localStorage 一致，不得无谓写入广播');
    assert.equal(hB.api.readSessionStatusMapForTest()[SID_DEL], undefined, '陈旧 boot 快照绝不可复活窗口 A 刚删除的条目');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(hB.api.readSessionStatusMapForTest()[SID_DEL], undefined, '权威恢复也不得通过旧快照或 10s freshWindow 复活刚删除条目');
    assert.equal(hB.api.readSessionStatusMapForTest()[SID_KEEP]?.status, 'shipped');

    hB.advanceNow(1000);
    hB.api.writeSessionStatusForTest(SID_DEL, 'in_progress', { source: 'auto', reason: 'running', persist: false });
    assert.equal(hB.api.readSessionStatusMapForTest()[SID_DEL]?.status, 'in_progress');
    const tombAfterReset = JSON.parse(hB.localStorage.getItem('ag_session_status_tombstones_v1') || '{}');
    assert.equal(tombAfterReset[SID_DEL], undefined, '更新时间戳的重新写入应清除对应旧墓碑');
  } finally {
    hB.api.dispose();
  }
});

test('18. [Path & Prototype Hardening] collector 入口自清洗、嵌套原型剥离、get-settings 路径阻断与 session-batch 键卫生', async () => {
  const trustedDir = makeTmpDir('ag-auto-status-f3deep-trust-');
  const evilDir = makeTmpDir('ag-auto-status-f3deep-evil-');
  const prevAgDir = process.env.AG_DIR;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  try {
    const SID = 'e8111111-1111-4111-8111-111111111111';
    collector.savePluginSettings({ panelLanguage: 'zh-CN', themeMode: 'dark' }, { agDir: trustedDir });
    collector.savePluginSettings({ panelLanguage: 'en', themeMode: 'light' }, { agDir: evilDir });

    const customPlanPath = collector.getCustomPlanPath(trustedDir);
    const planBefore = fs.readFileSync(customPlanPath, 'utf8');
    const syncDirect = collector.savePluginSettings({
      settingsPath: path.join(evilDir, 'custom_plan_v1.json'),
      sessionStatusPatch: { upsert: { [SID]: { status: 'completed', updatedAt: 1700000001000, source: 'auto', reason: 'completed' } } }
    }, { agDir: trustedDir });
    assert.equal(syncDirect.ok, true);
    assert.equal(syncDirect.sessionStatusOnly, true, '含非法 settingsPath 的纯 patch 调用仍应走 sessionStatusOnly 路径');
    assert.equal('path' in syncDirect, false, '不得因含路径键回退全量写盘并泄露本机 path');
    assert.equal(fs.readFileSync(customPlanPath, 'utf8'), planBefore, '不得无故重写 custom_plan_v1.json');

    const nestedMalicious = JSON.parse('{"settingsPath":"/evil","uiPreferences":{"__proto__":{"polluted":1},"constructor":{"x":1},"themeMode":"dark"}}');
    const stripped = collector.stripClientSettingsPathOverrides(nestedMalicious);
    assert.equal(stripped.settingsPath, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(stripped.uiPreferences, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(stripped.uiPreferences, 'constructor'), false);
    assert.equal(stripped.uiPreferences.themeMode, 'dark');

    process.env.AG_DIR = trustedDir;
    process.env.AG_METER_STATE_DIR = trustedDir;
    const secret = 'f3deep-secret';
    const origin = 'http://127.0.0.1:45197';
    let seenGetReq = null;
    const liveHandler = liveHost.createLiveRequestHandler({
      api: { origin, origins: [origin] },
      secret,
      _getPluginSettings: (req) => {
        seenGetReq = req;
        return collector.getPluginSettings(req);
      }
    });
    const srv = http.createServer(liveHandler);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    try {
      const port = srv.address().port;
      const bodyStr = JSON.stringify({ agDir: evilDir, settingsPath: path.join(evilDir, 'custom_plan_v1.json') });
      const resp = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: '/get-settings',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(bodyStr),
            'Origin': origin,
            'X-AG-Context-Token': secret
          }
        }, (res) => {
          let raw = '';
          res.on('data', (c) => { raw += c; });
          res.on('end', () => resolve(JSON.parse(raw || '{}')));
        });
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
      });
      assert.equal(seenGetReq.agDir, undefined, 'live-host /get-settings 必须剥离客户端 agDir');
      assert.equal(seenGetReq.settingsPath, undefined, 'live-host /get-settings 必须剥离客户端 settingsPath');
      assert.equal(resp.panelLanguage, 'zh-CN', 'live-host /get-settings 绝不可读到 evilDir 的配置');
    } finally {
      liveHandler.dispose();
      await new Promise((r) => srv.close(r));
    }

    const fakeIpc = {
      _handlers: new Map(),
      handle(ch, fn) { this._handlers.set(ch, fn); },
      removeHandler(ch) { this._handlers.delete(ch); }
    };
    meterMain.registerMeterIpcHandlers(fakeIpc, { configSyncOptions: { stateDir: trustedDir } });
    try {
      const getHandler = fakeIpc._handlers.get('context-meter:get-settings');
      const mainFrame = { url: 'http://127.0.0.1:45197/', parent: null };
      const ipcRead = await getHandler(
        { senderFrame: mainFrame, sender: { mainFrame, getURL: () => mainFrame.url } },
        { agDir: evilDir, settingsPath: path.join(evilDir, 'custom_plan_v1.json') }
      );
      assert.equal(ipcRead.panelLanguage, 'zh-CN', 'IPC context-meter:get-settings 绝不可读取客户端指定的 evilDir');
    } finally {
      meterMain.unregisterMeterIpcHandlers(fakeIpc);
    }

    for (const bad of ['__proto__', 'constructor', 'prototype', 'toString', 'TOSTRING', 'default', 'DEFAULT', 'bad\nid', 'bad\x00id']) {
      assert.equal(sessionBatch.normalizeSessionStatusStoreKey(bad), '', `session-batch 必须拒绝非法键: ${JSON.stringify(bad)}`);
    }
    assert.equal(collector.normalizeSessionStatusKey('TOSTRING'), '');
  } finally {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(trustedDir, { recursive: true, force: true });
    fs.rmSync(evilDir, { recursive: true, force: true });
  }
});

test('19. [Unload UTF-8 & Quit State Machine] UTF-8 字节上限守卫、卸载合并在飞+待发 keepalive 及主进程退出排空重入/超时状态机', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-f7deep-');
  try {
    const SID_INFLIGHT = 'e9111111-1111-4111-8111-111111111111';
    const SID_PENDING = 'e9222222-2222-4222-8222-222222222222';
    const SID_HUNG = 'e9333333-3333-4333-8333-333333333333';

    const fetchLogUtf8 = [];
    const hUtf8 = createRendererPersistenceSandbox({
      bootSettings: { ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} },
      liveBridge: { port: 45998, token: 'tok-utf8', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        fetchLogUtf8.push({ url: String(url), opts: { ...(opts || {}) } });
        if (String(url).endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      for (let i = 0; i < 200; i += 1) {
        hUtf8.api.writeSessionStatusForTest(`中文超长会话名_${'汉'.repeat(100)}_${i}`, 'completed', { source: 'auto', reason: 'completed' });
      }
      hUtf8.sandbox.dispatchEvent(new hUtf8.sandbox.CustomEvent('beforeunload'));
      const saveCall = fetchLogUtf8.find((c) => c.url.endsWith('/save-settings'));
      assert.ok(saveCall);
      assert.ok(saveCall.opts.body.length < 60 * 1024, '验证测试前提：UTF-16 字符长度低于 60K');
      assert.ok(Buffer.byteLength(saveCall.opts.body, 'utf8') > 64 * 1024, '验证测试前提：UTF-8 字节数超过 64KiB');
      assert.notEqual(saveCall.opts.keepalive, true, 'UTF-8 字节超 60KB 时必须省略 keepalive 防止 Chromium 拒绝请求');
    } finally {
      hUtf8.api.dispose();
    }

    const fetchLogMerge = [];
    let releasePrimary = null;
    const hMerge = createRendererPersistenceSandbox({
      bootSettings: { ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} },
      liveBridge: { port: 45998, token: 'tok-merge', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        fetchLogMerge.push({ url: String(url), opts: { ...(opts || {}) } });
        if (String(url).endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, autoSessionStatusEnabled: true, sessionStatusMapPersisted: true, sessionStatusMap: {} }) };
        }
        if (fetchLogMerge.filter((x) => x.url.endsWith('/save-settings')).length === 1) {
          await new Promise((resolve) => { releasePrimary = resolve; });
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      hMerge.api.writeSessionStatusForTest(SID_INFLIGHT, 'completed', { source: 'auto', reason: 'completed' });
      const primaryP = hMerge.api.flushPendingSessionStatusPatchForTest();
      hMerge.api.writeSessionStatusForTest(SID_PENDING, 'paused', { source: 'auto', reason: 'paused_resume' });
      hMerge.sandbox.dispatchEvent(new hMerge.sandbox.CustomEvent('beforeunload'));
      hMerge.sandbox.dispatchEvent(new hMerge.sandbox.CustomEvent('pagehide'));

      const keepaliveCalls = fetchLogMerge.filter((c) => c.url.endsWith('/save-settings') && c.opts.keepalive === true);
      assert.equal(keepaliveCalls.length, 1, 'beforeunload+pagehide 应合并为一次 keepalive 救援请求且不重发');
      assert.equal(keepaliveCalls[0].opts.body.includes(SID_INFLIGHT), true, '合并救援请求必须包含尚未带 keepalive 的在飞条目');
      assert.equal(keepaliveCalls[0].opts.body.includes(SID_PENDING), true, '合并救援请求必须包含新待发条目');

      releasePrimary?.();
      await primaryP;
    } finally {
      hMerge.api.dispose();
    }

    meterMain.resetQuitSettingsDrainStateForTest();
    let releaseHung = null;
    const hungFs = {
      promises: {
        readFile: (...a) => fs.promises.readFile(...a),
        mkdir: (...a) => fs.promises.mkdir(...a),
        writeFile: async () => new Promise((resolve) => { releaseHung = resolve; }),
        rename: (...a) => fs.promises.rename(...a),
        unlink: (...a) => fs.promises.unlink(...a),
        stat: (...a) => fs.promises.stat(...a),
        open: (...a) => fs.promises.open(...a)
      }
    };
    const hungP = collector.mergeSessionStatusStoreAsync({
      upsert: { [SID_HUNG]: { status: 'blocked', updatedAt: 1700000099000, source: 'auto', reason: 'error_blocked' } }
    }, tmpDir, { fs: hungFs });
    const waitStart = Date.now();
    while (!releaseHung && Date.now() - waitStart < 1000) {
      await new Promise((r) => setTimeout(r, 5));
    }
    let reentryPrevented = false;
    let afterTimeoutPrevented = false;
    let quitInvocations = 0;
    const fakeApp = {
      quit() {
        quitInvocations += 1;
        meterMain.maybeDrainPendingSettingsWritesOnQuit(
          { preventDefault() { afterTimeoutPrevented = true; } },
          fakeApp,
          { timeoutMs: 60 }
        );
      }
    };
    const firstIntercept = meterMain.maybeDrainPendingSettingsWritesOnQuit({ preventDefault() { } }, fakeApp, { timeoutMs: 60 });
    assert.equal(firstIntercept, true);
    const reentryIntercept = meterMain.maybeDrainPendingSettingsWritesOnQuit(
      { preventDefault() { reentryPrevented = true; } },
      fakeApp,
      { timeoutMs: 60 }
    );
    assert.equal(reentryIntercept, true, '排空进行期间重入 quit 事件必须拦截以防腰斩写盘');
    assert.equal(reentryPrevented, true);

    await new Promise((r) => setTimeout(r, 120));
    assert.equal(quitInvocations, 1, '命中超时后只应触发一次 app.quit()');
    assert.equal(afterTimeoutPrevented, false, '命中硬超时后的退出必须立即放行，绝不再二次阻塞');

    releaseHung?.();
    await hungP.catch(() => { });
    meterMain.resetQuitSettingsDrainStateForTest();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('20. [Slow-Start Hydration & Sync Guard] 慢启动锚定宽限期、满期绕过节流与非对象云同步防破坏', async () => {
  const SID_SLOW = 'ea111111-1111-4111-8111-111111111111';
  const bootNow = 1798500000000;
  let hostReady = false;
  const h = createRendererPersistenceSandbox({
    virtualNowMs: bootNow,
    getSettingsImpl: async () => {
      if (!hostReady) throw new Error('ls_starting');
      return {
        ok: true,
        autoSessionStatusEnabled: true,
        autoSessionStatusEnabledExplicit: true,
        sessionStatusMapPersisted: true,
        sessionStatusMap: {
          [SID_SLOW]: { status: 'in_progress', updatedAt: bootNow - 20000, source: 'auto', reason: 'running' }
        }
      };
    },
    saveSettingsImpl: async () => ({ ok: true, sessionStatusOnly: true })
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    h.advanceNow(4000);
    hostReady = true;
    await h.flushTimersByDelay((t) => t.delayMs === 500);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    const graceTimers = h.scheduledTimeouts.filter((t) => t.active && t.delayMs >= 3000 && t.delayMs <= 4000);
    assert.equal(graceTimers.length, 1, '慢启动权威恢复后必须以恢复时刻重锚，提供完整 3500ms 水合宽限期而非 100ms');

    h.advanceNow(3400);
    h.api.reconcileAutoSessionStatusesForTest({ force: false });
    assert.equal(h.api.readSessionStatusMapForTest()[SID_SLOW]?.status, 'in_progress', '宽限期内常规巡检不得提前结算');

    h.advanceNow(200);
    await h.flushTimersByDelay((t) => t.delayMs >= 3000 && t.delayMs <= 4000);
    const settled = h.api.readSessionStatusMapForTest()[SID_SLOW];
    assert.equal(settled?.status, 'in_review', '宽限期满定时补巡检必须绕过 1000ms 节流完成结算');
    assert.equal(settled?.reason, 'bg_completed_unread');
  } finally {
    h.api.dispose();
  }

  const mTie = configSync.mergeSessionStatusForSync(
    { entries: { [SID_SLOW]: { status: 'todo', updatedAt: 0, source: 'manual' } } },
    { version: '1.0.0\nEVIL', entries: { [SID_SLOW]: 'in_progress' } }
  );
  assert.equal(mTie.version, '1.0.0', '非法/含控制字符的 version 必须回退 1.0.0');
  assert.equal(mTie.entries[SID_SLOW]?.status, 'todo', '同时间戳下远端无 source 的 legacy 条目不得覆盖本机 manual 状态');

  const syncState = makeTmpDir('ag-sync-f9bad-st-');
  const syncDir = makeTmpDir('ag-sync-f9bad-dir-');
  try {
    const sp = path.join(syncState, 'custom_plan_v1.json');
    const ssp = path.join(syncState, 'session_status_v1.json');
    fs.writeFileSync(sp, JSON.stringify({ version: '1.1.0', accounts: {}, uiPreferences: {} }));
    fs.writeFileSync(ssp, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-25T10:00:00.000Z',
      entries: { [SID_SLOW]: { status: 'shipped', updatedAt: 1700000000000, source: 'manual' } }
    }));
    fs.writeFileSync(path.join(syncDir, configSync.SYNC_BACKUP_FILENAME), JSON.stringify({
      schema: configSync.CONFIG_BACKUP_SCHEMA,
      version: 1,
      exportedAt: '2026-12-25T10:00:00.000Z',
      appVersion: '1.1.68',
      platform: process.platform,
      includesCredentials: false,
      sections: ['userMetadata'],
      data: { userMetadata: { sessionStatus: ['malformed_array'] } }
    }));
    configSync.saveSyncSettings({ provider: 'folder', enabled: true, folderPath: syncDir }, { stateDir: syncState, settingsPath: sp });
    const pullRes = await configSync.runConfigSync({ action: 'pull' }, { stateDir: syncState, settingsPath: sp });
    assert.equal(pullRes.ok, true);
    const localAfter = JSON.parse(fs.readFileSync(ssp, 'utf8'));
    assert.equal(Array.isArray(localAfter), false, '云端畸形非对象 sessionStatus 绝不可覆写摧毁本机状态文件');
    assert.equal(localAfter.entries?.[SID_SLOW]?.status, 'shipped');
  } finally {
    fs.rmSync(syncState, { recursive: true, force: true });
    fs.rmSync(syncDir, { recursive: true, force: true });
  }
});

test('21. [Unload Rescue AutoOnly] 卸载救援合并手动 in-flight 与自动 pending 后若失败绝不降级回 autoOnly: true，且启动未恢复期仅救援手动 in-flight', async () => {
  const SID_MAN = 'eb111111-1111-4111-8111-111111111111';
  const SID_AUTO = 'eb222222-2222-4222-8222-222222222222';
  const enabledBoot = {
    ok: true,
    autoSessionStatusEnabled: true,
    sidebarStatusIconEnabled: true,
    sessionStatusPillEnabled: true,
    sessionStatusMapPersisted: true,
    sessionStatusMap: {}
  };

  {
    const patchSaveCalls = [];
    let releasePrimary = null;
    let failRescueMode = 'error_response';
    const h = createRendererPersistenceSandbox({
      bootSettings: enabledBoot,
      liveBridge: { port: 45998, token: 'tok-rescue-fail', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        const u = String(url);
        if (u.endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ...enabledBoot }) };
        }
        if (u.endsWith('/save-settings')) {
          const parsedBody = JSON.parse(opts?.body || '{}');
          if (!parsedBody.sessionStatusPatch) {
            return { ok: true, status: 200, json: async () => ({ ok: true }) };
          }
          patchSaveCalls.push({ opts: { ...(opts || {}) }, body: parsedBody });
          if (patchSaveCalls.length === 1) {
            await new Promise((resolve) => { releasePrimary = resolve; });
            return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
          }
          if (opts?.keepalive === true && failRescueMode === 'error_response') {
            return { ok: false, status: 500, json: async () => ({ ok: false, error: 'EROFS' }) };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_MAN, 'shipped', { source: 'manual' });
      const primaryP = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(patchSaveCalls.length, 1);
      h.api.writeSessionStatusForTest(SID_AUTO, 'completed', { source: 'auto', reason: 'completed' });
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingAutoOnly, true);

      const rescueP = h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      const rescueRes = await rescueP;
      assert.equal(rescueRes?.ok, false);
      const stAfterFail = h.api.getSessionStatusPatchStateForTest();
      assert.equal(stAfterFail.hasPending, true, '合并卸载救援失败后必须重新入队');
      assert.equal(stAfterFail.pendingAutoOnly, false, '合并手动 in-flight 的卸载救援失败绝不可被降级回 autoOnly=true');
      assert.equal(stAfterFail.pendingUpsertCount, 2, '手动与自动条目均应保留在待重发队列中');

      failRescueMode = 'ok';
      releasePrimary?.();
      await primaryP;
      const finalFlush = await h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(finalFlush?.ok, true);
      const lastSave = patchSaveCalls[patchSaveCalls.length - 1];
      assert.equal(lastSave.body?.sessionStatusPatch?.upsert?.[SID_MAN]?.status, 'shipped');
      assert.equal(lastSave.body?.sessionStatusPatch?.upsert?.[SID_AUTO]?.status, 'completed');
    } finally {
      h.api.dispose();
    }
  }

  {
    let patchSaveCount = 0;
    let releasePrimary = null;
    const h = createRendererPersistenceSandbox({
      bootSettings: enabledBoot,
      liveBridge: { port: 45998, token: 'tok-rescue-throw', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        const u = String(url);
        if (u.endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ...enabledBoot }) };
        }
        if (u.endsWith('/save-settings')) {
          const parsedBody = JSON.parse(opts?.body || '{}');
          if (!parsedBody.sessionStatusPatch) {
            return { ok: true, status: 200, json: async () => ({ ok: true }) };
          }
          patchSaveCount += 1;
          if (patchSaveCount === 1) {
            await new Promise((resolve) => { releasePrimary = resolve; });
            return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
          }
          if (opts?.keepalive === true) {
            throw new Error('ECONNRESET');
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_MAN, 'todo', { source: 'manual' });
      const primaryP = h.api.flushPendingSessionStatusPatchForTest();
      h.api.writeSessionStatusForTest(SID_AUTO, 'paused', { source: 'auto', reason: 'paused_resume' });
      const rescueRes = await h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      assert.equal(rescueRes?.ok, false);
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingAutoOnly, false, 'catch 分支重入队同样必须保持 pendingAutoOnly=false');
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 2);
      releasePrimary?.();
      await primaryP;
    } finally {
      h.api.dispose();
    }
  }

  {
    const patchSaveCalls = [];
    let releasePrimary = null;
    const h = createRendererPersistenceSandbox({
      bootSettings: enabledBoot,
      liveBridge: { port: 45998, token: 'tok-startup-rescue', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        const u = String(url);
        if (u.endsWith('/get-settings')) {
          throw new Error('ls_starting');
        }
        if (u.endsWith('/save-settings')) {
          const parsedBody = JSON.parse(opts?.body || '{}');
          if (!parsedBody.sessionStatusPatch) {
            return { ok: true, status: 200, json: async () => ({ ok: true }) };
          }
          patchSaveCalls.push({ opts: { ...(opts || {}) }, body: parsedBody });
          if (patchSaveCalls.length === 1) {
            await new Promise((resolve) => { releasePrimary = resolve; });
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);
      h.api.writeSessionStatusForTest(SID_MAN, 'shipped', { source: 'manual' });
      const primaryP = h.api.flushPendingSessionStatusPatchForTest();
      h.api.writeSessionStatusForTest(SID_AUTO, 'completed', { source: 'auto', reason: 'completed' });
      const unloadRes = await h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      assert.equal(unloadRes?.reason, 'startup_restore_pending');
      const keepaliveCalls = patchSaveCalls.filter((c) => c.opts.keepalive === true);
      assert.equal(keepaliveCalls.length, 1, '启动未恢复前有手动在飞写盘时，卸载仍必须发 keepalive 救援该手动变更');
      assert.equal(keepaliveCalls[0].body?.sessionStatusPatch?.upsert?.[SID_MAN]?.status, 'shipped');
      assert.equal(keepaliveCalls[0].body?.sessionStatusPatch?.upsert?.[SID_AUTO], undefined, '未授权的 auto pending 不得夹带发送');
      releasePrimary?.();
      await primaryP;
    } finally {
      h.api.dispose();
    }
  }
});

test('22. [Pending Patch Cap] 持续写盘失败及重入合并下 pendingSessionStatusPatch 的 upsert/remove 严格受 1000 上限裁剪', async () => {
  const baseNow = 1798600000000;
  const enabledBoot = {
    ok: true,
    autoSessionStatusEnabled: true,
    sidebarStatusIconEnabled: true,
    sessionStatusPillEnabled: true,
    sessionStatusMapPersisted: true,
    sessionStatusMap: {}
  };

  {
    let failWrites = true;
    const flushedPayloads = [];
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      getSettingsImpl: async () => ({ ...enabledBoot }),
      saveSettingsImpl: async (payload) => {
        if (failWrites) return { ok: false, error: 'EROFS' };
        if (payload?.sessionStatusPatch) flushedPayloads.push(payload);
        return { ok: true, sessionStatusOnly: true };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const batch1 = {};
      for (let i = 0; i < 1100; i += 1) {
        batch1[`cap-up-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: baseNow + (i * 10),
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: batch1 });
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(h.api.getSessionStatusPatchStateForTest().failureCount, 1);
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 1000, '批量写入超 1000 条时 pending.upsert 必须严格封顶在 1000');

      h.advanceNow(12000);
      for (let i = 1100; i < 1120; i += 1) {
        h.advanceNow(10);
        h.api.writeSessionStatusForTest(`cap-up-${String(i).padStart(4, '0')}`, 'completed', { source: 'auto', reason: 'completed' });
      }
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 1000, '单条增量追加超限时 pending.upsert 必须维持 1000 上限');

      failWrites = false;
      const res = await h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(res?.ok, true);
      assert.equal(flushedPayloads.length, 1);
      const sentUpsert = flushedPayloads[0]?.sessionStatusPatch?.upsert || {};
      const sentKeys = Object.keys(sentUpsert);
      assert.equal(sentKeys.length, 1000, '恢复写盘后 flush 的 upsert 载荷也必须严格封顶在 1000');
      assert.equal(sentUpsert['cap-up-0000'], undefined, '最旧的条目必须已被裁剪');
      assert.equal(sentUpsert['cap-up-0119'], undefined, '第 120 条旧条目必须已被裁剪');
      assert.equal(sentUpsert['cap-up-0120']?.status, 'completed', '第 121 条起的新条目必须完整保留');
      assert.equal(sentUpsert['cap-up-1119']?.status, 'completed', '最新条目必须完整保留');

      failWrites = true;
      flushedPayloads.length = 0;
      const tieTs = baseNow + 50000;
      const tieBatch = {
        'tie-manual-keep': { status: 'shipped', updatedAt: tieTs, source: 'manual' }
      };
      for (let i = 0; i < 1000; i += 1) {
        tieBatch[`tie-auto-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: tieTs,
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: tieBatch });
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 1000);
      failWrites = false;
      await h.api.flushPendingSessionStatusPatchForTest();
      const tieUpsert = flushedPayloads[0]?.sessionStatusPatch?.upsert || {};
      assert.equal(Object.keys(tieUpsert).length, 1000);
      assert.equal(tieUpsert['tie-manual-keep']?.status, 'shipped', '同时间戳超限时 manual 条目应优先于同毫秒 auto 保留');
      assert.equal(tieUpsert['tie-auto-0000'], undefined, '同时间戳超限时最早的 auto 条目应被优先裁剪');
    } finally {
      h.api.dispose();
    }
  }

  {
    let failWrites = true;
    const flushedPayloads = [];
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      getSettingsImpl: async () => ({ ...enabledBoot }),
      saveSettingsImpl: async (payload) => {
        if (failWrites) return { ok: false, error: 'EROFS' };
        if (payload?.sessionStatusPatch) flushedPayloads.push(payload);
        return { ok: true, sessionStatusOnly: true };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.advanceNow(1000);
      const rmBatch1 = {};
      for (let i = 0; i < 600; i += 1) rmBatch1[`cap-rm-${String(i).padStart(4, '0')}`] = null;
      h.api.applySessionStatusBatchForTest(rmBatch1);
      await h.flushTimersByDelay((t) => t.delayMs === 160);
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingRemoveCount, 600);

      h.advanceNow(1000);
      const rmBatch2 = {};
      for (let i = 600; i < 1100; i += 1) rmBatch2[`cap-rm-${String(i).padStart(4, '0')}`] = null;
      h.api.applySessionStatusBatchForTest(rmBatch2);
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingRemoveCount, 1000, '持续写盘失败下 pending.remove 必须严格封顶在 1000');

      const seedExtra = {};
      for (let i = 1100; i < 1120; i += 1) {
        seedExtra[`cap-rm-${String(i).padStart(4, '0')}`] = { status: 'completed', updatedAt: baseNow + 500, source: 'auto', reason: 'completed' };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: seedExtra, persist: false });
      h.advanceNow(1000);
      for (let i = 1100; i < 1120; i += 1) {
        h.advanceNow(10);
        h.api.clearSessionStatusForTest(`cap-rm-${String(i).padStart(4, '0')}`);
      }
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingRemoveCount, 1000);

      failWrites = false;
      const res = await h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(res?.ok, true);
      const sentRemove = flushedPayloads[0]?.sessionStatusPatch?.remove || [];
      assert.equal(sentRemove.length, 1000, '恢复写盘后 flush 的 remove 载荷也必须严格封顶在 1000');
      assert.equal(sentRemove.includes('cap-rm-0000'), false, '最旧的删除条目必须已被裁剪');
      assert.equal(sentRemove.includes('cap-rm-0119'), false, '第 120 条旧删除必须已被裁剪');
      assert.equal(sentRemove.includes('cap-rm-0600'), true, '较新的 Batch 2 删除必须完整保留');
      assert.equal(sentRemove.includes('cap-rm-1119'), true, '最新单条删除必须完整保留');
    } finally {
      h.api.dispose();
    }
  }

  {
    let releaseInFlight = null;
    let failWrites = true;
    const flushedPayloads = [];
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      getSettingsImpl: async () => ({ ...enabledBoot }),
      saveSettingsImpl: async (payload) => {
        if (failWrites) {
          return new Promise((resolve) => {
            releaseInFlight = () => resolve({ ok: false, error: 'EBUSY' });
          });
        }
        if (payload?.sessionStatusPatch) flushedPayloads.push(payload);
        return { ok: true, sessionStatusOnly: true };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const olderBatch = {};
      for (let i = 0; i < 600; i += 1) {
        olderBatch[`cap-rq-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: baseNow + (i * 5),
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: olderBatch });
      const inFlightP = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(h.api.getSessionStatusPatchStateForTest().inFlight, true);

      const newerBatch = {};
      for (let i = 600; i < 1200; i += 1) {
        newerBatch[`cap-rq-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: baseNow + (i * 5),
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: newerBatch });
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 600);

      releaseInFlight?.();
      await inFlightP;
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingUpsertCount, 1000, '失败 requeue 合并超 1000 条时必须裁剪回 1000');

      failWrites = false;
      await h.api.flushPendingSessionStatusPatchForTest();
      const sentRq = flushedPayloads[0]?.sessionStatusPatch?.upsert || {};
      assert.equal(Object.keys(sentRq).length, 1000);
      assert.equal(sentRq['cap-rq-0000'], undefined, 'requeue 裁剪应淘汰最旧的 200 条');
      assert.equal(sentRq['cap-rq-0199'], undefined);
      assert.equal(sentRq['cap-rq-0200']?.status, 'completed', '第 201 条起应完整保留');
      assert.equal(sentRq['cap-rq-1199']?.status, 'completed');

      failWrites = true;
      flushedPayloads.length = 0;
      h.advanceNow(10000);
      const rmOlderBatch = {};
      for (let i = 0; i < 600; i += 1) rmOlderBatch[`cap-rm-rq-${String(i).padStart(4, '0')}`] = null;
      h.api.applySessionStatusBatchForTest(rmOlderBatch);
      const rmInFlightP = h.api.flushPendingSessionStatusPatchForTest();
      h.advanceNow(5000);
      const rmNewerBatch = {};
      for (let i = 600; i < 1200; i += 1) rmNewerBatch[`cap-rm-rq-${String(i).padStart(4, '0')}`] = null;
      h.api.applySessionStatusBatchForTest(rmNewerBatch);
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingRemoveCount, 600);
      releaseInFlight?.();
      await rmInFlightP;
      assert.equal(h.api.getSessionStatusPatchStateForTest().pendingRemoveCount, 1000, '失败 remove requeue 合并超 1000 条时必须裁剪回 1000');

      failWrites = false;
      await h.api.flushPendingSessionStatusPatchForTest();
      const sentRmRq = flushedPayloads[0]?.sessionStatusPatch?.remove || [];
      assert.equal(sentRmRq.length, 1000);
      assert.equal(sentRmRq.includes('cap-rm-rq-0000'), false, 'remove requeue 批量裁剪应淘汰最旧的 200 条');
      assert.equal(sentRmRq.includes('cap-rm-rq-0199'), false);
      assert.equal(sentRmRq.includes('cap-rm-rq-0600'), true, '较新的 600 条删除必须完整保留');
      assert.equal(sentRmRq.includes('cap-rm-rq-1199'), true);
    } finally {
      h.api.dispose();
    }
  }
});

test('23. [Sync vs Async Fast-Path Parity] 同步 savePluginSettings 与异步 savePluginSettingsAsync 纯 sessionStatusPatch 快速路径完全一致', async () => {
  const dirSync = makeTmpDir('ag-auto-status-parity-sync-');
  const dirAsync = makeTmpDir('ag-auto-status-parity-async-');
  try {
    const SID_RUN = 'ec111111-1111-4111-8111-111111111111';
    const SID_DONE = 'ec222222-2222-4222-8222-222222222222';
    const SID_KEEP = 'ec333333-3333-4333-8333-333333333333';

    const assertFastPathShape = (syncRes, asyncRes, expected, label) => {
      assert.deepEqual(Object.keys(syncRes).sort(), Object.keys(asyncRes).sort(), `${label}: 同步与异步返回字段集合必须一致`);
      assert.equal('path' in syncRes, false, `${label}: 同步结果不得泄露 path`);
      assert.equal('path' in asyncRes, false, `${label}: 异步结果不得泄露 path`);
      assert.equal('sessionStatusMap' in syncRes, false, `${label}: 同步结果不得返回全量 sessionStatusMap`);
      assert.equal('sessionStatusMap' in asyncRes, false, `${label}: 异步结果不得返回全量 sessionStatusMap`);
      assert.equal('map' in syncRes, false, `${label}: 同步结果不得返回 map`);
      assert.equal('map' in asyncRes, false, `${label}: 异步结果不得返回 map`);
      assert.deepEqual(syncRes, expected, `${label}: 同步结果必须符合预期`);
      assert.deepEqual(asyncRes, expected, `${label}: 异步结果必须符合预期`);
    };

    const patchRun = { sessionStatusPatch: { upsert: { [SID_RUN]: { status: 'in_progress', updatedAt: 1700000001000, source: 'auto', reason: 'running' } } } };
    assertFastPathShape(
      collector.savePluginSettings(patchRun, { agDir: dirSync }),
      await collector.savePluginSettingsAsync(patchRun, { agDir: dirAsync }),
      { ok: true, skipped: false, sessionStatusOnly: true, syncRelevant: false },
      'transient auto in_progress'
    );

    assertFastPathShape(
      collector.savePluginSettings(patchRun, { agDir: dirSync }),
      await collector.savePluginSettingsAsync(patchRun, { agDir: dirAsync }),
      { ok: true, skipped: true, sessionStatusOnly: true, syncRelevant: false },
      'duplicate no-op'
    );

    const patchDone = { sessionStatusPatch: { upsert: { [SID_DONE]: { status: 'completed', updatedAt: 1700000002000, source: 'auto', reason: 'completed' } } } };
    assertFastPathShape(
      collector.savePluginSettings(patchDone, { agDir: dirSync }),
      await collector.savePluginSettingsAsync(patchDone, { agDir: dirAsync }),
      { ok: true, skipped: false, sessionStatusOnly: true, syncRelevant: true },
      'substantive auto completed'
    );

    const patchKeep = { sessionStatusPatch: { upsert: { [SID_KEEP]: { status: 'shipped', updatedAt: 1700000003000, source: 'manual' } } } };
    assert.equal(collector.savePluginSettings(patchKeep, { agDir: dirSync }).ok, true);
    assert.equal((await collector.savePluginSettingsAsync(patchKeep, { agDir: dirAsync })).ok, true);

    const syncEbusyFs = {
      ...fs,
      existsSync: (...a) => fs.existsSync(...a),
      readFileSync: (p) => {
        const err = new Error(`EBUSY: resource busy or locked, open '${p}'`);
        err.code = 'EBUSY';
        throw err;
      }
    };
    const asyncEbusyFs = {
      promises: {
        ...fs.promises,
        readFile: async (p) => {
          const err = new Error(`EBUSY: resource busy or locked, open '${p}'`);
          err.code = 'EBUSY';
          throw err;
        }
      }
    };
    const patchFail = { sessionStatusPatch: { upsert: { [SID_DONE]: { status: 'paused', updatedAt: 1700000004000, source: 'auto', reason: 'paused_resume' } } } };
    const syncEbusyRes = collector.savePluginSettings(patchFail, { agDir: dirSync, fs: syncEbusyFs });
    const asyncEbusyRes = await collector.savePluginSettingsAsync(patchFail, { agDir: dirAsync, fs: asyncEbusyFs });
    assertFastPathShape(syncEbusyRes, asyncEbusyRes, { ok: false, error: '会话状态读写失败 (EBUSY)' }, 'read EBUSY');
    assert.equal(syncEbusyRes.error.includes(path.basename(dirSync)), false);
    assert.equal(collector.loadSessionStatusStore(dirSync).map[SID_KEEP]?.status, 'shipped', '同步读错中止后原有数据必须完好');

    const syncEaccesFs = {
      ...fs,
      writeFileSync: (p) => {
        const err = new Error(`EACCES: permission denied, open '${p}'`);
        err.code = 'EACCES';
        throw err;
      }
    };
    const asyncEaccesFs = {
      promises: {
        ...fs.promises,
        writeFile: async (p) => {
          const err = new Error(`EACCES: permission denied, open '${p}'`);
          err.code = 'EACCES';
          throw err;
        }
      }
    };
    const syncEaccesRes = collector.savePluginSettings(patchFail, { agDir: dirSync, fs: syncEaccesFs });
    const asyncEaccesRes = await collector.savePluginSettingsAsync(patchFail, { agDir: dirAsync, fs: asyncEaccesFs });
    assertFastPathShape(syncEaccesRes, asyncEaccesRes, { ok: false, error: '会话状态读写失败 (EACCES)' }, 'write EACCES');
    assert.equal(syncEaccesRes.error.includes(path.basename(dirSync)), false);

    const syncLockPath = `${collector.getSessionStatusStorePath(dirSync)}.lock`;
    const asyncLockPath = `${collector.getSessionStatusStorePath(dirAsync)}.lock`;
    fs.writeFileSync(syncLockPath, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    fs.writeFileSync(asyncLockPath, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    try {
      const syncLockRes = collector.savePluginSettings(patchFail, { agDir: dirSync, lockOptions: { timeoutMs: 25, pollMs: 5, staleMs: 60000 } });
      const asyncLockRes = await collector.savePluginSettingsAsync(patchFail, { agDir: dirAsync, lockOptions: { timeoutMs: 25, pollMs: 5, staleMs: 60000 } });
      assertFastPathShape(syncLockRes, asyncLockRes, { ok: false, error: '会话状态读写失败' }, 'lock timeout');
      assert.equal(syncLockRes.error.includes(path.basename(dirSync)), false);
      assert.equal(asyncLockRes.error.includes(path.basename(dirAsync)), false);
    } finally {
      try { fs.unlinkSync(syncLockPath); } catch { }
      try { fs.unlinkSync(asyncLockPath); } catch { }
    }

    fs.writeFileSync(collector.getSessionStatusStorePath(dirSync), '{bad_sync_json', 'utf8');
    fs.writeFileSync(collector.getSessionStatusStorePath(dirAsync), '{bad_async_json', 'utf8');
    const syncCorruptRes = collector.savePluginSettings(patchFail, { agDir: dirSync });
    const asyncCorruptRes = await collector.savePluginSettingsAsync(patchFail, { agDir: dirAsync });
    assertFastPathShape(syncCorruptRes, asyncCorruptRes, { ok: false, error: 'session_status_corrupted' }, 'corrupted file');
    assert.equal(fs.readFileSync(collector.getSessionStatusStorePath(dirSync), 'utf8'), '{bad_sync_json');
    assert.equal(fs.readFileSync(collector.getSessionStatusStorePath(dirAsync), 'utf8'), '{bad_async_json');
    assert.deepEqual(fs.readdirSync(dirSync), ['session_status_v1.json'], '同步损坏读不得生成 .corrupt 隔离文件副作用');
    assert.deepEqual(fs.readdirSync(dirAsync), ['session_status_v1.json'], '异步损坏读不得生成 .corrupt 隔离文件副作用');
  } finally {
    fs.rmSync(dirSync, { recursive: true, force: true });
    fs.rmSync(dirAsync, { recursive: true, force: true });
  }
});

test('24. [Unload Merge Overflow & Lifecycle] Live HTTP 卸载合并超 1000 条裁剪、取消卸载失败重试不僵死与二级在飞态本地可见', async () => {
  const baseNow = 1798700000000;
  const enabledBoot = {
    ok: true,
    autoSessionStatusEnabled: true,
    sidebarStatusIconEnabled: true,
    sessionStatusPillEnabled: true,
    sessionStatusMapPersisted: true,
    sessionStatusMap: {}
  };

  {
    const patchCalls = [];
    let releasePrimary = null;
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      liveBridge: { port: 45998, token: 'tok-unload-cap-large', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        const u = String(url);
        if (u.endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ...enabledBoot }) };
        }
        if (u.endsWith('/save-settings')) {
          const parsedBody = JSON.parse(opts?.body || '{}');
          if (!parsedBody.sessionStatusPatch) {
            return { ok: true, status: 200, json: async () => ({ ok: true }) };
          }
          patchCalls.push({ opts: { ...(opts || {}) }, body: parsedBody });
          if (patchCalls.length === 1) {
            await new Promise((resolve) => { releasePrimary = resolve; });
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const inFlightBatch = {};
      for (let i = 0; i < 600; i += 1) {
        inFlightBatch[`unload-cap-long-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: baseNow + (i * 10),
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: inFlightBatch });
      const primaryP = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(patchCalls.length, 1);

      const pendingBatch = {};
      for (let i = 600; i < 1200; i += 1) {
        pendingBatch[`unload-cap-long-${String(i).padStart(4, '0')}`] = {
          status: 'completed',
          updatedAt: baseNow + (i * 10),
          source: 'auto',
          reason: 'completed'
        };
      }
      h.api.applySessionStatusBatchForTest({}, { action: 'undo_status', statusEntriesBySession: pendingBatch });
      const rescueP = h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      await rescueP;
      assert.equal(patchCalls.length, 2);
      const mergedCall = patchCalls[1];
      const mergedUpsert = mergedCall.body?.sessionStatusPatch?.upsert || {};
      assert.equal(Object.keys(mergedUpsert).length, 1000, '卸载合并 600+600 必须严格裁剪到 1000 条');
      assert.equal(mergedUpsert['unload-cap-long-0000'], undefined, '最旧的 200 条必须被淘汰');
      assert.equal(mergedUpsert['unload-cap-long-0199'], undefined);
      assert.equal(mergedUpsert['unload-cap-long-0200']?.status, 'completed', '第 201 条起必须完整保留');
      assert.equal(mergedUpsert['unload-cap-long-1199']?.status, 'completed');
      assert.ok(Buffer.byteLength(mergedCall.opts.body, 'utf8') > 60 * 1024, '验证测试前提：合并载荷超过 60KiB');
      assert.notEqual(mergedCall.opts.keepalive, true, '合并载荷超过 60KiB 时必须省略 keepalive 防止 Chromium 拒绝');
      releasePrimary?.();
      await primaryP;
    } finally {
      h.api.dispose();
    }
  }

  {
    const patchCalls = [];
    let releasePrimary = null;
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      liveBridge: { port: 45998, token: 'tok-unload-cap-short', version: core.VERSION || '1.1.68' },
      fetchImpl: async (url, opts) => {
        const u = String(url);
        if (u.endsWith('/get-settings')) {
          return { ok: true, status: 200, json: async () => ({ ...enabledBoot }) };
        }
        if (u.endsWith('/save-settings')) {
          const parsedBody = JSON.parse(opts?.body || '{}');
          if (!parsedBody.sessionStatusPatch) {
            return { ok: true, status: 200, json: async () => ({ ok: true }) };
          }
          patchCalls.push({ opts: { ...(opts || {}) }, body: parsedBody });
          if (patchCalls.length === 1) {
            await new Promise((resolve) => { releasePrimary = resolve; });
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, sessionStatusOnly: true }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const rmBatch1 = {};
      for (let i = 0; i < 600; i += 1) rmBatch1[`r${i}`] = null;
      h.api.applySessionStatusBatchForTest(rmBatch1);
      const primaryP = h.api.flushPendingSessionStatusPatchForTest();
      assert.equal(patchCalls.length, 1);

      h.advanceNow(5000);
      const rmBatch2 = {};
      for (let i = 600; i < 1200; i += 1) rmBatch2[`r${i}`] = null;
      h.api.applySessionStatusBatchForTest(rmBatch2);
      const rescueP = h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      await rescueP;
      assert.equal(patchCalls.length, 2);
      const mergedCall = patchCalls[1];
      const mergedRemove = mergedCall.body?.sessionStatusPatch?.remove || [];
      assert.equal(mergedRemove.length, 1000, '卸载合并 600+600 remove 必须严格裁剪到 1000 条');
      assert.equal(mergedRemove.includes('r0'), false, '最旧删除条目应被裁剪');
      assert.equal(mergedRemove.includes('r199'), false);
      assert.equal(mergedRemove.includes('r600'), true, '较新批次删除条目应完整保留');
      assert.equal(mergedRemove.includes('r1199'), true);
      assert.ok(Buffer.byteLength(mergedCall.opts.body, 'utf8') <= 60 * 1024, '短 ID 删除合并载荷应处于 60KiB 以内');
      assert.equal(mergedCall.opts.keepalive, true, '60KiB 以内的卸载合并救援必须启用 keepalive: true');
      releasePrimary?.();
      await primaryP;
    } finally {
      h.api.dispose();
    }
  }

  {
    const SID_RETRY = 'ed111111-1111-4111-8111-111111111111';
    const SID_RM_RETRY = 'ed111111-1111-4111-8111-111111111112';
    let failWrites = true;
    const saved = [];
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: {
        ...enabledBoot,
        sessionStatusMap: {
          [SID_RM_RETRY]: { status: 'todo', updatedAt: baseNow - 1000, source: 'manual' }
        }
      },
      getSettingsImpl: async () => ({
        ...enabledBoot,
        sessionStatusMap: {
          [SID_RM_RETRY]: { status: 'todo', updatedAt: baseNow - 1000, source: 'manual' }
        }
      }),
      saveSettingsImpl: async (payload) => {
        if (!payload?.sessionStatusPatch) return { ok: true };
        if (failWrites) return { ok: false, error: 'EBUSY' };
        saved.push(payload);
        return { ok: true, sessionStatusOnly: true };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_RETRY, 'shipped', { source: 'manual' });
      h.api.clearSessionStatusForTest(SID_RM_RETRY);
      const res = await h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      assert.equal(res?.ok, false);
      const st = h.api.getSessionStatusPatchStateForTest();
      assert.equal(st.hasPending, true);
      assert.equal(st.pendingUpsertCount, 1);
      assert.equal(st.pendingRemoveCount, 1);
      assert.equal(st.failureCount, 1);
      assert.equal(st.retryTimerScheduled, true, '取消卸载后失败的 syncUnload 必须安排退避重试，不可僵死');

      failWrites = false;
      await h.flushTimersByDelay((t) => t.delayMs === 1000);
      assert.equal(saved.length, 1, '1000ms 退避定时器应自动重发恢复落盘');
      assert.equal(saved[0]?.sessionStatusPatch?.upsert?.[SID_RETRY]?.status, 'shipped');
      assert.equal((saved[0]?.sessionStatusPatch?.remove || []).includes(SID_RM_RETRY), true);
      assert.equal(h.api.getSessionStatusPatchStateForTest().hasPending, false);
    } finally {
      h.api.dispose();
    }
  }

  {
    const SID_A = 'ed222222-2222-4222-8222-222222222222';
    const SID_B = 'ed333333-3333-4333-8333-333333333333';
    let patchCalls = 0;
    let release1 = null;
    let release2 = null;
    const h = createRendererPersistenceSandbox({
      virtualNowMs: baseNow,
      bootSettings: enabledBoot,
      getSettingsImpl: async () => ({ ...enabledBoot }),
      saveSettingsImpl: async (payload) => {
        if (!payload?.sessionStatusPatch) return { ok: true };
        patchCalls += 1;
        const callIdx = patchCalls;
        if (callIdx === 1) await new Promise((resolve) => { release1 = resolve; });
        else if (callIdx === 2) await new Promise((resolve) => { release2 = resolve; });
        return { ok: true, sessionStatusOnly: true };
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      h.api.writeSessionStatusForTest(SID_A, 'shipped', { source: 'manual' });
      const p1 = h.api.flushPendingSessionStatusPatchForTest();
      h.api.writeSessionStatusForTest(SID_B, 'todo', { source: 'manual' });
      const p2 = h.api.flushPendingSessionStatusPatchForTest({ syncUnload: true });
      await new Promise((r) => setTimeout(r, 10));
      const midSt = h.api.getSessionStatusPatchStateForTest();
      assert.equal(midSt.inFlight, true);
      assert.equal(midSt.secondaryInFlightCount, 1);

      h.localStorage.setItem('ag_session_status_map_v1', JSON.stringify({}));
      h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('storage'));
      const mapDuringFlight = h.api.readSessionStatusMapForTest();
      assert.equal(mapDuringFlight[SID_A]?.status, 'shipped', '主飞行态变更必须受到保护');
      assert.equal(mapDuringFlight[SID_B]?.status, 'todo', '二级卸载飞行态变更在飞行期间绝不可对本地读取隐形');

      release1?.();
      release2?.();
      await Promise.all([p1, p2]);
      const finalSt = h.api.getSessionStatusPatchStateForTest();
      assert.equal(finalSt.inFlight, false);
      assert.equal(finalSt.secondaryInFlightCount, 0);
    } finally {
      h.api.dispose();
    }
  }
});

test('25. [Collector Uncached Sync, Path-Leak Hardening & Mixed-Payload Parity] 同步读绕过底层缓存、正斜杠与非标准错误码脱敏及混合载荷选项透传', async () => {
  const tmpDir = makeTmpDir('ag-auto-status-hardening-');
  const tmpMixSync = makeTmpDir('ag-auto-status-mix-sync-');
  const tmpMixAsync = makeTmpDir('ag-auto-status-mix-async-');
  try {
    const SID_A = 'ee111111-1111-4111-8111-111111111111';
    const SID_B = 'ee222222-2222-4222-8222-222222222222';

    storage.resetJsonReadCacheForTest();
    const storePath = collector.getSessionStatusStorePath(tmpDir);
    fs.writeFileSync(storePath, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-25T00:00:00.000Z',
      entries: { [SID_A]: { status: 'paused', updatedAt: 1700000001000, source: 'manual' } }
    }), 'utf8');
    const noopPatch = { sessionStatusPatch: { upsert: { [SID_A]: { status: 'paused', updatedAt: 1700000001000, source: 'manual' } } } };
    assert.equal(collector.savePluginSettings(noopPatch, { agDir: tmpDir }).skipped, true);
    assert.equal(collector.savePluginSettings(noopPatch, { agDir: tmpDir }).skipped, true);
    const cacheStats = storage.getJsonReadCacheStats();
    assert.equal(cacheStats.hits, 0, '同步增量合并读盘必须绕过 storage jsonReadCache，不得命中旧缓存');
    assert.equal(cacheStats.entries, 0, '同步增量合并读盘不得写入 storage jsonReadCache');

    const fwdSlashFs = {
      ...fs,
      existsSync: () => true,
      statSync: () => ({ isDirectory: () => false, size: 10, mtimeMs: 1 }),
      readFileSync: () => { throw new Error("open 'C:/secret.json' failed"); }
    };
    const fwdRes = collector.savePluginSettings(noopPatch, { agDir: tmpDir, fs: fwdSlashFs });
    assert.deepEqual(fwdRes, { ok: false, error: '会话状态读写失败' });

    const fileUriFs = {
      ...fs,
      existsSync: () => true,
      statSync: () => ({ isDirectory: () => false, size: 10, mtimeMs: 1 }),
      readFileSync: () => { throw new Error('failed to read file:///Users/alice/secret.json'); }
    };
    assert.deepEqual(collector.savePluginSettings(noopPatch, { agDir: tmpDir, fs: fileUriFs }), { ok: false, error: '会话状态读写失败' });

    const unsafeCodeFs = {
      ...fs,
      existsSync: () => true,
      statSync: () => ({ isDirectory: () => false, size: 10, mtimeMs: 1 }),
      readFileSync: () => {
        const e = new Error('boom');
        e.code = 'C:\\Users\\alice\\secret';
        throw e;
      }
    };
    const directUnsafeCodeRes = collector.mergeSessionStatusStore(noopPatch.sessionStatusPatch, tmpDir, { fs: unsafeCodeFs });
    assert.equal(directUnsafeCodeRes.ok, false);
    assert.equal(directUnsafeCodeRes.error.includes('alice'), false, '非法路径形态 err.code 绝不可拼接输出');

    const throwingCustomFs = {
      existsSync: () => false,
      statSync: () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; },
      mkdirSync: () => { throw new Error("unexpected mkdir failure at 'C:/private/dir'"); },
      promises: {
        readFile: async () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; },
        mkdir: async () => { throw new Error("unexpected mkdir failure at 'C:/private/dir'"); }
      }
    };
    const syncCustomThrow = collector.mergeSessionStatusStore(
      { upsert: { [SID_B]: { status: 'todo', updatedAt: 1700000002000, source: 'manual' } } },
      tmpDir,
      { fs: throwingCustomFs }
    );
    const asyncCustomThrow = await collector.mergeSessionStatusStoreAsync(
      { upsert: { [SID_B]: { status: 'todo', updatedAt: 1700000002000, source: 'manual' } } },
      tmpDir,
      { fs: throwingCustomFs }
    );
    assert.equal(syncCustomThrow.ok, false);
    assert.equal(asyncCustomThrow.ok, false);
    assert.equal(syncCustomThrow.error.includes('private'), false);
    assert.equal(asyncCustomThrow.error.includes('private'), false);

    assert.equal(collector.savePluginSettings({ panelLanguage: 'zh-CN' }, { agDir: tmpMixSync }).ok, true);
    assert.equal((await collector.savePluginSettingsAsync({ panelLanguage: 'zh-CN' }, { agDir: tmpMixAsync })).ok, true);
    fs.writeFileSync(collector.getSessionStatusStorePath(tmpMixSync), JSON.stringify({ version: '1.0.0', entries: {} }), 'utf8');
    fs.writeFileSync(collector.getSessionStatusStorePath(tmpMixAsync), JSON.stringify({ version: '1.0.0', entries: {} }), 'utf8');

    const mixSyncFs = {
      ...fs,
      readFileSync: (p, ...rest) => {
        if (String(p).includes('session_status_v1.json')) {
          const e = new Error(`EBUSY: locked '${p}'`);
          e.code = 'EBUSY';
          throw e;
        }
        return fs.readFileSync(p, ...rest);
      }
    };
    const mixAsyncFs = {
      promises: {
        ...fs.promises,
        readFile: async (p, ...rest) => {
          if (String(p).includes('session_status_v1.json')) {
            const e = new Error(`EBUSY: locked '${p}'`);
            e.code = 'EBUSY';
            throw e;
          }
          return await fs.promises.readFile(p, ...rest);
        }
      }
    };
    const mixedPayload = {
      panelLanguage: 'en',
      sessionStatusPatch: { upsert: { [SID_B]: { status: 'shipped', updatedAt: 1700000005000, source: 'manual' } } }
    };
    const mixSyncRes = collector.savePluginSettings(mixedPayload, { agDir: tmpMixSync, fs: mixSyncFs });
    const mixAsyncRes = await collector.savePluginSettingsAsync(mixedPayload, { agDir: tmpMixAsync, fs: mixAsyncFs });
    assert.equal(mixSyncRes.ok, false, '同步混合载荷应透传 options.fs 并阻断写盘');
    assert.equal(mixAsyncRes.ok, false, '异步混合载荷应阻断写盘');
    assert.equal(mixSyncRes.error, '会话状态读写失败 (EBUSY)');
    assert.equal(mixAsyncRes.error, '会话状态读写失败 (EBUSY)');
    assert.equal(mixSyncRes.error.includes(path.basename(tmpMixSync)), false);
    assert.equal(mixAsyncRes.error.includes(path.basename(tmpMixAsync)), false);
    assert.equal(collector.getPluginSettings({ agDir: tmpMixSync }).panelLanguage, 'zh-CN', '混合载荷状态写入失败时不得覆盖主配置');
    assert.equal(collector.getPluginSettings({ agDir: tmpMixAsync }).panelLanguage, 'zh-CN', '异步混合载荷状态写入失败时不得覆盖主配置');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpMixSync, { recursive: true, force: true });
    fs.rmSync(tmpMixAsync, { recursive: true, force: true });
  }
});

test('25. [Audit F-01] 跨工作区双窗口并发时，窗口 B 不越权将窗口 A 正在运行的 in_progress 会话误结算为 in_review', async () => {
  const SID_A = 'a1011111-1111-4111-8111-111111111111';
  const SID_B = 'b2022222-2222-4222-8222-222222222222';
  const SID_B_BG = 'b2033333-3333-4333-8333-333333333333';
  const bootNow = 1800100000000;
  const savedPayloads = [];

  const hWinB = createRendererPersistenceSandbox({
    virtualNowMs: bootNow,
    initialPathname: `/c/${SID_B}`,
    activeConversationPaneSid: SID_B,
    bootSettings: {
      ok: true,
      autoSessionStatusEnabled: true,
      autoSessionStatusEnabledExplicit: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {},
      uiPreferences: { autoSessionStatusEnabled: true }
    },
    getSettingsImpl: async () => ({
      ok: true,
      autoSessionStatusEnabled: true,
      autoSessionStatusEnabledExplicit: true,
      sessionStatusMapPersisted: true,
      sessionStatusMap: {},
      uiPreferences: { autoSessionStatusEnabled: true }
    }),
    saveSettingsImpl: async (payload) => {
      savedPayloads.push(payload);
      return { ok: true, sessionStatusOnly: true };
    }
  });

  try {
    const mockHostStore = {
      getState: () => ({
        trajectorySummaries: {
          summaries: {
            [SID_B]: { status: 'IDLE' },
            [SID_B_BG]: { status: 'IDLE' }
          }
        }
      })
    };
    hWinB.doc.body.__reactContainer$winB = {
      memoizedProps: { store: mockHostStore }
    };

    hWinB.advanceNow(100);
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(hWinB.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);

    hWinB.advanceNow(4000);
    await hWinB.flushTimersByDelay((t) => t.delayMs >= 3000 && t.delayMs <= 4000);

    const winANow = bootNow + 4100;
    hWinB.localStorage._m.set('ag_session_status_map_v1', JSON.stringify({
      [SID_A]: {
        status: 'in_progress',
        updatedAt: winANow - 5000,
        source: 'auto',
        reason: 'running'
      },
      [SID_B_BG]: {
        status: 'in_progress',
        updatedAt: winANow - 5000,
        source: 'auto',
        reason: 'running'
      }
    }));
    hWinB.sandbox.dispatchEvent({ type: 'storage', key: 'ag_session_status_map_v1' });
    assert.equal(hWinB.api.readSessionStatusMapForTest()[SID_A]?.status, 'in_progress');
    assert.equal(hWinB.api.readSessionStatusMapForTest()[SID_B_BG]?.status, 'in_progress');

    savedPayloads.length = 0;
    hWinB.advanceNow(3000);
    hWinB.api.reconcileAutoSessionStatusesForTest({});
    await hWinB.flushTimersByDelay((t) => t.delayMs <= 300);

    assert.equal(
      hWinB.api.readSessionStatusMapForTest()[SID_B_BG]?.status,
      'in_review',
      '归属本窗口 knownIds 且已结束的后台会话应正常结算为 in_review'
    );
    assert.equal(
      hWinB.api.readSessionStatusMapForTest()[SID_A]?.status,
      'in_progress',
      '跨工作区窗口 B 的 knownIds 不含 SID_A 时，绝不可在 15 分钟窗口内越权将其结算为 in_review'
    );

    savedPayloads.length = 0;
    hWinB.advanceNow(3000);
    hWinB.api.reconcileAutoSessionStatusesForTest({});
    hWinB.api.reconcileAutoSessionStatusesForTest({ force: true });
    await hWinB.flushTimersByDelay((t) => t.delayMs <= 300);
    assert.equal(hWinB.api.readSessionStatusMapForTest()[SID_A]?.status, 'in_progress');
    assert.equal(savedPayloads.length, 0, '跨工作区运行中会话不得在旁路窗口触发任何乒乓写盘');

    hWinB.advanceNow(16 * 60 * 1000);
    hWinB.api.reconcileAutoSessionStatusesForTest({});
    await hWinB.flushTimersByDelay((t) => t.delayMs <= 300);
    assert.equal(
      hWinB.api.readSessionStatusMapForTest()[SID_A]?.status,
      'in_review',
      '超过 15 分钟无人认领的崩溃孤儿 in_progress 会话仍应允许兜底回收'
    );
  } finally {
    hWinB.api.dispose();
  }
});

test('26. [Audit F-02] 云同步拉取遭遇本机 session_status_v1.json 瞬态 EBUSY 或损坏时中止导入并回滚，绝不抹除本机独有状态', async () => {
  const stateBusy = makeTmpDir('ag-audit-f02-busy-');
  const stateCorrupt = makeTmpDir('ag-audit-f02-corrupt-');
  const syncFolder = makeTmpDir('ag-audit-f02-remote-');
  try {
    const SID_LOCAL = 'f0211111-1111-4111-8111-111111111111';
    const SID_REMOTE = 'f0222222-2222-4222-8222-222222222222';

    const remoteBundle = {
      schema: configSync.SYNC_BUNDLE_SCHEMA,
      exportedAt: '2026-12-26T00:00:00.000Z',
      appVersion: '1.1.74',
      encrypted: false,
      includesCredentials: false,
      sections: ['customSettings', 'userMetadata'],
      data: {
        customSettings: {
          version: '1.0.0',
          uiPreferences: { panelLanguage: 'en' }
        },
        userMetadata: {
          sessionStatus: {
            version: '1.0.0',
            updatedAt: '2026-12-26T00:00:00.000Z',
            entries: {
              [SID_REMOTE]: { status: 'todo', updatedAt: 1800200001000, source: 'manual' }
            }
          }
        }
      }
    };
    fs.writeFileSync(path.join(syncFolder, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(remoteBundle, null, 2), 'utf8');

    const busySettingsPath = path.join(stateBusy, 'custom_plan_v1.json');
    const busyStatusPath = path.join(stateBusy, 'session_status_v1.json');
    collector.savePluginSettings({
      panelLanguage: 'zh-CN',
      sessionStatusMap: {
        [SID_LOCAL]: { status: 'shipped', updatedAt: 1800200009000, source: 'manual' }
      }
    }, { agDir: stateBusy });
    configSync.saveSyncSettings({ provider: 'folder', enabled: true, folderPath: syncFolder }, { stateDir: stateBusy, settingsPath: busySettingsPath });

    const origReadFileSync = fs.readFileSync;
    let statusReadHits = 0;
    fs.readFileSync = function patchedReadFileSync(targetPath, ...rest) {
      if (path.resolve(String(targetPath)) === path.resolve(busyStatusPath)) {
        statusReadHits += 1;
        if (statusReadHits >= 2) {
          const err = new Error('EBUSY: resource busy or locked');
          err.code = 'EBUSY';
          throw err;
        }
      }
      return origReadFileSync.call(this, targetPath, ...rest);
    };
    let pullBusyRes;
    try {
      pullBusyRes = await configSync.runConfigSync({ action: 'pull' }, { stateDir: stateBusy, settingsPath: busySettingsPath });
    } finally {
      fs.readFileSync = origReadFileSync;
    }

    assert.equal(pullBusyRes.ok, false, '合并阶段读取本机 session_status_v1.json 失败时必须中止拉取');
    const preservedBusyDoc = JSON.parse(fs.readFileSync(busyStatusPath, 'utf8'));
    assert.equal(preservedBusyDoc.entries?.[SID_LOCAL]?.status, 'shipped', '本机独有的 SID_LOCAL 绝不可被远端单边快照覆写擦空');
    assert.equal(preservedBusyDoc.entries?.[SID_REMOTE], undefined);
    assert.equal(collector.getPluginSettings({ agDir: stateBusy }).panelLanguage, 'zh-CN', '失败后外层快照回滚必须恢复已写的前序配置节');

    const corruptSettingsPath = path.join(stateCorrupt, 'custom_plan_v1.json');
    const corruptStatusPath = path.join(stateCorrupt, 'session_status_v1.json');
    collector.savePluginSettings({ panelLanguage: 'zh-CN' }, { agDir: stateCorrupt });
    configSync.saveSyncSettings({ provider: 'folder', enabled: true, folderPath: syncFolder }, { stateDir: stateCorrupt, settingsPath: corruptSettingsPath });
    fs.writeFileSync(corruptStatusPath, '{corrupted_local_status_json', 'utf8');

    const pullCorruptRes = await configSync.runConfigSync({ action: 'pull' }, { stateDir: stateCorrupt, settingsPath: corruptSettingsPath });
    assert.equal(pullCorruptRes.ok, false, '本机已存在但损坏的 session_status_v1.json 不得静默回退为空基线覆写');
    assert.equal(fs.readFileSync(corruptStatusPath, 'utf8'), '{corrupted_local_status_json');
  } finally {
    fs.rmSync(stateBusy, { recursive: true, force: true });
    fs.rmSync(stateCorrupt, { recursive: true, force: true });
    fs.rmSync(syncFolder, { recursive: true, force: true });
  }
});

test('27. [Audit F-04] IDE Bridge /get-settings 无条件剥离客户端路径覆盖参数，且超深嵌套 (>8) 原型键被安全截断', async () => {
  const { createIdeBridge } = require('../lib/ide-bridge');
  const trustedDir = makeTmpDir('ag-audit-f04-trusted-');
  const evilDir = makeTmpDir('ag-audit-f04-evil-');
  try {
    const SID_TRUSTED = 'f0411111-1111-4111-8111-111111111111';
    const SID_EVIL = 'f0422222-2222-4222-8222-222222222222';

    collector.savePluginSettings({
      panelLanguage: 'ja',
      sessionStatusMap: {
        [SID_TRUSTED]: { status: 'shipped', updatedAt: 1800400001000, source: 'manual' }
      }
    }, { agDir: trustedDir });
    collector.savePluginSettings({
      panelLanguage: 'fr',
      sessionStatusMap: {
        [SID_EVIL]: { status: 'blocked', updatedAt: 1800400002000, source: 'manual' }
      }
    }, { agDir: evilDir });

    const bridge = createIdeBridge({ agDir: trustedDir });
    try {
      const got = await bridge.dispatch('/get-settings', {
        settingsPath: path.join(evilDir, 'custom_plan_v1.json'),
        targetDir: evilDir,
        agDir: evilDir,
        stateDir: evilDir,
        homeDir: evilDir
      });
      assert.equal(got.panelLanguage, 'ja', '/get-settings 必须读取服务端受信任目录而非客户端注入路径');
      assert.equal(got.sessionStatusMap?.[SID_TRUSTED]?.status, 'shipped');
      assert.equal(got.sessionStatusMap?.[SID_EVIL], undefined);
    } finally {
      bridge.dispose();
    }

    let deepObj = Object.create(null);
    deepObj['__proto__'] = { polluted: true };
    deepObj.constructor = { evil: true };
    deepObj.leaf = 'unreachable';
    let deepArr = [deepObj];
    for (let d = 0; d < 10; d += 1) {
      deepObj = { nested: deepObj };
      deepArr = [deepArr];
    }

    const stripped = collector.stripClientSettingsPathOverrides({
      homeDir: evilDir,
      settingsPath: path.join(evilDir, 'custom_plan_v1.json'),
      targetDir: evilDir,
      agDir: evilDir,
      stateDir: evilDir,
      deepObjectPayload: deepObj,
      deepArrayPayload: deepArr
    });

    assert.equal('homeDir' in stripped, false);
    assert.equal('settingsPath' in stripped, false);
    assert.equal('targetDir' in stripped, false);
    assert.equal('agDir' in stripped, false);
    assert.equal('stateDir' in stripped, false);

    let cursorObj = stripped.deepObjectPayload;
    while (cursorObj && typeof cursorObj === 'object' && 'nested' in cursorObj) {
      cursorObj = cursorObj.nested;
    }
    assert.deepEqual(cursorObj, {}, '超过深度 8 的嵌套对象必须截断为空对象以防原型污染键逃逸');

    let cursorArr = stripped.deepArrayPayload;
    while (Array.isArray(cursorArr) && cursorArr.length > 0) {
      cursorArr = cursorArr[0];
    }
    assert.deepEqual(cursorArr, [], '超过深度 8 的嵌套数组必须截断为空数组');
  } finally {
    fs.rmSync(trustedDir, { recursive: true, force: true });
    fs.rmSync(evilDir, { recursive: true, force: true });
  }
});

test('28. [Audit F-05] 无 bootSettings 启动窗口在 /get-settings 返回前手动修改单条状态，恢复后完整保留历史磁盘状态表', async () => {
  const SID_HIST_1 = 'f0511111-1111-4111-8111-111111111111';
  const SID_HIST_2 = 'f0522222-2222-4222-8222-222222222222';
  const SID_HIST_3 = 'f0533333-3333-4333-8333-333333333333';
  const SID_NEW_MAN = 'f0544444-4444-4444-8444-444444444444';

  let releaseGetSettings = null;
  const h = createRendererPersistenceSandbox({
    bootSettings: undefined,
    getSettingsImpl: async () => {
      await new Promise((resolve) => { releaseGetSettings = resolve; });
      return {
        ok: true,
        autoSessionStatusEnabled: true,
        sessionStatusMapPersisted: true,
        sessionStatusMap: {
          [SID_HIST_1]: { status: 'completed', updatedAt: 1800500001000, source: 'auto', reason: 'completed' },
          [SID_HIST_2]: { status: 'shipped', updatedAt: 1800500002000, source: 'manual' },
          [SID_HIST_3]: { status: 'in_review', updatedAt: 1800500003000, source: 'auto', reason: 'bg_completed_unread' }
        }
      };
    },
    saveSettingsImpl: async () => ({ ok: true, sessionStatusOnly: true })
  });

  try {
    await waitUntil(() => typeof releaseGetSettings === 'function', 1000, 5);
    h.api.writeSessionStatusForTest(SID_NEW_MAN, 'todo', { source: 'manual' });
    assert.equal(h.api.readSessionStatusMapForTest()[SID_NEW_MAN]?.status, 'todo');

    releaseGetSettings();
    await waitUntil(() => h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore === true, 1000, 10);

    const finalMap = h.api.readSessionStatusMapForTest();
    assert.equal(finalMap[SID_NEW_MAN]?.status, 'todo', '启动期用户手动修改的状态必须保留');
    assert.equal(finalMap[SID_HIST_1]?.status, 'completed', '历史磁盘状态 1 不得因启动期单条手动修改而被整表跳过丢失');
    assert.equal(finalMap[SID_HIST_2]?.status, 'shipped', '历史磁盘状态 2 必须完整合并');
    assert.equal(finalMap[SID_HIST_3]?.status, 'in_review', '历史磁盘状态 3 必须完整合并');

    const storedLs = JSON.parse(h.localStorage.getItem('ag_session_status_map_v1') || '{}');
    assert.equal(Object.keys(storedLs).length, 4, '共享 localStorage 必须包含合并后的完整 4 条状态，防止广播冲掉其他窗口');
  } finally {
    h.api.dispose();
  }
});

test('29. [Audit F-06] 双窗口首次迁移透传 mergeSessionStatusMap:true 按条目与磁盘合并，且瞬态标记不落入 custom_plan_v1.json', async () => {
  const tmpSyncDir = makeTmpDir('ag-audit-f06-sync-');
  const tmpAsyncDir = makeTmpDir('ag-audit-f06-async-');
  try {
    const SID_FAST = 'f0611111-1111-4111-8111-111111111111';
    const SID_SLOW = 'f0622222-2222-4222-8222-222222222222';

    const capturedPayloads = [];
    const saveTasks = [];
    let releaseSlowGetSettings = null;
    const hSlow = createRendererPersistenceSandbox({
      bootSettings: undefined,
      initialLocalStorage: {
        ag_session_status_map_v1: JSON.stringify({
          [SID_SLOW]: { status: 'todo', updatedAt: 1800600001000, source: 'manual' }
        })
      },
      getSettingsImpl: async () => {
        await new Promise((resolve) => { releaseSlowGetSettings = resolve; });
        return {
          ok: true,
          autoSessionStatusEnabled: true,
          sessionStatusMapPersisted: false,
          sessionStatusMap: {},
          uiPreferences: {}
        };
      },
      saveSettingsImpl: async (payload) => {
        const task = collector.savePluginSettingsAsync(payload, { agDir: tmpAsyncDir });
        saveTasks.push(task);
        const res = await task;
        capturedPayloads.push(payload);
        return res;
      }
    });

    try {
      await waitUntil(() => typeof releaseSlowGetSettings === 'function', 1000, 5);
      await collector.savePluginSettingsAsync({
        sessionStatusPatch: {
          upsert: {
            [SID_FAST]: { status: 'completed', updatedAt: 1800600005000, source: 'auto', reason: 'completed' }
          }
        }
      }, { agDir: tmpAsyncDir });

      releaseSlowGetSettings();
      await waitUntil(() => capturedPayloads.some((p) => p && p.sessionStatusMap), 1500, 10);
      await Promise.all(saveTasks);
      const migPayload = capturedPayloads.find((p) => p && p.sessionStatusMap);
      assert.equal(migPayload.mergeSessionStatusMap, true, '首次磁盘迁移载荷必须携带 mergeSessionStatusMap: true');

      const asyncDiskSettings = collector.getPluginSettings({ agDir: tmpAsyncDir });
      assert.equal(asyncDiskSettings.sessionStatusMap?.[SID_FAST]?.status, 'completed', '慢窗口首次迁移不得抹掉快窗口已先落盘的自动态');
      assert.equal(asyncDiskSettings.sessionStatusMap?.[SID_SLOW]?.status, 'todo', '慢窗口自身的待迁移本地状态必须一并落盘');

      const asyncCustomPlanRaw = JSON.parse(fs.readFileSync(collector.getCustomPlanPath(tmpAsyncDir), 'utf8'));
      assert.equal('mergeSessionStatusMap' in asyncCustomPlanRaw, false);
      assert.equal('mergeSessionStatusMap' in (asyncCustomPlanRaw.uiPreferences || {}), false, '瞬态标记不得写入 custom_plan_v1.json');

      collector.savePluginSettings({
        sessionStatusPatch: {
          upsert: {
            [SID_FAST]: { status: 'in_review', updatedAt: 1800600006000, source: 'auto', reason: 'bg_completed_unread' }
          }
        }
      }, { agDir: tmpSyncDir });
      const syncMigRes = collector.savePluginSettings({
        sessionStatusMap: {
          [SID_SLOW]: { status: 'shipped', updatedAt: 1800600002000, source: 'manual' }
        },
        mergeSessionStatusMap: true,
        uiPreferences: { mergeSessionStatusMap: true, panelLanguage: 'zh-CN' }
      }, { agDir: tmpSyncDir });
      assert.equal(syncMigRes.ok, true);
      const syncDiskSettings = collector.getPluginSettings({ agDir: tmpSyncDir });
      assert.equal(syncDiskSettings.sessionStatusMap?.[SID_FAST]?.status, 'in_review');
      assert.equal(syncDiskSettings.sessionStatusMap?.[SID_SLOW]?.status, 'shipped');
      const syncCustomPlanRaw = JSON.parse(fs.readFileSync(collector.getCustomPlanPath(tmpSyncDir), 'utf8'));
      assert.equal('mergeSessionStatusMap' in (syncCustomPlanRaw.uiPreferences || {}), false);
    } finally {
      hSlow.api.dispose();
    }
  } finally {
    fs.rmSync(tmpSyncDir, { recursive: true, force: true });
    fs.rmSync(tmpAsyncDir, { recursive: true, force: true });
  }
});

test('30. [Audit F-07 & F-09] Electron+Live 双栖热更新模式卸载触发 keepalive 合并救援，且批量改状态联动失效快照缓存并阻断读错覆写', async () => {
  const tmpBatchDir = makeTmpDir('ag-audit-f09-batch-');
  try {
    const SID_DUAL_INFLIGHT = 'f0711111-1111-4111-8111-111111111111';
    const SID_DUAL_PENDING = 'f0722222-2222-4222-8222-222222222222';
    const SID_BATCH = 'f0911111-1111-4111-8111-111111111111';

    const dualFetchCalls = [];
    let releaseDualPrimary = null;
    let ipcSaveCalled = 0;

    const hDual = createRendererPersistenceSandbox({
      bootSettings: {
        ok: true,
        autoSessionStatusEnabled: true,
        sessionStatusMapPersisted: true,
        sessionStatusMap: {}
      },
      getSettingsImpl: async () => ({
        ok: true,
        autoSessionStatusEnabled: true,
        sessionStatusMapPersisted: true,
        sessionStatusMap: {}
      }),
      saveSettingsImpl: async () => {
        ipcSaveCalled += 1;
        return { ok: true, sessionStatusOnly: true };
      },
      liveBridge: {
        port: 45997,
        token: 'dual-hot-token',
        version: core.VERSION || '1.1.74'
      },
      fetchImpl: async (url, opts) => {
        dualFetchCalls.push({ url: String(url), opts: { ...(opts || {}) } });
        if (String(url).endsWith('/get-settings')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              autoSessionStatusEnabled: true,
              sessionStatusMapPersisted: true,
              sessionStatusMap: {}
            })
          };
        }
        if (dualFetchCalls.filter((c) => c.url.endsWith('/save-settings')).length === 1) {
          await new Promise((resolve) => { releaseDualPrimary = resolve; });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, sessionStatusOnly: true })
        };
      }
    });

    try {
      hDual.sandbox.__AGContextMeterHotReloadContext = { preferLiveHost: true };
      await new Promise((r) => setTimeout(r, 30));

      hDual.api.writeSessionStatusForTest(SID_DUAL_INFLIGHT, 'completed', { source: 'auto', reason: 'completed' });
      const inFlightP = hDual.api.flushPendingSessionStatusPatchForTest();
      await waitUntil(() => dualFetchCalls.some((c) => c.url.endsWith('/save-settings')), 1000, 5);
      assert.equal(ipcSaveCalled, 0, '双栖热更新优先模式下写盘实际走 Live HTTP fetch');

      hDual.api.writeSessionStatusForTest(SID_DUAL_PENDING, 'paused', { source: 'auto', reason: 'paused_resume' });
      hDual.sandbox.dispatchEvent(new hDual.sandbox.CustomEvent('pagehide'));

      const keepaliveRescues = dualFetchCalls.filter((c) => c.url.endsWith('/save-settings') && c.opts.keepalive === true);
      assert.equal(keepaliveRescues.length, 1, '双栖模式下卸载必须触发 keepalive:true 合并救援');
      assert.equal(keepaliveRescues[0].opts.body.includes(SID_DUAL_INFLIGHT), true, '救援请求必须合并在飞非 keepalive 条目');
      assert.equal(keepaliveRescues[0].opts.body.includes(SID_DUAL_PENDING), true, '救援请求必须合并待发条目');

      releaseDualPrimary?.();
      await inFlightP;
    } finally {
      hDual.api.dispose();
    }

    collector.savePluginSettings({
      sessionStatusMap: {
        [SID_BATCH]: { status: 'in_review', updatedAt: 1800900001000, source: 'manual' }
      }
    }, { agDir: tmpBatchDir });

    const warmed = collector.getPluginSettings({ agDir: tmpBatchDir });
    assert.equal(warmed.sessionStatusMap?.[SID_BATCH]?.status, 'in_review');

    const batchRes = sessionBatch.batchSetStatus(
      { sessionIds: [SID_BATCH], status: 'completed' },
      { stateDir: tmpBatchDir, statusStoreDir: tmpBatchDir }
    );
    assert.equal(batchRes.ok, true);

    const afterBatch = collector.getPluginSettings({ agDir: tmpBatchDir });
    assert.equal(afterBatch.sessionStatusMap?.[SID_BATCH]?.status, 'completed', '批量修改同字节长度状态后 collector 缓存必须立即联动失效');

    const storePath = collector.getSessionStatusStorePath(tmpBatchDir);
    const busyBatchFs = {
      ...fs,
      existsSync: (p) => fs.existsSync(p),
      readFileSync: (p, ...rest) => {
        if (path.resolve(String(p)) === path.resolve(storePath)) {
          const e = new Error('EBUSY: batch read locked');
          e.code = 'EBUSY';
          throw e;
        }
        return fs.readFileSync(p, ...rest);
      }
    };
    const busySaveRes = sessionBatch.batchSetStatus(
      { sessionIds: ['f0922222-2222-4222-8222-222222222222'], status: 'todo' },
      { stateDir: tmpBatchDir, statusStoreDir: tmpBatchDir, fs: busyBatchFs }
    );
    assert.equal(
      Boolean(busySaveRes.ok === false || busySaveRes.statusStoreSyncError),
      true,
      'sessionBatch 遇到非 ENOENT 读错时必须中止状态文件写入而非回退空表覆盖'
    );
    assert.equal(collector.getPluginSettings({ agDir: tmpBatchDir }).sessionStatusMap?.[SID_BATCH]?.status, 'completed');
  } finally {
    fs.rmSync(tmpBatchDir, { recursive: true, force: true });
  }
});
