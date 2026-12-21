'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pluginGateMod = require('../src/renderer/plugin-gate.js');
const quotaScrollGuardMod = require('../src/renderer/quota-scroll-guard.js');

const ROOT = path.resolve(__dirname, '..');

function createHarness() {
  let rafSeq = 1;
  let timerSeq = 1;
  let intervalSeq = 1;
  let nowMs = 10000;

  const rafQueue = new Map();
  const timeoutQueue = new Map();
  const intervalQueue = new Map();
  const docListeners = [];
  const activeObservers = new Set();

  let rafScheduledCount = 0;
  let rafCancelledCount = 0;
  let intervalCreatedCount = 0;
  let intervalClearedCount = 0;
  let timeoutCreatedCount = 0;
  let timeoutClearedCount = 0;

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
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
    dispatchVisibility(nextState) {
      doc.visibilityState = nextState;
      doc.hidden = nextState === 'hidden';
      for (const item of docListeners.slice()) {
        if (item.type === 'visibilitychange') {
          item.fn({ type: 'visibilitychange', target: doc });
        }
      }
    }
  };

  function createAttrTarget(id) {
    const attrs = new Map();
    const writes = [];
    return {
      id,
      attrs,
      writes,
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        const val = String(v);
        attrs.set(k, val);
        writes.push({ key: k, value: val });
      },
      removeAttribute(k) {
        attrs.delete(k);
      }
    };
  }

  doc.documentElement = createAttrTarget('html-root');

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observing = false;
      this.observeCount = 0;
      this.disconnectCount = 0;
      this.target = null;
      this.config = null;
    }
    observe(target, config) {
      this.observing = true;
      this.target = target;
      this.config = config;
      this.observeCount += 1;
      activeObservers.add(this);
    }
    disconnect() {
      this.observing = false;
      this.disconnectCount += 1;
      activeObservers.delete(this);
    }
    trigger(records = []) {
      if (this.observing) {
        this.cb(records, this);
      }
    }
    triggerRaw(records = []) {
      this.cb(records, this);
    }
  }

  const createdObservers = [];
  function TrackedMutationObserver(cb) {
    const obs = new FakeMutationObserver(cb);
    createdObservers.push(obs);
    return obs;
  }

  function requestAnimationFrame(cb) {
    const id = rafSeq++;
    rafScheduledCount += 1;
    rafQueue.set(id, cb);
    return id;
  }

  function cancelAnimationFrame(id) {
    if (rafQueue.delete(id)) {
      rafCancelledCount += 1;
    }
  }

  function flushOneRafBatch() {
    const pending = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of pending) {
      cb(nowMs);
    }
    return pending.length;
  }

  function setTimeoutMock(fn, ms) {
    const id = timerSeq++;
    timeoutCreatedCount += 1;
    timeoutQueue.set(id, { id, fn, ms });
    return id;
  }

  function clearTimeoutMock(id) {
    if (timeoutQueue.delete(id)) {
      timeoutClearedCount += 1;
    }
  }

  function fireAllTimeouts() {
    const list = Array.from(timeoutQueue.values());
    timeoutQueue.clear();
    for (const item of list) {
      item.fn();
    }
    return list.length;
  }

  function setIntervalMock(fn, ms) {
    const id = intervalSeq++;
    intervalCreatedCount += 1;
    intervalQueue.set(id, { id, fn, ms });
    return id;
  }

  function clearIntervalMock(id) {
    if (intervalQueue.delete(id)) {
      intervalClearedCount += 1;
    }
  }

  function tickAllIntervals() {
    for (const item of Array.from(intervalQueue.values())) {
      item.fn();
    }
  }

  return {
    doc,
    docListeners,
    activeObservers,
    createdObservers,
    rafQueue,
    timeoutQueue,
    intervalQueue,
    createAttrTarget,
    MutationObserver: TrackedMutationObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    flushOneRafBatch,
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    fireAllTimeouts,
    setInterval: setIntervalMock,
    clearInterval: clearIntervalMock,
    tickAllIntervals,
    now: () => nowMs,
    advanceNow: (delta) => { nowMs += delta; },
    stats() {
      return {
        rafScheduledCount,
        rafCancelledCount,
        activeRafCount: rafQueue.size,
        activeTimeoutCount: timeoutQueue.size,
        activeIntervalCount: intervalQueue.size,
        intervalCreatedCount,
        intervalClearedCount,
        timeoutCreatedCount,
        timeoutClearedCount,
        docListenerCount: docListeners.length,
        activeObserverCount: activeObservers.size
      };
    }
  };
}

