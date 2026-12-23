'use strict';
/**
 * 真实 Chromium 端到端验收测试：
 * 1. 第四项：开启生产宿主中文汉化（i18n/zh-CN.json + i18n/i18n-runtime.js）时，插件切换 English 零中英混排
 *    - 页面已打开时通过真实语言切换入口切 English
 *    - 切换 English 后再打开左侧详细上下文入口、Trace、会话 Context、详细上下文整页、Usage Profile
 *    - 数据刷新后新增内容全英文 UI，且中文会话原文、项目名、工具标识保持原样
 * 2. 第五项：宿主已是深色时打开 Swarm 同步深色主题，杜绝整页白底
 *    - 深色首次打开、页内切换深浅、跟随系统（auto + prefers-color-scheme）、切走后返回
 *    - 同时覆盖无 Swarm 空状态与有数据的 Swarm 看板
 *
 * 环境变量 AG_ACCEPTANCE_SCREENSHOT_DIR 指定目录时，导出所有英文页面与 Swarm 深浅色验收截图及 JSON 报告。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const OFFICIAL_SWARM_CSS_PATH = path.join(
  os.homedir(),
  '.gemini', 'antigravity', 'builtin', 'plugins', 'swarm', 'sidecars', 'swarm_board', 'styles.css'
);
const OFFICIAL_SIDECAR_PRELOAD_PATH = path.join(
  os.homedir(),
  '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'
);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function rgbLuminance(rgbStr) {
  const m = String(rgbStr || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!m) return null;
  const r = Number(m[1]) / 255;
  const g = Number(m[2]) / 255;
  const b = Number(m[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

async function saveScreenshotIfConfigured(cdp, dir, filename) {
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, filename);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  return outPath;
}

function extractUnexpectedChinese(text, allowedSnippets = []) {
  let cleaned = String(text || '');
  for (const snippet of allowedSnippets) {
    if (!snippet) continue;
    cleaned = cleaned.split(String(snippet)).join(' ');
  }
  const matches = cleaned.match(/[\u3400-\u9fff\uf900-\ufaff]+/g) || [];
  return Array.from(new Set(matches));
}

function buildI18nAcceptanceHtml(verifyMod, { width, height }) {
  const baseHtml = verifyMod.createAntigravityHostFixtureHtml({ width, height });
  const zhDictPath = path.join(__dirname, '..', 'i18n', 'zh-CN.json');
  const runtimePath = path.join(__dirname, '..', 'i18n', 'i18n-runtime.js');
  const rawDict = JSON.parse(fs.readFileSync(zhDictPath, 'utf8'));
  // 确保截图里曾被宿主汉化误伤的高频英文词条全部存在于宿主词典中，构成最严格回归场景
  const extraExact = {
    'Context Details': '上下文详情',
    'Last 7 Days': '最近 7 天',
    'Refresh': '刷新',
    'Output': '输出',
    'More': '更多',
    'Today': '今天',
    'Daily': '每天',
    'Duration': '持续时间',
    'Turn': '回合',
    'Chat': '聊天',
    'Plugin Info': '插件提示',
    'Version': '版本信息',
    'Model Budget': '模型额度',
    'Budget': '额度',
    'Open Settings': '打开设置',
    'Usage Profile': '个人用量主页',
    'Trace': '追踪',
    'Context': '上下文'
  };
  const mergedDict = {
    ...rawDict,
    exact: { ...(rawDict.exact || {}), ...extraExact }
  };
  const runtimeCode = fs.readFileSync(runtimePath, 'utf8');

  const patchScript = `
  <script>
  (() => {
    window.__AG_I18N_REFRESH_STEP__ = 0;
    const api = window.contextMeterAPI;
    if (!api) return;
    const origGetTokenHistory = typeof api.getTokenHistory === 'function' ? api.getTokenHistory.bind(api) : null;
    if (origGetTokenHistory) {
      api.getTokenHistory = async (...args) => {
        const data = await origGetTokenHistory(...args);
        const now = Date.now();
        const d = new Date(now);
        const todayKey = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        const baseSessions = [
          {
            id: 'conv-zh-pay-001',
            cascadeId: 'conv-zh-pay-001',
            conversationId: 'conv-zh-pay-001',
            title: '修复生产环境支付超时故障',
            firstUserMessage: '请帮我检查 AntigravityContextMeter 的日志',
            lastMessagePreview: '已核对完支付超时根因并补充重试日志',
            workspaceTag: '桌面效率项目',
            workspace: '桌面效率项目',
            project: '桌面效率项目',
            projectName: '桌面效率项目',
            dateKey: todayKey,
            source: 'desktop',
            accountId: 'elvis@example.com',
            accountLabel: 'elvis@example.com',
            model: 'Gemini 3.1 Pro (High)',
            turns: 12,
            steps: 18,
            calls: 18,
            totalTokens: 1840000,
            contextUsed: 185000,
            contextLimit: 1000000,
            inputTokens: 1200000,
            cacheReadTokens: 520000,
            outputTokens: 120000,
            costUSD: 4.82,
            durationMs: 420000,
            updatedAt: now - 15 * 60 * 1000,
            archived: false
          },
          {
            id: 'conv-zh-cli-002',
            cascadeId: 'conv-zh-cli-002',
            conversationId: 'conv-zh-cli-002',
            title: '排查本地缓存索引损坏问题',
            firstUserMessage: '第一轮排查开始',
            lastMessagePreview: '已整理出详细定位结论',
            workspaceTag: '桌面效率项目',
            workspace: '桌面效率项目',
            project: '桌面效率项目',
            projectName: '桌面效率项目',
            dateKey: todayKey,
            source: 'cli',
            accountId: 'elvis@example.com',
            accountLabel: 'elvis@example.com',
            model: 'Claude Opus 4.6 (Thinking)',
            turns: 6,
            steps: 9,
            calls: 9,
            totalTokens: 690000,
            contextUsed: 120000,
            contextLimit: 1000000,
            inputTokens: 430000,
            cacheReadTokens: 200000,
            outputTokens: 60000,
            costUSD: 2.15,
            durationMs: 180000,
            updatedAt: now - 95 * 60 * 1000,
            archived: true
          }
        ];
        if (window.__AG_I18N_REFRESH_STEP__ > 0) {
          baseSessions.unshift({
            id: 'conv-zh-refresh-003',
            cascadeId: 'conv-zh-refresh-003',
            conversationId: 'conv-zh-refresh-003',
            title: '新增刷新验证：核对缓存命中率',
            firstUserMessage: '请帮我检查 AntigravityContextMeter 的日志',
            lastMessagePreview: '已整理出详细定位结论',
            workspaceTag: '支付结算中心',
            workspace: '支付结算中心',
            project: '支付结算中心',
            projectName: '支付结算中心',
            dateKey: todayKey,
            source: 'desktop',
            accountId: 'elvis@example.com',
            accountLabel: 'elvis@example.com',
            model: 'Gemini 3.1 Pro (High)',
            turns: 4,
            steps: 5,
            calls: 5,
            totalTokens: 410000,
            contextUsed: 96000,
            contextLimit: 1000000,
            inputTokens: 290000,
            cacheReadTokens: 90000,
            outputTokens: 30000,
            costUSD: 1.09,
            durationMs: 95000,
            updatedAt: now - 60 * 1000,
            archived: false
          });
        }
        data.sessions = baseSessions;
        data.sessionArchives = baseSessions;
        if (data.crossSessionInsights) {
          data.crossSessionInsights.sessions = baseSessions;
          data.crossSessionInsights.sessionArchives = baseSessions;
          data.crossSessionInsights.topProjects = [
            { name: '桌面效率项目', count: 48, byDate: { [todayKey]: 5 } },
            ...(window.__AG_I18N_REFRESH_STEP__ > 0 ? [{ name: '支付结算中心', count: 12, byDate: { [todayKey]: 3 } }] : []),
            { name: 'AntigravityContextMeter', count: 36, byDate: { [todayKey]: 4 } }
          ];
        }
        data.planStatus = {
          ...(data.planStatus || {}),
          tierName: 'Google AI Pro',
          planName: 'Google AI Pro',
          countryName: 'US 美国',
          regionName: 'US 美国',
          billingCycle: '月付',
          priceText: '$19.99',
          monthlyUsd: 19.99
        };
        if (data.summary) {
          data.summary.activeDurationMs = 510240000;
          data.summary.totalTtftMs = 320730000;
          data.summary.avgTtftMs = 7600;
          data.summary.avgTps = 66.3;
        }
        return data;
      };
    }
    // 激活生产级宿主中文汉化引擎
    window.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-CN', brandTitle: 'english' };
    window.__AGY_I18N_DATA__ = ${JSON.stringify(mergedDict)};
  })();
  </script>
  <script>
  ${runtimeCode}
  </script>`;
  return baseHtml.replace('</body>', `${patchScript}\n</body>`);
}

function createSwarmSidecarServer() {
  const swarmCss = fs.existsSync(OFFICIAL_SWARM_CSS_PATH)
    ? fs.readFileSync(OFFICIAL_SWARM_CSS_PATH, 'utf8')
    : 'html, body { background: var(--background, #f7f7f8); color: var(--foreground, #1c1917); }';
  const preloadJs = fs.existsSync(OFFICIAL_SIDECAR_PRELOAD_PATH)
    ? fs.readFileSync(OFFICIAL_SIDECAR_PRELOAD_PATH, 'utf8')
    : `window.addEventListener('message', (e) => { if (e.data?.type === 'theme-change' && e.data?.payload?.cssVariables) { for (const [k, v] of Object.entries(e.data.payload.cssVariables)) document.documentElement.style.setProperty(k, v); } });`;

  const themeObserverBoot = `
  <script>
    (function () {
      function parseBgLum(bg) {
        const m = String(bg || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
        if (!m) return null;
        return (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
      }
      function updateDatasetTheme() {
        const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
          || getComputedStyle(document.body).backgroundColor;
        const probe = document.createElement('div');
        probe.style.backgroundColor = bg;
        document.body.appendChild(probe);
        const resolved = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const lum = parseBgLum(resolved);
        if (lum !== null) {
          const next = lum < 0.5 ? 'dark' : 'light';
          if (document.documentElement.dataset.theme !== next) {
            document.documentElement.dataset.theme = next;
          }
        }
      }
      window.__SWARM_THEME_EVENTS__ = [];
      window.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'theme-change') {
          window.__SWARM_THEME_EVENTS__.push({
            ts: Date.now(),
            bg: ev.data?.payload?.cssVariables?.['--background'] || '',
            theme: ev.data?.payload?.theme || ''
          });
          setTimeout(updateDatasetTheme, 0);
        } else if (ev.data && ev.data.type === '__AG_PROBE_SWARM_THEME__') {
          updateDatasetTheme();
          const rootStyle = getComputedStyle(document.documentElement);
          const bodyStyle = getComputedStyle(document.body);
          try {
            window.parent.postMessage({
              type: '__AG_PROBE_SWARM_THEME_RES__',
              reqId: ev.data.reqId,
              rootBgVar: rootStyle.getPropertyValue('--background').trim(),
              bodyBg: bodyStyle.backgroundColor,
              bodyColor: bodyStyle.color,
              datasetTheme: document.documentElement.dataset.theme || '',
              textPreview: String(document.body.innerText || '').trim().slice(0, 120),
              themeMessageCount: window.__SWARM_THEME_EVENTS__.length
            }, '*');
          } catch { }
        }
      });
      new MutationObserver(updateDatasetTheme).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style', 'class']
      });
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', updateDatasetTheme);
      } else {
        updateDatasetTheme();
      }
    })();
  </script>`;

  const emptyBody = `
  <div id="empty" class="empty">
    <div class="empty-logo">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg>
    </div>
    <p>No swarm in this conversation</p>
    <div class="empty-sub">Start with <code>/swarm</code> to collaborate across parallel workers.</div>
  </div>`;

  const boardBody = `
  <div class="page">
    <div class="header">
      <div class="title-row">
        <span class="title">Release 0.9.4 Stabilization Swarm</span>
        <span class="meta">3 members · 2 active threads</span>
      </div>
      <div class="tabs">
        <button class="tab active" type="button">Overview</button>
        <button class="tab" type="button">Messages <span class="badge">4</span></button>
      </div>
    </div>
    <div class="body">
      <div class="overview">
        <div class="ov-goal">
          <div class="ov-goal-label">Swarm Goal</div>
          <div class="ov-goal-body">Finish all 5 v0.9.4 pre-release fixes with verified Chromium evidence.</div>
        </div>
        <div class="ov-section-head">
          <span>Workstreams</span>
          <span class="ov-section-meta">2 groups</span>
        </div>
        <div class="ov-threads">
          <div class="ov-thread">
            <div class="ov-thread-head">
              <span class="ov-thread-status" data-status="working">working</span>
              <span class="ov-thread-title">i18n isolation &amp; English full-page audit</span>
            </div>
            <div class="ov-thread-sub">worker-i18n · 0 mixed Chinese labels remaining</div>
          </div>
          <div class="ov-thread">
            <div class="ov-thread-head">
              <span class="ov-thread-status" data-status="done">done</span>
              <span class="ov-thread-title">Swarm dark/light/auto theme bridge</span>
            </div>
            <div class="ov-thread-sub">worker-theme · synced via sidecar theme-change protocol</div>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Connection': 'close' });
      res.end(swarmCss);
      return;
    }
    if (u.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Connection': 'close' });
      res.end(preloadJs);
      return;
    }
    const isBoard = u.pathname === '/swarm-board';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Connection': 'close' });
    res.end(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Swarm Sidecar</title>
  <script src="/preload.js"></script>
  <link rel="stylesheet" href="/styles.css" />
  ${themeObserverBoot}
</head>
<body>
  ${isBoard ? boardBody : emptyBody}
</body>
</html>`);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        emptyUrl: `http://127.0.0.1:${addr.port}/swarm-empty`,
        boardUrl: `http://127.0.0.1:${addr.port}/swarm-board`,
        close: () => new Promise((r) => {
          try { server.closeAllConnections?.(); } catch { }
          server.close(() => r());
        })
      });
    });
  });
}

function buildSwarmHostHtml(verifyMod, { width, height, sidecarUrl }) {
  const baseHtml = verifyMod.createAntigravityHostFixtureHtml({ width, height });
  const swarmSlotPatch = `
  <style>
    html[data-theme="dark"], html.dark {
      --background: #141416;
      --foreground: #f1f1f4;
      --card: #1c1c20;
      --card-border: rgba(255, 255, 255, 0.08);
      --secondary: #232329;
      --secondary-foreground: #e4e4e9;
      --muted: #222228;
      --muted-foreground: #9a9aa6;
      --border: rgba(255, 255, 255, 0.10);
      --primary: #60a5fa;
      --primary-foreground: #0f172a;
      background: #141416;
      color: #f1f1f4;
    }
    html[data-theme="light"], html.light {
      --background: #f7f7f8;
      --foreground: #1c1917;
      --card: #ffffff;
      --card-border: rgba(0, 0, 0, 0.07);
      --secondary: #eeeff1;
      --secondary-foreground: #1c1917;
      --muted: #eeeff1;
      --muted-foreground: #63646b;
      --border: rgba(0, 0, 0, 0.08);
      --primary: #2563eb;
      --primary-foreground: #ffffff;
      background: #f7f7f8;
      color: #1c1917;
    }
    @media (prefers-color-scheme: light) {
      html:not([data-theme="dark"]):not(.dark) {
        --background: #f7f7f8;
        --foreground: #1c1917;
        --card: #ffffff;
        --card-border: rgba(0, 0, 0, 0.07);
        --secondary: #eeeff1;
        --secondary-foreground: #1c1917;
        --muted: #eeeff1;
        --muted-foreground: #63646b;
        --border: rgba(0, 0, 0, 0.08);
        --primary: #2563eb;
        --primary-foreground: #ffffff;
        background: #f7f7f8;
        color: #1c1917;
      }
    }
  </style>
  <div data-testid="sidecar-iframe-slot" data-sidecar-id="swarm/board" data-sidecar-url="${sidecarUrl}" data-visible="true" style="display:none;"></div>
  <script>
    (() => {
      // 模拟宿主当前已是深色状态
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.classList.add('dark');
      document.body.setAttribute('data-theme', 'dark');
      const api = window.contextMeterAPI;
      if (api) {
        let hostModeState = 'dark';
        api.hostTheme = async (req = {}) => {
          if (req.action === 'get') return { ok: true, mode: hostModeState };
          const mode = req.mode || 'dark';
          hostModeState = mode;
          if (mode === 'light') {
            document.documentElement.setAttribute('data-theme', 'light');
            document.documentElement.classList.remove('dark');
            document.documentElement.classList.add('light');
            document.body.setAttribute('data-theme', 'light');
          } else if (mode === 'dark') {
            document.documentElement.setAttribute('data-theme', 'dark');
            document.documentElement.classList.remove('light');
            document.documentElement.classList.add('dark');
            document.body.setAttribute('data-theme', 'dark');
          } else if (mode === 'auto') {
            document.documentElement.removeAttribute('data-theme');
            document.documentElement.classList.remove('light', 'dark');
            document.body.removeAttribute('data-theme');
          }
          return { ok: true, mode };
        };
      }
    })();
  </script>`;
  return baseHtml.replace('</body>', `${swarmSlotPatch}\n</body>`);
}

async function readSwarmFrameThemeState(cdp) {
  return cdp.evaluate(`(async () => {
    const holder = document.querySelector('[data-om-native-swarm="true"]');
    const frame = document.querySelector('[data-om-swarm-frame="true"]');
    const slot = document.querySelector('[data-testid="sidecar-iframe-slot"]');
    if (!frame) {
      return {
        mounted: false,
        slotDisplay: slot ? getComputedStyle(slot).display : null
      };
    }
    const reqId = 'probe-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    const probe = await new Promise((resolve) => {
      let done = false;
      const onMsg = (ev) => {
        if (ev.data && ev.data.type === '__AG_PROBE_SWARM_THEME_RES__' && ev.data.reqId === reqId) {
          done = true;
          window.removeEventListener('message', onMsg);
          resolve(ev.data);
        }
      };
      window.addEventListener('message', onMsg);
      try {
        frame.contentWindow?.postMessage({ type: '__AG_PROBE_SWARM_THEME__', reqId }, '*');
      } catch { }
      setTimeout(() => {
        if (done) return;
        window.removeEventListener('message', onMsg);
        resolve({ timeout: true });
      }, 2500);
    });
    return {
      mounted: true,
      holderTheme: holder?.getAttribute('data-theme') || '',
      holderBg: holder ? getComputedStyle(holder).backgroundColor : '',
      frameTheme: frame.getAttribute('data-theme') || '',
      rootBgVar: probe.rootBgVar || '',
      bodyBg: probe.bodyBg || '',
      bodyColor: probe.bodyColor || '',
      datasetTheme: probe.datasetTheme || '',
      textPreview: probe.textPreview || '',
      themeMessageCount: Number(probe.themeMessageCount || 0),
      probeTimeout: Boolean(probe.timeout),
      slotDisplay: slot ? getComputedStyle(slot).display : null
    };
  })()`);
}

test('第四项真 Chromium 验收：宿主开启中文汉化时插件切 English 零中英混排且保留用户中文与工具名', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'verify-rework-v3.mjs')).href);
  const shotDir = process.env.AG_ACCEPTANCE_SCREENSHOT_DIR || '';
  const customHtml = buildI18nAcceptanceHtml(verifyMod, { width: 1440, height: 920 });
  const session = await verifyMod.launchReworkBrowserSession({ width: 1440, height: 920, customHtml });
  const { cdp } = session;

  const allowedUserChinese = [
    '修复生产环境支付超时故障',
    '排查本地缓存索引损坏问题',
    '新增刷新验证：核对缓存命中率',
    '桌面效率项目',
    '支付结算中心',
    '请帮我检查',
    '的日志',
    '已核对完支付超时根因并补充重试日志',
    '第一轮排查开始',
    '已整理出详细定位结论',
    '确认会话内四视角切换与数据绑定',
    '简', '繁'
  ];

  const report = { shots: {}, checks: {} };

  try {
    await verifyMod.seedRichSessionForStage4(cdp);
    await sleep(350);

    // 注入包含中文用户原文 + meter-core 中文内置节点标签 + 工具标识的会话数据
    await cdp.evaluate(`(() => {
      const h = window.__AGContextMeter;
      if (!h) return;
      const now = Date.now();
      const mockTrace = {
        totalSpanSec: 6.4,
        nodes: [
          {
            id: 'n-user-1', stepIndex: 1, turnIndex: 1, category: 'user',
            label: '用户输入', summary: '请帮我检查 AntigravityContextMeter 的日志',
            detail: '请帮我检查 AntigravityContextMeter 的日志',
            status: 'ok', startMs: now - 6400, endMs: now - 6200, durationSec: 0.2, tokens: 420
          },
          {
            id: 'n-think-1', stepIndex: 2, turnIndex: 1, category: 'thought',
            label: '模型思考', summary: '模型响应',
            detail: 'Analyzing token log path',
            status: 'ok', startMs: now - 6200, endMs: now - 4200, durationSec: 2.0, tokens: 1250
          },
          {
            id: 'n-tool-1', stepIndex: 3, turnIndex: 1, category: 'tool',
            label: 'run_command', summary: 'run_command node --test',
            argsSummary: 'node --test', outputSummary: 'exit 0',
            status: 'ok', startMs: now - 4200, endMs: now - 2100, durationSec: 2.1, tokens: 0
          },
          {
            id: 'n-asst-1', stepIndex: 4, turnIndex: 1, category: 'assistant',
            label: '助手输出', summary: 'Gemini 3.1 Pro 响应',
            detail: '已核对完支付超时根因并补充重试日志',
            outputSummary: '已核对完支付超时根因并补充重试日志',
            status: 'ok', startMs: now - 2100, endMs: now, durationSec: 2.1, tokens: 880,
            inputTokens: 12000, outputTokens: 880, cacheReadTokens: 8400
          }
        ]
      };
      h.setSessionViewsDataForTest?.({
        sessionTitle: '修复生产环境支付超时故障',
        executionTrace: mockTrace,
        model: 'Gemini 3.1 Pro (High)',
        modelLabel: 'Gemini 3.1 Pro (High)',
        contextUsed: 185000,
        contextBudget: 1000000,
        sessionCalls: [
          {
            callId: 'c-1', turnIndex: 1, stepIndex: 1,
            actualModel: 'Gemini 3.1 Pro (High)',
            userSummary: '请帮我检查 AntigravityContextMeter 的日志',
            assistantSummary: '已核对完支付超时根因并补充重试日志',
            inputTokens: 12000, outputTokens: 880, cacheReadTokens: 8400,
            durationMs: 6400, ttftMs: 1100, tps: 68.4,
            toolCalls: [{ name: 'run_command', command: 'node --test', durationMs: 2100, exitCode: 0 }]
          }
        ]
      });
    })()`);
    await sleep(250);

    // -------------------------------------------------------------------------
    // 路径 A：先在中文态打开详细上下文页，再通过真实语言按钮切到 English
    // -------------------------------------------------------------------------
    await verifyMod.openDetailedContextFullpage(cdp);
    await sleep(450);

    const expectedLangs = [
      'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
      'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO'
    ];
    const picker = await cdp.evaluate(`(async () => {
      const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
      const pill = document.getElementById('host-account-pill');
      pill.click();
      await tick(340);
      const root = document.getElementById('ag-sidebar-account-popover-host').shadowRoot;
      const pop = root.getElementById('ag-sa-popover');
      const rectBefore = pop.getBoundingClientRect();
      const layoutBefore = { w: pop.offsetWidth, h: pop.offsetHeight };
      root.getElementById('ag-sa-act-language').click();
      await tick(220);
      const hasLegacyModal = Boolean(root.querySelector('dialog:modal'));
      const wheel = root.querySelector('.sa-language-wheel.sa-language-wheel-overlay:not([hidden])');
      const rectDuring = pop.getBoundingClientRect();
      const overlayRect = wheel.getBoundingClientRect();
      const sameCardBounds = pop.offsetWidth === layoutBefore.w
        && pop.offsetHeight === layoutBefore.h
        && Math.abs(rectDuring.width - rectBefore.width) <= 0.5
        && Math.abs(rectDuring.height - rectBefore.height) <= 0.5;
      const overlayFillsCard = Math.abs(overlayRect.left - rectDuring.left) <= 1
        && Math.abs(overlayRect.top - rectDuring.top) <= 1
        && Math.abs(overlayRect.width - rectDuring.width) <= 1
        && Math.abs(overlayRect.height - rectDuring.height) <= 1;
      const getItems = () => [...wheel.querySelectorAll('.sa-lw-item')];
      const langs = getItems().map(btn => btn.querySelector('.sa-lw-native').lang);
      const current = getItems().find(btn => btn.getAttribute('aria-pressed') === 'true')?.querySelector('.sa-lw-native').lang;
      const search = wheel.querySelector('.sa-lw-search');
      const searchMatches = (query) => {
        search.value = query;
        search.dispatchEvent(new Event('input', { bubbles: true }));
        return getItems().map(btn => btn.querySelector('.sa-lw-native').lang);
      };
      const byCode = searchMatches('ja');
      const byNative = searchMatches('日本語');
      const byEnglish = searchMatches('Japanese');
      getItems().find(btn => btn.querySelector('.sa-lw-native').lang === 'ja').click();
      await tick(220);
      const selectedJa = window.__AGContextMeter.getPanelLanguage();
      const persistedJa = localStorage.getItem('ag_panel_language');
      const wheelRetractedAfterJa = Boolean(root.getElementById('ag-sa-language-view')?.hidden);
      const popoverKeptOpenAfterJa = !pop.hidden;
      const langFlagAfterJa = root.querySelector('#ag-sa-lang-flag svg')?.getAttribute('data-flag-code') || '';

      // 选好后滚屏已丝滑收回且切号卡片仍打开，直接再点语言按钮进入滚屏
      root.getElementById('ag-sa-act-language').click();
      await tick(200);
      const wheelJa = root.querySelector('.sa-language-wheel:not([hidden])');
      const currentAfterJa = [...wheelJa.querySelectorAll('.sa-lw-item')]
        .find(btn => btn.getAttribute('aria-pressed') === 'true')?.querySelector('.sa-lw-native').lang;
      const arBtn = [...wheelJa.querySelectorAll('.sa-lw-item')].find(b => b.querySelector('.sa-lw-native').lang === 'ar');
      // 首次点击非中心行吸附居中，再次点击底部确认胶囊立即切换并收回滚屏
      arBtn.click();
      await tick(80);
      wheelJa.querySelector('#ag-sa-lw-pill').click();
      await tick(220);
      const popDirAfterAr = pop.dir;
      const wheelRetractedAfterAr = Boolean(root.getElementById('ag-sa-language-view')?.hidden);

      root.getElementById('ag-sa-act-language').click();
      await tick(200);
      const wheelAr = root.querySelector('.sa-language-wheel:not([hidden])');
      const arDir = wheelAr.dir;
      const arSearch = wheelAr.querySelector('.sa-lw-search');
      arSearch.value = 'English';
      arSearch.dispatchEvent(new Event('input', { bubbles: true }));
      const enMatches = [...wheelAr.querySelectorAll('.sa-lw-item')];
      const enSubText = enMatches[0]?.querySelector('.sa-lw-sub')?.textContent || '';
      enMatches[0].click();
      await tick(220);
      const wheelRetractedAfterEn = Boolean(root.getElementById('ag-sa-language-view')?.hidden);
      const popoverKeptOpenAfterEn = !pop.hidden;
      // 关闭菜单以便后续全页断言
      document.body.click();
      await tick(220);
      return {
        hasLegacyModal,
        sameCardBounds,
        overlayFillsCard,
        langs,
        current,
        byCode,
        byNative,
        byEnglish,
        selectedJa,
        persistedJa,
        wheelRetractedAfterJa,
        popoverKeptOpenAfterJa,
        langFlagAfterJa,
        currentAfterJa,
        popDirAfterAr,
        wheelRetractedAfterAr,
        arDir,
        matches: enMatches.length,
        enSubText,
        wheelRetractedAfterEn,
        popoverKeptOpenAfterEn,
        selected: window.__AGContextMeter.getPanelLanguage()
      };
    })()`);
    assert.equal(picker.hasLegacyModal, false, '应严格在卡片内展开 3D 滚屏而非弹出旧模态窗口');
    assert.equal(picker.sameCardBounds, true, '打开语言滚屏前后 #ag-sa-popover 卡片宽高必须保持丝毫不变');
    assert.equal(picker.overlayFillsCard, true, '.sa-language-wheel-overlay 必须以 inset:0 100% 贴合填满原卡片');
    assert.deepEqual(picker.langs, expectedLangs);
    assert.equal(picker.current, 'zh-CN');
    assert.ok(picker.byCode.includes('ja'));
    assert.deepEqual(picker.byNative, ['ja']);
    assert.deepEqual(picker.byEnglish, ['ja']);
    assert.equal(picker.selectedJa, 'ja');
    assert.equal(picker.persistedJa, 'ja');
    assert.equal(picker.wheelRetractedAfterJa, true, '选中 ja 后语言滚屏应丝滑收回');
    assert.equal(picker.popoverKeptOpenAfterJa, true, '选中 ja 收回滚屏后应恢复展示快捷切号卡片');
    assert.equal(picker.langFlagAfterJa, 'JP', '收回后底部语言行应刷新为日本圆形国旗');
    assert.equal(picker.currentAfterJa, 'ja');
    assert.equal(picker.popDirAfterAr, 'rtl', '选中 ar 收回后快捷切号卡片应同步 RTL 方向');
    assert.equal(picker.wheelRetractedAfterAr, true, '选中 ar 后滚屏应丝滑收回');
    assert.equal(picker.arDir, 'rtl');
    assert.equal(picker.matches, 1);
    assert.equal(picker.enSubText, 'United States · en-US', 'en 副标应显示 United States · en-US 而非重复 English');
    assert.equal(picker.wheelRetractedAfterEn, true, '选中 en 后语言滚屏应丝滑收回');
    assert.equal(picker.popoverKeptOpenAfterEn, true, '选中 en 收回滚屏后应保持展示快捷切号卡片');
    assert.equal(picker.selected, 'en');
    await sleep(450);

    // 强制触发一次宿主中文汉化全页保底扫描，验证隔离盾无任何越界翻译
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(250);

    // 打开账号下拉验证筛选选项英文
    const insightsAudit = await cdp.evaluate(`(() => {
      const sidebarBtn = document.getElementById('ag-sidebar-insights-btn') || document.querySelector('[data-ag-sidebar-insights="true"]');
      const page = document.getElementById('ag-context-insights-page');
      const accTrigger = page?.querySelector('[data-ag-themed-select="account"], .ag-ci-filter-select');
      if (accTrigger && typeof accTrigger.click === 'function') accTrigger.click();
      const menuText = document.getElementById('ag-themed-select-menu')?.innerText || '';
      const tipTexts = Array.from(page?.querySelectorAll('[data-tip]') || []).slice(0, 20).map(n => n.getAttribute('data-tip') || '');
      const titleAttrs = Array.from(page?.querySelectorAll('[title]') || []).slice(0, 20).map(n => n.getAttribute('title') || '');
      const text = page?.innerText || '';
      document.body.click();
      return {
        sidebarLabel: String(sidebarBtn?.innerText || '').trim(),
        pageVisible: Boolean(page && !page.hidden),
        text,
        menuText,
        tipTexts,
        titleAttrs
      };
    })()`);

    assert.equal(insightsAudit.pageVisible, true, '详细上下文全页应保持打开');
    assert.equal(insightsAudit.sidebarLabel, 'Context Summary', '左侧入口在 English 下应为 Context Summary');
    assert.ok(insightsAudit.text.includes('修复生产环境支付超时故障'), '中文会话标题应保持原样');
    assert.ok(insightsAudit.text.includes('桌面效率项目'), '中文项目名应保持原样');
    const leakedInsights = extractUnexpectedChinese(
      [insightsAudit.text, insightsAudit.menuText, ...insightsAudit.tipTexts, ...insightsAudit.titleAttrs].join('\n'),
      allowedUserChinese
    );
    assert.deepEqual(leakedInsights, [], `详细上下文页切 English 后不应出现非用户中文残留: ${leakedInsights.join(', ')}`);
    report.checks.detailedContextOpenedThenSwitched = { sidebarLabel: insightsAudit.sidebarLabel, leakedChinese: leakedInsights };
    report.shots.detailedContext = await saveScreenshotIfConfigured(cdp, shotDir, 'en-01-detailed-context-opened-then-switched.png');

    // -------------------------------------------------------------------------
    // 路径 C（先在详细上下文页验证刷新按钮新增数据）
    // -------------------------------------------------------------------------
    await cdp.evaluate(`(() => {
      window.__AG_I18N_REFRESH_STEP__ = 1;
      const btn = document.querySelector('#ag-context-insights-page [data-ag-ci-action="refresh"]');
      btn?.click();
    })()`);
    await sleep(600);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(200);
    const afterRefreshAudit = await cdp.evaluate(`(() => {
      const page = document.getElementById('ag-context-insights-page');
      const refreshBtn = page?.querySelector('[data-ag-ci-action="refresh"]');
      return {
        refreshBtnText: String(refreshBtn?.innerText || '').trim(),
        text: page?.innerText || ''
      };
    })()`);
    assert.ok(afterRefreshAudit.text.includes('新增刷新验证：核对缓存命中率'), '刷新后新增的中文会话标题应出现并保持原样');
    assert.ok(afterRefreshAudit.text.includes('支付结算中心'), '刷新后新增的中文项目名应保持原样');
    const leakedAfterRefresh = extractUnexpectedChinese(
      afterRefreshAudit.text + '\n' + afterRefreshAudit.refreshBtnText,
      allowedUserChinese
    );
    assert.deepEqual(leakedAfterRefresh, [], `数据刷新后不应出现中文 UI 残留: ${leakedAfterRefresh.join(', ')}`);
    report.checks.afterRefresh = { refreshBtnText: afterRefreshAudit.refreshBtnText, leakedChinese: leakedAfterRefresh };
    report.shots.afterRefresh = await saveScreenshotIfConfigured(cdp, shotDir, 'en-05-detailed-context-after-refresh.png');

    // -------------------------------------------------------------------------
    // 路径 B1：切换 English 后打开 Usage Profile
    // -------------------------------------------------------------------------
    await cdp.evaluate(`(() => {
      const btn = document.querySelector('#ag-context-insights-page [data-ag-ci-action="profile"]');
      btn?.click();
    })()`);
    await sleep(500);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(200);
    const profileAudit = await cdp.evaluate(`(() => {
      const page = document.getElementById('ag-profile-home-page');
      const tipTexts = Array.from(page?.querySelectorAll('[data-tip]') || []).slice(0, 20).map(n => n.getAttribute('data-tip') || '');
      return {
        visible: Boolean(page && !page.hidden),
        text: page?.innerText || '',
        tipTexts
      };
    })()`);
    assert.equal(profileAudit.visible, true, 'Usage Profile 应正常打开');
    assert.ok(!/US\s*美国/.test(profileAudit.text), 'Usage Profile 地区标签不应出现 US 美国');
    assert.ok(!/月付|年付/.test(profileAudit.text), 'Usage Profile 周期标签不应出现 月付/年付');
    const leakedProfile = extractUnexpectedChinese(
      [profileAudit.text, ...profileAudit.tipTexts].join('\n'),
      allowedUserChinese
    );
    assert.deepEqual(leakedProfile, [], `Usage Profile 在 English 下不应出现中文残留: ${leakedProfile.join(', ')}`);
    report.checks.usageProfile = { leakedChinese: leakedProfile };
    report.shots.usageProfile = await saveScreenshotIfConfigured(cdp, shotDir, 'en-04-usage-profile.png');

    // 回到主会话页
    await cdp.evaluate(`(() => {
      document.querySelector('#ag-profile-home-page [data-ag-ph-action="back"]')?.click();
    })()`);
    await sleep(350);

    // -------------------------------------------------------------------------
    // 路径 B2：切换 English 后打开 Trace 标签
    // -------------------------------------------------------------------------
    await cdp.evaluate(`(() => {
      document.querySelector('[data-om-session-tabs] [data-om-tab="trace"]')?.click();
    })()`);
    await sleep(450);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(200);
    const traceAudit = await cdp.evaluate(`(() => {
      const tabsText = document.querySelector('[data-om-session-tabs]')?.innerText || '';
      const stageText = document.querySelector('[data-om-session-views-stage]')?.innerText || '';
      const presetActionsText = document.getElementById('ag-context-meter')?.shadowRoot?.getElementById('ctx-custom-preset-actions')?.innerText || '';
      return { tabsText, stageText, presetActionsText };
    })()`);
    assert.ok(!/覆盖保存|删除预设/.test(traceAudit.presetActionsText), `右侧预设栏切 English 后不应残留中文按钮: ${traceAudit.presetActionsText}`);
    assert.ok(traceAudit.tabsText.includes('Chat') && traceAudit.tabsText.includes('Trace') && traceAudit.tabsText.includes('Context'), `四视角标签应为英文: ${traceAudit.tabsText}`);
    assert.ok(traceAudit.stageText.includes('请帮我检查 AntigravityContextMeter 的日志'), 'Trace 应保留中文用户原文');
    assert.ok(traceAudit.stageText.includes('run_command'), 'Trace 应保留工具标识 run_command');
    assert.ok(!/用户输入|模型思考|助手输出|模型响应|Gemini 3\.1 Pro 响应/.test(traceAudit.stageText), 'Trace 不应残留 meter-core 系统中文标签');
    const leakedTrace = extractUnexpectedChinese(traceAudit.tabsText + '\n' + traceAudit.stageText, allowedUserChinese);
    assert.deepEqual(leakedTrace, [], `Trace 在 English 下不应出现非用户中文残留: ${leakedTrace.join(', ')}`);
    report.checks.trace = { tabsText: traceAudit.tabsText.trim(), leakedChinese: leakedTrace };
    report.shots.trace = await saveScreenshotIfConfigured(cdp, shotDir, 'en-02-session-trace.png');

    // -------------------------------------------------------------------------
    // 路径 B3：切换 English 后打开会话 Context 标签
    // -------------------------------------------------------------------------
    await cdp.evaluate(`(() => {
      document.querySelector('[data-om-session-tabs] [data-om-tab="context"]')?.click();
    })()`);
    await sleep(450);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(200);
    const contextAudit = await cdp.evaluate(`(() => {
      const stageText = document.querySelector('[data-om-session-views-stage]')?.innerText || '';
      return { stageText };
    })()`);
    assert.ok(!/插件提示|版本信息|模型额度|打开设置/.test(contextAudit.stageText), 'Context 页不应出现被宿主汉化污染的中文标签');
    // 解剖台默认显示选中轮次的用户原文。只排除夹具注入的这一条，仍检查全部系统文案。
    const turnPreview = '检查右侧内容区空白自愈与四态切换';
    assert.ok(contextAudit.stageText.includes(turnPreview));
    const leakedContext = extractUnexpectedChinese(contextAudit.stageText, [...allowedUserChinese, turnPreview]);
    assert.deepEqual(leakedContext, [], `会话 Context 在 English 下不应出现非用户中文残留: ${leakedContext.join(', ')}`);
    report.checks.context = { leakedChinese: leakedContext };
    report.shots.context = await saveScreenshotIfConfigured(cdp, shotDir, 'en-03-session-context.png');

    // -------------------------------------------------------------------------
    // 路径 B4：右侧 Session Overview & KPIs 卡片 #ctx-ov-limit-source 实时切语言与切走再返回
    // -------------------------------------------------------------------------
    await cdp.evaluate(`(() => {
      document.querySelector('[data-om-session-tabs] [data-om-tab="chat"]')?.click();
      const api = window.__AGContextMeter;
      api?.switchAuxMode?.('tab', { persist: false });
      api?.seedSessionSnapshotForTest?.(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        {
          latest: {
            cascadeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            title: '修复生产环境支付超时故障',
            model: 'Gemini 3.1 Pro (High)',
            actual: 185000,
            budget: 512000,
            serviceLimit: 512000,
            contextUsed: 185000,
            contextLimit: 512000
          }
        },
        { applyToActiveState: true }
      );
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      sr?.getElementById('tab-ctx-session')?.click();
      window.__AGContextMeter?.setPanelLanguage?.('zh-CN');
    })()`);
    await sleep(350);
    const limitSourceZh = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const panBtn = sr?.querySelector('#fsp-pbar button[data-fsp-preset="panorama"]');
      const ovTitle = sr?.querySelector('[data-fsp-id="overview-kpi"] .fsp-t');
      return { hidden: !panBtn, text: String(panBtn?.textContent || '').trim(), ov: String(ovTitle?.textContent || '').trim() };
    })()`);
    assert.equal(limitSourceZh.hidden, false, '中文态完整面板预设栏应显示全景按钮');
    assert.ok(limitSourceZh.text.includes('全景'), `中文态预设应包含 全景，实际: ${limitSourceZh.text}`);

    // 页面已打开时直接切 English
    await cdp.evaluate(`(() => {
      window.__AGContextMeter?.setPanelLanguage?.('en');
    })()`);
    await sleep(350);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(150);
    const limitSourceEnLive = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const panBtn = sr?.querySelector('#fsp-pbar button[data-fsp-preset="panorama"]');
      const ovTitle = sr?.querySelector('[data-fsp-id="overview-kpi"] .fsp-t');
      return { hidden: !panBtn, text: String(panBtn?.textContent || '').trim(), ov: String(ovTitle?.textContent || '').trim() };
    })()`);
    assert.equal(limitSourceEnLive.hidden, false, '已打开页面切 English 后应仍显示预设栏按钮');
    assert.ok(limitSourceEnLive.text.includes('Panorama'), `已打开页面切 English 后预设应包含 Panorama，实际: ${limitSourceEnLive.text}`);

    // 切走至设置页再切回当前会话监控面板
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      sr?.getElementById('btn-ctx-settings')?.click();
    })()`);
    await sleep(250);
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      sr?.getElementById('btn-settings-back')?.click();
    })()`);
    await sleep(300);
    await cdp.evaluate(`(() => { try { window.__AGY_RUN_FULL_SCAN__?.(); } catch {} })()`);
    await sleep(150);
    const limitSourceEnReturn = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const panBtn = sr?.querySelector('#fsp-pbar button[data-fsp-preset="panorama"]');
      return { hidden: !panBtn, text: String(panBtn?.textContent || '').trim() };
    })()`);
    assert.ok(limitSourceEnReturn.text.includes('Panorama'), `切走再返回后预设应保持 Panorama，实际: ${limitSourceEnReturn.text}`);
    report.checks.sessionOverviewLimitSource = {
      zh: limitSourceZh.text,
      enLive: limitSourceEnLive.text,
      enAfterReturn: limitSourceEnReturn.text
    };

    if (shotDir) {
      fs.writeFileSync(path.join(shotDir, 'en-i18n-evidence.json'), JSON.stringify(report, null, 2), 'utf8');
    }
  } finally {
    await session.close();
  }
});

test('第五项真 Chromium 验收：Swarm 深色首次打开、页内切换深浅、跟随系统与切走返回（覆盖空态与看板）', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'verify-rework-v3.mjs')).href);
  const shotDir = process.env.AG_ACCEPTANCE_SCREENSHOT_DIR || '';
  const server = await createSwarmSidecarServer();
  const report = { emptyState: {}, boardState: {}, shots: {} };

  async function verifyScenario(kind, sidecarUrl, shotPrefix) {
    const customHtml = buildSwarmHostHtml(verifyMod, { width: 1360, height: 860, sidecarUrl });
    const session = await verifyMod.launchReworkBrowserSession({ width: 1360, height: 860, customHtml });
    const { cdp } = session;
    const rec = {};

    try {
      await verifyMod.seedRichSessionForStage4(cdp);
      await sleep(300);

      // 1. 宿主已是深色时首次打开 Swarm
      await cdp.evaluate(`(() => {
        document.querySelector('[data-om-session-tabs] [data-om-tab="collab"]')?.click();
      })()`);
      await sleep(650);

      const darkFirst = await readSwarmFrameThemeState(cdp);
      assert.equal(darkFirst.mounted, true, `${kind}: 首次点击 Swarm 应成功挂载原生 iframe`);
      assert.equal(darkFirst.datasetTheme, 'dark', `${kind}: 深色首次打开 iframe dataset.theme 应为 dark`);
      const darkLum = rgbLuminance(darkFirst.bodyBg);
      assert.ok(darkLum !== null && darkLum < 0.22, `${kind}: 深色首次打开背景不应为白底，实际 ${darkFirst.bodyBg} (lum=${darkLum})`);
      assert.ok(darkFirst.themeMessageCount >= 1, `${kind}: 应至少收到 1 次 theme-change 消息`);
      rec.darkFirstOpen = { ...darkFirst, lum: Number(darkLum.toFixed(4)) };
      report.shots[`${shotPrefix}_dark_first`] = await saveScreenshotIfConfigured(cdp, shotDir, `swarm-${shotPrefix}-01-dark-first-open.png`);

      // 2. 页内切换深 -> 浅 -> 深
      await cdp.evaluate(`(async () => {
        const h = window.__AGContextMeter;
        if (h?.setThemeModeAndSyncForTest) {
          await h.setThemeModeAndSyncForTest('light', { persist: false, syncHost: true });
        } else {
          document.documentElement.setAttribute('data-theme', 'light');
          document.documentElement.classList.remove('dark');
          document.documentElement.classList.add('light');
          document.body.setAttribute('data-theme', 'light');
          document.getElementById('ag-context-meter')?.shadowRoot?.getElementById('theme-toggle')?.click();
        }
      })()`);
      await sleep(550);
      const inPageLight = await readSwarmFrameThemeState(cdp);
      const lightLum = rgbLuminance(inPageLight.bodyBg);
      assert.equal(inPageLight.datasetTheme, 'light', `${kind}: 页内切浅色后 dataset.theme 应为 light`);
      assert.ok(lightLum !== null && lightLum > 0.85, `${kind}: 页内切浅色后背景应为浅色，实际 ${inPageLight.bodyBg} (lum=${lightLum})`);
      rec.inPageLight = { ...inPageLight, lum: Number(lightLum.toFixed(4)) };
      report.shots[`${shotPrefix}_light`] = await saveScreenshotIfConfigured(cdp, shotDir, `swarm-${shotPrefix}-02-inpage-light.png`);

      await cdp.evaluate(`(async () => {
        const h = window.__AGContextMeter;
        if (h?.setThemeModeAndSyncForTest) {
          await h.setThemeModeAndSyncForTest('dark', { persist: false, syncHost: true });
        } else {
          document.documentElement.setAttribute('data-theme', 'dark');
          document.documentElement.classList.remove('light');
          document.documentElement.classList.add('dark');
          document.body.setAttribute('data-theme', 'dark');
          document.getElementById('ag-context-meter')?.shadowRoot?.getElementById('theme-toggle')?.click();
        }
      })()`);
      await sleep(550);
      const inPageDarkBack = await readSwarmFrameThemeState(cdp);
      const darkBackLum = rgbLuminance(inPageDarkBack.bodyBg);
      assert.equal(inPageDarkBack.datasetTheme, 'dark', `${kind}: 页内切回深色后 dataset.theme 应为 dark`);
      assert.ok(darkBackLum !== null && darkBackLum < 0.22, `${kind}: 页内切回深色后背景应恢复深色，实际 ${inPageDarkBack.bodyBg}`);
      rec.inPageDarkBack = { ...inPageDarkBack, lum: Number(darkBackLum.toFixed(4)) };

      // 3. 跟随系统（auto + Emulation.setEmulatedMedia prefers-color-scheme）
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: 'light' }]
      });
      await cdp.evaluate(`(async () => {
        const h = window.__AGContextMeter;
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.classList.remove('dark', 'light');
        document.body.removeAttribute('data-theme');
        if (h?.setThemeModeAndSyncForTest) {
          await h.setThemeModeAndSyncForTest('auto', { persist: false, syncHost: true, hostFollowSystem: true });
        }
      })()`);
      await sleep(600);
      const autoLight = await readSwarmFrameThemeState(cdp);
      const autoLightLum = rgbLuminance(autoLight.bodyBg);
      assert.equal(autoLight.datasetTheme, 'light', `${kind}: 跟随系统切浅色后 dataset.theme 应为 light`);
      assert.ok(autoLightLum !== null && autoLightLum > 0.85, `${kind}: 跟随系统浅色背景亮度应 >0.85，实际 ${autoLight.bodyBg}`);
      rec.followSystemLight = { ...autoLight, lum: Number(autoLightLum.toFixed(4)) };
      if (kind === 'board') {
        report.shots.follow_system_light = await saveScreenshotIfConfigured(cdp, shotDir, 'swarm-board-03-follow-system-light.png');
      }

      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: 'dark' }]
      });
      await sleep(600);
      const autoDark = await readSwarmFrameThemeState(cdp);
      const autoDarkLum = rgbLuminance(autoDark.bodyBg);
      assert.equal(autoDark.datasetTheme, 'dark', `${kind}: 跟随系统切深色后 dataset.theme 应为 dark`);
      assert.ok(autoDarkLum !== null && autoDarkLum < 0.22, `${kind}: 跟随系统深色背景亮度应 <0.22，实际 ${autoDark.bodyBg}`);
      rec.followSystemDark = { ...autoDark, lum: Number(autoDarkLum.toFixed(4)) };
      if (kind === 'board') {
        report.shots.follow_system_dark = await saveScreenshotIfConfigured(cdp, shotDir, 'swarm-board-04-follow-system-dark.png');
      }

      // 4. 切走（Chat）后返回（Swarm），验证卸载恢复与返回后保持深色无白底
      await cdp.evaluate(`(() => {
        document.querySelector('[data-om-session-tabs] [data-om-tab="chat"]')?.click();
      })()`);
      await sleep(300);
      const afterLeave = await readSwarmFrameThemeState(cdp);
      assert.equal(afterLeave.mounted, false, `${kind}: 切走回 Chat 后 Swarm iframe 应卸载`);

      await cdp.evaluate(`(() => {
        document.querySelector('[data-om-session-tabs] [data-om-tab="collab"]')?.click();
      })()`);
      await sleep(650);
      const afterReturn = await readSwarmFrameThemeState(cdp);
      const returnLum = rgbLuminance(afterReturn.bodyBg);
      assert.equal(afterReturn.mounted, true, `${kind}: 切回 Swarm 后应重新挂载`);
      assert.equal(afterReturn.datasetTheme, 'dark', `${kind}: 切回 Swarm 后应保持深色`);
      assert.ok(returnLum !== null && returnLum < 0.22, `${kind}: 切回 Swarm 后背景不应变白，实际 ${afterReturn.bodyBg}`);
      rec.afterSwitchAwayAndReturn = { ...afterReturn, lum: Number(returnLum.toFixed(4)) };
    } finally {
      await session.close();
    }
    return rec;
  }

  try {
    report.emptyState = await verifyScenario('empty', server.emptyUrl, 'empty');
    report.boardState = await verifyScenario('board', server.boardUrl, 'board');
    if (shotDir) {
      fs.writeFileSync(path.join(shotDir, 'swarm-theme-evidence.json'), JSON.stringify(report, null, 2), 'utf8');
    }
  } finally {
    await server.close();
  }
});
