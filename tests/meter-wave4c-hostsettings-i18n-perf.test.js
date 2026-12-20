'use strict';

/**
 * 战区 W4-C 专项回归测试：
 * 1. work-steps-translator.js 基于 WeakMap 的 O(1) 快速跳过：已汉化历史步骤节点零重复正则与零重复翻译调用；
 * 2. meter-step-translator.js 并发 Single-Flight Promise 合并、有界模板/原文 LRU 缓存 0ms 命中且 100% 保留路径/代码标识符/命令名；
 * 3. live-i18n.js 标准有界 LRU 缓存命中与淘汰策略；
 * 4. host-settings.js 与 host-settings-nav-align.js 观察器 rAF 微批降噪、挂载存活 O(1) 幂等短路、GPU 切页微过渡与 prefers-reduced-motion 完整遵守。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const workStepsMod = require('../src/renderer/work-steps-translator.js');
const stepTranslator = require('../lib/meter-step-translator.js');
const liveI18n = require('../lib/live-i18n.js');
const navAlign = require('../src/renderer/host-settings-nav-align.js');

const ROOT = path.resolve(__dirname, '..');

function createTinyDomForWorkSteps() {
  const observers = [];
  class TinyNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = nodeValue;
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.attrs = new Map();
      this.isConnected = true;
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(child) {
      child.parentElement = this.nodeType === 1 ? this : this.parentElement;
      child.parentNode = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    matches(sel) {
      return String(sel || '').split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s.startsWith('#')) return this.id === s.slice(1);
        if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
        const am = s.match(/^\[([^=\]]+?)(?:="([^"]*)")?(?:\s+i)?\]$/);
        if (am) {
          const attrVal = this.getAttribute(am[1]);
          if (attrVal === null) return false;
          if (am[2] === undefined) return true;
          return attrVal.toLowerCase() === am[2].toLowerCase();
        }
        const containsAm = s.match(/^\[([^=\]]+)\*="([^"]*)"(?:\s+i)?\]$/);
        if (containsAm) {
          const attrVal = this.getAttribute(containsAm[1]);
          return attrVal !== null && attrVal.toLowerCase().includes(containsAm[2].toLowerCase());
        }
        return this.tagName === s.toUpperCase();
      });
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

  const body = new TinyNode(1, 'BODY');
  const doc = {
    body,
    documentElement: body,
    createElement: (tag) => new TinyNode(1, tag),
    createTextNode: (txt) => new TinyNode(3, null, String(txt ?? '')),
    createTreeWalker(root, whatToShow) {
      const list = [];
      const walk = (n) => {
        if (!n) return;
        if (n.nodeType === 3 && (whatToShow & 4)) list.push(n);
        for (const ch of (n.childNodes || [])) walk(ch);
      };
      walk(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return idx < list.length ? list[idx] : null;
        }
      };
    }
  };

  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.active = false; observers.push(this); }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }

  return {
    doc,
    body,
    MockMutationObserver,
    emitMutations: (list) => {
      for (const ob of observers) {
        if (ob.active) ob.cb(list);
      }
    }
  };
}

// =========================================================================
// 1. work-steps-translator.js: WeakMap O(1) 快速跳过与零重复翻译
// =========================================================================
test('1. work-steps-translator: 已汉化工作步骤节点文本未变时 O(1) 零重复正则与零重复翻译调用', async () => {
  const { doc, body, MockMutationObserver, emitMutations } = createTinyDomForWorkSteps();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  try {
    const scope = doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    body.appendChild(scope);

    const row1 = doc.createElement('div');
    const txt1 = doc.createTextNode('Thought for 12s ›');
    row1.appendChild(txt1);

    const row2 = doc.createElement('div');
    const txt2 = doc.createTextNode('Ran inspect src/renderer/host-settings.js and check nav alignment ›');
    row2.appendChild(txt2);

    const row3 = doc.createElement('div');
    const txt3 = doc.createTextNode('Worked for 2m 5s ›');
    row3.appendChild(txt3);

    scope.appendChild(row1);
    scope.appendChild(row2);
    scope.appendChild(row3);

    let batchCallCount = 0;
    const translatedPayloads = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: doc,
      window: { __AGY_I18N_STATE__: { enabled: true } },
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 10,
      translateBatch: async ({ texts }) => {
        batchCallCount += 1;
        translatedPayloads.push([...texts]);
        const out = {};
        for (const t of texts) {
          out[t] = t.includes('host-settings.js')
            ? '检查 src/renderer/host-settings.js 并核对导航对齐'
            : `译文:${t}`;
        }
        return { ok: true, translations: out };
      }
    });

    ctrl.start();
    await new Promise((r) => setTimeout(r, 35));

    assert.equal(txt1.nodeValue, '已思考 12 秒 ›');
    assert.equal(txt2.nodeValue, '已运行 检查 src/renderer/host-settings.js 并核对导航对齐 ›');
    assert.equal(txt3.nodeValue, '已工作 2 分 5 秒 ›');
    assert.equal(batchCallCount, 1, '首次应仅发一次微批翻译请求');

    const statsAfterFirst = ctrl.getStats();
    const regexAfterFirst = statsAfterFirst.regexEvalCount;
    const skipsAfterFirst = statsAfterFirst.fastSkipHits;

    // 模拟流式高频重复扫描 20 次（节点文本未变）：必须全部走 WeakMap O(1) 跳过，零正则增量、零重复翻译调用
    for (let i = 0; i < 20; i++) {
      ctrl.scanNow();
    }
    await new Promise((r) => setTimeout(r, 25));

    const statsAfterRescans = ctrl.getStats();
    assert.equal(batchCallCount, 1, '已汉化历史节点文本未变时不得再次调用 translateBatch');
    assert.equal(statsAfterRescans.regexEvalCount, regexAfterFirst, '历史节点重扫不得再进入正则匹配路径');
    assert.ok(statsAfterRescans.fastSkipHits >= skipsAfterFirst + 60, `20 次重扫 3 节点应至少触发 60 次 O(1) 快速跳过，实际增量=${statsAfterRescans.fastSkipHits - skipsAfterFirst}`);

    // 模拟新增第 4 行流式节点：MutationObserver 增量扫描仅处理新节点，不重复处理前 3 个历史节点
    const row4 = doc.createElement('div');
    const txt4 = doc.createTextNode('Thinking for 4s ›');
    row4.appendChild(txt4);
    scope.appendChild(row4);
    emitMutations([{ type: 'childList', target: scope, addedNodes: [row4] }]);
    await new Promise((r) => setTimeout(r, 65));

    assert.equal(txt4.nodeValue, '思考中 4 秒 ›');
    assert.equal(batchCallCount, 1);
    assert.equal(ctrl.getStats().regexEvalCount, regexAfterFirst + 1, '新增单个节点时仅应对该新节点执行 1 次规则匹配');

    // 关闭开关后 100% 还原原文，再重新开启时 sessionEpoch 递增并可重新汉化
    ctrl.setEnabled(false);
    assert.equal(txt1.nodeValue, 'Thought for 12s ›');
    assert.equal(txt2.nodeValue, 'Ran inspect src/renderer/host-settings.js and check nav alignment ›');
    ctrl.setEnabled(true);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(txt1.nodeValue, '已思考 12 秒 ›');
    assert.equal(txt2.nodeValue, '已运行 检查 src/renderer/host-settings.js 并核对导航对齐 ›');
    assert.equal(batchCallCount, 1, '前端 LRU 缓存应命中已译条目，重新开启也不发多余网络请求');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

// =========================================================================
// 2. meter-step-translator.js: 并发 Single-Flight 合并 + 模板/原文 LRU 缓存 + 实体保护
// =========================================================================
test('2. meter-step-translator: 并发相同/相似短语 Single-Flight 合并、LRU 命中且 100% 保留路径/标识符/命令名', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  try {
    // 2.1 技术实体保护覆盖路径、代码标识符、npm 脚本与 CLI 命令名
    const techLine = 'Run npm run build:renderer to update syncModalMount in src/renderer/host-settings.js and verify host_settings_nav';
    const { maskedText, tokens } = stepTranslator.maskTechnicalTokens(techLine);
    for (const expectedTok of ['npm', 'build:renderer', 'syncModalMount', 'src/renderer/host-settings.js', 'host_settings_nav']) {
      assert.equal(tokens.includes(expectedTok), true, `应原样锁定技术实体 ${expectedTok}，实际 tokens=${JSON.stringify(tokens)}`);
    }
    assert.match(maskedText, /ACVTK0X/);

    // 2.2 并发 5 个相同英文短语同时请求 -> Single-Flight 合并为 1 次上游翻译请求
    let transportCalls = 0;
    const delayedTransport = async ({ channel, maskedTexts }) => {
      if (channel !== 'gtx') return { ok: false, error: 'only_gtx_in_test' };
      transportCalls += 1;
      await new Promise((r) => setTimeout(r, 35));
      const translations = maskedTexts.map((m) =>
        m
          .replace(/^Inspect\b/i, '检查')
          .replace(/\band verify\b/gi, '并验证')
          .replace(/\bwith\b/gi, '使用')
          .replace(/\bin\b/gi, '于')
      );
      return { ok: true, translations };
    };

    const phraseA = 'Inspect src/renderer/host-settings.js and verify syncModalMount with npm test';
    const concurrentResults = await Promise.all([
      stepTranslator.translateWorkStepsBatchAsync({ texts: [phraseA], targetLang: 'zh-CN' }, { transportFn: delayedTransport, disableDiskCache: true }),
      stepTranslator.translateWorkStepsBatchAsync({ texts: [phraseA], targetLang: 'zh-CN' }, { transportFn: delayedTransport, disableDiskCache: true }),
      stepTranslator.translateWorkStepsBatchAsync({ texts: [phraseA], targetLang: 'zh-CN' }, { transportFn: delayedTransport, disableDiskCache: true }),
      stepTranslator.translateWorkStepsBatchAsync({ texts: [phraseA], targetLang: 'zh-CN' }, { transportFn: delayedTransport, disableDiskCache: true }),
      stepTranslator.translateWorkStepsBatchAsync({ texts: [phraseA], targetLang: 'zh-CN' }, { transportFn: delayedTransport, disableDiskCache: true })
    ]);

    assert.equal(transportCalls, 1, '5 路并发相同英文短语必须合并为单次上游翻译请求');
    for (const r of concurrentResults) {
      assert.equal(r.ok, true);
      const zh = r.translations[phraseA];
      assert.ok(zh && zh.includes('检查'), `应返回中文译文，实际=${zh}`);
      assert.equal(zh.includes('src/renderer/host-settings.js'), true, '文件路径必须 100% 原样保留');
      assert.equal(zh.includes('syncModalMount'), true, 'camelCase 标识符必须 100% 原样保留');
      assert.equal(zh.includes('npm'), true, '命令名必须 100% 原样保留');
    }

    const statsAfterConcurrent = stepTranslator.getWorkStepsTranslatorCacheStats();
    assert.equal(statsAfterConcurrent.inFlightCount, 0, '并发请求完成后 inFlightByKey 必须清零无泄漏');
    assert.equal(statsAfterConcurrent.singleFlightCoalesced, 4, '其余 4 路并发应走 Single-Flight 合并');

    // 2.3 相似短语（仅文件路径与代码标识符不同）应 0ms 命中模板 LRU 缓存，不发新网络请求且精准保留新实体
    const phraseB = 'Inspect lib/meter-step-translator.js and verify translateWorkStepsBatchAsync with npm test';
    const resB = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [phraseB], targetLang: 'zh-CN' },
      { transportFn: delayedTransport, disableDiskCache: true }
    );
    assert.equal(resB.ok, true);
    assert.equal(resB.source, 'cache', '相似结构短语应直接 0ms 命中模板 LRU 缓存');
    assert.equal(transportCalls, 1, '模板 LRU 命中不得发起新的上游翻译请求');
    assert.equal(resB.translations[phraseB].includes('lib/meter-step-translator.js'), true, '新文件路径必须精准替换保留');
    assert.equal(resB.translations[phraseB].includes('translateWorkStepsBatchAsync'), true, '新代码标识符必须精准替换保留');
    assert.equal(resB.translations[phraseB].includes('src/renderer/host-settings.js'), false, '不得串用旧短语的文件路径');

    const statsAfterTpl = stepTranslator.getWorkStepsTranslatorCacheStats();
    assert.ok(statsAfterTpl.templateHits >= 1, '模板 LRU 命中计数应递增');
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
  }
});

// =========================================================================
// 3. live-i18n.js: 有界 LRU 缓存命中与单条淘汰
// =========================================================================
test('3. live-i18n: buildRuntimeI18nBundle 有界 LRU 缓存复用与单条淘汰（不整表清空）', () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w4c-live-i18n-'));
  try {
    const runtimePath = path.join(ROOT, 'i18n', 'i18n-runtime.js');
    const baseDictPath = path.join(ROOT, 'i18n', 'zh-CN.json');

    // 连续两次使用相同默认词典与配置，第二次直接命中 bundle LRU
    const b1 = liveI18n.buildRuntimeI18nBundle({
      dictPath: baseDictPath,
      runtimePath,
      chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
    });
    const b2 = liveI18n.buildRuntimeI18nBundle({
      dictPath: baseDictPath,
      runtimePath,
      chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
    });
    assert.equal(b1, b2, '相同 buildHash 与 configSig 必须复用同一份缓存 bundle 对象');
    const st1 = liveI18n.getRuntimeI18nCacheStats();
    assert.equal(st1.bundleHits, 1);
    assert.equal(st1.assetStatHits, 1, '稳定文件二次调用应走 stat 指纹 LRU 命中，跳过重复读盘');

    // 写入超过 BUNDLE_CACHE_LIMIT 个独立小词典，验证有界 LRU 单条淘汰且保留热点项
    const limit = liveI18n.BUNDLE_CACHE_LIMIT;
    for (let i = 0; i < limit + 3; i++) {
      const p = path.join(tmpDir, `dict-${i}.json`);
      fs.writeFileSync(p, JSON.stringify({ exact: { [`Key_${i}`]: `值_${i}` } }), 'utf8');
      liveI18n.buildRuntimeI18nBundle({
        dictPath: p,
        runtimePath,
        chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
      });
      // 中途刷新热点 b1，使其保持在 LRU 尾部不被淘汰
      if (i === Math.floor(limit / 2)) {
        liveI18n.buildRuntimeI18nBundle({
          dictPath: baseDictPath,
          runtimePath,
          chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
        });
      }
    }
    const st2 = liveI18n.getRuntimeI18nCacheStats();
    assert.equal(st2.bundleSize, limit, `bundleCache 必须严格保持有界容量 ${limit}`);
    assert.ok(st2.evictions >= 3, '超出容量时应逐条淘汰最久未用项而非整表清空');
  } finally {
    liveI18n.clearRuntimeI18nCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 4. host-settings.js & host-settings-nav-align.js: 观察器 rAF 微批降噪、幂等短路、微过渡与门禁红线
// =========================================================================
test('4. host-settings: 观察器 rAF 微批合并、幂等 O(1) 短路零重扫、外部噪声过滤与 reduced-motion 遵守', () => {
  const hostSettingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  const navAlignCss = navAlign.buildAlignedHostSettingsNavCss();

  // 4.1 静态门禁红线核验
  assert.equal(hostSettingsSrc.includes('opacity: 0.72'), false, '严禁给原生未选中设置项加 opacity: 0.72');
  assert.equal(navAlignCss.includes('opacity: 0.72'), false, 'nav-align CSS 严禁包含 opacity: 0.72');
  assert.equal(navAlign.hasForbiddenNavBoldOverride(navAlignCss), false, '严禁出现 font-weight >= 600 加粗覆盖');
  assert.equal(navAlignCss.includes('prefers-reduced-motion: reduce'), true, 'nav-align CSS 必须遵守 prefers-reduced-motion: reduce');
  assert.equal(navAlignCss.includes(':active'), true, 'nav-align CSS 应提供导航项按压反馈');
  assert.equal(hostSettingsSrc.includes('ag-hs-page-enter'), true, 'host-settings.js 应提供内容区 GPU opacity/translate3d 切页微过渡');
  assert.equal(hostSettingsSrc.includes('translate3d('), true, '切页过渡必须使用 GPU translate3d');
  assert.equal(hostSettingsSrc.includes('prefers-reduced-motion: reduce'), true, 'host-settings.js 必须遵守 prefers-reduced-motion: reduce');
  for (const banned of ['\u9a7e\u9a76\u8231', '\u5168\u666f\u9a7e\u9a76\u8231', 'cock\x70it', '\u5723\u8bde']) {
    assert.equal(hostSettingsSrc.toLowerCase().includes(banned.toLowerCase()), false, `host-settings.js 不得包含禁用词 ${banned}`);
    assert.equal(navAlignCss.toLowerCase().includes(banned.toLowerCase()), false, `nav-align CSS 不得包含禁用词 ${banned}`);
  }

  // 4.2 构建可控轻量 DOM + rAF + MutationObserver 沙盒运行真实 createHostSettingsController
  let docQsaCount = 0;
  let rafQueue = [];
  let rafSeq = 0;
  let reducedMotion = false;
  const observers = [];

  function matchesSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    return String(sel || '').split(',').some((raw) => {
      const s = raw.trim();
      if (!s) return false;
      if (s.startsWith('#')) return el.id === s.slice(1);
      if (s.startsWith('.')) return String(el.className || '').split(/\s+/).includes(s.slice(1));
      const attrEq = s.match(/^([a-z0-9-]+)?\[([^=\]]+)="([^"]*)"(?:\s+i)?\]$/i);
      if (attrEq) {
        if (attrEq[1] && el.tagName !== attrEq[1].toUpperCase()) return false;
        const v = el.getAttribute(attrEq[2]);
        return v !== null && v.toLowerCase() === attrEq[3].toLowerCase();
      }
      const attrPrefix = s.match(/^([a-z0-9-]+)?\[([^=\]]+)\^="([^"]*)"\]$/i);
      if (attrPrefix) {
        if (attrPrefix[1] && el.tagName !== attrPrefix[1].toUpperCase()) return false;
        const v = el.getAttribute(attrPrefix[2]);
        return v !== null && v.startsWith(attrPrefix[3]);
      }
      const attrHas = s.match(/^([a-z0-9-]+)?\[([^=\]]+)\]$/i);
      if (attrHas) {
        if (attrHas[1] && el.tagName !== attrHas[1].toUpperCase()) return false;
        return el.hasAttribute(attrHas[2]);
      }
      return el.tagName === s.toUpperCase();
    });
  }

  class FakeEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.hidden = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollHeight = 900;
      this.clientHeight = 500;
      this._text = '';
      this._listeners = new Map();
      this.style = {
        _map: new Map(),
        setProperty(k, v) { this._map.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return this._map.get(k) || ''; },
        removeProperty(k) { this._map.delete(k); delete this[k]; }
      };
      this.classList = {
        contains: (c) => String(this.className || '').split(/\s+/).includes(c),
        add: (c) => {
          const arr = String(this.className || '').split(/\s+/).filter(Boolean);
          if (!arr.includes(c)) arr.push(c);
          this.className = arr.join(' ');
        },
        remove: (c) => {
          this.className = String(this.className || '').split(/\s+/).filter((x) => x && x !== c).join(' ');
        },
        toggle: (c, f) => {
          if (f) this.classList.add(c); else this.classList.remove(c);
        }
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get textContent() { return this.children.length ? this._text + this.children.map((c) => c.textContent).join('') : this._text; }
    set textContent(v) { this._text = String(v ?? ''); this.children = []; }
    get innerHTML() { return this._html || ''; }
    set innerHTML(v) {
      this._html = String(v || '');
      this.children = [];
      for (const m of this._html.matchAll(/<([a-z0-9-]+)([^>]*)>/gi)) {
        const idM = m[2].match(/\bid="([^"]+)"/i);
        if (idM) {
          const child = new FakeEl(m[1], this.ownerDocument);
          child.id = idM[1];
          this.appendChild(child);
        }
      }
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'hidden') this.hidden = true; }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return k === 'hidden' ? this.hidden : this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); if (k === 'hidden') this.hidden = false; }
    appendChild(c) {
      if (c.parentElement) c.remove();
      c.parentElement = this;
      this.children.push(c);
      return c;
    }
    insertBefore(c, ref) {
      if (c.parentElement) c.remove();
      c.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx === -1) this.children.push(c); else this.children.splice(idx, 0, c);
      return c;
    }
    after(...nodes) {
      if (!this.parentElement) return;
      let idx = this.parentElement.children.indexOf(this);
      for (const n of nodes) {
        if (!n) continue;
        if (n.parentElement) n.remove();
        n.parentElement = this.parentElement;
        idx += 1;
        this.parentElement.children.splice(idx, 0, n);
      }
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) { if (cur === this) return true; cur = cur.parentElement; }
      return false;
    }
    matches(sel) { return matchesSimple(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) { if (matchesSimple(cur, sel)) return cur; cur = cur.parentElement; }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchesSimple(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener() { }
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 640, right: 960, bottom: 640 }; }
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    createElement: (tag) => new FakeEl(tag, doc),
    getElementById: (id) => doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`),
    querySelector: (sel) => doc.body.querySelector(sel) || doc.head.querySelector(sel),
    querySelectorAll: (sel) => {
      docQsaCount += 1;
      return [...doc.body.querySelectorAll(sel), ...doc.head.querySelectorAll(sel)];
    }
  };
  doc.documentElement = new FakeEl('HTML', doc);
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.head = new FakeEl('HEAD', doc);
  doc.body = new FakeEl('BODY', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  // 搭建宿主设置弹窗 + 外部聊天容器
  const chatOutside = doc.createElement('div');
  chatOutside.id = 'chat-stream-outside';
  doc.body.appendChild(chatOutside);

  const modal = doc.createElement('div');
  modal.id = 'host-settings-dialog';
  modal.className = 'settings-modal-container';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', 'Settings');

  const splitRow = doc.createElement('div');
  splitRow.className = 'relative flex w-full h-full';
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  const sectionsWrap = doc.createElement('div');
  sectionsWrap.className = 'sidebar-sections';

  const makeSec = (hdrText, btnId, btnText, selected = false) => {
    const sec = doc.createElement('div');
    sec.className = 'settings-nav-section';
    const h = doc.createElement('div');
    h.className = 'host-group-heading';
    h.textContent = hdrText;
    const row = doc.createElement('div');
    row.className = 'relative group/nav-item mx-2';
    const b = doc.createElement('button');
    b.id = btnId;
    b.setAttribute('data-testid', btnId);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', selected ? 'true' : 'false');
    if (selected) b.className = 'host-nav-btn bg-sidebar-secondary';
    else b.className = 'host-nav-btn';
    b.textContent = btnText;
    row.appendChild(b);
    sec.appendChild(h);
    sec.appendChild(row);
    sectionsWrap.appendChild(sec);
    return b;
  };
  makeSec('首选项', 'settings-nav-item-General', '通用', true);
  makeSec('智能体', 'settings-nav-item-Browser', '浏览器', false);
  makeSec('跟随系统', 'settings-nav-item-Environment', '环境', false);
  makeSec('项目列表', 'settings-nav-item-ProjectDemo', 'Demo', false);
  sidebar.appendChild(sectionsWrap);

  const contentPane = doc.createElement('section');
  contentPane.id = 'host-right-pane';
  contentPane.setAttribute('data-settings-content-pane', 'true');
  const nativeBody = doc.createElement('div');
  nativeBody.id = 'native-general-body';
  contentPane.appendChild(nativeBody);

  splitRow.appendChild(sidebar);
  splitRow.appendChild(contentPane);
  modal.appendChild(splitRow);
  doc.body.appendChild(modal);

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.active = false; observers.push(this); }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    RegExp,
    String,
    Number,
    Boolean,
    Promise,
    setTimeout,
    clearTimeout,
    document: doc,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: (fn) => {
      const id = ++rafSeq;
      rafQueue.push({ id, fn });
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    },
    window: {
      document: doc,
      AGHostSettingsNavAlign: navAlign,
      addEventListener() { },
      removeEventListener() { },
      matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reducedMotion : false }),
      getComputedStyle: () => ({
        display: 'flex',
        visibility: 'visible',
        fontFamily: 'Segoe UI',
        fontSize: '13px',
        fontWeight: '400',
        lineHeight: '18px',
        letterSpacing: '0px',
        color: 'rgb(161, 161, 170)',
        opacity: '1',
        paddingLeft: '10px',
        gap: '6px',
        getPropertyValue: (k) => (k === '--foreground' || k === '--secondary-foreground' ? '#ececef' : '')
      })
    },
    buildNativeSettingsHtml: () => '<section id="ag-ns-root" class="ag-ns-page"></section>',
    buildAccountsPageHtml: () => '<section id="ag-ac-root" class="ag-ns-page"></section>',
    buildModelsPageHtml: () => '<section id="ag-md-root" class="ag-ns-page"></section>',
    buildCompactionProgressHtml: () => '<section id="ag-cp-root" class="ag-ns-page"></section>',
    buildComposerGlowPageHtml: () => '<section id="ag-cg-root" class="ag-ns-page"></section>'
  };
  sandbox.globalThis = sandbox;
  sandbox.window.window = sandbox.window;
  sandbox.window.requestAnimationFrame = sandbox.requestAnimationFrame;
  sandbox.window.cancelAnimationFrame = sandbox.cancelAnimationFrame;

  vm.runInNewContext(`${hostSettingsSrc}\nglobalThis.__createHostSettingsController = createHostSettingsController;`, sandbox);

  const ctrl = sandbox.__createHostSettingsController({
    t: (k) => (k === 'hostSettings.navLabel' ? 'Context Viewer' : k),
    getSnapshot: () => ({ lang: 'zh-CN' }),
    getNativeSettingsSnapshot: () => ({ lang: 'zh-CN' }),
    getAccountsPageSnapshot: () => ({ lang: 'zh-CN', accounts: [] })
  });

  ctrl.start({ watchDom: true });
  const initialState = ctrl.getStateForTest();
  assert.equal(initialState.mounted, true, '首次启动后应挂载 Context Viewer 导航');
  assert.equal(initialState.groupHeaderMounted, true, '首次启动后应挂载独立分类标题');

  const qsaAfterFirstMount = docQsaCount;
  const perfAfterFirst = ctrl.getPerfStatsForTest();
  assert.equal(perfAfterFirst.fullScanCount, 1);

  // 1) 连续 10 次幂等调用 syncModalMount() -> 全部走 O(1) 快速短路，零新增 fullScan 与零新增 document.querySelectorAll
  for (let i = 0; i < 10; i++) {
    assert.equal(ctrl.syncModalMount(), true);
  }
  const perfAfterIdempotent = ctrl.getPerfStatsForTest();
  assert.equal(perfAfterIdempotent.fullScanCount, 1, '稳固挂载且路由未变时不得触发全量重扫');
  assert.equal(perfAfterIdempotent.fastShortCircuitCount, 10, '10 次幂等调用必须全部走快速短路');
  assert.equal(docQsaCount, qsaAfterFirstMount, '幂等短路期间不得产生任何全文档 querySelectorAll');

  // 2) 弹窗外部高频流式 DOM 突变 -> 直接降噪忽略，不调度 rAF 同步
  const bodyObserver = observers[0];
  assert.ok(bodyObserver && bodyObserver.active);
  const streamChunk = doc.createElement('span');
  bodyObserver.cb([
    { type: 'childList', target: chatOutside, addedNodes: [streamChunk], removedNodes: [] },
    { type: 'childList', target: chatOutside, addedNodes: [streamChunk], removedNodes: [] }
  ]);
  assert.equal(rafQueue.length, 0, '设置弹窗外部的流式输出 DOM 变更不得调度设置页重扫');
  assert.ok(ctrl.getPerfStatsForTest().observerIgnoredOutsideCount >= 2);

  // 3) 弹窗内部高频连续 15 次突变 -> rAF 微批合并为单次帧同步，且该次同步走 O(1) 快速短路
  const innerMutationBatch = Array.from({ length: 15 }, () => ({
    type: 'childList',
    target: nativeBody,
    addedNodes: [doc.createElement('div')],
    removedNodes: []
  }));
  bodyObserver.cb(innerMutationBatch);
  bodyObserver.cb(innerMutationBatch);
  assert.equal(rafQueue.length, 1, '同一帧内多次内部 DOM 突变必须合并为单次 requestAnimationFrame');

  const qsaBeforeRaf = docQsaCount;
  const queued = rafQueue.splice(0);
  for (const job of queued) job.fn();
  const perfAfterRaf = ctrl.getPerfStatsForTest();
  assert.equal(perfAfterRaf.rafBatchCount, 1);
  assert.equal(perfAfterRaf.fullScanCount, 1, 'rAF 回调中稳固挂载时应 O(1) 幂等短路');
  assert.equal(perfAfterRaf.fastShortCircuitCount, 11);
  assert.equal(docQsaCount, qsaBeforeRaf, 'rAF 幂等短路不得再扫全文档 querySelectorAll');

  // 4) 切页轻量 GPU 微过渡 + prefers-reduced-motion 遵守
  reducedMotion = false;
  assert.equal(ctrl.activateHostPage({ page: 'settings' }), true);
  assert.equal(ctrl.getPageHost().getAttribute('data-ag-hs-entering'), 'true', '常规模式下切入插件页应触发轻量 GPU 进入微过渡');

  reducedMotion = true;
  assert.equal(ctrl.activateHostPage({ page: 'accounts' }), true);
  assert.equal(ctrl.getAccountsPageHost().getAttribute('data-ag-hs-entering'), null, 'prefers-reduced-motion: reduce 模式下不得附加动画标记');

  ctrl.dispose();
  assert.equal(rafQueue.length, 0);
});
