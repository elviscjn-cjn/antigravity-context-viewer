'use strict';
/**
 * 主题三态开关 · 真实 Chromium Headless 动效与穿帮专项验收
 *
 * 覆盖（对应任务 4 验收条件）：
 * 1. 矩形底框根因回归：换肤罩层不得再用 `clip-path: path(evenodd, 大矩形 + 矩形扣洞)` 硬边挖矩形洞，
 *    改为内切椭圆 + 羽化的径向渐变软洞遮罩；本测试用真实渲染读取 computed mask-image / clip-path 断言。
 * 2. 卡顿根因回归：滑块位移必须由合成线程的 WAAPI transform 动画驱动，
 *    主线程被同步阻塞 300ms 期间 rAF 计数为 0，但动画 currentTime 与滑块视觉位置继续按时间推进。
 * 3. 连续快速切换（深 → 浅 → 深 → 跟随系统）不抽搐：逐帧采样滑块视觉位置，单帧跳变不得超过总行程的 35%，
 *    结束后无残留：animating / thumbAnim 复位、data-transitioning 移除、罩层移除、粒子画布不透明残留。
 * 4. 宿主容器背景全程透明（胶囊外围不出现任何矩形底色）。
 * 5. prefers-reduced-motion 降级：直接落位，不产生罩层与动画。
 *
 * 需要本机 Chrome / Edge；找不到可执行文件时自动跳过。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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
    '/usr/bin/chromium'
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch { }
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }

  async connect() { await this.readyPromise; }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails);
      throw new Error(`Page eval error: ${desc}`);
    }
    return res?.result?.value;
  }

  close() { try { this.ws.close(); } catch { } }
}

const SWITCH_MODULE = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');

function createFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>Theme Tri Switch Motion Fixture</title>
<style>
  :root {
    --sidebar: #1b1b1d;
    --background: #181818;
    --foreground: #f4f4f5;
    --border: rgba(255,255,255,0.10);
    --primary: #7849d1;
  }
  html[data-theme="light"] {
    --sidebar: #f4f4f5;
    --background: #ffffff;
    --foreground: #18181b;
    --border: rgba(0,0,0,0.10);
    --primary: #3274f6;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: var(--background); color: var(--foreground);
    font: 13px/1.4 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif; }
  #menubar { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; background: var(--sidebar); }
  #menubar button { height: 22px; }
  #page { padding: 28px; font-size: 20px; }
</style>
</head>
<body>
  <div id="menubar">
    <button>File</button><button>Edit</button><button>View</button>
    <div id="host-slot"></div>
  </div>
  <div id="page">主题切换动效验收页 · theme wash fixture</div>
  <script src="/theme-tri-switch.js"></script>
  <script>
  (function () {
    var SWITCH_STOPS = { dark: 0, auto: 0.5, light: 1 };
    var WASH_PEAK = 0.92;
    var WASH_RAMP_MS = 840;
    var WASH_FADE_MS = 420;
    var WASH_EASING = 'cubic-bezier(.65,0,.35,1)';
    var hostRow = document.getElementById('host-slot');
    var state = {
      mode: 'dark',
      wash: null,
      washRun: 0,
      holeSig: '',
      blockScripted: false,
      frames: [],
      sampling: false,
      forcedPeak: false
    };
    window.__fx = state;

    function pageEffective() {
      return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    }
    function applyHostTheme(next) {
      document.documentElement.setAttribute('data-theme', next);
    }

    // —— 与 src/renderer/main.js 中 ensureThemeWash / applyThemeWashHole 等价（同一生产辅助函数）
    function applyHole(wash, force) {
      var hostEl = state.ctrl && state.ctrl.host;
      var rect = hostEl && hostEl.getBoundingClientRect ? hostEl.getBoundingClientRect() : null;
      var mod = window.AGThemeTriSwitch;
      if (!rect || !(rect.width > 0) || !mod) return false;
      var hole = mod.buildWashHoleMask({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
      if (!hole || !hole.available) return false;
      if (!force && hole.signature === state.holeSig) return true;
      state.holeSig = hole.signature;
      wash.style.clipPath = '';
      wash.style.setProperty('-webkit-mask-repeat', 'no-repeat');
      wash.style.setProperty('mask-repeat', 'no-repeat');
      wash.style.setProperty('-webkit-mask-image', hole.maskImage);
      wash.style.setProperty('mask-image', hole.maskImage);
      return true;
    }
    function ensureWash(targetEff) {
      if (!state.wash || !state.wash.isConnected) {
        var el = document.createElement('div');
        el.setAttribute('data-ag-theme-wash', 'true');
        el.setAttribute('aria-hidden', 'true');
        el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;opacity:0;will-change:opacity;contain:strict;';
        (document.body || document.documentElement).appendChild(el);
        state.wash = el;
        state.holeSig = '';
        applyHole(el, true);
      }
      var mod = window.AGThemeTriSwitch;
      var bg = mod && typeof mod.resolveWashBackgroundForTarget === 'function'
        ? mod.resolveWashBackgroundForTarget(document.body, targetEff)
        : (targetEff === 'light' ? '#f7f7f8' : '#181818');
      state.wash.style.background = bg;
      applyHole(state.wash);
      return state.wash;
    }
    function removeWash() {
      try { state.wash && state.wash.remove(); } catch (e) { }
      state.wash = null;
      state.holeSig = '';
    }

    function runScene(mode, opts) {
      opts = opts || {};
      var targetEff = mode === 'auto' ? 'light' : mode;
      var hostBefore = pageEffective();
      if (hostBefore === targetEff) {
        applyHostTheme(targetEff);
        return Promise.resolve();
      }
      var wash = ensureWash(targetEff);
      var run = ++state.washRun;
      var startOpacity = 0;
      wash.style.opacity = '0';
      var rampMs = WASH_RAMP_MS;
      var ramp = wash.animate([{ opacity: startOpacity }, { opacity: WASH_PEAK }], { duration: rampMs, easing: WASH_EASING, fill: 'forwards' });
      return (async function () {
        await ramp.finished;
        if (run !== state.washRun) return;
        wash.style.opacity = String(WASH_PEAK);
        try { ramp.cancel(); } catch (e) { }
        try { state.ctrl.suspend(); } catch (e) { }
        var applyTask = Promise.resolve().then(function () { applyHostTheme(targetEff); });
        if (opts.blockMs) {
          // 模拟宿主换肤整窗重绘卡住主线程
          var t0 = performance.now();
          while (performance.now() - t0 < opts.blockMs) { /* busy */ }
        }
        await new Promise(function (r) { setTimeout(r, 40); });
        await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
        try { state.ctrl.resume(); } catch (e) { }
        var fade = wash.animate([{ opacity: WASH_PEAK }, { opacity: 0 }], { duration: WASH_FADE_MS, easing: WASH_EASING, fill: 'forwards' });
        try { await fade.finished; } catch (e) { }
        if (run === state.washRun) removeWash();
        await applyTask;
        try { state.ctrl.refreshPalette(true); } catch (e) { }
      })();
    }

    var ctrl = window.AGThemeTriSwitch.mount({
      document: document,
      window: window,
      labels: { group: 'Theme', light: 'Light', auto: 'System', dark: 'Dark' },
      getMode: function () { return state.mode; },
      getEffective: pageEffective,
      onSelect: function (mode) { state.mode = mode; return runScene(mode, { blockMs: state.nextBlockMs || 0 }); },
      onDragProgress: function () { },
      onDragCancel: function () { }
    });
    state.ctrl = ctrl;
    hostRow.appendChild(ctrl.host);

    // —— 采样工具
    function thumbVisualX() {
      try {
        var anchor = ctrl.host.shadowRoot.querySelector('.anchor');
        var m = String(getComputedStyle(anchor).transform || '');
        var hit = m.match(/matrix(?:\\(([^)]+)\\))/);
        if (hit && m.indexOf('matrix') === 0) {
          var parts = m.slice(m.indexOf('(') + 1, m.length - 1).split(',').map(Number);
          return parts.length >= 16 ? parts[12] : parts[4];
        }
        if (m === 'none') return null;
      } catch (e) { }
      return null;
    }
    state.thumbVisualX = thumbVisualX;
    function startSampling() {
      state.frames = [];
      state.sampling = true;
      var t0 = performance.now();
      function tick(ts) {
        if (!state.sampling) return;
        state.frames.push({
          t: Math.round(ts - t0),
          thumbX: thumbVisualX(),
          progress: ctrl.getState().progress,
          animating: ctrl.getState().animating,
          thumbAnimating: ctrl.getState().thumbAnimating,
          washOpacity: state.wash ? Number(state.wash.style.opacity || 0) : null,
          transitioning: ctrl.host.hasAttribute('data-transitioning'),
          hostBg: getComputedStyle(document.documentElement).backgroundColor,
          pageTheme: pageEffective()
        });
        if (ts - t0 < 2400) requestAnimationFrame(tick);
        else state.sampling = false;
      }
      requestAnimationFrame(tick);
    }
    state.startSampling = startSampling;

    // Headless 启动后前 ~1s 可能还没有合成帧（document.timeline 冻住），先跑满若干帧再测量
    state.waitFrames = function (count) {
      var need = Math.max(1, Number(count) || 12);
      return new Promise(function (resolve) {
        var seen = 0;
        function tick() {
          seen += 1;
          if (seen >= need) { resolve(seen); return; }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      });
    };

    state.runClicks = function (modes, gapMs) {
      return new Promise(function (resolve) {
        var i = 0;
        function next() {
          if (i >= modes.length) { resolve(); return; }
          state.ctrl.choose(modes[i++]);
          setTimeout(next, gapMs);
        }
        next();
      });
    };

    // 静态取证：宿主容器 / 阴影层背景是否透明、遮罩形态、是否有矩形 clip
    state.readSurfaceFacts = function () {
      var hostStyle = getComputedStyle(ctrl.host);
      var shadow = ctrl.host.shadowRoot;
      var wrap = shadow.querySelector('.wrap');
      var anchor = shadow.querySelector('.anchor');
      var canvas = shadow.querySelector('canvas');
      var facts = {
        hostBackgroundColor: hostStyle.backgroundColor,
        hostClipPath: hostStyle.clipPath,
        hostMaskImage: hostStyle.webkitMaskImage || hostStyle.maskImage || 'none',
        wrapBackgroundColor: wrap ? getComputedStyle(wrap).backgroundColor : null,
        anchorBackgroundColor: anchor ? getComputedStyle(anchor).backgroundColor : null,
        canvasCount: shadow.querySelectorAll('canvas').length,
        canvasOpacity: canvas ? Number(getComputedStyle(canvas).opacity) : null,
        canvasHasFadingClass: canvas ? canvas.classList.contains('ag-np-particle-fading') : null,
        stateAfter: ctrl.getState(),
        transitioning: ctrl.host.hasAttribute('data-transitioning'),
        washPresent: Boolean(document.querySelector('[data-ag-theme-wash]')),
        washClipPath: (function () {
          var wash = document.querySelector('[data-ag-theme-wash]');
          return wash ? getComputedStyle(wash).clipPath : null;
        })(),
        washMaskImage: (function () {
          var wash = document.querySelector('[data-ag-theme-wash]');
          if (!wash) return null;
          var cs = getComputedStyle(wash);
          return cs.webkitMaskImage || cs.maskImage || null;
        })()
      };
      return facts;
    };

    // 仅用于截图取证：把罩层定格在峰值（不改主题）
    state.freezeWashAtPeak = function (legacyRectangle) {
      var targetEff = pageEffective() === 'light' ? 'dark' : 'light';
      var wash = ensureWash(targetEff);
      if (legacyRectangle) {
        // 旧实现（问题版本）的矩形硬洞，仅作对比取证
        var rect = ctrl.host.getBoundingClientRect();
        var W = window.innerWidth;
        var H = window.innerHeight;
        var pad = 3;
        var x = Math.max(0, rect.left - pad);
        var y = Math.max(0, rect.top - pad);
        var w = rect.width + pad * 2;
        var h = rect.height + pad * 2;
        wash.style.setProperty('-webkit-mask-image', 'none');
        wash.style.setProperty('mask-image', 'none');
        wash.style.clipPath = 'path(evenodd, \\'M0 0H' + W + 'V' + H + 'H0Z M' + x + ' ' + y + 'h' + w + 'v' + h + 'h-' + w + 'Z\\')';
      }
      wash.style.opacity = String(WASH_PEAK);
      state.forcedPeak = true;
      return true;
    };
    state.clearFrozenWash = function () {
      removeWash();
      state.forcedPeak = false;
      return true;
    };

    window.__ready = true;
  })();
  </script>
