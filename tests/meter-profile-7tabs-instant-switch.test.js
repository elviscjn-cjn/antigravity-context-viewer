'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const insightsMod = require('../src/renderer/insights-and-views.js');
const uiFeedbackMod = require('../src/renderer/ui-feedback.js');

function createMockDomWithGeometry({ withGeometry = true } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    let _offsetLeft = 0;
    let _offsetTop = 0;
    let _offsetWidth = 0;
    let _offsetHeight = 0;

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
      clientWidth: 960,
      get offsetLeft() {
        if (!withGeometry) return 0;
        if (_offsetLeft) return _offsetLeft;
        if (!el.parentElement) return 0;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? idx * 84 : 0;
      },
      set offsetLeft(v) { _offsetLeft = Number(v) || 0; },
      get offsetTop() { return withGeometry ? _offsetTop : 0; },
      set offsetTop(v) { _offsetTop = Number(v) || 0; },
      get offsetWidth() {
        if (!withGeometry) return 0;
        if (_offsetWidth) return _offsetWidth;
        return el.tagName === 'BUTTON' ? 78 : 640;
      },
      set offsetWidth(v) { _offsetWidth = Number(v) || 0; },
      get offsetHeight() {
        if (!withGeometry) return 0;
        if (_offsetHeight) return _offsetHeight;
        return el.tagName === 'BUTTON' ? 28 : 34;
      },
      set offsetHeight(v) { _offsetHeight = Number(v) || 0; },
      style: new Proxy({}, {
        set(t, k, v) { t[k] = String(v); styleMap.set(k, String(v)); return true; },
        get(t, k) {
          if (k === 'setProperty') return (p, v) => { t[p] = String(v); styleMap.set(p, String(v)); };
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
      getBoundingClientRect() { return { left: 10, top: 20, right: 970, bottom: 720, width: 960, height: 700 }; },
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
      replaceChildren(...nodes) {
        for (const c of el.children) c.parentElement = null;
        el.children = [];
        for (const n of nodes) {
          if (n) el.appendChild(n);
        }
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
          const chain = p.replace(/>/g, ' ').split(/\s+/).filter(Boolean);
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
        const isCap = capture === true || (capture && typeof capture === 'object' && capture.capture === true);
        const map = isCap ? capListeners : listeners;
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn, capture) {
        const isCap = capture === true || (capture && typeof capture === 'object' && capture.capture === true);
        (isCap ? capListeners : listeners).get(type)?.delete(fn);
      },
      dispatchEvent(evObj) {
        const type = String(evObj?.type || '');
        const bubbles = evObj?.bubbles !== false && type !== 'pointerleave' && type !== 'mouseleave';
        const chain = [];
        let cur = el;
        while (cur) { chain.unshift(cur); cur = cur.parentElement || cur.host; }
        const ev = {
          ...evObj,
          type,
          target: evObj?.target || el,
          composedPath: () => [...chain].reverse(),
          stopped: false,
          preventDefault() {},
          stopPropagation() { this.stopped = true; }
        };
        for (const fn of (docListeners.get(`${type}:capture`) || [])) fn(ev);
        for (const node of chain) {
          for (const fn of (node._capListeners?.get(type) || [])) fn(ev);
          if (ev.stopped) return true;
        }
        const targets = bubbles ? [...chain].reverse() : [el];
        for (const node of targets) {
          for (const fn of (node._listeners?.get(type) || [])) fn(ev);
          if (ev.stopped) return true;
        }
        if (bubbles) {
          for (const fn of (docListeners.get(type) || [])) fn(ev);
        }
        return true;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', bubbles: true });
      },
      _listeners: listeners,
      _capListeners: capListeners
    };
    return el;
  }

  const head = mkEl('head');
  const body = mkEl('body');
  const doc = {
    nodeType: 9,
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
      const isCap = capture === true || (capture && typeof capture === 'object' && capture.capture === true);
      const k = isCap ? `${type}:capture` : type;
      if (!docListeners.has(k)) docListeners.set(k, new Set());
      docListeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capture) {
      const isCap = capture === true || (capture && typeof capture === 'object' && capture.capture === true);
      docListeners.get(isCap ? `${type}:capture` : type)?.delete(fn);
    }
  };
  head.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    innerWidth: 1280,
    innerHeight: 820,
    getComputedStyle: () => ({ position: 'relative', backgroundColor: 'rgb(24, 26, 32)', fontSize: '13px', fontWeight: '400' }),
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

function buildRichTokenFixture() {
  return {
    todayStr: '2026-12-22',
    firstUseDate: '2026-11-01',
    revision: 'rev-1',
    dailyMap: {
      '2026-12-19': { total: 220000, costUSD: 0.9, sessions: 2, steps: 9 },
      '2026-12-20': { total: 360000, costUSD: 1.5, sessions: 3, steps: 14 },
      '2026-12-21': { total: 420000, costUSD: 1.8, sessions: 4, steps: 18 },
      '2026-12-22': { total: 600000, costUSD: 2.6, sessions: 5, steps: 22 }
    },
    dailyMapBySource: {
      all: {
        '2026-12-19': { total: 220000, costUSD: 0.9, sessions: 2, steps: 9 },
        '2026-12-20': { total: 360000, costUSD: 1.5, sessions: 3, steps: 14 },
        '2026-12-21': { total: 420000, costUSD: 1.8, sessions: 4, steps: 18 },
        '2026-12-22': { total: 600000, costUSD: 2.6, sessions: 5, steps: 22 }
      },
      desktop: {
        '2026-12-21': { total: 320000, costUSD: 1.3, sessions: 3, steps: 12 },
        '2026-12-22': { total: 450000, costUSD: 1.9, sessions: 4, steps: 16 }
      },
      cli: {
        '2026-12-21': { total: 100000, costUSD: 0.5, sessions: 1, steps: 6 },
        '2026-12-22': { total: 150000, costUSD: 0.7, sessions: 1, steps: 6 }
      }
    },
    dailyModelMapBySource: {
      all: {
        '2026-12-22': {
          'gemini-4-carbon': { input: 240000, cache: 520000, output: 80000, total: 600000, calls: 22, costUSD: 2.6 }
        }
      },
      cli: {
        '2026-12-22': {
          'gemini-4-neon': { input: 60000, cache: 70000, output: 20000, total: 150000, calls: 6, costUSD: 0.7 }
        }
      }
    },
    recentRequestLogs: [
      { modelLabel: 'Gemini 4 Carbon', date: '2026-12-22 10:12', source: 'desktop', accountScopeKey: 'elvis@example.com', totalTokens: 450000, costUSD: 1.9 },
      { modelLabel: 'Gemini 4 Neon CLI', date: '2026-12-22 11:05', source: 'cli', accountScopeKey: 'elvis@example.com', totalTokens: 150000, costUSD: 0.7 }
    ],
    crossSessionInsights: {
      summary: {
        totalTokens: 1600000,
        inputTokens: 480000,
        cacheReadTokens: 920000,
        outputTokens: 200000,
        apiCostUSD: 6.8,
        sessionCount: 14,
        activeDaysCount: 4,
        toolCalls: 38
      },
      sessions: [
        {
          id: 'sess-desktop-1',
          title: '重构个人主页 7 页签瞬时切换',
          project: 'antigravity-context-viewer',
          model: 'gemini-4-carbon',
          effort: 'high',
          source: 'desktop',
          totalTokens: 1350000,
          inputTokens: 400000,
          cacheReadTokens: 800000,
          outputTokens: 150000,
          costUSD: 5.6,
          durationMs: 14200,
          updatedAt: '2026-12-22T09:00:00Z'
        },
        {
          id: 'sess-cli-1',
          title: 'CLI 性能基准采样',
          project: 'antigravity-context-viewer',
          model: 'gemini-4-neon',
          effort: 'high',
          source: 'cli',
          totalTokens: 250000,
          inputTokens: 80000,
          cacheReadTokens: 120000,
          outputTokens: 50000,
          costUSD: 1.2,
          durationMs: 6800,
          updatedAt: '2026-12-22T11:00:00Z'
        }
      ],
      topTools: [{ name: 'patch', count: 24 }],
      topProjects: [{ name: 'antigravity-context-viewer', tokens: 1600000, sessions: 2 }]
    }
  };
}

test('1. 通用 GPU 磁性滑块增强器：pointerover/mouseover 动态追随、pointerleave 消隐、批量读后纯写与 JSDOM 零宽度兜底', async () => {
  // (A) 真实几何环境：先一次性批量读 offset*，再纯写 style，且打上 data-glider-ready="true"
  const { doc } = createMockDomWithGeometry({ withGeometry: true });
  const seg = doc.createElement('div');
  seg.className = 'ag-ph-seg';
  const opsLog = [];
  const btns = ['tokens', 'models', 'cost'].map((k, idx) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'ag-ph-seg-btn';
    b.setAttribute('aria-pressed', idx === 0 ? 'true' : 'false');
    b.textContent = k;
    Object.defineProperty(b, 'offsetLeft', {
      get() { opsLog.push('read:offsetLeft'); return idx * 92 + 2; }
    });
    Object.defineProperty(b, 'offsetTop', {
      get() { opsLog.push('read:offsetTop'); return 2; }
    });
    Object.defineProperty(b, 'offsetWidth', {
      get() { opsLog.push('read:offsetWidth'); return 88; }
    });
    Object.defineProperty(b, 'offsetHeight', {
      get() { opsLog.push('read:offsetHeight'); return 28; }
    });
    seg.appendChild(b);
    return b;
  });
  doc.body.appendChild(seg);

  const ctrl = uiFeedbackMod.attachMagneticSegmentedGlider(seg, '.ag-ph-seg-btn');
  assert.ok(ctrl, '必须返回磁性滑块控制器');

  const hoverPill = seg.querySelector('.ag-seg-hover-pill');
  const activePill = seg.querySelector('.ag-seg-active-pill');
  assert.ok(hoverPill, '必须挂载 .ag-seg-hover-pill 悬停追随层');
  assert.ok(activePill, '必须挂载 .ag-seg-active-pill 选中弹性主滑块层');
  assert.equal(seg.getAttribute('data-glider-ready'), 'true', '测量到 offsetWidth > 0 时必须打上 data-glider-ready="true"');
  assert.equal(activePill.style.transform, 'translate3d(2px, 2px, 0)');
  assert.equal(activePill.style.opacity, '1');

  // 检验悬停时严格批量读取几何后再写入 style（零 Layout Thrashing）
  opsLog.length = 0;
  const origHoverStyle = hoverPill.style;
  hoverPill.style = new Proxy(origHoverStyle, {
    set(t, k, v) {
      opsLog.push(`write:${String(k)}`);
      t[k] = v;
      return true;
    }
  });

  btns[1].dispatchEvent({ type: 'pointerover', bubbles: true });
  assert.equal(hoverPill.getAttribute('data-hover-active'), 'true');
  assert.equal(hoverPill.getAttribute('data-hover-index'), '1');
  assert.equal(hoverPill.style.opacity, '1');
  assert.equal(hoverPill.style.transform, 'translate3d(94px, 2px, 0)');

  const firstWriteIdx = opsLog.findIndex((x) => x.startsWith('write:'));
  const lastReadIdx = opsLog.reduce((acc, x, i) => (x.startsWith('read:') ? i : acc), -1);
  assert.ok(firstWriteIdx > lastReadIdx && lastReadIdx >= 0, `严禁读写交错触发 Layout Thrashing: ${opsLog.join(' -> ')}`);

  // mouseover 到第 3 个按钮平滑更新位置
  btns[2].dispatchEvent({ type: 'mouseover', bubbles: true });
  assert.equal(hoverPill.getAttribute('data-hover-index'), '2');
  assert.equal(hoverPill.style.transform, 'translate3d(186px, 2px, 0)');
  assert.equal(hoverPill.style.opacity, '1');

  // pointerleave 离开滑块栏时自然消隐
  seg.dispatchEvent({ type: 'pointerleave', bubbles: false });
  assert.equal(hoverPill.getAttribute('data-hover-active'), 'false');
  assert.equal(hoverPill.style.opacity, '0');

  // 点击切换选中项后微任务同步主滑块位置
  btns[0].setAttribute('aria-pressed', 'false');
  btns[2].setAttribute('aria-pressed', 'true');
  btns[2].click();
  await Promise.resolve();
  assert.equal(activePill.getAttribute('data-active-index'), '2');
  assert.equal(activePill.style.transform, 'translate3d(186px, 2px, 0)');

  // (B) JSDOM 零宽度环境（offsetWidth === 0）：不挂 data-glider-ready，保留原按钮 [aria-pressed="true"] 背景兜底
  const { doc: docZero } = createMockDomWithGeometry({ withGeometry: false });
  const segZero = docZero.createElement('div');
  segZero.className = 'ag-ph-seg';
  const b0 = docZero.createElement('button');
  b0.className = 'ag-ph-seg-btn';
  b0.setAttribute('aria-pressed', 'true');
  b0.textContent = 'Tab0';
  segZero.appendChild(b0);
  uiFeedbackMod.attachMagneticSegmentedGlider(segZero, '.ag-ph-seg-btn');
  assert.equal(segZero.getAttribute('data-glider-ready'), null, 'offsetWidth === 0 时必须保留按钮自身静态背景兜底');
});

