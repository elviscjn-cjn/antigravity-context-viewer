'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const { builtinAsar } = require('../lib/asar-engine');
const { install } = require('../lib/install');
const hostRecovery = require('../lib/host-recovery');
const modularInstaller = require('../lib/modular-installer');
const quotaActivity = require('../src/renderer/quota-activity');

const SAMPLE_HOST_UTILS = `"use strict";
exports.loadHubWindowUrl = loadHubWindowUrl;
async function loadHubWindowUrl(win, targetUrl, options) {
  await win.loadURL(targetUrl);
}
function setupNodeWrapper(env) {
  return env;
}
function createWindow(url, storageManager, options) {
  const windowOptions = {
    titleBarStyle: "hidden"
  };
  const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
  void loadHubWindowUrl(win, url, { skipBootstrapMint });
  return win;
}
`;

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function createHostAsarFixture(destDir, version = '2.42.0', extraFiles = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w9h-asar-src-'));
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), SAMPLE_HOST_UTILS, 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
    for (const [rel, content] of Object.entries(extraFiles)) {
      const fullPath = path.join(srcDir, rel);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content);
    }
    const outPath = path.join(destDir, 'app.asar');
    await builtinAsar.createPackage(srcDir, outPath);
    return outPath;
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

function makeCountingFs(realFs) {
  const counts = {
    openSync: 0,
    readFileSync: 0,
    statSync: 0
  };
  const proxy = new Proxy(realFs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (prop === 'openSync') {
        return function (...args) {
          counts.openSync += 1;
          return target.openSync(...args);
        };
      }
      if (prop === 'readFileSync') {
        return function (...args) {
          counts.readFileSync += 1;
          return target.readFileSync(...args);
        };
      }
      if (prop === 'statSync') {
        return function (...args) {
          counts.statSync += 1;
          return target.statSync(...args);
        };
      }
      return val.bind(target);
    }
  });
  return { proxy, counts };
}

function mountMockQuotaHeatmap(data, opts = {}) {
  const docListeners = {};
  const winListeners = {};
  const store = new Map();

  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || '').toLowerCase();
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.title = '';
      this.value = '';
      this.listeners = {};
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => { if (c) s.add(c); });
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    get textContent() {
      if (this.children.length > 0) {
        return this._text + this.children.map(c => c.textContent).join('');
      }
      return this._text;
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(n) {
      if (!n) return n;
      if (n.tagName === 'fragment') {
        for (const c of n.children.slice()) this.appendChild(c);
      } else {
        this.children.push(n);
        n.parentNode = this;
      }
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = []; this._text = ''; this.append(...nodes); }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, extra = {}) {
      for (const fn of (this.listeners[k] || []).slice()) {
        fn({ target: this, stopPropagation() {}, preventDefault() {}, ...extra });
      }
    }
    click() { if (!this.disabled) this.fire('click'); }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() { return { width: 820, height: 235, left: 0, top: 0, right: 820, bottom: 235 }; }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
      if (selector === '*') return nodes;
      const tagMatch = selector.match(/^([a-zA-Z0-9_-]+)/);
      const tagName = tagMatch ? tagMatch[1].toLowerCase() : null;
      const attrs = Array.from(selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
      const classes = Array.from(selector.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
      return nodes.filter(c => {
        if (!tagName && !attrs.length && !classes.length) return false;
        if (tagName && c.tagName !== tagName) return false;
        const okAttr = attrs.every(([, k, v]) => k in c.attrs && (v === undefined || c.attrs[k] === v));
        const okCls = classes.every(cls => c.classList.contains(cls));
        return okAttr && okCls;
      });
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const doc = {
    createElement: tag => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: v => Object.assign(new MockElement('text'), { textContent: v }),
    createDocumentFragment: () => new MockElement('fragment'),
    head: null,
    activeElement: null,
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); }
  };
  doc.head = new MockElement('head');
  const mount = new MockElement('main');
  const winObj = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026, 11, 21, 10, 0, 0])); }
    static now() { return new Date(2026, 11, 21, 10, 0, 0).getTime(); }
  }

  const context = vm.createContext({
    document: doc,
    window: winObj,
    console,
    setTimeout,
    clearTimeout,
    Date: MockDate,
    Intl,
    __AG_NORMALIZE_PANEL_LANG__: l => l,
    __AG_T_FOR_LANG__: (_lang, key) => key,
    localStorage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v) }
  });

  const paletteSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'chart-palette.js'), 'utf8');
  const hmSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'heatmap.js'), 'utf8');
  const qaSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js'), 'utf8');
  vm.runInContext(paletteSrc, context, { filename: 'chart-palette.js' });
  vm.runInContext(hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID')), context, { filename: 'heatmap.js' });
  vm.runInContext(qaSrc, context, { filename: 'quota-activity.js' });

  const ctrl = context.window.renderProfileHeatmapInto(mount, data, {
    lang: opts.lang || 'zh-CN',
    todayStr: opts.todayStr || '2026-12-21',
    firstUseDate: opts.firstUseDate || '2026-12-10',
    theme: opts.theme || 'dark',
    ...opts
  });

  return {
    ctrl,
    mount,
    context,
    get: sel => mount.querySelector(sel),
    all: sel => mount.querySelectorAll(sel)
  };
}

