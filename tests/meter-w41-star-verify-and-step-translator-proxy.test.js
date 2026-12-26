'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const meterProxy = require('../lib/meter-proxy');
const starBadge = require('../lib/meter-star-badge');
const stepTranslator = require('../lib/meter-step-translator');
const workStepsMod = require('../src/renderer/work-steps-translator');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRepeatedFormQuery(bodyStr) {
  const params = new URLSearchParams(String(bodyStr || ''));
  return params.getAll('q');
}

function createFakeTunnelSocket() {
  const sock = new EventEmitter();
  sock.destroyed = false;
  sock.destroy = () => {
    sock.destroyed = true;
  };
  return sock;
}

function createDomHarness(initialHref = 'https://antigravity.local/c/w4100000-1111-4111-8111-111111111111') {
  const observers = [];
  const observedOptions = [];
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

    get childElementCount() {
      return this.children.length;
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

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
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

    insertBefore(newChild, refChild) {
      if (!refChild) return this.appendChild(newChild);
      const idx = this.childNodes.indexOf(refChild);
      if (idx < 0) return this.appendChild(newChild);
      if (newChild.parentNode && typeof newChild.parentNode.removeChild === 'function') {
        newChild.parentNode.removeChild(newChild);
      }
      newChild.ownerDocument = this.ownerDocument;
      newChild.parentNode = this;
      newChild.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.splice(idx, 0, newChild);
      this.children = this.childNodes.filter((n) => n.nodeType === 1);
      return newChild;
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

    querySelector(sel) {
      const parts = splitSelectors(sel);
      const stack = [];
      for (let i = this.children.length - 1; i >= 0; i--) {
        stack.push(this.children[i]);
      }
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || cur.nodeType !== 1) continue;
        if (parts.some((p) => matchSimpleSelector(cur, p))) return cur;
        for (let i = cur.children.length - 1; i >= 0; i--) {
          stack.push(cur.children[i]);
        }
      }
      return null;
    }
  }

  const htmlEl = new MockNode(1, 'HTML');
  const body = new MockNode(1, 'BODY');
  htmlEl.appendChild(body);

  const doc = {
    body,
    documentElement: htmlEl,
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
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of Array.from(docListeners.get(type) || [])) {
        fn({ type, ...ev });
      }
    }
  };
  htmlEl.ownerDocument = doc;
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
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of Array.from(winListeners.get(type) || [])) {
        fn({ type, ...ev });
      }
    }
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe(_target, opts) {
      this.active = true;
      observedOptions.push(opts || {});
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

  return { doc, htmlEl, body, win, MockMutationObserver, emitMutations, observedOptions };
}

