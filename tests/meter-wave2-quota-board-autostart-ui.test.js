'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

const ROOT = path.join(__dirname, '..');
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
const LOCALES_DIR = path.join(ROOT, 'src', 'renderer', 'locales');

const AUTOSTART_KEYS = [
  'quota.board.autoStartArmed',
  'quota.board.autoStartChecking',
  'quota.board.autoStartCooldown',
  'quota.board.autoStartPaused',
  'quota.board.autoStartArmedTip',
  'quota.board.autoStartCheckingTip',
  'quota.board.autoStartCooldownTip',
  'quota.board.autoStartPausedTip',
  'quota.board.autoStartOpenSettings'
];

function createMiniElement(tag, ownerDocument) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();
  const style = {};
  style.setProperty = (k, v) => { style[k] = String(v); };
  style.getPropertyValue = (k) => style[k] || '';

  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    ownerDocument,
    parentNode: null,
    get parentElement() { return this.parentNode; },
    children: [],
    style,
    hidden: false,
    title: '',
    type: '',
    _text: '',
    _innerHtmlWrites: 0,
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v ?? ''); },
    get innerHTML() { return ''; },
    set innerHTML(_v) { this._innerHtmlWrites += 1; },
    get className() { return Array.from(classSet).join(' '); },
    set className(v) {
      classSet.clear();
      for (const token of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(token);
    },
    classList: {
      add(...tokens) { for (const tok of tokens) if (tok) classSet.add(tok); },
      remove(...tokens) { for (const tok of tokens) classSet.delete(tok); },
      contains(tok) { return classSet.has(tok); }
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        stopped: false,
        defaultPrevented: false,
        stopPropagation() { this.stopped = true; },
        preventDefault() { this.defaultPrevented = true; },
        ...ev
      };
      const list = listeners.get(event.type) || [];
      for (const fn of list) fn(event);
      if (!event.stopped && this.parentNode) {
        this.parentNode.dispatchEvent(event);
      }
      return event;
    },
    click() {
      return this.dispatchEvent({ type: 'click' });
    },
    querySelectorAll(cls) {
      const want = String(cls || '').replace(/^\./, '');
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.classList?.contains?.(want)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(cls) {
      return this.querySelectorAll(cls)[0] || null;
    }
  };
  return el;
}

function loadTranslator(lang = 'en') {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(I18N_SRC + '\nthis.__I18N = PANEL_I18N;', ctx);
  const dict = ctx.__I18N;
  let extLocale = null;
  if (!['zh-CN', 'zh-TW', 'en'].includes(lang)) {
    extLocale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8'));
  }
  return function t(key, vars = {}) {
    let raw = extLocale && Object.prototype.hasOwnProperty.call(extLocale, key)
      ? extLocale[key]
      : (dict[key]?.[lang] ?? dict[key]?.en ?? key);
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  };
}

function createQuotaBoardSandbox({ lang = 'en', surfaceTone = 'dark', getQuotaAutoStartSummary, exposeGlobal = false } = {}) {
  const t = loadTranslator(lang);
  const doc = {
    documentElement: null,
    createElement(tag) { return createMiniElement(tag, doc); },
    createElementNS(_ns, tag) { return createMiniElement(tag, doc); }
  };
  doc.documentElement = createMiniElement('html', doc);
  if (lang === 'ar') doc.documentElement.setAttribute('dir', 'rtl');

  const boardEl = doc.createElement('div');
  boardEl.setAttribute('data-surface-tone', surfaceTone);

  const sandbox = {
    document: doc,
    window: {
      getComputedStyle: () => ({
        backgroundColor: surfaceTone === 'light' ? 'rgb(255, 255, 255)' : 'rgb(24, 24, 28)',
        getPropertyValue: () => ''
      })
    },
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Date,
    RegExp,
    Promise,
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    currentPanelLanguage: lang,
    t,
    resolveTheme: () => surfaceTone,
    formatCountdownMsCompact: (ms) => {
      if (!Number.isFinite(Number(ms))) return t('quota.time.unknown');
      if (ms <= 0) return '0s';
      if (ms >= 60000) {
        const totalMins = Math.floor(ms / 60000);
        const d = Math.floor(totalMins / 1440);
        const h = Math.floor((totalMins % 1440) / 60);
        const m = totalMins % 60;
        if (d > 0) return t('duration.dayHr', { d, h });
        if (h > 0) return t('duration.hrMin', { h, m });
        return t('duration.min', { m });
      }
      return t('duration.sec', { s: Math.max(1, Math.ceil(ms / 1000)) });
    },
    formatQuotaWindowTitle: (b) => t(`quota.win.${b?.windowKey || '5h'}`),
    ...(typeof getQuotaAutoStartSummary === 'function' && !exposeGlobal ? { getQuotaAutoStartSummary } : {})
  };
  sandbox.globalThis = sandbox;
  if (exposeGlobal && typeof getQuotaAutoStartSummary === 'function') {
    sandbox.__AGContextMeter = { getQuotaAutoStartSummary };
  }
  vm.createContext(sandbox);
  vm.runInContext(
    QUOTA_BOARD_SRC + '\nthis.__exports = { buildQuotaBoardItemsFromView, createQuotaBoardController, qbResolveRowAutoStartBadge, QB_AUTOSTART_PALETTES };',
    sandbox
  );
  return { ...sandbox.__exports, doc, boardEl, t, sandbox };
}

