'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const ctxBreakdown = require('../src/renderer/ctx-breakdown');

function sampleContext() {
  return {
    usedTokens: 320938,
    maxTokens: 512000,
    groups: [
      { label: 'System Prompt', tokens: 5706, children: [{ label: 'identity', tokens: 99 }, { label: 'artifacts', tokens: 1329 }] },
      { label: 'Mcp Tools', tokens: 524, children: [{ label: 'mcp_servers', tokens: 524 }] },
      { label: 'Subagents', tokens: 1741, children: [{ label: 'subagents', tokens: 1741 }] },
      { label: 'Skills', tokens: 10339, children: [{ label: 'skills', tokens: 10339 }] },
      { label: 'Plugins', tokens: 1632, children: [{ label: 'featured_plugins', tokens: 1632 }] },
      { label: 'Rules', tokens: 14041, children: [{ label: 'user_rules', tokens: 14041 }] },
      { label: 'Tools', tokens: 9814, children: [{ label: 'read_file', tokens: 254 }, { label: 'run_command', tokens: 510 }] },
      {
        label: 'Chat Messages',
        tokens: 277141,
        children: [
          { label: '4391: CHECKPOINT', tokens: 12226 },
          { label: '4392: PLANNER_RESPONSE', tokens: 1294 },
          { label: '4393: GENERIC', tokens: 1810 },
          { label: '3800: USER_INPUT', tokens: 410 }
        ]
      }
    ]
  };
}

test('ctx-breakdown 归一化官方分段：键名、颜色、百分比、子项排序与语言', () => {
  const view = ctxBreakdown.normalizeDbContext(sampleContext(), 'zh-CN');
  assert.ok(view);
  assert.equal(view.used, 320938);
  assert.equal(view.max, 512000);
  assert.equal(view.pct, 62.7);
  assert.equal(view.groups.length, 8);
  assert.deepEqual(view.groups.map(g => g.key), ['messages', 'rules', 'skills', 'tools', 'system', 'subagents', 'plugins', 'mcp']);
  const messages = view.groups[0];
  assert.equal(messages.label, 'Chat Messages');
  assert.equal(messages.displayLabel, '对话消息');
  assert.equal(messages.tokens, 277141);
  assert.equal(messages.pct, 86.4);
  assert.deepEqual(messages.children.map(c => c.label), [
    '4391: CHECKPOINT',
    '4393: GENERIC',
    '4392: PLANNER_RESPONSE',
    '3800: USER_INPUT'
  ]);
  assert.equal(messages.children[0].pct, 4.4);

  const en = ctxBreakdown.normalizeDbContext(sampleContext(), 'en');
  assert.equal(en.groups[0].displayLabel, 'Chat messages');
  const tw = ctxBreakdown.normalizeDbContext(sampleContext(), 'zh-TW');
  assert.equal(tw.groups.find(g => g.key === 'plugins').displayLabel, '外掛');
});

test('ctx-breakdown 缺失或空分段返回 null，部分字段缺失时用分段合计兜底', () => {
  assert.equal(ctxBreakdown.normalizeDbContext(null, 'zh-CN'), null);
  assert.equal(ctxBreakdown.normalizeDbContext({ groups: [] }, 'zh-CN'), null);
  const fallback = ctxBreakdown.normalizeDbContext({ groups: [{ label: 'Skills', tokens: 100 }, { label: 'Tools', tokens: 50 }] }, 'zh-CN');
  assert.equal(fallback.used, 150);
  assert.equal(fallback.max, null);
  assert.equal(fallback.pct, null);
  assert.equal(fallback.groups.length, 2);
});

test('ctx-breakdown 旧 7 分类映射：对话消息按类型拆分，工具与 MCP 合并', () => {
  const mapped = ctxBreakdown.mapDbContextToCategories(sampleContext());
  const byKey = new Map(mapped.items.map(it => [it.key, it]));
  assert.equal(byKey.get('system').tokens, 5706);
  assert.equal(byKey.get('skills').tokens, 10339);
  assert.equal(byKey.get('tools').tokens, 9814 + 524);
  assert.equal(byKey.get('injection').tokens, 14041 + 1632 + 1741 + 12226);
  assert.equal(byKey.get('user').tokens, 410);
  assert.equal(byKey.get('assistant').tokens, 1294 + 1810 + (277141 - 12226 - 1294 - 1810 - 410));
  assert.equal(mapped.totalTokens, 320938);
  assert.equal(mapped.actualTotal, 320938);
  assert.equal(mapped.source, 'host_db');
  assert.equal(mapped.groups.length, 8);
  assert.equal(ctxBreakdown.mapDbContextToCategories(null), null);
});

