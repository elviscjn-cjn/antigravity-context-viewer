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

  convView._rect = { left: 257, top: 40, right: 1357, bottom: 900, width: 1100, height: 860 };
  const nestedOv = doc.createElement('div');
  nestedOv.setAttribute('data-testid', 'overview-panel');
  nestedOv._rect = { left: 1026, top: 40, right: 1345, bottom: 900, width: 319, height: 860 };
  convView.appendChild(nestedOv);
  const geoNested = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoNested.rightPx, 351, '嵌套 overview-panel (left=1026) 展开时浮条应移至 1365-1026+12=351px 零压概览文字');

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

test('RSI R6-6: 导航胶囊正常对话可见且不误杀非模态面板，在账号额度/设置/全屏独立页/模态弹窗及关闭开关下通过 CSS+JS 双重隐藏', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule\s*\{[\s\S]*?z-index:\s*900\s*;/,
    '导航胶囊 z-index 应为 900（高于对话分栏 20~45，远低于账号上拉菜单与顶层弹窗）'
  );
  assert.doesNotMatch(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule\s*\{[\s\S]*?z-index:\s*2147481500/,
    '导航胶囊不得使用 2147481500 盖住顶层弹窗与账号菜单'
  );
  assert.doesNotMatch(
    css,
    /body:has\(/,
    '禁止在主文档样式表中使用 body:has(...) 选择器，防止任意 DOM 变更触发整页 UpdateLayoutTree'
  );
  assert.ok(
    css.includes('html[data-om-fullpage-active="true"] #ag-cmdk-nav-root .ag-nav-capsule')
      && css.includes('html[data-ag-nav-obscured="true"] #ag-cmdk-nav-root .ag-nav-capsule'),
    '必须通过 html 属性提供纯 CSS 隐藏规则覆盖全屏独立页、原生设置弹窗与账号额度页'
  );

  const { doc } = createLightDomStub();
  let enabled = true;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    observeChatDom: false,
    isNavCapsuleEnabled: () => enabled
  });
  ctrl.start();
  const cap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);

  const geoFallback = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoFallback.visible, true);
  assert.equal(cap.hidden, false);

  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  doc.body.appendChild(convView);

  const geoChat = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoChat.visible, true);
  assert.equal(cap.hidden, false);

  const nonModalCard = doc.createElement('aside');
  nonModalCard.setAttribute('role', 'dialog');
  nonModalCard.setAttribute('aria-modal', 'false');
  nonModalCard._rect = { left: 20, top: 20, right: 320, bottom: 260, width: 300, height: 240 };
  doc.body.appendChild(nonModalCard);
  const geoNonModal = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoNonModal.visible, true, '非模态 role="dialog" 不应导致导航胶囊消失');
  assert.equal(cap.hidden, false);
  nonModalCard.remove();

  const overlayFactories = [
    () => {
      const el = doc.createElement('div');
      el.id = 'ag-cm-host-accounts-page';
      el._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
      return el;
    },
    () => {
      const el = doc.createElement('div');
      el.id = 'ag-cm-host-settings-page';
      el._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
      return el;
    },
    () => {
      const el = doc.createElement('div');
      el.setAttribute('data-testid', 'settings-sidebar');
      el._rect = { left: 0, top: 40, right: 240, bottom: 900, width: 240, height: 860 };
      return el;
    },
    () => {
      const el = doc.createElement('div');
      el.className = 'settings-modal-container';
      el._rect = { left: 120, top: 60, right: 1245, bottom: 860, width: 1125, height: 800 };
      return el;
    },
    () => {
      const el = doc.createElement('div');
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el._rect = { left: 300, top: 180, right: 1060, bottom: 720, width: 760, height: 540 };
      return el;
    }
  ];

  for (const makeOverlay of overlayFactories) {
    const overlay = makeOverlay();
    doc.body.appendChild(overlay);
    const geoHidden = ctrl.syncNavCapsuleGeometry();
    assert.equal(geoHidden.visible, false, '打开账号/设置/模态弹窗时应隐藏右侧导航胶囊');
    assert.equal(geoHidden.reason, 'standalone');
    assert.equal(cap.hidden, true);

    overlay.remove();
    const geoRestored = ctrl.syncNavCapsuleGeometry();
    assert.equal(geoRestored.visible, true, '关闭覆盖页返回对话后应恢复显示导航胶囊');
    assert.equal(cap.hidden, false);
  }

  doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);
  doc.documentElement.setAttribute('data-om-fullpage-active', 'false');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, true);
  assert.equal(cap.hidden, false);

  const navRoot = doc.getElementById('ag-cmdk-nav-root');
  assert.ok(navRoot);
  const selfDialog = doc.createElement('div');
  selfDialog.setAttribute('role', 'dialog');
  selfDialog.setAttribute('aria-modal', 'true');
  selfDialog._rect = { left: 300, top: 100, right: 900, bottom: 600, width: 600, height: 500 };
  navRoot.appendChild(selfDialog);
  const geoSelf = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoSelf.visible, true, '导航根自身内部 dialog 不应触发外部覆盖隐藏');
  assert.equal(cap.hidden, false);

  enabled = false;
  const geoDisabled = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoDisabled.visible, false);
  assert.equal(geoDisabled.reason, 'disabled');
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');

  enabled = true;
  const geoReEnabled = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoReEnabled.visible, true);
  assert.equal(cap.hidden, false);

  ctrl.dispose();
});


