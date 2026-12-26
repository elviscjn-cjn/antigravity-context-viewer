'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const wsMod = require('../src/renderer/work-steps-translator.js');
const cmdkMod = require('../src/renderer/command-palette-and-nav.js');
const collector = require('../lib/meter-collector.js');

const ROOT = path.resolve(__dirname, '..');

function createMiniTranslatorDom() {
  class MiniNode {
    constructor(nodeType, doc) {
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.childNodes = [];
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
  }

  class MiniText extends MiniNode {
    constructor(text, doc) {
      super(3, doc);
      this.nodeValue = String(text);
    }
  }

  class MiniElement extends MiniNode {
    constructor(tagName, doc) {
      super(1, doc);
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.attributes = new Map();
      this.children = [];
      this.isContentEditable = false;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null;
    }
    hasAttribute(k) {
      return this.attributes.has(String(k));
    }
    removeAttribute(k) {
      this.attributes.delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      child.parentNode = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    matches(selector) {
      return String(selector || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        const attrMatch = part.match(/^\[([a-zA-Z0-9_-]+)(?:([*^]?=)"([^"]*)")?(?:\s+i)?\]$/);
        if (attrMatch) {
          const val = this.getAttribute(attrMatch[1]);
          if (val === null) return false;
          if (!attrMatch[2]) return true;
          const lhs = part.endsWith(' i]') ? val.toLowerCase() : val;
          const rhs = part.endsWith(' i]') ? attrMatch[3].toLowerCase() : attrMatch[3];
          if (attrMatch[2] === '=') return lhs === rhs;
          if (attrMatch[2] === '*=') return lhs.includes(rhs);
          if (attrMatch[2] === '^=') return lhs.startsWith(rhs);
        }
        return this.tagName === part.toUpperCase();
      });
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const doc = {
    body: null,
    documentElement: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createTextNode(text) { return new MiniText(text, doc); },
    createTreeWalker(rootNode) {
      const nodes = [];
      const walk = (n) => {
        if (!n) return;
        if (n.nodeType === 3) {
          nodes.push(n);
          return;
        }
        for (const ch of n.childNodes || []) walk(ch);
      };
      walk(rootNode);
      let idx = 0;
      return {
        nextNode() {
          return idx < nodes.length ? nodes[idx++] : null;
        }
      };
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    location: { href: 'http://127.0.0.1/c/session-1' },
    requestAnimationFrame(fn) {
      const t = setTimeout(fn, 0);
      t.unref?.();
      return t;
    },
    cancelAnimationFrame(id) { clearTimeout(id); }
  };

  return { doc, win };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createNavResizeObserverTestEnv() {
  const storageMap = new Map();
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        const attrM = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
        if (attrM) {
          const val = this.getAttribute(attrM[1]);
          return attrM[2] !== undefined ? val === attrM[2] : val !== null;
        }
        return this.tagName === part.toUpperCase();
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const roRecords = {
    instances: [],
    observedCalls: [],
    unobservedCalls: [],
    disconnectedCount: 0
  };

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      roRecords.instances.push(this);
    }
    observe(el) {
      this.targets.add(el);
      roRecords.observedCalls.push(el);
    }
    unobserve(el) {
      this.targets.delete(el);
      roRecords.unobservedCalls.push(el);
    }
    disconnect() {
      this.targets.clear();
      roRecords.disconnectedCount += 1;
    }
    trigger() {
      this.cb([]);
    }
  }

  const rafQueue = [];
  let rafId = 1;
  const requestAnimationFrame = (fn) => {
    const id = rafId++;
    rafQueue.push({ id, fn, cancelled: false });
    return id;
  };
  const cancelAnimationFrame = (id) => {
    for (const r of rafQueue) if (r.id === id) r.cancelled = true;
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const r of batch) if (!r.cancelled) r.fn();
  };

  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    hidden: false,
    visibilityState: 'visible',
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.documentElement);
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    innerWidth: 1400,
    innerHeight: 900,
    document: doc,
    localStorage,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    location: { pathname: '/c/sess-1', hash: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    }
  };
  doc.defaultView = win;

  return { doc, win, localStorage, roRecords, flushRaf };
}

test('work-steps-translator isolates cache by targetLang and cleanly re-scans on notifyLanguageChange', async () => {
  const { doc, win } = createMiniTranslatorDom();
  const stepBox = doc.createElement('div');
  stepBox.setAttribute('data-testid', 'agent-response');
  const stepSpan = doc.createElement('span');
  const stepText = doc.createTextNode('Ran inspect launcher log files');
  stepSpan.appendChild(stepText);
  stepBox.appendChild(stepSpan);

  const thoughtWrap = doc.createElement('div');
  thoughtWrap.setAttribute('data-ag-thought-body', 'true');
  const thoughtP = doc.createElement('p');
  const thoughtText = doc.createTextNode('Checking video frame cache stability');
  thoughtP.appendChild(thoughtText);
  thoughtWrap.appendChild(thoughtP);
  stepBox.appendChild(thoughtWrap);
  doc.body.appendChild(stepBox);

  let activeLang = 'zh-CN';
  const calls = [];
  const dictByLang = {
    'zh-CN': {
      'inspect launcher log files': '检查启动器日志文件',
      'Checking video frame cache stability': '正在检查视频帧缓存稳定性'
    },
    'zh-TW': {
      'inspect launcher log files': '檢查啟動器記錄檔',
      'Checking video frame cache stability': '正在檢查影片影格快取穩定性'
    }
  };

  const ctrl = wsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    microBatchDelayMs: 5,
    getTargetLang: () => activeLang,
    translateBatch: async ({ texts, targetLang }) => {
      calls.push({ texts: texts.slice(), targetLang });
      const translations = {};
      for (const t of texts) {
        translations[t] = dictByLang[targetLang]?.[t] || '';
      }
      return { ok: true, translations };
    }
  });

  ctrl.start();
  await sleep(30);

  assert.equal(stepText.nodeValue, '已运行 检查启动器日志文件');
  assert.equal(thoughtText.nodeValue, '正在检查视频帧缓存稳定性');
  assert.equal(stepSpan.getAttribute('data-ag-ws-i18n'), '1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].targetLang, 'zh-CN');

  const epochBeforeSwitch = ctrl.getStats().translationEpoch;
  activeLang = 'zh-TW';
  const resolvedLang = ctrl.notifyLanguageChange('zh-TW');
  assert.equal(resolvedLang, 'zh-TW');
  assert.ok(ctrl.getStats().translationEpoch > epochBeforeSwitch);

  await sleep(30);

  assert.equal(calls.length, 2);
  assert.equal(calls[1].targetLang, 'zh-TW');
  assert.equal(stepText.nodeValue, '已執行 檢查啟動器記錄檔');
  assert.equal(thoughtText.nodeValue, '正在檢查影片影格快取穩定性');

  activeLang = 'zh-CN';
  ctrl.notifyLanguageChange();
  await sleep(30);

  assert.equal(calls.length, 2);
  assert.equal(stepText.nodeValue, '已运行 检查启动器日志文件');
  assert.equal(thoughtText.nodeValue, '正在检查视频帧缓存稳定性');

  ctrl.dispose();
  assert.equal(stepText.nodeValue, 'Ran inspect launcher log files');
  assert.equal(thoughtText.nodeValue, 'Checking video frame cache stability');
  assert.equal(stepSpan.getAttribute('data-ag-ws-i18n'), null);
});

