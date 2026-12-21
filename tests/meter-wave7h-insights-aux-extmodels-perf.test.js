'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const insightsMod = require('../src/renderer/insights-and-views.js');
const auxQuickSwitchMod = require('../src/renderer/aux-quick-switch.js');
const extModelsMod = require('../src/renderer/external-models-ui.js');

function createInstrumentedEnv(initialVisibility = 'visible') {
  const docListeners = new Map();
  const winListeners = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  const rafQueue = new Map();
  const activeTimers = new Map();
  let nextRafId = 1;
  let nextTimerId = 1;
  let getComputedStyleCalls = 0;
  let totalRafScheduled = 0;
  let visibilityState = initialVisibility;

  function addListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function countListeners(store) {
    let total = 0;
    for (const set of store.values()) total += set.size;
    return total;
  }

  function mkEl(tag, docRef) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    let attrWriteCount = 0;

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      isConnected: true,
      tabIndex: 0,
      title: '',
      value: '',
      placeholder: '',
      type: '',
      autocomplete: '',
      selectionStart: 0,
      selectionEnd: 0,
      scrollTop: 0,
      scrollHeight: 600,
      clientHeight: 600,
      dataset: {},
      ownerDocument: docRef,
      _rect: { left: 220, top: 36, right: 1200, bottom: 820, width: 980, height: 784 },
      get _attrWrites() { return attrWriteCount; },
      resetAttrWrites() { attrWriteCount = 0; },
      style: new Proxy({}, {
        set(target, prop, val) {
          target[prop] = String(val);
          styleMap.set(String(prop), String(val));
          return true;
        },
        get(target, prop) {
          if (prop === 'setProperty') {
            return (k, v) => {
              const sVal = String(v);
              target[k] = sVal;
              const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
              target[camel] = sVal;
              styleMap.set(String(k), sVal);
            };
          }
          if (prop === 'removeProperty') {
            return (k) => {
              delete target[k];
              const camel = String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
              delete target[camel];
              styleMap.delete(String(k));
            };
          }
          if (prop === 'getPropertyValue') {
            return (k) => styleMap.get(String(k)) || target[k] || '';
          }
          return target[prop] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) {
        for (const ch of el.children) ch.parentElement = null;
        el.children = [];
        _text = String(v ?? '');
      },
      get innerHTML() { return _html; },
      set innerHTML(v) { _html = String(v ?? ''); },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get previousElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? el.parentElement.children[idx - 1] : null;
      },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      classList: {
        add(...cs) {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          for (const c of cs) if (c) set.add(c);
          el.className = [...set].join(' ');
        },
        remove(...cs) {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          for (const c of cs) set.delete(c);
          el.className = [...set].join(' ');
        },
        toggle(c, force) {
          const next = force === undefined ? !this.contains(c) : Boolean(force);
          if (next) this.add(c);
          else this.remove(c);
          return next;
        },
        contains(c) {
          return el.className.split(/\s+/).filter(Boolean).includes(c);
        }
      },
      setAttribute(k, v) {
        attrWriteCount += 1;
        attrs.set(String(k), String(v));
      },
      getAttribute(k) {
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        if (attrs.has(String(k))) attrWriteCount += 1;
        attrs.delete(String(k));
      },
      getBoundingClientRect() {
        return { ...el._rect };
      },
      getRootNode() {
        return el.ownerDocument;
      },
      focus() {
        if (el.ownerDocument) el.ownerDocument.activeElement = el;
      },
      setSelectionRange(start, end) {
        el.selectionStart = Number(start);
        el.selectionEnd = Number(end);
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.isConnected = el.isConnected;
        el.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.isConnected = el.isConnected;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      after(node) {
        if (!el.parentElement || !node) return;
        el.parentElement.insertBefore(node, el.nextSibling);
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentElement = null;
          ch.isConnected = false;
        }
        return ch;
      },
      replaceChildren(...nodes) {
        for (const ch of el.children) {
          ch.parentElement = null;
          ch.isConnected = false;
        }
        el.children = [];
        _text = '';
        for (const n of nodes) {
          if (n) el.appendChild(n);
        }
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(node) {
        if (!node) return false;
        if (node === el) return true;
        return el.children.some((c) => c.contains(node));
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let rem = part.replace(/^:scope\s*>\s*/, '');
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)"(?:\s+i)?)?\]/g;
          let m;
          while ((m = attrRe.exec(rem)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.toLowerCase().includes(val.toLowerCase())) return false;
            rem = rem.replace(m[0], '');
          }
          const idM = rem.match(/#([\w-]+)/);
          if (idM) {
            if (el.id !== idM[1]) return false;
            rem = rem.replace(idM[0], '');
          }
          for (const cm of [...rem.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            rem = rem.replace(cm[0], '');
          }
          const tagPart = rem.trim();
          if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
        const result = [];
        const seen = new Set();
        const collectDesc = (root, simpleSel, directOnly = false) => {
          const list = [];
          if (directOnly) {
            for (const c of root.children) {
              if (c.matches(simpleSel)) list.push(c);
            }
            return list;
          }
          const walk = (n) => {
            for (const c of n.children) {
              if (c.matches(simpleSel)) list.push(c);
              walk(c);
            }
          };
          walk(root);
          return list;
        };
        for (const p of parts) {
          if (p.startsWith(':scope')) {
            const directSel = p.replace(/^:scope\s*>\s*/, '').trim();
            for (const hit of collectDesc(el, directSel, true)) {
              if (!seen.has(hit)) { seen.add(hit); result.push(hit); }
            }
            continue;
          }
          const chain = p.split(/\s+/).filter(Boolean);
          let curSet = [el];
          for (const step of chain) {
            if (step === '>') continue;
            const next = [];
            for (const node of curSet) next.push(...collectDesc(node, step, false));
            curSet = next;
          }
          for (const hit of curSet) {
            if (!seen.has(hit)) { seen.add(hit); result.push(hit); }
          }
        }
        return result;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getElementById(id) {
        return el.querySelector(`#${id}`);
      },
      addEventListener(type, fn, capture) {
        addListener(capture ? capListeners : listeners, type, fn, false);
      },
      removeEventListener(type, fn, capture) {
        removeListener(capture ? capListeners : listeners, type, fn, false);
      },
      dispatchEvent(rawEv) {
        const ev = {
          type: rawEv?.type || 'event',
          target: rawEv?.target || el,
          key: rawEv?.key || '',
          detail: rawEv?.detail,
          stopped: false,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          composedPath() {
            const chain = [];
            let cur = el;
            while (cur) { chain.push(cur); cur = cur.parentElement; }
            return chain;
          }
        };
        for (const fn of [...(capListeners.get(`${ev.type}:false`) || [])]) fn(ev);
        for (const fn of [...(listeners.get(`${ev.type}:false`) || [])]) fn(ev);
        return !ev.defaultPrevented;
      },
      click() {
        if (el.disabled) return;
        const chain = [];
        let cur = el;
        while (cur) { chain.unshift(cur); cur = cur.parentElement; }
        const ev = {
          type: 'click',
          target: el,
          stopped: false,
          preventDefault() {},
          stopPropagation() { this.stopped = true; },
          composedPath: () => [...chain].reverse()
        };
        for (const fn of [...(docListeners.get('click:true') || [])]) fn(ev);
        for (const node of chain) {
          for (const fn of [...(node._capListeners.get('click:false') || [])]) fn(ev);
          if (ev.stopped) return;
        }
        for (let i = chain.length - 1; i >= 0; i -= 1) {
          for (const fn of [...(chain[i]._listeners.get('click:false') || [])]) fn(ev);
          if (ev.stopped) return;
        }
      },
      _listeners: listeners,
      _capListeners: capListeners
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.connected = false;
    }
    observe(target, options) {
      this.targets.push({ target, options });
      this.connected = true;
      activeMutationObservers.add(this);
    }
    disconnect() {
      this.targets = [];
      this.connected = false;
      activeMutationObservers.delete(this);
    }
    trigger(records = [{}]) {
      if (this.connected) this._cb(records, this);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.connected = false;
    }
    observe(target) {
      this.targets.push(target);
      this.connected = true;
      activeResizeObservers.add(this);
    }
    disconnect() {
      this.targets = [];
      this.connected = false;
      activeResizeObservers.delete(this);
    }
    trigger(entries = [{}]) {
      if (this.connected) this._cb(entries, this);
    }
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    defaultView: null,
    activeElement: null,
    get visibilityState() { return visibilityState; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement(tag) { return mkEl(tag, doc); },
    createElementNS(_ns, tag) { return mkEl(tag, doc); },
    getElementById(id) { return doc.head.getElementById(id) || doc.body.getElementById(id); },
    querySelector(sel) { return doc.body.querySelector(sel) || doc.head.querySelector(sel); },
    querySelectorAll(sel) { return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)]; },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(ev) {
      const type = ev?.type || '';
      for (const fn of [...(docListeners.get(`${type}:true`) || [])]) fn(ev);
      for (const fn of [...(docListeners.get(`${type}:false`) || [])]) fn(ev);
    }
  };

  doc.head = mkEl('head', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement = doc.body;

  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    location: { pathname: '/c/sess-active', origin: 'https://localhost' },
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      totalRafScheduled += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      const id = nextTimerId++;
      activeTimers.set(id, { cb, delay });
      return id;
    },
    clearTimeout(id) {
      activeTimers.delete(id);
    },
    getComputedStyle(el) {
      getComputedStyleCalls += 1;
      const isLight = doc.documentElement.getAttribute('data-theme') === 'light' || doc.documentElement.classList.contains('light');
      return {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '13px',
        fontWeight: '400',
        lineHeight: '20px',
        letterSpacing: '0px',
        color: isLight ? 'rgb(24, 24, 27)' : 'rgb(228, 228, 231)',
        backgroundColor: isLight ? 'rgb(255, 255, 255)' : 'rgb(21, 21, 24)',
        opacity: '1',
        paddingTop: '6px',
        paddingRight: '10px',
        paddingBottom: '6px',
        paddingLeft: '10px',
        height: el?._customHeight || '32px',
        minHeight: '32px',
        borderRadius: '8px',
        gap: '8px',
        width: '16px',
        getPropertyValue(prop) {
          if (prop === '--background') return isLight ? '#ffffff' : '#151518';
          if (prop === '--foreground') return isLight ? '#09090b' : '#f4f4f5';
          if (prop === '--secondary-foreground') return isLight ? '#52525b' : '#a1a1aa';
          if (prop === '--sidebar-secondary') return isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.09)';
          if (prop === '--sidebar-muted') return isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.06)';
          return el?.style?.getPropertyValue?.(prop) || '';
        }
      };
    },
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(ev) {
      const type = ev?.type || '';
      for (const fn of [...(winListeners.get(`${type}:true`) || [])]) fn(ev);
      for (const fn of [...(winListeners.get(`${type}:false`) || [])]) fn(ev);
    }
  };
  doc.defaultView = win;

  function setVisibility(nextState) {
    visibilityState = nextState;
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  function flushNextAnimationFrame() {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  }

  return {
    doc,
    win,
    rafQueue,
    activeTimers,
    activeMutationObservers,
    activeResizeObservers,
    setVisibility,
    flushNextAnimationFrame,
    getStats: () => ({
      getComputedStyleCalls,
      totalRafScheduled,
      pendingRafCount: rafQueue.size,
      activeTimerCount: activeTimers.size,
      mutationObserverCount: activeMutationObservers.size,
      resizeObserverCount: activeResizeObservers.size,
      docListenerCount: countListeners(docListeners),
      winListenerCount: countListeners(winListeners)
    }),
    resetCounters: () => {
      getComputedStyleCalls = 0;
      totalRafScheduled = 0;
    }
  };
}

