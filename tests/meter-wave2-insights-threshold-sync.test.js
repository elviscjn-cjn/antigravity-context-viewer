'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

function createInsightsHeatmapHarness({ settings = null, theme = 'dark', now = '2026-12-10T12:00:00' } = {}) {
  const heatmapSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const docListeners = new Map();
  const winListeners = new Map();
  const lsStore = new Map();
  const RealDate = Date;
  const fixedNowMs = new RealDate(now).getTime();
  class FixedDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixedNowMs]));
    }
    static now() { return fixedNowMs; }
  }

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
      scrollTop: 0,
      scrollLeft: 0,
      dataset: {},
      ownerDocument: null,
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
      set innerHTML(v) { _html = String(v ?? ''); if (!v) el.children = []; },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get childElementCount() { return el.children.length; },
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
      getBoundingClientRect() { return { left: 240, top: 36, right: 1200, bottom: 800, width: 960, height: 764 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch._isFrag) {
          const moved = ch.children.slice();
          ch.children = [];
          for (const item of moved) el.appendChild(item);
          return ch;
        }
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      replaceChildren(...nodes) {
        for (const old of el.children) old.parentElement = null;
        el.children = [];
        for (const n of nodes) if (n) el.appendChild(n);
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
      contains(node) { return node === el || el.children.some((c) => c.contains && c.contains(node)); },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]*)")?\]/g;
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
          r = r.trim();
          if (r && r.toUpperCase() !== el.tagName) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const parts = String(sel).trim().split(/\s+/);
        const walk = (n) => {
          for (const c of n.children || []) {
            if (parts.length === 1) {
              if (c.matches && c.matches(parts[0])) out.push(c);
            } else if (c.matches && c.matches(parts[parts.length - 1])) {
              let anc = c.parentElement;
              let idx = parts.length - 2;
              while (anc && idx >= 0) {
                if (anc.matches && anc.matches(parts[idx])) idx--;
                anc = anc.parentElement;
              }
              if (idx < 0) out.push(c);
            }
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(ev, fn, opts) {
        const map = (opts === true || opts?.capture) ? capListeners : listeners;
        if (!map.has(ev)) map.set(ev, []);
        map.get(ev).push(fn);
      },
      removeEventListener(ev, fn, opts) {
        const map = (opts === true || opts?.capture) ? capListeners : listeners;
        if (!map.has(ev)) return;
        map.set(ev, map.get(ev).filter((f) => f !== fn));
      },
      dispatchEvent(ev) {
        const eventObj = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of (listeners.get(ev.type) || []).slice()) fn(eventObj);
        return true;
      },
      focus() { doc.activeElement = el; },
      click() {
        const ev = { type: 'click', target: el, preventDefault() {}, stopPropagation() {} };
        for (const fn of (listeners.get('click') || []).slice()) fn(ev);
      }
    };
    return el;
  }

  const head = mkEl('head');
  const body = mkEl('body');
  const docEl = mkEl('html');
  if (theme === 'light') {
    docEl.setAttribute('data-theme', 'light');
    body.className = 'vs';
  } else {
    docEl.setAttribute('data-theme', 'dark');
    body.className = 'vs-dark';
  }
  docEl.appendChild(head);
  docEl.appendChild(body);

  const sidebar = mkEl('aside');
  const btnPlugins = mkEl('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  const btnProjects = mkEl('button');
  btnProjects.textContent = 'Projects';
  sidebar.appendChild(btnPlugins);
  sidebar.appendChild(btnProjects);
  const mainArea = mkEl('main');
  mainArea.setAttribute('data-testid', 'main-content');
  body.appendChild(sidebar);
  body.appendChild(mainArea);

  const doc = {
    documentElement: docEl,
    head,
    body,
    activeElement: null,
    createElement: (tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createElementNS: (_ns, tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] }),
    createDocumentFragment: () => { const f = mkEl('fragment'); f._isFrag = true; return f; },
    getElementById: (id) => docEl.querySelector(`[id="${id}"]`),
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      if (!docListeners.has(ev)) return;
      docListeners.set(ev, docListeners.get(ev).filter((f) => f !== fn));
    }
  };

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 820,
    getComputedStyle(node) {
      const isLight = docEl.getAttribute('data-theme') === 'light';
      return {
        backgroundColor: isLight ? 'rgb(255, 255, 255)' : 'rgb(24, 24, 28)',
        color: isLight ? 'rgb(24, 24, 27)' : 'rgb(236, 236, 239)',
        getPropertyValue: (p) => node?.style?.getPropertyValue?.(p) || ''
      };
    },
    setTimeout: (fn) => { return 1; },
    clearTimeout() {},
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      if (!winListeners.has(ev)) return;
      winListeners.set(ev, winListeners.get(ev).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || []).slice()) fn(ev);
      return true;
    },
    _listenerCount(ev) { return (winListeners.get(ev) || []).length; }
  };
  win.__AGContextMeterSettings = settings || { uiPreferences: {} };

  const sb = {
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date: FixedDate, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON, Intl, queueMicrotask,
    computeTimelineWindow() {},
    syncTokenHistoryFromHost() {},
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
    },
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    }
  };
  vm.createContext(sb);
  vm.runInContext(heatmapSrc + '\n' + insightsSrc, sb);
  const insightsMod = sb.globalThis.AGInsightsAndViews || sb.window.AGInsightsAndViews;
  return { win, doc, docEl, body, lsStore, sb, insightsMod };
}

