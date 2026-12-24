'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const {
  COMMUNITY_REPO_OWNER,
  COMMUNITY_REPO_NAME,
  COMMUNITY_HUB_THREADS_CACHE_FILENAME,
  clearCommunityLoungeFeedCache,
  clearCanonicalRepoApiCache,
  resolveRepoApiBase,
  parseGithubRateLimitHeaders,
  classifyGithubErrorCategory,
  requestGithubJsonAsync,
  fetchCommunityLoungeFeed,
  readHubThreadsDiskSnapshot
} = require('../lib/meter-community-submit');

const {
  clearStarBadgeRequestCaches,
  fetchRepoStarCountAsync,
  getStarBadgeStatusAsync,
  requestJsonGet
} = require('../lib/meter-star-badge');

const CommunityLounge = require('../src/renderer/community-lounge');

function startLocalStubServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => server.close(() => res()))
      });
    });
  });
}

function makeFakeIssue(num, extra = {}) {
  const nowIso = extra.updated_at || '2026-12-24T00:00:00Z';
  return {
    id: 10000 + num,
    number: num,
    state: extra.state || 'open',
    title: extra.title !== undefined ? extra.title : `Topic #${num}`,
    body: extra.body !== undefined ? extra.body : `Body for #${num}`,
    user: { login: extra.author || 'elvisc06', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
    author_association: 'OWNER',
    labels: extra.labels || [],
    comments: extra.comments ?? 1,
    reactions: { total_count: 2, '+1': 2 },
    created_at: extra.created_at || '2026-12-23T00:00:00Z',
    updated_at: nowIso,
    html_url: extra.html_url || `https://github.com/elvisc06/antigravity-context-viewer/${extra.pull_request ? 'pull' : 'issues'}/${num}`,
    ...(extra.pull_request ? { pull_request: { url: `https://api.github.com/repositories/1079825753/pulls/${num}` } } : {})
  };
}

function makeFakeComment(id, threadNum, body = 'hello world') {
  return {
    id,
    body,
    user: { login: 'dev-user', avatar_url: 'https://avatars.githubusercontent.com/u/2?v=4' },
    author_association: 'NONE',
    created_at: '2026-12-24T00:01:00Z',
    html_url: `https://github.com/elvisc06/antigravity-context-viewer/issues/${threadNum}#issuecomment-${id}`,
    issue_url: `https://api.github.com/repositories/1079825753/issues/${threadNum}`,
    reactions: { total_count: 1, '+1': 1 }
  };
}

function createMiniDom() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncToEl() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._syncToEl(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToEl(); }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) this._set.delete(c);
        else this._set.add(c);
      } else if (force) this._set.add(c);
      else this._set.delete(c);
      this._syncToEl();
      return this._set.has(c);
    }
    contains(c) { return this._set.has(c); }
  }

  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this._className = '';
      this.classList = new MiniClassList(this);
      this._textContent = '';
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
        removeProperty(k) { this._props.delete(k); delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.placeholder = '';
      this.scrollTop = 0;
      this.scrollHeight = 400;
      this.clientHeight = 400;
      this.isConnected = true;
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromString(this._className);
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v == null ? '' : v);
    }
    setAttribute(k, v) { this.attributes.set(String(k), String(v)); }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const list = child.children.slice();
        child.children = [];
        list.forEach((c) => this.appendChild(c));
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      const idx = this.children.indexOf(ref);
      if (idx < 0) return this.appendChild(child);
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children.forEach((c) => { c.parentElement = null; });
      this.children = [];
      this._textContent = '';
      nodes.forEach((n) => this.appendChild(n));
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(node) {
      if (node === this) return true;
      return this.children.some((c) => c.contains(node));
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const fns = this.listeners.get(ev.type);
      if (fns) {
        for (const fn of Array.from(fns)) fn(ev);
      }
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, preventDefault() { }, stopPropagation() { } });
    }
    focus() { }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
    }
    _matchesSimple(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(s);
      if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
      const attrHas = /^\[([^\]]+)\]$/.exec(s);
      if (attrHas) return this.getAttribute(attrHas[1]) !== null;
      const tagAttr = /^([a-z0-9_-]+)\[([^=\]]+)="([^"]*)"\]$/i.exec(s);
      if (tagAttr) return this.tagName === tagAttr[1].toUpperCase() && this.getAttribute(tagAttr[2]) === tagAttr[3];
      return this.tagName === s.toUpperCase();
    }
    _matches(selector) {
      return String(selector || '').split(',').some((part) => this._matchesSimple(part));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.nodeType !== 1) continue;
          if (child._matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur._matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  class MiniTextNode {
    constructor(text) {
      this.nodeType = 3;
      this.textContent = String(text == null ? '' : text);
      this.parentElement = null;
      this.children = [];
    }
    contains(node) { return node === this; }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
  }

  class MiniFragment {
    constructor() {
      this.nodeType = 11;
      this.children = [];
    }
    appendChild(c) {
      this.children.push(c);
      return c;
    }
  }

  const documentElement = new MiniElement('html');
  const head = new MiniElement('head');
  const body = new MiniElement('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const docListeners = new Map();
  const doc = {
    documentElement,
    head,
    body,
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    createTextNode: (text) => new MiniTextNode(text),
    createDocumentFragment: () => new MiniFragment(),
    getElementById: (id) => documentElement.querySelector(`#${id}`),
    querySelector: (sel) => documentElement.querySelector(sel),
    querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => { docListeners.get(t)?.delete(fn); }
  };

  const winListeners = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => { winListeners.get(t)?.delete(fn); },
    getComputedStyle: () => ({ backgroundColor: 'rgb(20, 22, 26)', color: 'rgb(240, 240, 240)' })
  };

  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  return { doc, win, storage };
}