test('RSI R6-7: 遮挡物可见性精准识别——排除 overview-panel-host 持久化外壳、忽略隐藏态侧栏/概览并在过渡与点击后即时归位', () => {
  const { doc, win } = createLightDomStub();
  win.getComputedStyle = (el) => el?._computedStyle || el?.style || {};

  const host = doc.createElement('div');
  host.setAttribute('data-testid', 'overview-panel-host');
  host._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };

  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-focused', 'true');
  convView._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  host.appendChild(convView);

  // 关闭态概览面板（visibility: hidden / opacity: 0 / pointer-events: none）
  const closedOv = doc.createElement('div');
  closedOv.setAttribute('data-testid', 'overview-panel');
  closedOv._rect = { left: 960, top: 40, right: 1357, bottom: 900, width: 397, height: 860 };
  closedOv._computedStyle = { visibility: 'hidden', opacity: '0', pointerEvents: 'none' };
  host.appendChild(closedOv);

  // 关闭态右侧侧栏（data-side-panel-open="false" 且祖先 overflow:hidden;width:0px）
  const closedSlot = doc.createElement('div');
  closedSlot._rect = { left: 1357, top: 40, right: 1357, bottom: 900, width: 0, height: 860 };
  closedSlot.style = { overflow: 'hidden', width: '0px' };
  const closedSide = doc.createElement('div');
  closedSide.setAttribute('data-side-panel-open', 'false');
  closedSide._rect = { left: 920, top: 40, right: 1357, bottom: 900, width: 437, height: 860 };
  closedSlot.appendChild(closedSide);
  host.appendChild(closedSlot);
  doc.body.appendChild(host);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false
  });
  ctrl.start();

  const geoClosed = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoClosed.visible, true);
  assert.equal(geoClosed.rightPx, 20, '关闭态概览/侧栏及 overview-panel-host 外壳绝不得误判为遮挡物，胶囊必须紧贴有效右缘 (1365-1357+12=20)');

  // 展开精简概览壳 -> 立即左移避让且书签抽屉同步右距
  const activeCompactOv = doc.createElement('div');
  activeCompactOv.setAttribute('data-ag-cs-overview-shell', '1');
  activeCompactOv._rect = { left: 1020, top: 40, right: 1357, bottom: 900, width: 337, height: 860 };
  host.appendChild(activeCompactOv);
  const geoOpen = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoOpen.visible, true);
  assert.equal(geoOpen.rightPx, 357, '可见精简概览壳 (left=1020) 打开时胶囊应避让至 1365-1020+12=357px');
  const bmDrawer = doc.querySelector('[data-ag-bookmarks-panel]');
  assert.equal(bmDrawer.style.right, '361px', '书签抽屉应同步右距避开右侧概览');

  // 精简概览滑出关闭（opacity: 0）-> 立即归位
  activeCompactOv._computedStyle = { opacity: '0', pointerEvents: 'none' };
  const geoAfterClose = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoAfterClose.rightPx, 20, '精简概览关闭变为 opacity:0 后必须立刻归位到 20px 不滞留正文中央');

  ctrl.dispose();
});