function buildSidebarHostScaffold(doc) {
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  sidebar._rect = { left: 0, top: 36, right: 220, bottom: 900, width: 220, height: 864 };

  const navGroup = doc.createElement('div');
  const newChatBtn = doc.createElement('button');
  newChatBtn.setAttribute('data-testid', 'new-conversation-button');
  newChatBtn.className = 'left-nav-item flex items-center';
  const lbl1 = doc.createElement('span');
  lbl1.className = 'truncate';
  lbl1.textContent = 'New Chat';
  newChatBtn.appendChild(lbl1);

  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.className = 'left-nav-item flex items-center';
  const lbl2 = doc.createElement('span');
  lbl2.className = 'truncate';
  lbl2.textContent = 'Customizations';
  pluginsBtn.appendChild(lbl2);

  navGroup.appendChild(newChatBtn);
  navGroup.appendChild(pluginsBtn);
  sidebar.appendChild(navGroup);

  const mainSheet = doc.createElement('main');
  mainSheet.className = 'agy-sheet';
  mainSheet._rect = { left: 220, top: 36, right: 1440, bottom: 900, width: 1220, height: 864 };

  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainSheet);
  return { sidebar, navGroup, newChatBtn, pluginsBtn, mainSheet };
}

function buildLargeSessionsDataset(count = 860) {
  const sessions = [];
  const dailyMap = {};
  for (let i = 0; i < count; i += 1) {
    const dayNum = (i % 28) + 1;
    const date = `2026-12-${String(dayNum).padStart(2, '0')}`;
    const totalTokens = 12000 + (i * 137);
    const project = i % 3 === 0 ? 'alpha-core' : (i % 3 === 1 ? 'beta-router' : 'gamma-ui');
    const isTarget = i % 43 === 0;
    sessions.push({
      sessionId: `sess-${i}`,
      cascadeId: `sess-${i}`,
      title: isTarget ? `DeepSeek Pipeline Optimization #${i}` : `Routine Workspace Session #${i}`,
      project,
      workspaceTag: project,
      date,
      updatedAt: 1766000000000 + i * 1000,
      totalTokens,
      inputTokens: Math.round(totalTokens * 0.4),
      cacheReadTokens: Math.round(totalTokens * 0.45),
      outputTokens: Math.round(totalTokens * 0.15),
      costUSD: Number((totalTokens * 0.000002).toFixed(4)),
      turnCount: (i % 12) + 1,
      callCount: (i % 18) + 1,
      archived: i % 19 === 0,
      toolNames: i % 2 === 0 ? ['read_file', 'patch'] : ['terminal'],
      skillNames: i % 5 === 0 ? ['github'] : [],
      commandPrograms: ['node']
    });
    if (!dailyMap[date]) {
      dailyMap[date] = { total: 0, input: 0, cache: 0, output: 0, sessions: 0, steps: 0, costUSD: 0 };
    }
    dailyMap[date].total += totalTokens;
    dailyMap[date].input += Math.round(totalTokens * 0.4);
    dailyMap[date].cache += Math.round(totalTokens * 0.45);
    dailyMap[date].output += Math.round(totalTokens * 0.15);
    dailyMap[date].sessions += 1;
    dailyMap[date].steps += 3;
    dailyMap[date].costUSD += Number((totalTokens * 0.000002).toFixed(4));
  }
  return {
    revision: 'rev-860-v1',
    todayStr: '2026-12-28',
    dailyMap,
    sessions,
    summary: {
      totalTokens: sessions.reduce((acc, s) => acc + s.totalTokens, 0),
      sessionCount: sessions.length
    },
    crossSessionInsights: {
      sessionArchives: sessions,
      topTools: [{ name: 'read_file', count: 430 }, { name: 'terminal', count: 430 }],
      topSkills: [{ name: 'github', count: 172 }],
      topCommands: [{ name: 'node', count: 860 }]
    }
  };
}

