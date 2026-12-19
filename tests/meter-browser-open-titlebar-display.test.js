'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');

function createMockNode(tag, doc) {
  const attrs = new Map();
  const classes = new Set();
  const el = {
    nodeType: 1,
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    hidden: false,
    textContent: '',
    innerHTML: '',
    parentElement: null,
    children: [],
    style: {
      display: '',
      visibility: '',
      opacity: '',
      backgroundColor: '',
      backgroundImage: '',
      left: '',
      top: '',
      width: '',
      height: '',
      setProperty(k, v) { this[k] = String(v); },
      removeProperty(k) { delete this[k]; }
    },
    __rect: { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 },
    get className() {
      return Array.from(classes).join(' ');
    },
    set className(v) {
      classes.clear();
      for (const tk of String(v || '').split(/\s+/).filter(Boolean)) classes.add(tk);
    },
    classList: {
      add(...tks) { for (const t of tks) if (t) classes.add(t); },
      remove(...tks) { for (const t of tks) classes.delete(t); },
      contains(t) { return classes.has(t); },
      toggle(t, force) {
        const next = force === undefined ? !classes.has(t) : Boolean(force);
        if (next) classes.add(t); else classes.delete(t);
        return next;
      }
    },
    setAttribute(k, v) {
      const val = String(v);
      if (k === 'id') this.id = val;
      else if (k === 'class') this.className = val;
      attrs.set(k, val);
    },
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (k === 'class') return this.className || null;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      if (k === 'id') return Boolean(this.id);
      if (k === 'class') return classes.size > 0;
      return attrs.has(k);
    },
    removeAttribute(k) {
      if (k === 'id') this.id = '';
      if (k === 'class') classes.clear();
      attrs.delete(k);
    },
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentElement) {
        const idx = ch.parentElement.children.indexOf(ch);
        if (idx >= 0) ch.parentElement.children.splice(idx, 1);
      }
      ch.parentElement = this;
      this.children.push(ch);
      return ch;
    },
    insertBefore(ch, ref) {
      if (!ch) return ch;
      if (ch.parentElement) {
        const idx = ch.parentElement.children.indexOf(ch);
        if (idx >= 0) ch.parentElement.children.splice(idx, 1);
      }
      ch.parentElement = this;
      const refIdx = this.children.indexOf(ref);
      if (refIdx >= 0) this.children.splice(refIdx, 0, ch);
      else this.children.push(ch);
      return ch;
    },
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
      }
    },
    get firstChild() { return this.children[0] || null; },
    get firstElementChild() { return this.children[0] || null; },
    get lastElementChild() { return this.children[this.children.length - 1] || null; },
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    },
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    getBoundingClientRect() {
      const r = this.__rect || { left: 0, top: 0, width: 0, height: 0 };
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        right: r.right !== undefined ? r.right : r.left + r.width,
        bottom: r.bottom !== undefined ? r.bottom : r.top + r.height
      };
    },
    matches(selectorGroup) {
      return matchSelectorGroup(this, selectorGroup);
    },
    closest(selectorGroup) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchSelectorGroup(cur, selectorGroup)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selectorGroup) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (matchSelectorGroup(ch, selectorGroup)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(selectorGroup) {
      return this.querySelectorAll(selectorGroup)[0] || null;
    },
    addEventListener() { },
    removeEventListener() { },
    getContext(kind) {
      if (kind === '2d') {
        return {
          clearRect() { },
          fillRect() { },
          createLinearGradient: () => ({ addColorStop() { } }),
          createRadialGradient: () => ({ addColorStop() { } })
        };
      }
      return null;
    }
  };
  return el;
}

