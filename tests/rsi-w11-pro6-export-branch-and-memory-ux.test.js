'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const sessionExportMod = require('../src/renderer/session-export');
const sessionExportBackend = require('../lib/meter-session-export');
const turnBranchMod = require('../src/renderer/turn-branch');

function findTestBrowser() {
  return [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].find((p) => p && fs.existsSync(p));
}

function createMockElement(tag, doc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const styleProps = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag || 'DIV').toUpperCase(),
    id: '',
    ownerDocument: doc,
    parentElement: null,
    parentNode: null,
    children: [],
    style: {
      left: '',
      right: '',
      top: '',
      bottom: '',
      setProperty(k, v) { styleProps.set(String(k), String(v)); },
      getPropertyValue(k) { return styleProps.get(String(k)) || ''; }
    },
    hidden: false,
    disabled: false,
    isConnected: true,
    _text: '',
    _innerHTML: '',
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); }
    },
    get className() { return Array.from(classes).join(' '); },
    set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    get textContent() { return el._text; },
    set textContent(v) { el._text = String(v ?? ''); },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) { el._innerHTML = String(v ?? ''); },
    get firstElementChild() { return el.children[0] || null; },
    get lastElementChild() { return el.children[el.children.length - 1] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
    },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      attrs.set(key, val);
      if (key === 'id') el.id = val;
    },
    getAttribute(k) {
      const key = String(k);
      if (attrs.has(key)) return attrs.get(key);
      if (key === 'id' && el.id) return el.id;
      return null;
    },
    hasAttribute(k) { return attrs.has(String(k)) || (String(k) === 'id' && Boolean(el.id)); },
    removeAttribute(k) {
      const key = String(k);
      attrs.delete(key);
      if (key === 'id') el.id = '';
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter((x) => x !== child);
      }
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = true;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter((x) => x !== child);
      }
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = true;
      const idx = el.children.indexOf(ref);
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      return child;
    },
    remove() {
      if (el.parentElement) {
        el.parentElement.children = el.parentElement.children.filter((x) => x !== el);
      }
      el.parentElement = null;
      el.parentNode = null;
      el.isConnected = false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && el.id === p.slice(1)) return true;
        if (p.startsWith('.') && el.classList.contains(p.slice(1))) return true;
        const mTagClass = p.match(/^([a-zA-Z0-9_-]+)\.([a-zA-Z0-9_-]+)(?::not\(\[([^\]]+)\]\))*$/);
        if (mTagClass) {
          const [, tName, cls] = mTagClass;
          if (el.tagName !== tName.toUpperCase() || !el.classList.contains(cls)) continue;
          const notRe = /:not\(\[([^=\]]+)(?:="([^"]*)")?\]\)/g;
          let excluded = false;
          let nm;
          while ((nm = notRe.exec(p)) !== null) {
            if (nm[2] !== undefined ? el.getAttribute(nm[1]) === nm[2] : el.hasAttribute(nm[1])) {
              excluded = true;
              break;
            }
          }
          if (!excluded) return true;
          continue;
        }
        const mAttr = p.match(/^([a-zA-Z0-9_-]+)?\[([^=\]]+)(?:="([^"]*)")?\](?::not\(\[([^=\]]+)(?:="([^"]*)")?\]\))?$/);
        if (mAttr) {
          const [, tName, aKey, aVal, notKey, notVal] = mAttr;
          if (tName && el.tagName !== tName.toUpperCase()) continue;
          if (notKey && (notVal !== undefined ? el.getAttribute(notKey) === notVal : el.hasAttribute(notKey))) continue;
          if (aVal !== undefined) {
            if (el.getAttribute(aKey) === aVal) return true;
          } else if (el.hasAttribute(aKey)) {
            return true;
          }
        }
      }
      return false;
    },
    closest(sel) {
      let cur = el;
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
      walk(el);
      return out;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((x) => x !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (listeners.get(ev.type) || []).slice()) fn(ev);
    },
    focus() { doc.activeElement = el; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 40, right: 800, bottom: 40 }; }
  };
  return el;
}

