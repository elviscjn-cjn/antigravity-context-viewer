'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');

function createInstrumentedEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const observers = [];
  const opTimeline = [];

  const recordOp = (entry) => {
    opTimeline.push(entry);
  };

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

    const matchSimpleToken = (node, tok) => {
      if (!node || !tok) return false;
      let rest = String(tok).trim().replace(/\\\./g, '.');
      if (rest.startsWith(':scope')) {
        rest = rest.slice(6).trim();
        if (!rest) return true;
      }
      const notRe = /:not\(([^)]+)\)/g;
      let nm;
      while ((nm = notRe.exec(rest)) !== null) {
        if (matchSimpleToken(node, nm[1])) return false;
      }
      rest = rest.replace(/:not\(([^)]+)\)/g, '');
      if (rest.includes(':hover')) {
        if (!node.__hovered) return false;
        rest = rest.replace(/:hover/g, '');
      }
      if (!rest) return true;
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

    const matchSingleSelector = (node, rawSel, scopeRoot) => {
      let sel = String(rawSel || '').trim();
      if (!sel) return false;
      if (sel.startsWith(':scope')) {
        sel = sel.slice(6).trim();
        if (sel.startsWith('>')) {
          const childSel = sel.slice(1).trim();
          return node.parentElement === scopeRoot && matchSingleSelector(node, childSel, scopeRoot);
        }
      }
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

    const el = {
      nodeType: 1,
      ownerDocument: ownerDoc,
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
      __hovered: false,
      __rect: { left: 240, top: 32, width: 1040, height: 768 },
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
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        recordOp({ kind: 'write', api: 'setAttribute', target: this, attr: key, value: val });
        attrs.set(key, val);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        recordOp({ kind: 'write', api: 'removeAttribute', target: this, attr: key });
        attrs.delete(key);
      },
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
        recordOp({ kind: 'read', api: 'getBoundingClientRect', target: this });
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
        return parts.some((p) => matchSingleSelector(this, p, this.parentElement));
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
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (parts.some((p) => matchSingleSelector(ch, p, this))) out.push(ch);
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

  const doc = {
    hidden: false,
    visibilityState: 'visible',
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
    href: opts.href || `http://localhost${opts.pathname || '/'}${opts.search || ''}${opts.hash || ''}`
  };

  const win = {
    innerWidth: Number.isFinite(Number(opts?.innerWidth)) ? Number(opts.innerWidth) : 1440,
    innerHeight: Number.isFinite(Number(opts?.innerHeight)) ? Number(opts.innerHeight) : 900,
    devicePixelRatio: Number.isFinite(Number(opts?.dpr)) ? Number(opts.dpr) : 1.0,
    screenX: Number.isFinite(Number(opts?.screenX)) ? Number(opts.screenX) : 64,
    screenY: Number.isFinite(Number(opts?.screenY)) ? Number(opts.screenY) : 48,
    location: locationObj,
    performance: { now: () => nowMs },
    ResizeObserver: FakeResizeObserver,
    matchMedia: () => ({ matches: false }),
    getComputedStyle(node) {
      recordOp({ kind: 'read', api: 'getComputedStyle', target: node });
      return {
        display: node?.style?.display || 'block',
        visibility: node?.style?.visibility || 'visible',
        opacity: node?.style?.opacity || '1',
        position: node?.style?.position || 'static',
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
    removeEventListener(ev, fn) {
      winListeners.get(ev)?.delete(fn);
    },
    dispatchEvent(evObj) {
      const set = winListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    }
  };

  doc.defaultView = win;

  const stepRaf = (dtMs = 16) => {
    nowMs += dtMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  };

  return {
    doc,
    win,
    locationObj,
    rafQueue,
    observers,
    opTimeline,
    stepRaf,
    setNow: (v) => { nowMs = v; }
  };
}

function findWriteToReadThrashCount(ops) {
  let seenWrite = false;
  let thrashReads = 0;
  for (const op of ops) {
    if (op.kind === 'write') {
      seenWrite = true;
    } else if (op.kind === 'read' && seenWrite) {
      thrashReads += 1;
    }
  }
  return thrashReads;
}

test('R34-08(1) applyDomSurfaceMarks 严格两阶段读写分离：零同步布局抖动且仅在属性值实际变化时写入', () => {
  const env = createInstrumentedEnv({ innerWidth: 1440, innerHeight: 900 });

  const shell = env.doc.createElement('div');
  shell.className = 'agy-shell';
  shell.__rect = { left: 0, top: 0, width: 1440, height: 900 };
  env.doc.body.appendChild(shell);

  const topbar = env.doc.createElement('header');
  topbar.setAttribute('data-testid', 'conversation-header');
  topbar.__rect = { left: 240, top: 0, width: 1200, height: 40 };
  const titlePill = env.doc.createElement('button');
  titlePill.setAttribute('data-testid', 'conversation-title-pill');
  titlePill.style.backgroundColor = 'rgb(36, 38, 46)';
  titlePill.__rect = { left: 256, top: 8, width: 200, height: 24 };
  topbar.appendChild(titlePill);

  const auxWrap = env.doc.createElement('div');
  auxWrap.style.backgroundColor = 'rgb(32, 34, 40)';
  auxWrap.__rect = { left: 1320, top: 4, width: 44, height: 32 };
  const auxBtn = env.doc.createElement('button');
  auxBtn.setAttribute('data-testid', 'toggle-aux-sidebar');
  auxBtn.__rect = { left: 1326, top: 8, width: 32, height: 24 };
  auxWrap.appendChild(auxBtn);
  topbar.appendChild(auxWrap);

  const wcoBar = env.doc.createElement('div');
  wcoBar.setAttribute('data-testid', 'window-control-bar');
  wcoBar.__rect = { left: 1368, top: 0, width: 72, height: 36 };
  topbar.appendChild(wcoBar);
  shell.appendChild(topbar);

  const sidebar = env.doc.createElement('aside');
  sidebar.setAttribute('role', 'navigation');
  sidebar.style.position = 'static';
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 900 };
  const sideBtn = env.doc.createElement('button');
  sideBtn.style.backgroundColor = 'rgb(40, 42, 50)';
  sideBtn.textContent = 'New Chat';
  sideBtn.__rect = { left: 12, top: 48, width: 216, height: 32 };
  sidebar.appendChild(sideBtn);
  shell.appendChild(sidebar);

  const rightSidebar = env.doc.createElement('div');
  rightSidebar.setAttribute('data-aux-pane-focus-scope', 'true');
  rightSidebar.__rect = { left: 1120, top: 40, width: 320, height: 860 };
  shell.appendChild(rightSidebar);

  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.style.position = 'static';
  stage.style.backgroundColor = 'rgb(20, 20, 22)';
  stage.__rect = { left: 240, top: 40, width: 880, height: 860 };

  const stageBackdrop = env.doc.createElement('div');
  stageBackdrop.style.backgroundColor = 'rgb(22, 22, 25)';
  stageBackdrop.__rect = { left: 240, top: 40, width: 880, height: 860 };
  stage.appendChild(stageBackdrop);

  const fadeMask = env.doc.createElement('div');
  fadeMask.className = 'pointer-events-none';
  fadeMask.style.pointerEvents = 'none';
  fadeMask.style.backgroundImage = 'linear-gradient(180deg, rgba(0, 0, 0, 0), rgb(20, 20, 22))';
  fadeMask.__rect = { left: 240, top: 840, width: 880, height: 48 };
  stage.appendChild(fadeMask);

  const userMsg = env.doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  const userBubble = env.doc.createElement('div');
  userBubble.style.backgroundColor = 'rgb(38, 40, 48)';
  userBubble.__rect = { left: 520, top: 120, width: 360, height: 64 };
  userMsg.appendChild(userBubble);
  stage.appendChild(userMsg);

  const composerOuter = env.doc.createElement('div');
  composerOuter.className = 'surface-composer';
  composerOuter.style.borderRadius = '0px';
  composerOuter.__rect = { left: 280, top: 740, width: 800, height: 120 };
  const statusBar = env.doc.createElement('div');
  statusBar.id = 'composer-status-bar';
  composerOuter.appendChild(statusBar);

  const innerCard = env.doc.createElement('div');
  innerCard.className = 'surface-composer-card';
  innerCard.style.borderRadius = '16px';
  innerCard.__rect = { left: 284, top: 768, width: 792, height: 88 };

  const formChild = env.doc.createElement('form');
  const editor = env.doc.createElement('textarea');
  formChild.appendChild(editor);

  const decorChild = env.doc.createElement('div');
  decorChild.setAttribute('data-ag-dynbg-inner-clear', 'true');
  decorChild.style.backgroundImage = 'linear-gradient(90deg, #111, #222)';
  const extraEditor = env.doc.createElement('textarea');
  decorChild.appendChild(extraEditor);

  const menuChild = env.doc.createElement('div');
  menuChild.setAttribute('role', 'listbox');
  menuChild.setAttribute('data-ag-dynbg-inner-clear', 'true');

  innerCard.appendChild(formChild);
  innerCard.appendChild(decorChild);
  innerCard.appendChild(menuChild);
  composerOuter.appendChild(innerCard);
  stage.appendChild(composerOuter);
  shell.appendChild(stage);

  let isLight = false;
  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => isLight,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.setStateForTest('thinking', { snapWeights: true });

  assert.equal(composerOuter.getAttribute('data-ag-has-csb'), 'true');
  assert.equal(composerOuter.getAttribute('data-ag-dynbg-chrome'), 'composer-outer');
  assert.equal(innerCard.getAttribute('data-ag-dynbg-chrome'), 'composer');
  assert.equal(formChild.getAttribute('data-ag-dynbg-inner-clear'), 'true');
  assert.equal(decorChild.hasAttribute('data-ag-dynbg-inner-clear'), false);
  assert.equal(menuChild.hasAttribute('data-ag-dynbg-inner-clear'), false);
  assert.equal(auxWrap.getAttribute('data-ag-top-ctrl-wrap'), 'true');
  assert.equal(stage.getAttribute('data-ag-dynbg-stage-static'), 'true');
  assert.equal(sidebar.getAttribute('data-ag-dynbg-sidebar-static'), 'true');

  env.doc.documentElement.style.setProperty('--background', '#f8f9fa');
  isLight = true;
  env.opTimeline.length = 0;
  ctrl.notifyThemeChange();

  const dynBgSurfaceOps = env.opTimeline.filter((op) => {
    if (op.kind === 'read') return true;
    return String(op.attr || '').startsWith('data-ag-dynbg-')
      || op.attr === 'data-ag-has-csb'
      || op.attr === 'data-ag-top-ctrl-wrap';
  });
  assert.ok(dynBgSurfaceOps.some((op) => op.kind === 'read'), '采样阶段应包含几何或样式读取');
  assert.equal(
    findWriteToReadThrashCount(dynBgSurfaceOps),
    0,
    '稳态主题刷新时所有 DOM 标记属性写入之后不得再穿插任何几何/样式读取，且相同属性值不得重复写入'
  );
  const steadyWrites = dynBgSurfaceOps.filter((op) => op.kind === 'write');
  assert.equal(steadyWrites.length, 0, '目标属性值未发生实际变化时阶段二写入次数必须严格为 0');

  statusBar.remove();
  composerOuter.style.borderRadius = '14px';
  const secondStage = env.doc.createElement('div');
  secondStage.setAttribute('data-testid', 'conversation-view');
  secondStage.style.position = 'static';
  secondStage.style.backgroundColor = 'rgb(20, 20, 22)';
  secondStage.__rect = { left: 240, top: 40, width: 880, height: 860 };
  const secondComposer = env.doc.createElement('div');
  secondComposer.className = 'surface-composer';
  secondComposer.style.borderRadius = '0px';
  secondComposer.__rect = { left: 280, top: 740, width: 800, height: 110 };
  const secondStatusBar = env.doc.createElement('div');
  secondStatusBar.id = 'composer-status-bar';
  const secondInner = env.doc.createElement('div');
  secondInner.className = 'surface-composer-card';
  secondInner.style.borderRadius = '14px';
  const secondForm = env.doc.createElement('form');
  secondForm.appendChild(env.doc.createElement('textarea'));
  secondInner.appendChild(secondForm);
  secondComposer.appendChild(secondStatusBar);
  secondComposer.appendChild(secondInner);
  secondStage.appendChild(secondComposer);
  shell.appendChild(secondStage);

  let activeStageRef = secondStage;
  const ctrlSplit = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => activeStageRef
  });
  ctrl.dispose();

  assert.equal(composerOuter.hasAttribute('data-ag-has-csb'), false);
  assert.equal(formChild.hasAttribute('data-ag-dynbg-inner-clear'), false);
  assert.equal(auxWrap.hasAttribute('data-ag-top-ctrl-wrap'), false);

  ctrlSplit.start();
  env.opTimeline.length = 0;
  ctrlSplit.setStateForTest('thinking', { snapWeights: true });

  const surfaceMarkAttrs = new Set([
    'data-ag-dynbg-ancestor',
    'data-ag-dynbg-surface',
    'data-ag-dynbg-stage-content',
    'data-ag-dynbg-stage-static',
    'data-ag-dynbg-fade-mask',
    'data-ag-dynbg-header',
    'data-ag-dynbg-chrome',
    'data-ag-dynbg-sidebar-static',
    'data-ag-dynbg-glass',
    'data-ag-dynbg-wco-bar',
    'data-ag-has-csb',
    'data-ag-dynbg-inner-clear',
    'data-ag-top-ctrl-wrap'
  ]);
  const firstSurfaceWriteIdx = env.opTimeline.findIndex((op) => op.kind === 'write' && surfaceMarkAttrs.has(op.attr));
  let lastSurfaceWriteIdx = -1;
  for (let i = env.opTimeline.length - 1; i >= 0; i -= 1) {
    const op = env.opTimeline[i];
    if (op.kind === 'write' && surfaceMarkAttrs.has(op.attr)) {
      lastSurfaceWriteIdx = i;
      break;
    }
  }
  assert.ok(firstSurfaceWriteIdx >= 0, '进入思考态时阶段二必须批量写入表面标记属性');
  const readsInsideWriteWindow = env.opTimeline
    .slice(firstSurfaceWriteIdx, lastSurfaceWriteIdx + 1)
    .filter((op) => op.kind === 'read');
  assert.equal(
    readsInsideWriteWindow.length,
    0,
    `applyDomSurfaceMarks 阶段二属性写入区间内 getBoundingClientRect/getComputedStyle 次数必须严格为 0，实际为 ${readsInsideWriteWindow.length}`
  );

  activeStageRef = stage;
  env.doc.activeElement = editor;
  env.opTimeline.length = 0;
  env.doc.dispatchEvent({ type: 'focusin', target: editor });

  const switchFirstWrite = env.opTimeline.findIndex((op) => op.kind === 'write' && surfaceMarkAttrs.has(op.attr));
  let switchLastWrite = -1;
  for (let i = env.opTimeline.length - 1; i >= 0; i -= 1) {
    const op = env.opTimeline[i];
    if (op.kind === 'write' && surfaceMarkAttrs.has(op.attr)) {
      switchLastWrite = i;
      break;
    }
  }
  assert.ok(switchFirstWrite >= 0, '分栏焦点切换触发 applyDomSurfaceMarks 时应批量迁移属性');
  const switchInterleavedReads = env.opTimeline
    .slice(switchFirstWrite, switchLastWrite + 1)
    .filter((op) => op.kind === 'read');
  assert.equal(switchInterleavedReads.length, 0, '分栏切换期间阶段二批量属性写入区间内读取次数必须严格为 0');

  ctrlSplit.dispose();
});

