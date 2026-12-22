'use strict';

/**
 * [PRO-3189] 全项目分段滑块与 Light DOM 按钮抗宿主深色按钮 CSS 覆盖 · 真实 Headless Chromium 验收测试
 *
 * 在真实无头 Chromium 中注入极端恶劣的模拟宿主全局 Light DOM 样式表：
 *   .dark button, button[type="button"], [role="tab"],
 *   button[aria-selected="false"], button[aria-pressed="false"] {
 *     background-color: rgb(20, 20, 23);
 *     border: 1px solid rgb(48, 48, 56);
 *     color: rgb(20, 20, 23);
 *   }
 * 并分别打开 #ag-context-insights-page（含用量总览 + 模型横向比较来回切换）与 #ag-profile-home-page
 * （含 7 大子标签、来源滑块、热力图周期滑块、5 个可视化子视图滑块、底部预设按钮与色阶抽屉），
 * 在深色模式、浅色模式与自定义紫色主题下逐按钮校验：
 *   1. textContent 非空；
 *   2. 实际计算文字色与有效托底背景色 WCAG 相对亮度对比度严格 >= 4.5；
 *   3. 所有未选中分段按钮 backgroundColor === rgba(0, 0, 0, 0) 且 borderTopColor === rgba(0, 0, 0, 0)；
 *   4. .ag-seg-active-pill 首帧离线挂载后无需悬停即 opacity === '1'、宽高 > 0，深色背景绝非 #141417，
 *      且 document.elementFromPoint 命中按钮本身而非被胶囊遮挡；
 *   5. 悬停离场 hideHover() 后悬停胶囊宽高清零，不撑大横向容器 scrollWidth。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT_DIR = path.resolve(__dirname, '..');

function buildFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" class="dark" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>PRO-3189 Sliders Host CSS Immunity Fixture</title>
<style id="host-hostile-button-override">
  :root {
    --background: #141417;
    --foreground: #f4f4f6;
    --card: #1b1b20;
    --border: rgba(255, 255, 255, 0.12);
    --primary: #3274f6;
  }
  html.light {
    --background: #ffffff;
    --foreground: #18181b;
    --card: #f4f5f8;
    --border: rgba(15, 23, 42, 0.12);
  }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: var(--background);
    color: var(--foreground);
    font: 13px/1.45 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif;
  }
  /* 模拟真实 Antigravity 宿主极端高权重 Light DOM 按钮样式污染（深黑底 + 描边 + 深黑字） */
  .dark button,
  button[type="button"],
  [role="tab"],
  button[aria-selected="false"],
  button[aria-pressed="false"] {
    background-color: rgb(20, 20, 23);
    border: 1px solid rgb(48, 48, 56);
    color: rgb(20, 20, 23);
  }
  /* 浅色模式下模拟宿主同样给未隔离按钮刷上近白/深灰污染 */
  html[data-theme="light"] button,
  html[data-theme="light"] button[type="button"],
  html[data-theme="light"] [role="tab"],
  html[data-theme="light"] button[aria-selected="false"],
  html[data-theme="light"] button[aria-pressed="false"] {
    background-color: rgb(250, 250, 252);
    border: 1px solid rgb(200, 204, 212);
    color: rgb(250, 250, 252);
  }
  #host-layout {
    display: flex;
    width: 100vw;
    height: 100vh;
  }
  #host-sidebar {
    width: 220px;
    flex: 0 0 220px;
    padding: 12px;
    box-sizing: border-box;
    border-right: 1px solid rgba(128, 128, 128, 0.2);
  }
  #host-main {
    flex: 1 1 auto;
    min-width: 0;
    position: relative;
    overflow: auto;
  }