test('1. 301 Location 自动跟随、canonical 前缀缓存、POST 307 保留与跨域防 Authorization 泄露', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCanonicalRepoApiCache();
  clearStarBadgeRequestCaches();

  const requests = [];
  const resetEpoch = Math.floor(Date.now() / 1000) + 1800;
  const stub = await startLocalStubServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    let rawBody = '';
    req.on('data', (c) => { rawBody += c; });
    req.on('end', () => {
      requests.push({
        method: req.method,
        path: parsed.pathname,
        search: parsed.search,
        headers: { ...req.headers },
        body: rawBody
      });

      const rlHeaders = {
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '58',
        'X-RateLimit-Reset': String(resetEpoch)
      };

      const legacyPrefix = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
      if (parsed.pathname.startsWith(legacyPrefix)) {
        const tail = parsed.pathname.slice(legacyPrefix.length);
        const target = `http://127.0.0.1:${stub.port}/repositories/1079825753${tail}${parsed.search}`;
        if (req.method === 'POST') {
          res.writeHead(307, { ...rlHeaders, Location: target, 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Moved', url: target }));
          return;
        }
        res.writeHead(301, { ...rlHeaders, Location: target, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Moved Permanently', url: target }));
        return;
      }

      if (parsed.pathname === '/cross-origin-trap') {
        res.writeHead(302, { Location: 'https://evil.example.com/steal-token' });
        res.end();
        return;
      }

      if (parsed.pathname === '/repositories/1079825753') {
        const etag = 'W/"repo-stars-4567"';
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ...rlHeaders, ETag: etag });
          res.end();
          return;
        }
        res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: etag });
        res.end(JSON.stringify({
          id: 1079825753,
          full_name: 'elvisc06/antigravity-context-viewer',
          stargazers_count: 4567
        }));
        return;
      }

      if (parsed.pathname === '/repositories/1079825753/issues' && req.method === 'GET') {
        res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: 'W/"issues-v1"' });
        res.end(JSON.stringify([
          makeFakeIssue(161, { title: '综合讨论大厅' }),
          makeFakeIssue(201, { title: 'feat: PR demo', pull_request: true })
        ]));
        return;
      }

      if (parsed.pathname === '/repositories/1079825753/pulls' && req.method === 'GET') {
        res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: 'W/"pulls-v1"' });
        res.end(JSON.stringify([
          { number: 201, draft: false, merged_at: null, head: { label: 'dev:feat' }, base: { ref: 'main' } }
        ]));
        return;
      }

      if (parsed.pathname === '/repositories/1079825753/issues/comments' && req.method === 'GET') {
        res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: 'W/"recent-v1"' });
        res.end(JSON.stringify([makeFakeComment(9001, 161, 'hello 301')]));
        return;
      }

      if (parsed.pathname === '/repositories/1079825753/issues' && req.method === 'POST') {
        const parsedBody = JSON.parse(rawBody || '{}');
        res.writeHead(201, { ...rlHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, echoedTitle: parsedBody.title }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });
  t.after(async () => {
    clearCommunityLoungeFeedCache();
    clearCanonicalRepoApiCache();
    clearStarBadgeRequestCaches();
    await stub.close();
  });

  const idxRes = await fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { apiBaseUrl: stub.baseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true }
  );
  assert.equal(idxRes.ok, true, '301 重定向必须自动跟随成功');
  assert.equal(idxRes.threads.length, 2);
  assert.equal(idxRes.rateLimit.limit, 60);
  assert.equal(idxRes.rateLimit.remaining, 58);
  assert.equal(idxRes.rateLimit.resetEpochSec, resetEpoch);
  assert.ok(resolveRepoApiBase(stub.baseUrl).endsWith('/repositories/1079825753'), '必须缓存 canonical repository API 前缀');

  const beforeCount = requests.length;
  const idxRes2 = await fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { apiBaseUrl: stub.baseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true }
  );
  assert.equal(idxRes2.ok, true);
  const newReqs = requests.slice(beforeCount);
  assert.ok(newReqs.length >= 1);
  assert.equal(
    newReqs.some((r) => r.path.startsWith(`/repos/${COMMUNITY_REPO_OWNER}`)),
    false,
    '缓存 canonical 前缀后不得再次向旧路径发 301 请求'
  );

  clearCanonicalRepoApiCache();
  const post307 = await requestGithubJsonAsync({
    url: `${stub.baseUrl}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues`,
    method: 'POST',
    headers: { Authorization: 'Bearer ghp_test_token_123456' },
    bodyObj: { title: 'Preserve POST body on 307' }
  });
  assert.equal(post307.ok, true);
  assert.equal(post307.status, 201);
  assert.equal(post307.redirected, true);
  assert.equal(post307.data.echoedTitle, 'Preserve POST body on 307');

  const blockedRes = await requestGithubJsonAsync({
    url: `${stub.baseUrl}/cross-origin-trap`,
    method: 'GET',
    headers: { Authorization: 'Bearer ghp_secret_never_leak' }
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.error, 'redirect_host_blocked');

  const star1 = await fetchRepoStarCountAsync({ apiBaseUrl: stub.baseUrl, useProxy: false });
  assert.equal(star1.ok, true);
  assert.equal(star1.stars, 4567);
  assert.equal(star1.redirected, true);
  assert.equal(star1.etag, 'W/"repo-stars-4567"');

  const starReqBefore = requests.length;
  const star2 = await fetchRepoStarCountAsync({ apiBaseUrl: stub.baseUrl, useProxy: false });
  assert.equal(star2.ok, true);
  assert.equal(star2.notModified, true);
  assert.equal(star2.status, 304);
  assert.equal(star2.stars, 4567);
  const star2Reqs = requests.slice(starReqBefore);
  assert.equal(star2Reqs.length, 1, '已缓存 canonical 前缀且命中 304 应只发 1 次条件请求');
  assert.equal(star2Reqs[0].path, '/repositories/1079825753');
  assert.equal(star2Reqs[0].headers['if-none-match'], 'W/"repo-stars-4567"');

  const starBlocked = await requestJsonGet(`${stub.baseUrl}/cross-origin-trap`, { useProxy: false });
  assert.equal(starBlocked.ok, false);
  assert.equal(starBlocked.error, 'redirect_host_blocked');
});