test('work-steps-translator discards late in-flight responses across language switch and setEnabled toggle', async () => {
  const { doc, win } = createMiniTranslatorDom();
  const scope = doc.createElement('div');
  scope.setAttribute('data-testid', 'agent-response');
  const thoughtWrap = doc.createElement('div');
  thoughtWrap.setAttribute('data-ag-thought-body', 'true');
  const thoughtP = doc.createElement('p');
  const thoughtText = doc.createTextNode('Analyzing split pane resize behavior carefully');
  thoughtP.appendChild(thoughtText);
  thoughtWrap.appendChild(thoughtP);
  scope.appendChild(thoughtWrap);
  doc.body.appendChild(scope);

  const pendingReqs = [];
  let activeLang = 'zh-CN';

  const ctrl = wsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    microBatchDelayMs: 5,
    getTargetLang: () => activeLang,
    translateBatch: ({ texts, targetLang }) => {
      const def = createDeferred();
      pendingReqs.push({ texts: texts.slice(), targetLang, def });
      return def.promise;
    }
  });

  ctrl.start();
  await sleep(25);
  assert.equal(pendingReqs.length, 1);
  assert.equal(pendingReqs[0].targetLang, 'zh-CN');

  activeLang = 'zh-TW';
  ctrl.notifyLanguageChange('zh-TW');
  await sleep(25);
  assert.equal(pendingReqs.length, 2);
  assert.equal(pendingReqs[1].targetLang, 'zh-TW');

  pendingReqs[1].def.resolve({
    ok: true,
    translations: {
      'Analyzing split pane resize behavior carefully': '仔細分析分割視窗調整大小行為'
    }
  });
  await sleep(15);
  assert.equal(thoughtText.nodeValue, '仔細分析分割視窗調整大小行為');

  pendingReqs[0].def.resolve({
    ok: true,
    translations: {
      'Analyzing split pane resize behavior carefully': '仔细分析分屏调整大小行为'
    }
  });
  await sleep(15);
  assert.equal(thoughtText.nodeValue, '仔細分析分割視窗調整大小行為');
  assert.equal(ctrl.getStats().cacheSize, 1);

  const reqBeforeDisable = pendingReqs.length;
  const secondP = doc.createElement('p');
  const secondText = doc.createTextNode('Inspecting detached observer target references');
  secondP.appendChild(secondText);
  thoughtWrap.appendChild(secondP);
  ctrl.scanNow();
  await sleep(25);
  assert.equal(pendingReqs.length, reqBeforeDisable + 1);

  const epochBeforeDisable = ctrl.getStats().translationEpoch;
  ctrl.setEnabled(false);
  assert.ok(ctrl.getStats().translationEpoch > epochBeforeDisable);
  assert.equal(thoughtText.nodeValue, 'Analyzing split pane resize behavior carefully');
  assert.equal(secondText.nodeValue, 'Inspecting detached observer target references');

  pendingReqs[reqBeforeDisable].def.resolve({
    ok: true,
    translations: {
      'Inspecting detached observer target references': '檢查已脫離的觀察器目標參照'
    }
  });
  await sleep(15);
  assert.equal(secondText.nodeValue, 'Inspecting detached observer target references');

  ctrl.dispose();
});

