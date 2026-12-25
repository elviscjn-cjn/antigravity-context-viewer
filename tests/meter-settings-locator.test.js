'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

function findBrowserExecutable() {
  return [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find(p => p && fs.existsSync(p));
}

async function runInRealTimeBrowser(browser, fileUrl, dir, evalExpr) {
  const userDataDir = path.join(dir, 'cdp-profile');
  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
    fileUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error('DevTools startup timeout: ' + stderrBuf.slice(-400))), 15000);
      proc.stderr.on('data', chunk => {
        stderrBuf += String(chunk);
        const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      proc.once('exit', code => {
        clearTimeout(timer);
        reject(new Error('Browser exited early: ' + code + ' ' + stderrBuf.slice(-400)));
      });
    });
    const hostPort = new URL(wsUrl).host;
    let pageWsUrl = null;
    for (let i = 0; i < 40; i++) {
      const targets = await fetch('http://' + hostPort + '/json/list').then(r => r.json());
      // Chromium can report a complete about:blank before the fixture navigation commits.
      const page = targets.find(t => t.type === 'page' && t.url === fileUrl && t.webSocketDebuggerUrl);
      if (page) {
        pageWsUrl = page.webSocketDebuggerUrl;
        break;
      }
      await new Promise(r => setTimeout(r, 50));
    }
    if (!pageWsUrl) throw new Error('No inspectable page target');
    const ws = new WebSocket(pageWsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = Math.floor(Math.random() * 1e9);
      const onMsg = ev => {
        const msg = JSON.parse(String(ev.data || '{}'));
        if (msg.id !== id) return;
        ws.removeEventListener('message', onMsg);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      };
      ws.addEventListener('message', onMsg);
      ws.send(JSON.stringify({ id, method, params }));
    });
    try {
      await send('Runtime.enable');
      let loaded = false;
      for (let i = 0; i < 40; i++) {
        const ready = await send('Runtime.evaluate', {
          expression: 'location.href === ' + JSON.stringify(fileUrl)
            + " && document.readyState === 'complete' && !!document.querySelector('aside')",
          returnByValue: true
        });
        if (ready?.result?.value === true) {
          loaded = true;
          break;
        }
        await new Promise(r => setTimeout(r, 50));
      }
      assert.ok(loaded, 'settings locator fixture did not finish loading');
      const res = await send('Runtime.evaluate', {
        expression: evalExpr,
        awaitPromise: true,
        returnByValue: true
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed');
      }
      return res.result?.value;
    } finally {
      ws.close();
    }
  } finally {
    try { proc.kill(); } catch {  }
    await new Promise(r => setTimeout(r, 150));
  }
}

test('settings locator replays for the current target, respects reduced motion and cleans up', t => {
  const browser = findBrowserExecutable();
  if (!browser) return t.skip('Chromium unavailable');
  const source = fs.readFileSync(path.join(__dirname,'..', 'src/renderer/main.js'),'utf8');
  const start = source.indexOf('  let highlightedSetting;');
  const end = source.indexOf('  function focusSettingsCardSection',start);
  assert.ok(start >= 0 && end > start);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'agy-target-light-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const file = path.join(dir,'locator.html');
  const driver = async () => {
    const row = document.querySelector('section');
    const shadow = document.querySelector('aside').attachShadow({mode:'open'});
    const inner = document.createElement('section');
    shadow.append(inner);
    const jump = node => node.dispatchEvent(new CustomEvent('ag-settings-target',{bubbles:true,composed:true}));
    const active = node => node.classList.contains('ag-settings-highlight');
    jump(row);
    if (!active(row) || row.querySelector('input').checked) throw Error('native row');
    if (getComputedStyle(row,'::before').animationName !== 'none') throw Error('reduced motion');
    jump(inner);
    jump(inner);
    if (active(row) || !active(inner) || shadow.querySelectorAll('style').length !== 1) throw Error('shadow target');
    await new Promise(resolve => setTimeout(resolve,2000));
    if (active(inner)) throw Error('expiry');
    for (const dispose of activeDisposers) dispose();
    if (shadow.querySelector('style') || document.head.querySelector('#ag-settings-highlight-property')) throw Error('cleanup');
  };
  fs.writeFileSync(file,'<section><input type="checkbox"></section><aside></aside><script>const activeDisposers=new Set();'+source.slice(start,end)+';('+driver.toString()+')().then(()=>document.body.textContent="PASS").catch(e=>document.body.textContent=e.message)</script>');
  const run=spawnSync(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--force-prefers-reduced-motion','--user-data-dir='+path.join(dir,'profile'),'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:30000,maxBuffer:2e6});
  assert.match(run.stdout||'',/<body>PASS<\/body>/,String(run.stdout||run.stderr).slice(-600));
});