test('2. ETag If-None-Match -> HTTP 304 零配额命中缓存（requestGithubJsonAsync / index / thread）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCanonicalRepoApiCache();

  let issues304Hits = 0;
  let thread304Hits = 0;
  const stub = await startLocalStubServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const rlHeaders = { 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '55', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 1200) };

    if (parsed.pathname.endsWith('/issues/161')) {
      const etag = 'W/"issue-161-stable"';
      if (req.headers['if-none-match'] === etag) {
        thread304Hits += 1;
        res.writeHead(304, { ...rlHeaders, ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(makeFakeIssue(161, { title: '综合讨论大厅', comments: 1 })));
      return;
    }

    if (parsed.pathname.endsWith('/issues/161/comments')) {
      res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: 'W/"comments-161-v1"' });
      res.end(JSON.stringify([makeFakeComment(5001, 161, 'First floor')]));
      return;
    }

    if (parsed.pathname.endsWith('/issues')) {
      const isInc = parsed.searchParams.has('since');
      const etag = isInc ? 'W/"inc-issues-etag-1"' : 'W/"full-issues-etag-1"';
      if (req.headers['if-none-match'] === etag) {
        issues304Hits += 1;
        res.writeHead(304, { ...rlHeaders, ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeIssue(161, { title: '综合讨论大厅' })]));
      return;
    }

    if (parsed.pathname.endsWith('/pulls')) {
      const etag = 'W/"pulls-etag-1"';
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...rlHeaders, ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([]));
      return;
    }

    if (parsed.pathname.endsWith('/issues/comments')) {
      const etag = 'W/"recent-etag-1"';
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...rlHeaders, ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { ...rlHeaders, 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify([makeFakeComment(5001, 161, 'First floor')]));
      return;
    }

    res.writeHead(404);
    res.end();
  });
  t.after(async () => {
    clearCommunityLoungeFeedCache();
    await stub.close();
  });

  const raw304 = await requestGithubJsonAsync({
    url: `${stub.baseUrl}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/161`,
    headers: { 'If-None-Match': 'W/"issue-161-stable"' }
  });
  assert.equal(raw304.ok, true);
  assert.equal(raw304.notModified, true);
  assert.equal(raw304.status, 304);
  assert.equal(raw304.etag, 'W/"issue-161-stable"');
  assert.equal(raw304.rateLimit.remaining, 55);

  const baseOpts = { apiBaseUrl: stub.baseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true };
  const r1 = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 1_000_000 });
  assert.equal(r1.ok, true);
  const r2 = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 1_030_000 });
  assert.equal(r2.ok, true);
  assert.equal(r2.syncMode, 'incremental');
  const r3 = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 1_060_000 });
  assert.equal(r3.ok, true);
  assert.equal(r3.notModified, true);
  assert.equal(r3.status, 304);
  assert.equal(r3.threads.length, 1);
  assert.ok(issues304Hits >= 1, '增量同步必须携带 If-None-Match 并命中 304');

  const t1 = await fetchCommunityLoungeFeed({ mode: 'thread', number: 161 }, { ...baseOpts, nowMs: 1_000_000 });
  assert.equal(t1.ok, true);
  assert.equal(t1.comments.length, 1);
  const t2 = await fetchCommunityLoungeFeed({ mode: 'thread', number: 161 }, { ...baseOpts, nowMs: 1_020_000 });
  assert.equal(t2.ok, true);
  assert.equal(t2.notModified, true);
  assert.equal(t2.status, 304);
  assert.equal(t2.comments.length, 1);
  assert.ok(thread304Hits >= 2);
});

