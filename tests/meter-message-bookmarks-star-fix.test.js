'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const ROOT_DIR = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav'));
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');
const { openTestBrowser } = require('./isolated-browser');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(String(key)) ? map.get(String(key)) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    }
  };
}

function createRealisticFakeDom() {
  function parseAttrSelector(selector) {
    const m = String(selector).match(/^\[([A-Za-z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
    if (!m) return null;
    return { name: m[1], value: m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]) };
  }

  function matchesSimple(el, selector) {
    const sel = String(selector || '').trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) {
      const classes = String(el.className || '').split(/\s+/).filter(Boolean);
      return classes.includes(sel.slice(1));
    }
    if (sel.startsWith('[')) {
      const attr = parseAttrSelector(sel);
      if (!attr) return false;
      const val = el.getAttribute(attr.name);
      if (val == null) return false;
      return attr.value === undefined ? true : val === attr.value;
    }
    return String(el.tagName || '').toUpperCase() === sel.toUpperCase();
  }

  class FakeElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.id = '';
      this.className = '';
      this.type = '';
      this.hidden = false;
      this.value = '';
      this._innerHTML = '';
      this._textContent = '';
      this.style = {};
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
    }

    get parentElement() {
      return this.parentNode;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(v) {
      this._innerHTML = String(v == null ? '' : v);
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return [this._textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join('');
    }

    set textContent(v) {
      this._textContent = String(v == null ? '' : v);
    }

    setAttribute(name, value) {
      const key = String(name);
      const val = String(value);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'type') this.type = val;
      if (key === 'value') this.value = val;
    }

    getAttribute(name) {
      const key = String(name);
      if (this.attrs.has(key)) return this.attrs.get(key);
      if (key === 'id' && this.id) return this.id;
      if (key === 'class') return this.className;
      return null;
    }

    removeAttribute(name) {
      this.attrs.delete(String(name));
    }

    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    addEventListener(type, fn, useCapture = false) {
      const key = `${type}:${useCapture ? 'capture' : 'bubble'}`;
      if (!this.listeners.has(key)) this.listeners.set(key, []);
      this.listeners.get(key).push(fn);
    }

    removeEventListener(type, fn, useCapture = false) {
      const key = `${type}:${useCapture ? 'capture' : 'bubble'}`;
      const list = this.listeners.get(key);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }

    dispatchEvent(event) {
      const evt = event || {};
      evt.target = evt.target || this;
      if (typeof evt.preventDefault !== 'function') evt.preventDefault = () => { evt.defaultPrevented = true; };
      if (typeof evt.stopPropagation !== 'function') evt.stopPropagation = () => { evt.propagationStopped = true; };
      const chain = [];
      let cur = this;
      while (cur) {
        chain.push(cur);
        cur = cur.parentNode;
      }
      const docCapture = this.ownerDocument.listeners.get(`${evt.type}:capture`) || [];
      for (const fn of docCapture.slice()) {
        if (evt.propagationStopped) break;
        fn(evt);
      }
      for (let i = chain.length - 1; i >= 0 && !evt.propagationStopped; i -= 1) {
        const fns = chain[i].listeners.get(`${evt.type}:capture`) || [];
        for (const fn of fns.slice()) fn(evt);
      }
      for (let i = 0; i < chain.length && !evt.propagationStopped; i += 1) {
        const fns = chain[i].listeners.get(`${evt.type}:bubble`) || [];
        for (const fn of fns.slice()) fn(evt);
      }
      if (!evt.propagationStopped) {
        const docBubble = this.ownerDocument.listeners.get(`${evt.type}:bubble`) || [];
        for (const fn of docBubble.slice()) fn(evt);
      }
      return evt;
    }

    click() {
      return this.dispatchEvent({ type: 'click' });
    }

    matches(selector) {
      const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((part) => matchesSimple(this, part));
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((part) => matchesSimple(ch, part))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body) || find(doc.documentElement);
    },
    querySelectorAll(selector) {
      return doc.body ? doc.body.querySelectorAll(selector) : [];
    },
    querySelector(selector) {
      return doc.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn, useCapture = false) {
      const key = `${type}:${useCapture ? 'capture' : 'bubble'}`;
      if (!doc.listeners.has(key)) doc.listeners.set(key, []);
      doc.listeners.get(key).push(fn);
    },
    removeEventListener(type, fn, useCapture = false) {
      const key = `${type}:${useCapture ? 'capture' : 'bubble'}`;
      const list = doc.listeners.get(key);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('宿主气泡阻断冒泡时捕获阶段仍能收藏星标、写入楼层预览、同步 aria-pressed 且不触发宿主点击', () => {
  const doc = createRealisticFakeDom();
  const storage = createMemoryStorage();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'sess-capture-1');

  const msg = doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  msg.textContent = '验证捕获阶段收藏与阻断冒泡的提问';
  let hostBubbleClicks = 0;
  msg.addEventListener('click', (ev) => {
    hostBubbleClicks += 1;
    ev.stopPropagation();
  });

  conv.appendChild(msg);
  doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    observeChatDom: false,
    getCurrentSessionId: () => 'sess-capture-1'
  });
  ctrl.start();
  ctrl.flushIncrementalQueue();

  const star = msg.querySelector('.ag-msg-star');
  assert.ok(star, '消息节点应挂载星标按钮');

  const ev = star.click();
  assert.equal(ev.defaultPrevented, true, '点击星标应 preventDefault');
  assert.equal(hostBubbleClicks, 0, '点击星标不应穿透触发宿主气泡点击');

  const bms = ctrl.getBookmarks('sess-capture-1');
  assert.equal(bms.length, 1, '即使宿主节点拦截冒泡，星标仍应成功写入书签');
  assert.ok(bms[0].preview.includes('验证捕获阶段收藏与阻断冒泡的提问'), '书签应提取宿主消息正文作为预览');
  assert.ok(star.className.includes('is-active'));
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.ok(star.innerHTML.includes('fill="currentColor"'));

  star.click();
  assert.equal(ctrl.getBookmarks('sess-capture-1').length, 0);
  assert.ok(!star.className.includes('is-active'));
  assert.equal(star.getAttribute('aria-pressed'), 'false');

  ctrl.dispose();
});

