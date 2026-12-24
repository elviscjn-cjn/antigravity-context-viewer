'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const DailyCompare = require('../src/renderer/daily-usage-compare');
const RightPane = require('../src/renderer/right-pane-session');
const CodeCollapse = require('../src/renderer/code-block-collapse');
const WorkSteps = require('../src/renderer/work-steps-translator');

const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

function createMiniRightPaneDom(href = 'https://antigravity.local/c/left-sess+right-sess?focused=right-sess') {
  class MiniClassList {
    constructor() { this._set = new Set(); }
    _load(str) { this._set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
    add(...xs) { xs.forEach(x => x && this._set.add(x)); }
    remove(...xs) { xs.forEach(x => this._set.delete(x)); }
    contains(x) { return this._set.has(x); }
    toString() { return Array.from(this._set).join(' '); }
  }
  function matchSingle(el, sel) {
    sel = sel.trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    let matchedAny = false;
    while ((m = attrRe.exec(sel)) !== null) {
      matchedAny = true;
      const k = m[1].trim();
      const v = m[2];
      if (!el._attrs.has(k)) return false;
      if (v !== undefined && el._attrs.get(k) !== v) return false;
    }
    const tagPart = sel.replace(/\[[^\]]+\]/g, '').trim();
    if (tagPart.startsWith('.')) {
      matchedAny = true;
      if (!el.classList.contains(tagPart.slice(1))) return false;
    } else if (tagPart) {
      matchedAny = true;
      if (el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    }
    return matchedAny;
  }
  function matches(el, selector) {
    return String(selector).split(',').some(p => matchSingle(el, p));
  }
  class MiniEl {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = doc;
      this._attrs = new Map();
      this.classList = new MiniClassList();
      this.children = [];
      this.parentElement = null;
      this.style = {};
      this._listeners = new Map();
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this._rect = { left: 0, top: 0, width: 400, height: 600 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.root) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._load(v); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    set innerHTML(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    setAttribute(k, v) {
      if (k === 'class') this.className = String(v);
      else this._attrs.set(k, String(v));
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    click() {
      for (const fn of Array.from(this._listeners.get('click') || [])) {
        fn({ target: this, preventDefault() {}, stopPropagation() {} });
      }
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (matches(cur, sel)) return cur;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (matches(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return this._rect; }
    getClientRects() { return this.hidden ? [] : [this._rect]; }
  }
  const win = { location: { href } };
  const doc = {
    defaultView: win,
    createElement(tag) { return new MiniEl(tag, doc); },
    querySelectorAll(sel) { return doc.root.querySelectorAll(sel); },
    querySelector(sel) { return doc.root.querySelector(sel); },
    getElementById(id) { return doc.root.querySelector(`#${id}`); }
  };
  doc.root = new MiniEl('html', doc);
  doc.head = new MiniEl('head', doc);
  doc.body = new MiniEl('body', doc);
  doc.root.appendChild(doc.head);
  doc.root.appendChild(doc.body);
  return { doc, win };
}

function createCodeCollapseMockDom() {
  const createEl = (tag, doc) => {
    const attrs = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      style: {},
      parentNode: null,
      children: [],
      ownerDocument: doc,
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.children.indexOf(this);
        return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        if (!ref) return this.appendChild(n);
        if (n.parentNode) n.parentNode.removeChild(n);
        const idx = this.children.indexOf(ref);
        if (idx < 0) return this.appendChild(n);
        n.parentNode = this;
        this.children.splice(idx, 0, n);
        return n;
      },
      removeChild(ch) {
        const idx = this.children.indexOf(ch);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      addEventListener() {},
      removeEventListener() {},
      matches(sel) {
        return String(sel).split(',').some((part) => {
          const p = part.trim();
          if (!p) return false;
          if (p.startsWith('#')) return this.id === p.slice(1);
          if (p.startsWith('.')) return String(this.className || '').split(/\s+/).includes(p.slice(1));
          const am = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (am) {
            const val = this.getAttribute(am[1]);
            return am[2] === undefined ? val !== null : val === am[2];
          }
          return this.tagName === p.toUpperCase();
        });
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (sel === 'button[data-ag-cc-action="toggle"]') {
              if (c.tagName === 'BUTTON' && c.getAttribute('data-ag-cc-action') === 'toggle') out.push(c);
            } else if (sel === 'button[data-ag-cc-action="copy"]') {
              if (c.tagName === 'BUTTON' && c.getAttribute('data-ag-cc-action') === 'copy') out.push(c);
            } else if (c.matches(sel)) {
              out.push(c);
            }
            walk(c);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return createEl(tag, doc); },
    getElementById(id) { return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = createEl('html', doc);
  doc.head = createEl('head', doc);
  doc.body = createEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

function createWorkStepsMockDom() {
  const makeNode = (type, tagOrVal, doc) => {
    if (type === 3) {
      return {
        nodeType: 3,
        nodeValue: String(tagOrVal),
        parentElement: null,
        parentNode: null,
        ownerDocument: doc,
        get isConnected() {
          return Boolean(this.parentElement && this.parentElement.isConnected);
        }
      };
    }
    const attrs = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tagOrVal || 'div').toUpperCase(),
      id: '',
      className: '',
      parentElement: null,
      parentNode: null,
      childNodes: [],
      children: [],
      ownerDocument: doc,
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        ch.parentElement = this;
        ch.parentNode = this;
        this.childNodes.push(ch);
        if (ch.nodeType === 1) this.children.push(ch);
        return ch;
      },
      closest(sel) {
        const parts = String(sel).split(',').map(s => s.trim()).filter(Boolean);
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (p.startsWith('#') && cur.id === p.slice(1)) return cur;
            if (p.startsWith('.') && String(cur.className || '').split(/\s+/).includes(p.slice(1))) return cur;
            const am = p.match(/^\[([^=\]]+)(?:="([^"]*)")?(?:\s+i)?\]$/);
            if (am) {
              const val = cur.getAttribute(am[1]);
              if (am[2] === undefined ? val !== null : val === am[2]) return cur;
            }
            if (/^[a-z]+$/i.test(p) && cur.tagName === p.toUpperCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      }
    };
    return el;
  };
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    body: null,
    documentElement: null,
    createElement(tag) { return makeNode(1, tag, doc); },
    createTextNode(val) { return makeNode(3, val, doc); },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = makeNode(1, 'html', doc);
  doc.body = makeNode(1, 'body', doc);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('R17-12: 空池、无权限与重复时间戳快照绝不污染 day.samples，且未记录窗口允许正向 intradayBackfill 兜底', () => {
  const s = DailyCompare.createEmptyState();
  const ts1 = at(2026, 12, 24, 10, 0);

  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'User@Example.COM',
    fetchedAtMs: ts1,
    isFresh: true,
    pools: {}
  });
  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'User@Example.COM',
    fetchedAtMs: ts1 + 60000,
    isFresh: true,
    pools: {
      shared_gemini_main: {
        noPermission: true,
        buckets: {
          '5h': { remainingFraction: 0.9 },
          weekly: { remainingFraction: 0.8 }
        }
      }
    }
  });
  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'User@Example.COM',
    fetchedAtMs: ts1 + 120000,
    isFresh: true,
    pools: {
      shared_gemini_main: {
        buckets: {
          '5h': { remainingFraction: null },
          weekly: { remainingFraction: undefined }
        }
      }
    }
  });

  assert.equal(s.accounts['User@Example.COM'], undefined);

  const cmpAfterInvalid = DailyCompare.buildDailyComparison(
    s,
    '  user@example.com  ',
    at(2026, 12, 24, 12, 0),
    { '2026-12-24': { total: 50000 } },
    {
      intradayBackfill: {
        yesterdayKey: '2026-12-23',
        todayQuota5hTotal: 14.5,
        todayQuota7dTotal: 3.2,
        yesterdayQuota5hTotal: 10.0,
        yesterdayQuota7dTotal: 2.0,
        yesterdayQuota5hBuckets1m: { 600: 6.5 },
        yesterdayQuota7dBuckets1m: { 600: 1.2 }
      }
    }
  );
  assert.equal(cmpAfterInvalid.accountKey, 'user@example.com');
  assert.equal(cmpAfterInvalid.today.samples, 0);
  assert.equal(cmpAfterInvalid.today.q5, 14.5);
  assert.equal(cmpAfterInvalid.today.q7, 3.2);
  assert.equal(cmpAfterInvalid.yesterdaySameTime.q5, 6.5);
  assert.equal(cmpAfterInvalid.yesterdaySameTime.q7, 1.2);

  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'user@example.com',
    fetchedAtMs: ts1,
    isFresh: true,
    pools: {
      shared_gemini_main: {
        buckets: {
          '5h': { remainingFraction: 0.80, resetAtMs: at(2026, 12, 24, 15, 0) },
          weekly: { remainingFraction: 0.70, resetAtMs: at(2026, 12, 30, 0, 0) }
        }
      }
    }
  });
  assert.equal(s.accounts['user@example.com'].days['2026-12-24'].samples, 1);

  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'USER@EXAMPLE.COM',
    fetchedAtMs: ts1,
    isFresh: true,
    pools: {
      shared_gemini_main: {
        buckets: {
          '5h': { remainingFraction: 0.80, resetAtMs: at(2026, 12, 24, 15, 0) },
          weekly: { remainingFraction: 0.70, resetAtMs: at(2026, 12, 30, 0, 0) }
        }
      }
    }
  });
  assert.equal(s.accounts['user@example.com'].days['2026-12-24'].samples, 1);

  DailyCompare.applyQuotaSnapshot(s, {
    accountScopeKey: 'user@example.com',
    fetchedAtMs: ts1 + 600000,
    isFresh: true,
    pools: {
      shared_gemini_main: {
        buckets: {
          '5h': { remainingFraction: 0.75, resetAtMs: at(2026, 12, 24, 15, 0) },
          weekly: { remainingFraction: 0.70, resetAtMs: at(2026, 12, 30, 0, 0) }
        }
      }
    }
  });
  assert.equal(s.accounts['user@example.com'].days['2026-12-24'].samples, 2);

  const cmpPartialWindow = DailyCompare.buildDailyComparison(
    s,
    '  USER@EXAMPLE.COM ',
    at(2026, 12, 24, 12, 0),
    { '2026-12-24': { total: 50000 } },
    {
      intradayBackfill: {
        yesterdayKey: '2026-12-23',
        todayQuota5hTotal: 22.0,
        todayQuota7dTotal: 4.5
      }
    }
  );
  assert.equal(cmpPartialWindow.accountKey, 'user@example.com');
  assert.equal(cmpPartialWindow.today.q5, 5);
  assert.equal(cmpPartialWindow.today.q7, 4.5);
});

