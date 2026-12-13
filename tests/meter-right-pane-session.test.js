'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const mod = require('../src/renderer/right-pane-session.js');

/**
 * 零依赖轻量 DOM 仿真，覆盖属性、类名、事件冒泡、closest、querySelector/All 与 Fragment。
 */
function createMiniDom() {
  class MiniClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _load(str) { this._set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
    add(...xs) { xs.forEach(x => x && this._set.add(x)); }
    remove(...xs) { xs.forEach(x => this._set.delete(x)); }
    contains(x) { return this._set.has(x); }
    toggle(x, f) { const on = f === undefined ? !this._set.has(x) : Boolean(f); if (on) this._set.add(x); else this._set.delete(x); return on; }
    toString() { return Array.from(this._set).join(' '); }
  }

  function matchSingleSelector(el, sel) {
    sel = sel.trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    let matchedAny = false;
    while ((m = attrRe.exec(sel)) !== null) {
      matchedAny = true;
      const k = m[1].trim();
      const v = m[2];
      if (!el._attrs.has(k)) return false;
      if (v !== undefined && el._attrs.get(k) !== v) return false;
    }
    const tagPart = sel.replace(/\[[^\]]+\]/g, '').trim();
    if (tagPart && tagPart.startsWith('.')) {
      matchedAny = true;
      if (!el.classList.contains(tagPart.slice(1))) return false;
    } else if (tagPart) {
      matchedAny = true;
      if (el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    }
    return matchedAny;
  }

  function matchesSelector(el, selector) {
    return String(selector).split(',').some(part => matchSingleSelector(el, part));
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this.classList = new MiniClassList(this);
      this.children = [];
      this.parentElement = null;
      this.style = { cssText: '' };
      this._listeners = new Map();
      this._text = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._load(v); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get innerHTML() { return this.textContent; }
    set innerHTML(v) { this._text = String(v ?? ''); this.children = []; }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      if (k === 'class') this.className = String(v);
      else this._attrs.set(k, String(v));
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(child) {
      if (child && child.isFragment) {
        const list = child.children.slice();
        child.children = [];
        for (const c of list) this.appendChild(c);
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      child.parentElement = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      if (!this._listeners.has(key)) this._listeners.set(key, new Set());
      this._listeners.get(key).add(fn);
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      this._listeners.get(key)?.delete(fn);
    }
    click() {
      const ev = {
        type: 'click',
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      // 模拟 document 捕获监听 -> 目标自身监听
      const docCaps = this.ownerDocument?._listeners?.get('click:cap');
      if (docCaps) {
        for (const fn of Array.from(docCaps)) {
          fn(ev);
          if (ev.propagationStopped) return;
        }
      }
      const ownBub = this._listeners.get('click:bub');
      if (ownBub) {
        for (const fn of Array.from(ownBub)) {
          fn(ev);
          if (ev.propagationStopped) return;
        }
      }
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (matchesSelector(cur, sel)) return cur;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getClientRects() { return this.hidden ? [] : [{ width: 100, height: 24 }]; }
  }

  const doc = {
    _listeners: new Map(),
    createElement(tag) { return new MiniElement(tag, doc); },
    createDocumentFragment() {
      return {
        isFragment: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      if (!this._listeners.has(key)) this._listeners.set(key, new Set());
      this._listeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      this._listeners.get(key)?.delete(fn);
    },
    querySelectorAll(sel) { return doc.root.querySelectorAll(sel); },
    querySelector(sel) { return doc.root.querySelector(sel); },
    getElementById(id) { return doc.root.querySelector(`#${id}`); }
  };
  doc.root = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.root.appendChild(doc.head);
  doc.root.appendChild(doc.body);
  return doc;
}

test('相邻轮次计算：仅同会话、同模型、同窗口、同口径可比，支持精简负增长，跨条件全部明确返回原因', () => {
  const mk = (overrides = {}) => mod.normalizeSessionTurnRecord({
    callId: 'c1',
    cascadeId: 'sess-A',
    stepIndex: 1,
    timestamp: 1733300000000,
    model: 'Gemini 3.1 Pro',
    inputTokens: 10000,
    cacheReadTokens: 20000,
    hasInputCacheFields: true,
    windowTokens: 512000,
    ...overrides
  });

  const t1 = mk({ callId: 'c1', stepIndex: 1, inputTokens: 10000, cacheReadTokens: 20000 });
  const t2 = mk({ callId: 'c2', stepIndex: 2, inputTokens: 12000, cacheReadTokens: 30000 });
  const t3 = mk({ callId: 'c3', stepIndex: 3, inputTokens: 8000, cacheReadTokens: 10000 });
  const t4 = mk({ callId: 'c4', stepIndex: 4, inputTokens: 8000, cacheReadTokens: 10000 });

  // 首轮
  const cmpFirst = mod.compareAdjacentTurnRecords(null, t1);
  assert.equal(cmpFirst.comparable, false);
  assert.equal(cmpFirst.reasonCode, 'first_turn');

  // 正增长：30000 -> 42000 = +12000
  const cmpUp = mod.compareAdjacentTurnRecords(t1, t2);
  assert.equal(cmpUp.comparable, true);
  assert.equal(cmpUp.delta, 12000);
  assert.equal(cmpUp.direction, 'up');
  assert.equal(cmpUp.isCompactionDrop, false);
  assert.equal(cmpUp.basis, 'reported');

  // 精简/压缩负增长：42000 -> 18000 = -24000
  const cmpDown = mod.compareAdjacentTurnRecords(t2, t3);
  assert.equal(cmpDown.comparable, true);
  assert.equal(cmpDown.delta, -24000);
  assert.equal(cmpDown.direction, 'down');
  assert.equal(cmpDown.isCompactionDrop, true);

  // 无变化
  const cmpFlat = mod.compareAdjacentTurnRecords(t3, t4);
  assert.equal(cmpFlat.comparable, true);
  assert.equal(cmpFlat.delta, 0);
  assert.equal(cmpFlat.direction, 'flat');

  // 跨会话不可比
  const otherSess = mk({ callId: 'c5', cascadeId: 'sess-B', stepIndex: 5, inputTokens: 20000, cacheReadTokens: 10000 });
  const cmpSess = mod.compareAdjacentTurnRecords(t1, otherSess);
  assert.equal(cmpSess.comparable, false);
  assert.equal(cmpSess.reasonCode, 'session_changed');

  // 同模型不同字段来源（一条带 modelExactId + modelLabel，另一条仅带 model）必须判定为同模型可比
  const sameModelWithExactId = mk({
    callId: 'c6-same',
    stepIndex: 5,
    modelExactId: 'MODEL_PLACEHOLDER_M26',
    modelLabel: 'Claude Opus 5.5',
    model: 'MODEL_PLACEHOLDER_M26',
    inputTokens: 12000,
    cacheReadTokens: 20000
  });
  const sameModelByName = mk({
    callId: 'c6-same-2',
    stepIndex: 6,
    model: 'Claude Opus 5.5 · Medium',
    inputTokens: 14000,
    cacheReadTokens: 20000
  });
  const cmpSameModel = mod.compareAdjacentTurnRecords(sameModelWithExactId, sameModelByName);
  assert.equal(cmpSameModel.comparable, true);
  assert.equal(cmpSameModel.delta, 2000);

  // 切模型不可比
  const otherModel = mk({ callId: 'c6', stepIndex: 6, model: 'Claude Sonnet 4.6', inputTokens: 15000, cacheReadTokens: 20000 });
  const cmpModel = mod.compareAdjacentTurnRecords(t1, otherModel);
  assert.equal(cmpModel.comparable, false);
  assert.equal(cmpModel.reasonCode, 'model_switched');

  // 窗口上限变化不可比
  const otherWin = mk({ callId: 'c7', stepIndex: 7, windowTokens: 1000000, inputTokens: 15000, cacheReadTokens: 20000 });
  const cmpWin = mod.compareAdjacentTurnRecords(t1, otherWin);
  assert.equal(cmpWin.comparable, false);
  assert.equal(cmpWin.reasonCode, 'window_changed');

  // 宿主报告值 vs 估算值 口径不一致不可比
  const estRec = mod.normalizeSessionTurnRecord({
    callId: 'c8',
    cascadeId: 'sess-A',
    stepIndex: 8,
    model: 'Gemini 3.1 Pro',
    windowTokens: 512000,
    estimatedContextTokens: 45000,
    isEstimated: true
  });
  assert.equal(estRec.basis, 'estimated');
  const cmpSrc = mod.compareAdjacentTurnRecords(t1, estRec);
  assert.equal(cmpSrc.comparable, false);
  assert.equal(cmpSrc.reasonCode, 'source_mismatch');

  // 缺少数值样本不可比
  const missingRec = mod.normalizeSessionTurnRecord({
    callId: 'c9',
    cascadeId: 'sess-A',
    stepIndex: 9,
    model: 'Gemini 3.1 Pro',
    windowTokens: 512000
  });
  const cmpMissing = mod.compareAdjacentTurnRecords(t1, missingRec);
  assert.equal(cmpMissing.comparable, false);
  assert.equal(cmpMissing.reasonCode, 'missing_tokens');
});

test('右栏首屏聚合与 A->B->A 会话切换隔离：缓存读取独立展示、宿主报告值与估算值明确区分、同快照跳过重绘', () => {
  const doc = createMiniDom();
  const mount = doc.createElement('div');
  mount.id = 'mount';
  doc.body.appendChild(mount);

  const detailA = mod.computeRightPaneSessionDetail({
    sessionId: '18f741c6-2651-4b42-96a7-1e84b91f6f25',
    sessionTitle: '会话甲',
    latest: { model: 'Gemini 3.1 Pro', actual: 132700, serviceLimit: 512000 },
    calls: [
      {
        callId: 'a-1',
        cascadeId: '18f741c6-2651-4b42-96a7-1e84b91f6f25',
        stepIndex: 10,
        timestamp: 1733300010000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 20000,
        cacheReadTokens: 100000,
        hasInputCacheFields: true,
        windowTokens: 512000
      },
      {
        callId: 'a-sub',
        cascadeId: '18f741c6-2651-4b42-96a7-1e84b91f6f25',
        stepIndex: 11,
        agentRole: 'subagent',
        model: 'Gemini 3.1 Pro',
        inputTokens: 5000,
        cacheReadTokens: 0,
        hasInputCacheFields: true
      },
      {
        callId: 'a-2',
        cascadeId: '18f741c6-2651-4b42-96a7-1e84b91f6f25',
        stepIndex: 12,
        timestamp: 1733300020000,
        model: 'Gemini 3.1 Pro',
        inputTokens: 22700,
        cacheReadTokens: 110000,
        hasInputCacheFields: true,
        windowTokens: 512000
      },
      {
        callId: 'foreign-1',
        cascadeId: '506a34a6-f3c1-4f5b-ba71-acfbabe586e2',
        stepIndex: 99,
        model: 'Gemini 3.1 Pro',
        inputTokens: 99999,
        cacheReadTokens: 0,
        hasInputCacheFields: true
      }
    ]
  });

  assert.equal(detailA.usedTokens, 132700);
  assert.equal(detailA.usedSource, 'reported');
  assert.equal(detailA.limitTokens, 512000);
  assert.equal(detailA.remainingTokens, 379300);
  assert.equal(detailA.cacheReadTokens, 110000);
  assert.equal(detailA.cacheReadSource, 'reported');
  assert.equal(detailA.latestComparison.comparable, true);
  assert.equal(detailA.latestComparison.delta, 12700);
  assert.equal(detailA.totalTurns, 2);

  const r1 = mod.renderRightPaneSessionCard(mount, detailA, { document: doc, lang: 'zh-CN' });
  assert.equal(r1.rendered, true);
  assert.match(mount.querySelector('[data-testid="ag-rp-session-id"]').textContent, /会话甲/);
  assert.match(mount.querySelector('[data-ag-rp-source="reported"]').textContent, /宿主报告值/);
  assert.match(mount.querySelector('[data-ag-rp-metric="cache-read"]').textContent, /110K/);
  assert.match(mount.querySelector('[data-testid="ag-rp-latest-delta"]').textContent, /\+12\.7K/);

  const r1Dup = mod.renderRightPaneSessionCard(mount, detailA, { document: doc, lang: 'zh-CN' });
  assert.equal(r1Dup.skipped, true);

  const detailB = mod.computeRightPaneSessionDetail({
    sessionId: '506a34a6-f3c1-4f5b-ba71-acfbabe586e2',
    sessionTitle: '会话乙',
    latest: { model: 'Claude Sonnet 4.6', estimate: 48000, budget: 200000 },
    calls: []
  });
  assert.equal(detailB.usedSource, 'estimated');
  assert.equal(detailB.cacheReadTokens, null);
  const rB = mod.renderRightPaneSessionCard(mount, detailB, { document: doc, lang: 'zh-CN' });
  assert.equal(rB.rendered, true);
  assert.match(mount.querySelector('[data-testid="ag-rp-session-id"]').textContent, /会话乙/);
  assert.match(mount.querySelector('[data-ag-rp-source="estimated"]').textContent, /估算值/);
  assert.equal(mount.querySelector('[data-testid="ag-rp-jump-latest"]').getAttribute('data-linkable'), 'false');

  const rBackA = mod.renderRightPaneSessionCard(mount, detailA, { document: doc, lang: 'zh-CN' });
  assert.equal(rBackA.rendered, true);
  assert.match(mount.querySelector('[data-testid="ag-rp-session-id"]').textContent, /会话甲/);
  assert.match(mount.querySelector('[data-testid="ag-rp-latest-delta"]').textContent, /\+12\.7K/);
});

test('原生消息可靠跳转：通过 React Fiber 与展开旧消息定位并高亮，不可定位时诚实提示不乱跳', async () => {
  const doc = createMiniDom();
  const view = doc.createElement('div');
  view.setAttribute('data-testid', 'conversation-view');
  view.setAttribute('data-cascade-id', 'sess-A');
  doc.body.appendChild(view);

  const olderBtn = doc.createElement('button');
  olderBtn.setAttribute('data-testid', 'load-older-messages-button');
  view.appendChild(olderBtn);

  const turnWrap = doc.createElement('div');
  const resp95 = doc.createElement('div');
  resp95.setAttribute('data-testid', 'agent-response');
  resp95.id = 'resp-95';
  const tb95 = doc.createElement('div');
  tb95.setAttribute('data-testid', 'cascade-system-message-toolbar');
  tb95.id = 'tb-95';
  turnWrap.appendChild(resp95);
  turnWrap.appendChild(tb95);
  view.appendChild(turnWrap);

  let scrolledTarget = null;
  resp95.scrollIntoView = function () { scrolledTarget = this.id; };
  tb95.__reactFiber$test = {
    memoizedProps: {},
    return: {
      memoizedProps: {
        conversationId: 'sess-A',
        steps: [
          { metadata: { sourceTrajectoryStepInfo: { stepIndex: 91 } } },
          { metadata: { sourceTrajectoryStepInfo: { stepIndex: 95 } } }
        ]
      }
    }
  };

  olderBtn.addEventListener('click', () => {
    const olderResp = doc.createElement('div');
    olderResp.setAttribute('data-testid', 'agent-response');
    olderResp.id = 'resp-40';
    olderResp.scrollIntoView = function () { scrolledTarget = this.id; };
    olderResp.__reactFiber$test = {
      memoizedProps: { stepIndex: 40, conversationId: 'sess-A' }
    };
    view.insertBefore(olderResp, turnWrap);
  });

  const hit95 = await mod.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-A', stepIndex: 95 },
    { document: doc, activeSessionId: 'sess-A', highlightDurationMs: 1200 }
  );
  assert.equal(hit95.ok, true);
  assert.equal(hit95.element.id, 'resp-95');
  assert.equal(scrolledTarget, 'resp-95');
  assert.equal(resp95.classList.contains('ag-rp-native-msg-flash'), true);

  const hit40 = await mod.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-A', stepIndex: 40 },
    { document: doc, activeSessionId: 'sess-A', loadOlderWaitMs: 10, highlightDurationMs: 1200 }
  );
  assert.equal(hit40.ok, true);
  assert.equal(hit40.element.id, 'resp-40');
  assert.equal(hit40.loadOlderAttempts, 1);
  assert.equal(scrolledTarget, 'resp-40');

  const missStep = await mod.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-A', stepIndex: null },
    { document: doc, activeSessionId: 'sess-A' }
  );
  assert.equal(missStep.ok, false);
  assert.equal(missStep.reasonCode, 'missing_step_index');

  const mismatchSess = await mod.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-B', stepIndex: 95 },
    { document: doc, activeSessionId: 'sess-A' }
  );
  assert.equal(mismatchSess.ok, false);
  assert.equal(mismatchSess.reasonCode, 'session_mismatch');

  const notFound = await mod.locateAndJumpToNativeMessage(
    { cascadeId: 'sess-A', stepIndex: 777 },
    { document: doc, activeSessionId: 'sess-A', maxLoadOlderAttempts: 1, loadOlderWaitMs: 10 }
  );
  assert.equal(notFound.ok, false);
  assert.equal(notFound.reasonCode, 'message_not_in_dom');

  mod.clearNativeMessageHighlight();
});

