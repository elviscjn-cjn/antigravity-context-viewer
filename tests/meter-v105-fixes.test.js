'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const proxyMod = require('../lib/meter-proxy');
const uiMod = require('../src/renderer/context-settings-ui');
const dynamicBgMod = require('../src/renderer/dynamic-bg');
const quickPinMod = require('../src/renderer/sidebar-quick-pin');
const sidebarAcctMod = require('../src/renderer/sidebar-account');

function createLiteDomEnv() {
  class FakeClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFromStr(s) {
      this._set = new Set(String(s || '').split(/\s+/).filter(Boolean));
    }
    _toStr() { return Array.from(this._set).join(' '); }
    add(...cls) { cls.forEach(c => { if (c) this._set.add(c); }); this._el._className = this._toStr(); }
    remove(...cls) { cls.forEach(c => this._set.delete(c)); this._el._className = this._toStr(); }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (next) this._set.add(c); else this._set.delete(c);
      this._el._className = this._toStr();
      return next;
    }
  }

  class FakeEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new FakeClassList(this);
      this.style = {
        setProperty: (k, v) => { this.style[k] = v; },
        removeProperty: (k) => { delete this.style[k]; }
      };
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this._textContent = '';
      this._innerHTML = '';
      this.value = '';
      this.isConnected = true;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFromStr(this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      if (v === '') this.children = [];
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get parentNode() { return this.parentElement; }
    setAttribute(k, v) {
      const sv = String(v);
      this._attrs.set(k, sv);
      if (k === 'class') this.className = sv;
    }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentElement) ch.parentElement.removeChild(ch);
      ch.parentElement = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      if (!ch) return ch;
      if (ch.parentElement) ch.parentElement.removeChild(ch);
      ch.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, ch);
      else this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      return String(sel || '').split(',').map(s => s.trim()).filter(Boolean).some(part => {
        if (part.startsWith('#')) {
          const idTarget = part.slice(1).replace(/\\\./g, '.');
          return this.id === idTarget;
        }
        if (part.startsWith('.')) {
          const parts = part.split(/(?=\[)/);
          const cls = parts[0].slice(1);
          if (!this.classList.contains(cls)) return false;
          if (parts.length > 1) return this.matches(parts.slice(1).join(''));
          return true;
        }
        const tagAndAttr = part.match(/^([a-zA-Z0-9_-]+)?((?:\[[^\]]+\])+)$/);
        if (tagAndAttr) {
          if (tagAndAttr[1] && this.tagName !== tagAndAttr[1].toUpperCase()) return false;
          const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
          let m;
          while ((m = attrRe.exec(tagAndAttr[2])) !== null) {
            const k = m[1];
            const val = m[2];
            if (val === undefined) {
              if (!this.hasAttribute(k)) return false;
            } else if (this.getAttribute(k) !== val) {
              return false;
            }
          }
          return true;
        }
        if (/^[a-zA-Z0-9_-]+$/.test(part)) return this.tagName === part.toUpperCase();
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) {
      if (this.id === id) return this;
      for (const ch of this.children) {
        const hit = ch.getElementById(id);
        if (hit) return hit;
      }
      return null;
    }
    getBoundingClientRect() {
      return this.__rect || { left: 0, top: 0, width: 400, height: 120, right: 400, bottom: 120 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const event = ev || { type: 'click' };
      if (!event.target) event.target = this;
      event.preventDefault = event.preventDefault || (() => {});
      event.stopPropagation = event.stopPropagation || (() => { event._stopped = true; });
      event.stopImmediatePropagation = event.stopImmediatePropagation || (() => { event._stopped = true; });
      let cur = this;
      while (cur && !event._stopped) {
        event.currentTarget = cur;
        const handlers = cur._listeners.get(event.type) || [];
        for (const h of handlers.slice()) {
          h(event);
          if (event._stopped) break;
        }
        cur = cur.parentElement;
      }
      return true;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    _listeners: new Map(),
    createElement(tag) { return new FakeEl(tag, doc); },
    createElementNS(_ns, tag) { return new FakeEl(tag, doc); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, []);
      doc._listeners.get(type).push(fn);
    },
    removeEventListener() {}
  };
  doc.documentElement = new FakeEl('html', doc);
  doc.head = new FakeEl('head', doc);
  doc.body = new FakeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    document: doc,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: (node) => ({
      position: node?.style?.position || 'static',
      display: node?.style?.display || 'block',
      visibility: node?.style?.visibility || 'visible',
      opacity: node?.style?.opacity || '1',
      backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
      backgroundImage: node?.style?.backgroundImage || 'none',
      borderRadius: node?.style?.borderRadius || '0px',
      borderTopLeftRadius: node?.style?.borderTopLeftRadius || node?.style?.borderRadius || '0px',
      pointerEvents: node?.style?.pointerEvents || 'auto'
    }),
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  doc.defaultView = win;
  return { doc, win };
}

