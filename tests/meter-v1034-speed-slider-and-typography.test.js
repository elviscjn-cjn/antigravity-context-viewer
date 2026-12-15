'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const speedCompareMod = require('../src/renderer/model-speed-compare');
const ROOT = path.resolve(__dirname, '..');

function createMockDom(viewportWidth = 1860) {
  const winListeners = new Map();
  let rafSeq = 1;
  const rafQueue = new Map();

  class MockClassList {
    constructor(el) { this.el = el; }
    _list() { return String(this.el._attrs.class || '').split(/\s+/).filter(Boolean); }
    _save(arr) { this.el._attrs.class = Array.from(new Set(arr)).join(' '); }
    add(...cls) { this._save([...this._list(), ...cls]); }
    remove(...cls) { const rm = new Set(cls); this._save(this._list().filter((c) => !rm.has(c))); }
    toggle(c, force) {
      const has = this._list().includes(c);
      const next = force !== undefined ? Boolean(force) : !has;
      if (next) this.add(c);
      else this.remove(c);
      return next;
    }
    contains(c) { return this._list().includes(c); }
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  class MockEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = doc;
      this._attrs = {};
      this.children = [];
      this.parentElement = null;
      this._text = '';
      this._innerHTML = '';
      this.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = String(v); },
        getPropertyValue(k) { return this._props[k] || ''; },
        removeProperty(k) { delete this._props[k]; }
      };
      this.hidden = false;
      this.value = '';
      this.checked = false;
      this.clientWidth = viewportWidth;
      this.offsetWidth = 120;
      this.offsetHeight = 28;
      this._listeners = new Map();
      this.classList = new MockClassList(this);
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v || ''); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this._attrs.class = String(v || ''); }
    get firstChild() { return this.children[0] || null; }
    get textContent() {
      if (this.children.length) return (this._text || '') + this.children.map((c) => c.textContent).join('');
      return this._text;
    }
    set textContent(v) {
      this.children = [];
      this._innerHTML = '';
      this._text = String(v == null ? '' : v);
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html == null ? '' : html);
      this.children = [];
      this._text = '';
      parseHtml(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(k, v) {
      this._attrs[String(k)] = String(v);
      if (k === 'value') this.value = String(v);
      if (k === 'checked') this.checked = true;
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
    removeAttribute(k) { delete this._attrs[k]; }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentElement) ch.parentElement.removeChild(ch);
      ch.parentElement = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      if (!ch) return ch;
      if (ch.parentElement) ch.parentElement.removeChild(ch);
      ch.parentElement = this;
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i >= 0) this.children.splice(i, 0, ch);
      else this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const i = this.children.indexOf(ch);
      if (i >= 0) { this.children.splice(i, 1); ch.parentElement = null; }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(n) {
      let cur = n;
      while (cur) { if (cur === this) return true; cur = cur.parentElement; }
      return false;
    }
    matches(sel) { return matchSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) { if (matchSelector(cur, sel)) return cur; cur = cur.parentElement; }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn) {
      if (!this._listeners.has(t)) this._listeners.set(t, new Set());
      this._listeners.get(t).add(fn);
    }
    removeEventListener(t, fn) { this._listeners.get(t)?.delete(fn); }
    dispatchEvent(ev) {
      const event = {
        type: ev?.type || 'click',
        target: ev?.target || this,
        currentTarget: this,
        clientX: ev?.clientX ?? 0,
        clientY: ev?.clientY ?? 0,
        bubbles: ev?.bubbles !== false,
        stopPropagation() { this._stopped = true; },
        preventDefault() { this._prevented = true; },
        ...ev
      };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const set = cur._listeners.get(event.type);
        if (set) for (const fn of Array.from(set)) fn(event);
        if (event._stopped || !event.bubbles) break;
        cur = cur.parentElement;
      }
      return true;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: this.clientWidth || viewportWidth, bottom: 400, width: this.clientWidth || viewportWidth, height: 400 };
    }
    focus() {}
  }

  function parseHtml(root, html, doc) {
    const re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)((?:\s+[^<>'"=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    const voids = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'line', 'circle', 'rect', 'polygon', 'polyline', 'path', 'stop']);
    const stack = [root];
    let m;
    while ((m = re.exec(html)) !== null) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName === closeTag) { stack.length = i; break; }
        }
      } else if (m[2]) {
        const tag = m[2];
        const attrStr = m[3] || '';
        const selfClose = Boolean(m[4]) || voids.has(tag.toLowerCase());
        const node = new MockEl(tag, doc);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const av = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
          node.setAttribute(am[1], decodeEntities(av));
        }
        top.appendChild(node);
        if (!selfClose) stack.push(node);
      } else if (m[5]) {
        const txt = decodeEntities(m[5]);
        if (txt) top._text = (top._text || '') + txt;
      }
    }
  }

  function matchPart(el, rawPart) {
    let p = rawPart.trim();
    if (!p) return false;
    const tagMatch = /^[a-zA-Z0-9_-]+/.exec(p);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      p = p.slice(tagMatch[0].length);
    }
    while (p.length) {
      if (p[0] === '.') {
        const m = /^\.([a-zA-Z0-9_-]+)/.exec(p);
        if (!m || !el.classList.contains(m[1])) return false;
        p = p.slice(m[0].length);
      } else if (p[0] === '#') {
        const m = /^#([a-zA-Z0-9_-]+)/.exec(p);
        if (!m || el.id !== m[1]) return false;
        p = p.slice(m[0].length);
      } else if (p[0] === '[') {
        const m = /^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(p);
        if (!m) return false;
        const k = m[1];
        const v = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
        if (!el.hasAttribute(k)) return false;
        if (v !== undefined && el.getAttribute(k) !== v) return false;
        p = p.slice(m[0].length);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchSingle(el, rawSel) {
    const sel = rawSel.trim();
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (!matchPart(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      let found = false;
      while (cur) {
        if (matchPart(cur, parts[i])) { found = true; cur = cur.parentElement; break; }
        cur = cur.parentElement;
      }
      if (!found) return false;
    }
    return true;
  }

  function matchSelector(el, selector) {
    return String(selector || '').split(',').some((s) => matchSingle(el, s));
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return new MockEl(tag, doc); },
    getElementById(id) {
      return this.head.querySelector(`#${id}`) || this.body.querySelector(`#${id}`) || null;
    }
  };
  doc.head = new MockEl('head', doc);
  doc.body = new MockEl('body', doc);
  doc.documentElement = new MockEl('html', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: viewportWidth,
    innerHeight: 1200,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); }
  };
  doc.defaultView = win;

  const flushRafs = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
  };

  return { doc, win, flushRafs, getPendingRafCount: () => rafQueue.size };
}

