'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const PARTICLES_PATH = path.join(ROOT, 'src', 'renderer', 'next-prompt-particles.js');
const NEXT_PROMPT_PATH = path.join(ROOT, 'src', 'renderer', 'next-prompt.js');
const particlesMod = require(PARTICLES_PATH);

function createTrackedParticleEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = new Map();
  const timers = new Map();
  const createdCanvases = [];
  let nextRafId = 1;
  let nextTimerId = 1;
  let nowMs = 0;
  let visibilityState = opts.visibilityState || 'visible';
  let layoutForceReads = 0;
  const dpr = opts.dpr || 2;
  const failOffImageData = Boolean(opts.failOffImageData);
  const failMainContext = Boolean(opts.failMainContext);
  const editorColor = opts.editorColor || 'rgb(120, 200, 255)';
  const textColor = opts.textColor || 'rgb(240, 240, 240)';

  const makeClassList = () => {
    const set = new Set();
    return {
      add(...cs) {
        for (const c of cs) {
          if (c) set.add(c);
        }
      },
      remove(...cs) {
        for (const c of cs) set.delete(c);
      },
      contains(c) {
        return set.has(c);
      }
    };
  };

  const makeEl = (tag) => {
    const upperTag = String(tag || 'DIV').toUpperCase();
    const attrs = new Map();
    let canvasW = 0;
    let canvasH = 0;
    const sizeHistory = [];
    const setTransformCalls = [];
    const el = {
      tagName: upperTag,
      className: '',
      classList: makeClassList(),
      style: {},
      childNodes: [],
      parentElement: null,
      isConnected: true,
      _text: '',
      _rect: { left: 0, top: 0, width: 360, height: 60, right: 360, bottom: 60 },
      sizeHistory,
      setTransformCalls,
      dimsAtRemove: null,
      get width() {
        return canvasW;
      },
      set width(v) {
        canvasW = Number(v) || 0;
        sizeHistory.push({ width: canvasW, height: canvasH });
      },
      get height() {
        return canvasH;
      },
      set height(v) {
        canvasH = Number(v) || 0;
        sizeHistory.push({ width: canvasW, height: canvasH });
      },
      get offsetWidth() {
        if (el === textEl) layoutForceReads += 1;
        return el._rect.width;
      },
      get offsetHeight() {
        if (el === textEl) layoutForceReads += 1;
        return el._rect.height;
      },
      get textContent() {
        return el.childNodes.length ? el.childNodes.map((c) => c.textContent || '').join('') : el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        el.childNodes = [];
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
      },
      getAttribute(k) {
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        attrs.delete(String(k));
      },
      appendChild(child) {
        child.parentElement = el;
        child.isConnected = el.isConnected;
        el.childNodes.push(child);
        return child;
      },
      remove() {
        el.dimsAtRemove = { width: canvasW, height: canvasH };
        el.isConnected = false;
        if (el.parentElement) {
          const idx = el.parentElement.childNodes.indexOf(el);
          if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
          el.parentElement = null;
        }
      },
      querySelector(sel) {
        const s = String(sel || '');
        if (s.includes('contenteditable') || s.includes('textarea')) {
          return el.childNodes.find((n) => n === editorEl) || null;
        }
        return null;
      },
      getBoundingClientRect() {
        if (el.className === 'ag-np-glyph-token') {
          return { left: 20, top: 12, width: 32, height: 18, right: 52, bottom: 30 };
        }
        return { ...el._rect };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        const isMain = createdCanvases.indexOf(el) % 2 === 1;
        if (failMainContext && isMain) return null;
        return {
          canvas: el,
          setTransform(...args) {
            setTransformCalls.push(args);
          },
          clearRect() {},
          fillText() {},
          measureText(t) {
            return { width: Math.max(8, String(t || '').length * 8), fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
          },
          getImageData(_x, _y, w, h) {
            if (failOffImageData) throw new Error('tainted');
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 3; i < data.length; i += 16) data[i] = 220;
            return { data };
          },
          createRadialGradient() {
            return { addColorStop() {} };
          },
          fillRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          moveTo() {},
          lineTo() {},
          stroke() {}
        };
      }
    };
    if (upperTag === 'CANVAS') createdCanvases.push(el);
    return el;
  };

  const head = makeEl('head');
  const body = makeEl('body');
  const host = makeEl('div');
  const editorEl = makeEl('div');
  editorEl.setAttribute('data-lexical-editor', 'true');
  editorEl.setAttribute('contenteditable', 'true');
  editorEl._rect = { left: 10, top: 10, width: 360, height: 48, right: 370, bottom: 58 };
  const ghostEl = makeEl('div');
  ghostEl._rect = { left: 10, top: 10, width: 360, height: 48, right: 370, bottom: 58 };
  const textEl = makeEl('span');
  textEl._rect = { left: 10, top: 10, width: 220, height: 20, right: 230, bottom: 30 };
  textEl.classList.add('ag-np-particle-pending');
  ghostEl.appendChild(textEl);
  host.appendChild(editorEl);
  host.appendChild(ghostEl);
  body.appendChild(host);

  const doc = {
    head,
    body,
    documentElement: body,
    get visibilityState() {
      return visibilityState;
    },
    get hidden() {
      return visibilityState === 'hidden';
    },
    getElementById(id) {
      return head.childNodes.find((n) => n.id === id) || null;
    },
    createElement: makeEl,
    createTextNode(t) {
      return { nodeType: 3, textContent: String(t ?? '') };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchVisibility(nextState) {
      visibilityState = nextState;
      for (const fn of Array.from(docListeners.get('visibilitychange') || [])) fn();
    }
  };

  const win = {
    screenX: 0,
    screenY: 0,
    devicePixelRatio: dpr,
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    getComputedStyle(target) {
      if (target === editorEl) {
        return {
          color: editorColor,
          fontSize: '14px',
          fontWeight: '500',
          fontStyle: 'normal',
          fontFamily: 'sans-serif',
          letterSpacing: '0.2px'
        };
      }
      return {
        color: textColor,
        fontSize: '14px',
        fontWeight: '400',
        fontStyle: 'normal',
        fontFamily: 'sans-serif',
        letterSpacing: '0px'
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
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, at: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  const stepFrame = (ts) => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(ts);
  };

  const advanceTimers = (deltaMs) => {
    nowMs += deltaMs;
    while (true) {
      let dueId = null;
      let dueAt = Infinity;
      for (const [id, entry] of timers.entries()) {
        if (entry.at <= nowMs && entry.at < dueAt) {
          dueAt = entry.at;
          dueId = id;
        }
      }
      if (dueId === null) break;
      const entry = timers.get(dueId);
      timers.delete(dueId);
      entry.fn();
    }
  };

  return {
    doc,
    win,
    ghostEl,
    textEl,
    editorEl,
    createdCanvases,
    stepFrame,
    advanceTimers,
    getLayoutForceReads: () => layoutForceReads,
    getPendingTimerCount: () => timers.size
  };
}

function loadNextPromptSandbox(routeId) {
  const src = fs.readFileSync(NEXT_PROMPT_PATH, 'utf8');
  const loc = { protocol: 'https:', hostname: '127.0.0.1', pathname: `/c/${routeId}`, search: '' };
  const makeSimpleNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      parentElement: null,
      parentNode: null,
      childNodes: [],
      children: [],
      style: {},
      isConnected: true,
      hidden: false,
      classList: {
        add(...cs) {
          for (const c of cs) if (c) classes.add(c);
        },
        remove(...cs) {
          for (const c of cs) classes.delete(c);
        },
        contains(c) {
          return classes.has(c);
        }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      appendChild(ch) {
        ch.parentElement = node;
        ch.parentNode = node;
        node.childNodes.push(ch);
        node.children.push(ch);
        return ch;
      },
      closest() {
        return null;
      },
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 320, height: 48, right: 320, bottom: 48 };
      }
    };
    return node;
  };
  const body = makeSimpleNode('body');
  const doc = {
    body,
    head: makeSimpleNode('head'),
    documentElement: body,
    hidden: false,
    activeElement: null,
    createElement: makeSimpleNode,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  const state = {
    disposed: false,
    route: routeId,
    livePendingRequest: false,
    compacting: false,
    lastDomCompactingActive: false,
    awaitingAutoRecovery: false,
    count: 1,
    latest: null,
    sessionCalls: [],
    sessionTimeline: null,
    timelineData: null
  };
  const win = {
    location: loc,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ position: 'static', display: 'block', visibility: 'visible', opacity: '1' }),
    contextMeterAPI: {
      predictNextPrompt: async () => ({ ok: true, suggestion: '', model: 'gemini-3-flash' })
    }
  };
  const sandbox = {
    window: win,
    document: doc,
    location: loc,
    globalThis: {},
    state,
    accountsUiState: { overview: {} },
    quotaState: { snapshot: null },
    lastComputedQuotaView: null,
    ANTIGRAVITY_TOKEN_DATA: { rawPayload: {}, planStatus: {} },
    currentPanelLanguage: 'zh-CN',
    activeDisposers: new Set(),
    sameRouteId: (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(),
    t: (k) => k,
    Date,
    setTimeout,
    clearTimeout,
    queueMicrotask
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    `${src}\nthis.__exports = { extractRecentTurnsFromActiveSession, disposeNextPrompt };`,
    sandbox
  );
  const comp = makeSimpleNode('div');
  const ed = makeSimpleNode('div');
  ed.setAttribute('data-lexical-editor', 'true');
  comp.appendChild(ed);
  body.appendChild(comp);
  return {
    state,
    ed,
    comp,
    extractRecentTurnsFromActiveSession: sandbox.__exports.extractRecentTurnsFromActiveSession,
    disposeNextPrompt: sandbox.__exports.disposeNextPrompt
  };
}