test('启动时会话 ID 延迟就绪、切换会话复用 DOM 与 React 擦除星标后均可动态解析与自愈', () => {
  const doc = createRealisticFakeDom();
  const storage = createMemoryStorage();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');

  const msg = doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  msg.textContent = '复用 DOM 的消息节点';
  conv.appendChild(msg);
  doc.body.appendChild(conv);

  let activeSessionId = '';
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    observeChatDom: false,
    getCurrentSessionId: () => activeSessionId
  });
  ctrl.start();
  ctrl.flushIncrementalQueue();

  activeSessionId = 'sess-A';
  conv.setAttribute('data-cascade-id', 'sess-A');
  const star = msg.querySelector('.ag-msg-star');
  assert.ok(star);
  assert.equal(star.getAttribute('data-ag-cascade-id'), null, '原生消息星标不应静态写死动态会话 ID');

  star.click();
  assert.equal(ctrl.getBookmarks('sess-A').length, 1, '延迟就绪后点击星标应写入 sess-A');
  assert.ok(star.className.includes('is-active'));

  ctrl.openBookmarksPanel();
  assert.ok(ctrl.getMarkup().bookmarks.includes('复用 DOM 的消息节点'));
  activeSessionId = 'sess-B';
  conv.setAttribute('data-cascade-id', 'sess-B');
  ctrl.syncSessionScope('sess-B');

  assert.ok(!star.className.includes('is-active'), '切入未收藏的 sess-B 后星标不应错亮');
  assert.ok(!ctrl.getMarkup().bookmarks.includes('复用 DOM 的消息节点'), '切入 sess-B 后书签抽屉应同步刷新为空');

  star.click();
  assert.equal(ctrl.getBookmarks('sess-B').length, 1, '在 sess-B 点击星标应写入 sess-B 而非旧会话 sess-A');
  assert.equal(ctrl.getBookmarks('sess-A').length, 1, 'sess-A 原书签应保留');

  msg.removeChild(star);
  assert.equal(msg.querySelector('.ag-msg-star'), null);
  const reattached = ctrl.enhanceMessageStars();
  assert.equal(reattached, 1, '丢失星标的消息节点应自动重新挂载');
  const healedStar = msg.querySelector('.ag-msg-star');
  assert.ok(healedStar && healedStar.className.includes('is-active'), '自愈后的星标应保持 sess-B 已收藏激活态');

  ctrl.dispose();
});

