'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { findBrowserExecutable, CdpClient, createHostFixtureHtml, waitForPageReady, CURRENT_PKG_VERSION } = require('./host-settings-browser-fixture');


const core = require('../lib/meter-core');
const create = new Function(fs.readFileSync(path.join(__dirname, '../src/renderer/usage-billing-center.js'), 'utf8') + '; return createUsageBillingCenter')();
const hour = 3600000;
const now = new Date(2026, 11, 20, 0, 31).getTime();
function snapshot(time) {
  const pools = ['shared_gemini_main', 'shared_3p_pool'].map((poolKey, i) => ({
    poolKey, remainingFraction: i ? .63 : .88,
    buckets: [
      { windowKey: '5h', remainingFraction: i ? .63 : .88, resetAtMs: time + (297 - 77 * i) * 60000 },
      { windowKey: 'weekly', remainingFraction: i ? .42 : .98, resetAtMs: time + (147 - 25 * i) * hour }
    ]
  }));
  return { pools, fetchedAtMs: time, currentModel: { poolKey: pools[0].poolKey }, syncState: 'fresh' };
}

test('quota windows and reset journal survive remount, stay scoped, expire and cap at 60', () => {
  const store = new Map();
  const deps = { storage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
    preferences: () => ({ usageBilling_low: true, usageBilling_full: true }) };
  const api = create(deps), snap = snapshot(now);
  const limits = api.windows(snap, now);
  assert.deepEqual(limits.map(w => w.remaining), [88, 98, 63, 42]);
  assert.equal(limits[0].start, now - 180000);
  assert.equal(limits[1].start, now - 21 * hour);
  snap.pools[0].buckets[0].remainingFraction = .07;
  assert.equal(api.observe('a', snap, now).low, true);
  const next = now + 5 * hour;
  snap.pools[0].buckets[0] = { ...snap.pools[0].buckets[0], remainingFraction: 1, resetAtMs: limits[0].end + 5 * hour };
  assert.equal(create(deps).observe('a', snap, next).full, true);
  const book = create(deps).remember('a', [], next);
  assert.equal(book.events[0].prevRemainingPct, 7);
  assert.equal(book.events[0].resetAtMs, limits[0].end);
  assert.equal(book.events[0].estimated, false);
  assert.equal(api.remember('b', [], now).events.length, 0);
  const rows = Array.from({length: 160}, (_, i) => ({pool: limits[0].key, ts: now - 5 * hour * i}));
  assert.equal(api.remember('a', limits, now, rows).events.length, 60);
  assert.equal(api.remember('a', [], now + 32 * 24 * hour).events.length, 0);
});

test('enterprise placeholders do not erase real individual buckets or real credits', () => {
  const p = { buckets: [{windowKey:'weekly', remainingFraction:.01, resetAtMs:now + hour}] };
  assert.equal(core.normalizeEnterprisePool(p, true, now).isEnterpriseShared, true);
  assert.equal(core.normalizeEnterprisePool(p, false, now), p);
  p.buckets[0].usedAmount = 5;
  assert.equal(core.normalizeEnterprisePool(p, true, now), p);
  p.buckets[0].resetAtMs = null;
  assert.equal(core.normalizeEnterprisePool(p, true, now).remainingFraction, null);
  p.isEnterpriseCredits = true;
  assert.equal(core.normalizeEnterprisePool(p, true, now), p);
});

test('ledger excludes other accounts, preserves totals across all groupings and DST-safe calendar pages', () => {
  const api = create({});
  const raw = { usageBilling: { labels:['a','b','chat','Neon','High','pool'], calls:[
    [now,0,2,3,4,5,0,5,6,7,2], [now,1,2,3,4,5,1,5,6,7,999], [now - 10*24*hour,0,2,3,4,5,1,1,2,3,1]
  ] } };
  const rows = api.ledger(raw, {accountScopeKey:'a'});
  assert.equal(rows.length, 2);
  assert.equal(api.summarize(rows).cost, 3);
  for (const group of ['source','model','effort','parts']) {
    for (const [span,page,n] of [[7,0,18],[7,1,6],[30,0,24]]) {
      const data = api.series(rows,{span,page,group,metric:'tokens'},now);
      assert.equal([...data.totals.values()].reduce((a,b)=>a+b,0),n);
      assert.equal(data.days.length,span);
    }
  }
});