test('W41-01 (#161): ensureSystemProxyDetectedAsync 冷启动异步预热系统代理与测试短路，verifyStarBadgeAsync 首击走代理且支持 proxyConfig / modules.json 兜底', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-star-proxy-'));
  meterProxy.resetSystemProxyCacheForTest();
  starBadge.clearStarBadgeRequestCaches();
  t.after(() => {
    meterProxy.resetSystemProxyCacheForTest();
    starBadge.clearStarBadgeRequestCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const testShortCircuit = await meterProxy.ensureSystemProxyDetectedAsync({});
  assert.equal(testShortCircuit.detected, false);

  const fetchShortCircuit = await meterProxy.ensureSystemProxyDetectedAsync({
    fetchImpl: async () => ({}),
    execFile: () => { throw new Error('must_not_exec_when_fetchImpl_injected'); }
  });
  assert.equal(fetchShortCircuit.detected, false);

  let regProbeCalls = 0;
  const mockWinRegExecFile = (_bin, _args, _opts, cb) => {
    regProbeCalls += 1;
    const regOut = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyEnable    REG_DWORD    0x1',
      '    ProxyServer    REG_SZ    127.0.0.1:17890',
      '    ProxyOverride  REG_SZ    localhost;127.*'
    ].join('\r\n');
    setTimeout(() => cb(null, regOut, ''), 10);
    return { kill() {} };
  };

  let connectTunnelCalls = 0;
  let directSocketFreeRequests = 0;
  const proxyAwareProxyMod = {
    ...meterProxy,
    openHttpConnectTunnel: async (parsedProxy, host, port) => {
      connectTunnelCalls += 1;
      assert.equal(parsedProxy.hostname, '127.0.0.1');
      assert.equal(parsedProxy.port, 17890);
      assert.equal(host, 'api.github.com');
      assert.equal(port, 443);
      return createFakeTunnelSocket();
    }
  };

  const mockHttpsTransport = {
    request(reqOpts, cb) {
      if (!reqOpts.socket) directSocketFreeRequests += 1;
      const req = new EventEmitter();
      req.setTimeout = () => req;
      req.destroy = () => {};
      req.end = () => {
        setImmediate(() => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'application/json' };
          cb(res);
          const payload = String(reqOpts.path || '').startsWith('/users/HXHXXYXH/starred')
            ? [{ starred_at: '2026-11-27T05:22:11Z', repo: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer' } }]
            : { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer', stargazers_count: 3820 };
          res.emit('data', Buffer.from(JSON.stringify(payload), 'utf8'));
          res.emit('end');
        });
      };
      return req;
    }
  };

  meterProxy.resetSystemProxyCacheForTest();
  const coldVerifyRes = await starBadge.verifyStarBadgeAsync(
    { username: 'HXHXXYXH' },
    {
      stateDir: path.join(tmpDir, 'cold-sys-proxy'),
      skipGhDetect: true,
      platform: 'win32',
      env: {},
      systemProxyExecFile: mockWinRegExecFile,
      proxyMod: proxyAwareProxyMod,
      transportMod: mockHttpsTransport
    }
  );
  assert.equal(coldVerifyRes.ok, true);
  assert.equal(coldVerifyRes.starBadge.claimed, true);
  assert.equal(coldVerifyRes.starBadge.username, 'HXHXXYXH');
  assert.equal(regProbeCalls, 1);
  assert.equal(connectTunnelCalls, 2);
  assert.equal(directSocketFreeRequests, 0);

  const stateWithModules = path.join(tmpDir, 'modules-fallback-state');
  fs.mkdirSync(stateWithModules, { recursive: true });
  fs.writeFileSync(
    path.join(stateWithModules, 'modules.json'),
    JSON.stringify({
      modules: {
        proxy: {
          enabled: true,
          url: 'http://127.0.0.1:27890',
          bypassList: 'localhost,127.0.0.1'
        }
      }
    }),
    'utf8'
  );

  let modulesTunnelPorts = [];
  const modulesProxyMod = {
    ...meterProxy,
    openHttpConnectTunnel: async (parsedProxy) => {
      modulesTunnelPorts.push(parsedProxy.port);
      return createFakeTunnelSocket();
    }
  };

  meterProxy.resetSystemProxyCacheForTest();
  const pureTestModeNoLeak = await starBadge.fetchRepoStarCountAsync({
    stateDir: stateWithModules,
    env: {},
    bypassEtag: true,
    proxyMod: modulesProxyMod,
    transportMod: mockHttpsTransport
  });
  assert.equal(pureTestModeNoLeak.ok, true);
  assert.equal(modulesTunnelPorts.length, 0);

  const fallbackEnabledRes = await starBadge.fetchRepoStarCountAsync({
    stateDir: stateWithModules,
    env: {},
    allowModulesProxyFallback: true,
    bypassEtag: true,
    proxyMod: modulesProxyMod,
    transportMod: mockHttpsTransport
  });
  assert.equal(fallbackEnabledRes.ok, true);
  assert.deepEqual(modulesTunnelPorts, [27890]);

  modulesTunnelPorts = [];
  const proxyConfigOptionRes = await starBadge.fetchRepoStarCountAsync({
    proxyConfig: { enabled: true, url: 'http://127.0.0.1:37890' },
    env: {},
    bypassEtag: true,
    proxyMod: modulesProxyMod,
    transportMod: mockHttpsTransport
  });
  assert.equal(proxyConfigOptionRes.ok, true);
  assert.deepEqual(modulesTunnelPorts, [37890]);
});

test('W41-02 (#161): tryVerifyViaGhCliReadOnlyAsync 本机同账号 O(1) 一步命中 user/starred，异名账号支持翻至 30 页突破 100 星截断', async (t) => {
  const tmpSelf = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-gh-self-'));
  const tmpMultiPage = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-gh-pages-'));
  t.after(() => {
    starBadge.clearGhCliDetectCache();
    fs.rmSync(tmpSelf, { recursive: true, force: true });
    fs.rmSync(tmpMultiPage, { recursive: true, force: true });
  });

  const selfGhCommands = [];
  const selfRes = await starBadge.verifyStarBadgeAsync(
    { username: 'power-starrer' },
    {
      stateDir: tmpSelf,
      allowGhVerifyFallback: true,
      fetchImpl: async (url) => {
        if (url.includes('/repos/')) {
          return { status: 200, headers: {}, data: { stargazers_count: 3900 } };
        }
        return { status: 403, headers: { 'x-ratelimit-remaining': '0' }, data: { message: 'API rate limit exceeded' } };
      },
      ghRunner: async (args) => {
        const cmd = args.join(' ');
        selfGhCommands.push(cmd);
        if (cmd === 'api user --jq .login') {
          return { ok: true, code: 0, stdout: 'power-starrer\n', stderr: '' };
        }
        if (cmd === 'api user/starred/elvisc06/antigravity-context-viewer') {
          return { ok: true, code: 0, stdout: '', stderr: '' };
        }
        return { ok: false, code: 1, stdout: '', stderr: 'unexpected_call' };
      }
    }
  );
  assert.equal(selfRes.ok, true);
  assert.equal(selfRes.starBadge.username, 'power-starrer');
  assert.equal(selfGhCommands.some((c) => c.includes('users/power-starrer/starred')), false);
  assert.equal(selfGhCommands.includes('api user/starred/elvisc06/antigravity-context-viewer'), true);

  let ghStarredPagesQueried = 0;
  const multiPageRes = await starBadge.verifyStarBadgeAsync(
    { username: 'oss-collector' },
    {
      stateDir: tmpMultiPage,
      allowGhVerifyFallback: true,
      fetchImpl: async (url) => {
        if (url.includes('/repos/')) {
          return { status: 200, headers: {}, data: { stargazers_count: 3900 } };
        }
        return { status: 403, headers: { 'x-ratelimit-remaining': '0' }, data: { message: 'API rate limit exceeded' } };
      },
      ghRunner: async (args) => {
        const cmd = args.join(' ');
        if (cmd === 'api user --jq .login') {
          return { ok: true, code: 0, stdout: 'another-local-account\n', stderr: '' };
        }
        const m = cmd.match(/users\/oss-collector\/starred\?per_page=100&page=(\d+)/);
        if (m) {
          ghStarredPagesQueried += 1;
          const pageNum = Number(m[1]);
          if (pageNum < 18) {
            const filler = Array.from({ length: 100 }, (_, i) => ({
              starred_at: '2026-12-20T00:00:00Z',
              repo: { id: 900000 + pageNum * 100 + i, full_name: `org/repo-${pageNum}-${i}` }
            }));
            return { ok: true, code: 0, stdout: JSON.stringify(filler), stderr: '' };
          }
          if (pageNum === 18) {
            return {
              ok: true,
              code: 0,
              stdout: JSON.stringify([
                { starred_at: '2026-11-18T08:00:00Z', repo: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer' } }
              ]),
              stderr: ''
            };
          }
        }
        return { ok: false, code: 1, stdout: '', stderr: 'not_found' };
      }
    }
  );
  assert.equal(multiPageRes.ok, true);
  assert.equal(multiPageRes.starBadge.username, 'oss-collector');
  assert.equal(ghStarredPagesQueried, 18);
});

test('W41-03 (#161): HTTP 分页翻满 maxPages 后自动追加 direction=asc 前 3 页精准命中超多星早期老支持者，未命中仍保持 not_starred 契约', async (t) => {
  const tmpAscHit = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-asc-hit-'));
  const tmpTruncated = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-asc-miss-'));
  t.after(() => {
    fs.rmSync(tmpAscHit, { recursive: true, force: true });
    fs.rmSync(tmpTruncated, { recursive: true, force: true });
  });

  assert.ok(starBadge.STAR_BADGE_MAX_PAGES >= 20);

  const ascQueries = [];
  const nowMs = Date.parse('2026-12-26T00:00:00Z');
  const ascHitRes = await starBadge.verifyStarBadgeAsync(
    { username: 'veteran-supporter' },
    {
      stateDir: tmpAscHit,
      nowMs,
      skipGhDetect: true,
      maxPages: 3,
      perPage: 2,
      fetchImpl: async (url) => {
        if (url.includes('/repos/')) {
          return { status: 200, headers: {}, data: { stargazers_count: 4200 } };
        }
        ascQueries.push(url);
        const u = new URL(url);
        const dir = u.searchParams.get('direction') || 'desc';
        const page = Number(u.searchParams.get('page') || '1');
        if (dir === 'asc' && page === 2) {
          return {
            status: 200,
            headers: {},
            data: [
              { starred_at: '2026-11-12T03:00:00Z', repo: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer' } }
            ]
          };
        }
        return {
          status: 200,
          headers: {},
          data: [
            { starred_at: '2026-12-25T00:00:00Z', repo: { id: 1000 + page, full_name: `other/repo-${dir}-${page}-a` } },
            { starred_at: '2026-12-25T00:00:00Z', repo: { id: 2000 + page, full_name: `other/repo-${dir}-${page}-b` } }
          ]
        };
      }
    }
  );
  assert.equal(ascHitRes.ok, true);
  assert.equal(ascHitRes.estimatedFromHistory, true);
  assert.ok(ascHitRes.badgeNumber < 4200);
  assert.equal(ascQueries.filter((u) => u.includes('direction=asc')).length, 2);

  const truncMissRes = await starBadge.verifyStarBadgeAsync(
    { username: 'never-starred-heavy' },
    {
      stateDir: tmpTruncated,
      skipGhDetect: true,
      maxPages: 2,
      perPage: 2,
      fetchImpl: async (url) => {
        const u = new URL(url);
        const page = Number(u.searchParams.get('page') || '1');
        return {
          status: 200,
          headers: {},
          data: [
            { starred_at: '2026-12-25T00:00:00Z', repo: { id: 3000 + page, full_name: `other/a-${page}` } },
            { starred_at: '2026-12-25T00:00:00Z', repo: { id: 4000 + page, full_name: `other/b-${page}` } }
          ]
        };
      }
    }
  );
  assert.equal(truncMissRes.ok, false);
  assert.equal(truncMissRes.reason, 'not_starred');
  assert.equal(truncMissRes.starListTruncated, true);
});

test('W41-04 (#563): stepTranslator 预热 ensureSystemProxyDetectedAsync、支持 modules.json 免 TUN 代理配置及清洗未启用 proxyUrl', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-trans-proxy-'));
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  meterProxy.resetSystemProxyCacheForTest();
  t.after(() => {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    meterProxy.resetSystemProxyCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  let warmupCalls = 0;
  const mockProxyMod = {
    ...meterProxy,
    ensureSystemProxyDetectedAsync: async () => {
      warmupCalls += 1;
      return { detected: true, source: 'win32_registry', proxyUrl: 'http://127.0.0.1:7890', noProxy: '' };
    },
    resolveEffectiveProxyForRequest: () => ({
      enabled: true,
      httpProxy: 'http://127.0.0.1:7890',
      noProxy: '',
      proxySource: 'system_proxy',
      strict: false
    })
  };

  await stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Verify cold start warmup skip when custom fetch injected'], targetLang: 'zh-CN' },
    {
      proxyMod: mockProxyMod,
      disableDiskCache: true,
      fetch: async (_url, init) => {
        const qList = parseRepeatedFormQuery(init.body);
        return { ok: true, status: 200, async text() { return JSON.stringify(qList.map((q) => `译:${q}`)); } };
      }
    }
  );
  assert.equal(warmupCalls, 0);

  fs.writeFileSync(
    path.join(tmpDir, 'modules.json'),
    JSON.stringify({
      modules: {
        proxy: {
          enabled: true,
          proxyUrl: 'http://127.0.0.1:17899',
          bypassList: 'localhost,127.0.0.1'
        }
      }
    }),
    'utf8'
  );

  await stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Verify modules proxy signature tracking on translator'], targetLang: 'zh-CN' },
    {
      stateDir: tmpDir,
      allowModulesProxyFallback: true,
      disableDiskCache: true,
      fetch: async (_url, init) => {
        const qList = parseRepeatedFormQuery(init.body);
        return { ok: true, status: 200, async text() { return JSON.stringify(qList.map((q) => `代理译:${q}`)); } };
      }
    }
  );
  const stateSnap = stepTranslator.getGoogleTranslateHostCooldownState();
  assert.equal(stateSnap.stickyHost, 'translate.google.com');
});

test('W41-05 (#563): Sticky Healthy Host 健康域名粘性、status=0 超时 25s 惩罚、302/429 渐进退避 (30s->90s->300s)、代理变更清空冷却与阻断 GTX 串联扇出', async (t) => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  t.after(() => stepTranslator.clearWorkStepsTranslationCacheForTest());

  assert.equal(stepTranslator.GOOGLE_HOST_TIMEOUT_COOLDOWN_MS, 25 * 1000);
  assert.deepEqual(
    stepTranslator.GOOGLE_HOST_PROGRESSIVE_COOLDOWN_STEPS_MS,
    [30 * 1000, 90 * 1000, 300 * 1000]
  );

  let fakeNow = 1_800_000_000_000;
  const hitLog = [];
  const hostMode = {
    'translate.google.com': 'timeout',
    'translate.googleapis.com': 'ok'
  };

  const mockFetch = async (urlStr, init = {}) => {
    const u = new URL(urlStr);
    const client = u.searchParams.get('client');
    hitLog.push({ host: u.hostname, client });
    const mode = hostMode[u.hostname] || 'ok';
    if (mode === 'timeout') {
      const err = new Error('connect ETIMEDOUT');
      err.code = 'ETIMEDOUT';
      throw err;
    }
    if (mode === '302' || mode === '429' || mode === '403' || mode === '503') {
      return {
        ok: false,
        status: Number(mode),
        async text() { return `HTTP ${mode}`; }
      };
    }
    if (mode === 'bad_at_json' && client === 'at') {
      return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify({ unexpected: true }); }
      };
    }
    const qList = client === 'at'
      ? parseRepeatedFormQuery(init.body)
      : [u.searchParams.get('q') || ''];
    return {
      ok: true,
      status: 200,
      async text() {
        if (client === 'at') {
          return JSON.stringify(qList.map((q) => `[${u.hostname}]${q}`));
        }
        return JSON.stringify([[[`[GTX:${u.hostname}]${qList[0]}`, qList[0]]]]);
      }
    };
  };

  const b1 = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Inspect sticky routing after primary host timeout'], targetLang: 'zh-CN' },
    { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
  );
  assert.equal(b1.ok, true);
  assert.deepEqual(hitLog.map((x) => x.host), ['translate.google.com', 'translate.googleapis.com']);

  const afterTimeoutState = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
  assert.equal(afterTimeoutState.stickyHost, 'translate.googleapis.com');
  assert.equal(afterTimeoutState.cooldowns['translate.google.com'].active, true);
  assert.equal(afterTimeoutState.cooldowns['translate.google.com'].remainingMs, 25 * 1000);
  assert.equal(afterTimeoutState.cooldowns['translate.google.com'].lastFailureKind, 'timeout');

  hitLog.length = 0;
  fakeNow += 60 * 1000;
  for (let i = 0; i < 3; i++) {
    const res = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [`Sticky healthy host reuse request number ${i + 1}`], targetLang: 'zh-CN' },
      { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
    );
    assert.equal(res.ok, true);
  }
  assert.deepEqual(
    hitLog.map((x) => x.host),
    ['translate.googleapis.com', 'translate.googleapis.com', 'translate.googleapis.com']
  );

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  const expectedCooldownSteps = [30 * 1000, 90 * 1000, 300 * 1000];
  const throttleCodes = ['302', '429', '403'];
  for (let idx = 0; idx < expectedCooldownSteps.length; idx++) {
    hostMode['translate.google.com'] = throttleCodes[idx];
    hostMode['translate.googleapis.com'] = '503';
    const strikeRes = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [`Trigger progressive strike ${idx + 1} on primary host`], targetLang: 'zh-CN' },
      {
        fetch: mockFetch,
        disableDiskCache: true,
        customModelsConfig: { providers: [] },
        allowCloudCode: false,
        now: () => fakeNow
      }
    );
    assert.equal(strikeRes.ok, false);
    const snap = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
    assert.equal(snap.cooldowns['translate.google.com'].active, true);
    assert.equal(snap.cooldowns['translate.google.com'].remainingMs, expectedCooldownSteps[idx]);
    assert.equal(snap.cooldowns['translate.google.com'].strikes, idx + 1);
    if (idx + 1 < expectedCooldownSteps.length) {
      fakeNow += expectedCooldownSteps[idx] + 100;
    }
  }

  const cooledBeforeProxySwitch = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
  assert.equal(cooledBeforeProxySwitch.cooldowns['translate.google.com'].active, true);

  hostMode['translate.google.com'] = 'ok';
  hostMode['translate.googleapis.com'] = 'ok';
  await stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Proxy switch resets active host cooldown table immediately'], targetLang: 'zh-CN' },
    {
      fetch: mockFetch,
      disableDiskCache: true,
      proxySettings: { enabled: true, proxyUrl: 'http://127.0.0.1:18899' },
      now: () => fakeNow
    }
  );
  const afterProxySwitch = stepTranslator.getGoogleTranslateHostCooldownState({ now: () => fakeNow });
  assert.equal(afterProxySwitch.cooldowns['translate.google.com'].active, false);
  assert.equal(afterProxySwitch.cooldowns['translate.google.com'].strikes, 0);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  hitLog.length = 0;
  hostMode['translate.google.com'] = 'timeout';
  hostMode['translate.googleapis.com'] = '429';
  const bothDownInputs = Array.from({ length: 6 }, (_, i) => `Batch storm check item ${i + 1} under proxy outage`);
  const stormRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: bothDownInputs, targetLang: 'zh-CN' },
    {
      fetch: mockFetch,
      disableDiskCache: true,
      customModelsConfig: { providers: [] },
      allowCloudCode: false,
      now: () => fakeNow
    }
  );
  assert.equal(stormRes.ok, false);
  assert.equal(hitLog.some((x) => x.client === 'gtx'), false);
  assert.equal(hitLog.length, 2);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  hitLog.length = 0;
  hostMode['translate.google.com'] = 'bad_at_json';
  hostMode['translate.googleapis.com'] = 'bad_at_json';
  const formatFallbackRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Fallback to GTX when AT returns unexpected schema on healthy hosts'], targetLang: 'zh-CN' },
    { fetch: mockFetch, disableDiskCache: true, now: () => fakeNow }
  );
  assert.equal(formatFallbackRes.ok, true);
  assert.equal(hitLog.some((x) => x.client === 'at'), true);
  assert.equal(hitLog.some((x) => x.client === 'gtx'), true);
});