test('未点过上下提问（getCurrentStepIndex 返回 null）时 Alt+B / bookmarks.toggle / 抽屉添加按钮均可收藏，且 Esc 关闭抽屉', () => {
  const doc = createRealisticFakeDom();
  const storage = createMemoryStorage();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'sess-kbd-1');

  const msg1 = doc.createElement('div');
  msg1.setAttribute('data-testid', 'user-message');
  msg1.textContent = '第一条提问';
  const msg2 = doc.createElement('div');
  msg2.setAttribute('data-testid', 'user-message');
  msg2.textContent = '第二条提问';
  conv.appendChild(msg1);
  conv.appendChild(msg2);
  doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    observeChatDom: false,
    getCurrentSessionId: () => 'sess-kbd-1',
    getCurrentStepIndex: () => null,
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 0, turnIndex: 1, text: '第一条提问' },
      { role: 'user', stepIndex: 1, turnIndex: 2, text: '第二条提问' }
    ]
  });
  ctrl.start();
  ctrl.flushIncrementalQueue();

  const cmdRes = ctrl.executeCommand('bookmarks.toggle');
  assert.equal(cmdRes.ok, true);
  assert.equal(cmdRes.result.ok, true, 'bookmarks.toggle 在未点上下问时也应自动解析楼层并收藏');
  assert.equal(cmdRes.result.bookmarked, true);
  assert.equal(ctrl.getBookmarks('sess-kbd-1').length, 1);

  const activeStars = doc.querySelectorAll('.ag-msg-star').filter((s) => s.className.includes('is-active'));
  assert.equal(activeStars.length, 1, '命令收藏后页面对应星标应同步点亮');

  ctrl.openBookmarksPanel();
  assert.equal(ctrl.getPaletteState().bookmarksPanelOpen, true);
  assert.ok(ctrl.getMarkup().bookmarks.includes('data-ag-bookmark-add-current="1"'), '书签抽屉应提供快捷添加书签按钮');
  const escHandled = ctrl.handleKeyDown({ key: 'Escape', target: doc.body, preventDefault() {}, stopPropagation() {} });
  assert.equal(escHandled, true);
  assert.equal(ctrl.getPaletteState().bookmarksPanelOpen, false, '按 Esc 应关闭书签抽屉');

  ctrl.dispose();
});