function makeView({
  accountScopeKey = 'acct_0123456789abcdef',
  gem7d = { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
  gem5h = { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
  shared7d = { remainingFraction: 0.72, hasResetTime: true, resetAtMs: Date.UTC(2026, 11, 25, 0, 0) },
  shared5h = { remainingFraction: 0.88, hasResetTime: true, resetAtMs: Date.UTC(2026, 11, 20, 14, 0) },
  carbon7d = null,
  gemNoPerm = false
} = {}) {
  const pools = [
    {
      poolKey: 'shared_gemini_main',
      noPermission: gemNoPerm,
      status: gemNoPerm ? 'no_permission' : 'ok',
      models: ['gemini-4-neon-high'],
      buckets: [
        { bucketId: 'gemini_weekly', windowKey: 'weekly', windowShort: '7d', ...gem7d },
        { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', ...gem5h }
      ]
    },
    {
      poolKey: 'shared_3p_pool',
      models: ['claude-opus-4-6'],
      buckets: [
        { bucketId: '3p_weekly', windowKey: 'weekly', windowShort: '7d', ...shared7d },
        { bucketId: '3p_5h', windowKey: '5h', windowShort: '5h', ...shared5h }
      ]
    }
  ];
  if (carbon7d) {
    pools.push({
      poolKey: 'shared_gemini_carbon',
      title: 'Gemini Carbon',
      models: ['gemini-4-carbon'],
      buckets: [
        { bucketId: 'carbon_weekly', windowKey: 'weekly', windowShort: '7d', ...carbon7d }
      ]
    });
  }
  return {
    accountScopeKey,
    currentModel: { poolKey: 'shared_gemini_main' },
    pools
  };
}

function parseColorToRgb(raw) {
  const s = String(raw || '').trim();
  const hex = s.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgba) {
    return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] !== undefined ? Number(rgba[4]) : 1];
  }
  throw new Error(`Unsupported color format: ${raw}`);
}

function compositeOver(fgRgba, bgRgb) {
  const a = fgRgba[3];
  return [
    fgRgba[0] * a + bgRgb[0] * (1 - a),
    fgRgba[1] * a + bgRgb[1] * (1 - a),
    fgRgba[2] * a + bgRgb[2] * (1 - a)
  ];
}

function relativeLuminance([r, g, b]) {
  const toLinear = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(rgb1, rgb2) {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('default-off zero noise: renders 0 auto-start chips and keeps row DOM identical when off or getter missing', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const view = makeView();

  // Case 1: getQuotaAutoStartSummary completely undefined
  const envMissing = createQuotaBoardSandbox({ lang: 'en' });
  const specMissing = envMissing.buildQuotaBoardItemsFromView(view, nowMs, {});
  const ctrlMissing = envMissing.createQuotaBoardController(envMissing.boardEl, {});
  ctrlMissing.syncStatic(specMissing.items, { forceStatic: true });
  assert.equal(envMissing.boardEl.querySelectorAll('.qb-autostart-chip').length, 0);
  for (const row of envMissing.boardEl.querySelectorAll('.quota-row')) {
    const titleWrap = row.children[0].children[0].children[0];
    assert.equal(titleWrap.children.length, 3, 'titleWrap must keep exact baseline children when auto-start unavailable');
  }

  // Case 2: explicitly off (weeklyEnabled: false)
  const offSummary = core.summarizeQuotaAutoStartStatus({ config: { weeklyEnabled: false, enabledPools: [] } }, { nowMs });
  const envOff = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: () => offSummary });
  const specOff = envOff.buildQuotaBoardItemsFromView(view, nowMs, {});
  const ctrlOff = envOff.createQuotaBoardController(envOff.boardEl, { onOpenAutoStartSettings: () => {} });
  ctrlOff.syncStatic(specOff.items, { forceStatic: true });
  assert.equal(envOff.boardEl.querySelectorAll('.qb-autostart-chip').length, 0);
  for (const r of ctrlOff.getDebugState().rows) {
    assert.equal(r.autoStartState, null);
    assert.equal(r.autoStartText, '');
  }
});

