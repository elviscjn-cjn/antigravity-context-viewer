'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const insightsMod = require('../src/renderer/insights-and-views.js');
const { createSidebarAccountController } = require('../src/renderer/sidebar-account.js');

function createMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      isConnected: true,
      title: '',
      value: '',
      placeholder: '',
      type: '',
      src: '',
      alt: '',
      referrerPolicy: '',
      dataset: {},
      ownerDocument: null,
      style: new Proxy({}, {
        set(t, k, v) { t[k] = String(v); styleMap.set(k, String(v)); return true; },
        get(t, k) {
          if (k === 'setProperty') return (p, v) => { t[p] = String(v); const c = p.replace(/-([a-z])/g, (_, x) => x.toUpperCase()); t[c] = String(v); styleMap.set(p, String(v)); };
          if (k === 'removeProperty') return (p) => { delete t[p]; styleMap.delete(p); };
          if (k === 'getPropertyValue') return (p) => styleMap.get(p) || t[p] || '';
          return t[k] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) { el.children = []; _text = String(v ?? ''); },
      get innerHTML() { return _html; },
      set innerHTML(v) { _html = String(v ?? ''); },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); el.className = [...s].join(' '); },
        toggle(c, f) { const on = f === undefined ? !this.contains(c) : Boolean(f); if (on) this.add(c); else this.remove(c); return on; },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      getBoundingClientRect() { return { left: 10, top: 680, right: 240, bottom: 720, width: 230, height: 40 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) { el.children.splice(idx, 1); ch.parentElement = null; }
        return ch;
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(node) { return node === el || el.children.some((c) => c.contains(node)); },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.includes(val)) return false;
            r = r.replace(m[0], '');
          }
          const idM = r.match(/#([\w-]+)/);
          if (idM) { if (el.id !== idM[1]) return false; r = r.replace(idM[0], ''); }
          for (const cm of [...r.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            r = r.replace(cm[0], '');
          }
          const tagPart = r.trim();
          if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentElement; }
        return null;
      },
      querySelectorAll(sel) {
        const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
        const result = [];
        const seen = new Set();
        const collectSingle = (root, simpleSel) => {
          const list = [];
          const walk = (n) => {
            for (const c of n.children) { if (c.matches(simpleSel)) list.push(c); walk(c); }
          };
          walk(root);
          return list;
        };
        for (const p of parts) {
          const chain = p.split(/\s+/).filter(Boolean);
          let curSet = [el];
          for (const step of chain) {
            const next = [];
            for (const node of curSet) next.push(...collectSingle(node, step));
            curSet = next;
          }
          for (const hit of curSet) {
            if (!seen.has(hit)) { seen.add(hit); result.push(hit); }
          }
        }
        return result;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) { return el.querySelector(`#${id}`); },
      addEventListener(type, fn, capture) {
        const map = capture ? capListeners : listeners;
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn, capture) {
        (capture ? capListeners : listeners).get(type)?.delete(fn);
      },
      click() {
        if (el.disabled) return;
        const chain = [];
        let cur = el;
        while (cur) { chain.unshift(cur); cur = cur.parentElement || cur.host; }
        const ev = { type: 'click', target: el, composedPath: () => [...chain].reverse(), stopped: false, preventDefault() {}, stopPropagation() { this.stopped = true; } };
        for (const fn of (docListeners.get('click:capture') || [])) fn(ev);
        for (const node of chain) {
          for (const fn of (node._capListeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
        for (let i = chain.length - 1; i >= 0; i--) {
          for (const fn of (chain[i]._listeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
      },
      _listeners: listeners,
      _capListeners: capListeners
    };
    return el;
  }

  const head = mkEl('head');
  const body = mkEl('body');
  const doc = {
    head,
    body,
    documentElement: body,
    activeElement: null,
    createElement: (tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createElementNS: (_ns, tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    getElementById: (id) => head.getElementById(id) || body.getElementById(id),
    querySelector: (sel) => body.querySelector(sel) || head.querySelector(sel),
    querySelectorAll: (sel) => [...head.querySelectorAll(sel), ...body.querySelectorAll(sel)],
    addEventListener(type, fn, capture) {
      const k = capture ? `${type}:capture` : type;
      if (!docListeners.has(k)) docListeners.set(k, new Set());
      docListeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capture) {
      docListeners.get(capture ? `${type}:capture` : type)?.delete(fn);
    }
  };
  head.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: () => ({ position: 'relative', backgroundColor: 'rgb(20, 20, 22)', fontSize: '13px', fontWeight: '400' }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (!set) return false;
      for (const fn of [...set]) fn(ev);
      return true;
    }
  };

  return { doc, win };
}

function buildSampleTokenData() {
  return {
    firstUseDate: '2026-11-18',
    summary: {
      grandTotalTokens: 1250000,
      totalInputTokens: 300000,
      totalCacheTokens: 800000,
      totalOutputTokens: 150000,
      totalConversations: 3
    },
    dailyMap: {
      '2026-11-18': { total: 200000, input: 50000, cache: 120000, output: 30000, steps: 6 },
      '2026-11-19': { total: 350000, input: 80000, cache: 230000, output: 40000, steps: 9 },
      '2026-11-20': { total: 500000, input: 120000, cache: 330000, output: 50000, steps: 14 },
      '2026-11-21': { total: 200000, input: 50000, cache: 120000, output: 30000, steps: 5 }
    },
    dailyMapBySource: {
      all: {
        '2026-11-18': { total: 200000, input: 50000, cache: 120000, output: 30000, steps: 6 },
        '2026-11-19': { total: 350000, input: 80000, cache: 230000, output: 40000, steps: 9 },
        '2026-11-20': { total: 500000, input: 120000, cache: 330000, output: 50000, steps: 14 },
        '2026-11-21': { total: 200000, input: 50000, cache: 120000, output: 30000, steps: 5 }
      },
      desktop: {
        '2026-11-18': { total: 150000, input: 40000, cache: 90000, output: 20000, steps: 4 },
        '2026-11-19': { total: 250000, input: 60000, cache: 160000, output: 30000, steps: 6 },
        '2026-11-20': { total: 400000, input: 95000, cache: 265000, output: 40000, steps: 10 },
        '2026-11-21': { total: 150000, input: 35000, cache: 95000, output: 20000, steps: 3 }
      },
      cli: {
        '2026-11-18': { total: 50000, input: 10000, cache: 30000, output: 10000, steps: 2 },
        '2026-11-19': { total: 100000, input: 20000, cache: 70000, output: 10000, steps: 3 },
        '2026-11-20': { total: 100000, input: 25000, cache: 65000, output: 10000, steps: 4 },
        '2026-11-21': { total: 50000, input: 15000, cache: 25000, output: 10000, steps: 2 }
      }
    },
    dailyModelMap: {
      '2026-11-20': {
        'gemini-3.5-pro': { total: 400000, input: 90000, cache: 270000, output: 40000 },
        'claude-sonnet-4': { total: 100000, input: 30000, cache: 60000, output: 10000 }
      }
    },
    speedRecords: [
      { durationMs: 4200, ttftMs: 650, tps: 88.5 },
      { durationMs: 18500, ttftMs: 920, tps: 72.1 }
    ],
    recentRequestLogs: [
      { cascadeId: 's-1', date: '2026-11-20', reasoningEffort: 'high', durationMs: 18500 },
      { cascadeId: 's-2', date: '2026-11-21', reasoningEffort: 'medium', durationMs: 4200 }
    ],
    referenceCost: {
      all: {
        totalCostUSD: 2.35,
        matchedTier: { inputPerMillion: 1.25, cacheReadPerMillion: 0.125, outputPerMillion: 5.0 }
      }
    },
    crossSessionInsights: {
      dailyInsights: {
        '2026-11-18': { tokens: 200000, input: 50000, cache: 120000, output: 30000, costUSD: 0.35, calls: 6, sessions: 1, cacheReadPct: 70.6 },
        '2026-11-19': { tokens: 350000, input: 80000, cache: 230000, output: 40000, costUSD: 0.62, calls: 9, sessions: 1, cacheReadPct: 74.2 },
        '2026-11-20': { tokens: 500000, input: 120000, cache: 330000, output: 50000, costUSD: 0.98, calls: 14, sessions: 2, cacheReadPct: 73.3 },
        '2026-11-21': { tokens: 200000, input: 50000, cache: 120000, output: 30000, costUSD: 0.40, calls: 5, sessions: 1, cacheReadPct: 70.6 }
      },
      topTools: [
        { name: 'read_file', count: 18, byDate: { '2026-11-20': 12, '2026-11-21': 6 } },
        { name: 'edit_file', count: 9, byDate: { '2026-11-20': 6, '2026-11-21': 3 } }
      ],
      topSkills: [
        { name: 'tdd', count: 4, byDate: { '2026-11-20': 3, '2026-11-21': 1 } },
        { name: 'diagnosing-bugs', count: 2, byDate: { '2026-11-21': 2 } }
      ],
      topCommands: [
        { program: 'node', count: 11, byDate: { '2026-11-21': 5 } }
      ],
      sessionArchives: [
        {
          cascadeId: 's-1',
          title: 'Refactor Context Details View',
          date: '2026-11-20',
          updatedAt: 2000,
          workspaceTag: 'AntigravityContextMeter',
          projectId: 'proj-a',
          modelLabel: 'gemini-3.5-pro',
          totalTokens: 700000,
          inputTokens: 170000,
          cacheReadTokens: 450000,
          outputTokens: 80000,
          costUSD: 1.35,
          cacheReadPct: 72.6,
          callCount: 14,
          source: 'desktop',
          toolNames: ['read_file', 'edit_file'],
          skillNames: ['tdd'],
          commandPrograms: ['node'],
          dayKeys: ['2026-11-20', '2026-11-21'],
          toolCount: 18,
          skillCount: 3,
          commandCount: 11,
          durationMs: 18500,
          ttftMs: 920
        },
        {
          cascadeId: 's-2',
          title: 'CLI Token Sync Audit',
          date: '2026-11-21',
          updatedAt: 3000,
          workspaceTag: 'AntigravityCLI',
          projectId: 'proj-b',
          modelLabel: 'claude-sonnet-4',
          totalTokens: 350000,
          inputTokens: 80000,
          cacheReadTokens: 220000,
          outputTokens: 50000,
          costUSD: 0.65,
          cacheReadPct: 73.3,
          callCount: 8,
          source: 'cli',
          archived: true,
          toolNames: ['diagnosing-bugs'],
          skillNames: ['diagnosing-bugs'],
          commandPrograms: ['node'],
          dayKeys: ['2026-11-21'],
          toolCount: 9,
          skillCount: 2,
          commandCount: 5,
          durationMs: 4200,
          ttftMs: 650
        }
      ]
    }
  };
}

test('1. 三语文案严格不带括号 & 导航改名为 详细上下文 / 詳細上下文 / Context Details', () => {
  const walkStrings = (obj, pathPrefix = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const p = pathPrefix ? `${pathPrefix}.${k}` : k;
      if (typeof v === 'string') {
        assert.doesNotMatch(v, /[()（）]/, `INSIGHTS_I18N.${p} 不允许包含中英文括号: ${v}`);
      } else if (v && typeof v === 'object') {
        walkStrings(v, p);
      }
    }
  };
  walkStrings(insightsMod.INSIGHTS_I18N);

  assert.equal(insightsMod.getInsightsCopy('zh-CN').sidebarNavLabel, '上下文汇总');
  assert.equal(insightsMod.getInsightsCopy('zh-CN').pageTitle, '上下文汇总');
  assert.equal(insightsMod.getInsightsCopy('zh-TW').sidebarNavLabel, '上下文彙總');
  assert.equal(insightsMod.getInsightsCopy('zh-TW').pageTitle, '上下文彙總');
  assert.equal(insightsMod.getInsightsCopy('en').sidebarNavLabel, 'Context Summary');
  assert.equal(insightsMod.getInsightsCopy('en').pageTitle, 'Context Summary');

  // 校验 i18n.js 新增词条严格零括号
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/i18n.js'), 'utf8');
  for (const key of [
    'sidebarAccount.openProfileHome',
    'sidebarAccount.profileHomeMenu',
    'contextDetails.navLabel',
    'contextDetails.title',
    'contextDetails.subtitle',
    'profileHome.title',
    'profileHome.refresh',
    'profileHome.backToChat'
  ]) {
    const line = i18nSrc.split(/\r?\n/).find((l) => l.includes(`'${key}'`));
    assert.ok(line, `i18n.js 必须包含词条 ${key}`);
    assert.doesNotMatch(line, /[()（）]/, `i18n.js 新增词条 ${key} 严禁出现中英文括号`);
  }
});

test('2. 热力图方向铁律：严格从左往右排列推进，第 1 列即用户最早记录起点，绝无左侧大片空灰列', () => {
  const dailyMap = {
    '2026-11-18': { total: 200000 },
    '2026-11-19': { total: 350000 },
    '2026-11-20': { total: 500000 },
    '2026-11-21': { total: 150000 }
  };
  const model = insightsMod.buildLeftToRightHeatmapModel(dailyMap, {
    firstUseDate: '2026-11-18',
    todayStr: '2026-11-21',
    metric: 'tokens',
    minWeeks: 14,
    maxWeeks: 52
  });

  assert.equal(model.direction, 'ltr');
  assert.equal(model.earliestDate, '2026-11-18');
  // 第 1 列必须直接包含最早活跃日期 2026-11-18，绝不能在左侧填充空周
  const col0Dates = model.columns[0].days.map((d) => d.date);
  assert.ok(col0Dates.includes('2026-11-18'), `第 1 列应包含起点 2026-11-18，实际为 ${col0Dates.join(',')}`);
  assert.ok(model.columns[0].total > 0, '第 1 列必须有真实活跃数据，不能是空灰列');

  // 列日期必须严格从左往右递增
  for (let i = 1; i < model.columns.length; i++) {
    assert.ok(
      model.columns[i].startDate > model.columns[i - 1].startDate,
      `第 ${i} 列起始日期必须晚于第 ${i - 1} 列`
    );
  }
  // 累计序列必须严格从左往右单调不减
  assert.ok(model.cumulativePoints.length >= 4);
  for (let i = 1; i < model.cumulativePoints.length; i++) {
    assert.ok(model.cumulativePoints[i].date > model.cumulativePoints[i - 1].date);
    assert.ok(model.cumulativePoints[i].cumulativeTotal >= model.cumulativePoints[i - 1].cumulativeTotal);
  }
});

test('3. 全页「详细上下文」接通真实本地账本（桌面 + CLI），根治全 0 空壳，z-index 严格为 20', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  const btnProjects = doc.createElement('button');
  btnProjects.textContent = 'Projects';
  sidebar.appendChild(btnPlugins);
  sidebar.appendChild(btnProjects);

  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const openedSessions = [];
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    // 模拟原 main.js 传入空 summary/sessions 的场景，验证仍能从 tokenData 完整打通
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: {
      activeAccount: {
        name: 'Demo',
        email: 'demo@example.com',
        planLabel: 'Google AI Ultra'
      },
      accounts: []
    },
    onOpenSession: (s) => openedSessions.push(s.sessionId)
  });

  assert.equal(ctrl.syncMount('zh-CN'), true);
  // 左侧栏入口保留（原有功能），详细上下文页仍可直达
  assert.ok(ctrl.getButtonEl(), '必须存在左侧栏详细上下文入口');
  assert.equal(ctrl.getButtonEl().textContent, '上下文汇总');
  assert.equal(insightsMod.FULLPAGE_Z_INDEX, 20);
  assert.match(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS, /z-index:\s*20\s*!important/);

  // 通过跨模块事件打开详细上下文
  win.dispatchEvent({ type: 'ag-open-context-details' });
  const pageEl = ctrl.getPageEl();
  assert.ok(pageEl && !pageEl.hidden);

  // 校验 6 大 KPI 全部非 0 真实数据
  const kpiVal = (key) => pageEl.querySelector(`[data-kpi-key="${key}"] .ag-ci-kpi-val`)?.textContent;
  assert.equal(kpiVal('sessions'), '2 / 34');
  assert.equal(kpiVal('tokens'), '1.25M');
  assert.equal(kpiVal('cost'), '$2.35');
  assert.equal(kpiVal('cache'), '72.7%');
  assert.match(kpiVal('speed'), /tok\/s/);
  assert.match(kpiVal('ttft'), /[0-9]/);

  // 自定义日期范围：控件渲染 + 应用后进入 custom 且三个预设都不高亮 + 清除回预设
  const customWrap = pageEl.querySelector('[data-ag-ci-custom-range="true"]');
  assert.ok(customWrap, '自定义范围控件存在');
  const rangeInputs = pageEl.querySelectorAll('[data-range-custom="input"]');
  assert.equal(rangeInputs.length, 2, '起止两个日期输入');
  rangeInputs[0].value = '2026-01-05';
  rangeInputs[1].value = '2026-01-10';
  pageEl.querySelector('[data-range-custom="apply"]').click();
  assert.ok(pageEl.querySelector('[data-ag-ci-custom-range="true"]'), '应用后仍显示自定义控件');
  const pressedRanges = Array.from(pageEl.querySelectorAll('[data-range]'))
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('data-range'));
  assert.deepEqual(pressedRanges, [], '自定义区间生效时预设胶囊全部取消高亮');
  pageEl.querySelector('[data-range-custom="clear"]').click();
  const restoredPressed = Array.from(pageEl.querySelectorAll('[data-range]'))
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('data-range'));
  assert.deepEqual(restoredPressed, ['7d'], '清除后回到近 7 天');
  pageEl.querySelector('[data-range="all"]').click();

  // 校验近 7 天柱状图、从左往右热力图、会话明细可点击跳转
  assert.ok(pageEl.querySelector('[data-ag-ci-7d-chart="true"]'));
  assert.equal(pageEl.querySelector('[data-heatmap-direction="ltr"]')?.getAttribute('data-heatmap-direction'), 'ltr');

  // 回归校验：停留在「详细上下文」时点击左栏底部账号胶囊 (#ag-sidebar-account-host) 或侧栏空白处，严禁误关全页
  sidebar.setAttribute('data-testid', 'sidebar');
  const acctHost = doc.createElement('div');
  acctHost.id = 'ag-sidebar-account-host';
  acctHost.setAttribute('data-ag-sidebar-account', 'true');
  const acctInnerBtn = doc.createElement('button');
  acctHost.appendChild(acctInnerBtn);
  sidebar.appendChild(acctHost);
  acctInnerBtn.click();
  assert.equal(pageEl.hidden, false, '点击左下角账号胶囊展开菜单时，详细上下文全页必须保持打开在底层');
  sidebar.click();
  assert.equal(pageEl.hidden, false, '点击侧栏容器自身空白处时，详细上下文全页不得误关');

  const firstSessionRow = pageEl.querySelector('.ag-ci-session-row');
  assert.ok(firstSessionRow);
  firstSessionRow.click();
  assert.deepEqual(openedSessions, ['s-2']);
  assert.equal(pageEl.hidden, true);
  ctrl.destroy();
});