function buildTokenDataFromDaily(dailyEntries, todayStr = '2026-12-10', sessionsByDate = {}) {
  const dailyMap = {};
  const recentRequestLogs = [];
  for (const [dk, total] of Object.entries(dailyEntries)) {
    const sessCount = Number(sessionsByDate[dk] || (total > 0 ? 1 : 0));
    dailyMap[dk] = {
      total,
      input: Math.round(total * 0.2),
      cache: Math.round(total * 0.7),
      output: Math.round(total * 0.1),
      calls: total > 0 ? Math.max(1, sessCount * 2) : 0,
      sessions: sessCount,
      costUSD: Number(((total / 1e6) * 0.12).toFixed(4))
    };
    if (dk <= todayStr && sessCount > 0) {
      for (let s = 0; s < sessCount; s++) {
        recentRequestLogs.push({
          conversationId: `conv-${dk}-${s}`,
          date: dk,
          timestamp: Date.parse(`${dk}T10:0${s}:00Z`),
          model: 'gemini-2.5-pro',
          total: Math.round(total / sessCount),
          input: Math.round((total * 0.2) / sessCount),
          cache: Math.round((total * 0.7) / sessCount),
          output: Math.round((total * 0.1) / sessCount),
          costUSD: Number((((total / sessCount) / 1e6) * 0.12).toFixed(4))
        });
      }
    }
  }
  return {
    todayStr,
    firstUseDate: Object.keys(dailyMap).sort()[0] || todayStr,
    dailyMap,
    recentRequestLogs
  };
}

function mountInsightsPage(harness, tokenData, extraDeps = {}) {
  const { win, doc, insightsMod } = harness;
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'en',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData,
    liveState: {},
    accountState: { activeAccount: { name: 'Demo', email: 'demo@example.com' }, accounts: [] },
    ...extraDeps
  });
  ctrl.syncMount('en');
  win.dispatchEvent({ type: 'ag-open-context-details' });
  const pageEl = ctrl.getPageEl();
  const cell = (dk) => pageEl.querySelector(`.ag-ci-heat-cell[data-date="${dk}"]`);
  const legendDot = (lvl) => pageEl.querySelector(`.ag-ci-heat-legend .ag-ci-heat-cell[data-level="${lvl}"]`);
  const heatCard = () => pageEl.querySelector('[data-om-ci-heatmap="true"]');
  return { ctrl, pageEl, cell, legendDot, heatCard };
}