test('shared and PAYG placeholders retain the enterprise row without personal auto-start controls', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10);
  const view = makeView();
  const pool = view.pools[0];
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [pool.poolKey] },
    cooldowns: [{ account: '…cdef', poolKey: pool.poolKey, windowKey: 'weekly', reason: 'cooldown', untilMs: nowMs + 900000 }]
  }, { nowMs });
  const env = createQuotaBoardSandbox({ getQuotaAutoStartSummary: () => summary });
  for (const [quotaModel, key] of [['enterprise_shared', 'shared'], ['payg_usage', 'payg']]) {
    const flags = { quotaModel, isEnterpriseShared: true, remainingFraction: null };
    Object.assign(pool, flags, { buckets: [{ ...flags, bucketId: 'enterprise-shared', windowKey: key, windowShort: 'TEAM' }] });
    const rows = env.buildQuotaBoardItemsFromView(view, nowMs).items.filter(i => i.groupId === 'gemini');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].windowKey, key);
    assert.equal(rows[0].isEnterpriseShared, true);
    assert.equal(rows[0].autoStartBadge, null);
  }
});

test('armed visibility: shown only on full unstarted windows (pct >= 99.99 && !started), hidden on started windows and 5h when fiveHourEnabled=false', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const summary7dOnly = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: false, enabledPools: ['shared_gemini_main', 'shared_gemini_carbon'] }
  }, { nowMs, accountScopeKey: 'acct_0123456789abcdef' });

  const env = createQuotaBoardSandbox({ lang: 'en', exposeGlobal: true, getQuotaAutoStartSummary: () => summary7dOnly });
  const view = makeView({
    gem7d: { remainingFraction: 0.9999, hasResetTime: false, resetAtMs: null },
    gem5h: { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
    carbon7d: { remainingFraction: 1, hasResetTime: true, resetAtMs: nowMs - 1000 } // expired reset -> unstarted
  });
  const spec = env.buildQuotaBoardItemsFromView(view, nowMs, {});
  const ctrl = env.createQuotaBoardController(env.boardEl, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });

  const dbg = ctrl.getDebugState();
  const gem7dRow = dbg.rows.find(r => r.id === 'gemini-7d');
  const gem5hRow = dbg.rows.find(r => r.id === 'gemini-5h');
  const shared7dRow = dbg.rows.find(r => r.id === 'shared-7d');
  const carbonRow = dbg.rows.find(r => r.poolKey === 'shared_gemini_carbon');

  assert.equal(gem7dRow.autoStartState, 'armed', '99.99% unstarted 7d must show armed');
  assert.equal(gem7dRow.autoStartText, 'Auto-start armed');
  assert.equal(gem5hRow.autoStartState, null, '5h must stay hidden when fiveHourEnabled=false');
  assert.equal(shared7dRow.autoStartState, null, 'unselected pool must stay hidden');
  assert.equal(carbonRow.autoStartState, 'armed', 'extra pool shared_gemini_carbon with expired resetAtMs <= nowMs must show armed');
  assert.equal(gem7dRow.badges.includes('Auto-start armed'), false, 'badgeList must stay strictly separate from autoStart chip');

  // Enable 5h + start 7d window (future resetAtMs) -> 7d armed hides, 5h armed appears
  const summaryWith5h = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: ['shared_gemini_main'] }
  }, { nowMs, accountScopeKey: 'acct_0123456789abcdef' });
  const startedView = makeView({
    gem7d: { remainingFraction: 1, hasResetTime: true, resetAtMs: nowMs + 6 * 86400000 },
    gem5h: { remainingFraction: 1, hasResetTime: false, resetAtMs: null }
  });
  const spec2 = env.buildQuotaBoardItemsFromView(startedView, nowMs, { quotaAutoStartSummary: summaryWith5h });
  ctrl.syncStatic(spec2.items, { forceStatic: true });
  const dbg2 = ctrl.getDebugState();
  assert.equal(dbg2.rows.find(r => r.id === 'gemini-7d').autoStartState, null, 'started window with future resetAtMs must hide armed badge');
  assert.equal(dbg2.rows.find(r => r.id === 'gemini-5h').autoStartState, 'armed', 'full unstarted 5h must show armed when fiveHourEnabled=true');

  // Ensure chip DOM node was actually removed from gemini-7d when armed hid
  const domRows = env.boardEl.querySelectorAll('.quota-row');
  const domGem7d = domRows.find(r => r.getAttribute('data-row-id') === 'gemini-7d');
  assert.equal(domGem7d.querySelectorAll('.qb-autostart-chip').length, 0);
  assert.equal(domGem7d.children[0].children[0].children[0].children.length, 3);

  // Below 99.99% or noPermission must never show armed
  const subFullView = makeView({
    gem7d: { remainingFraction: 0.9998, hasResetTime: false, resetAtMs: null },
    gem5h: { remainingFraction: null, hasResetTime: false, resetAtMs: null }
  });
  const spec3 = env.buildQuotaBoardItemsFromView(subFullView, nowMs, { quotaAutoStartSummary: summaryWith5h });
  ctrl.syncStatic(spec3.items, { forceStatic: true });
  assert.equal(env.boardEl.querySelectorAll('.qb-autostart-chip').length, 0);
});