test('W9-H 1: host-recovery 版本与备份清单元数据按 (mtimeMs, size) 命中缓存，连续轮询零重复解包与零重复读盘', async (t) => {
  const root = makeTempDir(t, 'ag-w9h-hr-hit-');
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'host');
  const asarPath = await createHostAsarFixture(hostDir, '2.42.0');
  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });

  hostRecovery.clearHostRecoveryCacheForTest();
  hostRecovery.resetFileDigestCacheStats();
  t.after(() => hostRecovery.clearHostRecoveryCacheForTest());

  assert.equal(hostRecovery.HOST_RECOVERY_CACHE_MAX, 32);
  assert.equal(hostRecovery.getHostRecoveryCacheStats().maxEntries, 32);

  const { proxy: countingRawFs, counts: rawCounts } = makeCountingFs(fs);
  const { proxy: countingJsonFs, counts: jsonCounts } = makeCountingFs(fs);

  const first = hostRecovery.inspectHostRecoveryState({
    asarPath,
    stateDir,
    includeAsarSha256: false,
    _rawFs: countingRawFs,
    _jsonFs: countingJsonFs
  });
  assert.equal(first.ok, true);
  assert.equal(first.state, 'healthy');
  assert.equal(first.hostVersion, '2.42.0');
  assert.ok(first.diskRendererBuildId);

  const openAfterFirst = rawCounts.openSync;
  const jsonReadAfterFirst = jsonCounts.readFileSync;
  assert.ok(openAfterFirst >= 1, '首次探测应读取宿主归档');
  assert.ok(jsonReadAfterFirst >= 1, '首次探测应读取安装清单 JSON');

  for (let i = 0; i < 6; i++) {
    const polled = hostRecovery.inspectHostRecoveryState({
      asarPath: path.join(hostDir, '.', 'app.asar'),
      stateDir,
      includeAsarSha256: false,
      _rawFs: countingRawFs,
      _jsonFs: countingJsonFs
    });
    assert.equal(polled.state, 'healthy');
    assert.equal(polled.hostVersion, '2.42.0');
    assert.equal(polled.diskRendererBuildId, first.diskRendererBuildId);
    assert.deepEqual(polled.backupsByVersion, first.backupsByVersion);
  }

  assert.equal(rawCounts.openSync, openAfterFirst, '未变更宿主归档连续轮询不得重复打开解包');
  assert.equal(jsonCounts.readFileSync, jsonReadAfterFirst, '未变更备份清单元数据连续轮询不得重复读盘解析');
  assert.ok(hostRecovery.getHostRecoveryCacheStats().hits >= 12);

  // 同时验证 package.json / 解包目录版本缓存命中
  const unpackedAppDir = path.join(root, 'unpacked-app');
  fs.mkdirSync(unpackedAppDir, { recursive: true });
  const pkgPath = path.join(unpackedAppDir, 'package.json');
  fs.writeFileSync(pkgPath, JSON.stringify({ name: 'antigravity', version: '2.42.5' }), 'utf8');
  const { proxy: pkgCountingFs, counts: pkgCounts } = makeCountingFs(fs);
  assert.equal(hostRecovery.readHostVersionCached(pkgPath, { rawFs: pkgCountingFs }), '2.42.5');
  assert.equal(hostRecovery.readHostVersionCached(unpackedAppDir, { rawFs: pkgCountingFs }), '2.42.5');
  assert.equal(pkgCounts.readFileSync, 1, '同一 package.json 二次查询版本应直接复用内存缓存');
});