test('R17-12: sumSparseBucketsUpTo 兼容 23h/24h/25h 夏令时切换日跨度，pruneOldDays 按日历日裁剪', () => {
  const buckets25h = { 60: 100, 1440: 250, 1470: 300 };
  const sumAt24h30m = DailyCompare.sumSparseBucketsUpTo(buckets25h, 24.5 * 3600000, 1, 25 * 3600000);
  assert.equal(sumAt24h30m, 350);
  const sumAt25hEnd = DailyCompare.sumSparseBucketsUpTo(buckets25h, 25 * 3600000 - 500, 1, 25 * 3600000);
  assert.equal(sumAt25hEnd, 650);

  const buckets23h = { 10: 50, 1379: 80 };
  const sumAt23hLastSec = DailyCompare.sumSparseBucketsUpTo(buckets23h, 23 * 3600000 - 500, 1, 23 * 3600000);
  assert.equal(sumAt23hLastSec, 130);

  const s = DailyCompare.createEmptyState();
  s.accounts.acct1 = {
    last: {},
    days: {
      '2026-03-01': { quota: {}, estimated: false, samples: 1, checkpoints: [] },
      '2026-03-02': { quota: {}, estimated: false, samples: 1, checkpoints: [] },
      '2026-03-16': { quota: {}, estimated: false, samples: 1, checkpoints: [] }
    }
  };
  DailyCompare.pruneOldDays(s, at(2026, 3, 16, 12, 0));
  assert.equal(s.accounts.acct1.days['2026-03-01'], undefined);
  assert.ok(s.accounts.acct1.days['2026-03-02']);
  assert.ok(s.accounts.acct1.days['2026-03-16']);
});