function createAuditedScrollNode({ scrollHeight = 1200, clientHeight = 400, scrollTop = 200 } = {}) {
  let _sh = scrollHeight;
  let _ch = clientHeight;
  let _st = scrollTop;
  const listeners = [];
  const ops = [];
  const reads = { scrollHeight: 0, clientHeight: 0, scrollTop: 0 };
  let writes = 0;

  const node = {
    get scrollHeight() {
      reads.scrollHeight += 1;
      ops.push('read:scrollHeight');
      return _sh;
    },
    set scrollHeight(v) {
      _sh = v;
    },
    get clientHeight() {
      reads.clientHeight += 1;
      ops.push('read:clientHeight');
      return _ch;
    },
    set clientHeight(v) {
      _ch = v;
    },
    get scrollTop() {
      reads.scrollTop += 1;
      ops.push('read:scrollTop');
      return _st;
    },
    set scrollTop(v) {
      writes += 1;
      ops.push('write:scrollTop');
      _st = v;
    },
    setRawScrollTop(v) {
      _st = v;
    },
    getRawScrollTop() {
      return _st;
    },
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, options, active: true });
    },
    removeEventListener(type, fn) {
      for (const item of listeners) {
        if (item.active && item.type === type && item.fn === fn) {
          item.active = false;
        }
      }
    },
    emit(type, extra = {}) {
      let prevented = false;
      const ev = {
        type,
        defaultPrevented: false,
        preventDefault() {
          prevented = true;
          this.defaultPrevented = true;
        },
        ...extra
      };
      for (const item of listeners.slice()) {
        if (item.active && item.type === type) {
          item.fn(ev);
        }
      }
      return { event: ev, prevented };
    },
    getActiveListeners() {
      return listeners.filter((x) => x.active);
    },
    getAllRegisteredListeners() {
      return listeners.slice();
    },
    getReads() {
      return { ...reads };
    },
    getTotalReflowReads() {
      return reads.scrollHeight + reads.clientHeight + reads.scrollTop;
    },
    getWrites() {
      return writes;
    },
    getOps() {
      return ops.slice();
    },
    resetCounters() {
      reads.scrollHeight = 0;
      reads.clientHeight = 0;
      reads.scrollTop = 0;
      writes = 0;
      ops.length = 0;
    }
  };
  return node;
}

test('W12-A 1/8 plugin-gate: 隐藏态挂起冗余 DOM 扫描与属性同步、零定时唤醒并断开观察器', async () => {
  const h = createHarness();
  h.doc.hidden = true;
  h.doc.visibilityState = 'hidden';

  const target = h.createAttrTarget('gate-host');
  let resolveTargetCalls = 0;
  let fetchCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    setInterval: h.setInterval,
    clearInterval: h.clearInterval,
    setTimeout: h.setTimeout,
    clearTimeout: h.clearTimeout,
    resolveSyncTarget: () => {
      resolveTargetCalls += 1;
      return target;
    },
    observeTarget: target,
    fetchState: async () => {
      fetchCalls += 1;
      return { enabled: true };
    }
  });

  gate.startPolling({ intervalMs: 1000, immediate: true });
  gate.register('core-host-ui', { order: 10, mount() {}, dispose() {} });
  gate.suspendAll('test_hidden_suspend');
  gate.resumeAll('test_hidden_resume');
  const hiddenSync = gate.syncDomState();
  const hiddenPoll = await gate.pollOnce();
  h.createdObservers[0].triggerRaw();

  assert.equal(hiddenSync.skipped, true);
  assert.equal(hiddenSync.reason, 'page_hidden');
  assert.equal(hiddenPoll.skipped, true);
  assert.equal(hiddenPoll.reason, 'page_hidden');
  assert.equal(resolveTargetCalls, 0, '隐藏态不得执行任何 DOM 挂载目标扫描');
  assert.equal(target.writes.length, 0, '隐藏态不得执行任何 DOM 属性改写');
  assert.equal(fetchCalls, 0, '隐藏态不得发起状态轮询');
  assert.equal(h.stats().activeIntervalCount, 0, '隐藏态且存在 document 时应暂停物理定时器实现零唤醒');
  assert.equal(h.stats().activeObserverCount, 0, '隐藏态下 MutationObserver 应处于挂起断开状态');
  assert.equal(h.stats().activeRafCount, 0, '隐藏态不得排队补刷 rAF');

  const status = gate.getStatus();
  assert.equal(status.pendingHiddenSync, true, '隐藏态必须置位 pendingHiddenSync = true');
  assert.ok(status.skippedHiddenSyncs >= 3, '应累计隐藏态跳过的同步次数');
  assert.equal(status.visibilityListenerBound, true);

  gate.destroy();
  assert.equal(h.stats().docListenerCount, 0);
});

