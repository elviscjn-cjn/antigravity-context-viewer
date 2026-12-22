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
  assert.equal(create(deps).remember('a', limits, next, rows).events.length, 1, '已落盘的真实观测重置必须保留，且不因历史 rows 捏造 estimated 假事件');
  assert.equal(api.remember('a', limits, now, rows).events.length, 0, '未观测到重置的实例即使传入历史 rows 也不得捏造假重置事件');
  const rawTimeline = {
    '5h': {
      [limits[0].key]: {
        verifiedResets: Array.from({ length: 70 }, (_, i) => ({
          resetAtMs: now - (i + 1) * 5 * hour,
          prevPct: 20,
          nextPct: 100,
          nextResetAtMs: now - i * 5 * hour
        }))
      }
    }
  };
  const capped = api.remember('a', limits, now, rows, [], rawTimeline);
  assert.equal(capped.events.length, 60);
  assert.ok(capped.events.every(e => e.estimated === false));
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
      snapshot.fetchedAtMs = now - 90 * 60000;
      const titles = ['整理本周项目进展','检查桌面端配额刷新','渲染性能分析','更新多语言资源','对比模型响应时间','本地账本核对','生成测试报告','会话导出格式','模型切换测试','每日用量统计'];
      const aliceScope = 'acct_a11ce00000000001';
      const labels = [aliceScope,'Gemini Neon','Claude 5.5','GPT / Astra','High','Medium','XHigh','shared_gemini_main','shared_3p_pool', ...titles, 'chat','subagent','memory','suggest','terminal','browser'];
      const calls = [];
      for (let d = 0; d < 30; d++) for (let j = 0; j < [36,55,82,43,64,27,49][d%7]; j++) {
        const m = j % 3, n = 1 + (j * 7 + d) % 11;
        const featIdx = 19 + (j + d) % 6;
        const tools = [(j + d) % 4, (j % 3 === 0) ? 2 : 0, (j % 5 === 0) ? 1 : 0, (j % 7 === 0) ? 1 : 0];
        const tps = m === 0 ? 148 : 84;
        calls.push([now - d*86400000 - j*72000,0,9+(j*d+j)%10,1+m,4+m,m?8:7,
          j%19===0 ? 2 : (j+d)%5<3 ? 0 : 1,n*6100,n*3800,n*1100,.04*n*(1+m),0,1+m,tools,tps,featIdx]);
      }
      const HOUR = 3600000, DAY = 24 * HOUR;
      const fiveEnd = snapshot.pools[0].buckets[0].resetAtMs;
      const fiveStart = fiveEnd - 5 * HOUR;
      const weekEnd = snapshot.pools[0].buckets[1].resetAtMs;
      const weekStart = weekEnd - 7 * DAY;
      const realQuotaLedger = {
        ok: true,
        accountScopeKey: aliceScope,
        windowKey: 'weekly',
        pools: ['shared_gemini_main'],
        byPool: { shared_gemini_main: { dailyMap: {}, recentSnapshots: [] } },
        rawTimelineByWindow: {
          '5h': {
            shared_gemini_main: {
              firstObservedAtMs: fiveStart - 15 * HOUR,
              lastObservedAtMs: snapshot.fetchedAtMs,
              snapshots: [
                { ts: fiveStart - 15 * HOUR, pct: 95, resetAtMs: fiveStart - 10 * HOUR },
                { ts: fiveStart - 12 * HOUR, pct: 68, resetAtMs: fiveStart - 10 * HOUR },
                { ts: fiveStart - 10 * HOUR + 60000, pct: 100, resetAtMs: fiveStart - 5 * HOUR },
                { ts: fiveStart - 7 * HOUR, pct: 74, resetAtMs: fiveStart - 5 * HOUR },
                { ts: fiveStart - 5 * HOUR + 60000, pct: 100, resetAtMs: fiveStart },
                { ts: fiveStart - 2 * HOUR, pct: 61, resetAtMs: fiveStart },
                { ts: snapshot.fetchedAtMs, pct: 88, resetAtMs: fiveEnd }
              ],
              verifiedResets: [
                { resetAtMs: fiveStart - 10 * HOUR, prevPct: 68, nextPct: 100, nextResetAtMs: fiveStart - 5 * HOUR },
                { resetAtMs: fiveStart - 5 * HOUR, prevPct: 74, nextPct: 100, nextResetAtMs: fiveStart },
                { resetAtMs: fiveStart, prevPct: 61, nextPct: 88, nextResetAtMs: fiveEnd }
              ]
            }
          },
          weekly: {
            shared_gemini_main: {
              firstObservedAtMs: weekStart - 21 * DAY,
              lastObservedAtMs: snapshot.fetchedAtMs,
              snapshots: [
                { ts: weekStart - 21 * DAY, pct: 96, resetAtMs: weekStart - 14 * DAY },
                { ts: weekStart - 16 * DAY, pct: 52, resetAtMs: weekStart - 14 * DAY },
                { ts: weekStart - 14 * DAY + 60000, pct: 100, resetAtMs: weekStart - 7 * DAY },
                { ts: weekStart - 9 * DAY, pct: 48, resetAtMs: weekStart - 7 * DAY },
                { ts: weekStart - 7 * DAY + 60000, pct: 100, resetAtMs: weekStart },
                { ts: weekStart - 2 * DAY, pct: 44, resetAtMs: weekStart },
                { ts: snapshot.fetchedAtMs, pct: 98, resetAtMs: weekEnd }
              ],
              verifiedResets: [
                { resetAtMs: weekStart - 14 * DAY, prevPct: 52, nextPct: 100, nextResetAtMs: weekStart - 7 * DAY },
                { resetAtMs: weekStart - 7 * DAY, prevPct: 48, nextPct: 100, nextResetAtMs: weekStart },
                { resetAtMs: weekStart, prevPct: 44, nextPct: 98, nextResetAtMs: weekEnd }
              ]
            }
          }
        }
      };
      const payload = { usageBilling:{labels,calls}, summary:{grandTotalTokens:1000000}, accountScopeKey:aliceScope,
        quotaLedger: realQuotaLedger,
        planStatus:{status:'identified',tierName:'Google AI Ultra (20x)',tierKey:'ultra',actualPricePaid:249.99,actualPricePaidUSD:249.99,currency:'USD',email:'alice@example.com'},
        crossSessionInsights:{sessionArchives:titles.map(title=>({title,cascadeId:title}))} };
      window.__ubRefreshCount = 0;
      const origAccountsAction = contextMeterAPI.accountsAction?.bind(contextMeterAPI);
      const mockOverview = {
        ok: true,
        activeAccountEmail: 'alice@example.com',
        accounts: [
          { email: 'alice@example.com', isActive: true, accountScopeKey: aliceScope, hasRefreshToken: true, quotaSnapshot: snapshot, lastQuotaUpdatedAtMs: snapshot.fetchedAtMs },
          { email: 'bob@example.com', isActive: false, accountScopeKey: 'bob@example.com' }
        ]
      };
      contextMeterAPI.getAccountsOverview = async () => mockOverview;
      contextMeterAPI.getQuotaLedger = async () => realQuotaLedger;
      contextMeterAPI.accountsAction = async (...args) => {
        if (args[0] === 'refresh_quota' || args[0]?.action === 'refresh_quota') {
          window.__ubRefreshCount += 1;
          await new Promise(r => setTimeout(r, 80));
          return { ok: true, overview: mockOverview };
        }
        return origAccountsAction ? origAccountsAction(...args) : { ok: true };
      };
      contextMeterAPI.getTokenHistory = async () => ({ok:true,data:payload});
      contextMeterAPI.getQuota = async () => {
        window.__ubRefreshCount += 1;
        await new Promise(r => setTimeout(r, 80));
        return {ok:true,data:{snapshot}};
      };
      api.setTokenHistoryForTest(payload);
      api.setPlanStatusForTest(payload.planStatus);
      api.setQuotaSnapshotForTest({snapshot,accountScopeKey:aliceScope});
      window.pg = document.getElementById('ag-cm-host-usage-billing-page');
      document.getElementById('ag-cm-host-settings-usage-billing-nav').click();
      window.pg = document.getElementById('ag-cm-host-usage-billing-page');
      window.q = selector => pg.shadowRoot.querySelector(selector);
      window.qa = selector => Array.from(pg.shadowRoot.querySelectorAll(selector));
      window.press = action => q('[data-action="'+action+'"]').click();
      window.pick = (key,value) => {
        const tg = q('[data-dd-toggle="'+key+'"]');
        tg.click();
        const opt = q('[data-dd-pick="'+key+'"][data-value="'+value+'"]');
        opt.click();
      };
      window.fixtureTime = now;
    })()`);
    await waitForPageReady(cdp, 'pg && pg.clientWidth && q(".limit")');
    await new Promise(r => setTimeout(r, 350));

    // 1. 0 原生 <select> + 分段药丸滑块对齐校验
    const chromeAudit = await evaluate(`(() => {
      const nativeSelects = qa('select').length;
      const segs = qa('.seg').map(el => {
        const thumb = el.querySelector('.ub-seg-thumb');
        const on = el.querySelector('button[aria-pressed="true"]');
        return {
          seg: el.dataset.seg,
          hasThumb: Boolean(thumb),
          thumbW: thumb ? Number(thumb.dataset.w) : 0,
          onW: on ? on.offsetWidth : 0
        };
      });
      return { nativeSelects, segs };
    })()`);
    assert.equal(chromeAudit.nativeSelects, 0, '页面严禁存在原生 <select>');
    assert.ok(chromeAudit.segs.length >= 3 && chromeAudit.segs.every(x => x.hasThumb && x.thumbW > 0 && x.thumbW === x.onW),
      '概览页所有分段切换必须带平滑滑动药丸底块并精准对齐激活项: ' + JSON.stringify(chromeAudit.segs));

    const overview = await evaluate('q(".ub").innerText');
    assert.match(overview,/Google AI Ultra/);
    assert.match(overview,/88%/);
    assert.match(overview,/98%/);
    assert.match(overview,/上次重置/);
    const times = await evaluate(`[-3,297,-1260,8820].map(n=>new Date(fixtureTime+n*60000).toTimeString().slice(0,5))`);
    for (const value of times) assert.ok(overview.includes(value), overview);
    assert.match(overview,/4\s*小时\s*57\s*分钟/);
    await capture(1);

    // 2. 近期套餐用量：重置虚线 + 45° 斜纹区 + 悬停单柱原地更新百分比与时间
    const bhAudit = await evaluate(`(() => {
      const c = q('.bh-canvas');
      const rect = c.getBoundingClientRect();
      const idx = c.pg.bars.findIndex((b, i) => i >= 12 && b.pct != null && b.h > 0);
      const b = c.pg.bars[idx];
      const idleV = q('.bh-v').textContent.trim();
      const idleC = q('.bh-c').textContent.trim();
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + (b.x + b.w / 2) * rect.width / c.width, clientY: rect.top + 40, bubbles: true }));
      const hoverV = q('.bh-v').textContent.trim();
      const hoverC = q('.bh-c').textContent.trim();
      const hoverIdx = c.pg.hover;
      c.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
      const backV = q('.bh-v').textContent.trim();
      return {
        bars: c.pg.bars.length,
        resets: c.pg.resets.length,
        hasHatch: Boolean(c.pg.hatch && c.pg.hatch.w > 0),
        idleV, idleC, hoverV, hoverC, hoverIdx, backV
      };
    })()`);
    assert.equal(bhAudit.bars, 64, '近期套餐用量应渲染 64 根细柱');
    assert.ok(bhAudit.resets >= 1, '近期套餐用量应绘制重置虚线');
    assert.equal(bhAudit.hasHatch, true, '近期套餐用量应绘制右侧 45° 斜纹区');
    assert.ok(bhAudit.hoverIdx >= 0 && /\d+\.\d%/.test(bhAudit.hoverV), '悬停单柱应原地更新左上角精确小数百分比: ' + JSON.stringify(bhAudit));
    assert.notEqual(bhAudit.hoverC, bhAudit.idleC, '悬停单柱应原地更新月份日期时刻');
    assert.equal(bhAudit.backV, bhAudit.idleV, '移出画布应恢复默认剩余百分比');

    // 3. 右上角刷新键与全插件刷新键委托 360° 整圈旋转动画校验
    const refreshAudit = await evaluate(`(async () => {
      const btn = q('[data-action="refresh"]');
      const svg = btn.querySelector('svg');
      btn.click();
      await new Promise(r => setTimeout(r, 40));
      const spinningClass = btn.classList.contains('is-spin-once');
      const animCount = svg.getAnimations ? svg.getAnimations().length : 0;
      const extBtn = document.createElement('button');
      extBtn.setAttribute('data-ag-refresh-spin', 'true');
      extBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1-3"/></svg>';
      document.body.appendChild(extBtn);
      extBtn.click();
      await new Promise(r => setTimeout(r, 30));
      const delegateSpinning = extBtn.classList.contains('is-spin-once') && extBtn.querySelector('svg').getAnimations().length >= 1;
      extBtn.remove();
      await new Promise(r => setTimeout(r, 700));
      return { spinningClass, animCount, delegateSpinning, refreshCount: window.__ubRefreshCount };
    })()`);
    assert.equal(refreshAudit.spinningClass, true, '点击刷新按钮应立即进入 is-spin-once 旋转状态');
    assert.ok(refreshAudit.animCount >= 1, '刷新图标 SVG 应启动 WAAPI 360° 旋转动画');
    assert.equal(refreshAudit.delegateSpinning, true, '全插件刷新委托应为任意刷新键启动 360° 旋转动画');
    assert.ok(refreshAudit.refreshCount >= 1, '刷新按钮应真实触发数据刷新');

    for (const k of ['low','full']) {
      await evaluate(`q('[data-pref="${k}"]').click()`);
      await waitForPageReady(cdp, `__testSavedPayloads.some(v=>v.uiPreferences?.usageBilling_${k})`);
    }
    await evaluate("press('schedule:past');press('allHistory');press('period:week')");
    assert.ok(await evaluate('q(".ub").innerText.includes("收起")'));
    await resize(870);
    await evaluate('pg.scrollTop = q(".bh").parentElement.getBoundingClientRect().top - pg.getBoundingClientRect().top + pg.scrollTop - 26');
    await capture(4);

    // 4. 切换到分析页：0 原生 <select> + 用量历史悬停原地改日期与图例百分比 + 聊天排行默认 4 条与展开跳转 + 双栏套餐用量历史 + 工具/消息折线图
    await resize(1320);
    await evaluate("press('tab:analytics');pg.scrollTop=0");
    assert.equal(await evaluate("qa('select').length"), 0, '分析页也严禁存在原生 <select>');
    assert.equal(await evaluate("q('[data-action=forward]').disabled"),true);
    assert.equal(await evaluate("qa('.chat-row').length"), 4, '聊天用量排行默认只显示 4 条');
    await capture(2);

    // 悬停用量历史单柱：原地替换左上角日期范围并更新 3 列图例百分比
    const usageHoverAudit = await evaluate(`(() => {
      const c = q('.st-canvas');
      const rect = c.getBoundingClientRect();
      const labelEl = q('#ub-usage-date-label');
      const rangeText = labelEl.textContent.trim();
      const beforePcts = qa('.lg-pct').map(el => el.textContent.trim());
      const b = c.pg.bars[2];
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + (b.x + b.w / 2) * rect.width / c.width, clientY: rect.top + 40, bubbles: true }));
      const hoverDate = labelEl.textContent.trim();
      const hoverPcts = qa('.lg-pct').map(el => el.textContent.trim());
      c.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
      const backRange = labelEl.textContent.trim();
      return { rangeText, hoverDate, backRange, beforePcts, hoverPcts };
    })()`);
    assert.notEqual(usageHoverAudit.hoverDate, usageHoverAudit.rangeText, '悬停单柱应原地把日期范围改为该柱月份日期');
    assert.equal(usageHoverAudit.backRange, usageHoverAudit.rangeText, '移出画布应恢复原日期范围');

    await evaluate("press('prev');press('forward');press('span:30')");
    for (const group of ['model','effort','source','trigger','feature']) {
      await evaluate(`pick('group','${group}')`);
      assert.equal(await evaluate('q(".st-canvas").pg.bars.length'),30);
      assert.ok(await evaluate('q(".legend").children.length >= 3'));
    }
    await evaluate("pick('metric','requests');pick('metric','cost');pick('metric','tokens');press('span:7');press('legend:0')");
    await new Promise(r => setTimeout(r, 320));
    assert.equal(await evaluate("q('.legend button').ariaPressed"),'false');
    await evaluate("q('.legend button').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    assert.equal(await evaluate("qa('.legend [aria-pressed=true]').length"),1);
    await evaluate("q('.legend button').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    assert.ok(await evaluate("qa('.legend [aria-pressed=true]').length >= 3"));

    for (const [bg,fg] of [['#2e3440','#eceff4'],['#ffffff','#222222'],['#181818','#ececef']]) {
      for (const width of [340,520,760,1060]) {
        await evaluate(`document.documentElement.style.setProperty('--ag-host-bg','${bg}');document.querySelector('#host-settings-dialog').style.background='${bg}';pg.style.setProperty('--ag-host-bg','${bg}');pg.style.setProperty('--ag-host-fg','${fg}');
          pg.style.maxWidth='${width}px';pg.style.width='${width}px';pg.style.flex='none';`);
        await resize(1040, 1460);
        const metrics = await evaluate(`(() => {
          const c=q('.st-canvas'), rect=c.getBoundingClientRect(), b=c.pg.bars[3];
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

    // 5. 聊天用量排行：显示更多 -> 10 条 + 点击展开模型/强度/速度 + 套餐用量历史双栏与独立分类下拉 + 工具活动与消息折线图
    await evaluate(`pg.style.removeProperty('max-width');pg.style.removeProperty('width');pg.style.removeProperty('flex');`);
    await evaluate("press('moreChats')");
    assert.equal(await evaluate("qa('.chat-row').length"), 10, '点击显示更多后应展示全部 10 条会话');
    const chatExpandAudit = await evaluate(`(() => {
      const firstRow = q('.chat-row');
      firstRow.click();
      const detail = firstRow.nextElementSibling;
      return {
        expanded: firstRow.getAttribute('aria-expanded'),
        detailVisible: !detail.hidden,
        detailText: detail.innerText,
        hasOpenChat: Boolean(detail.querySelector('.open-chat'))
      };
    })()`);
    assert.equal(chatExpandAudit.expanded, 'true');
    assert.equal(chatExpandAudit.detailVisible, true);
    assert.match(chatExpandAudit.detailText, /模型/);
    assert.match(chatExpandAudit.detailText, /强度/);
    assert.match(chatExpandAudit.detailText, /速度/);
    assert.equal(chatExpandAudit.hasOpenChat, true);

    const lhAndLinesAudit = await evaluate(`(() => {
      const fiveRows = q('[data-col="five"]').querySelectorAll('.cy-row').length;
      const weekRows = q('[data-col="week"]').querySelectorAll('.cy-row').length;
      const firstFive = q('[data-col="five"] .cy-row');
      const initOpen = firstFive.getAttribute('aria-expanded');
      firstFive.click();
      const afterToggle = firstFive.getAttribute('aria-expanded');
      pick('limitGroup', 'model');
      const limitGroupLabel = q('[data-dd-toggle="limitGroup"] .dd-text').textContent.trim();

      // 工具活动与消息折线图交互
      const toolCanvas = q('[data-lc-canvas="tools"]');
      const tr = toolCanvas.getBoundingClientRect();
      toolCanvas.dispatchEvent(new PointerEvent('pointermove', { clientX: tr.left + tr.width * 0.6, clientY: tr.top + 40, bubbles: true }));
      const toolTipVisible = !toolCanvas.parentElement.querySelector('.tip').hidden;
      press('msgSpan:30');
      press('msgGroup:surface');
      const msgCanvas = q('[data-lc-canvas="messages"]');
      const mr = msgCanvas.getBoundingClientRect();
      msgCanvas.dispatchEvent(new PointerEvent('pointermove', { clientX: mr.left + mr.width * 0.5, clientY: mr.top + 40, bubbles: true }));
      const msgTipVisible = !msgCanvas.parentElement.querySelector('.tip').hidden;
      const msgChips = q('[data-lc="messages"]').querySelectorAll('.chip').length;
      return { fiveRows, weekRows, initOpen, afterToggle, limitGroupLabel, toolTipVisible, msgTipVisible, msgChips };
    })()`);
    assert.ok(lhAndLinesAudit.fiveRows >= 1 && lhAndLinesAudit.fiveRows <= 4, '5H 套餐用量历史默认最多显示 4 条');
    assert.ok(lhAndLinesAudit.weekRows >= 1 && lhAndLinesAudit.weekRows <= 4, '每周套餐用量历史默认最多显示 4 条');
    assert.equal(lhAndLinesAudit.initOpen, 'true', '套餐用量历史首项默认展开');
    assert.equal(lhAndLinesAudit.afterToggle, 'false', '点击可收起手风琴项');
    assert.equal(lhAndLinesAudit.limitGroupLabel, '按模型', '套餐用量历史右侧独立分类下拉应可切换');
    assert.equal(lhAndLinesAudit.toolTipVisible, true, '工具活动折线图悬停应弹出读数卡');
    assert.equal(lhAndLinesAudit.msgTipVisible, true, '消息折线图悬停应弹出读数卡');
    assert.ok(lhAndLinesAudit.msgChips >= 2, '消息折线图按使用端切换后应显示系列图例胶囊');

    // 点击「打开聊天 ↗」真实触发宿主跳转回调（点击匹配的侧栏 [data-session-id]）
    const openChatAudit = await evaluate(`(() => {
      const firstRow = q('.chat-row');
      if (firstRow.getAttribute('aria-expanded') !== 'true') firstRow.click();
      const btn = firstRow.nextElementSibling.querySelector('.open-chat');
      const sid = btn.dataset.action.slice('openChat:'.length);
      window.__ubOpenedSid = null;
      const fakeNav = document.createElement('button');
      fakeNav.setAttribute('data-session-id', sid);
      fakeNav.onclick = () => { window.__ubOpenedSid = sid; };
      document.body.appendChild(fakeNav);
      btn.click();
      fakeNav.remove();
      return { sid, openedSid: window.__ubOpenedSid };
    })()`);
    assert.equal(openChatAudit.openedSid, openChatAudit.sid, '点击「打开聊天 ↗」必须真实触发跳转回调');

    // 重新打开设置页测切换空账号
    await evaluate(`document.getElementById('ag-cm-host-settings-usage-billing-nav').click();`);
    await waitForPageReady(cdp, 'q(".ub")');
    await evaluate(`press('tab:analytics');pick('account','bob@example.com')`);
    assert.equal(await evaluate("qa('.chat-row').length"), 0);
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
    try { if (cdp) cdp.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    try { server.close(); } catch { }
    await new Promise(r => setTimeout(r, 300));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); } catch { }
  }
});

