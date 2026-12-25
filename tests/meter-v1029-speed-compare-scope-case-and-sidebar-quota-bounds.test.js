'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const speedCompare = require('../src/renderer/model-speed-compare');
const { createSidebarAccountController } = require('../src/renderer/sidebar-account');

test('切片11-1: model-speed-compare 跨大小写 accountScopeKey 与聚合/缺失速度桶严格对齐并保留 cacheCreationTokens', () => {
  const scopeLower = 'acct_0123456789abcdef';
  const scopeUpper = 'ACCT_0123456789ABCDEF';
  const scopeMixed = 'Acct_0123456789AbCdEf';

  const records = speedCompare.collectSpeedLedgerRecords({
    speedRecords: [
      {
        callId: 'sp_1',
        source: 'CLI',
        accountScopeKey: scopeUpper,
        model: 'claude-opus-5-5',
        date: '2026-12-14',
        timestamp: Date.parse('2026-12-14T10:00:00Z'),
        inputTokens: 1000,
        outputTokens: 200,
        durationSec: 2.0,
        ttftSec: 0.4,
        streamingSec: 1.6,
        tps: 100,
        streamingTps: 125
      }
    ],
    speedAggregateBuckets: [
      {
        source: 'CLI',
        accountScopeKey: scopeMixed,
        model: 'claude-opus-5-5',
        date: '2026-12-13',
        count: 5,
        durationCount: 5,
        durationSecSum: 10,
        ttftCount: 5,
        ttftSecSum: 2,
        streamingCount: 5,
        streamingSecSum: 8,
        tpsCount: 5,
        tpsSum: 500,
        streamingTpsCount: 5,
        streamingTpsSum: 625,
        inputTokens: 5000,
        cacheCreationTokens: 12345,
        cacheReadTokens: 20000,
        outputTokens: 1000,
        totalTokens: 38345
      }
    ],
    missingCallBuckets: [
      {
        source: 'CLI',
        accountScopeKey: scopeUpper,
        model: 'claude-opus-5-5',
        date: '2026-12-12',
        count: 3
      }
    ]
  });

  assert.equal(records._speedAggregateBuckets.length, 1);
  assert.equal(records._speedAggregateBuckets[0].accountScopeKey, scopeLower);
  assert.equal(records._speedAggregateBuckets[0].cacheCreationTokens, 12345);
  assert.equal(records._speedAggregateBuckets[0].source, 'cli');

  const pool = speedCompare.filterAndBuildModelPool(records, {
    dateRange: 'all',
    source: 'CLI',
    accountScope: scopeUpper,
    todayStr: '2026-12-14'
  });
  const models = pool.models;
  assert.equal(models.length, 1);
  assert.equal(models[0].totalCalls, 9, '原始记录(1) + 聚合速度桶(5) + 缺失速度桶(3) 必须全量命中');
  assert.equal(models[0].cliCalls, 9);
  assert.equal(models[0].desktopCalls, 0);
  assert.equal(models[0].missingSpeedCount, 3);
});