test('W41-06 (#563): 满 24 条批量保留第 25+ 条同文别名、waitingFlights 锚点校验、脏磁盘缓存清洗与 templateL1Cache 持久化', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w41-cache-clean-'));
  const cachePath = path.join(tmpDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  t.after(() => {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const base24 = Array.from({ length: 24 }, (_, idx) => `Verify unique batch slot ${idx + 1} carefully`);
  const dup25 = `   ${base24[0]}   `;
  const dup26 = `${base24[5]}\n`;
  const extraDistinct27 = 'Distinct twenty fifth text beyond batch cap';
  const dup28 = `  ${base24[23]} `;

  const batchRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [...base24, dup25, dup26, extraDistinct27, dup28], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async ({ maskedTexts }) => ({
        ok: true,
        translations: maskedTexts.map((m) => `译成:${m}`)
      })
    }
  );
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.translations[dup25], batchRes.translations[base24[0]]);
  assert.equal(batchRes.translations[dup26], batchRes.translations[base24[5]]);
  assert.equal(batchRes.translations[dup28], batchRes.translations[base24[23]]);
  assert.equal(batchRes.translations[extraDistinct27], undefined);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  let releaseFlight;
  const flightGate = new Promise((resolve) => { releaseFlight = resolve; });
  const pPrimary = stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Check lib/meter-proxy.js carefully before release'], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async ({ maskedTexts }) => {
        await flightGate;
        return {
          ok: true,
          translations: maskedTexts.map(() => '发布前仔细检查 ACVTK0X 与越界 ACVTK9X')
        };
      }
    }
  );
  const pCoalesced = stepTranslator.translateWorkStepsBatchAsync(
    { texts: ['Check lib/meter-star-badge.js carefully before release'], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async () => ({ ok: false, error: 'should_coalesce' })
    }
  );
  releaseFlight();
  const [resPrimary, resCoalesced] = await Promise.all([pPrimary, pCoalesced]);
  assert.equal(resPrimary.ok, false);
  assert.equal(resCoalesced.ok, false);
  assert.equal(resCoalesced.translations['Check lib/meter-star-badge.js carefully before release'], undefined);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  fs.writeFileSync(
    cachePath,
    JSON.stringify({
      version: 1,
      updatedAt: Date.now(),
      entries: {
        'zh-CN|dirty1': '损坏残留 ACVTK0X 译文',
        'zh-CN|dirty2': '旧版占位 __ACV_TK_1__ 残留',
        'zh-CN|dirty3': '多条分隔符 [[ACVSEP]] 残留'
      }
    }),
    'utf8'
  );

  const tplSeedInput = 'Inspect src/renderer/work-steps-translator.js for anchor safety';
  const seedRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [tplSeedInput], targetLang: 'zh-CN' },
    {
      cacheFilePath: cachePath,
      diskFlushDebounceMs: 5,
      transportFn: async ({ maskedTexts }) => ({
        ok: true,
        translations: maskedTexts.map((m) => `为锚点安全性检查 ${m.match(/ACVTK\d+X/g)?.[0] || ''}`)
      })
    }
  );
  assert.equal(seedRes.ok, true);
  assert.equal(seedRes.translations[tplSeedInput], '为锚点安全性检查 src/renderer/work-steps-translator.js');

  await sleep(30);
  const persisted = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  assert.equal(persisted.version, 2);
  assert.equal(Object.values(persisted.entries).some((v) => /ACVTK|__ACV_TK_|\[\[ACVSEP\]\]/.test(v)), false);
  assert.equal(Object.keys(persisted.templates || {}).length, 1);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().templateSize, 0);

  let networkCalledAfterReload = 0;
  const siblingTplInput = 'Inspect lib/meter-step-translator.js for anchor safety';
  const reloadHitRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [siblingTplInput], targetLang: 'zh-CN' },
    {
      cacheFilePath: cachePath,
      transportFn: async () => {
        networkCalledAfterReload += 1;
        return { ok: false, error: 'must_hit_persisted_template_cache' };
      }
    }
  );
  assert.equal(reloadHitRes.ok, true);
  assert.equal(reloadHitRes.source, 'cache');
  assert.equal(networkCalledAfterReload, 0);
  assert.equal(reloadHitRes.translations[siblingTplInput], '为锚点安全性检查 lib/meter-step-translator.js');
});