test('R34-08(2) Antigravity 2.43.1 双栏复合路由侧栏会话行高亮：按 + 拆分匹配全部可见分栏活跃行并剔除隐藏分栏与前缀碰撞', () => {
  const env = createInstrumentedEnv({ innerWidth: 1440, innerHeight: 900 });

  const sidebar = env.doc.createElement('aside');
  sidebar.setAttribute('role', 'navigation');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 900 };

  const makeSidebarRow = (convId, top) => {
    const row = env.doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.__rect = { left: 12, top, width: 216, height: 32 };
    const link = env.doc.createElement('a');
    link.setAttribute('href', `/c/${convId}`);
    link.__rect = { left: 12, top, width: 216, height: 32 };
    row.appendChild(link);
    sidebar.appendChild(row);
    return row;
  };

  const leftRow = makeSidebarRow('leftId', 120);
  const rightRow = makeSidebarRow('rightId', 160);
  const prefixCollisionRow = makeSidebarRow('leftId0', 200);
  const unselectedRow = makeSidebarRow('otherId', 240);
  env.doc.body.appendChild(sidebar);

  const splitRoot = env.doc.createElement('div');
  splitRoot.__rect = { left: 240, top: 40, width: 1200, height: 860 };

  const makePaneStage = (paneId, left) => {
    const pane = env.doc.createElement('div');
    pane.setAttribute('data-testid', 'conversation-view');
    pane.setAttribute('data-pane-id', paneId);
    pane.__rect = { left, top: 40, width: 600, height: 860 };
    const userMsg = env.doc.createElement('div');
    userMsg.setAttribute('data-testid', 'user-message');
    pane.appendChild(userMsg);
    const comp = env.doc.createElement('div');
    comp.className = 'surface-composer';
    comp.style.borderRadius = '16px';
    comp.__rect = { left: left + 24, top: 760, width: 552, height: 88 };
    comp.appendChild(env.doc.createElement('textarea'));
    pane.appendChild(comp);
    splitRoot.appendChild(pane);
    return pane;
  };

  const leftPane = makePaneStage('leftId', 240);
  const rightPane = makePaneStage('rightId', 840);
  env.doc.body.appendChild(splitRoot);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgScope: 'full',
      dynamicBgThinkingMode: 'every'
    },
    getIsLightTheme: () => false
  });
  ctrl.start();

  ctrl.updateHostSignal({
    route: 'leftId+rightId',
    phase: 'waiting',
    isGenerating: true,
    isThinking: true
  });

  assert.equal(leftRow.getAttribute('data-ag-dynbg-glass'), 'chip', '双栏复合路由 leftId+rightId 下左栏会话行必须挂载毛玻璃高亮');
  assert.equal(rightRow.getAttribute('data-ag-dynbg-glass'), 'chip', '双栏复合路由 leftId+rightId 下右栏会话行必须同时挂载毛玻璃高亮');
  assert.equal(prefixCollisionRow.hasAttribute('data-ag-dynbg-glass'), false, '前缀相似的 /c/leftId0 会话行不得被误匹配');
  assert.equal(unselectedRow.hasAttribute('data-ag-dynbg-glass'), false, '未打开会话行不得挂载高亮');

  env.locationObj.pathname = '/c/leftId+rightId';
  env.locationObj.search = '?focused=rightId';
  env.locationObj.href = 'http://localhost/c/leftId+rightId?focused=rightId';
  ctrl.updateHostSignal({
    route: 'rightId',
    phase: 'waiting',
    isGenerating: true,
    isThinking: true
  });
  assert.equal(leftRow.getAttribute('data-ag-dynbg-glass'), 'chip', 'URL 处于双栏复合路由且单栏信号触发思考时，可见左栏会话行仍须保持高亮');
  assert.equal(rightRow.getAttribute('data-ag-dynbg-glass'), 'chip', '当前聚焦思考的可见右栏会话行必须保持高亮');

  leftPane.style.display = 'none';
  ctrl.notifyLayoutBoundsChanged();
  ctrl.syncTargets();
  assert.equal(leftRow.hasAttribute('data-ag-dynbg-glass'), false, '左栏隐藏后不得继续对隐藏分栏的会话行挂毛玻璃高亮');
  assert.equal(rightRow.getAttribute('data-ag-dynbg-glass'), 'chip', '仅当前可见的右栏会话行保留毛玻璃高亮');

  leftPane.style.display = 'block';
  rightPane.style.display = 'none';
  ctrl.updateHostSignal({
    route: '/c/leftId%2BrightId?focused=leftId',
    phase: 'waiting',
    isGenerating: true,
    isThinking: true
  });
  assert.equal(leftRow.getAttribute('data-ag-dynbg-glass'), 'chip', 'URL 编码复合路由下可见左栏会话行必须命中高亮');
  assert.equal(rightRow.hasAttribute('data-ag-dynbg-glass'), false, '右栏隐藏后对应的右栏会话行必须移除高亮');

  ctrl.dispose();
});