function createMockDoc() {
  const listeners = new Map();
  const doc = {
    head: null,
    body: null,
    documentElement: null,
    activeElement: null,
    createElement(tag) { return createMockElement(tag, doc); },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children || []) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((x) => x !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of (listeners.get(ev.type) || []).slice()) fn(ev);
    }
  };
  doc.documentElement = createMockElement('HTML', doc);
  doc.head = createMockElement('HEAD', doc);
  doc.body = createMockElement('BODY', doc);
  return doc;
}

test('R11-11: buildStructuredTurnsFromSteps 完整兼容 2.43.1 CORTEX_STEP_TYPE_*、数组型 content/parts 与 compaction summary 导出', () => {
  const steps = [
    {
      step_index: 0,
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      created_at: '2026-12-20T01:00:00.000Z',
      content: [
        { type: 'text', text: '请帮我核对 2.43.1 协议变更' },
        { type: 'file', name: 'schema.proto', path: 'D:\\repo\\schema.proto' }
      ]
    },
    {
      step_index: 1,
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      created_at: '2026-12-20T01:00:05.000Z',
      model: 'gemini-4-neon',
      parts: [
        { type: 'thinking', thinking: '先检查 proto 枚举前缀与数组型 parts' },
        { type: 'text', text: '第一部分：已确认枚举带 CORTEX_STEP_TYPE_ 前缀。' },
        { type: 'text', text: '第二部分：数组型 parts 正常拼接。' },
        { type: 'tool_use', name: 'read_file', input: { Path: 'D:\\repo\\schema.proto' } }
      ]
    },
    {
      step_index: 2,
      type: 'CORTEX_STEP_TYPE_GENERIC',
      created_at: '2026-12-20T01:00:07.000Z',
      parts: [{ type: 'text', text: 'TOOL_RESULT_2431_OK' }]
    },
    {
      step_index: 3,
      type: 'CORTEX_STEP_TYPE_CHECKPOINT',
      created_at: '2026-12-20T01:01:00.000Z',
      checkpoint: {
        sessionSummary: '已定位 2.43.1 协议前缀与虚拟滚动截断根因。',
        codeChangeSummary: '更新了导出器与分支步骤对齐逻辑。'
      }
    },
    {
      step_index: 4,
      type: 'CORTEX_STEP_TYPE_ERROR_MESSAGE',
      created_at: '2026-12-20T01:01:10.000Z',
      parts: [{ type: 'text', text: 'TRANSIENT_RATE_LIMIT' }]
    }
  ];

  const parsed = sessionExportBackend.buildStructuredTurnsFromSteps(steps);
  assert.equal(parsed.totalTurns, 1);
  assert.equal(parsed.compactionCount, 1);
  const turn = parsed.turns[0];
  assert.equal(turn.userText, '请帮我核对 2.43.1 协议变更');
  assert.equal(turn.attachments.length, 1);
  assert.equal(turn.attachments[0].name, 'schema.proto');
  assert.equal(turn.thinkingParts.length, 1);
  assert.match(turn.thinkingParts[0].text, /枚举前缀/);
  assert.equal(turn.assistantParts.length, 1);
  assert.match(turn.assistantParts[0].markdown, /第一部分/);
  assert.match(turn.assistantParts[0].markdown, /第二部分/);
  assert.equal(turn.toolEvents.length, 2);
  assert.equal(turn.toolEvents[0].name, 'read_file');
  assert.equal(turn.toolEvents[1].output, 'TOOL_RESULT_2431_OK');
  assert.equal(turn.compactionSummaries.length, 1);
  assert.match(turn.compactionSummaries[0].text, /虚拟滚动截断根因/);
  assert.match(turn.compactionSummaries[0].text, /分支步骤对齐逻辑/);
  assert.equal(turn.errors.length, 1);
  assert.equal(turn.errors[0].message, 'TRANSIENT_RATE_LIMIT');

  const md = sessionExportBackend.renderTranscriptMarkdown(parsed, { includeThinking: true, includeTools: true });
  assert.ok(md.includes('### 上下文压缩摘要'));
  assert.ok(md.includes('虚拟滚动截断根因'));
  assert.ok(md.includes('TOOL_RESULT_2431_OK'));

  const html = sessionExportBackend.renderTranscriptHtml(parsed, { includeThinking: true, includeTools: true });
  assert.ok(html.includes('data-kind="compaction-summary"'));
  assert.ok(html.includes('上下文压缩摘要'));
  assert.ok(html.includes('虚拟滚动截断根因'));

  const mdNoCompaction = sessionExportBackend.renderTranscriptMarkdown(parsed, { includeCompaction: false });
  assert.equal(mdNoCompaction.includes('上下文压缩摘要'), false);
});

