'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const stepTranslator = require('../lib/meter-step-translator');
const workStepsMod = require('../src/renderer/work-steps-translator');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRepeatedFormQuery(bodyStr) {
  const params = new URLSearchParams(String(bodyStr || ''));
  return params.getAll('q');
}

function createThoughtDomHarness(initialHref = 'https://antigravity.local/c/56300000-1111-4111-8111-111111111111') {
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();

  function splitSelectors(sel) {
    const out = [];
    let cur = '';
    let depth = 0;
    const raw = String(sel || '');
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '[' || ch === '(') depth++;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function matchSimpleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const s = String(rawSel || '').trim();
    if (!s) return false;
    if (s === '*') return true;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.className.split(/\s+/).filter(Boolean).includes(s.slice(1));
    const attrRe = /^([a-zA-Z0-9_-]+)?\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s+i)?)?\]$/;
    const am = s.match(attrRe);
    if (am) {
      if (am[1] && el.tagName !== am[1].toUpperCase()) return false;
      const attrName = am[2].trim();
      const op = am[3];
      const expected = am[4] || '';
      const actual = el.getAttribute(attrName);
      if (!op) return actual !== null;
      if (actual === null) return false;
      const caseInsensitive = /\s+i\]$/.test(s);
      const lhs = caseInsensitive ? actual.toLowerCase() : actual;
      const rhs = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=') return lhs === rhs;
      if (op === '*=') return lhs.includes(rhs);
      if (op === '^=') return lhs.startsWith(rhs);
      if (op === '$=') return lhs.endsWith(rhs);
      return false;
    }
    return el.tagName === s.toUpperCase();
  }

  class MockNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = String(nodeValue ?? '');
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this._attrs = new Map();
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
      this.ownerDocument = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get attributes() {
      const arr = [];
      for (const [name, value] of this._attrs.entries()) {
        arr.push({ name, value });
      }
      return arr;
    }

    get firstElementChild() {
      return this.children[0] || null;
    }

    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length
        ? this.parentElement.children[idx + 1]
        : null;
    }

    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      let acc = '';
      for (let i = 0; i < this.childNodes.length; i++) {
        acc += this.childNodes[i].textContent;
      }
      return acc;
    }

    set textContent(v) {
      if (this.nodeType === 3) {
        this.nodeValue = String(v ?? '');
        return;
      }
      for (const ch of this.childNodes) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.childNodes = [];
      this.children = [];
      const str = String(v ?? '');
      if (str) {
        this.appendChild(doc.createTextNode(str));
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }

    hasAttribute(k) {
      return this._attrs.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      if (key === 'contenteditable') this.isContentEditable = false;
    }

    appendChild(child) {
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.ownerDocument = this.ownerDocument;
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    replaceChild(newChild, oldChild) {
      const idx = this.childNodes.indexOf(oldChild);
      if (idx < 0) return this.appendChild(newChild);
      if (newChild.parentNode && typeof newChild.parentNode.removeChild === 'function') {
        newChild.parentNode.removeChild(newChild);
      }
      newChild.ownerDocument = this.ownerDocument;
      newChild.parentNode = this;
      newChild.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes[idx] = newChild;
      oldChild.parentNode = null;
      oldChild.parentElement = null;
      this.children = this.childNodes.filter((n) => n.nodeType === 1);
      return oldChild;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    matches(sel) {
      return splitSelectors(sel).some((part) => matchSimpleSelector(this, part));
    }

    closest(sel) {
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const body = new MockNode(1, 'BODY');
  const doc = {
    body,
    documentElement: body,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      const el = new MockNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new MockNode(3, null, txt);
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow = 0xFFFFFFFF, filter = null) {
      const stack = [];
      const rootKids = root && root.childNodes ? root.childNodes : [];
      for (let i = rootKids.length - 1; i >= 0; i--) {
        stack.push(rootKids[i]);
      }
      const invokeFilter = (node) => {
        if (!filter) return 1;
        if (typeof filter === 'function') return filter(node);
        if (typeof filter.acceptNode === 'function') return filter.acceptNode(node);
        return 1;
      };
      return {
        nextNode() {
          while (stack.length > 0) {
            const cur = stack.pop();
            if (!cur) continue;
            const bit = 1 << (cur.nodeType - 1);
            let verdict = 3;
            if ((whatToShow & bit) !== 0) {
              verdict = invokeFilter(cur);
            }
            if (verdict === 2) continue;
            const kids = cur.childNodes || [];
            for (let i = kids.length - 1; i >= 0; i--) {
              stack.push(kids[i]);
            }
            if (verdict === 1) return cur;
          }
          return null;
        }
      };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  body.ownerDocument = doc;

  const win = {
    location: { href: initialHref },
    __AGY_I18N_STATE__: { enabled: true },
    screenX: 100,
    screenY: 100,
    outerWidth: 1440,
    outerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
  }

  function emitMutations(records) {
    for (const obs of observers) {
      if (obs.active) obs.cb(records);
    }
  }

  return { doc, body, win, MockMutationObserver, emitMutations };
}

test('Issue #563-1: GOOGLE_TRANSLATE_HOSTS 官方白名单契约、POST client=at 多段重复 q 批量分片与多格式 JSON 解析', async () => {
  assert.deepEqual(
    stepTranslator.GOOGLE_TRANSLATE_HOSTS,
    ['translate.google.com', 'translate.googleapis.com']
  );
  assert.equal(Object.isFrozen(stepTranslator.GOOGLE_TRANSLATE_HOSTS), true);
  assert.equal(stepTranslator.GOOGLE_HOST_COOLDOWN_MS, 5 * 60 * 1000);
  assert.equal(stepTranslator.AT_MAX_BATCH_ITEMS, 12);
  assert.equal(stepTranslator.AT_MAX_ENCODED_BODY_BYTES, 6000);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  try {
    const requests = [];
    let formatMode = 'flat_strings';
    const mockFetch = async (urlStr, init = {}) => {
      const u = new URL(urlStr);
      assert.equal(
        stepTranslator.GOOGLE_TRANSLATE_HOSTS.includes(u.hostname),
        true
      );
      const qList = parseRepeatedFormQuery(init.body);
      requests.push({
        url: urlStr,
        host: u.hostname,
        pathname: u.pathname,
        client: u.searchParams.get('client'),
        tl: u.searchParams.get('tl'),
        method: init.method,
        contentType: init.headers?.['Content-Type'] || '',
        bodyBytes: Buffer.byteLength(String(init.body || ''), 'utf8'),
        qList
      });

      let payload;
      if (formatMode === 'flat_strings') {
        payload = qList.map((q, idx) => `译段${idx + 1}:${q}`);
      } else if (formatMode === 'nested_pairs') {
        payload = qList.map((q, idx) => [`嵌套译段${idx + 1}:${q}`, q]);
      } else {
        payload = [`单条译文:${qList[0]}`];
      }
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify(payload);
        }
      };
    };

    const fifteenInputs = Array.from(
      { length: 15 },
      (_, idx) => `Inspect module_${idx}.js and verify step number ${idx + 1} carefully`
    );
    const res15 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: fifteenInputs, targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true }
    );
    assert.equal(res15.ok, true);
    assert.equal(res15.source, 'gtx');
    assert.equal(requests.length, 2);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].pathname, '/translate_a/t');
    assert.equal(requests[0].client, 'at');
    assert.equal(requests[0].contentType, 'application/x-www-form-urlencoded;charset=utf-8');
    const counts = requests.map((r) => r.qList.length).sort((a, b) => b - a);
    assert.deepEqual(counts, [12, 3]);
    for (let i = 0; i < fifteenInputs.length; i++) {
      assert.equal(res15.translations[fifteenInputs[i]].includes(`module_${i}.js`), true);
    }

    stepTranslator.clearWorkStepsTranslationCacheForTest();
    requests.length = 0;
    formatMode = 'nested_pairs';

    const longInputs = Array.from(
      { length: 12 },
      (_, idx) => `Analyze detailed trace segment ${idx + 1}: ${'validation diagnostic context words '.repeat(14)}in worker_${idx}.ts`
    );
    const chunks = stepTranslator.buildAtChunks(longInputs);
    assert.ok(chunks.length >= 2);
    for (const ch of chunks) {
      const encodedBody = ch.map((x) => `q=${x.encoded}`).join('&');
      assert.ok(ch.length <= 12);
      assert.ok(Buffer.byteLength(encodedBody, 'utf8') <= 6000);
    }

    const resNested = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: longInputs.slice(0, 3), targetLang: 'zh-TW' },
      { fetch: mockFetch, disableDiskCache: true }
    );
    assert.equal(resNested.ok, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].tl, 'zh-TW');
    assert.equal(resNested.translations[longInputs[0]].includes('worker_0.ts'), true);

    stepTranslator.clearWorkStepsTranslationCacheForTest();
    requests.length = 0;
    formatMode = 'single_array';
    const singleInput = 'Verify host cooldown isolation inside lib/meter-step-translator.js';
    const resSingle = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [singleInput], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true }
    );
    assert.equal(resSingle.ok, true);
    assert.equal(requests.length, 1);
    assert.equal(resSingle.translations[singleInput].includes('lib/meter-step-translator.js'), true);
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