test('started windows still surface cooldown, in_flight, and paused states; live countdown ticks and clears on expiry', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const acct = 'acct_0123456789abcdef';
  const mask = '…cdef';
  const startedView = makeView({
    accountScopeKey: acct,
    gem7d: { remainingFraction: 0.85, hasResetTime: true, resetAtMs: nowMs + 5 * 86400000 },
    gem5h: { remainingFraction: 0.90, hasResetTime: true, resetAtMs: nowMs + 3 * 3600000 },
    shared7d: { remainingFraction: 0.60, hasResetTime: true, resetAtMs: nowMs + 4 * 86400000 }
  });

  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: ['shared_gemini_main', 'shared_3p_pool'] },
    cooldowns: [
      { account: mask, poolKey: 'shared_gemini_main', windowKey: 'weekly', reason: 'cooldown', untilMs: nowMs + 15 * 60000 },
      { account: mask, poolKey: 'shared_gemini_main', windowKey: '5h', reason: 'in_flight', untilMs: nowMs + 90000 },
      { account: mask, poolKey: 'shared_3p_pool', windowKey: 'weekly', reason: 'reset_time_not_advanced_after_retries', untilMs: nowMs + 6 * 3600000 }
    ]
  }, { nowMs, accountScopeKey: acct });

  const env = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: () => summary });
  const spec = env.buildQuotaBoardItemsFromView(startedView, nowMs, {});
  const ctrl = env.createQuotaBoardController(env.boardEl, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });

  const dbg = ctrl.getDebugState();
  const g7d = dbg.rows.find(r => r.id === 'gemini-7d');
  const g5h = dbg.rows.find(r => r.id === 'gemini-5h');
  const s7d = dbg.rows.find(r => r.id === 'shared-7d');
  assert.equal(g7d.autoStartState, 'cooldown');
  assert.equal(g7d.autoStartText, 'Cooldown 15m');
  assert.equal(g5h.autoStartState, 'in_flight');
  assert.equal(g5h.autoStartText, 'Starting timer');
  assert.equal(s7d.autoStartState, 'paused');
  assert.equal(s7d.autoStartText, 'Auto-start paused');

  // Tick 5 minutes forward -> cooldown text updates live to 10m
  ctrl.tickLiveCountdowns(nowMs + 5 * 60000);
  assert.equal(ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartText, 'Cooldown 10m');

  // Tick past cooldown expiry on a STARTED window -> chip cleanly removed
  ctrl.tickLiveCountdowns(nowMs + 15 * 60000 + 1000);
  const afterExp = ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d');
  assert.equal(afterExp.autoStartState, null);
  assert.equal(afterExp.autoStartText, '');

  // Tick past cooldown expiry on an UNSTARTED full window -> transitions back to armed
  const unstartedView = makeView({
    accountScopeKey: acct,
    gem7d: { remainingFraction: 1, hasResetTime: false, resetAtMs: null }
  });
  const specU = env.buildQuotaBoardItemsFromView(unstartedView, nowMs, { quotaAutoStartSummary: summary });
  ctrl.syncStatic(specU.items, { forceStatic: true });
  assert.equal(ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartState, 'cooldown');
  ctrl.tickLiveCountdowns(nowMs + 15 * 60000 + 1000);
  assert.equal(ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartState, 'armed');
});