test('command-palette-and-nav rebinds ResizeObserver on conversation-view remount, split switch, and clears on dispose', () => {
  const env = createNavResizeObserverTestEnv();
  const conv1 = env.doc.createElement('div');
  conv1.setAttribute('data-testid', 'conversation-view');
  conv1._rect = { left: 260, top: 40, right: 1380, bottom: 880, width: 1120, height: 840 };
  env.doc.body.appendChild(conv1);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame
  });
  ctrl.start();

  assert.equal(env.roRecords.instances.length, 1);
  const ro = env.roRecords.instances[0];
  assert.equal(ro.targets.has(env.doc.body), true);
  assert.equal(ro.targets.has(conv1), true);

  conv1.remove();
  const conv2 = env.doc.createElement('div');
  conv2.setAttribute('data-testid', 'conversation-view');
  conv2._rect = { left: 260, top: 40, right: 1320, bottom: 880, width: 1060, height: 840 };
  env.doc.body.appendChild(conv2);

  ro.trigger();
  assert.equal(env.roRecords.unobservedCalls.includes(conv1), true);
  assert.equal(ro.targets.has(conv1), false);
  assert.equal(ro.targets.has(conv2), true);
  env.flushRaf();

  const observeCountAfterRemount = env.roRecords.observedCalls.length;
  const unobserveCountAfterRemount = env.roRecords.unobservedCalls.length;
  ctrl.syncNavCapsuleGeometry();
  assert.equal(env.roRecords.observedCalls.length, observeCountAfterRemount);
  assert.equal(env.roRecords.unobservedCalls.length, unobserveCountAfterRemount);

  conv2._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  const conv3 = env.doc.createElement('div');
  conv3.setAttribute('data-testid', 'conversation-view');
  conv3._rect = { left: 700, top: 40, right: 1380, bottom: 880, width: 680, height: 840 };
  env.doc.body.appendChild(conv3);

  env.win.location.pathname = '/c/sess-2';
  ctrl.onSessionRouteChange();
  assert.equal(env.roRecords.unobservedCalls.includes(conv2), true);
  assert.equal(ro.targets.has(conv2), false);
  assert.equal(ro.targets.has(conv3), true);

  conv2.remove();
  conv3.remove();
  ctrl.syncNavCapsuleGeometry();
  assert.equal(env.roRecords.unobservedCalls.includes(conv3), true);
  assert.equal(ro.targets.has(conv3), false);

  ctrl.dispose();
  assert.equal(env.roRecords.disconnectedCount, 1);
  assert.equal(ro.targets.size, 0);
});