function referenceForwardExtractRawSteps(rawSteps) {
  const collectStepText = (val, out, depth = 0) => {
    if (val === null || val === undefined || depth > 6) return;
    if (typeof val === 'string') {
      if (val.trim()) out.push(val.trim());
      return;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i += 1) collectStepText(val[i], out, depth + 1);
      return;
    }
    if (typeof val !== 'object') return;
    const kind = String(val.type || val.kind || '').trim().toLowerCase();
    if (val.thought === true || kind === 'thinking' || kind === 'thought' || kind === 'reasoning') return;
    if (val.item && typeof val.item === 'object') {
      collectStepText(val.item.value ?? val.item.text ?? val.item, out, depth + 1);
    }
    if (typeof val.text === 'string' && val.text.trim()) out.push(val.text.trim());
    if (typeof val.markdown === 'string' && val.markdown.trim() && val.markdown.trim() !== String(val.text || '').trim()) out.push(val.markdown.trim());
    if (val.content !== undefined && val.content !== val) collectStepText(val.content, out, depth + 1);
    if (Array.isArray(val.parts)) collectStepText(val.parts, out, depth + 1);
    if (Array.isArray(val.items)) collectStepText(val.items, out, depth + 1);
  };
  const readItemsText = (val) => {
    const acc = [];
    collectStepText(val, acc, 0);
    return acc.join(' ').replace(/\s+/g, ' ').trim();
  };
  const fromSteps = [];
  let pendingTools = [];
  for (const st of rawSteps) {
    if (!st || typeof st !== 'object') continue;
    const normType = String(st.type || '').trim().toUpperCase().replace(/^CORTEX_STEP_TYPE_/, '');
    const normStatus = String(st.status || st.metadata?.status || '').trim().toUpperCase().replace(/^CORTEX_STEP_STATUS_/, '');
    const uTxt = (typeof st.userInput?.userResponse === 'string' && st.userInput.userResponse.trim())
      ? st.userInput.userResponse.trim()
      : (readItemsText(st.userInput?.items)
        || readItemsText(st.userInput?.parts)
        || (normType === 'USER_INPUT' ? (readItemsText(st.items) || readItemsText(st.parts) || readItemsText(st.content)) : ''));
    if (uTxt) {
      pendingTools = [];
      fromSteps.push({ role: 'user', sourceType: 'user', text: uTxt, status: 'completed' });
      continue;
    }
    if (normType === 'TOOL_RESULT' || normType === 'TOOL_CALL') {
      const toolTxt = readItemsText(st.content ?? st.output ?? st.items);
      if (toolTxt) pendingTools.push(toolTxt.slice(0, 120));
      continue;
    }
    const aTxt = (typeof st.plannerResponse?.modifiedResponse === 'string' && st.plannerResponse.modifiedResponse.trim())
      ? st.plannerResponse.modifiedResponse.trim()
      : ((typeof st.plannerResponse?.response === 'string' && st.plannerResponse.response.trim())
        ? st.plannerResponse.response.trim()
        : (readItemsText(st.plannerResponse?.items)
          || readItemsText(st.plannerResponse?.parts)
          || ((normType === 'PLANNER_RESPONSE' || normType === 'ASSISTANT' || st.role === 'assistant')
            ? (readItemsText(st.items) || readItemsText(st.parts) || readItemsText(st.content))
            : '')));
    if (aTxt) {
      const stStatus = (normStatus === 'RUNNING' || normStatus === 'GENERATING' || normStatus === 'STREAMING' || normStatus === 'PENDING' || normStatus === 'WAITING')
        ? 'streaming'
        : ((normStatus === 'ERROR' || normStatus === 'FAILED' || st.error) ? 'error' : 'completed');
      const toolSummary = pendingTools.slice(-3).join(' | ').slice(0, 320);
      pendingTools = [];
      if (fromSteps.length > 0 && fromSteps[fromSteps.length - 1].role === 'assistant') {
        fromSteps[fromSteps.length - 1].text = `${fromSteps[fromSteps.length - 1].text}\n${aTxt}`.trim();
        fromSteps[fromSteps.length - 1].status = stStatus;
        if (toolSummary) fromSteps[fromSteps.length - 1].toolSummary = toolSummary;
      } else {
        fromSteps.push({
          role: 'assistant',
          sourceType: 'assistant',
          text: aTxt,
          status: stStatus,
          ...(toolSummary ? { toolSummary } : {})
        });
      }
    }
  }
  return fromSteps.slice(-8);
}

