'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const workStepsMod = require('../src/renderer/work-steps-translator');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function create2431DomHarness(initialHref = 'https://antigravity.local/c/56324310-1111-4111-8111-222222222222') {
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();

  function splitSelectors(sel) {
    const out = [];
    let cur = '';
    let depth = 0;
    const raw = String(sel || '');
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '[' || ch === '(') depth++;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function matchSimpleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const s = String(rawSel || '').trim();
    if (!s) return false;
    if (s === '*') return true;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.className.split(/\s+/).filter(Boolean).includes(s.slice(1));
    const attrRe = /^([a-zA-Z0-9_-]+)?\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s+i)?)?\]$/;
    const am = s.match(attrRe);
    if (am) {
      if (am[1] && el.tagName !== am[1].toUpperCase()) return false;
      const attrName = am[2].trim();
      const op = am[3];
      const expected = am[4] || '';
      const actual = el.getAttribute(attrName);
      if (!op) return actual !== null;
      if (actual === null) return false;
      const caseInsensitive = /\s+i\]$/.test(s);
      const lhs = caseInsensitive ? actual.toLowerCase() : actual;
      const rhs = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=') return lhs === rhs;
      if (op === '*=') return lhs.includes(rhs);
      if (op === '^=') return lhs.startsWith(rhs);
      if (op === '$=') return lhs.endsWith(rhs);
      return false;
    }
    return el.tagName === s.toUpperCase();
  }

  class MockNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = String(nodeValue ?? '');
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this._attrs = new Map();
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
      this.ownerDocument = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get childElementCount() {
      return this.children.length;
    }

    get attributes() {
      const arr = [];
      for (const [name, value] of this._attrs.entries()) {
        arr.push({ name, value });
      }
      return arr;
    }

    get firstElementChild() {
      return this.children[0] || null;
    }

    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length
        ? this.parentElement.children[idx + 1]
        : null;
    }

    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      let acc = '';
      for (let i = 0; i < this.childNodes.length; i++) {
        acc += this.childNodes[i].textContent;
      }
      return acc;
    }

    set textContent(v) {
      if (this.nodeType === 3) {
        this.nodeValue = String(v ?? '');
        return;
      }
      for (const ch of this.childNodes) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.childNodes = [];
      this.children = [];
      const str = String(v ?? '');
      if (str) {
        this.appendChild(doc.createTextNode(str));
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }

    hasAttribute(k) {
      return this._attrs.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      if (key === 'contenteditable') this.isContentEditable = false;
    }

    appendChild(child) {
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.ownerDocument = this.ownerDocument;
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    matches(sel) {
      return splitSelectors(sel).some((part) => matchSimpleSelector(this, part));
    }

    closest(sel) {
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelector(sel) {
      const parts = splitSelectors(sel);
      const stack = [];
      for (let i = this.children.length - 1; i >= 0; i--) {
        stack.push(this.children[i]);
      }
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || cur.nodeType !== 1) continue;
        if (parts.some((p) => matchSimpleSelector(cur, p))) return cur;
        for (let i = cur.children.length - 1; i >= 0; i--) {
          stack.push(cur.children[i]);
        }
      }
      return null;
    }
  }

  const htmlEl = new MockNode(1, 'HTML');
  const body = new MockNode(1, 'BODY');
  htmlEl.appendChild(body);

  const doc = {
    body,
    documentElement: htmlEl,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      const el = new MockNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new MockNode(3, null, txt);
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow = 0xFFFFFFFF, filter = null) {
      const stack = [];
      const rootKids = root && root.childNodes ? root.childNodes : [];
      for (let i = rootKids.length - 1; i >= 0; i--) {
        stack.push(rootKids[i]);
      }
      const invokeFilter = (node) => {
        if (!filter) return 1;
        if (typeof filter === 'function') return filter(node);
        if (typeof filter.acceptNode === 'function') return filter.acceptNode(node);
        return 1;
      };
      return {
        nextNode() {
          while (stack.length > 0) {
            const cur = stack.pop();
            if (!cur) continue;
            const bit = 1 << (cur.nodeType - 1);
            let verdict = 3;
            if ((whatToShow & bit) !== 0) {
              verdict = invokeFilter(cur);
            }
            if (verdict === 2) continue;
            const kids = cur.childNodes || [];
            for (let i = kids.length - 1; i >= 0; i--) {
              stack.push(kids[i]);
            }
            if (verdict === 1) return cur;
          }
          return null;
        }
      };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  htmlEl.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    location: { href: initialHref },
    __AGY_I18N_STATE__: { enabled: true },
    screenX: 100,
    screenY: 100,
    outerWidth: 1440,
    outerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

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

  function emitMutations(records) {
    for (const obs of observers) {
      if (obs.active) obs.cb(records);
    }
  }

  return { doc, htmlEl, body, win, MockMutationObserver, emitMutations };
}

