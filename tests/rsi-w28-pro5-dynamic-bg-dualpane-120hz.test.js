'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const classSet = new Set();
  const styleProps = new Map();

  const styleProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'setProperty') return (k, v) => styleProps.set(String(k), String(v));
      if (prop === 'removeProperty') return (k) => styleProps.delete(String(k));
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_, prop, val) {
      styleProps.set(String(prop), String(val));
      return true;
    }
  });

  const matchSingleSelector = (node, rawSel) => {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    const tokens = sel.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      if (!matchSimpleToken(node, tokens[tokens.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = tokens.length - 2; i >= 0; i -= 1) {
        const tok = tokens[i];
        if (tok === '>') {
          const parentTok = tokens[i - 1];
          if (!cur || !matchSimpleToken(cur, parentTok)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let found = false;
        while (cur) {
          if (matchSimpleToken(cur, tok)) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    }
    return matchSimpleToken(node, tokens[0]);
  };

  const matchSimpleToken = (node, tok) => {
    if (!node || !tok) return false;
    let rest = String(tok).trim().replace(/\\\./g, '.');
    const notMatch = rest.match(/:not\(([^)]+)\)/);
    if (notMatch) {
      if (matchSimpleToken(node, notMatch[1])) return false;
      rest = rest.replace(notMatch[0], '');
    }
    const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (node.tagName !== tagMatch[1].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const partRe = /(#[^.#\[]+|\.[^.#\[]+|\[[^\]]+\])/g;
    let m;
    let matchedAny = Boolean(tagMatch);
    while ((m = partRe.exec(rest)) !== null) {
      matchedAny = true;
      const piece = m[1];
      if (piece.startsWith('#')) {
        if (node.id !== piece.slice(1)) return false;
      } else if (piece.startsWith('.')) {
        if (!node.classList.contains(piece.slice(1))) return false;
      } else if (piece.startsWith('[')) {
        const eqMatch = /^\[([^=\]*~|^$]+)(\*?=)"([^"]*)"(?:\s+i)?\]$/i.exec(piece);
        if (eqMatch) {
          const attrName = eqMatch[1].trim();
          const op = eqMatch[2];
          const expected = eqMatch[3];
          const caseInsensitive = /\s+i\]$/i.test(piece);
          const actual = node.getAttribute(attrName);
          if (actual === null) return false;
          const aVal = caseInsensitive ? actual.toLowerCase() : actual;
          const eVal = caseInsensitive ? expected.toLowerCase() : expected;
          if (op === '*=') {
            if (!aVal.includes(eVal)) return false;
          } else if (aVal !== eVal) {
            return false;
          }
        } else {
          const attrOnly = /^\[([^=\]]+)\]$/.exec(piece);
          if (attrOnly && !node.hasAttribute(attrOnly[1].trim())) return false;
        }
      }
    }
    return matchedAny;
  };

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    children,
    style: styleProxy,
    styleProps,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    width: 0,
    height: 0,
    __rect: { left: 240, top: 32, width: 1040, height: 768 },
    __rectCalls: 0,
    __webglSupported: true,
    __glCalls: [],
    __ctx2dCalls: [],
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return Array.from(classSet).join(' '); },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    get previousElementSibling() {
      if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c); return true;
        }
        if (force) classSet.add(c);
        else classSet.delete(c);
        return Boolean(force);
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const arr = this.parentElement.children;
      const idx = arr.indexOf(this);
      if (idx >= 0) arr.splice(idx, 1);
      this.parentElement = null;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      listeners.get(ev)?.delete(fn);
    },
    dispatchEvent(evObj) {
      const set = listeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getBoundingClientRect() {
      this.__rectCalls += 1;
      const r = this.__rect;
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        right: r.right !== undefined ? r.right : (r.left + r.width),
        bottom: r.bottom !== undefined ? r.bottom : (r.top + r.height)
      };
    },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => matchSingleSelector(this, p));
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return this.querySelector(`#${id}`); },
    getContext(kind) {
      if (kind === 'webgl') {
        if (!this.__webglSupported) return null;
        return {
          VERTEX_SHADER: 35633,
          FRAGMENT_SHADER: 35632,
          COMPILE_STATUS: 35713,
          LINK_STATUS: 35714,
          ARRAY_BUFFER: 34962,
          STATIC_DRAW: 35044,
          FLOAT: 5126,
          TRIANGLE_STRIP: 5,
          createShader: (t) => ({ t }),
          shaderSource: () => { },
          compileShader: () => { },
          getShaderParameter: () => true,
          deleteShader: () => { },
          createProgram: () => ({}),
          attachShader: () => { },
          linkProgram: () => { },
          getProgramParameter: () => true,
          deleteProgram: () => { },
          useProgram: () => { },
          createBuffer: () => ({}),
          bindBuffer: () => { },
          bufferData: () => { },
          deleteBuffer: () => { },
          getAttribLocation: () => 0,
          enableVertexAttribArray: () => { },
          vertexAttribPointer: () => { },
          getUniformLocation: (_, name) => name,
          viewport: (...args) => this.__glCalls.push(['viewport', ...args]),
          uniform1f: (loc, v) => this.__glCalls.push(['u1f', loc, v]),
          uniform2f: (loc, a, b) => this.__glCalls.push(['u2f', loc, a, b]),
          uniform3f: (loc, a, b, c) => this.__glCalls.push(['u3f', loc, a, b, c]),
          drawArrays: (...args) => this.__glCalls.push(['drawArrays', ...args])
        };
      }
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect: (...args) => this.__ctx2dCalls.push(['fillRect', ...args]),
          createRadialGradient: () => ({ addColorStop: () => { } }),
          createLinearGradient: () => ({ addColorStop: () => { } })
        };
      }
      return null;
    }
  };
  return el;
}

function createMockEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const observers = [];
  const computedStyleLog = [];

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement(tag) { return createMockElement(tag, doc); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(evObj) {
      const set = docListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    querySelectorAll(sel) {
      const a = doc.head.querySelectorAll(sel);
      const b = doc.body.querySelectorAll(sel);
      return a.concat(b);
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };

  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) { this.targets.add(el); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
  }

  const locationObj = {
    pathname: opts.pathname || '/',
    search: opts.search || '',
    hash: opts.hash || '',
    href: opts.href || `http://localhost/${opts.pathname || ''}${opts.search || ''}${opts.hash || ''}`
  };

  const win = {
    innerWidth: Number.isFinite(Number(opts?.innerWidth)) ? Number(opts.innerWidth) : 1440,
    innerHeight: Number.isFinite(Number(opts?.innerHeight)) ? Number(opts.innerHeight) : 900,
    devicePixelRatio: Number.isFinite(Number(opts?.dpr)) ? Number(opts.dpr) : 1.0,
    location: locationObj,
    performance: { now: () => nowMs },
    ResizeObserver: FakeResizeObserver,
    matchMedia: () => ({ matches: false }),
    getComputedStyle(node) {
      computedStyleLog.push(node);
      return {
        display: node?.style?.display || 'block',
        visibility: node?.style?.visibility || 'visible',
        opacity: node?.style?.opacity || '1',
        position: node?.style?.position || 'relative',
        pointerEvents: node?.style?.pointerEvents || 'auto',
        borderRadius: node?.style?.borderRadius || '0px',
        borderTopLeftRadius: node?.style?.borderTopLeftRadius || node?.style?.borderRadius || '0px',
        backgroundColor: node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
        backgroundImage: node?.style?.backgroundImage || 'none',
        getPropertyValue: (k) => (k === '--background' ? '#141415' : '')
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); }
  };

  doc.defaultView = win;

  const stepRaf = (dtMs = 16) => {
    nowMs += dtMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  };

  return { doc, win, locationObj, rafQueue, observers, computedStyleLog, stepRaf, setNow: (v) => { nowMs = v; } };
}

