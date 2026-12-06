'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const AGStatusPill = require('./src/renderer/status-pill.js');
const AGSidebarQuickPin = require('./src/renderer/sidebar-quick-pin.js');
const AGRightPaneSession = require('./src/renderer/right-pane-session.js');
const AGSidebarStatus = require('./src/renderer/sidebar-status.js');

function createMiniDom() {
  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.attrs = new Map();
      this.children = [];
      this.parentElement = null;
      this.style = {};
      this.listeners = new Map();
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.className = '';
      this.id = '';
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      if (v === '') this.children = [];
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) child.remove();
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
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
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (!set) return;
      for (const fn of Array.from(set)) fn(ev);
    }
    click(extra = {}) {
      this.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {}, ...extra });
    }
    matches(sel) {
      const parts = sel.split(',').map((s) => s.trim());
      for (const p of parts) {
        if (p.startsWith('.') && this.className.split(/\s+/).includes(p.slice(1))) return true;
        const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
        if (mEq) {
          if ((!mEq[1] || this.tagName.toLowerCase() === mEq[1]) && this.getAttribute(mEq[2]) === mEq[3]) return true;
        }
        const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
        if (mHas) {
          if ((!mHas[1] || this.tagName.toLowerCase() === mHas[1]) && this.getAttribute(mHas[2]) != null) return true;
        }
        if (p === this.tagName.toLowerCase()) return true;
      }
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const doc = {
    documentElement: new MiniElement('html'),
    head: new MiniElement('head'),
    body: new MiniElement('body'),
    hidden: false,
    listeners: new Map(),
    createElement: (tag) => new MiniElement(tag),
    getElementById: (id) => doc.head.querySelectorAll('*').concat(doc.body.querySelectorAll('*')).find((el) => el.id === id) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
  };
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, MiniElement };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

test('1. status-pill 抽离共用 SVG 与动画 CSS，right-pane-session 渲染导出按钮', () => {
  assert.equal(typeof AGStatusPill.buildFaceSvgInner, 'function');
  assert.ok(AGStatusPill.SHARED_STATUS_TOKEN_CSS.includes('.ag-status-pill-scope'));
  assert.ok(AGStatusPill.SHARED_STATUS_ANIMATION_CSS.includes('ag-status-pill-spin-medium'));
  assert.equal(AGStatusPill.STATUS_STORAGE_KEY, 'ag_session_status_map_v1');

  const { doc } = createMiniDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  let exported = null;
  const detail = AGRightPaneSession.computeRightPaneSessionDetail({
    sessionId: 'sess-export-1',
    sessionTitle: '测试导出会话',
    latest: { actual: 12000, serviceLimit: 100000, model: 'gemini' },
    calls: []
  });
  AGRightPaneSession.renderRightPaneSessionCard(container, detail, {
    document: doc,
    lang: 'zh-CN',
    onExportSession: (info) => { exported = info; }
  });
  const btn = container.querySelector('[data-testid="ag-rp-export-session"]');
  assert.ok(btn, '右栏会话卡片必须包含导出会话按钮');
  btn.click();
  assert.deepEqual(exported, { sessionId: 'sess-export-1', sessionTitle: '测试导出会话' });
});