test('board ignores invalid balances and timers, and ticks never expire undated pauses or in-flight work', () => {
  const now = Date.UTC(2026, 11, 20, 10);
  const pool = 'shared_gemini_main';
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, enabledPools: [pool] }
  }, { nowMs: now });
  const env = createQuotaBoardSandbox({ getQuotaAutoStartSummary: () => summary });
  const ctrl = env.createQuotaBoardController(env.boardEl, {});
  const update = gem7d => {
    const spec = env.buildQuotaBoardItemsFromView(makeView({ gem7d }), now);
    ctrl.syncStatic(spec.items, { forceStatic: true });
  };
  const state = () => ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartState;
  for (const bad of [
    { remainingFraction: 1.01 },
    { remainingFraction: 1, disabled: true },
    { remainingFraction: 1, hasResetTime: true, resetAtMs: null },
    { remainingFraction: 1, hasResetTime: false, resetAtMs: now + 60000 }
  ]) {
    update(bad);
    assert.equal(state(), null, JSON.stringify(bad));
  }
  for (const status of ['paused', 'in_flight']) {
    summary.pools[pool].windows.weekly = { enabled: true, state: status, untilMs: null };
    update({ remainingFraction: 1, hasResetTime: false });
    assert.equal(state(), status);
    ctrl.tickLiveCountdowns(now + 1000);
    assert.equal(state(), status);
  }
});

test('multi-account scope isolation: Account A block/cooldown never bleeds into Account B', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const acctA = 'acct_aaaaaaaaaaaaaaaa';
  const acctB = 'acct_bbbbbbbbbbbbbbbb';
  const rawState = {
    config: { weeklyEnabled: true, fiveHourEnabled: false, enabledPools: ['shared_gemini_main'] },
    cooldowns: [
      { account: '…aaaa', reason: 'http_429', untilMs: nowMs + 3600000 }
    ]
  };
  const getter = (scopeKey, tNow) => core.summarizeQuotaAutoStartStatus(rawState, { nowMs: tNow, accountScopeKey: scopeKey });
  const env = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: getter });
  const ctrl = env.createQuotaBoardController(env.boardEl, {});

  // Account A sees paused (accountBlocked)
  const specA = env.buildQuotaBoardItemsFromView(makeView({ accountScopeKey: acctA }), nowMs, { accountScopeKey: acctA });
  ctrl.syncStatic(specA.items, { forceStatic: true });
  assert.equal(ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartState, 'paused');

  // Account B (unstarted) sees armed, NOT paused
  const specB = env.buildQuotaBoardItemsFromView(makeView({ accountScopeKey: acctB }), nowMs, { accountScopeKey: acctB });
  ctrl.syncStatic(specB.items, { forceStatic: true });
  assert.equal(ctrl.getDebugState().rows.find(r => r.id === 'gemini-7d').autoStartState, 'armed');

  // Verify no raw accountScopeKey or email ever appears in chip attributes/text
  const chip = env.boardEl.querySelector('.qb-autostart-chip');
  const dump = [chip.textContent, chip.title, chip.getAttribute('aria-label')].join(' ');
  assert.equal(dump.includes(acctA), false);
  assert.equal(dump.includes(acctB), false);
});

test('the 7D window takes priority and a 5H badge opens its own setting only after the weekly timer starts', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10);
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: ['shared_gemini_main'] }
  }, { nowMs });
  const env = createQuotaBoardSandbox({ getQuotaAutoStartSummary: () => summary });
  const clicks = [];
  const ctrl = env.createQuotaBoardController(env.boardEl, { onOpenAutoStartSettings: info => clicks.push(info.targetId) });
  const render = opts => {
    const spec = env.buildQuotaBoardItemsFromView(makeView(opts), nowMs);
    ctrl.syncStatic(spec.items, { forceStatic: true });
    return ctrl.getDebugState().rows.filter(r => r.autoStartState === 'armed').map(r => r.id);
  };
  assert.deepEqual([...render({})], ['gemini-7d']);
  assert.deepEqual([...render({ gem5h: { remainingFraction: 0 } })], []);
  assert.deepEqual([...render({ gem5h: { remainingFraction: 1, disabled: true } })], []);
  assert.deepEqual([...render({ gem7d: { remainingFraction: 0.9, hasResetTime: true, resetAtMs: nowMs + 3600000 } })], ['gemini-5h']);
  env.boardEl.querySelector('.qb-autostart-chip').click();
  assert.deepEqual(clicks, ['ag-ns-row-quotaAutoStartFive']);
});

