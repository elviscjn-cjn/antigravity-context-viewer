'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const autostart = require('../lib/meter-quota-autostart');

const ROOT = path.join(__dirname, '..');
const QUOTA_BOARD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
const AUTOSTART_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-quota-autostart.js'), 'utf8');

const MAIN_POOL = 'shared_gemini_main';
const THIRD_POOL = 'shared_3p_pool';
const CARBON_POOL = 'shared_gemini_carbon';
const HELIUM_POOL = 'shared_gemini_helium';
const ACCOUNT_A = 'acct_0123456789abcdef';
const ACCOUNT_B = 'acct_fedcba9876543210';
const ACCOUNT_COLLISION = 'acct_111111111111cdef';
const SOURCE = 'host_quota_summary';
const NOW = Date.UTC(2026, 11, 25, 10, 0, 0);
const MINUTE = 60000;

const FULL_BUCKET = Object.freeze({ remainingFraction: 1, hasResetTime: false, resetAtMs: null, source: SOURCE });
const ACTIVE_BUCKET = Object.freeze({ remainingFraction: 0.88, hasResetTime: true, resetAtMs: NOW + 7 * 86400000, source: SOURCE });

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createMiniElement(tag, ownerDocument) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();
  const style = {};
  style.setProperty = (k, v) => { style[k] = String(v); };
  style.getPropertyValue = (k) => style[k] || '';
  return {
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
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v ?? ''); },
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
      if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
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
      for (const fn of (listeners.get(event.type) || [])) fn(event);
      if (!event.stopped && this.parentNode) this.parentNode.dispatchEvent(event);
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
}