test('切片11-2: sidebar-account 跳过无权限池、免疫空串/布尔 remainingFraction 与 null credits 误报 0', () => {
  const ctrl = createSidebarAccountController({ t: (k) => k });

  const dual = ctrl.resolveDualWindowQuota({
    email: 'test@example.com',
    quotaSnapshot: {
      credits: { remaining: null, available: null, unit: 'credits' },
      pools: [
        {
          poolKey: 'shared_gemini_main',
          noPermission: true,
          buckets: [{ windowShort: '5h', remainingFraction: 0.9 }]
        },
        {
          poolKey: 'shared_3p_pool',
          title: 'Claude / GPT',
          buckets: [
            { windowShort: '5h', remainingFraction: '' },
            { bucketId: 'pool-weekly', remainingFraction: 0.72 }
          ]
        }
      ]
    }
  }, null);

  assert.equal(dual.poolKey, 'shared_3p_pool', '主池无权限时应自动跳过并回退至有权限池');
  assert.equal(dual.pct5h, null, 'remainingFraction: "" 绝不可被 Number("")===0 误报成 0%');
  assert.equal(dual.pctWeekly, 72);
  assert.equal(dual.credits, null, 'credits.remaining=null 绝不可被 Number(null)===0 误报成 0 credits');

  const hintGood = ctrl.resolveCompactQuotaHint({
    quotaSnapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          status: 'no_permission',
          buckets: [{ windowShort: '5h', remainingFraction: 0.99 }]
        },
        {
          poolKey: 'shared_3p_pool',
          buckets: [
            { windowKey: 'quota', remainingFraction: 0.1 },
            { bucketId: 'quota_weekly', remainingFraction: 0.65 }
          ]
        }
      ]
    }
  });
  assert.equal(hintGood.pct, 65);
  assert.equal(hintGood.text, '7D 65%');

  const hintCorrupt = ctrl.resolveCompactQuotaHint({
    quotaSnapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          buckets: [{ windowShort: '5h', remainingFraction: false }]
        }
      ]
    }
  });
  assert.equal(hintCorrupt.pct, null);
  assert.equal(hintCorrupt.tone, 'muted');
});

