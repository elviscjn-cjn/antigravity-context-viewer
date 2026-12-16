'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');
const nextPrompt = require('../lib/meter-next-prompt');
const typingPredictor = require('../src/renderer/typing-predictor');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERER_PATH = path.join(ROOT_DIR, 'lib', 'meter-renderer.js');

/**
 * 构建具备完整 DOM 遍历能力（含 childNodes 文本节点、parentElement、previousElementSibling、closest、querySelectorAll）的轻量测试节点
 */
function createDomNode(tagName = 'DIV') {
  const attrs = new Map();
  const props = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    childNodes: [],
    children: [],
    hidden: false,
    disabled: false,
    value: '',
    _ownText: '',
    style: {
      display: '',
      opacity: '',
      setProperty(k, v) { props.set(k, String(v)); },
      removeProperty(k) { props.delete(k); },
      getPropertyValue(k) { return props.get(k) || ''; }
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return attrs.get('class') || ''; },
    set className(v) { attrs.set('class', String(v || '')); },
    classList: {
      add(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
        for (const c of cs) {
          if (c && !cur.includes(c)) cur.push(c);
        }
        attrs.set('class', cur.join(' '));
      },
      remove(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && !cs.includes(x));
        attrs.set('class', cur.join(' '));
      },
      toggle(c, force) {
        const has = this.contains(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(c);
        else this.remove(c);
        return next;
      },
      contains(c) {
        return (attrs.get('class') || '').split(/\s+/).includes(c);
      }
    },
    get textContent() {
      if (node.childNodes.length > 0) {
        return node.childNodes.map(ch => (ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || ''))).join('');
      }
      return node._ownText;
    },
    set textContent(v) {
      node._ownText = String(v ?? '');
      node.childNodes = [];
      node.children = [];
    },
    get previousElementSibling() {
      if (!node.parentElement) return null;
      const sibs = node.parentElement.children;
      const idx = sibs.indexOf(node);
      return idx > 0 ? sibs[idx - 1] : null;
    },
    get nextElementSibling() {
      if (!node.parentElement) return null;
      const sibs = node.parentElement.children;
      const idx = sibs.indexOf(node);
      return (idx >= 0 && idx + 1 < sibs.length) ? sibs[idx + 1] : null;
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendText(str) {
      const txt = { nodeType: 3, nodeValue: String(str ?? ''), textContent: String(str ?? ''), parentElement: node };
      node.childNodes.push(txt);
      return txt;
    },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = node;
      node.childNodes.push(child);
      if (child.nodeType !== 3) node.children.push(child);
      return child;
    },
    replaceChildren(...items) {
      node.childNodes = [];
      node.children = [];
      for (const item of items) node.appendChild(item);
    },
    remove() {
      if (node.parentElement) {
        const p = node.parentElement;
        p.childNodes = p.childNodes.filter(x => x !== node);
        p.children = p.children.filter(x => x !== node);
      }
      node.parentElement = null;
    },
    matches(selector) {
      return matchesSimpleSelectorList(node, selector);
    },
    closest(selector) {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children) {
          if (matchesSimpleSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(selector) {
      return node.querySelectorAll(selector)[0] || null;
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
      const arr = listeners.get(ev?.type) || [];
      for (const fn of arr.slice()) fn(ev);
    },
    click() {
      if (node.disabled) return;
      node.dispatchEvent({ type: 'click', target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} });
    },
    getBoundingClientRect() {
      return { left: 100, top: 100, width: 120, height: 32, right: 220, bottom: 132 };
    },
    focus() {}
  };
  return node;
}

function matchesSingleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel || !el || el.nodeType !== 1) return false;
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\*?=)"([^"]*)")?\]/);
      if (!m) return false;
      const attrName = m[1];
      const op = m[2];
      const val = m[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== val) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(val)) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSimpleSelectorList(el, selector) {
  const parts = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (matchesSingleSelector(el, part)) return true;
  }
  return false;
}

