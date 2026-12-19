'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const browser = [
  process.env.AG_CM_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find(file => file && fs.existsSync(file));

async function runScenario(scenario) {
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const observers = new Set();
  window.MutationObserver = class extends MutationObserver {
    observe(...args) { super.observe(...args); observers.add(this); }
    disconnect() { super.disconnect(); observers.delete(this); }
  };
  const editor = document.querySelector('[data-lexical-editor]');
  const composer = editor.closest('.surface-composer');
  const mic = composer.querySelector('button span');
  const followup = '那怎么彻底关闭后台监听防偷跑？';
  const transcript = '他这个项目没有关闭时间。';
  const continuation = '再检查一次';
  const inputEvents = [];
  for (const type of ['keydown', 'beforeinput', 'input']) {
    editor.addEventListener(type, () => inputEvents.push(type));
  }
  const caretEnd = () => window.getSelection().collapse(editor, editor.childNodes.length);
  editor.focus();
  caretEnd();
  bindNextPromptComposerListeners();
  const fx = AGTypingPredictionFx.createTypingPredictionFxController({
    document, window, initialConfig: { enabled: false, predictEnabled: true }
  });
  fx.start();
  let calls = 0;
  let finishRequest;
  let requestSignal;
  const predictor = AGTypingPredictor.createTypingPredictorController({
    window, document, debounceMs: 40,
    getRouteId: () => 'voice-case',
    getRecentTurns: () => [{ role: 'assistant', text: '后台监听可以从设置中关闭。' }],
    getFxController: () => fx,
    requestPrediction: async ({ mode }, { signal }) => {
      calls++;
      if (scenario === 'inflight') {
        requestSignal = signal;
        await new Promise(resolve => { finishRequest = resolve; });
      }
      return { ok: true, suggestion: mode === 'followup' ? followup : continuation };
    }
  });
  predictor.start();
  const ghost = document.querySelector('.ag-typing-fx-ghost-overlay');
  const text = ghost.querySelector('.ag-typing-fx-ghost-text');
  const hidden = () => !predictor.getState().active.suggestion && ghost.hidden && !text.textContent;
  const show = async () => {
    await predictor.notifyTurnCompleted({ editorEl: editor });
    check(predictor.getActiveSuggestion(editor) === followup && !ghost.hidden && text.textContent === followup, '空框追问未显示');
  };
  const key = key => editor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  if (scenario === 'inflight') {
    const pending = predictor.notifyTurnCompleted({ editorEl: editor });
    editor.innerHTML = '<p><span>那</span></p>';
    await Promise.resolve();
    check(requestSignal.aborted && requestSignal.reason === 'voice_or_external_dom_write', '语音首字未中止在途请求');
    finishRequest();
    await pending;
    check(hidden(), '迟到的匹配前缀响应覆盖转写');
  }

  if (scenario === 'buttons') {
    await show();
    const marker = document.createElement('span');
    marker.dataset.agGhost = 'true';
    marker.textContent = 'preview';
    editor.firstChild.append(marker);
    await Promise.resolve();
    check(!ghost.hidden && predictor.getActiveSuggestion(editor) === followup, '自身标记误清建议');
    marker.remove();
    await show();
    document.querySelector('#other').click();
    check(!ghost.hidden, '其他输入框的麦克风误清建议');
    mic.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    check(hidden(), 'pointerdown 未即时清除');
    check((await predictor.notifyTurnCompleted()).reason === 'voice_active', '点击后仍可请求预测');
    composer.querySelector('[data-testid="send-button"]').click();
    await show();
    mic.click();
    check(hidden(), 'click 未即时清除');
    key('ArrowRight');
    await show();
    mic.parentElement.dataset.state = 'listening';
    await Promise.resolve();
    check(hidden(), '快捷键进入录音态未清除');
    check((await predictor.notifyTurnCompleted()).reason === 'voice_active', '录音期间仍可请求预测');
  }

  if (scenario === 'stream' || scenario === 'keyboard') {
    await show();
    if (scenario === 'keyboard') mic.click();
    const before = calls;
    editor.innerHTML = '<p><span>他</span></p>';
    // Native MutationObserver delivery only. No timers or animation frames.
    await Promise.resolve();
    check(hidden(), '语音首字出现后仍有预测重影');
    const node = editor.querySelector('span').firstChild;
    for (const char of transcript.slice(1)) {
      node.appendData(char);
      await Promise.resolve();
      check(hidden(), '流式转写时重现预测');
    }
    await wait(220);
    check(!inputEvents.length && calls === before && hidden(), '无输入事件的语音转写触发了新预测');
    if (scenario === 'keyboard') {
      caretEnd();
      key('a');
      const init = { data: 'a', inputType: 'insertText', bubbles: true };
      editor.dispatchEvent(new InputEvent('beforeinput', init));
      node.appendData('a');
      caretEnd();
      editor.dispatchEvent(new InputEvent('input', init));
      await wait(100);
      check(predictor.getActiveSuggestion(editor) === continuation && !ghost.hidden, '键盘续写未恢复');
      let pastes = 0;
      editor.addEventListener('paste', e => {
        e.preventDefault();
        pastes++;
        node.appendData(e.clipboardData.getData('text/plain'));
        caretEnd();
      });
      key('Tab');
      await wait(200);
      check(pastes === 1 && editor.textContent === transcript + 'a' + continuation && hidden(), 'Tab 未单次填入');
    }
  }

  if (scenario === 'legacy') {
    const baseline = observers.size;
    const showLegacy = () => {
      renderNextPromptGhost(composer, followup);
      check(nextPromptState.suggestion === followup && !nextPromptState.ghostEl.hidden, '旧版追问未显示');
      check(observers.size === baseline + 1, '旧版追问重复挂载');
    };
    const checkDismissed = () => {
      check(!nextPromptState.suggestion && nextPromptState.ghostEl.hidden && !nextPromptState.ghostTextEl.textContent, '旧版追问仍显示');
      check(!editor.parentElement.classList.contains('ag-np-has-suggestion'), '宿主样式未恢复');
      check(observers.size === baseline, '观察器未断开');
    };
    showLegacy();
    mic.click();
    checkDismissed();
    key('ArrowRight');
    editor.innerHTML = '<p><span></span></p>';
    const node = editor.querySelector('span').appendChild(document.createTextNode(''));
    showLegacy();
    showLegacy();
    node.data = '他';
    await Promise.resolve();
    checkDismissed();
    node.data = '';
    await Promise.resolve();
    showLegacy();
  }

  if (scenario === 'fx') {
    fx.setInlinePrediction(editor, { mode: 'followup', text: followup });
    check(!ghost.hidden, '独立特效浮层未显示');
    editor.innerHTML = '<p><span>他</span></p>';
    await Promise.resolve();
    check(hidden(), '特效关闭时仍残留空框预测');
    fx.setInlinePrediction(editor, { mode: 'followup', text: followup });
    check(hidden(), '迟到的预测覆盖非空草稿');
  }
  disposeNextPrompt();
  check(activeDisposers.size === 0, '旧版追问事件未解绑');
  predictor.dispose();
  fx.dispose();
  check(observers.size === 0, '销毁后仍有观察器');
}