test('3b. 详细上下文交互闭环：工具排行点击过滤会话、热力图日期联动、筛选胶囊可清除、当前会话区块已移除', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    getSessionContextSnapshot: () => ({
      sessionTitle: 'Refactor Context Details View',
      contextUsed: 700000,
      contextBudget: 1000000,
      breakdown: { items: [] },
      contextEvents: []
    }),
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  assert.ok(pageEl && !pageEl.hidden);

  const toolRow = pageEl.querySelector('[data-rank-kind="tools"] [data-rank-name="read_file"]');
  assert.ok(toolRow, '工具排行必须渲染 read_file 行');
  toolRow.click();
  assert.ok(pageEl.querySelector('[data-rank-kind="tools"] [data-rank-name="read_file"][data-selected="true"]'), '点击工具后必须进入选中态');
  assert.equal(pageEl.querySelectorAll('.ag-ci-session-card').length, 1, 'read_file 只应留下 s-1');
  assert.match(pageEl.querySelector('.ag-ci-filter-chip')?.textContent || '', /read_file/);

  const dayCell = pageEl.querySelector('.ag-ci-heat-cell[data-date="2026-11-21"]');
  assert.ok(dayCell, '热力图必须包含 2026-11-21');
  dayCell.click();
  assert.ok(pageEl.querySelector('.ag-ci-heat-cell[data-date="2026-11-21"][data-selected="true"]'), '日期点击后必须锁定');
  assert.equal(pageEl.querySelectorAll('.ag-ci-session-card').length, 1, '工具 + 日期联合筛选后仍只有 s-1');

  const chips = [...pageEl.querySelectorAll('.ag-ci-filter-chip')];
  assert.ok(chips.length >= 2, '应同时显示工具与日期两个筛选胶囊');
  const toolChip = chips.find((c) => String(c.textContent || '').includes('read_file'));
  assert.ok(toolChip, '必须存在工具筛选胶囊');
  toolChip.click();
  assert.ok(!pageEl.querySelector('[data-rank-kind="tools"] [data-rank-name="read_file"][data-selected="true"]'), '清除胶囊后工具筛选必须解除');
  assert.equal(pageEl.querySelectorAll('.ag-ci-session-card').length, 2, '仅剩日期筛选时应保留 2026-11-21 当天的两个会话');

  assert.equal(pageEl.querySelector('.ag-ci-current-session'), null, '详细页必须彻底移除当前会话上下文区块');
});

test('3c. 统计作用域隔离：技能/工具/命令只筛会话，Token 与耗时只跟随项目分布', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  const readStats = () => ({
    kpi: [...pageEl.querySelectorAll('.ag-ci-kpi-val')].map((e) => e.textContent),
    token: pageEl.querySelector('[data-om-ci-card="token-stats"] .ag-ci-spectrum strong')?.textContent,
    timing: pageEl.querySelector('[data-om-ci-card="timing-stats"] .ag-ci-spectrum strong')?.textContent,
    tokenLegend: [...pageEl.querySelectorAll('[data-om-ci-card="token-stats"] .ag-ci-legend-item')].map((e) => e.textContent),
    timingLegend: [...pageEl.querySelectorAll('[data-om-ci-card="timing-stats"] .ag-ci-legend-item')].map((e) => e.textContent)
  });

  const base = readStats();
  pageEl.querySelector('[data-rank-kind="tools"] [data-rank-name="read_file"]').click();
  const afterTool = readStats();
  assert.deepEqual(afterTool, base, '点击工具只筛会话，Token 统计与耗时统计必须保持项目分布作用域');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '1', '点击工具后会话筛选项应生效');
  assert.equal(pageEl.querySelector('.ag-ci-group-chip .ag-ci-group-count')?.textContent, '1', '工具筛选后项目分组“全部”计数必须跟随会话筛选');

  pageEl.querySelector('[data-rank-kind="skills"] [data-rank-name="tdd"]').click();
  assert.deepEqual(readStats(), base, '点击技能同样不得改变 Token 统计与耗时统计');
  pageEl.querySelector('[data-rank-kind="commands"] [data-rank-name="node"]').click();
  assert.deepEqual(readStats(), base, '点击命令同样不得改变 Token 统计与耗时统计');

  const project = pageEl.querySelector('[data-rank-kind="projects"] [data-rank-name]');
  assert.ok(project, '项目分布必须有可点击行');
  project.click();
  const afterProject = readStats();
  assert.notDeepEqual(afterProject, base, '点击项目分布后 Token 统计与耗时统计必须联动');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '1', '项目叠加已有筛选项后会话数仍应正确');
});

test('3d. 项目映射：会话 projectId 映射到宿主项目名，不用工作区文件夹名冒充项目', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);
  for (const [id, label] of [['proj-a', '项目甲'], ['proj-b', '项目乙']]) {
    const section = doc.createElement('div');
    section.setAttribute('data-sidebar-section-drop-id', id);
    const button = doc.createElement('button');
    button.setAttribute('data-project-label', label);
    button.textContent = label;
    section.appendChild(button);
    doc.body.appendChild(section);
  }

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  const projectRows = [...pageEl.querySelectorAll('[data-rank-kind="projects"] .ag-ci-rank-row')]
    .map((row) => row.getAttribute('data-rank-name'));
  assert.deepEqual(projectRows.sort(), ['项目乙', '项目甲'].sort(), '项目排行必须使用宿主项目名');
  assert.equal(projectRows.includes('AntigravityContextMeter'), false, '不得用工作区文件夹名冒充项目');
  assert.equal(projectRows.includes('AntigravityCLI'), false, '不得用工作区文件夹名冒充项目');
  const groupLabels = [...pageEl.querySelectorAll('.ag-ci-group-chip')]
    .map((chip) => chip.getAttribute('data-project-filter'));
  assert.ok(groupLabels.includes('项目甲') && groupLabels.includes('项目乙'), `项目分组胶囊必须使用宿主项目名，实得 ${JSON.stringify(groupLabels)}`);
});

test('3e. 归档筛选改为主题下拉：全部会话 / 仅会话 / 仅已归档 三项真实过滤', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  const openMenu = () => {
    const existing = doc.getElementById('ag-ci-archive-menu');
    if (existing) return existing;
    pageEl.querySelector('[data-archive-filter]')?.click();
    return doc.getElementById('ag-ci-archive-menu');
  };
  const pick = (value) => {
    const menu = openMenu();
    const option = [...(menu?.querySelectorAll('[data-archive-value]') || [])]
      .find((el) => el.getAttribute('data-archive-value') === value);
    option?.click();
  };

  let menu = openMenu();
  assert.ok(menu, '点击归档筛选必须打开主题下拉');
  assert.deepEqual(
    [...menu.querySelectorAll('[data-archive-value]')].map((el) => el.getAttribute('data-archive-value')),
    ['all', 'active', 'archived'],
    '下拉必须提供全部会话 / 仅会话 / 仅已归档三项'
  );
  pick('active');
  assert.equal(
    pageEl.querySelector('[data-archive-filter]')?.textContent.includes('仅会话'),
    true,
    `仅会话选项必须回写到主题下拉，实得 ${pageEl.querySelector('[data-archive-filter]')?.textContent}`
  );
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '1', '仅会话应排除已归档会话');

  pick('archived');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '1', '仅已归档只保留归档会话');
  assert.equal(pageEl.querySelector('[data-archive-filter]')?.textContent.includes('仅已归档'), true);

  pick('all');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '2', '全部会话恢复两条');
});

test('3f. 活跃度日期联动全部统计卡：只展示当天真实调用，项目/工具/技能/命令不写 0', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  const clickDay = (date) => {
    const cell = pageEl.querySelector(`.ag-ci-heat-cell[data-date="${date}"]`);
    assert.ok(cell, `缺少日期单元格 ${date}`);
    cell.click();
  };
  const rowsOf = (kind) => [...pageEl.querySelectorAll(`[data-rank-kind="${kind}"] [data-rank-name]`)]
    .map((el) => el.getAttribute('data-rank-name'));

  clickDay('2026-11-20');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '1', '11-20 只应有 1 个会话');
  assert.deepEqual(rowsOf('projects'), ['AntigravityContextMeter'], '项目分布只保留当天实际使用的项目');
  assert.deepEqual(rowsOf('tools').sort(), ['edit_file', 'read_file'], '工具卡只保留当天调用');
  assert.deepEqual(rowsOf('skills'), ['tdd'], '技能卡只保留当天加载');
  assert.deepEqual(rowsOf('commands'), [], '当天没有命令调用时不显示 0 行');
  assert.ok(pageEl.querySelector('[data-ag-ci-7d-chart="true"]'), '近 7 天用量不随日期选择变化');

  clickDay('2026-11-21');
  assert.equal(pageEl.querySelector('.ag-ci-session-count')?.textContent, '2', '11-21 应恢复当天两个会话');
  assert.deepEqual(rowsOf('projects').sort(), ['AntigravityCLI', 'AntigravityContextMeter'], '11-21 项目只显示当天使用');
  assert.deepEqual(rowsOf('commands'), ['node'], '11-21 显示当天真实命令');
  for (const kind of ['projects', 'tools', 'skills', 'commands']) {
    for (const el of pageEl.querySelectorAll(`[data-rank-kind="${kind}"] [data-rank-name]`)) {
      const value = el.querySelector('.ag-ci-tally-count')?.textContent || '';
      assert.notEqual(String(value).trim(), '0', `${kind} 不得出现 0 值行`);
    }
  }
});

test('3g. 详细页与个人主页互斥：先开主页再开详细页，宿主重排后不得把主页顶到前台', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  win.__agContextMeterViews.openProfileHome({ subtab: 'tokens' });
  assert.ok(doc.getElementById('ag-profile-home-page'), '个人主页应先打开');
  win.__agContextMeterViews.openContextDetails();
  const pageEl = ctrl.getPageEl();
  const profileEl = doc.getElementById('ag-profile-home-page');
  assert.equal(pageEl.hidden, false, '详细页必须处于前台');
  assert.ok(!profileEl || profileEl.hidden === true, '打开详细页时必须撤掉个人主页，不能留在后台');
  win.__agContextMeterViews.closeContextDetails({ viaNativeNav: true });
});

test('4. 个人 Token 用量主页：核心 5 项数据条 + 从左往右热力图三模式切换 + 全量缓存归拢 + 底部极简洞察', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: {
      activeAccount: {
        name: 'Demo',
        email: 'demo@example.com',
        planLabel: 'Google AI Ultra',
        profilePictureUrl: 'https://example.com/avatar.png'
      },
      accounts: []
    }
  });
  ctrl.syncMount('zh-CN');

  // 跨模块全局挂载 API 校验
  assert.equal(typeof win.__agContextMeterViews?.openProfileHome, 'function');
  assert.equal(typeof win.__agContextMeterViews?.closeProfileHome, 'function');
  assert.equal(typeof win.__agContextMeterViews?.openContextDetails, 'function');
  assert.equal(typeof win.__agContextMeterViews?.closeContextDetails, 'function');

  // 通过自定义事件打开个人主页
  win.dispatchEvent({ type: 'ag-open-profile-home', detail: { source: 'sidebar-avatar' } });
  const profileEl = ctrl.getProfilePageEl();
  assert.ok(profileEl && !profileEl.hidden);

  // 顶部右侧仅保留刷新/返回按钮，严禁无关编辑/分享/精选作品
  const topActions = profileEl.querySelectorAll('.ag-ph-topbar button').map((b) => b.getAttribute('data-ag-ph-action'));
  assert.deepEqual(topActions, ['refresh', 'back']);

  // 5 项核心数据胶囊条
  const statVal = (key) => profileEl.querySelector(`[data-stat-key="${key}"] .ag-ph-stat-val`)?.textContent;
  assert.equal(statVal('totalTokens'), '1.25M');
  assert.equal(statVal('peakTokens'), '500.0K');
  assert.equal(statVal('longestTask'), '18.5s');
  assert.equal(statVal('longestStreak'), '4 天');

  // 热力图严格从左往右 + 支持 每天 / 每周 / 累计总量 切换
  const heatCard = profileEl.querySelector('[data-ag-ph-heatmap="true"]');
  assert.equal(heatCard.getAttribute('data-heatmap-direction'), 'ltr');
  assert.equal(heatCard.getAttribute('data-heatmap-mode'), 'daily');
  profileEl.querySelector('[data-heat-mode="weekly"]').click();
  assert.equal(profileEl.querySelector('[data-ag-ph-heatmap="true"]').getAttribute('data-heatmap-mode'), 'weekly');
  assert.ok(profileEl.querySelector('[data-weekly-bars="true"]'));
  profileEl.querySelector('[data-heat-mode="cumulative"]').click();
  assert.equal(profileEl.querySelector('[data-ag-ph-heatmap="true"]').getAttribute('data-heatmap-mode'), 'cumulative');
  assert.ok(profileEl.querySelector('[data-cumulative-bars="true"]'));

  // 全量缓存总览
  const cacheVal = (key) => profileEl.querySelector(`[data-cache-key="${key}"] .ag-ph-cache-val`)?.textContent;
  assert.equal(cacheVal('globalHit'), '72.7%');
  assert.equal(cacheVal('sessionHit'), '78.5%');
  assert.equal(cacheVal('cacheRead'), '800.0K');
  assert.equal(cacheVal('uncachedInput'), '300.0K');
  assert.notEqual(cacheVal('savedUsd'), '$0.00');

  // 底部极简洞察明细（非空真实指标）
  const insightsText = profileEl.querySelector('[data-ag-ph-insights="true"]').textContent;
  assert.match(insightsText, /gemini-3\.5-pro/);
  assert.match(insightsText, /high 50%/);
  assert.match(insightsText, /27/);

  // 互斥：打开详细上下文时自动关闭个人主页
  win.__agContextMeterViews.openContextDetails();
  assert.equal(ctrl.getState().profileVisible, false);
  assert.equal(ctrl.getState().pageVisible, true);
  ctrl.destroy();
});

