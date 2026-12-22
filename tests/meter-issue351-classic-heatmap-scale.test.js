'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

function createHeatmapVmHarness({ settings, save, width = 720 } = {}) {
  const fullSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const colors = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const restore = colors.slice(colors.indexOf('function restoreAppearancePreferences('), colors.indexOf('function clampNum('));
  const winListeners = new Map();
  const lsStore = new Map();

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const styleMap = new Map();
    let _text = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      title: '',
      value: '',
      type: '',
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
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      getBoundingClientRect() { return { width, height: 120, top: 0, left: 0, right: width, bottom: 120 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch._isFrag) {
          const moved = ch.children.slice();
          ch.children = [];
          for (const c of moved) el.appendChild(c);
          return ch;
        }
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      replaceChildren(...nodes) {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatchEvent(ev) {
        for (const fn of (listeners.get(ev.type) || [])) fn(ev);
        return true;
      },
      focus() { doc.activeElement = el; },
      click() {
        for (const fn of (listeners.get('click') || [])) fn({ stopPropagation() {}, preventDefault() {}, target: el });
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          const attrRe = /\[([^\]=*^]+)(?:="([^"]*)")?\]/g;
          let m;
          let matchedAny = false;
          while ((m = attrRe.exec(part)) !== null) {
            matchedAny = true;
            const actual = el.getAttribute(m[1]);
            if (actual === null) return false;
            if (m[2] !== undefined && actual !== m[2]) return false;
          }
          const classMatches = [...part.matchAll(/\.([\w-]+)/g)];
          for (const cm of classMatches) {
            matchedAny = true;
            if (!el.className.split(/\s+/).includes(cm[1])) return false;
          }
          return matchedAny;
        });
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            if (ch.matches && ch.matches(sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }

  const head = mkEl('head');
  const body = mkEl('body');
  const docEl = mkEl('html');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const doc = {
    documentElement: docEl,
    head,
    body,
    createElement: (tag) => mkEl(tag),
    createElementNS: (_ns, tag) => mkEl(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || ''), children: [] }),
    createDocumentFragment: () => { const f = mkEl('fragment'); f._isFrag = true; return f; },
    getElementById: (id) => docEl.querySelector(`[id="${id}"]`)
  };
  const win = {
    document: doc,
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      if (!winListeners.has(ev)) return;
      winListeners.set(ev, winListeners.get(ev).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  win.__AGContextMeterSettings = settings || { uiPreferences: {} };
  const sb = {
    computeTimelineWindow() {}, syncTokenHistoryFromHost() {},
    saveSettingsPayloadBridge: save,
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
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
  vm.runInContext(fullSrc + '\nconst customColorsUserEditSeq = 0;\n' + restore, sb);
  return { win, doc, lsStore, sb };
}

function openChart(harness, values = [80e6, 140e6, 220e6, 310e6, 420e6, 560e6, 720e6, 850e6]) {
  const { win, doc } = harness;
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);
  const dailyMap = Object.fromEntries(values.map((total, i) => [
    '2026-12-' + String(i + 1).padStart(2, '0'), { total }
  ]));
  const dates = { firstUseDate: '2026-12-01', todayStr: '2026-12-10' };
  const ctrl = win.renderProfileHeatmapInto(mount, { ...dates, dailyMap }, { ...dates, lang: 'en' });
  const q = selector => mount.querySelector(selector);
  const fields = () => mount.querySelectorAll('[data-om-hm-threshold-input]');
  const legend = i => q('[data-om-hm-legend-lvl="' + i + '"]');
  const cell = day => q('[data-om-hm-cell][data-date="2026-12-0' + day + '"]');
  return { mount, ctrl, q, fields, legend, cell };
}

test('#351: fixed cutoffs survive a change, another change and a new renderer at token precision', () => {
  const h = createHeatmapVmHarness();
  const { q, ctrl, fields, legend, cell } = openChart(h, [1, 1234567, 1234568, 1234599, 9876543, 9876544]);
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();
  const exact = [1.234567, 1.234599, 9.876543];
  fields().forEach((input, i) => { input.value = String(exact[i]); });
  fields()[2].dispatchEvent({ type: 'change' });
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), exact);
  assert.deepEqual(fields().map(input => input.value), exact.map(String));
  fields()[1].dispatchEvent({ type: 'change' });
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), exact);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(i => cell(i).getAttribute('data-level')), ['1', '1', '2', '2', '3', '4']);
  assert.match(legend(2).title, /1\.234567M.*1\.234599M/);
  const fresh = createHeatmapVmHarness({ settings: JSON.parse(JSON.stringify(h.win.__AGContextMeterSettings)) });
  assert.equal(fresh.lsStore.size, 0);
  const other = openChart(fresh);
  assert.deepEqual(Array.from(other.ctrl.getHeatThresholdConfig().thresholdsM), exact);
  assert.equal(other.ctrl.getHeatThresholdConfig().mode, 'absolute');
  other.ctrl.destroy();
  ctrl.destroy();
});

test('#351: drafts preview locally, commit once and never overwrite a valid cutoff on error', () => {
  const saves = [];
  const h = createHeatmapVmHarness({ save: payload => saves.push(payload.uiPreferences.heatThresholdConfig) });
  const { ctrl, fields, legend, q, cell } = openChart(h, [2e6, 6e6, 16e6, 60e6]);
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();
  assert.equal(saves.length, 1);
  const input = fields()[0];
  input.value = '1.5';
  input.dispatchEvent({ type: 'input' });
  assert.equal(cell(1).getAttribute('data-level'), '2');
  assert.match(legend(1).title, /1\.5M/);
  assert.equal(ctrl.getHeatThresholdConfig().thresholdsM[0], 3);
  assert.equal(saves.length, 1);
  for (const value of ['', '1,5M', '1,5', '15', '0', '-1', '0.0000001', 'Infinity', '1e-3']) {
    input.value = value;
    input.dispatchEvent({ type: 'input' });
    input.dispatchEvent({ type: 'change' });
    assert.ok(fields()[0] === input, 'keep the original field and its selection');
    assert.equal(input.value, value);
    assert.equal(input.getAttribute('aria-invalid'), 'true', value);
    assert.match(q('[role="alert"]').textContent, /increasing/);
    assert.equal(cell(1).getAttribute('data-level'), '1', 'revert the preview');
    assert.equal(saves.length, 1);
  }
  q('[data-om-hm-threshold-preset="standard"]').click();
  assert.equal(fields()[0].value, '3');
  assert.equal(q('[role="alert"]').textContent, '');
  assert.equal(saves.length, 1);
  input.value = '0.000001';
  input.dispatchEvent({ type: 'input' });
  input.dispatchEvent({ type: 'change' });
  input.dispatchEvent({ type: 'change' });
  assert.ok(fields()[0] === input);
  assert.notEqual(input.getAttribute('aria-invalid'), 'true');
  assert.equal(q('[role="alert"]').textContent, '');
  assert.equal(saves.length, 2);
  assert.deepEqual(Array.from(saves[1].thresholdsM), [0.000001, 15, 60]);
  assert.equal(legend(1).getAttribute('data-range-label'), 'L1: >0 – 1');
  for (const value of ['1,500,000', '1500K', '1.5M', '0.0015B']) {
    input.value = value;
    input.dispatchEvent({ type: 'change' });
    assert.equal(input.value, '1.5');
  }
  assert.equal(saves.length, 3);
  ctrl.destroy();
});


test('#351: quartiles, ties, zeros and small samples agree with cells and the drawer', () => {
  for (const [amounts, levels, cuts] of [
    [[100, 200, 300, 400, 500, 600, 700, 800, 900], '111223344', [300, 500, 700]],
    [[0, 100, 100, 100, 100], '03333', [50, 85, 115]],
    [[100, 100, 100, 100, 200], '11114', [100, 100, 100]],
    [[0, 3, 15, 60], '0123', [3, 15, 60]],
    [[0, 0], '00', [3, 15, 60]]
  ]) {
    const { ctrl, q, cell, legend } = openChart(createHeatmapVmHarness(), amounts.map(v => v * 1e6));
    q('[data-om-hm-palette-toggle]').click();
    const spec = ctrl.getState().classicScaleSpec;
    assert.deepEqual(Array.from(spec.cuts), cuts.map(n => n * 1e6));
    for (let i = 0; i < amounts.length; i++) {
      assert.equal(cell(i + 1).getAttribute('data-level'), levels[i]);
      assert.equal(cell(i + 1).getAttribute('data-heat-color'), legend(levels[i]).style.background);
    }
    for (let i = 0; i < 5; i++) {
      const label = q('[data-om-hm-lvl-range="' + i + '"]').textContent;
      assert.equal(legend(i).getAttribute('data-range-label'), 'L' + i + ': ' + label);
      if ((i === 2 || i === 3) && cuts[i - 2] === cuts[i - 1]) assert.equal(label, '∅');
    }
    ctrl.destroy();
  }
});