test('W7H-1: insights-and-views 在 visibilityState === "hidden" 下连续 DOM/Resize 突变零 getComputedStyle 回流与零 rAF，恢复 visible 单帧合并补刷', () => {
  const env = createInstrumentedEnv('visible');
  const { sidebar } = buildSidebarHostScaffold(env.doc);
  const dataset = buildLargeSessionsDataset(120);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => dataset
  });

  assert.equal(ctrl.syncMount('zh-CN'), true);
  ctrl.openContextDetails();
  assert.equal(ctrl.getState().pageVisible, true);
  assert.ok(env.getStats().mutationObserverCount >= 2, '应挂载侧栏宿主与主题 MutationObserver');
  assert.ok(env.getStats().resizeObserverCount >= 1, '应挂载布局 ResizeObserver');

  env.flushNextAnimationFrame();
  env.resetCounters();

  // 切入后台隐藏态
  env.setVisibility('hidden');
  env.resetCounters();

  // 模拟后台连续宿主 DOM 突变、主题属性翻转、尺寸变更与周期性 syncMount
  env.doc.documentElement.setAttribute('data-theme', 'light');
  for (let i = 0; i < 8; i += 1) {
    const noiseNode = env.doc.createElement('div');
    noiseNode.textContent = `bg-mut-${i}`;
    sidebar.appendChild(noiseNode);
    for (const mo of env.activeMutationObservers) mo.trigger();
    for (const ro of env.activeResizeObservers) ro.trigger();
  }
  ctrl.syncMount('en');
  env.win.dispatchEvent({ type: 'resize' });

  const hiddenStats = env.getStats();
  assert.equal(hiddenStats.getComputedStyleCalls, 0, '后台隐藏态期间必须零 getComputedStyle 强制同步布局');
  assert.equal(hiddenStats.totalRafScheduled, 0, '后台隐藏态期间必须零 requestAnimationFrame 唤醒');
  assert.equal(ctrl.getState().pendingHiddenSync, true, '后台隐藏态变更应仅置位 pendingHiddenSync');

  // 恢复可见：即使连续收到多次 visibilitychange，也仅合并调度 1 个单帧 rAF
  env.setVisibility('visible');
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.getStats().pendingRafCount, 1, '恢复可见时必须合并为单帧 requestAnimationFrame');

  const flushed = env.flushNextAnimationFrame();
  assert.equal(flushed, 1);
  assert.equal(ctrl.getState().pendingHiddenSync, false, '单帧补刷后应清除 pendingHiddenSync');
  assert.equal(ctrl.getPageEl().getAttribute('data-ag-page-theme'), 'light', '补刷后应同步隐藏期间切换的浅色主题');
  assert.equal(ctrl.getButtonEl().querySelector('.ag-sidebar-insights-label').textContent, 'Context Summary');

  ctrl.destroy();
});