test('sidebar-account: resolveDualWindowQuota 严格校验账号身份与新鲜度，拒绝跨账号/丢弃/未校验 quotaView 并回退至 acc.quotaSnapshot', () => {
  const ctrl = createSidebarAccountController({ t: (k) => k });

  const accB = {
    accountId: 'acc-b',
    accountScopeKey: 'ACCT_B_SCOPE',
    email: 'UserB@Example.com',
    lastQuotaUpdatedAtMs: 1700000002000,
    quotaSnapshot: {
      credits: { remaining: 500, unit: 'credits' },
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Account B Main Pool',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.95, countdownText: '4h 50m' },
            { windowKey: 'weekly', remainingFraction: 0.88, countdownText: '6d 12h' }
          ]
        }
      ]
    }
  };

  const quotaViewFromA = {
    accountScopeKey: 'acct_a_scope',
    email: 'usera@example.com',
    fetchedAtMs: 1700000001000,
    currentModel: { productLabel: 'Model A', poolKey: 'shared_gemini_main' },
    credits: { remaining: 12, unit: 'credits' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Account A Main Pool',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.05, countdownText: '12m' },
          { windowKey: 'weekly', remainingFraction: 0.1, countdownText: '1d 2h' }
        ]
      }
    ]
  };

  // 1. Mismatched accountScopeKey + email -> must fall back to Account B snapshot
  const mismatched = ctrl.resolveDualWindowQuota(accB, quotaViewFromA);
  assert.equal(mismatched.pct5h, 95);
  assert.equal(mismatched.pctWeekly, 88);
  assert.deepEqual(mismatched.credits, { remaining: 500, unit: 'credits' });
  assert.equal(mismatched.poolTitle, 'Account B Main Pool');
  assert.equal(mismatched.currentModelLabel, '');
  assert.equal(mismatched.quotaSource, 'snapshot');
  assert.equal(mismatched.isStale, true);
  assert.equal(mismatched.isMismatch, true);

  // 2. Mismatched email only (scope omitted on quotaView) -> rejected
  const emailMismatch = ctrl.resolveDualWindowQuota(accB, {
    ...quotaViewFromA,
    accountScopeKey: undefined,
    email: 'other@example.com'
  });
  assert.equal(emailMismatch.pct5h, 95);
  assert.equal(emailMismatch.pctWeekly, 88);
  assert.deepEqual(emailMismatch.credits, { remaining: 500, unit: 'credits' });
  assert.equal(emailMismatch.quotaSource, 'snapshot');
  assert.equal(emailMismatch.isStale, true);
  assert.equal(emailMismatch.isMismatch, true);

  // 3. Explicit rejection flags even when scope & email match
  const matchingBase = {
    ...quotaViewFromA,
    accountScopeKey: 'acct_b_scope',
    email: 'userb@example.com'
  };

  const flaggedMismatch = ctrl.resolveDualWindowQuota(accB, { ...matchingBase, accountIdentityMismatch: true });
  assert.equal(flaggedMismatch.pct5h, 95);
  assert.equal(flaggedMismatch.quotaSource, 'snapshot');
  assert.equal(flaggedMismatch.isStale, true);
  assert.equal(flaggedMismatch.isMismatch, true);

  const flaggedDiscarded = ctrl.resolveDualWindowQuota(accB, { ...matchingBase, staleDiscarded: true });
  assert.equal(flaggedDiscarded.pct5h, 95);
  assert.equal(flaggedDiscarded.quotaSource, 'snapshot');
  assert.equal(flaggedDiscarded.isStale, true);
  assert.equal(flaggedDiscarded.isMismatch, false);

  const flaggedUnverified = ctrl.resolveDualWindowQuota(accB, { ...matchingBase, identityVerified: false });
  assert.equal(flaggedUnverified.pct5h, 95);
  assert.equal(flaggedUnverified.quotaSource, 'snapshot');
  assert.equal(flaggedUnverified.isStale, true);
  assert.equal(flaggedUnverified.isMismatch, false);

  // 4. Newly added account with empty quotaSnapshot + rejected quotaView -> empty quota state
  const freshAcc = {
    accountId: 'acc-new',
    accountScopeKey: 'acct_new_scope',
    email: 'new@example.com',
    quotaSnapshot: null
  };
  const emptyFallback = ctrl.resolveDualWindowQuota(freshAcc, quotaViewFromA);
  assert.equal(emptyFallback.hasAny, false);
  assert.equal(emptyFallback.pct5h, null);
  assert.equal(emptyFallback.pctWeekly, null);
  assert.equal(emptyFallback.credits, null);
  assert.equal(emptyFallback.quotaSource, 'none');
  assert.equal(emptyFallback.isStale, true);
  assert.equal(emptyFallback.isMismatch, true);

  // 5. Legacy fixture omitting both accountScopeKey and email -> prefers acc.quotaSnapshot when available
  const legacyQuotaView = {
    pools: quotaViewFromA.pools,
    credits: quotaViewFromA.credits
  };
  const legacyWithSnap = ctrl.resolveDualWindowQuota(accB, legacyQuotaView);
  assert.equal(legacyWithSnap.pct5h, 95);
  assert.equal(legacyWithSnap.pctWeekly, 88);
  assert.equal(legacyWithSnap.quotaSource, 'snapshot');
  assert.equal(legacyWithSnap.isStale, true);
  assert.equal(legacyWithSnap.isMismatch, false);

  const legacyWithoutSnap = ctrl.resolveDualWindowQuota(freshAcc, legacyQuotaView);
  assert.equal(legacyWithoutSnap.pct5h, 5);
  assert.equal(legacyWithoutSnap.quotaSource, 'unverified');
  assert.equal(legacyWithoutSnap.isStale, true);
  assert.equal(legacyWithoutSnap.isMismatch, false);

  // 6. Verified same-account live quotaView (case-insensitive scope/email match) -> live
  const verifiedLive = ctrl.resolveDualWindowQuota(accB, matchingBase);
  assert.equal(verifiedLive.pct5h, 5);
  assert.equal(verifiedLive.pctWeekly, 10);
  assert.deepEqual(verifiedLive.credits, { remaining: 12, unit: 'credits' });
  assert.equal(verifiedLive.currentModelLabel, 'Model A');
  assert.equal(verifiedLive.quotaSource, 'live');
  assert.equal(verifiedLive.isStale, false);
  assert.equal(verifiedLive.isMismatch, false);

  // 7. Verified same-account live quotaView marked syncState='stale' -> live + isStale=true
  const verifiedStale = ctrl.resolveDualWindowQuota(accB, { ...matchingBase, syncState: 'stale' });
  assert.equal(verifiedStale.quotaSource, 'live');
  assert.equal(verifiedStale.isStale, true);
  assert.equal(verifiedStale.isMismatch, false);
});

