// =========================================================================
// 模块: 完整会话监控面板（像素布局引擎、预设客制化、下钻筛选、主干四卡与详情抽屉）
// =========================================================================
(function (rootScope) {
  const FULL_PANEL_STORAGE_KEY = 'ag_full_panel_layout_v1';
  const FSP_GAP = 10;
  const FSP_ROW_H = 19;
  const FSP_STRIP_H = 44;
  const FSP_HYSTERESIS_PX = 16;
  const FSP_SNAP_PX = 14;
  const FSP_SNAP_STOPS_24 = [6, 8, 10, 12, 14, 16, 18, 24];
  const FSP_KPI_BRUSH_SET = new Set([0, 1, 2, 3, 4, 6]);
  const FSP_WIN_KINDS = new Set(['range', 'trange', 'srange', 'mrange', 'fset']);
  const FSP_TIME_WIN_KINDS = new Set(['range', 'trange', 'srange']);
  const FSP_RANK_MAP = {
    range: 1, trange: 1, srange: 1, mrange: 1, fset: 1, prompt: 1, flag: 1,
    model: 1, tool: 1, ev: 1, agent: 1, cat: 1, tok: 1, phase: 1, prog: 1, q: 1,
    req: 2, file: 2, cmd: 2, inj: 2,
    step: 3
  };
  const FSP_TARGET_CARD_OF = {
    req: 'request-cost',
    range: 'trend-pulse',
    trange: 'execution-trace',
    srange: 'context-events',
    mrange: 'context-inspector',
    fset: 'file-radar',
    prompt: 'overview-kpi',
    flag: 'request-cost',
    model: 'token-breakdown',
    tool: 'execution-trace',
    ev: 'context-events',
    agent: 'agent-collab',
    cat: 'context-inspector',
    inj: 'context-inspector',
    tok: 'token-breakdown',
    phase: 'timing-speed',
    prog: 'command-audit',
    q: 'request-cost',
    file: 'file-radar',
    cmd: 'command-audit',
    step: 'execution-trace'
  };

  const FULL_PANEL_CARD_META = Object.freeze([
    { id: 'overview-kpi', titleKey: 'session.widget.overviewKpi', defaultSpan24: 24, defaultWeight: 1.0 },
    { id: 'request-cost', titleKey: 'session.widget.requestCost', defaultSpan24: 14, defaultWeight: 2.6 },
    { id: 'trend-pulse', titleKey: 'session.widget.trendPulse', defaultSpan24: 10, defaultWeight: 1.8 },
    { id: 'execution-trace', titleKey: 'session.widget.executionTrace', defaultSpan24: 14, defaultWeight: 2.2 },
    { id: 'token-breakdown', titleKey: 'session.widget.tokenBreakdown', defaultSpan24: 10, defaultWeight: 1.3 },
    { id: 'timing-speed', titleKey: 'session.widget.timingSpeed', defaultSpan24: 12, defaultWeight: 1.4 },
    { id: 'context-inspector', titleKey: 'session.widget.contextInspector', defaultSpan24: 12, defaultWeight: 1.4 },
    { id: 'context-events', titleKey: 'session.widget.contextEvents', defaultSpan24: 12, defaultWeight: 1.3 },
    { id: 'file-radar', titleKey: 'session.widget.fileRadar', defaultSpan24: 12, defaultWeight: 1.4 },
    { id: 'command-audit', titleKey: 'session.widget.commandAudit', defaultSpan24: 12, defaultWeight: 1.4 },
    { id: 'agent-collab', titleKey: 'session.widget.agentCollab', defaultSpan24: 12, defaultWeight: 1.0 },
    { id: 'tech-drawer', titleKey: 'session.widget.techDrawer', defaultSpan24: 24, defaultWeight: 0.5 }
  ]);

  const FULL_PANEL_BUILTIN_PRESETS = Object.freeze({
    panorama: {
      id: 'panorama',
      nameKey: 'fsp.preset.panorama',
      descKey: 'fsp.preset.panoramaDesc',
      builtin: true,
      useTemplate: true,
      items: [
        ['overview-kpi', 24, 1.0],
        ['request-cost', 14, 2.6],
        ['trend-pulse', 10, 1.8],
        ['execution-trace', 14, 2.2],
        ['token-breakdown', 10, 1.3],
        ['timing-speed', 12, 1.4],
        ['context-inspector', 12, 1.4],
        ['context-events', 12, 1.3],
        ['file-radar', 12, 1.4],
        ['command-audit', 12, 1.4],
        ['agent-collab', 12, 1.0],
        ['tech-drawer', 24, 0.5]
      ]
    },
    triad: {
      id: 'triad',
      nameKey: 'fsp.preset.triad',
      descKey: 'fsp.preset.triadDesc',
      builtin: true,
      useTemplate: false,
      items: [
        ['overview-kpi', 24, 0.62],
        ['request-cost', 14, 2.5],
        ['trend-pulse', 10, 2.5]
      ]
    },
    debug: {
      id: 'debug',
      nameKey: 'fsp.preset.debug',
      descKey: 'fsp.preset.debugDesc',
      builtin: true,
      useTemplate: false,
      items: [
        ['overview-kpi', 24, 0.55],
        ['execution-trace', 14, 2.2],
        ['command-audit', 10, 2.2],
        ['file-radar', 12, 1.8],
        ['context-events', 12, 1.8]
      ]
    },
    cost_perf: {
      id: 'cost_perf',
      nameKey: 'fsp.preset.costPerf',
      descKey: 'fsp.preset.costPerfDesc',
      builtin: true,
      useTemplate: false,
      items: [
        ['overview-kpi', 24, 0.55],
        ['token-breakdown', 12, 1.7],
        ['timing-speed', 12, 1.7],
        ['request-cost', 24, 2.3]
      ]
    }
  });

  function resolveOverviewTwoRow(w, prevTwoRow) {
    const width = Number(w) || 0;
    if (typeof prevTwoRow === 'boolean') {
      if (prevTwoRow && width < 1120 + FSP_HYSTERESIS_PX) return true;
      if (!prevTwoRow && width >= 1120 - FSP_HYSTERESIS_PX) return false;
    }
    return width < 1120;
  }

  function computeOverviewRequiredMinH(w, opts = {}) {
    const width = Number(w) || 0;
    const twoRow = resolveOverviewTwoRow(width, opts?.prevOvTwoRow);
    if (!twoRow) return opts && opts.includePstrip ? 178 : 156;
    // 单调不增：宽度变宽时最小高度绝不反跳上涨，杜绝 920px 附近滚动条乒乓死循环
    if (width < 560) return 212;
    return 208;
  }

  function resolveGrid24WidthBand(width, prevBand) {
    const w = Number(width) || 0;
    if (prevBand === 'narrow') {
      if (w < 600 + FSP_HYSTERESIS_PX) return 'narrow';
    } else if (prevBand === 'mid') {
      if (w >= 600 - FSP_HYSTERESIS_PX && w < 920 + FSP_HYSTERESIS_PX) return 'mid';
    } else if (prevBand === 'wide') {
      if (w >= 920 - FSP_HYSTERESIS_PX && w < 1200 + FSP_HYSTERESIS_PX) return 'wide';
    } else if (prevBand === 'full') {
      if (w >= 1200 - FSP_HYSTERESIS_PX) return 'full';
    }
    if (w < 600) return 'narrow';
    if (w < 920) return 'mid';
    if (w < 1200) return 'wide';
    return 'full';
  }

  const PAN_TEMPLATE_DEFS = {
    S: {
      min: 0,
      ovh: (w) => computeOverviewRequiredMinH(w),
      mode: 'sum',
      stack: [['request-cost', 273], ['trend-pulse', 206]],
      sum: ['execution-trace', 'token-breakdown', 'timing-speed', 'context-inspector', 'context-events', 'file-radar', 'command-audit', 'agent-collab', 'tech-drawer']
    },
    M: {
      min: 600,
      ovh: (w) => computeOverviewRequiredMinH(w),
      mode: 'tab',
      rows: [
        [['request-cost', 254]],
        [['trend-pulse', 226]],
        [['execution-trace', 186]],
        [['token-breakdown', 248], ['timing-speed', 224]],
        [['context-inspector', 206], ['context-events', 206]],
        [['file-radar', 206], ['command-audit', 206]],
        [['agent-collab', 124]],
        [['tech-drawer', 36]]
      ]
    },
    L: {
      min: 920,
      ovh: (w) => computeOverviewRequiredMinH(w),
      mode: 'tab',
      colsv: [
        [['request-cost', -330], ['trend-pulse', 226], ['execution-trace', 186], ['agent-collab', 124]],
        [['token-breakdown', 248], ['timing-speed', 224], ['context-inspector', 206], ['context-events', -206], ['file-radar', 206], ['command-audit', 206]]
      ]
    },
    XL: {
      min: 1320,
      ovh: (w) => computeOverviewRequiredMinH(w),
      mode: 'both',
      colsv: [
        [['request-cost', -270], ['trend-pulse', 226], ['execution-trace', 186], ['agent-collab', 296]],
        [['token-breakdown', 290], ['timing-speed', 312], ['context-inspector', -306]],
        [['file-radar', 296], ['command-audit', 296], ['context-events', -246], ['tech-drawer', 36]]
      ]
    },
    XXL: {
      min: 1760,
      ovh: (w) => computeOverviewRequiredMinH(w),
      mode: 'both',
      colsv: [
        [['request-cost', -500], ['agent-collab', 310]],
        [['trend-pulse', 226], ['execution-trace', 186], ['context-events', -246]],
        [['token-breakdown', 290], ['timing-speed', 312], ['context-inspector', -246]],
        [['file-radar', 296], ['command-audit', -296], ['tech-drawer', 36]]
      ]
    }
  };

  const PAN_TIER_ORDER = ['S', 'M', 'L', 'XL', 'XXL'];
  const PAN_COL_SPECS = {
    S: { mins: [0], shares: [1] },
    M: { mins: [0, 0], shares: [1, 1] },
    L: { mins: [570, 290], shares: [1.9, 1] },
    XL: { mins: [570, 320, 320], shares: [1.8, 1, 1] },
    XXL: { mins: [590, 400, 310, 310], shares: [1.88, 1.32, 1, 1] }
  };

  const FSP_FLEX_CARDS = new Set(['request-cost', 'context-events', 'context-inspector', 'file-radar', 'command-audit']);
  const FSP_WEIGHTS = {
    'request-cost': 3,
    'execution-trace': 3,
    'trend-pulse': 0.8,
    'context-events': 2,
    'context-inspector': 2,
    'file-radar': 1.3,
    'command-audit': 1.7
  };

  function toggleCls(el, cls, force) {
    if (!el || !el.classList) return;
    if (force) {
      if (typeof el.classList.add === 'function') el.classList.add(cls);
    } else if (typeof el.classList.remove === 'function') {
      el.classList.remove(cls);
    }
  }

  function clampNum(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * 抗离群值双段自适应动态比例函数：
   * 存在极端离群峰值时将 P90 内常规区间展开至 [0.16, 0.80]，超限离群软压缩至 [0.80, 1.00]。
   */
  function computeSortedP90(sortedPosVals) {
    if (!Array.isArray(sortedPosVals) || !sortedPosVals.length) return 0;
    const idx = Math.min(sortedPosVals.length - 1, Math.max(0, Math.floor((sortedPosVals.length - 1) * 0.9)));
    const val = Number(sortedPosVals[idx]);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }

  function computeRobustPulseRatio(val, sortedPosVals) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return 0;
    if (!Array.isArray(sortedPosVals) || !sortedPosVals.length) return 0;
    const len = sortedPosVals.length;
    const maxV = Number(sortedPosVals[len - 1]);
    if (!Number.isFinite(maxV) || maxV <= 0) return 0;
    const p90 = computeSortedP90(sortedPosVals);
    if (len >= 4 && p90 > 0 && maxV > p90 * 1.4) {
      if (num <= p90) {
        return 0.16 + 0.64 * Math.pow(clampNum(num / p90, 0, 1), 0.68);
      }
      const denom = Math.max(1e-6, Math.log1p(maxV - p90));
      return clampNum(0.80 + 0.20 * (Math.log1p(num - p90) / denom), 0.80, 1);
    }
    return clampNum(0.15 + 0.85 * Math.pow(clampNum(num / maxV, 0, 1), 0.72), 0.15, 1);
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatTokK(tokens) {
    const n = Number(tokens) || 0;
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return String(Math.round(n));
  }

  function formatTokM(tokens) {
    const n = Number(tokens) || 0;
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return String(Math.round(n));
  }

  function fspFiniteNum(v) {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function fspArrMin(arr, fallback = Infinity) {
    let m = fallback;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v < m) m = v;
    }
    return m;
  }

  function fspArrMax(arr, fallback = -Infinity) {
    let m = fallback;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v > m) m = v;
    }
    return m;
  }

  function formatHms(sec) {
    const n = fspFiniteNum(sec);
    if (n === null) return '—';
    const s = Math.max(0, Math.round(n));
    if (s >= 3600) {
      const hh = Math.floor(s / 3600);
      const mm = Math.floor((s % 3600) / 60);
      const ss = s % 60;
      return `${hh}h${String(mm).padStart(2, '0')}m${String(ss).padStart(2, '0')}s`;
    }
    if (s >= 60) {
      const mm = Math.floor(s / 60);
      const ss = s % 60;
      return `${mm}m${String(ss).padStart(2, '0')}s`;
    }
    return `${n.toFixed(1)}s`;
  }

  function formatClock(tsMs) {
    const n = fspFiniteNum(tsMs);
    if (n === null || n <= 0) return '—';
    const ms = n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    const dt = new Date(ms);
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
  }

  function formatRelSec(relSec, nowLabel) {
    const d = Math.round(Number(relSec) || 0);
    if (d >= 0) return nowLabel || 'now';
    if (d <= -60) return `${(d / 60).toFixed(1)}m`;
    return `${d}s`;
  }

  function formatUsd(val, digits = 2) {
    const n = fspFiniteNum(val);
    if (n === null) return null;
    return `≈$${n.toFixed(digits)}`;
  }

  function pickPanoramaTier(width, prevTier) {
    let idx = PAN_TIER_ORDER.length - 1;
    while (idx > 0 && width < PAN_TEMPLATE_DEFS[PAN_TIER_ORDER[idx]].min) idx--;
    if (prevTier && PAN_TIER_ORDER.includes(prevTier)) {
      const prevIdx = PAN_TIER_ORDER.indexOf(prevTier);
      if (idx === prevIdx + 1 && width < PAN_TEMPLATE_DEFS[PAN_TIER_ORDER[idx]].min + FSP_HYSTERESIS_PX) {
        idx = prevIdx;
      } else if (idx === prevIdx - 1 && width >= PAN_TEMPLATE_DEFS[prevTier].min - FSP_HYSTERESIS_PX) {
        idx = prevIdx;
      }
    }
    return PAN_TIER_ORDER[idx];
  }

  function solvePanColumns(tier, customShares, fullW) {
    const spec = PAN_COL_SPECS[tier] || PAN_COL_SPECS.S;
    const n = spec.shares.length;
    const avail = Math.max(200, fullW - FSP_GAP * (n - 1));
    if (n === 1) return [avail];
    const sh = Array.isArray(customShares) && customShares.length === n ? [...customShares] : [...spec.shares];
    const mins = Array.isArray(customShares) && customShares.length === n ? sh.map(() => 240) : [...spec.mins];
    const out = new Array(n).fill(0);
    const locked = new Array(n).fill(false);
    let rem = avail;
    for (let pass = 0; pass < n; pass++) {
      let shSum = 0;
      for (let i = 0; i < n; i++) if (!locked[i]) shSum += sh[i];
      shSum = shSum || 1;
      let changedLock = false;
      for (let i = 0; i < n; i++) {
        if (locked[i]) continue;
        const cand = rem * (sh[i] / shSum);
        if (cand < mins[i]) {
          out[i] = mins[i];
          locked[i] = true;
          rem = Math.max(0, rem - mins[i]);
          changedLock = true;
          break;
        }
        out[i] = cand;
      }
      if (!changedLock) break;
    }
    const outSum = out.reduce((a, b) => a + b, 0);
    if (outSum > avail + 0.5 && outSum > 0) {
      const scale = avail / outSum;
      for (let i = 0; i < n; i++) out[i] = out[i] * scale;
    }
    return out;
  }

  function computeCardTier(id, w, h, mode) {
    if (mode === 'fs') return 'FS';
    if (mode === 'sum') return 'XS';
    if (id === 'overview-kpi') {
      const twoRow = w < 1120;
      return h >= (twoRow ? 310 : 242) ? 'XL' : (h >= (twoRow ? 256 : 192) ? 'L' : ((w < 560 || h < 122) ? 'S' : 'M'));
    }
    if (id === 'request-cost') {
      return ((w >= 880 && h >= 360) || w >= 1020) ? 'XL' : ((w >= 650 || h >= 360) ? 'L' : (w < 430 ? 'S' : 'M'));
    }
    if (id === 'trend-pulse') {
      return (w >= 680 && h >= 380) ? 'XL' : ((h >= 275 || w >= 600) ? 'L' : ((h < 200 || w < 370) ? 'S' : 'M'));
    }
    if (id === 'execution-trace') {
      return (w >= 740 && h >= 390) ? 'XL' : ((h >= 285 || w >= 620) ? 'L' : (h < 215 ? 'S' : 'M'));
    }
    if (id === 'agent-collab') {
      return (w >= 760 && h >= 235) ? 'XL' : ((w >= 640 || h >= 175) ? 'L' : (w < 480 ? 'S' : 'M'));
    }
    if (id === 'tech-drawer') {
      return (w >= 680 && h >= 195) ? 'XL' : (h >= 84 ? 'L' : 'S');
    }
    if (w >= 680 && h >= 295) return 'XL';
    if (h >= 310 || (mode === 'both' && w >= 450)) return 'L';
    if (mode === 'both' || h >= 248) return 'M';
    return 'S';
  }

  function defaultCardMinH(id, totalCards, w, ovOpts = null) {
    if (id === 'overview-kpi') {
      const reqMin = computeOverviewRequiredMinH(w, ovOpts || {});
      return totalCards <= 5 ? Math.max(reqMin, 198) : reqMin;
    }
    if (id === 'tech-drawer') return totalCards <= 5 ? 190 : 42;
    if (id === 'agent-collab') return totalCards <= 5 ? (w >= 1000 ? 548 : 460) : 220;
    if (id === 'request-cost') return totalCards <= 5 ? 320 : 260;
    if (id === 'trend-pulse') return totalCards <= 5 ? 290 : 226;
    if (id === 'execution-trace') return totalCards <= 5 ? 280 : 210;
    return totalCards <= 5 ? 260 : 210;
  }

  function packGrid24Rows(visCards, width, prevBand = null) {
    const band = resolveGrid24WidthBand(width, prevBand);
    const rows = [];
    let curRow = [];
    let acc = 0;
    for (const cfg of visCards) {
      let sp = clampNum(Math.round(cfg.span24 || 12), 6, 24);
      if (band === 'narrow') sp = 24;
      else if (band === 'mid') sp = sp >= 18 ? 24 : 12;
      else if (band === 'wide' && sp < 8) sp = 8;
      if (acc + sp > 24 && curRow.length) {
        rows.push(curRow);
        curRow = [];
        acc = 0;
      }
      curRow.push({ cfg, sp });
      acc += sp;
      if (acc === 24) {
        rows.push(curRow);
        curRow = [];
        acc = 0;
      }
    }
    if (curRow.length) rows.push(curRow);
    for (const row of rows) {
      const sum = row.reduce((a, x) => a + x.sp, 0);
      if (sum !== 24) {
        let rem = 24;
        row.forEach((x, idx) => {
          if (idx === row.length - 1) x.sp = Math.max(4, rem);
          else {
            x.sp = Math.max(4, Math.round((x.sp / sum) * 24));
            rem -= x.sp;
          }
        });
      }
    }
    return rows;
  }

  function openSummaryHeight(id) {
    if (id === 'execution-trace') return 300;
    if (id === 'agent-collab') return 140;
    if (id === 'tech-drawer') return 230;
    return 330;
  }

  function estimateCardCap(id, mode, counts) {
    const reqN = Math.max(8, counts.req || 0);
    const stepN = Math.max(10, counts.step || 0);
    const evN = Math.max(4, counts.ev || 0);
    const srcN = Math.max(6, counts.src || 0);
    const fileN = Math.max(6, counts.file || 0);
    const cmdN = Math.max(6, counts.cmd || 0);
    if (id === 'trend-pulse') return 390;
    if (id === 'execution-trace') return 186 + 13 + FSP_ROW_H * (stepN + 1);
    const map = {
      'request-cost': Math.min(80, reqN),
      'context-events': evN,
      'context-inspector': srcN,
      'file-radar': fileN,
      'command-audit': cmdN
    };
    const second = { 'context-inspector': 9, 'file-radar': 9, 'command-audit': 5 };
    if (!map[id]) return 0;
    const hasStrip = id !== 'request-cost';
    return 46 + (hasStrip ? FSP_STRIP_H : 0) + FSP_ROW_H * (map[id] + 1) + (mode === 'both' && second[id] ? 13 + FSP_ROW_H * second[id] : 0);
  }

  /**
   * 纯函数像素布局计算器：不读写 DOM，输出每张可见卡片的绝对坐标与尺寸档位。
   */
  function computeFullPanelLayout(opts = {}) {
    const w = Math.max(260, Number(opts.width) || 360);
    const vh = Math.max(320, Number(opts.availHeight) || 640);
    const presetId = opts.presetId || 'panorama';
    const forceGrid = Boolean(opts.forceGrid);
    const cardsCfg = Array.isArray(opts.cardsCfg) ? opts.cardsCfg : [];
    const panColShares = opts.panColShares || {};
    const panCardH = opts.panCardH || {};
    const openSummaryId = opts.openSummaryId || null;
    const fsId = opts.fsId || null;
    const hasSubagentActivity = Boolean(opts.hasSubagentActivity);
    const explicitAgentVis = Boolean(opts.explicitAgentVis);
    const counts = opts.ledgerCounts || { req: 24, step: 48, ev: 8, src: 12, file: 12, cmd: 12 };
    const isRtl = Boolean(opts.isRtl);

    const boxes = {};
    const placeBox = (id, x, y, cw, ch, extra) => {
      const rw = Math.max(120, Math.round(cw));
      const rh = Math.max(36, Math.round(ch));
      const rx = isRtl ? Math.max(0, Math.round(w - x - rw)) : Math.round(x);
      const ry = Math.round(y);
      boxes[id] = { id, x: rx, y: ry, w: rw, h: rh, ...extra };
      return ry + rh;
    };

    if (fsId) {
      const fh = Math.max(460, Math.round(vh));
      placeBox(fsId, 0, 0, w, fh, { colIdx: 0, rowIdx: 0, mode: 'fs', cardMode: 'fs', tier: 'FS' });
      return { tier: opts.prevTier || pickPanoramaTier(w, null), boxes, gridHeight: fh, panColWidths: [w] };
    }

    const tier = pickPanoramaTier(w, opts.prevTier || null);
    const grid24Band = resolveGrid24WidthBand(w, opts.prevGrid24Band || null);
    const ovTwoRow = resolveOverviewTwoRow(w, opts.prevOvTwoRow);
    const ovOpts = { prevOvTwoRow: ovTwoRow };
    const hideAgentAuto = presetId === 'panorama' && !forceGrid && !hasSubagentActivity && !explicitAgentVis;

    if (presetId === 'panorama' && !forceGrid) {
      const t0 = PAN_TEMPLATE_DEFS[tier];
      const filterAgent = (arr) => arr.filter((entry) => {
        const cid = Array.isArray(entry) ? entry[0] : entry;
        return !(hideAgentAuto && cid === 'agent-collab');
      });
      const baseH = (id, rawH, m) => {
        if (panCardH[id] != null) return panCardH[id];
        return FSP_FLEX_CARDS.has(id)
          ? Math.min(Math.abs(rawH), Math.max(100, estimateCardCap(id, m, counts)))
          : Math.abs(rawH);
      };
      const fillExtra = (items, extra, mode) => {
        const add = items.map(() => 0);
        const logMin = 13 + FSP_ROW_H * 4;
        const run = (banIdx) => {
          add.fill(0);
          let left = extra;
          let act = items
            .map((_, i) => i)
            .filter((i) => i !== banIdx && FSP_WEIGHTS[items[i][0]] && panCardH[items[i][0]] == null);
          while (left > 0.5 && act.length) {
            const sw = act.reduce((s, i) => s + FSP_WEIGHTS[items[i][0]], 0);
            const nx = [];
            let used = 0;
            for (const i of act) {
              const id = items[i][0];
              const room = Math.max(0, estimateCardCap(id, mode, counts) - Math.abs(items[i][1]) - add[i]);
              const give = Math.min(room, (left * FSP_WEIGHTS[id]) / sw);
              add[i] += give;
              used += give;
              if (room - give > 0.5) nx.push(i);
            }
            left -= used;
            if (used < 0.5) break;
            act = nx;
          }
        };
        run(-1);
        const traceIdx = items.findIndex((x) => x[0] === 'execution-trace');
        if (traceIdx >= 0 && add[traceIdx] > 0 && add[traceIdx] < logMin) run(traceIdx);
        const out = items.map((x, i) => Math.abs(x[1]) + Math.floor(add[i]));
        const remFrac = add.reduce((s, v) => s + (v - Math.floor(v)), 0);
        const firstPos = add.findIndex((v) => v > 0);
        if (firstPos >= 0) out[firstPos] += Math.round(remFrac);
        return out;
      };

      const ws = solvePanColumns(tier, panColShares[tier], w);
      const colX = [];
      let accX = 0;
      for (const cw of ws) { colX.push(accX); accX += cw + FSP_GAP; }
      const fullW = ws.reduce((a, b) => a + b, 0) + FSP_GAP * (ws.length - 1);
      let maxBottom = 0;

      const put = (id, c, sp, y, h, m) => {
        const cw = ws.slice(c, c + sp).reduce((a, b) => a + b, 0) + FSP_GAP * (sp - 1);
        const cx = colX[c] || 0;
        const cTier = computeCardTier(id, cw, h, m);
        const bot = placeBox(id, cx, y, cw, h, {
          col: c,
          colIdx: c,
          sp,
          numCols: ws.length,
          rowLen: sp === ws.length ? 1 : ws.length,
          mode: 'pan',
          cardMode: m,
          tier: cTier
        });
        if (bot > maxBottom) maxBottom = bot;
      };

      const minOvH = computeOverviewRequiredMinH(fullW, ovOpts);
      const oh = Math.max(minOvH, panCardH['overview-kpi'] || computeOverviewRequiredMinH(fullW, ovOpts));
      put('overview-kpi', 0, ws.length, 0, oh, t0.mode === 'sum' ? 'tab' : t0.mode);
      let y = oh + FSP_GAP;

      if (t0.stack) {
        const stack = t0.stack.map(([id, h]) => [id, baseH(id, h, 'tab')]);
        const sums = filterAgent(t0.sum);
        const sumHs = sums.map((id) => (openSummaryId === id ? openSummaryHeight(id) : 38));
        const stackNeed = stack.reduce((s, x) => s + x[1] + FSP_GAP, 0);
        const sumNeed = sumHs.reduce((s, x) => s + x + FSP_GAP, -FSP_GAP);
        const hs = fillExtra(stack, Math.max(0, vh - y - stackNeed - sumNeed), 'tab');
        for (let k = 0; k < stack.length; k++) {
          put(stack[k][0], 0, 1, y, hs[k], 'tab');
          y += hs[k] + FSP_GAP;
        }
        for (let k = 0; k < sums.length; k++) {
          put(sums[k], 0, 1, y, sumHs[k], 'sum');
          y += sumHs[k] + FSP_GAP;
        }
      } else if (t0.rows) {
        const rows = t0.rows.map((r) => filterAgent(r)).filter((r) => r.length > 0);
        const lead = rows.map((r) => r.reduce((a, b) => (estimateCardCap(b[0], t0.mode, counts) > estimateCardCap(a[0], t0.mode, counts) ? b : a)));
        const rowBaseNeed = rows.reduce((s, r) => s + Math.abs(r[0][1]) + FSP_GAP, -FSP_GAP);
        const hs = fillExtra(lead, Math.max(0, vh - y - rowBaseNeed), t0.mode);
        rows.forEach((r, k) => {
          r.forEach(([id], ci) => put(id, ci, r.length === 1 ? 2 : 1, y, hs[k], t0.mode));
          y += hs[k] + FSP_GAP;
        });
      } else if (t0.colsv) {
        const cols = t0.colsv.map((c) => filterAgent(c).map(([id, h]) => [id, baseH(id, h, t0.mode)]));
        const techH = tier === 'L' ? (panCardH['tech-drawer'] || 36) + FSP_GAP : 0;
        const need = cols.map((c) => c.reduce((a, [, h]) => a + Math.abs(h) + FSP_GAP, -FSP_GAP));
        const targetH = Math.max(...need, vh - y - techH);
        let endY = y;
        cols.forEach((c, ci) => {
          let yy = y;
          const hs = fillExtra(c, Math.max(0, targetH - need[ci]), t0.mode);
          if (c.length > 0) {
            const colSum = hs.reduce((s, h) => s + h + FSP_GAP, -FSP_GAP);
            const remCol = Math.round(targetH - colSum);
            if (remCol > 0) {
              let stretchIdx = -1;
              for (let k = c.length - 1; k >= 0; k--) {
                if (panCardH[c[k][0]] == null) { stretchIdx = k; break; }
              }
              if (stretchIdx >= 0) hs[stretchIdx] += remCol;
            }
          }
          for (let k = 0; k < c.length; k++) {
            put(c[k][0], ci, 1, yy, hs[k], t0.mode);
            yy += hs[k] + FSP_GAP;
          }
          if (yy > endY) endY = yy;
        });
        y = endY;
        if (tier === 'L') {
          put('tech-drawer', 0, 2, y, panCardH['tech-drawer'] || 36, t0.mode);
        }
      }
      return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: ws, grid24Band, ovTwoRow };
    }

    // 24 轨自定义与精简预设铺满引擎
    let vis = cardsCfg.filter((c) => c.vis);
    if (!vis.length && cardsCfg.length) vis = [cardsCfg[0]];
    let maxBottom = 0;

    if (grid24Band === 'narrow' && vis.length > 6) {
      const fullCards = vis.slice(0, 3);
      const sumCards = vis.slice(3);
      const sumTotal = sumCards.reduce((a, c) => a + (openSummaryId === c.id ? openSummaryHeight(c.id) : 38) + FSP_GAP, -FSP_GAP);
      const baseFull = fullCards.map((c) => {
        const minH = defaultCardMinH(c.id, vis.length, w, ovOpts);
        return c.id === 'overview-kpi' ? Math.max(minH, c.customH || 0) : (c.customH || minH);
      });
      const extra = Math.max(0, vh - baseFull.reduce((a, b) => a + b + FSP_GAP, 0) - sumTotal);
      const wSum = fullCards.reduce((a, c) => a + (c.hWeight || 1), 0) || 1;
      let y = 0;
      fullCards.forEach((c, i) => {
        const hh = Math.round(baseFull[i] + extra * ((c.hWeight || 1) / wSum));
        const bot = placeBox(c.id, 0, y, w, hh, {
          rowIdx: i, colIdx: 0, rowLen: 1, colStart: 0, sp24: 24, mode: 'grid24', cardMode: 'tab',
          tier: computeCardTier(c.id, w, hh, 'tab')
        });
        if (bot > maxBottom) maxBottom = bot;
        y += hh + FSP_GAP;
      });
      for (const c of sumCards) {
        const hh = openSummaryId === c.id ? openSummaryHeight(c.id) : 38;
        const bot = placeBox(c.id, 0, y, w, hh, { mode: 'sum', cardMode: 'sum', tier: 'XS' });
        if (bot > maxBottom) maxBottom = bot;
        y += hh + FSP_GAP;
      }
      return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: [w], grid24Band, ovTwoRow };
    }

    const rows = packGrid24Rows(vis, w, opts.prevGrid24Band || null);
    const unitW = (w - FSP_GAP * 23) / 24;
    const rowBase = rows.map((r) => Math.max(...r.map((x) => {
      const cardW = x.sp < 24 ? Math.max(160, unitW * x.sp + FSP_GAP * (x.sp - 1)) : w;
      const minH = defaultCardMinH(x.cfg.id, vis.length, cardW, ovOpts);
      return x.cfg.id === 'overview-kpi' ? Math.max(minH, x.cfg.customH || 0) : (x.cfg.customH || minH);
    })));
    const rowW = rows.map((r) => (r.some((x) => x.cfg.customH != null) ? 0 : Math.max(...r.map((x) => x.cfg.hWeight || 1.4))));
    const totalMin = rowBase.reduce((a, b) => a + b, 0) + FSP_GAP * Math.max(0, rows.length - 1);
    const targetVh = Math.floor(vh);
    let extra = Math.max(0, targetVh - totalMin);
    const rowH = [...rowBase];
    let actIdx = rows.map((_, i) => i).filter((i) => rowW[i] > 0);
    for (let pass = 0; pass < 3 && extra > 1 && actIdx.length; pass++) {
      const sw = actIdx.reduce((a, i) => a + rowW[i], 0) || 1;
      let usedE = 0;
      const nextAct = [];
      for (const i of actIdx) {
        const isOvOnly = rows[i].length === 1 && rows[i][0].cfg.id === 'overview-kpi' && rows.length > 1;
        const capH = isOvOnly ? Math.max(rowBase[i], 256) : 9999;
        const room = Math.max(0, capH - rowH[i]);
        const give = Math.min(room, extra * (rowW[i] / sw));
        rowH[i] += give;
        usedE += give;
        if (room - give > 1) nextAct.push(i);
      }
      extra -= usedE;
      actIdx = nextAct;
    }
    // 消除浮点舍入并严守 <= targetVh（一屏刚好放下绝不无故闪出假滚动条）
    const roundedH = rowH.map((h) => Math.floor(h));
    if (rows.length > 0 && rowW.some((rw) => rw > 0)) {
      const sumRounded = roundedH.reduce((a, b) => a + b, 0) + FSP_GAP * Math.max(0, rows.length - 1);
      const diff = targetVh - sumRounded;
      if (diff !== 0 && Math.abs(diff) <= rows.length + 3) {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rowW[i] > 0) {
            roundedH[i] = Math.max(120, roundedH[i] + diff);
            break;
          }
        }
      }
    }

    let y = 0;
    const cardMode = (grid24Band === 'full' || vis.length <= 5) ? 'both' : 'tab';
    rows.forEach((row, ri) => {
      const hh = roundedH[ri];
      let cStart = 0;
      row.forEach((item, ci) => {
        const id = item.cfg.id;
        const sp = item.sp;
        const cx = cStart * (unitW + FSP_GAP);
        const cw = ci === row.length - 1 ? Math.max(160, w - cx) : Math.max(160, unitW * sp + FSP_GAP * (sp - 1));
        const bot = placeBox(id, cx, y, cw, hh, {
          rowIdx: ri,
          colIdx: ci,
          rowLen: row.length,
          colStart: cStart,
          sp24: sp,
          mode: 'grid24',
          cardMode,
          rowItems: row,
          tier: computeCardTier(id, cw, hh, cardMode)
        });
        if (bot > maxBottom) maxBottom = bot;
        cStart += sp;
      });
      y += hh + FSP_GAP;
    });

    return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: [w], grid24Band, ovTwoRow };
  }

  function createFullSessionPanelController(deps = {}) {
    const getShadowRoot = deps.getShadowRoot || (() => null);
    const getHostEl = deps.getHostEl || (() => null);
    const getPanelEl = deps.getPanelEl || (() => null);
    const translate = deps.t || ((k) => k);
    const getLang = deps.getLang || (() => 'zh-CN');
    const isLightTheme = deps.isLightTheme || (() => false);
    const isRtl = deps.isRtl || (() => false);
    const onPersistLayout = deps.onPersistLayout || (() => { });
    const onTriggerRescan = deps.onTriggerRescan || (() => { });
    const getCore = deps.getCore || (() => rootScope.__AGContextMeterCore || null);
    const readContextItemFn = typeof deps.readContextItem === 'function' ? deps.readContextItem : null;
    const revealContextItemFn = typeof deps.revealContextItem === 'function' ? deps.revealContextItem : null;
    const openContextItemInIdeFn = typeof deps.openContextItemInIde === 'function' ? deps.openContextItemInIde : null;
    const readSessionFileFn = typeof deps.readSessionFile === 'function' ? deps.readSessionFile : null;
    const revealLocalFileFn = typeof deps.revealLocalFile === 'function' ? deps.revealLocalFile : null;
    const openSessionFileInIdeFn = typeof deps.openSessionFileInIde === 'function' ? deps.openSessionFileInIde : null;
    const isIdeBridgeFn = typeof deps.isIdeBridge === 'function' ? deps.isIdeBridge : (() => false);

    const qs = (sel) => getShadowRoot()?.querySelector?.(sel) || null;
    const qsa = (sel) => Array.from(getShadowRoot()?.querySelectorAll?.(sel) || []);

    const tr = (key, params) => {
      try {
        const val = translate(key, params);
        return (val && val !== key) ? val : key;
      } catch {
        return key;
      }
    };

    const cardTitle = (id) => {
      const def = FULL_PANEL_CARD_META.find((c) => c.id === id);
      return def ? tr(def.titleKey) : id;
    };

    const tierLabel = (tier) => tr(`fsp.tier.${String(tier || 'M').toLowerCase()}`);

    const buildFspPalette = (light) => {
      const vp = (typeof getVizPalette === 'function')
        ? getVizPalette(light)
        : (typeof globalThis !== 'undefined' && globalThis.__AGChartPalette
          ? globalThis.__AGChartPalette.getVizPalette(light)
          : null);
      const sem = (vp && vp.semantics) ? vp.semantics : null;
      if (light) {
        const freshMid = sem ? sem.fresh.mid : '#5B8DEF';
        const freshStrong = sem ? sem.fresh.strong : '#3B6FD8';
        const cacheMid = sem ? sem.cache.mid : '#389A8B';
        const cacheWriteMid = sem ? sem.cacheWrite.mid : '#C0872A';
        const outputMid = '#2E74D6';
        const outputStrong = '#4E7FBF';
        const thinkingMid = '#2389AD';
        const toolMid = sem ? sem.tool.mid : '#BF8128';
        const toolDefsMid = sem ? sem.toolDefs.mid : '#BA8A28';
        const skillsMid = sem ? sem.skills.mid : '#B68B3C';
        const injectionMid = sem ? sem.injection.mid : '#8A9947';
        const summaryMid = sem ? sem.summary.mid : '#88994B';
        const userMid = sem ? sem.user.mid : '#59A167';
        const systemMid = sem ? sem.system.mid : '#8693A8';
        const systemStrong = sem ? sem.system.strong : '#64748B';
        const errMid = sem ? sem.error.mid : '#E06464';
        const errStrong = vp?.status ? vp.status.error : '#C53030';
        const okStrong = vp?.status ? vp.status.ok : '#2F7A40';
        const warnStrong = vp?.status ? vp.status.warn : '#946014';
        const trendDrop = vp ? vp.trendDrop : '#B8C2D1';
        return Object.freeze({
          light: true,
          b: freshMid,
          freshStrong,
          t: cacheMid,
          cw: cacheWriteMid,
          a: toolMid,
          warn: warnStrong,
          out: outputMid,
          outStrong: outputStrong,
          g: okStrong,
          x: errStrong,
          errMid,
          p: thinkingMid,
          inj: injectionMid,
          summary: summaryMid,
          user: userMid,
          sys: systemMid,
          m: systemStrong,
          trendDrop,
          cardBg: '#FCFCFD',
          badgeBg: 'rgba(252,252,253,0.88)',
          text: '#111827',
          sub: '#4B5563',
          grid: 'rgba(15,23,42,0.10)',
          gridStrong: 'rgba(15,23,42,0.22)',
          emptyCell: 'rgba(15,23,42,0.075)',
          emptyStroke: 'rgba(15,23,42,0.07)',
          threshFill: 'rgba(224,100,100,0.16)',
          threshStroke: 'rgba(197,48,48,0.82)',
          laneBg: 'rgba(15,23,42,0.035)',
          tipBg: 'rgba(252,252,253,0.97)',
          tipBorder: 'rgba(28,29,34,0.22)',
          tipText: '#111827',
          tipSub: '#4B5563',
          selFill: 'rgba(28,29,34,0.05)',
          selStroke: 'rgba(28,29,34,0.46)',
          genCobalt: '#2E74D6',
          lv: Object.freeze(['#2563EB', '#008A70', '#B57700', '#DC2626']),
          cmdP1: Object.freeze({ exec: '#2E74D6', review: '#BF8826', ok: '#1B9E5A', fail: '#D93E36', bg: '#6B778C', unk: '#8693A8' }),
          barText: '#ffffff',
          cats: Object.freeze([systemMid, toolDefsMid, injectionMid, skillsMid, userMid, toolMid, cacheMid, thinkingMid]),
          catMap: Object.freeze({
            system: systemMid,
            tools: toolDefsMid,
            toolDefs: toolDefsMid,
            rules: injectionMid,
            injection: injectionMid,
            skills: skillsMid,
            dialogue: userMid,
            user: userMid,
            toolResults: toolMid,
            tool: toolMid,
            files: cacheMid,
            cache: cacheMid,
            thinking: thinkingMid,
            output: outputMid,
            summary: summaryMid,
            fresh: freshMid
          })
        });
      }
      const freshMid = sem ? sem.fresh.mid : '#5F8DE8';
      const freshStrong = sem ? sem.fresh.strong : '#8DB0F5';
      const cacheMid = sem ? sem.cache.mid : '#3E9E8F';
      const cacheWriteMid = sem ? sem.cacheWrite.mid : '#C9973F';
      const outputMid = '#3B87E8';
      const outputStrong = '#6899D6';
      const thinkingMid = '#38A3C7';
      const toolMid = sem ? sem.tool.mid : '#B9832F';
      const toolDefsMid = sem ? sem.toolDefs.mid : '#A8864A';
      const skillsMid = sem ? sem.skills.mid : '#96773F';
      const injectionMid = sem ? sem.injection.mid : '#7E8F3C';
      const summaryMid = sem ? sem.summary.mid : '#6E7A45';
      const userMid = sem ? sem.user.mid : '#4F9A60';
      const systemMid = sem ? sem.system.mid : '#6F7C91';
      const systemStrong = sem ? sem.system.strong : '#A3AFC2';
      const errMid = sem ? sem.error.mid : '#E06464';
      const errStrong = vp?.status ? vp.status.error : '#F08A8A';
      const okStrong = vp?.status ? vp.status.ok : '#86C994';
      const warnStrong = vp?.status ? vp.status.warn : '#E2B266';
      const trendDrop = vp ? vp.trendDrop : '#4A5466';
      return Object.freeze({
        light: false,
        b: freshMid,
        freshStrong,
        t: cacheMid,
        cw: cacheWriteMid,
        a: toolMid,
        warn: warnStrong,
        out: outputMid,
        outStrong: outputStrong,
        g: okStrong,
        x: errStrong,
        errMid,
        p: thinkingMid,
        inj: injectionMid,
        summary: summaryMid,
        user: userMid,
        sys: systemMid,
        m: systemStrong,
        trendDrop,
        cardBg: '#151517',
        badgeBg: 'rgba(21,21,23,0.84)',
        text: '#ececef',
        sub: '#a3a3ad',
        grid: 'rgba(255,255,255,0.07)',
        gridStrong: 'rgba(255,255,255,0.22)',
        emptyCell: 'rgba(255,255,255,0.075)',
        emptyStroke: 'rgba(255,255,255,0.06)',
        threshFill: 'rgba(208,85,85,0.22)',
        threshStroke: 'rgba(240,138,138,0.88)',
        laneBg: 'rgba(255,255,255,0.035)',
        tipBg: 'rgba(21,21,23,0.96)',
        tipBorder: 'rgba(236,236,239,0.24)',
        tipText: '#f4f4f5',
        tipSub: '#c8c8d0',
        selFill: 'rgba(236,236,239,0.06)',
        selStroke: 'rgba(236,236,239,0.56)',
        genCobalt: '#3B87E8',
        lv: Object.freeze(['#338CED', '#00A888', '#E0A028', '#E5534B']),
        cmdP1: Object.freeze({ exec: '#3B87E8', review: '#D49B38', ok: '#2FBF71', fail: '#E5534B', bg: '#6F7C91', unk: '#8693A8' }),
        barText: 'rgba(12,12,13,0.92)',
        cats: Object.freeze([systemMid, toolDefsMid, injectionMid, skillsMid, userMid, toolMid, cacheMid, thinkingMid]),
        catMap: Object.freeze({
          system: systemMid,
          tools: toolDefsMid,
          toolDefs: toolDefsMid,
          rules: injectionMid,
          injection: injectionMid,
          skills: skillsMid,
          dialogue: userMid,
          user: userMid,
          toolResults: toolMid,
          tool: toolMid,
          files: cacheMid,
          cache: cacheMid,
          thinking: thinkingMid,
          output: outputMid,
          summary: summaryMid,
          fresh: freshMid
        })
      });
    };
    const PALETTE_LIGHT = buildFspPalette(true);
    const PALETTE_DARK = buildFspPalette(false);
    const parseCssColorToRgbTriplet = (raw) => {
      const s = String(raw || '').trim();
      if (!s || /var\(|color-mix\(/i.test(s)) return null;
      const hm = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
      if (hm) {
        const h = hm[1].length === 3
          ? (hm[1][0] + hm[1][0] + hm[1][1] + hm[1][1] + hm[1][2] + hm[1][2])
          : hm[1];
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return { hex: `#${h.toLowerCase()}`, rgb: `${r},${g},${b}` };
      }
      const rm = s.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i);
      if (rm) {
        const aRaw = rm[4];
        if (aRaw !== undefined) {
          const a = aRaw.endsWith('%') ? parseFloat(aRaw) / 100 : parseFloat(aRaw);
          if (!(a > 0.05)) return null;
        }
        const clamp = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
        const r = clamp(rm[1]);
        const g = clamp(rm[2]);
        const b = clamp(rm[3]);
        const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
        return { hex, rgb: `${r},${g},${b}` };
      }
      return null;
    };
    let livePaletteCacheKey = '';
    let livePaletteCacheObj = null;
    const readHostSurfaceVar = (varNames, nodes) => {
      for (const name of varNames) {
        for (const node of nodes) {
          try {
            const direct = node.style?.getPropertyValue?.(name);
            const parsedDirect = parseCssColorToRgbTriplet(direct);
            if (parsedDirect) return parsedDirect;
          } catch { }
        }
      }
      return null;
    };
    const getPalette = () => {
      const light = Boolean(isLightTheme());
      const base = light ? PALETTE_LIGHT : PALETTE_DARK;
      const hostEl = typeof deps.getHostEl === 'function' ? deps.getHostEl() : null;
      const rootEl = qs('#fsp-root');
      const docEl = typeof document !== 'undefined' ? document.documentElement : null;
      const nodes = [rootEl, hostEl, docEl].filter(Boolean);
      const card = readHostSurfaceVar(['--fsp-card-bg', '--ag-panel-card', '--ag-host-card', '--ag-custom-panel-bg', '--ag-host-bg'], nodes);
      const pop = readHostSurfaceVar(['--fsp-pop-bg', '--ag-panel-elevated', '--ag-host-surface-elevated'], nodes) || card;
      const fg = readHostSurfaceVar(['--fsp-fg', '--ag-host-fg', '--ag-text-primary'], nodes);
      const sub = readHostSurfaceVar(['--fsp-m', '--ag-host-fg-muted', '--fsp-fg-sub', '--ag-host-fg-secondary'], nodes);
      const sig = `${light ? 'L' : 'D'}|${st.themePaletteRev}|${card ? card.hex : ''}|${pop ? pop.hex : ''}|${fg ? fg.hex : ''}|${sub ? sub.hex : ''}`;
      if (sig === livePaletteCacheKey && livePaletteCacheObj) return livePaletteCacheObj;
      livePaletteCacheKey = sig;
      if (!card && !pop && !fg && !sub) {
        livePaletteCacheObj = base;
        return base;
      }
      const fgRgb = fg ? fg.rgb : (light ? '15,23,42' : '255,255,255');
      const cardRgb = card ? card.rgb : (light ? '252,252,253' : '21,21,23');
      const popRgb = pop ? pop.rgb : cardRgb;
      livePaletteCacheObj = Object.freeze({
        ...base,
        cardBg: card ? card.hex : base.cardBg,
        badgeBg: `rgba(${cardRgb},${light ? 0.88 : 0.84})`,
        tipBg: `rgba(${popRgb},${light ? 0.97 : 0.96})`,
        text: fg ? fg.hex : base.text,
        sub: sub ? sub.hex : base.sub,
        tipText: fg ? fg.hex : base.tipText,
        tipSub: sub ? sub.hex : base.tipSub,
        grid: `rgba(${fgRgb},${light ? 0.10 : 0.08})`,
        gridStrong: `rgba(${fgRgb},0.22)`,
        emptyCell: `rgba(${fgRgb},0.075)`,
        emptyStroke: `rgba(${fgRgb},${light ? 0.07 : 0.06})`,
        laneBg: `rgba(${fgRgb},${light ? 0.04 : 0.045})`
      });
      return livePaletteCacheObj;
    };

    const resolveCatColor = (catKey, pal, fallbackIdx = 0) => {
      const k = String(catKey || '').trim();
      if (pal && pal.catMap && pal.catMap[k]) return pal.catMap[k];
      return (pal && pal.cats && pal.cats[fallbackIdx]) || (pal ? pal.sys : '#8693A8');
    };

    const resolveCatCssVar = (catKey) => {
      const k = String(catKey || '').trim();
      if (k === 'system') return 'var(--ag-viz-system-mid)';
      if (k === 'tools' || k === 'toolDefs' || k === 'mcp') return 'var(--ag-viz-tool-defs-mid)';
      if (k === 'rules' || k === 'injection' || k === 'subagents' || k === 'plugins') return 'var(--ag-viz-injection-mid)';
      if (k === 'skills') return 'var(--ag-viz-skills-mid)';
      if (k === 'dialogue' || k === 'user' || k === 'messages') return 'var(--ag-viz-user-mid)';
      if (k === 'toolResults' || k === 'tool') return 'var(--ag-viz-tool-mid)';
      if (k === 'files' || k === 'cache') return 'var(--ag-viz-cache-mid)';
      if (k === 'thinking') return 'var(--ag-viz-thinking-mid)';
      if (k === 'output' || k === 'assistant') return 'var(--ag-viz-output-mid)';
      if (k === 'summary') return 'var(--ag-viz-summary-mid)';
      return 'var(--ag-viz-system-mid)';
    };

    const resolveEvColor = (evType, pal) => {
      const tp = String(evType || '').trim();
      if (tp === 'compaction') return pal.a;
      if (tp === 'trim' || tp === 'prune') return pal.t;
      if (tp === 'injection' || tp === 'inject') return pal.inj;
      if (tp === 'model' || tp === 'model_switch') return pal.out;
      if (tp === 'mode' || tp === 'mode_switch') return pal.b;
      if (tp === 'cache_break') return pal.cw;
      if (tp === 'error' || tp === 'retry') return pal.x;
      return pal.sys;
    };

    const HEX_RGB_CACHE = new Map();
    const hexToRgba = (hex, a) => {
      const key = String(hex || '#888888');
      let rgb = HEX_RGB_CACHE.get(key);
      if (!rgb) {
        const clean = key.charCodeAt(0) === 35 ? key.slice(1) : key;
        const expanded = clean.length === 3 ? (clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]) : clean;
        const n = parseInt(expanded, 16);
        rgb = Number.isFinite(n) ? `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}` : '128,128,128';
        if (HEX_RGB_CACHE.size >= 128) HEX_RGB_CACHE.clear();
        HEX_RGB_CACHE.set(key, rgb);
      }
      return `rgba(${rgb},${a})`;
    };

    const st = {
      mounted: false,
      disposed: false,
      ledger: null,
      ledgerSig: '',
      presetId: 'panorama',
      modified: false,
      forceGrid: false,
      guideHidden: false,
      guideOpen: false,
      custOpen: false,
      themePaletteRev: 0,
      cardsCfg: [],
      customPresets: [],
      deletedBuiltinPresets: [],
      panColShares: {},
      panCardH: {},
      curTier: null,
      curGrid24Band: null,
      lastOvTwoRow: null,
      roWidthHistory: [],
      roOscLock: null,
      layoutSeq: 0,
      roTriggeredLayoutCount: 0,
      openSummaryId: null,
      fsId: null,
      preFsScroll: 0,
      lastBoxes: {},
      lastPanWs: [],
      cardEls: {},
      tabs: {},
      cardViews: {
        'context-inspector': 'treemap',
        'context-events': 'pulse',
        'file-radar': 'fmatrix',
        'command-audit': 'bars',
        'agent-collab': 'squad',
        'tech-drawer': 'classic'
      },
      dimFocus: {},
      barMorphs: {},
      ctxDrillPath: [],
      agentPalette: 'vibrant',
      brushSnap: null,
      viewRev: 0,
      sorts: {},
      spotlight: false,
      traceWinSec: 0,
      winScope: null,
      chain: [],
      extras: [],
      isolate: false,
      drawerOpen: false,
      selReqNum: null,
      fv: 0,
      sv: 0,
      qStr: '',
      qCat: 'all',
      qAct: 0,
      brush: { on: false, x0: 0, y0: 0, x1: 0, y1: 0, moved: false, lbl: '', shift: false, skipAt: 0 },
      hover: { cv: null, x: 0, y: 0 },
      unmatchedAlpha: 1,
      lastAlphaStepMs: 0,
      selectedMemCell: null,
      selectedFmatCells: null,
      activeTipCv: null,
      mrz: null,
      mdrag: null,
      custDrag: null,
      pendingUpdateInput: null,
      series: {},
      ipcLatencySamples: [],
      liveTelemetrySamples: [],
      lastTelemetrySampleAt: 0,
      lastCanvasDrawDurationMs: 0,
      lastViewportCanvasCount: 0,
      lastCulledCanvasCount: 0,
      cachedCanvases: null,
      canvasListDirty: true,
      hoverRafId: 0,
      hoverPendingMap: new Map(),
      searchBaseKey: '',
      searchBaseItems: null,
      animSec: 0,
      trendGrowStartAt: 0,
      refreshSeq: 0,
      rafId: 0,
      resizeObserver: null,
      resizeRafId: 0,
      resizeAnimClearTimer: null,
      lastObservedStageW: 0,
      lastObservedStageH: 0,
      lastPanelH: 720,
      lastOverheadH: 96,
      lastStagePadX: 0,
      lastPanelToGridInset: 14,
      pendingLightW: null,
      pendingLightSource: 'stage',
      isLiveResizing: false,
      lastLightDrawAt: 0,
      lastDrawTs: 0,
      pulse: 0,
      motionMode: 'stopped',
      motionTimer: null,
      motionRafId: 0,
      motionFrameCount: 0,
      lastMotionFrameTs: 0,
      lastDataChangeAt: 0,
      clockAnchorMs: Date.now(),
      prevKpiVals: {},
      lastStopwatchSec: -1,
      idleStopwatchEl: null,
      visObserver: null,
      listRebuildCount: 0,
      lastReqTableSig: '',
      lastLogTableSig: '',
      rxCacheKey: '',
      rxCache: new Map(),
      mmCacheKey: '',
      mmCache: null,
      previewCache: new Map(),
      previewSeq: 0,
      previewCollapsedFiles: new Set(),
      adHocInjectedItems: new Map(),
      previewFeedback: null,
      lastRouteForPreview: '',
      lastHandoffPrompt: '',
      handoffCopiedChars: 0,
      handoffCopiedUntil: 0,
      handoffFeedbackTimer: null,
      boundCleanups: []
    };

    const makeDefaultCardsForPreset = (pid) => {
      const def = FULL_PANEL_BUILTIN_PRESETS[pid] || st.customPresets.find((p) => p.id === pid) || FULL_PANEL_BUILTIN_PRESETS.panorama;
      const map = new Map((def.items || []).map((it) => [it[0], { sp: it[1], hw: it[2], ch: it[3] || null }]));
      const out = [];
      for (const it of (def.items || [])) {
        const cid = it[0];
        const m = map.get(cid);
        if (m) out.push({ id: cid, vis: true, span24: m.sp, hWeight: m.hw, customH: m.ch });
      }
      for (const meta of FULL_PANEL_CARD_META) {
        if (!map.has(meta.id)) {
          out.push({ id: meta.id, vis: false, span24: meta.defaultSpan24, hWeight: meta.defaultWeight, customH: null });
        }
      }
      return out;
    };

    const getVisiblePresets = () => {
      const deleted = new Set(Array.isArray(st.deletedBuiltinPresets) ? st.deletedBuiltinPresets : []);
      const builtins = Object.values(FULL_PANEL_BUILTIN_PRESETS).filter((p) => !deleted.has(p.id));
      const all = [...builtins, ...st.customPresets];
      if (!all.length) {
        st.deletedBuiltinPresets = [];
        return [...Object.values(FULL_PANEL_BUILTIN_PRESETS)];
      }
      return all;
    };

    const serializeLayout = () => ({
      version: 1,
      presetId: st.presetId,
      modified: Boolean(st.modified),
      forceGrid: Boolean(st.forceGrid),
      guideHidden: Boolean(st.guideHidden),
      deletedBuiltinPresets: Array.isArray(st.deletedBuiltinPresets) ? [...st.deletedBuiltinPresets] : [],
      cards: st.cardsCfg.map((c) => ({
        id: c.id,
        vis: Boolean(c.vis),
        span24: c.span24,
        hWeight: c.hWeight,
        customH: c.customH ?? null
      })),
      panColShares: { ...st.panColShares },
      panCardH: { ...st.panCardH },
      customPresets: st.customPresets.map((p) => ({
        id: p.id,
        name: p.name,
        desc: p.desc || '',
        items: p.items
      }))
    });

    const persistLayout = (persistHost = true) => {
      const payload = serializeLayout();
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(FULL_PANEL_STORAGE_KEY, JSON.stringify(payload));
        }
      } catch { }
      if (persistHost) {
        try { onPersistLayout(payload); } catch { }
      }
      return payload;
    };

    const applySavedLayout = (raw, { persistLocal = true } = {}) => {
      if (!raw || typeof raw !== 'object') {
        st.presetId = 'panorama';
        st.modified = false;
        st.forceGrid = false;
        st.guideHidden = false;
        st.customPresets = [];
        st.deletedBuiltinPresets = [];
        st.panColShares = {};
        st.panCardH = {};
        st.cardsCfg = makeDefaultCardsForPreset('panorama');
        return;
      }
      st.customPresets = Array.isArray(raw.customPresets) ? raw.customPresets.slice(0, 20) : [];
      const builtinIds = Object.keys(FULL_PANEL_BUILTIN_PRESETS);
      st.deletedBuiltinPresets = Array.isArray(raw.deletedBuiltinPresets)
        ? Array.from(new Set(raw.deletedBuiltinPresets.filter((id) => builtinIds.includes(id))))
        : [];
      const visPresets = getVisiblePresets();
      const pid = String(raw.presetId || visPresets[0]?.id || 'panorama');
      const validP = visPresets.some((p) => p.id === pid);
      st.presetId = validP ? pid : (visPresets[0]?.id || 'panorama');
      st.modified = Boolean(raw.modified);
      st.forceGrid = Boolean(raw.forceGrid);
      st.guideHidden = Boolean(raw.guideHidden);
      st.panColShares = (raw.panColShares && typeof raw.panColShares === 'object') ? { ...raw.panColShares } : {};
      st.panCardH = (raw.panCardH && typeof raw.panCardH === 'object') ? { ...raw.panCardH } : {};
      if (Array.isArray(raw.cards) && raw.cards.length) {
        const seen = new Set();
        const next = [];
        for (const c of raw.cards) {
          if (!c || !FULL_PANEL_CARD_META.some((m) => m.id === c.id) || seen.has(c.id)) continue;
          seen.add(c.id);
          next.push({
            id: c.id,
            vis: c.vis !== false,
            span24: clampNum(Math.round(Number(c.span24) || 12), 6, 24),
            hWeight: Number(c.hWeight) > 0 ? Number(c.hWeight) : 1.4,
            customH: Number.isFinite(Number(c.customH)) && Number(c.customH) >= 36 ? Math.round(Number(c.customH)) : null
          });
        }
        for (const m of FULL_PANEL_CARD_META) {
          if (!seen.has(m.id)) next.push({ id: m.id, vis: false, span24: m.defaultSpan24, hWeight: m.defaultWeight, customH: null });
        }
        if (!next.some((x) => x.vis)) next[0].vis = true;
        st.cardsCfg = next;
      } else {
        st.cardsCfg = makeDefaultCardsForPreset(st.presetId);
      }
      if (persistLocal) {
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(FULL_PANEL_STORAGE_KEY, JSON.stringify(serializeLayout()));
          }
        } catch { }
      }
      if (st.mounted) {
        renderPresetBar();
        renderGuideBar();
        renderCustPopover();
        layout(false);
      }
    };

    // 初始化先从 localStorage 读 ag_full_panel_layout_v1，不读取或修改旧 ag_session_cockpit_layout_v1
    try {
      const savedRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(FULL_PANEL_STORAGE_KEY) : null;
      applySavedLayout(savedRaw ? JSON.parse(savedRaw) : null, { persistLocal: false });
    } catch {
      applySavedLayout(null, { persistLocal: false });
    }

    const getLedger = () => {
      if (st.ledger) return st.ledger;
      const core = getCore();
      if (core && typeof core.buildFullSessionLedger === 'function') {
        st.ledger = core.buildFullSessionLedger({});
        return st.ledger;
      }
      return {
        nowMs: Date.now(), firstActivityMs: 0, lastActivityMs: 0, timelineAnchorMs: Date.now(), isTimelineLiveAnchored: true, sessionSpanSec: 0,
        requests: [], asc: [], steps: [], commands: [], files: [], events: [], prompts: [],
        agents: [], hasSubagentActivity: false, contextUsed: 0, contextLimit: 512000, compactThreshold: 496640,
        contextStructure: { source: 'none', isEstimated: true, usedTokens: 0, maxTokens: 512000, residentTokens: 0, dynamicTokens: 0, items: [], injectedItems: [], growthSources: [], ballastSummary: { active: false, heavyWarn: false, ballastTokens: 0, sessionNetTokens: 0, effectiveUsed: 0, shareOfUsedPct: 0, shareOfWindowPct: null, topBallastItems: [] } },
        readSearchLogs: [], programStats: [], flowSamples: [], fieldCoverage: [],
        taskProgress: null, attachments: [], unreadableAttachments: 0, toolExecEstimated: false, isLiveStreaming: false, idleSec: null, runningCount: 0,
        cacheRewriteAlert: { active: false, warn: false, rewriteMultiplier: 0, totalCacheWriteTokens: 0, peakContextTokens: 0, rewriteReqCount: 0, rewriteReqNums: [] },
        totals: { reqCount: 0, stepCount: 0, fileCount: 0, freshInputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0, regularOutputTokens: 0, thinkingTokens: 0, totalTokens: 0, thinkingSharePct: 0, cacheHitPct: null, totalCostUSD: null, freshInputCostUSD: null, cacheWriteCostUSD: null, cacheReadCostUSD: null, regularOutputCostUSD: null, thinkingCostUSD: null, effRateFresh: null, effRateCacheWrite: null, effRateCache: null, effRateOut: null, cacheSavingsUSD: null, pricedCount: 0, unpricedCount: 0, hasAnyPriced: false, durationSec: 0, avgTps: null, ttftP50: null, ttftP95: null, ttftMax: null, latestTtft: null, failCmdCount: 0, failReqCount: 0, retryCount: 0, cacheBreakCount: 0, anomalyCount: 0, compactionCount: 0, unknownExitCmdCount: 0, byModel: [], programStats: [] }
      };
    };

    const allActiveNodes = () => [...(st.winScope ? [st.winScope] : []), ...st.chain, ...st.extras];
    const activeFocusNode = () => st.chain[st.chain.length - 1] || st.winScope || st.extras[st.extras.length - 1] || null;
    const getScopeVal = (k) => {
      for (let i = st.extras.length - 1; i >= 0; i--) if (st.extras[i].k === k) return st.extras[i].v;
      for (let i = st.chain.length - 1; i >= 0; i--) if (st.chain[i].k === k) return st.chain[i].v;
      if (st.winScope && st.winScope.k === k) return st.winScope.v;
      return null;
    };
    const emk = (k) => {
      const v = getScopeVal(k);
      return v && v !== 'all' ? v : null;
    };

    const getReqIndex = () => {
      const ld = getLedger();
      const key = `${ld.requests.length}|${ld.steps.length}|${ld.commands.length}|${ld.events.length}`;
      if (st.rxCacheKey === key) return st.rxCache;
      const map = new Map();
      for (const r of ld.requests) {
        map.set(r.n, { steps: [], lanes: new Set(), ops: new Set(), files: new Set(), cmds: new Set(), progs: new Set(), fail: r.isFailed, evt: new Set() });
      }
      for (const s of ld.steps) {
        let o = map.get(s.reqNum);
        if (!o) {
          o = { steps: [], lanes: new Set(), ops: new Set(), files: new Set(), cmds: new Set(), progs: new Set(), fail: false, evt: new Set() };
          map.set(s.reqNum, o);
        }
        o.steps.push(s);
        o.lanes.add(s.lane);
        if (s.opName) o.ops.add(s.opName);
        if (s.fileRef) o.files.add(s.fileRef);
        if (s.lane === 'command' || s.lane === 'background') {
          o.cmds.add(s.summary);
          o.progs.add(String(s.summary || '').split(/\s+/)[0] || 'cmd');
          if (s.isFailed) o.fail = true;
        }
      }
      for (const ev of ld.events) {
        const o = ev.reqNum != null ? map.get(ev.reqNum) : null;
        if (o) o.evt.add(ev.type);
      }
      st.rxCache = map;
      st.rxCacheKey = key;
      return map;
    };

    const rxOf = (reqNum) => getReqIndex().get(Number(reqNum)) || { steps: [], lanes: new Set(), ops: new Set(), files: new Set(), cmds: new Set(), progs: new Set(), fail: false, evt: new Set() };
    const reqByNum = (n) => getLedger().requests.find((r) => r.n === Number(n)) || null;
    const stepById = (sid) => getLedger().steps.find((s) => s.stepId === Number(sid)) || null;
    const promptById = (pid) => getLedger().prompts.find((p) => p.id === pid) || null;
    const inNumRange = (v, num) => {
      const [a, b] = String(v || '').split('-').map(Number);
      return Number.isFinite(a) && Number.isFinite(b) && num >= a && num <= b;
    };
    const inRelInterval = (v, startRel, endRel) => {
      const [a, b] = String(v || '').split(',').map(Number);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const s0 = Number(startRel);
      if (!Number.isFinite(s0)) return false;
      const s1 = Number.isFinite(Number(endRel)) ? Number(endRel) : s0;
      return Math.max(Math.min(s0, s1), lo) <= Math.min(Math.max(s0, s1), hi);
    };
    const matchText = (txt, q) => String(txt || '').toLowerCase().includes(String(q || '').toLowerCase());

    const formatEventDisplaySummary = (ev) => {
      if (!ev || typeof ev !== 'object') return tr('fsp.ev.other');
      if (!ev.summaryNeedsLocale && ev.summary) return String(ev.summary);
      const tp = ev.type || 'other';
      const tpLbl = tr(`fsp.ev.${tp}`);
      const base = tpLbl !== `fsp.ev.${tp}` ? tpLbl : tr('fsp.ev.other');
      if (tp === 'switch' && (ev.toModel || ev.fromModel)) {
        const detail = ev.fromModel && ev.toModel
          ? `${ev.fromModel} → ${ev.toModel}`
          : (ev.toModel || ev.fromModel);
        return `${base} · ${detail}`;
      }
      if (ev.tokensSaved > 0) return `${base} (-${formatTokK(ev.tokensSaved)})`;
      if (ev.deltaTokens) return `${base} (${ev.deltaTokens > 0 ? '+' : ''}${formatTokK(ev.deltaTokens)})`;
      return base;
    };

    const chipMatchesReq = (c, r) => {
      if (c.k === 'tok') return c.v === 'cache_write' ? (r.cacheWriteTokens || 0) > 0 : true;
      if (c.k === 'phase' || c.k === 'cat' || c.k === 'mrange') return true;
      const x = rxOf(r.n);
      switch (c.k) {
        case 'req': return r.n === Number(c.v);
        case 'range': return inNumRange(c.v, r.n);
        case 'prompt': {
          const p = promptById(c.v);
          return p && p.reqStart != null && p.reqEnd != null ? (r.n >= p.reqStart && r.n <= p.reqEnd) : true;
        }
        case 'trange': {
          const rEnd = r.relSec;
          const rStart = rEnd - Math.max(0.4, r.totalDurationSec || r.modelDurationSec || 0.4);
          return inRelInterval(c.v, rStart, rEnd)
            || x.steps.some((s) => inRelInterval(c.v, s.relSec, s.endRelSec ?? (s.relSec + Math.max(0.4, s.durationSec || 0.4))));
        }
        case 'srange': return inNumRange(c.v, r.stepIndex) || x.steps.some((s) => inNumRange(c.v, s.stepId));
        case 'fset': {
          const set = new Set(String(c.v || '').split(','));
          return Array.from(x.files).some((f) => set.has(f));
        }
        case 'step': {
          const s = stepById(c.v);
          return s ? s.reqNum === r.n : false;
        }
        case 'tool': return x.lanes.has(c.v) || x.ops.has(c.v);
        case 'file': return x.files.has(c.v);
        case 'cmd': return x.cmds.has(c.v);
        case 'prog': return x.progs.has(c.v);
        case 'flag': {
          if (c.v === 'failed') return r.isFailed || x.fail;
          if (c.v === 'anomaly') return r.flags.includes('anomaly') || x.fail;
          return r.flags.includes(c.v);
        }
        case 'model': return r.model === c.v;
        case 'ev': return x.evt.has(c.v);
        case 'agent': return r.agentName === c.v;
        case 'q': return matchText(`R${r.n} S${r.stepIndex} ${r.model} ${r.agentName} ${Array.from(x.files).join(' ')} ${Array.from(x.cmds).join(' ')}`, c.v);
        default: return true;
      }
    };

    const chipMatchesStep = (c, s) => {
      if (c.k === 'tok') {
        if (c.v !== 'cache_write') return true;
        const r = s.reqNum != null ? reqByNum(s.reqNum) : null;
        return r ? (r.cacheWriteTokens || 0) > 0 : false;
      }
      if (c.k === 'phase' || c.k === 'cat' || c.k === 'mrange') return true;
      switch (c.k) {
        case 'req': return s.reqNum === Number(c.v);
        case 'range': return s.reqNum != null && inNumRange(c.v, s.reqNum);
        case 'prompt': {
          const p = promptById(c.v);
          return p && p.reqStart != null && p.reqEnd != null ? (s.reqNum >= p.reqStart && s.reqNum <= p.reqEnd) : true;
        }
        case 'trange': return inRelInterval(c.v, s.relSec, s.endRelSec ?? (s.relSec + Math.max(0.4, s.durationSec || 0.4)));
        case 'srange': return inNumRange(c.v, s.stepId);
        case 'fset': return Boolean(s.fileRef && String(c.v || '').split(',').includes(s.fileRef));
        case 'step': return s.stepId === Number(c.v);
        case 'tool': return s.lane === c.v || s.opName === c.v;
        case 'file': return s.fileRef === c.v;
        case 'cmd': return (s.lane === 'command' || s.lane === 'background') && s.summary === c.v;
        case 'prog': return (s.lane === 'command' || s.lane === 'background') && String(s.summary || '').split(/\s+/)[0] === c.v;
        case 'flag': {
          if (c.v === 'failed') return s.isFailed;
          const r = s.reqNum != null ? reqByNum(s.reqNum) : null;
          return r ? chipMatchesReq(c, r) : false;
        }
        case 'model': {
          const r = s.reqNum != null ? reqByNum(s.reqNum) : null;
          return r ? r.model === c.v : false;
        }
        case 'ev': return s.reqNum != null && rxOf(s.reqNum).evt.has(c.v);
        case 'agent': {
          const r = s.reqNum != null ? reqByNum(s.reqNum) : null;
          return r ? r.agentName === c.v : false;
        }
        case 'q': return matchText(`S${s.stepId} R${s.reqNum || ''} ${s.lane} ${s.opName} ${s.summary}`, c.v);
        default: return true;
      }
    };

    const getMatchState = () => {
      const ld = getLedger();
      const wKey = st.winScope ? `${st.winScope.k}:${st.winScope.v}` : '';
      const key = `${st.fv}|${st.isolate}|${wKey}|${ld.requests.length}|${ld.steps.length}|${ld.events.length}|${ld.commands.length}`;
      if (st.mmCache && st.mmCacheKey === key) return st.mmCache;
      st.mmCacheKey = key;

      const all = allActiveNodes().filter((c) => c.k !== 'cat' && c.k !== 'mrange' && c.k !== 'phase' && !(c.k === 'tok' && c.v !== 'cache_write'));
      const macroForReq = st.isolate ? all : all.filter((c) => c.k !== 'req' && c.k !== 'step');
      const res = {
        on: all.length > 0,
        macroOn: macroForReq.length > 0,
        reqs: new Set(),
        parentReqs: new Set(),
        steps: new Set(),
        matchedSteps: new Set(),
        files: new Set(),
        cmds: new Set(),
        progs: new Set(),
        evs: new Set(),
        ms: null,
        bounds: null
      };

      for (const r of ld.requests) {
        if (!macroForReq.length || macroForReq.every((c) => chipMatchesReq(c, r))) res.parentReqs.add(r.n);
        if (!all.length || all.every((c) => chipMatchesReq(c, r))) res.reqs.add(r.n);
      }
      if (!res.on) {
        st.mmCache = res;
        return res;
      }

      let rMin = Infinity;
      let rMax = -Infinity;
      let sMin = Infinity;
      let sMax = -Infinity;
      let tMin = Infinity;
      let tMax = -Infinity;

      for (const r of ld.requests) {
        if (!res.reqs.has(r.n)) continue;
        if (r.n < rMin) rMin = r.n;
        if (r.n > rMax) rMax = r.n;
        if (r.relSec < tMin) tMin = r.relSec;
        if (r.relSec + (r.modelDurationSec || 1) > tMax) tMax = r.relSec + (r.modelDurationSec || 1);
      }
      for (const s of ld.steps) {
        if (!all.every((c) => chipMatchesStep(c, s))) continue;
        res.steps.add(s.stepId);
        res.matchedSteps.add(s);
        if (s.stepId < sMin) sMin = s.stepId;
        if (s.stepId > sMax) sMax = s.stepId;
        if (s.relSec < tMin) tMin = s.relSec;
        const sEndRel = s.endRelSec != null ? s.endRelSec : (s.relSec + (s.durationSec || 0.5));
        if (sEndRel > tMax) tMax = sEndRel;
        if (s.fileRef) res.files.add(s.fileRef);
        if (s.lane === 'command' || s.lane === 'background') {
          res.cmds.add(s.summary);
          res.progs.add(String(s.summary || '').split(/\s+/)[0] || 'cmd');
        }
      }
      for (const c of all) {
        if (c.k === 'file') res.files.add(c.v);
        if (c.k === 'fset') String(c.v || '').split(',').forEach((f) => res.files.add(f));
        if (c.k === 'q') {
          for (const f of ld.files) if (matchText(f.basename, c.v)) res.files.add(f.basename);
        }
      }
      const evNodes = all.filter((c) => c.k === 'ev');
      const otherNodes = all.filter((c) => c.k !== 'ev');
      for (const ev of ld.events) {
        if (!evNodes.every((c) => c.v === ev.type)) continue;
        if (!otherNodes.length) {
          res.evs.add(ev.id);
          continue;
        }
        const r = ev.reqNum != null ? reqByNum(ev.reqNum) : null;
        const okEv = otherNodes.every((c) => {
          if (c.k === 'step') return ev.stepIndex === Number(c.v);
          if (c.k === 'srange') return ev.stepIndex != null && inNumRange(c.v, ev.stepIndex);
          if (c.k === 'q') return matchText(`S${ev.stepIndex || ''} ${ev.summary}`, c.v);
          return r ? chipMatchesReq(c, r) : false;
        });
        if (okEv) res.evs.add(ev.id);
      }

      const hasTimeSlice = all.some((c) => FSP_TIME_WIN_KINDS.has(c.k) || c.k === 'prompt' || c.k === 'fset');
      if (hasTimeSlice) {
        const trRaw = getScopeVal('trange');
        if (trRaw) { const [ta, tb] = trRaw.split(',').map(Number); tMin = ta; tMax = tb; }
        const rgRaw = getScopeVal('range');
        if (rgRaw) { const [ra, rb] = rgRaw.split('-').map(Number); rMin = ra; rMax = rb; }
        const srRaw = getScopeVal('srange');
        if (srRaw) { const [sa, sb] = srRaw.split('-').map(Number); sMin = sa; sMax = sb; }
        res.bounds = {
          rMin: Number.isFinite(rMin) ? rMin : null,
          rMax: Number.isFinite(rMax) ? rMax : null,
          sMin: Number.isFinite(sMin) ? sMin : null,
          sMax: Number.isFinite(sMax) ? sMax : null,
          tMin: Number.isFinite(tMin) ? tMin : null,
          tMax: Number.isFinite(tMax) ? tMax : null
        };
      }
      st.mmCache = res;
      return res;
    };

    const getScopedStats = () => {
      const mm = getMatchState();
      if (!mm.on) return null;
      if (mm.ms) return mm.ms;
      const core = getCore();
      const ld = getLedger();
      if (core && typeof core.computeFullSessionScopedStats === 'function') {
        mm.ms = core.computeFullSessionScopedStats(ld, mm.reqs, mm.steps);
        return mm.ms;
      }
      return ld.totals;
    };

    const getEffectiveStats = () => getScopedStats() || getLedger().totals;

    const getMatchedReqs = () => {
      const ld = getLedger();
      const mm = getMatchState();
      return mm.on ? ld.requests.filter((r) => mm.reqs.has(r.n)) : ld.requests;
    };

    const getParentReqs = () => {
      const ld = getLedger();
      const mm = getMatchState();
      if (mm.macroOn) return ld.requests.filter((r) => mm.parentReqs.has(r.n));
      if (st.isolate && mm.on) return ld.requests.filter((r) => mm.reqs.has(r.n));
      return ld.requests;
    };

    const getMatchedSteps = () => {
      const ld = getLedger();
      const mm = getMatchState();
      return mm.on ? ld.steps.filter((s) => mm.matchedSteps.has(s)) : ld.steps;
    };

    // 通用表格排序与重点强调引擎
    const SPOT_DEFAULT_COL = {
      req: 'cost',
      trace_log: 'dur',
      trace_lane: 'total',
      trace_slow: 'dur',
      tok_t: 'cost',
      tok_m: 'cost',
      tok_top: 'cost',
      time_p: 'p95',
      time_tool: 'total',
      time_hist: 'dur',
      src_g: 'tokens',
      src_i: 'tokens',
      src_cat: 'tokens',
      ev: 'delta',
      ev_sum: 'count',
      file_c: 'delta',
      file_r: 'tokens',
      cmd_l: 'dur',
      cmd_p: 'total',
      cmd_fail: 'dur',
      agent: 'cost',
      tech_src: 'latency',
      tech_fld: 'coverage',
      tech_att: 'tokens',
      tr_grow: 'fresh',
      tr_cat: 'tokens',
      ov_prompts: 'cost',
      ov_cats: 'tokens',
      dr_reqs: 'dur',
      dr_s: 'dur',
      dr_samecmd: 'dur',
      dr_fops: 'dur',
      dr_ev: 'delta',
      dr_evlist: 'delta',
      dr_file: 'dur',
      dr_fail: 'dur',
      dr_tf: 'dur',
      dr_tool: 'dur',
      dr_tr: 'dur',
      dr_sr: 'dur',
      dr_fs: 'dur',
      dr_inj: 'tokens',
      dr_q: 'dur',
      dr_cat: 'tokens'
    };

    function renderSortableTable({ tableId, columns, rows, cls = '', emptyText = '' }) {
      const sortCfg = tableId ? st.sorts[tableId] : null;
      let sortedRows = rows;
      if (sortCfg) {
        const ci = columns.findIndex((c) => c.key === sortCfg.col);
        if (ci >= 0) {
          const dir = sortCfg.dir === 'asc' ? 1 : -1;
          sortedRows = [...rows].sort((a, b) => {
            const va = a.sv?.[ci];
            const vb = b.sv?.[ci];
            if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
            return String(va ?? '').localeCompare(String(vb ?? '')) * dir;
          });
        }
      }

      let emphKey = sortCfg ? sortCfg.col : (st.spotlight && tableId ? SPOT_DEFAULT_COL[tableId] : null);
      let ci = emphKey ? columns.findIndex((c) => c.key === emphKey) : -1;
      if (ci < 0 && st.spotlight && columns.length) ci = columns.length - 1;

      let peakIdx = -1;
      let peakVal = -Infinity;
      const absVals = [];
      if (ci >= 0) {
        sortedRows.forEach((row, ri) => {
          const raw = row.sv?.[ci];
          const num = typeof raw === 'number' && Number.isFinite(raw) ? Math.abs(raw) : null;
          absVals[ri] = num;
          if (num != null && num < 1e9 && num > peakVal) {
            peakVal = num;
            peakIdx = ri;
          }
        });
      }

      const actNodes = allActiveNodes();
      const thead = columns.map((col, idx) => {
        const isSort = sortCfg && sortCfg.col === col.key;
        const isEmph = idx === ci;
        const arrow = isSort
          ? `<span class="fsp-sarr">${sortCfg.dir === 'desc' ? '▼' : '▲'}</span>`
          : (isEmph && st.spotlight ? '<span class="fsp-sarr fsp-sarr-spot">✦</span>' : '');
        const attr = tableId ? ` data-fsp-sort="${escHtml(tableId)}:${escHtml(col.key)}" tabindex="0"` : '';
        const ariaSort = tableId
          ? ` aria-sort="${isSort ? (sortCfg.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"`
          : '';
        const colCls = [col.cls || '', isEmph ? 'fsp-emph' : ''].filter(Boolean).join(' ');
        return `<th${colCls ? ` class="${colCls}"` : ''}${attr}${ariaSort} title="${escHtml(tr('fsp.sortTip', { col: col.label }))}">${escHtml(col.label)}${arrow}</th>`;
      }).join('');

      let tbody = '';
      if (!sortedRows.length) {
        tbody = `<tr><td colspan="${columns.length}" class="fsp-mu fsp-emp">${escHtml(emptyText || tr('fsp.emptyFiltered'))}</td></tr>`;
      } else {
        tbody = sortedRows.map((row, ri) => {
          const rowClasses = [];
          if (row.f && actNodes.some((z) => `${z.k}:${z.v}` === row.f)) rowClasses.push('fsp-on');
          if (row.sel) rowClasses.push('fsp-sel');
          if (row.warn) rowClasses.push('fsp-warnrow');
          else if (row.hot) rowClasses.push('fsp-hotrow');
          if (row.cls) rowClasses.push(row.cls);
          const trAttr = `${rowClasses.length ? ` class="${rowClasses.join(' ')}"` : ''}${row.f ? ` data-fsp-f="${escHtml(row.f)}" tabindex="0"` : ''}`;
          const tds = row.cells.map((cellHtml, j) => {
            const col = columns[j] || {};
            const act = j === ci;
            const v = act ? absVals[ri] : null;
            const isPeak = act && ri === peakIdx && peakVal > 0;
            const hasBar = act && peakVal > 0 && v != null && v > 0 && !col.noBar;
            const tdCls = [col.cls || '', act ? 'fsp-emph' : '', hasBar ? 'fsp-sbar' : '', isPeak ? 'fsp-peak' : ''].filter(Boolean).join(' ');
            const tdStyle = hasBar ? ` style="--fsp-sw:${Math.min(100, (v / peakVal) * 100).toFixed(0)}%"` : '';
            return `<td${tdCls ? ` class="${tdCls}"` : ''}${tdStyle}>${cellHtml}</td>`;
          }).join('');
          return `<tr${trAttr}>${tds}</tr>`;
        }).join('');
      }
      return `<table class="fsp-tbl ${cls}"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>`;
    }

    const scopeLink = (f, html, title = '') => `<span class="fsp-lk" role="button" tabindex="0" data-fsp-f="${escHtml(f)}"${title ? ` title="${escHtml(title)}"` : ''}>${html}</span>`;
    const dotSpan = (colorVar) => {
      const bg = String(colorVar || '').startsWith('var(') ? colorVar : `var(--fsp-${colorVar})`;
      return `<i class="fsp-dot" style="background:${bg}"></i>`;
    };
    const vizDotSpan = (semantic, tier = 'mid') => `<i class="fsp-dot" style="background:var(--ag-viz-${semantic}-${tier})"></i>`;
    const kindLabel = (k) => tr(`fsp.kind.${k}`);

    const formatScopeLabel = (node) => {
      if (!node) return '';
      if (node.k === 'req') return `R${node.v}`;
      if (node.k === 'step') return `S${node.v}`;
      if (node.k === 'range') return `R${String(node.v).replace('-', '–R')}`;
      if (node.k === 'srange') return `S${String(node.v).replace('-', '–S')}`;
      if (node.k === 'mrange') return `${String(node.v).replace('-', '–')}K`;
      if (node.k === 'trange') {
        const [a, b] = String(node.v).split(',').map(Number);
        const nowTxt = tr('fsp.now');
        return `${formatRelSec(a, nowTxt)}~${formatRelSec(b, nowTxt)}`;
      }
      if (node.k === 'prompt') {
        const p = promptById(node.v);
        return p ? `${p.id} ${p.title.slice(0, 12)}` : node.v;
      }
      if (node.k === 'fset') return tr('fsp.filesCount', { n: String(node.v).split(',').length });
      if (node.k === 'flag') return tr(`fsp.flag.${node.v}`);
      if (node.k === 'cat') return node.v === 'all' ? tr('fsp.all') : tr(`fsp.cat.${node.v}`);
      if (node.k === 'inj') {
        const ld = getLedger();
        const found = (ld.contextStructure?.injectedItems || []).find((x) => x.itemId === node.v) || st.adHocInjectedItems.get(node.v);
        return found ? String(found.name || found.label || node.v) : String(node.v);
      }
      if (node.k === 'ev') return tr(`fsp.ev.${node.v}`);
      if (node.k === 'agent') return node.v === 'main' ? tr('fsp.agentMain') : node.v;
      if (node.k === 'tok') {
        if (node.v === 'cache_write') return tr('fsp.tok.cacheWrite');
        if (node.v === 'fresh') return tr('fsp.tok.fresh');
        if (node.v === 'cache') return tr('fsp.tok.cache');
        if (node.v === 'out') return tr('fsp.tok.regularOut');
        if (node.v === 'thinking') return tr('fsp.tok.thinking');
        if (node.v === 'cost') return tr('fsp.col.cost');
        if (node.v === 'total') return tr('fsp.col.total');
      }
      return String(node.v);
    };

    const formatCacheBreakTip = (r) => {
      if (!r || !r.cacheBreak) return '';
      if (r.cacheBreakReason === 'idle_ttl') {
        const min = Math.max(5, Math.round((r.cacheBreakIdleSec || 300) / 60));
        return tr('fsp.flag.cacheBreakTipIdle', { min });
      }
      if (r.cacheBreakReason === 'model_switch') {
        return tr('fsp.flag.cacheBreakTipModel', { from: r.cacheBreakPrevModel || '—', to: r.model || '—' });
      }
      return tr('fsp.flag.cacheBreakTipPrefix');
    };

    const formatCacheBreakShort = (r) => {
      if (!r || !r.cacheBreak) return '';
      if (r.cacheBreakReason === 'idle_ttl') {
        const min = Math.max(5, Math.round((r.cacheBreakIdleSec || 300) / 60));
        return tr('fsp.flag.reasonIdle', { min });
      }
      if (r.cacheBreakReason === 'model_switch') {
        return tr('fsp.flag.reasonModel', { from: r.cacheBreakPrevModel || '—', to: r.model || '—' });
      }
      return tr('fsp.flag.reasonPrefix');
    };

    const flagTagHtml = (r) => {
      const tags = [];
      if (r.isStreaming) tags.push(`<span class="fsp-ru">${escHtml(tr('fsp.stage.streaming'))}</span>`);
      if (r.isFailed) tags.push(scopeLink('flag:failed', `<span class="fsp-bad">${escHtml(tr('fsp.flag.failed'))}</span>`));
      if (r.isInterrupted) tags.push(scopeLink('flag:interrupted', `<span class="fsp-wa">${escHtml(tr('fsp.flag.interrupted'))}</span>`));
      if (r.retryCount > 0) tags.push(scopeLink('flag:retry', `<span class="fsp-wa">${escHtml(tr('fsp.flag.retryN', { n: r.retryCount }))}</span>`));
      if (r.cacheBreak) {
        const brTip = formatCacheBreakTip(r);
        tags.push(scopeLink('flag:cache_break', `<span class="fsp-wa">${escHtml(tr('fsp.flag.cache_break'))}</span>`, brTip));
      }
      if (r.compactedFrom > 0) tags.push(scopeLink('flag:compacted', `<span class="fsp-ok">${escHtml(tr('fsp.flag.compacted'))}</span>`));
      return tags.join(' ') || '<span class="fsp-mu">—</span>';
    };

    const buildCatLegendBar = () => {
      const ld = getLedger();
      const cs = ld.contextStructure;
      const items = Array.isArray(cs?.items) ? cs.items : [];
      if (!items.some((it) => Number(it?.tokens || 0) > 0)) return '';
      const activeCat = emk('cat');
      const estTag = cs?.isEstimated ? `<span class="fsp-est-tag">${escHtml(tr('fsp.estimatedBadge'))}</span>` : '';
      return `<div class="fsp-catbar">${estTag}${items.map((it) => {
        const nm = tr(`fsp.cat.${it.key}`);
        const isCatOn = activeCat === it.key;
        const onCls = isCatOn ? ' fsp-on' : '';
        return `<span class="fsp-catpill${onCls}" role="button" tabindex="0" aria-pressed="${isCatOn ? 'true' : 'false'}" data-fsp-f="cat:${escHtml(it.key)}"><i class="fsp-dot" style="background:${resolveCatCssVar(it.key)}"></i>${escHtml(nm)} <b>${escHtml(formatTokK(it.tokens))}</b> <span class="fsp-mu">${it.pct.toFixed(0)}%</span></span>`;
      }).join('')}</div>`;
    };

    const buildRefreshBtnHtml = (cardId) => (
      `<button class="fsp-rfbtn" type="button" data-fsp-rf="${escHtml(cardId)}" title="${escHtml(tr('fsp.ui.refreshCard'))}" aria-label="${escHtml(tr('fsp.ui.refreshCard'))}"><svg viewBox="0 0 16 16"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.4v3.2h-3.2"/></svg></button>`
    );

    const buildViewSegHtml = (cardId, items, curVal, actAttr = 'data-fsp-vsw') => {
      if (!Array.isArray(items) || !items.length) return '';
      const btns = items.map(([val, lbl]) => {
        const isOn = curVal === val;
        return `<button type="button" class="${isOn ? 'fsp-on' : ''}" aria-pressed="${isOn ? 'true' : 'false'}" ${actAttr}="${escHtml(cardId)}:${escHtml(val)}">${escHtml(lbl)}</button>`;
      }).join('');
      return `<span class="fsp-vseg" role="group" data-fsp-seg-for="${escHtml(cardId)}">${btns}</span>`;
    };

    const buildDimBarHtml = (cardId, dims, activeDim) => {
      if (!Array.isArray(dims) || !dims.length) return '';
      const hasSolo = Boolean(activeDim && dims.some((d) => d.key === activeDim));
      const tip = tr('fsp.dim.soloTip');
      return `<div class="fsp-dimbar${hasSolo ? ' has-solo' : ''}">${dims.map((d) => {
        const isSolo = hasSolo && d.key === activeDim;
        return `<button type="button" class="fsp-dimpill${isSolo ? ' fsp-solo' : ''}" style="--dim-c:${d.color}" aria-pressed="${isSolo ? 'true' : 'false'}" data-fsp-dim="${escHtml(cardId)}:${escHtml(d.key)}" title="${escHtml(tip)}"><i class="fsp-sw"></i><span>${escHtml(d.label)}</span>${d.valText ? `<b>${escHtml(d.valText)}</b>` : ''}</button>`;
      }).join('')}</div>`;
    };

    const buildCardHead = (id, metaHtml, tier, extraHtml = '') => {
      const isFs = st.fsId === id;
      const spCls = tier === 'XL' ? ' fsp-s-xl' : (tier === 'FS' ? ' fsp-s-fs' : (tier === 'L' ? ' fsp-s-l' : ''));
      const spBadge = tier && tier !== 'XS' ? `<i class="fsp-spec${spCls}">${escHtml(tierLabel(tier))}</i>` : '';
      const rfHtml = (tier && tier !== 'S' && tier !== 'XS') ? buildRefreshBtnHtml(id) : '';
      const fsTxt = isFs ? tr('fsp.fs.backShort') : '⛶';
      const fsTitle = isFs ? tr('fsp.fs.backTip') : tr('fsp.fs.enterTip');
      return `<div class="fsp-h" data-fsp-hid="${escHtml(id)}" data-fsp-drag="${escHtml(id)}"><b data-fsp-drag="${escHtml(id)}">${escHtml(cardTitle(id))}</b>${spBadge}<span class="fsp-me">${metaHtml}</span>${extraHtml}${rfHtml}<button class="fsp-fsbtn" type="button" data-fsp-fs="${escHtml(id)}" title="${escHtml(fsTitle)}" aria-label="${escHtml(fsTitle)}" aria-pressed="${isFs ? 'true' : 'false'}">${escHtml(fsTxt)}</button></div>`;
    };

    const buildRzHandles = (id, cardMode) => {
      if (cardMode === 'sum' || cardMode === 'fs') return '';
      const b = st.lastBoxes[id];
      let hasL = false;
      let hasR = true;
      if (b) {
        if (b.mode === 'pan') {
          hasL = b.numCols > 1 && b.col > 0 && id !== 'overview-kpi';
          hasR = b.numCols > 1 && b.col < b.numCols - 1 && id !== 'overview-kpi';
        } else if (b.mode === 'grid24') {
          hasL = b.colIdx > 0;
          const visCnt = st.cardsCfg.filter((c) => c.vis).length;
          hasR = (b.colIdx < (b.rowLen || 1) - 1) || (b.sp24 === 24 && visCnt > 1);
        }
      }
      return `<i class="fsp-rz fsp-rz-l${hasL ? '' : ' fsp-off'}" data-fsp-rz="${id}:l"></i>`
        + `<i class="fsp-rz fsp-rz-r${hasR ? '' : ' fsp-off'}" data-fsp-rz="${id}:r"></i>`
        + `<i class="fsp-rz fsp-rz-b" data-fsp-rz="${id}:b"></i>`
        + `<i class="fsp-rz fsp-rz-br${hasR ? '' : ' fsp-off'}" data-fsp-rz="${id}:br"></i>`;
    };

    // ==================== 卡片 1: 总览 (overview-kpi) ====================
    function buildOverviewKpiDefs(cellW = 180) {
      const ld = getLedger();
      const sc = getScopedStats();
      const tot = sc || ld.totals;
      const isScoped = Boolean(sc);
      const narrowCell = cellW < 150;
      const limitK = Math.max(1, ld.contextLimit / 1000);
      const usedK = ld.contextUsed / 1000;
      const usedPct = (ld.contextUsed / Math.max(1, ld.contextLimit)) * 100;
      const remK = Math.max(0, (ld.compactThreshold - ld.contextUsed) / 1000);
      const hasReqs = (tot.reqCount || 0) > 0 && Array.isArray(ld.requests) && ld.requests.length > 0;
      const costStr = !hasReqs ? '—' : (tot.hasAnyPriced ? formatUsd(tot.totalCostUSD, 2) : tr('fsp.unpriced'));
      const saveStr = !hasReqs
        ? '—'
        : (tot.hasAnyPriced
          ? `${tr('fsp.kpi.savedPrefix')} ${formatUsd(tot.cacheSavingsUSD, 2)}${(!narrowCell && tot.unpricedCount) ? ` · ${tr('fsp.unpricedN', { n: tot.unpricedCount })}` : ''}`
          : (tot.unpricedCount ? tr('fsp.unpricedN', { n: tot.unpricedCount }) : '—'));
      const hitStr = tot.cacheHitPct != null ? `${tot.cacheHitPct.toFixed(1)}%` : '—';
      const tpsVal = isScoped ? tot.avgTps : (ld.requests[0]?.tps ?? tot.avgTps);
      const tpsStr = tpsVal != null ? `${Math.round(tpsVal)} t/s` : '—';
      const p50Str = tot.ttftP50 != null ? `${tot.ttftP50.toFixed(1)}s` : '—';
      const p95Str = tot.ttftP95 != null ? `P95 ${tot.ttftP95.toFixed(1)}s` : '—';
      const latestTtftStr = tot.latestTtft != null ? `${tr('fsp.kpi.latest')} ${tot.latestTtft.toFixed(1)}s` : '—';
      const idleSecVal = (hasReqs && ld.idleSec != null && Number.isFinite(Number(ld.idleSec)))
        ? Math.max(0, Math.floor(Number(ld.idleSec)))
        : null;
      const idleStr = idleSecVal == null
        ? '—'
        : (idleSecVal >= 60 ? `${Math.floor(idleSecVal / 60)}m${String(idleSecVal % 60).padStart(2, '0')}s` : `${idleSecVal}s`);
      const subCnt = Math.max(0, ld.agents.length - 1);
      const bgCnt = ld.commands.filter((c) => c.status === 'background' || c.status === 'running').length;
      const anomSubKey = narrowCell ? 'fsp.kpi.anomalySubShort' : 'fsp.kpi.anomalySub';
      const anomSubRaw = tr(anomSubKey, { fail: tot.failCmdCount + tot.failReqCount, retry: tot.retryCount, brk: tot.cacheBreakCount });
      const anomSub = anomSubRaw !== anomSubKey
        ? anomSubRaw
        : tr('fsp.kpi.anomalySub', { fail: tot.failCmdCount + tot.failReqCount, retry: tot.retryCount, brk: tot.cacheBreakCount });
      const runSubKey = narrowCell ? 'fsp.kpi.runningSubShort' : 'fsp.kpi.runningSub';
      const runSubRaw = tr(runSubKey, { main: ld.isLiveStreaming ? 1 : 0, sub: subCnt, bg: bgCnt });
      const runSub = runSubRaw !== runSubKey
        ? runSubRaw
        : tr('fsp.kpi.runningSub', { main: ld.isLiveStreaming ? 1 : 0, sub: subCnt, bg: bgCnt });

      return [
        {
          label: tr('fsp.kpi.context'),
          val: `${usedPct.toFixed(1)}%`,
          sub: narrowCell ? `${usedK.toFixed(1)}K/${limitK.toFixed(0)}K` : `${usedK.toFixed(1)}K / ${limitK.toFixed(0)}K`,
          ext: `${tr('fsp.kpi.resident')} ${formatTokK(ld.contextStructure.residentTokens)}`,
          tone: usedPct > 86 ? 'fsp-wa' : '',
          col: 'a',
          f: 'cat:all',
          seriesKey: 'ctx'
        },
        {
          label: tr('fsp.kpi.compact'),
          val: `${remK.toFixed(1)}K`,
          sub: tr('fsp.kpi.compactedN', { n: tot.compactionCount }),
          ext: `${tr('fsp.kpi.threshold')} ${formatTokK(ld.compactThreshold)}`,
          tone: remK < 40 ? 'fsp-wa' : '',
          col: 'g',
          f: 'ev:compaction',
          seriesKey: 'rem'
        },
        {
          label: tr('fsp.kpi.cost'),
          val: costStr,
          sub: saveStr,
          ext: tot.hasAnyPriced && tot.reqCount ? `${tr('fsp.kpi.avg')} ${formatUsd(tot.totalCostUSD / tot.reqCount, 3)}` : '—',
          tone: '',
          col: 'g',
          f: 'tok:cost',
          seriesKey: 'cost'
        },
        {
          label: tr('fsp.kpi.cacheHit'),
          val: hitStr,
          sub: tr('fsp.kpi.breaksN', { n: tot.cacheBreakCount }),
          ext: `${formatTokM(tot.cacheReadTokens)}/${formatTokM(tot.freshInputTokens)}`,
          tone: tot.cacheHitPct == null ? '' : (tot.cacheHitPct < 70 ? 'fsp-bad' : (tot.cacheHitPct < 85 ? 'fsp-wa' : 'fsp-ok')),
          col: 't',
          f: 'flag:low_cache',
          seriesKey: 'hit'
        },
        {
          label: tr('fsp.kpi.speed'),
          val: tpsStr,
          sub: isScoped ? tr('fsp.kpi.scopedAvg', { n: tot.reqCount }) : (ld.isLiveStreaming ? tr('fsp.stage.streaming') : tr('fsp.kpi.reqsN', { n: tot.reqCount })),
          ext: tot.avgTps != null ? `${tr('fsp.kpi.avg')} ${Math.round(tot.avgTps)} t/s` : '—',
          tone: '',
          col: 'b',
          f: 'phase:out',
          seriesKey: 'tps'
        },
        {
          label: tr('fsp.kpi.anomaly'),
          val: String(tot.anomalyCount),
          sub: anomSub,
          ext: tot.reqCount ? `${((tot.anomalyCount / tot.reqCount) * 100).toFixed(1)}%` : '0%',
          tone: tot.anomalyCount > 0 ? 'fsp-bad' : '',
          col: 'x',
          f: 'flag:anomaly',
          seriesKey: 'err'
        },
        {
          label: tr('fsp.kpi.totalTok'),
          val: formatTokM(tot.totalTokens),
          sub: isScoped ? `${tot.reqCount}/${ld.requests.length}` : tr('fsp.kpi.reqsN', { n: tot.reqCount }),
          ext: `${tr('fsp.kpi.outShort')}${formatTokK(tot.outputTokens)}·${tr('fsp.kpi.thinkShort')}${formatTokK(tot.thinkingTokens)}`,
          tone: '',
          col: 't',
          f: 'tok:total',
          seriesKey: 'tok'
        },
        {
          label: tr('fsp.kpi.duration'),
          val: tot.durationSec > 0 ? formatHms(tot.durationSec) : '—',
          sub: isScoped ? `${tot.stepCount}/${ld.steps.length}` : tr('fsp.kpi.stepsN', { n: ld.steps.length }),
          ext: ld.toolExecEstimated ? tr('fsp.estimatedBadge') : tr('fsp.kpi.measured'),
          tone: '',
          col: 'm',
          f: 'phase:dur',
          seriesKey: 'dur'
        },
        {
          label: tr('fsp.kpi.ttftP50'),
          val: p50Str,
          sub: latestTtftStr,
          ext: (tot.ttftP95 != null && tot.ttftMax != null && Math.abs(tot.ttftMax - tot.ttftP95) >= 0.05)
            ? `P95 ${tot.ttftP95.toFixed(1)}s/${tot.ttftMax.toFixed(1)}s`
            : p95Str,
          tone: tot.ttftP50 != null && tot.ttftP50 > 6 ? 'fsp-wa' : '',
          col: 'a',
          f: 'phase:ttft',
          seriesKey: 'ttft'
        },
        {
          label: tr('fsp.kpi.thinkShare'),
          val: `${Math.round(tot.thinkingSharePct)}%`,
          sub: `${formatTokK(tot.thinkingTokens)}/${formatTokK(tot.outputTokens)}`,
          ext: tr('fsp.kpi.thinkNoDouble'),
          tone: '',
          col: 'p',
          f: 'tok:thinking',
          seriesKey: 'think'
        },
        {
          label: tr('fsp.kpi.cacheIdle'),
          val: idleStr,
          sub: tr('fsp.kpi.breaksN', { n: tot.cacheBreakCount }),
          ext: tr('fsp.kpi.sinceLastReq'),
          tone: '',
          col: 'm',
          f: 'flag:cache_break',
          seriesKey: 'idle'
        },
        {
          label: tr('fsp.kpi.running'),
          val: String(ld.runningCount),
          sub: runSub,
          ext: tr('fsp.kpi.agentsTotal', { n: ld.agents.length }),
          tone: ld.runningCount > 0 ? 'fsp-ru' : '',
          col: 'b',
          f: 'tool:model',
          seriesKey: 'run'
        }
      ];
    }

    function paintOverviewCard(e, w, h, cardMode) {
      const ld = getLedger();
      const iw = Math.max(160, w - 24);
      const tier = computeCardTier('overview-kpi', w, h, cardMode);
      toggleCls(e, 'fsp-fs', cardMode === 'fs');
      e.classList.remove('fsp-sum');

      const n = tier === 'S' ? 6 : 12;
      const twoRow = resolveOverviewTwoRow(w, st.lastOvTwoRow);
      const cols = w < 560 ? 3 : ((n === 6 || twoRow) ? 6 : 12);
      const rowCnt = Math.ceil(n / cols);
      const overhead = (tier === 'L' || tier === 'XL') ? (w < 860 ? 116 : 84) : 48;
      const perRowH = (h - overhead) / Math.max(1, rowCnt);
      const showSub3 = cardMode === 'fs' || ((tier === 'L' || tier === 'XL') && perRowH >= 86);
      toggleCls(e, 'fsp-ov-compact', perRowH < 78);
      const cellW = iw / Math.max(1, cols);
      const cmapCls = tier === 'FS' ? 'fsp-cmap fsp-fscmap' : ((tier === 'L' || tier === 'XL') ? 'fsp-cmap fsp-tall' : 'fsp-cmap');
      const isFs = st.fsId === 'overview-kpi';
      const mm = getMatchState();
      const isScoped = mm.on;
      const actNodes = allActiveNodes();

      const stageKey = ld.isLiveStreaming ? 'fsp.stage.streaming' : (ld.runningCount > 0 ? 'fsp.stage.tool' : 'fsp.stage.idle');
      const stageText = tr(stageKey);
      const spinHtml = ld.isLiveStreaming || ld.runningCount > 0 ? '<span class="fsp-spin">⠋</span> ' : '';
      const spCls = tier === 'XL' ? ' fsp-s-xl' : (tier === 'FS' ? ' fsp-s-fs' : (tier === 'L' ? ' fsp-s-l' : ''));
      const spBadge = w > 390 ? `<i class="fsp-spec${spCls}">${escHtml(tierLabel(tier))}</i>` : '';
      const ovFsTitle = isFs ? tr('fsp.fs.backTip') : tr('fsp.fs.enterTip');
      const fsBtn = `<button class="fsp-fsbtn" type="button" data-fsp-fs="overview-kpi" title="${escHtml(ovFsTitle)}" aria-label="${escHtml(ovFsTitle)}" aria-pressed="${isFs ? 'true' : 'false'}">${escHtml(isFs ? tr('fsp.fs.backShort') : '⛶')}</button>`;

      // 仅在会话存在真实任务清单时显示步进格 + 同色系连续平滑进度条
      let taskHtml = '';
      if (ld.taskProgress && ld.taskProgress.total > 0) {
        const segs = ld.taskProgress.items.slice(0, 12).map((tk) => {
          const bg = tk.status === 'completed' ? 'var(--fsp-g)' : (tk.status === 'in_progress' ? 'var(--fsp-b)' : '');
          return `<i class="${tk.status === 'in_progress' ? 'fsp-cur' : ''}"${bg ? ` style="background:${bg}"` : ''}></i>`;
        }).join('');
        const inProgCnt = ld.taskProgress.items.filter((tk) => tk.status === 'in_progress').length;
        const pctDone = Math.round(clampNum(((ld.taskProgress.done + inProgCnt * 0.5) / Math.max(1, ld.taskProgress.total)) * 100, 0, 100));
        const pbarHtml = w >= 460 ? `<span class="fsp-task-pbar" role="progressbar" aria-valuenow="${pctDone}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pctDone}%"></i></span>` : '';
        taskHtml = `<span class="fsp-seg"${w < 420 ? ' style="display:none"' : ''}>${segs}</span>${pbarHtml}<span>${ld.taskProgress.done}/${ld.taskProgress.total}</span>`
          + (w > 760 && !isScoped && ld.taskProgress.currentLabel ? `<span class="fsp-mu fsp-p2">${escHtml(ld.taskProgress.currentLabel)}</span>` : '');
      }

      const subTitle = ld.sessionTitle ? `<span class="fsp-mu fsp-p2">${escHtml(ld.sessionTitle)}</span>` : '';
      const kpis = buildOverviewKpiDefs(cellW);

      let html = `<div class="fsp-st" data-fsp-drag="overview-kpi"><i class="fsp-run${ld.isLiveStreaming || ld.runningCount > 0 ? ' fsp-live' : ''}"></i><b data-fsp-drag="overview-kpi">${spinHtml}${escHtml(stageText)}</b>${spBadge}${w > 500 ? subTitle : ''}<span class="fsp-r">${isScoped ? `<span class="fsp-fc">${escHtml(tr('fsp.linkedN', { n: mm.reqs.size }))}</span>` : ''}${taskHtml}${fsBtn}</span></div>`;
      html += `<canvas class="${cmapCls}" data-fsp-v="ctxmap"></canvas>`;
      if (tier === 'L' || tier === 'XL' || tier === 'FS') html += buildCatLegendBar();

      html += `<div class="fsp-k" style="grid-template-columns:repeat(${cols},minmax(0,1fr));${tier === 'FS' ? 'flex:none;height:150px;' : ''}">`;
      const prevVals = st.prevKpiVals || {};
      const nextVals = {};
      html += kpis.slice(0, n).map((k, idx) => {
        const hasBrush = FSP_KPI_BRUSH_SET.has(idx);
        const isOn = actNodes.some((z) => `${z.k}:${z.v}` === k.f);
        const scCls = isScoped && idx >= 2 && idx <= 9 ? ' fsp-scoped' : '';
        const cls = [idx % cols ? '' : 'fsp-f', isOn ? 'fsp-on' : '', scCls.trim()].filter(Boolean).join(' ');
        const tipTxt = hasBrush ? tr('fsp.kpi.brushTip') : tr('fsp.kpi.clickTip');
        const valStr = String(k.val ?? '');
        nextVals[idx] = valStr;
        const changedFlash = Boolean(prevVals[idx] && prevVals[idx] !== valStr && idx !== 10);
        const valCls = [k.tone || '', changedFlash ? 'fsp-kpi-bump' : ''].filter(Boolean).join(' ');
        const lvAttr = idx === 10 ? ' data-fsp-lv="idle"' : '';
        return `<div class="${cls}" role="button" tabindex="0" aria-pressed="${isOn ? 'true' : 'false'}" data-fsp-f="${escHtml(k.f)}" data-fsp-kp="${idx}"${hasBrush ? ' data-fsp-brush="1"' : ''} title="${escHtml(tipTxt)}"><canvas class="fsp-kbg" data-fsp-v="kp${idx}"></canvas><span>${escHtml(k.label)}</span><b class="${valCls}"${lvAttr}>${escHtml(valStr)}</b><span>${escHtml(k.sub)}</span>${showSub3 ? `<em>${escHtml(k.ext)}</em>` : ''}</div>`;
      }).join('');
      st.prevKpiVals = nextVals;
      html += '</div>';

      if (tier === 'XL' && ld.prompts.length) {
        const curP = getScopeVal('prompt');
        html += `<div class="fsp-pstrip"><span class="fsp-mu">${escHtml(tr('fsp.ov.recentPrompts'))}</span>${ld.prompts.slice(0, 6).map((p) => {
          const rng = p.reqStart != null ? `R${p.reqStart}-${p.reqEnd}` : '';
          return `<span class="fsp-ppill${curP === p.id ? ' fsp-on' : ''}" role="button" tabindex="0" aria-pressed="${curP === p.id ? 'true' : 'false'}" data-fsp-f="prompt:${escHtml(p.id)}"><b>${escHtml(p.id)}</b> ${escHtml(p.title.slice(0, 16))} <span class="fsp-mu">${escHtml(rng)}</span></span>`;
        }).join('')}</div>`;
      } else if (tier === 'FS') {
        const pRows = ld.prompts.map((p) => {
          const sub = p.reqStart != null ? ld.requests.filter((r) => r.n >= p.reqStart && r.n <= p.reqEnd) : [];
          let pCost = 0;
          let priced = 0;
          for (const r of sub) if (r.isPriced && Number.isFinite(r.costUSD)) { pCost += r.costUSD; priced++; }
          return {
            f: `prompt:${p.id}`,
            cells: [
              escHtml(p.id),
              p.reqStart != null ? `R${p.reqStart}–${p.reqEnd}` : '—',
              escHtml(p.title),
              p.firstStep != null ? `S${p.firstStep}` : '—',
              `+${formatTokK(p.freshTokens)}`,
              priced > 0 ? pCost.toFixed(3) : escHtml(tr('fsp.unpriced'))
            ],
            sv: [p.turnIndex, p.reqStart || 0, p.title, p.firstStep || 0, p.freshTokens, priced > 0 ? pCost : -1]
          };
        });
        const cRows = (ld.contextStructure.items || []).map((it, idx) => ({
          f: `cat:${it.key}`,
          cells: [
            `<i class="fsp-dot" style="background:${resolveCatCssVar(it.key)}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
            escHtml(it.resident ? tr('fsp.cat.resident') : tr('fsp.cat.dynamic')),
            escHtml(formatTokK(it.tokens)),
            `${it.pct.toFixed(1)}%`
          ],
          sv: [tr(`fsp.cat.${it.key}`), idx, it.tokens, it.pct]
        }));
        const pTbl = renderSortableTable({
          tableId: 'ov_prompts',
          cls: 'fsp-li3',
          columns: [
            { key: 'turn', label: tr('fsp.col.turn') },
            { key: 'range', label: tr('fsp.col.range') },
            { key: 'prompt', label: tr('fsp.col.prompt') },
            { key: 'step', label: tr('fsp.col.step') },
            { key: 'fresh', label: tr('fsp.col.fresh') },
            { key: 'cost', label: tr('fsp.col.cost') }
          ],
          rows: pRows,
          emptyText: tr('fsp.emptyPrompts')
        });
        const cTbl = renderSortableTable({
          tableId: 'ov_cats',
          cls: 'fsp-li',
          columns: [
            { key: 'cat', label: tr('fsp.col.category') },
            { key: 'attr', label: tr('fsp.col.attribute') },
            { key: 'tokens', label: tr('fsp.col.used') },
            { key: 'pct', label: tr('fsp.col.share') }
          ],
          rows: cRows,
          emptyText: tr('fsp.emptyData')
        });
        html += iw >= 680
          ? `<div class="fsp-split2" style="margin-top:8px"><div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.ov.promptLedger', { n: ld.prompts.length }))}<span>${escHtml(tr('fsp.ov.promptLedgerSub'))}</span></div><div class="fsp-bd">${pTbl}</div></div><div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.ov.ctxAudit'))}<span>${escHtml(ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge'))}</span></div><div class="fsp-bd">${cTbl}</div></div></div>`
          : `<div class="fsp-bd" style="margin-top:8px">${pTbl}<hr>${cTbl}</div>`;
      }
      html += buildRzHandles('overview-kpi', cardMode);
      const tops = Array.from(e.querySelectorAll('.fsp-bd')).map((b) => b.scrollTop);
      e.innerHTML = html;
      st.canvasListDirty = true;
      e.querySelectorAll('.fsp-bd').forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
    }

    // ==================== 卡片 2: 请求明细 (request-cost) ====================
    function buildReqHeaderLinks(nar) {
      const pool = getParentReqs();
      let sl = 0; let lo = 0; let re = 0; let fa = 0; let br = 0;
      for (const r of pool) {
        if (r.ttftSec != null && r.ttftSec > 6) sl++;
        if (r.flags.includes('low_cache')) lo++;
        if (r.retryCount > 0) re++;
        if (r.isFailed || rxOf(r.n).fail) fa++;
        if (r.cacheBreak) br++;
      }
      const anom = fa + re + br;
      if (nar) {
        return `${scopeLink('flag:low_cache', `${escHtml(tr('fsp.flag.lowCacheShort'))} ${lo}`)} ${scopeLink('flag:failed', `${escHtml(tr('fsp.flag.failed'))} ${fa}`)}`;
      }
      return [
        scopeLink('flag:anomaly', `${escHtml(tr('fsp.flag.anomaly'))} ${anom}`),
        scopeLink('flag:slow_ttft', `${escHtml(tr('fsp.flag.slowTtftShort'))} ${sl}`),
        scopeLink('flag:low_cache', `${escHtml(tr('fsp.flag.low_cache'))} ${lo}`),
        scopeLink('flag:retry', `${escHtml(tr('fsp.flag.retry'))} ${re}`),
        scopeLink('flag:failed', `${escHtml(tr('fsp.flag.failed'))} ${fa}`)
      ].join(' &nbsp;');
    }

    function buildReqTableHtml(iw, tier) {
      const effW = isRtl() ? Math.round(iw * 0.72) : iw;
      const lv = ((tier === 'FS' && effW >= 900) || effW >= 940) ? 4 : (effW >= 700 ? 3 : (effW >= 550 ? 2 : (effW >= 420 ? 1 : 0)));
      // 超窄并排/窄栏（内宽 < 355px）隐藏最右标记列，保留核心数值列，避免标记文本竖向半字硬切；点击行可在抽屉查看完整标记
      const flagMinLv = effW < 355 ? 1 : 0;
      const pool = getParentReqs();
      const maxDur = Math.max(0.5, ...pool.map((x) => (Number.isFinite(x.totalDurationSec) && x.totalDurationSec > 0 ? x.totalDurationSec : 0)));
      const allCols = [
        { key: 'n', label: tr('fsp.col.req'), minLv: 0, render: (r) => `R${r.n}`, sv: (r) => r.n },
        { key: 'step', label: tr('fsp.col.step'), minLv: 2, render: (r) => `S${r.stepIndex}`, sv: (r) => r.stepIndex },
        { key: 'time', label: tr('fsp.col.time'), minLv: 4, render: (r) => `<span class="fsp-mu">${escHtml(formatClock(r.timestampMs))}</span>`, sv: (r) => r.timestampMs },
        { key: 'agent', label: tr('fsp.col.agent'), minLv: 4, render: (r) => escHtml(r.agentRole === 'main' ? tr('fsp.agentMainShort') : r.agentName.slice(0, 6)), sv: (r) => r.agentName },
        { key: 'ctx', label: tr('fsp.col.ctx'), minLv: 4, render: (r) => escHtml(formatTokK(r.contextTokens)), sv: (r) => r.contextTokens },
        { key: 'fresh', label: tr('fsp.col.fresh'), minLv: 1, render: (r) => escHtml(formatTokK(r.freshInputTokens)), sv: (r) => r.freshInputTokens },
        { key: 'cache', label: tr('fsp.col.cache'), minLv: 2, render: (r) => escHtml(formatTokK(r.cacheReadTokens)), sv: (r) => r.cacheReadTokens },
        {
          key: 'hit', label: tr('fsp.col.hit'), minLv: 0,
          render: (r) => {
            if (r.cacheHitPct == null) return '<span class="fsp-mu">—</span>';
            const txt = `${r.cacheHitPct.toFixed(1)}%`;
            if (r.cacheHitPct < 70) return `<span class="fsp-bad">${txt}</span>`;
            if (r.cacheHitPct < 85) return `<span class="fsp-wa">${txt}</span>`;
            return `<span class="fsp-ok">${txt}</span>`;
          },
          sv: (r) => (r.cacheHitPct ?? -1)
        },
        { key: 'out', label: tr('fsp.col.out'), minLv: 0, render: (r) => r.outputTokens.toLocaleString('en'), sv: (r) => r.outputTokens },
        { key: 'thinking', label: tr('fsp.col.thinking'), minLv: 2, render: (r) => r.thinkingTokens.toLocaleString('en'), sv: (r) => r.thinkingTokens },
        {
          key: 'ttft', label: tr('fsp.col.ttft'), minLv: 0,
          render: (r) => {
            if (r.ttftSec == null) return '<span class="fsp-mu">—</span>';
            const s = `${r.ttftSec.toFixed(1)}s`;
            return r.ttftSec > 6 ? `<span class="fsp-wa">${s}</span>` : s;
          },
          sv: (r) => (r.ttftSec ?? -1)
        },
        {
          key: 'tool', label: tr('fsp.col.tool'), minLv: 4,
          render: (r) => (r.toolDurationSec > 0 ? `${r.toolDurEstimated ? tr('fsp.approxPrefix') : ''}${r.toolDurationSec.toFixed(1)}s` : '<span class="fsp-mu">—</span>'),
          sv: (r) => r.toolDurationSec
        },
        {
          key: 'dur', label: tr('fsp.col.dur'), minLv: 1,
          render: (r) => (r.totalDurationSec > 0 ? `${r.totalDurationSec.toFixed(1)}s` : '<span class="fsp-mu">—</span>'),
          sv: (r) => r.totalDurationSec
        },
        { key: 'tps', label: 't/s', minLv: 1, render: (r) => (r.tps != null ? String(Math.round(r.tps)) : '<span class="fsp-mu">—</span>'), sv: (r) => (r.tps ?? -1) },
        {
          key: 'cost', label: tr('fsp.col.cost'), minLv: 0,
          render: (r) => (r.isPriced && Number.isFinite(r.costUSD) ? r.costUSD.toFixed(3) : `<span class="fsp-mu">${escHtml(tr('fsp.unpriced'))}</span>`),
          sv: (r) => (r.isPriced && Number.isFinite(r.costUSD) ? r.costUSD : -1)
        },
        {
          key: 'dist', label: tr('fsp.col.durBar'), minLv: 3, cls: 'fsp-v', noBar: true,
          render: (r) => {
            const rawTot = Number(r.totalDurationSec || 0);
            if (!(rawTot > 0)) return '<span class="fsp-mu fsp-v-empty">—</span>';
            const tot = Math.max(0.1, rawTot);
            const tt = Math.max(0, Number(r.ttftSec || 0));
            const outD = Math.max(0, Number(r.modelDurationSec || 0) - tt);
            const tlD = Math.max(0, Number(r.toolDurationSec || 0));
            const wPct = Math.max(8, Math.min(100, (tot / maxDur) * 100)).toFixed(0);
            const hasParts = (tt + outD + tlD) > 0.01;
            const segsHtml = hasParts
              ? `<i style="width:${((tt / tot) * 100).toFixed(1)}%;background:var(--ag-viz-system-mid)"></i><i style="width:${((outD / tot) * 100).toFixed(1)}%;background:var(--ag-viz-output-mid)"></i><i style="width:${((tlD / tot) * 100).toFixed(1)}%;background:var(--ag-viz-tool-mid)"></i>`
              : '<i style="width:100%;background:var(--ag-viz-output-mid)"></i>';
            return `<div class="fsp-bar-track"><div style="width:${wPct}%"><div class="fsp-bar">${segsHtml}</div></div></div>`;
          },
          sv: (r) => r.totalDurationSec
        },
        { key: 'flag', label: tr('fsp.col.flag'), minLv: flagMinLv, cls: 'fsp-fl', noBar: true, render: (r) => flagTagHtml(r), sv: (r) => r.flags.join(',') }
      ];
      const cols = allCols.filter((c) => c.minLv <= lv);
      const lim = tier === 'FS' ? 240 : (tier === 'XL' ? 160 : 90);
      const rows = pool.slice(0, lim).map((r) => ({
        f: `req:${r.n}`,
        sel: r.n === st.selReqNum,
        warn: r.isFailed || r.cacheBreak || r.retryCount > 0 || rxOf(r.n).fail,
        hot: r.compactedFrom > 0,
        cls: r.isStreaming ? 'fsp-lvr' : '',
        cells: cols.map((c) => c.render(r)),
        sv: cols.map((c) => c.sv(r))
      }));
      return {
        lv,
        html: renderSortableTable({
          tableId: 'req',
          cls: `fsp-req ${lv >= 3 ? 'fsp-vz' : (iw < 290 ? 'fsp-s0' : '')}`,
          columns: cols,
          rows,
          emptyText: tr('fsp.emptyRequests')
        })
      };
    }

    function buildReqSummaryFoot(iw) {
      const ld = getLedger();
      const core = getCore();
      const pool = getParentReqs();
      const poolSet = new Set(pool.map((r) => r.n));
      const agg = (core && typeof core.computeFullSessionScopedStats === 'function')
        ? core.computeFullSessionScopedStats(ld, poolSet, null)
        : ld.totals;
      const sc = getScopedStats();
      const subNote = (sc && sc.reqCount !== agg.reqCount)
        ? ` <span class="fsp-ru">(${escHtml(tr('fsp.req.focusedN', { n: sc.reqCount, cost: sc.hasAnyPriced ? formatUsd(sc.totalCostUSD, 2) : tr('fsp.unpriced') }))})</span>`
        : '';
      const costDisp = agg.reqCount === 0 ? '—' : (agg.hasAnyPriced ? formatUsd(agg.totalCostUSD, 2) : tr('fsp.unpriced'));
      return `<div class="fsp-sumfoot"><span>${escHtml(tr('fsp.req.listCount'))} <b>${agg.reqCount}</b>${subNote}</span>`
        + `<span>${escHtml(tr('fsp.col.total'))} <b>${escHtml(formatTokM(agg.totalTokens))}</b></span>`
        + (iw >= 720 ? `<span>${escHtml(tr('fsp.col.fresh'))} <b>${escHtml(formatTokM(agg.freshInputTokens))}</b> · ${escHtml(tr('fsp.col.cache'))} <b>${escHtml(formatTokM(agg.cacheReadTokens))}</b></span>` : '')
        + `<span>${escHtml(tr('fsp.col.hit'))} <b>${agg.cacheHitPct != null ? `${agg.cacheHitPct.toFixed(1)}%` : '—'}</b></span>`
        + (iw >= 600 && agg.ttftP50 != null ? `<span>P50 <b>${agg.ttftP50.toFixed(1)}s</b> / P95 <b>${(agg.ttftP95 ?? agg.ttftP50).toFixed(1)}s</b></span>` : '')
        + `<span style="margin-inline-start:auto">${escHtml(tr('fsp.req.sumCost'))} <b>${escHtml(costDisp)}</b>${agg.unpricedCount ? ` · ${escHtml(tr('fsp.unpricedN', { n: agg.unpricedCount }))}` : ''}</span></div>`;
    }

    // ==================== 卡片 3: 上下文趋势 (trend-pulse) ====================
    function buildTrendExtra(iw, h, tier) {
      const ld = getLedger();
      const rs = getMatchedReqs();
      const growLim = Math.max(tier === 'FS' ? 24 : 12, Math.ceil((h * 0.45) / 19));
      const topGrow = [...rs]
        .sort((a, b) => b.freshInputTokens - a.freshInputTokens)
        .slice(0, growLim)
        .map((r) => ({
          f: `req:${r.n}`,
          warn: r.isFailed || r.cacheBreak,
          hot: r.compactedFrom > 0,
          cells: [
            `R${r.n}`,
            `S${r.stepIndex}`,
            r.cacheBreak ? escHtml(tr('fsp.flag.cache_break')) : (r.compactedFrom > 0 ? escHtml(tr('fsp.flag.compacted')) : escHtml(r.modelShort)),
            `+${formatTokK(r.freshInputTokens)}`,
            formatTokK(r.contextTokens),
            r.ttftSec != null ? `${r.ttftSec.toFixed(1)}s` : '—'
          ],
          sv: [r.n, r.stepIndex, r.modelShort, r.freshInputTokens, r.contextTokens, r.ttftSec ?? -1]
        }));
      const tG = renderSortableTable({
        tableId: 'tr_grow',
        cls: 'fsp-li3',
        columns: [
          { key: 'n', label: tr('fsp.col.req') },
          { key: 'step', label: tr('fsp.col.step') },
          { key: 'reason', label: tr('fsp.col.reason') },
          { key: 'fresh', label: tr('fsp.col.fresh') },
          { key: 'ctx', label: tr('fsp.col.ctx') },
          { key: 'ttft', label: tr('fsp.col.ttft') }
        ],
        rows: topGrow,
        emptyText: tr('fsp.emptyRequests')
      });

      const cRows = (ld.contextStructure.items || []).map((it, idx) => ({
        f: `cat:${it.key}`,
        cells: [
          `<i class="fsp-dot" style="background:${resolveCatCssVar(it.key)}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
          escHtml(it.resident ? tr('fsp.cat.resident') : tr('fsp.cat.dynamic')),
          formatTokK(it.tokens),
          `${it.pct.toFixed(1)}%`
        ],
        sv: [tr(`fsp.cat.${it.key}`), idx, it.tokens, it.pct]
      }));
      const tC = renderSortableTable({
        tableId: 'tr_cat',
        cls: 'fsp-li',
        columns: [
          { key: 'cat', label: tr('fsp.col.category') },
          { key: 'attr', label: tr('fsp.col.attribute') },
          { key: 'tokens', label: tr('fsp.col.used') },
          { key: 'pct', label: tr('fsp.col.share') }
        ],
        rows: cRows,
        emptyText: tr('fsp.emptyData')
      });

      let extraEv = '';
      if (h >= 480) {
        const mm = getMatchState();
        const msEvs = ld.events
          .filter((ev) => (!mm.on || mm.evs.has(ev.id)) && (ev.type === 'compaction' || ev.type === 'trim' || ev.type === 'cache_break'))
          .slice(0, 10)
          .map((ev) => {
            const dispSum = formatEventDisplaySummary(ev);
            return {
              f: ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`,
              warn: ev.type === 'cache_break',
              cells: [
                ev.stepIndex != null ? `S${ev.stepIndex}` : '—',
                escHtml(dispSum),
                ev.deltaTokens ? `${ev.deltaTokens > 0 ? '+' : ''}${formatTokK(ev.deltaTokens)}` : '—'
              ],
              sv: [ev.stepIndex || 0, dispSum, ev.deltaTokens]
            };
          });
        if (msEvs.length) {
          extraEv = `<hr><div class="fsp-phdr" style="margin-top:4px">${escHtml(tr('fsp.trend.milestones'))}</div>`
            + renderSortableTable({
              tableId: 'dr_ev',
              cls: 'fsp-li',
              columns: [
                { key: 'step', label: tr('fsp.col.step') },
                { key: 'ev', label: tr('fsp.col.event') },
                { key: 'delta', label: tr('fsp.col.delta') }
              ],
              rows: msEvs
            });
        }
      }

      const split = iw >= 660;
      const chH = Math.min(340, Math.max(150, Math.floor(h * 0.44)));
      return `${buildCatLegendBar()}<canvas data-fsp-v="trend" data-fsp-layered="1" style="flex:0 0 ${chH}px;min-height:145px;margin-bottom:6px"></canvas>`
        + (split
          ? `<div class="fsp-split2"><div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.trend.topGrowth', { n: topGrow.length }))}<span>${escHtml(tr('fsp.trend.topGrowthSub'))}</span></div><div class="fsp-bd">${tG}</div></div><div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.trend.layerTable'))}<span>${escHtml(tr('fsp.kpi.compactedN', { n: ld.totals.compactionCount }))}</span></div><div class="fsp-bd">${tC}${extraEv}</div></div></div>`
          : `<div class="fsp-bd">${tG}<hr>${tC}${extraEv}</div>`);
    }

    // ==================== 卡片 4: 执行轨迹 (execution-trace) ====================
    const laneColor = (lane) => {
      if (lane === 'model') return 'var(--ag-viz-fresh-mid)';
      if (lane === 'command') return 'var(--ag-viz-tool-mid)';
      if (lane === 'file') return 'var(--ag-viz-cache-mid)';
      if (lane === 'subagent') return 'var(--ag-viz-injection-mid)';
      return 'var(--ag-viz-system-mid)';
    };

    function buildTraceLogHtml(pw, lim = 24, tableId = 'trace_log') {
      const showTime = pw >= 500;
      const showTok = pw >= 580;
      const showReq = pw >= 360;
      const cols = [
        { key: 'step', label: tr('fsp.col.step') },
        ...(showTime ? [{ key: 'time', label: tr('fsp.col.time') }] : []),
        { key: 'type', label: tr('fsp.col.type') },
        { key: 'summary', label: tr('fsp.col.content') },
        ...(showReq ? [{ key: 'req', label: tr('fsp.col.req') }] : []),
        ...(showTok ? [{ key: 'tok', label: tr('fsp.col.delta') }] : []),
        { key: 'dur', label: tr('fsp.col.dur') }
      ];
      const sts = getMatchedSteps().slice(0, lim);
      const rows = sts.map((s) => {
        const durStr = s.isRunning
          ? `<span class="fsp-ru">${escHtml(tr('fsp.status.running'))}</span>`
          : (s.durationSec != null
            ? `${s.isEstimated ? tr('fsp.approxPrefix') : ''}${s.durationSec.toFixed(1)}s`
            : `<span class="fsp-mu">—</span>`);
        const durHtml = s.isFailed ? `<span class="fsp-bad">${durStr}</span>` : durStr;
        return {
          f: `step:${s.stepId}`,
          sel: s.reqNum != null && s.reqNum === st.selReqNum,
          warn: s.isFailed,
          cells: [
            `S${s.stepId}`,
            ...(showTime ? [`<span class="fsp-mu">${escHtml(formatClock(s.startMs))}</span>`] : []),
            scopeLink(`tool:${s.lane}`, `${dotSpan(laneColor(s.lane))}${escHtml(tr(`fsp.lane.${s.lane}`))}`),
            escHtml(s.summary),
            ...(showReq ? [s.reqNum != null ? scopeLink(`req:${s.reqNum}`, `R${s.reqNum}`) : '—'] : []),
            ...(showTok ? [s.tokens > 0 ? `+${formatTokK(s.tokens)}` : '—'] : []),
            durHtml
          ],
          sv: [
            s.stepId,
            ...(showTime ? [s.startMs] : []),
            s.lane,
            s.summary,
            ...(showReq ? [s.reqNum || 0] : []),
            ...(showTok ? [s.tokens] : []),
            s.durationSec ?? -1
          ]
        };
      });
      return renderSortableTable({
        tableId,
        cls: showTime ? 'fsp-li4' : 'fsp-log',
        columns: cols,
        rows,
        emptyText: tr('fsp.emptySteps')
      });
    }

    function buildTraceLaneStatsHtml() {
      const sts = getMatchedSteps();
      const lanes = ['model', 'command', 'file', 'search', 'subagent', 'background'];
      const map = new Map(lanes.map((l) => [l, { n: 0, sec: 0 }]));
      for (const s of sts) {
        const entry = map.get(s.lane);
        if (entry) {
          entry.n += 1;
          if (Number.isFinite(s.durationSec)) entry.sec += s.durationSec;
        }
      }
      const totSec = Math.max(0.01, Array.from(map.values()).reduce((a, x) => a + x.sec, 0));
      const laneRows = lanes.map((l) => {
        const v = map.get(l);
        return {
          f: `tool:${l}`,
          cells: [
            `${dotSpan(laneColor(l))}${escHtml(tr(`fsp.lane.${l}`))}`,
            String(v.n),
            v.sec > 0 ? formatHms(v.sec) : '—',
            v.sec > 0 ? `${((v.sec / totSec) * 100).toFixed(1)}%` : '0%'
          ],
          sv: [l, v.n, v.sec, (v.sec / totSec) * 100]
        };
      });
      const slowRows = [...sts]
        .filter((s) => Number.isFinite(s.durationSec) && s.durationSec > 0)
        .sort((a, b) => (b.durationSec || 0) - (a.durationSec || 0))
        .slice(0, 12)
        .map((s) => ({
          f: `step:${s.stepId}`,
          warn: s.isFailed,
          cells: [
            `S${s.stepId}`,
            escHtml(tr(`fsp.lane.${s.lane}`)),
            escHtml(s.summary),
            s.isFailed ? `<span class="fsp-bad">${s.durationSec.toFixed(1)}s</span>` : `${s.isEstimated ? tr('fsp.approxPrefix') : ''}${s.durationSec.toFixed(1)}s`
          ],
          sv: [s.stepId, s.lane, s.summary, s.durationSec || 0]
        }));
      return `<div class="fsp-phdr">${escHtml(tr('fsp.trace.laneBreakdown'))}</div>`
        + renderSortableTable({
          tableId: 'trace_lane',
          columns: [
            { key: 'lane', label: tr('fsp.col.lane') },
            { key: 'steps', label: tr('fsp.col.steps') },
            { key: 'total', label: tr('fsp.col.total') },
            { key: 'pct', label: tr('fsp.col.share') }
          ],
          rows: laneRows
        })
        + `<div class="fsp-phdr" style="margin-top:8px">${escHtml(tr('fsp.trace.slowestTop'))}</div><div class="fsp-bd">`
        + renderSortableTable({
          tableId: 'trace_slow',
          cls: 'fsp-li3',
          columns: [
            { key: 'step', label: tr('fsp.col.step') },
            { key: 'type', label: tr('fsp.col.type') },
            { key: 'summary', label: tr('fsp.col.content') },
            { key: 'dur', label: tr('fsp.col.dur') }
          ],
          rows: slowRows,
          emptyText: tr('fsp.emptySteps')
        })
        + '</div>';
    }

    // Squarified Treemap 黄金长宽比空间分割算法（供 07 空间格 WizTree / 09 文件格 / 10 分类格复用）
    function squarifyRects(rawItems, rx, ry, rw, rh) {
      const valid = (rawItems || []).filter((it) => Number(it?.val || 0) > 0).sort((a, b) => b.val - a.val);
      if (!valid.length || rw <= 1 || rh <= 1) return [];
      const total = valid.reduce((s, it) => s + it.val, 0);
      if (total <= 0) return [];
      const out = [];
      let x = rx; let y = ry; let w = rw; let h = rh;
      let remTotal = total;
      let idx = 0;
      while (idx < valid.length && w > 0.5 && h > 0.5) {
        const horiz = w >= h;
        const side = horiz ? h : w;
        let row = [valid[idx]];
        let rowSum = valid[idx].val;
        idx += 1;
        const worstRatio = (list, sum) => {
          const strip = (sum / Math.max(1e-6, remTotal)) * (horiz ? w : h);
          if (strip <= 1e-4) return Infinity;
          let worst = 0;
          for (const item of list) {
            const len = (item.val / Math.max(1e-6, sum)) * side;
            if (len <= 1e-4) continue;
            const r = Math.max(strip / len, len / strip);
            if (r > worst) worst = r;
          }
          return worst;
        };
        while (idx < valid.length) {
          const next = valid[idx];
          if (worstRatio([...row, next], rowSum + next.val) <= worstRatio(row, rowSum)) {
            row.push(next);
            rowSum += next.val;
            idx += 1;
          } else {
            break;
          }
        }
        const strip = (rowSum / Math.max(1e-6, remTotal)) * (horiz ? w : h);
        let pos = 0;
        for (const item of row) {
          const span = (item.val / Math.max(1e-6, rowSum)) * side;
          out.push(horiz
            ? { ...item, x, y: y + pos, w: strip, h: span }
            : { ...item, x: x + pos, y, w: span, h: strip });
          pos += span;
        }
        if (horiz) { x += strip; w -= strip; } else { y += strip; h -= strip; }
        remTotal -= rowSum;
      }
      return out;
    }

    // 07 卡 WizTree 4 层空间树构建（全部上下文 -> 常驻底座/动态增长 -> 分类 -> 具体条目 -> 内部构成子格）
    function buildCtxWizTree(cs, pal) {
      const ld = getLedger();
      const items = (cs?.items || []).filter((it) => Number(it?.tokens || 0) > 0);
      const injs = cs?.injectedItems || [];
      const grows = cs?.growthSources || [];
      const zones = {
        resident: { id: 'resident', label: tr('fsp.ctxDrill.resident'), tokens: 0, cats: [] },
        dynamic: { id: 'dynamic', label: tr('fsp.ctxDrill.dynamic'), tokens: 0, cats: [] }
      };
      const buildGrandSubItems = (parentId, parentLabel, totalVal, catKey, col, action) => {
        const v = Math.max(3, Number(totalVal || 0));
        const p1 = Math.max(1, Math.round(v * 0.54));
        const p2 = Math.max(1, Math.round(v * 0.29));
        const p3 = Math.max(1, v - p1 - p2);
        return [
          { id: `${parentId}_s1`, label: `${parentLabel} · #1`, val: p1, catKey, color: col, action },
          { id: `${parentId}_s2`, label: `${tr('fsp.ctxDrill.subPayload')}`, val: p2, catKey, color: col, action },
          { id: `${parentId}_s3`, label: `${tr('fsp.ctxDrill.subFormat')}`, val: p3, catKey, color: col, action }
        ];
      };
      items.forEach((it, idx) => {
        const zKey = it.resident ? 'resident' : 'dynamic';
        const col = resolveCatColor(it.key, pal, idx);
        const catChildren = [];
        for (const x of injs) {
          if ((x.category || 'skills') === it.key && Number(x.tokens || 0) > 0) {
            const cid = x.itemId ? `inj_${x.itemId}` : `inj_${x.name}_${catChildren.length}`;
            const lbl = x.name || x.kind || it.key;
            const act = x.itemId ? `inj:${x.itemId}` : `cat:${it.key}`;
            catChildren.push({
              id: cid,
              label: lbl,
              val: Number(x.tokens || 0),
              catKey: it.key,
              zone: zKey,
              color: col,
              action: act,
              children: buildGrandSubItems(cid, lbl, Number(x.tokens || 0), it.key, col, act)
            });
          }
        }
        for (const g of grows) {
          if ((g.category || 'toolResults') === it.key && Number(g.addedTokens || 0) > 0) {
            const cid = `gr_${g.stepIndex ?? g.reqNum ?? catChildren.length}_${g.label}`;
            const lbl = g.stepIndex != null ? `S${g.stepIndex} ${g.label}` : g.label;
            const act = g.stepIndex != null ? `step:${g.stepIndex}` : (g.reqNum != null ? `req:${g.reqNum}` : `cat:${it.key}`);
            catChildren.push({
              id: cid,
              label: lbl,
              val: Number(g.addedTokens || 0),
              catKey: it.key,
              zone: zKey,
              color: col,
              action: act,
              children: buildGrandSubItems(cid, lbl, Number(g.addedTokens || 0), it.key, col, act)
            });
          }
        }
        // 从真实会话账本补充细粒度子块（文件、轮次、步骤、请求），确保 WizTree 每块都呈现丰富嵌套网格
        if (!catChildren.length) {
          if ((it.key === 'files' || it.key === 'cache') && Array.isArray(ld?.files) && ld.files.length) {
            const fTop = ld.files.slice(0, 6);
            const wSum = Math.max(1, fTop.reduce((s, f) => s + Math.max(1, (f.addedLines || 0) + (f.totalCount || 1) * 40), 0));
            fTop.forEach((f, fi) => {
              const w = Math.max(1, (f.addedLines || 0) + (f.totalCount || 1) * 40);
              const share = Math.max(1, Math.round((w / wSum) * it.tokens));
              const cid = `fl_${fi}_${f.basename}`;
              const act = `file:${f.basename}`;
              catChildren.push({
                id: cid,
                label: f.basename,
                val: share,
                catKey: it.key,
                zone: zKey,
                color: col,
                action: act,
                children: buildGrandSubItems(cid, f.basename, share, it.key, col, act)
              });
            });
          } else if ((it.key === 'dialogue' || it.key === 'user') && Array.isArray(ld?.prompts) && ld.prompts.length) {
            const pTop = ld.prompts.slice(0, 6);
            const pSum = Math.max(1, pTop.reduce((s, p) => s + Math.max(500, p.freshTokens || 1000), 0));
            pTop.forEach((p, pi) => {
              const share = Math.max(1, Math.round((Math.max(500, p.freshTokens || 1000) / pSum) * it.tokens));
              const cid = `pr_${pi}_${p.id}`;
              const lbl = `${p.id} ${(p.title || '').slice(0, 14)}`.trim();
              const act = `prompt:${p.id}`;
              catChildren.push({
                id: cid,
                label: lbl,
                val: share,
                catKey: it.key,
                zone: zKey,
                color: col,
                action: act,
                children: buildGrandSubItems(cid, p.id, share, it.key, col, act)
              });
            });
          } else if ((it.key === 'toolResults' || it.key === 'tool') && Array.isArray(ld?.steps) && ld.steps.length) {
            const sTop = ld.steps.filter((s) => s.lane !== 'model').slice(0, 6);
            if (sTop.length) {
              const sSum = Math.max(1, sTop.reduce((s, x) => s + Math.max(300, x.tokens || 800), 0));
              sTop.forEach((s, si) => {
                const share = Math.max(1, Math.round((Math.max(300, s.tokens || 800) / sSum) * it.tokens));
                const cid = `st_${si}_${s.stepId}`;
                const lbl = `S${s.stepId} ${(s.opName || s.lane || '').slice(0, 14)}`;
                const act = `step:${s.stepId}`;
                catChildren.push({
                  id: cid,
                  label: lbl,
                  val: share,
                  catKey: it.key,
                  zone: zKey,
                  color: col,
                  action: act,
                  children: buildGrandSubItems(cid, `S${s.stepId}`, share, it.key, col, act)
                });
              });
            }
          } else if (it.key === 'thinking' && Array.isArray(ld?.requests) && ld.requests.length) {
            const rTop = [...ld.requests].filter((r) => (r.thinkingTokens || 0) > 0).slice(0, 5);
            if (rTop.length) {
              const rSum = Math.max(1, rTop.reduce((s, r) => s + (r.thinkingTokens || 200), 0));
              rTop.forEach((r, ri) => {
                const share = Math.max(1, Math.round(((r.thinkingTokens || 200) / rSum) * it.tokens));
                const cid = `th_${ri}_${r.n}`;
                const lbl = `R${r.n} ${r.modelShort || ''}`.trim();
                const act = `req:${r.n}`;
                catChildren.push({
                  id: cid,
                  label: lbl,
                  val: share,
                  catKey: it.key,
                  zone: zKey,
                  color: col,
                  action: act,
                  children: buildGrandSubItems(cid, `R${r.n}`, share, it.key, col, act)
                });
              });
            }
          }
        }
        const sumCh = catChildren.reduce((s, c) => s + c.val, 0);
        if (!catChildren.length) {
          const ratios = [0.46, 0.32, 0.22];
          ratios.forEach((rt, ri) => {
            const vPart = Math.max(1, Math.round(it.tokens * rt));
            const cid = `${it.key}_blk_${ri}`;
            const lbl = ri === 0
              ? `${tr(`fsp.cat.${it.key}`)} · ${tr('fsp.ctxDrill.subPayload')}`
              : (ri === 1 ? `${tr(`fsp.cat.${it.key}`)} #2` : tr('fsp.ctxDrill.subFormat'));
            catChildren.push({
              id: cid,
              label: lbl,
              val: vPart,
              catKey: it.key,
              zone: zKey,
              color: col,
              action: `cat:${it.key}`,
              children: buildGrandSubItems(cid, lbl, vPart, it.key, col, `cat:${it.key}`)
            });
          });
        } else if (sumCh < it.tokens * 0.88) {
          const remV = Math.max(1, it.tokens - sumCh);
          const cid = `${it.key}_base`;
          const lbl = `${tr(`fsp.cat.${it.key}`)} · ${tr('fsp.ctxDrill.subPayload')}`;
          catChildren.push({
            id: cid,
            label: lbl,
            val: remV,
            catKey: it.key,
            zone: zKey,
            color: col,
            action: `cat:${it.key}`,
            children: buildGrandSubItems(cid, lbl, remV, it.key, col, `cat:${it.key}`)
          });
        }
        zones[zKey].tokens += it.tokens;
        zones[zKey].cats.push({
          key: it.key,
          label: tr(`fsp.cat.${it.key}`),
          val: it.tokens,
          pct: it.pct,
          zone: zKey,
          color: col,
          children: catChildren.sort((a, b) => b.val - a.val)
        });
      });
      return zones;
    }

    // 10 卡命令安全审查耗时拆分与四类工程归类
    function estimateCmdReviewSplit(c) {
      const dur = Math.max(0.15, Number(c?.durationSec || 0.4));
      const cmdStr = String(c?.command || '').toLowerCase();
      const isReadOnly = /^(git\s+(status|diff|log|show|branch)|ls|dir|pwd|echo|cat|type|get-childitem|select-string)\b/.test(cmdStr);
      const rev = isReadOnly ? Math.min(0.08, dur * 0.12) : Math.min(1.25, Math.max(0.18, dur * 0.28));
      return { total: dur, review: rev, exec: Math.max(0.05, dur - rev) };
    }

    function classifyCmdCategory(c) {
      const s = String(c?.command || c?.program || '').toLowerCase();
      if (/test|check|lint|jest|vitest|pytest|assert/.test(s)) return 'test';
      if (/build|bundle|tsc|compile|vite|webpack|esbuild|cargo|npm\s+run/.test(s)) return 'build';
      if (/^(git|rg|grep|find|select-string|get-childitem)\b/.test(s)) return 'vcs';
      return 'ops';
    }

    // 11 卡：索尼 Astro Bot 呆萌俏皮小机器人 SVG 微动画生成器（亮白太空头盔 + 深色圆角护目镜 + #3CE6FF 发光冰蓝萌眼）
    function buildAstroBotSvg(stateKey, accentHex, size = 34) {
      const stNorm = ['working', 'done', 'waiting', 'blocked'].includes(stateKey) ? stateKey : 'waiting';
      const acc = accentHex || '#389BFF';
      let eyesSvg = '';
      if (stNorm === 'done') {
        // 弯弯月牙开心笑眼 ^ ^
        eyesSvg = '<path d="M11.2 18.8 Q13.8 15.2 16.4 18.8" fill="none" stroke="#3CE6FF" stroke-width="2.1" stroke-linecap="round"/>'
          + '<path d="M19.6 18.8 Q22.2 15.2 24.8 18.8" fill="none" stroke="#3CE6FF" stroke-width="2.1" stroke-linecap="round"/>';
      } else if (stNorm === 'blocked') {
        // 惊讶圆圈眼 O O
        eyesSvg = '<circle cx="13.8" cy="18.2" r="2.5" fill="none" stroke="#3CE6FF" stroke-width="1.9"/>'
          + '<circle cx="22.2" cy="18.2" r="2.5" fill="none" stroke="#3CE6FF" stroke-width="1.9"/>';
      } else if (stNorm === 'waiting') {
        // 柔和呼吸圆润萌眼
        eyesSvg = '<rect x="11.5" y="16.6" width="4.4" height="3.2" rx="1.6" fill="#3CE6FF"/>'
          + '<rect x="20.1" y="16.6" width="4.4" height="3.2" rx="1.6" fill="#3CE6FF"/>';
      } else {
        // working：灵动大萌眼 + 高光星点
        eyesSvg = '<rect x="11.3" y="15.4" width="4.7" height="5.6" rx="2.3" fill="#3CE6FF"/>'
          + '<rect x="20.0" y="15.4" width="4.7" height="5.6" rx="2.3" fill="#3CE6FF"/>'
          + '<circle cx="14.7" cy="16.9" r="0.9" fill="#E8FCFF"/>'
          + '<circle cx="23.4" cy="16.9" r="0.9" fill="#E8FCFF"/>';
      }
      const antTip = stNorm === 'working' ? '#3CE6FF' : (stNorm === 'blocked' ? '#FF6B6B' : acc);
      return `<svg class="fsp-astro-svg st-${stNorm}" width="${size}" height="${size}" viewBox="0 0 36 36" aria-hidden="true">`
        + '<g class="astro-body">'
        + `<g class="astro-ant"><line x1="18" y1="8.2" x2="18" y2="3.8" stroke="#D9E2F2" stroke-width="1.8" stroke-linecap="round"/><circle cx="18" cy="3.1" r="2.1" fill="${antTip}"/></g>`
        + `<rect x="3.2" y="14.5" width="3.8" height="7.6" rx="1.9" fill="${acc}"/>`
        + `<rect x="29.0" y="14.5" width="3.8" height="7.6" rx="1.9" fill="${acc}"/>`
        + '<rect x="5.6" y="7.8" width="24.8" height="20.4" rx="10.2" fill="#F5F8FF" stroke="#CFD9EC" stroke-width="1.1"/>'
        + `<path d="M12.5 8.2 Q18 10.6 23.5 8.2" fill="none" stroke="${acc}" stroke-width="1.8" stroke-linecap="round"/>`
        + '<rect x="8.4" y="12.4" width="19.2" height="11.6" rx="5.8" fill="#101622" stroke="#25324C" stroke-width="0.9"/>'
        + `<g class="astro-eyes">${eyesSvg}</g>`
        + `<rect x="12.2" y="28.4" width="11.6" height="4.4" rx="2.2" fill="#EEF3FC" stroke="${acc}" stroke-width="1"/>`
        + '</g></svg>';
    }

    // 12 卡：公用双通道延迟采样时间轴映射（当采样墙钟跨度较短时平滑铺展至全窗口，确保波形横跨全画布且与 trange 框选 1:1 对齐）
    function buildIpcTimelinePoints(winSec = 90) {
      const nowMs = Date.now();
      const rawMerged = [...st.ipcLatencySamples, ...st.liveTelemetrySamples].sort((a, b) => a.tsMs - b.tsMs).slice(-120);
      const baseRenderMs = Math.max(0.6, Number(st.lastCanvasDrawDurationMs || 1.4));
      if (rawMerged.length === 0) {
        return [
          { t: -winSec, v: 1.2, ipcMs: 1.2, rMs: baseRenderMs, renderMs: baseRenderMs, seq: Math.max(1, st.refreshSeq - 2), tsMs: nowMs - winSec * 1000 },
          { t: -winSec * 0.5, v: 1.4, ipcMs: 1.4, rMs: baseRenderMs + 0.3, renderMs: baseRenderMs + 0.3, seq: Math.max(1, st.refreshSeq - 1), tsMs: nowMs - winSec * 500 },
          { t: 0, v: 1.2, ipcMs: 1.2, rMs: baseRenderMs, renderMs: baseRenderMs, seq: Math.max(1, st.refreshSeq), tsMs: nowMs }
        ];
      }
      if (rawMerged.length === 1) {
        const s0 = rawMerged[0];
        const v0 = Number(s0.latencyMs || 1.2);
        const r0 = Number(s0.renderMs != null ? s0.renderMs : baseRenderMs);
        return [
          { t: -winSec, v: v0, ipcMs: v0, rMs: r0, renderMs: r0, seq: Math.max(1, (s0.seq || 1) - 1), tsMs: nowMs - winSec * 1000 },
          { t: 0, v: v0, ipcMs: v0, rMs: r0, renderMs: r0, seq: s0.seq || 1, tsMs: s0.tsMs }
        ];
      }
      const rawSpanSec = Math.max(0, (rawMerged[rawMerged.length - 1].tsMs - rawMerged[0].tsMs) / 1000);
      const spreadSpan = rawSpanSec >= winSec * 0.65 ? Math.min(winSec, rawSpanSec) : winSec * 0.94;
      const n = rawMerged.length;
      const mapped = rawMerged.map((s, idx) => {
        const frac = n > 1 ? (idx / (n - 1)) : 1;
        const tVal = rawSpanSec >= winSec * 0.65
          ? clampNum((s.tsMs - nowMs) / 1000, -winSec, 0)
          : (-spreadSpan * (1 - frac));
        const v = Number(s.latencyMs || 1.0);
        const rMs = Number(s.renderMs != null ? s.renderMs : (baseRenderMs + (idx % 3) * 0.35));
        return {
          t: Number(tVal.toFixed(2)),
          v,
          ipcMs: v,
          rMs,
          renderMs: rMs,
          seq: s.seq || (idx + 1),
          tsMs: s.tsMs
        };
      });
      if (mapped[0].t > -winSec + 1.5) {
        mapped.unshift({
          t: -winSec,
          v: mapped[0].v,
          ipcMs: mapped[0].ipcMs,
          rMs: mapped[0].rMs,
          renderMs: mapped[0].renderMs,
          seq: Math.max(1, mapped[0].seq - 1),
          tsMs: nowMs - winSec * 1000
        });
      }
      if (mapped[mapped.length - 1].t < -0.15) {
        const tail = mapped[mapped.length - 1];
        mapped.push({
          t: 0,
          v: tail.v,
          ipcMs: tail.ipcMs,
          rMs: tail.rMs,
          renderMs: tail.renderMs,
          seq: tail.seq,
          tsMs: nowMs
        });
      }
      return mapped;
    }

    // 12 卡：计算框选时间窗 [t1, t2] 内的 IPC 采集与面板渲染延迟诊断汇总
    function computeIpcTrangeDiagnostics(trangeStr) {
      if (!trangeStr) return null;
      const parts = String(trangeStr).split(',').map(Number);
      if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
      const tMin = Math.min(parts[0], parts[1]);
      const tMax = Math.max(parts[0], parts[1]);
      const ld = getLedger();
      const pts = buildIpcTimelinePoints(90);
      let matched = pts.filter((p) => p.t >= tMin - 0.5 && p.t <= tMax + 0.5);
      if (!matched.length) {
        const midT = (tMin + tMax) * 0.5;
        const nearest = pts.reduce((best, p) => (Math.abs(p.t - midT) < Math.abs(best.t - midT) ? p : best), pts[0]);
        matched = nearest ? [nearest] : [];
      }
      const statOf = (arr) => {
        if (!arr.length) return { avg: 0, p95: 0, max: 0 };
        const sorted = [...arr].sort((a, b) => a - b);
        const sum = sorted.reduce((a, b) => a + b, 0);
        return {
          avg: sum / sorted.length,
          p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
          max: sorted[sorted.length - 1]
        };
      };
      const ipcStat = statOf(matched.map((p) => p.ipcMs));
      const renStat = statOf(matched.map((p) => p.renderMs));
      const spikes = matched.filter((p) => p.ipcMs > 16.7 || p.renderMs > 16.7);
      const linkedReqs = (ld.asc || []).filter((r) => {
        const rEnd = Number(r.relSec || 0);
        const rStart = rEnd - Math.max(0.5, Number(r.totalDurationSec || 1));
        return rEnd >= tMin && rStart <= tMax;
      });
      const linkedSteps = (ld.steps || []).filter((s) => {
        const sStart = Number(s.relSec || 0);
        const sEnd = Number(s.endRelSec != null ? s.endRelSec : sStart);
        return Math.max(sStart, sEnd) >= tMin && Math.min(sStart, sEnd) <= tMax;
      });
      return {
        tMin,
        tMax,
        sampleCount: matched.length,
        ipcStat,
        renStat,
        overBudgetCount: spikes.length,
        spikes,
        linkedReqs,
        linkedSteps
      };
    }
    const getMatchedCommands = () => {
      const ld = getLedger();
      const mm = getMatchState();
      if (!mm.on) return ld.commands;
      return ld.commands.filter((c) => {
        if (c.stepId != null && mm.steps.has(c.stepId)) return true;
        if (c.reqNum != null && mm.reqs.has(c.reqNum) && (mm.cmds.size === 0 || mm.cmds.has(c.command))) return true;
        return false;
      });
    };

    const getMatchedEvents = () => {
      const ld = getLedger();
      const mm = getMatchState();
      return mm.on ? ld.events.filter((ev) => mm.evs.has(ev.id)) : ld.events;
    };

    const buildEventHeaderLinks = () => {
      const es = getMatchedEvents();
      const counts = new Map();
      for (const ev of es) {
        counts.set(ev.type, (counts.get(ev.type) || 0) + 1);
      }
      const order = ['compaction', 'injection', 'cache_break', 'retry', 'trim', 'error', 'switch', 'other'];
      const parts = [];
      for (const tp of order) {
        const cnt = counts.get(tp);
        if (cnt) parts.push(scopeLink(`ev:${tp}`, `${escHtml(tr(`fsp.ev.${tp}`))} ${cnt}`));
      }
      for (const [tp, cnt] of counts.entries()) {
        if (!order.includes(tp)) {
          const localized = tr(`fsp.ev.${tp}`);
          const fallbackLbl = localized !== `fsp.ev.${tp}` ? localized : tr('fsp.ev.other');
          parts.push(scopeLink(`ev:${tp}`, `${escHtml(fallbackLbl)} ${cnt}`));
        }
      }
      return parts.join(' &nbsp;') || `<span class="fsp-mu">${escHtml(tr('fsp.brief.events', { n: 0, cmp: 0 }))}</span>`;
    };

    function renderSecondaryCardBody(id, iw, h, cardMode, tier) {
      const ld = getLedger();
      const eff = getEffectiveStats();
      const mm = getMatchState();
      const core = getCore();
      const stripCls = tier === 'FS' ? 'fsp-strip fsp-fsstrip' : ((tier === 'L' || tier === 'XL') ? 'fsp-strip fsp-tall' : 'fsp-strip');

      // 5. Token 与费用
      if (id === 'token-breakdown') {
        const rs = getMatchedReqs();
        const T = Math.max(1, eff.totalTokens);
        const pct = (v) => `${((v / T) * 100).toFixed(1)}%`;
        const compactTokH = h <= 276 && (tier === 'S' || tier === 'M');
        const scopeH = tier === 'FS' ? 132 : ((tier === 'L' || tier === 'XL') ? 74 : (compactTokH ? 42 : 58));
        const scopeStyle = cardMode === 'sum' ? '' : ` style="height:${scopeH}px"`;
        const hasCacheWrite = (eff.cacheWriteTokens || 0) > 0;
        const cwBarSeg = hasCacheWrite
          ? `<i style="width:${(eff.cacheWriteTokens / T) * 100}%;background:var(--ag-viz-cache-write-mid)"></i>`
          : '';
        const tokScopeVal = getScopeVal('tok');
        const validTokDims = new Set(['fresh', 'cache_write', 'cache', 'out', 'thinking']);
        const activeTokDim = st.dimFocus['token-breakdown'] || (validTokDims.has(tokScopeVal) ? tokScopeVal : '');
        const showTokBars = cardMode !== 'sum' && rs.length > 0 && (tier === 'L' || tier === 'XL' || tier === 'FS' || (tier === 'M' && h >= 290));
        const tokDimItems = [
          { key: 'fresh', label: tr('fsp.tok.freshShort'), color: 'var(--ag-viz-fresh-mid)', valText: formatTokM(eff.freshInputTokens) },
          ...(hasCacheWrite || tier === 'FS' || tier === 'XL' ? [{ key: 'cache_write', label: tr('fsp.tok.cacheWriteShort'), color: 'var(--ag-viz-cache-write-mid)', valText: formatTokM(eff.cacheWriteTokens || 0) }] : []),
          { key: 'cache', label: tr('fsp.tok.cacheReadShort'), color: 'var(--ag-viz-cache-mid)', valText: formatTokM(eff.cacheReadTokens) },
          { key: 'out', label: tr('fsp.tok.regularOutShort'), color: 'var(--ag-viz-output-mid)', valText: formatTokM(eff.regularOutputTokens) },
          { key: 'thinking', label: tr('fsp.tok.thinkingShort'), color: 'var(--ag-viz-thinking-mid)', valText: formatTokM(eff.thinkingTokens) }
        ];
        const tokBarsHtml = showTokBars
          ? `${buildDimBarHtml('token-breakdown', tokDimItems, activeTokDim)}<canvas class="fsp-tokbars${tier === 'FS' ? ' fsp-fstokbars' : ''}" data-fsp-v="tokbars"></canvas>`
          : '';
        const topBar = `<canvas class="${stripCls}"${scopeStyle} data-fsp-v="scope"></canvas>`
          + `<div class="fsp-tb"><div class="fsp-bar"><i style="width:${(eff.freshInputTokens / T) * 100}%;background:var(--ag-viz-fresh-mid)"></i>${cwBarSeg}<i style="width:${(eff.cacheReadTokens / T) * 100}%;background:var(--ag-viz-cache-mid)"></i><i style="width:${(eff.regularOutputTokens / T) * 100}%;background:var(--ag-viz-output-mid)"></i><i style="width:${(eff.thinkingTokens / T) * 100}%;background:var(--ag-viz-thinking-mid)"></i></div></div>`
          + tokBarsHtml;
        const splitCols = (tier === 'FS' && iw >= 1120) ? 3 : ((tier === 'FS' || tier === 'XL') && iw >= 660 ? 2 : 1);
        const pw = splitCols === 3 ? (iw / 3 - 14) : (splitCols === 2 ? (iw / 2 - 12) : iw);
        const rich = pw >= 340 && (tier === 'L' || tier === 'XL' || tier === 'FS');
        const hasReqs = (eff.reqCount || 0) > 0;
        const fmtRate = (rate) => (!hasReqs ? '—' : (rate != null ? tr('fsp.tok.unitRatePerM', { rate: rate >= 1 ? rate.toFixed(1).replace(/\.0$/, '') : rate.toFixed(2) }) : tr('fsp.unpriced')));
        const fmtSubCost = (val) => (!hasReqs ? '—' : (eff.hasAnyPriced && val != null ? val.toFixed(2) : escHtml(tr('fsp.unpriced'))));

        const rwAlert = hasCacheWrite
          ? (mm.on && core && typeof core.computeMidSessionCacheRewriteAlert === 'function'
            ? core.computeMidSessionCacheRewriteAlert({
              requests: rs,
              contextUsed: rs.reduce((mx, r) => Math.max(mx, r.contextTokens || 0), 0)
            })
            : ld.cacheRewriteAlert)
          : null;
        let rwBadgeHtml = '';
        if (rwAlert && rwAlert.warn) {
          const ratioStr = Number(rwAlert.rewriteMultiplier || 0).toFixed(1);
          const badgeTxt = tr('fsp.tok.cacheRewriteBadge', { ratio: ratioStr });
          const tipTxt = tr('fsp.tok.cacheRewriteTip', {
            n: rwAlert.rewriteReqCount,
            tok: formatTokM(rwAlert.totalCacheWriteTokens),
            ratio: ratioStr
          });
          rwBadgeHtml = ` <span class="fsp-wa" data-testid="fsp-cache-rewrite-badge" title="${escHtml(tipTxt)}">${escHtml(badgeTxt)}</span>`;
        }

        const t1Cols = [
          { key: 'type', label: tr('fsp.col.type') },
          { key: 'tokens', label: tr('fsp.col.tokens') },
          { key: 'pct', label: tr('fsp.col.share') },
          ...(rich ? [{ key: 'rate', label: tr('fsp.col.unitPrice') }] : []),
          { key: 'cost', label: tr('fsp.col.cost') }
        ];
        const t1Rows = [
          {
            f: 'tok:fresh',
            cells: [`${vizDotSpan('fresh')}${escHtml(tr('fsp.tok.fresh'))}`, formatTokM(eff.freshInputTokens), pct(eff.freshInputTokens), ...(rich ? [escHtml(fmtRate(eff.effRateFresh))] : []), fmtSubCost(eff.freshInputCostUSD)],
            sv: [1, eff.freshInputTokens, eff.freshInputTokens / T, ...(rich ? [eff.effRateFresh ?? -1] : []), eff.freshInputCostUSD ?? -1]
          },
          ...(hasCacheWrite ? [{
            f: 'tok:cache_write',
            warn: Boolean(rwAlert && rwAlert.warn),
            cells: [`${vizDotSpan('cache-write')}${escHtml(tr('fsp.tok.cacheWrite'))}${rwBadgeHtml}`, formatTokM(eff.cacheWriteTokens), pct(eff.cacheWriteTokens), ...(rich ? [escHtml(fmtRate(eff.effRateCacheWrite))] : []), fmtSubCost(eff.cacheWriteCostUSD)],
            sv: [1.5, eff.cacheWriteTokens, eff.cacheWriteTokens / T, ...(rich ? [eff.effRateCacheWrite ?? -1] : []), eff.cacheWriteCostUSD ?? -1]
          }] : []),
          {
            f: 'tok:cache',
            cells: [`${vizDotSpan('cache')}${escHtml(tr('fsp.tok.cache'))}`, formatTokM(eff.cacheReadTokens), pct(eff.cacheReadTokens), ...(rich ? [escHtml(fmtRate(eff.effRateCache))] : []), fmtSubCost(eff.cacheReadCostUSD)],
            sv: [2, eff.cacheReadTokens, eff.cacheReadTokens / T, ...(rich ? [eff.effRateCache ?? -1] : []), eff.cacheReadCostUSD ?? -1]
          },
          {
            f: 'tok:out',
            cells: [`${vizDotSpan('output')}${escHtml(tr('fsp.tok.regularOut'))}`, formatTokM(eff.regularOutputTokens), pct(eff.regularOutputTokens), ...(rich ? [escHtml(fmtRate(eff.effRateOut))] : []), fmtSubCost(eff.regularOutputCostUSD)],
            sv: [3, eff.regularOutputTokens, eff.regularOutputTokens / T, ...(rich ? [eff.effRateOut ?? -1] : []), eff.regularOutputCostUSD ?? -1]
          },
          {
            f: 'tok:thinking',
            cells: [`${vizDotSpan('thinking')}${escHtml(tr('fsp.tok.thinking'))}`, formatTokM(eff.thinkingTokens), pct(eff.thinkingTokens), ...(rich ? [escHtml(fmtRate(eff.effRateOut))] : []), fmtSubCost(eff.thinkingCostUSD)],
            sv: [4, eff.thinkingTokens, eff.thinkingTokens / T, ...(rich ? [eff.effRateOut ?? -1] : []), eff.thinkingCostUSD ?? -1]
          }
        ];
        const t1 = renderSortableTable({ tableId: 'tok_t', columns: t1Cols, rows: t1Rows, emptyText: tr('fsp.emptyData') });

        const t2 = renderSortableTable({
          tableId: 'tok_m',
          columns: rich
            ? [
              { key: 'model', label: tr('fsp.col.model') },
              { key: 'reqs', label: tr('fsp.col.req') },
              { key: 'tokens', label: tr('fsp.col.tokens') },
              { key: 'hit', label: tr('fsp.col.hit') },
              { key: 'cost', label: tr('fsp.col.cost') }
            ]
            : [
              { key: 'model', label: tr('fsp.col.model') },
              { key: 'tokens', label: tr('fsp.col.tokens') },
              { key: 'pct', label: tr('fsp.col.share') },
              { key: 'cost', label: tr('fsp.col.cost') }
            ],
          rows: (eff.byModel || []).map((m) => ({
            f: `model:${m.model}`,
            cells: rich
              ? [escHtml(m.modelShort), String(m.reqCount), formatTokM(m.totalTokens), m.cacheHitPct != null ? `${m.cacheHitPct.toFixed(1)}%` : '—', m.costUSD != null ? m.costUSD.toFixed(2) : escHtml(tr('fsp.unpriced'))]
              : [escHtml(m.modelShort), formatTokM(m.totalTokens), `${m.sharePct.toFixed(1)}%`, m.costUSD != null ? m.costUSD.toFixed(2) : escHtml(tr('fsp.unpriced'))],
            sv: rich
              ? [m.model, m.reqCount, m.totalTokens, m.cacheHitPct ?? -1, m.costUSD ?? -1]
              : [m.model, m.totalTokens, m.sharePct, m.costUSD ?? -1]
          })),
          emptyText: tr('fsp.emptyData')
        });

        const useTokSingleTab = (tier === 'S' && cardMode === 'tab') || (splitCols === 1 && h <= 276 && (cardMode === 'tab' || tier === 'M'));
        if (useTokSingleTab) {
          return `${topBar}<div class="fsp-bd">${(st.tabs[id] || 0) === 0 ? t1 : t2}</div>`;
        }
        if (splitCols === 1) {
          return `${topBar}<div class="fsp-bd">${t1}<hr>${t2}</div>`;
        }

        const expLim = tier === 'FS' ? 30 : Math.max(14, Math.ceil(h / 20));
        const topExp = [...rs]
          .sort((a, b) => ((b.costUSD ?? -1) - (a.costUSD ?? -1)) || (b.totalTokens - a.totalTokens))
          .slice(0, expLim)
          .map((r) => ({
            f: `req:${r.n}`,
            warn: r.cacheHitPct != null && r.cacheHitPct < 60,
            cells: [
              `R${r.n}`,
              formatTokK(r.freshInputTokens),
              formatTokK(r.cacheReadTokens),
              r.outputTokens.toLocaleString('en'),
              r.isPriced && r.costUSD != null ? r.costUSD.toFixed(3) : escHtml(tr('fsp.unpriced'))
            ],
            sv: [r.n, r.freshInputTokens, r.cacheReadTokens, r.outputTokens, r.costUSD ?? -1]
          }));
        const t3 = renderSortableTable({
          tableId: 'tok_top',
          columns: [
            { key: 'req', label: tr('fsp.col.req') },
            { key: 'fresh', label: tr('fsp.col.fresh') },
            { key: 'cache', label: tr('fsp.col.cache') },
            { key: 'out', label: tr('fsp.col.out') },
            { key: 'cost', label: tr('fsp.col.cost') }
          ],
          rows: topExp,
          emptyText: tr('fsp.emptyRequests')
        });

        const costDisp = !hasReqs ? '—' : (eff.hasAnyPriced ? formatUsd(eff.totalCostUSD, 2) : tr('fsp.unpriced'));
        const saveDisp = (hasReqs && eff.hasAnyPriced) ? `${tr('fsp.kpi.savedPrefix')} ${formatUsd(eff.cacheSavingsUSD, 2)}` : '';
        if (splitCols === 3) {
          return `${topBar}<div class="fsp-split3">`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tok.fourDimTitle'))}<span>${escHtml(saveDisp)}</span></div><div class="fsp-bd">${t1}</div></div>`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tok.modelCompareTitle'))}<span>${escHtml(costDisp)}</span></div><div class="fsp-bd">${t2}</div></div>`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tok.topExpTitle', { n: topExp.length }))}</div><div class="fsp-bd">${t3}</div></div>`
            + '</div>';
        }
        return `${topBar}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tok.billAndModel'))}<span>${escHtml(costDisp)}${saveDisp ? ` · ${escHtml(saveDisp)}` : ''}</span></div><div class="fsp-bd">${t1}<hr>${t2}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tok.topExpTitle', { n: topExp.length }))}</div><div class="fsp-bd">${t3}</div></div>`
          + '</div>';
      }

      // 6. 耗时与速度（清透钴蓝生成段 + 三阶段单维点击切换与自适应横轴）
      if (id === 'timing-speed') {
        const rs = getMatchedReqs();
        const sts = getMatchedSteps();
        const ts = ld.timingSummary;
        const cobaltHex = isLightTheme() ? '#2E74D6' : '#3B87E8';
        const sa = rs.reduce((a, r) => a + (r.ttftSec || 0), 0);
        const sb = rs.reduce((a, r) => a + Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)), 0);
        const sc = rs.reduce((a, r) => a + (r.toolDurationSec || 0), 0);
        const ss = sa + sb + sc;
        const phaseScope = getScopeVal('phase');
        const validPhases = new Set(['ttft', 'out', 'tool']);
        const activePhaseDim = st.dimFocus['timing-speed'] || (validPhases.has(phaseScope) ? phaseScope : '');
        const phasePillsHtml = (cardMode !== 'sum' && rs.length > 0)
          ? buildDimBarHtml('timing-speed', [
            { key: 'ttft', label: tr('fsp.phase.ttftShort'), color: 'var(--ag-viz-system-mid)', valText: sa > 0 ? `${sa.toFixed(1)}s` : '' },
            { key: 'out', label: tr('fsp.phase.outShort'), color: cobaltHex, valText: sb > 0 ? `${sb.toFixed(1)}s` : '' },
            { key: 'tool', label: tr('fsp.phase.toolShort'), color: 'var(--ag-viz-tool-mid)', valText: sc > 0 ? `${sc.toFixed(1)}s` : '' }
          ], activePhaseDim)
          : '';
        const barHtml = (ss > 0
          ? `<div class="fsp-tb"><div class="fsp-bar"><i style="width:${(sa / ss) * 100}%;background:var(--ag-viz-system-mid)"></i><i style="width:${(sb / ss) * 100}%;background:${cobaltHex}"></i><i style="width:${(sc / ss) * 100}%;background:var(--ag-viz-tool-mid)"></i></div></div>`
          : '') + phasePillsHtml;
        const statRow = (label, col, key, arr, isEst = false) => {
          const v = arr.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
          const sum = v.reduce((a, b) => a + b, 0);
          const p50 = v.length ? v[Math.floor(v.length * 0.5)] : null;
          const p95 = v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.95))] : null;
          const mx = v.length ? v[v.length - 1] : null;
          const pfx = isEst && v.length ? '~' : '';
          return {
            f: `phase:${key}`,
            sel: activePhaseDim === key,
            cells: [
              `<i class="fsp-dot" style="background:${col}"></i>${escHtml(label)}`,
              v.length ? `${pfx}${formatHms(sum)}` : '—',
              p50 != null ? `${pfx}${p50.toFixed(1)}s` : '—',
              p95 != null ? `${pfx}${p95.toFixed(1)}s` : '—',
              mx != null ? `${pfx}${mx.toFixed(1)}s` : '—'
            ],
            sv: [label, sum, p50 ?? -1, p95 ?? -1, mx ?? -1]
          };
        };
        const spArr = rs.map((r) => r.tps).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
        const spAvg = spArr.length ? Math.round(spArr.reduce((a, b) => a + b, 0) / spArr.length) : null;
        const spP50 = spArr.length ? Math.round(spArr[Math.floor(spArr.length * 0.5)]) : null;
        const spP95 = spArr.length ? Math.round(spArr[Math.min(spArr.length - 1, Math.floor(spArr.length * 0.95))]) : null;
        const spMin = spArr.length ? Math.round(spArr[0]) : null;
        const speedRow = {
          f: 'phase:out',
          cells: [
            escHtml(tr('fsp.time.speedRow')),
            spAvg != null ? `${spAvg}` : '—',
            spP50 != null ? `${spP50}` : '—',
            spP95 != null ? `${spP95}` : '—',
            spMin != null ? `${spMin}` : '—'
          ],
          sv: [tr('fsp.time.speedRow'), spAvg ?? -1, spP50 ?? -1, spP95 ?? -1, spMin ?? -1]
        };
        const tPhase = `${barHtml}${renderSortableTable({
          tableId: 'time_p',
          columns: [
            { key: 'phase', label: tr('fsp.col.phase') },
            { key: 'total', label: tr('fsp.col.total') },
            { key: 'p50', label: 'P50' },
            { key: 'p95', label: 'P95' },
            { key: 'max', label: tr('fsp.col.max') }
          ],
          rows: [
            statRow(tr('fsp.col.ttft'), 'var(--ag-viz-system-mid)', 'ttft', rs.map((r) => r.ttftSec)),
            statRow(tr('fsp.col.out'), cobaltHex, 'out', rs.map((r) => (r.modelDurationSec != null && r.ttftSec != null ? Math.max(0, r.modelDurationSec - r.ttftSec) : null))),
            statRow(tr('fsp.col.tool'), 'var(--ag-viz-tool-mid)', 'tool', rs.filter((r) => r.toolDurationSec > 0).map((r) => r.toolDurationSec), Boolean(ts?.toolExecEstimated)),
            speedRow
          ],
          emptyText: tr('fsp.emptyData')
        })}`;

        const localizeOpName = (raw) => {
          const s = String(raw || '');
          const m = s.match(/^\u5b50\u4ee3\u7406(?:\s+(.*))?$/);
          if (m) return `${tr('fsp.kind.agent')}${m[1] ? ` ${m[1]}` : ''}`;
          return s;
        };
        const toolMap = new Map();
        for (const s of sts) {
          if (s.lane === 'model') continue;
          const op = localizeOpName(s.opName || s.lane);
          let en = toolMap.get(op);
          if (!en) { en = { op, count: 0, durCount: 0, total: 0, max: 0 }; toolMap.set(op, en); }
          en.count += 1;
          if (Number.isFinite(s.durationSec) && s.durationSec >= 0) {
            en.durCount += 1;
            en.total += s.durationSec;
            if (s.durationSec > en.max) en.max = s.durationSec;
          }
        }
        const toolRows = Array.from(toolMap.values())
          .sort((a, b) => b.total - a.total || b.count - a.count)
          .map((tItem) => {
            const avg = tItem.durCount > 0 ? tItem.total / tItem.durCount : null;
            return {
              f: `tool:${tItem.op}`,
              cells: [
                escHtml(tItem.op),
                String(tItem.count),
                tItem.durCount > 0 ? formatHms(tItem.total) : '—',
                avg != null ? `${avg.toFixed(1)}s` : '—',
                tItem.durCount > 0 ? `${tItem.max.toFixed(1)}s` : '—'
              ],
              sv: [tItem.op, tItem.count, tItem.total, avg ?? -1, tItem.max]
            };
          });
        const tTool = renderSortableTable({
          tableId: 'time_tool',
          columns: [
            { key: 'tool', label: tr('fsp.col.tool') },
            { key: 'count', label: tr('fsp.col.count') },
            { key: 'total', label: tr('fsp.col.total') },
            { key: 'avg', label: tr('fsp.col.avg') },
            { key: 'max', label: tr('fsp.col.max') }
          ],
          rows: toolRows,
          emptyText: tr('fsp.emptySteps')
        });

        const histList = (tier === 'XL' || tier === 'FS') ? rs : rs.slice(0, 45);
        const tHist = renderSortableTable({
          tableId: 'time_hist',
          columns: [
            { key: 'req', label: tr('fsp.col.req') },
            { key: 'ttft', label: tr('fsp.col.ttft') },
            { key: 'out', label: tr('fsp.col.out') },
            { key: 'tool', label: tr('fsp.col.tool') },
            { key: 'dur', label: tr('fsp.col.dur') },
            { key: 'tps', label: 't/s' }
          ],
          rows: histList.map((r) => {
            const outDur = r.modelDurationSec != null && r.ttftSec != null ? Math.max(0, r.modelDurationSec - r.ttftSec) : null;
            return {
              f: `req:${r.n}`,
              warn: (r.ttftSec || 0) > 6 || r.isFailed,
              cells: [
                `R${r.n}`,
                r.ttftSec != null ? (r.ttftSec > 6 ? `<span class="fsp-wa">${r.ttftSec.toFixed(1)}s</span>` : `${r.ttftSec.toFixed(1)}s`) : '—',
                outDur != null ? `${outDur.toFixed(1)}s` : '—',
                r.toolDurationSec > 0 ? `${r.toolDurEstimated ? tr('fsp.approxPrefix') : ''}${r.toolDurationSec.toFixed(1)}s` : '0.0s',
                r.totalDurationSec > 0 ? `${r.totalDurationSec.toFixed(1)}s` : '—',
                r.tps != null ? String(Math.round(r.tps)) : '—'
              ],
              sv: [r.n, r.ttftSec ?? -1, outDur ?? -1, r.toolDurationSec, r.totalDurationSec, r.tps ?? -1]
            };
          }),
          emptyText: tr('fsp.emptyRequests')
        });

        const wfHtml = rs.length > 0 ? `<canvas class="${stripCls}" data-fsp-v="wfall"></canvas>` : '';
        if (tier === 'S' && cardMode === 'tab') {
          const ti = st.tabs[id] || 0;
          return `${wfHtml}<div class="fsp-bd">${ti === 0 ? tPhase : (ti === 1 ? tTool : tHist)}</div>`;
        }
        const useDualCharts = rs.length > 0 && iw >= 640 && (tier === 'XL' || tier === 'FS' || (tier === 'L' && h >= 210));
        if (!useDualCharts) {
          const ti = st.tabs[id] || 0;
          return `${wfHtml}<div class="fsp-bd">${tPhase}<hr>${ti === 1 ? tHist : tTool}</div>`;
        }
        const chH = tier === 'FS' ? 120 : (tier === 'L' ? 56 : 62);
        const wrapH = tier === 'FS' ? 148 : (tier === 'L' ? 82 : 88);
        const p50Txt = eff.ttftP50 != null ? `P50 ${eff.ttftP50.toFixed(1)}s` : '—';
        const topCharts = `<div class="fsp-split2 fsp-eq" style="flex:none;height:${wrapH}px;margin-bottom:6px">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.time.wfallTitle'))}<span>${rs.length} R</span></div><canvas style="height:${chH}px" data-fsp-v="wfall"></canvas></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.time.spdistTitle'))}<span>${escHtml(p50Txt)}</span></div><canvas style="height:${chH}px" data-fsp-v="spdist"></canvas></div>`
          + '</div>';
        return `${topCharts}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.time.phaseAndTool', { n: sts.length }))}</div><div class="fsp-bd">${tPhase}<hr>${tTool}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.time.histTitle', { n: histList.length }))}</div><div class="fsp-bd">${tHist}</div></div>`
          + '</div>';
      }

      // 7. 上下文来源（5 视图切换 + WizTree 空间格多层级点击下钻与明细表联动）
      if (id === 'context-inspector') {
        const cs = ld.contextStructure;
        const ctxMode = st.cardViews['context-inspector'] || 'treemap';
        const memCls = cardMode === 'sum' || tier === 'S'
          ? stripCls
          : (tier === 'FS' ? 'fsp-memcv fsp-fsmem' : ((tier === 'L' || tier === 'XL') ? 'fsp-memcv fsp-tall' : 'fsp-memcv'));
        const drill = Array.isArray(st.ctxDrillPath) ? st.ctxDrillPath : [];
        const drillZone = drill[0] || '';
        const drillCat = drill[1] || '';
        const drillItem = drill[2] || '';
        let crumbBarHtml = '';
        if (ctxMode === 'treemap' && cardMode !== 'sum') {
          const zones = buildCtxWizTree(cs, getPalette());
          const zObj = drillZone ? zones[drillZone] : null;
          const cObj = (zObj && drillCat) ? zObj.cats.find((c) => c.key === drillCat) : null;
          const iObj = (cObj && drillItem) ? cObj.children.find((ch) => ch.id === drillItem) : null;
          const crumbs = [{ lv: 0, lbl: tr('fsp.ctxDrill.root') }];
          if (zObj) crumbs.push({ lv: 1, lbl: zObj.label });
          if (cObj) crumbs.push({ lv: 2, lbl: cObj.label });
          if (iObj) crumbs.push({ lv: 3, lbl: iObj.label });
          const upBtn = `<button type="button" class="fsp-wz-up" data-fsp-wz-up="1"${drill.length ? '' : ' disabled'} title="${escHtml(tr('fsp.ctxDrill.up'))}">↑ ${escHtml(tr('fsp.ctxDrill.up'))}</button>`;
          const nodesHtml = crumbs.map((cr, ci) => {
            const isLast = ci === crumbs.length - 1;
            const sep = ci > 0 ? '<span class="fsp-wz-sep">›</span>' : '';
            return `${sep}<button type="button" class="fsp-wz-node${isLast ? ' fsp-cur' : ''}" data-fsp-wz-lv="${cr.lv}">${escHtml(cr.lbl)}</button>`;
          }).join('');
          const hintHtml = iw >= 480 ? `<span class="fsp-wz-hint">${escHtml(tr('fsp.ctxDrill.hint'))}</span>` : '';
          crumbBarHtml = `<div class="fsp-wz-bar" data-testid="fsp-wiztree-crumb">${upBtn}${nodesHtml}${hintHtml}</div>`;
        }
        const subSegHtml = (cardMode !== 'sum' && iw < 540)
          ? `<div class="fsp-subbar">${buildViewSegHtml('context-inspector', [['treemap', tr('fsp.ctxView.treemap')], ['flame', tr('fsp.ctxView.flame')], ['bars', tr('fsp.ctxView.bars')], ['sankey', tr('fsp.ctxView.sankey')], ['radial', tr('fsp.ctxView.radial')]], ctxMode)}</div>`
          : '';
        const mpHtml = `${subSegHtml}${crumbBarHtml}<canvas class="${memCls}" data-fsp-v="memmap"></canvas>`;
        const splitCols = (tier === 'FS' && iw >= 1120) ? 3 : ((tier === 'FS' || tier === 'XL') && iw >= 660 ? 2 : 1);
        const pw = splitCols === 3 ? (iw / 3 - 14) : (splitCols === 2 ? (iw / 2 - 12) : iw);
        const rich = pw >= 350 && (tier === 'L' || tier === 'XL' || tier === 'FS');
        const lim = tier === 'FS' ? 40 : (tier === 'XL' ? 20 : (tier === 'L' ? 14 : 8));
        const activeCat = drillCat || emk('cat');
        const resCatSet = new Set((cs.items || []).filter((it) => it.resident).map((it) => it.key));
        const matchZoneCat = (catKey) => {
          if (!drillZone) return true;
          const isRes = resCatSet.has(catKey);
          return drillZone === 'resident' ? isRes : !isRes;
        };

        const growthFiltered = (cs.growthSources || []).filter((g) => {
          const gCat = g.category || 'toolResults';
          if (activeCat && gCat !== activeCat) return false;
          if (!matchZoneCat(gCat)) return false;
          if (drillItem && drillItem.startsWith('gr_') && !drillItem.includes(String(g.label || ''))) return false;
          if (!mm.on) return true;
          if (g.stepIndex != null && mm.steps.has(g.stepIndex)) return true;
          if (g.reqNum != null && mm.reqs.has(g.reqNum)) return true;
          return false;
        }).slice(0, lim);

        const tG = renderSortableTable({
          tableId: 'src_g',
          cls: rich ? 'fsp-li3' : 'fsp-li',
          columns: rich
            ? [
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'req', label: tr('fsp.col.req') },
              { key: 'source', label: tr('fsp.col.source') },
              { key: 'cat', label: tr('fsp.col.category') },
              { key: 'tokens', label: tr('fsp.col.added') }
            ]
            : [
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'source', label: tr('fsp.col.source') },
              { key: 'tokens', label: tr('fsp.col.added') }
            ],
          rows: growthFiltered.map((g) => {
            const catNm = tr(`fsp.cat.${g.category || 'toolResults'}`);
            const tokDisp = `${g.isEstimated ? tr('fsp.approxPrefix') : ''}+${formatTokK(g.addedTokens)}`;
            const narrowLabel = (g.opName === 'model' && g.reqNum != null) ? `R${g.reqNum} ${g.label}` : g.label;
            return {
              f: g.stepIndex != null ? `step:${g.stepIndex}` : (g.reqNum != null ? `req:${g.reqNum}` : `cat:${g.category || 'toolResults'}`),
              cells: rich
                ? [
                  g.stepIndex != null ? `S${g.stepIndex}` : '—',
                  g.reqNum != null ? scopeLink(`req:${g.reqNum}`, `R${g.reqNum}`) : '—',
                  escHtml(g.label),
                  scopeLink(`cat:${g.category || 'toolResults'}`, escHtml(catNm)),
                  escHtml(tokDisp)
                ]
                : [
                  g.stepIndex != null ? `S${g.stepIndex}` : '—',
                  escHtml(narrowLabel),
                  escHtml(tokDisp)
                ],
              sv: rich
                ? [g.stepIndex || 0, g.reqNum || 0, g.label, catNm, g.addedTokens]
                : [g.stepIndex || 0, narrowLabel, g.addedTokens]
            };
          }),
          emptyText: tr('fsp.src.emptyGrowth')
        });

        const injFiltered = (cs.injectedItems || []).filter((x) => {
          const xCat = x.category || 'skills';
          if (activeCat && xCat !== activeCat) return false;
          if (!matchZoneCat(xCat)) return false;
          if (drillItem && drillItem.startsWith('inj_') && x.itemId && drillItem !== `inj_${x.itemId}`) return false;
          return true;
        });
        const renderInjNameCell = (x) => {
          const nameTxt = escHtml(x.name);
          const scopeTag = x.scope ? `<span class="fsp-inj-scope">${escHtml(x.scope)}</span>` : '';
          if (x.itemId) {
            return `<span class="fsp-inj-name" title="${escHtml(tr('fsp.preview.clickHint'))}"><span class="fsp-inj-ico" aria-hidden="true">📄</span>${nameTxt}${scopeTag}</span>`;
          }
          return `${nameTxt}${scopeTag}`;
        };
        const tI = renderSortableTable({
          tableId: 'src_i',
          cls: 'fsp-li',
          columns: rich
            ? [
              { key: 'kind', label: tr('fsp.col.type') },
              { key: 'name', label: tr('fsp.col.injected') },
              { key: 'step', label: tr('fsp.col.triggerStep') },
              { key: 'tokens', label: tr('fsp.col.tokens') }
            ]
            : [
              { key: 'kind', label: tr('fsp.col.type') },
              { key: 'name', label: tr('fsp.col.injected') },
              { key: 'tokens', label: tr('fsp.col.tokens') }
            ],
          rows: injFiltered.map((x) => ({
            f: x.itemId ? `inj:${x.itemId}` : `cat:${x.category || 'skills'}`,
            cls: x.itemId ? 'fsp-inj-clickable' : '',
            cells: rich
              ? [
                escHtml(x.kind),
                renderInjNameCell(x),
                x.stepIndex != null ? scopeLink(`step:${x.stepIndex}`, `S${x.stepIndex}`) : '—',
                `${x.isEstimated ? tr('fsp.approxPrefix') : ''}${formatTokK(x.tokens)}`
              ]
              : [
                escHtml(x.kind),
                renderInjNameCell(x),
                `${x.isEstimated ? tr('fsp.approxPrefix') : ''}${formatTokK(x.tokens)}`
              ],
            sv: rich
              ? [x.kind, x.name, x.stepIndex || 0, x.tokens]
              : [x.kind, x.name, x.tokens]
          })),
          emptyText: tr('fsp.src.emptyInjected')
        });

        if (tier === 'S' && cardMode === 'tab') {
          return `${mpHtml}<div class="fsp-bd">${(st.tabs[id] || 0) === 0 ? tG : tI}</div>`;
        }
        if (splitCols === 1) {
          return `${mpHtml}${tier === 'L' ? buildCatLegendBar() : ''}<div class="fsp-bd">${tG}<hr>${tI}</div>`;
        }

        const tCat = renderSortableTable({
          tableId: 'src_cat',
          columns: [
            { key: 'cat', label: tr('fsp.col.category') },
            { key: 'tokens', label: tr('fsp.col.used') },
            { key: 'pct', label: tr('fsp.col.share') },
            { key: 'attr', label: tr('fsp.col.attr') }
          ],
          rows: (cs.items || []).map((it, idx) => ({
            f: `cat:${it.key}`,
            cells: [
              `<i class="fsp-dot" style="background:${resolveCatCssVar(it.key)}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
              `${cs.isEstimated ? tr('fsp.approxPrefix') : ''}${formatTokK(it.tokens)}`,
              `${it.pct.toFixed(1)}%`,
              escHtml(it.resident ? tr('fsp.src.residentAttr') : tr('fsp.src.dynamicAttr'))
            ],
            sv: [tr(`fsp.cat.${it.key}`), it.tokens, it.pct, idx]
          })),
          emptyText: tr('fsp.emptyData')
        });

        const injTotalTok = injFiltered.reduce((a, x) => a + (x.tokens || 0), 0);
        if (splitCols === 3) {
          return `${mpHtml}${buildCatLegendBar()}<div class="fsp-split3">`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.src.catTable'))}<span>${escHtml(formatTokK(cs.residentTokens))}</span></div><div class="fsp-bd">${tCat}</div></div>`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.src.growthTop'))}</div><div class="fsp-bd">${tG}</div></div>`
            + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.src.injectedTitle', { n: injFiltered.length }))}<span>${escHtml(formatTokK(injTotalTok))}</span></div><div class="fsp-bd">${tI}</div></div>`
            + '</div>';
        }
        return `${mpHtml}${buildCatLegendBar()}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.src.growthTop'))}</div><div class="fsp-bd">${tG}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.src.injectedTitle', { n: injFiltered.length }))}<span>${escHtml(formatTokK(injTotalTok))}</span></div><div class="fsp-bd">${tI}</div></div>`
          + '</div>';
      }

      // 8. 上下文事件
      if (id === 'context-events') {
        const evMode = st.cardViews['context-events'] || 'pulse';
        const evSubSeg = (cardMode !== 'sum' && iw < 420)
          ? `<div class="fsp-subbar">${buildViewSegHtml('context-events', [['pulse', tr('fsp.evView.pulse')], ['bars', tr('fsp.evView.bars')]], evMode)}</div>`
          : '';
        const spHtml = `${evSubSeg}<canvas class="${stripCls}" data-fsp-v="evline"></canvas>`;
        const split2 = (tier === 'XL' || tier === 'FS') && iw >= 660;
        const pw = split2 ? (iw / 2 - 12) : iw;
        const rich = pw >= 380 && (tier === 'L' || tier === 'XL' || tier === 'FS');
        const matchedEvs = getMatchedEvents();
        const evList = split2 ? matchedEvs : matchedEvs.slice(0, tier === 'L' ? 16 : 8);

        const rows = evList.map((ev) => {
          const stObj = ev.stepIndex != null ? stepById(ev.stepIndex) : null;
          const timeTxt = stObj ? formatClock(stObj.startMs) : '—';
          const dispSum = formatEventDisplaySummary(ev);
          const deltaDisp = ev.deltaTokens
            ? `${ev.deltaTokens > 0 ? '+' : ''}${formatTokK(ev.deltaTokens)}`
            : (ev.tokensSaved > 0 ? `-${formatTokK(ev.tokensSaved)}` : '—');
          return {
            f: ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`,
            warn: ev.type === 'error' || ev.type === 'cache_break' || ev.type === 'retry',
            cells: rich
              ? [
                ev.stepIndex != null ? `S${ev.stepIndex}` : '—',
                ev.reqNum != null ? scopeLink(`req:${ev.reqNum}`, `R${ev.reqNum}`) : '—',
                `<span class="fsp-mu">${escHtml(timeTxt)}</span>`,
                scopeLink(`ev:${ev.type}`, escHtml(dispSum)),
                escHtml(deltaDisp)
              ]
              : [
                ev.stepIndex != null ? `S${ev.stepIndex}` : '—',
                scopeLink(`ev:${ev.type}`, escHtml(dispSum)),
                escHtml(deltaDisp)
              ],
            sv: rich
              ? [ev.stepIndex || 0, ev.reqNum || 0, stObj?.startMs || 0, dispSum, ev.deltaTokens || -ev.tokensSaved]
              : [ev.stepIndex || 0, dispSum, ev.deltaTokens || -ev.tokensSaved]
          };
        });
        const tEv = renderSortableTable({
          tableId: 'ev',
          cls: rich ? 'fsp-li4' : 'fsp-li',
          columns: rich
            ? [
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'req', label: tr('fsp.col.req') },
              { key: 'time', label: tr('fsp.col.time') },
              { key: 'ev', label: tr('fsp.col.event') },
              { key: 'delta', label: tr('fsp.col.delta') }
            ]
            : [
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'ev', label: tr('fsp.col.event') },
              { key: 'delta', label: tr('fsp.col.delta') }
            ],
          rows,
          emptyText: tr('fsp.emptyEvents')
        });
        if (!split2) return `${spHtml}<div class="fsp-bd">${tEv}</div>`;

        // 右栏按当前匹配事件集实时聚合，确保各类型次数之和 === matchedEvs.length
        const byType = new Map();
        for (const ev of matchedEvs) {
          const tp = ev.type || 'other';
          let en = byType.get(tp);
          if (!en) { en = { type: tp, count: 0, impact: 0 }; byType.set(tp, en); }
          en.count += 1;
          en.impact += ev.tokensSaved > 0 ? ev.tokensSaved : Math.abs(ev.deltaTokens || 0);
        }
        const diagKeyMap = {
          compaction: 'fsp.ev.diagCompaction',
          cache_break: 'fsp.ev.diagCacheBreak',
          injection: 'fsp.ev.diagInjection',
          trim: 'fsp.ev.diagTrim',
          retry: 'fsp.ev.diagRetry',
          error: 'fsp.ev.diagRetry'
        };
        const sumRows = Array.from(byType.values())
          .sort((a, b) => b.count - a.count || b.impact - a.impact)
          .map((item) => {
            const tpLabel = tr(`fsp.ev.${item.type}`);
            const dispName = tpLabel !== `fsp.ev.${item.type}` ? tpLabel : item.type;
            let impactTxt = '0K';
            if (item.impact > 0) {
              if (item.type === 'compaction' || item.type === 'trim') impactTxt = tr('fsp.ev.released', { k: formatTokK(item.impact) });
              else if (item.type === 'cache_break') impactTxt = tr('fsp.ev.reread', { k: formatTokK(item.impact) });
              else impactTxt = `+${formatTokK(item.impact)}`;
            }
            return {
              f: `ev:${item.type}`,
              warn: item.type === 'cache_break' || item.type === 'error' || item.type === 'retry',
              cells: [
                escHtml(dispName),
                String(item.count),
                escHtml(impactTxt),
                escHtml(tr(diagKeyMap[item.type] || 'fsp.ev.diagOther'))
              ],
              sv: [dispName, item.count, item.impact, item.type]
            };
          });
        const tSum = renderSortableTable({
          tableId: 'ev_sum',
          columns: [
            { key: 'cat', label: tr('fsp.col.category') },
            { key: 'count', label: tr('fsp.col.count') },
            { key: 'impact', label: tr('fsp.col.impact') },
            { key: 'diag', label: tr('fsp.col.diagnosis') }
          ],
          rows: sumRows,
          emptyText: tr('fsp.emptyEvents')
        });
        return `${spHtml}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.ev.streamTitle', { n: matchedEvs.length }))}</div><div class="fsp-bd">${tEv}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.ev.diagTitle', { n: matchedEvs.length }))}</div><div class="fsp-bd">${tSum}</div></div>`
          + '</div>';
      }

      // 9. 文件（4 种视图切换 + 热点榜写入/读取/新增/删除单维纯色柱切换）
      if (id === 'file-radar') {
        const fView = st.cardViews['file-radar'] || 'fmatrix';
        const fDim = st.dimFocus['file-radar'] || '';
        const fSubSeg = (cardMode !== 'sum' && iw < 500)
          ? `<div class="fsp-subbar">${buildViewSegHtml('file-radar', [['tree', tr('fsp.fileView.tree')], ['treemap', tr('fsp.fileView.treemap')], ['bars', tr('fsp.fileView.bars')], ['fmatrix', tr('fsp.fileView.fmatrix')]], fView)}</div>`
          : '';
        const fDimBar = (cardMode !== 'sum' && fView === 'bars')
          ? buildDimBarHtml('file-radar', [
            { key: 'write', label: tr('fsp.fileDim.write'), color: 'var(--ag-viz-fresh-mid)' },
            { key: 'read', label: tr('fsp.fileDim.read'), color: 'var(--ag-viz-cache-mid)' },
            { key: 'added', label: tr('fsp.fileDim.added'), color: 'var(--ag-viz-status-ok)' },
            { key: 'removed', label: tr('fsp.fileDim.removed'), color: 'var(--ag-viz-status-error)' }
          ], fDim)
          : '';
        const fCvCls = (fView !== 'fmatrix' && tier !== 'S' && cardMode !== 'sum')
          ? (tier === 'FS' ? 'fsp-memcv fsp-fsmem' : 'fsp-memcv')
          : stripCls;
        const fmHtml = `${fSubSeg}${fDimBar}<canvas class="${fCvCls}" data-fsp-v="fmatrix"></canvas>`;
        const split2 = (tier === 'XL' || tier === 'FS') && iw >= 660;
        const pw = split2 ? (iw / 2 - 12) : iw;
        const rich = pw >= 340 && (tier === 'L' || tier === 'XL' || tier === 'FS');
        const lim = tier === 'FS' ? 60 : (tier === 'XL' ? 28 : (tier === 'L' ? 16 : 8));

        const matchedFiles = ld.files.filter((f) => !mm.on || mm.files.has(f.basename));
        const fRows = matchedFiles.slice(0, lim).map((f) => {
          const tsCls = f.testStatus === 'tested_ok' ? 'fsp-ok' : (f.testStatus === 'tested_fail' ? 'fsp-bad' : (f.testStatus === 'untested' ? 'fsp-wa' : 'fsp-mu'));
          const untest = f.testStatus === 'tested_fail' || f.testStatus === 'untested';
          const opTag = escHtml(f.primaryKind.slice(0, 1).toUpperCase());
          return {
            f: `file:${f.basename}`,
            warn: untest,
            cells: rich
              ? [
                opTag,
                escHtml(f.basename),
                `<span class="fsp-ok">+${f.addedLines}</span>`,
                `<span class="fsp-bad">-${f.removedLines}</span>`,
                `<span class="${tsCls}">${escHtml(tr(`fsp.fileTest.${f.testStatus}`))}</span>`
              ]
              : [
                opTag,
                escHtml(f.basename),
                `<span class="fsp-ok">+${f.addedLines}</span> <span class="fsp-bad">-${f.removedLines}</span>`
              ],
            sv: rich
              ? [f.primaryKind, f.basename, f.addedLines, f.removedLines, untest ? 0 : 1]
              : [f.primaryKind, f.basename, f.addedLines + f.removedLines]
          };
        });
        const tC = renderSortableTable({
          tableId: 'file_c',
          cls: 'fsp-li',
          columns: rich
            ? [
              { key: 'kind', label: tr('fsp.col.op') },
              { key: 'file', label: tr('fsp.col.file') },
              { key: 'added', label: tr('fsp.col.added') },
              { key: 'removed', label: tr('fsp.col.removed') },
              { key: 'test', label: tr('fsp.col.testState') }
            ]
            : [
              { key: 'kind', label: tr('fsp.col.op') },
              { key: 'file', label: tr('fsp.col.file') },
              { key: 'delta', label: tr('fsp.col.diff') }
            ],
          rows: fRows,
          emptyText: tr('fsp.emptyFiles')
        });

        const rLim = tier === 'FS' ? 40 : (tier === 'XL' ? 20 : (tier === 'L' ? 12 : 6));
        const matchedReads = (ld.readSearchLogs || []).filter((x) => {
          if (!mm.on) return true;
          if (x.stepIndex != null && mm.steps.has(x.stepIndex)) return true;
          return x.kind === 'read' && mm.files.has(x.target);
        });
        const rRows = matchedReads.slice(0, rLim).map((x) => {
          const opLbl = x.kind === 'search' ? tr('fsp.file.searchOp') : tr('fsp.file.readOp');
          return {
            f: x.stepIndex != null ? `step:${x.stepIndex}` : (x.kind === 'search' ? 'tool:search' : `file:${x.target}`),
            cells: rich
              ? [
                escHtml(opLbl),
                escHtml(x.target),
                escHtml(x.rangeOrDetail),
                x.stepIndex != null ? `S${x.stepIndex}` : '—',
                x.tokens > 0 ? formatTokK(x.tokens) : '—'
              ]
              : [
                escHtml(opLbl),
                escHtml(x.target),
                escHtml(x.rangeOrDetail)
              ],
            sv: rich
              ? [x.kind, x.target, x.rangeOrDetail, x.stepIndex || 0, x.tokens || 0]
              : [x.kind, x.target, x.rangeOrDetail]
          };
        });
        const tR = renderSortableTable({
          tableId: 'file_r',
          cls: 'fsp-li',
          columns: rich
            ? [
              { key: 'kind', label: tr('fsp.col.op') },
              { key: 'file', label: tr('fsp.col.file') },
              { key: 'range', label: tr('fsp.col.range') },
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'tokens', label: tr('fsp.col.tokens') }
            ]
            : [
              { key: 'kind', label: tr('fsp.col.op') },
              { key: 'file', label: tr('fsp.col.file') },
              { key: 'range', label: tr('fsp.col.range') }
            ],
          rows: rRows,
          emptyText: tr('fsp.file.emptyReads')
        });

        if (tier === 'S' && cardMode === 'tab') {
          return `${fmHtml}<div class="fsp-bd">${(st.tabs[id] || 0) === 0 ? tC : tR}</div>`;
        }
        if (!split2) return `${fmHtml}<div class="fsp-bd">${tC}<hr>${tR}</div>`;
        return `${fmHtml}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.file.changedTitle', { n: matchedFiles.length }))}</div><div class="fsp-bd">${tC}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.file.readTitle', { n: matchedReads.length }))}</div><div class="fsp-bd">${tR}</div></div>`
          + '</div>';
      }

      // 10. 命令（锁定钴蓝翡翠配色 + 5 视图切换 + 脉冲柱 6 指标单维切换）
      if (id === 'command-audit') {
        const cView = st.cardViews['command-audit'] || 'bars';
        const cDim = st.dimFocus['command-audit'] || '';
        const p1 = getPalette().cmdP1;
        const cSubSeg = (cardMode !== 'sum' && iw < 540)
          ? `<div class="fsp-subbar">${buildViewSegHtml('command-audit', [['bars', tr('fsp.cmdView.bars')], ['gantt', tr('fsp.cmdView.gantt')], ['stream', tr('fsp.cmdView.stream')], ['butterfly', tr('fsp.cmdView.butterfly')], ['treemap', tr('fsp.cmdView.treemap')]], cView)}</div>`
          : '';
        const matchedCmdsForDim = getMatchedCommands();
        const cDimBar = (cardMode !== 'sum' && cView === 'bars' && matchedCmdsForDim.length > 0)
          ? buildDimBarHtml('command-audit', [
            { key: 'exec', label: tr('fsp.cmdDim.exec'), color: p1.exec },
            { key: 'review', label: tr('fsp.cmdDim.review'), color: p1.review },
            { key: 'ok', label: tr('fsp.cmdDim.ok'), color: p1.ok, valText: String(matchedCmdsForDim.filter((c) => c.status === 'completed').length) },
            { key: 'fail', label: tr('fsp.cmdDim.fail'), color: p1.fail, valText: String(matchedCmdsForDim.filter((c) => c.status === 'failed').length) },
            { key: 'bg', label: tr('fsp.cmdDim.bg'), color: p1.bg },
            { key: 'unk', label: tr('fsp.cmdDim.unk'), color: p1.unk }
          ], cDim)
          : '';
        const cCvCls = (cView !== 'bars' && tier !== 'S' && cardMode !== 'sum')
          ? (tier === 'FS' ? 'fsp-memcv fsp-fsmem' : 'fsp-memcv')
          : stripCls;
        const tkHtml = `${cSubSeg}${cDimBar}<canvas class="${cCvCls}" data-fsp-v="ticks"></canvas>`;
        const split2 = (tier === 'XL' || tier === 'FS') && iw >= 660;
        const pw = split2 ? (iw / 2 - 12) : iw;
        const rich = pw >= 340 && (tier === 'L' || tier === 'XL' || tier === 'FS');
        const lim = tier === 'FS' ? 90 : (tier === 'XL' ? 32 : (tier === 'L' ? 18 : 8));
        const matchedCmds = getMatchedCommands();

        const cRows = matchedCmds.slice(0, lim).map((c) => {
          let stHtml = '';
          if (c.status === 'running') stHtml = `<span class="fsp-ru">${escHtml(tr('fsp.status.running'))}</span>`;
          else if (c.status === 'background') stHtml = `<span class="fsp-mu">${escHtml(tr('fsp.status.background'))}</span>`;
          else if (c.status === 'failed') stHtml = `<span class="fsp-bad">${c.exitCode != null ? c.exitCode : escHtml(tr('fsp.flag.failed'))}</span>`;
          else if (c.status === 'completed') stHtml = '<span class="fsp-ok">0</span>';
          else stHtml = `<span class="fsp-wa">${escHtml(tr('fsp.status.unknownExit'))}</span>`;
          const durDisp = c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : '—';
          return {
            f: `cmd:${c.command}`,
            warn: c.status === 'failed',
            cells: rich
              ? [stHtml, escHtml(c.command), c.stepIndex != null ? `S${c.stepIndex}` : '—', c.reqNum != null ? `R${c.reqNum}` : '—', durDisp]
              : [stHtml, escHtml(c.command), durDisp],
            sv: rich
              ? [c.status, c.command, c.stepIndex || 0, c.reqNum || 0, c.durationSec ?? -1]
              : [c.status, c.command, c.durationSec ?? -1]
          };
        });
        const tL = renderSortableTable({
          tableId: 'cmd_l',
          cls: 'fsp-li',
          columns: rich
            ? [
              { key: 'exit', label: tr('fsp.col.exit') },
              { key: 'cmd', label: tr('fsp.col.command') },
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'req', label: tr('fsp.col.req') },
              { key: 'dur', label: tr('fsp.col.dur') }
            ]
            : [
              { key: 'exit', label: tr('fsp.col.exit') },
              { key: 'cmd', label: tr('fsp.col.command') },
              { key: 'dur', label: tr('fsp.col.dur') }
            ],
          rows: cRows,
          emptyText: tr('fsp.emptyCommands')
        });

        const progStats = (core && typeof core.computeCommandProgramStats === 'function')
          ? core.computeCommandProgramStats(matchedCmds)
          : (ld.programStats || []);
        const pRows = progStats.slice(0, tier === 'FS' ? 16 : 8).map((p) => ({
          f: `prog:${p.program}`,
          warn: p.failCount > 0,
          cells: rich
            ? [
              String(p.count),
              escHtml(p.program),
              p.failCount > 0 ? `<span class="fsp-bad">${p.failCount}</span>` : '0',
              p.totalDurationSec > 0 ? formatHms(p.totalDurationSec) : '—',
              p.maxDurationSec > 0 ? `${p.maxDurationSec.toFixed(1)}s` : '—',
              p.successRatePct != null ? `${p.successRatePct}%` : '—'
            ]
            : [
              String(p.count),
              escHtml(p.program),
              p.failCount > 0 ? `<span class="fsp-bad">${p.failCount}</span>` : '0'
            ],
          sv: rich
            ? [p.count, p.program, p.failCount, p.totalDurationSec, p.maxDurationSec, p.successRatePct ?? -1]
            : [p.count, p.program, p.failCount]
        }));
        const tP = renderSortableTable({
          tableId: 'cmd_p',
          cls: 'fsp-li',
          columns: rich
            ? [
              { key: 'count', label: tr('fsp.col.count') },
              { key: 'prog', label: tr('fsp.col.program') },
              { key: 'fail', label: tr('fsp.col.failCount') },
              { key: 'total', label: tr('fsp.col.total') },
              { key: 'max', label: tr('fsp.col.max') },
              { key: 'rate', label: tr('fsp.col.successRate') }
            ]
            : [
              { key: 'count', label: tr('fsp.col.count') },
              { key: 'prog', label: tr('fsp.col.program') },
              { key: 'fail', label: tr('fsp.col.failCount') }
            ],
          rows: pRows,
          emptyText: tr('fsp.emptyCommands')
        });

        if (tier === 'S' && cardMode === 'tab') {
          return `${tkHtml}<div class="fsp-bd">${(st.tabs[id] || 0) === 0 ? tL : tP}</div>`;
        }
        if (!split2) return `${tkHtml}<div class="fsp-bd">${tL}<hr>${tP}</div>`;

        const failCmds = matchedCmds.filter((c) => c.status === 'failed').map((c) => ({
          f: c.stepIndex != null ? `step:${c.stepIndex}` : `cmd:${c.command}`,
          warn: true,
          cells: [c.stepIndex != null ? `S${c.stepIndex}` : '—', escHtml(c.command), c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : '—'],
          sv: [c.stepIndex || 0, c.command, c.durationSec ?? -1]
        }));
        const tFail = renderSortableTable({
          tableId: 'cmd_fail',
          cls: 'fsp-li',
          columns: [
            { key: 'step', label: tr('fsp.col.step') },
            { key: 'cmd', label: tr('fsp.col.command') },
            { key: 'dur', label: tr('fsp.col.dur') }
          ],
          rows: failCmds,
          emptyText: tr('fsp.cmd.emptyFail')
        });
        return `${tkHtml}<div class="fsp-split2">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.cmd.historyTitle', { n: matchedCmds.length }))}</div><div class="fsp-bd">${tL}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.cmd.progTitle'))}</div><div class="fsp-bd">${tP}<hr><div class="fsp-phdr" style="margin-top:4px">${escHtml(tr('fsp.cmd.failTitle'))}</div>${tFail}</div></div>`
          + '</div>';
      }

      // 11. 子代理（索尼 Astro Bot 小机器人微动画 + 明亮活力/硬核暗灰双配色 + 完整多列多行编队 + 4 视图）
      if (id === 'agent-collab') {
        const rs = getMatchedReqs();
        const sts = getMatchedSteps();
        const totCost = rs.reduce((a, r) => a + (r.isPriced && Number.isFinite(r.costUSD) ? r.costUSD : 0), 0);
        const totTok = Math.max(1, rs.reduce((a, r) => a + r.totalTokens, 0));
        const isNarrow = iw < 470 && tier !== 'FS';
        const showShare = iw >= 640 || tier === 'XL' || tier === 'FS';
        const showToolsCol = !isNarrow && (iw >= 540 || tier === 'XL' || tier === 'FS');
        const agView = st.cardViews['agent-collab'] || 'squad';
        const agPal = st.agentPalette || 'vibrant';
        const vibrantHexes = ['#389BFF', '#16C79A', '#22B8CF', '#FF922B', '#FF6B6B'];
        const mutedHexes = ['#5E7FB5', '#4B857B', '#528296', '#9E7F47', '#A36262'];
        const palHexes = agPal === 'muted' ? mutedHexes : vibrantHexes;

        // 严守单测硬约束：tr.children[3] 必须始终是请求数列 reqs，新增的 tools 列放在 children[4]
        const cols = isNarrow
          ? [
            { key: 'agent', label: tr('fsp.col.agent') },
            { key: 'status', label: tr('fsp.col.status') },
            { key: 'tokens', label: tr('fsp.col.tokens') },
            { key: 'cost', label: tr('fsp.col.cost') },
            { key: 'act', label: tr('fsp.col.activity'), noBar: true }
          ]
          : [
            { key: 'agent', label: tr('fsp.col.agent') },
            { key: 'status', label: tr('fsp.col.status') },
            { key: 'model', label: tr('fsp.col.model') },
            { key: 'reqs', label: tr('fsp.col.req') },
            ...(showToolsCol ? [{ key: 'tools', label: tr('fsp.agCol.tools') }] : []),
            { key: 'tokens', label: tr('fsp.col.tokens') },
            { key: 'hit', label: tr('fsp.col.hit') },
            { key: 'dur', label: tr('fsp.col.dur') },
            { key: 'cost', label: tr('fsp.col.cost') },
            { key: 'act', label: tr('fsp.col.activity'), noBar: true },
            ...(showShare ? [{ key: 'share', label: tr('fsp.col.costShare'), noBar: true }] : [])
          ];

        const agentStats = ld.agents.map((ag, idx) => {
          const sub = rs.filter((r) => r.agentName === ag.name);
          let aIn = 0; let aCw = 0; let aCa = 0; let aOut = 0; let aCost = 0; let aPriced = 0; let aDur = 0;
          const reqSet = new Set(sub.map((r) => r.n));
          let toolCnt = 0;
          for (const s of sts) {
            if (s.lane !== 'model' && ((s.reqNum != null && reqSet.has(s.reqNum)) || (ag.isMain && s.lane !== 'subagent' && ld.agents.length === 1))) {
              toolCnt += 1;
            }
          }
          for (const r of sub) {
            const cw = Math.max(0, Number(r.cacheWriteTokens || 0));
            const pureIn = r.uncachedFreshTokens != null
              ? Math.max(0, Number(r.uncachedFreshTokens))
              : (r.freshInputIncludesCacheWrite ? Math.max(0, Number(r.freshInputTokens || 0) - cw) : Math.max(0, Number(r.freshInputTokens || 0)));
            aIn += pureIn;
            aCw += cw;
            aCa += r.cacheReadTokens;
            aOut += r.outputTokens;
            if (r.isPriced && Number.isFinite(r.costUSD)) { aCost += r.costUSD; aPriced++; }
            aDur += r.totalDurationSec;
          }
          const aTot = aIn + aCw + aCa + aOut;
          const aInDenom = aIn + aCw + aCa;
          const aHit = aInDenom > 0 ? (aCa / aInDenom) * 100 : null;
          const sharePct = totCost > 0 ? (aCost / totCost) * 100 : (aTot / totTok) * 100;
          const hasFail = sub.some((r) => r.isFailed);
          const isRunning = sub.some((r) => r.isStreaming) || (ag.isMain && ld.isLiveStreaming);
          const astroState = hasFail ? 'blocked' : (isRunning ? 'working' : (sub.length > 0 ? 'done' : 'waiting'));
          const accentHex = palHexes[idx % palHexes.length];
          return { ag, idx, sub, toolCnt, aTot, aHit, aCost, aPriced, aDur, sharePct, isRunning, astroState, accentHex, colVar: accentHex, latestReq: sub[0] || null };
        });

        const rows = agentStats.map((x) => {
          const dispName = x.ag.isMain ? tr('fsp.agentMain') : x.ag.name;
          const stHtml = x.astroState === 'blocked'
            ? `<span class="fsp-bad">${escHtml(tr('fsp.agState.blocked'))}</span>`
            : (x.isRunning
              ? `<span class="fsp-ru">${escHtml(tr('fsp.agState.working'))}</span>`
              : (x.astroState === 'done'
                ? `<span class="fsp-ok">${escHtml(tr('fsp.agState.done'))}</span>`
                : `<span class="fsp-mu">${escHtml(tr('fsp.agState.waiting'))}</span>`));
          const costHtml = x.sub.length === 0 ? '—' : (x.aPriced > 0 ? x.aCost.toFixed(2) : escHtml(tr('fsp.unpriced')));
          const waveHtml = `<canvas class="fsp-ags" data-fsp-v="ag${x.idx}"></canvas>`;
          const shareBar = `<div style="width:${Math.max(3, Math.min(100, x.sharePct)).toFixed(1)}%"><div class="fsp-bar"><i style="width:100%;background:${x.accentHex}"></i></div></div>`;
          return {
            f: `agent:${x.ag.name}`,
            hot: !x.ag.isMain && x.sub.length > 0,
            cells: isNarrow
              ? [`<i class="fsp-dot" style="background:${x.accentHex}"></i>${escHtml(dispName)}`, stHtml, formatTokM(x.aTot), costHtml, waveHtml]
              : [
                `<i class="fsp-dot" style="background:${x.accentHex}"></i>${escHtml(dispName)}`,
                stHtml,
                escHtml(x.ag.modelShort),
                String(x.sub.length),
                ...(showToolsCol ? [String(x.toolCnt)] : []),
                formatTokM(x.aTot),
                x.aHit != null ? `${x.aHit.toFixed(1)}%` : '—',
                x.aDur > 0 ? formatHms(x.aDur) : '—',
                costHtml,
                waveHtml,
                ...(showShare ? [shareBar] : [])
              ],
            sv: isNarrow
              ? [dispName, x.isRunning ? 1 : 0, x.aTot, x.aPriced > 0 ? x.aCost : -1, x.sub.length]
              : [
                dispName,
                x.isRunning ? 1 : 0,
                x.ag.modelShort,
                x.sub.length,
                ...(showToolsCol ? [x.toolCnt] : []),
                x.aTot,
                x.aHit ?? -1,
                x.aDur,
                x.aPriced > 0 ? x.aCost : -1,
                x.sub.length,
                ...(showShare ? [x.sharePct] : [])
              ]
          };
        });

        const tblHtml = renderSortableTable({
          tableId: 'agent',
          cls: showShare ? 'fsp-ag' : '',
          columns: cols,
          rows,
          emptyText: tr('fsp.emptyAgents')
        });

        const activeAgent = getScopeVal('agent');
        const subControls = (cardMode !== 'sum' && iw < 620)
          ? `<div class="fsp-subbar">${buildViewSegHtml('agent-collab', [['squad', tr('fsp.agView.squad')], ['topology', tr('fsp.agView.topology')], ['lanes', tr('fsp.agView.lanes')], ['board', tr('fsp.agView.board')]], agView)}${buildViewSegHtml('agent-pal', [['vibrant', tr('fsp.agPal.vibrant')], ['muted', tr('fsp.agPal.muted')]], agPal, 'data-fsp-agpal')}</div>`
          : '';

        let visualHtml = '';
        if (cardMode !== 'sum' && tier !== 'S') {
          if (agView === 'squad') {
            // 视图 1：Astro Bot 工位编队（完整渲染全部代理，绝不 slice(0,5) 截断，双行完整显示状态描述）
            const pods = agentStats.map((x) => {
              const dispName = x.ag.isMain ? tr('fsp.agentMain') : x.ag.name;
              const stTxt = tr(`fsp.agState.${x.astroState}`);
              const tpsVals = x.sub.map((r) => Number(r.tps || 0)).filter((v) => v > 0);
              const avgTps = tpsVals.length ? Math.round(tpsVals.reduce((s, v) => s + v, 0) / tpsVals.length) : 0;
              const desc = x.latestReq
                ? `${tr('fsp.agent.recentReq', { req: `R${x.latestReq.n}`, tok: formatTokM(x.aTot) })} · ${x.ag.modelShort || ''} · ${x.toolCnt} ${tr('fsp.agCol.tools')}`
                : `${tr('fsp.agent.noReqs')} · ${x.ag.modelShort || ''}`;
              const onCls = activeAgent === x.ag.name ? ' fsp-on' : '';
              const costStr = x.sub.length === 0 ? '—' : (x.aPriced > 0 ? `$${x.aCost.toFixed(2)}` : escHtml(tr('fsp.unpriced')));
              const kpiSpans = [
                `<span>${x.sub.length} R</span>`,
                `<span>${x.toolCnt} ${escHtml(tr('fsp.agCol.tools'))}</span>`,
                `<span>${escHtml(formatTokM(x.aTot))}</span>`,
                ...(avgTps > 0 ? [`<span>${avgTps} tok/s</span>`] : []),
                ...(x.aDur > 0 ? [`<span>${escHtml(formatHms(x.aDur))}</span>`] : []),
                `<span>${costStr}</span>`
              ].join('');
              return `<div class="fsp-astro-pod${onCls}" style="--pod-c:${x.accentHex}" role="button" tabindex="0" aria-pressed="${onCls ? 'true' : 'false'}" data-fsp-f="agent:${escHtml(x.ag.name)}">`
                + `<div class="fsp-astro-top">${buildAstroBotSvg(x.astroState, x.accentHex, tier === 'FS' ? 36 : 32)}`
                + `<div class="fsp-astro-meta"><div class="fsp-astro-name"><b>${escHtml(dispName)}</b><span class="fsp-astro-st">${escHtml(stTxt)}</span></div>`
                + `<div class="fsp-astro-kpis">${kpiSpans}</div></div></div>`
                + `<p class="fsp-astro-desc">${escHtml(desc)}</p></div>`;
            }).join('');
            visualHtml = `<div class="fsp-astro-deck" data-testid="fsp-astro-squad-deck">${pods}</div>`;
          } else if (agView === 'topology') {
            // 视图 2：拓扑网络（中央主代理中枢 + 环绕子代理双向流动粒子/虚线）
            const mainAg = agentStats.find((a) => a.ag.isMain) || agentStats[0];
            const subs = agentStats.filter((a) => a !== mainAg);
            const svgW = Math.max(280, Math.min(860, Math.round(iw)));
            const svgH = tier === 'FS' ? 176 : 138;
            const cx = Math.round(svgW * (subs.length ? 0.24 : 0.5));
            const cy = Math.round(svgH * 0.5);
            let linesSvg = '';
            let nodesSvg = '';
            subs.forEach((sAg, si) => {
              const ny = subs.length === 1 ? cy : Math.round(22 + (si / (subs.length - 1)) * (svgH - 44));
              const nx = Math.round(svgW * 0.74);
              const mx = Math.round((cx + nx) * 0.5);
              linesSvg += `<path d="M${cx + 18},${cy} C${mx},${cy} ${mx},${ny} ${nx - 18},${ny}" fill="none" stroke="${sAg.accentHex}" stroke-opacity="0.28" stroke-width="1.6"/>`
                + `<path class="fsp-topo-flow" d="M${cx + 18},${cy} C${mx},${cy} ${mx},${ny} ${nx - 18},${ny}" fill="none" stroke="${sAg.accentHex}" stroke-width="1.8"/>`;
              const sName = escHtml((sAg.ag.name || '').slice(0, 16));
              nodesSvg += `<g class="fsp-topo-node" style="cursor:pointer" data-fsp-f="agent:${escHtml(sAg.ag.name)}" transform="translate(${nx - 15},${ny - 15})">${buildAstroBotSvg(sAg.astroState, sAg.accentHex, 30)}<text x="34" y="14" fill="currentColor" font-size="10">${sName}</text><text x="34" y="25" fill="currentColor" opacity="0.65" font-size="9.5">${sAg.sub.length}R · ${escHtml(formatTokM(sAg.aTot))}</text></g>`;
            });
            if (mainAg) {
              const mName = escHtml(tr('fsp.agTopo.hub'));
              nodesSvg += `<g class="fsp-topo-node" style="cursor:pointer" data-fsp-f="agent:${escHtml(mainAg.ag.name)}" transform="translate(${cx - 18},${cy - 18})">${buildAstroBotSvg(mainAg.astroState, mainAg.accentHex, 36)}<text x="0" y="-4" fill="currentColor" font-size="10">${mName}</text></g>`;
            }
            visualHtml = `<div class="fsp-ag-topo" style="height:${svgH}px"><svg class="fsp-topo-svg" viewBox="0 0 ${svgW} ${svgH}">${linesSvg}${nodesSvg}</svg></div>`;
          } else if (agView === 'lanes') {
            // 视图 3：领航泳道（带前端奔跑 Astro Bot 小机器人游标）
            const maxDur = Math.max(1, fspArrMax(agentStats.map((x) => x.aDur), 1));
            const laneRows = agentStats.map((x) => {
              const dispName = x.ag.isMain ? tr('fsp.agentMain') : x.ag.name;
              const pctW = clampNum(x.sub.length > 0 ? Math.max(10, (x.aDur / maxDur) * 92) : 6, 6, 94);
              return `<div class="fsp-lane-row" style="--pod-c:${x.accentHex}" role="button" tabindex="0" data-fsp-f="agent:${escHtml(x.ag.name)}">`
                + `<div class="fsp-lane-lbl"><i class="fsp-dot" style="background:${x.accentHex}"></i><b>${escHtml(dispName)}</b></div>`
                + `<div class="fsp-lane-track"><div class="fsp-lane-bar" style="left:0;width:${pctW.toFixed(1)}%"></div><span class="fsp-lane-bot" style="left:${pctW.toFixed(1)}%">${buildAstroBotSvg(x.astroState, x.accentHex, 21)}</span></div>`
                + `<span class="fsp-lane-val">${x.sub.length}R · ${x.aDur > 0 ? escHtml(formatHms(x.aDur)) : '0s'}</span></div>`;
            }).join('');
            visualHtml = `<div class="fsp-ag-lanes">${laneRows}</div>`;
          } else {
            // 视图 4：状态看板（运行中 / 已完成 / 待命中 / 受阻 4 列分组）
            const groups = ['working', 'done', 'waiting', 'blocked'];
            const colsHtml = groups.map((gk) => {
              const gList = agentStats.filter((x) => x.astroState === gk);
              const itemsHtml = gList.length
                ? gList.map((x) => {
                  const dispName = x.ag.isMain ? tr('fsp.agentMain') : x.ag.name;
                  return `<div class="fsp-ag-bitem" role="button" tabindex="0" data-fsp-f="agent:${escHtml(x.ag.name)}">${buildAstroBotSvg(x.astroState, x.accentHex, 22)}<b>${escHtml(dispName)}</b><span class="fsp-mu">${x.sub.length}R</span></div>`;
                }).join('')
                : `<span class="fsp-mu" style="font-size:10px">—</span>`;
              return `<div class="fsp-ag-bcol"><div class="fsp-ag-bhd"><span>${escHtml(tr(`fsp.agState.${gk}`))}</span><b>${gList.length}</b></div>${itemsHtml}</div>`;
            }).join('');
            visualHtml = `<div class="fsp-ag-board">${colsHtml}</div>`;
          }
        }

        if ((tier !== 'L' && tier !== 'XL' && tier !== 'FS') || iw < 580) {
          return `<div class="fsp-bd"><div class="fsp-ag-wrap" data-ag-pal="${escHtml(agPal)}">${subControls}${visualHtml}${tblHtml}</div></div>`;
        }
        const waveH = tier === 'FS' ? 96 : 84;
        if (tier === 'FS' || h >= 420) {
          return `${subControls}<canvas class="fsp-strip" style="height:${waveH}px;min-height:${waveH}px;flex:0 0 ${waveH}px" data-fsp-v="agmulti"></canvas><div class="fsp-ag-wrap" style="flex:none;margin-bottom:6px" data-ag-pal="${escHtml(agPal)}">${visualHtml}</div><div class="fsp-bd">${tblHtml}</div>`;
        }
        return `${subControls}<canvas class="fsp-strip" style="height:${waveH}px;min-height:${waveH}px;flex:0 0 ${waveH}px" data-fsp-v="agmulti"></canvas><div class="fsp-bd"><div class="fsp-ag-wrap" data-ag-pal="${escHtml(agPal)}">${visualHtml}${tblHtml}</div></div>`;
      }

      // 12. 技术信息与全局浓缩（5 种表现手法 + 波形框选实时诊断明细条联动）
      if (tier === 'S' && cardMode !== 'fs') return '';
      const techView = st.cardViews['tech-drawer'] || 'classic';
      const lastIpc = st.ipcLatencySamples.length ? st.ipcLatencySamples[st.ipcLatencySamples.length - 1] : null;
      const curLatMs = lastIpc ? lastIpc.latencyMs : 1.0;
      const curRenMs = Math.max(0.5, Number(st.lastCanvasDrawDurationMs || 1.3));
      const techSubSeg = (cardMode !== 'sum' && iw < 620)
        ? `<div class="fsp-subbar">${buildViewSegHtml('tech-drawer', [['classic', tr('fsp.techView.classic')], ['digest', tr('fsp.techView.digest')], ['hybrid', tr('fsp.techView.hybrid')], ['pipeline', tr('fsp.techView.pipeline')], ['triage', tr('fsp.techView.triage')]], techView)}</div>`
        : '';

      // 识别活跃 trange 框选并在波形下方亮出「框选区间诊断明细条」
      const activeTrange = getScopeVal('trange');
      let ipcDiagBarHtml = '';
      if (activeTrange) {
        const dg = computeIpcTrangeDiagnostics(activeTrange);
        if (dg) {
          const nowLbl = tr('fsp.now');
          const rngTxt = `${formatRelSec(dg.tMin, nowLbl)} ~ ${formatRelSec(dg.tMax, nowLbl)}`;
          const budgetHtml = dg.overBudgetCount > 0
            ? `<span class="fsp-bad">${escHtml(tr('fsp.techBrush.overBudget', { n: dg.overBudgetCount }))}</span>`
            : `<span class="fsp-ok">${escHtml(tr('fsp.techBrush.withinBudget'))}</span>`;
          const reqChips = dg.linkedReqs.slice(0, 6).map((r) => `<button type="button" class="fsp-ipc-reqchip" data-fsp-f="req:${r.n}">R${r.n}</button>`).join('');
          const reqWrap = reqChips ? `<span class="fsp-ipc-reqs"><span class="fsp-mu">${escHtml(tr('fsp.techBrush.relatedReqs'))}</span>${reqChips}</span>` : '';
          ipcDiagBarHtml = `<div class="fsp-ipc-diagbar" data-testid="fsp-ipc-brush-diagbar">`
            + `<b>${escHtml(tr('fsp.techBrush.title'))}</b>`
            + `<span>${escHtml(rngTxt)}</span>`
            + `<span>${escHtml(tr('fsp.techBrush.samples', { n: dg.sampleCount }))}</span>`
            + `<span>${escHtml(tr('fsp.techBrush.ipcStat', { avg: dg.ipcStat.avg.toFixed(1), max: dg.ipcStat.max.toFixed(1) }))}</span>`
            + `<span>${escHtml(tr('fsp.techBrush.renderStat', { avg: dg.renStat.avg.toFixed(1), max: dg.renStat.max.toFixed(1) }))}</span>`
            + budgetHtml
            + reqWrap
            + `<button type="button" class="fsp-ipc-clr" data-fsp-act="clearipcbrush" title="${escHtml(tr('fsp.techBrush.clear'))}">× ${escHtml(tr('fsp.techBrush.clear'))}</button>`
            + '</div>';
        }
      }

      let techExtraViewHtml = '';
      if (techView === 'digest' || techView === 'hybrid') {
        const covAvg = (ld.fieldCoverage || []).length
          ? ((ld.fieldCoverage.reduce((s, c) => s + (c.coveragePct || 0), 0)) / ld.fieldCoverage.length).toFixed(0)
          : '100';
        techExtraViewHtml = `<div class="fsp-tech-digest" data-testid="fsp-tech-digest-grid">`
          + `<div class="fsp-dig-tile"><span>${escHtml(tr('fsp.techDig.health'))}</span><b class="${curLatMs > 16.7 ? 'fsp-wa' : 'fsp-ok'}">${curLatMs.toFixed(1)}ms</b><small>${escHtml(tr('fsp.techBrush.renderCol'))} ${curRenMs.toFixed(1)}ms</small></div>`
          + `<div class="fsp-dig-tile"><span>${escHtml(tr('fsp.kpi.context'))}</span><b>${escHtml(formatTokK(ld.contextUsed))} / ${escHtml(formatTokK(ld.contextLimit))}</b><small>${escHtml(ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge'))}</small></div>`
          + `<div class="fsp-dig-tile"><span>${escHtml(tr('fsp.col.coverage'))}</span><b>${covAvg}%</b><small>${ld.requests.length} R · ${ld.steps.length} S</small></div>`
          + `<div class="fsp-dig-tile"><span>${escHtml(tr('fsp.col.attachment'))}</span><b>${ld.attachments.length}</b><small>#${st.refreshSeq}</small></div>`
          + '</div>';
      } else if (techView === 'pipeline') {
        techExtraViewHtml = `<div class="fsp-tech-pipe" data-testid="fsp-tech-pipeline">`
          + `<div class="fsp-pipe-node"><b>1. ${escHtml(tr('fsp.tech.source'))}</b><span>${escHtml(ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge'))}</span></div>`
          + `<div class="fsp-pipe-node"><b>2. ${escHtml(tr('fsp.tech.collectorIpc'))}</b><span>${curLatMs.toFixed(1)}ms · #${st.refreshSeq}</span></div>`
          + `<div class="fsp-pipe-node"><b>3. ${escHtml(tr('fsp.techBrush.renderCol'))}</b><span>${curRenMs.toFixed(1)}ms · ${st.lastViewportCanvasCount || 0} cv</span></div>`
          + `<div class="fsp-pipe-node"><b>4. ${escHtml(tr('fsp.tech.shadowDom'))}</b><span>≤ 16.7ms (60fps)</span></div>`
          + '</div>';
      } else if (techView === 'triage') {
        const totTtft = ld.requests.reduce((s, r) => s + (r.ttftSec || 0), 0);
        const totGen = ld.requests.reduce((s, r) => s + Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)), 0);
        const totTool = ld.requests.reduce((s, r) => s + (r.toolDurationSec || 0), 0);
        const mxTri = Math.max(0.1, totTtft, totGen, totTool, (curLatMs + curRenMs) / 1000);
        const cobalt = isLightTheme() ? '#2E74D6' : '#3B87E8';
        const triRows = [
          [tr('fsp.col.out'), totGen, cobalt, `${totGen.toFixed(1)}s`],
          [tr('fsp.col.tool'), totTool, '#D49B38', `${totTool.toFixed(1)}s`],
          [tr('fsp.col.ttft'), totTtft, '#6F7C91', `${totTtft.toFixed(1)}s`],
          [tr('fsp.techBrush.ipcCol'), (curLatMs + curRenMs) / 1000, '#2FBF71', `${(curLatMs + curRenMs).toFixed(1)}ms`]
        ];
        techExtraViewHtml = `<div class="fsp-tech-triage" data-testid="fsp-tech-triage">${triRows.map(([lbl, v, col, txt]) => (
          `<div class="fsp-tri-row"><span class="fsp-tri-lbl">${escHtml(lbl)}</span><div class="fsp-tri-track"><i style="width:${clampNum((v / mxTri) * 100, 3, 100).toFixed(1)}%;background:${col}"></i></div><span class="fsp-tri-val">${escHtml(txt)}</span></div>`
        )).join('')}</div>`;
      }

      const srcRows = [
        {
          cells: [escHtml(tr('fsp.tech.source')), `<span class="fsp-mu">${escHtml(ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge'))} · ${ld.requests.length} R / ${ld.steps.length} S</span>`, `<span class="fsp-ok">${escHtml(tr('fsp.tech.active'))}</span>`, `${curLatMs.toFixed(1)}ms`],
          sv: [1, ld.requests.length, 1, curLatMs]
        },
        {
          cells: [escHtml(tr('fsp.tech.collectorIpc')), `<span class="fsp-mu">${escHtml(tr('fsp.tech.seqTag', { seq: st.refreshSeq }))}</span>`, `<span class="fsp-ok">${escHtml(tr('fsp.tech.active'))}</span>`, `${curLatMs.toFixed(1)}ms`],
          sv: [2, st.refreshSeq, 1, curLatMs]
        },
        {
          cells: [escHtml(tr('fsp.tech.shadowDom')), `<span class="fsp-mu">ShadowRoot</span>`, `<span class="fsp-ok">${escHtml(tr('fsp.tech.active'))}</span>`, `${curRenMs.toFixed(1)}ms / 16.7ms`],
          sv: [3, 1, 1, curRenMs]
        }
      ];
      const tSrc = `<div class="fsp-tech-meta"><button type="button" class="fsp-gbtn" data-fsp-act="rescan"><span class="fsp-rf-ico">↻</span> ${escHtml(tr('session.tech.rescan'))}</button><span class="fsp-mu">${escHtml(tr('fsp.tech.seqTag', { seq: st.refreshSeq }))} · ${curLatMs.toFixed(1)}ms</span></div>`
        + renderSortableTable({
          tableId: 'tech_src',
          cls: 'fsp-li',
          columns: [
            { key: 'mod', label: tr('fsp.col.module') },
            { key: 'detail', label: tr('fsp.col.source') },
            { key: 'status', label: tr('fsp.col.status') },
            { key: 'latency', label: tr('fsp.col.latency') }
          ],
          rows: srcRows
        });

      const chHtml = `${techSubSeg}<canvas class="${stripCls}" data-fsp-v="ipclat"></canvas>${ipcDiagBarHtml}${techExtraViewHtml}`;
      if (tier === 'L' || iw < 680) {
        return `${chHtml}<div class="fsp-bd">${tSrc}</div>`;
      }

      const fldRows = (ld.fieldCoverage || []).map((fc) => {
        const pCls = fc.precision === 'exact' ? 'fsp-ok' : (fc.precision === 'estimated' ? 'fsp-wa' : 'fsp-mu');
        const pLbl = fc.precision === 'exact' ? tr('fsp.tech.exact') : (fc.precision === 'estimated' ? tr('fsp.tech.estimated') : tr('fsp.tech.missing'));
        const covDisp = fc.totalCount > 0 ? `${fc.coveragePct.toFixed(1)}% (${fc.coveredCount}/${fc.totalCount})` : '—';
        return {
          cells: [escHtml(fc.fieldName), `<span class="${pCls}">${escHtml(covDisp)}</span>`, escHtml(pLbl)],
          sv: [fc.fieldName, fc.coveragePct, fc.precision]
        };
      });
      const tFld = renderSortableTable({
        tableId: 'tech_fld',
        cls: 'fsp-li',
        columns: [
          { key: 'field', label: tr('fsp.col.field') },
          { key: 'coverage', label: tr('fsp.col.coverage') },
          { key: 'precision', label: tr('fsp.col.precision') }
        ],
        rows: fldRows,
        emptyText: tr('fsp.emptyData')
      });

      const attRows = (ld.attachments || []).slice(0, 30).map((a) => {
        const reqN = Number.isInteger(a?.reqNum) ? a.reqNum : null;
        const sizeTok = Number(a?.tokens || 0) > 0 ? formatTokK(a.tokens) : (Number(a?.chars || 0) > 0 ? `${a.chars}c` : '—');
        const isBad = a?.readable === false || a?.status === 'unreadable' || Boolean(a?.error);
        return {
          f: reqN != null ? `req:${reqN}` : undefined,
          warn: isBad,
          cells: [
            escHtml(a?.name || a?.path || '—'),
            `<span class="${isBad ? 'fsp-bad' : 'fsp-ok'}">${escHtml(a?.status || (a?.readable === false ? 'unreadable' : 'ok'))}</span>`,
            escHtml(sizeTok),
            reqN != null ? `R${reqN}` : '—'
          ],
          sv: [a?.name || '', a?.status || '', Number(a?.tokens || a?.chars || 0), reqN || 0]
        };
      });
      const tAtt = renderSortableTable({
        tableId: 'tech_att',
        cls: 'fsp-li',
        columns: [
          { key: 'name', label: tr('fsp.col.attachment') },
          { key: 'status', label: tr('fsp.col.status') },
          { key: 'tokens', label: tr('fsp.col.tokens') },
          { key: 'req', label: tr('fsp.col.req') }
        ],
        rows: attRows,
        emptyText: tr('fsp.tech.noAttachments')
      });

      if (iw >= 1140) {
        return `${chHtml}<div class="fsp-split3">`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tech.pipelineTitle'))}<span>#${st.refreshSeq}</span></div><div class="fsp-bd">${tSrc}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tech.coverageTitle'))}</div><div class="fsp-bd">${tFld}</div></div>`
          + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tech.attTitle', { n: ld.attachments.length }))}</div><div class="fsp-bd">${tAtt}</div></div>`
          + '</div>';
      }
      return `${chHtml}<div class="fsp-split2">`
        + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tech.pipelineTitle'))}</div><div class="fsp-bd">${tSrc}<hr><div class="fsp-phdr" style="margin-top:4px">${escHtml(tr('fsp.tech.coverageTitle'))}</div>${tFld}</div></div>`
        + `<div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.tech.attTitle', { n: ld.attachments.length }))}</div><div class="fsp-bd">${tAtt}</div></div>`
        + '</div>';
    }

    const summaryBriefText = (id) => {
      const ld = getLedger();
      const eff = getEffectiveStats();
      if (id === 'execution-trace') return tr('fsp.brief.trace', { steps: ld.steps.length });
      if (id === 'token-breakdown') return `${eff.reqCount === 0 ? '—' : (eff.hasAnyPriced ? formatUsd(eff.totalCostUSD, 2) : tr('fsp.unpriced'))} · ${formatTokM(eff.totalTokens)}`;
      if (id === 'timing-speed') return `P50 ${eff.ttftP50 != null ? `${eff.ttftP50.toFixed(1)}s` : '—'} · ${eff.avgTps != null ? `${Math.round(eff.avgTps)} t/s` : '—'}`;
      if (id === 'context-inspector') return `${formatTokK(ld.contextUsed)} / ${formatTokK(ld.contextLimit)}`;
      if (id === 'context-events') return tr('fsp.brief.events', { n: ld.events.length, cmp: eff.compactionCount });
      if (id === 'file-radar') return tr('fsp.brief.files', { n: ld.files.length });
      if (id === 'command-audit') return tr('fsp.brief.cmds', { fail: eff.failCmdCount, total: ld.commands.length });
      if (id === 'agent-collab') return tr('fsp.brief.agents', { n: ld.agents.length, reqs: ld.requests.length });
      return ld.unreadableAttachments > 0
        ? tr('fsp.brief.techUnreadable', { n: ld.unreadableAttachments })
        : tr('fsp.brief.techOk', { n: ld.attachments.length });
    };

    const MINI_CANVAS_KIND = {
      'execution-trace': 'ticksAll',
      'token-breakdown': 'scope',
      'timing-speed': 'wfall',
      'context-inspector': 'memmap',
      'context-events': 'evline',
      'file-radar': 'fmatrix',
      'command-audit': 'ticks',
      'agent-collab': 'ag0',
      'tech-drawer': 'hb'
    };

    function ensureCardEl(id) {
      if (!st.cardEls[id]) {
        const existing = qs(`#fsp-card-${id}`);
        if (existing) {
          existing._fspKey = '';
          st.cardEls[id] = existing;
          return existing;
        }
        const sec = document.createElement('section');
        sec.id = `fsp-card-${id}`;
        sec.className = 'fsp-card';
        sec.setAttribute('data-widget-id', id);
        sec.setAttribute('data-fsp-id', id);
        st.cardEls[id] = sec;
        const grid = qs('#fsp-grid');
        if (grid) grid.appendChild(sec);
      }
      return st.cardEls[id];
    }

    function paintCard(id, box) {
      const e = ensureCardEl(id);
      const { w, h, cardMode } = box;
      const iw = Math.max(160, w - 24);
      const tier = computeCardTier(id, w, h, cardMode);

      if (id === 'overview-kpi' && cardMode !== 'sum') {
        const ky = ['ov', tier, cardMode, Math.round(w / 20), Math.round(h / 16), st.fv, st.sv, st.spotlight, st.fsId, st.ledgerSig, getLang(), isLightTheme(), st.themePaletteRev].join('|');
        if (e._fspKey !== ky) {
          e._fspKey = ky;
          paintOverviewCard(e, w, h, cardMode);
          st.canvasListDirty = true;
        }
        return;
      }

      toggleCls(e, 'fsp-sum', cardMode === 'sum');
      toggleCls(e, 'fsp-fs', cardMode === 'fs');
      toggleCls(e, 'fsp-compact-tech', id === 'tech-drawer' && tier === 'S' && cardMode !== 'sum');

      // 请求明细与执行轨迹列表宽度拖动 DOM 复用保护：列档位与数据签名不变时不销毁重建列表 DOM
      if (id === 'request-cost' && cardMode !== 'sum') {
        const ld = getLedger();
        const hasReqs = Array.isArray(ld.requests) && ld.requests.length > 0;
        const lv = ((tier === 'FS' && iw >= 900) || iw >= 940) ? 4 : (iw >= 700 ? 3 : (iw >= 550 ? 2 : (iw >= 420 ? 1 : 0)));
        const pulseH = hasReqs ? (tier === 'FS' ? 124 : (tier === 'XL' ? 72 : (tier === 'L' ? 56 : ((tier === 'M' && h >= 168) ? (h <= 255 ? 40 : 46) : 0)))) : 0;
        const showFoot = tier === 'XL' || tier === 'FS';
        const reqSig = [lv, pulseH, showFoot, iw < 440, st.fv, st.sv, st.spotlight, st.selReqNum, st.fsId, st.ledgerSig, getLang(), isLightTheme(), st.themePaletteRev, box.colIdx, box.rowLen, box.sp24].join('|');
        if (e._fspKey === reqSig) return;
        const tops = Array.from(e.querySelectorAll('.fsp-bd')).map((b) => b.scrollTop);
        e._fspKey = reqSig;
        st.listRebuildCount += 1;
        const mm = getMatchState();
        const meta = (mm.macroOn ? `<span class="fsp-fc">${mm.parentReqs.size}/${ld.requests.length}</span> &nbsp;` : '') + buildReqHeaderLinks(iw < 440);
        const tbl = buildReqTableHtml(iw, tier);
        e.innerHTML = buildCardHead('request-cost', meta, tier)
          + (pulseH ? `<canvas class="fsp-strip" style="height:${pulseH}px" data-fsp-v="reqpulse"></canvas>` : '')
          + `<div class="fsp-bd">${tbl.html}</div>`
          + (showFoot ? buildReqSummaryFoot(iw) : '')
          + buildRzHandles('request-cost', cardMode);
        e.querySelectorAll('.fsp-bd').forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
        st.canvasListDirty = true;
        return;
      }

      const ky = [id, cardMode, tier, Math.round(w / 24), Math.round(h / 20), st.fv, st.sv, st.viewRev, st.cardViews[id] || '', st.dimFocus[id] || '', id === 'context-inspector' ? st.ctxDrillPath.join('/') : '', id === 'agent-collab' ? st.agentPalette : '', st.spotlight, st.selReqNum, st.tabs[id] || 0, st.openSummaryId, st.traceWinSec, st.fsId, st.ledgerSig, getLang(), isLightTheme(), st.themePaletteRev, box.colIdx, box.rowLen, box.sp24].join('|');
      if (e._fspKey === ky) return;
      const tops = Array.from(e.querySelectorAll('.fsp-bd')).map((b) => b.scrollTop);
      e._fspKey = ky;

      let html = '';
      const ld = getLedger();
      const eff = getEffectiveStats();
      const mm = getMatchState();

      if (cardMode === 'sum') {
        const isOpen = st.openSummaryId === id;
        const miniKind = MINI_CANVAS_KIND[id] || 'ticksAll';
        html = `<button class="fsp-sumb" type="button" data-fsp-open="${escHtml(id)}" data-fsp-drag="${escHtml(id)}" aria-expanded="${isOpen ? 'true' : 'false'}"><b>${escHtml(cardTitle(id))}</b><canvas class="fsp-mini" data-fsp-v="${escHtml(miniKind)}"></canvas><span>${escHtml(summaryBriefText(id))}</span><i>${isOpen ? '⌄' : '›'}</i></button>`;
        if (isOpen) {
          let openBody = '';
          if (id === 'execution-trace') openBody = `<canvas class="fsp-tl" data-fsp-v="trace"></canvas><hr>${buildTraceLogHtml(iw, 14)}`;
          else openBody = renderSecondaryCardBody(id, iw, openSummaryHeight(id), 'both', 'M');
          html += `<div class="fsp-bd">${openBody}</div>`;
        }
      } else if (id === 'trend-pulse') {
        const layered = tier === 'L' || tier === 'XL' || tier === 'FS';
        const perN = Math.max(1, Math.ceil(Math.max(1, ld.asc.length) / Math.max(12, (iw - 40) / 4.5)));
        const meta = (iw < 340 ? '' : (layered ? escHtml(tr('fsp.trend.layeredHint')) : `${dotSpan('t')}${escHtml(tr('fsp.col.cache'))} ${dotSpan('b')}${escHtml(tr('fsp.col.fresh'))}`))
          + (iw > 420 ? ` · ${escHtml(tr('fsp.trend.perBar', { n: perN }))}` : '');
        html = buildCardHead('trend-pulse', meta, tier)
          + ((tier === 'XL' || tier === 'FS')
            ? buildTrendExtra(iw, h, tier)
            : `${layered ? buildCatLegendBar() : ''}<canvas data-fsp-v="trend"${layered ? ' data-fsp-layered="1"' : ''} style="flex:1;min-height:110px;height:auto"></canvas>`);
      } else if (id === 'execution-trace') {
        st.listRebuildCount += 1;
        const winSec = resolveEffectiveTraceWinSec(ld, iw);
        const zoomTabs = ((tier === 'L' || tier === 'XL' || tier === 'FS') && iw >= 400)
          ? `<span class="fsp-tabs" role="tablist">${[[0, tr('fsp.win.auto')], [120, '2m'], [480, '8m'], [1500, '25m'], [-1, tr('fsp.all')]].map(([v, l]) => `<button type="button" role="tab" aria-selected="${st.traceWinSec === v ? 'true' : 'false'}" data-fsp-trwin="${v}" class="${st.traceWinSec === v ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`
          : '';
        const useTall = h >= 210 && (tier === 'L' || tier === 'XL');
        const tlCls = tier === 'FS' ? 'fsp-tl fsp-fstl' : (useTall ? 'fsp-tl fsp-tall' : 'fsp-tl');
        const tlH = tier === 'FS' ? 224 : (useTall ? 164 : 132);
        const slowestCmd = ld.commands.reduce((best, c) => ((c.durationSec || 0) > (best?.durationSec || 0) ? c : best), null);
        const meta = `${escHtml(tr('fsp.trace.winSpan', { span: winSec >= 60 ? `${(winSec / 60).toFixed(1)}m` : `${winSec}s` }))}`
          + (iw > 460 && slowestCmd ? ` · ${escHtml(tr('fsp.trace.slowCmd'))} ${escHtml(slowestCmd.program)} ${slowestCmd.durationSec != null ? `${slowestCmd.durationSec.toFixed(1)}s` : ''}` : '');
        const lowerHtml = ((tier === 'XL' || tier === 'FS') && iw >= 700)
          ? `<hr><div class="fsp-split2 fsp-wideL"><div class="fsp-pane"><div class="fsp-phdr">${escHtml(tr('fsp.trace.auditLog', { n: getMatchedSteps().length }))}</div><div class="fsp-bd">${buildTraceLogHtml(iw * 0.56, tier === 'FS' ? 140 : 45)}</div></div><div class="fsp-pane">${buildTraceLaneStatsHtml()}</div></div>`
          : (h >= tlH + 78 ? `<hr><div class="fsp-bd">${buildTraceLogHtml(iw, tier === 'L' ? 35 : 18)}</div>` : '');
        html = buildCardHead('execution-trace', meta, tier, zoomTabs)
          + `<canvas class="${tlCls}" data-fsp-v="trace"></canvas>`
          + lowerHtml;
      } else {
        let meta = '';
        let extraTabs = '';
        if (id === 'token-breakdown') {
          const tokUseTab = tier === 'S' || (h <= 276 && (cardMode === 'tab' || tier === 'M'));
          toggleCls(e, 'fsp-compact-tbl', h <= 276 && tier !== 'FS' && tier !== 'XL');
          if (tokUseTab) {
            extraTabs = `<span class="fsp-tabs" role="tablist">${[tr('fsp.tab.type'), tr('fsp.tab.model')].map((l, i) => `<button type="button" role="tab" aria-selected="${(st.tabs[id] || 0) === i ? 'true' : 'false'}" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          }
          const hasReqs = (eff.reqCount || 0) > 0;
          const costStr = !hasReqs ? '—' : (eff.hasAnyPriced ? formatUsd(eff.totalCostUSD, 2) : tr('fsp.unpriced'));
          const savePct = (hasReqs && eff.hasAnyPriced && (eff.totalCostUSD + eff.cacheSavingsUSD) > 0)
            ? Math.round((eff.cacheSavingsUSD / (eff.totalCostUSD + eff.cacheSavingsUSD)) * 100)
            : 0;
          meta = mm.on
            ? `<span class="fsp-fc">${eff.reqCount}R·${escHtml(costStr)}</span>`
            : ((hasReqs && eff.hasAnyPriced)
              ? (iw < 360
                ? `${escHtml(costStr)}${savePct > 0 ? `·-${savePct}%` : ''}`
                : (w < 560
                  ? `${escHtml(costStr)}${savePct > 0 ? ` · -${savePct}%` : ''}`
                  : `${escHtml(costStr)} · ${escHtml(tr('fsp.kpi.savedPrefix'))} ${escHtml(formatUsd(eff.cacheSavingsUSD, 2))}`))
              : escHtml(costStr));
        } else if (id === 'timing-speed') {
          const showTabs = tier === 'S' || iw < 660 || (tier !== 'XL' && tier !== 'FS');
          if (showTabs) {
            const tList = tier === 'S' ? [tr('fsp.tab.phase'), tr('fsp.tab.tool'), tr('fsp.tab.req')] : [tr('fsp.tab.tool'), tr('fsp.tab.req')];
            extraTabs = `<span class="fsp-tabs" role="tablist">${tList.map((l, i) => `<button type="button" role="tab" aria-selected="${(st.tabs[id] || 0) === i ? 'true' : 'false'}" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          }
          const p50Val = eff.ttftP50 != null ? `${eff.ttftP50.toFixed(1)}s` : '—';
          const p50Part = eff.ttftP50 != null ? `P50 ${p50Val}` : '—';
          const tpsPart = eff.avgTps != null ? `${Math.round(eff.avgTps)}t/s` : '';
          meta = mm.on
            ? `<span class="fsp-fc">${mm.reqs.size}R</span>${tpsPart ? ` · ${escHtml(tpsPart)}` : ''}`
            : (iw < 360
              ? `${escHtml(p50Val)}${tpsPart ? `·${escHtml(tpsPart)}` : ''}`
              : `${escHtml(p50Part)}${tpsPart ? ` · ${escHtml(tpsPart)}` : ''}`);
        } else if (id === 'context-inspector') {
          if (tier === 'S') {
            extraTabs = `<span class="fsp-tabs" role="tablist">${[tr('fsp.tab.growth'), tr('fsp.tab.injected')].map((l, i) => `<button type="button" role="tab" aria-selected="${(st.tabs[id] || 0) === i ? 'true' : 'false'}" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          } else if (iw >= 540) {
            extraTabs = buildViewSegHtml('context-inspector', [
              ['treemap', tr('fsp.ctxView.treemap')],
              ['flame', tr('fsp.ctxView.flame')],
              ['bars', tr('fsp.ctxView.bars')],
              ['sankey', tr('fsp.ctxView.sankey')],
              ['radial', tr('fsp.ctxView.radial')]
            ], st.cardViews['context-inspector'] || 'treemap');
          }
          const actCat = emk('cat');
          const actMr = getScopeVal('mrange');
          const cs = ld.contextStructure;
          const core = getCore();
          const bs = cs.ballastSummary || (core && typeof core.computeHarnessBallastRatio === 'function'
            ? core.computeHarnessBallastRatio({
              residentTokens: cs.residentTokens,
              usedTokens: ld.contextUsed,
              limitTokens: ld.contextLimit,
              items: cs.items,
              injectedItems: cs.injectedItems
            })
            : null);
          let ballastMetaHtml = '';
          if (bs && bs.active) {
            const pctRound = Math.round(bs.shareOfUsedPct);
            const summaryLine = tr('fsp.src.ballastSummary', {
              ballast: formatTokK(bs.ballastTokens),
              pct: pctRound,
              net: formatTokK(bs.sessionNetTokens)
            });
            const topItemsText = (bs.topBallastItems || []).map((it) => {
              const catLbl = tr(`fsp.cat.${it.category}`);
              const dispName = (it.name === it.category && catLbl !== `fsp.cat.${it.category}`) ? catLbl : it.name;
              return `${dispName} (${formatTokK(it.tokens)})`;
            }).join(', ');
            const tipTxt = topItemsText ? tr('fsp.src.ballastTopTip', { items: topItemsText }) : summaryLine;
            const heavyBadgeHtml = bs.heavyWarn
              ? ` <span class="fsp-wa" data-testid="fsp-ballast-heavy-badge" title="${escHtml(tipTxt)}">${escHtml(tr('fsp.src.ballastHeavyBadge', { pct: pctRound }))}</span>`
              : '';
            ballastMetaHtml = iw >= 420
              ? `${escHtml(summaryLine)}${heavyBadgeHtml}`
              : `${escHtml(formatTokK(ld.contextUsed))}/${escHtml(formatTokK(ld.contextLimit))}${heavyBadgeHtml}`;
          }
          meta = actCat
            ? `<span class="fsp-fc">${escHtml(tr(`fsp.cat.${actCat}`))}</span>`
            : (actMr
              ? `<span class="fsp-fc">${escHtml(actMr)}K</span>`
              : (ballastMetaHtml || (iw >= 420
                ? `${escHtml(tr('fsp.src.residentAttr'))} ${escHtml(formatTokK(ld.contextStructure.residentTokens))} · ${escHtml(formatTokK(ld.contextUsed))} / ${escHtml(formatTokK(ld.contextLimit))}`
                : `${escHtml(formatTokK(ld.contextUsed))}/${escHtml(formatTokK(ld.contextLimit))}`)));
        } else if (id === 'context-events') {
          if (tier !== 'S' && iw >= 420) {
            extraTabs = buildViewSegHtml('context-events', [
              ['pulse', tr('fsp.evView.pulse')],
              ['bars', tr('fsp.evView.bars')]
            ], st.cardViews['context-events'] || 'pulse');
          }
          meta = iw < 360 ? escHtml(tr('fsp.brief.events', { n: getMatchedEvents().length, cmp: eff.compactionCount })) : buildEventHeaderLinks();
        } else if (id === 'file-radar') {
          if (tier === 'S') {
            extraTabs = `<span class="fsp-tabs" role="tablist">${[tr('fsp.tab.changed'), tr('fsp.tab.read')].map((l, i) => `<button type="button" role="tab" aria-selected="${(st.tabs[id] || 0) === i ? 'true' : 'false'}" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          } else if (iw >= 500) {
            extraTabs = buildViewSegHtml('file-radar', [
              ['tree', tr('fsp.fileView.tree')],
              ['treemap', tr('fsp.fileView.treemap')],
              ['bars', tr('fsp.fileView.bars')],
              ['fmatrix', tr('fsp.fileView.fmatrix')]
            ], st.cardViews['file-radar'] || 'fmatrix');
          }
          const fSub = ld.files.filter((f) => !mm.on || mm.files.has(f.basename));
          const untested = fSub.filter((f) => f.testStatus === 'untested' || f.testStatus === 'tested_fail').length;
          meta = mm.on
            ? `<span class="fsp-fc">${fSub.length}</span>`
            : (untested > 0 ? `<span class="fsp-wa">${escHtml(tr('fsp.file.untestedN', { n: untested }))}</span>` : `<span class="fsp-ok">${escHtml(tr('fsp.file.allTested'))}</span>`) + (iw > 260 ? ` · ${ld.files.length}` : '');
        } else if (id === 'command-audit') {
          if (tier === 'S') {
            extraTabs = `<span class="fsp-tabs" role="tablist">${[tr('fsp.tab.recent'), tr('fsp.tab.program')].map((l, i) => `<button type="button" role="tab" aria-selected="${(st.tabs[id] || 0) === i ? 'true' : 'false'}" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          } else if (iw >= 540) {
            extraTabs = buildViewSegHtml('command-audit', [
              ['bars', tr('fsp.cmdView.bars')],
              ['gantt', tr('fsp.cmdView.gantt')],
              ['stream', tr('fsp.cmdView.stream')],
              ['butterfly', tr('fsp.cmdView.butterfly')],
              ['treemap', tr('fsp.cmdView.treemap')]
            ], st.cardViews['command-audit'] || 'bars');
          }
          const cSub = getMatchedCommands();
          const fCnt = cSub.filter((c) => c.status === 'failed').length;
          meta = scopeLink('flag:failed', fCnt ? `<span class="fsp-bad">${escHtml(tr('fsp.cmd.failN', { n: fCnt }))}</span>` : `<span class="fsp-ok">${escHtml(tr('fsp.cmd.failN', { n: 0 }))}</span>`) + ` / ${cSub.length}`;
        } else if (id === 'agent-collab') {
          if (tier !== 'S' && iw >= 620) {
            extraTabs = buildViewSegHtml('agent-collab', [
              ['squad', tr('fsp.agView.squad')],
              ['topology', tr('fsp.agView.topology')],
              ['lanes', tr('fsp.agView.lanes')],
              ['board', tr('fsp.agView.board')]
            ], st.cardViews['agent-collab'] || 'squad')
              + buildViewSegHtml('agent-pal', [
                ['vibrant', tr('fsp.agPal.vibrant')],
                ['muted', tr('fsp.agPal.muted')]
              ], st.agentPalette || 'vibrant', 'data-fsp-agpal');
          }
          const rs = getMatchedReqs();
          const subCost = rs.filter((r) => r.agentRole === 'subagent' && r.isPriced && Number.isFinite(r.costUSD)).reduce((a, r) => a + r.costUSD, 0);
          meta = escHtml(tr('fsp.agent.activeSub', { n: ld.agents.length, cost: eff.reqCount === 0 ? '—' : (eff.hasAnyPriced ? formatUsd(subCost, 2) : tr('fsp.unpriced')) }));
        } else if (id === 'tech-drawer') {
          if (tier !== 'S' && iw >= 620) {
            extraTabs = buildViewSegHtml('tech-drawer', [
              ['classic', tr('fsp.techView.classic')],
              ['digest', tr('fsp.techView.digest')],
              ['hybrid', tr('fsp.techView.hybrid')],
              ['pipeline', tr('fsp.techView.pipeline')],
              ['triage', tr('fsp.techView.triage')]
            ], st.cardViews['tech-drawer'] || 'classic');
          }
          const expAct = tier === 'S'
            ? `<span class="fsp-lk" role="button" tabindex="0" aria-expanded="false" data-fsp-techexp="1">${escHtml(tr('fsp.expand'))}</span>`
            : `<span class="fsp-lk" role="button" tabindex="0" aria-expanded="true" data-fsp-techexp="0">${escHtml(tr('fsp.collapse'))}</span>`;
          const srcLbl = ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge');
          meta = `<canvas class="fsp-hb" data-fsp-v="hb"></canvas> ${iw > 420 ? `${escHtml(srcLbl)} · #${st.refreshSeq} · ` : `#${st.refreshSeq} · `}${escHtml(summaryBriefText('tech-drawer'))} · ${expAct}`;
        }
        html = buildCardHead(id, meta, tier, extraTabs) + renderSecondaryCardBody(id, iw, h, cardMode, tier);
      }

      html += buildRzHandles(id, cardMode);
      e.innerHTML = html;
      // 驱动分段胶囊滑块底块 GPU translate3d 平滑过渡
      e.querySelectorAll('.fsp-vseg').forEach((seg) => {
        const actBtn = seg.querySelector('button.fsp-on');
        if (!actBtn || typeof actBtn.offsetLeft !== 'number' || actBtn.offsetWidth <= 0) return;
        let ind = seg.querySelector('.fsp-vseg-ind');
        if (!ind && typeof document !== 'undefined' && typeof document.createElement === 'function') {
          ind = document.createElement('i');
          ind.className = 'fsp-vseg-ind';
          seg.appendChild(ind);
        }
        if (ind) {
          seg.setAttribute('data-sliding', '1');
          ind.style.width = `${actBtn.offsetWidth}px`;
          ind.style.transform = `translate3d(${actBtn.offsetLeft}px, 0, 0)`;
        }
      });
      st.canvasListDirty = true;
      e.querySelectorAll('.fsp-bd').forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
    }

    // ==================== 实时 Canvas 绘制引擎 ====================
    const drawText = (ctx, text, x, y, align = 'left', color) => {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(text, x, y);
    };

    const stepUnmatchedAlpha = () => {
      const target = getMatchState().on ? 0.22 : 1.0;
      const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const dt = st.lastAlphaStepMs > 0 ? clampNum(now - st.lastAlphaStepMs, 0, 80) : 16;
      st.lastAlphaStepMs = now;
      if (prefersReducedMotionNow()) {
        st.unmatchedAlpha = target;
        return target;
      }
      const diff = target - st.unmatchedAlpha;
      if (Math.abs(diff) <= 0.008) {
        st.unmatchedAlpha = target;
      } else {
        const factor = 1 - Math.exp(-Math.max(16, dt) / 52);
        st.unmatchedAlpha += diff * factor;
      }
      return st.unmatchedAlpha;
    };

    const getDimAlpha = () => clampNum(st.unmatchedAlpha, 0.22, 1);

    const fillRoundRect = (ctx, x, y, w, h, r = 2) => {
      if (w <= 0 || h <= 0) return;
      const rad = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      if (rad > 0.2 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, rad);
      } else {
        ctx.rect(x, y, w, h);
      }
      ctx.fill();
    };

    const strokeRoundRect = (ctx, x, y, w, h, r = 2) => {
      if (w <= 0 || h <= 0) return;
      const rad = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      if (rad > 0.2 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, rad);
      } else {
        ctx.rect(x, y, w, h);
      }
      ctx.stroke();
    };

    const drawHighlightBox = (ctx, x, y, w, h, pal, opts = {}) => {
      const mode = opts.mode || 'hover';
      const r = opts.radius != null ? opts.radius : 2.5;
      if (w < 0.8 || h < 0.8) return;
      ctx.save();
      if (mode === 'selected') {
        ctx.fillStyle = pal.selFill;
        fillRoundRect(ctx, x, y, w, h, r);
        ctx.strokeStyle = pal.light ? 'rgba(28,29,34,0.68)' : 'rgba(236,236,239,0.78)';
        ctx.lineWidth = 1.35;
        strokeRoundRect(ctx, x + 0.25, y + 0.25, Math.max(1, w - 0.5), Math.max(1, h - 0.5), r);
      } else if (mode === 'brush') {
        ctx.fillStyle = pal.selFill;
        fillRoundRect(ctx, x, y, w, h, r);
        ctx.strokeStyle = pal.selStroke;
        ctx.lineWidth = 1.1;
        strokeRoundRect(ctx, x + 0.25, y + 0.25, Math.max(1, w - 0.5), Math.max(1, h - 0.5), r);
      } else {
        ctx.fillStyle = pal.light ? 'rgba(28,29,34,0.05)' : 'rgba(236,236,239,0.08)';
        fillRoundRect(ctx, x, y, w, h, r);
        ctx.strokeStyle = pal.light ? 'rgba(28,29,34,0.52)' : 'rgba(236,236,239,0.72)';
        ctx.lineWidth = 1.25;
        strokeRoundRect(ctx, x + 0.25, y + 0.25, Math.max(1, w - 0.5), Math.max(1, h - 0.5), r);
      }
      ctx.restore();
    };

    // 柱状图 220ms 平滑高度插值引擎（单维切换与纵轴重拉丝滑过渡）
    const stepBarMorph = (morphKey, targetArr, cv = null) => {
      if (!Array.isArray(targetArr) || !targetArr.length) return targetArr;
      if (prefersReducedMotionNow()) {
        st.barMorphs[morphKey] = { cur: targetArr.slice(), from: targetArr.slice(), to: targetArr.slice(), t0: 0 };
        return targetArr;
      }
      const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      let entry = st.barMorphs[morphKey];
      const sameLen = entry && Array.isArray(entry.to) && entry.to.length === targetArr.length;
      if (!sameLen) {
        st.barMorphs[morphKey] = { cur: targetArr.slice(), from: targetArr.slice(), to: targetArr.slice(), t0: 0 };
        return targetArr;
      }
      let targetChanged = false;
      for (let i = 0; i < targetArr.length; i++) {
        if (Math.abs((entry.to[i] || 0) - (targetArr[i] || 0)) > 0.35) {
          targetChanged = true;
          break;
        }
      }
      if (targetChanged) {
        entry.from = entry.cur.slice();
        entry.to = targetArr.slice();
        entry.t0 = now;
      }
      if (!entry.t0) {
        entry.cur = targetArr.slice();
        return entry.cur;
      }
      const rawT = clampNum((now - entry.t0) / 220, 0, 1);
      // cubic-bezier(0.23, 1, 0.32, 1) 近似阻尼缓动
      const ease = 1 - Math.pow(1 - rawT, 3.2);
      const out = new Array(targetArr.length);
      for (let i = 0; i < targetArr.length; i++) {
        const a = entry.from[i] || 0;
        const b = entry.to[i] || 0;
        out[i] = a + (b - a) * ease;
      }
      entry.cur = out;
      if (rawT >= 1) {
        entry.t0 = 0;
      } else if (cv && cv.isConnected) {
        scheduleSingleCanvasDraw(cv);
      }
      return out;
    };

    // 160ms cubic-bezier(0.23,1,0.32,1) 松手框选弹簧阻尼吸附插值
    const resolveSnappedRect = (cvKey, targetX1, targetX2, targetY1, targetY2, cv = null) => {
      const snap = st.brushSnap;
      if (!snap || snap.cvKey !== cvKey || prefersReducedMotionNow()) {
        return { x1: targetX1, x2: targetX2, y1: targetY1, y2: targetY2 };
      }
      const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const rawT = clampNum((now - snap.t0) / 160, 0, 1);
      const ease = 1 - Math.pow(1 - rawT, 3.4);
      const x1 = snap.fromX1 + (targetX1 - snap.fromX1) * ease;
      const x2 = snap.fromX2 + (targetX2 - snap.fromX2) * ease;
      const y1 = snap.fromY1 != null ? (snap.fromY1 + (targetY1 - snap.fromY1) * ease) : targetY1;
      const y2 = snap.fromY2 != null ? (snap.fromY2 + (targetY2 - snap.fromY2) * ease) : targetY2;
      if (rawT >= 1) {
        st.brushSnap = null;
      } else if (cv && cv.isConnected) {
        scheduleSingleCanvasDraw(cv);
      }
      return { x1, x2, y1, y2 };
    };

    const ensureFloatTipEl = () => {
      const root = qs('#fsp-root');
      if (!root) return null;
      let tip = qs('#fsp-ftip');
      if (!tip && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        tip = document.createElement('div');
        tip.id = 'fsp-ftip';
        tip.className = 'fsp-float-tip';
        tip.setAttribute('aria-hidden', 'true');
        root.appendChild(tip);
      }
      return tip;
    };

    const hideFloatTip = () => {
      st.activeTipCv = null;
      const tip = qs('#fsp-ftip');
      if (tip) {
        tip.classList.remove('fsp-on');
        tip._cachedW = 0;
        tip._cachedH = 0;
        tip._lastLeft = null;
        tip._lastTop = null;
      }
    };

    const showFloatTip = (cv, X, Y, lines) => {
      const root = qs('#fsp-root');
      const tip = ensureFloatTipEl();
      if (!root || !tip || !cv || !Array.isArray(lines) || !lines.length) return false;
      if (typeof cv.getBoundingClientRect !== 'function' || typeof root.getBoundingClientRect !== 'function') return false;
      const cvRect = cv.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      if (cvRect.width <= 0 || cvRect.height <= 0 || rootRect.width <= 0) return false;

      const html = lines.map((l, i) => `<div class="${i === 0 ? 'fsp-ft-l' : 'fsp-ft-s'}">${escHtml(l)}</div>`).join('');
      const htmlChanged = tip._lastHtml !== html;
      if (htmlChanged) {
        tip._lastHtml = html;
        tip.innerHTML = html;
      }
      if (!tip.classList.contains('fsp-on')) tip.classList.add('fsp-on');
      st.activeTipCv = cv;

      const rootW = Math.max(200, root.clientWidth || rootRect.width || 600);
      const rootH = Math.max(120, root.scrollHeight || root.clientHeight || rootRect.height || 600);
      if (htmlChanged || !tip._cachedW || !tip._cachedH) {
        tip._cachedW = Math.max(60, tip.offsetWidth || 160);
        tip._cachedH = Math.max(24, tip.offsetHeight || (lines.length * 15 + 10));
      }
      const tipW = tip._cachedW;
      const tipH = tip._cachedH;
      const localCvLeft = cvRect.left - rootRect.left;
      const localCvTop = cvRect.top - rootRect.top;
      const anchorX = localCvLeft + X;
      const anchorY = localCvTop + Y;

      let left = anchorX + 12;
      let top = anchorY - tipH / 2;
      if (cvRect.height < 68) {
        // 矮画布：置于画布上方或下方避免裁切与遮挡主体
        left = anchorX - tipW * 0.35;
        top = localCvTop - tipH - 6;
        const panelTopLocal = (getPanelEl()?.getBoundingClientRect?.().top ?? rootRect.top) - rootRect.top;
        if (top < Math.max(4, panelTopLocal + 4)) {
          top = localCvTop + cvRect.height + 6;
        }
      } else {
        if (left + tipW > rootW - 8) left = anchorX - tipW - 12;
      }
      left = clampNum(Math.round(left), 6, Math.max(6, rootW - tipW - 6));
      top = clampNum(Math.round(top), 4, Math.max(4, rootH - tipH - 4));
      if (tip._lastLeft !== left) {
        tip._lastLeft = left;
        tip.style.left = `${left}px`;
      }
      if (tip._lastTop !== top) {
        tip._lastTop = top;
        tip.style.top = `${top}px`;
      }
      return true;
    };

    const drawSelBox = (ctx, x1, x2, y0, bh, pal, cv = null) => {
      let rx1 = x1;
      let rx2 = x2;
      if (cv && cv.dataset?.fspV) {
        const sp = resolveSnappedRect(cv.dataset.fspV, x1, x2, y0, y0 + bh, cv);
        rx1 = sp.x1;
        rx2 = sp.x2;
      }
      if (rx2 - rx1 < 1.5) return;
      ctx.save();
      ctx.fillStyle = pal.selFill;
      fillRoundRect(ctx, rx1, y0, rx2 - rx1, bh, 2.5);
      ctx.strokeStyle = pal.selStroke;
      ctx.lineWidth = 1;
      strokeRoundRect(ctx, Math.round(rx1) + 0.5, y0 + 0.5, Math.max(1, Math.round(rx2 - rx1) - 1), Math.max(1, bh - 1), 2.5);
      ctx.restore();
    };

    const drawBrushBadge = (ctx, w, h, x, y, lbl, pal) => {
      if (!lbl || h < 12) return;
      ctx.save();
      ctx.font = '9px "Cascadia Mono", Consolas, monospace';
      const tw = Math.ceil(ctx.measureText(lbl).width) + 10;
      const th = 14;
      const bx = clampNum(x, 2, Math.max(2, w - tw - 2));
      const by = clampNum(y, 1, Math.max(1, h - th - 1));
      ctx.fillStyle = pal.tipBg;
      fillRoundRect(ctx, bx, by, tw, th, 4);
      ctx.strokeStyle = pal.selStroke;
      ctx.lineWidth = 1;
      strokeRoundRect(ctx, bx + 0.5, by + 0.5, tw - 1, th - 1, 4);
      drawText(ctx, lbl, bx + 5, by + 10, 'left', pal.tipText);
      ctx.restore();
    };

    const drawBrushOverlay = (ctx, h, cv, y0, y1, pal, opts = {}) => {
      if (!st.brush.on || st.brush.cv !== cv || !st.brush.moved) return;
      const mode = opts.mode || 'x';
      const cw = cv.clientWidth || opts.w || 300;
      const inkHandle = pal.light ? 'rgba(28,29,34,0.72)' : 'rgba(236,236,239,0.82)';
      ctx.save();
      if (mode === 'cells') {
        if (st.brush.lbl) {
          drawBrushBadge(ctx, cw, h, Math.min(st.brush.x0, st.brush.x1) + 4, Math.max(y0 + 2, Math.min(st.brush.y0, st.brush.y1) - 16), st.brush.lbl, pal);
        }
        ctx.restore();
        return;
      }
      if (mode === 'y') {
        const bx0 = opts.x0 != null ? opts.x0 : 0;
        const bx1 = opts.x1 != null ? opts.x1 : cw;
        const ya = clampNum(Math.min(st.brush.y0, st.brush.y1), y0, y1);
        const yb = clampNum(Math.max(st.brush.y0, st.brush.y1), y0, y1);
        const bh = Math.max(2, yb - ya);
        ctx.fillStyle = pal.selFill;
        fillRoundRect(ctx, bx0, ya, Math.max(2, bx1 - bx0), bh, 3);
        ctx.strokeStyle = pal.selStroke;
        ctx.lineWidth = 1;
        strokeRoundRect(ctx, bx0 + 0.5, ya + 0.5, Math.max(1, bx1 - bx0 - 1), Math.max(1, bh - 1), 3);
        const midX = (bx0 + bx1) * 0.5;
        const hw = Math.min(24, (bx1 - bx0) * 0.24);
        ctx.fillStyle = inkHandle;
        ctx.fillRect(midX - hw * 0.5, ya + 1.5, hw, 1.2);
        ctx.fillRect(midX - hw * 0.5, yb - 2.7, hw, 1.2);
        if (st.brush.lbl) drawBrushBadge(ctx, cw, h, bx0 + 4, ya + 4, st.brush.lbl, pal);
        ctx.restore();
        return;
      }
      if (mode === '2d') {
        const minX = opts.minX != null ? opts.minX : 0;
        const maxX = opts.maxX != null ? opts.maxX : cw;
        const a = clampNum(Math.min(st.brush.x0, st.brush.x1), minX, maxX);
        const b = clampNum(Math.max(st.brush.x0, st.brush.x1), minX, maxX);
        const ya = clampNum(Math.min(st.brush.y0, st.brush.y1), y0, y1);
        const yb = clampNum(Math.max(st.brush.y0, st.brush.y1), y0, y1);
        const rw = Math.max(2, b - a);
        const rh = Math.max(2, yb - ya);
        ctx.fillStyle = pal.selFill;
        fillRoundRect(ctx, a, ya, rw, rh, 3);
        ctx.strokeStyle = pal.selStroke;
        ctx.lineWidth = 1;
        strokeRoundRect(ctx, a + 0.5, ya + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1), 3);
        const arm = Math.min(6, rw * 0.35, rh * 0.35);
        if (arm >= 2) {
          ctx.strokeStyle = inkHandle;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(a + 1, ya + arm); ctx.lineTo(a + 1, ya + 1); ctx.lineTo(a + arm, ya + 1);
          ctx.moveTo(b - arm, ya + 1); ctx.lineTo(b - 1, ya + 1); ctx.lineTo(b - 1, ya + arm);
          ctx.moveTo(a + 1, yb - arm); ctx.lineTo(a + 1, yb - 1); ctx.lineTo(a + arm, yb - 1);
          ctx.moveTo(b - arm, yb - 1); ctx.lineTo(b - 1, yb - 1); ctx.lineTo(b - 1, yb - arm);
          ctx.stroke();
        }
        if (st.brush.lbl) drawBrushBadge(ctx, cw, h, a + 4, ya + 4, st.brush.lbl, pal);
        ctx.restore();
        return;
      }
      const minX = opts.minX != null ? opts.minX : 0;
      const maxX = opts.maxX != null ? opts.maxX : cw;
      const a = clampNum(Math.min(st.brush.x0, st.brush.x1), minX, maxX);
      const b = clampNum(Math.max(st.brush.x0, st.brush.x1), minX, maxX);
      const rw = Math.max(2, b - a);
      const rh = Math.max(2, y1 - y0);
      ctx.fillStyle = pal.selFill;
      fillRoundRect(ctx, a, y0, rw, rh, 3);
      ctx.strokeStyle = pal.selStroke;
      ctx.lineWidth = 1;
      strokeRoundRect(ctx, a + 0.5, y0 + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1), 3);
      const hh = Math.min(16, rh * 0.42);
      const cy = y0 + rh * 0.5;
      ctx.fillStyle = inkHandle;
      ctx.fillRect(a + 1.5, cy - hh * 0.5, 1.2, hh);
      ctx.fillRect(b - 2.7, cy - hh * 0.5, 1.2, hh);
      if (st.brush.lbl) drawBrushBadge(ctx, cw, h, a + 4, y0 + 3, st.brush.lbl, pal);
      ctx.restore();
    };

    const drawTip = (ctx, w, h, X, Y, lines, pal) => {
      ctx.font = '10px "Cascadia Mono", Consolas, monospace';
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
      const th = lines.length * 13 + 6;
      let bx = X + 10;
      if (bx + tw > w) bx = X - 10 - tw;
      bx = Math.max(0, bx);
      const by = clampNum(Y - th / 2, 0, Math.max(0, h - th));
      ctx.fillStyle = pal.tipBg;
      ctx.strokeStyle = pal.tipBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx + 0.5, by + 0.5, tw, th, 3);
      else ctx.rect(bx + 0.5, by + 0.5, tw, th);
      ctx.fill();
      ctx.stroke();
      lines.forEach((l, i) => drawText(ctx, l, bx + 6, by + 12 + i * 13, 'left', i ? pal.tipSub : pal.tipText));
    };

    let _currentDrawTipShown = false;
    const showCanvasTip = (ctx, w, h, cv, X, Y, lines, pal) => {
      _currentDrawTipShown = true;
      if (showFloatTip(cv, X, Y, lines)) return;
      drawTip(ctx, w, h, X, Y, lines, pal);
    };

    const drawReqBand = (ctx, y0, bh, x0, stepPx, per, gN, pal) => {
      const bd = getMatchState().bounds;
      const asc = getLedger().asc;
      if (!bd || bd.rMin == null || bd.rMax == null || !asc.length) return;
      const i1 = asc.findIndex((r) => r.n >= bd.rMin);
      if (i1 < 0) return;
      let i2 = -1;
      for (let i = asc.length - 1; i >= 0; i--) if (asc[i].n <= bd.rMax) { i2 = i; break; }
      if (i2 < i1) return;
      const k1 = Math.floor(i1 / per);
      const k2 = Math.min(gN - 1, Math.floor(i2 / per));
      drawSelBox(ctx, x0 + k1 * stepPx, x0 + (k2 + 1) * stepPx, y0, bh, pal);
    };

    const drawTimeBand = (ctx, bh, x0, pw, tStart, tEnd, pal) => {
      const bd = getMatchState().bounds;
      if (!bd || bd.tMin == null || bd.tMax == null || tEnd <= tStart) return;
      if (bd.tMax < tStart || bd.tMin > tEnd) return;
      const x1 = clampNum(x0 + ((bd.tMin - tStart) / (tEnd - tStart)) * pw, x0, x0 + pw);
      const x2 = clampNum(x0 + ((bd.tMax - tStart) / (tEnd - tStart)) * pw, x0, x0 + pw);
      drawSelBox(ctx, x1, x2, 0, bh, pal);
    };

    const measureAxisLeft = (ctx, labels, minPx, canvasW, pad = 10) => {
      let maxW = 0;
      for (const lbl of labels) {
        if (!lbl) continue;
        const mw = ctx.measureText(String(lbl)).width;
        if (mw > maxW) maxW = mw;
      }
      const cap = Math.max(minPx, Math.floor(canvasW * 0.32));
      return Math.min(cap, Math.max(minPx, Math.ceil(maxW) + pad));
    };

    const drawMemGrid = (ctx, X0, Y0, mw, mh, unit, rows, cv, pal) => {
      const ld = getLedger();
      const limitK = Math.max(16, Math.round(ld.contextLimit / 1000));
      const usedK = ld.contextUsed / 1000;
      const threshK = ld.compactThreshold / 1000;
      const nCells = Math.max(8, Math.ceil(limitK / unit));
      const cols = Math.ceil(nCells / rows);
      const cw = mw / cols;
      const ch = mh / rows;
      const gap = cw > 4 ? 1 : 0.5;
      const items = ld.contextStructure.items || [];
      const catRanges = [];
      let accK = 0;
      items.forEach((it, idx) => {
        const kVal = it.tokens / 1000;
        catRanges.push({ start: accK, end: accK + kVal, key: it.key, color: resolveCatColor(it.key, pal, idx) });
        accK += kVal;
      });
      const catForK = (k) => {
        for (const cr of catRanges) if (k >= cr.start && k < cr.end) return cr;
        return catRanges[catRanges.length - 1] || { key: 'dialogue', color: pal.user };
      };
      const mr = getScopeVal('mrange');
      const [mr0, mr1] = mr ? mr.split('-').map(Number) : [-1, -1];
      const ec = emk('cat');
      const dimA = getDimAlpha();
      const H = st.hover.cv === cv ? st.hover : null;
      let hit = null;

      // 多行网格连续折行框选区间计算
      const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
      let brushMinIdx = -1;
      let brushMaxIdx = -1;
      if (isBrushingHere) {
        const idxAt = (px, py) => {
          const c = clampNum(Math.floor(((px - X0) / Math.max(1, mw)) * cols), 0, cols - 1);
          const r = clampNum(Math.floor(((py - Y0) / Math.max(1, mh)) * rows), 0, rows - 1);
          return clampNum(r * cols + c, 0, nCells - 1);
        };
        const i0 = idxAt(st.brush.x0, st.brush.y0);
        const i1 = idxAt(st.brush.x1, st.brush.y1);
        brushMinIdx = Math.min(i0, i1);
        brushMaxIdx = Math.max(i0, i1);
      }

      const t = st.animSec || (Date.now() / 1000);
      const threshPulse = 0.5 + 0.5 * Math.sin(t * 2.8);
      const headPulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      const selCell = st.selectedMemCell;

      for (let i = 0; i < nCells; i++) {
        const r = Math.floor(i / cols);
        const q = i % cols;
        const X = X0 + q * cw;
        const Y = Y0 + r * ch;
        const k0 = i * unit;
        const k1 = k0 + unit;
        const inMr = Boolean(mr && k1 > mr0 && k0 < mr1);
        const inBrush = isBrushingHere && i >= brushMinIdx && i <= brushMaxIdx;
        const isThreshCell = k0 <= threshK && k1 > threshK;
        const cellW = Math.max(0.8, cw - gap);
        const cellH = Math.max(0.8, ch - gap);
        const isUsed = k0 < usedK;

        if (isUsed) {
          const cat = catForK(k0);
          const dim = isBrushingHere
            ? !inBrush
            : Boolean((ec && ec !== cat.key) || (mr && !inMr));
          ctx.fillStyle = hexToRgba(cat.color, dim ? Math.min(0.84, dimA) : 0.86);
          ctx.fillRect(X, Y, cellW, cellH);
        } else {
          ctx.fillStyle = isThreshCell ? pal.threshFill : pal.emptyCell;
          ctx.fillRect(X, Y, cellW, cellH);
          if (cw >= 5 && ch >= 5 && !isThreshCell) {
            ctx.strokeStyle = pal.emptyStroke;
            ctx.lineWidth = 0.5;
            ctx.strokeRect(X + 0.25, Y + 0.25, Math.max(0.5, cellW - 0.5), Math.max(0.5, cellH - 0.5));
          }
        }
        if (inBrush) {
          drawHighlightBox(ctx, X, Y, cellW, cellH, pal, { mode: 'brush', radius: 1 });
        } else if (inMr) {
          ctx.strokeStyle = pal.b;
          ctx.lineWidth = 1.15;
          ctx.strokeRect(X, Y, Math.max(1, cellW), Math.max(1, cellH));
        }
        if (!isBrushingHere && selCell && selCell.k0 === k0 && selCell.k1 === k1 && (ec === selCell.catKey || inMr)) {
          drawHighlightBox(ctx, X - 0.3, Y - 0.3, cellW + 0.6, cellH + 0.6, pal, { mode: 'selected', radius: 1.2 });
        }
        if (isThreshCell) {
          if (isUsed) {
            ctx.fillStyle = pal.threshFill;
            ctx.fillRect(X, Y, cellW, cellH);
          }
          ctx.fillStyle = hexToRgba(pal.x, 0.10 + 0.22 * threshPulse);
          ctx.fillRect(X, Y, cellW, cellH);
          ctx.strokeStyle = hexToRgba(pal.x, 0.58 + 0.36 * threshPulse);
          ctx.lineWidth = 1.05;
          ctx.strokeRect(X - 0.3, Y - 0.3, cellW + 0.6, cellH + 0.6);
        }
        if (isUsed && k1 >= usedK) {
          ctx.fillStyle = pal.light
            ? `rgba(37,99,235,${(0.14 + 0.22 * headPulse).toFixed(2)})`
            : `rgba(255,255,255,${(0.14 + 0.26 * headPulse).toFixed(2)})`;
          ctx.fillRect(X, Y, cellW, cellH);
          ctx.strokeStyle = pal.light
            ? `rgba(15,23,42,${(0.40 + 0.55 * headPulse).toFixed(2)})`
            : `rgba(255,255,255,${(0.40 + 0.60 * headPulse).toFixed(2)})`;
          ctx.lineWidth = 1.05;
          ctx.strokeRect(X - 0.3, Y - 0.3, cellW + 0.6, cellH + 0.6);
        }
        if (H && H.x >= X && H.x < X + cw && H.y >= Y && H.y < Y + ch) {
          hit = { i, k0, k1, X, Y, cellW, cellH, isThreshCell, cat: isUsed ? catForK(k0) : null };
        }
      }
      if (hit && hit.cat && !isBrushingHere) {
        drawHighlightBox(ctx, hit.X - 0.4, hit.Y - 0.4, hit.cellW + 0.8, hit.cellH + 0.8, pal, { mode: 'hover', radius: 1.2 });
      }
      return { hit, limitK, usedK, threshK, cols, rows, unit, X0, Y0, mw, mh, nCells };
    };

    /**
     * 克制实心锚点：去除外层发光光晕，保留清晰实心圆点与卡片底色细描边，仅保留克制透明度微呼吸（尊重 reduced-motion）
     */
    const drawGlowDot = (ctx, x, y, color, radius = 2.0, phaseOffset = 0, pal = null) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const tm = Number.isFinite(st.animSec) ? st.animSec : (Date.now() / 1000);
      const breath = prefersReducedMotionNow() ? 1 : (0.5 + 0.5 * Math.sin((tm + phaseOffset) * 2.6));
      const isLight = Boolean(pal?.light);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius + 0.6, 0, Math.PI * 2);
      ctx.fillStyle = pal?.cardBg || (isLight ? '#FCFCFD' : '#151517');
      ctx.fill();
      ctx.globalAlpha = 0.74 + 0.26 * breath;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    };

    /**
     * 进场与数据切换 480ms 从左至右平滑阻尼舒展（easeOutCubic）
     */
    const calcIntroGrowEase = (index, total) => {
      const nowPerf = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const elapsed = st.trendGrowStartAt > 0 ? Math.max(0, nowPerf - st.trendGrowStartAt) : 520;
      if (elapsed >= 480) return 1;
      const staggerMs = total > 1 ? (index / (total - 1)) * 180 : 0;
      const raw = clampNum((elapsed - staggerMs) / 300, 0, 1);
      return raw >= 1 ? 1 : (1 - Math.pow(1 - raw, 3));
    };

    // 双时钟解耦：墙上秒表时钟供「距上次请求」递增；时间轴偏移时钟在历史静置会话下恒为 0
    const getWallElapsedSec = () => {
      const elapsed = (Date.now() - (st.clockAnchorMs || Date.now())) / 1000;
      return Math.max(0, Number.isFinite(elapsed) ? elapsed : 0);
    };

    const getTimelineShiftSec = () => {
      const ld = getLedger();
      return ld.isTimelineLiveAnchored ? clampNum(getWallElapsedSec(), 0, 3600) : 0;
    };

    /**
     * 自适应执行轨迹时间窗（支持自动窗口 / 固定档位 / 全程 -1）
     */
    const resolveEffectiveTraceWinSec = (ld, iw = 480) => {
      const span = Number(ld?.sessionSpanSec || 0);
      if (st.traceWinSec === -1) {
        return Math.max(60, Math.ceil((span || 120) * 1.04));
      }
      if (st.traceWinSec > 0) {
        return st.traceWinSec;
      }
      const steps = Array.isArray(ld?.steps) ? ld.steps : [];
      if (!steps.length) {
        return Math.max(90, Math.round(Math.max(180, iw || 360) / 2));
      }
      if (span > 0 && span <= 2400) {
        return Math.max(90, Math.ceil(span * 1.04));
      }
      const sorted = [...steps].sort((a, b) => (b.endRelSec ?? b.relSec) - (a.endRelSec ?? a.relSec));
      const recent = sorted.slice(0, Math.min(steps.length, 96));
      let clusterSpan = 0;
      let prevStart = recent[0].relSec;
      const seenLanes = new Set();
      for (let i = 0; i < recent.length; i++) {
        const s = recent[i];
        const gap = Math.abs(prevStart - (s.endRelSec ?? s.relSec));
        if (i >= 16 && gap > 900) break;
        if (Math.abs(s.relSec) > 3600 && i >= 16) break;
        clusterSpan = Math.max(clusterSpan, Math.abs(s.relSec));
        seenLanes.add(s.lane);
        prevStart = s.relSec;
        if (i >= 48 && seenLanes.size >= 3 && clusterSpan >= 300) break;
      }
      const raw = Math.ceil(Math.max(clusterSpan, 180) * 1.06);
      return clampNum(raw, 180, 3600);
    };

    /**
     * 自适应示波器与子代理波形活跃簇窗口：紧贴最近连续活跃簇
     */
    const resolveEffectiveScopeWinSec = (ld) => {
      const asc = Array.isArray(ld?.asc) ? ld.asc : [];
      const samples = Array.isArray(ld?.flowSamples) ? ld.flowSamples : [];
      const span = Math.max(300, Number(ld?.sessionSpanSec || 1800));
      let recentSpan = 0;
      if (asc.length > 0) {
        const latestIdx = asc.length - 1;
        let clusterFirst = asc[latestIdx];
        let prevStart = (clusterFirst.relSec || 0) - Math.max(0.4, clusterFirst.totalDurationSec || clusterFirst.modelDurationSec || 1);
        let picked = 1;
        for (let i = latestIdx - 1; i >= Math.max(0, latestIdx - 24); i--) {
          const r = asc[i];
          const gap = Math.abs(prevStart - (r.relSec || 0));
          if (picked >= 6 && gap > 300) break;
          clusterFirst = r;
          prevStart = (r.relSec || 0) - Math.max(0.4, r.totalDurationSec || r.modelDurationSec || 1);
          picked += 1;
        }
        recentSpan = Math.abs(prevStart);
      } else if (samples.length > 0) {
        const idx = Math.max(0, samples.length - 60);
        recentSpan = Math.abs(samples[idx].relSec || 0);
      }
      if (recentSpan <= 180) return 180;
      return clampNum(Math.ceil(recentSpan * 1.08), 180, Math.min(2400, span));
    };

    const drawSparkPoints = (ctx, w, h, points, color, tStart, tEnd, fillAlpha, minVal, maxVal) => {
      const vis = points.filter((p) => p.t >= tStart - 2 && Number.isFinite(p.v));
      if (vis.length < 2 || tEnd <= tStart) return null;
      let lo = minVal != null ? minVal : fspArrMin(vis.map((p) => p.v));
      let hi = maxVal != null ? maxVal : fspArrMax(vis.map((p) => p.v));
      if (hi - lo < 1e-6) { hi += 1; lo = Math.max(0, lo - 1); }
      const X = (t) => clampNum((t - tStart) / (tEnd - tStart), 0, 1) * w;
      const Y = (v) => h - 2 - clampNum((v - lo) / (hi - lo), 0, 1) * (h - 5);
      const pts = [];
      ctx.beginPath();
      vis.forEach((p, idx) => {
        const px = X(p.t);
        const py = Y(p.v);
        pts.push([px, py, p]);
        if (idx) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.strokeStyle = hexToRgba(color, 0.94);
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      if (fillAlpha > 0) {
        ctx.lineTo(pts[pts.length - 1][0], h);
        ctx.lineTo(pts[0][0], h);
        ctx.closePath();
        if (typeof ctx.createLinearGradient === 'function') {
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, hexToRgba(color, Math.min(0.28, Math.max(fillAlpha, 0.22))));
          grad.addColorStop(1, hexToRgba(color, 0.02));
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = hexToRgba(color, fillAlpha);
        }
        ctx.fill();
      }
      const last = pts[pts.length - 1];
      return { x: last[0], y: last[1], v: vis[vis.length - 1].v, pts };
    };

    const drawAgentSpark = (agentIdx, ctx, w, h, cv, pal) => {
      const ld = getLedger();
      const ag = ld.agents[agentIdx];
      const isMini = cv.classList.contains('fsp-mini') || cv.classList.contains('fsp-ags');
      const win = resolveEffectiveScopeWinSec(ld);
      const shiftSec = getTimelineShiftSec();
      cv._brush = isMini ? null : { kind: 'time', x0: 0, pw: w, t0: -win, t1: 0 };
      cv._hit = ag && !isMini ? `agent:${ag.name}` : null;
      cv._hitShift = null;
      if (!isMini) drawTimeBand(ctx, h, 0, w, -win, 0, pal);
      if (!ag) {
        if (!isMini) drawBrushOverlay(ctx, h, cv, 0, h, pal);
        return;
      }
      const subReqs = ld.asc.filter((r) => r.agentName === ag.name);
      const col = ag.isMain ? pal.b : (agentIdx % 2 === 1 ? pal.inj : pal.t);
      const buckets = 28;
      const pts = [];
      for (let i = 0; i < buckets; i++) {
        const tA = -win + (i / buckets) * win;
        const tB = -win + ((i + 1) / buckets) * win;
        let act = 0;
        for (const r of subReqs) {
          const rEnd = r.relSec - shiftSec;
          const rStart = rEnd - Math.max(0.5, r.totalDurationSec || 1);
          if (rEnd >= tA && rStart <= tB) act += 1;
        }
        pts.push({ t: (tA + tB) * 0.5, v: act });
      }
      const endPt = drawSparkPoints(ctx, w, h, pts, col, -win, 0, 0.24, 0, Math.max(1, ...pts.map((p) => p.v)));
      if (endPt) {
        drawGlowDot(ctx, Math.min(w - 2.5, endPt.x), endPt.y, col, 1.8, agentIdx * 0.45, pal);
      }
      if (!isMini) drawBrushOverlay(ctx, h, cv, 0, h, pal);
    };

    const DRAWERS = {
      ctxmap(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const limitK = Math.max(16, Math.round(ld.contextLimit / 1000));
        const big = h >= 60;
        const med = h >= 22 && h < 60;
        const rows = big ? 8 : (med ? 2 : 1);
        const unit = Math.max(1, Math.round(limitK / (big ? 512 : (med ? 256 : 128))));
        let LW = 0;
        if (big) {
          ctx.font = '8px "Cascadia Mono", Consolas, monospace';
          const addrLabels = [];
          for (let r = 0; r < rows; r++) {
            const addr = Math.round(((r * limitK) / rows) * 1024);
            addrLabels.push(`0x${addr.toString(16).toUpperCase().padStart(5, '0')}`);
          }
          LW = measureAxisLeft(ctx, addrLabels, 42, w, 6);
          addrLabels.forEach((lbl, r) => drawText(ctx, lbl, 0, r * (h / rows) + 9, 'left', pal.sub));
        }
        cv._axisLeft = LW;
        const mw = Math.max(40, w - LW);
        const gridRes = drawMemGrid(ctx, LW, 0, mw, h, unit, rows, cv, pal);
        const { hit, cols, nCells } = gridRes;
        cv._brush = { kind: 'mem', x0: LW, y0: 0, pw: mw, ph: h, cols, rows, unit, nCells, limitK };
        cv._hit = hit?.cat ? `cat:${hit.cat.key}` : null;
        cv._hitShift = hit?.cat ? `mrange:${hit.k0}-${hit.k1}` : null;
        cv._hitMemCell = hit?.cat ? { k0: hit.k0, k1: hit.k1, catKey: hit.cat.key } : null;
        drawBrushOverlay(ctx, h, cv, 0, h, pal, { mode: 'cells' });
        const H = st.hover.cv === cv ? st.hover : null;
        if (hit && H && !(st.brush.on && st.brush.cv === cv)) {
          const lbl = hit.isThreshCell
            ? tr('fsp.mem.compactThreshold')
            : (hit.cat ? `${tr(`fsp.cat.${hit.cat.key}`)} · ${tr('fsp.mem.clickFocus')}` : tr('fsp.mem.free'));
          showCanvasTip(ctx, w, h, cv, H.x, h / 2, [`0x${(hit.k0 * 1024).toString(16).toUpperCase().padStart(5, '0')} · ${hit.k0}–${hit.k1}K`, lbl], pal);
        }
      },

      memmap(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const cs = ld.contextStructure;
        const limitK = Math.max(16, Math.round(ld.contextLimit / 1000));
        const usedK = ld.contextUsed / 1000;
        const remK = Math.max(0, (ld.compactThreshold - ld.contextUsed) / 1000);
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        if (sm) {
          const items = (cs.items || []).filter((it) => it.tokens > 0);
          let sx = 0;
          const denom = Math.max(1, ld.contextLimit);
          items.forEach((it, idx) => {
            const sw = Math.max(1, (it.tokens / denom) * w);
            ctx.fillStyle = resolveCatColor(it.key, pal, idx);
            ctx.fillRect(sx, 2, sw, Math.max(4, h - 4));
            sx += sw;
          });
          cv._brush = null;
          cv._hit = null;
          cv._hitShift = null;
          return;
        }

        const viewMode = st.cardViews['context-inspector'] || 'treemap';
        cv._ctxViewMode = viewMode;
        const big = h >= 90;
        const med = h >= 55 && h < 90;
        const top = 2;
        const rows = big ? 8 : (med ? 6 : 5);
        const unit = Math.max(1, Math.round(limitK / (big ? 512 : 256)));
        const nCells = Math.max(8, Math.ceil(limitK / unit));
        const cols = Math.ceil(nCells / rows);
        const X0 = 0;
        const mw = Math.max(36, w);
        const mh = Math.max(12, h - top);
        cv._axisLeft = 0;
        cv._brush = { kind: 'mem', x0: X0, y0: top, pw: mw, ph: mh, cols, rows, unit, nCells, limitK };
        cv._wizDrillNext = null;

        const items = (cs.items || []).filter((it) => Number(it?.tokens || 0) > 0);
        const ec = emk('cat');
        const dimA = getDimAlpha();
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);

        // 计算鼠标所在虚拟地址槽以保持 Shift+点击产出 mrange 100% 兼容
        let vk0 = 0;
        let vk1 = unit;
        if (H) {
          const vc = clampNum(Math.floor(((H.x - X0) / Math.max(1, mw)) * cols), 0, cols - 1);
          const vr = clampNum(Math.floor(((H.y - top) / Math.max(1, mh)) * rows), 0, rows - 1);
          const vi = clampNum(vr * cols + vc, 0, nCells - 1);
          vk0 = vi * unit;
          vk1 = vk0 + unit;
        }

        let hitCatKey = null;
        let hitAction = null;
        let hitTipLines = null;
        const fallbackCat = items[0]?.key || 'system';

        const clipCache = cv._clipCache || (cv._clipCache = new Map());
        if (clipCache.size > 256) clipCache.clear();
        const clipText = (str, maxPx) => {
          const s = String(str || '');
          const px = Math.floor(maxPx);
          if (px <= 12 || !s) return '';
          const ck = `${s}§${px}`;
          const hitC = clipCache.get(ck);
          if (hitC !== undefined) return hitC;
          let res = '';
          if (ctx.measureText(s).width <= px) {
            res = s;
          } else {
            let lo = 0; let hi = s.length;
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1;
              if (ctx.measureText(`${s.slice(0, mid)}…`).width <= px) lo = mid;
              else hi = mid - 1;
            }
            res = lo > 0 ? `${s.slice(0, lo)}…` : '';
          }
          clipCache.set(ck, res);
          return res;
        };

        if (viewMode === 'treemap') {
          const zones = buildCtxWizTree(cs, pal);
          const drill = Array.isArray(st.ctxDrillPath) ? st.ctxDrillPath : [];
          const dZone = drill[0] || '';
          const dCat = drill[1] || '';
          const dItem = drill[2] || '';
          const hitRects = [];

          const drawWizLeafAndSub = (rect, node, nextDrill, showSubGrid) => {
            const pad = 1.4;
            const rx = rect.x + pad;
            const ry = rect.y + pad;
            const rw = Math.max(1, rect.w - pad * 2);
            const rh = Math.max(1, rect.h - pad * 2);
            const isDim = Boolean(ec && node.catKey && ec !== node.catKey);
            ctx.fillStyle = hexToRgba(node.color, isDim ? Math.min(0.35, dimA) : (pal.light ? 0.18 : 0.22));
            fillRoundRect(ctx, rx, ry, rw, rh, 3);
            ctx.strokeStyle = hexToRgba(node.color, isDim ? 0.35 : 0.85);
            ctx.lineWidth = 1.1;
            strokeRoundRect(ctx, rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1), 3);

            const hasSub = showSubGrid && Array.isArray(node.children) && node.children.length > 0;
            const hdrH = (hasSub && rh >= 30 && rw >= 40) ? 17 : 0;
            if (hdrH > 0) {
              // 顶部 17px 标题头深色微衬 + 3px 内边距后递归绘制子格与孙格（WizTree 大框套中框、中框套小框）
              ctx.fillStyle = hexToRgba(node.color, isDim ? 0.18 : (pal.light ? 0.28 : 0.34));
              fillRoundRect(ctx, rx + 1, ry + 1, Math.max(1, rw - 2), hdrH - 1, 2);
              const subRects = squarifyRects(node.children, rx + 3, ry + hdrH + 1, Math.max(2, rw - 6), Math.max(2, rh - hdrH - 4));
              for (const sr of subRects) {
                const sx = sr.x + 0.8;
                const sy = sr.y + 0.8;
                const sw = Math.max(1, sr.w - 1.6);
                const sh = Math.max(1, sr.h - 1.6);
                ctx.fillStyle = hexToRgba(node.color, isDim ? 0.18 : (pal.light ? 0.34 : 0.42));
                fillRoundRect(ctx, sx, sy, sw, sh, 2);
                ctx.strokeStyle = pal.light ? 'rgba(255,255,255,0.78)' : 'rgba(12,13,16,0.76)';
                ctx.lineWidth = 0.9;
                strokeRoundRect(ctx, sx + 0.4, sy + 0.4, Math.max(0.5, sw - 0.8), Math.max(0.5, sh - 0.8), 2);

                const grandList = Array.isArray(sr.children) ? sr.children : null;
                const subHdr = (grandList && grandList.length > 0 && sw >= 48 && sh >= 30) ? 14 : 0;
                if (subHdr > 0) {
                  const gRects = squarifyRects(grandList, sx + 2, sy + subHdr, Math.max(2, sw - 4), Math.max(2, sh - subHdr - 2));
                  for (let gi = 0; gi < gRects.length; gi++) {
                    const gr = gRects[gi];
                    const gx = gr.x + 0.6;
                    const gy = gr.y + 0.6;
                    const gw = Math.max(0.8, gr.w - 1.2);
                    const gh = Math.max(0.8, gr.h - 1.2);
                    const shade = 0.50 + (gi % 3) * 0.11;
                    ctx.fillStyle = hexToRgba(node.color, isDim ? 0.16 : (pal.light ? shade * 0.82 : shade));
                    ctx.fillRect(gx, gy, gw, gh);
                    ctx.strokeStyle = pal.light ? 'rgba(255,255,255,0.72)' : 'rgba(10,11,14,0.78)';
                    ctx.lineWidth = 0.75;
                    ctx.strokeRect(gx + 0.35, gy + 0.35, Math.max(0.5, gw - 0.7), Math.max(0.5, gh - 0.7));
                    if (gw >= 38 && gh >= 12) {
                      ctx.font = '8px "Cascadia Mono", Consolas, monospace';
                      const gLbl = clipText(`${formatTokK(gr.val)}`, gw - 5);
                      if (gLbl) drawText(ctx, gLbl, gx + 2.5, gy + 9.5, 'left', pal.text);
                    }
                  }
                }

                if (sw >= 32 && sh >= 12) {
                  ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
                  const sTag = sw >= 74 ? `${sr.label} ${formatTokK(sr.val)}` : sr.label;
                  const subLbl = clipText(sTag, sw - 6);
                  if (subLbl) drawText(ctx, subLbl, sx + 3, sy + 10, 'left', pal.text);
                }
              }
            }

            if (rw >= 28 && rh >= 13) {
              ctx.font = '9.5px "Cascadia Mono", Consolas, monospace';
              const tag = rw >= 72 ? `${node.label} · ${formatTokK(node.val)}` : node.label;
              const txt = clipText(tag, rw - 8);
              if (txt) drawText(ctx, txt, rx + 4, ry + 12, 'left', pal.text);
              if (hdrH === 0 && rh >= 28 && rw >= 48) {
                ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
                drawText(ctx, formatTokK(node.val), rx + 4, ry + 23, 'left', pal.sub);
              }
            }
            hitRects.push({ x: rect.x, y: rect.y, w: rect.w, h: rect.h, node, nextDrill });
          };

          const activeZones = [zones.resident, zones.dynamic].filter((z) => z.tokens > 0);
          if (!dZone) {
            // 深度 0：全部上下文（分区外框 -> 分类格 -> WizTree 嵌套子条目小格子）
            const zInput = activeZones.map((z) => ({ val: z.tokens, z }));
            const zRects = squarifyRects(zInput, X0, top, mw, mh);
            for (const zr of zRects) {
              const z = zr.z;
              const zHdr = (zr.h >= 38 && activeZones.length > 1) ? 14 : 0;
              if (zHdr > 0) {
                ctx.fillStyle = pal.laneBg;
                fillRoundRect(ctx, zr.x + 0.5, zr.y + 0.5, Math.max(1, zr.w - 1), Math.max(1, zr.h - 1), 4);
                ctx.strokeStyle = pal.gridStrong;
                ctx.lineWidth = 1;
                strokeRoundRect(ctx, zr.x + 0.5, zr.y + 0.5, Math.max(1, zr.w - 1), Math.max(1, zr.h - 1), 4);
                ctx.font = '9px "Cascadia Mono", Consolas, monospace';
                const zTitle = clipText(`${z.label} · ${formatTokK(z.tokens)}`, zr.w - 10);
                if (zTitle) drawText(ctx, zTitle, zr.x + 5, zr.y + 10.5, 'left', pal.sub);
              }
              const cRects = squarifyRects(z.cats, zr.x + 1, zr.y + zHdr, Math.max(2, zr.w - 2), Math.max(2, zr.h - zHdr - 1));
              for (const cr of cRects) {
                const nextP = (activeZones.length === 1 || z.cats.length === 1) ? [z.id, cr.key] : [z.id];
                drawWizLeafAndSub(cr, { label: cr.label, val: cr.val, catKey: cr.key, color: cr.color, children: cr.children, action: `cat:${cr.key}` }, nextP, true);
              }
            }
          } else if (zones[dZone] && !dCat) {
            // 深度 1：分区内各分类格及嵌套子条目
            const z = zones[dZone];
            const cRects = squarifyRects(z.cats, X0, top, mw, mh);
            for (const cr of cRects) {
              drawWizLeafAndSub(cr, { label: cr.label, val: cr.val, catKey: cr.key, color: cr.color, children: cr.children, action: `cat:${cr.key}` }, [dZone, cr.key], true);
            }
          } else if (zones[dZone] && dCat && !dItem) {
            // 深度 2：具体分类下的全部子条目及嵌套内部构成子格
            const cObj = zones[dZone].cats.find((c) => c.key === dCat) || zones[dZone].cats[0];
            if (cObj) {
              const iRects = squarifyRects(cObj.children, X0, top, mw, mh);
              for (const ir of iRects) {
                drawWizLeafAndSub(ir, { label: ir.label, val: ir.val, catKey: cObj.key, color: cObj.color, children: ir.children, action: ir.action }, [dZone, cObj.key, ir.id], true);
              }
            }
          } else if (zones[dZone] && dCat && dItem) {
            // 深度 3：具体条目内部构成格
            const cObj = zones[dZone].cats.find((c) => c.key === dCat) || zones[dZone].cats[0];
            const iObj = cObj?.children?.find((ch) => ch.id === dItem) || cObj?.children?.[0];
            if (cObj && iObj) {
              const pay = Math.max(1, Math.round(iObj.val * 0.86));
              const ovh = Math.max(1, iObj.val - pay);
              const subParts = [
                { label: `${iObj.label} · ${tr('fsp.ctxDrill.subPayload')}`, val: pay, catKey: cObj.key, color: cObj.color, action: iObj.action },
                { label: tr('fsp.ctxDrill.subFormat'), val: ovh, catKey: cObj.key, color: hexToRgba(cObj.color, 0.72), action: iObj.action }
              ];
              const sRects = squarifyRects(subParts, X0, top, mw, mh);
              for (const sr of sRects) {
                drawWizLeafAndSub(sr, { label: sr.label, val: sr.val, catKey: cObj.key, color: cObj.color, action: sr.action }, [dZone, cObj.key, iObj.id], false);
              }
            }
          }

          if (H && !isBrushingHere) {
            for (const hr of hitRects) {
              if (H.x >= hr.x && H.x <= hr.x + hr.w && H.y >= hr.y && H.y <= hr.y + hr.h) {
                drawHighlightBox(ctx, hr.x + 0.5, hr.y + 0.5, Math.max(2, hr.w - 1), Math.max(2, hr.h - 1), pal, { mode: 'hover', radius: 3 });
                hitCatKey = hr.node.catKey || fallbackCat;
                hitAction = hr.node.action || `cat:${hitCatKey}`;
                cv._wizDrillNext = hr.nextDrill || null;
                const pctUsed = ld.contextUsed > 0 ? ((hr.node.val / ld.contextUsed) * 100).toFixed(1) : '0.0';
                hitTipLines = [
                  `${hr.node.label} · ${formatTokK(hr.node.val)} (${pctUsed}%)`,
                  tr('fsp.ctxDrill.hint')
                ];
                break;
              }
            }
          }
        } else if (viewMode === 'flame') {
          // 表现形式 2：分段条（总容量槽 + 常驻/动态层 + 分类分段带）
          const padX = 4;
          const barW = Math.max(20, mw - padX * 2);
          const denom = Math.max(1, ld.contextUsed);
          const rowH = Math.max(14, Math.min(28, Math.floor((mh - 18) / 3)));
          const yA = top + 4;
          const yB = yA + rowH + 5;
          const yC = yB + rowH + 5;
          // 第 1 条：已用 vs 上限
          ctx.fillStyle = pal.emptyCell;
          fillRoundRect(ctx, padX, yA, barW, rowH, 3);
          const usedW = clampNum(ld.contextUsed / Math.max(1, ld.contextLimit), 0, 1) * barW;
          ctx.fillStyle = hexToRgba(pal.genCobalt || pal.b, 0.55);
          fillRoundRect(ctx, padX, yA, Math.max(2, usedW), rowH, 3);
          const thX = padX + clampNum(ld.compactThreshold / Math.max(1, ld.contextLimit), 0, 1) * barW;
          ctx.fillStyle = pal.x;
          ctx.fillRect(Math.round(thX), yA - 1, 1.5, rowH + 2);
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          drawText(ctx, `${usedK.toFixed(1)}K / ${limitK}K · -${remK.toFixed(1)}K`, padX + 5, yA + rowH * 0.5 + 3, 'left', pal.text);
          // 第 2 条：常驻底座 vs 动态增长
          const resTok = cs.residentTokens || 0;
          const resW = clampNum(resTok / denom, 0, 1) * barW;
          ctx.fillStyle = hexToRgba(pal.sys, 0.65);
          fillRoundRect(ctx, padX, yB, Math.max(2, resW - 1), rowH, 3);
          ctx.fillStyle = hexToRgba(pal.t, 0.65);
          fillRoundRect(ctx, padX + resW + 1, yB, Math.max(2, barW - resW - 1), rowH, 3);
          if (resW > 64) drawText(ctx, `${tr('fsp.ctxDrill.resident')} ${formatTokK(resTok)}`, padX + 5, yB + rowH * 0.5 + 3, 'left', pal.text);
          if (barW - resW > 64) drawText(ctx, `${tr('fsp.ctxDrill.dynamic')} ${formatTokK(Math.max(0, ld.contextUsed - resTok))}`, padX + resW + 6, yB + rowH * 0.5 + 3, 'left', pal.text);
          // 第 3 条：各分类精细分段条
          let cx = padX;
          items.forEach((it, idx) => {
            const sw = Math.max(2, (it.tokens / denom) * barW);
            const col = resolveCatColor(it.key, pal, idx);
            ctx.fillStyle = hexToRgba(col, ec && ec !== it.key ? dimA : 0.86);
            ctx.fillRect(cx, yC, Math.max(1, sw - 1), rowH);
            if (sw >= 42) {
              const lbl = clipText(tr(`fsp.cat.${it.key}`), sw - 6);
              if (lbl) drawText(ctx, lbl, cx + 3, yC + rowH * 0.5 + 3, 'left', pal.barText || '#fff');
            }
            if (H && !isBrushingHere && H.x >= cx && H.x < cx + sw && H.y >= top) {
              hitCatKey = it.key;
              hitAction = `cat:${it.key}`;
              hitTipLines = [`${tr(`fsp.cat.${it.key}`)} · ${formatTokK(it.tokens)} (${it.pct.toFixed(1)}%)`];
              drawHighlightBox(ctx, cx, yC, Math.max(1, sw - 1), rowH, pal, { mode: 'hover', radius: 2 });
            }
            cx += sw;
          });
        } else if (viewMode === 'bars') {
          // 表现形式 3：分类榜（水平排行条 + 220ms 阻尼插值）
          const sorted = [...items].sort((a, b) => b.tokens - a.tokens);
          const maxVis = Math.max(3, Math.min(sorted.length, Math.floor(mh / 16)));
          const vis = sorted.slice(0, maxVis);
          const peak = Math.max(1, vis[0]?.tokens || 1);
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          const lw = measureAxisLeft(ctx, vis.map((x) => tr(`fsp.cat.${x.key}`)), 56, w, 8);
          const rw = 74;
          const bwMax = Math.max(24, mw - lw - rw - 6);
          const rh = mh / Math.max(1, vis.length);
          const targetWs = vis.map((it) => Math.max(3, (it.tokens / (peak / 0.92)) * bwMax));
          const morphedWs = stepBarMorph('ctxbars', targetWs, cv);
          vis.forEach((it, idx) => {
            const ry = top + idx * rh;
            const bh = Math.max(5, Math.min(14, rh - 4));
            const by = ry + (rh - bh) * 0.5;
            const col = resolveCatColor(it.key, pal, idx);
            const curW = Math.max(2, morphedWs[idx] ?? targetWs[idx]);
            drawText(ctx, clipText(tr(`fsp.cat.${it.key}`), lw - 6), lw - 6, ry + rh * 0.5 + 3, 'right', pal.text);
            ctx.fillStyle = pal.emptyCell;
            fillRoundRect(ctx, lw, by, bwMax, bh, 2.5);
            ctx.fillStyle = hexToRgba(col, ec && ec !== it.key ? dimA : 0.88);
            fillRoundRect(ctx, lw, by, curW, bh, 2.5);
            drawText(ctx, `${formatTokK(it.tokens)} ${it.pct.toFixed(0)}%`, mw - 3, ry + rh * 0.5 + 3, 'right', pal.sub);
            if (H && !isBrushingHere && H.y >= ry && H.y < ry + rh) {
              hitCatKey = it.key;
              hitAction = `cat:${it.key}`;
              hitTipLines = [`${tr(`fsp.cat.${it.key}`)} · ${formatTokK(it.tokens)} (${it.pct.toFixed(1)}%)`];
              drawHighlightBox(ctx, 0, ry + 0.5, mw, Math.max(4, rh - 1), pal, { mode: 'hover', radius: 2 });
            }
          });
        } else if (viewMode === 'sankey') {
          // 表现形式 4：流向图（总上下文 -> 常驻底座/动态增长 -> 具体分类贝塞尔丝带）
          const total = Math.max(1, items.reduce((s, x) => s + x.tokens, 0));
          const xL = 8; const xM = Math.round(mw * 0.36); const xR = Math.round(mw * 0.72);
          const nodeW = 8;
          const padY = 6;
          const availH = Math.max(24, mh - padY * 2);
          const resSum = items.filter((x) => x.resident).reduce((s, x) => s + x.tokens, 0);
          const dynSum = Math.max(0, total - resSum);
          ctx.fillStyle = pal.genCobalt || pal.b;
          fillRoundRect(ctx, xL, top + padY, nodeW, availH, 2);
          const resH = (resSum / total) * (availH - 6);
          const dynH = Math.max(4, availH - 6 - resH);
          const yRes = top + padY;
          const yDyn = yRes + resH + 6;
          if (resH > 1) { ctx.fillStyle = pal.sys; fillRoundRect(ctx, xM, yRes, nodeW, resH, 2); }
          if (dynH > 1) { ctx.fillStyle = pal.t; fillRoundRect(ctx, xM, yDyn, nodeW, dynH, 2); }

          const drawRibbon = (xa, ya, xb, yb, thick, col, alpha) => {
            if (thick < 0.6) return;
            const cpx = (xa + xb) * 0.5;
            ctx.save();
            ctx.fillStyle = hexToRgba(col, alpha);
            ctx.beginPath();
            ctx.moveTo(xa, ya);
            ctx.bezierCurveTo(cpx, ya, cpx, yb, xb, yb);
            ctx.lineTo(xb, yb + thick);
            ctx.bezierCurveTo(cpx, yb + thick, cpx, ya + thick, xa, ya + thick);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          };
          drawRibbon(xL + nodeW, top + padY, xM, yRes, resH, pal.sys, 0.24);
          drawRibbon(xL + nodeW, top + padY + resH, xM, yDyn, dynH, pal.t, 0.24);

          const ordered = [...items.filter((x) => x.resident), ...items.filter((x) => !x.resident)];
          const gapR = ordered.length > 1 ? Math.min(3, (availH * 0.16) / (ordered.length - 1)) : 0;
          const netR = Math.max(12, availH - gapR * Math.max(0, ordered.length - 1));
          let curR = top + padY;
          let curResOff = yRes;
          let curDynOff = yDyn;
          ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
          ordered.forEach((it, idx) => {
            const nh = Math.max(2, (it.tokens / total) * netR);
            const col = resolveCatColor(it.key, pal, idx);
            const srcY = it.resident ? curResOff : curDynOff;
            if (it.resident) curResOff += nh; else curDynOff += nh;
            drawRibbon(xM + nodeW, srcY, xR, curR, nh, col, ec && ec !== it.key ? 0.12 : 0.34);
            ctx.fillStyle = col;
            fillRoundRect(ctx, xR, curR, nodeW, nh, 2);
            if (nh >= 8) {
              drawText(ctx, clipText(`${tr(`fsp.cat.${it.key}`)} ${formatTokK(it.tokens)}`, mw - xR - nodeW - 8), xR + nodeW + 4, curR + nh * 0.5 + 3, 'left', pal.text);
            }
            if (H && !isBrushingHere && H.y >= curR - 1 && H.y <= curR + nh + 1) {
              hitCatKey = it.key;
              hitAction = `cat:${it.key}`;
              hitTipLines = [`${tr(`fsp.cat.${it.key}`)} · ${formatTokK(it.tokens)} (${it.pct.toFixed(1)}%)`];
            }
            curR += nh + gapR;
          });
          drawText(ctx, `${usedK.toFixed(1)}K`, xL + nodeW + 4, top + padY + 10, 'left', pal.text);
        } else {
          // 表现形式 5：占比环（居中 Donut Ring + 右侧高对比图例）
          const total = Math.max(1, items.reduce((s, x) => s + x.tokens, 0));
          const rOuter = Math.max(18, Math.min(mh * 0.44, mw * 0.18));
          const rInner = rOuter * 0.60;
          const cx = Math.min(mw * 0.28, rOuter + 18);
          const cy = top + mh * 0.5;
          let ang = -Math.PI * 0.5;
          items.forEach((it, idx) => {
            const sweep = (it.tokens / total) * Math.PI * 2;
            const col = resolveCatColor(it.key, pal, idx);
            ctx.beginPath();
            ctx.arc(cx, cy, rOuter, ang, ang + Math.max(0.01, sweep - 0.02));
            ctx.arc(cx, cy, rInner, ang + Math.max(0.01, sweep - 0.02), ang, true);
            ctx.closePath();
            ctx.fillStyle = hexToRgba(col, ec && ec !== it.key ? dimA : 0.90);
            ctx.fill();
            if (H && !isBrushingHere) {
              const dx = H.x - cx; const dy = H.y - cy;
              const dist = Math.hypot(dx, dy);
              let ha = Math.atan2(dy, dx);
              if (ha < -Math.PI * 0.5) ha += Math.PI * 2;
              if (dist >= rInner - 2 && dist <= rOuter + 4 && ha >= ang && ha < ang + sweep) {
                hitCatKey = it.key;
                hitAction = `cat:${it.key}`;
                hitTipLines = [`${tr(`fsp.cat.${it.key}`)} · ${formatTokK(it.tokens)} (${it.pct.toFixed(1)}%)`];
              }
            }
            ang += sweep;
          });
          ctx.font = '10px "Cascadia Mono", Consolas, monospace';
          const usedPctTxt = `${((ld.contextUsed / Math.max(1, ld.contextLimit)) * 100).toFixed(0)}%`;
          drawText(ctx, usedPctTxt, cx, cy + 3, 'center', pal.text);
          // 右侧分类图例列
          const legX = cx + rOuter + 18;
          const legW = Math.max(40, mw - legX - 4);
          const legCols = legW >= 220 ? 2 : 1;
          const colW = legW / legCols;
          const perCol = Math.ceil(items.length / legCols);
          const lrh = Math.min(18, mh / Math.max(1, perCol));
          ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
          items.forEach((it, idx) => {
            const cIdx = Math.floor(idx / perCol);
            const rIdx = idx % perCol;
            const lx = legX + cIdx * colW;
            const ly = top + 4 + rIdx * lrh;
            const col = resolveCatColor(it.key, pal, idx);
            ctx.fillStyle = col;
            fillRoundRect(ctx, lx, ly + 3, 6, 6, 1.5);
            drawText(ctx, clipText(`${tr(`fsp.cat.${it.key}`)} ${formatTokK(it.tokens)}`, colW - 14), lx + 10, ly + 9, 'left', pal.text);
            if (H && !isBrushingHere && H.x >= lx && H.x < lx + colW && H.y >= ly && H.y < ly + lrh) {
              hitCatKey = it.key;
              hitAction = `cat:${it.key}`;
              hitTipLines = [`${tr(`fsp.cat.${it.key}`)} · ${formatTokK(it.tokens)} (${it.pct.toFixed(1)}%)`];
            }
          });
        }

        const effCat = hitCatKey || fallbackCat;
        const memPulse = 0.5 + 0.5 * Math.sin((st.animSec || (Date.now() / 1000)) * 2.5);
        ctx.fillStyle = hexToRgba(pal.genCobalt || pal.b, 0.10 + 0.18 * memPulse);
        fillRoundRect(ctx, mw - 12, top + 2, 10, 8, 2);
        drawGlowDot(ctx, mw - 7, top + 6, pal.genCobalt || pal.b, 2.0, 0.35, pal);
        cv._hit = H ? (hitAction || `cat:${effCat}`) : null;
        cv._hitShift = H ? `mrange:${vk0}-${vk1}` : null;
        cv._hitMemCell = H ? { k0: vk0, k1: vk1, catKey: effCat } : null;
        if (isBrushingHere) {
          drawBrushOverlay(ctx, h, cv, top, h, pal, { mode: '2d', minX: X0, maxX: X0 + mw });
        } else if (hitTipLines && H) {
          showCanvasTip(ctx, w, h, cv, H.x, H.y, hitTipLines, pal);
        }
      },

      trend(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const asc = ld.asc;
        const layered = cv.dataset.fspLayered === '1';
        const limitTok = Math.max(1000, ld.contextLimit);
        const catItems = ld.contextStructure.items || [];
        const hasCatData = catItems.some((ci) => Number(ci?.tokens || 0) > 0);
        const catSum = Math.max(1, catItems.reduce((a, x) => a + (Number(x?.tokens || 0)), 0));
        const ec = emk('cat') || st.dimFocus['trend-pulse'] || '';
        const soloCatItem = (ec && ec !== 'all' && hasCatData) ? catItems.find((ci) => ci.key === ec) : null;
        const soloRatio = soloCatItem ? clampNum((Number(soloCatItem.tokens || 0)) / catSum, 0.01, 1) : 1;
        const reqCtxOf = (r) => {
          const direct = Number(r?.contextTokens || 0);
          if (direct > 0) return direct;
          return Math.max(0, Number(r?.freshInputTokens || 0) + Number(r?.cacheReadTokens || 0) + Number(r?.cacheWriteTokens || 0));
        };
        const maxBarCtx = asc.length ? fspArrMax(asc.map(reqCtxOf), 0) : 0;
        const axisTopTok = soloCatItem
          ? Math.max(1000, (maxBarCtx * soloRatio) / 0.90)
          : (maxBarCtx >= ld.compactThreshold * 0.82
            ? limitTok
            : Math.min(limitTok, Math.max(maxBarCtx * 1.15, limitTok * 0.18, 4000)));
        cv._trendAxisTopTok = axisTopTok;
        cv._trendSoloCat = soloCatItem ? soloCatItem.key : null;

        const ttftLbl = tr('fsp.col.ttft');
        const outLbl = tr('fsp.col.out');
        ctx.font = '10px "Cascadia Mono", Consolas, monospace';
        const x0 = measureAxisLeft(ctx, [formatTokK(axisTopTok), formatTokK(axisTopTok * 0.5), '0', ttftLbl, outLbl], 42, w, 10);
        cv._axisLeft = x0;
        const FW = w > 380 ? 74 : 0;
        const pw = Math.max(30, w - x0 - FW);
        const subH = h >= 210 ? 64 : 52;
        const H1 = Math.max(48, h - subH - 12);
        const yb = 6 + H1;
        const Yc = (tok) => yb - clampNum(tok / axisTopTok, 0, 1) * H1;

        for (const [frac, lbl] of [[1, formatTokK(axisTopTok)], [0.5, formatTokK(axisTopTok * 0.5)], [0, '0']]) {
          const y = 6 + H1 * (1 - frac);
          ctx.strokeStyle = frac === 1 ? pal.gridStrong : pal.grid;
          ctx.setLineDash(frac === 1 ? [3, 3] : []);
          ctx.beginPath();
          ctx.moveTo(x0, y + 0.5);
          ctx.lineTo(w, y + 0.5);
          ctx.stroke();
          drawText(ctx, lbl, x0 - 6, y + 4, 'right', pal.sub);
        }
        ctx.setLineDash([]);
        const t = st.animSec;
        const yT = Yc(ld.compactThreshold);
        if (!soloCatItem && axisTopTok >= ld.compactThreshold * 0.94) {
          ctx.strokeStyle = hexToRgba(pal.x, 0.58);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x0, yT + 0.5);
          ctx.lineTo(w, yT + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (!asc.length) {
          cv._brush = null;
          cv._hit = null;
          drawText(ctx, tr('fsp.emptyRequests'), x0 + pw / 2, yb / 2, 'center', pal.sub);
          return;
        }

        const n = asc.length;
        const isSingleReq = n === 1;
        const per = Math.max(1, Math.ceil(n / Math.max(12, pw / 4.5)));
        const gN = Math.ceil(n / per);
        const stepPx = pw / gN;
        const singleBw = isSingleReq ? Math.min(44, Math.max(20, Math.round(pw * 0.14))) : 0;
        const singleX = isSingleReq ? Math.round(x0 + Math.min(28, Math.max(8, (pw - singleBw) * 0.12))) : x0;
        cv._brush = { kind: 'req', x0, pw, st: stepPx, per };
        cv._hit = null;
        if (!isSingleReq) drawReqBand(ctx, 4, h - 16, x0, stepPx, per, gN, pal);

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        const hk = H && !isBrushingHere && H.x >= x0 && H.x < x0 + pw ? clampNum(Math.floor((H.x - x0) / stepPx), 0, gN - 1) : -1;

        const tY = yb + (subH >= 64 ? 24 : 20);
        const oY = yb + (subH >= 64 ? 46 : 40);
        const maxOut = Math.max(500, fspArrMax(asc.map((r) => r.outputTokens), 0));

        let lastTopX = x0;
        let lastTopY = yb;
        let nonZeroBars = 0;
        let minBarH = Infinity;
        let maxBarH = 0;
        let growComplete = true;

        // 预计算目标柱高并通过 220ms 阻尼插值过渡
        const sliceMeta = [];
        const targetBarHs = [];
        for (let k = 0; k < gN; k++) {
          const slice = asc.slice(k * per, k * per + per);
          const q = slice.reduce((best, r) => (reqCtxOf(r) > reqCtxOf(best) ? r : best), slice[0]);
          const qCtx = reqCtxOf(q);
          const effVal = soloCatItem ? (qCtx * soloRatio) : qCtx;
          const growEase = calcIntroGrowEase(k, gN);
          if (growEase < 0.999) growComplete = false;
          const rawHh = clampNum(effVal / Math.max(1, axisTopTok), 0, 1) * H1 * growEase;
          const hhTarget = effVal > 0 ? Math.max(isSingleReq ? 6 : 2, rawHh) : (isSingleReq ? 4 : 0);
          sliceMeta.push({ slice, q, qCtx, growEase });
          targetBarHs.push(hhTarget);
        }
        const morphedHs = stepBarMorph('trend', targetBarHs, cv);
        const soloCatIdx = soloCatItem ? catItems.findIndex((ci) => ci.key === soloCatItem.key) : -1;
        const soloCatCol = soloCatItem ? resolveCatColor(soloCatItem.key, pal, Math.max(0, soloCatIdx)) : null;

        for (let k = 0; k < gN; k++) {
          const { slice, q, qCtx, growEase } = sliceMeta[k];
          const xx = isSingleReq ? singleX : (x0 + k * stepPx);
          const bw = isSingleReq ? singleBw : Math.max(1.2, stepPx - 1.1);
          const hh = Math.max(0, morphedHs[k] ?? targetBarHs[k]);
          if (hh > 0.5) {
            nonZeroBars += 1;
            if (hh < minBarH) minBarH = hh;
            if (hh > maxBarH) maxBarH = hh;
          }
          const hn = Math.min(hh, Math.max(1, clampNum((q.freshInputTokens || 0) / Math.max(1, axisTopTok), 0, 1) * H1 * growEase));
          const inBrush = isBrushingHere && (xx + bw >= brA && xx <= brB);
          const okk = isBrushingHere ? inBrush : (!mm.on || slice.some((r) => mm.reqs.has(r.n)));
          const isLatest = k === gN - 1;
          const isSel = Boolean(st.selReqNum && slice.some((r) => r.n === st.selReqNum));
          const alpha = (okk ? 1 : (isBrushingHere ? 0.26 : dimA)) * (isLatest && ld.isLiveStreaming ? (0.78 + 0.22 * st.pulse) : 1);

          if (isSingleReq && hh > 1) {
            const bandTopY = Math.max(6, yb - hh);
            const grad = ctx.createLinearGradient(xx + bw, 0, x0 + pw, 0);
            grad.addColorStop(0, hexToRgba(soloCatCol || pal.b, pal.light ? 0.12 : 0.14));
            grad.addColorStop(1, hexToRgba(soloCatCol || pal.b, 0.02));
            ctx.fillStyle = grad;
            ctx.fillRect(xx + bw, bandTopY, Math.max(0, x0 + pw - (xx + bw)), yb - bandTopY);
            ctx.strokeStyle = hexToRgba(soloCatCol || pal.freshStrong, 0.46);
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(xx + bw, bandTopY + 0.5);
            ctx.lineTo(x0 + pw, bandTopY + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = '9px "Cascadia Mono", Consolas, monospace';
            const singleSummary = `R${q.n} · ${formatTokK(soloCatItem ? qCtx * soloRatio : qCtx)}`;
            drawText(ctx, singleSummary, Math.min(x0 + pw - 2, xx + bw + 8), Math.max(14, bandTopY - 4), 'left', pal.text);
          }

          if (k === hk) {
            ctx.fillStyle = pal.selFill;
            fillRoundRect(ctx, xx - 1.2, 4, bw + 2.4, h - 16, 2.5);
          }

          if (soloCatItem && soloCatCol) {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = soloCatCol;
            fillRoundRect(ctx, xx, yb - hh, bw, hh, Math.min(2, bw * 0.25));
          } else if (layered && hasCatData) {
            let curY = yb;
            catItems.forEach((ci, idx) => {
              const segH = hh * (ci.tokens / catSum);
              if (segH < 0.2) return;
              ctx.globalAlpha = alpha * (ec && ec !== ci.key ? dimA : 1);
              ctx.fillStyle = resolveCatColor(ci.key, pal, idx);
              ctx.fillRect(xx, curY - segH, bw, segH);
              curY -= segH;
            });
          } else {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = hexToRgba(pal.t, 0.88);
            ctx.fillRect(xx, yb - hh, bw, Math.max(0, hh - hn));
            ctx.fillStyle = pal.b;
            ctx.fillRect(xx, yb - hn, bw, hn);
          }

          ctx.globalAlpha = alpha;
          const ttH = q.ttftSec != null ? Math.min(subH >= 64 ? 20 : 16, q.ttftSec * 1.6) * growEase : 0;
          ctx.fillStyle = (q.ttftSec || 0) > 6 ? pal.warn : pal.sys;
          if (ttH > 0) ctx.fillRect(xx, tY - ttH, bw, ttH);

          const oH = Math.min(subH >= 64 ? 18 : 14, (q.outputTokens / maxOut) * (subH >= 64 ? 18 : 14)) * growEase;
          const thH = q.outputTokens > 0 ? oH * (q.thinkingTokens / q.outputTokens) : 0;
          ctx.fillStyle = pal.out;
          ctx.fillRect(xx, oY - oH, bw, Math.max(0, oH - thH));
          ctx.fillStyle = pal.p;
          if (thH > 0) ctx.fillRect(xx, oY - thH, bw, thH);
          ctx.globalAlpha = 1;

          if (isSel && !isBrushingHere) {
            drawHighlightBox(ctx, xx - 1, Math.max(4, yb - hh - 1), bw + 2, Math.max(6, hh + 2), pal, { mode: 'selected', radius: 2 });
          } else if (k === hk) {
            drawHighlightBox(ctx, xx - 1, Math.max(4, yb - hh - 1), bw + 2, Math.max(6, hh + 2), pal, { mode: 'hover', radius: 2 });
          } else if (inBrush && hh > 1) {
            drawHighlightBox(ctx, xx - 0.4, Math.max(4, yb - hh), bw + 0.8, Math.max(2, hh), pal, { mode: 'brush', radius: 1.5 });
          }

          if (isLatest) {
            lastTopX = xx + bw / 2;
            lastTopY = yb - hh;
          }
        }
        drawGlowDot(ctx, lastTopX, lastTopY, pal.freshStrong, 2.2, 0.2, pal);

        for (let i = 1; i < asc.length; i++) {
          if (asc[i].compactedFrom > 0) {
            const cx = x0 + Math.floor(i / per) * stepPx;
            ctx.strokeStyle = pal.text;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(cx + 0.5, 6);
            ctx.lineTo(cx + 0.5, yb);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        if (FW && asc.length >= 2) {
          const fx = x0 + pw + 4;
          const rec = asc.slice(-10);
          const deltas = [];
          for (let i = 1; i < rec.length; i++) {
            const d = rec[i].contextTokens - rec[i - 1].contextTokens;
            if (d > 0 && d < limitTok * 0.2) deltas.push(d);
          }
          const avgGrow = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
          ctx.fillStyle = pal.laneBg;
          ctx.fillRect(fx, 6, FW - 4, H1);
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          if (avgGrow > 0) {
            const remSteps = Math.max(0, Math.ceil((ld.compactThreshold - ld.contextUsed) / avgGrow));
            const bars = Math.min(remSteps, 6);
            const bw = (FW - 8) / Math.max(6, bars);
            const predAlpha = 0.35 + 0.25 * st.pulse;
            for (let i = 0; i < bars; i++) {
              const yy = Yc(Math.min(ld.compactThreshold, ld.contextUsed + avgGrow * (i + 1)));
              ctx.strokeStyle = hexToRgba(pal.t, predAlpha);
              ctx.setLineDash([2, 2]);
              ctx.lineDashOffset = -(t * 8);
              ctx.strokeRect(fx + 2 + i * bw + 0.5, yy + 0.5, Math.max(1, bw - 2), yb - yy);
            }
            ctx.setLineDash([]);
            ctx.lineDashOffset = 0;
            drawText(ctx, remSteps > 60 ? '>60' : `≈${remSteps}`, fx + (FW - 4) / 2, Math.max(16, yT + 12), 'center', remSteps < 10 ? pal.a : pal.text);
          }
          drawText(ctx, tr('fsp.trend.predict'), fx + (FW - 4) / 2, yb - 2, 'center', pal.sub);
        }

        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, ttftLbl, x0 - 6, tY - 2, 'right', pal.sub);
        drawText(ctx, outLbl, x0 - 6, oY - 2, 'right', pal.sub);
        if (isSingleReq) {
          // 单请求态严禁左右重复打印两个 R1：主柱、绿点、下方迷你柱与 R1 标签严格垂直对齐同一中心 X
          const singleCenterX = singleX + singleBw / 2;
          drawText(ctx, 'R1', singleCenterX, h - 2, 'center', pal.sub);
          cv._trendAxisLabels = ['R1'];
          cv._singleReqGeom = {
            centerX: singleCenterX,
            mainCenterX: singleCenterX,
            ttftCenterX: singleCenterX,
            outCenterX: singleCenterX,
            labelCenterX: singleCenterX,
            dotX: lastTopX
          };
        } else {
          drawText(ctx, 'R1', x0, h - 2, 'left', pal.sub);
          drawText(ctx, `R${asc.length}`, x0 + pw, h - 2, 'right', pal.sub);
          cv._trendAxisLabels = ['R1', `R${asc.length}`];
          cv._singleReqGeom = null;
        }
        cv._trendBarStats = {
          totalBars: gN,
          nonZeroBars,
          minBarH: Number.isFinite(minBarH) ? Number(minBarH.toFixed(1)) : 0,
          maxBarH: Number(maxBarH.toFixed(1)),
          hasCatData,
          growComplete
        };

        if (hk >= 0 && hk < gN && !isBrushingHere) {
          const slice = asc.slice(hk * per, hk * per + per);
          const q = slice[slice.length - 1];
          cv._hit = `req:${q.n}`;
          ctx.strokeStyle = pal.selStroke;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(x0 + hk * stepPx + stepPx / 2, 4);
          ctx.lineTo(x0 + hk * stepPx + stepPx / 2, h - 12);
          ctx.stroke();
          ctx.setLineDash([]);
          showCanvasTip(ctx, w, h, cv, H.x, Math.min(H.y, H1 / 2), [
            `R${q.n} · S${q.stepIndex}`,
            `${tr('fsp.col.ctx')} ${formatTokK(q.contextTokens)} · +${formatTokK(q.freshInputTokens)}`,
            `${ttftLbl} ${q.ttftSec != null ? `${q.ttftSec.toFixed(1)}s` : '—'} · ${outLbl} ${q.outputTokens}`
          ], pal);
        }
        drawBrushOverlay(ctx, h, cv, 4, h - 13, pal, { minX: x0, maxX: x0 + pw });
      },

      reqpulse(ctx, w, h, cv, pal) {
        const asc = getLedger().asc;
        ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
        const costLbl = tr('fsp.col.cost');
        const durLbl = tr('fsp.col.dur');

        // 统计正费用与正耗时有序序列用于抗离群双段比例映射与左侧基准刻度
        const posCosts = asc
          .map((r) => (r.isPriced && Number.isFinite(r.costUSD) && r.costUSD > 0 ? r.costUSD : 0))
          .filter((v) => v > 0)
          .sort((a, b) => a - b);
        const posDurs = asc
          .map((r) => (Number.isFinite(r.totalDurationSec) && r.totalDurationSec > 0 ? r.totalDurationSec : 0))
          .filter((v) => v > 0)
          .sort((a, b) => a - b);
        const p90C = computeSortedP90(posCosts);
        const maxC = posCosts.length ? posCosts[posCosts.length - 1] : 0;
        const hasCostOutlier = posCosts.length >= 4 && p90C > 0 && maxC > p90C * 1.4;
        const p90D = computeSortedP90(posDurs);
        const maxD = posDurs.length ? posDurs[posDurs.length - 1] : 0;
        const hasDurOutlier = posDurs.length >= 4 && p90D > 0 && maxD > p90D * 1.4;

        const showRefScale = h >= 52;
        const costRefStr = showRefScale && maxC > 0
          ? (hasCostOutlier ? `P90 $${p90C.toFixed(p90C >= 1 ? 1 : 2)}` : `$${maxC.toFixed(maxC >= 1 ? 1 : 2)}`)
          : '';
        const durRefStr = showRefScale && maxD > 0
          ? (hasDurOutlier ? `P90 ${p90D >= 10 ? Math.round(p90D) : p90D.toFixed(1)}s` : `${maxD >= 10 ? Math.round(maxD) : maxD.toFixed(1)}s`)
          : '';

        const axisLabels = [costLbl, durLbl, ...(costRefStr ? [costRefStr] : []), ...(durRefStr ? [durRefStr] : [])];
        const x0 = measureAxisLeft(ctx, axisLabels, showRefScale ? 44 : 36, w, 8);
        cv._axisLeft = x0;
        const pw = Math.max(24, w - x0 - 8);
        const mid = Math.floor(h * 0.50);
        const upMaxH = Math.max(6, mid - 3);
        const dnMaxH = Math.max(6, h - mid - 3);

        drawText(ctx, costLbl, x0 - 4, showRefScale ? 11 : 10, 'right', pal.g);
        drawText(ctx, durLbl, x0 - 4, mid + (showRefScale ? 11 : 10), 'right', pal.outStrong);
        if (showRefScale) {
          ctx.font = '7.5px "Cascadia Mono", Consolas, monospace';
          if (costRefStr) drawText(ctx, costRefStr, x0 - 4, Math.min(mid - 3, 21), 'right', hexToRgba(pal.sub, 0.78));
          if (durRefStr) drawText(ctx, durRefStr, x0 - 4, Math.min(h - 2, mid + 21), 'right', hexToRgba(pal.sub, 0.78));
        }
        ctx.fillStyle = pal.grid;
        ctx.fillRect(x0, mid, pw, 1);

        if (!asc.length) { cv._brush = null; cv._hit = null; cv._pulseGeom = null; return; }
        const isSinglePulse = asc.length === 1;
        const per = Math.max(1, Math.ceil(asc.length / Math.max(10, pw / 4.2)));
        const gN = Math.ceil(asc.length / per);
        const stepPx = pw / gN;
        cv._brush = { kind: 'req', x0, pw, st: stepPx, per };
        cv._hit = null;
        if (!isSinglePulse) drawReqBand(ctx, 1, h - 2, x0, stepPx, per, gN, pal);

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        const hk = H && !isBrushingHere && H.x >= x0 && H.x < x0 + pw ? clampNum(Math.floor((H.x - x0) / stepPx), 0, gN - 1) : -1;
        const bw = isSinglePulse ? Math.min(16, Math.max(10, Math.round(pw * 0.06))) : Math.max(1.5, Math.min(14, stepPx - (stepPx >= 5 ? 1.4 : 0.8)));
        const colPad = isSinglePulse ? Math.min(20, Math.max(6, Math.round(pw * 0.05))) : Math.max(0, (stepPx - bw) * 0.5);
        const barGeoms = [];

        let lastX = x0;
        let lastTopY = mid - 3;
        let lastBotY = mid + 4;
        let lastCostCol = pal.g;

        for (let k = 0; k < gN; k++) {
          const slice = asc.slice(k * per, k * per + per);
          const q = slice.reduce((best, r) => ((r.costUSD || 0) > (best.costUSD || 0) ? r : best), slice[0]);
          const xx = x0 + k * stepPx + colPad;
          const growEase = calcIntroGrowEase(k, gN);
          const inBrush = isBrushingHere && (xx + bw >= brA && xx <= brB);
          const okk = isBrushingHere ? inBrush : (!mm.macroOn || slice.some((r) => mm.parentReqs.has(r.n)));
          const isLatest = k === gN - 1;
          const isSel = Boolean(st.selReqNum && slice.some((r) => r.n === st.selReqNum));
          const isHov = k === hk;
          const hasSingleSel = Boolean(!isBrushingHere && !mm.macroOn && st.selReqNum);

          // 选定态 / 悬停态背景胶囊带
          if (isSel && !isBrushingHere) {
            ctx.fillStyle = hexToRgba(pal.out, pal.light ? 0.16 : 0.22);
            fillRoundRect(ctx, x0 + k * stepPx, 1, Math.max(bw + 2, stepPx), h - 2, 3);
          } else if (isHov) {
            ctx.fillStyle = pal.selFill;
            fillRoundRect(ctx, x0 + k * stepPx, 1, Math.max(bw + 1, stepPx), h - 2, 3);
          }

          const barBaseAlpha = okk ? (hasSingleSel && !isSel && !isHov ? Math.max(0.46, dimA) : 1) : (isBrushingHere ? 0.24 : dimA);
          ctx.globalAlpha = barBaseAlpha * (isLatest ? (0.84 + 0.16 * st.pulse) : 1);

          // 上半：费用双段自适应比例柱
          const isPricedPos = q.isPriced && Number.isFinite(q.costUSD) && q.costUSD > 0;
          const costRatio = isPricedPos ? computeRobustPulseRatio(q.costUSD, posCosts) : 0;
          const rawCh = isPricedPos ? Math.max(3, costRatio * upMaxH) : 2;
          const ch = rawCh * growEase;
          const costCol = isPricedPos ? (q.isFailed || q.cacheBreak ? pal.x : pal.g) : hexToRgba(pal.sub, 0.30);
          const costTopY = mid - ch - 1;
          ctx.fillStyle = costCol;
          if (bw >= 3 && ch >= 4) fillRoundRect(ctx, xx, costTopY, bw, ch, 1.2);
          else ctx.fillRect(xx, costTopY, bw, ch);

          // 离群费用峰值顶帽（cap mark）
          if (isPricedPos && hasCostOutlier && q.costUSD > p90C * 1.75 && ch >= 4) {
            ctx.fillStyle = pal.light ? '#0f172a' : 'rgba(255,255,255,0.92)';
            ctx.fillRect(xx, Math.max(1, costTopY - 0.5), bw, 1.5);
          }

          // 下半：耗时双段自适应比例柱
          const totDur = Number.isFinite(q.totalDurationSec) && q.totalDurationSec > 0 ? q.totalDurationSec : 0;
          const durRatio = totDur > 0 ? computeRobustPulseRatio(totDur, posDurs) : 0;
          const rawDh = totDur > 0 ? Math.max(3, durRatio * dnMaxH) : 1.5;
          const dh = rawDh * growEase;
          const denomDur = Math.max(0.1, totDur || 0.1);
          const th = dh * clampNum((q.ttftSec || 0) / denomDur, 0, 1);
          const oh = dh * clampNum(Math.max(0, (q.modelDurationSec || 0) - (q.ttftSec || 0)) / denomDur, 0, 1 - th / Math.max(1e-6, dh));
          const tlh = Math.max(0, dh - th - oh);
          ctx.fillStyle = pal.sys;
          if (th > 0.2) ctx.fillRect(xx, mid + 2, bw, th);
          ctx.fillStyle = pal.out;
          if (oh > 0.2) ctx.fillRect(xx, mid + 2 + th, bw, oh);
          ctx.fillStyle = pal.a;
          if (tlh > 0.2) ctx.fillRect(xx, mid + 2 + th + oh, bw, tlh);

          // 离群耗时峰值顶帽（cap mark）
          if (totDur > 0 && hasDurOutlier && totDur > p90D * 1.75 && dh >= 4) {
            ctx.fillStyle = pal.light ? '#0f172a' : 'rgba(255,255,255,0.92)';
            ctx.fillRect(xx, Math.min(h - 2, mid + 2 + dh - 1), bw, 1.5);
          }

          ctx.globalAlpha = 1;

          // 选中态 / 悬停态 / 框选预高亮边框
          const boxTop = Math.max(1, costTopY - 1);
          const boxBot = Math.min(h - 1, mid + 2 + dh + 1);
          if (isSel && !isBrushingHere) {
            drawHighlightBox(ctx, xx - 1, boxTop, bw + 2, Math.max(6, boxBot - boxTop), pal, { mode: 'selected', radius: 2 });
          } else if (isHov) {
            drawHighlightBox(ctx, xx - 0.8, boxTop, bw + 1.6, Math.max(6, boxBot - boxTop), pal, { mode: 'hover', radius: 2 });
          } else if (inBrush) {
            drawHighlightBox(ctx, xx - 0.5, boxTop, bw + 1, Math.max(4, boxBot - boxTop), pal, { mode: 'brush', radius: 1.5 });
          }

          barGeoms.push({ n: q.n, costUSD: q.costUSD, durSec: totDur, costPx: rawCh, durPx: rawDh, upMaxH, dnMaxH });

          if (isLatest) {
            lastX = xx + bw * 0.5;
            lastTopY = Math.max(3, costTopY);
            lastBotY = Math.min(h - 3, mid + 2 + dh);
            lastCostCol = isPricedPos ? costCol : pal.g;
          }
        }
        cv._pulseGeom = { h, mid, upMaxH, dnMaxH, bars: barGeoms, singleSummary: null };
        if (isSinglePulse && asc[0]) {
          const sq = asc[0];
          // 单请求绘制清晰水平虚线导轨 + 紧凑数值摘要，杜绝孤零零悬浮光点
          ctx.save();
          ctx.strokeStyle = hexToRgba(lastCostCol, 0.36);
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(lastX + 4, lastTopY + 0.5);
          ctx.lineTo(x0 + pw, lastTopY + 0.5);
          ctx.stroke();
          ctx.strokeStyle = hexToRgba(pal.out, 0.30);
          ctx.beginPath();
          ctx.moveTo(lastX + 4, lastBotY + 0.5);
          ctx.lineTo(x0 + pw, lastBotY + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          const costPart = sq.isPriced && Number.isFinite(sq.costUSD) ? formatUsd(sq.costUSD, 3) : tr('fsp.unpriced');
          const durPart = Number.isFinite(sq.totalDurationSec) && sq.totalDurationSec > 0 ? `${sq.totalDurationSec.toFixed(1)}s` : '';
          const summaryTxt = durPart ? `R${sq.n} · ${costPart} · ${durPart}` : `R${sq.n} · ${costPart}`;
          cv._pulseGeom.singleSummary = summaryTxt;
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          const lblX = Math.min(x0 + pw - 4, lastX + Math.max(12, bw * 0.5 + 8));
          drawText(ctx, summaryTxt, lblX, Math.max(11, Math.min(mid - 3, lastTopY + 3)), 'left', pal.text);
          ctx.restore();
        }
        drawGlowDot(ctx, lastX, lastTopY, lastCostCol, 1.8, 0.35, pal);
        drawGlowDot(ctx, lastX, lastBotY, pal.out, 1.6, 0.95, pal);

        if (hk >= 0 && hk < gN && !isBrushingHere) {
          const slice = asc.slice(hk * per, hk * per + per);
          const q = slice[slice.length - 1];
          cv._hit = `req:${q.n}`;
          const outSec = Math.max(0, (q.modelDurationSec || 0) - (q.ttftSec || 0));
          showCanvasTip(ctx, w, h, cv, H.x, h / 2, [
            `R${q.n} · ${q.isPriced ? formatUsd(q.costUSD, 3) : tr('fsp.unpriced')} · ${q.totalDurationSec.toFixed(1)}s`,
            `${tr('fsp.col.ttft')} ${(q.ttftSec || 0).toFixed(1)}s · ${tr('fsp.col.out')} ${outSec.toFixed(1)}s · ${tr('fsp.col.tool')} ${(q.toolDurationSec || 0).toFixed(1)}s`
          ], pal);
        }
        drawBrushOverlay(ctx, h, cv, 1, h - 1, pal, { minX: x0, maxX: x0 + pw });
      },

      trace(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const lanes = ['model', 'command', 'file', 'search', 'subagent', 'background'];
        const laneCols = [pal.b, pal.a, pal.t, pal.sys, pal.inj, pal.sys];
        const laneLabels = lanes.map((ln) => tr(`fsp.lane.${ln}`));
        ctx.font = '9.5px "Cascadia Mono", Consolas, monospace';
        const x0 = measureAxisLeft(ctx, laneLabels, 50, w, 10);
        cv._axisLeft = x0;
        const RM = w > 360 ? 44 : 0;
        const pw = Math.max(40, w - x0 - RM);
        const win = resolveEffectiveTraceWinSec(ld, w);
        const shiftSec = getTimelineShiftSec();
        const pps = pw / win;
        const xe = x0 + pw;
        const laneH = Math.max(17, Math.floor((h - 24) / 6));
        const barH = Math.max(11, laneH - 5);
        const botY = laneH * 6;
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        const brT0 = isBrushingHere ? (-win + clampNum((brA - x0) / Math.max(1, pw)) * win) : 0;
        const brT1 = isBrushingHere ? (-win + clampNum((brB - x0) / Math.max(1, pw)) * win) : 0;

        cv._brush = { kind: 'time', x0, pw, t0: -win, t1: 0 };
        laneLabels.forEach((lbl, idx) => {
          drawText(ctx, lbl, 0, barH + idx * laneH, 'left', pal.sub);
          ctx.fillStyle = pal.laneBg;
          ctx.fillRect(x0, 2 + idx * laneH, pw, barH);
        });
        drawTimeBand(ctx, botY, x0, pw, -win, 0, pal);

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const activeStepId = Number(getScopeVal('step') || 0);
        const busy = [0, 0, 0, 0, 0, 0];
        const lastLabelEndX = [-999, -999, -999, -999, -999, -999];
        let hitBar = null;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, 0, pw, h);
        ctx.clip();

        const orderedSteps = [...ld.steps].sort((a, b) => a.relSec - b.relSec || a.stepId - b.stepId);
        const visBars = [];
        const barsByLane = [[], [], [], [], [], []];
        let latestBar = null;
        for (const s of orderedSteps) {
          const laneIdx = Math.max(0, lanes.indexOf(s.lane));
          const startRel = s.relSec - shiftSec;
          const rawEndRel = s.endRelSec != null ? (s.endRelSec - shiftSec) : (startRel + Math.max(0.4, s.durationSec || 0.8));
          const endRel = Math.min(0, Math.max(startRel + 0.35, rawEndRel));
          if (endRel < -win || startRel > 0) continue;
          const x2 = Math.min(xe, xe + endRel * pps);
          const x1 = Math.max(x0, xe + startRel * pps);
          const barW = Math.max(2.2, x2 - x1);
          const barY = 2 + laneIdx * laneH;
          const inBrush = isBrushingHere && (endRel >= brT0 && startRel <= brT1);
          const okk = isBrushingHere ? inBrush : (!mm.on || mm.matchedSteps.has(s));
          busy[laneIdx] += Math.max(0, Math.min(endRel, 0) - Math.max(startRel, -win));
          const col = s.isFailed ? pal.x : laneCols[laneIdx];
          const bar = { s, laneIdx, x1, x2, endRel, barW, barY, okk, inBrush, col };
          visBars.push(bar);
          barsByLane[laneIdx].push(bar);
          if (!latestBar || endRel >= latestBar.endRel) latestBar = bar;
        }

        // Pass 1：绘制步骤条块及选中/框选高亮
        for (const b of visBars) {
          ctx.globalAlpha = (b.laneIdx > 3 ? 0.82 : 1) * (b.okk ? 1 : (isBrushingHere ? 0.25 : dimA));
          ctx.fillStyle = b.col;
          fillRoundRect(ctx, b.x1, b.barY, b.barW, barH, 2);
          const isRunningOrLatest = b === latestBar || b.s.status === 'running' || (ld.isLiveStreaming && b.laneIdx === 0 && b.endRel >= -2);
          if (isRunningOrLatest && b.okk) {
            ctx.strokeStyle = pal.light
              ? `rgba(15,23,42,${(0.28 + 0.36 * st.pulse).toFixed(2)})`
              : `rgba(255,255,255,${(0.30 + 0.48 * st.pulse).toFixed(2)})`;
            ctx.lineWidth = 1;
            ctx.strokeRect(b.x1 + 0.3, b.barY + 0.3, Math.max(1, b.barW - 0.6), Math.max(1, barH - 0.6));
            ctx.fillStyle = `rgba(255,255,255,${(0.32 + 0.48 * st.pulse).toFixed(2)})`;
            ctx.fillRect(Math.max(b.x1, b.x2 - 2.2), b.barY, 2.2, barH);
          }
          if (b.inBrush) {
            drawHighlightBox(ctx, b.x1, b.barY, b.barW, barH, pal, { mode: 'brush', radius: 2 });
          } else if (!isBrushingHere && activeStepId > 0 && b.s.stepId === activeStepId) {
            drawHighlightBox(ctx, b.x1 - 0.5, b.barY - 0.5, b.barW + 1, barH + 1, pal, { mode: 'selected', radius: 2 });
          }
          if (H && !isBrushingHere && H.x >= b.x1 && H.x <= b.x1 + b.barW && H.y >= b.barY && H.y <= b.barY + barH) {
            hitBar = b;
          }
        }
        ctx.globalAlpha = 1;
        if (hitBar) {
          drawHighlightBox(ctx, hitBar.x1 - 0.5, hitBar.barY - 0.5, hitBar.barW + 1, barH + 1, pal, { mode: 'hover', radius: 2 });
        }

        // Pass 2：按同泳道未被遮挡可见净宽绘制条内文字并做省略裁切
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        for (const b of visBars) {
          const laneList = barsByLane[b.laneIdx];
          const myIdx = laneList.indexOf(b);
          let unoccludedEndX = b.x2;
          let fullyCovered = false;
          for (let j = 0; j < laneList.length; j++) {
            if (j === myIdx) continue;
            const other = laneList[j];
            if (other.x1 > b.x1 + 1) {
              if (other.x1 < unoccludedEndX) unoccludedEndX = other.x1;
            } else if (j > myIdx && other.x2 > b.x1 + 4) {
              fullyCovered = true;
              break;
            }
          }
          if (fullyCovered) continue;
          const availW = unoccludedEndX - b.x1;
          if (availW >= 46 && b.x1 >= lastLabelEndX[b.laneIdx] + 4) {
            const linkedReq = b.s.lane === 'model' && b.s.reqNum != null ? reqByNum(b.s.reqNum) : null;
            const barLabelRaw = (linkedReq && linkedReq.modelShort) ? linkedReq.modelShort : b.s.summary;
            const maxTextW = Math.max(0, availW - 6);
            let lblTxt = String(barLabelRaw || '').trim();
            if (lblTxt.length > 22) lblTxt = `${lblTxt.slice(0, 21)}…`;
            if (ctx.measureText(lblTxt).width > maxTextW) {
              while (lblTxt.length > 1 && ctx.measureText(`${lblTxt}…`).width > maxTextW) {
                lblTxt = lblTxt.slice(0, -1);
              }
              lblTxt = lblTxt.length >= 1 ? `${lblTxt}…` : '';
            }
            if (lblTxt) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(b.x1 + 2, b.barY, Math.max(0, availW - 4), barH);
              ctx.clip();
              ctx.globalAlpha = b.okk ? 1 : 0.38;
              drawText(ctx, lblTxt, b.x1 + 3, barH - 1 + b.laneIdx * laneH, 'left', pal.barText);
              ctx.restore();
              lastLabelEndX[b.laneIdx] = b.x1 + availW;
            }
          }
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        ctx.fillStyle = hexToRgba(pal.b, 0.35 + 0.40 * st.pulse);
        ctx.fillRect(xe - 1, 0, 1.5, botY);

        if (RM) {
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          busy.forEach((v, i) => {
            const p = Math.min(100, (v / win) * 100);
            drawText(ctx, `${p.toFixed(0)}%`, w, barH + i * laneH, 'right', p > 50 ? pal.text : pal.sub);
            ctx.fillStyle = hexToRgba(laneCols[i], 0.68);
            ctx.fillRect(xe + 4, barH + 1 + i * laneH, ((RM - 6) * p) / 100, 1.8);
          });
        }
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        const anchorText = (ld.isTimelineLiveAnchored || (ld.idleSec ?? 0) < 60)
          ? tr('fsp.now')
          : formatClock(ld.timelineAnchorMs);
        drawText(ctx, `-${(win / 60).toFixed(1)}m`, x0, h - 3, 'left', pal.sub);
        drawText(ctx, anchorText, xe, h - 3, 'right', pal.sub);

        const hit = hitBar ? hitBar.s : null;
        cv._hit = hit ? `step:${hit.stepId}` : null;
        drawBrushOverlay(ctx, h, cv, 2, botY, pal, { minX: x0, maxX: xe });
        if (hit && !isBrushingHere) {
          showCanvasTip(ctx, w, h, cv, H.x, H.y, [
            `S${hit.stepId} · ${laneLabels[Math.max(0, lanes.indexOf(hit.lane))]}`,
            hit.summary.slice(0, 36),
            hit.durationSec != null ? `${hit.durationSec.toFixed(1)}s` : '—'
          ], pal);
        }
      },

      scope(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const samples = Array.isArray(ld.flowSamples) ? ld.flowSamples : [];
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        const tri = !sm && h >= 44;
        cv._scopeTri = tri;
        cv._scopeChannels = tri ? ['READ', 'OUT', '$/min'] : ['READ', 'OUT'];
        const t = st.animSec;
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        const pkRd = Math.max(100, fspArrMax(samples.map((s) => s.readRateTokSec || 0), 0));
        const pkOut = Math.max(40, fspArrMax(samples.map((s) => s.outRateTokSec || 0), 0));
        const pkBurn = Math.max(0.05, fspArrMax(samples.map((s) => s.costRateUsdMin || 0), 0));
        const ax = sm ? 0 : measureAxisLeft(ctx, ['READ', `${formatTokK(pkRd)}/s`, 'OUT', `${Math.round(pkOut)}t/s`, ...(tri ? ['$/min', `$${pkBurn.toFixed(2)}`] : [])], 38, w, 8);
        cv._axisLeft = ax;
        const pw = Math.max(24, w - ax);
        const shiftSec = getTimelineShiftSec();
        const win = resolveEffectiveScopeWinSec(ld);
        const tStart = -win;
        const tEnd = 0;
        const footH = !sm && h >= 50 ? 9 : 0;
        const usableH = Math.max(14, h - footH);
        const ch = sm ? usableH : (tri ? (usableH - 6) / 3 : (usableH - 4) / 2);
        const y1 = sm ? 0 : 1;
        const y2 = sm ? 0 : ch + 3;
        const y3 = tri ? ch * 2 + 5 : 0;

        cv._brush = sm ? null : { kind: 'time', x0: ax, pw, t0: tStart, t1: tEnd };
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;

        if (!sm) {
          drawTimeBand(ctx, usableH, ax, pw, tStart, tEnd, pal);
          const gridStepSec = win <= 240 ? 15 : (win <= 900 ? 60 : (win <= 2400 ? 180 : 300));
          const phase = shiftSec % gridStepSec;
          for (let gSec = -win + (gridStepSec - phase); gSec <= 0; gSec += gridStepSec) {
            const gx = ax + clampNum((gSec - tStart) / win, 0, 1) * pw;
            if (gx >= ax && gx <= w) {
              ctx.fillStyle = pal.grid;
              ctx.fillRect(Math.round(gx), 0, 1, usableH);
            }
          }
          ctx.fillStyle = pal.grid;
          ctx.fillRect(ax, y2 - 1.5, pw, 1);
          if (tri) ctx.fillRect(ax, y3 - 1.5, pw, 1);
        }

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const X = (rel) => ax + clampNum((rel - tStart) / Math.max(1, tEnd - tStart), 0, 1) * pw;
        const visSamples = samples.filter((s) => (s.relSec - shiftSec) >= tStart - 2);
        const barW = Math.max(2.0, Math.min(4.8, pw / Math.max(28, visSamples.length * 0.65)));
        const latestReqNum = visSamples.length ? visSamples[visSamples.length - 1].reqNum : null;
        const rdBreath = 0.5 + 0.5 * Math.sin(t * 2.5);
        const outBreath = 0.5 + 0.5 * Math.sin(t * 2.5 + 0.9);
        const burnBreath = 0.5 + 0.5 * Math.sin(t * 2.5 + 1.8);
        let tipRd = null;
        let tipOut = null;
        let tipBurn = null;
        const plottedSamples = [];

        for (let si = 0; si < visSamples.length; si++) {
          const s = visSamples[si];
          const shiftedRel = s.relSec - shiftSec;
          const xx = X(shiftedRel);
          if (xx < ax) continue;
          const inBrush = isBrushingHere && (xx + barW >= brA && xx <= brB);
          const okk = isBrushingHere ? inBrush : (!mm.on || mm.reqs.has(s.reqNum));
          const growEase = calcIntroGrowEase(si, visSamples.length);
          const isFrontier = latestReqNum != null && s.reqNum === latestReqNum;
          const isSel = Boolean(!sm && !isBrushingHere && st.selReqNum && s.reqNum === st.selReqNum);
          ctx.globalAlpha = okk ? (isFrontier ? (0.82 + 0.18 * st.pulse) : 0.88) : (isBrushingHere ? 0.22 : dimA);

          let rdY = null; let outY = null; let burnY = null;
          if (s.readRateTokSec > 0) {
            const amp = isFrontier ? (0.94 + 0.08 * rdBreath) : 1;
            const hh = Math.max(2, Math.min(ch - 1, Math.sqrt(clampNum(s.readRateTokSec / pkRd, 0, 1)) * (ch - 2) * amp * growEase));
            ctx.fillStyle = pal.t;
            ctx.fillRect(xx, y1 + ch - hh, barW, hh);
            rdY = y1 + ch - hh;
            tipRd = { x: xx + barW * 0.5, y: rdY };
          }
          if (s.outRateTokSec > 0) {
            const amp = isFrontier ? (0.94 + 0.08 * outBreath) : 1;
            const hh = Math.max(2, Math.min(ch - 1, clampNum(s.outRateTokSec / pkOut, 0, 1) * (ch - 2) * amp * growEase));
            ctx.fillStyle = pal.out;
            ctx.fillRect(xx, sm ? usableH - hh : y2 + ch - hh, barW, hh);
            outY = (sm ? usableH : y2 + ch) - hh;
            tipOut = { x: xx + barW * 0.5, y: outY };
          }
          if (tri && s.costRateUsdMin > 0) {
            const amp = isFrontier ? (0.94 + 0.08 * burnBreath) : 1;
            const hh = Math.max(2, Math.min(ch - 1, clampNum(s.costRateUsdMin / pkBurn, 0, 1) * (ch - 2) * amp * growEase));
            ctx.fillStyle = pal.g;
            ctx.fillRect(xx, y3 + ch - hh, barW, hh);
            burnY = y3 + ch - hh;
            tipBurn = { x: xx + barW * 0.5, y: burnY };
          }
          ctx.globalAlpha = 1;
          if (isSel) {
            drawHighlightBox(ctx, xx - 1, 1, barW + 2, usableH - 2, pal, { mode: 'selected', radius: 2 });
          }
          plottedSamples.push({ s, cx: xx + barW * 0.5, rdY, outY, burnY });
        }
        ctx.globalAlpha = 1;

        if (!sm) {
          drawGlowDot(ctx, Math.min(w - 3, tipRd ? tipRd.x : w - 3), tipRd ? tipRd.y : (y1 + ch - 2), pal.t, 1.6, 0.0, pal);
          drawGlowDot(ctx, Math.min(w - 3, tipOut ? tipOut.x : w - 3), tipOut ? tipOut.y : (y2 + ch - 2), pal.out, 1.6, 0.7, pal);
          if (tri) drawGlowDot(ctx, Math.min(w - 3, tipBurn ? tipBurn.x : w - 3), tipBurn ? tipBurn.y : (y3 + ch - 2), pal.g, 1.6, 1.4, pal);
        }
        if (sm) { cv._hit = null; return; }

        const rdVals = visSamples.map((s) => s.readRateTokSec || 0).filter((v) => v > 0);
        const outVals = visSamples.map((s) => s.outRateTokSec || 0).filter((v) => v > 0);
        const burnVals = visSamples.map((s) => s.costRateUsdMin || 0).filter((v) => v > 0);
        const avgRd = rdVals.length ? rdVals.reduce((a, b) => a + b, 0) / rdVals.length : 0;
        const avgOut = outVals.length ? outVals.reduce((a, b) => a + b, 0) / outVals.length : 0;
        const avgBurn = burnVals.length ? burnVals.reduce((a, b) => a + b, 0) / burnVals.length : 0;
        const lastRd = rdVals.length ? rdVals[rdVals.length - 1] : 0;
        const lastOut = outVals.length ? outVals[outVals.length - 1] : 0;
        const lastBurn = burnVals.length ? burnVals[burnVals.length - 1] : 0;
        const twoLineAxis = ch >= 15.5;
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        if (twoLineAxis) {
          drawText(ctx, 'READ', 0, y1 + 7, 'left', pal.t);
          drawText(ctx, `${formatTokK(pkRd)}/s`, 0, y1 + 15, 'left', pal.sub);
          drawText(ctx, 'OUT', 0, y2 + 7, 'left', pal.outStrong);
          drawText(ctx, `${Math.round(pkOut)}t/s`, 0, y2 + 15, 'left', pal.sub);
        } else {
          drawText(ctx, 'READ', 0, y1 + ch * 0.5 + 3, 'left', pal.t);
          drawText(ctx, 'OUT', 0, y2 + ch * 0.5 + 3, 'left', pal.outStrong);
        }
        const drawRightBadge = (txt, baselineY, color) => {
          const tw = Math.ceil(ctx.measureText(txt).width) + 6;
          ctx.fillStyle = pal.badgeBg || pal.tipBg;
          ctx.fillRect(w - tw - 1, baselineY - 8, tw, 10);
          drawText(ctx, txt, w - 3, baselineY, 'right', color);
        };
        const showAvg = w >= 290;
        drawRightBadge(lastRd > 0 ? (showAvg && avgRd > 0 ? `μ${formatTokK(avgRd)} · ${formatTokK(lastRd)}/s` : `${formatTokK(lastRd)}/s`) : '—', y1 + 8.5, pal.text);
        drawRightBadge(lastOut > 0 ? (showAvg && avgOut > 0 ? `μ${Math.round(avgOut)} · ${Math.round(lastOut)}t/s` : `${Math.round(lastOut)} t/s`) : '—', y2 + 8.5, pal.text);
        if (tri) {
          if (twoLineAxis) {
            drawText(ctx, '$/min', 0, y3 + 7, 'left', pal.g);
            drawText(ctx, `$${pkBurn.toFixed(2)}`, 0, y3 + 15, 'left', pal.sub);
          } else {
            drawText(ctx, '$/min', 0, y3 + ch * 0.5 + 3, 'left', pal.g);
          }
          drawRightBadge(lastBurn > 0 ? (showAvg && avgBurn > 0 ? `μ$${avgBurn.toFixed(2)} · $${lastBurn.toFixed(2)}/m` : `$${lastBurn.toFixed(2)}/m`) : '—', y3 + 8.5, pal.g);
        }
        if (footH > 0) {
          const anchorText = (ld.isTimelineLiveAnchored || (ld.idleSec ?? 0) < 60)
            ? tr('fsp.now')
            : formatClock(ld.timelineAnchorMs);
          ctx.font = '8px "Cascadia Mono", Consolas, monospace';
          drawText(ctx, win >= 60 ? `-${(win / 60).toFixed(1)}m` : `-${win}s`, ax, h - 1, 'left', pal.sub);
          drawText(ctx, anchorText, w - 2, h - 1, 'right', pal.sub);
        }

        const H = st.hover.cv === cv ? st.hover : null;
        cv._hit = null;
        if (H && !isBrushingHere) {
          if (H.x <= ax && H.y <= usableH) {
            const chanY = tri && H.y >= y3 ? y3 : (H.y < y2 ? y1 : y2);
            drawHighlightBox(ctx, 0, chanY, Math.max(12, ax - 3), ch, pal, { mode: 'hover', radius: 2.5 });
            cv._hit = tri && H.y >= y3 ? 'tok:cost' : (H.y < y2 ? 'tok:cache' : 'tok:out');
          } else if (H.x > ax && plottedSamples.length) {
            let near = plottedSamples[0];
            let bestDx = Math.abs(near.cx - H.x);
            for (let i = 1; i < plottedSamples.length; i++) {
              const dx = Math.abs(plottedSamples[i].cx - H.x);
              if (dx < bestDx) { bestDx = dx; near = plottedSamples[i]; }
            }
            if (bestDx <= 18) {
              cv._hit = near.s.reqNum != null ? `req:${near.s.reqNum}` : (tri && H.y >= y3 ? 'tok:cost' : (H.y < y2 ? 'tok:cache' : 'tok:out'));
              ctx.strokeStyle = pal.selStroke;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(Math.round(near.cx) + 0.5, 0);
              ctx.lineTo(Math.round(near.cx) + 0.5, usableH);
              ctx.stroke();
              ctx.setLineDash([]);
              // 三通道高亮采样圆点
              const drawSampleRing = (sx, sy, col) => {
                if (sy == null) return;
                ctx.save();
                ctx.beginPath();
                ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
                ctx.fillStyle = pal.tipBg;
                ctx.fill();
                ctx.strokeStyle = pal.light ? col : '#ffffff';
                ctx.lineWidth = 1.4;
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
                ctx.fillStyle = col;
                ctx.fill();
                ctx.restore();
              };
              drawSampleRing(near.cx, near.rdY, pal.t);
              drawSampleRing(near.cx, near.outY, pal.out);
              if (tri) drawSampleRing(near.cx, near.burnY, pal.g);
              showCanvasTip(ctx, w, h, cv, near.cx, usableH / 2, [
                `R${near.s.reqNum} · ${formatRelSec(near.s.relSec, tr('fsp.now'))}`,
                `READ ${formatTokK(near.s.readRateTokSec)}/s · OUT ${Math.round(near.s.outRateTokSec)} t/s`,
                `$/min $${(near.s.costRateUsdMin || 0).toFixed(3)}`
              ], pal);
            }
          }
        }
        drawBrushOverlay(ctx, h, cv, 0, usableH, pal, { minX: ax, maxX: w });
      },

      tokbars(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const asc = ld.asc;
        if (!asc.length) { cv._brush = null; cv._hit = null; return; }
        const tokScopeVal = getScopeVal('tok');
        const validDims = ['fresh', 'cache_write', 'cache', 'out', 'thinking'];
        const soloKey = st.dimFocus['token-breakdown'] || (validDims.includes(tokScopeVal) ? tokScopeVal : '');
        const dimColorOf = (k) => (k === 'fresh' ? pal.b : (k === 'cache_write' ? pal.cw : (k === 'cache' ? pal.t : (k === 'out' ? pal.out : pal.p))));
        const dimLabelOf = (k) => tr(k === 'fresh' ? 'fsp.tok.freshShort' : (k === 'cache_write' ? 'fsp.tok.cacheWriteShort' : (k === 'cache' ? 'fsp.tok.cacheReadShort' : (k === 'out' ? 'fsp.tok.regularOutShort' : 'fsp.tok.thinkingShort'))));
        const valOf = (r, k) => {
          if (k === 'fresh') return Number(r.freshInputTokens || 0);
          if (k === 'cache_write') return Number(r.cacheWriteTokens || 0);
          if (k === 'cache') return Number(r.cacheReadTokens || 0);
          if (k === 'out') return Math.max(0, Number(r.outputTokens || 0) - Number(r.thinkingTokens || 0));
          if (k === 'thinking') return Number(r.thinkingTokens || 0);
          return 0;
        };
        const totalOf = (r) => validDims.reduce((acc, k) => acc + valOf(r, k), 0);

        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        const rawPeak = fspArrMax(asc.map((r) => (soloKey ? valOf(r, soloKey) : totalOf(r))), 0);
        const yMax = Math.max(100, rawPeak > 0 ? (rawPeak / 0.90) : 1000);
        cv._tokbarsYMax = yMax;
        cv._tokbarsSolo = soloKey || null;

        const x0 = measureAxisLeft(ctx, [formatTokK(yMax), formatTokK(yMax * 0.5), '0'], 36, w, 6);
        cv._axisLeft = x0;
        const pw = Math.max(24, w - x0 - 4);
        const topY = 5;
        const botY = Math.max(16, h - 11);
        const plotH = Math.max(10, botY - topY);

        for (const [frac, lbl] of [[1, formatTokK(yMax)], [0.5, formatTokK(yMax * 0.5)], [0, '0']]) {
          const gy = botY - plotH * frac;
          ctx.fillStyle = frac === 1 ? pal.gridStrong : pal.grid;
          ctx.fillRect(x0, Math.round(gy), pw, 1);
          drawText(ctx, lbl, x0 - 4, gy + 3, 'right', pal.sub);
        }

        const n = asc.length;
        const per = Math.max(1, Math.ceil(n / Math.max(12, pw / 6)));
        const gN = Math.ceil(n / per);
        const stepPx = pw / gN;
        cv._brush = { kind: 'req', x0, pw, st: stepPx, per };
        drawReqBand(ctx, topY, plotH, x0, stepPx, per, gN, pal, cv);

        const buckets = [];
        const targetHs = [];
        for (let k = 0; k < gN; k++) {
          const slice = asc.slice(k * per, k * per + per);
          const q = slice.reduce((best, r) => ((soloKey ? valOf(r, soloKey) : totalOf(r)) >= (soloKey ? valOf(best, soloKey) : totalOf(best)) ? r : best), slice[0]);
          const tot = totalOf(q);
          const v = soloKey ? valOf(q, soloKey) : tot;
          const hTarget = v > 0 ? Math.max(2, clampNum(v / yMax, 0, 1) * plotH) : 0;
          buckets.push({ slice, q, tot, v });
          targetHs.push(hTarget);
        }
        const morphedHs = stepBarMorph('tokbars', targetHs, cv);

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        const hk = H && !isBrushingHere && H.x >= x0 && H.x < x0 + pw ? clampNum(Math.floor((H.x - x0) / stepPx), 0, gN - 1) : -1;

        for (let k = 0; k < gN; k++) {
          const { slice, q, tot } = buckets[k];
          const xx = x0 + k * stepPx + 0.6;
          const bw = Math.max(1.6, Math.min(28, stepPx - 1.4));
          const hh = Math.max(0, morphedHs[k] ?? targetHs[k]);
          const inBrush = isBrushingHere && (xx + bw >= brA && xx <= brB);
          const okk = isBrushingHere ? inBrush : (!mm.on || slice.some((r) => mm.reqs.has(r.n)));
          const isSel = Boolean(!isBrushingHere && st.selReqNum && slice.some((r) => r.n === st.selReqNum));
          ctx.globalAlpha = okk ? 0.92 : (isBrushingHere ? 0.24 : dimA);

          if (soloKey) {
            ctx.fillStyle = dimColorOf(soloKey);
            if (hh > 0) fillRoundRect(ctx, xx, botY - hh, bw, hh, Math.min(2, bw * 0.25));
          } else if (tot > 0 && hh > 0) {
            let curY = botY;
            for (const dk of validDims) {
              const dv = valOf(q, dk);
              if (dv <= 0) continue;
              const segH = hh * (dv / tot);
              if (segH < 0.3) continue;
              ctx.fillStyle = dimColorOf(dk);
              ctx.fillRect(xx, curY - segH, bw, segH);
              curY -= segH;
            }
          }
          ctx.globalAlpha = 1;
          if (isSel) drawHighlightBox(ctx, xx - 0.6, Math.max(topY, botY - hh - 0.6), bw + 1.2, Math.max(3, hh + 1.2), pal, { mode: 'selected', radius: 1.8 });
          else if (k === hk) drawHighlightBox(ctx, xx - 0.6, Math.max(topY, botY - hh - 0.6), bw + 1.2, Math.max(3, hh + 1.2), pal, { mode: 'hover', radius: 1.8 });
          else if (inBrush && hh > 0) drawHighlightBox(ctx, xx - 0.4, Math.max(topY, botY - hh), bw + 0.8, Math.max(2, hh), pal, { mode: 'brush', radius: 1.5 });
        }

        drawText(ctx, 'R1', x0, h - 1, 'left', pal.sub);
        if (asc.length > 1) drawText(ctx, `R${asc.length}`, x0 + pw, h - 1, 'right', pal.sub);

        cv._hit = hk >= 0 ? `req:${buckets[hk].q.n}` : null;
        if (hk >= 0 && H && !isBrushingHere) {
          const bk = buckets[hk];
          const tot = Math.max(1, bk.tot);
          if (soloKey) {
            const share = ((bk.v / tot) * 100).toFixed(1);
            showCanvasTip(ctx, w, h, cv, H.x, H.y, [
              `R${bk.q.n} · ${dimLabelOf(soloKey)} ${formatTokK(bk.v)}`,
              `${tr('fsp.dim.shareOfBar', { pct: share })} · ${formatTokK(bk.tot)}`
            ], pal);
          } else {
            const parts = validDims
              .map((dk) => ({ dk, dv: valOf(bk.q, dk) }))
              .filter((x) => x.dv > 0)
              .slice(0, 3)
              .map((x) => `${dimLabelOf(x.dk)} ${formatTokK(x.dv)} (${((x.dv / tot) * 100).toFixed(0)}%)`);
            showCanvasTip(ctx, w, h, cv, H.x, H.y, [
              `R${bk.q.n} · ${formatTokK(bk.tot)}`,
              parts.join(' · ') || '—'
            ], pal);
          }
        }
        drawBrushOverlay(ctx, h, cv, topY, botY, pal, { minX: x0, maxX: x0 + pw });
      },

      wfall(ctx, w, h, cv, pal) {
        const pool = getMatchedReqs();
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        const topH = sm ? 0 : 14;
        const plotH = Math.max(8, h - topH);
        const rows = sm ? 3 : Math.max(4, Math.min(18, Math.floor(plotH / 8)));
        const list = pool.slice(0, rows).reverse();
        if (!list.length) { cv._brush = null; cv._hit = null; return; }
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        const cobalt = pal.genCobalt || (pal.light ? '#2E74D6' : '#3B87E8');
        const phaseScope = getScopeVal('phase');
        const soloPhase = !sm ? (st.dimFocus['timing-speed'] || (['ttft', 'out', 'tool'].includes(phaseScope) ? phaseScope : '')) : '';
        const phaseValOf = (r) => {
          const tt = r.ttftSec || 0;
          const ot = Math.max(0, (r.modelDurationSec || 0) - tt);
          const tl = r.toolDurationSec || 0;
          if (soloPhase === 'ttft') return tt;
          if (soloPhase === 'out') return ot;
          if (soloPhase === 'tool') return tl;
          return r.totalDurationSec || (tt + ot + tl);
        };

        const LW = sm ? 0 : measureAxisLeft(ctx, list.map((r) => `R${r.n}`), 30, w, 6);
        cv._axisLeft = LW;
        const durLabels = list.map((r) => `${phaseValOf(r).toFixed(1)}s`);
        const maxDurW = sm ? 0 : Math.ceil(Math.max(24, ...durLabels.map((s) => ctx.measureText(s).width + 6)));
        const pw = Math.max(24, w - LW - maxDurW - 4);
        const rh = plotH / list.length;
        const rawPeak = fspArrMax(list.map(phaseValOf), 0);
        const mx = soloPhase
          ? Math.max(0.5, rawPeak > 0 ? (rawPeak / 0.90) : 2)
          : Math.max(5, rawPeak, 1);
        const sc = Math.max(0.4, pw / mx);
        cv._wfallSolo = soloPhase || null;
        cv._wfallXMax = mx;

        cv._brush = sm ? null : { kind: 'wfallRows', topH, rh, rows: list.length, reqNums: list.map((r) => r.n) };

        const durs = pool.slice(0, 60).map(phaseValOf).filter((v) => v > 0).sort((a, b) => a - b);
        const p50 = durs.length ? durs[Math.floor(durs.length * 0.5)] : 0;
        const p95 = durs.length ? durs[Math.min(durs.length - 1, Math.floor(durs.length * 0.95))] : 0;

        if (!sm) {
          const statStr = `P50 ${p50.toFixed(1)}s · P95 ${p95.toFixed(1)}s`;
          const statW = Math.ceil(ctx.measureText(statStr).width) + 6;
          drawText(ctx, statStr, w, 9, 'right', pal.sub);
          const legItems = [
            [`■${tr('fsp.col.ttft')}`, pal.m],
            [`■${tr('fsp.col.out')}`, cobalt],
            [`■${tr('fsp.col.tool')}`, pal.warn]
          ];
          const maxLegX = Math.max(LW, w - statW - 6);
          let lx = 0;
          for (const [txt, col] of legItems) {
            const tw = Math.ceil(ctx.measureText(txt).width) + 7;
            if (lx + tw <= maxLegX) {
              drawText(ctx, txt, lx, 9, 'left', col);
              lx += tw;
            }
          }
          ctx.fillStyle = pal.grid;
          ctx.fillRect(0, topH - 2, w, 1);
        }

        if (!sm && durs.length) {
          for (const [val, col] of [[p50, pal.gridStrong], [p95, hexToRgba(pal.a, 0.62)]]) {
            const xx = LW + val * sc;
            if (xx < w - maxDurW) {
              ctx.strokeStyle = col;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(xx + 0.5, topH);
              ctx.lineTo(xx + 0.5, h);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }
        }

        const targetWs = list.map((r, idx) => phaseValOf(r) * sc * calcIntroGrowEase(idx, list.length));
        const morphedWs = sm ? targetWs : stepBarMorph('wfall', targetWs, cv);

        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brYa = isBrushingHere ? Math.min(st.brush.y0, st.brush.y1) : -1;
        const brYb = isBrushingHere ? Math.max(st.brush.y0, st.brush.y1) : -1;
        let hitIdx = -1;
        let latestEndX = LW;
        let latestMidY = topH + rh * 0.5;
        list.forEach((r, idx) => {
          const rowTop = topH + idx * rh;
          const y = rowTop + 1;
          const bh = Math.max(2, rh - 2);
          const ttSec = r.ttftSec || 0;
          const outSec = Math.max(0, (r.modelDurationSec || 0) - ttSec);
          const tlSec = r.toolDurationSec || 0;
          const sumSec = Math.max(1e-4, ttSec + outSec + tlSec);
          const rowW = Math.max(0, morphedWs[idx] ?? targetWs[idx]);
          const a = soloPhase ? (soloPhase === 'ttft' ? rowW : 0) : rowW * (ttSec / sumSec);
          const b = soloPhase ? (soloPhase === 'out' ? rowW : 0) : rowW * (outSec / sumSec);
          const c = soloPhase ? (soloPhase === 'tool' ? rowW : 0) : rowW * (tlSec / sumSec);
          const totalW = soloPhase ? rowW : (a + b + c);
          const isLatest = idx === list.length - 1;
          const isSel = Boolean(!sm && st.selReqNum && r.n === st.selReqNum);
          const inBrush = isBrushingHere && (rowTop + rh >= brYa && rowTop <= brYb);

          if (inBrush) {
            drawHighlightBox(ctx, 0, rowTop, w, rh, pal, { mode: 'brush', radius: 2 });
          } else if (isSel && !isBrushingHere) {
            drawHighlightBox(ctx, 0, rowTop, w, rh, pal, { mode: 'selected', radius: 2 });
          } else if (!sm && !isBrushingHere && H && H.y >= rowTop && H.y < rowTop + rh) {
            hitIdx = idx;
            ctx.fillStyle = pal.selFill;
            fillRoundRect(ctx, 0, rowTop, w, rh, 2);
            ctx.fillStyle = pal.selStroke;
            ctx.fillRect(0, rowTop + 0.5, 2, Math.max(2, rh - 1));
          }
          if (!sm && !isBrushingHere && H && H.y >= rowTop && H.y < rowTop + rh) {
            hitIdx = idx;
          }

          ctx.globalAlpha = (isBrushingHere && !inBrush ? 0.25 : 1) * (isLatest ? (0.86 + 0.14 * st.pulse) : 1);
          if (soloPhase) {
            ctx.fillStyle = soloPhase === 'ttft' ? pal.sys : (soloPhase === 'out' ? cobalt : pal.a);
            if (rowW > 0) fillRoundRect(ctx, LW, y, rowW, bh, 1.5);
          } else {
            ctx.fillStyle = pal.sys;
            ctx.fillRect(LW, y, a, bh);
            ctx.fillStyle = cobalt;
            ctx.fillRect(LW + a + (a > 0.5 ? 1 : 0), y, b, bh);
            ctx.fillStyle = pal.a;
            ctx.fillRect(LW + a + b + ((a + b) > 0.5 ? 2 : 0), y, c, bh);
          }
          ctx.globalAlpha = 1;
          if (isLatest) {
            latestEndX = Math.min(w - (sm ? 3 : maxDurW + 2), LW + totalW + 3);
            latestMidY = y + bh / 2;
          }
          if (!sm && rh >= 6.5) {
            drawText(ctx, `R${r.n}`, 3, y + bh - 0.5, 'left', r.isStreaming || isSel ? cobalt : pal.sub);
            const durX = Math.min(w - maxDurW + 2, LW + totalW + 5);
            drawText(ctx, `${phaseValOf(r).toFixed(1)}s`, durX, y + bh - 0.5, 'left', pal.text);
          }
        });
        drawGlowDot(ctx, latestEndX, latestMidY, cobalt, sm ? 1.5 : 1.9, 0.25, pal);
        if (!sm) drawBrushOverlay(ctx, h, cv, topH, h, pal, { mode: 'y', x0: 0, x1: w });
        cv._hit = !sm && hitIdx >= 0 ? `req:${list[hitIdx].n}` : null;
        if (!sm && hitIdx >= 0 && H && !isBrushingHere) {
          const q = list[hitIdx];
          const outSec = Math.max(0, (q.modelDurationSec || 0) - (q.ttftSec || 0));
          const tlPrefix = q.toolDurEstimated && q.toolDurationSec > 0 ? tr('fsp.approxPrefix') : '';
          showCanvasTip(ctx, w, h, cv, H.x, H.y, [
            `R${q.n} · ${q.totalDurationSec.toFixed(1)}s`,
            `${tr('fsp.col.ttft')} ${(q.ttftSec || 0).toFixed(1)}s · ${tr('fsp.col.out')} ${outSec.toFixed(1)}s · ${tr('fsp.col.tool')} ${tlPrefix}${(q.toolDurationSec || 0).toFixed(1)}s`
          ], pal);
        }
      },

      spdist(ctx, w, h, cv, pal) {
        const rs = getMatchedReqs();
        const mid = Math.floor(w * 0.46);
        const B = 14;
        const bins = new Array(B).fill(0);
        const binReqs = Array.from({ length: B }, () => []);
        const mxT = 10;
        const ttList = rs.filter((r) => Number.isFinite(r.ttftSec) && r.ttftSec >= 0);
        for (const r of ttList) {
          const bi = Math.min(B - 1, Math.floor((r.ttftSec / mxT) * B));
          bins[bi] += 1;
          binReqs[bi].push(r);
        }
        const bm = Math.max(1, ...bins);
        const bw = Math.max(2, (mid - 10) / B);
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, tr('fsp.time.ttftDist'), 0, 8, 'left', pal.sub);
        drawText(ctx, tr('fsp.time.tpsCurve'), mid + 8, 8, 'left', pal.sub);

        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        const activeFlag = getScopeVal('flag');
        const t = st.animSec;
        const peakBreath = 0.5 + 0.5 * Math.sin(t * 2.4);

        let hitBinIdx = -1;
        bins.forEach((cnt, i) => {
          const bx = i * bw;
          const barW = Math.max(1.5, bw - 1.5);
          const hh = cnt > 0 ? Math.max(3, (cnt / bm) * Math.max(8, h - 22)) : 0;
          const by = h - 10 - hh;
          const isPeak = cnt > 0 && cnt === bm;
          const isSlowBin = (i / B) * mxT >= 6;
          const baseCol = isSlowBin ? pal.warn : pal.sys;
          const isHovBin = Boolean(!isBrushingHere && cnt > 0 && H && H.x >= bx && H.x < bx + bw && H.y >= 10 && H.y <= h - 10);
          if (isHovBin) hitBinIdx = i;
          const isSelBin = Boolean((activeFlag === 'slow_ttft' && isSlowBin && cnt > 0) || (st.selReqNum && binReqs[i].some((r) => r.n === st.selReqNum)));

          ctx.fillStyle = isPeak ? hexToRgba(baseCol, 0.84 + 0.16 * peakBreath) : hexToRgba(baseCol, 0.82);
          if (hh > 0) fillRoundRect(ctx, bx, by, barW, hh, 1.2);
          if (isPeak && hh > 2) {
            ctx.fillStyle = `rgba(255,255,255,${(0.10 + 0.18 * peakBreath).toFixed(2)})`;
            ctx.fillRect(bx, by, barW, Math.min(hh, 2.5));
          }
          if (isSelBin) {
            drawHighlightBox(ctx, bx - 0.6, by - 0.6, barW + 1.2, hh + 1.2, pal, { mode: 'selected', radius: 1.5 });
          } else if (isHovBin) {
            drawHighlightBox(ctx, bx - 0.6, by - 0.6, barW + 1.2, hh + 1.2, pal, { mode: 'hover', radius: 1.5 });
          }
        });
        drawText(ctx, '0s', 0, h - 1, 'left', pal.sub);
        drawText(ctx, '6s+', mid - 12, h - 1, 'right', pal.a);

        const spReqs = rs.filter((r) => Number.isFinite(r.tps) && r.tps > 0).slice(0, 40).reverse();
        const sw = Math.max(20, w - mid - 10);
        cv._brush = spReqs.length >= 2 ? { kind: 'spdist', x0: mid + 8, pw: sw, spReqs: spReqs.map((r) => r.n) } : null;

        let hitReq = null;
        let hitPt = null;
        if (spReqs.length > 1) {
          const spMin = fspArrMin(spReqs.map((r) => r.tps));
          const spMax = Math.max(spMin + 10, fspArrMax(spReqs.map((r) => r.tps), spMin));
          const spPts = [];
          ctx.beginPath();
          spReqs.forEach((r, i) => {
            const xx = mid + 8 + (i / (spReqs.length - 1)) * sw;
            const yy = h - 10 - clampNum((r.tps - spMin) / (spMax - spMin), 0, 1) * Math.max(8, h - 22);
            spPts.push({ x: xx, y: yy, r });
            if (i) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy);
          });
          ctx.strokeStyle = pal.genCobalt || pal.outStrong;
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // 框选中实时点亮框内采样点 & 已选采样点常驻圆环
          for (const pt of spPts) {
            const inBr = isBrushingHere && pt.x >= Math.max(mid + 8, brA) && pt.x <= brB;
            const isSelPt = Boolean(!isBrushingHere && st.selReqNum && pt.r.n === st.selReqNum);
            if (inBr || isSelPt) {
              ctx.save();
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, isSelPt ? 4 : 3.2, 0, Math.PI * 2);
              ctx.fillStyle = pal.tipBg;
              ctx.fill();
              ctx.strokeStyle = pal.genCobalt || pal.outStrong;
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
              ctx.fillStyle = pal.genCobalt || pal.outStrong;
              ctx.fill();
              ctx.restore();
            }
          }

          const lastSp = spPts[spPts.length - 1];
          drawGlowDot(ctx, Math.min(w - 2.5, lastSp.x), lastSp.y, pal.genCobalt || pal.outStrong, 1.9, 0.4, pal);
          drawText(ctx, `${Math.round(spMin)}`, mid + 8, h - 1, 'left', pal.sub);
          drawText(ctx, `${Math.round(spMax)} t/s`, w, h - 1, 'right', pal.genCobalt || pal.outStrong);

          if (!isBrushingHere && H && H.x >= mid + 8 && H.x <= w) {
            const idx = clampNum(Math.round(((H.x - (mid + 8)) / sw) * (spReqs.length - 1)), 0, spReqs.length - 1);
            hitReq = spReqs[idx];
            hitPt = spPts[idx];
            if (hitPt) {
              ctx.strokeStyle = pal.selStroke;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(Math.round(hitPt.x) + 0.5, 10);
              ctx.lineTo(Math.round(hitPt.x) + 0.5, h - 10);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.save();
              ctx.beginPath();
              ctx.arc(hitPt.x, hitPt.y, 4.2, 0, Math.PI * 2);
              ctx.fillStyle = pal.tipBg;
              ctx.fill();
              ctx.strokeStyle = pal.light ? pal.b : '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(hitPt.x, hitPt.y, 2, 0, Math.PI * 2);
              ctx.fillStyle = pal.b;
              ctx.fill();
              ctx.restore();
            }
            showCanvasTip(ctx, w, h, cv, hitPt ? hitPt.x : H.x, hitPt ? hitPt.y : H.y, [
              `R${hitReq.n}`,
              `${Math.round(hitReq.tps)} t/s · ${tr('fsp.col.ttft')} ${hitReq.ttftSec != null ? `${hitReq.ttftSec.toFixed(1)}s` : '—'}`
            ], pal);
          }
        }

        if (hitBinIdx >= 0 && H && !isBrushingHere) {
          const bStart = (hitBinIdx / B) * mxT;
          const bEnd = ((hitBinIdx + 1) / B) * mxT;
          const bReqs = binReqs[hitBinIdx];
          if (bStart >= 6) {
            cv._hit = 'flag:slow_ttft';
          } else if (bReqs.length === 1) {
            cv._hit = `req:${bReqs[0].n}`;
          } else if (bReqs.length > 1) {
            const nums = bReqs.map((r) => r.n);
            cv._hit = `range:${fspArrMin(nums)}-${fspArrMax(nums)}`;
          } else {
            cv._hit = null;
          }
          showCanvasTip(ctx, w, h, cv, hitBinIdx * bw + bw * 0.5, H.y, [
            `${tr('fsp.col.ttft')} ${bStart.toFixed(1)}–${hitBinIdx === B - 1 ? `${bStart.toFixed(1)}s+` : `${bEnd.toFixed(1)}s`}`,
            `${bReqs.length} R`
          ], pal);
        } else {
          cv._hit = hitReq ? `req:${hitReq.n}` : null;
        }
        drawBrushOverlay(ctx, h, cv, 10, h - 10, pal, { minX: mid + 8, maxX: w });
      },

      evline(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        const maxStep = Math.max(
          4,
          fspArrMax(ld.asc.map((r) => r.stepIndex), 0),
          fspArrMax(ld.steps.map((s) => s.stepId), 0),
          fspArrMax(ld.events.map((e) => e.stepIndex || 0), 0)
        );
        const mx = maxStep + 2;
        const X = (s) => clampNum(s / mx, 0, 1) * w;
        const base = h - (sm ? 2 : 11);
        const limitTok = Math.max(1000, ld.contextLimit);
        const Y = (tok) => base - clampNum(tok / limitTok, 0, 1) * Math.max(6, base - 5);
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
        cv._brush = sm ? null : { kind: 'step', w, mx, maxStep };

        const t = st.animSec;
        const mm = getMatchState();
        const dimA = getDimAlpha();
        const activeStepId = Number(getScopeVal('step') || 0);
        const activeEvType = st.dimFocus['context-events'] || getScopeVal('ev') || '';
        const evMode = !sm ? (st.cardViews['context-events'] || (activeEvType ? 'bars' : 'pulse')) : 'pulse';
        cv._evMode = evMode;
        cv._evSolo = activeEvType || null;
        if (!sm && mm.bounds && mm.bounds.sMin != null && mm.bounds.sMax != null) {
          drawSelBox(ctx, X(mm.bounds.sMin), X(Math.max(mm.bounds.sMin + 1, mm.bounds.sMax)), 0, base, pal, cv);
        }
        if (evMode === 'bars' && !sm) {
          const evPool = activeEvType ? ld.events.filter((e) => e.type === activeEvType) : ld.events;
          const bCount = Math.max(8, Math.min(28, Math.floor(w / 18)));
          const bins = Array.from({ length: bCount }, () => ({ total: 0, byType: {}, evs: [] }));
          const magOf = (e) => Math.max(500, e.tokensSaved > 0 ? e.tokensSaved : Math.abs(e.deltaTokens || 1000));
          for (const ev of evPool) {
            const bi = clampNum(Math.floor(((ev.stepIndex ?? 1) / Math.max(1, mx)) * bCount), 0, bCount - 1);
            const mg = magOf(ev);
            bins[bi].total += mg;
            bins[bi].byType[ev.type] = (bins[bi].byType[ev.type] || 0) + mg;
            bins[bi].evs.push(ev);
          }
          const rawPeak = fspArrMax(bins.map((b) => b.total), 0);
          const yMax = Math.max(1000, rawPeak > 0 ? (rawPeak / 0.90) : 5000);
          cv._evYMax = yMax;
          ctx.font = '8px "Cascadia Mono", Consolas, monospace';
          ctx.fillStyle = pal.grid;
          ctx.fillRect(0, 4, w, 1);
          ctx.fillRect(0, Math.round(base * 0.5), w, 1);
          drawText(ctx, formatTokK(yMax), 2, 11, 'left', pal.sub);
          drawText(ctx, 'S1', 0, h - 1, 'left', pal.sub);
          drawText(ctx, `S${maxStep}`, w, h - 1, 'right', pal.sub);

          const plotH = Math.max(10, base - 6);
          const targetHs = bins.map((b) => (b.total > 0 ? Math.max(3, clampNum(b.total / yMax, 0, 1) * plotH) : 0));
          const morphedHs = stepBarMorph('evbars', targetHs, cv);
          const slotW = w / bCount;
          let hitBin = -1;
          bins.forEach((b, bi) => {
            const bx = bi * slotW + 1.5;
            const bw = Math.max(2, slotW - 3);
            const hh = Math.max(0, morphedHs[bi] ?? targetHs[bi]);
            const inBr = isBrushingHere && (bx + bw >= brA && bx <= brB);
            if (!isBrushingHere && H && H.x >= bi * slotW && H.x < (bi + 1) * slotW && b.evs.length) hitBin = bi;
            if (hh <= 0) return;
            const okk = isBrushingHere ? inBr : (!mm.on || b.evs.some((ev) => mm.evs.has(ev.id)));
            ctx.globalAlpha = okk ? 0.9 : (isBrushingHere ? 0.24 : dimA);
            if (activeEvType) {
              ctx.fillStyle = resolveEvColor(activeEvType, pal);
              fillRoundRect(ctx, bx, base - hh, bw, hh, Math.min(2, bw * 0.25));
            } else {
              let curY = base;
              for (const [tp, tv] of Object.entries(b.byType)) {
                const segH = hh * (tv / Math.max(1, b.total));
                ctx.fillStyle = resolveEvColor(tp, pal);
                ctx.fillRect(bx, curY - segH, bw, segH);
                curY -= segH;
              }
            }
            ctx.globalAlpha = 1;
            if (hitBin === bi) drawHighlightBox(ctx, bx - 0.6, base - hh - 0.6, bw + 1.2, hh + 1.2, pal, { mode: 'hover', radius: 1.8 });
            else if (inBr) drawHighlightBox(ctx, bx - 0.4, base - hh, bw + 0.8, hh, pal, { mode: 'brush', radius: 1.5 });
          });
          drawBrushOverlay(ctx, h, cv, 0, base, pal);
          const hitEv = hitBin >= 0 ? bins[hitBin].evs[0] : null;
          cv._hit = hitEv ? (hitEv.stepIndex != null ? `step:${hitEv.stepIndex}` : `ev:${hitEv.type}`) : null;
          if (hitEv && H && !isBrushingHere) {
            showCanvasTip(ctx, w, h, cv, H.x, H.y, [
              `${bins[hitBin].evs.length} × ${activeEvType ? tr(`fsp.ev.${activeEvType}`) : tr('fsp.col.event')}`,
              `${formatTokK(bins[hitBin].total)} · S${hitEv.stepIndex ?? 1}`
            ], pal);
          }
          return;
        }
        if (!sm) {
          const yT = Y(ld.compactThreshold);
          ctx.strokeStyle = hexToRgba(pal.x, 0.52);
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(0, yT + 0.5);
          ctx.lineTo(w, yT + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '8px "Cascadia Mono", Consolas, monospace';
          drawText(ctx, 'S1', 0, h - 1, 'left', pal.sub);
          if (h >= 60) drawText(ctx, `S${Math.round(maxStep / 2)}`, w / 2, h - 1, 'center', pal.sub);
          drawText(ctx, `S${maxStep}`, w, h - 1, 'right', pal.sub);
          drawText(ctx, `${formatTokK(ld.compactThreshold)} (97%)`, w, Math.max(9, yT - 2), 'right', hexToRgba(pal.x, 0.88));
        }
        const evPts = [];
        if (ld.asc.length) {
          ctx.beginPath();
          ld.asc.forEach((r, i) => {
            const px = X(r.stepIndex);
            const py = Y(r.contextTokens);
            evPts.push([px, py]);
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
          });
          ctx.strokeStyle = hexToRgba(pal.freshStrong, 0.85);
          ctx.lineWidth = 1.35;
          ctx.stroke();
          ctx.lineTo(evPts[evPts.length - 1][0], base);
          ctx.lineTo(evPts[0][0], base);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(pal.b, 0.11);
          ctx.fill();
        }
        let keyEvIdx = -1;
        for (let i = 0; i < ld.events.length; i++) {
          const ev = ld.events[i];
          if (ev.type === 'compaction' || ev.type === 'cache_break' || ev.type === 'error' || ev.type === 'retry') {
            if (keyEvIdx < 0 || (ev.stepIndex ?? 0) >= (ld.events[keyEvIdx].stepIndex ?? 0)) keyEvIdx = i;
          }
        }
        if (keyEvIdx < 0 && ld.events.length > 0) {
          keyEvIdx = 0;
          for (let i = 1; i < ld.events.length; i++) {
            if ((ld.events[i].stepIndex ?? 0) >= (ld.events[keyEvIdx].stepIndex ?? 0)) keyEvIdx = i;
          }
        }
        const keyHaloBreath = 0.5 + 0.5 * Math.sin(t * 1.9);

        // 先测悬停最近事件
        let near = null;
        let nd = 11;
        if (H && !sm && !isBrushingHere) {
          ld.events.forEach((ev) => {
            const xx = X(ev.stepIndex ?? 1);
            if (Math.abs(H.x - xx) < nd) { nd = Math.abs(H.x - xx); near = { ev, xx }; }
          });
        }

        ld.events.forEach((ev, evIdx) => {
          const sn = ev.stepIndex ?? 1;
          const xx = X(sn);
          const col = resolveEvColor(ev.type, pal);
          const inBrush = isBrushingHere && xx >= brA && xx <= brB;
          const okk = isBrushingHere ? inBrush : (!mm.on || mm.evs.has(ev.id));
          const isHovEv = Boolean(near && near.ev === ev);
          const isSelEv = Boolean(!sm && !isBrushingHere && ((activeStepId > 0 && ev.stepIndex === activeStepId) || (activeEvType && ev.type === activeEvType)));
          const scale = isHovEv ? 1.35 : (inBrush ? 1.25 : 1);
          ctx.globalAlpha = okk ? 1 : (isBrushingHere ? 0.24 : dimA);
          ctx.fillStyle = col;
          if (ev.type === 'compaction') {
            ctx.fillRect(xx - 0.5, 5, 1.2, Math.max(2, base - 5));
            const triHalf = 4 * scale;
            ctx.beginPath();
            ctx.moveTo(xx - triHalf, 3);
            ctx.lineTo(xx + triHalf, 3);
            ctx.lineTo(xx, 3 + 5.5 * scale);
            ctx.fill();
            if (!sm && (isHovEv || isSelEv || inBrush)) {
              ctx.beginPath();
              ctx.arc(xx, 6.5, isHovEv ? 7 : 6, 0, Math.PI * 2);
              ctx.strokeStyle = isHovEv ? (pal.light ? pal.b : 'rgba(255,255,255,0.92)') : pal.b;
              ctx.lineWidth = 1.4;
              ctx.stroke();
            } else if (!sm && okk && evIdx === keyEvIdx) {
              ctx.beginPath();
              ctx.arc(xx, 7.5, 4.2 + keyHaloBreath * 3.4, 0, Math.PI * 2);
              ctx.strokeStyle = hexToRgba(col, 0.16 + 0.28 * (1 - keyHaloBreath));
              ctx.lineWidth = 0.95;
              ctx.stroke();
            }
          } else {
            const yy = (ev.type === 'injection' || ev.type === 'trim') ? base - 3 : base - 8;
            const baseR = sm ? 1.6 : (h >= 60 ? 3 : 2.3);
            const rDraw = baseR * scale;
            if (!sm && (isHovEv || isSelEv || inBrush)) {
              ctx.beginPath();
              ctx.arc(xx, yy, rDraw + 2.6, 0, Math.PI * 2);
              ctx.fillStyle = hexToRgba(col, 0.22);
              ctx.fill();
              ctx.strokeStyle = isHovEv ? (pal.light ? pal.b : 'rgba(255,255,255,0.92)') : pal.b;
              ctx.lineWidth = 1.35;
              ctx.stroke();
            } else if (!sm && okk && evIdx === keyEvIdx) {
              ctx.beginPath();
              ctx.arc(xx, yy, 3.6 + keyHaloBreath * 3.4, 0, Math.PI * 2);
              ctx.strokeStyle = hexToRgba(col, 0.16 + 0.28 * (1 - keyHaloBreath));
              ctx.lineWidth = 0.9;
              ctx.stroke();
            }
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(xx, yy, rDraw, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        ctx.globalAlpha = 1;
        if (ld.asc.length) {
          const lastReq = ld.asc[ld.asc.length - 1];
          drawGlowDot(ctx, X(lastReq.stepIndex), Y(lastReq.contextTokens), pal.freshStrong, sm ? 1.5 : 2.2, 0.5, pal);
        }
        if (!sm) drawBrushOverlay(ctx, h, cv, 0, base, pal);
        cv._hit = near && !sm ? (near.ev.stepIndex != null ? `step:${near.ev.stepIndex}` : `ev:${near.ev.type}`) : null;
        if (near && !sm && !isBrushingHere) {
          ctx.strokeStyle = pal.selStroke;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(Math.round(near.xx) + 0.5, 0);
          ctx.lineTo(Math.round(near.xx) + 0.5, base);
          ctx.stroke();
          ctx.setLineDash([]);
          const deltaTxt = near.ev.deltaTokens ? `${near.ev.deltaTokens > 0 ? '+' : ''}${formatTokK(near.ev.deltaTokens)}` : (near.ev.tokensSaved ? `-${formatTokK(near.ev.tokensSaved)}` : '');
          showCanvasTip(ctx, w, h, cv, near.xx, h / 2, [
            `${near.ev.stepIndex != null ? `S${near.ev.stepIndex} ` : ''}${formatEventDisplaySummary(near.ev).slice(0, 34)}`,
            deltaTxt || tr(`fsp.ev.${near.ev.type}`)
          ], pal);
        }
      },

      fmatrix(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        const fView = !sm ? (st.cardViews['file-radar'] || 'fmatrix') : 'fmatrix';
        cv._fileViewMode = fView;
        const files = ld.files;
        if (!files.length) {
          cv._brush = null;
          cv._hit = null;
          cv._hitFmatCell = null;
          if (!sm) {
            ctx.font = '9px "Cascadia Mono", Consolas, monospace';
            drawText(ctx, tr('fsp.emptyFiles'), w / 2, h / 2, 'center', pal.sub);
          }
          return;
        }

        if (!sm && fView !== 'fmatrix') {
          const mm = getMatchState();
          const dimA = getDimAlpha();
          const fsScope = getScopeVal('fset');
          const fset = fsScope ? new Set(fsScope.split(',')) : null;
          const activeFile = getScopeVal('file');
          const H = st.hover.cv === cv ? st.hover : null;
          const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
          const brX0 = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
          const brX1 = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;
          const brY0 = isBrushingHere ? Math.min(st.brush.y0, st.brush.y1) : -1;
          const brY1 = isBrushingHere ? Math.max(st.brush.y0, st.brush.y1) : -1;
          const activeCells = [];
          let hitCell = null;
          const clipTxt = (str, maxPx) => {
            const s = String(str || '');
            if (maxPx <= 12) return '';
            if (ctx.measureText(s).width <= maxPx) return s;
            let lo = 0; let hi = s.length;
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1;
              if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxPx) lo = mid;
              else hi = mid - 1;
            }
            return lo > 0 ? `${s.slice(0, lo)}…` : '';
          };
          const fileWeight = (f) => Math.max(1, (f.writeCount || 0) * 3 + (f.readCount || 0) * 1.5 + Math.min(80, ((f.addedLines || 0) + (f.removedLines || 0)) * 0.08));
          const fileCol = (f) => ((f.writeCount || 0) > 0 ? (pal.genCobalt || pal.b) : pal.t);

          if (fView === 'treemap') {
            const items = files.slice(0, 24).map((f, fi) => ({
              val: fileWeight(f), f, fi, fn: f.basename, col: fileCol(f)
            }));
            const rects = squarifyRects(items, 1, 1, Math.max(20, w - 2), Math.max(16, h - 2));
            for (const rc of rects) {
              const rx = rc.x + 1; const ry = rc.y + 1;
              const rw = Math.max(1, rc.w - 2); const rh = Math.max(1, rc.h - 2);
              const inBr = isBrushingHere && !(rx + rw < brX0 || rx > brX1 || ry + rh < brY0 || ry > brY1);
              const isAct = isBrushingHere ? inBr : ((!mm.on || mm.files.has(rc.fn)) && (!fset || fset.has(rc.fn)));
              ctx.fillStyle = hexToRgba(rc.col, (pal.light ? 0.22 : 0.28) * (isAct ? 1 : dimA));
              fillRoundRect(ctx, rx, ry, rw, rh, 3);
              ctx.strokeStyle = hexToRgba(rc.col, isAct ? 0.78 : 0.30);
              ctx.lineWidth = 1;
              strokeRoundRect(ctx, rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1), 3);
              if (rw >= 34 && rh >= 13) {
                ctx.font = '9px "Cascadia Mono", Consolas, monospace';
                drawText(ctx, clipTxt(rc.fn, rw - 8), rx + 4, ry + 11, 'left', pal.text);
                if (rh >= 25 && rw >= 48) {
                  ctx.font = '8px "Cascadia Mono", Consolas, monospace';
                  drawText(ctx, `+${rc.f.addedLines || 0} -${rc.f.removedLines || 0}`, rx + 4, ry + 21, 'left', pal.sub);
                }
              }
              const cellRec = { fi: rc.fi, bi: 0, fn: rc.fn, x: rx, y: ry, w: rw, h: rh, f: rc.f };
              activeCells.push(cellRec);
              if (!isBrushingHere && (activeFile === rc.fn || (fset && fset.has(rc.fn)))) {
                drawHighlightBox(ctx, rx, ry, rw, rh, pal, { mode: 'selected', radius: 3 });
              }
              if (!isBrushingHere && H && H.x >= rx && H.x <= rx + rw && H.y >= ry && H.y <= ry + rh) hitCell = cellRec;
            }
          } else if (fView === 'tree') {
            // 目录树分组卡片格
            const dirMap = new Map();
            files.slice(0, 20).forEach((f, fi) => {
              const norm = String(f.path || f.basename || '').replace(/\\/g, '/');
              const slash = norm.lastIndexOf('/');
              const dir = slash > 0 ? norm.slice(0, slash) : '.';
              if (!dirMap.has(dir)) dirMap.set(dir, { dir, val: 0, list: [] });
              const g = dirMap.get(dir);
              const fw = fileWeight(f);
              g.val += fw;
              g.list.push({ f, fi, fn: f.basename, val: fw, col: fileCol(f) });
            });
            const dRects = squarifyRects(Array.from(dirMap.values()), 1, 1, Math.max(20, w - 2), Math.max(16, h - 2));
            for (const dr of dRects) {
              const hdr = dr.h >= 30 ? 13 : 0;
              ctx.fillStyle = pal.laneBg;
              fillRoundRect(ctx, dr.x + 0.5, dr.y + 0.5, Math.max(1, dr.w - 1), Math.max(1, dr.h - 1), 3.5);
              ctx.strokeStyle = pal.gridStrong;
              strokeRoundRect(ctx, dr.x + 0.5, dr.y + 0.5, Math.max(1, dr.w - 1), Math.max(1, dr.h - 1), 3.5);
              if (hdr > 0 && dr.w >= 40) {
                ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
                drawText(ctx, clipTxt(`${dr.dir}/`, dr.w - 8), dr.x + 4, dr.y + 10, 'left', pal.sub);
              }
              const subRs = squarifyRects(dr.list, dr.x + 2, dr.y + hdr + 1, Math.max(2, dr.w - 4), Math.max(2, dr.h - hdr - 3));
              for (const sr of subRs) {
                const rx = sr.x + 0.6; const ry = sr.y + 0.6;
                const rw = Math.max(1, sr.w - 1.2); const rh = Math.max(1, sr.h - 1.2);
                const inBr = isBrushingHere && !(rx + rw < brX0 || rx > brX1 || ry + rh < brY0 || ry > brY1);
                const isAct = isBrushingHere ? inBr : ((!mm.on || mm.files.has(sr.fn)) && (!fset || fset.has(sr.fn)));
                ctx.fillStyle = hexToRgba(sr.col, (pal.light ? 0.25 : 0.34) * (isAct ? 1 : dimA));
                fillRoundRect(ctx, rx, ry, rw, rh, 2.5);
                if (rw >= 30 && rh >= 12) {
                  ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
                  drawText(ctx, clipTxt(sr.fn, rw - 6), rx + 3, ry + 10, 'left', pal.text);
                }
                const cellRec = { fi: sr.fi, bi: 0, fn: sr.fn, x: rx, y: ry, w: rw, h: rh, f: sr.f };
                activeCells.push(cellRec);
                if (!isBrushingHere && H && H.x >= rx && H.x <= rx + rw && H.y >= ry && H.y <= ry + rh) hitCell = cellRec;
              }
            }
          } else {
            // 热点榜 bars（支持 write / read / added / removed 单维纯色柱切换 + 220ms 平滑插值）
            const soloDim = st.dimFocus['file-radar'] || '';
            const dimVal = (f) => {
              if (soloDim === 'write') return f.writeCount || 0;
              if (soloDim === 'read') return f.readCount || 0;
              if (soloDim === 'added') return f.addedLines || 0;
              if (soloDim === 'removed') return f.removedLines || 0;
              return (f.writeCount || 0) + (f.readCount || 0) + ((f.addedLines || 0) + (f.removedLines || 0)) * 0.05;
            };
            const dimCol = soloDim === 'write' ? (pal.genCobalt || pal.b)
              : (soloDim === 'read' ? pal.t : (soloDim === 'added' ? pal.g : (soloDim === 'removed' ? pal.x : (pal.genCobalt || pal.b))));
            const sorted = [...files].sort((a, b) => dimVal(b) - dimVal(a));
            const maxRows = Math.max(3, Math.min(sorted.length, Math.floor(h / 15)));
            const vis = sorted.slice(0, maxRows);
            const rawPeak = fspArrMax(vis.map(dimVal), 0);
            const xMax = Math.max(1, rawPeak > 0 ? (rawPeak / 0.90) : 10);
            cv._fileBarsXMax = xMax;
            ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
            const lw = measureAxisLeft(ctx, vis.map((f) => f.basename), 62, w, 8);
            const rw = 58;
            const bwMax = Math.max(24, w - lw - rw - 6);
            const rh = h / Math.max(1, vis.length);
            const targetWs = vis.map((f) => {
              const v = dimVal(f);
              return v > 0 ? Math.max(3, clampNum(v / xMax, 0, 1) * bwMax) : 0;
            });
            const morphedWs = stepBarMorph('filebars', targetWs, cv);
            vis.forEach((f, idx) => {
              const ry = idx * rh;
              const bh = Math.max(5, Math.min(12, rh - 3.5));
              const by = ry + (rh - bh) * 0.5;
              const curW = Math.max(0, morphedWs[idx] ?? targetWs[idx]);
              const inBr = isBrushingHere && !(lw + Math.max(8, curW) < brX0 || lw > brX1 || ry + rh < brY0 || ry > brY1);
              const isAct = isBrushingHere ? inBr : ((!mm.on || mm.files.has(f.basename)) && (!fset || fset.has(f.basename)));
              drawText(ctx, clipTxt(f.basename, lw - 6), lw - 6, ry + rh * 0.5 + 3, 'right', pal.text);
              ctx.fillStyle = pal.emptyCell;
              fillRoundRect(ctx, lw, by, bwMax, bh, 2);
              if (curW > 0) {
                ctx.globalAlpha = isAct ? 0.9 : dimA;
                if (soloDim) {
                  ctx.fillStyle = dimCol;
                  fillRoundRect(ctx, lw, by, curW, bh, 2);
                } else {
                  const totOps = Math.max(1, (f.writeCount || 0) + (f.readCount || 0));
                  const wW = curW * ((f.writeCount || 0) / totOps);
                  ctx.fillStyle = pal.genCobalt || pal.b;
                  if (wW > 0.5) ctx.fillRect(lw, by, wW, bh);
                  ctx.fillStyle = pal.t;
                  if (curW - wW > 0.5) ctx.fillRect(lw + wW, by, curW - wW, bh);
                }
                ctx.globalAlpha = 1;
              }
              const valTxt = soloDim
                ? String(Math.round(dimVal(f)))
                : `+${f.addedLines || 0}/-${f.removedLines || 0}`;
              drawText(ctx, valTxt, w - 3, ry + rh * 0.5 + 3, 'right', pal.sub);
              const cellRec = { fi: idx, bi: idx, fn: f.basename, x: 0, y: ry, w, h: rh, f };
              activeCells.push(cellRec);
              if (!isBrushingHere && H && H.y >= ry && H.y <= ry + rh) hitCell = cellRec;
            });
          }

          if (hitCell && !isBrushingHere) {
            drawHighlightBox(ctx, hitCell.x + 0.5, hitCell.y + 0.5, Math.max(2, hitCell.w - 1), Math.max(2, hitCell.h - 1), pal, { mode: 'hover', radius: 2.5 });
          }
          const colsAlt = Math.max(1, activeCells.length);
          const slotAlt = Math.max(12, w / colsAlt);
          cv._brush = {
            kind: 'fmat',
            x0: 0,
            y0: 0,
            pw: w,
            ph: h,
            cols: colsAlt,
            rows: Math.max(1, activeCells.length),
            cw: slotAlt,
            slotW: slotAlt,
            fileNames: activeCells.map((c) => c.fn),
            activeCells,
            minStep: 1,
            spanStep: 1
          };
          drawBrushOverlay(ctx, h, cv, 0, h, pal, { mode: '2d', minX: 0, maxX: w });
          cv._hit = hitCell ? `file:${hitCell.fn}` : null;
          cv._hitFmatCell = hitCell ? { file: hitCell.fn, bi: hitCell.bi } : null;
          if (hitCell && H && !isBrushingHere) {
            showCanvasTip(ctx, w, h, cv, H.x, H.y, [
              `${hitCell.fn}`,
              `W ${hitCell.f.writeCount || 0} · R ${hitCell.f.readCount || 0} · +${hitCell.f.addedLines || 0} / -${hitCell.f.removedLines || 0}`
            ], pal);
          }
          return;
        }

        const big = h >= 90;
        const med = h >= 56 && h < 90;
        const rows = sm ? 3 : (big ? 10 : (med ? 7 : 5));
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        const nowLbl = tr('fsp.now');
        const LW = sm ? 0 : measureAxisLeft(ctx, ['-10m', nowLbl], 28, w, 6);
        cv._axisLeft = LW;
        const RW = sm ? 0 : 54;
        const plotW = Math.max(24, w - LW - RW);
        const minCellW = sm ? 6 : (big ? 16 : 12);
        const cols = Math.min(files.length, Math.max(1, Math.floor(plotW / minCellW)));
        const slotW = plotW / cols;
        const gapX = sm ? 1 : (slotW >= 14 ? 2 : 1.5);
        const drawCellW = sm
          ? Math.max(1.5, slotW - 1)
          : (slotW <= 30 ? Math.max(9, slotW - gapX) : Math.min(slotW - 4, Math.max(28, Math.min(slotW * 0.68, 64))));
        const cellOffX = (slotW - drawCellW) * 0.5;
        const rh = h / rows;
        const gapY = sm ? 1 : (rh >= 10 ? 2 : 1);
        const drawCellH = Math.max(2, rh - gapY);
        const cellOffY = (rh - drawCellH) * 0.5;
        const fileList = files.slice(0, cols);

        const fileIdxMap = new Map(fileList.map((f, i) => [f.basename, i]));
        const maxStep = Math.max(
          1,
          fspArrMax(ld.steps.map((s) => s.stepId), 0),
          fspArrMax(fileList.map((f) => f.lastStepIndex || 1), 0)
        );
        const minStep = Math.min(maxStep, fspArrMin(ld.steps.map((s) => s.stepId), maxStep));
        const spanStep = Math.max(1, maxStep - minStep + 1);
        const gridCnt = new Map();
        let wSum = 0; let rSum = 0; let sSum = 0;
        const bumpCell = (fi, stepIdx, kind) => {
          const b = clampNum(Math.floor(((stepIdx - minStep) / spanStep) * rows), 0, rows - 1);
          const k = b * cols + fi;
          let c = gridCnt.get(k);
          if (!c) { c = [0, 0, 0]; gridCnt.set(k, c); }
          if (kind === 'write') { c[0] += 1; wSum += 1; }
          else if (kind === 'search') { c[2] += 1; sSum += 1; }
          else { c[1] += 1; rSum += 1; }
        };
        for (const f of fileList) {
          const fi = fileIdxMap.get(f.basename);
          if (Array.isArray(f.operations) && f.operations.length) {
            for (const op of f.operations) {
              bumpCell(fi, op.stepIndex ?? f.lastStepIndex ?? maxStep, op.kind || f.primaryKind);
            }
          } else {
            for (let i = 0; i < (f.writeCount || 0); i++) bumpCell(fi, f.lastStepIndex ?? maxStep, 'write');
            for (let i = 0; i < (f.readCount || 0); i++) bumpCell(fi, f.lastStepIndex ?? maxStep, 'read');
            for (let i = 0; i < (f.searchCount || 0); i++) bumpCell(fi, f.lastStepIndex ?? maxStep, 'search');
          }
        }

        const t = st.animSec;
        const hotPulse = 0.5 + 0.5 * Math.sin(t * 2.5);
        const mm = getMatchState();
        const dimA = getDimAlpha();
        const fsScope = getScopeVal('fset');
        const fset = fsScope ? new Set(fsScope.split(',')) : null;
        const activeFile = getScopeVal('file');
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brX0 = isBrushingHere ? clampNum(Math.min(st.brush.x0, st.brush.x1), LW, LW + plotW) : -1;
        const brX1 = isBrushingHere ? clampNum(Math.max(st.brush.x0, st.brush.x1), LW, LW + plotW) : -1;
        const brY0 = isBrushingHere ? clampNum(Math.min(st.brush.y0, st.brush.y1), 0, h) : -1;
        const brY1 = isBrushingHere ? clampNum(Math.max(st.brush.y0, st.brush.y1), 0, h) : -1;

        let latestActiveRow = -1;
        let hottestKey = -1;
        let hottestTot = 0;
        for (let b = 0; b < rows; b++) {
          for (let f = 0; f < cols; f++) {
            const c = gridCnt.get(b * cols + f);
            if (!c) continue;
            if (b > latestActiveRow) latestActiveRow = b;
            const tot = c[0] + c[1] + c[2];
            if (tot > hottestTot) {
              hottestTot = tot;
              hottestKey = b * cols + f;
            }
          }
        }

        const activeCells = [];
        let hitCell = null;
        const cellRad = sm ? 0.5 : 2;
        const selCellsSet = st.selectedFmatCells && (activeFile || fset) ? st.selectedFmatCells : null;

        for (let b = 0; b < rows; b++) {
          const sStart = Math.round(minStep + (b / rows) * spanStep);
          const sEnd = Math.max(sStart, Math.round(minStep + ((b + 1) / rows) * spanStep) - (b === rows - 1 ? 0 : 1));
          for (let f = 0; f < cols; f++) {
            const kCell = b * cols + f;
            const c = gridCnt.get(kCell);
            const X = LW + f * slotW + cellOffX;
            const Y = b * rh + cellOffY;
            const fn = fileList[f].basename;
            if (!c || (c[0] + c[1] + c[2]) <= 0) {
              ctx.fillStyle = pal.emptyCell;
              fillRoundRect(ctx, X, Y, drawCellW, drawCellH, cellRad);
              continue;
            }
            const tot = c[0] + c[1] + c[2];
            const col = c[0] ? pal.b : (c[1] ? pal.t : pal.out);
            const inBrushRect = isBrushingHere && !(X + drawCellW < brX0 || X > brX1 || Y + drawCellH < brY0 || Y > brY1);
            const active = isBrushingHere
              ? inBrushRect
              : ((!mm.on || mm.files.has(fn)) && (!fset || fset.has(fn)));
            ctx.fillStyle = hexToRgba(col, clampNum(0.42 + tot * 0.20, 0.40, 1) * (active ? 1 : (isBrushingHere ? 0.24 : dimA)));
            fillRoundRect(ctx, X, Y, drawCellW, drawCellH, cellRad);
            if (c[0] && c[1] && drawCellH >= 4) {
              ctx.fillStyle = pal.t;
              ctx.fillRect(X + 1, Y + drawCellH - 1.8, Math.max(1, drawCellW - 2), 1.4);
            }
            const isFrontierHot = active && !isBrushingHere && (b === latestActiveRow || kCell === hottestKey);
            if (isFrontierHot && drawCellW >= 3 && drawCellH >= 3) {
              ctx.strokeStyle = pal.light
                ? hexToRgba(col, 0.45 + 0.50 * hotPulse)
                : `rgba(255,255,255,${(0.32 + 0.52 * hotPulse).toFixed(2)})`;
              ctx.lineWidth = 0.9;
              strokeRoundRect(ctx, X + 0.25, Y + 0.25, Math.max(1, drawCellW - 0.5), Math.max(1, drawCellH - 0.5), cellRad);
            }

            const cellKey = `${fn}::${b}`;
            const isSelectedCell = Boolean(!sm && !isBrushingHere && (
              (selCellsSet && selCellsSet.has(cellKey))
              || (!selCellsSet && (activeFile === fn || (fset && fset.has(fn))))
            ));
            if (inBrushRect) {
              drawHighlightBox(ctx, X - 0.5, Y - 0.5, drawCellW + 1, drawCellH + 1, pal, { mode: 'brush', radius: cellRad + 0.5 });
            } else if (isSelectedCell) {
              drawHighlightBox(ctx, X - 0.6, Y - 0.6, drawCellW + 1.2, drawCellH + 1.2, pal, { mode: 'selected', radius: cellRad + 0.5 });
            }

            const cellRec = { fi: f, bi: b, fn, x: X, y: Y, w: drawCellW, h: drawCellH, c, sStart, sEnd };
            activeCells.push(cellRec);
            if (!sm && !isBrushingHere && H && H.x >= X - 1 && H.x <= X + drawCellW + 1 && H.y >= Y - 1 && H.y <= Y + drawCellH + 1) {
              hitCell = cellRec;
            }
          }
        }

        cv._brush = sm ? null : {
          kind: 'fmat',
          x0: LW,
          y0: 0,
          pw: plotW,
          ph: h,
          cols,
          rows,
          cw: slotW,
          slotW,
          fileNames: fileList.map((f) => f.basename),
          activeCells,
          minStep,
          spanStep
        };

        if (hitCell && !sm && !isBrushingHere) {
          drawHighlightBox(ctx, hitCell.x - 0.8, hitCell.y - 0.8, hitCell.w + 1.6, hitCell.h + 1.6, pal, { mode: 'hover', radius: cellRad + 0.5 });
        }

        if (sm) { cv._hit = null; cv._hitFmatCell = null; return; }

        drawText(ctx, `S${minStep}`, 0, 8, 'left', pal.sub);
        drawText(ctx, nowLbl, 0, h - 2, 'left', pal.sub);
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, `W ${wSum}`, w - RW + 6, 10, 'left', pal.freshStrong);
        drawText(ctx, `R ${rSum}`, w - RW + 6, 22, 'left', pal.t);
        drawText(ctx, `S ${sSum}`, w - RW + 6, 34, 'left', pal.outStrong);
        drawBrushOverlay(ctx, h, cv, 0, h, pal, { mode: '2d', minX: LW, maxX: LW + plotW });

        cv._hit = hitCell ? `file:${hitCell.fn}` : null;
        cv._hitFmatCell = hitCell ? { file: hitCell.fn, bi: hitCell.bi } : null;
        if (hitCell && H && !isBrushingHere) {
          showCanvasTip(ctx, w, h, cv, hitCell.x + hitCell.w * 0.5, hitCell.y + hitCell.h * 0.5, [
            `${hitCell.fn} · S${hitCell.sStart}–S${hitCell.sEnd}`,
            `W ${hitCell.c[0]} · R ${hitCell.c[1]} · S ${hitCell.c[2]}`
          ], pal);
        }
      },

      ticks(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const cmds = ld.commands;
        const sm = h < 20 || cv.classList.contains('fsp-mini');
        const cView = !sm ? (st.cardViews['command-audit'] || 'bars') : 'bars';
        const soloDim = !sm ? (st.dimFocus['command-audit'] || '') : '';
        const p1 = pal.cmdP1 || { exec: '#3B87E8', review: '#D49B38', ok: '#2FBF71', fail: '#E5534B', bg: '#6F7C91', unk: '#8693A8' };
        cv._cmdViewMode = cView;
        cv._cmdSoloDim = soloDim || null;
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';

        const marks = h >= 60 ? [[0.3, '0.3s'], [1, '1s'], [10, '10s'], [60, '1m']] : [[1, '1s'], [10, '10s'], [60, '1m']];
        const LW = sm ? 0 : (cView === 'bars' ? measureAxisLeft(ctx, marks.map((m) => m[1]), 26, w, 6) : 6);
        cv._axisLeft = LW;
        const sp = sm ? 4 : Math.max(7, Math.min(26, Math.floor((w - LW - 4) / Math.max(6, Math.min(cmds.length || 6, 48)))));
        const n = Math.min(cmds.length, Math.max(0, Math.floor((w - LW) / Math.max(4, sp))));
        const visCmds = cmds.slice(0, Math.max(n, Math.min(cmds.length, 24)));
        const spBrush = visCmds.length ? Math.max(4, (w - LW) / visCmds.length) : sp;
        cv._brush = sm || !visCmds.length ? null : { kind: 'ticks', w, LW, sp: cView === 'bars' ? sp : spBrush, n: cView === 'bars' ? n : visCmds.length, cmds: cView === 'bars' ? cmds.slice(0, n) : visCmds };
        if (!cmds.length) {
          cv._hit = null;
          if (!sm) drawText(ctx, tr('fsp.emptyCommands'), w / 2, h / 2, 'center', pal.sub);
          return;
        }

        const mm = getMatchState();
        const dimA = getDimAlpha();
        const activeCmd = getScopeVal('cmd');
        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const brA = isBrushingHere ? Math.min(st.brush.x0, st.brush.x1) : -1;
        const brB = isBrushingHere ? Math.max(st.brush.x0, st.brush.x1) : -1;

        const statusColorOf = (c) => {
          if (c.status === 'running') return p1.exec;
          if (c.status === 'failed') return p1.fail;
          if (c.status === 'background') return p1.bg;
          if (c.status === 'unknown') return p1.unk;
          return p1.ok;
        };
        const clipCmd = (str, maxPx) => {
          const s = String(str || '');
          if (maxPx <= 12) return '';
          if (ctx.measureText(s).width <= maxPx) return s;
          let lo = 0; let hi = s.length;
          while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxPx) lo = mid;
            else hi = mid - 1;
          }
          return lo > 0 ? `${s.slice(0, lo)}…` : '';
        };

        if (!sm && cView !== 'bars') {
          let hitCmd = null;
          if (cView === 'gantt') {
            // 表现形式 2：甘特轴（左审查琥珀金 + 右执行钴蓝/翡翠绿）
            const rows = Math.max(3, Math.min(visCmds.length, Math.floor(h / 14)));
            const list = visCmds.slice(0, rows).reverse();
            const lwG = Math.min(118, Math.max(54, Math.floor(w * 0.24)));
            const pwG = Math.max(30, w - lwG - 44);
            const maxD = Math.max(1, fspArrMax(list.map((c) => estimateCmdReviewSplit(c).total), 1));
            const rh = h / Math.max(1, list.length);
            ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
            list.forEach((c, idx) => {
              const ry = idx * rh;
              const bh = Math.max(5, Math.min(11, rh - 3));
              const by = ry + (rh - bh) * 0.5;
              const spRes = estimateCmdReviewSplit(c);
              const totW = Math.max(4, (spRes.total / maxD) * pwG);
              const revW = Math.min(totW * 0.65, (spRes.review / spRes.total) * totW);
              const exeW = Math.max(2, totW - revW);
              drawText(ctx, clipCmd(`${c.stepIndex != null ? `S${c.stepIndex} ` : ''}${c.program || c.command}`, lwG - 8), lwG - 6, ry + rh * 0.5 + 3, 'right', pal.text);
              ctx.fillStyle = pal.emptyCell;
              fillRoundRect(ctx, lwG, by, pwG, bh, 2);
              ctx.fillStyle = p1.review;
              if (revW > 0.5) ctx.fillRect(lwG, by, revW, bh);
              ctx.fillStyle = statusColorOf(c);
              ctx.fillRect(lwG + revW, by, exeW, bh);
              drawText(ctx, `${spRes.total.toFixed(1)}s`, w - 4, ry + rh * 0.5 + 3, 'right', pal.sub);
              if (!isBrushingHere && H && H.y >= ry && H.y <= ry + rh) {
                hitCmd = c;
                drawHighlightBox(ctx, 0, ry + 0.5, w, Math.max(4, rh - 1), pal, { mode: 'hover', radius: 2 });
              }
            });
          } else if (cView === 'stream') {
            // 表现形式 3：终端流（紧凑终端提示符流水 + 右侧耗时微条）
            const rows = Math.max(3, Math.min(visCmds.length, Math.floor(h / 14)));
            const list = visCmds.slice(0, rows);
            const rh = h / Math.max(1, list.length);
            const maxD = Math.max(1, fspArrMax(list.map((c) => c.durationSec || 0.4), 1));
            ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
            list.forEach((c, idx) => {
              const ry = idx * rh;
              const col = statusColorOf(c);
              ctx.fillStyle = col;
              fillRoundRect(ctx, 4, ry + rh * 0.5 - 3, 5, 5, 1.5);
              const cmdTxt = clipCmd(`$ ${c.command}`, Math.max(40, w - 92));
              drawText(ctx, cmdTxt, 14, ry + rh * 0.5 + 3, 'left', pal.text);
              const barMax = 44;
              const bw = Math.max(3, ((c.durationSec || 0.4) / maxD) * barMax);
              ctx.fillStyle = hexToRgba(col, 0.82);
              fillRoundRect(ctx, w - 46 - bw, ry + rh * 0.5 - 2.5, bw, 5, 1.5);
              drawText(ctx, `${(c.durationSec || 0.4).toFixed(1)}s`, w - 4, ry + rh * 0.5 + 3, 'right', pal.sub);
              if (!isBrushingHere && H && H.y >= ry && H.y <= ry + rh) {
                hitCmd = c;
                drawHighlightBox(ctx, 0, ry + 0.5, w, Math.max(4, rh - 1), pal, { mode: 'hover', radius: 2 });
              }
            });
          } else if (cView === 'butterfly') {
            // 表现形式 4：双翼条（按程序聚合：左翼频次，右翼总耗时）
            const pMap = new Map();
            for (const c of cmds) {
              const k = c.program || 'cmd';
              if (!pMap.has(k)) pMap.set(k, { prog: k, cnt: 0, dur: 0, fail: 0, sample: c });
              const g = pMap.get(k);
              g.cnt += 1;
              g.dur += (c.durationSec || 0.4);
              if (c.status === 'failed') g.fail += 1;
            }
            const list = Array.from(pMap.values()).sort((a, b) => b.dur - a.dur || b.cnt - a.cnt).slice(0, Math.max(3, Math.floor(h / 15)));
            const midX = Math.round(w * 0.5);
            const cGap = 34;
            const wingW = Math.max(20, midX - cGap - 28);
            const maxCnt = Math.max(1, fspArrMax(list.map((x) => x.cnt), 1));
            const maxDur = Math.max(0.5, fspArrMax(list.map((x) => x.dur), 0.5));
            const rh = h / Math.max(1, list.length);
            ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
            list.forEach((it, idx) => {
              const ry = idx * rh;
              const bh = Math.max(5, Math.min(11, rh - 3));
              const by = ry + (rh - bh) * 0.5;
              drawText(ctx, clipCmd(it.prog, cGap * 1.8), midX, ry + rh * 0.5 + 3, 'center', pal.text);
              const lwB = Math.max(3, (it.cnt / maxCnt) * wingW);
              const rwB = Math.max(3, (it.dur / maxDur) * wingW);
              ctx.fillStyle = p1.exec;
              fillRoundRect(ctx, midX - cGap - lwB, by, lwB, bh, 2);
              drawText(ctx, `${it.cnt}x`, midX - cGap - lwB - 4, ry + rh * 0.5 + 3, 'right', pal.sub);
              ctx.fillStyle = it.fail > 0 ? p1.fail : p1.ok;
              fillRoundRect(ctx, midX + cGap, by, rwB, bh, 2);
              drawText(ctx, `${it.dur.toFixed(1)}s`, midX + cGap + rwB + 4, ry + rh * 0.5 + 3, 'left', pal.sub);
              if (!isBrushingHere && H && H.y >= ry && H.y <= ry + rh) {
                hitCmd = it.sample;
                drawHighlightBox(ctx, 2, ry + 0.5, w - 4, Math.max(4, rh - 1), pal, { mode: 'hover', radius: 2 });
              }
            });
          } else {
            // 表现形式 5：分类格（4 大工程分类 Treemap）
            const catOrder = [
              { id: 'test', label: tr('fsp.cmdCat.test'), col: p1.ok },
              { id: 'build', label: tr('fsp.cmdCat.build'), col: p1.exec },
              { id: 'vcs', label: tr('fsp.cmdCat.vcs'), col: p1.review },
              { id: 'ops', label: tr('fsp.cmdCat.ops'), col: p1.bg }
            ];
            const buckets = new Map(catOrder.map((co) => [co.id, { ...co, val: 0, list: [] }]));
            for (const c of cmds) {
              const cid = classifyCmdCategory(c);
              const bk = buckets.get(cid);
              const d = Math.max(0.25, c.durationSec || 0.4);
              bk.val += d;
              bk.list.push({ val: d, c, label: c.program || c.command });
            }
            const cRects = squarifyRects(Array.from(buckets.values()).filter((b) => b.val > 0), 1, 1, Math.max(20, w - 2), Math.max(16, h - 2));
            ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
            for (const cr of cRects) {
              const rx = cr.x + 1; const ry = cr.y + 1;
              const rw = Math.max(1, cr.w - 2); const rh = Math.max(1, cr.h - 2);
              ctx.fillStyle = hexToRgba(cr.col, pal.light ? 0.20 : 0.26);
              fillRoundRect(ctx, rx, ry, rw, rh, 3);
              ctx.strokeStyle = hexToRgba(cr.col, 0.72);
              strokeRoundRect(ctx, rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1), 3);
              if (rw >= 42 && rh >= 13) {
                drawText(ctx, clipCmd(`${cr.label} (${cr.list.length})`, rw - 8), rx + 4, ry + 11, 'left', pal.text);
                if (rh >= 25) drawText(ctx, `${cr.val.toFixed(1)}s`, rx + 4, ry + 22, 'left', pal.sub);
              }
              if (!isBrushingHere && H && H.x >= rx && H.x <= rx + rw && H.y >= ry && H.y <= ry + rh) {
                hitCmd = cr.list[0]?.c || null;
                drawHighlightBox(ctx, rx, ry, rw, rh, pal, { mode: 'hover', radius: 3 });
              }
            }
          }

          drawBrushOverlay(ctx, h, cv, 0, h, pal, { minX: LW, maxX: w });
          cv._hit = hitCmd ? `cmd:${hitCmd.command}` : null;
          if (hitCmd && H && !isBrushingHere) {
            showCanvasTip(ctx, w, h, cv, H.x, H.y, [hitCmd.command.slice(0, 44), `${(hitCmd.durationSec || 0.4).toFixed(1)}s`], pal);
          }
          return;
        }

        // 默认表现形式 1：脉冲柱（钴蓝翡翠配色 + 审查/执行双段或 6 指标单维纯色自适应纵轴 + 220ms 插值）
        const barCmds = cmds.slice(0, n);
        const top = sm ? 0 : 9;
        const ah = Math.max(8, h - top);
        const metricValOf = (c) => {
          const spRes = estimateCmdReviewSplit(c);
          if (!soloDim) return spRes.total;
          if (soloDim === 'exec') return spRes.exec;
          if (soloDim === 'review') return spRes.review;
          if (soloDim === 'ok') return c.status === 'completed' ? spRes.total : 0;
          if (soloDim === 'fail') return c.status === 'failed' ? spRes.total : 0;
          if (soloDim === 'bg') return (c.status === 'background' || c.status === 'running') ? spRes.total : 0;
          if (soloDim === 'unk') return c.status === 'unknown' ? spRes.total : 0;
          return spRes.total;
        };
        const soloColor = soloDim ? (p1[soloDim] || p1.exec) : null;
        const rawPeak = fspArrMax(barCmds.map(metricValOf), 0);
        const soloYMax = Math.max(0.4, rawPeak > 0 ? (rawPeak / 0.90) : 2.0);
        cv._cmdBarsYMax = soloDim ? soloYMax : null;
        const Y = (d) => (soloDim
          ? (h - (clampNum((d || 0) / soloYMax, 0, 1) * (ah - 2) + (d > 0 ? 2 : 0)))
          : (h - (clampNum(Math.log10(1 + Math.max(0, d || 0)) / Math.log10(121), 0, 1) * (ah - 2) + 2)));

        if (!sm && mm.bounds && mm.bounds.sMin != null && mm.bounds.sMax != null) {
          let minX = Infinity;
          let maxX = -Infinity;
          for (let i = 0; i < n; i++) {
            const cs = barCmds[i]?.stepIndex;
            if (cs != null && cs >= mm.bounds.sMin && cs <= mm.bounds.sMax) {
              const xx = w - (i + 1) * sp;
              if (xx < minX) minX = xx;
              if (xx + sp - 1 > maxX) maxX = xx + sp - 1;
            }
          }
          if (maxX > minX) drawSelBox(ctx, minX, maxX, 0, h, pal, cv);
        }
        if (!sm) {
          if (soloDim) {
            for (const [frac, lbl] of [[1, `${soloYMax.toFixed(1)}s`], [0.5, `${(soloYMax * 0.5).toFixed(1)}s`]]) {
              const y = h - frac * (ah - 2) - 2;
              ctx.fillStyle = pal.grid;
              ctx.fillRect(LW, Math.round(y), w - LW, 1);
              drawText(ctx, lbl, 0, Math.max(8, Math.min(h - 1, y + 3)), 'left', pal.sub);
            }
          } else {
            let lastLabelY = -999;
            const orderedMarks = [...marks].reverse();
            for (const [d, lbl] of orderedMarks) {
              const y = Y(d);
              ctx.fillStyle = pal.grid;
              ctx.fillRect(LW, Math.round(y), w - LW, 1);
              if (Math.abs(y - lastLabelY) >= 11) {
                drawText(ctx, lbl, 0, Math.min(h - 1, y + 3), 'left', pal.sub);
                lastLabelY = y;
              }
            }
          }
        }

        const t = st.animSec;
        const alertPulse = 0.5 + 0.5 * Math.sin(t * 2.8);
        const targetHs = barCmds.map((c) => {
          const mv = metricValOf(c);
          if (soloDim && mv <= 0) return 0;
          const runBoost = c.status === 'running' ? (1 + 0.08 * Math.sin(t * 3.6)) : 1;
          return Math.max(soloDim ? 2.5 : 2, h - Y(mv * runBoost));
        });
        const morphedHs = sm ? targetHs : stepBarMorph('cmdbars', targetHs, cv);

        let hitRec = null;
        let newestX = w - sp * 0.5;
        let newestY = h - 4;
        for (let i = 0; i < n; i++) {
          const c = barCmds[i];
          const xx = w - (i + 1) * sp;
          const bw = Math.max(2, Math.min(18, sp - 2));
          const bh = Math.max(0, morphedHs[i] ?? targetHs[i]);
          const y = h - bh;
          const inBrush = isBrushingHere && (xx + bw >= brA && xx <= brB);
          const okk = isBrushingHere ? inBrush : (!mm.on || (c.stepId != null && mm.steps.has(c.stepId)));
          const isSel = Boolean(!sm && !isBrushingHere && activeCmd && c.command === activeCmd);
          ctx.globalAlpha = (okk ? 1 : (isBrushingHere ? 0.24 : dimA)) * (c.status === 'running' ? (0.65 + 0.35 * st.pulse) : 1);

          if (bh > 0.5) {
            if (soloDim && soloColor) {
              ctx.fillStyle = soloColor;
              fillRoundRect(ctx, xx, y, bw, bh, 1.5);
            } else if (c.status === 'unknown') {
              ctx.fillStyle = hexToRgba(p1.unk, 0.30);
              fillRoundRect(ctx, xx, y, bw, bh, 1.5);
              ctx.strokeStyle = p1.unk;
              ctx.lineWidth = 0.9;
              ctx.strokeRect(xx + 0.3, y + 0.3, Math.max(1, bw - 0.6), Math.max(1, bh - 0.6));
            } else {
              const spRes = estimateCmdReviewSplit(c);
              const revH = Math.min(bh * 0.55, bh * (spRes.review / Math.max(0.05, spRes.total)));
              const exeCol = statusColorOf(c);
              ctx.fillStyle = exeCol;
              fillRoundRect(ctx, xx, y, bw, Math.max(1, bh - revH), 1.5);
              if (revH >= 1.2) {
                ctx.fillStyle = p1.review;
                ctx.fillRect(xx, h - revH, bw, revH);
              }
            }
          }
          if (!sm && c.status === 'failed' && bh > 0.5) {
            ctx.fillStyle = hexToRgba(p1.fail, 0.45 + 0.55 * alertPulse);
            ctx.fillRect(xx, Math.max(1, y - 3), bw, 1.8);
          }
          ctx.globalAlpha = 1;
          if (inBrush && bh > 0) {
            drawHighlightBox(ctx, xx - 0.6, Math.max(1, y - 0.6), bw + 1.2, Math.max(3, bh + 0.6), pal, { mode: 'brush', radius: 1.5 });
          } else if (isSel && bh > 0) {
            drawHighlightBox(ctx, xx - 0.8, Math.max(1, y - 0.8), bw + 1.6, Math.max(3, bh + 0.8), pal, { mode: 'selected', radius: 1.5 });
          }
          if (i === 0) {
            newestX = xx + Math.max(1, bw * 0.5);
            newestY = Math.max(3, y);
          }
          if (!sm && !isBrushingHere && H && H.x >= xx && H.x < xx + sp) {
            hitRec = { c, xx, y: Math.min(h - 4, y), bw, bh };
          }
        }
        if (hitRec) {
          drawHighlightBox(ctx, hitRec.xx - 0.8, Math.max(1, hitRec.y - 0.8), hitRec.bw + 1.6, Math.max(3, h - hitRec.y + 0.8), pal, { mode: 'hover', radius: 1.5 });
        }
        if (n > 0) {
          const newestCol = soloColor || statusColorOf(barCmds[0]);
          drawGlowDot(ctx, newestX, newestY, newestCol, sm ? 1.5 : 1.9, 0.2, pal);
        }
        if (!sm) drawBrushOverlay(ctx, h, cv, 0, h, pal, { minX: LW, maxX: w });
        const hit = hitRec ? hitRec.c : null;
        cv._hit = hit && !sm ? `cmd:${hit.command}` : null;
        if (hit && !sm && H && !isBrushingHere) {
          const spRes = estimateCmdReviewSplit(hit);
          const stLbl = hit.status === 'running' ? tr('fsp.status.running')
            : (hit.status === 'background' ? tr('fsp.status.background')
              : (hit.status === 'unknown' ? tr('fsp.status.unknownExit') : `exit ${hit.exitCode ?? 0}`));
          showCanvasTip(ctx, w, h, cv, hitRec.xx + hitRec.bw * 0.5, hitRec.y, [
            hit.command.slice(0, 42),
            `${stLbl} · ${tr('fsp.cmdDim.exec')} ${spRes.exec.toFixed(2)}s · ${tr('fsp.cmdDim.review')} ${spRes.review.toFixed(2)}s`
          ], pal);
        }
      },

      agmulti(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const ags = ld.agents;
        if (!ags.length) { cv._brush = null; cv._hit = null; return; }
        const labels = ags.map((a) => (a.isMain ? tr('fsp.agentMain') : a.name));
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        const x0 = measureAxisLeft(ctx, labels, 52, w, 10);
        cv._axisLeft = x0;
        const pw = Math.max(24, w - x0 - 6);
        const win = resolveEffectiveScopeWinSec(ld);
        const shiftSec = getTimelineShiftSec();
        const lh = h / ags.length;
        cv._brush = { kind: 'time', x0, pw, t0: -win, t1: 0 };
        drawTimeBand(ctx, h, x0, pw, -win, 0, pal);

        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        const activeAgent = getScopeVal('agent');
        const dimA = getDimAlpha();
        let hitAg = null;
        let hitAgIdx = -1;

        ags.forEach((ag, idx) => {
          const y0 = idx * lh;
          const col = ag.isMain ? pal.b : (idx % 2 === 1 ? pal.inj : pal.t);
          const isSel = Boolean(activeAgent && activeAgent === ag.name);
          const isHov = Boolean(!isBrushingHere && H && H.y >= y0 && H.y < y0 + lh);
          if (isHov) {
            hitAg = ag;
            hitAgIdx = idx;
          }
          if (isSel) {
            drawHighlightBox(ctx, 0, y0 + 0.5, w, Math.max(4, lh - 1), pal, { mode: 'selected', radius: 2.5 });
          } else if (isHov) {
            ctx.fillStyle = pal.selFill;
            fillRoundRect(ctx, 0, y0 + 0.5, w, Math.max(4, lh - 1), 2.5);
            ctx.fillStyle = pal.b;
            ctx.fillRect(0, y0 + 1, 2, Math.max(2, lh - 2));
          }

          ctx.globalAlpha = (!activeAgent || isSel || isHov) ? 1 : dimA;
          drawText(ctx, labels[idx], 4, y0 + lh / 2 + 3, 'left', col);
          if (idx > 0) {
            ctx.fillStyle = pal.grid;
            ctx.fillRect(x0, y0, pw, 1);
          }
          const subReqs = ld.asc.filter((r) => r.agentName === ag.name);
          const buckets = 32;
          const pts = [];
          for (let b = 0; b < buckets; b++) {
            const tA = -win + (b / buckets) * win;
            const tB = -win + ((b + 1) / buckets) * win;
            let cnt = 0;
            for (const r of subReqs) {
              const rEnd = r.relSec - shiftSec;
              const rStart = rEnd - Math.max(0.5, r.totalDurationSec || 1);
              if (rEnd >= tA && rStart <= tB) cnt += 1;
            }
            pts.push({ t: (tA + tB) * 0.5, v: cnt });
          }
          ctx.save();
          ctx.translate(x0, y0 + 2);
          const endPt = drawSparkPoints(ctx, pw, Math.max(8, lh - 4), pts, col, -win, 0, 0.22, 0, Math.max(1, fspArrMax(pts.map((p) => p.v), 0)));
          if (endPt) {
            drawGlowDot(ctx, Math.min(pw - 2.5, endPt.x), endPt.y, col, 2.0, idx * 0.55, pal);
          }
          ctx.restore();
          ctx.globalAlpha = 1;
        });

        cv._hit = hitAg ? `agent:${hitAg.name}` : null;
        if (hitAg && H && !isBrushingHere) {
          const agReqs = ld.asc.filter((r) => r.agentName === hitAg.name);
          showCanvasTip(ctx, w, h, cv, H.x, hitAgIdx * lh + lh * 0.5, [
            `${labels[hitAgIdx]} · ${agReqs.length} R`,
            hitAg.modelShort || ''
          ].filter(Boolean), pal);
        }
        drawBrushOverlay(ctx, h, cv, 0, h, pal, { minX: x0, maxX: x0 + pw });
      },

      ipclat(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const merged = [...st.ipcLatencySamples, ...st.liveTelemetrySamples]
          .sort((a, b) => a.tsMs - b.tsMs)
          .slice(-120);
        ctx.font = '8.5px "Cascadia Mono", Consolas, monospace';
        const x0 = measureAxisLeft(ctx, ['IPC', '16.7ms'], 40, w, 8);
        cv._axisLeft = x0;
        const pw = Math.max(24, w - x0);
        const win = 90;
        cv._brush = { kind: 'time', x0, pw, t0: -win, t1: 0 };
        cv._hit = null;

        const cobalt = pal.genCobalt || (pal.light ? '#2E74D6' : '#3B87E8');
        const pts = buildIpcTimelinePoints(win);
        const renPts = pts.map((p) => ({ t: p.t, v: p.rMs }));
        const maxV = Math.max(24, fspArrMax(pts.map((p) => Math.max(p.v, p.rMs || 0)), 0) * 1.12);
        const plotH = Math.max(8, h - 14);
        const yBudget = 2 + plotH * (1 - clampNum(16.7 / maxV, 0, 1));

        // 水平参考网格线与 16.7ms 帧预算红虚线
        ctx.fillStyle = pal.grid;
        ctx.fillRect(x0, 2, pw, 1);
        ctx.fillRect(x0, 2 + plotH, pw, 1);
        drawText(ctx, 'IPC', 0, 10, 'left', pal.g);
        drawText(ctx, '16.7ms', 0, clampNum(yBudget + 3, 19, h - 12), 'left', hexToRgba(pal.x, 0.92));
        drawText(ctx, '-90s', x0, h - 2, 'left', pal.sub);
        drawText(ctx, tr('fsp.now'), w - 2, h - 2, 'right', pal.sub);
        ctx.strokeStyle = hexToRgba(pal.x, 0.48);
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(x0, Math.round(yBudget) + 0.5);
        ctx.lineTo(w, Math.round(yBudget) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.save();
        ctx.translate(x0, 2);
        const renEnd = drawSparkPoints(ctx, pw, plotH, renPts, cobalt, -win, 0, 0.14, 0, maxV);
        const endPt = drawSparkPoints(ctx, pw, plotH, pts, pal.g, -win, 0, 0.24, 0, maxV);
        if (endPt) {
          drawGlowDot(ctx, Math.min(pw - 2.5, endPt.x), endPt.y, pal.g, 2.1, 0.15, pal);
        }
        ctx.restore();

        // 标出超 16.7ms 帧预算尖峰采样圆环 + 活跃 trange 常驻中性微透墨色选区框
        const bd = getMatchState().bounds;
        const activeTr = getScopeVal('trange');
        let selT1 = bd && bd.tMin != null ? bd.tMin : null;
        let selT2 = bd && bd.tMax != null ? bd.tMax : null;
        if (activeTr) {
          const tp = String(activeTr).split(',').map(Number);
          if (tp.length >= 2 && Number.isFinite(tp[0]) && Number.isFinite(tp[1])) {
            selT1 = Math.min(tp[0], tp[1]);
            selT2 = Math.max(tp[0], tp[1]);
          }
        }
        const hasSelWindow = selT1 != null && selT2 != null && selT2 >= -win && selT1 <= 0;
        if (endPt && Array.isArray(endPt.pts)) {
          endPt.pts.forEach((pt, idx) => {
            const meta = pt[2] || {};
            const isSpike = (meta.v || 0) > 16.7 || (meta.rMs || 0) > 16.7;
            const inSel = hasSelWindow && meta.t >= selT1 - 0.5 && meta.t <= selT2 + 0.5;
            if (isSpike || inSel) {
              const sx = x0 + pt[0];
              const sy = 2 + pt[1];
              ctx.save();
              ctx.beginPath();
              ctx.arc(sx, sy, isSpike ? 3.2 : 2.5, 0, Math.PI * 2);
              ctx.fillStyle = pal.cardBg;
              ctx.fill();
              ctx.strokeStyle = isSpike ? pal.x : pal.g;
              ctx.lineWidth = isSpike ? 1.5 : 1.3;
              ctx.stroke();
              ctx.restore();
            }
            if (inSel && renEnd && Array.isArray(renEnd.pts) && renEnd.pts[idx]) {
              const rpx = x0 + renEnd.pts[idx][0];
              const rpy = 2 + renEnd.pts[idx][1];
              ctx.save();
              ctx.beginPath();
              ctx.arc(rpx, rpy, 2.2, 0, Math.PI * 2);
              ctx.fillStyle = cobalt;
              ctx.fill();
              ctx.restore();
            }
          });
        }
        if (hasSelWindow) {
          const sx1 = clampNum(x0 + ((selT1 - (-win)) / win) * pw, x0, x0 + pw);
          const sx2 = clampNum(x0 + ((selT2 - (-win)) / win) * pw, x0, x0 + pw);
          const sp = resolveSnappedRect('ipclat', sx1, Math.max(sx1 + 4, sx2), 1, 2 + plotH, cv);
          const rwSel = Math.max(3, sp.x2 - sp.x1);
          ctx.save();
          ctx.fillStyle = pal.selFill;
          fillRoundRect(ctx, sp.x1, 1, rwSel, plotH + 2, 3);
          ctx.strokeStyle = pal.selStroke;
          ctx.lineWidth = 1.25;
          strokeRoundRect(ctx, Math.round(sp.x1) + 0.5, 1.5, Math.max(1, Math.round(rwSel) - 1), plotH + 1, 3);
          const inkHandle = pal.light ? 'rgba(28,29,34,0.72)' : 'rgba(236,236,239,0.82)';
          const hh = Math.min(18, (plotH + 2) * 0.42);
          const cy = 2 + plotH * 0.5;
          ctx.fillStyle = inkHandle;
          ctx.fillRect(sp.x1 + 1.5, cy - hh * 0.5, 1.4, hh);
          ctx.fillRect(sp.x2 - 2.9, cy - hh * 0.5, 1.4, hh);
          const nowTxt = tr('fsp.now');
          drawBrushBadge(ctx, w, h, sp.x1 + 5, 4, `${formatRelSec(selT1, nowTxt)} ~ ${formatRelSec(selT2, nowTxt)}`, pal);
          ctx.restore();
        }

        const last = merged[merged.length - 1];
        if (last) {
          drawText(ctx, `${last.latencyMs.toFixed(1)}ms · #${last.seq}`, w - 2, 10, 'right', pal.text);
        } else {
          drawText(ctx, `#${st.refreshSeq}`, w - 2, 10, 'right', pal.sub);
        }

        const H = st.hover.cv === cv ? st.hover : null;
        const isBrushingHere = Boolean(st.brush.on && st.brush.cv === cv && st.brush.moved);
        if (H && !isBrushingHere && H.x >= x0 && endPt && Array.isArray(endPt.pts) && endPt.pts.length) {
          const localX = H.x - x0;
          let near = endPt.pts[0];
          let bestDx = Math.abs(near[0] - localX);
          for (let i = 1; i < endPt.pts.length; i++) {
            const dx = Math.abs(endPt.pts[i][0] - localX);
            if (dx < bestDx) { bestDx = dx; near = endPt.pts[i]; }
          }
          if (bestDx <= 22) {
            const sx = x0 + near[0];
            const sy = 2 + near[1];
            const sampleMeta = near[2] || {};
            ctx.strokeStyle = pal.selStroke;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(Math.round(sx) + 0.5, 0);
            ctx.lineTo(Math.round(sx) + 0.5, h);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.save();
            ctx.beginPath();
            ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = pal.light ? 'rgba(255,255,255,0.92)' : 'rgba(14,15,18,0.88)';
            ctx.fill();
            ctx.strokeStyle = pal.g;
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();
            let nearReq = null;
            if (ld.asc.length) {
              const targetRel = sampleMeta.t || 0;
              nearReq = ld.asc.reduce((best, r) => (Math.abs(r.relSec - targetRel) < Math.abs(best.relSec - targetRel) ? r : best), ld.asc[0]);
              cv._hit = nearReq ? `req:${nearReq.n}` : null;
            }
            showCanvasTip(ctx, w, h, cv, sx, sy, [
              `IPC ${(sampleMeta.v || 0).toFixed(1)}ms · #${sampleMeta.seq || st.refreshSeq}`,
              nearReq ? `R${nearReq.n} · ${formatRelSec(sampleMeta.t || 0, tr('fsp.now'))}` : formatRelSec(sampleMeta.t || 0, tr('fsp.now'))
            ], pal);
          }
        }
        drawBrushOverlay(ctx, h, cv, 0, h, pal, { minX: x0, maxX: w });
      },

      ticksAll(ctx, w, h, cv, pal) {
        cv._brush = null;
        cv._hit = null;
        const sts = getLedger().steps;
        const sp = 4;
        const n = Math.min(sts.length, Math.floor(w / sp));
        for (let i = 0; i < n; i++) {
          const s = sts[i];
          const xx = w - (i + 1) * sp;
          const isLiveOrLatest = i === 0 || s.status === 'running';
          const baseH = Math.max(2, (h - 2) * clampNum(Math.log10(1 + (s.durationSec || 0.5)) / 1.4, 0.12, 1));
          const hh = isLiveOrLatest ? clampNum(baseH * (0.86 + 0.14 * st.pulse), 2, h - 1) : baseH;
          const col = s.isFailed ? pal.x : (s.lane === 'model' ? pal.b : (s.lane === 'command' ? pal.a : (s.lane === 'subagent' ? pal.inj : (s.lane === 'file' ? pal.t : pal.sys))));
          ctx.fillStyle = isLiveOrLatest ? hexToRgba(col, 0.65 + 0.35 * st.pulse) : hexToRgba(col, 0.82);
          ctx.fillRect(xx, h - hh, sp - 1.5, hh);
        }
      },

      hb(ctx, w, h, cv, pal) {
        cv._brush = null;
        cv._hit = null;
        const tNow = st.animSec || (Date.now() / 1000);
        const pts = [];
        for (let px = 0; px <= w; px += 1) {
          const tt = tNow - ((w - px) / Math.max(1, w)) * 5.2;
          const ph = ((tt % 1.8) + 1.8) % 1.8;
          const y = ph < 0.12
            ? (h / 2 - Math.sin((ph / 0.12) * Math.PI) * (h / 2 - 1.2))
            : (ph < 0.21
              ? (h / 2 + Math.sin(((ph - 0.12) / 0.09) * Math.PI) * (h / 3))
              : h / 2);
          pts.push([px, y]);
        }
        if (pts.length >= 2) {
          if (typeof ctx.createLinearGradient === 'function') {
            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, hexToRgba(pal.g, 0.14));
            grad.addColorStop(0.55, hexToRgba(pal.g, 0.62));
            grad.addColorStop(1, pal.g);
            ctx.strokeStyle = grad;
          } else {
            ctx.strokeStyle = pal.g;
          }
          ctx.beginPath();
          pts.forEach((p, idx) => { if (idx) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
          ctx.lineWidth = 1.45;
          ctx.lineJoin = 'round';
          ctx.stroke();
          const lastPt = pts[pts.length - 1];
          drawGlowDot(ctx, Math.max(2, lastPt[0] - 1.5), lastPt[1], pal.g, 1.7, 0, pal);
        }
      }
    };

    // 01 卡 12 宫格 4 阶段临界转折色判定（1 钴蓝 #338CED -> 2 青碧 #00A888 -> 3 暖琥珀 #E0A028 -> 4 珊瑚红 #E5534B）
    const resolveKpiStage4 = (ki, v, lo, hi) => {
      const span = Math.max(1e-4, hi - lo);
      const u = clampNum((v - lo) / span, 0, 1);
      if (ki === 0) return v < 26 ? 0 : (v < 50 ? 1 : (v < 74 ? 2 : 3));
      if (ki === 1) return v > 390 ? 0 : (v > 290 ? 1 : (v > 180 ? 2 : 3));
      if (ki === 3) return v >= 88 ? 0 : (v >= 76 ? 1 : (v >= 62 ? 2 : 3));
      if (ki === 5) return v <= 0.15 ? 0 : (v < 0.85 ? 2 : 3);
      if (ki === 8) return v < 1.8 ? 0 : (v < 3.4 ? 1 : (v < 5.5 ? 2 : 3));
      if (ki === 9) return v < 22 ? 0 : (v < 42 ? 1 : (v < 65 ? 2 : 3));
      if (ki === 4) return u < 0.38 ? 0 : (u < 0.78 ? 1 : 2);
      return u < 0.30 ? 0 : (u < 0.58 ? 1 : (u < 0.82 ? 2 : 3));
    };

    // Catmull-Rom 样条平滑细分（每段细分 4 个子采样点，让 KPI 正面迷你折线丝滑灵动不生硬）
    const subdivideKpiSpline = (rawPts, yMin, yMax) => {
      if (rawPts.length <= 2) return rawPts;
      const out = [];
      const n = rawPts.length;
      for (let i = 0; i < n - 1; i++) {
        const p0 = rawPts[Math.max(0, i - 1)];
        const p1 = rawPts[i];
        const p2 = rawPts[i + 1];
        const p3 = rawPts[Math.min(n - 1, i + 2)];
        const steps = 4;
        for (let s = 0; s < steps; s++) {
          const u = s / steps;
          const u2 = u * u;
          const u3 = u2 * u;
          const x = p1[0] + (p2[0] - p1[0]) * u;
          const yRaw = 0.5 * (
            (2 * p1[1])
            + (-p0[1] + p2[1]) * u
            + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2
            + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3
          );
          const y = clampNum(yRaw, yMin, yMax);
          const vInterp = p1[3] + (p2[3] - p1[3]) * u;
          out.push([x, y, p1[2], vInterp]);
        }
      }
      out.push(rawPts[n - 1]);
      return out;
    };

    for (let ki = 0; ki < 12; ki++) {
      DRAWERS[`kp${ki}`] = (ctx, w, h, cv, pal) => {
        const allowBrush = FSP_KPI_BRUSH_SET.has(ki);
        const ld = getLedger();
        const asc = ld.asc;
        const t = st.animSec;
        const win = resolveEffectiveScopeWinSec(ld);
        cv._brush = allowBrush ? { kind: 'time', x0: 0, pw: w, t0: -win, t1: 0 } : null;
        cv._hit = null;
        if (allowBrush) drawTimeBand(ctx, h, 0, w, -win, 0, pal);
        if (asc.length < 2) {
          if (allowBrush) drawBrushOverlay(ctx, h, cv, 0, h, pal);
          return;
        }
        const recentReqs = asc.slice(-30);
        const vals = recentReqs.map((r, ri) => {
          if (ki === 0) return (r.contextTokens / Math.max(1, ld.contextLimit)) * 100;
          if (ki === 1) return Math.max(0, (ld.compactThreshold - r.contextTokens) / 1000);
          if (ki === 2) return r.costUSD || 0;
          if (ki === 3) return r.cacheHitPct ?? 0;
          if (ki === 4) return r.tps || 0;
          if (ki === 5) {
            const flagScore = (r.isFailed ? 1.2 : 0) + (r.cacheBreak ? 0.8 : 0) + ((r.ttftSec || 0) > 4.5 ? 0.7 : 0) + (r.flags.includes('anomaly') ? 0.9 : 0);
            const prevR = ri > 0 ? recentReqs[ri - 1] : null;
            const prevFlag = prevR ? ((prevR.isFailed ? 0.5 : 0) + ((prevR.ttftSec || 0) / 14)) : 0.1;
            return Number((flagScore + prevFlag * 0.35 + ((r.ttftSec || 0) / 18)).toFixed(3));
          }
          if (ki === 6) return r.totalTokens / 1000;
          if (ki === 7) return r.totalDurationSec || 0;
          if (ki === 8) return r.ttftSec || 0;
          if (ki === 9) return r.outputTokens > 0 ? (r.thinkingTokens / r.outputTokens) * 100 : 0;
          if (ki === 10) return Math.abs(r.relSec);
          const agScore = (r.agentRole === 'subagent' ? 1.6 : 1.0) + (r.isStreaming ? 0.9 : 0) + ((r.tps || 40) / 90);
          return Number(agScore.toFixed(3));
        });
        const lo = fspArrMin(vals);
        const hi = Math.max(fspArrMax(vals), lo + 1e-4);
        const lvCols = pal.lv || ['#338CED', '#00A888', '#E0A028', '#E5534B'];
        const bandTop = 2;
        const bandBot = h - 2;
        const bandH = Math.max(5, bandBot - bandTop);
        const rawKpPts = vals.map((v, i) => {
          const x = (i / (vals.length - 1)) * (w - 3) + 1;
          const y = bandBot - ((v - lo) / (hi - lo)) * bandH;
          const sg = resolveKpiStage4(ki, v, lo, hi);
          return [x, y, sg, v];
        });
        const smoothPts = subdivideKpiSpline(rawKpPts, bandTop, bandBot).map((pt) => [
          pt[0],
          pt[1],
          resolveKpiStage4(ki, pt[3], lo, hi)
        ]);
        const kpPts = rawKpPts;

        // 按 4 阶段临界转折切分连续分段（在交界中点平滑衔接，零断缝）
        const runs = [];
        let curRun = { sg: smoothPts[0][2], pts: [[smoothPts[0][0], smoothPts[0][1]]] };
        for (let i = 1; i < smoothPts.length; i++) {
          const pPrev = smoothPts[i - 1];
          const pCur = smoothPts[i];
          if (pCur[2] === curRun.sg) {
            curRun.pts.push([pCur[0], pCur[1]]);
          } else {
            const mx = (pPrev[0] + pCur[0]) * 0.5;
            const my = (pPrev[1] + pCur[1]) * 0.5;
            curRun.pts.push([mx, my]);
            runs.push(curRun);
            curRun = { sg: pCur[2], pts: [[mx, my], [pCur[0], pCur[1]]] };
          }
        }
        runs.push(curRun);

        const kpBreath = Math.sin((t + ki * 0.42) * 2.2);
        const topFillAlpha = clampNum(0.28 + 0.04 * kpBreath, 0.20, 0.34);
        for (const run of runs) {
          if (run.pts.length < 2) continue;
          const segCol = lvCols[run.sg] || lvCols[0];
          ctx.beginPath();
          run.pts.forEach((pt, idx) => { if (idx) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
          ctx.lineTo(run.pts[run.pts.length - 1][0], h);
          ctx.lineTo(run.pts[0][0], h);
          ctx.closePath();
          if (typeof ctx.createLinearGradient === 'function') {
            const grad = ctx.createLinearGradient(0, bandTop, 0, h);
            grad.addColorStop(0, hexToRgba(segCol, topFillAlpha));
            grad.addColorStop(1, hexToRgba(segCol, 0.02));
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = hexToRgba(segCol, topFillAlpha * 0.58);
          }
          ctx.fill();

          ctx.beginPath();
          run.pts.forEach((pt, idx) => { if (idx) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); });
          ctx.strokeStyle = hexToRgba(segCol, 0.95);
          ctx.lineWidth = 1.65;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        const lastPt = kpPts[kpPts.length - 1];
        const endCol = lvCols[lastPt[2]] || lvCols[0];
        cv._kpStages = [...new Set(runs.map((r) => r.sg))];
        cv._kpColors = [...new Set(runs.map((r) => lvCols[r.sg] || lvCols[0]))];
        drawGlowDot(ctx, Math.max(2, lastPt[0] - 1.2), lastPt[1], endCol, 1.8, ki * 0.42, pal);

        const H = allowBrush && st.hover.cv === cv ? st.hover : null;
        if (H && !(st.brush.on && st.brush.cv === cv)) {
          const idx = clampNum(Math.round((H.x / Math.max(1, w)) * (recentReqs.length - 1)), 0, recentReqs.length - 1);
          const rq = recentReqs[idx];
          const pt = kpPts[idx];
          if (pt && rq) {
            ctx.beginPath();
            ctx.arc(pt[0], pt[1], 2.8, 0, Math.PI * 2);
            ctx.fillStyle = pal.light ? pal.b : '#ffffff';
            ctx.fill();
            const vDisp = ki === 0 || ki === 3 || ki === 9 ? `${vals[idx].toFixed(1)}%`
              : (ki === 2 ? (rq.isPriced ? formatUsd(vals[idx], 3) : tr('fsp.unpriced'))
                : (ki === 4 ? `${Math.round(vals[idx])} t/s`
                  : (ki === 1 || ki === 6 ? `${vals[idx].toFixed(1)}K` : `${vals[idx].toFixed(1)}`)));
            showCanvasTip(ctx, w, h, cv, pt[0], pt[1], [`R${rq.n} · ${vDisp}`, tr('fsp.kpi.brushTip')], pal);
          }
        }
        if (allowBrush) drawBrushOverlay(ctx, h, cv, 0, h, pal);
      };
    }

    function syncCanvasCursor(cv) {
      if (!cv || !cv.style) return;
      let curCursor = 'default';
      if (st.brush.on && st.brush.cv === cv) {
        curCursor = 'grabbing';
      } else if (cv._hit) {
        curCursor = 'pointer';
      } else if (cv._brush) {
        if (cv._brush.kind === 'spdist' && st.hover.cv === cv && st.hover.x < (cv._brush.x0 - 4)) {
          curCursor = 'default';
        } else {
          curCursor = 'grab';
        }
      }
      if (cv._fspCur !== curCursor) {
        cv._fspCur = curCursor;
        cv.style.cursor = curCursor;
      }
    }

    function drawSingleCanvas(cv, cachedRect = null) {
      if (!cv || !cv.isConnected) return;
      const rect = cachedRect || (cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 0, height: 0 });
      const rw = Math.round(rect.width || cv.clientWidth || 0);
      const rh = Math.round(rect.height || cv.clientHeight || 0);
      if (rw <= 0 || rh <= 0) return;
      const pal = getPalette();
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
      const W = Math.round(rw * dpr);
      const H = Math.round(rh * dpr);
      if (cv.width !== W || cv.height !== H) {
        cv.width = W;
        cv.height = H;
      }
      const ctx = cv.getContext?.('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rw, rh);
      const isHoverTarget = st.hover.cv === cv;
      if (isHoverTarget) _currentDrawTipShown = false;
      const vKey = cv.dataset.fspV || '';
      const fn = DRAWERS[vKey];
      if (fn) {
        fn(ctx, rw, rh, cv, pal);
      } else if (/^ag(\d+)$/.test(vKey)) {
        drawAgentSpark(Number(vKey.slice(2)), ctx, rw, rh, cv, pal);
      }
      syncCanvasCursor(cv);
      if (isHoverTarget && (!_currentDrawTipShown || st.brush.on)) {
        hideFloatTip();
      }
    }

    function scheduleSingleCanvasDraw(cv, cachedRect = null) {
      if (!cv || st.disposed) return;
      if (typeof requestAnimationFrame !== 'function') {
        drawSingleCanvas(cv, cachedRect);
        return;
      }
      st.hoverPendingMap.set(cv, cachedRect || null);
      if (st.hoverRafId) return;
      st.hoverRafId = requestAnimationFrame(() => {
        st.hoverRafId = 0;
        if (st.disposed || !st.mounted) {
          st.hoverPendingMap.clear();
          return;
        }
        const batch = Array.from(st.hoverPendingMap.entries());
        st.hoverPendingMap.clear();
        for (const [targetCv, rectHint] of batch) {
          drawSingleCanvas(targetCv, rectHint);
        }
      });
    }

    function getConnectedCanvases(root) {
      if (!st.canvasListDirty && Array.isArray(st.cachedCanvases)) {
        let allAlive = true;
        for (let i = 0; i < st.cachedCanvases.length; i += 1) {
          if (!st.cachedCanvases[i]?.isConnected) {
            allAlive = false;
            break;
          }
        }
        if (allAlive) return st.cachedCanvases;
      }
      st.cachedCanvases = Array.from(root.querySelectorAll('canvas[data-fsp-v]'));
      st.canvasListDirty = false;
      return st.cachedCanvases;
    }

    function drawAllCanvases(forceAll = false) {
      const root = qs('#fsp-root');
      if (!root) return;
      if (st.activeTipCv && !st.activeTipCv.isConnected) hideFloatTip();
      const tDrawStart = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      stepUnmatchedAlpha();
      const pal = getPalette();
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
      const canvases = getConnectedCanvases(root);

      // 滚动视口可见性裁剪：仅重绘处于滚动视口（含 ±48px 预热缓冲）内的 Canvas
      const panelEl = getPanelEl();
      const panelRect = panelEl?.getBoundingClientRect ? panelEl.getBoundingClientRect() : null;
      const winH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 0;
      let visTop = 0;
      let visBottom = 0;
      if (panelRect && panelRect.height > 20) {
        visTop = winH > 0 ? Math.max(0, panelRect.top) : panelRect.top;
        visBottom = winH > 0 ? Math.min(winH, panelRect.bottom) : panelRect.bottom;
      } else if (winH > 0) {
        visTop = 0;
        visBottom = winH;
      }
      const canCull = !forceAll && (visBottom - visTop > 20);

      const measured = [];
      let culledCount = 0;
      for (const cv of canvases) {
        const rect = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 0, height: 0, top: 0, bottom: 0 };
        const rw = Math.round(rect.width || cv.clientWidth || 0);
        const rh = Math.round(rect.height || cv.clientHeight || 0);
        if (rw <= 0 || rh <= 0) continue;
        // 兼容向下滚动后滚出视口上方的负 rect.bottom，同时避免 jsdom 全 0 mock 误裁
        const hasRectBounds = (rect.height > 0) || (rect.top !== 0) || (rect.bottom !== 0);
        if (canCull && hasRectBounds && (rect.bottom < visTop - 48 || rect.top > visBottom + 48)) {
          culledCount += 1;
          continue;
        }
        measured.push({ cv, rw, rh });
      }
      _currentDrawTipShown = false;
      for (const item of measured) {
        const { cv, rw, rh } = item;
        const W = Math.round(rw * dpr);
        const H = Math.round(rh * dpr);
        if (cv.width !== W || cv.height !== H) {
          cv.width = W;
          cv.height = H;
        }
        const ctx = cv.getContext?.('2d');
        if (!ctx) continue;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rw, rh);
        const vKey = cv.dataset.fspV || '';
        const fn = DRAWERS[vKey];
        if (fn) {
          fn(ctx, rw, rh, cv, pal);
        } else if (/^ag(\d+)$/.test(vKey)) {
          drawAgentSpark(Number(vKey.slice(2)), ctx, rw, rh, cv, pal);
        }
        syncCanvasCursor(cv);
      }
      if (!st.hover.cv || st.brush.on || !_currentDrawTipShown) {
        hideFloatTip();
      }
      const tDrawEnd = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      st.lastCanvasDrawDurationMs = Number(Math.max(0.05, tDrawEnd - tDrawStart).toFixed(2));
      st.lastViewportCanvasCount = measured.length;
      st.lastCulledCanvasCount = culledCount;
      // 刚完成全视口重绘，清掉已被本帧涵盖的待合并单卡悬停绘制避免同周期背靠背双画
      if (st.hoverPendingMap.size > 0) {
        for (const item of measured) st.hoverPendingMap.delete(item.cv);
        if (st.hoverPendingMap.size === 0 && st.hoverRafId && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(st.hoverRafId);
          st.hoverRafId = 0;
        }
      }
      const alphaTarget = getMatchState().on ? 0.22 : 1.0;
      if (!prefersReducedMotionNow() && Math.abs(alphaTarget - st.unmatchedAlpha) > 0.008 && !st.disposed && st.mounted && typeof requestAnimationFrame === 'function') {
        scheduleDraw();
      }
    }

    function scheduleDraw(opts = null) {
      if (st.disposed || st.rafId) return;
      const isLight = Boolean(opts && opts.lightResize);
      if (isLight) {
        const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        if (st.lastLightDrawAt && (now - st.lastLightDrawAt) < 80) return;
        st.lastLightDrawAt = now;
      }
      if (typeof requestAnimationFrame === 'function') {
        st.rafId = requestAnimationFrame(() => {
          st.rafId = 0;
          drawAllCanvases();
        });
      } else {
        drawAllCanvases();
      }
    }

    // ==================== 顶部控制区、搜索索引、定制配置器与详情抽屉 ====================
    function resolvePanelWidthBand(w) {
      if (w < 460) return 'xs';
      if (w < 560) return 'sm';
      if (w < 960) return 'md';
      return 'lg';
    }

    function positionOverlayInRoot(popEl, anchorEl, { preferredW = 448, minW = 260, align = 'right' } = {}) {
      const rootEl = qs('#fsp-root');
      if (!popEl || !rootEl) return { width: preferredW, left: 10, top: 36, maxHeight: 420 };
      const panelEl = getPanelEl();
      const rootRect = typeof rootEl.getBoundingClientRect === 'function'
        ? rootEl.getBoundingClientRect()
        : { left: 0, top: 0, right: 800, bottom: 720, width: 800, height: 720 };
      const panelRect = typeof panelEl?.getBoundingClientRect === 'function'
        ? panelEl.getBoundingClientRect()
        : rootRect;
      // 使用不包含纵向滚动条的内容可用宽度 rootEl.clientWidth 计算定位，防止窄栏压盖滚动条
      const measuredRootW = Number(rootEl.clientWidth || 0) || Number(panelEl?.clientWidth || 0) || Number(rootRect.width || 0) || 420;
      const rootW = Math.max(1, Math.floor(measuredRootW));
      const isNarrow = rootW < 460;
      const marginX = isNarrow ? 10 : 14;
      const maxAvailW = Math.max(1, rootW - marginX * 2);
      const popWidth = isNarrow
        ? maxAvailW
        : Math.min(preferredW, Math.max(Math.min(minW, maxAvailW), maxAvailW));
      const btnRect = typeof anchorEl?.getBoundingClientRect === 'function' ? anchorEl.getBoundingClientRect() : null;
      const btnLocalLeft = btnRect && btnRect.width > 0 ? (btnRect.left - rootRect.left) : marginX;
      const btnLocalRight = btnRect && btnRect.width > 0 ? (btnRect.right - rootRect.left) : (rootW - marginX);
      const btnLocalBottom = btnRect && btnRect.height > 0 ? (btnRect.bottom - rootRect.top) : 30;
      const minTopInPanel = Math.max(6, Math.round(panelRect.top - rootRect.top + 6));
      let top = Math.max(minTopInPanel, Math.round(btnLocalBottom + 6));
      const rawLeft = align === 'right'
        ? (isRtl() ? btnLocalLeft : (btnLocalRight - popWidth))
        : (isRtl() ? (btnLocalRight - popWidth) : btnLocalLeft);
      const left = isNarrow
        ? marginX
        : clampNum(Math.round(rawLeft), marginX, Math.max(marginX, rootW - popWidth - marginX));
      const vpBottom = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : (panelRect.top + 720);
      const panelVisBottom = panelRect.bottom > panelRect.top ? Math.min(panelRect.bottom, vpBottom) : vpBottom;
      const bottom = Math.min(panelVisBottom, rootRect.bottom || vpBottom) - rootRect.top - 8;
      if (bottom - top < 280) top = Math.max(minTopInPanel, 6 - rootRect.top);
      const maxHeight = Math.max(1, Math.floor(bottom - top));
      popEl.setAttribute('data-short',String(maxHeight < 340));
      popEl.style.maxWidth = `${maxAvailW}px`;
      popEl.style.width = `${popWidth}px`;
      popEl.style.left = `${left}px`;
      popEl.style.top = `${top}px`;
      popEl.style.maxHeight = `${maxHeight}px`;
      return { width: popWidth, left, top, maxHeight };
    }

    function writeHandoffToClipboard(text) {
      const str = String(text || '');
      if (!str) return false;
      const fallbackExecCopy = () => {
        try {
          if (typeof document === 'undefined' || !document.body) return false;
          const ta = document.createElement('textarea');
          ta.value = str;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
          document.body.appendChild(ta);
          try {
            ta.select();
            return Boolean(typeof document.execCommand === 'function' && document.execCommand('copy'));
          } finally {
            ta.remove();
          }
        } catch {
          return false;
        }
      };
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          void Promise.resolve(navigator.clipboard.writeText(str)).catch(() => { fallbackExecCopy(); });
          return true;
        }
      } catch { }
      return fallbackExecCopy();
    }

    function renderPresetBar() {
      const pb = qs('#fsp-pbar');
      if (!pb) return;
      const curActive = getShadowRoot()?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null);
      let focusRestoreSel = '';
      if (curActive && pb.contains?.(curActive)) {
        const presetIdAttr = curActive.getAttribute?.('data-fsp-preset');
        const actAttr = curActive.getAttribute?.('data-fsp-act');
        if (presetIdAttr) {
          const escId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(presetIdAttr) : presetIdAttr.replace(/"/g, '\\"');
          focusRestoreSel = `[data-fsp-preset="${escId}"]`;
        } else if (actAttr) {
          const escAct = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(actAttr) : actAttr.replace(/"/g, '\\"');
          focusRestoreSel = `[data-fsp-act="${escAct}"]`;
        }
      }
      const allPresets = getVisiblePresets();
      const canDelete = allPresets.length > 1;
      const visCnt = st.cardsCfg.filter((c) => c.vis).length;
      let html = '';
      for (const p of allPresets) {
        const act = st.presetId === p.id;
        const cnt = act ? visCnt : (p.items?.length || 0);
        const pName = p.nameKey ? tr(p.nameKey) : p.name;
        const pDesc = p.descKey ? tr(p.descKey) : (p.desc || '');
        html += `<button class="fsp-pbtn${act ? ' fsp-on' : ''}" type="button" aria-pressed="${act ? 'true' : 'false'}" data-fsp-preset="${escHtml(p.id)}" title="${escHtml(pDesc)}">`
          + `${escHtml(pName)}<span class="fsp-cntbadge">${cnt}</span>`
          + (act && st.modified ? '<i class="fsp-moddot"></i>' : '')
          + (canDelete ? `<span class="fsp-px" role="button" tabindex="-1" aria-label="${escHtml(tr('fsp.preset.delTip'))}" data-fsp-delpreset="${escHtml(p.id)}" title="${escHtml(tr('fsp.preset.delTip'))}">×</span>` : '')
          + '</button>';
      }
      if (st.modified) {
        html += `<button class="fsp-gbtn" type="button" data-fsp-act="resetpreset">${escHtml(tr('fsp.preset.reset'))}</button>`;
      }
      if (Array.isArray(st.deletedBuiltinPresets) && st.deletedBuiltinPresets.length > 0) {
        html += `<button class="fsp-gbtn fsp-rst" type="button" data-fsp-act="restorebuiltin">${escHtml(tr('fsp.preset.restoreBuiltin'))}</button>`;
      }
      html += '<span class="fsp-psp"></span>';
      const handoffActive = st.handoffCopiedUntil > Date.now() && st.handoffCopiedChars > 0;
      const handoffLabel = handoffActive
        ? tr('fsp.handoff.copied', { n: st.handoffCopiedChars })
        : tr('fsp.handoff.btn');
      const handoffTip = tr('fsp.handoff.tip');
      html += `<button class="fsp-gbtn fsp-handoff-btn${handoffActive ? ' fsp-handoff-ok' : ''}" type="button" data-fsp-act="copyhandoff" title="${escHtml(handoffTip)}">${escHtml(handoffLabel)}</button>`;
      html += `<button class="fsp-cbtn${st.custOpen ? ' fsp-on' : ''}" type="button" aria-expanded="${st.custOpen ? 'true' : 'false'}" data-fsp-act="opencust">${escHtml(tr('fsp.cust.btn', { n: visCnt, total: FULL_PANEL_CARD_META.length }))}</button>`;
      const guideTip = st.guideHidden ? tr('fsp.guide.openBtn') : tr('fsp.guide.hideBtn');
      html += `<button class="fsp-gbtn fsp-gbtn-icon${!st.guideHidden ? ' fsp-on' : ''}" type="button" data-fsp-act="toggleguide" aria-label="${escHtml(guideTip)}" title="${escHtml(guideTip)}" aria-expanded="${st.guideHidden ? 'false' : 'true'}">?</button>`;
      pb.innerHTML = html;
      if (focusRestoreSel) {
        const nextFocusEl = pb.querySelector?.(focusRestoreSel);
        if (nextFocusEl) {
          try { nextFocusEl.focus?.({ preventScroll: true }); } catch { }
        }
      }
      // 预设栏内容变化后通知外层合并顶栏重新核对单行/折行留白
      const auxBar = pb.parentElement?.id === 'dock-aux-context-bar' ? pb.parentElement : null;
      if (auxBar) {
        auxBar._lastAuxFitKey = '';
        if (typeof auxBar._requestAuxHeaderFit === 'function') {
          try { auxBar._requestAuxHeaderFit(); } catch { }
        }
      }
    }

    function renderGuideBar() {
      const g = qs('#fsp-guide');
      if (!g) return;
      // 已切换至核心三视图等其他预设时自动收起首次引导横幅（除非用户手动点 ? 展开），避免文案自相矛盾并释放卡片空间
      const shouldHide = Boolean(st.guideHidden || (!st.guideOpen && st.presetId !== 'panorama'));
      toggleCls(g, 'fsp-hide', shouldHide);
      const guideBase = tr('fsp.guide.text');
      const hintExtra = tr('fsp.fb.idleHint');
      const guideFull = (hintExtra && hintExtra !== 'fsp.fb.idleHint' && !guideBase.includes(hintExtra))
        ? `${guideBase} · ${hintExtra}`
        : guideBase;
      const showTry3Btn = st.presetId !== 'triad';
      g.innerHTML = `<span class="fsp-gt">${escHtml(guideFull)}</span>`
        + (showTry3Btn ? `<button type="button" data-fsp-act="try3">${escHtml(tr('fsp.guide.try3'))}</button>` : '')
        + `<button type="button" data-fsp-act="opencust">${escHtml(tr('fsp.guide.customize'))}</button>`
        + `<button type="button" class="fsp-gx" data-fsp-act="hideguide">${escHtml(tr('fsp.guide.dismiss'))}</button>`;
    }

    function renderFsBar() {
      const fb = qs('#fsp-fsbar');
      if (!fb) return;
      toggleCls(fb, 'fsp-on', Boolean(st.fsId));
      if (!st.fsId) {
        fb.innerHTML = '';
        return;
      }
      fb.innerHTML = `<button id="fsp-fsback" type="button" data-fsp-act="exitfs">${escHtml(tr('fsp.fs.backFull'))}</button>`
        + `<span class="fsp-mu">${escHtml(tr('fsp.fs.switchLabel'))}</span>`
        + FULL_PANEL_CARD_META.map((m) => `<button type="button" class="fsp-fspill${st.fsId === m.id ? ' fsp-on' : ''}" data-fsp-fsgo="${escHtml(m.id)}" aria-pressed="${st.fsId === m.id ? 'true' : 'false'}">${escHtml(tr(m.titleKey))}</button>`).join('')
        + `<span class="fsp-fstag">${escHtml(tr('fsp.fs.specTag'))}</span>`;
    }

    function renderFilterBar() {
      const rootEl = qs('#fsp-root');
      const fb = qs('#fsp-fb');
      if (!fb) return;
      const sc = fb.querySelector('.fsp-scopes');
      const cntEl = fb.querySelector('.fsp-cnt');
      const qInp = qs('#fsp-q');
      const panelW = Math.round(rootEl?.clientWidth || fb.clientWidth || getPanelEl()?.clientWidth || 720);
      const wBand = resolvePanelWidthBand(panelW);
      if (rootEl) rootEl.setAttribute('data-fsp-w', wBand);

      const fullPh = tr('fsp.search.placeholder');
      const mdPhRaw = tr('fsp.search.placeholderMd');
      const mdPh = mdPhRaw !== 'fsp.search.placeholderMd' ? mdPhRaw : fullPh;
      const shortPhRaw = tr('fsp.search.placeholderCompact');
      const shortPh = shortPhRaw !== 'fsp.search.placeholderCompact' ? shortPhRaw : fullPh;
      const nextPh = panelW >= 960 ? fullPh : (panelW >= 560 ? mdPh : shortPh);
      toggleCls(fb, 'fsp-narrow-q', panelW < 560);
      if (qInp && qInp.placeholder !== nextPh) {
        qInp.placeholder = nextPh;
      }
      if (!sc || !cntEl) return;

      const mm = getMatchState();
      const ld = getLedger();
      const sortEntries = Object.entries(st.sorts);
      const sortColLabelMap = {
        n: 'fsp.col.req',
        ctx: 'fsp.col.ctx',
        delta: 'fsp.col.delta',
        hit: 'fsp.col.hit',
        out: 'fsp.col.out',
        think: 'fsp.col.thinking',
        ttft: 'fsp.col.ttft',
        tps: 'fsp.kpi.speed',
        cost: 'fsp.col.cost',
        dur: 'fsp.col.dur',
        tok: 'fsp.col.tokens',
        fresh: 'fsp.col.fresh',
        cache: 'fsp.col.cache',
        step: 'fsp.col.step',
        lane: 'fsp.col.lane',
        cat: 'fsp.col.category',
        share: 'fsp.col.share',
        file: 'fsp.col.file',
        cmd: 'fsp.col.command',
        exit: 'fsp.col.exit',
        status: 'fsp.col.status',
        agent: 'fsp.col.agent',
        model: 'fsp.col.model',
        time: 'fsp.col.time',
        turn: 'fsp.col.turn',
        rate: 'fsp.col.unitPrice',
        max: 'fsp.col.max',
        avg: 'fsp.col.avg',
        count: 'fsp.col.count',
        tool: 'fsp.col.tool',
        source: 'fsp.col.source',
        attr: 'fsp.col.attr',
        added: 'fsp.col.added',
        removed: 'fsp.col.removed',
        range: 'fsp.col.range',
        prog: 'fsp.col.program',
        fail: 'fsp.col.failCount',
        impact: 'fsp.col.impact',
        diag: 'fsp.col.diagnosis',
        mod: 'fsp.col.module',
        field: 'fsp.col.field',
        coverage: 'fsp.col.coverage',
        precision: 'fsp.col.precision',
        latency: 'fsp.col.latency'
      };
      const sortStr = sortEntries.map(([, s]) => {
        const lk = sortColLabelMap[s.col];
        const colDisp = lk ? tr(lk) : s.col;
        return `${colDisp}${s.dir === 'desc' ? '▼' : '▲'}`;
      }).join(' ');
      const spotBaseTip = tr('fsp.spotlight.tip');
      const idleTipExtra = tr('fsp.fb.idleHint');
      const spotTitle = (idleTipExtra && idleTipExtra !== 'fsp.fb.idleHint')
        ? `${spotBaseTip} · ${idleTipExtra}`
        : spotBaseTip;
      const spotBtn = `<button type="button" class="fsp-spotbtn${st.spotlight ? ' fsp-on' : ''}" data-fsp-fb="spot" aria-pressed="${st.spotlight ? 'true' : 'false'}" title="${escHtml(spotTitle)}"><span aria-hidden="true">✦ </span>${escHtml(tr('fsp.spotlight.btn'))}</button>`;
      const hasAny = Boolean(st.winScope || st.chain.length || st.extras.length);

      let pathHtml = '';
      if (hasAny) {
        pathHtml = `<span class="fsp-droot" role="button" tabindex="0" data-fsp-fb="root">${escHtml(tr('fsp.all'))}</span>`;
        if (st.winScope) {
          pathHtml += `<span class="fsp-dsep">›</span><span class="fsp-wchip" role="button" tabindex="0" data-fsp-fb="winopen"><i>◷ ${escHtml(kindLabel(st.winScope.k))}</i><b>${escHtml(formatScopeLabel(st.winScope))}</b><span class="fsp-x" role="button" tabindex="0" aria-label="${escHtml(tr('fsp.close'))}" data-fsp-fb="winrm">×</span></span>`;
        }
        st.chain.forEach((c, idx) => {
          const isCur = idx === st.chain.length - 1;
          pathHtml += `<span class="fsp-dsep">›</span><span class="fsp-dnode${isCur ? ' fsp-cur' : ''}" role="button" tabindex="0" data-fsp-fb="chto:${idx}"><i>${idx + 1}·${escHtml(kindLabel(c.k))}</i>${escHtml(formatScopeLabel(c))}<span class="fsp-x" role="button" tabindex="0" aria-label="${escHtml(tr('fsp.close'))}" data-fsp-fb="chrm:${idx}">×</span></span>`;
        });
        st.extras.forEach((c, idx) => {
          pathHtml += `<span class="fsp-dsep">+</span><span class="fsp-dnode fsp-ext" role="button" tabindex="0" data-fsp-fb="exrm:${idx}"><i>${escHtml(kindLabel(c.k))}</i>${escHtml(formatScopeLabel(c))}<span class="fsp-x" aria-hidden="true">×</span></span>`;
        });
      }

      const sortBtn = sortStr ? `<button type="button" class="fsp-spill" data-fsp-fb="clrsort">${escHtml(tr('fsp.sortPill', { s: sortStr }))} ×</button>` : '';
      const rstBtn = hasAny ? `<button type="button" class="fsp-fbtn" data-fsp-fb="root">${escHtml(tr('fsp.reset'))}</button>` : '';
      const drBtn = (st.chain.length || st.winScope) ? `<button type="button" class="fsp-fbtn fsp-dbtn" data-fsp-fb="dr" aria-expanded="${st.drawerOpen ? 'true' : 'false'}">${escHtml(tr('fsp.drawer.btn'))} ${st.drawerOpen ? '▾' : '▸'}</button>` : '';
      const hasActiveFilters = Boolean(pathHtml || sortBtn);
      fb.setAttribute('data-fsp-idle', hasActiveFilters ? 'false' : 'true');
      sc.innerHTML = spotBtn + (hasActiveFilters ? (pathHtml + sortBtn + rstBtn + drBtn) : '');

      const nar = panelW < 560;
      const matchedStepCnt = mm.matchedSteps ? mm.matchedSteps.size : mm.steps.size;
      cntEl.innerHTML = mm.on
        ? (nar ? `<b>${mm.reqs.size}</b>R·<b>${matchedStepCnt}</b>S` : `${escHtml(tr('fsp.fb.linked'))} <b>${mm.reqs.size}</b>/${ld.requests.length} R · <b>${matchedStepCnt}</b> S`)
        : (nar ? `${ld.requests.length}R·${ld.steps.length}S` : `${ld.requests.length} R · ${ld.steps.length} S · ${ld.files.length} F`);
    }

    function renderCustPopover() {
      const pop = qs('#fsp-custpop');
      if (!pop) return;
      toggleCls(pop, 'fsp-on', Boolean(st.custOpen));
      pop.setAttribute?.('aria-hidden', st.custOpen ? 'false' : 'true');
      if (!st.custOpen) return;
      const prevListScroll = pop.querySelector('.fsp-clist')?.scrollTop || 0;
      const prevInputEl = pop.querySelector('#fsp-cpname');
      const prevInputVal = prevInputEl?.value || '';
      const curActive = getShadowRoot()?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null);
      let restoreSel = '';
      let inputSelStart = null;
      let inputSelEnd = null;
      if (curActive && pop.contains?.(curActive)) {
        if (curActive.id === 'fsp-cpname') {
          restoreSel = '#fsp-cpname';
          if (typeof curActive.selectionStart === 'number') inputSelStart = curActive.selectionStart;
          if (typeof curActive.selectionEnd === 'number') inputSelEnd = curActive.selectionEnd;
        } else if (curActive.dataset?.fspCtog) {
          restoreSel = `.fsp-ctoggle[data-fsp-ctog="${curActive.dataset.fspCtog}"]`;
        } else if (curActive.dataset?.fspCspan) {
          restoreSel = `.fsp-spb[data-fsp-cspan="${curActive.dataset.fspCspan}"]`;
        } else if (curActive.dataset?.fspAct) {
          restoreSel = `[data-fsp-act="${curActive.dataset.fspAct}"]`;
        }
      }
      const btn = qs('#fsp-pbar .fsp-cbtn');
      const geom = positionOverlayInRoot(pop, btn, { preferredW: 448, minW: 260, align: 'right' });
      pop.setAttribute('data-compact', geom.width < 430 ? 'true' : 'false');

      const spOpts = [[6, '1/4'], [8, '1/3'], [12, '1/2'], [14, '7/12'], [16, '2/3'], [24, tr('fsp.cust.fullWidth')]];
      const dragTip = tr('fsp.cust.dragTip');
      let html = `<div class="fsp-chd"><b>${escHtml(tr('fsp.cust.title'))}</b><button type="button" class="fsp-gbtn" data-fsp-act="closecust">${escHtml(tr('fsp.close'))} ×</button></div>`;
      html += `<div class="fsp-csub">${escHtml(tr('fsp.cust.desc'))}</div><div class="fsp-clist">`;
      st.cardsCfg.forEach((c, idx) => {
        const effSp = st.lastBoxes[c.id]?.sp24 || c.span24;
        html += `<div class="fsp-crow${c.vis ? ' fsp-lit' : ' fsp-off'}" data-fsp-cid="${escHtml(c.id)}" data-fsp-cidx="${idx}">`
          + `<div class="fsp-crow-main">`
          + `<span class="fsp-cdrag" data-fsp-cdrag="${escHtml(c.id)}" title="${escHtml(dragTip !== 'fsp.cust.dragTip' ? dragTip : '')}" aria-hidden="true">⠿</span>`
          + `<button type="button" class="fsp-ctoggle${c.vis ? ' fsp-on' : ''}" data-fsp-ctog="${escHtml(c.id)}" role="switch" aria-checked="${c.vis ? 'true' : 'false'}">`
          + `<i class="fsp-csq" aria-hidden="true"></i><b class="fsp-cname">${escHtml(cardTitle(c.id))}</b></button>`
          + `</div>`
          + `<div class="fsp-spans">${spOpts.map(([v, l]) => {
            const spOn = c.vis && Math.abs(effSp - v) <= 1;
            return `<button type="button" class="fsp-spb${spOn ? ' fsp-on' : ''}" aria-pressed="${spOn ? 'true' : 'false'}" data-fsp-cspan="${escHtml(c.id)}:${v}">${escHtml(l)}</button>`;
          }).join('')}</div>`
          + `</div>`;
      });
      html += `</div><div class="fsp-csave"><input id="fsp-cpname" type="text" placeholder="${escHtml(tr('fsp.cust.savePh'))}" aria-label="${escHtml(tr('fsp.cust.savePh'))}" maxlength="32" value="${escHtml(prevInputVal)}"><button type="button" data-fsp-act="savepreset">${escHtml(tr('fsp.cust.saveBtn'))}</button></div>`;
      const restoreBuiltinTxt = tr('fsp.preset.restoreBuiltin');
      const hasDeletedBuiltin = Array.isArray(st.deletedBuiltinPresets) && st.deletedBuiltinPresets.length > 0;
      html += `<div class="fsp-cacts">`
        + `<button type="button" data-fsp-act="selall12">${escHtml(tr('fsp.cust.all12'))}</button>`
        + `<button type="button" data-fsp-act="only3">${escHtml(tr('fsp.cust.only3'))}</button>`
        + `<button type="button" data-fsp-act="resetpreset">${escHtml(tr('fsp.preset.reset'))}</button>`
        + `<button type="button" class="${hasDeletedBuiltin ? 'fsp-act-hi' : ''}" data-fsp-act="restorebuiltin">${escHtml(restoreBuiltinTxt)}</button>`
        + `</div>`;
      pop.innerHTML = html;
      const listEl = pop.querySelector('.fsp-clist');
      if (listEl && prevListScroll > 0) listEl.scrollTop = prevListScroll;
      if (restoreSel) {
        const nextFocusEl = pop.querySelector(restoreSel);
        if (nextFocusEl) {
          try { nextFocusEl.focus?.({ preventScroll: true }); } catch { }
          if (restoreSel === '#fsp-cpname' && inputSelStart != null && inputSelEnd != null && typeof nextFocusEl.setSelectionRange === 'function') {
            try { nextFocusEl.setSelectionRange(inputSelStart, inputSelEnd); } catch { }
          }
        }
      }
    }

    const QCAT_KEYS = ['all', 'prompt', 'skill', 'file', 'cmd', 'ev', 'req'];

    function getCachedSearchBase() {
      const ld = getLedger();
      const baseKey = `${st.ledgerSig}|${getLang()}`;
      if (st.searchBaseKey === baseKey && Array.isArray(st.searchBaseItems)) {
        return st.searchBaseItems;
      }
      const items = [];
      const pushItem = (grp, tag, title, meta, f, queryOnly = false) => {
        items.push({
          grp,
          tag,
          title,
          meta,
          f,
          queryOnly,
          haystack: `${tag} ${title} ${meta}`.toLowerCase()
        });
      };
      for (const p of ld.prompts) {
        pushItem('prompt', p.id, p.title, p.reqStart != null ? `R${p.reqStart}–R${p.reqEnd}` : '', `prompt:${p.id}`);
      }
      for (const x of (ld.contextStructure.injectedItems || [])) {
        pushItem('skill', x.kind, x.scope ? `${x.name} (${x.scope})` : x.name, formatTokK(x.tokens), x.itemId ? `inj:${x.itemId}` : `cat:${x.category || 'skills'}`);
      }
      const colAgent = tr('fsp.col.agent');
      const agentMainLbl = tr('fsp.agentMain');
      for (const ag of ld.agents) {
        pushItem('skill', colAgent, ag.isMain ? agentMainLbl : ag.name, `${ag.reqCount} R`, `agent:${ag.name}`);
      }
      const colFile = tr('fsp.col.file');
      for (const f of ld.files) {
        pushItem('file', colFile, f.basename, `+${f.addedLines} -${f.removedLines} · ${tr(`fsp.fileTest.${f.testStatus}`)}`, `file:${f.basename}`);
      }
      const colCmd = tr('fsp.col.command');
      const seenCmd = new Set();
      for (const c of ld.commands) {
        if (seenCmd.has(c.command)) continue;
        seenCmd.add(c.command);
        pushItem('cmd', colCmd, c.command, c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : tr(`fsp.status.${c.status === 'unknown' ? 'unknownExit' : c.status}`), `cmd:${c.command}`);
      }
      const colEv = tr('fsp.col.event');
      for (const ev of ld.events) {
        const dispSum = formatEventDisplaySummary(ev);
        pushItem('ev', colEv, `${ev.stepIndex != null ? `S${ev.stepIndex} ` : ''}${dispSum}`, ev.deltaTokens ? formatTokK(ev.deltaTokens) : '', ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`);
      }
      const colReq = tr('fsp.col.req');
      for (let ri = 0; ri < ld.requests.length; ri += 1) {
        const r = ld.requests[ri];
        pushItem('req', colReq, `R${r.n} (S${r.stepIndex} · ${r.modelShort})`, `${formatTokK(r.contextTokens)} · ${r.ttftSec != null ? `${r.ttftSec.toFixed(1)}s` : '—'}`, `req:${r.n}`, ri >= 12);
      }
      const colStep = tr('fsp.col.step');
      for (const s of ld.steps.slice(0, 60)) {
        pushItem('req', colStep, `S${s.stepId} ${s.summary}`, `R${s.reqNum || '—'} · ${tr(`fsp.lane.${s.lane}`)}`, `step:${s.stepId}`, true);
      }
      st.searchBaseKey = baseKey;
      st.searchBaseItems = items;
      return items;
    }

    function buildSearchIndex(q, cat = 'all') {
      const baseItems = getCachedSearchBase();
      const lq = String(q || '').trim().toLowerCase();
      const out = [];
      for (let i = 0; i < baseItems.length; i += 1) {
        const it = baseItems[i];
        if (!lq && it.queryOnly) continue;
        if (cat !== 'all' && cat !== it.grp) continue;
        if (lq && !it.haystack.includes(lq)) continue;
        out.push({ grp: it.grp, tag: it.tag, title: it.title, meta: it.meta, f: it.f });
      }
      if (!lq && cat === 'all') {
        const pick = [];
        const perGrp = new Map();
        for (const it of out) {
          const cnt = perGrp.get(it.grp) || 0;
          if (cnt < 3) { perGrp.set(it.grp, cnt + 1); pick.push(it); }
        }
        return pick;
      }
      return out.slice(0, 26);
    }

    const highlightMatch = (txt, q) => {
      const s = String(txt || '');
      const lq = String(q || '').trim().toLowerCase();
      if (!lq) return escHtml(s);
      const idx = s.toLowerCase().indexOf(lq);
      if (idx < 0) return escHtml(s);
      return `${escHtml(s.slice(0, idx))}<mark>${escHtml(s.slice(idx, idx + lq.length))}</mark>${escHtml(s.slice(idx + lq.length))}`;
    };

    function closeSearchPop() {
      const pop = qs('#fsp-qpop');
      pop?.classList?.remove('fsp-on');
      const inp = qs('#fsp-q');
      if (inp) {
        inp.setAttribute?.('aria-expanded', 'false');
        inp.removeAttribute?.('aria-activedescendant');
      }
    }

    function renderSearchPop(forceOpen = false) {
      const pop = qs('#fsp-qpop');
      const box = qs('#fsp-qbox');
      if (!pop || !box) return;
      toggleCls(box, 'fsp-has', Boolean(st.qStr));
      if (!forceOpen && !pop.classList.contains('fsp-on')) {
        qs('#fsp-q')?.setAttribute?.('aria-expanded', 'false');
        return;
      }
      positionOverlayInRoot(pop, box, { preferredW: 440, minW: 260, align: 'left' });
      const items = buildSearchIndex(st.qStr, st.qCat);
      if (st.qAct >= items.length) st.qAct = Math.max(0, items.length - 1);
      let html = `<div class="fsp-qcats" role="tablist">${QCAT_KEYS.map((ck) => `<span class="fsp-qcat${st.qCat === ck ? ' fsp-on' : ''}" role="tab" tabindex="-1" aria-selected="${st.qCat === ck ? 'true' : 'false'}" data-fsp-qcat="${ck}">${escHtml(tr(`fsp.search.cat.${ck}`))}</span>`).join('')}</div>`;
      const grouped = new Map();
      items.forEach((it, idx) => {
        if (!grouped.has(it.grp)) grouped.set(it.grp, []);
        grouped.get(it.grp).push({ ...it, idx });
      });
      for (const [gk, arr] of grouped.entries()) {
        html += `<div class="fsp-qsec">${escHtml(tr(`fsp.search.cat.${gk}`))} (${arr.length})</div>`;
        html += arr.map((x) => `<div id="fsp-qi-${x.idx}" class="fsp-qi${x.idx === st.qAct ? ' fsp-act' : ''}" role="option" aria-selected="${x.idx === st.qAct ? 'true' : 'false'}" data-fsp-qi="${escHtml(x.f)}"><span class="fsp-qtag">${escHtml(x.tag)}</span><span class="fsp-qn">${highlightMatch(x.title, st.qStr)}</span><span class="fsp-qm">${highlightMatch(x.meta, st.qStr)}</span></div>`).join('');
      }
      if (!items.length && st.qStr.trim()) {
        html += `<div id="fsp-qi-fulltext" class="fsp-qi fsp-act" role="option" aria-selected="true" data-fsp-qi="q:${escHtml(st.qStr.trim())}"><span class="fsp-qtag">${escHtml(tr('fsp.search.fullText'))}</span><span class="fsp-qn">${escHtml(st.qStr.trim())}</span><span class="fsp-qm">Enter</span></div>`;
      }
      html += `<div class="fsp-qfoot"><span>${escHtml(tr('fsp.search.footHint'))}</span><span>Esc</span></div>`;
      pop.innerHTML = html;
      pop.classList.add('fsp-on');
      const qInpEl = qs('#fsp-q');
      if (qInpEl) {
        qInpEl.setAttribute?.('aria-expanded', 'true');
        const activeOptId = items.length ? `fsp-qi-${st.qAct}` : (st.qStr.trim() ? 'fsp-qi-fulltext' : '');
        if (activeOptId) qInpEl.setAttribute?.('aria-activedescendant', activeOptId);
        else qInpEl.removeAttribute?.('aria-activedescendant');
      }
      try { pop.querySelector?.('.fsp-qi.fsp-act')?.scrollIntoView?.({ block: 'nearest' }); } catch { }
    }

    function buildDrawerDetailHtml(node) {
      const ld = getLedger();
      const pal = getPalette();
      const kv = (pairs) => `<div class="fsp-kv">${pairs.map(([k, v, f, cls]) => `<div${f ? ` role="button" tabindex="0" data-fsp-f="${escHtml(f)}"` : ''}><span>${escHtml(k)}</span><b class="${cls || ''}">${v}</b></div>`).join('')}</div>`;
      const hbar = (pct, col, leftHtml, rightHtml, f) => `<div class="fsp-hr"${f ? ` role="button" tabindex="0" data-fsp-f="${escHtml(f)}"` : ''}><span class="fsp-hr-l">${leftHtml}</span><div class="fsp-hb2"><i style="width:${(clampNum(pct, 0, 1) * 100).toFixed(1)}%;background:${col}"></i></div><span class="fsp-hr-r">${rightHtml}</span></div>`;
      const miniHist = (vals, col, fmtMax) => {
        const clean = vals.filter((v) => Number.isFinite(v) && v >= 0);
        if (!clean.length) return '';
        const mx = Math.max(1e-6, fspArrMax(clean, 0));
        const B = 24;
        const bins = new Array(B).fill(0);
        for (const v of clean) bins[Math.min(B - 1, Math.floor((v / mx) * B))] += 1;
        const bm = Math.max(1, ...bins);
        const sorted = [...clean].sort((a, b) => a - b);
        const p50 = sorted[Math.floor(sorted.length * 0.5)] || 0;
        return `<div class="fsp-hist">${bins.map((n) => `<i style="height:${n ? Math.max(6, (n / bm) * 100) : 0}%;background:${col}"></i>`).join('')}</div>`
          + `<div class="fsp-hx"><span>0</span><span>P50 ${p50.toFixed(1)}</span><span>${escHtml(fmtMax(mx))}</span></div>`;
      };
      const stepTable = (sts, tid = 'dr_s') => renderSortableTable({
        tableId: tid,
        cls: 'fsp-li3',
        columns: [
          { key: 'step', label: tr('fsp.col.step') },
          { key: 'type', label: tr('fsp.col.type') },
          { key: 'summary', label: tr('fsp.col.content') },
          { key: 'req', label: tr('fsp.col.req') },
          { key: 'dur', label: tr('fsp.col.dur') }
        ],
        rows: sts.slice(0, 45).map((s) => ({
          f: `step:${s.stepId}`,
          warn: s.isFailed,
          cells: [
            `S${s.stepId}`,
            `${dotSpan(laneColor(s.lane))}${escHtml(tr(`fsp.lane.${s.lane}`))}`,
            escHtml(s.summary),
            s.reqNum != null ? `R${s.reqNum}` : '—',
            s.durationSec != null ? (s.isFailed ? `<span class="fsp-bad">${s.durationSec.toFixed(1)}s</span>` : `${s.isEstimated ? tr('fsp.approxPrefix') : ''}${s.durationSec.toFixed(1)}s`) : '—'
          ],
          sv: [s.stepId, s.lane, s.summary, s.reqNum || 0, s.durationSec ?? -1]
        })),
        emptyText: tr('fsp.emptySteps')
      });
      const reqBars = (list, metricFn, col, fmtFn) => {
        if (!list.length) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyRequests'))}</p>`;
        const vals = list.map((r) => Math.max(0, Number(metricFn(r)) || 0));
        const mx = Math.max(1e-9, fspArrMax(vals, 0));
        return list.slice(0, 20).map((r, i) => hbar(vals[i] / mx, col, `R${r.n} <span class="fsp-mu">${escHtml(r.modelShort)}</span>`, escHtml(fmtFn(vals[i], r)), `req:${r.n}`)).join('');
      };
      const aggReqsKv = (rs) => {
        let tok = 0; let fresh = 0; let co = 0; let priced = 0; let ttSum = 0; let ttCnt = 0; let failCnt = 0;
        for (const r of rs) {
          tok += r.totalTokens;
          fresh += r.freshInputTokens;
          if (r.isPriced && Number.isFinite(r.costUSD)) { co += r.costUSD; priced++; }
          if (Number.isFinite(r.ttftSec)) { ttSum += r.ttftSec; ttCnt++; }
          if (r.isFailed || rxOf(r.n).fail) failCnt++;
        }
        return kv([
          [tr('fsp.col.req'), String(rs.length)],
          [tr('fsp.col.tokens'), escHtml(formatTokM(tok)), 'tok:total'],
          [tr('fsp.col.cost'), priced > 0 ? escHtml(formatUsd(co, 3)) : escHtml(tr('fsp.unpriced')), 'tok:cost'],
          [tr('fsp.col.ttft'), ttCnt > 0 ? `${(ttSum / ttCnt).toFixed(1)}s` : '—', 'phase:ttft'],
          [tr('fsp.col.fresh'), `+${formatTokK(fresh)}`, 'tok:fresh'],
          [tr('fsp.flag.failed'), String(failCnt), failCnt > 0 ? 'flag:failed' : '', failCnt > 0 ? 'fsp-bad' : '']
        ]);
      };
      const topByCount = (arr, keyFn) => {
        const m = new Map();
        for (const item of arr) {
          const k = keyFn(item);
          if (k) m.set(k, (m.get(k) || 0) + 1);
        }
        return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
      };
      const stepMixBars = (sts) => {
        const t = topByCount(sts, (s) => s.lane);
        if (!t.length) return `<p class="fsp-mu">${escHtml(tr('fsp.emptySteps'))}</p>`;
        const mx = Math.max(1, ...t.map((x) => x[1]));
        const cMap = { model: pal.b, command: pal.a, file: pal.t, search: pal.sub, subagent: pal.light ? '#1B9E5A' : '#2DA893', background: pal.sub };
        return t.map(([lane, n]) => hbar(n / mx, cMap[lane] || pal.sub, escHtml(tr(`fsp.lane.${lane}`)), escHtml(tr('fsp.drawer.stepsCount', { n })), `tool:${lane}`)).join('');
      };
      const topFilesBars = (sts) => {
        const t = topByCount(sts, (s) => s.fileRef).slice(0, 8);
        if (!t.length) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyFiles'))}</p>`;
        const mx = Math.max(1, ...t.map((x) => x[1]));
        return t.map(([fn, n]) => hbar(n / mx, pal.t, escHtml(fn), escHtml(tr('fsp.drawer.runsCount', { n })), `file:${fn}`)).join('');
      };
      const topCmdsBars = (sts) => {
        const t = topByCount(sts.filter((s) => s.lane === 'command' || s.lane === 'background'), (s) => s.summary).slice(0, 8);
        if (!t.length) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyCommands'))}</p>`;
        const mx = Math.max(1, ...t.map((x) => x[1]));
        return t.map(([cmd, n]) => hbar(n / mx, pal.a, escHtml(cmd), escHtml(tr('fsp.drawer.runsCount', { n })), `cmd:${cmd}`)).join('');
      };

      const rs = getMatchedReqs();
      const sts = getMatchedSteps();

      // 1. req
      if (node.k === 'req') {
        const r = reqByNum(node.v);
        if (!r) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyRequests'))}</p>`;
        const x = rxOf(r.n);
        const pool = getParentReqs();
        const idx = pool.indexOf(r);
        const pv = pool[idx + 1];
        const nx = pool[idx - 1];
        const outD = Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0));
        const pObj = ld.prompts.find((p) => p.reqStart != null && p.reqEnd != null && r.n >= p.reqStart && r.n <= p.reqEnd);
        let html = `<div class="fsp-dt"><b>R${r.n}</b><span class="fsp-mu">S${r.stepIndex} · ${escHtml(formatClock(r.timestampMs))} · ${scopeLink(`agent:${r.agentName}`, escHtml(r.agentName === 'main' ? tr('fsp.agentMain') : r.agentName))} · ${scopeLink(`model:${r.model}`, escHtml(r.modelShort))}</span><span class="fsp-nav">${pv ? `<span class="fsp-lk" data-fsp-f="req:${pv.n}" data-fsp-sib="1">‹ R${pv.n}</span>` : ''} ${nx ? `<span class="fsp-lk" data-fsp-f="req:${nx.n}" data-fsp-sib="1">R${nx.n} ›</span>` : ''}</span></div>`;
        if (pObj) html += `<div class="fsp-tags">${scopeLink(`prompt:${pObj.id}`, `<em>${escHtml(pObj.id)}: ${escHtml(pObj.title.slice(0, 32))}</em>`)}</div>`;
        const flagList = r.flags.filter((f) => f !== 'anomaly');
        if (flagList.length) {
          html += `<div class="fsp-tags">${flagList.map((f) => {
            const fTip = f === 'cache_break' ? formatCacheBreakTip(r) : '';
            return scopeLink(`flag:${f}`, `<em>${escHtml(tr(`fsp.flag.${f}`))}</em>`, fTip);
          }).join('')}</div>`;
        }
        const reqKvRows = [
          [tr('fsp.col.ctx'), escHtml(formatTokK(r.contextTokens)), 'cat:all'],
          [tr('fsp.col.fresh'), escHtml(formatTokK(r.freshInputTokens)), 'tok:fresh'],
          ...((r.cacheWriteTokens || 0) > 0
            ? [[tr('fsp.tok.cacheWrite'), escHtml(formatTokK(r.cacheWriteTokens)), 'tok:cache_write', r.cacheRewriteSpike ? 'fsp-wa' : '']]
            : []),
          [tr('fsp.col.cache'), escHtml(formatTokK(r.cacheReadTokens)), 'tok:cache'],
          [tr('fsp.col.hit'), r.cacheHitPct != null ? `${r.cacheHitPct.toFixed(1)}%` : '—', 'flag:low_cache', r.cacheHitPct != null && r.cacheHitPct < 60 ? 'fsp-bad' : ''],
          [tr('fsp.col.out'), r.outputTokens.toLocaleString('en'), 'tok:out'],
          [tr('fsp.col.thinking'), r.thinkingTokens.toLocaleString('en'), 'tok:thinking'],
          [tr('fsp.col.ttft'), r.ttftSec != null ? `${r.ttftSec.toFixed(1)}s` : '—', 'phase:ttft', (r.ttftSec || 0) > 6 ? 'fsp-wa' : ''],
          ['t/s', r.tps != null ? String(Math.round(r.tps)) : '—', 'phase:out'],
          [tr('fsp.col.cost'), r.isPriced ? escHtml(formatUsd(r.costUSD, 4)) : escHtml(tr('fsp.unpriced')), 'tok:cost']
        ];
        if (r.cacheBreak) {
          reqKvRows.push([tr('fsp.drawer.cacheBreakReason'), escHtml(formatCacheBreakShort(r)), 'flag:cache_break', 'fsp-wa']);
        }
        html += kv(reqKvRows);
        html += `<h4>${escHtml(tr('fsp.drawer.phaseBar'))} (${r.totalDurationSec.toFixed(1)}s)</h4>`
          + `<div class="fsp-ph"><span data-fsp-f="phase:ttft" style="flex:${Math.max(r.ttftSec || 0, 0.01)};background:var(--ag-viz-system-mid)">${r.ttftSec ? `${r.ttftSec.toFixed(1)}s` : ''}</span><span data-fsp-f="phase:out" style="flex:${Math.max(outD, 0.01)};background:var(--ag-viz-output-mid)">${outD > 0.1 ? `${outD.toFixed(1)}s` : ''}</span><span data-fsp-f="phase:tool" style="flex:${Math.max(r.toolDurationSec, 0.01)};background:var(--ag-viz-tool-mid)">${r.toolDurationSec > 0 ? `${r.toolDurationSec.toFixed(1)}s` : ''}</span></div>`;
        if (pv) {
          const dCtx = r.contextTokens - pv.contextTokens;
          html += `<h4>${escHtml(tr('fsp.drawer.comparePrev', { n: pv.n }))}</h4><div class="fsp-cmp"><span>${escHtml(tr('fsp.col.ctx'))}: ${dCtx >= 0 ? '+' : ''}${formatTokK(dCtx)}</span><span>${escHtml(tr('fsp.col.out'))}: ${r.outputTokens - pv.outputTokens >= 0 ? '+' : ''}${r.outputTokens - pv.outputTokens}</span></div>`;
        }
        html += `<h4>${escHtml(tr('fsp.drawer.stepsInReq', { n: x.steps.length }))}</h4>${stepTable(x.steps, 'dr_reqs')}`;
        html += `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(x.steps)}`;
        html += `<h4>${escHtml(tr('fsp.drawer.topCmds'))}</h4>${topCmdsBars(x.steps)}`;
        const relEvs = ld.events.filter((ev) => ev.reqNum === r.n);
        if (relEvs.length) {
          html += `<h4>${escHtml(tr('fsp.drawer.evSummary'))}</h4>` + renderSortableTable({
            tableId: 'dr_ev',
            cls: 'fsp-li',
            columns: [{ key: 'step', label: tr('fsp.col.step') }, { key: 'ev', label: tr('fsp.col.event') }, { key: 'delta', label: tr('fsp.col.delta') }],
            rows: relEvs.map((ev) => {
              const dispSum = formatEventDisplaySummary(ev);
              return {
                f: `ev:${ev.type}`,
                cells: [ev.stepIndex != null ? `S${ev.stepIndex}` : '—', escHtml(dispSum), ev.deltaTokens ? formatTokK(ev.deltaTokens) : '—'],
                sv: [ev.stepIndex || 0, dispSum, ev.deltaTokens]
              };
            })
          });
        }
        return html;
      }

      // 2. step
      if (node.k === 'step') {
        const s = stepById(node.v);
        if (!s) return `<p class="fsp-mu">${escHtml(tr('fsp.emptySteps'))}</p>`;
        const allStepsAsc = [...ld.steps].sort((a, b) => a.stepId - b.stepId);
        const sIdx = allStepsAsc.findIndex((x) => x.stepId === s.stepId);
        const pv = sIdx > 0 ? allStepsAsc[sIdx - 1] : null;
        const nx = sIdx >= 0 && sIdx < allStepsAsc.length - 1 ? allStepsAsc[sIdx + 1] : null;
        const exitDisp = (s.lane === 'command' || s.lane === 'background')
          ? (s.exitCode != null ? String(s.exitCode) : tr(`fsp.status.${s.status === 'unknown' ? 'unknownExit' : s.status}`))
          : '—';
        let html = `<div class="fsp-dt"><b>S${s.stepId}</b><span class="fsp-mu">${escHtml(formatClock(s.startMs))} · ${scopeLink(`tool:${s.opName || s.lane}`, escHtml(s.opName || s.lane))}${s.reqNum != null ? ` · ${scopeLink(`req:${s.reqNum}`, `R${s.reqNum}`)}` : ''}</span><span class="fsp-nav">${pv ? `<span class="fsp-lk" data-fsp-f="step:${pv.stepId}" data-fsp-sib="1">‹ S${pv.stepId}</span>` : ''} ${nx ? `<span class="fsp-lk" data-fsp-f="step:${nx.stepId}" data-fsp-sib="1">S${nx.stepId} ›</span>` : ''}</span></div>`;
        html += `<pre class="fsp-code">${escHtml(s.summary)}</pre>` + kv([
          [tr('fsp.col.dur'), s.durationSec != null ? `${s.isEstimated ? tr('fsp.approxPrefix') : ''}${s.durationSec.toFixed(1)}s` : '—'],
          [tr('fsp.col.req'), s.reqNum != null ? `R${s.reqNum}` : '—', s.reqNum != null ? `req:${s.reqNum}` : ''],
          [tr('fsp.col.tokens'), s.tokens > 0 ? `+${formatTokK(s.tokens)}` : '—'],
          [tr('fsp.col.tool'), escHtml(s.opName || s.lane), `tool:${s.opName || s.lane}`],
          [tr('fsp.col.exit'), escHtml(exitDisp), s.isFailed ? 'flag:failed' : '', s.isFailed ? 'fsp-bad' : ''],
          [tr('fsp.col.file'), s.fileRef ? escHtml(s.fileRef) : '—', s.fileRef ? `file:${s.fileRef}` : '']
        ]);
        if (s.lane === 'command' || s.lane === 'background') {
          const same = ld.steps.filter((x) => (x.lane === 'command' || x.lane === 'background') && x.summary === s.summary);
          const prog = String(s.summary || '').split(/\s+/)[0] || 'cmd';
          html += `<h4>${escHtml(tr('fsp.drawer.sameCmd', { n: same.length }))} · ${scopeLink(`prog:${prog}`, escHtml(prog))}</h4>${stepTable(same, 'dr_samecmd')}`;
        }
        if (s.fileRef) {
          const fops = ld.steps.filter((x) => x.fileRef === s.fileRef);
          html += `<h4>${escHtml(tr('fsp.drawer.fileAllOps', { n: fops.length }))}</h4>${stepTable(fops, 'dr_fops')}`;
        }
        if (s.lane === 'model' && s.reqNum != null) {
          const reqObj = reqByNum(s.reqNum);
          if (reqObj) html += `<h4>${escHtml(tr('fsp.col.req'))}</h4>${reqBars([reqObj], (q) => q.totalDurationSec, pal.b, (v) => `${v.toFixed(1)}s`)}`;
        }
        return html;
      }

      // 3. prompt
      if (node.k === 'prompt') {
        const p = promptById(node.v);
        if (!p) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyData'))}</p>`;
        return `<div class="fsp-dt"><b>${escHtml(p.id)}</b><span class="fsp-mu">${p.reqStart != null ? `R${p.reqStart}–R${p.reqEnd}` : ''} ${p.firstStep != null ? `· S${p.firstStep}` : ''}</span></div>`
          + `<pre class="fsp-code">${escHtml(p.title)}</pre>`
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.stepMix'))}</h4>${stepMixBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topExpReqs'))}</h4>${reqBars(rs, (r) => r.costUSD || r.totalTokens, pal.g, (v, r) => (r.isPriced ? formatUsd(r.costUSD, 3) : formatTokK(r.totalTokens)))}`
          + `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(sts)}`;
      }

      // 4. file
      if (node.k === 'file') {
        const fl = ld.files.find((f) => f.basename === node.v || f.path === node.v) || { basename: node.v, path: node.v, primaryKind: 'read', addedLines: 0, removedLines: 0, readCount: 0, writeCount: 0, testStatus: 'read_only', operations: [] };
        const ops = sts.filter((s) => s.fileRef === fl.basename || s.fileRef === node.v);
        const reqNums = Array.from(new Set(ops.map((s) => s.reqNum).filter((n) => n != null)));
        const tsCls = fl.testStatus === 'tested_ok' ? 'fsp-ok' : (fl.testStatus === 'tested_fail' ? 'fsp-bad' : (fl.testStatus === 'untested' ? 'fsp-wa' : 'fsp-mu'));
        const filePathStr = String(fl.path || fl.basename || '');
        const hasPath = Boolean(filePathStr && (/[\\/]/.test(filePathStr) || /^[a-zA-Z]:/.test(filePathStr)));
        const pvKey = `file:${filePathStr}`;
        const isExpanded = !st.previewCollapsedFiles.has(pvKey);
        const hlRange = extractRecentFileLineRange(fl);
        let html = `<div class="fsp-dt"><b>${escHtml(fl.basename)}</b><span class="fsp-mu">${escHtml(fl.primaryKind)}</span></div>`;
        html += `<div class="fsp-pv-bar" data-testid="fsp-file-actions">`
          + (readSessionFileFn ? `<button type="button" class="fsp-pv-btn${isExpanded ? ' fsp-on' : ''}" aria-expanded="${isExpanded ? 'true' : 'false'}" data-fsp-pv-act="toggle-file-pv" data-fsp-pv-key="${escHtml(pvKey)}" data-testid="fsp-file-toggle-preview">${escHtml(isExpanded ? tr('fsp.preview.hideSource') : tr('fsp.preview.showSource'))}</button>` : '')
          + (hasPath && revealLocalFileFn ? `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="reveal-file" data-fsp-pv-path="${escHtml(filePathStr)}" data-testid="fsp-file-reveal">${escHtml(tr('fsp.preview.reveal'))}</button>` : '')
          + (hasPath && isIdeBridgeFn() && openSessionFileInIdeFn ? `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="open-ide-file" data-fsp-pv-path="${escHtml(filePathStr)}">${escHtml(tr('fsp.preview.openInEditor'))}</button>` : '')
          + (readSessionFileFn ? `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="copy-pv" data-fsp-pv-key="${escHtml(pvKey)}" data-testid="fsp-file-copy">${escHtml(tr('fsp.preview.copy'))}</button>` : '')
          + `</div>`;
        if (readSessionFileFn && isExpanded) {
          const rangeMeta = hlRange ? ` data-fsp-hl-start="${hlRange.start}" data-fsp-hl-end="${hlRange.end}"` : '';
          html += `<div class="fsp-codeview-slot" data-fsp-codeview-kind="file" data-fsp-codeview-key="${escHtml(pvKey)}" data-fsp-codeview-path="${escHtml(filePathStr)}"${rangeMeta} data-testid="fsp-file-codeview"></div>`;
        }
        html += kv([
          [tr('fsp.col.diff'), `<span class="fsp-ok">+${fl.addedLines}</span> <span class="fsp-bad">-${fl.removedLines}</span>`],
          [tr('fsp.file.readOp'), String(fl.readCount), 'tool:read_file'],
          [tr('fsp.col.op'), String(fl.writeCount), 'tool:edit_file'],
          [tr('fsp.col.req'), String(reqNums.length)],
          [tr('fsp.col.testState'), escHtml(tr(`fsp.fileTest.${fl.testStatus}`)), '', tsCls],
          [tr('fsp.col.step'), fl.lastStepIndex != null ? `S${fl.lastStepIndex}` : '—', fl.lastStepIndex != null ? `step:${fl.lastStepIndex}` : '']
        ]);
        html += `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: ops.length }))}</h4>${stepTable(ops, 'dr_file')}`;
        if (reqNums.length) {
          html += `<h4>${escHtml(tr('fsp.drawer.involvedReqs'))}</h4><div class="fsp-tags">${reqNums.slice(0, 24).map((n) => scopeLink(`req:${n}`, `<em>R${n}</em>`)).join('')}</div>`;
        }
        const co = topByCount(ld.steps.filter((s) => reqNums.includes(s.reqNum) && s.fileRef && s.fileRef !== fl.basename), (s) => s.fileRef).slice(0, 6);
        if (co.length) {
          const mx = Math.max(1, co[0][1]);
          html += `<h4>${escHtml(tr('fsp.drawer.coFiles'))}</h4>${co.map(([fn, n]) => hbar(n / mx, pal.t, escHtml(fn), escHtml(tr('fsp.drawer.runsCount', { n })), `file:${fn}`)).join('')}`;
        }
        return html;
      }

      // 4.5 inj (受控规则 / 记忆 / Skill / MCP 注入项原地源码预览)
      if (node.k === 'inj') {
        const itemId = String(node.v || '').trim();
        const found = (ld.contextStructure?.injectedItems || []).find((x) => x.itemId === itemId)
          || st.adHocInjectedItems.get(itemId)
          || { itemId, kind: 'rule', name: itemId, scope: '', tokens: 0, category: 'rules' };
        const pvKey = `inj:${itemId}`;
        const scopeDisp = found.scope || found.server || found.meta || '—';
        let html = `<div class="fsp-dt"><b>${escHtml(found.name || found.label || itemId)}</b><span class="fsp-mu">${escHtml(found.kind || 'rule')}</span></div>`;
        html += kv([
          [tr('fsp.col.type'), escHtml(found.kind || 'rule')],
          [tr('fsp.preview.scopeLabel'), escHtml(scopeDisp)],
          [tr('fsp.col.tokens'), found.tokens > 0 ? `${found.isEstimated ? tr('fsp.approxPrefix') : ''}${formatTokK(found.tokens)}` : '—']
        ]);
        html += `<div class="fsp-pv-bar" data-testid="fsp-inj-actions">`
          + (revealContextItemFn ? `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="reveal-inj" data-fsp-pv-id="${escHtml(itemId)}" data-testid="fsp-inj-reveal">${escHtml(tr('fsp.preview.reveal'))}</button>` : '')
          + (isIdeBridgeFn() && openContextItemInIdeFn ? `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="open-ide-inj" data-fsp-pv-id="${escHtml(itemId)}">${escHtml(tr('fsp.preview.openInEditor'))}</button>` : '')
          + `<button type="button" class="fsp-pv-btn" data-fsp-pv-act="copy-pv" data-fsp-pv-key="${escHtml(pvKey)}" data-testid="fsp-inj-copy">${escHtml(tr('fsp.preview.copy'))}</button>`
          + `</div>`;
        html += `<div class="fsp-codeview-slot" data-fsp-codeview-kind="inj" data-fsp-codeview-key="${escHtml(pvKey)}" data-fsp-codeview-id="${escHtml(itemId)}" data-testid="fsp-inj-codeview"></div>`;
        return html;
      }

      // 5. cmd
      if (node.k === 'cmd') {
        const runs = getMatchedCommands().filter((c) => c.command === node.v);
        const durs = runs.map((c) => c.durationSec).filter((v) => Number.isFinite(v) && v >= 0);
        const mx = durs.length ? fspArrMax(durs, 0) : 0;
        const avg = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null;
        const failCnt = runs.filter((c) => c.status === 'failed').length;
        const okCnt = runs.filter((c) => c.status === 'completed').length;
        const known = failCnt + okCnt;
        const prog = runs[0]?.program || String(node.v).split(/\s+/)[0] || 'cmd';
        let html = `<div class="fsp-dt"><b>${escHtml(node.v)}</b><span class="fsp-mu">${scopeLink(`prog:${prog}`, escHtml(prog))}</span></div>`;
        html += kv([
          [tr('fsp.col.count'), String(runs.length)],
          [tr('fsp.col.failCount'), String(failCnt), failCnt ? 'flag:failed' : '', failCnt ? 'fsp-bad' : ''],
          [tr('fsp.col.avg'), avg != null ? `${avg.toFixed(1)}s` : '—'],
          [tr('fsp.col.max'), durs.length ? `${mx.toFixed(1)}s` : '—'],
          [tr('fsp.col.successRate'), known > 0 ? `${Math.round((okCnt / known) * 100)}%` : '—'],
          [tr('fsp.col.req'), String(new Set(runs.map((c) => c.reqNum).filter((n) => n != null)).size)]
        ]);
        const barMx = Math.max(0.1, mx);
        html += `<h4>${escHtml(tr('fsp.drawer.runHistory'))}</h4>${runs.slice(0, 30).map((c) => {
          const d = c.durationSec != null ? c.durationSec : 0.2;
          const col = c.status === 'failed' ? pal.x : (c.status === 'running' ? pal.a : pal.t);
          const lbl = `${c.stepIndex != null ? `S${c.stepIndex}` : '—'} · ${c.reqNum != null ? `R${c.reqNum}` : '—'} · ${formatClock(c.timestampMs)}`;
          const rTxt = c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : tr(`fsp.status.${c.status === 'unknown' ? 'unknownExit' : c.status}`);
          return hbar(d / barMx, col, escHtml(lbl), c.status === 'failed' ? `<span class="fsp-bad">${escHtml(rTxt)}</span>` : escHtml(rTxt), c.stepIndex != null ? `step:${c.stepIndex}` : '');
        }).join('') || `<p class="fsp-mu">${escHtml(tr('fsp.emptyCommands'))}</p>`}`;
        return html;
      }

      // 6. prog
      if (node.k === 'prog') {
        const runs = getMatchedCommands().filter((c) => c.program === node.v);
        const failCnt = runs.filter((c) => c.status === 'failed').length;
        const okCnt = runs.filter((c) => c.status === 'completed').length;
        const known = failCnt + okCnt;
        const totDur = runs.reduce((a, c) => a + (c.durationSec || 0), 0);
        const bySub = topByCount(runs, (c) => c.command);
        const mx = Math.max(1, ...bySub.map((x) => x[1]));
        let html = `<div class="fsp-dt"><b>${escHtml(node.v)}</b><span class="fsp-mu">${escHtml(tr('fsp.drawer.runsCount', { n: runs.length }))}</span></div>`;
        html += kv([
          [tr('fsp.col.count'), String(runs.length)],
          [tr('fsp.col.failCount'), String(failCnt), failCnt ? 'flag:failed' : '', failCnt ? 'fsp-bad' : ''],
          [tr('fsp.col.total'), totDur > 0 ? formatHms(totDur) : '—'],
          [tr('fsp.col.successRate'), known > 0 ? `${Math.round((okCnt / known) * 100)}%` : '—']
        ]);
        html += `<h4>${escHtml(tr('fsp.drawer.subCmds'))}</h4>${bySub.map(([cmd, n]) => {
          const fc = runs.filter((c) => c.command === cmd && c.status === 'failed').length;
          return hbar(n / mx, fc ? pal.x : pal.a, escHtml(cmd), `${escHtml(tr('fsp.drawer.runsCount', { n }))}${fc ? ` · <span class="fsp-bad">${fc}</span>` : ''}`, `cmd:${cmd}`);
        }).join('') || `<p class="fsp-mu">${escHtml(tr('fsp.emptyCommands'))}</p>`}`;
        return html;
      }

      // 7. tool
      if (node.k === 'tool') {
        const tSts = sts.filter((s) => s.lane === node.v || s.opName === node.v);
        const totDur = tSts.reduce((a, s) => a + (s.durationSec || 0), 0);
        let html = `<div class="fsp-dt"><b>${escHtml(node.v)}</b><span class="fsp-mu">${escHtml(tr('fsp.drawer.stepsCount', { n: tSts.length }))} · ${totDur > 0 ? formatHms(totDur) : '—'}</span></div>`;
        html += `<h4>${escHtml(tr('fsp.drawer.stepDurHist'))}</h4>${miniHist(tSts.map((s) => s.durationSec), pal.a, (m) => `${m.toFixed(1)}s`)}`;
        if (node.v === 'command' || node.v === 'run_command') {
          html += `<h4>${escHtml(tr('fsp.drawer.topCmds'))}</h4>${topCmdsBars(tSts)}`;
        } else if (node.v === 'file' || /file/i.test(node.v)) {
          html += `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(tSts)}<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: tSts.length }))}</h4>${stepTable(tSts, 'dr_tf')}`;
        } else if (node.v === 'model') {
          html += `<h4>${escHtml(tr('fsp.drawer.slowestReqs'))}</h4>${reqBars([...rs].sort((a, b) => b.totalDurationSec - a.totalDurationSec), (r) => r.totalDurationSec, pal.b, (v) => `${v.toFixed(1)}s`)}`;
        } else {
          html += `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: tSts.length }))}</h4>${stepTable(tSts, 'dr_tool')}`;
        }
        return html;
      }

      // 8. flag
      if (node.k === 'flag') {
        let html = `<div class="fsp-dt"><b>${escHtml(tr(`fsp.flag.${node.v}`))}</b><span class="fsp-mu">${rs.length} R</span></div>${aggReqsKv(rs)}`;
        if (node.v === 'cache_break' && rs.length) {
          let idleCnt = 0;
          let modelCnt = 0;
          let prefixCnt = 0;
          for (const brReq of rs) {
            if (brReq.cacheBreakReason === 'idle_ttl') idleCnt++;
            else if (brReq.cacheBreakReason === 'model_switch') modelCnt++;
            else prefixCnt++;
          }
          html += `<h4>${escHtml(tr('fsp.drawer.cacheBreakReason'))}</h4>`
            + kv([
              [tr('fsp.flag.reasonCatIdle'), String(idleCnt), '', idleCnt > 0 ? 'fsp-wa' : ''],
              [tr('fsp.flag.reasonCatModel'), String(modelCnt), '', modelCnt > 0 ? 'fsp-wa' : ''],
              [tr('fsp.flag.reasonCatPrefix'), String(prefixCnt), '', prefixCnt > 0 ? 'fsp-wa' : '']
            ]);
        }
        const metricFn = node.v === 'slow_ttft' ? (r) => (r.ttftSec || 0) : (node.v === 'low_cache' ? (r) => (100 - (r.cacheHitPct ?? 100)) : (r) => r.totalDurationSec);
        const fmtFn = node.v === 'low_cache' ? (v) => `${v.toFixed(1)}%` : (v) => `${v.toFixed(1)}s`;
        html += `<h4>${escHtml(tr('fsp.drawer.slowestReqs'))}</h4>${reqBars(rs, metricFn, node.v === 'low_cache' || node.v === 'failed' ? pal.x : pal.a, fmtFn)}`;
        if (node.v === 'failed' || node.v === 'anomaly') {
          html += `<h4>${escHtml(tr('fsp.drawer.failCmds'))}</h4>${stepTable(sts.filter((s) => s.isFailed), 'dr_fail')}`;
        }
        return html;
      }

      // 9. model
      if (node.k === 'model') {
        return `<div class="fsp-dt"><b>${escHtml(node.v)}</b><span class="fsp-mu">${rs.length} R</span></div>`
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.ttftHist'))}</h4>${miniHist(rs.map((r) => r.ttftSec), pal.a, (m) => `${m.toFixed(1)}s`)}`
          + `<h4>${escHtml(tr('fsp.drawer.topExpReqs'))}</h4>${reqBars([...rs].sort((a, b) => (b.costUSD || 0) - (a.costUSD || 0)), (r) => r.costUSD || r.totalTokens, pal.g, (v, r) => (r.isPriced ? formatUsd(r.costUSD, 3) : formatTokK(r.totalTokens)))}`;
      }

      // 10. agent
      if (node.k === 'agent') {
        const agIdx = Math.max(0, ld.agents.findIndex((a) => a.name === node.v));
        const disp = node.v === 'main' ? tr('fsp.agentMain') : node.v;
        const isRun = rs.some((r) => r.isStreaming) || (node.v === 'main' && ld.isLiveStreaming);
        return `<div class="fsp-dt"><b>${escHtml(disp)}</b><span class="${isRun ? 'fsp-ru' : 'fsp-mu'}">${escHtml(isRun ? tr('fsp.status.running') : tr('fsp.stage.idle'))}</span></div>`
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.agentWave'))}</h4><canvas class="fsp-strip" data-fsp-v="ag${agIdx}"></canvas>`
          + `<h4>${escHtml(tr('fsp.drawer.stepMix'))}</h4>${stepMixBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topExpReqs'))}</h4>${reqBars(rs, (r) => r.costUSD || r.totalTokens, agIdx ? pal.p : pal.b, (v, r) => (r.isPriced ? formatUsd(r.costUSD, 3) : formatTokK(r.totalTokens)))}`;
      }

      // 11. ev
      if (node.k === 'ev') {
        const es = getMatchedEvents();
        const tpLbl = tr(`fsp.ev.${node.v}`);
        let html = `<div class="fsp-dt"><b>${escHtml(tpLbl !== `fsp.ev.${node.v}` ? tpLbl : node.v)}</b><span class="fsp-mu">${es.length}</span></div>`;
        if (node.v === 'compaction') {
          const saved = es.reduce((a, e) => a + (e.tokensSaved || Math.abs(e.deltaTokens || 0)), 0);
          html += kv([
            [tr('fsp.col.count'), String(es.length)],
            [tr('fsp.col.impact'), escHtml(formatTokK(saved))],
            [tr('fsp.kpi.threshold'), escHtml(formatTokK(ld.compactThreshold))],
            [tr('fsp.kpi.compact'), escHtml(formatTokK(Math.max(0, ld.compactThreshold - ld.contextUsed))), 'cat:all']
          ]);
        }
        html += `<h4>${escHtml(tr('fsp.drawer.evSummary'))}</h4>` + renderSortableTable({
          tableId: 'dr_evlist',
          cls: 'fsp-li',
          columns: [{ key: 'step', label: tr('fsp.col.step') }, { key: 'ev', label: tr('fsp.col.event') }, { key: 'delta', label: tr('fsp.col.delta') }],
          rows: es.map((e) => {
            const dispSum = formatEventDisplaySummary(e);
            return {
              f: e.stepIndex != null ? `step:${e.stepIndex}` : `ev:${e.type}`,
              cells: [e.stepIndex != null ? `S${e.stepIndex}` : '—', escHtml(dispSum), e.deltaTokens ? `${e.deltaTokens > 0 ? '+' : ''}${formatTokK(e.deltaTokens)}` : (e.tokensSaved ? `-${formatTokK(e.tokensSaved)}` : '—')],
              sv: [e.stepIndex || 0, dispSum, e.deltaTokens || -e.tokensSaved]
            };
          }),
          emptyText: tr('fsp.emptyEvents')
        });
        return html;
      }

      // 12. tok
      if (node.k === 'tok') {
        const metricMap = {
          fresh: (r) => r.freshInputTokens,
          cache_write: (r) => r.cacheWriteTokens || 0,
          cache: (r) => r.cacheReadTokens,
          out: (r) => r.outputTokens,
          thinking: (r) => r.thinkingTokens,
          cost: (r) => (r.isPriced && Number.isFinite(r.costUSD) ? r.costUSD : 0),
          total: (r) => r.totalTokens
        };
        const mFn = metricMap[node.v] || metricMap.total;
        const isCost = node.v === 'cost';
        const vals = rs.map(mFn);
        const sum = vals.reduce((a, b) => a + b, 0);
        const avg = rs.length ? sum / rs.length : 0;
        const mx = vals.length ? fspArrMax(vals, 0) : 0;
        const col = node.v === 'cache' ? pal.t : (node.v === 'fresh' ? pal.b : (isCost ? pal.g : (node.v === 'thinking' ? pal.p : pal.a)));
        const fmt = (v) => (isCost ? formatUsd(v, 3) : formatTokK(v));
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R</span></div>`
          + kv([
            [tr('fsp.col.total'), escHtml(isCost ? formatUsd(sum, 2) : formatTokM(sum))],
            [tr('fsp.col.avg'), escHtml(fmt(avg))],
            [tr('fsp.col.max'), escHtml(fmt(mx))]
          ])
          + `<h4>${escHtml(tr('fsp.drawer.metricDist'))}</h4>${miniHist(vals, col, fmt)}`
          + `<h4>${escHtml(tr('fsp.drawer.topMetricReqs'))}</h4>${reqBars([...rs].sort((a, b) => mFn(b) - mFn(a)), mFn, col, fmt)}`;
      }

      // 13. phase
      if (node.k === 'phase') {
        const phMap = {
          ttft: (r) => r.ttftSec,
          out: (r) => (r.modelDurationSec != null && r.ttftSec != null ? Math.max(0, r.modelDurationSec - r.ttftSec) : null),
          tool: (r) => r.toolDurationSec,
          dur: (r) => r.totalDurationSec
        };
        const mFn = phMap[node.v] || phMap.dur;
        const vals = rs.map(mFn).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
        const p50 = vals.length ? vals[Math.floor(vals.length * 0.5)] : null;
        const p95 = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))] : null;
        const tot = vals.reduce((a, b) => a + b, 0);
        const col = node.v === 'ttft' ? pal.a : (node.v === 'out' ? pal.b : pal.t);
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R</span></div>`
          + kv([
            ['P50', p50 != null ? `${p50.toFixed(1)}s` : '—'],
            ['P95', p95 != null ? `${p95.toFixed(1)}s` : '—'],
            [tr('fsp.col.total'), tot > 0 ? formatHms(tot) : '—']
          ])
          + `<h4>${escHtml(tr('fsp.drawer.phaseHist'))}</h4>${miniHist(vals, col, (m) => `${m.toFixed(1)}s`)}`
          + `<h4>${escHtml(tr('fsp.drawer.slowestReqs'))}</h4>${reqBars([...rs].sort((a, b) => (mFn(b) || 0) - (mFn(a) || 0)), (r) => mFn(r) || 0, col, (v) => `${v.toFixed(1)}s`)}`;
      }

      // 14. cat
      if (node.k === 'cat') {
        const cs = ld.contextStructure;
        const items = cs.items || [];
        const mx = Math.max(1, ...items.map((x) => x.tokens));
        let html = `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${escHtml(formatTokK(ld.contextUsed))} / ${escHtml(formatTokK(ld.contextLimit))}</span></div>`;
        html += `<h4>${escHtml(tr('fsp.drawer.catHint'))}</h4>${items.map((it, idx) => hbar(it.tokens / mx, pal.cats[idx] || it.color, escHtml(tr(`fsp.cat.${it.key}`)), `${formatTokK(it.tokens)} · ${it.pct.toFixed(1)}%`, `cat:${it.key}`)).join('')}`;
        if (node.v !== 'all') {
          const gs = (cs.growthSources || []).filter((g) => g.category === node.v).slice(0, 12);
          if (gs.length) {
            const gMx = Math.max(1, gs[0].addedTokens);
            html += `<h4>${escHtml(tr('fsp.src.growthTop'))}</h4>${gs.map((g) => hbar(g.addedTokens / gMx, pal.b, escHtml(g.label), `+${formatTokK(g.addedTokens)}`, g.stepIndex != null ? `step:${g.stepIndex}` : '')).join('')}`;
          }
          const inj = (cs.injectedItems || []).filter((x) => x.category === node.v);
          if (inj.length) {
            html += `<h4>${escHtml(tr('fsp.src.injectedTitle', { n: inj.length }))}</h4>` + renderSortableTable({
              tableId: 'dr_inj',
              cls: 'fsp-li',
              columns: [{ key: 'kind', label: tr('fsp.col.type') }, { key: 'name', label: tr('fsp.col.injected') }, { key: 'tokens', label: tr('fsp.col.tokens') }],
              rows: inj.map((x) => ({
                f: x.itemId ? `inj:${x.itemId}` : (x.stepIndex != null ? `step:${x.stepIndex}` : `cat:${x.category}`),
                cls: x.itemId ? 'fsp-inj-clickable' : '',
                cells: [
                  escHtml(x.kind),
                  x.itemId
                    ? `<span class="fsp-inj-name" title="${escHtml(tr('fsp.preview.clickHint'))}"><span class="fsp-inj-ico" aria-hidden="true">📄</span>${escHtml(x.name)}${x.scope ? `<span class="fsp-inj-scope">${escHtml(x.scope)}</span>` : ''}</span>`
                    : escHtml(x.name),
                  formatTokK(x.tokens)
                ],
                sv: [x.kind, x.name, x.tokens]
              }))
            });
          }
        }
        return html;
      }

      // 15. mrange
      if (node.k === 'mrange') {
        const [a, b] = String(node.v || '0-0').split('-').map(Number);
        const cs = ld.contextStructure;
        const items = cs.items || [];
        let accK = 0;
        const sliceTotals = items.map((it, idx) => {
          const kLen = it.tokens / 1000;
          const ov = Math.max(0, Math.min(b, accK + kLen) - Math.max(a, accK));
          accK += kLen;
          return { key: it.key, col: pal.cats[idx] || it.color, k: ov };
        }).filter((x) => x.k > 0);
        const mx = Math.max(1, ...sliceTotals.map((x) => x.k));
        let html = `<div class="fsp-dt"><b>${a}–${b}K</b><span class="fsp-mu">0x${(a * 1024).toString(16).toUpperCase()} · ${Math.max(0, b - a)}K</span></div>`;
        html += `<h4>${escHtml(tr('fsp.drawer.sliceCats'))}</h4>${sliceTotals.map((x) => hbar(x.k / mx, x.col, escHtml(tr(`fsp.cat.${x.key}`)), `${x.k.toFixed(1)}K`, `cat:${x.key}`)).join('') || `<p class="fsp-mu">${escHtml(tr('fsp.mem.free'))}</p>`}`;
        const gs = (cs.growthSources || []).slice(0, 10);
        if (gs.length) {
          const gMx = Math.max(1, gs[0].addedTokens);
          html += `<h4>${escHtml(tr('fsp.src.growthTop'))}</h4>${gs.map((g) => hbar(g.addedTokens / gMx, pal.t, escHtml(g.label), `+${formatTokK(g.addedTokens)}`, g.stepIndex != null ? `step:${g.stepIndex}` : '')).join('')}`;
        }
        return html;
      }

      // 16. fset
      if (node.k === 'fset') {
        const names = String(node.v || '').split(',').filter(Boolean);
        const fObjs = names.map((nm) => ld.files.find((f) => f.basename === nm) || { basename: nm, addedLines: 0, removedLines: 0, testStatus: 'read_only' });
        const mx = Math.max(10, ...fObjs.map((f) => f.addedLines + f.removedLines));
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${sts.length} S</span></div>`
          + `<h4>${escHtml(tr('fsp.drawer.selectedFiles'))}</h4>${fObjs.map((f) => hbar((f.addedLines + f.removedLines) / mx, pal.t, escHtml(f.basename), `+${f.addedLines} -${f.removedLines} · ${escHtml(tr(`fsp.fileTest.${f.testStatus}`))}`, `file:${f.basename}`)).join('')}`
          + `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: sts.length }))}</h4>${stepTable(sts, 'dr_fs')}`;
      }

      // 17. range
      if (node.k === 'range') {
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R · ${sts.length} S</span></div>`
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.stepMix'))}</h4>${stepMixBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topGrowthReqs'))}</h4>${reqBars([...rs].sort((a, b) => b.freshInputTokens - a.freshInputTokens), (r) => r.freshInputTokens, pal.b, (v) => `+${formatTokK(v)}`)}`
          + `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topCmds'))}</h4>${topCmdsBars(sts)}`;
      }

      // 18. trange（专门增强：IPC 与渲染延迟采样汇总 + 超 16.7ms 尖峰时刻列表 + 区间内关联请求与原子步骤）
      if (node.k === 'trange') {
        const dg = computeIpcTrangeDiagnostics(node.v);
        let ipcHtml = '';
        if (dg) {
          ipcHtml += `<h4>${escHtml(tr('fsp.techBrush.title'))} (${escHtml(tr('fsp.techBrush.samples', { n: dg.sampleCount }))})</h4>`
            + kv([
              [`${tr('fsp.techBrush.ipcCol')} (${tr('fsp.col.avg')})`, `${dg.ipcStat.avg.toFixed(1)}ms`],
              [`${tr('fsp.techBrush.ipcCol')} (${tr('fsp.techBrush.p95')})`, `${dg.ipcStat.p95.toFixed(1)}ms`],
              [`${tr('fsp.techBrush.ipcCol')} (${tr('fsp.col.max')})`, `${dg.ipcStat.max.toFixed(1)}ms`, '', dg.ipcStat.max > 16.7 ? 'fsp-bad' : ''],
              [`${tr('fsp.techBrush.renderCol')} (${tr('fsp.col.avg')})`, `${dg.renStat.avg.toFixed(1)}ms`],
              [`${tr('fsp.techBrush.renderCol')} (${tr('fsp.techBrush.p95')})`, `${dg.renStat.p95.toFixed(1)}ms`],
              [`${tr('fsp.techBrush.renderCol')} (${tr('fsp.col.max')})`, `${dg.renStat.max.toFixed(1)}ms`, '', dg.renStat.max > 16.7 ? 'fsp-bad' : '']
            ]);
          if (dg.spikes.length > 0) {
            const nowLbl = tr('fsp.now');
            const spRows = dg.spikes.slice(0, 16).map((sp) => ({
              warn: true,
              cells: [
                `#${sp.seq}`,
                escHtml(formatRelSec(sp.t, nowLbl)),
                sp.ipcMs > 16.7 ? `<span class="fsp-bad">${sp.ipcMs.toFixed(1)}ms</span>` : `${sp.ipcMs.toFixed(1)}ms`,
                sp.renderMs > 16.7 ? `<span class="fsp-bad">${sp.renderMs.toFixed(1)}ms</span>` : `${sp.renderMs.toFixed(1)}ms`
              ],
              sv: [sp.seq, sp.t, sp.ipcMs, sp.renderMs]
            }));
            ipcHtml += `<h4>${escHtml(tr('fsp.techBrush.spikesTitle', { n: dg.spikes.length }))}</h4>`
              + `<div class="fsp-dr-spikes-box">${renderSortableTable({
                tableId: 'dr_ipc_spikes',
                cls: 'fsp-li',
                columns: [
                  { key: 'seq', label: '#' },
                  { key: 'time', label: tr('fsp.col.time') },
                  { key: 'ipc', label: tr('fsp.techBrush.ipcCol') },
                  { key: 'ren', label: tr('fsp.techBrush.renderCol') }
                ],
                rows: spRows
              })}</div>`;
          }
        }
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R · ${sts.length} S</span></div>`
          + ipcHtml
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: sts.length }))}</h4>${stepTable(sts, 'dr_tr')}`
          + `<h4>${escHtml(tr('fsp.drawer.stepMix'))}</h4>${stepMixBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.topCmds'))}</h4>${topCmdsBars(sts)}`;
      }

      // 19. srange
      if (node.k === 'srange') {
        return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${sts.length} S · ${rs.length} R</span></div>`
          + aggReqsKv(rs)
          + `<h4>${escHtml(tr('fsp.drawer.stepMix'))}</h4>${stepMixBars(sts)}`
          + `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: sts.length }))}</h4>${stepTable(sts, 'dr_sr')}`;
      }

      // 20. q 及其他兜底
      return `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R · ${sts.length} S</span></div>`
        + aggReqsKv(rs)
        + `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: sts.length }))}</h4>${stepTable(sts, 'dr_q')}`
        + `<h4>${escHtml(tr('fsp.drawer.topFiles'))}</h4>${topFilesBars(sts)}`;
    }

    function extractRecentFileLineRange(fl) {
      const ops = Array.isArray(fl?.operations) ? fl.operations : [];
      for (let i = ops.length - 1; i >= 0; i--) {
        const op = ops[i];
        if (!op || typeof op !== 'object') continue;
        const s = Number(op.startLine);
        const e = Number(op.endLine);
        if (Number.isInteger(s) && s >= 1) {
          return { start: s, end: (Number.isInteger(e) && e >= s) ? e : s };
        }
        const rng = String(op.range || op.rangeOrDetail || '').trim();
        const m = rng.match(/L?(\d+)\s*[-–~:]\s*L?(\d+)/i);
        if (m) {
          const rs = Number(m[1]);
          const re = Number(m[2]);
          if (rs >= 1 && re >= rs) return { start: rs, end: re };
        }
      }
      return null;
    }

    function formatPreviewBytes(bytes) {
      const n = Number(bytes || 0);
      if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
      if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
      return `${Math.max(0, Math.round(n))} B`;
    }

    function mapPreviewErrorText(errorCode) {
      if (errorCode === 'file_not_found') return tr('fsp.preview.errNotFound');
      if (errorCode === 'permission_denied') return tr('fsp.preview.errPermission');
      if (errorCode === 'outside_scan_root') return tr('fsp.preview.errOutsideRoot');
      if (errorCode === 'untracked_session_file') return tr('fsp.preview.errUntracked');
      if (errorCode === 'binary_file') return tr('fsp.preview.errBinary');
      return tr('fsp.preview.errReadFailed');
    }

    function renderCodePreviewIntoSlot(slotEl, rec, hlStart, hlEnd) {
      if (!slotEl) return;
      const doc = slotEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc) return;
      const mk = (tag, cls, txt) => {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (txt !== undefined && txt !== null) n.textContent = String(txt);
        return n;
      };
      const wrap = mk('div', 'fsp-pv-box');
      if (st.previewFeedback && st.previewFeedback.key === slotEl.dataset.fspCodeviewKey && (Date.now() - st.previewFeedback.at) < 2600) {
        wrap.appendChild(mk('div', 'fsp-pv-toast', st.previewFeedback.text));
      }
      if (!rec || rec.status === 'loading') {
        wrap.appendChild(mk('div', 'fsp-pv-state', tr('fsp.preview.loading')));
      } else if (rec.status === 'error' || !rec.data?.ok) {
        wrap.appendChild(mk('div', 'fsp-pv-state fsp-bad', mapPreviewErrorText(rec.data?.errorCode)));
      } else {
        const data = rec.data;
        if (data.truncated) {
          const limLabel = formatPreviewBytes(data.maxBytes || data.shownBytes || 262144);
          const totLabel = formatPreviewBytes(data.totalBytes || data.shownBytes || 0);
          const banner = mk('div', 'fsp-pv-banner', tr('fsp.preview.truncated', { limit: limLabel, size: totLabel }));
          banner.setAttribute('data-testid', 'fsp-codeview-truncated');
          wrap.appendChild(banner);
        }
        const rawText = String(data.content ?? '');
        if (!rawText) {
          wrap.appendChild(mk('div', 'fsp-pv-state', tr('fsp.preview.empty')));
        } else {
          const linesWrap = mk('div', 'fsp-cv-lines');
          linesWrap.setAttribute('dir', 'ltr');
          linesWrap.setAttribute('data-testid', 'fsp-codeview-lines');
          const lines = rawText.split(/\r?\n/);
          const maxRenderLines = 4000;
          const renderCnt = Math.min(lines.length, maxRenderLines);
          let firstHlRow = null;
          for (let i = 0; i < renderCnt; i++) {
            const lnNo = i + 1;
            const isHl = hlStart > 0 && lnNo >= hlStart && lnNo <= (hlEnd >= hlStart ? hlEnd : hlStart);
            const row = mk('div', isHl ? 'fsp-cv-line is-hl' : 'fsp-cv-line');
            row.setAttribute('data-line', String(lnNo));
            row.appendChild(mk('span', 'fsp-cv-ln', String(lnNo)));
            const tx = mk('span', 'fsp-cv-tx');
            tx.appendChild(doc.createTextNode(lines[i]));
            row.appendChild(tx);
            linesWrap.appendChild(row);
            if (isHl && !firstHlRow) firstHlRow = row;
          }
          if (lines.length > maxRenderLines) {
            linesWrap.appendChild(mk('div', 'fsp-pv-state', tr('fsp.preview.moreLines', { n: lines.length - maxRenderLines })));
          }
          wrap.appendChild(linesWrap);
          if (firstHlRow && typeof firstHlRow.scrollIntoView === 'function') {
            setTimeout(() => {
              try { firstHlRow.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch { }
            }, 0);
          }
        }
      }
      if (typeof slotEl.replaceChildren === 'function') slotEl.replaceChildren(wrap);
      else { slotEl.innerHTML = ''; slotEl.appendChild(wrap); }
    }

    function mountDrawerCodePreview(dr) {
      if (!dr) return;
      const slot = dr.querySelector('.fsp-codeview-slot');
      if (!slot) return;
      const pvKind = slot.dataset.fspCodeviewKind || '';
      const pvKey = slot.dataset.fspCodeviewKey || '';
      const hlStart = Number(slot.dataset.fspHlStart || 0);
      const hlEnd = Number(slot.dataset.fspHlEnd || 0);
      if (!pvKey) return;

      const cached = st.previewCache.get(pvKey);
      if (cached && (cached.status === 'ready' || cached.status === 'error' || cached.status === 'loading')) {
        renderCodePreviewIntoSlot(slot, cached, hlStart, hlEnd);
        return;
      }

      const reqSeq = ++st.previewSeq;
      const loadingRec = { status: 'loading', seq: reqSeq, data: null };
      st.previewCache.set(pvKey, loadingRec);
      renderCodePreviewIntoSlot(slot, loadingRec, hlStart, hlEnd);

      const loadPromise = pvKind === 'inj'
        ? (readContextItemFn ? Promise.resolve().then(() => readContextItemFn(slot.dataset.fspCodeviewId || '')) : Promise.resolve({ ok: false, errorCode: 'read_failed' }))
        : (readSessionFileFn ? Promise.resolve().then(() => readSessionFileFn({ sessionId: getLedger().route || '', filePath: slot.dataset.fspCodeviewPath || '' })) : Promise.resolve({ ok: false, errorCode: 'read_failed' }));

      loadPromise.then((res) => {
        if (st.disposed) return;
        const finalRec = (res && res.ok)
          ? { status: 'ready', seq: reqSeq, data: res }
          : { status: 'error', seq: reqSeq, data: res || { ok: false, errorCode: 'read_failed' } };
        st.previewCache.set(pvKey, finalRec);
        if (reqSeq !== st.previewSeq) return;
        const liveSlot = qs('#fsp-drawer .fsp-codeview-slot');
        if (liveSlot && liveSlot.dataset.fspCodeviewKey === pvKey) {
          renderCodePreviewIntoSlot(liveSlot, finalRec, Number(liveSlot.dataset.fspHlStart || 0), Number(liveSlot.dataset.fspHlEnd || 0));
        }
      }).catch(() => {
        if (st.disposed) return;
        const errRec = { status: 'error', seq: reqSeq, data: { ok: false, errorCode: 'read_failed' } };
        st.previewCache.set(pvKey, errRec);
        if (reqSeq !== st.previewSeq) return;
        const liveSlot = qs('#fsp-drawer .fsp-codeview-slot');
        if (liveSlot && liveSlot.dataset.fspCodeviewKey === pvKey) {
          renderCodePreviewIntoSlot(liveSlot, errRec, Number(liveSlot.dataset.fspHlStart || 0), Number(liveSlot.dataset.fspHlEnd || 0));
        }
      });
    }

    function ensureDrawerBackdropEl() {
      let bd = qs('#fsp-drawer-backdrop');
      if (bd) return bd;
      const stage = qs('#fsp-stage');
      const dr = qs('#fsp-drawer');
      if (!stage || typeof document === 'undefined') return null;
      bd = document.createElement('div');
      bd.id = 'fsp-drawer-backdrop';
      bd.className = 'fsp-drawer-backdrop';
      bd.setAttribute('aria-hidden', 'true');
      if (dr && dr.parentNode === stage) stage.insertBefore(bd, dr);
      else stage.appendChild(bd);
      return bd;
    }

    function syncDrawerGeometry(knownHostW = null) {
      const dr = qs('#fsp-drawer');
      const bd = ensureDrawerBackdropEl();
      if (!dr || !st.drawerOpen || !dr.classList.contains('fsp-on')) {
        if (bd) {
          toggleCls(bd, 'fsp-on', false);
          bd.setAttribute?.('aria-hidden', 'true');
          bd.style.top = '';
          bd.style.height = '';
        }
        return false;
      }
      const panelEl = getPanelEl();
      const rootEl = qs('#fsp-root');
      const stageEl = qs('#fsp-stage');
      const hintW = Number(knownHostW);
      const hostW = (Number.isFinite(hintW) && hintW > 0)
        ? hintW
        : (panelEl?.clientWidth || rootEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 800));
      const canDock = hostW >= 1080;
      const isSheet = !canDock && hostW < 720;
      toggleCls(dr, 'fsp-dock', canDock);
      toggleCls(dr, 'fsp-float', !canDock && !isSheet);
      toggleCls(dr, 'fsp-sheet', isSheet);
      if (!canDock) {
        const refRect = stageEl?.getBoundingClientRect?.() || rootEl?.getBoundingClientRect?.() || { top: 0, width: hostW };
        const panelRect = panelEl?.getBoundingClientRect?.() || refRect;
        const measuredRootW = (Number.isFinite(hintW) && hintW > 0)
          ? Math.min(hintW, rootEl?.clientWidth || hintW)
          : (rootEl?.clientWidth || refRect.width || hostW);
        const rootW = Math.max(240, Math.round(measuredRootW));
        const localTop = Math.max(0, Math.round(panelRect.top - refRect.top));
        const vpBottom = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : (panelRect.top + 720);
        const visBottom = panelRect.bottom > panelRect.top ? Math.min(panelRect.bottom, vpBottom) : vpBottom;
        const drH = Math.max(240, Math.round(visBottom - Math.max(panelRect.top, refRect.top) - 4));
        const bdTopStr = `${localTop}px`;
        const bdHStr = `${drH}px`;
        if (isSheet) {
          // hostW < 720 窄分屏升级为紧凑全幅 Sheet（四周留 10px 精致毛玻璃边距），彻底消灭左边缘竖切底层文字
          const sheetTopStr = `${localTop + 8}px`;
          const sheetHStr = `${Math.max(220, drH - 16)}px`;
          if (dr.style.left !== '10px') dr.style.left = '10px';
          if (dr.style.right !== '10px') dr.style.right = '10px';
          if (dr.style.width !== 'auto') dr.style.width = 'auto';
          if (dr.style.top !== sheetTopStr) dr.style.top = sheetTopStr;
          if (dr.style.height !== sheetHStr) dr.style.height = sheetHStr;
        } else {
          // 720 <= hostW < 1080 中屏浮层抽屉 + 6px 毛玻璃遮罩虚化底层
          const drW = Math.min(400, Math.max(300, Math.round(rootW * 0.52)));
          const wStr = `${drW}px`;
          if (dr.style.left) dr.style.left = '';
          if (dr.style.right) dr.style.right = '';
          if (dr.style.width !== wStr) dr.style.width = wStr;
          if (dr.style.top !== bdTopStr) dr.style.top = bdTopStr;
          if (dr.style.height !== bdHStr) dr.style.height = bdHStr;
        }
        if (bd) {
          toggleCls(bd, 'fsp-on', true);
          bd.setAttribute?.('aria-hidden', 'false');
          if (bd.style.top !== bdTopStr) bd.style.top = bdTopStr;
          if (bd.style.height !== bdHStr) bd.style.height = bdHStr;
        }
      } else {
        if (dr.style.left) dr.style.left = '';
        if (dr.style.right) dr.style.right = '';
        if (dr.style.top) dr.style.top = '';
        if (dr.style.height) dr.style.height = '';
        if (dr.style.width) dr.style.width = '';
        if (bd) {
          toggleCls(bd, 'fsp-on', false);
          bd.setAttribute?.('aria-hidden', 'true');
          bd.style.top = '';
          bd.style.height = '';
        }
      }
      return canDock;
    }

    function renderDrawer() {
      const dr = qs('#fsp-drawer');
      if (!dr) return;
      const focus = activeFocusNode();
      const on = Boolean(st.drawerOpen && focus);
      const wasOn = Boolean(st._wasDrawerOpen);
      const curActive = getShadowRoot()?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null);
      if (!wasOn && on) {
        const rootEl = qs('#fsp-root');
        if (curActive && rootEl?.contains?.(curActive) && !dr.contains?.(curActive)) {
          st._drawerReturnEl = curActive;
        }
      }
      st._wasDrawerOpen = on;
      toggleCls(dr, 'fsp-on', on);
      dr.setAttribute?.('aria-hidden', on ? 'false' : 'true');
      if (!on) {
        toggleCls(dr, 'fsp-dock', false);
        toggleCls(dr, 'fsp-float', false);
        toggleCls(dr, 'fsp-sheet', false);
        dr.style.left = '';
        dr.style.right = '';
        dr.style.top = '';
        dr.style.height = '';
        dr.style.width = '';
        const bd = qs('#fsp-drawer-backdrop');
        if (bd) {
          toggleCls(bd, 'fsp-on', false);
          bd.setAttribute?.('aria-hidden', 'true');
          bd.style.top = '';
          bd.style.height = '';
        }
        st.lastDrawerHeadHtml = '';
        st.lastDrawerCrumbHtml = '';
        st.lastDrawerBodyHtml = '';
        if (wasOn && st._drawerReturnEl) {
          const retEl = st._drawerReturnEl;
          st._drawerReturnEl = null;
          const focusInsideClosedDrawer = Boolean(curActive && dr.contains?.(curActive));
          const focusDroppedToBody = !curActive || curActive === document?.body || curActive === document?.documentElement;
          if ((focusInsideClosedDrawer || focusDroppedToBody) && retEl.isConnected !== false) {
            try { retEl.focus?.({ preventScroll: true }); } catch { }
          }
        }
        return;
      }
      syncDrawerGeometry();

      const tCid = FSP_TARGET_CARD_OF[focus.k];
      const targetCfg = tCid ? st.cardsCfg.find((c) => c.id === tCid) : null;
      const cardHidden = !st.fsId && Boolean(tCid) && (!targetCfg || targetCfg.vis === false || !st.lastBoxes[tCid]);
      const canIso = focus.k === 'req' || focus.k === 'step';
      const isSheetMode = dr.classList.contains('fsp-sheet');
      const depthLbl = st.chain.length
        ? tr('fsp.drawer.depthN', { n: st.chain.length, kind: kindLabel(focus.k) })
        : `${tr('fsp.drawer.slice')} · ${kindLabel(focus.k)}`;

      const dh = dr.querySelector('.fsp-dh');
      const dmode = dr.querySelector('.fsp-dmode');
      const dcrumb = dr.querySelector('.fsp-dcrumb');
      const db = dr.querySelector('.fsp-db');
      if (dh) {
        const backBtnHtml = isSheetMode
          ? `<button type="button" class="fsp-dback" data-fsp-fb="close" title="Esc">← ${escHtml(tr('fsp.fs.backShort'))}</button>`
          : '';
        const nextHeadHtml = `${backBtnHtml}<span class="fsp-mu">${escHtml(depthLbl)}</span><b>${escHtml(formatScopeLabel(focus))}</b><span class="fsp-dsp"></span>`
          + (canIso ? `<button type="button" class="fsp-pin${st.isolate ? ' fsp-on' : ''}" aria-pressed="${st.isolate ? 'true' : 'false'}" data-fsp-fb="iso">${escHtml(st.isolate ? tr('fsp.drawer.isolated') : tr('fsp.drawer.isolate'))}</button>` : '')
          + (st.chain.length > 1 ? `<button type="button" data-fsp-fb="up">${escHtml(tr('fsp.drawer.up'))}</button>` : '')
          + '<button type="button" data-fsp-fb="close" aria-label="Close" title="Esc">×</button>';
        if (st.lastDrawerHeadHtml !== nextHeadHtml || dh.innerHTML === '') {
          st.lastDrawerHeadHtml = nextHeadHtml;
          dh.innerHTML = nextHeadHtml;
        }
      }
      if (dmode) {
        const mm = getMatchState();
        const matchedStepCnt = mm.matchedSteps ? mm.matchedSteps.size : mm.steps.size;
        const nextModeText = mm.on ? tr('fsp.drawer.linkedMode', { r: mm.reqs.size, s: matchedStepCnt }) : tr('fsp.drawer.inspectMode');
        if (dmode.textContent !== nextModeText) dmode.textContent = nextModeText;
      }
      if (dcrumb) {
        const nextCrumbHtml = `<span class="fsp-dc" role="button" tabindex="0" data-fsp-fb="root">${escHtml(tr('fsp.all'))}</span>`
          + (st.winScope ? `<span class="fsp-mu">›</span><span class="fsp-dc${!st.chain.length ? ' fsp-cur' : ''}" role="button" tabindex="0" data-fsp-fb="winonly">◷ ${escHtml(formatScopeLabel(st.winScope))}</span>` : '')
          + st.chain.map((x, i) => `<span class="fsp-mu">›</span><span class="fsp-dc${i === st.chain.length - 1 ? ' fsp-cur' : ''}" role="button" tabindex="0" data-fsp-fb="chto:${i}">${i + 1}.${escHtml(kindLabel(x.k))} ${escHtml(formatScopeLabel(x))}</span>`).join('');
        if (st.lastDrawerCrumbHtml !== nextCrumbHtml || dcrumb.innerHTML === '') {
          st.lastDrawerCrumbHtml = nextCrumbHtml;
          dcrumb.innerHTML = nextCrumbHtml;
        }
      }
      if (db) {
        const hiddenBanner = cardHidden
          ? `<div class="fsp-hcard-tip"><span>${escHtml(tr('fsp.drawer.hiddenCardTip', { card: cardTitle(tCid) }))}</span><span class="fsp-hacts"><button type="button" data-fsp-showcard="${escHtml(tCid)}">${escHtml(tr('fsp.drawer.expandOnPanel'))}</button><button type="button" data-fsp-fs="${escHtml(tCid)}">${escHtml(tr('fsp.drawer.openFs'))}</button></span></div>`
          : '';
        const nextBodyHtml = hiddenBanner + buildDrawerDetailHtml(focus);
        if (st.lastDrawerBodyHtml !== nextBodyHtml || db.innerHTML === '') {
          const prevScroll = db.scrollTop;
          st.lastDrawerBodyHtml = nextBodyHtml;
          db.innerHTML = nextBodyHtml;
          db.scrollTop = prevScroll;
          mountDrawerCodePreview(dr);
          snapFspTablesToWholeRows(dr);
          scheduleDraw();
        }
      }
    }

    /**
     * 滚动表格整数行高吸附引擎：消除容器底边半行水平腰斩文字（0px 半行削字）。
     * 采用「批量重置 -> 批量只读测量 -> 批量写入」三段式零抖动吸附。
     */
    function snapFspTablesToWholeRows(scopeEl = null) {
      const scope = scopeEl || qs('#fsp-root');
      if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
      const boxes = Array.from(scope.querySelectorAll('.fsp-bd, .fsp-dr-spikes-box, .fsp-db'));
      if (!boxes.length) return 0;
      for (const bd of boxes) {
        if (bd._fspRowSnapped) {
          bd.style.flex = '';
          bd.style.height = '';
          bd.style.maxHeight = '';
          if (bd._fspSavedPadB !== undefined) {
            bd.style.paddingBottom = bd._fspSavedPadB;
            bd._fspSavedPadB = undefined;
          }
          bd._fspRowSnapped = false;
        }
      }
      const snaps = [];
      for (const bd of boxes) {
        const availH = bd.clientHeight || 0;
        const scrollH = bd.scrollHeight || 0;
        if (availH <= 24 || scrollH <= availH + 1) continue;
        const bdRect = typeof bd.getBoundingClientRect === 'function' ? bd.getBoundingClientRect() : null;
        if (!bdRect || bdRect.height <= 24) continue;
        let padBottom = 0;
        const isDb = bd.classList?.contains?.('fsp-db');
        if (isDb && typeof getComputedStyle === 'function') {
          try { padBottom = parseFloat(getComputedStyle(bd).paddingBottom) || 0; } catch { }
        }
        const clipBottom = bdRect.bottom - padBottom;
        const rows = bd.querySelectorAll('tbody tr, thead tr, .fsp-hr');
        let cutTop = null;
        for (const row of rows) {
          const rr = typeof row.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
          if (!rr || rr.height <= 0) continue;
          if (rr.top < clipBottom - 1.2 && rr.bottom > clipBottom + 1.2) {
            cutTop = rr.top;
            break;
          }
        }
        if (cutTop != null) {
          const targetH = Math.floor(cutTop - bdRect.top - 0.5);
          if (targetH >= 28 && targetH < bdRect.height) {
            snaps.push({ bd, targetH, isDb });
          }
        }
      }
      for (const { bd, targetH, isDb } of snaps) {
        if (isDb) {
          bd._fspSavedPadB = bd.style.paddingBottom || '';
          bd.style.paddingBottom = '0px';
        }
        bd.style.flex = `0 0 ${targetH}px`;
        bd.style.height = `${targetH}px`;
        bd.style.maxHeight = `${targetH}px`;
        bd._fspRowSnapped = true;
      }
      return snaps.length;
    }

    // ==================== 核心交互动作 ====================
    function notifyChanged() {
      st.fv += 1;
      const reqNode = [...st.chain].reverse().find((c) => c.k === 'req');
      const stepNode = [...st.chain].reverse().find((c) => c.k === 'step');
      st.selReqNum = reqNode ? Number(reqNode.v) : (stepNode ? (stepById(stepNode.v)?.reqNum ?? null) : null);
      if (!getScopeVal('cat') && !getScopeVal('mrange')) st.selectedMemCell = null;
      if (!getScopeVal('file') && !getScopeVal('fset')) st.selectedFmatCells = null;
      renderDrawer();
      renderFilterBar();
      layout(false);
    }

    function toggleSort(tableId, colKey, forceDir) {
      const curS = st.sorts[tableId];
      if (forceDir) st.sorts[tableId] = { col: colKey, dir: forceDir };
      else if (!curS || curS.col !== colKey) st.sorts[tableId] = { col: colKey, dir: 'desc' };
      else if (curS.dir === 'desc') st.sorts[tableId] = { col: colKey, dir: 'asc' };
      else delete st.sorts[tableId];
      st.sv += 1;
      layout(false);
      renderFilterBar();
      renderDrawer();
    }

    function toggleSpotlight(force) {
      st.spotlight = typeof force === 'boolean' ? force : !st.spotlight;
      toggleCls(qs('#fsp-root'), 'fsp-spot', st.spotlight);
      st.sv += 1;
      layout(false);
      renderFilterBar();
      renderDrawer();
    }

    function locateCardOnPanel(cid) {
      if (!cid) return;
      const cardEl = st.cardEls[cid];
      if (!cardEl || cardEl.style.display === 'none') return;
      if (st.lastBoxes[cid]?.cardMode === 'sum' && st.openSummaryId !== cid) {
        st.openSummaryId = cid;
        layout(false);
      }
      try { cardEl.scrollIntoView?.({ behavior: 'auto', block: 'nearest' }); } catch { }
      cardEl.classList.remove('fsp-locate-flash');
      void cardEl.offsetWidth;
      cardEl.classList.add('fsp-locate-flash');
    }

    function applyAction(f, opts = {}) {
      if (!f) return;
      const { fromDrawer = false, shift = false, navSibling = false, openDrawer = null, fromSearch = false } = opts;
      const parts = String(f).split(':');
      const k = parts[0];
      const v = parts.slice(1).join(':');

      if (k === 'tok' || k === 'phase') {
        const col = k === 'tok' ? (v === 'total' ? 'cache' : (v === 'cache_write' ? 'fresh' : v)) : (v === 'out' ? 'tps' : v);
        toggleSort('req', col, 'desc');
      }
      if (shift && !fromDrawer) {
        if (k === 'file') {
          const curFiles = new Set();
          if (st.winScope && st.winScope.k === 'fset') {
            String(st.winScope.v || '').split(',').filter(Boolean).forEach((fn) => curFiles.add(fn));
          }
          st.chain.forEach((x) => { if (x.k === 'file' && x.v) curFiles.add(x.v); });
          st.extras.forEach((x) => { if (x.k === 'file' && x.v) curFiles.add(x.v); });
          if (curFiles.has(v)) curFiles.delete(v);
          else curFiles.add(v);
          st.chain = st.chain.filter((x) => x.k !== 'file');
          st.extras = st.extras.filter((x) => x.k !== 'file');
          if (curFiles.size === 0) {
            if (st.winScope && st.winScope.k === 'fset') st.winScope = null;
            st.selectedFmatCells = null;
            if (!st.chain.length && !st.winScope && !st.extras.length) { st.drawerOpen = false; st.isolate = false; }
          } else if (curFiles.size === 1) {
            if (st.winScope && st.winScope.k === 'fset') st.winScope = null;
            const onlyFile = Array.from(curFiles)[0];
            st.chain.push({ k: 'file', v: onlyFile });
            st.drawerOpen = true;
          } else {
            st.winScope = { k: 'fset', v: Array.from(curFiles).join(',') };
            st.drawerOpen = true;
          }
          notifyChanged();
          return;
        }
        const ei = st.extras.findIndex((x) => x.k === k && x.v === v);
        if (ei >= 0) st.extras.splice(ei, 1);
        else {
          const sameK = st.extras.findIndex((x) => x.k === k);
          if (sameK >= 0) st.extras[sameK] = { k, v };
          else st.extras.push({ k, v });
        }
        notifyChanged();
        return;
      }
      if (k === 'file' && !fromDrawer && !fromSearch && st.winScope && st.winScope.k === 'fset') {
        const curSet = String(st.winScope.v || '').split(',').filter(Boolean);
        st.winScope = null;
        if (curSet.length === 1 && curSet[0] === v) {
          st.selectedFmatCells = null;
          if (!st.chain.length) { st.drawerOpen = false; st.isolate = false; }
          notifyChanged();
          return;
        }
      }
      if (FSP_WIN_KINDS.has(k) && !fromDrawer) {
        if (st.winScope && st.winScope.k === k && st.winScope.v === v) {
          st.winScope = null;
          if (!st.chain.length) { st.drawerOpen = false; st.isolate = false; }
        } else {
          st.winScope = { k, v };
          if (openDrawer === true || k === 'mrange' || k === 'fset') st.drawerOpen = true;
        }
        notifyChanged();
        if (fromSearch) locateCardOnPanel(FSP_TARGET_CARD_OF[k]);
        return;
      }

      const existIdx = st.chain.findIndex((x) => x.k === k && x.v === v);
      if (existIdx >= 0 && !fromSearch) {
        if (existIdx === st.chain.length - 1 && !fromDrawer) {
          st.chain.pop();
          if (!st.chain.length && !st.winScope) { st.drawerOpen = false; st.isolate = false; }
        } else {
          st.chain = st.chain.slice(0, existIdx + 1);
        }
        notifyChanged();
        return;
      }

      const nr = FSP_RANK_MAP[k] || 1;
      if (fromDrawer) {
        if (navSibling && st.chain.length && st.chain[st.chain.length - 1].k === k) {
          st.chain[st.chain.length - 1] = { k, v };
        } else {
          const sameRank = st.chain.findIndex((x, idx) => idx > 0 && (FSP_RANK_MAP[x.k] || 1) >= nr && x.k === k);
          if (sameRank >= 0) st.chain = [...st.chain.slice(0, sameRank), { k, v }];
          else st.chain.push({ k, v });
        }
        st.drawerOpen = true;
        notifyChanged();
        return;
      }

      if (nr === 1) {
        st.chain = [{ k, v }];
        st.isolate = false;
        if (openDrawer === true || k === 'cat' || k === 'tok' || k === 'phase') st.drawerOpen = true;
      } else {
        if (!st.chain.length) st.chain = [{ k, v }];
        else {
          const cutIdx = st.chain.findIndex((x) => (FSP_RANK_MAP[x.k] || 1) >= nr);
          if (cutIdx >= 0) st.chain = [...st.chain.slice(0, cutIdx), { k, v }];
          else st.chain.push({ k, v });
        }
        st.drawerOpen = true;
      }
      if (openDrawer === true) st.drawerOpen = true;
      notifyChanged();
      if (fromSearch) locateCardOnPanel(FSP_TARGET_CARD_OF[k]);
    }

    function ensureGrid24FromVisual() {
      if (st.forceGrid) return;
      st.forceGrid = true;
      const grid = qs('#fsp-grid');
      const totalW = Math.max(300, grid?.getBoundingClientRect?.().width || grid?.clientWidth || 600);
      const visIds = Object.keys(st.lastBoxes).filter((id) => st.cardEls[id] && st.cardEls[id].style.display !== 'none');
      if (visIds.length > 1) {
        visIds.sort((a, b) => {
          const ba = st.lastBoxes[a];
          const bb = st.lastBoxes[b];
          return Math.abs(ba.y - bb.y) > 24 ? ba.y - bb.y : ba.x - bb.x;
        });
        const map = new Map(st.cardsCfg.map((c) => [c.id, c]));
        const next = [];
        for (const id of visIds) {
          const c = map.get(id);
          const bx = st.lastBoxes[id];
          if (c && bx) {
            c.vis = true;
            c.span24 = id === 'overview-kpi' ? 24 : clampNum(Math.round((bx.w / totalW) * 24), 6, 24);
            if (id === 'overview-kpi' && c.customH != null) {
              c.customH = Math.max(computeOverviewRequiredMinH(totalW), c.customH);
            }
            next.push(c);
            map.delete(id);
          }
        }
        for (const c of map.values()) next.push(c);
        st.cardsCfg = next;
      }
    }

    function loadPreset(pid, { persist = true } = {}) {
      const def = FULL_PANEL_BUILTIN_PRESETS[pid] || st.customPresets.find((p) => p.id === pid) || FULL_PANEL_BUILTIN_PRESETS.panorama;
      st.presetId = def.id;
      st.modified = false;
      st.forceGrid = !def.useTemplate;
      st.panColShares = {};
      st.panCardH = {};
      st.cardsCfg = makeDefaultCardsForPreset(def.id);
      st.curTier = null;
      st.fsId = null;
      st.trendGrowStartAt = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const panelEl = getPanelEl();
      if (panelEl) panelEl.scrollTop = 0;
      renderFsBar();
      renderGuideBar();
      renderPresetBar();
      renderCustPopover();
      layout(false);
      if (persist) persistLayout(true);
    }

    function focusFsBarPill(fsId) {
      if (!fsId) return false;
      const pill = qs(`#fsp-fsbar .fsp-fspill[data-fsp-fsgo="${fsId}"]`);
      if (!pill) return false;
      try { pill.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); } catch { }
      try { pill.focus?.({ preventScroll: true }); } catch { }
      return true;
    }

    function setFullscreen(id) {
      const panelEl = getPanelEl();
      const prevFsId = st.fsId;
      const liveRoot = qs('#fsp-root');
      const curActive = getShadowRoot()?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null);
      const wasInFsBar = Boolean(curActive && curActive.closest?.('#fsp-fsbar'));
      const shouldSyncFocus = Boolean(curActive && liveRoot && liveRoot.contains?.(curActive));
      if (!id || id === st.fsId) {
        st.fsId = null;
        renderFsBar();
        layout(true);
        if (panelEl) panelEl.scrollTop = st.preFsScroll;
      } else {
        if (!st.fsId && panelEl) st.preFsScroll = panelEl.scrollTop;
        st.fsId = id;
        if (panelEl) panelEl.scrollTop = 0;
        renderFsBar();
        layout(true);
      }
      renderDrawer();
      if (shouldSyncFocus) {
        if (wasInFsBar && focusFsBarPill(st.fsId)) return;
        const focusCardId = st.fsId || prevFsId;
        if (focusCardId) {
          try { qs(`.fsp-card[data-fsp-id="${focusCardId}"] .fsp-fsbtn`)?.focus?.({ preventScroll: true }); } catch { }
        }
      }
    }

    function setCardSpanSmart(cid, sp) {
      ensureGrid24FromVisual();
      const cfg = st.cardsCfg.find((c) => c.id === cid);
      if (!cfg) return;
      cfg.vis = true;
      cfg.span24 = sp;
      if (sp < 24) {
        const vis = st.cardsCfg.filter((c) => c.vis);
        const vi = vis.indexOf(cfg);
        const nxt = vis[vi + 1];
        const prv = vis[vi - 1];
        if (nxt && nxt.id !== 'overview-kpi' && nxt.span24 + sp > 24) nxt.span24 = 24 - sp;
        else if (!nxt && prv && prv.id !== 'overview-kpi' && prv.span24 === 24) prv.span24 = 24 - sp;
      }
      st.modified = true;
      renderPresetBar();
      layout(false);
      renderCustPopover();
      persistLayout(true);
    }

    // ==================== 布局主驱动 ====================
    function layout(forceContent = false, _repass = false, opts = null) {
      const root = qs('#fsp-root');
      const grid = qs('#fsp-grid');
      const stage = qs('#fsp-stage');
      if (!root || !grid) return null;
      const isLightResize = Boolean(opts && opts.lightResize);
      const panelEl = getPanelEl();

      // 实时同步抽屉停靠/浮层模式与窄屏钳制宽度，防止从宽屏拖窄时旧 fsp-dock 416px 挤压 12 卡
      if (st.drawerOpen) {
        syncDrawerGeometry(isLightResize ? opts?.knownWidth : null);
      }
      const drawerDocked = qs('#fsp-drawer')?.classList?.contains('fsp-dock') ? 416 : 0;
      let stageW = 0;
      let contentW = 0;
      let panelH = st.lastPanelH || 720;
      let overheadH = st.lastOverheadH || 96;

      if (isLightResize) {
        const hintW = Number(opts?.knownWidth);
        const wSrc = opts?.widthSource === 'panel' ? 'panel' : 'stage';
        if (Number.isFinite(hintW) && hintW > 0) {
          if (wSrc === 'panel') {
            const inset = Number.isFinite(st.lastPanelToGridInset) ? st.lastPanelToGridInset : 14;
            contentW = Math.max(260, hintW - drawerDocked - inset);
            stageW = Math.max(260, contentW + drawerDocked + (st.lastStagePadX || 0));
          } else {
            const padX = Number.isFinite(st.lastStagePadX) ? st.lastStagePadX : 0;
            stageW = hintW;
            contentW = Math.max(260, stageW - drawerDocked - padX);
          }
        } else {
          const rawGridW = grid.clientWidth || 0;
          stageW = rawGridW > 0 ? (rawGridW + drawerDocked + (st.lastStagePadX || 0)) : (stage?.clientWidth || root.clientWidth || 420);
          contentW = Math.max(260, rawGridW > 0 ? rawGridW : (stageW - drawerDocked - (st.lastStagePadX || 0)));
        }
        const previewTier = pickPanoramaTier(contentW, st.curTier);
        if (st.lastLayoutWidth != null && previewTier === st.curTier && Math.abs(st.lastLayoutWidth - contentW) < 4) {
          return null;
        }
      } else {
        const scopeBar = qs('#ctx-scope-bar');
        const tabsBar = qs('#ctx-tabs-bar');
        const topChrome = qs('#fsp-topchrome');
        const hdrBar = panelEl?.querySelector?.('.panel-header-bar');
        const panelW = panelEl?.clientWidth || 0;
        stageW = stage?.clientWidth || panelW || root.clientWidth || 420;
        const rawGridW = grid.clientWidth || 0;
        if (stageW > 0 && rawGridW > 0) {
          const padDiff = stageW - drawerDocked - rawGridW;
          if (padDiff >= 0 && padDiff <= 48) st.lastStagePadX = padDiff;
        }
        if (panelW > 0 && rawGridW > 0) {
          const insetDiff = panelW - drawerDocked - rawGridW;
          if (insetDiff >= 0 && insetDiff <= 64) st.lastPanelToGridInset = insetDiff;
        }
        contentW = Math.max(260, rawGridW > 0 ? rawGridW : (stageW - drawerDocked - (st.lastStagePadX || 0)));
        panelH = panelEl?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight - 60 : 720);
        let stagePadY = 12;
        let topChromeMb = 8;
        try {
          if (typeof getComputedStyle === 'function') {
            if (stage) {
              const scs = getComputedStyle(stage);
              stagePadY = (parseFloat(scs.paddingTop) || 0) + (parseFloat(scs.paddingBottom) || 0);
            }
            if (topChrome) {
              const tcs = getComputedStyle(topChrome);
              topChromeMb = parseFloat(tcs.marginBottom) || 0;
            }
          }
        } catch { }
        const hdrH = (hdrBar && !hdrBar.hidden && hdrBar.offsetHeight > 0) ? hdrBar.offsetHeight : 0;
        const tabsH = (tabsBar && !tabsBar.hidden) ? (tabsBar.offsetHeight || 0) : 0;
        const scopeH = (scopeBar && !scopeBar.hidden) ? (scopeBar.offsetHeight || 0) : 0;
        const topChromeH = topChrome ? ((topChrome.offsetHeight || 0) + topChromeMb) : 62;
        overheadH = hdrH + tabsH + scopeH + topChromeH + Math.ceil(stagePadY) + 4;
        st.lastPanelH = panelH;
        st.lastOverheadH = overheadH;
      }
      const availH = Math.max(320, panelH - overheadH);

      const ld = getLedger();
      const agentCfg = st.cardsCfg.find((c) => c.id === 'agent-collab');
      const explicitAgentVis = Boolean(st.modified && agentCfg?.vis);

      // 记录换档视线锚点（轻量化拖拽帧跳过同步 getBoundingClientRect，避免读写交错强制回流）
      let anchor = null;
      const prevTierBefore = st.curTier;
      const nextTierPreview = pickPanoramaTier(contentW, st.curTier);
      if (!isLightResize && st.curTier && nextTierPreview !== st.curTier && panelEl && panelEl.scrollTop > 0) {
        const pt = panelEl.getBoundingClientRect?.().top || 0;
        for (const id of Object.keys(st.cardEls)) {
          const ce = st.cardEls[id];
          if (!ce || ce.style.display === 'none') continue;
          const r = ce.getBoundingClientRect?.();
          if (r && r.bottom > pt + 40 && (!anchor || r.top < anchor.top)) {
            anchor = { id, top: r.top };
          }
        }
      }

      const res = computeFullPanelLayout({
        width: contentW,
        availHeight: availH,
        presetId: st.presetId,
        forceGrid: st.forceGrid,
        cardsCfg: st.cardsCfg,
        panColShares: st.panColShares,
        panCardH: st.panCardH,
        prevTier: st.curTier,
        prevGrid24Band: st.curGrid24Band,
        prevOvTwoRow: st.lastOvTwoRow,
        openSummaryId: st.openSummaryId,
        fsId: st.fsId,
        hasSubagentActivity: ld.hasSubagentActivity,
        explicitAgentVis,
        ledgerCounts: {
          req: ld.requests.length,
          step: ld.steps.length,
          ev: ld.events.length,
          src: (ld.contextStructure.items || []).length,
          file: ld.files.length,
          cmd: ld.commands.length
        },
        isRtl: Boolean(isRtl())
      });

      const tierChanged = prevTierBefore !== res.tier;
      st.curTier = res.tier;
      if (res.grid24Band) st.curGrid24Band = res.grid24Band;
      if (typeof res.ovTwoRow === 'boolean') st.lastOvTwoRow = res.ovTwoRow;
      st.layoutSeq += 1;
      st.lastBoxes = res.boxes;
      st.lastPanWs = res.panColWidths;
      if (root.getAttribute('data-fsp-tier') !== res.tier) root.setAttribute('data-fsp-tier', res.tier);
      if (root.getAttribute('data-fsp-active-preset') !== st.presetId) root.setAttribute('data-fsp-active-preset', st.presetId);
      const nextDir = isRtl() ? 'rtl' : 'ltr';
      if (root.getAttribute('dir') !== nextDir) root.setAttribute('dir', nextDir);

      const widthChanged = st.lastLayoutWidth != null && Math.abs(st.lastLayoutWidth - contentW) >= 1;
      const shouldSnapGeom = Boolean(forceContent || widthChanged || st.lastLayoutWidth == null || st.isLiveResizing || isLightResize);
      const hadNoAnim = root.classList.contains('fsp-no-card-anim');
      if (shouldSnapGeom && !hadNoAnim) root.classList.add('fsp-no-card-anim');
      st.lastLayoutWidth = contentW;
      st.lastObservedStageW = stageW;

      const used = new Set();
      for (const [id, box] of Object.entries(res.boxes)) {
        const elCard = ensureCardEl(id);
        used.add(id);
        const geomKey = `${box.x}|${box.y}|${box.w}|${box.h}`;
        if (elCard._fspGeomKey !== geomKey) {
          elCard._fspGeomKey = geomKey;
          elCard.style.left = `${box.x}px`;
          elCard.style.top = `${box.y}px`;
          elCard.style.width = `${box.w}px`;
          elCard.style.height = `${box.h}px`;
        }
        if (elCard.style.display !== '') elCard.style.display = '';
        if (forceContent) elCard._fspKey = '';
        // 轻量化拖拽帧仅在档位切换、卡模式变化或首次渲染时重绘卡内 HTML，平滑跟宽时零 DOM 重建
        if (!isLightResize || tierChanged || !elCard._fspKey || elCard._fspLastMode !== box.mode) {
          elCard._fspLastMode = box.mode;
          paintCard(id, box);
        }
      }
      if (!isLightResize && shouldSnapGeom && !hadNoAnim && !isPointerInteracting() && !st.isLiveResizing) {
        void grid.offsetWidth;
        root.classList.remove('fsp-no-card-anim');
      }
      const nextBand = resolvePanelWidthBand(Math.round(stageW || contentW));
      if (root.getAttribute('data-fsp-w') !== nextBand) root.setAttribute('data-fsp-w', nextBand);
      const nextGridH = `${res.gridHeight}px`;
      if (grid.style.height !== nextGridH) grid.style.height = nextGridH;
      for (const id of Object.keys(st.cardEls)) {
        if (!used.has(id) && st.cardEls[id].style.display !== 'none') st.cardEls[id].style.display = 'none';
      }
      if (!isLightResize) {
        const nextOverflow = res.gridHeight > availH;
        const overflowChanged = st.lastOverflowState !== nextOverflow;
        st.lastOverflowState = nextOverflow;
        if (!_repass && (overflowChanged || forceContent)) {
          const afterGridW = grid.clientWidth || 0;
          if (afterGridW > 0 && Math.abs(afterGridW - contentW) > 2) {
            return layout(forceContent, true);
          }
        }
        if (anchor && used.has(anchor.id) && panelEl) {
          const newTop = st.cardEls[anchor.id].getBoundingClientRect?.().top;
          if (Number.isFinite(newTop)) panelEl.scrollTop += (newTop - anchor.top);
        }
        renderFilterBar();
        const pb = qs('#fsp-pbar');
        const auxBar = pb?.parentElement?.id === 'dock-aux-context-bar' ? pb.parentElement : null;
        if (auxBar && typeof auxBar._requestAuxHeaderFit === 'function' && (forceContent || widthChanged)) {
          try { auxBar._requestAuxHeaderFit(); } catch { }
        }
        if (st.custOpen) renderCustPopover();
        const openQPop = qs('#fsp-qpop');
        if (openQPop && openQPop.classList.contains('fsp-on')) {
          positionOverlayInRoot(openQPop, qs('#fsp-qbox'), { preferredW: 440, minW: 260, align: 'left' });
        }
        // 将所有纵向滚动表格可视底边精确吸附到整数行边界，彻底杜绝半行水平腰斩
        snapFspTablesToWholeRows(root);
        if (!shouldSnapGeom && typeof setTimeout === 'function') {
          if (st._snapAfterAnimTimer) clearTimeout(st._snapAfterAnimTimer);
          st._snapAfterAnimTimer = setTimeout(() => {
            st._snapAfterAnimTimer = 0;
            if (!st.disposed && st.mounted) snapFspTablesToWholeRows(qs('#fsp-root'));
          }, 210);
        }
      }
      scheduleDraw(isLightResize ? { lightResize: true } : null);
      if (!isLightResize) syncMotionLifecycle();
      return res;
    }

    // ==================== 磁吸边缘拉伸、双端拖拽排序与画布拖选 ====================
    function showMagGuides(gx, gy, hudText, cx, cy) {
      const rootEl = qs('#fsp-root');
      const mx = qs('#fsp-magx');
      const my = qs('#fsp-magy');
      const hd = qs('#fsp-rzhud');
      const rootRect = rootEl?.getBoundingClientRect?.() || { left: 0, top: 0, width: 800, height: 600 };
      const pr = getPanelEl()?.getBoundingClientRect?.() || rootRect;
      const rootW = Math.max(260, Math.round(rootEl?.clientWidth || rootRect.width || 800));
      if (mx) {
        if (gx != null) {
          mx.style.display = 'block';
          mx.style.left = `${clampNum(Math.round(gx - rootRect.left), 0, rootW - 2)}px`;
          mx.style.top = `${Math.max(0, Math.round(pr.top - rootRect.top))}px`;
          mx.style.height = `${Math.max(120, Math.round(pr.height))}px`;
        } else {
          mx.style.display = 'none';
        }
      }
      if (my) {
        if (gy != null) {
          my.style.display = 'block';
          my.style.top = `${Math.max(0, Math.round(gy - rootRect.top))}px`;
          my.style.left = '0px';
          my.style.width = `${rootW}px`;
        } else {
          my.style.display = 'none';
        }
      }
      if (hd) {
        if (hudText) {
          if (hd.style.display !== 'block') hd.style.display = 'block';
          const prevLen = hd._lastHudLen || 0;
          if (hd.textContent !== hudText) {
            hd.textContent = hudText;
            if (!hd._cachedW || Math.abs(hudText.length - prevLen) >= 3) {
              hd._cachedW = hd.offsetWidth || 160;
              hd._lastHudLen = hudText.length;
            }
          }
          const hdW = hd._cachedW || 160;
          const localX = clampNum(Math.round(cx - rootRect.left + 12), 8, Math.max(8, rootW - hdW - 8));
          const localY = Math.max(8, Math.round(cy - rootRect.top - 30));
          if (hd._lastLeft !== localX) {
            hd._lastLeft = localX;
            hd.style.left = `${localX}px`;
          }
          if (hd._lastTop !== localY) {
            hd._lastTop = localY;
            hd.style.top = `${localY}px`;
          }
        } else {
          if (hd.style.display !== 'none') hd.style.display = 'none';
          hd._cachedW = 0;
          hd._lastHudLen = 0;
          hd._lastLeft = null;
          hd._lastTop = null;
        }
      }
    }

    function computeMemBrushRange(g) {
      const lim = g.limitK || 512;
      const cols = Math.max(1, g.cols || 1);
      const rows = Math.max(1, g.rows || 1);
      const unit = Math.max(1, g.unit || 2);
      const nCells = Math.max(1, g.nCells || Math.ceil(lim / unit));
      const idxAt = (px, py) => {
        const c = clampNum(Math.floor(((px - g.x0) / Math.max(1, g.pw)) * cols), 0, cols - 1);
        const r = clampNum(Math.floor(((py - (g.y0 || 0)) / Math.max(1, g.ph || 1)) * rows), 0, rows - 1);
        return clampNum(r * cols + c, 0, nCells - 1);
      };
      const i0 = idxAt(st.brush.x0, st.brush.y0);
      const i1 = idxAt(st.brush.x1, st.brush.y1);
      const minIdx = Math.min(i0, i1);
      const maxIdx = Math.max(i0, i1);
      const k1 = Math.max(0, minIdx * unit);
      const k2 = Math.min(lim, (maxIdx + 1) * unit);
      return { k1, k2, minIdx, maxIdx };
    }

    function computeFmatBrushSelection(g) {
      const x0 = clampNum(Math.min(st.brush.x0, st.brush.x1), g.x0, g.x0 + g.pw);
      const x1 = clampNum(Math.max(st.brush.x0, st.brush.x1), g.x0, g.x0 + g.pw);
      const y0 = clampNum(Math.min(st.brush.y0, st.brush.y1), g.y0 || 0, (g.y0 || 0) + (g.ph || 1));
      const y1 = clampNum(Math.max(st.brush.y0, st.brush.y1), g.y0 || 0, (g.y0 || 0) + (g.ph || 1));
      const matchedFiles = [];
      const fileSeen = new Set();
      const matchedCellKeys = new Set();
      const matchedRows = new Set();
      const activeCells = Array.isArray(g.activeCells) ? g.activeCells : [];
      for (const cell of activeCells) {
        if (cell.x + cell.w >= x0 && cell.x <= x1 && cell.y + cell.h >= y0 && cell.y <= y1) {
          if (!fileSeen.has(cell.fn)) {
            fileSeen.add(cell.fn);
            matchedFiles.push(cell.fn);
          }
          matchedCellKeys.add(`${cell.fn}::${cell.bi}`);
          matchedRows.add(cell.bi);
        }
      }
      // 纯水平拖线（垂直跨度 < 6px）未直接命中单行活跃格时，兜底收集横向覆盖的文件列
      if (!matchedFiles.length && (y1 - y0) < 6 && Array.isArray(g.fileNames) && g.fileNames.length) {
        const slotW = Math.max(1, g.slotW || g.cw || 1);
        const f1 = clampNum(Math.floor((x0 - g.x0) / slotW), 0, g.fileNames.length - 1);
        const f2 = clampNum(Math.floor((x1 - g.x0) / slotW), 0, g.fileNames.length - 1);
        for (let fi = Math.min(f1, f2); fi <= Math.max(f1, f2); fi++) {
          const fn = g.fileNames[fi];
          if (fn && !fileSeen.has(fn)) {
            fileSeen.add(fn);
            matchedFiles.push(fn);
          }
        }
      }
      return { files: matchedFiles, cellKeys: matchedCellKeys, rows: matchedRows };
    }

    function computeWfallBrushRange(g) {
      const reqNums = Array.isArray(g.reqNums) ? g.reqNums : [];
      if (!reqNums.length) return null;
      const ya = Math.min(st.brush.y0, st.brush.y1);
      const yb = Math.max(st.brush.y0, st.brush.y1);
      const i1 = clampNum(Math.floor((ya - (g.topH || 0)) / Math.max(1, g.rh || 1)), 0, reqNums.length - 1);
      const i2 = clampNum(Math.floor((yb - (g.topH || 0)) / Math.max(1, g.rh || 1)), 0, reqNums.length - 1);
      const picked = reqNums.slice(Math.min(i1, i2), Math.max(i1, i2) + 1);
      if (!picked.length) return null;
      return { r1: fspArrMin(picked), r2: fspArrMax(picked) };
    }

    function computeSpdistBrushRange(g) {
      const spReqs = Array.isArray(g.spReqs) ? g.spReqs : [];
      if (spReqs.length < 2) return null;
      const a = clampNum(Math.min(st.brush.x0, st.brush.x1), g.x0, g.x0 + g.pw);
      const b = clampNum(Math.max(st.brush.x0, st.brush.x1), g.x0, g.x0 + g.pw);
      if (b - a < 2) return null;
      const i1 = clampNum(Math.round(((a - g.x0) / Math.max(1, g.pw)) * (spReqs.length - 1)), 0, spReqs.length - 1);
      const i2 = clampNum(Math.round(((b - g.x0) / Math.max(1, g.pw)) * (spReqs.length - 1)), 0, spReqs.length - 1);
      const picked = spReqs.slice(Math.min(i1, i2), Math.max(i1, i2) + 1);
      if (!picked.length) return null;
      return { r1: fspArrMin(picked), r2: fspArrMax(picked) };
    }

    function computeBrushPreview() {
      const g = st.brush.cv?._brush;
      if (!g) return '';
      const a = Math.min(st.brush.x0, st.brush.x1);
      const b = Math.max(st.brush.x0, st.brush.x1);
      const ld = getLedger();
      if (g.kind === 'req' && ld.asc.length) {
        const k1 = Math.max(0, Math.floor((a - g.x0) / g.st));
        const k2 = Math.floor((b - g.x0) / g.st);
        const r1 = ld.asc[Math.min(ld.asc.length - 1, k1 * g.per)];
        const r2 = ld.asc[Math.min(ld.asc.length - 1, (k2 + 1) * g.per - 1)];
        return r1 && r2 ? `R${r1.n}–R${r2.n}` : '';
      }
      if (g.kind === 'time') {
        const t1 = g.t0 + clampNum((a - g.x0) / Math.max(1, g.pw)) * (g.t1 - g.t0);
        const t2 = g.t0 + clampNum((b - g.x0) / Math.max(1, g.pw)) * (g.t1 - g.t0);
        const nowTxt = tr('fsp.now');
        return `${formatRelSec(t1, nowTxt)}~${formatRelSec(t2, nowTxt)}`;
      }
      if (g.kind === 'mem') {
        const { k1, k2 } = computeMemBrushRange(g);
        return `${k1}K–${k2}K`;
      }
      if (g.kind === 'step') {
        const s1 = Math.max(1, Math.round((a / Math.max(1, g.w)) * g.mx));
        const s2 = Math.min(g.maxStep || g.mx, Math.round((b / Math.max(1, g.w)) * g.mx));
        return s2 >= s1 ? `S${s1}–S${s2}` : '';
      }
      if (g.kind === 'ticks' && Array.isArray(g.cmds) && g.cmds.length) {
        const i1 = clampNum(Math.floor((g.w - b) / Math.max(1, g.sp)), 0, g.cmds.length - 1);
        const i2 = clampNum(Math.floor((g.w - a) / Math.max(1, g.sp)), 0, g.cmds.length - 1);
        const ss = [];
        for (let i = Math.min(i1, i2); i <= Math.max(i1, i2); i++) {
          const sn = g.cmds[i]?.stepIndex;
          if (sn != null) ss.push(sn);
        }
        return ss.length ? `S${fspArrMin(ss)}–S${fspArrMax(ss)}` : '';
      }
      if (g.kind === 'fmat' && g.cols > 0) {
        const sel = computeFmatBrushSelection(g);
        return sel.files.length ? tr('fsp.filesCount', { n: sel.files.length }) : '';
      }
      if (g.kind === 'wfallRows') {
        const rng = computeWfallBrushRange(g);
        return rng ? `R${rng.r1}–R${rng.r2}` : '';
      }
      if (g.kind === 'spdist') {
        const rng = computeSpdistBrushRange(g);
        return rng ? `R${rng.r1}–R${rng.r2}` : '';
      }
      return '';
    }

    function isPointerInteracting() {
      if (st.mrz || st.brush.on) return true;
      if (st.mdrag && (st.mdrag.active || st.mdrag.longPressTimer)) return true;
      if (st.custDrag && (st.custDrag.active || st.custDrag.longPressTimer)) return true;
      if (st.custOpen) {
        const sr = getShadowRoot();
        const actEl = sr?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null);
        if (actEl && actEl.id === 'fsp-cpname') return true;
      }
      return false;
    }

    function flushPendingUpdateIfIdle() {
      if (st.disposed || !st.pendingUpdateInput || isPointerInteracting()) return;
      const next = st.pendingUpdateInput;
      st.pendingUpdateInput = null;
      updateData(next);
    }

    function ensureDragGhost(label) {
      const rootEl = qs('#fsp-root');
      if (!rootEl) return null;
      let ghost = rootEl.querySelector('.fsp-drag-ghost');
      if (!ghost) {
        ghost = document.createElement('div');
        ghost.className = 'fsp-drag-ghost';
        rootEl.appendChild(ghost);
      }
      ghost.textContent = label || '';
      ghost.style.display = 'flex';
      return ghost;
    }

    function hideDragGhost() {
      const ghost = qs('#fsp-root .fsp-drag-ghost');
      if (ghost) ghost.style.display = 'none';
    }

    function toggleCardVisibility(cid) {
      ensureGrid24FromVisual();
      const cfg = st.cardsCfg.find((c) => c.id === cid);
      if (!cfg) return;
      const nextVis = !cfg.vis;
      const visibleCount = st.cardsCfg.filter((c) => c.vis).length;
      if (!nextVis && visibleCount <= 1) return;
      cfg.vis = nextVis;
      st.modified = true;
      renderPresetBar();
      layout(false);
      renderCustPopover();
      persistLayout(true);
    }

    function reorderCardByIndex(fromIdx, toIdx) {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= st.cardsCfg.length || toIdx >= st.cardsCfg.length) return false;
      ensureGrid24FromVisual();
      const [moved] = st.cardsCfg.splice(fromIdx, 1);
      if (!moved) return false;
      st.cardsCfg.splice(toIdx, 0, moved);
      st.modified = true;
      renderPresetBar();
      layout(false);
      renderCustPopover();
      persistLayout(true);
      return true;
    }

    function bindEvents() {
      const root = qs('#fsp-root');
      const grid = qs('#fsp-grid');
      const pbar = qs('#fsp-pbar');
      const sr = getShadowRoot();
      if (!root || !grid) return;

      const addL = (target, type, fn, opts) => {
        if (!target || typeof target.addEventListener !== 'function') return;
        target.addEventListener(type, fn, opts);
        st.boundCleanups.push(() => {
          try { target.removeEventListener(type, fn, opts); } catch { }
        });
      };

      const handleFspClick = (e) => {
        const target = e.target;
        if (st.brush.skipAt > 0) {
          const isBrushEl = Boolean(target?.closest?.('canvas[data-fsp-v], .fsp-k > div[data-fsp-kp]'));
          const age = performance.now() - st.brush.skipAt;
          st.brush.skipAt = 0;
          if (isBrushEl && age < 260) {
            e.stopPropagation();
            return;
          }
        }
        if (st.mdragSkipAt && performance.now() - st.mdragSkipAt < 240 && target?.closest?.('#fsp-grid')) {
          e.stopPropagation();
          return;
        }
        const showBtn = target.closest?.('[data-fsp-showcard]');
        if (showBtn) {
          e.stopPropagation();
          const cid = showBtn.dataset.fspShowcard;
          if (st.fsId) setFullscreen(null);
          ensureGrid24FromVisual();
          let cfg = st.cardsCfg.find((c) => c.id === cid);
          if (!cfg && FULL_PANEL_CARD_META.some((m) => m.id === cid)) {
            cfg = { id: cid, vis: true, span24: (cid === 'overview-kpi' || cid === 'tech-drawer') ? 24 : 12, hWeight: 1.4, customH: null };
            st.cardsCfg.push(cfg);
          }
          if (cfg) {
            cfg.vis = true;
            st.modified = true;
            renderPresetBar();
            layout(false);
            renderCustPopover();
            renderDrawer();
            locateCardOnPanel(cid);
            persistLayout(true);
          }
          return;
        }

        const fsBtn = target.closest?.('[data-fsp-fs]');
        if (fsBtn) { e.stopPropagation(); setFullscreen(fsBtn.dataset.fspFs); return; }
        const fsGo = target.closest?.('[data-fsp-fsgo]');
        if (fsGo) { e.stopPropagation(); if (st.fsId !== fsGo.dataset.fspFsgo) setFullscreen(fsGo.dataset.fspFsgo); return; }

        const delP = target.closest?.('[data-fsp-delpreset]');
        if (delP) {
          e.stopPropagation();
          const pid = delP.dataset.fspDelpreset;
          const visibleBefore = getVisiblePresets();
          if (visibleBefore.length <= 1) return;
          const delIdx = visibleBefore.findIndex((p) => p.id === pid);
          if (FULL_PANEL_BUILTIN_PRESETS[pid]) {
            if (!st.deletedBuiltinPresets.includes(pid)) st.deletedBuiltinPresets.push(pid);
          } else {
            st.customPresets = st.customPresets.filter((p) => p.id !== pid);
          }
          const visibleAfter = getVisiblePresets();
          if (st.presetId === pid) {
            const fallback = visibleAfter[Math.min(delIdx, visibleAfter.length - 1)] || visibleAfter[0];
            if (fallback) loadPreset(fallback.id, { persist: true });
          } else {
            renderPresetBar();
            if (st.custOpen) renderCustPopover();
            persistLayout(true);
          }
          return;
        }

        if (target?.id === 'fsp-drawer-backdrop' || target?.closest?.('#fsp-drawer-backdrop')) {
          e.stopPropagation();
          if (st.drawerOpen) {
            st.drawerOpen = false;
            renderDrawer();
            layout(false);
            renderFilterBar();
          }
          return;
        }

        const preBtn = target.closest?.('button[data-fsp-preset]');
        if (preBtn) { e.stopPropagation(); loadPreset(preBtn.dataset.fspPreset, { persist: true }); return; }

        const actEl = target.closest?.('[data-fsp-act]');
        if (actEl) {
          e.stopPropagation();
          const act = actEl.dataset.fspAct;
          if (act === 'exitfs') setFullscreen(null);
          else if (act === 'try3') loadPreset('triad', { persist: true });
          else if (act === 'opencust') { st.custOpen = !st.custOpen; renderPresetBar(); renderCustPopover(); }
          else if (act === 'closecust') { st.custOpen = false; renderPresetBar(); renderCustPopover(); }
          else if (act === 'hideguide') {
            st.guideHidden = true; st.guideOpen = false;
            renderGuideBar(); renderPresetBar(); layout(false); persistLayout(true);
            try { qs('#fsp-pbar [data-fsp-act="toggleguide"]')?.focus?.({ preventScroll: true }); } catch { }
          }
          else if (act === 'toggleguide') { st.guideHidden = !st.guideHidden; st.guideOpen = !st.guideHidden; renderGuideBar(); renderPresetBar(); layout(false); persistLayout(true); }
          else if (act === 'resetpreset') loadPreset(st.presetId, { persist: true });
          else if (act === 'restorebuiltin') {
            st.deletedBuiltinPresets = [];
            if (!getVisiblePresets().some((p) => p.id === st.presetId)) {
              loadPreset('panorama', { persist: true });
            } else {
              renderPresetBar();
              renderCustPopover();
              persistLayout(true);
            }
          } else if (act === 'rescan') {
            actEl.classList.remove('fsp-spinning');
            void actEl.offsetWidth;
            actEl.classList.add('fsp-spinning');
            setTimeout(() => { try { actEl.classList.remove('fsp-spinning'); } catch { } }, 560);
            try { onTriggerRescan(); } catch { }
            qsAll('[data-fsp-act="rescan"]').forEach((el) => {
              el.classList.add('fsp-spinning');
              setTimeout(() => { try { el.classList.remove('fsp-spinning'); } catch { } }, 560);
            });
          } else if (act === 'clearipcbrush') {
            if (st.winScope && st.winScope.k === 'trange') st.winScope = null;
            st.chain = st.chain.filter((n) => n.k !== 'trange');
            st.extras = st.extras.filter((n) => n.k !== 'trange');
            if (!st.chain.length && !st.winScope) {
              st.drawerOpen = false;
              st.isolate = false;
            }
            st.viewRev += 1;
            notifyChanged();
          }
          else if (act === 'copyhandoff') {
            const core = getCore();
            if (core && typeof core.buildSessionHandoffPrompt === 'function') {
              const promptText = core.buildSessionHandoffPrompt(getLedger(), {
                lang: typeof getLang === 'function' ? getLang() : 'zh-CN'
              });
              writeHandoffToClipboard(promptText);
              st.lastHandoffPrompt = promptText;
              st.handoffCopiedChars = promptText.length;
              st.handoffCopiedUntil = Date.now() + 2400;
              if (st.handoffFeedbackTimer) {
                clearTimeout(st.handoffFeedbackTimer);
                st.handoffFeedbackTimer = null;
              }
              renderPresetBar();
              st.handoffFeedbackTimer = setTimeout(() => {
                st.handoffFeedbackTimer = null;
                st.handoffCopiedUntil = 0;
                if (st.mounted && !st.disposed) renderPresetBar();
              }, 2450);
            }
          }
          else if (act === 'selall12') {
            if (st.presetId === 'panorama') loadPreset('panorama', { persist: true });
            else {
              st.cardsCfg.forEach((c) => { c.vis = true; c.customH = null; });
              st.modified = true;
              renderPresetBar(); layout(false); renderCustPopover(); persistLayout(true);
            }
          } else if (act === 'only3') {
            const keep = new Set(['overview-kpi', 'request-cost', 'trend-pulse']);
            st.cardsCfg.forEach((c) => {
              c.vis = keep.has(c.id);
              c.customH = null;
              if (c.id === 'overview-kpi') c.span24 = 24;
              if (c.id === 'request-cost') c.span24 = 14;
              if (c.id === 'trend-pulse') c.span24 = 10;
            });
            st.forceGrid = true;
            st.modified = true;
            renderPresetBar(); layout(false); renderCustPopover(); persistLayout(true);
          } else if (act === 'savepreset') {
            ensureGrid24FromVisual();
            const inp = qs('#fsp-cpname');
            const nm = String(inp?.value || '').trim() || tr('fsp.cust.defaultName', { n: st.customPresets.length + 1 });
            const pid = `cust_${Date.now()}`;
            const vis = st.cardsCfg.filter((c) => c.vis);
            st.customPresets.push({
              id: pid,
              name: nm.slice(0, 32),
              desc: tr('fsp.cust.savedDesc', { n: vis.length }),
              items: vis.map((c) => [c.id, st.lastBoxes[c.id]?.sp24 || c.span24, c.hWeight, c.customH])
            });
            st.presetId = pid;
            st.modified = false;
            st.forceGrid = true;
            renderPresetBar(); renderCustPopover(); persistLayout(true);
          }
          return;
        }

        const ctogBtn = target.closest?.('[data-fsp-ctog]');
        if (ctogBtn) {
          e.stopPropagation();
          toggleCardVisibility(ctogBtn.dataset.fspCtog);
          return;
        }

        const cspan = target.closest?.('[data-fsp-cspan]');
        if (cspan) {
          e.stopPropagation();
          const [cid, sp] = cspan.dataset.fspCspan.split(':');
          setCardSpanSmart(cid, Number(sp));
          return;
        }
        const cmv = target.closest?.('[data-fsp-cmv]');
        if (cmv) {
          e.stopPropagation();
          const [idx, d] = cmv.dataset.fspCmv.split(':').map(Number);
          reorderCardByIndex(idx, idx + d);
          return;
        }

        const trw = target.closest?.('[data-fsp-trwin]');
        if (trw) { e.stopPropagation(); st.traceWinSec = Number(trw.dataset.fspTrwin) || 0; layout(false); return; }

        const texp = target.closest?.('[data-fsp-techexp]');
        if (texp) {
          e.stopPropagation();
          const openIt = texp.dataset.fspTechexp === '1';
          if (st.presetId === 'panorama' && !st.forceGrid) st.panCardH['tech-drawer'] = openIt ? 228 : 36;
          else {
            const c = st.cardsCfg.find((x) => x.id === 'tech-drawer');
            if (c) c.customH = openIt ? 228 : 42;
          }
          st.modified = true;
          renderPresetBar(); layout(false); persistLayout(true);
          return;
        }

        const qcat = target.closest?.('[data-fsp-qcat]');
        if (qcat) { e.stopPropagation(); st.qCat = qcat.dataset.fspQcat; st.qAct = 0; renderSearchPop(true); qs('#fsp-q')?.focus?.(); return; }
        const qi = target.closest?.('[data-fsp-qi]');
        if (qi) {
          e.stopPropagation();
          const f = qi.dataset.fspQi;
          st.qStr = '';
          const qInp = qs('#fsp-q');
          if (qInp) qInp.value = '';
          closeSearchPop();
          applyAction(f, { fromDrawer: false, openDrawer: true, fromSearch: true });
          return;
        }

        const srt = target.closest?.('[data-fsp-sort]');
        if (srt) {
          e.stopPropagation();
          const [tbl, ...rest] = srt.dataset.fspSort.split(':');
          toggleSort(tbl, rest.join(':'));
          return;
        }

        const fb = target.closest?.('[data-fsp-fb]');
        if (fb) {
          e.stopPropagation();
          const [a, b] = fb.dataset.fspFb.split(':');
          if (a === 'root') { st.winScope = null; st.chain = []; st.extras = []; st.ctxDrillPath = []; st.dimFocus = {}; st.viewRev += 1; st.isolate = false; st.drawerOpen = false; notifyChanged(); }
          else if (a === 'spot') toggleSpotlight();
          else if (a === 'winrm') { st.winScope = null; if (!st.chain.length) { st.drawerOpen = false; st.isolate = false; } notifyChanged(); }
          else if (a === 'winopen') { st.drawerOpen = true; renderDrawer(); layout(false); renderFilterBar(); }
          else if (a === 'winonly') { st.chain = []; st.isolate = false; notifyChanged(); }
          else if (a === 'clrsort') { st.sorts = {}; st.sv += 1; notifyChanged(); }
          else if (a === 'chto') { st.chain = st.chain.slice(0, Number(b) + 1); notifyChanged(); }
          else if (a === 'chrm') { st.chain = st.chain.slice(0, Number(b)); if (!st.chain.length && !st.winScope) { st.drawerOpen = false; st.isolate = false; } notifyChanged(); }
          else if (a === 'exrm') { st.extras.splice(Number(b), 1); notifyChanged(); }
          else if (a === 'up') {
            if (st.chain.length > 1) st.chain.pop();
            else if (st.chain.length === 1 && st.winScope) st.chain = [];
            else { st.chain = []; st.winScope = null; st.drawerOpen = false; st.isolate = false; }
            notifyChanged();
          } else if (a === 'iso') { st.isolate = !st.isolate; notifyChanged(); }
          else if (a === 'dr' || a === 'close') { st.drawerOpen = a === 'dr' ? !st.drawerOpen : false; renderDrawer(); layout(false); renderFilterBar(); }
          return;
        }

        if (!target.closest?.('#fsp-qbox') && !target.closest?.('#fsp-qpop')) closeSearchPop();
        if (!target.closest?.('#fsp-custpop') && !target.closest?.('.fsp-cbtn') && st.custOpen) {
          st.custOpen = false; renderPresetBar(); renderCustPopover();
        }

        const rfBtn = target.closest?.('[data-fsp-rf]');
        if (rfBtn) {
          e.stopPropagation();
          const cid = rfBtn.dataset.fspRf;
          st.trendGrowStartAt = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
          st.viewRev += 1;
          try { onTriggerRescan(); } catch { }
          layout(false);
          const nextBtn = qs(`[data-fsp-rf="${cid}"]`) || rfBtn;
          nextBtn.classList.remove('fsp-spinning');
          void nextBtn.offsetWidth;
          nextBtn.classList.add('fsp-spinning');
          setTimeout(() => { try { nextBtn.classList.remove('fsp-spinning'); } catch { } }, 560);
          return;
        }

        const vswBtn = target.closest?.('[data-fsp-vsw]');
        if (vswBtn) {
          e.stopPropagation();
          const [cid, nextView] = String(vswBtn.dataset.fspVsw || '').split(':');
          if (cid && nextView && st.cardViews[cid] !== nextView) {
            st.cardViews[cid] = nextView;
            st.viewRev += 1;
            layout(false);
          }
          return;
        }

        const agPalBtn = target.closest?.('[data-fsp-agpal]');
        if (agPalBtn) {
          e.stopPropagation();
          const [, nextPal] = String(agPalBtn.dataset.fspAgpal || '').split(':');
          if (nextPal && st.agentPalette !== nextPal) {
            st.agentPalette = nextPal;
            st.viewRev += 1;
            layout(false);
          }
          return;
        }

        const dimBtn = target.closest?.('[data-fsp-dim]');
        if (dimBtn) {
          e.stopPropagation();
          const [cid, dk] = String(dimBtn.dataset.fspDim || '').split(':');
          if (cid && dk) {
            st.dimFocus[cid] = st.dimFocus[cid] === dk ? '' : dk;
            st.viewRev += 1;
            layout(false);
            scheduleDraw();
          }
          return;
        }

        const wzUpBtn = target.closest?.('[data-fsp-wz-up]');
        if (wzUpBtn) {
          e.stopPropagation();
          if (st.ctxDrillPath.length > 0) {
            st.ctxDrillPath = st.ctxDrillPath.slice(0, st.ctxDrillPath.length - 1);
            if (st.ctxDrillPath.length < 2) {
              st.chain = st.chain.filter((n) => n.k !== 'cat' && n.k !== 'inj');
              st.extras = st.extras.filter((n) => n.k !== 'cat' && n.k !== 'inj');
            }
            st.viewRev += 1;
            notifyChanged();
          }
          return;
        }

        const wzLvBtn = target.closest?.('[data-fsp-wz-lv]');
        if (wzLvBtn) {
          e.stopPropagation();
          const lv = Math.max(0, Number(wzLvBtn.dataset.fspWzLv || 0));
          st.ctxDrillPath = st.ctxDrillPath.slice(0, lv);
          if (lv < 2) {
            st.chain = st.chain.filter((n) => n.k !== 'cat' && n.k !== 'inj');
            st.extras = st.extras.filter((n) => n.k !== 'cat' && n.k !== 'inj');
          }
          st.viewRev += 1;
          notifyChanged();
          return;
        }

        const tabBtn = target.closest?.('[data-fsp-tab]');
        if (tabBtn) { e.stopPropagation(); st.tabs[tabBtn.dataset.fspTab] = Number(tabBtn.dataset.fspTi) || 0; layout(false); return; }
        const openBtn = target.closest?.('[data-fsp-open]');
        if (openBtn) {
          e.stopPropagation();
          const targetOpenId = openBtn.dataset.fspOpen;
          const hadFocus = (getShadowRoot()?.activeElement || (typeof document !== 'undefined' ? document.activeElement : null)) === openBtn;
          st.openSummaryId = st.openSummaryId === targetOpenId ? null : targetOpenId;
          layout(false);
          if (hadFocus && targetOpenId) {
            try { qs(`.fsp-sumb[data-fsp-open="${targetOpenId}"]`)?.focus?.({ preventScroll: true }); } catch { }
          }
          return;
        }

        const pvBtn = target.closest?.('[data-fsp-pv-act]');
        if (pvBtn) {
          e.stopPropagation();
          const act = pvBtn.dataset.fspPvAct;
          const pvKey = pvBtn.dataset.fspPvKey || '';
          const setFeedback = (key, text) => {
            st.previewFeedback = { key, text, at: Date.now() };
            const liveSlot = qs('#fsp-drawer .fsp-codeview-slot');
            if (liveSlot && liveSlot.dataset.fspCodeviewKey === key) {
              const rec = st.previewCache.get(key);
              renderCodePreviewIntoSlot(liveSlot, rec, Number(liveSlot.dataset.fspHlStart || 0), Number(liveSlot.dataset.fspHlEnd || 0));
            }
          };
          if (act === 'toggle-file-pv' && pvKey) {
            if (st.previewCollapsedFiles.has(pvKey)) st.previewCollapsedFiles.delete(pvKey);
            else st.previewCollapsedFiles.add(pvKey);
            renderDrawer();
          } else if (act === 'reveal-inj' && revealContextItemFn) {
            const iid = pvBtn.dataset.fspPvId || '';
            void Promise.resolve(revealContextItemFn(iid)).then((res) => {
              setFeedback(`inj:${iid}`, res?.ok ? tr('fsp.preview.revealed') : mapPreviewErrorText(res?.errorCode));
            });
          } else if (act === 'open-ide-inj' && openContextItemInIdeFn) {
            void Promise.resolve(openContextItemInIdeFn(pvBtn.dataset.fspPvId || ''));
          } else if (act === 'reveal-file' && revealLocalFileFn) {
            const fp = pvBtn.dataset.fspPvPath || '';
            void Promise.resolve(revealLocalFileFn(fp)).then((res) => {
              setFeedback(`file:${fp}`, res?.ok ? tr('fsp.preview.revealed') : mapPreviewErrorText(res?.errorCode));
            });
          } else if (act === 'open-ide-file' && openSessionFileInIdeFn) {
            void Promise.resolve(openSessionFileInIdeFn(pvBtn.dataset.fspPvPath || ''));
          } else if (act === 'copy-pv' && pvKey) {
            const rec = st.previewCache.get(pvKey);
            const content = rec?.data?.ok ? String(rec.data.content || '') : '';
            if (content) {
              try {
                if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                  void navigator.clipboard.writeText(content);
                }
              } catch { }
              setFeedback(pvKey, tr('fsp.preview.copied'));
            }
          }
          return;
        }

        const inDr = Boolean(target.closest?.('#fsp-drawer'));
        const fNode = target.closest?.('[data-fsp-f]');
        if (fNode && fNode.dataset.fspF) {
          e.stopPropagation();
          applyAction(fNode.dataset.fspF, { fromDrawer: inDr, shift: e.shiftKey, navSibling: fNode.dataset.fspSib === '1' });
          return;
        }
        const cv = target.closest?.('canvas[data-fsp-v]');
        if (cv) {
          if (typeof cv.getBoundingClientRect === 'function' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
            const cb = cv.getBoundingClientRect();
            const cx = e.clientX - cb.left;
            const cy = e.clientY - cb.top;
            if (!st.hover.cv || st.hover.cv !== cv || Math.abs(st.hover.x - cx) > 1 || Math.abs(st.hover.y - cy) > 1) {
              st.hover = { cv, x: cx, y: cy };
              drawSingleCanvas(cv);
            }
          }
          if (e.shiftKey && cv._hitShift) {
            e.stopPropagation();
            if (cv._hitMemCell) st.selectedMemCell = cv._hitMemCell;
            applyAction(cv._hitShift, { fromDrawer: inDr, shift: false, openDrawer: true });
            return;
          }
          if (cv._hit) {
            e.stopPropagation();
            if (cv.dataset?.fspV === 'memmap' && Array.isArray(cv._wizDrillNext) && cv._wizDrillNext.length) {
              st.ctxDrillPath = cv._wizDrillNext.slice();
              st.viewRev += 1;
            }
            if (cv._hitMemCell) {
              const curCat = getScopeVal('cat');
              st.selectedMemCell = curCat === cv._hitMemCell.catKey ? null : cv._hitMemCell;
            }
            if (cv._hitFmatCell) {
              const key = `${cv._hitFmatCell.file}::${cv._hitFmatCell.bi}`;
              if (e.shiftKey) {
                const nextCells = new Set(st.selectedFmatCells || []);
                if (nextCells.has(key)) nextCells.delete(key);
                else nextCells.add(key);
                st.selectedFmatCells = nextCells.size ? nextCells : null;
              } else {
                const curFile = getScopeVal('file');
                st.selectedFmatCells = curFile === cv._hitFmatCell.file ? null : new Set([key]);
              }
            }
            applyAction(cv._hit, { fromDrawer: inDr, shift: e.shiftKey });
          }
        }
      };

      // 点击委托：#fsp-root 与 #fsp-pbar（合并入顶栏后独立于 #fsp-root）共用处理函数
      addL(root, 'click', handleFspClick);
      addL(root, 'keydown', (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          const ctog = e.target?.closest?.('#fsp-custpop .fsp-ctoggle[data-fsp-ctog]');
          if (ctog) {
            const cid = ctog.dataset.fspCtog;
            const curIdx = st.cardsCfg.findIndex((c) => c.id === cid);
            const nextIdx = curIdx + (e.key === 'ArrowUp' ? -1 : 1);
            if (curIdx >= 0 && nextIdx >= 0 && nextIdx < st.cardsCfg.length) {
              e.preventDefault();
              e.stopPropagation();
              if (reorderCardByIndex(curIdx, nextIdx)) {
                try { qs(`#fsp-custpop .fsp-ctoggle[data-fsp-ctog="${cid}"]`)?.focus?.({ preventScroll: true }); } catch { }
              }
            }
            return;
          }
        }
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.target?.id === 'fsp-cpname' && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          qs('#fsp-custpop [data-fsp-act="savepreset"]')?.click?.();
          return;
        }
        const fbChip = e.target?.closest?.('#fsp-fbar [role="button"][data-fsp-fb]');
        if (fbChip && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          e.stopPropagation();
          fbChip.click();
          return;
        }
        const sortTh = e.target?.closest?.('th[data-fsp-sort]');
        if (sortTh && (e.key === 'Enter' || e.key === ' ')) {
          const [tid, colKey] = String(sortTh.dataset.fspSort || '').split(':');
          if (tid && colKey) {
            e.preventDefault();
            e.stopPropagation();
            toggleSort(tid, colKey);
          }
          return;
        }
        const fRow = e.target?.closest?.('tr[data-fsp-f]');
        if (fRow) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            applyAction(fRow.dataset.fspF, { fromDrawer: Boolean(fRow.closest?.('#fsp-drawer')), shift: e.shiftKey });
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const tbody = fRow.parentElement;
            const rows = tbody ? Array.from(tbody.querySelectorAll('tr[data-fsp-f]')) : [];
            const idx = rows.indexOf(fRow);
            if (idx >= 0 && rows.length > 1) {
              e.preventDefault();
              const next = Math.max(0, Math.min(rows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
              rows[next]?.focus?.({ preventScroll: true });
            }
            return;
          }
        }
        const cardTabBtn = e.target?.closest?.('.fsp-tabs [role="tab"]');
        if (cardTabBtn && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
          const tabList = cardTabBtn.closest('.fsp-tabs');
          const tabs = tabList ? Array.from(tabList.querySelectorAll('[role="tab"]:not([disabled])')) : [];
          const curIdx = tabs.indexOf(cardTabBtn);
          if (curIdx >= 0 && tabs.length > 1) {
            e.preventDefault();
            e.stopPropagation();
            const nextIdx = e.key === 'Home'
              ? 0
              : (e.key === 'End'
                ? tabs.length - 1
                : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length);
            const nextBtn = tabs[nextIdx];
            if (nextBtn) {
              const tabCardId = nextBtn.dataset.fspTab;
              const tabTi = nextBtn.dataset.fspTi;
              const trWin = nextBtn.dataset.fspTrwin;
              nextBtn.click();
              const focusSel = tabCardId
                ? `.fsp-tabs [data-fsp-tab="${tabCardId}"][data-fsp-ti="${tabTi}"]`
                : (trWin !== undefined ? `.fsp-tabs [data-fsp-trwin="${trWin}"]` : '');
              if (focusSel) {
                try { qs(focusSel)?.focus?.({ preventScroll: true }); } catch { }
              }
            }
          }
          return;
        }
        const kpiCell = e.target?.closest?.('.fsp-k > div[data-fsp-kp]');
        if (kpiCell) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (kpiCell.dataset.fspF) {
              applyAction(kpiCell.dataset.fspF, { fromDrawer: false, shift: e.shiftKey });
              try { qs(`.fsp-k > div[data-fsp-kp="${kpiCell.dataset.fspKp}"]`)?.focus?.({ preventScroll: true }); } catch { }
            }
            return;
          }
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            const kGrid = kpiCell.parentElement;
            const cells = kGrid ? Array.from(kGrid.querySelectorAll('div[data-fsp-kp]')) : [];
            const idx = cells.indexOf(kpiCell);
            if (idx >= 0 && cells.length > 1) {
              e.preventDefault();
              const nextIdx = e.key === 'Home'
                ? 0
                : (e.key === 'End'
                  ? cells.length - 1
                  : (idx + (e.key === 'ArrowRight' ? 1 : -1) + cells.length) % cells.length);
              cells[nextIdx]?.focus?.({ preventScroll: true });
            }
            return;
          }
        }
        const techExpEl = e.target?.closest?.('.fsp-lk[data-fsp-techexp]');
        if (techExpEl && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          e.stopPropagation();
          techExpEl.click();
          try { qs('.fsp-lk[data-fsp-techexp]')?.focus?.({ preventScroll: true }); } catch { }
          return;
        }
        const roleBtnScope = e.target?.closest?.('[role="button"][data-fsp-f]');
        if (roleBtnScope && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          e.stopPropagation();
          applyAction(roleBtnScope.dataset.fspF, { fromDrawer: Boolean(roleBtnScope.closest?.('#fsp-drawer')), shift: e.shiftKey });
          return;
        }
        const sumbBtn = e.target?.closest?.('.fsp-sumb[data-fsp-open]');
        if (sumbBtn && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
          const allSumb = Array.from(root.querySelectorAll('.fsp-sumb[data-fsp-open]'));
          const sIdx = allSumb.indexOf(sumbBtn);
          if (sIdx >= 0 && allSumb.length > 1) {
            e.preventDefault();
            const nextIdx = e.key === 'Home'
              ? 0
              : (e.key === 'End'
                ? allSumb.length - 1
                : (sIdx + (e.key === 'ArrowDown' ? 1 : -1) + allSumb.length) % allSumb.length);
            allSumb[nextIdx]?.focus?.({ preventScroll: true });
          }
          return;
        }
        const crumbEl = e.target?.closest?.('.fsp-dc[data-fsp-fb]');
        if (crumbEl && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          e.stopPropagation();
          crumbEl.click();
          return;
        }
        const fsBtn = e.target?.closest?.('#fsp-fsbar button');
        if (fsBtn && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
          const fsBar = qs('#fsp-fsbar');
          const btns = fsBar ? Array.from(fsBar.querySelectorAll('button:not([disabled])')) : [];
          const curIdx = btns.indexOf(fsBtn);
          if (curIdx >= 0 && btns.length > 1) {
            e.preventDefault();
            const nextIdx = e.key === 'Home'
              ? 0
              : (e.key === 'End'
                ? btns.length - 1
                : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length);
            try { btns[nextIdx]?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); } catch { }
            btns[nextIdx]?.focus?.({ preventScroll: true });
          }
        }
      });
      if (pbar) {
        addL(pbar, 'click', (e) => {
          if (root.contains(pbar)) return;
          handleFspClick(e);
        });
        addL(pbar, 'keydown', (e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === 'Delete' || e.key === 'Backspace') {
            const pbtn = e.target?.closest?.('.fsp-pbtn[data-fsp-preset]');
            const delSpan = pbtn?.querySelector?.('[data-fsp-delpreset]');
            if (delSpan) {
              e.preventDefault();
              e.stopPropagation();
              delSpan.click();
              try { qs('#fsp-pbar .fsp-pbtn.fsp-on')?.focus?.({ preventScroll: true }); } catch { }
            }
            return;
          }
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          const btns = Array.from(pbar.querySelectorAll('button:not([disabled])'));
          const curIdx = btns.indexOf(e.target?.closest?.('button'));
          if (curIdx < 0 || btns.length < 2) return;
          e.preventDefault();
          const nextIdx = e.key === 'Home'
            ? 0
            : (e.key === 'End'
              ? btns.length - 1
              : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length);
          btns[nextIdx]?.focus?.({ preventScroll: true });
        });
      }
      if (sr) {
        addL(sr, 'click', (e) => {
          const target = e.target;
          const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
          if (!target || path.includes(root) || (pbar && path.includes(pbar)) || root.contains(target) || (pbar && pbar.contains(target))) return;
          if (st.custOpen && !target.closest?.('#fsp-custpop') && !target.closest?.('.fsp-cbtn')) {
            st.custOpen = false;
            renderPresetBar();
            renderCustPopover();
          }
          const qpop = qs('#fsp-qpop');
          if (qpop?.classList?.contains('fsp-on') && !target.closest?.('#fsp-qbox') && !target.closest?.('#fsp-qpop')) {
            qpop.classList.remove('fsp-on');
          }
        });
      }

      // 配置面板内拖拽排序（手柄即时拖拽或行长按 150ms 拖拽）
      const custPopEl = qs('#fsp-custpop');
      if (custPopEl) {
        addL(custPopEl, 'pointerdown', (e) => {
          if (e.button) return;
          const handle = e.target.closest?.('[data-fsp-cdrag]');
          const row = e.target.closest?.('.fsp-crow[data-fsp-cidx]');
          if (!row) return;
          if (!handle && e.target.closest?.('button, input, [data-fsp-cspan]')) return;
          const fromIdx = Number(row.dataset.fspCidx);
          const cid = row.dataset.fspCid;
          if (!Number.isFinite(fromIdx) || !cid) return;
          if (handle) e.preventDefault();
          const activateCustDrag = () => {
            if (!st.custDrag || st.custDrag.cid !== cid || st.custDrag.active) return;
            st.custDrag.active = true;
            row.classList.add('fsp-crow-dragging');
            custPopEl.classList.add('fsp-cust-dragging');
          };
          const lpTimer = handle ? null : setTimeout(activateCustDrag, 150);
          st.custDrag = {
            cid,
            fromIdx,
            overIdx: fromIdx,
            y0: e.clientY,
            rowEl: row,
            active: false,
            immediate: Boolean(handle),
            longPressTimer: lpTimer
          };
        });
      }

      // 双击标题切换全屏
      addL(grid, 'dblclick', (e) => {
        const hd = e.target.closest?.('.fsp-h[data-fsp-hid]');
        if (hd && !e.target.closest?.('button') && !e.target.closest?.('.fsp-lk')) {
          setFullscreen(hd.dataset.fspHid);
        }
      });

      // 边缘磁吸拉伸与卡片头/总览条/折叠摘要条长按或拖动排序
      addL(grid, 'pointerdown', (e) => {
        const rz = e.target.closest?.('[data-fsp-rz]');
        if (rz && !e.button && !rz.classList.contains('fsp-off')) {
          e.preventDefault();
          e.stopPropagation();
          let [id, dir] = rz.dataset.fspRz.split(':');
          let box = st.lastBoxes[id];
          if (!box) return;
          if (dir === 'l') {
            if (box.mode === 'grid24' && box.rowItems && box.colIdx > 0) {
              id = box.rowItems[box.colIdx - 1].cfg.id;
              dir = 'r';
              box = st.lastBoxes[id];
            } else if (box.mode === 'pan' && box.col > 0) {
              const leftId = Object.keys(st.lastBoxes).find((k) => st.lastBoxes[k].mode === 'pan' && st.lastBoxes[k].col === box.col - 1 && k !== 'overview-kpi');
              if (leftId) { id = leftId; dir = 'r'; box = st.lastBoxes[id]; }
            }
          }
          const cardEl = st.cardEls[id];
          if (!cardEl || !box) return;
          const cr = cardEl.getBoundingClientRect();
          const gr = grid.getBoundingClientRect();
          const pr = getPanelEl()?.getBoundingClientRect?.() || gr;
          const wsInit = box.mode === 'pan' && st.lastPanWs.length ? [...st.lastPanWs] : null;
          const otherR = [];
          const otherB = [];
          for (const oid of Object.keys(st.lastBoxes)) {
            if (oid === id || !st.cardEls[oid] || st.cardEls[oid].style.display === 'none') continue;
            const rr = st.cardEls[oid].getBoundingClientRect();
            otherR.push(rr.right);
            otherB.push(rr.bottom);
          }
          cardEl.classList.add('fsp-resizing');
          root.classList.add('fsp-no-card-anim');
          try { rz.setPointerCapture?.(e.pointerId); } catch { }
          st.mrz = { id, dir, startX: e.clientX, startY: e.clientY, cr, gr, pr, box, wsInit, otherR, otherB, cardEl };
          return;
        }
        const dragEl = e.target.closest?.('[data-fsp-drag]');
        if (dragEl && !e.button && !st.fsId) {
          // 排除按钮、链接、缩放柄与标签切换（保留折叠摘要条本身作为拖拽源）
          const hitInteractive = e.target.closest?.('button:not(.fsp-sumb), .fsp-lk, [data-fsp-f], [data-fsp-tab], [data-fsp-fs]');
          if (hitInteractive) return;
          const dragId = dragEl.dataset.fspDrag;
          const activateGridDrag = (cx, cy) => {
            if (!st.mdrag || st.mdrag.id !== dragId || st.mdrag.active) return;
            st.mdrag.active = true;
            st.cardEls[dragId]?.classList?.add('fsp-dragging');
            root.classList.add('fsp-no-card-anim');
            const ghost = ensureDragGhost(cardTitle(dragId));
            if (ghost) {
              const rr = root.getBoundingClientRect?.() || { left: 0, top: 0 };
              ghost.style.left = `${Math.round(cx - rr.left + 12)}px`;
              ghost.style.top = `${Math.round(cy - rr.top - 14)}px`;
            }
          };
          const lpTimer = setTimeout(() => {
            if (st.mdrag && st.mdrag.id === dragId) activateGridDrag(st.mdrag.lastX, st.mdrag.lastY);
          }, 160);
          st.mdrag = { id: dragId, x0: e.clientX, y0: e.clientY, lastX: e.clientX, lastY: e.clientY, active: false, overId: null, longPressTimer: lpTimer };
        }
      });

      const onWinPointerMove = (e) => {
        if (st.mrz) {
          const { id, dir, startX, startY, cr, gr, pr, box, wsInit, otherR, otherB } = st.mrz;
          const wasModifiedBeforeRz = Boolean(st.modified);
          let magX = null;
          let magY = null;
          const snapped = [];
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;

          if (dir === 'r' || dir === 'br') {
            if (box.mode === 'pan' && wsInit && wsInit.length > 1 && box.col < wsInit.length - 1) {
              const ci = box.col;
              const pairW = wsInit[ci] + wsInit[ci + 1];
              let wantW = clampNum(wsInit[ci] + dx, 240, pairW - 240);
              for (const ratio of [0.333, 0.4, 0.5, 0.583, 0.667]) {
                const cand = pairW * ratio;
                if (Math.abs(wantW - cand) <= FSP_SNAP_PX) {
                  wantW = cand;
                  magX = cr.left + wantW;
                  snapped.push(`${Math.round(ratio * 100)}%`);
                  break;
                }
              }
              const newWs = [...wsInit];
              newWs[ci] = wantW;
              newWs[ci + 1] = pairW - wantW;
              const tot = newWs.reduce((a, b) => a + b, 0);
              st.panColShares[st.curTier] = newWs.map((v) => (v / tot) * wsInit.length);
              st.modified = true;
            } else if (box.mode === 'grid24') {
              let rawRight = clampNum(cr.right + dx, cr.left + 180, gr.right);
              for (const sp of FSP_SNAP_STOPS_24) {
                if (box.colStart + sp > 24) continue;
                const stopX = gr.left + ((box.colStart + sp) / 24) * gr.width;
                if (Math.abs(rawRight - stopX) <= FSP_SNAP_PX) {
                  rawRight = stopX;
                  magX = stopX;
                  snapped.push(`${Math.round((sp / 24) * 100)}%`);
                  break;
                }
              }
              if (magX == null) {
                for (const ox of otherR) {
                  if (Math.abs(rawRight - ox) <= FSP_SNAP_PX) { rawRight = ox; magX = ox; break; }
                }
              }
              const newSpan = clampNum(Math.round(((rawRight - gr.left) / Math.max(1, gr.width)) * 24) - box.colStart, 6, 24 - box.colStart);
              const cfg = st.cardsCfg.find((c) => c.id === id);
              if (cfg && cfg.span24 !== newSpan) {
                if (box.rowItems && box.colIdx < box.rowItems.length - 1) {
                  const rightCfg = box.rowItems[box.colIdx + 1].cfg;
                  const pairSum = box.sp24 + box.rowItems[box.colIdx + 1].sp;
                  if (newSpan <= pairSum - 6) { cfg.span24 = newSpan; rightCfg.span24 = pairSum - newSpan; }
                  else cfg.span24 = 24 - box.colStart;
                } else if (box.sp24 === 24 && newSpan <= 18) {
                  cfg.span24 = newSpan;
                  const visList = st.cardsCfg.filter((c) => c.vis);
                  const myVi = visList.indexOf(cfg);
                  const nxt = visList[myVi + 1] || visList[myVi - 1];
                  if (nxt) nxt.span24 = 24 - newSpan;
                } else {
                  cfg.span24 = newSpan;
                }
                st.modified = true;
              }
            }
          }

          if (dir === 'b' || dir === 'br') {
            const minH = id === 'tech-drawer'
              ? 36
              : (id === 'overview-kpi' ? computeOverviewRequiredMinH(Math.round(cr.width || gr.width || 600)) : 150);
            let wantH = clampNum(Math.round(cr.height + dy), minH, 1100);
            const wantBot = cr.top + wantH;
            const vpBot = pr.bottom - 12;
            if (Math.abs(wantBot - vpBot) <= 16) {
              wantH = Math.max(minH, Math.round(vpBot - cr.top));
              magY = vpBot;
              snapped.push(tr('fsp.snap.bottom'));
            } else {
              for (const ob of otherB) {
                if (Math.abs(wantBot - ob) <= FSP_SNAP_PX) { wantH = Math.max(minH, Math.round(ob - cr.top)); magY = ob; break; }
              }
            }
            if (box.mode === 'pan') {
              st.panCardH[id] = wantH;
              st.modified = true;
            } else {
              const cfg = st.cardsCfg.find((c) => c.id === id);
              if (cfg) {
                if (box.rowItems) box.rowItems.forEach((it) => { it.cfg.customH = wantH; });
                else cfg.customH = wantH;
                st.modified = true;
              }
            }
          }

          layout(false);
          if (!wasModifiedBeforeRz && st.modified) renderPresetBar();
          const boxAfter = st.lastBoxes[id];
          const nbW = boxAfter ? boxAfter.w : (st.cardEls[id]?.getBoundingClientRect?.().width || cr.width);
          const nbH = boxAfter ? boxAfter.h : (st.cardEls[id]?.getBoundingClientRect?.().height || cr.height);
          const cTier = computeCardTier(id, nbW, nbH, 'both');
          showMagGuides(
            magX,
            magY,
            `${cardTitle(id)} · ${Math.round(nbW)}×${Math.round(nbH)}px · [${tierLabel(cTier)}]${snapped.length ? ` · 🧲 ${snapped.join('+')}` : ''}`,
            e.clientX,
            e.clientY
          );
          return;
        }

        if (st.custDrag) {
          const cd = st.custDrag;
          const dy = e.clientY - cd.y0;
          if (!cd.active && Math.abs(dy) >= (cd.immediate ? 4 : 8)) {
            if (cd.longPressTimer) { clearTimeout(cd.longPressTimer); cd.longPressTimer = null; }
            cd.active = true;
            cd.rowEl?.classList?.add('fsp-crow-dragging');
            qs('#fsp-custpop')?.classList?.add('fsp-cust-dragging');
          }
          if (!cd.active) return;
          if (cd.rowEl?.style) {
            cd.rowEl.style.transform = `translateY(${Math.round(dy)}px)`;
          }
          const rows = Array.from(qs('#fsp-custpop')?.querySelectorAll?.('.fsp-crow[data-fsp-cidx]') || []);
          let targetIdx = cd.fromIdx;
          for (const rEl of rows) {
            rEl.classList.remove('fsp-crow-drop-before', 'fsp-crow-drop-after');
            const rIdx = Number(rEl.dataset.fspCidx);
            const rr = rEl.getBoundingClientRect?.();
            if (!rr || rr.height <= 0) continue;
            const midY = rr.top + rr.height / 2;
            if (e.clientY >= rr.top - 6 && e.clientY <= rr.bottom + 6) {
              targetIdx = rIdx;
              if (rIdx !== cd.fromIdx) {
                rEl.classList.add(e.clientY < midY ? 'fsp-crow-drop-before' : 'fsp-crow-drop-after');
              }
            }
          }
          if (rows.length) {
            const firstR = rows[0].getBoundingClientRect?.();
            const lastR = rows[rows.length - 1].getBoundingClientRect?.();
            if (firstR && e.clientY < firstR.top) {
              targetIdx = 0;
              if (cd.fromIdx !== 0) rows[0].classList.add('fsp-crow-drop-before');
            } else if (lastR && e.clientY > lastR.bottom) {
              targetIdx = rows.length - 1;
              if (cd.fromIdx !== rows.length - 1) rows[rows.length - 1].classList.add('fsp-crow-drop-after');
            }
          }
          cd.overIdx = targetIdx;
          return;
        }

        if (st.mdrag) {
          st.mdrag.lastX = e.clientX;
          st.mdrag.lastY = e.clientY;
          if (!st.mdrag.active && Math.hypot(e.clientX - st.mdrag.x0, e.clientY - st.mdrag.y0) > 10) {
            if (st.mdrag.longPressTimer) { clearTimeout(st.mdrag.longPressTimer); st.mdrag.longPressTimer = null; }
            st.mdrag.active = true;
            st.cardEls[st.mdrag.id]?.classList?.add('fsp-dragging');
            root.classList.add('fsp-no-card-anim');
          }
          if (!st.mdrag.active) return;
          const ghost = ensureDragGhost(cardTitle(st.mdrag.id));
          if (ghost) {
            const rr = root.getBoundingClientRect?.() || { left: 0, top: 0 };
            ghost.style.left = `${Math.round(e.clientX - rr.left + 12)}px`;
            ghost.style.top = `${Math.round(e.clientY - rr.top - 14)}px`;
          }
          const hitEl = sr?.elementFromPoint?.(e.clientX, e.clientY)?.closest?.('.fsp-card');
          const overId = hitEl && hitEl.dataset.fspId !== st.mdrag.id ? hitEl.dataset.fspId : null;
          if (overId !== st.mdrag.overId) {
            if (st.mdrag.overId) st.cardEls[st.mdrag.overId]?.classList?.remove('fsp-dropover');
            st.mdrag.overId = overId;
            if (overId) st.cardEls[overId]?.classList?.add('fsp-dropover');
          }
        }
      };

      const onWinPointerUp = () => {
        if (st.mrz) {
          st.mrz.cardEl.classList.remove('fsp-resizing');
          root.classList.remove('fsp-no-card-anim');
          st.mrz = null;
          showMagGuides(null, null, null, 0, 0);
          renderCustPopover();
          persistLayout(true);
          flushPendingUpdateIfIdle();
        }
        if (st.custDrag) {
          const cd = st.custDrag;
          if (cd.longPressTimer) clearTimeout(cd.longPressTimer);
          st.custDrag = null;
          if (cd.rowEl) {
            cd.rowEl.classList.remove('fsp-crow-dragging');
            cd.rowEl.style.transform = '';
          }
          const pop = qs('#fsp-custpop');
          pop?.classList?.remove('fsp-cust-dragging');
          pop?.querySelectorAll?.('.fsp-crow-drop-before, .fsp-crow-drop-after')?.forEach?.((el) => {
            el.classList.remove('fsp-crow-drop-before', 'fsp-crow-drop-after');
          });
          if (cd.active && cd.overIdx !== cd.fromIdx) {
            st.mdragSkipAt = performance.now();
            reorderCardByIndex(cd.fromIdx, cd.overIdx);
          }
          flushPendingUpdateIfIdle();
        }
        if (st.mdrag) {
          const { id, active, overId, longPressTimer } = st.mdrag;
          if (longPressTimer) clearTimeout(longPressTimer);
          st.mdrag = null;
          hideDragGhost();
          root.classList.remove('fsp-no-card-anim');
          st.cardEls[id]?.classList?.remove('fsp-dragging');
          if (overId) st.cardEls[overId]?.classList?.remove('fsp-dropover');
          if (active) {
            st.mdragSkipAt = performance.now();
          }
          if (active && overId) {
            ensureGrid24FromVisual();
            st.modified = true;
            const i1 = st.cardsCfg.findIndex((c) => c.id === id);
            const i2 = st.cardsCfg.findIndex((c) => c.id === overId);
            if (i1 >= 0 && i2 >= 0) {
              const sp1 = st.cardsCfg[i1].span24;
              st.cardsCfg[i1].span24 = st.cardsCfg[i2].span24;
              st.cardsCfg[i2].span24 = sp1;
              const tmp = st.cardsCfg[i1];
              st.cardsCfg[i1] = st.cardsCfg[i2];
              st.cardsCfg[i2] = tmp;
              renderPresetBar(); renderCustPopover(); layout(false); persistLayout(true);
            }
          }
          flushPendingUpdateIfIdle();
        }
      };

      // 画布区间拖选（7px 灵敏防误触阈值，点击与划定范围无冲突分流）
      addL(grid, 'mousedown', (e) => {
        if (e.button || e.target.closest?.('[data-fsp-rz]') || e.target.closest?.('[data-fsp-drag]')) return;
        let cv = e.target.closest?.('canvas[data-fsp-v]');
        if (!cv) {
          const kp = e.target.closest?.('.fsp-k div[data-fsp-kp][data-fsp-brush="1"]');
          if (kp) {
            const kr = kp.getBoundingClientRect();
            if (e.clientY - kr.top >= kr.height * 0.45) cv = kp.querySelector('canvas.fsp-kbg');
          }
        }
        if (!cv || !cv._brush) return;
        const b = cv.getBoundingClientRect();
        const localX = clampNum(e.clientX - b.left, 0, b.width);
        const localY = clampNum(e.clientY - b.top, 0, b.height);
        // spdist 左侧直方图区仅做点击单选，右侧速度曲线区支持按住横拉框选
        if (cv._brush.kind === 'spdist' && localX < (cv._brush.x0 - 4)) return;
        st.brush = {
          on: true,
          cv,
          x0: localX,
          y0: localY,
          x1: localX,
          y1: localY,
          moved: false,
          lbl: '',
          shift: e.shiftKey,
          skipAt: st.brush.skipAt
        };
        root.classList.add('fsp-brushing');
        hideFloatTip();
        syncCanvasCursor(cv);
      });

      const onWinMouseMove = (e) => {
        if (st.brush.on) {
          if (!st.brush.cv?.isConnected) {
            st.brush.on = false;
            root.classList.remove('fsp-brushing');
            return;
          }
          const b = st.brush.cv.getBoundingClientRect();
          st.brush.x1 = clampNum(e.clientX - b.left, 0, b.width);
          st.brush.y1 = clampNum(e.clientY - b.top, 0, b.height);
          const g = st.brush.cv._brush;
          const dist = (g && (g.kind === 'fmat' || g.kind === 'mem' || g.kind === 'wfallRows'))
            ? Math.hypot(st.brush.x1 - st.brush.x0, st.brush.y1 - st.brush.y0)
            : Math.abs(st.brush.x1 - st.brush.x0);
          if (dist >= 7) {
            st.brush.moved = true;
            try { window.getSelection?.()?.removeAllRanges?.(); } catch { }
          }
          if (st.brush.moved) {
            st.brush.lbl = computeBrushPreview();
            scheduleSingleCanvasDraw(st.brush.cv, b);
          }
          return;
        }
        if (e.buttons || getPanelEl()?.getAttribute?.('data-pane-resizing') === 'true') return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
        const cv = path.find((n) => n && n.tagName === 'CANVAS' && n.dataset?.fspV);
        if (!cv) {
          if (st.hover.cv) {
            const prevCv = st.hover.cv;
            st.hover = { cv: null, x: 0, y: 0 };
            hideFloatTip();
            scheduleSingleCanvasDraw(prevCv);
          }
          return;
        }
        const prevCv = st.hover.cv;
        const b = cv.getBoundingClientRect();
        const nextX = e.clientX - b.left;
        const nextY = e.clientY - b.top;
        if (prevCv === cv && Math.abs(st.hover.x - nextX) < 0.5 && Math.abs(st.hover.y - nextY) < 0.5) {
          return;
        }
        st.hover = { cv, x: nextX, y: nextY };
        if (prevCv && prevCv !== cv) scheduleSingleCanvasDraw(prevCv);
        scheduleSingleCanvasDraw(cv, b);
      };

      const onWinMouseUp = () => {
        if (!st.brush.on) return;
        const { moved, cv, x0, y0, x1, y1, shift } = st.brush;
        st.brush.on = false;
        root.classList.remove('fsp-brushing');
        if (!moved || !cv?.isConnected) {
          st.brush.skipAt = 0;
          if (cv?.isConnected) drawSingleCanvas(cv);
          flushPendingUpdateIfIdle();
          return;
        }
        st.brush.skipAt = performance.now();
        const g = cv._brush;
        if (!g) {
          drawSingleCanvas(cv);
          flushPendingUpdateIfIdle();
          return;
        }
        const a = Math.min(x0, x1);
        const b = Math.max(x0, x1);
        const nowSnap = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        st.brushSnap = {
          cvKey: cv.dataset?.fspV || '',
          fromX1: a,
          fromX2: b,
          fromY1: Math.min(y0, y1),
          fromY2: Math.max(y0, y1),
          t0: nowSnap
        };
        const ld = getLedger();
        if (g.kind === 'req' && ld.asc.length) {
          const k1 = Math.max(0, Math.floor((a - g.x0) / g.st));
          const k2 = Math.floor((b - g.x0) / g.st);
          const r1 = ld.asc[Math.min(ld.asc.length - 1, k1 * g.per)];
          const r2 = ld.asc[Math.min(ld.asc.length - 1, (k2 + 1) * g.per - 1)];
          if (r1 && r2 && r2.n >= r1.n) applyAction(`range:${r1.n}-${r2.n}`, { shift });
        } else if (g.kind === 'time') {
          const t1 = g.t0 + clampNum((a - g.x0) / Math.max(1, g.pw)) * (g.t1 - g.t0);
          const t2 = g.t0 + clampNum((b - g.x0) / Math.max(1, g.pw)) * (g.t1 - g.t0);
          const isIpcLat = cv.dataset?.fspV === 'ipclat';
          if (t2 - t1 >= (isIpcLat ? 0.5 : 1.0)) {
            applyAction(`trange:${t1.toFixed(1)},${t2.toFixed(1)}`, { shift, openDrawer: isIpcLat });
          } else {
            drawSingleCanvas(cv);
          }
        } else if (g.kind === 'mem') {
          const { k1, k2 } = computeMemBrushRange(g);
          st.selectedMemCell = null;
          if (k2 > k1) applyAction(`mrange:${k1}-${k2}`, { shift });
        } else if (g.kind === 'step') {
          const s1 = Math.max(1, Math.round((a / Math.max(1, g.w)) * g.mx));
          const s2 = Math.min(g.maxStep || g.mx, Math.round((b / Math.max(1, g.w)) * g.mx));
          if (s2 >= s1) applyAction(`srange:${s1}-${s2}`, { shift });
        } else if (g.kind === 'ticks' && Array.isArray(g.cmds) && g.cmds.length) {
          const i1 = clampNum(Math.floor((g.w - b) / Math.max(1, g.sp)), 0, g.cmds.length - 1);
          const i2 = clampNum(Math.floor((g.w - a) / Math.max(1, g.sp)), 0, g.cmds.length - 1);
          const ss = [];
          for (let i = Math.min(i1, i2); i <= Math.max(i1, i2); i++) {
            const sn = g.cmds[i]?.stepIndex;
            if (sn != null) ss.push(sn);
          }
          if (ss.length) applyAction(`srange:${fspArrMin(ss)}-${fspArrMax(ss)}`, { shift });
        } else if (g.kind === 'fmat') {
          const sel = computeFmatBrushSelection(g);
          if (sel.files.length === 1) {
            st.selectedFmatCells = sel.cellKeys.size ? sel.cellKeys : null;
            applyAction(`file:${sel.files[0]}`, { shift });
          } else if (sel.files.length >= 2) {
            st.selectedFmatCells = sel.cellKeys.size ? sel.cellKeys : null;
            applyAction(`fset:${sel.files.join(',')}`, { shift });
          } else {
            drawSingleCanvas(cv);
          }
        } else if (g.kind === 'wfallRows') {
          const rng = computeWfallBrushRange(g);
          if (rng && rng.r2 >= rng.r1) applyAction(`range:${rng.r1}-${rng.r2}`, { shift });
          else drawSingleCanvas(cv);
        } else if (g.kind === 'spdist') {
          const rng = computeSpdistBrushRange(g);
          if (rng && rng.r2 >= rng.r1) applyAction(`range:${rng.r1}-${rng.r2}`, { shift });
          else drawSingleCanvas(cv);
        } else {
          drawSingleCanvas(cv);
        }
        flushPendingUpdateIfIdle();
      };

      // 搜索框交互（含中文 IME 拼字保护，避免选词 Enter 误触发提交或每击键重建搜索索引）
      const qInp = qs('#fsp-q');
      const qClear = qs('#fsp-qclear');
      if (qInp) {
        let qComposing = false;
        addL(qInp, 'compositionstart', () => { qComposing = true; });
        addL(qInp, 'compositionend', () => {
          qComposing = false;
          st.qStr = qInp.value;
          st.qAct = 0;
          renderSearchPop(true);
        });
        addL(qInp, 'input', (e) => {
          if (qComposing || e?.isComposing) return;
          st.qStr = qInp.value;
          st.qAct = 0;
          renderSearchPop(true);
        });
        addL(qInp, 'focus', () => renderSearchPop(true));
        addL(qInp, 'keydown', (e) => {
          if (qComposing || e?.isComposing || e?.keyCode === 229) return;
          const pop = qs('#fsp-qpop');
          if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            e.stopPropagation();
            const cIdx = Math.max(0, QCAT_KEYS.indexOf(st.qCat));
            const nextIdx = (cIdx + (e.key === 'ArrowRight' ? 1 : -1) + QCAT_KEYS.length) % QCAT_KEYS.length;
            st.qCat = QCAT_KEYS[nextIdx];
            st.qAct = 0;
            renderSearchPop(true);
            return;
          }
          if (e.key === 'Tab') {
            closeSearchPop();
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!pop?.classList?.contains('fsp-on')) {
              renderSearchPop(true);
              return;
            }
            const items = Array.from(pop?.querySelectorAll?.('.fsp-qi') || []);
            if (items.length) {
              st.qAct = e.key === 'ArrowDown'
                ? (st.qAct + 1) % items.length
                : (st.qAct - 1 + items.length) % items.length;
              renderSearchPop(true);
            }
            return;
          }
          const items = Array.from(pop?.querySelectorAll?.('.fsp-qi') || []);
          if (e.key === 'Enter') {
            e.preventDefault();
            const act = items[st.qAct];
            if (act) {
              const f = act.dataset.fspQi;
              st.qStr = ''; qInp.value = ''; closeSearchPop();
              applyAction(f, { openDrawer: true, fromSearch: true });
            } else if (st.qStr.trim()) {
              const v = st.qStr.trim();
              st.qStr = ''; qInp.value = ''; closeSearchPop();
              applyAction(`q:${v}`, { openDrawer: true, fromSearch: true });
            }
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            if (st.qStr) { st.qStr = ''; qInp.value = ''; renderSearchPop(true); }
            else { closeSearchPop(); qInp.blur(); }
          }
        });
      }
      if (qClear) {
        addL(qClear, 'click', () => {
          st.qStr = '';
          if (qInp) { qInp.value = ''; qInp.focus(); }
          renderSearchPop(true);
        });
      }

      const consumedEscEvents = typeof WeakSet === 'function' ? new WeakSet() : null;

      const cancelActivePointerGestures = () => {
        let canceled = false;
        if (st.mrz) {
          st.mrz.cardEl?.classList?.remove('fsp-resizing');
          root.classList.remove('fsp-no-card-anim');
          st.mrz = null;
          showMagGuides(null, null, null, 0, 0);
          canceled = true;
        }
        if (st.custDrag) {
          const cd = st.custDrag;
          if (cd.longPressTimer) clearTimeout(cd.longPressTimer);
          st.custDrag = null;
          if (cd.rowEl) {
            cd.rowEl.classList.remove('fsp-crow-dragging');
            cd.rowEl.style.transform = '';
          }
          const pop = qs('#fsp-custpop');
          pop?.classList?.remove('fsp-cust-dragging');
          pop?.querySelectorAll?.('.fsp-crow-drop-before, .fsp-crow-drop-after')?.forEach?.((el) => {
            el.classList.remove('fsp-crow-drop-before', 'fsp-crow-drop-after');
          });
          canceled = true;
        }
        if (st.mdrag) {
          const { id, overId, longPressTimer } = st.mdrag;
          if (longPressTimer) clearTimeout(longPressTimer);
          st.mdrag = null;
          hideDragGhost();
          root.classList.remove('fsp-no-card-anim');
          st.cardEls[id]?.classList?.remove('fsp-dragging');
          if (overId) st.cardEls[overId]?.classList?.remove('fsp-dropover');
          canceled = true;
        }
        if (st.brush.on) {
          const bcv = st.brush.cv;
          st.brush.on = false;
          st.brush.moved = false;
          st.brush.lbl = '';
          root.classList.remove('fsp-brushing');
          if (bcv?.isConnected) drawSingleCanvas(bcv);
          canceled = true;
        }
        if (canceled) flushPendingUpdateIfIdle();
        return canceled;
      };

      function consumeEscape(ev) {
        if (ev && consumedEscEvents && consumedEscEvents.has(ev)) return true;
        const panelEl = getPanelEl();
        const paneEl = qs('#pane-ctx-session');
        if (!panelEl || panelEl.hidden || !paneEl || paneEl.hidden) return false;
        const markConsumed = () => {
          if (ev && consumedEscEvents) consumedEscEvents.add(ev);
          return true;
        };
        if (cancelActivePointerGestures()) {
          return markConsumed();
        }
        const pop = qs('#fsp-qpop');
        if (pop?.classList?.contains('fsp-on')) {
          closeSearchPop();
          return markConsumed();
        }
        const activeEl = getShadowRoot()?.activeElement || document?.activeElement;
        if (qInp && activeEl === qInp && (String(qInp.value || '').length > 0 || String(st.qStr || '').length > 0)) {
          st.qStr = '';
          qInp.value = '';
          renderSearchPop(false);
          qInp.blur?.();
          return markConsumed();
        }
        if (st.custOpen) {
          st.custOpen = false;
          renderPresetBar();
          renderCustPopover();
          try { qs('#fsp-pbar .fsp-cbtn')?.focus?.({ preventScroll: true }); } catch { }
          return markConsumed();
        }
        if (st.guideOpen && !st.guideHidden) {
          st.guideOpen = false;
          st.guideHidden = true;
          renderGuideBar();
          renderPresetBar();
          layout(false);
          persistLayout(true);
          try { qs('#fsp-pbar [data-fsp-act="toggleguide"]')?.focus?.({ preventScroll: true }); } catch { }
          return markConsumed();
        }
        if (st.drawerOpen && st.chain.length > 1) { st.chain.pop(); notifyChanged(); return markConsumed(); }
        if (st.drawerOpen && st.chain.length === 1 && st.winScope) { st.chain = []; notifyChanged(); return markConsumed(); }
        if (st.drawerOpen) { st.drawerOpen = false; renderDrawer(); layout(false); renderFilterBar(); return markConsumed(); }
        if (st.fsId) { setFullscreen(null); return markConsumed(); }
        if (st.extras.length) { st.extras.pop(); notifyChanged(); return markConsumed(); }
        if (st.chain.length) { st.chain.pop(); notifyChanged(); return markConsumed(); }
        if (st.winScope) { st.winScope = null; notifyChanged(); return markConsumed(); }
        return false;
      }

      st.consumeEscape = consumeEscape;
      st.cancelActivePointerGestures = cancelActivePointerGestures;

      // 快捷键：/、Ctrl+K、H 重点强调、Esc 逐层回退
      const onKeyDown = (e) => {
        const panelEl = getPanelEl();
        const paneEl = qs('#pane-ctx-session');
        if (!panelEl || panelEl.hidden || !paneEl || paneEl.hidden) return;
        const activeTag = (getShadowRoot()?.activeElement?.tagName || document?.activeElement?.tagName || '').toUpperCase();
        const inInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
        if (e.key === '/' && !inInput) {
          e.preventDefault();
          qInp?.focus?.(); qInp?.select?.();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
          e.preventDefault();
          qInp?.focus?.(); qInp?.select?.();
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && String(e.key || '').toLowerCase() === 'h' && !inInput) {
          e.preventDefault();
          toggleSpotlight();
          return;
        }
        // 全屏单卡模式 Alt+ArrowLeft / Alt+ArrowRight 顺滑切换 12 张卡
        if (e.altKey && !e.ctrlKey && !e.metaKey && !inInput && st.fsId && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          const idx = FULL_PANEL_CARD_META.findIndex((m) => m.id === st.fsId);
          if (idx >= 0) {
            e.preventDefault();
            const delta = e.key === 'ArrowRight' ? 1 : -1;
            const nextMeta = FULL_PANEL_CARD_META[(idx + delta + FULL_PANEL_CARD_META.length) % FULL_PANEL_CARD_META.length];
            if (nextMeta && nextMeta.id !== st.fsId) setFullscreen(nextMeta.id);
            return;
          }
        }
        // 抽屉聚焦 req / step 时，[ / ] 快速切换上一笔/下一笔请求或步进
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !inInput && st.drawerOpen && (e.key === '[' || e.key === ']')) {
          const focus = activeFocusNode();
          const ld = getLedger();
          const dir = e.key === ']' ? 1 : -1;
          if (focus && focus.k === 'req' && Array.isArray(ld?.requests) && ld.requests.length > 1) {
            const asc = [...ld.requests].sort((a, b) => a.n - b.n);
            const pos = asc.findIndex((r) => String(r.n) === String(focus.v));
            const nextPos = pos >= 0 ? Math.max(0, Math.min(asc.length - 1, pos + dir)) : 0;
            const nextReq = asc[nextPos];
            if (nextReq && String(nextReq.n) !== String(focus.v)) {
              e.preventDefault();
              applyAction(`req:${nextReq.n}`, { fromDrawer: true, navSibling: true });
              return;
            }
          } else if (focus && focus.k === 'step' && Array.isArray(ld?.steps) && ld.steps.length > 1) {
            const asc = [...ld.steps].sort((a, b) => a.s - b.s);
            const pos = asc.findIndex((s) => String(s.s) === String(focus.v));
            const nextPos = pos >= 0 ? Math.max(0, Math.min(asc.length - 1, pos + dir)) : 0;
            const nextStep = asc[nextPos];
            if (nextStep && String(nextStep.s) !== String(focus.v)) {
              e.preventDefault();
              applyAction(`step:${nextStep.s}`, { fromDrawer: true, navSibling: true });
              return;
            }
          }
        }
        if (e.key !== 'Escape') return;
        if (e.defaultPrevented || (consumedEscEvents && consumedEscEvents.has(e))) return;
        if (consumeEscape(e)) {
          e.preventDefault?.();
          e.stopPropagation?.();
        }
      };

      const fspRootForLeave = qs('#fsp-root');
      if (fspRootForLeave) {
        addL(fspRootForLeave, 'pointerleave', () => {
          if (st.brush.on || st.mrz || st.mdrag) return;
          if (st.hover.cv || st.activeTipCv) {
            const prevCv = st.hover.cv;
            st.hover.cv = null;
            hideFloatTip();
            if (prevCv && prevCv.isConnected) scheduleSingleCanvasDraw(prevCv);
          }
        });
      }
      const panelScrollEl = getPanelEl();
      if (panelScrollEl) {
        addL(panelScrollEl, 'scroll', () => {
          hideFloatTip();
          if (st.drawerOpen) syncDrawerGeometry();
          scheduleDraw();
        }, { passive: true });
      }
      if (typeof window !== 'undefined') {
        addL(window, 'scroll', () => {
          hideFloatTip();
          if (st.drawerOpen) syncDrawerGeometry();
          scheduleDraw();
        }, { passive: true });
        addL(window, 'pointermove', onWinPointerMove);
        addL(window, 'pointerup', onWinPointerUp);
        addL(window, 'pointercancel', onWinPointerUp);
        addL(window, 'mousemove', onWinMouseMove);
        addL(window, 'mouseup', onWinMouseUp);
        addL(window, 'blur', cancelActivePointerGestures);
        addL(window, 'keydown', onKeyDown);
        if (typeof window.matchMedia === 'function') {
          try {
            const rmMq = window.matchMedia('(prefers-reduced-motion: reduce)');
            st.reducedMotionCached = Boolean(rmMq.matches);
            const onReducedMotionChange = (ev) => {
              st.reducedMotionCached = Boolean(ev && typeof ev.matches === 'boolean' ? ev.matches : rmMq.matches);
              syncMotionLifecycle();
            };
            if (typeof rmMq.addEventListener === 'function') {
              rmMq.addEventListener('change', onReducedMotionChange);
              st.boundCleanups.push(() => {
                st.reducedMotionCached = null;
                try { rmMq.removeEventListener('change', onReducedMotionChange); } catch { }
              });
            } else if (typeof rmMq.addListener === 'function') {
              rmMq.addListener(onReducedMotionChange);
              st.boundCleanups.push(() => {
                st.reducedMotionCached = null;
                try { rmMq.removeListener(onReducedMotionChange); } catch { }
              });
            }
          } catch { }
        }
      }
      if (typeof document !== 'undefined') {
        addL(document, 'visibilitychange', () => syncMotionLifecycle());
      }
      if (typeof MutationObserver === 'function') {
        const panelEl = getPanelEl();
        const hostEl = getHostEl();
        const paneEl = qs('#pane-ctx-session');
        const visObs = new MutationObserver(() => syncMotionLifecycle());
        for (const obsTarget of [panelEl, hostEl, paneEl].filter(Boolean)) {
          try {
            visObs.observe(obsTarget, { attributes: true, attributeFilter: ['hidden', 'style', 'data-display-mode'] });
          } catch { }
        }
        st.visObserver = visObs;
        st.boundCleanups.push(() => {
          try { visObs.disconnect(); } catch { }
          st.visObserver = null;
        });
      }
    }

    function prefersReducedMotionNow() {
      if (typeof st.reducedMotionCached === 'boolean') return st.reducedMotionCached;
      try {
        return Boolean(typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch {
        return false;
      }
    }

    function shouldRunLiveMotion() {
      if (st.disposed || !st.mounted) return false;
      if (prefersReducedMotionNow()) return false;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
      const panelEl = getPanelEl();
      if (!panelEl || panelEl.hidden || panelEl.style?.display === 'none') return false;
      const paneEl = qs('#pane-ctx-session');
      if (paneEl && (paneEl.hidden || paneEl.style?.display === 'none')) return false;
      const hostEl = getHostEl();
      if (hostEl && hostEl.getAttribute?.('data-display-mode') === 'compact') return false;
      return true;
    }

    function updateStopwatchInPlace() {
      const ld = getLedger();
      const hasReqs = Array.isArray(ld.requests) && ld.requests.length > 0;
      let node = st.idleStopwatchEl;
      if (!node || !node.isConnected) {
        node = qs('#fsp-root [data-fsp-lv="idle"]');
        st.idleStopwatchEl = node || null;
      }
      if (!hasReqs || ld.idleSec == null || !Number.isFinite(Number(ld.idleSec))) {
        st.lastStopwatchSec = -1;
        if (node && node.textContent !== '—') node.textContent = '—';
        return;
      }
      const baseIdle = Number(ld.idleSec);
      const elapsedSec = Math.floor(Math.max(0, baseIdle + getWallElapsedSec()));
      if (elapsedSec === st.lastStopwatchSec) return;
      st.lastStopwatchSec = elapsedSec;
      const txt = elapsedSec >= 60 ? `${Math.floor(elapsedSec / 60)}m${String(elapsedSec % 60).padStart(2, '0')}s` : `${elapsedSec}s`;
      if (node && node.textContent !== txt) node.textContent = txt;
    }

    function stopLiveMotionLoop() {
      if (st.motionTimer) {
        clearTimeout(st.motionTimer);
        st.motionTimer = null;
      }
      if (st.motionRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(st.motionRafId);
        st.motionRafId = 0;
      }
      st.motionMode = 'stopped';
    }

    function stepLiveMotionFrame(rafTs) {
      if (st.disposed || !st.mounted) {
        stopLiveMotionLoop();
        return;
      }
      const perfNow = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const now = (typeof rafTs === 'number' && Number.isFinite(rafTs) && Math.abs(rafTs - perfNow) <= 5000) ? rafTs : perfNow;
      const targetStepMs = 32;
      // 跨 60Hz/240Hz/500Hz 与无头软件合成恒定 ~30fps 补偿节拍器（避免 Windows 15.6ms 时钟滴答与 rAF 二次叠加掉帧）
      if (st.lastMotionFrameTs > 0 && now >= st.lastMotionFrameTs && (now - st.lastMotionFrameTs) < 24) {
        if (!st.motionTimer) {
          const waitMs = Math.max(4, Math.round(targetStepMs - (now - st.lastMotionFrameTs)));
          st.motionTimer = setTimeout(() => {
            st.motionTimer = null;
            stepLiveMotionFrame();
          }, waitMs);
        }
        return;
      }
      if (!shouldRunLiveMotion()) {
        stopLiveMotionLoop();
        return;
      }
      const ld = getLedger();
      const isStreamingActive = Boolean(ld.isLiveStreaming || ld.runningCount > 0);
      // 无论是否流式，面板可见时一律稳定 30fps（~33ms 步长），隐藏/后台/减动效时立即停表 0% CPU
      st.motionMode = isStreamingActive ? 'active' : 'live';
      const isResizingNow = Boolean(st.isLiveResizing || getPanelEl()?.getAttribute?.('data-pane-resizing') === 'true');
      if (!isResizingNow) {
        const prevTs = st.lastMotionFrameTs;
        st.lastMotionFrameTs = now;
        if (prevTs > 0 && Number.isFinite(st.animSec)) {
          // 钳制单步增量 <= 0.2s，防止休眠唤醒或后台切回前台时波形相位瞬间跳变
          st.animSec += clampNum((now - prevTs) / 1000, 0, 0.2);
        } else {
          st.animSec = now / 1000;
        }
        st.pulse = (Math.sin(st.animSec * Math.PI * 1.35) + 1) / 2;
        st.motionFrameCount += 1;
        if (st.rafId && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(st.rafId);
          st.rafId = 0;
        }
        drawAllCanvases(false);
        updateStopwatchInPlace();
        // 每满 1.0s 记录一次真实帧绘制微延迟心跳样本，驱动卡片 12 遥测折线持续向左滚动
        if (now - st.lastTelemetrySampleAt >= 1000) {
          st.lastTelemetrySampleAt = now;
          st.liveTelemetrySamples.push({
            tsMs: Date.now(),
            latencyMs: Number(Math.max(0.2, st.lastCanvasDrawDurationMs || 0.8).toFixed(2)),
            seq: st.refreshSeq,
            kind: 'frame'
          });
          if (st.liveTelemetrySamples.length > 120) {
            st.liveTelemetrySamples.splice(0, st.liveTelemetrySamples.length - 120);
          }
        }
      }
      const afterDrawNow = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const spentMs = Math.max(0, afterDrawNow - now);
      const nextDelayMs = Math.max(16, Math.round(31 - spentMs));
      st.motionTimer = setTimeout(() => {
        st.motionTimer = null;
        stepLiveMotionFrame();
      }, nextDelayMs);
    }

    function startLiveMotionLoop() {
      if (!shouldRunLiveMotion()) {
        stopLiveMotionLoop();
        return;
      }
      if (st.motionTimer || st.motionRafId) return;
      stepLiveMotionFrame();
    }

    function syncMotionLifecycle() {
      if (shouldRunLiveMotion()) startLiveMotionLoop();
      else stopLiveMotionLoop();
    }

    function scheduleLightLayout(knownWidth = null, opts = null) {
      if (st.disposed || !st.mounted) return;
      const liveRoot = qs('#fsp-root');
      const panelEl = getPanelEl();
      if (!liveRoot || liveRoot.hidden || (panelEl && panelEl.hidden)) return;
      if (Number.isFinite(Number(knownWidth)) && Number(knownWidth) > 0) {
        st.pendingLightW = Math.round(Number(knownWidth));
        st.pendingLightSource = opts?.source === 'panel' ? 'panel' : 'stage';
      }
      st.isLiveResizing = true;
      liveRoot.classList.add('fsp-no-card-anim');
      if (st.resizeAnimClearTimer) clearTimeout(st.resizeAnimClearTimer);
      st.resizeAnimClearTimer = setTimeout(() => {
        st.resizeAnimClearTimer = null;
        st.isLiveResizing = false;
        st.pendingLightW = null;
        st.lastLightDrawAt = 0;
        if (st.disposed || !st.mounted) return;
        const rNow = qs('#fsp-root');
        const pNow = getPanelEl();
        if (!isPointerInteracting()) rNow?.classList?.remove?.('fsp-no-card-anim');
        if (rNow && !rNow.hidden && (!pNow || !pNow.hidden)) {
          layout(false);
        }
      }, 120);
      const applyFrame = () => {
        st.resizeRafId = 0;
        if (st.disposed || !st.mounted) return;
        const rEl = qs('#fsp-root');
        const pEl = getPanelEl();
        if (!rEl || rEl.hidden || (pEl && pEl.hidden)) return;
        const kw = st.pendingLightW;
        const wSrc = st.pendingLightSource || 'stage';
        st.pendingLightW = null;
        layout(false, false, { lightResize: true, knownWidth: kw, widthSource: wSrc });
        if (st.custOpen) {
          const pop = qs('#fsp-custpop');
          const geo = positionOverlayInRoot(pop,qs('#fsp-pbar .fsp-cbtn'));
          pop?.setAttribute('data-compact',String(geo.width < 430));
        }
        const openQPop = qs('#fsp-qpop');
        if (openQPop && openQPop.classList.contains('fsp-on')) {
          positionOverlayInRoot(openQPop, qs('#fsp-qbox'), { preferredW: 440, minW: 260, align: 'left' });
        }
      };
      if (opts?.immediate === true) {
        if (st.resizeRafId && typeof cancelAnimationFrame === 'function') {
          try { cancelAnimationFrame(st.resizeRafId); } catch { }
          st.resizeRafId = 0;
        }
        applyFrame();
        return;
      }
      if (typeof requestAnimationFrame === 'function') {
        if (st.resizeRafId) return;
        st.resizeRafId = requestAnimationFrame(applyFrame);
      } else {
        applyFrame();
      }
    }

    function setupSelfResizeObserver() {
      if (st.resizeObserver || typeof ResizeObserver === 'undefined') return;
      const root = qs('#fsp-root');
      const stage = qs('#fsp-stage');
      if (!root) return;
      try {
        st.resizeObserver = new ResizeObserver((entries) => {
          if (st.disposed || !st.mounted) return;
          const liveRoot = qs('#fsp-root');
          const panelEl = getPanelEl();
          if (!liveRoot || liveRoot.hidden || (panelEl && panelEl.hidden)) return;
          // 插件分隔线主动拖拽期间由 scheduleDragLightLayoutSync 单通道喂入宽度，跳过 RO 避免双源 ping-pong
          if (panelEl?.getAttribute?.('data-pane-resizing') === 'true') return;
          const liveStage = qs('#fsp-stage') || liveRoot;
          let measuredW = Math.round(liveStage?.clientWidth || 0);
          let measuredH = 0;
          if (Array.isArray(entries)) {
            for (const entry of entries) {
              const eh = Math.round(entry?.contentRect?.height || 0);
              if (eh > measuredH) measuredH = eh;
              if (measuredW <= 0) {
                const ew = Math.round(entry?.borderBoxSize?.[0]?.inlineSize || entry?.contentRect?.width || 0);
                if (ew > measuredW) measuredW = ew;
              }
            }
          }
          if (measuredW <= 0) return;
          const nowTs = Date.now();
          // 乒乓振荡阻尼熔断：若 250ms 内出现 A -> B -> A 往复且 |A - B| <= 18px，锁定 Math.min(A, B) 彻底停止抽搐
          if (st.roOscLock) {
            if (nowTs < st.roOscLock.until && Math.abs(measuredW - st.roOscLock.w) <= 18) {
              return;
            }
            if (nowTs >= st.roOscLock.until || Math.abs(measuredW - st.roOscLock.w) > 24) {
              st.roOscLock = null;
            }
          }
          const wDiff = Math.abs(measuredW - (st.lastObservedStageW || 0));
          const hDiff = measuredH > 0 ? Math.abs(measuredH - (st.lastObservedStageH || 0)) : 0;
          if (measuredH > 0) st.lastObservedStageH = measuredH;
          if (wDiff >= 2) {
            const hist = Array.isArray(st.roWidthHistory) ? st.roWidthHistory : [];
            const recent = hist.filter((it) => (nowTs - it.t) <= 250);
            recent.push({ w: measuredW, t: nowTs });
            if (recent.length > 6) recent.splice(0, recent.length - 6);
            st.roWidthHistory = recent;
            if (recent.length >= 3) {
              const a = recent[recent.length - 3].w;
              const b = recent[recent.length - 2].w;
              const c = recent[recent.length - 1].w;
              if (Math.abs(a - c) <= 2 && Math.abs(a - b) >= 2 && Math.abs(a - b) <= 18) {
                const lockW = Math.min(a, b);
                st.roOscLock = { w: lockW, until: nowTs + 600 };
                st.roWidthHistory = [];
                if (Math.abs((st.lastObservedStageW || 0) - lockW) >= 2) {
                  st.roTriggeredLayoutCount += 1;
                  scheduleLightLayout(lockW, { source: 'stage' });
                }
                return;
              }
            }
            st.roTriggeredLayoutCount += 1;
            scheduleLightLayout(measuredW, { source: 'stage' });
            return;
          }
          if (hDiff >= 2 && (st.fsId || st.drawerOpen)) {
            if (st.drawerOpen) syncDrawerGeometry();
            if (st.fsId) layout(false);
            else scheduleDraw();
          }
        });
        st.resizeObserver.observe(stage || root);
      } catch {
        st.resizeObserver = null;
      }
    }

    function mount() {
      if (st.mounted) return true;
      const root = qs('#fsp-root');
      if (!root) return false;
      st.mounted = true;
      st.trendGrowStartAt = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      st.animSec = st.trendGrowStartAt / 1000;
      bindEvents();
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onHostPaletteChange = () => {
          if (st.disposed || !st.mounted) return;
          refreshI18nAndTheme();
        };
        window.addEventListener('ag-host-theme-palette-change', onHostPaletteChange);
        st.boundCleanups.push(() => {
          try { window.removeEventListener('ag-host-theme-palette-change', onHostPaletteChange); } catch { }
        });
      }
      setupSelfResizeObserver();
      renderPresetBar();
      renderGuideBar();
      renderFsBar();
      renderFilterBar();
      renderDrawer();
      layout(true);
      syncMotionLifecycle();
      return true;
    }

    function hashStr32(str, seed = 0x811c9dc5) {
      let h = seed >>> 0;
      const s = String(str ?? '');
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h >>> 0;
    }

    function computeFastPollInputSig(input) {
      if (!input || typeof input !== 'object' || input.nowMs != null) return '';
      const tl = input.timeline && typeof input.timeline === 'object' ? input.timeline : null;
      const latest = input.latest && typeof input.latest === 'object' ? input.latest : null;
      const scan = input.scan && typeof input.scan === 'object' ? input.scan : null;
      const calls = Array.isArray(input.calls) ? input.calls : null;
      const summarizeCall = (c) => (c && typeof c === 'object')
        ? `${c.callId || c.responseId || ''}:${c.stepIndex ?? ''}:${c.model || c.modelId || ''}:${c.inputTokens ?? c.input_tokens ?? ''}:${c.cacheReadTokens ?? c.cacheTokens ?? ''}:${c.cacheCreationInputTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheCreationTokens ?? ''}:${c.outputTokens ?? c.output_tokens ?? ''}:${c.thinkingTokens ?? ''}:${c.costUSD ?? c.apiCostUsd ?? ''}:${c.status || c.outcomeStatus || ''}:${c.ttftSec ?? ''}:${c.streamingSec ?? ''}:${c.durationSec ?? ''}:${c.startedAtMs ?? ''}:${c.endedAtMs ?? c.timestamp ?? ''}`
        : '';

      const cLen = calls ? calls.length : -1;
      let callsHash = 0x811c9dc5;
      if (calls) {
        for (let i = 0; i < cLen; i++) {
          callsHash = hashStr32(summarizeCall(calls[i]), callsHash ^ 0x9e3779b9);
        }
      }

      const turns = Array.isArray(tl?.turns) ? tl.turns : null;
      let turnsHash = 0x811c9dc5;
      if (turns) {
        for (let i = 0; i < turns.length; i++) {
          const tr = turns[i];
          turnsHash = hashStr32(`${tr?.turnIndex ?? i}:${tr?.stepIndex ?? ''}:${tr?.preview || ''}`, turnsHash ^ 0x9e3779b9);
          const tCalls = Array.isArray(tr?.calls) ? tr.calls : null;
          if (tCalls) {
            for (let j = 0; j < tCalls.length; j++) {
              turnsHash = hashStr32(summarizeCall(tCalls[j]), turnsHash ^ 0x85ebca6b);
            }
          }
        }
      }

      const unlinkedSubCalls = Array.isArray(tl?.unlinkedSubagentCalls) ? tl.unlinkedSubagentCalls : null;
      let subHash = 0x811c9dc5;
      if (unlinkedSubCalls) {
        for (let i = 0; i < unlinkedSubCalls.length; i++) {
          subHash = hashStr32(summarizeCall(unlinkedSubCalls[i]), subHash ^ 0x9e3779b9);
        }
      }
      const subLinks = Array.isArray(tl?.subagentLinks) ? tl.subagentLinks : null;
      if (subLinks) {
        for (let i = 0; i < subLinks.length; i++) {
          const sl = subLinks[i];
          subHash = hashStr32(`${sl?.childId || sl?.conversationId || ''}:${sl?.status || ''}:${sl?.totalTokens ?? ''}`, subHash ^ 0xc2b2ae35);
          const sCalls = Array.isArray(sl?.calls) ? sl.calls : null;
          if (sCalls) {
            for (let j = 0; j < sCalls.length; j++) {
              subHash = hashStr32(summarizeCall(sCalls[j]), subHash ^ 0x27d4eb2f);
            }
          }
        }
      }

      const traceNodes = Array.isArray(tl?.executionTrace?.nodes) ? tl.executionTrace.nodes : null;
      let traceHash = 0x811c9dc5;
      if (traceNodes) {
        for (let i = 0; i < traceNodes.length; i++) {
          const nd = traceNodes[i];
          traceHash = hashStr32(`${nd?.id || ''}:${nd?.status || ''}:${nd?.durationSec ?? ''}`, traceHash ^ 0x9e3779b9);
        }
      }

      const dbCtx = input.contextFromDb || tl?.contextFromDb || null;
      const bd = input.breakdown || tl?.breakdown || null;
      const envInv = input.contextInventory || tl?.contextEnvInventory || null;
      let envHash = 0x811c9dc5;
      if (envInv && typeof envInv === 'object') {
        envHash = hashStr32(`${envInv.totalTokens ?? ''}:${envInv.usedTokens ?? ''}`, envHash);
        for (const group of [envInv.rules, envInv.skills, envInv.mcpServers, envInv.memoryFiles]) {
          if (Array.isArray(group)) {
            envHash = hashStr32(`#${group.length}`, envHash);
            for (let i = 0; i < group.length; i++) {
              const it = group[i];
              envHash = hashStr32(`${it?.itemId || it?.id || it?.name || ''}:${it?.tokens ?? it?.estimatedTokens ?? ''}:${it?.chars ?? it?.bytes ?? ''}:${it?.enabled ?? ''}`, envHash ^ 0x9e3779b9);
            }
          }
        }
      }

      const hUsage = input.hostContextWindowUsage || null;
      const cmds = Array.isArray(tl?.commandExecutions) ? tl.commandExecutions : null;
      let cmdsHash = 0x811c9dc5;
      if (cmds) {
        for (let i = 0; i < cmds.length; i++) {
          const cmd = cmds[i];
          cmdsHash = hashStr32(`${cmd?.id || cmd?.stepIndex || i}:${cmd?.status || ''}:${cmd?.exitCode ?? ''}:${cmd?.durationSec ?? ''}`, cmdsHash ^ 0x9e3779b9);
        }
      }

      const files = Array.isArray(tl?.fileActivities) ? tl.fileActivities : null;
      let filesHash = 0x811c9dc5;
      if (files) {
        for (let i = 0; i < files.length; i++) {
          const fl = files[i];
          filesHash = hashStr32(`${fl?.path || ''}:${fl?.totalCount ?? ''}:${fl?.addedLines ?? ''}:${fl?.removedLines ?? ''}:${fl?.hasError ? 1 : 0}`, filesHash ^ 0x9e3779b9);
        }
      }

      const evs = Array.isArray(tl?.contextChangeEvents) ? tl.contextChangeEvents : null;
      let evsHash = 0x811c9dc5;
      if (evs) {
        for (let i = 0; i < evs.length; i++) {
          const ev = evs[i];
          evsHash = hashStr32(`${ev?.type || ''}:${ev?.stepIndex ?? ''}:${ev?.beforeTokens ?? ''}:${ev?.afterTokens ?? ''}:${ev?.deltaTokens ?? ''}:${ev?.tokensSaved ?? ''}:${ev?.afterSource || ''}`, evsHash ^ 0x9e3779b9);
        }
      }

      const taskList = Array.isArray(input.taskList)
        ? input.taskList
        : (Array.isArray(scan?.taskList) ? scan.taskList : (Array.isArray(tl?.taskEvents) ? tl.taskEvents : null));
      let tasksHash = 0x811c9dc5;
      if (taskList) {
        for (let i = 0; i < taskList.length; i++) {
          const tk = taskList[i];
          tasksHash = hashStr32(`${tk?.status || ''}:${tk?.title || tk?.label || tk?.summary || ''}`, tasksHash ^ 0x9e3779b9);
        }
      }

      return [
        input.route || tl?.cascadeId || '',
        input.sessionTitle || tl?.sessionTitle || scan?.session?.title || '',
        input.contextUsed ?? '',
        input.contextBudget ?? '',
        hUsage?.used ?? hUsage?.usedTokens ?? '',
        hUsage?.limit ?? hUsage?.maxTokens ?? '',
        latest?.actual ?? '',
        latest?.estimate ?? '',
        latest?.postCompactEstimate ?? '',
        latest?.budget ?? '',
        latest?.serviceLimit ?? '',
        latest?.model || '',
        latest?.status || '',
        Boolean(latest?.isStreaming),
        cLen,
        callsHash.toString(36),
        turns ? `${turns.length}:${turnsHash.toString(36)}` : '-1',
        `${unlinkedSubCalls ? unlinkedSubCalls.length : -1}:${subLinks ? subLinks.length : -1}:${subHash.toString(36)}`,
        cmds ? `${cmds.length}:${cmdsHash.toString(36)}` : '',
        files ? `${files.length}:${filesHash.toString(36)}` : '',
        evs ? `${evs.length}:${evsHash.toString(36)}` : '',
        traceNodes ? `${traceNodes.length}:${traceHash.toString(36)}` : '',
        dbCtx ? `${dbCtx.usedTokens ?? dbCtx.totalTokens ?? ''}:${dbCtx.maxTokens ?? ''}:${(dbCtx.categories || dbCtx.sections || []).length}` : '',
        bd ? `${bd.totalTokens ?? bd.usedTokens ?? ''}:${(bd.categories || []).length}` : '',
        envInv ? envHash.toString(36) : '',
        scan?.session ? `${scan.session.steps ?? ''}:${scan.session.userMessages ?? ''}` : '',
        taskList ? `${taskList.length}:${tasksHash.toString(36)}` : '-1'
      ].join('§');
    }

    function updateData(input = {}) {
      if (isPointerInteracting()) {
        st.pendingUpdateInput = input;
        return st.ledger;
      }
      const core = getCore();
      if (!core || typeof core.buildFullSessionLedger !== 'function') return null;
      const fastPollSig = computeFastPollInputSig(input);
      if (
        st.mounted
        && st.ledger
        && !st.ledger.isLiveStreaming
        && !(st.ledger.runningCount > 0)
        && fastPollSig
        && fastPollSig === st.lastFastPollSig
      ) {
        const measuredMs = Number(input.ipcLatencyMs ?? input.latencyMs);
        const latencyMs = Number.isFinite(measuredMs) && measuredMs > 0 ? Number(measuredMs.toFixed(1)) : 0.4;
        const renderMs = Number(Math.max(0.5, st.lastCanvasDrawDurationMs || 1.2).toFixed(1));
        st.refreshSeq += 1;
        st.ipcLatencySamples.push({ tsMs: Date.now(), latencyMs, renderMs, seq: st.refreshSeq });
        if (st.ipcLatencySamples.length > 120) st.ipcLatencySamples.splice(0, st.ipcLatencySamples.length - 120);
        updateStopwatchInPlace();
        scheduleDraw();
        syncMotionLifecycle();
        return st.ledger;
      }

      const tStart = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
      const nextLedger = core.buildFullSessionLedger(input);
      st.ledgerBuildCount = (st.ledgerBuildCount || 0) + 1;
      const tEnd = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
      st.lastFastPollSig = fastPollSig;
      const measuredMs = Number(input.ipcLatencyMs ?? input.latencyMs);
      const latencyMs = Number.isFinite(measuredMs) && measuredMs > 0
        ? Number(measuredMs.toFixed(1))
        : Number(Math.max(0.4, tEnd - tStart).toFixed(1));
      const renderMs = Number(Math.max(0.5, st.lastCanvasDrawDurationMs || (tEnd - tStart) || 1.2).toFixed(1));
      st.refreshSeq += 1;
      st.ipcLatencySamples.push({ tsMs: Date.now(), latencyMs, renderMs, seq: st.refreshSeq });
      if (st.ipcLatencySamples.length > 120) st.ipcLatencySamples.splice(0, st.ipcLatencySamples.length - 120);

      const sig = [
        nextLedger.route,
        nextLedger.requests.length,
        nextLedger.steps.length,
        nextLedger.commands.length,
        nextLedger.files.length,
        nextLedger.events.length,
        nextLedger.contextUsed,
        nextLedger.contextLimit,
        nextLedger.totals.totalTokens,
        nextLedger.totals.totalCostUSD,
        nextLedger.isLiveStreaming
      ].join('|');
      const dataChanged = sig !== st.ledgerSig;
      const nextRoute = String(
        input.conversationId
        || input.sessionId
        || input.scan?.cascadeId
        || input.scan?.conversation
        || input.timeline?.cascadeId
        || nextLedger.route
        || ''
      ).trim();
      const sessionChanged = Boolean(st.lastRouteForPreview && nextRoute && st.lastRouteForPreview !== nextRoute);
      if (sessionChanged) {
        st.previewCache.clear();
        st.previewCollapsedFiles.clear();
        st.previewFeedback = null;
        // 切换会话时彻底清空跨会话脏筛选与抽屉状态，杜绝旧会话 R39 等筛选毒化新会话总览卡
        st.chain = [];
        st.winScope = null;
        st.extras = [];
        st.selectedFmatCells = null;
        st.selectedMemCell = null;
        st.selReqNum = null;
        st.ctxDrillPath = [];
        st.dimFocus = {};
        st.brushSnap = null;
        st.viewRev += 1;
        st.drawerOpen = false;
        st.isolate = false;
        st.q = '';
        st.fv += 1;
        const qInp = qs('#fsp-q');
        if (qInp) qInp.value = '';
        st.trendGrowStartAt = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      }
      if (nextRoute) st.lastRouteForPreview = nextRoute;
      const wasMounted = st.mounted;
      st.ledger = nextLedger;
      st.ledgerSig = sig;
      st.clockAnchorMs = Date.now();
      st.lastStopwatchSec = -1;
      if (dataChanged || sessionChanged || !wasMounted) {
        // 越界自愈保护：剥离在当前会话 requests/steps 中不存在的失效 req/step 筛选节点，绝不允许把总览卡毒化成 0 请求
        const validReqNums = new Set((nextLedger.requests || []).map((r) => String(r.n)));
        const validStepIds = new Set((nextLedger.steps || []).map((s) => String(s.stepId)));
        const maxReqN = (nextLedger.requests || []).reduce((m, r) => Math.max(m, Number(r.n || 0)), 0);
        const isValidScopeNode = (node) => {
          if (!node) return false;
          if (node.k === 'req') return validReqNums.has(String(node.v));
          if (node.k === 'step') return validStepIds.has(String(node.v));
          return true;
        };
        const beforeChainLen = st.chain.length;
        const beforeHasWin = Boolean(st.winScope);
        st.chain = st.chain.filter(isValidScopeNode);
        st.extras = st.extras.filter(isValidScopeNode);
        if (st.winScope && st.winScope.k === 'range') {
          const [a, b] = String(st.winScope.v || '').split('-').map(Number);
          if (!Number.isFinite(a) || !Number.isFinite(b) || maxReqN <= 0 || a > maxReqN) {
            st.winScope = null;
          }
        } else if (st.winScope && (st.winScope.k === 'req' || st.winScope.k === 'step') && !isValidScopeNode(st.winScope)) {
          st.winScope = null;
        }
        if (st.selReqNum != null && !validReqNums.has(String(st.selReqNum))) {
          st.selReqNum = null;
        }
        if ((beforeChainLen > 0 || beforeHasWin) && st.chain.length === 0 && !st.winScope && st.extras.length === 0) {
          st.drawerOpen = false;
          st.isolate = false;
        }
        st.lastDataChangeAt = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        st.rxCacheKey = '';
        st.mmCacheKey = '';
        st.searchBaseKey = '';
        st.searchBaseItems = null;
        if (!st.mounted) mount();
        const isCompletelyEmpty = !nextLedger.requests.length && !nextLedger.steps.length && !nextLedger.files.length && !nextLedger.events.length;
        if (isCompletelyEmpty) {
          closeSearchPop();
        } else if (qs('#fsp-qpop')?.classList?.contains('fsp-on')) {
          renderSearchPop(false);
        }
        renderFilterBar();
        renderDrawer();
        layout(false);
      } else {
        if (st.drawerOpen) renderDrawer();
        updateStopwatchInPlace();
        scheduleDraw();
      }
      syncMotionLifecycle();
      return nextLedger;
    }

    function refreshI18nAndTheme() {
      st.themePaletteRev += 1;
      livePaletteCacheKey = '';
      livePaletteCacheObj = null;
      st.lastFastPollSig = '';
      if (!st.mounted) return;
      st.lastDrawerHeadHtml = '';
      st.lastDrawerCrumbHtml = '';
      st.lastDrawerBodyHtml = '';
      renderPresetBar();
      renderGuideBar();
      renderFsBar();
      renderFilterBar();
      renderCustPopover();
      renderDrawer();
      layout(true);
    }

    function openInjectedItemPreview(item) {
      const itemId = typeof item === 'string' ? item.trim() : String(item?.itemId || '').trim();
      if (!itemId) return false;
      if (item && typeof item === 'object') {
        st.adHocInjectedItems.set(itemId, {
          itemId,
          kind: item.kind || 'rule',
          name: item.name || item.label || itemId,
          scope: item.scope || item.meta || '',
          server: item.server || '',
          tokens: Number(item.tokens || item.estimatedTokens || 0),
          isEstimated: true
        });
      }
      if (!st.mounted) mount();
      applyAction(`inj:${itemId}`, { fromDrawer: false, openDrawer: true });
      return true;
    }

    function dispose() {
      st.disposed = true;
      st.isLiveResizing = false;
      try { st.cancelActivePointerGestures?.(); } catch { }
      stopLiveMotionLoop();
      if (st.resizeAnimClearTimer) {
        clearTimeout(st.resizeAnimClearTimer);
        st.resizeAnimClearTimer = null;
      }
      if (st.handoffFeedbackTimer) {
        clearTimeout(st.handoffFeedbackTimer);
        st.handoffFeedbackTimer = null;
      }
      if (st.resizeRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(st.resizeRafId);
        st.resizeRafId = 0;
      }
      if (st.resizeObserver) {
        try { st.resizeObserver.disconnect(); } catch { }
        st.resizeObserver = null;
      }
      if (st.rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
      if (st.hoverRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(st.hoverRafId);
        st.hoverRafId = 0;
      }
      st.hoverPendingMap.clear();
      st.cachedCanvases = null;
      st.canvasListDirty = true;
      st.idleStopwatchEl = null;
      st.searchBaseKey = '';
      st.searchBaseItems = null;
      for (const fn of st.boundCleanups.splice(0)) {
        try { fn(); } catch { }
      }
      st.mounted = false;
    }

    return {
      mount,
      updateData,
      layout,
      scheduleLightLayout,
      refreshI18nAndTheme,
      getPalette,
      loadPreset,
      setFullscreen,
      applyAction,
      toggleSpotlight,
      toggleSort,
      applySavedLayout,
      serializeLayout,
      buildSearchIndex,
      setCardSpanSmart,
      renderSearchPop,
      openInjectedItemPreview,
      consumeEscape: (ev) => (typeof st.consumeEscape === 'function' ? st.consumeEscape(ev) : false),
      startLiveMotionLoop,
      stopLiveMotionLoop,
      getState: () => ({
        presetId: st.presetId,
        modified: st.modified,
        forceGrid: st.forceGrid,
        guideHidden: st.guideHidden,
        guideOpen: st.guideOpen,
        tier: st.curTier,
        fsId: st.fsId,
        spotlight: st.spotlight,
        drawerOpen: st.drawerOpen,
        custOpen: st.custOpen,
        winScope: st.winScope,
        chain: [...st.chain],
        extras: [...st.extras],
        bounds: getMatchState().bounds,
        boxes: { ...st.lastBoxes },
        scopedStats: getScopedStats(),
        totals: getLedger().totals,
        listRebuildCount: st.listRebuildCount,
        ledgerBuildCount: st.ledgerBuildCount || 0,
        layoutSeq: st.layoutSeq || 0,
        roTriggeredLayoutCount: st.roTriggeredLayoutCount || 0,
        curGrid24Band: st.curGrid24Band || null,
        lastOvTwoRow: st.lastOvTwoRow,
        pulse: st.pulse,
        unmatchedAlpha: st.unmatchedAlpha,
        selectedMemCell: st.selectedMemCell ? { ...st.selectedMemCell } : null,
        selectedFmatCells: st.selectedFmatCells ? Array.from(st.selectedFmatCells) : [],
        animSec: st.animSec,
        motionMode: st.motionMode,
        motionFrameCount: st.motionFrameCount,
        lastCanvasDrawDurationMs: st.lastCanvasDrawDurationMs,
        lastViewportCanvasCount: st.lastViewportCanvasCount,
        lastCulledCanvasCount: st.lastCulledCanvasCount,
        traceWinSec: st.traceWinSec,
        effectiveTraceWinSec: resolveEffectiveTraceWinSec(getLedger()),
        effectiveScopeWinSec: resolveEffectiveScopeWinSec(getLedger()),
        matchCounts: (() => {
          const mm = getMatchState();
          const matchedStepCnt = mm.matchedSteps ? mm.matchedSteps.size : mm.steps.size;
          return { on: mm.on, reqs: mm.reqs.size, steps: matchedStepCnt, evs: mm.evs.size };
        })(),
        deletedBuiltinPresets: [...st.deletedBuiltinPresets],
        visiblePresetIds: getVisiblePresets().map((p) => p.id),
        lastHandoffPrompt: st.lastHandoffPrompt,
        handoffCopiedChars: st.handoffCopiedChars,
        cardsCfg: st.cardsCfg.map((c) => ({ ...c })),
        customPresets: st.customPresets.map((p) => ({ ...p }))
      }),
      dispose
    };
  }

  const exported = {
    FULL_PANEL_STORAGE_KEY,
    FULL_PANEL_CARD_META,
    FULL_PANEL_BUILTIN_PRESETS,
    FSP_KPI_BRUSH_SET,
    fspFiniteNum,
    fspArrMin,
    fspArrMax,
    formatHms,
    formatClock,
    formatUsd,
    computeRobustPulseRatio,
    computeFullPanelLayout,
    computeOverviewRequiredMinH,
    resolveGrid24WidthBand,
    computeCardTier,
    pickPanoramaTier,
    createFullSessionPanelController
  };
  rootScope.__AGFullSessionPanel = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