test('R11-11: syncTurnShareButtons 分屏隔离绑定 sessionId、虚拟滚动防截断与 shareButtonPosition=off 立即清理', () => {
  const doc = createMockDoc();
  const header = doc.createElement('div');
  const moreBtn = doc.createElement('button');
  moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  header.appendChild(moreBtn);
  doc.body.appendChild(header);

  const leftPane = doc.createElement('div');
  leftPane.setAttribute('data-testid', 'conversation-view');
  leftPane.setAttribute('data-cascade-id', 'session-left-pane');
  const leftTb1 = doc.createElement('div');
  leftTb1.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const leftTb2 = doc.createElement('div');
  leftTb2.setAttribute('data-testid', 'cascade-system-message-toolbar');
  leftPane.appendChild(leftTb1);
  leftPane.appendChild(leftTb2);
  doc.body.appendChild(leftPane);

  const rightPane = doc.createElement('div');
  rightPane.setAttribute('data-testid', 'conversation-view');
  rightPane.setAttribute('data-cascade-id', 'session-right-pane');
  const rightItem1 = doc.createElement('div');
  rightItem1.setAttribute('data-index', '8');
  const rightTb1 = doc.createElement('div');
  rightTb1.setAttribute('data-testid', 'cascade-system-message-toolbar');
  rightTb1.__reactFiber$test = {
    memoizedProps: {
      isLatest: false,
      steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 18 } } }]
    },
    return: null
  };
  rightItem1.appendChild(rightTb1);
  const rightItem2 = doc.createElement('div');
  rightItem2.setAttribute('data-turn-number', '10');
  const rightTb2 = doc.createElement('div');
  rightTb2.setAttribute('data-testid', 'cascade-system-message-toolbar');
  rightTb2.__reactFiber$test = {
    memoizedProps: {
      isLatest: false,
      turnIndex: 9,
      steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 22 } } }]
    },
    return: null
  };
  rightItem2.appendChild(rightTb2);
  rightPane.appendChild(rightItem1);
  rightPane.appendChild(rightItem2);
  doc.body.appendChild(rightPane);

  const ctrl = sessionExportMod.createSessionExportController({
    document: doc,
    window: { getComputedStyle: () => ({ getPropertyValue: () => '' }) },
    lang: 'zh-CN',
    shareButtonPosition: 'top-right',
    getHeaderElement: () => header,
    isConversationActive: () => true,
    getActiveSessionId: () => 'session-left-pane'
  });

  ctrl.start();
  const res = ctrl.syncShareEntrypoints({ force: true });
  assert.equal(res.turnButtonsMounted, 4);

  const lBtn1 = leftTb1.querySelector('[data-ag-turn-share-btn="true"]');
  const lBtn2 = leftTb2.querySelector('[data-ag-turn-share-btn="true"]');
  const rBtn1 = rightTb1.querySelector('[data-ag-turn-share-btn="true"]');
  const rBtn2 = rightTb2.querySelector('[data-ag-turn-share-btn="true"]');

  assert.equal(lBtn1.getAttribute('data-ag-turn-session-id'), 'session-left-pane');
  assert.equal(lBtn1.getAttribute('data-ag-turn-order'), '1');
  assert.equal(lBtn1.getAttribute('data-ag-turn-is-last'), 'false');
  assert.equal(lBtn2.getAttribute('data-ag-turn-order'), '2');
  assert.equal(lBtn2.getAttribute('data-ag-turn-is-last'), 'true');

  assert.equal(rBtn1.getAttribute('data-ag-turn-session-id'), 'session-right-pane');
  assert.equal(rBtn1.getAttribute('data-ag-turn-order-reliable'), 'false');
  assert.equal(rBtn1.getAttribute('data-ag-turn-order'), null);

  assert.equal(rBtn2.getAttribute('data-ag-turn-session-id'), 'session-right-pane');
  assert.equal(rBtn2.getAttribute('data-ag-turn-order-reliable'), 'true');
  assert.equal(rBtn2.getAttribute('data-ag-turn-order'), '10');
  assert.equal(rBtn2.getAttribute('data-ag-turn-is-last'), 'false');

  ctrl.setShareButtonPrefs({ position: 'off' });
  assert.equal(doc.querySelectorAll('[data-ag-turn-share-btn="true"]').length, 0);
  assert.equal(doc.getElementById('ag-topbar-share-btn'), null);

  ctrl.dispose();
});