test('R37-04 1/5: 离屏采样画布 off 在正常启动、空采样早退与主上下文失败路径均立即归零释放位图', () => {
  const envOk = createTrackedParticleEnv({ dpr: 2 });
  const ctrlOk = particlesMod.startParticleCompose({
    document: envOk.doc,
    window: envOk.win,
    ghostEl: envOk.ghostEl,
    textEl: envOk.textEl,
    editorEl: envOk.editorEl,
    text: 'Check canvas backing store zeroing'
  });
  assert.ok(ctrlOk);
  assert.equal(envOk.createdCanvases.length, 2);
  const offCanvas = envOk.createdCanvases[0];
  const mainCanvas = envOk.createdCanvases[1];
  assert.ok(offCanvas.sizeHistory.some((s) => s.width > 0 && s.height > 0));
  assert.equal(offCanvas.width, 0);
  assert.equal(offCanvas.height, 0);
  assert.ok(mainCanvas.width > 0 && mainCanvas.height > 0);
  ctrlOk.dispose();

  const envEmpty = createTrackedParticleEnv({ failOffImageData: true });
  const ctrlEmpty = particlesMod.startParticleCompose({
    document: envEmpty.doc,
    window: envEmpty.win,
    ghostEl: envEmpty.ghostEl,
    textEl: envEmpty.textEl,
    editorEl: envEmpty.editorEl,
    text: 'Empty sample fallback'
  });
  assert.equal(ctrlEmpty, null);
  assert.equal(envEmpty.createdCanvases.length, 1);
  assert.equal(envEmpty.createdCanvases[0].width, 0);
  assert.equal(envEmpty.createdCanvases[0].height, 0);

  const envNoCtx = createTrackedParticleEnv({ failMainContext: true });
  const ctrlNoCtx = particlesMod.startParticleCompose({
    document: envNoCtx.doc,
    window: envNoCtx.win,
    ghostEl: envNoCtx.ghostEl,
    textEl: envNoCtx.textEl,
    editorEl: envNoCtx.editorEl,
    text: 'Missing main 2d context'
  });
  assert.equal(ctrlNoCtx, null);
  assert.equal(envNoCtx.createdCanvases.length, 2);
  assert.equal(envNoCtx.createdCanvases[0].width, 0);
  assert.equal(envNoCtx.createdCanvases[0].height, 0);
  assert.equal(envNoCtx.createdCanvases[1].width, 0);
  assert.equal(envNoCtx.createdCanvases[1].height, 0);
});