function createRendererSandbox({
  contextMeterAPI = {},
  hostTransport = null,
  hotReloadContext = null,
  bootBackend = null,
  docRoot = null
} = {}) {
  const source = fs.readFileSync(RENDERER_PATH, 'utf8');
  const shadowElements = new Map();
  const rootEl = docRoot || createDomNode('HTML');
  const bodyEl = rootEl.querySelector('body') || createDomNode('BODY');
  if (!bodyEl.parentElement) rootEl.appendChild(bodyEl);
  const host = createDomNode('DIV');
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById(id) {
      if (!shadowElements.has(id)) {
        const node = createDomNode(id.startsWith('btn-') ? 'BUTTON' : 'DIV');
        node.id = id;
        shadowElements.set(id, node);
      }
      return shadowElements.get(id);
    }
  });

  let firstCreate = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      documentElement: rootEl,
      body: bodyEl,
      head: createDomNode('HEAD'),
      hidden: false,
      activeElement: bodyEl,
      createElement(tag) {
        if (firstCreate) {
          firstCreate = false;
          return host;
        }
        return createDomNode(tag);
      },
      getElementById(id) {
        return rootEl.querySelector(`#${id}`);
      },
      querySelector(sel) {
        return rootEl.querySelector(sel);
      },
      querySelectorAll(sel) {
        return rootEl.querySelectorAll(sel);
      },
      addEventListener() {},
      removeEventListener() {}
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test' },
      ...(hotReloadContext ? { __AGContextMeterHotReloadContext: hotReloadContext } : {}),
      ...(bootBackend ? { __AGContextMeterBootBackend: bootBackend } : {}),
      contextMeterAPI: {
        scan: () => new Promise(() => {}),
        getSettings: async () => ({ ok: true, panelLanguage: 'zh-CN' }),
        saveSettings: async () => ({ ok: true }),
        ...contextMeterAPI
      }
    },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout(cb, ms, ...args) {
      const id = setTimeout(cb, Math.min(Number(ms) || 0, 5), ...args);
      id.unref?.();
      return id;
    },
    clearTimeout,
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame(cb) { cb(); return 1; },
    cancelAnimationFrame() {},
    fetch: () => new Promise(() => {}),
    console,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }
  };
  if (hostTransport) {
    sandbox.__AGContextMeterHostTransport = hostTransport;
    sandbox.window.__AGContextMeterHostTransport = hostTransport;
  }
  sandbox.window.location = sandbox.location;
  sandbox.window.document = sandbox.document;
  sandbox.window.dispatchEvent = () => {};
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    shadowElements,
    getShadowEl: (id) => shadowElements.get(id)
  };
}

