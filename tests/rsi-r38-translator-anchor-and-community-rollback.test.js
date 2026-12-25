'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const stepTranslator = require('../lib/meter-step-translator');
const AGCommunityLounge = require('../src/renderer/community-lounge');

const ROOT = path.resolve(__dirname, '..');
const COMMUNITY_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasLoneSurrogate(str) {
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next < 0xDC00 || next > 0xDFFF) return true;
      i += 1;
    } else if (code >= 0xDC00 && code <= 0xDFFF) {
      return true;
    }
  }
  return false;
}

function createCommunityMockEnv() {
  const docListeners = new Map();
  const winListeners = new Map();
  const storageMap = new Map();

  function addListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function dispatch(store, ev) {
    const e = {
      type: ev?.type || '',
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.propagationStopped = true; },
      ...ev
    };
    for (const cap of [true, false]) {
      const set = store.get(`${e.type}:${cap}`);
      if (!set) continue;
      for (const fn of Array.from(set)) fn(e);
    }
    return e;
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || el.nodeType !== 1) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    const comboMatch = s.match(/^([a-zA-Z0-9_-]+)?((?:\.[a-zA-Z0-9_-]+)*)((?:\[[^\]]+\])*)$/);
    if (comboMatch && (comboMatch[1] || comboMatch[2] || comboMatch[3])) {
      if (comboMatch[1] && el.tagName.toLowerCase() !== comboMatch[1].toLowerCase()) return false;
      if (comboMatch[2]) {
        const clsList = comboMatch[2].slice(1).split('.');
        if (!clsList.every((c) => el.classList.contains(c))) return false;
      }
      if (comboMatch[3]) {
        const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
        let am;
        while ((am = attrRe.exec(comboMatch[3])) !== null) {
          const name = am[1];
          if (am[2] === undefined) {
            if (name === 'hidden') {
              if (!el.hidden && !el.hasAttribute('hidden')) return false;
            } else if (!el.hasAttribute(name)) {
              return false;
            }
          } else if (el.getAttribute(name) !== am[2]) {
            return false;
          }
        }
      }
      return true;
    }
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

  function matchSel(el, sel) {
    const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      const chain = part.split(/\s+/).filter(Boolean);
      if (chain.length === 1) {
        if (matchSingleSelector(el, chain[0])) return true;
        continue;
      }
      if (!matchSingleSelector(el, chain[chain.length - 1])) continue;
      let cur = el.parentNode;
      let idx = chain.length - 2;
      while (cur && idx >= 0) {
        if (matchSingleSelector(cur, chain[idx])) idx -= 1;
        cur = cur.parentNode;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  function makeTextNode(text, ownerDoc) {
    return {
      nodeType: 3,
      ownerDocument: ownerDoc,
      parentNode: null,
      textContent: String(text ?? '')
    };
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const style = {
      setProperty(k, v) { this[k] = String(v ?? ''); },
      getPropertyValue(k) { return this[k] || ''; },
      removeProperty(k) { delete this[k]; }
    };
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children,
      childNodes: children,
      style,
      hidden: false,
      disabled: false,
      isConnected: false,
      value: '',
      href: '',
      src: '',
      alt: '',
      title: '',
      type: '',
      scrollHeight: 600,
      scrollTop: 0,
      clientHeight: 600,
      _text: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const val = String(v || '');
        attrs.set('id', val);
        if (val) ownerDoc._byId.set(val, el);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force !== undefined ? Boolean(force) : !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      get firstChild() { return children[0] || null; },
      get textContent() {
        if (!children.length) return el._text;
        return el._text + children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() { return el._html || ''; },
      set innerHTML(v) {
        children.length = 0;
        el._text = '';
        el._html = String(v ?? '');
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'src') el.src = val;
        if (key === 'href') el.href = val;
        if (key === 'alt') el.alt = val;
        if (key === 'hidden') el.hidden = true;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        if (key === 'src' && el.src) return el.src;
        if (key === 'href' && el.href) return el.href;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (String(k) === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const sub of Array.from(child.children || [])) {
            el.appendChild(sub);
          }
          return child;
        }
        if (child.parentNode && child.parentNode !== el && child.parentNode.removeChild) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        children.push(child);
        if (el.isConnected && child.nodeType === 1) child.isConnected = true;
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el && child.parentNode.removeChild) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        if (el.isConnected && child.nodeType === 1) child.isConnected = true;
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          if (child.nodeType === 1) child.isConnected = false;
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children) {
          ch.parentNode = null;
          if (ch.nodeType === 1) ch.isConnected = false;
        }
        children.length = 0;
        el._text = '';
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchSel(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.nodeType === 1) {
              if (matchSel(ch, sel)) out.push(ch);
              walk(ch);
            }
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const set = listeners.get(type);
        if (set) set.delete(fn);
      },
      dispatchEvent(ev) {
        const e = {
          type: ev?.type || '',
          target: ev?.target || el,
          currentTarget: el,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          ...ev
        };
        const set = listeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        return e;
      },
      click() {
        return el.dispatchEvent({ type: 'click', target: el });
      },
      focus() { ownerDoc.activeElement = el; }
    };
    return el;
  }

  const doc = {
    _byId: new Map(),
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    createTextNode(text) { return makeTextNode(text, doc); },
    createDocumentFragment() {
      const frag = {
        nodeType: 11,
        children: [],
        appendChild(ch) {
          if (ch) frag.children.push(ch);
          return ch;
        }
      };
      return frag;
    },
    getElementById(id) { return doc._byId.get(String(id || '')) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatch(docListeners, ev); }
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    screenX: 100,
    screenY: 80,
    innerWidth: 1280,
    innerHeight: 860,
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatch(winListeners, ev); }
  };

  const storage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  return { doc, win, storage, storageMap };
}

