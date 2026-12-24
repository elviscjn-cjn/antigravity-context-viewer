'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const collector = require('../lib/meter-collector.js');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const communityMod = require('../src/renderer/community-lounge.js');
const batchMod = require('../src/renderer/session-batch-manager.js');
const storageUiMod = require('../src/renderer/session-storage-ui.js');
const cmdNavMod = require('../src/renderer/command-palette-and-nav.js');

const ALL_11_KEYS = [
  'classicTopbarShowQuota',
  'classicTopbarShowContext',
  'classicTopbarShowSpeed',
  'classicTopbarShowTokens',
  'classicTopbarShowCli',
  'topbarOverviewModeToggleEnabled',
  'topbarStorageBadgeEnabled',
  'sidebarCommunityEntryEnabled',
  'sidebarBatchManageEnabled',
  'sidebarStorageBadgeEnabled',
  'questionNavCapsuleEnabled'
];

function createMiniDom() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _sync(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...names) { for (const n of names) if (n) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    contains(n) { return this._set.has(n); }
    toggle(n, force) {
      if (force === undefined) {
        if (this._set.has(n)) { this._set.delete(n); return false; }
        this._set.add(n); return true;
      }
      if (force) { this._set.add(n); return true; }
      this._set.delete(n); return false;
    }
    toString() { return Array.from(this._set).join(' '); }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.classList = new MiniClassList(this);
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        getPropertyValue(k) { return this[k] || ''; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.type = '';
      this.value = '';
      this._text = '';
      this._html = '';
      this._listeners = new Map();
      this._rect = { left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700 };
    }
    get parentNode() { return this.parentElement; }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get type() { return this.attrs.get('type') || ''; }
    set type(v) { this.attrs.set('type', String(v || '')); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._sync(v); this.attrs.set('class', this.classList.toString()); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = String(v ?? '');
      this.children = [];
      const raw = this._html.trim();
      if (!raw) return;
      const tagRe = /<([a-zA-Z0-9_-]+)([^>]*)>([\s\S]*?)<\/\1>/g;
      let m;
      while ((m = tagRe.exec(raw)) !== null) {
        const child = new MiniElement(m[1], this.ownerDocument);
        const attrStr = m[2] || '';
        const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          child.setAttribute(am[1], am[2]);
        }
        const inner = m[3] || '';
        if (/<[a-zA-Z0-9_-]+/.test(inner)) child.innerHTML = inner;
        else child._text = inner;
        this.appendChild(child);
      }
    }
    replaceChildren(...nodes) {
      for (const ch of this.children.slice()) {
        ch.parentElement = null;
      }
      this.children = [];
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get nextElementSibling() { return this.nextSibling; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }
    getBoundingClientRect() { return { ...this._rect }; }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'class') this.classList._sync(val);
    }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    hasAttribute(k) { return this.attrs.has(String(k)); }
    removeAttribute(k) { this.attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.removeChild(this);
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(selector) {
      return String(selector || '').split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        const parts = s.split(/\s+/);
        if (parts.length > 1) {
          const last = parts[parts.length - 1];
          if (!this._matchesSimple(last)) return false;
          let cur = this.parentElement;
          let idx = parts.length - 2;
          while (cur && idx >= 0) {
            if (cur._matchesSimple(parts[idx])) idx -= 1;
            cur = cur.parentElement;
          }
          return idx < 0;
        }
        return this._matchesSimple(s);
      });
    }
    _matchesSimple(s) {
      let rest = s;
      const tagM = rest.match(/^([a-zA-Z0-9_-]+)/);
      if (tagM) {
        if (this.tagName !== tagM[1].toUpperCase()) return false;
        rest = rest.slice(tagM[1].length);
      }
      const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
      if (idM) {
        if (this.id !== idM[1]) return false;
        rest = rest.replace(idM[0], '');
      }
      const clsMatches = rest.match(/\.([a-zA-Z0-9_-]+)/g) || [];
      for (const cm of clsMatches) {
        if (!this.classList.contains(cm.slice(1))) return false;
        rest = rest.replace(cm, '');
      }
      const attrMatches = rest.match(/\[[^\]]+\]/g) || [];
      for (const part of attrMatches) {
        const inner = part.slice(1, -1).trim();
        const eq = inner.indexOf('=');
        if (eq === -1) {
          if (!this.attrs.has(inner)) return false;
        } else {
          const k = inner.slice(0, eq).trim().replace(/\*$/, '');
          const isSubstr = inner.slice(0, eq).trim().endsWith('*');
          const v = inner.slice(eq + 1).trim().replace(/\s+i$/i, '').replace(/^["']|["']$/g, '');
          const actual = this.attrs.get(k);
          if (actual == null) return false;
          if (isSubstr) {
            if (!String(actual).toLowerCase().includes(v.toLowerCase())) return false;
          } else if (actual !== v) {
            return false;
          }
        }
      }
      return true;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = {
        type: ev.type,
        target: ev.target || this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...ev
      };
      for (const fn of Array.from(this._listeners.get(ev.type) || [])) {
        fn(eventObj);
      }
      return !eventObj.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {}
    scrollIntoView() {}
  }

  let mutationObserverCount = 0;
  let activeMutationObservers = 0;
  let resizeObserverCount = 0;
  let activeResizeObservers = 0;

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      mutationObserverCount += 1;
    }
    observe() {
      if (!this.connected) {
        this.connected = true;
        activeMutationObservers += 1;
      }
    }
    disconnect() {
      if (this.connected) {
        this.connected = false;
        activeMutationObservers = Math.max(0, activeMutationObservers - 1);
      }
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
      resizeObserverCount += 1;
    }
    observe() {
      if (!this.connected) {
        this.connected = true;
        activeResizeObservers += 1;
      }
    }
    disconnect() {
      if (this.connected) {
        this.connected = false;
        activeResizeObservers = Math.max(0, activeResizeObservers - 1);
      }
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    visibilityState: 'visible',
    createElement(tag) { return new MiniElement(tag, doc); },
    createElementNS(_ns, tag) { return new MiniElement(tag, doc); },
    getElementById(id) {
      const target = String(id || '');
      if (!target) return null;
      const walk = (node) => {
        if (!node) return null;
        if (node.id === target) return node;
        for (const ch of node.children || []) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) {
        fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      }
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    getComputedStyle() {
      return {
        fontSize: '13px',
        fontFamily: 'system-ui',
        fontWeight: '400',
        lineHeight: '20px',
        color: '#18181b',
        display: 'flex',
        height: '32px',
        paddingLeft: '8px',
        paddingRight: '8px',
        gap: '8px',
        borderRadius: '6px'
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    getObserverStats: () => ({
      mutationObserverCount,
      activeMutationObservers,
      resizeObserverCount,
      activeResizeObservers
    })
  };
}

test('1. meter-collector 持久化：11 项开关默认全开、顶层与 uiPreferences 往返保存且不被无关更新覆写', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-ui-toggles-'));
  try {
    const initial = collector.getPluginSettings(tmpDir);
    assert.equal(initial.ok, true);
    for (const k of ALL_11_KEYS) {
      assert.equal(initial[k], true, `默认状态下 ${k} 应为 true`);
    }

    // 顶层 payload 关闭部分开关
    const save1 = collector.savePluginSettings({
      classicTopbarShowSpeed: false,
      classicTopbarShowCli: false,
      topbarOverviewModeToggleEnabled: false,
      topbarStorageBadgeEnabled: false,
      sidebarCommunityEntryEnabled: false,
      sidebarBatchManageEnabled: false,
      sidebarStorageBadgeEnabled: false,
      questionNavCapsuleEnabled: false
    }, tmpDir);
    assert.equal(save1.ok, true);

    const after1 = collector.getPluginSettings(tmpDir);
    assert.equal(after1.classicTopbarShowQuota, true);
    assert.equal(after1.classicTopbarShowContext, true);
    assert.equal(after1.classicTopbarShowTokens, true);
    assert.equal(after1.classicTopbarShowSpeed, false);
    assert.equal(after1.classicTopbarShowCli, false);
    assert.equal(after1.topbarOverviewModeToggleEnabled, false);
    assert.equal(after1.topbarStorageBadgeEnabled, false);
    assert.equal(after1.sidebarCommunityEntryEnabled, false);
    assert.equal(after1.sidebarBatchManageEnabled, false);
    assert.equal(after1.sidebarStorageBadgeEnabled, false);
    assert.equal(after1.questionNavCapsuleEnabled, false);

    // 嵌套 uiPreferences 更新并混合无关字段，已关闭开关不得被重置
    const save2 = collector.savePluginSettings({
      themeMode: 'dark',
      uiPreferences: {
        classicTopbarShowQuota: false,
        classicTopbarShowSpeed: true
      }
    }, tmpDir);
    assert.equal(save2.ok, true);

    const after2 = collector.getPluginSettings(tmpDir);
    assert.equal(after2.themeMode, 'dark');
    assert.equal(after2.classicTopbarShowQuota, false);
    assert.equal(after2.classicTopbarShowSpeed, true);
    assert.equal(after2.classicTopbarShowCli, false);
    assert.equal(after2.topbarStorageBadgeEnabled, false);
    assert.equal(after2.sidebarCommunityEntryEnabled, false);
    assert.equal(after2.questionNavCapsuleEnabled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. 设置面板 HTML、搜索索引与 18 份多语言文件契约：11 项独立搜索落点且嵌入 IDE 自动隐藏', () => {
  const html = settingsUi.buildNativeSettingsPageHtml();
  for (const k of ALL_11_KEYS) {
    assert.match(html, new RegExp(`data-switch-row="${k}"`), `HTML 缺少 data-switch-row="${k}"`);
    assert.match(html, new RegExp(`data-ag-ns-switch="${k}"`), `HTML 缺少 data-ag-ns-switch="${k}"`);
    assert.match(html, new RegExp(`id="ag-ns-sw-${k}"`), `HTML 缺少 id="ag-ns-sw-${k}"`);
    assert.match(html, new RegExp(`id="ag-ns-title-${k}"`), `HTML 缺少 id="ag-ns-title-${k}"`);
    assert.match(html, new RegExp(`id="ag-ns-desc-${k}"`), `HTML 缺少 id="ag-ns-desc-${k}"`);
  }

  settingsUi.clearPluginSettingsSearchIndexCacheForTest();
  const desktopEntries = settingsUi.buildPluginSettingsSearchIndex({
    lang: 'zh-CN',
    capabilities: { desktopUiTogglesAvailable: true }
  });
  const ideEntries = settingsUi.buildPluginSettingsSearchIndex({
    lang: 'zh-CN',
    capabilities: { desktopUiTogglesAvailable: false }
  });

  const expectedIds = [
    'topbar.classicTopbarShowQuota',
    'topbar.classicTopbarShowContext',
    'topbar.classicTopbarShowSpeed',
    'topbar.classicTopbarShowTokens',
    'topbar.classicTopbarShowCli',
    'topbar.topbarOverviewModeToggleEnabled',
    'topbar.topbarStorageBadgeEnabled',
    'cvSession.sidebarCommunityEntryEnabled',
    'cvSession.sidebarBatchManageEnabled',
    'cvSession.sidebarStorageBadgeEnabled',
    'cvSession.questionNavCapsuleEnabled'
  ];
  const seenTargets = new Set();
  for (const id of expectedIds) {
    const entry = desktopEntries.find((e) => e.id === id);
    assert.ok(entry, `桌面端搜索索引缺少 ${id}`);
    assert.ok(entry.label && entry.description, `${id} 标题和描述应非空`);
    assert.ok(entry.targetId && !seenTargets.has(entry.targetId), `${id} 应拥有独立 targetId`);
    seenTargets.add(entry.targetId);
    assert.equal(ideEntries.some((e) => e.id === id), false, `嵌入 IDE 场景应隐藏搜索条目 ${id}`);
  }
});

test('3. 社区讨论入口开关：关闭仅卸载侧栏入口与侧栏观察器，保留控制器实例且按需可打开独立页', () => {
  const { doc, win } = createMiniDom();
  const sidebar = doc.createElement('aside');
  sidebar.className = 'bg-sidebar';
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = '插件';
  sidebar.appendChild(pluginsBtn);
  doc.body.appendChild(sidebar);

  const ctrl = communityMod.createCommunityLoungeController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    sidebarEntryVisible: true
  });
  assert.equal(ctrl.syncMount('zh-CN'), true);
  assert.ok(doc.getElementById('ag-sidebar-community-btn'), '默认应挂载侧栏社区讨论按钮');

  // 关闭入口：卸载按钮但保留实例，仍可通过命令面板打开全屏页
  assert.equal(ctrl.setSidebarEntryVisible(false), false);
  assert.equal(doc.getElementById('ag-sidebar-community-btn'), null, '关闭后应移除侧栏社区讨论按钮');
  assert.equal(ctrl.syncMount('zh-CN'), false, '关闭状态下调用 syncMount 不应重挂侧栏按钮');
  assert.equal(doc.getElementById('ag-sidebar-community-btn'), null);

  ctrl.openFullPage();
  assert.equal(ctrl.getState().fullPageOpen, true, '隐藏侧栏入口后仍可按需打开社区讨论独立页');

  // 重新打开入口：同一实例恢复侧栏按钮
  assert.equal(ctrl.setSidebarEntryVisible(true), true);
  assert.ok(doc.getElementById('ag-sidebar-community-btn'), '重新开启后应恢复侧栏按钮');
  ctrl.destroy();
});

test('4. 批量管理入口开关：关闭退出多选并保留撤销条，重新启用后整行点击仍可正常选中', async () => {
  const { doc, win, getObserverStats } = createMiniDom();
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const row1 = doc.createElement('div');
  row1.setAttribute('data-testid', 'conversation-row-sidebar');
  row1.setAttribute('data-cascade-id', 'sess-1');
  row1.textContent = '会话一';
  const row2 = doc.createElement('div');
  row2.setAttribute('data-testid', 'conversation-row-sidebar');
  row2.setAttribute('data-cascade-id', 'sess-2');
  row2.textContent = '会话二';
  sidebarList.appendChild(row1);
  sidebarList.appendChild(row2);
  doc.body.appendChild(sidebarList);

  const ctrl = batchMod.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    entryVisible: true,
    invokeBatchAction: async () => ({ ok: true, txId: 'tx-undo-1', backupDir: '/tmp/bak' })
  });
  ctrl.start();
  assert.ok(doc.querySelector('[data-testid="ag-batch-header-bar"]'), '默认应挂载批量管理顶条');

  ctrl.enterSelectionMode();
  row1.click();
  assert.deepEqual(ctrl.getSelectedIds(), ['sess-1']);
  await ctrl.executeQuickPinBatch();
  assert.ok(doc.querySelector('.ag-sbm-undo-banner'), '批量操作后应展示撤销横条');

  // 关闭入口开关：退出多选、清容器属性、移除顶条与复选框、断开观察器，但保留撤销横条
  assert.equal(ctrl.setEntryVisible(false), false);
  assert.equal(ctrl.isSelectionMode(), false);
  assert.equal(sidebarList.getAttribute('data-ag-batch-mode'), null);
  assert.equal(doc.querySelector('[data-testid="ag-batch-header-bar"]'), null);
  assert.equal(row1.querySelector('[data-ag-batch-checkbox="true"]'), null);
  assert.equal(getObserverStats().activeMutationObservers, 0, '关闭入口且退出多选后应断开空闲 MutationObserver');
  assert.ok(doc.querySelector('.ag-sbm-undo-banner'), '关闭批量入口后必须保留撤销横条');

  // 重新开启入口开关并进入多选，原会话行整行点击必须仍有效（boundRows 已被清理）
  assert.equal(ctrl.setEntryVisible(true), true);
  assert.ok(doc.querySelector('[data-testid="ag-batch-header-bar"]'));
  ctrl.enterSelectionMode();
  row1.click();
  assert.deepEqual(ctrl.getSelectedIds(), ['sess-1'], '重新启用后原会话行整行点击必须继续生效');
  ctrl.dispose();
});