function buildDualPaneDom(env, opts = {}) {
  const shell = env.doc.createElement('div');
  shell.className = 'agy-shell';
  shell.__rect = { left: 0, top: 0, width: 1440, height: 900 };

  const splitContainer = env.doc.createElement('div');
  splitContainer.className = 'split-panes-root';
  splitContainer.__rect = { left: 240, top: 40, width: 1200, height: 860 };

  const makePane = (id, left, width, paneId, withLogo) => {
    const pane = env.doc.createElement('div');
    pane.id = id;
    pane.setAttribute('data-testid', 'conversation-view');
    if (paneId) pane.setAttribute('data-pane-id', paneId);
    pane.style.backgroundColor = 'rgb(20, 20, 22)';
    pane.__rect = { left, top: 40, width, height: 860 };

    let logoSvg = null;
    if (withLogo) {
      logoSvg = env.doc.createElement('svg');
      logoSvg.setAttribute('data-testid', 'welcome-logo');
      logoSvg.__rect = { left: left + Math.floor(width / 2) - 36, top: 220, width: 72, height: 72 };
      pane.appendChild(logoSvg);
    }

    const composer = env.doc.createElement('div');
    composer.className = 'surface-composer';
    composer.setAttribute('data-testid', 'composer');
    composer.style.borderRadius = '16px';
    composer.__rect = { left: left + 32, top: 760, width: width - 64, height: 96 };
    const editor = env.doc.createElement('textarea');
    editor.id = `${id}-editor`;
    editor.__rect = { left: left + 40, top: 772, width: width - 80, height: 48 };
    composer.appendChild(editor);
    pane.appendChild(composer);

    return { pane, composer, editor, logoSvg };
  };

  const left = makePane('pane-left', 240, 600, opts.leftPaneId ?? 'sess-left', opts.withLogos !== false);
  const right = makePane('pane-right', 840, 600, opts.rightPaneId ?? 'sess-right', opts.withLogos !== false);

  splitContainer.appendChild(left.pane);
  splitContainer.appendChild(right.pane);
  shell.appendChild(splitContainer);
  env.doc.body.appendChild(shell);

  return { shell, splitContainer, left, right };
}

test('resolveChatStageElement 在 2.43.1 双栏下按 activeElement / data-focused / URL ?focused= / 思考指示器精准选择活跃分栏', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900 });
  const { splitContainer, left, right } = buildDualPaneDom(env);

  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    left.pane,
    '无任何活跃焦点信号时默认回退左栏且不越界选中双栏共享容器'
  );
  assert.notEqual(dynamicBgMod.resolveChatStageElement(env.doc, null, env.win), splitContainer);

  left.pane.setAttribute('data-focused', 'true');
  env.doc.activeElement = right.editor;
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    'doc.activeElement 在右栏输入框时必须最高优先级选中右栏舞台'
  );

  env.doc.activeElement = env.doc.body;
  left.pane.removeAttribute('data-focused');
  right.pane.setAttribute('data-focused', 'true');
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    '右栏标记 data-focused=true 时必须选中右栏舞台'
  );

  right.pane.removeAttribute('data-focused');
  env.locationObj.pathname = '/c/sess-left+sess-right';
  env.locationObj.search = '?focused=sess-right';
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    'URL 携带 ?focused=sess-right 时必须选中匹配右栏舞台'
  );

  left.pane.removeAttribute('data-pane-id');
  right.pane.removeAttribute('data-pane-id');
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    '无显式 data-pane-id 时通过 /c/slotA+slotB?focused=slotB 槽位顺序索引仍须命中右栏'
  );

  env.locationObj.pathname = '/';
  env.locationObj.search = '';
  const thinkTrig = env.doc.createElement('button');
  thinkTrig.setAttribute('data-testid', 'thinking-collapsible-trigger');
  const shimmer = env.doc.createElement('span');
  shimmer.className = 'animate-shimmer-text';
  shimmer.textContent = 'Thinking';
  thinkTrig.appendChild(shimmer);
  right.pane.appendChild(thinkTrig);
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    '无焦点标记与 URL 参数时右栏展示思考指示器必须自动跟随右栏舞台'
  );

  thinkTrig.remove();
  left.pane.style.display = 'none';
  assert.equal(
    dynamicBgMod.resolveChatStageElement(env.doc, null, env.win),
    right.pane,
    '左栏隐藏时必须跳过隐藏分栏选中可见右栏'
  );
});