function createQuotaBoardSandbox({ lang = 'en', getQuotaAutoStartSummary } = {}) {
  const i18nCtx = {};
  vm.createContext(i18nCtx);
  vm.runInContext(I18N_SRC + '\nthis.__I18N = PANEL_I18N;', i18nCtx);
  const dict = i18nCtx.__I18N;
  const t = (key, vars = {}) => {
    const raw = dict[key]?.[lang] ?? dict[key]?.en ?? key;
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  };

  const doc = {
    documentElement: null,
    createElement(tag) { return createMiniElement(tag, doc); },
    createElementNS(_ns, tag) { return createMiniElement(tag, doc); }
  };
  doc.documentElement = createMiniElement('html', doc);
  const boardEl = doc.createElement('div');
  boardEl.setAttribute('data-surface-tone', 'dark');

  const sandbox = {
    document: doc,
    window: {
      getComputedStyle: () => ({
        backgroundColor: 'rgb(24, 24, 28)',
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
    resolveTheme: () => 'dark',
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
    ...(typeof getQuotaAutoStartSummary === 'function' ? { getQuotaAutoStartSummary } : {})
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    QUOTA_BOARD_SRC + '\nthis.__exports = { buildQuotaBoardItemsFromView, createQuotaBoardController, qbResolveRowAutoStartBadge };',
    sandbox
  );
  return { ...sandbox.__exports, doc, boardEl, t };
}

test('R28-01: QUOTA_AUTOSTART_POOLS natively includes shared_gemini_helium without dual-track drift and preserves normalizePredictionGeneration', () => {
  assert.deepEqual(
    [...core.QUOTA_AUTOSTART_POOLS],
    [MAIN_POOL, THIRD_POOL, CARBON_POOL, HELIUM_POOL]
  );
  assert.equal(autostart.QUOTA_AUTOSTART_POOLS, core.QUOTA_AUTOSTART_POOLS);
  assert.equal(AUTOSTART_SRC.includes('SELECTABLE_POOLS'), false);
  assert.equal(AUTOSTART_SRC.includes('augmentSummaryForSelectablePools'), false);

  assert.equal(typeof core.normalizePredictionGeneration, 'function');
  assert.deepEqual(core.normalizePredictionGeneration(), {
    predictMaxTokens: 96,
    predictInlineMaxTokens: 64,
    predictReasoningEffort: ''
  });
  assert.deepEqual(core.normalizePredictionGeneration({
    predictMaxTokens: 512,
    predictInlineMaxTokens: 128,
    predictReasoningEffort: 'low'
  }), {
    predictMaxTokens: 512,
    predictInlineMaxTokens: 128,
    predictReasoningEffort: 'low'
  });

  const off = core.summarizeQuotaAutoStartStatus({});
  assert.equal(off.enabled, false);
  assert.equal(off.blockReason, 'weekly_disabled');
  assert.deepEqual(off.enabledPools, []);
  assert.equal(off.pools[HELIUM_POOL]?.state, 'off');
  assert.equal(off.pools[HELIUM_POOL]?.selected, false);

  const heliumOnly = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [HELIUM_POOL] }
  }, { nowMs: NOW, accountScopeKey: ACCOUNT_A });
  assert.equal(heliumOnly.enabled, true);
  assert.equal(heliumOnly.blockReason, '');
  assert.deepEqual(heliumOnly.enabledPools, [HELIUM_POOL]);
  assert.equal(heliumOnly.pools[HELIUM_POOL].selected, true);
  assert.equal(heliumOnly.pools[HELIUM_POOL].armed, true);
  assert.equal(heliumOnly.pools[HELIUM_POOL].state, 'armed');
  assert.deepEqual(heliumOnly.pools[HELIUM_POOL].watchWindows, ['weekly', '5h']);
  assert.equal(heliumOnly.pools[MAIN_POOL].state, 'off');

  const maskA = '…' + ACCOUNT_A.slice(-4);
  const heliumCooldown = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [HELIUM_POOL] },
    cooldowns: [
      { account: maskA, poolKey: HELIUM_POOL, windowKey: 'weekly', untilMs: NOW + 25 * MINUTE, reason: 'verified' }
    ],
    audit: [
      { atMs: NOW - 5000, account: maskA, poolKey: HELIUM_POOL, windowKey: 'weekly', modelId: 'MODEL_PLACEHOLDER_M558', durationMs: 15000, result: 'verified', verified: true }
    ]
  }, { nowMs: NOW, accountScopeKey: ACCOUNT_A });
  assert.equal(heliumCooldown.enabled, true);
  assert.equal(heliumCooldown.pools[HELIUM_POOL].state, 'cooldown');
  assert.equal(heliumCooldown.pools[HELIUM_POOL].windows.weekly.state, 'cooldown');
  assert.equal(heliumCooldown.pools[HELIUM_POOL].windows['5h'].state, 'cooldown');
  assert.equal(heliumCooldown.pools[HELIUM_POOL].lastAttempt?.modelId, 'MODEL_PLACEHOLDER_M558');
  assert.equal(heliumCooldown.pools[HELIUM_POOL].lastAttempt?.verified, true);
});

