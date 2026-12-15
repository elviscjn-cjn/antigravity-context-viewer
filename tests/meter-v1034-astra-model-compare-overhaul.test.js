'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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


const compare = require('../src/renderer/model-speed-compare');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));

async function withChrome(run) {
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ag-astra-'));
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','text/html;charset=utf-8');
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body style="background:#101216;margin:32px"><main></main></body></html>');
  });
  let proc,cdp;
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port+'/';
    proc=spawn(findBrowserExecutable(),['--headless=new','--disable-extensions','--disable-background-networking',
      '--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
      '--window-size=1920,1180','--user-data-dir='+profile,url],{stdio:'ignore',windowsHide:true});
    for(let i=0;i<140 && !cdp;i++) {
      await pause(100);
      const portFile=path.join(profile,'DevToolsActivePort');
      if (!fs.existsSync(portFile)) continue;
      const port=parseInt(fs.readFileSync(portFile,'utf8'),10);
      const tabs=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json()).catch(()=>[]);
      const tab=tabs.find(t=>t.type==='page' && t.url===url);
      if (tab) cdp=new MiniCdp(tab.webSocketDebuggerUrl);
    }
    assert.ok(cdp,'Chrome startup');
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1180,deviceScaleFactor:2,mobile:false});
    await cdp.send('Runtime.enable');
    for (let i=0;i<100;i++) {
      if (await cdp.eval("document.readyState==='complete' && !!document.querySelector('main')").catch(()=>false)) break;
      await pause(50);
    }
    const errors=[];
    cdp.ws.addEventListener('message',e=>{
      const m=JSON.parse(e.data);
      if (m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    });
    await cdp.eval(fs.readFileSync(path.join(ROOT,'src/renderer/model-speed-compare.js'),'utf8'));
    await cdp.eval(`
      window.q=s=>document.querySelector(s);
      window.click=s=>q(s).click();
      window.action=a=>click('[data-spd-act="'+a+'"]');
      window.view=v=>click('[data-stage-view="'+v+'"]');
      window.mount=records=>{
        window.cmp?.destroy();
        window.commits=[];
        window.cmp=AGModelSpeedCompare.mount(q('main'),{ records, filters:{dateRange:'all',todayStr:'2026-12-15'},
          onDateFilterChange:patch=>{commits.push(patch);cmp.update({filters:patch});} });
      };
    `);
    const result=await run(cdp);
    assert.deepEqual(errors,[]);
    return result;
  } finally {
    try { await cdp?.send('Browser.close',{},1500); } catch {}
    cdp?.close();
    if (proc?.pid && proc.exitCode===null && !proc.signalCode) {
      await new Promise(resolve=>{
        const timer=setTimeout(()=>proc.kill(),4000);
        proc.once('exit',()=>{clearTimeout(timer);resolve();});
      });
    }
    server.closeAllConnections();
    server.close();
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:15,retryDelay:160});
  }
}

async function mouse(c,type,x,y) {
  await c.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
}
async function pointer(c,selector,from,to=from,beforeUp) {
  const [x,y,w]=await c.eval(`(()=>{const r=q('${selector}').getBoundingClientRect();return [r.left,r.top+r.height/2,r.width]})()`);
  await mouse(c,'mousePressed',x+w*from,y);
  if (from!==to) {
    await mouse(c,'mouseMoved',x+w*to,y);
    await pause(100);
  }
  if (beforeUp) await beforeUp();
  await mouse(c,'mouseReleased',x+w*to,y);
}

async function checkDate(c) {
  await pause(230);
  await c.eval(`window.handle=q('[data-spd-date-handle="start"]'); window.pos=()=>handle.getBoundingClientRect().left;void 0`);
  await pointer(c,'.ag-spd-date-rail',.21);
  await pause(225);
  const first=await c.eval('commits.at(-1)');
  assert.ok(first?.customStart>await c.eval('cmp.getState().meta.earliestLocalDate'));
  assert.equal(first.customEnd,'2026-12-15');
  let before;
  await pointer(c,'[data-spd-date-handle="start"]',.5,8.75,async()=>{before=await c.eval('pos()');});
  const after=await c.eval('pos()');
  await pause(210);
  const settled=await c.eval('pos()');
  const error=await c.eval(`(()=>{const r=q('[data-spd-date-fill]').getBoundingClientRect();
    return Math.max(Math.abs(r.left-pos()-8),Math.abs(r.right-q('[data-spd-date-handle="end"]').getBoundingClientRect().left-8));})()`);
  assert.equal(await c.eval(`handle===q('[data-spd-date-handle="start"]') && commits.length===2`),true);
  assert.equal(before,after);
  assert.equal(before,settled);
  assert.ok(error<.05,'rail alignment '+error);
  await pointer(c,'.ag-spd-date-rail',.83);
  await pause(210);
  assert.ok(await c.eval("commits.at(-1).customEnd<'2026-12-15'"));
  await c.eval("cmp.setDateRange('all')");
  return {first,before,after,after210ms:settled,alignmentPx:error};
}

module.exports={withChrome,checkDate,pointer,pause};

