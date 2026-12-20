'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const hostTransport = require('../src/renderer/host-transport.js');
const pluginGateMod = require('../src/renderer/plugin-gate.js');
const quotaScrollGuardMod = require('../src/renderer/quota-scroll-guard.js');
const uiFeedbackMod = require('../src/renderer/ui-feedback.js');
const reqSortMod = require('../src/renderer/req-sort-dropdown.js');

const ROOT = path.resolve(__dirname, '..');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeTimerHub() {
  let nextId = 1;
  const active = new Map();
  let createdCount = 0;
  let clearedCount = 0;
  return {
    setTimeout(fn, ms) {
      const id = nextId++;
      createdCount += 1;
      active.set(id, { id, fn, ms });
      return id;
    },
    clearTimeout(id) {
      if (active.delete(id)) {
        clearedCount += 1;
      }
    },
    fireAll() {
      const list = Array.from(active.values());
      for (const item of list) {
        active.delete(item.id);
        item.fn();
      }
    },
    get activeCount() { return active.size; },
    get createdCount() { return createdCount; },
    get clearedCount() { return clearedCount; }
  };
}

function createLightDomMock({ width = 1280, height = 800 } = {}) {
  const winListeners = [];
  const docListeners = [];

  class FakeClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...items) {
      items.forEach((c) => { if (c) this.set.add(c); });
      this.el._className = Array.from(this.set).join(' ');
    }
    remove(...items) {
      items.forEach((c) => this.set.delete(c));
      this.el._className = Array.from(this.set).join(' ');
    }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.el._className = Array.from(this.set).join(' ');
      return this.set.has(c);
    }
    contains(c) {
      return this.set.has(c);
    }
  }

  class FakeElement {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this._className = '';
      this.classList = new FakeClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.isConnected = true;
      this.offsetWidth = 0;
      this.offsetHeight = 0;
      this._rect = { left: 20, top: 20, right: 160, bottom: 46, width: 140, height: 26 };
      this._textContent = '';
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) {
      this.classList.set = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this._className = Array.from(this.classList.set).join(' ');
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) { this.attrs.delete(k); }
    getBoundingClientRect() { return { ...this._rect }; }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    addEventListener(type, fn, options) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push({ fn, options });
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((it) => it.fn !== fn));
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        target: ev.target || this,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) {
            p.push(cur);
            cur = cur.parentNode || null;
          }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const item of (cur.listeners.get(event.type) || []).slice()) {
          item.fn(event);
        }
        cur = cur.parentNode;
      }
      return event;
    }
    querySelector(sel) {
      const all = this.querySelectorAll(sel);
      return all[0] || null;
    }
    querySelectorAll(sel) {
      const out = [];
      const match = (el) => {
        if (sel.startsWith('#')) return el.id === sel.slice(1);
        if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
        return el.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (node) => {
        for (const ch of node.children) {
          if (match(ch)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new FakeElement(tag, doc, 1); },
    createElementNS(_ns, tag) { return new FakeElement(tag, doc, 1); },
    getElementById(id) {
      return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`);
    },
    addEventListener(type, fn, options) {
      docListeners.push({ type, fn, options });
    },
    removeEventListener(type, fn) {
      for (let i = docListeners.length - 1; i >= 0; i--) {
        if (docListeners[i].type === type && docListeners[i].fn === fn) {
          docListeners.splice(i, 1);
        }
      }
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        target: ev.target || doc.body,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; }
      };
      for (const item of docListeners.slice()) {
        if (item.type === event.type) item.fn(event);
      }
      return event;
    }
  };
  doc.documentElement = new FakeElement('html', doc, 1);
  doc.documentElement.clientWidth = width;
  doc.documentElement.clientHeight = height;
  doc.head = new FakeElement('head', doc, 1);
  doc.body = new FakeElement('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: width,
    innerHeight: height,
    addEventListener(type, fn, options) {
      winListeners.push({ type, fn, options });
    },
    removeEventListener(type, fn) {
      for (let i = winListeners.length - 1; i >= 0; i--) {
        if (winListeners[i].type === type && winListeners[i].fn === fn) {
          winListeners.splice(i, 1);
        }
      }
    }
  };

  return { doc, win, winListeners, docListeners, FakeElement };
}

test('W5-A host-transport: 只读并发 Single-Flight 合并，不同签名与写操作/强制刷新绝不合并', async () => {
  const prevTransport = globalThis.__AGContextMeterHostTransport;
  const invokeLog = [];
  const pendingByCall = [];

  globalThis.__AGContextMeterHostTransport = {
    capabilities: { ...hostTransport.DEFAULT_DESKTOP_HOST_CAPABILITIES },
    invoke(route, body, opts) {
      const d = createDeferred();
      invokeLog.push({ route, body, opts });
      pendingByCall.push(d);
      return d.promise;
    }
  };

  try {
    // 1. 相同只读路由 + 键序不同的等价参数并发调用 -> 合并为 1 次底层调用
    const p1 = hostTransport.invokeHostTransport('/get-settings', { scope: 'panel', includeMeta: true });
    const p2 = hostTransport.invokeHostTransport('/get-settings', { includeMeta: true, scope: 'panel' });
    assert.equal(invokeLog.length, 1, '等价只读并发请求必须复用到同一次底层传输');

    // 不同参数签名不合并
    const p3 = hostTransport.invokeHostTransport('/get-settings', { scope: 'host' });
    assert.equal(invokeLog.length, 2, '不同参数的只读请求应独立发出');

    pendingByCall[0].resolve({ ok: true, seq: 1 });
    pendingByCall[1].resolve({ ok: true, seq: 2 });
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.deepEqual(r1, { ok: true, seq: 1 });
    assert.deepEqual(r2, { ok: true, seq: 1 });
    assert.deepEqual(r3, { ok: true, seq: 2 });

    // 完成后立即从在途表移除，下一次顺序请求重新拉取
    assert.equal(hostTransport.getHostTransportSingleFlightStats().inFlightSize, 0, '完成后在途表必须清空');
    const p4 = hostTransport.invokeHostTransport('/get-settings', { scope: 'panel', includeMeta: true });
    assert.equal(invokeLog.length, 3, '在途请求完成后下一次相同只读请求必须发出新请求');
    pendingByCall[2].resolve({ ok: true, seq: 3 });
    assert.deepEqual(await p4, { ok: true, seq: 3 });

    // 2. 写操作绝不合并
    const w1 = hostTransport.invokeHostTransport('/save-settings', { theme: 'dark' });
    const w2 = hostTransport.invokeHostTransport('/save-settings', { theme: 'dark' });
    assert.equal(invokeLog.length, 5, '写操作 /save-settings 并发时绝不能合并');
    pendingByCall[3].resolve({ ok: true, w: 1 });
    pendingByCall[4].resolve({ ok: true, w: 2 });
    assert.deepEqual(await Promise.all([w1, w2]), [{ ok: true, w: 1 }, { ok: true, w: 2 }]);

    // 3. 带 force/refresh 标记或 bypassSingleFlight 的请求绝不合并
    const f1 = hostTransport.invokeHostTransport('/quota', { force: true });
    const f2 = hostTransport.invokeHostTransport('/quota', { force: true });
    assert.equal(invokeLog.length, 7, '带 force:true 的刷新请求不得合并');
    pendingByCall[5].resolve({ ok: true, f: 1 });
    pendingByCall[6].resolve({ ok: true, f: 2 });
    await Promise.all([f1, f2]);
  } finally {
    hostTransport.clearHostTransportInFlight();
    if (prevTransport === undefined) delete globalThis.__AGContextMeterHostTransport;
    else globalThis.__AGContextMeterHostTransport = prevTransport;
  }
});

test('W5-A host-transport: 完成、异常、AbortController 与超时下 100% 清理定时器，无悬挂句柄', async () => {
  const prevTransport = globalThis.__AGContextMeterHostTransport;
  const timers = createFakeTimerHub();
  const deferreds = [];
  const signals = [];

  globalThis.__AGContextMeterHostTransport = {
    capabilities: { ...hostTransport.DEFAULT_DESKTOP_HOST_CAPABILITIES },
    invoke(_route, _body, opts) {
      const d = createDeferred();
      deferreds.push(d);
      signals.push(opts?.signal || null);
      return d.promise;
    }
  };

  try {
    // A. 正常完成：timer 立即 clearTimeout
    const pOk = hostTransport.invokeHostTransport('/plugin-state', {}, {
      timeoutMs: 3000,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    assert.equal(timers.activeCount, 1);
    deferreds[0].resolve({ ok: true, enabled: true });
    assert.deepEqual(await pOk, { ok: true, enabled: true });
    assert.equal(timers.activeCount, 0, '请求完成后超时定时器必须清理');

    // B. 异常拒绝：timer 立即 clearTimeout 且在途表清空
    const pErr = hostTransport.invokeHostTransport('/plugin-state', {}, {
      timeoutMs: 3000,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    assert.equal(timers.activeCount, 1);
    deferreds[1].reject(new Error('IPC_FAIL'));
    await assert.rejects(pErr, /IPC_FAIL/);
    assert.equal(timers.activeCount, 0, '请求异常后超时定时器必须清理');
    assert.equal(hostTransport.getHostTransportSingleFlightStats().inFlightSize, 0);

    // C. 两个并发等待者：仅一方 abort 不打断另一方；双方各自 timer 全部清理
    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const shared1 = hostTransport.invokeHostTransport('/host-theme', { k: 1 }, {
      signal: ac1.signal,
      timeoutMs: 5000,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    const shared2 = hostTransport.invokeHostTransport('/host-theme', { k: 1 }, {
      signal: ac2.signal,
      timeoutMs: 5000,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    assert.equal(deferreds.length, 3, '并发共享仅应创建 1 个底层调用');
    assert.equal(timers.activeCount, 2);

    ac1.abort();
    await assert.rejects(shared1, (err) => err.name === 'AbortError');
    assert.equal(timers.activeCount, 1, '取消者 timer 应立即清理');
    assert.equal(signals[2]?.aborted, false, '尚有其他等待者时不得中止底层共享请求');

    deferreds[2].resolve({ ok: true, theme: 'dark' });
    assert.deepEqual(await shared2, { ok: true, theme: 'dark' });
    assert.equal(timers.activeCount, 0);

    // D. 唯一等待者超时：抛出 TimeoutError 并中止底层 controller，timer 归零
    const pTimeout = hostTransport.invokeHostTransport('/accounts-overview', {}, {
      timeoutMs: 1200,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    assert.equal(timers.activeCount, 1);
    timers.fireAll();
    await assert.rejects(pTimeout, (err) => err.name === 'TimeoutError');
    assert.equal(timers.activeCount, 0);
    assert.equal(signals[3]?.aborted, true, '唯一等待者超时后应中止底层请求');
    assert.equal(hostTransport.getHostTransportSingleFlightStats().activeTimers, 0);
    assert.equal(hostTransport.getHostTransportSingleFlightStats().inFlightSize, 0);
  } finally {
    hostTransport.clearHostTransportInFlight();
    if (prevTransport === undefined) delete globalThis.__AGContextMeterHostTransport;
    else globalThis.__AGContextMeterHostTransport = prevTransport;
  }
});

test('W5-A plugin-gate & quota-scroll-guard: 被动监听、隐藏态静默与幂等降噪', async () => {
  // 1. plugin-gate 隐藏态静默 + 状态未变幂等不重跑 mount/dispose
  let pageHidden = true;
  let fetchCalls = 0;
  let mountCalls = 0;
  let disposeCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    isPageHidden: () => pageHidden,
    fetchState: async () => {
      fetchCalls += 1;
      return { enabled: true };
    }
  });
  gate.register('test-mod', {
    mount: () => { mountCalls += 1; },
    dispose: () => { disposeCalls += 1; }
  });

  const hiddenPoll = await gate.pollOnce();
  assert.equal(hiddenPoll.skipped, true);
  assert.equal(hiddenPoll.reason, 'page_hidden');
  assert.equal(fetchCalls, 0, 'document.visibilityState === hidden 时 pollOnce 必须跳过查询');
  assert.equal(gate.getStatus().skippedHiddenPolls, 1);

  // 状态未变幂等调用
  const noopEnable = gate.setEnabled(true);
  assert.equal(noopEnable.changed, false);
  assert.equal(mountCalls, 0);
  assert.equal(disposeCalls, 0);

  // 可见后正常拉取，状态相同仍不触发多余 mount/dispose
  pageHidden = false;
  const visiblePoll = await gate.pollOnce();
  assert.equal(visiblePoll.ok, true);
  assert.equal(visiblePoll.changed, false);
  assert.equal(fetchCalls, 1);
  assert.equal(mountCalls, 0);
  assert.equal(disposeCalls, 0);

  // 切到 false 再重复调用 false：仅执行一次 dispose
  assert.equal(gate.setEnabled(false).changed, true);
  assert.equal(gate.setEnabled(false).changed, false);
  assert.equal(disposeCalls, 1);
  gate.destroy();

  // 2. quota-scroll-guard 被动监听全覆盖 + 隐藏态跳过 DOM 扫描 + 幂等无多余 scrollTop 写入
  const listenerLog = [];
  const docListenerLog = [];
  let scrollTopWrites = 0;
  let curScrollTop = 180;
  let guardHidden = false;
  let resolveCount = 0;

  const fakeScrollNode = {
    scrollHeight: 1200,
    clientHeight: 400,
    get scrollTop() { return curScrollTop; },
    set scrollTop(v) {
      scrollTopWrites += 1;
      curScrollTop = v;
    },
    addEventListener(type, fn, opts) {
      listenerLog.push({ type, fn, opts, removed: false });
    },
    removeEventListener(type, fn) {
      for (const it of listenerLog) {
        if (it.type === type && it.fn === fn) it.removed = true;
      }
    }
  };

  const fakeDoc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener(type, fn, opts) {
      docListenerLog.push({ type, fn, opts, removed: false });
    },
    removeEventListener(type, fn) {
      for (const it of docListenerLog) {
        if (it.type === type && it.fn === fn) it.removed = true;
      }
    }
  };

  const timers = createFakeTimerHub();
  const guard = quotaScrollGuardMod.createQuotaScrollGuard({
    document: fakeDoc,
    isPageHidden: () => guardHidden,
    resolveContainers: () => {
      resolveCount += 1;
      return [{ id: 'view-quota', node: fakeScrollNode }];
    },
    isPanelVisible: () => true,
    restoreStepsMs: [0, 200],
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout
  });

  guard.bindContainers();
  const registeredTypes = listenerLog.map((x) => x.type);
  for (const requiredEvt of ['scroll', 'wheel', 'touchstart', 'touchmove']) {
    const match = listenerLog.find((x) => x.type === requiredEvt);
    assert.ok(match, `quota-scroll-guard 必须绑定 ${requiredEvt} 监听`);
    assert.equal(match.opts?.passive, true, `${requiredEvt} 监听必须显式声明 { passive: true }`);
  }
  assert.ok(listenerLog.every((x) => x.opts?.passive === true), 'quota-scroll-guard 所有非阻断监听均应显式开启 passive');
  assert.equal(docListenerLog[0]?.type, 'visibilitychange');
  assert.equal(docListenerLog[0]?.opts?.passive, true);

  // 抓取快照后位置未变 -> applyRestoreOnce 幂等返回且 0 次 scrollTop 写入
  const snap = guard.captureSnapshot();
  const noopRestore = guard.applyRestoreOnce(snap, 'noop');
  assert.equal(noopRestore.applied, true);
  assert.equal(noopRestore.changed, false);
  assert.equal(noopRestore.writeCount, 0);
  assert.equal(scrollTopWrites, 0, '位置未变化时不得写入 scrollTop');

  // 宿主重置 scrollTop 到 0 -> 恢复写入 1 次
  curScrollTop = 0;
  const realRestore = guard.applyRestoreOnce(snap, 'redraw');
  assert.equal(realRestore.changed, true);
  assert.equal(realRestore.writeCount, 1);
  assert.equal(curScrollTop, 180);

  // 隐藏态下跳过 DOM 重扫与写入，且 visibilitychange 切入隐藏时自动停掉延迟定时器
  guard.armRestoreAfterRedraw(snap, 'redraw');
  assert.equal(timers.activeCount, 1);
  guardHidden = true;
  docListenerLog[0].fn();
  assert.equal(timers.activeCount, 0, '切入隐藏态后应立即清理挂起的延迟恢复定时器');

  const resolveBeforeHidden = resolveCount;
  assert.deepEqual(guard.captureSnapshot(), []);
  const hiddenRestore = guard.applyRestoreOnce(snap, 'hidden');
  assert.equal(hiddenRestore.applied, false);
  assert.equal(hiddenRestore.skippedReason, 'page_hidden');
  assert.equal(resolveCount, resolveBeforeHidden, '隐藏态期间不得触发容器 DOM 重扫');

  guard.destroy();
  assert.ok(listenerLog.every((x) => x.removed), 'destroy 后必须清理全部容器监听器');
  assert.ok(docListenerLog.every((x) => x.removed), 'destroy 后必须清理 visibilitychange 监听器');
});

test('W5-A req-sort-dropdown: 视口底部/右侧防溢出自动翻转与全键盘无障碍（Arrow/Home/End/Escape 归还焦点）', () => {
  // 1. 纯算法边界验证：底部溢出向上翻转、右侧溢出向左翻转
  const bottomRightPlacement = reqSortMod.computeReqSortMenuPlacement(
    { left: 1120, top: 750, right: 1260, bottom: 776, width: 140, height: 26 },
    { width: 184, height: 220 },
    { width: 1280, height: 800 }
  );
  assert.equal(bottomRightPlacement.placementY, 'top', '视口底部空间不足时应向上翻转');
  assert.equal(bottomRightPlacement.flipY, true);
  assert.equal(bottomRightPlacement.placementX, 'right', '视口右侧空间不足时应向左翻转右对齐');
  assert.equal(bottomRightPlacement.flipX, true);

  const topLeftPlacement = reqSortMod.computeReqSortMenuPlacement(
    { left: 24, top: 32, right: 164, bottom: 58, width: 140, height: 26 },
    { width: 184, height: 220 },
    { width: 1280, height: 800 }
  );
  assert.equal(topLeftPlacement.placementY, 'bottom');
  assert.equal(topLeftPlacement.flipY, false);
  assert.equal(topLeftPlacement.placementX, 'left');
  assert.equal(topLeftPlacement.flipX, false);

  // 2. 运行期 DOM 行为 + 键盘导航 + Escape 焦点归还 + 被动 resize/scroll 监听清理
  const { doc, win, winListeners } = createLightDomMock({ width: 1280, height: 800 });
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const selectedLog = [];
  const ctrl = reqSortMod.createReqSortDropdownController({
    document: doc,
    window: win,
    initialSort: 'time_desc',
    options: reqSortMod.REQ_SORT_EXTENDED_OPTIONS,
    onChange: (v) => selectedLog.push(v)
  });
  ctrl.mount(container);

  const trigger = container.querySelector('#btn-req-sort-trigger');
  const menu = container.querySelector('#req-sort-menu');
  // 模拟触发器位于视口右下角
  trigger._rect = { left: 1120, top: 748, right: 1260, bottom: 774, width: 140, height: 26 };
  menu._rect = { left: 0, top: 0, right: 184, bottom: 220, width: 184, height: 220 };

  // ArrowDown 打开菜单并验证视口翻转标记与被动重定位监听
  trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(ctrl.getState().open, true);
  assert.equal(menu.getAttribute('data-placement-y'), 'top');
  assert.equal(menu.getAttribute('data-placement-x'), 'right');
  assert.equal(menu.classList.contains('is-flip-up'), true);
  assert.equal(menu.classList.contains('is-align-right'), true);
  assert.ok(winListeners.some((l) => l.type === 'resize' && l.options?.passive === true), 'resize 重算监听必须开启 passive');
  assert.ok(winListeners.some((l) => l.type === 'scroll' && l.options?.passive === true), 'scroll 重算监听必须开启 passive');

  // ArrowDown / ArrowUp / End / Home 键盘导航与 aria-activedescendant 联动
  trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(ctrl.getState().highlightedIndex, 1);
  assert.equal(trigger.getAttribute('aria-activedescendant'), 'req-sort-menu-opt-1');

  trigger.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(ctrl.getState().highlightedIndex, reqSortMod.REQ_SORT_EXTENDED_OPTIONS.length - 1);
  assert.equal(trigger.getAttribute('aria-activedescendant'), `req-sort-menu-opt-${reqSortMod.REQ_SORT_EXTENDED_OPTIONS.length - 1}`);

  trigger.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(ctrl.getState().highlightedIndex, 0);
  assert.equal(trigger.getAttribute('aria-activedescendant'), 'req-sort-menu-opt-0');

  trigger.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(ctrl.getState().highlightedIndex, reqSortMod.REQ_SORT_EXTENDED_OPTIONS.length - 1, '首项按 ArrowUp 应循环到末项');

  // 焦点移走后按 Escape：关闭菜单、归还焦点给触发按钮、解绑窗口监听
  doc.activeElement = doc.body;
  const escEvent = menu.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(escEvent.defaultPrevented, true);
  assert.equal(escEvent.stopped, true, 'Escape 关闭弹层应阻止冒泡以免误关外层详情');
  assert.equal(ctrl.getState().open, false);
  assert.equal(doc.activeElement, trigger, 'Escape 关闭弹层后必须归还触发按钮焦点');
  assert.equal(trigger.getAttribute('aria-activedescendant'), null);
  assert.equal(winListeners.length, 0, '关闭菜单后必须移除 resize/scroll 监听');

  // 再次键盘打开并 Enter 选中第 2 项
  trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  trigger.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(ctrl.getState().value, 'time_asc');
  assert.deepEqual(selectedLog, ['time_asc']);
  assert.equal(doc.activeElement, trigger);

  ctrl.destroy();
});

test('W5-A GPU 合成层动效、prefers-reduced-motion 降级、隐藏态暂停及全局样式/词条防卫', async () => {
  // 1. 静态 CSS 核验：GPU 合成层 transform translate3d/scale + opacity + reduced-motion + hidden pause
  const fbCss = uiFeedbackMod.AG_UI_FEEDBACK_CSS;
  assert.match(fbCss, /translate3d\(/, 'ui-feedback 必须采用 GPU 合成层 translate3d');
  assert.match(fbCss, /scale\(0\.97\)/, 'ui-feedback 按压态应使用 GPU scale');
  assert.match(fbCss, /animation-play-state:\s*paused\s*!important/, 'ui-feedback 必须包含后台隐藏态动画暂停规则');
  assert.match(fbCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'ui-feedback 必须包含 prefers-reduced-motion 降级');
  assert.match(fbCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*animation:\s*none\s*!important/, 'reduced-motion 必须禁用旋转与浮层动画');

  const sortCss = reqSortMod.REQ_SORT_CSS;
  assert.match(sortCss, /translate3d\(/, 'req-sort-dropdown 必须采用 GPU 合成层 translate3d');
  assert.match(sortCss, /scale\(0\.98\)/, 'req-sort-dropdown 弹层动效应使用 GPU scale');
  assert.match(sortCss, /animation-play-state:\s*paused\s*!important/, 'req-sort-dropdown 必须支持后台隐藏态动画暂停');
  assert.match(sortCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*animation:\s*none\s*!important/, 'req-sort-dropdown reduced-motion 必须禁用过渡与动画');

  // 2. 运行时校验：syncUiFeedbackVisibilityState 幂等同步 + agSpinRefreshIcon 隐藏态暂停与恢复
  const { doc, docListeners } = createLightDomMock();
  assert.equal(uiFeedbackMod.syncUiFeedbackVisibilityState(doc), false);
  assert.equal(doc.documentElement.getAttribute('data-ag-page-hidden'), 'false');
  assert.equal(doc.documentElement.classList.contains('ag-page-hidden'), false);
  const visListener = docListeners.find((l) => l.type === 'visibilitychange');
  assert.ok(visListener, '应自动注册 visibilitychange 监听');
  assert.equal(visListener.options?.passive, true, 'ui-feedback visibilitychange 监听必须为 passive');

  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(doc.documentElement.getAttribute('data-ag-page-hidden'), 'true');
  assert.equal(doc.documentElement.classList.contains('ag-page-hidden'), true);

  // 验证 agSpinRefreshIcon 使用 translate3d 且响应隐藏态暂停/恢复
  let capturedKeyframes = null;
  let pausedCount = 0;
  let playedCount = 0;
  let animObj = null;
  const fakeSvg = {
    isConnected: true,
    animate(keyframes) {
      capturedKeyframes = keyframes;
      animObj = {
        pause() { pausedCount += 1; },
        play() { playedCount += 1; },
        onfinish: null,
        oncancel: null
      };
      return animObj;
    }
  };
  const fakeBtn = {
    ownerDocument: doc,
    classList: { add() {}, remove() {} },
    querySelector: () => fakeSvg
  };

  doc.hidden = false;
  doc.visibilityState = 'visible';
  const spinPromise = uiFeedbackMod.agSpinRefreshIcon(fakeBtn, null);
  assert.ok(Array.isArray(capturedKeyframes) && capturedKeyframes[0].transform.includes('translate3d('), '刷新旋转关键帧必须使用 translate3d');
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pausedCount, 1, '页面隐藏时旋转动画应自动 pause');

  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(playedCount, 1, '页面恢复可见时旋转动画应自动 play');
  animObj.onfinish();
  await spinPromise;

  // 3. 全局红线防卫：禁止 font-weight >= 600 / bold、刺眼亮紫色硬编码与违禁词条
  const targetFiles = [
    'src/renderer/host-transport.js',
    'src/renderer/plugin-gate.js',
    'src/renderer/quota-scroll-guard.js',
    'src/renderer/ui-feedback.js',
    'src/renderer/req-sort-dropdown.js',
    'tests/meter-wave5a-transport-feedback-perf.test.js'
  ];
  const forbiddenWordRe = new RegExp('(\\u9a7e\\u9a76\\u8231|cock\\x70it|\\u5723\\u8bde)', 'i');
  const heavyFontRe = /font-weight\s*:\s*(?:bold|[6-9]\d{2})\b/i;
  const neonPurpleRe = /#(?:a855f7|9333ea|c084fc|d946ef|e879f9|ff00ff)\b/i;

  for (const rel of targetFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(forbiddenWordRe.test(content), false, `${rel} 不得包含违禁词条`);
    if (rel.startsWith('src/')) {
      assert.equal(heavyFontRe.test(content), false, `${rel} 不得包含 font-weight >= 600 或 bold`);
      assert.equal(neonPurpleRe.test(content), false, `${rel} 不得硬编码刺眼亮紫色`);
    }
  }
});