test('#351: every daily and tier view shares the unified scale and legend colors while non-daily views stay clean', () => {
  const { ctrl, q, legend, mount } = openChart(createHeatmapVmHarness(), [1e8, 2e8, 3e8, 4e8, 5e8, 6e8]);
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();
  q('[data-om-hm-threshold-preset="ultra"]').click();

  const dailyAndTierViews = [
    ['day', 'daily_classic', () => q('[data-om-hm-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-cell][data-date="2026-12-09"]')],
    ['day', 'daily_1', () => q('[data-om-hm-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-cell][data-date="2026-12-09"]')],
    ['day', 'daily_2', () => q('[data-om-hm-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-cell][data-date="2026-12-09"]')],
    ['week', 'weekly_1', () => q('[data-om-hm-week-day-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-week-day-cell][data-date="2026-12-09"]')],
    ['week', 'weekly_2', () => q('[data-om-hm-week-day-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-week-day-cell][data-date="2026-12-09"]')],
    ['all', 'cum_3', () => q('[data-om-hm-water-cell][data-date="2026-12-03"]'), () => q('[data-om-hm-water-cell][data-date="2026-12-09"]')],
    ['all', 'cum_4', () => q('[data-om-v-time-cell][data-date="2026-12-03"]'), () => q('[data-om-v-time-cell][data-date="2026-12-09"]')]
  ];
  for (const [range, subview, getMid, getZero] of dailyAndTierViews) {
    ctrl.setRange(range);
    ctrl.setSubview(range, subview);
    assert.ok(q('[data-om-hm-threshold-bar]'), subview);
    assert.equal(q('[data-om-hm-lvl-range="4"]').textContent, '> 600M', subview);
    assert.equal(legend(4).getAttribute('data-range-label'), 'L4: > 600M', subview);
    assert.match(legend(4).title, /600M/, subview);
    // 300M under Ultra [80, 240, 600] -> L3; 0 -> L0
    const mid = getMid();
    const zero = getZero();
    assert.ok(mid && zero, subview);
    assert.equal(mid.getAttribute('data-level'), '3', subview);
    assert.equal(mid.getAttribute('data-heat-color'), legend(3).style.background, subview);
    assert.equal(mid.hasAttribute('data-quantile-level'), false, subview);
    if (subview !== 'daily_classic') {
      assert.equal(mid.style.backgroundColor, 'var(--om-hm-lvl-3)', subview);
    }
    assert.equal(zero.getAttribute('data-level'), '0', subview);
    assert.equal(zero.getAttribute('data-heat-color'), legend(0).style.background, subview);
  }

  for (const [range, subview] of [
    ['month', null],
    ['year', 'yearly_1'],
    ['year', 'yearly_2'],
    ['all', 'cum_1'],
    ['all', 'cum_2']
  ]) {
    ctrl.setRange(range);
    if (subview) ctrl.setSubview(range, subview);
    const label = subview || range;
    assert.ok(!q('[data-om-hm-threshold-bar]'), label);
    assert.ok(!q('[data-om-hm-lvl-range]'), label);
    assert.ok(legend(4) && !legend(4).hasAttribute('data-range-label'), label);
    assert.doesNotMatch(legend(4).title, /600M/, label);
  }
  ctrl.destroy();
});


test('#351: the settings store keeps only valid v1 thresholds and preserves unrelated preferences', t => {
  const collector = require('../lib/meter-collector');
  const targetDir = path.join(require('node:os').tmpdir(), 'thresholds-' + require('node:crypto').randomUUID() + '.json');
  t.after(() => { if (fs.existsSync(targetDir)) fs.unlinkSync(targetDir); });
  const save = (heatThresholdConfig, extra) => collector.savePluginSettings({
    uiPreferences: { heatThresholdConfig, ...extra }
  }, { targetDir });
  const load = () => collector.getPluginSettings({ targetDir }).uiPreferences;
  const valid = { mode: 'absolute', thresholdsM: [1.234567, 1.234599, 500] };
  assert.ok(save({ ...valid, extra: 'ignore' }, { heatPreset: 'red' }).ok);
  assert.deepEqual(load().heatThresholdConfig, valid);
  for (const bad of [null, {}, { ...valid, mode: 'unknown' }, ...[
    [Symbol('bad'), 2, 4], [1n, 2, 4], [2, 1, 4], [1, 1, 2], [0, 2, 4], [1, 2, 3, 4], [0.0000001, 2, 4], [1, 2, 1e15], [true, 2, 3]
  ].map(thresholdsM => ({ mode: 'absolute', thresholdsM }))]) {
    assert.ok(save(bad, { heatPreset: 'blue' }).ok);
    assert.deepEqual(load().heatThresholdConfig, valid);
    assert.equal(load().heatPreset, 'blue');
  }
  const stored = collector.loadCustomPlanSettings(targetDir);
  stored.uiPreferences.heatThresholdConfig = { mode: 'absolute', thresholdsM: [5, 1, 2] };
  assert.ok(collector.saveCustomPlanSettings(stored, targetDir));
  assert.equal(load().heatThresholdConfig, undefined);
});

test('#351: recovery ignores corrupt boot preferences or a corrupt cache without losing valid data', () => {
  const key = 'ag_heat_threshold_config_v1';
  const good = { mode: 'absolute', thresholdsM: [1, 2, 3] };
  const bad = { mode: 'absolute', thresholdsM: [10, 1, 2] };
  for (const [boot, cache, expected] of [
    [bad, JSON.stringify(good), good],
    [good, '{', good],
    [good, JSON.stringify({ ...good, thresholdsM: [2, 3, 4] }), good],
    [bad, '{', { mode: 'quantile', thresholdsM: [3, 15, 60] }]
  ]) {
    const h = createHeatmapVmHarness({ settings: { uiPreferences: { heatThresholdConfig: boot } } });
    h.lsStore.set(key, cache);
    const { ctrl } = openChart(h);
    assert.deepEqual(JSON.parse(JSON.stringify(ctrl.getHeatThresholdConfig())), expected);
    ctrl.destroy();
  }
});

test('#351: mode and cutoff edits reach each mounted calendar once and detach on destroy', () => {
  const saves = [];
  const h = createHeatmapVmHarness({ save: p => saves.push(p) });
  const a = openChart(h);
  const b = openChart(h);
  a.q('[data-om-hm-palette-toggle]').click();
  const renders = [0, 0];
  for (const [i, chart] of [a, b].entries()) {
    const wrap = chart.mount.children[0];
    const replace = wrap.replaceChildren.bind(wrap);
    wrap.replaceChildren = (...children) => { renders[i]++; replace(...children); };
  }
  a.q('[data-om-hm-threshold-mode="absolute"]').click();
  assert.deepEqual(renders, [1, 1]);
  assert.equal(saves.length, 1);
  a.q('[data-om-hm-threshold-preset="ultra"]').click();
  assert.deepEqual(renders, [1, 2]);
  assert.equal(b.legend(4).getAttribute('data-range-label'), 'L4: > 600M');
  a.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [1, 1, 2] });
  a.ctrl.setHeatThresholdConfig(a.ctrl.getHeatThresholdConfig());
  assert.deepEqual(renders, [1, 2]);
  assert.equal(saves.length, 2);
  a.fields()[0].value = '85';
  a.fields()[0].dispatchEvent({ type: 'input' });
  assert.deepEqual(renders, [1, 2]);
  a.fields()[0].dispatchEvent({ type: 'change' });
  assert.deepEqual(renders, [1, 3]);
  assert.equal(b.ctrl.getHeatThresholdConfig().thresholdsM[0], 85);
  b.ctrl.destroy();
  a.ctrl.setHeatThresholdConfig({ mode: 'quantile', thresholdsM: [1, 2, 3] });
  assert.deepEqual(renders, [2, 3]);
  assert.equal(saves.length, 4);
  a.ctrl.destroy();
});