function splitTopLevelCommas(sel) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of String(sel || '')) {
    if (ch === '[' || ch === '(') depth += 1;
    else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function matchSingleCompound(el, rawCompound) {
  let s = rawCompound.trim();
  if (!s || !el || el.nodeType !== 1) return false;
  if (s.includes(' ')) {
    const segs = s.split(/\s+/).filter(Boolean);
    if (segs.length === 2 && segs[1] === 'div:first-child' && segs[0] === '.agy-shell' && s.includes('>')) {
      return false;
    }
    if (rawCompound.includes('>')) {
      const [pSel, cSel] = rawCompound.split('>').map((x) => x.trim());
      if (!el.parentElement) return false;
      const cClean = cSel.replace(':first-child', '');
      if (cSel.includes(':first-child') && el.parentElement.children[0] !== el) return false;
      return matchSingleCompound(el.parentElement, pSel) && matchSingleCompound(el, cClean || '*');
    }
    const leaf = segs[segs.length - 1];
    if (!matchSingleCompound(el, leaf)) return false;
    let p = el.parentElement;
    for (let i = segs.length - 2; i >= 0; i -= 1) {
      while (p && !matchSingleCompound(p, segs[i])) p = p.parentElement;
      if (!p) return false;
      p = p.parentElement;
    }
    return true;
  }

  const attrRe = /\[([^\]=*~^$|]+)(?:([*^$|~]?=)"?([^"\]]*?)"?(?:\s+i)?)?\]/g;
  let m;
  while ((m = attrRe.exec(s)) !== null) {
    const full = m[0];
    const attrName = m[1].trim();
    const op = m[2] || '';
    const expected = m[3] !== undefined ? m[3] : '';
    const caseInsensitive = /\s+i\]$/.test(full);
    if (!op) {
      if (!el.hasAttribute(attrName)) return false;
    } else {
      const actualRaw = el.getAttribute(attrName);
      if (actualRaw === null) return false;
      const a = caseInsensitive ? actualRaw.toLowerCase() : actualRaw;
      const e = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=' && a !== e) return false;
      if (op === '*=' && !a.includes(e)) return false;
    }
  }
  s = s.replace(attrRe, '');

  const idMatch = s.match(/#([A-Za-z0-9_\\.-]+)/);
  if (idMatch) {
    const wantId = idMatch[1].replace(/\\./g, '.');
    if (el.id !== wantId) return false;
    s = s.replace(idMatch[0], '');
  }

  const clsMatches = s.match(/\.[A-Za-z0-9_-]+/g) || [];
  for (const cm of clsMatches) {
    if (!el.classList.contains(cm.slice(1))) return false;
    s = s.replace(cm, '');
  }

  const tag = s.trim();
  if (tag && tag !== '*' && el.tagName !== tag.toUpperCase()) return false;
  return true;
}

function matchSelectorGroup(el, selectorGroup) {
  for (const part of splitTopLevelCommas(selectorGroup)) {
    if (matchSingleCompound(el, part)) return true;
  }
  return false;
}