function build2431TriggerButton(doc, labelText, opts = {}) {
  const btn = doc.createElement('button');
  btn.setAttribute('data-testid', opts.testId || 'thinking-collapsible-trigger');
  if (opts.ariaExpanded !== undefined) {
    btn.setAttribute('aria-expanded', String(opts.ariaExpanded));
  }
  if (opts.dataActive !== undefined) {
    btn.setAttribute('data-active', String(opts.dataActive));
  }
  const mutedSpan = doc.createElement('span');
  mutedSpan.setAttribute('class', 'text-muted-foreground');
  const shimmerMask = doc.createElement('span');
  shimmerMask.setAttribute('class', opts.shimmerClass || 'shimmer-text-mask');
  const shimmerTrack = doc.createElement('span');
  shimmerTrack.setAttribute('class', 'shimmer-text-track');
  const textNode = doc.createTextNode(labelText);
  shimmerTrack.appendChild(textNode);
  shimmerMask.appendChild(shimmerTrack);
  mutedSpan.appendChild(shimmerMask);
  btn.appendChild(mutedSpan);
  const svg = doc.createElement('svg');
  btn.appendChild(svg);
  return { btn, shimmerMask, shimmerTrack, textNode };
}

test('Issue #563 (2.43.1-1): 真机 thinking-collapsible-trigger + overflow-y-auto > div > thinking-collapsible-content 历史展开零等待翻译，且同级 planner-response-text 100% 零误译', async () => {
  const h = create2431DomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const turnCol = h.doc.createElement('div');
    turnCol.setAttribute('class', 'flex flex-col gap-0.5');

    const relativeWrap = h.doc.createElement('div');
    relativeWrap.setAttribute('class', 'relative');
    const trigger1 = build2431TriggerButton(h.doc, 'Thought for 11s', { ariaExpanded: 'false' });
    relativeWrap.appendChild(trigger1.btn);
    turnCol.appendChild(relativeWrap);

    const plannerResp = h.doc.createElement('div');
    plannerResp.setAttribute('data-testid', 'planner-response-text');
    plannerResp.setAttribute('class', 'px-2 py-1');
    const respContents = h.doc.createElement('div');
    respContents.setAttribute('class', 'contents');
    const respBase = h.doc.createElement('div');
    respBase.setAttribute('class', 'text-base leading-relaxed');
    const respP1 = h.doc.createElement('p');
    const originalPlannerSentence1 = 'Here is the official answer explaining our architecture clearly.';
    respP1.appendChild(h.doc.createTextNode(originalPlannerSentence1));
    const respP2 = h.doc.createElement('p');
    const originalPlannerSentence2 = 'Read configuration files carefully before deploying production services.';
    respP2.appendChild(h.doc.createTextNode(originalPlannerSentence2));
    respBase.appendChild(respP1);
    respBase.appendChild(respP2);
    respContents.appendChild(respBase);
    plannerResp.appendChild(respContents);
    turnCol.appendChild(plannerResp);

    const assistantResp = h.doc.createElement('div');
    assistantResp.setAttribute('data-testid', 'assistant-response-text');
    const assistantP = h.doc.createElement('p');
    const originalAssistantSentence = 'Official assistant response text must remain strictly untouched.';
    assistantP.appendChild(h.doc.createTextNode(originalAssistantSentence));
    assistantResp.appendChild(assistantP);
    turnCol.appendChild(assistantResp);

    const modelResp = h.doc.createElement('div');
    modelResp.setAttribute('data-testid', 'model-response-text');
    const modelP = h.doc.createElement('p');
    const originalModelSentence = 'Official model response text must never be sent to translator.';
    modelP.appendChild(h.doc.createTextNode(originalModelSentence));
    modelResp.appendChild(modelP);
    turnCol.appendChild(modelResp);

    h.body.appendChild(turnCol);

    const requestedTexts = [];
    const dict = {
      'Directive dictates halting interference with host styling layers immediately.': '指令要求立即停止对宿主样式层的干扰。',
      'Inspecting sibling trigger hierarchy inside relative container.': '正在检查相对定位容器内的兄弟触发器层级。'
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      thoughtStreamQuietMs: 1200,
      translateBatch: async ({ texts }) => {
        requestedTexts.push(...texts);
        const translations = {};
        for (const t of texts) {
          translations[t] = dict[t] || `译:${t}`;
        }
        return { ok: true, translations };
      }
    });
    ctrl.start();
    await sleep(30);

    assert.equal(trigger1.textNode.nodeValue, '已思考 11 秒');
    assert.equal(respP1.textContent, originalPlannerSentence1);
    assert.equal(respP2.textContent, originalPlannerSentence2);
    assert.equal(assistantP.textContent, originalAssistantSentence);
    assert.equal(modelP.textContent, originalModelSentence);
    assert.equal(requestedTexts.length, 0);

    const expandStart = Date.now();
    trigger1.btn.setAttribute('aria-expanded', 'true');
    const overflowDiv = h.doc.createElement('div');
    overflowDiv.setAttribute('class', 'overflow-y-auto max-h-80');
    const innerWrap = h.doc.createElement('div');
    const collapsibleContent = h.doc.createElement('div');
    collapsibleContent.setAttribute('data-testid', 'thinking-collapsible-content');
    const contentsWrap = h.doc.createElement('div');
    contentsWrap.setAttribute('class', 'contents');
    const textBase = h.doc.createElement('div');
    textBase.setAttribute('class', 'text-base text-muted-foreground');
    const thoughtP1 = h.doc.createElement('p');
    thoughtP1.appendChild(h.doc.createTextNode('Directive dictates halting interference with host styling layers immediately.'));
    const thoughtP2 = h.doc.createElement('p');
    thoughtP2.appendChild(h.doc.createTextNode('Inspecting sibling trigger hierarchy inside relative container.'));
    textBase.appendChild(thoughtP1);
    textBase.appendChild(thoughtP2);
    contentsWrap.appendChild(textBase);
    collapsibleContent.appendChild(contentsWrap);
    innerWrap.appendChild(collapsibleContent);
    overflowDiv.appendChild(innerWrap);
    relativeWrap.appendChild(overflowDiv);

    h.emitMutations([
      { type: 'attributes', target: trigger1.btn, attributeName: 'aria-expanded' },
      { type: 'childList', target: relativeWrap, addedNodes: [overflowDiv] }
    ]);

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(80);
    const elapsedMs = Date.now() - expandStart;

    assert.ok(elapsedMs < 350, `历史已完成思考展开应零静默等待立即翻译，实际耗时=${elapsedMs}ms`);
    assert.equal(thoughtP1.textContent, '指令要求立即停止对宿主样式层的干扰。');
    assert.equal(thoughtP2.textContent, '正在检查相对定位容器内的兄弟触发器层级。');

    assert.equal(respP1.textContent, originalPlannerSentence1);
    assert.equal(respP2.textContent, originalPlannerSentence2);
    assert.equal(assistantP.textContent, originalAssistantSentence);
    assert.equal(modelP.textContent, originalModelSentence);
    assert.equal(requestedTexts.includes(originalPlannerSentence1), false);
    assert.equal(requestedTexts.includes(originalPlannerSentence2), false);
    assert.equal(requestedTexts.includes(originalAssistantSentence), false);
    assert.equal(requestedTexts.includes(originalModelSentence), false);

    ctrl.setEnabled(false);
    assert.equal(trigger1.textNode.nodeValue, 'Thought for 11s');
    assert.equal(thoughtP1.textContent, 'Directive dictates halting interference with host styling layers immediately.');
    assert.equal(thoughtP2.textContent, 'Inspecting sibling trigger hierarchy inside relative container.');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('Issue #563 (2.43.1-2): 无 thinking-collapsible-content 的兄弟 .markdown-body 与单层薄包装兄弟识别，且展开/收起思考卡旁边的同级无 testId 正式回答 .markdown-body 100% 零误译', async () => {
  const h = create2431DomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const messageList = h.doc.createElement('div');
    messageList.setAttribute('data-testid', 'message-list');

    const turn1 = h.doc.createElement('div');
    turn1.setAttribute('class', 'flex flex-col gap-0.5');
    const rel1 = h.doc.createElement('div');
    rel1.setAttribute('class', 'relative');
    const trig1 = build2431TriggerButton(h.doc, 'Thought for 8s', { ariaExpanded: 'true' });
    const overflow1 = h.doc.createElement('div');
    overflow1.setAttribute('class', 'overflow-y-auto');
    const inner1 = h.doc.createElement('div');
    const thoughtMd1 = h.doc.createElement('div');
    thoughtMd1.setAttribute('class', 'markdown-body');
    const thoughtP1 = h.doc.createElement('p');
    thoughtP1.appendChild(h.doc.createTextNode('Analyzing direct sibling markdown body without collapsible content testid.'));
    thoughtMd1.appendChild(thoughtP1);
    inner1.appendChild(thoughtMd1);
    overflow1.appendChild(inner1);
    rel1.appendChild(trig1.btn);
    rel1.appendChild(overflow1);
    turn1.appendChild(rel1);

    const siblingOfficialWrap1 = h.doc.createElement('div');
    siblingOfficialWrap1.setAttribute('class', 'px-2 py-1');
    const siblingOfficialMd1 = h.doc.createElement('div');
    siblingOfficialMd1.setAttribute('class', 'markdown-body');
    const siblingOfficialP1 = h.doc.createElement('p');
    const officialUntaggedText1 = 'Official response markdown body without testid next to expanded card.';
    siblingOfficialP1.appendChild(h.doc.createTextNode(officialUntaggedText1));
    siblingOfficialMd1.appendChild(siblingOfficialP1);
    siblingOfficialWrap1.appendChild(siblingOfficialMd1);
    turn1.appendChild(siblingOfficialWrap1);
    messageList.appendChild(turn1);

    const turn2 = h.doc.createElement('div');
    turn2.setAttribute('class', 'flex flex-col gap-0.5');
    const thinTriggerBox = h.doc.createElement('div');
    thinTriggerBox.setAttribute('class', 'header-only-thin-box');
    const trig2 = build2431TriggerButton(h.doc, 'Thought for 5s', { ariaExpanded: 'true' });
    thinTriggerBox.appendChild(trig2.btn);
    const thinSiblingThoughtMd = h.doc.createElement('div');
    thinSiblingThoughtMd.setAttribute('class', 'markdown-body');
    const thinSiblingThoughtP = h.doc.createElement('p');
    thinSiblingThoughtP.appendChild(h.doc.createTextNode('Evaluating thin single button wrapper followed by thought markdown summary.'));
    thinSiblingThoughtMd.appendChild(thinSiblingThoughtP);
    const trailingOfficialMd2 = h.doc.createElement('div');
    trailingOfficialMd2.setAttribute('class', 'markdown-body');
    const trailingOfficialP2 = h.doc.createElement('p');
    const officialUntaggedText2 = 'Official trailing markdown sibling after thought body in same parent.';
    trailingOfficialP2.appendChild(h.doc.createTextNode(officialUntaggedText2));
    trailingOfficialMd2.appendChild(trailingOfficialP2);
    turn2.appendChild(thinTriggerBox);
    turn2.appendChild(thinSiblingThoughtMd);
    turn2.appendChild(trailingOfficialMd2);
    messageList.appendChild(turn2);

    const turn3 = h.doc.createElement('div');
    turn3.setAttribute('class', 'flex flex-col gap-0.5');
    const collapsedRel3 = h.doc.createElement('div');
    collapsedRel3.setAttribute('class', 'relative');
    const trig3 = build2431TriggerButton(h.doc, 'Thought for 3s', { ariaExpanded: 'false' });
    collapsedRel3.appendChild(trig3.btn);
    const siblingOfficialWrap3 = h.doc.createElement('div');
    siblingOfficialWrap3.setAttribute('class', 'px-2 py-1');
    const siblingOfficialMd3 = h.doc.createElement('div');
    siblingOfficialMd3.setAttribute('class', 'markdown-body');
    const siblingOfficialP3 = h.doc.createElement('p');
    const officialUntaggedText3 = 'Official response without testid next to collapsed single button wrapper.';
    siblingOfficialP3.appendChild(h.doc.createTextNode(officialUntaggedText3));
    siblingOfficialMd3.appendChild(siblingOfficialP3);
    siblingOfficialWrap3.appendChild(siblingOfficialMd3);
    turn3.appendChild(collapsedRel3);
    turn3.appendChild(siblingOfficialWrap3);
    messageList.appendChild(turn3);

    h.body.appendChild(messageList);

    const requestedTexts = [];
    const dict = {
      'Analyzing direct sibling markdown body without collapsible content testid.': '正在分析不含折叠内容测试标识的直接兄弟思考摘要。',
      'Evaluating thin single button wrapper followed by thought markdown summary.': '正在评估单层纯按钮薄包装后的思考摘要内容。'
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      translateBatch: async ({ texts }) => {
        requestedTexts.push(...texts);
        const translations = {};
        for (const t of texts) {
          translations[t] = dict[t] || `译:${t}`;
        }
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(45);

    assert.equal(trig1.textNode.nodeValue, '已思考 8 秒');
    assert.equal(trig2.textNode.nodeValue, '已思考 5 秒');
    assert.equal(trig3.textNode.nodeValue, '已思考 3 秒');

    assert.equal(thoughtP1.textContent, '正在分析不含折叠内容测试标识的直接兄弟思考摘要。');
    assert.equal(thinSiblingThoughtP.textContent, '正在评估单层纯按钮薄包装后的思考摘要内容。');

    assert.equal(siblingOfficialP1.textContent, officialUntaggedText1);
    assert.equal(trailingOfficialP2.textContent, officialUntaggedText2);
    assert.equal(siblingOfficialP3.textContent, officialUntaggedText3);
    assert.equal(requestedTexts.includes(officialUntaggedText1), false);
    assert.equal(requestedTexts.includes(officialUntaggedText2), false);
    assert.equal(requestedTexts.includes(officialUntaggedText3), false);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('Issue #563 (2.43.1-3): data-active="true" 与 .animate-shimmer-text 活跃流式静默防抖及完结即时冲刷，静态 .shimmer-text-mask 绝不误判为 active', async () => {
  const h = create2431DomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const rootList = h.doc.createElement('div');
    rootList.setAttribute('data-testid', 'conversation-view');
    h.body.appendChild(rootList);

    const requestedBatches = [];
    const dict = {
      'Streaming live thought tokens gated by data-active attribute.': '受活跃属性门控的实时思考词元流式聚合。',
      'Streaming live thought tokens gated by animate-shimmer-text class.': '受流光动画类名门控的实时思考词元流式聚合。',
      'Historical static shimmer mask paragraph expands with zero delay.': '保留静态遮罩类名的历史思考段落在零延迟下展开。'
    };

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      thoughtStreamQuietMs: 2500,
      translateBatch: async ({ texts }) => {
        requestedBatches.push(texts.slice());
        const translations = {};
        for (const t of texts) {
          translations[t] = dict[t] || `译:${t}`;
        }
        return { ok: true, translations };
      }
    });
    ctrl.start();

    const cardActiveAttr = h.doc.createElement('div');
    cardActiveAttr.setAttribute('class', 'relative');
    const trigActiveAttr = build2431TriggerButton(h.doc, 'Processing...', {
      ariaExpanded: 'true',
      dataActive: 'true'
    });
    const overflowA = h.doc.createElement('div');
    overflowA.setAttribute('class', 'overflow-y-auto');
    const innerA = h.doc.createElement('div');
    const contentA = h.doc.createElement('div');
    contentA.setAttribute('data-testid', 'thinking-collapsible-content');
    const pA = h.doc.createElement('p');
    contentA.appendChild(pA);
    innerA.appendChild(contentA);
    overflowA.appendChild(innerA);
    cardActiveAttr.appendChild(trigActiveAttr.btn);
    cardActiveAttr.appendChild(overflowA);
    rootList.appendChild(cardActiveAttr);
    h.emitMutations([{ type: 'childList', target: rootList, addedNodes: [cardActiveAttr] }]);

    for (const part of ['Streaming ', 'live ', 'thought ', 'tokens ', 'gated ', 'by ', 'data-active ', 'attribute.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      pA.appendChild(sp);
      h.emitMutations([{ type: 'childList', target: pA, addedNodes: [sp] }]);
    }

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 1);
    assert.equal(requestedBatches.length, 0);

    trigActiveAttr.btn.setAttribute('data-active', 'false');
    trigActiveAttr.textNode.nodeValue = 'Thought for 6s';
    h.emitMutations([
      { type: 'attributes', target: trigActiveAttr.btn, attributeName: 'data-active' },
      { type: 'characterData', target: trigActiveAttr.textNode }
    ]);

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(30);
    assert.equal(trigActiveAttr.textNode.nodeValue, '已思考 6 秒');
    assert.equal(pA.textContent, '受活跃属性门控的实时思考词元流式聚合。');

    const cardAnimClass = h.doc.createElement('div');
    cardAnimClass.setAttribute('class', 'relative');
    const trigAnimClass = build2431TriggerButton(h.doc, 'Analyzing...', {
      ariaExpanded: 'true',
      shimmerClass: 'shimmer-text-mask animate-shimmer-text'
    });
    const overflowB = h.doc.createElement('div');
    overflowB.setAttribute('class', 'overflow-y-auto');
    const innerB = h.doc.createElement('div');
    const contentB = h.doc.createElement('div');
    contentB.setAttribute('data-testid', 'thinking-collapsible-content');
    const pB = h.doc.createElement('p');
    contentB.appendChild(pB);
    innerB.appendChild(contentB);
    overflowB.appendChild(innerB);
    cardAnimClass.appendChild(trigAnimClass.btn);
    cardAnimClass.appendChild(overflowB);
    rootList.appendChild(cardAnimClass);
    h.emitMutations([{ type: 'childList', target: rootList, addedNodes: [cardAnimClass] }]);

    for (const part of ['Streaming ', 'live ', 'thought ', 'tokens ', 'gated ', 'by ', 'animate-shimmer-text ', 'class.']) {
      const sp = h.doc.createElement('span');
      sp.appendChild(h.doc.createTextNode(part));
      pB.appendChild(sp);
      h.emitMutations([{ type: 'childList', target: pB, addedNodes: [sp] }]);
    }

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 1);
    assert.equal(pB.textContent, 'Streaming live thought tokens gated by animate-shimmer-text class.');

    trigAnimClass.shimmerMask.setAttribute('class', 'shimmer-text-mask');
    h.emitMutations([
      { type: 'attributes', target: trigAnimClass.shimmerMask, attributeName: 'class' }
    ]);

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(30);
    assert.equal(pB.textContent, '受流光动画类名门控的实时思考词元流式聚合。');

    const cardStaticMask = h.doc.createElement('div');
    cardStaticMask.setAttribute('class', 'relative');
    const trigStaticMask = build2431TriggerButton(h.doc, 'Thought for 11s', {
      ariaExpanded: 'true',
      shimmerClass: 'shimmer-text-mask'
    });
    const overflowC = h.doc.createElement('div');
    overflowC.setAttribute('class', 'overflow-y-auto');
    const contentC = h.doc.createElement('div');
    contentC.setAttribute('data-testid', 'thinking-collapsible-content');
    const pC = h.doc.createElement('p');
    pC.appendChild(h.doc.createTextNode('Historical static shimmer mask paragraph expands with zero delay.'));
    contentC.appendChild(pC);
    overflowC.appendChild(contentC);
    cardStaticMask.appendChild(trigStaticMask.btn);
    cardStaticMask.appendChild(overflowC);
    rootList.appendChild(cardStaticMask);
    h.emitMutations([{ type: 'childList', target: rootList, addedNodes: [cardStaticMask] }]);

    assert.equal(ctrl.getStats().thoughtQuietTimerCount, 0);
    await sleep(65);
    assert.equal(trigStaticMask.textNode.nodeValue, '已思考 11 秒');
    assert.equal(pC.textContent, '保留静态遮罩类名的历史思考段落在零延迟下展开。');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R37-02 (Refs #516-1): __AG_METER_LAST_TYPING_AT__ 与 data-ag-typing-burst 打字窗口 220ms 礼让、停键 100% 自动补刷与 dispose 定时器清理', async () => {
  const h = create2431DomHarness();
  const prevMO = global.MutationObserver;
  const prevTypingAt = globalThis.__AG_METER_LAST_TYPING_AT__;
  global.MutationObserver = h.MockMutationObserver;

  try {
    let fakeNow = 10_000;
    globalThis.__AG_METER_LAST_TYPING_AT__ = fakeNow;

    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      now: () => fakeNow,
      translateBatch: async ({ texts }) => {
        const translations = {};
        for (const t of texts) {
          translations[t] = `译:${t}`;
        }
        return { ok: true, translations };
      }
    });
    ctrl.start();

    const relCard = h.doc.createElement('div');
    relCard.setAttribute('class', 'relative');
    const trig = build2431TriggerButton(h.doc, 'Thought for 14s', { ariaExpanded: 'true' });
    const overflow = h.doc.createElement('div');
    overflow.setAttribute('class', 'overflow-y-auto');
    const content = h.doc.createElement('div');
    content.setAttribute('data-testid', 'thinking-collapsible-content');
    const p = h.doc.createElement('p');
    const rawSentence = 'Deferring heavy DOM mutations while user types rapidly in composer.';
    p.appendChild(h.doc.createTextNode(rawSentence));
    content.appendChild(p);
    overflow.appendChild(content);
    relCard.appendChild(trig.btn);
    relCard.appendChild(overflow);
    scope.appendChild(relCard);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [relCard] }]);

    await sleep(90);
    assert.equal(trig.textNode.nodeValue, 'Thought for 14s');
    assert.equal(p.textContent, rawSentence);

    fakeNow = 10_120;
    globalThis.__AG_METER_LAST_TYPING_AT__ = fakeNow;
    await sleep(160);
    assert.equal(trig.textNode.nodeValue, 'Thought for 14s');
    assert.equal(p.textContent, rawSentence);

    h.htmlEl.setAttribute('data-ag-typing-burst', 'true');
    fakeNow = 10_500;
    await sleep(240);
    assert.equal(trig.textNode.nodeValue, 'Thought for 14s');
    assert.equal(p.textContent, rawSentence);

    h.htmlEl.removeAttribute('data-ag-typing-burst');
    await sleep(260);
    assert.equal(trig.textNode.nodeValue, '已思考 14 秒');
    assert.equal(p.textContent, `译:${rawSentence}`);

    globalThis.__AG_METER_LAST_TYPING_AT__ = fakeNow;
    const stepRow = h.doc.createElement('div');
    const stepNode = h.doc.createTextNode('Worked for 9s');
    stepRow.appendChild(stepNode);
    scope.appendChild(stepRow);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [stepRow] }]);

    await sleep(60);
    assert.equal(stepNode.nodeValue, 'Worked for 9s');

    ctrl.dispose();
    fakeNow += 500;
    await sleep(260);
    assert.equal(stepNode.nodeValue, 'Worked for 9s');
  } finally {
    if (prevTypingAt === undefined) {
      delete globalThis.__AG_METER_LAST_TYPING_AT__;
    } else {
      globalThis.__AG_METER_LAST_TYPING_AT__ = prevTypingAt;
    }
    global.MutationObserver = prevMO;
  }
});