function installFakeTimers(t, startNowMs = 1_767_500_000_000) {
  let nowMs = startNowMs;
  let nextId = 1;
  const timers = new Map();
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origNow = Date.now;

  Date.now = () => nowMs;
  globalThis.setTimeout = (fn, delay = 0, ...args) => {
    const id = nextId++;
    const ms = Math.max(0, Number(delay) || 0);
    timers.set(id, { fn, args, dueAt: nowMs + ms });
    return {
      _fakeTimerId: id,
      unref() {}
    };
  };
  globalThis.clearTimeout = (handle) => {
    const id = typeof handle === 'object' && handle ? handle._fakeTimerId : handle;
    timers.delete(id);
  };

  t.after(() => {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    Date.now = origNow;
  });

  function advanceBy(ms) {
    const target = nowMs + ms;
    while (true) {
      let nextEntry = null;
      for (const [id, entry] of timers.entries()) {
        if (entry.dueAt <= target) {
          if (!nextEntry || entry.dueAt < nextEntry.entry.dueAt || (entry.dueAt === nextEntry.entry.dueAt && id < nextEntry.id)) {
            nextEntry = { id, entry };
          }
        }
      }
      if (!nextEntry) break;
      timers.delete(nextEntry.id);
      nowMs = nextEntry.entry.dueAt;
      nextEntry.entry.fn(...nextEntry.entry.args);
    }
    nowMs = target;
  }

  return {
    advanceBy,
    pendingCount: () => timers.size
  };
}

