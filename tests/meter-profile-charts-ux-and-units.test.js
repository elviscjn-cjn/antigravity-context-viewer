'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { findBrowserExecutable, CdpClient } = require('./host-settings-browser-fixture');

const ROOT = path.join(__dirname, '..');
const CHART_PALETTE_SRC_PATH = path.join(ROOT, 'src/renderer/chart-palette.js');
const HEATMAP_SRC_PATH = path.join(ROOT, 'src/renderer/heatmap.js');
const QUOTA_ACTIVITY_SRC_PATH = path.join(ROOT, 'src/renderer/quota-activity.js');
const UI_FEEDBACK_SRC_PATH = path.join(ROOT, 'src/renderer/ui-feedback.js');
const USAGE_BILLING_SRC_PATH = path.join(ROOT, 'src/renderer/usage-billing-center.js');

const TODAY = '2026-12-22';
const FIRST_USE = '2026-11-25';
const MAIN_POOL = 'shared_gemini_main';

const MOCK_I18N = {
  'zh-CN': {
    'quotaActivity.tokens': 'Token 总量',
    'quotaActivity.quota': '周额度 %',
    'quotaActivity.main': 'Gemini 主池',
    'quotaActivity.third': '3P 池',
    'quotaActivity.compare': '同日对比',
    'quotaActivity.trend': '跨日趋势',
    'quotaActivity.today': '今日',
    'quotaActivity.yesterday': '昨日',
    'quotaActivity.mean7': '近 7 日均值',
    'quotaActivity.addDate': '添加日期',
    'quotaActivity.night': '凌晨',
    'quotaActivity.morning': '早上',
    'quotaActivity.afternoon': '下午',
    'quotaActivity.evening': '晚上',
    'quotaActivity.total': '合计',
    'quotaActivity.estimated': '估算',
    'quotaActivity.reset': '跨重置',
    'quotaActivity.unobserved': '未观测',
    'quotaActivity.missing': '暂无记录',
    'quotaActivity.calToday': '今天',
    'quotaActivity.calClear': '清除',
    'quotaActivity.capacity': '整周等效 Token（非官方估算）',
    'quotaActivity.capacityCaveat': '非官方估算。',
    'quotaActivity.sample': '{count} 段 · {pp}% · {tokens} Token',
    'composer.daily.rowTokens': 'Token'
  },
  en: {
    'quotaActivity.tokens': 'Token Total',
    'quotaActivity.quota': 'Weekly Quota %',
    'quotaActivity.main': 'Gemini Main',
    'quotaActivity.third': '3P Pool',
    'quotaActivity.compare': 'Same-Day Compare',
    'quotaActivity.trend': 'Daily Trend',
    'quotaActivity.today': 'Today',
    'quotaActivity.yesterday': 'Yesterday',
    'quotaActivity.mean7': '7-Day Avg',
    'quotaActivity.addDate': 'Add Date',
    'quotaActivity.night': 'Night',
    'quotaActivity.morning': 'Morning',
    'quotaActivity.afternoon': 'Afternoon',
    'quotaActivity.evening': 'Evening',
    'quotaActivity.total': 'Total',
    'quotaActivity.estimated': 'Est.',
    'quotaActivity.reset': 'Cross-reset',
    'quotaActivity.unobserved': 'Unobserved',
    'quotaActivity.missing': 'No records',
    'quotaActivity.calToday': 'Today',
    'quotaActivity.calClear': 'Clear',
    'quotaActivity.capacity': 'Tokens per full weekly quota (unofficial estimate)',
    'quotaActivity.capacityCaveat': 'Unofficial estimate.',
    'quotaActivity.sample': '{count} samples · {pp}% · {tokens} Token',
    'composer.daily.rowTokens': 'Token'
  }
};

function buildProfileFixture() {
  const dailyMap = {};
  const quotaDailyMap = {};
  const tokenSlots = {};
  const days = [
    '2026-11-25', '2026-12-16', '2026-12-17', '2026-12-18',
    '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'
  ];
  for (const dk of days) {
    dailyMap[dk] = {
      input: 45_000_000,
      cacheRead: 250_000_000,
      output: 12_000_000,
      total: 307_000_000,
      costUSD: 42.5
    };
  }
  tokenSlots['2026-12-19'] = [999_999, 1_925_371, 207_567_721, 411_733_531];
  tokenSlots['2026-12-20'] = [28_000_000, 110_000_000, 210_000_000, 90_451_444];
  tokenSlots['2026-12-21'] = [180_000_000, 112_000_000, 205_000_000, 90_451_444];
  tokenSlots['2026-12-22'] = [27_500_000, 111_200_000, 0, 0];

  quotaDailyMap['2026-12-20'] = {
    totalPp: 8.751234,
    estimated: false,
    resetCrossed: false,
    subagentTokenSharePct: 12.3456,
    slots: [
      { slotIdx: 0, samples: 2, pp: 2.123456 },
      { slotIdx: 1, samples: 2, pp: 3.123456 },
      { slotIdx: 2, samples: 2, pp: 2.004322 },
      { slotIdx: 3, samples: 2, pp: 1.5 }
    ]
  };
  quotaDailyMap['2026-12-21'] = {
    totalPp: 185.974567,
    estimated: true,
    resetCrossed: true,
    subagentTokenSharePct: 51.7512,
    slots: [
      { slotIdx: 0, samples: 2, pp: 4.803974 },
      { slotIdx: 1, samples: 2, pp: 2.52003 },
      { slotIdx: 2, samples: 2, pp: 131.418835 },
      { slotIdx: 3, samples: 2, pp: 47.231728 }
    ]
  };
  quotaDailyMap['2026-12-22'] = {
    totalPp: 4.800664,
    estimated: false,
    resetCrossed: false,
    slots: [
      { slotIdx: 0, samples: 2, pp: 2.400332 },
      { slotIdx: 1, samples: 2, pp: 2.400332 }
    ]
  };

  return {
    dailyMap,
    todayStr: TODAY,
    earliestDate: FIRST_USE,
    quotaLedger: {
      pools: [MAIN_POOL],
      tokenSlots,
      tokenStartDayYmd: '2026-11-25',
      tokenEndDayYmd: TODAY,
      byPool: {
        [MAIN_POOL]: {
          dailyMap: quotaDailyMap,
          weeklyCapacity: {
            approxTotalTokens: 4_169_970_000,
            matchedTokens: 328_220_000,
            matchedPp: 10.491722,
            pricedPp: 10.491722,
            intervals: 93,
            tokensPerPp: 41_699_700,
            startDayYmd: '2026-12-01',
            endDayYmd: TODAY,
            priceDate: TODAY
          }
        }
      }
    }
  };
}