test('Issue #206 回归：未开插件免 TUN 时自动透传 OS 系统代理；死系统代理安全回退直连；插件代理严格不降级', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v105-proxy-'));
  const disabledCfg = path.join(tmpDir, 'modules.json');
  fs.writeFileSync(disabledCfg, JSON.stringify({ modules: { proxy: { enabled: false, proxyUrl: 'http://127.0.0.1:7897' } } }));

  const targetSrv = http.createServer((req, res) => {
    if (req.url === '/avatar.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  await new Promise((r) => targetSrv.listen(0, '127.0.0.1', r));
  const targetPort = targetSrv.address().port;

  let connectHits = 0;
  const proxySrv = http.createServer((_req, res) => { res.writeHead(405); res.end(); });
  proxySrv.on('connect', (req, clientSocket, head) => {
    connectHits += 1;
    const [, portStr] = String(req.url || '').split(':');
    const up = net.connect(Number(portStr) || targetPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(clientSocket);
      clientSocket.pipe(up);
    });
    up.on('error', () => { try { clientSocket.destroy(); } catch { } });
  });
  await new Promise((r) => proxySrv.listen(0, '127.0.0.1', r));
  const proxyPort = proxySrv.address().port;

  try {
    // 1. 插件免 TUN 关闭，但 Windows 注册表启用了系统代理 -> 自动走系统代理隧道成功，并支持 binary: true 返回 buffer
    const mockWinReg = () => `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:${proxyPort}
    ProxyOverride    REG_SZ    localhost;127.0.0.1;<local>
`;
    const resJson = await proxyMod.requestWithProxyTunnel(`http://oauth-test.invalid:${targetPort}/token`, {
      timeoutMs: 3000,
      proxyConfigOptions: { candidates: [disabledCfg] },
      platform: 'win32',
      env: {},
      execFileSync: mockWinReg
    });
    assert.equal(resJson.ok, true);
    assert.equal(resJson.json.ok, true);
    assert.equal(resJson.diagnostics.proxySource, 'system_proxy');
    assert.equal(connectHits, 1, '应经由系统代理 CONNECT 隧道发起请求');

    const resBin = await proxyMod.requestWithProxyTunnel(`http://oauth-test.invalid:${targetPort}/avatar.png`, {
      timeoutMs: 3000,
      binary: true,
      proxyConfigOptions: { candidates: [disabledCfg] },
      platform: 'win32',
      env: {},
      execFileSync: mockWinReg
    });
    assert.equal(resBin.ok, true);
    assert.equal(Buffer.isBuffer(resBin.buffer), true, 'binary: true 经代理隧道应返回 Buffer');
    assert.equal(resBin.buffer[0], 0x89);

    // 2. macOS scutil 系统代理 + ExceptionsList 绕过列表解析
    const macDetected = proxyMod.detectSystemProxy({
      platform: 'darwin',
      env: {},
      execFileSync: () => `
<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
  }
  HTTPSEnable : 1
  HTTPSProxy : 127.0.0.1
  HTTPSPort : ${proxyPort}
}
`
    });
    assert.equal(macDetected.detected, true);
    assert.equal(macDetected.source, 'darwin_scutil');
    assert.equal(macDetected.proxyUrl, `http://127.0.0.1:${proxyPort}`);
    assert.equal(macDetected.noProxy.includes('*.local'), true);

    // 3. 系统代理指向未监听的死端口（例如用户关闭 Clash 但系统代理残留）-> 自动安全回退直连
    const deadPortSrv = net.createServer();
    await new Promise((r) => deadPortSrv.listen(0, '127.0.0.1', r));
    const deadPort = deadPortSrv.address().port;
    await new Promise((r) => deadPortSrv.close(r));

    const fallbackRes = await proxyMod.requestWithProxyTunnel(`http://dead-fallback.invalid:${targetPort}/fallback`, {
      timeoutMs: 3000,
      proxyConfigOptions: { candidates: [disabledCfg] },
      platform: 'win32',
      env: {},
      execFileSync: () => `
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:${deadPort}
`
    }).catch((err) => ({ err }));
    const fbDiag = fallbackRes.err ? fallbackRes.err.diagnostics : fallbackRes.diagnostics;
    assert.equal(fbDiag?.proxySource, 'direct_fallback', '死系统代理端口应自动安全回退直连而非卡在隧道阶段');
    assert.equal(fbDiag?.proxyFallbackFrom, 'system_proxy');

    // 4. 插件显式开启免 TUN 代理指向死端口 -> 维持严格契约直接报错不静默降级
    const strictCfg = path.join(tmpDir, 'modules-strict.json');
    fs.writeFileSync(strictCfg, JSON.stringify({ modules: { proxy: { enabled: true, httpProxy: `http://127.0.0.1:${deadPort}`, noProxy: 'localhost' } } }));
    await assert.rejects(
      () => proxyMod.requestWithProxyTunnel(`http://oauth-test.invalid:${targetPort}/strict`, {
        timeoutMs: 2000,
        proxyConfigOptions: { candidates: [strictCfg] },
        env: {}
      }),
      (err) => err && err.diagnostics?.proxySource === 'plugin_config' && err.diagnostics?.timeoutPhase === 'proxy_tunnel_connect'
    );
  } finally {
    proxySrv.closeAllConnections?.();
    targetSrv.closeAllConnections?.();
    proxySrv.close();
    targetSrv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('账号与额度页回归：9 个账号刷新第 2 页账号后筛选 Pro/Ultra、翻到第 2 页、切换卡片模式均立即可用 + 进度条下方 Token 预估准确倒推', () => {
  const { doc } = createLiteDomEnv();
  const root = doc.createElement('section');
  root.id = 'ag-ac-root';
  doc.body.appendChild(root);

  const add = (parent, tag, id, attrs = {}) => {
    const el = doc.createElement(tag);
    if (id) el.id = id;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.appendChild(el);
    return el;
  };

  add(root, 'div', 'ag-ac-plan-filters');
  const viewToggle = add(root, 'div', 'ag-ac-view-toggle');
  add(viewToggle, 'button', '', { 'data-ac-view': 'list', class: 'ag-ns-seg-btn is-active' });
  const cardsBtn = add(viewToggle, 'button', '', { 'data-ac-view': 'cards', class: 'ag-ns-seg-btn' });
  const listHeader = add(root, 'div', 'ag-ac-list-header');
  const rowsBox = add(root, 'div', 'ag-ac-rows', { class: 'ag-ac-rows' });
  const pagBox = add(root, 'div', 'ag-ac-pagination');
  add(pagBox, 'span', 'ag-ac-page-summary');
  const prevBtn = add(pagBox, 'button', 'ag-ac-page-prev');
  const pageNum = add(pagBox, 'span', 'ag-ac-page-num');
  const nextBtn = add(pagBox, 'button', 'ag-ac-page-next');
  const toastEl = add(root, 'div', 'ag-ac-toast');
  toastEl.hidden = true;

  uiMod.initHostAccountsPage(root, {});

  const nowMs = Date.now();
  const makeSnap = (frac5h, frac7d) => ({
    fetchedAtMs: nowMs - 10000,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        remainingFraction: frac5h,
        buckets: [
          { bucketId: 'g5h', windowKey: '5h', windowShort: '5h', remainingFraction: frac5h, resetAtMs: nowMs + 3600000 },
          { bucketId: 'g7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: frac7d, resetAtMs: nowMs + 86400000 }
        ]
      }
    ]
  });

  // 构造 9 个账号：1 个 Ultra（当前），7 个 Pro，1 个 Free（第 9 个在第 2 页）
  const accounts = [
    { accountId: 'u1', accountScopeKey: 'ultra1@gmail.com', email: 'ultra1@gmail.com', name: 'Ultra One', isActive: true, hasRefreshToken: true, tierCode: 'ULTRA_20X', planLabel: 'Google AI Ultra', quotaSnapshot: makeSnap(0.95, 0.99) },
    { accountId: 'p1', accountScopeKey: 'pro1@gmail.com', email: 'pro1@gmail.com', name: 'Pro Calibrated', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.90, 0.85) },
    { accountId: 'p2', accountScopeKey: 'pro2@gmail.com', email: 'pro2@gmail.com', name: 'Pro Peer', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.80, 0.90) },
    { accountId: 'p3', accountScopeKey: 'pro3@gmail.com', email: 'pro3@gmail.com', name: 'Pro Three', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.70, 0.80) },
    { accountId: 'p4', accountScopeKey: 'pro4@gmail.com', email: 'pro4@gmail.com', name: 'Pro Four', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.60, 0.70) },
    { accountId: 'p5', accountScopeKey: 'pro5@gmail.com', email: 'pro5@gmail.com', name: 'Pro Five', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.50, 0.60) },
    { accountId: 'p6', accountScopeKey: 'pro6@gmail.com', email: 'pro6@gmail.com', name: 'Pro Six', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.40, 0.50) },
    { accountId: 'p7', accountScopeKey: 'pro7@gmail.com', email: 'pro7@gmail.com', name: 'Pro Seven', isActive: false, hasRefreshToken: true, tierCode: 'PRO', planLabel: 'Google AI Pro', quotaSnapshot: makeSnap(0.30, 0.40) },
    { accountId: 'f9', accountScopeKey: 'free9@gmail.com', email: 'free9@gmail.com', name: 'Free Nine', isActive: false, hasRefreshToken: true, tierCode: 'FREE', planLabel: 'Free', quotaSnapshot: makeSnap(1.0, 1.0) }
  ];

  // Pro1 有历史消耗对照区间：消耗 10% 用了 1.5M Token -> 倒推满额 15M -> 剩余 90% 约剩 13.5M；
  // Pro2 无自身样本 -> 走同级 Pro 参考（满额 15M × 80% = 约剩 12M）
  const pageData = {
    lang: 'zh-CN',
    nowMs,
    autoQuotaRefreshEnabled: true,
    perTurnQuotaStatsEnabled: true,
    directBackupAccountQuotaQueryEnabled: true,
    accounts,
    activeAccount: accounts[0],
    rawQuotaIntervals: [
      {
        accountScopeKey: 'pro1@gmail.com',
        email: 'pro1@gmail.com',
        poolKey: 'shared_gemini_main',
        windowKey: '5h',
        windowShort: '5h',
        startRemainingPct: 100,
        endRemainingPct: 90,
        deltaPp: -10,
        totalTokens: 1500000,
        isReliableContinuous: true,
        hasSamplingGap: false,
        splitReason: null
      }
    ]
  };

  uiMod.renderHostAccountsPage(root, pageData);
  assert.equal(rowsBox.querySelectorAll('.ag-ac-item').length, 8, '第 1 页应显示 8 个账号');
  assert.equal(pagBox.hidden, false, '9 个账号必须显示分页栏');
  assert.equal(pageNum.textContent, '1 / 2');

  // 复现原 9 账号锁死根因：对位于第 2 页的第 9 个账号发起刷新动效（当前页找不到 DOM 行 -> barNodes.length === 0）
  const m9 = uiMod.beginAccountQuotaRefreshMotion(root, 'free9@gmail.com');
  assert.equal(m9.phase, 'waiting', '跨页无 DOM 行的账号刷新不得卡死在 draining 阶段');
  uiMod.completeAccountQuotaRefreshMotion(root, 'free9@gmail.com', { ok: true, data: pageData });
  assert.equal(root._agAcLocalState.refreshMotions.size, 0, '跨页账号刷新完成后 refreshMotions 必须清零不泄漏');

  // 即使此时正有另一个账号在刷新动画中，用户主动操作也绝不得被锁死
  uiMod.beginAccountQuotaRefreshMotion(root, 'ultra1@gmail.com');

  // 1) 点击 Pro 筛选 -> 仅展示 7 个 Pro 账号
  const proFilterBtn = root.querySelector('[data-ac-plan-filter="pro"]');
  assert.ok(proFilterBtn, '应渲染 Pro 筛选按钮');
  proFilterBtn.click();
  assert.equal(rowsBox.querySelectorAll('.ag-ac-item').length, 7, '点击 Pro 筛选后应仅展示 7 个 Pro 账号');

  // 2) 点击 Ultra 筛选 -> 仅展示 1 个 Ultra 账号
  const ultraFilterBtn = root.querySelector('[data-ac-plan-filter="ultra"]');
  assert.ok(ultraFilterBtn, '应渲染 Ultra 筛选按钮');
  ultraFilterBtn.click();
  assert.equal(rowsBox.querySelectorAll('.ag-ac-item').length, 1, '点击 Ultra 筛选后应仅展示 1 个 Ultra 账号');

  // 3) 切回全部 -> 点击下一页翻到第 2 页，展示第 9 个账号
  root.querySelector('[data-ac-plan-filter="all"]').click();
  assert.equal(pageNum.textContent, '1 / 2');
  nextBtn.click();
  assert.equal(pageNum.textContent, '2 / 2', '9 个账号点击下一页必须翻到第 2 页');
  const page2Items = rowsBox.querySelectorAll('.ag-ac-item');
  assert.equal(page2Items.length, 1);
  assert.equal(page2Items[0].getAttribute('data-account-email'), 'free9@gmail.com');
  prevBtn.click();
  assert.equal(pageNum.textContent, '1 / 2');

  // 4) 点击卡片模式 -> ag-ac-rows 必须切换为 is-cards 且表头隐藏
  cardsBtn.click();
  assert.equal(rowsBox.classList.contains('is-cards'), true, '点击卡片模式后必须挂载 is-cards 类');
  assert.equal(listHeader.style.display, 'none', '卡片模式下列表表头应隐藏');

  // 5) 核验进度条下方 Token 预估标注（历史 10% 倒推 + 同级 Pro 参考）
  const pro1Row = rowsBox.querySelectorAll('.ag-ac-item').find(el => el.getAttribute('data-account-email') === 'pro1@gmail.com');
  const pro1Bar = pro1Row.querySelector('[data-bar-key="gemini:5h"]');
  const pro1Est = pro1Bar ? pro1Bar.querySelector('.ag-ac-pool-est') : null;
  assert.ok(pro1Est, '每个额度进度条下方必须渲染 .ag-ac-pool-est 预估行');
  assert.equal(pro1Est.getAttribute('data-est-remaining-tokens'), '13500000', '已用 10% 耗 1.5M，剩余 90% 应精准倒推出 13.5M');
  assert.match(pro1Est.textContent, /约剩 13\.5M/);
  assert.match(pro1Est.textContent, /15M/);

  const pro2Row = rowsBox.querySelectorAll('.ag-ac-item').find(el => el.getAttribute('data-account-email') === 'pro2@gmail.com');
  const pro2Bar = pro2Row.querySelector('[data-bar-key="gemini:5h"]');
  const pro2Est = pro2Bar ? pro2Bar.querySelector('.ag-ac-pool-est') : null;
  assert.ok(pro2Est);
  assert.equal(pro2Est.getAttribute('data-est-remaining-tokens'), null, '无本机实测消耗的备用号严禁跨账号借用其他 Pro 基线');
  assert.match(pro2Est.textContent, /待本机消耗后倒推/);

  uiMod.abortAllAccountQuotaRefreshMotions(root);
});