test('R38-01-A: 上游丢弃 ACVTK0X 时严禁污染 L1/L2 缓存并自动降级备选渠道救回，全渠道损坏则拒绝写盘', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r38-anchor-guard-'));
  const cacheFile = path.join(tmpDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  t.after(() => {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const sampleText = 'Inspect lib/meter-step-translator.js and verify checkAnchorGuard carefully';
  const calledChannels = [];

  const rescueRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [sampleText], targetLang: 'zh-CN' },
    {
      cacheFilePath: cacheFile,
      diskFlushDebounceMs: 10,
      transportFn: async ({ channel, maskedTexts }) => {
        calledChannels.push(channel);
        if (channel === 'gtx') {
          return {
            ok: true,
            translations: maskedTexts.map(() => '仔细检查核心文件并验证逻辑')
          };
        }
        if (channel === 'external_model') {
          return {
            ok: true,
            model: 'deepseek-chat',
            translations: maskedTexts.map(() => '检查 ACVTK0X 并仔细验证 ACVTK1X')
          };
        }
        return { ok: false, error: 'unused' };
      }
    }
  );

  assert.deepEqual(calledChannels, ['gtx', 'external_model']);
  assert.equal(rescueRes.ok, true);
  assert.equal(rescueRes.source, 'external_model:deepseek-chat');
  assert.equal(rescueRes.translations[sampleText], '检查 lib/meter-step-translator.js 并仔细验证 checkAnchorGuard');
  assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().l1Size, 1);

  await sleep(35);
  assert.equal(fs.existsSync(cacheFile), true);
  const diskSaved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const savedVals = Object.values(diskSaved.entries || {});
  assert.equal(savedVals.length, 1);
  assert.equal(savedVals[0], '检查 lib/meter-step-translator.js 并仔细验证 checkAnchorGuard');
  assert.equal(savedVals.some((v) => v.includes('核心文件')), false);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  const poisonCacheFile = path.join(tmpDir, 'work-steps-poison-guard.json');
  const allBrokenChannels = [];
  const allBrokenInput = 'Run `npm test` on src/renderer/community-lounge.js before merging';

  const brokenRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [allBrokenInput], targetLang: 'zh-CN' },
    {
      cacheFilePath: poisonCacheFile,
      diskFlushDebounceMs: 10,
      transportFn: async ({ channel, maskedTexts }) => {
        allBrokenChannels.push(channel);
        return {
          ok: true,
          model: channel === 'cloudcode' ? 'gemini-3-flash' : 'fallback-llm',
          translations: maskedTexts.map(() => '在合并之前先在社区模块上运行测试')
        };
      }
    }
  );

  assert.deepEqual(allBrokenChannels, ['gtx', 'external_model', 'cloudcode']);
  assert.equal(brokenRes.ok, false);
  assert.equal(brokenRes.translatedCount, 0);
  assert.equal(brokenRes.translations[allBrokenInput], undefined);
  assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().l1Size, 0);
  assert.equal(stepTranslator.getWorkStepsTranslatorCacheStats().templateSize, 0);

  await sleep(35);
  assert.equal(fs.existsSync(poisonCacheFile), false);
});

