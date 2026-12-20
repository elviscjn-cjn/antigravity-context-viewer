'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');

const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');
const AGCodeBlockCollapse = require('../src/renderer/code-block-collapse');
const AGContextMenuHub = require('../src/renderer/context-menu-hub');
const SessionExport = require('../lib/meter-session-export');
const fs = require('node:fs');
const { withChrome, pause } = require('./meter-v1034-astra-model-compare-overhaul.test');

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch { }
  }
  return null;
}

test('1. model-speed-compare: computeKDE 记忆化缓存命中、置换不变性、带宽区分与有界 LRU 淘汰', () => {
  AGModelSpeedCompare.clearKdeCache();
  const baseSamples = Array.from({ length: 400 }, (_, i) => 90 + (i % 40) * 2.5 + Math.sin(i) * 3);
  const shuffledSamples = baseSamples.slice().reverse();

  const res1 = AGModelSpeedCompare.computeKDE(baseSamples, 0, 260, 84);
  const s1 = AGModelSpeedCompare.getKdeCacheStats();
  assert.equal(s1.misses, 1);
  assert.equal(s1.hits, 0);
  assert.equal(res1.xs.length, 84);
  assert.equal(res1.ys.length, 84);
  assert.ok(res1.maxY > 0);

  // 同样本与不同排列的等价样本均直接命中缓存，返回同一对象
  const res2 = AGModelSpeedCompare.computeKDE(baseSamples, 0, 260, 84);
  const res3 = AGModelSpeedCompare.computeKDE(shuffledSamples, 0, 260, 84);
  assert.strictEqual(res2, res1, '重复计算应直接复用缓存结果对象');
  assert.strictEqual(res3, res1, '样本顺序变化但不改变分布时应命中同一 KDE 缓存');
  assert.equal(AGModelSpeedCompare.getKdeCacheStats().hits, 2);

  // 显式更换带宽参数或样本微调时必须重新计算
  const resBw = AGModelSpeedCompare.computeKDE(baseSamples, 0, 260, 84, 18);
  assert.notStrictEqual(resBw, res1);
  assert.equal(resBw.bw, 18);
  const resBwHit = AGModelSpeedCompare.computeKDE(baseSamples, 0, 260, 84, 18);
  assert.strictEqual(resBwHit, resBw);

  const mutatedSamples = baseSamples.slice();
  mutatedSamples[0] += 0.25;
  const resMutated = AGModelSpeedCompare.computeKDE(mutatedSamples, 0, 260, 84);
  assert.notStrictEqual(resMutated, res1);

  // 超过缓存上限自动淘汰，size 不超过 maxEntries
  for (let k = 0; k < 80; k += 1) {
    AGModelSpeedCompare.computeKDE([10 + k, 20 + k, 35 + k], 0, 200, 32);
  }
  const statsAfterOverflow = AGModelSpeedCompare.getKdeCacheStats();
  assert.ok(statsAfterOverflow.size <= statsAfterOverflow.maxEntries, 'KDE 缓存必须严格受限于最大条目数');
});