test('3. 403 Rate Limit 识别 rate_limited + 倒计时元数据 + 重启后返回磁盘持久化缓存绝不清零', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCanonicalRepoApiCache();
  clearStarBadgeRequestCaches();

  const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-rsi-rl-cache-'));
  t.after(() => fs.rmSync(tmpStateDir, { recursive: true, force: true }));

  let mode = 'ok';
  const resetEpoch = Math.floor(Date.now() / 1000) + 900;
  const stub = await startLocalStubServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    if (mode === 'rate_limited') {
      res.writeHead(403, {
        'Content-Type': 'application/json',
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(resetEpoch)
      });
      res.end(JSON.stringify({ message: 'API rate limit exceeded for 1.2.3.4' }));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '40' });
      res.end(JSON.stringify([
        makeFakeIssue(161, { title: '综合讨论大厅', comments: 5 }),
        makeFakeIssue(305, { title: 'Bug report', comments: 2 }),
        makeFakeIssue(306, { title: 'PR fix', pull_request: true, comments: 1 })
      ]));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ number: 306, draft: false, merged_at: null, head: { label: 'u:fix' }, base: { ref: 'main' } }]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(777, 161, 'cached comment')]));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  t.after(async () => {
    clearCommunityLoungeFeedCache();
    clearStarBadgeRequestCaches();
    await stub.close();
  });

  const opts = {
    apiBaseUrl: stub.baseUrl,
    stateDir: tmpStateDir,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true
  };

  const first = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...opts, nowMs: 1_700_000_000_000 });
  assert.equal(first.ok, true);
  assert.equal(first.threads.length, 3);
  const cacheFile = path.join(tmpStateDir, COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  assert.ok(fs.existsSync(cacheFile), '磁盘缓存文件必须落盘');
  assert.equal(readHubThreadsDiskSnapshot(cacheFile).threadsMap.size, 3);

  clearCommunityLoungeFeedCache();
  mode = 'rate_limited';

  const rlRes = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...opts, nowMs: 1_700_000_060_000 });
  assert.equal(rlRes.ok, false);
  assert.equal(rlRes.errorCategory, 'rate_limited');
  assert.equal(rlRes.rateLimit.limit, 60);
  assert.equal(rlRes.rateLimit.remaining, 0);
  assert.equal(rlRes.rateLimit.resetEpochSec, resetEpoch);
  assert.ok(rlRes.rateLimit.resetAtIso);
  assert.equal(rlRes.cachedFallback, true, '限流失败必须附带磁盘缓存兜底标志');
  assert.equal(rlRes.cachedAtMs, 1_700_000_000_000);
  assert.equal(rlRes.threads.length, 3, '限流兜底必须返回上次成功的全部话题绝不归零');
  assert.equal(rlRes.stats.openIssuesCount, 2);
  assert.equal(rlRes.stats.openPrsCount, 1);
  assert.equal(rlRes.loungeIssue?.number, 161);

  const rlThread = await fetchCommunityLoungeFeed({ mode: 'thread', number: 305 }, { ...opts, nowMs: 1_700_000_061_000 });
  assert.equal(rlThread.ok, false);
  assert.equal(rlThread.errorCategory, 'rate_limited');
  assert.equal(rlThread.cachedFallback, true);
  assert.equal(rlThread.thread?.number, 305);

  const starStatus = await getStarBadgeStatusAsync({
    apiBaseUrl: stub.baseUrl,
    useProxy: false,
    skipGhDetect: true,
    force: true,
    readStarBadge: () => ({ cachedStars: 3888, cachedAt: 1000 })
  });
  assert.equal(starStatus.ok, true);
  assert.equal(starStatus.degraded, true);
  assert.equal(starStatus.rateLimited, true);
  assert.equal(starStatus.errorCategory, 'rate_limited');
  assert.equal(starStatus.totalStars, 3888);
});