test('sidebar-account: syncQuotaCardContent 渲染账号不匹配/缓存快照/已过期徽章，且仅状态变更时 render(false) 仍会重绘', () => {
  function createMiniDom() {
    class MiniClassList {
      constructor(node) { this._node = node; this._set = new Set(); }
      add(...cls) { cls.forEach((c) => c && this._set.add(c)); this._node._attrs.set('class', Array.from(this._set).join(' ')); }
      remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._node._attrs.set('class', Array.from(this._set).join(' ')); }
      toggle(c, force) {
        const next = force !== undefined ? Boolean(force) : !this._set.has(c);
        if (next) this._set.add(c); else this._set.delete(c);
        this._node._attrs.set('class', Array.from(this._set).join(' '));
        return next;
      }
      contains(c) { return this._set.has(c); }
    }
    class MiniNode {
      constructor(tag, doc) {
        this.tagName = String(tag || 'div').toUpperCase();
        this.nodeType = 1;
        this.ownerDocument = doc;
        this._attrs = new Map();
        this._children = [];
        this.parentElement = null;
        this.style = {};
        this.hidden = false;
        this._textContent = '';
        this.classList = new MiniClassList(this);
        this.shadowRoot = null;
        this._listeners = new Map();
      }
      get id() { return this._attrs.get('id') || ''; }
      set id(v) { this.setAttribute('id', v); }
      get className() { return this._attrs.get('class') || ''; }
      set className(v) {
        this._attrs.set('class', String(v || ''));
        this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
      }
      get title() { return this._attrs.get('title') || ''; }
      set title(v) { this.setAttribute('title', v); }
      get textContent() { return this._textContent; }
      set textContent(v) { this._textContent = String(v ?? ''); }
      get innerHTML() { return ''; }
      set innerHTML(html) {
        this._children = [];
        parseHtmlInto(this, html, this.ownerDocument);
      }
      get firstChild() { return this._children[0] || null; }
      get parentNode() { return this.parentElement; }
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === this.ownerDocument.body) return true;
          cur = cur.parentElement;
        }
        return false;
      }
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      }
      click() {}
      setAttribute(k, v) {
        const val = String(v ?? '');
        this._attrs.set(k, val);
        if (k === 'hidden') this.hidden = true;
        if (k === 'class') this.classList._set = new Set(val.split(/\s+/).filter(Boolean));
      }
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
      hasAttribute(k) { return this._attrs.has(k); }
      removeAttribute(k) { this._attrs.delete(k); if (k === 'hidden') this.hidden = false; }
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        this._children.push(child);
        return child;
      }
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        const idx = this._children.indexOf(ref);
        if (idx >= 0) this._children.splice(idx, 0, child);
        else this._children.push(child);
        return child;
      }
      removeChild(child) {
        const idx = this._children.indexOf(child);
        if (idx >= 0) { this._children.splice(idx, 1); child.parentElement = null; }
        return child;
      }
      remove() { if (this.parentElement) this.parentElement.removeChild(this); }
      addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, new Set());
        this._listeners.get(type).add(fn);
      }
      removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
      getBoundingClientRect() { return { left: 10, top: 20, right: 200, bottom: 60, width: 190, height: 40 }; }
      focus() {}
      attachShadow() {
        const sr = new MiniNode('shadow-root', this.ownerDocument);
        sr.host = this;
        Object.defineProperty(sr, 'innerHTML', {
          set(html) {
            sr._children = [];
            parseHtmlInto(sr, html, sr.ownerDocument);
          },
          get() { return ''; }
        });
        this.shadowRoot = sr;
        return sr;
      }
      getElementById(id) {
        if (this.id === id) return this;
        for (const c of this._children) {
          const hit = c.getElementById(id);
          if (hit) return hit;
        }
        return null;
      }
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n._children) {
            if (matchesSimple(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      }
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matchesSimple(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      }
    }
    function matchesSimple(el, selectorList) {
      for (const part of String(selectorList || '').split(',')) {
        const s = part.trim();
        if (!s) continue;
        if (/^[a-z0-9-]+$/i.test(s) && el.tagName === s.toUpperCase()) return true;
        if (s.startsWith('#') && el.id === s.slice(1)) return true;
        if (s.startsWith('.') && el.classList.contains(s.slice(1))) return true;
        if (s.startsWith('[') && s.endsWith(']')) {
          const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) {
            if (m[2] !== undefined ? el.getAttribute(m[1]) === m[2] : el.hasAttribute(m[1])) return true;
          }
        }
        const tagAttr = s.match(/^([a-z0-9-]+)\[([^=\]]+)="([^"]*)"\]$/i);
        if (tagAttr && el.tagName === tagAttr[1].toUpperCase() && el.getAttribute(tagAttr[2]) === tagAttr[3]) return true;
      }
      return false;
    }
    function parseHtmlInto(parent, html, doc) {
      const stack = [parent];
      const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
      const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon']);
      let m;
      while ((m = tokenRe.exec(String(html || ''))) !== null) {
        if (m[5] !== undefined) {
          if (m[5].trim() && stack[stack.length - 1]._children.length === 0) {
            stack[stack.length - 1]._textContent += m[5];
          }
          continue;
        }
        if (m[1] === '/') {
          while (stack.length > 1) {
            const top = stack.pop();
            if (top.tagName.toLowerCase() === m[2].toLowerCase()) break;
          }
          continue;
        }
        const el = doc.createElement(m[2]);
        const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(m[3] || '')) !== null) {
          el.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? '');
        }
        stack[stack.length - 1].appendChild(el);
        if (m[4] !== '/' && !voidTags.has(m[2].toLowerCase())) stack.push(el);
      }
    }
    const doc = {
      hidden: false,
      visibilityState: 'visible',
      createElement(tag) { return new MiniNode(tag, doc); },
      createElementNS(_ns, tag) { return new MiniNode(tag, doc); },
      addEventListener() {},
      removeEventListener() {},
      querySelector(sel) { return doc.body.querySelector(sel); },
      querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
      getElementById(id) { return doc.body.getElementById(id); }
    };
    doc.body = new MiniNode('body', doc);
    doc.documentElement = new MiniNode('html', doc);
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle() { return { display: 'flex', visibility: 'visible', opacity: '1' }; }
    };
    return { doc, win };
  }

  const env = createMiniDom();
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevMO = global.MutationObserver;
  const prevRO = global.ResizeObserver;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;

  global.document = env.doc;
  global.window = env.win;
  global.MutationObserver = class { observe() {} disconnect() {} };
  global.ResizeObserver = class { observe() {} disconnect() {} };
  global.requestAnimationFrame = (cb) => { cb(); return 1; };
  global.cancelAnimationFrame = () => {};

  try {
    const sidebar = env.doc.createElement('div');
    sidebar.setAttribute('data-testid', 'left-sidebar');
    const toggleBtn = env.doc.createElement('button');
    toggleBtn.setAttribute('data-testid', 'sidebar-toggle');
    toggleBtn.setAttribute('aria-expanded', 'true');
    sidebar.appendChild(toggleBtn);
    const nativeSettings = env.doc.createElement('button');
    nativeSettings.setAttribute('data-testid', 'settings-button');
    sidebar.appendChild(nativeSettings);
    env.doc.body.appendChild(sidebar);

    const accBPools = [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini Main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.95, countdownText: '4h 50m' },
          { windowKey: 'weekly', remainingFraction: 0.88, countdownText: '6d 12h' }
        ]
      }
    ];
    const stateObj = {
      lang: 'en',
      accounts: [
        {
          accountId: 'acc-b',
          accountScopeKey: 'acct_b',
          name: 'Account B',
          email: 'b@example.com',
          isActive: true,
          planLabel: 'Google AI Pro',
          quotaSnapshot: {
            credits: { remaining: 500, unit: 'credits' },
            pools: accBPools
          }
        }
      ],
      quotaView: {
        accountScopeKey: 'acct_a',
        email: 'a@example.com',
        credits: { remaining: 12, unit: 'credits' },
        pools: [
          {
            poolKey: 'shared_gemini_main',
            title: 'Account A Pool',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.05, countdownText: '12m' },
              { windowKey: 'weekly', remainingFraction: 0.1, countdownText: '1d' }
            ]
          }
        ]
      }
    };

    const ctrl = createSidebarAccountController({
      t: (k) => k,
      getState: () => stateObj
    });

    assert.equal(ctrl.start(), true);
    assert.equal(ctrl.openQuotaCard(), true);
    const qsr = ctrl.getQuotaPortalShadowRoot();
    const cardEl = qsr.getElementById('ag-sa-quota-card');
    const statusEl = qsr.getElementById('ag-sa-quota-card-status');
    const val5h = qsr.getElementById('ag-sa-quota-val-5h');
    const valWk = qsr.getElementById('ag-sa-quota-val-week');
    const valCredits = qsr.getElementById('ag-sa-quota-val-credits');

    // 1. Mismatch state: renders Account B's snapshot + danger mismatch badge
    assert.equal(val5h.textContent, '95% left');
    assert.equal(valWk.textContent, '88% left');
    assert.equal(valCredits.textContent, '500 credits');
    assert.equal(statusEl.hidden, false);
    assert.equal(statusEl.textContent, 'Account mismatch');
    assert.equal(statusEl.getAttribute('data-tone'), 'danger');
    assert.equal(statusEl.getAttribute('data-status'), 'mismatch');
    assert.equal(cardEl.getAttribute('data-mismatch'), 'true');
    assert.equal(cardEl.getAttribute('data-stale'), 'true');
    assert.equal(cardEl.getAttribute('data-quota-source'), 'snapshot');

    // 2. Cached snapshot (same percentages & credits) -> render(false) must repaint badge to Cached
    stateObj.quotaView = null;
    ctrl.render(false);
    assert.equal(statusEl.hidden, false);
    assert.equal(statusEl.textContent, 'Cached');
    assert.equal(statusEl.getAttribute('data-tone'), 'warn');
    assert.equal(statusEl.getAttribute('data-status'), 'cached');
    assert.equal(cardEl.getAttribute('data-mismatch'), 'false');
    assert.equal(cardEl.getAttribute('data-stale'), 'true');
    assert.equal(cardEl.getAttribute('data-quota-source'), 'snapshot');

    // 3. Verified live same-account quotaView (identical percentages & credits) -> render(false) hides badge
    stateObj.quotaView = {
      accountScopeKey: 'acct_b',
      email: 'b@example.com',
      credits: { remaining: 500, unit: 'credits' },
      pools: accBPools
    };
    ctrl.render(false);
    assert.equal(statusEl.hidden, true);
    assert.equal(statusEl.textContent, '');
    assert.equal(cardEl.getAttribute('data-quota-source'), 'live');
    assert.equal(cardEl.getAttribute('data-stale'), 'false');
    assert.equal(cardEl.getAttribute('data-mismatch'), 'false');

    // 4. Verified live same-account quotaView with syncState='stale' -> render(false) shows Stale badge
    stateObj.quotaView = {
      accountScopeKey: 'acct_b',
      email: 'b@example.com',
      syncState: 'stale',
      credits: { remaining: 500, unit: 'credits' },
      pools: accBPools
    };
    ctrl.render(false);
    assert.equal(statusEl.hidden, false);
    assert.equal(statusEl.textContent, 'Stale');
    assert.equal(statusEl.getAttribute('data-tone'), 'warn');
    assert.equal(statusEl.getAttribute('data-status'), 'stale');

    ctrl.dispose();
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.MutationObserver = prevMO;
    global.ResizeObserver = prevRO;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});