test('W12-A 2/8 plugin-gate: visibilitychange 恢复可见时通过单帧 rAF 合并补刷一次，中途再隐藏自动取消挂起帧', async () => {
  const h = createHarness();
  const target = h.createAttrTarget('gate-host');
  let resolveTargetCalls = 0;
  let fetchCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    MutationObserver: h.MutationObserver,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    setInterval: h.setInterval,
    clearInterval: h.clearInterval,
    resolveSyncTarget: () => {
      resolveTargetCalls += 1;
      return target;
    },
    observeTarget: target,
    fetchState: async () => {
      fetchCalls += 1;
      return { enabled: true };
    }
  });

  gate.startPolling({ intervalMs: 1000, immediate: false });
  gate.register('mod-a', { order: 10, mount() {}, dispose() {} });
  const writesBeforeHide = target.writes.length;
  const resolvesBeforeHide = resolveTargetCalls;

  // 切入后台隐藏态：断开观察器与定时器
  h.doc.dispatchVisibility('hidden');
  assert.equal(h.stats().activeObserverCount, 0, '切入隐藏态应立即断开 MutationObserver');
  assert.equal(h.stats().activeIntervalCount, 0, '切入隐藏态应暂停轮询定时器');

  // 隐藏期间发生多次状态变更：全部挂起并置位 pendingHiddenSync
  gate.register('mod-b', { order: 20, mount() {}, dispose() {} });
  gate.suspendAll('bg_disable');
  gate.resumeAll('bg_enable');
  assert.equal(resolveTargetCalls, resolvesBeforeHide, '隐藏态多次变更期间零 DOM 扫描');
  assert.equal(target.writes.length, writesBeforeHide, '隐藏态多次变更期间零 DOM 属性写入');
  assert.equal(gate.getStatus().pendingHiddenSync, true);

  // 恢复可见 -> 仅排队 1 个 rAF，若中途再次切回隐藏则取消挂起帧且不执行补刷
  h.doc.dispatchVisibility('visible');
  assert.equal(h.stats().activeRafCount, 1, '恢复可见应排队且仅排队 1 帧 rAF');
  h.doc.dispatchVisibility('visible');
  assert.equal(h.stats().activeRafCount, 1, '重复可见事件必须合并到同一挂起帧');
  h.doc.dispatchVisibility('hidden');
  assert.equal(h.stats().activeRafCount, 0, '未执行帧前再次隐藏必须 cancelAnimationFrame 清理挂起帧');
  assert.equal(target.writes.length, writesBeforeHide, '被取消的帧不得写入 DOM');

  // 再次恢复可见并执行单帧 rAF -> 合并补刷一次
  h.doc.dispatchVisibility('visible');
  assert.equal(h.stats().activeRafCount, 1);
  assert.equal(target.writes.length, writesBeforeHide, 'rAF 执行前不应同步写入 DOM');

  const flushed = h.flushOneRafBatch();
  assert.equal(flushed, 1, '单帧 rAF 回调只应执行一次');
  assert.equal(gate.getStatus().pendingHiddenSync, false, '补刷完成后应复位 pendingHiddenSync');
  assert.equal(gate.getStatus().resumeFlushCount, 1);
  assert.equal(resolveTargetCalls, resolvesBeforeHide + 1, '恢复可见应仅扫描一次挂载目标');
  assert.ok(target.writes.length > writesBeforeHide, '恢复可见后应将隐藏期间变更的属性合并写入');
  assert.equal(target.getAttribute('data-ag-plugin-gate-sig'), gate.getSyncSignature());
  assert.equal(h.stats().activeObserverCount, 1, '恢复可见后应重新挂载 MutationObserver');
  assert.equal(h.stats().activeIntervalCount, 1, '恢复可见后应恢复轮询定时器');
  assert.equal(fetchCalls, 1, '恢复可见单帧合并补刷应发起一次状态复检');

  gate.destroy();
  assert.equal(h.stats().docListenerCount, 0);
  assert.equal(h.stats().activeRafCount, 0);
  assert.equal(h.stats().activeIntervalCount, 0);
  assert.equal(h.stats().activeObserverCount, 0);
});