test('2.43.1 双栏端到端切换：焦点切至右栏与右栏思考时，点阵画布边界、迎接页彩色 Logo 与思考极光实时跟随右栏', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900 });
  const { left, right } = buildDualPaneDom(env, { withLogos: true });

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgColorLogo: true,
      dynamicBgScope: 'canvas',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false
  });
  ctrl.start();

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas, '开启后空欢迎页应挂载点阵画布');
  assert.equal(canvas.style.left, '240px');
  assert.equal(canvas.style.width, '600px');
  assert.equal(left.pane.getAttribute('data-ag-dynbg-surface'), 'true');
  assert.equal(right.pane.hasAttribute('data-ag-dynbg-surface'), false);
  assert.equal(left.pane.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 1, '初始彩色 Logo 应挂载在左栏');
  assert.equal(right.pane.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 0);

  env.doc.activeElement = right.editor;
  right.pane.setAttribute('data-focused', 'true');
  env.doc.dispatchEvent({ type: 'focusin', target: right.editor });

  assert.equal(canvas.style.left, '840px', '焦点切至右栏后点阵画布 left 必须立即跟随至右栏 840px');
  assert.equal(canvas.style.width, '600px', '点阵画布宽度必须贴合右栏 600px');
  assert.equal(right.pane.getAttribute('data-ag-dynbg-surface'), 'true', '右栏必须获得透明舞台标记');
  assert.equal(left.pane.hasAttribute('data-ag-dynbg-surface'), false, '左栏旧舞台标记必须同步清理');
  assert.equal(right.pane.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 1, '迎接页彩色 Logo 必须实时跟随迁至右栏');
  assert.equal(left.pane.querySelectorAll('[data-ag-dynbg-color-logo="true"]').length, 0, '左栏彩色 Logo 必须还原卸载');
  assert.equal(left.logoSvg.style.display, '', '左栏原生 Logo 必须恢复显示');
  assert.equal(right.logoSvg.style.display, 'none', '右栏原生 Logo 必须被彩色 Logo 替换隐藏');

  const rightUserMsg = env.doc.createElement('div');
  rightUserMsg.setAttribute('data-testid', 'user-message');
  const thinkIndicator = env.doc.createElement('div');
  thinkIndicator.setAttribute('data-thinking-active', 'true');
  right.pane.appendChild(rightUserMsg);
  right.pane.appendChild(thinkIndicator);
  env.doc.activeElement = env.doc.body;
  right.pane.removeAttribute('data-focused');

  ctrl.updateHostSignal({
    route: 'sess-right',
    phase: 'waiting',
    isGenerating: true,
    isThinking: true
  });

  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(canvas.style.left, '840px', '右栏思考极光画布边界必须锁在右栏 840px，不得回弹左栏');
  assert.equal(canvas.style.width, '600px');
  assert.equal(right.pane.getAttribute('data-ag-dynbg-surface'), 'true');
  assert.equal(left.pane.hasAttribute('data-ag-dynbg-surface'), false);

  ctrl.dispose();
});

