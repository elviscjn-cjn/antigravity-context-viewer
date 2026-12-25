'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const communitySubmit = require(path.join(ROOT, 'lib', 'meter-community-submit.js'));

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address());
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try { server.close(() => resolve()); } catch { resolve(); }
  });
}

function makeFakeIssue(num, extra = {}) {
  return {
    number: num,
    title: extra.title || `Issue #${num}`,
    body: extra.body || 'body',
    state: extra.state || 'open',
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`,
    comments: extra.comments ?? 0,
    created_at: extra.created_at || '2026-04-01T00:00:00Z',
    updated_at: extra.updated_at || '2026-04-01T00:00:00Z',
    user: { login: extra.author || 'tester' },
    labels: extra.labels || []
  };
}

function makeFakeComment(id, issueNum, bodyText = 'hello') {
  return {
    id,
    body: bodyText,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}#issuecomment-${id}`,
    issue_url: `https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}`,
    created_at: '2026-04-01T01:00:00Z',
    updated_at: '2026-04-01T01:00:00Z',
    user: { login: 'commenter' }
  };
}

function createScheduler() {
  let nextTimerId = 1;
  let nextRafId = 1;
  const timers = new Map();
  const rafs = new Map();
  return {
    timers,
    rafs,
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
    flushNextRaf() {
      const first = rafs.entries().next().value;
      if (!first) return false;
      const [id, fn] = first;
      rafs.delete(id);
      fn();
      return true;
    },
    flushAllRafs() {
      let guard = 0;
      while (rafs.size > 0 && guard < 32) {
        guard += 1;
        this.flushNextRaf();
      }
    },
    flushAllTimers() {
      const list = Array.from(timers.entries());
      timers.clear();
      for (const [, entry] of list) entry.fn();
    }
  };
}