test('click-to-settings callback fires with targetId and stops event propagation; non-clickable mode renders span', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: false, enabledPools: ['shared_gemini_main'] }
  }, { nowMs });

  const env = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: () => summary });
  const calls = [];
  const ctrl = env.createQuotaBoardController(env.boardEl, {
    onOpenAutoStartSettings: (info) => calls.push(info)
  });
  ctrl.syncStatic(env.buildQuotaBoardItemsFromView(makeView(), nowMs, {}).items, { forceStatic: true });

  const chip = env.boardEl.querySelector('.qb-autostart-chip');
  assert.ok(chip, 'expected clickable chip');
  assert.equal(chip.tagName, 'BUTTON');
  assert.equal(chip.type, 'button');
  assert.equal(chip.style.cursor, 'pointer');
  assert.ok(chip.title.includes('Open auto-start settings'));

  let parentClicked = 0;
  let parentPointerDown = 0;
  const rowEl = env.boardEl.querySelector('.quota-row');
  rowEl.addEventListener('click', () => { parentClicked += 1; });
  rowEl.addEventListener('pointerdown', () => { parentPointerDown += 1; });

  const pdEv = chip.dispatchEvent({ type: 'pointerdown' });
  assert.equal(pdEv.stopped, true);
  assert.equal(parentPointerDown, 0);

  const clickEv = chip.click();
  assert.equal(clickEv.stopped, true);
  assert.equal(clickEv.defaultPrevented, true);
  assert.equal(parentClicked, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0] }, {
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    state: 'armed',
    targetId: 'ag-ns-row-quotaAutoStartWeekly'
  });

  // Non-clickable mode renders <span> without misleading settings click prompt
  const envRo = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: () => summary });
  const ctrlRo = envRo.createQuotaBoardController(envRo.boardEl, {});
  ctrlRo.syncStatic(envRo.buildQuotaBoardItemsFromView(makeView(), nowMs, {}).items, { forceStatic: true });
  const roChip = envRo.boardEl.querySelector('.qb-autostart-chip');
  assert.equal(roChip.tagName, 'SPAN');
  assert.equal(roChip.style.cursor, 'default');
  assert.equal(roChip.title.includes('Open auto-start settings'), false);
});

test('dark & light host theme WCAG AA contrast (>= 4.5:1), live theme sync, font-weight < 600, and zero innerHTML', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: false, enabledPools: ['shared_gemini_main'] }
  }, { nowMs });

  const env = createQuotaBoardSandbox({ lang: 'en', surfaceTone: 'dark', getQuotaAutoStartSummary: () => summary });
  // Check contrast of every state palette in both dark & light modes
  const darkBackdrop = [24, 24, 28];
  const lightBackdrop = [255, 255, 255];
  for (const state of ['armed', 'in_flight', 'cooldown', 'paused']) {
    const darkPal = env.QB_AUTOSTART_PALETTES.dark[state];
    const darkBg = compositeOver(parseColorToRgb(darkPal.bg), darkBackdrop);
    const darkText = parseColorToRgb(darkPal.text).slice(0, 3);
    const darkRatio = contrastRatio(darkText, darkBg);
    assert.ok(darkRatio >= 4.5, `dark ${state} contrast ${darkRatio.toFixed(2)} must be >= 4.5`);

    const lightPal = env.QB_AUTOSTART_PALETTES.light[state];
    const lightBg = compositeOver(parseColorToRgb(lightPal.bg), lightBackdrop);
    const lightText = parseColorToRgb(lightPal.text).slice(0, 3);
    const lightRatio = contrastRatio(lightText, lightBg);
    assert.ok(lightRatio >= 4.5, `light ${state} contrast ${lightRatio.toFixed(2)} must be >= 4.5`);
  }

  // Live theme switch updates chip inline colors without DOM innerHTML writes
  const ctrl = env.createQuotaBoardController(env.boardEl, {});
  ctrl.syncStatic(env.buildQuotaBoardItemsFromView(makeView(), nowMs, {}).items, { forceStatic: true });
  const chip = env.boardEl.querySelector('.qb-autostart-chip');
  assert.equal(chip._innerHtmlWrites, 0, 'chip must use textContent only, zero innerHTML');
  assert.equal(chip.getAttribute('data-surface-tone'), 'dark');
  assert.equal(chip.style.color, '#6EE7B7');
  assert.equal(Number(chip.style.fontWeight) < 600, true, 'font-weight must stay < 600');
  assert.ok(String(chip.style.fontFamily).includes('--ag-host-font-family'));

  ctrl.syncSurfaceTone('light');
  assert.equal(chip.getAttribute('data-surface-tone'), 'light');
  assert.equal(chip.style.color, '#065F46');
  assert.equal(chip.style.backgroundColor, '#ECFDF5');
  assert.equal(chip._innerHtmlWrites, 0);
});