test('R28-01: quota-board natively renders auto-start badges for shared_gemini_helium across armed, 5h, cooldown, paused, and click-to-settings', () => {
  const makeHeliumView = ({ helium7d, helium5h, useSharedKeyOnly = false } = {}) => ({
    accountScopeKey: ACCOUNT_A,
    currentModel: { poolKey: HELIUM_POOL },
    pools: [
      {
        poolKey: MAIN_POOL,
        models: ['gemini-4-neon-high'],
        buckets: [
          { bucketId: 'gemini_weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.7, hasResetTime: true, resetAtMs: NOW + 5 * 86400000 },
          { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.8, hasResetTime: true, resetAtMs: NOW + 3 * 3600000 }
        ]
      },
      {
        poolKey: THIRD_POOL,
        models: ['claude-sonnet-5'],
        buckets: [
          { bucketId: '3p_weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.6, hasResetTime: true, resetAtMs: NOW + 4 * 86400000 },
          { bucketId: '3p_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.9, hasResetTime: true, resetAtMs: NOW + 2 * 3600000 }
        ]
      },
      {
        ...(useSharedKeyOnly ? { sharedKey: HELIUM_POOL } : { poolKey: HELIUM_POOL }),
        title: 'Gemini Helium',
        models: ['MODEL_PLACEHOLDER_M558'],
        buckets: [
          { bucketId: 'helium_weekly', windowKey: 'weekly', windowShort: '7d', ...helium7d },
          { bucketId: 'helium_5h', windowKey: '5h', windowShort: '5h', ...helium5h }
        ]
      }
    ]
  });

  const armedSummary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [HELIUM_POOL] }
  }, { nowMs: NOW, accountScopeKey: ACCOUNT_A });

  const env = createQuotaBoardSandbox({ lang: 'en', getQuotaAutoStartSummary: () => armedSummary });
  const clicked = [];
  const ctrl = env.createQuotaBoardController(env.boardEl, {
    onOpenAutoStartSettings: (info) => clicked.push(info)
  });

  const specWeekly = env.buildQuotaBoardItemsFromView(
    makeHeliumView({
      helium7d: { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
      helium5h: { remainingFraction: 1, hasResetTime: false, resetAtMs: null }
    }),
    NOW,
    {}
  );
  ctrl.syncStatic(specWeekly.items, { forceStatic: true });
  const weeklyRows = ctrl.getDebugState().rows.filter(r => r.poolKey === HELIUM_POOL);
  assert.equal(weeklyRows.length, 2);
  assert.equal(weeklyRows.find(r => r.id.includes('helium_weekly')).autoStartState, 'armed');
  assert.equal(weeklyRows.find(r => r.id.includes('helium_5h')).autoStartState, null);

  const heliumChip = env.boardEl.querySelector('.qb-autostart-chip');
  assert.ok(heliumChip);
  assert.equal(heliumChip.getAttribute('data-pool-key'), HELIUM_POOL);
  heliumChip.click();
  assert.equal(clicked.length, 1);
  assert.equal(clicked[0].poolKey, HELIUM_POOL);
  assert.equal(clicked[0].windowKey, 'weekly');

  const specFive = env.buildQuotaBoardItemsFromView(
    makeHeliumView({
      helium7d: { remainingFraction: 0.92, hasResetTime: true, resetAtMs: NOW + 6 * 86400000 },
      helium5h: { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
      useSharedKeyOnly: true
    }),
    NOW,
    {}
  );
  ctrl.syncStatic(specFive.items, { forceStatic: true });
  const fiveRows = ctrl.getDebugState().rows.filter(r => r.poolKey === HELIUM_POOL);
  assert.equal(fiveRows.find(r => r.id.includes('helium_weekly')).autoStartState, null);
  assert.equal(fiveRows.find(r => r.id.includes('helium_5h')).autoStartState, 'armed');

  const maskA = '…' + ACCOUNT_A.slice(-4);
  const cdSummary = core.summarizeQuotaAutoStartStatus({
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [HELIUM_POOL] },
    cooldowns: [
      { account: maskA, poolKey: HELIUM_POOL, windowKey: 'weekly', untilMs: NOW + 10 * MINUTE, reason: 'cooldown' }
    ]
  }, { nowMs: NOW, accountScopeKey: ACCOUNT_A });
  const specCd = env.buildQuotaBoardItemsFromView(
    makeHeliumView({
      helium7d: { remainingFraction: 1, hasResetTime: false, resetAtMs: null },
      helium5h: { remainingFraction: 1, hasResetTime: false, resetAtMs: null }
    }),
    NOW,
    { quotaAutoStartSummary: cdSummary }
  );
  ctrl.syncStatic(specCd.items, { forceStatic: true });
  assert.equal(ctrl.getDebugState().rows.find(r => r.id.includes('helium_weekly')).autoStartState, 'cooldown');
  ctrl.tickLiveCountdowns(NOW + 10 * MINUTE + 1000);
  assert.equal(ctrl.getDebugState().rows.find(r => r.id.includes('helium_weekly')).autoStartState, 'armed');

  const minimalSummary = {
    weeklyEnabled: true,
    fiveHourEnabled: false,
    enabled: true,
    channel: 'conversation_ls',
    enabledPools: [HELIUM_POOL],
    pools: {}
  };
  const fallbackBadge = env.qbResolveRowAutoStartBadge({
    poolKey: HELIUM_POOL,
    windowKey: 'weekly',
    noPermission: false,
    isFullUnstarted: true
  }, minimalSummary, NOW);
  assert.equal(fallbackBadge?.state, 'armed');
  assert.equal(fallbackBadge?.poolKey, HELIUM_POOL);
});

test('R28-02: evaluateAndTrigger avoids starving remaining pools when an earlier pool fails non-haltingly and falls back to fresh snapshot', async (t) => {
  const stateDir = makeTmpDir(t, 'rsi-w28-no-starve-');
  let clock = NOW;
  const sent = [];

  const models = [
    { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' },
    { modelId: 'MODEL_PLACEHOLDER_M558', label: 'Gemini Helium (Low)' },
    { modelId: 'claude-haiku-4', label: 'Claude Haiku' }
  ];

  const initialSnap = {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT_A,
    fetchedAtMs: clock,
    clientModelConfigs: models,
    pools: {
      [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } },
      [THIRD_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } },
      [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } }
    }
  };

  const startedPools = new Set();
  const ctrl = autostart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [MAIN_POOL, THIRD_POOL, HELIUM_POOL] }),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async (item) => {
      sent.push({ poolKey: item.poolKey, modelId: item.modelId });
      if (item.poolKey === MAIN_POOL) {
        clock += 5000;
        throw new Error('probe_timeout');
      }
      startedPools.add(item.poolKey);
      return { ok: true };
    },
    fetchQuota: async () => ({
      source: SOURCE,
      isFresh: true,
      accountScopeKey: ACCOUNT_A,
      fetchedAtMs: clock,
      pools: {
        [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } },
        [THIRD_POOL]: { source: SOURCE, buckets: { weekly: startedPools.has(THIRD_POOL) ? ACTIVE_BUCKET : FULL_BUCKET, '5h': FULL_BUCKET } },
        [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: startedPools.has(HELIUM_POOL) ? ACTIVE_BUCKET : FULL_BUCKET, '5h': FULL_BUCKET } }
      }
    })
  });

  const res = await ctrl.evaluateAndTrigger(initialSnap);
  assert.equal(res.ok, true);
  assert.equal(res.results.length, 3);
  assert.equal(res.results[0].poolKey, MAIN_POOL);
  assert.equal(res.results[0].result, 'trigger_failed');
  assert.equal(res.results[1].poolKey, THIRD_POOL);
  assert.equal(res.results[1].verified, true);
  assert.equal(res.results[2].poolKey, HELIUM_POOL);
  assert.equal(res.results[2].verified, true);
  assert.deepEqual(sent.map(s => s.poolKey), [MAIN_POOL, THIRD_POOL, HELIUM_POOL]);
  assert.equal(sent[2].modelId, 'MODEL_PLACEHOLDER_M558');

  const expiredDir = makeTmpDir(t, 'rsi-w28-expired-fallback-');
  let expiredClock = NOW;
  const expiredSent = [];
  const expiredCtrl = autostart.createQuotaAutoStartController({
    stateDir: expiredDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [MAIN_POOL, HELIUM_POOL] }),
    nowFn: () => expiredClock,
    delay: async (ms) => { expiredClock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async (item) => {
      expiredSent.push(item.poolKey);
      expiredClock += 4 * MINUTE;
      throw new Error('probe_timeout');
    },
    fetchQuota: async () => null
  });
  const expiredRes = await expiredCtrl.evaluateAndTrigger({
    ...initialSnap,
    fetchedAtMs: NOW
  });
  assert.equal(expiredRes.ok, true);
  assert.deepEqual(expiredSent, [MAIN_POOL]);
  assert.equal(expiredRes.results.length, 1);

  const haltDir = makeTmpDir(t, 'rsi-w28-halt-stop-');
  let haltClock = NOW;
  const haltSent = [];
  const haltCtrl = autostart.createQuotaAutoStartController({
    stateDir: haltDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [MAIN_POOL, HELIUM_POOL] }),
    nowFn: () => haltClock,
    delay: async (ms) => { haltClock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async (item) => {
      haltSent.push(item.poolKey);
      throw Object.assign(new Error('rate_limited'), { status: 429 });
    },
    fetchQuota: async () => null
  });
  const haltRes = await haltCtrl.evaluateAndTrigger({
    ...initialSnap,
    fetchedAtMs: haltClock
  });
  assert.equal(haltRes.ok, true);
  assert.equal(haltRes.results.length, 1);
  assert.equal(haltRes.results[0].result, 'http_429');
  assert.deepEqual(haltSent, [MAIN_POOL]);
  assert.equal(haltCtrl.isBlocked(ACCOUNT_A), true);
});