test('R37-04 2/5: pauseForBackground 缩至 1x1 并在回前台恢复 dpr，finish/dispose/cancel 及多轮重入移除前全部归零为 0x0', () => {
  const env = createTrackedParticleEnv({ dpr: 2 });
  const ctrl = particlesMod.startParticleCompose({
    document: env.doc,
    window: env.win,
    ghostEl: env.ghostEl,
    textEl: env.textEl,
    editorEl: env.editorEl,
    text: 'Verify background shrink and foreground restore across frames'
  });
  assert.ok(ctrl);
  const mainCanvas = env.createdCanvases[1];
  const initialW = mainCanvas.width;
  const initialH = mainCanvas.height;
  assert.ok(initialW >= 720 && initialH > 100);

  env.stepFrame(0);
  for (let t = 40; t <= 480; t += 40) env.stepFrame(t);
  assert.ok(ctrl.getParticleCount() > 0);

  const transformCallsBeforePause = mainCanvas.setTransformCalls.length;
  env.doc.dispatchVisibility('hidden');
  assert.equal(ctrl.isPaused(), true);
  assert.equal(mainCanvas.width, 1);
  assert.equal(mainCanvas.height, 1);

  env.doc.dispatchVisibility('visible');
  assert.equal(ctrl.isPaused(), false);
  assert.equal(mainCanvas.width, initialW);
  assert.equal(mainCanvas.height, initialH);
  assert.ok(mainCanvas.setTransformCalls.length > transformCallsBeforePause);
  assert.deepEqual(mainCanvas.setTransformCalls[mainCanvas.setTransformCalls.length - 1], [2, 0, 0, 2, 0, 0]);

  ctrl.finishNow();
  assert.equal(mainCanvas.width, 0);
  assert.equal(mainCanvas.height, 0);
  env.advanceTimers(600);
  assert.equal(mainCanvas.isConnected, false);
  assert.deepEqual(mainCanvas.dimsAtRemove, { width: 0, height: 0 });

  const envCancel = createTrackedParticleEnv({ dpr: 2 });
  const ctrlCancel = particlesMod.startParticleCompose({
    document: envCancel.doc,
    window: envCancel.win,
    ghostEl: envCancel.ghostEl,
    textEl: envCancel.textEl,
    editorEl: envCancel.editorEl,
    text: 'Immediate cancel zeroing'
  });
  assert.ok(ctrlCancel);
  const cancelCanvas = envCancel.createdCanvases[1];
  ctrlCancel.cancel();
  assert.equal(cancelCanvas.width, 0);
  assert.equal(cancelCanvas.height, 0);
  assert.equal(cancelCanvas.isConnected, false);
  assert.deepEqual(cancelCanvas.dimsAtRemove, { width: 0, height: 0 });

  const envMulti = createTrackedParticleEnv({ dpr: 2 });
  let lastCtrl = null;
  for (let round = 0; round < 20; round += 1) {
    lastCtrl = particlesMod.startParticleCompose({
      document: envMulti.doc,
      window: envMulti.win,
      ghostEl: envMulti.ghostEl,
      textEl: envMulti.textEl,
      editorEl: envMulti.editorEl,
      text: `Prediction round ${round} verification text`
    });
    assert.ok(lastCtrl);
  }
  lastCtrl.dispose();
  assert.equal(envMulti.createdCanvases.length, 40);
  let retainedPixels = 0;
  for (const cv of envMulti.createdCanvases) {
    assert.equal(cv.width, 0);
    assert.equal(cv.height, 0);
    retainedPixels += cv.width * cv.height;
  }
  assert.equal(retainedPixels, 0);
});

