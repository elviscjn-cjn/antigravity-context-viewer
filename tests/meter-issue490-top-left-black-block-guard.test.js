'use strict';
/**
 * Issue #490 专项回归测试：
 * 根治 macOS 点击顶部状态栏图标时，窗口左边顶部 (0, 0) 区域出现异常黑块的四大类隐患：
 * 1. FSP Proto 全部 4 个 Pack（Card 01-12）全部 6 类跟随 Tooltip 挂载默认 hidden / display:none / 0x0；
 * 2. 顶栏胶囊 #ag-v2-mtb-quota-preview 先定位后 showPopover + 零尺寸与聚合菜单接管保护，以及 #ag-status-pill-menu-host 零尺寸透明壳与 :host([hidden]) 强隐藏；
 * 3. macOS 下 syncStandaloneTitlebarMask 严格避让左上红黄绿交通灯 (>=78px) 与 .agy-inset-shell > div.absolute.left-0.top-0 救援容器，且宿主容器永不渲染黑底或焦点黑框；
 * 4. 全部 body Portal Host 外壳、主宿主浮层承载体与悬浮提示节点的零尺寸透明壳与 [hidden] 强隐藏守卫。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const insightsMod = require('../src/renderer/insights-and-views.js');

const ROOT = path.resolve(__dirname, '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function findBrowser() {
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
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

/** 启动临时 HTTP 服务 + 无头 Chromium 并执行指定页面审计函数 */
async function runInHeadlessBrowser(t, routes, evalExpression) {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return null;
  }

  const server = http.createServer((req, res) => {
    const entry = routes[req.url] || routes['/'];
    res.writeHead(200, { 'Content-Type': entry.contentType || 'text/html; charset=utf-8' });
    res.end(entry.body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 43500 + Math.floor(Math.random() * 4000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue490-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,820', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP target must appear');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const evalJs = async (expression) => {
      const id = ++seq;
      const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true }
      }));
      const res = await p;
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const ready = await evalJs('document.readyState === "complete" && typeof window.runIssue490Audit === "function"').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    return await evalJs(evalExpression);
  } finally {
    await close();
  }
}