</style>
</head>
<body class="dark">
  <div id="host-layout">
    <aside id="host-sidebar"></aside>
    <main id="host-main"></main>
  </div>
  <script>
    window.__pro3189Errors = [];
    window.addEventListener('error', (e) => { window.__pro3189Errors.push(String(e.message || e.error || e)); });
    window.addEventListener('unhandledrejection', (e) => { window.__pro3189Errors.push(String(e.reason || e)); });
    // 提供最轻量的 Electron IPC 占位，让 lib/meter-renderer.js 干净引导并注册全部模块与全局反馈样式
    window.agMeter = window.agMeter || {
      getState: async () => ({ ok: true }),
      getSettings: async () => ({}),
      getAccounts: async () => ({ accounts: [] }),
      getTokenStats: async () => ({}),
      on: () => () => {}
    };
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
  <script>
  (function () {
    // 清理主渲染器可能挂载的浮层，确保焦点纯净测试 #ag-context-insights-page 与 #ag-profile-home-page
    try {
      const mHost = document.getElementById('ag-context-meter-host');
      if (mHost) mHost.style.display = 'none';
    } catch { }

    function buildTokenFixture() {
      return {
        todayStr: '2026-12-22',
        firstUseDate: '2026-10-01',
        revision: 'rev-3189',
        dailyMap: {
          '2026-12-18': { total: 180000, costUSD: 0.72, sessions: 2, steps: 8 },
          '2026-12-19': { total: 260000, costUSD: 1.05, sessions: 3, steps: 11 },
          '2026-12-20': { total: 410000, costUSD: 1.68, sessions: 4, steps: 15 },
          '2026-12-21': { total: 520000, costUSD: 2.15, sessions: 5, steps: 19 },
          '2026-12-22': { total: 680000, costUSD: 2.95, sessions: 6, steps: 24 }
        },
        dailyMapBySource: {
          all: {
            '2026-12-18': { total: 180000, costUSD: 0.72, sessions: 2, steps: 8 },
            '2026-12-19': { total: 260000, costUSD: 1.05, sessions: 3, steps: 11 },
            '2026-12-20': { total: 410000, costUSD: 1.68, sessions: 4, steps: 15 },
            '2026-12-21': { total: 520000, costUSD: 2.15, sessions: 5, steps: 19 },
            '2026-12-22': { total: 680000, costUSD: 2.95, sessions: 6, steps: 24 }
          },
          desktop: {
            '2026-12-21': { total: 380000, costUSD: 1.55, sessions: 4, steps: 14 },
            '2026-12-22': { total: 490000, costUSD: 2.10, sessions: 4, steps: 17 }
          },
          cli: {
            '2026-12-21': { total: 140000, costUSD: 0.60, sessions: 1, steps: 5 },
            '2026-12-22': { total: 190000, costUSD: 0.85, sessions: 2, steps: 7 }
          }
        },
        dailyModelMapBySource: {
          all: {
            '2026-12-22': {
              'gemini-4-carbon': { input: 240000, cache: 520000, output: 90000, total: 490000, calls: 17, costUSD: 2.10 },
              'gemini-4-neon': { input: 90000, cache: 110000, output: 45000, total: 190000, calls: 7, costUSD: 0.85 }
            }
          },
          desktop: {
            '2026-12-22': {
              'gemini-4-carbon': { input: 240000, cache: 520000, output: 90000, total: 490000, calls: 17, costUSD: 2.10 }
            }
          },
          cli: {
            '2026-12-22': {
              'gemini-4-neon': { input: 90000, cache: 110000, output: 45000, total: 190000, calls: 7, costUSD: 0.85 }
            }
          }
        },
        recentRequestLogs: [
          { modelLabel: 'Gemini 4 Carbon', model: 'gemini-4-carbon', date: '2026-12-22 10:12', timestamp: Date.parse('2026-12-22T10:12:00Z'), source: 'desktop', accountScopeKey: 'elvis@example.com', inputTokens: 120000, outputTokens: 28000, totalTokens: 490000, costUSD: 2.1, durationMs: 3200, ttftMs: 520, tps: 72.4 },
          { modelLabel: 'Gemini 4 Neon', model: 'gemini-4-neon', date: '2026-12-22 11:05', timestamp: Date.parse('2026-12-22T11:05:00Z'), source: 'cli', accountScopeKey: 'elvis@example.com', inputTokens: 60000, outputTokens: 18000, totalTokens: 190000, costUSD: 0.85, durationMs: 1800, ttftMs: 310, tps: 98.2 }
        ],
        rawSpeedCalls: [
          { model: 'gemini-4-carbon', date: '2026-12-22', ts: Date.parse('2026-12-22T10:12:00Z'), source: 'desktop', accountScopeKey: 'elvis@example.com', outputTokens: 2800, durationMs: 38000, ttftMs: 520, streamTps: 74.5, e2eTps: 69.2 },
          { model: 'gemini-4-neon', date: '2026-12-22', ts: Date.parse('2026-12-22T11:05:00Z'), source: 'cli', accountScopeKey: 'elvis@example.com', outputTokens: 1800, durationMs: 19000, ttftMs: 310, streamTps: 98.4, e2eTps: 91.1 }
        ],
        crossSessionInsights: {
          summary: {
            totalTokens: 2050000,
            inputTokens: 610000,
            cacheReadTokens: 1180000,
            outputTokens: 260000,
            apiCostUSD: 8.55,
            sessionCount: 16,
            activeDaysCount: 5,
            toolCalls: 42
          },
          sessions: Array.from({ length: 14 }, (_, idx) => ({
            id: 'sess-' + (idx + 1),
            title: 'Session #' + (idx + 1) + ' 滑块与上下文对比验收',
            project: idx % 2 === 0 ? 'antigravity-context-viewer' : 'demo-lab',
            model: idx % 2 === 0 ? 'gemini-4-carbon' : 'gemini-4-neon',
            effort: 'high',
            source: idx % 3 === 0 ? 'cli' : 'desktop',
            totalTokens: 140000 + idx * 18000,
            inputTokens: 45000 + idx * 4000,
            cacheReadTokens: 70000 + idx * 10000,
            outputTokens: 25000 + idx * 2000,
            costUSD: 0.45 + idx * 0.08,
            durationMs: 9200 + idx * 500,
            updatedAt: '2026-12-22T09:00:00Z'
          })),
          topTools: [{ name: 'patch', count: 24 }, { name: 'search', count: 18 }],
          topProjects: [
            { name: 'antigravity-context-viewer', tokens: 1420000, sessions: 10 },
            { name: 'demo-lab', tokens: 630000, sessions: 6 }
          ]
        }
      };
    }

    const ctrl = window.AGInsightsAndViews.createSidebarInsightsHostController({
      document,
      window,
      lang: 'zh-CN',
      tokenData: buildTokenFixture(),
      accountState: {
        activeAccount: { email: 'elvis@example.com', name: 'Elvis', accountScopeKey: 'elvis@example.com', isActive: true },
        accounts: [
          { email: 'elvis@example.com', name: 'Elvis', accountScopeKey: 'elvis@example.com', isActive: true },
          { email: 'backup@example.com', name: 'Backup', accountScopeKey: 'backup@example.com', isActive: false }
        ]
      },
      getPlanStatus: () => ({
        email: 'elvis@example.com',
        tierKey: 'ultra',
        tierName: 'Google AI Ultra (20x)',
        priceMode: 'preset',
        currency: 'USD',
        actualPricePaid: 249.99
      })
    });

    window.__pro3189 = {
      ctrl,
      setTheme(mode) {
        const isLight = mode === 'light';
        const isPurple = mode === 'purple';
        document.documentElement.classList.toggle('dark', !isLight);
        document.documentElement.classList.toggle('light', isLight);
        document.body.classList.toggle('dark', !isLight);
        document.body.classList.toggle('light', isLight);
        document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
        if (isPurple) {
          document.documentElement.style.setProperty('--ag-custom-panel-bg', '#1c1530');
          document.documentElement.style.setProperty('--ag-host-bg', '#1c1530');
          document.documentElement.style.setProperty('--ag-panel-card', '#241b3d');
          document.documentElement.style.setProperty('--ag-host-accent', '#a855f7');
          document.documentElement.style.setProperty('--primary', '#a855f7');
        } else {
          document.documentElement.style.removeProperty('--ag-custom-panel-bg');
          document.documentElement.style.removeProperty('--ag-host-bg');
          document.documentElement.style.removeProperty('--ag-panel-card');
          document.documentElement.style.removeProperty('--ag-host-accent');
          document.documentElement.style.removeProperty('--primary');
        }
        const pages = [
          document.getElementById('ag-context-insights-page'),
          document.getElementById('ag-profile-home-page')
        ].filter(Boolean);
        for (const p of pages) {
          p.setAttribute('data-ag-page-theme', isLight ? 'light' : 'dark');
          if (isPurple) {
            p.style.setProperty('background', '#1c1530', 'important');
          } else {
            p.style.removeProperty('background');
          }
        }
        document.querySelectorAll('.om-hm-wrap').forEach((w) => {
          w.setAttribute('data-theme', isLight ? 'light' : 'dark');
        });
        document.querySelectorAll('.ag-spd-root').forEach((r) => {
          r.setAttribute('data-theme', isLight ? 'light' : 'dark');
        });
      },
      async waitFrames(n = 4) {
        for (let i = 0; i < n; i++) {
          await new Promise((r) => requestAnimationFrame(r));
        }
      },
      auditContainer(rootSelector, opts = {}) {
        const root = document.querySelector(rootSelector);
        if (!root) throw new Error('Missing root: ' + rootSelector);

        function parseColor(str) {
          if (!str) return null;
          const s = String(str).trim();
          if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
          let m = s.match(/^rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)$/i);
          if (m) {
            return {
              r: Number(m[1]),
              g: Number(m[2]),
              b: Number(m[3]),
              a: m[4] === undefined ? 1 : Number(m[4])
            };
          }
          m = s.match(/^rgba?\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+%?))?\\s*\\)$/i);
          if (m) {
            let a = 1;
            if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
            return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
          }
          m = s.match(/^color\\(srgb\\s+([\\d.eE+-]+)\\s+([\\d.eE+-]+)\\s+([\\d.eE+-]+)(?:\\s*\\/\\s*([\\d.eE+-]+%?))?\\s*\\)$/i);
          if (m) {
            let a = 1;
            if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
            return {
              r: Math.max(0, Math.min(255, Number(m[1]) * 255)),
              g: Math.max(0, Math.min(255, Number(m[2]) * 255)),
              b: Math.max(0, Math.min(255, Number(m[3]) * 255)),
              a
            };
          }
          return null;
        }

        function blendOver(fg, bg) {
          const a = Math.max(0, Math.min(1, fg.a));
          return {
            r: fg.r * a + bg.r * (1 - a),
            g: fg.g * a + bg.g * (1 - a),
            b: fg.b * a + bg.b * (1 - a),
            a: 1
          };
        }

        function luminance(c) {
          const toLin = (v) => {
            const x = v / 255;
            return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
        }

        function contrastRatio(c1, c2) {
          const l1 = luminance(c1);
          const l2 = luminance(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        }

        function isBtnActive(btn) {
          return btn.getAttribute('aria-pressed') === 'true'
            || btn.getAttribute('aria-selected') === 'true'
            || btn.getAttribute('aria-checked') === 'true'
            || btn.getAttribute('data-active') === 'true'
            || btn.classList.contains('is-active')
            || btn.classList.contains('active');
        }

        function computeEffectiveBg(btn, activePillEl) {
          const chain = [];
          let cur = btn.parentElement;
          while (cur && cur.nodeType === 1) {
            chain.push(cur);
            cur = cur.parentElement;
          }
          chain.reverse();
          const isLight = root.getAttribute('data-ag-page-theme') === 'light';
          let bg = isLight ? { r: 255, g: 255, b: 255, a: 1 } : { r: 20, g: 20, b: 23, a: 1 };
          for (const node of chain) {
            const cs = getComputedStyle(node);
            const parsed = parseColor(cs.backgroundColor);
            if (parsed && parsed.a > 0) bg = blendOver(parsed, bg);
          }
          if (activePillEl) {
            const pcs = getComputedStyle(activePillEl);
            const pParsed = parseColor(pcs.backgroundColor);
            if (pParsed && pParsed.a > 0 && Number(pcs.opacity) > 0.5) {
              bg = blendOver(pParsed, bg);
            }
          }
          const bcs = getComputedStyle(btn);
          const bParsed = parseColor(bcs.backgroundColor);
          if (bParsed && bParsed.a > 0) {
            bg = blendOver(bParsed, bg);
          }
          return bg;
        }

        const segSelector = opts.segSelector || '[data-ag-magnetic-seg="true"]';
        const segContainers = Array.from(root.querySelectorAll(segSelector)).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !el.closest('[hidden]');
        });

        const segReports = [];
        for (const seg of segContainers) {
          const buttons = Array.from(seg.children).filter((ch) => (
            ch.nodeType === 1
            && !ch.hidden
            && !ch.classList.contains('ag-seg-hover-pill')
            && !ch.classList.contains('ag-seg-active-pill')
            && !ch.classList.contains('ag-spd-seg-indicator')
            && (ch.tagName === 'BUTTON' || ch.getAttribute('role') === 'tab' || ch.getAttribute('role') === 'radio')
          ));
          const activePill = seg.querySelector(':scope > .ag-seg-active-pill');
          const spdInd = seg.querySelector(':scope > .ag-spd-seg-indicator');
          const pillEl = activePill || spdInd;
          const activePillInfo = pillEl ? (() => {
            const cs = getComputedStyle(pillEl);
            const rect = pillEl.getBoundingClientRect();
            return {
              className: pillEl.className,
              opacity: cs.opacity,
              width: rect.width,
              height: rect.height,
              backgroundColor: cs.backgroundColor,
              borderRadius: cs.borderRadius
            };
          })() : null;

          const btnReports = [];
          for (const btn of buttons) {
            const rect = btn.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            const cs = getComputedStyle(btn);
            const active = isBtnActive(btn);
            const effBg = computeEffectiveBg(btn, active ? pillEl : null);
            const rawFg = parseColor(cs.color);
            const effFg = rawFg ? blendOver(rawFg, effBg) : { r: 0, g: 0, b: 0, a: 1 };
            const ratio = contrastRatio(effFg, effBg);

            btn.scrollIntoView({ block: 'center', inline: 'nearest' });
            const visRect = btn.getBoundingClientRect();
            const hit = document.elementFromPoint(visRect.left + visRect.width / 2, visRect.top + visRect.height / 2);
            const hitOk = Boolean(hit && (hit === btn || btn.contains(hit)));

            btnReports.push({
              text: btn.textContent.trim(),
              className: btn.className,
              active,
              color: cs.color,
              backgroundColor: cs.backgroundColor,
              borderTopColor: cs.borderTopColor,
              borderRadius: cs.borderRadius,
              contrastRatio: Number(ratio.toFixed(2)),
              hitOk,
              hitTag: hit ? (hit.tagName + '.' + (hit.className || '')) : 'null'
            });
          }
          segReports.push({
            className: seg.className,
            gliderReady: seg.getAttribute('data-glider-ready'),
            hasMagneticActive: seg.getAttribute('data-ag-magnetic-active'),
            activePill: activePillInfo,
            buttons: btnReports
          });
        }

        const actionSel = opts.actionSelector || '.ag-ci-btn, .ag-ph-btn, .ag-ci-filter-chip, .ag-ci-group-chip, .ag-ci-pager-btn, .om-hm-btn, .om-hm-preset-btn, .om-hm-nav-btn, .ag-spd-btn';
        const actionButtons = Array.from(root.querySelectorAll(actionSel)).filter((btn) => {
          if (btn.disabled || btn.hidden || btn.closest('[hidden]')) return false;
          const r = btn.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && btn.textContent.trim().length > 0;
        });
        const actionReports = actionButtons.map((btn) => {
          const cs = getComputedStyle(btn);
          const effBg = computeEffectiveBg(btn, null);
          const rawFg = parseColor(cs.color);
          const effFg = rawFg ? blendOver(rawFg, effBg) : { r: 0, g: 0, b: 0, a: 1 };
          const ratio = contrastRatio(effFg, effBg);
          return {
            text: btn.textContent.trim(),
            className: btn.className,
            color: cs.color,
            backgroundColor: cs.backgroundColor,
            contrastRatio: Number(ratio.toFixed(2))
          };
        });

        return { segReports, actionReports };
      }
    };

    document.body.dataset.fixture = 'ready';
  })();
  </script>
