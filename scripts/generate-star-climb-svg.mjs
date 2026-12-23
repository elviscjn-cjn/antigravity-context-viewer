#!/usr/bin/env node
/**
 * 实时 GitHub Star 推球攀登图 SVG 生成器
 *
 * 用法：
 *   node scripts/generate-star-climb-svg.mjs
 *   node scripts/generate-star-climb-svg.mjs --stars 3586
 *   node scripts/generate-star-climb-svg.mjs --out-dir /tmp/live-star-assets
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'docs', 'assets');
const DEFAULT_REPO = 'elviscjn-cjn/antigravity-context-viewer';
const DEFAULT_TARGET = 5000;
const DEFAULT_FALLBACK_STARS = 3586;
const API_TIMEOUT_MS = 5000;

/**
 * 将整数格式化为千分位字符串
 * @param {number} num
 * @returns {string}
 */
export function formatNumber(num) {
  const safe = Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
  return safe.toLocaleString('en-US');
}

/**
 * 保留 1 位小数，避免多余尾零噪点
 * @param {number} value
 * @returns {number}
 */
function round1(value) {
  return Math.round(value * 10) / 10;
}

/**
 * 根据圆心与半径生成五角星多边形顶点串
 * @param {number} cx
 * @param {number} cy
 * @param {number} outerR
 * @param {number} innerR
 * @returns {string}
 */
function buildStarPoints(cx, cy, outerR, innerR) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(' ');
}

/**
 * 从现有 SVG 内容中解析上次记录的真实 Star 数作为 API 失败兜底
 * @param {string} svgContent
 * @returns {number | null}
 */
export function extractStarsFromSvg(svgContent) {
  if (typeof svgContent !== 'string' || !svgContent) return null;
  const attrMatch = svgContent.match(/\bdata-stars="(\d+)"/);
  if (attrMatch) {
    const val = Number.parseInt(attrMatch[1], 10);
    if (Number.isInteger(val) && val >= 0) return val;
  }
  const metaMatch = svgContent.match(/<!--\s*star-climb-meta:\s*(\{[\s\S]*?\})\s*-->/);
  if (metaMatch) {
    try {
      const parsed = JSON.parse(metaMatch[1]);
      if (Number.isInteger(parsed.stars) && parsed.stars >= 0) return parsed.stars;
    } catch {
      // 忽略格式损坏的注释
    }
  }
  const textMatch = svgContent.match(/Current Stars:\s*(?:<[^>]+>)?\s*([\d,]+)\s*★/);
  if (textMatch) {
    const val = Number.parseInt(textMatch[1].replace(/,/g, ''), 10);
    if (Number.isInteger(val) && val >= 0) return val;
  }
  return null;
}

/**
 * 读取本地现有 SVG 中的缓存 Star 数，失败时回退至默认基线值
 * @param {string} outDir
 * @returns {number}
 */
export function readFallbackStars(outDir = DEFAULT_OUT_DIR) {
  const candidates = [
    path.join(outDir, 'star-climb-5000-dark.svg'),
    path.join(outDir, 'star-climb-5000-light.svg'),
    path.join(DEFAULT_OUT_DIR, 'star-climb-5000-dark.svg'),
    path.join(DEFAULT_OUT_DIR, 'star-climb-5000-light.svg')
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      const extracted = extractStarsFromSvg(content);
      if (extracted !== null) return extracted;
    } catch {
      // 读取失败则尝试下一个候选路径
    }
  }
  return DEFAULT_FALLBACK_STARS;
}

/**
 * 实时请求 GitHub API 获取仓库 stargazers_count
 * @param {{ repo?: string, token?: string, timeoutMs?: number, fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<{ stars: number, source: 'github-api' | 'fallback', error?: string }>}
 */