test('1. 真实 Chromium: FSP 全部 4 个 Pack 的 6 类 Tooltip 挂载默认 hidden/0x0 且左上角零异常浮块', async (t) => {
  const stylesCss = readRel('src/renderer/styles.css');
  const fspSrc = readRel('src/renderer/full-session-panel.js');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Issue #490 FSP 4-Pack Tooltip Guard</title>
<style>
html, body { margin: 0; padding: 0; width: 1280px; height: 820px; overflow: hidden; background: #141519; }
</style>
</head>
<body>
<div id="ag-host" data-dock="page" data-theme="dark" style="position:fixed;left:220px;top:64px;width:960px;height:700px;"></div>
<script>
window.__AG_TR__ = (k, zh, tw, en) => zh || en || '';
window.__AGTranslateText = (s) => s;
</script>
<script src="/fsp.js"></script>
<script>
window.runIssue490Audit = function() {
  const host = document.getElementById('ag-host');
  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '';
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(stylesCss)};
  shadow.appendChild(styleEl);

  const root = document.createElement('div');
  root.id = 'fsp-root';
  root.className = 'fsp-root';
  root.style.cssText = 'position:relative;width:100%;height:100%;padding:8px;box-sizing:border-box;overflow:auto;';

  const makeCard = (id, w = 560, h = 320) => {
    const d = document.createElement('div');
    d.id = id;
    d.className = 'fsp-card';
    d.setAttribute('data-fsp-proto', '1');
    d.style.cssText = 'width:' + w + 'px;height:' + h + 'px;min-height:' + h + 'px;flex:0 0 auto;position:relative;margin-bottom:8px;';
    root.appendChild(d);
    return d;
  };
  const c02Host = makeCard('fsp-card-request-cost', 920, 320);
  const c04Host = makeCard('fsp-card-execution-trace', 520, 260);
  const c05Host = makeCard('fsp-card-token-breakdown', 520, 260);
  const c06Host = makeCard('fsp-card-timing-speed', 520, 260);
  const c07Host = makeCard('fsp-card-context-inspector', 520, 260);
  const c11Host = makeCard('fsp-card-agent-collab', 520, 260);
  shadow.appendChild(root);

  const now = Date.now();
  const requests = Array.from({ length: 24 }, (_, idx) => ({
    n: idx + 1,
    stepIndex: idx + 1,
    turnIndex: Math.floor(idx / 6) + 1,
    tsMs: now - (24 - idx) * 2500,
    model: 'Gemini 4 Neon',
    agent: idx % 2 === 0 ? 'main' : 'researcher',
    contextTokens: 120000 + idx * 3200,
    freshInputTokens: 2800,
    cacheReadTokens: 117200 + idx * 3200,
    cacheWriteTokens: idx === 4 ? 12000 : 0,
    outputTokens: 640,
    thinkingTokens: 180,
    cacheHitPct: idx === 0 ? 0 : 97.6,
    ttftSec: 2.1 + (idx % 3) * 0.5,
    totalDurationSec: 6.4 + (idx % 4) * 1.1,
    tps: 168,
    costUSD: 0.06,
    savedUSD: 0.54,
    comp: idx === 12,
    isCompaction: idx === 12,
    compactedFrom: 180000
  }));

  const liveData = {
    contextLimit: 512000,
    contextUsed: 196000,
    requests,
    breakdown: {
      system: 14000,
      tools: 18000,
      rules: 9000,
      skills: 6000,
      dialogue: 78000,
      toolResults: 32000,
      files: 27000,
      thinking: 12000
    },
    agents: [
      {
        name: 'main',
        label: 'Main',
        role: 'coordinator',
        model: 'Gemini 4 Neon',
        status: 'running',
        reqCount: 14,
        recentReq: 3,
        cacheHitPct: 97,
        costUSD: 0.84,
        pricedCount: 14,
        durationSec: 42,
        totalTokens: 145000,
        taskTitle: 'Audit top-left black block'
      },
      {
        name: 'researcher',
        label: 'Researcher',
        role: 'explorer',
        model: 'Gemini 4 Neon',
        status: 'completed',
        reqCount: 10,
        recentReq: 0,
        cacheHitPct: 95,
        costUSD: 0.42,
        pricedCount: 10,
        durationSec: 28,
        totalTokens: 86000,
        taskTitle: 'Inspect fixed portals'
      }
    ]
  };

  const mounted = [];
  mounted.push(window.__AGProtoPackA.mountCard02(c02Host, liveData, { width: 920, height: 320, theme: 'dark', lang: 'zh-CN' }));
  mounted.push(window.__AGProtoPackB.mountCard04(c04Host, liveData, { width: 520, height: 260, theme: 'dark', lang: 'zh-CN' }));
  mounted.push(window.__AGProtoPackB.mountCard05(c05Host, liveData, { width: 520, height: 260, theme: 'dark', lang: 'zh-CN' }));
  mounted.push(window.__AGProtoPackB.mountCard06(c06Host, liveData, { width: 520, height: 260, theme: 'dark', lang: 'zh-CN' }));
  mounted.push(window.__AGProtoPackC.mountCard07(c07Host, liveData, { width: 520, height: 260, theme: 'dark', lang: 'zh-CN' }));
  mounted.push(window.__AGProtoPackD.mountCard11(c11Host, liveData, { width: 520, height: 260, theme: 'dark', lang: 'zh-CN' }));

  const sampleTip = (sel) => {
    const el = shadow.querySelector(sel) || document.querySelector(sel);
    if (!el) return { exists: false };
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      exists: true,
      hidden: Boolean(el.hidden),
      ariaHidden: el.getAttribute('aria-hidden'),
      display: cs.display,
      width: r.width,
      height: r.height,
      left: r.left,
      top: r.top
    };
  };

  const selectors = [
    '#fsp-proto-tip',
    '.agp-b-tip-04',
    '.agp-b-tip-05',
    '.agp-b-tip-06',
    '.fsp-pc-tip',
    '#fsp-pd-tip'
  ];

  const onMount = {};
  for (const sel of selectors) {
    onMount[sel] = sampleTip(sel);
  }

  // 验证悬停 Card 02 后离开，#fsp-proto-tip 显示再彻底回到 hidden/display:none/0x0
  const cv02 = c02Host.querySelector('canvas[data-rp]');
  const c02Diag = {
    hasCv: Boolean(cv02),
    hasGeom: Boolean(cv02?._pulseGeom),
    barsLen: cv02?._pulseGeom?.bars?.length || 0,
    c02W: c02Host.clientWidth,
    c02H: c02Host.clientHeight
  };
  let c02Hover = null;
  let c02Leave = null;
  if (cv02 && cv02._pulseGeom && cv02._pulseGeom.bars && cv02._pulseGeom.bars.length) {
    const cr = cv02.getBoundingClientRect();
    const bar = cv02._pulseGeom.bars[0];
    cv02.dispatchEvent(new PointerEvent('pointermove', {
      clientX: cr.left + bar.x + Math.max(1, Math.min(bar.w * 0.5, 4)),
      clientY: cr.top + Math.max(24, cr.height * 0.5),
      bubbles: true,
      composed: true
    }));
    c02Hover = sampleTip('#fsp-proto-tip');
    cv02.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, composed: true }));
    c02Leave = sampleTip('#fsp-proto-tip');
  }

  // 扫描 ShadowRoot 与 document.body 中所有 fixed 元素，确认左上角 (0..220, 0..140) 无可见不透明浮块
  const leakNodes = [];
  const checkLeaks = (nodes, scopeName) => {
    for (const el of nodes) {
      if (el.id === 'ag-host') continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.left < 220 && r.top < 140) {
        leakNodes.push({ scope: scopeName, id: el.id, cls: el.className, left: r.left, top: r.top, w: r.width, h: r.height, bg: cs.backgroundColor });
      }
    }
  };
  checkLeaks(shadow.querySelectorAll('*'), 'shadow');
  checkLeaks(document.body.querySelectorAll('*'), 'body');

  for (const h of mounted) {
    try { h?.destroy?.(); } catch {}
    try { h?.dispose?.(); } catch {}
  }

  return { onMount, c02Diag, c02Hover, c02Leave, leakNodes };
};
</script>
</body>
</html>`;

  const res = await runInHeadlessBrowser(t, {
    '/': { body: html, contentType: 'text/html; charset=utf-8' },
    '/fsp.js': { body: fspSrc, contentType: 'application/javascript; charset=utf-8' }
  }, 'window.runIssue490Audit()');
  if (!res) return;

  for (const sel of ['#fsp-proto-tip', '.agp-b-tip-04', '.agp-b-tip-05', '.agp-b-tip-06', '#fsp-pd-tip']) {
    const st = res.onMount[sel];
    assert.ok(st && st.exists, `${sel} 必须挂载在 ShadowRoot 内`);
    assert.equal(st.hidden, true, `${sel} 挂载初始必须 hidden=true`);
    assert.equal(st.ariaHidden, 'true', `${sel} 挂载初始必须 aria-hidden="true"`);
    assert.equal(st.display, 'none', `${sel} 挂载初始计算样式必须 display:none`);
    assert.equal(st.width, 0, `${sel} 挂载初始宽度必须为 0`);
    assert.equal(st.height, 0, `${sel} 挂载初始高度必须为 0`);
  }
  // Pack C .fsp-pc-tip 按需创建；若已存在同样必须 hidden/0x0
  if (res.onMount['.fsp-pc-tip']?.exists) {
    assert.equal(res.onMount['.fsp-pc-tip'].hidden, true);
    assert.equal(res.onMount['.fsp-pc-tip'].display, 'none');
    assert.equal(res.onMount['.fsp-pc-tip'].width, 0);
  }

  assert.ok(res.c02Hover && res.c02Hover.hidden === false && res.c02Hover.width > 100, `Card 02 悬停时 #fsp-proto-tip 应正常显现 (diag=${JSON.stringify(res.c02Diag)}, hover=${JSON.stringify(res.c02Hover)})`);
  assert.ok(res.c02Leave && res.c02Leave.hidden === true && res.c02Leave.display === 'none' && res.c02Leave.width === 0, 'Card 02 离开后 #fsp-proto-tip 必须复原 hidden/display:none/0x0');
  assert.deepEqual(res.leakNodes, [], `左上角区域不得出现任何可见 fixed 黑块，实际检测到: ${JSON.stringify(res.leakNodes)}`);
});