test('settings locator interpolates angle in Shadow DOM and preserves existing positioning and pseudo-elements', async t => {
  const browser = findBrowserExecutable();
  if (!browser) return t.skip('Chromium unavailable');
  const source = fs.readFileSync(path.join(__dirname,'..', 'src/renderer/main.js'),'utf8');
  const start = source.indexOf('  let highlightedSetting;');
  const end = source.indexOf('  function focusSettingsCardSection',start);
  assert.ok(start >= 0 && end > start);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'agy-target-light-anim-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const file = path.join(dir,'locator-anim.html');
  const html = '<!doctype html><html><head><style>.abs-row{position:absolute;top:10px;left:10px;width:160px;height:40px}.pseudo-row{position:relative;width:160px;height:40px}.pseudo-row::before{content:"BADGE"}</style></head><body><div class="abs-row"></div><div class="pseudo-row"></div><aside></aside><script>const activeDisposers=new Set();'+source.slice(start,end)+'</script></body></html>';
  fs.writeFileSync(file, html);
  const result = await runInRealTimeBrowser(browser, pathToFileURL(file).href, dir, `(async () => {
    const shadow = document.querySelector('aside').attachShadow({mode:'open'});
    const inner = document.createElement('section');
    inner.style.cssText = 'width:200px;height:48px';
    shadow.append(inner);
    const jump = node => node.dispatchEvent(new CustomEvent('ag-settings-target',{bubbles:true,composed:true}));
    jump(inner);
    const propStyles = document.head.querySelectorAll('#ag-settings-highlight-property');
    const shadowHasProperty = shadow.querySelector('style').textContent.includes('@property');
    const angles = [];
    for (const delay of [200, 300, 350, 350, 350]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      const raw = getComputedStyle(inner,'::before').getPropertyValue('--ag-settings-angle').trim();
      angles.push(Number.parseFloat(raw));
    }
    const absEl = document.querySelector('.abs-row');
    jump(absEl);
    const absPosition = getComputedStyle(absEl).position;
    const pseudoEl = document.querySelector('.pseudo-row');
    jump(pseudoEl);
    const pseudoContent = getComputedStyle(pseudoEl,'::before').content;
    const hasOverlay = Boolean(pseudoEl.querySelector('.ag-settings-highlight-overlay'));
    const propCountAfterMultiple = document.head.querySelectorAll('#ag-settings-highlight-property').length;
    await new Promise(resolve => setTimeout(resolve, 2050));
    const clearedAfterExpiry = !pseudoEl.classList.contains('ag-settings-highlight')
      && !pseudoEl.querySelector('.ag-settings-highlight-overlay');
    for (const dispose of activeDisposers) dispose();
    const cleanedAfterDispose = !document.head.querySelector('#ag-settings-highlight-property')
      && !shadow.querySelector('style');
    return {
      propCount: propStyles.length,
      shadowHasProperty,
      angles,
      absPosition,
      pseudoContent,
      hasOverlay,
      propCountAfterMultiple,
      clearedAfterExpiry,
      cleanedAfterDispose
    };
  })()`);
  assert.equal(result.propCount, 1);
  assert.equal(result.shadowHasProperty, false);
  const interpolated = result.angles.filter(v => (v > 0.5 && v < 17.5) || (v > 18.5 && v < 41.5));
  assert.ok(interpolated.length >= 2, 'Expected smooth intermediate angles, got: ' + JSON.stringify(result.angles));
  assert.equal(result.absPosition, 'absolute');
  assert.equal(result.pseudoContent, '"BADGE"');
  assert.equal(result.hasOverlay, true);
  assert.equal(result.propCountAfterMultiple, 1);
  assert.equal(result.clearedAfterExpiry, true);
  assert.equal(result.cleanedAfterDispose, true);
});