test('R37-04 3/5: 消除 .ag-np-glyph-token 逐词 blur 滤镜与 alignGhostForHandoff 同步 offsetWidth 回流', () => {
  const src = fs.readFileSync(PARTICLES_PATH, 'utf8');
  assert.equal(particlesMod.CRYSTAL_INITIAL_BLUR_PX, 0);
  assert.doesNotMatch(particlesMod.PARTICLE_CSS, /filter\s*:/i);
  assert.doesNotMatch(particlesMod.PARTICLE_CSS, /blur\s*\(/i);
  assert.match(particlesMod.PARTICLE_CSS, /\.ag-np-glyph-token\s*\{\s*opacity:\s*0;\s*transition:\s*opacity 300ms cubic-bezier\(\.33,\.05,\.28,1\);\s*\}/);
  assert.match(particlesMod.PARTICLE_CSS, /\.ag-np-glyph-token\.is-crystallizing\s*\{\s*opacity:\s*\.46;\s*\}/);
  assert.match(particlesMod.PARTICLE_CSS, /\.ag-np-glyph-token\.is-crystallized\s*\{\s*opacity:\s*1;\s*\}/);
  assert.doesNotMatch(src, /offsetWidth/);

  const env = createTrackedParticleEnv({
    dpr: 2,
    editorColor: 'rgb(110, 195, 255)',
    textColor: 'rgb(240, 240, 240)'
  });
  const ctrl = particlesMod.startParticleCompose({
    document: env.doc,
    window: env.win,
    ghostEl: env.ghostEl,
    textEl: env.textEl,
    editorEl: env.editorEl,
    text: 'Check thirty token smooth opacity handoff without forced layout reflow'
  });
  assert.ok(ctrl);
  ctrl.finishNow();
  assert.equal(env.textEl.style.color, 'rgb(110, 195, 255)');
  assert.match(env.textEl.style.transition, /color 190ms/);
  assert.equal(env.getLayoutForceReads(), 0);
  env.advanceTimers(600);
});

test('R37-04 4/5: extractRecentTurnsFromActiveSession 尾部逆序扫描在全边界与 120 组随机模糊用例中与正序参考 100% 等价', () => {
  const routeId = '44444444-4444-4444-4444-444444444444';
  const harness = loadNextPromptSandbox(routeId);
  try {
    const assertEquivalent = (rawSteps, label) => {
      harness.state.sessionTimeline = { cascadeId: routeId, rawSteps };
      const actual = JSON.parse(JSON.stringify(harness.extractRecentTurnsFromActiveSession({
        editorEl: harness.ed,
        composerEl: harness.comp,
        routeId
      })));
      const expected = referenceForwardExtractRawSteps(rawSteps);
      assert.deepEqual(actual, expected, label);
    };

    assertEquivalent([
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'U1' } },
      { type: 'CORTEX_STEP_TYPE_TOOL_CALL', content: 'T1' },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { response: 'A1a' } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'RUNNING', plannerResponse: { response: 'A1b' } }
    ], 'tool on earlier assistant fragment preserved when later fragment has no tool');

    assertEquivalent([
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'U1' } },
      { type: 'CORTEX_STEP_TYPE_TOOL_CALL', content: 'T1' },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { response: 'A1a' } },
      { type: 'CORTEX_STEP_TYPE_TOOL_RESULT', content: 'T2' },
      { type: 'CORTEX_STEP_TYPE_TOOL_CALL', content: '' },
      { type: 'CORTEX_STEP_TYPE_TOOL_RESULT', content: 'T3' },
      { type: 'CORTEX_STEP_TYPE_TOOL_CALL', content: 'T4' },
      { type: 'CORTEX_STEP_TYPE_TOOL_RESULT', content: 'T5' },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'FAILED', plannerResponse: { modifiedResponse: 'A1b' } },
      { type: 'CORTEX_STEP_TYPE_TOOL_RESULT', content: 'trailing-orphan-tool' }
    ], 'later fragment tools override earlier fragment tools with slice(-3) and trailing orphan tools ignored');

    const eighthBoundarySteps = [
      { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'OldUser0' } },
      { type: 'CORTEX_STEP_TYPE_TOOL_CALL', content: 'ToolBefore8thPart1' },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { response: 'EighthTurnPart1' } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { items: [{ thought: true, text: 'hidden' }] } },
      { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { response: 'EighthTurnPart2' } }
    ];
    for (let i = 1; i <= 7; i += 1) {
      if (i % 2 === 1) {
        eighthBoundarySteps.push({ type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: `U-recent-${i}` } });
      } else {
        eighthBoundarySteps.push({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'DONE', plannerResponse: { response: `A-recent-${i}` } });
      }
    }
    assertEquivalent(eighthBoundarySteps, '8th turn split across multiple assistant fragments and thought step keeps full text and toolSummary');

    let seed = 0x5f3759df;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const statuses = ['CORTEX_STEP_STATUS_DONE', 'CORTEX_STEP_STATUS_RUNNING', 'CORTEX_STEP_STATUS_ERROR', 'CORTEX_STEP_STATUS_PENDING'];
    for (let caseIdx = 0; caseIdx < 120; caseIdx += 1) {
      const len = 1 + Math.floor(nextRand() * 120);
      const steps = [];
      for (let s = 0; s < len; s += 1) {
        const pick = nextRand();
        if (pick < 0.06) {
          steps.push(null);
        } else if (pick < 0.22) {
          steps.push({
            type: 'CORTEX_STEP_TYPE_USER_INPUT',
            userInput: nextRand() < 0.5
              ? { userResponse: `user-${caseIdx}-${s}` }
              : { items: [{ text: `user-item-${caseIdx}-${s}` }] }
          });
        } else if (pick < 0.55) {
          const isEmptyTool = nextRand() < 0.15;
          steps.push({
            type: nextRand() < 0.5 ? 'CORTEX_STEP_TYPE_TOOL_CALL' : 'CORTEX_STEP_TYPE_TOOL_RESULT',
            content: isEmptyTool ? '   ' : `tool-${caseIdx}-${s}-${'x'.repeat(Math.floor(nextRand() * 150))}`
          });
        } else if (pick < 0.65) {
          steps.push({
            type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
            status: statuses[Math.floor(nextRand() * statuses.length)],
            plannerResponse: { items: [{ thought: true, text: `thought-${s}` }] }
          });
        } else {
          steps.push({
            type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
            status: statuses[Math.floor(nextRand() * statuses.length)],
            plannerResponse: nextRand() < 0.5
              ? { response: `assistant-${caseIdx}-${s}` }
              : { items: [{ text: `assistant-item-${caseIdx}-${s}` }, { thought: true, text: 'skip' }] }
          });
        }
      }
      assertEquivalent(steps, `fuzz case #${caseIdx} (len=${len})`);
    }
  } finally {
    harness.disposeNextPrompt();
  }
});