test('#351: a late settings response seeds an empty port only before a user edit, and writes are serialized', async () => {
  const saves = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const h = createHeatmapVmHarness({ save: payload => {
    saves.push(payload.uiPreferences.heatThresholdConfig);
    if (saves.length === 1) return pending;
    return { ok: true };
  } });
  const a = openChart(h);
  const restore = () => h.sb.restoreAppearancePreferences({
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [80, 240, 600] }
  });
  restore();
  assert.equal(a.legend(4).getAttribute('data-range-label'), 'L4: > 600M');
  assert.equal(saves.length, 0);
  for (const n of [10, 11, 12]) a.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [n, 15, 20] });
  restore();
  // restoreSettingsFromHost replaces the boot object after the appearance
  // hook, even if its request started before the last edit.
  h.win.__AGContextMeterSettings = { uiPreferences: {
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [80, 240, 600] }
  } };
  const b = openChart(h);
  assert.equal(b.ctrl.getHeatThresholdConfig().thresholdsM[0], 12);
  assert.equal(saves.length, 1);
  finish({ ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saves.map(x => x.thresholdsM[0]), [10, 12]);
  const c = openChart(h);
  assert.equal(c.ctrl.getHeatThresholdConfig().thresholdsM[0], 12);
  assert.equal(h.sb.omHmLoadHeatThresholdConfig().thresholdsM[0], 12);
  assert.equal(h.win.__AGContextMeterSettings.uiPreferences.heatThresholdConfig.thresholdsM[0], 12);
  restore();
  assert.equal(c.ctrl.getHeatThresholdConfig().thresholdsM[0], 80);
  a.ctrl.destroy();
  b.ctrl.destroy();
  c.ctrl.destroy();
});

test('#351: the compact panel follows cutoffs, language and view changes, including its first paint', () => {
  const h = createHeatmapVmHarness();
  const { doc, sb } = h;
  const els = {};
  for (const id of ['h-grid-cols', 'h-months', ...[0, 1, 2, 3, 4].map(i => 'heat-leg-' + i)]) {
    els[id] = doc.createElement('div');
  }
  const map = {};
  for (let i = 1; i <= 8; i++) map['2026-12-0' + i] = { total: i * 100e6 };
  const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const start = new Date(2026, 0, 1);
  const end = addDays(start, 363);
  const palette = ['#999999', '#111111', '#222222', '#333333', '#444444'];
  Object.assign(sb, {
    el: id => els[id],
    ANTIGRAVITY_TOKEN_DATA: { dailyMap: map },
    getEffectiveHeatmapScale: () => palette,
    getLvl: () => 4,
    getContinuousHeatColor: () => '#abcdef',
    t: key => key === 'composer.daily.rowTokens' ? 'Tokens' : sb.currentPanelLanguage + ' ' + key,
    currentPanelLanguage: 'en',
    activeHeatView: 'daily',
    addDays,
    formatLocalYmd: sb.omHmFormatYmd,
    computeTimelineWindow: () => ({ today: end, winStart: start, winEnd: end, totalDays: 364 }),
    updateSummaryBar() {}, hidePopover() {}, updateHeatTabThumb() {}, renderHeatmapWeekly() {}
  });
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const render = main.slice(main.indexOf('  function renderActiveHeatView('), main.indexOf('  function switchHeatView('));
  vm.runInContext(render, sb);
  // The bundled cold start calls switchHeatView before module constants run.
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  vm.runInNewContext('renderHeatmapGrid();\n' + source + '\nfunction updateSummaryBar() {}', { ...sb });
  sb.renderActiveHeatView();
  const legend = els['heat-leg-4'];
  const first = els['h-grid-cols'].querySelector('[data-date="2026-12-01"]');
  assert.equal(first.style.backgroundColor, palette[1]);
  assert.equal(first.getAttribute('data-level'), '1');
  assert.match(legend.title, /^en .*625M Tokens/);
  const chart = openChart(h);
  chart.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [80, 240, 600] });
  assert.equal(first.style.backgroundColor, palette[2]);
  assert.match(legend.title, /^en .*600M Tokens/);
  sb.currentPanelLanguage = 'ja';
  sb.renderActiveHeatView();
  assert.match(legend.title, /^ja .*600M Tokens/);
  sb.activeHeatView = 'weekly';
  sb.renderActiveHeatView();
  assert.equal(legend.hasAttribute('data-range-label'), false);
  assert.equal(legend.title, 'ja colors.lvl4Title');
  sb.activeHeatView = 'daily';
  sb.renderActiveHeatView();
  assert.match(legend.title, /600M Tokens/);
  chart.ctrl.setHeatThresholdConfig({ mode: 'quantile', thresholdsM: [3, 15, 60] });
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = Object.fromEntries([1, 1, 1, 1, 8].map((total, i) =>
    ['2026-12-0' + (i + 1), { total: total * 1e6 }]));
  sb.renderActiveHeatView();
  assert.match(els['heat-leg-2'].title, /· ∅$/u);
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = { '2026-12-01': { total: 1e6 } };
  sb.renderActiveHeatView();
  assert.equal(first.style.backgroundColor, '#abcdef');
  assert.equal(legend.hasAttribute('data-range-label'), false);
  chart.ctrl.destroy();
});

test('#351: a cutoff after a palette change uses current colors, live-syncs weekly peers and leaves non-daily peers mounted', () => {
  const h = createHeatmapVmHarness();
  const a = openChart(h, [2e6, 6e6, 16e6, 60e6]);
  const bWeek = openChart(h, [2e6, 6e6, 16e6, 60e6]);
  const bMonth = openChart(h, [2e6, 6e6, 16e6, 60e6]);
  bWeek.ctrl.setRange('week');
  bMonth.ctrl.setRange('month');
  const beforeMonth = bMonth.legend(4);
  a.q('[data-om-hm-palette-toggle]').click();
  a.q('[data-om-hm-threshold-mode="absolute"]').click();
  const blue = a.legend(2).style.background;
  a.q('[data-om-hm-preset="green"]').click();
  const green = a.legend(2).style.background;
  assert.notEqual(blue, green);
  a.fields()[0].value = '1.5';
  a.fields()[0].dispatchEvent({ type: 'input' });
  assert.equal(a.cell(1).getAttribute('data-heat-color'), green);
  a.fields()[0].dispatchEvent({ type: 'change' });
  assert.equal(bWeek.ctrl.getHeatThresholdConfig().thresholdsM[0], 1.5);
  assert.equal(bWeek.legend(1).getAttribute('data-range-label'), 'L1: >0 – 1.5M');
  assert.equal(bWeek.q('[data-om-hm-week-day-cell][data-date="2026-12-01"]').getAttribute('data-level'), '2');
  assert.equal(bMonth.ctrl.getHeatThresholdConfig().thresholdsM[0], 1.5);
  assert.ok(bMonth.legend(4) === beforeMonth);
  bMonth.ctrl.setRange('day');
  assert.equal(bMonth.legend(1).getAttribute('data-range-label'), 'L1: >0 – 1.5M');
  a.ctrl.destroy();
  bWeek.ctrl.destroy();
  bMonth.ctrl.destroy();
});

test('#351: keyboard focus follows the selected mode, presets replace a draft without committing it, and IME Enter is ignored', () => {
  const saves = [];
  const h = createHeatmapVmHarness({ save: p => saves.push(p) });
  const { q, ctrl, fields } = openChart(h);
  q('[data-om-hm-palette-toggle]').click();
  const mode = name => q('[data-om-hm-threshold-mode="' + name + '"]');
  mode('absolute').focus();
  mode('absolute').click();
  assert.ok(h.doc.activeElement === mode('absolute'));
  const input = fields()[0];
  input.focus();
  input.value = '1.75';
  input.dispatchEvent({ type: 'input' });
  input.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  assert.equal(saves.length, 1);
  const preset = q('[data-om-hm-threshold-preset="ultra"]');
  let prevented = false;
  preset.dispatchEvent({ type: 'mousedown', button: 0, preventDefault() { prevented = true; } });
  if (!prevented) input.dispatchEvent({ type: 'change' });
  preset.click();
  assert.equal(saves.length, 2);
  assert.deepEqual(fields().map(x => x.value), ['80', '240', '600']);
  assert.ok(fields()[0] === input);
  assert.ok(h.doc.activeElement === preset);
  input.focus();
  input.value = '21.015';
  input.dispatchEvent({ type: 'input' });
  input.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} });
  input.dispatchEvent({ type: 'change' });
  assert.equal(saves.length, 3);
  mode('quantile').focus();
  mode('quantile').click();
  assert.ok(h.doc.activeElement === mode('quantile'));
  ctrl.setHeatThresholdConfig({ mode: 'absolute' });
  assert.equal(ctrl.getHeatThresholdConfig().mode, 'absolute');
  assert.equal(fields()[0].value, '21.015');
  ctrl.destroy();
});