export async function fetchLiveStars(opts = {}) {
  const repo = opts.repo || DEFAULT_REPO;
  const token = opts.token !== undefined ? opts.token : (process.env.GITHUB_TOKEN || '');
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : API_TIMEOUT_MS;
  const fetchFn = opts.fetchImpl || globalThis.fetch;

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'antigravity-context-viewer-star-climb'
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetchFn(`https://api.github.com/repos/${repo}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText || ''}`.trim());
    }
    const payload = await response.json();
    const count = Number(payload && payload.stargazers_count);
    if (!Number.isInteger(count) || count < 0) {
      throw new Error('Invalid stargazers_count in GitHub API response');
    }
    return { stars: count, source: 'github-api' };
  } catch (err) {
    const fallback = readFallbackStars(opts.outDir || DEFAULT_OUT_DIR);
    return {
      stars: fallback,
      source: 'fallback',
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * 计算推球斜坡几何坐标、进度百分比、剩余差额及里程碑节点
 * @param {number} rawStars
 * @param {number} [baseTarget]
 */
export function computeClimbMetrics(rawStars, baseTarget = DEFAULT_TARGET) {
  const stars = Math.max(0, Math.round(Number(rawStars) || 0));
  const target = Math.max(1, Math.round(Number(baseTarget) || DEFAULT_TARGET));
  const summitReached = stars >= target;
  const nextTarget = summitReached ? target * 2 : target;
  const remaining = summitReached ? 0 : Math.max(0, target - stars);

  const ratio = Math.max(0.04, Math.min(1, stars / target));
  const pctValue = ratio * 100;
  const pctText = `${pctValue.toFixed(1)}%`;

  // 左侧 504×280 山坡场景坐标（整体画布 960×300）
  const slopeStart = { x: 44, y: 242 };
  const slopeEnd = { x: 444, y: 82 };
  const dx = slopeEnd.x - slopeStart.x; // 400
  const dy = slopeEnd.y - slopeStart.y; // -160
  const slopeLen = Math.hypot(dx, dy);
  const slopeAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI; // -21.801°

  // 沿斜坡向上的单位切向量与垂直斜坡向上的单位法向量
  const tx = dx / slopeLen;
  const ty = dy / slopeLen;
  const nx = dy / slopeLen;
  const ny = -dx / slopeLen;

  // 金球切点插值范围：保留左侧推球小机器人身位与右侧峰顶旗杆空间
  const tMin = 0.14;
  const tMax = 0.95;
  const tContact = tMin + (tMax - tMin) * ratio;

  const contactX = round1(slopeStart.x + dx * tContact);
  const contactY = round1(slopeStart.y + dy * tContact);

  // 发光金球半径与圆心坐标（严格与斜坡相切）
  const ballRadius = 23;
  const ballX = round1(contactX + nx * ballRadius);
  const ballY = round1(contactY + ny * ballRadius);

  // 推球宇航小机器人立足点（位于切点后方，双手前伸紧贴金球表面）
  const botGap = 42;
  const botX = round1(contactX - tx * botGap);
  const botY = round1(contactY - ty * botGap);

  // 当前进度路标垂直投影与防碰撞标签坐标
  const nowMarkerX = contactX;
  const nowMarkerY = contactY;
  const nowLabelX = round1(Math.max(82, Math.min(416, nowMarkerX)));

  // 静态山坡里程碑（0★ / 1,000★ / 3,000★）
  const milestoneValues = [0, 1000, 3000].filter(v => v < target);
  const milestones = milestoneValues.map(val => {
    const mt = tMin * (val === 0 ? 0 : 1) + (val / target) * (val === 0 ? 0 : (tMax - tMin));
    const mx = round1(slopeStart.x + dx * mt);
    const my = round1(slopeStart.y + dy * mt);
    const tooCloseToNow = Math.abs(mx - nowLabelX) < 86;
    return {
      value: val,
      label: `${formatNumber(val)} ★`,
      x: mx,
      y: my,
      reached: stars >= val,
      showLabel: !tooCloseToNow
    };
  });

  // 右侧霓虹进度条几何（x=536, 宽 400）
  const barX = 536;
  const barWidth = 400;
  const barFillWidth = round1(barWidth * ratio);
  const barHeadX = round1(barX + barFillWidth);

  return {
    stars,
    starsFormatted: formatNumber(stars),
    target,
    targetFormatted: formatNumber(target),
    nextTarget,
    nextTargetFormatted: formatNumber(nextTarget),
    remaining,
    remainingFormatted: formatNumber(remaining),
    summitReached,
    ratio,
    pctText,
    slopeStart,
    slopeEnd,
    slopeAngleDeg: round1(slopeAngleDeg),
    tContact,
    contactX,
    contactY,
    ballRadius,
    ballX,
    ballY,
    botX,
    botY,
    nowMarkerX,
    nowMarkerY,
    nowLabelX,
    milestones,
    barX,
    barWidth,
    barFillWidth,
    barHeadX
  };
}

/**
 * 深浅双色视觉主题色板
 */
const THEMES = {
  dark: {
    id: 'dark',
    skyTop: '#0b1220',
    skyBottom: '#0d1117',
    cardStroke: '#253041',
    gridStroke: '#1a2536',
    mtnTop: '#162538',
    mtnBottom: '#0d1117',
    contour1: '#1d2e44',
    contour2: '#233b56',
    slopeMaskFill: '#0d1117',
    slopeMaskOpacity: '0.62',
    unclimbedStroke: '#334155',
    slopeGrad0: '#2dd4bf',
    slopeGrad1: '#38bdf8',
    slopeGrad2: '#f59e0b',
    trailFlowStroke: '#fff7ed',
    boulderGrad0: '#fffbeb',
    boulderGrad1: '#fbbf24',
    boulderGrad2: '#b45309',
    boulderStroke: '#fef3c7',
    boulderFacet: '#fef3c7',
    boulderStarFill: '#fff7ed',
    boulderStarStroke: '#b45309',
    boulderHaloColor: '#f59e0b',
    boulderHaloOp0: '0.52',
    boulderHaloOp1: '0.18',
    peakHaloOp0: '0.42',
    flagGrad0: '#f59e0b',
    flagGrad1: '#fde68a',
    flagPole: '#e2e8f0',
    flagStarFill: '#1f1605',
    peakPillBg: '#271e0a',
    peakPillStroke: '#b7821b',
    peakPillText: '#fcd34d',
    dividerColor: '#30363d',
    nodeFill: '#0d1117',
    nodeText: '#94a3b8',
    nowAccent: '#f59e0b',
    nowPillBg: '#291f0a',
    nowPillStroke: '#d97706',
    nowPillText: '#fde68a',
    botBack: '#94a3b8',
    botFront: '#e2e8f0',
    botPackFill: '#162032',
    botHelmetFill: '#162032',
    botVisor: '#38bdf8',
    dustBlue: '#79c0ff',
    dustTeal: '#7ce8dd',
    dustGold: '#fcd34d',
    captionText: '#8b949e',
    livePillBg: '#10231c',
    livePillStroke: '#1f5f47',
    liveDot: '#34d399',
    liveText: '#6ee7b7',
    headlineText: '#f0f6fc',
    headlineAccent: '#fbbf24',
    metricCardBg: '#121926',
    metricCardStroke: '#263246',
    metricLabel: '#9ca8b8',
    metricValue: '#f8fafc',
    metricStarAccent: '#fbbf24',
    metricSubText: '#cbd5e1',
    metricSubAccent: '#fcd34d',
    barTrackBg: '#1c2535',
    barTrackStroke: '#2d3a4f',
    barSweepOpacity: '0.62',
    barHeadFill: '#fff7ed',
    bodyPrimary: '#e6edf3',
    bodySecondary: '#b1bac4',
    ctaBg0: '#2e220a',
    ctaBg1: '#1d170b',
    ctaStroke: '#d4a537',
    ctaText: '#fde68a',
    ctaStar: '#fbbf24'
  },
  light: {
    id: 'light',
    skyTop: '#f3f7fc',
    skyBottom: '#ffffff',
    cardStroke: '#d0d7de',
    gridStroke: '#e6edf5',
    mtnTop: '#e4eef9',
    mtnBottom: '#f8fafc',
    contour1: '#d8e4f0',
    contour2: '#bed3e9',
    slopeMaskFill: '#ffffff',
    slopeMaskOpacity: '0.46',
    unclimbedStroke: '#cbd5e1',
    slopeGrad0: '#0f766e',
    slopeGrad1: '#2563eb',
    slopeGrad2: '#d97706',
    trailFlowStroke: '#fffbeb',
    boulderGrad0: '#fffbeb',
    boulderGrad1: '#f59e0b',
    boulderGrad2: '#b45309',
    boulderStroke: '#fff7ed',
    boulderFacet: '#fff7ed',
    boulderStarFill: '#fffbeb',
    boulderStarStroke: '#b45309',
    boulderHaloColor: '#f59e0b',
    boulderHaloOp0: '0.34',
    boulderHaloOp1: '0.12',
    peakHaloOp0: '0.26',
    flagGrad0: '#d97706',
    flagGrad1: '#fbbf24',
    flagPole: '#334155',
    flagStarFill: '#ffffff',
    peakPillBg: '#fef3c7',
    peakPillStroke: '#d97706',
    peakPillText: '#92400e',
    dividerColor: '#d0d7de',
    nodeFill: '#ffffff',
    nodeText: '#57606a',
    nowAccent: '#d97706',
    nowPillBg: '#fffbeb',
    nowPillStroke: '#d97706',
    nowPillText: '#92400e',
    botBack: '#64748b',
    botFront: '#1e293b',
    botPackFill: '#ffffff',
    botHelmetFill: '#ffffff',
    botVisor: '#2563eb',
    dustBlue: '#2563eb',
    dustTeal: '#0f766e',
    dustGold: '#d97706',
    captionText: '#6e7781',
    livePillBg: '#ecfdf5',
    livePillStroke: '#a7f3d0',
    liveDot: '#10b981',
    liveText: '#047857',
    headlineText: '#1f2328',
    headlineAccent: '#b45309',
    metricCardBg: '#f6f9fc',
    metricCardStroke: '#d8e1eb',
    metricLabel: '#57606a',
    metricValue: '#0f172a',
    metricStarAccent: '#b45309',
    metricSubText: '#475569',
    metricSubAccent: '#b45309',
    barTrackBg: '#e8eef5',
    barTrackStroke: '#cbd5e1',
    barSweepOpacity: '0.78',
    barHeadFill: '#fffbeb',
    bodyPrimary: '#1f2328',
    bodySecondary: '#475569',
    ctaBg0: '#fffbeb',
    ctaBg1: '#fef3c7',
    ctaStroke: '#d97706',
    ctaText: '#92400e',
    ctaStar: '#d97706'
  }
};

/**
 * 渲染指定主题（dark / light）的 960×300 实时推球攀登 SVG
 * @param {ReturnType<typeof computeClimbMetrics>} metrics
 * @param {'dark' | 'light'} themeName
 * @param {{ updatedAt?: string, repo?: string }} [meta]
 * @returns {string}
 */
export function renderStarClimbSvg(metrics, themeName = 'dark', meta = {}) {
  const t = THEMES[themeName] || THEMES.dark;
  const p = `sc5k-${t.id}`;
  const updatedAt = meta.updatedAt || new Date().toISOString();
  const repo = meta.repo || DEFAULT_REPO;

  const boulderStarPts = buildStarPoints(0, 0, 12, 5.2);
  const flagStarPts = buildStarPoints(11.5, 8.2, 4.4, 1.9);
  const peakStarPts = buildStarPoints(0, -37.5, 5.6, 2.4);
  const ctaStarPts = buildStarPoints(562, 266, 7.2, 3.1);

  const headlineHtml = metrics.summitReached
    ? `Summit Reached! <tspan fill="${t.headlineAccent}">${metrics.targetFormatted}+ ★</tspan>`
    : `Push Us to the <tspan fill="${t.headlineAccent}">${metrics.targetFormatted} ★</tspan> Summit`;

  const remainingLineHtml = metrics.summitReached
    ? `<tspan fill="${t.metricSubAccent}" font-weight="700">Summit Reached! ${metrics.targetFormatted}+ ★</tspan>`
    : `<tspan fill="${t.metricSubAccent}" font-weight="700">${metrics.remainingFormatted} ★ left</tspan> to ${metrics.targetFormatted} ★ Summit`;

  const targetBadgeText = metrics.summitReached
    ? `Next: ${metrics.nextTargetFormatted} ★`
    : `Goal: ${metrics.targetFormatted} ★`;

  const expeditionLabel = metrics.summitReached
    ? `SUMMIT REACHED · ${metrics.targetFormatted}+ ★ · NEXT ${metrics.nextTargetFormatted} ★`
    : `EXPEDITION · ${metrics.targetFormatted} ★ SUMMIT`;

  const nowPillText = `${metrics.starsFormatted} ★ NOW`;
  const nowPillWidth = Math.max(106, nowPillText.length * 7.8 + 18);
  const nowPillX = round1(metrics.nowLabelX - nowPillWidth / 2);

  const milestonesSvg = metrics.milestones.map(m => {
    const stroke = m.value === 0 ? t.slopeGrad0 : t.slopeGrad1;
    const dropLine = m.showLabel
      ? `<line x1="${m.x}" y1="${round1(m.y + 6)}" x2="${m.x}" y2="262" stroke="${t.contour2}" stroke-width="1" stroke-dasharray="2 3" opacity="0.85"/>`
      : '';
    const labelText = m.showLabel
      ? `<text x="${m.x}" y="278" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.5" font-weight="600" fill="${t.nodeText}">${m.label}</text>`
      : '';
    return [
      '    <g>',
      `      <circle cx="${m.x}" cy="${m.y}" r="4.2" fill="${t.nodeFill}" stroke="${stroke}" stroke-width="2"/>`,
      dropLine ? `      ${dropLine}` : '',
      labelText ? `      ${labelText}` : '',
      '    </g>'
    ].filter(Boolean).join('\n');
  }).join('\n');

  const metaComment = JSON.stringify({
    stars: metrics.stars,
    target: metrics.target,
    nextTarget: metrics.nextTarget,
    remaining: metrics.remaining,
    pct: metrics.pctText,
    summitReached: metrics.summitReached,
    ballX: metrics.ballX,
    ballY: metrics.ballY,
    repo,
    updatedAt
  });

  const trailLength = Math.max(40, Math.round(Math.hypot(metrics.contactX - metrics.slopeStart.x, metrics.contactY - metrics.slopeStart.y)));
  const barSweepEndX = round1(Math.max(metrics.barX + 20, metrics.barHeadX));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="300" viewBox="0 0 960 300" role="img" aria-label="Antigravity Context Viewer Live Star Climb: ${metrics.starsFormatted} of ${metrics.targetFormatted} Stars (${metrics.pctText})" data-stars="${metrics.stars}" data-target="${metrics.target}" data-ratio="${metrics.ratio.toFixed(4)}" data-ball-x="${metrics.ballX}" data-ball-y="${metrics.ballY}">
  <!-- star-climb-meta: ${metaComment} -->
  <title>Antigravity Context Viewer Live Star Climb — ${metrics.starsFormatted} ★ (${metrics.pctText})</title>
  <defs>
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="300">
      <stop offset="0%" stop-color="${t.skyTop}"/>
      <stop offset="100%" stop-color="${t.skyBottom}"/>
    </linearGradient>
    <linearGradient id="${p}-mtn-fill" gradientUnits="userSpaceOnUse" x1="260" y1="74" x2="260" y2="278">
      <stop offset="0%" stop-color="${t.mtnTop}" stop-opacity="0.94"/>
      <stop offset="100%" stop-color="${t.mtnBottom}" stop-opacity="0.08"/>
    </linearGradient>
    <linearGradient id="${p}-slope-lit" gradientUnits="userSpaceOnUse" x1="${metrics.slopeStart.x}" y1="${metrics.slopeStart.y}" x2="${metrics.contactX}" y2="${metrics.contactY}">
      <stop offset="0%" stop-color="${t.slopeGrad0}"/>
      <stop offset="56%" stop-color="${t.slopeGrad1}"/>
      <stop offset="100%" stop-color="${t.slopeGrad2}"/>
    </linearGradient>
    <radialGradient id="${p}-boulder-grad" cx="36%" cy="30%" r="70%">
      <stop offset="0%" stop-color="${t.boulderGrad0}"/>
      <stop offset="46%" stop-color="${t.boulderGrad1}"/>
      <stop offset="100%" stop-color="${t.boulderGrad2}"/>
    </radialGradient>
    <radialGradient id="${p}-boulder-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${t.boulderHaloColor}" stop-opacity="${t.boulderHaloOp0}"/>
      <stop offset="56%" stop-color="${t.boulderHaloColor}" stop-opacity="${t.boulderHaloOp1}"/>
      <stop offset="100%" stop-color="${t.boulderHaloColor}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${p}-peak-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${t.boulderHaloColor}" stop-opacity="${t.peakHaloOp0}"/>
      <stop offset="100%" stop-color="${t.boulderHaloColor}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${p}-flag-grad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="38" y2="16">
      <stop offset="0%" stop-color="${t.flagGrad0}"/>
      <stop offset="100%" stop-color="${t.flagGrad1}"/>
    </linearGradient>
    <linearGradient id="${p}-div" gradientUnits="userSpaceOnUse" x1="520" y1="20" x2="520" y2="280">
      <stop offset="0%" stop-color="${t.dividerColor}" stop-opacity="0"/>
      <stop offset="20%" stop-color="${t.dividerColor}" stop-opacity="0.92"/>
      <stop offset="80%" stop-color="${t.dividerColor}" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="${t.dividerColor}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${p}-bar-fill" gradientUnits="userSpaceOnUse" x1="${metrics.barX}" y1="172" x2="${barSweepEndX}" y2="172">
      <stop offset="0%" stop-color="${t.slopeGrad0}"/>
      <stop offset="54%" stop-color="${t.slopeGrad1}"/>
      <stop offset="100%" stop-color="${t.slopeGrad2}"/>
    </linearGradient>
    <linearGradient id="${p}-bar-sweep" gradientUnits="userSpaceOnUse" x1="${metrics.barX}" y1="172" x2="${barSweepEndX}" y2="172">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="${t.barSweepOpacity}"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${p}-cta-bg" gradientUnits="userSpaceOnUse" x1="536" y1="248" x2="936" y2="284">
      <stop offset="0%" stop-color="${t.ctaBg0}"/>
      <stop offset="100%" stop-color="${t.ctaBg1}"/>
    </linearGradient>
    <clipPath id="${p}-scene-clip">
      <rect x="10" y="10" width="504" height="280" rx="12" ry="12"/>
    </clipPath>
    <clipPath id="${p}-bar-clip">
      <rect x="${metrics.barX}" y="166" width="${metrics.barFillWidth}" height="12" rx="6" ry="6"/>
    </clipPath>
  </defs>

  <!-- Outer Card Canvas -->
  <rect x="0.5" y="0.5" width="959" height="299" rx="16" ry="16" fill="url(#${p}-sky)" stroke="${t.cardStroke}" stroke-width="1"/>

  <!-- Left Scene: Topographic Mountain & Live Star Boulder Climb -->
  <g clip-path="url(#${p}-scene-clip)">
    <!-- Elevation Grid Lines -->
    <g stroke="${t.gridStroke}" stroke-width="1" stroke-dasharray="2 6">
      <line x1="20" y1="68" x2="506" y2="68"/>
      <line x1="20" y1="126" x2="506" y2="126"/>
      <line x1="20" y1="184" x2="506" y2="184"/>
      <line x1="20" y1="242" x2="506" y2="242"/>
    </g>

    <!-- Breathing Stardust & Twinkling Starbursts (Pure SVG animate) -->
    <g>
      <g transform="translate(68, 152)">
        <circle cx="0" cy="0" r="1.8" fill="${t.dustBlue}">
          <animate attributeName="opacity" values="0.25;0.95;0.25" dur="4.2s" repeatCount="indefinite"/>
          <animate attributeName="r" values="1.4;2.2;1.4" dur="4.2s" repeatCount="indefinite"/>
        </circle>
      </g>
      <g transform="translate(124, 108)">
        <path d="M0 -4.5 V4.5 M-4.5 0 H4.5" stroke="${t.dustTeal}" stroke-width="1.2" stroke-linecap="round">
          <animate attributeName="opacity" values="0.3;1;0.3" dur="3.6s" begin="0.5s" repeatCount="indefinite"/>
        </path>
        <circle cx="0" cy="0" r="1.5" fill="${t.dustTeal}">
          <animate attributeName="opacity" values="0.35;1;0.35" dur="3.6s" begin="0.5s" repeatCount="indefinite"/>
        </circle>
      </g>
      <g transform="translate(186, 128)">
        <circle cx="0" cy="0" r="1.7" fill="${t.dustGold}">
          <animate attributeName="opacity" values="0.2;0.92;0.2" dur="4.8s" begin="1.2s" repeatCount="indefinite"/>
        </circle>
      </g>
      <g transform="translate(226, 74)">
        <path d="M0 -4.8 V4.8 M-4.8 0 H4.8" stroke="${t.dustBlue}" stroke-width="1.2" stroke-linecap="round">
          <animate attributeName="opacity" values="0.25;0.95;0.25" dur="3.9s" begin="0.8s" repeatCount="indefinite"/>
        </path>
        <circle cx="0" cy="0" r="1.6" fill="${t.dustBlue}"/>
      </g>
      <g transform="translate(298, 56)">
        <path d="M0 -4.2 V4.2 M-4.2 0 H4.2" stroke="${t.dustGold}" stroke-width="1.2" stroke-linecap="round">
          <animate attributeName="opacity" values="0.3;1;0.3" dur="3.4s" begin="1.4s" repeatCount="indefinite"/>
        </path>
        <circle cx="0" cy="0" r="1.5" fill="${t.dustGold}"/>
      </g>
      <g transform="translate(366, 44)">
        <circle cx="0" cy="0" r="2.2" fill="${t.dustGold}">
          <animate attributeName="opacity" values="0.35;1;0.35" dur="2.9s" repeatCount="indefinite"/>
          <animate attributeName="r" values="1.6;2.6;1.6" dur="2.9s" repeatCount="indefinite"/>
        </circle>
      </g>
      <g transform="translate(476, 62)">
        <path d="M0 -3.8 V3.8 M-3.8 0 H3.8" stroke="${t.dustTeal}" stroke-width="1.1" stroke-linecap="round">
          <animate attributeName="opacity" values="0.25;0.9;0.25" dur="4.4s" begin="2.0s" repeatCount="indefinite"/>
        </path>
        <circle cx="0" cy="0" r="1.3" fill="${t.dustTeal}"/>
      </g>
    </g>

    <!-- Background Topographic Ridges -->
    <path d="M12 252 Q122 162 208 184 T364 102 Q430 68 512 146 L512 290 L12 290 Z" fill="url(#${p}-mtn-fill)"/>
    <path d="M14 232 Q120 170 210 184 T372 114 Q436 86 512 162" fill="none" stroke="${t.contour1}" stroke-width="1.1" stroke-dasharray="3 5"/>
    <path d="M14 256 Q138 198 248 202 T424 134 Q464 118 512 184" fill="none" stroke="${t.contour2}" stroke-width="1.1" opacity="0.68"/>

    <!-- Summit Ambient Halo -->
    <circle cx="452" cy="74" r="52" fill="url(#${p}-peak-halo)">
      <animate attributeName="opacity" values="0.72;1;0.72" dur="3.4s" repeatCount="indefinite"/>
    </circle>

    <!-- Main Climb Mountain Silhouette -->
    <path d="M24 250 L444 82 L468 82 L512 224 L512 290 L24 290 Z" fill="${t.slopeMaskFill}" opacity="${t.slopeMaskOpacity}"/>

    <!-- Unclimbed Slope Segment -->
    <line x1="${metrics.contactX}" y1="${metrics.contactY}" x2="${metrics.slopeEnd.x}" y2="${metrics.slopeEnd.y}" stroke="${t.unclimbedStroke}" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/>
    <!-- Summit Plateau & Far Descent -->
    <line x1="444" y1="82" x2="468" y2="82" stroke="${t.nowAccent}" stroke-width="3" stroke-linecap="round"/>
    <line x1="468" y1="82" x2="510" y2="216" stroke="${t.contour2}" stroke-width="1.6" stroke-linecap="round" opacity="0.75"/>

    <!-- Climbed Lit Slope Trail + Energy Flow Pulse -->
    <line id="star-climbed-trail" x1="${metrics.slopeStart.x}" y1="${metrics.slopeStart.y}" x2="${metrics.contactX}" y2="${metrics.contactY}" stroke="url(#${p}-slope-lit)" stroke-width="3.6" stroke-linecap="round"/>
    <line x1="${metrics.slopeStart.x}" y1="${metrics.slopeStart.y}" x2="${metrics.contactX}" y2="${metrics.contactY}" stroke="${t.trailFlowStroke}" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="44 ${trailLength + 120}" opacity="0.86">
      <animate attributeName="stroke-dashoffset" from="${trailLength + 164}" to="0" dur="3.6s" repeatCount="indefinite"/>
    </line>

    <!-- Static Milestone Nodes -->
${milestonesSvg}

    <!-- Live Current Progress Vertical Projection Marker -->
    <g id="star-now-marker" data-now-x="${metrics.nowMarkerX}" data-now-y="${metrics.nowMarkerY}">
      <circle cx="${metrics.nowMarkerX}" cy="${metrics.nowMarkerY}" r="6.5" fill="none" stroke="${t.nowAccent}" stroke-width="1.5">
        <animate attributeName="r" values="4.5;10.5;4.5" dur="2.4s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.9;0.15;0.9" dur="2.4s" repeatCount="indefinite"/>
      </circle>
      <circle cx="${metrics.nowMarkerX}" cy="${metrics.nowMarkerY}" r="4.2" fill="${t.nowAccent}"/>
      <line x1="${metrics.nowMarkerX}" y1="${round1(metrics.nowMarkerY + 6)}" x2="${metrics.nowMarkerX}" y2="255" stroke="${t.nowAccent}" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.82"/>
      <rect x="${nowPillX}" y="257" width="${nowPillWidth}" height="24" rx="12" fill="${t.nowPillBg}" stroke="${t.nowPillStroke}" stroke-width="1.2"/>
      <text x="${metrics.nowLabelX}" y="273" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11.2" font-weight="700" fill="${t.nowPillText}">${nowPillText}</text>
    </g>

    <!-- Geek Astronaut Bot Pushing the Star Boulder Uphill -->
    <g id="star-push-bot" data-bot-x="${metrics.botX}" data-bot-y="${metrics.botY}" transform="translate(${metrics.botX}, ${metrics.botY}) rotate(${metrics.slopeAngleDeg})">
      <g>
        <animateTransform attributeName="transform" type="translate" values="0,0; 2.4,-0.6; 0,0" dur="1.9s" repeatCount="indefinite"/>
        <!-- Back Leg -->
        <path d="M-8 -10 L-13 -1 L-10 1.5" fill="none" stroke="${t.botBack}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Front Leg -->
        <path d="M-4 -10 L2 -2 L7 0.5" fill="none" stroke="${t.botFront}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Leaning Torso -->
        <path d="M-8 -10 L4 -25" stroke="${t.botFront}" stroke-width="3.6" stroke-linecap="round"/>
        <!-- Telemetry Backpack -->
        <rect x="-12" y="-24" width="7.5" height="10.5" rx="2.4" transform="rotate(28 -8 -19)" fill="${t.botPackFill}" stroke="${t.botBack}" stroke-width="1.5"/>
        <!-- Pushing Arms Reaching the Boulder Surface -->
        <path d="M2 -22 L15 -26 L23 -22" fill="none" stroke="${t.botBack}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M4 -20 L16 -21 L24 -17" fill="none" stroke="${t.botFront}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Helmet Head -->
        <g transform="translate(9, -31) rotate(12)">
          <rect x="-7" y="-6.8" width="14.2" height="12.2" rx="4.6" fill="${t.botHelmetFill}" stroke="${t.botFront}" stroke-width="1.8"/>
          <rect x="-1" y="-3.6" width="6.8" height="4.8" rx="2" fill="${t.botVisor}"/>
          <line x1="0" y1="-6.8" x2="0" y2="-11.6" stroke="${t.botFront}" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="0" cy="-12.6" r="1.9" fill="${t.nowAccent}">
            <animate attributeName="opacity" values="0.5;1;0.5" dur="1.8s" repeatCount="indefinite"/>
          </circle>
        </g>
      </g>
    </g>

    <!-- Glowing Celestial Star Boulder -->
    <g id="star-boulder" data-ball-x="${metrics.ballX}" data-ball-y="${metrics.ballY}" transform="translate(${metrics.ballX}, ${metrics.ballY})">
      <g>
        <animateTransform attributeName="transform" type="translate" values="0,0; 2.4,-0.8; 0,0" dur="1.9s" repeatCount="indefinite"/>
        <!-- Pulsing Ambient Halo -->
        <circle cx="0" cy="0" r="38" fill="url(#${p}-boulder-halo)">
          <animate attributeName="r" values="34;42;34" dur="3.0s" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="0.65;1;0.65" dur="3.0s" repeatCount="indefinite"/>
        </circle>
        <circle cx="0" cy="0" r="27" fill="none" stroke="${t.boulderGrad1}" stroke-width="1" stroke-dasharray="3 4" opacity="0.65">
          <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="14s" repeatCount="indefinite"/>
        </circle>
        <!-- Main Luminous Star Sphere -->
        <circle cx="0" cy="0" r="${metrics.ballRadius}" fill="url(#${p}-boulder-grad)" stroke="${t.boulderStroke}" stroke-width="1.3"/>
        <!-- Rolling Facets & Core Star -->
        <g>
          <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="9.2s" repeatCount="indefinite"/>
          <ellipse cx="0" cy="0" rx="21" ry="8.4" fill="none" stroke="${t.boulderFacet}" stroke-width="0.9" opacity="0.55"/>
          <ellipse cx="0" cy="0" rx="8.4" ry="21" fill="none" stroke="${t.boulderFacet}" stroke-width="0.9" opacity="0.48"/>
          <polygon points="${boulderStarPts}" fill="${t.boulderStarFill}" stroke="${t.boulderStarStroke}" stroke-width="0.8"/>
        </g>
        <!-- Specular Highlight -->
        <circle cx="-8" cy="-9" r="3.8" fill="#ffffff" opacity="0.58"/>
      </g>
    </g>

    <!-- Summit Flag & Pulsing Star Beacon -->
    <g id="star-summit-flag" transform="translate(454, 82)">
      <circle cx="0" cy="-37.5" r="9" fill="none" stroke="${t.boulderGrad1}" stroke-width="1.4">
        <animate attributeName="r" values="6;22" dur="2.8s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.85;0" dur="2.8s" repeatCount="indefinite"/>
      </circle>
      <circle cx="0" cy="-37.5" r="9" fill="none" stroke="${t.slopeGrad0}" stroke-width="1.2">
        <animate attributeName="r" values="6;22" dur="2.8s" begin="1.4s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.75;0" dur="2.8s" begin="1.4s" repeatCount="indefinite"/>
      </circle>
      <line x1="0" y1="0" x2="0" y2="-34" stroke="${t.flagPole}" stroke-width="2.2" stroke-linecap="round"/>
      <g transform="translate(1, -32)">
        <path d="M0 0 L38 8 L0 17 Z" fill="url(#${p}-flag-grad)"/>
        <polygon points="${flagStarPts}" fill="${t.flagStarFill}"/>
      </g>
      <polygon points="${peakStarPts}" fill="${t.boulderGrad1}" stroke="${t.boulderStarFill}" stroke-width="0.65"/>
      <rect x="-38" y="10" width="76" height="22" rx="11" fill="${t.peakPillBg}" stroke="${t.peakPillStroke}" stroke-width="1.1"/>
      <text x="0" y="25" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11" font-weight="700" fill="${t.peakPillText}">${metrics.targetFormatted} ★</text>
    </g>

    <!-- Top-Left Expedition Caption -->
    <text x="22" y="34" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.8" font-weight="700" letter-spacing="0.6" fill="${t.captionText}">${expeditionLabel}</text>
  </g>

  <!-- Vertical Subtle Gradient Divider -->
  <line x1="520" y1="20" x2="520" y2="280" stroke="url(#${p}-div)" stroke-width="1"/>

  <!-- Right Panel: Live Telemetry Dashboard & Star CTA -->
  <g>
    <!-- Top-Right Live Auto-Sync Status Indicator -->
    <rect x="646" y="18" width="290" height="24" rx="12" fill="${t.livePillBg}" stroke="${t.livePillStroke}" stroke-width="1"/>
    <circle cx="662" cy="30" r="4" fill="${t.liveDot}">
      <animate attributeName="opacity" values="0.45;1;0.45" dur="2.0s" repeatCount="indefinite"/>
    </circle>
    <circle cx="662" cy="30" r="4" fill="none" stroke="${t.liveDot}" stroke-width="1.2">
      <animate attributeName="r" values="4;9" dur="2.0s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0.8;0" dur="2.0s" repeatCount="indefinite"/>
    </circle>
    <text x="674" y="34" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.2" font-weight="700" letter-spacing="0.35" fill="${t.liveText}">LIVE · AUTO-SYNCED WITH GITHUB STARS</text>

    <!-- Main Headline -->
    <text x="536" y="75" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="21.5" font-weight="800" fill="${t.headlineText}">${headlineHtml}</text>

    <!-- Telemetry Readout Card -->
    <rect x="536" y="90" width="400" height="64" rx="12" fill="${t.metricCardBg}" stroke="${t.metricCardStroke}" stroke-width="1"/>
    <text x="552" y="118" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="15.5" font-weight="700" fill="${t.metricLabel}">Current Stars: <tspan font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="20" font-weight="800" fill="${t.metricValue}">${metrics.starsFormatted} </tspan><tspan font-size="18" font-weight="800" fill="${t.metricStarAccent}">★</tspan></text>
    <text x="920" y="119" text-anchor="end" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="22" font-weight="800" fill="${t.metricStarAccent}">${metrics.pctText}</text>
    <text x="552" y="142" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.2" font-weight="600" fill="${t.metricSubText}">${remainingLineHtml}</text>
    <text x="920" y="142" text-anchor="end" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11.2" font-weight="600" fill="${t.metricLabel}">${targetBadgeText}</text>

    <!-- Neon Progress Track & Animated Energy Beam -->
    <rect x="${metrics.barX}" y="166" width="${metrics.barWidth}" height="12" rx="6" fill="${t.barTrackBg}" stroke="${t.barTrackStroke}" stroke-width="1"/>
    <rect id="star-progress-fill" x="${metrics.barX}" y="166" width="${metrics.barFillWidth}" height="12" rx="6" fill="url(#${p}-bar-fill)"/>
    <g clip-path="url(#${p}-bar-clip)">
      <line x1="${metrics.barX}" y1="172" x2="${barSweepEndX}" y2="172" stroke="url(#${p}-bar-sweep)" stroke-width="12" stroke-dasharray="60 360">
        <animate attributeName="stroke-dashoffset" from="420" to="0" dur="3.0s" repeatCount="indefinite"/>
      </line>
    </g>
    <g transform="translate(${metrics.barHeadX}, 172)">
      <circle cx="0" cy="0" r="8" fill="none" stroke="${t.nowAccent}" stroke-width="1.4">
        <animate attributeName="r" values="5;11;5" dur="2.2s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.85;0.15;0.85" dur="2.2s" repeatCount="indefinite"/>
      </circle>
      <circle cx="0" cy="0" r="4.6" fill="${t.barHeadFill}" stroke="${t.nowAccent}" stroke-width="1.8"/>
    </g>

    <!-- Sincere Open-Source Copy -->
    <text x="536" y="206" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="13" font-weight="600" fill="${t.bodyPrimary}">110+ releases built day and night. Free &amp; open-source forever.</text>
    <text x="536" y="227" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="12.5" font-weight="400" fill="${t.bodySecondary}">If Context Viewer saves your quota and time, tap <tspan fill="${t.headlineAccent}" font-weight="700">★ Star</tspan> to help us climb.</text>

    <!-- Clickable Star CTA Capsule -->
    <g>
      <rect x="536" y="248" width="400" height="36" rx="18" fill="url(#${p}-cta-bg)" stroke="${t.ctaStroke}" stroke-width="1.4">
        <animate attributeName="stroke-opacity" values="0.68;1;0.68" dur="2.8s" repeatCount="indefinite"/>
      </rect>
      <polygon points="${ctaStarPts}" fill="${t.ctaStar}"/>
      <text x="578" y="271" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="13.8" font-weight="700" fill="${t.ctaText}">Star on GitHub — Push the Boulder Up</text>
      <g transform="translate(914, 266)">
        <path d="M-9 0 H5 M0 -4.5 L5 0 L0 4.5" fill="none" stroke="${t.ctaText}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <animateTransform attributeName="transform" type="translate" values="0,0; 4,0; 0,0" dur="1.8s" repeatCount="indefinite"/>
        </path>
      </g>
    </g>
  </g>
</svg>
`;
}

/**
 * 解析命令行参数
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const opts = {
    stars: null,
    outDir: DEFAULT_OUT_DIR,
    customOutDir: false,
    repo: DEFAULT_REPO,
    target: DEFAULT_TARGET,
    writeMeta: null
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--stars' && argv[i + 1] !== undefined) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid --stars value: ${argv[i]}`);
      }
      opts.stars = parsed;
    } else if (arg === '--out-dir' && argv[i + 1] !== undefined) {
      opts.outDir = path.resolve(argv[++i]);
      opts.customOutDir = true;
    } else if (arg === '--repo' && argv[i + 1] !== undefined) {
      opts.repo = argv[++i];
    } else if (arg === '--target' && argv[i + 1] !== undefined) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`Invalid --target value: ${argv[i]}`);
      }
      opts.target = parsed;
    } else if (arg === '--write-meta') {
      opts.writeMeta = true;
    } else if (arg === '--no-meta') {
      opts.writeMeta = false;
    }
  }
  if (opts.writeMeta === null) {
    opts.writeMeta = opts.customOutDir;
  }
  return opts;
}

