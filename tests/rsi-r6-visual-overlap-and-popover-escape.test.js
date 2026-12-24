'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = (() => {
  try { return require('jsdom'); } catch { return { JSDOM: null }; }
})();

const cmdkMod = require('../src/renderer/command-palette-and-nav.js');
const storageUiMod = require('../src/renderer/session-storage-ui.js');
const batchMod = require('../src/renderer/session-batch-manager.js');

function createLightDomStub() {
  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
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
      const plain = this._innerHTML.replace(/<[^>]+>/g, '');
      this.textContent = plain;
    }
    setAttribute(k, v) {
      this.attributes.set(String(k), String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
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
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      e.preventDefault = () => { e.defaultPrevented = true; };
      e.stopPropagation = () => { e.stopped = true; };
      const set = this.listeners.get(e.type);
      if (set) { for (const fn of Array.from(set)) fn(e); }
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click' }); }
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
        cur = cur.parentElement;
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
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
  }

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
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  const win = { innerWidth: 1365, innerHeight: 912, document: doc, navigator: { clipboard: { writeText: async () => {} } } };
  doc.defaultView = win;
  return { doc, win };
}

test('RSI R6-1: 代码块 .ag-cb-bar/.ag-cb-btn 与星标 .ag-msg-star 支持宿主正文全局无根前缀样式，彻底消灭裸文字连写', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(css, /(?:^|\n)\.ag-cb-bar,\s*\n#ag-cmdk-nav-root \.ag-cb-bar/, '代码块工具栏必须支持 #ag-cmdk-nav-root 外部全局选择器');
  assert.match(css, /(?:^|\n)\.ag-cb-btn,\s*\n#ag-cmdk-nav-root \.ag-cb-btn/, '代码块按钮必须支持 #ag-cmdk-nav-root 外部全局选择器');
  assert.match(css, /\.ag-cb-bar\.is-inline\s*\{/, '挂入代码折叠条时必须提供 .is-inline 内联无边框规则');
  assert.match(css, /white-space:\s*nowrap/, '代码块动作按钮必须禁止文字折行');
});

test('RSI R6-2: 提问书签浮条 syncNavCapsuleGeometry 跟随对话视口右边界左移避让右栏，且在独立全页自动隐藏', () => {
  const { doc } = createLightDomStub();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  // 模拟右侧展开 300px 精简概览面板（窗口总宽 1365，对话区右边界 1065）
  convView._rect = { left: 256, top: 40, right: 1065, bottom: 900, width: 809, height: 860 };
  doc.body.appendChild(convView);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({ document: doc, lang: 'zh-CN', observeChatDom: false });
  ctrl.start();

  const geo1 = ctrl.syncNavCapsuleGeometry();
  const cap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);
  assert.equal(geo1.visible, true);
  assert.equal(geo1.rightPx, 312, '右侧面板占 300px 时浮条应左移至 right=312px 贴靠对话区右内侧');
  assert.equal(cap.style.right, '312px');
  assert.equal(cap.hidden, false);

  // 模拟 Antigravity v2.43+ overview-panel 嵌套于 conversation-view 内部右侧 (convRight=1357, ovLeft=1026)
  convView._rect = { left: 257, top: 40, right: 1357, bottom: 900, width: 1100, height: 860 };
  const nestedOv = doc.createElement('div');
  nestedOv.setAttribute('data-testid', 'overview-panel');
  nestedOv._rect = { left: 1026, top: 40, right: 1345, bottom: 900, width: 319, height: 860 };
  convView.appendChild(nestedOv);
  const geoNested = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoNested.rightPx, 351, '嵌套 overview-panel (left=1026) 展开时浮条应移至 1365-1026+12=351px 零压概览文字');

  // 模拟进入社区讨论全屏独立页 -> 自动隐藏提问浮条
  const clPage = doc.createElement('div');
  clPage.id = 'ag-community-lounge-page';
  clPage._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
  doc.body.appendChild(clPage);

  const geo2 = ctrl.syncNavCapsuleGeometry();
  assert.equal(geo2.visible, false);
  assert.equal(geo2.reason, 'standalone');
  assert.equal(cap.hidden, true);

  ctrl.dispose();
});