test('#351: drawer rounds typical computed cutoffs only, keeping exact hover text and distinct close ranks', () => {
  const h = createHeatmapVmHarness();
  const first = openChart(h, [1, 12345678, 45678901, 1234567890, 1400000000]);
  first.q('[data-om-hm-palette-toggle]').click();
  assert.match(first.q('[data-om-hm-lvl-range="2"]').textContent, /12\.35M.*45\.68M/);
  assert.match(first.legend(2).title, /12\.345678M.*45\.678901M/);
  assert.match(first.q('[data-om-hm-lvl-range="4"]').textContent, /1\.23B/);
  first.ctrl.destroy();
  const close = openChart(h, [1, 12345678, 12345679, 12345680, 12345681]);
  close.q('[data-om-hm-palette-toggle]').click();
  assert.match(close.q('[data-om-hm-lvl-range="2"]').textContent, /12\.345678M.*12\.345679M/);
  assert.match(close.q('[data-om-hm-lvl-range="3"]').textContent, /12\.345679M.*12\.34568M/);
  close.ctrl.destroy();
});

test('#351: clicking automatic mode commits a valid outstanding draft with a single write', () => {
  const saves = [];
  const h = createHeatmapVmHarness({ save: p => saves.push(p.uiPreferences.heatThresholdConfig) });
  const { q, ctrl, fields } = openChart(h);
  q('[data-om-hm-palette-toggle]').click();
  const mode = name => q('[data-om-hm-threshold-mode="' + name + '"]');
  mode('absolute').click();
  const input = fields()[0];
  input.focus();
  input.value = '2.75';
  input.dispatchEvent({ type: 'input' });
  let prevented = false;
  mode('quantile').dispatchEvent({ type: 'mousedown', button: 0, preventDefault() { prevented = true; } });
  if (!prevented) input.dispatchEvent({ type: 'change' });
  mode('quantile').click();
  assert.deepEqual(saves.map(c => c.mode), ['absolute', 'quantile']);
  assert.equal(saves[1].thresholdsM[0], 2.75);
  assert.ok(h.doc.activeElement === mode('quantile'));
  ctrl.destroy();
});

test('#351: failed settings writes cannot stall the queue and a later acknowledged edit permits fresh host updates', async () => {
  const saved = [];
  let fail;
  const first = new Promise((_, reject) => { fail = reject; });
  const h = createHeatmapVmHarness({ save: p => {
    saved.push(p.uiPreferences.heatThresholdConfig.thresholdsM[0]);
    return saved.length === 1 ? first : Promise.resolve({ ok: true });
  } });
  h.sb.userActionSeq = 0;
  const { ctrl } = openChart(h);
  const fixed = n => ({ mode: 'absolute', thresholdsM: [n, 15, 60] });
  ctrl.setHeatThresholdConfig(fixed(2));
  ctrl.setHeatThresholdConfig(fixed(3));
  h.sb.restoreAppearancePreferences({ heatThresholdConfig: fixed(4) });
  assert.equal(ctrl.getHeatThresholdConfig().thresholdsM[0], 3);
  const pendingSequence = h.sb.userActionSeq;
  fail(Error('offline'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saved, [2, 3]);
  assert.ok(h.sb.userActionSeq > pendingSequence);
  h.sb.restoreAppearancePreferences({ heatThresholdConfig: fixed(5) });
  assert.equal(ctrl.getHeatThresholdConfig().thresholdsM[0], 5);
  ctrl.destroy();
});

test('#351: every additional locale resolves the invalid cutoff copy through the renderer dictionary', () => {
  const h = createHeatmapVmHarness();
  const root = path.join(__dirname, '..', 'src', 'renderer');
  const locales = {};
  for (const file of fs.readdirSync(path.join(root, 'locales')).filter(f => f.endsWith('.json'))) {
    locales[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(root, 'locales', file), 'utf8'));
  }
  h.sb.globalThis.__AG_IDE_PANEL_LOCALES__ = locales;
  vm.runInContext(fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'), h.sb);
  assert.ok(Object.keys(locales).length >= 18);
  for (const [lang, dict] of Object.entries(locales)) {
    assert.ok(dict['heatmap.thresholdInvalid'], lang);
    assert.equal(h.sb.omHmGetCopy(lang).thresholdInvalid, dict['heatmap.thresholdInvalid'], lang);
  }
});


test('#351: an explicit repeat after an offline failure retries once and allows the next host update', async () => {
  const values = [];
  const h = createHeatmapVmHarness({ save: ({ uiPreferences }) => {
    values.push(uiPreferences.heatThresholdConfig.thresholdsM[0]);
    return Promise.resolve({ ok: values.length > 1 });
  } });
  const { ctrl } = openChart(h);
  const fixed = n => ({ mode: 'absolute', thresholdsM: [n, 15, 60] });
  ctrl.setHeatThresholdConfig(fixed(2));
  ctrl.setHeatThresholdConfig(fixed(2));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(values, [2], 'no duplicate while awaiting acknowledgement');
  ctrl.setHeatThresholdConfig(fixed(2));
  await new Promise(resolve => setImmediate(resolve));
  ctrl.setHeatThresholdConfig(fixed(2));
  assert.deepEqual(values, [2, 2], 'a successful repeat is not saved twice');
  h.sb.restoreAppearancePreferences({ heatThresholdConfig: fixed(4) });
  assert.equal(ctrl.getHeatThresholdConfig().thresholdsM[0], 4);
  ctrl.destroy();
});

test('#351: clicking the selected quantile button retries a failed mode write just once', async () => {
  const modes = [];
  const h = createHeatmapVmHarness({ save: ({ uiPreferences }) => {
    modes.push(uiPreferences.heatThresholdConfig.mode);
    return Promise.resolve({ ok: modes.length !== 2 });
  } });
  const { q, ctrl } = openChart(h);
  q('[data-om-hm-palette-toggle]').click();
  const button = mode => q('[data-om-hm-threshold-mode="' + mode + '"]');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  button('absolute').click();
  await settle();
  button('quantile').click();
  await settle();
  button('quantile').click();
  button('quantile').click();
  await settle();
  button('quantile').click();
  assert.deepEqual(modes, ['absolute', 'quantile', 'quantile']);
  h.sb.restoreAppearancePreferences({ heatThresholdConfig: { mode: 'absolute', thresholdsM: [4, 15, 60] } });
  assert.equal(ctrl.getHeatThresholdConfig().mode, 'absolute');
  ctrl.destroy();
});

test('#351: large safe integer cutoffs round-trip without losing a token in the editor or legend', () => {
  const { q, fields, ctrl, legend } = openChart(createHeatmapVmHarness());
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();
  const value = '8589934592.000019';
  fields()[2].value = value;
  fields()[2].dispatchEvent({ type: 'change' });
  assert.equal(fields()[2].value, value);
  fields()[0].dispatchEvent({ type: 'change' });
  assert.equal(fields()[2].getAttribute('aria-invalid'), 'false');
  assert.equal(legend(4).getAttribute('data-range-label'), 'L4: > 8589934.592000019B');
  ctrl.setHeatThresholdConfig({ mode: 'quantile' });
  ctrl.setHeatThresholdConfig({ mode: 'absolute' });
  assert.equal(fields()[2].value, value);
  ctrl.destroy();
});

test('#351: a hidden classic grid opens on recent days and retains a manual scroll position', () => {
  // 1. Trailing >1-year window: recent days sit at the right edge (scrollLeft === scrollWidth)
  const hTrailing = createHeatmapVmHarness();
  let resizeTrailing;
  hTrailing.sb.ResizeObserver = class {
    constructor(callback) { resizeTrailing = callback; }
    observe() {}
    disconnect() {}
  };
  const mountT = hTrailing.doc.createElement('div');
  hTrailing.doc.body.appendChild(mountT);
  const ctrlT = hTrailing.win.renderProfileHeatmapInto(mountT, {
    firstUseDate: '2025-11-01', todayStr: '2026-12-10',
    dailyMap: { '2025-11-01': { total: 80e6 }, '2026-12-10': { total: 120e6 } }
  }, { firstUseDate: '2025-11-01', todayStr: '2026-12-10', lang: 'en' });
  const gridT = () => mountT.querySelector('[data-om-v-classic-scroll]');
  gridT().scrollLeft = 0;
  gridT().scrollWidth = 680;
  resizeTrailing();
  assert.equal(gridT().scrollLeft, 680, 'trailing >1-year classic grid must scroll to right edge for recent days');
  gridT().scrollLeft = 115;
  resizeTrailing();
  ctrlT.setHeatThresholdConfig({ mode: 'absolute' });
  assert.equal(gridT().scrollLeft, 115, 'trailing classic grid must retain manual scroll across mode switches');
  ctrlT.destroy();

  // 2. Left-aligned first-year window (short history): opens at 0 so active left-side days stay visible
  const h = createHeatmapVmHarness();
  let resize;
  h.sb.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() {}
  };
  const { q, ctrl } = openChart(h);
  const grid = () => q('[data-om-v-classic-scroll]');
  grid().scrollLeft = 0;
  grid().clientWidth = 360;
  grid().scrollWidth = 680;
  resize();
  assert.equal(grid().scrollLeft, 0, 'new-user left-aligned classic grid must stay at 0 rather than scrolling into future blanks');
  grid().scrollLeft = 115;
  resize();
  ctrl.setHeatThresholdConfig({ mode: 'absolute' });
  assert.equal(grid().scrollLeft, 115, 'left-aligned classic grid must retain manual scroll position');
  ctrl.destroy();

  // 3. Mid-year (9 months) narrow viewport: scrolls just enough to keep today inside the viewport without future blanks
  const hMid = createHeatmapVmHarness();
  let resizeMid;
  hMid.sb.ResizeObserver = class {
    constructor(callback) { resizeMid = callback; }
    observe() {}
    disconnect() {}
  };
  const mountM = hMid.doc.createElement('div');
  hMid.doc.body.appendChild(mountM);
  const ctrlM = hMid.win.renderProfileHeatmapInto(mountM, {
    firstUseDate: '2026-03-01', todayStr: '2026-12-10',
    dailyMap: { '2026-03-01': { total: 50e6 }, '2026-12-10': { total: 200e6 } }
  }, { firstUseDate: '2026-03-01', todayStr: '2026-12-10', lang: 'en' });
  const gridM = () => mountM.querySelector('[data-om-v-classic-scroll]');
  gridM().scrollLeft = 0;
  gridM().clientWidth = 360;
  gridM().scrollWidth = 680;
  resizeMid();
  assert.ok(gridM().scrollLeft > 100 && gridM().scrollLeft < 320,
    `9-month narrow classic grid should bring today into view without trailing future blanks (got ${gridM().scrollLeft})`);
  ctrlM.destroy();
});