function createSplitBrowserMockDom() {
  const doc = {
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockNode(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelectorAll('*').find((n) => n.id === id) || null;
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener() { },
    removeEventListener() { }
  };
  doc.documentElement = createMockNode('html', doc);
  doc.head = createMockNode('head', doc);
  doc.body = createMockNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let rafSeq = 1;
  const rafQueue = new Map();
  let nowMs = 1000;
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    performance: { now: () => nowMs },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    getComputedStyle(node) {
      return {
        display: node?.hidden ? 'none' : (node?.style?.display || 'flex'),
        visibility: node?.style?.visibility || 'visible',
        opacity: node?.style?.opacity || '1',
        position: 'relative',
        pointerEvents: '',
        borderRadius: node?.getAttribute?.('data-mock-radius') || '0px',
        borderTopLeftRadius: node?.getAttribute?.('data-mock-radius') || '0px',
        backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
        backgroundImage: node?.style?.backgroundImage || 'none',
        getPropertyValue: (k) => (k === '--background' ? '#141415' : '')
      };
    },
    addEventListener() { },
    removeEventListener() { }
  };

  // 构建真实开启右侧内置浏览器的分屏 DOM：
  // 左侧栏 (0..244) | 主会话分屏 (244..884: 顶部会话名称栏 0..42 + 下方对话舞台 42..900) | 右侧内置浏览器 (884..1440)
  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  shell.__rect = { left: 0, top: 0, width: 1440, height: 900 };

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('role', 'navigation');
  sidebar.className = 'bg-sidebar';
  sidebar.__rect = { left: 0, top: 0, width: 244, height: 900 };

  const auxSplit = doc.createElement('div');
  auxSplit.setAttribute('data-testid', 'aux-pane-split');
  auxSplit.__rect = { left: 244, top: 0, width: 1196, height: 900 };

  const mainPane = doc.createElement('div');
  mainPane.className = 'flex flex-col';
  mainPane.__rect = { left: 244, top: 0, width: 640, height: 900 };

  const headerOuterWrap = doc.createElement('div');
  headerOuterWrap.className = 'bg-background shrink-0';
  headerOuterWrap.style.backgroundColor = 'rgb(20, 20, 21)';
  headerOuterWrap.__rect = { left: 244, top: 0, width: 640, height: 42 };

  const paneTitlebar = doc.createElement('div');
  paneTitlebar.className = 'flex items-center justify-between @container/titlebar bg-background';
  paneTitlebar.style.backgroundColor = 'rgb(20, 20, 21)';
  paneTitlebar.__rect = { left: 244, top: 0, width: 640, height: 42 };

  const leftSearchWrap = doc.createElement('div');
  leftSearchWrap.className = 'flex items-center min-w-0 flex-1';
  leftSearchWrap.__rect = { left: 254, top: 7, width: 390, height: 28 };

  const searchTitlePill = doc.createElement('button');
  searchTitlePill.className = 'bg-muted rounded-md flex items-center';
  searchTitlePill.setAttribute('data-mock-radius', '8px');
  searchTitlePill.style.backgroundColor = 'rgb(39, 39, 42)';
  searchTitlePill.textContent = '安装代码仓库中的收藏技能';
  // 模拟超过 260px 的真实宽幅标题搜索框（368px）
  searchTitlePill.__rect = { left: 254, top: 7, width: 368, height: 28 };
  leftSearchWrap.appendChild(searchTitlePill);

  const rightToolbar = doc.createElement('div');
  rightToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  rightToolbar.__rect = { left: 650, top: 7, width: 224, height: 28 };
  const openIdeBtn = doc.createElement('button');
  openIdeBtn.textContent = '打开 IDE';
  openIdeBtn.style.backgroundColor = 'rgb(39, 39, 42)';
  openIdeBtn.__rect = { left: 720, top: 8, width: 72, height: 26 };
  rightToolbar.appendChild(openIdeBtn);

  paneTitlebar.appendChild(leftSearchWrap);
  paneTitlebar.appendChild(rightToolbar);
  headerOuterWrap.appendChild(paneTitlebar);

  const convStage = doc.createElement('div');
  convStage.setAttribute('data-testid', 'conversation-view');
  convStage.style.backgroundColor = 'rgb(20, 20, 21)';
  convStage.__rect = { left: 244, top: 42, width: 640, height: 858 };
  const userMsg = doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  userMsg.__rect = { left: 320, top: 72, width: 480, height: 68 };
  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  composer.setAttribute('data-mock-radius', '16px');
  composer.__rect = { left: 268, top: 760, width: 592, height: 112 };
  convStage.appendChild(userMsg);
  convStage.appendChild(composer);

  mainPane.appendChild(headerOuterWrap);
  mainPane.appendChild(convStage);

  // 右侧内置浏览器窗格（含标签条与 [data-browser-hole]）
  const browserPane = doc.createElement('div');
  browserPane.setAttribute('data-aux-pane-focus-scope', 'true');
  browserPane.__rect = { left: 884, top: 0, width: 556, height: 900 };
  const browserTabBar = doc.createElement('div');
  browserTabBar.setAttribute('data-active-tab-id', 'browser-tab-x');
  browserTabBar.__rect = { left: 884, top: 0, width: 556, height: 42 };
  const browserHole = doc.createElement('div');
  browserHole.setAttribute('data-browser-hole', 'browser-tab-x');
  browserHole.__rect = { left: 884, top: 42, width: 556, height: 858 };
  browserPane.appendChild(browserTabBar);
  browserPane.appendChild(browserHole);

  auxSplit.appendChild(mainPane);
  auxSplit.appendChild(browserPane);
  shell.appendChild(sidebar);
  shell.appendChild(auxSplit);
  doc.body.appendChild(shell);

  return {
    doc,
    win,
    nodes: {
      shell,
      sidebar,
      auxSplit,
      mainPane,
      headerOuterWrap,
      paneTitlebar,
      searchTitlePill,
      rightToolbar,
      openIdeBtn,
      convStage,
      browserPane,
      browserTabBar,
      browserHole
    },
    stepRaf(dt = 32) {
      nowMs += dt;
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, fn] of batch) fn(nowMs);
    }
  };
}