test('4. 401 识别 auth_expired 并自动剥离过期 Token 无感降级匿名只读（index & thread）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCanonicalRepoApiCache();

  const authHeadersSeen = [];
  const stub = await startLocalStubServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    authHeadersSeen.push({ path: parsed.pathname, auth: req.headers.authorization || '' });

    if (req.headers.authorization) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }

    if (parsed.pathname.endsWith('/issues/161')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeFakeIssue(161, { title: '综合讨论大厅', comments: 1 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues/161/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(8101, 161, 'Anonymous readable comment')]));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeIssue(161, { title: '综合讨论大厅' })]));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(8101, 161, 'Anonymous readable comment')]));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  t.after(async () => {
    clearCommunityLoungeFeedCache();
    await stub.close();
  });

  const raw401 = await requestGithubJsonAsync({
    url: `${stub.baseUrl}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues`,
    headers: { Authorization: 'Bearer ghp_expired_1234567890' }
  });
  assert.equal(raw401.ok, false);
  assert.equal(raw401.status, 401);
  assert.equal(raw401.errorCategory, 'auth_expired');

  const idxRes = await fetchCommunityLoungeFeed(
    { mode: 'index', githubToken: 'ghp_expired_1234567890' },
    { apiBaseUrl: stub.baseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true }
  );
  assert.equal(idxRes.ok, true, '过期 token 401 时读接口必须无感回退匿名只读成功');
  assert.equal(idxRes.authExpired, true);
  assert.equal(idxRes.degradedToAnonymous, true);
  assert.equal(idxRes.errorCategory, 'auth_expired');
  assert.equal(idxRes.authReady, false);
  assert.equal(idxRes.threads.length, 1);

  const thRes = await fetchCommunityLoungeFeed(
    { mode: 'thread', number: 161, githubToken: 'ghp_expired_1234567890' },
    { apiBaseUrl: stub.baseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true }
  );
  assert.equal(thRes.ok, true);
  assert.equal(thRes.authExpired, true);
  assert.equal(thRes.degradedToAnonymous, true);
  assert.equal(thRes.errorCategory, 'auth_expired');
  assert.equal(thRes.comments.length, 1);
  assert.ok(authHeadersSeen.some((x) => x.auth === ''), '必须发起剥离 Authorization 的匿名重试请求');
});