test('#351: daily_1 (19W + 90d microbars) and daily_2 (4-month Bento) follow exact cutoffs, live draft preview and palette sync', () => {
  const h = createHeatmapVmHarness();
  const values = [1, 1234567, 1234568, 1234599, 9876543, 9876544];
  const { ctrl, q, fields, legend, cell } = openChart(h, values);
  q('[data-om-hm-palette-toggle]').click();
  ctrl.setSubview('day', 'daily_1');
  q('[data-om-hm-threshold-mode="absolute"]').click();
  const exact = [1.234567, 1.234599, 9.876543];
  const input0 = fields()[0];
  fields().forEach((inp, i) => { inp.value = String(exact[i]); });
  input0.dispatchEvent({ type: 'input' });
  assert.ok(fields()[0] === input0, 'daily_1 preview keeps input DOM mounted');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(i => cell(i).getAttribute('data-level')), ['1', '1', '2', '2', '3', '4']);
  for (let i = 1; i <= 6; i++) {
    const lvl = cell(i).getAttribute('data-level');
    assert.equal(cell(i).style.backgroundColor, `var(--om-hm-lvl-${lvl})`);
    assert.equal(cell(i).getAttribute('data-heat-color'), legend(lvl).style.background);
    const bar = q('[data-om-hm-micro-bar][data-date="2026-12-0' + i + '"]');
    assert.equal(bar.getAttribute('data-level'), lvl);
    assert.equal(bar.getAttribute('data-heat-color'), legend(lvl).style.background);
  }
  // Peak day (day 6) microbar keeps peak highlight, non-peak day 3 uses var(--om-hm-lvl-2)
  assert.equal(q('[data-om-hm-micro-bar][data-date="2026-12-03"]').style.backgroundColor, 'var(--om-hm-lvl-2)');
  assert.equal(q('[data-om-hm-micro-bar][data-date="2026-12-06"]').style.backgroundColor, 'var(--om-v-peak)');
  // Selecting non-peak day 3 shows L2 in the banner badge and live-updates to L1 when T1 rises above 1.234568M
  cell(3).click();
  assert.match(q('[data-om-v-banner]').textContent, /L2/);
  input0.value = '1.23457';
  input0.dispatchEvent({ type: 'input' });
  assert.match(q('[data-om-v-banner]').textContent, /L1/);
  // Invalid draft reverts daily_1 cells, microbars and banner badge to committed [3, 15, 60]
  input0.value = '99';
  input0.dispatchEvent({ type: 'input' });
  assert.equal(cell(6).getAttribute('data-level'), '2', '9.876544M under [3, 15, 60] is L2');
  assert.equal(q('[data-om-hm-micro-bar][data-date="2026-12-06"]').getAttribute('data-level'), '2');
  assert.match(q('[data-om-v-banner]').textContent, /L1/);
  // Commit exact cutoffs
  input0.value = String(exact[0]);
  fields()[2].dispatchEvent({ type: 'change' });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(i => cell(i).getAttribute('data-level')), ['1', '1', '2', '2', '3', '4']);
  // Palette change keeps daily_1 cell and microbar metadata synced with legend
  q('[data-om-hm-preset="green"]').click();
  assert.equal(cell(3).getAttribute('data-heat-color'), legend(2).style.background);
  assert.equal(q('[data-om-hm-micro-bar][data-date="2026-12-03"]').getAttribute('data-heat-color'), legend(2).style.background);

  // Switch to daily_2 and verify exact cutoffs, legend-matched colors, and live preview
  ctrl.setSubview('day', 'daily_2');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(i => cell(i).getAttribute('data-level')), ['1', '1', '2', '2', '3', '4']);
  for (let i = 1; i <= 6; i++) {
    const lvl = cell(i).getAttribute('data-level');
    assert.equal(cell(i).style.backgroundColor, `var(--om-hm-lvl-${lvl})`);
    assert.equal(cell(i).getAttribute('data-heat-color'), legend(lvl).style.background);
  }
  const d2Input = fields()[0];
  d2Input.value = '1.23457';
  d2Input.dispatchEvent({ type: 'input' });
  assert.ok(fields()[0] === d2Input);
  assert.equal(cell(3).getAttribute('data-level'), '1');
  assert.equal(cell(3).style.backgroundColor, 'var(--om-hm-lvl-1)');
  assert.equal(cell(3).getAttribute('data-heat-color'), legend(1).style.background);
  // Non-increasing draft ('2' > T2 '1.234599') reverts daily_2 cell 3 back to L2
  d2Input.value = '2';
  d2Input.dispatchEvent({ type: 'input' });
  assert.equal(cell(3).getAttribute('data-level'), '2');
  assert.equal(cell(3).style.backgroundColor, 'var(--om-hm-lvl-2)');
  ctrl.destroy();
});

test('#351: weekly_1, weekly_2 and cum_3 daily cells follow unified cutoffs, live draft edits and cross-instance sync', () => {
  const h = createHeatmapVmHarness();
  const values = [2e6, 10e6, 40e6, 90e6, 200e6, 500e6];
  const a = openChart(h, values);
  const b = openChart(h, values);
  a.q('[data-om-hm-palette-toggle]').click();

  for (const [range, subview, selPrefix] of [
    ['week', 'weekly_1', '[data-om-hm-week-day-cell]'],
    ['week', 'weekly_2', '[data-om-hm-week-day-cell]'],
    ['all', 'cum_3', '[data-om-hm-water-cell]']
  ]) {
    a.ctrl.setRange(range);
    a.ctrl.setSubview(range, subview);
    b.ctrl.setRange(range);
    b.ctrl.setSubview(range, subview);
    a.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [3, 15, 60] });
    // Under [3, 15, 60]: 2M->1, 10M->2, 40M->3, 90M->4, 200M->4, 500M->4
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map(d => a.q(`${selPrefix}[data-date="2026-12-0${d}"]`).getAttribute('data-level')),
      ['1', '2', '3', '4', '4', '4'],
      subview
    );
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map(d => b.q(`${selPrefix}[data-date="2026-12-0${d}"]`).getAttribute('data-level')),
      ['1', '2', '3', '4', '4', '4'],
      subview + ' peer'
    );
    // Live draft preview inside drawer keeps input mounted and updates cells to Ultra [80, 240, 600]
    const inp0 = a.fields()[0];
    a.fields().forEach((el, i) => { el.value = String([80, 240, 600][i]); });
    inp0.dispatchEvent({ type: 'input' });
    assert.ok(a.fields()[0] === inp0, subview + ' keeps input mounted');
    // Under [80, 240, 600]: 2M->1, 10M->1, 40M->1, 90M->2, 200M->2, 500M->3
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map(d => a.q(`${selPrefix}[data-date="2026-12-0${d}"]`).getAttribute('data-level')),
      ['1', '1', '1', '2', '2', '3'],
      subview + ' draft'
    );
    const cell4 = a.q(`${selPrefix}[data-date="2026-12-04"]`);
    assert.equal(cell4.style.backgroundColor, 'var(--om-hm-lvl-2)', subview);
    assert.equal(cell4.getAttribute('data-heat-color'), a.legend(2).style.background, subview);
    // Commit syncs peer b
    a.fields()[2].dispatchEvent({ type: 'change' });
    assert.equal(b.q(`${selPrefix}[data-date="2026-12-06"]`).getAttribute('data-level'), '3', subview + ' peer synced');
    assert.equal(b.legend(4).getAttribute('data-range-label'), 'L4: > 600M', subview + ' peer legend');
  }
  a.ctrl.destroy();
  b.ctrl.destroy();
});