test('applyDomSurfaceMarks 长会话 2400+ 节点消息子树零同步回流：消息容器内部触发 0 次 getComputedStyle 与 0 次 getBoundingClientRect', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.style.backgroundColor = 'rgb(20, 20, 22)';
  stage.__rect = { left: 240, top: 40, width: 1200, height: 860 };

  const stageBgWrap = env.doc.createElement('div');
  stageBgWrap.className = 'stage-bg-layer';
  stageBgWrap.style.backgroundColor = 'rgb(24, 24, 28)';
  stageBgWrap.__rect = { left: 240, top: 40, width: 1200, height: 860 };
  stage.appendChild(stageBgWrap);

  const fadeMask = env.doc.createElement('div');
  fadeMask.className = 'pointer-events-none bottom-0';
  fadeMask.style.pointerEvents = 'none';
  fadeMask.style.backgroundImage = 'linear-gradient(to top, rgb(20, 20, 22), rgba(0, 0, 0, 0))';
  fadeMask.__rect = { left: 240, top: 820, width: 1200, height: 48 };
  stageBgWrap.appendChild(fadeMask);

  const trackedMessageNodes = new Set();
  const trackMsgNode = (node) => {
    trackedMessageNodes.add(node);
    return node;
  };

  const viewport = trackMsgNode(env.doc.createElement('div'));
  viewport.setAttribute('data-testid', 'autoscroll-viewport');
  viewport.style.backgroundColor = 'rgb(20, 20, 22)';
  viewport.__rect = { left: 240, top: 40, width: 1200, height: 740 };
  stageBgWrap.appendChild(viewport);

  const msgList = trackMsgNode(env.doc.createElement('div'));
  msgList.setAttribute('data-testid', 'message-list');
  msgList.__rect = { left: 260, top: 40, width: 1160, height: 24000 };
  viewport.appendChild(msgList);

  const containerKinds = [
    { attr: 'data-testid', val: 'agent-response' },
    { attr: 'data-testid', val: 'assistant-message' },
    { attr: 'data-testid', val: 'cascade-message' },
    { attr: 'class', val: 'markdown-body' }
  ];

  for (let i = 0; i < 600; i += 1) {
    const kind = containerKinds[i % containerKinds.length];
    const msgCard = trackMsgNode(env.doc.createElement('div'));
    if (kind.attr === 'class') msgCard.className = kind.val;
    else msgCard.setAttribute(kind.attr, kind.val);
    msgCard.style.backgroundColor = 'rgb(28, 30, 36)';
    msgCard.__rect = { left: 300, top: 80 + i * 36, width: 960, height: 32 };

    const innerWrap = trackMsgNode(env.doc.createElement('div'));
    innerWrap.style.backgroundColor = 'rgb(30, 32, 38)';
    innerWrap.__rect = { left: 308, top: 84 + i * 36, width: 944, height: 24 };

    const textBlock = trackMsgNode(env.doc.createElement('div'));
    textBlock.style.backgroundColor = 'rgb(34, 36, 42)';
    textBlock.__rect = { left: 312, top: 86 + i * 36, width: 920, height: 20 };

    const userRowInsideList = trackMsgNode(env.doc.createElement('div'));
    userRowInsideList.setAttribute('data-testid', 'user-message');
    userRowInsideList.style.backgroundColor = 'rgb(40, 42, 48)';
    userRowInsideList.__rect = { left: 600, top: 88 + i * 36, width: 320, height: 28 };

    innerWrap.appendChild(textBlock);
    msgCard.appendChild(innerWrap);
    msgCard.appendChild(userRowInsideList);
    msgList.appendChild(msgCard);
  }

  assert.ok(trackedMessageNodes.size >= 2400, `消息子树测试节点数应 >= 2400，实际为 ${trackedMessageNodes.size}`);

  const directAgentResponse = trackMsgNode(env.doc.createElement('div'));
  directAgentResponse.setAttribute('data-testid', 'agent-response');
  directAgentResponse.__rect = { left: 300, top: 500, width: 900, height: 120 };
  const directMarkdown = trackMsgNode(env.doc.createElement('div'));
  directMarkdown.className = 'markdown-body';
  directMarkdown.__rect = { left: 310, top: 510, width: 880, height: 100 };
  for (let j = 0; j < 20; j += 1) {
    const leaf = trackMsgNode(env.doc.createElement('div'));
    leaf.style.backgroundColor = 'rgb(26, 28, 34)';
    leaf.__rect = { left: 320, top: 512 + j * 4, width: 860, height: 24 };
    directMarkdown.appendChild(leaf);
  }
  directAgentResponse.appendChild(directMarkdown);
  stageBgWrap.appendChild(directAgentResponse);

  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  composer.style.borderRadius = '16px';
  composer.__rect = { left: 320, top: 790, width: 960, height: 90 };
  stageBgWrap.appendChild(composer);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  env.computedStyleLog.length = 0;
  for (const node of trackedMessageNodes) node.__rectCalls = 0;

  ctrl.setStateForTest('thinking', { snapWeights: true });
  ctrl.syncTargets();
  ctrl.setStateForTest('answering', { snapWeights: true });
  ctrl.notifyThemeChange();
  ctrl.notifyLayoutBoundsChanged();

  let msgComputedStyleCalls = 0;
  for (const queriedNode of env.computedStyleLog) {
    if (trackedMessageNodes.has(queriedNode)) {
      msgComputedStyleCalls += 1;
    }
  }
  let msgRectCalls = 0;
  for (const node of trackedMessageNodes) {
    msgRectCalls += node.__rectCalls;
  }

  assert.equal(msgComputedStyleCalls, 0, `长会话消息子树内部 getComputedStyle 次数必须严格为 0，实际为 ${msgComputedStyleCalls}`);
  assert.equal(msgRectCalls, 0, `长会话消息子树内部 getBoundingClientRect 次数必须严格为 0，实际为 ${msgRectCalls}`);

  assert.equal(stageBgWrap.getAttribute('data-ag-dynbg-surface'), 'true', '舞台外层实色背板仍须正常透明化');
  assert.equal(fadeMask.getAttribute('data-ag-dynbg-fade-mask'), 'true', '舞台底部渐变遮罩仍须正常标记隐藏');

  const styleText = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID)?.textContent || '';
  assert.match(styleText, /\[data-ag-dynbg-stage-content="true"\]\s+\[data-testid="autoscroll-viewport"\]/);
  assert.match(styleText, /\[data-ag-dynbg-stage-content="true"\]\s+\[data-testid="message-list"\]/);

  ctrl.dispose();
});