test('5. 网络断开 (ECONNREFUSED) 与 502 网关异常识别 network_offline 且正确附带缓存兜底', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCanonicalRepoApiCache();

  const deadStub = await startLocalStubServer((_req, res) => { res.end(); });
  const deadBaseUrl = deadStub.baseUrl;
  await deadStub.close();

  const offlineRes = await fetchCommunityLoungeFeed(
    { mode: 'index' },
    { apiBaseUrl: deadBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true, disableDiskCache: true, timeoutMs: 1500 }
  );
  assert.equal(offlineRes.ok, false);
  assert.equal(offlineRes.errorCategory, 'network_offline');
  assert.equal(offlineRes.cachedFallback, false);

  const err502Stub = await startLocalStubServer((_req, res) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Bad Gateway' }));
  });
  t.after(async () => { await err502Stub.close(); });

  const gwRes = await requestGithubJsonAsync({ url: `${err502Stub.baseUrl}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues` });
  assert.equal(gwRes.ok, false);
  assert.equal(gwRes.status, 502);
  assert.equal(gwRes.errorCategory, 'network_offline');
  assert.equal(classifyGithubErrorCategory({ ok: false, status: 503, headers: {} }), 'network_offline');
  assert.equal(parseGithubRateLimitHeaders({ 'Retry-After': '120' }, 1_000_000).retryAfterSec, 120);
});

