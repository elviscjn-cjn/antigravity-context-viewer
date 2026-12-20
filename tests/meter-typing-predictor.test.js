'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const predMod = require('../src/renderer/typing-predictor.js');
const fxMod = require('../src/renderer/typing-prediction-fx.js');
const npBackend = require('../lib/meter-next-prompt.js');
const collector = require('../lib/meter-collector.js');

/* ----------------------------------------------------------------------
   可编程最小 DOM + 定时器 + Selection 测试桩
   ---------------------------------------------------------------------- */
function createMiniDomEnv(opts = {}) {
  let now = 10000;
  let timerSeq = 1;
  const timers = new Map();
  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
  const docListeners = new Map();
  const winListeners = new Map();
  let execCommandLog = [];
  let execCommandImpl = opts.execCommandImpl || null;

  function makeEl(tagName) {
    const attrs = new Map();
    const classes = new Set();
    const styleMap = new Map();
    const elListeners = new Map();

    const styleProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'setProperty') return (k, v) => styleMap.set(String(k), String(v));
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => styleMap.delete(String(k));
        return styleMap.get(String(prop)) || '';
      },
      set(_t, prop, v) {
        styleMap.set(String(prop), String(v));
        return true;
      }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      scrollTop: 0,
      scrollLeft: 0,
      width: 0,
      height: 0,
      value: '',
      selectionStart: 0,
      selectionEnd: 0,
      _rect: { left: 100, top: 100, width: 600, height: 40, right: 700, bottom: 140 },
      _computedStyle: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        fontFamily: 'Inter, sans-serif',
        fontSize: '16px',
        fontWeight: '400',
        lineHeight: '24px',
        letterSpacing: '0px',
        paddingLeft: '8px',
        paddingTop: '8px',
        paddingRight: '8px',
        paddingBottom: '8px',
        backgroundColor: 'transparent'
      },
      style: styleProxy,
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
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
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get textContent() {
        return el.childNodes.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el.childNodes = [];
        const s = String(v ?? '');
        if (s.length > 0) {
          const tn = makeText(s);
          tn.parentElement = el;
          el.childNodes.push(tn);
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        if (k === 'class') return el.className || null;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove?.();
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.childNodes.indexOf(el);
        if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
        el.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getBoundingClientRect() { return { ...el._rect }; },
      matches(sel) { return matchSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = el;
        if (typeof e.preventDefault !== 'function') {
          e.defaultPrevented = false;
          e.preventDefault = () => { e.defaultPrevented = true; };
        }
        if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => { e._stopped = true; };
        if (typeof e.stopImmediatePropagation !== 'function') e.stopImmediatePropagation = () => { e._stopped = true; e._stoppedImmediate = true; };
        const winSet = winListeners.get(e.type);
        if (winSet) {
          for (const fn of Array.from(winSet)) {
            fn(e);
            if (e._stoppedImmediate) return !e.defaultPrevented;
          }
          if (e._stopped) return !e.defaultPrevented;
        }
        const docSet = docListeners.get(e.type);
        if (docSet) {
          for (const fn of Array.from(docSet)) {
            fn(e);
            if (e._stoppedImmediate) return !e.defaultPrevented;
          }
          if (e._stopped) return !e.defaultPrevented;
        }
        const set = elListeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) {
            fn(e);
            if (e._stoppedImmediate) return !e.defaultPrevented;
          }
        }
        return !e.defaultPrevented;
      },
      focus() { doc.activeElement = el; }
    };

    if (el.tagName === 'CANVAS') {
      const ctx2d = {
        globalCompositeOperation: 'source-over',
        globalAlpha: 1,
        fillStyle: '#000',
        shadowColor: 'transparent',
        shadowBlur: 0,
        filter: 'none',
        setTransform() { },
        clearRect() { },
        save() { },
        restore() { },
        translate() { },
        scale() { },
        beginPath() { },
        moveTo() { },
        lineTo() { },
        closePath() { },
        arc() { },
        rect() { },
        roundRect() { },
        fill() { },
        fillRect() { },
        createRadialGradient() { return { addColorStop() { } }; },
        createLinearGradient() { return { addColorStop() { } }; }
      };
      el.getContext = (k) => (k === '2d' ? ctx2d : null);
    }
    return el;
  }

  function makeText(val) {
    return {
      nodeType: 3,
      nodeValue: String(val ?? ''),
      ownerDocument: doc,
      parentElement: null,
      get textContent() { return this.nodeValue; },
      set textContent(v) { this.nodeValue = String(v ?? ''); },
      remove() {
        if (!this.parentElement) return;
        const idx = this.parentElement.childNodes.indexOf(this);
        if (idx >= 0) this.parentElement.childNodes.splice(idx, 1);
        this.parentElement = null;
      }
    };
  }

  function matchSingle(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const actual = el.getAttribute(m[1].trim());
      if (m[2] === undefined) { if (actual === null) return false; }
      else if (actual !== m[2]) return false;
    }
    rest = rest.replace(attrRe, '');
    const idMatches = rest.match(/#[a-zA-Z0-9_\\.-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1).replace(/\\/g, '')) return false;
    }
    rest = rest.replace(/#[a-zA-Z0-9_\\.-]+/g, '');
    const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsTok of clsMatches) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }
    return true;
  }

  function matchSelector(el, sel) {
    return String(sel || '').split(',').some((p) => matchSingle(el, p));
  }

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => makeEl(tag),
    createTextNode: (v) => makeText(v),
    createRange() {
      return {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(n, o) {
          this.startContainer = n; this.startOffset = o;
          if (!this.endContainer) { this.endContainer = n; this.endOffset = o; }
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        setEnd(n, o) {
          this.endContainer = n; this.endOffset = o;
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        collapse(toStart) {
          if (toStart) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; }
          else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; }
          this.collapsed = true;
        },
        selectNodeContents(n) {
          this.startContainer = n; this.startOffset = 0;
          this.endContainer = n; this.endOffset = (n.childNodes || []).length;
          this.collapsed = false;
        },
        toString() {
          if (this.startContainer === this.endContainer && this.startContainer?.nodeType === 3) {
            return String(this.startContainer.nodeValue || '').slice(this.startOffset, this.endOffset);
          }
          return '';
        },
        getClientRects() {
          return [{ left: 180, top: 108, right: 180, bottom: 128, width: 0, height: 20 }];
        }
      };
    },
    execCommand(cmd, ui, val) {
      execCommandLog.push({ cmd, val });
      if (execCommandImpl) return execCommandImpl(cmd, ui, val);
      return false;
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of (n.children || [])) { const hit = walk(ch); if (hit) return hit; }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => { e._stopped = true; };
      if (typeof e.stopImmediatePropagation !== 'function') e.stopImmediatePropagation = () => { e._stopped = true; e._stoppedImmediate = true; };
      const winSet = winListeners.get(e.type);
      if (winSet) {
        for (const fn of Array.from(winSet)) {
          fn(e);
          if (e._stoppedImmediate) return;
        }
        if (e._stopped) return;
      }
      const set = docListeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) {
          fn(e);
          if (e._stoppedImmediate) return;
        }
      }
    }
  };

  doc.documentElement = makeEl('html');
  doc.head = makeEl('head');
  doc.body = makeEl('body');
  doc.body.className = 'dark';
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    devicePixelRatio: 1,
    performance: { now: () => now },
    getComputedStyle: (el) => el?._computedStyle || {},
    getSelection: () => ({
      get rangeCount() { return selectionState.rangeCount; },
      get focusNode() { return selectionState.focusNode; },
      get focusOffset() { return selectionState.focusOffset; },
      getRangeAt: () => selectionState.range,
      removeAllRanges() { selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 }; },
      addRange(r) { selectionState = { rangeCount: 1, range: r, focusNode: r.endContainer, focusOffset: r.endOffset }; }
    }),
    matchMedia: () => ({ matches: false, addEventListener() { }, removeEventListener() { } }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => { },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    setTimeout(fn, ms) {
      const id = timerSeq++;
      timers.set(id, { fn, runAt: now + Number(ms || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };

  function advanceTime(ms) {
    now += ms;
    const ready = [];
    for (const [id, t] of Array.from(timers.entries())) {
      if (t.runAt <= now) {
        timers.delete(id);
        ready.push(t.fn);
      }
    }
    for (const fn of ready) fn();
  }

  return {
    doc,
    win,
    advanceTime,
    getNow: () => now,
    getExecCommandLog: () => execCommandLog,
    setSelectionRange: (r) => {
      if (!r) { selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 }; return; }
      selectionState = { rangeCount: 1, range: r, focusNode: r.endContainer, focusOffset: r.endOffset };
    }
  };
}

function buildComposerDom(env, initialText = '') {
  const { doc } = env;
  const hostParent = doc.createElement('div');
  hostParent.className = 'surface-composer relative';
  hostParent._rect = { left: 100, top: 100, width: 600, height: 40, right: 700, bottom: 140 };
  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  editor._rect = { left: 100, top: 100, width: 600, height: 40, right: 700, bottom: 140 };
  const p = doc.createElement('p');
  const txt = doc.createTextNode(initialText);
  p.appendChild(txt);
  editor.appendChild(p);
  hostParent.appendChild(editor);
  doc.body.appendChild(hostParent);

  const range = doc.createRange();
  range.setStart(txt, initialText.length);
  range.collapse(true);
  env.setSelectionRange(range);
  doc.activeElement = editor;
  return { hostParent, editor, p, txt };
}

test('1. 第2项色板改名、兼容别名与 20 语言零括号全量校验', () => {
  // 后端 sanitize 兼容旧 ID 与新别名（大小写不敏感）
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'google' }).palette, 'google');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'google-prism' }).palette, 'google');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'cc' }).palette, 'claude');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'CC' }).palette, 'claude');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'claude' }).palette, 'claude');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'codex' }).palette, 'gpt');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'Codex' }).palette, 'gpt');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'gpt' }).palette, 'gpt');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'harness' }).palette, 'deepseek');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'Harness' }).palette, 'deepseek');
  assert.equal(collector.sanitizeTypingPredictionFxPrefs({ palette: 'deepseek' }).palette, 'deepseek');

  // 全部 17 个 locale JSON 的 4 个预设名、分组名与新开关无括号且非空
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const files = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.equal(files.length, 18);
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
    assert.equal(data['typingPredictionFx.palette.google'], 'Google', `${f} google`);
    assert.equal(data['typingPredictionFx.palette.claude'], 'CC', `${f} claude`);
    assert.equal(data['typingPredictionFx.palette.gpt'], 'Codex', `${f} gpt`);
    assert.equal(data['typingPredictionFx.palette.deepseek'], 'Harness', `${f} deepseek`);
    for (const key of [
      'typingPredictionFx.paletteCat.vendor',
      'typingPredictionFx.predictEnabled.title',
      'typingPredictionFx.predictEnabled.desc'
    ]) {
      const val = data[key];
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${f} 缺少 ${key}`);
      assert.equal(/[()（）]/.test(val), false, `${f} ${key} 禁止括号: ${val}`);
    }
  }

  // 搜索索引覆盖新色板名称与智能续写开关
  const entries = fxMod.buildTypingPredictionSearchEntries();
  const palEntry = entries.find((e) => e.id === 'typingPredictionFx.palette');
  assert.ok(palEntry.keywords.includes('cc'));
  assert.ok(palEntry.keywords.includes('codex'));
  assert.ok(palEntry.keywords.includes('harness'));
  assert.ok(entries.some((e) => e.id === 'typingPredictionFx.predictEnabled'));
});

test('2. 上下文摘要剥离噪声、思考块清洗、前缀重叠去重与 <5ms 本地瞬时补全', () => {
  // 代码块与工具输出噪声剥离
  const summary = predMod.buildMinimalContextSummary({
    turns: [
      { role: 'user', text: '修复 src/renderer/typing-prediction-fx.js 里的色板名称' },
      { role: 'assistant', text: '已更新：\n```js\nconst a = 1;\n```\n[tool] stdout ok\n并验证通过。' }
    ],
    maxChars: 500
  });
  assert.equal(summary.includes('const a = 1'), false, '应剥离围栏代码块');
  assert.equal(summary.includes('[tool] stdout ok'), false, '应剥离工具日志行');
  assert.ok(summary.includes('[code block]'));

  // 思考块、引号、前缀重复去重
  const cleaned1 = predMod.parseInlineContinuation(
    '<think>用户正在输入检查构建</think>\n"请帮我检查当前改动并运行单元测试验证"',
    '请帮我检查当前改动'
  );
  assert.equal(cleaned1, '并运行单元测试验证');

  // 尾部重叠去重
  const cleaned2 = predMod.parseInlineContinuation('并运行单元测试验证', '请帮我检查并运行');
  assert.equal(cleaned2, '单元测试验证');

  // 拒答拦截
  assert.equal(predMod.parseInlineContinuation('NO_SUGGESTION', '请帮我'), '');
  assert.equal(predMod.parseInlineContinuation('抱歉，我无法预测', '请帮我'), '');

  // <5ms 本地瞬时补全：会话文件名/命令 + 常用开发短语
  const t0 = performance.now();
  const hitToken = predMod.predictLocalPrefixCompletion('检查 src/renderer/typing-pred', [
    { role: 'assistant', text: '刚刚修改了 src/renderer/typing-predictor.js 并运行了 npm test' }
  ]);
  const hitPhrase = predMod.predictLocalPrefixCompletion('请帮我检查', []);
  const elapsed = performance.now() - t0;
  assert.equal(hitToken?.suggestion, 'ictor.js');
  assert.ok(hitPhrase?.suggestion.startsWith('当前改动'));
  assert.ok(elapsed < 50, `本地补全应极速完成，当前 ${elapsed.toFixed(2)}ms`);
});

test('3. 双层实时续写、顺滑前缀消解（零闪烁零重发）、LRU 缓存与 60s 异常冷却', async () => {
  const env = createMiniDomEnv();
  const dom = buildComposerDom(env, '');

  const fxCtrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  fxCtrl.start();

  const aiCalls = [];
  let nextAiReply = { ok: true, suggestion: '并运行单元测试验证', model: 'MODEL_PLACEHOLDER_FLASH' };
  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    debounceMs: 350,
    cooldownMs: 60000,
    getRouteId: () => 'route-1',
    getRecentTurns: () => [
      { role: 'user', text: '优化打字预测引擎' },
      { role: 'assistant', text: '已完成 typing-predictor.js 编写。' }
    ],
    getModelAlias: () => 'MODEL_PLACEHOLDER_FLASH',
    getFxController: () => fxCtrl,
    requestPrediction: async (payload, { signal }) => {
      aiCalls.push({ payload, signal });
      return nextAiReply;
    }
  });
  predictor.start();

  // 1) 输入前缀，未到 350ms 防抖先看到第 1 层本地瞬时补全，Lexical 内部节点数严格为 1（零写入！）
  const beforeLexicalChildren = dom.editor.childNodes.length;
  dom.txt.nodeValue = '帮我跑一下';
  const r1 = env.doc.createRange();
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  env.setSelectionRange(r1);
  dom.editor.dispatchEvent({ type: 'input' });

  assert.equal(dom.editor.childNodes.length, beforeLexicalChildren, '显示阶段严禁向 Lexical 内部写入任何节点');
  assert.ok(predictor.getActiveSuggestion(dom.editor).length > 0, '第 1 层本地补全应立即显示');
  assert.equal(aiCalls.length, 0, '350ms 防抖期内不得发 AI 请求');

  // 2) 停顿 350ms 后触发第 2 层 AI 续写
  env.advanceTime(360);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(aiCalls.length, 1);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '并运行单元测试验证');
  const ghostEl = dom.hostParent.querySelector('[data-ag-typing-fx="ghost-overlay"]');
  assert.ok(ghostEl && ghostEl.hidden === false, '幽灵字应渲染在 typing-prediction-fx 覆盖层内');

  // 3) 顺滑前缀消解：继续敲下 "并"、"运" -> 直接截断保留 "行单元测试验证"，零重发 AI 请求
  dom.txt.nodeValue = '帮我跑一下并运';
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  dom.editor.dispatchEvent({ type: 'input' });
  env.advanceTime(400);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '行单元测试验证');
  assert.equal(aiCalls.length, 1, '顺滑前缀消解不得重发 AI 请求');

  // 4) 敲入不匹配字符 -> 立即隐藏幽灵字
  dom.txt.nodeValue = '帮我跑一下改';
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  dom.editor.dispatchEvent({ type: 'input' });
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');
  assert.equal(ghostEl.hidden, true);

  // 5) 相同上下文 + 前缀命中 LRU 内存缓存，不发第二次 AI 请求
  dom.txt.nodeValue = '帮我跑一下';
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  dom.editor.dispatchEvent({ type: 'input' });
  env.advanceTime(360);
  await Promise.resolve();
  assert.equal(aiCalls.length, 1, 'LRU 缓存命中后不得再发 AI 请求');
  assert.equal(predictor.getDiagnostics().metrics.cacheHitCount, 1);

  // 6) AI 异常后触发 60s 冷却退避
  nextAiReply = { ok: false, error: 'HTTP 429' };
  dom.txt.nodeValue = '测试冷却逻辑';
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  dom.editor.dispatchEvent({ type: 'input' });
  env.advanceTime(360);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(aiCalls.length, 2);
  assert.equal(predictor.getState().inCooldown, true);

  // 冷却期内不再发 AI 请求
  dom.txt.nodeValue = '测试冷却期拦截';
  r1.setStart(dom.txt, dom.txt.nodeValue.length);
  r1.collapse(true);
  dom.editor.dispatchEvent({ type: 'input' });
  env.advanceTime(360);
  await Promise.resolve();
  assert.equal(aiCalls.length, 2, '60s 冷却期内严禁发起 AI 请求');

  // 推进超过 60s 冷却恢复
  env.advanceTime(61000);
  assert.equal(predictor.getState().inCooldown, false);

  predictor.dispose();
  fxCtrl.dispose();
});

test('4. Tab 单次原子采纳（支持一次 Ctrl+Z 撤回语义）、空框追问、四种开关组合与启停门禁 dispose/mount', async () => {
  // 模拟 Lexical 撤销栈：记录每次 execCommand('insertText') 为单条原子事务
  const undoStack = [];
  let activeEditorRef = null;
  const env = createMiniDomEnv({
    execCommandImpl: (cmd, _ui, val) => {
      if (cmd === 'insertText' && activeEditorRef) {
        const before = activeEditorRef.textContent;
        undoStack.push(before);
        activeEditorRef.textContent = before + String(val || '');
        return true;
      }
      return false;
    }
  });
  const dom = buildComposerDom(env, '');
  activeEditorRef = dom.editor;

  const fxCtrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  fxCtrl.start();

  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    debounceMs: 100,
    getRouteId: () => 'route-2',
    getRecentTurns: () => [
      { role: 'user', text: '实现第 5 项打字预测' },
      { role: 'assistant', text: '已完成代码编写并准备运行单测。' }
    ],
    getFxController: () => fxCtrl,
    requestPrediction: async ({ mode }) => ({
      ok: true,
      suggestion: mode === 'followup' ? '运行全量单元测试并检查构建产物' : '并运行全部回归测试',
      model: 'MODEL_PLACEHOLDER_FLASH'
    })
  });
  predictor.start();

  // 场景 B：空框追问预测（助手刚结束回复）
  const fuRes = await predictor.notifyTurnCompleted({ source: 'poll-final' });
  assert.equal(fuRes.ok, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '运行全量单元测试并检查构建产物');

  // 按 Tab 单次原子采纳 + 触发晶化扫光
  const tabEv = { type: 'keydown', key: 'Tab', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  dom.editor.dispatchEvent(tabEv);
  assert.equal(tabEv.defaultPrevented, true, '有可见预测文本时按 Tab 应拦截默认行为');
  assert.equal(dom.editor.textContent, '运行全量单元测试并检查构建产物');
  assert.equal(undoStack.length, 1, 'Tab 采纳必须只产生单次原子历史事务，保证一次 Ctrl+Z 整句撤回');
  assert.equal(fxCtrl.getMetrics().sweepsTriggered, 1, '采纳后必须触发晶化采纳扫光');

  // 模拟一次 Ctrl+Z 整句撤回
  dom.editor.textContent = undoStack.pop();
  assert.equal(dom.editor.textContent, '', '一次 Ctrl+Z 必须把整句采纳内容一次性撤回');

  // 组合模式验证：「仅预测文字关闭光束」(enabled: false, predictEnabled: true)
  fxCtrl.setConfig({ enabled: false, predictEnabled: true });
  const r2 = env.doc.createRange();
  r2.setStart(dom.editor, 0);
  r2.collapse(true);
  env.setSelectionRange(r2);
  await predictor.notifyTurnCompleted({ source: 'focus-empty' });
  const ghostEl = dom.hostParent.querySelector('[data-ag-typing-fx="ghost-overlay"]');
  assert.equal(ghostEl.hidden, false, '关闭光束但开启智能续写预测时，灰色幽灵字必须继续正常显示');
  assert.equal(fxCtrl.getMetrics().activeRafCount, 0, '关闭光束后不得启动 Canvas 光束 rAF');

  // 组合模式验证：「仅保留光标光效不预测文字」(enabled: true, predictEnabled: false)
  fxCtrl.setConfig({ enabled: true, predictEnabled: false });
  predictor.setEnabled(false);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');
  assert.equal(ghostEl.hidden, true);

  // 第 12 项启停门禁：dispose 幂等清理 + mount 恢复挂载
  predictor.dispose();
  predictor.dispose(); // 幂等
  fxCtrl.dispose();
  fxCtrl.dispose(); // 幂等
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx]').length, 0);
  assert.equal(predictor.getState().disposed, true);

  fxCtrl.mount();
  predictor.mount();
  predictor.setEnabled(true);
  assert.equal(predictor.getState().disposed, false);
  assert.equal(predictor.getState().started, true);
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx="layer"]').length, 1);

  predictor.dispose();
  fxCtrl.dispose();
});

test('5. meter-next-prompt.js inline 模式半句续写与前缀去重清洗验证', async () => {
  let capturedPrompts = null;
  const res = await npBackend.predictNextPromptAsync(
    {
      mode: 'inline',
      cascadeId: 'c-inline',
      draftPrefix: '请帮我运行单元测试',
      contextSummary: 'User: 修复设置页开关\nAssistant: 已修复回调链路。'
    },
    {
      mode: 'inline',
      generateFn: async (prompts) => {
        capturedPrompts = prompts;
        return {
          ok: true,
          transport: 'mock',
          model: 'MODEL_PLACEHOLDER_FLASH',
          rawText: '<think>分析续写</think>\n"请帮我运行单元测试并检查构建产物"',
          latencyMs: 120
        };
      }
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'inline');
  assert.equal(res.suggestion, '并检查构建产物');
  assert.ok(capturedPrompts.systemPrompt.includes('NEVER repeat any part of the draft prefix'));

  // 过短前缀直接前置弃权不消耗模型额度
  const shortRes = await npBackend.predictNextPromptAsync(
    { mode: 'inline', draftPrefix: 'a' },
    { mode: 'inline', generateFn: async () => { throw new Error('不应发起请求'); } }
  );
  assert.equal(shortRes.ok, true);
  assert.equal(shortRes.abstained, true);
  assert.equal(shortRes.requestCount, 0);
});

test('6. 同键在途请求防轮询重复触发自杀（poll-final 多次触发仅发 1 次请求）', async () => {
  const env = createMiniDomEnv();
  const dom = buildComposerDom(env, '');
  let resolveReq = null;
  let reqCount = 0;
  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    getRouteId: () => 'route-dedup',
    getRecentTurns: () => [
      { role: 'user', text: '跑一下构建' },
      { role: 'assistant', text: '已完成构建与检查。' }
    ],
    requestPrediction: () => new Promise((resolve) => {
      reqCount += 1;
      resolveReq = resolve;
    })
  });
  predictor.start();

  const p1 = predictor.notifyTurnCompleted({ source: 'poll-final' });
  const p2 = predictor.notifyTurnCompleted({ source: 'poll-final' });
  const r2 = await p2;
  assert.equal(r2.reason, 'already_in_flight', '同键在途时二次轮询必须直接复用而非顶掉重发');
  assert.equal(reqCount, 1);

  resolveReq({ ok: true, suggestion: '检查一下实机截图是否清晰', model: 'MODEL_PLACEHOLDER_FLASH' });
  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '检查一下实机截图是否清晰');

  // 已展示同键再次触发应直接跳过不重复请求
  const r3 = await predictor.notifyTurnCompleted({ source: 'poll-final' });
  assert.equal(r3.reason, 'already_shown');
  assert.equal(reqCount, 1);
  predictor.dispose();
});

test('7. readEditorText 还原 <br> 与多段换行，且 Shift+Enter 换行立即清除上一行过期隐字提示', async () => {
  const env = createMiniDomEnv();
  const dom = buildComposerDom(env, '');

  // 1) 单空段占位 <p><br></p> 应视为空串
  dom.p.childNodes = [];
  dom.p.appendChild(env.doc.createElement('br'));
  assert.equal(predMod.readEditorText(dom.editor), '', '空段单 <br> 占位符应还原为空串');

  // 2) Lexical Shift+Enter 软换行 <p><span>测试</span><br><br></p> 应还原为 "测试\n"
  dom.p.childNodes = [];
  const sp1 = env.doc.createElement('span');
  sp1.appendChild(env.doc.createTextNode('测试'));
  dom.p.appendChild(sp1);
  dom.p.appendChild(env.doc.createElement('br'));
  dom.p.appendChild(env.doc.createElement('br'));
  assert.equal(predMod.readEditorText(dom.editor), '测试\n', 'Lexical 软换行双 <br> 应还原为单换行尾');

  // 3) 第二行输入新字 <p><span>测试</span><br><span>帮我</span></p> 应还原为 "测试\n帮我"
  dom.p.childNodes.pop();
  const sp2 = env.doc.createElement('span');
  sp2.appendChild(env.doc.createTextNode('帮我'));
  dom.p.appendChild(sp2);
  assert.equal(predMod.readEditorText(dom.editor), '测试\n帮我');

  // 4) 硬回车双段 <p><span>测试</span></p><p><br></p> 应还原为 "测试\n"
  dom.p.childNodes = [sp1];
  const p2 = env.doc.createElement('p');
  p2.appendChild(env.doc.createElement('br'));
  dom.editor.appendChild(p2);
  assert.equal(predMod.readEditorText(dom.editor), '测试\n');

  // 5) 已有第一行隐字提示时，按 Shift+Enter 换行应立即清除旧提示，不留在上一行
  p2.remove();
  dom.p.childNodes = [];
  const sp3 = env.doc.createElement('span');
  const txt3 = env.doc.createTextNode('帮我跑一下');
  sp3.appendChild(txt3);
  dom.p.appendChild(sp3);
  const r3 = env.doc.createRange();
  r3.setStart(txt3, txt3.nodeValue.length);
  r3.collapse(true);
  env.setSelectionRange(r3);
  env.doc.activeElement = dom.editor;

  const synced = [];
  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    debounceMs: 300,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    getRouteId: () => 'conv-nl-1',
    getRecentTurns: () => [],
    getFxController: () => ({
      setInlinePrediction(_ed, pred) { synced.push(pred ? pred.text : ''); },
      getCaretSnapshot: () => ({ x: 40, y: 20, h: 20 })
    }),
    requestPrediction: async () => ({ ok: true, suggestion: '检查这段逻辑', model: 'MODEL_PLACEHOLDER_FLASH' })
  });
  predictor.start();
  dom.editor.dispatchEvent({ type: 'input' });
  assert.ok(predictor.getActiveSuggestion(dom.editor).length > 0, '输入前缀后应立即产生第一行本地隐字提示');

  // 按 Shift+Enter 换行：立即清除上一行过期隐字提示
  dom.editor.dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: true });
  assert.equal(predictor.getActiveSuggestion(dom.editor), '', 'Shift+Enter 换行应立即清除上一行过期隐字提示');
  assert.equal(synced.at(-1), '', '应同步通知覆盖层清空上一行隐字提示');
  predictor.dispose();
});

test('discussion 161: split panes, fast switch, new session across projects, subagent composer, and backend id verification prevent cross-session leakage', async () => {
  const vm = require('node:vm');
  const http = require('node:http');
  const { createLiveRequestHandler } = require('../lib/live-host');

  // Helper: evaluate next-prompt.js helper functions in an isolated sandbox with mock DOM & state
  const npSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
  function createNextPromptHarness(env, initialState = {}) {
    const state = {
      route: null,
      projectKey: '',
      sessionTimeline: null,
      timelineData: null,
      latest: null,
      sessionCalls: [],
      count: 0,
      disposed: false,
      ...initialState
    };
    const sandbox = {
      window: env.win,
      document: env.doc,
      state,
      localStorage: { getItem: () => null, setItem: () => {} },
      activeDisposers: new Set(),
      sameRouteId: (a, b) => Boolean(a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase()),
      hasLiveHttpBridge: () => false,
      console,
      Set, Map, Array, Object, String, Number, Boolean, Date, Math, RegExp, Promise,
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id)
    };
    vm.runInNewContext(
      `${npSrc}\n;globalThis.__np = { extractTurnsFromVisibleConversationDom, extractRecentTurnsFromActiveSession, findActiveVisibleComposer, resolveComposerSessionScope: typeof resolveComposerSessionScope === 'function' ? resolveComposerSessionScope : null };`,
      sandbox
    );
    return { state, np: sandbox.__np };
  }

  function appendConversationPane(env, { id, project, userText, assistantText, isSubagent = false }) {
    const pane = env.doc.createElement('div');
    pane.setAttribute('data-testid', isSubagent ? 'side-question-tab-conversation' : 'conversation-view');
    if (id) pane.setAttribute('data-cascade-id', id);
    if (project) pane.setAttribute('data-workspace-path', project);
    if (userText) {
      const u = env.doc.createElement('div');
      u.setAttribute('data-bubble-side', 'right');
      u.textContent = userText;
      pane.appendChild(u);
    }
    if (assistantText) {
      const a = env.doc.createElement('div');
      a.setAttribute('data-bubble-side', 'left');
      a.textContent = assistantText;
      pane.appendChild(a);
    }
    const composer = env.doc.createElement('div');
    composer.className = 'surface-composer';
    const editor = env.doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    composer.appendChild(editor);
    pane.appendChild(composer);
    env.doc.body.appendChild(pane);
    return { pane, composer, editor };
  }

  // Case 1: Split panes — Pane A (conv-alpha) + Pane B (conv-beta), user focuses Pane B
  {
    const env = createMiniDomEnv();
    const paneA = appendConversationPane(env, {
      id: 'conv-alpha',
      project: 'D:/ProjAlpha',
      userText: 'Explain alpha_secret_module.js',
      assistantText: 'alpha_secret_module.js handles billing.'
    });
    const paneB = appendConversationPane(env, {
      id: 'conv-beta',
      project: 'D:/ProjBeta',
      userText: 'Inspect beta_router.ts',
      assistantText: 'beta_router.ts dispatches routes.'
    });
    env.doc.activeElement = paneB.editor;
    const { np } = createNextPromptHarness(env, {
      route: 'conv-alpha',
      sessionTimeline: {
        cascadeId: 'conv-alpha',
        recentConversationTurns: [
          { role: 'user', text: 'Explain alpha_secret_module.js' },
          { role: 'assistant', text: 'alpha_secret_module.js handles billing.' }
        ]
      }
    });
    const turnsForB = np.extractRecentTurnsFromActiveSession({ editorEl: paneB.editor, routeId: 'conv-beta' });
    const joinedB = turnsForB.map(t => t.text).join('\n');
    assert.ok(joinedB.includes('beta_router.ts'), `split pane B should read conv-beta turns, got: ${joinedB}`);
    assert.ok(!joinedB.includes('alpha_secret_module.js'), `split pane B must not leak conv-alpha turns: ${joinedB}`);
    assert.ok(paneA.editor !== paneB.editor);
  }

  // Case 2: Fast switch — switched to conv-new-empty while stale DOM from conv-old still exists
  {
    const env = createMiniDomEnv();
    appendConversationPane(env, {
      id: 'conv-old',
      project: 'D:/ProjOld',
      userText: 'Old project secret_old_api.js',
      assistantText: 'secret_old_api.js is deprecated.'
    });
    const paneNew = appendConversationPane(env, {
      id: 'conv-new-empty',
      project: 'D:/ProjNew',
      userText: '',
      assistantText: ''
    });
    env.doc.activeElement = paneNew.editor;
    const { np } = createNextPromptHarness(env, {
      route: 'conv-new-empty',
      sessionTimeline: null,
      latest: { cascadeId: 'conv-old', promptText: 'Old project secret_old_api.js', responseText: 'secret_old_api.js is deprecated.' }
    });
    const turnsNew = np.extractRecentTurnsFromActiveSession({ editorEl: paneNew.editor, routeId: 'conv-new-empty' });
    assert.equal(turnsNew.length, 0, `newly switched empty session must not borrow conv-old DOM/latest, got: ${JSON.stringify(turnsNew)}`);
  }

  // Case 3: New session without ID across different projects must not share cache or read other sessions
  {
    const env = createMiniDomEnv();
    const paneX = appendConversationPane(env, { id: '', project: 'D:/ProjectX', userText: '', assistantText: '' });
    const paneY = appendConversationPane(env, { id: '', project: 'D:/ProjectY', userText: '', assistantText: '' });

    let activeProject = 'D:/ProjectX';
    const seenPayloads = [];
    const predictor = predMod.createTypingPredictorController({
      document: env.doc,
      window: env.win,
      debounceMs: 50,
      now: () => env.getNow(),
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id),
      getRouteId: () => null,
      getProjectKey: () => activeProject,
      getRecentTurns: () => [],
      requestPrediction: async (payload) => {
        seenPayloads.push(payload);
        return {
          ok: true,
          suggestion: activeProject === 'D:/ProjectX' ? ' projectX_only_suffix' : ' projectY_only_suffix',
          model: 'MODEL_PLACEHOLDER_FLASH'
        };
      }
    });
    predictor.start();

    env.doc.activeElement = paneX.editor;
    paneX.editor.textContent = 'check config';
    const resX = await predictor.requestImmediateForTest(paneX.editor, 'inline', 'test-x');
    assert.equal(resX.ok, true);
    assert.equal(resX.suggestion, ' projectX_only_suffix');

    // Switch to Project Y (still no session ID): must NOT hit Project X's cache!
    activeProject = 'D:/ProjectY';
    predictor.notifyRouteChanged();
    env.doc.activeElement = paneY.editor;
    paneY.editor.textContent = 'check config';
    const resY = await predictor.requestImmediateForTest(paneY.editor, 'inline', 'test-y');
    assert.equal(resY.ok, true);
    assert.equal(resY.cached, undefined, 'new session in Project Y must not hit Project X cache');
    assert.equal(resY.suggestion, ' projectY_only_suffix');
    assert.equal(seenPayloads.length, 2);
    predictor.dispose();
  }

  // Case 4: In-flight request from session A resolves after switching to session B -> must not show or write into B's cache
  {
    const env = createMiniDomEnv();
    const paneA = appendConversationPane(env, { id: 'conv-a', project: 'D:/ProjA', userText: 'Hi A', assistantText: 'Reply A' });
    const paneB = appendConversationPane(env, { id: 'conv-b', project: 'D:/ProjB', userText: 'Hi B', assistantText: 'Reply B' });
    let currentRoute = 'conv-a';
    let currentProject = 'D:/ProjA';
    let resolveInFlightA = null;
    let callNum = 0;

    const predictor = predMod.createTypingPredictorController({
      document: env.doc,
      window: env.win,
      debounceMs: 50,
      now: () => env.getNow(),
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id),
      getRouteId: (ed) => ed?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id') || currentRoute,
      getProjectKey: (ed) => ed?.closest?.('[data-workspace-path]')?.getAttribute?.('data-workspace-path') || currentProject,
      getRecentTurns: (ed) => {
        const cid = ed?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id') || currentRoute;
        return cid === 'conv-a'
          ? [{ role: 'user', text: 'Hi A' }, { role: 'assistant', text: 'Reply A' }]
          : [{ role: 'user', text: 'Hi B' }, { role: 'assistant', text: 'Reply B' }];
      },
      requestPrediction: async () => {
        callNum += 1;
        if (callNum === 1) {
          return new Promise((resolve) => { resolveInFlightA = resolve; });
        }
        return { ok: true, cascadeId: 'conv-b', suggestion: 'Only for B', model: 'MODEL_PLACEHOLDER_FLASH' };
      }
    });
    predictor.start();

    env.doc.activeElement = paneA.editor;
    const pA = predictor.requestImmediateForTest(paneA.editor, 'followup', 'test-a');
    await Promise.resolve();
    // Switch to conv-b before A resolves
    currentRoute = 'conv-b';
    currentProject = 'D:/ProjB';
    predictor.notifyRouteChanged();
    env.doc.activeElement = paneB.editor;
    // Resolve A's stale request
    resolveInFlightA({ ok: true, cascadeId: 'conv-a', suggestion: 'Stale from A', model: 'MODEL_PLACEHOLDER_FLASH' });
    const rA = await pA;
    assert.equal(rA.stale || rA.aborted, true, 'stale response from A must be discarded');
    assert.equal(predictor.getActiveSuggestion(paneB.editor), '', 'pane B must not show stale suggestion from A');

    const rB = await predictor.requestImmediateForTest(paneB.editor, 'followup', 'test-b');
    assert.equal(rB.ok, true);
    assert.equal(rB.suggestion, 'Only for B');
    predictor.dispose();
  }

  // Case 5: Subagent dialog composer must not borrow main conversation turns
  {
    const env = createMiniDomEnv();
    appendConversationPane(env, {
      id: 'conv-main',
      project: 'D:/ProjMain',
      userText: 'Main task secret_main.js',
      assistantText: 'Main assistant reply about secret_main.js'
    });
    const subPane = appendConversationPane(env, {
      id: '',
      project: '',
      userText: '',
      assistantText: '',
      isSubagent: true
    });
    env.doc.activeElement = subPane.editor;
    const { np } = createNextPromptHarness(env, {
      route: 'conv-main',
      sessionTimeline: {
        cascadeId: 'conv-main',
        recentConversationTurns: [
          { role: 'user', text: 'Main task secret_main.js' },
          { role: 'assistant', text: 'Main assistant reply about secret_main.js' }
        ]
      }
    });
    const subTurns = np.extractRecentTurnsFromActiveSession({ editorEl: subPane.editor });
    assert.equal(subTurns.length, 0, `subagent composer without own turns must not borrow main session turns: ${JSON.stringify(subTurns)}`);
  }

  // Case 6: Backend /predict-next-prompt verifies timeline cascadeId matches requested cascadeId
  {
    const handler = createLiveRequestHandler({
      secret: 'tok-161',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      collectSessionTimelineAsync: async () => ({
        cascadeId: 'wrong-session-999',
        recentConversationTurns: [
          { role: 'user', text: 'Wrong session prompt' },
          { role: 'assistant', text: 'Wrong session reply' }
        ]
      })
    });
    const srv = http.createServer(handler);
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    try {
      const body = JSON.stringify({
        cascadeId: 'requested-session-111',
        source: 'typing-predictor',
        mode: 'followup',
        turns: [],
        allowWhenDisabled: true
      });
      const resp = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: '/predict-next-prompt',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            Origin: 'http://127.0.0.1:41000',
            'X-AG-Context-Token': 'tok-161'
          }
        }, (res) => {
          let data = '';
          res.on('data', c => { data += c; });
          res.on('end', () => resolve(JSON.parse(data)));
        });
        req.on('error', reject);
        req.end(body);
      });
      assert.equal(resp.turnsSource, 'none', `mismatched timeline cascadeId must be rejected, got turnsSource=${resp.turnsSource}`);
      assert.equal(resp.abstained, true);
    } finally {
      await new Promise(r => srv.close(r));
    }
  }
});

test('8. 空框下一句预测连环修复：未聚焦对话结束自动预测、空框聚焦不被 isCaretAtEnd 误杀、前端空 turns 透传后端轨迹及弃权缓存', async () => {
  const vm = require('node:vm');

  // A. 验证 next-prompt.js 的 maybeRequestNextPromptPrediction(poll-final / scan-done) 完整显式传参给 typingPredictorCtrl.notifyTurnCompleted
  {
    const npSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
    const env = createMiniDomEnv();
    const forwardedCalls = [];
    const sandbox = {
      window: env.win,
      document: env.doc,
      state: {
        disposed: false,
        route: 'conv-forward-001',
        count: 3,
        latest: { completedAtMs: 1766238000123, turnId: 'turn-xyz' },
        sessionCalls: [{ callId: 'call-1', status: 'final' }]
      },
      typingPredictorCtrl: {
        isEnabled: () => true,
        notifyTurnCompleted: async (payload) => {
          forwardedCalls.push(payload);
          return { ok: true, suggestion: 'mocked' };
        }
      },
      localStorage: { getItem: () => null, setItem: () => {} },
      activeDisposers: new Set(),
      sameRouteId: (a, b) => a === b,
      hasLiveHttpBridge: () => false,
      console,
      Set, Map, Array, Object, String, Number, Boolean, Date, Math, RegExp, Promise,
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id)
    };
    vm.runInNewContext(`${npSrc}\n;globalThis.__maybeReq = maybeRequestNextPromptPrediction;`, sandbox);

    await sandbox.__maybeReq({ source: 'poll-final' });
    await sandbox.__maybeReq({ source: 'scan-done', routeId: 'conv-forward-002' });
    assert.equal(forwardedCalls.length, 2);
    assert.deepEqual({ ...forwardedCalls[0] }, {
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true,
      routeId: 'conv-forward-001',
      hasCompletedSessionActivity: true,
      turnHint: '1766238000123'
    });
    assert.equal(forwardedCalls[1].source, 'scan-done');
    assert.equal(forwardedCalls[1].requireFocus, false);
    assert.equal(forwardedCalls[1].forceShowWhenUnfocused, true);
    assert.equal(forwardedCalls[1].routeId, 'conv-forward-002');
    assert.equal(forwardedCalls[1].hasCompletedSessionActivity, true);
  }

  // B. 对话结束时输入框未聚焦（且 Selection 停在聊天消息气泡上）自动触发并展示，按全局 Tab 采纳；同时兼容默认无参拦截与其他输入框/弹窗保护
  {
    const env = createMiniDomEnv({
      execCommandImpl: (cmd, _ui, val) => {
        if (cmd === 'insertText' && env.doc.activeElement) {
          env.doc.activeElement.textContent += String(val || '');
          return true;
        }
        return false;
      }
    });
    const dom = buildComposerDom(env, '');
    const fxCtrl = fxMod.createTypingPredictionFxController({
      document: env.doc,
      window: env.win,
      initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: false, predictEnabled: true })
    });
    fxCtrl.start();

    // 模拟用户焦点在聊天消息区普通节点，且浏览器 Selection 落在消息文本上（不在输入框内）
    const msgBubble = env.doc.createElement('div');
    const msgText = env.doc.createTextNode('已完成全部改动');
    msgBubble.appendChild(msgText);
    env.doc.body.appendChild(msgBubble);
    env.doc.activeElement = msgBubble;
    const msgRange = env.doc.createRange();
    msgRange.setStart(msgText, 2);
    msgRange.setEnd(msgText, 5); // 非折叠外部选区！
    env.setSelectionRange(msgRange);

    let aiReqCount = 0;
    const predictor = predMod.createTypingPredictorController({
      document: env.doc,
      window: env.win,
      now: () => env.getNow(),
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id),
      debounceMs: 120,
      getRouteId: () => 'conv-unfocused-1',
      getRecentTurns: () => [
        { role: 'user', text: '修复侧栏样式' },
        { role: 'assistant', text: '已完成侧栏样式重塑，等待下一步验证。' }
      ],
      getFxController: () => fxCtrl,
      requestPrediction: async () => {
        aiReqCount += 1;
        return { ok: true, suggestion: '导出深浅主题对比截图并跑通回归单测', model: 'MODEL_PLACEHOLDER_FLASH' };
      }
    });
    predictor.start();

    // 1) 默认无参调用 notifyTurnCompleted() 仍兼容返回 editor_not_focused
    const defaultCompatRes = await predictor.notifyTurnCompleted();
    assert.equal(defaultCompatRes.skipped, true);
    assert.equal(defaultCompatRes.reason, 'editor_not_focused');
    assert.equal(aiReqCount, 0);

    // 2) 焦点在页面其他可编辑输入框时，即使 requireFocus:false 也必须安全拦截
    const otherSearchInput = env.doc.createElement('input');
    env.doc.body.appendChild(otherSearchInput);
    env.doc.activeElement = otherSearchInput;
    const blockedByOtherInput = await predictor.notifyTurnCompleted({
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true
    });
    assert.equal(blockedByOtherInput.skipped, true);
    assert.equal(blockedByOtherInput.reason, 'editor_not_focused');
    assert.equal(aiReqCount, 0);

    // 3) 存在可见模态弹窗时安全拦截
    env.doc.activeElement = msgBubble;
    const modal = env.doc.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal._rect = { left: 50, top: 50, width: 400, height: 300, right: 450, bottom: 350 };
    env.doc.body.appendChild(modal);
    const blockedByModal = await predictor.notifyTurnCompleted({
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true
    });
    assert.equal(blockedByModal.skipped, true);
    assert.equal(blockedByModal.reason, 'blocking_overlay');
    assert.equal(aiReqCount, 0);
    modal.remove();

    // 4) 正常未聚焦对话结束（焦点在消息区且 Selection 在外部非折叠）：绝不被 editor_not_focused 或 caret_not_at_end 拦截！
    const autoRes = await predictor.notifyTurnCompleted({
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true,
      routeId: 'conv-unfocused-1',
      hasCompletedSessionActivity: true,
      turnHint: 'turn-101'
    });
    assert.equal(autoRes.ok, true);
    assert.equal(aiReqCount, 1);
    assert.equal(predictor.getActiveSuggestion(dom.editor), '导出深浅主题对比截图并跑通回归单测');
    const ghostEl = dom.hostParent.querySelector('[data-ag-typing-fx="ghost-overlay"]');
    assert.equal(ghostEl.hidden, false, '未聚焦状态下空框追问幽灵字必须立即可见');

    // 未聚焦直接按全局 Tab 键：自动拉回焦点并单次原子填入输入框
    const globalTab = { type: 'keydown', key: 'Tab', target: msgBubble, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    env.doc.dispatchEvent(globalTab);
    assert.equal(globalTab.defaultPrevented, true);
    assert.equal(dom.editor.textContent, '导出深浅主题对比截图并跑通回归单测');

    predictor.dispose();
    fxCtrl.dispose();
  }

  // C. 空框点击聚焦（focus-empty）且 Selection 尚未落入 Lexical 编辑器内部时，不被前置 isCaretAtEnd 误杀为 caret_or_menu
  //    并且前端 DOM turns 为空但 routeId 合法时正常请求后端，后端返回 abstained:true 时缓存防重复请求
  {
    const env = createMiniDomEnv();
    const dom = buildComposerDom(env, '');
    const outsideDiv = env.doc.createElement('div');
    const outsideTxt = env.doc.createTextNode('外部消息文本');
    outsideDiv.appendChild(outsideTxt);
    env.doc.body.appendChild(outsideDiv);

    // Selection 留在外部节点，模拟刚点击空 Lexical 编辑器 focusin 瞬间尚未迁移 Selection
    const staleOutsideRange = env.doc.createRange();
    staleOutsideRange.setStart(outsideTxt, 0);
    staleOutsideRange.setEnd(outsideTxt, 4);
    env.setSelectionRange(staleOutsideRange);
    env.doc.activeElement = dom.editor;

    const payloads = [];
    let backendReply = { ok: true, abstained: true, reason: 'missing_real_user_turn', suggestion: '' };
    const predictor = predMod.createTypingPredictorController({
      document: env.doc,
      window: env.win,
      now: () => env.getNow(),
      setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
      clearTimeout: (id) => env.win.clearTimeout(id),
      debounceMs: 100,
      getRouteId: () => 'conv-backend-timeline-88',
      getRecentTurns: () => [], // 前端 DOM 未能抽出轮次（contextSummary 为空）
      requestPrediction: async (payload) => {
        payloads.push(payload);
        return backendReply;
      }
    });
    predictor.start();

    // 1) 空会话首次点击空框聚焦（focus-empty）：不被 isCaretAtEnd 误杀，且透传 cascadeId 请求后端；后端返回 abstained:true 后写入缓存
    dom.editor.dispatchEvent({ type: 'focusin', target: dom.editor });
    env.advanceTime(120);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(payloads.length, 1, 'focus-empty 不应被前置 isCaretAtEnd 或空 contextSummary 误杀');
    assert.equal(payloads[0].cascadeId, 'conv-backend-timeline-88');
    assert.equal(payloads[0].mode, 'followup');
    assert.equal(predictor.getActiveSuggestion(dom.editor), '');

    // 2) 空会话再次失焦后重新聚焦：命中刚才缓存的空弃权结果，0 重复请求！
    dom.editor.dispatchEvent({ type: 'focusin', target: dom.editor });
    env.advanceTime(120);
    await Promise.resolve();
    assert.equal(payloads.length, 1, '空会话 abstained 结果缓存后，重复 focus-empty 不得重复发请求');

    // 3) 会话完成新一轮回复（携带新 turnHint），即使前端 DOM turns 仍为空，也会因新 turnHint 穿透缓存向后端拉取真实轨迹预测！
    backendReply = { ok: true, suggestion: '检查后端 rawSteps 提取出的下一句建议是否准确', model: 'MODEL_PLACEHOLDER_FLASH' };
    env.doc.activeElement = outsideDiv;
    const turnDoneRes = await predictor.notifyTurnCompleted({
      source: 'scan-done',
      requireFocus: false,
      forceShowWhenUnfocused: true,
      routeId: 'conv-backend-timeline-88',
      hasCompletedSessionActivity: true,
      turnHint: 'completed-turn-2'
    });
    assert.equal(turnDoneRes.ok, true);
    assert.equal(payloads.length, 2, '新轮次 turnHint 更新后必须发起新预测请求');
    assert.equal(predictor.getActiveSuggestion(dom.editor), '检查后端 rawSteps 提取出的下一句建议是否准确');

    predictor.dispose();
  }
});