test('Wave 2 Slice A: Context Insights 8W heatmap follows quantile and absolute thresholds over full ledger with exact legend and hover tips', () => {
  const h = createInsightsHeatmapHarness();
  // Include 4 historical active days before the 8-week window plus 4 active days inside the window
  // Sorted positive values (8 days): 100M, 200M, 300M, 400M, 500M, 600M, 700M, 800M -> cuts [275M, 450M, 625M]
  const tokenData = buildTokenDataFromDaily({
    '2026-08-01': 100e6,
    '2026-08-02': 300e6,
    '2026-08-03': 500e6,
    '2026-08-04': 700e6,
    '2026-12-01': 200e6,
    '2026-12-02': 400e6,
    '2026-12-03': 600e6,
    '2026-12-04': 800e6
  }, '2026-12-10');

  const { ctrl, cell, legendDot, heatCard } = mountInsightsPage(h, tokenData);

  // Default quantile mode over full 8-day ledger: cuts = [275M, 450M, 625M]
  assert.equal(heatCard().getAttribute('data-threshold-mode'), 'quantile');
  assert.equal(cell('2026-12-01').getAttribute('data-level'), '1'); // 200M <= 275M
  assert.equal(cell('2026-12-02').getAttribute('data-level'), '2'); // 400M <= 450M
  assert.equal(cell('2026-12-03').getAttribute('data-level'), '3'); // 600M <= 625M
  assert.equal(cell('2026-12-04').getAttribute('data-level'), '4'); // 800M > 625M
  assert.equal(cell('2026-12-05').getAttribute('data-level'), '0'); // 0 tokens

  // 5-swatch legend carries accurate range labels and titles
  assert.equal(legendDot(0).getAttribute('data-range-label'), 'L0: 0');
  assert.equal(legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 275M');
  assert.equal(legendDot(2).getAttribute('data-range-label'), 'L2: 275M – 450M');
  assert.equal(legendDot(3).getAttribute('data-range-label'), 'L3: 450M – 625M');
  assert.equal(legendDot(4).getAttribute('data-range-label'), 'L4: > 625M');
  assert.match(legendDot(4).title, /^L4: > 625M /);

  // Cell hover details include exact tier range line
  assert.match(cell('2026-12-04').getAttribute('data-tip'), /L4: > 625M/);
  assert.match(cell('2026-12-05').getAttribute('data-tip'), /L0: 0/);

  // Live sync from Profile Home controller (Ultra preset [80, 240, 600]) updates Context Insights immediately
  const profileMount = h.doc.createElement('div');
  h.doc.body.appendChild(profileMount);
  const profileCtrl = h.win.renderProfileHeatmapInto(profileMount, tokenData, {
    firstUseDate: tokenData.firstUseDate,
    todayStr: tokenData.todayStr,
    lang: 'en'
  });
  profileCtrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [80, 240, 600] });

  assert.equal(heatCard().getAttribute('data-threshold-mode'), 'absolute');
  assert.equal(cell('2026-12-01').getAttribute('data-level'), '2'); // 200M in (80M, 240M]
  assert.equal(cell('2026-12-02').getAttribute('data-level'), '3'); // 400M in (240M, 600M]
  assert.equal(cell('2026-12-03').getAttribute('data-level'), '3'); // 600M <= 600M
  assert.equal(cell('2026-12-04').getAttribute('data-level'), '4'); // 800M > 600M
  assert.equal(legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 80M');
  assert.equal(legendDot(2).getAttribute('data-range-label'), 'L2: 80M – 240M');
  assert.equal(legendDot(3).getAttribute('data-range-label'), 'L3: 240M – 600M');
  assert.equal(legendDot(4).getAttribute('data-range-label'), 'L4: > 600M');
  assert.match(cell('2026-12-03').getAttribute('data-tip'), /L3: 240M – 600M/);

  // Exact integer M precision cutoffs work cleanly via Profile Home broadcast
  profileCtrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [199.999999, 400, 799.999999] });
  assert.equal(cell('2026-12-01').getAttribute('data-level'), '2'); // 200M > 199.999999M
  assert.equal(cell('2026-12-02').getAttribute('data-level'), '2'); // 400M <= 400M
  assert.equal(cell('2026-12-03').getAttribute('data-level'), '3'); // 600M <= 799.999999M
  assert.equal(cell('2026-12-04').getAttribute('data-level'), '4'); // 800M > 799.999999M
  assert.equal(legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 199.999999M');

  profileCtrl.destroy();
  ctrl.destroy();
});