test('#351: cum_4 Usage Tiers align with absolute/quantile cutoffs, exact boundaries, ties, fallback and live filter preview', () => {
  const h = createHeatmapVmHarness();
  const values = [1, 1234567, 1234599, 1234600, 9876543, 9876544];
  const { ctrl, q, fields, legend, mount } = openChart(h, values);
  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_4');
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();

  const exact = [1.234567, 1.234599, 9.876543];
  fields().forEach((inp, i) => { inp.value = String(exact[i]); });
  fields()[2].dispatchEvent({ type: 'change' });

  const bucket = id => q(`[data-om-v-bucket="${id}"]`);
  const allBuckets = mount.querySelectorAll('[data-om-v-bucket]');
  assert.equal(allBuckets.length, 4);
  // Strict token & day conservation (10 days: Dec 1..10, 6 positive + 4 zero)
  const expectedTotal = values.reduce((a, b) => a + b, 0);
  assert.equal(allBuckets.reduce((s, el) => s + Number(el.getAttribute('data-bucket-tokens')), 0), expectedTotal);
  assert.equal(allBuckets.reduce((s, el) => s + Number(el.getAttribute('data-bucket-days')), 0), 10);

  // Exact boundary check: <=1.234599M -> normal (3 days), (1.234599M..9.876543M] -> high (2 days), >9.876543M -> burst (1 day), 0 -> zero (4 days)
  assert.equal(bucket('burst').getAttribute('data-bucket-days'), '1');
  assert.equal(bucket('burst').getAttribute('data-bucket-tokens'), String(9876544));
  assert.equal(bucket('burst').getAttribute('data-range-label'), '> 9.876543M');
  assert.equal(bucket('high').getAttribute('data-bucket-days'), '2');
  assert.equal(bucket('high').getAttribute('data-bucket-tokens'), String(1234600 + 9876543));
  assert.equal(bucket('high').getAttribute('data-range-label'), '1.234599M – 9.876543M');
  assert.equal(bucket('normal').getAttribute('data-bucket-days'), '3');
  assert.equal(bucket('normal').getAttribute('data-bucket-tokens'), String(1 + 1234567 + 1234599));
  assert.equal(bucket('normal').getAttribute('data-range-label'), '>0 – 1.234599M');
  assert.equal(bucket('zero').getAttribute('data-bucket-days'), '4');
  assert.equal(bucket('zero').getAttribute('data-range-label'), '0');

  // Pareto segments & chronological time cells match L0..L4 legend colors
  for (let i = 1; i <= 6; i++) {
    const pSeg = q(`[data-om-v-pareto-seg][data-date="2026-12-0${i}"]`);
    const tCell = q(`[data-om-v-time-cell][data-date="2026-12-0${i}"]`);
    const lvl = pSeg.getAttribute('data-level');
    assert.equal(tCell.getAttribute('data-level'), lvl);
    assert.equal(pSeg.style.backgroundColor, `var(--om-hm-lvl-${lvl})`);
    assert.equal(tCell.style.backgroundColor, `var(--om-hm-lvl-${lvl})`);
    assert.equal(pSeg.getAttribute('data-heat-color'), legend(lvl).style.background);
    assert.equal(tCell.getAttribute('data-heat-color'), legend(lvl).style.background);
  }
  const zeroTimeCell = q('[data-om-v-time-cell][data-date="2026-12-09"]');
  assert.equal(zeroTimeCell.getAttribute('data-level'), '0');
  assert.equal(zeroTimeCell.style.backgroundColor, 'var(--om-hm-lvl-0)');
  assert.equal(zeroTimeCell.getAttribute('data-heat-color'), legend(0).style.background);

  // Activate 'high' bucket filter, then live-preview a threshold edit and invalid rollback without losing input DOM
  bucket('high').click();
  const inp2 = fields()[2];
  assert.equal(q('[data-om-v-time-cell][data-date="2026-12-05"]').style.opacity, '1');
  assert.equal(q('[data-om-v-time-cell][data-date="2026-12-06"]').style.opacity, '0.15');
  inp2.value = '10';
  inp2.dispatchEvent({ type: 'input' });
  assert.ok(fields()[2] === inp2, 'cum_4 live preview keeps input DOM mounted');
  assert.equal(bucket('high').getAttribute('data-bucket-days'), '3', '9.876544M moves into high when T3=10M');
  assert.equal(bucket('burst').getAttribute('data-bucket-days'), '0');
  assert.equal(q('[data-om-v-time-cell][data-date="2026-12-06"]').style.opacity, '1');
  // Invalid input reverts bucket counts & filter opacity
  inp2.value = '0.5';
  inp2.dispatchEvent({ type: 'input' });
  assert.equal(bucket('high').getAttribute('data-bucket-days'), '2');
  assert.equal(q('[data-om-v-time-cell][data-date="2026-12-06"]').style.opacity, '0.15');

  // Tied quantiles -> high tier shows empty band ∅ with 0 days
  q('[data-om-hm-threshold-mode="quantile"]').click();
  ctrl.update({
    firstUseDate: '2026-12-01',
    todayStr: '2026-12-05',
    dailyMap: Object.fromEntries([100e6, 100e6, 100e6, 100e6, 200e6].map((total, i) => [`2026-12-0${i + 1}`, { total }]))
  }, { firstUseDate: '2026-12-01', todayStr: '2026-12-05' });
  assert.equal(bucket('high').getAttribute('data-range-label'), '∅');
  assert.equal(bucket('high').getAttribute('data-bucket-days'), '0');
  assert.equal(bucket('burst').getAttribute('data-bucket-days'), '1');
  assert.equal(bucket('normal').getAttribute('data-bucket-days'), '4');

  // < 4 active days fallback in quantile mode uses [3M, 15M, 60M]
  ctrl.update({
    firstUseDate: '2026-12-01',
    todayStr: '2026-12-04',
    dailyMap: {
      '2026-12-01': { total: 3e6 },
      '2026-12-02': { total: 15e6 },
      '2026-12-03': { total: 60e6 }
    }
  }, { firstUseDate: '2026-12-01', todayStr: '2026-12-04' });
  assert.equal(ctrl.getState().classicScaleSpec.fallbackToAbsolute, true);
  assert.equal(bucket('burst').getAttribute('data-range-label'), '> 60M');
  assert.equal(bucket('burst').getAttribute('data-bucket-days'), '0');
  assert.equal(bucket('high').getAttribute('data-range-label'), '15M – 60M');
  assert.equal(bucket('high').getAttribute('data-bucket-days'), '1');
  assert.equal(bucket('normal').getAttribute('data-range-label'), '>0 – 15M');
  assert.equal(bucket('normal').getAttribute('data-bucket-days'), '2');
  assert.equal(bucket('zero').getAttribute('data-bucket-days'), '1');
  ctrl.destroy();
});