test('2. 真实 Chromium: 顶栏胶囊 quotaPreview 与 status-pill 菜单在零尺寸锚点/聚合接管下绝不落左上角闪黑块', async (t) => {
  const morphSrc = readRel('src/renderer/morph-indicator-toolbar.js');
  const pillSrc = readRel('src/renderer/status-pill.js');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Issue #490 Toolbar Popover & Status Pill Guard</title>
<style>
html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #141519; color: #ececef; font-family: system-ui, sans-serif; }
#topbar { position: fixed; top: 8px; left: 320px; height: 32px; display: flex; align-items: center; gap: 12px; }
</style>
</head>
<body>
<div id="topbar">
  <div id="morph-host"></div>
  <div id="pill-anchor"></div>
</div>
<script src="/morph.js"></script>
<script src="/pill.js"></script>
<script>
window.runIssue490Audit = function() {
  // === A. 顶栏胶囊 #ag-v2-mtb-quota-preview 审计 ===
  const morphHost = document.getElementById('morph-host');
  const morphCtrl = window.AGMorphIndicatorToolbar.createMorphIndicatorToolbarController({
    doc: document,
    win: window,
    mountTarget: morphHost,
    lang: 'zh-CN'
  });
  const morphRoot = morphCtrl.mount(morphHost);
  window.AGMorphIndicatorToolbar.renderMorphToolbarUI(morphRoot, {
    __allowWhileHidden: true,
    primaryRing: {
      percent: 82,
      status: 'normal',
      activeWindow: '5h',
      tooltip: '5H 剩余 82% · 7D 剩余 64%',
      preview: '5H 82% · 7D 64%'
    },
    secondaryRing: { percent: 45, pctText: '45%' }
  });

  const previewEl = document.getElementById('ag-v2-mtb-quota-preview');
  const quotaBtn = document.getElementById('ag-v2-mtb-slot-ring-primary');
  const previewMount = {
    exists: Boolean(previewEl),
    hidden: Boolean(previewEl?.hidden),
    ariaHidden: previewEl?.getAttribute('aria-hidden'),
    display: previewEl ? getComputedStyle(previewEl).display : '',
    width: previewEl ? previewEl.getBoundingClientRect().width : -1,
    height: previewEl ? previewEl.getBoundingClientRect().height : -1
  };

  const showPopoverCalls = [];
  if (previewEl) {
    const origShowPopover = typeof previewEl.showPopover === 'function' ? previewEl.showPopover.bind(previewEl) : null;
    previewEl.showPopover = function() {
      showPopoverCalls.push({
        hiddenAtCall: Boolean(previewEl.hidden),
        leftAtCall: parseFloat(previewEl.style.left || '0') || 0,
        topAtCall: parseFloat(previewEl.style.top || '0') || 0
      });
      if (origShowPopover) return origShowPopover();
    };
  }

  // A1: 锚点隐藏（零尺寸）下触发 focus -> 绝不调用 showPopover 也不脱隐
  morphHost.style.display = 'none';
  quotaBtn.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
  const zeroAnchorResult = {
    calls: showPopoverCalls.length,
    hidden: Boolean(previewEl?.hidden),
    ariaHidden: previewEl?.getAttribute('aria-hidden')
  };
  morphHost.style.display = '';

  // A2: 外层存在聚合菜单接管 style[data-ag-quota-ring-hover-menu="true"] -> 静默拦截，不调用 showPopover
  const supStyle = document.createElement('style');
  supStyle.setAttribute('data-ag-quota-ring-hover-menu', 'true');
  supStyle.textContent = '#ag-v2-mtb-quota-preview { display: none !important; }';
  document.head.appendChild(supStyle);
  quotaBtn.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
  const suppressedResult = {
    calls: showPopoverCalls.length,
    hidden: Boolean(previewEl?.hidden),
    ariaHidden: previewEl?.getAttribute('aria-hidden')
  };
  supStyle.remove();

  // A3: 正常锚点下触发 focus -> 必须先算出正坐标 (left > 8, top > 8) 再调用 showPopover，blur 后立刻复原 hidden
  quotaBtn.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
  const validShowCall = showPopoverCalls[0] || null;
  const shownRect = previewEl ? previewEl.getBoundingClientRect() : null;
  quotaBtn.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
  const afterBlur = {
    hidden: Boolean(previewEl?.hidden),
    ariaHidden: previewEl?.getAttribute('aria-hidden'),
    display: previewEl ? getComputedStyle(previewEl).display : '',
    width: previewEl ? previewEl.getBoundingClientRect().width : -1
  };

  // === B. 状态胶囊 #ag-status-pill-menu-host 审计 ===
  const pillAnchor = document.getElementById('pill-anchor');
  const pillCtrl = window.AGStatusPill.createSessionStatusPillController({
    doc: document,
    win: window,
    lang: 'zh-CN',
    theme: 'dark'
  });
  pillAnchor.appendChild(pillCtrl.host);
  pillCtrl.sync({ sessionId: 'sess-490', status: 'in_progress', percent: 42, theme: 'dark', lang: 'zh-CN' });

  // B1: 锚点隐藏（零尺寸）下调用 openMenu -> 不落左上角，保持关闭与 hidden
  pillAnchor.style.display = 'none';
  pillCtrl.openMenu();
  const menuHost0 = pillCtrl.getMenuHost();
  const pillZeroAnchor = {
    menuOpen: pillCtrl.getState().menuOpen,
    hostHidden: Boolean(menuHost0?.hidden),
    hostDisplay: menuHost0 ? getComputedStyle(menuHost0).display : ''
  };
  pillAnchor.style.display = '';

  // B2: 正常锚点下打开菜单 -> #ag-status-pill-menu-host 自身为 0x0 透明外壳，menuCard 在锚点下方而非 (0,0)
  pillCtrl.openMenu();
  const menuHost = pillCtrl.getMenuHost();
  const mhCs = menuHost ? getComputedStyle(menuHost) : null;
  const mhRect = menuHost ? menuHost.getBoundingClientRect() : null;
  const menuCard = menuHost?.shadowRoot?.querySelector('.ag-sp-menu');
  const mcRect = menuCard ? menuCard.getBoundingClientRect() : null;
  const pillOpenState = {
    menuOpen: pillCtrl.getState().menuOpen,
    hostHidden: Boolean(menuHost?.hidden),
    hostWidth: mhRect ? mhRect.width : -1,
    hostHeight: mhRect ? mhRect.height : -1,
    hostBg: mhCs ? mhCs.backgroundColor : '',
    hostBorderTop: mhCs ? mhCs.borderTopWidth : '',
    hostShadow: mhCs ? mhCs.boxShadow : '',
    cardLeft: mcRect ? mcRect.left : -1,
    cardTop: mcRect ? mcRect.top : -1,
    cardWidth: mcRect ? mcRect.width : -1
  };

  // B3: 关闭菜单后宿主与卡片均恢复 hidden=true 且 display:none / 0x0
  pillCtrl.closeMenu({ restoreFocus: false });
  const pillClosedState = {
    menuOpen: pillCtrl.getState().menuOpen,
    hostHidden: Boolean(menuHost?.hidden),
    hostDisplay: menuHost ? getComputedStyle(menuHost).display : '',
    cardHidden: Boolean(menuCard?.hidden),
    cardDisplay: menuCard ? getComputedStyle(menuCard).display : '',
    cardWidth: menuCard ? menuCard.getBoundingClientRect().width : -1
  };

  morphCtrl.destroy();
  pillCtrl.destroy();

  return {
    previewMount,
    zeroAnchorResult,
    suppressedResult,
    validShowCall,
    shownRect: shownRect ? { left: shownRect.left, top: shownRect.top, width: shownRect.width, height: shownRect.height } : null,
    afterBlur,
    pillZeroAnchor,
    pillOpenState,
    pillClosedState
  };
};
</script>
</body>
</html>`;

  const res = await runInHeadlessBrowser(t, {
    '/': { body: html, contentType: 'text/html; charset=utf-8' },
    '/morph.js': { body: morphSrc, contentType: 'application/javascript; charset=utf-8' },
    '/pill.js': { body: pillSrc, contentType: 'application/javascript; charset=utf-8' }
  }, 'window.runIssue490Audit()');
  if (!res) return;

  assert.equal(res.previewMount.exists, true);
  assert.equal(res.previewMount.hidden, true, '#ag-v2-mtb-quota-preview 挂载初始必须 hidden=true');
  assert.equal(res.previewMount.ariaHidden, 'true');
  assert.equal(res.previewMount.display, 'none', '#ag-v2-mtb-quota-preview 初始必须 display:none');
  assert.equal(res.previewMount.width, 0);
  assert.equal(res.previewMount.height, 0);

  assert.equal(res.zeroAnchorResult.calls, 0, '锚点零尺寸时绝不得调用 showPopover()');
  assert.equal(res.zeroAnchorResult.hidden, true);

  assert.equal(res.suppressedResult.calls, 0, '外层聚合菜单接管时绝不得调用 showPopover() 升 Top-Layer 闪黑块');
  assert.equal(res.suppressedResult.hidden, true);

  assert.ok(res.validShowCall, '有效锚点聚焦应调用 showPopover()');
  assert.equal(res.validShowCall.hiddenAtCall, false);
  assert.ok(res.validShowCall.leftAtCall > 100 && res.validShowCall.topAtCall > 20, `showPopover 调用前必须已定位在锚点附近而非 (0,0)/(8,8)，实际 left=${res.validShowCall.leftAtCall}, top=${res.validShowCall.topAtCall}`);
  assert.equal(res.afterBlur.hidden, true);
  assert.equal(res.afterBlur.display, 'none');
  assert.equal(res.afterBlur.width, 0);

  assert.equal(res.pillZeroAnchor.menuOpen, false, '状态胶囊锚点零尺寸时不得打开菜单落左上角');
  assert.equal(res.pillZeroAnchor.hostHidden, true);
  assert.equal(res.pillZeroAnchor.hostDisplay, 'none');

  assert.equal(res.pillOpenState.menuOpen, true);
  assert.equal(res.pillOpenState.hostHidden, false);
  assert.equal(res.pillOpenState.hostWidth, 0, '#ag-status-pill-menu-host 自身宽度必须恒为 0');
  assert.equal(res.pillOpenState.hostHeight, 0, '#ag-status-pill-menu-host 自身高度必须恒为 0');
  assert.equal(res.pillOpenState.hostBg, 'rgba(0, 0, 0, 0)', '#ag-status-pill-menu-host 背景必须透明');
  assert.equal(res.pillOpenState.hostBorderTop, '0px');
  assert.equal(res.pillOpenState.hostShadow, 'none');
  assert.ok(res.pillOpenState.cardLeft > 100 && res.pillOpenState.cardTop > 20, `状态下拉卡片必须锚定在胶囊下方而非左上角 (got ${res.pillOpenState.cardLeft}, ${res.pillOpenState.cardTop})`);

  assert.equal(res.pillClosedState.menuOpen, false);
  assert.equal(res.pillClosedState.hostHidden, true);
  assert.equal(res.pillClosedState.hostDisplay, 'none');
  assert.equal(res.pillClosedState.cardHidden, true);
  assert.equal(res.pillClosedState.cardDisplay, 'none');
  assert.equal(res.pillClosedState.cardWidth, 0);
});

test('3. Node 运行时: macOS 下 syncStandaloneTitlebarMask 避让交通灯 (>=78px) 与左上救援宿主，动态背景透明且关闭归零', () => {
  class MiniClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...items) { items.forEach((x) => x && this._set.add(x)); this._el._className = Array.from(this._set).join(' '); }
    remove(...items) { items.forEach((x) => this._set.delete(x)); this._el._className = Array.from(this._set).join(' '); }
    contains(x) { return this._set.has(x); }
  }
  class MiniEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this._className = '';
      this.classList = new MiniClassList(this);
      this.hidden = false;
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      this._computedStyle = { display: 'block', visibility: 'visible', opacity: '1', backgroundColor: 'rgba(0, 0, 0, 0)' };
      const map = new Map();
      this.style = {
        setProperty(k, v) { map.set(String(k), String(v)); },
        getPropertyValue(k) { return map.get(String(k)) || ''; },
        removeProperty(k) { map.delete(String(k)); }
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._set = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    setAttribute(k, v) { this.attrs.set(String(k), String(v)); }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
    }
    getBoundingClientRect() { return this._rect; }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSimple(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const visit = (n) => {
        for (const c of n.children) {
          if (matchesSimple(c, sel)) out.push(c);
          visit(c);
        }
      };
      visit(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  function matchesSimple(el, sel) {
    return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
      if (!part) return false;
      if (part === '.agy-inset-shell > div.absolute.left-0.top-0') {
        return el.tagName === 'DIV'
          && el.classList.contains('absolute')
          && el.classList.contains('left-0')
          && el.classList.contains('top-0')
          && Boolean(el.parentElement?.classList?.contains('agy-inset-shell'));
      }
      if (part === '.agy-inset-shell > div.absolute.left-0.top-0 button') {
        return el.tagName === 'BUTTON' && Boolean(el.parentElement && matchesSimple(el.parentElement, '.agy-inset-shell > div.absolute.left-0.top-0'));
      }
      if (part === '.agy-shell > div.shrink-0' || part === '.agy-shell > .shrink-0') {
        return el.tagName === 'DIV' && el.classList.contains('shrink-0') && Boolean(el.parentElement?.classList?.contains('agy-shell'));
      }
      if (part.startsWith('#')) return el.id === part.slice(1);
      if (part === 'button') return el.tagName === 'BUTTON';
      if (part === '[data-testid="title-menu-bar"]') return el.getAttribute('data-testid') === 'title-menu-bar';
      if (part === '[data-testid="custom-window-controls"]') return el.getAttribute('data-testid') === 'custom-window-controls';
      if (part === '[data-ag-left-sidebar-rescue="true"]') return el.getAttribute('data-ag-left-sidebar-rescue') === 'true';
      if (part === '.agy-shell') return el.classList.contains('agy-shell');
      if (part === 'header') return el.tagName === 'HEADER';
      return false;
    });
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MiniEl(tag, doc); },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); }
  };
  doc.documentElement = new MiniEl('html', doc);
  doc.head = new MiniEl('head', doc);
  doc.body = new MiniEl('body', doc);
  doc.body._computedStyle = { backgroundColor: 'rgb(24, 24, 27)' };

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6)' },
    getComputedStyle: (el) => el._computedStyle || { display: 'block', visibility: 'visible', opacity: '1', backgroundColor: 'rgba(0, 0, 0, 0)' }
  };

  // 场景 A: macOS 下无 title-menu-bar、侧栏完全收起 -> maskLeft 必须 >= 78 避让交通灯，且右侧不硬留 140px
  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  const titleRow = doc.createElement('div');
  titleRow.className = 'shrink-0';
  titleRow._rect = { left: 0, top: 0, right: 1440, bottom: 38, width: 1440, height: 38 };
  titleRow._computedStyle = {
    display: 'flex',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: 'rgb(24, 24, 27)',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'rgba(255, 255, 255, 0.08)'
  };
  shell.appendChild(titleRow);
  doc.body.appendChild(shell);

  const resA = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: true });
  assert.equal(resA.visible, true);
  assert.ok(resA.left >= 78, `macOS 无侧栏时 maskLeft 必须 >= 78 避让红黄绿交通灯 (实际 ${resA.left})`);
  assert.equal(resA.right, 0, 'macOS 无右上 Windows 三键时不应硬留 140px 缝隙');

  // 场景 B: 挂载 .agy-inset-shell > div.absolute.left-0.top-0 左上救援容器与展开按钮 (right=116) -> 精准避让
  const insetShell = doc.createElement('div');
  insetShell.className = 'agy-inset-shell';
  const floatHost = doc.createElement('div');
  floatHost.className = 'absolute left-0 top-0';
  floatHost._rect = { left: 0, top: 0, right: 118, bottom: 38, width: 118, height: 38 };
  const rescueBtn = doc.createElement('button');
  rescueBtn.setAttribute('data-ag-left-sidebar-rescue', 'true');
  rescueBtn._rect = { left: 82, top: 6, right: 112, bottom: 32, width: 30, height: 26 };
  floatHost.appendChild(rescueBtn);
  insetShell.appendChild(floatHost);
  doc.body.appendChild(insetShell);

  const resB = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: true });
  assert.ok(resB.left >= 120, `macOS 下存在左上救援容器(right=118)时 maskLeft 必须 >= 120 避让 (实际 ${resB.left})`);

  // 场景 C: 动态背景激活时遮罩背景必须保持 transparent，禁止画出实色黑条
  doc.documentElement.classList.add('ag-dynbg-active');
  const resC = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: true });
  assert.equal(resC.background, 'transparent', '动态背景开启时独立页顶栏遮罩必须透明');
  doc.documentElement.classList.remove('ag-dynbg-active');

  // 场景 D: 退出独立页 -> 立刻 hidden 且宽高与背景清零
  const resD = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: false });
  const maskEl = doc.getElementById('ag-standalone-titlebar-mask');
  assert.equal(resD.visible, false);
  assert.equal(maskEl.hidden, true);
  assert.equal(maskEl.style.getPropertyValue('width'), '0px');
  assert.equal(maskEl.style.getPropertyValue('height'), '0px');
  assert.equal(maskEl.style.getPropertyValue('background'), 'transparent');

  // 校验宿主 CSS 对 .agy-inset-shell > div.absolute.left-0.top-0 零黑底与焦点零黑框护栏
  const hostCss = insightsMod.SIDEBAR_INSIGHTS_HOST_CSS;
  assert.match(hostCss, /\.agy-inset-shell\s*>\s*div\.absolute\.left-0\.top-0[\s\S]*?background:\s*transparent\s*!important/, '左上角救援宿主容器必须恒为透明底');
  assert.match(hostCss, /\.agy-inset-shell\s*>\s*div\.absolute\.left-0\.top-0:focus[\s\S]*?outline:\s*none\s*!important/, '左上角救援宿主容器聚焦不得出现黑框');
  assert.match(hostCss, /#ag-standalone-titlebar-mask\[hidden\][\s\S]*?display:\s*none\s*!important/, '独立页标题栏遮罩 hidden 态必须彻底隐藏');
});

test('4. 全渲染层门禁: 所有 body Portal Host 外壳、主宿主浮层承载体与悬浮提示节点均满足零尺寸透明与 [hidden] 强隐藏', () => {
  const mainSrc = readRel('src/renderer/main.js');
  const stylesCss = readRel('src/renderer/styles.css');
  const templateHtml = readRel('src/renderer/template.html');
  const sidebarSrc = readRel('src/renderer/sidebar-account.js');
  const statusPillSrc = readRel('src/renderer/status-pill.js');
  const compactSrc = readRel('src/renderer/compact-right-pane.js');
  const ctxMenuSrc = readRel('src/renderer/context-menu-hub.js');
  const draftsSrc = readRel('src/renderer/composer-drafts.js');
  const gridSrc = readRel('src/renderer/dashboard-grid.js');
  const presetSrc = readRel('src/renderer/preset-board-upgrades.js');
  const insightsSrc = readRel('src/renderer/insights-and-views.js');

  // 主宿主 #ag-context-meter 浮层承载体与 modal/radial host
  assert.match(mainSrc, /:host\(#ag-context-meter\[data-capsule-popover="true"\]\)[\s\S]*?background:\s*transparent\s*!important[\s\S]*?box-shadow:\s*none\s*!important/);
  assert.match(mainSrc, /:host\(#ag-context-meter\[data-picker-carrier="true"\]\)[\s\S]*?width:\s*0\s*!important[\s\S]*?height:\s*0\s*!important[\s\S]*?background:\s*transparent\s*!important/);
  assert.match(mainSrc, /setAttribute\?\.\('data-picker-carrier',\s*'true'\)/);
  assert.match(mainSrc, /removeAttribute\?\.\('data-picker-carrier'\)/);
  assert.match(mainSrc, /const RADIAL_TOP_HOST_ID\s*=\s*'ag-context-meter-radial-host'/);
  assert.match(mainSrc, /const MODAL_TOP_HOST_ID\s*=\s*'ag-context-meter-modal-host'/);
  assert.match(mainSrc, /radialHost\.style\.cssText\s*=\s*`position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;[^`]*background:transparent!important;box-shadow:none!important/);
  assert.match(mainSrc, /extractRadialTopLayerCss[\s\S]*?:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(mainSrc, /candidate\.id\s*=\s*MODAL_TOP_HOST_ID;[\s\S]*?background:transparent!important;box-shadow:none!important[\s\S]*?:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // #context-tooltip 与 #heat-pop 初始 HTML 及 CSS 强隐藏
  assert.match(templateHtml, /<div[^>]*id="context-tooltip"[^>]*aria-hidden="true"[^>]*hidden>/);
  assert.match(templateHtml, /<div[^>]*id="heat-pop"[^>]*aria-hidden="true"[^>]*hidden>/);
  assert.match(stylesCss, /#context-tooltip\[hidden\][\s\S]*?display:\s*none\s*!important/);
  assert.match(stylesCss, /\.heat-popover\[hidden\][\s\S]*?display:\s*none\s*!important/);
  assert.match(stylesCss, /\.ag-pbar-ghost-layer\s*\{[\s\S]*?width:\s*0\s*!important;[\s\S]*?height:\s*0\s*!important;[\s\S]*?background:\s*transparent\s*!important/);

  // sidebar-account / status-pill / context-menu-hub / composer-drafts Shadow Host 均带 :host([hidden]) 与零尺寸透明壳
  assert.match(sidebarSrc, /:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(sidebarSrc, /ag-sidebar-account-popover-host[\s\S]*?width:0;height:0;[\s\S]*?background:transparent;box-shadow:none/);
  assert.match(sidebarSrc, /ag-sidebar-quota-portal-host[\s\S]*?width:0;height:0;[\s\S]*?background:transparent;box-shadow:none/);
  assert.match(statusPillSrc, /:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(ctxMenuSrc, /:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(draftsSrc, /:host\(\[hidden\]\)\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // dashboard-grid / preset-board-upgrades 拖拽幽灵 portal 外壳恒为 0x0 透明
  assert.match(gridSrc, /ag-pbar-ghost-portal[\s\S]*?width:\s*0\s*!important;height:\s*0\s*!important;[\s\S]*?border:\s*0\s*!important;background:\s*transparent\s*!important;box-shadow:\s*none\s*!important/);
  assert.match(presetSrc, /#ag-pbar-ghost-portal\.ag-pbar-ghost-layer[\s\S]*?width:\s*0\s*!important;[\s\S]*?height:\s*0\s*!important;[\s\S]*?border:\s*0\s*!important;[\s\S]*?background:\s*transparent\s*!important;[\s\S]*?box-shadow:\s*none\s*!important/);

  // compact-right-pane 引导卡与 insights 悬停提示均挂载默认 hidden 且带 [hidden] CSS 隐藏
  assert.match(compactSrc, /#\$\{MODE_TOGGLE_GUIDE_ID\}\[hidden\][\s\S]*?display:\s*none\s*!important/);
  assert.match(insightsSrc, /#ag-ci-hover-tip\[hidden\][\s\S]*?display:\s*none\s*!important/);

  // fsp-proto 源模块与 full-session-panel.js / styles.css 全部 4 个 Pack Tooltip 隐身同步
  for (const rel of [
    'src/renderer/fsp-proto/proto-pack-a.css',
    'src/renderer/fsp-proto/proto-pack-b.css',
    'src/renderer/fsp-proto/proto-pack-c.css',
    'src/renderer/fsp-proto/proto-pack-d.css'
  ]) {
    assert.match(readRel(rel), /\[hidden\][\s\S]*?display:\s*none\s*!important/, `${rel} 必须声明 [hidden] { display: none !important }`);
  }
  assert.match(readRel('src/renderer/fsp-proto/proto-pack-a.js'), /tip\.hidden\s*=\s*true/);
  assert.match(readRel('src/renderer/fsp-proto/proto-pack-b.js'), /if\s*\(!opts\s*\|\|\s*opts\.hidden\s*!==\s*false\)\s*\{\s*el\.hidden\s*=\s*true;/);
  assert.match(readRel('src/renderer/fsp-proto/proto-pack-c.js'), /tip\.hidden\s*=\s*true/);
  assert.match(readRel('src/renderer/fsp-proto/proto-pack-d.js'), /tip\.hidden\s*=\s*true/);
});

test('5. 全局红线守卫: 渲染层字重上限 <=500 且 colors.js 保留 document 排除与帧级缓存', () => {
  const colorsSrc = readRel('src/renderer/colors.js');
  assert.match(colorsSrc, /document\.documentElement/, 'colors.js 必须保留排除 document.documentElement');
  assert.match(colorsSrc, /document\.body/, 'colors.js 必须保留排除 document.body');
  assert.match(colorsSrc, /document\.head/, 'colors.js 必须保留排除 document.head');

  // 检查本次修改涉及的全部渲染层文件不包含非法粗体 font-weight (600/700/bold/bolder)
  const rendererDir = path.join(ROOT, 'src', 'renderer');
  const walk = (dir, out = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, out);
      else if (/\.(js|css|html)$/.test(ent.name) && ent.name !== 'host-settings-nav-align.js') out.push(full);
    }
    return out;
  };
  const violations = [];
  for (const file of walk(rendererDir)) {
    const raw = fs.readFileSync(file, 'utf8');
    // 剥离块注释与单行注释后再检测
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '');
    const m = stripped.match(/font-weight\s*:\s*(600|700|800|900|bold|bolder)\b/i);
    if (m) {
      violations.push(`${path.relative(ROOT, file)} -> ${m[0]}`);
    }
  }
  assert.deepEqual(violations, [], `渲染层严禁包含 font-weight>=600/bold/bolder: ${violations.join(', ')}`);
});