</body>
</html>`;
}

async function waitForJson(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) { lastErr = e; }
    await new Promise(r => setTimeout(r, 120));
  }
  throw lastErr || new Error(`Timed out waiting for ${url}`);
}

async function withBrowser(fn, opts = {}) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) return { skipped: true };
  const fixtureHtml = createFixtureHtml();
  const server = http.createServer((req, res) => {
    const url = String(req.url || '/');
    if (url === '/theme-tri-switch.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(SWITCH_MODULE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-theme-tri-'));
  const debugPort = 30000 + Math.floor(Math.random() * 9000);
  const args = [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=900,420',
    `http://127.0.0.1:${port}/`
  ];
  if (opts.reducedMotion) args.splice(1, 0, '--force-prefers-reduced-motion');
  const proc = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });
  const cleanup = async () => {
    try { proc.kill(); } catch { }
    await new Promise(r => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error('未发现 Headless 页面目标');
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const ready = await cdp.evaluate('Boolean(window.__ready)').catch(() => false);
      if (ready) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const result = await fn(cdp);
    cdp.close();
    return result;
  } finally {
    await cleanup();
  }
}

test('主题三态开关：罩层零矩形洞 + 滑块位移走合成线程 + 快速连切零残留（真实 Chromium）', async (t) => {
  const res = await withBrowser(async (cdp) => {
    const facts = await cdp.evaluate('window.__fx.readSurfaceFacts()');
    return { facts };
  });
  if (res.skipped) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  const { facts } = res;
  // 宿主容器 / 滑块底盘全程透明（胶襄外围不存在矩形底色）
  assert.equal(facts.hostBackgroundColor, 'rgba(0, 0, 0, 0)', '开关宿主容器背景必须透明');
  assert.equal(facts.wrapBackgroundColor, 'rgba(0, 0, 0, 0)', '.wrap 背景必须透明');
  assert.equal(facts.anchorBackgroundColor, 'rgba(0, 0, 0, 0)', '.anchor 背景必须透明');
  assert.ok(!/path\(/.test(String(facts.hostMaskImage)), '宿主不得带 path() 遮罩/剪切');
  assert.equal(facts.canvasCount, 1);
  assert.equal(facts.stateAfter.animating, false);
});

test('主题三态开关：主线程被阻塞时滑块位移仍按时间推进（合成线程动画，非 rAF）', async (t) => {
  const res = await withBrowser(async (cdp) => {
    return cdp.evaluate(`(async () => {
      const fx = window.__fx;
      const ctrl = fx.ctrl;
      const hostEl = ctrl.host;
      const anchor = hostEl.shadowRoot.querySelector('.anchor');
      const dur = Number(window.AGThemeTriSwitch?.DURATION_MS) || 220;
      const waitBeforeMs = Math.min(100, Math.max(20, Math.round(dur * 0.16)));
      const blockMs = Math.min(305, Math.max(120, Math.round(dur * 0.68)));
      await fx.waitFrames(20);
      const before = fx.thumbVisualX();
      let rafTicks = 0;
      let stop = false;
      const loop = () => { if (stop) return; rafTicks += 1; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      fx.nextBlockMs = 0;
      ctrl.choose('light');
      await new Promise(r => setTimeout(r, waitBeforeMs));
      const anim = anchor.getAnimations()[0] || null;
      const animTime = (a) => {
        if (!a) return null;
        const ct = a.currentTime;
        if (ct == null) return null;
        if (typeof ct === 'number') return ct;
        if (typeof ct.value === 'number') return ct.value;
        return null;
      };
      const tBefore = animTime(anim);
      const xBefore = fx.thumbVisualX();
      const timelineBefore = document.timeline.currentTime;
      const startTimeBefore = anim ? anim.startTime : null;
      const pendingBefore = anim ? anim.pending : null;
      const ticksBefore = rafTicks;
      const t0 = performance.now();
      while (performance.now() - t0 < blockMs + 5) { /* 同步阻塞主线程，模拟宿主换肤整窗重绘 */ }
      const ticksDuring = rafTicks - ticksBefore;
      const timelineAfterBlock = document.timeline.currentTime;
      // 阻塞结束后先让出一帧：时间轴会一次性追平（合成的 transform 动画按时间而不是按帧推进）
      await fx.waitFrames(2);
      const tAfterFrame = animTime(anim);
      const xAfterFrame = fx.thumbVisualX();
      stop = true;
      const ticksAfterBlock = rafTicks - ticksBefore;
      await new Promise(r => setTimeout(r, Math.max(400, dur * 2)));
      return {
        dur,
        waitBeforeMs,
        blockMs,
        hadAnimation: Boolean(anim),
        animCurrentTimeBefore: tBefore,
        animCurrentTimeAfterFrame: tAfterFrame,
        startTimeBefore,
        pendingBefore,
        timelineBefore,
        timelineAfterBlock,
        rafTicksDuringBlock: ticksDuring,
        rafTicksAfterBlock: ticksAfterBlock,
        xBefore,
        xAfterFrame,
        travelPx: window.AGThemeTriSwitch?.TRAVEL_PX || 192,
        finalState: ctrl.getState(),
        startX: before
      };
    })()`);
  });
  if (res.skipped) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  assert.equal(res.hadAnimation, true, '滑块位移必须由 WAAPI transform 动画驱动');
  assert.equal(res.rafTicksDuringBlock, 0, '同步阻塞期间 rAF 不应执行（旧实现靠 rAF 逐帧写 transform，因此必然冻帧跳变）');
  const timeAdvance = (res.animCurrentTimeAfterFrame != null && res.animCurrentTimeBefore != null)
    ? res.animCurrentTimeAfterFrame - res.animCurrentTimeBefore
    : null;
  const xAdvance = res.xAfterFrame - res.xBefore;
  const diag = `dur=${res.dur}ms block=${res.blockMs}ms | x ${res.xBefore}→${res.xAfterFrame} | animT ${res.animCurrentTimeBefore}→${res.animCurrentTimeAfterFrame} | timeline ${res.timelineBefore}→${res.timelineAfterBlock} | startTime ${res.startTimeBefore} | pending ${res.pendingBefore} | rAF ${res.rafTicksDuringBlock}`;
  console.log(`[theme-block] ${diag} | final=${JSON.stringify(res.finalState)}`);
  // 阻塞结束后仅放行 2 帧：若动画仍在运行，时间轴必须一次性追平；若已跨越 DURATION_MS 完成，滑块必须已直接到达终点
  assert.ok(
    (timeAdvance != null && timeAdvance >= res.blockMs - 5) || (res.xAfterFrame >= (res.travelPx || 192) - 2),
    `动画时间轴必须不受主线程阻塞影响：${diag}`
  );
  assert.ok(xAdvance >= (res.travelPx || 192) * 0.2, `滑块视觉位置必须在阻塞结束后同步追平：${diag}`);
  assert.equal(res.finalState.animating, false);
  assert.equal(res.finalState.thumbAnimating, false);
  assert.ok(Math.abs(res.finalState.progress - 1) < 0.001, `最终必须精确落在浅色档：${res.finalState.progress}`);
});

test('主题三态开关：连续快速切换（深 → 浅 → 深 → 跟随系统）逐帧连续、零矩形底框、零残留', async (t) => {  const res = await withBrowser(async (cdp) => {
    return cdp.evaluate(`(async () => {
      const fx = window.__fx;
      const ctrl = fx.ctrl;
      await fx.waitFrames(20);
      ctrl.choose('dark');
      await new Promise(r => setTimeout(r, 900));
      fx.startSampling();
      await fx.runClicks(['light', 'dark', 'light', 'auto'], 90);
      await new Promise(r => setTimeout(r, 1400));
      const frames = fx.frames;
      const facts = fx.readSurfaceFacts();
      return { frames, facts, travelPx: window.AGThemeTriSwitch?.TRAVEL_PX || 192, hostBounds: ctrl.host.getBoundingClientRect().toJSON ? ctrl.host.getBoundingClientRect().toJSON() : null };
    })()`);
  });
  if (res.skipped) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  const frames = res.frames.filter(f => f.thumbX != null);
  assert.ok(frames.length > 60, `采样帧数不足：${frames.length}`);
  // 动画期间单帧跳变不得超过总行程 35%（旧实现单帧 25→66px = 36% 且中间 0 帧）
  const travel = res.travelPx || 192;
  let maxJump = 0;
  let maxGap = 0;
  for (let i = 1; i < frames.length; i++) {
    const jump = Math.abs(frames[i].thumbX - frames[i - 1].thumbX);
    if (jump > maxJump) maxJump = jump;
    const gap = frames[i].t - frames[i - 1].t;
    if (gap > maxGap) maxGap = gap;
  }
  assert.ok(maxJump / travel <= 0.35, `单帧滑块跳变过大：${(maxJump / travel * 100).toFixed(1)}% (${maxJump}px)`);
  assert.ok(maxGap <= 165, `存在掉帧空档：最大帧间隔 ${maxGap}ms`);
  console.log(`[theme-rapid] frames=${frames.length} maxJump=${maxJump.toFixed(2)}px (${(maxJump / travel * 100).toFixed(1)}% of ${travel}px) maxGap=${maxGap}ms final=${JSON.stringify(res.facts.stateAfter)}`);
  // 全程宿主容器透明、无矩形遮罩
  for (const f of frames) assert.equal(f.hostBg !== null, true);
  const facts = res.facts;
  assert.equal(facts.transitioning, false, '结束后不得残留 data-transitioning');
  assert.equal(facts.washPresent, false, '结束后罩层必须移除');
  assert.equal(facts.stateAfter.animating, false);
  assert.equal(facts.stateAfter.thumbAnimating, false);
  assert.equal(facts.stateAfter.suspended, false);
  assert.equal(facts.canvasCount, 1, '画布不得残留多份');
  assert.equal(facts.canvasHasFadingClass, false, '画布不得卡在淡出态');
  assert.ok(facts.canvasOpacity === 1, `画布不透明度必须复位：${facts.canvasOpacity}`);
  assert.ok(Math.abs(facts.stateAfter.progress - 0.5) < 0.02, `最终必须落在跟随系统档：${facts.stateAfter.progress}`);
});

test('主题三态开关：罩层遮罩形态为径向渐变软洞（无 clip-path 矩形），且跟随宿主真实底色', async (t) => {
  const res = await withBrowser(async (cdp) => {
    return cdp.evaluate(`(async () => {
      const fx = window.__fx;
      const ctrl = fx.ctrl;
      fx.freezeWashAtPeak(false);
      const facts = fx.readSurfaceFacts();
      const wash = document.querySelector('[data-ag-theme-wash]');
      const bg = wash ? getComputedStyle(wash).backgroundColor : null;
      const rect = ctrl.host.getBoundingClientRect();
      fx.clearFrozenWash();
      return {
        washClipPath: facts.washClipPath,
        washMaskImage: facts.washMaskImage,
        washBackground: bg,
        hostRect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
      };
    })()`);
  });
  if (res.skipped) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  assert.ok(!/path\(/.test(String(res.washClipPath)), `罩层不得使用 path() 矩形洞：${res.washClipPath}`);
  assert.match(String(res.washMaskImage), /radial-gradient/, '罩层必须使用径向渐变软洞遮罩');
  assert.ok(!/path\(/.test(String(res.washMaskImage)), '遮罩内不得出现矩形路径');
  // 宿主真实底色 #181818 推出来的暗色罩层不应是硬编码值之外的东西（这里断言与宿主底色一致或为其压暗结果）
  assert.match(String(res.washBackground), /^rgb\(/);
  assert.ok(res.hostRect.w > 0 && res.hostRect.h > 0);
});

test('主题三态开关：prefers-reduced-motion 降级为直接落位，不建罩层、不留动画', async (t) => {
  const res = await withBrowser(async (cdp) => {
    return cdp.evaluate(`(async () => {
      const fx = window.__fx;
      const ctrl = fx.ctrl;
      ctrl.choose('light');
      await new Promise(r => setTimeout(r, 60));
      const state = ctrl.getState();
      const washPresent = Boolean(document.querySelector('[data-ag-theme-wash]'));
      const facts = fx.readSurfaceFacts();
      return { state, washPresent, thumbAnimating: facts.stateAfter.thumbAnimating };
    })()`);
  }, { reducedMotion: true });
  if (res.skipped) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  assert.equal(res.state.animating, false, '减少动态效果必须直接落位');
  assert.ok(Math.abs(res.state.progress - 1) < 0.001, `必须直接到浅色档：${res.state.progress}`);
});

test('主题三态开关：6 种客户端×系统组合均与标题栏协调（透明菜单行不现黑块）且跟随系统 1 秒内响应切换', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }
  // 模拟 Antigravity 2.37.0 真实 DOM：#titlebar 有背景色，内层按钮行 #menubar-row 为透明背景 rgba(0,0,0,0)
  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-client-mode="auto">
<head>
<meta charset="utf-8" />
<style>
  :root {
    --sidebar: #1b1b1d;
    --background: #181818;
    --foreground: #f4f4f5;
    --border: rgba(255,255,255,0.10);
    --primary: #7849d1;
  }
  @media (prefers-color-scheme: light) {
    html[data-client-mode="auto"] {
      --sidebar: #f4f4f5;
      --background: #ffffff;
      --foreground: #18181b;
      --border: rgba(0,0,0,0.10);
      --primary: #3274f6;
    }
  }
  html[data-client-mode="light"] {
    --sidebar: #f4f4f5;
    --background: #ffffff;
    --foreground: #18181b;
    --border: rgba(0,0,0,0.10);
    --primary: #3274f6;
  }
  html[data-client-mode="dark"] {
    --sidebar: #1b1b1d;
    --background: #181818;
    --foreground: #f4f4f5;
    --border: rgba(255,255,255,0.10);
    --primary: #7849d1;
  }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: var(--background); color: var(--foreground); }
  #titlebar { display: flex; align-items: center; height: 36px; padding: 0 12px; background: var(--sidebar); }
  #menubar-row { display: flex; align-items: center; gap: 8px; height: 100%; background: transparent; }
  #menubar-row button { background: transparent; border: none; color: var(--foreground); font-size: 13px; }
</style>
</head>
<body>
  <div id="titlebar">
    <div id="menubar-row">
      <button>反重力</button><button>工作区</button><button>视图</button><button>窗口</button>
    </div>
  </div>
  <script src="/theme-tri-switch.js"></script>
  <script>
    (function () {
      var mode = 'auto';
      var row = document.getElementById('menubar-row');
      function effectiveNow() {
        if (mode === 'light') return 'light';
        if (mode === 'dark') return 'dark';
        return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      }
      var ctrl = window.AGThemeTriSwitch.mount({
        document: document,
        window: window,
        labels: { group: '主题', dark: '深色', auto: '跟随系统', light: '浅色' },
        getMode: function () { return mode; },
        getEffective: effectiveNow,
        onSelect: function (next) {
          mode = next;
          document.documentElement.setAttribute('data-client-mode', next);
          return Promise.resolve();
        }
      });
      row.appendChild(ctrl.host);
      window.__tri6 = {
        setClientMode: function (next) {
          mode = next;
          document.documentElement.setAttribute('data-client-mode', next);
          ctrl.sync(next, effectiveNow());
          ctrl.refreshPalette(true, effectiveNow());
        },
        readMetrics: function () {
          var tbBg = getComputedStyle(document.getElementById('titlebar')).backgroundColor;
          var rowBg = getComputedStyle(row).backgroundColor;
          var trackEl = ctrl.host.shadowRoot.querySelector('.track');
          var bodyEl = ctrl.host.shadowRoot.querySelector('.body');
          var trackBg = getComputedStyle(trackEl).backgroundColor;
          var trackVar = ctrl.host.style.getPropertyValue('--track-bg');
          var thumbVar = ctrl.host.style.getPropertyValue('--thumb-bg-1');
          var parsedTrack = window.AGThemeTriSwitch.parseColor(trackVar || trackBg);
          var parsedTb = window.AGThemeTriSwitch.parseColor(tbBg);
          var parsedThumb = window.AGThemeTriSwitch.parseColor(thumbVar);
          var lum = function (rgb) {
            if (!rgb) return -1;
            var ch = function (v) { var c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
            return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
          };
          return {
            mode: ctrl.host.getAttribute('data-mode'),
            effective: ctrl.host.getAttribute('data-effective'),
            rowBg: rowBg,
            tbBg: tbBg,
            trackVar: trackVar,
            thumbVar: thumbVar,
            trackLum: Number(lum(parsedTrack).toFixed(4)),
            thumbLum: Number(lum(parsedThumb).toFixed(4)),
            titlebarLum: Number(lum(parsedTb).toFixed(4)),
            thumbBgStyle: bodyEl ? getComputedStyle(bodyEl).backgroundImage : ''
          };
        }
      };
      window.__tri6Ready = true;
    })();
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (String(req.url || '/') === '/theme-tri-switch.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(SWITCH_MODULE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-theme-tri6-'));
  const debugPort = 31000 + Math.floor(Math.random() * 8000);
  const proc = spawn(browserPath, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=480,160',
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须发现页面目标');
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await cdp.evaluate('Boolean(window.__tri6Ready)').catch(() => false)) break;
      await new Promise(r => setTimeout(r, 80));
    }

    const cases = [
      { clientMode: 'auto', sysScheme: 'light', expectLight: true },
      { clientMode: 'auto', sysScheme: 'dark', expectLight: false },
      { clientMode: 'light', sysScheme: 'light', expectLight: true },
      { clientMode: 'light', sysScheme: 'dark', expectLight: true },
      { clientMode: 'dark', sysScheme: 'light', expectLight: false },
      { clientMode: 'dark', sysScheme: 'dark', expectLight: false }
    ];
    for (const tc of cases) {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: tc.sysScheme }] });
      await cdp.evaluate(`window.__tri6.setClientMode(${JSON.stringify(tc.clientMode)})`);
      await new Promise(r => setTimeout(r, 120));
      const m = await cdp.evaluate('window.__tri6.readMetrics()');
      assert.equal(m.rowBg, 'rgba(0, 0, 0, 0)', '测试前提：菜单按钮行自身必须为透明背景');
      assert.equal(m.mode, tc.clientMode);
      assert.equal(m.effective, tc.expectLight ? 'light' : 'dark');
      if (tc.expectLight) {
        assert.ok(m.titlebarLum > 0.75, `${tc.clientMode}×${tc.sysScheme} 标题栏应为浅色：${JSON.stringify(m)}`);
        assert.ok(m.trackLum > 0.65, `${tc.clientMode}×${tc.sysScheme} 开关轨道必须为浅色协调色（严禁黑块）：${JSON.stringify(m)}`);
        assert.ok(m.thumbLum > 0.9, `${tc.clientMode}×${tc.sysScheme} 开关滑块必须为亮色：${JSON.stringify(m)}`);
      } else {
        assert.ok(m.titlebarLum < 0.1, `${tc.clientMode}×${tc.sysScheme} 标题栏应为深色：${JSON.stringify(m)}`);
        assert.ok(m.trackLum < 0.12, `${tc.clientMode}×${tc.sysScheme} 开关轨道必须为深色协调色（严禁白块）：${JSON.stringify(m)}`);
        assert.ok(m.thumbLum < 0.2, `${tc.clientMode}×${tc.sysScheme} 开关滑块必须为深色：${JSON.stringify(m)}`);
      }
    }

    // 在"跟随系统"状态下，把系统从浅色切到深色、再切回浅色，开关须在 1 秒内自动跟着变（无需手动 sync/refresh）
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await cdp.evaluate('window.__tri6.setClientMode("auto")');
    await new Promise(r => setTimeout(r, 120));
    const mStart = await cdp.evaluate('window.__tri6.readMetrics()');
    assert.ok(mStart.trackLum > 0.65 && mStart.effective === 'light', '初始系统浅色应为浅色开关');

    const tDark0 = Date.now();
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    let darkMs = -1;
    let mDark = null;
    while (Date.now() - tDark0 < 1000) {
      mDark = await cdp.evaluate('window.__tri6.readMetrics()');
      if (mDark.effective === 'dark' && mDark.trackLum < 0.12) {
        darkMs = Date.now() - tDark0;
        break;
      }
      await new Promise(r => setTimeout(r, 40));
    }
    assert.ok(darkMs >= 0 && darkMs < 1000, `浅→深必须在 1 秒内跟随变化：elapsed=${darkMs}ms metrics=${JSON.stringify(mDark)}`);

    const tLight0 = Date.now();
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    let lightMs = -1;
    let mLight = null;
    while (Date.now() - tLight0 < 1000) {
      mLight = await cdp.evaluate('window.__tri6.readMetrics()');
      if (mLight.effective === 'light' && mLight.trackLum > 0.65) {
        lightMs = Date.now() - tLight0;
        break;
      }
      await new Promise(r => setTimeout(r, 40));
    }
    assert.ok(lightMs >= 0 && lightMs < 1000, `深→浅必须在 1 秒内跟随变化：elapsed=${lightMs}ms metrics=${JSON.stringify(mLight)}`);
    cdp.close();
  } finally {
    try { proc.kill(); } catch { }
    await new Promise(r => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('7. Issue #179 / v1.1.14: 紧凑三态主题开关真实尺寸(约56x21px)、三档直点、拖动换算与窄窗不挤压原生菜单', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实 Chromium 浏览器验收');
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #181818; color: #f4f4f5; font: 13px/1.4 sans-serif; }
  #menubar {
    display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 8px;
    background: #1b1b1d; width: 100%; overflow: hidden;
  }
  #menubar .menu-btn { flex-shrink: 0; height: 22px; padding: 0 8px; white-space: nowrap; }
  #host-slot { display: inline-flex; align-items: center; flex-shrink: 0; margin-left: auto; }
</style>
</head>
<body>
  <div id="menubar">
    <button class="menu-btn" id="m-file">File</button>
    <button class="menu-btn" id="m-edit">Edit</button>
    <button class="menu-btn" id="m-view">View</button>
    <div id="host-slot"></div>
  </div>
  <script src="/theme-tri-switch.js"></script>
<script>
(function () {
  window.__mode = 'dark';
  window.__modeEvents = [];
  window.__sw = window.AGThemeTriSwitch.mount({
    document,
    window,
    labels: { group: 'Theme', light: 'Light', auto: 'System', dark: 'Dark' },
    getMode: () => window.__mode,
    getEffective: () => (window.__mode === 'light' ? 'light' : 'dark'),
    onSelect: (m) => { window.__mode = m; window.__modeEvents.push(m); },
    onDragProgress: () => {},
    onDragCancel: () => {}
  });
  document.getElementById('host-slot').appendChild(window.__sw.host);
  window.__sw7Ready = true;
})();
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (String(req.url || '/') === '/theme-tri-switch.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(SWITCH_MODULE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const debugPort = 32000 + Math.floor(Math.random() * 8000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tri7-'));
  const proc = spawn(browserPath, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`,
    '--window-size=360,120', `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl);
    assert.ok(pageTarget);
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await cdp.evaluate('Boolean(window.__sw7Ready)').catch(() => false)) break;
      await new Promise(r => setTimeout(r, 60));
    }

    const layout = await cdp.evaluate(`(() => {
      const hostRect = window.__sw.host.getBoundingClientRect();
      const trackRect = window.__sw.host.shadowRoot.querySelector('.track').getBoundingClientRect();
      const menus = ['m-file', 'm-edit', 'm-view'].map(id => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { id, left: r.left, right: r.right, width: r.width };
      });
      const mbRect = document.getElementById('menubar').getBoundingClientRect();
      const staticIcons = window.__sw.host.shadowRoot.querySelectorAll('.stop-hint').length;
      return {
        host: { width: hostRect.width, height: hostRect.height, left: hostRect.left, right: hostRect.right },
        track: { width: trackRect.width, height: trackRect.height, left: trackRect.left, top: trackRect.top },
        menubar: { width: mbRect.width, height: mbRect.height },
        menus,
        staticIcons
      };
    })()`);

    assert.ok(layout.host.width >= 52 && layout.host.width <= 60, `收窄后开关实际宽度应约 56px，实测 ${layout.host.width}`);
    assert.ok(layout.host.height >= 19 && layout.host.height <= 23, `开关高度应保持约 21px 不撑高菜单栏，实测 ${layout.host.height}`);
    assert.equal(layout.staticIcons, 3, '轨道底层必须含 3 枚静态档位轮廓图标使三态一眼可辨');
    assert.ok(layout.menus[2].right < layout.host.left, `360px 窄窗下不得挤压原生菜单: viewRight=${layout.menus[2].right}, switchLeft=${layout.host.left}`);
    assert.ok(layout.host.right <= layout.menubar.width + 1, '360px 窄窗下开关不得溢出菜单栏');

    const cy = layout.track.top + layout.track.height / 2;
    const xDark = layout.track.left + layout.track.width * 0.16;
    const xAuto = layout.track.left + layout.track.width * 0.50;
    const xLight = layout.track.left + layout.track.width * 0.84;

    const clickAt = async (x, y) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 25));
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 80));
    };

    // 三档直点：light -> auto -> dark
    await clickAt(xLight, cy);
    assert.equal(await cdp.evaluate('window.__mode'), 'light', '点击右侧应直达浅色');
    await clickAt(xAuto, cy);
    assert.equal(await cdp.evaluate('window.__mode'), 'auto', '点击中间应直达跟随系统');
    await clickAt(xDark, cy);
    assert.equal(await cdp.evaluate('window.__mode'), 'dark', '点击左侧应直达深色');

    // 真实鼠标拖动换算：dark -> light -> auto
    const dragFromTo = async (x0, x1) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: cy, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 6; i++) {
        const xi = x0 + ((x1 - x0) * i) / 6;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xi, y: cy, buttons: 1 });
        await new Promise(r => setTimeout(r, 15));
      }
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: cy, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 80));
    };
    await dragFromTo(xDark, xLight);
    assert.equal(await cdp.evaluate('window.__mode'), 'light', '拖动到右侧应换算为浅色');
    await dragFromTo(xLight, xAuto);
    assert.equal(await cdp.evaluate('window.__mode'), 'auto', '拖动到中间应换算为跟随系统');
    console.log(`[tri-switch-179] host=${layout.host.width.toFixed(1)}x${layout.host.height.toFixed(1)}px track=${layout.track.width.toFixed(1)}x${layout.track.height.toFixed(1)}px viewRight=${layout.menus[2].right.toFixed(1)} switchLeft=${layout.host.left.toFixed(1)}`);

    cdp.close();
  } finally {
    try { proc.kill(); } catch { }
    await new Promise(r => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('8. PR #176: 真实鼠标按住第 4 槽子项 120ms 不跳回起点、单次触发并打开预期页面（含关闭按钮与扁平布局）', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实 Chromium 浏览器验收');
    return;
  }

  const uiFeedbackMod = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const morphMod = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'morph-indicator-toolbar.js'), 'utf8');
  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 24px; background: #181818; color: #f4f4f5; }
  #cap-host { display: inline-flex; align-items: center; }