test('R37-04 5/5: 5000 步长会话逆序 O(1) 扫描仅访问尾部少量步骤且耗时压至 < 1ms', () => {
  const routeId = '55555555-5555-5555-5555-555555555555';
  const harness = loadNextPromptSandbox(routeId);
  try {
    const rawSteps = [];
    const payloadPad = 'segment '.repeat(24);
    for (let turn = 0; turn < 1000; turn += 1) {
      rawSteps.push({
        type: 'CORTEX_STEP_TYPE_USER_INPUT',
        userInput: { items: [{ text: `User prompt #${turn}: ${payloadPad}` }] }
      });
      rawSteps.push({
        type: 'CORTEX_STEP_TYPE_TOOL_CALL',
        items: [{ text: `read_file batch #${turn} ${payloadPad}` }]
      });
      rawSteps.push({
        type: 'CORTEX_STEP_TYPE_TOOL_RESULT',
        items: [{ text: `result payload #${turn} ${payloadPad}` }]
      });
      rawSteps.push({
        type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        status: 'CORTEX_STEP_STATUS_DONE',
        plannerResponse: {
          items: [
            { thought: true, text: `internal reasoning #${turn}` },
            { text: `Assistant response part A #${turn}: ${payloadPad}` }
          ]
        }
      });
      rawSteps.push({
        type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        status: 'CORTEX_STEP_STATUS_DONE',
        plannerResponse: {
          items: [{ text: `Assistant response part B #${turn}: ${payloadPad}` }]
        }
      });
    }
    assert.equal(rawSteps.length, 5000);

    const touchedIndices = new Set();
    const trackedSteps = new Proxy(rawSteps, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) {
          touchedIndices.add(Number(prop));
        }
        return Reflect.get(target, prop, receiver);
      }
    });

    harness.state.sessionTimeline = { cascadeId: routeId, rawSteps: trackedSteps };
    const resultFromProxy = JSON.parse(JSON.stringify(harness.extractRecentTurnsFromActiveSession({
      editorEl: harness.ed,
      composerEl: harness.comp,
      routeId
    })));
    const expected = referenceForwardExtractRawSteps(rawSteps);
    assert.deepEqual(resultFromProxy, expected);
    assert.equal(resultFromProxy.length, 8);
    assert.ok(touchedIndices.size <= 32, `expected O(1) tail scan <= 32 steps, got ${touchedIndices.size}`);
    const minTouched = Math.min(...touchedIndices);
    assert.ok(minTouched >= 4960, `expected only tail indices >= 4960, got min=${minTouched}`);

    harness.state.sessionTimeline = { cascadeId: routeId, rawSteps };
    for (let w = 0; w < 5; w += 1) {
      harness.extractRecentTurnsFromActiveSession({ editorEl: harness.ed, composerEl: harness.comp, routeId });
      referenceForwardExtractRawSteps(rawSteps);
    }

    const runs = 25;
    const tRev0 = performance.now();
    for (let r = 0; r < runs; r += 1) {
      harness.extractRecentTurnsFromActiveSession({ editorEl: harness.ed, composerEl: harness.comp, routeId });
    }
    const avgReverseMs = (performance.now() - tRev0) / runs;

    const tFwd0 = performance.now();
    for (let r = 0; r < runs; r += 1) {
      referenceForwardExtractRawSteps(rawSteps);
    }
    const avgForwardMs = (performance.now() - tFwd0) / runs;

    assert.ok(avgReverseMs < 1, `expected reverse scan < 1ms on 5000 steps, got ${avgReverseMs.toFixed(4)}ms`);
    assert.ok(avgForwardMs > avgReverseMs * 10, `expected >= 10x speedup, forward=${avgForwardMs.toFixed(4)}ms reverse=${avgReverseMs.toFixed(4)}ms`);
  } finally {
    harness.disposeNextPrompt();
  }
});
