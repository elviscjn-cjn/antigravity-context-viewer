'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const AGStatusPill = require('../src/renderer/status-pill.js');
const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin.js');
const AGRightPaneSession = require('../src/renderer/right-pane-session.js');
const AGSidebarStatus = require('../src/renderer/sidebar-status.js');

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

  ctrl.setConfig({ reserveEmptySpace: true });
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="spacer"]').length, 3);
  ctrl.setConfig({ reserveEmptySpace: false });
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="spacer"]').length, 0);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_review', updatedAt: Date.now() },
    s2: { status: 'blocked', updatedAt: Date.now() },
    s4_folded: { status: 'in_progress', updatedAt: Date.now() }
  }));
  ctrl.refresh();

  const s1Icon = row1.querySelector('[data-ag-sidebar-status="icon"]');
  const s2Icon = row2.querySelector('[data-ag-sidebar-status="icon"]');
  assert.ok(s1Icon);
  assert.equal(s1Icon.getAttribute('data-status'), 'in_review');
  assert.equal(s1Icon.getAttribute('data-animated'), 'true');
  assert.ok(s2Icon);
  assert.equal(s2Icon.getAttribute('data-status'), 'blocked');
  assert.equal(row3.querySelector('[data-ag-sidebar-status]'), null);

  const filterBar = ctrl.getFilterBarEl();
  assert.ok(filterBar);
  assert.equal(filterBar.hidden, false);
  assert.equal(sidebar.children[0], filterBar);
  const attBtn = filterBar.querySelector('[data-testid="ag-sb-filter-needs-attention"]');
  assert.ok(attBtn);
  assert.ok(attBtn.textContent.includes('2'));
  assert.ok(filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]'), '折叠分组内的会话也计入全量计数');
  assert.equal(filterBar.querySelector('[data-testid="ag-sb-filter-chip-shipped"]'), null, '计数为 0 的状态不展示');

  ctrl.toggleStatusSelection('in_review', false);
  assert.equal(row1.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(row2.getAttribute('data-ag-sb-filtered-out'), 'true');
  assert.equal(row3.getAttribute('data-ag-sb-filtered-out'), 'true');
  assert.equal(normalSection.getAttribute('data-ag-sb-group-empty'), 'true');
  const banner = filterBar.querySelector('[data-testid="ag-sb-filter-banner"]');
  assert.equal(banner.hidden, false);

  ctrl.toggleStatusSelection('blocked', true);
  assert.deepEqual(ctrl.getActiveFilterStatuses().sort(), ['blocked', 'in_review']);
  assert.equal(row2.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(normalSection.getAttribute('data-ag-sb-group-empty'), null);

  ctrl.clearFilter();
  assert.equal(row3.getAttribute('data-ag-sb-filtered-out'), null);
  assert.equal(ctrl.getActiveFilterStatuses().length, 0);

  ctrl.toggleStatusSelection('__needs_attention__', false);
  assert.deepEqual(ctrl.getActiveFilterStatuses().sort(), ['blocked', 'in_review']);

  ctrl.dispose();
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status]').length, 0);
  assert.equal(doc.getElementById(AGSidebarStatus.STYLE_ID), null);

  ctrl.dispose();
  ctrl.start();
  assert.equal(ctrl.getActiveFilterStatuses().length, 0, '默认不记住筛选态');
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-status="icon"]').length, 2);

  ctrl.setConfig({ rememberFilter: true });
  ctrl.toggleStatusSelection('blocked', false);
  ctrl.dispose();
  ctrl.start();
  assert.deepEqual(ctrl.getActiveFilterStatuses(), ['blocked']);

  quickPinCtrl.dispose();
  quickPinCtrl.start();
  assert.equal(doc.querySelectorAll('button[data-ag-quick-pin="true"]').length, 3);

  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGSidebarStatus.SIDEBAR_STATUS_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `sidebar-status ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});

test('3. 宿主虚拟列表折叠态独立筛选面板：不触碰折叠按钮防黑屏、筛选条防抖重建、右键菜单可用且直达导航', async () => {
  const { doc } = createMiniDom();
  const storage = createMemoryStorage();
  const win = {
    location: { pathname: '/' },
    history: { pushState() {} },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false })
  };

  const hostWrap = doc.createElement('div');
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const inner = doc.createElement('div');
  sidebar.appendChild(inner);
  hostWrap.appendChild(sidebar);
  doc.body.appendChild(hostWrap);

  const navigatedCalls = [];
  const mockRouter = {
    buildLocation: (loc) => ({ href: `/c/${loc?.params?.cascadeId || ''}` }),
    navigate: (arg) => {
      navigatedCalls.push(arg);
      if (arg?.params?.cascadeId) win.location.pathname = `/c/${arg.params.cascadeId}`;
    }
  };
  const mockStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          s1: { summary: '置顶会话一', status: 2 },
          s2: { summary: '项目A进行中会话', status: 2 },
          s3_archived: { summary: '已归档会话', annotations: { archived: true }, status: 1 },
          s4_other: { summary: '项目B普通会话', status: 1 }
        },
        indexes: { active: { s1: true, s2: true } }
      }
    })
  };

  const fiberGroups = [
    { id: 'proj-a', label: '项目A', kind: 'project', conversationIds: ['s1', 's2'] },
    { id: 'proj-b', label: '项目B', kind: 'project', conversationIds: ['s4_other'] }
  ];
  sidebar.__reactFiber$mock = {
    memoizedProps: { items: [] },
    memoizedState: { memoizedState: fiberGroups, next: null },
    return: {
      memoizedProps: { value: { store: mockStore } },
      return: {
        memoizedProps: { value: mockRouter },
        return: null
      }
    }
  };

  let pinnedExpanded = false;
  let projectsExpanded = false;
  let projAExpanded = false;
  let projBExpanded = false;

  const renderHostSidebar = () => {
    inner.replaceChildren();
    const pinnedBtn = doc.createElement('button');
    pinnedBtn.setAttribute('aria-expanded', pinnedExpanded ? 'true' : 'false');
    pinnedBtn.textContent = '已置顶';
    pinnedBtn.addEventListener('click', () => { pinnedExpanded = !pinnedExpanded; renderHostSidebar(); });
    inner.appendChild(pinnedBtn);

    const projectsBtn = doc.createElement('button');
    projectsBtn.setAttribute('aria-expanded', projectsExpanded ? 'true' : 'false');
    projectsBtn.textContent = '项目列表';
    projectsBtn.addEventListener('click', () => { projectsExpanded = !projectsExpanded; renderHostSidebar(); });
    inner.appendChild(projectsBtn);
  };
  renderHostSidebar();

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    s1: { status: 'in_progress', updatedAt: 200, source: 'auto' },
    s2: { status: 'in_progress', updatedAt: 100, source: 'auto' },
    s3_archived: { status: 'completed', updatedAt: 50, source: 'manual' }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage
  });
  try {
    ctrl.start();

    const filterBar = ctrl.getFilterBarEl();
    assert.ok(filterBar && filterBar.hidden === false, '折叠态下有未归档标记会话时筛选条必须正常显示');
    assert.equal(filterBar.parentElement, hostWrap, '筛选条须挂在虚拟滚动容器外层避免偏移误差');
    assert.equal(filterBar.querySelector('[data-testid="ag-sb-filter-chip-completed"]'), null, '已归档会话不得再残留在状态筛选胶囊中');
    const inProgChip = filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]');
    assert.ok(inProgChip && inProgChip.textContent.includes('2'), '未归档进行中计数应为 2');

    inProgChip.click();
    assert.equal(pinnedExpanded, false, '不得模拟点击展开宿主折叠分组，避免触发虚拟列表吸顶索引越界黑屏');
    assert.equal(projectsExpanded, false);
    assert.equal(projAExpanded, false);
    assert.equal(projBExpanded, false);
    assert.equal(sidebar.getAttribute('data-ag-sb-covered'), 'true', '筛选激活时原虚拟列表保持原尺寸退居覆盖层下方');

    let filterRebuildCount = 0;
    const origReplaceChildren = filterBar.replaceChildren.bind(filterBar);
    filterBar.replaceChildren = (...args) => {
      filterRebuildCount += 1;
      return origReplaceChildren(...args);
    };
    ctrl.syncAll();
    ctrl.syncAll();
    assert.equal(filterRebuildCount, 0, '筛选态无状态变化时 syncAll 不应销毁重建筛选条');

    const resultsEl = ctrl.getFilterResultsEl();
    assert.ok(resultsEl && resultsEl.hidden === false, '应显示独立筛选结果面板');
    const resultRows1 = Array.from(resultsEl.querySelectorAll('[data-ag-sb-result-row="true"]'));
    assert.deepEqual(resultRows1.map((r) => r.getAttribute('data-cascade-id')), ['s1', 's2'], '折叠分组中的匹配会话须按最新排序完整列出且无重复');
    assert.ok(resultRows1[0].textContent.includes('置顶会话一'), '结果行须展示来自宿主摘要的真实标题');

    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const ctxHubCode = fsMod.readFileSync(pathMod.join(__dirname, '..', 'src/renderer/context-menu-hub.js'), 'utf8');
    const ctxScope = {};
    vmMod.runInNewContext(ctxHubCode, ctxScope);
    const titleSpan = resultRows1[0].querySelector('[data-testid="conversation-title"]') || resultRows1[0];
    const hitRow = ctxScope.AGContextMenuHub.extractSidebarRowFromEvent(titleSpan);
    assert.ok(hitRow && hitRow.sessionId === 's1', '独立筛选结果行右键必须命中对应会话 ID');

    resultRows1[0].click();
    assert.equal(navigatedCalls.length, 1);
    assert.deepEqual(navigatedCalls[0], { to: '/c/$cascadeId', params: { cascadeId: 's1' } });

    storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      s1: { status: 'in_review', updatedAt: 300, source: 'manual' },
      s2: { status: 'in_progress', updatedAt: 100, source: 'auto' }
    }));
    ctrl.refresh();
    const afterSwitchInProg = Array.from(resultsEl.querySelectorAll('[data-ag-sb-result-row="true"]')).map((r) => r.getAttribute('data-cascade-id'));
    assert.deepEqual(afterSwitchInProg, ['s2'], 's1 改状态后不得再残留于进行中列表');

    const inReviewChip = filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_review"]');
    assert.ok(inReviewChip);
    inReviewChip.click();
    assert.deepEqual(ctrl.getActiveFilterStatuses(), ['in_review'], '单选切换筛选须替换先前筛选状态');
    const inReviewRows = Array.from(resultsEl.querySelectorAll('[data-ag-sb-result-row="true"]'));
    assert.deepEqual(inReviewRows.map((r) => r.getAttribute('data-cascade-id')), ['s1']);
    inReviewRows[0].click();
    assert.equal(navigatedCalls.length, 2);
    assert.deepEqual(navigatedCalls[1], { to: '/c/$cascadeId', params: { cascadeId: 's1' } });

    ctrl.clearFilter();
    assert.equal(resultsEl.hidden, true);
    assert.equal(sidebar.getAttribute('data-ag-sb-covered'), null);
    assert.equal(pinnedExpanded, false);
    assert.equal(projectsExpanded, false);

    filterBar.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]').click();
    assert.deepEqual(ctrl.getActiveFilterStatuses(), ['in_progress']);
    storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      s1: { status: 'in_review', updatedAt: 300, source: 'manual' }
    }));
    ctrl.refresh();
    assert.deepEqual(ctrl.getActiveFilterStatuses(), [], '当前筛选条件匹配归零后应自动退出空筛选恢复完整侧栏');
    assert.equal(resultsEl.hidden, true);
  } finally {
    ctrl.dispose();
  }
});

test('4. Issue #211 回归：annotations/*.pbtxt 归档解析、getArchivedSessionIds 剔除与未加载匹配项横幅说明', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const collector = require('../lib/meter-collector.js');

  assert.equal(collector.parseAnnotationPbtxtArchived('title:"普通标题" archived:true archival_status_timestamp:{seconds:1}'), true);
  assert.equal(collector.parseAnnotationPbtxtArchived('title:"讨论 archived:true 写法" archived:false'), false);
  assert.equal(collector.parseAnnotationPbtxtArchived('title:"包含 archived:true 的标题" last_user_view_time:{seconds:1}'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue211-ann-'));
  try {
    const dbPath = path.join(tmpDir, 'conversation_summaries.db');
    const annDir = path.join(tmpDir, 'annotations');
    fs.mkdirSync(annDir, { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER);');
    db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      'aaaa1111-1111-4111-8111-111111111111', 'Manual Archived Session', '', '', '', 4, 'idle', 0
    );
    db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      'bbbb2222-2222-4222-8222-222222222222', 'Active Session', '', '', '', 2, 'idle', 0
    );
    db.close();

    fs.writeFileSync(
      path.join(annDir, 'aaaa1111-1111-4111-8111-111111111111.pbtxt'),
      'title:"Manual Archived Session" archived:true last_user_view_time:{seconds:1796200000}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(annDir, 'cccc3333-3333-4333-8333-333333333333.pbtxt'),
      'title:"Only In Annotations" archived:true\n',
      'utf8'
    );

    const idx = collector.loadConversationSummariesIndex([tmpDir]);
    assert.equal(idx.get('aaaa1111-1111-4111-8111-111111111111')?.archived, true, 'pbtxt 标记 archived:true 须覆盖 killed=0');
    assert.equal(idx.get('bbbb2222-2222-4222-8222-222222222222')?.archived, false, '未归档会话应保持 archived=false');
    assert.equal(idx.has('cccc3333-3333-4333-8333-333333333333'), false, '无 DB 行的孤儿 annotation 不应凭空构造摘要条目');
    const annIdx = collector.loadAnnotationsArchivedIndex([tmpDir]);
    assert.equal(annIdx.get('cccc3333-3333-4333-8333-333333333333'), true, 'annotations 索引应收录所有已归档会话 ID');

    fs.writeFileSync(
      path.join(annDir, 'bbbb2222-2222-4222-8222-222222222222.pbtxt'),
      'title:"Active Session" archived: true\n',
      'utf8'
    );
    const idxAfter = collector.loadConversationSummariesIndex([tmpDir]);
    assert.equal(idxAfter.get('bbbb2222-2222-4222-8222-222222222222')?.archived, true, '首次加载后新归档必须立即被识别');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const { doc } = createMiniDom();
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  const storage = createMemoryStorage();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const groupWrap = doc.createElement('div');
  const groupHeader = doc.createElement('div');
  groupHeader.textContent = '已置顶';
  const r1 = doc.createElement('div');
  r1.setAttribute('data-testid', 'conversation-row-sidebar');
  r1.setAttribute('data-cascade-id', 'sess-visible-1');
  r1.textContent = 'Visible Session';
  groupWrap.appendChild(groupHeader);
  groupWrap.appendChild(r1);
  sidebar.appendChild(groupWrap);
  doc.body.appendChild(sidebar);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    'sess-visible-1': { status: 'todo', updatedAt: 1 },
    'sess-hidden-unloaded': { status: 'in_review', updatedAt: 2 },
    'SESS-ARCHIVED-UPPER': { status: 'blocked', updatedAt: 3 }
  }));

  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    lang: 'zh-CN',
    getArchivedSessionIds: () => ['sess-archived-upper']
  });
  try {
    ctrl.start();
    const filterBar = ctrl.getFilterBarEl();
    assert.equal(filterBar.querySelector('[data-testid="ag-sb-filter-chip-blocked"]'), null, 'archivedSessionIds 须忽略大小写剔除已归档会话');
    const attBtn = filterBar.querySelector('[data-testid="ag-sb-filter-needs-attention"]');
    assert.ok(attBtn && attBtn.textContent.includes('1'), '待我处理应仅统计未归档的 1 条 in_review');
    attBtn.click();
    const banner = filterBar.querySelector('[data-testid="ag-sb-filter-banner"]');
    assert.ok(banner && banner.hidden === false);
    assert.match(banner.textContent, /显示 0\/1/, '当前 DOM 0 条匹配时应显示 0/1');
    assert.match(banner.textContent, /另有 1 条在折叠或未加载分组中/, '存在折叠或未加载匹配项时横幅必须提示原因');
    assert.doesNotMatch(banner.textContent, /[()（）]/, '横幅三语文案不得包含中英文括号');
  } finally {
    ctrl.dispose();
  }

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /getArchivedSessionIds:\s*\(\)\s*=>\s*resolveKnownArchivedSessionIds\(\)/);
  assert.match(mainSrc, /locallyArchivedSessionIds\.add\(archivingSid\)/);
});

test('5. Issue #210 回归：5 项用户状态/偏好与首次引导标记跨重启磁盘持久化（含 session_status_v1.json 独立存储）', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const collector = require('../lib/meter-collector.js');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue210-prefs-'));
  try {
    const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');

    const init = collector.getPluginSettings({ settingsPath });
    assert.equal(init.sessionStatusMapPersisted, false);
    assert.deepEqual(init.sessionStatusMap, {});
    assert.equal(init.autoSessionStatusEnabled, false);
    assert.equal(init.autoSessionStatusEnabledExplicit, false);
    assert.deepEqual(init.sidebarStatusFilter, []);
    assert.equal(init.hideAccountEmail, false);
    assert.equal(init.quotaBoardColorMode, 'uniform');
    assert.equal(init.compactModeToggleGuideSeen, false);
    assert.equal(init.showTopbarThemeSwitch, true);

    const bigStatusMap = {
      'sess-a': { status: 'in_review', updatedAt: 9999999999 },
      'sess-b': { status: 'blocked', updatedAt: 9999999998 },
      'sess-bad': { status: 'not_a_status', updatedAt: 9999999997 }
    };
    for (let i = 0; i < 1005; i++) {
      bigStatusMap[`sess-old-${i}`] = { status: 'todo', updatedAt: i + 1 };
    }
    const saveRes = collector.savePluginSettings({
      sessionStatusMap: bigStatusMap,
      autoSessionStatusEnabled: false,
      sidebarStatusFilter: ['in_review', 'blocked', 'invalid_st', 'blocked'],
      hideAccountEmail: true,
      quotaBoardColorMode: 'progressive',
      compactModeToggleGuideSeen: true,
      showTopbarThemeSwitch: false
    }, { settingsPath });
    assert.equal(saveRes.ok, true);

    const reloaded = collector.getPluginSettings({ settingsPath });
    assert.equal(reloaded.sessionStatusMapPersisted, true);
    assert.equal(Object.keys(reloaded.sessionStatusMap).length, 1000, '会话状态表上限应提升至 1000 条并按 updatedAt 淘汰最旧');
    assert.equal(reloaded.sessionStatusMap['sess-a']?.status, 'in_review');
    assert.equal(reloaded.sessionStatusMap['sess-b']?.status, 'blocked');
    assert.equal(reloaded.sessionStatusMap['sess-bad'], undefined);
    assert.equal(reloaded.sessionStatusMap['sess-old-0'], undefined);
    assert.equal(reloaded.autoSessionStatusEnabled, false);
    assert.equal(reloaded.autoSessionStatusEnabledExplicit, true);
    assert.deepEqual(reloaded.sidebarStatusFilter, ['in_review', 'blocked']);
    assert.equal(reloaded.sidebarStatusFilterExplicit, true);
    assert.equal(reloaded.hideAccountEmail, true);
    assert.equal(reloaded.hideAccountEmailExplicit, true);
    assert.equal(reloaded.quotaBoardColorMode, 'progressive');
    assert.equal(reloaded.quotaBoardColorModeExplicit, true);
    assert.equal(reloaded.compactModeToggleGuideSeen, true);
    assert.equal(reloaded.showTopbarThemeSwitch, false);

    const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
    assert.ok(settingsUiSrc.includes('data-ag-ns-switch="showTopbarThemeSwitch"'), '设置页须提供左上角主题切换显示开关');
    const mainSrc215 = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
    assert.ok(mainSrc215.includes('if (!showTopbarThemeSwitch)') && mainSrc215.includes('unmountMenuBarThemeSwitch()'));

    const mainCfg = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(mainCfg.uiPreferences?.sessionStatusMap, undefined);
    const statusFile = collector.getSessionStatusStorePath(settingsPath);
    assert.equal(fs.existsSync(statusFile), true);
    const statusJson = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
    assert.equal(Object.keys(statusJson.entries || {}).length, 1000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const { doc } = createMiniDom();
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  const emptyStorage = createMemoryStorage();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', 's-disk-1');
  row.textContent = 'Disk restored session';
  sidebar.appendChild(row);
  doc.body.appendChild(sidebar);
  const persistedLog = [];
  const ctrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage: emptyStorage,
    rememberFilter: true,
    initialSelectedStatuses: ['blocked'],
    readStatusMap: () => ({ 's-disk-1': { status: 'blocked', updatedAt: 100 } }),
    onFilterChange: (list) => persistedLog.push(list)
  });
  try {
    ctrl.start();
    assert.deepEqual(ctrl.getActiveFilterStatuses(), ['blocked'], '冷重启换端口空 localStorage 时须由磁盘 initialSelectedStatuses 恢复筛选');
    ctrl.clearFilter();
    assert.deepEqual(persistedLog[persistedLog.length - 1], [], '清空筛选须通过 onFilterChange 通知写盘');
    ctrl.setSelectedStatuses(['in_review'], { persist: false });
    assert.deepEqual(ctrl.getActiveFilterStatuses(), ['in_review']);
  } finally {
    ctrl.dispose();
  }
});

test('6. 单会话唯一状态规范化去重、同时间戳 manual 优先与 reduxStore 降级提取校验', async () => {
  const collector = require('../lib/meter-collector.js');
  const rawMap = {
    'AAAA1111-1111-4111-8111-111111111111': { status: 'in_progress', updatedAt: 100, source: 'auto' },
    'aaaa1111-1111-4111-8111-111111111111': { status: 'in_review', updatedAt: 250, source: 'manual' },
    'bbbb2222-2222-4222-8222-222222222222': { status: 'in_progress', updatedAt: 180, source: 'auto' },
    'cccc3333-3333-4333-8333-333333333333': { status: 'completed', updatedAt: 500, source: 'manual' },
    'CCCC3333-3333-4333-8333-333333333333': { status: 'in_progress', updatedAt: 500, source: 'auto' }
  };
  const sanitized = collector.sanitizeSessionStatusMap(rawMap);
  assert.deepEqual(Object.keys(sanitized).sort(), [
    'aaaa1111-1111-4111-8111-111111111111',
    'bbbb2222-2222-4222-8222-222222222222',
    'cccc3333-3333-4333-8333-333333333333'
  ], '同 UUID 大小写重复键须归一化合并为单条唯一状态');
  assert.equal(sanitized['aaaa1111-1111-4111-8111-111111111111'].status, 'in_review');
  assert.equal(sanitized['aaaa1111-1111-4111-8111-111111111111'].source, 'manual');
  assert.equal(sanitized['bbbb2222-2222-4222-8222-222222222222'].source, 'auto');
  assert.equal(sanitized['cccc3333-3333-4333-8333-333333333333'].status, 'completed', '同时间戳下 manual 优先级高于 auto');
  assert.equal(sanitized['cccc3333-3333-4333-8333-333333333333'].source, 'manual');

  const countRes = AGSidebarStatus.computeStatusCounts(rawMap, {
    domSessionIds: [
      'AAAA1111-1111-4111-8111-111111111111',
      'bbbb2222-2222-4222-8222-222222222222',
      'cccc3333-3333-4333-8333-333333333333'
    ]
  });
  assert.equal(countRes.counts.in_review, 1);
  assert.equal(countRes.counts.in_progress, 1);
  assert.equal(countRes.counts.completed, 1);
  assert.equal(countRes.totalTagged, 3, '每个会话在状态统计中至多计入一种状态');

  const { doc } = createMiniDom();
  const storage = createMemoryStorage();
  const pushedPaths = [];
  const win = {
    location: { pathname: '/' },
    history: { pushState(_s, _t, u) { pushedPaths.push(u); win.location.pathname = u; } },
    dispatchEvent() {},
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false })
  };
  const wrap = doc.createElement('div');
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  sb.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                rx1: { summary: 'StoreOnly会话', status: 2 },
                rx2: { summary: '已归档', annotations: { archived: true }, status: 1 }
              }
            }
          })
        }
      }
    },
    return: {
      memoizedProps: {
        value: {
          buildLocation: () => ({ href: '/c/rx1' }),
          navigate: () => Promise.reject(new Error('route template changed'))
        }
      },
      return: null
    }
  };
  wrap.appendChild(sb);
  doc.body.appendChild(wrap);
  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    rx1: { status: 'in_progress', updatedAt: 100, source: 'auto' },
    rx2: { status: 'completed', updatedAt: 90, source: 'manual' }
  }));
  const ctrl = AGSidebarStatus.createSidebarStatusController({ document: doc, window: win, storage });
  try {
    ctrl.start();
    const chip = ctrl.getFilterBarEl()?.querySelector('[data-testid="ag-sb-filter-chip-in_progress"]');
    assert.ok(chip && chip.textContent.includes('1'), '仅命中 reduxStore 时也须统计出未归档会话');
    chip.click();
    const row = ctrl.getFilterResultsEl()?.querySelector('[data-ag-sb-result-row="true"]');
    assert.ok(row && row.getAttribute('data-cascade-id') === 'rx1');
    row.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.deepEqual(pushedPaths, ['/c/rx1'], 'router.navigate 异步失败后须回退 History API');
  } finally {
    ctrl.dispose();
  }
});

test('7. hstrip-nav: shared enhanceHorizontalStrip adapts light fallback, avoids bare English strings, guards DocumentFragment, maps non-Ctrl wheel, and cleans up on dispose', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const AGHStripNav = require('../src/renderer/hstrip-nav.js');
  const rootDir = path.join(__dirname, '..');

  const { doc } = createMiniDom();
  const hostBox = doc.createElement('div');
  const strip = doc.createElement('div');
  strip.ownerDocument = doc;
  strip.className = 'ag-sb-filter-strip';
  strip.scrollWidth = 560;
  strip.clientWidth = 220;
  strip.scrollLeft = 0;
  hostBox.appendChild(strip);
  doc.body.appendChild(hostBox);

  const handle = AGHStripNav.enhanceHorizontalStrip(strip, { showButtons: true, stepPx: 120, doc });
  assert.ok(strip.className.split(/\s+/).includes('scrollbar-none'));
  assert.ok(strip.className.split(/\s+/).includes('ag-hstrip-scroller'));
  assert.equal(strip.getAttribute('data-overflow-right'), 'true');
  assert.equal(strip.getAttribute('data-overflow-left'), null);

  doc.documentElement.setAttribute('data-theme', 'light');
  handle.update();
  assert.ok(handle.box, 'showButtons=true must create .ag-hstrip-box wrapper');
  assert.equal(handle.box.getAttribute('data-theme'), 'light');
  assert.match(AGHStripNav.HSTRIP_CSS, /#ffffff/);
  assert.match(AGHStripNav.HSTRIP_CSS, /#1c1d22/);
  const leftBtn = handle.box.querySelector('[data-ag-hstrip-dir="left"]');
  const rightBtn = handle.box.querySelector('[data-ag-hstrip-dir="right"]');
  assert.ok(leftBtn && rightBtn);
  assert.notEqual(leftBtn.getAttribute('aria-label'), 'Scroll left');
  assert.notEqual(rightBtn.getAttribute('aria-label'), 'Scroll right');
  doc.documentElement.removeAttribute('data-theme');

  const frag = { nodeType: 11, children: [], appendChild(n) { this.children.push(n); }, insertBefore(n) { this.children.push(n); } };
  const fragStrip = doc.createElement('div');
  fragStrip.ownerDocument = doc;
  fragStrip.parentNode = frag;
  fragStrip.getRootNode = () => frag;
  const fragHandle = AGHStripNav.enhanceHorizontalStrip(fragStrip, { showButtons: true, doc });
  assert.equal(frag.children.filter((n) => n.tagName === 'STYLE').length, 0, 'must not inject <style> into DocumentFragment');
  fragHandle.dispose();

  let prevented = false;
  strip.dispatchEvent({ type: 'wheel', deltaY: 120, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true);
  assert.equal(strip.scrollLeft, 120);
  assert.equal(strip.getAttribute('data-overflow-left'), 'true');
  assert.equal(strip.getAttribute('data-overflow-right'), 'true');

  let ctrlPrevented = false;
  strip.dispatchEvent({ type: 'wheel', deltaY: 120, deltaX: 0, ctrlKey: true, metaKey: false, preventDefault() { ctrlPrevented = true; }, stopPropagation() {} });
  assert.equal(ctrlPrevented, false);
  assert.equal(strip.scrollLeft, 120);

  handle.dispose();
  assert.equal(strip.parentElement, hostBox);

  const nativeStrip = doc.createElement('div');
  nativeStrip.ownerDocument = doc;
  nativeStrip.className = 'ag-sb-filter-strip scrollbar-none';
  nativeStrip.scrollWidth = 520;
  nativeStrip.clientWidth = 200;
  nativeStrip.scrollLeft = 0;
  const disposeWheel = AGHStripNav.bindHorizontalWheelScroll(nativeStrip);
  assert.equal(nativeStrip.getAttribute('data-native-scrollbar'), 'true');
  assert.equal(nativeStrip.className.split(/\s+/).includes('scrollbar-none'), false);
  let wheelPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: 90, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { wheelPrevented = true; }, stopPropagation() {} });
  assert.equal(wheelPrevented, true);
  assert.equal(nativeStrip.scrollLeft, 90);
  nativeStrip.scrollLeft = 0;
  let boundaryPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: -60, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { boundaryPrevented = true; }, stopPropagation() {} });
  assert.equal(boundaryPrevented, false);

  nativeStrip.setAttribute('dir', 'rtl');
  nativeStrip.scrollLeft = 0;
  let rtlDownPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: 90, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { rtlDownPrevented = true; }, stopPropagation() {} });
  assert.equal(rtlDownPrevented, true);
  assert.equal(nativeStrip.scrollLeft, -90);
  nativeStrip.scrollLeft = 0;
  let rtlStartUpPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: -60, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { rtlStartUpPrevented = true; }, stopPropagation() {} });
  assert.equal(rtlStartUpPrevented, false);
  nativeStrip.scrollLeft = -320;
  let rtlEndDownPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: 60, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { rtlEndDownPrevented = true; }, stopPropagation() {} });
  assert.equal(rtlEndDownPrevented, false);
  let rtlEndUpPrevented = false;
  nativeStrip.dispatchEvent({ type: 'wheel', deltaY: -100, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { rtlEndUpPrevented = true; }, stopPropagation() {} });
  assert.equal(rtlEndUpPrevented, true);
  assert.equal(nativeStrip.scrollLeft, -220);
  disposeWheel();

  const rafQueue = [];
  const winStub = {
    requestAnimationFrame(cb) { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {}
  };
  const clampStrip = doc.createElement('div');
  clampStrip.ownerDocument = doc;
  clampStrip.scrollWidth = 350;
  clampStrip.clientWidth = 200;
  clampStrip.scrollLeft = 0;
  const clampHandle = AGHStripNav.enhanceHorizontalStrip(clampStrip, { doc, win: winStub, showButtons: false });
  while (rafQueue.length) rafQueue.shift()();
  clampStrip.dispatchEvent({ type: 'wheel', deltaY: 400, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} });
  clampStrip.dispatchEvent({ type: 'wheel', deltaY: -80, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} });
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(clampStrip.scrollLeft, 70, 'same-frame reverse wheel after overshoot must clamp at maxScroll (150 - 80 = 70)');
  clampHandle.dispose();

  const visListeners = [];
  const hiddenDoc = {
    hidden: false,
    head: doc.head,
    documentElement: doc.documentElement,
    getElementById: (id) => doc.getElementById(id),
    createElement: (tag) => doc.createElement(tag),
    addEventListener(type, fn) { if (type === 'visibilitychange') visListeners.push(fn); },
    removeEventListener(type, fn) {
      if (type !== 'visibilitychange') return;
      const i = visListeners.indexOf(fn);
      if (i >= 0) visListeners.splice(i, 1);
    }
  };
  const hiddenStrip = doc.createElement('div');
  hiddenStrip.ownerDocument = hiddenDoc;
  hiddenStrip.scrollWidth = 360;
  hiddenStrip.clientWidth = 180;
  hiddenStrip.scrollLeft = 0;
  const hiddenHandle = AGHStripNav.enhanceHorizontalStrip(hiddenStrip, { doc: hiddenDoc, win: winStub, showButtons: false });
  while (rafQueue.length) rafQueue.shift()();
  const beforeHiddenStats = hiddenHandle.getPerfStats();
  hiddenDoc.hidden = true;
  hiddenStrip.scrollLeft = 40;
  hiddenHandle.scheduleUpdate();
  assert.equal(rafQueue.length, 0, 'hidden document must not schedule rAF repaints');
  assert.equal(hiddenHandle.getPerfStats().rafScheduled, beforeHiddenStats.rafScheduled);
  hiddenDoc.hidden = false;
  for (const fn of [...visListeners]) fn();
  assert.equal(rafQueue.length, 1, 'visibilitychange back to visible must flush deferred repaint once');
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(hiddenStrip.getAttribute('data-overflow-left'), 'true');
  hiddenStrip.scrollLeft = 0;
  hiddenHandle.scheduleUpdate();
  assert.equal(rafQueue.length, 1);
  const statsBeforeMidFlightHide = hiddenHandle.getPerfStats();
  hiddenDoc.hidden = true;
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(hiddenHandle.getPerfStats().attrWrites, statsBeforeMidFlightHide.attrWrites, 'in-flight rAF firing after doc.hidden=true must not write DOM attributes');
  assert.equal(hiddenStrip.getAttribute('data-overflow-left'), 'true', 'DOM attribute must stay untouched while hidden');
  hiddenDoc.hidden = false;
  for (const fn of [...visListeners]) fn();
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(hiddenStrip.getAttribute('data-overflow-left'), null, 'visibility restore must flush mid-flight deferred update');
  hiddenHandle.dispose();
  assert.equal(visListeners.length, 0, 'dispose must remove visibilitychange listener');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/main.js'), 'utf8');
  assert.match(mainSrc, /findWatchRoot\.querySelector\?\.\(FIND_BAR_SEL\)/);
  assert.match(mainSrc, /sessionViewsFindBarObserver\s*=\s*new MutationObserver[\s\S]{0,420}markHiddenVisualSyncPending\('sessionViews'\)/);
  const sidebarSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/sidebar-status.js'), 'utf8');
  assert.match(sidebarSrc, /if\s*\(\s*prevScrollLeft\s*!==\s*0\s*\)/);
  assert.match(sidebarSrc, /function removeFilterBar\(\)[\s\S]{0,240}__agHStripWheelDispose\?\.\(\)/);

  const checks = [
    ['src/renderer/hstrip-nav.js', /#ffffff/],
    ['src/renderer/hstrip-nav.js', /accountsPage\.pagePrev/],
    ['src/renderer/hstrip-nav.js', /accountsPage\.pageNext/],
    ['src/renderer/hstrip-nav.js', /top:\s*0;\s*bottom:\s*0;\s*margin:\s*auto 0;/],
    ['src/renderer/hstrip-nav.js', /function bindHorizontalWheelScroll\(/],
    ['scripts/build-renderer.js', /hstrip-nav\.js/],
    ['src/renderer/sidebar-status.js', /\.ag-sb-filter-strip\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/sidebar-status.js', /strip\.setAttribute\('data-native-scrollbar', 'true'\)/],
    ['src/renderer/plan-page-redesign.js', /\.ag-pw-chips\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/plan-page-redesign.js', /class="ag-pw-chips" data-native-scrollbar="true"/],
    ['src/renderer/execution-trace.js', /\.om-kx-pipeline\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/execution-trace.js', /pipe\.setAttribute\('data-native-scrollbar', 'true'\)/],
    ['src/renderer/styles.css', /\.fsp-fsbar\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/styles.css', /\.fsp-pstrip\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/full-session-panel.js', /class="fsp-pstrip" data-native-scrollbar="true"/],
    ['src/renderer/full-session-panel.js', /fb\.setAttribute\?\.\('data-native-scrollbar', 'true'\)/],
    ['src/renderer/model-speed-compare.js', /\.ag-spd-hstrip\[data-native-scrollbar="true"\]::-webkit-scrollbar\s*\{[^}]*height:\s*4px\s*!important/],
    ['src/renderer/model-speed-compare.js', /ag-spd-seg ag-spd-hstrip" role="group" data-native-scrollbar="true"/],
    ['src/renderer/model-speed-compare.js', /ag-spd-chips ag-spd-hstrip" data-native-scrollbar="true"/],
    ['src/renderer/model-speed-compare.js', /class="ag-spd-hstrip" data-native-scrollbar="true" data-spd-hstrip="true"/]
  ];
  for (const [rel, rx] of checks) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.match(src, rx, `${rel} must match ${rx}`);
  }
  for (const rel of [
    'src/renderer/sidebar-status.js',
    'src/renderer/plan-page-redesign.js',
    'src/renderer/execution-trace.js',
    'src/renderer/full-session-panel.js',
    'src/renderer/model-speed-compare.js'
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.doesNotMatch(src, /enhanceHorizontalStrip/, `${rel} must keep zero-wrapper native strip layout without AGHStripNav floating arrow buttons`);
    assert.doesNotMatch(src, /scrollbar-width:\s*thin/, `${rel} must never set scrollbar-width: thin (breaks ::-webkit-scrollbar in Chromium 121+)`);
  }
  const hstripSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/hstrip-nav.js'), 'utf8');
  assert.doesNotMatch(hstripSrc, /'Scroll left'|'Scroll right'|"Scroll left"|"Scroll right"/);
  assert.doesNotMatch(hstripSrc, /translateY\(-50%\)/, 'hstrip-nav buttons must not use translateY(-50%) that gets overridden into a downward sink by ui-feedback button:active');
});

test('状态筛选结果面板 (.ag-sb-filter-results) × 批量管理联动：可勾选/全选/反选/Shift连选且不误跳会话，批量改态后自动清理离筛选中项', async (t) => {
  const batchUiMod = require('../src/renderer/session-batch-manager.js');
  const { doc } = createMiniDom();
  const winListeners = new Map();
  let navTriggered = 0;
  const win = {
    location: { pathname: '/c/s1' },
    history: {
      pushState() { navTriggered += 1; }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    },
    matchMedia: () => ({ matches: false })
  };

  // 构造带虚拟列表 [data-index] 的宿主侧栏结构（触发 sidebar-status 独立覆盖结果面板模式）
  const leftAside = doc.createElement('aside');
  leftAside.setAttribute('data-testid', 'left-sidebar');
  const sidebarHostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarList.style.overflowY = 'auto';

  const makeVirtualRow = (idx, id, title) => {
    const slot = doc.createElement('div');
    slot.setAttribute('data-index', String(idx));
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const link = doc.createElement('a');
    link.setAttribute('href', `/c/${id}`);
    link.addEventListener('click', (ev) => {
      ev?.preventDefault?.();
      navTriggered += 1;
    });
    const titleSpan = doc.createElement('span');
    titleSpan.setAttribute('data-testid', 'conversation-title');
    titleSpan.className = 'truncate';
    titleSpan.textContent = title;
    link.appendChild(titleSpan);
    row.appendChild(link);
    slot.appendChild(row);
    return slot;
  };

  const seedList = [
    ['s1', '已完成会话 1'],
    ['s2', '已完成会话 2'],
    ['s3', '已完成会话 3'],
    ['s4', '待办会话 4'],
    ['s5', '阻塞会话 5']
  ];
  seedList.forEach(([id, title], idx) => {
    sidebarList.appendChild(makeVirtualRow(idx, id, title));
  });
  sidebarHostWrap.appendChild(sidebarList);
  leftAside.appendChild(sidebarHostWrap);
  doc.body.appendChild(leftAside);

  let statusMap = {
    s1: { status: 'completed', updatedAt: 3000, source: 'manual' },
    s2: { status: 'completed', updatedAt: 2000, source: 'manual' },
    s3: { status: 'completed', updatedAt: 1000, source: 'manual' },
    s4: { status: 'todo', updatedAt: 4000, source: 'manual' },
    s5: { status: 'blocked', updatedAt: 5000, source: 'manual' }
  };

  let filterUpdatedEvents = 0;
  let customEventFired = 0;
  win.addEventListener('ag-sidebar-filter-rendered', () => { customEventFired += 1; });

  let batchCtrl = null;
  const sidebarCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    iconEnabled: true,
    filterBarEnabled: true,
    readStatusMap: () => statusMap,
    getKnownUnarchivedSessionIds: () => ['s1', 's2', 's3', 's4', 's5'],
    onFilterResultsUpdated: () => {
      filterUpdatedEvents += 1;
      batchCtrl?.sync?.();
    }
  });
  sidebarCtrl.start();
  t.after(() => sidebarCtrl.dispose());

  batchCtrl = batchUiMod.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    getSessionStatus: (sid) => statusMap[sid]?.status || null,
    onBatchStatusApplied: ({ statusBySession }) => {
      const nextMap = { ...statusMap };
      for (const [sid, st] of Object.entries(statusBySession || {})) {
        if (st) nextMap[sid] = { status: st, updatedAt: Date.now(), source: 'manual' };
        else delete nextMap[sid];
      }
      statusMap = nextMap;
      sidebarCtrl.refresh();
    },
    invokeBatchAction: async (payload) => {
      if (payload.action === 'set_status') {
        const statusBySession = {};
        for (const sid of payload.sessionIds || []) statusBySession[sid] = payload.status;
        return { ok: true, txId: 'tx_filter_status_1', status: payload.status, statusBySession, count: payload.sessionIds.length };
      }
      if (payload.action === 'transactions') return { ok: true, transactions: [] };
      return { ok: true };
    }
  });
  batchCtrl.mount();
  t.after(() => batchCtrl.dispose());

  // 1. 开启「已完成」状态过滤 -> 触发独立结果面板渲染 3 条 .ag-sb-result-row 且覆盖原生列表
  sidebarCtrl.setSelectedStatuses(['completed']);
  const resultsPanel = doc.querySelector('[data-testid="ag-sidebar-status-filter-results"]');
  assert.ok(resultsPanel && resultsPanel.hidden === false, '筛选结果面板应处于可见态');
  assert.ok(filterUpdatedEvents >= 1 && customEventFired >= 1, '渲染筛选结果面板后应触发同步回调与自定义事件');
  const resultRows = Array.from(resultsPanel.querySelectorAll('[data-ag-sb-result-row="true"]'));
  assert.equal(resultRows.length, 3);

  // 2. 开启批量管理 -> 每条 .ag-sb-result-row 注入 <span role="checkbox">（严禁 button 嵌套 button）且位于状态图标左侧
  batchCtrl.enterSelectionMode();
  assert.equal(resultsPanel.getAttribute('data-ag-batch-mode'), 'true');
  for (const r of resultRows) {
    const cb = r.querySelector('[data-ag-batch-checkbox="true"]');
    assert.ok(cb, '筛选结果行必须注入批量复选框');
    assert.equal(cb.tagName, 'SPAN', 'button 行内复选框必须使用 span 避免非法嵌套 button');
    assert.equal(cb.getAttribute('role'), 'checkbox');
    assert.equal(cb.hidden, false);
    assert.equal(r.firstChild, cb, '复选框应位于筛选结果行最左侧（状态图标之前）');
  }

  // 3. 单击筛选结果行直接选中，不误触发会话跳转；Shift 连选跨 3 行生效
  resultRows[0].click();
  assert.deepEqual(batchCtrl.getSelectedIds(), ['s1']);
  assert.equal(resultRows[0].getAttribute('data-ag-batch-selected'), 'true');
  assert.equal(navTriggered, 0, '批量模式下点击筛选结果行严禁触发会话导航');

  resultRows[2].click({ shiftKey: true });
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['s1', 's2', 's3']);
  assert.equal(navTriggered, 0);

  // 4. 反选与全选当前：严格仅作用于当前筛选可见的 3 条，绝不混选被覆盖的 s4 / s5
  resultRows[1].click(); // 取消 s2，剩 s1, s3
  batchCtrl.invertSelection();
  assert.deepEqual(batchCtrl.getSelectedIds(), ['s2']);

  batchCtrl.selectAllVisible();
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['s1', 's2', 's3']);
  assert.equal(batchCtrl.getSelectedIds().includes('s4'), false);
  assert.equal(batchCtrl.getSelectedIds().includes('s5'), false);

  // 5. 批量将选中的 s1, s2 改为 shipped -> 离开「已完成」筛选结果并自动清理离筛选中项，剩余 s3 仍在结果面板
  batchCtrl.clearSelection();
  resultRows[0].click();
  resultRows[1].click();
  const batchRes = await batchCtrl.executeStatusUpdateBatch('shipped');
  assert.equal(batchRes.ok, true);
  const remainRows = Array.from(resultsPanel.querySelectorAll('[data-ag-sb-result-row="true"]'));
  assert.equal(remainRows.length, 1);
  assert.equal(remainRows[0].getAttribute('data-cascade-id'), 's3');
  assert.ok(remainRows[0].querySelector('[data-ag-batch-checkbox="true"]'), '刷新后剩余筛选结果行应自动保留复选框');
  assert.deepEqual(batchCtrl.getSelectedIds(), [], '离开当前筛选结果的已选项应自动清理避免脏计数');

  // 5b. 将最后剩余的 s3 也批量移出「已完成」-> 空筛选自动退出恢复完整侧栏，且 s3 不残留为幽灵选中
  remainRows[0].click();
  assert.deepEqual(batchCtrl.getSelectedIds(), ['s3']);
  const batchClearLastRes = await batchCtrl.executeStatusUpdateBatch('shipped');
  assert.equal(batchClearLastRes.ok, true);
  assert.equal(resultsPanel.hidden, true, '所有匹配项移出筛选状态后应自动退出空筛选恢复完整侧栏');
  assert.deepEqual(batchCtrl.getSelectedIds(), [], '空筛选自动关闭时原离筛会话应同步清理，不得残留幽灵选中');

  // 6. 清除状态过滤 -> 恢复原生列表全选 5 条会话
  sidebarCtrl.clearFilter();
  assert.equal(resultsPanel.hidden, true);
  batchCtrl.selectAllVisible();
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['s1', 's2', 's3', 's4', 's5']);
});