test('客户端内置上下文浮层桥接：点击 context-usage-indicator 注入入口，点击打开右栏并支持关闭与销毁清理', async () => {
  const doc = createMiniDom();
  const trigger = doc.createElement('button');
  trigger.setAttribute('data-testid', 'context-usage-indicator');
  trigger.setAttribute('aria-expanded', 'false');
  doc.body.appendChild(trigger);

  let openedCount = 0;
  trigger.addEventListener('click', () => {
    const isOpen = trigger.getAttribute('aria-expanded') === 'true';
    if (isOpen) {
      trigger.setAttribute('aria-expanded', 'false');
      doc.querySelector('[data-testid="context-usage-panel"]')?.remove();
    } else {
      trigger.setAttribute('aria-expanded', 'true');
      const panel = doc.createElement('div');
      panel.setAttribute('data-testid', 'context-usage-panel');
      doc.body.appendChild(panel);
    }
  });

  const bridge = mod.createNativeContextPopoverBridge({
    document: doc,
    enabled: true,
    lang: 'zh-CN',
    onOpenRightPane: () => { openedCount++; }
  });

  trigger.click();
  await new Promise(r => setTimeout(r, 60));

  const entryBtn = doc.querySelector('[data-testid="ag-context-meter-native-popover-entry"]');
  assert.ok(entryBtn, '应在原生 context-usage-panel 内注入入口按钮');
  entryBtn.click();
  assert.equal(openedCount, 1);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', '打开右栏时应收起原浮层');

  bridge.setEnabled(false);
  trigger.click();
  await new Promise(r => setTimeout(r, 60));
  assert.equal(doc.querySelector('[data-testid="ag-context-meter-native-popover-entry"]'), null);

  bridge.dispose();
});

test('三语词典红线校验：零中英文括号且无夸大禁用词', () => {
  const forbidden = /(绝不|严禁|彻底|精准|完美|强力|一键搞定|零延迟|零重构)/;
  for (const [lang, dict] of Object.entries(mod.RIGHT_PANE_SESSION_I18N)) {
    for (const [k, v] of Object.entries(dict)) {
      assert.equal(typeof v, 'string', `${lang}.${k} 必须为字符串`);
      assert.ok(!/[()（）]/.test(v), `${lang}.${k} 不得包含括号: ${v}`);
      assert.ok(!forbidden.test(v), `${lang}.${k} 不得包含禁用夸张词: ${v}`);
    }
  }
});