test('W9-H 2: host-recovery 宿主文件升级或清单改写后自动失效重读、bypassCache 强制刷新及 clearHostRecoveryCacheForTest 重置', async (t) => {
  const root = makeTempDir(t, 'ag-w9h-hr-inval-');
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'host');
  const asarPath = await createHostAsarFixture(hostDir, '2.41.0');
  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });

  hostRecovery.clearHostRecoveryCacheForTest();
  t.after(() => hostRecovery.clearHostRecoveryCacheForTest());

  const initial = hostRecovery.inspectHostRecoveryState({ asarPath, stateDir, includeAsarSha256: false });
  assert.equal(initial.state, 'healthy');
  assert.equal(initial.hostVersion, '2.41.0');

  // 模拟宿主客户端升级覆盖为原版 2.43.0（文件尺寸与 mtimeMs 变化）
  await createHostAsarFixture(hostDir, '2.43.0', { 'extra-upgrade.txt': 'upgraded-payload' });
  const bumpedTime = new Date(Date.now() + 5000);
  fs.utimesSync(asarPath, bumpedTime, bumpedTime);

  const afterUpgrade = hostRecovery.inspectHostRecoveryState({ asarPath, stateDir, includeAsarSha256: false });
  assert.equal(afterUpgrade.hostVersion, '2.43.0', '宿主文件更新后必须立即失效缓存并读出新版本号');
  assert.equal(afterUpgrade.state, 'overwritten_by_host_update');
  assert.ok(hostRecovery.getHostRecoveryCacheStats().invalidations >= 1);

  // bypassCache: true 必须跳过缓存直接重读磁盘并刷新缓存统计
  const bypassBefore = hostRecovery.getHostRecoveryCacheStats().bypasses;
  const bypassed = hostRecovery.runPreflightChecks(asarPath, { bypassCache: true });
  assert.equal(bypassed.ok, true);
  assert.equal(bypassed.hostVersion, '2.43.0');
  assert.ok(hostRecovery.getHostRecoveryCacheStats().bypasses > bypassBefore);

  // clearHostRecoveryCacheForTest 必须彻底清空条目与统计计数
  const resetStats = hostRecovery.clearHostRecoveryCacheForTest();
  assert.deepEqual(resetStats, {
    size: 0,
    maxEntries: 32,
    hits: 0,
    misses: 0,
    bypasses: 0,
    invalidations: 0,
    evictions: 0
  });
});

test('W9-H 3: host-recovery 元数据缓存严格遵守容量 32 的有界 LRU 淘汰策略', (t) => {
  const root = makeTempDir(t, 'ag-w9h-hr-lru-');
  hostRecovery.clearHostRecoveryCacheForTest();
  t.after(() => hostRecovery.clearHostRecoveryCacheForTest());

  const pkgFiles = [];
  for (let i = 0; i < 35; i++) {
    const dir = path.join(root, `slot-${i}`);
    fs.mkdirSync(dir, { recursive: true });
    const pf = path.join(dir, 'package.json');
    fs.writeFileSync(pf, JSON.stringify({ name: 'antigravity', version: `2.40.${i}` }), 'utf8');
    pkgFiles.push(pf);
  }

  for (let i = 0; i < 32; i++) {
    assert.equal(hostRecovery.readHostVersionCached(pkgFiles[i]), `2.40.${i}`);
  }
  assert.equal(hostRecovery.getHostRecoveryCacheStats().size, 32);
  assert.equal(hostRecovery.getHostRecoveryCacheStats().evictions, 0);

  // 刷新 slot-0 使其成为最近使用，随后写入 3 个新条目应淘汰 slot-1, slot-2, slot-3
  assert.equal(hostRecovery.readHostVersionCached(pkgFiles[0]), '2.40.0');
  for (let i = 32; i < 35; i++) {
    assert.equal(hostRecovery.readHostVersionCached(pkgFiles[i]), `2.40.${i}`);
  }

  const afterEvict = hostRecovery.getHostRecoveryCacheStats();
  assert.equal(afterEvict.size, 32, '缓存条目数绝不可超过上限 32');
  assert.equal(afterEvict.evictions, 3);

  const hitsBefore = afterEvict.hits;
  const missesBefore = afterEvict.misses;
  assert.equal(hostRecovery.readHostVersionCached(pkgFiles[0]), '2.40.0');
  assert.equal(hostRecovery.getHostRecoveryCacheStats().hits, hitsBefore + 1, '刚刷新的热点条目 slot-0 必须保留在缓存中');

  assert.equal(hostRecovery.readHostVersionCached(pkgFiles[1]), '2.40.1');
  assert.equal(hostRecovery.getHostRecoveryCacheStats().misses, missesBefore + 1, '最久未访问的 slot-1 必须已被 LRU 淘汰');
});