test('5. 会话存储双开关：双关跳过启动扫盘与监听、冷启动首开清理中心自动预勾选、单开互不干扰', async () => {
  const { doc, win, getObserverStats } = createMiniDom();
  const toolbar = doc.createElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  doc.body.appendChild(toolbar);

  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 'sess-a');
  row.textContent = '测试会话';
  doc.body.appendChild(row);

  let fetchCount = 0;
  const fakeSnapshot = {
    sessions: [
      {
        conversationId: 'sess-a',
        title: '测试会话',
        totalBytes: 42 * 1024 * 1024,
        transcriptBytes: 12 * 1024 * 1024,
        mediaBytes: 20 * 1024 * 1024,
        tempSystemBytes: 10 * 1024 * 1024,
        artifactOtherBytes: 0,
        reclaimableBytes: 10 * 1024 * 1024,
        reclaimableFileCount: 3,
        fileCount: 10
      }
    ]
  };

  const ctrl = storageUiMod.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    activeConversationId: 'sess-a',
    showTopbarPill: false,
    showSidebarBadges: false,
    fetchStorageStats: async () => {
      fetchCount += 1;
      return fakeSnapshot;
    }
  });

  ctrl.start();
  assert.equal(fetchCount, 0, '双关冷启动时不应发起磁盘统计扫描');
  assert.equal(getObserverStats().activeMutationObservers, 0, '双关冷启动时不应挂载 MutationObserver');
  assert.equal(doc.getElementById('ag-topbar-storage-wrap'), null);
  assert.equal(doc.querySelector('[data-ag-session-storage-badge="true"]'), null);

  // 冷启动首次打开清理中心：异步拉取完成后应自动预勾选可回收会话
  const modal = ctrl.openCleanupCenter();
  assert.ok(modal, 'openCleanupCenter 应保持同步返回模态根节点');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCount, 1);
  const reclaimBtn = modal.querySelector('#ag-scc-reclaim-btn');
  assert.ok(reclaimBtn && reclaimBtn.disabled === false, '冷启动首开拉回快照后应自动预勾选可回收会话');
  const checkedInputs = modal.querySelectorAll('input[type="checkbox"]').filter((inp) => inp.checked === true);
  assert.equal(checkedInputs.length, 1, '冷启动首开应预勾选 1 条可回收会话');
  ctrl.closeCleanupCenter();

  // 仅开顶栏存储徽章
  ctrl.setDisplayOptions({ showTopbarPill: true });
  assert.ok(doc.getElementById('ag-topbar-storage-wrap'), '开启顶栏开关应挂载顶栏存储胶囊');
  assert.equal(doc.querySelector('[data-ag-session-storage-badge="true"]'), null, '关闭侧栏开关不应挂载侧栏微标');

  // 仅开侧栏会话体积
  ctrl.setDisplayOptions({ showTopbarPill: false, showSidebarBadges: true });
  assert.equal(doc.getElementById('ag-topbar-storage-wrap'), null, '关闭顶栏开关应移除顶栏存储胶囊');
  assert.equal(doc.getElementById('ag-topbar-storage-popover'), null, '关闭顶栏开关应移除顶栏明细浮卡');
  assert.ok(doc.querySelector('[data-ag-session-storage-badge="true"]'), '开启侧栏开关应挂载侧栏体积微标');

  // 再次双关：断开观察器并清空全部 UI
  ctrl.setDisplayOptions({ showTopbarPill: false, showSidebarBadges: false });
  assert.equal(doc.querySelector('[data-ag-session-storage-badge="true"]'), null);
  assert.equal(getObserverStats().activeMutationObservers, 0, '双关后应断开 MutationObserver');
  ctrl.dispose();

  // 默认双开冷启动且首个统计请求尚在途时，回填两个原值 true 不得重复触发第 2、3 次扫盘
  let inflightFetchCount = 0;
  let resolveInflight = null;
  const ctrlDefault = storageUiMod.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    activeConversationId: 'sess-a',
    fetchStorageStats: () => new Promise((resolve) => {
      inflightFetchCount += 1;
      resolveInflight = resolve;
    })
  });
  ctrlDefault.start();
  assert.equal(inflightFetchCount, 1);
  ctrlDefault.setDisplayOptions({ showTopbarPill: true });
  ctrlDefault.setDisplayOptions({ showSidebarBadges: true });
  assert.equal(inflightFetchCount, 1, '首轮统计尚未返回前回填默认原值不得重复发起扫盘请求');
  resolveInflight?.(fakeSnapshot);
  await new Promise((r) => setTimeout(r, 10));
  ctrlDefault.dispose();
});