test('W12-A 3/8 plugin-gate: 紧凑签名脏检查跳过无变重复 DOM 属性改写，目标或状态变更时精确刷新', async () => {
  const h = createHarness();
  const targetA = h.createAttrTarget('target-a');
  const targetB = h.createAttrTarget('target-b');
  let currentTarget = targetA;
  let onSyncCalls = 0;

  const gate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: h.doc,
    resolveSyncTarget: () => currentTarget,
    onSyncDom: () => { onSyncCalls += 1; },
    fetchState: async () => ({ enabled: true })
  });

  assert.equal(targetA.writes.length, 3, '初始化可见态应写入 3 个门禁状态属性');
  assert.equal(gate.getStatus().domSyncCount, 1);
  assert.equal(onSyncCalls, 1);

  // 重复同步、同状态 setEnabled、无变化 pollOnce -> 全部命中紧凑签名短路，0 次额外 DOM 改写
  const s1 = gate.syncDomState();
  const s2 = gate.syncDomState();
  gate.setEnabled(true);
  await gate.pollOnce();

  assert.equal(s1.skipped, true);
  assert.equal(s1.reason, 'unchanged_signature');
  assert.equal(s2.skipped, true);
  assert.equal(targetA.writes.length, 3, '签名与目标均未变化时必须跳过重复 DOM 属性改写');
  assert.equal(onSyncCalls, 1, '签名未变时不应重复触发 onSyncDom');
  assert.ok(gate.getStatus().domSyncSkippedCount >= 4);

  // 注册模块导致签名变化：仅改写实际发生变化的属性（data-ag-plugin-gate-sig），不重复写未变的 enabled/suspended
  gate.register('sidebar-account', { order: 30, mount() {}, dispose() {} });
  assert.equal(targetA.writes.length, 4, '仅签名属性变化时应最小化写入，仅写入 1 个变更属性');
  assert.equal(targetA.writes[3].key, 'data-ag-plugin-gate-sig');
  assert.equal(gate.getStatus().domSyncCount, 2);

  // 切换挂载目标 targetA -> targetB：即便状态签名相同，挂载目标引用已变，必须同步写入新目标
  currentTarget = targetB;
  const sTargetSwap = gate.syncDomState();
  assert.equal(sTargetSwap.synced, true);
  assert.equal(targetB.writes.length, 3, '挂载目标切换后必须同步全部 3 个属性到新目标');
  assert.equal(gate.getStatus().domSyncCount, 3);

  // 切到 targetB 后再次重复同步 -> 再次命中签名短路
  const sAfterSwap = gate.syncDomState();
  assert.equal(sAfterSwap.skipped, true);
  assert.equal(sAfterSwap.reason, 'unchanged_signature');
  assert.equal(targetB.writes.length, 3);

  gate.destroy();
});