test('W9-H 4: modular-installer 语法校验有界 LRU 缓存 (容量 64) O(1) 命中复用与超限淘汰', () => {
  modularInstaller.clearSyntaxCacheForTest();
  assert.equal(modularInstaller.DEFAULT_SYNTAX_CACHE_MAX, 64);

  const heavyScript = [
    '"use strict";',
    ...Array.from({ length: 400 }, (_, idx) => `function helper_${idx}(a, b) { return (a + b) * ${idx + 1}; }`)
  ].join('\n');

  const firstInspect = modularInstaller.inspectSyntax(heavyScript, 'dist/utils.js');
  assert.equal(firstInspect.ok, true);
  assert.equal(firstInspect.cached, false);

  // 相同脚本内容即使传入不同虚拟文件名也应按长度 + SHA-256 摘要 O(1) 命中
  const secondInspect = modularInstaller.inspectSyntax(heavyScript, 'clean-restore-utils.js');
  assert.equal(secondInspect.ok, true);
  assert.equal(secondInspect.cached, true);
  assert.equal(modularInstaller.validateSyntax(heavyScript, 'dist/utils.js'), true);

  const midStats = modularInstaller.getSyntaxCacheStats();
  assert.equal(midStats.compilations, 1, '重复校验相同合法源码只应执行 1 次 vm.Script 编译');
  assert.equal(midStats.hits, 2);

  // 验证容量 64 的有界 LRU 淘汰
  modularInstaller.clearSyntaxCacheForTest();
  for (let i = 0; i < 64; i++) {
    assert.equal(modularInstaller.validateSyntax(`const slot_${i} = ${i};`, `s${i}.js`), true);
  }
  assert.equal(modularInstaller.getSyntaxCacheStats().size, 64);
  assert.equal(modularInstaller.getSyntaxCacheStats().evictions, 0);

  // 刷新 slot_0，再插入 4 个新脚本，淘汰 slot_1..slot_4
  assert.equal(modularInstaller.validateSyntax('const slot_0 = 0;', 's0.js'), true);
  for (let i = 64; i < 68; i++) {
    assert.equal(modularInstaller.validateSyntax(`const slot_${i} = ${i};`, `s${i}.js`), true);
  }
  const lruStats = modularInstaller.getSyntaxCacheStats();
  assert.equal(lruStats.size, 64);
  assert.equal(lruStats.evictions, 4);

  assert.equal(modularInstaller.inspectSyntax('const slot_0 = 0;', 's0.js').cached, true);
  assert.equal(modularInstaller.inspectSyntax('const slot_1 = 1;', 's1.js').cached, false);
});

test('W9-H 5: modular-installer 非法 JS 语法绝不缓存，每次原样返回精确 SyntaxError 且不淘汰有效缓存', () => {
  const cache = modularInstaller.createBoundedSyntaxCache({ maxEntries: 4 });
  for (let i = 0; i < 4; i++) {
    assert.equal(cache.validate(`const valid_${i} = ${i} + 1;`, `valid-${i}.js`), true);
  }
  assert.equal(cache.size(), 4);

  const brokenCode = 'function broken(\n  a,\n) {\n  const x = ;\n}\n';
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal(cache.validate(brokenCode, 'broken-target.js'), false);
    const detailed = cache.inspect(brokenCode, `broken-${attempt}.js`);
    assert.equal(detailed.ok, false);
    assert.equal(detailed.cached, false);
    assert.ok(detailed.error instanceof SyntaxError, '必须原样保留底层 SyntaxError 实例');
    assert.match(detailed.message, /Unexpected token/);

    assert.throws(
      () => cache.validate(brokenCode, 'broken-throw.js', { throwOnError: true }),
      (err) => err instanceof SyntaxError && /Unexpected token/.test(err.message)
    );
  }

  // 确认 10 次非法语法校验既未写入缓存，也未挤掉任何一条已缓存的合法脚本
  const stats = cache.getStats();
  assert.equal(stats.size, 4);
  assert.equal(stats.evictions, 0);
  for (let i = 0; i < 4; i++) {
    assert.equal(cache.inspect(`const valid_${i} = ${i} + 1;`, `valid-${i}.js`).cached, true);
  }
});

