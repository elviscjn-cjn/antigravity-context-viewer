'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { withChrome, pointer, pause } = require('./meter-v1034-astra-model-compare-overhaul.test');
const { PANEL_LANGUAGES, extractPlaceholders } = require('../scripts/check-locales');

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

function buildFourModelRecords() {
  const specs = [
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', effort: 'High', baseTps: 185, baseTtft: 2.8, baseCost: 0.0018 },
    { name: 'Gemini 4 Helium (XHigh)', key: 'gemini-4-helium', effort: 'XHigh', baseTps: 245, baseTtft: 4.1, baseCost: 0.0024 },
    { name: 'Gemini 4 Carbon (High)', key: 'gemini-4-carbon', effort: 'High', baseTps: 120, baseTtft: 1.1, baseCost: 0.0009 },
    { name: 'Claude Sonnet 4.6 (High)', key: 'claude-sonnet-4.6', effort: 'High', baseTps: 152, baseTtft: 1.9, baseCost: 0.0031 }
  ];
  const records = [];
  let seq = 0;
  for (const sp of specs) {
    for (let i = 0; i < 20; i++) {
      const jitter = ((i % 5) - 2) * 0.07;
      const streamingTps = Number((sp.baseTps * (1 + jitter)).toFixed(1));
      const ttftSec = Number((sp.baseTtft * (1 + jitter * 0.5)).toFixed(2));
      const outTok = 500 + (i % 4) * 200;
      const streamingSec = Number((outTok / streamingTps).toFixed(3));
      const durationSec = Number((ttftSec + streamingSec).toFixed(3));
      records.push({
        callId: `m4-${++seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        model: sp.name,
        modelKey: sp.key,
        modelLabel: sp.name,
        effort: sp.effort,
        date: `2026-12-${String(1 + (i % 15)).padStart(2, '0')}`,
        timestamp: Date.parse(`2026-12-${String(1 + (i % 15)).padStart(2, '0')}T10:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 2000 + i * 350,
        cacheReadTokens: 4000,
        outputTokens: outTok,
        responseTokens: outTok,
        thinkingTokens: 100,
        ttftSec,
        streamingSec,
        durationSec,
        streamingTps,
        tps: Number((outTok / durationSec).toFixed(1)),
        costUSD: Number((sp.baseCost * (outTok / 500)).toFixed(5)),
        isPriced: true
      });
    }
  }
  return records;
}

function buildMultiStepAgentRecords() {
  const models = [
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', effort: 'High', stepCounts: [2, 6, 12, 18], dur: 4.2, tps: 170 },
    { name: 'Gemini 4 Helium (XHigh)', key: 'gemini-4-helium', effort: 'XHigh', stepCounts: [3, 8, 16], dur: 5.5, tps: 210 },
    { name: 'Gemini 4 Carbon (High)', key: 'gemini-4-carbon', effort: 'High', stepCounts: [2, 4, 10], dur: 3.1, tps: 130 }
  ];
  const records = [];
  let callSeq = 0;
  for (const m of models) {
    m.stepCounts.forEach((steps, sIdx) => {
      const cascadeId = `agent-${m.key}-sess-${sIdx}`;
      for (let step = 0; step < steps; step++) {
        records.push({
          callId: `ag-${++callSeq}`,
          source: 'desktop',
          accountScopeKey: 'acct_main',
          cascadeId,
          stepIndex: step + 1,
          model: m.name,
          modelKey: m.key,
          effort: m.effort,
          date: '2026-12-10',
          timestamp: Date.parse('2026-12-10T08:00:00Z') + callSeq * 1000,
          inputTokens: 1500,
          cacheReadTokens: 2500,
          cacheCreationTokens: 300,
          outputTokens: 400,
          ttftSec: 1.2,
          streamingSec: Number((400 / m.tps).toFixed(2)),
          durationSec: Number((m.dur + (step % 3) * 0.6).toFixed(2)),
          streamingTps: m.tps,
          tps: Number((400 / m.dur).toFixed(1)),
          costUSD: 0.0025,
          isPriced: true
        });
      }
    });
  }
  return records;
}