test('测试 1 (Bug 1): 常驻 live-host 对 /anti-silence-nudge-status 抛 HTTP 404 时无缝回退至 Electron IPC，设置页显示「未开启」且开关可点击开启', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const liveInvokeLog = [];
  let ipcStatusCalls = 0;
  let ipcApplyCalls = 0;

  const initialNudgeData = {
    supported: true,
    enabled: false,
    status: 'not_installed',
    pythonReady: true,
    hooksFileValid: true,
    modulesConfigValid: true
  };
  const enabledNudgeData = {
    ...initialNudgeData,
    enabled: true,
    status: 'enabled'
  };

  const hostTransport = {
    backendSource: 'live-host',
    version: pkg.version,
    capabilities: { embedMode: 'desktop-overlay', rehydrate: true, autoguard: true },
    async invoke(routePath) {
      liveInvokeLog.push(routePath);
      if (routePath === '/anti-silence-nudge-status' || routePath === '/anti-silence-nudge-apply') {
        const err = new Error('HTTP 404');
        err.httpStatus = 404;
        throw err;
      }
      if (routePath === '/rehydrate-status') {
        return {
          ok: true,
          data: {
            supported: true,
            status: 'not_installed',
            hookRegistered: false,
            hookEnabled: false,
            pythonReady: true,
            hooksFileValid: true,
            modulesConfigValid: true
          }
        };
      }
      return { ok: true, data: {} };
    }
  };

  const env = createRendererSandbox({
    hostTransport,
    hotReloadContext: { preferLiveHost: true },
    contextMeterAPI: {
      getRehydrateStatus: async () => ({
        ok: true,
        data: {
          supported: true,
          status: 'not_installed',
          hookRegistered: false,
          hookEnabled: false,
          pythonReady: true,
          hooksFileValid: true,
          modulesConfigValid: true
        }
      }),
      getAntiSilenceNudgeStatus: async () => {
        ipcStatusCalls += 1;
        return { ok: true, data: { ...initialNudgeData } };
      },
      applyAntiSilenceNudge: async () => {
        ipcApplyCalls += 1;
        return { ok: true, status: { ...enabledNudgeData } };
      }
    }
  });

  try {
    // 显式触发一次刷新（模拟打开设置页），验证 live-host 404 后自动回退 Electron IPC
    await env.api.refreshAntiSilenceNudgeStatusForTest();
    // 等待异步渲染刷新完成
    await new Promise(r => setTimeout(r, 10));

    assert.ok(liveInvokeLog.includes('/anti-silence-nudge-status'), '首跳应先尝试命中的 live-host 桥接');
    assert.ok(ipcStatusCalls >= 1, 'live-host 抛 HTTP 404 后必须自动回退调用 Electron IPC getAntiSilenceNudgeStatus');

    const backendState = env.api.getBackendStatusForTest();
    assert.equal(backendState.liveHealthy, false, 'live-host 抛错后必须标记 liveHealthy = false');
    assert.equal(backendState.hotReloadFallback, true, 'live-host 抛错后必须标记 hotReloadFallback = true');

    const nudgeState = env.api.getAntiSilenceNudgeStateForTest().currentAntiSilenceNudgeStatus;
    assert.ok(nudgeState && nudgeState.supported === true && nudgeState.enabled === false, '状态数据必须成功读取');

    // 验证插件设置页 DOM：#nudge-badge 显示「未开启」而非「未读取」，#btn-nudge-switch 可点击
    const badgeEl = env.getShadowEl('nudge-badge');
    const switchEl = env.getShadowEl('btn-nudge-switch');
    assert.equal(badgeEl.textContent, '未开启', '#nudge-badge 必须显示「未开启」而非「未读取」');
    assert.notEqual(badgeEl.textContent, '未读取');
    assert.equal(switchEl.disabled, false, '插件设置页防静默开关必须可点击 (disabled === false)');

    // 验证原生设置页快照及 #ag-ns-nudge-badge / #ag-ns-sw-antiSilenceNudgeEnabled 状态
    const hostSnap = env.api.getHostSettingsSnapshotForTest();
    assert.ok(hostSnap && hostSnap.status, '应能获取原生设置页快照');
    assert.equal(hostSnap.status.nudgeBadgeText, '未开启', '原生设置页 #ag-ns-nudge-badge 对应文案必须为「未开启」');
    assert.equal(hostSnap.status.switchFeedback?.antiSilenceNudgeEnabled?.disabled, false, '原生设置页开关 #ag-ns-sw-antiSilenceNudgeEnabled 必须可点击 (disabled === false)');

    // 模拟真实原生设置页容器 DOM 节点并校验文案和禁用态映射
    const nsNudgeBadge = createDomNode('SPAN');
    nsNudgeBadge.id = 'ag-ns-nudge-badge';
    nsNudgeBadge.textContent = hostSnap.status.nudgeBadgeText;
    const nsNudgeSwitch = createDomNode('BUTTON');
    nsNudgeSwitch.id = 'ag-ns-sw-antiSilenceNudgeEnabled';
    nsNudgeSwitch.disabled = Boolean(hostSnap.status.switchFeedback?.antiSilenceNudgeEnabled?.disabled);
    assert.equal(nsNudgeBadge.textContent, '未开启');
    assert.equal(nsNudgeSwitch.disabled, false);

    // 真实点击插件设置页开关，确认能顺畅调用 IPC 开启并切到「已开启」
    switchEl.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(ipcApplyCalls, 1, '点击开关应通过回退后的 Electron IPC 调用 applyAntiSilenceNudge');
    assert.equal(badgeEl.textContent, '已开启', '开启后 #nudge-badge 必须更新为「已开启」');
    assert.equal(switchEl.getAttribute('aria-checked'), 'true');
    const hostSnapAfter = env.api.getHostSettingsSnapshotForTest();
    assert.equal(hostSnapAfter.status.nudgeBadgeText, '已开启', '开启后原生设置页 #ag-ns-nudge-badge 必须同步更新为「已开启」');
  } finally {
    env.api.dispose();
  }
});