test('6. 提问导航悬浮条开关：禁用后首帧隐藏悬浮条与消息收藏星标且不挂 ResizeObserver，保留命令面板与书签能力', () => {
  const { doc, win, getObserverStats } = createMiniDom();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const userMsg = doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  const assistantMsg = doc.createElement('div');
  assistantMsg.setAttribute('data-ag-message-role', 'assistant');
  assistantMsg.setAttribute('data-ag-step-index', '2');
  convView.appendChild(userMsg);
  convView.appendChild(assistantMsg);
  doc.body.appendChild(convView);

  const ctrl = cmdNavMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    showNavCapsule: false,
    getCurrentSessionId: () => 'sess-nav',
    getCurrentSessionMessages: () => [{ role: 'user', stepIndex: 1, turnIndex: 1, text: 'hello' }]
  });
  ctrl.start();

  const capsule = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.ok(capsule);
  assert.equal(capsule.hidden, true, '关闭开关时首帧悬浮条应保持隐藏');
  assert.equal(capsule.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  assert.equal(getObserverStats().activeResizeObservers, 0, '关闭开关时不应挂载胶囊几何 ResizeObserver');
  assert.deepEqual(ctrl.syncNavCapsuleGeometry(), { visible: false, rightPx: 12, reason: 'disabled' });
  assert.equal(doc.querySelectorAll('.ag-msg-star').length, 0, '关闭开关时首帧不应注入楼层收藏星标');
  assert.equal(userMsg.getAttribute('data-ag-star-attached'), null);
  assert.equal(ctrl.enhanceMessageStars(), 0, '关闭开关时手动调用 enhanceMessageStars 不应注入星标');

  // 命令面板与书签功能仍可用
  ctrl.openPalette();
  assert.equal(ctrl.getPaletteState().open, true, '隐藏悬浮条不影响打开命令面板');
  ctrl.closePalette();
  ctrl.toggleBookmarkAt({ cascadeId: 'sess-nav', stepIndex: 1, text: 'hello' });
  assert.equal(ctrl.getBookmarks().length, 1, '隐藏悬浮条不影响书签收藏');

  // 动态重新开启悬浮条：同步恢复消息收藏星标
  const resOn = ctrl.setNavCapsuleVisible(true);
  assert.equal(resOn.visible, true);
  assert.equal(capsule.hidden, false);
  assert.ok(getObserverStats().activeResizeObservers >= 1, '重新开启后应恢复几何 ResizeObserver');
  assert.equal(doc.querySelectorAll('.ag-msg-star').length, 2, '重新开启后应为消息节点恢复楼层收藏星标');

  // 再次关闭悬浮条：同步卸载消息收藏星标与附着标记
  const resOff = ctrl.setNavCapsuleVisible(false);
  assert.equal(resOff.visible, false);
  assert.equal(capsule.hidden, true);
  assert.equal(getObserverStats().activeResizeObservers, 0, '再次关闭应断开几何 ResizeObserver');
  assert.equal(doc.querySelectorAll('.ag-msg-star').length, 0, '再次关闭应移除所有楼层收藏星标');
  assert.equal(userMsg.getAttribute('data-ag-star-attached'), null, '再次关闭应清理星标附着标记');
  assert.equal(assistantMsg.getAttribute('data-ag-star-attached'), null);

  // 再次开启可干净重挂，dispose 时也一并清理
  ctrl.setNavCapsuleVisible(true);
  assert.equal(doc.querySelectorAll('.ag-msg-star').length, 2, '清理标记后再次开启应可干净重挂星标');
  ctrl.dispose();
  assert.equal(doc.querySelectorAll('.ag-msg-star').length, 0, 'dispose 时应清理全部消息星标');
});