test('1. 账单中心 usage-billing-center 大额 Token 紧凑 M 单位契约检查', () => {
  const ubSrc = fs.readFileSync(USAGE_BILLING_SRC_PATH, 'utf8');
  assert.match(ubSrc, /const compactTokens = n =>/, 'usage-billing-center.js 应提供 compactTokens 格式化助手');
  assert.match(ubSrc, /compactTokens\(a\.tokens\)\s*\+\s*' Token/, 'Token 指标行应走 compactTokens 紧凑单位');
  assert.match(ubSrc, /title="\$\{esc\(amount\(a\.tokens\)\)\} Token"/, '原精确整数应保存在 title 中以便按需核对');
});

test('1b. 极值与进位边界回归：999,999->1M、0.0034% 不抹零、1e-7% 无科学计数法', () => {
  const vm = require('node:vm');
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  const ubSrc = fs.readFileSync(USAGE_BILLING_SRC_PATH, 'utf8');
  const mPct = qaSrc.match(/const pct = n => \{[\s\S]*?\n  \};/);
  const mCompactPct = qaSrc.match(/const compactPct = n => \{[\s\S]*?\n  \};/);
  const mCompactToken = qaSrc.match(/const compactToken = n => \{[\s\S]*?\n  \};/);
  const mUbCompact = ubSrc.match(/const compactTokens = n => \{[\s\S]*?\n  \};/);
  assert.ok(mPct && mCompactPct && mCompactToken && mUbCompact, 'formatters must exist');
  const fmt = vm.runInNewContext(`(() => {
    const st = { lang: 'en' };
    const isolate = s => s;
    const amount = n => Number(n).toLocaleString('en', { maximumFractionDigits: 2 });
    ${mPct[0]}
    ${mCompactPct[0]}
    ${mCompactToken[0]}
    ${mUbCompact[0]}
    return { pct, compactPct, compactToken, compactTokens };
  })()`);
  assert.equal(fmt.pct(0), '0%');
  assert.equal(fmt.pct(-1e-11), '0%');
  assert.equal(fmt.pct(1e-7), '<0.01%', '极微非零值不得输出科学计数法 1e-7%');
  assert.equal(fmt.pct(-1e-7), '>-0.01%', '极微负值不得误显为 -0.01%');
  assert.equal(fmt.pct(0.0034), '0.0034%');
  assert.equal(fmt.compactPct(0.0034), '0.0034%', 'compactPct 不得把非零 0.0034% 误抹成 0%');
  assert.equal(fmt.compactPct(1e-7), '<0.01%');
  assert.match(qaSrc, /barePct\.startsWith\('<'\)/, 'formatAnnotated 应输出 <+0.01% 而非 +<0.01%');
  assert.match(qaSrc, /formatSignedDelta:\s*signedPct/, 'formatSignedDelta 应复用 signedPct 以保证 RTL 隔离与 <+0.01% 一致');
  assert.match(qaSrc, /rootNode\.activeElement/, 'onStageLeave 应支持 Shadow DOM activeElement 检测');
  for (const fn of [fmt.compactToken, fmt.compactTokens]) {
    assert.equal(fn(999_949), '999.9K');
    assert.equal(fn(999_999), '1M', '999,999 必须正确进位为 1M 而非 1000K');
    assert.equal(fn(999_999_999), '1B', '999,999,999 必须正确进位为 1B 而非 1000M');
    assert.equal(fn(999_999_999_999), '1T', '999,999,999,999 必须正确进位为 1T 而非 1000B');
  }
});

test('2. 真实无头浏览器验收：经典热力图月轴对齐、窄屏左起锚定、折线纯悬停无蓝框、紧凑 M 与 2 位小数精度', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser.path) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }

  const paletteSrc = fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8');
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const hmRuntime = hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  const uiFbSrc = fs.readFileSync(UI_FEEDBACK_SRC_PATH, 'utf8');
  const ubSrc = fs.readFileSync(USAGE_BILLING_SRC_PATH, 'utf8');
  const fixtureData = buildProfileFixture();

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-ag-page-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; padding: 24px 60px; background: #1e222a; color: #ececef; font-family: "Segoe UI", sans-serif; }
  #ag-profile-home-page { max-width: 900px; margin: 0 auto; padding: 16px; border-radius: 12px; background: #282c34; }
  #mount { width: 100%; }
</style>
</head>
<body>
<div id="ag-profile-home-page"><div id="mount"></div><div id="ub-mount"></div></div>
<script>
  const __MOCK_I18N__ = ${JSON.stringify(MOCK_I18N)};
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = l => l;
  globalThis.__AG_T_FOR_LANG__ = (lang, key, vars) => {
    let txt = (__MOCK_I18N__[lang] && __MOCK_I18N__[lang][key]) || (__MOCK_I18N__.en && __MOCK_I18N__.en[key]) || key;
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) txt = txt.replaceAll('{' + k + '}', String(v));
    }
    return txt;
  };