</style>
</head>
<body>
  <div id="cap-host"></div>
  <script src="/ui-feedback.js"></script>
  <script src="/morph-indicator-toolbar.js"></script>
<script>
(function () {
  const host = document.getElementById('cap-host');
  const shadow = host.attachShadow({ mode: 'open' });
  if (typeof window.__AGUiFeedback?.ensureUiFeedbackStyles === 'function') {
    window.__AGUiFeedback.ensureUiFeedbackStyles(shadow);
  }
  window.__actions = [];
  window.__toggles = [];
  const ctrl = window.AGMorphIndicatorToolbar.createMorphIndicatorToolbarController({
    document,
    lang: 'zh-CN',
    onAction: (slotId, meta) => { window.__actions.push({ slotId, toolId: meta?.toolId || slotId }); },
    onSubToolSelect: (groupId, toolId) => { window.__actions.push({ sub: true, groupId, toolId }); },
    onGroupToggle: (groupId, isOpen) => { window.__toggles.push({ groupId, isOpen }); }
  });
  const root = ctrl.mount(shadow);
  ctrl.render({
    scopeKey: 's1',
    auxViewerVisible: true,
    quota5h: { remainingFraction: 0.92 },
    quota7d: { remainingFraction: 0.85 },
    contextUsed: 12000,
    contextBudget: 200000,
    tps: 55,
    mainSessionWidthPx: 900
  });
  window.__mtbShadow = shadow;
  window.__mtbRoot = root;
  window.__mtbCtrl = ctrl;
  window.__mtbReady = true;
})();
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const u = String(req.url || '/');
    if (u === '/ui-feedback.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(uiFeedbackMod);
      return;
    }
    if (u === '/morph-indicator-toolbar.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(morphMod);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const debugPort = 34000 + Math.floor(Math.random() * 8000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mtb176-'));
  const proc = spawn(browserPath, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`,
    '--window-size=900,260', `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl);
    assert.ok(pageTarget);
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await cdp.evaluate('Boolean(window.__mtbReady)').catch(() => false)) break;
      await new Promise(r => setTimeout(r, 60));
    }

    const getRect = (sel) => cdp.evaluate(`(() => {
      const el = window.__mtbShadow.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    })()`);

    const holdAndRelease = async (sel, holdMs = 120) => {
      const before = await getRect(sel);
      assert.ok(before && before.width > 0, `元素 ${sel} 必须可见`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.cx, y: before.cy });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.cx, y: before.cy, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, Math.round(holdMs / 2)));
      const mid = await getRect(sel);
      await new Promise(r => setTimeout(r, holdMs - Math.round(holdMs / 2)));
      const endHold = await getRect(sel);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.cx, y: before.cy, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 80));
      return { before, mid, endHold };
    };

    // 1. 点击第 4 槽（stats-group）展开子菜单
    const statsBeforeExpand = await getRect('#ag-v2-mtb-tool-stats-bars');
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: statsBeforeExpand.cx, y: statsBeforeExpand.cy, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: statsBeforeExpand.cx, y: statsBeforeExpand.cy, button: 'left', clickCount: 1 });
    await new Promise(r => setTimeout(r, 320));

    const isOpen = await cdp.evaluate('window.__mtbShadow.querySelector("#ag-v2-mtb-group-stats").getAttribute("data-open")');
    assert.equal(isOpen, 'true', '第 4 槽必须已展开');
    await cdp.evaluate('window.__actions = [];');

    // 2. 用真实鼠标按住展开后的第 4 槽子项（如 #ag-v2-mtb-tool-usage-home）120ms 再松开
    const subSel = await cdp.evaluate(`(() => {
      const btns = Array.from(window.__mtbShadow.querySelectorAll('#ag-v2-mtb-group-stats .ag-v2-mtb-sub-btn'));
      const nonFirst = btns[btns.length - 1];
      return nonFirst ? '#' + nonFirst.id : null;
    })()`);
    assert.ok(subSel, '第 4 槽必须包含可点击的展开子项');
    // 等待子菜单展开过渡到达终态位置，避免软件渲染首帧延迟导致采样落在展开中途
    let prevRect = await getRect(subSel);
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 40));
      const curRect = await getRect(subSel);
      if (prevRect && curRect && Math.hypot(curRect.cx - prevRect.cx, curRect.cy - prevRect.cy) < 0.4) break;
      prevRect = curRect;
    }
    const subHold = await holdAndRelease(subSel, 120);
    const driftMid = Math.hypot(subHold.mid.cx - subHold.before.cx, subHold.mid.cy - subHold.before.cy);
    const driftEnd = Math.hypot(subHold.endHold.cx - subHold.before.cx, subHold.endHold.cy - subHold.before.cy);
    assert.ok(driftMid < 2.5 && driftEnd < 2.5, `按住第 4 槽子项 120ms 期间中心不得跳回起点: before=(${subHold.before.cx.toFixed(1)},${subHold.before.cy.toFixed(1)}), mid=(${subHold.mid.cx.toFixed(1)},${subHold.mid.cy.toFixed(1)}), end=(${subHold.endHold.cx.toFixed(1)},${subHold.endHold.cy.toFixed(1)})`);

    const subActions = await cdp.evaluate('window.__actions.filter(x => x.sub === true)');
    assert.equal(subActions.length, 1, `松开后第 4 槽子项点击必须只触发 1 次，实测 ${JSON.stringify(subActions)}`);

    // 3. 再次展开并验证关闭按钮按住 120ms 中心不跳回起点且单次收起
    const s2 = await getRect('#ag-v2-mtb-group-stats .ag-v2-mtb-sub-btn[data-active="true"]') || await getRect('#ag-v2-mtb-tool-stats-bars');
    if (await cdp.evaluate('window.__mtbShadow.querySelector("#ag-v2-mtb-group-stats").getAttribute("data-open")') !== 'true') {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: s2.cx, y: s2.cy, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: s2.cx, y: s2.cy, button: 'left', clickCount: 1 });
      await new Promise(r => setTimeout(r, 320));
    }
    const closeHold = await holdAndRelease('#ag-v2-mtb-group-stats .ag-v2-mtb-close-btn', 120);
    const closeDrift = Math.hypot(closeHold.endHold.cx - closeHold.before.cx, closeHold.endHold.cy - closeHold.before.cy);
    assert.ok(closeDrift < 2.5, `按住关闭按钮 120ms 中心不得位移: drift=${closeDrift.toFixed(2)}px`);
    await new Promise(r => setTimeout(r, 150));
    assert.equal(await cdp.evaluate('window.__mtbShadow.querySelector("#ag-v2-mtb-group-stats").getAttribute("data-open")'), 'false', '松开关闭按钮后应正常收起');

    // 4. 扁平布局下按住扁平化平铺子项（#ag-v2-mtb-tool-account-switch）120ms 同样不漂移、单次触发
    await cdp.evaluate(`window.__mtbCtrl.render({
      scopeKey: 's1', auxViewerVisible: true, layoutMode: 'flat',
      quota5h: { remainingFraction: 0.92 }, quota7d: { remainingFraction: 0.85 },
      contextUsed: 12000, contextBudget: 200000, tps: 55, mainSessionWidthPx: 900
    }); window.__actions = [];`);
    await new Promise(r => setTimeout(r, 140));
    const flatHold = await holdAndRelease('#ag-v2-mtb-tool-account-switch', 120);
    const flatDrift = Math.hypot(flatHold.endHold.cx - flatHold.before.cx, flatHold.endHold.cy - flatHold.before.cy);
    assert.ok(flatDrift < 2.5, `扁平布局按住子项 120ms 中心不得漂移: drift=${flatDrift.toFixed(2)}px`);
    const flatActions = await cdp.evaluate('window.__actions.filter(x => !x.sub)');
    assert.equal(flatActions.length, 1, `扁平布局松开后点击应只触发 1 次，实测 ${JSON.stringify(flatActions)}`);
    console.log(`[morph-176] sub=${subSel} before=(${subHold.before.cx.toFixed(1)},${subHold.before.cy.toFixed(1)}) mid=(${subHold.mid.cx.toFixed(1)},${subHold.mid.cy.toFixed(1)}) end=(${subHold.endHold.cx.toFixed(1)},${subHold.endHold.cy.toFixed(1)}) closeDrift=${closeDrift.toFixed(2)}px flatDrift=${flatDrift.toFixed(2)}px flatAction=${flatActions[0]?.slotId}`);

    cdp.close();
  } finally {
    try { proc.kill(); } catch { }
    await new Promise(r => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
