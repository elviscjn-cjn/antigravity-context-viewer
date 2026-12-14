'use strict';
/**
 * Issue #269 专项回归测试：
 * 验证上下文汇总页「用量总览 -> 近 7 天用量」柱状图底部与 0 基线、左右纵坐标 0 刻度中心、
 * 顶部 100% 网格线及 50% 比例尺像素级精准对齐（包含源码 CSS 静态约束 + 真实浏览器 getBoundingClientRect 验证）。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildIssue269FixtureHtml(createAntigravityHostFixtureHtml, opts = {}) {
  const html = createAntigravityHostFixtureHtml(opts);
  const patchScript = `
  <style id="ag-issue269-test-stretch">
    /* 放大左侧 KPI 卡片与三卡行高，确保近 7 天画布高度 >= 190px，远超旧版 136px 固定高度 */
    #ag-context-insights-page .ag-ci-usage-card,
    #ag-context-insights-page .ag-ci-kpi-grid-2x3 {
      min-height: 280px !important;
    }
  </style>
  <script>
  (() => {
    const api = window.contextMeterAPI;
    if (!api || typeof api.getTokenHistory !== 'function') return;
    const origGetTokenHistory = api.getTokenHistory.bind(api);
    const pad2 = (n) => String(n).padStart(2, '0');
    const formatYmd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    api.getTokenHistory = async (...args) => {
      const data = await origGetTokenHistory(...args);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      // 7 天测试数据：依次覆盖 0 值日、20% 低值日、50% 中间值日、75% 日、25% 日、100% 峰值日、60% 今日
      const profile = [
        { offset: -6, tokens: 0, costUSD: 0 },
        { offset: -5, tokens: 40000000, costUSD: 4.0 },
        { offset: -4, tokens: 100000000, costUSD: 10.0 },
        { offset: -3, tokens: 150000000, costUSD: 15.0 },
        { offset: -2, tokens: 50000000, costUSD: 5.0 },
        { offset: -1, tokens: 200000000, costUSD: 20.0 },
        { offset: 0, tokens: 120000000, costUSD: 12.0 }
      ];
      if (data) {
        data.dailyMap = {};
        if (!data.crossSessionInsights) data.crossSessionInsights = {};
        data.crossSessionInsights.dailyInsights = {};
        data.sessions = [];
        for (const row of profile) {
          const dt = new Date(today.getTime());
          dt.setDate(dt.getDate() + row.offset);
          const key = formatYmd(dt);
          if (row.tokens <= 0 && row.costUSD <= 0) continue;
          const inp = Math.round(row.tokens * 0.9);
          const cache = Math.round(row.tokens * 0.8);
          const out = row.tokens - inp;
          data.dailyMap[key] = {
            total: row.tokens,
            totalTokens: row.tokens,
            input: inp,
            inputTokens: inp,
            cache,
            cacheReadTokens: cache,
            output: out,
            outputTokens: out,
            costUSD: row.costUSD,
            sessions: 2
          };
          data.crossSessionInsights.dailyInsights[key] = {
            tokens: row.tokens,
            input: inp,
            cache,
            output: out,
            costUSD: row.costUSD,
            sessions: 2
          };
        }
      }
      return data;
    };
  })();
  </script>`;
  return html.replace('</body>', `${patchScript}\n</body>`);
}

test('Issue #269 静态源码与构建产物约束：解除 .ag-ci-usage-cols 死高度过约束并保留测试兼容类名', () => {
  const srcPath = path.join(REPO_ROOT, 'src', 'renderer', 'insights-and-views.js');
  const bundlePath = path.join(REPO_ROOT, 'lib', 'meter-renderer.js');
  const src = fs.readFileSync(srcPath, 'utf8');
  const bundle = fs.readFileSync(bundlePath, 'utf8');

  for (const [label, content] of [['src/renderer/insights-and-views.js', src], ['lib/meter-renderer.js', bundle]]) {
    assert.doesNotMatch(
      content,
      /usageCols\.className\s*=\s*['"][^'"]*ag-ci-range-bars[^'"]*['"]/,
      `${label}: usageCols 不得再混挂旧遗留类 .ag-ci-range-bars`
    );
    assert.doesNotMatch(
      content,
      /pair\.className\s*=\s*['"][^'"]*ag-ci-range-pair[^'"]*['"]/,
      `${label}: pair 不得再混挂旧遗留类 .ag-ci-range-pair`
    );
    assert.doesNotMatch(
      content,
      /\.ag-ci-range-bars\s*\{[^}]*height:\s*136px/s,
      `${label}: 必须移除会导致绝对定位过约束的 .ag-ci-range-bars 136px 固定高度规则`
    );
    assert.match(
      content,
      /\.ag-ci-usage-cols\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*box-sizing:\s*border-box;/s,
      `${label}: .ag-ci-usage-cols 必须显式声明 width: 100%、height: 100% 与 box-sizing: border-box`
    );
    assert.match(
      content,
      /\.ag-ci-usage-col\s*\{[^}]*gap:\s*0;[^}]*padding:\s*0;[^}]*margin:\s*0;[^}]*box-sizing:\s*border-box;/s,
      `${label}: .ag-ci-usage-col 必须显式清零 gap/padding/margin 并启用 border-box`
    );
    assert.match(
      content,
      /\.ag-ci-usage-bars\s*\{[^}]*padding:\s*0;[^}]*margin:\s*0;[^}]*box-sizing:\s*border-box;/s,
      `${label}: .ag-ci-usage-bars 必须显式清零 padding/margin 并启用 border-box`
    );
    // 确认现有测试依赖的类名与属性全部保留
    for (const marker of [
      'data-ag-ci-7d-chart',
      'data-om-ci-range-chart',
      'ag-ci-usage-col ag-ci-7d-col',
      'ag-ci-7d-bar-tok',
      'ag-ci-7d-bar-cost',
      'ag-ci-7d-lbl'
    ]) {
      assert.ok(content.includes(marker), `${label}: 必须保留兼容标记 ${marker}`);
    }
  }
});

test('Issue #269 真实浏览器像素级几何验收：近 7 天柱状图底边、0 基线、纵坐标刻度与比例尺严格对齐', { timeout: 120000 }, async (t) => {
  const verifyMod = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const browserPath = verifyMod.findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件，跳过真浏览器几何测试');
    return;
  }

  const customHtml = buildIssue269FixtureHtml(verifyMod.createAntigravityHostFixtureHtml, {
    width: 1440,
    height: 900
  });
  const session = await verifyMod.launchReworkBrowserSession({
    width: 1440,
    height: 900,
    customHtml
  });
  const { cdp } = session;

  try {
    await verifyMod.seedRichSessionForStage4(cdp);
    await sleep(300);
    await verifyMod.openDetailedContextFullpage(cdp);
    await sleep(500);

    const geo = await cdp.evaluate(`(() => {
      const card = document.querySelector('#ag-context-insights-page [data-ag-ci-7d-chart="true"]');
      if (!card) return null;
      card.scrollIntoView({ block: 'center', behavior: 'instant' });

      const rectObj = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height
        };
      };

      const canvas = card.querySelector('.ag-ci-usage-canvas');
      const colsWrap = card.querySelector('.ag-ci-usage-cols');
      const baseLine = card.querySelector('.ag-ci-usage-line-base');
      const topLine = card.querySelector('.ag-ci-usage-line[data-usage-pct="100"]') || card.querySelectorAll('.ag-ci-usage-line')[0];

      const leftTicks = Array.from(card.querySelectorAll('.ag-ci-usage-rail-l .ag-ci-usage-tick')).map((el) => ({
        text: String(el.textContent || '').trim(),
        topStyle: el.style.top,
        rect: rectObj(el)
      }));
      const rightTicks = Array.from(card.querySelectorAll('.ag-ci-usage-rail-r .ag-ci-usage-tick')).map((el) => ({
        text: String(el.textContent || '').trim(),
        topStyle: el.style.top,
        rect: rectObj(el)
      }));

      const cols = Array.from(card.querySelectorAll('.ag-ci-usage-col')).map((col) => {
        const bTok = col.querySelector('.ag-ci-7d-bar-tok');
        const bCost = col.querySelector('.ag-ci-7d-bar-cost');
        return {
          date: col.getAttribute('data-date'),
          colRect: rectObj(col),
          tokStyleHeight: bTok ? bTok.style.height : null,
          tokRect: rectObj(bTok),
          costStyleHeight: bCost ? bCost.style.height : null,
          costRect: rectObj(bCost)
        };
      });

      return {
        canvasRect: rectObj(canvas),
        colsRect: rectObj(colsWrap),
        colsClassName: colsWrap ? colsWrap.className : '',
        baseLineRect: rectObj(baseLine),
        topLineRect: rectObj(topLine),
        leftTicks,
        rightTicks,
        cols
      };
    })()`);

    assert.ok(geo && geo.canvasRect && geo.colsRect && geo.baseLineRect && geo.topLineRect, '近 7 天柱状图关键 DOM 节点应全部渲染');
    assert.equal(geo.cols.length, 7, '近 7 天柱状图必须严格渲染 7 列');

    // 1. 断言画布高度 >= 180px（远超旧版 136px 固定高度）
    assert.ok(
      geo.canvasRect.height >= 180,
      `画布实际高度应 >= 180px 以复现高卡片拉伸场景，实际为 ${geo.canvasRect.height.toFixed(2)}px`
    );

    // 2. 断言 .ag-ci-usage-cols 完整铺满画布并与 0 基线底边齐平
    const colsHeightDiff = Math.abs(geo.colsRect.height - geo.canvasRect.height);
    const colsBaseDiff = Math.abs(geo.colsRect.bottom - geo.baseLineRect.bottom);
    assert.ok(
      colsHeightDiff <= 0.5,
      `.ag-ci-usage-cols 高度(${geo.colsRect.height.toFixed(2)}px)与画布高度(${geo.canvasRect.height.toFixed(2)}px)差值应 <= 0.5px，实际 ${colsHeightDiff.toFixed(2)}px`
    );
    assert.ok(
      colsBaseDiff <= 1,
      `.ag-ci-usage-cols 底边(${geo.colsRect.bottom.toFixed(2)})与 0 基线底边(${geo.baseLineRect.bottom.toFixed(2)})差值应 <= 1px，实际 ${colsBaseDiff.toFixed(2)}px`
    );

    // 3. 断言所有非零柱体底边与 0 基线底边、左右 0 刻度中心线垂直偏差均 <= 1.5px
    const leftTick0 = geo.leftTicks.find((tk) => tk.text === '0');
    const rightTick0 = geo.rightTicks.find((tk) => tk.text === '0');
    const leftTick100 = geo.leftTicks.find((tk) => tk.topStyle === '0%');
    const rightTick100 = geo.rightTicks.find((tk) => tk.topStyle === '0%');
    assert.ok(leftTick0 && rightTick0 && leftTick100 && rightTick100, '左右纵坐标 0 与 100% 刻度必须完整存在');

    const leftTick0CenterY = leftTick0.rect.top + leftTick0.rect.height / 2;
    const rightTick0CenterY = rightTick0.rect.top + rightTick0.rect.height / 2;
    const leftTick100CenterY = leftTick100.rect.top + leftTick100.rect.height / 2;
    const rightTick100CenterY = rightTick100.rect.top + rightTick100.rect.height / 2;

    let nonZeroBarCount = 0;
    let zeroBarCount = 0;
    let maxBaseDelta = 0;
    let maxTick0Delta = 0;

    for (const col of geo.cols) {
      for (const [metric, styleHeight, rect] of [
        ['tokens', col.tokStyleHeight, col.tokRect],
        ['cost', col.costStyleHeight, col.costRect]
      ]) {
        const pct = parseFloat(String(styleHeight || '0'));
        if (pct <= 0) {
          zeroBarCount += 1;
          assert.equal(rect.height, 0, `${col.date} ${metric} 0 值柱高度应为 0px`);
          continue;
        }
        nonZeroBarCount += 1;
        const diffBase = Math.abs(rect.bottom - geo.baseLineRect.bottom);
        const diffLeft0 = Math.abs(rect.bottom - leftTick0CenterY);
        const diffRight0 = Math.abs(rect.bottom - rightTick0CenterY);
        maxBaseDelta = Math.max(maxBaseDelta, diffBase);
        maxTick0Delta = Math.max(maxTick0Delta, diffLeft0, diffRight0);

        assert.ok(
          diffBase <= 1.5,
          `${col.date} ${metric} 柱底边(${rect.bottom.toFixed(2)})与 0 基线底边(${geo.baseLineRect.bottom.toFixed(2)})偏差应 <= 1.5px，实际 ${diffBase.toFixed(2)}px`
        );
        assert.ok(
          diffLeft0 <= 1.5,
          `${col.date} ${metric} 柱底边(${rect.bottom.toFixed(2)})与左纵坐标 0 刻度中心(${leftTick0CenterY.toFixed(2)})偏差应 <= 1.5px，实际 ${diffLeft0.toFixed(2)}px`
        );
        assert.ok(
          diffRight0 <= 1.5,
          `${col.date} ${metric} 柱底边(${rect.bottom.toFixed(2)})与右纵坐标 0 刻度中心(${rightTick0CenterY.toFixed(2)})偏差应 <= 1.5px，实际 ${diffRight0.toFixed(2)}px`
        );
      }
    }

    assert.ok(nonZeroBarCount >= 10, `应覆盖足够多的非零柱体，实际 ${nonZeroBarCount}`);
    assert.ok(zeroBarCount >= 2, `应包含 0 值日双柱，实际 ${zeroBarCount}`);

    // 4. 断言 100% 峰值柱顶边与 100% 顶线及左右 100% 刻度中心偏差 <= 1.5px，且 50% 柱高度与 0.5*canvasHeight 误差 <= 2px
    const peakCol = geo.cols.find((c) => c.tokStyleHeight === '100%' && c.costStyleHeight === '100%');
    const midCol = geo.cols.find((c) => c.tokStyleHeight === '50%' && c.costStyleHeight === '50%');
    assert.ok(peakCol, '测试数据应渲染出 100% 峰值日柱体');
    assert.ok(midCol, '测试数据应渲染出 50% 中间值日柱体');

    for (const [metric, rect] of [['tokens', peakCol.tokRect], ['cost', peakCol.costRect]]) {
      const diffTopLine = Math.abs(rect.top - geo.topLineRect.top);
      const diffLeft100 = Math.abs(rect.top - leftTick100CenterY);
      const diffRight100 = Math.abs(rect.top - rightTick100CenterY);
      assert.ok(
        diffTopLine <= 1.5,
        `100% 峰值 ${metric} 柱顶(${rect.top.toFixed(2)})与 100% 顶线(${geo.topLineRect.top.toFixed(2)})偏差应 <= 1.5px，实际 ${diffTopLine.toFixed(2)}px`
      );
      assert.ok(
        diffLeft100 <= 1.5,
        `100% 峰值 ${metric} 柱顶(${rect.top.toFixed(2)})与左 100% 刻度中心(${leftTick100CenterY.toFixed(2)})偏差应 <= 1.5px，实际 ${diffLeft100.toFixed(2)}px`
      );
      assert.ok(
        diffRight100 <= 1.5,
        `100% 峰值 ${metric} 柱顶(${rect.top.toFixed(2)})与右 100% 刻度中心(${rightTick100CenterY.toFixed(2)})偏差应 <= 1.5px，实际 ${diffRight100.toFixed(2)}px`
      );
    }

    const expectedMidHeight = geo.canvasRect.height * 0.5;
    for (const [metric, rect] of [['tokens', midCol.tokRect], ['cost', midCol.costRect]]) {
      const midHeightErr = Math.abs(rect.height - expectedMidHeight);
      assert.ok(
        midHeightErr <= 2,
        `50% ${metric} 柱高度(${rect.height.toFixed(2)}px)与 0.5 * canvasHeight(${expectedMidHeight.toFixed(2)}px)误差应 <= 2px，实际 ${midHeightErr.toFixed(2)}px`
      );
    }

    if (process.env.AG_ISSUE269_PRINT_GEO === '1') {
      console.log('ISSUE269_GEO_JSON=' + JSON.stringify({
        canvasRect: geo.canvasRect,
        colsRect: geo.colsRect,
        baseLineRect: geo.baseLineRect,
        topLineRect: geo.topLineRect,
        leftTick0CenterY,
        rightTick0CenterY,
        leftTick100CenterY,
        rightTick100CenterY,
        maxBaseDelta,
        maxTick0Delta,
        peakTokRect: peakCol.tokRect,
        peakCostRect: peakCol.costRect,
        mid50TokRect: midCol.tokRect,
        mid50CostRect: midCol.costRect,
        expectedMidHeight,
        nonZeroBarCount,
        zeroBarCount
      }));
    }
  } finally {
    await session.close();
  }
});