test('R38-01-B: Google AT 渠道单条损坏锚点自动走 GTX 另一通道救回，CloudCode 请求 UA 同步升级至 antigravity/2.43.1', async (t) => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  t.after(() => stepTranslator.clearWorkStepsTranslationCacheForTest());

  const okItem = 'Verify clean status in package.json now';
  const brokenOnAtItem = 'Audit rollback behavior inside src/renderer/community-lounge.js thoroughly';
  const seenRequests = [];

  const mockFetch = async (urlStr, init) => {
    const reqInit = init || {};
    const u = new URL(urlStr);
    const client = u.searchParams.get('client');
    seenRequests.push({ pathname: u.pathname, client, method: reqInit.method });
    if (u.pathname === '/translate_a/t' && client === 'at') {
      const qList = new URLSearchParams(String(reqInit.body || '')).getAll('q');
      const out = qList.map((q) => {
        if (q.includes('Audit rollback')) return '彻底审计社区模块内的回滚行为';
        return `立即验证 ${q.match(/ACVTK\d+X/g)?.[0] || ''} 的状态`;
      });
      return { ok: true, status: 200, async text() { return JSON.stringify(out); } };
    }
    const q = u.searchParams.get('q') || '';
    const rescued = `彻底审计 ${q.match(/ACVTK\d+X/g)?.[0] || ''} 中的回滚行为`;
    return { ok: true, status: 200, async text() { return JSON.stringify([[[rescued, q]]]); } };
  };

  const batchRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [okItem, brokenOnAtItem], targetLang: 'zh-CN' },
    { fetch: mockFetch, disableDiskCache: true }
  );

  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.source, 'gtx');
  assert.equal(batchRes.translations[okItem], '立即验证 package.json 的状态');
  assert.equal(batchRes.translations[brokenOnAtItem], '彻底审计 src/renderer/community-lounge.js 中的回滚行为');
  assert.equal(seenRequests.some((r) => r.client === 'at'), true);
  assert.equal(seenRequests.some((r) => r.client === 'gtx'), true);

  stepTranslator.clearWorkStepsTranslationCacheForTest();
  let capturedCloudCodeUa = '';
  const cloudCodeFetch = async (urlStr, init = {}) => {
    if (urlStr.includes('translate.google')) {
      return { ok: false, status: 503, async text() { return 'unavailable'; } };
    }
    capturedCloudCodeUa = String(init?.headers?.['User-Agent'] || '');
    const body = JSON.parse(String(init?.body || '{}'));
    const inputs = JSON.parse(body.request.contents[0].parts[0].text);
    const out = inputs.map((s) => `通过云端模型校验 ${s.match(/ACVTK\d+X/g)?.[0] || ''}`);
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          response: {
            candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }]
          }
        });
      }
    };
  };

  const ccItem = 'Check CloudCode fallback headers for lib/meter-step-translator.js';
  const ccRes = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [ccItem], targetLang: 'zh-CN' },
    {
      fetch: cloudCodeFetch,
      disableDiskCache: true,
      customModelsConfig: { providers: [] },
      allowCloudCode: true,
      accessToken: 'fake-oauth-access-token-r38'
    }
  );
  assert.equal(ccRes.ok, true);
  assert.match(capturedCloudCodeUa, /^antigravity\/2\.43\.1\s+/);
  assert.equal(ccRes.translations[ccItem], '通过云端模型校验 lib/meter-step-translator.js');
});