test('W9-H 6: modular-installer cleanupStaleTempFiles 严格仅清理本安装器生成的超龄孤儿 .tmp 文件', (t) => {
  const targetDir = makeTempDir(t, 'ag-w9h-tmp-clean-');
  assert.equal(modularInstaller.DEFAULT_STALE_TMP_MAX_AGE_MS, 15 * 60 * 1000);

  const nowMs = Date.now();
  const staleSec = (nowMs - 25 * 60 * 1000) / 1000;

  const staleInstallTmp = path.join(targetDir, 'app.asar.ag-install-1700000000-abc.tmp');
  const staleRestoreTmp = path.join(targetDir, 'app.asar.ag-restore-1700000000-def.tmp');
  const freshInstallTmp = path.join(targetDir, 'app.asar.ag-install-fresh-xyz.tmp');
  const currentPidTmp = path.join(targetDir, `app.asar.ag-install-${process.pid}-active.tmp`);
  const unrelatedStaleTmp = path.join(targetDir, 'third-party-updater.tmp');
  const hostAsar = path.join(targetDir, 'app.asar');
  const baseBackup = path.join(targetDir, 'app-2.42.0-key-base.asar');
  const pkgJson = path.join(targetDir, 'package.json');

  for (const f of [staleInstallTmp, staleRestoreTmp, freshInstallTmp, currentPidTmp, unrelatedStaleTmp, hostAsar, baseBackup, pkgJson]) {
    fs.writeFileSync(f, 'payload', 'utf8');
  }
  for (const staleFile of [staleInstallTmp, staleRestoreTmp, currentPidTmp, unrelatedStaleTmp, hostAsar, baseBackup, pkgJson]) {
    fs.utimesSync(staleFile, staleSec, staleSec);
  }

  // 不传 prefixes 默认清扫，也只能删掉本安装器生成的超龄孤儿 .tmp
  const resDefault = modularInstaller.cleanupStaleTempFiles(targetDir, { nowMs });
  assert.equal(resDefault.removed, 2);
  assert.equal(fs.existsSync(staleInstallTmp), false, '超龄 ag-install .tmp 应被清理');
  assert.equal(fs.existsSync(staleRestoreTmp), false, '超龄 ag-restore .tmp 应被清理');
  assert.equal(fs.existsSync(freshInstallTmp), true, '新近写入的活跃 .tmp 绝不可误删');
  assert.equal(fs.existsSync(currentPidTmp), true, '当前进程持有的 .tmp 绝不可误删');
  assert.equal(fs.existsSync(unrelatedStaleTmp), true, '非本安装器生成的第三方 .tmp 绝不可误删');
  assert.equal(fs.existsSync(hostAsar), true, '宿主 app.asar 绝不可误删');
  assert.equal(fs.existsSync(baseBackup), true, '原版基线备份绝不可误删');
  assert.equal(fs.existsSync(pkgJson), true, '常规非临时文件绝不可误删');

  // 即使误传非临时后缀或极小 maxAgeMs，也必须拒绝破坏常规文件与新近 .tmp
  const resBadSuffix = modularInstaller.cleanupStaleTempFiles(targetDir, { suffix: '.json', nowMs });
  assert.equal(resBadSuffix.removed, 0);
  assert.equal(fs.existsSync(pkgJson), true);

  const resZeroAgeGuard = modularInstaller.cleanupStaleTempFiles(targetDir, { maxAgeMs: 0, nowMs });
  assert.equal(resZeroAgeGuard.removed, 0);
  assert.equal(fs.existsSync(freshInstallTmp), true, '未显式允许零阈值时不得误删刚创建的活跃 .tmp');
});