test('R34-08(3) createDynamicBgPreviewController 补齐 Windows -30000 离屏最小化停帧与 window focus/resize 自动唤醒', () => {
  const env = createInstrumentedEnv({ screenX: 120, screenY: 80 });
  const root = env.doc.createElement('div');
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-dynamic-bg';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-dbg-advanced-body';
  advBody.hidden = false;
  const card = env.doc.createElement('div');
  card.id = 'ag-dbg-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-dbg-preview-stage';
  stage.__rect = { left: 20, top: 20, width: 440, height: 132 };
  const canvas = env.doc.createElement('canvas');
  canvas.id = 'ag-dbg-preview-canvas';
  stage.appendChild(canvas);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  root.appendChild(sec);
  env.doc.body.appendChild(root);

  const pv = dynamicBgMod.createDynamicBgPreviewController(root, {
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true }
  });
  assert.ok(pv);
  assert.equal(pv.getMetrics().rafActive, true, '初始展开且窗口在屏内时预览 rAF 应处于激活态');

  env.win.screenX = -1920;
  env.win.screenY = 0;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(pv.getMetrics().rafActive, true, '左侧副屏正常负坐标 (-1920) 不得误判为离屏最小化');

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.stepRaf(60);
  assert.equal(pv.getMetrics().rafActive, false, 'Windows -32000 离屏最小化时下一帧必须自动停帧');
  assert.equal(pv.getMetrics().pausedReason, 'document_hidden');

  const pausedFrames1 = pv.getMetrics().frameCount;
  for (let i = 0; i < 10; i += 1) env.stepRaf(60);
  assert.equal(pv.getMetrics().frameCount, pausedFrames1, '离屏最小化停帧期间帧计数必须严格保持 0 增长');

  env.win.screenX = 160;
  env.win.screenY = 90;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(pv.getMetrics().rafActive, true, '窗口恢复可见并触发 window focus 时必须自动唤醒预览 rAF');
  assert.equal(pv.getMetrics().pausedReason, '');
  assert.ok(pv.getMetrics().frameCount > pausedFrames1, '唤醒当刻应立即补绘预览帧');

  env.win.screenX = 160;
  env.win.screenY = -30000;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(pv.getMetrics().rafActive, false, 'screenY <= -30000 达到离屏阈值时应立即停帧');
  assert.equal(pv.getMetrics().pausedReason, 'document_hidden');

  const pausedFrames2 = pv.getMetrics().frameCount;
  env.win.screenX = 80;
  env.win.screenY = 60;
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(pv.getMetrics().rafActive, true, '窗口恢复可见并触发 window resize 时必须自动唤醒预览 rAF');
  assert.equal(pv.getMetrics().pausedReason, '');
  env.stepRaf(60);
  assert.ok(pv.getMetrics().frameCount > pausedFrames2, 'resize 唤醒后帧循环应持续正常推进');

  pv.dispose();
  assert.equal(pv.getMetrics().rafActive, false);
  env.win.dispatchEvent({ type: 'focus' });
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(pv.getMetrics().rafActive, false, 'dispose 后 focus/resize 事件监听必须已卸载，不得复活 rAF');
});