test('2. 个人主页 7 大子页签连续切换：按钮与外壳 100% 常驻、方向感知 data-slide-dir、二次往返 <10ms 秒切与增量刷新', () => {
  const { doc, win } = createMockDomWithGeometry({ withGeometry: true });
  const sidebar = doc.createElement('aside');
  const navBtn = doc.createElement('button');
  navBtn.textContent = 'Customizations';
  sidebar.appendChild(navBtn);
  const main = doc.createElement('main');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(main);

  let cacheMountCount = 0;
  let cacheDestroyCount = 0;
  let cacheUpdates = [];
  let planMountCount = 0;
  let planDestroyCount = 0;
  let billingMountCount = 0;
  let billingDestroyCount = 0;
  let billingRenderCount = 0;
  let heatmapMountCount = 0;
  let heatmapDestroyCount = 0;
  let heatmapUpdateCount = 0;

  win.renderProfileHeatmapInto = (mountEl, data, opts) => {
    if (mountEl.__omProfileHmCtrl) {
      heatmapUpdateCount += 1;
      mountEl.__omProfileHmCtrl.lastData = data;
      mountEl.__omProfileHmCtrl.lastOpts = opts;
      return mountEl.__omProfileHmCtrl;
    }
    heatmapMountCount += 1;
    const hmNode = doc.createElement('div');
    hmNode.className = 'om-hm-wrap';
    mountEl.appendChild(hmNode);
    const hmCtrl = {
      lastData: data,
      lastOpts: opts,
      getSelectedDate: () => '2026-12-22',
      setQuotaLedger: () => {},
      update(nextData, nextOpts) {
        heatmapUpdateCount += 1;
        this.lastData = nextData;
        this.lastOpts = nextOpts;
      },
      destroy() {
        heatmapDestroyCount += 1;
        delete mountEl.__omProfileHmCtrl;
      }
    };
    mountEl.__omProfileHmCtrl = hmCtrl;
    return hmCtrl;
  };

  const tokenData = buildRichTokenFixture();
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData,
    accountState: {
      activeAccount: { email: 'elvis@example.com', name: 'Elvis', accountScopeKey: 'elvis@example.com', isActive: true },
      accounts: [{ email: 'elvis@example.com', name: 'Elvis', accountScopeKey: 'elvis@example.com', isActive: true }]
    },
    getPlanStatus: () => ({ email: 'elvis@example.com', tierKey: 'ultra', tierName: 'Google AI Ultra (20x)', priceMode: 'preset', currency: 'USD', actualPricePaid: 249.99 }),
    mountCacheRecords: (mountEl, opts) => {
      cacheMountCount += 1;
      const tbl = doc.createElement('div');
      tbl.setAttribute('data-test-cache-table', opts.source);
      mountEl.appendChild(tbl);
      return {
        update(nextOpts) {
          cacheUpdates.push(nextOpts);
          tbl.setAttribute('data-test-cache-table', nextOpts.source);
        },
        destroy() { cacheDestroyCount += 1; }
      };
    },
    mountPlanEditor: (mountEl) => {
      planMountCount += 1;
      const ed = doc.createElement('div');
      ed.setAttribute('data-test-plan-editor', '1');
      mountEl.appendChild(ed);
      return {
        destroy() { planDestroyCount += 1; }
      };
    },
    usageBillingCenter: {
      mount(slotEl) {
        billingMountCount += 1;
        billingRenderCount += 1;
        const ub = doc.createElement('div');
        ub.className = 'ub-mock-root';
        slotEl.appendChild(ub);
        return {
          render() { billingRenderCount += 1; },
          destroy() { billingDestroyCount += 1; }
        };
      }
    }
  });

  ctrl.syncMount('zh-CN');
  ctrl.openProfileHome({ subtab: 'tokens' });

  const profileEl = doc.getElementById('ag-profile-home-page');
  assert.ok(profileEl && !profileEl.hidden, '个人主页必须成功挂载并显示');

  const subTabsBar = profileEl.querySelector('[data-om-ph-subtabs="true"]');
  const srcSegBar = profileEl.querySelector('[data-om-ph-source-seg="true"]');
  const heroEl = profileEl.querySelector('.ag-ph-hero');
  const stripEl = profileEl.querySelector('[data-ag-ph-core-strip="true"]');
  const ctrlRightEl = profileEl.querySelector('.ag-ph-ctrl-right');
  const stageEl = profileEl.querySelector('.ag-ph-subview-stage');

  assert.ok(subTabsBar && stageEl, '必须存在常驻 7 页签滑块栏与 .ag-ph-subview-stage 保活舞台');
  assert.ok(subTabsBar.querySelector('.ag-seg-hover-pill'), '7 页签滑块栏必须包含 .ag-seg-hover-pill');
  assert.ok(subTabsBar.querySelector('.ag-seg-active-pill'), '7 页签滑块栏必须包含 .ag-seg-active-pill');
  assert.ok(srcSegBar.querySelector('.ag-seg-hover-pill') && srcSegBar.querySelector('.ag-seg-active-pill'), '来源筛选胶囊栏必须同样挂载双层滑块');

  const expectedTabs = ['tokens', 'models', 'cost', 'requests', 'cache', 'plan', 'usage-billing'];
  const initialBtns = expectedTabs.map((sk) => profileEl.querySelector(`[data-om-ph-subtab="${sk}"]`));
  assert.equal(initialBtns.every(Boolean), true, '7 大子页签按钮必须全部存在');

  // 指针悬停测试：在 7 页签按钮间移动指针触发动态追随，移出隐藏
  const subHoverPill = subTabsBar.querySelector('.ag-seg-hover-pill');
  initialBtns[2].dispatchEvent({ type: 'pointerover', bubbles: true });
  assert.equal(subHoverPill.getAttribute('data-hover-active'), 'true');
  const hoverTransform2 = subHoverPill.style.transform;
  initialBtns[5].dispatchEvent({ type: 'mouseover', bubbles: true });
  assert.notEqual(subHoverPill.style.transform, hoverTransform2, '悬停到不同页签时 .ag-seg-hover-pill 必须平滑更新 translate3d 位移');
  subTabsBar.dispatchEvent({ type: 'pointerleave', bubbles: false });
  assert.equal(subHoverPill.style.opacity, '0', 'pointerleave 后悬停底块必须隐藏');

  // 第 1 轮正向遍历全部 7 大页签：校验向右方向 data-slide-dir="right"、外壳 100% 常驻、usage-billing 仅隐藏头部不拆壳
  for (let i = 1; i < expectedTabs.length; i++) {
    const sk = expectedTabs[i];
    initialBtns[i].click();
    assert.equal(profileEl.getAttribute('data-om-profile-subtab'), sk);
    const activePane = stageEl.querySelector(`[data-ag-ph-pane="${sk}"]`);
    assert.ok(activePane && !activePane.hidden, `${sk} 槽位必须显示`);
    assert.equal(activePane.getAttribute('data-slide-dir'), 'right', `向右切至 ${sk} 必须标记 data-slide-dir="right"`);
    for (const other of expectedTabs) {
      if (other !== sk) {
        assert.equal(stageEl.querySelector(`[data-ag-ph-pane="${other}"]`).hidden, true, `非激活槽位 ${other} 必须隐藏保活`);
      }
    }
    if (sk === 'usage-billing') {
      assert.equal(heroEl.hidden, true, 'usage-billing 页签应隐藏 hero');
      assert.equal(stripEl.hidden, true, 'usage-billing 页签应隐藏 5 胶囊条');
      assert.equal(ctrlRightEl.hidden, true, 'usage-billing 页签应隐藏右侧来源筛选栏');
    } else {
      assert.equal(heroEl.hidden, false);
      assert.equal(stripEl.hidden, false);
      assert.equal(ctrlRightEl.hidden, false);
    }
  }

  // 验证 7 个按钮与顶层外壳引用 100% 未被销毁重建，且各重型子控制器零 destroy
  const afterFirstPassBtns = expectedTabs.map((sk) => profileEl.querySelector(`[data-om-ph-subtab="${sk}"]`));
  for (let i = 0; i < expectedTabs.length; i++) {
    assert.equal(afterFirstPassBtns[i], initialBtns[i], `页签按钮 ${expectedTabs[i]} 实例必须 100% 常驻不销毁`);
  }
  assert.equal(profileEl.querySelector('[data-om-ph-subtabs="true"]'), subTabsBar, '7 页签滑块容器必须 100% 常驻');
  assert.equal(heatmapDestroyCount, 0, '切页期间严禁销毁热力图实例');
  assert.equal(cacheDestroyCount, 0, '切页期间严禁销毁缓存记录表格实例');
  assert.equal(billingDestroyCount, 0, '切页期间严禁销毁计费中心实例');

  // 记录各槽位首子节点引用，准备第 2 轮反向 + 正向往返保活秒切测速
  const paneFirstChildSnapshot = Object.fromEntries(
    expectedTabs.map((sk) => [sk, stageEl.querySelector(`[data-ag-ph-pane="${sk}"]`).firstChild])
  );

  const switchDurationsMs = [];
  // 反向切回 tokens：校验 data-slide-dir="left"
  for (let i = expectedTabs.length - 2; i >= 0; i--) {
    const sk = expectedTabs[i];
    const t0 = performance.now();
    initialBtns[i].click();
    const dt = performance.now() - t0;
    switchDurationsMs.push({ to: sk, dir: 'left', ms: Number(dt.toFixed(3)) });
    const activePane = stageEl.querySelector(`[data-ag-ph-pane="${sk}"]`);
    assert.equal(activePane.getAttribute('data-slide-dir'), 'left', `向左切回 ${sk} 必须标记 data-slide-dir="left"`);
    assert.equal(activePane.firstChild, paneFirstChildSnapshot[sk], `${sk} 保活命中时严禁重建内部 DOM`);
    assert.ok(dt < 10, `保活切页至 ${sk} 耗时必须 < 10ms，实测 ${dt.toFixed(3)}ms`);
  }
  // 再次正向往返测速
  for (let i = 1; i < expectedTabs.length; i++) {
    const sk = expectedTabs[i];
    const t0 = performance.now();
    initialBtns[i].click();
    const dt = performance.now() - t0;
    switchDurationsMs.push({ to: sk, dir: 'right', ms: Number(dt.toFixed(3)) });
    const activePane = stageEl.querySelector(`[data-ag-ph-pane="${sk}"]`);
    assert.equal(activePane.firstChild, paneFirstChildSnapshot[sk], `${sk} 二次正向保活命中时严禁重建内部 DOM`);
    assert.ok(dt < 10, `保活切页至 ${sk} 耗时必须 < 10ms，实测 ${dt.toFixed(3)}ms`);
  }

  const avgMs = switchDurationsMs.reduce((s, x) => s + x.ms, 0) / switchDurationsMs.length;
  const maxMs = Math.max(...switchDurationsMs.map((x) => x.ms));
  console.log(`[7-Tab Keep-Alive Benchmark] count=${switchDurationsMs.length}, avg=${avgMs.toFixed(3)}ms, max=${maxMs.toFixed(3)}ms`);

  assert.equal(heatmapMountCount, 1, '热力图整个往返周期只挂载 1 次');
  assert.equal(cacheMountCount, 1, '缓存记录表格整个往返周期只挂载 1 次');
  assert.equal(billingMountCount, 1, '计费中心整个往返周期只挂载 1 次');

  // 切换 profileSourceFilter ('cli')：验证数据变化后核心胶囊条与子页正确增量刷新
  initialBtns[0].click(); // tokens
  const totalBefore = profileEl.querySelector('[data-stat-key="totalTokens"] .ag-ph-stat-val').textContent;
  profileEl.querySelector('[data-om-ph-source="cli"]').click();
  const totalAfterCli = profileEl.querySelector('[data-stat-key="totalTokens"] .ag-ph-stat-val').textContent;
  assert.notEqual(totalAfterCli, totalBefore, '切换 CLI 来源后顶部总 Token 统计必须立即更新');
  assert.equal(totalAfterCli, '250.0K', 'CLI 来源总 Token 必须精确匹配 CLI 会话与日账本');
  assert.ok(heatmapUpdateCount >= 1, '切换来源后已保活的热力图应就地增量 update 而非销毁重建');
  assert.equal(heatmapDestroyCount, 0);

  initialBtns[4].click(); // cache
  assert.equal(cacheDestroyCount, 0, '切换来源后切入缓存记录子页应就地 update 而非销毁重建');
  assert.equal(cacheUpdates.length, 1);
  assert.equal(cacheUpdates[0].source, 'cli');

  // 关闭个人主页时统一销毁释放全部保活子控制器
  ctrl.closeProfileHome();
  assert.equal(heatmapDestroyCount, 1, 'closeProfileHome 时必须统一销毁释放热力图实例');
  assert.equal(cacheDestroyCount, 1, 'closeProfileHome 时必须统一销毁释放缓存表格实例');
  assert.equal(billingDestroyCount, 1, 'closeProfileHome 时必须统一销毁释放计费中心实例');

  ctrl.destroy();
});