test('开启内置浏览器分屏 + 全窗口/画布动态背景：主会话名称栏零死黑底板、宽搜索胶囊轻雾毛玻璃化、画布上界无缝合并且退场无残留', () => {
  const env = createSplitBrowserMockDom();
  let isLight = false;

  // 1. 全窗口沉浸模式（scope: full）：思考/生成时主会话名称栏、外层包装壳与 >260px 宽搜索胶囊全部通透毛玻璃化
  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every',
      dynamicBgThinkingDurationMode: 'until_answer_end',
      dynamicBgAmbientTint: true
    },
    getIsLightTheme: () => isLight,
    getMainStageEl: () => env.nodes.convStage
  });
  ctrl.start();
  ctrl.updateHostSignal({ route: 'conv-browser-open', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  env.stepRaf(32);

  const styleEl = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID);
  assert.ok(styleEl, '应挂载动态背景运行时样式表');
  assert.match(
    styleEl.textContent,
    /html\.ag-dynbg-active\s+\[data-ag-dynbg-header="true"\]\s*\{[\s\S]*?background-color:\s*transparent\s*!important;/,
    '[data-ag-dynbg-header="true"] 必须显式清除实心 background-color 防止遮挡极光画布'
  );
  assert.match(
    styleEl.textContent,
    /\[data-ag-dynbg-glass="title-pill"\]/,
    '应包含会话名称栏长搜索标题胶囊的 title-pill 轻雾毛玻璃规则'
  );

  assert.equal(env.nodes.paneTitlebar.getAttribute('data-ag-dynbg-header'), 'true', '分屏主会话 @container/titlebar 必须标记 data-ag-dynbg-header');
  assert.equal(env.nodes.headerOuterWrap.getAttribute('data-ag-dynbg-surface'), 'true', '包裹会话名称栏的单行实心父壳必须标记透明 surface');
  assert.equal(env.nodes.paneTitlebar.getAttribute('data-ag-dynbg-chrome'), 'topbar', '全窗口沉浸期分屏会话名称栏应纳入 topbar 通透层级');
  assert.equal(env.nodes.searchTitlePill.getAttribute('data-ag-dynbg-glass'), 'title-pill', '368px 宽会话标题搜索框不得因 >260px 漏标，须获 title-pill 毛玻璃');
  assert.equal(env.nodes.browserTabBar.hasAttribute('data-ag-dynbg-header'), false, '右侧内置浏览器标签栏不得被误标为主会话 header');

  // 切换浅色动态背景亦保持标记正常
  isLight = true;
  ctrl.notifyThemeChange();
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-light'), true);
  assert.equal(env.nodes.paneTitlebar.getAttribute('data-ag-dynbg-header'), 'true');
  assert.equal(env.nodes.searchTitlePill.getAttribute('data-ag-dynbg-glass'), 'title-pill');

  // 2. 切换为仅主对话画布模式（scope: canvas）：画布 top 必须从 42px 自动向上合并至会话名称栏 0px，同时 left/width 严格排除右侧内置浏览器
  isLight = false;
  ctrl.notifyThemeChange();
  ctrl.setConfig({
    dynamicBgEnabled: true,
    dynamicBgScope: 'canvas',
    dynamicBgThinkingMode: 'every',
    dynamicBgThinkingDurationMode: 'until_answer_end',
    dynamicBgAmbientTint: true
  });
  env.stepRaf(32);
  const canvasEl = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvasEl);
  assert.equal(canvasEl.style.left, '244px', '画布左边界应严格贴合左侧栏右缘');
  assert.equal(canvasEl.style.top, '0px', '画布上边界必须向上合并覆盖同窗格会话名称栏 0..42px，消除顶部黑条');
  assert.equal(canvasEl.style.width, '640px', '画布宽度必须严格限制在左主会话窗格 640px，绝不越界覆盖右侧内置浏览器');
  assert.equal(env.nodes.paneTitlebar.getAttribute('data-ag-dynbg-header'), 'true');

  // 3. 关闭总开关后 100% 无损清理
  ctrl.setConfig({ dynamicBgEnabled: false });
  assert.equal(env.nodes.paneTitlebar.hasAttribute('data-ag-dynbg-header'), false);
  assert.equal(env.nodes.headerOuterWrap.hasAttribute('data-ag-dynbg-surface'), false);
  assert.equal(env.nodes.paneTitlebar.hasAttribute('data-ag-dynbg-chrome'), false);
  assert.equal(env.nodes.searchTitlePill.hasAttribute('data-ag-dynbg-glass'), false);
  ctrl.dispose();
});

