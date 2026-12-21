'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const starBadgeBackend = require('../lib/meter-star-badge.js');
const collector = require('../lib/meter-collector.js');
const liveHost = require('../lib/live-host.js');
const modularInstaller = require('../lib/modular-installer.js');
const hostTransport = require('../src/renderer/host-transport.js');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const starBadgeUi = require('../src/renderer/star-founder-badge.js');

function createTempSettingsPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-badge-test-'));
  return {
    dir,
    settingsPath: path.join(dir, 'custom_plan_v1.json'),
    cleanup() {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
    }
  };
}

function createMockGithubServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        handler(req, res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: err.message }));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
  });
}

function createMiniDom() {
  const doc = {
    hidden: false,
    elementsById: new Map(),
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const listeners = new Map();
      const el = {
        nodeType: 1,
        tagName: String(tag || 'DIV').toUpperCase(),
        parentElement: null,
        children: [],
        hidden: false,
        disabled: false,
        value: '',
        title: '',
        placeholder: '',
        type: '',
        style: {},
        _textContent: '',
        get id() { return attrs.get('id') || ''; },
        set id(v) {
          const prev = attrs.get('id');
          if (prev && doc.elementsById.get(prev) === el) doc.elementsById.delete(prev);
          attrs.set('id', String(v || ''));
          if (v) doc.elementsById.set(String(v), el);
        },
        get className() { return Array.from(classes).join(' '); },
        set className(v) {
          classes.clear();
          String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        classList: {
          add(...cs) { cs.forEach((c) => classes.add(c)); },
          remove(...cs) { cs.forEach((c) => classes.delete(c)); },
          contains(c) { return classes.has(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c); else classes.delete(c);
            return Boolean(force);
          }
        },
        get textContent() {
          if (!el.children.length) return el._textContent;
          return el._textContent + el.children.map((c) => c.textContent).join('');
        },
        set textContent(v) {
          el._textContent = String(v ?? '');
          el.children = [];
        },
        get innerHTML() { return el._innerHTML || ''; },
        set innerHTML(v) {
          el._innerHTML = String(v ?? '');
          el.children = [];
          el._textContent = '';
        },
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        setAttribute(k, v) {
          attrs.set(String(k), String(v));
          if (k === 'id' && v) doc.elementsById.set(String(v), el);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        hasAttribute(k) { return attrs.has(String(k)); },
        removeAttribute(k) { attrs.delete(String(k)); },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          el.children.push(child);
          return child;
        },
        insertBefore(child, ref) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          const idx = ref ? el.children.indexOf(ref) : -1;
          if (idx >= 0) el.children.splice(idx, 0, child);
          else el.children.push(child);
          return child;
        },
        remove() {
          if (!el.parentElement) return;
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        },
        addEventListener(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        click() {
          if (el.disabled) return;
          const fns = listeners.get('click') || [];
          fns.forEach((fn) => fn({ target: el, stopPropagation() {}, preventDefault() {} }));
        },
        focus() { doc.activeElement = el; },
        select() {},
        scrollIntoView() { el._scrolledIntoView = true; },
        querySelector(sel) {
          const all = [];
          const walk = (n) => {
            for (const c of n.children || []) {
              all.push(c);
              walk(c);
            }
          };
          walk(el);
          const matchOne = (node, s) => {
            if (s.startsWith('#')) return node.id === s.slice(1);
            if (s.startsWith('.')) return node.classList.contains(s.slice(1));
            const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
            if (attrMatch) return node.getAttribute(attrMatch[1]) === attrMatch[2];
            if (s === 'input.ag-star-input') return node.tagName === 'INPUT' && node.classList.contains('ag-star-input');
            return false;
          };
          if (sel.includes(' ')) {
            const parts = sel.split(/\s+/).filter(Boolean);
            return all.find((n) => matchOne(n, parts[parts.length - 1])) || null;
          }
          return all.find((n) => matchOne(n, sel)) || null;
        }
      };
      return el;
    },
    getElementById(id) {
      return doc.elementsById.get(id) || null;
    }
  };
  return doc;
}