function createMockColorsEnv() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const sched = createScheduler();
  const winListeners = new Map();
  const docListeners = new Map();
  const lsStore = new Map();
  const byId = new Map();

  class MockElement {
    constructor(tagName, ownerDoc, options = {}) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = options.nodeType || 1;
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this._listeners = new Map();
      this._rect = options.rect || { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 };
      this._classSet = new Set();
      this._styleMap = new Map();
      this.hidden = false;
      this.value = '';
      this.textContent = '';
      this.disableClosest = Boolean(options.disableClosest);
      const styleMap = this._styleMap;
      this.style = new Proxy(styleMap, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => target.set(String(k), String(v));
          if (prop === 'getPropertyValue') return (k) => target.get(String(k)) || '';
          if (prop === 'removeProperty') return (k) => target.delete(String(k));
          return target.get(String(prop)) || '';
        },
        set(target, prop, val) {
          target.set(String(prop), val == null ? '' : String(val));
          return true;
        }
      });
      this.classList = {
        add: (...names) => names.forEach((n) => { if (n) this._classSet.add(n); }),
        remove: (...names) => names.forEach((n) => this._classSet.delete(n)),
        contains: (name) => this._classSet.has(name)
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return Array.from(this._classSet).join(' '); }
    set className(v) {
      this._classSet = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this.attrs.set('class', this.className);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) {
          return true;
        }
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) {
      this.attrs.set(String(k), String(v ?? ''));
      if (k === 'class') this.className = v;
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      return child;
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx !== -1) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const set = this._listeners.get(ev?.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    }
    closest(selector) {
      if (this.disableClosest) return null;
      const wanted = [];
      const re = /\[data-testid="([^"]+)"\]/g;
      let m;
      while ((m = re.exec(String(selector || ''))) !== null) wanted.push(m[1]);
      if (!wanted.length) return null;
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (wanted.includes(cur.getAttribute('data-testid'))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const doc = {
    visibilityState: 'visible',
    hidden: false,
    documentElement: null,
    body: null,
    head: null,
    createElement(tag, options = {}) {
      return new MockElement(tag, doc, options);
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    querySelectorAll(selector) {
      const wanted = [];
      const re = /\[data-testid="([^"]+)"\]/g;
      let m;
      while ((m = re.exec(String(selector || ''))) !== null) wanted.push(m[1]);
      if (!wanted.length) return [];
      const out = [];
      const walk = (node) => {
        if (!node) return;
        if (node.nodeType === 1 && wanted.includes(node.getAttribute('data-testid'))) {
          out.push(node);
        }
        for (const ch of (node.children || [])) walk(ch);
      };
      walk(doc.body);
      return out;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev?.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const makeEl = (id, tag = 'div', rect = null) => {
    const node = doc.createElement(tag, rect ? { rect } : {});
    node.id = id;
    byId.set(id, node);
    return node;
  };

  const pop = makeEl('color-picker-popover', 'div');
  pop.hidden = true;
  const svArea = makeEl('cp-sv-area', 'div', { left: 100, top: 100, width: 200, height: 100, right: 300, bottom: 200 });
  const svThumb = makeEl('cp-sv-thumb', 'div');
  const hueWrap = makeEl('cp-hue-wrap', 'div', { left: 100, top: 220, width: 360, height: 14, right: 460, bottom: 234 });
  const hueThumb = makeEl('cp-hue-thumb', 'div');
  const sidePreview = makeEl('cp-side-preview', 'div');
  const inHex = makeEl('cp-input-hex', 'input');
  const inRgb = makeEl('cp-input-rgb', 'input');
  const inHsl = makeEl('cp-input-hsl', 'input');
  makeEl('cp-target-name', 'span');
  makeEl('cp-reset-slot', 'button');
  pop.appendChild(svArea);
  pop.appendChild(svThumb);
  pop.appendChild(hueWrap);
  pop.appendChild(hueThumb);
  pop.appendChild(sidePreview);
  pop.appendChild(inHex);
  pop.appendChild(inRgb);
  pop.appendChild(inHsl);
  doc.body.appendChild(pop);

  const observerInstances = [];
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      observerInstances.push(this);
    }
    observe(target, opts) {
      this.observed.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  let hostColorTick = 0;
  const host = doc.createElement('div');
  const activeDisposers = new Set();
  const windowObj = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle: () => ({
      backgroundColor: `rgb(${20 + hostColorTick}, 20, 24)`,
      color: 'rgb(240, 240, 244)',
      getPropertyValue: () => ''
    }),
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame
  };

  const sb = {
    host,
    state: { disposed: false },
    activeDisposers,
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    console,
    Math, Date, Map, Set, Symbol, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
    MutationObserver: FakeMutationObserver,
    CustomEvent: function CustomEvent(type, init) { return { type, detail: init?.detail }; },
    setTimeout: sched.setTimeout,
    clearTimeout: sched.clearTimeout,
    requestAnimationFrame: sched.requestAnimationFrame,
    cancelAnimationFrame: sched.cancelAnimationFrame,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    },
    document: doc,
    window: windowObj,
    globalThis: null
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(
    `${src}
this.__W28_COLORS__ = {
  customColors,
  openColorPicker,
  closeColorPicker,
  getCachedConvViewsSize: () => cachedThemeConvViews.size,
  hasCachedConvView: (node) => cachedThemeConvViews.has(node),
  getDragState: () => ({
    draggingSv,
    draggingHue,
    hasRaf: pickerDragRafId != null,
    hasPendingPointer: pickerPendingPointer != null,
    pointerAttached: pickerPointerListenersAttached,
    guardAttached: pickerDragGuardListenersAttached
  })
};`,
    sb
  );

  return {
    doc,
    windowObj,
    sched,
    winListeners,
    docListeners,
    svArea,
    hueWrap,
    inHex,
    observerInstances,
    activeDisposers,
    bumpHostColors: () => { hostColorTick += 1; },
    api: sb.__W28_COLORS__
  };
}

function buildDeepChain(root, depth, disableClosest = false) {
  let cur = root;
  for (let i = 0; i < depth; i += 1) {
    const next = root.ownerDocument.createElement('div', { disableClosest });
    cur.appendChild(next);
    cur = next;
  }
  return cur;
}

test('R28-10 (1): isInThemeConversationViewFast 多栏 Set 缓存与 48 层/closest 深层右栏流式过滤不触发主题重扫', () => {
  const env = createMockColorsEnv();
  const leftConv = env.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const rightViewport = env.doc.createElement('div');
  rightViewport.setAttribute('data-testid', 'autoscroll-viewport');
  env.doc.body.appendChild(leftConv);
  env.doc.body.appendChild(rightViewport);

  const leftLeaf = buildDeepChain(leftConv, 6, true);
  const rightDeepCodeLeaf = buildDeepChain(rightViewport, 36, true);
  const rightDeepTextNode = { nodeType: 3, parentElement: rightDeepCodeLeaf, parentNode: rightDeepCodeLeaf };

  const headObserver = env.observerInstances[1];
  assert.ok(headObserver, '应存在 headStyleObserver');

  env.sched.rafs.clear();
  env.sched.timers.clear();

  headObserver.cb([{ type: 'childList', target: leftLeaf }]);
  assert.equal(env.sched.rafs.size, 0, '左栏对话节点变更不得触发 headStyleObserver 重扫');
  assert.equal(env.api.hasCachedConvView(leftConv), true, '左栏 conversation-view 应被缓存进多栏 Set');
  assert.equal(env.api.hasCachedConvView(rightViewport), true, '右栏 autoscroll-viewport 应被同时缓存进多栏 Set');

  headObserver.cb([
    { type: 'childList', target: rightDeepCodeLeaf },
    { type: 'characterData', target: rightDeepTextNode }
  ]);
  assert.equal(env.sched.rafs.size, 0, '右分栏 36 层深流式代码块与文本节点必须被过滤，不得触发主题重扫');

  const dynamicSplitPane = env.doc.createElement('div');
  dynamicSplitPane.setAttribute('data-testid', 'conversation-view');
  env.doc.body.appendChild(dynamicSplitPane);
  const dynamicDeepLeaf = buildDeepChain(dynamicSplitPane, 38, true);
  delete dynamicDeepLeaf.closest;
  dynamicDeepLeaf.closest = undefined;

  headObserver.cb([{ type: 'childList', target: dynamicDeepLeaf }]);
  assert.equal(env.sched.rafs.size, 0, '动态新增右栏即使无 closest 也必须通过 48 层祖先攀爬命中并过滤');
  assert.equal(env.api.hasCachedConvView(dynamicSplitPane), true, '48 层攀爬命中的动态右栏应自动纳入多栏 Set 缓存');

  const ultraDeepPane = env.doc.createElement('div');
  ultraDeepPane.setAttribute('data-testid', 'autoscroll-viewport');
  env.doc.body.appendChild(ultraDeepPane);
  const ultraDeepLeaf = buildDeepChain(ultraDeepPane, 60, false);

  headObserver.cb([{ type: 'childList', target: ultraDeepLeaf }]);
  assert.equal(env.sched.rafs.size, 0, '超深层右栏流式节点应通过原生 closest 命中过滤');
  assert.equal(env.api.hasCachedConvView(ultraDeepPane), true, '原生 closest 命中的超深层容器应加入 Set 缓存');

  ultraDeepPane.remove();
  const nonChatNode = env.doc.createElement('style');
  env.doc.head.appendChild(nonChatNode);
  headObserver.cb([{ type: 'childList', target: nonChatNode, addedNodes: [nonChatNode], removedNodes: [] }]);
  assert.equal(env.sched.rafs.size, 1, '非对话区宿主样式变更仍应正常调度主题重扫');
  assert.equal(env.api.hasCachedConvView(ultraDeepPane), false, '已断连的旧分栏容器应在下轮检查时从 Set 自动淘汰');

  for (const fn of env.activeDisposers) fn();
  assert.equal(env.api.getCachedConvViewsSize(), 0, 'dispose 时必须清空多栏对话容器缓存 Set');
});

test('R28-10 (2): 拾色器拖拽期间监听 window blur 与 document visibilitychange，失焦立即收尾并清理全局移动监听', () => {
  const env = createMockColorsEnv();
  env.api.openColorPicker('ringUsed', null, 'Ring Used');
  env.sched.flushAllRafs();

  assert.equal(env.winListeners.get('blur')?.size || 0, 0, '未拖拽时不应挂载拖拽失焦 blur 监听');

  env.svArea.dispatchEvent({ type: 'mousedown', clientX: 160, clientY: 130 });
  assert.equal(env.api.getDragState().draggingSv, true);
  assert.equal(env.api.getDragState().pointerAttached, true);
  assert.equal(env.api.getDragState().guardAttached, true);
  assert.equal(env.winListeners.get('blur')?.size || 0, 1, '拖拽开始后必须监听 window blur');
  const visCountDuringDrag = env.docListeners.get('visibilitychange')?.size || 0;
  assert.ok(visCountDuringDrag >= 2, '拖拽开始后必须在 document 上注册 visibilitychange 监听');

  env.windowObj.dispatchEvent({ type: 'mousemove', clientX: 210, clientY: 150 });
  assert.equal(env.api.getDragState().hasRaf, true);

  env.windowObj.dispatchEvent({ type: 'blur' });
  const afterBlur = env.api.getDragState();
  assert.equal(afterBlur.draggingSv, false, 'window blur 必须立即结束 SV 拖拽态');
  assert.equal(afterBlur.draggingHue, false);
  assert.equal(afterBlur.hasRaf, false, 'window blur 必须取消挂起 rAF');
  assert.equal(afterBlur.hasPendingPointer, false);
  assert.equal(afterBlur.pointerAttached, false, 'window blur 必须清理全局移动监听标志');
  assert.equal(afterBlur.guardAttached, false);
  assert.equal(env.winListeners.get('mousemove')?.size || 0, 0, 'window blur 后必须移除全局 mousemove 监听');
  assert.equal(env.winListeners.get('mouseup')?.size || 0, 0, 'window blur 后必须移除全局 mouseup 监听');
  assert.equal(env.winListeners.get('blur')?.size || 0, 0, 'window blur 后必须移除 blur 监听');
  assert.equal(env.docListeners.get('visibilitychange')?.size || 0, visCountDuringDrag - 1, 'window blur 后必须移除拖拽 visibilitychange 监听');

  const colorAfterBlur = env.api.customColors.ringUsed;
  env.windowObj.dispatchEvent({ type: 'mousemove', clientX: 295, clientY: 105 });
  env.sched.flushAllRafs();
  assert.equal(env.api.customColors.ringUsed, colorAfterBlur, '切回窗口移动鼠标不得产生粘滞跟随变色');

  env.hueWrap.dispatchEvent({ type: 'mousedown', clientX: 260, clientY: 225 });
  assert.equal(env.api.getDragState().draggingHue, true, '失焦后再次按下必须能重新恢复拖拽');
  assert.equal(env.winListeners.get('mousemove')?.size || 0, 1, '再次拖拽必须自动重新绑定全局 mousemove');
  assert.equal(env.winListeners.get('blur')?.size || 0, 1, '再次拖拽必须自动重新绑定 window blur');

  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.api.getDragState().draggingHue, true, '页面仍可见时 visibilitychange 不应误中断拖拽');

  env.windowObj.dispatchEvent({ type: 'mousemove', clientX: 340, clientY: 225 });
  env.doc.visibilityState = 'hidden';
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  const afterHide = env.api.getDragState();
  assert.equal(afterHide.draggingHue, false, '页面隐藏 visibilitychange 必须立即结束 Hue 拖拽态');
  assert.equal(afterHide.hasRaf, false);
  assert.equal(env.winListeners.get('mousemove')?.size || 0, 0, '页面隐藏后必须清理全局 mousemove 监听');
  assert.equal(env.winListeners.get('mouseup')?.size || 0, 0, '页面隐藏后必须清理全局 mouseup 监听');
  assert.equal(env.winListeners.get('blur')?.size || 0, 0, '页面隐藏后必须清理 window blur 监听');

  const colorAfterHide = env.api.customColors.ringUsed;
  env.windowObj.dispatchEvent({ type: 'mousemove', clientX: 110, clientY: 225 });
  env.sched.flushAllRafs();
  assert.equal(env.api.customColors.ringUsed, colorAfterHide, '页面恢复后移动鼠标不得产生粘滞跟随变色');

  for (const fn of env.activeDisposers) fn();
});

