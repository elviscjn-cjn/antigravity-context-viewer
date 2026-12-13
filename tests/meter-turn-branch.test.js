'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const turnBranch = require('../src/renderer/turn-branch');

function createMockElement(tag, doc) {
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag || 'DIV').toUpperCase(),
    ownerDocument: doc,
    parentElement: null,
    children: [],
    attrs: new Map(),
    style: {},
    hidden: false,
    disabled: false,
    className: '',
    _innerHTML: '',
    _textContent: '',
    isConnected: true,
    focused: false,
    classList: {
      add(c) {
        const parts = String(el.className || '').split(/\s+/).filter(Boolean);
        if (!parts.includes(c)) parts.push(c);
        el.className = parts.join(' ');
      },
      contains(c) {
        return String(el.className || '').split(/\s+/).includes(c);
      }
    },
    get firstElementChild() { return this.children[0] || null; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v || ''); },
    get textContent() { return this._textContent; },
    set textContent(v) {
      this._textContent = String(v || '');
      if (this._textContent === '') this.children = [];
    },
    setAttribute(k, v) { this.attrs.set(String(k), String(v)); },
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
    hasAttribute(k) { return this.attrs.has(String(k)); },
    removeAttribute(k) { this.attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement && child.parentElement !== this) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.isConnected = true;
      if (!this.children.includes(child)) this.children.push(child);
      return child;
    },
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
      this.isConnected = false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(sel) {
      const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this.id === p.slice(1)) return true;
        if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
        const mTagAttr = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])(?::not\(\[([^\]]+)\]\))?$/);
        if (mTagAttr) {
          const [, tName, aKey, aVal, notAttr] = mTagAttr;
          if (tName && this.tagName !== tName.toUpperCase()) continue;
          if (notAttr && this.hasAttribute(notAttr)) continue;
          if (aVal !== undefined) {
            if (this.getAttribute(aKey) === aVal) return true;
          } else if (this.hasAttribute(aKey)) {
            return true;
          }
        }
      }
      return false;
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
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (listeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
    },
    click() {
      const ev = { type: 'click', target: this, preventDefault() {}, stopPropagation() {} };
      this.dispatchEvent(ev);
      doc.dispatchEvent(ev);
    },
    focus() {
      this.focused = true;
      doc.activeElement = this;
    },
    getBoundingClientRect() {
      return { left: 100, top: 200, right: 128, bottom: 228, width: 28, height: 28 };
    }
  };
  return el;
}

function createMockDoc() {
  const listeners = new Map();
  const doc = {
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) { return createMockElement(tag, doc); },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (listeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
    }
  };
  doc.head = createMockElement('HEAD', doc);
  doc.body = createMockElement('BODY', doc);
  return doc;
}

function attachFiberChain(tb, { steps, isLatest, conversationId, status = 1, service, router }) {
  const routerProvider = { tag: 10, type: {}, memoizedProps: { value: router }, return: null };
  const serviceProvider = { tag: 10, type: {}, memoizedProps: { value: service }, return: routerProvider };
  const cascadeProvider = {
    tag: 10,
    type: {},
    memoizedProps: {
      value: {
        cascadeContext: {
          state: {
            agentStateProvider: {
              getState: () => ({ conversationId, status })
            }
          }
        }
      }
    },
    return: serviceProvider
  };
  const mjdFiber = {
    tag: 0,
    memoizedProps: { steps, isLatest },
    return: cascadeProvider
  };
  tb.__reactFiber$test = { tag: 5, memoizedProps: {}, return: mjdFiber };
}