test('W9-H 7: quota-activity 分位数划档签名记忆化命中、阈值或数据变更立即重算及容量淘汰', () => {
  quotaActivity.omQuotaClearScaleCache();

  const dailyMap = {
    '2026-12-10': { totalPp: 4.5 },
    '2026-12-11': { totalPp: 9.2 },
    '2026-12-12': { totalPp: 18.0 },
    '2026-12-13': { totalPp: 26.4 },
    '2026-12-14': { totalPp: 35.0 },
    '2026-12-15': { totalPp: 0 },
    '2026-12-16': { totalPp: 14.8 },
    '2026-12-17': { totalPp: 52.0 }
  };

  const qCfg = { mode: 'quantile', thresholdsPct: [5, 15, 25] };
  const s1 = quotaActivity.omQuotaScaleForDays(dailyMap, qCfg, 'zh-CN');
  assert.equal(s1.effectiveMode, 'quantile');
  assert.equal(s1.sampleCount, 7);
  assert.equal(quotaActivity.omQuotaGetScaleCacheStats().misses, 1);
  assert.equal(quotaActivity.omQuotaGetScaleCacheStats().sorts, 1);

  // 轮询期间数据与阈值未变（即使传入全新克隆对象），应直接命中签名记忆化缓存且零重新排序
  const clonedMap = JSON.parse(JSON.stringify(dailyMap));
  const s2 = quotaActivity.omQuotaScaleForDays(clonedMap, { mode: 'quantile', thresholdsPct: [5, 15, 25] }, 'zh-CN');
  assert.equal(s2, s1, '相同紧凑签名应直接复用上次划档结果对象');
  assert.equal(quotaActivity.omQuotaGetScaleCacheStats().hits, 1);
  assert.equal(quotaActivity.omQuotaGetScaleCacheStats().sorts, 1, '缓存命中期间不得重复克隆数组排序');

  // 修改阈值或模式后立即重算
  const customCfg1 = { mode: 'custom', thresholdsPct: [8, 20, 40] };
  const customCfg2 = { mode: 'custom', thresholdsPct: [10, 25, 50] };
  const sc1 = quotaActivity.omQuotaScaleForDays(dailyMap, customCfg1, 'zh-CN');
  const sc2 = quotaActivity.omQuotaScaleForDays(dailyMap, customCfg2, 'zh-CN');
  assert.deepEqual(sc1.cuts, [8, 20, 40]);
  assert.deepEqual(sc2.cuts, [10, 25, 50]);
  assert.equal(sc1.resolveLevel(22), 3);
  assert.equal(sc2.resolveLevel(22), 2);

  // 数据分布变更后立即重算
  const updatedMap = { ...clonedMap, '2026-12-18': { totalPp: 88.5 } };
  const s3 = quotaActivity.omQuotaScaleForDays(updatedMap, qCfg, 'zh-CN');
  assert.notEqual(s3, s1);
  assert.equal(s3.sampleCount, 8);
});

test('W9-H 8: quota-activity 极端异常数值 (NaN / Infinity / 负数 / >1000% 超限峰值) 有限值夹紧保护', () => {
  assert.equal(quotaActivity.omQuotaClampDailyPp(NaN), null);
  assert.equal(quotaActivity.omQuotaClampDailyPp(undefined), null);
  assert.equal(quotaActivity.omQuotaClampDailyPp(-0.5), 0);
  assert.equal(quotaActivity.omQuotaClampDailyPp(-9999), 0);
  assert.equal(quotaActivity.omQuotaClampDailyPp(-Infinity), 0);
  assert.equal(quotaActivity.omQuotaClampDailyPp(185.5), 185.5);
  assert.equal(quotaActivity.omQuotaClampDailyPp(2500), 1000);
  assert.equal(quotaActivity.omQuotaClampDailyPp(Infinity), 1000);

  const extremeMap = {
    '2026-12-10': { totalPp: NaN },
    '2026-12-11': { totalPp: -45.2 },
    '2026-12-12': { totalPp: -Infinity },
    '2026-12-13': { totalPp: 6.5 },
    '2026-12-14': { totalPp: 19.0 },
    '2026-12-15': { totalPp: 28.0 },
    '2026-12-16': { totalPp: 42.0 },
    '2026-12-17': { totalPp: 8888.8 }
  };

  const qScale = quotaActivity.omQuotaScaleForDays(extremeMap, { mode: 'quantile', thresholdsPct: [5, 15, 25] }, 'zh-CN');
  assert.equal(qScale.cuts.every(c => Number.isFinite(c) && c > 0 && c <= 1000), true, `分位切点必须有限且 <= 1000: ${qScale.cuts}`);
  assert.equal(qScale.rangeLabels.some(lbl => /NaN|Infinity/i.test(lbl)), false);
  assert.equal(qScale.resolveLevel(NaN), 0);
  assert.equal(qScale.resolveLevel(-20), 0);
  assert.equal(qScale.resolveLevel(-Infinity), 0);
  assert.equal(qScale.resolveLevel(Infinity), 4);
  assert.equal(qScale.resolveLevel(99999), 4);

  const monthCtx = quotaActivity.omQuotaBuildMonthScaleContext([
    { isFuture: false, observed: true, tokens: NaN },
    { isFuture: false, observed: true, tokens: -30 },
    { isFuture: false, observed: true, tokens: Infinity },
    { isFuture: false, observed: true, tokens: 99999 }
  ], 'hybrid', 'zh-CN');
  assert.equal(Number.isFinite(monthCtx.ceiling) && monthCtx.ceiling <= 1080, true);
  assert.equal(monthCtx.map(NaN), 0);
  assert.equal(monthCtx.map(-10), 0);
  assert.equal(monthCtx.map(Infinity), monthCtx.map(1000));
  assert.equal(monthCtx.map(50000), monthCtx.map(1000));
  assert.ok(monthCtx.map(Infinity) > 0.95 && monthCtx.map(Infinity) <= 1);

  for (const badTotal of [NaN, -50, -Infinity, Infinity, 1e308]) {
    const ruler = quotaActivity.omQuotaBuildCumRuler(badTotal, 'zh-CN');
    assert.equal(Number.isFinite(ruler.pct) && ruler.pct >= 0 && ruler.pct <= 100, true);
    assert.equal(Number.isFinite(ruler.value) && ruler.value >= 0, true);

    const ms = quotaActivity.omQuotaComputeAdaptiveMilestones(badTotal);
    assert.equal(Number.isFinite(ms.nextTarget) && ms.nextTarget > 0, true);
    assert.equal(ms.cuts.every(c => Number.isFinite(c) && c >= 0), true);
  }
});