test('R37-02 (Refs #516-2): pruneDisconnectedTrackedRefs 超过上限时仅回收离屏节点、严禁 FIFO 误删在屏活跃节点，确保切换语言与关闭翻译 100% 可逆还原原文', async () => {
  const h = create2431DomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(scope);

    const onScreenRecords = [];
    const TOTAL_ON_SCREEN = 2150;
    for (let i = 0; i < TOTAL_ON_SCREEN; i++) {
      const row = h.doc.createElement('div');
      const raw = `Thought for ${(i % 55) + 1}s`;
      const tn = h.doc.createTextNode(raw);
      row.appendChild(tn);
      scope.appendChild(row);
      onScreenRecords.push({ row, tn, raw, index: i });
    }

    const ephemeralContainer = h.doc.createElement('div');
    const TOTAL_OFF_SCREEN = 420;
    for (let i = 0; i < TOTAL_OFF_SCREEN; i++) {
      const row = h.doc.createElement('div');
      row.appendChild(h.doc.createTextNode(`Worked for ${(i % 40) + 2}s`));
      ephemeralContainer.appendChild(row);
    }
    scope.appendChild(ephemeralContainer);

    let activeLang = 'zh-CN';
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      sliceBudgetMs: 250,
      getTargetLang: () => activeLang
    });

    ctrl.start();
    await sleep(30);

    for (let i = 0; i < TOTAL_ON_SCREEN; i++) {
      const secs = (i % 55) + 1;
      assert.equal(onScreenRecords[i].tn.nodeValue, `已思考 ${secs} 秒`);
      assert.equal(onScreenRecords[i].row.getAttribute('data-ag-ws-i18n'), '1');
    }

    scope.removeChild(ephemeralContainer);

    const extraBatch = h.doc.createElement('div');
    const extraRecords = [];
    for (let i = 0; i < 260; i++) {
      const row = h.doc.createElement('div');
      const raw = `Worked for ${(i % 30) + 1}m`;
      const tn = h.doc.createTextNode(raw);
      row.appendChild(tn);
      extraBatch.appendChild(row);
      extraRecords.push({ row, tn, raw });
    }
    scope.appendChild(extraBatch);
    ctrl.scanNow(extraBatch);

    const expectedConnectedCount = TOTAL_ON_SCREEN + extraRecords.length;
    const statsAfterPrune = ctrl.getStats();
    assert.equal(statsAfterPrune.trackedNodeCount, expectedConnectedCount);
    assert.equal(statsAfterPrune.markedElementCount, expectedConnectedCount);

    activeLang = 'zh-TW';
    ctrl.notifyLanguageChange('zh-TW');
    await sleep(30);
    assert.equal(extraRecords[0].tn.nodeValue, '已工作 1 分鐘');

    ctrl.setEnabled(false);
    for (let i = 0; i < TOTAL_ON_SCREEN; i++) {
      assert.equal(
        onScreenRecords[i].tn.nodeValue,
        onScreenRecords[i].raw,
        `在屏节点 #${i} 应 100% 还原英文原文`
      );
      assert.equal(onScreenRecords[i].row.hasAttribute('data-ag-ws-i18n'), false);
    }
    for (let i = 0; i < extraRecords.length; i++) {
      assert.equal(extraRecords[i].tn.nodeValue, extraRecords[i].raw);
      assert.equal(extraRecords[i].row.hasAttribute('data-ag-ws-i18n'), false);
    }
    assert.equal(ctrl.getStats().trackedNodeCount, 0);
    assert.equal(ctrl.getStats().markedElementCount, 0);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});