test('RTL Arabic (ar) rendering and 21/21 locale parity with zero parentheses', () => {
  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const acct = 'acct_0123456789abcdef';
  const summary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: ['shared_gemini_main', 'shared_3p_pool'] },
    cooldowns: [
      { account: '…cdef', poolKey: 'shared_gemini_main', windowKey: '5h', reason: 'cooldown', untilMs: nowMs + 12 * 60000 },
      { account: '…cdef', poolKey: 'shared_3p_pool', windowKey: 'weekly', reason: 'circuit_open', untilMs: nowMs + 3600000 }
    ]
  }, { nowMs, accountScopeKey: acct });

  const env = createQuotaBoardSandbox({ lang: 'ar', getQuotaAutoStartSummary: () => summary });
  const ctrl = env.createQuotaBoardController(env.boardEl, { onOpenAutoStartSettings: () => {} });
  ctrl.syncStatic(env.buildQuotaBoardItemsFromView(makeView({ accountScopeKey: acct }), nowMs, {}).items, { forceStatic: true });

  const chips = env.boardEl.querySelectorAll('.qb-autostart-chip');
  assert.equal(chips.length, 3, 'armed (gem7d) + cooldown (gem5h) + paused (shared7d)');
  for (const ch of chips) {
    assert.match(ch.textContent, /[\u0600-\u06FF]/, `expected Arabic label: ${ch.textContent}`);
    assert.equal(/[()（）]/.test(ch.textContent), false, `zero parens in label: ${ch.textContent}`);
    assert.equal(/[()（）]/.test(ch.title), false, `zero parens in title: ${ch.title}`);
    assert.equal(ch.getAttribute('dir'), null, 'must inherit host RTL dir rather than forcing ltr');
    assert.equal(ch.style.marginLeft, undefined);
    assert.equal(ch.style.marginRight, undefined);
  }

  // Verify all 18 JSON locales have all 9 keys non-empty, placeholder-matched, and paren-free
  const localeFiles = fs.readdirSync(LOCALES_DIR).filter(f => f.endsWith('.json'));
  assert.equal(localeFiles.length, 18);
  for (const file of localeFiles) {
    const json = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, file), 'utf8'));
    for (const key of AUTOSTART_KEYS) {
      const val = json[key];
      assert.equal(typeof val, 'string', `${file} missing ${key}`);
      assert.ok(val.trim().length > 0, `${file} empty ${key}`);
      assert.equal(/[()（）]/.test(val), false, `${file} ${key} must not contain parentheses`);
      if (key === 'quota.board.autoStartCooldown' || key === 'quota.board.autoStartCooldownTip') {
        assert.ok(val.includes('{time}'), `${file} ${key} must preserve {time} placeholder`);
      }
    }
  }
});