test('RSI R6-2b: 提问书签浮条支持 isNavCapsuleEnabled 开关，关闭时挂载即隐藏、重算不反弹，重开后恢复避让与独立页隐藏', () => {
  const { doc } = createLightDomStub();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1065, bottom: 900, width: 809, height: 860 };
  doc.body.appendChild(convView);

  // 1) 未传 isNavCapsuleEnabled 时保持默认显示，向后兼容
  const defaultCtrl = cmdkMod.createCommandPaletteAndNavController({ document: doc, lang: 'zh-CN', observeChatDom: false });
  defaultCtrl.start();
  const defaultCap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(defaultCap);
  assert.equal(defaultCap.hidden, false);
  assert.equal(defaultCap.getAttribute('data-ag-nav-hidden-reason'), null);
  defaultCtrl.dispose();

  // 2) 初始关闭时首帧挂载即隐藏，多次几何重算保持隐藏
  let navEnabled = false;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    observeChatDom: false,
    isNavCapsuleEnabled: () => navEnabled
  });
  ctrl.start();
  const cap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);
  assert.equal(cap.hidden, true, '关闭状态下挂载后浮条必须立即隐藏');
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');

  const geoHidden = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoHidden.visible, false);
  assert.equal(geoHidden.reason, 'disabled');
  assert.equal(cap.hidden, true);

  // 模拟窗口点击/视图变化后仍保持隐藏
  doc.dispatchEvent?.({ type: 'click', target: convView });
  const geoStillHidden = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoStillHidden.visible, false);
  assert.equal(geoStillHidden.reason, 'disabled');
  assert.equal(cap.hidden, true);

  // 3) 重新开启后立即恢复显示并遵循右栏避让与独立全页自动隐藏
  navEnabled = true;
  const geoReopened = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoReopened.visible, true);
  assert.equal(geoReopened.rightPx, 312);
  assert.equal(cap.hidden, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), null);

  const clPage = doc.createElement('div');
  clPage.id = 'ag-community-lounge-page';
  clPage._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
  doc.body.appendChild(clPage);
  const geoStandalone = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoStandalone.visible, false);
  assert.equal(geoStandalone.reason, 'standalone');
  assert.equal(cap.hidden, true);
  clPage.remove();

  // 4) 再次关闭后隐藏，销毁重挂载依然保持隐藏
  navEnabled = false;
  const geoOffAgain = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoOffAgain.visible, false);
  assert.equal(geoOffAgain.reason, 'disabled');
  assert.equal(cap.hidden, true);

  ctrl.dispose();
  ctrl.start();
  const remountedCap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(remountedCap);
  assert.equal(remountedCap.hidden, true);
  assert.equal(remountedCap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  ctrl.dispose();
});

test('RSI R6-3: 顶栏磁盘胶囊优先锚定 pane-titlebar-toolbar 避开窗口控制键，且四分类明细卡挂于 body 逃逸顶栏裁剪并支持一键复制摘要', () => {
  const { doc, win } = createLightDomStub();
  const header = doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  const toolbar = doc.createElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  const shareBtn = doc.createElement('button');
  shareBtn.id = 'share-btn';
  toolbar.appendChild(shareBtn);
  const winControls = doc.createElement('div');
  winControls.setAttribute('data-testid', 'custom-window-controls');
  header.appendChild(toolbar);
  header.appendChild(winControls);
  doc.body.appendChild(header);

  let copiedText = '';
  const ctrl = storageUiMod.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeMutations: false,
    writeClipboard: (txt) => { copiedText = txt; },
    getActiveConversationId: () => 'conv-1',
    initialSnapshot: {
      sessions: [{
        conversationId: 'conv-1',
        title: '测试会话',
        totalBytes: 564224,
        transcriptBytes: 234496,
        mediaBytes: 87347,
        tempSystemBytes: 7987,
        artifactOtherBytes: 234394,
        reclaimableBytes: 4096,
        fileCount: 9
      }]
    }
  });
  ctrl.start();

  const wrap = doc.getElementById('ag-topbar-storage-wrap');
  const pill = doc.getElementById('ag-topbar-storage-pill');
  const pop = doc.getElementById('ag-topbar-storage-popover');
  assert.ok(wrap && pill && pop);
  assert.equal(wrap.parentElement, toolbar, '胶囊应优先挂入 pane-titlebar-toolbar 而非落入 custom-window-controls 右侧');
  assert.equal(toolbar.firstChild, wrap, '胶囊应位于工具栏起点远离右上角窗口控制三键');
  assert.equal(pop.parentElement, doc.body, '四分类明细浮层必须挂于 document.body 以逃逸 @container/titlebar 裁剪');

  pill._rect = { left: 820, top: 6, right: 892, bottom: 30, width: 72, height: 24 };
  const coords = ctrl.openTopbarPopover();
  assert.equal(pop.getAttribute('data-open'), 'true');
  assert.equal(coords.top, 38);
  assert.ok(coords.left >= 12 && coords.left <= 1065);

  const copyBtn = doc.getElementById('ag-topbar-copy-session-storage-btn');
  assert.ok(copyBtn, '明细卡头部应提供一键复制当前会话存储摘要按钮');
  copyBtn.click();
  assert.ok(copiedText.includes('对话记录') && copiedText.includes('551 KB'));

  ctrl.dispose();
  assert.equal(doc.getElementById('ag-topbar-storage-popover'), null);
});