test('2. model-speed-compare（Chromium 实测）: 擂台 KDE 缓存零重算、悬停零回流与隐藏/面板收起自动暂停竞速', async (t) => {
  if (!findBrowserExecutable()) return t.skip('Chrome unavailable');
  const records = [];
  const specs = [
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', effort: 'High', tps: 185, ttft: 2.2 },
    { name: 'Gemini 4 Carbon (High)', key: 'gemini-4-carbon', effort: 'High', tps: 120, ttft: 1.0 },
    { name: 'Gemini 4 Helium (XHigh)', key: 'gemini-4-helium', effort: 'XHigh', tps: 240, ttft: 3.6 }
  ];
  let seq = 0;
  for (const sp of specs) {
    for (let i = 0; i < 16; i += 1) {
      const jitter = ((i % 4) - 1.5) * 0.06;
      const streamingTps = Number((sp.tps * (1 + jitter)).toFixed(1));
      const ttftSec = Number((sp.ttft * (1 + jitter * 0.4)).toFixed(2));
      const outTok = 600;
      const durationSec = Number((ttftSec + outTok / streamingTps).toFixed(3));
      records.push({
        callId: `w2b-${++seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        model: sp.name,
        modelKey: sp.key,
        effort: sp.effort,
        date: `2026-12-${String(1 + (i % 10)).padStart(2, '0')}`,
        timestamp: Date.parse(`2026-12-${String(1 + (i % 10)).padStart(2, '0')}T10:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 2000,
        outputTokens: outTok,
        responseTokens: outTok,
        ttftSec,
        streamingTps,
        durationSec,
        tps: Number((outTok / durationSec).toFixed(1)),
        costUSD: 0.002,
        isPriced: true
      });
    }
  }

  await withChrome(async (c) => {
    const ev = (s) => c.eval(s);
    await ev(`AGModelSpeedCompare.clearKdeCache(); window.records=${JSON.stringify(records)}; mount(records); view('matrix');`);
    await pause(140);

    // 2.1 验证多模型擂台首次绘制后的 KDE 缓存，以及悬停连续扫描零 getBoundingClientRect 回流
    const hoverAndResizeSnap = await ev(`(() => {
      const before = AGModelSpeedCompare.getKdeCacheStats();
      const svg = q('[data-msc-kde-svg]');
      let rectReads = 0;
      const origRect = svg.getBoundingClientRect.bind(svg);
      svg.getBoundingClientRect = () => { rectReads += 1; return origRect(); };
      const r = origRect();
      rectReads = 0;
      for (let step = 0; step < 12; step += 1) {
        svg.dispatchEvent(new PointerEvent('pointermove', {
          clientX: r.left + r.width * (0.2 + step * 0.05),
          clientY: r.top + r.height * 0.4,
          bubbles: true
        }));
      }
      const hoverRectReads = rectReads;
      const afterHover = AGModelSpeedCompare.getKdeCacheStats();

      // 改变容器宽度并触发 resize 重绘 KDE 曲线 -> 样本未变，KDE 曲线应 100% 命中缓存、零新增 misses
      const rootHost = document.getElementById('host') || document.body.firstElementChild;
      rootHost.style.width = '760px';
      window.dispatchEvent(new Event('resize'));
      const afterResize = AGModelSpeedCompare.getKdeCacheStats();
      return { before, afterHover, afterResize, hoverRectReads };
    })()`);

    assert.equal(hoverAndResizeSnap.hoverRectReads, 1, '连续 12 次悬停扫描只允许懒读 1 次 getBoundingClientRect，零高频回流');
    assert.equal(hoverAndResizeSnap.afterHover.misses, hoverAndResizeSnap.before.misses, '悬停扫描绝不重算 KDE');
    assert.equal(hoverAndResizeSnap.afterResize.misses, hoverAndResizeSnap.before.misses, '窗口缩放重绘时样本签名未变，KDE 必须零重算');
    assert.ok(hoverAndResizeSnap.afterResize.hits >= hoverAndResizeSnap.before.hits + 3, '窗口缩放重绘 3 款模型 KDE 应全部命中缓存');

    // 2.2 切换到竞速视图并启动动画，验证 document.hidden 自动暂停
    await ev(`view('crossover'); action('race');`);
    await pause(120);
    assert.equal(await ev(`cmp.getActiveDiagnostics().wfRaceRunning`), true);
    assert.equal(await ev(`cmp.getActiveDiagnostics().hasWfRaf`), true);

    const hiddenSnap = await ev(`(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      return cmp.getActiveDiagnostics();
    })()`);
    assert.equal(hiddenSnap.wfRaceRunning, false, 'document.hidden 时必须自动暂停竞速播放');
    assert.equal(hiddenSnap.hasWfRaf, false, 'document.hidden 时必须释放 rAF');
    assert.equal(hiddenSnap.pausedByVisibility, true);

    // 2.3 恢复可见后重启竞速，模拟面板收起（display: none + resize）自动暂停，并验证 destroy 后监听器归零
    const collapseAndDestroySnap = await ev(`(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      action('race');
      const restarted = cmp.getActiveDiagnostics().wfRaceRunning;
      const rootHost = document.getElementById('host') || document.body.firstElementChild;
      rootHost.style.display = 'none';
      window.dispatchEvent(new Event('resize'));
      const afterCollapse = cmp.getActiveDiagnostics();
      cmp.destroy();
      const afterDestroy = cmp.getActiveDiagnostics();
      return { restarted, afterCollapse, afterDestroy };
    })()`);
    assert.equal(collapseAndDestroySnap.restarted, true);
    assert.equal(collapseAndDestroySnap.afterCollapse.wfRaceRunning, false, '面板收起时必须自动暂停竞速播放');
    assert.equal(collapseAndDestroySnap.afterCollapse.hasWfRaf, false);
    assert.equal(collapseAndDestroySnap.afterDestroy.disposed, true);
    assert.equal(collapseAndDestroySnap.afterDestroy.activeGlobalListeners, 0, 'destroy() 后全局监听器计数必须严格归零');
  });
});