test('Issue #563-2: 双官方域名轮询、按域名独立 302/429/503/非 JSON 风控页 5 分钟冷却与 clearWorkStepsTranslationCacheForTest 清空', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  try {
    let fakeNow = 1_700_000_000_000;
    const hitHosts = [];
    const hostBehavior = {
      'translate.google.com': 'ok',
      'translate.googleapis.com': 'ok'
    };

    const mockFetch = async (urlStr, init = {}) => {
      const u = new URL(urlStr);
      hitHosts.push(u.hostname);
      const mode = hostBehavior[u.hostname] || 'ok';
      if (mode === '302') {
        return {
          ok: false,
          status: 302,
          async text() {
            return 'Found: https://www.google.com/sorry/index';
          }
        };
      }
      if (mode === '429') {
        return {
          ok: false,
          status: 429,
          async text() {
            return 'Too Many Requests';
          }
        };
      }
      if (mode === '503') {
        return {
          ok: false,
          status: 503,
          async text() {
            return 'Service Unavailable';
          }
        };
      }
      if (mode === 'html_sorry_200') {
        return {
          ok: true,
          status: 200,
          async text() {
            return '<!DOCTYPE html><html><body>Our systems have detected unusual traffic</body></html>';
          }
        };
      }
      const qList = u.searchParams.get('client') === 'at'
        ? parseRepeatedFormQuery(init.body)
        : [u.searchParams.get('q') || ''];
      return {
        ok: true,
        status: 200,
        async text() {
          if (u.searchParams.get('client') === 'at') {
            return JSON.stringify(qList.map((q) => `由[${u.hostname}]翻译:${q}`));
          }
          return JSON.stringify([[[`由[${u.hostname}]单条翻译:${qList[0]}`, qList[0]]]]);
        }
      };
    };

    const r1 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['First round robin translation check'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    const r2 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Second round robin translation check'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.deepEqual(hitHosts, ['translate.google.com', 'translate.googleapis.com']);

    hitHosts.length = 0;
    hostBehavior['translate.google.com'] = '302';
    const r3 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Third request triggers 302 on primary host'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    assert.equal(r3.ok, true);
    assert.deepEqual(hitHosts, ['translate.google.com', 'translate.googleapis.com']);
    assert.equal(
      r3.translations['Third request triggers 302 on primary host'].includes('translate.googleapis.com'),
      true
    );

    const stateAfter302 = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
    assert.equal(stateAfter302.cooldowns['translate.google.com'].active, true);
    assert.equal(stateAfter302.cooldowns['translate.google.com'].remainingMs, 5 * 60 * 1000);
    assert.equal(stateAfter302.cooldowns['translate.googleapis.com'].active, false);

    hitHosts.length = 0;
    fakeNow += 4 * 60 * 1000;
    const r4 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Fourth request skips cooled host for five minutes'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    const r5 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Fifth request also routes directly to healthy host'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    assert.equal(r4.ok, true);
    assert.equal(r5.ok, true);
    assert.deepEqual(hitHosts, ['translate.googleapis.com', 'translate.googleapis.com']);

    hitHosts.length = 0;
    hostBehavior['translate.google.com'] = 'html_sorry_200';
    fakeNow += 60 * 1000 + 1;
    const r6a = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Sixth request alpha rotates back across recovered hosts'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    const r6b = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Sixth request beta probes recovered host and handles HTML risk page'], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    assert.equal(r6a.ok, true);
    assert.equal(r6b.ok, true);
    assert.equal(hitHosts.includes('translate.google.com'), true);
    assert.equal(hitHosts.includes('translate.googleapis.com'), true);
    const stateAfterHtml = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
    assert.equal(stateAfterHtml.cooldowns['translate.google.com'].active, true);

    hostBehavior['translate.googleapis.com'] = '429';
    const r7 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: ['Seventh request hits 429 on second host'], targetLang: 'zh-CN' },
      {
        fetch: mockFetch,
        disableDiskCache: true,
        customModelsConfig: { providers: [] },
        allowCloudCode: false,
        now: () => fakeNow
      }
    );
    assert.equal(r7.ok, false);
    const bothCooled = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
    assert.equal(bothCooled.cooldowns['translate.google.com'].active, true);
    assert.equal(bothCooled.cooldowns['translate.googleapis.com'].active, true);

    stepTranslator.clearWorkStepsTranslationCacheForTest();
    const afterReset = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
    assert.equal(afterReset.cooldowns['translate.google.com'].active, false);
    assert.equal(afterReset.cooldowns['translate.googleapis.com'].active, false);
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

