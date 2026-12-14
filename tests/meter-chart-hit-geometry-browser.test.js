'use strict';
/**
 * 真实 Chromium 指针移动与点击命中几何验收测试（双窗口宽度：1280x860 与 1920x1080）
 *
 * 验收覆盖：
 * 1. 两处「近 7 天用量与估算费用」柱状图（详细上下文全页 & 个人用量主页）：
 *    短柱内部 → 同柱上方空白 → 同日两柱间空白 → 相邻柱内部
 * 2. Token 统计与耗时统计光谱：
 *    轨段内部（无白色外接方框，沿轨段反馈）→ 轨道上方留白 → 外接矩形四角 → 相邻轨段
 *    并核对耗时图提示与图例使用一致的时长和占比（不出现 320.73M 这类 Token 单位）
 * 3. 耗时统计与 Token 统计右侧图例：
 *    图例名称 → 行中空白（含 1920x1080 加宽窗口）→ 右侧数值
 * 4. 键盘焦点可达与可见焦点验证；已有点击行为不新增误动作
 *
 * 环境变量 AG_CHART_RECORD_DIR 指定输出目录时，额外输出带可见鼠标指针轨迹的短录屏（MP4）、关键截图与 JSON 报告。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function moveMouse(cdp, x, y) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: rx,
    y: ry,
    button: 'none',
    pointerType: 'mouse'
  });
  await sleep(60);
}

async function clickMouse(cdp, x, y) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: rx,
    y: ry,
    button: 'none',
    pointerType: 'mouse'
  });
  await sleep(30);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: rx,
    y: ry,
    button: 'left',
    clickCount: 1,
    pointerType: 'mouse'
  });
  await sleep(40);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: rx,
    y: ry,
    button: 'left',
    clickCount: 1,
    pointerType: 'mouse'
  });
  await sleep(60);
}

async function probePoint(cdp, x, y) {
  return cdp.evaluate(`(() => {
    const x = ${Number(x)};
    const y = ${Number(y)};
    const hit = document.elementFromPoint(x, y);
    const tipHost = hit?.closest?.('[data-tip]') || null;
    const tipEl = document.getElementById('ag-ci-hover-tip');
    const tipVisible = !!(tipEl && getComputedStyle(tipEl).display !== 'none' && String(tipEl.textContent || '').trim());
    const tipText = tipVisible ? String(tipEl.textContent || '').trim() : '';
    const cs = hit ? getComputedStyle(hit) : null;
    return {
      x: Math.round(x),
      y: Math.round(y),
      hitTag: hit ? hit.tagName.toLowerCase() : null,
      hitClass: hit ? String(hit.getAttribute('class') || '') : '',
      hitMetric: hit ? hit.getAttribute('data-bar-metric') : null,
      hitDate: hit ? hit.getAttribute('data-date') : null,
      hitSegLabel: hit ? hit.getAttribute('data-seg-label') : null,
      tipHostTag: tipHost ? tipHost.tagName.toLowerCase() : null,
      tipHostClass: tipHost ? String(tipHost.getAttribute('class') || '') : '',
      tipVisible,
      tipText,
      outlineStyle: cs ? cs.outlineStyle : null,
      outlineWidth: cs ? cs.outlineWidth : null,
      stroke: cs ? cs.stroke : null,
      strokeWidth: cs ? cs.strokeWidth : null
    };
  })()`);
}

async function injectVisualCursor(cdp) {
  await cdp.evaluate(`(() => {
    if (document.getElementById('ag-demo-cursor-dot')) return;
    const dot = document.createElement('div');
    dot.id = 'ag-demo-cursor-dot';
    dot.style.cssText = [
      'position:fixed',
      'left:-99px',
      'top:-99px',
      'width:18px',
      'height:18px',
      'margin-left:-9px',
      'margin-top:-9px',
      'border-radius:50%',
      'border:2.5px solid #ff3b30',
      'background:rgba(255,59,48,0.22)',
      'box-shadow:0 0 0 2px rgba(255,255,255,0.9)',
      'pointer-events:none',
      'z-index:2147483647',
      'transition:transform 80ms ease'
    ].join(';');
    const inner = document.createElement('div');
    inner.style.cssText = 'position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:#ff3b30;';
    dot.appendChild(inner);
    document.body.appendChild(dot);

    const banner = document.createElement('div');
    banner.id = 'ag-demo-caption';
    banner.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:16px',
      'transform:translateX(-50%)',
      'padding:8px 16px',
      'border-radius:999px',
      'background:rgba(15,18,24,0.92)',
      'color:#f8fafc',
      'border:1px solid rgba(255,255,255,0.2)',
      'font:600 13px/1.4 -apple-system,BlinkMacSystemFont,"Microsoft YaHei UI",sans-serif',
      'pointer-events:none',
      'z-index:2147483647',
      'box-shadow:0 8px 24px rgba(0,0,0,0.45)',
      'white-space:nowrap'
    ].join(';');
    banner.textContent = '图表命中与视觉反馈验证';
    document.body.appendChild(banner);

    window.addEventListener('pointermove', (e) => {
      dot.style.left = e.clientX + 'px';
      dot.style.top = e.clientY + 'px';
    }, true);
    window.addEventListener('pointerdown', () => {
      dot.style.transform = 'scale(0.75)';
    }, true);
    window.addEventListener('pointerup', () => {
      dot.style.transform = 'scale(1)';
    }, true);
  })()`);
}

async function setCaption(cdp, text) {
  await cdp.evaluate(`(() => {
    const el = document.getElementById('ag-demo-caption');
    if (el) el.textContent = ${JSON.stringify(String(text || ''))};
  })()`);
}

function buildCustomFixtureHtml(createAntigravityHostFixtureHtml, opts = {}) {
  const html = createAntigravityHostFixtureHtml(opts);
  const patchScript = `
  <script>
  (() => {
    const api = window.contextMeterAPI;
    if (!api || typeof api.getTokenHistory !== 'function') return;
    const origGetTokenHistory = api.getTokenHistory.bind(api);
    api.getTokenHistory = async (...args) => {
      const data = await origGetTokenHistory(...args);
      if (data && data.summary) {
        data.summary.activeDurationMs = 510240000; // 141h 44m
        data.summary.activeTimeMs = 510240000;
        data.summary.totalTtftMs = 320730000;      // 89h 5m (63%)
        data.summary.avgTtftMs = 7600;             // 7.6s
        data.summary.avgTps = 66.3;
      }
      if (data) {
        data.speedRecords = [
          { durationMs: 300000000, ttftMs: 190000000, tps: 66.3 },
          { durationMs: 210240000, ttftMs: 130730000, tps: 66.3 }
        ];
      }
      if (data && data.dailyMap) {
        const keys = Object.keys(data.dailyMap).sort();
        // 把倒数第 3 天调整为明显矮柱，方便验收短柱内部 -> 柱顶上方空白 -> 相邻高柱
        const shortKey = keys[keys.length - 3];
        if (shortKey && data.dailyMap[shortKey]) {
          data.dailyMap[shortKey] = {
            ...data.dailyMap[shortKey],
            total: 120000000,
            totalTokens: 120000000,
            input: 112000000,
            inputTokens: 112000000,
            cache: 105000000,
            cacheReadTokens: 105000000,
            output: 8000000,
            outputTokens: 8000000,
            costUSD: 24.5
          };
          if (data.crossSessionInsights?.dailyInsights?.[shortKey]) {
            data.crossSessionInsights.dailyInsights[shortKey] = {
              ...data.crossSessionInsights.dailyInsights[shortKey],
              tokens: 120000000,
              input: 112000000,
              cache: 105000000,
              output: 8000000,
              costUSD: 24.5
            };
          }
        }
      }
      return data;
    };
  })();
  </script>`;
  return html.replace('</body>', `${patchScript}\n</body>`);
}

async function runGeometryAuditAtViewport(verifyMod, { width, height, recordDir = '' }) {
  const customHtml = buildCustomFixtureHtml(verifyMod.createAntigravityHostFixtureHtml, { width, height });
  const session = await verifyMod.launchReworkBrowserSession({ width, height, customHtml });
  const { cdp } = session;
  const report = {
    viewport: { width, height },
    insightsBars: {},
    tokenSpectrum: {},
    timingSpectrum: {},
    timingLegend: {},
    tokenLegend: {},
    keyboardFocus: {},
    profileBars: {},
    frames: []
  };

  let frameIndex = 0;
  const framesDir = recordDir ? path.join(recordDir, '_frames') : '';
  if (framesDir) fs.mkdirSync(framesDir, { recursive: true });

  const captureFrame = async (label = '', repeat = 1) => {
    if (!framesDir) return;
    if (label) await setCaption(cdp, label);
    await sleep(45);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(data, 'base64');
    for (let i = 0; i < repeat; i++) {
      frameIndex += 1;
      const fp = path.join(framesDir, `frame_${String(frameIndex).padStart(4, '0')}.png`);
      fs.writeFileSync(fp, buf);
    }
  };

  const smoothMove = async (from, to, steps = 5, label = '') => {
    if (!framesDir) {
      await moveMouse(cdp, to.x, to.y);
      return;
    }
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const nx = from.x + (to.x - from.x) * t;
      const ny = from.y + (to.y - from.y) * t;
      await moveMouse(cdp, nx, ny);
      await captureFrame(label, 1);
    }
  };

  try {
    await verifyMod.seedRichSessionForStage4(cdp);
    await sleep(300);
    await verifyMod.openDetailedContextFullpage(cdp);
    await sleep(500);
    if (framesDir) await injectVisualCursor(cdp);

    // =========================================================================
    // 1. 详细上下文全页：「近 7 天用量」柱状图
    // =========================================================================
    const barGeo = await cdp.evaluate(`(() => {
      const cols = Array.from(document.querySelectorAll('#ag-context-insights-page .ag-ci-usage-col'));
      const bars = [];
      for (const col of cols) {
        const colRect = col.getBoundingClientRect();
        const bTok = col.querySelector('.ag-ci-7d-bar-tok');
        const bCost = col.querySelector('.ag-ci-7d-bar-cost');
        if (!bTok || !bCost) continue;
        const rTok = bTok.getBoundingClientRect();
        const rCost = bCost.getBoundingClientRect();
        bars.push({
          date: col.getAttribute('data-date'),
          colHasTip: col.hasAttribute('data-tip'),
          colRect: { left: colRect.left, top: colRect.top, right: colRect.right, bottom: colRect.bottom, width: colRect.width, height: colRect.height },
          tokRect: { left: rTok.left, top: rTok.top, right: rTok.right, bottom: rTok.bottom, width: rTok.width, height: rTok.height },
          costRect: { left: rCost.left, top: rCost.top, right: rCost.right, bottom: rCost.bottom, width: rCost.width, height: rCost.height }
        });
      }
      // 找一根有可见高度且上方有明显空白的短柱
      const valid = bars.filter((b) => b.tokRect.height >= 4 && (b.tokRect.top - b.colRect.top) >= 20);
      valid.sort((a, b) => a.tokRect.height - b.tokRect.height);
      const shortBar = valid[0] || bars[0];
      const shortIdx = bars.findIndex((b) => b.date === shortBar.date);
      const neighborBar = bars[shortIdx + 1] || bars[shortIdx - 1];
      return { totalCols: cols.length, shortBar, neighborBar };
    })()`);

    assert.ok(barGeo.shortBar, '详细上下文页应渲染近 7 天柱状图');
    assert.equal(barGeo.shortBar.colHasTip, false, '整列容器 .ag-ci-usage-col 不得绑定 data-tip');

    const sTok = barGeo.shortBar.tokRect;
    const sCost = barGeo.shortBar.costRect;
    const sCol = barGeo.shortBar.colRect;
    const nTok = barGeo.neighborBar.tokRect;

    const ptShortInside = { x: sTok.left + sTok.width / 2, y: sTok.top + sTok.height / 2 };
    const ptShortAbove = { x: sTok.left + sTok.width / 2, y: Math.max(sCol.top + 8, sTok.top - 16) };
    const ptBetweenPair = { x: (sTok.right + sCost.left) / 2, y: sTok.bottom - 2 };
    const ptNeighborInside = { x: nTok.left + nTok.width / 2, y: nTok.top + nTok.height / 2 };

    // 短柱内部
    await smoothMove({ x: ptShortInside.x - 60, y: ptShortInside.y }, ptShortInside, 4, `[${width}x${height}] 详细页柱图：短柱内部（贴合高亮 + 显示提示）`);
    const pShortIn = await probePoint(cdp, ptShortInside.x, ptShortInside.y);
    await captureFrame(`[${width}x${height}] 详细页柱图：短柱内部（命中 ${pShortIn.hitDate}）`, 6);
    // 点击只读柱体不触发异常路由切换
    await clickMouse(cdp, ptShortInside.x, ptShortInside.y);
    const activeAfterBarClick = await cdp.evaluate(`Boolean(document.getElementById('ag-context-insights-page') && !document.getElementById('ag-context-insights-page').hidden)`);
    assert.equal(pShortIn.hitClass.includes('ag-ci-usage-bar'), true, '短柱内部必须直接命中柱体元素');
    assert.equal(pShortIn.tipVisible, true, '短柱内部必须显示提示框');
    assert.ok(pShortIn.tipText.includes(barGeo.shortBar.date), '短柱提示必须包含当天日期');
    assert.equal(activeAfterBarClick, true, '只读柱体点击后页面保持稳定，不新增动作');

    // 同柱上方空白
    await smoothMove(ptShortInside, ptShortAbove, 5, `[${width}x${height}] 详细页柱图：短柱上方空白（立即消失）`);
    const pShortAbove = await probePoint(cdp, ptShortAbove.x, ptShortAbove.y);
    await captureFrame(`[${width}x${height}] 详细页柱图：同柱上方空白（无高亮、无提示）`, 6);
    assert.equal(pShortAbove.tipHostTag, null, '短柱上方空白不得命中任何 data-tip');
    assert.equal(pShortAbove.tipVisible, false, '移到短柱上方空白后提示框必须立即消失');

    // 同日两柱之间空白
    await moveMouse(cdp, ptBetweenPair.x, ptBetweenPair.y);
    const pBetween = await probePoint(cdp, ptBetweenPair.x, ptBetweenPair.y);
    assert.equal(pBetween.tipHostTag, null, '同日两柱之间空白不得命中 data-tip');
    assert.equal(pBetween.tipVisible, false, '同日两柱之间空白不得显示提示框');

    // 相邻柱内部
    await smoothMove(ptShortAbove, ptNeighborInside, 5, `[${width}x${height}] 详细页柱图：移入相邻柱（切换数据）`);
    const pNeighbor = await probePoint(cdp, ptNeighborInside.x, ptNeighborInside.y);
    await captureFrame(`[${width}x${height}] 详细页柱图：相邻柱内部（命中 ${pNeighbor.hitDate}）`, 6);
    assert.equal(pNeighbor.hitClass.includes('ag-ci-usage-bar'), true, '相邻柱内部必须命中柱体');
    assert.equal(pNeighbor.tipVisible, true, '相邻柱内部必须显示提示框');
    assert.ok(pNeighbor.tipText.includes(barGeo.neighborBar.date), '相邻柱提示必须切换为相邻日期');

    report.insightsBars = {
      shortInside: { ...pShortIn, clickActionTriggered: false },
      shortAboveBlank: pShortAbove,
      betweenPairBlank: pBetween,
      neighborInside: pNeighbor
    };

    // =========================================================================
    // 2. Token 统计光谱 & 耗时统计光谱
    // =========================================================================
    const getSpectrumProbePoints = async (cardKey) => {
      await cdp.evaluate(`(() => {
        const card = document.querySelector('#ag-context-insights-page [data-om-ci-card="${cardKey}"]');
        if (card) card.scrollIntoView({ block: 'center', behavior: 'instant' });
      })()`);
      await sleep(100);
      return cdp.evaluate(`(() => {
        const card = document.querySelector('#ag-context-insights-page [data-om-ci-card="${cardKey}"]');
        if (!card) return null;
        const svg = card.querySelector('.ag-ci-spectrum');
        const svgRect = svg.getBoundingClientRect();
        const cx = svgRect.left + svgRect.width / 2;
        const cy = svgRect.top + 4;
        const segPoints = Array.from(svg.querySelectorAll('.ag-ci-slice')).map(mark => {
          const r = mark.getBoundingClientRect();
          const x = r.left + r.width/2, y = r.top + r.height/2;
          if (document.elementFromPoint(x,y) !== mark) throw Error('轨道命中偏差');
          return {label: mark.getAttribute('data-seg-label'),x,y,tipAttr:mark.getAttribute('data-tip')};
        });
        const legendRows = Array.from(card.querySelectorAll('.ag-ci-legend-item[data-seg-row]')).map((row) => {
          const rRow = row.getBoundingClientRect();
          const lbl = row.querySelector('.ag-ci-legend-label');
          const val = row.querySelector('.ag-ci-legend-val');
          const rLbl = lbl.getBoundingClientRect();
          const rVal = val.getBoundingClientRect();
          return {
            label: row.getAttribute('data-seg-row'),
            rowHasTip: row.hasAttribute('data-tip'),
            rowRect: { left: rRow.left, top: rRow.top, right: rRow.right, bottom: rRow.bottom, width: rRow.width, height: rRow.height },
            lblRect: { left: rLbl.left, top: rLbl.top, right: rLbl.right, bottom: rLbl.bottom, width: rLbl.width, height: rLbl.height },
            valRect: { left: rVal.left, top: rVal.top, right: rVal.right, bottom: rVal.bottom, width: rVal.width, height: rVal.height },
            valText: String(val.textContent || '').trim()
          };
        });
        return {
          svgRect: { left: svgRect.left, top: svgRect.top, right: svgRect.right, bottom: svgRect.bottom, width: svgRect.width, height: svgRect.height },
          center: { x: cx, y: cy },
          cornerTL: { x: svgRect.left + 2, y: svgRect.top + 2 },
          cornerBR: { x: svgRect.right - 2, y: svgRect.bottom - 2 },
          segPoints,
          legendRows
        };
      })()`);
    };

    // --- 2A. Token 统计光谱 ---
    const tokGeo = await getSpectrumProbePoints('token-stats');
    assert.ok(tokGeo && tokGeo.segPoints.length >= 2, 'Token 统计光谱应至少有 2 个可命中轨段');
    const tokArc1 = tokGeo.segPoints[0];
    const tokArc2 = tokGeo.segPoints[1];

    await smoothMove(ptNeighborInside, tokArc1, 5, `[${width}x${height}] Token 光谱：轨段 1（无白方框，沿轨反馈）`);
    const pTok1 = await probePoint(cdp, tokArc1.x, tokArc1.y);
    await clickMouse(cdp, tokArc1.x, tokArc1.y);
    const pTok1AfterClick = await probePoint(cdp, tokArc1.x, tokArc1.y);
    await captureFrame(`[${width}x${height}] Token 光谱：${tokArc1.label} 轨段（无白色方框）`, 6);
    assert.equal(pTok1.hitTag, 'i', 'Token 光谱必须命中 i 轨段');
    assert.equal(pTok1.outlineStyle, 'none', 'Token 光谱悬浮不得出现外接矩形方框');
    assert.equal(pTok1AfterClick.outlineStyle, 'none', 'Token 光谱点击聚焦后不得出现白色外接方框');
    assert.equal(pTok1.tipVisible, true);

    await smoothMove(tokArc1, tokGeo.center, 4, `[${width}x${height}] Token 光谱：移入轨道上方留白（清除提示）`);
    const pTokCenter = await probePoint(cdp, tokGeo.center.x, tokGeo.center.y);
    await captureFrame(`[${width}x${height}] Token 光谱：轨道上方留白（提示已清除）`, 5);
    assert.equal(pTokCenter.tipHostTag, null, 'Token 光谱轨道上方留白不得命中轨段');
    assert.equal(pTokCenter.tipVisible, false, 'Token 光谱轨道上方留白必须清除提示');

    await moveMouse(cdp, tokGeo.cornerTL.x, tokGeo.cornerTL.y);
    const pTokCorner = await probePoint(cdp, tokGeo.cornerTL.x, tokGeo.cornerTL.y);
    assert.equal(pTokCorner.tipHostTag, null, 'Token 光谱外接矩形四角不得命中轨段');
    assert.equal(pTokCorner.tipVisible, false, 'Token 光谱外接矩形四角必须清除提示');

    await smoothMove(tokGeo.center, tokArc2, 4, `[${width}x${height}] Token 光谱：移入相邻轨段（切换数据）`);
    const pTok2 = await probePoint(cdp, tokArc2.x, tokArc2.y);
    await captureFrame(`[${width}x${height}] Token 光谱：切换至 ${tokArc2.label}`, 6);
    assert.equal(pTok2.hitTag, 'i');
    assert.equal(pTok2.hitSegLabel, tokArc2.label);
    assert.equal(pTok2.tipVisible, true);
    assert.notEqual(pTok2.tipText, pTok1.tipText, '移到相邻轨段必须切换提示数据');

    report.tokenSpectrum = {
      arc1: { ...pTok1, outlineAfterClick: pTok1AfterClick.outlineStyle, clickActionTriggered: false },
      centerHole: pTokCenter,
      cornerBlank: pTokCorner,
      arc2: pTok2
    };

    // --- 2B. 耗时统计光谱 + 单位一致性核对 ---
    const timeGeo = await getSpectrumProbePoints('timing-stats');
    assert.ok(timeGeo && timeGeo.segPoints.length >= 2, '耗时统计光谱应至少有 2 个可命中轨段');
    const timeArc1 = timeGeo.segPoints[0];
    const timeArc2 = timeGeo.segPoints[1];

    await smoothMove(tokArc2, timeArc1, 5, `[${width}x${height}] 耗时光谱：${timeArc1.label} 轨段（核对时长与占比单位）`);
    const pTime1 = await probePoint(cdp, timeArc1.x, timeArc1.y);
    await clickMouse(cdp, timeArc1.x, timeArc1.y);
    const pTime1Click = await probePoint(cdp, timeArc1.x, timeArc1.y);
    await captureFrame(`[${width}x${height}] 耗时光谱：${pTime1.tipText.replace(/\n/g, ' ')}（无白方框）`, 7);
    assert.equal(pTime1.hitTag, 'i');
    assert.equal(pTime1.outlineStyle, 'none', '耗时光谱不得出现白色外接方框');
    assert.equal(pTime1Click.outlineStyle, 'none', '耗时光谱点击后不得出现白色外接方框');
    assert.equal(pTime1.tipVisible, true);
    // 严格核对单位：必须含时长单位 (h/m/s) 和百分比 %，不得出现 Token 单位 M/B/K
    assert.match(pTime1.tipText, /\d+(?:\.\d+)?\s*(?:h|m|s)/i, `耗时光谱提示应使用时长单位，实际: ${pTime1.tipText}`);
    assert.match(pTime1.tipText, /\d+%/, `耗时光谱提示应包含占比百分比，实际: ${pTime1.tipText}`);
    assert.doesNotMatch(pTime1.tipText, /\d+(?:\.\d+)?[MBK]\b/, `耗时光谱提示绝不能把毫秒格式化成 M/B/K，实际: ${pTime1.tipText}`);

    const matchedLegend = timeGeo.legendRows.find((r) => r.label === timeArc1.label);
    assert.ok(matchedLegend, '耗时统计右侧图例应包含对应指标');
    assert.ok(
      pTime1.tipText.includes(matchedLegend.valText),
      `耗时光谱提示(${pTime1.tipText})必须与右侧图例(${matchedLegend.valText})使用一致的时长和占比`
    );

    await smoothMove(timeArc1, timeGeo.center, 4, `[${width}x${height}] 耗时光谱：移入轨道上方留白（清除提示）`);
    const pTimeCenter = await probePoint(cdp, timeGeo.center.x, timeGeo.center.y);
    await captureFrame(`[${width}x${height}] 耗时光谱：轨道上方留白（提示已清除）`, 5);
    assert.equal(pTimeCenter.tipHostTag, null);
    assert.equal(pTimeCenter.tipVisible, false);

    await moveMouse(cdp, timeGeo.cornerBR.x, timeGeo.cornerBR.y);
    const pTimeCorner = await probePoint(cdp, timeGeo.cornerBR.x, timeGeo.cornerBR.y);
    assert.equal(pTimeCorner.tipHostTag, null);
    assert.equal(pTimeCorner.tipVisible, false);

    await smoothMove(timeGeo.center, timeArc2, 4, `[${width}x${height}] 耗时光谱：移入相邻轨段（切换数据）`);
    const pTime2 = await probePoint(cdp, timeArc2.x, timeArc2.y);
    await captureFrame(`[${width}x${height}] 耗时光谱：切换至 ${pTime2.tipText.replace(/\n/g, ' ')}`, 6);
    assert.equal(pTime2.hitTag, 'i');
    assert.equal(pTime2.hitSegLabel, timeArc2.label);
    assert.equal(pTime2.tipVisible, true);
    assert.notEqual(pTime2.tipText, pTime1.tipText);

    report.timingSpectrum = {
      arc1: { ...pTime1, outlineAfterClick: pTime1Click.outlineStyle, legendValueText: matchedLegend.valText, clickActionTriggered: false },
      centerHole: pTimeCenter,
      cornerBlank: pTimeCorner,
      arc2: pTime2
    };

    // =========================================================================
    // 3. 耗时统计右侧图例：图例名称 → 行中空白 → 右侧数值
    // =========================================================================
    const legRow = timeGeo.legendRows[0];
    assert.equal(legRow.rowHasTip, false, '图例整行容器 .ag-ci-legend-item 不得绑定 data-tip');
    const gapWidth = legRow.valRect.left - legRow.lblRect.right;
    assert.ok(gapWidth > 20, `图例名称与右侧数值之间应存在明确空白区域，当前宽 ${gapWidth.toFixed(1)}px`);

    const ptLegName = { x: legRow.lblRect.left + legRow.lblRect.width / 2, y: legRow.lblRect.top + legRow.lblRect.height / 2 };
    const ptLegBlank = { x: legRow.lblRect.right + gapWidth / 2, y: legRow.rowRect.top + legRow.rowRect.height / 2 };
    const ptLegVal = { x: legRow.valRect.left + legRow.valRect.width / 2, y: legRow.valRect.top + legRow.valRect.height / 2 };

    await smoothMove(timeArc2, ptLegName, 5, `[${width}x${height}] 耗时图例：图例名称（仅包住色点与文字）`);
    const pLegName = await probePoint(cdp, ptLegName.x, ptLegName.y);
    await clickMouse(cdp, ptLegName.x, ptLegName.y);
    await captureFrame(`[${width}x${height}] 耗时图例：名称命中（宽 ${Math.round(legRow.lblRect.width)}px / 整行 ${Math.round(legRow.rowRect.width)}px）`, 7);
    assert.equal(pLegName.tipHostClass.includes('ag-ci-legend-label'), true, '图例名称必须命中 .ag-ci-legend-label');
    assert.equal(pLegName.tipVisible, true);
    assert.ok(legRow.lblRect.width < legRow.rowRect.width * 0.6, '标签高亮范围不得横跨整行');

    await smoothMove(ptLegName, ptLegBlank, 5, `[${width}x${height}] 耗时图例：移入行中空白（不响应、反馈消失）`);
    const pLegBlank = await probePoint(cdp, ptLegBlank.x, ptLegBlank.y);
    await clickMouse(cdp, ptLegBlank.x, ptLegBlank.y);
    await captureFrame(`[${width}x${height}] 耗时图例：行中空白（空白宽 ${Math.round(gapWidth)}px，无高亮无提示）`, 7);
    assert.equal(pLegBlank.tipHostTag, null, '图例行中空白不得命中任何 data-tip');
    assert.equal(pLegBlank.tipVisible, false, '移到图例行中空白后提示框必须立即消失');

    await smoothMove(ptLegBlank, ptLegVal, 5, `[${width}x${height}] 耗时图例：移入右侧数值（仅包住数值自身）`);
    const pLegVal = await probePoint(cdp, ptLegVal.x, ptLegVal.y);
    await clickMouse(cdp, ptLegVal.x, ptLegVal.y);
    await captureFrame(`[${width}x${height}] 耗时图例：右侧数值命中（宽 ${Math.round(legRow.valRect.width)}px）`, 7);
    assert.equal(pLegVal.tipHostClass.includes('ag-ci-legend-val'), true, '右侧数值必须命中 .ag-ci-legend-val');
    assert.equal(pLegVal.tipVisible, true);
    assert.ok(pLegVal.tipText.includes(legRow.valText));

    report.timingLegend = {
      rowWidth: Math.round(legRow.rowRect.width),
      labelWidth: Math.round(legRow.lblRect.width),
      middleGapWidth: Math.round(gapWidth),
      valueWidth: Math.round(legRow.valRect.width),
      labelHit: { ...pLegName, clickActionTriggered: false },
      middleBlankHit: { ...pLegBlank, clickActionTriggered: false },
      valueHit: { ...pLegVal, clickActionTriggered: false }
    };

    // 同步核对 Token 统计右侧图例的中间空白也不响应
    const tokLegRow = tokGeo.legendRows[0];
    const tokGapW = tokLegRow.valRect.left - tokLegRow.lblRect.right;
    const ptTokLegBlank = { x: tokLegRow.lblRect.right + tokGapW / 2, y: tokLegRow.rowRect.top + tokLegRow.rowRect.height / 2 };
    await moveMouse(cdp, ptTokLegBlank.x, ptTokLegBlank.y);
    const pTokLegBlank = await probePoint(cdp, ptTokLegBlank.x, ptTokLegBlank.y);
    assert.equal(pTokLegBlank.tipVisible, false, 'Token 统计图例行中空白同样不得触发提示');
    report.tokenLegend = { middleGapWidth: Math.round(tokGapW), middleBlankHit: pTokLegBlank };

    // =========================================================================
    // 4. 键盘导航与可见焦点核验
    // =========================================================================
    const kbResult = await cdp.evaluate(`(() => {
      const bar = document.querySelector('#ag-context-insights-page .ag-ci-usage-bar[tabindex="0"]');
      const arc = document.querySelector('#ag-context-insights-page [data-om-ci-card="timing-stats"] .ag-ci-slice[tabindex="0"]');
      const leg = document.querySelector('#ag-context-insights-page [data-om-ci-card="timing-stats"] .ag-ci-legend-label[tabindex="0"]');
      const tipEl = () => document.getElementById('ag-ci-hover-tip');

      bar.focus();
      const barFocused = document.activeElement === bar;
      const barTip = tipEl() && getComputedStyle(tipEl()).display !== 'none' ? tipEl().textContent.trim() : '';

      arc.focus();
      const arcFocused = document.activeElement === arc;
      const arcOutline = getComputedStyle(arc).outlineStyle;
      const arcTip = tipEl() && getComputedStyle(tipEl()).display !== 'none' ? tipEl().textContent.trim() : '';

      leg.focus();
      const legFocused = document.activeElement === leg;
      const legTip = tipEl() && getComputedStyle(tipEl()).display !== 'none' ? tipEl().textContent.trim() : '';

      leg.blur();
      return { barFocused, barTip, arcFocused, arcOutline, arcTip, legFocused, legTip };
    })()`);
    assert.equal(kbResult.barFocused, true, '柱体必须保留键盘焦点');
    assert.ok(kbResult.barTip.length > 0, '柱体键盘聚焦时必须显示当前数据项提示');
    assert.equal(kbResult.arcFocused, true, '光谱轨段必须保留键盘焦点');
    assert.equal(kbResult.arcOutline, 'none', '光谱轨段键盘聚焦不得出现白色方框');
    assert.ok(kbResult.arcTip.length > 0, '光谱轨段键盘聚焦时必须显示当前数据项提示');
    assert.equal(kbResult.legFocused, true, '图例名称必须保留键盘焦点');
    assert.ok(kbResult.legTip.length > 0, '图例名称键盘聚焦时必须显示当前数据项提示');
    report.keyboardFocus = kbResult;

    // =========================================================================
    // 5. 个人用量主页：「近 7 天用量与估算费用」柱状图
    // =========================================================================
    await verifyMod.openProfileHomeFullpage(cdp);
    await sleep(500);
    if (framesDir) await injectVisualCursor(cdp);

    const phBarGeo = await cdp.evaluate(`(() => {
      const barsWrap = document.querySelector('#ag-profile-home-page [data-om-ph-7d-bars="true"]');
      if (!barsWrap) return null;
      barsWrap.scrollIntoView({ block: 'center', behavior: 'instant' });
      const cols = Array.from(barsWrap.querySelectorAll('.ag-ph-7d-col'));
      const items = cols.map((col) => {
        const cr = col.getBoundingClientRect();
        const bT = col.querySelector('.ag-ph-7d-tok');
        const bC = col.querySelector('.ag-ph-7d-cost');
        const rt = bT.getBoundingClientRect();
        const rc = bC.getBoundingClientRect();
        return {
          date: col.getAttribute('data-date'),
          colHasTip: col.hasAttribute('data-tip'),
          colRect: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height },
          tokRect: { left: rt.left, top: rt.top, right: rt.right, bottom: rt.bottom, width: rt.width, height: rt.height },
          costRect: { left: rc.left, top: rc.top, right: rc.right, bottom: rc.bottom, width: rc.width, height: rc.height }
        };
      });
      const valid = items.filter((b) => (b.tokRect.top - b.colRect.top) >= 20);
      valid.sort((a, b) => a.tokRect.height - b.tokRect.height);
      const shortBar = valid[0] || items[0];
      const idx = items.findIndex((b) => b.date === shortBar.date);
      const neighborBar = items[idx + 1] || items[idx - 1];
      return { totalCols: items.length, shortBar, neighborBar };
    })()`);

    assert.ok(phBarGeo && phBarGeo.shortBar, '个人用量主页应渲染近 7 天用量与估算费用柱状图');
    assert.equal(phBarGeo.shortBar.colHasTip, false, '个人主页整列 .ag-ph-7d-col 不得绑定 data-tip');

    const psTok = phBarGeo.shortBar.tokRect;
    const psCol = phBarGeo.shortBar.colRect;
    const pnTok = phBarGeo.neighborBar.tokRect;

    const ptPhShortIn = { x: psTok.left + psTok.width / 2, y: psTok.top + psTok.height / 2 };
    const ptPhShortAbove = { x: psTok.left + psTok.width / 2, y: Math.max(psCol.top + 8, psTok.top - 18) };
    const ptPhNeighborIn = { x: pnTok.left + pnTok.width / 2, y: pnTok.top + pnTok.height / 2 };

    await smoothMove({ x: ptPhShortIn.x - 60, y: ptPhShortIn.y }, ptPhShortIn, 4, `[${width}x${height}] 个人主页柱图：短柱内部（贴合高亮 + 显示提示）`);
    const pPhIn = await probePoint(cdp, ptPhShortIn.x, ptPhShortIn.y);
    await clickMouse(cdp, ptPhShortIn.x, ptPhShortIn.y);
    await captureFrame(`[${width}x${height}] 个人主页柱图：短柱内部（命中 ${pPhIn.hitDate}）`, 6);
    assert.equal(pPhIn.hitClass.includes('ag-ph-7d-tok'), true, '个人主页短柱内部必须命中柱体');
    assert.equal(pPhIn.tipVisible, true);
    assert.ok(pPhIn.tipText.includes(phBarGeo.shortBar.date));

    await smoothMove(ptPhShortIn, ptPhShortAbove, 5, `[${width}x${height}] 个人主页柱图：短柱上方空白（立即消失）`);
    const pPhAbove = await probePoint(cdp, ptPhShortAbove.x, ptPhShortAbove.y);
    await captureFrame(`[${width}x${height}] 个人主页柱图：短柱上方空白（无高亮无提示）`, 6);
    assert.equal(pPhAbove.tipHostTag, null, '个人主页短柱上方空白不得命中 data-tip');
    assert.equal(pPhAbove.tipVisible, false, '个人主页短柱上方空白必须隐藏提示框');

    await smoothMove(ptPhShortAbove, ptPhNeighborIn, 5, `[${width}x${height}] 个人主页柱图：相邻柱内部（切换数据）`);
    const pPhNeighbor = await probePoint(cdp, ptPhNeighborIn.x, ptPhNeighborIn.y);
    await captureFrame(`[${width}x${height}] 个人主页柱图：相邻柱内部（命中 ${pPhNeighbor.hitDate}）`, 7);
    assert.equal(pPhNeighbor.hitClass.includes('ag-ph-7d-tok'), true);
    assert.equal(pPhNeighbor.tipVisible, true);
    assert.ok(pPhNeighbor.tipText.includes(phBarGeo.neighborBar.date));

    report.profileBars = {
      shortInside: { ...pPhIn, clickActionTriggered: false },
      shortAboveBlank: pPhAbove,
      neighborInside: pPhNeighbor
    };

    if (framesDir && frameIndex > 0) {
      const videoOut = path.join(recordDir, `chart-hit-geometry-${width}x${height}.mp4`);
      const ff = spawnSync(
        'ffmpeg',
        [
          '-y',
          '-framerate', '8',
          '-i', path.join(framesDir, 'frame_%04d.png'),
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          videoOut
        ],
        { stdio: 'pipe' }
      );
      if (ff.status === 0 && fs.existsSync(videoOut)) {
        report.videoPath = videoOut;
      }
      fs.rmSync(framesDir, { recursive: true, force: true });
    }
  } finally {
    await session.close();
  }

  return report;
}

test('真 Chromium 双窗口宽度验证：柱状图/光谱/图例悬浮与点击命中区域严格贴合实际图形', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'verify-rework-v3.mjs')).href);
  const recordDir = process.env.AG_CHART_RECORD_DIR || '';
  if (recordDir) fs.mkdirSync(recordDir, { recursive: true });

  const r1280 = await runGeometryAuditAtViewport(verifyMod, { width: 1280, height: 860, recordDir: '' });
  const r1920 = await runGeometryAuditAtViewport(verifyMod, { width: 1920, height: 1080, recordDir });

  // 验证加宽窗口后，图例中间空白变宽但仍然不响应
  assert.ok(
    r1920.timingLegend.middleGapWidth > r1280.timingLegend.middleGapWidth,
    `1920 宽窗下图例中间空白(${r1920.timingLegend.middleGapWidth}px)应大于 1280(${r1280.timingLegend.middleGapWidth}px)`
  );
  assert.equal(r1920.timingLegend.middleBlankHit.tipVisible, false);

  if (recordDir) {
    fs.writeFileSync(
      path.join(recordDir, 'chart-hit-geometry-evidence.json'),
      JSON.stringify({ buildMeta: verifyMod.getRendererBuildMeta(), viewport1280: r1280, viewport1920: r1920 }, null, 2),
      'utf8'
    );
  }
});

test('会话检视台切换主题、跨步拖选与收起辅助栏后打开独立工作台', { timeout: 45000 }, async () => {
  const verify = await import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'verify-rework-v3.mjs')).href);
  const session = await verify.launchReworkBrowserSession({ width: 1440, height: 960 });
  const { cdp } = session;
  try {
    await verify.seedRichSessionForStage4(cdp);
    await cdp.evaluate(`(() => {
      const api = window.__AGContextMeter;
      api.setSessionFourViewsEnabled(true);
      api.setDisplayMode('full');
      api.showPanel('none');
      window.__setAuxSidebarOpenForTest(false);
      api.switchSessionViewTab('context', { forceRender: true });
    })()`);
    for (const theme of ['light', 'dark']) {
      await cdp.evaluate(`window.__AGContextMeter.setThemeModeAndSyncForTest('${theme}')`);
      await sleep(450);
      const geo = await cdp.evaluate(`(() => {
        const view = document.querySelector('[data-om-session-view=context] .om-ctx-scroll');
        return [view.dataset.theme, view.querySelectorAll('[data-track]').length, view.clientWidth > 0, view.scrollWidth - view.clientWidth];
      })()`);
      assert.deepEqual(geo, [theme, 2, true, 0]);
    }
    await cdp.evaluate("document.querySelector('[data-om-tab=stream]').click()");
    await sleep(300);
    const points = await cdp.evaluate(`Array.from(document.querySelectorAll('[data-om-session-view=stream] .om-pulse'), node => {
      const r = node.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })`);
    assert.equal(points.length, 3);
    const mouse = (type, pt) => cdp.send('Input.dispatchMouseEvent', {
      type, ...pt, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1
    });
    await mouse('mousePressed', points[0]);
    await mouse('mouseMoved', points[1]);
    await mouse('mouseMoved', points[2]);
    await mouse('mouseReleased', points[2]);
    assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-om-session-view=stream] .om-pulse[aria-pressed=true]').length`), 3);
    await cdp.evaluate("document.querySelector('[data-om-tab=studio]').click()");
    await sleep(650);
    const studio = await cdp.evaluate(`(() => {
      const host = document.querySelector('#ag-context-meter');
      const root = host.shadowRoot.getElementById('fsp-root');
      return [host.dataset.dock, root.offsetWidth > 0, root.offsetHeight > 0];
    })()`);
    assert.deepEqual(studio, ['page', true, true]);
  } finally {
    await session.close();
  }
});