test('6. 前端三态提示、倒计时格式化、指数退避、缓存零清零、消灭幽灵 #161 与回帖占位符零重复拼接', async (t) => {
  const phEmpty = CommunityLounge.formatComposerPlaceholder(161, '');
  const phSame = CommunityLounge.formatComposerPlaceholder(161, '#161');
  const phPrefix = CommunityLounge.formatComposerPlaceholder(161, 'Issue #161');
  const phReal = CommunityLounge.formatComposerPlaceholder(161, '综合讨论大厅');
  assert.equal(phEmpty, '直接双向回帖至 #161，回车发送...');
  assert.equal(phSame, '直接双向回帖至 #161，回车发送...');
  assert.equal(phPrefix, '直接双向回帖至 #161，回车发送...');
  assert.equal(phReal, '直接双向回帖至 #161（综合讨论大厅），回车发送...');
  assert.equal(phEmpty.includes('(#161)'), false);
  assert.equal(phSame.includes('(#161)'), false);
  assert.equal(phEmpty.includes(' ，'), false);

  assert.equal(CommunityLounge.formatCountdownMmSs(125), '02:05');
  assert.equal(CommunityLounge.formatCountdownMmSs(0), '00:00');
  const noJitter = () => 0.5;
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: null, retryAttempt: 0, randomFn: noJitter }), 30000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 1, randomFn: noJitter }), 15000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 2, randomFn: noJitter }), 30000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 3, randomFn: noJitter }), 60000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 4, randomFn: noJitter }), 120000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 5, randomFn: noJitter }), 300000);
  assert.equal(CommunityLounge.computeAutoSyncBackoffDelayMs({ errorCategory: 'network_offline', retryAttempt: 9, randomFn: noJitter }), 300000);

  const rlDelay = CommunityLounge.computeAutoSyncBackoffDelayMs({
    errorCategory: 'rate_limited',
    rateLimit: { resetEpochSec: 2000 },
    retryAttempt: 1,
    nowMs: 1_900_000,
    randomFn: noJitter
  });
  assert.equal(rlDelay, 101500, '限流应等待至 resetEpochSec + 1.5s 缓冲而非 15s 狂刷');

  assert.equal(CommunityLounge.SAFE_URL_RE.test('https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'), true);
  assert.equal(CommunityLounge.SAFE_URL_RE.test('https://github.com/elvisc06/antigravity-context-viewer/issues/161'), true);

  {
    const { doc, win, storage } = createMiniDom();
    const ctrl = CommunityLounge.createCommunityLoungeController({
      document: doc,
      window: win,
      storage,
      lang: 'zh-CN',
      random: () => 0.5,
      fetchLoungeFeed: async () => ({
        ok: false,
        status: 0,
        reason: 'network_error',
        errorCategory: 'network_offline',
        message: 'connect ECONNREFUSED'
      })
    });
    t.after(() => ctrl.destroy());

    ctrl.openFullPage();
    await ctrl.syncHubIndex({ force: true });

    const pg = ctrl.getFullPageEl();
    assert.ok(pg, '全屏容器应已创建');
    const rightGuide = pg.querySelector('[data-testid="ag-cl-right-offline-guide"]');
    assert.ok(rightGuide, '纯首次冷启动断网时右栏必须显示统一离线引导卡');
    assert.equal(rightGuide.getAttribute('data-error-category'), 'network_offline');
    assert.equal(pg.querySelector('.ag-cl-op-card'), null, '严禁伪造绿色 Issue #161 Open 幽灵空壳');
    assert.equal(pg.textContent.includes('主楼暂无补充说明'), false, '冷启动断网严禁出现虚假主楼空壳文案');
    assert.equal(pg.textContent.includes('#161 (#161)'), false);
    const resBar = pg.querySelector('[data-testid="ag-cl-resilience-bar"]');
    assert.equal(resBar.hidden, false);
    assert.ok(resBar.textContent.includes('网络连接中断或本地代理未响应'));
  }

  {
    const { doc, win, storage } = createMiniDom();
    let mockPhase = 'ok';
    let currentResetEpoch = Math.floor(Date.now() / 1000) + 2;
    let autoReconnectTriggered = false;

    const ctrl = CommunityLounge.createCommunityLoungeController({
      document: doc,
      window: win,
      storage,
      lang: 'zh-CN',
      random: () => 0.5,
      fetchLoungeFeed: async (payload) => {
        if (payload.mode === 'thread') {
          return {
            ok: true,
            mode: 'thread',
            number: payload.number,
            thread: makeFakeIssue(payload.number, { title: '综合讨论大厅' }),
            comments: [makeFakeComment(3001, payload.number, 'Real reply')],
            totalComments: 1,
            syncedAt: Date.now()
          };
        }
        if (mockPhase === 'ok') {
          return {
            ok: true,
            mode: 'index',
            syncedAt: Date.now(),
            openIssuesCount: 1,
            openPrsCount: 1,
            threads: [
              makeFakeIssue(161, { title: '综合讨论大厅', comments: 1 }),
              makeFakeIssue(222, { title: 'PR 性能优化', pull_request: true, comments: 0 })
            ],
            recentComments: [makeFakeComment(3001, 161, 'Real reply')]
          };
        }
        if (mockPhase === 'rate_limited') {
          currentResetEpoch = Math.floor(Date.now() / 1000) + 2;
          mockPhase = 'recovered';
          return {
            ok: false,
            status: 403,
            reason: 'rate_limited_or_forbidden',
            errorCategory: 'rate_limited',
            rateLimit: {
              limit: 60,
              remaining: 0,
              resetEpochSec: currentResetEpoch,
              resetAtIso: new Date(currentResetEpoch * 1000).toISOString(),
              retryAfterSec: null
            },
            message: 'API rate limit exceeded'
          };
        }
        autoReconnectTriggered = true;
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          openIssuesCount: 1,
          openPrsCount: 1,
          threads: [
            makeFakeIssue(161, { title: '综合讨论大厅', comments: 1 }),
            makeFakeIssue(222, { title: 'PR 性能优化', pull_request: true, comments: 0 })
          ],
          recentComments: [makeFakeComment(3001, 161, 'Real reply')]
        };
      }
    });
    t.after(() => ctrl.destroy());

    ctrl.openFullPage();
    await ctrl.syncHubIndex({ force: true });
    assert.equal(ctrl.getState().threadsCount, 2);

    mockPhase = 'rate_limited';
    const rlSync = await ctrl.syncHubIndex({ force: true });
    assert.equal(rlSync.ok, false);
    assert.equal(ctrl.getState().threadsCount, 2, '限流时必须 100% 保留原有话题列表绝不清零');
    assert.equal(ctrl.getState().openIssuesCount, 1);
    assert.equal(ctrl.getState().openPrsCount, 1);
    assert.equal(ctrl.getState().cachedFallback, true);
    assert.equal(ctrl.getState().errorCategory, 'rate_limited');

    const pg = ctrl.getFullPageEl();
    const resBar = pg.querySelector('[data-testid="ag-cl-resilience-bar"]');
    const cachePill = pg.querySelector('[data-testid="ag-cl-resilience-cache-pill"]');
    assert.equal(resBar.hidden, false);
    assert.equal(resBar.getAttribute('data-error-category'), 'rate_limited');
    assert.ok(resBar.textContent.includes('GitHub 匿名/接口配额已达上限'));
    assert.ok(resBar.textContent.includes('5,000 次/小时'));
    assert.match(resBar.textContent, /\d{2}:\d{2}/, '限流横条必须显示 mm:ss 实时倒计时');
    assert.equal(cachePill.hidden, false);
    assert.match(cachePill.textContent, /缓存于 \d{2}:\d{2}/);

    await new Promise((r) => setTimeout(r, 2600));
    assert.equal(autoReconnectTriggered, true, '限流倒计时归零后必须自动触发平滑重连');
    assert.equal(ctrl.getState().errorCategory, null, '重连成功后必须清除限流告警态');
    assert.equal(resBar.hidden, true, '恢复在线后柔和横条应自动收起');
  }

  {
    const { doc, win, storage } = createMiniDom();
    const ctrl = CommunityLounge.createCommunityLoungeController({
      document: doc,
      window: win,
      storage,
      lang: 'zh-CN',
      fetchLoungeFeed: async () => ({
        ok: true,
        mode: 'index',
        authExpired: true,
        degradedToAnonymous: true,
        errorCategory: 'auth_expired',
        authReady: false,
        syncedAt: Date.now(),
        openIssuesCount: 1,
        openPrsCount: 0,
        threads: [makeFakeIssue(161, { title: '综合讨论大厅' })],
        recentComments: []
      })
    });
    t.after(() => ctrl.destroy());

    ctrl.openFullPage();
    await ctrl.syncHubIndex({ force: true });
    assert.equal(ctrl.getState().threadsCount, 1);
    assert.equal(ctrl.getState().authExpiredDegraded, true);
    const resBar = ctrl.getFullPageEl().querySelector('[data-testid="ag-cl-resilience-bar"]');
    assert.equal(resBar.hidden, false);
    assert.equal(resBar.getAttribute('data-error-category'), 'auth_expired');
    assert.ok(resBar.textContent.includes('GitHub 登录凭证已过期'));
    assert.ok(resBar.textContent.includes('已自动降级只读浏览'));
  }

  {
    const { doc, win, storage } = createMiniDom();
    const cachedTs = Date.now() - 180_000;
    const ctrl = CommunityLounge.createCommunityLoungeController({
      document: doc,
      window: win,
      storage,
      lang: 'zh-CN',
      fetchLoungeFeed: async (payload) => {
        if (payload.mode === 'thread') {
          return {
            ok: false,
            status: 0,
            errorCategory: 'network_offline',
            cachedFallback: true,
            cachedAtMs: cachedTs,
            thread: makeFakeIssue(161, { title: '综合讨论大厅' }),
            comments: []
          };
        }
        return {
          ok: false,
          status: 0,
          reason: 'network_error',
          errorCategory: 'network_offline',
          cachedFallback: true,
          cachedAtMs: cachedTs,
          openIssuesCount: 2,
          openPrsCount: 1,
          threads: [
            makeFakeIssue(161, { title: '综合讨论大厅' }),
            makeFakeIssue(300, { title: '离线缓存话题' }),
            makeFakeIssue(301, { title: '离线缓存 PR', pull_request: true })
          ],
          recentComments: [makeFakeComment(999, 161, 'disk cached comment')]
        };
      }
    });
    t.after(() => ctrl.destroy());

    ctrl.openFullPage();
    await ctrl.syncHubIndex({ force: true });
    assert.equal(ctrl.getState().threadsCount, 3, '冷启动断网必须立即水合后端磁盘缓存快照绝不清零');
    assert.equal(ctrl.getState().openIssuesCount, 2);
    assert.equal(ctrl.getState().openPrsCount, 1);
    assert.equal(ctrl.getState().cachedFallback, true);
    const pg = ctrl.getFullPageEl();
    const resBar = pg.querySelector('[data-testid="ag-cl-resilience-bar"]');
    const cachePill = pg.querySelector('[data-testid="ag-cl-resilience-cache-pill"]');
    assert.equal(resBar.hidden, false);
    assert.ok(resBar.textContent.includes('网络连接中断或本地代理未响应 · 正在展示本地缓存'));
    assert.equal(cachePill.hidden, false);
    assert.match(cachePill.textContent, /缓存于 \d{2}:\d{2}/);
  }
});