test('R11-11: Chromium 真实弹窗验证 radiogroup 方向键切换、虚拟滚动点击不截断以及 runExport 防串台守卫', (t) => {
  const browser = findTestBrowser();
  if (!browser) return t.skip('Chromium unavailable');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11-pro6-se-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));

  const htmlFile = path.join(tmp, 'session-export-ux.html');
  const seUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/session-export.js')).href;
  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8"><body>
    <div data-testid="conversation-view" data-cascade-id="sid-right-virt">
      <div data-index="7"><div data-testid="cascade-system-message-toolbar"><div class="row"><button data-agy-original-aria-label="Copy" aria-label="コピー" class="agy-button-icon">C</button></div></div></div>
      <div data-turn-number="12"><div data-testid="cascade-system-message-toolbar"><div class="row"><button data-agy-original-aria-label="Copy" aria-label="コピー" class="agy-button-icon">C</button></div></div></div>
    </div>
    <script src="${seUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
        let resolveSlowExport = null;
        const toasts = [];
        const ctrl = AGSessionExport.createSessionExportController({
          document, window, lang: 'en', shareButtonPosition: 'top-right',
          isConversationActive: () => true,
          getActiveSessionId: () => 'sid-left-other',
          runExport: (req) => new Promise((resolve) => {
            if (req.conversationId === 'sid-slow-a') {
              resolveSlowExport = () => resolve({ ok: true, savedPath: 'C:\\\\tmp\\\\stale-a.pdf' });
            } else {
              resolve({ ok: true, savedPath: 'C:\\\\tmp\\\\fresh-b.pdf' });
            }
          }),
          onToast: (msg) => toasts.push(String(msg || ''))
        });
        ctrl.start();
        ctrl.syncShareEntrypoints({ force: true });

        const btns = document.querySelectorAll('[data-ag-turn-share-btn="true"]');
        assert(btns.length === 2, 'should mount 2 turn share buttons');
        assert(btns[0].getAttribute('data-ag-turn-session-id') === 'sid-right-virt', 'pane sessionId must bind to conversation-view');
        assert(btns[0].getAttribute('data-ag-turn-order-reliable') === 'false', 'virtualized unknown turn must be marked unreliable');

        btns[0].click();
        let sr = document.getElementById('ag-session-export-modal-host').shadowRoot;
        const rangeAllRadio = sr.querySelector('input[name="ag-se-range"][value="all"]');
        assert(rangeAllRadio.checked === true, 'virtualized turn click must NOT truncate to initialMaxTurn=1');

        const pdfCard = sr.querySelector('#ag-se-fmt-pdf');
        const mdCard = sr.querySelector('#ag-se-fmt-md');
        const htmlCard = sr.querySelector('#ag-se-fmt-html');
        assert(pdfCard.getAttribute('aria-checked') === 'true' && pdfCard.getAttribute('tabindex') === '0', 'pdf initially checked and focusable');
        assert(mdCard.getAttribute('tabindex') === '-1', 'inactive radio tabindex should be -1');

        pdfCard.focus();
        pdfCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        assert(mdCard.getAttribute('aria-checked') === 'true' && mdCard.getAttribute('tabindex') === '0', 'ArrowRight should select Markdown');
        assert(sr.activeElement === mdCard, 'ArrowRight should move focus to Markdown card');

        mdCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        assert(htmlCard.getAttribute('aria-checked') === 'true', 'ArrowRight again should select HTML');

        htmlCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        assert(mdCard.getAttribute('aria-checked') === 'true', 'ArrowLeft should return to Markdown');

        mdCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        assert(pdfCard.getAttribute('aria-checked') === 'true', 'Home should select first format');

        pdfCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
        assert(htmlCard.getAttribute('aria-checked') === 'true', 'End should select last format');

        ctrl.openExportModal({ sessionId: 'sid-slow-a', sessionTitle: 'Session A' });
        const srA = document.getElementById('ag-session-export-modal-host').shadowRoot;
        srA.querySelector('#ag-se-submit').click();
        assert(typeof resolveSlowExport === 'function', 'slow export for Session A should be in flight');

        ctrl.openExportModal({ sessionId: 'sid-fast-b', sessionTitle: 'Session B' });
        const srB = document.getElementById('ag-session-export-modal-host').shadowRoot;
        resolveSlowExport();
        await new Promise((r) => setTimeout(r, 30));

        assert(srB.querySelector('#ag-se-status-wrap').hidden === true, 'stale Session A export must NOT mutate Session B modal status');
        assert(toasts.length === 0, 'stale Session A export must NOT emit toast after modal switch');

        ctrl.dispose();
        document.body.textContent = 'R11_11_PASSED';
      })().catch((e) => { document.body.textContent = 'FAIL ' + e.stack; });
    </script>
  </body>`);

  const run = spawnSync(
    browser,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=4000', '--dump-dom', pathToFileURL(htmlFile).href],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 }
  );
  assert.match(run.stdout || '', /<body>R11_11_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-800));
});

test('R11-12: turn-branch MutationObserver 短路插件子树、2.43.1 userInput 精准定位、21语 Copy 锚点与非 http(s) 跳过 location.assign', async () => {
  const service2431 = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { stepIndex: 0, type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'turn 1' } },
            { stepIndex: 1, type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' },
            { stepIndex: 2, type: 'CORTEX_STEP_TYPE_RUN_COMMAND' },
            { stepIndex: 3, type: 'CORTEX_STEP_TYPE_VIEW_FILE' },
            { stepIndex: 4, type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'turn 2' } },
            { stepIndex: 5, type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' }
          ]
        }
      };
    }
  };
  const safePoint = await turnBranchMod.resolveSafeForkStepIndex(service2431, {
    sourceCascadeId: 'session-2431',
    lastStepIndex: 1,
    isLatest: false
  });
  assert.equal(safePoint.forkAtStepIndex, 3);
  assert.equal(safePoint.nextUserStepIndex, 4);
  assert.equal(safePoint.source, 'trajectory_before_next_user');

  const serviceFlatUserInput = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { index: 0 }, userInput: { userResponse: 'first' } },
            { metadata: { index: 1 }, plannerResponse: { response: 'reply' } },
            { metadata: { index: 2 }, runCommand: { cmd: 'npm test' } },
            { metadata: { index: 3 }, userInput: { userResponse: 'second' } }
          ]
        }
      };
    }
  };
  const safePoint2 = await turnBranchMod.resolveSafeForkStepIndex(serviceFlatUserInput, {
    sourceCascadeId: 'session-2431-flat',
    lastStepIndex: 1,
    isLatest: false
  });
  assert.equal(safePoint2.forkAtStepIndex, 2);

  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const jpCopyBtn = doc.createElement('button');
  jpCopyBtn.setAttribute('aria-label', 'コピー');
  jpCopyBtn.setAttribute('data-agy-original-aria-label', 'Copy');
  jpCopyBtn.className = 'host-copy-btn';
  row.appendChild(jpCopyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  let observerCb = null;
  let rafCalls = 0;
  let assignCalls = 0;
  class FakeMutationObserver {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  }

  const fakeWinFile = {
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: FakeMutationObserver,
    location: {
      protocol: 'file:',
      href: 'file:///app/index.html',
      assign() { assignCalls += 1; }
    },
    requestAnimationFrame() { rafCalls += 1; return rafCalls; },
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {}
  };

  const ctrl = turnBranchMod.createTurnBranchController({
    document: doc,
    window: fakeWinFile,
    t: (k) => k
  });

  assert.equal(ctrl.syncToolbars(), 1);
  const mountedMore = tb.querySelector('[data-ag-turn-more-btn="true"]');
  assert.ok(mountedMore);
  assert.equal(mountedMore.parentElement, row);
  assert.ok(mountedMore.classList.contains('host-copy-btn'));

  ctrl.observe(doc.body);
  const meterRoot = doc.createElement('div');
  meterRoot.id = 'ag-context-meter';
  const meterChild = doc.createElement('span');
  meterRoot.appendChild(meterChild);
  doc.body.appendChild(meterRoot);

  const meterUiHost = doc.createElement('div');
  meterUiHost.setAttribute('data-ag-meter-ui', 'true');
  const meterUiChild = doc.createElement('span');
  meterUiHost.appendChild(meterUiChild);
  doc.body.appendChild(meterUiHost);

  const i18nHost = doc.createElement('div');
  i18nHost.setAttribute('data-ag-plugin-i18n', 'true');
  const i18nChild = doc.createElement('span');
  i18nHost.appendChild(i18nChild);
  doc.body.appendChild(i18nHost);

  observerCb([
    { type: 'childList', target: meterRoot, addedNodes: [meterChild], removedNodes: [] },
    { type: 'childList', target: meterUiHost, addedNodes: [meterUiChild], removedNodes: [] },
    { type: 'childList', target: i18nHost, addedNodes: [i18nChild], removedNodes: [] }
  ]);
  assert.equal(ctrl.getState().pendingDirtyCount, 0);
  assert.equal(rafCalls, 0);

  const openResFile = await ctrl.openExistingFork({
    sourceCascadeId: 'src-1',
    newCascadeId: 'new-1',
    newProjectId: 'proj-1',
    toolbarEl: tb
  });
  assert.equal(openResFile.ok, false);
  assert.equal(assignCalls, 0);
  ctrl.dispose();

  let httpsAssigned = '';
  const fakeWinHttps = {
    ...fakeWinFile,
    location: {
      protocol: 'https:',
      href: 'https://antigravity.local/c/src-1',
      assign(url) { httpsAssigned = url; }
    }
  };
  const ctrlHttps = turnBranchMod.createTurnBranchController({
    document: doc,
    window: fakeWinHttps,
    t: (k) => k
  });
  const openResHttps = await ctrlHttps.openExistingFork({
    sourceCascadeId: 'src-1',
    newCascadeId: 'new-2',
    newProjectId: 'proj-2',
    toolbarEl: tb
  });
  assert.equal(openResHttps.ok, true);
  assert.equal(openResHttps.viaLocationAssign, true);
  assert.equal(httpsAssigned, '/c/new-2?project=proj-2');
  ctrlHttps.dispose();
});

test('R11-12: project-memory Chromium 端到端验证分屏焦点候选、21语无项目识别、hidden 挂起探测与 dialog cancel/Esc 守卫', (t) => {
  const browser = findTestBrowser();
  if (!browser) return t.skip('Chromium unavailable');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11-pro6-pm-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));

  const htmlFile = path.join(tmp, 'project-memory-ux.html');
  const pmSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/project-memory.js'), 'utf8');
  const driver = async function () {
    const q = (s) => document.querySelector(s);
    const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
    const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

    let hiddenState = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hiddenState });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hiddenState ? 'hidden' : 'visible') });

    const seenDrafts = [];
    let convCalls = 0;
    let currentConv = null;
    let releaseSave = null;
    const notes = [
      { id: 'n1', source: 'agent', day: '2026-12-20', at: 100, title: 'Rule 1', text: '# Rule 1\nOriginal body' }
    ];

    const ctrl = createProjectMemory({
      language: () => 'ja',
      dateLocale: () => 'ja-JP',
      t: (k) => PROJECT_MEMORY_FALLBACK_COPY[k] || k,
      isPluginMode: () => false,
      conversation: () => { convCalls += 1; return currentConv; },
      openSettings() {},
      request: async (payload) => {
        if (payload.draft) seenDrafts.push(payload.draft);
        if (payload.action === 'edit') {
          await new Promise((r) => { releaseSave = r; });
          notes[0].text = payload.text;
        }
        return {
          ok: true,
          enabled: true,
          scopeKind: payload.draft?.kind === 'standalone' ? 'standalone' : 'project',
          project: payload.draft?.name || 'LocalProj',
          workspacePath: '/tmp/proj',
          notes
        };
      }
    });

    q('#right-input').focus();
    ctrl.sync();
    await tick(40);
    assert(seenDrafts.length >= 1, 'split pane focused draft must resolve instead of returning null');
    const rightDraft = seenDrafts[seenDrafts.length - 1];
    assert(rightDraft.kind === 'standalone' && rightDraft.name === 'プロジェクトなし', 'Japanese No Project via data-agy-original-aria-label must be recognized as standalone');

    q('#third-input').focus();
    ctrl.sync();
    await tick(40);
    const thirdDraft = seenDrafts[seenDrafts.length - 1];
    assert(thirdDraft.kind === 'standalone' && thirdDraft.name === 'Kein Projekt', 'German No Project via icon structure (no leading icon + trailing chevron) must be recognized as standalone');

    q('#left-input').focus();
    ctrl.sync();
    await tick(40);
    const leftDraft = seenDrafts[seenDrafts.length - 1];
    assert(leftDraft.kind === 'project' && leftDraft.name === 'AlphaRepo', 'pane with project-icon must remain project scope');

    currentConv = 'conv-ux-1';
    ctrl.sync();
    await tick(40);

    const manageBtn = [...q('#ag-ws-memory-setting').querySelectorAll('button')].find((b) => b.textContent === 'Manage memory');
    assert(manageBtn && !manageBtn.disabled, 'manage button should be enabled');
    manageBtn.focus();
    manageBtn.click();
    await tick(40);

    const dialog = q('dialog.ag-ws-memory');
    assert(dialog && dialog.open, 'dialog should be open');

    hiddenState = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(40);
    const convCallsWhileHiddenStart = convCalls;
    await tick(420);
    assert(convCalls === convCallsWhileHiddenStart, '300ms scope probe must pause while document.hidden is true');

    hiddenState = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(360);
    assert(convCalls > convCallsWhileHiddenStart, '300ms scope probe must resume when document becomes visible');

    const findDetailBtn = (txt) => [...dialog.querySelectorAll('.ag-ws-detail button')].find((b) => b.textContent === txt);
    findDetailBtn('Edit').click();
    const ta = dialog.querySelector('.ag-ws-edit');
    assert(ta, 'textarea should appear in edit mode');
    ta.value = '# Rule 1\nUnsaved draft';

    const editCancelEv = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(editCancelEv);
    assert(editCancelEv.defaultPrevented === true, 'cancel in edit mode must be prevented');
    assert(dialog.open === true, 'dialog must remain open after first Esc/cancel in edit mode');
    assert(!dialog.querySelector('.ag-ws-edit') && dialog.querySelector('.ag-ws-note-body'), 'edit mode must exit back to preview');

    findDetailBtn('Delete').click();
    assert(findDetailBtn('Confirm deletion'), 'confirm deletion button should appear');
    const delCancelEv = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(delCancelEv);
    assert(delCancelEv.defaultPrevented === true, 'cancel in delete confirm mode must be prevented');
    assert(dialog.open === true && !findDetailBtn('Confirm deletion') && findDetailBtn('Delete'), 'delete confirm mode must exit back to preview');

    findDetailBtn('Edit').click();
    dialog.querySelector('.ag-ws-edit').value = '# Rule 1\nSaving now';
    findDetailBtn('Save').click();
    await tick(20);
    assert(typeof releaseSave === 'function', 'save should be busy in flight');

    const busyCancelEv = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(busyCancelEv);
    assert(busyCancelEv.defaultPrevented === true && dialog.open === true, 'dialog must refuse cancel/close while busy saving');
    dialog.querySelector('header button').click();
    assert(dialog.open === true, 'close button must not close dialog while busy saving');

    releaseSave();
    await tick(40);
    assert(dialog.querySelector('.ag-ws-note-body').textContent.includes('Saving now'), 'saved content should render after save completes');

    dialog.querySelector('header button').click();
    await tick(20);
    assert(!q('dialog.ag-ws-memory'), 'dialog should close when idle');
    assert(document.activeElement === manageBtn, 'focus must return to trigger button on dialog close');

    ctrl.dispose();
  };

  const markup = `<!doctype html><meta charset="utf-8"><body>
    <div data-pane-id="pane-left">
      <input id="left-input" type="text">
      <button data-testid="project-selector-trigger" aria-label="Select project, current: AlphaRepo">
        <span data-project-icon="true"></span><span class="truncate">AlphaRepo</span><svg width="12" height="12"></svg>
      </button>
      <button data-testid="location-selector-trigger" aria-label="Local">Local</button>
    </div>
    <div data-pane-id="pane-right">
      <input id="right-input" type="text">
      <button data-testid="project-selector-trigger" aria-label="プロジェクトを選択、現在: プロジェクトなし" data-agy-original-aria-label="Select project, current: No Project">
        <span class="truncate">プロジェクトなし</span><svg width="12" height="12"></svg>
      </button>
      <button data-testid="location-selector-trigger" aria-label="ローカル" data-agy-original-aria-label="Local">ローカル</button>
    </div>
    <div data-pane-id="pane-third">
      <input id="third-input" type="text">
      <button data-testid="project-selector-trigger" aria-label="Projekt wählen">
        <span class="truncate">Kein Projekt</span><svg width="12" height="12"></svg>
      </button>
      <button data-testid="location-selector-trigger" aria-label="Lokal">Lokal</button>
    </div>
    <section id="agent-permissions"></section>
    <script>${pmSrc}\n;(${driver.toString()})().then(() => { document.body.textContent = 'PM_R11_12_PASSED'; }).catch((e) => { document.body.textContent = 'FAIL ' + e.stack; });</script>
  </body>`;
  fs.writeFileSync(htmlFile, markup, 'utf8');

  const run = spawnSync(
    browser,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=6000', '--dump-dom', pathToFileURL(htmlFile).href],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 }
  );
  assert.match(run.stdout || '', /<body>PM_R11_12_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-800));
});