test('真实 Chromium 浏览器 E2E：阻断冒泡的气泡点击星标（含内部 SVG/path）、书签抽屉一键添加/跳转与移除全链路生效', async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium browser');
    return;
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-bm-star-e2e-'));
  const cmdkSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 1120px; height: 820px; background: #14161a; color: #e6ebf2; font-family: system-ui, sans-serif; }
  [data-testid="conversation-view"] { width: 820px; height: 820px; overflow-y: auto; padding: 24px 64px; box-sizing: border-box; }
  [data-testid="user-message"] { margin: 20px 0 320px 0; padding: 14px 18px; border-radius: 12px; background: rgba(255,255,255,0.06); }
</style>
</head>
<body>
  <div data-testid="conversation-view" data-cascade-id="e2e-sess-1">
    <div id="m1" data-testid="user-message"><span>第一条 E2E 用户提问</span></div>
    <div id="m2" data-testid="user-message"><span>第二条 E2E 用户提问</span></div>
  </div>
  <script src="/command-palette-and-nav.js"></script>
  <script>
    window.__jumps = [];
    window.__hostMsgClicks = 0;
    document.getElementById('m1').addEventListener('click', (ev) => {
      window.__hostMsgClicks += 1;
      ev.stopPropagation();
    });
    window.__ctrl = window.__AGCommandPaletteAndNav.createCommandPaletteAndNavController({
      document,
      window,
      lang: 'zh-CN',
      observeChatDom: true,
      getCurrentSessionId: () => 'e2e-sess-1',
      getCurrentStepIndex: () => null,
      getCurrentSessionMessages: () => Array.from(document.querySelectorAll('[data-testid="user-message"]')).map((el, idx) => ({
        role: 'user',
        stepIndex: Number(el.getAttribute('data-ag-step-index') ?? idx),
        turnIndex: idx + 1,
        text: (el.textContent || '').trim()
      })),
      onJumpToMessage: (payload) => { window.__jumps.push(payload); }
    });
    window.__ctrl.start();
    window.__ctrl.flushIncrementalQueue();
    document.body.dataset.ready = '1';
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/command-palette-and-nav.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(cmdkSrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-crash-reporter', '--disable-extensions',
    '--disable-sync', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`,
    '--window-size=1120,820', `${origin}/`
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) {
      await Promise.race([closed, cdp.send('Browser.close').catch(() => { }), delay(500)]);
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
      proc.kill();
      if (process.platform === 'win32') {
        try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { }
      }
      await Promise.race([closed, delay(1000)]);
    }
    proc.unref();
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }); } catch { }
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const port = Number(fs.readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((e) => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium 启动失败');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset?.ready === "1"', 8000);

  const clickCenter = async (selector) => {
    const pt = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    assert.ok(pt && pt.w > 0 && pt.h > 0, `元素不可点击: ${selector}`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    }
  };

  await clickCenter('#m1 .ag-msg-star');
  const afterStar = await cdp.evaluate(`(() => {
    const star = document.querySelector('#m1 .ag-msg-star');
    const bms = window.__ctrl.getBookmarks('e2e-sess-1');
    return {
      count: bms.length,
      preview: bms[0]?.preview || '',
      active: Boolean(star?.classList.contains('is-active')),
      filled: Boolean(star?.innerHTML.includes('fill="currentColor"')),
      hostClicks: window.__hostMsgClicks
    };
  })()`);
  assert.equal(afterStar.count, 1, '即使宿主气泡 stopPropagation，真实点击星标也应收藏成功');
  assert.ok(afterStar.preview.includes('第一条 E2E 用户提问'));
  assert.equal(afterStar.active, true);
  assert.equal(afterStar.filled, true);
  assert.equal(afterStar.hostClicks, 0, '点击星标不得误触发宿主消息 click');

  await clickCenter('[data-ag-nav-action="bookmarks"]');
  const drawerInfo = await cdp.evaluate(`(() => {
    const d = document.querySelector('[data-ag-bookmarks-panel]');
    const row = d ? d.querySelector('.ag-cp-bookmark-row') : null;
    const jump = d ? d.querySelector('.ag-cp-bookmark-jump') : null;
    const rm = d ? d.querySelector('.ag-cp-bookmark-remove') : null;
    const add = d ? d.querySelector('.ag-cp-bookmark-add') : null;
    const measureBtn = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
        scrollH: el.scrollHeight,
        clientH: el.clientHeight,
        whiteSpace: cs.whiteSpace,
        flexShrink: cs.flexShrink
      };
    };
    return {
      open: Boolean(d && !d.hidden),
      rows: d ? d.querySelectorAll('.ag-cp-bookmark-row').length : 0,
      rowBottom: row ? Math.round(row.getBoundingClientRect().bottom) : 0,
      jumpRight: jump ? Math.round(jump.getBoundingClientRect().right) : 0,
      rm: measureBtn(rm),
      add: measureBtn(add)
    };
  })()`);
  assert.equal(drawerInfo.open, true);
  assert.equal(drawerInfo.rows, 1);
  assert.ok(drawerInfo.rm && drawerInfo.add);
  assert.equal(drawerInfo.rm.whiteSpace, 'nowrap', '移除书签按钮必须禁止折行');
  assert.equal(drawerInfo.rm.flexShrink, '0', '移除书签按钮必须 flex-shrink: 0 防止被长标题挤窄');
  assert.ok(drawerInfo.rm.scrollH <= drawerInfo.rm.clientH + 1, `移除书签按钮文字不得垂直溢出 (scrollH=${drawerInfo.rm.scrollH}, clientH=${drawerInfo.rm.clientH})`);
  assert.ok(drawerInfo.rm.scrollW <= drawerInfo.rm.clientW + 1, `移除书签按钮文字不得水平裁切 (scrollW=${drawerInfo.rm.scrollW}, clientW=${drawerInfo.rm.clientW})`);
  assert.ok(drawerInfo.rm.h <= 26 && drawerInfo.rm.bottom <= drawerInfo.rowBottom, '移除书签按钮不得超出单行高度或压过行底分割线');
  assert.ok(drawerInfo.jumpRight <= drawerInfo.rm.left + 1, '左侧书签标题不得与右侧移除书签按钮重叠');
  assert.equal(drawerInfo.add.whiteSpace, 'nowrap', '添加书签按钮必须禁止折行');
  assert.ok(drawerInfo.add.scrollH <= drawerInfo.add.clientH + 1, '添加书签按钮文字不得垂直溢出');

  await clickCenter('[data-ag-bookmarks-panel] .ag-cp-bookmark-jump');
  assert.equal(await cdp.evaluate('window.__jumps.length'), 1, '点击书签条目应触发跳转');

  await clickCenter('[data-ag-nav-action="bookmarks"]');
  await clickCenter('[data-ag-bookmarks-panel] .ag-cp-bookmark-remove');
  const afterRemove = await cdp.evaluate(`({
    count: window.__ctrl.getBookmarks('e2e-sess-1').length,
    active: document.querySelector('#m1 .ag-msg-star').classList.contains('is-active')
  })`);
  assert.equal(afterRemove.count, 0);
  assert.equal(afterRemove.active, false);

  await clickCenter('[data-ag-bookmark-add-current]');
  const afterDrawerAdd = await cdp.evaluate(`({
    count: window.__ctrl.getBookmarks('e2e-sess-1').length,
    activeStars: document.querySelectorAll('.ag-msg-star.is-active').length
  })`);
  assert.equal(afterDrawerAdd.count, 1, '书签抽屉内一键“添加书签”应自动定位当前楼层并收藏');
  assert.equal(afterDrawerAdd.activeStars, 1);

  // 超长书签预览挤压回归验证：在 360px 抽屉内插入 60+ 字超长预览，移除书签按钮仍必须单行零溢出且与标题无重叠
  const longBookmarkCheck = await cdp.evaluate(`(() => {
    const added = window.__ctrl.toggleBookmarkAt({
      cascadeId: 'e2e-sess-1',
      stepIndex: 99,
      preview: '您说允许提交issue和pr，注意附带真实前后对比图，验证超长书签预览下移除书签按钮单行不折行且绝不向下溢出圆角边框'
    });
    window.__ctrl.openBookmarksPanel();
    const d = document.querySelector('[data-ag-bookmarks-panel]');
    const rows = d ? Array.from(d.querySelectorAll('.ag-cp-bookmark-row')) : [];
    const targetRow = rows.find((r) => (r.textContent || '').includes('#99'));
    const jump = targetRow ? targetRow.querySelector('.ag-cp-bookmark-jump') : null;
    const rm = targetRow ? targetRow.querySelector('.ag-cp-bookmark-remove') : null;
    const rowR = targetRow ? targetRow.getBoundingClientRect() : null;
    const jumpR = jump ? jump.getBoundingClientRect() : null;
    const rmR = rm ? rm.getBoundingClientRect() : null;
    const cs = rm ? getComputedStyle(rm) : null;
    const res = {
      found: Boolean(targetRow && jump && rm),
      jumpTruncated: Boolean(jump && jump.scrollWidth > jump.clientWidth),
      jumpRight: jumpR ? Math.round(jumpR.right) : 0,
      rmLeft: rmR ? Math.round(rmR.left) : 0,
      rmW: rmR ? Math.round(rmR.width) : 0,
      rmH: rmR ? Math.round(rmR.height) : 0,
      rmBottom: rmR ? Math.round(rmR.bottom) : 0,
      rowBottom: rowR ? Math.round(rowR.bottom) : 0,
      rmScrollW: rm ? rm.scrollWidth : 0,
      rmClientW: rm ? rm.clientWidth : 0,
      rmScrollH: rm ? rm.scrollHeight : 0,
      rmClientH: rm ? rm.clientHeight : 0,
      whiteSpace: cs ? cs.whiteSpace : '',
      flexShrink: cs ? cs.flexShrink : ''
    };
    if (added && added.bookmark) window.__ctrl.removeBookmark(added.bookmark.id);
    return res;
  })()`);
  assert.equal(longBookmarkCheck.found, true);
  assert.equal(longBookmarkCheck.jumpTruncated, true, '超长书签预览应触发左侧标题文本省略截断');
  assert.equal(longBookmarkCheck.whiteSpace, 'nowrap');
  assert.equal(longBookmarkCheck.flexShrink, '0');
  assert.ok(longBookmarkCheck.rmScrollH <= longBookmarkCheck.rmClientH + 1, `超长预览挤压下移除书签按钮文字不得垂直溢出 (${longBookmarkCheck.rmScrollH}/${longBookmarkCheck.rmClientH})`);
  assert.ok(longBookmarkCheck.rmScrollW <= longBookmarkCheck.rmClientW + 1, `超长预览挤压下移除书签按钮文字不得水平裁切 (${longBookmarkCheck.rmScrollW}/${longBookmarkCheck.rmClientW})`);
  assert.ok(longBookmarkCheck.rmH <= 26 && longBookmarkCheck.rmBottom <= longBookmarkCheck.rowBottom, '移除书签按钮高度不得超过单行或压出底部分割线');
  assert.ok(longBookmarkCheck.jumpRight <= longBookmarkCheck.rmLeft + 1, '超长预览不得覆盖到移除书签按钮区域');
});

test('完整打包产物 lib/meter-renderer.js 真实 Chromium E2E：星标收藏、Alt+B、书签跳转与会话切换同步', async (t) => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-bm-bundle-home-'));
  t.after(() => {
    try { fs.rmSync(homeDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }); } catch { }
  });

  const browser = await openTestBrowser(t, homeDir, () => {
    window.__agBookmarkTestScrollHits = [];
    const origScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      if (this && this.getAttribute && (this.getAttribute('data-testid') === 'user-message' || this.getAttribute('data-ag-step-index') != null)) {
        window.__agBookmarkTestScrollHits.push(this.id || this.getAttribute('data-ag-step-index') || '');
      }
      return origScroll ? origScroll.apply(this, args) : undefined;
    };
  });
  if (!browser) return;

  await browser.waitFor('Boolean(window.__agRsiProductivityCtrls && window.__agRsiProductivityCtrls.cmd && document.getElementById("ag-cmdk-nav-root"))');

  await browser.evaluate(`(() => {
    const main = document.querySelector('.host-main') || document.body;
    const conv = document.createElement('div');
    conv.id = 'e2e-conv';
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-cascade-id', 'bundle-sess-1');
    conv.style.cssText = 'position:relative;width:780px;height:640px;overflow-y:auto;padding:24px 64px;';
    conv.innerHTML = '<div id="bm-msg-1" data-testid="user-message" style="margin:12px 0 180px;padding:12px;">完整包测试提问一</div>'
      + '<div id="bm-msg-2" data-testid="user-message" style="margin:12px 0 180px;padding:12px;">完整包测试提问二</div>';
    main.appendChild(conv);
    window.__agRsiProductivityCtrls.cmd.syncSessionScope('bundle-sess-1');
    return true;
  })()`);

  await browser.waitFor('document.querySelectorAll("#e2e-conv .ag-msg-star").length === 2');

  await browser.click('document.querySelector("#bm-msg-1 .ag-msg-star")');
  const afterStar = await browser.evaluate(`(() => {
    const ctrl = window.__agRsiProductivityCtrls.cmd;
    const star = document.querySelector('#bm-msg-1 .ag-msg-star');
    return {
      bookmarks: ctrl.getBookmarks('bundle-sess-1'),
      active: Boolean(star && star.classList.contains('is-active')),
      pressed: star ? star.getAttribute('aria-pressed') : null
    };
  })()`);
  assert.equal(afterStar.bookmarks.length, 1);
  assert.ok(afterStar.bookmarks[0].preview.includes('完整包测试提问一'));
  assert.equal(afterStar.active, true);
  assert.equal(afterStar.pressed, 'true');

  const jumpRes = await browser.evaluate(`(() => {
    const ctrl = window.__agRsiProductivityCtrls.cmd;
    const bms = ctrl.getBookmarks('bundle-sess-1');
    window.__agBookmarkTestScrollHits.length = 0;
    const r = ctrl.jumpToBookmark(bms[0].id);
    return { ok: r.ok, hits: window.__agBookmarkTestScrollHits.slice(), hasOutline: Boolean(document.getElementById('bm-msg-1').style.outline) };
  })()`);
  assert.equal(jumpRes.ok, true);
  assert.ok(jumpRes.hits.includes('bm-msg-1') || jumpRes.hasOutline, '完整包书签跳转应定位并高亮 #bm-msg-1');

  const afterSwitch = await browser.evaluate(`(() => {
    const conv = document.getElementById('e2e-conv');
    conv.setAttribute('data-cascade-id', 'bundle-sess-2');
    const ctrl = window.__agRsiProductivityCtrls.cmd;
    ctrl.syncSessionScope('bundle-sess-2');
    const star1ActiveInSess2 = document.querySelector('#bm-msg-1 .ag-msg-star').classList.contains('is-active');
    const altBHandled = ctrl.handleKeyDown({ key: 'b', code: 'KeyB', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false, target: document.body, preventDefault() {}, stopPropagation() {} });
    return {
      star1ActiveInSess2,
      altBHandled,
      sess1Count: ctrl.getBookmarks('bundle-sess-1').length,
      sess2Count: ctrl.getBookmarks('bundle-sess-2').length
    };
  })()`);
  assert.equal(afterSwitch.star1ActiveInSess2, false);
  assert.equal(afterSwitch.altBHandled, true);
  assert.equal(afterSwitch.sess1Count, 1);
  assert.equal(afterSwitch.sess2Count, 1);
});