test('Issue #563-3: 仅匹配旧 /translate_a/single?client=gtx 的 mock fetch 返回 404 时平滑回退 GTX 且支持双域名容灾', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  try {
    const seenCalls = [];
    const gtxRouteOnlyFetch = async (urlStr, init = {}) => {
      const u = new URL(urlStr);
      seenCalls.push({ host: u.hostname, pathname: u.pathname, client: u.searchParams.get('client'), method: init.method });
      if (u.pathname !== '/translate_a/single' || u.searchParams.get('client') !== 'gtx') {
        return {
          ok: false,
          status: 404,
          async text() {
            return 'Not Found';
          }
        };
      }
      if (u.hostname === 'translate.googleapis.com') {
        return {
          ok: false,
          status: 429,
          async text() {
            return 'Rate limit on gtx host 2';
          }
        };
      }
      const q = u.searchParams.get('q') || '';
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify([[[`GTX回退成功:${q}`, q]]]);
        }
      };
    };

    const sample = 'Check fallback compatibility for legacy mock fetch in cli.js';
    const res = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [sample], targetLang: 'zh-CN' },
      { fetch: gtxRouteOnlyFetch, disableDiskCache: true }
    );
    assert.equal(res.ok, true);
    assert.equal(res.source, 'gtx');
    assert.equal(res.translations[sample].includes('cli.js'), true);
    assert.equal(res.translations[sample].includes('GTX回退成功'), true);
    assert.equal(seenCalls.some((c) => c.client === 'at'), true);
    assert.equal(seenCalls.some((c) => c.client === 'gtx' && c.host === 'translate.google.com'), true);

    const cooldownSnap = stepTranslator.getGoogleTranslateHostCooldownState();
    assert.equal(cooldownSnap.cooldowns['translate.googleapis.com'].active, true);
    assert.equal(cooldownSnap.cooldowns['translate.google.com'].active, false);
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