test('R38-01-C: 超过 2400 字符含反引号代码片段与 Emoji 代理对截断零乱码且原始长键精确命中缓存', async (t) => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  t.after(() => stepTranslator.clearWorkStepsTranslationCacheForTest());

  assert.equal(stepTranslator.MAX_SINGLE_TEXT_CHARS, 2400);

  const rocketEmoji = String.fromCodePoint(0x1F680);
  const emojiBoundaryInput = `${'A'.repeat(2399)}${rocketEmoji} trailing context beyond limit`;
  const emojiClipped = stepTranslator.clipTextSafely(emojiBoundaryInput, 2400);
  assert.ok(emojiClipped.length <= 2400);
  assert.equal(hasLoneSurrogate(emojiClipped), false);

  const prefix2365 = `Inspect lib/meter-step-translator.js first. ${'Review translation cache invariants carefully. '.repeat(51)}`;
  const padCount = Math.max(0, 2382 - prefix2365.length);
  const backtickBoundaryInput = `${prefix2365}${'x'.repeat(padCount)} \`node scripts/check-i18n-strict.js --full-audit\` tail section`;
  assert.ok(backtickBoundaryInput.length > 2400);
  const backtickClipped = stepTranslator.clipTextSafely(backtickBoundaryInput, 2400);
  assert.ok(backtickClipped.length <= 2400);
  assert.equal(hasLoneSurrogate(backtickClipped), false);
  const tickCount = (backtickClipped.match(/`/g) || []).length;
  assert.equal(tickCount % 2, 0);
  assert.equal(backtickClipped.includes('`node scripts/check-i18n-strict.js'), false);

  const longParagraphWithEmojiAndCode = [
    'Review `node scripts/check-i18n-strict.js` and lib/meter-step-translator.js before release.',
    `Batch marker ${rocketEmoji} keeps UTF-16 surrogate boundaries safe.`,
    'Verify token anchor preservation and fallback routing across channels. '.repeat(35),
    `${rocketEmoji} \`git status --short --branch\` trailing words beyond 2400 characters.`
  ].join(' ');
  assert.ok(longParagraphWithEmojiAndCode.length > 2400);

  let sentMasked = '';
  let transportCalls = 0;
  const r1 = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [longParagraphWithEmojiAndCode], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async ({ channel, maskedTexts }) => {
        if (channel !== 'gtx') return { ok: false, error: 'gtx_only' };
        transportCalls += 1;
        sentMasked = maskedTexts[0];
        return {
          ok: true,
          translations: maskedTexts.map((m) => `已安全截断并翻译: ${m}`)
        };
      }
    }
  );

  assert.equal(r1.ok, true);
  assert.equal(transportCalls, 1);
  assert.equal(hasLoneSurrogate(sentMasked), false);
  assert.equal(((sentMasked.match(/`/g) || []).length) % 2, 0);
  assert.equal(typeof r1.translations[longParagraphWithEmojiAndCode], 'string');
  assert.equal(r1.translations[longParagraphWithEmojiAndCode].includes('`node scripts/check-i18n-strict.js`'), true);
  assert.equal(r1.translations[longParagraphWithEmojiAndCode].includes('lib/meter-step-translator.js'), true);

  const r2 = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [longParagraphWithEmojiAndCode], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async () => {
        throw new Error('must_hit_l1_cache_for_long_key');
      }
    }
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.source, 'cache');
  assert.equal(r2.translations[longParagraphWithEmojiAndCode], r1.translations[longParagraphWithEmojiAndCode]);
});

test('R38-06-A: sendReaction 遇 auth_required、auth_expired 与网络报错时 100% 回滚 localReactedKeys/localStorage/计数并允许授权后重试成功', async (t) => {
  const env = createCommunityMockEnv();
  let backendBehavior = 'auth_required';
  const postedPayloads = [];

  const thread463 = {
    number: 463,
    kind: 'issue',
    state: 'open',
    rawState: 'open',
    title: 'Reaction rollback verification thread',
    body: 'Verify optimistic rollback on auth failure and network error.',
    markdownBody: 'Verify optimistic rollback on auth failure and network error.',
    author: 'alice',
    authorAssociation: 'NONE',
    labels: [],
    commentsCount: 1,
    reactions: { '+1': 2, heart: 1, hooray: 0, rocket: 0, eyes: 0 },
    reactionsCount: 3,
    createdMs: Date.now() - 60000,
    updatedMs: Date.now() - 30000,
    htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/463',
    isPinned: false
  };

  const comment901 = {
    id: 'gh-901',
    commentId: 901,
    threadNumber: 463,
    floor: 1,
    author: 'bob',
    authorAssociation: 'CONTRIBUTOR',
    createdMs: Date.now() - 10000,
    body: 'Test floor for reaction rollback',
    markdownBody: 'Test floor for reaction rollback',
    reactions: { '+1': 1, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
    reactionsCount: 1,
    htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/463#issuecomment-901'
  };

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    lang: 'zh-CN',
    fetchLoungeFeed: async (params) => {
      if (params.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          openIssuesCount: 1,
          openPrsCount: 0,
          threads: [thread463],
          recentComments: [comment901]
        };
      }
      return {
        ok: true,
        mode: 'thread',
        number: 463,
        syncedAt: Date.now(),
        thread: { ...thread463, reactions: { ...thread463.reactions } },
        comments: [{ ...comment901, reactions: { ...comment901.reactions } }],
        totalComments: 1
      };
    },
    postLoungeComment: async (payload) => {
      postedPayloads.push(payload);
      if (backendBehavior === 'auth_required') {
        return { ok: false, reason: 'auth_required', message: 'GitHub login required' };
      }
      if (backendBehavior === 'auth_expired') {
        return { ok: false, reason: 'auth_expired', message: 'GitHub token expired' };
      }
      if (backendBehavior === 'network_throw') {
        throw new Error('ECONNRESET_NETWORK_DOWN');
      }
      return { ok: true, content: payload.content };
    }
  });
  t.after(() => ctrl.destroy());

  await ctrl.syncHubIndex({ force: true });
  ctrl.openFullPage();
  ctrl.selectThread(463, { force: true });
  await ctrl.loadThread(463, { force: true });

  const pageEl = ctrl.getFullPageEl();
  const commentPillSelector = '[data-react-target="comment:901"][data-react-content="+1"]';
  const issuePillSelector = '[data-react-target="issue:463"][data-react-content="+1"]';

  const beforeCommentPill = pageEl.querySelector(commentPillSelector);
  assert.ok(beforeCommentPill);
  assert.equal(beforeCommentPill.querySelector('.ag-cl-react-count').textContent, '1');
  assert.equal(beforeCommentPill.classList.contains('is-reacted'), false);

  const authFailRes = await ctrl.sendReaction({ targetType: 'comment', number: 463, commentId: 901, content: '+1' }, pageEl);
  assert.equal(authFailRes.ok, false);
  assert.equal(authFailRes.reason, 'auth_required');

  const votesAfterAuthFail = JSON.parse(env.storage.getItem('ag_community_lounge_votes_v3') || '{}');
  assert.equal(Boolean(votesAfterAuthFail?.reacted?.['comment:901:+1']), false);
  assert.equal(pageEl.querySelector(commentPillSelector).querySelector('.ag-cl-react-count').textContent, '1');
  assert.equal(pageEl.querySelector(commentPillSelector).classList.contains('is-reacted'), false);
  assert.equal(pageEl.querySelector(commentPillSelector).getAttribute('aria-pressed'), 'false');
  assert.ok(pageEl.querySelector('[data-ag-auth-bar="true"]'));
  assert.equal(ctrl.getState().authReady, false);

  backendBehavior = 'auth_expired';
  const expiredRes = await ctrl.sendReaction({ targetType: 'issue', number: 463, content: '+1' }, pageEl);
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.reason, 'auth_expired');
  const votesAfterExpired = JSON.parse(env.storage.getItem('ag_community_lounge_votes_v3') || '{}');
  assert.equal(Boolean(votesAfterExpired?.reacted?.['issue:463:+1']), false);
  assert.equal(pageEl.querySelector(issuePillSelector).querySelector('.ag-cl-react-count').textContent, '2');
  assert.equal(pageEl.querySelector(issuePillSelector).classList.contains('is-reacted'), false);

  backendBehavior = 'network_throw';
  const netErrRes = await ctrl.sendReaction({ targetType: 'comment', number: 463, commentId: 901, content: 'heart' }, pageEl);
  assert.equal(netErrRes.ok, false);
  assert.equal(netErrRes.reason, 'transport_error');
  const votesAfterNetErr = JSON.parse(env.storage.getItem('ag_community_lounge_votes_v3') || '{}');
  assert.equal(Boolean(votesAfterNetErr?.reacted?.['comment:901:heart']), false);
  assert.equal(pageEl.querySelector('[data-react-target="comment:901"][data-react-content="heart"]'), null);
  const toastEl = pageEl.querySelector('.ag-cl-toast');
  assert.equal(toastEl.classList.contains('is-visible'), true);
  assert.equal(toastEl.textContent.includes('ECONNRESET_NETWORK_DOWN'), true);

  backendBehavior = 'ok';
  const retryOkRes = await ctrl.sendReaction({ targetType: 'comment', number: 463, commentId: 901, content: '+1' }, pageEl);
  assert.equal(retryOkRes.ok, true);
  const votesAfterSuccess = JSON.parse(env.storage.getItem('ag_community_lounge_votes_v3') || '{}');
  assert.equal(votesAfterSuccess?.reacted?.['comment:901:+1'], true);
  assert.equal(pageEl.querySelector(commentPillSelector).querySelector('.ag-cl-react-count').textContent, '2');
  assert.equal(pageEl.querySelector(commentPillSelector).classList.contains('is-reacted'), true);
  assert.equal(pageEl.querySelector(commentPillSelector).getAttribute('aria-pressed'), 'true');
  assert.equal(postedPayloads.length, 4);
});

test('R38-06-B: searchInput 80ms 连续键入防抖合并、IME 组合态保护、回车/清空即时刷新与 destroy 清理定时器', async (t) => {
  const timers = installFakeTimers(t);
  const env = createCommunityMockEnv();

  const threads = [
    {
      number: 101,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      title: 'Alpha cache guard topic',
      body: 'alpha details',
      author: 'alice',
      commentsCount: 0,
      reactionsCount: 0,
      createdMs: 1000,
      updatedMs: 3000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/101'
    },
    {
      number: 202,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      title: 'Beta translator anchor topic',
      body: 'beta details',
      author: 'bob',
      commentsCount: 0,
      reactionsCount: 0,
      createdMs: 1000,
      updatedMs: 2000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/202'
    },
    {
      number: 303,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      title: 'Gamma toast debounce topic',
      body: 'gamma details',
      author: 'carol',
      commentsCount: 0,
      reactionsCount: 0,
      createdMs: 1000,
      updatedMs: 1000,
      htmlUrl: 'https://github.com/elvisc06/antigravity-context-viewer/issues/303'
    }
  ];

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    lang: 'en',
    fetchLoungeFeed: async (params) => {
      if (params.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          openIssuesCount: 3,
          openPrsCount: 0,
          threads,
          recentComments: []
        };
      }
      return {
        ok: true,
        mode: 'thread',
        number: params.number,
        syncedAt: Date.now(),
        thread: threads[0],
        comments: [],
        totalComments: 0
      };
    }
  });

  await ctrl.syncHubIndex({ force: true });
  ctrl.openFullPage();

  const pageEl = ctrl.getFullPageEl();
  const threadListEl = pageEl.querySelector('.ag-cl-thread-list');
  const searchInput = pageEl.querySelector('[data-action="search-threads"]');
  const searchClearBtn = pageEl.querySelector('.ag-cl-search-clear');
  assert.ok(threadListEl);
  assert.ok(searchInput);

  let listRebuildCount = 0;
  const origReplaceChildren = threadListEl.replaceChildren.bind(threadListEl);
  threadListEl.replaceChildren = (...args) => {
    listRebuildCount += 1;
    return origReplaceChildren(...args);
  };

  const burstInputs = ['t', 'tr', 'tra', 'tran', 'trans', 'transl', 'transla', 'translator'];
  for (const val of burstInputs) {
    searchInput.value = val;
    searchInput.dispatchEvent({ type: 'input', isComposing: false });
    timers.advanceBy(10);
  }
  assert.equal(listRebuildCount, 1);

  timers.advanceBy(85);
  assert.equal(listRebuildCount, 2);
  const cardsAfterDebounce = threadListEl.querySelectorAll('.ag-cl-thread-card');
  assert.equal(cardsAfterDebounce.length, 1);
  assert.equal(cardsAfterDebounce[0].getAttribute('data-thread-number'), '202');

  listRebuildCount = 0;
  searchClearBtn.click();
  assert.equal(listRebuildCount, 1);
  assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card').length, 3);

  listRebuildCount = 0;
  searchInput.dispatchEvent({ type: 'compositionstart' });
  searchInput.value = 'g';
  searchInput.dispatchEvent({ type: 'input', isComposing: true });
  searchInput.value = 'ga';
  searchInput.dispatchEvent({ type: 'input', isComposing: true });
  timers.advanceBy(120);
  assert.equal(listRebuildCount, 0);

  searchInput.value = 'gamma';
  searchInput.dispatchEvent({ type: 'compositionend' });
  assert.equal(listRebuildCount, 1);
  assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card').length, 1);
  assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card')[0].getAttribute('data-thread-number'), '303');

  listRebuildCount = 0;
  searchInput.value = 'a';
  searchInput.dispatchEvent({ type: 'input', isComposing: false });
  timers.advanceBy(10);
  searchInput.value = 'alpha';
  searchInput.dispatchEvent({ type: 'input', isComposing: false });
  searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false });
  assert.equal(listRebuildCount, 2);
  assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card').length, 1);
  assert.equal(threadListEl.querySelectorAll('.ag-cl-thread-card')[0].getAttribute('data-thread-number'), '101');

  listRebuildCount = 0;
  searchInput.value = 'b';
  searchInput.dispatchEvent({ type: 'input', isComposing: false });
  timers.advanceBy(10);
  searchInput.value = 'beta';
  searchInput.dispatchEvent({ type: 'input', isComposing: false });
  ctrl.destroy();
  timers.advanceBy(120);
  assert.equal(listRebuildCount, 1);
  assert.equal(timers.pendingCount(), 0);
});

test('R38-06-C: .ag-cl-jump-bottom-pill 隐藏态释放 will-change 且连续两次 showToastOn 不被旧定时器提前关闭', async (t) => {
  const pillBaseBlock = COMMUNITY_SRC.match(/\.ag-cl-jump-bottom-pill\s*\{[\s\S]*?\}/);
  const pillVisibleBlock = COMMUNITY_SRC.match(/\.ag-cl-jump-bottom-pill\.is-visible\s*\{[\s\S]*?\}/);
  assert.ok(pillBaseBlock);
  assert.ok(pillVisibleBlock);
  assert.match(pillBaseBlock[0], /will-change:\s*auto\s*;/);
  assert.equal(/will-change:\s*opacity,\s*transform/.test(pillBaseBlock[0]), false);
  assert.match(pillVisibleBlock[0], /will-change:\s*opacity,\s*transform\s*;/);

  const timers = installFakeTimers(t);
  const env = createCommunityMockEnv();
  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    lang: 'en',
    fetchLoungeFeed: async () => ({
      ok: true,
      mode: 'index',
      syncedAt: Date.now(),
      openIssuesCount: 0,
      openPrsCount: 0,
      threads: [],
      recentComments: []
    })
  });

  ctrl.openFullPage();
  const pageEl = ctrl.getFullPageEl();
  const toastEl = pageEl.querySelector('.ag-cl-toast');
  assert.ok(toastEl);

  ctrl.showToastOn(pageEl, 'First toast message');
  assert.equal(toastEl.classList.contains('is-visible'), true);
  assert.equal(toastEl.textContent, 'First toast message');

  timers.advanceBy(2450);
  ctrl.showToastOn(pageEl, 'Second fresh toast');
  assert.equal(toastEl.classList.contains('is-visible'), true);
  assert.equal(toastEl.textContent, 'Second fresh toast');

  timers.advanceBy(300);
  assert.equal(toastEl.classList.contains('is-visible'), true);
  assert.equal(toastEl.textContent, 'Second fresh toast');

  timers.advanceBy(2200);
  assert.equal(toastEl.classList.contains('is-visible'), true);

  timers.advanceBy(150);
  assert.equal(toastEl.classList.contains('is-visible'), false);

  ctrl.showToastOn(pageEl, 'Pending toast before destroy');
  assert.equal(toastEl.classList.contains('is-visible'), true);
  ctrl.destroy();
  assert.equal(timers.pendingCount(), 0);
});