function buildMultiDaySamplesWithOutlier() {
  const models = [
    { name: 'Gemini 4 Neon (High)', effort: 'High', baseTps: 145, baseTtft: 1.1 },
    { name: 'Gemini 4 Carbon (Medium)', effort: 'Medium', baseTps: 185, baseTtft: 0.85 },
    { name: 'Claude Opus 4.6 (High)', effort: 'High', baseTps: 88, baseTtft: 2.0 },
    { name: 'GPT-5.3 Codex (Low)', effort: 'Low', baseTps: 118, baseTtft: 1.4 }
  ];
  const days = [
    '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
    '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08',
    '2026-12-09', '2026-12-10'
  ];
  const records = [];
  let seq = 1;
  for (let di = 0; di < days.length; di++) {
    const date = days[di];
    for (let mi = 0; mi < models.length; mi++) {
      const m = models[mi];
      // 后半段日期速率更高，方便验证拖拽缩短区间时排行榜数值实时变化
      const dayBoost = di >= 5 ? 1.35 : 0.82;
      for (let k = 0; k < 2; k++) {
        const streamingTps = Number((m.baseTps * dayBoost * (0.94 + k * 0.08)).toFixed(1));
        const ttftSec = Number((m.baseTtft * (di >= 5 ? 0.82 : 1.18)).toFixed(2));
        const outputTokens = 480 + k * 140;
        const streamingSec = Number((outputTokens / streamingTps).toFixed(2));
        const durationSec = Number((ttftSec + streamingSec).toFixed(2));
        records.push({
          callId: `v1034-${seq++}`, costUSD: .001*(mi+1), isPriced:true,
          source: k === 0 ? 'desktop' : 'cli',
          accountScopeKey: 'acct_main',
          model: m.name,
          effort: m.effort,
          date,
          timestamp: Date.parse(`${date}T${String(9 + mi * 3 + k).padStart(2, '0')}:20:00Z`),
          inputTokens: 8000 + di * 6000,
          cacheReadTokens: 12000 + k * 16000,
          outputTokens,
          ttftSec,
          streamingSec,
          durationSec,
          streamingTps,
          tps: Number((outputTokens / durationSec).toFixed(1))
        });
      }
    }
  }
  // 注入 30000 tok/s 极端离群样本（流式速度字段），验证稳健坐标轴不会把正常曲线压扁
  records.push({
    callId: 'v1034-outlier-30000',
    source: 'desktop',
    accountScopeKey: 'acct_main',
    model: 'Gemini 4 Carbon (Medium)',
    effort: 'Medium',
    date: '2026-12-10',
    timestamp: Date.parse('2026-12-10T18:00:00Z'),
    inputTokens: 12000,
    outputTokens: 600,
    ttftSec: 0.7,
    streamingSec: 0.02,
    durationSec: 0.72,
    streamingTps: 30000,
    tps: 833.3
  });
  return records;
}