test('billing center in host settings and profile, Chrome interactions and pixel geometry', {timeout:60000}, async t => {
  const browserProbe = findBrowserExecutable();
  const browserPath = browserProbe.path;
  if (!browserPath) {
    t.skip(`未检测到本机 Chrome/Edge/Chromium 可执行文件 (platform=${process.platform}，已探测 ${browserProbe.checked.length} 处，可设 AG_CM_TEST_BROWSER 环境变量指定)，跳过真实浏览器 CDP 布局测试`);
    return;
  }

  const corePath = path.join(__dirname, '..', 'lib', 'meter-core.js');
  const rendererPath = path.join(__dirname, '..', 'lib', 'meter-renderer.js');
  const htmlContent = createHostFixtureHtml().replace("themeMode: 'auto'", "profileHomeEnabled:true,themeMode: 'auto'")
    .replace('</style>', '.settings-modal-container { width:1160px;height:calc(100vh - 92px) } </style>');
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(corePath));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererPath));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-browser-test-'));
  const chromeProc = spawn(browserPath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1200,760',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 8000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(tm);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    assert.ok(targetPage?.webSocketDebuggerUrl, '必须获取到 CDP page WebSocket 地址');

    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false });

    await waitForPageReady(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page'))`);


    const evaluate = code => cdp.evaluate(code);
    const resize = async (height, width = 1220) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false });
      await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    };
    const capture = async i => {
      if (!process.env.AG_BILLING_SHOTS) return;
      const names = ["01-设置页-使用情况和计费-概览与上次重置时间-深色.png","02-设置页-使用情况和计费-分析堆叠柱图与聊天排行-深色.png","03-个人主页入口-使用情况和计费-浅色对比.png","04-重置历史记录展开与多维度切换特写.png"];
      fs.mkdirSync(process.env.AG_BILLING_SHOTS, { recursive:true });
      const shot = await cdp.send('Page.captureScreenshot', { format:'png' });
      fs.writeFileSync(path.join(process.env.AG_BILLING_SHOTS, names[i-1]), Buffer.from(shot.data,'base64'));
    };
    await resize(1010);
    await evaluate(`(async () => {
      const api = window.__AGContextMeter;
      const now = Date.now();
      const snapshot = ${JSON.stringify(snapshot(0))};
      for (const p of snapshot.pools) for (const b of p.buckets) b.resetAtMs += now;
      snapshot.fetchedAtMs = now;
      const titles = ['整理本周项目进展','检查桌面端配额刷新','渲染性能分析','更新多语言资源','对比模型响应时间','本地账本核对','生成测试报告','会话导出格式','模型切换测试','每日用量统计'];
      const labels = ['alice@example.com','Gemini Neon','Claude 5.5','GPT / Astra','High','Medium','XHigh','shared_gemini_main','shared_3p_pool', ...titles];
      const calls = [];
      for (let d = 0; d < 30; d++) for (let j = 0; j < [36,55,82,43,64,27,49][d%7]; j++) {
        const m = j % 3, n = 1 + (j * 7 + d) % 11;
        calls.push([now - d*86400000 - j*72000,0,9+(j*d+j)%10,1+m,4+m,m?8:7,
          j%19===0 ? 2 : (j+d)%5<3 ? 0 : 1,n*6100,n*3800,n*1100,.04*n*(1+m)]);
      }
      const payload = { usageBilling:{labels,calls}, summary:{grandTotalTokens:1000000}, accountScopeKey:labels[0],
        planStatus:{status:'identified',tierName:'Google AI Ultra (20x)',tierKey:'ultra',actualPricePaid:249.99,actualPricePaidUSD:249.99,currency:'USD',email:labels[0]},
        crossSessionInsights:{sessionArchives:titles.map(title=>({title,cascadeId:title}))} };
      contextMeterAPI.getTokenHistory = async () => ({ok:true,data:payload});
      contextMeterAPI.getQuota = async () => ({ok:true,data:{snapshot}});
      api.setTokenHistoryForTest(payload);
      api.setPlanStatusForTest(payload.planStatus);
      api.setQuotaSnapshotForTest({snapshot,accountScopeKey:labels[0]});
      window.pg = document.getElementById('ag-cm-host-usage-billing-page');
      document.getElementById('ag-cm-host-settings-usage-billing-nav').click();
      window.pg = document.getElementById('ag-cm-host-usage-billing-page');
      window.q = selector => pg.shadowRoot.querySelector(selector);
      window.press = action => q('[data-action="'+action+'"]').click();
      window.pick = (key,value) => {
        const el=q('[data-select="'+key+'"]');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
      };
      window.fixtureTime = now;
    })()`);
    await waitForPageReady(cdp, 'pg && pg.clientWidth && q(".limit")');
    await new Promise(r => setTimeout(r, 350));
    const overview = await evaluate('q(".ub").innerText');
    assert.match(overview,/Google AI Ultra/);
    assert.match(overview,/88%/);
    assert.match(overview,/98%/);
    assert.match(overview,/上次重置/);
    const times = await evaluate(`[-3,297,-1260,8820].map(n=>new Date(fixtureTime+n*60000).toTimeString().slice(0,5))`);
    for (const value of times) assert.ok(overview.includes(value), overview);
    assert.match(overview,/4\s*小时\s*57\s*分钟/);
    await capture(1);
    for (const k of ['low','full']) {
      await evaluate(`q('[data-pref="${k}"]').click()`);
      await waitForPageReady(cdp, `__testSavedPayloads.some(v=>v.uiPreferences?.usageBilling_${k})`);
    }
    await evaluate("press('schedule:past');press('allHistory');press('period:week')");
    assert.ok(await evaluate('q(".ub").innerText.includes("收起")'));
    await resize(870);
    await evaluate('pg.scrollTop = q(".mini").parentElement.getBoundingClientRect().top - pg.getBoundingClientRect().top + pg.scrollTop - 26');
    await capture(4);
    await resize(1320);
    await evaluate("press('tab:analytics');pg.scrollTop=0");
    assert.equal(await evaluate("q('[data-action=forward]').disabled"),true);
    assert.equal(await evaluate("pg.shadowRoot.querySelectorAll('.rank').length"),8);
    await capture(2);
    await evaluate("press('prev');press('forward');press('span:30')");
    for (const group of ['model','effort','parts','source']) {
      await evaluate(`pick('group','${group}')`);
      assert.equal(await evaluate('q("canvas").pg.bars.length'),30);
      assert.ok(await evaluate('q(".legend").children.length >= 3'));
    }
    await evaluate("pick('metric','requests');pick('metric','cost');pick('metric','tokens');press('span:7');press('legend:0')");
    assert.equal(await evaluate("q('.legend button').ariaPressed"),'false');
    await evaluate("q('.legend button').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    assert.equal(await evaluate("pg.shadowRoot.querySelectorAll('.legend [aria-pressed=true]').length"),1);
    await evaluate("q('.legend button').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    assert.equal(await evaluate("pg.shadowRoot.querySelectorAll('.legend [aria-pressed=true]').length"),3);
    for (const [bg,fg] of [['#2e3440','#eceff4'],['#ffffff','#222222'],['#181818','#ececef']]) {
      for (const width of [340,520,760,1060]) {
        await evaluate(`document.documentElement.style.setProperty('--ag-host-bg','${bg}');document.querySelector('#host-settings-dialog').style.background='${bg}';pg.style.setProperty('--ag-host-bg','${bg}');pg.style.setProperty('--ag-host-fg','${fg}');
          pg.style.maxWidth='${width}px';pg.style.width='${width}px';pg.style.flex='none';`);
        await resize(1040, 1460);
        const metrics = await evaluate(`(() => {
          const c=q('canvas'), rect=c.getBoundingClientRect(), b=c.pg.bars[3];
          c.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
          c.dispatchEvent(new MouseEvent('click',{clientX:rect.left+(b.x+b.w/2)*rect.width/c.width,clientY:rect.top+40}));
          const error = box=>Math.max(Math.abs(box.x-b.x),Math.abs(box.y-b.topY),Math.abs(box.w-b.w),Math.abs(box.h-b.h));
          return [q('.ub').scrollWidth-q('.ub').clientWidth,error(c.pg.hoverBox),error(c.pg.selBox),
            c.pg.bars.every((v,i,arr)=>!i||v.x>arr[i-1].x+arr[i-1].w),getComputedStyle(q('.ub')).backgroundColor];
        })()`);
        assert.deepEqual(metrics.slice(0,4), [0,1,1,true]);
        if (bg==='#2e3440') assert.equal(metrics[4],'rgb(46, 52, 64)');
      }
    }
    await evaluate("press('allChats');press('allCycles');pick('sort','tokens');pick('sort','requests')");
    assert.equal(await evaluate("pg.shadowRoot.querySelectorAll('.rank').length"),10);
    await evaluate(`pick('account','bob@example.com')`);
    assert.equal(await evaluate("pg.shadowRoot.querySelectorAll('.rank').length"),0);
    await resize(1100);
    await evaluate(`document.documentElement.style.removeProperty('--ag-host-bg');document.documentElement.classList.add('light-theme');document.documentElement.setAttribute('data-theme','light');
      document.querySelector('#host-close-settings-btn').click();
      __AGContextMeter.openPersonalProfileHome({subtab:'plan'});`);
    await waitForPageReady(cdp, `document.querySelector('[data-om-ph-subtab="usage-billing"]')`);
    await evaluate(`document.querySelector('[data-om-ph-subtab="usage-billing"]').click()`);
    await waitForPageReady(cdp, `document.querySelector('.ag-ph-billing')?.shadowRoot?.querySelector('.limit')`);
    await new Promise(r=>setTimeout(r,350));
    await evaluate(`window.pg=document.querySelector('.ag-ph-billing')`);
    assert.ok(await evaluate('pg.clientWidth > 0 && q(".ub").innerText.includes("上次重置")'));
    await capture(3);
    assert.equal(await evaluate("getComputedStyle(q('.ub')).backgroundColor"), 'rgb(255, 255, 255)');
    await evaluate("press('plan')");
    await waitForPageReady(cdp, "document.querySelector('#ag-profile-home-page').dataset.omProfileSubtab === 'plan'");
    const status = await evaluate(`(() => {
      const api = __AGContextMeter, time = Date.now();
      api.closePersonalProfileHome();
      api.setPlanStatusForTest({tierName:'Team Standard',tierSpecKey:'team_standard'});
      api.setComposerQuotaSummaryEnabledForTest(true);
      api.setTokenHistoryForTest({accountScopeKey:'alice@example.com',recentModelUsage:[
        {ts:time-30000,poolKey:'shared_gemini_main',inputTokens:12000,totalTokens:12000}
      ]});
      api.setQuotaSnapshotForTest({accountScopeKey:'alice@example.com',snapshot:{
        planTierName:'Team Standard',syncState:'fresh', fetchedAtMs:time,
        currentModel:{poolKey:'shared_gemini_main'},pools:[{
          poolKey:'shared_gemini_main',remainingFraction:.01,
          buckets:[{windowKey:'weekly',windowShort:'7d',remainingFraction:.01}]
        }]
      }});
      return api.getComposerQuotaSummaryStateForTest(time);
    })()`);
    assert.equal(status.win7dHidden, true, JSON.stringify(status));
    assert.match(status.singleText, /7D .*12.*\$/, JSON.stringify(status));
    assert.doesNotMatch(status.singleText,/1%/);
    const compact = await evaluate(`(() => {
      const mod=window.__AGCompactRightPane;
      document.body.insertAdjacentHTML('beforeend','<div data-testid="overview-panel"><div class="flex flex-col overflow-y-auto divide-y divide-border"><div>Tasks</div></div></div>');
      let clicks=0;
      const ctrl=mod.createCompactRightPaneController({document,translate:k=>__AG_T_FOR_LANG__('zh-CN',k),onExportSession:()=>clicks++});
      ctrl.render(mod.buildCompactContextModel({lang:'zh-CN',rpDetail:{sessionId:'chat',usedTokens:30,usedSource:'reported',limitTokens:500}}),
        mod.buildCompactQuotaModel({lang:'zh-CN'}));
      const chip = document.querySelector('[data-testid=ag-compact-source-chip]');
      const btn=chip.parentElement.querySelector('.ag-cp-export');
      btn.click();
      const result=[clicks,btn.title,!!document.querySelector('[data-testid=ag-compact-header-switch-full],[data-testid=ag-compact-switch-full]')];
      ctrl.dispose();
      return result;
    })()`);
    assert.deepEqual(compact,[1,'导出当前会话 Markdown / HTML / PDF',false]);
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill();
    server.close();
    await new Promise(r=>setTimeout(r,200));
    fs.rmSync(userDataDir,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  }
});