test('W7H-2: insights-and-views 官方导航样式采集结果签名缓存（同主题同尺寸 2000ms 内零重复 getComputedStyle，主题或尺寸变化立即刷新）', () => {
  const env = createInstrumentedEnv('visible');
  const { pluginsBtn } = buildSidebarHostScaffold(env.doc);
  const targetBtnA = env.doc.createElement('button');
  const targetBtnB = env.doc.createElement('button');

  env.doc.documentElement.setAttribute('data-theme', 'dark');
  env.resetCounters();

  const m1 = insightsMod.syncSidebarInsightsButtonStyle(targetBtnA, pluginsBtn, env.win, null);
  const firstCallSamples = env.getStats().getComputedStyleCalls;
  assert.ok(firstCallSamples >= 1, '首次采样应读取官方参考按钮计算样式');
  assert.equal(m1.height, '32px');

  // 同一主题 + 同一参考节点尺寸未变：连续调用零 getComputedStyle，且新按钮也能复用快照完成样式写入
  env.resetCounters();
  for (let i = 0; i < 6; i += 1) {
    insightsMod.syncSidebarInsightsButtonStyle(targetBtnA, pluginsBtn, env.win, null);
  }
  const m2 = insightsMod.syncSidebarInsightsButtonStyle(targetBtnB, pluginsBtn, env.win, null);
  assert.equal(env.getStats().getComputedStyleCalls, 0, '签名与 TTL 命中时不得重复触发 getComputedStyle');
  assert.equal(m2.height, '32px');
  assert.equal(targetBtnB.style.minHeight, '32px');

  // 主题变化时立即失效重采样
  env.doc.documentElement.setAttribute('data-theme', 'light');
  insightsMod.syncSidebarInsightsButtonStyle(targetBtnA, pluginsBtn, env.win, null);
  assert.ok(env.getStats().getComputedStyleCalls >= 1, '主题切换后必须立即失效缓存并重新采样');

  // 参考节点尺寸纪元变化时同样立即失效重采样
  env.resetCounters();
  pluginsBtn._customHeight = '36px';
  pluginsBtn.__agNavSizeEpoch = 2;
  const mResized = insightsMod.syncSidebarInsightsButtonStyle(targetBtnA, pluginsBtn, env.win, null);
  assert.ok(env.getStats().getComputedStyleCalls >= 1, '参考节点尺寸变化后必须重新采样');
  assert.equal(mResized.height, '36px');
});