test('浅色主题输入框回归：外层含状态条的无圆角容器打 composer-outer 透明化，仅内层圆角卡片轻透无直角方框', () => {
  const { doc, win } = createLiteDomEnv();
  const stage = doc.createElement('div');
  stage.__rect = { left: 240, top: 44, width: 1200, height: 856, right: 1440, bottom: 900 };

  const outerComposer = doc.createElement('div');
  outerComposer.className = 'surface-composer';
  outerComposer.style.borderRadius = '0px';
  outerComposer.style.backgroundColor = 'rgb(255, 255, 255)';
  outerComposer.__rect = { left: 420, top: 720, width: 720, height: 150, right: 1140, bottom: 870 };

  const innerCard = doc.createElement('form');
  innerCard.className = 'surface-composer-card';
  innerCard.style.borderRadius = '16px';
  innerCard.style.backgroundColor = 'rgb(255, 255, 255)';
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  innerCard.appendChild(editor);

  const statusBar = doc.createElement('div');
  statusBar.id = 'composer-status-bar';

  outerComposer.appendChild(innerCard);
  outerComposer.appendChild(statusBar);
  stage.appendChild(outerComposer);
  doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: doc,
    window: win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'full' },
    getIsLightTheme: () => true,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.setStateForTest('welcome');

  assert.equal(outerComposer.getAttribute('data-ag-dynbg-chrome'), 'composer-outer', '包裹状态条的无圆角外层必须打 composer-outer');
  assert.equal(outerComposer.getAttribute('data-ag-dynbg-surface'), 'true', '外层包装盒必须去背景底色防露方框');
  assert.equal(innerCard.getAttribute('data-ag-dynbg-chrome'), 'composer', '真正带圆角的内层卡片应打 composer');

  const styleText = doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID)?.textContent || '';
  assert.match(styleText, /html\.ag-dynbg-active\.ag-dynbg-light\s+\[data-ag-dynbg-chrome="composer-outer"\][\s\S]*?background-color:\s*transparent\s*!important/);
  assert.match(styleText, /html\.ag-dynbg-active\.ag-dynbg-light\s+\.surface-composer:not\(\[data-ag-dynbg-chrome="composer-outer"\]\):not\(\[data-ag-has-csb="true"\]\)/);
  assert.doesNotMatch(styleText, /\.surface-composer:has\(#composer-status-bar\)/);
  ctrl.dispose();
});

