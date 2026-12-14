'use strict';

/**
 * Issue #279 回归单测：速度对比页分段按钮滑块（.ag-spd-seg-indicator）真实 Chromium 双主题几何断言
 * 覆盖：
 * 1. 静态防回归：杜绝 scaleX(pxWidth) 像素缩放反模式，确认 border-box 与 overflow: hidden 约束
 * 2. 真实无头 Chromium 浅色（light）与深色（dark）双主题：
 *    - 顶部「纯流式 / 端到端」与「P50 / 均值 / 综合效率 / P90」逐项点击切换
 *    - 展开「深入分析实验室」->「代际发布」->「世代跃迁哑铃」-> 切换「1vN 全池倍率发散」与「1v1 世代跃迁哑铃」及子指标分段
 *    - 切换语言与容器缩放（ResizeObserver）后重算几何
 *    - 严格断言 getBoundingClientRect() 对齐 activeBtn、零越界父容器、零覆盖右侧「锚点基准」控件且无横向缩放畸变
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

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
    try {
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 8000);
      t.unref?.();
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (err) => { clearTimeout(t); reject(err); }, { once: true });
      this.ws.addEventListener('close', () => { clearTimeout(t); reject(new Error('CDP WebSocket closed before open')); }, { once: true });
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
    this.ws.addEventListener('close', () => {
      for (const [, p] of this.pending.entries()) {
        try { p.reject(new Error('CDP WebSocket closed')); } catch { }
      }
      this.pending.clear();
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

async function launchChromiumPage(html) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) return null;

  // 所有浏览器临时数据严格隔离于 os.tmpdir()，严禁触碰默认状态目录
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue279-browser-'));
  const server = http.createServer((req, res) => {
    const urlPath = String(req.url || '/');
    if (urlPath === '/model-speed-compare.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/model-speed-compare.js'), 'utf8'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/`;

  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--window-size=1360,960',
    `--user-data-dir=${userDataDir}`,
    pageUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium CDP timeout')), 15000);
    proc.stderr.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chromium exited ${code}`)); });
  });

  const cdpPort = new URL(wsBrowserUrl).port;
  let targetWs = null;
  for (let i = 0; i < 40; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(2500) });
      const list = await resp.json();
      const target = list.find((item) => item.type === 'page' && String(item.url || '').startsWith(pageUrl));
      if (target?.webSocketDebuggerUrl) { targetWs = target.webSocketDebuggerUrl; break; }
    } catch { }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!targetWs) {
    try { proc.kill(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
  assert.ok(targetWs, '必须获取到测试页 CDP WebSocket');
  const cdp = new MiniCdp(targetWs);
  await cdp.connect();
  await cdp.send('Runtime.enable');

  for (let i = 0; i < 60; i++) {
    const ready = await cdp.eval(`document.readyState === 'complete' && Boolean(window.__speedCompareMount)`).catch(() => false);
    if (ready) break;
    await new Promise((r) => setTimeout(r, 80));
  }

  const cleanup = () => {
    try { cdp.close(); } catch { }
    try { proc.stdout?.destroy?.(); } catch { }
    try { proc.stderr?.destroy?.(); } catch { }
    try {
      if (process.platform === 'win32' && proc.pid) {
        spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 3000 });
      } else {
        proc.kill('SIGKILL');
      }
    } catch { }
    try { proc.unref?.(); } catch { }
    try { server.closeAllConnections?.(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  return { cdp, cleanup };
}

function buildSampleRecords() {
  const now = Date.now();
  const models = [
    { name: 'Gemini 3.1 Pro (High)', baseTps: 112, baseTtft: 1.4, effort: 'high' },
    { name: 'Gemini 3.1 Pro (Low)', baseTps: 148, baseTtft: 0.9, effort: 'low' },
    { name: 'Claude Sonnet 4.6 (Thinking)', baseTps: 76, baseTtft: 2.1, effort: 'high' },
    { name: 'Claude Opus 4.6 (Thinking)', baseTps: 58, baseTtft: 2.8, effort: 'high' },
    { name: 'GPT-5.3 Codex (Medium)', baseTps: 94, baseTtft: 1.6, effort: 'medium' }
  ];
  const records = [];
  for (let mi = 0; mi < models.length; mi++) {
    const m = models[mi];
    for (let i = 0; i < 12; i++) {
      const ts = now - (i * 6 + mi) * 3600 * 1000;
      const streamingTps = Number((m.baseTps * (0.9 + (i % 5) * 0.05)).toFixed(2));
      const ttftSec = Number((m.baseTtft * (0.85 + (i % 4) * 0.1)).toFixed(2));
      const outputTokens = 320 + i * 95;
      const streamingSec = Number((outputTokens / streamingTps).toFixed(2));
      const durationSec = Number((ttftSec + streamingSec).toFixed(2));
      const tps = Number((outputTokens / durationSec).toFixed(2));
      records.push({
        id: `rec-${mi}-${i}`,
        ts,
        model: m.name,
        effort: m.effort,
        source: i % 3 === 0 ? 'cli' : 'desktop',
        account: 'test-local@example.com',
        inputTokens: 12000 + i * 4000,
        outputTokens,
        ttftSec,
        streamingSec,
        durationSec,
        streamingTps,
        tps
      });
    }
  }
  return records;
}

function assertIndicatorGeometry(sample, label) {
  assert.ok(sample, `${label}: 必须存在滑块几何快照`);
  assert.ok(sample.hasIndicator, `${label}: 必须生成 .ag-spd-seg-indicator`);
  assert.ok(sample.indRect.width > 10, `${label}: 滑块宽度应为有效正值，实测 ${sample.indRect.width}`);
  assert.ok(sample.activeRect.width > 10, `${label}: 激活按钮宽度应为有效正值，实测 ${sample.activeRect.width}`);
  const leftDiff = Math.abs(sample.indRect.left - sample.activeRect.left);
  const widthDiff = Math.abs(sample.indRect.width - sample.activeRect.width);
  const heightDiff = Math.abs(sample.indRect.height - sample.activeRect.height);
  assert.ok(
    leftDiff <= 1.5,
    `${label}: 滑块 left (${sample.indRect.left}) 与激活按钮 left (${sample.activeRect.left}) 偏差 ${leftDiff.toFixed(2)}px 超出 1.5px`
  );
  assert.ok(
    widthDiff <= 1.5,
    `${label}: 滑块 width (${sample.indRect.width}) 与激活按钮 width (${sample.activeRect.width}) 偏差 ${widthDiff.toFixed(2)}px 超出 1.5px`
  );
  assert.ok(
    heightDiff <= 1.5,
    `${label}: 滑块 height (${sample.indRect.height}) 与激活按钮 height (${sample.activeRect.height}) 偏差 ${heightDiff.toFixed(2)}px 超出 1.5px`
  );
  assert.ok(
    sample.indRect.right <= sample.segRect.right + 0.5,
    `${label}: 滑块右边界 (${sample.indRect.right}) 越出分段容器右边界 (${sample.segRect.right})`
  );
  assert.ok(
    Math.abs(sample.matrixScaleX - 1) <= 0.01,
    `${label}: 滑块禁止横向 scaleX 缩放畸变，实测 matrix.a = ${sample.matrixScaleX}`
  );
}

test('静态防回归：model-speed-compare 分段滑块严禁 scaleX 像素放大且具备 border-box 与 overflow 约束', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/renderer/model-speed-compare.js'), 'utf8');
  const syncBlockMatch = src.match(/function syncSegmentedIndicator\([\s\S]*?\n    \}/);
  assert.ok(syncBlockMatch, '必须存在 syncSegmentedIndicator 函数');
  assert.doesNotMatch(syncBlockMatch[0], /scaleX\(/, 'syncSegmentedIndicator 严禁再使用 scaleX(width) 导致 2~3 倍宽度溢出');
  assert.match(syncBlockMatch[0], /ind\.style\.width\s*=/, 'syncSegmentedIndicator 必须直接设置像素宽度 width');

  const segCssMatch = src.match(/\.ag-spd-seg\s*\{[\s\S]*?\}/);
  assert.ok(segCssMatch, '必须存在 .ag-spd-seg 样式规则');
  assert.match(segCssMatch[0], /box-sizing:\s*border-box/, '.ag-spd-seg 必须显式设置 box-sizing: border-box');
  assert.match(segCssMatch[0], /overflow:\s*hidden/, '.ag-spd-seg 必须显式设置 overflow: hidden');

  const indCssMatch = src.match(/\.ag-spd-seg-indicator\s*\{[\s\S]*?\}/);
  assert.ok(indCssMatch, '必须存在 .ag-spd-seg-indicator 样式规则');
  assert.match(indCssMatch[0], /box-sizing:\s*border-box/, '.ag-spd-seg-indicator 必须显式设置 box-sizing: border-box');
  assert.doesNotMatch(indCssMatch[0], /width:\s*1px/, '.ag-spd-seg-indicator 不得再保留 width: 1px 配合 scaleX 的旧写法');
});

test('真实 Chromium 双主题（Light / Dark）几何回归：顶部与世代跃迁哑铃 1vN 分段滑块零溢出且零覆盖锚点基准', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件，跳过无头 Chromium 几何测试');
    return;
  }

  const recordsJson = JSON.stringify(buildSampleRecords());
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <style>
    html, body {
      margin: 0;
      padding: 16px;
      box-sizing: border-box;
      width: 1320px;
      min-height: 920px;
      font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif;
    }
    body[data-page-theme="light"] { background: #F5F6FA; color: #16181D; }
    body[data-page-theme="dark"] { background: #0E1015; color: #F1F3F9; }
    #host { width: 1180px; }
  </style>
  <script src="/model-speed-compare.js"></script>
</head>
<body data-page-theme="light">
  <div id="host"></div>
  <script>
    window.__sampleRecords = ${recordsJson};
    window.__speedCompareMount = function(theme, lang) {
      if (window.__cmp) {
        try { window.__cmp.destroy(); } catch {}
      }
      document.body.setAttribute('data-page-theme', theme);
      const host = document.getElementById('host');
      host.style.width = '1180px';
      window.__cmp = window.AGModelSpeedCompare.mount(host, {
        records: window.__sampleRecords,
        theme: theme,
        lang: lang || 'zh-CN'
      });
      return true;
    };
    window.__waitSettled = function(ms) {
      return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, ms || 260)));
      });
    };
    window.__measureSeg = function(segEl) {
      if (!segEl) return null;
      const activeBtn = segEl.querySelector('.ag-spd-seg-btn.is-active');
      const ind = segEl.querySelector('.ag-spd-seg-indicator');
      const toRect = (r) => r ? ({
        left: Number(r.left.toFixed(2)),
        right: Number(r.right.toFixed(2)),
        top: Number(r.top.toFixed(2)),
        bottom: Number(r.bottom.toFixed(2)),
        width: Number(r.width.toFixed(2)),
        height: Number(r.height.toFixed(2))
      }) : null;
      let matrixScaleX = 1;
      if (ind) {
        const tf = getComputedStyle(ind).transform;
        if (tf && tf !== 'none') {
          const m = new DOMMatrixReadOnly(tf);
          matrixScaleX = Number(m.a.toFixed(4));
        }
      }
      return {
        hasIndicator: Boolean(ind),
        hasIndicatorClass: segEl.classList.contains('has-indicator'),
        activeText: activeBtn ? activeBtn.textContent.trim() : '',
        segRect: toRect(segEl.getBoundingClientRect()),
        activeRect: toRect(activeBtn ? activeBtn.getBoundingClientRect() : null),
        indRect: toRect(ind ? ind.getBoundingClientRect() : null),
        matrixScaleX
      };
    };
    window.__speedCompareMount('light', 'zh-CN');
  </script>
</body>
</html>`;

  const session = await launchChromiumPage(html);
  assert.ok(session, '应成功启动无头 Chromium');
  const { cdp, cleanup } = session;

  try {
    const dumpReport = [];
    for (const theme of ['light', 'dark']) {
      await cdp.eval(`(async () => { window.__speedCompareMount(${JSON.stringify(theme)}, 'zh-CN'); await window.__waitSettled(260); return true; })()`);

      // 1. 顶部「纯流式 / 端到端」分段按钮逐一点击
      const rateSamples = {};
      for (const rateVal of ['e2e', 'streaming']) {
        const res = await cdp.eval(`(async () => {
          const btn = document.querySelector('[data-spd-rate-seg] [data-spd-act="rate"][data-val="${rateVal}"]');
          btn.click();
          await window.__waitSettled(280);
          return window.__measureSeg(document.querySelector('[data-spd-rate-seg]'));
        })()`);
        assertIndicatorGeometry(res, `[${theme}] 顶部速率分段(${rateVal})`);
        rateSamples[rateVal] = res;
      }

      // 2. 顶部「P50 / 均值 / 综合效率 / P90」分段按钮逐一点击
      const statSamples = {};
      for (const statVal of ['mean', 'efficiency', 'p90', 'p50']) {
        const res = await cdp.eval(`(async () => {
          const btn = document.querySelector('[data-spd-stat-seg] [data-spd-act="stat"][data-val="${statVal}"]');
          btn.click();
          await window.__waitSettled(280);
          return window.__measureSeg(document.querySelector('[data-spd-stat-seg]'));
        })()`);
        assertIndicatorGeometry(res, `[${theme}] 顶部统计口径分段(${statVal})`);
        statSamples[statVal] = res;
      }

      // 3. 展开「深入分析实验室」->「代际发布」->「世代跃迁哑铃」-> 切换「1vN 全池倍率发散」与「1v1 世代跃迁哑铃」
      const dumbPairSnap = await cdp.eval(`(async () => {
        const toggleBtn = document.querySelector('[data-spd-act="toggle-deep-dive"]');
        toggleBtn.click();
        await window.__waitSettled(320);
        const relGroupBtn = document.querySelector('[data-spd-act="group"][data-val="release"]');
        relGroupBtn.click();
        await window.__waitSettled(260);
        const dumbViewBtn = document.querySelector('[data-spd-act="view"][data-val="dumbbell"]');
        dumbViewBtn.click();
        await window.__waitSettled(260);

        const viewCard = document.querySelector('[data-spd-view="dumbbell"]');
        const modeSeg = viewCard.querySelector('.ag-spd-toolbar-left > .ag-spd-seg');
        const anchorTrigger = viewCard.querySelector('[data-spd-dumb-base]');
        const anchorWrapper = anchorTrigger.parentElement;
        const toRect = (r) => ({ left: Number(r.left.toFixed(2)), right: Number(r.right.toFixed(2)), width: Number(r.width.toFixed(2)), height: Number(r.height.toFixed(2)) });
        return {
          modeSeg: window.__measureSeg(modeSeg),
          anchorWrapperRect: toRect(anchorWrapper.getBoundingClientRect()),
          anchorTriggerRect: toRect(anchorTrigger.getBoundingClientRect())
        };
      })()`);
      assertIndicatorGeometry(dumbPairSnap.modeSeg, `[${theme}] 世代跃迁哑铃(1v1默认)`);
      assert.ok(
        dumbPairSnap.modeSeg.indRect.right <= dumbPairSnap.anchorWrapperRect.left,
        `[${theme}] 1v1 滑块右边界 (${dumbPairSnap.modeSeg.indRect.right}) 不得覆盖右侧「锚点基准」标签区 (${dumbPairSnap.anchorWrapperRect.left})`
      );
      assert.ok(
        dumbPairSnap.modeSeg.indRect.right <= dumbPairSnap.anchorTriggerRect.left,
        `[${theme}] 1v1 滑块右边界 (${dumbPairSnap.modeSeg.indRect.right}) 不得覆盖右侧「锚点基准」下拉控件 (${dumbPairSnap.anchorTriggerRect.left})`
      );

      // 4. 点击右侧按钮「1vN 全池倍率发散」（Issue #279 原报告最高危复现路径！）并检验指标子分段
      const dumbFieldSnap = await cdp.eval(`(async () => {
        const fieldBtn = document.querySelector('[data-spd-view="dumbbell"] [data-spd-act="set-opt"][data-key="dumbMode"][data-val="field"]');
        fieldBtn.click();
        await window.__waitSettled(300);

        const viewCard = document.querySelector('[data-spd-view="dumbbell"]');
        const segs = Array.from(viewCard.querySelectorAll('.ag-spd-seg'));
        const anchorTrigger = viewCard.querySelector('[data-spd-dumb-base]');
        const anchorWrapper = anchorTrigger.parentElement;
        const toRect = (r) => ({ left: Number(r.left.toFixed(2)), right: Number(r.right.toFixed(2)), width: Number(r.width.toFixed(2)), height: Number(r.height.toFixed(2)) });
        return {
          modeSeg: window.__measureSeg(segs[0]),
          metricSeg: window.__measureSeg(segs[1]),
          anchorWrapperRect: toRect(anchorWrapper.getBoundingClientRect()),
          anchorTriggerRect: toRect(anchorTrigger.getBoundingClientRect())
        };
      })()`);
      assertIndicatorGeometry(dumbFieldSnap.modeSeg, `[${theme}] 世代跃迁哑铃(1vN全池倍率发散)`);
      assertIndicatorGeometry(dumbFieldSnap.metricSeg, `[${theme}] 世代跃迁哑铃(1vN右侧指标分段)`);
      assert.ok(
        dumbFieldSnap.modeSeg.indRect.right <= dumbFieldSnap.anchorWrapperRect.left,
        `[${theme}] 1vN 滑块右边界 (${dumbFieldSnap.modeSeg.indRect.right}) 严禁覆盖相邻「锚点基准」(${dumbFieldSnap.anchorWrapperRect.left})`
      );
      assert.ok(
        dumbFieldSnap.modeSeg.indRect.right <= dumbFieldSnap.anchorTriggerRect.left,
        `[${theme}] 1vN 滑块右边界 (${dumbFieldSnap.modeSeg.indRect.right}) 严禁覆盖相邻「锚点基准」下拉框 (${dumbFieldSnap.anchorTriggerRect.left})`
      );

      // 5. 在 1vN 模式下再切回 1v1、切换英文语言并缩放容器触发 ResizeObserver，验证所有可见 .ag-spd-seg 滑块仍 100% 精确贴合
      const resizeAndLangSnap = await cdp.eval(`(async () => {
        window.__cmp.update({ lang: 'en' });
        await window.__waitSettled(260);
        document.getElementById('host').style.width = '960px';
        await window.__waitSettled(260);
        const allSegs = Array.from(document.querySelectorAll('.ag-spd-seg')).filter((s) => s.offsetWidth > 0);
        return allSegs.map((s) => window.__measureSeg(s));
      })()`);
      assert.ok(resizeAndLangSnap.length >= 4, `[${theme}] 切换语言+缩放后应检测到至少 4 组可见分段按钮`);
      for (let idx = 0; idx < resizeAndLangSnap.length; idx++) {
        assertIndicatorGeometry(resizeAndLangSnap[idx], `[${theme}] 切英文+960px缩放-第${idx + 1}组分段`);
      }

      dumpReport.push({ theme, rateSamples, statSamples, dumbPairSnap, dumbFieldSnap, resizeSegCount: resizeAndLangSnap.length });
    }
    if (process.env.AG_ISSUE279_DUMP_METRICS === '1') {
      console.log('[ISSUE279_METRICS_JSON]', JSON.stringify(dumpReport));
    }
  } finally {
    cleanup();
  }
});