test('R28-11 (1): 社区帖子流全量、增量与单帖 401 降级匿名重试成功后同步清空 authLogin 与 authReady', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  t.after(() => communitySubmit.clearCommunityLoungeFeedCache());

  const tmpDir = makeTempDir('acv-w28-oauth-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const oauthStorePath = path.join(tmpDir, 'community-oauth.json');

  const activeToken = 'gho_w28_active_token_111111';
  const expiredToken = 'gho_w28_expired_token_222222';
  let revokeActive = false;

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    if (auth === `Bearer ${expiredToken}` || (revokeActive && auth === `Bearer ${activeToken}`)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }
    if (parsed.pathname.endsWith('/issues/240/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(5001, 240, 'thread reply')]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/240')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeFakeIssue(240, { title: 'Thread 240', comments: 1 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(5001, 240, 'recent')]));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        makeFakeIssue(communitySubmit.COMMUNITY_LOUNGE_ISSUE_NUMBER, { title: 'Lounge' }),
        makeFakeIssue(240, { title: 'Thread 240', comments: 1 })
      ]));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));
  const baseOpts = {
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    oauthStorePath,
    skipGhAuthLookup: true,
    disableDiskCache: true
  };
  const t0 = 1_750_000_000_000;

  communitySubmit.writeSavedOAuthRecord({
    accessToken: expiredToken,
    login: 'stale-alice',
    scope: 'public_repo',
    createdAt: t0
  }, { oauthStorePath });

  const fullDegraded = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { ...baseOpts, nowMs: t0 }
  );
  assert.equal(fullDegraded.ok, true);
  assert.equal(fullDegraded.syncMode, 'full');
  assert.equal(fullDegraded.authExpired, true);
  assert.equal(fullDegraded.degradedToAnonymous, true);
  assert.equal(fullDegraded.authReady, false, '全量 401 降级匿名后 authReady 必须为 false');
  assert.equal(fullDegraded.authLogin, '', '全量 401 降级匿名后 authLogin 必须同步清空');

  const threadDegraded = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 240, force: true },
    { ...baseOpts, nowMs: t0 + 1000 }
  );
  assert.equal(threadDegraded.ok, true);
  assert.equal(threadDegraded.authExpired, true);
  assert.equal(threadDegraded.degradedToAnonymous, true);
  assert.equal(threadDegraded.authReady, false, '单帖 401 降级匿名后 authReady 必须为 false');
  assert.equal(threadDegraded.authLogin, '', '单帖 401 降级匿名后 authLogin 必须同步清空');

  communitySubmit.writeSavedOAuthRecord({
    accessToken: activeToken,
    login: 'valid-bob',
    scope: 'public_repo',
    createdAt: t0 + 2000
  }, { oauthStorePath });

  const warmIndex = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { ...baseOpts, nowMs: t0 + 2000 }
  );
  assert.equal(warmIndex.ok, true);
  assert.equal(warmIndex.authReady, true);
  assert.equal(warmIndex.authLogin, 'valid-bob');

  revokeActive = true;
  const incDegraded = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { ...baseOpts, nowMs: t0 + 20_000 }
  );
  assert.equal(incDegraded.ok, true);
  assert.equal(incDegraded.syncMode, 'incremental');
  assert.equal(incDegraded.authExpired, true);
  assert.equal(incDegraded.degradedToAnonymous, true);
  assert.equal(incDegraded.authReady, false, '增量 401 降级匿名后 authReady 必须为 false');
  assert.equal(incDegraded.authLogin, '', '增量 401 降级匿名后 authLogin 必须同步清空');
});