test('1. 日期、模型与主卡片三层布局', () => {
  const { doc, win } = createMockDom(1860);
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMultiDaySamplesWithOutlier(),
    filters: { dateRange: 'all', todayStr: '2026-12-10' }
  });

  const rootEl = host.querySelector('[data-ag-model-speed-compare="true"]');
  assert.equal(rootEl.querySelectorAll('[data-stage-view]').length,8);
  const layers = Array.from(rootEl.children);
  ['date-bar','dock','stage-card'].forEach((part,i)=>assert.equal(layers[i].getAttribute('data-spd-'+part),'true'));
  assert.equal(rootEl.querySelector('[data-spd-deep-shell]'), null);
  assert.ok(layers[2].querySelector('[data-spd-hero]'));

  cmp.destroy();
});

test('2. 滑块 0ms 连续亚像素浮点跟手（每 4px 平滑变化不跳格）+ 未松手 mid-drag 实时联动下方排行与图表且零重建 dateBarEl', () => {
  const { doc, win, flushRafs } = createMockDom(1000);
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  let commitCalls = 0;
  const previewHistory = [];
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMultiDaySamplesWithOutlier(),
    filters: { dateRange: 'all', todayStr: '2026-12-10' },
    onDatePreview: (p) => previewHistory.push(p),
    onDateFilterChange: () => { commitCalls += 1; }
  });

  const dateBarEl = host.querySelector('[data-spd-date-bar="true"]');
  const hEnd = host.querySelector('[data-spd-date-handle="end"]');
  const railEl = host.querySelector('.ag-spd-date-rail');
  assert.ok(dateBarEl && hEnd && railEl);
  railEl.clientWidth = 1000;

  const initialCallsText = host.querySelector('[data-spd-kpi-calls="true"]').textContent;
  const initialSpeedText = host.querySelector('[data-spd-kpi-speed="true"]').textContent;

  // 按住终点手柄，从 1000px 每次移动 4px 连续向左拖动（测试亚像素连续跟手，而非 100px 整天跳格）
  hEnd.dispatchEvent({ type: 'pointerdown', clientX: 1000, button: 0, pointerId: 7 });
  const observedX = [];
  for (let x = 996; x >= 972; x -= 4) {
    win.dispatchEvent({ type: 'pointermove', clientX: x, pointerId: 7 });
    const m = /translate3d\(([-\d.]+)px/.exec(String(hEnd.style.transform || ''));
    assert.ok(m, `clientX=${x} 时手柄必须输出像素 translate3d`);
    observedX.push(Number(m[1]));
  }
  for (let i = 1; i < observedX.length; i++) {
    const step = observedX[i - 1] - observedX[i];
    assert.ok(Math.abs(step - 4) < 0.05, `每移动 4px 手柄位移应精准连续跟手（~4px），实测 ${step}`);
  }

  // 继续拖动到中段 450px（对应 2026-12-05，尚未松手！），刷新 rAF 后断言下方排行与图表已实时更新
  win.dispatchEvent({ type: 'pointermove', clientX: 450, pointerId: 7 });
  flushRafs();

  assert.equal(host.querySelector('[data-spd-date-bar="true"]'), dateBarEl, '拖动过程中严禁重建 dateBarEl');
  assert.equal(host.querySelector('[data-spd-date-handle="end"]'), hEnd, '拖动过程中严禁销毁正在拖拽的手柄节点');
  assert.equal(commitCalls, 0, '拖动尚未松手前不得触发 onDateFilterChange 全量提交');
  assert.ok(previewHistory.length >= 1, '拖动跨越日期刻度时必须触发实时预览回调');

  const midCallsText = host.querySelector('[data-spd-kpi-calls="true"]').textContent;
  const midSpeedText = host.querySelector('[data-spd-kpi-speed="true"]').textContent;
  assert.notEqual(midCallsText, initialCallsText, 'mid-drag 未松手时下方 KPI 调用总数必须已实时更新');
  assert.notEqual(midSpeedText, initialSpeedText, 'mid-drag 未松手时下方 KPI 极速模型速率必须已实时更新');
  assert.equal(cmp.getState().meta.effectiveEndDate, '2026-12-05', 'mid-drag 状态应已实时过滤至 2026-12-05');
  assert.ok(host.querySelector('[data-spd-workspace="true"][data-spd-view="leaderboard"]'), 'mid-drag 期间下方对比图表必须保持展开并已实时刷新');

  // 松手后触发唯一一次 onDateFilterChange，并释放全局监听
  win.dispatchEvent({ type: 'pointerup', clientX: 450, pointerId: 7 });
  assert.equal(commitCalls, 1, '松手后必须恰好触发一次 onDateFilterChange');
  assert.equal(host.querySelector('[data-spd-date-handle="end"]'), hEnd, '松手不得销毁手柄节点');

  cmp.destroy();
});