test('RSI R6-8: 真实正文右侧留白宽度自动折叠为 16x40px 贴边拉耳——穿透 px-6 外壳、扣减滚动条、纯 Tailwind 叶子兜底与严格隔离 Composer', () => {
  const { doc, win } = createLightDomStub();
  win.innerWidth = 1440;
  win.innerHeight = 900;
  win.getComputedStyle = (el) => el?._computedStyle || el?.style || {};

  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-focused', 'true');
  convView._rect = { left: 240, top: 40, right: 1440, bottom: 900, width: 1200, height: 860 };
  convView.clientWidth = 1185; // 15px 纵向滚动条
  doc.body.appendChild(convView);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false
  });
  ctrl.start();

  const cap = doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);

  // 1. 1440px 宽屏无右侧面板 + 外层带 padding 的全宽 agent-response 内含居中 768px .prose -> 真实右留白 ~208px -> 保持展开
  const wideWrap = doc.createElement('div');
  wideWrap.setAttribute('data-testid', 'agent-response');
  wideWrap._rect = { left: 264, top: 80, right: 1416, bottom: 260, width: 1152, height: 180 };
  const centeredProse = doc.createElement('div');
  centeredProse.className = 'prose';
  centeredProse._rect = { left: 456, top: 80, right: 1224, bottom: 260, width: 768, height: 180 };
  const centeredP = doc.createElement('p');
  centeredP._rect = { left: 456, top: 96, right: 1224, bottom: 160, width: 768, height: 64 };
  centeredProse.appendChild(centeredP);
  wideWrap.appendChild(centeredProse);
  convView.appendChild(wideWrap);

  const geoWide = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoWide.freeGutterSource, 'prose');
  assert.equal(geoWide.freeGutterPx, 201, '应扣减 15px 滚动条并穿透全宽外壳测得真实居中正文留白 (1425 - 1224 = 201px)');
  assert.equal(geoWide.autoCollapsed, false);
  assert.equal(geoWide.collapsed, false);

  // 1b. 全宽 [data-testid="user-message"] 内部仅含纯 <div> 居中容器与气泡（无 <p> / .prose）时也必须穿透全宽壳测得真实居中右缘
  const pureDivUserMsg = doc.createElement('div');
  pureDivUserMsg.setAttribute('data-testid', 'user-message');
  pureDivUserMsg._rect = { left: 264, top: 20, right: 1416, bottom: 72, width: 1152, height: 52 };
  const centeredBubbleWrap = doc.createElement('div');
  centeredBubbleWrap._rect = { left: 456, top: 20, right: 1224, bottom: 72, width: 768, height: 52 };
  const bubbleInner = doc.createElement('div');
  bubbleInner._rect = { left: 724, top: 20, right: 1224, bottom: 72, width: 500, height: 52 };
  centeredBubbleWrap.appendChild(bubbleInner);
  pureDivUserMsg.appendChild(centeredBubbleWrap);
  convView.appendChild(pureDivUserMsg);
  const geoPureDivUser = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoPureDivUser.freeGutterPx, 201, '纯 <div> 结构的全宽 user-message 不得拉低居中正文留白导致宽屏误折叠');
  assert.equal(geoPureDivUser.collapsed, false);
  pureDivUserMsg.remove();

  // 2. 打开右侧精简概览（left=1040），对话窗格仍有 800px（远大于 520px），但正文右缘扩至 1018 -> 真实余宽 22px -> 立即自动折叠为 16x40px 贴边拉耳
  const compactOv = doc.createElement('div');
  compactOv.setAttribute('data-testid', 'overview-panel');
  compactOv._rect = { left: 1040, top: 40, right: 1440, bottom: 900, width: 400, height: 860 };
  doc.body.appendChild(compactOv);
  wideWrap._rect = { left: 256, top: 80, right: 1024, bottom: 260, width: 768, height: 180 };
  centeredProse._rect = { left: 264, top: 80, right: 1018, bottom: 260, width: 754, height: 180 };
  centeredP._rect = { left: 264, top: 96, right: 1018, bottom: 160, width: 754, height: 64 };

  const geoTight = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoTight.paneWidth, 800, '窗格总宽仍有 800px > 520px');
  assert.equal(geoTight.freeGutterSource, 'prose');
  assert.equal(geoTight.freeGutterPx, 22, '正文右侧仅剩 22px 余宽');
  assert.equal(geoTight.autoCollapsed, true, '即使窗格 > 520px，只要正文余宽不足必须自动折叠');
  assert.equal(geoTight.collapsed, true);
  assert.equal(geoTight.rightPx, 400, '贴边拉耳必须 0px 紧贴右侧概览左边框 (1440-1040=400)');
  assert.equal(cap.getAttribute('data-ag-nav-collapsed'), 'true');
  assert.equal(cap.className.includes('is-narrow-compact'), false, '非极窄窗格(<520px)不得隐藏展开文字标签');

  // 3. 纯 Tailwind 无 .prose/agent-response 布局 + 底部全宽 Composer（textarea + contenteditable + 兄弟 <p>）严格隔离，且消息内联编辑 textarea 不误杀其余消息
  compactOv.remove();
  for (const ch of convView.children.slice()) ch.remove();
  convView.clientWidth = 1200; // 无滚动条
  const headerEl = doc.createElement('header');
  headerEl._rect = { left: 240, top: 40, right: 1440, bottom: 88, width: 1200, height: 48 };
  const h1 = doc.createElement('h1');
  h1._rect = { left: 260, top: 48, right: 460, bottom: 80, width: 200, height: 32 };
  headerEl.appendChild(h1);

  const msgList = doc.createElement('div');
  msgList.className = 'messages';
  msgList._rect = { left: 240, top: 88, right: 1440, bottom: 760, width: 1200, height: 672 };
  const inlineEdit = doc.createElement('div');
  inlineEdit._rect = { left: 240, top: 96, right: 1440, bottom: 160, width: 1200, height: 64 };
  const inlineTa = doc.createElement('textarea');
  inlineTa._rect = { left: 264, top: 100, right: 900, bottom: 148, width: 636, height: 48 };
  inlineEdit.appendChild(inlineTa);
  const codeMsg = doc.createElement('div');
  codeMsg._rect = { left: 240, top: 170, right: 1440, bottom: 320, width: 1200, height: 150 };
  const codeSurface = doc.createElement('div');
  codeSurface.className = 'md-code-surface';
  codeSurface._rect = { left: 264, top: 180, right: 1412, bottom: 300, width: 1148, height: 120 }; // 真实留白 = 28px
  codeMsg.appendChild(codeSurface);
  msgList.appendChild(inlineEdit);
  msgList.appendChild(codeMsg);

  const bottomComposer = doc.createElement('div');
  bottomComposer._rect = { left: 240, top: 760, right: 1440, bottom: 900, width: 1200, height: 140 };
  const compTa = doc.createElement('textarea');
  compTa._rect = { left: 240, top: 768, right: 1440, bottom: 836, width: 1200, height: 68 };
  const compHint = doc.createElement('p');
  compHint._rect = { left: 240, top: 844, right: 1440, bottom: 872, width: 1200, height: 28 };
  bottomComposer.appendChild(compTa);
  bottomComposer.appendChild(compHint);

  convView.appendChild(headerEl);
  convView.appendChild(msgList);
  convView.appendChild(bottomComposer);

  const geoTw = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoTw.freeGutterSource, 'prose');
  assert.equal(geoTw.freeGutterPx, 28, '纯 Tailwind 布局应精准排除顶部 header、底部全宽 composer 与内联编辑框，测得 .md-code-surface 右留白 28px');
  assert.equal(geoTw.collapsed, true);

  ctrl.dispose();
});