test('2. 侧栏动态状态图标：未设状态不占空位、设状态即显常驻图标、保留空位子开关、与 quick-pin 共用观察器及幂等启停', () => {
  const { doc } = createMiniDom();
  const storage = createMemoryStorage();
  const win = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false })
  };

  // 构建模拟侧栏 DOM：置顶组 + 普通组
  const sidebar = doc.createElement('div');
  const pinnedSection = doc.createElement('div');
  pinnedSection.setAttribute('data-testid', 'sidebar-pinned-section');
  const normalSection = doc.createElement('div');
  normalSection.setAttribute('data-testid', 'sidebar-normal-section');

  const makeRow = (id, title) => {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const titleSpan = doc.createElement('span');
    titleSpan.setAttribute('data-testid', 'conversation-title');
    titleSpan.textContent = title;
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    row.appendChild(titleSpan);
    row.appendChild(actions);
    return row;
  };

  const row1 = makeRow('s1', '会话一');
  const row2 = makeRow('s2', '会话二');
  const row3 = makeRow('s3', '会话三');
  pinnedSection.appendChild(row1);
  normalSection.appendChild(row2);
  normalSection.appendChild(row3);
  sidebar.appendChild(pinnedSection);
  sidebar.appendChild(normalSection);
  doc.body.appendChild(sidebar);

  const quickPinCtrl = AGSidebarQuickPin.createSidebarQuickPinController({ document: doc, window: win });
  quickPinCtrl.start();

  // 初始所有会话均未设状态
  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    quickPinController: quickPinCtrl
  });
  ctrl.start();

  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="icon"]').length, 0);
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="spacer"]').length, 0);
  assert.equal(ctrl.getFilterBarEl(), null, '全部会话未设状态时筛选条自动隐藏不占位');

  // 开启「未设状态保留对齐空位」
  ctrl.setConfig({ reserveEmptySpace: true });
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="spacer"]').length, 3);
  ctrl.setConfig({ reserveEmptySpace: false });
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="spacer"]').length, 0);

  // 为 s1 设置 in_review（待确认），s2 设置 blocked（已阻塞），另外有一个折叠分组中的 s4 设为 in_progress
  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_review', updatedAt: Date.now() },
    s2: { status: 'blocked', updatedAt: Date.now() },
    s4_folded: { status: 'in_progress', updatedAt: Date.now() }
  }));
  ctrl.refresh();

  // 验证 s1、s2 标题正左侧有动态图标，s3 无图标
  const s1Icon = row1.querySelector('[data-ag-sidebar-status="icon"]');
  const s2Icon = row2.querySelector('[data-ag-sidebar-status="icon"]');
  assert.ok(s1Icon);
  assert.equal(s1Icon.getAttribute('data-status'), 'in_review');
  assert.equal(s1Icon.getAttribute('data-animated'), 'true');
  assert.ok(s2Icon);
  assert.equal(s2Icon.getAttribute('data-status'), 'blocked');
  assert.equal(row3.querySelector('[data-ag-sidebar-status]'), null);

  // 验证筛选条位于 pinnedSection 之前，且全量计数包含折叠会话 s4_folded 与「待我处理」=2
  const filterBar = ctrl.getFilterBarEl();
  assert.ok(filterBar);
  assert.equal(filterBar.hidden, false);
  assert.equal(sidebar.children[0], filterBar);
  const attBtn = filterBar.querySelector('[data-testid="ag-sb-filter-needs-attention"]');
  assert.ok(attBtn);
  assert.ok(attBtn.textContent.includes('2'));
  assert.ok(filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]'), '折叠分组内的会话也计入全量计数');
  assert.equal(filterBar.querySelector('[data-testid="ag-sb-filter-chip-shipped"]'), null, '计数为 0 的状态不展示');

  // 单选筛选 in_review -> 只显示 s1，normalSection 变空自动隐藏，防迷路提示条出现
  ctrl.toggleStatusSelection('in_review', false);
  assert.equal(row1.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(row2.getAttribute('data-ag-sb-filtered-out'), 'true');
  assert.equal(row3.getAttribute('data-ag-sb-filtered-out'), 'true');
  assert.equal(normalSection.getAttribute('data-ag-sb-group-empty'), 'true');
  const banner = filterBar.querySelector('[data-testid="ag-sb-filter-banner"]');
  assert.equal(banner.hidden, false);

  // Ctrl 多选叠加 blocked -> s1 与 s2 同时显示，normalSection 恢复可见
  ctrl.toggleStatusSelection('blocked', true);
  assert.deepEqual(ctrl.getActiveFilterStatuses().sort(), ['blocked', 'in_review']);
  assert.equal(row2.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(normalSection.getAttribute('data-ag-sb-group-empty'), null);

  // 点击清除按钮还原全部会话
  ctrl.clearFilter();
  assert.equal(row3.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(ctrl.getActiveFilterStatuses().length, 0);

  // 点击「待我处理」快捷胶囊 -> 一键选中 in_review + blocked
  ctrl.toggleStatusSelection('__needs_attention__', false);
  assert.deepEqual(ctrl.getActiveFilterStatuses().sort(), ['blocked', 'in_review']);

  // 记住筛选开关默认关闭：重新 dispose+start 不保留筛选态
  ctrl.dispose();
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status]').length, 0);
  assert.equal(doc.getElementById(AGSidebarStatus.STYLE_ID), null);

  // 幂等再次 dispose 与重新 start（验证第 12 项启停门禁契约）
  ctrl.dispose();
  ctrl.start();
  assert.equal(ctrl.getActiveFilterStatuses().length, 0, '默认不记住筛选态');
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="icon"]').length, 2);

  // 开启记住筛选开关 -> 重启后自动恢复
  ctrl.setConfig({ rememberFilter: true });
  ctrl.toggleStatusSelection('blocked', false);
  ctrl.dispose();
  ctrl.start();
  assert.deepEqual(ctrl.getActiveFilterStatuses(), ['blocked']);

  // quickPinCtrl 也支持 dispose 后重新 start
  quickPinCtrl.dispose();
  quickPinCtrl.start();
  assert.equal(doc.querySelectorAll('button[data-ag-quick-pin="true"]').length, 3);

  // 校验所有三语文案不含括号
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGSidebarStatus.SIDEBAR_STATUS_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `sidebar-status ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});

test('3. 归档会话自动剔除筛选计数，且分组/项目收起时点状态筛选自动展开对应会话并清除后恢复收起态', async () => {
  const { doc } = createMiniDom();
  const storage = createMemoryStorage();
  const win = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false })
  };

  // 构建贴近 Antigravity 2.38.0 真实结构的虚拟侧栏容器与 Fiber 数据源
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const inner = doc.createElement('div');
  sidebar.appendChild(inner);
  doc.body.appendChild(sidebar);

  // 宿主 Fiber 状态：s1(in_progress) 在已置顶 + 项目A，s2(in_progress) 在项目A，s3_archived(completed) 已归档不在未归档列表中，s4_other(无状态) 在项目B
  const fiberGroups = [
    { id: 'proj-a', label: '项目A', kind: 'project', conversationIds: ['s1', 's2'] },
    { id: 'proj-b', label: '项目B', kind: 'project', conversationIds: ['s4_other'] }
  ];
  sidebar.__reactFiber$mock = {
    memoizedProps: { items: [] },
    memoizedState: { memoizedState: fiberGroups, next: null },
    return: null
  };

  let pinnedExpanded = false;
  let projectsExpanded = false;
  let projAExpanded = false;
  let projBExpanded = false;

  const makeRow = (id, title) => {
    const wrap = doc.createElement('div');
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const titleSpan = doc.createElement('span');
    titleSpan.setAttribute('data-testid', 'conversation-title');
    titleSpan.textContent = title;
    row.appendChild(titleSpan);
    wrap.appendChild(row);
    return wrap;
  };

  const renderHostSidebar = () => {
    inner.replaceChildren();
    const pinnedBtn = doc.createElement('button');
    pinnedBtn.setAttribute('aria-expanded', pinnedExpanded ? 'true' : 'false');
    pinnedBtn.textContent = '已置顶';
    pinnedBtn.addEventListener('click', () => { pinnedExpanded = !pinnedExpanded; renderHostSidebar(); });
    inner.appendChild(pinnedBtn);
    if (pinnedExpanded) inner.appendChild(makeRow('s1', '置顶会话一'));

    const projectsBtn = doc.createElement('button');
    projectsBtn.setAttribute('aria-expanded', projectsExpanded ? 'true' : 'false');
    projectsBtn.textContent = '项目列表';
    projectsBtn.addEventListener('click', () => { projectsExpanded = !projectsExpanded; renderHostSidebar(); });
    inner.appendChild(projectsBtn);

    if (projectsExpanded) {
      const projABtn = doc.createElement('button');
      projABtn.setAttribute('data-testid', 'project-header');
      projABtn.setAttribute('aria-expanded', projAExpanded ? 'true' : 'false');
      projABtn.textContent = '项目A';
      projABtn.addEventListener('click', () => { projAExpanded = !projAExpanded; renderHostSidebar(); });
      inner.appendChild(projABtn);
      if (projAExpanded) inner.appendChild(makeRow('s2', '项目A进行中会话'));

      const projBBtn = doc.createElement('button');
      projBBtn.setAttribute('data-testid', 'project-header');
      projBBtn.setAttribute('aria-expanded', projBExpanded ? 'true' : 'false');
      projBBtn.textContent = '项目B';
      projBBtn.addEventListener('click', () => { projBExpanded = !projBExpanded; renderHostSidebar(); });
      inner.appendChild(projBBtn);
      if (projBExpanded) inner.appendChild(makeRow('s4_other', '项目B普通会话'));
    }
  };
  renderHostSidebar();

  // s1、s2 为进行中，s3_archived 为已完成（但宿主已将其归档，不在 fiberGroups 中）
  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_progress', updatedAt: Date.now() },
    s2: { status: 'in_progress', updatedAt: Date.now() },
    s3_archived: { status: 'completed', updatedAt: Date.now() }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage
  });
  try {
    ctrl.start();

    // 1) 即使所有分组初始全折叠（DOM 0 行），筛选条依然正常显示，且已归档的 s3_archived(completed) 绝不计入胶囊
    const filterBar = ctrl.getFilterBarEl();
    assert.ok(filterBar && filterBar.hidden === false, '折叠态下有未归档标记会话时筛选条必须正常显示');
    assert.equal(filterBar.querySelector('[data-testid="ag-sb-filter-chip-completed"]'), null, '已归档会话不得再残留在状态筛选胶囊中');
    const inProgChip = filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]');
    assert.ok(inProgChip && inProgChip.textContent.includes('2'), '未归档进行中计数应为 2');

    // 2) 全收起状态下直接点击「进行中」筛选胶囊 -> 必须自动展开「已置顶」「项目列表」和含匹配会话的「项目A」，不展开无关的「项目B」
    inProgChip.click();
    await new Promise((r) => setTimeout(r, 210));
    assert.equal(pinnedExpanded, true, '筛选激活后收起的「已置顶」必须自动展开');
    assert.equal(projectsExpanded, true, '筛选激活后收起的「项目列表」必须自动展开');
    assert.equal(projAExpanded, true, '含目标状态会话的折叠项目「项目A」必须自动展开');
    assert.equal(projBExpanded, false, '不含目标状态会话的折叠项目「项目B」应保持收起不误炸开');

    const visibleRows = Array.from(doc.querySelectorAll('[data-testid="conversation-row-sidebar"]'))
      .filter((r) => r.getAttribute('data-ag-sb-filtered-out') !== 'true')
      .map((r) => r.getAttribute('data-cascade-id'));
    assert.deepEqual(visibleRows.sort(), ['s1', 's2'], '折叠态点筛选必须立刻显示全部匹配会话，不得空白 0/0');

    // 3) 点击清除筛选 -> 自动按逆序把本次临时展开的分组还原回原收起态
    ctrl.clearFilter();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(projAExpanded, false, '清除筛选后临时展开的项目A应恢复收起');
    assert.equal(pinnedExpanded, false, '清除筛选后临时展开的已置顶应恢复收起');
    assert.equal(projectsExpanded, false, '清除筛选后临时展开的项目列表应恢复收起');
  } finally {
    ctrl.dispose();
  }
});
