'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('settings locator replays for the current target, respects reduced motion and cleans up', t => {
  const browser = [process.env.AG_CM_TEST_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(p => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');
  const source = fs.readFileSync(path.join(__dirname,'src/renderer/main.js'),'utf8');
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
    jump(inner); jump(inner);
    if (active(row) || !active(inner) || shadow.querySelectorAll('style').length !== 1) throw Error('shadow target');
    await new Promise(resolve => setTimeout(resolve,2000));
    if (active(inner)) throw Error('expiry');
    for (const dispose of activeDisposers) dispose();
    if (shadow.querySelector('style')) throw Error('cleanup');
  };
  fs.writeFileSync(file,'<section><input type="checkbox"></section><aside></aside><script>const activeDisposers=new Set();'+source.slice(start,end)+';('+driver.toString()+')().then(()=>document.body.textContent="PASS").catch(e=>document.body.textContent=e.message)</script>');
  const run=spawnSync(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--force-prefers-reduced-motion','--user-data-dir='+path.join(dir,'profile'),'--virtual-time-budget=3000','--dump-dom',require('node:url').pathToFileURL(file).href],{encoding:'utf8',timeout:30000,maxBuffer:2e6});
  assert.match(run.stdout||'',/<body>PASS<\/body>/,String(run.stdout||run.stderr).slice(-600));
});