test('测试 1B (Bug 1 同步校验): syncLiveRuntimeBundle 将 silent_turn_nudge.py 与 rehydrate_after_compact.py 一并同步进 live-runtime', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-live-rt-sync-'));
  try {
    const outDir = collector.syncLiveRuntimeBundle(ROOT_DIR, { stateDir: tmpRoot, version: '1.0.36' });
    assert.ok(outDir, 'syncLiveRuntimeBundle 必须返回目标目录');
    assert.equal(fs.existsSync(path.join(outDir, 'rehydrate', 'rehydrate_after_compact.py')), true);
    assert.equal(fs.existsSync(path.join(outDir, 'rehydrate', 'silent_turn_nudge.py')), true, 'live-runtime 必须同步 silent_turn_nudge.py');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('测试 2 (Bug 2 DOM): Antigravity 2.41.1 真实三兄弟 DOM 结构精确提取 2 条轮次，无前缀/思考/脚注污染且角色绝不颠倒', () => {
  const docRoot = createDomNode('HTML');
  const body = createDomNode('BODY');
  docRoot.appendChild(body);

  const convView = createDomNode('DIV');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', '11111111-1111-1111-1111-111111111111');
  body.appendChild(convView);

  // 1) 用户消息：<div data-testid="user-message">You said 为什么把旧提交合掉了</div>
  const userMsg = createDomNode('DIV');
  userMsg.setAttribute('data-testid', 'user-message');
  userMsg.appendText('You said 为什么把旧提交合掉了');
  convView.appendChild(userMsg);

  // 2) AI 回复：<div data-testid="agent-response">Agent said<div>Thought for 9s</div>当时为了保证主干稳定做了收拢</div>
  const agentResp = createDomNode('DIV');
  agentResp.setAttribute('data-testid', 'agent-response');
  agentResp.appendText('Agent said');
  const thoughtDiv = createDomNode('DIV');
  thoughtDiv.appendText('Thought for 9s');
  agentResp.appendChild(thoughtDiv);
  agentResp.appendText('当时为了保证主干稳定做了收拢');
  convView.appendChild(agentResp);

  // 3) 底部工具栏与插件脚注 fieldset
  const fieldset = createDomNode('FIELDSET');
  fieldset.className = 'min-w-0';
  const tbWrap = createDomNode('DIV');
  const toolbar = createDomNode('DIV');
  toolbar.setAttribute('data-testid', 'cascade-system-message-toolbar');
  toolbar.appendText('11 分钟前');
  const footer = createDomNode('DIV');
  footer.className = 'ag-cm-turn-footer';
  footer.appendText('本轮汇总 · Gemini 4 Neon');
  tbWrap.appendChild(toolbar);
  tbWrap.appendChild(footer);
  fieldset.appendChild(tbWrap);
  convView.appendChild(fieldset);

  // 4) 右侧空文本导航按钮（不应干扰）
  const navBtn = createDomNode('BUTTON');
  navBtn.setAttribute('data-testid', 'conversation-navigator-turn');
  navBtn.setAttribute('data-turn-index', '0');
  convView.appendChild(navBtn);

  // 输入框锚点
  const composer = createDomNode('DIV');
  composer.className = 'surface-composer';
  const editor = createDomNode('DIV');
  editor.setAttribute('data-lexical-editor', 'true');
  composer.appendChild(editor);
  convView.appendChild(composer);

  const env = createRendererSandbox({ docRoot });
  try {
    const turns = env.api.extractTurnsFromVisibleConversationDomForTest({
      editorEl: editor,
      composerEl: composer,
      routeId: '11111111-1111-1111-1111-111111111111'
    });

    assert.equal(turns.length, 2, '必须精确提取出 2 条轮次');
    assert.equal(turns[0].role, 'user');
    assert.equal(turns[0].text, '为什么把旧提交合掉了');
    assert.equal(turns[1].role, 'assistant');
    assert.equal(turns[1].text, '当时为了保证主干稳定做了收拢');

    // 验证无任何噪声残留且原始 DOM 未被破坏
    const joined = JSON.stringify(turns);
    assert.equal(joined.includes('You said'), false);
    assert.equal(joined.includes('Agent said'), false);
    assert.equal(joined.includes('Thought for 9s'), false);
    assert.equal(joined.includes('本轮汇总'), false);
    assert.equal(joined.includes('11 分钟前'), false);
    assert.equal(thoughtDiv.parentElement, agentResp, '提取过程不得破坏真实 DOM 节点');

    // 追加验证：无语义选择器时的 fieldset + toolbar 兜底也不得把 AI 回复当成 user
    const fallbackRoot = createDomNode('DIV');
    fallbackRoot.setAttribute('data-testid', 'conversation-view');
    fallbackRoot.setAttribute('data-cascade-id', '22222222-2222-2222-2222-222222222222');
    const fbUser = createDomNode('DIV');
    fbUser.appendText('用户原始提问');
    const fbAi = createDomNode('DIV');
    fbAi.appendText('AI 真实回答正文');
    const fbFieldset = createDomNode('FIELDSET');
    const fbTb = createDomNode('DIV');
    fbTb.setAttribute('data-testid', 'cascade-system-message-toolbar');
    fbTb.appendText('刚刚');
    const fbFooter = createDomNode('DIV');
    fbFooter.className = 'ag-cm-turn-footer';
    fbFooter.appendText('本轮汇总 · Gemini');
    fbFieldset.appendChild(fbTb);
    fbFieldset.appendChild(fbFooter);
    const fbComp = createDomNode('DIV');
    fbComp.className = 'surface-composer';
    fallbackRoot.appendChild(fbUser);
    fallbackRoot.appendChild(fbAi);
    fallbackRoot.appendChild(fbFieldset);
    fallbackRoot.appendChild(fbComp);
    body.appendChild(fallbackRoot);

    const fbTurns = env.api.extractTurnsFromVisibleConversationDomForTest({
      composerEl: fbComp,
      routeId: '22222222-2222-2222-2222-222222222222'
    });
    assert.equal(fbTurns.length, 2);
    assert.equal(fbTurns[0].role, 'user');
    assert.equal(fbTurns[0].text, '用户原始提问');
    assert.equal(fbTurns[1].role, 'assistant');
    assert.equal(fbTurns[1].text, 'AI 真实回答正文');
  } finally {
    env.api.dispose();
  }
});

test('测试 3 (Bug 2 角色边界护栏): 最后一条为 user-message 时 shouldPreAbstain 返回 last_turn_is_user，且助手口吻输出被双重精准拦截', async () => {
  // 1. 验证 DOM 最后一条是 user-message（尚无后续 agent-response）时保留 role:'user'
  const docRoot = createDomNode('HTML');
  const body = createDomNode('BODY');
  docRoot.appendChild(body);
  const convView = createDomNode('DIV');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', '33333333-3333-3333-3333-333333333333');
  const u1 = createDomNode('DIV');
  u1.setAttribute('data-testid', 'user-message');
  u1.appendText('You said 帮我查一下最近的提交记录');
  const a1 = createDomNode('DIV');
  a1.setAttribute('data-testid', 'agent-response');
  a1.appendText('Agent said 已经列出最近 10 条提交。');
  const u2 = createDomNode('DIV');
  u2.setAttribute('data-testid', 'user-message');
  u2.appendText('You said 为什么把旧提交合掉了');
  const comp = createDomNode('DIV');
  comp.className = 'surface-composer';
  convView.appendChild(u1);
  convView.appendChild(a1);
  convView.appendChild(u2);
  convView.appendChild(comp);
  body.appendChild(convView);

  const env = createRendererSandbox({ docRoot });
  let domTurns = [];
  try {
    domTurns = env.api.extractTurnsFromVisibleConversationDomForTest({
      composerEl: comp,
      routeId: '33333333-3333-3333-3333-333333333333'
    });
  } finally {
    env.api.dispose();
  }

  assert.equal(domTurns.length, 3);
  assert.equal(domTurns[domTurns.length - 1].role, 'user', '最后一条未回复用户消息必须保持 role === user');

  // 2. 校验 shouldPreAbstain 对多轮尾随 user 与单条 user 均返回 last_turn_is_user
  const ctxMulti = nextPrompt.buildPredictionContext({ cascadeId: 'c-user-tail', turns: domTurns });
  assert.deepEqual(nextPrompt.shouldPreAbstain(ctxMulti), { abstain: true, reason: 'last_turn_is_user' });

  const ctxSingle = nextPrompt.buildPredictionContext({
    cascadeId: 'c-user-only',
    turns: [{ role: 'user', sourceType: 'user', text: '为什么把旧提交合掉了', status: 'completed' }]
  });
  assert.deepEqual(nextPrompt.shouldPreAbstain(ctxSingle), { abstain: true, reason: 'last_turn_is_user' });

  const predictOut = await nextPrompt.predictNextPromptAsync(
    { cascadeId: 'c-user-tail', turns: domTurns },
    { generateFn: () => { throw new Error('助手未回复时不应发起预测请求'); } }
  );
  assert.equal(predictOut.abstained, true);
  assert.equal(predictOut.reason, 'last_turn_is_user');
  assert.equal(predictOut.requestCount, 0);

  // 3. 校验 systemPrompt 包含硬性 Role boundary 约束
  const { systemPrompt } = nextPrompt.buildPredictionPrompts({
    language: 'zh-CN',
    recentGoals: [],
    preferences: [],
    taskChecklist: { completed: [], inProgress: [], pending: [] },
    olderTurns: [],
    lastUserText: '为什么把旧提交合掉了',
    lastAssistantText: '当时为了保证主干稳定做了收拢'
  }, 'enhanced');
  assert.match(systemPrompt, /Role boundary: You ONLY write what the human developer \(USER\) will type next/);

  // 4. 校验 sanitizeAndValidateSuggestion 与 parsePredictedIntent 均精准拦截助手口吻输出
  const leakedSamples = [
    '其实你在当时的大改版期也是为了保证主干能顺利运行才那样做的，而且大家的贡献都好好的保留在 Git 提交历史和贡献者榜单里呢',
    '我已经帮你把问题修复完成了',
    '不用担心，这部分历史提交都保留在记录里',
    '抱歉，我刚才漏掉了这个文件',
    "I've already fixed that for you in the latest commit",
    "Don't worry, I kept all the contributors in git history"
  ];
  for (const sample of leakedSamples) {
    assert.equal(
      nextPrompt.sanitizeAndValidateSuggestion(sample, { taskChecklist: { completed: [] } }),
      '',
      `sanitizeAndValidateSuggestion 必须拦截助手口吻输出: ${sample}`
    );
    assert.equal(
      typingPredictor.parsePredictedIntent(sample),
      '',
      `parsePredictedIntent 必须拦截助手口吻输出: ${sample}`
    );
  }

  // 5. 正常人类开发者的下一步指令不得被误杀
  const validUserPrompt = '把刚才的回归测试和 i18n 校验再完整跑一遍';
  assert.equal(nextPrompt.sanitizeAndValidateSuggestion(validUserPrompt, { taskChecklist: { completed: [] } }), validUserPrompt);
  assert.equal(typingPredictor.parsePredictedIntent(validUserPrompt), validUserPrompt);
});