test('1. 多模型胜率擂台（Chromium 实测）：任意 2/3/4 款同场对比、N 条 KDE 分布与 P50 虚线、综合胜率榜、矩阵聚焦与准星悬浮卡', async (t) => {
  if (!findBrowserExecutable()) return t.skip('Chrome unavailable');
  const records = buildFourModelRecords();

  await withChrome(async (c) => {
    const ev = (s) => c.eval(s);
    await ev(`window.records=${JSON.stringify(records)};mount(records);view('matrix');`);
    await pause(160);

    // 校验导航标签升级为多模型胜率擂台
    const tabLabel = await ev(`q('[data-stage-view="matrix"]').textContent.trim()`);
    assert.equal(tabLabel, '多模型胜率擂台');

    // 默认 4 款全选同场
    const snap4 = await ev(`(() => ({
      selectedLen: cmp.getState().arenaSelectedIds.length,
      kdeLines: document.querySelectorAll('[data-kde-model]').length,
      p50Lines: document.querySelectorAll('[data-p50-model]').length,
      gradients: document.querySelectorAll('[data-msc-kde-svg] linearGradient').length,
      standingsRows: document.querySelectorAll('[data-msc-standing-id]').length,
      matrixCells: document.querySelectorAll('[data-spd-act="duel"]').length,
      hasH2h: !!q('[data-msc-h2h]'),
      pillBorder: getComputedStyle(q('.ag-msc-pill.is-selected')).borderColor,
      pillBg: getComputedStyle(q('.ag-msc-pill.is-selected')).backgroundColor
    }))()`);
    t.diagnostic('arena-4models: ' + JSON.stringify(snap4));
    assert.equal(snap4.selectedLen, 4);
    assert.equal(snap4.kdeLines, 4, '4 款参战时必须同场绘制 4 条 KDE 曲线');
    assert.equal(snap4.p50Lines, 4, '4 款参战时必须绘制 4 条 P50 中位竖向虚线');
    assert.equal(snap4.gradients, 4, '4 款参战时应具备 4 组渐变填充定义');
    assert.equal(snap4.standingsRows, 4, '4 款参战时应展示 4 行综合胜率领跑榜');
    assert.equal(snap4.matrixCells, 12, '4×4 矩阵非对角线应有 12 个胜率格');
    assert.equal(snap4.hasH2h, false);
    // 校验已选胶囊非亮紫色
    const parseRgb = (css) => (css.match(/\d+/g) || []).slice(0, 3).map(Number);
    const [br, bg, bb] = parseRgb(snap4.pillBorder);
    assert.equal(bb > 180 && br > 110 && bg < 130, false, `已选胶囊边框不得为亮紫色: ${snap4.pillBorder}`);

    // 快捷胶囊 Top 3 -> 3 款同场
    await ev(`click('[data-msc-arena-quick="top3"]')`);
    await pause(80);
    const snap3 = await ev(`(() => ({
      selectedLen: cmp.getState().arenaSelectedIds.length,
      kdeLines: document.querySelectorAll('[data-kde-model]').length,
      p50Lines: document.querySelectorAll('[data-p50-model]').length,
      standingsRows: document.querySelectorAll('[data-msc-standing-id]').length
    }))()`);
    t.diagnostic('arena-3models: ' + JSON.stringify(snap3));
    assert.deepEqual(snap3, { selectedLen: 3, kdeLines: 3, p50Lines: 3, standingsRows: 3 });

    // 快捷胶囊重置 2 款 -> 2 款 1v1 头对头卡片 + 2 条曲线
    await ev(`click('[data-msc-arena-quick="reset2"]')`);
    await pause(80);
    const snap2 = await ev(`(() => ({
      selectedLen: cmp.getState().arenaSelectedIds.length,
      kdeLines: document.querySelectorAll('[data-kde-model]').length,
      hasH2h: !!q('[data-msc-h2h]'),
      matrixCells: document.querySelectorAll('[data-spd-act="duel"]').length
    }))()`);
    t.diagnostic('arena-2models: ' + JSON.stringify(snap2));
    assert.deepEqual(snap2, { selectedLen: 2, kdeLines: 2, hasH2h: true, matrixCells: 2 });

    // 最少保留 2 款保护：尝试取消已选中的第 1 款，数量保持 2
    await ev(`q('.ag-msc-pill.is-selected').click()`);
    assert.equal(await ev(`cmp.getState().arenaSelectedIds.length`), 2, '最少必须保留 2 款模型');

    // 手动逐个勾选回 3 款、4 款
    await ev(`q('.ag-msc-pill:not(.is-selected)').click()`);
    assert.equal(await ev(`document.querySelectorAll('[data-kde-model]').length`), 3);
    await ev(`click('[data-msc-arena-quick="all"]')`);
    assert.equal(await ev(`document.querySelectorAll('[data-kde-model]').length`), 4);

    // 点击 N×N 矩阵任意格聚焦 2 款，再点同一格恢复 4 款同场
    const firstCellVal = await ev(`q('[data-spd-act="duel"]').getAttribute('data-val')`);
    await ev(`q('[data-spd-act="duel"][data-val="${firstCellVal}"]').click()`);
    await pause(60);
    const focusSnap = await ev(`(() => ({
      kdeLines: document.querySelectorAll('[data-kde-model]').length,
      hasBanner: !!q('[data-msc-focus-banner]'),
      pickedCount: document.querySelectorAll('[data-spd-act="duel"].is-picked').length
    }))()`);
    assert.equal(focusSnap.kdeLines, 2, '点击矩阵格应聚焦对应 2 款模型曲线');
    assert.equal(focusSnap.hasBanner, true, '聚焦态必须显示恢复全选提示横幅');
    assert.ok(focusSnap.pickedCount >= 1);

    await ev(`q('[data-spd-act="duel"][data-val="${firstCellVal}"]').click()`);
    await pause(60);
    assert.equal(await ev(`document.querySelectorAll('[data-kde-model]').length`), 4, '再次点击矩阵格应恢复全部 4 款同场');

    // 悬停 KDE 曲线图准星 -> 4 个交点圆点可见 + 悬浮卡列出 4 款 P50/P90
    const hoverSnap = await ev(`(() => {
      const svg = q('[data-msc-kde-svg]');
      const r = svg.getBoundingClientRect();
      svg.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * 0.48, clientY: r.top + r.height * 0.4, bubbles: true }));
      const tip = q('[data-spd-tooltip]');
      return {
        crosshairVisible: q('[data-msc-crosshair]').classList.contains('is-visible'),
        visibleDots: document.querySelectorAll('[data-msc-crosshair-dot].is-visible').length,
        tipOpen: tip.classList.contains('is-open'),
        tipText: tip.textContent
      };
    })()`);
    t.diagnostic('arena-hover: ' + JSON.stringify({ ...hoverSnap, tipTextLen: hoverSnap.tipText.length }));
    assert.equal(hoverSnap.crosshairVisible, true);
    assert.equal(hoverSnap.visibleDots, 4, '悬停准星必须同步显示全部 4 款模型交点圆点');
    assert.equal(hoverSnap.tipOpen, true);
    assert.match(hoverSnap.tipText, /P50/);
    assert.match(hoverSnap.tipText, /P90/);
  });
});