for (const [scenario, label] of Object.entries({
  inflight: '外部首字中止在途请求并阻止迟到响应',
  buttons: '点击麦克风或进入录音态时立即暂停预测',
  stream: 'Lexical 无事件首字在同一微任务清除追问且后续流式转写不重现',
  keyboard: '语音后恢复键盘预测并用 Tab 单次填入',
  legacy: '旧版追问监听点击与字符突变并完整释放观察器',
  fx: '独立特效层拒绝覆盖已有语音草稿'
})) {
  test(label, () => {
    assert.ok(browser, '需要 Chrome 或 Edge');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ag-voice-'));
    try {
      const file = path.join(tmp, 'voice.html');
      const scripts = ['next-prompt', 'typing-prediction-fx', 'typing-predictor']
        .map(name => pathToFileURL(path.resolve(__dirname, '../src/renderer', name + '.js')))
        .map(url => `<script src="${url}"></script>`).join('\n');
      fs.writeFileSync(file, `<!doctype html><meta charset="utf-8">
        <style>.surface-composer {width:600px} [contenteditable] {min-height:30px}</style>
        <div class="surface-composer" data-cascade-id="voice-case">
          <div><div contenteditable="true" data-lexical-editor="true" role="combobox"><p><br></p></div></div>
          <button aria-label="语音输入"><span>mic</span></button><button data-testid="send-button">send</button>
        </div>
        <div class="surface-composer"><button id="other" title="Dictate"></button></div>
        <script>const activeDisposers = new Set();</script>
        ${scripts}
        <script>
          (${runScenario})('${scenario}').then(() => document.body.textContent = 'PASS',
            error => document.body.textContent = error.stack);
        </script>`);
      const dom = execFileSync(browser, [
        '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
        '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=1500',
        '--dump-dom', pathToFileURL(file).href
      ], { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8 });
    }
  });
}