test('RSI R6-9: 悬停展开后点击按钮移开自动收回并清空残余焦点、书签抽屉关闭/跳转即时收回及方案 B CSS 契约', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(css, /\.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\)\s*\{[\s\S]*?width:\s*16px;[\s\S]*?height:\s*40px;[\s\S]*?border-radius:\s*10px 0 0 10px;[\s\S]*?border-right-width:\s*0;[\s\S]*?transform-origin:\s*right center;/);
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.doesNotMatch(css, /body:has\(/);

  const { doc, win } = createLightDomStub();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-focused', 'true');
  convView._rect = { left: 256, top: 40, right: 1037, bottom: 900, width: 781, height: 860 };
  const msg = doc.createElement('div');
  msg.setAttribute('data-testid', 'agent-response');
  msg._rect = { left: 274, top: 100, right: 1019, bottom: 360, width: 745, height: 260 }; // 留白 18px -> 折叠态
  convView.appendChild(msg);
  doc.body.appendChild(convView);

  let timerSeq = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms }); return id; };
  const fakeClearTimeout = (id) => { timers.delete(id); };
  const flushTimers = () => {
    const items = Array.from(timers.values());
    timers.clear();
    for (const item of items) item.fn();
  };

  let nowMs = 1000;
  const jumps = [];
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    now: () => nowMs,
    hoverCollapseDelayMs: 240,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    getCurrentSession: () => ({ cascadeId: 'sess-r69' }),
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 0, turnIndex: 1, text: 'Q1' },
      { role: 'user', stepIndex: 2, turnIndex: 2, text: 'Q2' }
    ],
    getCurrentStepIndex: () => 2,
    onJumpToMessage: (p) => jumps.push(p)
  });
  ctrl.start();

  const added = ctrl.toggleBookmarkAt({ cascadeId: 'sess-r69', stepIndex: 0, preview: '首问' });
  const bmId = added.bookmark.id;
  const root = doc.getElementById('ag-cmdk-nav-root');
  const cap = doc.querySelector('[data-ag-nav-capsule]');
  const prevBtn = doc.querySelector('[data-ag-nav-action="prev"]');
  const bmBtn = doc.querySelector('[data-ag-nav-action="bookmarks"]');
  const bmDrawer = doc.querySelector('[data-ag-bookmarks-panel]');

  assert.equal(ctrl.getNavCapsuleState().collapsed, true);
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, false);

  let blurCount = 0;
  prevBtn.blur = () => { blurCount += 1; if (doc.activeElement === prevBtn) doc.activeElement = doc.body; };
  bmBtn.blur = () => { blurCount += 1; if (doc.activeElement === bmBtn) doc.activeElement = doc.body; };

  // 1. 鼠标悬停展开 -> 点击上一提问（触发 pointerdown + focusin）-> 移开鼠标 240ms -> 必须自动收回并 blur 残余焦点
  cap.dispatchEvent({ type: 'mouseenter' });
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, true);
  cap.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', target: prevBtn });
  doc.activeElement = prevBtn;
  nowMs += 10;
  cap.dispatchEvent({ type: 'focusin', target: prevBtn });
  root.dispatchEvent({ type: 'click', target: prevBtn });
  assert.equal(jumps.length, 1);
  assert.equal(ctrl.getNavCapsuleState().focused, false, '鼠标点击按钮触发的 focusin 不得置位键盘 navFocused');

  cap.dispatchEvent({ type: 'mouseleave' });
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, true, '240ms 防抖窗口内保持展开不闪烁');
  flushTimers();
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, false, '离开 240ms 后必须收回贴边拉耳');
  assert.ok(blurCount >= 1, '收回时应清理胶囊内残余焦点');

  // 2. 折叠态悬停打开书签抽屉 -> 点抽屉 × 关闭（无新 mouseleave）-> 立即收回拉耳
  cap.dispatchEvent({ type: 'mouseenter' });
  doc.activeElement = bmBtn;
  root.dispatchEvent({ type: 'click', target: bmBtn });
  assert.equal(bmDrawer.hidden, false);
  assert.equal(ctrl.getNavCapsuleState().bookmarkLocked, true);
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, true);

  const closeX = doc.createElement('button');
  closeX.setAttribute('data-ag-panel-close', 'bookmarks');
  bmDrawer.appendChild(closeX);
  root.dispatchEvent({ type: 'click', target: closeX });
  assert.equal(bmDrawer.hidden, true);
  assert.equal(ctrl.getNavCapsuleState().hovered, false);
  assert.equal(ctrl.getNavCapsuleState().focused, false);
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, false, '关闭书签抽屉后必须立即收回拉耳不卡死');

  // 3. 再次打开书签抽屉 -> 点书签项跳转 -> 同样立即收回拉耳
  cap.dispatchEvent({ type: 'mouseenter' });
  root.dispatchEvent({ type: 'click', target: bmBtn });
  const jumpEl = doc.createElement('button');
  jumpEl.setAttribute('data-ag-bookmark-jump', bmId);
  bmDrawer.appendChild(jumpEl);
  root.dispatchEvent({ type: 'click', target: jumpEl });
  assert.equal(jumps.length, 2);
  assert.equal(bmDrawer.hidden, true);
  assert.equal(ctrl.getNavCapsuleState().hoverExpanded, false, '书签跳转后必须立即收回拉耳');

  ctrl.dispose();
});

