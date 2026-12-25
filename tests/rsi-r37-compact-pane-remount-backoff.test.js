'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const compactMod = require('../src/renderer/compact-right-pane.js');

function createHarness(initialNow = 1798200000000) {
  let nowEpoch = initialNow;
  let nowPerf = 10000;
  let nextTimerId = 1;
  const timers = new Map();
  const scheduledDelays = [];
  let intervalCalls = 0;
  let rafCalls = 0;
  let qsaCalls = 0;
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = [];

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    add(...cls) {
      cls.forEach((c) => this._set.add(c));
      this._sync();
    }
    remove(...cls) {
      cls.forEach((c) => this._set.delete(c));
      this._sync();
    }
    toggle(c, force) {
      const on = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (on) this._set.add(c);
      else this._set.delete(c);
      this._sync();
      return on;
    }
    contains(c) {
      return this._set.has(c);
    }
    _sync() {
      this._el._className = Array.from(this._set).join(' ');
    }
    _fromStr(s) {
      this._set = new Set(String(s || '').split(/\s+/).filter(Boolean));
    }
  }

  class MockElement {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; }
      };
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.title = '';
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this._listeners = new Map();
      this._rect = { left: 960, top: 20, right: 1320, bottom: 820, width: 360, height: 800 };
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._fromStr(v);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.length; }
    get lastElementChild() { return this.children.length ? this.children[this.children.length - 1] : null; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent || '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    getBoundingClientRect() {
      if (this.hidden) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      return { ...this._rect };
    }
    getClientRects() {
      if (this.hidden) return [];
      const r = this.getBoundingClientRect();
      return r.width > 0 || r.height > 0 ? [r] : [];
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child._isFrag) {
        for (const c of child.children.slice()) this.appendChild(c);
        return child;
      }
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    focus() { this.ownerDocument.activeElement = this; }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(rawEv) {
      let stopped = false;
      const ev = {
        bubbles: true,
        defaultPrevented: false,
        target: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { stopped = true; },
        ...rawEv
      };
      let cur = this;
      while (cur) {
        const list = cur._listeners?.get(ev.type);
        if (list) {
          for (const fn of Array.from(list)) fn(ev);
        }
        if (stopped || !ev.bubbles) break;
        cur = cur.parentElement;
      }
      if (!stopped && ev.bubbles) {
        for (const rec of (docListeners.get(ev.type) || []).slice()) rec.fn(ev);
      }
      return ev;
    }
    click() { return this.dispatchEvent({ type: 'click', bubbles: true }); }
    _matchesSingle(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const tagAttr = s.match(/^([a-z0-9_-]+)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
      if (tagAttr) {
        if (this.tagName !== tagAttr[1].toUpperCase()) return false;
        return tagAttr[3] !== undefined ? this.getAttribute(tagAttr[2]) === tagAttr[3] : this.hasAttribute(tagAttr[2]);
      }
      const attrOnly = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrOnly) {
        return attrOnly[2] !== undefined ? this.getAttribute(attrOnly[1]) === attrOnly[2] : this.hasAttribute(attrOnly[1]);
      }
      return this.tagName === s.toUpperCase();
    }
    matches(sel) {
      return String(sel || '').split(',').some((part) => this._matchesSingle(part));
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of (n.children || [])) {
          if (c && typeof c.matches === 'function') {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
      this.disconnected = false;
    }
    disconnect() {
      this.disconnected = true;
    }
    trigger(records) {
      if (!this.disconnected) this.cb(records, this);
    }
  }

  const normalizeCapture = (opt) => Boolean(typeof opt === 'boolean' ? opt : opt?.capture);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 120,
    screenY: 80,
    screenLeft: 120,
    screenTop: 80,
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn, options) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn, capture: normalizeCapture(options) });
    },
    removeEventListener(type, fn, options) {
      const list = winListeners.get(type);
      if (!list) return;
      const cap = normalizeCapture(options);
      const idx = list.findIndex((r) => r.fn === fn && r.capture === cap);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(rawEv) {
      const ev = typeof rawEv === 'string' ? { type: rawEv, target: win } : { target: win, ...rawEv };
      for (const rec of (winListeners.get(ev.type) || []).slice()) rec.fn(ev);
    },
    getListenerCount(type) {
      if (type) return (winListeners.get(type) || []).length;
      let total = 0;
      for (const list of winListeners.values()) total += list.length;
      return total;
    }
  };

  const doc = {
    defaultView: win,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    createTextNode(text) { return { nodeType: 3, nodeValue: String(text ?? ''), textContent: String(text ?? '') }; },
    createDocumentFragment() {
      return {
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`); },
    querySelector(sel) {
      qsaCalls += 1;
      return doc.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      qsaCalls += 1;
      return doc.body.querySelectorAll(sel);
    },
    addEventListener(type, fn, options) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push({ fn, capture: normalizeCapture(options) });
    },
    removeEventListener(type, fn, options) {
      const list = docListeners.get(type);
      if (!list) return;
      const cap = normalizeCapture(options);
      const idx = list.findIndex((r) => r.fn === fn && r.capture === cap);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(rawEv) {
      const ev = typeof rawEv === 'string' ? { type: rawEv, target: doc } : { target: doc, ...rawEv };
      for (const rec of (docListeners.get(ev.type) || []).slice()) rec.fn(ev);
    },
    getListenerCount(type) {
      if (type) return (docListeners.get(type) || []).length;
      let total = 0;
      for (const list of docListeners.values()) total += list.length;
      return total;
    }
  };
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement = doc.body;
  doc.activeElement = doc.body;

  function createOverviewPanel() {
    const overview = doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto w-full flex-grow min-h-0';
    overview.appendChild(scrollBox);
    return { overview, scrollBox };
  }

  function advanceBy(ms) {
    const targetEpoch = nowEpoch + ms;
    while (true) {
      let nextEntry = null;
      for (const entry of timers.values()) {
        if (entry.dueAt <= targetEpoch) {
          if (!nextEntry || entry.dueAt < nextEntry.dueAt || (entry.dueAt === nextEntry.dueAt && entry.id < nextEntry.id)) {
            nextEntry = entry;
          }
        }
      }
      if (!nextEntry) break;
      const stepDelta = Math.max(0, nextEntry.dueAt - nowEpoch);
      nowEpoch = nextEntry.dueAt;
      nowPerf += stepDelta;
      timers.delete(nextEntry.id);
      nextEntry.fn();
    }
    const remDelta = Math.max(0, targetEpoch - nowEpoch);
    nowEpoch = targetEpoch;
    nowPerf += remDelta;
  }

  function withFakeRuntime(fn) {
    const prevSetTimeout = global.setTimeout;
    const prevClearTimeout = global.clearTimeout;
    const prevSetInterval = global.setInterval;
    const prevClearInterval = global.clearInterval;
    const prevRaf = global.requestAnimationFrame;
    const prevCancelRaf = global.cancelAnimationFrame;
    const prevMO = global.MutationObserver;
    const prevDateNow = Date.now;
    const prevPerfNow = global.performance?.now;
    const prevTypingAt = globalThis.__AG_METER_LAST_TYPING_AT__;

    global.setTimeout = (cb, delay = 0) => {
      const id = nextTimerId++;
      const d = Math.max(0, Number(delay) || 0);
      scheduledDelays.push(d);
      timers.set(id, { id, fn: cb, dueAt: nowEpoch + d, delay: d });
      return id;
    };
    global.clearTimeout = (id) => {
      timers.delete(id);
    };
    global.setInterval = () => {
      intervalCalls += 1;
      return nextTimerId++;
    };
    global.clearInterval = () => {};
    global.requestAnimationFrame = () => {
      rafCalls += 1;
      return nextTimerId++;
    };
    global.cancelAnimationFrame = () => {};
    global.MutationObserver = MockMutationObserver;
    Date.now = () => nowEpoch;
    if (global.performance && typeof global.performance.now === 'function') {
      global.performance.now = () => nowPerf;
    }
    delete globalThis.__AG_METER_LAST_TYPING_AT__;

    try {
      return fn();
    } finally {
      global.setTimeout = prevSetTimeout;
      global.clearTimeout = prevClearTimeout;
      global.setInterval = prevSetInterval;
      global.clearInterval = prevClearInterval;
      global.requestAnimationFrame = prevRaf;
      global.cancelAnimationFrame = prevCancelRaf;
      global.MutationObserver = prevMO;
      Date.now = prevDateNow;
      if (global.performance && prevPerfNow) {
        global.performance.now = prevPerfNow;
      }
      if (prevTypingAt === undefined) delete globalThis.__AG_METER_LAST_TYPING_AT__;
      else globalThis.__AG_METER_LAST_TYPING_AT__ = prevTypingAt;
    }
  }

  return {
    doc,
    win,
    timers,
    scheduledDelays,
    mutationObservers,
    createOverviewPanel,
    advanceBy,
    withFakeRuntime,
    getNowEpoch: () => nowEpoch,
    getNowPerf: () => nowPerf,
    getIntervalCalls: () => intervalCalls,
    getRafCalls: () => rafCalls,
    getQsaCalls: () => qsaCalls,
    resetQsaCalls: () => { qsaCalls = 0; },
    resetScheduledDelays: () => { scheduledDelays.length = 0; },
    getActiveObserverCount: () => mutationObservers.filter((o) => !o.disconnected).length
  };
}

function buildModels(sessionId = 'sess-r37-06') {
  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail: {
      sessionId,
      usedTokens: 64000,
      usedSource: 'reported',
      limitTokens: 512000,
      recentTurns: []
    }
  });
  const qModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    quotaView: null
  });
  return { ctxModel, qModel };
}

test('R37-06-1: 静态门禁确认零 setInterval、单句柄链式脉冲且切换按钮零染色与按压反馈完好', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  assert.equal(/\bsetInterval\s*\(/.test(src), false, 'compact-right-pane.js 不得残留任何 setInterval 无限轮询');
  assert.equal(/\bremountBurstTimers\b/.test(src), false, 'scheduleFastRemountBurst 不得保留多句柄 Set 并发定时器');
  assert.equal(/\bremountBurstRaf\b/.test(src), false, 'scheduleFastRemountBurst 不得再并发挂接冗余 rAF');
  assert.match(src, /__AG_METER_LAST_TYPING_AT__/, '必须读取全局打字时间戳以在打字窗口内跳过巡检');
  assert.match(src, /REMOUNT_WATCH_MAX_ATTEMPTS/, '必须具备有界最大探测次数上限并在达限后休眠');
  assert.match(src, /scale\(0\.88\)/, '精简/完整切换按钮必须保留清晰的按压缩放反馈');
  assert.match(src, /background:\s*transparent\s*!important/, '精简/完整切换按钮默认态必须保持零染色透明底');
});

test('R37-06-2: 右栏折叠无挂载点时执行 180->360->720 有界退避，12 次后自动停表休眠且持续 10 分钟零空转', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-backoff');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    const r0 = ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(r0.mounted, false);
    assert.equal(h.getIntervalCalls(), 0, '不得启动任何 setInterval');
    assert.equal(h.timers.size, 1, '首轮探测仅注册单个 setTimeout 句柄');
    assert.equal(ctrl.getListenerStats().timerCount, 1);

    h.advanceBy(180 + 360 + 720 + 1440 + 2880 * 8 + 1000);

    assert.deepEqual(h.scheduledDelays.slice(0, 5), [180, 360, 720, 1440, 2880], '前五步必须按 180->360->720->1440->2880 指数退避');
    assert.equal(h.scheduledDelays.length, 12, '无挂载点时最多只应执行 12 次有界退避探测');
    assert.equal(ctrl.getState().remountWatchAttempts, 12);
    assert.equal(ctrl.getState().remountProbeCount, 12);
    assert.equal(ctrl.getState().remountWatchSleeping, true, '达到 12 次上限后必须自动停表休眠');
    assert.equal(ctrl.getState().remountWatchActive, false);
    assert.equal(ctrl.getState().remountTimerActive, false);
    assert.equal(ctrl.getListenerStats().timerCount, 0, '休眠后定时器句柄计数必须严格归零');
    assert.equal(h.timers.size, 0, '休眠后底层定时器队列必须清空');
    assert.equal(ctrl.getState().remountWakeObserverActive, true, '休眠后应交由宿主 DOM 唤醒观察器接管');

    h.resetScheduledDelays();
    h.resetQsaCalls();
    h.advanceBy(600000);
    assert.equal(h.scheduledDelays.length, 0, '休眠后持续 10 分钟不得再产生任何后台定时器唤醒');
    assert.equal(h.getQsaCalls(), 0, '休眠期间不得产生任何后台 DOM 查询');
    assert.equal(ctrl.getState().remountProbeCount, 12);

    const rWhileSleeping = ctrl.render(ctxModel, qModel);
    assert.equal(rWhileSleeping.mounted, false);
    assert.equal(h.timers.size, 0, '休眠期常规数据刷新发现仍无挂载点时不得重启 12 次轮询风暴');
    assert.equal(ctrl.getState().remountWatchSleeping, true);

    ctrl.dispose();
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(h.getActiveObserverCount(), 0);
    assert.equal(h.doc.getListenerCount(), 0);
    assert.equal(h.win.getListenerCount(), 0);
  });
});

test('R37-06-3: 休眠态屏蔽聊天区无关变更，右栏真正展开出现时由宿主 MutationObserver 立即唤醒挂载', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-wake-mo');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    ctrl.render(ctxModel, qModel, { force: true });
    h.advanceBy(40000);
    assert.equal(ctrl.getState().remountWatchSleeping, true);
    assert.equal(h.timers.size, 0);

    const wakeObs = h.mutationObservers.find((o) => !o.disconnected);
    assert.ok(wakeObs, '休眠后必须存在活动的宿主 DOM 唤醒 MutationObserver');

    const convView = h.doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    const msgNode = h.doc.createElement('div');
    convView.appendChild(msgNode);
    h.doc.body.appendChild(convView);

    h.resetQsaCalls();
    wakeObs.trigger([{ type: 'childList', target: convView, addedNodes: [msgNode], removedNodes: [] }]);
    assert.equal(h.getQsaCalls(), 0, '聊天区内部 DOM 变动不得唤醒休眠中的右栏探测');
    assert.equal(ctrl.getState().remountWatchSleeping, true);
    assert.equal(h.timers.size, 0);

    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);
    wakeObs.trigger([{ type: 'childList', target: h.doc.body, addedNodes: [overview], removedNodes: [] }]);

    assert.equal(ctrl.getState().mounted, true, '右栏出现后 MutationObserver 必须立即唤醒并完成挂载');
    assert.equal(ctrl.getState().remountWatchSleeping, false);
    assert.equal(ctrl.getState().remountWakeObserverActive, false);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    ctrl.dispose();
    assert.equal(h.getActiveObserverCount(), 0);
    assert.equal(h.doc.getListenerCount(), 0);
    assert.equal(h.win.getListenerCount(), 0);
  });
});

test('R37-06-4: 休眠态下窗口 resize 在右栏展开后可重新唤醒并完成挂载且卸载后零残留', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-wake-resize');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    ctrl.render(ctxModel, qModel, { force: true });
    h.advanceBy(40000);
    assert.equal(ctrl.getState().remountWatchSleeping, true);
    assert.equal(ctrl.getListenerStats().timerCount, 0);

    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);
    h.win.dispatchEvent({ type: 'resize' });

    assert.equal(ctrl.getState().mounted, true, 'resize 事件必须唤醒休眠探测器并立即完成挂载');
    assert.equal(ctrl.getState().remountWatchSleeping, false);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    ctrl.unmount();
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(h.win.getListenerCount('resize'), 0, 'unmount 后必须移除 window resize 监听');
  });
});

test('R37-06-5: 打字窗口 (<240ms) 兼容 Date.now 与 performance.now 双时钟，严格零 DOM 查询且停字后自动恢复', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-typing-defer');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(h.timers.size, 1);

    h.resetQsaCalls();
    globalThis.__AG_METER_LAST_TYPING_AT__ = h.getNowEpoch() + 100;
    h.advanceBy(180);
    assert.equal(h.getQsaCalls(), 0, 'Date.now 打字窗口 <240ms 内必须跳过巡检零 DOM 查询');
    assert.equal(ctrl.getState().remountProbeCount, 0, '打字礼让跳过不得消耗有效退避探测次数');
    assert.equal(ctrl.getState().remountTypingDeferCount, 1);

    h.resetQsaCalls();
    globalThis.__AG_METER_LAST_TYPING_AT__ = h.getNowPerf() + 200;
    h.advanceBy(240);
    assert.equal(h.getQsaCalls(), 0, 'performance.now 打字窗口 <240ms 内同样必须跳过巡检零 DOM 查询');
    assert.equal(ctrl.getState().remountProbeCount, 0);
    assert.equal(ctrl.getState().remountTypingDeferCount, 2);

    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);
    h.advanceBy(260);
    assert.equal(ctrl.getState().mounted, true, '停止打字超过 240ms 后下一次巡检必须恢复并成功挂载');
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    ctrl.dispose();
  });
});

test('R37-06-6: 窗口最小化离屏 (screenX/Y <= -30000) 或 hidden 态严格跳过巡检并在恢复可见时补挂', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-minimized');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(h.timers.size, 1);

    h.win.screenX = -32000;
    h.win.screenY = -32000;
    h.resetQsaCalls();
    h.advanceBy(200);
    assert.equal(h.getQsaCalls(), 0, '窗口离屏最小化时必须跳过 DOM 巡检');
    assert.equal(h.timers.size, 0, '窗口离屏最小化时必须自动停表');
    assert.equal(ctrl.getListenerStats().timerCount, 0);

    ctrl.nudgeRemount();
    assert.equal(h.timers.size, 0, '窗口最小化时调用 nudgeRemount 不得启动脉冲定时器');

    h.win.screenX = 100;
    h.win.screenY = 60;
    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);
    h.win.dispatchEvent({ type: 'focus' });

    assert.equal(ctrl.getState().mounted, true, '窗口恢复前台后 focus 事件必须立即完成补挂');
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    ctrl.dispose();
  });
});

test('R37-06-7: scheduleFastRemountBurst 单句柄链式推进、重复触发去重、挂载成功即停且 dispose 零残留', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-burst');
    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });

    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);
    assert.equal(ctrl.render(ctxModel, qModel, { force: true }).mounted, true);

    const rootEl = ctrl.getHostElement();
    assert.ok(rootEl);
    rootEl.remove();
    assert.equal(ctrl.getState().mounted, false);

    h.resetScheduledDelays();
    for (let i = 0; i < 10; i += 1) {
      ctrl.nudgeRemount();
      assert.equal(h.timers.size, 1, '重复触发 scheduleFastRemountBurst 时始终只能有 1 个在途定时器句柄');
      assert.equal(ctrl.getListenerStats().timerCount, 1);
    }
    assert.equal(h.getRafCalls(), 0, '单句柄链式脉冲不得并发申请冗余 rAF');

    h.advanceBy(1);
    assert.equal(ctrl.getState().mounted, true, '第 0 步 (0ms) 即应完成重挂载');
    assert.equal(ctrl.getState().remountBurstStepCount, 1, '挂载成功后必须立即中止后续延迟步');
    assert.equal(h.timers.size, 0, '挂载成功后不得残留 35/110/240/480/900ms 后续定时器');
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    overview.remove();
    assert.equal(ctrl.getState().mounted, false);
    h.resetScheduledDelays();
    ctrl.nudgeRemount();
    assert.equal(h.timers.size, 1);

    h.advanceBy(0);
    assert.equal(ctrl.getState().mounted, false);
    assert.equal(h.timers.size, 1, '第 0 步未就绪后仅链式注册第 1 步单个定时器');
    assert.deepEqual(h.scheduledDelays, [0, 35]);

    h.advanceBy(35);
    assert.equal(ctrl.getState().mounted, false);
    assert.equal(h.timers.size, 1, '第 1 步未就绪后仅链式注册第 2 步单个定时器');
    assert.deepEqual(h.scheduledDelays, [0, 35, 75]);

    const second = h.createOverviewPanel();
    h.doc.body.appendChild(second.overview);
    h.advanceBy(75);
    assert.equal(ctrl.getState().mounted, true, '第 2 步 (累计 110ms) 命中新右栏后应立即挂载');
    assert.equal(h.timers.size, 0, '第 2 步挂载成功后必须立即停止，绝不注册后续 240/480/900ms 步');
    assert.deepEqual(h.scheduledDelays, [0, 35, 75]);
    assert.equal(ctrl.getListenerStats().timerCount, 0);

    second.overview.remove();
    ctrl.nudgeRemount();
    assert.equal(h.timers.size, 1);
    ctrl.dispose();
    assert.equal(h.timers.size, 0, 'dispose 必须一键清空单句柄脉冲定时器零残留');
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getState().remountTimerActive, false);
  });
});

test('R37-06-8: 精简/完整切换按钮保持零染色、无 aria-pressed/data-active 且具备清晰悬停与按压反馈', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const header = h.doc.createElement('div');
    const nativeOvBtn = h.doc.createElement('button');
    nativeOvBtn.setAttribute('data-testid', 'toggle-overview-panel');
    nativeOvBtn.setAttribute('aria-label', '\u5207\u6362\u6982\u89c8\u9762\u677f');
    header.appendChild(nativeOvBtn);
    h.doc.body.appendChild(header);

    let toggled = 0;
    const toggleCtrl = compactMod.createOverviewModeToggleController({
      document: h.doc,
      onToggleDisplayMode: () => { toggled += 1; }
    });

    const syncRes = toggleCtrl.sync({ displayMode: 'compact', lang: 'zh-CN', theme: 'dark' });
    assert.equal(syncRes.mounted, true);

    const btn = h.doc.getElementById(compactMod.OVERVIEW_MODE_TOGGLE_ID);
    assert.ok(btn);
    assert.equal(btn.getAttribute('aria-pressed'), null);
    assert.equal(btn.getAttribute('data-active'), null);

    btn.dispatchEvent({ type: 'pointerenter' });
    const tip = h.doc.getElementById(compactMod.OVERVIEW_MODE_TOGGLE_ID.replace('-btn', '-tooltip'));
    assert.ok(tip && tip.getAttribute('data-visible') === 'true', '悬停态必须展示清晰提示浮层');

    btn.dispatchEvent({ type: 'pointerdown' });
    assert.equal(btn.getAttribute('data-pressing'), 'true', '按压态必须挂上 data-pressing 反馈属性');
    btn.dispatchEvent({ type: 'pointerup' });
    assert.equal(btn.getAttribute('data-pressing'), null, '松开后必须清除 data-pressing 反馈属性');

    btn.dispatchEvent({ type: 'pointerleave' });
    assert.equal(tip.getAttribute('data-visible'), 'false', '移出悬停后必须隐藏提示浮层');

    btn.click();
    assert.equal(toggled, 1);
    assert.equal(btn.getAttribute('aria-pressed'), null);
    assert.equal(btn.getAttribute('data-active'), null);

    toggleCtrl.dispose();
    assert.equal(toggleCtrl.getListenerStats().listenerCount, 0);
  });
});

test('R37-06-9: 隐藏态插入兄弟节点并触发 nudgeRemount 后切回可见立即恢复文档流尾序且零残留定时器', () => {
  const h = createHarness();
  h.withFakeRuntime(() => {
    const { ctxModel, qModel } = buildModels('sess-tail-wake');
    const { overview, scrollBox } = h.createOverviewPanel();
    h.doc.body.appendChild(overview);

    const ctrl = compactMod.createCompactRightPaneController({ document: h.doc, window: h.win });
    assert.equal(ctrl.render(ctxModel, qModel, { force: true }).mounted, true);
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);

    h.doc.hidden = true;
    h.doc.visibilityState = 'hidden';
    h.doc.dispatchEvent({ type: 'visibilitychange' });

    const sibling = h.doc.createElement('div');
    sibling.textContent = 'tail-sibling';
    scrollBox.appendChild(sibling);
    ctrl.nudgeRemount();
    assert.equal(h.timers.size, 0);
    assert.equal(ctrl.getListenerStats().timerCount, 0);

    h.doc.hidden = false;
    h.doc.visibilityState = 'visible';
    h.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(scrollBox.lastElementChild?.id, compactMod.COMPACT_ROOT_ID);
    assert.equal(ctrl.getListenerStats().timerCount, 0);

    ctrl.dispose();
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
  });
});