test('W41-07 (#563): 思考自然段短行内 <code> 协同掩码整句单次翻译、DOM 节点引用零改动、倒装语序与零 XSS 还原', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  const h = createDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');

    const pSameOrder = h.doc.createElement('p');
    const leadNode = h.doc.createTextNode('Checking ');
    const code1 = h.doc.createElement('code');
    code1.appendChild(h.doc.createTextNode('fetchJsonWithProxy'));
    const midNode = h.doc.createTextNode(' in ');
    const code2 = h.doc.createElement('code');
    code2.appendChild(h.doc.createTextNode('<img src=x onerror=alert(1)>'));
    const tailNode = h.doc.createTextNode(' to verify timeout handling.');
    pSameOrder.appendChild(leadNode);
    pSameOrder.appendChild(code1);
    pSameOrder.appendChild(midNode);
    pSameOrder.appendChild(code2);
    pSameOrder.appendChild(tailNode);

    const pReordered = h.doc.createElement('p');
    const rLead = h.doc.createTextNode('Reading ');
    const rCodeA = h.doc.createElement('code');
    rCodeA.appendChild(h.doc.createTextNode('proxyConfig'));
    const rMid = h.doc.createTextNode(' from ');
    const rCodeB = h.doc.createElement('code');
    rCodeB.appendChild(h.doc.createTextNode('modules.json'));
    const rTail = h.doc.createTextNode(' safely.');
    pReordered.appendChild(rLead);
    pReordered.appendChild(rCodeA);
    pReordered.appendChild(rMid);
    pReordered.appendChild(rCodeB);
    pReordered.appendChild(rTail);

    thoughtBody.appendChild(pSameOrder);
    thoughtBody.appendChild(pReordered);
    scope.appendChild(thoughtBody);
    h.body.appendChild(scope);

    const upstreamBatches = [];
    const mockAtFetch = async (_urlStr, init = {}) => {
      const qList = parseRepeatedFormQuery(init.body);
      upstreamBatches.push(qList.slice());
      const out = qList.map((q) => {
        const anchors = q.match(/ACVTK\d+X/g) || [];
        if (q.startsWith('Checking ')) {
          return `正在检查 ${anchors[0]}（位于 ${anchors[1]} 内）以验证超时处理。`;
        }
        if (q.startsWith('Reading ')) {
          return `安全地从 ${anchors[1]} 读取 ${anchors[0]}。`;
        }
        return `译:${q}`;
      });
      return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify(out); }
      };
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      translateBatch: (payload) => stepTranslator.translateWorkStepsBatchAsync(payload, {
        fetch: mockAtFetch,
        disableDiskCache: true
      })
    });

    ctrl.start();
    await sleep(40);

    assert.equal(upstreamBatches.length, 1);
    assert.equal(upstreamBatches[0].length, 2);

    assert.equal(code1.parentNode, pSameOrder);
    assert.equal(code2.parentNode, pSameOrder);
    assert.equal(code1.textContent, 'fetchJsonWithProxy');
    assert.equal(code2.textContent, '<img src=x onerror=alert(1)>');
    assert.equal(pSameOrder.querySelector('img'), null);
    assert.equal(
      pSameOrder.textContent,
      '正在检查 fetchJsonWithProxy（位于 <img src=x onerror=alert(1)> 内）以验证超时处理。'
    );

    assert.equal(rCodeA.parentNode, pReordered);
    assert.equal(rCodeB.parentNode, pReordered);
    assert.equal(rCodeA.textContent, 'proxyConfig');
    assert.equal(rCodeB.textContent, 'modules.json');
    assert.equal(pReordered.textContent, '安全地从 modules.json 读取 proxyConfig。');

    ctrl.setEnabled(false);
    assert.equal(
      pSameOrder.textContent,
      'Checking fetchJsonWithProxy in <img src=x onerror=alert(1)> to verify timeout handling.'
    );
    assert.equal(
      pReordered.textContent,
      'Reading proxyConfig from modules.json safely.'
    );
    assert.deepEqual(pReordered.children, [rCodeA, rCodeB]);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