test('RSI R6-10 (真 Chromium E2E): 打开精简概览自动收为 16x40px 贴边拉耳(含 150% DPR 0px 对齐)、真鼠标悬停点击收回与关闭概览零滞留', async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const http = require('node:http');
  const { spawn, spawnSync } = require('node:child_process');
  const { setTimeout: delay } = require('node:timers/promises');
  const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium browser');
    return;
  }

  const srcJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const html = `<!doctype html>
  <html lang="zh-CN"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100vw; height: 100vh; overflow: hidden; background: #18181b; color: #f4f4f5; font: 13px/1.5 system-ui; }
    .shell { display: flex; width: 100vw; height: 100vh; }
    .sidebar { width: 240px; flex: 0 0 240px; background: #121215; }
    .conv { position: relative; flex: 1 1 auto; min-width: 0; height: 100%; overflow-y: auto; }
    .right-ov { width: 320px; flex: 0 0 320px; background: #1c1c20; border-left: 1px solid #333; }
    .right-ov.hidden { display: none; }
    .right-ov.faded { visibility: hidden; opacity: 0; pointer-events: none; position: fixed; right: 0; top: 0; bottom: 0; }
    .pad-list { padding: 0 24px; }
    .msg-outer { width: 100%; padding: 8px 0; }
    .msg-prose { max-width: 768px; margin: 0 auto; }
    p { margin: 8px 0; }
  </style></head><body>
    <div class="shell">
      <div class="sidebar">Sidebar</div>
      <div id="conv" class="conv" data-testid="conversation-view" data-focused="true">
        <div class="pad-list">
          <div class="msg-outer" data-testid="agent-response">
            <div class="msg-prose prose"><p>真实 Chromium 贴边导航胶囊回归验证正文内容，测试正文右侧真实余宽测量与 16x40px 贴边拉耳展开收回闭环。</p></div>
          </div>
        </div>
      </div>
      <div id="ov" class="right-ov hidden" data-testid="overview-panel">Overview</div>
    </div>
    <script src="/cmdk.js"></script>
    <script>
      window.__jumps = [];
      window.__ctrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
        document,
        lang: "zh-CN",
        observeChatDom: true,
        getCurrentSession: () => ({ cascadeId: "c-e2e" }),
        getCurrentSessionMessages: () => [
          { role: "user", stepIndex: 0, turnIndex: 1, text: "Q1" },
          { role: "user", stepIndex: 2, turnIndex: 2, text: "Q2" }
        ],
        getCurrentStepIndex: () => 2,
        onJumpToMessage: (p) => { window.__jumps.push(p); }
      });
      window.__ctrl.start();
      window.__ready = true;
    </script>
  </body></html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/cmdk.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(srcJs);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-nav-v134-e2e-'));
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1600,900', `${origin}/`
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  try {
    const deadline = Date.now() + 15000;
    while (!cdp && Date.now() < deadline) {
      await delay(80);
      try {
        const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        if (!port) continue;
        const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
        const tab = tabs.find((entry) => entry.url === `${origin}/`);
        if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
      } catch { }
    }
    assert.ok(cdp, 'Headless Chromium 应成功启动并连接 CDP');
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await waitForPageReady(cdp, 'window.__ready === true', 8000);

    // 1. 1600px 宽屏 + px-6 外壳 -> 真实右留白 >= 240px -> 保持常驻展开
    const wide = await cdp.evaluate('window.__ctrl.syncNavCapsuleGeometry()');
    assert.equal(wide.freeGutterSource, 'prose');
    assert.ok(wide.freeGutterPx >= 240, `宽屏应穿透 px-6 外壳测得大留白，实得 ${wide.freeGutterPx}`);
    assert.equal(wide.collapsed, false);

    // 2. 1220px 打开精简概览（对话窗格仍有 660px > 520px）-> 因正文余宽仅 24px 自动折叠为 16x40px 贴边拉耳且右缘 0px 贴齐概览
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1220, height: 820, deviceScaleFactor: 1, mobile: false });
    await delay(80);
    const earGeo = await cdp.evaluate(`(() => {
      document.getElementById('ov').classList.remove('hidden');
      const geo = window.__ctrl.syncNavCapsuleGeometry();
      const capR = document.querySelector('[data-ag-nav-capsule]').getBoundingClientRect();
      const ovR = document.getElementById('ov').getBoundingClientRect();
      return {
        geo,
        w: Math.round(capR.width),
        h: Math.round(capR.height),
        gap: Math.round((ovR.left - capR.right) * 100) / 100,
        x: Math.round(capR.left + capR.width / 2),
        y: Math.round(capR.top + capR.height / 2)
      };
    })()`);
    assert.equal(earGeo.geo.paneWidth, 660);
    assert.equal(earGeo.geo.autoCollapsed, true);
    assert.equal(earGeo.geo.collapsed, true);
    assert.equal(earGeo.w, 16);
    assert.equal(earGeo.h, 40);
    assert.equal(earGeo.gap, 0, '贴边拉耳必须 0px 严丝合缝贴齐右侧概览左边界');

    // 3. 真实鼠标移入拉耳 -> 展开 -> 真鼠标点击「上一提问」-> 移开回正文 380ms -> 必须自动收回贴边拉耳
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: earGeo.x, y: earGeo.y });
    await delay(120);
    const prevPos = await cdp.evaluate(`(() => {
      const r = document.querySelector('[data-ag-nav-action="prev"]').getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), st: window.__ctrl.getNavCapsuleState() };
    })()`);
    assert.equal(prevPos.st.hoverExpanded, true);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: prevPos.x, y: prevPos.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: prevPos.x, y: prevPos.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: prevPos.x, y: prevPos.y, button: 'left', clickCount: 1 });
    await delay(40);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 400 });
    await delay(380);
    const afterLeave = await cdp.evaluate('({ st: window.__ctrl.getNavCapsuleState(), jumps: window.__jumps.length })');
    assert.equal(afterLeave.jumps, 1);
    assert.equal(afterLeave.st.hoverExpanded, false, '真实鼠标点击上一提问并移开后必须自动收回贴边拉耳');
    assert.equal(afterLeave.st.focused, false);

    // 4. 150% DPR 缩放下依然 16x40px 且 0px 贴合
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1220, height: 820, deviceScaleFactor: 1.5, mobile: false });
    await delay(100);
    const dpr = await cdp.evaluate(`(() => {
      window.__ctrl.syncNavCapsuleGeometry();
      const capR = document.querySelector('[data-ag-nav-capsule]').getBoundingClientRect();
      const ovR = document.getElementById('ov').getBoundingClientRect();
      return { w: Math.round(capR.width), h: Math.round(capR.height), gap: Math.round((ovR.left - capR.right) * 100) / 100 };
    })()`);
    assert.equal(dpr.w, 16);
    assert.equal(dpr.h, 40);
    assert.equal(dpr.gap, 0);

    // 5. 概览变为 visibility:hidden / opacity:0 隐藏关闭态 -> 胶囊立即归位最右边缘，零滞留
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(80);
    const afterFade = await cdp.evaluate(`(() => {
      const ov = document.getElementById('ov');
      ov.classList.add('faded');
      return window.__ctrl.syncNavCapsuleGeometry();
    })()`);
    assert.equal(afterFade.rightPx, 12, '隐藏态概览不得造成胶囊滞留正文中央');
    assert.equal(afterFade.collapsed, false, '恢复宽屏大留白后自动恢复常驻展开态');
  } finally {
    if (cdp) {
      try { await cdp.send('Browser.close'); } catch { }
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
      try { proc.kill(); } catch { }
      if (process.platform === 'win32') {
        try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { }
      }
    }
    server.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }); } catch { }
  }
});