test('3. 去冗余毛玻璃保性能审计：个人主页、分段滑块栏与高频重绘面板容器零冗余 backdrop-filter: blur', () => {
  const rootDir = path.resolve(__dirname, '..');
  const insightsSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const billingSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
  const heatmapSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'heatmap.js'), 'utf8');
  const uiFeedbackSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'styles.css'), 'utf8');

  assert.doesNotMatch(insightsSrc, /backdrop-filter\s*:\s*blur\(/i, 'insights-and-views.js 严禁存在拖慢切页的 backdrop-filter: blur');
  assert.doesNotMatch(billingSrc, /backdrop-filter\s*:\s*blur\(/i, 'usage-billing-center.js 严禁存在冗余 backdrop-filter: blur');
  assert.doesNotMatch(heatmapSrc, /backdrop-filter\s*:\s*blur\(/i, 'heatmap.js 严禁存在冗余 backdrop-filter: blur');
  assert.doesNotMatch(uiFeedbackSrc, /backdrop-filter\s*:\s*blur\(/i, 'ui-feedback.js 通用滑块层严禁叠加 backdrop-filter: blur');

  // 校验 styles.css 中完整会话大面板卡片 (.fsp-card)、顶栏 (.fsp-topchrome) 与抽屉遮罩 (.fsp-drawer-backdrop) 已移除高开销毛玻璃
  const fspCardDynRule = stylesSrc.match(/#panel\[data-panel-docked="true"\]\s*\.fsp-card\s*\{[^}]*\}/);
  assert.ok(fspCardDynRule, '必须存在停靠完整面板 .fsp-card 分层表面规则');
  assert.doesNotMatch(fspCardDynRule[0], /backdrop-filter\s*:\s*blur\(/i, '.fsp-card 高频重绘卡片严禁使用 backdrop-filter: blur');

  const fspBackdropRule = stylesSrc.match(/\.fsp-drawer-backdrop\s*\{[^}]*\}/);
  assert.ok(fspBackdropRule, '必须存在 .fsp-drawer-backdrop 规则');
  assert.doesNotMatch(fspBackdropRule[0], /backdrop-filter\s*:\s*blur\(/i, '.fsp-drawer-backdrop 大面积遮罩严禁使用 backdrop-filter: blur');
});
