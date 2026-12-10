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
    req: 2, file: 2, cmd: 2,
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

  const PAN_TEMPLATE_DEFS = {
    S: {
      min: 0,
      ovh: (w) => (w < 560 ? 172 : 134),
      mode: 'sum',
      stack: [['request-cost', 273], ['trend-pulse', 206]],
      sum: ['execution-trace', 'token-breakdown', 'timing-speed', 'context-inspector', 'context-events', 'file-radar', 'command-audit', 'agent-collab', 'tech-drawer']
    },
    M: {
      min: 600,
      ovh: () => 154,
      mode: 'tab',
      rows: [
        [['request-cost', 254]],
        [['trend-pulse', 226]],
        [['execution-trace', 186]],
        [['token-breakdown', 206], ['timing-speed', 224]],
        [['context-inspector', 206], ['context-events', 206]],
        [['file-radar', 206], ['command-audit', 206]],
        [['agent-collab', 124]],
        [['tech-drawer', 36]]
      ]
    },
    L: {
      min: 920,
      ovh: () => 154,
      mode: 'tab',
      colsv: [
        [['request-cost', -330], ['trend-pulse', 226], ['execution-trace', 186], ['agent-collab', 124]],
        [['token-breakdown', 206], ['timing-speed', 224], ['context-inspector', 206], ['context-events', -206], ['file-radar', 206], ['command-audit', 206]]
      ]
    },
    XL: {
      min: 1320,
      ovh: () => 132,
      mode: 'both',
      colsv: [
        [['request-cost', -270], ['trend-pulse', 226], ['execution-trace', 186], ['agent-collab', 124]],
        [['token-breakdown', 290], ['timing-speed', 312], ['context-inspector', -306]],
        [['file-radar', 296], ['command-audit', 296], ['context-events', -246], ['tech-drawer', 36]]
      ]
    },
    XXL: {
      min: 1760,
      ovh: () => 134,
      mode: 'both',
      colsv: [
        [['request-cost', -500], ['agent-collab', 124]],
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

  function formatHms(sec) {
    if (sec == null || !Number.isFinite(Number(sec))) return '—';
    const s = Math.max(0, Math.round(Number(sec)));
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
    return `${Number(sec).toFixed(1)}s`;
  }

  function formatClock(tsMs) {
    if (!Number.isFinite(Number(tsMs)) || Number(tsMs) <= 0) return '—';
    const dt = new Date(Number(tsMs));
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
  }

  function formatRelSec(relSec, nowLabel) {
    const d = Math.round(Number(relSec) || 0);
    if (d >= 0) return nowLabel || 'now';
    if (d <= -60) return `${(d / 60).toFixed(1)}m`;
    return `${d}s`;
  }

  function formatUsd(val, digits = 2) {
    if (val == null || !Number.isFinite(Number(val))) return null;
    return `≈$${Number(val).toFixed(digits)}`;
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

  function defaultCardMinH(id, totalCards, w) {
    if (id === 'overview-kpi') return w < 560 ? 188 : (totalCards <= 5 ? 198 : 134);
    if (id === 'tech-drawer') return totalCards <= 5 ? 190 : 42;
    if (id === 'agent-collab') return totalCards <= 5 ? 220 : 136;
    if (id === 'request-cost') return totalCards <= 5 ? 320 : 260;
    if (id === 'trend-pulse') return totalCards <= 5 ? 290 : 226;
    if (id === 'execution-trace') return totalCards <= 5 ? 280 : 210;
    return totalCards <= 5 ? 260 : 210;
  }

  function packGrid24Rows(visCards, width) {
    const rows = [];
    let curRow = [];
    let acc = 0;
    for (const cfg of visCards) {
      let sp = clampNum(Math.round(cfg.span24 || 12), 6, 24);
      if (width < 600) sp = 24;
      else if (width < 920) sp = sp >= 18 ? 24 : 12;
      else if (width < 1200 && sp < 8) sp = 8;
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
      placeBox(fsId, 0, 0, w, fh, { colIdx: 0, rowIdx: 0, mode: 'fs', tier: 'FS' });
      return { tier: opts.prevTier || pickPanoramaTier(w, null), boxes, gridHeight: fh, panColWidths: [w] };
    }

    const tier = pickPanoramaTier(w, opts.prevTier || null);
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

      const oh = panCardH['overview-kpi'] || t0.ovh(fullW);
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
      return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: ws };
    }

    // 24 轨自定义与精简预设铺满引擎
    let vis = cardsCfg.filter((c) => c.vis);
    if (!vis.length && cardsCfg.length) vis = [cardsCfg[0]];
    let maxBottom = 0;

    if (w < 600 && vis.length > 6) {
      const fullCards = vis.slice(0, 3);
      const sumCards = vis.slice(3);
      const sumTotal = sumCards.reduce((a, c) => a + (openSummaryId === c.id ? openSummaryHeight(c.id) : 38) + FSP_GAP, -FSP_GAP);
      const baseFull = fullCards.map((c) => c.customH || defaultCardMinH(c.id, vis.length, w));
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
      return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: [w] };
    }

    const rows = packGrid24Rows(vis, w);
    const unitW = (w - FSP_GAP * 23) / 24;
    const rowBase = rows.map((r) => Math.max(...r.map((x) => x.cfg.customH || defaultCardMinH(x.cfg.id, vis.length, w))));
    const rowW = rows.map((r) => (r.some((x) => x.cfg.customH != null) ? 0 : Math.max(...r.map((x) => x.cfg.hWeight || 1.4))));
    const totalMin = rowBase.reduce((a, b) => a + b, 0) + FSP_GAP * Math.max(0, rows.length - 1);
    let extra = Math.max(0, vh - totalMin);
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
    // 消除浮点舍入导致的 1px 底部缝隙
    const roundedH = rowH.map((h) => Math.round(h));
    if (rows.length > 0 && rowW.some((rw) => rw > 0)) {
      const sumRounded = roundedH.reduce((a, b) => a + b, 0) + FSP_GAP * Math.max(0, rows.length - 1);
      const diff = Math.round(vh) - sumRounded;
      if (Math.abs(diff) > 0 && Math.abs(diff) <= rows.length + 2) {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rowW[i] > 0) {
            roundedH[i] = Math.max(120, roundedH[i] + diff);
            break;
          }
        }
      }
    }

    let y = 0;
    const cardMode = (w >= 1200 || vis.length <= 5) ? 'both' : 'tab';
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

    return { tier, boxes, gridHeight: Math.round(maxBottom), panColWidths: [w] };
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

    const getPalette = () => {
      const light = Boolean(isLightTheme());
      if (light) {
        return {
          light: true,
          b: '#2563eb',
          t: '#0d9488',
          a: '#b45309',
          g: '#059669',
          x: '#dc2626',
          p: '#7c3aed',
          m: '#475569',
          text: '#18181b',
          sub: '#475569',
          grid: 'rgba(15,23,42,0.12)',
          gridStrong: 'rgba(15,23,42,0.24)',
          emptyCell: 'rgba(15,23,42,0.06)',
          laneBg: 'rgba(15,23,42,0.04)',
          tipBg: 'rgba(255,255,255,0.97)',
          tipBorder: 'rgba(37,99,235,0.45)',
          tipText: '#0f172a',
          tipSub: '#475569',
          selFill: 'rgba(37,99,235,0.14)',
          selStroke: 'rgba(37,99,235,0.68)',
          barText: '#ffffff',
          cats: ['#475569', '#64748b', '#7c3aed', '#8b5cf6', '#2563eb', '#b45309', '#0d9488', '#6d28d9']
        };
      }
      return {
        light: false,
        b: '#5b93f8',
        t: '#34a58f',
        a: '#e0a83c',
        g: '#4fcb9f',
        x: '#f07167',
        p: '#b79cf0',
        m: '#a3a3ad',
        text: '#ececef',
        sub: '#a3a3ad',
        grid: 'rgba(255,255,255,0.07)',
        gridStrong: 'rgba(255,255,255,0.22)',
        emptyCell: 'rgba(255,255,255,0.045)',
        laneBg: 'rgba(255,255,255,0.035)',
        tipBg: 'rgba(14,15,18,0.95)',
        tipBorder: 'rgba(127,171,255,0.58)',
        tipText: '#ffffff',
        tipSub: '#c8c8d0',
        selFill: 'rgba(127,171,255,0.14)',
        selStroke: 'rgba(127,171,255,0.62)',
        barText: 'rgba(14,15,17,0.9)',
        cats: ['#6b7385', '#8d8d97', '#b79cf0', '#d6c6fb', '#5b93f8', '#e0a83c', '#34a58f', '#8f7ad6']
      };
    };

    const hexToRgba = (hex, a) => {
      const clean = String(hex || '#888888').replace('#', '');
      const n = parseInt(clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean, 16);
      if (!Number.isFinite(n)) return `rgba(128,128,128,${a})`;
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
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
      custOpen: false,
      cardsCfg: [],
      customPresets: [],
      panColShares: {},
      panCardH: {},
      curTier: null,
      openSummaryId: null,
      fsId: null,
      preFsScroll: 0,
      lastBoxes: {},
      lastPanWs: [],
      cardEls: {},
      tabs: {},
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
      brush: { on: false, skipAt: 0 },
      hover: { cv: null, x: 0, y: 0 },
      mrz: null,
      mdrag: null,
      series: {},
      rafId: 0,
      lastDrawTs: 0,
      listRebuildCount: 0,
      lastReqTableSig: '',
      lastLogTableSig: '',
      rxCacheKey: '',
      rxCache: new Map(),
      mmCacheKey: '',
      mmCache: null,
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

    const serializeLayout = () => ({
      version: 1,
      presetId: st.presetId,
      modified: Boolean(st.modified),
      forceGrid: Boolean(st.forceGrid),
      guideHidden: Boolean(st.guideHidden),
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
        st.panColShares = {};
        st.panCardH = {};
        st.cardsCfg = makeDefaultCardsForPreset('panorama');
        return;
      }
      st.customPresets = Array.isArray(raw.customPresets) ? raw.customPresets.slice(0, 20) : [];
      const pid = String(raw.presetId || 'panorama');
      const validP = Boolean(FULL_PANEL_BUILTIN_PRESETS[pid] || st.customPresets.some((p) => p.id === pid));
      st.presetId = validP ? pid : 'panorama';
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
        nowMs: Date.now(), requests: [], asc: [], steps: [], commands: [], files: [], events: [], prompts: [],
        agents: [], hasSubagentActivity: false, contextUsed: 0, contextLimit: 512000, compactThreshold: 496640,
        contextStructure: { source: 'none', isEstimated: true, usedTokens: 0, maxTokens: 512000, residentTokens: 0, dynamicTokens: 0, items: [], injectedItems: [] },
        taskProgress: null, attachments: [], unreadableAttachments: 0, toolExecEstimated: false, isLiveStreaming: false, idleSec: null, runningCount: 0,
        totals: { reqCount: 0, stepCount: 0, fileCount: 0, freshInputTokens: 0, cacheReadTokens: 0, outputTokens: 0, regularOutputTokens: 0, thinkingTokens: 0, totalTokens: 0, thinkingSharePct: 0, cacheHitPct: null, totalCostUSD: null, cacheSavingsUSD: null, pricedCount: 0, unpricedCount: 0, hasAnyPriced: false, durationSec: 0, avgTps: null, ttftP50: null, ttftP95: null, ttftMax: null, latestTtft: null, failCmdCount: 0, failReqCount: 0, retryCount: 0, cacheBreakCount: 0, anomalyCount: 0, compactionCount: 0, unknownExitCmdCount: 0, byModel: [] }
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
    const inRelRange = (v, relSec) => {
      const [a, b] = String(v || '').split(',').map(Number);
      return Number.isFinite(a) && Number.isFinite(b) && relSec >= a && relSec <= b;
    };
    const matchText = (txt, q) => String(txt || '').toLowerCase().includes(String(q || '').toLowerCase());

    const chipMatchesReq = (c, r) => {
      if (c.k === 'tok' || c.k === 'phase' || c.k === 'cat' || c.k === 'mrange') return true;
      const x = rxOf(r.n);
      switch (c.k) {
        case 'req': return r.n === Number(c.v);
        case 'range': return inNumRange(c.v, r.n);
        case 'prompt': {
          const p = promptById(c.v);
          return p && p.reqStart != null && p.reqEnd != null ? (r.n >= p.reqStart && r.n <= p.reqEnd) : true;
        }
        case 'trange': return inRelRange(c.v, r.relSec) || x.steps.some((s) => inRelRange(c.v, s.relSec));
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
      if (c.k === 'tok' || c.k === 'phase' || c.k === 'cat' || c.k === 'mrange') return true;
      switch (c.k) {
        case 'req': return s.reqNum === Number(c.v);
        case 'range': return s.reqNum != null && inNumRange(c.v, s.reqNum);
        case 'prompt': {
          const p = promptById(c.v);
          return p && p.reqStart != null && p.reqEnd != null ? (s.reqNum >= p.reqStart && s.reqNum <= p.reqEnd) : true;
        }
        case 'trange': return inRelRange(c.v, s.relSec);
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

      const all = allActiveNodes().filter((c) => c.k !== 'cat' && c.k !== 'mrange' && c.k !== 'tok' && c.k !== 'phase');
      const macroForReq = st.isolate ? all : all.filter((c) => c.k !== 'req' && c.k !== 'step');
      const res = {
        on: all.length > 0,
        macroOn: macroForReq.length > 0,
        reqs: new Set(),
        parentReqs: new Set(),
        steps: new Set(),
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
        if (s.stepId < sMin) sMin = s.stepId;
        if (s.stepId > sMax) sMax = s.stepId;
        if (s.relSec < tMin) tMin = s.relSec;
        if (s.relSec + (s.durationSec || 0.5) > tMax) tMax = s.relSec + (s.durationSec || 0.5);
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

      const hasTimeSlice = all.some((c) => FSP_TIME_WIN_KINDS.has(c.k) || c.k === 'prompt');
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
      return mm.on ? ld.steps.filter((s) => mm.steps.has(s.stepId)) : ld.steps;
    };

    // 通用表格排序与重点强调引擎
    const SPOT_DEFAULT_COL = {
      req: 'cost',
      trace_log: 'dur',
      trace_lane: 'total',
      trace_slow: 'dur',
      tok_t: 'cost',
      tok_m: 'cost',
      time_p: 'p95',
      src_g: 'tokens',
      ev: 'delta',
      file_c: 'delta',
      cmd_l: 'dur',
      agent: 'cost',
      tr_grow: 'fresh',
      tr_cat: 'tokens',
      ov_prompts: 'cost',
      ov_cats: 'tokens'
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
        const attr = tableId ? ` data-fsp-sort="${escHtml(tableId)}:${escHtml(col.key)}"` : '';
        const colCls = [col.cls || '', isEmph ? 'fsp-emph' : ''].filter(Boolean).join(' ');
        return `<th${colCls ? ` class="${colCls}"` : ''}${attr} title="${escHtml(tr('fsp.sortTip', { col: col.label }))}">${escHtml(col.label)}${arrow}</th>`;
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
          const trAttr = `${rowClasses.length ? ` class="${rowClasses.join(' ')}"` : ''}${row.f ? ` data-fsp-f="${escHtml(row.f)}"` : ''}`;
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

    const scopeLink = (f, html) => `<span class="fsp-lk" data-fsp-f="${escHtml(f)}">${html}</span>`;
    const dotSpan = (colorVar) => `<i class="fsp-dot" style="background:var(--fsp-${colorVar})"></i>`;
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
      if (node.k === 'ev') return tr(`fsp.ev.${node.v}`);
      if (node.k === 'agent') return node.v === 'main' ? tr('fsp.agentMain') : node.v;
      return String(node.v);
    };

    const flagTagHtml = (r) => {
      const tags = [];
      if (r.isStreaming) tags.push(`<span class="fsp-ru">${escHtml(tr('fsp.stage.streaming'))}</span>`);
      if (r.isFailed) tags.push(scopeLink('flag:failed', `<span class="fsp-bad">${escHtml(tr('fsp.flag.failed'))}</span>`));
      if (r.isInterrupted) tags.push(scopeLink('flag:interrupted', `<span class="fsp-wa">${escHtml(tr('fsp.flag.interrupted'))}</span>`));
      if (r.retryCount > 0) tags.push(scopeLink('flag:retry', `<span class="fsp-wa">${escHtml(tr('fsp.flag.retryN', { n: r.retryCount }))}</span>`));
      if (r.cacheBreak) tags.push(scopeLink('flag:cache_break', `<span class="fsp-wa">${escHtml(tr('fsp.flag.cache_break'))}</span>`));
      if (r.compactedFrom > 0) tags.push(scopeLink('flag:compacted', `<span class="fsp-ok">${escHtml(tr('fsp.flag.compacted'))}</span>`));
      return tags.join(' ') || '<span class="fsp-mu">—</span>';
    };

    const buildCatLegendBar = () => {
      const ld = getLedger();
      const cs = ld.contextStructure;
      const items = Array.isArray(cs?.items) ? cs.items : [];
      const activeCat = emk('cat');
      const estTag = cs?.isEstimated ? `<span class="fsp-est-tag">${escHtml(tr('fsp.estimatedBadge'))}</span>` : '';
      return `<div class="fsp-catbar">${estTag}${items.map((it) => {
        const nm = tr(`fsp.cat.${it.key}`);
        const onCls = activeCat === it.key ? ' fsp-on' : '';
        return `<span class="fsp-catpill${onCls}" data-fsp-f="cat:${escHtml(it.key)}"><i class="fsp-dot" style="background:${it.color}"></i>${escHtml(nm)} <b>${escHtml(formatTokK(it.tokens))}</b> <span class="fsp-mu">${it.pct.toFixed(0)}%</span></span>`;
      }).join('')}</div>`;
    };

    const buildCardHead = (id, metaHtml, tier, extraHtml = '') => {
      const isFs = st.fsId === id;
      const spCls = tier === 'XL' ? ' fsp-s-xl' : (tier === 'FS' ? ' fsp-s-fs' : (tier === 'L' ? ' fsp-s-l' : ''));
      const spBadge = tier && tier !== 'XS' ? `<i class="fsp-spec${spCls}">${escHtml(tierLabel(tier))}</i>` : '';
      const fsTxt = isFs ? tr('fsp.fs.backShort') : '⛶';
      const fsTitle = isFs ? tr('fsp.fs.backTip') : tr('fsp.fs.enterTip');
      return `<div class="fsp-h" data-fsp-hid="${escHtml(id)}"><b data-fsp-drag="${escHtml(id)}">${escHtml(cardTitle(id))}</b>${spBadge}<span class="fsp-me">${metaHtml}</span>${extraHtml}<button class="fsp-fsbtn" type="button" data-fsp-fs="${escHtml(id)}" title="${escHtml(fsTitle)}">${escHtml(fsTxt)}</button></div>`;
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
    function buildOverviewKpiDefs() {
      const ld = getLedger();
      const sc = getScopedStats();
      const tot = sc || ld.totals;
      const isScoped = Boolean(sc);
      const limitK = Math.max(1, ld.contextLimit / 1000);
      const usedK = ld.contextUsed / 1000;
      const usedPct = (ld.contextUsed / Math.max(1, ld.contextLimit)) * 100;
      const remK = Math.max(0, (ld.compactThreshold - ld.contextUsed) / 1000);
      const costStr = tot.hasAnyPriced ? formatUsd(tot.totalCostUSD, 2) : tr('fsp.unpriced');
      const saveStr = tot.hasAnyPriced
        ? `${tr('fsp.kpi.savedPrefix')} ${formatUsd(tot.cacheSavingsUSD, 2)}${tot.unpricedCount ? ` · ${tr('fsp.unpricedN', { n: tot.unpricedCount })}` : ''}`
        : (tot.unpricedCount ? tr('fsp.unpricedN', { n: tot.unpricedCount }) : '—');
      const hitStr = tot.cacheHitPct != null ? `${tot.cacheHitPct.toFixed(1)}%` : '—';
      const tpsVal = isScoped ? tot.avgTps : (ld.requests[0]?.tps ?? tot.avgTps);
      const tpsStr = tpsVal != null ? `${Math.round(tpsVal)} t/s` : '—';
      const p50Str = tot.ttftP50 != null ? `${tot.ttftP50.toFixed(1)}s` : '—';
      const p95Str = tot.ttftP95 != null ? `P95 ${tot.ttftP95.toFixed(1)}s` : '—';
      const latestTtftStr = tot.latestTtft != null ? `${tr('fsp.kpi.latest')} ${tot.latestTtft.toFixed(1)}s` : '—';
      const idleStr = ld.idleSec != null ? `${ld.idleSec}s` : '—';
      const subCnt = Math.max(0, ld.agents.length - 1);
      const bgCnt = ld.commands.filter((c) => c.status === 'background' || c.status === 'running').length;

      return [
        {
          label: tr('fsp.kpi.context'),
          val: `${usedPct.toFixed(1)}%`,
          sub: `${usedK.toFixed(1)}K / ${limitK.toFixed(0)}K`,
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
          ext: `${formatTokM(tot.cacheReadTokens)} / ${formatTokM(tot.freshInputTokens)}`,
          tone: tot.cacheHitPct != null && tot.cacheHitPct < 60 ? 'fsp-wa' : '',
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
          sub: tr('fsp.kpi.anomalySub', { fail: tot.failCmdCount + tot.failReqCount, retry: tot.retryCount, brk: tot.cacheBreakCount }),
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
          ext: `${tr('fsp.kpi.outShort')} ${formatTokK(tot.outputTokens)} · ${tr('fsp.kpi.thinkShort')} ${formatTokK(tot.thinkingTokens)}`,
          tone: '',
          col: 't',
          f: 'tok:total',
          seriesKey: 'tok'
        },
        {
          label: tr('fsp.kpi.duration'),
          val: tot.durationSec > 0 ? formatHms(tot.durationSec) : '—',
          sub: isScoped ? `${tot.stepCount}/${ld.steps.length}` : tr('fsp.kpi.stepsN', { n: ld.steps.length }),
          ext: ld.toolExecEstimated ? tr('fsp.estimatedPrefix') : tr('fsp.kpi.measured'),
          tone: '',
          col: 'm',
          f: 'phase:dur',
          seriesKey: 'dur'
        },
        {
          label: tr('fsp.kpi.ttftP50'),
          val: p50Str,
          sub: isScoped ? p95Str : latestTtftStr,
          ext: tot.ttftMax != null ? `${p95Str} · Max ${tot.ttftMax.toFixed(1)}s` : p95Str,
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
          sub: tr('fsp.kpi.runningSub', { main: ld.isLiveStreaming ? 1 : 0, sub: subCnt, bg: bgCnt }),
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
      const cols = w < 560 ? 3 : ((n === 6 || w < 1120) ? 6 : 12);
      const rowCnt = Math.ceil(n / cols);
      const overhead = (tier === 'L' || tier === 'XL') ? (w < 860 ? 116 : 84) : 46;
      const showSub3 = cardMode === 'fs' || ((tier === 'L' || tier === 'XL') && ((h - overhead) / rowCnt) >= 74);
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
      const fsBtn = `<button class="fsp-fsbtn" type="button" data-fsp-fs="overview-kpi" title="${escHtml(isFs ? tr('fsp.fs.backTip') : tr('fsp.fs.enterTip'))}">${escHtml(isFs ? tr('fsp.fs.backShort') : '⛶')}</button>`;

      // 仅在会话存在真实任务清单时显示进度条
      let taskHtml = '';
      if (ld.taskProgress && ld.taskProgress.total > 0) {
        const segs = ld.taskProgress.items.slice(0, 12).map((tk) => {
          const bg = tk.status === 'completed' ? 'var(--fsp-g)' : (tk.status === 'in_progress' ? 'var(--fsp-b)' : '');
          return `<i class="${tk.status === 'in_progress' ? 'fsp-cur' : ''}"${bg ? ` style="background:${bg}"` : ''}></i>`;
        }).join('');
        taskHtml = `<span class="fsp-seg"${w < 420 ? ' style="display:none"' : ''}>${segs}</span><span>${ld.taskProgress.done}/${ld.taskProgress.total}</span>`
          + (w > 760 && !isScoped && ld.taskProgress.currentLabel ? `<span class="fsp-mu fsp-p2">${escHtml(ld.taskProgress.currentLabel)}</span>` : '');
      }

      const subTitle = ld.sessionTitle ? `<span class="fsp-mu fsp-p2">${escHtml(ld.sessionTitle)}</span>` : '';
      const kpis = buildOverviewKpiDefs();

      let html = `<div class="fsp-st"><i class="fsp-run${ld.isLiveStreaming || ld.runningCount > 0 ? ' fsp-live' : ''}"></i><b data-fsp-drag="overview-kpi">${spinHtml}${escHtml(stageText)}</b>${spBadge}${w > 500 ? subTitle : ''}<span class="fsp-r">${isScoped ? `<span class="fsp-fc">${escHtml(tr('fsp.linkedN', { n: mm.reqs.size }))}</span>` : ''}${taskHtml}${fsBtn}</span></div>`;
      html += `<canvas class="${cmapCls}" data-fsp-v="ctxmap"></canvas>`;
      if (tier === 'L' || tier === 'XL' || tier === 'FS') html += buildCatLegendBar();

      html += `<div class="fsp-k" style="grid-template-columns:repeat(${cols},minmax(0,1fr));${tier === 'FS' ? 'flex:none;height:150px;' : ''}">`;
      html += kpis.slice(0, n).map((k, idx) => {
        const hasBrush = FSP_KPI_BRUSH_SET.has(idx);
        const isOn = actNodes.some((z) => `${z.k}:${z.v}` === k.f);
        const scCls = isScoped && idx >= 2 && idx <= 9 ? ' fsp-scoped' : '';
        const cls = [idx % cols ? '' : 'fsp-f', isOn ? 'fsp-on' : '', scCls.trim()].filter(Boolean).join(' ');
        const tipTxt = hasBrush ? tr('fsp.kpi.brushTip') : tr('fsp.kpi.clickTip');
        return `<div class="${cls}" data-fsp-f="${escHtml(k.f)}" data-fsp-kp="${idx}"${hasBrush ? ' data-fsp-brush="1"' : ''} title="${escHtml(tipTxt)}"><canvas class="fsp-kbg" data-fsp-v="kp${idx}"></canvas><span>${escHtml(k.label)}</span><b class="${k.tone}">${escHtml(k.val)}</b><span>${escHtml(k.sub)}</span>${showSub3 ? `<em>${escHtml(k.ext)}</em>` : ''}</div>`;
      }).join('');
      html += '</div>';

      if (tier === 'XL' && ld.prompts.length) {
        const curP = getScopeVal('prompt');
        html += `<div class="fsp-pstrip"><span class="fsp-mu">${escHtml(tr('fsp.ov.recentPrompts'))}</span>${ld.prompts.slice(0, 6).map((p) => {
          const rng = p.reqStart != null ? `R${p.reqStart}-${p.reqEnd}` : '';
          return `<span class="fsp-ppill${curP === p.id ? ' fsp-on' : ''}" data-fsp-f="prompt:${escHtml(p.id)}"><b>${escHtml(p.id)}</b> ${escHtml(p.title.slice(0, 16))} <span class="fsp-mu">${escHtml(rng)}</span></span>`;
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
            `<i class="fsp-dot" style="background:${it.color}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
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
      const lv = ((tier === 'FS' && iw >= 900) || iw >= 940) ? 4 : (iw >= 700 ? 3 : (iw >= 550 ? 2 : (iw >= 420 ? 1 : 0)));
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
            return r.cacheHitPct < 50 ? `<span class="fsp-bad">${txt}</span>` : txt;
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
            const tot = Math.max(0.1, r.totalDurationSec);
            const tt = r.ttftSec || 0;
            const outD = Math.max(0, (r.modelDurationSec || 0) - tt);
            const tlD = r.toolDurationSec || 0;
            const wPct = Math.min(100, (tot / 32) * 100).toFixed(0);
            return `<div style="width:${wPct}%"><div class="fsp-bar"><i style="width:${((tt / tot) * 100).toFixed(0)}%;background:var(--fsp-a)"></i><i style="width:${((outD / tot) * 100).toFixed(0)}%;background:var(--fsp-b)"></i><i style="width:${((tlD / tot) * 100).toFixed(0)}%;background:var(--fsp-t)"></i></div></div>`;
          },
          sv: (r) => r.totalDurationSec
        },
        { key: 'flag', label: tr('fsp.col.flag'), minLv: 0, cls: 'fsp-fl', noBar: true, render: (r) => flagTagHtml(r), sv: (r) => r.flags.join(',') }
      ];
      const cols = allCols.filter((c) => c.minLv <= lv);
      const pool = getParentReqs();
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
      const costDisp = agg.hasAnyPriced ? formatUsd(agg.totalCostUSD, 2) : tr('fsp.unpriced');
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
          `<i class="fsp-dot" style="background:${it.color}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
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
          .filter((ev) => (!mm.on || mm.evs.has(ev.id)) && (ev.type === 'compaction' || ev.type === 'prune' || ev.type === 'cache_break'))
          .slice(0, 10)
          .map((ev) => ({
            f: ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`,
            warn: ev.type === 'cache_break',
            cells: [
              ev.stepIndex != null ? `S${ev.stepIndex}` : '—',
              escHtml(ev.summary),
              ev.deltaTokens ? `${ev.deltaTokens > 0 ? '+' : ''}${formatTokK(ev.deltaTokens)}` : '—'
            ],
            sv: [ev.stepIndex || 0, ev.summary, ev.deltaTokens]
          }));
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
      if (lane === 'model') return 'b';
      if (lane === 'command') return 'a';
      if (lane === 'file') return 't';
      if (lane === 'subagent') return 'p';
      return 'm';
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
        cls: showTime ? 'fsp-li3 fsp-log' : 'fsp-log',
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

    // ==================== 其余 8 张卡片平稳接入真实账本 ====================
    function renderSecondaryCardBody(id, iw, h, cardMode, tier) {
      const ld = getLedger();
      const eff = getEffectiveStats();
      const mm = getMatchState();

      if (id === 'token-breakdown') {
        const T = Math.max(1, eff.totalTokens);
        const pct = (v) => `${((v / T) * 100).toFixed(1)}%`;
        const barHtml = `<div class="fsp-tb"><div class="fsp-bar"><i style="width:${(eff.freshInputTokens / T) * 100}%;background:var(--fsp-b)"></i><i style="width:${(eff.cacheReadTokens / T) * 100}%;background:var(--fsp-t)"></i><i style="width:${(eff.regularOutputTokens / T) * 100}%;background:var(--fsp-a)"></i><i style="width:${(eff.thinkingTokens / T) * 100}%;background:var(--fsp-p)"></i></div></div>`;
        const t1 = renderSortableTable({
          tableId: 'tok_t',
          columns: [
            { key: 'type', label: tr('fsp.col.type') },
            { key: 'tokens', label: tr('fsp.col.tokens') },
            { key: 'pct', label: tr('fsp.col.share') }
          ],
          rows: [
            { f: 'tok:fresh', cells: [`${dotSpan('b')}${escHtml(tr('fsp.tok.fresh'))}`, formatTokM(eff.freshInputTokens), pct(eff.freshInputTokens)], sv: [1, eff.freshInputTokens, eff.freshInputTokens / T] },
            { f: 'tok:cache', cells: [`${dotSpan('t')}${escHtml(tr('fsp.tok.cache'))}`, formatTokM(eff.cacheReadTokens), pct(eff.cacheReadTokens)], sv: [2, eff.cacheReadTokens, eff.cacheReadTokens / T] },
            { f: 'tok:out', cells: [`${dotSpan('a')}${escHtml(tr('fsp.tok.regularOut'))}`, formatTokM(eff.regularOutputTokens), pct(eff.regularOutputTokens)], sv: [3, eff.regularOutputTokens, eff.regularOutputTokens / T] },
            { f: 'tok:thinking', cells: [`${dotSpan('p')}${escHtml(tr('fsp.tok.thinking'))}`, formatTokM(eff.thinkingTokens), pct(eff.thinkingTokens)], sv: [4, eff.thinkingTokens, eff.thinkingTokens / T] }
          ]
        });
        const t2 = renderSortableTable({
          tableId: 'tok_m',
          columns: [
            { key: 'model', label: tr('fsp.col.model') },
            { key: 'reqs', label: tr('fsp.col.req') },
            { key: 'tokens', label: tr('fsp.col.tokens') },
            { key: 'cost', label: tr('fsp.col.cost') }
          ],
          rows: (eff.byModel || []).map((m) => ({
            f: `model:${m.model}`,
            cells: [
              escHtml(m.modelShort),
              String(m.reqCount),
              formatTokM(m.totalTokens),
              m.costUSD != null ? m.costUSD.toFixed(2) : escHtml(tr('fsp.unpriced'))
            ],
            sv: [m.model, m.reqCount, m.totalTokens, m.costUSD ?? -1]
          })),
          emptyText: tr('fsp.emptyData')
        });
        if (tier === 'S' && cardMode === 'tab') {
          return `${barHtml}<div class="fsp-bd">${(st.tabs[id] || 0) === 0 ? t1 : t2}</div>`;
        }
        return `${barHtml}<div class="fsp-bd">${t1}<hr>${t2}</div>`;
      }

      if (id === 'timing-speed') {
        // 耗时与速度卡不启用区间拖选
        const rs = getMatchedReqs();
        const ts = ld.timingSummary;
        const sa = rs.reduce((a, r) => a + (r.ttftSec || 0), 0);
        const sb = rs.reduce((a, r) => a + Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)), 0);
        const sc = rs.reduce((a, r) => a + (r.toolDurationSec || 0), 0);
        const ss = sa + sb + sc;
        const barHtml = ss > 0
          ? `<div class="fsp-tb"><div class="fsp-bar"><i style="width:${(sa / ss) * 100}%;background:var(--fsp-a)"></i><i style="width:${(sb / ss) * 100}%;background:var(--fsp-b)"></i><i style="width:${(sc / ss) * 100}%;background:var(--fsp-t)"></i></div></div>`
          : '';
        const statRow = (label, col, key, arr, isEst = false) => {
          const v = arr.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
          const sum = v.reduce((a, b) => a + b, 0);
          const p50 = v.length ? v[Math.floor(v.length * 0.5)] : null;
          const p95 = v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.95))] : null;
          const pfx = isEst && v.length ? tr('fsp.approxPrefix') : '';
          return {
            f: `phase:${key}`,
            cells: [
              `${dotSpan(col)}${escHtml(label)}`,
              v.length ? `${pfx}${formatHms(sum)}` : '—',
              p50 != null ? `${pfx}${p50.toFixed(1)}s` : '—',
              p95 != null ? `${pfx}${p95.toFixed(1)}s` : '—'
            ],
            sv: [label, sum, p50 ?? -1, p95 ?? -1]
          };
        };
        const tP = renderSortableTable({
          tableId: 'time_p',
          columns: [
            { key: 'phase', label: tr('fsp.col.phase') },
            { key: 'total', label: tr('fsp.col.total') },
            { key: 'p50', label: 'P50' },
            { key: 'p95', label: 'P95' }
          ],
          rows: [
            statRow(tr('fsp.col.ttft'), 'a', 'ttft', rs.map((r) => r.ttftSec)),
            statRow(tr('fsp.col.out'), 'b', 'out', rs.map((r) => (r.modelDurationSec != null && r.ttftSec != null ? Math.max(0, r.modelDurationSec - r.ttftSec) : null))),
            statRow(tr('fsp.col.tool'), 't', 'tool', rs.filter((r) => r.toolDurationSec > 0).map((r) => r.toolDurationSec), Boolean(ts?.toolExecEstimated))
          ],
          emptyText: tr('fsp.emptyData')
        });
        return `<canvas class="fsp-strip" data-fsp-v="wfall"></canvas>${barHtml}<div class="fsp-bd">${tP}</div>`;
      }

      if (id === 'context-inspector') {
        const cs = ld.contextStructure;
        const cRows = (cs.items || []).map((it, idx) => ({
          f: `cat:${it.key}`,
          cells: [
            `<i class="fsp-dot" style="background:${it.color}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`,
            `${cs.isEstimated ? tr('fsp.approxPrefix') : ''}${formatTokK(it.tokens)}`,
            `${it.pct.toFixed(1)}%`
          ],
          sv: [tr(`fsp.cat.${it.key}`), it.tokens, it.pct, idx]
        }));
        const tCat = renderSortableTable({
          tableId: 'src_g',
          columns: [
            { key: 'cat', label: tr('fsp.col.category') },
            { key: 'tokens', label: tr('fsp.col.used') },
            { key: 'pct', label: tr('fsp.col.share') }
          ],
          rows: cRows,
          emptyText: tr('fsp.emptyData')
        });
        const inj = (cs.injectedItems || []).slice(0, 12).map((x) => ({
          f: `cat:${x.category || 'skills'}`,
          cells: [escHtml(x.kind), escHtml(x.name), formatTokK(x.tokens)],
          sv: [x.kind, x.name, x.tokens]
        }));
        const tInj = inj.length
          ? `<hr>${renderSortableTable({
            tableId: 'src_i',
            cls: 'fsp-li',
            columns: [
              { key: 'kind', label: tr('fsp.col.type') },
              { key: 'name', label: tr('fsp.col.injected') },
              { key: 'tokens', label: tr('fsp.col.tokens') }
            ],
            rows: inj
          })}`
          : '';
        return `<div class="fsp-bd">${tCat}${tInj}</div>`;
      }

      if (id === 'context-events') {
        const evList = ld.events.filter((ev) => !mm.on || mm.evs.has(ev.id)).slice(0, tier === 'FS' ? 60 : 20);
        const rows = evList.map((ev) => ({
          f: ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`,
          warn: ev.type === 'error' || ev.type === 'cache_break' || ev.type === 'retry',
          cells: [
            ev.stepIndex != null ? `S${ev.stepIndex}` : '—',
            scopeLink(`ev:${ev.type}`, escHtml(ev.summary)),
            ev.deltaTokens ? `${ev.deltaTokens > 0 ? '+' : ''}${formatTokK(ev.deltaTokens)}` : '—'
          ],
          sv: [ev.stepIndex || 0, ev.summary, ev.deltaTokens]
        }));
        return `<div class="fsp-bd">${renderSortableTable({
          tableId: 'ev',
          cls: 'fsp-li',
          columns: [
            { key: 'step', label: tr('fsp.col.step') },
            { key: 'ev', label: tr('fsp.col.event') },
            { key: 'delta', label: tr('fsp.col.delta') }
          ],
          rows,
          emptyText: tr('fsp.emptyEvents')
        })}</div>`;
      }

      if (id === 'file-radar') {
        const fs = ld.files.filter((f) => !mm.on || mm.files.has(f.basename)).slice(0, tier === 'FS' ? 60 : 24);
        const rows = fs.map((f) => {
          const tsCls = f.testStatus === 'tested_ok' ? 'fsp-ok' : (f.testStatus === 'tested_fail' ? 'fsp-bad' : (f.testStatus === 'untested' ? 'fsp-wa' : 'fsp-mu'));
          return {
            f: `file:${f.basename}`,
            warn: f.testStatus === 'tested_fail' || f.testStatus === 'untested',
            cells: [
              escHtml(f.primaryKind.slice(0, 1).toUpperCase()),
              escHtml(f.basename),
              `<span class="fsp-ok">+${f.addedLines}</span> <span class="fsp-bad">-${f.removedLines}</span>`,
              `<span class="${tsCls}">${escHtml(tr(`fsp.fileTest.${f.testStatus}`))}</span>`
            ],
            sv: [f.primaryKind, f.basename, f.addedLines + f.removedLines, f.testStatus]
          };
        });
        return `<div class="fsp-bd">${renderSortableTable({
          tableId: 'file_c',
          cls: 'fsp-li',
          columns: [
            { key: 'kind', label: tr('fsp.col.op') },
            { key: 'file', label: tr('fsp.col.file') },
            { key: 'delta', label: tr('fsp.col.diff') },
            { key: 'test', label: tr('fsp.col.testState') }
          ],
          rows,
          emptyText: tr('fsp.emptyFiles')
        })}</div>`;
      }

      if (id === 'command-audit') {
        const cs = ld.commands.filter((c) => !mm.on || (c.stepId != null && mm.steps.has(c.stepId))).slice(0, tier === 'FS' ? 80 : 24);
        const rows = cs.map((c) => {
          let stHtml = '';
          if (c.status === 'running') stHtml = `<span class="fsp-ru">${escHtml(tr('fsp.status.running'))}</span>`;
          else if (c.status === 'background') stHtml = `<span class="fsp-mu">${escHtml(tr('fsp.status.background'))}</span>`;
          else if (c.status === 'failed') stHtml = `<span class="fsp-bad">${c.exitCode != null ? c.exitCode : escHtml(tr('fsp.flag.failed'))}</span>`;
          else if (c.status === 'completed') stHtml = '<span class="fsp-ok">0</span>';
          else stHtml = `<span class="fsp-wa">${escHtml(tr('fsp.status.unknownExit'))}</span>`;
          return {
            f: `cmd:${c.command}`,
            warn: c.status === 'failed',
            cells: [
              stHtml,
              escHtml(c.command),
              c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : '—'
            ],
            sv: [c.status, c.command, c.durationSec ?? -1]
          };
        });
        return `<div class="fsp-bd">${renderSortableTable({
          tableId: 'cmd_l',
          cls: 'fsp-li',
          columns: [
            { key: 'exit', label: tr('fsp.col.exit') },
            { key: 'cmd', label: tr('fsp.col.command') },
            { key: 'dur', label: tr('fsp.col.dur') }
          ],
          rows,
          emptyText: tr('fsp.emptyCommands')
        })}</div>`;
      }

      if (id === 'agent-collab') {
        const rs = getMatchedReqs();
        const rows = ld.agents.map((ag) => {
          const sub = rs.filter((r) => r.agentName === ag.name);
          const tok = sub.reduce((a, r) => a + r.totalTokens, 0);
          let co = 0; let priced = 0;
          for (const r of sub) if (r.isPriced && Number.isFinite(r.costUSD)) { co += r.costUSD; priced++; }
          return {
            f: `agent:${ag.name}`,
            hot: !ag.isMain,
            cells: [
              `${dotSpan(ag.isMain ? 'b' : 'p')}${escHtml(ag.isMain ? tr('fsp.agentMain') : ag.name)}`,
              escHtml(ag.modelShort),
              String(sub.length),
              formatTokM(tok),
              priced > 0 ? co.toFixed(2) : escHtml(tr('fsp.unpriced'))
            ],
            sv: [ag.name, ag.modelShort, sub.length, tok, priced > 0 ? co : -1]
          };
        });
        return `<div class="fsp-bd">${renderSortableTable({
          tableId: 'agent',
          columns: [
            { key: 'agent', label: tr('fsp.col.agent') },
            { key: 'model', label: tr('fsp.col.model') },
            { key: 'reqs', label: tr('fsp.col.req') },
            { key: 'tokens', label: tr('fsp.col.tokens') },
            { key: 'cost', label: tr('fsp.col.cost') }
          ],
          rows,
          emptyText: tr('fsp.emptyAgents')
        })}</div>`;
      }

      // tech-drawer
      if (tier === 'S' && cardMode !== 'fs') return '';
      const attRows = (ld.attachments || []).slice(0, 20).map((a) => ({
        cells: [
          escHtml(a?.name || a?.path || '—'),
          escHtml(a?.status || 'ok'),
          a?.tokens ? formatTokK(a.tokens) : '—'
        ],
        sv: [a?.name || '', a?.status || '', Number(a?.tokens || 0)]
      }));
      return `<div class="fsp-bd"><div class="fsp-tech-meta">`
        + `<span>${escHtml(tr('fsp.tech.source'))}: <b>${escHtml(ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge'))}</b></span>`
        + `<span>${escHtml(tr('fsp.tech.reqs'))}: <b>${ld.requests.length}</b></span>`
        + `<span>${escHtml(tr('fsp.tech.steps'))}: <b>${ld.steps.length}</b></span>`
        + `<button type="button" class="fsp-gbtn" data-fsp-act="rescan">${escHtml(tr('session.tech.rescan'))}</button>`
        + `</div>`
        + (attRows.length
          ? renderSortableTable({
            tableId: 'tech_att',
            cls: 'fsp-li',
            columns: [
              { key: 'name', label: tr('fsp.col.attachment') },
              { key: 'status', label: tr('fsp.col.status') },
              { key: 'tokens', label: tr('fsp.col.tokens') }
            ],
            rows: attRows
          })
          : `<p class="fsp-mu">${escHtml(tr('fsp.tech.noAttachments'))}</p>`)
        + '</div>';
    }

    const summaryBriefText = (id) => {
      const ld = getLedger();
      const eff = getEffectiveStats();
      if (id === 'execution-trace') return tr('fsp.brief.trace', { steps: ld.steps.length });
      if (id === 'token-breakdown') return `${eff.hasAnyPriced ? formatUsd(eff.totalCostUSD, 2) : tr('fsp.unpriced')} · ${formatTokM(eff.totalTokens)}`;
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
      'token-breakdown': 'scopeMini',
      'timing-speed': 'wfall',
      'context-inspector': 'ctxmap',
      'context-events': 'evlineMini',
      'file-radar': 'ticksAll',
      'command-audit': 'ticksAll',
      'agent-collab': 'scopeMini',
      'tech-drawer': 'hb'
    };

    function ensureCardEl(id) {
      if (!st.cardEls[id]) {
        const sec = document.createElement('section');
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
        const ky = ['ov', tier, cardMode, Math.round(w / 20), Math.round(h / 16), st.fv, st.sv, st.spotlight, st.fsId, st.ledgerSig, getLang(), isLightTheme()].join('|');
        if (e._fspKey !== ky) {
          e._fspKey = ky;
          paintOverviewCard(e, w, h, cardMode);
        }
        return;
      }

      toggleCls(e, 'fsp-sum', cardMode === 'sum');
      toggleCls(e, 'fsp-fs', cardMode === 'fs');
      toggleCls(e, 'fsp-compact-tech', id === 'tech-drawer' && tier === 'S' && cardMode !== 'sum');

      // 请求明细与执行轨迹列表宽度拖动 DOM 复用保护：列档位与数据签名不变时不销毁重建列表 DOM
      if (id === 'request-cost' && cardMode !== 'sum') {
        const lv = ((tier === 'FS' && iw >= 900) || iw >= 940) ? 4 : (iw >= 700 ? 3 : (iw >= 550 ? 2 : (iw >= 420 ? 1 : 0)));
        const pulseH = tier === 'FS' ? 104 : (tier === 'XL' ? 52 : 0);
        const showFoot = tier === 'XL' || tier === 'FS';
        const reqSig = [lv, pulseH > 0, showFoot, iw < 440, st.fv, st.sv, st.spotlight, st.selReqNum, st.fsId, st.ledgerSig, getLang(), isLightTheme(), box.colIdx, box.rowLen, box.sp24].join('|');
        if (e._fspKey === reqSig) return;
        const tops = Array.from(e.querySelectorAll('.fsp-bd')).map((b) => b.scrollTop);
        e._fspKey = reqSig;
        st.listRebuildCount += 1;
        const mm = getMatchState();
        const ld = getLedger();
        const meta = (mm.macroOn ? `<span class="fsp-fc">${mm.parentReqs.size}/${ld.requests.length}</span> &nbsp;` : '') + buildReqHeaderLinks(iw < 440);
        const tbl = buildReqTableHtml(iw, tier);
        e.innerHTML = buildCardHead('request-cost', meta, tier)
          + (pulseH ? `<canvas class="fsp-strip" style="height:${pulseH}px" data-fsp-v="reqpulse"></canvas>` : '')
          + `<div class="fsp-bd">${tbl.html}</div>`
          + (showFoot ? buildReqSummaryFoot(iw) : '')
          + buildRzHandles('request-cost', cardMode);
        e.querySelectorAll('.fsp-bd').forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
        return;
      }

      const ky = [id, cardMode, tier, Math.round(w / 24), Math.round(h / 20), st.fv, st.sv, st.spotlight, st.selReqNum, st.tabs[id] || 0, st.openSummaryId, st.traceWinSec, st.fsId, st.ledgerSig, getLang(), isLightTheme(), box.colIdx, box.rowLen, box.sp24].join('|');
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
        html = `<button class="fsp-sumb" type="button" data-fsp-open="${escHtml(id)}" aria-expanded="${isOpen ? 'true' : 'false'}"><b>${escHtml(cardTitle(id))}</b><canvas class="fsp-mini" data-fsp-v="${escHtml(miniKind)}"></canvas><span>${escHtml(summaryBriefText(id))}</span><i>${isOpen ? '⌄' : '›'}</i></button>`;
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
        const winSec = st.traceWinSec || Math.max(90, Math.round((iw - 44) / 2));
        const zoomTabs = ((tier === 'L' || tier === 'XL' || tier === 'FS') && iw >= 400)
          ? `<span class="fsp-tabs">${[[0, tr('fsp.win.auto')], [120, '2m'], [480, '8m'], [1500, '25m']].map(([v, l]) => `<button type="button" data-fsp-trwin="${v}" class="${st.traceWinSec === v ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`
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
          if (tier === 'S') {
            extraTabs = `<span class="fsp-tabs">${[tr('fsp.tab.type'), tr('fsp.tab.model')].map((l, i) => `<button type="button" data-fsp-tab="${id}" data-fsp-ti="${i}" class="${(st.tabs[id] || 0) === i ? 'fsp-on' : ''}">${escHtml(l)}</button>`).join('')}</span>`;
          }
          meta = eff.hasAnyPriced ? `${formatUsd(eff.totalCostUSD, 2)} · ${tr('fsp.kpi.savedPrefix')} ${formatUsd(eff.cacheSavingsUSD, 2)}` : tr('fsp.unpriced');
        } else if (id === 'timing-speed') {
          meta = `${eff.ttftP50 != null ? `P50 ${eff.ttftP50.toFixed(1)}s` : '—'} · ${tr('fsp.noBrush')}`;
        } else if (id === 'context-inspector') {
          meta = ld.contextStructure.isEstimated ? tr('fsp.estimatedBadge') : tr('fsp.hostDbBadge');
        } else if (id === 'context-events') {
          meta = tr('fsp.brief.events', { n: ld.events.length, cmp: eff.compactionCount });
        } else if (id === 'file-radar') {
          const untested = ld.files.filter((f) => f.testStatus === 'untested').length;
          meta = untested > 0 ? `<span class="fsp-wa">${escHtml(tr('fsp.file.untestedN', { n: untested }))}</span>` : `${ld.files.length}`;
        } else if (id === 'command-audit') {
          meta = `${eff.failCmdCount ? `<span class="fsp-bad">${escHtml(tr('fsp.cmd.failN', { n: eff.failCmdCount }))}</span>` : `<span class="fsp-ok">${escHtml(tr('fsp.cmd.failN', { n: 0 }))}</span>`} / ${ld.commands.length}`;
        } else if (id === 'agent-collab') {
          meta = tr('fsp.brief.agents', { n: ld.agents.length, reqs: mm.on ? mm.reqs.size : ld.requests.length });
        } else if (id === 'tech-drawer') {
          const expAct = tier === 'S'
            ? `<span class="fsp-lk" data-fsp-techexp="1">${escHtml(tr('fsp.expand'))}</span>`
            : `<span class="fsp-lk" data-fsp-techexp="0">${escHtml(tr('fsp.collapse'))}</span>`;
          meta = `<canvas class="fsp-hb" data-fsp-v="hb"></canvas> ${escHtml(summaryBriefText('tech-drawer'))} · ${expAct}`;
        }
        html = buildCardHead(id, meta, tier, extraTabs) + renderSecondaryCardBody(id, iw, h, cardMode, tier);
      }

      html += buildRzHandles(id, cardMode);
      e.innerHTML = html;
      e.querySelectorAll('.fsp-bd').forEach((b, i) => { if (tops[i]) b.scrollTop = tops[i]; });
    }

    // ==================== 实时 Canvas 绘制引擎 ====================
    const drawText = (ctx, text, x, y, align = 'left', color) => {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(text, x, y);
    };

    const drawSelBox = (ctx, x1, x2, y0, bh, pal) => {
      if (x2 - x1 < 1.5) return;
      ctx.fillStyle = pal.selFill;
      ctx.fillRect(x1, y0, x2 - x1, bh);
      ctx.strokeStyle = pal.selStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x1) + 0.5, y0 + 0.5, Math.max(1, Math.round(x2 - x1) - 1), Math.max(1, bh - 1));
    };

    const drawBrushOverlay = (ctx, h, cv, y0, y1, pal) => {
      if (!st.brush.on || st.brush.cv !== cv || !st.brush.moved) return;
      const a = Math.min(st.brush.x0, st.brush.x1);
      const b = Math.max(st.brush.x0, st.brush.x1);
      ctx.fillStyle = pal.selFill;
      ctx.fillRect(a, y0, b - a, y1 - y0);
      ctx.strokeStyle = pal.selStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(a + 0.5, y0 + 0.5, Math.max(1, b - a - 1), Math.max(1, y1 - y0 - 1));
      if (h >= 14 && st.brush.lbl) {
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, st.brush.lbl, Math.min(cv.clientWidth - 56, Math.max(2, a + 3)), Math.max(9, y0 + 10), 'left', pal.tipText);
      }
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

    const DRAWERS = {
      ctxmap(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const limitK = Math.max(16, Math.round(ld.contextLimit / 1000));
        const usedK = ld.contextUsed / 1000;
        const threshK = ld.compactThreshold / 1000;
        const big = h >= 60;
        const med = h >= 22 && h < 60;
        const rows = big ? 8 : (med ? 2 : 1);
        const unit = Math.max(1, Math.round(limitK / (big ? 512 : (med ? 256 : 128))));
        const LW = big ? 44 : 0;
        const mw = Math.max(40, w - LW);
        const nCells = Math.max(8, Math.ceil(limitK / unit));
        const cols = Math.ceil(nCells / rows);
        const cw = mw / cols;
        const ch = h / rows;
        const gap = cw > 4 ? 1 : 0.5;
        const items = ld.contextStructure.items || [];
        const catRanges = [];
        let accK = 0;
        items.forEach((it, idx) => {
          const kVal = it.tokens / 1000;
          catRanges.push({ start: accK, end: accK + kVal, key: it.key, color: pal.cats[idx] || it.color });
          accK += kVal;
        });
        const catForK = (k) => {
          for (const cr of catRanges) if (k >= cr.start && k < cr.end) return cr;
          return catRanges[catRanges.length - 1] || { key: 'dialogue', color: pal.b };
        };

        if (big) {
          ctx.font = '8px "Cascadia Mono", Consolas, monospace';
          for (let r = 0; r < rows; r++) {
            const addr = Math.round(((r * limitK) / rows) * 1024);
            drawText(ctx, `0x${addr.toString(16).toUpperCase().padStart(5, '0')}`, 0, r * (h / rows) + 9, 'left', pal.sub);
          }
        }
        const mr = getScopeVal('mrange');
        const [mr0, mr1] = mr ? mr.split('-').map(Number) : [-1, -1];
        const ec = emk('cat');
        const H = st.hover.cv === cv ? st.hover : null;
        let hit = null;

        for (let i = 0; i < nCells; i++) {
          const r = Math.floor(i / cols);
          const q = i % cols;
          const X = LW + q * cw;
          const Y = r * ch;
          const k0 = i * unit;
          const k1 = k0 + unit;
          const inMr = Boolean(mr && k1 > mr0 && k0 < mr1);
          if (k0 < usedK) {
            const cat = catForK(k0);
            const dim = (ec && ec !== cat.key) || (mr && !inMr);
            ctx.fillStyle = hexToRgba(cat.color, dim ? 0.2 : 0.86);
            ctx.fillRect(X, Y, Math.max(0.6, cw - gap), Math.max(0.6, ch - gap));
          } else {
            ctx.fillStyle = pal.emptyCell;
            ctx.fillRect(X, Y, Math.max(0.6, cw - gap), Math.max(0.6, ch - gap));
          }
          if (inMr) {
            ctx.strokeStyle = pal.selStroke;
            ctx.lineWidth = 1;
            ctx.strokeRect(X, Y, Math.max(1, cw - gap), Math.max(1, ch - gap));
          }
          if (k0 <= threshK && k1 > threshK) {
            ctx.strokeStyle = pal.x;
            ctx.lineWidth = 1;
            ctx.strokeRect(X - 0.5, Y - 0.5, cw - gap + 1, ch - gap + 1);
          }
          if (H && H.x >= X && H.x < X + cw && H.y >= Y && H.y < Y + ch) {
            hit = { k0, k1, cat: k0 < usedK ? catForK(k0) : null };
          }
        }
        cv._brush = { kind: 'mem', x0: LW, pw: mw, limitK };
        cv._hit = hit?.cat ? `cat:${hit.cat.key}` : null;
        drawBrushOverlay(ctx, h, cv, 0, h, pal);
        if (hit && !(st.brush.on && st.brush.cv === cv)) {
          const lbl = hit.cat ? tr(`fsp.cat.${hit.cat.key}`) : tr('fsp.mem.free');
          drawTip(ctx, w, h, H.x, h / 2, [`${hit.k0}–${hit.k1}K · ${lbl}`], pal);
        }
      },

      trend(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const asc = ld.asc;
        const layered = cv.dataset.fspLayered === '1';
        const x0 = 54;
        const FW = w > 380 ? 74 : 0;
        const pw = Math.max(30, w - x0 - FW);
        const subH = h >= 210 ? 64 : 52;
        const H1 = Math.max(48, h - subH - 12);
        const yb = 6 + H1;
        const limitTok = Math.max(1000, ld.contextLimit);
        const Yc = (tok) => yb - clampNum(tok / limitTok, 0, 1) * H1;

        ctx.font = '10px "Cascadia Mono", Consolas, monospace';
        for (const [frac, lbl] of [[1, formatTokK(limitTok)], [0.5, formatTokK(limitTok * 0.5)], [0, '0']]) {
          const y = 6 + H1 * (1 - frac);
          ctx.strokeStyle = frac === 1 ? pal.gridStrong : pal.grid;
          ctx.setLineDash(frac === 1 ? [3, 3] : []);
          ctx.beginPath();
          ctx.moveTo(x0, y + 0.5);
          ctx.lineTo(w, y + 0.5);
          ctx.stroke();
          drawText(ctx, lbl, x0 - 5, y + 4, 'right', pal.sub);
        }
        ctx.setLineDash([]);
        const yT = Yc(ld.compactThreshold);
        ctx.strokeStyle = hexToRgba(pal.x, 0.65);
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, yT + 0.5);
        ctx.lineTo(w, yT + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!asc.length) {
          cv._brush = null;
          cv._hit = null;
          drawText(ctx, tr('fsp.emptyRequests'), x0 + pw / 2, yb / 2, 'center', pal.sub);
          return;
        }

        const n = asc.length;
        const per = Math.max(1, Math.ceil(n / Math.max(12, pw / 4.5)));
        const gN = Math.ceil(n / per);
        const stepPx = pw / gN;
        cv._brush = { kind: 'req', x0, pw, st: stepPx, per };
        cv._hit = null;
        drawReqBand(ctx, 4, h - 16, x0, stepPx, per, gN, pal);

        const mm = getMatchState();
        const ec = emk('cat');
        const H = st.hover.cv === cv ? st.hover : null;
        const hk = H && H.x > x0 && H.x < x0 + pw ? Math.floor((H.x - x0) / stepPx) : -1;
        const catItems = ld.contextStructure.items || [];
        const catSum = Math.max(1, catItems.reduce((a, x) => a + x.tokens, 0));

        const tY = yb + (subH >= 64 ? 24 : 20);
        const oY = yb + (subH >= 64 ? 46 : 40);
        const maxOut = Math.max(500, ...asc.map((r) => r.outputTokens));

        for (let k = 0; k < gN; k++) {
          const slice = asc.slice(k * per, k * per + per);
          const q = slice.reduce((best, r) => (r.contextTokens > best.contextTokens ? r : best), slice[0]);
          const xx = x0 + k * stepPx;
          const bw = Math.max(1.2, stepPx - 1.1);
          const hh = clampNum(q.contextTokens / limitTok, 0, 1) * H1;
          const hn = Math.max(1, clampNum(q.freshInputTokens / limitTok, 0, 1) * H1);
          const okk = !mm.on || slice.some((r) => mm.reqs.has(r.n));
          const alpha = okk ? 1 : 0.22;

          if ((st.selReqNum && slice.some((r) => r.n === st.selReqNum)) || k === hk) {
            ctx.fillStyle = pal.selFill;
            ctx.fillRect(xx - 1, 4, bw + 2, h - 16);
          }

          if (layered && catItems.length) {
            let curY = yb;
            catItems.forEach((ci, idx) => {
              const segH = hh * (ci.tokens / catSum);
              if (segH < 0.2) return;
              ctx.globalAlpha = alpha * (ec && ec !== ci.key ? 0.2 : 1);
              ctx.fillStyle = pal.cats[idx] || ci.color;
              ctx.fillRect(xx, curY - segH, bw, segH);
              curY -= segH;
            });
          } else {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = hexToRgba(pal.t, 0.85);
            ctx.fillRect(xx, yb - hh, bw, Math.max(0, hh - hn));
            ctx.fillStyle = pal.b;
            ctx.fillRect(xx, yb - hn, bw, hn);
          }

          ctx.globalAlpha = alpha;
          const ttH = q.ttftSec != null ? Math.min(subH >= 64 ? 20 : 16, q.ttftSec * 1.6) : 0;
          ctx.fillStyle = (q.ttftSec || 0) > 6 ? pal.a : pal.sub;
          if (ttH > 0) ctx.fillRect(xx, tY - ttH, bw, ttH);

          const oH = Math.min(subH >= 64 ? 18 : 14, (q.outputTokens / maxOut) * (subH >= 64 ? 18 : 14));
          const thH = q.outputTokens > 0 ? oH * (q.thinkingTokens / q.outputTokens) : 0;
          ctx.fillStyle = pal.sub;
          ctx.fillRect(xx, oY - oH, bw, Math.max(0, oH - thH));
          ctx.fillStyle = pal.p;
          if (thH > 0) ctx.fillRect(xx, oY - thH, bw, thH);
          ctx.globalAlpha = 1;
        }

        // 自动压缩跳变竖线标记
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

        // 右侧剩余步数预测区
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
            for (let i = 0; i < bars; i++) {
              const yy = Yc(Math.min(ld.compactThreshold, ld.contextUsed + avgGrow * (i + 1)));
              ctx.strokeStyle = hexToRgba(pal.t, 0.55);
              ctx.setLineDash([2, 2]);
              ctx.strokeRect(fx + 2 + i * bw + 0.5, yy + 0.5, Math.max(1, bw - 2), yb - yy);
            }
            ctx.setLineDash([]);
            drawText(ctx, remSteps > 60 ? '>60' : `≈${remSteps}`, fx + (FW - 4) / 2, Math.max(16, yT + 12), 'center', remSteps < 10 ? pal.a : pal.text);
          }
          drawText(ctx, tr('fsp.trend.predict'), fx + (FW - 4) / 2, yb - 2, 'center', pal.sub);
        }

        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, tr('fsp.col.ttft'), x0 - 5, tY - 2, 'right', pal.sub);
        drawText(ctx, tr('fsp.col.out'), x0 - 5, oY - 2, 'right', pal.sub);
        drawText(ctx, 'R1', x0, h - 2, 'left', pal.sub);
        drawText(ctx, `R${asc.length}`, x0 + pw, h - 2, 'right', pal.sub);

        if (hk >= 0 && hk < gN && !(st.brush.on && st.brush.cv === cv)) {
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
          drawTip(ctx, w, h, H.x, Math.min(H.y, H1 / 2), [
            `R${q.n} · S${q.stepIndex}`,
            `${tr('fsp.col.ctx')} ${formatTokK(q.contextTokens)} · +${formatTokK(q.freshInputTokens)}`,
            `${tr('fsp.col.ttft')} ${q.ttftSec != null ? `${q.ttftSec.toFixed(1)}s` : '—'} · ${tr('fsp.col.out')} ${q.outputTokens}`
          ], pal);
        }
        drawBrushOverlay(ctx, h, cv, 4, h - 13, pal);
      },

      reqpulse(ctx, w, h, cv, pal) {
        const asc = getLedger().asc;
        const x0 = 36;
        const pw = Math.max(24, w - x0 - 8);
        const mid = Math.floor(h * 0.48);
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, '$', x0 - 4, 10, 'right', pal.g);
        drawText(ctx, 's', x0 - 4, mid + 11, 'right', pal.a);
        ctx.fillStyle = pal.grid;
        ctx.fillRect(x0, mid, pw, 1);

        if (!asc.length) { cv._brush = null; cv._hit = null; return; }
        const per = Math.max(1, Math.ceil(asc.length / Math.max(10, pw / 4)));
        const gN = Math.ceil(asc.length / per);
        const stepPx = pw / gN;
        cv._brush = { kind: 'req', x0, pw, st: stepPx, per };
        cv._hit = null;
        drawReqBand(ctx, 1, h - 2, x0, stepPx, per, gN, pal);

        const mm = getMatchState();
        const mxC = Math.max(0.01, ...asc.map((r) => (r.isPriced && Number.isFinite(r.costUSD) ? r.costUSD : 0)));
        const mxD = Math.max(5, ...asc.map((r) => r.totalDurationSec || 0));
        const H = st.hover.cv === cv ? st.hover : null;
        const hk = H && H.x > x0 && H.x < x0 + pw ? Math.floor((H.x - x0) / stepPx) : -1;

        for (let k = 0; k < gN; k++) {
          const slice = asc.slice(k * per, k * per + per);
          const q = slice.reduce((best, r) => ((r.costUSD || 0) > (best.costUSD || 0) ? r : best), slice[0]);
          const xx = x0 + k * stepPx;
          const bw = Math.max(1.2, stepPx - 1);
          const okk = !mm.macroOn || slice.some((r) => mm.parentReqs.has(r.n));
          ctx.globalAlpha = okk ? 1 : 0.22;
          const ch = q.isPriced && Number.isFinite(q.costUSD) ? clampNum(q.costUSD / mxC, 0, 1) * (mid - 4) : 2;
          ctx.fillStyle = q.isFailed || q.cacheBreak ? pal.x : pal.g;
          ctx.fillRect(xx, mid - ch - 1, bw, ch);

          const tot = Math.max(0.1, q.totalDurationSec);
          const dh = clampNum(tot / mxD, 0, 1) * (h - mid - 4);
          const th = dh * ((q.ttftSec || 0) / tot);
          const oh = dh * (Math.max(0, (q.modelDurationSec || 0) - (q.ttftSec || 0)) / tot);
          ctx.fillStyle = pal.a;
          ctx.fillRect(xx, mid + 2, bw, th);
          ctx.fillStyle = pal.b;
          ctx.fillRect(xx, mid + 2 + th, bw, oh);
          ctx.fillStyle = pal.t;
          ctx.fillRect(xx, mid + 2 + th + oh, bw, Math.max(0, dh - th - oh));
          ctx.globalAlpha = 1;
        }
        if (hk >= 0 && hk < gN && !(st.brush.on && st.brush.cv === cv)) {
          const slice = asc.slice(hk * per, hk * per + per);
          const q = slice[slice.length - 1];
          cv._hit = `req:${q.n}`;
          drawTip(ctx, w, h, H.x, h / 2, [
            `R${q.n} · ${q.isPriced ? formatUsd(q.costUSD, 3) : tr('fsp.unpriced')}`,
            `${tr('fsp.col.dur')} ${q.totalDurationSec.toFixed(1)}s`
          ], pal);
        }
        drawBrushOverlay(ctx, h, cv, 1, h - 1, pal);
      },

      trace(ctx, w, h, cv, pal) {
        const ld = getLedger();
        const lanes = ['model', 'command', 'file', 'search', 'subagent', 'background'];
        const laneCols = [pal.b, pal.a, pal.t, pal.sub, pal.p, pal.sub];
        const x0 = 58;
        const RM = w > 360 ? 44 : 0;
        const pw = Math.max(40, w - x0 - RM);
        const win = st.traceWinSec || Math.max(90, Math.round(pw / 2));
        const pps = pw / win;
        const xe = x0 + pw;
        const laneH = Math.max(17, Math.floor((h - 24) / 6));
        const barH = Math.max(11, laneH - 5);
        const botY = laneH * 6;
        const H = st.hover.cv === cv ? st.hover : null;

        cv._brush = { kind: 'time', x0, pw, t0: -win, t1: 0 };
        ctx.font = '9.5px "Cascadia Mono", Consolas, monospace';
        lanes.forEach((ln, idx) => {
          drawText(ctx, tr(`fsp.lane.${ln}`), 0, barH + idx * laneH, 'left', pal.sub);
          ctx.fillStyle = pal.laneBg;
          ctx.fillRect(x0, 2 + idx * laneH, pw, barH);
        });
        drawTimeBand(ctx, botY, x0, pw, -win, 0, pal);

        const mm = getMatchState();
        const busy = [0, 0, 0, 0, 0, 0];
        let hit = null;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, 0, pw, h);
        ctx.clip();

        for (const s of ld.steps) {
          const laneIdx = Math.max(0, lanes.indexOf(s.lane));
          const startRel = s.relSec;
          const endRel = Math.min(0, s.relSec + Math.max(0.4, s.durationSec || 0.8));
          if (endRel < -win) continue;
          const x2 = xe + endRel * pps;
          const x1 = Math.max(x0, xe + startRel * pps);
          const okk = !mm.on || mm.steps.has(s.stepId);
          busy[laneIdx] += Math.min(endRel, 0) - Math.max(startRel, -win);
          ctx.globalAlpha = (laneIdx > 3 ? 0.78 : 1) * (okk ? 1 : 0.22);
          ctx.fillStyle = s.isFailed ? pal.x : laneCols[laneIdx];
          ctx.fillRect(x1, 2 + laneIdx * laneH, Math.max(2, x2 - x1), barH);
          ctx.globalAlpha = 1;
          if (x2 - x1 > 44) {
            ctx.font = '9px "Cascadia Mono", Consolas, monospace';
            drawText(ctx, s.summary.slice(0, 18), x1 + 3, barH - 1 + laneIdx * laneH, 'left', pal.barText);
          }
          if (H && H.x >= x1 && H.x <= x2 && H.y >= 2 + laneIdx * laneH && H.y <= 2 + laneIdx * laneH + barH) {
            hit = s;
          }
        }
        ctx.restore();

        ctx.fillStyle = hexToRgba(pal.b, 0.7);
        ctx.fillRect(xe - 1, 0, 1.5, botY);

        if (RM) {
          ctx.font = '9px "Cascadia Mono", Consolas, monospace';
          busy.forEach((v, i) => {
            const p = Math.min(100, (v / win) * 100);
            drawText(ctx, `${p.toFixed(0)}%`, w, barH + i * laneH, 'right', p > 50 ? pal.text : pal.sub);
            ctx.fillStyle = hexToRgba(laneCols[i], 0.6);
            ctx.fillRect(xe + 4, barH + 1 + i * laneH, ((RM - 6) * p) / 100, 1.8);
          });
        }
        ctx.font = '9px "Cascadia Mono", Consolas, monospace';
        drawText(ctx, `-${(win / 60).toFixed(1)}m`, x0, h - 3, 'left', pal.sub);
        drawText(ctx, tr('fsp.now'), xe, h - 3, 'right', pal.sub);

        cv._hit = hit ? `step:${hit.stepId}` : null;
        drawBrushOverlay(ctx, h, cv, 2, botY, pal);
        if (hit && !(st.brush.on && st.brush.cv === cv)) {
          drawTip(ctx, w, h, H.x, H.y, [
            `S${hit.stepId} · ${tr(`fsp.lane.${hit.lane}`)}`,
            hit.summary.slice(0, 36),
            hit.durationSec != null ? `${hit.durationSec.toFixed(1)}s` : '—'
          ], pal);
        }
      },

      wfall(ctx, w, h, cv, pal) {
        // 耗时瀑布明确不绑定拖选区间
        cv._brush = null;
        const pool = getMatchedReqs();
        const sm = h < 20;
        const rows = sm ? 3 : Math.max(4, Math.min(10, Math.floor(h / 7)));
        const list = pool.slice(0, rows).reverse();
        if (!list.length) { cv._hit = null; return; }
        const LW = sm ? 0 : 28;
        const pw = Math.max(20, w - LW - 4);
        const rh = h / list.length;
        const mx = Math.max(5, ...list.map((r) => r.totalDurationSec || 1));
        const H = st.hover.cv === cv ? st.hover : null;
        let hitIdx = -1;
        list.forEach((r, idx) => {
          const y = idx * rh + 1;
          const bh = Math.max(2, rh - 2);
          const ttW = ((r.ttftSec || 0) / mx) * pw;
          const outW = (Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0)) / mx) * pw;
          const tlW = ((r.toolDurationSec || 0) / mx) * pw;
          ctx.fillStyle = pal.a;
          ctx.fillRect(LW, y, ttW, bh);
          ctx.fillStyle = pal.b;
          ctx.fillRect(LW + ttW + 1, y, outW, bh);
          ctx.fillStyle = pal.t;
          ctx.fillRect(LW + ttW + outW + 2, y, tlW, bh);
          if (!sm && rh >= 7) {
            ctx.font = '8px "Cascadia Mono", Consolas, monospace';
            drawText(ctx, `R${r.n}`, 0, y + bh, 'left', pal.sub);
          }
          if (H && H.y >= idx * rh && H.y < (idx + 1) * rh) hitIdx = idx;
        });
        cv._hit = !sm && hitIdx >= 0 ? `req:${list[hitIdx].n}` : null;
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
          const hh = Math.max(2, (h - 2) * clampNum(Math.log10(1 + (s.durationSec || 0.5)) / 1.4, 0.1, 1));
          ctx.fillStyle = s.isFailed ? pal.x : (s.lane === 'model' ? pal.b : (s.lane === 'command' ? pal.a : pal.t));
          ctx.fillRect(xx, h - hh, sp - 1.5, hh);
        }
      },

      scopeMini(ctx, w, h, cv, pal) {
        cv._brush = null;
        cv._hit = null;
        const asc = getLedger().asc.slice(-24);
        if (asc.length < 2) return;
        const mx = Math.max(1, ...asc.map((r) => r.totalTokens));
        ctx.beginPath();
        asc.forEach((r, i) => {
          const x = (i / (asc.length - 1)) * w;
          const y = h - 2 - (r.totalTokens / mx) * (h - 4);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.strokeStyle = pal.t;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      },

      evlineMini(ctx, w, h, cv, pal) {
        cv._brush = null;
        cv._hit = null;
        const asc = getLedger().asc;
        if (asc.length < 2) return;
        const limit = Math.max(1000, getLedger().contextLimit);
        ctx.beginPath();
        asc.forEach((r, i) => {
          const x = (i / (asc.length - 1)) * w;
          const y = h - 2 - clampNum(r.contextTokens / limit, 0, 1) * (h - 4);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.strokeStyle = pal.a;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      },

      hb(ctx, w, h, cv, pal) {
        cv._brush = null;
        cv._hit = null;
        ctx.beginPath();
        const mid = h / 2;
        ctx.moveTo(0, mid);
        ctx.lineTo(w * 0.3, mid);
        ctx.lineTo(w * 0.42, 2);
        ctx.lineTo(w * 0.54, h - 2);
        ctx.lineTo(w * 0.66, mid);
        ctx.lineTo(w, mid);
        ctx.strokeStyle = pal.g;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    };

    for (let ki = 0; ki < 12; ki++) {
      DRAWERS[`kp${ki}`] = (ctx, w, h, cv, pal) => {
        const allowBrush = FSP_KPI_BRUSH_SET.has(ki);
        const ld = getLedger();
        const asc = ld.asc;
        const win = 120;
        cv._brush = allowBrush ? { kind: 'time', x0: 0, pw: w, t0: -win, t1: 0 } : null;
        cv._hit = null;
        if (allowBrush) drawTimeBand(ctx, h, 0, w, -win, 0, pal);
        if (asc.length < 2) {
          if (allowBrush) drawBrushOverlay(ctx, h, cv, 0, h, pal);
          return;
        }
        const vals = asc.slice(-30).map((r) => {
          if (ki === 0) return (r.contextTokens / Math.max(1, ld.contextLimit)) * 100;
          if (ki === 1) return Math.max(0, (ld.compactThreshold - r.contextTokens) / 1000);
          if (ki === 2) return r.costUSD || 0;
          if (ki === 3) return r.cacheHitPct ?? 0;
          if (ki === 4) return r.tps || 0;
          if (ki === 5) return r.flags.includes('anomaly') ? 1 : 0;
          if (ki === 6) return r.totalTokens / 1000;
          if (ki === 7) return r.totalDurationSec || 0;
          if (ki === 8) return r.ttftSec || 0;
          if (ki === 9) return r.outputTokens > 0 ? (r.thinkingTokens / r.outputTokens) * 100 : 0;
          if (ki === 10) return Math.abs(r.relSec);
          return r.isStreaming ? 1 : 0;
        });
        const lo = Math.min(...vals);
        const hi = Math.max(...vals, lo + 1e-4);
        const colList = [pal.a, pal.g, pal.g, pal.t, pal.b, pal.x, pal.t, pal.sub, pal.a, pal.p, pal.sub, pal.b];
        const col = colList[ki] || pal.b;
        ctx.beginPath();
        vals.forEach((v, i) => {
          const x = (i / (vals.length - 1)) * w;
          const y = h - 2 - ((v - lo) / (hi - lo)) * (h - 5);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.strokeStyle = hexToRgba(col, 0.9);
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(col, 0.14);
        ctx.fill();
        if (allowBrush) drawBrushOverlay(ctx, h, cv, 0, h, pal);
      };
    }

    function drawAllCanvases() {
      const root = qs('#fsp-root');
      if (!root) return;
      const pal = getPalette();
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
      const canvases = Array.from(root.querySelectorAll('canvas[data-fsp-v]'));
      for (const cv of canvases) {
        const rect = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 0, height: 0 };
        const rw = Math.round(rect.width || cv.clientWidth || 0);
        const rh = Math.round(rect.height || cv.clientHeight || 0);
        if (rw <= 0 || rh <= 0) continue;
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
        const fn = DRAWERS[cv.dataset.fspV];
        if (fn) fn(ctx, rw, rh, cv, pal);
        const curCursor = cv._brush ? 'crosshair' : (cv._hit ? 'pointer' : '');
        if (cv._fspCur !== curCursor) {
          cv._fspCur = curCursor;
          cv.style.cursor = curCursor;
        }
      }
    }

    function scheduleDraw() {
      if (st.disposed || st.rafId) return;
      if (typeof requestAnimationFrame === 'function') {
        st.rafId = requestAnimationFrame(() => {
          st.rafId = 0;
          drawAllCanvases();
        });
      } else {
        drawAllCanvases();
      }
    }

    // ==================== 顶部控制区、搜索索引、客制化配置器与详情抽屉 ====================
    function renderPresetBar() {
      const pb = qs('#fsp-pbar');
      if (!pb) return;
      const allPresets = [...Object.values(FULL_PANEL_BUILTIN_PRESETS), ...st.customPresets];
      const visCnt = st.cardsCfg.filter((c) => c.vis).length;
      let html = `<span class="fsp-plbl">${escHtml(tr('fsp.preset.label'))}</span>`;
      for (const p of allPresets) {
        const act = st.presetId === p.id;
        const cnt = act ? visCnt : (p.items?.length || 0);
        const pName = p.nameKey ? tr(p.nameKey) : p.name;
        const pDesc = p.descKey ? tr(p.descKey) : (p.desc || '');
        html += `<button class="fsp-pbtn${act ? ' fsp-on' : ''}" type="button" data-fsp-preset="${escHtml(p.id)}" title="${escHtml(pDesc)}">`
          + `${escHtml(pName)}<span class="fsp-cntbadge">${cnt}</span>`
          + (act && st.modified ? '<i class="fsp-moddot"></i>' : '')
          + (!p.builtin ? `<span class="fsp-px" data-fsp-delpreset="${escHtml(p.id)}" title="${escHtml(tr('fsp.preset.delTip'))}">×</span>` : '')
          + '</button>';
      }
      if (st.modified) {
        html += `<button class="fsp-gbtn" type="button" data-fsp-act="resetpreset">${escHtml(tr('fsp.preset.reset'))}</button>`;
      }
      html += '<span class="fsp-psp"></span>';
      html += `<button class="fsp-cbtn${st.custOpen ? ' fsp-on' : ''}" type="button" data-fsp-act="opencust">${escHtml(tr('fsp.cust.btn', { n: visCnt, total: FULL_PANEL_CARD_META.length }))}</button>`;
      html += `<button class="fsp-gbtn" type="button" data-fsp-act="toggleguide">${escHtml(st.guideHidden ? tr('fsp.guide.openBtn') : tr('fsp.guide.hideBtn'))}</button>`;
      pb.innerHTML = html;
    }

    function renderGuideBar() {
      const g = qs('#fsp-guide');
      if (!g) return;
      toggleCls(g, 'fsp-hide', Boolean(st.guideHidden));
      g.innerHTML = `<span class="fsp-gt">${escHtml(tr('fsp.guide.text'))}</span>`
        + `<button type="button" data-fsp-act="try3">${escHtml(tr('fsp.guide.try3'))}</button>`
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
        + FULL_PANEL_CARD_META.map((m) => `<button type="button" class="fsp-fspill${st.fsId === m.id ? ' fsp-on' : ''}" data-fsp-fsgo="${escHtml(m.id)}">${escHtml(tr(m.titleKey))}</button>`).join('')
        + `<span class="fsp-fstag">${escHtml(tr('fsp.fs.specTag'))}</span>`;
    }

    function renderFilterBar() {
      const fb = qs('#fsp-fb');
      if (!fb) return;
      const sc = fb.querySelector('.fsp-scopes');
      const cntEl = fb.querySelector('.fsp-cnt');
      const qInp = qs('#fsp-q');
      if (qInp) qInp.placeholder = tr('fsp.search.placeholder');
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
        turn: 'fsp.col.turn'
      };
      const sortStr = sortEntries.map(([, s]) => {
        const lk = sortColLabelMap[s.col];
        const colDisp = lk ? tr(lk) : s.col;
        return `${colDisp}${s.dir === 'desc' ? '▼' : '▲'}`;
      }).join(' ');
      const spotBtn = `<button type="button" class="fsp-spotbtn${st.spotlight ? ' fsp-on' : ''}" data-fsp-fb="spot" title="${escHtml(tr('fsp.spotlight.tip'))}">${escHtml(tr('fsp.spotlight.btn'))}</button>`;
      const hasAny = Boolean(st.winScope || st.chain.length || st.extras.length);

      let pathHtml = '';
      if (hasAny) {
        pathHtml = `<span class="fsp-droot" data-fsp-fb="root">${escHtml(tr('fsp.all'))}</span>`;
        if (st.winScope) {
          pathHtml += `<span class="fsp-dsep">›</span><span class="fsp-wchip" data-fsp-fb="winopen"><i>◷ ${escHtml(kindLabel(st.winScope.k))}</i><b>${escHtml(formatScopeLabel(st.winScope))}</b><span class="fsp-x" data-fsp-fb="winrm">×</span></span>`;
        }
        st.chain.forEach((c, idx) => {
          const isCur = idx === st.chain.length - 1;
          pathHtml += `<span class="fsp-dsep">›</span><span class="fsp-dnode${isCur ? ' fsp-cur' : ''}" data-fsp-fb="chto:${idx}"><i>${idx + 1}·${escHtml(kindLabel(c.k))}</i>${escHtml(formatScopeLabel(c))}<span class="fsp-x" data-fsp-fb="chrm:${idx}">×</span></span>`;
        });
        st.extras.forEach((c, idx) => {
          pathHtml += `<span class="fsp-dsep">+</span><span class="fsp-dnode fsp-ext" data-fsp-fb="exrm:${idx}"><i>${escHtml(kindLabel(c.k))}</i>${escHtml(formatScopeLabel(c))}<span class="fsp-x">×</span></span>`;
        });
      }

      const sortBtn = sortStr ? `<button type="button" class="fsp-spill" data-fsp-fb="clrsort">${escHtml(tr('fsp.sortPill', { s: sortStr }))} ×</button>` : '';
      const rstBtn = hasAny ? `<button type="button" class="fsp-fbtn" data-fsp-fb="root">${escHtml(tr('fsp.reset'))}</button>` : '';
      const drBtn = (st.chain.length || st.winScope) ? `<button type="button" class="fsp-fbtn fsp-dbtn" data-fsp-fb="dr">${escHtml(tr('fsp.drawer.btn'))} ${st.drawerOpen ? '▾' : '▸'}</button>` : '';
      sc.innerHTML = spotBtn + ((pathHtml || sortBtn)
        ? (pathHtml + sortBtn + rstBtn + drBtn)
        : `<span class="fsp-mu">${escHtml(tr('fsp.fb.idleHint'))}</span>`);

      const nar = (fb.clientWidth || 600) < 560;
      cntEl.innerHTML = mm.on
        ? (nar ? `<b>${mm.reqs.size}</b>R·<b>${mm.steps.size}</b>S` : `${escHtml(tr('fsp.fb.linked'))} <b>${mm.reqs.size}</b>/${ld.requests.length} R · <b>${mm.steps.size}</b> S`)
        : (nar ? `${ld.requests.length}R·${ld.steps.length}S` : `${ld.requests.length} R · ${ld.steps.length} S · ${ld.files.length} F`);
    }

    function renderCustPopover() {
      const pop = qs('#fsp-custpop');
      if (!pop) return;
      toggleCls(pop, 'fsp-on', Boolean(st.custOpen));
      if (!st.custOpen) return;
      const btn = qs('#fsp-pbar .fsp-cbtn');
      if (btn && typeof btn.getBoundingClientRect === 'function') {
        const r = btn.getBoundingClientRect();
        const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
        pop.style.top = `${Math.max(8, r.bottom + 5)}px`;
        pop.style.left = `${Math.max(8, Math.min(vw - 444, r.right - 434))}px`;
      }
      const spOpts = [[6, '1/4'], [8, '1/3'], [12, '1/2'], [14, '7/12'], [16, '2/3'], [24, tr('fsp.cust.fullWidth')]];
      let html = `<div class="fsp-chd"><b>${escHtml(tr('fsp.cust.title'))}</b><button type="button" class="fsp-gbtn" data-fsp-act="closecust">${escHtml(tr('fsp.close'))} ×</button></div>`;
      html += `<div class="fsp-csub">${escHtml(tr('fsp.cust.desc'))}</div><div class="fsp-clist">`;
      st.cardsCfg.forEach((c, idx) => {
        const effSp = st.lastBoxes[c.id]?.sp24 || c.span24;
        html += `<div class="fsp-crow${c.vis ? '' : ' fsp-off'}"><label><input type="checkbox" data-fsp-ctog="${escHtml(c.id)}"${c.vis ? ' checked' : ''}><b>${escHtml(cardTitle(c.id))}</b></label>`
          + `<div class="fsp-spans">${spOpts.map(([v, l]) => `<button type="button" class="fsp-spb${c.vis && Math.abs(effSp - v) <= 1 ? ' fsp-on' : ''}" data-fsp-cspan="${escHtml(c.id)}:${v}">${escHtml(l)}</button>`).join('')}</div>`
          + `<button type="button" class="fsp-mvb" data-fsp-cmv="${idx}:-1">↑</button><button type="button" class="fsp-mvb" data-fsp-cmv="${idx}:1">↓</button></div>`;
      });
      html += `</div><div class="fsp-csave"><input id="fsp-cpname" type="text" placeholder="${escHtml(tr('fsp.cust.savePh'))}" maxlength="32"><button type="button" data-fsp-act="savepreset">${escHtml(tr('fsp.cust.saveBtn'))}</button></div>`;
      html += `<div class="fsp-cacts"><button type="button" data-fsp-act="selall12">${escHtml(tr('fsp.cust.all12'))}</button><button type="button" data-fsp-act="only3">${escHtml(tr('fsp.cust.only3'))}</button><button type="button" data-fsp-act="resetpreset">${escHtml(tr('fsp.preset.reset'))}</button></div>`;
      pop.innerHTML = html;
    }

    const QCAT_KEYS = ['all', 'prompt', 'skill', 'file', 'cmd', 'ev', 'req'];

    function buildSearchIndex(q, cat = 'all') {
      const ld = getLedger();
      const lq = String(q || '').trim().toLowerCase();
      const out = [];
      const add = (grp, tag, title, meta, f) => {
        if (cat !== 'all' && cat !== grp) return;
        if (lq && !`${tag} ${title} ${meta}`.toLowerCase().includes(lq)) return;
        out.push({ grp, tag, title, meta, f });
      };
      for (const p of ld.prompts) {
        add('prompt', p.id, p.title, p.reqStart != null ? `R${p.reqStart}–R${p.reqEnd}` : '', `prompt:${p.id}`);
      }
      for (const x of (ld.contextStructure.injectedItems || [])) {
        add('skill', x.kind, x.name, formatTokK(x.tokens), `cat:${x.category || 'skills'}`);
      }
      for (const ag of ld.agents) {
        add('skill', tr('fsp.col.agent'), ag.isMain ? tr('fsp.agentMain') : ag.name, `${ag.reqCount} R`, `agent:${ag.name}`);
      }
      for (const f of ld.files) {
        add('file', tr('fsp.col.file'), f.basename, `+${f.addedLines} -${f.removedLines} · ${tr(`fsp.fileTest.${f.testStatus}`)}`, `file:${f.basename}`);
      }
      const seenCmd = new Set();
      for (const c of ld.commands) {
        if (seenCmd.has(c.command)) continue;
        seenCmd.add(c.command);
        add('cmd', tr('fsp.col.command'), c.command, c.durationSec != null ? `${c.durationSec.toFixed(1)}s` : tr(`fsp.status.${c.status === 'unknown' ? 'unknownExit' : c.status}`), `cmd:${c.command}`);
      }
      for (const ev of ld.events) {
        add('ev', tr('fsp.col.event'), `${ev.stepIndex != null ? `S${ev.stepIndex} ` : ''}${ev.summary}`, ev.deltaTokens ? formatTokK(ev.deltaTokens) : '', ev.stepIndex != null ? `step:${ev.stepIndex}` : `ev:${ev.type}`);
      }
      for (const r of (lq ? ld.requests : ld.requests.slice(0, 12))) {
        add('req', tr('fsp.col.req'), `R${r.n} (S${r.stepIndex} · ${r.modelShort})`, `${formatTokK(r.contextTokens)} · ${r.ttftSec != null ? `${r.ttftSec.toFixed(1)}s` : '—'}`, `req:${r.n}`);
      }
      if (lq) {
        for (const s of ld.steps.slice(0, 60)) {
          add('req', tr('fsp.col.step'), `S${s.stepId} ${s.summary}`, `R${s.reqNum || '—'} · ${tr(`fsp.lane.${s.lane}`)}`, `step:${s.stepId}`);
        }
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

    function renderSearchPop(forceOpen = false) {
      const pop = qs('#fsp-qpop');
      const box = qs('#fsp-qbox');
      if (!pop || !box) return;
      toggleCls(box, 'fsp-has', Boolean(st.qStr));
      if (!forceOpen && !pop.classList.contains('fsp-on')) return;
      if (typeof box.getBoundingClientRect === 'function') {
        const r = box.getBoundingClientRect();
        const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
        pop.style.left = `${Math.max(8, Math.min(vw - 460, r.left))}px`;
        pop.style.top = `${r.bottom + 4}px`;
      }
      const items = buildSearchIndex(st.qStr, st.qCat);
      if (st.qAct >= items.length) st.qAct = Math.max(0, items.length - 1);
      let html = `<div class="fsp-qcats">${QCAT_KEYS.map((ck) => `<span class="fsp-qcat${st.qCat === ck ? ' fsp-on' : ''}" data-fsp-qcat="${ck}">${escHtml(tr(`fsp.search.cat.${ck}`))}</span>`).join('')}</div>`;
      const grouped = new Map();
      items.forEach((it, idx) => {
        if (!grouped.has(it.grp)) grouped.set(it.grp, []);
        grouped.get(it.grp).push({ ...it, idx });
      });
      for (const [gk, arr] of grouped.entries()) {
        html += `<div class="fsp-qsec">${escHtml(tr(`fsp.search.cat.${gk}`))} (${arr.length})</div>`;
        html += arr.map((x) => `<div class="fsp-qi${x.idx === st.qAct ? ' fsp-act' : ''}" data-fsp-qi="${escHtml(x.f)}"><span class="fsp-qtag">${escHtml(x.tag)}</span><span class="fsp-qn">${highlightMatch(x.title, st.qStr)}</span><span class="fsp-qm">${highlightMatch(x.meta, st.qStr)}</span></div>`).join('');
      }
      if (!items.length && st.qStr.trim()) {
        html += `<div class="fsp-qi fsp-act" data-fsp-qi="q:${escHtml(st.qStr.trim())}"><span class="fsp-qtag">${escHtml(tr('fsp.search.fullText'))}</span><span class="fsp-qn">${escHtml(st.qStr.trim())}</span><span class="fsp-qm">Enter</span></div>`;
      }
      html += `<div class="fsp-qfoot"><span>${escHtml(tr('fsp.search.footHint'))}</span><span>Esc</span></div>`;
      pop.innerHTML = html;
      pop.classList.add('fsp-on');
    }

    function buildDrawerDetailHtml(node) {
      const ld = getLedger();
      const kv = (pairs) => `<div class="fsp-kv">${pairs.map(([k, v, f, cls]) => `<div${f ? ` data-fsp-f="${escHtml(f)}"` : ''}><span>${escHtml(k)}</span><b class="${cls || ''}">${v}</b></div>`).join('')}</div>`;
      if (node.k === 'req') {
        const r = reqByNum(node.v);
        if (!r) return `<p class="fsp-mu">${escHtml(tr('fsp.emptyRequests'))}</p>`;
        const x = rxOf(r.n);
        const pool = getParentReqs();
        const idx = pool.indexOf(r);
        const pv = pool[idx + 1];
        const nx = pool[idx - 1];
        const totD = Math.max(0.1, r.totalDurationSec);
        const outD = Math.max(0, (r.modelDurationSec || 0) - (r.ttftSec || 0));
        let html = `<div class="fsp-dt"><b>R${r.n}</b><span class="fsp-mu">S${r.stepIndex} · ${escHtml(formatClock(r.timestampMs))} · ${escHtml(r.model)}</span><span class="fsp-nav">${pv ? `<span class="fsp-lk" data-fsp-f="req:${pv.n}" data-fsp-sib="1">‹ R${pv.n}</span>` : ''} ${nx ? `<span class="fsp-lk" data-fsp-f="req:${nx.n}" data-fsp-sib="1">R${nx.n} ›</span>` : ''}</span></div>`;
        html += kv([
          [tr('fsp.col.ctx'), escHtml(formatTokK(r.contextTokens)), 'cat:all'],
          [tr('fsp.col.fresh'), escHtml(formatTokK(r.freshInputTokens)), 'tok:fresh'],
          [tr('fsp.col.cache'), escHtml(formatTokK(r.cacheReadTokens)), 'tok:cache'],
          [tr('fsp.col.hit'), r.cacheHitPct != null ? `${r.cacheHitPct.toFixed(1)}%` : '—', 'flag:low_cache', r.cacheHitPct != null && r.cacheHitPct < 60 ? 'fsp-bad' : ''],
          [tr('fsp.col.out'), r.outputTokens.toLocaleString('en'), 'tok:out'],
          [tr('fsp.col.thinking'), r.thinkingTokens.toLocaleString('en'), 'tok:thinking'],
          [tr('fsp.col.ttft'), r.ttftSec != null ? `${r.ttftSec.toFixed(1)}s` : '—', 'phase:ttft', (r.ttftSec || 0) > 6 ? 'fsp-wa' : ''],
          ['t/s', r.tps != null ? String(Math.round(r.tps)) : '—', 'phase:out'],
          [tr('fsp.col.cost'), r.isPriced ? escHtml(formatUsd(r.costUSD, 4)) : escHtml(tr('fsp.unpriced')), 'tok:cost']
        ]);
        html += `<h4>${escHtml(tr('fsp.drawer.phaseBar'))} (${r.totalDurationSec.toFixed(1)}s)</h4>`
          + `<div class="fsp-ph"><span data-fsp-f="phase:ttft" style="flex:${Math.max(r.ttftSec || 0, 0.01)};background:var(--fsp-a)">${r.ttftSec ? `${r.ttftSec.toFixed(1)}s` : ''}</span><span data-fsp-f="phase:out" style="flex:${Math.max(outD, 0.01)};background:var(--fsp-b)">${outD > 0.1 ? `${outD.toFixed(1)}s` : ''}</span><span data-fsp-f="phase:tool" style="flex:${Math.max(r.toolDurationSec, 0.01)};background:var(--fsp-t)">${r.toolDurationSec > 0 ? `${r.toolDurationSec.toFixed(1)}s` : ''}</span></div>`;
        if (pv) {
          const dCtx = r.contextTokens - pv.contextTokens;
          html += `<h4>${escHtml(tr('fsp.drawer.comparePrev', { n: pv.n }))}</h4><div class="fsp-cmp"><span>${escHtml(tr('fsp.col.ctx'))}: ${dCtx >= 0 ? '+' : ''}${formatTokK(dCtx)}</span><span>${escHtml(tr('fsp.col.out'))}: ${r.outputTokens - pv.outputTokens >= 0 ? '+' : ''}${r.outputTokens - pv.outputTokens}</span></div>`;
        }
        html += `<h4>${escHtml(tr('fsp.drawer.stepsInReq', { n: x.steps.length }))}</h4>`
          + renderSortableTable({
            tableId: 'dr_reqs',
            cls: 'fsp-li',
            columns: [
              { key: 'step', label: tr('fsp.col.step') },
              { key: 'summary', label: tr('fsp.col.content') },
              { key: 'dur', label: tr('fsp.col.dur') }
            ],
            rows: x.steps.slice(0, 30).map((s) => ({
              f: `step:${s.stepId}`,
              warn: s.isFailed,
              cells: [`S${s.stepId}`, escHtml(s.summary), s.durationSec != null ? `${s.durationSec.toFixed(1)}s` : '—'],
              sv: [s.stepId, s.summary, s.durationSec ?? -1]
            })),
            emptyText: tr('fsp.emptySteps')
          });
        return html;
      }

      if (node.k === 'step') {
        const s = stepById(node.v);
        if (!s) return `<p class="fsp-mu">${escHtml(tr('fsp.emptySteps'))}</p>`;
        const exitDisp = (s.lane === 'command' || s.lane === 'background')
          ? (s.exitCode != null ? String(s.exitCode) : tr(`fsp.status.${s.status === 'unknown' ? 'unknownExit' : s.status}`))
          : '—';
        return `<div class="fsp-dt"><b>S${s.stepId}</b><span class="fsp-mu">${escHtml(formatClock(s.startMs))} · ${escHtml(s.opName)}</span></div>`
          + `<pre class="fsp-code">${escHtml(s.summary)}</pre>`
          + kv([
            [tr('fsp.col.dur'), s.durationSec != null ? `${s.isEstimated ? tr('fsp.approxPrefix') : ''}${s.durationSec.toFixed(1)}s` : '—'],
            [tr('fsp.col.req'), s.reqNum != null ? `R${s.reqNum}` : '—', s.reqNum != null ? `req:${s.reqNum}` : ''],
            [tr('fsp.col.exit'), escHtml(exitDisp), s.isFailed ? 'flag:failed' : '', s.isFailed ? 'fsp-bad' : '']
          ]);
      }

      // 通用聚合抽屉视图（区间、提示词、文件、命令、分类、标记等）
      const eff = getEffectiveStats();
      const rs = getMatchedReqs();
      const sts = getMatchedSteps();
      let html = `<div class="fsp-dt"><b>${escHtml(formatScopeLabel(node))}</b><span class="fsp-mu">${rs.length} R · ${sts.length} S</span></div>`;
      html += kv([
        [tr('fsp.col.req'), String(eff.reqCount)],
        [tr('fsp.col.tokens'), escHtml(formatTokM(eff.totalTokens))],
        [tr('fsp.col.cost'), eff.hasAnyPriced ? escHtml(formatUsd(eff.totalCostUSD, 3)) : escHtml(tr('fsp.unpriced'))],
        [tr('fsp.col.hit'), eff.cacheHitPct != null ? `${eff.cacheHitPct.toFixed(1)}%` : '—'],
        [tr('fsp.col.ttft'), eff.ttftP50 != null ? `${eff.ttftP50.toFixed(1)}s` : '—'],
        [tr('fsp.kpi.anomaly'), String(eff.anomalyCount), 'flag:anomaly', eff.anomalyCount > 0 ? 'fsp-bad' : '']
      ]);
      if (node.k === 'cat' || node.k === 'mrange') {
        html += `<h4>${escHtml(tr('fsp.ov.ctxAudit'))}</h4>`
          + renderSortableTable({
            tableId: 'dr_cat',
            columns: [
              { key: 'cat', label: tr('fsp.col.category') },
              { key: 'tokens', label: tr('fsp.col.used') },
              { key: 'pct', label: tr('fsp.col.share') }
            ],
            rows: (ld.contextStructure.items || []).map((it) => ({
              f: `cat:${it.key}`,
              cells: [`<i class="fsp-dot" style="background:${it.color}"></i>${escHtml(tr(`fsp.cat.${it.key}`))}`, formatTokK(it.tokens), `${it.pct.toFixed(1)}%`],
              sv: [it.key, it.tokens, it.pct]
            }))
          });
      }
      html += `<h4>${escHtml(tr('fsp.drawer.matchedSteps', { n: sts.length }))}</h4>`
        + renderSortableTable({
          tableId: 'dr_s',
          cls: 'fsp-li',
          columns: [
            { key: 'step', label: tr('fsp.col.step') },
            { key: 'summary', label: tr('fsp.col.content') },
            { key: 'dur', label: tr('fsp.col.dur') }
          ],
          rows: sts.slice(0, 30).map((s) => ({
            f: `step:${s.stepId}`,
            warn: s.isFailed,
            cells: [`S${s.stepId}`, escHtml(s.summary), s.durationSec != null ? `${s.durationSec.toFixed(1)}s` : '—'],
            sv: [s.stepId, s.summary, s.durationSec ?? -1]
          })),
          emptyText: tr('fsp.emptySteps')
        });
      return html;
    }

    function renderDrawer() {
      const dr = qs('#fsp-drawer');
      if (!dr) return;
      const focus = activeFocusNode();
      const on = Boolean(st.drawerOpen && focus);
      const panelEl = getPanelEl();
      const hostW = (panelEl?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 800));
      const canDock = on && hostW >= 1080;
      toggleCls(dr, 'fsp-on', on);
      toggleCls(dr, 'fsp-dock', canDock);
      toggleCls(dr, 'fsp-float', on && !canDock);
      if (!on) return;

      const tCid = FSP_TARGET_CARD_OF[focus.k];
      const targetCfg = tCid ? st.cardsCfg.find((c) => c.id === tCid) : null;
      const cardHidden = !st.fsId && Boolean(tCid) && (!targetCfg || targetCfg.vis === false || !st.lastBoxes[tCid]);
      const canIso = focus.k === 'req' || focus.k === 'step';
      const depthLbl = st.chain.length
        ? tr('fsp.drawer.depthN', { n: st.chain.length, kind: kindLabel(focus.k) })
        : `${tr('fsp.drawer.slice')} · ${kindLabel(focus.k)}`;

      const dh = dr.querySelector('.fsp-dh');
      const dmode = dr.querySelector('.fsp-dmode');
      const dcrumb = dr.querySelector('.fsp-dcrumb');
      const db = dr.querySelector('.fsp-db');
      if (dh) {
        dh.innerHTML = `<span class="fsp-mu">${escHtml(depthLbl)}</span><b>${escHtml(formatScopeLabel(focus))}</b><span class="fsp-dsp"></span>`
          + (canIso ? `<button type="button" class="fsp-pin${st.isolate ? ' fsp-on' : ''}" data-fsp-fb="iso">${escHtml(st.isolate ? tr('fsp.drawer.isolated') : tr('fsp.drawer.isolate'))}</button>` : '')
          + (st.chain.length > 1 ? `<button type="button" data-fsp-fb="up">${escHtml(tr('fsp.drawer.up'))}</button>` : '')
          + '<button type="button" data-fsp-fb="close">×</button>';
      }
      if (dmode) {
        const mm = getMatchState();
        dmode.textContent = mm.on ? tr('fsp.drawer.linkedMode', { r: mm.reqs.size, s: mm.steps.size }) : tr('fsp.drawer.inspectMode');
      }
      if (dcrumb) {
        dcrumb.innerHTML = `<span class="fsp-dc" data-fsp-fb="root">${escHtml(tr('fsp.all'))}</span>`
          + (st.winScope ? `<span class="fsp-mu">›</span><span class="fsp-dc${!st.chain.length ? ' fsp-cur' : ''}" data-fsp-fb="winonly">◷ ${escHtml(formatScopeLabel(st.winScope))}</span>` : '')
          + st.chain.map((x, i) => `<span class="fsp-mu">›</span><span class="fsp-dc${i === st.chain.length - 1 ? ' fsp-cur' : ''}" data-fsp-fb="chto:${i}">${i + 1}.${escHtml(kindLabel(x.k))} ${escHtml(formatScopeLabel(x))}</span>`).join('');
      }
      if (db) {
        const prevScroll = db.scrollTop;
        const hiddenBanner = cardHidden
          ? `<div class="fsp-hcard-tip"><span>${escHtml(tr('fsp.drawer.hiddenCardTip', { card: cardTitle(tCid) }))}</span><span class="fsp-hacts"><button type="button" data-fsp-showcard="${escHtml(tCid)}">${escHtml(tr('fsp.drawer.expandOnPanel'))}</button><button type="button" data-fsp-fs="${escHtml(tCid)}">${escHtml(tr('fsp.drawer.openFs'))}</button></span></div>`
          : '';
        db.innerHTML = hiddenBanner + buildDrawerDetailHtml(focus);
        db.scrollTop = prevScroll;
      }
    }

    // ==================== 核心交互动作 ====================
    function notifyChanged() {
      st.fv += 1;
      const reqNode = [...st.chain].reverse().find((c) => c.k === 'req');
      const stepNode = [...st.chain].reverse().find((c) => c.k === 'step');
      st.selReqNum = reqNode ? Number(reqNode.v) : (stepNode ? (stepById(stepNode.v)?.reqNum ?? null) : null);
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
        const col = k === 'tok' ? (v === 'total' ? 'cache' : v) : (v === 'out' ? 'tps' : v);
        toggleSort('req', col, 'desc');
      }
      if (shift && !fromDrawer) {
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
            c.span24 = clampNum(Math.round((bx.w / totalW) * 24), 6, 24);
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
      const panelEl = getPanelEl();
      if (panelEl) panelEl.scrollTop = 0;
      renderFsBar();
      renderPresetBar();
      renderCustPopover();
      layout(false);
      if (persist) persistLayout(true);
    }

    function setFullscreen(id) {
      const panelEl = getPanelEl();
      if (!id || id === st.fsId) {
        st.fsId = null;
        renderFsBar();
        layout(false);
        if (panelEl) panelEl.scrollTop = st.preFsScroll;
      } else {
        if (!st.fsId && panelEl) st.preFsScroll = panelEl.scrollTop;
        st.fsId = id;
        if (panelEl) panelEl.scrollTop = 0;
        renderFsBar();
        layout(false);
      }
      renderDrawer();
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
    function layout(forceContent = false, _repass = false) {
      const root = qs('#fsp-root');
      const grid = qs('#fsp-grid');
      const stage = qs('#fsp-stage');
      if (!root || !grid) return null;
      const panelEl = getPanelEl();
      const scopeBar = qs('#ctx-scope-bar');
      const tabsBar = qs('#ctx-tabs-bar');
      const topChrome = qs('#fsp-topchrome');
      const hdrBar = panelEl?.querySelector?.('.panel-header-bar');

      const drawerDocked = qs('#fsp-drawer')?.classList?.contains('fsp-dock') ? 416 : 0;
      const stageW = stage?.clientWidth || panelEl?.clientWidth || root.clientWidth || 420;
      const rawGridW = grid.clientWidth || 0;
      const contentW = Math.max(260, rawGridW > 0 ? rawGridW : (stageW - drawerDocked - 20));
      const panelH = panelEl?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight - 60 : 720);
      const overheadH = (hdrBar?.offsetHeight || 0) + (tabsBar?.offsetHeight || 0)
        + (scopeBar && !scopeBar.hidden ? (scopeBar.offsetHeight || 0) : 0)
        + (topChrome?.offsetHeight || 62) + 22;
      const availH = Math.max(320, panelH - overheadH);

      const ld = getLedger();
      const agentCfg = st.cardsCfg.find((c) => c.id === 'agent-collab');
      const explicitAgentVis = Boolean(st.modified && agentCfg?.vis);

      // 记录换档视线锚点
      let anchor = null;
      const nextTierPreview = pickPanoramaTier(contentW, st.curTier);
      if (st.curTier && nextTierPreview !== st.curTier && panelEl && panelEl.scrollTop > 0) {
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

      st.curTier = res.tier;
      st.lastBoxes = res.boxes;
      st.lastPanWs = res.panColWidths;
      root.setAttribute('data-fsp-tier', res.tier);
      root.setAttribute('data-fsp-active-preset', st.presetId);
      root.setAttribute('dir', isRtl() ? 'rtl' : 'ltr');

      const used = new Set();
      for (const [id, box] of Object.entries(res.boxes)) {
        const elCard = ensureCardEl(id);
        used.add(id);
        elCard.style.left = `${box.x}px`;
        elCard.style.top = `${box.y}px`;
        elCard.style.width = `${box.w}px`;
        elCard.style.height = `${box.h}px`;
        elCard.style.display = '';
        if (forceContent) elCard._fspKey = '';
        paintCard(id, box);
      }
      grid.style.height = `${res.gridHeight}px`;
      for (const id of Object.keys(st.cardEls)) {
        if (!used.has(id)) st.cardEls[id].style.display = 'none';
      }
      if (!_repass) {
        const afterGridW = grid.clientWidth || 0;
        if (afterGridW > 0 && Math.abs(afterGridW - contentW) > 2) {
          return layout(forceContent, true);
        }
      }

      if (anchor && used.has(anchor.id) && panelEl) {
        const newTop = st.cardEls[anchor.id].getBoundingClientRect?.().top;
        if (Number.isFinite(newTop)) panelEl.scrollTop += (newTop - anchor.top);
      }

      scheduleDraw();
      return res;
    }

    // ==================== 磁吸边缘拉伸、标题拖拽与画布拖选 ====================
    function showMagGuides(gx, gy, hudText, cx, cy) {
      const mx = qs('#fsp-magx');
      const my = qs('#fsp-magy');
      const hd = qs('#fsp-rzhud');
      const pr = getPanelEl()?.getBoundingClientRect?.() || { left: 0, top: 0, width: 800, height: 600 };
      if (mx) {
        if (gx != null) { mx.style.display = 'block'; mx.style.left = `${Math.round(gx)}px`; mx.style.top = `${pr.top}px`; mx.style.height = `${pr.height}px`; }
        else mx.style.display = 'none';
      }
      if (my) {
        if (gy != null) { my.style.display = 'block'; my.style.top = `${Math.round(gy)}px`; my.style.left = `${pr.left}px`; my.style.width = `${pr.width}px`; }
        else my.style.display = 'none';
      }
      if (hd) {
        if (hudText) {
          hd.style.display = 'block';
          hd.textContent = hudText;
          const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
          hd.style.left = `${Math.max(8, Math.min(vw - (hd.offsetWidth || 160) - 12, cx + 14))}px`;
          hd.style.top = `${Math.max(8, cy - 30)}px`;
        } else {
          hd.style.display = 'none';
        }
      }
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
        const lim = g.limitK || 512;
        const k1 = Math.max(0, Math.floor((clampNum((a - g.x0) / Math.max(1, g.pw)) * lim) / 2) * 2);
        const k2 = Math.min(lim, Math.ceil((clampNum((b - g.x0) / Math.max(1, g.pw)) * lim) / 2) * 2);
        return `${k1}K–${k2}K`;
      }
      return '';
    }

    function bindEvents() {
      const root = qs('#fsp-root');
      const grid = qs('#fsp-grid');
      if (!root || !grid) return;

      const addL = (target, type, fn, opts) => {
        if (!target || typeof target.addEventListener !== 'function') return;
        target.addEventListener(type, fn, opts);
        st.boundCleanups.push(() => {
          try { target.removeEventListener(type, fn, opts); } catch { }
        });
      };

      // 点击委托
      addL(root, 'click', (e) => {
        if (st.brush.skipAt > 0 && performance.now() - st.brush.skipAt < 260) {
          e.stopPropagation();
          return;
        }
        const target = e.target;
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
          st.customPresets = st.customPresets.filter((p) => p.id !== pid);
          if (st.presetId === pid) loadPreset('panorama', { persist: true });
          else { renderPresetBar(); persistLayout(true); }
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
          else if (act === 'hideguide') { st.guideHidden = true; renderGuideBar(); renderPresetBar(); layout(false); persistLayout(true); }
          else if (act === 'toggleguide') { st.guideHidden = !st.guideHidden; renderGuideBar(); renderPresetBar(); layout(false); persistLayout(true); }
          else if (act === 'resetpreset') loadPreset(st.presetId, { persist: true });
          else if (act === 'rescan') { try { onTriggerRescan(); } catch { } }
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
          ensureGrid24FromVisual();
          const [idx, d] = cmv.dataset.fspCmv.split(':').map(Number);
          const ni = idx + d;
          if (ni >= 0 && ni < st.cardsCfg.length) {
            const tmp = st.cardsCfg[idx];
            st.cardsCfg[idx] = st.cardsCfg[ni];
            st.cardsCfg[ni] = tmp;
            st.modified = true;
            layout(false); renderCustPopover(); persistLayout(true);
          }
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
          qs('#fsp-qpop')?.classList?.remove('fsp-on');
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
          if (a === 'root') { st.winScope = null; st.chain = []; st.extras = []; st.isolate = false; st.drawerOpen = false; notifyChanged(); }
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

        if (!target.closest?.('#fsp-qbox') && !target.closest?.('#fsp-qpop')) qs('#fsp-qpop')?.classList?.remove('fsp-on');
        if (!target.closest?.('#fsp-custpop') && !target.closest?.('.fsp-cbtn') && st.custOpen) {
          st.custOpen = false; renderPresetBar(); renderCustPopover();
        }

        const tabBtn = target.closest?.('[data-fsp-tab]');
        if (tabBtn) { e.stopPropagation(); st.tabs[tabBtn.dataset.fspTab] = Number(tabBtn.dataset.fspTi) || 0; layout(false); return; }
        const openBtn = target.closest?.('[data-fsp-open]');
        if (openBtn) { e.stopPropagation(); st.openSummaryId = st.openSummaryId === openBtn.dataset.fspOpen ? null : openBtn.dataset.fspOpen; layout(false); return; }

        const inDr = Boolean(target.closest?.('#fsp-drawer'));
        const fNode = target.closest?.('[data-fsp-f]');
        if (fNode && fNode.dataset.fspF) {
          e.stopPropagation();
          applyAction(fNode.dataset.fspF, { fromDrawer: inDr, shift: e.shiftKey, navSibling: fNode.dataset.fspSib === '1' });
          return;
        }
        const cv = target.closest?.('canvas[data-fsp-v]');
        if (cv && cv._hit) {
          e.stopPropagation();
          applyAction(cv._hit, { fromDrawer: inDr, shift: e.shiftKey });
        }
      });

      // 客制化勾选显隐
      addL(root, 'change', (e) => {
        const tog = e.target.closest?.('[data-fsp-ctog]');
        if (!tog) return;
        ensureGrid24FromVisual();
        const cfg = st.cardsCfg.find((c) => c.id === tog.dataset.fspCtog);
        if (cfg) {
          cfg.vis = Boolean(tog.checked);
          if (!st.cardsCfg.some((c) => c.vis)) cfg.vis = true;
          st.modified = true;
          renderPresetBar(); layout(false); renderCustPopover(); persistLayout(true);
        }
      });

      // 双击标题切换全屏
      addL(grid, 'dblclick', (e) => {
        const hd = e.target.closest?.('.fsp-h[data-fsp-hid]');
        if (hd && !e.target.closest?.('button') && !e.target.closest?.('.fsp-lk')) {
          setFullscreen(hd.dataset.fspHid);
        }
      });

      // 边缘磁吸拉伸与标题拖拽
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
          try { rz.setPointerCapture?.(e.pointerId); } catch { }
          st.mrz = { id, dir, startX: e.clientX, startY: e.clientY, cr, gr, pr, box, wsInit, otherR, otherB, cardEl };
          return;
        }
        const dragEl = e.target.closest?.('[data-fsp-drag]');
        if (dragEl && !e.button && !st.fsId) {
          st.mdrag = { id: dragEl.dataset.fspDrag, x0: e.clientX, y0: e.clientY, active: false, overId: null };
        }
      });

      const onWinPointerMove = (e) => {
        if (st.mrz) {
          const { id, dir, startX, startY, cr, gr, pr, box, wsInit, otherR, otherB } = st.mrz;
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
            const minH = id === 'tech-drawer' ? 36 : (id === 'overview-kpi' ? 118 : 150);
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
          renderPresetBar();
          const nb = st.cardEls[id].getBoundingClientRect();
          const cTier = computeCardTier(id, nb.width, nb.height, 'both');
          showMagGuides(
            magX,
            magY,
            `${cardTitle(id)} · ${Math.round(nb.width)}×${Math.round(nb.height)}px · [${tierLabel(cTier)}]${snapped.length ? ` · 🧲 ${snapped.join('+')}` : ''}`,
            e.clientX,
            e.clientY
          );
          return;
        }

        if (st.mdrag) {
          if (!st.mdrag.active && Math.hypot(e.clientX - st.mdrag.x0, e.clientY - st.mdrag.y0) > 14) {
            st.mdrag.active = true;
            st.cardEls[st.mdrag.id]?.classList?.add('fsp-dragging');
          }
          if (!st.mdrag.active) return;
          const sr = getShadowRoot();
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
          st.mrz = null;
          showMagGuides(null, null, null, 0, 0);
          renderCustPopover();
          persistLayout(true);
        }
        if (st.mdrag) {
          const { id, active, overId } = st.mdrag;
          st.mdrag = null;
          st.cardEls[id]?.classList?.remove('fsp-dragging');
          if (overId) st.cardEls[overId]?.classList?.remove('fsp-dropover');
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
        }
      };

      // 画布区间拖选（12px 防误触阈值）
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
        st.brush = { on: true, cv, x0: e.clientX - b.left, x1: e.clientX - b.left, moved: false, lbl: '', shift: e.shiftKey, skipAt: st.brush.skipAt };
      });

      const onWinMouseMove = (e) => {
        if (st.brush.on) {
          if (!st.brush.cv?.isConnected) { st.brush.on = false; return; }
          const b = st.brush.cv.getBoundingClientRect();
          st.brush.x1 = clampNum(e.clientX - b.left, 0, b.width);
          if (Math.abs(st.brush.x1 - st.brush.x0) >= 12) {
            st.brush.moved = true;
            try { window.getSelection?.()?.removeAllRanges?.(); } catch { }
          }
          if (st.brush.moved) {
            st.brush.lbl = computeBrushPreview();
            scheduleDraw();
          }
          return;
        }
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
        const cv = path.find((n) => n && n.tagName === 'CANVAS' && n.dataset?.fspV);
        if (!cv) {
          if (st.hover.cv) { st.hover = { cv: null, x: 0, y: 0 }; scheduleDraw(); }
          return;
        }
        const b = cv.getBoundingClientRect();
        st.hover = { cv, x: e.clientX - b.left, y: e.clientY - b.top };
        scheduleDraw();
      };

      const onWinMouseUp = () => {
        if (!st.brush.on) return;
        const { moved, cv, x0, x1, shift } = st.brush;
        st.brush.on = false;
        if (!moved || !cv?.isConnected) return;
        st.brush.skipAt = performance.now();
        const g = cv._brush;
        if (!g) return;
        const a = Math.min(x0, x1);
        const b = Math.max(x0, x1);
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
          if (t2 - t1 >= 1.0) applyAction(`trange:${t1.toFixed(1)},${t2.toFixed(1)}`, { shift });
        } else if (g.kind === 'mem') {
          const lim = g.limitK || 512;
          const k1 = Math.max(0, Math.floor((clampNum((a - g.x0) / Math.max(1, g.pw)) * lim) / 2) * 2);
          const k2 = Math.min(lim, Math.ceil((clampNum((b - g.x0) / Math.max(1, g.pw)) * lim) / 2) * 2);
          if (k2 > k1) applyAction(`mrange:${k1}-${k2}`, { shift });
        }
      };

      // 搜索框交互
      const qInp = qs('#fsp-q');
      const qClear = qs('#fsp-qclear');
      if (qInp) {
        addL(qInp, 'input', () => { st.qStr = qInp.value; st.qAct = 0; renderSearchPop(true); });
        addL(qInp, 'focus', () => renderSearchPop(true));
        addL(qInp, 'keydown', (e) => {
          const pop = qs('#fsp-qpop');
          const items = Array.from(pop?.querySelectorAll?.('.fsp-qi') || []);
          if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { st.qAct = (st.qAct + 1) % items.length; renderSearchPop(true); } }
          else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { st.qAct = (st.qAct - 1 + items.length) % items.length; renderSearchPop(true); } }
          else if (e.key === 'Enter') {
            e.preventDefault();
            const act = items[st.qAct];
            if (act) {
              const f = act.dataset.fspQi;
              st.qStr = ''; qInp.value = ''; pop?.classList?.remove('fsp-on');
              applyAction(f, { openDrawer: true, fromSearch: true });
            } else if (st.qStr.trim()) {
              const v = st.qStr.trim();
              st.qStr = ''; qInp.value = ''; pop?.classList?.remove('fsp-on');
              applyAction(`q:${v}`, { openDrawer: true, fromSearch: true });
            }
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            if (st.qStr) { st.qStr = ''; qInp.value = ''; renderSearchPop(true); }
            else { pop?.classList?.remove('fsp-on'); qInp.blur(); }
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
        if (e.key !== 'Escape') return;
        const pop = qs('#fsp-qpop');
        if (pop?.classList?.contains('fsp-on')) { pop.classList.remove('fsp-on'); e.stopPropagation(); return; }
        if (st.custOpen) { st.custOpen = false; renderPresetBar(); renderCustPopover(); e.stopPropagation(); return; }
        if (st.drawerOpen && st.chain.length > 1) { st.chain.pop(); notifyChanged(); e.stopPropagation(); return; }
        if (st.drawerOpen && st.chain.length === 1 && st.winScope) { st.chain = []; notifyChanged(); e.stopPropagation(); return; }
        if (st.drawerOpen) { st.drawerOpen = false; renderDrawer(); layout(false); renderFilterBar(); e.stopPropagation(); return; }
        if (st.fsId) { setFullscreen(null); e.stopPropagation(); return; }
        if (st.extras.length) { st.extras.pop(); notifyChanged(); e.stopPropagation(); return; }
        if (st.chain.length) { st.chain.pop(); notifyChanged(); e.stopPropagation(); return; }
        if (st.winScope) { st.winScope = null; notifyChanged(); e.stopPropagation(); }
      };

      if (typeof window !== 'undefined') {
        addL(window, 'pointermove', onWinPointerMove);
        addL(window, 'pointerup', onWinPointerUp);
        addL(window, 'pointercancel', onWinPointerUp);
        addL(window, 'mousemove', onWinMouseMove);
        addL(window, 'mouseup', onWinMouseUp);
        addL(window, 'keydown', onKeyDown);
      }
    }

    function mount() {
      if (st.mounted) return true;
      const root = qs('#fsp-root');
      if (!root) return false;
      st.mounted = true;
      bindEvents();
      renderPresetBar();
      renderGuideBar();
      renderFsBar();
      renderFilterBar();
      renderDrawer();
      layout(true);
      return true;
    }

    function updateData(input = {}) {
      const core = getCore();
      if (!core || typeof core.buildFullSessionLedger !== 'function') return null;
      const nextLedger = core.buildFullSessionLedger(input);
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
      st.ledger = nextLedger;
      st.ledgerSig = sig;
      st.rxCacheKey = '';
      st.mmCacheKey = '';
      if (!st.mounted) mount();
      renderFilterBar();
      renderDrawer();
      layout(false);
      return nextLedger;
    }

    function refreshI18nAndTheme() {
      if (!st.mounted) return;
      renderPresetBar();
      renderGuideBar();
      renderFsBar();
      renderFilterBar();
      renderCustPopover();
      renderDrawer();
      layout(true);
    }

    function dispose() {
      st.disposed = true;
      if (st.rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
      for (const fn of st.boundCleanups.splice(0)) {
        try { fn(); } catch { }
      }
      st.mounted = false;
    }

    return {
      mount,
      updateData,
      layout,
      refreshI18nAndTheme,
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
      getState: () => ({
        presetId: st.presetId,
        modified: st.modified,
        forceGrid: st.forceGrid,
        guideHidden: st.guideHidden,
        tier: st.curTier,
        fsId: st.fsId,
        spotlight: st.spotlight,
        drawerOpen: st.drawerOpen,
        winScope: st.winScope,
        chain: [...st.chain],
        extras: [...st.extras],
        bounds: getMatchState().bounds,
        boxes: { ...st.lastBoxes },
        scopedStats: getScopedStats(),
        totals: getLedger().totals,
        listRebuildCount: st.listRebuildCount,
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
    computeFullPanelLayout,
    computeCardTier,
    pickPanoramaTier,
    createFullSessionPanelController
  };
  rootScope.__AGFullSessionPanel = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