test('W41-08 (#563): UL/DETAILS 直属思考文本流式防抖不坠入逐词裸入队，hop<4 包裹按钮与 Reasoning/Planning/Thought 活跃标题识别', async () => {
  const h = createDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const convView = h.doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    h.body.appendChild(convView);

    const card = h.doc.createElement('div');
    card.setAttribute('class', 'thought-turn-group');

    const wrappedHeader = h.doc.createElement('div');
    wrappedHeader.setAttribute('class', 'trigger-outer');
    const innerHeaderBtn = h.doc.createElement('button');
    const headerText = h.doc.createTextNode('Reasoning...');
    innerHeaderBtn.appendChild(headerText);
    wrappedHeader.appendChild(innerHeaderBtn);

    const auxSlot1 = h.doc.createElement('div');
    auxSlot1.setAttribute('class', 'aux-badge');
    const auxSlot2 = h.doc.createElement('div');
    auxSlot2.setAttribute('class', 'aux-divider');

    const bodyWrap = h.doc.createElement('div');
    bodyWrap.setAttribute('class', 'markdown-body');
    const ulEl = h.doc.createElement('ul');
    const directUlText = h.doc.createTextNode('Inspecting direct list stream');
    ulEl.appendChild(directUlText);
    bodyWrap.appendChild(ulEl);

    card.appendChild(wrappedHeader);
    card.appendChild(auxSlot1);
    card.appendChild(auxSlot2);
    card.appendChild(bodyWrap);
    convView.appendChild(card);

    const sentBatches = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 15,
      thoughtStreamQuietMs: 1200,
      translateBatch: async ({ texts }) => {
        sentBatches.push(texts.slice());
        const translations = {};
        for (const t of texts) translations[t] = `译:${t}`;
        return { ok: true, translations };
      }
    });

    ctrl.start();
    directUlText.nodeValue = 'Inspecting direct list stream tokens carefully';
    h.emitMutations([{ type: 'characterData', target: directUlText }]);

    await sleep(60);
    assert.equal(sentBatches.length, 0);
    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 1);

    headerText.nodeValue = 'Reasoned for 4s';
    h.emitMutations([{ type: 'characterData', target: headerText }]);

    await sleep(40);
    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);
    assert.equal(sentBatches.length, 1);
    assert.equal(directUlText.nodeValue, '译:Inspecting direct list stream tokens carefully');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('W41-09 (#563): 连续流式长思考段落 MAX_THOUGHT_STREAM_WAIT_MS 上限防饥饿放行，以及 data-state="open" 展开即时重扫', async () => {
  assert.equal(workStepsMod.MAX_THOUGHT_STREAM_WAIT_MS, 2200);

  const h = createDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    let fakeClock = 50_000;
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(scope);

    const streamCard = h.doc.createElement('div');
    streamCard.setAttribute('data-testid', 'thinking-card');
    const streamBtn = h.doc.createElement('button');
    streamBtn.appendChild(h.doc.createTextNode('Planning...'));
    const streamBody = h.doc.createElement('div');
    streamBody.setAttribute('data-testid', 'thinking-content');
    const streamP = h.doc.createElement('p');
    streamBody.appendChild(streamP);
    streamCard.appendChild(streamBtn);
    streamCard.appendChild(streamBody);
    scope.appendChild(streamCard);

    const collapsedWrap = h.doc.createElement('div');
    collapsedWrap.setAttribute('class', 'radix-collapsible');
    const radixTrigger = h.doc.createElement('button');
    radixTrigger.setAttribute('data-testid', 'thinking-collapsible-trigger');
    radixTrigger.setAttribute('data-state', 'closed');
    radixTrigger.appendChild(h.doc.createTextNode('Thought for 7s'));
    const preMountedBody = h.doc.createElement('div');
    preMountedBody.setAttribute('class', 'markdown-body');
    const preMountedP = h.doc.createElement('p');
    preMountedP.appendChild(h.doc.createTextNode('Pre-mounted collapsed thought body waits for data-state open.'));
    preMountedBody.appendChild(preMountedP);
    collapsedWrap.appendChild(radixTrigger);
    collapsedWrap.appendChild(preMountedBody);
    scope.appendChild(collapsedWrap);

    const batchLog = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      thoughtStreamQuietMs: 600,
      maxThoughtStreamWaitMs: 120,
      now: () => fakeClock,
      translateBatch: async ({ texts }) => {
        batchLog.push(texts.slice());
        const translations = {};
        for (const t of texts) translations[t] = `渐进译:${t}`;
        return { ok: true, translations };
      }
    });

    ctrl.start();
    assert.equal(h.observedOptions[0].attributeFilter.includes('data-state'), true);
    await sleep(30);
    assert.equal(
      preMountedP.textContent,
      'Pre-mounted collapsed thought body waits for data-state open.'
    );

    const words = ['Continuous ', 'long ', 'streaming ', 'thought ', 'paragraph ', 'never ', 'starves.'];
    for (let i = 0; i < words.length; i++) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(words[i]));
      streamP.appendChild(sp);
      fakeClock += 30;
      h.emitMutations([{ type: 'childList', target: streamP, addedNodes: [sp] }]);
    }

    await sleep(30);
    assert.ok(batchLog.length >= 1);
    assert.equal(streamP.textContent.startsWith('渐进译:'), true);

    radixTrigger.setAttribute('data-state', 'open');
    h.emitMutations([{ type: 'attributes', target: radixTrigger, attributeName: 'data-state' }]);
    await sleep(70);
    assert.equal(
      preMountedP.textContent,
      '渐进译:Pre-mounted collapsed thought body waits for data-state open.'
    );

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('W41-10 (#563): flushMicroBatch 失败退避重扫最多重试 2 次并支持隐藏/dispose 清理，makeTranslationCacheKey 折叠多空白与后端对齐', async () => {
  assert.deepEqual(workStepsMod.DEFAULT_UNRESOLVED_RETRY_DELAYS_MS, [1800, 4000]);

  const h = createDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');
    const pRetry = h.doc.createElement('p');
    pRetry.appendChild(h.doc.createTextNode('Retry   transient\nproxy failure   automatically.'));
    thoughtBody.appendChild(pRetry);
    scope.appendChild(thoughtBody);
    h.body.appendChild(scope);

    let callAttempts = 0;
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      unresolvedRetryDelaysMs: [25, 45],
      translateBatch: async ({ texts }) => {
        callAttempts += 1;
        if (callAttempts < 3) {
          return { ok: false, source: 'unavailable', translations: {} };
        }
        const translations = {};
        for (const t of texts) translations[t] = '自动重试瞬时代理失败成功。';
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(18);
    assert.equal(callAttempts, 1);
    assert.equal(ctrl.getStats().unresolvedRetryScheduled, true);

    await sleep(220);
    assert.equal(callAttempts, 3);
    assert.equal(pRetry.textContent, '自动重试瞬时代理失败成功。');
    assert.equal(ctrl.getStats().unresolvedRetryScheduled, false);

    const pSameNorm = h.doc.createElement('p');
    pSameNorm.appendChild(h.doc.createTextNode('Retry transient proxy failure automatically.'));
    thoughtBody.appendChild(pSameNorm);
    ctrl.scanNow(pSameNorm);
    await sleep(25);
    assert.equal(callAttempts, 3);
    assert.equal(pSameNorm.textContent, '自动重试瞬时代理失败成功。');

    const pCap = h.doc.createElement('p');
    pCap.appendChild(h.doc.createTextNode('Permanent outage sentence stops after two retries.'));
    thoughtBody.appendChild(pCap);
    let permanentAttempts = 0;
    const ctrlCap = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      unresolvedRetryDelaysMs: [20, 35],
      translateBatch: async () => {
        permanentAttempts += 1;
        throw new Error('upstream_offline');
      }
    });
    ctrl.dispose();
    ctrlCap.start();
    await sleep(260);
    assert.equal(permanentAttempts, 3);
    assert.equal(ctrlCap.getStats().unresolvedRetryScheduled, false);

    const pDisposeCheck = h.doc.createElement('p');
    pDisposeCheck.appendChild(h.doc.createTextNode('Dispose cancels pending retry timer cleanly.'));
    thoughtBody.appendChild(pDisposeCheck);
    ctrlCap.scanNow(pDisposeCheck);
    await sleep(15);
    assert.equal(ctrlCap.getStats().unresolvedRetryScheduled, true);
    ctrlCap.dispose();
    assert.equal(ctrlCap.getStats().unresolvedRetryScheduled, false);
  } finally {
    global.MutationObserver = prevMO;
  }
});
