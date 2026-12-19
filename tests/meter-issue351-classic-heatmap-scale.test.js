'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

function createHeatmapVmHarness({ settings, save } = {}) {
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
      getBoundingClientRect() { return { width: 720, height: 120, top: 0, left: 0, right: 720, bottom: 120 }; },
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

test('#351: only the classic day view shows its scale, other day cells retain their own colors', () => {
  const { ctrl, q, cell, legend, mount } = openChart(createHeatmapVmHarness(), [1e8, 2e8, 3e8, 4e8, 5e8, 6e8]);
  q('[data-om-hm-palette-toggle]').click();
  q('[data-om-hm-threshold-mode="absolute"]').click();
  for (const view of ['daily_1', 'daily_2', 'week', 'month', 'year', 'all']) {
    if (view.startsWith('daily_')) ctrl.setSubview('day', view);
    else ctrl.setRange(view);
    assert.ok(!q('[data-om-hm-threshold-bar]'), view);
    assert.ok(!q('[data-om-hm-lvl-range]'), view);
    assert.ok(legend(4) && !legend(4).hasAttribute('data-range-label'), view);
    assert.doesNotMatch(legend(4).title, /60M/);
    if (view.startsWith('daily_')) {
      const empty = cell(9);
      assert.equal(empty.getAttribute('data-quantile-level'), '0');
      assert.equal(empty.getAttribute('data-heat-color'), mount.children[0].style.getPropertyValue('--unused-cell'));
      assert.ok(empty.getAttribute('data-heat-color'));
      const mid = cell(3);
      const expected = mount.children[0].style.getPropertyValue('--om-v-lvl-2');
      assert.equal(mid.style.backgroundColor, 'var(--om-v-lvl-2)');
      assert.ok(expected);
      assert.equal(mid.getAttribute('data-heat-color'), expected);
    }
  }
  ctrl.setRange('day');
  ctrl.setSubview('day', 'daily_classic');
  assert.equal(legend(4).getAttribute('data-range-label'), 'L4: > 60M');
  assert.ok(q('[data-om-hm-threshold-bar]'));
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

test('#351: a cutoff after a palette change uses the current colors and leaves a weekly peer mounted', () => {
  const h = createHeatmapVmHarness();
  const a = openChart(h, [2e6, 6e6, 16e6, 60e6]);
  const b = openChart(h);
  b.ctrl.setRange('week');
  const before = b.legend(4);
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
  assert.equal(b.ctrl.getHeatThresholdConfig().thresholdsM[0], 1.5);
  assert.ok(b.legend(4) === before);
  b.ctrl.setRange('day');
  assert.equal(b.legend(1).getAttribute('data-range-label'), 'L1: >0 – 1.5M');
  a.ctrl.destroy();
  b.ctrl.destroy();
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
  grid().scrollWidth = 680;
  resize();
  assert.equal(grid().scrollLeft, 680);
  grid().scrollLeft = 115;
  resize();
  ctrl.setHeatThresholdConfig({ mode: 'absolute' });
  assert.equal(grid().scrollLeft, 115);
  ctrl.destroy();
});