test('W7H-3: insights-and-views 搜索输入单帧 rAF 合并与 860 场会话排行聚合记忆化复用', () => {
  const env = createInstrumentedEnv('visible');
  buildSidebarHostScaffold(env.doc);
  const dataset = buildLargeSessionsDataset(860);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => dataset
  });
  ctrl.syncMount('zh-CN');
  ctrl.openContextDetails();
  env.flushNextAnimationFrame();

  const pageEl = ctrl.getPageEl();
  const searchInp = pageEl.querySelector('[data-om-ci-search]');
  assert.ok(searchInp, '应渲染会话搜索框');

  // 同一帧连续击键 5 次，仅合并调度 1 次 rAF，且保留最新光标位置与焦点
  env.resetCounters();
  const keystrokes = ['d', 'de', 'dee', 'deep', 'deepseek'];
  for (const text of keystrokes) {
    searchInp.value = text;
    searchInp.selectionStart = text.length;
    searchInp.selectionEnd = text.length;
    searchInp.dispatchEvent({ type: 'input', target: searchInp });
  }
  assert.equal(env.getStats().totalRafScheduled, 1, '同一帧连续搜索输入必须合并为单次 requestAnimationFrame');

  env.flushNextAnimationFrame();
  env.flushNextAnimationFrame();

  const expectedCount = dataset.sessions.filter((s) => s.title.toLowerCase().includes('deepseek')).length;
  const countBadge = pageEl.querySelector('.ag-ci-session-count');
  assert.equal(Number(countBadge.textContent), expectedCount, '860 场会话关键词过滤计数必须精确一致');

  const restoredSearch = pageEl.querySelector('[data-om-ci-search]');
  assert.equal(env.doc.activeElement, restoredSearch, '重绘后搜索框焦点零丢失');
  assert.equal(restoredSearch.selectionStart, 'deepseek'.length, '重绘后搜索框光标位置零丢失');

  // 账本与筛选条件签名未变时再次触发 syncMount / 重绘，命中三层记忆化缓存，跳过 O(N) 重算
  const beforeState = ctrl.getState();
  ctrl.syncMount('zh-CN');
  const afterState = ctrl.getState();
  assert.ok(afterState.ledgerMemoHits > beforeState.ledgerMemoHits, '数据源未变时应复用账本富化缓存');
  assert.ok(afterState.sessionAggMemoHits > beforeState.sessionAggMemoHits, '筛选签名未变时应复用千场会话排序聚合缓存');

  // 独立验证 pageCtrl.filterSessions 在 860 场会话上的记忆化与条件切换准确性
  const pageOnlyCtrl = insightsMod.createContextInsightsPageController({ includeArchived: true });
  pageOnlyCtrl.setFilters({ searchQuery: 'deepseek', projectFilter: 'alpha-core' });
  const r1 = pageOnlyCtrl.filterSessions(dataset.sessions);
  const r2 = pageOnlyCtrl.filterSessions(dataset.sessions);
  assert.equal(r1, r2, '相同数组与筛选键调用 filterSessions 应直接命中记忆化引用');
  assert.ok(r1.length > 0 && r1.every((s) => s.project === 'alpha-core' && s.title.includes('DeepSeek')));

  ctrl.destroy();
});

test('W7H-4: aux-quick-switch 后台隐藏态 Observer 短路休眠与恢复可见单帧补刷', () => {
  const env = createInstrumentedEnv('visible');
  const scope = env.doc.createElement('div');
  scope.setAttribute('data-side-panel-focus-scope', 'true');
  const strip = env.doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  strip.setAttribute('data-active-tab-id', 'swarm');
  const swarmBtn = env.doc.createElement('button');
  swarmBtn.setAttribute('data-tab-id', 'swarm');
  swarmBtn.textContent = 'Swarm';
  const plusBtn = env.doc.createElement('button');
  plusBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
  strip.appendChild(swarmBtn);
  strip.appendChild(plusBtn);

  const body = env.doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  const swarmPane = env.doc.createElement('div');
  swarmPane.setAttribute('data-testid', 'swarm-view');
  body.appendChild(swarmPane);
  scope.appendChild(strip);
  scope.appendChild(body);
  env.doc.body.appendChild(scope);

  const pluginHost = env.doc.createElement('div');
  pluginHost.id = 'ag-context-meter';

  const nativeCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialActive: true,
    getPluginHost: () => pluginHost
  });
  nativeCtrl.sync(scope, pluginHost, { forceActive: true });
  assert.equal(nativeCtrl.getState().active, true);

  const qsContainer = env.doc.createElement('div');
  env.doc.body.appendChild(qsContainer);
  const qsCtrl = auxQuickSwitchMod.createAuxQuickSwitchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN'
  });
  qsCtrl.mount(qsContainer);

  env.flushNextAnimationFrame();
  env.resetCounters();

  // 切入后台隐藏态，宿主切换原生标签并连续触发 strip MutationObserver / ResizeObserver
  env.setVisibility('hidden');
  env.resetCounters();
  strip.resetAttrWrites();

  strip.setAttribute('data-active-tab-id', 'browser');
  const stripWritesAfterHost = strip._attrWrites;
  for (let i = 0; i < 5; i += 1) {
    for (const mo of env.activeMutationObservers) mo.trigger();
    for (const ro of env.activeResizeObservers) ro.trigger();
  }
  qsCtrl.sync({ lang: 'en', layoutMode: 'split', mode: 'both' });

  assert.equal(env.getStats().totalRafScheduled, 0, '后台隐藏态下辅助栏 Observer 不得调度 rAF');
  assert.equal(strip._attrWrites, stripWritesAfterHost, '后台隐藏态下不得改写页签条 DOM 属性');
  assert.equal(nativeCtrl.getState().pendingHiddenSync, true);
  assert.equal(qsCtrl.getState().pendingHiddenSync, true);

  // 切回可见态：单帧合并补刷，自动响应宿主 activeTabId 切换与快切条英文/并排状态
  env.setVisibility('visible');
  assert.ok(env.getStats().pendingRafCount <= 2 && env.getStats().pendingRafCount >= 1);
  env.flushNextAnimationFrame();

  assert.equal(nativeCtrl.getState().pendingHiddenSync, false);
  assert.equal(nativeCtrl.getState().active, false, '补刷后应识别宿主已切到 browser 原生页签并让出激活态');
  assert.equal(qsCtrl.getState().pendingHiddenSync, false);
  assert.equal(qsContainer.querySelector('#ag-aux-quick-switch-bar').getAttribute('data-aux-layout-mode'), 'split');

  nativeCtrl.destroy();
  qsCtrl.destroy();
});