test('5. 左下角账号胶囊：顶层 Portal z-index 2147483646 防遮挡 + 头像直达个人主页 + 折叠态保切号', () => {
  // 构造支持 ShadowRoot 的轻量 DOM 环境
  const { doc, win } = createMockDom();
  const attachShadowPoly = (node) => {
    node.attachShadow = () => {
      const sr = doc.createElement('shadow-root');
      sr.activeElement = null;
      sr.host = node;
      node.shadowRoot = sr;
      return sr;
    };
    return node;
  };
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = attachShadowPoly(origCreate(tag));
    // 简易解析 buildTriggerMarkup / buildPopoverMarkup 中的关键 id 节点
    let _rawHtml = '';
    Object.defineProperty(el, 'innerHTML', {
      get: () => _rawHtml,
      set: (val) => {
        _rawHtml = String(val || '');
        el.children = [];
        if (_rawHtml.includes('ag-sa-anchor')) {
          const anchor = origCreate('div'); anchor.id = 'ag-sa-anchor';
          const trig = origCreate('button'); trig.id = 'ag-sa-trigger';
          const avBtn = origCreate('button'); avBtn.id = 'ag-sa-avatar-btn';
          const av = origCreate('span'); av.id = 'ag-sa-avatar';
          const avTxt = origCreate('span'); avTxt.id = 'ag-sa-avatar-text';
          const dot = origCreate('span'); dot.id = 'ag-sa-status-dot';
          av.appendChild(avTxt); av.appendChild(dot);
          avBtn.appendChild(av);
          const nm = origCreate('span'); nm.id = 'ag-sa-name';
          const pl = origCreate('span'); pl.id = 'ag-sa-plan';
          const sb = origCreate('span'); sb.id = 'ag-sa-sub';
          trig.appendChild(nm); trig.appendChild(pl); trig.appendChild(sb);
          anchor.appendChild(avBtn);
          anchor.appendChild(trig);
          el.appendChild(anchor);
        } else if (_rawHtml.includes('ag-sa-popover')) {
          const pop = origCreate('div'); pop.id = 'ag-sa-popover'; pop.hidden = true;
          const ttl = origCreate('span'); ttl.id = 'ag-sa-pop-title';
          const cnt = origCreate('span'); cnt.id = 'ag-sa-pop-count';
          const list = origCreate('div'); list.id = 'ag-sa-list';
          const pill = origCreate('div'); pill.id = 'ag-sa-hover-pill';
          list.appendChild(pill);
          const fb = origCreate('div'); fb.id = 'ag-sa-feedback';
          const bProf = origCreate('button'); bProf.id = 'ag-sa-act-profile';
          const bRef = origCreate('button'); bRef.id = 'ag-sa-act-refresh';
          const bAdd = origCreate('button'); bAdd.id = 'ag-sa-act-add';
          const bAcc = origCreate('button'); bAcc.id = 'ag-sa-act-accounts';
          const bSet = origCreate('button'); bSet.id = 'ag-sa-act-settings';
          pop.appendChild(ttl); pop.appendChild(cnt); pop.appendChild(list); pop.appendChild(fb);
          pop.appendChild(bProf); pop.appendChild(bRef); pop.appendChild(bAdd); pop.appendChild(bAcc); pop.appendChild(bSet);
          el.appendChild(pop);
        }
      }
    });
    return el;
  };

  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = doc;
  global.window = win;

  try {
    const sidebarFooter = doc.createElement('div');
    sidebarFooter.getBoundingClientRect = () => ({ left: 0, top: 680, width: 240, height: 48 });
    const nativeSettingsBtn = doc.createElement('button');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    sidebarFooter.appendChild(nativeSettingsBtn);
    doc.body.appendChild(sidebarFooter);

    let profileOpenedCount = 0;
    const profileSources = [];
    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        accounts: [{ accountId: 'a1', email: 'demo@example.com', name: 'Demo', isActive: true }],
        activeAccount: { accountId: 'a1', email: 'demo@example.com', name: 'Demo', isActive: true }
      }),
      onOpenProfileHome: (detail) => { profileOpenedCount += 1; profileSources.push(detail && detail.source); }
    });

    assert.equal(ctrl.start({ watchDom: false }), true);
    const st = ctrl.getStateForTest();
    assert.equal(st.popoverInBodyPortal, true, '上拉菜单必须挂载到 document.body 顶层 Portal');
    assert.equal(st.popoverZIndex, 2147483646);
    assert.ok(st.popoverZIndex > insightsMod.FULLPAGE_Z_INDEX, '账号菜单 z-index 必须严格高于全页视图');

    // 兼容检查：通过原 shadowRoot 仍能查到 ag-sa-popover
    assert.ok(ctrl.getShadowRoot().getElementById('ag-sa-popover'));

    const avatarBtn = ctrl.getShadowRoot().getElementById('ag-sa-avatar-btn');
    const trigBtn = ctrl.getShadowRoot().getElementById('ag-sa-trigger');
    assert.ok(avatarBtn && trigBtn && avatarBtn !== trigBtn, '头像与其余整块必须是两个独立元素');
    assert.ok(!trigBtn.querySelector || !trigBtn.querySelector('#ag-sa-avatar-btn'), '头像按钮不得嵌套在切号按钮里');
    assert.equal(avatarBtn.getAttribute('data-om-profile-entry'), 'sidebar-avatar');
    assert.equal(avatarBtn.getAttribute('aria-haspopup'), null);
    assert.equal(avatarBtn.getAttribute('aria-expanded'), null);
    assert.equal(avatarBtn.classList.contains('is-profile-link'), true);
    avatarBtn.click();
    assert.equal(profileOpenedCount, 1, '单击头像必须直达个人用量页');
    assert.deepEqual(profileSources, ['sidebar-avatar'], '来源标记为 sidebar-avatar，用量页据此默认选中当前账号');
    assert.equal(ctrl.getStateForTest().menuOpen, false, '点击头像时切号菜单必须保持关闭');

    trigBtn.click();
    assert.equal(ctrl.getStateForTest().menuOpen, true);
    assert.equal(avatarBtn.getAttribute('aria-expanded'), null, '展开态头像按钮不应设置 aria-expanded');
    assert.equal(profileOpenedCount, 1, '点击其余整块不得打开用量页');

    avatarBtn.click();
    assert.equal(profileOpenedCount, 2);
    assert.equal(ctrl.getStateForTest().menuOpen, false);

    trigBtn.click();
    const profileActBtn = ctrl.getShadowRoot().getElementById('ag-sa-act-profile');
    assert.ok(profileActBtn, '账号上拉菜单顶部仍提供个人用量主页入口 #ag-sa-act-profile');
    profileActBtn.click();
    assert.equal(profileOpenedCount, 3);
    assert.deepEqual(profileSources, ['sidebar-avatar', 'sidebar-avatar', 'sidebar-menu']);
    assert.equal(ctrl.getStateForTest().menuOpen, false);
    ctrl.closeMenu(false, true);

    sidebarFooter.getBoundingClientRect = () => ({ left: 0, top: 680, width: 56, height: 48 });
    ctrl.render();
    assert.equal(ctrl.getStateForTest().compactMode, true);
    assert.equal(avatarBtn.getAttribute('aria-haspopup'), 'menu');
    assert.equal(avatarBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(avatarBtn.getAttribute('data-om-profile-entry'), null);
    assert.equal(avatarBtn.classList.contains('is-profile-link'), false);
    avatarBtn.click();
    assert.equal(profileOpenedCount, 3, '折叠态点击头像不应劫持切号菜单（用量页计数不变）');
    assert.equal(ctrl.getStateForTest().menuOpen, true, '折叠态点击头像应正常打开快捷切号菜单');
    assert.equal(avatarBtn.getAttribute('aria-expanded'), 'true');
    avatarBtn.click();
    assert.equal(ctrl.getStateForTest().menuOpen, false);
    assert.equal(avatarBtn.getAttribute('aria-expanded'), 'false');

    ctrl.dispose();
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('全页详细上下文「请求明细」：列表、默认带分段请求、切到无分段请求给说明', () => {
  const { doc } = createMockDom();
  const snapshot = {
    sessionCalls: [
      { stepIndex: 1, modelLabel: 'Gemini 4 Argon', inputTokens: 4000, cacheReadTokens: 4000, outputTokens: 400, durationSec: 3.2, totalTokens: 8400 },
      { stepIndex: 2, modelLabel: 'Gemini 4 Neon', inputTokens: 5000, cacheReadTokens: 1000, outputTokens: 500, durationSec: 12.4, totalTokens: 6500 },
      { stepIndex: 3, modelLabel: 'Gemini 4 Neon', inputTokens: 6000, cacheReadTokens: 2000, outputTokens: 700, durationSec: 7.1, totalTokens: 8700 }
    ],
    contextByStep: [
      {
        stepIndex: 1,
        usedTokens: 8000,
        maxTokens: 20000,
        groups: [
          { label: 'Chat Messages', tokens: 5000, children: [{ label: '2: USER_INPUT', tokens: 4000 }] },
          { label: 'Skills', tokens: 3000, children: [] }
        ]
      },
      { stepIndex: 2, usedTokens: 6000, maxTokens: 20000, groups: [] }
    ]
  };
  const box = insightsMod.buildSessionRequestDetail(doc, snapshot, {
    sessionReqTitle: '请求明细',
    sessionReqNoSeg: '该请求未记录分段构成'
  });
  assert.ok(box, '有请求时构建成功');
  assert.equal(box.getAttribute('data-om-ci-session-req'), 'true');

  const list = box.children.find((c) => c.className.includes('ag-ci-sess-req-list'));
  assert.ok(list, '请求列表存在');
  assert.equal(list.children.length, 3, '三个请求各一行');
  assert.equal(list.children[0].getAttribute('data-om-ci-session-req-step'), '3', '最新请求在最上');
  assert.match(list.children[0].textContent, /S3/);
  assert.match(list.children[0].textContent, /7\.1s/, '最新请求耗时格式');
  assert.match(list.children[1].textContent, /12\.4s/, '较早请求耗时格式');

  const detail = box.children.find((c) => c.getAttribute('data-om-ci-session-req-detail') === 'true');
  assert.ok(detail, '明细区存在');
  assert.ok(detail.querySelector('[data-om-ci-session-req-bar]'), '默认选中带官方分段的请求');
  assert.match(detail.textContent, /Chat Messages/);
  assert.match(detail.textContent, /USER_INPUT/);
  assert.match(detail.textContent, /S1/);

  list.children[1].click();
  assert.equal(list.children[1].getAttribute('aria-pressed'), 'true');
  assert.equal(list.children[0].getAttribute('aria-pressed'), 'false');
  assert.ok(detail.querySelector('[data-om-ci-session-req-noseg]'), '切到无分段请求给说明');
  assert.match(detail.textContent, /未记录分段构成/);

  const empty = insightsMod.buildSessionRequestDetail(doc, { sessionCalls: [] }, {});
  assert.equal(empty, null, '无请求时不构建');
  assert.equal(insightsMod.buildSessionRequestDetail(doc, null, {}), null);
});

test('洞察页自定义日期范围：区间过滤日聚合、序列与反向区间交换', () => {
  const dailyMap = {};
  for (const d of ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24']) {
    dailyMap[d] = { total: 100, input: 60, cache: 20, output: 20, steps: 1, sessions: 1 };
  }
  const deps = { tokenData: { dailyMap, rawPayload: {} }, liveState: {}, accountState: {} };
  const ledger = insightsMod.resolveUnifiedLedgerSnapshot(deps, {
    dateRange: 'custom',
    customStart: '2026-11-21',
    customEnd: '2026-11-23',
    todayStr: '2026-11-24',
    source: 'all'
  });
  assert.equal(ledger.dateRange, 'custom');
  assert.deepEqual(Object.keys(ledger.filteredDailyMap).sort(), ['2026-11-21', '2026-11-22', '2026-11-23']);
  assert.equal(ledger.summary.totalTokens, 300);
  assert.equal(ledger.summary.activeDaysCount, 3);
  assert.deepEqual(ledger.dailySeriesRange.map((d) => d.date), ['2026-11-21', '2026-11-22', '2026-11-23']);

  const reversed = insightsMod.resolveUnifiedLedgerSnapshot(deps, {
    dateRange: 'custom',
    customStart: '2026-11-23',
    customEnd: '2026-11-21',
    todayStr: '2026-11-24',
    source: 'all'
  });
  assert.equal(reversed.summary.totalTokens, 300, '起止写反自动交换');
  assert.deepEqual(Object.keys(reversed.filteredDailyMap).sort(), ['2026-11-21', '2026-11-22', '2026-11-23']);

  const preset = insightsMod.resolveUnifiedLedgerSnapshot(deps, { dateRange: '7d', todayStr: '2026-11-24', source: 'all' });
  assert.equal(preset.summary.totalTokens, 500, '预设区间不受自定义值影响');
});

test('个人用量按账号过滤：日统计/总量/费用随账号变化，分来源与无法归属可独立对账，全部 = 各账号之和', () => {
  const day = (total, input, cache, output, steps, costUSD) => ({ total, tokens: total, input, cache, output, steps, calls: steps, sessions: 1, costUSD });
  const A = 'acct_aaaaaaaaaaaaaaaa';
  const B = 'acct_bbbbbbbbbbbbbbbb';
  const dailyByAccount = {
    [A]: { '2026-11-23': day(300, 100, 100, 100, 3, 0.3), '2026-11-24': day(100, 40, 30, 30, 1, 0.1) },
    [B]: { '2026-11-24': day(200, 80, 60, 60, 2, 0.2) },
    unattributed: { '2026-11-22': day(50, 20, 15, 15, 1, 0.05) }
  };
  const dailyByAccountBySource = {
    desktop: { [A]: { '2026-11-23': day(300, 100, 100, 100, 3, 0.3) }, [B]: { '2026-11-24': day(200, 80, 60, 60, 2, 0.2) } },
    cli: { [A]: { '2026-11-24': day(100, 40, 30, 30, 1, 0.1) }, unattributed: { '2026-11-22': day(50, 20, 15, 15, 1, 0.05) } }
  };
  const allDaily = {
    '2026-11-22': { total: 50, input: 20, cache: 15, output: 15, steps: 1 },
    '2026-11-23': { total: 300, input: 100, cache: 100, output: 100, steps: 3 },
    '2026-11-24': { total: 300, input: 120, cache: 90, output: 90, steps: 3 }
  };
  const deps = {
    tokenData: { dailyMap: allDaily, rawPayload: { crossSessionInsights: { dailyByAccount, dailyByAccountBySource } } },
    liveState: {},
    accountState: { accounts: [{ accountScopeKey: A, email: 'a@example.com' }], activeAccount: null }
  };
  const snap = (accountScope, source = 'all') => insightsMod.resolveUnifiedLedgerSnapshot(deps, { dateRange: 'all', todayStr: '2026-11-24', source, accountScope });

  const all = snap('all');
  const a = snap(A);
  const b = snap(B);
  const un = snap('unattributed');
  assert.equal(all.summary.totalTokens, 650);
  assert.equal(a.summary.totalTokens, 400);
  assert.equal(b.summary.totalTokens, 200);
  assert.equal(un.summary.totalTokens, 50);
  assert.equal(a.summary.totalTokens + b.summary.totalTokens + un.summary.totalTokens, all.summary.totalTokens, '各账号之和必须等于全部');
  assert.deepEqual(Object.keys(a.filteredDailyMap).sort(), ['2026-11-23', '2026-11-24']);
  assert.equal(a.accountScopeApplied, A);
  assert.equal(all.accountScopeApplied, 'all');
  assert.ok(a.accountScopeKeys.includes(B) && a.accountScopeKeys.includes('unattributed'), '下拉可列出账本里的全部归属键');

  // 账号 + 来源同时过滤取分来源聚合
  assert.equal(snap(A, 'desktop').summary.totalTokens, 300);
  assert.equal(snap(A, 'cli').summary.totalTokens, 100);
  assert.equal(snap(B, 'cli').summary.totalTokens, 0, '该账号在 CLI 无用量必须为 0，不得回落到全部');
  assert.equal(snap('unattributed', 'cli').summary.totalTokens, 50);

  // 未知账号键不回落到全部
  assert.equal(snap('acct_zzzzzzzzzzzzzzzz').summary.totalTokens, 0);
});

test('个人用量页账号范围：头像直达落在当前账号，其他入口回到全部账号，显式 accountScope 优先，且不沿用上次下拉', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const A = 'acct_aaaaaaaaaaaaaaaa';
  const B = 'acct_bbbbbbbbbbbbbbbb';
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: {
      activeAccount: { name: 'A', email: 'a@example.com', accountScopeKey: A, isActive: true },
      accounts: [
        { name: 'A', email: 'a@example.com', accountScopeKey: A, isActive: true },
        { name: 'B', email: 'b@example.com', accountScopeKey: B }
      ]
    }
  });
  ctrl.syncMount('zh-CN');
  const views = win.__agContextMeterViews;

  assert.equal(views.openProfileHome({ source: 'sidebar-avatar' }).accountScope, A, '头像直达必须落在当前账号');
  views.closeProfileHome?.({ viaNativeNav: true });
  views.closeProfileHome?.({ viaNativeNav: true });
  assert.equal(views.openProfileHome({ source: 'sidebar-menu' }).accountScope, A, '账号菜单里的个人用量入口同样落在当前账号');
  views.closeProfileHome?.({ viaNativeNav: true });
  assert.equal(views.openProfileHome({ source: 'context-details' }).accountScope, 'all', '非头像入口默认全部账号');
  views.closeProfileHome?.({ viaNativeNav: true });
  assert.equal(views.openProfileHome({ source: 'sidebar-avatar', accountScope: B }).accountScope, B, '显式 accountScope 优先');
  views.closeProfileHome?.({ viaNativeNav: true });
  assert.equal(views.openProfileHome({ source: 'context-details' }).accountScope, 'all', '不沿用上一次的账号选择');
});

test('洞察账号范围：会话列表按 accountScopeKeys 过滤（含跨账号会话），无用量账号不被全局 summary 回填', () => {
  const A = 'acct_aaaaaaaaaaaaaaaa';
  const B = 'acct_bbbbbbbbbbbbbbbb';
  const day = (total) => ({ total, tokens: total, input: total, cache: 0, output: 0, steps: 1, calls: 1, sessions: 1, costUSD: 0 });
  const deps = {
    tokenData: {
      dailyMap: { '2026-11-24': { total: 900, input: 900, cache: 0, output: 0, steps: 3 } },
      summary: { grandTotalTokens: 900 },
      rawPayload: {
        crossSessionInsights: {
          dailyByAccount: { [A]: { '2026-11-24': day(600) }, [B]: { '2026-11-24': day(300) }, acct_cccccccccccccccc: {} },
          sessionArchives: [
            { sessionId: 's-a', cascadeId: 's-a', title: 'only A', date: '2026-11-24', totalTokens: 400, accountScopeKeys: [A] },
            { sessionId: 's-b', cascadeId: 's-b', title: 'only B', date: '2026-11-24', totalTokens: 300, accountScopeKeys: [B] },
            { sessionId: 's-ab', cascadeId: 's-ab', title: 'A and B', date: '2026-11-24', totalTokens: 200, accountScopeKeys: [A, B] }
          ]
        }
      }
    },
    liveState: {},
    accountState: { accounts: [], activeAccount: null }
  };
  const snap = (accountScope) => insightsMod.resolveUnifiedLedgerSnapshot(deps, { dateRange: 'all', todayStr: '2026-11-24', source: 'all', accountScope, includeArchived: true });
  const ids = (l) => l.sessions.map((s) => s.sessionId).sort();
  assert.deepEqual(ids(snap('all')), ['s-a', 's-ab', 's-b']);
  assert.deepEqual(ids(snap(A)), ['s-a', 's-ab']);
  assert.deepEqual(ids(snap(B)), ['s-ab', 's-b']);
  assert.equal(snap(A).summary.totalTokens, 600);
  assert.equal(snap('acct_cccccccccccccccc').summary.totalTokens, 0, '零用量账号必须为 0，不得回填全局 summary 的 900');
});