test('ctx-breakdown 子项类型判定兼容大小写与未知类型', () => {
  assert.equal(ctxBreakdown.childCategoryKey('12: USER_INPUT'), 'user');
  assert.equal(ctxBreakdown.childCategoryKey('12: CHECKPOINT'), 'injection');
  assert.equal(ctxBreakdown.childCategoryKey('12: ERROR_MESSAGE'), 'toolResults');
  assert.equal(ctxBreakdown.childCategoryKey('12: TOOL_RESULT'), 'toolResults');
  assert.equal(ctxBreakdown.childCategoryKey('12: PLANNER_RESPONSE'), 'assistant');
  assert.equal(ctxBreakdown.childCategoryKey('12: GENERIC'), 'assistant');
  assert.equal(ctxBreakdown.childCategoryKey('裸标签'), 'assistant');
});

function makeDomShim() {
  function createEl(doc, tag) {
    const el = {
      tagName: String(tag || '').toUpperCase(),
      ownerDocument: doc,
      nodeType: 1,
      children: [],
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        toggle(c, force) {
          if (force === undefined) return this._s.has(c) ? (this._s.delete(c), false) : (this._s.add(c), true);
          if (force) this._s.add(c); else this._s.delete(c);
          return Boolean(force);
        },
        contains(c) { return this._s.has(c); }
      },
      _attrs: new Map(),
      _listeners: new Map(),
      textContent: '',
      title: '',
      className: '',
      hidden: false,
      isConnected: true,
      scrollTop: 0,
      scrollHeight: 0,
      clientHeight: 0,
      setAttribute(k, v) { this._attrs.set(k, String(v)); },
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
      removeAttribute(k) { this._attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const kid of child.children) this.appendChild(kid);
          child.children = [];
          return child;
        }
        this.children.push(child);
        child.parentNode = this;
        return child;
      },
      append(...kids) { for (const k of kids) this.appendChild(k); },
      replaceChildren(...kids) { this.children = []; for (const k of kids) this.appendChild(k); },
      remove() {},
      addEventListener(type, cb) {
        const arr = this._listeners.get(type) || [];
        arr.push(cb);
        this._listeners.set(type, arr);
      },
      removeEventListener() {},
      dispatch(type, ev = {}) {
        for (const cb of (this._listeners.get(type) || [])) cb({ target: this, preventDefault() {}, stopPropagation() {}, ...ev });
      },
      cloneNode(deep) {
        const copy = createEl(doc, this.tagName);
        copy.className = this.className;
        copy.textContent = this.textContent;
        copy.title = this.title;
        for (const [k, v] of this._attrs) copy._attrs.set(k, v);
        for (const c of this.classList._s) copy.classList.add(c);
        if (deep) for (const kid of this.children) copy.appendChild(kid && kid.cloneNode ? kid.cloneNode(true) : kid);
        return copy;
      },      querySelector() { return null; },
      querySelectorAll() { return []; },
      getRootNode() { return doc; }
    };
    return el;
  }
  const doc = {
    nodeType: 9,
    createElement(tag) { return createEl(doc, tag); },
    createElementNS(_ns, tag) { return createEl(doc, tag); },
    createDocumentFragment() { const f = createEl(doc, 'fragment'); f.nodeType = 11; return f; },
    getElementById() { return null; },
    querySelector() { return null; },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; }
  };
  doc.head = createEl(doc, 'head');
  doc.body = createEl(doc, 'body');
  doc.defaultView = null;
  return doc;
}

function textOf(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.textContent || '');
  if (node.textContent) return String(node.textContent);
  return (node.children || []).map(textOf).join('');
}
function walkElements(root, visit) {
  for (const child of root.children || []) {
    if (!child || child.nodeType === 3) continue;
    visit(child);
    walkElements(child, visit);
  }
}