test('W7H-5: aux-quick-switch 页签栏与快切胶囊脏检查（挂载状态与激活签名未变时跳过冗余 DOM 属性重写）', () => {
  const env = createInstrumentedEnv('visible');
  const scope = env.doc.createElement('div');
  scope.setAttribute('data-side-panel-focus-scope', 'true');
  const strip = env.doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  strip.setAttribute('data-active-tab-id', 'swarm');
  const swarmBtn = env.doc.createElement('button');
  swarmBtn.setAttribute('data-tab-id', 'swarm');
  const plusBtn = env.doc.createElement('button');
  plusBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
  strip.appendChild(swarmBtn);
  strip.appendChild(plusBtn);
  const body = env.doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  body.appendChild(env.doc.createElement('div'));
  scope.appendChild(strip);
  scope.appendChild(body);
  env.doc.body.appendChild(scope);

  const pluginHost = env.doc.createElement('div');
  const nativeCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    initialActive: true,
    getPluginHost: () => pluginHost
  });

  const firstRes = nativeCtrl.sync(scope, pluginHost, { forceActive: true });
  assert.equal(firstRes.active, true);

  const tabWrap = strip.querySelector(`#${auxQuickSwitchMod.AUX_NATIVE_TAB_WRAP_ID}`);
  assert.ok(tabWrap);
  strip.resetAttrWrites();
  body.resetAttrWrites();
  tabWrap.resetAttrWrites();
  pluginHost.resetAttrWrites();

  for (let i = 0; i < 5; i += 1) {
    const res = nativeCtrl.sync(scope, pluginHost, { forceActive: true, lang: 'zh-CN' });
    assert.equal(res.skippedDomWrite, true, '签名未变时 sync 应短路跳过 DOM 重写');
  }
  assert.equal(nativeCtrl.getState().skippedSyncCount, 5);
  assert.equal(strip._attrWrites + body._attrWrites + tabWrap._attrWrites + pluginHost._attrWrites, 0, '脏检查命中时必须零 DOM 属性写入');

  nativeCtrl.destroy();
});