test('W12-A 4/8 plugin-gate: 50 轮创建/隐藏/挂起帧/观察器/销毁循环零泄漏校验', () => {
  const h = createHarness();
  const target = h.createAttrTarget('leak-host');

  for (let i = 0; i < 50; i++) {
    h.doc.hidden = false;
    h.doc.visibilityState = 'visible';

    const gate = pluginGateMod.createPluginToggleGate({
      initialEnabled: true,
      document: h.doc,
      MutationObserver: h.MutationObserver,
      requestAnimationFrame: h.requestAnimationFrame,
      cancelAnimationFrame: h.cancelAnimationFrame,
      setInterval: h.setInterval,
      clearInterval: h.clearInterval,
      syncTarget: target,
      observeTarget: target,
      fetchState: async () => ({ enabled: true })
    });
    gate.register(`mod-${i}`, { order: 10, mount() {}, dispose() {} });
    gate.startPolling({ intervalMs: 1000, immediate: false });
    // 先隐藏再恢复可见，制造挂起中的 rAF 帧后直接销毁
    h.doc.dispatchVisibility('hidden');
    gate.suspendAll('cycle_suspend');
    h.doc.dispatchVisibility('visible');
    assert.equal(h.stats().activeRafCount, 1);

    gate.destroy();
    // 销毁后再次调用安全无副作用
    assert.equal(gate.syncDomState().reason, 'destroyed');
    assert.equal(gate.setEnabled(true).reason, 'destroyed');
  }

  const st = h.stats();
  assert.equal(st.docListenerCount, 0, '50 轮销毁后 document.visibilitychange 监听必须归 0');
  assert.equal(st.activeRafCount, 0, '50 轮销毁后挂起 rAF 帧必须归 0');
  assert.equal(st.activeIntervalCount, 0, '50 轮销毁后定时哨兵必须归 0');
  assert.equal(st.activeObserverCount, 0, '50 轮销毁后 MutationObserver 必须归 0');
  assert.equal(st.rafCancelledCount, 50, '每轮未执行的挂起帧都必须对称 cancelAnimationFrame');
});

test('W12-A 5/8 quota-scroll-guard: 滚动与触摸/滚轮守卫监听全部采用 { passive: true } 且绝不阻塞普通滚动', () => {
  const h = createHarness();
  const scrollNode = createAuditedScrollNode({ scrollHeight: 1600, clientHeight: 400, scrollTop: 320 });

  const guard = quotaScrollGuardMod.createQuotaScrollGuard({
    document: h.doc,
    resolveContainers: () => [{ id: 'view-quota', node: scrollNode }],
    isPanelVisible: () => true,
    now: h.now,
    setTimeout: h.setTimeout,
    clearTimeout: h.clearTimeout,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    restoreStepsMs: [0, 150, 400]
  });

  const newlyBound = guard.bindContainers();
  assert.equal(newlyBound, 1);

  const registered = scrollNode.getAllRegisteredListeners();
  for (const evtName of ['scroll', 'wheel', 'touchstart', 'touchmove', 'mousedown', 'pointerdown', 'keydown']) {
    const found = registered.find((x) => x.type === evtName);
    assert.ok(found, `必须绑定 ${evtName} 守卫监听`);
    assert.equal(found.options?.passive, true, `${evtName} 监听必须显式声明 { passive: true }`);
  }
  assert.ok(registered.every((x) => x.options?.passive === true), '容器上所有守卫监听都必须是 passive: true');
  assert.equal(h.docListeners.length, 1);
  assert.equal(h.docListeners[0].type, 'visibilitychange');
  assert.equal(h.docListeners[0].options?.passive, true);

  // 先建立恢复定时器，再模拟普通滚轮/触摸/滚动交互 -> 不调用 preventDefault 且立即取消恢复定时器
  const snap = guard.captureSnapshot();
  guard.armRestoreAfterRedraw(snap, 'redraw');
  assert.equal(h.stats().activeTimeoutCount, 2);

  for (const evtName of ['wheel', 'touchstart', 'touchmove', 'scroll']) {
    const res = scrollNode.emit(evtName);
    assert.equal(res.prevented, false, `${evtName} 守卫绝不能调用 preventDefault 阻塞普通页面滚动`);
  }
  assert.equal(h.stats().activeTimeoutCount, 0, '用户手势后必须立即取消全部延迟恢复定时器');

  guard.destroy();
  assert.equal(scrollNode.getActiveListeners().length, 0);
  assert.equal(h.stats().docListenerCount, 0);
});