if (require.main===module) {
  test('pricing, reasoning, cache and Agent grouping exclude missing and partial measurements',()=>{
    const rows=[0,1,2].map(i=>compare.normalizeSpeedCallRecord({source:'desktop',model:'Model A',callId:'r'+i,
      cascadeId:'a',stepIndex:i,outputTokens:120,responseTokens:100,thinkingTokens:20,
      costUSD:.003,isPriced:true,inputTokens:100,cacheReadTokens:i?100:0,cacheCreationTokens:50,
      ttftSec:i?1:2,durationSec:3+i,streamingTps:100}));
    const stats=compare.computeEconomics(rows);
    assert.ok(Math.abs(stats.cost-25)<1e-8);
    assert.equal(stats.thinking,20);
    assert.equal(stats.cache,40);
    assert.equal(stats.saved,50);
    assert.equal(rows[1].contextTokens,250);
    const sessions=compare.groupAgentSessions(rows);
    const group=compare.agentStats(sessions,3);
    assert.deepEqual([group.n,group.steps,group.tokens,group.duration,group.p50,group.p90],[1,3,1010,4,4,4.8]);
    assert.ok(Math.abs(group.cost-.009)<1e-8);
    assert.equal(compare.agentStats(sessions,8).n,0);
    rows[0].isPriced=false;
    assert.equal(compare.agentStats(compare.groupAgentSessions(rows),1).cost,null);
    assert.equal(compare.computeEconomics([rows[0]]).cost,null);
    assert.equal(compare.computeEconomics([{...rows[1],costUSD:0}]).cost,0);
    assert.equal(compare.groupAgentSessions([...rows,{...rows[0],accountScopeKey:'other'}]).length,2);
    assert.equal(compare.groupAgentSessions([...rows,rows[0]])[0].steps,3);
    assert.equal(compare.calcWinProb({samples:rows},{samples:rows},'streaming','cost'),.5);
    assert.equal(compare.calcWinProb({samples:[rows[0]]},{samples:rows},'streaming','cost'),null);
  });

  test('real Chrome · click, zero rebound, persisted presets, unified views, legends, race, thresholds',async t=>{
    if (!findBrowserExecutable()) return t.skip('Chrome unavailable');
    const records=Array.from({length:60},(_,i)=>({source:'desktop',model:i%2?'Alpha':'Beta',callId:'test'+i,
      cascadeId:'chain'+i%2,stepIndex:i,outputTokens:100,streamingTps:i%2?200:90,ttftSec:i%2?1:2,
      date:'2026-12-'+String(1+i%15).padStart(2,'0'),inputTokens:1000,costUSD:.001,isPriced:true}));
    await withChrome(async c=>{
      const ev=s=>c.eval(s);
      await ev(`window.records=${JSON.stringify(records)};mount(records)`);
      t.diagnostic(JSON.stringify(await checkDate(c)));
      assert.doesNotMatch(await ev("q('main').innerText"),/精选 Top 7|同家族全档|高档 PK|深入分析实验室/);
      await ev(`action('toggle-model'); action('new-preset');q('[data-preset-name]').value='Set A';q('[data-preset-name]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));mount(records);click('[data-spd-act="preset"][data-val="0"]')`);
      assert.equal(await ev("cmp.getState().selectedIds.length"),1);
      assert.equal(await ev("q('.is-match').innerText.includes('Set A')"),true);
      await ev(`action('delete-preset');cmp.applyPreset('all'); window.stage=q('[data-spd-stage-card]');void 0`);
      assert.equal(await ev("localStorage.ag_spd_user_presets_v1"),'[]');
      for(const id of compare.ALL_VIEW_IDS) {
        assert.equal(await ev(`view('${id}');stage===q('[data-spd-stage-card]') && cmp.getState().view`),id);
        assert.doesNotMatch(await ev("q('[data-spd-workspace]').innerHTML"),/NaN|Infinity/);
      }
      await ev("view('quadrant')");
      assert.doesNotMatch(await ev("q('.ag-spd-chart').textContent"),/Alpha|Beta/i);
      assert.equal(await ev("document.querySelectorAll('[data-spd-legend] button').length"),2);
      await ev(`q('[data-spd-legend] button').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))`);
      assert.ok(await ev("!!q('svg .is-lit') && !!q('svg .is-muted') && !!q('.ag-spd-tooltip.is-open')"));
      await ev("click('[data-spd-legend] button');click('[data-spd-legend] button')");
      assert.equal(await ev("!!q('.is-muted')"),false);
      await ev("view('crossover')");
      await pause(240);
      await pointer(c,'.ag-spd-range',.7);
      const a=await ev("Number(q('.ag-spd-range').value)");
      assert.ok(a>2600);
      await pointer(c,'.ag-spd-range',.7,.35);
      assert.ok(await ev("Number(q('.ag-spd-range').value)<1600"));
      await pointer(c,'[data-plot]',.35,.6);
      assert.ok(await ev("Number(q('.ag-spd-range').value)>2100 && q('[data-scan]').textContent.includes(q('.ag-spd-range').value)"));
      await ev("action('race')");
      await pause(1200);
      assert.ok(await ev("cmp.getActiveDiagnostics().hasWfRaf && !!q('.is-waiting') && parseFloat(q('[data-progress]').style.getPropertyValue('--right'))<100"));
      await ev("view('ctxscale')");
      assert.equal(await ev("cmp.getActiveDiagnostics().hasWfRaf"),false);
      await pointer(c,'.ag-spd-range',0);
      assert.match(await ev("q('[data-sla]').textContent"),/0\.0%/);
    });
  });
}