test('3. code-block-collapse: 万行代码块零布局测量快速计数、缓存命中与收起视口锚定保护', () => {
  // 3.1 零分配 countNewlinesFast 准确性与上万行性能
  const bigLines = Array.from({ length: 12000 }, (_, i) => `const row_${i} = ${i} * 2;`);
  const bigText = bigLines.join('\n') + '\n';
  assert.equal(AGCodeBlockCollapse.countNewlinesFast(''), 0);
  assert.equal(AGCodeBlockCollapse.countNewlinesFast('\n'), 0);
  assert.equal(AGCodeBlockCollapse.countNewlinesFast('a\r\nb\r\n'), 2);
  assert.equal(AGCodeBlockCollapse.countNewlinesFast(bigText), 12000);

  let layoutReadCount = 0;
  function makeTrackedEl(tag, ownerDoc) {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      type: '',
      textContent: '',
      style: {},
      parentNode: null,
      children: [],
      ownerDocument: ownerDoc,
      get offsetHeight() { layoutReadCount += 1; return 2400; },
      get scrollHeight() { layoutReadCount += 1; return 2400; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.children.indexOf(this);
        return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
      },
      get nextElementSibling() { return this.nextSibling; },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        this.children.push(ch);
        return ch;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = this.children.indexOf(refNode);
        if (idx < 0) return this.appendChild(newNode);
        newNode.parentNode = this;
        this.children.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(ch) {
        const idx = this.children.indexOf(ch);
        if (idx >= 0) { this.children.splice(idx, 1); ch.parentNode = null; }
        return ch;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of (listeners.get('click') || [])) fn({ stopPropagation() {} });
      },
      closest() { return null; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (sel === 'pre' && ch.tagName === 'PRE') out.push(ch);
            else if (sel === 'code' && ch.tagName === 'CODE') out.push(ch);
            else if (sel === '.code-block' && String(ch.className || '').includes('code-block')) out.push(ch);
            else if (sel === '.code-line' && String(ch.className || '').includes('code-line')) out.push(ch);
            else if (sel === '.ag-cc-meta' && ch.className === 'ag-cc-meta') out.push(ch);
            else if (sel === 'button[data-ag-cc-action="toggle"]' && ch.tagName === 'BUTTON' && ch.getAttribute('data-ag-cc-action') === 'toggle') out.push(ch);
            else if (sel === 'button[data-ag-cc-action="copy"]' && ch.tagName === 'BUTTON' && ch.getAttribute('data-ag-cc-action') === 'copy') out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  }

  const doc = {
    head: null,
    body: null,
    createElement(tag) { return makeTrackedEl(tag, doc); },
    getElementById(id) {
      const find = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of n.children) { const h = find(ch); if (h) return h; }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector: () => null,
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel)
  };
  doc.head = makeTrackedEl('head', doc);
  doc.body = makeTrackedEl('body', doc);

  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = bigText;
  pre.appendChild(code);
  doc.body.appendChild(pre);

  const t0 = performance.now();
  const c1 = AGCodeBlockCollapse.countCodeLines(pre);
  const c2 = AGCodeBlockCollapse.countCodeLines(pre);
  const elapsedMs = performance.now() - t0;
  assert.equal(c1, 12000);
  assert.equal(c2, 12000);
  assert.equal(layoutReadCount, 0, '行数统计热路径绝不能触发 offsetHeight/scrollHeight 布局测量');
  assert.ok(elapsedMs < 200, `12000 行计数与缓存命中应极快完成，实际 ${elapsedMs.toFixed(1)}ms`);

  // 3.2 原生 .code-block > .code-line O(1) 快速路径（10000 行不走全树 querySelectorAll('.code-line')）
  const nativePre = doc.createElement('pre');
  const block = doc.createElement('div');
  block.className = 'code-block';
  for (let i = 0; i < 10000; i += 1) {
    const ln = doc.createElement('div');
    ln.className = 'code-line';
    block.appendChild(ln);
  }
  nativePre.appendChild(block);
  let qsaCodeLineCalled = false;
  const origQsa = nativePre.querySelectorAll.bind(nativePre);
  nativePre.querySelectorAll = (sel) => {
    if (sel === '.code-line') qsaCodeLineCalled = true;
    return origQsa(sel);
  };
  assert.equal(AGCodeBlockCollapse.countCodeLines(nativePre), 10000);
  assert.equal(qsaCodeLineCalled, false, '原生 .code-block 应直接 O(1) 读取 children.length 而非全量 querySelectorAll');

  // 3.3 收起超长代码块时的滚动视口锚定保护 + GPU 微反馈样式检查
  const scroller = doc.createElement('div');
  scroller.className = 'overflow-y-auto';
  scroller.style = { overflowY: 'auto' };
  scroller.scrollTop = 2500;
  Object.defineProperty(scroller, 'clientHeight', { value: 600 });
  Object.defineProperty(scroller, 'scrollHeight', { value: 6000 });
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: 600, height: 600, left: 0, right: 800, width: 800 });

  const longPre = doc.createElement('pre');
  const longCode = doc.createElement('code');
  longCode.textContent = Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n');
  longPre.appendChild(longCode);
  scroller.appendChild(longPre);
  doc.body.appendChild(scroller);

  const ctrl = AGCodeBlockCollapse.createCodeBlockCollapseController({
    document: doc,
    window: {},
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();

  // 检查样式含 GPU 合成层微反馈与 prefers-reduced-motion 兜底
  const styleEl = doc.getElementById(AGCodeBlockCollapse.CODE_COLLAPSE_STYLE_ID);
  assert.ok(styleEl.textContent.includes('scale(0.96)'));
  assert.ok(styleEl.textContent.includes('prefers-reduced-motion: reduce'));

  const bar = longPre.nextElementSibling;
  const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
  // 先展开代码块
  toggleBtn.click();
  assert.equal(longPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'false');

  // 模拟展开态布局：代码块顶在文档 y=800，高度 2000px；收起态高度 140px
  const preDocTop = 800;
  longPre.getBoundingClientRect = () => {
    const collapsed = longPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR) === 'true';
    const h = collapsed ? 140 : 2000;
    const top = preDocTop - scroller.scrollTop;
    return { top, bottom: top + h, height: h, left: 0, right: 760, width: 760 };
  };
  bar.getBoundingClientRect = () => {
    const preR = longPre.getBoundingClientRect();
    return { top: preR.bottom, bottom: preR.bottom + 32, height: 32, left: 0, right: 760, width: 760 };
  };

  // 收起前：scrollTop=2500 -> pre.top=-1700, bar.top=300（用户在看代码块底部）
  assert.equal(bar.getBoundingClientRect().top, 300);

  // 点击收起 -> scrollTop 应自动补偿回 640，bar 稳稳锚定在视口 y=300 不乱跳！
  toggleBtn.click();
  assert.equal(longPre.getAttribute(AGCodeBlockCollapse.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(scroller.scrollTop, 640, '收起超长代码块后滚动偏移必须精确补偿收缩高度');
  assert.equal(bar.getBoundingClientRect().top, 300, '收起后底部操作栏在视口中的锚定位置不得乱跳');
  assert.equal(longPre.getBoundingClientRect().top, 160, '收起后代码块应完整停留在可视区域内');

  ctrl.dispose();
});

test('4. context-menu-hub: 四边防裁切自动翻转、GPU 弹出动效与全键盘导航', () => {
  // 4.1 视口边界自动翻转与安全边距夹紧
  const win1280 = { innerWidth: 1280, innerHeight: 800 };

  // 贴近右下角弹出：水平向左翻转、垂直向上翻转
  const brPos = AGContextMenuHub.computeMenuPlacement(1260, 780, 220, 140, win1280, 8);
  assert.equal(brPos.flippedX, true);
  assert.equal(brPos.flippedY, true);
  assert.equal(brPos.left, 1040);
  assert.equal(brPos.top, 640);
  assert.equal(brPos.transformOrigin, 'right bottom');
  assert.ok(brPos.left >= 8 && brPos.left + 220 <= 1280 - 8);
  assert.ok(brPos.top >= 8 && brPos.top + 140 <= 800 - 8);

  // 贴近左上角极小坐标：夹紧至安全边距 8px 且不翻转
  const tlPos = AGContextMenuHub.computeMenuPlacement(2, 2, 220, 140, win1280, 8);
  assert.equal(tlPos.flippedX, false);
  assert.equal(tlPos.flippedY, false);
  assert.equal(tlPos.left, 8);
  assert.equal(tlPos.top, 8);
  assert.equal(tlPos.transformOrigin, 'left top');

  // 子菜单贴近右边与底边：向左上翻转且不出界
  const subPos = AGContextMenuHub.computeSubmenuPlacement(
    { left: 1050, right: 1260, top: 650, bottom: 780 },
    196,
    320,
    win1280,
    8
  );
  assert.equal(subPos.flippedX, true);
  assert.equal(subPos.flippedY, true);
  assert.ok(subPos.left >= 8 && subPos.left + 196 <= 1280 - 8);
  assert.ok(subPos.top >= 8 && subPos.top + 320 <= 800 - 8);

  // 4.2 CSS 含 GPU scale(0.96)->scale(1) 与 prefers-reduced-motion 兜底
  const css = AGContextMenuHub.buildMenuCss();
  assert.ok(css.includes('scale(0.96)'));
  assert.ok(css.includes('scale(1)'));
  assert.ok(css.includes('will-change: transform, opacity'));
  assert.ok(css.includes('prefers-reduced-motion: reduce'));

  // 4.3 全键盘操控：ArrowDown / ArrowUp / Home / End / ArrowRight / ArrowLeft / Enter / Escape
  const docListeners = new Map();
  let focusedEl = null;

  function makeEl(tag, initialAttrs = {}) {
    const attrs = { ...initialAttrs };
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      style: {},
      textContent: '',
      parentElement: null,
      children,
      focusCount: 0,
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      focus() { this.focusCount += 1; focusedEl = this; },
      set innerHTML(val) {
        this._innerHTML = String(val || '');
        children.length = 0;
        if (this._innerHTML.includes('ag-cm-item-label')) {
          const lbl = makeEl('span');
          lbl.className = 'ag-cm-item-label';
          lbl.parentElement = this;
          children.push(lbl);
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      appendChild(child) { child.parentElement = this; children.push(child); return child; },
      remove() {
        if (this.parentElement) {
          const i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
        }
        this.parentElement = null;
      },
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.parentElement = this;
        this.shadowRoot = sr;
        return sr;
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
      click() {
        for (const fn of (listeners.get('click') || [])) {
          fn({ target: this, preventDefault() {}, stopPropagation() {} });
        }
      },
      getBoundingClientRect() {
        return { left: 1040, right: 1260, top: 640, bottom: 780, width: 220, height: 140 };
      },
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (p.includes('conversation-row-sidebar') && cur.getAttribute('data-testid') === 'conversation-row-sidebar') return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            const cls = String(ch.className || '').split(/\s+/);
            const matched = (
              (sel.startsWith('.') && cls.includes(sel.slice(1)))
              || (sel === 'button[data-testid="conversation-kebab"]' && ch.tagName === 'BUTTON' && ch.getAttribute('data-testid') === 'conversation-kebab')
              || (sel.includes('conversation-title') && ch.getAttribute('data-testid') === 'conversation-title')
            );
            if (matched) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const triggerBeforeMenu = makeEl('button');
  body.appendChild(triggerBeforeMenu);
  focusedEl = triggerBeforeMenu;

  const doc = {
    head,
    body,
    documentElement: body,
    get activeElement() { return focusedEl; },
    createElement: (t) => makeEl(t),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    fireKey(key) {
      let prevented = false;
      const ev = { key, preventDefault() { prevented = true; }, stopPropagation() {} };
      for (const fn of (docListeners.get('keydown') || []).slice()) fn(ev);
      return prevented;
    },
    fireContextMenu(target, x, y) {
      const ev = { target, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} };
      for (const fn of (docListeners.get('contextmenu') || []).slice()) fn(ev);
    }
  };
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };

  const row = makeEl('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': 'sess-kb-01' });
  const titleSpan = makeEl('span', { 'data-testid': 'conversation-title' });
  titleSpan.textContent = '键盘测试会话';
  const kebab = makeEl('button', { 'data-testid': 'conversation-kebab' });
  let kebabClicked = false;
  kebab.addEventListener('click', () => { kebabClicked = true; });
  row.appendChild(titleSpan);
  row.appendChild(kebab);
  body.appendChild(row);

  const exported = [];
  const statusSet = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    sidebarContextMenuMode: 'enhanced',
    onExportSession: (info) => exported.push(info),
    onSetSessionStatus: (sid, st) => statusSet.push({ sid, st })
  });
  hub.start();

  // 在右下角弹出并验证菜单自动翻转标记
  doc.fireContextMenu(titleSpan, 1260, 780);
  assert.equal(hub.isMenuOpen(), true);
  const hostEl = hub.getMenuHost();
  const menuEl = hostEl.shadowRoot.querySelector('.ag-cm-menu');
  assert.equal(menuEl.getAttribute('data-flip-x'), 'true');
  assert.equal(menuEl.getAttribute('data-flip-y'), 'true');
  assert.equal(menuEl.style.transformOrigin, 'right bottom');

  const items = menuEl.querySelectorAll('.ag-cm-item');
  assert.equal(items.length, 3); // 设置状态 / 导出会话 / 更多原生选项

  // ArrowDown -> 选中第 0 项（设置状态）
  assert.equal(doc.fireKey('ArrowDown'), true);
  assert.ok(items[0].className.includes('is-active'));
  assert.equal(focusedEl, items[0]);

  // End -> 直接跳至最后一项（更多原生选项）
  assert.equal(doc.fireKey('End'), true);
  assert.ok(items[2].className.includes('is-active'));
  assert.equal(focusedEl, items[2]);

  // Home -> 回到第 0 项
  assert.equal(doc.fireKey('Home'), true);
  assert.ok(items[0].className.includes('is-active'));

  // ArrowUp -> 从第 0 项循环至最后一项
  assert.equal(doc.fireKey('ArrowUp'), true);
  assert.ok(items[2].className.includes('is-active'));

  // Home + ArrowRight -> 展开状态子菜单并聚焦首项，ArrowLeft 收回子菜单并还原主菜单焦点
  doc.fireKey('Home');
  doc.fireKey('ArrowRight');
  const submenuEl = hostEl.shadowRoot.querySelector('.ag-cm-submenu');
  assert.ok(submenuEl, 'ArrowRight 应展开状态子菜单');
  const subItems = submenuEl.querySelectorAll('.ag-cm-item');
  assert.ok(subItems[0].className.includes('is-active'));

  doc.fireKey('ArrowLeft');
  assert.equal(hostEl.shadowRoot.querySelector('.ag-cm-submenu'), null, 'ArrowLeft 应收起子菜单');
  assert.equal(focusedEl, items[0]);

  // ArrowDown 到导出会话并按 Enter 触发
  doc.fireKey('ArrowDown');
  assert.ok(items[1].className.includes('is-active'));
  doc.fireKey('Enter');
  assert.equal(hub.isMenuOpen(), false);
  assert.deepEqual(exported, [{ sessionId: 'sess-kb-01', sessionTitle: '键盘测试会话' }]);

  // 再次打开后按 Escape 关闭并恢复先前焦点
  focusedEl = triggerBeforeMenu;
  doc.fireContextMenu(titleSpan, 200, 200);
  assert.equal(hub.isMenuOpen(), true);
  doc.fireKey('ArrowDown');
  doc.fireKey('Escape');
  assert.equal(hub.isMenuOpen(), false);
  assert.equal(focusedEl, triggerBeforeMenu, 'Escape 关闭菜单后应恢复焦点至先前元素');
  assert.equal(kebabClicked, false);

  hub.dispose();
});