test('#351: compact monthly heatmap follows unified cutoffs, exact precision, legend sync, fallback and threshold events', () => {
  const h = createHeatmapVmHarness();
  const { doc, sb } = h;
  const els = {};
  for (const id of ['h-grid-cols', 'h-months', 'h-monthly-box', 'h-scroll-box', ...[0, 1, 2, 3, 4].map(i => 'heat-leg-' + i)]) {
    els[id] = doc.createElement('div');
  }
  const map = {};
  for (let i = 1; i <= 8; i++) map['2026-12-0' + i] = { total: i * 100e6 };
  const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const start = new Date(2026, 0, 1);
  const end = new Date(2026, 11, 20);
  const palette = ['#999999', '#111111', '#222222', '#333333', '#444444'];
  Object.assign(sb, {
    el: id => els[id],
    ANTIGRAVITY_TOKEN_DATA: { dailyMap: map },
    getEffectiveHeatmapScale: () => palette,
    getLvl: () => 4,
    getContinuousHeatColor: () => '#abcdef',
    t: key => key === 'composer.daily.rowTokens' ? 'Tokens' : sb.currentPanelLanguage + ' ' + key,
    currentPanelLanguage: 'en',
    activeHeatView: 'monthly',
    heatMonthOffset: 0,
    addDays,
    formatLocalYmd: sb.omHmFormatYmd,
    computeTimelineWindow: () => ({ today: end, winStart: start, winEnd: end, totalDays: 364, firstStr: '2026-12-01' }),
    updateSummaryBar() {}, hidePopover() {}, updateHeatTabThumb() {}, renderHeatmapWeekly() {}
  });
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const render = main.slice(main.indexOf('  function renderActiveHeatView('), main.indexOf('  function switchHeatView('));
  vm.runInContext(render, sb);
  const legend = i => els['heat-leg-' + i];
  const monthCell = d => els['h-monthly-box'].querySelector('[data-date="2026-12-0' + d + '"]');

  sb.renderActiveHeatView();
  assert.equal(monthCell(1).getAttribute('data-level'), '1');
  assert.equal(monthCell(1).style.backgroundColor, palette[1]);
  assert.equal(monthCell(1).getAttribute('data-heat-color'), palette[1]);
  assert.equal(monthCell(8).getAttribute('data-level'), '4');
  assert.equal(monthCell(8).style.backgroundColor, palette[4]);
  assert.match(legend(4).title, /^en .*625M Tokens/);

  // Cache-hit re-render preserves compact legend ranges
  sb.renderActiveHeatView();
  assert.match(legend(4).title, /^en .*625M Tokens/);

  // Live threshold update from profile chart refreshes active compact monthly view
  const chart = openChart(h);
  chart.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [80, 240, 600] });
  assert.equal(monthCell(1).getAttribute('data-level'), '2');
  assert.equal(monthCell(1).style.backgroundColor, palette[2]);
  assert.equal(monthCell(3).getAttribute('data-level'), '3');
  assert.equal(monthCell(7).getAttribute('data-level'), '4');
  assert.match(legend(4).title, /^en .*600M Tokens/);

  // Language switch updates monthly legend
  sb.currentPanelLanguage = 'ja';
  sb.renderActiveHeatView();
  assert.match(legend(4).title, /^ja .*600M Tokens/);

  // Exact integer token cutoffs classify adjacent values in monthly compact cells
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = {
    '2026-12-01': { total: 1234567 },
    '2026-12-02': { total: 1234568 },
    '2026-12-03': { total: 1234599 },
    '2026-12-04': { total: 9876543 },
    '2026-12-05': { total: 9876544 }
  };
  chart.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [1.234567, 1.234599, 9.876543] });
  assert.deepEqual([1, 2, 3, 4, 5].map(d => monthCell(d).getAttribute('data-level')), ['1', '2', '2', '3', '4']);
  assert.match(legend(2).title, /1\.234567M – 1\.234599M/);
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = map;
  chart.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [80, 240, 600] });

  // Switching to weekly clears compact legend; returning to monthly restores it
  sb.activeHeatView = 'weekly';
  sb.renderActiveHeatView();
  assert.equal(legend(4).hasAttribute('data-range-label'), false);
  assert.equal(legend(4).title, 'ja colors.lvl4Title');
  sb.activeHeatView = 'monthly';
  sb.renderActiveHeatView();
  assert.match(legend(4).title, /600M Tokens/);

  // Tied quantiles show empty band ∅ and <4 active days falls back to continuous interpolation
  chart.ctrl.setHeatThresholdConfig({ mode: 'quantile', thresholdsM: [3, 15, 60] });
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = Object.fromEntries([1, 1, 1, 1, 8].map((total, i) =>
    ['2026-12-0' + (i + 1), { total: total * 1e6 }]));
  sb.renderActiveHeatView();
  assert.match(legend(2).title, /· ∅$/u);
  sb.ANTIGRAVITY_TOKEN_DATA.dailyMap = { '2026-12-01': { total: 1e6 } };
  sb.renderActiveHeatView();
  assert.equal(monthCell(1).style.backgroundColor, '#abcdef');
  assert.equal(legend(4).hasAttribute('data-range-label'), false);
  chart.ctrl.destroy();
});

test('#351: narrow widths, light/dark themes and all 21 locales (including RTL ar) render unified tiers cleanly', () => {
  const h = createHeatmapVmHarness({ width: 380 });
  const root = path.join(__dirname, '..', 'src', 'renderer');
  const locales = {};
  for (const file of fs.readdirSync(path.join(root, 'locales')).filter(f => f.endsWith('.json'))) {
    locales[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(root, 'locales', file), 'utf8'));
  }
  h.sb.globalThis.__AG_IDE_PANEL_LOCALES__ = locales;
  vm.runInContext(fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'), h.sb);

  const { doc, win } = h;
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);
  const dailyMap = Object.fromEntries([10e6, 30e6, 80e6, 200e6, 500e6].map((total, i) => [
    '2026-12-0' + (i + 1), { total }
  ]));
  const ctrl = win.renderProfileHeatmapInto(mount, { firstUseDate: '2026-12-01', todayStr: '2026-12-07', dailyMap }, {
    firstUseDate: '2026-12-01',
    todayStr: '2026-12-07',
    lang: 'ar',
    theme: 'light',
    range: 'all',
    subviews: { all: 'cum_4' },
    heatThresholdConfig: { mode: 'absolute', thresholdsM: [20, 100, 300] }
  });
  mount.querySelector('[data-om-hm-palette-toggle]').click();
  assert.equal(mount.children[0].getAttribute('data-theme'), 'light');
  assert.ok(mount.querySelector('[data-om-hm-cum]').className.includes('is-narrow'));
  assert.ok(mount.querySelector('[data-om-hm-threshold-bar]'));
  assert.equal(mount.querySelector('[data-om-v-bucket="burst"]').getAttribute('data-range-label'), '> 300M');
  assert.match(mount.querySelector('[data-om-v-bucket="burst"]').textContent, /ذروة/);
  assert.equal(
    mount.querySelector('[data-om-v-time-cell][data-date="2026-12-05"]').getAttribute('data-heat-color'),
    mount.querySelector('[data-om-hm-legend-lvl="4"]').style.background
  );

  // Switch through all remaining daily/tier views at 380px narrow width and verify drawer & legend remain intact
  for (const [r, sub] of [['day', 'daily_classic'], ['day', 'daily_1'], ['day', 'daily_2'], ['week', 'weekly_1'], ['week', 'weekly_2'], ['all', 'cum_3']]) {
    ctrl.setRange(r);
    ctrl.setSubview(r, sub);
    assert.ok(mount.querySelector('[data-om-hm-threshold-bar]'), `narrow ${sub}`);
    assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').getAttribute('data-range-label'), 'L4: > 300M', `narrow ${sub}`);
  }

  // Switch back to cum_4 and dark theme and verify 1-to-1 legend parity still holds
  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_4');
  ctrl.update(undefined, { theme: 'dark' });
  assert.equal(mount.children[0].getAttribute('data-theme'), 'dark');
  assert.equal(
    mount.querySelector('[data-om-v-time-cell][data-date="2026-12-05"]').getAttribute('data-heat-color'),
    mount.querySelector('[data-om-hm-legend-lvl="4"]').style.background
  );

  // Every additional locale defines all 3 range-based tier keys with {range}
  for (const [lang, dict] of Object.entries(locales)) {
    for (const key of ['hmDyn.tierBurstRange', 'hmDyn.tierHighRange', 'hmDyn.tierNormalRange']) {
      assert.ok(dict[key] && dict[key].includes('{range}'), `${lang} missing ${key}`);
    }
  }
  ctrl.destroy();
});