test('顶栏胶囊在个人用量页与详细上下文页都隐藏（同一条规则覆盖两张全页，且禁止使用 body:has 引发全页样式失效）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/insights-and-views.js'), 'utf8');
  assert.match(src, /html\[data-om-fullpage-active="true"\] #ag-om-main-capsule-host \{ display: none !important; \}/, '两张全页打开时都必须通过 html[data-om-fullpage-active="true"] 隐藏会话顶栏胶囊 #ag-om-main-capsule-host');
  assert.doesNotMatch(src, /body:has\(/, '禁止在主文档样式表中使用 body:has(...)，防止触发整页样式失效');
  assert.match(src, /function syncFullpageActiveAttr\(\)[\s\S]{0,240}pageCtrl\.getState\(\)\.active \|\| profileActive/, 'syncFullpageActiveAttr 必须同时覆盖详细上下文页与个人用量页');
});

test('Token 活动热力图点击常驻、数据刷新保留并更新数字、再点收起、悬停不触发展开', () => {
  const vm = require('node:vm');
  const fullHmSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/heatmap.js'), 'utf8');
  const hmSrc = fullHmSrc.slice(fullHmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const { doc, win } = createMockDom();
  const origCreate = doc.createElement.bind(doc);
  const patchEl = (el) => {
    if (!el.replaceChildren) {
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) {
          if (n && n._isFrag) {
            for (const ch of n.children.slice()) el.appendChild(ch);
          } else if (n) {
            el.appendChild(n);
          }
        }
      };
    }
    if (!el.ownerDocument) el.ownerDocument = doc;
    return el;
  };
  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createDocumentFragment = () => {
    const frag = patchEl(origCreate('fragment'));
    frag._isFrag = true;
    return frag;
  };
  const sb = { window: win, document: doc, console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
  vm.createContext(sb);
  vm.runInContext(hmSrc, sb);

  const renderFn = win.renderProfileHeatmapInto;
  assert.equal(typeof renderFn, 'function');

  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const makeData = (day19Total) => ({
    firstUseDate: '2026-11-18',
    todayStr: '2026-11-20',
    dailyMap: {
      '2026-11-18': { total: 1000, input: 600, cache: 300, output: 100, costUSD: 0.1 },
      '2026-11-19': { total: day19Total, input: Math.round(day19Total * 0.2), cache: Math.round(day19Total * 0.7), output: Math.round(day19Total * 0.1), costUSD: 1.25 },
      '2026-11-20': { total: 5000, input: 2000, cache: 2500, output: 500, costUSD: 0.5 }
    }
  });

  const ctrl = renderFn(mount, makeData(20000), { lang: 'zh-CN', firstUseDate: '2026-11-18', todayStr: '2026-11-20' });
  const fire = (node, type, ev = {}) => {
    for (const fn of (node?._listeners?.get(type) || [])) fn({ type, target: node, ...ev });
  };

  // 1. 底部三语文案校验
  const hoverBar = mount.querySelector('[data-om-hm-hover-bar="true"]');
  assert.equal(hoverBar.textContent, '点击格子查看当日明细，再点一次收起');

  // 2. 悬停只更新提示文字，不能打开明细
  const grid = mount.querySelector('[data-om-hm-grid="true"]');
  const cell19 = mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-19"]');
  assert.ok(cell19);
  fire(grid, 'mouseover', { target: cell19 });
  assert.equal(mount.querySelector('[data-om-hm-day-detail="true"]'), null, '悬停不能打开明细');
  assert.ok(hoverBar.textContent.includes('2026-11-19'), '悬停应更新底部提示文字');
  fire(grid, 'mouseleave');
  assert.equal(mount.querySelector('[data-om-hm-day-detail="true"]'), null, '悬停移开不能改变明细状态');

  // 3. 单击展开明细，鼠标移开依然常驻
  cell19.click();
  assert.equal(ctrl.getSelectedDate(), '2026-11-19');
  assert.equal(cell19.getAttribute('data-selected'), 'true');
  assert.ok(mount.querySelector('[data-om-hm-day-detail="true"]'), '单击应展开当日明细');
  fire(grid, 'mouseleave');
  assert.equal(ctrl.getSelectedDate(), '2026-11-19', '鼠标移开不得清空选中状态');
  assert.ok(mount.querySelector('[data-om-hm-day-detail="true"]'), '鼠标移开明细必须常驻');

  // 4. 数据刷新后保留选中状态并更新明细数字
  ctrl.update(makeData(55000));
  assert.equal(ctrl.getSelectedDate(), '2026-11-19', '数据刷新后必须保留选中日期');
  const detailAfterUpdate = mount.querySelector('[data-om-hm-day-detail="true"]');
  assert.ok(detailAfterUpdate, '数据刷新后明细必须继续展开');
  assert.ok(detailAfterUpdate.textContent.includes('55.0k'), '数据刷新后明细数字必须同步更新');

  // 5. 单击另一格直接切换
  const cell20 = mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-20"]');
  cell20.click();
  assert.equal(ctrl.getSelectedDate(), '2026-11-20');
  assert.equal(mount.querySelector('[data-om-hm-day-detail="true"]').getAttribute('data-selected-date'), '2026-11-20');

  // 6. 再次单击同一格收起
  cell20.click();
  assert.equal(ctrl.getSelectedDate(), null);
  assert.equal(mount.querySelector('[data-om-hm-day-detail="true"]'), null, '再点同一格应收起明细');

  // 7. 英文与繁体文案同步
  ctrl.setLang('en');
  assert.equal(mount.querySelector('[data-om-hm-hover-bar="true"]').textContent, 'Click a cell to see that day, click again to close');
  ctrl.setLang('zh-TW');
  assert.equal(mount.querySelector('[data-om-hm-hover-bar="true"]').textContent, '點擊格子查看當日明細，再點一次收起');
  ctrl.destroy();
});

test('个人详情页点击左侧非 button 会话项与当前会话项均立刻退出详情页', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const topNav = doc.createElement('div');
  topNav.setAttribute('data-testid', 'sidebar-top-nav');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = '自定义扩展';
  topNav.appendChild(btnPlugins);
  sidebar.appendChild(topNav);

  const projSec = doc.createElement('div');
  projSec.setAttribute('data-sidebar-section-drop-id', 'proj-1');
  const curSess = doc.createElement('div');
  curSess.className = 'left-nav-item active cursor-pointer';
  curSess.setAttribute('data-session-id', 'sess-current');
  curSess.textContent = '当前会话';
  const otherSess = doc.createElement('div');
  otherSess.className = 'left-nav-item cursor-pointer';
  otherSess.setAttribute('data-session-id', 'sess-other');
  otherSess.textContent = '另一个会话';
  projSec.appendChild(curSess);
  projSec.appendChild(otherSess);
  sidebar.appendChild(projSec);

  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  let hostClickedSid = null;
  curSess.addEventListener('click', () => { hostClickedSid = 'sess-current'; });
  otherSess.addEventListener('click', () => { hostClickedSid = 'sess-other'; });

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');

  // 1. 打开个人详情页 -> 点击左侧「当前会话」div，立即退出详情页且不阻断宿主事件
  win.__agContextMeterViews.openProfileHome({ source: 'sidebar-avatar' });
  assert.equal(ctrl.getState().profileActive, true);
  curSess.click();
  assert.equal(ctrl.getState().profileActive, false, '点击左侧当前会话必须退出个人详情页');
  assert.equal(hostClickedSid, 'sess-current', '宿主原生会话点击处理不得被拦截');

  // 2. 再次打开个人详情页 -> 点击左侧「另一个会话」div，立即退出详情页且宿主能打开该会话
  win.__agContextMeterViews.openProfileHome({ source: 'sidebar-avatar' });
  assert.equal(ctrl.getState().profileActive, true);
  otherSess.click();
  assert.equal(ctrl.getState().profileActive, false, '点击左侧任意会话必须退出个人详情页');
  assert.equal(hostClickedSid, 'sess-other', '宿主原生会话点击处理不得被拦截');
});

test('公共主内容区定位 computeMainContentRect：2.37.0 .agy-sheet 严格在标题栏下沿与侧栏右侧，收起侧栏自动避让左上浮动按钮', () => {
  const { doc, win } = createMockDom();
  win.innerWidth = 1400;
  win.innerHeight = 900;

  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  const titleRow = doc.createElement('div');
  titleRow.className = 'shrink-0 flex';
  const titleMenu = doc.createElement('div');
  titleMenu.setAttribute('data-testid', 'title-menu-bar');
  titleMenu.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1400, bottom: 30, width: 1400, height: 30 });
  titleRow.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1400, bottom: 30, width: 1400, height: 30 });
  titleRow.appendChild(titleMenu);

  const insetShell = doc.createElement('div');
  insetShell.className = 'agy-inset-shell';
  const split = doc.createElement('div');
  split.setAttribute('data-testid', 'sidebar-split');
  const sidebar = doc.createElement('aside');
  sidebar.getBoundingClientRect = () => ({ left: 0, top: 30, right: 256, bottom: 900, width: 256, height: 870 });
  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  let sheetLeft = 257;
  sheet.getBoundingClientRect = () => ({ left: sheetLeft, top: 30, right: 1400, bottom: 900, width: 1400 - sheetLeft, height: 870 });

  const leftFloat = doc.createElement('div');
  leftFloat.className = 'absolute left-0 top-0';
  leftFloat.getBoundingClientRect = () => ({ left: 0, top: 30, right: 174, bottom: 70, width: 174, height: 40 });
  const toggleBtn = doc.createElement('button');
  toggleBtn.setAttribute('data-testid', 'sidebar-toggle');
  leftFloat.appendChild(toggleBtn);

  split.appendChild(sidebar);
  split.appendChild(sheet);
  insetShell.appendChild(split);
  insetShell.appendChild(leftFloat);
  shell.appendChild(titleRow);
  shell.appendChild(insetShell);
  doc.body.appendChild(shell);

  // 1) 侧边栏展开
  const rExpanded = insightsMod.computeMainContentRect(doc, win, sidebar);
  assert.equal(rExpanded.source, 'agy-sheet');
  assert.equal(rExpanded.left, 257);
  assert.equal(rExpanded.top, 30);
  assert.equal(rExpanded.width, 1143);
  assert.equal(rExpanded.height, 870);
  assert.equal(rExpanded.titleBarBottom, 30);
  assert.equal(rExpanded.sidebarCollapsed, false);
  assert.equal(rExpanded.floatInsetTop, 0);

  // 2) 侧边栏拖动变窄到 200px
  sheetLeft = 201;
  const rResized = insightsMod.computeMainContentRect(doc, win, sidebar);
  assert.equal(rResized.left, 201);
  assert.equal(rResized.top, 30);
  assert.equal(rResized.width, 1199);

  // 3) 侧边栏收起 -> 铺满主内容区但 top 仍为 30（不盖标题栏），并识别 40px 顶部原生浮动条避让
  sheetLeft = 0;
  const rCollapsed = insightsMod.computeMainContentRect(doc, win, sidebar);
  assert.equal(rCollapsed.left, 0);
  assert.equal(rCollapsed.top, 30);
  assert.equal(rCollapsed.width, 1400);
  assert.equal(rCollapsed.height, 870);
  assert.equal(rCollapsed.sidebarCollapsed, true);
  assert.equal(rCollapsed.hasNativeSidebarToggle, true);
  assert.equal(rCollapsed.floatInsetTop, 40);
});

test('侧边栏详细上下文按钮不固化静态主题 RGB 内联变量，切浅色后保持清晰选中态', () => {
  const { doc, win } = createMockDom();
  doc.body.className = 'theme-standalone theme-light';
  const sidebar = doc.createElement('aside');
  const newChat = doc.createElement('a');
  newChat.setAttribute('data-testid', 'new-conversation-button');
  newChat.className = 'agy-button bg-card border border-border text-foreground';
  newChat.textContent = '新建会话';
  const customBtn = doc.createElement('button');
  customBtn.setAttribute('data-testid', 'plugins-button');
  customBtn.className = 'agy-button text-secondary-foreground';
  customBtn.textContent = '自定义扩展';
  sidebar.appendChild(newChat);
  sidebar.appendChild(customBtn);
  doc.body.appendChild(sidebar);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  assert.equal(ctrl.syncMount('zh-CN'), true);
  const btn = ctrl.getButtonEl();
  assert.ok(btn);
  // 模拟曾从深色主题残留的静态选中变量，调用 syncMount 后应被清除，主题属性为 light 且解析出的选中前景色为深色
  btn.style.setProperty('--ag-si-active-color', 'rgb(250, 250, 250)');
  btn.style.setProperty('--ag-si-active-bg', 'rgba(255, 255, 255, 0.08)');
  ctrl.syncMount('zh-CN');
  assert.equal(btn.style.getPropertyValue('--ag-si-active-color') || '', '');
  assert.equal(btn.style.getPropertyValue('--ag-si-active-bg') || '', '');
  assert.equal(btn.getAttribute('data-ag-si-theme'), 'light');
  assert.equal(btn.style.getPropertyValue('--ag-si-resolved-active-color'), '#0a0a0c');
  assert.ok(!/\bbg-card\b/.test(btn.className), '不应继承新建会话的白底卡片类名');
});

