'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const nextPrompt = require('../lib/meter-next-prompt');
const stepTranslator = require('../lib/meter-step-translator');
const workStepsMod = require('../src/renderer/work-steps-translator');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createWorkStepsHarness(initialHidden = false) {
  const observers = [];
  const docListeners = new Map();
  let hidden = Boolean(initialHidden);
  let closestCalls = 0;

  class MiniNode {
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
      this.ownerDocument = null;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    appendChild(child) {
      child.ownerDocument = this.ownerDocument;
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
        const containsAm = s.match(/^\[([^=*^~$\]]+)\*="([^"]*)"(?:\s+i)?\]$/);
        if (containsAm) {
          const val = this.getAttribute(containsAm[1]);
          return val !== null && val.toLowerCase().includes(containsAm[2].toLowerCase());
        }
        const prefixAm = s.match(/^\[([^=*^~$\]]+)\^="([^"]*)"(?:\s+i)?\]$/);
        if (prefixAm) {
          const val = this.getAttribute(prefixAm[1]);
          return val !== null && val.toLowerCase().startsWith(prefixAm[2].toLowerCase());
        }
        const am = s.match(/^\[([^=*^~$\]]+?)(?:="([^"]*)")?(?:\s+i)?\]$/);
        if (am) {
          const val = this.getAttribute(am[1]);
          if (val === null) return false;
          if (am[2] === undefined) return true;
          return val.toLowerCase() === am[2].toLowerCase();
        }
        return this.tagName === s.toUpperCase();
      });
    }
    closest(sel) {
      closestCalls += 1;
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const body = new MiniNode(1, 'BODY');
  const doc = {
    body,
    documentElement: body,
    get hidden() {
      return hidden;
    },
    get visibilityState() {
      return hidden ? 'hidden' : 'visible';
    },
    createElement(tag) {
      const el = new MiniNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new MiniNode(3, null, String(txt ?? ''));
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow) {
      const list = [];
      const walk = (n) => {
        if (!n) return;
        if (n.nodeType === 3 && (whatToShow & 4)) list.push(n);
        for (const ch of n.childNodes || []) walk(ch);
      };
      walk(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return idx < list.length ? list[idx] : null;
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
    setHidden(nextHidden) {
      hidden = Boolean(nextHidden);
      for (const fn of Array.from(docListeners.get('visibilitychange') || [])) {
        fn({ type: 'visibilitychange' });
      }
    },
    getListenerCount(type) {
      return (docListeners.get(type) || new Set()).size;
    }
  };
  body.ownerDocument = doc;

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

  const rafQueue = [];
  let rafSeq = 0;
  const win = {
    __AGY_I18N_STATE__: { enabled: true },
    location: { href: 'http://127.0.0.1/c/session-r8' },
    requestAnimationFrame(fn) {
      const id = ++rafSeq;
      rafQueue.push({ id, fn, cancelled: false });
      return id;
    },
    cancelAnimationFrame(id) {
      for (const item of rafQueue) {
        if (item.id === id) item.cancelled = true;
      }
    }
  };

  const flushOneRaf = () => {
    while (rafQueue.length > 0) {
      const item = rafQueue.shift();
      if (!item.cancelled) {
        item.fn();
        return true;
      }
    }
    return false;
  };

  const getPendingRafCount = () => rafQueue.filter((x) => !x.cancelled).length;

  const emitMutations = (list) => {
    for (const ob of observers) {
      if (ob.active) ob.cb(list);
    }
  };

  return {
    doc,
    body,
    win,
    MockMutationObserver,
    emitMutations,
    flushOneRaf,
    getPendingRafCount,
    getClosestCalls: () => closestCalls,
    resetClosestCalls: () => { closestCalls = 0; }
  };
}

test('R8-05-A: CloudCode 429 cooldown blocks subsequent requests unconditionally even when allowGetModelResponseFallback is false', async () => {
  nextPrompt.resetCloudCodeCooldownForTest();
  nextPrompt.resetNextPromptCacheForTest();

  let cloudCalls = 0;
  let returnStatus = 429;
  const mockFetch = async () => {
    cloudCalls += 1;
    if (returnStatus === 429) {
      return {
        ok: false,
        status: 429,
        text: async () => JSON.stringify({ error: { message: 'Quota exceeded' } })
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        response: {
          candidates: [{ content: { parts: [{ text: '重新运行测试并核对结果' }] } }]
        }
      })
    };
  };

  const baseInput = {
    cascadeId: 'r8-05-conv',
    turnId: 't1',
    turns: [
      { role: 'user', sourceType: 'user', text: '帮我修复限流逻辑', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: '已经完成修复，请验证效果。', status: 'completed' }
    ]
  };

  const t0 = 1_780_000_000_000;
  const baseOpts = {
    fetch: mockFetch,
    accessToken: 'ya29.r805_test_token_alpha',
    projectId: 'proj-r805',
    directGoogleInternalApiEnabled: true,
    cooldownMs: 60_000,
    nowMs: t0
  };

  const firstRes = await nextPrompt.predictNextPromptAsync(baseInput, baseOpts);
  assert.equal(firstRes.ok, false);
  assert.equal(firstRes.abstained, true);
  assert.ok(cloudCalls >= 1);
  const callsAfter429 = cloudCalls;

  const secondRes = await nextPrompt.predictNextPromptAsync(baseInput, {
    ...baseOpts,
    nowMs: t0 + 10_000
  });
  assert.equal(secondRes.ok, false);
  assert.equal(secondRes.abstained, true);
  assert.equal(secondRes.reason, 'cloudcode_cooldown');
  assert.equal(secondRes.cooldownActive, true);
  assert.equal(secondRes.requestCount, 0);
  assert.equal(cloudCalls, callsAfter429);

  const inlineCooldownRes = await nextPrompt.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: '帮我检查', cascadeId: 'r8-05-conv' },
    { ...baseOpts, mode: 'inline', nowMs: t0 + 25_000 }
  );
  assert.equal(inlineCooldownRes.ok, false);
  assert.equal(inlineCooldownRes.abstained, true);
  assert.equal(inlineCooldownRes.reason, 'cloudcode_cooldown');
  assert.equal(inlineCooldownRes.cooldownActive, true);
  assert.equal(inlineCooldownRes.requestCount, 0);
  assert.equal(cloudCalls, callsAfter429);

  let fallbackCalls = 0;
  const fbRes = await nextPrompt.predictNextPromptAsync(baseInput, {
    ...baseOpts,
    nowMs: t0 + 30_000,
    allowGetModelResponseFallback: true,
    connect: async () => ({
      call: async () => {
        fallbackCalls += 1;
        return { response: '继续执行回归测试集' };
      }
    })
  });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.transport, 'get_model_response_fallback');
  assert.equal(fbRes.cloudCodeError, 'cloudcode_cooldown');
  assert.equal(fbRes.suggestion, '继续执行回归测试集');
  assert.equal(fallbackCalls, 1);
  assert.equal(cloudCalls, callsAfter429);

  returnStatus = 200;
  const recoveredRes = await nextPrompt.predictNextPromptAsync(baseInput, {
    ...baseOpts,
    nowMs: t0 + 61_000
  });
  assert.equal(recoveredRes.ok, true);
  assert.equal(recoveredRes.suggestion, '重新运行测试并核对结果');
  assert.equal(cloudCalls, callsAfter429 + 1);

  nextPrompt.resetCloudCodeCooldownForTest();
  nextPrompt.resetNextPromptCacheForTest();
});