test('W9-H 9: quota-activity 全视图真 DOM/SVG 渲染在含 NaN / Infinity / 负数 / 超大峰值输入下零 NaN 泄漏', () => {
  const pool = 'shared_gemini_main';
  const anomalousLedger = {
    accountScopeKey: 'acct_w9h',
    pools: [pool],
    tokenStartDayYmd: '2026-12-10',
    tokenEndDayYmd: '2026-12-21',
    tokenSlots: {
      '2026-12-19': [NaN, -500, Infinity, 12000],
      '2026-12-20': [100, 200, 300, 400],
      '2026-12-21': [0, 500, 1e308, -10]
    },
    byPool: {
      [pool]: {
        dailyMap: {
          '2026-12-14': { totalPp: NaN, slots: [{ slotIdx: 0, samples: 1, pp: NaN }] },
          '2026-12-15': { totalPp: -35.8, slots: [{ slotIdx: 1, samples: 2, pp: -15 }] },
          '2026-12-16': { totalPp: Infinity, slots: [{ slotIdx: 2, samples: 2, pp: Infinity }] },
          '2026-12-17': { totalPp: 54321.9, subagentTokenSharePct: 180, slots: [{ slotIdx: 0, samples: 3, pp: 9999 }] },
          '2026-12-18': { totalPp: 12.4, subagentTokenSharePct: -25, slots: [{ slotIdx: 1, samples: 2, pp: 12.4 }] },
          '2026-12-19': { totalPp: 24.0, slots: [{ slotIdx: 0, samples: 1, pp: 8 }, { slotIdx: 2, samples: 1, pp: 16 }] },
          '2026-12-20': { totalPp: 6.5, slots: [{ slotIdx: 3, samples: 1, pp: 6.5 }] },
          '2026-12-21': { totalPp: 38.2, estimated: true, resetCrossed: true, slots: [{ slotIdx: 0, samples: 2, pp: 38.2 }] }
        }
      }
    }
  };

  const env = mountMockQuotaHeatmap({
    firstUseDate: '2026-12-10',
    todayStr: '2026-12-21',
    dailyMap: { '2026-12-21': { total: 500000 } },
    quotaLedger: anomalousLedger
  });

  const assertCleanDomAndSvg = (label) => {
    const nodes = env.all('*');
    for (const n of nodes) {
      for (const [attrName, attrVal] of Object.entries(n.attrs || {})) {
        assert.doesNotMatch(
          String(attrVal),
          /\bNaN\b|Infinity/i,
          `${label}: 节点 <${n.tagName}> 属性 ${attrName}="${attrVal}" 不得泄漏 NaN 或 Infinity`
        );
      }
      if (n._text) {
        assert.doesNotMatch(
          String(n._text),
          /\bNaN\b|Infinity/i,
          `${label}: 节点 <${n.tagName}> 文本 "${n._text}" 不得包含 NaN 或 Infinity`
        );
      }
      if (n.style && typeof n.style.width === 'string' && n.style.width) {
        assert.doesNotMatch(n.style.width, /NaN|Infinity|-\d/i, `${label}: style.width="${n.style.width}" 非法`);
      }
    }
  };

  env.get('[data-om-metric="quota"]').click();
  assertCleanDomAndSvg('quota-initial');

  // 打开色阶抽屉并切换到 quantile 分位模式
  env.get('[data-om-hm-palette-toggle="true"]').click();
  env.get('[data-quota-scale="quantile"]').click();
  assertCleanDomAndSvg('quota-palette-quantile');

  for (const sub of ['daily_classic', 'daily_1', 'daily_2', 'daily_slots_line']) {
    env.ctrl.setRange('day');
    env.ctrl.setSubview('day', sub);
    assertCleanDomAndSvg(`quota-day-${sub}`);
  }

  for (const [rng, subs] of [
    ['week', ['weekly_1', 'weekly_2']],
    ['year', ['yearly_1', 'yearly_2']],
    ['all', ['cum_1', 'cum_2', 'cum_3', 'cum_4']]
  ]) {
    env.ctrl.setRange(rng);
    for (const sub of subs) {
      env.ctrl.setSubview(rng, sub);
      assertCleanDomAndSvg(`quota-${rng}-${sub}`);
    }
  }

  env.ctrl.setRange('month');
  for (const mv of ['pulse', 'ridgeline', 'dial']) {
    env.get(`[data-om-hm-month-view-btn="${mv}"]`)?.click();
    assertCleanDomAndSvg(`quota-month-${mv}`);
  }

  // Token 折线模式下含异常槽位同样零 NaN/Infinity
  env.get('[data-om-metric="tokens"]').click();
  env.ctrl.setRange('day');
  env.ctrl.setSubview('day', 'daily_slots_line');
  assertCleanDomAndSvg('tokens-slots-line');

  env.ctrl.destroy();
});