test('个人主页 Token 活动五档视图恢复：同一账本与 v0.9.3/meter-core 数值严格一致，覆盖切档、导航、浅深主题、色阶、零用量与短历史', () => {
  const vm = require('node:vm');
  const core = require('../lib/meter-core');
  const hmFull = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const hmStart = hmFull.indexOf('const OM_PROFILE_HM_STYLE_ID');
  assert.ok(hmStart > 0);
  const hmSrc = hmFull.slice(hmStart);

  const { doc, win } = createMockDom();
  const origCreate = doc.createElement.bind(doc);
  const patchEl = (el) => {
    const extraListeners = new Map();
    const origAdd = el.addEventListener.bind(el);
    el.addEventListener = (type, fn, cap) => {
      if (!extraListeners.has(type)) extraListeners.set(type, new Set());
      extraListeners.get(type).add(fn);
      return origAdd(type, fn, cap);
    };
    el.dispatchEvent = (ev) => {
      const set = extraListeners.get(ev?.type);
      if (!set) return false;
      for (const fn of [...set]) fn(ev);
      return true;
    };
    const origAppend = el.appendChild.bind(el);
    el.appendChild = (n) => {
      if (n && n._isFrag) {
        const moved = n.children.slice();
        n.children = [];
        for (const ch of moved) origAppend(ch);
        return n;
      }
      return origAppend(n);
    };
    el.replaceChildren = (...nodes) => {
      el.children = [];
      for (const n of nodes) {
        if (n && n._isFrag) {
          const moved = n.children.slice();
          n.children = [];
          for (const ch of moved) origAppend(ch);
        } else if (n) origAppend(n);
      }
    };
    el.getRootNode = () => doc;
    el.getBoundingClientRect = () => ({ width: 720, height: 120, top: 0, left: 0, right: 720, bottom: 120 });
    return el;
  };
  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createElementNS = (_ns, tag) => patchEl(origCreate(tag));
  doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] });
  doc.createDocumentFragment = () => {
    const frag = patchEl(origCreate('fragment'));
    frag._isFrag = true;
    return frag;
  };
  const lsStore = new Map();
  const sb = {
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    }
  };
  vm.createContext(sb);
  vm.runInContext(hmSrc, sb);

  const renderFn = win.renderProfileHeatmapInto;
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const ledger = {
    firstUseDate: '2026-11-10',
    todayStr: '2026-12-03',
    dailyMap: {
      '2026-11-10': { total: 4200000, input: 1000000, cache: 2800000, output: 400000, costUSD: 2.1 },
      '2026-11-12': { total: 18500000, input: 3000000, cache: 14000000, output: 1500000, costUSD: 8.5 },
      '2026-11-15': { total: 65000000, input: 12000000, cache: 48000000, output: 5000000, costUSD: 28.4 },
      '2026-11-28': { total: 12300000, input: 2300000, cache: 9000000, output: 1000000, costUSD: 5.2 },
      '2026-12-03': { total: 9800000, input: 1800000, cache: 7200000, output: 800000, costUSD: 4.1 }
    }
  };
  const expectedCum = core.computeCumulativeStripSummary(ledger.dailyMap, '2026-11-10', '2026-12-03');
  const expectedWeek0 = 4200000 + 18500000 + 65000000; // 2026-11-10..2026-11-16 共 7 天

  const ctrl = renderFn(mount, ledger, { lang: 'zh-CN', theme: 'light', firstUseDate: '2026-11-10', todayStr: '2026-12-03' });

  // 1. 每天视图：默认恢复原版左起「经典热力图」(52×7=364 格)，同时保留「近19周热力+柱图」(19×7=133 格，已彻底移除 51 周全景切换) 与「近四月日历」
  assert.equal(mount.querySelector('[data-om-profile-heatmap="true"]').getAttribute('data-theme'), 'light');
  assert.ok(mount.querySelector('[data-om-v-daily-classic="true"]'), '每天默认必须恢复为原版经典热力图');
  assert.equal(mount.querySelectorAll('[data-om-hm-cell="true"]').length, 364);
  const c15Classic = mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-15"]');
  assert.equal(c15Classic.getAttribute('data-tokens'), '65000000');
  assert.equal(c15Classic.getAttribute('data-level'), '4');

  mount.querySelector('[data-om-v-subview="daily_1"]').click();
  assert.equal(mount.querySelectorAll('[data-om-hm-cell="true"]').length, 133);
  assert.equal(mount.querySelector('[data-om-v-daily-mode="full"]'), null, '已移除 51 周全景切换按钮');
  assert.equal(mount.querySelector('[data-om-v-daily-mode="compact"]'), null, '已移除 19/51 周二级切换按钮');
  const c15 = mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-15"]');
  assert.equal(c15.getAttribute('data-tokens'), '65000000');
  assert.equal(c15.getAttribute('data-level'), '4');

  // 1b. 校验所有周期子样式按钮名称均通俗直观，不再包含「光谱 / 三联舱 / 天平 / Bento / 帕累托」等晦涩命名
  const allSubbarText = [];
  for (const r of ['day', 'week', 'year', 'all']) {
    ctrl.setRange(r);
    const bar = mount.querySelector('[data-om-v-subbar="true"]');
    if (bar) allSubbarText.push(bar.textContent || '');
  }
  const mergedSubbarText = allSubbarText.join(' | ');
  assert.equal(/光谱|三联舱|天平|Bento|帕累托|分仓|跑道/.test(mergedSubbarText), false, `子样式栏不得残留生涩词: ${mergedSubbarText}`);
  ctrl.setRange('day');
  ctrl.setSubview('day', 'daily_classic');

  // 2. 每周视图：默认子样式「周横向进度榜」倒序最近 10 周 + 点击展开 7 日明细 + 汇总栏总量精确一致
  ctrl.setRange('week');
  const weekRows = mount.querySelectorAll('[data-om-hm-week-bar="true"]');
  assert.equal(weekRows.length, 10);
  const weekWithNov15 = weekRows.find(r => r.getAttribute('data-week-start') === '2026-11-09');
  assert.ok(weekWithNov15, '应包含 2026-11-09 所在自然周');
  assert.equal(weekWithNov15.getAttribute('data-tokens'), String(expectedWeek0));
  assert.equal(mount.querySelector('[data-om-hm-summary="true"]').getAttribute('data-summary-tokens'), String(expectedCum.intervalTotal));
  weekWithNov15.click();
  assert.ok(mount.querySelector('[data-om-hm-week-detail="true"]'), '点击周行应展开该周 7 日明细');

  // 3. 每月视图：12 月脉冲波形 31 天交互节点 + 上月导航切到 11 月 30 天交互节点 + 不显示新子样式栏
  ctrl.setRange('month');
  assert.equal(mount.querySelector('[data-om-v-subbar="true"]'), null, '每月周期应保持原有月度组件，不显示子样式栏');
  assert.equal(mount.querySelectorAll('[data-om-hm-month-day]').length, 31);
  mount.querySelector('[data-om-hm-nav="prev"]').click();
  assert.equal(mount.querySelectorAll('[data-om-hm-month-day]').length, 30);

  // 4. 今年视图：默认光谱天平 + 活跃季度三联舱（Q4 三个月数值精确）+ 四季度 Bento 预测（覆盖全部 12 个月）
  ctrl.setRange('year');
  const trioMonths = mount.querySelectorAll('[data-om-hm-year-month]');
  assert.equal(trioMonths.length, 3);
  const novCard = trioMonths.find(x => x.getAttribute('data-om-hm-year-month') === '2026-11');
  const decCard = trioMonths.find(x => x.getAttribute('data-om-hm-year-month') === '2026-12');
  assert.equal(novCard.getAttribute('data-tokens'), String(4200000 + 18500000 + 65000000 + 12300000));
  assert.equal(decCard.getAttribute('data-tokens'), '9800000');
  mount.querySelector('[data-om-v-subview="yearly_2"]').click();
  assert.equal(mount.querySelectorAll('[data-om-hm-year-month]').length, 12);

  // 5. 累计总量视图：对数贡献光谱与 meter-core 完全一致 + 4 套子样式切换与持久化校验
  ctrl.setRange('all');
  const cumRoot = mount.querySelector('[data-om-hm-cum="true"]');
  assert.ok(cumRoot);
  assert.equal(cumRoot.getAttribute('data-interval-total'), String(expectedCum.intervalTotal));
  const ruler = mount.querySelector('[data-om-hm-cum-ruler="true"]');
  assert.equal(ruler.getAttribute('data-ruler-status'), expectedCum.ruler.status);
  assert.ok(mount.querySelectorAll('[data-om-hm-cum-seg="true"]').length === 5);
  assert.ok(mount.querySelector('[data-om-v-cum-today="true"]'), 'cum_1 应包含定位到今天按钮');
  assert.ok(mount.querySelector('[data-om-v-cum-peak="true"]'), 'cum_1 应包含重置峰值按钮');

  // 5b. 切换其余 9 套子样式并验证 localStorage ('token_activity_subview_v1') 持久化 + 四档强度分仓总量严格守恒
  mount.querySelector('[data-om-v-subview="cum_2"]').click();
  assert.ok(mount.querySelector('[data-om-v-cum-milestones="true"]'));
  assert.equal(mount.querySelectorAll('[data-milestone-stage]').length, 5);

  mount.querySelector('[data-om-v-subview="cum_3"]').click();
  assert.ok(mount.querySelector('[data-om-v-cum-slicer="true"]'));
  assert.ok(mount.querySelector('[data-om-v-water-track="true"]'));
  mount.querySelector('[data-om-v-slice-dim="cache"]').click();
  assert.equal(ctrl.getState().cumSliceDim, 'cache');
  mount.querySelector('[data-om-v-slice-dim="month"]').click();
  mount.querySelector('[data-om-v-slice-dim="week"]').click();

  mount.querySelector('[data-om-v-subview="cum_4"]').click();
  assert.ok(mount.querySelector('[data-om-v-cum-buckets="true"]'));
  const bucketEls = mount.querySelectorAll('[data-om-v-bucket]');
  assert.equal(bucketEls.length, 4);
  const sumBucketTok = bucketEls.reduce((s, b) => s + Number(b.getAttribute('data-bucket-tokens') || 0), 0);
  const sumBucketDays = bucketEls.reduce((s, b) => s + Number(b.getAttribute('data-bucket-days') || 0), 0);
  assert.equal(sumBucketTok, expectedCum.intervalTotal, '四档强度分仓 Token 之和必须严格等于区间总计');
  assert.equal(sumBucketDays, expectedCum.totalDays, '四档强度分仓天数之和必须严格等于区间总天数');

  // 切回每天 -> 四月日历 Bento & 每周 -> 权重光谱+16周跑道，核验 localStorage 持久化
  ctrl.setRange('day');
  mount.querySelector('[data-om-v-subview="daily_2"]').click();
  assert.ok(mount.querySelector('[data-om-v-daily-bento="true"]'));
  ctrl.setRange('week');
  mount.querySelector('[data-om-v-subview="weekly_2"]').click();
  assert.ok(mount.querySelector('[data-om-v-weekly-runway="true"]'));
  const savedSub = JSON.parse(lsStore.get('token_activity_subview_v1') || '{}');
  assert.deepEqual(savedSub, { day: 'daily_2', week: 'weekly_2', year: 'yearly_2', all: 'cum_4' });

  // 切回 cum_1 测试零用量空态 + 深色默认未使用格 #1f1f24
  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_1');
  // 6. 5 档色阶自定义持久化保留
  const custom = ['#111111', '#222222', '#333333', '#444444', '#555555'];
  ctrl.setCustomLevels(custom);
  assert.deepEqual(ctrl.getCustomLevels(), custom);
  ctrl.setCustomLevels(null);

  // 7. 零用量与短历史 (< 7 天) 边界不崩溃，且深色未自定义时未使用格默认校准为 #1f1f24
  ctrl.update({ firstUseDate: '2026-12-01', todayStr: '2026-12-03', dailyMap: {} }, { firstUseDate: '2026-12-01', todayStr: '2026-12-03', range: 'all', theme: 'dark' });
  assert.ok(mount.querySelector('[data-om-hm-cum-empty="true"]'), '零用量应渲染空态');
  const wrapDark = mount.querySelector('[data-om-profile-heatmap="true"]');
  assert.equal(wrapDark.getAttribute('data-theme'), 'dark');
  assert.equal(wrapDark.style.getPropertyValue('--unused-cell'), '#1f1f24');
  assert.equal(wrapDark.style.getPropertyValue('--unused-border'), 'rgba(255, 255, 255, 0.038)');
  ctrl.destroy();
});

test('个人主页热力图 v0.9.3 调色器：五套预设、逐档自定义、图例同色、两端插值与恢复预设', () => {
  const vm = require('node:vm');
  const core = require('../lib/meter-core');
  const hmFull = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const hmSrc = hmFull.slice(hmFull.indexOf('const OM_PROFILE_HM_STYLE_ID'));

  const { doc, win } = createMockDom();
  const origCreate = doc.createElement.bind(doc);
  const patchEl = (el) => {
    const extraListeners = new Map();
    const origAdd = el.addEventListener.bind(el);
    el.addEventListener = (type, fn, cap) => {
      if (!extraListeners.has(type)) extraListeners.set(type, new Set());
      extraListeners.get(type).add(fn);
      return origAdd(type, fn, cap);
    };
    el.dispatchEvent = (ev) => {
      const set = extraListeners.get(ev?.type);
      if (!set) return false;
      for (const fn of [...set]) fn(ev);
      return true;
    };
    const origAppend = el.appendChild.bind(el);
    el.appendChild = (n) => {
      if (n && n._isFrag) {
        const moved = n.children.slice();
        n.children = [];
        for (const ch of moved) origAppend(ch);
        return n;
      }
      return origAppend(n);
    };
    el.replaceChildren = (...nodes) => {
      el.children = [];
      for (const n of nodes) {
        if (n && n._isFrag) {
          const moved = n.children.slice();
          n.children = [];
          for (const ch of moved) origAppend(ch);
        } else if (n) origAppend(n);
      }
    };
    el.getRootNode = () => doc;
    el.getBoundingClientRect = () => ({ width: 720, height: 120, top: 0, left: 0, right: 720, bottom: 120 });
    return el;
  };
  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createElementNS = (_ns, tag) => patchEl(origCreate(tag));
  doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] });
  doc.createDocumentFragment = () => {
    const frag = patchEl(origCreate('fragment'));
    frag._isFrag = true;
    return frag;
  };
  const lsStore = new Map();
  const sb = {
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    }
  };
  vm.createContext(sb);
  vm.runInContext(hmSrc, sb);

  const mount = doc.createElement('div');
  doc.body.appendChild(mount);
  const ledger = {
    firstUseDate: '2026-11-10',
    todayStr: '2026-12-03',
    dailyMap: {
      '2026-11-10': { total: 1200000 },
      '2026-11-12': { total: 8000000 },
      '2026-11-14': { total: 30000000 },
      '2026-11-15': { total: 90000000 }
    }
  };
  const ctrl = win.renderProfileHeatmapInto(mount, ledger, { lang: 'zh-CN', theme: 'light', firstUseDate: '2026-11-10', todayStr: '2026-12-03' });
  const wrap = mount.querySelector('[data-om-profile-heatmap="true"]');

  // 展开 v0.9.3 调色抽屉：五套预设齐全
  mount.querySelector('[data-om-hm-palette-toggle="true"]').click();
  const presets = mount.querySelectorAll('[data-om-hm-preset]');
  assert.deepEqual(presets.map(p => p.getAttribute('data-om-hm-preset')), ['purple', 'yellow', 'green', 'blue', 'red']);

  // 切到紫色预设 -> 验证真紫色（非蓝）且图例与热力格同源变量一致
  mount.querySelector('[data-om-hm-preset="purple"]').click();
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-4'), '#6b21a8');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').style.background, '#6b21a8');
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-15"]').getAttribute('data-heat-color'), '#6b21a8');

  // 切到蓝色预设再单改 4 档（heatLvl3）-> 图例、编辑器色块、对应档热力格同色
  mount.querySelector('[data-om-hm-preset="blue"]').click();
  const inp3 = mount.querySelector('[data-om-hm-input="heatLvl3"]');
  inp3.value = '#ff2d55';
  inp3.dispatchEvent({ type: 'input', target: inp3 });
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-3'), '#ff2d55');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="3"]').style.background, '#ff2d55');
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-14"]').getAttribute('data-heat-color'), '#ff2d55');

  // 点击恢复 5 档预设 -> 回到蓝色浅色预设
  mount.querySelector('[data-om-hm-reset-lvls="true"]').click();
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-3'), '#2563eb');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="3"]').style.background, '#2563eb');

  // 两端自动插值
  const inpLow = mount.querySelector('[data-om-hm-input="heatLow"]');
  const inpHigh = mount.querySelector('[data-om-hm-input="heatHigh"]');
  inpLow.value = '#000000';
  inpLow.dispatchEvent({ type: 'input', target: inpLow });
  inpHigh.value = '#ffffff';
  inpHigh.dispatchEvent({ type: 'input', target: inpHigh });
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-0'), '#000000');
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-2'), '#808080');
  assert.equal(wrap.style.getPropertyValue('--om-hm-lvl-4'), '#ffffff');

  ctrl.destroy();
});

test('侧栏挂载回退至 before-projects 时不插入项目水平标题行内部，且自定义扩展出现后自动归位', () => {
  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const navList = doc.createElement('div');
  const newChat = doc.createElement('a');
  newChat.setAttribute('data-testid', 'new-conversation-button');
  newChat.textContent = '新建会话';
  navList.appendChild(newChat);

  const projectsHeaderRow = doc.createElement('div');
  projectsHeaderRow.className = 'flex items-center justify-between';
  const projectsTitle = doc.createElement('button');
  projectsTitle.textContent = '项目列表';
  const filterBtn = doc.createElement('button');
  filterBtn.textContent = '筛选';
  projectsHeaderRow.appendChild(projectsTitle);
  projectsHeaderRow.appendChild(filterBtn);

  sidebar.appendChild(navList);
  sidebar.appendChild(projectsHeaderRow);
  doc.body.appendChild(sidebar);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: buildSampleTokenData(),
    liveState: { latest: { cacheHitPct: 78.5 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });

  // 1) 自定义扩展尚未出现时回退至 before-projects：应插在 sidebar 内 projectsHeaderRow 之前，绝不插进 projectsHeaderRow 内部
  assert.equal(ctrl.syncMount('zh-CN'), true);
  const btn = ctrl.getButtonEl();
  assert.ok(btn);
  assert.equal(projectsHeaderRow.contains(btn), false, '不得插进项目水平标题行内部');
  assert.equal(btn.parentElement, sidebar, '应作为独立行挂在侧栏父容器内');
  assert.equal(btn.nextSibling, projectsHeaderRow, '应紧贴在项目标题行上方');
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 1, '回退态全程仅存在一个入口');

  // 2) 后续自定义扩展按钮挂载后再次 syncMount：应自动迁移到自定义扩展下方
  const customBtn = doc.createElement('button');
  customBtn.setAttribute('data-testid', 'plugins-button');
  customBtn.textContent = '自定义扩展';
  navList.appendChild(customBtn);
  assert.equal(ctrl.syncMount('zh-CN'), true);
  assert.equal(btn.parentElement, navList, '自定义扩展出现后应迁移回导航列表内部');
  assert.equal(customBtn.nextSibling, btn, '应位于自定义扩展按钮正下方');
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 1, '归位后全程仅存在一个入口');

  // 3) 稳定归位后再次 syncMount 应命中快速缓存，不再重复移动节点
  let insertCount = 0;
  const origInsertBefore = navList.insertBefore.bind(navList);
  navList.insertBefore = (...args) => {
    insertCount += 1;
    return origInsertBefore(...args);
  };
  assert.equal(ctrl.syncMount('zh-CN'), true);
  assert.equal(insertCount, 0, '稳定归位后应命中快速返回，不再重复移动 DOM 节点');
});