test('精简模式或常规深浅色下开启内置浏览器：自动同步 data-ag-browser-pane-open 并注入顶栏底色融合与标题搜索胶囊防空撑窄栏布局', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');

  // 1. colors.js 原生标题栏取色同步识别 data-ag-browser-pane-open
  assert.match(colorsSrc, /data-ag-browser-pane-open/);

  // 2. main.js 工作区融合样式包含内置浏览器开启态的底色对齐与会话名称栏窄栏弹性规则（且零 :has() 选择器）
  assert.match(mainSrc, /html\[data-ag-browser-pane-open="true"\]:not\(\.ag-dynbg-active\)\s*\[class\*="@container\/titlebar"\]/);
  assert.match(mainSrc, /html\[data-ag-browser-pane-open="true"\]\s*\[class\*="@container\/titlebar"\][\s\S]*?max-width:min\(100%,340px\)/);

  // 3. 提取 isHostNativeBrowserPaneOpenNow 与 syncNativeBrowserPaneOpenState 在沙盒验证开启/关闭内置浏览器与 dispose 全生命周期
  const startIdx = mainSrc.indexOf('function isHostNativeBrowserPaneOpenNow()');
  const endIdx = mainSrc.indexOf('function syncHostAuxTopRightFusionState(');
  assert.ok(startIdx > 0 && endIdx > startIdx, '应能定位内置浏览器开启态探测与同步函数');
  const fnCode = mainSrc.slice(startIdx, endIdx);

  const env = createSplitBrowserMockDom();
  let chatBgSyncCount = 0;
  const sandbox = {
    state: { disposed: false },
    document: env.doc,
    window: env.win,
    ensureHostWorkspaceStyles() { },
    syncHostChatCanvasBg() { chatBgSyncCount += 1; }
  };
  vm.runInNewContext(`${fnCode}\nglobalThis.__ exported = { isHostNativeBrowserPaneOpenNow, syncNativeBrowserPaneOpenState };`.replace('__ exported', '__exported'), sandbox);
  const { isHostNativeBrowserPaneOpenNow, syncNativeBrowserPaneOpenState } = sandbox.__exported;

  // 内置浏览器开启（存在可见 [data-browser-hole="browser-tab-x"] 与 [data-aux-pane-focus-scope]）
  assert.equal(isHostNativeBrowserPaneOpenNow(), true);
  assert.equal(syncNativeBrowserPaneOpenState(false), true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-browser-pane-open'), 'true');
  assert.equal(chatBgSyncCount, 1);

  // 关闭内置浏览器（隐藏 browserHole 与 browserPane）-> 自动移除属性
  env.nodes.browserHole.setAttribute('data-browser-hole', 'false');
  env.nodes.browserPane.hidden = true;
  assert.equal(isHostNativeBrowserPaneOpenNow(), false);
  assert.equal(syncNativeBrowserPaneOpenState(false), false);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-browser-pane-open'), false);
  assert.equal(chatBgSyncCount, 2);

  // 再次开启后调用 forceClear=true (dispose) -> 立即无损清除
  env.nodes.browserHole.setAttribute('data-browser-hole', 'browser-tab-x');
  env.nodes.browserPane.hidden = false;
  assert.equal(syncNativeBrowserPaneOpenState(false), true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-browser-pane-open'), 'true');
  assert.equal(syncNativeBrowserPaneOpenState(true), false);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-browser-pane-open'), false);
});