test('左下角与个人主页头像会员圆环回归：付费账号显示 is-paid-ring，免费/未登录隐藏，配色严格对齐官方蓝与右上淡薰衣草且无外光晕', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  assert.match(src, /id="ag-sa-avatar-ring"\s+class="sa-avatar-ring"/, '左下角头像模板必须包含会员圆环容器');
  assert.match(src, /\.sa-avatar-ring\.is-paid-ring\s*\{[\s\S]*?conic-gradient\([\s\S]*?#a9a8ff[\s\S]*?#3186ff[\s\S]*?box-shadow:\s*none;/, '左下角会员圆环必须采用纯正官方蓝与右上淡薰衣草高光且无糊状外光晕');
  assert.match(src, /:host\(\[data-theme="light"\]\)\s+\.sa-avatar-ring\.is-paid-ring/, '必须提供浅色主题会员圆环规则');
  assert.match(src, /\.sa-avatar-ring\.is-paid-ring\s+\.sa-avatar-ring-gap/, '必须提供圆环内圈干净间隙');
  assert.match(insightsSrc, /\.ag-ph-avatar-ring\.is-paid-ring\s*\{[\s\S]*?conic-gradient\([\s\S]*?#a9a8ff[\s\S]*?#3186ff[\s\S]*?box-shadow:\s*none;/, '个人主页大头像圆环必须同步对齐官方配方且无外光晕');

  // 验证真实 render() 切换付费与免费账号时 data-paid-ring 状态同步
  const { doc, win } = createLiteDomEnv();
  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = doc;
  global.window = win;
  try {
    let curAccounts = [
      { email: 'nan@gmail.com', name: 'nan C', isActive: true, tierCode: 'ULTRA_20X', planLabel: 'Google AI Ultra 20x' }
    ];
    const origCreate = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
      const el = origCreate(tag);
      Object.defineProperty(el, 'innerHTML', {
        get() { return el._innerHTML || ''; },
        set(html) {
          el._innerHTML = String(html || '');
          el.children = [];
          if (el._innerHTML.includes('ag-sa-avatar-ring')) {
            const anchor = origCreate('div'); anchor.id = 'ag-sa-anchor';
            const trig = origCreate('div'); trig.id = 'ag-sa-trigger';
            const avBtn = origCreate('button'); avBtn.id = 'ag-sa-avatar-btn';
            const avRing = origCreate('span'); avRing.id = 'ag-sa-avatar-ring'; avRing.className = 'sa-avatar-ring';
            const av = origCreate('span'); av.id = 'ag-sa-avatar'; av.className = 'sa-avatar';
            const avTxt = origCreate('span'); avTxt.id = 'ag-sa-avatar-text';
            const dot = origCreate('span'); dot.id = 'ag-sa-status-dot';
            av.appendChild(avTxt);
            avRing.appendChild(av);
            avRing.appendChild(dot);
            avBtn.appendChild(avRing);
            anchor.appendChild(avBtn);
            anchor.appendChild(trig);
            el.appendChild(anchor);
          } else if (el._innerHTML.includes('ag-sa-popover')) {
            const pop = origCreate('div'); pop.id = 'ag-sa-popover';
            const bSet = origCreate('button'); bSet.id = 'ag-sa-act-settings';
            pop.appendChild(bSet);
            el.appendChild(pop);
          }
        }
      });
      el.attachShadow = () => {
        const sr = origCreate('shadow-root');
        el.shadowRoot = sr;
        return sr;
      };
      return el;
    };

    const sidebarFooter = doc.createElement('div');
    sidebarFooter.__rect = { left: 0, top: 680, width: 240, height: 48, right: 240, bottom: 728 };
    const nativeSettingsBtn = doc.createElement('button');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    sidebarFooter.appendChild(nativeSettingsBtn);
    doc.body.appendChild(sidebarFooter);

    const ctrl = sidebarAcctMod.createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        accounts: curAccounts,
        activeAccount: curAccounts[0] || null,
        quotaView: null,
        hideEmail: false,
        busy: false
      })
    });
    assert.equal(ctrl.start({ watchDom: false }), true);
    ctrl.render(true);

    const sr = ctrl.getShadowRoot();
    const ringEl = sr.getElementById('ag-sa-avatar-ring');
    assert.equal(ringEl.getAttribute('data-paid-ring'), 'true', '20x ULTRA 付费账号必须点亮左下角会员圆环');
    assert.equal(ringEl.classList.contains('is-paid-ring'), true);

    curAccounts = [{ email: 'free@gmail.com', name: 'Free User', isActive: true, tierCode: 'FREE', planLabel: 'Free' }];
    ctrl.render(true);
    assert.equal(ringEl.getAttribute('data-paid-ring'), 'false', 'Free 账号不应点亮付费会员圆环');
    assert.equal(ringEl.classList.contains('is-paid-ring'), false);

    ctrl.dispose();
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('侧栏已置顶图钉回归：非悬停隐藏图钉，悬停显现柔和灰色填充图钉支持取消置顶', () => {
  const { doc, win } = createLiteDomEnv();
  const ctrl = quickPinMod.createSidebarQuickPinController({ document: doc, window: win, lang: 'zh-CN' });
  ctrl.start();
  const css = doc.getElementById(quickPinMod.QUICK_PIN_STYLE_ID)?.textContent || '';
  assert.match(css, /button\[data-ag-quick-pin="true"\]\s*\{[\s\S]*?color:\s*#83868a\s*!important;/, '图钉默认应使用柔和中性灰而非纯黑');
  assert.match(css, /\[data-pinned="true"\]:not\(:hover\):not\(:focus-within\)\s+\.agy-row-actions\s*\{[\s\S]*?opacity:\s*0\s*!important/);
  assert.match(css, /\[data-pinned="true"\]:hover\s+\.agy-row-actions[\s\S]*?opacity:\s*1\s*!important/);
  ctrl.dispose();
});

test('打开设置弹窗期间状态胶囊与分享按钮常驻显示，且设置页已暴露分享位置 4 预设与文字开关', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  const nsSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/context-settings-ui.js'), 'utf8');
  assert.doesNotMatch(mainSrc, /isConversationActive:\s*\(\)\s*=>\s*\{[\s\S]{0,280}hostSettingsModalOpen/, '打开设置弹窗时不得卸载分享按钮');
  assert.doesNotMatch(mainSrc, /function isConversationViewForStatusPill\(\)\s*\{[\s\S]{0,260}hostSettingsModalOpen/, '打开设置弹窗时不得卸载状态胶囊');
  assert.doesNotMatch(mainSrc, /&& !sessionViewsFullPageActive\(\)\s*\n\s*&& !hostSettingsModalOpen/, '状态胶囊快速路径不得因打开设置弹窗失活');
  assert.match(nsSrc, /data-ag-ns-seg="shareButtonPosition"/);
  assert.match(nsSrc, /data-val="top-right"[\s\S]*?data-val="top-left"[\s\S]*?data-val="bottom-right"[\s\S]*?data-val="bottom-left"/);
  assert.match(nsSrc, /data-ag-ns-switch="shareButtonShowLabel"/);
});

test('Issue #207 底部对话框防错位防悬浮回归：不覆写宿主非 static 定位、拒绝脱离流锚点、滚动内边距不重复累加', () => {
  const dynSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/dynamic-bg.js'), 'utf8');
  const npAlignMod = require('../src/renderer/next-prompt-alignment.js');
  const npSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/next-prompt.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');

  // 1. dynamic-bg.js 不得对 [data-ag-dynbg-stage-content="true"] 强制 position: relative，仅针对原本为 static 的舞台补位
  assert.doesNotMatch(
    dynSrc,
    /html\.ag-dynbg-active\s+\[data-ag-dynbg-stage-content="true"\]\s*\{\s*position:\s*relative/,
    'dynamic-bg 不得无条件覆写绝对定位/固定定位舞台的 position'
  );
  assert.match(dynSrc, /html\.ag-dynbg-active\s+\[data-ag-dynbg-stage-static="true"\]\s*\{\s*position:\s*relative;/);

  // 2. next-prompt-alignment.js 与 next-prompt.js 不得用 position: relative !important 覆盖宿主定位
  assert.doesNotMatch(npAlignMod.ALIGNED_GHOST_CSS, /position:\s*relative\s*!important/);
  assert.doesNotMatch(npSrc, /position:\s*relative\s*!important/);

  // 3. main.js isValidComposerMountHost 拒绝脱离文档流的 absolute/fixed 节点并阻止向上爬入含滚动消息流的容器
  assert.match(mainSrc, /const COMPOSER_NON_HOST_CONTENT_SELECTOR\s*=.*autoscroll-viewport/);
  assert.match(mainSrc, /if\s*\(cPos === 'absolute' \|\| cPos === 'fixed'\)\s*\{\s*return false;\s*\}/);

  // 4. main.js applySessionViewsContentInset 记录原始 padding 防止重入叠层 calc，且排除 composer 容器
  assert.match(mainSrc, /data-om-inset-orig-pt/);
  assert.match(mainSrc, /k\.closest\?\.\('\.surface-composer, \[data-testid="composer"\], #ag-context-meter'\)/);

  // 5. dynamic-bg 运行时验证：当 stageEl 本身是 position: absolute 时绝不打上 data-ag-dynbg-stage-static，原本为 static 才补位
  const { doc, win } = createLiteDomEnv();
  const stage = doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.style.position = 'absolute';
  stage.style.backgroundColor = 'rgb(20, 22, 28)';
  stage.__rect = { left: 260, top: 44, width: 960, height: 760, right: 1220, bottom: 804 };
  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  composer.__rect = { left: 320, top: 680, width: 840, height: 96, right: 1160, bottom: 776 };
  stage.appendChild(composer);
  doc.body.appendChild(stage);

  const bgCtrl = dynamicBgMod.createDynamicBgController({
    document: doc,
    window: win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'canvas' },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  bgCtrl.start();
  bgCtrl.setStateForTest('thinking');
  assert.equal(stage.getAttribute('data-ag-dynbg-stage-content'), 'true');
  assert.equal(stage.getAttribute('data-ag-dynbg-stage-static'), null, '本身为 absolute 定位的舞台容器绝不能被强制标记为 static 覆写为 relative');

  stage.style.position = 'static';
  bgCtrl.syncTargets();
  assert.equal(stage.getAttribute('data-ag-dynbg-stage-static'), 'true', '原本为 static 定位的舞台容器才应补 position: relative');
  bgCtrl.dispose();
  assert.equal(stage.getAttribute('data-ag-dynbg-stage-static'), null, 'dispose 时必须清理 data-ag-dynbg-stage-static');
});

test('Issue #208 回归：8 个面板布尔开关顶层提交可持久化到 custom_plan_v1.json 并在重启后读回', () => {
  const { savePluginSettings, getPluginSettings } = require('../lib/meter-collector');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue208-'));
  const expectedDefaults = {
    sessionStatusPillEnabled: false,
    rightPaneNativePopoverEntry: true,
    rightPaneShowRecentTurns: true,
    sidebarStatusIconEnabled: false,
    sidebarStatusReserveSpace: false,
    sidebarStatusFilterBarEnabled: false,
    sidebarStatusRememberFilter: false,
    fileLinkContextMenuEnabled: true
  };
  try {
    // 1. 初始默认值应与前端约定一致
    const initial = getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.ok, true);
    for (const [key, defVal] of Object.entries(expectedDefaults)) {
      assert.equal(initial[key], defVal, `初始默认值不匹配: ${key}`);
    }

    // 2. 逐项模拟前端 persistBooleanPreferenceToggle 仅提交顶层平铺字段，确认写入磁盘且可跨读取保留
    for (const [key, defVal] of Object.entries(expectedDefaults)) {
      const flipped = !defVal;
      const saveRes = savePluginSettings({ [key]: flipped }, { agDir: tmpDir });
      assert.equal(saveRes.ok, true, `保存失败: ${key}`);
      const reloaded = getPluginSettings({ agDir: tmpDir });
      assert.equal(reloaded.ok, true);
      assert.equal(reloaded[key], flipped, `顶层返回值未持久化: ${key}`);
      assert.equal(reloaded.uiPreferences[key], flipped, `uiPreferences 未持久化: ${key}`);
    }

    // 3. 校验磁盘上的 custom_plan_v1.json 确实包含所有 8 个字段
    const persistedJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'custom_plan_v1.json'), 'utf8'));
    for (const [key, defVal] of Object.entries(expectedDefaults)) {
      assert.equal(persistedJson.uiPreferences[key], !defVal, `磁盘配置文件缺失或值错误: ${key}`);
    }

    // 4. 全部切回原值后同样可正确持久化
    for (const [key, defVal] of Object.entries(expectedDefaults)) {
      const restoreRes = savePluginSettings({ [key]: defVal }, { agDir: tmpDir });
      assert.equal(restoreRes.ok, true);
      const restored = getPluginSettings({ agDir: tmpDir });
      assert.equal(restored[key], defVal, `恢复原值未持久化: ${key}`);
      assert.equal(restored.uiPreferences[key], defVal, `uiPreferences 恢复原值失败: ${key}`);
    }

    // 5. 静态防回归：src/renderer/main.js 中所有 persistBooleanPreferenceToggle 的 payloadKey 均应被 meter-collector.js 接住
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
    const collectorSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
    const togglePayloadKeys = new Set();
    const callRe = /persistBooleanPreferenceToggle\(\{[\s\S]{0,400}?payloadKey:\s*['"]([A-Za-z0-9_]+)['"]/g;
    let m;
    while ((m = callRe.exec(mainSrc)) !== null) {
      togglePayloadKeys.add(m[1]);
    }
    assert.ok(togglePayloadKeys.size >= 8, '应能扫描到 persistBooleanPreferenceToggle 的 payloadKey');
    for (const key of togglePayloadKeys) {
      assert.match(
        collectorSrc,
        new RegExp(`payload\\.${key}\\b`),
        `meter-collector.js 的 savePluginSettings 未处理顶层布尔字段: ${key}`
      );
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

test('Issue #208 同源加固：themeMode / auxCoexistMode / shareButton* 顶层平铺提交可持久化并过滤非法值', () => {
  const { savePluginSettings, getPluginSettings } = require('../lib/meter-collector');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue208-extra-'));
  try {
    const initial = getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.ok, true);
    assert.equal(initial.themeMode, 'auto');
    assert.equal(initial.auxCoexistMode, 'tab');
    assert.equal(initial.shareButtonPosition, 'off');
    assert.equal(initial.shareButtonShowLabel, false);

    // 1. 仅提交顶层平铺字段（模拟 colors.js:1229 与 main.js:10506）
    assert.equal(savePluginSettings({ themeMode: 'dark' }, { agDir: tmpDir }).ok, true);
    assert.equal(savePluginSettings({ auxViewTab: 'both', auxCoexistMode: 'split' }, { agDir: tmpDir }).ok, true);
    assert.equal(savePluginSettings({ shareButtonPosition: 'bottom-left', shareButtonShowLabel: true }, { agDir: tmpDir }).ok, true);

    const reloaded = getPluginSettings({ agDir: tmpDir });
    assert.equal(reloaded.themeMode, 'dark');
    assert.equal(reloaded.uiPreferences.themeMode, 'dark');
    assert.equal(reloaded.auxCoexistMode, 'split');
    assert.equal(reloaded.uiPreferences.auxCoexistMode, 'split');
    assert.equal(reloaded.shareButtonPosition, 'bottom-left');
    assert.equal(reloaded.shareButtonShowLabel, true);

    const persistedJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(persistedJson.uiPreferences.themeMode, 'dark');
    assert.equal(persistedJson.uiPreferences.auxCoexistMode, 'split');
    assert.equal(persistedJson.uiPreferences.shareButtonPosition, 'bottom-left');
    assert.equal(persistedJson.uiPreferences.shareButtonShowLabel, true);

    // 2. 非法枚举值不得污染已持久化配置
    assert.equal(savePluginSettings({ themeMode: 'neon', uiPreferences: { themeMode: 'neon', auxCoexistMode: 'invalid' } }, { agDir: tmpDir }).ok, true);
    const afterInvalid = getPluginSettings({ agDir: tmpDir });
    assert.equal(afterInvalid.themeMode, 'dark');
    assert.equal(afterInvalid.auxCoexistMode, 'split');
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