test('上下文 Tab 当前上下文卡：官方分组堆叠条、hover 弱化与点击展开子项', () => {
  const fsMod = require('node:fs');
  const pathMod = require('node:path');
  const vm = require('node:vm');
  const doc = makeDomShim();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    document: doc,
    navigator: { clipboard: { writeText() {} } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const breakdownSrc = fsMod.readFileSync(pathMod.join(__dirname, '..', 'src/renderer/ctx-breakdown.js'), 'utf8');
  const inspectorSrc = fsMod.readFileSync(pathMod.join(__dirname, '..', 'src/renderer/context-inspector.js'), 'utf8');
  vm.runInContext(`${breakdownSrc}\n${inspectorSrc}\n;globalThis.__renderInspector = renderContextInspectorInto;`, sandbox);

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const data = {
    dbContext: sampleContext(),
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    sessionCalls: [],
    breakdown: { items: [] }
  };
  const ctrl = sandbox.__renderInspector(container, data, { lang: 'zh-CN', active: true });
  assert.ok(ctrl && typeof ctrl.update === 'function');

  function collect() {
    const found = { segs: [], legend: [], header: null, kids: null };
    let card = null;
    walkElements(container, (el) => {
      if (el.getAttribute('data-om-ctx-card') === 'current-context') card = el;
    });
    assert.ok(card, '当前上下文卡存在');
    const visit = (el) => {
      const cls = String(el.className || '');
      if (cls.includes('om-ctx-og-legend')) found.legendHost = el;
      if (cls.includes('om-ctx-og-item')) found.legend.push(el);
      if (cls === 'om-ctx-seg') found.segs.push(el);
      if (cls.includes('om-ctx-card-title') && (!found.header)) found.header = el.textContent;
      if (el.getAttribute('data-om-og-kids')) found.kids = el;
      for (const child of el.children || []) if (child && child.nodeType !== 3) visit(child);
    };
    visit(card);
    return found;
  }

  let seen = collect();
  assert.equal(seen.segs.length, 8, '八个官方分段各占一段');
  assert.equal(seen.legend.length, 8, '图例与分段一一对应');
  assert.match(seen.header || '', /320\.9k \/ 512\.0k/i, '标题显示真实已用与窗口');
  const messagesItem = seen.legend.find(el => el.getAttribute('data-om-og-key') === 'messages');
  assert.ok(messagesItem);
  assert.match(textOf(messagesItem), /对话消息/);
  assert.match(textOf(messagesItem), /86\.4%/);

  messagesItem.dispatch('mouseenter');
  seen = collect();
  const dimmed = seen.segs.filter(el => el.classList.contains('is-dim'));
  const hit = seen.segs.filter(el => el.classList.contains('is-hit'));
  assert.equal(dimmed.length, 7, '非命中分段弱化');
  assert.equal(hit.length, 1, '命中分段高亮');
  assert.equal(hit[0].getAttribute('data-om-og-key'), 'messages');
  messagesItem.dispatch('mouseleave');

  messagesItem.dispatch('click');
  seen = collect();
  assert.ok(seen.kids, '点击图例展开子项列表');
  assert.equal(seen.kids.getAttribute('data-om-og-kids'), 'messages');
  assert.equal(seen.kids.children.length, 4);
  assert.match(textOf(seen.kids.children[0]), /CHECKPOINT/);

  const reopened = seen.legend.find(el => el.getAttribute('data-om-og-key') === 'messages');
  reopened.dispatch('click');
  assert.equal(collect().kids, null, '再次点击收起子项');

  const legacy = doc.createElement('div');
  doc.body.appendChild(legacy);
  sandbox.__renderInspector(legacy, {
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [{ key: 'system', tokens: 300 }, { key: 'assistant', tokens: 700 }] }
  }, { lang: 'zh-CN', active: true });
  let legacyLegend = 0;
  walkElements(legacy, (el) => { if (String(el.className || '').includes('om-ctx-og-item')) legacyLegend += 1; });
  assert.equal(legacyLegend, 0, '无真实分段时退回既有 7 分类 chips');
});