test('3. 字体统一无新宋体、1860px 八视图1:1 viewBox、30000 tok/s离群稳健坐标轴与平滑贝塞尔密度曲线、零内部双滚动条', () => {
  const { doc, win } = createMockDom(1860);
  const host = doc.createElement('div');
  host.clientWidth = 1860;
  doc.body.appendChild(host);

  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMultiDaySamplesWithOutlier(),
    filters: { dateRange: 'all', todayStr: '2026-12-10' }
  });

  // 1) CSS 字体栈合规验证（无衬线 + 中文等宽回退 + 零新宋体 + 移除 .is-dragging 对 .ag-spd-bar-fill 的禁用）
  const cssText = doc.getElementById('ag-model-speed-compare-styles')?.textContent || '';
  assert.match(cssText, /"PingFang SC",\s*"Hiragino Sans GB",\s*"Microsoft YaHei UI",\s*"Microsoft YaHei"/, '主字体栈必须包含现代中文无衬线回退');
  const monoCss = cssText.match(/\.ag-spd-mono\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.match(monoCss, /Microsoft YaHei UI/, '.ag-spd-mono 必须补齐现代中文字体回退以消灭 NSimSun');
  const draggingCss = cssText.match(/\.ag-spd-root\.is-dragging\s+[^{]+\{[\s\S]*?\}/)?.[0] || '';
  assert.doesNotMatch(draggingCss, /\.ag-spd-bar-fill/, '.is-dragging 严禁再禁用 .ag-spd-bar-fill 的平滑动画');
  assert.doesNotMatch(cssText, /NSimSun|SimSun/i, '样式中严禁出现新宋体/宋体');
  for (const vid of speedCompareMod.ALL_VIEW_IDS) {
    cmp.setView(vid);
    const card = host.querySelector(`[data-spd-view="${vid}"]`);
    assert.ok(card, `视图 ${vid} 必须渲染`);
    assert.doesNotMatch(card.innerHTML, /overflow-y:\s*auto/i, `视图 ${vid} 严禁保留内部 overflow-y: auto 嵌套双滚动条`);

    if (['quadrant','cost','crossover','matrix','ctxscale'].includes(vid)) {
      const svg = card.querySelector('.ag-spd-chart');
      assert.ok(svg,vid);
      assert.equal(Number(svg.getAttribute('viewBox').split(' ')[2]), svg.parentElement.getBoundingClientRect().width);
      if (vid === 'matrix') assert.ok(svg.querySelectorAll('path').some(p=>p.getAttribute('d').includes(' C ')));
    }
  }
  // 4) 校验稳健分位纯函数边界
  const bounded = speedCompareMod.computeRobustUpperBound([80, 90, 100, 110, 120, 130, 140, 150, 160, 30000], 155);
  assert.ok(bounded > 180 && bounded < 600, `computeRobustUpperBound 应拦截单点离群值，实测 ${bounded}`);

  cmp.destroy();
});