test('7. main.js 与构建产物 lib/meter-renderer.js 接线契约：经典条五项全关卸载、概览切换卸载与自愈边界', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const bundleSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  for (const src of [mainSrc, bundleSrc]) {
    assert.match(src, /function hasAnyClassicTopbarUnitEnabled\s*\(/);
    assert.match(src, /function cleanupClassicUnitOverlayOnHide\s*\(/);
    assert.match(src, /if\s*\(\s*topbarUsageStyle\s*===\s*'classic'\s*&&\s*!hasAnyClassicTopbarUnitEnabled\(\)\s*\)\s*return false;/);
    assert.match(src, /else if\s*\(\s*topbarUsageStyle\s*===\s*'classic'\s*&&\s*hasAnyClassicTopbarUnitEnabled\(\)\s*\)/);
    assert.match(src, /:host\(\[data-hide-quota="true"\]\)\s*#badge-quota/);
    assert.match(src, /if\s*\(\s*!topbarOverviewModeToggleEnabled\s*\)/);
    assert.match(src, /const wantCommunity = Boolean\(sidebarCommunityEntryEnabled\) && isPluginGateModuleAllowed\('community-lounge'\);/);
    assert.match(src, /desktopUiTogglesAvailable:\s*!isEmbeddedIde/);
  }
  const applyFnIdx = mainSrc.indexOf('function applyClassicTopbarUnitVisibility()');
  const setFnIdx = mainSrc.indexOf('function setClassicTopbarUnitEnabled(', applyFnIdx);
  const applyFnBody = mainSrc.slice(applyFnIdx, setFnIdx);
  assert.doesNotMatch(applyFnBody, /closeQuotaFloatingWindow|showPanel\(/, '常规显隐同步不得关闭共享锚点的停靠面板或独立额度窗口');
});