function loadInspectorSandbox() {
  const fsMod = require('node:fs');
  const pathMod = require('node:path');
  const vm = require('node:vm');
  const doc = makeDomShim();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    document: doc,
    navigator: { clipboard: { writeText() {} } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const breakdownSrc = fsMod.readFileSync(pathMod.join(__dirname, '..', 'src/renderer/ctx-breakdown.js'), 'utf8');
  const inspectorSrc = fsMod.readFileSync(pathMod.join(__dirname, '..', 'src/renderer/context-inspector.js'), 'utf8');
  vm.runInContext(`${breakdownSrc}\n${inspectorSrc}\n;globalThis.__renderInspector = renderContextInspectorInto;`, sandbox);
  return { doc, sandbox };
}

test('上下文时间线：指标切换、压缩里程碑标记与滚轮锚点缩放', () => {
  const { doc, sandbox } = loadInspectorSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const calls = [
    { callId: 'c1', stepIndex: 1, turnIndex: 1, inputTokens: 1000, cacheReadTokens: 4000, outputTokens: 200, durationSec: 4.2, ttftSec: 1.1, streamingTps: 48.5, timestamp: 1700000000000 },
    { callId: 'c2', stepIndex: 2, turnIndex: 1, inputTokens: 1200, cacheReadTokens: 6000, outputTokens: 300, durationSec: 9.6, ttftSec: 1.4, streamingTps: 31.2, timestamp: 1700000009000 },
    { callId: 'c3', stepIndex: 3, turnIndex: 2, inputTokens: 900, cacheReadTokens: 8000, outputTokens: 250, durationSec: 6.1, ttftSec: 0.9, streamingTps: 41, timestamp: 1700000015000 }
  ];
  sandbox.__renderInspector(container, {
    calls,
    contextChangeEvents: [{ type: 'compact', stepIndex: 2 }],
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [] }
  }, { lang: 'zh-CN', active: true });

  function find(pred) {
    let hit = null;
    walkElements(container, (el) => { if (!hit && pred(el)) hit = el; });
    return hit;
  }
  const chartEl = () => find((el) => String(el.className || '').includes('om-ctx-timeline-chart'));

  let chart = chartEl();
  assert.ok(chart, '时间线图表存在');
  assert.equal(chart.getAttribute('data-om-timeline-metric'), 'tokens');
  assert.equal(chart.getAttribute('data-om-timeline-zoom'), '1');

  const bars = [];
  walkElements(chart, (el) => { if (el.getAttribute('data-om-timeline-bar') === 'true') bars.push(el); });
  assert.equal(bars.length, 3, '三个请求各一根柱');
  const marked = bars.filter((el) => el.children.some((c) => c.getAttribute && c.getAttribute('data-om-bar-mark') === 'compact'));
  assert.equal(marked.length, 1, '压缩事件在对应柱上留里程碑标记');

  const durationBtn = find((el) => String(el.className || '').includes('om-ctx-seg-btn') && textOf(el) === '耗时');
  assert.ok(durationBtn, '存在耗时指标按钮');
  durationBtn.dispatch('click');
  chart = chartEl();
  assert.equal(chart.getAttribute('data-om-timeline-metric'), 'duration', '切换指标后重绘');
  const durationStacks = [];
  walkElements(chart, (el) => { if (String(el.className || '').includes('om-ctx-tbar-stack')) durationStacks.push(el); });
  assert.equal(durationStacks.length, 3);
  assert.equal(durationStacks[0].children.length, 1, '非 token 指标使用单色柱');

  chart.dispatch('wheel', { deltaY: -300, clientX: 12 });
  const zoomAfterWheel = Number(chart.getAttribute('data-om-timeline-zoom'));
  assert.ok(zoomAfterWheel > 1, '滚轮向上放大');
  const zoomBtn = find((el) => String(el.className || '').includes('om-ctx-zoom-btn'));
  assert.ok(zoomBtn);
  assert.match(textOf(zoomBtn), new RegExp(`^×${zoomAfterWheel.toFixed(1).replace('.', '\\.')}$`), '缩放按钮显示当前倍率');

  chart.dispatch('wheel', { deltaY: 300, clientX: 12 });
  assert.ok(Number(chart.getAttribute('data-om-timeline-zoom')) < zoomAfterWheel, '滚轮向下缩小');

  chart.dispatch('wheel', { deltaY: -600, clientX: 12 });
  zoomBtn.dispatch('click');
  assert.equal(chart.getAttribute('data-om-timeline-zoom'), '1', '点击复位回到 1 倍');
  chart.dispatch('keydown', { key: '+' });
  assert.ok(Number(chart.getAttribute('data-om-timeline-zoom')) > 1, '+ 键步进放大');
  chart.dispatch('keydown', { key: '0' });
  assert.equal(chart.getAttribute('data-om-timeline-zoom'), '1', '0 键复位');
});