test('中间历史轮次精准对齐到下一轮 userInput 前一步，且绝不发送模型消息', async () => {
  const forkCalls = [];
  const sendCalls = [];
  const navCalls = [];
  const service = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 } }, step: { case: 'userInput' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } }, step: { case: 'userInput' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } }, step: { case: 'runCommand' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } }, step: { case: 'plannerResponse' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 5 } }, step: { case: 'systemMessage' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 6 } }, step: { case: 'userInput' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 7 } }, step: { case: 'plannerResponse' } }
          ]
        }
      };
    },
    async forkConversation(req) {
      forkCalls.push(req);
      return { newCascadeId: 'forked-turn-2', newProjectId: 'proj-1', forkedAtStepIndex: req.forkAtStepIndex, warnings: [] };
    },
    async sendUserCascadeMessage(req) { sendCalls.push(req); }
  };
  const router = {
    buildRouteTree() {},
    async navigate(opts) { navCalls.push(opts); }
  };

  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  copyBtn.className = 'agy-button-icon';
  row.appendChild(copyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  attachFiberChain(tb, {
    steps: [
      { metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } }, step: { case: 'runCommand' } },
      { metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } }, step: { case: 'plannerResponse' } }
    ],
    isLatest: false,
    conversationId: 'parent-session-123',
    status: 1,
    service,
    router
  });

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    t: (k) => k
  });

  assert.equal(ctrl.syncToolbars(), 1);
  const res = await ctrl.executeBranchForToolbar(tb);
  assert.equal(res.ok, true);
  assert.equal(res.newCascadeId, 'forked-turn-2');
  assert.equal(res.selectedStepIndex, 4);
  assert.equal(res.requestedStepIndex, 5, '应包含本轮尾部 step 5 且严格排除第 3 轮 userInput(6)');
  assert.deepEqual(forkCalls, [{ sourceCascadeId: 'parent-session-123', forkAtStepIndex: 5, targetForkWorkspace: 1 }]);
  assert.equal(sendCalls.length, 0, '建立分支本身不得发送模型消息');
  assert.equal(navCalls.length, 1);
  assert.equal(navCalls[0].params.cascadeId, 'forked-turn-2');
  ctrl.dispose();
});

test('历史轮次轨迹不完整时绝不回退到 -1，未完成回复禁止分支', async () => {
  const serviceTruncated = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 0 } }, step: { case: 'userInput' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } }, step: { case: 'plannerResponse' } }
          ]
        }
      };
    }
  };
  await assert.rejects(
    turnBranch.resolveSafeForkStepIndex(serviceTruncated, {
      sourceCascadeId: 'parent-1',
      lastStepIndex: 4,
      isLatest: false
    }),
    /历史轮次边界/
  );

  // 未完成回复拦截（最新轮宿主 status === 2）
  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 8 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: 'live-session-1',
    status: 2,
    service: { forkConversation() { throw new Error('must not be called'); } },
    router: { buildRouteTree() {}, navigate() {} }
  });
  const target = turnBranch.resolveTurnTargetFromToolbar(tb);
  assert.equal(target.ok, false);
  assert.equal(target.code, 'incomplete_turn');
});

test('双击只建一个分支 + 分屏仅替换点击所在窗格 + 导航失败补偿不重复建分支', async () => {
  let forkCount = 0;
  let releaseFork = null;
  let forkStarted = null;
  const forkStartedPromise = new Promise(r => { forkStarted = r; });
  let navShouldFail = true;
  const navCalls = [];
  const service = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } }, step: { case: 'plannerResponse' } },
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } }, step: { case: 'userInput' } }
          ]
        }
      };
    },
    async forkConversation(req) {
      forkCount += 1;
      await new Promise(r => { releaseFork = r; forkStarted(); });
      return { newCascadeId: `child-${forkCount}`, newProjectId: 'p1', forkedAtStepIndex: req.forkAtStepIndex };
    }
  };
  const router = {
    buildRouteTree() {},
    async navigate(opts) {
      navCalls.push(opts);
      if (navShouldFail) throw new Error('router busy');
    }
  };

  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  doc.body.appendChild(tb);
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 2 } }, step: { case: 'plannerResponse' } }],
    isLatest: false,
    conversationId: 'pane-left-id',
    status: 1,
    service,
    router
  });

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {} },
    t: (k) => k,
    parseLayout: () => ({ panes: ['pane-left-id', 'pane-right-id'] })
  });

  // 并发双击
  const p1 = ctrl.executeBranchForToolbar(tb);
  const p2 = ctrl.executeBranchForToolbar(tb);
  const r2 = await p2;
  assert.equal(r2.ok, false);
  assert.equal(r2.busy, true);
  await Promise.race([forkStartedPromise, p1]);
  if (typeof releaseFork === 'function') releaseFork();
  const r1 = await p1;
  assert.equal(r1.ok, true, `首次分支必须成功，实得 error=${r1.error}`);
  assert.equal(forkCount, 1, '双击只允许创建 1 个分支');
  assert.equal(r1.ok, true);
  assert.equal(r1.navigated, false);
  assert.equal(navCalls[0].params.cascadeId, 'child-1+pane-right-id', '分屏下必须仅替换点击所在窗格');
  const searchAfter = navCalls[0].search({ tab: 'chat' });
  assert.equal(searchAfter.focused, 'child-1');

  // 导航失败后显示打开按钮，再次点击打开已创建会话而不是重建
  const openBtn = doc.querySelector('[data-ag-turn-branch-open-created="true"]');
  assert.ok(openBtn, '导航失败后必须提供打开已创建会话的动作按钮');
  navShouldFail = false;
  const retryRes = await ctrl.executeBranchForToolbar(tb);
  assert.equal(retryRes.ok, true);
  assert.equal(forkCount, 1, '重试打开已创建会话时不得再次调用 forkConversation');
  ctrl.dispose();
});