test('4. 真实无头 Chromium（1860px 宽屏）校验 八视图 SVG 渲染字体物理像素高度 10.5px~12.5px 且零等比放大畸变', async (t) => {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  const browserPath = candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实渲染字号检查');
    return;
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1034-font-'));
  const recordsJson = JSON.stringify(buildMultiDaySamplesWithOutlier());
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 16px; background: #0D0E12; color: #F2F3F7; box-sizing: border-box; }
    #host { width: 1860px; }
  </style>
  <script src="/model-speed-compare.js"></script>
</head>
<body>
  <div id="host"></div>
  <script>
    window.__records = ${recordsJson};
    window.__cmp = window.AGModelSpeedCompare.mount(document.getElementById('host'), {
      records: window.__records,
      theme: 'dark',
      lang: 'zh-CN',
      filters: { dateRange: 'all', todayStr: '2026-12-10' }
    });
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (String(req.url || '') === '/model-speed-compare.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/model-speed-compare.js'), 'utf8'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const pageUrl = `http://127.0.0.1:${server.address().port}/`;

  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--window-size=1920,1200',
    `--user-data-dir=${userDataDir}`,
    pageUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  let ws = null;
  const cleanup = async () => {
    try {
      if (ws?.readyState === 1) ws.send(JSON.stringify({ id:99999, method:'Browser.close' }));
      if (proc.exitCode === null) {
        await new Promise(resolve => {
          const timer = setTimeout(() => proc.kill(), 3500);
          proc.once('exit', () => { clearTimeout(timer); resolve(); });
        });
      }
    } finally {
      ws?.close();
      server.closeAllConnections();
      server.close();
      fs.rmSync(userDataDir, { recursive:true, force:true, maxRetries:10, retryDelay:150 });
    }
  };

  try {
    const wsBrowserUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('CDP startup timeout')), 15000);
      proc.stderr.on('data', (d) => {
        buf += d.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      });
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome exited ${code}`)); });
    });
    const cdpPort = new URL(wsBrowserUrl).port;
    let targetWs = null;
    for (let i = 0; i < 40; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(2500) })).json();
        const found = list.find((item) => item.type === 'page' && String(item.url || '').startsWith(pageUrl));
        if (found?.webSocketDebuggerUrl) { targetWs = found.webSocketDebuggerUrl; break; }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(targetWs, '必须连接页面 CDP');

    ws = new WebSocket(targetWs);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
    });
    const evalJs = (expr) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve: (r) => resolve(r?.result?.value), reject });
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
    });

    for (let i = 0; i < 50; i++) {
      const ok = await evalJs('Boolean(window.__cmp)').catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 60));
    }

    const metrics = await evalJs(`(async () => {
      const out = [];
      for (const vid of window.AGModelSpeedCompare.ALL_VIEW_IDS) {
        window.__cmp.setView(vid);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const card = document.querySelector('[data-spd-view="' + vid + '"]');
        const svg = card ? card.querySelector('.ag-spd-chart') : null;
        if (!svg) continue;
        const rect = svg.getBoundingClientRect();
        const vb = (svg.getAttribute('viewBox') || '').trim().split(/\\s+/).map(Number);
        const scale = vb[2] > 0 ? rect.width / vb[2] : 1;
        const texts = Array.from(svg.querySelectorAll('text'));
        const fontHeights = texts.map((t) => {
          const fs = parseFloat(getComputedStyle(t).fontSize || t.getAttribute('font-size') || '11');
          return Number((fs * scale).toFixed(2));
        }).filter((n) => n > 0);
        out.push({
          vid,
          vbW: vb[2],
          renderedW: Number(rect.width.toFixed(1)),
          scale: Number(scale.toFixed(3)),
          minFontPx: fontHeights.length ? Math.min(...fontHeights) : null,
          maxFontPx: fontHeights.length ? Math.max(...fontHeights) : null
        });
      }
      return out;
    })()`);

    assert.ok(Array.isArray(metrics) && metrics.length === 5, '必须实测所有 SVG 视图');
    for (const m of metrics) {
      assert.ok(m.scale <= 1.08 && m.scale >= 0.92, `视图 ${m.vid} 发生缩放畸变: scale=${m.scale} (vbW=${m.vbW}, renderedW=${m.renderedW})`);
      if (m.minFontPx !== null) {
        assert.ok(m.minFontPx >= 10.5 && m.maxFontPx <= 12.5, `视图 ${m.vid} SVG 实际物理字号越界: [${m.minFontPx}px, ${m.maxFontPx}px]`);
      }
    }
  } finally {
    await cleanup();
  }
});