test('W7H-6: aux-quick-switch 双样式表 GPU 合成层微过渡、:focus-visible、按压不变形与 prefers-reduced-motion 契约', () => {
  const qsCss = auxQuickSwitchMod.AUX_QS_CSS;
  const nativeCss = auxQuickSwitchMod.AUX_NATIVE_TAB_CSS;

  for (const [label, rawCss] of [['AUX_QS_CSS', qsCss], ['AUX_NATIVE_TAB_CSS', nativeCss]]) {
    const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /transition\s*:\s*all\b/i, `${label} 严禁使用 transition: all`);
    assert.doesNotMatch(css, /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i, `${label} 严禁 font-weight >= 600`);
    assert.doesNotMatch(css, /:has\s*\(/i, `${label} 严禁 Light DOM :has() 选择器`);
    assert.match(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/, `${label} 必须包含 prefers-reduced-motion: reduce`);
    assert.match(css, /:focus-visible\s*\{/, `${label} 必须具备清晰的 :focus-visible 键盘焦点样式`);
    assert.match(css, /transition\s*:[^;]*(?:background-color|opacity|transform)/, `${label} 应包含 GPU 友好的微过渡属性`);
    assert.doesNotMatch(css, /:active[^{]*\{[^}]*scale\s*\(/i, `${label} 按压态必须保持仅轻微变深不变形，严禁添加缩放`);
  }
});

test('W7H-7: external-models-ui 数百远端模型搜索串预计算缓存（id + label 小写）与无正则精准过滤', () => {
  const entries = [];
  for (let i = 0; i < 520; i += 1) {
    entries.push({
      model: {
        id: i === 250 ? 'deepseek-ai/DeepSeek-R1-0528' : `vendor-${i % 7}/model-v${i}`,
        label: i === 250 ? 'DeepSeek R1 Reasoning Flagship' : (i === 410 ? 'Claude Sonnet Vision Pro' : `Standard Model ${i}`),
        upstreamId: i === 410 ? 'anthropic.claude-sonnet-v5' : ''
      }
    });
  }

  const memoBox = { entriesRef: null, entriesLen: -1, normQuery: null, result: [], precomputeCount: 0, cacheHits: 0 };

  // 按 label 独占词过滤（验证 id + label 组合规范化索引）
  const hitByLabel = extModelsMod.filterDetectEntries(entries, 'Reasoning Flagship', memoBox);
  assert.equal(hitByLabel.length, 1);
  assert.equal(hitByLabel[0].model.id, 'deepseek-ai/DeepSeek-R1-0528');
  assert.equal(memoBox.precomputeCount, 520, '520 个远端模型应一次性完成 _searchNorm 预计算');

  // 重复同一查询直接命中 memoBox，零重算
  const hitByLabelCached = extModelsMod.filterDetectEntries(entries, '  REASONING FLAGSHIP  ', memoBox);
  assert.equal(hitByLabelCached, hitByLabel);
  assert.equal(memoBox.cacheHits, 1);
  assert.equal(memoBox.precomputeCount, 520, '后续查询不得重复拼接计算 _searchNorm');

  // 多关键词跨 id + label + upstreamId 组合匹配
  const hitMultiTokens = extModelsMod.filterDetectEntries(entries, 'anthropic vision', memoBox);
  assert.equal(hitMultiTokens.length, 1);
  assert.equal(hitMultiTokens[0].model.label, 'Claude Sonnet Vision Pro');
  assert.equal(memoBox.precomputeCount, 520);
});

test('W7H-8: external-models-ui 远端检测列表搜索输入单帧 rAF 合并局部刷新，保持焦点与光标零丢失', async () => {
  const env = createInstrumentedEnv('visible');
  const container = env.doc.createElement('div');
  env.doc.body.appendChild(container);

  const remoteEntries = Array.from({ length: 240 }, (_, idx) => ({
    model: {
      id: idx % 40 === 0 ? `deepseek-r1-distill-${idx}` : `generic-llm-${idx}`,
      label: idx % 40 === 0 ? `DeepSeek Distill ${idx}` : `Generic LLM ${idx}`,
      context: 128000,
      output: 8192
    }
  }));

  const ctrl = extModelsMod.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (payload) => {
      if (payload && payload.detect) {
        return { ok: true, entries: remoteEntries };
      }
      return {
        ok: true,
        config: { enabled: true, providers: [] },
        presets: [
          {
            preset: 'deepseek',
            name: 'DeepSeek',
            protocol: 'chat',
            baseUrl: 'https://api.deepseek.com/v1',
            models: []
          }
        ],
        prices: {}
      };
    }
  });

  await ctrl.load(true);
  const buttons = container.querySelectorAll('.ctx-ext-toolbar .ctx-ext-btn');
  const detectBtn = buttons[0];
  assert.ok(detectBtn, '应渲染检测模型按钮');

  detectBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  const searchInp = container.querySelector('.ctx-ext-detect-search');
  assert.ok(searchInp, '检测完成后应渲染远端模型过滤输入框');
  searchInp.focus();
  searchInp.setSelectionRange(3, 3);

  const initialGridRenders = ctrl.getState().detectFilterStats.gridRenderCount;
  env.resetCounters();

  // 同一帧连续输入 6 次，验证仅调度 1 次 rAF 局部更新 dGrid，且输入框节点、焦点与光标零丢失
  for (const q of ['d', 'di', 'dis', 'dist', 'disti', 'distill']) {
    searchInp.value = q;
    searchInp.setSelectionRange(q.length, q.length);
    searchInp.dispatchEvent({ type: 'input', target: searchInp });
  }

  assert.equal(env.getStats().totalRafScheduled, 1, '连续击键必须合并为单帧 requestAnimationFrame');
  assert.equal(ctrl.getState().detectFilterStats.gridRenderCount, initialGridRenders, 'rAF 触发前不重复同步刷写网格');

  env.flushNextAnimationFrame();

  assert.equal(ctrl.getState().detectFilterStats.gridRenderCount, initialGridRenders + 1, '单帧仅刷新一次检测列表网格');
  assert.equal(container.querySelector('.ctx-ext-detect-search'), searchInp, '搜索框 DOM 节点不得被销毁重建');
  assert.equal(env.doc.activeElement, searchInp, '搜索框焦点必须保持零丢失');
  assert.equal(searchInp.selectionStart, 'distill'.length, '搜索框光标位置必须保持零丢失');

  const renderedItems = container.querySelectorAll('.ctx-ext-detect-item');
  assert.equal(renderedItems.length, 6, '240 个模型中每 40 个命中 1 个 distill，共 6 项');

  ctrl.destroy();
});

test('W7H-9: external-models-ui 样式红线守卫（零 #7c5cff 紫色、零 font-weight >= 600、文本输入框零聚焦外圈框且按钮保留焦点与按压反馈）', () => {
  const css = extModelsMod.buildExternalModelsCenterCss();

  assert.doesNotMatch(css, /#7c5cff\b/i, 'external-models-ui 严禁出现 #7c5cff 紫色');
  assert.doesNotMatch(css, /#(?:7c3aed|8b5cf6|a855f7|9333ea|6d28d9)\b/i, 'external-models-ui 严禁出现任何紫色色值');
  assert.doesNotMatch(css, /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i, 'external-models-ui 严禁 font-weight >= 600');
  assert.doesNotMatch(css, /transition\s*:\s*all\b/i, 'external-models-ui 严禁 transition: all');
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/, '必须包含 prefers-reduced-motion: reduce');

  // 文本输入框零聚焦外圈框
  const inputFocusVis = css.match(/\.ctx-ext-input:focus-visible\s*\{([^}]*)\}/);
  const inputFocus = css.match(/\.ctx-ext-input:focus\s*\{([^}]*)\}/);
  assert.ok(inputFocusVis && /outline\s*:\s*none/i.test(inputFocusVis[1]) && /box-shadow\s*:\s*none/i.test(inputFocusVis[1]));
  assert.ok(inputFocus && /outline\s*:\s*none/i.test(inputFocus[1]) && /box-shadow\s*:\s*none/i.test(inputFocus[1]));
  assert.doesNotMatch(inputFocus[1], /accent|primary|7c5cff|3b82f6|4f8cff/i, '文本输入框聚焦态严禁强调色/紫色外框');

  // 按钮保留清晰 :focus-visible 与 :active 按压反馈
  assert.match(css, /\.ctx-ext-btn:focus-visible[\s\S]*?outline:\s*2px\s+solid/, '按钮必须保留清晰 :focus-visible 焦点框');
  assert.match(css, /\.ctx-ext-btn:active:not\(:disabled\)\s*\{[^}]*transform:\s*scale\(0\.97\)/, '按钮必须保留 :active 按压反馈');
});