test('R28-02: evaluateAndTrigger forwards opts.clientModelConfigs, planStatus, listRunningConversations, and invokeTrigger to subsequent pools', async (t) => {
  const stateDir = makeTmpDir(t, 'rsi-w28-opts-forward-');
  let clock = NOW;
  let listCalls = 0;
  const triggered = [];
  const startedPools = new Set();

  const models = [
    { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' },
    { modelId: 'MODEL_PLACEHOLDER_M558', label: 'Gemini Helium (Low)' }
  ];

  const ctrl = autostart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [MAIN_POOL, HELIUM_POOL] }),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    fetchQuota: async () => ({
      source: SOURCE,
      isFresh: true,
      accountScopeKey: ACCOUNT_A,
      fetchedAtMs: clock,
      pools: {
        [MAIN_POOL]: { source: SOURCE, buckets: { weekly: startedPools.has(MAIN_POOL) ? ACTIVE_BUCKET : FULL_BUCKET, '5h': FULL_BUCKET } },
        [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: startedPools.has(HELIUM_POOL) ? ACTIVE_BUCKET : FULL_BUCKET, '5h': FULL_BUCKET } }
      }
    })
  });

  const snapWithoutModels = {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT_A,
    fetchedAtMs: clock,
    pools: {
      [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } },
      [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } }
    }
  };

  const res = await ctrl.evaluateAndTrigger(snapWithoutModels, {
    clientModelConfigs: models,
    planStatus: { tierKey: 'pro', tierName: 'Pro' },
    listRunningConversations: async () => {
      listCalls += 1;
      return [];
    },
    invokeTrigger: async (item) => {
      triggered.push({ poolKey: item.poolKey, modelId: item.modelId });
      startedPools.add(item.poolKey);
      return { ok: true };
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.results.length, 2);
  assert.equal(res.results[0].poolKey, MAIN_POOL);
  assert.equal(res.results[0].verified, true);
  assert.equal(res.results[1].poolKey, HELIUM_POOL);
  assert.equal(res.results[1].verified, true);
  assert.equal(res.results[1].skipped, undefined);
  assert.equal(listCalls, 2);
  assert.deepEqual(triggered, [
    { poolKey: MAIN_POOL, modelId: 'gemini-3.8-flash-lite' },
    { poolKey: HELIUM_POOL, modelId: 'MODEL_PLACEHOLDER_M558' }
  ]);
});