test('meter-collector subprocess temp request omits env payload, writes with 0o600 mode, and cleans up in finally', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'meter-collector.js'), 'utf8');
  const subprocStart = src.indexOf('async function runHistorySubprocessTask(');
  const subprocEnd = src.indexOf('async function runHistoryWorkerTask(', subprocStart);
  assert.ok(subprocStart > 0 && subprocEnd > subprocStart);
  const subprocBlock = src.slice(subprocStart, subprocEnd);

  assert.equal(subprocBlock.includes('env: captureCollectorEnvSnapshot()'), false);
  assert.equal(/mode:\s*0o600/.test(subprocBlock), true);
  assert.equal(/finally\s*\{\s*cleanupTmp\(\);?\s*\}/.test(subprocBlock), true);

  const isoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-rsi-w2-subproc-'));
  const agDir = path.join(isoDir, 'antigravity');
  const agCliDir = path.join(isoDir, 'antigravity-cli');
  const stateDir = path.join(isoDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const secretKey = 'AG_RSI_W2_TEST_SECRET_KEY';
  const secretVal = 'sk-test-never-write-to-tmpdir-9f8e7d6c';
  const prevSecret = process.env[secretKey];
  process.env[secretKey] = secretVal;

  const origWriteFileSync = fs.writeFileSync;
  const capturedWrites = [];
  fs.writeFileSync = function patchedWriteFileSync(filePath, data, opts) {
    if (typeof filePath === 'string' && path.basename(filePath).startsWith('ag-hist-req-')) {
      capturedWrites.push({ filePath, data: String(data), opts });
    }
    return origWriteFileSync.call(fs, filePath, data, opts);
  };

  try {
    const res = await collector.runHistorySubprocessTask(
      {
        options: {
          agDir,
          agCliDir,
          stateDir,
          includeWsl: false,
          useWorker: false
        }
      },
      'collectTokenHistory',
      { workerTimeoutMs: 15000 }
    );

    assert.equal(capturedWrites.length, 1);
    const reqWrite = capturedWrites[0];
    const parsedReq = JSON.parse(reqWrite.data);
    assert.equal(Object.prototype.hasOwnProperty.call(parsedReq, 'env'), false);
    assert.equal(reqWrite.data.includes(secretVal), false);
    assert.equal(reqWrite.data.includes(secretKey), false);
    assert.equal(typeof reqWrite.opts, 'object');
    assert.equal(reqWrite.opts.mode, 0o600);
    assert.equal(reqWrite.opts.encoding, 'utf8');

    assert.ok(res && res._workerHandled === true);
    assert.equal(fs.existsSync(reqWrite.filePath), false);
    const tokenSuffix = path.basename(reqWrite.filePath).replace(/^ag-hist-req-/, '');
    assert.equal(fs.existsSync(path.join(os.tmpdir(), `ag-hist-res-${tokenSuffix}`)), false);
    assert.equal(fs.existsSync(path.join(os.tmpdir(), `ag-hist-meta-${tokenSuffix}`)), false);

    const errWriteFail = await collector.runHistorySubprocessTask(
      { options: { agDir, agCliDir, stateDir, includeWsl: false } },
      'collectTokenHistory',
      { workerTimeoutMs: 1 }
    );
    assert.equal(errWriteFail, null);
    assert.equal(capturedWrites.length, 2);
    assert.equal(fs.existsSync(capturedWrites[1].filePath), false);
  } finally {
    fs.writeFileSync = origWriteFileSync;
    if (prevSecret === undefined) delete process.env[secretKey];
    else process.env[secretKey] = prevSecret;
    fs.rmSync(isoDir, { recursive: true, force: true });
  }
});