test('R17-11: right-pane-session 同显式 callId 原地合并消除 stepIndex:null 覆盖、大小写无关会话比对、双栏槽位跳转与 aria-disabled', async () => {
  const detail = RightPane.computeRightPaneSessionDetail({
    sessionId: 'SESS-ABC-123',
    latest: { model: 'Gemini 3.1 Pro', actual: 42000, serviceLimit: 512000 },
    calls: [
      {
        callId: 'call-1',
        cascadeId: 'sess-abc-123',
        stepIndex: 4,
        timestamp: 1735000001000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 10000,
        cacheReadTokens: 20000,
        hasInputCacheFields: true,
        windowTokens: 512000
      },
      {
        callId: 'call-2',
        cascadeId: 'sess-abc-123',
        stepIndex: null,
        timestamp: 1735000002000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 11000,
        cacheReadTokens: 21000,
        hasInputCacheFields: true,
        windowTokens: 512000
      },
      {
        callId: 'call-2',
        cascadeId: 'SESS-ABC-123',
        stepIndex: 6,
        timestamp: 1735000002500,
        model: 'Gemini 3.1 Pro',
        inputTokens: 12000,
        cacheReadTokens: 30000,
        hasInputCacheFields: true,
        windowTokens: 512000
      }
    ]
  });

  assert.equal(detail.totalTurns, 2);
  assert.equal(detail.latestRecord.callId, 'call-2');
  assert.equal(detail.latestRecord.stepIndex, 6);
  assert.equal(detail.latestRecord.usedTokens, 42000);
  assert.equal(detail.latestComparison.comparable, true);
  assert.equal(detail.latestComparison.delta, 12000);
  assert.equal(detail.latestLinkability.linkable, true);
  assert.equal(detail.latestLinkability.stepIndex, 6);

  const { doc, win } = createMiniRightPaneDom('https://antigravity.local/c/Left-UUID+Right-UUID?focused=Right-UUID');

  const mount = doc.createElement('div');
  doc.body.appendChild(mount);
  const unjumpableDetail = RightPane.computeRightPaneSessionDetail({
    sessionId: 'Right-UUID',
    latest: { model: 'Gemini 3.1 Pro', estimate: 12000, budget: 200000 },
    calls: [
      {
        callId: 'call-nostep',
        cascadeId: 'right-uuid',
        stepIndex: null,
        timestamp: 1735000003000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 12000,
        cacheReadTokens: 0,
        hasInputCacheFields: true
      }
    ]
  });
  RightPane.renderRightPaneSessionCard(mount, unjumpableDetail, { document: doc, lang: 'zh-CN' });
  const latestBtn = mount.querySelector('[data-testid="ag-rp-jump-latest"]');
  const rowBtn = mount.querySelector('.ag-rp-row-jump');
  assert.equal(latestBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(rowBtn.getAttribute('aria-disabled'), 'true');

  RightPane.renderRightPaneSessionCard(mount, detail, { document: doc, lang: 'zh-CN' });
  assert.equal(mount.querySelector('[data-testid="ag-rp-jump-latest"]').getAttribute('aria-disabled'), null);
  assert.equal(mount.querySelector('.ag-rp-row-jump').getAttribute('aria-disabled'), null);

  const leftView = doc.createElement('div');
  leftView.setAttribute('data-testid', 'conversation-view');
  leftView._rect = { left: 0, top: 0, width: 600, height: 800 };
  const leftMsg = doc.createElement('div');
  leftMsg.setAttribute('data-testid', 'agent-response');
  leftMsg.setAttribute('data-step-index', '15');
  leftMsg.id = 'left-step-15';
  let scrolledId = null;
  leftMsg.scrollIntoView = () => { scrolledId = 'left-step-15'; };
  leftView.appendChild(leftMsg);

  const rightView = doc.createElement('div');
  rightView.setAttribute('data-testid', 'conversation-view');
  rightView._rect = { left: 640, top: 0, width: 600, height: 800 };
  const rightMsg = doc.createElement('div');
  rightMsg.setAttribute('data-testid', 'agent-response');
  rightMsg.setAttribute('data-step-index', '15');
  rightMsg.id = 'right-step-15';
  rightMsg.scrollIntoView = () => { scrolledId = 'right-step-15'; };
  rightView.appendChild(rightMsg);

  doc.body.appendChild(leftView);
  doc.body.appendChild(rightView);

  const jumpRes = await RightPane.locateAndJumpToNativeMessage(
    { cascadeId: 'right-uuid', stepIndex: 15 },
    { document: doc, window: win, activeSessionId: 'RIGHT-UUID', highlightDurationMs: 500 }
  );
  assert.equal(jumpRes.ok, true);
  assert.equal(jumpRes.element.id, 'right-step-15');
  assert.equal(scrolledId, 'right-step-15');

  RightPane.clearNativeMessageHighlight();
});

test('R17-11: code-block-collapse 同双栏 pathname 仅切换 ?focused= 不清空队列，真实切路由才清空', async () => {
  const doc = createCodeCollapseMockDom();
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  let observerCb = null;
  class FakeMutationObserver {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  }

  const win = {
    location: { href: 'https://antigravity.local/c/left-a+right-b?focused=left-a' },
    MutationObserver: FakeMutationObserver
  };

  const ctrl = CodeCollapse.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();
  const epochInitial = ctrl.getStats().routeEpoch;

  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = Array.from({ length: 18 }, (_, i) => `const line${i} = ${i};`).join('\n');
  pre.appendChild(code);
  chat.appendChild(pre);

  observerCb([{ type: 'childList', target: chat, addedNodes: [pre], removedNodes: [] }]);
  assert.equal(ctrl.getStats().pendingAddedCount, 1);

  win.location.href = 'https://antigravity.local/c/left-a+right-b?focused=right-b';
  ctrl.notifyRouteChange();
  assert.equal(ctrl.getStats().routeEpoch, epochInitial);
  assert.equal(ctrl.getStats().pendingAddedCount, 1);

  await new Promise((r) => setTimeout(r, 260));
  assert.equal(pre.getAttribute(CodeCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');

  const pre2 = doc.createElement('pre');
  const code2 = doc.createElement('code');
  code2.textContent = Array.from({ length: 16 }, (_, i) => `let k${i} = ${i};`).join('\n');
  pre2.appendChild(code2);
  chat.appendChild(pre2);
  observerCb([{ type: 'childList', target: chat, addedNodes: [pre2], removedNodes: [] }]);
  assert.equal(ctrl.getStats().pendingAddedCount, 1);

  win.location.href = 'https://antigravity.local/c/other-session';
  ctrl.notifyRouteChange();
  assert.equal(ctrl.getStats().routeEpoch, epochInitial + 1);
  assert.equal(ctrl.getStats().pendingAddedCount, 0);

  ctrl.dispose();
});

test('R17-11: work-steps-translator 同双栏 ?focused= 焦点切换保留在途翻译，清空 inFlightTexts 时同步递增世代号允许未完成节点重新入队重试', async () => {
  const doc = createWorkStepsMockDom();
  const scope = doc.createElement('div');
  scope.setAttribute('data-testid', 'agent-response');
  const row = doc.createElement('div');
  const textNode = doc.createTextNode('Running inspect split pane focus persistence');
  row.appendChild(textNode);
  scope.appendChild(row);
  doc.body.appendChild(scope);

  const win = {
    location: { href: 'https://antigravity.local/c/pane-left+pane-right?focused=pane-left' }
  };

  const resolvers = [];
  let translateCalls = 0;
  const translateBatch = ({ texts }) => {
    translateCalls += 1;
    return new Promise((resolve) => {
      resolvers.push({ texts, resolve });
    });
  };

  const ctrl = WorkSteps.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    microBatchDelayMs: 5,
    translateBatch
  });

  ctrl.start();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(translateCalls, 1);
  assert.equal(ctrl.getStats().inFlightCount, 1);
  const epochBeforeFocus = ctrl.getStats().translationEpoch;

  win.location.href = 'https://antigravity.local/c/pane-left+pane-right?focused=pane-right';
  const focusReset = ctrl.notifyRouteChange();
  assert.equal(focusReset, false);
  assert.equal(ctrl.getStats().translationEpoch, epochBeforeFocus);
  assert.equal(ctrl.getStats().inFlightCount, 1);

  resolvers[0].resolve({
    translations: {
      'inspect split pane focus persistence': '检查双栏焦点保活'
    }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(textNode.nodeValue, '正在运行 检查双栏焦点保活');

  const row2 = doc.createElement('div');
  const textNode2 = doc.createTextNode('Running verify route change retry queue');
  row2.appendChild(textNode2);
  scope.appendChild(row2);
  ctrl.scanNow(row2);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(translateCalls, 2);
  assert.equal(ctrl.getStats().inFlightCount, 1);
  assert.equal(textNode2.nodeValue, '正在运行 verify route change retry queue');
  const epochBeforeRouteChange = ctrl.getStats().translationEpoch;

  win.location.href = 'https://antigravity.local/c/pane-left+pane-third?focused=pane-third';
  const routeReset = ctrl.notifyRouteChange();
  assert.equal(routeReset, true);
  assert.ok(ctrl.getStats().translationEpoch > epochBeforeRouteChange);
  assert.equal(ctrl.getStats().inFlightCount, 0);

  resolvers[1].resolve({
    translations: {
      'verify route change retry queue': '旧世代已作废结果'
    }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(textNode2.nodeValue, '正在运行 verify route change retry queue');

  ctrl.scanNow(row2);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(translateCalls, 3);
  assert.equal(ctrl.getStats().inFlightCount, 1);

  resolvers[2].resolve({
    translations: {
      'verify route change retry queue': '验证路由切换后的重试队列'
    }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(textNode2.nodeValue, '正在运行 验证路由切换后的重试队列');

  ctrl.dispose();
});