</body>
</html>`;
}

async function launchChromiumFixture(t) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium browser found');
    return null;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro3189-sliders-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  const html = buildFixtureHtml();
  const routes = {
    '/meter-core.js': path.join(ROOT_DIR, 'lib', 'meter-core.js'),
    '/meter-renderer.js': path.join(ROOT_DIR, 'lib', 'meter-renderer.js')
  };

  const server = http.createServer((req, res) => {
    if (routes[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      fs.createReadStream(routes[req.url]).pipe(res);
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
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-sync',
    '--remote-debugging-port=0',
    `--user-data-dir=${tmpDir}`,
    '--window-size=1360,920',
    `${origin}/`
  ], { stdio: 'ignore', windowsHide: true });

  let launchError = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  proc.on('error', (err) => { launchError = err; });

  let cdp = null;
  t.after(async () => {
    if (cdp) {
      await Promise.race([closed, cdp.send('Browser.close').catch(() => { }), delay(600)]);
      cdp.close();
      await Promise.race([closed, delay(1000)]);
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    if (launchError) throw launchError;
    await delay(75);
    try {
      const port = Number(fs.readFileSync(path.join(tmpDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((entry) => entry.type === 'page' && entry.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  if (!cdp) throw new Error('Chromium did not load PRO-3189 sliders fixture');

  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  try {
    await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && document.readyState === "complete"', 10000);
  } catch (err) {
    const diag = await cdp.evaluate(`({ readyState: document.readyState, fixture: document.body?.dataset?.fixture, errors: window.__pro3189Errors || [], hasInsights: typeof window.AGInsightsAndViews, hasHeatmap: typeof window.renderProfileHeatmapInto, hasSpeed: typeof window.AGModelSpeedCompare })`).catch(() => ({}));
    throw new Error(`${err.message} | diag=${JSON.stringify(diag)}`);
  }
  return { cdp };
}

function assertAuditReport(report, label, { isDark }) {
  assert.ok(report.segReports.length >= 1, `[${label}] 应检测到至少 1 个分段滑块容器`);
  for (const seg of report.segReports) {
    assert.ok(seg.buttons.length >= 2, `[${label}] 分段容器 ${seg.className} 应至少包含 2 个按钮`);
    if (seg.hasMagneticActive === 'true') {
      assert.equal(seg.gliderReady, 'true', `[${label}] 离线挂载补测后 ${seg.className} 首帧无需悬停即应标记 data-glider-ready="true"`);
      assert.ok(seg.activePill, `[${label}] ${seg.className} 必须存在 .ag-seg-active-pill`);
      assert.equal(seg.activePill.opacity, '1', `[${label}] ${seg.className} .ag-seg-active-pill 首帧 opacity 必须为 1`);
      assert.ok(seg.activePill.width > 10 && seg.activePill.height > 10, `[${label}] ${seg.className} .ag-seg-active-pill 宽高必须 > 10 (${JSON.stringify(seg.activePill)})`);
      if (isDark) {
        assert.notEqual(
          seg.activePill.backgroundColor,
          'rgb(20, 20, 23)',
          `[${label}] 深色模式下 ${seg.className} .ag-seg-active-pill 不得继承深黑 #141417`
        );
      }
    }
    for (const btn of seg.buttons) {
      assert.ok(btn.text.length > 0, `[${label}] 按钮文案不得为空 (${btn.className})`);
      assert.ok(
        btn.contrastRatio >= 4.5,
        `[${label}] 分段按钮 "${btn.text}" (${btn.className}, active=${btn.active}) 对比度必须 >= 4.5，实测 ${btn.contrastRatio} (color=${btn.color}, bg=${btn.backgroundColor}, pill=${seg.activePill?.backgroundColor})`
      );
      assert.equal(
        btn.hitOk,
        true,
        `[${label}] 分段按钮 "${btn.text}" (${btn.className}) elementFromPoint 必须命中按钮本身而非被胶囊遮挡 (hit=${btn.hitTag})`
      );
      if (!btn.active) {
        assert.equal(
          btn.backgroundColor,
          'rgba(0, 0, 0, 0)',
          `[${label}] 未选中分段按钮 "${btn.text}" (${btn.className}) 背景必须透明防宿主黑盒，实测 ${btn.backgroundColor}`
        );
        assert.equal(
          btn.borderTopColor,
          'rgba(0, 0, 0, 0)',
          `[${label}] 未选中分段按钮 "${btn.text}" (${btn.className}) 边框必须透明防宿主黑框，实测 ${btn.borderTopColor}`
        );
      }
    }
  }
  for (const act of report.actionReports) {
    assert.ok(act.text.length > 0, `[${label}] 操作按钮文案不得为空`);
    assert.ok(
      act.contrastRatio >= 4.5,
      `[${label}] Light DOM 操作按钮 "${act.text}" (${act.className}) 对比度必须 >= 4.5，实测 ${act.contrastRatio} (color=${act.color}, bg=${act.backgroundColor})`
    );
  }
}