test('R8-05-B: cache key and Single-Flight isolate strictIsolation and auth fingerprint without leaking plaintext secrets', async () => {
  nextPrompt.resetCloudCodeCooldownForTest();
  nextPrompt.resetNextPromptCacheForTest();

  const ctx = nextPrompt.buildPredictionContext({
    cascadeId: 'r8-05-key',
    turns: [
      { role: 'user', sourceType: 'user', text: '跑一下构建并验证', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: '构建与测试已完成。', status: 'completed' }
    ]
  });

  const secretTokenA = 'ya29.secret_token_user_alpha_99887766';
  const secretTokenB = 'ya29.secret_token_user_beta_11223344';
  const customKeyA = 'sk-custom-predict-key-alpha-secret';
  const customKeyB = 'sk-custom-predict-key-beta-secret';

  const keyStrict = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyA,
    predictStrictIsolation: true
  });
  const keyFallback = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyA,
    predictStrictIsolation: false
  });
  const keyOtherCustomKey = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyB,
    predictStrictIsolation: true
  });
  const keyHostTokenA = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'host_account',
    accessToken: secretTokenA,
    directGoogleInternalApiEnabled: true
  });
  const keyHostTokenB = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'host_account',
    accessToken: secretTokenB,
    directGoogleInternalApiEnabled: true
  });
  const keyHostDirectOff = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', {
    predictBackend: 'host_account',
    accessToken: secretTokenA,
    directGoogleInternalApiEnabled: false
  });

  assert.notEqual(keyStrict, keyFallback);
  assert.notEqual(keyStrict, keyOtherCustomKey);
  assert.notEqual(keyHostTokenA, keyHostTokenB);
  assert.notEqual(keyHostTokenA, keyHostDirectOff);

  for (const k of [keyStrict, keyFallback, keyOtherCustomKey, keyHostTokenA, keyHostTokenB]) {
    assert.equal(k.includes(secretTokenA), false);
    assert.equal(k.includes(secretTokenB), false);
    assert.equal(k.includes(customKeyA), false);
    assert.equal(k.includes(customKeyB), false);
  }

  const gates = [];
  let genCalls = 0;
  const makeGen = (label) => async () => {
    genCalls += 1;
    await new Promise((resolve) => gates.push(resolve));
    return { ok: true, transport: 'mock', model: 'gpt-4o-mini', rawText: `核对 ${label} 的执行结果`, latencyMs: 5 };
  };

  const input = {
    cascadeId: 'r8-05-sf',
    turns: [
      { role: 'user', sourceType: 'user', text: '跑一下构建并验证', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: '构建与测试已完成。', status: 'completed' }
    ]
  };

  const pStrictA1 = nextPrompt.predictNextPromptAsync(input, {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyA,
    predictStrictIsolation: true,
    generateFn: makeGen('strict-A')
  });
  const pStrictA2 = nextPrompt.predictNextPromptAsync(input, {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyA,
    predictStrictIsolation: true,
    generateFn: makeGen('strict-A-dup')
  });
  const pFallbackA = nextPrompt.predictNextPromptAsync(input, {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyA,
    predictStrictIsolation: false,
    generateFn: makeGen('fallback-A')
  });
  const pStrictB = nextPrompt.predictNextPromptAsync(input, {
    predictBackend: 'custom_endpoint',
    predictCustomBaseUrl: 'https://api.example.com/v1',
    predictCustomModel: 'gpt-4o-mini',
    predictCustomApiKey: customKeyB,
    predictStrictIsolation: true,
    generateFn: makeGen('strict-B')
  });

  await sleep(15);
  assert.equal(genCalls, 3);
  for (const release of gates) release();

  const [rStrictA1, rStrictA2, rFallbackA, rStrictB] = await Promise.all([pStrictA1, pStrictA2, pFallbackA, pStrictB]);
  assert.equal(rStrictA1.suggestion, '核对 strict-A 的执行结果');
  assert.equal(rStrictA2.suggestion, '核对 strict-A 的执行结果');
  assert.equal(rStrictA2.singleFlightHit, true);
  assert.equal(rFallbackA.suggestion, '核对 fallback-A 的执行结果');
  assert.equal(rStrictB.suggestion, '核对 strict-B 的执行结果');

  nextPrompt.resetNextPromptCacheForTest();
});

