'use strict';

/**
 * 提问导航悬浮条开关、贴边收起、弹窗避让与 1,758 步长会话增量 DOM 性能综合回归单测
 *
 * 覆盖：
 * 1. PR #513 后端持久化设置项 questionNavCapsuleEnabled 与设置页开关 / 搜索索引 / 无 main.js 双向实时同步；
 * 2. Issue #514 & #517 胶囊 × 一键关闭、Ctrl+K 快捷切换、关闭后快捷键/书签零受损、贴边收起与窄屏 <520px 自动避让；
 * 3. PR #518 z-index: 900、零延迟 CSS 隐藏与外部 [aria-modal="true"] / 设置页 / 账号页覆盖隐藏；
 * 4. Issue #516 2,000 个代码块增量入队分帧预算（<= 6ms/帧、首帧增量挂载 < 25ms、0 次全文档 querySelectorAll('pre')）、
 *    会话路由切换立即清空队列、200ms 提问计数合并节流，以及空闲态 0 infinite CSS 动画与 0 空转 rAF。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const collector = require('../lib/meter-collector.js');
const cmdkMod = require('../src/renderer/command-palette-and-nav.js');

function createDomEnv(options = {}) {
  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    add(...tokens) {
      const s = this._set();
      for (const tok of tokens) if (tok) s.add(tok);
      this.el.className = Array.from(s).join(' ');
    }
    remove(...tokens) {
      const s = this._set();
      for (const tok of tokens) s.delete(tok);
      this.el.className = Array.from(s).join(' ');
    }
    toggle(tok, force) {
      const s = this._set();
      const want = force !== undefined ? Boolean(force) : !s.has(tok);
      if (want) s.add(tok); else s.delete(tok);
      this.el.className = Array.from(s).join(' ');
      return want;
    }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      if (!ref) return this.appendChild(ch);
      const idx = this.children.indexOf(ref);
      if (idx < 0) return this.appendChild(ch);
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.splice(idx, 0, ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      // 向上冒泡以支持委托监听（如 #ag-cmdk-nav-root）
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        cur = cur.parentElement || cur.parentNode;
      }
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        const attrM = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
        if (attrM) {
          const val = this.getAttribute(attrM[1]);
          return attrM[2] !== undefined ? val === attrM[2] : val !== null;
        }
        return this.tagName === part.toUpperCase();
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
  }

  const winListeners = new Map();
  const mutationObservers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      mutationObservers.push(this);
    }
    observe(target, config) { this._targets.push({ target, config }); }
    disconnect() { this._targets = []; }
    trigger(records) { if (this._targets.length > 0) this._cb(records, this); }
  }

  let rafSeq = 1;
  const rafQueue = new Map();
  const requestAnimationFrame = (fn) => {
    const id = rafSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushNextRaf = () => {
    const first = rafQueue.entries().next();
    if (first.done) return false;
    const [id, fn] = first.value;
    rafQueue.delete(id);
    fn();
    return true;
  };

  let docQueryAllPreCalls = 0;
  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.documentElement);
    },
    querySelectorAll(sel) {
      if (String(sel || '').trim() === 'pre') docQueryAllPreCalls += 1;
      return this.documentElement.querySelectorAll(sel);
    },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const win = {
    innerWidth: options.innerWidth || 1365,
    innerHeight: options.innerHeight || 912,
    document: doc,
    localStorage,
    CustomEvent: MockCustomEvent,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    location: { pathname: '/c/session-a', hash: '' },
    navigator: { clipboard: { writeText: async () => { } } },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    localStorage,
    mutationObservers,
    rafQueue,
    requestAnimationFrame,
    cancelAnimationFrame,
    flushNextRaf,
    getDocQueryAllPreCalls: () => docQueryAllPreCalls,
    resetDocQueryAllPreCalls: () => { docQueryAllPreCalls = 0; }
  };
}

function loadContextSettingsUiModule(win, doc) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    window: win,
    document: doc,
    localStorage: win.localStorage,
    CustomEvent: win.CustomEvent,
    globalThis: null,
    console,
    setTimeout,
    clearTimeout,
    Date,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'context-settings-ui.js' });
  return mod.exports;
}

test('T1: lib/meter-collector.js 持久化 questionNavCapsuleEnabled（默认 true，支持顶层与 uiPreferences 写入）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-nav-capsule-pref-'));
  try {
    const initial = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(initial.questionNavCapsuleEnabled, true, '默认应开启提问导航悬浮条');

    const savedOff = collector.savePluginSettings({ questionNavCapsuleEnabled: false }, { stateDir: tmpDir });
    assert.equal(savedOff.ok, true);
    assert.equal(collector.getPluginSettings({ stateDir: tmpDir }).questionNavCapsuleEnabled, false);

    const savedOn = collector.savePluginSettings({ uiPreferences: { questionNavCapsuleEnabled: true } }, { stateDir: tmpDir });
    assert.equal(savedOn.ok, true);
    assert.equal(collector.getPluginSettings({ stateDir: tmpDir }).questionNavCapsuleEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('T2: 设置页 UI 开关、搜索索引与悬浮条零 main.js 冲突实时双向同步（localStorage + CustomEvent + storage）', async () => {
  const env = createDomEnv();
  const settingsApi = loadContextSettingsUiModule(env.win, env.doc);

  // 1) 验证设置页搜索索引命中中英文关键词
  const searchIndex = settingsApi.buildPluginSettingsSearchIndex({
    lang: 'zh-CN',
    capabilities: { questionNavCapsuleAvailable: true },
    bypassCache: true
  });
  const entry = searchIndex.find((item) => item.id === 'cvSession.questionNavCapsuleEnabled');
  assert.ok(entry, '设置搜索索引应包含 cvSession.questionNavCapsuleEnabled');
  assert.equal(entry.subpage, 'session');
  assert.equal(entry.targetId, 'ag-ns-row-question-nav-capsule-enabled');
  assert.ok(entry.keywords.includes('悬浮条') && entry.keywords.includes('floating bar'));

  // 2) 验证构造设置页 DOM 开关并挂入 document.body
  const rootWrap = env.doc.createElement('div');
  const rootEl = env.doc.createElement('div');
  rootEl.id = 'ag-ns-root';
  const rowEl = env.doc.createElement('div');
  rowEl.id = 'ag-ns-row-question-nav-capsule-enabled';
  rowEl.className = 'ag-ns-row is-switch-row';
  const swEl = env.doc.createElement('button');
  swEl.id = 'ag-ns-sw-questionNavCapsuleEnabled';
  swEl.className = 'ag-ns-switch is-on';
  swEl.setAttribute('role', 'switch');
  swEl.setAttribute('aria-checked', 'true');
  swEl.setAttribute('data-ag-ns-switch', 'questionNavCapsuleEnabled');
  rowEl.appendChild(swEl);
  rootEl.appendChild(rowEl);
  rootWrap.appendChild(rootEl);
  env.doc.body.appendChild(rootWrap);

  const onChangeCalls = [];
  settingsApi.initContextSettingsUI(rootWrap, {
    onChange: (key, val) => onChangeCalls.push({ key, val })
  });

  // 未显式传 settings.questionNavCapsuleEnabled 时（模拟不改 main.js），默认兜底为 true
  settingsApi.renderContextSettingsUI(rootWrap, { settings: {}, status: {} });
  assert.equal(swEl.getAttribute('aria-checked'), 'true');

  // 3) 启动导航胶囊控制器（不传 isNavCapsuleEnabled，完全依赖双向同步链路）
  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(convView);

  const savedPayloads = [];
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame,
    saveSettings: async (payload) => { savedPayloads.push(payload); return { ok: true }; }
  });
  ctrl.start();
  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);
  assert.equal(cap.hidden, false);

  // 4) 在设置页点击开关关闭 -> localStorage + CustomEvent 立刻隐藏胶囊
  swEl.click();
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_enabled'), 'false');
  assert.equal(cap.hidden, true, '设置页关闭开关后悬浮条必须当帧立即隐藏');
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  assert.equal(onChangeCalls[0].key, 'questionNavCapsuleEnabled');
  assert.equal(onChangeCalls[0].val, false);

  // 5) 在设置页再次点击开关开启 -> 悬浮条立即恢复
  swEl.click();
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_enabled'), 'true');
  assert.equal(cap.hidden, false, '设置页重新开启开关后悬浮条必须立即恢复显示');

  // 6) 点击胶囊上 × 一键隐藏按钮 -> 同步翻转设置页开关、写入 localStorage 并异步持久化
  const hideBtn = env.doc.querySelector('[data-ag-nav-action="hide"]');
  assert.ok(hideBtn, '胶囊上应提供 × 隐藏微按钮');
  assert.ok(String(hideBtn.getAttribute('title') || '').includes('Ctrl+K'), '隐藏按钮提示必须告知可在设置或 Ctrl+K 重新开启');
  hideBtn.click();
  assert.equal(cap.hidden, true, '点击胶囊 × 必须当帧隐藏悬浮条');
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_enabled'), 'false');
  assert.equal(swEl.getAttribute('aria-checked'), 'false', '胶囊 × 隐藏后必须实时同步关闭设置页中的对应开关');
  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].questionNavCapsuleEnabled, false);

  // 7) 通过跨标签页 storage 事件同步恢复开启
  env.localStorage.setItem('ag_question_nav_capsule_enabled', 'true');
  env.win.dispatchEvent({ type: 'storage', key: 'ag_question_nav_capsule_enabled', newValue: 'true' });
  assert.equal(cap.hidden, false);
  assert.equal(swEl.getAttribute('aria-checked'), 'true');

  // 8) 启动异步拉取后端设置（返回 false）能正确覆盖未改动的默认开启态
  ctrl.dispose();
  env.localStorage.removeItem('ag_question_nav_capsule_enabled');
  const ctrlBoot = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame,
    loadSettings: async () => ({ ok: true, questionNavCapsuleEnabled: false })
  });
  ctrlBoot.start();
  await ctrlBoot.syncNavCapsuleEnabledFromSettings();
  const capBoot = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.equal(capBoot.hidden, true, '启动拉取到后端关闭态后应自动隐藏悬浮条');
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_enabled'), 'false');
  ctrlBoot.dispose();
});

test('T3: 悬浮条关闭后 Ctrl+K 面板、快捷键跳上/下一提问与书签功能 100% 可用，且可通过 Ctrl+K 快捷命令重新开启', () => {
  const env = createDomEnv();
  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(convView);

  const jumps = [];
  let currentStep = 10;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame,
    getCurrentSession: () => ({ cascadeId: 'sess-1', title: '测试会话' }),
    getCurrentStepIndex: () => currentStep,
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 2, turnIndex: 1, text: '第一条提问' },
      { role: 'user', stepIndex: 10, turnIndex: 2, text: '第二条提问' },
      { role: 'user', stepIndex: 24, turnIndex: 3, text: '第三条提问' }
    ],
    onJumpToMessage: (payload) => {
      jumps.push(payload);
      currentStep = payload.stepIndex;
    }
  });
  ctrl.start();

  // 先点击 × 关闭悬浮条
  env.doc.querySelector('[data-ag-nav-action="hide"]').click();
  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.equal(cap.hidden, true);

  // 快捷键 Alt+[ 跳上一提问、Alt+] 跳下一提问
  const handledPrev = ctrl.handleKeyDown({ key: '[', code: 'BracketLeft', altKey: true, target: env.doc.body });
  assert.equal(handledPrev, true);
  assert.equal(jumps[0].stepIndex, 2);

  const handledNext = ctrl.handleKeyDown({ key: ']', code: 'BracketRight', altKey: true, target: env.doc.body });
  assert.equal(handledNext, true);
  assert.equal(jumps[1].stepIndex, 10);

  // 快捷键 Alt+B 收藏当前楼层书签
  const handledBm = ctrl.handleKeyDown({ key: 'b', code: 'KeyB', altKey: true, target: env.doc.body });
  assert.equal(handledBm, true);
  assert.equal(ctrl.getBookmarks('sess-1').length, 1);

  // Ctrl+K 打开命令面板，搜索并执行「显示/隐藏提问导航悬浮条」重新开启
  const handledPalette = ctrl.handleKeyDown({ key: 'k', code: 'KeyK', ctrlKey: true, target: env.doc.body });
  assert.equal(handledPalette, true);
  assert.equal(ctrl.getPaletteState().open, true);

  const matched = cmdkMod.filterCommands('悬浮条', { lang: 'zh-CN' });
  assert.ok(matched.some((c) => c.id === 'nav.capsule.toggle'), 'Ctrl+K 应能搜到显示/隐藏提问导航悬浮条命令');

  const execRes = ctrl.executeCommand('nav.capsule.toggle');
  assert.equal(execRes.ok, true);
  assert.equal(execRes.result.enabled, true);
  assert.equal(cap.hidden, false, '执行 Ctrl+K 快捷命令后应重新开启并显示悬浮条');
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_enabled'), 'true');

  ctrl.dispose();
});

test('T4: 贴边收起/展开微按钮持久化与窄屏 (<520px) 自动紧凑/收起避让态', () => {
  const env = createDomEnv();
  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(convView);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  const collapseBtn = env.doc.querySelector('[data-ag-nav-action="toggle-collapse"]');
  assert.ok(cap && collapseBtn);
  assert.equal(cap.getAttribute('data-ag-nav-collapsed'), 'false');

  // 1) 宽屏下点击贴边收起 -> 进入 .is-collapsed 并持久化到 ag_question_nav_capsule_collapsed
  collapseBtn.click();
  assert.equal(cap.getAttribute('data-ag-nav-collapsed'), 'true');
  assert.ok(cap.classList.contains('is-collapsed'));
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_collapsed'), 'true');
  assert.equal(collapseBtn.getAttribute('aria-expanded'), 'false');

  // 重建控制器仍记住贴边收起态
  ctrl.dispose();
  const ctrl2 = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame
  });
  ctrl2.start();
  const cap2 = env.doc.querySelector('[data-ag-nav-capsule]');
  const collapseBtn2 = env.doc.querySelector('[data-ag-nav-action="toggle-collapse"]');
  assert.equal(cap2.getAttribute('data-ag-nav-collapsed'), 'true', '重启后应自动恢复贴边收起状态');

  // 再次点击展开
  collapseBtn2.click();
  assert.equal(cap2.getAttribute('data-ag-nav-collapsed'), 'false');
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_collapsed'), 'false');

  // 2) 对话主区宽度收缩至 460px (< 520px) -> 自动进入紧凑/半收起避让态
  convView._rect = { left: 256, top: 40, right: 716, bottom: 900, width: 460, height: 860 };
  const narrowGeo = ctrl2.syncNavCapsuleGeometry();
  assert.equal(narrowGeo.visible, true);
  assert.equal(narrowGeo.autoCollapsed, true);
  assert.equal(narrowGeo.collapsed, true);
  assert.equal(cap2.getAttribute('data-ag-nav-auto-collapsed'), 'true');
  assert.equal(cap2.getAttribute('data-ag-nav-collapsed'), 'true');
  assert.ok(cap2.classList.contains('is-narrow-compact'));
  assert.ok(cap2.classList.contains('is-collapsed'));

  // 窄屏下临时点击小把手可展开，不污染宽屏持久化偏好
  collapseBtn2.click();
  assert.equal(cap2.getAttribute('data-ag-nav-collapsed'), 'false');
  assert.equal(env.localStorage.getItem('ag_question_nav_capsule_collapsed'), 'false');

  // 恢复宽屏 (>= 520px) -> 自动退出窄屏避让态
  convView._rect = { left: 256, top: 40, right: 1200, bottom: 900, width: 944, height: 860 };
  const wideGeo = ctrl2.syncNavCapsuleGeometry();
  assert.equal(wideGeo.autoCollapsed, false);
  assert.equal(wideGeo.collapsed, false);
  assert.equal(cap2.getAttribute('data-ag-nav-auto-collapsed'), 'false');

  ctrl2.dispose();
});

test('T5: Issue #516 增量 DOM 性能基准：2,000 个代码块挂载耗时 < 25ms、0 次全文档 pre 扫描、会话切换清队列、200ms 提问计数节流、0 空转 rAF 与 0 infinite 动画', () => {
  // 1) CSS 静态门禁：确认 0 个 infinite CSS 动画
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.doesNotMatch(css, /\binfinite\b/i, 'command-palette-and-nav CSS 空闲静止态必须有 0 个 infinite 动画');

  const env = createDomEnv();
  let activeSessionId = 'session-1758-steps';
  let messages = Array.from({ length: 40 }, (_, i) => ({
    role: 'user',
    stepIndex: i * 10,
    turnIndex: i + 1,
    text: `提问 ${i + 1}`
  }));

  // 使用虚拟时钟精确验证 200ms 节流与分帧预算
  let fakeTimers = [];
  let timerSeq = 1;
  const fakeSetTimeout = (fn, ms) => {
    const id = timerSeq++;
    fakeTimers.push({ id, fn, ms, cancelled: false });
    return id;
  };
  const fakeClearTimeout = (id) => {
    for (const t of fakeTimers) if (t.id === id) t.cancelled = true;
  };

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: true,
    frameBudgetMs: 6,
    questionCountThrottleMs: 200,
    requestAnimationFrame: env.requestAnimationFrame,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    getCurrentSession: () => ({ cascadeId: activeSessionId }),
    getCurrentSessionMessages: () => messages
  });
  ctrl.start();

  // 清零探针，开始测量 2,000 个代码块一次性挂载到大型长会话 DOM 的耗时
  env.resetDocQueryAllPreCalls();
  const chatContainer = env.doc.createElement('div');
  chatContainer.id = 'long-session-1758-steps';
  for (let i = 0; i < 2000; i += 1) {
    const wrap = env.doc.createElement('div');
    const pre = env.doc.createElement('pre');
    const code = env.doc.createElement('code');
    code.className = 'language-js';
    code.textContent = `const step_${i} = ${i};`;
    pre.appendChild(code);
    wrap.appendChild(pre);
    chatContainer.appendChild(wrap);
  }
  env.doc.body.appendChild(chatContainer);

  const chatObs = env.mutationObservers[0];
  assert.ok(chatObs, '应挂载增量 MutationObserver');

  // 测量 MutationObserver 微任务入队 + 首帧预算消费总耗时
  const t0 = performance.now();
  chatObs.trigger([{
    type: 'childList',
    target: env.doc.body,
    addedNodes: [chatContainer],
    removedNodes: []
  }]);
  // 模拟浏览器执行首帧 rAF 切片（每帧预算 <= 6ms）
  const ranFirstFrame = env.flushNextRaf();
  const firstFrameTotalMs = performance.now() - t0;

  assert.equal(ranFirstFrame, true);
  assert.equal(env.getDocQueryAllPreCalls(), 0, 'MutationObserver 增量挂载期间严禁对整棵 document 调用 querySelectorAll("pre")');
  assert.ok(
    firstFrameTotalMs < 25,
    `2,000 个代码块增量入队与首帧切片总耗时应 < 25ms，实测 ${firstFrameTotalMs.toFixed(2)}ms`
  );

  // 2) 若尚未全部消化完，模拟立即切换到新会话 -> 立即清空上一会话剩余队列与 rAF
  const statsMid = ctrl.getPerfStats();
  if (statsMid.pendingWorkCount > 0) {
    activeSessionId = 'session-switched-new';
    const routeChanged = ctrl.onSessionRouteChange();
    assert.equal(routeChanged, true);
    const statsAfterSwitch = ctrl.getPerfStats();
    assert.equal(statsAfterSwitch.pendingWorkCount, 0, '切换会话路由后必须立即清空上一会话尚未处理的队列');
    assert.equal(statsAfterSwitch.hasActiveRaf, false, '清空队列后不应残留活动 rAF');
    assert.ok(statsAfterSwitch.queueClearedCount >= 1);
  } else {
    // 若硬件极快 1 帧就消化了全部 2000 个，也单独测试显式入队 2000 个后切会话清空队列
    const extraContainer = env.doc.createElement('div');
    for (let i = 0; i < 2000; i += 1) {
      const pre = env.doc.createElement('pre');
      pre.textContent = `const extra_${i} = ${i};`;
      extraContainer.appendChild(pre);
    }
    env.doc.body.appendChild(extraContainer);
    ctrl.enqueueAddedNodes([extraContainer]);
    assert.ok(ctrl.getPerfStats().pendingWorkCount > 0);
    activeSessionId = 'session-switched-new';
    assert.equal(ctrl.onSessionRouteChange(), true);
    assert.equal(ctrl.getPerfStats().pendingWorkCount, 0, '切换会话后必须清空待处理队列');
    assert.equal(ctrl.getPerfStats().hasActiveRaf, false);
  }

  // 3) 完整分帧消化一个 2,000 代码块会话后，确认所有节点均增强完毕且静止态 0 空转 rAF
  const fullContainer = env.doc.createElement('div');
  for (let i = 0; i < 2000; i += 1) {
    const wrap = env.doc.createElement('div');
    const pre = env.doc.createElement('pre');
    pre.textContent = `console.log(${i});`;
    wrap.appendChild(pre);
    fullContainer.appendChild(wrap);
  }
  env.doc.body.appendChild(fullContainer);
  ctrl.enqueueAddedNodes([fullContainer]);
  const flushRes = ctrl.flushIncrementalQueue();
  assert.equal(flushRes.done, true);
  assert.equal(fullContainer.querySelectorAll('[data-ag-cb-enhanced="true"]').length, 2000, '分帧消化完成后全部 2,000 个代码块均应完成增强');
  assert.equal(ctrl.getPerfStats().hasActiveRaf, false, '队列清空进入空闲静止态后必须 0 空转 rAF');
  assert.equal(env.rafQueue.size, 0, '空闲静止态 rAF 队列必须为空');

  // 4) 验证 200ms 提问计数合并节流：先消费切会话时排队的刷新，再连续高频触发 50 次只合并为 1 次刷新
  for (const pendingT of fakeTimers) {
    if (!pendingT.cancelled) pendingT.fn();
  }
  fakeTimers = [];
  const beforeRefreshCount = ctrl.getPerfStats().questionCountRefreshCount;
  for (let i = 0; i < 50; i += 1) {
    ctrl.scheduleQuestionCountRefresh();
  }
  assert.equal(
    ctrl.getPerfStats().questionCountRefreshCount,
    beforeRefreshCount,
    '200ms 节流窗口内高频触发不应同步狂刷提问计数'
  );
  const activeTimers = fakeTimers.filter((t) => !t.cancelled);
  assert.equal(activeTimers.length, 1, '50 次提问计数刷新应合并为单个节流定时器');
  assert.ok(activeTimers[0].ms <= 200 && activeTimers[0].ms >= 16, '节流定时器窗口应在 200ms 预算内');
  activeTimers[0].fn();
  assert.equal(
    ctrl.getPerfStats().questionCountRefreshCount,
    beforeRefreshCount + 1,
    '200ms 窗口到期后应仅合并执行 1 次刷新'
  );

  // 打印实测基准数据便于验收留痕
  console.log(`[PERF_BENCHMARK_JSON] ${JSON.stringify({
    codeBlocksCount: 2000,
    firstFrameEnqueueAndSliceMs: Number(firstFrameTotalMs.toFixed(3)),
    fullFlushSlices: flushRes.slices,
    docQueryAllPreCalls: env.getDocQueryAllPreCalls(),
    idleActiveRafCount: env.rafQueue.size
  })}`);

  ctrl.dispose();
});
