'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const TP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-predictor.js'), 'utf8');
const TFX_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
const NP_ALIGN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt-alignment.js'), 'utf8');
const NP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js'), 'utf8');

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

function createIsolatedTmpDir(prefix) {
  const base = path.resolve(ROOT_DIR, '..', '.tmp-test');
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, `${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function removeDirWithRetry(dirPath, maxAttempts = 12) {
  if (!dirPath) return;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      if (!fs.existsSync(dirPath)) return;
      fs.rmSync(dirPath, { recursive: true, force: true });
      if (!fs.existsSync(dirPath)) return;
    } catch { }
    await new Promise((r) => setTimeout(r, 150));
  }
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
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
  async pressTabRealKey() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
  }
  async screenshotViewport(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);
    return buf.length;
  }
  close() { try { this.ws.close(); } catch { } }
}

test('真浏览器 E2E：Lexical 异步微任务与慢帧 Reconcile 下按 Tab 采纳预测值严格只填入 1 遍（杜绝 execCommand + paste 双写）', async () => {
  const exe = findBrowserExecutable();
  assert.ok(exe, '需要本机 Chrome 或 Edge 运行真实无头浏览器回归测试');

  const tmpDir = createIsolatedTmpDir('tab-no-dup');
  const npRuntime = `
(function () {
  const activeDisposers = new Set();
  const state = { route: 'conv-no-dup-001', disposed: false, count: 2, sessionCalls: [{ callId: 'c1', status: 'final' }] };
  const t = (k) => (k === 'nextPrompt.tabToFill' ? '填入' : k);
  const sameRouteId = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const hasLiveHttpBridge = () => false;
  const resolveLiveHttpUrl = (p) => p;
  ${NP_SRC}
  bindNextPromptComposerListeners();
  window.__npTest = {
    show(comp, text) { renderNextPromptGhost(comp, text); },
    accept(comp) { return beginAcceptNextPrompt(comp); },
    dismiss() { dismissNextPromptSuggestion(true); }
  };
})();
`;

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; font-family: "Google Sans Flex", "Segoe UI", "PingFang SC", sans-serif; }
  body { margin: 0; padding: 28px 36px; background: #101013; color: #f4f4f6; }
  .title { font-size: 13px; color: #a1a1aa; margin-bottom: 12px; }
  .surface-composer {
    position: relative; width: 780px; border-radius: 18px; padding: 14px 16px 12px;
    background: #18181c; border: 1.5px solid rgba(139, 92, 246, 0.45);
    display: flex; flex-direction: column; gap: 12px;
  }
  .editor-host { position: relative; }
  .lex-ed {
    min-height: 26px; outline: none; font-size: 14.5px; line-height: 22px; color: #f4f4f5;
    white-space: pre-wrap; word-break: break-word;
  }
  .lex-ed p { margin: 0; }
  .bar { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; color: #a1a1aa; }
  .send-pill { width: 28px; height: 28px; border-radius: 99px; background: #7c5cff; color: #fff; display: inline-flex; align-items: center; justify-content: center; border: 0; }
</style>
</head>
<body>
  <div class="title" id="status-banner">Tab 预测单次原子填入验证</div>
  <div class="surface-composer" id="main-composer" data-cascade-id="conv-no-dup-001">
    <div class="editor-host">
      <div id="lex-editor" class="lex-ed" data-lexical-editor="true" contenteditable="true" role="combobox"><p><br></p></div>
    </div>
    <div class="bar">
      <span>+   ✦ Gemini Helium 超高 ▾</span>
      <span>⚡ 极速 ▾   🎤   <button class="send-pill" data-testid="send-button">→</button></span>
    </div>
  </div>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    if (u === '/typing-prediction-fx.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TFX_SRC);
      return;
    }
    if (u === '/typing-predictor.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TP_SRC);
      return;
    }
    if (u === '/next-prompt-alignment.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(NP_ALIGN_SRC);
      return;
    }
    if (u === '/np-runtime.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(npRuntime);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const debugPort = 24000 + Math.floor(Math.random() * 5000);
  const env = { ...process.env, TEMP: tmpDir, TMP: tmpDir, TMPDIR: tmpDir };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;

  const proc = spawn(exe, [
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${tmpDir}`,
    '--headless=new',
    '--no-proxy-server',
    '--disable-gpu',
    '--no-first-run',
    '--window-size=920,320',
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', env, windowsHide: true });

  const exitedPromise = new Promise((r) => {
    proc.once('exit', r);
    proc.once('close', r);
  });

  let cdp = null;
  try {
    let wsUrl = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        const page = list.find((p) => p.type === 'page' && p.webSocketDebuggerUrl && String(p.url || '').startsWith(`http://127.0.0.1:${port}`));
        if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(wsUrl, '应连接无头浏览器 CDP');
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 260, deviceScaleFactor: 2, mobile: false });

    const exactSentence = '你直接帮我关掉 iPhoneMirror，我重插好线解锁了，继续推送安装吧';

    // 等待宿主 HTML 文档就绪后再加载模块，杜绝并发测试下 about:blank 阶段相对路径加载失败
    for (let retry = 0; retry < 50; retry++) {
      const ready = await cdp.evaluate(`Boolean(document.getElementById('lex-editor'))`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 50));
    }

    // 加载真实模块并挂载 1:1 模拟官方 Lexical 的异步微任务 EditorState (beforeinput + paste 均 preventDefault 并入队异步更新)
    await cdp.evaluate(`
      (async () => {
        const load = (src) => new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = () => res();
          s.onerror = () => rej(new Error('Script load error: ' + src));
          document.head.appendChild(s);
        });
        await load('/typing-prediction-fx.js');
        await load('/typing-predictor.js');
        await load('/next-prompt-alignment.js');
        await load('/np-runtime.js');

        const ed = document.getElementById('lex-editor');
        window.__lexStats = { beforeInputCount: 0, pasteCount: 0, delayMode: 'microtask', stateText: '' };

        const scheduleLexicalCommit = () => {
          const commitDom = () => {
            const p = ed.querySelector('p') || ed.appendChild(document.createElement('p'));
            if (window.__lexStats.stateText) {
              p.textContent = window.__lexStats.stateText;
              const r = document.createRange();
              r.selectNodeContents(p);
              r.collapse(false);
              const sel = window.getSelection();
              sel.removeAllRanges();
              sel.addRange(r);
            } else {
              p.innerHTML = '<br>';
            }
          };
          if (window.__lexStats.delayMode === 'slow-raf') {
            // 模拟重负载晚于第 1 个 rAF 才提交 DOM
            requestAnimationFrame(() => { queueMicrotask(commitDom); });
          } else {
            queueMicrotask(commitDom);
          }
        };

        ed.addEventListener('beforeinput', (ev) => {
          if (ev.inputType === 'insertText' && ev.data) {
            ev.preventDefault();
            window.__lexStats.beforeInputCount += 1;
            window.__lexStats.stateText += ev.data;
            scheduleLexicalCommit();
          }
        });

        ed.addEventListener('paste', (ev) => {
          const txt = ev.clipboardData?.getData('text/plain') || '';
          if (txt) {
            ev.preventDefault();
            window.__lexStats.pasteCount += 1;
            window.__lexStats.stateText += txt;
            scheduleLexicalCommit();
          }
        });

        window.__fxCtrl = window.AGTypingPredictionFx.createTypingPredictionFxController({
          document, window,
          initialConfig: { enabled: true, predictEnabled: true, acceptSweep: true }
        });
        window.__fxCtrl.start();

        window.__tpCtrl = window.AGTypingPredictor.createTypingPredictorController({
          document, window,
          enabled: true,
          debounceMs: 40,
          getRouteId: () => 'conv-no-dup-001',
          getRecentTurns: () => [{ role: 'assistant', text: '请重插好连接线后告诉我' }],
          getFxController: () => window.__fxCtrl,
          requestPrediction: async () => ({ ok: true, suggestion: ${JSON.stringify(exactSentence)} })
        });
        window.__tpCtrl.start();
        return true;
      })();
    `);

    // 场景 1：真实 Lexical 微任务异步更新 + 真实物理 Tab 键采纳 -> 必须只填 1 遍，pasteCount === 0
    await cdp.evaluate(`
      (async () => {
        const ed = document.getElementById('lex-editor');
        window.__lexStats = { beforeInputCount: 0, pasteCount: 0, delayMode: 'microtask', stateText: '' };
        ed.innerHTML = '<p><br></p>';
        ed.focus();
        await window.__tpCtrl.requestImmediateForTest(ed, 'followup', 'test');
        return window.__tpCtrl.getActiveSuggestion(ed);
      })();
    `);

    await cdp.pressTabRealKey();
    await new Promise((r) => setTimeout(r, 90));

    const resCase1 = await cdp.evaluate(`
      (() => {
        const ed = document.getElementById('lex-editor');
        const sel = window.getSelection();
        return {
          text: (ed.textContent || '').trim(),
          beforeInputCount: window.__lexStats.beforeInputCount,
          pasteCount: window.__lexStats.pasteCount,
          collapsed: Boolean(sel && sel.isCollapsed)
        };
      })();
    `);

    assert.equal(resCase1.text, exactSentence, '真实 Lexical 微任务异步更新下按 Tab 必须精确只填入 1 遍，不得重复两遍');
    assert.equal(resCase1.pasteCount, 1, 'Lexical 受控编辑器应通过官方 PASTE_COMMAND 精确单次写入 1 次');
    assert.equal(resCase1.beforeInputCount, 0, '严禁额外走第二条插入通道');
    assert.equal(resCase1.collapsed, true, '采纳后光标必须折叠在句尾');

    if (process.env.AG_EXPORT_SCREENSHOT_PATH) {
      await cdp.evaluate(`
        document.getElementById('status-banner').textContent = '修复后实测：Lexical 异步微任务下按下真实 Tab 键 — 精确单次填入（1x），零双倍重复，光标稳停句尾';
      `);
      await new Promise((r) => setTimeout(r, 40));
      await cdp.screenshotViewport(process.env.AG_EXPORT_SCREENSHOT_PATH);
    }

    // 场景 2：慢帧 Lexical Reconcile（晚于第 1 个 rAF 才刷入 DOM）+ 跨过 260ms 窗口后测试 -> 不抢跑补发第二遍
    await new Promise((r) => setTimeout(r, 290));
    const resCase2 = await cdp.evaluate(`
      (async () => {
        const ed = document.getElementById('lex-editor');
        window.__lexStats = { beforeInputCount: 0, pasteCount: 0, delayMode: 'slow-raf', stateText: '' };
        ed.innerHTML = '<p><br></p>';
        ed.focus();
        await window.__tpCtrl.requestImmediateForTest(ed, 'followup', 'test');
        window.__tpCtrl.acceptActiveSuggestion(ed);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        return {
          text: (ed.textContent || '').trim(),
          pasteCount: window.__lexStats.pasteCount
        };
      })();
    `);
    assert.equal(resCase2.text, exactSentence, '慢帧 Lexical 更新下也不得抢跑补发第二遍');
    assert.equal(resCase2.pasteCount, 1);

    // 场景 3：行内半句续写在 Lexical 微任务模式下按 Tab -> 严格只续写 1 遍后缀
    await new Promise((r) => setTimeout(r, 290));
    const resCase3 = await cdp.evaluate(`
      (async () => {
        const ed = document.getElementById('lex-editor');
        window.__lexStats = { beforeInputCount: 0, pasteCount: 0, delayMode: 'microtask', stateText: '你直接帮我关掉 ' };
        ed.innerHTML = '<p>你直接帮我关掉 </p>';
        ed.focus();
        const r = document.createRange();
        r.selectNodeContents(ed.firstChild);
        r.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        await window.__tpCtrl.requestImmediateForTest(ed, 'inline', 'test');
        window.__tpCtrl.acceptActiveSuggestion(ed);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return {
          text: (ed.textContent || '').trim(),
          pasteCount: window.__lexStats.pasteCount
        };
      })();
    `);
    assert.equal(resCase3.text, exactSentence, '行内续写在 Lexical 异步微任务下同样只补全 1 遍后缀');
    assert.equal(resCase3.pasteCount, 1);

    // 场景 4：旧版 next-prompt.js 引擎在 Lexical 微任务模式下采纳同样严格只填 1 遍，且 260ms 内双引擎并发调用严格幂等只落 1 遍
    await new Promise((r) => setTimeout(r, 290));
    const resCase4 = await cdp.evaluate(`
      (async () => {
        window.__tpCtrl.setEnabled(false);
        const comp = document.getElementById('main-composer');
        const ed = document.getElementById('lex-editor');
        window.__lexStats = { beforeInputCount: 0, pasteCount: 0, delayMode: 'microtask', stateText: '' };
        ed.innerHTML = '<p><br></p>';
        ed.focus();
        window.__npTest.show(comp, ${JSON.stringify(exactSentence)});
        window.__npTest.accept(comp);
        // 模拟同一瞬间第二个引擎实例重复写入同一句话 -> 必须被 260ms 全局幂等锁直接拦截！
        window.AGTypingPredictor.insertTextAtomically(ed, ${JSON.stringify(exactSentence)}, { document, window });
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return {
          text: (ed.textContent || '').trim(),
          pasteCount: window.__lexStats.pasteCount,
          dedupedParse: window.AGTypingPredictor.parsePredictedIntent(${JSON.stringify(exactSentence + exactSentence)})
        };
      })();
    `);
    assert.equal(resCase4.text, exactSentence, '双引擎同帧重放同一预测文本时必须被 260ms 幂等锁拦截，只填 1 遍');
    assert.equal(resCase4.pasteCount, 1);
    assert.equal(resCase4.dedupedParse, exactSentence, '若模型原始输出包含完全对半重复句子也应自动折叠去重');
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch { }
    await Promise.race([exitedPromise, new Promise((r) => setTimeout(r, 2000))]);
    await new Promise((r) => server.close(r));
    await removeDirWithRetry(tmpDir);
  }
});