test('ctx-breakdown treemap：面积守恒、不越界、不重叠、键完整', () => {
  const W = 320;
  const H = 160;
  const items = [
    { key: 'messages', tokens: 277141 },
    { key: 'rules', tokens: 14041 },
    { key: 'skills', tokens: 10339 },
    { key: 'tools', tokens: 9814 },
    { key: 'system', tokens: 5706 },
    { key: 'subagents', tokens: 1741 },
    { key: 'plugins', tokens: 1632 },
    { key: 'mcp', tokens: 524 }
  ];
  const rects = ctxBreakdown.layoutTreemap(items, { width: W, height: H });
  assert.equal(rects.length, items.length);
  assert.deepEqual(new Set(rects.map(r => r.key)), new Set(items.map(i => i.key)));

  const area = rects.reduce((sum, r) => sum + r.w * r.h, 0);
  assert.ok(Math.abs(area - W * H) <= W * H * 0.01, `面积守恒, got ${area}`);
  for (const r of rects) {
    assert.ok(r.x >= -0.01 && r.y >= -0.01, '左上不越界');
    assert.ok(r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01, '右下不越界');
    assert.ok(r.w >= 0 && r.h >= 0, '宽高非负');
  }
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(overlapW <= 0.5 || overlapH <= 0.5, `矩形 ${a.key}/${b.key} 不重叠`);
    }
  }

  assert.deepEqual(ctxBreakdown.layoutTreemap([], { width: W, height: H }), []);
  assert.deepEqual(ctxBreakdown.layoutTreemap([{ key: 'a', tokens: 0 }], { width: W, height: H }), []);
  const single = ctxBreakdown.layoutTreemap([{ key: 'only', tokens: 10 }], { width: 100, height: 50 });
  assert.equal(single.length, 1);
  assert.equal(Math.round(single[0].w), 100);
  assert.equal(Math.round(single[0].h), 50);
});

test('上下文浏览器：官方分段列表、子项分页与 treemap 切换', () => {
  const { doc, sandbox } = loadInspectorSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const manyChildren = Array.from({ length: 60 }, (_, i) => ({ label: `step-${i + 1}: GENERIC`, tokens: 100 + i }));
  const dbContext = {
    usedTokens: 5000,
    maxTokens: 20000,
    groups: [
      { label: 'Chat Messages', tokens: 2400, children: manyChildren },
      { label: 'Skills', tokens: 1200, children: [{ label: 'skills', tokens: 1200 }] },
      { label: 'Tools', tokens: 900, children: [{ label: 'read_file', tokens: 900 }] }
    ]
  };
  sandbox.__renderInspector(container, {
    dbContext,
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [] }
  }, { lang: 'zh-CN', active: true });

  function findAll(pred) {
    const hits = [];
    walkElements(container, (el) => { if (pred(el)) hits.push(el); });
    return hits;
  }
  const browserCard = findAll((el) => el.getAttribute('data-om-ctx-card') === 'browser')[0];
  assert.ok(browserCard, '浏览器卡存在');
  const official = findAll((el) => el.getAttribute('data-om-browser-official') === 'true')[0];
  assert.ok(official, '官方分段区存在');

  const groupRows = findAll((el) => el.getAttribute('data-om-official-group'));
  assert.equal(groupRows.length, 3, '三个官方分组各一行');

  const messagesRow = findAll((el) => el.getAttribute('data-om-official-group') === 'messages')[0];
  const messagesHdr = findAll((el) => el.className === 'om-ctx-tree-hdr' && el.getAttribute('aria-expanded') === 'false')
    .find((el) => textOf(el).includes('对话消息'));
  assert.ok(messagesHdr, '对话消息分组可展开');
  messagesHdr.dispatch('click');
  let kidRows = findAll((el) => el.className === 'om-ctx-official-kid');
  assert.equal(kidRows.length, 40, '默认展开 40 条子项');
  const more = findAll((el) => el.getAttribute('data-om-official-more') === 'messages')[0];
  assert.ok(more, '超过上限出现显示更多');
  assert.match(textOf(more), /20/);
  more.dispatch('click');
  kidRows = findAll((el) => el.className === 'om-ctx-official-kid');
  assert.equal(kidRows.length, 60, '显示更多后补齐剩余子项');

  const treemapBtn = findAll((el) => el.className.includes('om-ctx-seg-btn') && textOf(el) === '方块图')[0];
  assert.ok(treemapBtn, '存在方块图切换');
  treemapBtn.dispatch('click');
  const cells = findAll((el) => el.getAttribute('data-om-treemap-key'));
  assert.equal(cells.length, 3, 'treemap 三块');
  const map = findAll((el) => el.getAttribute('data-om-browser-treemap') === 'true')[0];
  assert.ok(map, 'treemap 容器存在');
  const bigCell = cells.find((el) => el.getAttribute('data-om-treemap-key') === 'messages');
  assert.ok(bigCell);
  assert.match(bigCell.style.width || '', /%$/, '按百分比定位');
  bigCell.dispatch('click');
  kidRows = findAll((el) => el.className === 'om-ctx-official-kid');
  assert.ok(kidRows.length >= 40, '点击方块展开该组子项');

  const plain = doc.createElement('div');
  doc.body.appendChild(plain);
  sandbox.__renderInspector(plain, {
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [{ key: 'system', tokens: 100 }] }
  }, { lang: 'zh-CN', active: true });
  let officialInPlain = 0;
  walkElements(plain, (el) => { if (el.getAttribute('data-om-browser-official') === 'true') officialInPlain += 1; });
  assert.equal(officialInPlain, 0, '无真实分段时不出现官方区块');
});