test('R28-11 (2): uploadCommunityImage 显式传 branch 匹配非 main 默认分支，且 401/403 立即驱逐身份与图床仓库缓存', async (t) => {
  communitySubmit.clearCommunityImageUploadCache();
  t.after(() => communitySubmit.clearCommunityImageUploadCache());

  const state = {
    login: 'branch-tester',
    defaultBranch: 'master',
    omitDownloadUrl: true,
    nextPutStatus: null,
    userCalls: 0,
    repoCalls: 0,
    putBodies: []
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = rawBody ? JSON.parse(rawBody) : null; } catch { body = null; }
      const urlPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;

      if (req.method === 'GET' && urlPath === '/user') {
        state.userCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ login: state.login }));
        return;
      }
      if (req.method === 'GET' && urlPath === `/repos/${state.login}/acv-community-assets`) {
        state.repoCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: 'acv-community-assets',
          private: false,
          default_branch: state.defaultBranch
        }));
        return;
      }
      const putMatch = new RegExp(`^/repos/${state.login}/acv-community-assets/contents/(.+)$`).exec(urlPath);
      if (req.method === 'PUT' && putMatch) {
        state.putBodies.push(body);
        if (state.nextPutStatus) {
          const code = state.nextPutStatus;
          state.nextPutStatus = null;
          res.writeHead(code, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: code === 401 ? 'Bad credentials' : (code === 403 ? 'Forbidden' : 'Unprocessable Entity') }));
          return;
        }
        const objectPath = putMatch[1];
        const contentPayload = { path: objectPath };
        if (!state.omitDownloadUrl) {
          contentPayload.download_url = `https://raw.githubusercontent.com/${state.login}/acv-community-assets/${body?.branch || state.defaultBranch}/${objectPath}`;
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ content: contentPayload }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));

  const payload = {
    dataBase64: PNG_BYTES.toString('base64'),
    fileName: 'capture.png',
    githubToken: 'ghp_w28_upload_branch_token_999'
  };
  const opts = {
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true
  };
  const t0 = 1_750_100_000_000;

  const r1 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 });
  assert.equal(r1.ok, true);
  assert.equal(state.userCalls, 1);
  assert.equal(state.repoCalls, 1);
  assert.equal(state.putBodies[0]?.branch, 'master', 'Contents PUT 请求体必须显式传入 repoRes.defaultBranch');
  assert.ok(r1.url.includes('/master/uploads/'), '回退图片 URL 必须与 defaultBranch=master 保持一致');

  const r2 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 1000 });
  assert.equal(r2.ok, true);
  assert.equal(state.userCalls, 1, '缓存命中时不应重复调用 /user');
  assert.equal(state.repoCalls, 1, '缓存命中时不应重复调用 /repos');
  assert.equal(state.putBodies[1]?.branch, 'master');

  state.nextPutStatus = 401;
  const r401 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 2000 });
  assert.equal(r401.ok, false);
  assert.equal(r401.errorCode, 'auth_required');
  assert.equal(r401.requiresAuth, true);
  assert.equal(r401.status, 401);

  const rAfter401 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 3000 });
  assert.equal(rAfter401.ok, true);
  assert.equal(state.userCalls, 2, '401 后必须立即驱逐内存登录身份缓存，下次调用重新请求 /user');
  assert.equal(state.repoCalls, 2, '401 后必须立即驱逐图床仓库缓存，下次调用重新请求 /repos');

  state.nextPutStatus = 403;
  const r403 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 4000 });
  assert.equal(r403.ok, false);
  assert.equal(r403.errorCode, 'auth_required');
  assert.equal(r403.requiresAuth, true);
  assert.equal(r403.status, 403);

  const rAfter403 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 5000 });
  assert.equal(rAfter403.ok, true);
  assert.equal(state.userCalls, 3, '403 后必须立即驱逐内存登录身份缓存，下次调用重新请求 /user');
  assert.equal(state.repoCalls, 3, '403 后必须立即驱逐图床仓库缓存，下次调用重新请求 /repos');

  state.defaultBranch = 'assets-release';
  state.nextPutStatus = 422;
  const r422 = await communitySubmit.uploadCommunityImage(payload, { ...opts, nowMs: t0 + 6000 });
  assert.equal(r422.ok, true);
  assert.equal(state.putBodies[state.putBodies.length - 1]?.branch, 'assets-release', '422 重探仓库后 PUT 必须使用最新的 defaultBranch');
  assert.ok(r422.url.includes('/assets-release/uploads/'));
});