test('W12-A 6/8 quota-scroll-guard: 后台隐藏态零边界几何测量回流，恢复可见单帧合并补刷', () => {
  const h = createHarness();
  const scrollNode = createAuditedScrollNode({ scrollHeight: 1400, clientHeight: 400, scrollTop: 420 });
  let resolveCalls = 0;

  const guard = quotaScrollGuardMod.createQuotaScrollGuard({
    document: h.doc,
    resolveContainers: () => {
      resolveCalls += 1;
      return [{ id: 'view-quota', node: scrollNode }];
    },
    isPanelVisible: () => true,
    now: h.now,
    setTimeout: h.setTimeout,
    clearTimeout: h.clearTimeout,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    restoreStepsMs: [0, 120, 400]
  });

  // 可见态先绑定并抓取快照
  const snap = guard.captureSnapshot();
  assert.equal(snap.length, 1);
  assert.equal(snap[0].scrollTop, 420);

  // 模拟页面切入后台隐藏态
  h.doc.dispatchVisibility('hidden');
  scrollNode.resetCounters();
  const resolvesBeforeHidden = resolveCalls;

  // 隐藏态下反复调用各类入口与模拟延迟手势事件 -> 全部跳过，零几何读取、零回流、零 DOM 写入
  assert.equal(guard.bindContainers(), 0);
  assert.deepEqual(guard.captureSnapshot(), []);
  scrollNode.setRawScrollTop(0);
  const hiddenRestore = guard.applyRestoreOnce(snap, 'hidden_redraw');
  assert.equal(hiddenRestore.applied, false);
  assert.equal(hiddenRestore.skippedReason, 'page_hidden');

  guard.armRestoreAfterRedraw(snap, 'hidden_arm');
  guard.restoreOnReopen();
  scrollNode.emit('scroll');
  scrollNode.emit('wheel');
  scrollNode.emit('touchmove');

  assert.equal(resolveCalls, resolvesBeforeHidden, '隐藏态不得重复调用 resolveContainers 扫描 DOM');
  assert.equal(scrollNode.getTotalReflowReads(), 0, '隐藏态必须零 scrollHeight/clientHeight/scrollTop 边界几何测量回流');
  assert.equal(scrollNode.getWrites(), 0, '隐藏态不得写入 scrollTop');
  assert.equal(h.stats().activeTimeoutCount, 0, '隐藏态不得创建延迟恢复定时器');
  assert.ok(guard.getState().skippedHiddenReflowCount >= 6, '应记录隐藏态跳过的几何回流次数');
  assert.equal(guard.getState().pendingHiddenRestore, true);

  // 恢复可见 -> 单帧 rAF 合并补刷一次，把清零的 scrollTop 恢复回 420
  h.advanceNow(500);
  h.doc.dispatchVisibility('visible');
  assert.equal(h.stats().activeRafCount, 1, '恢复可见应仅排队 1 帧 rAF 补刷');
  h.doc.dispatchVisibility('visible');
  assert.equal(h.stats().activeRafCount, 1, '多次可见事件应合并为同一帧');

  h.flushOneRafBatch();
  assert.equal(scrollNode.getRawScrollTop(), 420, '恢复可见单帧补刷后应恢复原滚动锚点');
  assert.equal(guard.getState().pendingHiddenRestore, false);

  guard.destroy();
  assert.equal(scrollNode.getActiveListeners().length, 0);
  assert.equal(h.stats().docListenerCount, 0);
  assert.equal(h.stats().activeRafCount, 0);
});