test('单步明细卡：选中请求展示该步官方分段与子项', () => {
  const { doc, sandbox } = loadInspectorSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const calls = [
    { callId: 'c1', stepIndex: 1, turnIndex: 1, inputTokens: 4000, cacheReadTokens: 800, outputTokens: 200, durationSec: 4, timestamp: 1700000000000 },
    { callId: 'c2', stepIndex: 2, turnIndex: 1, inputTokens: 5000, cacheReadTokens: 700, outputTokens: 300, durationSec: 6, timestamp: 1700000009000 },
    { callId: 'c3', stepIndex: 3, turnIndex: 2, inputTokens: 6000, cacheReadTokens: 900, outputTokens: 400, durationSec: 7, timestamp: 1700000018000 }
  ];
  const contextByStep = [
    {
      stepIndex: 1,
      usedTokens: 5000,
      maxTokens: 20000,
      groups: [
        { label: 'Tools', tokens: 2000, children: [{ label: 'read_file', tokens: 1200 }, { label: 'run_command', tokens: 800 }] },
        { label: 'Skills', tokens: 1000, children: [] }
      ]
    },
    {
      stepIndex: 2,
      usedTokens: 6000,
      maxTokens: 20000,
      groups: [{ label: 'Rules', tokens: 3000, children: [] }]
    },
    {
      stepIndex: 3,
      usedTokens: 7000,
      maxTokens: 20000,
      groups: []
    }
  ];
  sandbox.__renderInspector(container, {
    calls,
    contextByStep,
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [] }
  }, { lang: 'zh-CN', active: true });

  function findByAttr(attr, val) {
    let hit = null;
    walkElements(container, (el) => { if (!hit && el.getAttribute(attr) === val) hit = el; });
    return hit;
  }
  let block = findByAttr('data-om-step-real-context', '3');
  assert.ok(block, '默认选中最后一步并显示该步真实用量');
  assert.match(textOf(block), /官方分段/);
  assert.match(textOf(block), /7\.0k/);
  assert.ok(findByAttr('data-om-step-real-nogroups', 'true'), '该步无分段构成时给出说明而不编造');

  const barTwo = findByAttr('data-om-step-idx', '2');
  assert.ok(barTwo, '存在第二步柱子');
  barTwo.dispatch('click');
  block = findByAttr('data-om-step-real-context', '2');
  assert.ok(block, '点击后切到第二步分段');
  assert.match(textOf(block), /Rules/);
  assert.match(textOf(block), /6\.0k/);

  const barOne = findByAttr('data-om-step-idx', '1');
  assert.ok(barOne, '存在第一步柱子');
  barOne.dispatch('click');
  block = findByAttr('data-om-step-real-context', '1');
  assert.ok(block, '点击后切到第一步分段');
  assert.match(textOf(block), /Tools/);
  assert.match(textOf(block), /read_file/);
  assert.match(textOf(block), /5\.0k/);

  const plain = doc.createElement('div');
  doc.body.appendChild(plain);
  sandbox.__renderInspector(plain, {
    calls,
    timeline: { turns: [], fileActivities: [], commandExecutions: [] },
    breakdown: { items: [] }
  }, { lang: 'zh-CN', active: true });
  let realBlocks = 0;
  walkElements(plain, (el) => { if (el.getAttribute('data-om-step-real-context')) realBlocks += 1; });
  assert.equal(realBlocks, 0, '无按步官方数据时不显示该区块');
});