test('PRO-3189 真实 Headless Chromium：极端宿主深黑按钮样式污染下，上下文汇总页 + 个人主页全部分段滑块与按钮高对比可见、零未选中黑框、首帧无需悬停滑块就位', { timeout: 60000 }, async (t) => {
  const ctx = await launchChromiumFixture(t);
  if (!ctx) return;
  const { cdp } = ctx;

  // 1) 上下文汇总页（深色模式）：首帧打开不悬停，直接校验 .ag-ci-top-tabs、日期范围滑块、来源滑块、排序滑块与操作按钮
  const insightsDark = await cdp.evaluate(`(async () => {
    window.__pro3189.setTheme('dark');
    window.__pro3189.ctrl.openContextDetails();
    await window.__pro3189.waitFrames(4);
    return window.__pro3189.auditContainer('#ag-context-insights-page');
  })()`);
  assertAuditReport(insightsDark, 'Insights-Dark-Overview', { isDark: true });
  assert.ok(
    insightsDark.segReports.some((s) => s.className.includes('ag-ci-top-tabs')),
    '必须覆盖 .ag-ci-top-tabs 顶栏双标签滑块'
  );
  assert.ok(
    insightsDark.segReports.some((s) => s.className.includes('ag-ci-range-seg')),
    '必须覆盖日期范围分段滑块'
  );
  assert.ok(
    insightsDark.segReports.some((s) => s.className.includes('ag-ci-source-seg')),
    '必须覆盖来源筛选分段滑块'
  );

  // 2) 上下文汇总页来回切换 [用量总览 <-> 模型横向比较]：校验切换后 .ag-ci-top-tabs 与模型比较内 .ag-spd-seg 全高对比且滑块就位
  const insightsCompare = await cdp.evaluate(`(async () => {
    const compareBtn = document.querySelector('#ag-context-insights-page .ag-ci-top-tab[data-ag-ci-tab="compare"]');
    compareBtn.click();
    await window.__pro3189.waitFrames(5);
    const compareAudit = window.__pro3189.auditContainer('#ag-context-insights-page');
    const overviewBtn = document.querySelector('#ag-context-insights-page .ag-ci-top-tab[data-ag-ci-tab="overview"]');
    overviewBtn.click();
    await window.__pro3189.waitFrames(5);
    const backAudit = window.__pro3189.auditContainer('#ag-context-insights-page');
    return { compareAudit, backAudit };
  })()`);
  assertAuditReport(insightsCompare.compareAudit, 'Insights-Dark-Compare', { isDark: true });
  assertAuditReport(insightsCompare.backAudit, 'Insights-Dark-BackToOverview', { isDark: true });

  // 3) 个人主页（深色模式）：首帧打开不悬停，校验 7 大子标签、来源滑块、热力图周期滑块、5 个子视图滑块及底部色阶预设按钮
  const profileDark = await cdp.evaluate(`(async () => {
    window.__pro3189.ctrl.openProfileHome({ subtab: 'tokens' });
    await window.__pro3189.waitFrames(5);
    // 打开色阶自定义抽屉以一并验收 .om-hm-preset-btn 预设按钮抗污染
    const paletteBtn = document.querySelector('#ag-profile-home-page .om-hm-footer .om-hm-btn');
    if (paletteBtn) paletteBtn.click();
    await window.__pro3189.waitFrames(3);
    return window.__pro3189.auditContainer('#ag-profile-home-page');
  })()`);
  assertAuditReport(profileDark, 'Profile-Dark', { isDark: true });
  assert.ok(
    profileDark.segReports.some((s) => s.className.includes('ag-ph-seg') && s.buttons.length >= 6),
    '必须覆盖个人主页 7 大子标签滑块'
  );
  assert.ok(
    profileDark.segReports.some((s) => s.className.includes('om-hm-ranges')),
    '必须覆盖热力图周期滑块 [每天 | 每周 | 每月 | 今年 | 累计总量]'
  );
  assert.ok(
    profileDark.segReports.some((s) => s.className.includes('om-v-subbar-pills')),
    '必须覆盖 5 个可视化子视图滑块'
  );
  assert.ok(
    profileDark.actionReports.some((a) => a.className.includes('om-hm-preset-btn')),
    '必须覆盖热力图预设按钮 .om-hm-preset-btn'
  );

  // 4) 悬停离场 hideHover() 绝不撑大横向容器 scrollWidth
  const hoverScrollCheck = await cdp.evaluate(`(async () => {
    const seg = document.querySelector('#ag-profile-home-page [data-om-ph-subtabs="true"]');
    const btns = Array.from(seg.querySelectorAll('.ag-ph-seg-btn'));
    const lastBtn = btns[btns.length - 1];
    const baseScrollW = seg.scrollWidth;
    lastBtn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    await window.__pro3189.waitFrames(2);
    const pill = seg.querySelector(':scope > .ag-seg-hover-pill');
    const duringAttr = pill.getAttribute('data-hover-active');
    const duringWidth = pill.getBoundingClientRect().width;
    const duringOpacity = Number(getComputedStyle(pill).opacity);
    seg.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await new Promise((r) => setTimeout(r, 200));
    await window.__pro3189.waitFrames(2);
    const afterRect = pill.getBoundingClientRect();
    const afterScrollW = seg.scrollWidth;
    return {
      duringAttr,
      duringWidth,
      duringOpacity,
      afterAttr: pill.getAttribute('data-hover-active'),
      afterWidth: afterRect.width,
      afterHeight: afterRect.height,
      afterOpacity: Number(getComputedStyle(pill).opacity),
      baseScrollW,
      afterScrollW
    };
  })()`);
  assert.equal(hoverScrollCheck.duringAttr, 'true', '悬停时 .ag-seg-hover-pill 应标记 data-hover-active="true"');
  assert.ok(hoverScrollCheck.duringWidth > 10, `悬停时 .ag-seg-hover-pill 宽度应 > 10，实测 ${hoverScrollCheck.duringWidth}`);
  assert.ok(hoverScrollCheck.duringOpacity >= 0.95, `悬停时 .ag-seg-hover-pill 应显现，实测 opacity=${hoverScrollCheck.duringOpacity}`);
  assert.equal(hoverScrollCheck.afterAttr, 'false', 'hideHover 后应标记 data-hover-active="false"');
  assert.equal(hoverScrollCheck.afterWidth, 0, 'hideHover 后悬停胶囊宽度必须归零');
  assert.equal(hoverScrollCheck.afterHeight, 0, 'hideHover 后悬停胶囊高度必须归零');
  assert.equal(hoverScrollCheck.afterOpacity, 0, 'hideHover 后悬停胶囊 opacity 必须为 0');
  assert.ok(
    hoverScrollCheck.afterScrollW <= hoverScrollCheck.baseScrollW + 1,
    `hideHover 后不得撑大容器 scrollWidth (base=${hoverScrollCheck.baseScrollW}, after=${hoverScrollCheck.afterScrollW})`
  );

  // 5) 浅色模式 & 自定义紫色主题下复检全部分段滑块与按钮高对比
  const multiThemeAudit = await cdp.evaluate(`(async () => {
    window.__pro3189.setTheme('light');
    await new Promise((r) => setTimeout(r, 240));
    await window.__pro3189.waitFrames(3);
    const profileLight = window.__pro3189.auditContainer('#ag-profile-home-page');

    window.__pro3189.setTheme('purple');
    await new Promise((r) => setTimeout(r, 240));
    await window.__pro3189.waitFrames(3);
    const profilePurple = window.__pro3189.auditContainer('#ag-profile-home-page');

    window.__pro3189.ctrl.openContextDetails();
    window.__pro3189.setTheme('light');
    await new Promise((r) => setTimeout(r, 240));
    await window.__pro3189.waitFrames(4);
    const insightsLight = window.__pro3189.auditContainer('#ag-context-insights-page');
    return { profileLight, profilePurple, insightsLight };
  })()`);
  assertAuditReport(multiThemeAudit.profileLight, 'Profile-Light', { isDark: false });
  assertAuditReport(multiThemeAudit.profilePurple, 'Profile-Purple', { isDark: true });
  assertAuditReport(multiThemeAudit.insightsLight, 'Insights-Light', { isDark: false });
});