test('W9-H 10: 静态门禁：四个边界文件零禁用词、渲染样式零 font-weight >= 600、零刺眼紫色且色阶抽屉具备 focus-visible 与 reduced-motion', () => {
  const boundaryFiles = [
    'lib/host-recovery.js',
    'lib/modular-installer.js',
    'src/renderer/quota-activity.js',
    'tests/meter-wave9h-recovery-installer-quotaact-perf.test.js'
  ];
  const forbiddenWordRe = new RegExp(
    '(?:' + ['\u9a7e\u9a76\u8231', 'cock\x70it', '\u5723\u8bde'].join('|') + ')',
    'i'
  );

  const truncationRe = new RegExp('truncated for' + ' diff preview', 'i');
  for (const rel of boundaryFiles) {
    const full = path.join(ROOT_DIR, rel);
    const content = fs.readFileSync(full, 'utf8');
    assert.doesNotMatch(content, forbiddenWordRe, `${rel} 不得包含任何禁用词`);
    assert.doesNotMatch(content, truncationRe, `${rel} 不得混入截断标记`);
  }

  const qaStyles = quotaActivity.omQuotaActivityStyles();
  const qaSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js'), 'utf8');

  // 零 font-weight >= 600 或 bold/bolder
  const weightMatches = [...qaStyles.matchAll(/font-weight\s*:\s*([^;}\n]+)/gi)];
  assert.ok(weightMatches.length > 0);
  for (const [, rawWeight] of weightMatches) {
    const w = rawWeight.trim().toLowerCase();
    assert.notEqual(w, 'bold', 'quota-activity 样式禁止使用 font-weight: bold');
    assert.notEqual(w, 'bolder', 'quota-activity 样式禁止使用 font-weight: bolder');
    if (/^\d+$/.test(w)) {
      assert.ok(Number(w) < 600, `quota-activity 样式禁止 font-weight >= 600，实际发现: ${w}`);
    }
  }
  assert.doesNotMatch(qaSrc, /font-weight\s*:\s*(?:[6-9]\d\d|bold\b|bolder\b)/i);

  // 零刺眼紫色硬编码
  const forbiddenPurpleRe = /(?:#(?:e879f9|a855f7|8b5cf6|7c3aed|a78bfa|c084fc|9053f8|652ab7|4c1d95|9333ea|6b21a8|e9d5ff)\b|rgba?\(\s*(?:232\s*,\s*121\s*,\s*249|192\s*,\s*132\s*,\s*252|139\s*,\s*92\s*,\s*246|124\s*,\s*58\s*,\s*237|168\s*,\s*85\s*,\s*247|167\s*,\s*139\s*,\s*250))/i;
  assert.doesNotMatch(qaSrc, forbiddenPurpleRe, 'quota-activity.js 不得包含刺眼紫色硬编码');

  // 色阶抽屉交互按钮必须具备 :focus-visible 与 prefers-reduced-motion: reduce 降级规则
  assert.match(qaStyles, /\[data-om-hm-quota-threshold-bar="true"\]\s+\.om-hm-preset-btn:focus-visible/);
  assert.match(qaStyles, /\.om-hm-palette-drawer\s+\.om-hm-preset-btn:focus-visible/);
  assert.match(qaStyles, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)[\s\S]*\[data-om-hm-quota-threshold-bar="true"\]\s+\.om-hm-preset-btn/);
});