test('W7H-10: 三模块销毁/卸载后全部监听器、Observer、rAF 与定时器干净释放零泄漏，且四文件零禁用词', async () => {
  const env = createInstrumentedEnv('visible');
  buildSidebarHostScaffold(env.doc);

  // 1) insights-and-views 挂载、打开全页、触发隐藏态挂起与搜索 rAF 后立即 destroy
  const insightsCtrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => buildLargeSessionsDataset(30)
  });
  insightsCtrl.syncMount('zh-CN');
  insightsCtrl.openContextDetails();
  const ciSearch = insightsCtrl.getPageEl().querySelector('[data-om-ci-search]');
  ciSearch.value = 'abc';
  ciSearch.dispatchEvent({ type: 'input', target: ciSearch });

  // 2) aux-quick-switch 两个控制器挂载并触发挂起
  const auxScope = env.doc.createElement('div');
  auxScope.setAttribute('data-side-panel-focus-scope', 'true');
  const strip = env.doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  const body = env.doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  auxScope.appendChild(strip);
  auxScope.appendChild(body);
  env.doc.body.appendChild(auxScope);

  const pluginHost = env.doc.createElement('div');
  const nativeAuxCtrl = auxQuickSwitchMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    window: env.win,
    getPluginHost: () => pluginHost
  });
  nativeAuxCtrl.sync(auxScope, pluginHost, { forceActive: true });

  const qsHost = env.doc.createElement('div');
  env.doc.body.appendChild(qsHost);
  const qsCtrl = auxQuickSwitchMod.createAuxQuickSwitchController({
    document: env.doc,
    window: env.win
  });
  qsCtrl.mount(qsHost);

  // 3) external-models-ui 挂载、打开检测面板并触发搜索 rAF
  const extHost = env.doc.createElement('div');
  env.doc.body.appendChild(extHost);
  const extCtrl = extModelsMod.createExternalModelsController({
    getContainer: () => extHost,
    callCustomModelsApi: async (p) => (p?.detect
      ? { ok: true, entries: [{ model: { id: 'deepseek-chat', label: 'DeepSeek Chat' } }] }
      : { ok: true, config: { enabled: true, providers: [] }, presets: [{ preset: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com', models: [] }], prices: {} })
  });
  await extCtrl.load(true);
  extHost.querySelectorAll('.ctx-ext-toolbar .ctx-ext-btn')[0].click();
  await new Promise((r) => setTimeout(r, 10));
  const extSearch = extHost.querySelector('.ctx-ext-detect-search');
  extSearch.value = 'deep';
  extSearch.dispatchEvent({ type: 'input', target: extSearch });

  env.setVisibility('hidden');
  for (const mo of env.activeMutationObservers) mo.trigger();
  for (const ro of env.activeResizeObservers) ro.trigger();

  // 统一执行 destroy()
  insightsCtrl.destroy();
  nativeAuxCtrl.destroy();
  qsCtrl.destroy();
  extCtrl.destroy();

  const finalStats = env.getStats();
  assert.equal(finalStats.docListenerCount, 0, 'destroy 后 document 监听器必须 100% 释放归零');
  assert.equal(finalStats.winListenerCount, 0, 'destroy 后 window 监听器必须 100% 释放归零');
  assert.equal(finalStats.mutationObserverCount, 0, 'destroy 后所有 MutationObserver 必须 disconnect');
  assert.equal(finalStats.resizeObserverCount, 0, 'destroy 后所有 ResizeObserver 必须 disconnect');
  assert.equal(finalStats.pendingRafCount, 0, 'destroy 后所有挂起 requestAnimationFrame 必须取消');
  assert.equal(finalStats.activeTimerCount, 0, 'destroy 后所有挂起 setTimeout 必须清理');
  assert.equal(extCtrl.getState().hasGlobalListeners, false);
  assert.equal(extCtrl.getState().hasPendingDetectRaf, false);

  // 永久红线：校验本任务书全部 4 个文件零禁用词
  const bannedRe = new RegExp('\\u9a7e\\u9a76\\u8231|\\u99d5\\u99db\\u8259|cock\\x70it|\\u5723\\u8bde|\\u8056\\u8a95', 'i');
  const targetFiles = [
    'src/renderer/insights-and-views.js',
    'src/renderer/aux-quick-switch.js',
    'src/renderer/external-models-ui.js',
    'tests/meter-wave7h-insights-aux-extmodels-perf.test.js'
  ];
  for (const rel of targetFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(bannedRe.test(content), false, `文件 ${rel} 触犯违禁词红线`);
  }
});