test('Wave 2 Slice A: <4 active days fallback, tied quantiles (∅), and clock-skew future-date clamping', () => {
  // 1. <4 active days fallback -> [3M, 15M, 60M]
  const hSmall = createInsightsHeatmapHarness();
  const smallData = buildTokenDataFromDaily({
    '2026-12-01': 2e6,
    '2026-12-02': 15e6,
    '2026-12-03': 65e6,
    // Clock-skewed future date beyond today (2026-12-10): must NOT count toward >=4 active days or distort cuts
    '2026-12-12': 999e6
  }, '2026-12-10');
  const smallView = mountInsightsPage(hSmall, smallData);
  assert.equal(smallView.legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 3M');
  assert.equal(smallView.legendDot(2).getAttribute('data-range-label'), 'L2: 3M – 15M');
  assert.equal(smallView.legendDot(3).getAttribute('data-range-label'), 'L3: 15M – 60M');
  assert.equal(smallView.legendDot(4).getAttribute('data-range-label'), 'L4: > 60M');
  assert.equal(smallView.cell('2026-12-01').getAttribute('data-level'), '1');
  assert.equal(smallView.cell('2026-12-02').getAttribute('data-level'), '2');
  assert.equal(smallView.cell('2026-12-03').getAttribute('data-level'), '4');
  // Future cell clamped to data-level="0", data-future="true", disabled=true
  const futureCell = smallView.cell('2026-12-12');
  assert.ok(futureCell);
  assert.equal(futureCell.getAttribute('data-future'), 'true');
  assert.equal(futureCell.getAttribute('data-level'), '0');
  assert.equal(futureCell.disabled, true);
  smallView.ctrl.destroy();

  // 2. Tied quantiles -> empty bands ∅ with clean legend title (no trailing "Tokens")
  const hTied = createInsightsHeatmapHarness();
  const tiedData = buildTokenDataFromDaily({
    '2026-12-01': 100e6,
    '2026-12-02': 100e6,
    '2026-12-03': 100e6,
    '2026-12-04': 100e6,
    '2026-12-05': 200e6
  }, '2026-12-10');
  const tiedView = mountInsightsPage(hTied, tiedData);
  assert.equal(tiedView.cell('2026-12-01').getAttribute('data-level'), '1');
  assert.equal(tiedView.cell('2026-12-05').getAttribute('data-level'), '4');
  assert.equal(tiedView.legendDot(2).getAttribute('data-range-label'), 'L2: ∅');
  assert.equal(tiedView.legendDot(3).getAttribute('data-range-label'), 'L3: ∅');
  assert.equal(tiedView.legendDot(2).title, 'L2: ∅');
  assert.equal(tiedView.legendDot(3).title, 'L3: ∅');
  tiedView.ctrl.destroy();
});

test('Wave 2 Slice A: sessions mode stays unchanged, threshold events defer cleanly when hidden/sessions, invalid events ignored, and destroy detaches listener', () => {
  const h = createInsightsHeatmapHarness();
  const tokenData = buildTokenDataFromDaily(
    {
      '2026-12-01': 10e6,
      '2026-12-02': 20e6,
      '2026-12-03': 40e6,
      '2026-12-04': 80e6
    },
    '2026-12-10',
    {
      '2026-12-01': 1,
      '2026-12-02': 3,
      '2026-12-03': 6,
      '2026-12-04': 10
    }
  );
  const beforeListeners = h.win._listenerCount('ag-heatmap-threshold-change');
  const { ctrl, pageEl, cell, legendDot, heatCard } = mountInsightsPage(h, tokenData);
  assert.equal(h.win._listenerCount('ag-heatmap-threshold-change'), beforeListeners + 1);

  // Switch to sessions mode: uses heatLevelOf(sessions, max=10), clears token legend labels & threshold attr
  pageEl.querySelector('.ag-ci-seg-btn[data-metric="sessions"]').click();
  assert.equal(heatCard().hasAttribute('data-threshold-mode'), false);
  assert.equal(legendDot(4).hasAttribute('data-range-label'), false);
  assert.equal(legendDot(4).title, '');
  assert.equal(cell('2026-12-01').getAttribute('data-level'), '1'); // 1/10 = 0.10 -> L1
  assert.equal(cell('2026-12-02').getAttribute('data-level'), '2'); // 3/10 = 0.30 -> L2
  assert.equal(cell('2026-12-03').getAttribute('data-level'), '3'); // 6/10 = 0.60 -> L3
  assert.equal(cell('2026-12-04').getAttribute('data-level'), '4'); // 10/10 = 1.0 -> L4
  assert.doesNotMatch(cell('2026-12-04').getAttribute('data-tip'), /L4:/);

  // Dispatch threshold change while in sessions mode: no spurious DOM rebuild, stored for when switching back to tokens
  const cardBefore = heatCard();
  h.win.dispatchEvent(new h.sb.CustomEvent('ag-heatmap-threshold-change', {
    detail: { mode: 'absolute', thresholdsM: [50, 100, 200] }
  }));
  assert.ok(heatCard() === cardBefore, 'sessions mode should not rebuild DOM on token threshold event');

  // Switch back to tokens: immediately applies [50, 100, 200]
  pageEl.querySelector('.ag-ci-seg-btn[data-metric="tokens"]').click();
  assert.equal(heatCard().getAttribute('data-threshold-mode'), 'absolute');
  assert.equal(cell('2026-12-03').getAttribute('data-level'), '1'); // 40M <= 50M
  assert.equal(cell('2026-12-04').getAttribute('data-level'), '2'); // 80M in (50M, 100M]
  assert.equal(legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 50M');

  // Invalid event.detail is ignored without corrupting state or rebuilding DOM
  const cardValid = heatCard();
  h.win.dispatchEvent(new h.sb.CustomEvent('ag-heatmap-threshold-change', {
    detail: { mode: 'absolute', thresholdsM: [200, 50, 10] }
  }));
  assert.ok(heatCard() === cardValid);
  assert.equal(legendDot(1).getAttribute('data-range-label'), 'L1: >0 – 50M');

  // Destroy detaches the ag-heatmap-threshold-change listener cleanly
  ctrl.destroy();
  assert.equal(h.win._listenerCount('ag-heatmap-threshold-change'), beforeListeners);
  // Dispatching after destroy does not throw or resurrect page
  assert.doesNotThrow(() => {
    h.win.dispatchEvent(new h.sb.CustomEvent('ag-heatmap-threshold-change', {
      detail: { mode: 'absolute', thresholdsM: [1, 5, 20] }
    }));
  });
});

test('Wave 2 Slice A: buildLeftToRightHeatmapModel supports optional heatThresholdConfig in tokens mode while remaining backwards-compatible', () => {
  const h = createInsightsHeatmapHarness();
  const dailyMap = {
    '2026-12-01': { total: 2e6, sessions: 1 },
    '2026-12-02': { total: 10e6, sessions: 2 },
    '2026-12-03': { total: 40e6, sessions: 3 },
    '2026-12-04': { total: 90e6, sessions: 4 },
    '2026-12-15': { total: 999e6, sessions: 9 }
  };

  // Backwards-compatible default without heatThresholdConfig (p95 ratio)
  const legacyModel = h.insightsMod.buildLeftToRightHeatmapModel(dailyMap, {
    metric: 'tokens',
    todayStr: '2026-12-10',
    firstUseDate: '2026-12-01'
  });
  assert.equal(legacyModel.scaleSpec, null);

  // Explicit absolute thresholds [80, 240, 600]
  const absModel = h.insightsMod.buildLeftToRightHeatmapModel(dailyMap, {
    metric: 'tokens',
    todayStr: '2026-12-10',
    firstUseDate: '2026-12-01',
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [80, 240, 600] }
  });
  const dayMap = new Map();
  for (const col of absModel.columns) for (const d of col.days) dayMap.set(d.date, d);
  assert.equal(absModel.scaleSpec.mode, 'absolute');
  assert.equal(dayMap.get('2026-12-01').level, 1); // 2M <= 80M
  assert.equal(dayMap.get('2026-12-03').level, 1); // 40M <= 80M
  assert.equal(dayMap.get('2026-12-04').level, 2); // 90M in (80M, 240M]
  assert.equal(dayMap.get('2026-12-15').isFuture, true);
  assert.equal(dayMap.get('2026-12-15').level, 0);

  // Sessions metric ignores heatThresholdConfig
  const sessModel = h.insightsMod.buildLeftToRightHeatmapModel(dailyMap, {
    metric: 'sessions',
    todayStr: '2026-12-10',
    firstUseDate: '2026-12-01',
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [80, 240, 600] }
  });
  assert.equal(sessModel.scaleSpec, null);
});