test('1. 未 Star 账号验证被拒并返回仓库引导，且拒绝非法用户名与 404 不存在用户', async () => {
  const tmp = createTempSettingsPath();
  const seenRequests = [];
  const srv = await createMockGithubServer((req, res) => {
    seenRequests.push({
      url: req.url,
      accept: req.headers.accept,
      ua: req.headers['user-agent']
    });
    if (req.url.startsWith('/users/unstarred-user/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: '2026-12-20T00:00:00Z', repo: { full_name: 'other/repo-a' } },
        { starred_at: '2026-12-19T00:00:00Z', repo: { full_name: 'other/repo-b' } }
      ]));
      return;
    }
    if (req.url.startsWith('/users/ghost-missing/starred')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{}');
  });

  try {
    // 非法用户名拦截
    const invalidRes = await collector.verifyStarBadgeAsync(
      { username: '-bad--name-' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl }
    );
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.reason, 'invalid_username');

    // 不存在的 GitHub 用户 (404)
    const missingRes = await collector.verifyStarBadgeAsync(
      { username: 'ghost-missing' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl }
    );
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.reason, 'user_not_found');

    // 未 Star 用户返回仓库引导
    const notStarred = await collector.verifyStarBadgeAsync(
      { username: 'unstarred-user' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl }
    );
    assert.equal(notStarred.ok, false);
    assert.equal(notStarred.reason, 'not_starred');
    assert.equal(notStarred.repoUrl, starBadgeBackend.STAR_BADGE_REPO_URL);

    // 核实请求头符合免 OAuth 实测协议
    const starredReq = seenRequests.find((r) => r.url.includes('/users/unstarred-user/starred'));
    assert.ok(starredReq);
    assert.equal(starredReq.accept, 'application/vnd.github.star+json');
    assert.equal(starredReq.ua, 'Antigravity-Context-Viewer');

    // 未领取态下，强行尝试保存 founderThemeActive 或 founders-gold 流光预设必须保持锁定
    collector.savePluginSettings({
      starBadge: { founderThemeActive: true },
      composerGlow: { enabled: true, colorPreset: 'founders-gold' }
    }, { settingsPath: tmp.settingsPath });
    const afterSave = collector.getPluginSettings({ settingsPath: tmp.settingsPath });
    assert.equal(afterSave.starBadge.claimed, false);
    assert.equal(afterSave.starBadge.founderThemeActive, false);
    assert.notEqual(afterSave.composerGlow.colorPreset, 'founders-gold');
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('2. 已 Star 新账号领取成功、编号锁定、<=5000 创始金徽章显示、专属流光金主题与输入框预设解锁可切换', async () => {
  const tmp = createTempSettingsPath();
  const nowMs = Date.parse('2026-12-22T02:00:00Z');
  const recentStarIso = new Date(nowMs - 2 * 3600 * 1000).toISOString(); // 2 小时前（<= 36h）

  const srv = await createMockGithubServer((req, res) => {
    if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: 3201 }));
      return;
    }
    if (req.url.startsWith('/users/elvis-founder/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: recentStarIso, repo: { full_name: 'elviscjn-cjn/antigravity-context-viewer' } }
      ]));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    const res = await collector.verifyStarBadgeAsync(
      { username: 'elvis-founder' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl, nowMs }
    );
    assert.equal(res.ok, true);
    assert.equal(res.alreadyClaimed, false);
    assert.equal(res.badgeNumber, 3201);
    assert.equal(res.tier, 'founder');
    assert.equal(res.starBadge.claimed, true);
    assert.equal(res.starBadge.badgeNumber, 3201);
    assert.equal(res.starBadge.tier, 'founder');

    // 前端视图模型显示创始成员金色徽章
    const zhT = (k, p) => {
      const map = { 'starBadge.badge.founder': '✦ 创始成员 #{num}' };
      return (map[k] || k).replace('{num}', p?.num ?? '');
    };
    const vm = starBadgeUi.buildStarBadgeViewModel(res.starBadge, { t: zhT });
    assert.equal(vm.mode, 'claimed');
    assert.equal(vm.isFounder, true);
    assert.equal(vm.badgeLabel, '✦ 创始成员 #3201');

    // 解锁后可以自由开关专属流光金主题与输入框 founders-gold 预设
    collector.savePluginSettings({
      starBadge: { founderThemeActive: true },
      composerGlow: { enabled: true, colorPreset: 'founders-gold' }
    }, { settingsPath: tmp.settingsPath });
    const loadedOn = collector.getPluginSettings({ settingsPath: tmp.settingsPath });
    assert.equal(loadedOn.starBadge.founderThemeActive, true);
    assert.equal(loadedOn.starBadge.badgeNumber, 3201);
    assert.equal(loadedOn.composerGlow.colorPreset, 'founders-gold');

    // DOM 主题属性挂载与后台暂停验证
    const doc = createMiniDom();
    const hostNode = doc.createElement('div');
    const panelNode = doc.createElement('section');
    assert.equal(starBadgeUi.applyFounderGoldThemeAttrs([hostNode, panelNode], loadedOn.starBadge, { document: doc }), true);
    assert.equal(hostNode.getAttribute('data-founder-gold-theme'), 'true');
    assert.equal(panelNode.getAttribute('data-founder-gold-theme'), 'true');
    assert.equal(hostNode.hasAttribute('data-founder-gold-paused'), false);

    // document.hidden 时自动挂载暂停属性
    doc.hidden = true;
    starBadgeUi.applyFounderGoldThemeAttrs([hostNode, panelNode], loadedOn.starBadge, { document: doc });
    assert.equal(hostNode.getAttribute('data-founder-gold-paused'), 'true');

    // 关闭专属主题后干净卸载
    collector.savePluginSettings({ starBadge: { founderThemeActive: false } }, { settingsPath: tmp.settingsPath });
    const loadedOff = collector.getPluginSettings({ settingsPath: tmp.settingsPath });
    assert.equal(loadedOff.starBadge.founderThemeActive, false);
    assert.equal(loadedOff.starBadge.claimed, true);
    assert.equal(loadedOff.starBadge.badgeNumber, 3201);
    assert.equal(starBadgeUi.applyFounderGoldThemeAttrs([hostNode, panelNode], loadedOff.starBadge, { document: doc }), false);
    assert.equal(hostNode.hasAttribute('data-founder-gold-theme'), false);

    // 输入框流光 founders-gold 预设 CSS 与配置校验
    const glowCfg = composerGlowMod.normalizeComposerGlowConfig({ enabled: true, colorPreset: 'founders-gold' });
    assert.equal(glowCfg.colorPreset, 'founders-gold');
    const goldSpec = composerGlowMod.buildSpectrumGradientCss(glowCfg.weights, 'founders-gold');
    assert.ok(goldSpec.includes('#F5C451') && goldSpec.includes('#A86B14'));
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('3. 历史早期 starred_at 老用户按幂次曲线估算编号且永久锁定（仓库涨至 6,000 后编号不变）', async () => {
  const tmp = createTempSettingsPath();
  const nowMs = Date.parse('2026-12-22T00:00:00Z');
  const oldStarIso = '2026-11-25T00:00:00Z'; // 远早于 36 小时
  let liveStars = 3500;

  const srv = await createMockGithubServer((req, res) => {
    if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: liveStars }));
      return;
    }
    if (req.url.startsWith('/users/early-og/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: oldStarIso, repo: { full_name: 'elviscjn-cjn/antigravity-context-viewer' } }
      ]));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    const first = await collector.verifyStarBadgeAsync(
      { username: 'early-og' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl, nowMs }
    );
    assert.equal(first.ok, true);
    assert.equal(first.estimatedFromHistory, true);

    // 核验公式精确一致性
    const t0 = Date.parse('2026-11-09T00:00:00Z');
    const tStar = Date.parse(oldStarIso);
    const r = Math.min(0.99, Math.max(0.01, (tStar - t0) / (nowMs - t0)));
    const expectedNum = Math.max(1, Math.min(3500, Math.round(3500 * Math.pow(r, 1.35))));
    assert.equal(first.badgeNumber, expectedNum);
    assert.ok(first.badgeNumber < 3500 && first.badgeNumber >= 1);
    assert.equal(first.tier, 'founder');

    // 后续仓库总 Star 涨到 6,000，且超过 6 小时缓存再次验证同账号：原编号必须纹丝不动
    liveStars = 6000;
    const second = await collector.verifyStarBadgeAsync(
      { username: 'EARLY-OG' }, // 大小写不敏感匹配同一账号
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl, nowMs: nowMs + 8 * 3600 * 1000 }
    );
    assert.equal(second.ok, true);
    assert.equal(second.alreadyClaimed, true);
    assert.equal(second.badgeNumber, expectedNum);
    assert.equal(second.tier, 'founder');
    assert.equal(second.starBadge.badgeNumber, expectedNum);
    assert.equal(second.starBadge.cachedStars, 6000);
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('4. 超过 5,000 Star 后新领取用户分档为 early 普通早期成员徽章', async () => {
  const tmp = createTempSettingsPath();
  const nowMs = Date.parse('2026-12-22T02:00:00Z');
  const recentStarIso = new Date(nowMs - 30 * 60 * 1000).toISOString();

  const srv = await createMockGithubServer((req, res) => {
    if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: 5120 }));
      return;
    }
    if (req.url.startsWith('/users/late-early-user/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: recentStarIso, repo: { full_name: 'elviscjn-cjn/antigravity-context-viewer' } }
      ]));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    const res = await collector.verifyStarBadgeAsync(
      { username: 'late-early-user' },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl, nowMs }
    );
    assert.equal(res.ok, true);
    assert.equal(res.badgeNumber, 5120);
    assert.equal(res.tier, 'early');

    const zhT = (k, p) => (k === 'starBadge.badge.early' ? `◈ 早期成员 #${p.num}` : k);
    const vm = starBadgeUi.buildStarBadgeViewModel(res.starBadge, { t: zhT });
    assert.equal(vm.mode, 'claimed');
    assert.equal(vm.isFounder, false);
    assert.equal(vm.badgeLabel, '◈ 早期成员 #5120');
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('5. 重启后（重新加载 collector 与 renderer）徽章编号与专属流光金主题完整保持', async () => {
  const tmp = createTempSettingsPath();
  const nowMs = Date.parse('2026-12-22T02:00:00Z');
  const recentStarIso = new Date(nowMs - 10 * 60 * 1000).toISOString();

  const srv = await createMockGithubServer((req, res) => {
    if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: 3456 }));
      return;
    }
    if (req.url.startsWith('/users/persist-hero/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: recentStarIso, repo: { full_name: 'elviscjn-cjn/antigravity-context-viewer' } }
      ]));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    const claimRes = await collector.verifyStarBadgeAsync(
      { username: 'persist-hero', activateTheme: true },
      { settingsPath: tmp.settingsPath, apiBaseUrl: srv.baseUrl, nowMs }
    );
    assert.equal(claimRes.ok, true);
    assert.equal(claimRes.starBadge.badgeNumber, 3456);
    assert.equal(claimRes.starBadge.founderThemeActive, true);

    // 模拟完整重启：清除 require 缓存后重新加载模块
    const collectorPath = require.resolve('../lib/meter-collector.js');
    const starModPath = require.resolve('../lib/meter-star-badge.js');
    const uiModPath = require.resolve('../src/renderer/star-founder-badge.js');
    delete require.cache[collectorPath];
    delete require.cache[starModPath];
    delete require.cache[uiModPath];

    const reloadedCollector = require('../lib/meter-collector.js');
    const reloadedUi = require('../src/renderer/star-founder-badge.js');

    const restored = reloadedCollector.getPluginSettings({ settingsPath: tmp.settingsPath });
    assert.equal(restored.starBadge.claimed, true);
    assert.equal(restored.starBadge.username, 'persist-hero');
    assert.equal(restored.starBadge.badgeNumber, 3456);
    assert.equal(restored.starBadge.tier, 'founder');
    assert.equal(restored.starBadge.founderThemeActive, true);

    const doc = createMiniDom();
    const hostNode = doc.createElement('div');
    assert.equal(reloadedUi.applyFounderGoldThemeAttrs([hostNode], restored.starBadge, { document: doc }), true);
    assert.equal(hostNode.getAttribute('data-founder-gold-theme'), 'true');
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('6. 6 小时缓存命中零请求；离线断网与 403 限流静默降级零弹窗，无缓存时不显示假数字', async () => {
  const tmpWithCache = createTempSettingsPath();
  const tmpEmpty = createTempSettingsPath();
  const t0 = Date.parse('2026-12-22T00:00:00Z');
  let repoHits = 0;
  let serverMode = 'ok';

  const srv = await createMockGithubServer((req, res) => {
    if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer') {
      repoHits += 1;
      if (serverMode === 'rate_limit') {
        res.writeHead(403, {
          'Content-Type': 'application/json',
          'X-RateLimit-Reset': String(Math.floor((t0 + 9 * 3600 * 1000) / 1000))
        });
        res.end(JSON.stringify({ message: 'API rate limit exceeded' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: 3200 }));
      return;
    }
    if (req.url.startsWith('/users/rate-limited-user/starred')) {
      res.writeHead(403, {
        'Content-Type': 'application/json',
        'X-RateLimit-Reset': String(Math.floor((t0 + 9 * 3600 * 1000) / 1000))
      });
      res.end(JSON.stringify({ message: 'API rate limit exceeded' }));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    // 首次拉取并写入 6 小时缓存
    const s1 = await collector.getStarBadgeStatusAsync({
      settingsPath: tmpWithCache.settingsPath,
      apiBaseUrl: srv.baseUrl,
      nowMs: t0
    });
    assert.equal(s1.ok, true);
    assert.equal(s1.fromCache, false);
    assert.equal(s1.totalStars, 3200);
    assert.equal(s1.remainingFounderSlots, 1800);
    assert.equal(repoHits, 1);

    // 2 小时后仍在 6 小时窗口内：必须直接命中缓存，0 网络请求
    const s2 = await collector.getStarBadgeStatusAsync({
      settingsPath: tmpWithCache.settingsPath,
      apiBaseUrl: srv.baseUrl,
      nowMs: t0 + 2 * 3600 * 1000
    });
    assert.equal(s2.ok, true);
    assert.equal(s2.fromCache, true);
    assert.equal(s2.totalStars, 3200);
    assert.equal(repoHits, 1);

    // 7 小时后缓存过期且遇 403 限流：静默降级沿用旧缓存，不抛错
    serverMode = 'rate_limit';
    const s3 = await collector.getStarBadgeStatusAsync({
      settingsPath: tmpWithCache.settingsPath,
      apiBaseUrl: srv.baseUrl,
      nowMs: t0 + 7 * 3600 * 1000
    });
    assert.equal(s3.ok, true);
    assert.equal(s3.degraded, true);
    assert.equal(s3.rateLimited, true);
    assert.equal(s3.totalStars, 3200);
    assert.equal(repoHits, 2);

    // 验证接口遇到 403 返回结构化 rate_limited，静默不抛异常
    const verify403 = await collector.verifyStarBadgeAsync(
      { username: 'rate-limited-user' },
      { settingsPath: tmpWithCache.settingsPath, apiBaseUrl: srv.baseUrl, nowMs: t0 + 7 * 3600 * 1000 }
    );
    assert.equal(verify403.ok, false);
    assert.equal(verify403.reason, 'rate_limited');
    assert.ok(verify403.resetAt);

    // 全新空目录离线断网：静默降级且 cachedStars === null，前端不显假数字
    const sOffline = await collector.getStarBadgeStatusAsync({
      settingsPath: tmpEmpty.settingsPath,
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
      nowMs: t0
    });
    assert.equal(sOffline.ok, true);
    assert.equal(sOffline.degraded, true);
    assert.equal(sOffline.totalStars, null);
    assert.equal(sOffline.remainingFounderSlots, null);

    const offlineVm = starBadgeUi.buildStarBadgeViewModel(sOffline.starBadge, {
      t: (k) => (k === 'starBadge.corner.offline' ? '★ GitHub · 早期徽章' : k)
    });
    assert.equal(offlineVm.mode, 'unclaimed-offline');
    assert.equal(offlineVm.hasNumericCount, false);
    assert.equal(offlineVm.showProgress, false);
    assert.equal(offlineVm.starsLabel, '★ GitHub · 早期徽章');
    assert.equal(/\d/.test(offlineVm.starsLabel), false, '离线无缓存时绝不能显示任何假数字');
  } finally {
    await srv.close();
    tmpWithCache.cleanup();
    tmpEmpty.cleanup();
  }
});

test('7. 顶栏紧凑胶囊、内联领取条与设置页“跳转有返回”交互闭环验证', () => {
  const doc = createMiniDom();
  const shadow = doc.createElement('div');
  const panel = doc.createElement('section');
  panel.id = 'panel';
  const hdr = doc.createElement('div');
  hdr.className = 'panel-header-bar';
  const actions = doc.createElement('div');
  actions.className = 'panel-header-actions';
  const ghBtn = doc.createElement('button');
  ghBtn.id = 'btn-github-repo';
  actions.appendChild(ghBtn);
  hdr.appendChild(actions);
  panel.appendChild(hdr);
  shadow.appendChild(panel);
  shadow.getElementById = (id) => doc.getElementById(id);

  let openedRepoCount = 0;
  let verifyUser = null;
  let toggledThemeCount = 0;
  const ctrl = starBadgeUi.createStarBadgePanelController({
    document: doc,
    shadow,
    t: (k, p) => {
      const d = {
        'starBadge.corner.progress': '★ {stars} / {limit}',
        'starBadge.corner.remaining': '创始成员金徽章剩余 {rem} 枚',
        'starBadge.corner.remainingCompact': '★ {stars} · 余 {rem} 枚',
        'starBadge.corner.distance': '距离 {limit} 还差 {rem}',
        'starBadge.badge.founder': '✦ 创始成员 #{num}',
        'starBadge.card.title': '早期成员徽章与专属主题'
      };
      let s = d[k] || k;
      if (p) for (const [pk, pv] of Object.entries(p)) s = s.replace(`{${pk}}`, String(pv));
      return s;
    },
    initialBadge: { cachedStars: 3200, cachedAt: Date.now() },
    onOpenRepo: () => { openedRepoCount += 1; },
    onVerify: (p) => { verifyUser = p.username; },
    onToggleTheme: () => { toggledThemeCount += 1; }
  });

  ctrl.render({ cachedStars: 3200, cachedAt: Date.now() });
  const starsBtn = panel.querySelector('[data-testid="ag-star-corner-stars-btn"]');
  const claimBtn = panel.querySelector('[data-testid="ag-star-corner-claim-btn"]');
  const inlineBar = doc.getElementById('ag-star-inline-bar');
  assert.ok(starsBtn && claimBtn && inlineBar);
  assert.equal(inlineBar.hidden, true);

  // 点击左侧 ★ 数字直接打开 GitHub 仓库，不展开内联条
  starsBtn.click();
  assert.equal(openedRepoCount, 1);
  assert.equal(inlineBar.hidden, true);

  // 点击右侧 剩余/领取 在面板顶部原地展开极克制内联领取条
  claimBtn.click();
  assert.equal(inlineBar.hidden, false);
  const inlineInput = inlineBar.querySelector('[data-testid="ag-star-inline-username"]');
  const inlineVerify = inlineBar.querySelector('[data-testid="ag-star-inline-verify"]');
  inlineInput.value = 'demo-user';
  inlineVerify.click();
  assert.equal(verifyUser, 'demo-user');

  // 领取后胶囊自动蜕变为金色编号徽章，内联条变为身份卡并可一键开关流光金主题
  ctrl.render({
    claimed: true,
    username: 'demo-user',
    badgeNumber: 3201,
    tier: 'founder',
    founderThemeActive: false,
    cachedStars: 3201,
    cachedAt: Date.now()
  });
  const badgeBtn = panel.querySelector('[data-testid="ag-star-corner-badge-btn"]');
  assert.ok(badgeBtn);
  assert.equal(badgeBtn.textContent, '✦ 创始成员 #3201');
  const themeToggle = inlineBar.querySelector('[data-testid="ag-star-inline-theme-toggle"]');
  assert.ok(themeToggle);
  themeToggle.click();
  assert.equal(toggledThemeCount, 1);
  ctrl.dispose();

  // 设置页卡片“跳转有返回”验证
  const sDoc = createMiniDom();
  const sRoot = sDoc.createElement('div');
  const card = sDoc.createElement('div');
  card.id = 'ag-ns-star-badge-card';
  const backBtn = sDoc.createElement('button');
  backBtn.id = 'ag-star-btn-back-prev';
  backBtn.hidden = true;
  const lockedBtn = sDoc.createElement('button');
  lockedBtn.id = 'ag-ns-btn-founder-theme-locked';
  const rowSw = sDoc.createElement('button');
  rowSw.id = 'ag-ns-sw-founderGoldTheme';
  const unclaimedBox = sDoc.createElement('div');
  unclaimedBox.id = 'ag-star-unclaimed-box';
  const claimedBox = sDoc.createElement('div');
  claimedBox.id = 'ag-star-claimed-box';
  const uInput = sDoc.createElement('input');
  uInput.id = 'ag-star-username-input';
  card.appendChild(backBtn);
  card.appendChild(unclaimedBox);
  card.appendChild(claimedBox);
  unclaimedBox.appendChild(uInput);
  sRoot.appendChild(lockedBtn);
  sRoot.appendChild(rowSw);
  sRoot.appendChild(card);
  sRoot.getElementById = (id) => sDoc.getElementById(id);

  let jumpedFrom = null;
  let returnedCount = 0;
  starBadgeUi.initStarBadgeSettings(sRoot, {
    onJumpToClaim: (p) => { jumpedFrom = p.from; },
    onBackToPrevious: () => { returnedCount += 1; }
  });
  lockedBtn.click();
  assert.equal(jumpedFrom, 'appearance-theme');

  starBadgeUi.renderStarBadgeSettings(sRoot, { claimed: false, cachedStars: 3200, cachedAt: Date.now() }, {
    returnSource: { from: 'composer-glow' }
  });
  assert.equal(backBtn.hidden, false);
  backBtn.click();
  assert.equal(returnedCount, 1);
});

test('8. 双端桥接路由、Preload 暴露与严格禁用词/无括号红线静态校验', () => {
  // live-host 路由与能力
  assert.ok(liveHost.ALLOWED_ROUTES.includes('/star-badge-status'));
  assert.ok(liveHost.ALLOWED_ROUTES.includes('/star-badge-verify'));
  assert.equal(liveHost.LIVE_CAPABILITIES.starBadge, true);

  // host-transport 能力映射
  assert.equal(hostTransport.DEFAULT_DESKTOP_HOST_CAPABILITIES.starBadge, true);
  assert.equal(hostTransport.HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/star-badge-status'], 'starBadge');
  assert.equal(hostTransport.HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/star-badge-verify'], 'starBadge');
  assert.equal(hostTransport.HOST_TRANSPORT_READONLY_ROUTES.has('/star-badge-status'), true);

  // Preload 暴露与 Electron IPC 注册
  const preloadSrc = modularInstaller.generateMeterPreloadCode();
  assert.ok(preloadSrc.includes('getStarBadgeStatus'));
  assert.ok(preloadSrc.includes('verifyStarBadge'));
  assert.ok(preloadSrc.includes('context-meter:star-badge-status'));
  assert.ok(preloadSrc.includes('context-meter:star-badge-verify'));

  const mainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  assert.ok(mainSrc.includes("ipcMain.handle('context-meter:star-badge-status'"));
  assert.ok(mainSrc.includes("ipcMain.handle('context-meter:star-badge-verify'"));

  // Sidecar 路由表检查
  const sidecarSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.ok(sidecarSrc.includes("'/star-badge-status'"));
  assert.ok(sidecarSrc.includes("'/star-badge-verify'"));

  // 严禁禁用词校验
  const forbiddenRe = /全景驾驶舱|驾驶舱|武器库/;
  for (const rel of ['lib/meter-star-badge.js', 'src/renderer/star-founder-badge.js']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(forbiddenRe.test(content), false, `禁止在 ${rel} 中出现禁用词`);
  }

  // 全部 18 个扩展语言包的 starBadge.* 词条无括号且无禁用词
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    for (const [k, v] of Object.entries(json)) {
      if (k.startsWith('starBadge.') || k.startsWith('composerGlow.preset.foundersGold')) {
        assert.equal(typeof v, 'string', `${lf}:${k} 必须为字符串`);
        assert.equal(/[()（）]/.test(v), false, `${lf}:${k} 不得包含括号: ${v}`);
        assert.equal(forbiddenRe.test(v), false, `${lf}:${k} 不得包含禁用词: ${v}`);
      }
    }
  }
});

test('9. live-host HTTP 桥接真实支持 GET/POST /star-badge-status 与 POST /star-badge-verify 并强制鉴权', async () => {
  const tmp = createTempSettingsPath();
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = tmp.dir;
  const secret = 'test-star-badge-secret-token';
  const origin = 'http://127.0.0.1:41999';
  const handler = liveHost.createLiveRequestHandler({
    secret,
    api: { origin, origins: [origin] },
    rootDir: ROOT
  });
  const srv = http.createServer(handler);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const sendReq = (method, reqPath, body = null, headers = {}) => new Promise((resolve, reject) => {
    const raw = body !== null ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        Origin: origin,
        ...(raw !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) } : {}),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (raw !== null) req.write(raw);
    req.end();
  });

  try {
    // 无 token 拦截返回 403
    const unauth = await sendReq('GET', '/star-badge-status?offlineOnly=1');
    assert.equal(unauth.status, 403);

    // GET /star-badge-status 带 token 成功返回结构化状态
    const getRes = await sendReq('GET', '/star-badge-status?offlineOnly=1', null, { 'X-AG-Context-Token': secret });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json?.ok, true);
    assert.equal(getRes.json?.founderLimit, 5000);
    assert.equal(typeof getRes.json?.starBadge?.claimed, 'boolean');

    // POST /star-badge-status 带 token 成功返回结构化状态
    const postRes = await sendReq('POST', '/star-badge-status', { offlineOnly: true }, { 'X-AG-Context-Token': secret });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.json?.ok, true);
    assert.equal(postRes.json?.founderLimit, 5000);

    // POST /star-badge-verify 带非法用户名返回 invalid_username（零异常、零弹窗）
    const verifyRes = await sendReq('POST', '/star-badge-verify', { username: '--bad--' }, { 'X-AG-Context-Token': secret });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json?.ok, false);
    assert.equal(verifyRes.json?.reason, 'invalid_username');
  } finally {
    try { handler.dispose?.(); } catch { }
    await new Promise((resolve) => srv.close(() => resolve()));
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    tmp.cleanup();
  }
});