test('R8-06-A: Single-Flight anchor loss never poisons waiting item bar.js with first-flight foo.js in response or L1/L2 cache', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r806-poison-'));
  const cacheFile = path.join(tmpDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  try {
    const fooText = 'Inspect foo.js and verify alpha.ts carefully';
    const barText = 'Inspect bar.js and verify beta.ts carefully';
    const bazText = 'Inspect baz.js and verify gamma.ts carefully';

    let mode = 'drop_second_anchor';
    let transportCalls = 0;
    const transportFn = async ({ channel, maskedTexts }) => {
      if (channel !== 'gtx') return { ok: false, error: 'gtx_only' };
      transportCalls += 1;
      await sleep(25);
      if (mode === 'drop_second_anchor') {
        return {
          ok: true,
          translations: maskedTexts.map(() => '仔细检查 ACVTK0X 并核对实现逻辑')
        };
      }
      return {
        ok: true,
        translations: maskedTexts.map(() => '仔细检查 ACVTK0X 并验证 ACVTK1X')
      };
    };

    const [resFoo, resBar] = await Promise.all([
      stepTranslator.translateWorkStepsBatchAsync(
        { texts: [fooText], targetLang: 'zh-CN' },
        { transportFn, cacheFilePath: cacheFile, diskFlushDebounceMs: 15 }
      ),
      stepTranslator.translateWorkStepsBatchAsync(
        { texts: [barText], targetLang: 'zh-CN' },
        { transportFn, cacheFilePath: cacheFile, diskFlushDebounceMs: 15 }
      )
    ]);

    assert.equal(transportCalls, 1);
    assert.equal(resFoo.ok, true);
    assert.equal(resFoo.translations[fooText], '仔细检查 foo.js 并核对实现逻辑');

    assert.equal(resBar.ok, false);
    assert.equal(resBar.translations[barText], undefined);
    assert.equal(JSON.stringify(resBar.translations).includes('foo.js'), false);

    await sleep(45);
    assert.equal(fs.existsSync(cacheFile), true);
    const diskAfterPoisonAttempt = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.equal(Object.keys(diskAfterPoisonAttempt.entries).length, 1);

    mode = 'keep_all_anchors';
    const resBarRetry = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [barText], targetLang: 'zh-CN' },
      { transportFn, cacheFilePath: cacheFile, diskFlushDebounceMs: 15 }
    );
    assert.equal(transportCalls, 2);
    assert.equal(resBarRetry.ok, true);
    assert.equal(resBarRetry.translations[barText], '仔细检查 bar.js 并验证 beta.ts');
    assert.equal(resBarRetry.translations[barText].includes('foo.js'), false);

    const resBazFromTpl = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [bazText], targetLang: 'zh-CN' },
      { transportFn, cacheFilePath: cacheFile, diskFlushDebounceMs: 15 }
    );
    assert.equal(transportCalls, 2);
    assert.equal(resBazFromTpl.ok, true);
    assert.equal(resBazFromTpl.source, 'cache');
    assert.equal(resBazFromTpl.translations[bazText], '仔细检查 baz.js 并验证 gamma.ts');
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R8-06-B: L2 disk cache merges existing disk entries before atomic random-suffix temp rename', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r806-l2-merge-'));
  const cacheFile = path.join(tmpDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  const origRenameSync = fs.renameSync;
  const capturedTmpPaths = [];
  fs.renameSync = function patchedRenameSync(src, dst) {
    if (dst === cacheFile) capturedTmpPaths.push(src);
    return origRenameSync.call(fs, src, dst);
  };

  try {
    const firstInput = 'Check first-module.js build artifacts';
    const r1 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [firstInput], targetLang: 'zh-CN' },
      {
        cacheFilePath: cacheFile,
        diskFlushDebounceMs: 10,
        transportFn: async ({ channel }) => (channel === 'gtx'
          ? { ok: true, translations: ['检查 ACVTK0X 构建产物'] }
          : { ok: false })
      }
    );
    assert.equal(r1.ok, true);
    await sleep(40);

    const concurrentExternalKey = 'zh-CN|external_peer_entry_001';
    const currentDisk = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    currentDisk.entries[concurrentExternalKey] = '外部进程同步落盘的译文';
    fs.writeFileSync(cacheFile, JSON.stringify(currentDisk), 'utf8');

    const secondInput = 'Verify second-module.js output logs';
    const r2 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [secondInput], targetLang: 'zh-CN' },
      {
        cacheFilePath: cacheFile,
        diskFlushDebounceMs: 10,
        transportFn: async ({ channel }) => (channel === 'gtx'
          ? { ok: true, translations: ['验证 ACVTK0X 输出日志'] }
          : { ok: false })
      }
    );
    assert.equal(r2.ok, true);
    await sleep(40);

    const mergedDisk = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.equal(mergedDisk.entries[concurrentExternalKey], '外部进程同步落盘的译文');
    assert.equal(Object.values(mergedDisk.entries).includes('检查 first-module.js 构建产物'), true);
    assert.equal(Object.values(mergedDisk.entries).includes('验证 second-module.js 输出日志'), true);

    assert.ok(capturedTmpPaths.length >= 2);
    for (const p of capturedTmpPaths) {
      assert.match(path.basename(p), /\.tmp\.\d+\.\d+\.[0-9a-f]{12}$/);
    }
    const leftovers = fs.readdirSync(tmpDir).filter((name) => name.includes('.tmp.'));
    assert.deepEqual(leftovers, []);
  } finally {
    fs.renameSync = origRenameSync;
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R8-07-A: streaming English suffix appended onto translated thought text reconstructs full English and re-translates cleanly', async () => {
  const h = createWorkStepsHarness(false);
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');
    const para = h.doc.createElement('p');
    const txt = h.doc.createTextNode('Checking the build pipeline');
    para.appendChild(txt);
    thoughtBody.appendChild(para);
    scope.appendChild(thoughtBody);
    h.body.appendChild(scope);

    const requestedTexts = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 20,
      translateBatch: async ({ texts }) => {
        requestedTexts.push(...texts);
        const translations = {};
        for (const t of texts) {
          if (t === 'Checking the build pipeline') {
            translations[t] = '正在检查构建流水线';
          } else if (t === 'Checking the build pipeline and verifying all unit tests.') {
            translations[t] = '正在检查构建流水线并验证所有单元测试。';
          }
        }
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(35);
    assert.equal(txt.nodeValue, '正在检查构建流水线');
    assert.deepEqual(requestedTexts, ['Checking the build pipeline']);

    txt.nodeValue = '正在检查构建流水线 and';
    h.emitMutations([{ type: 'characterData', target: txt }]);
    await sleep(8);

    txt.nodeValue = '正在检查构建流水线 and verifying all unit tests.';
    h.emitMutations([{ type: 'characterData', target: txt }]);
    await sleep(60);

    assert.equal(txt.nodeValue, '正在检查构建流水线并验证所有单元测试。');
    assert.equal(requestedTexts.includes('Checking the build pipeline and verifying all unit tests.'), true);

    ctrl.setEnabled(false);
    assert.equal(txt.nodeValue, 'Checking the build pipeline and verifying all unit tests.');
    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R8-07-B: isForbiddenElement is cached per parent element in WeakMap and deferred until debounce settlement', async () => {
  const h = createWorkStepsHarness(false);
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');

    const mdWrap = h.doc.createElement('div');
    mdWrap.className = 'markdown-body';
    const mdP = h.doc.createElement('p');
    const mdText = h.doc.createTextNode('Initial markdown stream');
    mdP.appendChild(mdText);
    mdWrap.appendChild(mdP);

    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');
    const thoughtP = h.doc.createElement('p');
    const thoughtTextA = h.doc.createTextNode('Streaming thought chunk');
    const thoughtTextB = h.doc.createTextNode('Another sibling thought line');
    thoughtP.appendChild(thoughtTextA);
    thoughtP.appendChild(thoughtTextB);
    thoughtBody.appendChild(thoughtP);

    scope.appendChild(mdWrap);
    scope.appendChild(thoughtBody);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 40,
      translateBatch: async ({ texts }) => {
        const translations = {};
        for (const t of texts) translations[t] = `译文:${t}`;
        return { ok: true, translations };
      }
    });

    ctrl.start();
    h.body.appendChild(scope);
    h.resetClosestCalls();
    const forbiddenBeforeBurst = ctrl.getStats().forbiddenEvalCount;

    for (let i = 1; i <= 15; i++) {
      mdText.nodeValue = `Initial markdown stream token ${i}`;
      thoughtTextA.nodeValue = `Streaming thought chunk number ${i}`;
      h.emitMutations([
        { type: 'characterData', target: mdText },
        { type: 'characterData', target: thoughtTextA }
      ]);
    }

    assert.equal(h.getClosestCalls(), 0);
    const evalsAfterBurst = ctrl.getStats().forbiddenEvalCount;
    assert.ok(evalsAfterBurst - forbiddenBeforeBurst <= 2);

    await sleep(75);
    assert.equal(mdText.nodeValue, 'Initial markdown stream token 15');
    assert.equal(thoughtTextA.nodeValue, '译文:Streaming thought chunk number 15');
    const evalsAfterSettle = ctrl.getStats().forbiddenEvalCount;
    assert.equal(evalsAfterSettle - forbiddenBeforeBurst, 2);

    h.resetClosestCalls();
    thoughtTextB.nodeValue = 'Another sibling thought line updated';
    h.emitMutations([{ type: 'characterData', target: thoughtTextB }]);
    await sleep(75);

    assert.equal(thoughtTextB.nodeValue, '译文:Another sibling thought line updated');
    assert.equal(ctrl.getStats().forbiddenEvalCount, evalsAfterSettle);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R8-07-C: hidden document suspends sliced scanning until visibilitychange and scanNow uses slice budget without blocking', async () => {
  const h = createWorkStepsHarness(true);
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const nodes = [];
    for (let i = 1; i <= 24; i++) {
      const row = h.doc.createElement('div');
      const txt = h.doc.createTextNode(`Thought for ${i}s ›`);
      row.appendChild(txt);
      scope.appendChild(row);
      nodes.push(txt);
    }
    h.body.appendChild(scope);

    let fakeNow = 0;
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      sliceBudgetMs: 1.5,
      now: () => {
        fakeNow += 0.5;
        return fakeNow;
      }
    });

    ctrl.start();
    assert.equal(h.doc.getListenerCount('visibilitychange'), 1);
    assert.equal(ctrl.getStats().pausedByVisibility, true);
    assert.equal(h.getPendingRafCount(), 0);
    assert.equal(nodes[0].nodeValue, 'Thought for 1s ›');

    ctrl.scanNow();
    assert.equal(h.getPendingRafCount(), 0);
    assert.equal(nodes[0].nodeValue, 'Thought for 1s ›');

    h.doc.setHidden(false);
    assert.equal(ctrl.getStats().pausedByVisibility, false);
    const translatedAfterFirstSlice = nodes.filter((n) => n.nodeValue.startsWith('已思考')).length;
    assert.ok(translatedAfterFirstSlice > 0 && translatedAfterFirstSlice < nodes.length);
    assert.equal(h.getPendingRafCount(), 1);

    h.doc.setHidden(true);
    assert.equal(h.getPendingRafCount(), 0);
    const translatedWhileHidden = nodes.filter((n) => n.nodeValue.startsWith('已思考')).length;
    assert.equal(translatedWhileHidden, translatedAfterFirstSlice);

    h.doc.setHidden(false);
    let guard = 0;
    while (h.flushOneRaf() && guard < 20) {
      guard += 1;
    }
    assert.equal(nodes.every((n) => n.nodeValue.startsWith('已思考')), true);

    const extraRow = h.doc.createElement('div');
    const extraNodes = [];
    for (let i = 25; i <= 48; i++) {
      const r = h.doc.createElement('div');
      const t = h.doc.createTextNode(`Worked for ${i}s ›`);
      r.appendChild(t);
      extraRow.appendChild(r);
      extraNodes.push(t);
    }
    scope.appendChild(extraRow);

    ctrl.scanNow(extraRow);
    const afterFirstScanNowSlice = extraNodes.filter((n) => n.nodeValue.startsWith('已工作')).length;
    assert.ok(afterFirstScanNowSlice > 0 && afterFirstScanNowSlice < extraNodes.length);
    assert.equal(h.getPendingRafCount(), 1);

    let guard2 = 0;
    while (h.flushOneRaf() && guard2 < 20) {
      guard2 += 1;
    }
    assert.equal(extraNodes.every((n) => n.nodeValue.startsWith('已工作')), true);

    ctrl.dispose();
    assert.equal(h.doc.getListenerCount('visibilitychange'), 0);
  } finally {
    global.MutationObserver = prevMO;
  }
});