test('个人主页每月三视图与五套色阶方向修复：三视图切换持久化、翻页不残留锁定、真实数据一致性、量级刻度、窄宽适配、五套预设亮度递减与零泄露', () => {
  const vm = require('node:vm');
  const core = require('../lib/meter-core');
  const hmFull = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const hmSrc = hmFull.slice(hmFull.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const builtSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

  // 0. 原型路径与文件名零泄露检查 + 新增三语文案零中英文括号检查
  for (const [label, content] of [
    ['heatmap.js', hmFull],
    ['i18n.js', i18nSrc],
    ['colors.js', colorsSrc],
    ['meter-renderer.js', builtSrc]
  ]) {
    assert.equal(/contextmeter\.html/i.test(content), false, `${label} 不得泄露原型文件名`);
    assert.equal(/D:\\Desktop/i.test(content), false, `${label} 不得泄露原型绝对路径`);
  }
  const monthI18nMatches = i18nSrc.matchAll(/'profile\.month\.[^']+':\s*\{[^\n]+\}/g);
  let checkedMonthKeys = 0;
  for (const m of monthI18nMatches) {
    checkedMonthKeys += 1;
    assert.equal(/[()（）]/.test(m[0]), false, `月度新增三语文案不得包含中英文括号: ${m[0]}`);
  }
  assert.ok(checkedMonthKeys >= 40, 'i18n.js 必须包含完整的 profile.month.* 三语文案');

  function makeSandbox(stageWidth = 720, initialStore = {}) {
    const { doc, win } = createMockDom();
    const origCreate = doc.createElement.bind(doc);
    const patchEl = (el) => {
      const extraListeners = new Map();
      const origAdd = el.addEventListener.bind(el);
      el.addEventListener = (type, fn, cap) => {
        if (!extraListeners.has(type)) extraListeners.set(type, new Set());
        extraListeners.get(type).add(fn);
        return origAdd(type, fn, cap);
      };
      el.dispatchEvent = (ev) => {
        const set = extraListeners.get(ev?.type);
        if (!set) return false;
        for (const fn of [...set]) fn(ev);
        return true;
      };
      const origAppend = el.appendChild.bind(el);
      el.appendChild = (n) => {
        if (n && n._isFrag) {
          const moved = n.children.slice();
          n.children = [];
          for (const ch of moved) origAppend(ch);
          return n;
        }
        return origAppend(n);
      };
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) {
          if (n && n._isFrag) {
            const moved = n.children.slice();
            n.children = [];
            for (const ch of moved) origAppend(ch);
          } else if (n) origAppend(n);
        }
      };
      el.getRootNode = () => doc;
      el.getBoundingClientRect = () => ({ width: stageWidth, height: 240, top: 0, left: 0, right: stageWidth, bottom: 240 });
      return el;
    };
    doc.createElement = (tag) => patchEl(origCreate(tag));
    doc.createElementNS = (_ns, tag) => patchEl(origCreate(tag));
    doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] });
    doc.createDocumentFragment = () => {
      const frag = patchEl(origCreate('fragment'));
      frag._isFrag = true;
      return frag;
    };
    const lsStore = new Map(Object.entries(initialStore));
    const sb = {
      window: win,
      document: doc,
      globalThis: { __AGContextMeterCore: core },
      console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
      localStorage: {
        getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
        setItem: (k, v) => lsStore.set(k, String(v)),
        removeItem: (k) => lsStore.delete(k)
      }
    };
    vm.createContext(sb);
    vm.runInContext(hmSrc, sb);
    return { doc, win, sb, lsStore };
  }

  // 1. 损坏持久化配置兜底 + 首次默认（脉冲波形 + 量级刻度）
  const { doc, win, sb, lsStore } = makeSandbox(720, {
    ag_om_profile_month_prefs_v1: '{bad-json'
  });
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const ledger = {
    firstUseDate: '2026-10-01',
    todayStr: '2026-12-10',
    dailyMap: {
      '2026-10-05': { total: 1200000, input: 200000, cache: 900000, output: 100000, costUSD: 0.42 },
      '2026-11-01': { total: 420, input: 300, cache: 0, output: 120, costUSD: 0.0007 },
      '2026-11-08': { total: 0, input: 0, cache: 0, output: 0, costUSD: 0 },
      '2026-11-14': { total: 186400000, input: 5200000, cache: 179100000, output: 2100000, costUSD: 24.68 },
      '2026-11-19': { total: 53800000, input: 2200000, cache: 51000000, output: 600000, costUSD: 7.51 },
      '2026-12-02': { total: 24500000, input: 1400000, cache: 22800000, output: 300000, costUSD: 3.74 },
      '2026-12-06': { total: 96000000, input: 3600000, cache: 91200000, output: 1200000, costUSD: 13.68 },
      '2026-12-10': { total: 42700000, input: 2100000, cache: 40000000, output: 600000, costUSD: 6.62 }
    }
  };

  const ctrl = win.renderProfileHeatmapInto(mount, ledger, {
    lang: 'zh-CN',
    theme: 'dark',
    range: 'month',
    firstUseDate: '2026-10-01',
    todayStr: '2026-12-10'
  });

  // 默认脉冲波形 + 量级刻度 + 当月今日信标 + 未来日不画活动杆
  assert.equal(ctrl.getState().monthView, 'pulse');
  assert.equal(ctrl.getState().monthScaleMode, 'hybrid');
  const pulseSvg = mount.querySelector('[data-om-hm-pulse-svg="true"]');
  assert.ok(pulseSvg);
  assert.equal(pulseSvg.getAttribute('data-elapsed-count'), '10', '当月 12/10 应仅绘制前 10 天已过日波形');
  assert.ok(mount.querySelector('[data-om-hm-today-beacon="2026-12-10"]'), '当月必须渲染今日呼吸信标');
  assert.ok(mount.querySelector('[data-om-hm-future-track="true"]'), '当月剩余未来日期绘制虚线轨迹');
  assert.equal(mount.querySelector('[data-om-hm-pulse-stem="2026-12-15"]'), null, '未来日期不得绘制活动脉冲杆');

  // 叠加累计线开关 & 线性比例切换 + 持久化校验
  mount.querySelector('[data-om-hm-month-toggle="cumulative"]').click();
  assert.equal(ctrl.getState().monthShowCumulative, true);
  assert.ok(mount.querySelector('[data-om-hm-cum-line="true"]'), '开启叠加累计线后必须渲染累计线');

  mount.querySelector('[data-om-hm-month-scale-btn="linear"]').click();
  assert.equal(ctrl.getState().monthScaleMode, 'linear');
  assert.equal(mount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-month-total'), String(24500000 + 96000000 + 42700000), '切线性比例不得改变月度统计数值');
  const savedPrefs = JSON.parse(lsStore.get('ag_om_profile_month_prefs_v1'));
  assert.equal(savedPrefs.scaleMode, 'linear');
  assert.equal(savedPrefs.showCumulative, true);

  // 点击 2026-12-06 锁定并检查三视图同一日数据一致性
  mount.querySelector('[data-om-hm-month-day="2026-12-06"]').click();
  assert.equal(ctrl.getSelectedDate(), '2026-12-06');
  const pulseDayNode = mount.querySelector('[data-om-hm-month-day="2026-12-06"]');
  const pulseTokens = pulseDayNode.getAttribute('data-tokens');
  const pulseCost = pulseDayNode.getAttribute('data-cost-usd');
  const detailTextPulse = mount.querySelector('[data-om-hm-day-detail="true"]').textContent;

  // 切到周际山脊 -> 同一天数值与明细一致，支持自然周对齐 / 连续 7 天组
  mount.querySelector('[data-om-hm-month-view-btn="ridgeline"]').click();
  assert.equal(ctrl.getState().monthView, 'ridgeline');
  const ridgeDayNode = mount.querySelector('[data-om-hm-month-day="2026-12-06"]');
  assert.equal(ridgeDayNode.getAttribute('data-tokens'), pulseTokens);
  assert.equal(ridgeDayNode.getAttribute('data-cost-usd'), pulseCost);
  assert.equal(mount.querySelector('[data-om-hm-day-detail="true"]').textContent, detailTextPulse);
  assert.ok(mount.querySelectorAll('[data-om-hm-ridge-spark="true"]').length >= 1, '宽容器山脊右侧应展示迷你占比条');
  mount.querySelector('[data-om-hm-month-align-btn="rolling"]').click();
  assert.equal(ctrl.getState().monthAlignMonSun, false);
  assert.equal(mount.querySelector('[data-om-hm-ridge-svg="true"]').getAttribute('data-align-mode'), 'rolling');

  // 切到月相刻盘 -> 同一天数值、中央 HUD 与 Top 3 峰值日一致
  mount.querySelector('[data-om-hm-month-view-btn="dial"]').click();
  assert.equal(ctrl.getState().monthView, 'dial');
  const dialDayNode = mount.querySelector('[data-om-hm-month-day="2026-12-06"]');
  assert.equal(dialDayNode.getAttribute('data-tokens'), pulseTokens);
  assert.equal(dialDayNode.getAttribute('data-cost-usd'), pulseCost);
  assert.equal(mount.querySelector('[data-om-hm-dial-hud="true"]').getAttribute('data-hud-date'), '2026-12-06');
  assert.equal(mount.querySelectorAll('[data-om-hm-peak-day]').length, 3);
  assert.equal(mount.querySelectorAll('[data-om-hm-peak-day]')[0].getAttribute('data-om-hm-peak-day'), '2026-12-06');

  // 上下月翻页：不重置月度偏好，但必须清除上个月锁定日期，历史月不出现今日信标
  mount.querySelector('[data-om-hm-nav="prev"]').click(); // -> 2026-11
  assert.equal(ctrl.getState().monthOffset, -1);
  assert.equal(ctrl.getState().monthView, 'dial', '翻月不得重置视图偏好');
  assert.equal(ctrl.getState().monthScaleMode, 'linear', '翻月不得重置刻度偏好');
  assert.equal(ctrl.getState().monthAlignMonSun, false, '翻月不得重置山脊分组偏好');
  assert.equal(ctrl.getSelectedDate(), null, '翻月不得残留上个月锁定的日期');
  assert.equal(mount.querySelector('[data-om-hm-today-beacon]'), null, '历史月不得绘制今日信标');

  // 翻到 2026-10（仅 1 天活跃记录，低用量月 <= 10M）：Top 3 仅渲染 1 条，切回量级刻度启用轻度包络 10M
  mount.querySelector('[data-om-hm-nav="prev"]').click(); // -> 2026-10
  mount.querySelector('[data-om-hm-month-scale-btn="hybrid"]').click();
  assert.equal(mount.querySelectorAll('[data-om-hm-peak-day]').length, 1, '有效活跃日不足 3 天时按实际数量展示');
  assert.ok(mount.querySelector('[data-om-hm-month-envelope="true"]').textContent.includes('10M'), '轻度使用月应使用 10M 轻度包络');

  // 量级刻度数学验证（百位 ~ 亿级严格单调，轻度月 1.82M 不过冲到 100%）
  const scaleMixed = sb.omHmGetScaleContext([
    { isFuture: false, tokens: 420 },
    { isFuture: false, tokens: 1820000 },
    { isFuture: false, tokens: 186400000 }
  ], 'hybrid', 'zh-CN');
  assert.equal(scaleMixed.isLightEnvelope, false);
  assert.ok(scaleMixed.map(420) > 0 && scaleMixed.map(420) < scaleMixed.map(1820000));
  assert.ok(scaleMixed.map(1820000) < scaleMixed.map(186400000));
  assert.ok(scaleMixed.map(186400000) < 1);
  const scaleLight = sb.omHmGetScaleContext([{ isFuture: false, tokens: 1820000 }], 'hybrid', 'zh-CN');
  assert.equal(scaleLight.isLightEnvelope, true);
  assert.ok(scaleLight.map(1820000) > 0.5 && scaleLight.map(1820000) < 0.72, '1.82M 在 10M 轻度包络中应位于合理中段而非满格');

  // 整月无数据空态
  ctrl.update({ firstUseDate: '2026-09-01', todayStr: '2026-12-10', dailyMap: {} }, { range: 'month', firstUseDate: '2026-09-01', todayStr: '2026-12-10' });
  assert.ok(mount.querySelector('[data-om-hm-month-empty="true"]'), '整月无数据时应展示空态');

  // 重新实例化验证持久化恢复
  ctrl.destroy();
  const mount2 = doc.createElement('div');
  doc.body.appendChild(mount2);
  const ctrl2 = win.renderProfileHeatmapInto(mount2, ledger, { lang: 'zh-CN', theme: 'light', range: 'month', firstUseDate: '2026-10-01', todayStr: '2026-12-10' });
  assert.equal(ctrl2.getState().monthView, 'dial');
  assert.equal(ctrl2.getState().monthScaleMode, 'hybrid');
  assert.equal(ctrl2.getState().monthShowCumulative, true);
  assert.equal(ctrl2.getState().monthAlignMonSun, false);
  ctrl2.destroy();

  // 2. 窄容器适配（< 560px）：山脊右侧仅留周总额（无迷你占比条），刻盘为上下布局 stacked
  const narrowEnv = makeSandbox(500);
  const nMount = narrowEnv.doc.createElement('div');
  narrowEnv.doc.body.appendChild(nMount);
  const nCtrl = narrowEnv.win.renderProfileHeatmapInto(nMount, ledger, {
    lang: 'zh-CN', theme: 'dark', range: 'month', monthView: 'ridgeline', firstUseDate: '2026-10-01', todayStr: '2026-12-10'
  });
  assert.equal(nMount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-narrow'), 'true');
  assert.ok(nMount.querySelectorAll('[data-om-hm-ridge-total="true"]').length >= 1, '窄容器山脊应保留周总额');
  assert.equal(nMount.querySelectorAll('[data-om-hm-ridge-spark="true"]').length, 0, '窄容器山脊不得显示迷你占比条');
  nMount.querySelector('[data-om-hm-month-view-btn="dial"]').click();
  assert.equal(nMount.querySelector('[data-om-hm-dial-layout]').getAttribute('data-om-hm-dial-layout'), 'stacked', '窄容器刻盘必须改为上下布局');
  nCtrl.destroy();

  // 3. 五套热力图预设在深浅主题下有效色档相对亮度严格单调递减（低用量浅 -> 峰值深）+ 自定义色恢复
  const lum = (hex) => {
    const clean = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const presetName of ['purple', 'yellow', 'green', 'blue', 'red']) {
    for (const themeMode of ['dark', 'light']) {
      const envP = makeSandbox(720);
      const pm = envP.doc.createElement('div');
      envP.doc.body.appendChild(pm);
      const pCtrl = envP.win.renderProfileHeatmapInto(pm, ledger, {
        lang: 'zh-CN', theme: themeMode, range: 'day', firstUseDate: '2026-10-01', todayStr: '2026-12-10'
      });
      pm.querySelector('[data-om-hm-palette-toggle="true"]').click();
      pm.querySelector(`[data-om-hm-preset="${presetName}"]`).click();
      const scale = pCtrl.getState().effectiveScale;
      const lums = scale.slice(1).map(lum);
      for (let i = 1; i < lums.length; i++) {
        assert.ok(lums[i] < lums[i - 1], `${presetName}/${themeMode} 档位 ${i + 1} 应比档位 ${i} 更深: ${scale.join(' -> ')}`);
      }
      // 同一月份低/高用量日格子与图例同色
      const lowCell = pm.querySelector('[data-om-hm-cell="true"][data-date="2026-11-01"]');
      const highCell = pm.querySelector('[data-om-hm-cell="true"][data-date="2026-11-14"]');
      assert.equal(lowCell.getAttribute('data-level'), '1');
      assert.equal(highCell.getAttribute('data-level'), '4');
      assert.equal(lowCell.getAttribute('data-heat-color'), pm.querySelector('[data-om-hm-legend-lvl="1"]').style.background);
      assert.equal(highCell.getAttribute('data-heat-color'), pm.querySelector('[data-om-hm-legend-lvl="4"]').style.background);
      assert.ok(lum(highCell.getAttribute('data-heat-color')) < lum(lowCell.getAttribute('data-heat-color')));
      // 自定义覆盖保留 & 恢复预设回到正确方向
      const inp4 = pm.querySelector('[data-om-hm-input="heatLvl4"]');
      inp4.value = '#112233';
      inp4.dispatchEvent({ type: 'input', target: inp4 });
      assert.equal(pCtrl.getState().effectiveScale[4], '#112233');
      pm.querySelector('[data-om-hm-reset-lvls="true"]').click();
      assert.equal(pCtrl.getState().effectiveScale[4], scale[4], '恢复预设后应回到新的深色峰值');
      pCtrl.destroy();
    }
  }

  // 4. 每月三视图主色：默认跟随热力色阶主色 + 支持单独自定义与一键恢复跟随 + 其他视图不显示月度配色按钮
  const colorEnv = makeSandbox(720);
  const cMount = colorEnv.doc.createElement('div');
  colorEnv.doc.body.appendChild(cMount);
  const cCtrl = colorEnv.win.renderProfileHeatmapInto(cMount, ledger, {
    lang: 'zh-CN', theme: 'dark', range: 'month', firstUseDate: '2026-10-01', todayStr: '2026-12-10'
  });
  // 默认蓝预设深色 -> 跟随第 3 档 #3b82f6
  assert.equal(cCtrl.getState().monthColorMode, 'follow');
  assert.equal(cCtrl.getState().monthAccentColor, '#3b82f6');
  assert.equal(cMount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-om-hm-month-color'), '#3b82f6');
  assert.equal(cMount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-om-hm-month-color-mode'), 'follow');
  assert.ok(cMount.querySelector('[data-om-hm-month-color-btn="true"]'), '每月视图底部应显示月度配色按钮');
  assert.equal(cMount.querySelector('[data-om-hm-month-color-reset="true"]'), null, '跟随态不显示额外恢复跟随按钮');

  // 展开色阶抽屉并切到绿色预设 -> 每月主色自动跟随绿色第 3 档 #22c55e
  cMount.querySelector('[data-om-hm-palette-toggle="true"]').click();
  assert.ok(cMount.querySelector('[data-om-hm-month-color-row="true"]'), '每月视图抽屉顶部应显示月度图表主色行');
  cMount.querySelector('[data-om-hm-preset="green"]').click();
  assert.equal(cCtrl.getState().monthColorMode, 'follow');
  assert.equal(cCtrl.getState().monthAccentColor, '#22c55e');
  assert.equal(cMount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-om-hm-month-color'), '#22c55e');

  // 切浅色主题 -> 自动跟随绿色浅色第 4 档 #16a34a
  cCtrl.update(ledger, { theme: 'light', range: 'month', firstUseDate: '2026-10-01', todayStr: '2026-12-10' });
  assert.equal(cCtrl.getState().monthColorMode, 'follow');
  assert.equal(cCtrl.getState().monthAccentColor, '#16a34a');

  // 为每月单独自定义颜色 #ff6600 -> 切换为 custom 模式，不影响热力格色阶，且翻月/切预设均保持独立色
  const mInp = cMount.querySelector('[data-om-hm-input="monthAccent"]');
  mInp.value = '#ff6600';
  mInp.dispatchEvent({ type: 'input', target: mInp });
  assert.equal(cCtrl.getState().monthColorMode, 'custom');
  assert.equal(cCtrl.getState().monthAccentColor, '#ff6600');
  assert.equal(cMount.querySelector('[data-om-hm-month-shell="true"]').getAttribute('data-om-hm-month-color'), '#ff6600');
  assert.ok(cMount.querySelector('[data-om-hm-month-color-reset="true"]'), '单独自定义态底部应显示快捷恢复跟随按钮');
  cMount.querySelector('[data-om-hm-preset="yellow"]').click();
  assert.equal(cCtrl.getState().monthColorMode, 'custom', '切换格子预设不得抹掉月度独立自定义色');
  assert.equal(cCtrl.getState().monthAccentColor, '#ff6600');

  // 重新实例化验证月度自定义色持久化
  cCtrl.destroy();
  const cMount2 = colorEnv.doc.createElement('div');
  colorEnv.doc.body.appendChild(cMount2);
  const cCtrl2 = colorEnv.win.renderProfileHeatmapInto(cMount2, ledger, {
    lang: 'zh-CN', theme: 'dark', range: 'month', firstUseDate: '2026-10-01', todayStr: '2026-12-10'
  });
  assert.equal(cCtrl2.getState().monthColorMode, 'custom');
  assert.equal(cCtrl2.getState().monthAccentColor, '#ff6600');

  // 点击底部「跟随色阶」按钮 -> 立即恢复跟随当前热力色阶
  cMount2.querySelector('[data-om-hm-month-color-reset="true"]').click();
  assert.equal(cCtrl2.getState().monthColorMode, 'follow');
  assert.equal(cCtrl2.getState().monthAccentColor, '#3b82f6');

  // 切到每天视图 -> 隐藏月度专属配色控件
  cCtrl2.setRange('day');
  assert.equal(cMount2.querySelector('[data-om-hm-month-color-btn="true"]'), null, '非每月视图不得显示月度配色按钮');
  assert.equal(cMount2.querySelector('[data-om-hm-month-color-row="true"]'), null, '非每月视图抽屉不得显示月度配色行');
  cCtrl2.destroy();
});

test('第三轮第 4 项：侧栏左下角账号胶囊呈现四档金属铁牌并跟随白金/彩金材质预设实时同步', () => {
  const { doc, win } = createMockDom();
  const planRedesign = require('../src/renderer/plan-page-redesign.js');
  const prevRedesign = globalThis.AGPlanPageRedesign;
  globalThis.AGPlanPageRedesign = planRedesign;

  const attachShadowPoly = (node) => {
    node.attachShadow = () => {
      const sr = doc.createElement('shadow-root');
      sr.activeElement = null;
      node.shadowRoot = sr;
      return sr;
    };
    return node;
  };
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = attachShadowPoly(origCreate(tag));
    let _rawHtml = '';
    Object.defineProperty(el, 'innerHTML', {
      get: () => _rawHtml,
      set: (val) => {
        _rawHtml = String(val || '');
        el.children = [];
        if (_rawHtml.includes('ag-sa-anchor')) {
          const anchor = origCreate('div'); anchor.id = 'ag-sa-anchor';
          const trig = origCreate('button'); trig.id = 'ag-sa-trigger';
          const avBtn = origCreate('button'); avBtn.id = 'ag-sa-avatar-btn';
          const av = origCreate('span'); av.id = 'ag-sa-avatar';
          const avTxt = origCreate('span'); avTxt.id = 'ag-sa-avatar-text';
          const dot = origCreate('span'); dot.id = 'ag-sa-status-dot';
          av.appendChild(avTxt); av.appendChild(dot);
          avBtn.appendChild(av);
          const nm = origCreate('span'); nm.id = 'ag-sa-name';
          const pl = origCreate('span'); pl.id = 'ag-sa-plan';
          const sb = origCreate('span'); sb.id = 'ag-sa-sub';
          trig.appendChild(nm); trig.appendChild(pl); trig.appendChild(sb);
          anchor.appendChild(avBtn);
          anchor.appendChild(trig);
          el.appendChild(anchor);
        } else if (_rawHtml.includes('ag-sa-popover')) {
          const pop = origCreate('div'); pop.id = 'ag-sa-popover'; pop.hidden = true;
          const ttl = origCreate('span'); ttl.id = 'ag-sa-pop-title';
          const cnt = origCreate('span'); cnt.id = 'ag-sa-pop-count';
          const list = origCreate('div'); list.id = 'ag-sa-list';
          const pill = origCreate('div'); pill.id = 'ag-sa-hover-pill';
          list.appendChild(pill);
          const fb = origCreate('div'); fb.id = 'ag-sa-feedback';
          const bProf = origCreate('button'); bProf.id = 'ag-sa-act-profile';
          const bRef = origCreate('button'); bRef.id = 'ag-sa-act-refresh';
          const bAdd = origCreate('button'); bAdd.id = 'ag-sa-act-add';
          const bAcc = origCreate('button'); bAcc.id = 'ag-sa-act-accounts';
          const bSet = origCreate('button'); bSet.id = 'ag-sa-act-settings';
          pop.appendChild(ttl); pop.appendChild(cnt); pop.appendChild(list); pop.appendChild(fb);
          pop.appendChild(bProf); pop.appendChild(bRef); pop.appendChild(bAdd); pop.appendChild(bAcc); pop.appendChild(bSet);
          el.appendChild(pop);
        }
      }
    });
    return el;
  };

  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = doc;
  global.window = win;

  try {
    const sidebarFooter = doc.createElement('div');
    sidebarFooter.getBoundingClientRect = () => ({ left: 0, top: 680, width: 240, height: 48 });
    const nativeSettingsBtn = doc.createElement('button');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    sidebarFooter.appendChild(nativeSettingsBtn);
    doc.body.appendChild(sidebarFooter);

    let stateObj = {
      accounts: [{ accountId: 'a1', email: 'u20@example.com', name: 'UltraUser', tierCode: 'ULTRA', planLabel: 'Google AI Ultra', isActive: true }],
      activeAccount: { accountId: 'a1', email: 'u20@example.com', name: 'UltraUser', tierCode: 'ULTRA', planLabel: 'Google AI Ultra', isActive: true },
      planStatus: { email: 'u20@example.com', planTierOverride: 'ultra_20x', multiplier: 20 },
      planUiPrefs: { platinumPreset: 'warm18k', goldPreset: 'rose' }
    };

    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => stateObj
    });
    assert.equal(ctrl.start({ watchDom: false }), true);

    const planBadge = ctrl.getShadowRoot().getElementById('ag-sa-plan');
    assert.equal(planBadge.textContent, '20x ULTRA');
    assert.equal(planBadge.getAttribute('data-tier'), 'ultra20');
    assert.equal(planBadge.getAttribute('data-gold-preset'), 'rose');
    assert.ok(planBadge.className.includes('ag-plan-tier-badge'));

    // 切换彩金预设为 neon，验证侧栏铁牌实时同步
    stateObj = { ...stateObj, planUiPrefs: { platinumPreset: 'pt950', goldPreset: 'neon' } };
    ctrl.render(true);
    assert.equal(planBadge.getAttribute('data-gold-preset'), 'neon');
    assert.equal(planBadge.getAttribute('data-platinum-preset'), 'pt950');

    // 切换为 Free 账号，验证哑光钛灰 FREE 铁牌
    stateObj = {
      accounts: [{ accountId: 'a2', email: 'free@example.com', name: 'FreeUser', tierCode: 'FREE', planLabel: 'Free', isActive: true }],
      activeAccount: { accountId: 'a2', email: 'free@example.com', name: 'FreeUser', tierCode: 'FREE', planLabel: 'Free', isActive: true },
      planStatus: { email: 'free@example.com', tierKey: 'free' },
      planUiPrefs: { platinumPreset: 'warm18k', goldPreset: 'rose' }
    };
    ctrl.render(true);
    assert.equal(planBadge.textContent, 'FREE');
    assert.equal(planBadge.getAttribute('data-tier'), 'free');

    ctrl.dispose();
    ctrl.dispose(); // 幂等
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    globalThis.AGPlanPageRedesign = prevRedesign;
  }
});