test('W12-A 7/8 quota-scroll-guard: 批量读后写防布局抖动、定时自清理与 50 轮销毁零泄漏', () => {
  const h = createHarness();
  const inner = createAuditedScrollNode({ scrollHeight: 1600, clientHeight: 400, scrollTop: 500 });
  const outer = createAuditedScrollNode({ scrollHeight: 1000, clientHeight: 500, scrollTop: 220 });

  const guard = quotaScrollGuardMod.createQuotaScrollGuard({
    document: h.doc,
    resolveContainers: () => [
      { id: 'view-quota', node: inner },
      { id: 'panel-quota', node: outer }
    ],
    isPanelVisible: () => true,
    now: h.now,
    setTimeout: h.setTimeout,
    clearTimeout: h.clearTimeout,
    requestAnimationFrame: h.requestAnimationFrame,
    cancelAnimationFrame: h.cancelAnimationFrame,
    restoreStepsMs: [0, 200]
  });

  const snap = guard.captureSnapshot();
  // 模拟两层容器都被宿主清零
  inner.setRawScrollTop(0);
  outer.setRawScrollTop(0);
  inner.resetCounters();
  outer.resetCounters();

  h.advanceNow(500);
  const res = guard.applyRestoreOnce(snap, 'batch_redraw');
  assert.equal(res.changed, true);
  assert.equal(res.writeCount, 2);
  assert.equal(inner.getRawScrollTop(), 500);
  assert.equal(outer.getRawScrollTop(), 220);

  // 验证每个容器单次恢复仅各读 1 次 scrollTop/scrollHeight/clientHeight，且写后无二次回读
  assert.deepEqual(inner.getReads(), { scrollHeight: 1, clientHeight: 1, scrollTop: 1 }, '单次恢复每个几何属性仅允许读取 1 次且写后不得回读');
  assert.deepEqual(outer.getReads(), { scrollHeight: 1, clientHeight: 1, scrollTop: 1 }, '外层容器几何属性仅允许读取 1 次且写后不得回读');

  // 延迟定时器执行完成后应自动从 activeTimerCount 中清除
  guard.armRestoreAfterRedraw(snap, 'timer_autoclean');
  assert.equal(guard.getState().activeTimerCount, 1);
  h.fireAllTimeouts();
  assert.equal(guard.getState().activeTimerCount, 0, '延迟恢复定时器执行后应自动清零 activeTimerCount');
  guard.destroy();

  // 50 轮绑定/定时器/挂起 rAF/销毁循环零泄漏压力检验
  for (let i = 0; i < 50; i++) {
    const n = createAuditedScrollNode({ scrollHeight: 1200, clientHeight: 400, scrollTop: 180 });
    h.doc.hidden = false;
    h.doc.visibilityState = 'visible';
    const g = quotaScrollGuardMod.createQuotaScrollGuard({
      document: h.doc,
      resolveContainers: () => [{ id: `c-${i}`, node: n }],
      isPanelVisible: () => true,
      now: h.now,
      setTimeout: h.setTimeout,
      clearTimeout: h.clearTimeout,
      requestAnimationFrame: h.requestAnimationFrame,
      cancelAnimationFrame: h.cancelAnimationFrame,
      restoreStepsMs: [0, 120, 400]
    });
    const sp = g.captureSnapshot();
    g.armRestoreAfterRedraw(sp, 'cycle');
    h.doc.dispatchVisibility('hidden');
    h.doc.dispatchVisibility('visible');
    g.destroy();
    assert.equal(n.getActiveListeners().length, 0, `第 ${i + 1} 轮销毁后容器监听必须归 0`);
    assert.equal(g.getState().boundListenerCount, 0);
    assert.equal(g.getState().activeTimerCount, 0);
    assert.equal(g.getState().hasPendingVisibilityFrame, false);
  }

  const st = h.stats();
  assert.equal(st.docListenerCount, 0, '50 轮销毁后 document 监听必须归 0');
  assert.equal(st.activeTimeoutCount, 0, '50 轮销毁后活跃定时器必须归 0');
  assert.equal(st.activeRafCount, 0, '50 轮销毁后挂起 rAF 帧必须归 0');
});

test('W12-A 8/8 静态防卫: 零永久禁用词与样式红线检查', () => {
  const files = [
    'src/renderer/plugin-gate.js',
    'src/renderer/quota-scroll-guard.js',
    'tests/meter-wave12a-plugingate-scrollguard-perf.test.js'
  ];
  const forbiddenWordRe = new RegExp('(\\u9a7e\\u9a76\\u8231|cock\\x70it|\\u5723\\u8bde)', 'i');
  const heavyFontRe = /font-weight\s*:\s*(?:bold|[6-9]\d{2})\b/i;
  const neonPurpleRe = /#(?:a855f7|9333ea|c084fc|d946ef|e879f9|ff00ff)\b/i;

  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(forbiddenWordRe.test(content), false, `${rel} 不得包含永久禁用词`);
    if (rel.startsWith('src/')) {
      assert.equal(heavyFontRe.test(content), false, `${rel} 不得包含 font-weight >= 600 或 bold`);
      assert.equal(neonPurpleRe.test(content), false, `${rel} 不得硬编码刺眼亮紫色`);
    }
  }
});