</script>
<script src="/ui-feedback.js"></script>
<script src="/chart-palette.js"></script>
<script src="/heatmap.js"></script>
<script src="/quota-activity.js"></script>
<script src="/usage-billing-center.js"></script>
<script>
  if (typeof installGlobalUiFeedbackStyles === 'function') installGlobalUiFeedbackStyles();
  const __DATA__ = ${JSON.stringify(fixtureData)};
  window.__mountProfile = (widthPx) => {
    const host = document.getElementById('ag-profile-home-page');
    host.style.maxWidth = widthPx ? (widthPx + 'px') : '900px';
    if (window.__ctrl) { try { window.__ctrl.destroy(); } catch {} }
    window.__ctrl = window.renderProfileHeatmapInto(document.getElementById('mount'), __DATA__, {
      lang: 'zh-CN',
      todayStr: ${JSON.stringify(TODAY)},
      firstUseDate: ${JSON.stringify(FIRST_USE)},
      theme: 'dark'
    });
    return true;
  };
  window.__mountProfile(900);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const routes = {
      '/ui-feedback.js': uiFbSrc,
      '/chart-palette.js': paletteSrc,
      '/heatmap.js': hmRuntime,
      '/quota-activity.js': qaSrc,
      '/usage-billing-center.js': ubSrc
    };
    if (routes[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(routes[req.url]);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-profile-ux-'));
  const chrome = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--window-size=1180,860',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for DevTools wsUrl')), 10000);
      const onData = chunk => {
        const m = String(chunk || '').match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chrome.stderr.on('data', onData);
      chrome.stdout.on('data', onData);
      chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited early: ${code}`)); });
    });

    const listResp = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const targets = await listResp.json();
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    for (let i = 0; i < 40; i++) {
      if (await cdp.evaluate('Boolean(document.querySelector("[data-om-profile-heatmap]"))')) break;
      await new Promise(r => setTimeout(r, 80));
    }

    const res = await cdp.evaluate(`(async () => {
      const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
      const readClassicAxis = () => {
        const range = document.querySelector('.om-hm-range-txt')?.textContent?.trim() || '';
        const months = Array.from(document.querySelectorAll('.om-hm-month-item')).map(el => el.textContent.trim()).filter(Boolean);
        const cells = Array.from(document.querySelectorAll('[data-om-hm-cell="true"]'));
        return {
          range,
          months,
          firstDate: cells[0]?.getAttribute('data-date') || '',
          lastDate: cells[cells.length - 1]?.getAttribute('data-date') || '',
          scrollLeft: document.querySelector('[data-om-v-classic-scroll]')?.scrollLeft ?? -1,
          scrollAnchor: document.querySelector('[data-om-v-classic-scroll]')?.getAttribute('data-om-scroll-anchor') || ''
        };
      };

      // A. Token 经典热力图 vs 周额度 % 经典热力图 月份布局完全一致
      const tokenClassic = readClassicAxis();
      document.querySelector('[data-om-metric="quota"]').click();
      await waitMs(40);
      const quotaClassic = readClassicAxis();
      const quotaSummaryText = document.querySelector('[data-om-hm-sum-tokens]')?.textContent?.trim() || '';
      const quotaCapText = document.querySelector('[data-qa-capacity-total]')?.textContent?.trim() || '';

      // B. 窄窗 440px 下左起年度热力图保持 scrollLeft === 0（不把有效数据滚出视野）
      window.__mountProfile(440);
      await waitMs(60);
      document.querySelector('[data-om-metric="quota"]').click();
      await waitMs(60);
      const narrowQuotaClassic = readClassicAxis();

      // C. 恢复 900px，切到 Token -> 分时段折线（同日对比 & 跨日趋势）测试真实 pointermove 悬停追随、无点击锁死、无焦点蓝框与 M 单位
      window.__mountProfile(900);
      await waitMs(60);
      document.querySelector('[data-om-v-subview="daily_slots_line"]').click();
      await waitMs(60);

      const stage = document.querySelector('[data-qa-chart-stage="true"]');
      const stageRect = stage.getBoundingClientRect();
      const tip = document.querySelector('[data-qa-tooltip="true"]');
      const initialTipVisible = tip.classList.contains('is-visible');

      // 在 detached fragment 渲染后，stageRect.left > 0，测试真实的 pointermove 能否精确追随 4 个时段
      const moveToFrac = async (frac) => {
        const cx = stageRect.left + stageRect.width * frac;
        const cy = stageRect.top + stageRect.height * 0.5;
        stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy }));
        await waitMs(60);
        return {
          title: document.querySelector('[data-qa-tip-title="true"]')?.textContent?.trim() || '',
          visible: tip.classList.contains('is-visible'),
          readings: Array.from(document.querySelectorAll('[data-qa-reading]')).map(el => ({
            id: el.getAttribute('data-qa-reading'),
            text: el.textContent.trim(),
            title: el.title || ''
          }))
        };
      };

      const hoverLeft = await moveToFrac(0.14);
      const hoverRight = await moveToFrac(0.92);

      // 模拟真实点击中间时段（含 mousedown + click）：不聚焦 rect（无蓝框），且后续移动鼠标必须立即追随
      const hit2 = document.querySelector('[data-qa-inspect="2"]');
      hit2.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      hit2.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await waitMs(50);
      const afterClickTitle = document.querySelector('[data-qa-tip-title="true"]')?.textContent?.trim() || '';
      const activeTagAfterClick = document.activeElement?.tagName?.toLowerCase() || '';
      const hit2Outline = getComputedStyle(hit2).outlineStyle;
      const hoverAfterClick = await moveToFrac(0.14);

      // 鼠标移出 stage 自动隐藏
      stage.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      await waitMs(50);
      const visibleAfterLeave = tip.classList.contains('is-visible');

      // 键盘聚焦时鼠标移出不得误关键盘浮窗，按 Escape 后应立即收起
      const hit1 = document.querySelector('[data-qa-inspect="1"]');
      hit1.focus();
      await waitMs(40);
      stage.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      await waitMs(40);
      const kbVisibleAfterMouseLeave = tip.classList.contains('is-visible');
      hit1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await waitMs(40);
      const kbVisibleAfterEsc = tip.classList.contains('is-visible');

      // 切到跨日趋势验证 2026-12-19 的大数字全部转为紧凑 M 单位且原精确值留在 title
      document.querySelector('[data-qa-mode="trend"]').click();
      await waitMs(50);
      document.querySelector('[data-qa-inspect="3"]').dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      await waitMs(50);
      const trendTitle = document.querySelector('[data-qa-tip-title="true"]')?.textContent?.trim() || '';
      const trendReadings = Array.from(document.querySelectorAll('[data-qa-reading]')).map(el => ({
        text: el.textContent.trim(),
        title: el.title || ''
      }));
      const trendTotal = {
        text: document.querySelector('[data-qa-total]')?.textContent?.trim() || '',
        title: document.querySelector('[data-qa-total]')?.title || ''
      };

      // D. 切到周额度 % -> 累计总量 -> cum_3 / cum_4 检查周额度准确文案与轻量 hover 预览
      document.querySelector('[data-om-metric="quota"]').click();
      await waitMs(40);
      document.querySelector('[data-om-hm-range="all"]').click();
      await waitMs(40);
      document.querySelector('[data-om-v-subview="cum_3"]').click();
      await waitMs(40);
      const cum3Desc = document.querySelector('.om-v-subbar-desc')?.textContent?.trim() || '';
      document.querySelector('[data-om-v-subview="cum_4"]').click();
      await waitMs(40);
      const cum4Desc = document.querySelector('.om-v-subbar-desc')?.textContent?.trim() || '';
      const hoverBar = document.querySelector('[data-om-hm-hover-bar="true"]');
      const cum4DefaultHover = hoverBar?.textContent?.trim() || '';
      const firstPareto = document.querySelector('[data-om-v-pareto-seg="true"]');
      firstPareto?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      const cum4HoverActive = hoverBar?.textContent?.trim() || '';
      firstPareto?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      const cum4HoverRestored = hoverBar?.textContent?.trim() || '';
      firstPareto?.focus?.();
      firstPareto?.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
      const cum4FocusActive = hoverBar?.textContent?.trim() || '';
      firstPareto?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      const cum4FocusAfterLeave = hoverBar?.textContent?.trim() || '';
      firstPareto?.blur?.();
      firstPareto?.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
      const cum4BlurRestored = hoverBar?.textContent?.trim() || '';

      // E. 账单中心真实 DOM 挂载校验：大额 Token 使用紧凑 M 单位，原精确整数留在 title
      const ubHost = document.getElementById('ub-mount');
      const nowMs = new Date(2026, 11, 22, 12, 0).getTime();
      const ubApi = createUsageBillingCenter({
        locale: () => 'zh-CN',
        t: (_k, fb) => fb || _k,
        now: () => nowMs,
        storage: { getItem: () => null, setItem: () => {} },
        preferences: () => ({}),
        read: () => ({
          scope: 'acct1',
          accounts: [{ isActive: true, accountScopeKey: 'acct1' }],
          intervals: [],
          snapshot: { pools: [], fetchedAtMs: nowMs, syncState: 'fresh' },
          raw: {
            usageBilling: {
              labels: ['acct1', 'chat1', 'gemini-4-neon', 'High', 'shared_gemini_main'],
              titles: { chat1: 'Heavy Chat' },
              calls: [[nowMs - 60000, 0, 1, 2, 3, 4, 1, 90451444, 0, 0, null]]
            }
          }
        })
      });
      const ubCtrl = ubApi.mount(ubHost);
      await waitMs(30);
      const ubRoot = ubHost.shadowRoot || ubHost;
      const analyticsTabBtn = ubRoot.querySelector('[data-action="tab:analytics"]');
      if (analyticsTabBtn) analyticsTabBtn.click();
      await waitMs(40);
      const ubHtml = ubRoot.innerHTML;
      try { ubCtrl.destroy(); } catch {}

      return {
        tokenClassic,
        quotaClassic,
        quotaSummaryText,
        quotaCapText,
        narrowQuotaClassic,
        stageRectLeft: stageRect.left,
        initialTipVisible,
        hoverLeft,
        hoverRight,
        afterClickTitle,
        activeTagAfterClick,
        hit2Outline,
        hoverAfterClick,
        visibleAfterLeave,
        kbVisibleAfterMouseLeave,
        kbVisibleAfterEsc,
        trendTitle,
        trendReadings,
        trendTotal,
        cum3Desc,
        cum4Desc,
        cum4DefaultHover,
        cum4HoverActive,
        cum4HoverRestored,
        cum4FocusActive,
        cum4FocusAfterLeave,
        cum4BlurRestored,
        ubHtml
      };
    })()`);

    // 1. 经典热力图月轴与日期窗口完全一致（左起 12月 -> 1月 -> ... -> 11月）
    assert.deepEqual(res.quotaClassic.months, res.tokenClassic.months, '周额度经典热力图月份顺序必须与 Token 总量完全一致');
    assert.equal(res.quotaClassic.range, res.tokenClassic.range, '起止日期区间应一致');
    assert.equal(res.quotaClassic.firstDate, res.tokenClassic.firstDate);
    assert.equal(res.quotaClassic.lastDate, res.tokenClassic.lastDate);
    assert.equal(res.quotaClassic.months[0], '12月');

    // 2. 窄窗左起年度热力图锚定 scrollLeft === 0
    assert.equal(res.narrowQuotaClassic.scrollAnchor, 'start');
    assert.equal(res.narrowQuotaClassic.scrollLeft, 0, '窄窗左起年度热力图不得自动滚到最右侧');

    // 3. 周额度百分比最多 2 位小数，整周等效 Token 保持 M 契约
    assert.doesNotMatch(res.quotaSummaryText, /\.\d{3,}%/, '周额度汇总百分比不应出现 3 位以上小数: ' + res.quotaSummaryText);
    assert.match(res.quotaSummaryText, /199\.53%/, '周额度汇总应简洁四舍五入为 2 位小数: ' + res.quotaSummaryText);
    assert.match(res.quotaCapText, /4169\.97M Token/, 'PR #380 整周等效 Token 仍保持 M 单位契约');

    // 4. 分时段折线：初始不遮挡曲线、detached 挂载后 pointermove 坐标精准、点击不锁死、移出自动收起、零蓝框
    assert.ok(res.stageRectLeft > 20, '确保测试环境中图表存在真实左偏移，覆盖 detached rect bug');
    assert.equal(res.initialTipVisible, false, '初始渲染不应让悬浮小卡常驻遮挡曲线');
    assert.equal(res.hoverLeft.visible, true);
    assert.equal(res.hoverLeft.title, '00–06', '真实 pointermove 左端应精准追随 00–06');
    assert.equal(res.hoverRight.title, '18–24', '真实 pointermove 右端应精准追随 18–24');
    assert.equal(res.afterClickTitle, '12–18');
    assert.notEqual(res.activeTagAfterClick, 'rect', '点击热区不得把浏览器焦点留在 SVG rect 上');
    assert.equal(res.hit2Outline, 'none', '叠加全局 ui-feedback.js 样式后折线热区仍零焦点方框');
    assert.equal(res.hoverAfterClick.title, '00–06', '点击后移动鼠标必须立即追随，不得被上一次点击锁死');
    assert.equal(res.visibleAfterLeave, false, '鼠标离开图表区域后悬浮卡应自动收起');
    assert.equal(res.kbVisibleAfterMouseLeave, true, '键盘聚焦浏览时鼠标移出图表不得误关键盘悬浮卡');
    assert.equal(res.kbVisibleAfterEsc, false, '按 Escape 后键盘悬浮卡应立即收起');

    // 5. 同日对比与跨日趋势大额 Token 统一 M 单位，精确长数字放 title
    const yestRight = res.hoverRight.readings.find(r => r.id === 'yesterday');
    assert.ok(yestRight, '应包含昨日读数');
    assert.match(yestRight.text, /90\.45M$/, '90,451,444 应统一显示为 90.45M，实得: ' + yestRight.text);
    assert.match(yestRight.title, /90,451,444/, '精确整数应保留在 title 中');

    assert.equal(res.trendTitle, '2026-12-19');
    assert.ok(res.trendReadings.some(r => /1M$/.test(r.text)), '999,999 边界应正确进位为 1M 而非 1000K');
    assert.ok(res.trendReadings.some(r => /1\.93M$/.test(r.text)), '1,925,371 应显示为 1.93M');
    assert.ok(res.trendReadings.some(r => /207\.57M$/.test(r.text)), '207,567,721 应显示为 207.57M');
    assert.ok(res.trendReadings.some(r => /411\.73M$/.test(r.text)), '411,733,531 应显示为 411.73M');
    assert.match(res.trendTotal.text, /622\.23M$/, '622,226,622 合计应显示为 622.23M，实得: ' + res.trendTotal.text);
    assert.match(res.trendTotal.title, /622,226,622/, '合计精确值应保留在 title 中');

    // 6. 周额度副标题去模型/缓存字样 & cum_4 轻量 hover/focus 预览
    assert.doesNotMatch(res.cum3Desc, /模型|缓存/, '周额度 cum_3 副标题不应提及模型或缓存: ' + res.cum3Desc);
    assert.doesNotMatch(res.cum4Desc, /4\s*档/, '周额度 cum_4 副标题不应误标 4 档: ' + res.cum4Desc);
    assert.notEqual(res.cum4HoverActive, res.cum4DefaultHover, 'cum_4 悬停应即时更新底部预览栏');
    assert.doesNotMatch(res.cum4HoverActive, /\.\d{3,}%/, 'cum_4 预览栏百分比不应出现 3 位以上小数');
    assert.equal(res.cum4HoverRestored, res.cum4DefaultHover, 'cum_4 移出后应恢复默认提示');
    assert.equal(res.cum4FocusActive, res.cum4HoverActive, 'cum_4 键盘 focus 应与 hover 对等更新预览栏');
    assert.equal(res.cum4FocusAfterLeave, res.cum4FocusActive, 'cum_4 键盘聚焦状态下鼠标移出不得清空预览栏');
    assert.equal(res.cum4BlurRestored, res.cum4DefaultHover, 'cum_4 失焦后应恢复默认提示');

    // 7. 账单中心真实 DOM 大额 Token 统一 M 单位，精确值保留在 title
    assert.match(res.ubHtml, /90\.45M Token/, '账单中心大额 Token 应使用 M 单位显示');
    assert.match(res.ubHtml, /title="90,451,444 Token"/, '账单中心原精确整数应保存在 title 中');
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch { }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('3. 真实无头浏览器 RTL (ar, dir="rtl") 验收：经典热力图对齐与折线悬浮卡零裁切/完整数学隔离', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser.path) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }

  const paletteSrc = fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8');
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const hmRuntime = hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  const uiFbSrc = fs.readFileSync(UI_FEEDBACK_SRC_PATH, 'utf8');
  const arDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/renderer/locales/ar.json'), 'utf8'));
  const fixtureData = buildProfileFixture();
  // Add an identical-value slot so formatRelDelta hits the 0% branch in RTL as well,
  // plus model equivalents so capacity breakdown RTL isolation is exercised.
  fixtureData.quotaLedger.tokenSlots['2026-12-22'][0] = fixtureData.quotaLedger.tokenSlots['2026-12-21'][0];
  fixtureData.quotaLedger.byPool[MAIN_POOL].weeklyCapacity.models = [
    { modelKey: 'gemini-4-neon', equivalentTokens: 3_000_000_000 }
  ];

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl" data-ag-page-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #1e222a; color: #ececef; font-family: "Segoe UI", sans-serif; }
  body { padding: 20px 32px; box-sizing: border-box; }
  #ag-profile-home-page { max-width: 900px; margin: 0 auto; padding: 16px; border-radius: 12px; background: #282c34; box-sizing: border-box; }
  #mount { width: 100%; }
</style>
</head>
<body>
<div id="ag-profile-home-page" dir="rtl"><div id="mount"></div></div>
<script>
  const __AR_DICT__ = ${JSON.stringify(arDict)};
  const __EN_FALLBACK__ = ${JSON.stringify(MOCK_I18N.en)};
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = l => l;
  globalThis.__AG_T_FOR_LANG__ = (_lang, key, vars) => {
    let txt = __AR_DICT__[key] || __EN_FALLBACK__[key] || key;
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) txt = txt.replaceAll('{' + k + '}', String(v));
    }
    return txt;
  };
</script>
<script src="/ui-feedback.js"></script>
<script src="/chart-palette.js"></script>
<script src="/heatmap.js"></script>
<script src="/quota-activity.js"></script>
<script>
  if (typeof installGlobalUiFeedbackStyles === 'function') installGlobalUiFeedbackStyles();
  const __DATA__ = ${JSON.stringify(fixtureData)};
  window.__mountProfileRtl = (widthPx) => {
    const host = document.getElementById('ag-profile-home-page');
    host.setAttribute('dir', 'rtl');
    host.style.maxWidth = widthPx ? (widthPx + 'px') : '900px';
    if (window.__ctrl) { try { window.__ctrl.destroy(); } catch {} }
    window.__ctrl = window.renderProfileHeatmapInto(document.getElementById('mount'), __DATA__, {
      lang: 'ar',
      todayStr: ${JSON.stringify(TODAY)},
      firstUseDate: ${JSON.stringify(FIRST_USE)},
      theme: 'dark'
    });
    return true;
  };
  window.__mountProfileRtl(900);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const routes = {
      '/ui-feedback.js': uiFbSrc,
      '/chart-palette.js': paletteSrc,
      '/heatmap.js': hmRuntime,
      '/quota-activity.js': qaSrc
    };
    if (routes[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(routes[req.url]);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-profile-rtl-'));
  const chrome = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--window-size=1180,860',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for DevTools wsUrl')), 10000);
      const onData = chunk => {
        const m = String(chunk || '').match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chrome.stderr.on('data', onData);
      chrome.stdout.on('data', onData);
      chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited early: ${code}`)); });
    });

    const listResp = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const targets = await listResp.json();
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    for (let i = 0; i < 40; i++) {
      if (await cdp.evaluate('Boolean(document.querySelector("[data-om-profile-heatmap]"))')) break;
      await new Promise(r => setTimeout(r, 80));
    }

    const res = await cdp.evaluate(`(async () => {
      const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
      const readClassic = () => {
        const wrap = document.querySelector('.om-hm-wrap');
        const scroller = document.querySelector('[data-om-v-classic-scroll]');
        const cells = Array.from(document.querySelectorAll('[data-om-hm-cell="true"]'));
        return {
          wrapDir: getComputedStyle(wrap).direction,
          wrapOverflow: wrap.scrollWidth - wrap.clientWidth,
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          scrollerDir: scroller ? getComputedStyle(scroller).direction : '',
          scrollLeft: scroller ? scroller.scrollLeft : -1,
          scrollAnchor: scroller ? (scroller.getAttribute('data-om-scroll-anchor') || '') : '',
          range: document.querySelector('.om-hm-range-txt')?.textContent?.trim() || '',
          months: Array.from(document.querySelectorAll('.om-hm-month-item')).map(el => el.textContent.trim()).filter(Boolean),
          firstDate: cells[0]?.getAttribute('data-date') || '',
          lastDate: cells[cells.length - 1]?.getAttribute('data-date') || ''
        };
      };

      const sampleTooltip = () => {
        const stage = document.querySelector('[data-qa-chart-stage="true"]');
        const tip = document.querySelector('[data-qa-tooltip="true"]');
        const sr = stage.getBoundingClientRect();
        const tr = tip.getBoundingClientRect();
        return {
          visible: tip.classList.contains('is-visible'),
          dir: getComputedStyle(tip).direction,
          placement: tip.getAttribute('data-placement') || '',
          viewportW: window.innerWidth,
          stageRect: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom, width: sr.width, height: sr.height },
          tipRect: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom, width: tr.width, height: tr.height },
          title: document.querySelector('[data-qa-tip-title="true"]')?.textContent || '',
          readings: Array.from(document.querySelectorAll('[data-qa-reading]')).map(el => el.textContent || ''),
          deltas: Array.from(document.querySelectorAll('[data-qa-delta]')).map(el => el.textContent || ''),
          total: document.querySelector('[data-qa-total]')?.textContent || ''
        };
      };

      const hoverStageFracs = async (fracs) => {
        const out = [];
        for (const frac of fracs) {
          const stage = document.querySelector('[data-qa-chart-stage="true"]');
          const sr = stage.getBoundingClientRect();
          const cx = sr.left + sr.width * frac;
          const cy = sr.top + sr.height * 0.5;
          stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy }));
          await waitMs(60);
          out.push(sampleTooltip());
        }
        return out;
      };

      // 1. Wide 900px RTL classic heatmap (Token vs Quota)
      const tokenClassicWide = readClassic();
      document.querySelector('[data-om-metric="quota"]').click();
      await waitMs(50);
      const quotaClassicWide = readClassic();
      const quotaSummaryRaw = document.querySelector('[data-om-hm-sum-tokens]')?.textContent || '';
      const quotaCapRaw = document.querySelector('[data-qa-capacity-total]')?.textContent || '';
      const capEl = document.querySelector('[data-qa-capacity]');
      if (capEl) capEl.open = true;
      const quotaEquivEl = document.querySelector('[data-qa-equiv="gemini-4-neon"]');
      const quotaEquivRaw = quotaEquivEl?.textContent || '';
      const quotaEquivTitle = quotaEquivEl?.title || '';

      // 2. Narrow 440px RTL classic heatmap (Quota)
      window.__mountProfileRtl(440);
      await waitMs(60);
      document.querySelector('[data-om-metric="quota"]').click();
      await waitMs(60);
      const quotaClassicNarrow = readClassic();

      // 3. Narrow 440px RTL line-chart (Quota compare with 4 series via added custom ISO date + trend on estimated/reset day)
      document.querySelector('[data-om-v-subview="daily_slots_line"]').click();
      await waitMs(60);
      const dateTriggerText = document.querySelector('.om-qa-date-text')?.textContent || '';
      document.querySelector('[data-qa-add-date="true"]')?.click();
      await waitMs(60);
      const compareLegendLabels = Array.from(document.querySelectorAll('[data-qa-toggle]')).map(el => el.textContent || '');
      const narrowQuotaCompare = await hoverStageFracs([0.12, 0.50, 0.92]);

      document.querySelector('[data-qa-mode="trend"]').click();
      await waitMs(60);
      const trendSpanLabels = Array.from(document.querySelectorAll('[data-qa-span]')).map(el => el.textContent || '');
      // 0.83 hits 2026-12-21 (estimated + resetCrossed badges) in 7-day trend
      const narrowQuotaTrend = await hoverStageFracs([0.10, 0.83, 0.95]);

      // 3b. Ultra-narrow 200px RTL container must not clip tooltip past stage left/right
      window.__mountProfileRtl(200);
      await waitMs(60);
      document.querySelector('[data-om-v-subview="daily_slots_line"]').click();
      await waitMs(60);
      const ultraNarrowCompare = await hoverStageFracs([0.12, 0.90]);

      // 4. Wide 900px RTL line-chart (Token compare + trend + keyboard focus)
      window.__mountProfileRtl(900);
      await waitMs(60);
      document.querySelector('[data-om-v-subview="daily_slots_line"]').click();
      await waitMs(60);
      const wideTokenCompare = await hoverStageFracs([0.12, 0.50, 0.92]);

      // Keyboard focus & ArrowRight & Escape in RTL
      const stage = document.querySelector('[data-qa-chart-stage="true"]');
      stage.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      await waitMs(40);
      const hit0 = document.querySelector('[data-qa-inspect="0"]');
      hit0.focus();
      await waitMs(50);
      const kbSample0 = sampleTooltip();
      const hit0Outline = getComputedStyle(hit0).outlineStyle;
      hit0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await waitMs(50);
      const kbSample1 = sampleTooltip();
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await waitMs(40);
      const kbVisibleAfterEsc = document.querySelector('[data-qa-tooltip="true"]').classList.contains('is-visible');

      document.querySelector('[data-qa-mode="trend"]').click();
      await waitMs(60);
      const wideTokenTrend = await hoverStageFracs([0.12, 0.56, 0.94]);

      return {
        tokenClassicWide,
        quotaClassicWide,
        quotaSummaryRaw,
        quotaCapRaw,
        quotaEquivRaw,
        quotaEquivTitle,
        dateTriggerText,
        compareLegendLabels,
        trendSpanLabels,
        quotaClassicNarrow,
        narrowQuotaCompare,
        narrowQuotaTrend,
        ultraNarrowCompare,
        wideTokenCompare,
        wideTokenTrend,
        kbSample0,
        kbSample1,
        hit0Outline,
        kbVisibleAfterEsc
      };
    })()`);

    // Helper: verify balanced LRI/PDI pairs (\u2066...\u2069) with zero nesting or dangling math operators outside isolation
    const assertBalancedIsolation = (text, label) => {
      let depth = 0;
      for (const ch of String(text || '')) {
        if (ch === '\u2066') {
          depth += 1;
          assert.equal(depth, 1, `${label}: nested LRI isolation detected in ${JSON.stringify(text)}`);
        } else if (ch === '\u2069') {
          depth -= 1;
          assert.ok(depth >= 0, `${label}: stray PDI without LRI in ${JSON.stringify(text)}`);
        }
      }
      assert.equal(depth, 0, `${label}: unclosed LRI isolation in ${JSON.stringify(text)}`);
      // Strip isolated spans; no bare %, M/K/B/T numeric tokens, ≈, +/- digits, ISO dates, or time ranges should leak outside LRI in Arabic RTL
      const outside = String(text || '').replace(/\u2066[^\u2069]*\u2069/g, '');
      assert.doesNotMatch(outside, /≈|[+-]\s*\d|\d\s*[%MKB]|<|\d{4}-\d{2}-\d{2}|\d{2}[–-]\d{2}|\b\d+D\b/,
        `${label}: unisolated math/unit/date token leaked outside \\u2066...\\u2069: outside=${JSON.stringify(outside)} full=${JSON.stringify(text)}`);
    };

    const assertTooltipNoClip = (snap, label) => {
      assert.equal(snap.visible, true, `${label}: tooltip must be visible`);
      assert.equal(snap.dir, 'rtl', `${label}: tooltip must inherit RTL direction`);
      assert.ok(snap.tipRect.width > 40 && snap.tipRect.height > 40, `${label}: tooltip must have non-zero size`);
      assert.ok(snap.tipRect.left >= snap.stageRect.left - 1,
        `${label}: tooltip clipped past stage left (${snap.tipRect.left} < ${snap.stageRect.left})`);
      assert.ok(snap.tipRect.right <= snap.stageRect.right + 1,
        `${label}: tooltip clipped past stage right (${snap.tipRect.right} > ${snap.stageRect.right})`);
      assert.ok(snap.tipRect.top >= snap.stageRect.top - 1,
        `${label}: tooltip clipped past stage top (${snap.tipRect.top} < ${snap.stageRect.top})`);
      assert.ok(snap.tipRect.bottom <= snap.stageRect.bottom + 1,
        `${label}: tooltip clipped past stage bottom (${snap.tipRect.bottom} > ${snap.stageRect.bottom})`);
      assert.ok(snap.tipRect.left >= -1 && snap.tipRect.right <= snap.viewportW + 1,
        `${label}: tooltip clipped outside viewport [0, ${snap.viewportW}], got [${snap.tipRect.left}, ${snap.tipRect.right}]`);
      assertBalancedIsolation(snap.title, `${label} title`);
      for (const r of snap.readings) assertBalancedIsolation(r, `${label} reading`);
      for (const d of snap.deltas) assertBalancedIsolation(d, `${label} delta`);
      if (snap.total) assertBalancedIsolation(snap.total, `${label} total`);
    };

    // 1. RTL classic heatmap assertions
    assert.equal(res.tokenClassicWide.wrapDir, 'rtl');
    assert.equal(res.tokenClassicWide.scrollerDir, 'ltr', 'Classic heatmap grid must stay LTR inside RTL page');
    assert.ok(res.tokenClassicWide.docOverflow <= 2, 'RTL profile page must not overflow horizontally');
    assert.ok(res.tokenClassicWide.wrapOverflow <= 2, 'RTL heatmap wrapper must not overflow horizontally');
    assert.deepEqual(res.quotaClassicWide.months, res.tokenClassicWide.months, 'RTL quota classic months must match Token classic months');
    assert.equal(res.quotaClassicWide.firstDate, res.tokenClassicWide.firstDate);
    assert.equal(res.quotaClassicWide.lastDate, res.tokenClassicWide.lastDate);
    assert.equal(res.quotaClassicNarrow.scrollAnchor, 'start');
    assert.equal(res.quotaClassicNarrow.scrollLeft, 0, 'RTL narrow classic heatmap must anchor at scrollLeft === 0');
    assert.match(res.quotaSummaryRaw, /\u2066≈ 199\.53%\u2069/, 'RTL quota summary must isolate ≈ + percentage together: ' + JSON.stringify(res.quotaSummaryRaw));
    assertBalancedIsolation(res.quotaSummaryRaw, 'RTL quota summary');
    assert.match(res.quotaCapRaw, /\u2066≈ 4169\.97M\u2069/, 'RTL capacity total must isolate ≈ + M value together: ' + JSON.stringify(res.quotaCapRaw));
    assertBalancedIsolation(res.quotaCapRaw, 'RTL capacity total');
    assert.match(res.quotaEquivRaw, /\u2066≈ 3000M\u2069/, 'RTL model equivalent must isolate ≈ + M value together: ' + JSON.stringify(res.quotaEquivRaw));
    assertBalancedIsolation(res.quotaEquivRaw, 'RTL model equivalent');
    assertBalancedIsolation(res.quotaEquivTitle, 'RTL model equivalent title');
    assertBalancedIsolation(res.dateTriggerText, 'RTL date trigger ISO date');
    for (const lbl of res.compareLegendLabels) assertBalancedIsolation(lbl, 'RTL compare legend label');
    assert.ok(res.compareLegendLabels.some(l => l === '\u20662026-12-20\u2069'),
      'Added custom compare date must be isolated in RTL legend: ' + JSON.stringify(res.compareLegendLabels));
    for (const sp of res.trendSpanLabels) assertBalancedIsolation(sp, 'RTL trend span button');

    // 2. RTL line-chart tooltips: zero clipping & intact math isolation across wide, narrow (440px, 4 series + badges) & ultra-narrow (200px) viewports
    res.narrowQuotaCompare.forEach((snap, idx) => {
      assert.equal(snap.readings.length, 4, `RTL narrow(440px) quota compare[${idx}] must render all 4 series including custom ISO date`);
      assertTooltipNoClip(snap, `RTL narrow(440px) quota compare[${idx}]`);
    });
    res.narrowQuotaTrend.forEach((snap, idx) => assertTooltipNoClip(snap, `RTL narrow(440px) quota trend[${idx}]`));
    res.ultraNarrowCompare.forEach((snap, idx) => {
      assert.equal(snap.visible, true, `RTL ultra-narrow(200px) compare[${idx}]: tooltip must be visible`);
      assert.ok(snap.tipRect.left >= snap.stageRect.left - 1 && snap.tipRect.right <= snap.stageRect.right + 1,
        `RTL ultra-narrow(200px) compare[${idx}]: tooltip must not overflow narrow stage [${snap.stageRect.left}, ${snap.stageRect.right}], got [${snap.tipRect.left}, ${snap.tipRect.right}]`);
    });
    res.wideTokenCompare.forEach((snap, idx) => assertTooltipNoClip(snap, `RTL wide(900px) token compare[${idx}]`));
    res.wideTokenTrend.forEach((snap, idx) => assertTooltipNoClip(snap, `RTL wide(900px) token trend[${idx}]`));

    // Verify compare titles & trend ISO date titles are isolated
    assert.match(res.wideTokenCompare[0].title, /\u206600–06\u2069/);
    assert.match(res.wideTokenCompare[2].title, /\u206618–24\u2069/);
    assert.match(res.wideTokenTrend[2].title, /\u20662026-12-22\u2069/);
    // Verify 0% delta branch is isolated in RTL (slot 0 had identical today & yesterday tokens)
    assert.ok(res.wideTokenCompare[0].deltas.some(d => d === '\u20660%\u2069'),
      'RTL 0% relative delta must be LRI-isolated: ' + JSON.stringify(res.wideTokenCompare[0].deltas));
    // Verify keyboard focus in RTL
    assertTooltipNoClip(res.kbSample0, 'RTL keyboard focus[0]');
    assertTooltipNoClip(res.kbSample1, 'RTL keyboard ArrowRight[1]');
    assert.equal(res.hit0Outline, 'none', 'RTL keyboard focus must keep zero blue SVG focus box');
    assert.equal(res.kbVisibleAfterEsc, false, 'RTL Escape must dismiss tooltip');
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch { }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