/**
 * 生成深浅双色 SVG（及可选的 star-meta.json）
 * @param {{ stars?: number | null, outDir?: string, repo?: string, target?: number, writeMeta?: boolean, token?: string, fetchImpl?: typeof fetch }} [options]
 */
export async function generateStarClimbAssets(options = {}) {
  const outDir = options.outDir ? path.resolve(options.outDir) : DEFAULT_OUT_DIR;
  const repo = options.repo || DEFAULT_REPO;
  const target = options.target || DEFAULT_TARGET;
  const writeMeta = Boolean(options.writeMeta);

  let stars;
  let source;
  let apiError = null;

  if (options.stars !== null && options.stars !== undefined) {
    stars = Math.max(0, Math.round(Number(options.stars)));
    source = 'cli-arg';
  } else {
    const fetched = await fetchLiveStars({
      repo,
      token: options.token,
      outDir,
      fetchImpl: options.fetchImpl
    });
    stars = fetched.stars;
    source = fetched.source;
    apiError = fetched.error || null;
  }

  const metrics = computeClimbMetrics(stars, target);
  const updatedAt = new Date().toISOString();

  const darkSvg = renderStarClimbSvg(metrics, 'dark', { updatedAt, repo });
  const lightSvg = renderStarClimbSvg(metrics, 'light', { updatedAt, repo });

  fs.mkdirSync(outDir, { recursive: true });
  const darkPath = path.join(outDir, 'star-climb-5000-dark.svg');
  const lightPath = path.join(outDir, 'star-climb-5000-light.svg');
  fs.writeFileSync(darkPath, darkSvg, 'utf8');
  fs.writeFileSync(lightPath, lightSvg, 'utf8');

  let metaPath = null;
  if (writeMeta) {
    metaPath = path.join(outDir, 'star-meta.json');
    const metaJson = {
      repo,
      stars: metrics.stars,
      starsFormatted: metrics.starsFormatted,
      target: metrics.target,
      nextTarget: metrics.nextTarget,
      remaining: metrics.remaining,
      pctText: metrics.pctText,
      ratio: Number(metrics.ratio.toFixed(4)),
      summitReached: metrics.summitReached,
      ballX: metrics.ballX,
      ballY: metrics.ballY,
      source,
      updatedAt
    };
    fs.writeFileSync(metaPath, `${JSON.stringify(metaJson, null, 2)}\n`, 'utf8');
  }

  return {
    metrics,
    source,
    apiError,
    darkPath,
    lightPath,
    metaPath
  };
}

const isMainModule = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  const result = await generateStarClimbAssets(cliOpts);
  const summary = {
    stars: result.metrics.stars,
    pct: result.metrics.pctText,
    remaining: result.metrics.remaining,
    source: result.source,
    darkPath: result.darkPath,
    lightPath: result.lightPath,
    metaPath: result.metaPath
  };
  if (result.apiError) {
    summary.fallbackReason = result.apiError;
  }
  console.log(JSON.stringify(summary));
}