test('#351: main.js ag-heatmap-threshold-change listener applies event.detail once without duplicate renders and clamps future clock-skew dates', () => {
  const h = createHeatmapVmHarness();
  const { doc, win, sb } = h;
  const els = {};
  for (const id of ['h-grid-cols', 'h-months', 'h-monthly-box', 'h-scroll-box', ...[0, 1, 2, 3, 4].map(i => 'heat-leg-' + i)]) {
    els[id] = doc.createElement('div');
  }
  const map = {};
  for (let i = 1; i <= 8; i++) map['2026-12-0' + i] = { total: i * 100e6 };
  // Clock-skewed future date beyond today (2026-12-20) with huge token count
  map['2026-12-25'] = { total: 999e6 };
  const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const start = new Date(2026, 0, 1);
  const today = new Date(2026, 11, 20);
  const end = addDays(start, 363);
  const palette = ['#999999', '#111111', '#222222', '#333333', '#444444'];
  Object.assign(sb, {
    el: id => els[id],
    ANTIGRAVITY_TOKEN_DATA: { dailyMap: map },
    getEffectiveHeatmapScale: () => palette,
    getLvl: () => 4,
    getContinuousHeatColor: () => '#abcdef',
    t: key => key === 'composer.daily.rowTokens' ? 'Tokens' : sb.currentPanelLanguage + ' ' + key,
    currentPanelLanguage: 'en',
    activeHeatView: 'monthly',
    heatMonthOffset: 0,
    addDays,
    formatLocalYmd: sb.omHmFormatYmd,
    computeTimelineWindow: () => ({ today, winStart: start, winEnd: end, totalDays: 364, firstStr: '2026-12-01' }),
    updateSummaryBar() {}, hidePopover() {}, updateHeatTabThumb() {}, renderHeatmapWeekly() {}
  });

  // Load BOTH renderActiveHeatView AND the real ag-heatmap-threshold-change listener from main.js
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const renderBlock = main.slice(main.indexOf('  function renderActiveHeatView('), main.indexOf('  function switchHeatView('));
  const listenerStart = main.indexOf("  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {\n    window.addEventListener('ag-heatmap-threshold-change'");
  const listenerEnd = main.indexOf("  const tabsBarEl = el('heat-tabs-bar');", listenerStart);
  assert.ok(listenerStart > 0 && listenerEnd > listenerStart, 'must locate real main.js ag-heatmap-threshold-change listener');
  vm.runInContext(renderBlock + '\n' + main.slice(listenerStart, listenerEnd), sb);

  let gridCalls = 0;
  let monthlyCalls = 0;
  const origGrid = sb.renderHeatmapGrid;
  const origMonthly = sb.renderHeatmapMonthly;
  sb.renderHeatmapGrid = (...args) => { gridCalls++; return origGrid(...args); };
  sb.renderHeatmapMonthly = (...args) => { monthlyCalls++; return origMonthly(...args); };

  const legend = i => els['heat-leg-' + i];
  const monthCell = dk => els['h-monthly-box'].querySelector('[data-date="' + dk + '"]');
  const dailyCell = dk => els['h-grid-cols'].querySelector('[data-date="' + dk + '"]');

  // Initial monthly render: future date 2026-12-25 clamped to level 0 and excluded from quantile cuts (same 625M upper quartile)
  sb.renderActiveHeatView();
  assert.equal(monthlyCalls, 1);
  assert.match(legend(4).title, /625M Tokens/);
  assert.equal(monthCell('2026-12-25').getAttribute('data-level'), '0');
  assert.equal(monthCell('2026-12-25').hasAttribute('data-heat-color'), false);

  // Direct CustomEvent with event.detail updates active monthly view immediately and sticks on next renderActiveHeatView
  win.dispatchEvent(new sb.CustomEvent('ag-heatmap-threshold-change', {
    detail: { mode: 'absolute', thresholdsM: [150, 350, 700] }
  }));
  assert.equal(monthlyCalls, 2);
  assert.equal(monthCell('2026-12-01').getAttribute('data-level'), '1'); // 100M <= 150M
  assert.equal(monthCell('2026-12-02').getAttribute('data-level'), '2'); // 200M <= 350M
  assert.equal(monthCell('2026-12-08').getAttribute('data-level'), '4'); // 800M > 700M
  assert.match(legend(4).title, /700M Tokens/);
  // Invalid event.detail is ignored without reverting the synced thresholds
  win.dispatchEvent(new sb.CustomEvent('ag-heatmap-threshold-change', {
    detail: { mode: 'absolute', thresholdsM: [500, 100, 50] }
  }));
  assert.match(legend(4).title, /700M Tokens/);
  sb.renderActiveHeatView(true);
  assert.match(legend(4).title, /700M Tokens/);

  // Profile chart edit via omHmPublishThresholds invokes compact monthly render ONCE (no double trigger)
  const chart = openChart(h, [100e6, 200e6, 300e6, 400e6, 500e6, 600e6, 700e6, 800e6]);
  const callsBeforePublish = monthlyCalls;
  chart.ctrl.setHeatThresholdConfig({ mode: 'absolute', thresholdsM: [80, 240, 600] });
  assert.equal(monthlyCalls, callsBeforePublish + 1, 'omHmPublishThresholds must not double-render compact monthly when main.js listener is attached');
  assert.match(legend(4).title, /600M Tokens/);

  // Compact daily view: direct event.detail updates daily grid + future clock-skewed date 2026-12-25 stays clamped to level 0
  sb.activeHeatView = 'daily';
  sb.renderActiveHeatView();
  const gridBeforeEvent = gridCalls;
  win.dispatchEvent(new sb.CustomEvent('ag-heatmap-threshold-change', {
    detail: { mode: 'absolute', thresholdsM: [250, 450, 750] }
  }));
  assert.equal(gridCalls, gridBeforeEvent + 1);
  assert.equal(dailyCell('2026-12-02').getAttribute('data-level'), '1'); // 200M <= 250M
  assert.equal(dailyCell('2026-12-08').getAttribute('data-level'), '4'); // 800M > 750M
  assert.equal(dailyCell('2026-12-25').getAttribute('data-level'), '0', 'clock-skewed future date stays level 0 in compact daily grid');
  assert.equal(dailyCell('2026-12-25').hasAttribute('data-heat-color'), false);

  // Profile daily_classic: future date stays clamped to level 0 and L0 swatch color on initial render and live edit
  const futureMount = doc.createElement('div');
  doc.body.appendChild(futureMount);
  const fc = win.renderProfileHeatmapInto(futureMount, {
    firstUseDate: '2026-12-01',
    todayStr: '2026-12-10',
    dailyMap: {
      '2026-12-01': { total: 10e6 },
      '2026-12-02': { total: 20e6 },
      '2026-12-03': { total: 40e6 },
      '2026-12-04': { total: 80e6 },
      '2026-12-15': { total: 999e6 }
    }
  }, { firstUseDate: '2026-12-01', todayStr: '2026-12-10', lang: 'en' });
  const futCell = futureMount.querySelector('[data-om-hm-cell][data-date="2026-12-15"]');
  assert.ok(futCell);
  assert.equal(futCell.getAttribute('data-level'), '0');
  assert.equal(futCell.getAttribute('data-heat-color'), futureMount.querySelector('[data-om-hm-legend-lvl="0"]').style.background);
  fc.destroy();
  chart.ctrl.destroy();
});

test('#351: IDE slim bundle strips desktop-only profile-heatmap block while preserving compact threshold helpers and desktop bundle', t => {
  const os = require('node:os');
  const crypto = require('node:crypto');
  const { buildRenderer } = require('../scripts/build-renderer');
  const desktopBundle = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(desktopBundle.includes('window.renderProfileHeatmapInto = renderProfileHeatmapInto;'), 'desktop bundle must retain renderProfileHeatmapInto');

  const tmpOut = path.join(os.tmpdir(), 'pr369-ide-slim-' + crypto.randomUUID() + '.js');
  t.after(() => { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); });
  const built = buildRenderer({ target: 'ide', targetFile: tmpOut });
  const ideSrc = fs.readFileSync(tmpOut, 'utf8');
  assert.ok(built.bytes < 8 * 1024 * 1024, `IDE bundle must stay < 8 MiB, got ${built.bytes}`);
  assert.equal(ideSrc.includes('function renderProfileHeatmapInto('), false, 'IDE bundle must exclude desktop-only renderProfileHeatmapInto');
  assert.equal(ideSrc.includes('@ag-ide-exclude-start: profile-heatmap'), false, 'IDE bundle must strip exclude block markers');
  for (const sym of [
    'OM_PROFILE_MONTH_PREFS_KEY',
    'omHmDefaultThresholdsM',
    'omHmLoadHeatThresholdConfig',
    'omHmSyncCompactHeatThresholds',
    'omHmRestoreHeatThresholdConfig',
    'omHmBuildClassicScaleSpec'
  ]) {
    assert.ok(ideSrc.includes(sym), `IDE bundle must retain ${sym}`);
  }
  assert.doesNotThrow(() => new vm.Script(ideSrc), 'IDE slim bundle must parse cleanly');
});
