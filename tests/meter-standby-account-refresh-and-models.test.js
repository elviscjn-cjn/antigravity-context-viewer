'use strict';

/**
 * 模块 B 专项单测：
 * 1. 开启「允许插件直接请求 Google 接口」（含别名字段）后，未登录备用账号走代理/直连 OAuth 刷新并提取真实 5H/7D 配额与实时可用模型家族标签
 * 2. 实时套餐可用模型核实（Ultra vs Pro 差异化真实可用模型、无快照待核实与完整模型清单 tooltip）
 * 3. 视觉对齐：零节日帽饰 SVG/DOM，PRO 徽标严格复用原版电光蓝紫渐变胶囊（与侧栏账号条 1:1 一致），布尔开关使用中性钴蓝令牌
 * 4. usage-billing-center.js 与 context-settings-ui.js 布尔开关原地零重建切换（根子节点/Canvas/账号行引用不变 + 短时乐观锁防竞态回弹）
 * 5. 批量/单行刷新完成后自动同步后端最新 overview，杜绝停留在旧快照或缺少 refresh_token 静默无反馈
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT, 'lib', 'meter-collector.js'));
const accountsMod = require(path.join(ROOT, 'lib', 'meter-accounts.js'));
const ctxUi = require(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'));

const createUsageBillingCenter = new Function(
  fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'usage-billing-center.js'), 'utf8') + '\n; return createUsageBillingCenter;'
)();

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockCredStore() {
  return {
    readActiveCredential: () => null,
    readWindowsSystemCredential: () => null,
    readMacKeychainCredential: () => null,
    readLinuxSecretCredential: () => null,
    writeActiveCredential: () => ({ ok: true })
  };
}

function buildMiniDom() {
  const listenersMap = new WeakMap();
  class MiniClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFromStr(s) {
      this._set = new Set(String(s || '').split(/\s+/).filter(Boolean));
    }
    _toStr() { return Array.from(this._set).join(' '); }
    add(...names) { for (const n of names) if (n) this._set.add(n); }
    remove(...names) { for (const n of names) this._set.delete(n); }
    contains(n) { return this._set.has(n); }
    toggle(n, force) {
      if (force === undefined) {
        if (this._set.has(n)) { this._set.delete(n); return false; }
        this._set.add(n); return true;
      }
      if (force) { this._set.add(n); return true; }
      this._set.delete(n); return false;
    }
  }
  class MiniEl {
    constructor(tag, ownerDoc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.dataset = {};
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { this._props.delete(k); delete this[k]; }
      };
      this.classList = new MiniClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.title = '';
      this.type = '';
      this._textContent = '';
      this._innerHTML = '';
      this.clientWidth = 640;
      this.clientHeight = 168;
      this.offsetWidth = 80;
      this.offsetLeft = 0;
    }
    get parentElement() { return this.parentNode; }
    get isConnected() { return Boolean(this.parentNode || this === this.ownerDocument.body || this._isRoot); }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', v); }
    get className() { return this.classList._toStr(); }
    set className(v) { this.classList._syncFromStr(v); this.attrs.set('class', this.classList._toStr()); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this.children.forEach(c => { c.parentNode = null; });
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.children.forEach(c => { c.parentNode = null; });
      this.children = [];
      this._textContent = '';
    }
    setAttribute(k, v) {
      const s = String(v);
      this.attrs.set(k, s);
      if (k === 'class') this.classList._syncFromStr(s);
      if (k === 'title') this.title = s;
      if (k === 'type') this.type = s;
      if (k === 'hidden') this.hidden = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = s;
      }
    }
    getAttribute(k) {
      if (k === 'class') return this.classList._toStr();
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'title') this.title = '';
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) { this.children.splice(idx, 1); child.parentNode = null; }
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    replaceChildren(...nodes) {
      this.children.forEach(c => { c.parentNode = null; });
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i > 0 ? this.parentNode.children[i - 1] : null;
    }
    focus() { this.ownerDocument.activeElement = this; }
    blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
    addEventListener(type, fn) {
      let map = listenersMap.get(this);
      if (!map) { map = new Map(); listenersMap.set(this, map); }
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = listenersMap.get(this)?.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const event = Object.assign({
        target: this,
        currentTarget: this,
        bubbles: true,
        preventDefault() {},
        stopPropagation() {},
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode; }
          return p;
        }
      }, ev);
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const arr = listenersMap.get(cur)?.get(event.type) || [];
        for (const fn of arr.slice()) fn.call(cur, event);
        if (!event.bubbles) break;
        cur = cur.parentNode;
      }
      return true;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
    matches(sel) {
      return sel.split(',').some(part => {
        const s = part.trim();
        if (!s) return false;
        if (s.startsWith('#')) return this.id === s.slice(1);
        const attrRe = /\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
        let m;
        while ((m = attrRe.exec(s)) !== null) {
          const k = m[1];
          const expected = m[2] ?? m[3] ?? m[4];
          if (expected === undefined) {
            if (!this.hasAttribute(k)) return false;
          } else {
            if (this.getAttribute(k) !== expected) return false;
          }
        }
        const withoutAttrs = s.replace(/\[[^\]]*\]/g, '');
        const tagMatch = withoutAttrs.match(/^[a-zA-Z0-9-]+/);
        if (tagMatch && this.tagName !== tagMatch[0].toUpperCase()) return false;
        const clsMatches = withoutAttrs.match(/\.[a-zA-Z0-9_-]+/g) || [];
        for (const c of clsMatches) if (!this.classList.contains(c.slice(1))) return false;
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) { return this.querySelector(`#${id}`); }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
    getContext() {
      return {
        clearRect() {}, fillRect() {}, strokeRect() {}, rect() {}, beginPath() {}, moveTo() {}, lineTo() {},
        roundRect() {}, clip() {}, save() {}, restore() {}, fill() {}, stroke() {}, fillText() {},
        setLineDash() {}, arc() {}
      };
    }
  }
  const doc = {
    activeElement: null,
    defaultView: {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: true }),
      getComputedStyle: () => ({ color: '#ececef', fontFamily: 'system-ui', backgroundColor: '#191919' }),
      getSelection: () => ({ toString: () => '' }),
      requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
      cancelAnimationFrame: (id) => clearTimeout(id)
    },
    createElement(tag) { return new MiniEl(tag, doc); },
    createElementNS(_ns, tag) { return new MiniEl(tag, doc); },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.body = new MiniEl('body', doc);
  doc.body._isRoot = true;
  return { doc, MiniEl };
}

test('1. 开启直连 Google 开关（含别名字段）后未登录备用账号可直连/经代理 OAuth 刷新，401 自动强刷并提取真实配额与实时模型', async () => {
  const tmpRoot = makeTempDir('ag-standby-refresh-');
  const agDir = path.join(tmpRoot, 'ag');
  const stateDir = path.join(tmpRoot, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  // 验证别名字段 allowDirectGoogleRequests 正确归一化落盘到 directBackupAccountQuotaQueryEnabled
  const saveRes = collector.savePluginSettings({ allowDirectGoogleRequests: true }, agDir);
  assert.equal(saveRes.ok, true);
  const loadedSettings = collector.getPluginSettings(agDir);
  assert.equal(loadedSettings.directBackupAccountQuotaQueryEnabled, true);
  assert.equal(loadedSettings.uiPreferences.directBackupAccountQuotaQueryEnabled, true);

  // 写入测试用 accounts_v1.json：1 个活跃 Ultra 账号 + 1 个未登录备用 Pro 账号（accessToken 表观未过期但服务端将返回 401） + 1 个缺少凭据的备用账号
  const nowMs = Date.now();
  const futureExpIso = new Date(nowMs + 30 * 60 * 1000).toISOString();
  const standbyEmail = 'standby-pro@example.com';
  const missingCredEmail = 'missing-cred@example.com';
  const activeEmail = 'active-ultra@example.com';

  fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
    version: 1,
    activeAccountEmail: activeEmail,
    accounts: {
      [activeEmail]: {
        email: activeEmail,
        accountScopeKey: accountsMod.buildAccountScopeKey(activeEmail),
        name: 'Active Ultra',
        source: 'antigravity_tools_import',
        tierId: 'g1-ultra-tier',
        tierName: 'Google AI Ultra',
        credential: { accessToken: 'tok-active', refreshToken: 'ref-active', expiresAt: futureExpIso },
        lastQuotaUpdatedAtMs: nowMs - 60000
      },
      [standbyEmail]: {
        email: standbyEmail,
        accountScopeKey: accountsMod.buildAccountScopeKey(standbyEmail),
        name: 'Standby Pro',
        source: 'antigravity_tools_import',
        tierId: 'g1-pro-tier',
        tierName: 'Google AI Pro',
        credential: { accessToken: 'stale-access-token', refreshToken: 'valid-standby-refresh-token', expiresAt: futureExpIso },
        lastQuotaUpdatedAtMs: nowMs - 24 * 3600 * 1000
      },
      [missingCredEmail]: {
        email: missingCredEmail,
        accountScopeKey: accountsMod.buildAccountScopeKey(missingCredEmail),
        name: 'Missing Cred',
        source: 'manual',
        tierId: 'g1-pro-tier',
        tierName: 'Google AI Pro',
        credential: { accessToken: '', refreshToken: '', expiresAt: null },
        lastQuotaUpdatedAtMs: nowMs - 48 * 3600 * 1000
      }
    }
  }, null, 2));

  const seenCalls = [];
  let refreshedOnce = false;
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const auth = init.headers?.Authorization || init.headers?.authorization || '';
    seenCalls.push({ url: u, auth });

    if (u.includes('oauth2.googleapis.com/token')) {
      refreshedOnce = true;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          access_token: 'fresh-standby-access-token',
          expires_in: 3600,
          token_type: 'Bearer'
        })
      };
    }
    if (auth === 'Bearer stale-access-token') {
      return { ok: false, status: 401, text: async () => JSON.stringify({ error: 'UNAUTHENTICATED' }) };
    }
    if (u.includes(':loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanionProject: 'proj-standby-pro',
          paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }
        })
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          models: {
            'gemini-4-neon-high': { displayName: 'Gemini Neon', model: 'gemini-4-neon-high', quotaInfo: { remainingFraction: 0.88 } },
            'gemini-4-carbon-high': { displayName: 'Gemini Carbon', model: 'gemini-4-carbon-high', quotaInfo: { remainingFraction: 0.88 } },
            'gemini-4-hydrogen-high': { displayName: 'Gemini Hydrogen', model: 'gemini-4-hydrogen-high', quotaInfo: { remainingFraction: 0.88 } },
            'claude-sonnet-5-5-high': { displayName: 'Claude Sonnet 5.5', model: 'claude-sonnet-5-5-high', quotaInfo: { remainingFraction: 0.72 } },
            'gpt-oss-120b': { displayName: 'GPT-OSS 120B', model: 'gpt-oss-120b', quotaInfo: { remainingFraction: 0.72 } }
          }
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            {
              groupId: 'gemini-main',
              displayName: 'Gemini',
              buckets: [
                { bucketId: '5h', window: '5h', remainingFraction: 0.88, resetTime: new Date(nowMs + 4 * 3600 * 1000).toISOString() },
                { bucketId: 'weekly', window: 'weekly', remainingFraction: 0.94, resetTime: new Date(nowMs + 5 * 86400 * 1000).toISOString() }
              ]
            },
            {
              groupId: '3p-pool',
              displayName: 'Claude / GPT',
              buckets: [
                { bucketId: '5h', window: '5h', remainingFraction: 0.72, resetTime: new Date(nowMs + 3 * 3600 * 1000).toISOString() },
                { bucketId: 'weekly', window: 'weekly', remainingFraction: 0.81, resetTime: new Date(nowMs + 6 * 86400 * 1000).toISOString() }
              ]
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  try {
    const mgr = accountsMod.createAccountsManager({
      agDir,
      stateDir,
      credentialStore: makeMockCredStore(),
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret',
      fetch: mockFetch
    });

    // 1) 未登录备用账号单行刷新：遇到旧 access_token 401 自动用 refresh_token 强刷重试并成功提取配额与实时模型
    const res = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'refresh_quota',
      email: standbyEmail,
      force: true
    });
    assert.equal(res.ok, true, `未登录备用账号直连刷新必须成功: ${res.error || ''}`);
    assert.equal(refreshedOnce, true, '旧 access_token 返 401 时必须自动触发 OAuth refresh_token 强刷重试');
    assert.equal(res.account.quotaSource, 'cloudcode_direct');
    assert.ok(res.account.lastQuotaUpdatedAtMs >= nowMs, '刷新时间戳必须更新为最新时间');

    const gemPool = res.account.quotaSnapshot.pools.find(p => p.poolKey === 'shared_gemini_main');
    const p3Pool = res.account.quotaSnapshot.pools.find(p => p.poolKey === 'shared_3p_pool');
    assert.ok(gemPool && p3Pool, '必须包含 Gemini 与 Claude/GPT 双配额池');
    assert.equal(Math.round(gemPool.buckets.find(b => b.windowKey === '5h').remainingFraction * 100), 88);
    assert.equal(Math.round(gemPool.buckets.find(b => b.windowKey === 'weekly').remainingFraction * 100), 94);
    assert.equal(Math.round(p3Pool.buckets.find(b => b.windowKey === '5h').remainingFraction * 100), 72);

    // 实时可用模型核实字段必须匹配实测返回（不含未返回的 Helium / Argon）
    assert.equal(res.account.verifiedModels.status, 'verified');
    assert.deepEqual(res.account.verifiedModels.families, ['Neon', 'Carbon', 'Hydrogen', 'Claude 5.5', 'GPT-OSS']);
    assert.ok(res.account.verifiedModels.models.includes('Claude Sonnet 5.5'));
    assert.ok(!res.account.verifiedModels.families.includes('Helium'));

    // 2) 缺少 refresh_token 与 access_token 的备用账号显式刷新，返回清晰中文提示而非静默无反馈
    const missRes = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'refresh_quota',
      email: missingCredEmail,
      force: true
    });
    assert.equal(missRes.ok, false);
    assert.match(missRes.error || '', /refresh_token|重新导入|重新授权/);

    // 3) 批量刷新时对缺失凭据的备用账号在 results 中明确标注 missing_refresh_token，不静默吞掉
    const batchRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'refresh_quota', force: true });
    assert.equal(batchRes.skippedMissingCred, 1);
    const missEntry = batchRes.results.find(r => r.email === missingCredEmail);
    assert.ok(missEntry && missEntry.reason === 'missing_refresh_token');
    assert.match(missEntry.error, /refresh_token/);

    // 4) 验证本地 HTTP 代理隧道确实被 fetchJsonWithProxy 复用（模拟 127.0.0.1 代理）
    const connectTargets = [];
    const proxyServer = http.createServer((_req, resp) => { resp.writeHead(405); resp.end(); });
    proxyServer.on('connect', (req, clientSocket) => {
      connectTargets.push(req.url);
      clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      clientSocket.destroy();
    });
    await new Promise(resolve => proxyServer.listen(0, '127.0.0.1', resolve));
    const proxyPort = proxyServer.address().port;
    try {
      await assert.rejects(
        () => accountsMod.fetchJsonWithProxy(
          'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
          { method: 'POST', stage: 'quota_fetch', timeoutMs: 3000 },
          null,
          { proxyUrl: `http://127.0.0.1:${proxyPort}` }
        ),
        /CONNECT 失败: HTTP 502/
      );
      assert.ok(
        connectTargets.includes('daily-cloudcode-pa.googleapis.com:443'),
        `直连 CloudCode 请求必须经配置的本地代理 CONNECT 通道发出，实测: ${JSON.stringify(connectTargets)}`
      );
    } finally {
      await new Promise(resolve => proxyServer.close(resolve));
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('2. 实时套餐可用模型核实：区分 Ultra 与 Pro 真实可用模型，剔除无权限/退役模型，无快照时标注待核实', () => {
  const nowMs = Date.now();
  const ultraSnap = {
    fetchedAtMs: nowMs,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        noPermission: false,
        models: [
          { productLabel: 'Gemini Neon', noPermission: false },
          { productLabel: 'Gemini Helium', noPermission: false },
          { productLabel: 'Gemini Carbon', noPermission: false },
          { productLabel: 'Gemini Hydrogen', noPermission: false },
          { productLabel: 'Orchestrator (Neon)', noPermission: false },
          { productLabel: 'Gemini 4 Argon', noPermission: false }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        noPermission: false,
        models: [
          { productLabel: 'Claude Opus 5.5', noPermission: false },
          { productLabel: 'Claude Sonnet 5.5', noPermission: false }
        ]
      }
    ]
  };
  const proSnap = {
    fetchedAtMs: nowMs,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        noPermission: false,
        models: [
          { productLabel: 'Gemini Neon', noPermission: false },
          { productLabel: 'Gemini Carbon', noPermission: false },
          { productLabel: 'Gemini Hydrogen', noPermission: false },
          { productLabel: 'Gemini Helium', noPermission: true }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        noPermission: false,
        models: [
          { productLabel: 'Claude Sonnet 5.5', noPermission: false }
        ]
      }
    ]
  };

  const ultraVerified = accountsMod.deriveVerifiedAccountModels(ultraSnap, { tierCode: 'ULTRA', quotaSource: 'host_local_snapshot' });
  const proVerified = accountsMod.deriveVerifiedAccountModels(proSnap, { tierCode: 'PRO', quotaSource: 'cloudcode_direct' });
  const emptyVerified = accountsMod.deriveVerifiedAccountModels(null, { tierCode: 'PRO', tierName: 'Google AI Pro' });

  assert.equal(ultraVerified.status, 'verified');
  assert.ok(ultraVerified.families.includes('Helium'), 'Ultra 实测解锁 Helium 必须实时展示');
  assert.ok(ultraVerified.families.includes('Orchestrator'), 'Ultra 实测解锁 Orchestrator 必须实时展示');
  assert.ok(!ultraVerified.families.some(f => /argon/i.test(f)), '已退役 Argon 不得出现');

  assert.equal(proVerified.status, 'verified');
  assert.ok(!proVerified.families.includes('Helium'), 'Pro 无权限的 Helium 不得展示');
  assert.ok(!proVerified.families.includes('Orchestrator'));
  assert.deepEqual(proVerified.families, ['Neon', 'Carbon', 'Hydrogen', 'Claude 5.5']);

  assert.equal(emptyVerified.status, 'unverified');
  assert.deepEqual(emptyVerified.families, []);
  assert.equal(emptyVerified.inferredTierHint, 'Google AI Pro');

  // 验证前端 helper tooltip 包含核实时间与完整可用模型清单
  const uiMetaUltra = ctxUi.resolveAccountVerifiedModelsMeta({ verifiedModels: ultraVerified, tierName: 'Google AI Ultra' }, {}, 'zh-CN', nowMs);
  assert.equal(uiMetaUltra.verified, true);
  assert.match(uiMetaUltra.tooltip, /实时核实可用模型/);
  assert.match(uiMetaUltra.tooltip, /Gemini Helium/);
  assert.match(uiMetaUltra.tooltip, /Claude Opus 5\.5/);

  const uiMetaEmpty = ctxUi.resolveAccountVerifiedModelsMeta({ verifiedModels: emptyVerified, tierName: 'Google AI Pro' }, {}, 'zh-CN', nowMs);
  assert.equal(uiMetaEmpty.verified, false);
  assert.equal(uiMetaEmpty.unverifiedLabel, '模型待核实');
  assert.match(uiMetaEmpty.tooltip, /Google AI Pro/);
});

test('3. 视觉对齐与模型过滤：零节日帽饰 SVG/DOM，PRO 徽标严格保持原版蓝紫渐变胶囊，agentModelSorts 准确提取 Helium/Orchestrator 并剔除下架 Flash/Argon 与外接 DeepSeek', async () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const css = ctxUi.buildNativeSettingsPageCss();

  assert.doesNotMatch(uiSrc, /sa-xmas-hat|ag-active-avatar-hat-svg|圣诞|santa/i, '源码严禁残留节日帽饰 SVG 或圣诞字样');
  assert.doesNotMatch(css, /#ag-ac-root\s+\.ag-ac-mini-tag\.ag-plan-tier-badge\[data-tier="pro"\]/, '严禁将原版 PRO 蓝紫渐变徽标覆写为暗灰深碳银蓝');
  assert.match(css, /--ag-ac-pro-bg:\s*linear-gradient\(135deg,\s*#2563eb\s+0%,\s*#4f46e5\s+48%,\s*#7c3aed\s+100%\)/i, 'PRO 兜底徽标必须与侧栏原版蓝紫渐变胶囊一致');
  assert.match(css, /\.ag-ac-mini-tag\.ag-plan-tier-badge\s*\{[^}]*border-radius:\s*999px/i, 'PRO 套餐徽标必须保持原版圆角胶囊形态');
  assert.match(css, /--ag-ns-switch-on:\s*#2f6feb/i, '布尔开关保持中性钴蓝令牌');

  // 1) 验证真实 CloudCode v1internal:fetchAvailableModels 载荷：
  // agentModelSorts 含 Neon/Carbon/Helium/Hydrogen/Claude 5.5，同时 imageGenerationModelIds / tieredModelIds 含已下架的 3.1 Flash Image / 3.5 Flash Lite / 3.8 Flash
  const nowMs = Date.now();
  const realLikeFetch = async (url) => {
    const u = String(url);
    if (u.includes(':loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanionProject: 'aicode-consumers',
          paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }
        })
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          agentModelSorts: [{
            displayName: 'Recommended',
            groups: [{
              modelIds: [
                'gemini-4-neon-high', 'gemini-4-neon-medium',
                'gemini-4-carbon-medium', 'gemini-4-carbon-high',
                'gemini-helium-high', 'gemini-helium-xhigh', 'gemini-helium-medium',
                'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-high',
                'claude-opus-5-5-medium', 'claude-sonnet-5-5-medium'
              ]
            }]
          }],
          imageGenerationModelIds: ['gemini-nano-banana-3', 'gemini-3.1-flash-image'],
          tieredModelIds: {
            flashLite: ['gemini-3.5-flash-lite'],
            flash: ['gemini-3.8-flash-tiered'],
            pro: ['gemini-3.8-flash-tiered']
          },
          models: {
            'gemini-4-neon-high': { displayName: 'Gemini Neon (High)', model: 'MODEL_PLACEHOLDER_M532', quotaInfo: { remainingFraction: 1 } },
            'gemini-4-neon-medium': { displayName: 'Gemini Neon (Medium)', model: 'MODEL_PLACEHOLDER_M533', quotaInfo: { remainingFraction: 1 } },
            'gemini-4-carbon-medium': { displayName: 'Gemini Carbon (Medium)', model: 'MODEL_PLACEHOLDER_M437', quotaInfo: { remainingFraction: 1 } },
            'gemini-4-carbon-high': { displayName: 'Gemini Carbon (High)', model: 'MODEL_PLACEHOLDER_M427', quotaInfo: { remainingFraction: 1 } },
            'gemini-helium-high': { displayName: 'Gemini Helium (High)', model: 'MODEL_PLACEHOLDER_M556', quotaInfo: { remainingFraction: 1 } },
            'gemini-helium-xhigh': { displayName: 'Gemini Helium (XHigh)', model: 'MODEL_PLACEHOLDER_M559', quotaInfo: { remainingFraction: 1 } },
            'gemini-helium-medium': { displayName: 'Gemini Helium (Medium)', model: 'MODEL_PLACEHOLDER_M557', quotaInfo: { remainingFraction: 1 } },
            'gemini-4-hydrogen-medium': { displayName: 'Gemini Hydrogen (Medium)', model: 'MODEL_PLACEHOLDER_M526', quotaInfo: { remainingFraction: 1 } },
            'gemini-4-hydrogen-high': { displayName: 'Gemini Hydrogen (High)', model: 'MODEL_PLACEHOLDER_M525', quotaInfo: { remainingFraction: 1 } },
            'claude-opus-5-5-medium': { displayName: 'Claude Opus 5.5 (Medium)', model: 'MODEL_PLACEHOLDER_M401', quotaInfo: { remainingFraction: 0.97 } },
            'claude-sonnet-5-5-medium': { displayName: 'Claude Sonnet 5.5 (Medium)', model: 'MODEL_PLACEHOLDER_M404', quotaInfo: { remainingFraction: 0.97 } },
            'gemini-3.1-flash-image': { displayName: 'Gemini 3.1 Flash Image', model: 'MODEL_PLACEHOLDER_M21' },
            'gemini-3.5-flash-lite': { displayName: 'Gemini 3.5 Flash Lite', model: 'MODEL_PLACEHOLDER_M198' },
            'gemini-3.8-flash-tiered': { model: 'MODEL_PLACEHOLDER_M322' },
            'gemini-nano-banana-3': { displayName: 'Nano Banana 3', model: 'MODEL_PLACEHOLDER_M470' },
            'gemini-4-argon-high': { displayName: 'Gemini 4 Argon (High)', model: 'MODEL_PLACEHOLDER_M417' }
          }
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            { groupId: 'gemini', displayName: 'Gemini', buckets: [{ bucketId: '5h', window: '5h', remainingFraction: 1 }] },
            { groupId: '3p', displayName: 'Claude', buckets: [{ bucketId: '5h', window: '5h', remainingFraction: 0.97 }] }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  const ccRes = await accountsMod.fetchAccountQuotaViaCloudCode('tok-real-shape', {
    email: 'pro-real@example.com',
    fetch: realLikeFetch,
    nowMs
  });
  assert.deepEqual(
    ccRes.verifiedModels.families,
    ['Neon', 'Carbon', 'Helium', 'Hydrogen', 'Orchestrator', 'Claude 5.5'],
    `直连必须完整识别客户端模型选择器上架的 6 大家族并剔除 Flash/Argon: ${JSON.stringify(ccRes.verifiedModels)}`
  );
  assert.ok(!ccRes.verifiedModels.models.some((m) => /flash|argon|banana/i.test(m)), `可用模型清单严禁混入下架 Flash/Argon/画图模型: ${JSON.stringify(ccRes.verifiedModels.models)}`);

  // 2) 验证宿主混入用户外接自定义模型（cv-* / DeepSeek-V4.1-Flash）时被 100% 隔离剔除，不计入 Google 账号套餐自带模型
  const hostMixedSnap = {
    fetchedAtMs: nowMs,
    groupedModels: {
      baseModels: [
        { key: 'product:google:gemini-neon', label: 'Gemini Neon', defaultModelId: 'gemini-4-neon-high' },
        { key: 'product:google:gemini-carbon', label: 'Gemini Carbon', defaultModelId: 'gemini-4-carbon-medium' },
        { key: 'product:google:gemini-helium', label: 'Gemini Helium', defaultModelId: 'gemini-helium-medium' },
        { key: 'product:google:gemini-hydrogen', label: 'Gemini Hydrogen', defaultModelId: 'gemini-4-hydrogen-medium' },
        { key: 'product:anthropic:claude-opus-5.5', label: 'Claude Opus 5.5', defaultModelId: 'claude-opus-5-5-medium' },
        { key: 'product:anthropic:claude-sonnet-5.5', label: 'Claude Sonnet 5.5', defaultModelId: 'claude-sonnet-5-5-medium' },
        { key: 'product:deepseek:deepseek-v4.1-flash', label: 'DeepSeek-V4.1-Flash', defaultModelId: 'cv-f0636ce024011f5a9165-high', vendor: 'DeepSeek' },
        { key: 'product:google:gemini-3.8-flash-tiered', label: 'gemini-3.8-flash-tiered', defaultModelId: 'gemini-3.8-flash-tiered' }
      ],
      orchestrator: {
        hasOrchestrator: true,
        allUnavailable: false,
        presets: [
          { modelId: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', alias: 'MODEL_PLACEHOLDER_M537' },
          { modelId: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)', alias: 'MODEL_PLACEHOLDER_M667' }
        ]
      }
    },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        noPermission: false,
        models: [
          { productLabel: 'Gemini Neon', productKey: 'product:google:gemini-neon', modelIds: ['gemini-4-neon-high'] },
          { productLabel: 'Gemini Helium', productKey: 'product:google:gemini-helium', modelIds: ['gemini-helium-high'] },
          { productLabel: 'DeepSeek-V4.1-Flash', productKey: 'product:deepseek:deepseek-v4.1-flash', vendor: 'DeepSeek', modelIds: ['cv-f0636ce024011f5a9165-high'], aliases: ['MODEL_PLACEHOLDER_M1500'] }
        ]
      }
    ]
  };
  const hostVerified = accountsMod.deriveVerifiedAccountModels(hostMixedSnap, { tierCode: 'ULTRA', quotaSource: 'host_local_snapshot' });
  assert.deepEqual(hostVerified.families, ['Neon', 'Carbon', 'Helium', 'Hydrogen', 'Orchestrator', 'Claude 5.5']);
  assert.ok(!hostVerified.models.some((m) => /deepseek|cv-|3\.8-flash/i.test(m)), `必须彻底剔除外接 DeepSeek 与下架 3.8 Flash: ${JSON.stringify(hostVerified.models)}`);

  const uiHostMeta = ctxUi.resolveAccountVerifiedModelsMeta({
    verifiedModels: { status: 'verified', families: ['Neon', 'Flash', 'Argon', 'DeepSeek'], models: ['Gemini Neon', 'Gemini 3.8 Flash', 'DeepSeek-V4.1-Flash'], verifiedAtMs: nowMs },
    quotaSnapshot: hostMixedSnap
  }, {}, 'zh-CN', nowMs);
  assert.deepEqual(uiHostMeta.families, ['Neon', 'Carbon', 'Helium', 'Hydrogen', 'Orchestrator', 'Claude 5.5']);
  assert.ok(!/DeepSeek|3\.8 Flash|Argon/i.test(uiHostMeta.tooltip), `前端 tooltip 同样严禁残留外接或下架模型: ${uiHostMeta.tooltip}`);
});

test('4. usage-billing-center.js 布尔开关点击零抽动：Canvas 与容器子节点引用保持不变，支持失败原地回滚', async () => {
  const { doc } = buildMiniDom();
  const host = doc.createElement('div');
  host.shadowRoot = null;
  let shadowRootRef = null;
  host.attachShadow = () => {
    const sr = doc.createElement('shadow-root');
    sr._isRoot = true;
    // 支持简单解析 usage-billing-center 的 <style> 和 <main class="ub">
    Object.defineProperty(sr, 'innerHTML', {
      get() { return this._innerHTML; },
      set(val) {
        this._innerHTML = String(val || '');
        this.children = [];
        const mainEl = doc.createElement('main');
        mainEl.className = 'ub';
        let innerSetCount = 0;
        const origDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mainEl), 'innerHTML');
        Object.defineProperty(mainEl, 'innerHTML', {
          get() { return origDesc.get.call(this); },
          set(htmlStr) {
            innerSetCount += 1;
            mainEl._innerSetCount = innerSetCount;
            origDesc.set.call(this, htmlStr);
            // 构造最小但真实的 DOM 子树：err、canvas、2 个 switch
            const errP = doc.createElement('p');
            errP.className = 'ub-err';
            errP.setAttribute('role', 'alert');
            errP.hidden = !/role="alert">[^<]+/.test(htmlStr);
            mainEl.appendChild(errP);

            const sec = doc.createElement('section');
            const canvas = doc.createElement('canvas');
            canvas.className = 'bh-canvas';
            sec.appendChild(canvas);
            const vDiv = doc.createElement('div');
            vDiv.className = 'bh-v';
            sec.appendChild(vDiv);
            const cSm = doc.createElement('small');
            cSm.className = 'bh-c';
            sec.appendChild(cSm);
            for (const pref of ['low', 'full']) {
              const inp = doc.createElement('input');
              inp.type = 'checkbox';
              inp.setAttribute('role', 'switch');
              inp.setAttribute('data-pref', pref);
              const isChecked = new RegExp(`data-pref="${pref}"[^>]*checked`).test(htmlStr);
              inp.checked = isChecked;
              inp.setAttribute('aria-checked', String(isChecked));
              sec.appendChild(inp);
            }
            mainEl.appendChild(sec);
          }
        });
        sr.appendChild(mainEl);
      }
    });
    shadowRootRef = sr;
    host.shadowRoot = sr;
    return sr;
  };
  doc.body.appendChild(host);

  const prevResizeObserver = globalThis.ResizeObserver;
  const prevWindow = globalThis.window;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.window = doc.defaultView;
  globalThis.getComputedStyle = doc.defaultView.getComputedStyle;

  const prefs = { usageBilling_low: false, usageBilling_full: false };
  let failNext = false;
  const persistCalls = [];
  const nowMs = Date.now();
  const snap = {
    fetchedAtMs: nowMs - 60000,
    pools: [{
      poolKey: 'shared_gemini_main',
      buckets: [
        { windowKey: '5h', remainingFraction: 0.85, resetAtMs: nowMs + 3 * 3600 * 1000 },
        { windowKey: 'weekly', remainingFraction: 0.92, resetAtMs: nowMs + 5 * 86400 * 1000 }
      ]
    }]
  };

  let api = null;
  try {
    api = createUsageBillingCenter({
      t: k => k,
      locale: () => 'zh-CN',
      now: () => nowMs,
      preferences: () => prefs,
      persist: async (key, val) => {
        persistCalls.push({ key, val });
        await new Promise(r => setTimeout(r, 15));
        if (failNext) return { ok: false };
        prefs[key] = val;
        return { ok: true };
      },
      read: () => ({
        accounts: [{ email: 'u@example.com', isActive: true, accountScopeKey: 'acct_0123456789abcdef', quotaSnapshot: snap }],
        scope: 'acct_0123456789abcdef',
        snapshot: snap,
        plan: { tierName: 'Google AI Pro', email: 'u@example.com' },
        intervals: [],
        raw: {}
      })
    });
    const inst = api.mount(host);
    const rootMain = shadowRootRef.querySelector('.ub');
    const beforeSetCount = rootMain._innerSetCount;
    const beforeCanvas = rootMain.querySelector('.bh-canvas');
    const beforeSection = rootMain.querySelector('section');
    const lowSwitch = rootMain.querySelector('[data-pref="low"]');
    assert.ok(beforeCanvas && beforeSection && lowSwitch);

    // 1) 成功切换开关：零 innerHTML 重建、Canvas 与开关引用 100% 不变、不闪烁 disabled
    lowSwitch.checked = true;
    lowSwitch.dispatchEvent({ type: 'change', bubbles: true });
    assert.equal(lowSwitch.disabled, false, '切换开关时不得置 disabled 引起灰显闪烁');
    assert.equal(lowSwitch.getAttribute('aria-checked'), 'true');
    await new Promise(r => setTimeout(r, 35));

    assert.equal(rootMain._innerSetCount, beforeSetCount, '开关切换严禁触发 root.innerHTML 重建');
    assert.equal(rootMain.querySelector('.bh-canvas'), beforeCanvas, 'Canvas 节点引用必须保持不变');
    assert.equal(rootMain.querySelector('section'), beforeSection, 'Section 根子节点引用必须保持不变');
    assert.equal(rootMain.querySelector('[data-pref="low"]'), lowSwitch, '开关节点引用必须保持不变');
    assert.equal(prefs.usageBilling_low, true);
    assert.equal(rootMain.querySelector('.ub-err').hidden, true);

    // 2) 持久化失败时：原地回滚开关状态与错误提示，仍零 innerHTML 重建
    failNext = true;
    lowSwitch.checked = false;
    lowSwitch.dispatchEvent({ type: 'change', bubbles: true });
    await new Promise(r => setTimeout(r, 35));

    assert.equal(rootMain._innerSetCount, beforeSetCount, '失败回滚也严禁触发 root.innerHTML 重建');
    assert.equal(lowSwitch.checked, true, '保存失败时必须原地回滚 checkbox 状态');
    assert.equal(lowSwitch.getAttribute('aria-checked'), 'true');
    assert.equal(rootMain.querySelector('.ub-err').hidden, false, '保存失败时必须原地展示错误提示');

    inst.destroy();
  } finally {
    api?.dispose?.();
    globalThis.ResizeObserver = prevResizeObserver;
    globalThis.window = prevWindow;
    globalThis.getComputedStyle = prevGetComputedStyle;
  }
});

test('5. context-settings-ui.js 账号页底部开关零整表重建抽动、乐观写锁抗竞态、无帽饰且刷新后自动同步最新快照', async () => {
  const { doc } = buildMiniDom();
  const root = doc.createElement('div');
  root._isRoot = true;
  const acRoot = doc.createElement('section');
  acRoot.id = 'ag-ac-root';
  root.appendChild(acRoot);

  // 挂载账号页关键结构（与 buildHostAccountsPageHtml ID 一致）
  const heroRing = doc.createElement('span');
  heroRing.id = 'ag-ac-hero-avatar-ring';
  const staleHat = doc.createElement('span');
  staleHat.setAttribute('data-ag-active-avatar-hat', 'true');
  heroRing.appendChild(staleHat);
  const heroAv = doc.createElement('div');
  heroAv.id = 'ag-ac-hero-avatar';
  heroRing.appendChild(heroAv);
  acRoot.appendChild(heroRing);

  const rowsBox = doc.createElement('div');
  rowsBox.id = 'ag-ac-rows';
  acRoot.appendChild(rowsBox);

  const perTurnSw = doc.createElement('button');
  perTurnSw.id = 'ag-ac-sw-perTurnQuotaStatsEnabled';
  perTurnSw.className = 'ag-ns-switch is-on';
  perTurnSw.setAttribute('role', 'switch');
  perTurnSw.setAttribute('aria-checked', 'true');
  acRoot.appendChild(perTurnSw);

  const directSw = doc.createElement('button');
  directSw.id = 'ag-ac-sw-directBackupAccountQuotaQueryEnabled';
  directSw.className = 'ag-ns-switch';
  directSw.setAttribute('role', 'switch');
  directSw.setAttribute('aria-checked', 'false');
  acRoot.appendChild(directSw);

  const backupNote = doc.createElement('div');
  backupNote.id = 'ag-ns-autoswitch-backup-note';
  acRoot.appendChild(backupNote);

  const dqModal = doc.createElement('div');
  dqModal.id = 'ag-ac-direct-query-confirm';
  dqModal.hidden = true;
  const dqCancel = doc.createElement('button');
  dqCancel.id = 'ag-ac-dq-confirm-cancel';
  const dqOk = doc.createElement('button');
  dqOk.id = 'ag-ac-dq-confirm-ok';
  dqModal.appendChild(dqCancel);
  dqModal.appendChild(dqOk);
  acRoot.appendChild(dqModal);

  const nowMs = Date.now();
  const oldTs = nowMs - 23 * 3600 * 1000;
  const accountsData = {
    nowMs,
    lang: 'zh-CN',
    directBackupAccountQuotaQueryEnabled: false,
    perTurnQuotaStatsEnabled: true,
    autoQuotaRefreshEnabled: true,
    accounts: [
      {
        accountId: 'acct_ultra',
        accountScopeKey: 'acct_ultra',
        email: 'ultra@example.com',
        name: 'Ultra',
        isActive: true,
        hasRefreshToken: true,
        tierCode: 'ULTRA',
        tierName: 'Google AI Ultra',
        lastQuotaUpdatedAtMs: nowMs - 60000,
        verifiedModels: {
          status: 'verified',
          verifiedAtMs: nowMs - 60000,
          families: ['Neon', 'Helium', 'Carbon', 'Hydrogen', 'Claude 5.5'],
          models: ['Gemini Neon', 'Gemini Helium', 'Gemini Carbon', 'Gemini Hydrogen', 'Claude Opus 5.5']
        },
        quotaSnapshot: {
          fetchedAtMs: nowMs - 60000,
          pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.9, resetAtMs: nowMs + 3 * 3600 * 1000 }] }]
        }
      },
      {
        accountId: 'acct_pro',
        accountScopeKey: 'acct_pro',
        email: 'standby@example.com',
        name: 'Standby',
        isActive: false,
        hasRefreshToken: true,
        tierCode: 'PRO',
        tierName: 'Google AI Pro',
        lastQuotaUpdatedAtMs: oldTs,
        quotaSnapshot: {
          fetchedAtMs: oldTs,
          pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.5, resetAtMs: oldTs + 5 * 3600 * 1000 }] }]
        }
      }
    ]
  };

  const changeEvents = [];
  const actionEvents = [];
  ctxUi.initHostAccountsPage(root, {
    onChange: (k, v) => changeEvents.push({ k, v }),
    onAction: (a, p) => actionEvents.push({ a, p })
  });
  ctxUi.renderHostAccountsPage(root, accountsData);

  // 1) 历史残留帽饰节点已被清除，且行头像不含任何帽饰节点
  assert.equal(root.querySelectorAll('[data-ag-active-avatar-hat]').length, 0, '头像不得渲染或残留任何帽饰 DOM');

  // 记录账号列表现有行节点引用
  const beforeRowItems = rowsBox.querySelectorAll('.ag-ac-item');
  assert.equal(beforeRowItems.length, 2);
  const ultraRowRef = beforeRowItems[0];
  const standbyRowRef = beforeRowItems[1];

  // Ultra 账号展示实测 Helium 徽标；备用账号无实时模型列表时展示「模型待核实」
  const ultraBadges = ultraRowRef.querySelectorAll('[data-ac-model-badge]').map(n => n.textContent);
  assert.ok(ultraBadges.includes('Helium'), `Ultra 必须展示实时核实的 Helium 徽标: ${JSON.stringify(ultraBadges)}`);
  const standbyBadges = standbyRowRef.querySelectorAll('[data-ac-model-badge]').map(n => n.textContent);
  assert.deepEqual(standbyBadges, ['模型待核实'], `无实时模型列表时不得写死静态标签: ${JSON.stringify(standbyBadges)}`);

  // 2) 点击开启「允许插件直接请求 Google 接口」并在确认弹窗点确定 -> 立即原地切换 + 乐观锁抗旧快照回弹 + rowsBox 零 DOM 销毁重建
  directSw.click();
  assert.equal(dqModal.hidden, false);
  dqOk.click();
  assert.equal(directSw.getAttribute('aria-checked'), 'true');
  assert.equal(directSw.classList.contains('is-on'), true);
  assert.equal(backupNote.hidden, true);
  assert.equal(changeEvents.some(e => e.k === 'directBackupAccountQuotaQueryEnabled' && e.v === true), true);

  // 模拟保存异步完成前，滞后的旧配置快照回调 renderHostAccountsPage(directBackupAccountQuotaQueryEnabled: false)
  ctxUi.renderHostAccountsPage(root, { ...accountsData, directBackupAccountQuotaQueryEnabled: false });
  assert.equal(directSw.getAttribute('aria-checked'), 'true', '短时乐观写锁期内不得被滞后旧回包弹回');

  // 模拟保存完成后新配置回调 renderHostAccountsPage(directBackupAccountQuotaQueryEnabled: true)
  ctxUi.renderHostAccountsPage(root, { ...accountsData, directBackupAccountQuotaQueryEnabled: true });
  const afterRowItems = rowsBox.querySelectorAll('.ag-ac-item');
  assert.equal(afterRowItems.length, 2);
  assert.equal(afterRowItems[0], ultraRowRef, '切换直连开关时账号列表行 DOM 引用必须保持不变（零抽动）');
  assert.equal(afterRowItems[1], standbyRowRef, '切换直连开关时备用账号行 DOM 引用必须保持不变（零抽动）');
  const standbyRfBtn = standbyRowRef.querySelector('[data-ac-op="refresh"]');
  assert.equal(standbyRfBtn.getAttribute('data-can-refresh'), 'true', '开启直连开关后原地刷新按钮必须变为可刷新态');

  // 3) 模拟 host-settings.js 批量刷新路径：completeAccountQuotaRefreshMotion 收到旧 data 时自动补拉 getAccountsOverview() 并刷新 UI
  const freshTs = Date.now() + 500;
  let overviewFetchCalls = 0;
  doc.defaultView.contextMeterAPI = {
    getAccountsOverview: async () => {
      overviewFetchCalls += 1;
      return {
        accounts: [
          accountsData.accounts[0],
          {
            ...accountsData.accounts[1],
            lastQuotaUpdatedAtMs: freshTs,
            verifiedModels: {
              status: 'verified',
              verifiedAtMs: freshTs,
              families: ['Neon', 'Carbon', 'Hydrogen', 'Claude 5.5'],
              models: ['Gemini Neon', 'Gemini Carbon', 'Gemini Hydrogen', 'Claude Sonnet 5.5']
            },
            quotaSnapshot: {
              fetchedAtMs: freshTs,
              pools: [{
                poolKey: 'shared_gemini_main',
                buckets: [
                  { windowKey: '5h', remainingFraction: 0.84, resetAtMs: freshTs + 4 * 3600 * 1000 },
                  { windowKey: 'weekly', remainingFraction: 0.91, resetAtMs: freshTs + 6 * 86400 * 1000 }
                ]
              }]
            }
          }
        ]
      };
    }
  };

  ctxUi.beginAccountQuotaRefreshMotion(root, 'standby@example.com');
  assert.equal(standbyRowRef.querySelector('[data-ac-op="refresh"]').classList.contains('is-spinning'), true);

  // 故意传入旧快照（复现 host-settings.js 未同步 res.overview 的场景）
  ctxUi.completeAccountQuotaRefreshMotion(root, 'standby@example.com', {
    ok: true,
    data: { ...accountsData, directBackupAccountQuotaQueryEnabled: true }
  });
  await new Promise(r => setTimeout(r, 60));

  assert.equal(overviewFetchCalls, 1, '收到滞后快照时必须自动补拉一次 getAccountsOverview()');
  const updatedStandbyRow = rowsBox.querySelector('.ag-ac-item[data-account-email="standby@example.com"]');
  assert.ok(updatedStandbyRow, '刷新后必须存在备用账号行');
  const updatedPctText = updatedStandbyRow.querySelector('[data-bar-key="gemini:5h"]')?.querySelector('.ag-ac-pool-pct')?.textContent;
  assert.equal(updatedPctText, '84%', '刷新后必须立即展示最新 5H 实时百分比而非旧的 ≈ 已重置');
  const updatedLastText = updatedStandbyRow.querySelector('.ag-ac-last-cell')?.textContent || '';
  assert.match(updatedLastText, /刚刚/, `刷新后必须展示「刚刚」最新刷新时间，实测: ${updatedLastText}`);
  const updatedModelBadges = updatedStandbyRow.querySelectorAll('[data-ac-model-badge]').map(n => n.textContent);
  assert.deepEqual(updatedModelBadges, ['Neon', 'Carbon', 'Hydrogen', 'Claude 5.5']);
});

test('6. context-settings-ui.js 通用设置页布尔开关原地乐观切换 + 抗异步旧配置回包抽动', () => {
  const { doc } = buildMiniDom();
  const root = doc.createElement('div');
  root._isRoot = true;
  const nsRoot = doc.createElement('section');
  nsRoot.id = 'ag-ns-root';
  root.appendChild(nsRoot);

  const row = doc.createElement('div');
  row.className = 'ag-ns-row';
  const sw = doc.createElement('button');
  sw.id = 'ag-ns-sw-hoverCardsEnabled';
  sw.className = 'ag-ns-switch';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', 'false');
  sw.setAttribute('data-ag-ns-switch', 'hoverCardsEnabled');
  row.appendChild(sw);
  nsRoot.appendChild(row);

  const changes = [];
  ctxUi.initContextSettingsUI(root, { onChange: (k, v) => changes.push({ k, v }) });
  ctxUi.renderContextSettingsUI(root, { settings: { hoverCardsEnabled: false }, status: {} });

  const beforeSwRef = nsRoot.querySelector('#ag-ns-sw-hoverCardsEnabled');
  sw.click();
  assert.equal(sw.getAttribute('aria-checked'), 'true', '点击开关必须第一时间原地更新 aria-checked');
  assert.equal(sw.classList.contains('is-on'), true, '点击开关必须第一时间原地更新 is-on 类名');
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0], { k: 'hoverCardsEnabled', v: true });

  // 模拟异步持久化期间父级用旧快照回调 renderContextSettingsUI
  ctxUi.renderContextSettingsUI(root, { settings: { hoverCardsEnabled: false }, status: {} });
  assert.equal(nsRoot.querySelector('#ag-ns-sw-hoverCardsEnabled'), beforeSwRef, '设置页开关切换绝不可重建 DOM 节点');
  assert.equal(sw.getAttribute('aria-checked'), 'true', '短时乐观写锁期间不得被滞后旧配置弹回抽动');

  // 若持久化返回明确 error 反馈，则立即解除乐观锁并回滚
  ctxUi.renderContextSettingsUI(root, {
    settings: { hoverCardsEnabled: false },
    status: { switchFeedback: { hoverCardsEnabled: { tone: 'error', text: '保存失败' } } }
  });
  assert.equal(sw.getAttribute('aria-checked'), 'false', '持久化明确失败时必须回滚开关状态');
});