test('a selected heatmap day shows the same session count as the cell when the session list is incomplete', () => {
  const h = createInsightsHeatmapHarness();
  const date = '2026-12-03';
  const data = buildTokenDataFromDaily({ [date]: 40e6 }, '2026-12-10', { [date]: 3 });
  const { ctrl, pageEl, cell } = mountInsightsPage(h, data);
  try {
    cell(date).click();
    const details = () => pageEl.querySelector('.ag-ci-heat-detail-bar').textContent;
    assert.match(details(), /3 Sessions/);
    pageEl.querySelector('.ag-ci-seg-btn[data-metric="sessions"]').click();
    assert.match(cell(date).getAttribute('aria-label'), /3 Sessions/);
    assert.match(details(), /3 Sessions/);
  } finally {
    ctrl.destroy();
  }
});

test('future-only Token data cannot move the start of the grid beyond today or change its scale', () => {
  const { insightsMod } = createInsightsHeatmapHarness();
  const opts = { metric: 'tokens', todayStr: '2026-12-10', firstUseDate: '2027-02-01',
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [3, 15, 60] } };
  const future = { '2027-02-01': { total: 900e6 } };
  const empty = insightsMod.buildLeftToRightHeatmapModel(future, opts);
  assert.equal(empty.earliestDate, opts.todayStr);
  assert.equal(empty.maxValue, 0);
  assert.ok(empty.columns.flatMap(c => c.days).some(d => d.isToday));
  const real = insightsMod.buildLeftToRightHeatmapModel({ ...future, '2026-12-08': { total: 40e6, tokens: 1 } }, opts);
  const day = real.columns.flatMap(c => c.days).find(d => d.date === '2026-12-08');
  assert.equal(real.maxValue, 40e6);
  assert.equal(day.level, 3, 'use the same total as the eight-week chart and the threshold sample');
});