test('第三轮第 4 项：个人用量主页 Google 彩色头像圆环区分付费/Free、头部金属铁牌与第 6 子页「套餐设置」独立迁入', async () => {
  const planRedesign = require('../src/renderer/plan-page-redesign.js');
  const prevRedesign = globalThis.AGPlanPageRedesign;
  globalThis.AGPlanPageRedesign = planRedesign;

  const { doc, win } = createMockDom();
  const sidebar = doc.createElement('aside');
  const custBtn = doc.createElement('button');
  custBtn.setAttribute('data-testid', 'plugins-button');
  custBtn.textContent = 'Customizations';
  sidebar.appendChild(custBtn);
  const mainPane = doc.createElement('main');
  mainPane.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainPane);

  let currentPlan = {
    email: 'paid@example.com',
    tierKey: 'ultra',
    planTierOverride: 'ultra_20x',
    multiplier: 20,
    tierName: 'Google AI Ultra 20x',
    priceMode: 'preset',
    subscriptionCountry: 'EU',
    subscriptionCurrency: 'EUR',
    actualPricePaid: 219.99,
    planUiPrefs: { platinumPreset: 'warm18k', goldPreset: 'rose' }
  };
  let currentAccounts = [
    { accountId: 'paid', accountScopeKey: 'paid', email: 'paid@example.com', name: 'PaidUser', tierCode: 'ULTRA', planLabel: 'Google AI Ultra 20x', isActive: true },
    { accountId: 'free', accountScopeKey: 'free', email: 'free@example.com', name: 'FreeUser', tierCode: 'FREE', planLabel: 'Free', isActive: false }
  ];
  const mountCalls = [];

  try {
    const ctrl = insightsMod.createSidebarInsightsHostController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      accountState: { accounts: currentAccounts, activeAccount: currentAccounts[0] },
      tokenData: buildSampleTokenData(),
      getPlanStatus: () => currentPlan,
      mountPlanEditor: (mountEl, opts) => {
        mountCalls.push({ mountEl, opts });
        return { destroy: () => { } };
      }
    });
    ctrl.syncMount('zh-CN');

    // 1) 打开个人用量主页默认在 Token 统计页：付费账号带 Google 彩色圆环 + 20x ULTRA 铁牌，且首屏不再堆套餐卡片
    ctrl.openProfileHome({ subtab: 'tokens' });
    const profileEl = doc.getElementById('ag-profile-home-page');
    assert.ok(profileEl, '个人用量主页容器必须存在');
    const ringEl = profileEl.querySelector('[data-ag-ph-avatar-ring="true"]');
    assert.ok(ringEl && ringEl.getAttribute('data-paid-ring') === 'true', '付费账号必须展示 Google 彩色头像圆环');
    const heroBadge = profileEl.querySelector('[data-om-ph-hero-tier-badge="true"]');
    assert.ok(heroBadge, '头部邮箱右侧必须展示金属铁牌');
    assert.equal(heroBadge.textContent, '20x ULTRA');
    assert.equal(heroBadge.getAttribute('data-tier'), 'ultra20');
    assert.ok(heroBadge.className.includes('ag-plan-tier-badge'));

    // 导航栏必须存在全部 6 个子页签，第 6 个为「套餐设置」
    const subtabBtns = profileEl.querySelectorAll('[data-om-ph-subtab]');
    assert.deepEqual(
      subtabBtns.map((b) => b.getAttribute('data-om-ph-subtab')),
      ['tokens', 'models', 'cost', 'requests', 'cache', 'plan']
    );
    assert.equal(subtabBtns[5].textContent, '套餐设置');
    assert.equal(profileEl.querySelector('[data-om-ph-plan-price="true"]'), null, 'Token 统计子页不得再堆套餐价格大卡片');

    // 2) 外部通过 section: 'plan-price' 跳转，自动切到「套餐设置」子页并默认展开编辑器
    const openRes = ctrl.openProfileHome({ section: 'plan-price' });
    assert.equal(openRes.subtab, 'plan', 'section=plan-price 必须自动切到 plan 独立子页');
    assert.ok(profileEl.querySelector('[data-om-ph-subview="plan"]'), '必须渲染套餐设置独立视图');
    assert.ok(profileEl.querySelector('[data-om-ph-plan-price="true"]'), '套餐设置独立子页必须承载套餐价格卡片');
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(mountCalls.length >= 1, '套餐设置子页必须挂载套餐编辑器');
    assert.equal(mountCalls[mountCalls.length - 1].opts?.defaultExpanded, true, '套餐设置独立子页挂载编辑器时必须默认展开');

    // 3) 切换为 Free 账号，验证无彩色头像圆环 + FREE 铁牌
    currentPlan = { email: 'free@example.com', tierKey: 'free', tierName: 'Free', priceMode: 'preset' };
    ctrl.openProfileHome({ subtab: 'tokens', accountScope: 'free' });
    const freeRing = profileEl.querySelector('[data-ag-ph-avatar-ring="true"]');
    assert.equal(freeRing.getAttribute('data-paid-ring'), 'false', 'Free 账号绝不显示 Google 彩色头像圆环');
    const freeBadge = profileEl.querySelector('[data-om-ph-hero-tier-badge="true"]');
    assert.equal(freeBadge.textContent, 'FREE');
    assert.equal(freeBadge.getAttribute('data-tier'), 'free');

    // 4) 校验 zh-TW / en 导航栏第 6 子页签文案
    ctrl.syncMount('zh-TW');
    assert.equal(profileEl.querySelector('[data-om-ph-subtab="plan"]').textContent, '套餐設定');
    ctrl.syncMount('en');
    assert.equal(profileEl.querySelector('[data-om-ph-subtab="plan"]').textContent, 'Plan Settings');

    ctrl.destroy();
  } finally {
    globalThis.AGPlanPageRedesign = prevRedesign;
  }
});

test('分账号/分来源模型账本严格隔离（Ultra号绝不混入别号3.8 Flash）、子栏去黑底统一与Ultra 20x底层识别加固', () => {
  const vm = require('node:vm');
  const core = require('../lib/meter-core');
  const accountsMod = require('../lib/meter-accounts');
  const { doc, win } = createMockDom();
  const origCreate = doc.createElement.bind(doc);
  const patchEl = (el) => {
    const origAppend = el.appendChild.bind(el);
    el.appendChild = (n) => {
      if (n && n._isFrag) {
        const moved = n.children.slice();
        n.children = [];
        for (const ch of moved) origAppend(ch);
        return n;
      }
      return origAppend(n);
    };
    el.replaceChildren = (...nodes) => {
      el.children = [];
      for (const n of nodes) {
        if (n && n._isFrag) {
          const moved = n.children.slice();
          n.children = [];
          for (const ch of moved) origAppend(ch);
        } else if (n) origAppend(n);
      }
    };
    el.getRootNode = () => doc;
    el.getBoundingClientRect = () => ({ width: 720, height: 120, top: 0, left: 0, right: 720, bottom: 120 });
    return el;
  };
  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createElementNS = (_ns, tag) => patchEl(origCreate(tag));
  doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] });
  doc.createDocumentFragment = () => {
    const frag = patchEl(origCreate('fragment'));
    frag._isFrag = true;
    return frag;
  };
  const hmFull = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/heatmap.js'), 'utf8');
  const hmStart = hmFull.indexOf('const OM_PROFILE_HM_STYLE_ID');
  const hmSrc = hmFull.slice(hmStart);
  const lsStore = new Map();
  const sb = {
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
    parseInt, parseFloat, isFinite, isNaN,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    }
  };
  vm.createContext(sb);
  vm.runInContext(hmSrc, sb);
  const renderFn = win.renderProfileHeatmapInto;

  // 1) 构造多账号账本：acct_ultra 仅使用 gemini-4-neon，acct_pro 使用 gemini-3.8-flash
  const tokenData = {
    todayStr: '2026-12-07',
    firstUseDate: '2026-12-01',
    dailyMapBySource: {
      all: { '2026-12-05': { total: 500000000, input: 50000000, cache: 430000000, output: 20000000, costUSD: 50 } },
      desktop: { '2026-12-05': { total: 400000000, input: 40000000, cache: 345000000, output: 15000000, costUSD: 40 } },
      cli: { '2026-12-05': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000, costUSD: 10 } }
    },
    dailyModelMapBySource: {
      all: {
        '2026-12-05': {
          'gemini-4-neon-high': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000 },
          'gemini-3.8-flash-high': { total: 200000000, input: 20000000, cache: 170000000, output: 10000000 }
        }
      },
      desktop: {
        '2026-12-05': {
          'gemini-4-neon-high': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000 },
          'gemini-3.8-flash-high': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000 }
        }
      },
      cli: {
        '2026-12-05': {
          'gemini-3.8-flash-high': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000 }
        }
      }
    },
    usageByAccount: {
      acct_ultra: {
        dailyMapBySource: {
          all: { '2026-12-05': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000, costUSD: 35 } },
          desktop: { '2026-12-05': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000, costUSD: 35 } },
          cli: {}
        },
        dailyModelMapBySource: {
          all: { '2026-12-05': { 'gemini-4-neon-high': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000 } } },
          desktop: { '2026-12-05': { 'gemini-4-neon-high': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000 } } },
          cli: {}
        }
      },
      acct_pro: {
        dailyMapBySource: {
          all: { '2026-12-05': { total: 200000000, input: 20000000, cache: 170000000, output: 10000000, costUSD: 15 } },
          desktop: { '2026-12-05': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000, costUSD: 5 } },
          cli: { '2026-12-05': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000, costUSD: 10 } }
        },
        dailyModelMapBySource: {
          all: { '2026-12-05': { 'gemini-3.8-flash-high': { total: 200000000, input: 20000000, cache: 170000000, output: 10000000 } } },
          desktop: { '2026-12-05': { 'gemini-3.8-flash-high': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000 } } },
          cli: { '2026-12-05': { 'gemini-3.8-flash-high': { total: 100000000, input: 10000000, cache: 85000000, output: 5000000 } } }
        }
      }
    },
    crossSessionInsights: {
      dailyByAccount: {
        acct_ultra: { '2026-12-05': { total: 300000000, input: 30000000, cache: 260000000, output: 10000000, costUSD: 35 } },
        acct_pro: { '2026-12-05': { total: 200000000, input: 20000000, cache: 170000000, output: 10000000, costUSD: 15 } }
      }
    }
  };
  const accountState = {
    activeAccount: { accountScopeKey: 'acct_ultra', email: 'ultra@example.com', isActive: true },
    accounts: [
      { accountScopeKey: 'acct_ultra', email: 'ultra@example.com', isActive: true },
      { accountScopeKey: 'acct_pro', email: 'pro@example.com', isActive: false }
    ]
  };

  const ultraLedger = insightsMod.resolveUnifiedLedgerSnapshot({ tokenData, accountState }, { accountScope: 'acct_ultra', source: 'all', todayStr: '2026-12-07' });
  assert.deepEqual(Object.keys(ultraLedger.dailyModelMap['2026-12-05'] || {}), ['gemini-4-neon-high'], 'Ultra 账号模型账本绝不得串入其他账号的 3.8 Flash');

  const ultraCliLedger = insightsMod.resolveUnifiedLedgerSnapshot({ tokenData, accountState }, { accountScope: 'acct_ultra', source: 'cli', todayStr: '2026-12-07' });
  assert.deepEqual(ultraCliLedger.dailyModelMap, {}, 'Ultra 账号 CLI 来源无数据时必须为空对象，不得回退全局模型账本');

  const allCliLedger = insightsMod.resolveUnifiedLedgerSnapshot({ tokenData, accountState }, { accountScope: 'all', source: 'cli', todayStr: '2026-12-07' });
  assert.deepEqual(Object.keys(allCliLedger.dailyModelMap['2026-12-05'] || {}), ['gemini-3.8-flash-high'], '全部账号切 CLI 来源时模型账本应严格同步为 CLI 模型');

  // 验证累计总量 -> 分类占比与趋势（cum_3）在 Ultra 账号下完全不出现 3.8 Flash
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);
  const hmCtrl = renderFn(mount, {
    dailyMap: ultraLedger.allDailyMap,
    dailyInsights: ultraLedger.allDailyMap,
    dailyModelMap: ultraLedger.dailyModelMap,
    firstUseDate: '2026-12-01',
    todayStr: '2026-12-07'
  }, { lang: 'zh-CN', theme: 'dark', range: 'all', subviews: { all: 'cum_3' }, firstUseDate: '2026-12-01', todayStr: '2026-12-07' });
  assert.ok(mount.textContent.includes('gemini-4-neon-high'), 'Ultra 账号分类占比应显示 gemini-4-neon-high');
  assert.equal(mount.textContent.includes('3.8-flash'), false, 'Ultra 账号分类占比绝不得串显其他账号的 3.8 Flash');

  // 2) 子样式栏 UI 统一：采用通透胶囊组 .om-v-subbar-pills 且不再硬编码死黑底 #121215 / #141417
  assert.ok(mount.querySelector('.om-v-subbar-pills'), '子样式栏必须使用对齐「每月」的通透胶囊容器 .om-v-subbar-pills');
  assert.equal(hmSrc.includes('--om-v-subbar-bg: #121215'), false, '不得再给子样式栏铺死黑条 #121215');
  assert.equal(hmSrc.includes('--om-v-panel-bg: #141417'), false, '不得再给子视图面板铺死黑底 #141417');
  hmCtrl.destroy();

  // 3) Ultra 20x 底层识别：description / 20倍 / 月度积分量级 / normalizeSubscriptionTierInfo
  const parsedDesc = core.parseUserPlanStatus({
    userStatus: {
      email: 'u@example.com',
      userTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra', description: 'Google AI Ultra 20倍额度计划' }
    }
  });
  assert.equal(parsedDesc.tierSpecKey, 'ultra_20x');
  assert.equal(parsedDesc.multiplier, 20);

  const parsedCredits = core.parseUserPlanStatus({
    userStatus: {
      email: 'u@example.com',
      userTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra' },
      planStatus: { planInfo: { monthlyPromptCredits: 1000000, monthlyFlowCredits: 3000000 } }
    }
  });
  assert.equal(parsedCredits.tierSpecKey, 'ultra_20x');
  assert.equal(parsedCredits.multiplier, 20);

  assert.deepEqual(
    accountsMod.normalizeSubscriptionTierInfo('Google AI Ultra 20x'),
    { tierCode: 'ULTRA', tierName: 'Google AI Ultra 20x', rawTier: 'Google AI Ultra 20x' }
  );
  assert.deepEqual(
    accountsMod.normalizeSubscriptionTierInfo('ultra_20x'),
    { tierCode: 'ULTRA', tierName: 'Google AI Ultra 20x', rawTier: 'ultra_20x' }
  );
});