test('Issue #563-4: 阻断思考正文内 Read/Check/Search/Running/Started/Message from/Read file 误触步骤规则拆成逐词碎片', async () => {
  const h = createThoughtDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');

    const stepHeader = h.doc.createElement('div');
    const stepHeaderText = h.doc.createTextNode('Thought for 12s ›');
    stepHeader.appendChild(stepHeaderText);
    scope.appendChild(stepHeader);

    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');

    const p1 = h.doc.createElement('p');
    for (const part of ['Read', ' ', 'the', ' ', 'configuration', ' ', 'and', ' ', 'Check', ' ', 'every', ' ', 'Search', ' ', 'result.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      p1.appendChild(sp);
    }

    const p2 = h.doc.createElement('p');
    for (const part of ['Message from', ' ', 'upstream proxy server indicates that ', 'Running', ' ', 'workers succeeded.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      p2.appendChild(sp);
    }

    const p3 = h.doc.createElement('p');
    for (const part of ['Started', ' ', 'verifying cache state after ', 'Read file', ' ', 'operations completed.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      p3.appendChild(sp);
    }

    thoughtBody.appendChild(p1);
    thoughtBody.appendChild(p2);
    thoughtBody.appendChild(p3);
    scope.appendChild(thoughtBody);

    const realBareRow = h.doc.createElement('div');
    const realBareVerb = h.doc.createElement('span');
    realBareVerb.appendChild(h.doc.createTextNode('Read'));
    const realBareTarget = h.doc.createElement('span');
    realBareTarget.appendChild(h.doc.createTextNode('package.json'));
    realBareRow.appendChild(realBareVerb);
    realBareRow.appendChild(realBareTarget);
    scope.appendChild(realBareRow);

    const realSummaryRow = h.doc.createElement('div');
    const realSummaryText = h.doc.createTextNode('Read file, ran command');
    realSummaryRow.appendChild(realSummaryText);
    scope.appendChild(realSummaryRow);

    const realStartedRow = h.doc.createElement('div');
    const realStartedText = h.doc.createTextNode('Started Code Reviewer');
    realStartedRow.appendChild(realStartedText);
    scope.appendChild(realStartedRow);

    const realMsgRow = h.doc.createElement('div');
    const realMsgText = h.doc.createTextNode('Message from Code Reviewer (reviewer) ›');
    realMsgRow.appendChild(realMsgText);
    scope.appendChild(realMsgRow);

    h.body.appendChild(scope);

    const capturedBatches = [];
    const paragraphTranslations = {
      'Read the configuration and Check every Search result.': '读取配置并检查每一条搜索结果。',
      'Message from upstream proxy server indicates that Running workers succeeded.': '来自上游代理服务器的消息表明运行中的工作线程已成功。',
      'Started verifying cache state after Read file operations completed.': '在文件读取操作完成后开始验证缓存状态。',
      'Code Reviewer': '代码审查员'
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      translateBatch: async ({ texts }) => {
        capturedBatches.push(texts.slice());
        const translations = {};
        for (const t of texts) {
          translations[t] = paragraphTranslations[t] || `译:${t}`;
        }
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(40);

    const allRequestedTexts = capturedBatches.flat();
    assert.equal(allRequestedTexts.includes('the'), false);
    assert.equal(allRequestedTexts.includes('configuration'), false);
    assert.equal(allRequestedTexts.includes('Check'), false);
    assert.equal(allRequestedTexts.includes('Search'), false);
    assert.equal(
      allRequestedTexts.includes('Read the configuration and Check every Search result.'),
      true
    );
    assert.equal(
      allRequestedTexts.includes('Message from upstream proxy server indicates that Running workers succeeded.'),
      true
    );
    assert.equal(
      allRequestedTexts.includes('Started verifying cache state after Read file operations completed.'),
      true
    );

    assert.equal(p1.textContent, '读取配置并检查每一条搜索结果。');
    assert.equal(p2.textContent, '来自上游代理服务器的消息表明运行中的工作线程已成功。');
    assert.equal(p3.textContent, '在文件读取操作完成后开始验证缓存状态。');

    assert.equal(stepHeaderText.nodeValue, '已思考 12 秒 ›');
    assert.equal(realBareVerb.firstElementChild === null && realBareVerb.textContent === '已读取', true);
    assert.equal(realSummaryText.nodeValue, '读取文件、运行命令');
    assert.equal(realStartedText.nodeValue, '已启动 代码审查员');
    assert.equal(realMsgText.nodeValue, '来自 代码审查员 (审查代理) 的消息 ›');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('Issue #563-5: 思考段落多碎片单次聚合、内联 code 保护、pre/button 隔离与切换语言/关闭开关 100% 逐节点无损还原', async () => {
  const h = createThoughtDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');

    const thoughtCard = h.doc.createElement('div');
    thoughtCard.setAttribute('data-testid', 'thought-collapsible');

    const headerBtn = h.doc.createElement('button');
    const headerBtnText = h.doc.createTextNode('Thought for 9s');
    headerBtn.appendChild(headerBtnText);
    thoughtCard.appendChild(headerBtn);

    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');

    const pFrag = h.doc.createElement('p');
    const fragSpecs = [
      { tag: null, text: 'First, ' },
      { tag: 'span', text: 'we ' },
      { tag: 'strong', text: 'carefully inspect ' },
      { tag: null, text: 'the ' },
      { tag: 'span', text: 'host cooldown ' },
      { tag: 'em', text: 'table ' },
      { tag: 'span', text: 'state.' }
    ];
    const fragTextNodes = [];
    for (const item of fragSpecs) {
      const tn = h.doc.createTextNode(item.text);
      fragTextNodes.push(tn);
      if (item.tag) {
        const el = h.doc.createElement(item.tag);
        el.appendChild(tn);
        pFrag.appendChild(el);
      } else {
        pFrag.appendChild(tn);
      }
    }

    const pWithCode = h.doc.createElement('p');
    const cLead1 = h.doc.createElement('span');
    const cLeadText1 = h.doc.createTextNode('Let us update ');
    cLead1.appendChild(cLeadText1);
    const cLead2 = h.doc.createElement('span');
    const cLeadText2 = h.doc.createTextNode('the batch handler in ');
    cLead2.appendChild(cLeadText2);

    const inlineCodeEl = h.doc.createElement('code');
    const inlineCodeText = h.doc.createTextNode('lib/meter-step-translator.js');
    inlineCodeEl.appendChild(inlineCodeText);

    const cTail1 = h.doc.createElement('span');
    const cTailText1 = h.doc.createTextNode(' and verify ');
    cTail1.appendChild(cTailText1);
    const cTail2 = h.doc.createElement('span');
    const cTailText2 = h.doc.createTextNode('every fallback branch.');
    cTail2.appendChild(cTailText2);

    pWithCode.appendChild(cLead1);
    pWithCode.appendChild(cLead2);
    pWithCode.appendChild(inlineCodeEl);
    pWithCode.appendChild(cTail1);
    pWithCode.appendChild(cTail2);

    const preBlock = h.doc.createElement('pre');
    const preCode = h.doc.createElement('code');
    const preText = h.doc.createTextNode('const GOOGLE_TRANSLATE_HOSTS = ["translate.google.com"];');
    preCode.appendChild(preText);
    preBlock.appendChild(preCode);

    thoughtBody.appendChild(pFrag);
    thoughtBody.appendChild(pWithCode);
    thoughtBody.appendChild(preBlock);
    thoughtCard.appendChild(thoughtBody);
    scope.appendChild(thoughtCard);
    h.body.appendChild(scope);

    let activeLang = 'zh-CN';
    const dict = {
      'zh-CN': {
        'First, we carefully inspect the host cooldown table state.': '首先，我们仔细检查域名冷却表状态。',
        'Let us update the batch handler in': '让我们更新批量处理器于',
        'and verify every fallback branch.': '并验证每一个回退分支。'
      },
      'zh-TW': {
        'First, we carefully inspect the host cooldown table state.': '首先，我們仔細檢查網域冷卻表狀態。',
        'Let us update the batch handler in': '讓我們更新批次處理器於',
        'and verify every fallback branch.': '並驗證每一個回退分支。'
      }
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      getTargetLang: () => activeLang,
      translateBatch: async ({ texts, targetLang }) => {
        const translations = {};
        for (const t of texts) {
          translations[t] = dict[targetLang]?.[t] || '';
        }
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(35);

    assert.equal(headerBtnText.nodeValue, '已思考 9 秒');
    assert.equal(fragTextNodes[0].nodeValue, '首先，我们仔细检查域名冷却表状态。');
    for (let i = 1; i < fragTextNodes.length; i++) {
      assert.equal(fragTextNodes[i].nodeValue, '');
    }
    assert.equal(pFrag.textContent, '首先，我们仔细检查域名冷却表状态。');

    assert.equal(inlineCodeEl.parentElement, pWithCode);
    assert.equal(inlineCodeText.nodeValue, 'lib/meter-step-translator.js');
    assert.equal(cLeadText1.nodeValue, '让我们更新批量处理器于 ');
    assert.equal(cLeadText2.nodeValue, '');
    assert.equal(cTailText1.nodeValue, ' 并验证每一个回退分支。');
    assert.equal(cTailText2.nodeValue, '');
    assert.equal(
      pWithCode.textContent,
      '让我们更新批量处理器于 lib/meter-step-translator.js 并验证每一个回退分支。'
    );
    assert.equal(preText.nodeValue, 'const GOOGLE_TRANSLATE_HOSTS = ["translate.google.com"];');

    activeLang = 'zh-TW';
    ctrl.notifyLanguageChange('zh-TW');
    await sleep(35);
    assert.equal(pFrag.textContent, '首先，我們仔細檢查網域冷卻表狀態。');
    assert.equal(
      pWithCode.textContent,
      '讓我們更新批次處理器於 lib/meter-step-translator.js 並驗證每一個回退分支。'
    );

    ctrl.setEnabled(false);
    for (let i = 0; i < fragSpecs.length; i++) {
      assert.equal(fragTextNodes[i].nodeValue, fragSpecs[i].text);
    }
    assert.equal(pFrag.textContent, 'First, we carefully inspect the host cooldown table state.');
    assert.equal(cLeadText1.nodeValue, 'Let us update ');
    assert.equal(cLeadText2.nodeValue, 'the batch handler in ');
    assert.equal(inlineCodeText.nodeValue, 'lib/meter-step-translator.js');
    assert.equal(cTailText1.nodeValue, ' and verify ');
    assert.equal(cTailText2.nodeValue, 'every fallback branch.');
    assert.equal(
      pWithCode.textContent,
      'Let us update the batch handler in lib/meter-step-translator.js and verify every fallback branch.'
    );
    assert.equal(headerBtnText.nodeValue, 'Thought for 9s');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('Issue #563-6: 历史已完成思考零防抖秒译 vs 活跃流式思考精准剩余静默窗口 + 流式续写重译 + 完结即时冲刷 (全链路端到端)', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  const h = createThoughtDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const atRequests = [];
    const atDictionary = {
      'Expanding historical completed thought section immediately.': '立即展开历史已完成的思考区域。',
      'Streaming active thought tokens smoothly across spans': '跨多个内联节点平滑流式输出活跃思考词元',
      'Streaming active thought tokens smoothly across spans and appending extra diagnostic details.': '跨多个内联节点平滑流式输出活跃思考词元并追加额外诊断细节。',
      'Flushing final tail sentence immediately when thinking finishes.': '当思考结束时立即冲刷最后一句尾句。',
      'Flushing second card tail sentence when summary button updates.': '当标题按钮切换完成态时立即冲刷第二张卡片尾句。'
    };

    const mockAtFetch = async (urlStr, init = {}) => {
      const u = new URL(urlStr);
      const qList = parseRepeatedFormQuery(init.body);
      atRequests.push({ host: u.hostname, client: u.searchParams.get('client'), qList, atMs: Date.now() });
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify(qList.map((q) => atDictionary[q] || `译:${q}`));
        }
      };
    };

    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 10,
      streamDebounceMs: 25,
      thoughtStreamQuietMs: 160,
      translateBatch: (payload) => stepTranslator.translateWorkStepsBatchAsync(payload, {
        fetch: mockAtFetch,
        disableDiskCache: true
      })
    });
    ctrl.start();

    const completedCard = h.doc.createElement('div');
    completedCard.setAttribute('data-testid', 'thought-card-history');
    const completedBtn = h.doc.createElement('button');
    completedBtn.appendChild(h.doc.createTextNode('Thought for 25s ›'));
    completedCard.appendChild(completedBtn);
    scope.appendChild(completedCard);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [completedCard] }]);
    await sleep(55);
    assert.equal(completedBtn.textContent, '已思考 25 秒 ›');

    const expandStart = Date.now();
    const expandedBody = h.doc.createElement('div');
    expandedBody.setAttribute('data-testid', 'thought-content');
    const expandedP = h.doc.createElement('p');
    for (const chunk of ['Expanding ', 'historical ', 'completed ', 'thought ', 'section ', 'immediately.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(chunk));
      expandedP.appendChild(sp);
    }
    expandedBody.appendChild(expandedP);
    completedCard.appendChild(expandedBody);
    h.emitMutations([{ type: 'childList', target: completedCard, addedNodes: [expandedBody] }]);

    await sleep(75);
    const expandElapsed = Date.now() - expandStart;
    assert.equal(expandedP.textContent, '立即展开历史已完成的思考区域。');
    assert.ok(expandElapsed < 145);

    atRequests.length = 0;

    const liveCard = h.doc.createElement('div');
    liveCard.setAttribute('data-testid', 'thinking-card-live');
    const liveHeaderBtn = h.doc.createElement('button');
    const liveHeaderText = h.doc.createTextNode('Thinking...');
    liveHeaderBtn.appendChild(liveHeaderText);
    const liveBody = h.doc.createElement('div');
    liveBody.setAttribute('data-testid', 'thinking-content');
    const liveP = h.doc.createElement('p');
    liveBody.appendChild(liveP);
    liveCard.appendChild(liveHeaderBtn);
    liveCard.appendChild(liveBody);
    scope.appendChild(liveCard);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [liveCard] }]);

    const liveSpans = [];
    const appendLiveToken = (tokenText) => {
      const sp = h.doc.createElement('span');
      const tn = h.doc.createTextNode(tokenText);
      sp.appendChild(tn);
      liveP.appendChild(sp);
      liveSpans.push(tn);
      h.emitMutations([{ type: 'childList', target: liveP, addedNodes: [sp] }]);
    };

    appendLiveToken('Streaming ');
    appendLiveToken('active ');
    await sleep(45);
    assert.equal(liveHeaderText.nodeValue, '思考中...');
    appendLiveToken('thought ');
    appendLiveToken('tokens ');
    await sleep(45);
    appendLiveToken('smoothly ');
    appendLiveToken('across ');
    appendLiveToken('spans');
    const lastMutatedTs = Date.now();

    await sleep(85);
    assert.equal(atRequests.length, 0);
    assert.equal(liveP.textContent, 'Streaming active thought tokens smoothly across spans');

    await sleep(110);
    const totalWaitFromLastMut = Date.now() - lastMutatedTs;
    assert.equal(atRequests.length, 1);
    assert.ok(totalWaitFromLastMut < 290);
    assert.equal(liveP.textContent, '跨多个内联节点平滑流式输出活跃思考词元');

    appendLiveToken(' and ');
    await sleep(30);
    appendLiveToken('appending ');
    appendLiveToken('extra ');
    appendLiveToken('diagnostic ');
    appendLiveToken('details.');

    await sleep(210);
    assert.equal(atRequests.length, 2);
    assert.equal(
      liveP.textContent,
      '跨多个内联节点平滑流式输出活跃思考词元并追加额外诊断细节。'
    );

    ctrl.setEnabled(false);
    for (let i = 0; i < liveSpans.length; i++) {
      assert.ok(liveSpans[i].nodeValue.length > 0);
    }
    assert.equal(
      liveP.textContent,
      'Streaming active thought tokens smoothly across spans and appending extra diagnostic details.'
    );
    ctrl.setEnabled(true);
    await sleep(30);
    ctrl.dispose();

    while (scope.childNodes.length > 0) {
      scope.removeChild(scope.childNodes[0]);
    }
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    atRequests.length = 0;
    const slowQuietCtrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 80,
      thoughtStreamQuietMs: 3000,
      translateBatch: (payload) => stepTranslator.translateWorkStepsBatchAsync(payload, {
        fetch: mockAtFetch,
        disableDiskCache: true
      })
    });
    slowQuietCtrl.start();

    const flushCard1 = h.doc.createElement('div');
    flushCard1.setAttribute('data-testid', 'thinking-card-flush-1');
    const flushBtn1 = h.doc.createElement('button');
    const flushBtnText1 = h.doc.createTextNode('Thinking');
    flushBtn1.appendChild(flushBtnText1);
    const flushBody1 = h.doc.createElement('div');
    flushBody1.setAttribute('data-testid', 'thought-content');
    const flushP1 = h.doc.createElement('p');
    flushBody1.appendChild(flushP1);
    flushCard1.appendChild(flushBtn1);
    flushCard1.appendChild(flushBody1);
    scope.appendChild(flushCard1);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [flushCard1] }]);

    for (const part of ['Flushing ', 'final ', 'tail ', 'sentence ', 'immediately ', 'when ', 'thinking ', 'finishes.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      flushP1.appendChild(sp);
      h.emitMutations([{ type: 'childList', target: flushP1, addedNodes: [sp] }]);
    }
    assert.equal(slowQuietCtrl.getStats().thoughtQuietTimerCount, 1);
    assert.equal(atRequests.length, 0);

    flushBtnText1.nodeValue = 'Thought for 6s ›';
    h.emitMutations([{ type: 'characterData', target: flushBtnText1 }]);

    assert.equal(slowQuietCtrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(25);
    assert.equal(flushBtnText1.nodeValue, '已思考 6 秒 ›');
    assert.equal(flushP1.textContent, '当思考结束时立即冲刷最后一句尾句。');
    assert.equal(atRequests.length, 1);
    assert.equal(atRequests[0].client, 'at');

    const flushCard2 = h.doc.createElement('details');
    flushCard2.setAttribute('class', 'thinking-block');
    const flushSummary2 = h.doc.createElement('summary');
    flushSummary2.appendChild(h.doc.createTextNode('思考中...'));
    const flushBody2 = h.doc.createElement('div');
    flushBody2.setAttribute('class', 'thinking-body');
    const flushP2 = h.doc.createElement('p');
    flushBody2.appendChild(flushP2);
    flushCard2.appendChild(flushSummary2);
    flushCard2.appendChild(flushBody2);
    scope.appendChild(flushCard2);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [flushCard2] }]);

    for (const part of ['Flushing ', 'second ', 'card ', 'tail ', 'sentence ', 'when ', 'summary ', 'button ', 'updates.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      flushP2.appendChild(sp);
      h.emitMutations([{ type: 'childList', target: flushP2, addedNodes: [sp] }]);
    }
    assert.equal(slowQuietCtrl.getStats().thoughtQuietTimerCount, 1);

    const completedSpan2 = h.doc.createElement('span');
    completedSpan2.appendChild(h.doc.createTextNode('思考了 8 秒'));
    while (flushSummary2.childNodes.length > 0) {
      flushSummary2.removeChild(flushSummary2.childNodes[0]);
    }
    flushSummary2.appendChild(completedSpan2);
    h.emitMutations([{ type: 'childList', target: flushSummary2, addedNodes: [completedSpan2] }]);

    assert.equal(slowQuietCtrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(25);
    assert.equal(flushP2.textContent, '当标题按钮切换完成态时立即冲刷第二张卡片尾句。');
    assert.equal(atRequests.length, 2);

    slowQuietCtrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

test('Issue #563-7: 2,000 节点会话切换风暴与 120Hz 流式突变下 work-steps-translator 观察器回调保持毫秒级 O(1) 零泄漏', () => {
  const h = createThoughtDomHarness('https://antigravity.local/c/56370000-1111-4111-8111-111111111111');
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const messageList = h.doc.createElement('div');
    messageList.setAttribute('data-testid', 'message-list');
    h.body.appendChild(messageList);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true
    });
    ctrl.start();

    const makeBatchNodes = (roundTag, count) => {
      const list = new Array(count);
      for (let i = 0; i < count; i++) {
        const isUser = (i % 2) === 0;
        const turn = h.doc.createElement('div');
        turn.setAttribute('data-testid', isUser ? 'user-message' : 'agent-response');
        const p = h.doc.createElement('p');
        p.appendChild(h.doc.createTextNode(`[${roundTag}-${i}] 已完成检查`));
        turn.appendChild(p);
        list[i] = turn;
      }
      return list;
    };

    let prev = makeBatchNodes('init', 2000);
    for (let i = 0; i < prev.length; i++) messageList.appendChild(prev[i]);
    h.emitMutations([{ type: 'childList', target: messageList, addedNodes: prev.slice(0, 10), removedNodes: [] }]);

    const durations = [];
    for (let r = 0; r < 5; r++) {
      const next = makeBatchNodes(`r${r}`, 2000);
      for (let i = 0; i < prev.length; i++) messageList.removeChild(prev[i]);
      for (let i = 0; i < next.length; i++) messageList.appendChild(next[i]);
      const records = [];
      for (let offset = 0; offset < 2000; offset += 20) {
        records.push({
          type: 'childList',
          target: messageList,
          addedNodes: next.slice(offset, offset + 20),
          removedNodes: prev.slice(offset, offset + 20)
        });
      }
      prev = next;
      const t0 = performance.now();
      h.emitMutations(records);
      durations.push(Number((performance.now() - t0).toFixed(3)));
    }

    const maxBurstMs = Math.max(...durations);
    assert.ok(maxBurstMs < 15, `2,000 节点突发回调应 < 15ms，实际=${JSON.stringify(durations)}`);
    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);

    ctrl.dispose();
    assert.equal(ctrl.getStats().observerActive, false);
  } finally {
    global.MutationObserver = prevMO;
  }
});