test('Wave 2 Slice A: light and dark host themes preserve theme attributes and future/level cell contracts', () => {
  for (const theme of ['dark', 'light']) {
    const h = createInsightsHeatmapHarness({
      theme,
      settings: { uiPreferences: { heatThresholdConfig: { mode: 'absolute', thresholdsM: [3, 15, 60] } } }
    });
    const tokenData = buildTokenDataFromDaily({
      '2026-12-01': 2e6,
      '2026-12-02': 10e6,
      '2026-12-03': 40e6,
      '2026-12-04': 80e6,
      '2026-12-12': 500e6
    }, '2026-12-10');
    const { ctrl, pageEl, cell, legendDot } = mountInsightsPage(h, tokenData);
    assert.equal(pageEl.getAttribute('data-ag-page-theme'), theme, `theme=${theme}`);
    assert.equal(cell('2026-12-01').getAttribute('data-level'), '1', `theme=${theme}`);
    assert.equal(cell('2026-12-04').getAttribute('data-level'), '4', `theme=${theme}`);
    assert.equal(cell('2026-12-12').getAttribute('data-future'), 'true', `theme=${theme}`);
    assert.equal(cell('2026-12-12').getAttribute('data-level'), '0', `theme=${theme}`);
    assert.equal(legendDot(4).getAttribute('data-range-label'), 'L4: > 60M', `theme=${theme}`);
    ctrl.destroy();
  }
});