test('左侧主侧栏按钮查找与头像点击：右侧栏按钮排在前面时覆盖左右侧栏展开收起 4 种组合、临时滑出与展开侧栏按钮', () => {
  const { findPrimaryLeftSidebarToggle } = require('../src/renderer/sidebar-account.js');
  const { doc, win } = createMockDom();
  win.innerWidth = 1440;
  win.innerHeight = 900;

  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    el.attachShadow = () => {
      const sr = doc.createElement('shadow-root');
      sr.activeElement = null;
      sr.host = el;
      el.shadowRoot = sr;
      return sr;
    };
    let _rawHtml = '';
    Object.defineProperty(el, 'innerHTML', {
      get: () => _rawHtml,
      set: (val) => {
        _rawHtml = String(val || '');
        el.children = [];
        if (_rawHtml.includes('ag-sa-anchor')) {
          const anchor = origCreate('div'); anchor.id = 'ag-sa-anchor';
          const trig = origCreate('button'); trig.id = 'ag-sa-trigger';
          const avBtn = origCreate('button'); avBtn.id = 'ag-sa-avatar-btn';
          const av = origCreate('span'); av.id = 'ag-sa-avatar';
          const avTxt = origCreate('span'); avTxt.id = 'ag-sa-avatar-text';
          const dot = origCreate('span'); dot.id = 'ag-sa-status-dot';
          av.appendChild(avTxt); av.appendChild(dot);
          avBtn.appendChild(av);
          const nm = origCreate('span'); nm.id = 'ag-sa-name';
          const pl = origCreate('span'); pl.id = 'ag-sa-plan';
          const sb = origCreate('span'); sb.id = 'ag-sa-sub';
          trig.appendChild(nm); trig.appendChild(pl); trig.appendChild(sb);
          anchor.appendChild(avBtn);
          anchor.appendChild(trig);
          el.appendChild(anchor);
        } else if (_rawHtml.includes('ag-sa-popover')) {
          const pop = origCreate('div'); pop.id = 'ag-sa-popover'; pop.hidden = true;
          const ttl = origCreate('span'); ttl.id = 'ag-sa-pop-title';
          const cnt = origCreate('span'); cnt.id = 'ag-sa-pop-count';
          const list = origCreate('div'); list.id = 'ag-sa-list';
          const pill = origCreate('div'); pill.id = 'ag-sa-hover-pill';
          list.appendChild(pill);
          const fb = origCreate('div'); fb.id = 'ag-sa-feedback';
          const bProf = origCreate('button'); bProf.id = 'ag-sa-act-profile';
          const bRef = origCreate('button'); bRef.id = 'ag-sa-act-refresh';
          const bAdd = origCreate('button'); bAdd.id = 'ag-sa-act-add';
          const bAcc = origCreate('button'); bAcc.id = 'ag-sa-act-accounts';
          const bSet = origCreate('button'); bSet.id = 'ag-sa-act-settings';
          pop.appendChild(ttl); pop.appendChild(cnt); pop.appendChild(list); pop.appendChild(fb);
          pop.appendChild(bProf); pop.appendChild(bRef); pop.appendChild(bAdd); pop.appendChild(bAcc); pop.appendChild(bSet);
          el.appendChild(pop);
        }
      }
    });
    return el;
  };

  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = doc;
  global.window = win;

  try {
    // 构造真实宿主结构：右侧栏 sidebar-toggle 在 DOM 中排在前面，左侧主侧栏按钮在 .agy-inset-shell > div.absolute.left-0.top-0 内
    const shell = doc.createElement('div');
    shell.className = 'agy-shell';
    const insetShell = doc.createElement('div');
    insetShell.className = 'agy-inset-shell';

    const auxHost = doc.createElement('div');
    auxHost.setAttribute('data-aux-pane-open', 'false');
    auxHost.setAttribute('data-side-panel-open', 'false');
    const auxScope = doc.createElement('div');
    auxScope.setAttribute('data-side-panel-focus-scope', 'true');
    const rightToggle = doc.createElement('button');
    rightToggle.setAttribute('data-testid', 'sidebar-toggle');
    rightToggle.setAttribute('aria-label', '切换侧边栏');
    rightToggle.setAttribute('aria-expanded', 'false');
    rightToggle.getBoundingClientRect = () => ({ left: 1720, top: 76, right: 1748, bottom: 104, width: 28, height: 28 });
    let rightToggleClicks = 0;
    rightToggle.addEventListener('click', () => { rightToggleClicks += 1; });
    auxScope.appendChild(rightToggle);
    auxHost.appendChild(auxScope);

    const split = doc.createElement('div');
    split.setAttribute('data-testid', 'sidebar-split');
    const leftAside = doc.createElement('aside');
    const peekWrap = doc.createElement('div');
    peekWrap.setAttribute('data-peek-surface', 'closed');
    const sidebarFooter = doc.createElement('div');
    sidebarFooter.getBoundingClientRect = () => ({ left: 0, top: 680, width: 240, height: 48, right: 240, bottom: 728 });
    const nativeSettingsBtn = doc.createElement('button');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    sidebarFooter.appendChild(nativeSettingsBtn);
    const pluginsBtn = doc.createElement('button');
    pluginsBtn.setAttribute('data-testid', 'plugins-button');
    pluginsBtn.textContent = 'Customizations';
    peekWrap.appendChild(pluginsBtn);
    peekWrap.appendChild(sidebarFooter);
    leftAside.appendChild(peekWrap);

    const sheet = doc.createElement('div');
    sheet.className = 'agy-sheet';
    let sheetLeft = 240;
    sheet.getBoundingClientRect = () => ({ left: sheetLeft, top: 30, right: 1440, bottom: 900, width: 1440 - sheetLeft, height: 870 });
    sheet.appendChild(auxHost);
    split.appendChild(leftAside);
    split.appendChild(sheet);

    const leftFloat = doc.createElement('div');
    leftFloat.className = 'absolute left-0 top-0';
    leftFloat.getBoundingClientRect = () => ({ left: 0, top: 30, right: 174, bottom: 70, width: 174, height: 40 });
    const leftToggle = doc.createElement('button');
    leftToggle.setAttribute('data-testid', 'sidebar-toggle');
    leftToggle.setAttribute('aria-label', '切换侧边栏');
    leftToggle.setAttribute('aria-expanded', 'true');
    leftToggle.getBoundingClientRect = () => ({ left: 50, top: 36, right: 78, bottom: 64, width: 28, height: 28 });
    let leftToggleClicks = 0;
    leftToggle.addEventListener('click', () => { leftToggleClicks += 1; });
    leftFloat.appendChild(leftToggle);

    insetShell.appendChild(split);
    insetShell.appendChild(leftFloat);
    shell.appendChild(insetShell);
    doc.body.appendChild(shell);

    // 确认 DOM 顺序为右侧栏按钮在前、左侧主侧栏按钮在后
    const allToggles = doc.querySelectorAll('[data-testid="sidebar-toggle"]');
    assert.equal(allToggles.length, 2);
    assert.equal(allToggles[0], rightToggle);
    assert.equal(allToggles[1], leftToggle);
    assert.equal(findPrimaryLeftSidebarToggle(doc), leftToggle);
    assert.equal(insightsMod.findPrimaryLeftSidebarToggle(doc), leftToggle);

    let profileOpenedCount = 0;
    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        accounts: [{ accountId: 'a1', email: 'demo@example.com', name: 'Demo', isActive: true }],
        activeAccount: { accountId: 'a1', email: 'demo@example.com', name: 'Demo', isActive: true }
      }),
      onOpenProfileHome: () => { profileOpenedCount += 1; }
    });
    assert.equal(ctrl.start({ watchDom: false }), true);
    const avatarBtn = ctrl.getShadowRoot().getElementById('ag-sa-avatar-btn');
    const hostEl = ctrl.getHostElement();

    // 4 种左右侧栏展开/收起组合
    const combos = [
      { name: '左展开 + 右收起', leftExp: 'true', rightExp: 'false', expectProfile: true },
      { name: '左展开 + 右展开', leftExp: 'true', rightExp: 'true', expectProfile: true },
      { name: '左收起 + 右展开', leftExp: 'false', rightExp: 'true', expectProfile: false },
      { name: '左收起 + 右收起', leftExp: 'false', rightExp: 'false', expectProfile: false }
    ];

    for (const c of combos) {
      ctrl.closeMenu(false, true);
      leftToggle.setAttribute('aria-expanded', c.leftExp);
      rightToggle.setAttribute('aria-expanded', c.rightExp);
      auxHost.setAttribute('data-aux-pane-open', c.rightExp);
      auxHost.setAttribute('data-side-panel-open', c.rightExp);
      rightToggle.getBoundingClientRect = () => (c.rightExp === 'true'
        ? { left: 1080, top: 76, right: 1108, bottom: 104, width: 28, height: 28 }
        : { left: 1720, top: 76, right: 1748, bottom: 104, width: 28, height: 28 });

      const beforeProfile = profileOpenedCount;
      const beforeLeftClicks = leftToggleClicks;
      const beforeRightClicks = rightToggleClicks;

      avatarBtn.click();

      if (c.expectProfile) {
        assert.equal(hostEl.getAttribute('data-sidebar-collapsed'), 'false', `${c.name}: 侧栏收起属性应为 false`);
        assert.equal(profileOpenedCount, beforeProfile + 1, `${c.name}: 点头像应进入个人用量主页`);
        assert.equal(ctrl.getStateForTest().menuOpen, false, `${c.name}: 不应弹出账号菜单`);
      } else {
        assert.equal(hostEl.getAttribute('data-sidebar-collapsed'), 'true', `${c.name}: 侧栏收起属性应为 true`);
        assert.equal(profileOpenedCount, beforeProfile, `${c.name}: 点头像不应进入个人用量主页`);
        assert.equal(ctrl.getStateForTest().menuOpen, true, `${c.name}: 点头像应弹出账号菜单`);
      }
      assert.equal(leftToggleClicks, beforeLeftClicks, `${c.name}: 点头像不应触发展开侧栏`);
      assert.equal(rightToggleClicks, beforeRightClicks, `${c.name}: 点头像不应触碰右侧栏`);
    }

    // 悬停临时滑出：即使账号区宽 240px 且右侧栏展开，点头像也只弹账号菜单，不跳转、不展开侧栏
    ctrl.closeMenu(false, true);
    leftToggle.setAttribute('aria-expanded', 'false');
    rightToggle.setAttribute('aria-expanded', 'true');
    peekWrap.setAttribute('data-peek-surface', 'open');
    const beforePeekProfile = profileOpenedCount;
    avatarBtn.click();
    assert.equal(hostEl.getAttribute('data-sidebar-collapsed'), 'true');
    assert.equal(profileOpenedCount, beforePeekProfile);
    assert.equal(ctrl.getStateForTest().menuOpen, true);
    peekWrap.setAttribute('data-peek-surface', 'closed');

    // insights computeMainContentRect 与「展开侧栏」按钮均命中左侧按钮，不误点右侧栏
    sheetLeft = 0;
    const collapsedRect = insightsMod.computeMainContentRect(doc, win, leftAside);
    assert.equal(collapsedRect.sidebarCollapsed, true);
    assert.equal(collapsedRect.hasNativeSidebarToggle, true);
    assert.equal(collapsedRect.floatInsetTop, 40);

    const insightsCtrl = insightsMod.createSidebarInsightsHostController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      tokenData: buildSampleTokenData(),
      liveState: { latest: { cacheHitPct: 80 } },
      accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
    });
    assert.equal(insightsCtrl.syncMount('zh-CN'), true);
    insightsCtrl.openPage();
    const reopenBtn = doc.querySelector('.ag-ci-sidebar-reopen');
    assert.ok(reopenBtn, '详细上下文全页应渲染展开侧栏按钮');
    reopenBtn.click();
    assert.equal(leftToggleClicks, 1, '展开侧栏按钮必须点击左侧主侧栏按钮');
    assert.equal(rightToggleClicks, 0, '展开侧栏按钮不得误点右侧栏按钮');
    insightsCtrl.destroy();

    // 移除左侧按钮后，只剩右侧栏按钮时查找函数必须返回 null，不得退回到右侧栏按钮
    leftToggle.remove();
    assert.equal(findPrimaryLeftSidebarToggle(doc), null);
    assert.equal(findPrimaryLeftSidebarToggle(doc, { allowAriaLabelFallback: true }), null);

    // 缺失左侧按钮时继续走现有其他判断（如宽度 240px 视为未收起）
    ctrl.closeMenu(false, true);
    rightToggle.setAttribute('aria-expanded', 'false');
    const beforeFallbackProfile = profileOpenedCount;
    avatarBtn.click();
    assert.equal(hostEl.getAttribute('data-sidebar-collapsed'), 'false', '找不到左侧按钮时不得误采信右侧栏 aria-expanded="false"');
    assert.equal(profileOpenedCount, beforeFallbackProfile + 1);

    ctrl.dispose();
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('个人主页在仅额度变化时更新账本，保持当前视图并丢弃迟到的旧响应', async t => {
  const { doc, win } = createMockDom();
  const main = doc.createElement('main');
  main.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(main);
  const scope = 'acct_1111222233334444';
  const pending = [];
  const displayed = [];
  let revision = 1, mounted = 0;
  win.renderProfileHeatmapInto = () => {
    mounted++;
    return { setQuotaLedger: data => displayed.push(data.revision) };
  };
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc, window: win, lang: 'en', tokenData: buildSampleTokenData(),
    getActiveQuotaScope: () => scope, getQuotaLedgerRevision: () => revision,
    getQuotaLedger: () => new Promise(resolve => {
      const data = { ok: true, accountScopeKey: scope, revision };
      pending.push(() => resolve(data));
    })
  });
  t.after(() => ctrl.destroy());
  const tick = () => ctrl.syncMount('en');
  tick();
  win.__agContextMeterViews.openProfileHome();
  tick();
  const before = mounted;
  assert.ok(before > 0);
  const baseline = pending.length;
  revision++;
  tick();
  tick();
  assert.equal(pending.length, baseline + 1);
  assert.equal(mounted, before);
  for (const resolve of pending.reverse()) resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(displayed, [2]);
  tick();
  assert.equal(pending.length, baseline + 1);
});