test('5. meter-session-export: 嵌套 3/4 反引号围栏自动升阶、未闭合围栏修复与 1500 轮超长会话分块导出加速', () => {
  // 5.1 围栏长度自动升阶
  assert.equal(SessionExport.computeSafeMarkdownFence('plain code'), '```');
  assert.equal(SessionExport.computeSafeMarkdownFence('a\n```js\nhi\n```\nb'), '````');
  assert.equal(SessionExport.computeSafeMarkdownFence('````md\n```js\n1\n```\n````'), '`````');

  // 5.2 未闭合围栏自动修复，已闭合围栏零变更原样返回
  const closedMd = '```js\nconst a = 1;\n```';
  assert.strictEqual(SessionExport.closeUnbalancedMarkdownFences(closedMd), closedMd);
  const unclosedMd = '输出中断：\n````ts\nconst x = ```raw```;';
  const repairedMd = SessionExport.closeUnbalancedMarkdownFences(unclosedMd);
  assert.ok(repairedMd.endsWith('\n````'), '未闭合 4 反引号围栏必须补齐 4 反引号闭合行');

  // 5.3 含 3/4 反引号嵌套的工具输出与未闭合围栏的对话导出为 Markdown 再渲染 HTML 零破版
  const trickySteps = [
    {
      step_index: 1,
      type: 'USER_INPUT',
      created_at: '2026-12-20T09:00:00.000Z',
      content: '<USER_REQUEST>\n检查嵌套反引号与 <script>alert("x&y")</script>\n</USER_REQUEST>'
    },
    {
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-20T09:00:02.000Z',
      model: 'gemini-4-neon',
      tool_calls: [{ name: 'write_file', args: { snippet: '````md\n```js\nconsole.log(1)\n```\n````' } }],
      content: '第一轮答复包含未闭合代码块：\n```js\nconst broken = true;'
    },
    {
      step_index: 3,
      type: 'GENERIC',
      created_at: '2026-12-20T09:00:03.000Z',
      content: '工具输出内含三重和四重反引号：\n```bash\necho ok\n```\n````txt\nnested\n````'
    },
    {
      step_index: 4,
      type: 'USER_INPUT',
      created_at: '2026-12-20T09:01:00.000Z',
      content: '<USER_REQUEST>\n第二轮确认链接 https://example.com/turn2-ok\n</USER_REQUEST>'
    },
    {
      step_index: 5,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-20T09:01:02.000Z',
      model: 'gemini-4-neon',
      content: '第二轮完全不受第一轮影响，见 [文档](https://example.com/docs)。'
    }
  ];

  const trickyParsed = SessionExport.buildStructuredTurnsFromSteps(trickySteps, { sessionTitle: '嵌套围栏测试' });
  const mdOut = SessionExport.renderTranscriptMarkdown(trickyParsed, { includeTools: true, includeThinking: true });
  // 工具参数与输出内含 4 反引号，外层围栏必须自动升阶为 5 反引号
  assert.ok(mdOut.includes('`````json\n'), '含 4 反引号的 JSON 参数必须使用 5 反引号包裹');
  assert.ok(mdOut.includes('`````text\n'), '含 4 反引号的工具输出必须使用 5 反引号包裹');

  // 将导出的 Markdown 再次渲染为 HTML，第二轮标题和链接必须完整解析（未被第一轮吃进代码块！）
  const roundtripHtml = SessionExport.renderMarkdownToHtml(mdOut);
  assert.ok(roundtripHtml.includes('<h2 class="ag-exp-h ag-exp-h2">第 2 轮'), '第 2 轮标题不得被第 1 轮未闭合代码块吞没');
  assert.ok(roundtripHtml.includes('href="https://example.com/turn2-ok"'), '第 2 轮裸链接必须正常解析');
  assert.ok(roundtripHtml.includes('href="https://example.com/docs"'), '第 2 轮 Markdown 链接必须正常解析');
  assert.equal(roundtripHtml.includes('<script>alert('), false, '危险 HTML 标签必须被严格转义');

  // 5.4 1500 轮超长多轮会话导出为 Markdown 与 HTML 的吞吐与完整性验证
  const longSteps = [];
  for (let i = 1; i <= 1500; i += 1) {
    longSteps.push({
      step_index: i * 2 - 1,
      type: 'USER_INPUT',
      created_at: '2026-12-20T10:00:00.000Z',
      content: `<USER_REQUEST>\n第 ${i} 轮纯文本问题：请核对参数 A & B < C。\n</USER_REQUEST>`
    });
    longSteps.push({
      step_index: i * 2,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-20T10:00:01.000Z',
      model: 'gemini-4-neon',
      content: i % 50 === 0
        ? `第 ${i} 轮含代码与链接 https://example.com/r/${i}\n\`\`\`js\nconst turn = ${i};\n\`\`\``
        : `第 ${i} 轮纯文本回复：已完成检查，数值符合预期。`
    });
  }

  const parsedLong = SessionExport.buildStructuredTurnsFromSteps(longSteps, { sessionTitle: '1500轮压力测试' });
  assert.equal(parsedLong.totalTurns, 1500);

  const tMdStart = performance.now();
  const bigMd = SessionExport.renderTranscriptMarkdown(parsedLong, { conversationId: 'conv-1500' });
  const mdDurationMs = performance.now() - tMdStart;
  assert.ok(bigMd.includes('## 第 1 轮'));
  assert.ok(bigMd.includes('## 第 1500 轮'));
  assert.equal(bigMd.includes('\n\n\n'), false, 'Markdown 导出不得出现连续 3 个及以上空行');

  const tHtmlStart = performance.now();
  const bigHtml = SessionExport.renderTranscriptHtml(parsedLong, { conversationId: 'conv-1500' });
  const htmlDurationMs = performance.now() - tHtmlStart;
  assert.ok(bigHtml.includes('id="turn-1"'));
  assert.ok(bigHtml.includes('id="turn-1500"'));
  assert.ok(bigHtml.includes('A &amp; B &lt; C'));
  assert.ok(bigHtml.includes('href="https://example.com/r/1500"'));
  assert.ok(mdDurationMs < 2000, `1500 轮 Markdown 导出应在 2s 内完成，实际 ${mdDurationMs.toFixed(1)}ms`);
  assert.ok(htmlDurationMs < 2500, `1500 轮 HTML 导出应在 2.5s 内完成，实际 ${htmlDurationMs.toFixed(1)}ms`);
});