test('2. 任务耗时竞速（Chromium 实测）：从 50 tok 点播放 60fps 真实推进、不卡死、原地零 innerHTML 重建且游标不重叠', async (t) => {
  if (!findBrowserExecutable()) return t.skip('Chrome unavailable');
  const records = buildFourModelRecords();

  await withChrome(async (c) => {
    const ev = (s) => c.eval(s);
    await ev(`window.records=${JSON.stringify(records)};mount(records);view('crossover');`);
    await pause(180);

    // 拖至起点 50 tok
    await ev(`(() => {
      const inp = q('[data-range-key="crossTokens"]');
      inp.value = '50';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await pause(60);

    // 校验 50 tok 时扫描游标文字与左上角 Y 轴单位无像素重叠
    const overlapCheck = await ev(`(() => {
      const unitText = q('.ag-spd-chart > text');
      const scanText = q('[data-scan] text');
      const u = unitText.getBoundingClientRect();
      const s = scanText.getBoundingClientRect();
      const horizOverlap = Math.min(u.right, s.right) - Math.max(u.left, s.left);
      const vertOverlap = Math.min(u.bottom, s.bottom) - Math.max(u.top, s.top);
      return { uTop: u.top, uBottom: u.bottom, sTop: s.top, sBottom: s.bottom, overlap: horizOverlap > 0 && vertOverlap > 0 };
    })()`);
    t.diagnostic('race-50tok-overlap: ' + JSON.stringify(overlapCheck));
    assert.equal(overlapCheck.overlap, false, '50 tok 时游标文字不得与左上角 Y 轴单位文字重叠');

    // 记录起跑前快照并挂载 DOM 引用 + MutationObserver 验证播放期间零整块重建
    const beforeSnap = await ev(`(() => {
      window.__raceRowRefs = Array.from(document.querySelectorAll('[data-places] [data-row]'));
      window.__raceAddedNodes = 0;
      window.__raceMo = new MutationObserver((list) => {
        for (const m of list) {
          for (const n of m.addedNodes) {
            if (!window.__raceRowRefs.includes(n)) window.__raceAddedNodes += 1;
          }
        }
      });
      window.__raceMo.observe(q('[data-places]'), { childList: true });
      const scanTf = q('[data-scan]').getAttribute('transform') || '';
      const scanX = parseFloat((scanTf.match(/translate\\(([0-9.]+)/) || [])[1] || '0');
      const firstMarkX = parseFloat(q('[data-intersection]').getAttribute('cx') || '0');
      const rights = Array.from(document.querySelectorAll('[data-progress]')).map(el => parseFloat(el.style.getPropertyValue('--right')));
      const times = Array.from(document.querySelectorAll('[data-race-time]')).map(el => parseFloat(el.textContent));
      return {
        tokens: cmp.getState().crossTokens,
        inputVal: Number(q('[data-range-key="crossTokens"]').value),
        scanX,
        firstMarkX,
        rights,
        times
      };
    })()`);
    assert.equal(beforeSnap.tokens, 50);

    // 点击开始竞速，等待 450ms（中途注入一次常规 update 检验不被打断）
    await ev(`action('race')`);
    await pause(180);
    const midRunning = await ev(`(() => {
      const interacting = cmp.isInteracting();
      cmp.update({ records: window.records });
      return { interacting, stillRunning: cmp.getActiveDiagnostics().wfRaceRunning, hasRaf: cmp.getActiveDiagnostics().hasWfRaf };
    })()`);
    assert.equal(midRunning.interacting, true, '竞速播放期间 isInteracting 必须为 true');
    assert.equal(midRunning.stillRunning, true, '后台常规 update 不得中途终止竞速播放');
    assert.equal(midRunning.hasRaf, true);

    await pause(320); // 总计推进约 500ms

    const afterSnap = await ev(`(() => {
      window.__raceMo.disconnect();
      const scanTf = q('[data-scan]').getAttribute('transform') || '';
      const scanX = parseFloat((scanTf.match(/translate\\(([0-9.]+)/) || [])[1] || '0');
      const firstMarkX = parseFloat(q('[data-intersection]').getAttribute('cx') || '0');
      const rights = Array.from(document.querySelectorAll('[data-progress]')).map(el => parseFloat(el.style.getPropertyValue('--right')));
      const times = Array.from(document.querySelectorAll('[data-race-time]')).map(el => parseFloat(el.textContent));
      const sameRowNodes = window.__raceRowRefs.every(el => q('[data-places]').contains(el));
      return {
        tokens: cmp.getState().crossTokens,
        inputVal: Number(q('[data-range-key="crossTokens"]').value),
        outputVal: Number(q('[data-range-out="crossTokens"]').textContent),
        btnText: q('[data-spd-act="race"]').textContent.trim(),
        scanX,
        firstMarkX,
        rights,
        times,
        sameRowNodes,
        addedNodes: window.__raceAddedNodes
      };
    })()`);
    t.diagnostic('race-500ms-delta: ' + JSON.stringify({ before: beforeSnap, after: afterSnap }));

    assert.equal(afterSnap.btnText, '停止竞速');
    assert.ok(afterSnap.tokens > 200 && afterSnap.tokens < 4000, `500ms 后 targetTokens 应从 50 显著递增，实得 ${afterSnap.tokens}`);
    assert.equal(afterSnap.inputVal, afterSnap.tokens, '顶部滑块 value 必须与 targetTokens 实时同步');
    assert.equal(afterSnap.outputVal, afterSnap.tokens, '顶部 tok 读数必须与 targetTokens 实时同步');
    assert.ok(afterSnap.scanX > beforeSnap.scanX + 20, `左侧扫描游标 X 坐标必须显著右移: ${beforeSnap.scanX} -> ${afterSnap.scanX}`);
    assert.ok(afterSnap.firstMarkX > beforeSnap.firstMarkX + 20, '折线交点圆点必须同步右移');
    assert.ok(afterSnap.rights.some((r, idx) => r < beforeSnap.rights[idx] - 1), '右侧模型进度条宽度必须动态增长（--right 减小）');
    assert.ok(afterSnap.times.some((tm, idx) => tm > beforeSnap.times[idx] + 0.3), '右侧模型耗时读数必须动态递增');
    assert.equal(afterSnap.sameRowNodes, true, '播放期间右侧行 DOM 必须原地复用不被销毁');
    assert.equal(afterSnap.addedNodes, 0, '播放期间不得重写 places.innerHTML 新建 DOM 节点');

    // 点击停止 -> 暂停成功
    await ev(`action('race')`);
    assert.equal(await ev(`cmp.getActiveDiagnostics().wfRaceRunning`), false);

    // 在终点 4000 tok 点击开始播放 -> 自动重置回 50 tok 重新起跑
    await ev(`(() => {
      const inp = q('[data-range-key="crossTokens"]');
      inp.value = '4000';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.equal(await ev(`cmp.getState().crossTokens`), 4000);
    await ev(`action('race')`);
    await pause(350);
    const replaySnap = await ev(`(() => ({
      tokens: cmp.getState().crossTokens,
      running: cmp.getActiveDiagnostics().wfRaceRunning
    }))()`);
    t.diagnostic('race-replay-from-4000: ' + JSON.stringify(replaySnap));
    assert.equal(replaySnap.running, true);
    assert.ok(replaySnap.tokens >= 50 && replaySnap.tokens < 1500, `终点 4000 重播应重置回 50 重新推进，实得 ${replaySnap.tokens}`);
  });
});

test('3. Agent 多步会话滑块（Chromium 实测）：2→15 连续滑动 input 节点引用全程不变、零重建且无滞后 transition', async (t) => {
  if (!findBrowserExecutable()) return t.skip('Chrome unavailable');
  const records = buildMultiStepAgentRecords();

  await withChrome(async (c) => {
    const ev = (s) => c.eval(s);
    await ev(`window.records=${JSON.stringify(records)};mount(records);view('agent');`);
    await pause(150);

    const sweep = await ev(`(() => {
      const slider = q('[data-range-key="agentMin"]');
      const initRows = Array.from(document.querySelectorAll('[data-agent-row]'));
      const barFill = q('.ag-msc-agent-sessions .ag-spd-bar-fill');
      const barTransDur = barFill ? getComputedStyle(barFill).transitionDuration : '0s';
      const maxAttr = Number(slider.getAttribute('max'));
      const trace = [];
      let allSameSliderRef = true;
      let allSameRowRefs = true;

      for (let v = 2; v <= 15; v++) {
        slider.value = String(v);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        const curSlider = q('[data-range-key="agentMin"]');
        if (curSlider !== slider) allSameSliderRef = false;
        const curRows = Array.from(document.querySelectorAll('[data-agent-row]'));
        if (curRows.length !== initRows.length || curRows.some((el, idx) => el !== initRows[idx])) {
          allSameRowRefs = false;
        }
        const visibleRows = curRows.filter(el => el.style.display !== 'none').length;
        trace.push({
          v,
          out: q('[data-range-out="agentMin"]').textContent.trim(),
          pct: parseFloat(slider.style.getPropertyValue('--pct')),
          visibleRows,
          summary: q('[data-agent-summary]').textContent.trim()
        });
      }
      return { maxAttr, barTransDur, allSameSliderRef, allSameRowRefs, first: trace[0], mid: trace[6], last: trace[trace.length - 1] };
    })()`);

    t.diagnostic('agent-slider-sweep: ' + JSON.stringify(sweep));
    assert.ok(sweep.maxAttr >= 15, `Agent 最少步骤滑块最大值应至少为 15，实得 ${sweep.maxAttr}`);
    assert.equal(sweep.barTransDur, '0s', 'Agent 区间条不得叠加滞后 CSS transition');
    assert.equal(sweep.allSameSliderRef, true, '连续滑动 2→15 期间 <input type="range"> 必须始终是同一个 DOM 实例');
    assert.equal(sweep.allSameRowRefs, true, '连续滑动期间模型行 DOM 必须原地复用不被重建');
    assert.equal(sweep.first.out, '≥ 2');
    assert.equal(sweep.last.out, '≥ 15');
    assert.ok(sweep.last.pct > sweep.mid.pct && sweep.mid.pct > sweep.first.pct, '滑块 --pct 必须实时递增');
    assert.ok(sweep.first.visibleRows === 3 && sweep.last.visibleRows === 2, `阈值升至 15 时可见模型行应从 3 降至 2，实得 ${sweep.first.visibleRows} -> ${sweep.last.visibleRows}`);

    // 真实鼠标拖动并在拖拽中途注入后台 update，确认不重建滑块且不断触
    await ev(`window.__dragSlider = q('[data-range-key="agentMin"]'); void 0`);
    let midDragState = null;
    await pointer(c, '[data-range-key="agentMin"]', 0.2, 0.75, async () => {
      midDragState = await ev(`(() => {
        const interacting = cmp.isInteracting();
        cmp.update({ records: window.records });
        return {
          interacting,
          sameNode: q('[data-range-key="agentMin"]') === window.__dragSlider
        };
      })()`);
    });
    assert.equal(midDragState.interacting, true, '拖动 Agent 滑块期间 isInteracting 必须为 true');
    assert.equal(midDragState.sameNode, true, '拖动中途收到后台 update 不得重建滑块');
  });
});

test('4. 21 国语言扩展词条表 scripts/i18n-extra-module-d.json 完整性与静态合规校验', () => {
  const srcPath = path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js');
  const dictPath = path.join(ROOT, 'scripts', 'i18n-extra-module-d.json');
  const src = fs.readFileSync(srcPath, 'utf8');
  const dict = JSON.parse(fs.readFileSync(dictPath, 'utf8'));

  // 源码与扩展词条文件禁止出现禁用词与紫色字面量
  for (const [label, content] of [['model-speed-compare.js', src], ['i18n-extra-module-d.json', JSON.stringify(dict)]]) {
    assert.doesNotMatch(content, /驾驶舱|全景驾驶舱|cockpit|圣诞/i, `${label} 不得包含禁用词`);
    assert.doesNotMatch(content, /#8b5cf6|#a855f7|#7c3aed|#9333ea|rgb\(\s*139\s*,\s*92\s*,\s*246\s*\)/i, `${label} 不得包含紫色字面量`);
  }

  // 源码中全部 t('msc.xxx', ...) 键必须在扩展词条文件中逐一登记
  const usedKeys = new Set([...src.matchAll(/\bt\(\s*'(msc\.[a-zA-Z0-9_.-]+)'/g)].map((m) => m[1]));
  assert.ok(usedKeys.size >= 15, `应提取到新增 msc.* 键，实得 ${usedKeys.size}`);
  for (const k of usedKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(dict, k), `scripts/i18n-extra-module-d.json 缺少键 ${k}`);
  }

  const allLangCodes = PANEL_LANGUAGES.map((l) => l.code);
  assert.equal(allLangCodes.length, 21);

  for (const [key, entry] of Object.entries(dict)) {
    assert.ok(entry && typeof entry === 'object', `${key} 必须是语言对象`);
    const refPh = extractPlaceholders(entry.en).join(',');
    for (const code of allLangCodes) {
      const val = entry[code];
      assert.equal(typeof val, 'string', `${key}[${code}] 必须是字符串`);
      assert.ok(val.trim().length > 0, `${key}[${code}] 不得为空`);
      assert.doesNotMatch(val, /[()（）]/, `${key}[${code}] 禁止包含中英文括号: ${val}`);
      assert.equal(extractPlaceholders(val).join(','), refPh, `${key}[${code}] 占位符与英文基准不一致`);
      if (!['zh-CN', 'zh-TW', 'ja'].includes(code)) {
        assert.doesNotMatch(val, /[\u4e00-\u9fff]/, `${key}[${code}] 存在中文残留: ${val}`);
      }
    }
  }
});