test('billing and board share scoped status, ignore late results and reflect opt-out without opening settings', async () => {
  const slice = (from, to) => {
    const start = MAIN_SRC.indexOf(from);
    const end = MAIN_SRC.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start);
    return MAIN_SRC.slice(start, end);
  };
  const a = 'acct_aaaa11112222cdef', b = 'acct_bbbb44445555cdef';
  const pool = 'shared_gemini_main';
  const opts = { weeklyEnabled: true, enabledPools: [pool] };
  const requests = [], paints = [];
  const quotaState = { accountScopeKey: a };
  const state = { disposed: false };
  let clock = Date.UTC(2026, 11, 20);
  const context = {
    __AGContextMeterCore: core, quotaState, state, opts, accountsUiState: {}, lastComputedQuotaView: null,
    ANTIGRAVITY_TOKEN_DATA: {}, quotaBoardCtrl: {}, hasLiveHttpBridge: () => false,
    Date: class extends Date { static now() { return clock; } },
    window: { contextMeterAPI: { quotaAutoStartAction: body => new Promise(resolve => requests.push({ body, resolve })) } },
    callBackendWithPriority: async ({ ipcCall }) => ({ result: await ipcCall() }),
    renderQuotaBoard: () => paints.push('board'), syncHostSettingsUi: () => {},
    usageBillingCenter: { refreshQuotaStatus: () => paints.push('billing') }
  };
  const readStart = MAIN_SRC.indexOf('read: () =>', MAIN_SRC.indexOf('const usageBillingCenter ='));
  const readEnd = MAIN_SRC.indexOf('normalize:', readStart);
  assert.ok(readStart > 0 && readEnd > readStart);
  const env = vm.runInNewContext([
    'let userActionSeq = 0;',
    slice('const quotaProbePools = [', 'const VALID_AUTO_QUOTA_INTERVAL_MINS ='),
    slice('function getQuotaAutoStartSummary(', '/* @INSERT_USAGE_BILLING_MODULE */'),
    '({ readStatus: getQuotaAutoStartSummary, hydrate: hydrateQuotaAutoStartStatusIfNeeded,',
    'enable: () => { quotaAutoStart = readQuotaStartOptions(opts); },',
    MAIN_SRC.slice(readStart, readEnd), '})'
  ].join('\n'), context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const reply = (config, cooldowns = []) => ({ ok: true, scoped: true, config, cooldowns });
  env.read();
  assert.equal(requests.length, 0, 'default off');
  env.enable();
  env.read();
  env.read();
  void env.hydrate(clock);
  assert.equal(requests.length, 1, 'billing alone starts a read and board coalesces');
  assert.equal(requests[0].body.accountScopeKey, a);
  assert.equal(env.readStatus(a, clock)?.pools[pool]?.state ?? null, null, 'unverified status stays hidden');
  quotaState.accountScopeKey = b;
  env.read();
  assert.equal(requests[1].body.accountScopeKey, b);
  requests[1].resolve(reply(opts, [{ account: '…cdef', untilMs: clock + 90000, reason: 'http_429' }]));
  await flush();
  assert.equal(env.read().quotaAutoStart.pools[pool].state, 'paused');
  assert.equal(env.readStatus({ accountScopeKey: b, nowMs: clock + 100000 }).pools[pool].state, 'armed');
  assert.equal(env.readStatus(a, clock), null);
  assert.ok(paints.includes('billing') && paints.includes('board'));
  requests[0].resolve(reply({ weeklyEnabled: false }));
  await flush();
  assert.equal(env.readStatus(clock).pools[pool].state, 'paused');
  clock += 31000;
  env.read();
  requests[2].resolve(reply({ weeklyEnabled: false }));
  await flush();
  assert.equal(env.readStatus(clock).weeklyEnabled, false, 'another client disabled auto-start');
  env.read();
  assert.equal(requests.length, 3);
  env.enable();
  quotaState.accountScopeKey = a;
  env.read();
  state.disposed = true;
  const before = paints.length;
  requests[3].resolve(reply(opts));
  await flush();
  assert.equal(paints.length, before);
});

test('the board opens the common settings route and billing uses a bounded weekly query', async () => {
  const sections = [], queries = [];
  const snippet = MAIN_SRC.match(/onOpenAutoStartSettings:\s*(\(info\)\s*=>\s*\{[^\n]*\n[\s\S]*?\n      \})/);
  assert.ok(snippet);
  const open = vm.runInNewContext('(' + snippet[1] + ')', { openContextSettings: o => sections.push(o.section) });
  open({ targetId: 'ag-ns-row-quotaAutoStartFive' });
  open();
  assert.deepEqual(sections, ['ag-ns-row-quotaAutoStartFive', 'ag-ns-row-quotaAutoStartWeekly']);
  const start = MAIN_SRC.indexOf('getQuotaLedger: (accountScopeKey)', MAIN_SRC.indexOf('const usageBillingCenter ='));
  const method = MAIN_SRC.slice(start, MAIN_SRC.indexOf('read: () =>', start));
  const deps = vm.runInNewContext('({' + method + '})', { getQuotaLedger: query => queries.push(query) });
  const scope = 'acct_1111222233334444';
  await deps.getQuotaLedger(scope);
  assert.equal(queries[0].accountScopeKey, scope);
  assert.equal(queries[0].windowKey, 'weekly');
  assert.equal(queries[0].profileOverview, true);
  assert.equal(queries[0].includeSubagentSplit, false);
  assert.ok(Math.abs((Date.now() - Date.parse(queries[0].startDayYmd)) / 86400000 - 60) < 2);
  assert.equal(/innerHTML/.test(QUOTA_BOARD_SRC.slice(QUOTA_BOARD_SRC.indexOf('QB_AUTOSTART_PALETTES'), QUOTA_BOARD_SRC.indexOf('function qbParseCssColorLuminance'))), false);
});