test('R28-02: scoped getStatus preserves real account-filtered lastAttempt while keeping strict redaction and suffix collision isolation', async (t) => {
  const stateDir = makeTmpDir(t, 'rsi-w28-scoped-audit-');
  let clock = NOW;

  const makeSnapFor = (scopeKey) => ({
    source: SOURCE,
    isFresh: true,
    accountScopeKey: scopeKey,
    fetchedAtMs: clock,
    clientModelConfigs: [
      { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' },
      { modelId: 'MODEL_PLACEHOLDER_M558', label: 'Gemini Helium (Low)' }
    ],
    pools: {
      [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } },
      [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } }
    }
  });

  const ctrl = autostart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [MAIN_POOL, HELIUM_POOL] }),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async () => ({ ok: true }),
    fetchQuota: async ({ accountScopeKey, target }) => ({
      source: SOURCE,
      isFresh: true,
      accountScopeKey,
      fetchedAtMs: clock,
      pools: {
        [target.poolKey]: { source: SOURCE, buckets: { weekly: ACTIVE_BUCKET, '5h': FULL_BUCKET } }
      }
    })
  });

  await ctrl.evaluateAndTrigger({
    ...makeSnapFor(ACCOUNT_A),
    pools: { [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } } }
  });
  clock += 5000;
  await ctrl.evaluateAndTrigger({
    ...makeSnapFor(ACCOUNT_B),
    pools: { [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } } }
  });

  const statusA = ctrl.getStatus(ACCOUNT_A);
  assert.equal(statusA.ok, true);
  assert.equal(statusA.scoped, true);
  assert.deepEqual(statusA.audit, []);
  assert.equal(statusA.summary.pools[HELIUM_POOL].lastAttempt?.verified, true);
  assert.equal(statusA.summary.pools[HELIUM_POOL].lastAttempt?.modelId, 'MODEL_PLACEHOLDER_M558');
  assert.equal(statusA.summary.pools[HELIUM_POOL].lastAttempt?.result, 'verified');
  assert.equal(statusA.summary.pools[MAIN_POOL].lastAttempt, null);
  assert.doesNotMatch(JSON.stringify(statusA), /acct_|@/);

  const statusB = ctrl.getStatus(ACCOUNT_B);
  assert.equal(statusB.ok, true);
  assert.equal(statusB.summary.pools[MAIN_POOL].lastAttempt?.verified, true);
  assert.equal(statusB.summary.pools[MAIN_POOL].lastAttempt?.modelId, 'gemini-3.8-flash-lite');
  assert.equal(statusB.summary.pools[HELIUM_POOL].lastAttempt, null);
  assert.doesNotMatch(JSON.stringify(statusB), /acct_|@/);

  const statusCollision = ctrl.getStatus(ACCOUNT_COLLISION);
  assert.equal(statusCollision.ok, true);
  assert.equal(statusCollision.summary.pools[HELIUM_POOL].lastAttempt, null);
  assert.equal(statusCollision.summary.pools[MAIN_POOL].lastAttempt, null);
  assert.doesNotMatch(JSON.stringify(statusCollision), /acct_|@/);

  const fullStatus = ctrl.getStatus();
  assert.equal(fullStatus.ok, true);
  assert.equal(fullStatus.audit.length, 2);
  assert.doesNotMatch(JSON.stringify(fullStatus), /acct_|@/);

  const legacyDir = makeTmpDir(t, 'rsi-w28-legacy-audit-');
  const legacyFile = path.join(legacyDir, autostart.QUOTA_AUTOSTART_STATE_FILE);
  fs.writeFileSync(legacyFile, JSON.stringify({
    schemaVersion: 1,
    windows: {
      [`${ACCOUNT_A}/${HELIUM_POOL}/weekly`]: {
        untilMs: NOW + 30 * MINUTE,
        attempts: 1,
        reason: 'verified'
      }
    },
    blocks: {},
    orphans: [],
    audit: [
      {
        atMs: NOW - 10000,
        account: '…cdef',
        poolKey: HELIUM_POOL,
        windowKey: 'weekly',
        modelId: 'MODEL_PLACEHOLDER_M558',
        durationMs: 15000,
        result: 'verified',
        verified: true
      }
    ]
  }), 'utf8');

  const legacyCtrl = autostart.createQuotaAutoStartController({
    stateDir: legacyDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: false, enabledPools: [HELIUM_POOL] }),
    nowFn: () => NOW
  });
  const legacyStatusA = legacyCtrl.getStatus(ACCOUNT_A);
  assert.equal(legacyStatusA.ok, true);
  assert.equal(legacyStatusA.summary.pools[HELIUM_POOL].lastAttempt?.modelId, 'MODEL_PLACEHOLDER_M558');

  legacyCtrl.blockAccount(ACCOUNT_COLLISION, 'http_429');
  const legacyAfterCollision = legacyCtrl.getStatus(ACCOUNT_COLLISION);
  assert.equal(legacyAfterCollision.ok, true);
  assert.equal(legacyAfterCollision.summary.pools[HELIUM_POOL].lastAttempt, null);
});