test('键盘打开菜单、Esc 关闭归还焦点、原生分支去重与尾部统计关闭兼容接线', () => {
  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: 'kbd-session',
    status: 1,
    service: { forkConversation: async () => ({ newCascadeId: 'x' }) },
    router: { buildRouteTree() {}, navigate() {} }
  });

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    t: (k) => k
  });

  ctrl.syncToolbars();
  const moreBtn = tb.querySelector('[data-ag-turn-more-btn="true"]');
  assert.ok(moreBtn, '无原生菜单时应补齐最小 ··· 入口');

  // 键盘 Enter 打开菜单
  doc.dispatchEvent({ type: 'keydown', key: 'Enter', target: moreBtn, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, true);
  assert.equal(moreBtn.getAttribute('aria-expanded'), 'true');

  // Esc 关闭并归还焦点
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(moreBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, moreBtn, 'Esc 关闭后应把焦点归还给 ··· 按钮');

  // 宿主已存在原生 Fork Conversation 入口时去重
  const nativeForkBtn = doc.createElement('button');
  nativeForkBtn.setAttribute('aria-label', 'Fork Conversation');
  row.appendChild(nativeForkBtn);
  ctrl.syncToolbars();
  assert.equal(tb.querySelector('[data-ag-turn-more-btn="true"]'), null, '宿主已有原生回复级分支按钮时必须去重');
  ctrl.dispose();

  // 检查 main.js 接线：renderTurnFooterStats 中在 if (!showTurnFooterStats) 之前调用 turnBranchCtrl.syncToolbars
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const fnStart = mainSrc.indexOf('function renderTurnFooterStats()');
  const snippet = mainSrc.slice(fnStart, fnStart + 420);
  const idxSync = snippet.indexOf('turnBranchCtrl?.syncToolbars?.()');
  const idxGuard = snippet.indexOf('if (!showTurnFooterStats)');
  assert.ok(idxSync > 0 && idxGuard > idxSync, '尾部统计关闭时回复菜单同步也必须执行');
});

test('宿主不支持场景给出具体失败原因且绝不伪装成功', async () => {
  const service = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }
          ]
        }
      };
    },
    async forkConversation() {
      throw new Error('failed to create forked conversation: forking is not supported for conversations that have invoked subagents');
    }
  };
  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  doc.body.appendChild(tb);
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: 'subagent-session-1',
    status: 1,
    service,
    router: { buildRouteTree() {}, navigate() {} }
  });
  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    t: (k) => (k === 'turnBranch.errSubagents' ? '当前宿主不支持对已调用子代理的会话直接分支' : k)
  });
  const res = await ctrl.executeBranchForToolbar(tb);
  assert.equal(res.ok, false);
  assert.match(res.error, /不支持.*子代理/);
  ctrl.dispose();
});