test('RSI R6-4: 批量管理按钮强制 nowrap 零断字、动作坞居中避让输入框单行排布、且支持多选态 Ctrl+A 全选与 Esc 退出', () => {
  const css = batchMod.buildSessionBatchCss();
  assert.match(css, /\.ag-sbm-toggle-btn\s*\{[\s\S]*?white-space:\s*nowrap/, '批量管理切换键必须 nowrap 防止断行');
  assert.match(css, /\.ag-sbm-dock-actions\s*\{[\s\S]*?flex-wrap:\s*nowrap/, '批量动作坞必须单行排布防止删除键掉至第二行');

  const { doc, win } = createLightDomStub();
  const sidebar = doc.createElement('aside');
  for (const id of ['s1', 's2', 's3']) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    sidebar.appendChild(row);
  }
  doc.body.appendChild(sidebar);

  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1065, bottom: 900, width: 809, height: 860 };
  const composer = doc.createElement('textarea');
  composer._rect = { left: 300, top: 760, right: 1020, bottom: 860, width: 720, height: 100 };
  convView.appendChild(composer);
  doc.body.appendChild(convView);

  const ctrl = batchMod.createSessionBatchController({ document: doc, window: win, lang: 'zh-CN' });
  ctrl.start(sidebar);
  ctrl.enterSelectionMode();

  // Ctrl+A 一键全选全部 3 个可见会话
  doc.dispatchEvent({
    type: 'keydown',
    key: 'a',
    ctrlKey: true,
    target: doc.body,
    preventDefault() {},
    stopPropagation() {}
  });
  assert.deepEqual(ctrl.getSelectedIds(), ['s1', 's2', 's3']);

  const dock = doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.ok(dock);
  assert.equal(dock.getAttribute('data-open'), 'true');
  assert.equal(dock.style.left, '661px', '动作坞水平中心应对齐对话主区中心');
  assert.equal(dock.style.bottom, '166px', '动作坞底部应悬浮于聊天输入框 (top=760) 正上方 14px (912-760+14=166)');

  // Esc 一键退出多选模式
  doc.dispatchEvent({
    type: 'keydown',
    key: 'Escape',
    target: doc.body,
    preventDefault() {}
  });
  assert.equal(ctrl.isSelectionMode(), false);

  ctrl.dispose();
});

test('RSI R6-5: main.js 静态契约确保精简模式下清理 [data-testid="aux-pane-split"] 右侧 width:0px 分栏残留的 flex-basis 杜绝 388px 右侧空白壳', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('querySelectorAll(\'[data-testid="aux-pane-split"]\')'), '应扫描 aux-pane-split 直接子分栏');
  assert.ok(mainSrc.includes('child.style.flexBasis = \'0px\''), '应将关闭态右侧辅助子分栏残留的 flexBasis 归零以释放主对话区 100% 宽度');
});

