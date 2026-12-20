'use strict';
/**
 * 下一句预测 · B 点阵粒子组字（按 Tab 接受建议时播放）
 *
 * 弧线涌入点阵动效：
 * - 输入框底部升起一座由细密圆点组成的「点阵山峰」（主峰 + 左右副峰 + 波纹起伏），峰顶随当前组字位置左右漂移；
 * - 建议文字按词 / 中文语块逐个组字：每个词的粒子从峰顶起飞，沿三次贝塞尔弧线飞向该词真实字形的笔画采样点，
 *   落点吸附成点阵字形并微闪，随后与真实文字融合；真实文字由微模糊凝结为清晰（is-crystallized）；
 * - 全部词组好后山峰柔和沉降消失，再把文字写成可编辑草稿（由调用方在 onDone 里完成）。
 * 约束：
 * - 真实文字始终在 DOM（幽灵层）里，粒子只是入场动画；减少动态效果 / 无画布能力 / 采样失败时直接显示文字。
 * - 任何时刻可取消（IME、输入、切换会话、再次按 Tab 快进、编辑器卸载），取消后立即显示真实文字。
 * - 纯计算部分（分词、时间表、山峰高度、贝塞尔）可在 Node 里单测。
 */
(function (rootScope) {
  const PARTICLE_STYLE_ID = 'ag-next-prompt-particle-style';

  // 时间轴（秒）：与素材 CYCLE 同比例，按词数压缩组字窗口，保证短建议不拖沓、长建议仍逐词流动
  const PREP_SEC = 0.35;            // 底部点阵山峰升起
  const TOKEN_GAP_SEC = 0.2;        // 相邻词起飞间隔（素材约 0.37s/词，组字场景压缩到 0.2s）
  const MAX_ASSEMBLE_SEC = 2.6;     // 组字窗口上限
  const FLIGHT_SEC = 0.52;          // 单粒子飞行时长基准（素材 arc 模式）
  const HOLD_SEC = 0.24;            // 落点凝结停留
  const MELT_SEC = 0.24;            // 与真实文字融合
  const SETTLE_SEC = 0.7;           // 山峰沉降
  const MAX_POINTS_PER_TOKEN = 76;  // 素材 dots 风格每词采样上限
  const SAMPLE_STEP_CSS = 2.45;     // 素材 dots 风格采样步长
  const GRID_SNAP_CSS = 2.4;        // 点阵栅格对齐
  const EMITTER_PITCH = 6;          // 山峰点阵间距
  const EMITTER_MAX_H = 46;         // 山峰最大高度（输入框比素材卡片矮，按比例收）

  // 「粒子落地 → 实体字显形 → 交接给可编辑草稿」的交叉溶解参数
  // 旧值只在 FLIGHT_SEC*0.86 处一次性加 is-crystallized（blur 4px→0，420ms ease），
  // 而此刻粒子仍在 0.96 高亮脉冲态 → 亮度先叠加再骤降，最后一下发硬。
  // 现在：字形提前在 0.58 处以极低不透明度起显（is-crystallizing），0.8 处补满（is-crystallized）；
  // 同时粒子在飞行后段提前衰减、落地后按同一进度把点阵淡掉，两条曲线重叠衔接。
  const CRYSTAL_START_RATIO = 0.58;   // 字形开始起显（相对单粒子飞行时长）
  const CRYSTAL_FULL_RATIO = 0.8;     // 字形补满清晰
  const CRYSTAL_INITIAL_BLUR_PX = 2.2; // 初始模糊半径下调（原 4px 显形瞬间过硬）
  const HANDOVER_SEC = 0.34;          // 粒子淡出与字形淡入共用的交叉窗口
  const HANDOFF_ALIGN_MS = 190;       // 幽灵层对齐真实草稿的过渡时长，对齐完成后才写入草稿

  const PARTICLE_CSS = `
.ag-np-ghost-text { transition: opacity 220ms ease; }
.ag-np-ghost-text.ag-np-particle-pending { opacity: 0; transition: none; } /* 进入组字态时不过渡，避免文字先闪现再淡出；揭示时才淡入 */
.ag-np-ghost-text.ag-np-composing { opacity: 1; transition: none; }
.ag-np-ghost-text.ag-np-composing .ag-np-glyph-token { opacity: 0; filter: blur(${CRYSTAL_INITIAL_BLUR_PX}px);
  transition: opacity 300ms cubic-bezier(.33,.05,.28,1), filter 360ms cubic-bezier(.33,.05,.28,1); }
.ag-np-ghost-text.ag-np-composing .ag-np-glyph-token.is-crystallizing { opacity: .46; filter: blur(1.05px); }
.ag-np-ghost-text.ag-np-composing .ag-np-glyph-token.is-crystallized { opacity: 1; filter: blur(0); }
.ag-np-particle-canvas { position: fixed; pointer-events: none; z-index: 2147483000; transition: opacity 200ms cubic-bezier(.33,.05,.28,1); }
.ag-np-particle-canvas.ag-np-particle-fading { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .ag-np-ghost-text, .ag-np-ghost-text .ag-np-glyph-token { transition: none; filter: none; }
  .ag-np-particle-canvas { display: none; }
}
`;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { const x = 1 - clamp(t, 0, 1); return 1 - x * x * x; }
  function easeInOutCubic(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function smoothstep(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function hash2D(x, y, seed) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashSeed(text) {
    let h = 2166136261;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /** 素材 tokenizeText：英文按单词（带紧邻标点），中文按 1~2 字语块；保留空格与换行 */
  function tokenizeText(raw) {
    const text = String(raw || '');
    if (!text.trim()) return [];
    const tokens = [];
    text.split(/\r?\n/).forEach((line, lineIdx) => {
      if (lineIdx > 0) tokens.push({ type: 'br' });
      const hasCJK = /[㐀-鿿豈-﫿]/.test(line);
      if (!hasCJK) {
        const parts = line.split(/(\s+)/).filter((p) => p !== '');
        for (const p of parts) tokens.push(/^\s+$/.test(p) ? { type: 'space', text: p } : { type: 'token', text: p });
        return;
      }
      const re = /[A-Za-z0-9_.'@#/-]+|[㐀-鿿豈-﫿]{1,2}[，。！？、；：,.!?;:）)」』”]?|[，。！？、；：,.!?;:（(「『“）)」』”]|\s+|./g;
      for (const seg of (line.match(re) || [])) {
        if (/^\s+$/.test(seg)) tokens.push({ type: 'space', text: seg });
        else if (/^[，。！？、；：,.!?;:）)」』”]$/.test(seg) && tokens.length && tokens[tokens.length - 1].type === 'token') tokens[tokens.length - 1].text += seg;
        else tokens.push({ type: 'token', text: seg });
      }
    });
    return tokens;
  }

  /** 逐词起飞时间（秒，相对动画起点）：按素材权重（词长、逗号停顿、句末停顿）分配到压缩后的组字窗口 */
  function buildTokenSchedule(tokenTexts) {
    const list = Array.isArray(tokenTexts) ? tokenTexts : [];
    if (!list.length) return { starts: [], assembleSec: 0, totalSec: PREP_SEC + SETTLE_SEC };
    const weights = list.map((s) => {
      let w = 1 + Math.min(String(s).length, 8) * 0.1;
      if (/[,，、;；]$/.test(s)) w += 0.72;
      if (/[.。!?！？]$/.test(s)) w += 0.35;
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    const assembleSec = Math.min(MAX_ASSEMBLE_SEC, Math.max(0, (list.length - 1) * TOKEN_GAP_SEC));
    const starts = [];
    let acc = 0;
    for (let i = 0; i < list.length; i++) {
      starts.push(PREP_SEC + (list.length > 1 ? (acc / (total - weights[list.length - 1] || 1)) : 0) * assembleSec);
      acc += weights[i];
    }
    const lastLand = starts[starts.length - 1] + FLIGHT_SEC * 1.12 + 0.11 + 0.055 + HOLD_SEC * 1.12 + MELT_SEC;
    return { starts, assembleSec, totalSec: Math.max(lastLand, PREP_SEC + assembleSec + SETTLE_SEC) };
  }

  /** 素材 sampleEmitterHeight：主峰 + 左右副峰 + 波纹，两端渐隐（u 为 0..1 横向位置） */
  function sampleEmitterHeightAt(u, centerX, wavePhase, emitterHeight) {
    const dist = u - centerX;
    const mainBell = Math.exp(-(dist * dist) / 0.045);
    const subL = Math.exp(-Math.pow(u - (centerX - 0.14), 2) / 0.011) * (0.4 + 0.34 * Math.sin(wavePhase * 1.15 + 0.8));
    const subR = Math.exp(-Math.pow(u - (centerX + 0.14), 2) / 0.011) * (0.4 + 0.34 * Math.cos(wavePhase * 0.95 - 0.6));
    const ripple = 0.78 + 0.16 * Math.sin(u * 26 + wavePhase * 1.45) + 0.12 * Math.cos(u * 44 - wavePhase * 2.1);
    const edgeMask = smoothstep(0.06, 0.22, u) * (1 - smoothstep(0.78, 0.94, u));
    return Math.max(0, (mainBell * 0.92 + subL * 0.4 + subR * 0.4) * ripple * emitterHeight * edgeMask);
  }

  function bezierAt(p, e) {
    const inv = 1 - e;
    return {
      x: inv * inv * inv * p.x0 + 3 * inv * inv * e * p.c1x + 3 * inv * e * e * p.c2x + e * e * e * p.tx,
      y: inv * inv * inv * p.y0 + 3 * inv * inv * e * p.c1y + 3 * inv * e * e * p.c2y + e * e * e * p.ty
    };
  }

  function ensureParticleStyles(doc) {
    try {
      if (!doc || !doc.head) return;
      const existing = doc.getElementById(PARTICLE_STYLE_ID);
      if (existing) { if (existing.textContent !== PARTICLE_CSS) existing.textContent = PARTICLE_CSS; return; }
      const st = doc.createElement('style');
      st.id = PARTICLE_STYLE_ID;
      st.textContent = PARTICLE_CSS;
      doc.head.appendChild(st);
    } catch { }
  }

  function prefersReducedMotion(win) {
    try {
      return Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch { return false; }
  }

  function isDocumentHidden(doc) {
    try {
      return Boolean(doc && (doc.visibilityState === 'hidden' || doc.hidden === true));
    } catch { return false; }
  }

  function parseRgb(raw) {
    const m = String(raw || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }

  /** 素材 sampleGlyphStrokePoints：离屏 2x 画布按真实字体绘制词，按点阵步长采样笔画并对齐点阵栅格（坐标相对舞台） */
  function sampleTokenPoints(doc, win, span, stageRect, offCtx) {
    const r = span.getBoundingClientRect();
    const ox = r.left - stageRect.left;
    const oy = r.top - stageRect.top;
    const ow = Math.max(4, r.width);
    const oh = Math.max(12, r.height);
    const text = span.textContent || '';
    if (!text.trim() || !offCtx) return { rect: { x: ox, y: oy, w: ow, h: oh }, points: [] };
    const cs = win.getComputedStyle(span);
    const fontSize = parseFloat(cs.fontSize) || 14;
    const scale = 2;
    const pad = 4;
    const cw = Math.ceil((ow + pad * 2) * scale);
    const ch = Math.ceil((oh + pad * 2) * scale);
    const cv = offCtx.canvas;
    if (cv.width < cw) cv.width = cw;
    if (cv.height < ch) cv.height = ch;
    offCtx.setTransform(scale, 0, 0, scale, 0, 0);
    offCtx.clearRect(0, 0, ow + pad * 2, oh + pad * 2);
    offCtx.font = `${cs.fontStyle || 'normal'} ${cs.fontWeight || 400} ${fontSize}px ${cs.fontFamily || 'sans-serif'}`;
    offCtx.textAlign = 'left';
    offCtx.textBaseline = 'alphabetic';
    offCtx.fillStyle = '#ffffff';
    const metrics = offCtx.measureText(text);
    const asc = metrics.fontBoundingBoxAscent || fontSize * 0.82;
    const desc = metrics.fontBoundingBoxDescent || fontSize * 0.22;
    const baselineY = (oh - (asc + desc)) * 0.5 + asc;
    const alignX = clamp((ow - (metrics.width || ow)) * 0.5, -2, 2);
    offCtx.fillText(text, pad + alignX, pad + baselineY);
    let data;
    try { data = offCtx.getImageData(0, 0, cw, ch).data; } catch { return { rect: { x: ox, y: oy, w: ow, h: oh }, points: [] }; }
    const raw = [];
    for (let y = pad; y <= pad + oh; y += SAMPLE_STEP_CSS) {
      for (let x = pad; x <= pad + ow; x += SAMPLE_STEP_CSS) {
        const px = clamp(Math.round(x * scale), 0, cw - 1);
        const py = clamp(Math.round(y * scale), 0, ch - 1);
        const a = data[(py * cw + px) * 4 + 3];
        if (a > 88) {
          const gx = Math.round((ox + (x - pad)) / GRID_SNAP_CSS) * GRID_SNAP_CSS;
          const gy = Math.round((oy + (y - pad)) / GRID_SNAP_CSS) * GRID_SNAP_CSS;
          raw.push({ x: gx, y: gy, weight: a / 255, relX: clamp((gx - ox) / Math.max(1, ow), 0, 1) });
        }
      }
    }
    if (!raw.length) {
      raw.push({ x: ox + ow * 0.5, y: oy + oh * 0.55, weight: 1, relX: 0.5 });
    }
    let points = raw;
    if (raw.length > MAX_POINTS_PER_TOKEN) {
      points = [];
      const stride = raw.length / MAX_POINTS_PER_TOKEN;
      for (let i = 0; i < MAX_POINTS_PER_TOKEN; i++) points.push(raw[Math.floor(i * stride)]);
    }
    return { rect: { x: ox, y: oy, w: ow, h: oh }, points };
  }

  /**
   * 启动组字。返回 { cancel, finishNow, isRunning }；不能播放时返回 null 并保证文字可见。
   * opts: { document, window, ghostEl, textEl, text, stageEl?, onDone }
   */
  function startParticleCompose(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    const { ghostEl, textEl, text } = opts;
    const reveal = () => { try { textEl && textEl.classList && textEl.classList.remove('ag-np-particle-pending'); } catch { } };
    if (!doc || !ghostEl || !textEl || !text) { reveal(); return null; }
    if (prefersReducedMotion(win) || isDocumentHidden(doc)) { reveal(); return null; }
    ensureParticleStyles(doc);

    // 舞台：整个输入框（山峰从输入框底边升起），没有就退回幽灵层
    const stageEl = opts.stageEl || ghostEl;
    let stage;
    try {
      const sr = stageEl.getBoundingClientRect();
      const tr = textEl.getBoundingClientRect();
      if (!(tr.width > 0 && tr.height > 0) || !(sr.width > 0 && sr.height > 0)) { reveal(); return null; }
      const top = Math.min(sr.top, tr.top - 6);
      const bottom = Math.max(sr.bottom, tr.bottom + 24);
      stage = { left: sr.left, top, width: sr.width, height: bottom - top };
    } catch { reveal(); return null; }

    // 把幽灵文字拆成词 span，逐词凝结；原文本快照用于取消时还原
    const originalNodes = Array.from(textEl.childNodes || []);
    const tokens = tokenizeText(text);
    const spans = [];
    try {
      textEl.textContent = '';
      for (const tk of tokens) {
        if (tk.type === 'br') textEl.appendChild(doc.createElement('br'));
        else if (tk.type === 'space') textEl.appendChild(doc.createTextNode(tk.text));
        else {
          const sp = doc.createElement('span');
          sp.className = 'ag-np-glyph-token';
          sp.textContent = tk.text;
          textEl.appendChild(sp);
          spans.push(sp);
        }
      }
    } catch { reveal(); return null; }
    textEl.classList.remove('ag-np-particle-pending');
    textEl.classList.add('ag-np-composing');

    const restoreText = () => {
      try {
        textEl.classList.remove('ag-np-composing');
        // 交接时临时写入的颜色 / 过渡 / 字重必须清掉，否则幽灵层复用时会带上草稿色或卡在过渡态
        if (textEl.style) {
          textEl.style.transition = '';
          textEl.style.color = '';
          textEl.style.fontWeight = '';
          textEl.style.letterSpacing = '';
          textEl.style.opacity = '';
        }
        textEl.textContent = '';
        for (const n of originalNodes) textEl.appendChild(n);
        if (!originalNodes.length) textEl.textContent = text;
      } catch { }
    };
    if (!spans.length) { restoreText(); reveal(); return null; }

    // 点色：跟随输入框正文颜色（深色主题亮点、浅色主题暗点）
    let ink = [255, 255, 255];
    try {
      const host = ghostEl.parentElement || stageEl;
      ink = parseRgb(win.getComputedStyle(host).color) || parseRgb(win.getComputedStyle(textEl).color) || ink;
    } catch { }
    const inkCss = (a) => `rgba(${ink[0] | 0}, ${ink[1] | 0}, ${ink[2] | 0}, ${clamp(a, 0, 1).toFixed(3)})`;

    let offCtx = null;
    try {
      const off = doc.createElement('canvas');
      offCtx = off.getContext && off.getContext('2d', { willReadFrequently: true });
    } catch { offCtx = null; }
    const stageRectAbs = { left: stage.left, top: stage.top };
    const samples = spans.map((sp) => sampleTokenPoints(doc, win, sp, stageRectAbs, offCtx));
    if (!samples.some((s) => s.points.length)) { restoreText(); reveal(); return null; }
    const schedule = buildTokenSchedule(spans.map((s) => s.textContent || ''));

    const dpr = Math.min(2, (win && win.devicePixelRatio) || 1);
    const canvas = doc.createElement('canvas');
    canvas.className = 'ag-np-particle-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-ag-ws-owned', 'true');
    canvas.width = Math.ceil(stage.width * dpr);
    canvas.height = Math.ceil(stage.height * dpr);
    canvas.style.left = `${stage.left}px`;
    canvas.style.top = `${stage.top}px`;
    canvas.style.width = `${stage.width}px`;
    canvas.style.height = `${stage.height}px`;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) { restoreText(); reveal(); return null; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    (doc.body || doc.documentElement).appendChild(canvas);

    const W = stage.width;
    const H = stage.height;
    const rnd = mulberry32(hashSeed(text));
    const sim = { t: 0, wave: 0, energy: 0, height: 0, alpha: 0, cx: 0.5, targetCx: 0.5, lastBurst: -10 };
    const triggered = new Set();
    const particles = [];
    const reveals = [];
    const sparks = [];
    // 每个词的字形淡入起点（秒）：粒子按同一进度反向衰减，两条曲线重叠衔接
    const revealStartByToken = new Array(spans.length).fill(null);

    const triggerToken = (i) => {
      if (triggered.has(i)) return;
      triggered.add(i);
      const { rect, points } = samples[i];
      sim.targetCx = lerp(0.5, clamp((rect.x + rect.w * 0.5) / Math.max(1, W), 0.14, 0.86), 0.34);
      sim.lastBurst = sim.t;
      for (const pt of points) {
        const crestX = W * sim.cx;
        const x0 = crestX + (rnd() - 0.5) * 68;
        const y0 = H - Math.max(10, sim.height * (0.62 + rnd() * 0.34));
        const dx = pt.x - x0;
        const lift = clamp(Math.abs(dx) * 0.2 + 34, 30, 82);
        particles.push({
          x0, y0,
          c1x: x0 + dx * 0.18 + (rnd() - 0.5) * 26,
          c1y: Math.min(y0 - lift, (y0 + pt.y) * 0.5 - 18) + (rnd() - 0.5) * 14,
          c2x: lerp(x0, pt.x, 0.76) + (rnd() - 0.5) * 16,
          c2y: pt.y - 12 + (rnd() - 0.5) * 14,
          tx: pt.x, ty: pt.y, weight: pt.weight,
          delay: pt.relX * 0.11 + rnd() * 0.055,
          flight: FLIGHT_SEC * (0.86 + rnd() * 0.26),
          hold: HOLD_SEC * (0.88 + rnd() * 0.24),
          melt: MELT_SEC,
          seed: Math.floor(rnd() * 9999),
          size: 0.95 + pt.weight * 0.75,
          token: i,
          age: 0, px: x0, py: y0, cx: x0, cy: y0, started: false, stage: 'wait', u: 0
        });
      }
      // 两级显形：先极低不透明度的「微虚」起显，再补满清晰，避免最后一下硬台阶
      const atStart = sim.t + FLIGHT_SEC * CRYSTAL_START_RATIO;
      const atFull = sim.t + FLIGHT_SEC * CRYSTAL_FULL_RATIO;
      revealStartByToken[i] = atStart;
      reveals.push({ span: spans[i], at: atStart, stage: 'crystallizing' });
      reveals.push({ span: spans[i], at: atFull, stage: 'crystallized' });
    };

    const emitterEnvelope = (t) => {
      if (t < PREP_SEC) {
        const ramp = easeOutCubic(t / PREP_SEC);
        return { energy: 0.28 * ramp, alpha: ramp, maxH: EMITTER_MAX_H * 0.9 };
      }
      const assembleEnd = PREP_SEC + schedule.assembleSec + 0.25;
      if (t < assembleEnd) {
        const wave = 0.46 + 0.18 * Math.sin(t * 6.8) + 0.14 * Math.sin(t * 11.4 + 1.1) + 0.1 * Math.cos(t * 3.9);
        const since = sim.t - sim.lastBurst;
        const burst = since >= 0 && since < 0.38 ? Math.sin((1 - since / 0.38) * Math.PI * 0.5) * 0.34 : 0;
        return { energy: clamp(wave * 0.78 + burst, 0.24, 0.98), alpha: 1, maxH: EMITTER_MAX_H };
      }
      const u = clamp((t - assembleEnd) / SETTLE_SEC, 0, 1);
      const fade = 1 - easeInOutCubic(u);
      return { energy: 0.35 * fade, alpha: fade, maxH: EMITTER_MAX_H * 0.68 * fade };
    };

    const renderEmitter = () => {
      if (sim.alpha <= 0.01 || sim.height <= 0.8) return;
      // 底部柔光
      const gcx = W * sim.cx;
      const radius = Math.max(60, 76 + sim.height * 1.5);
      const grad = ctx.createRadialGradient(gcx, H + 10, 4, gcx, H + 10, radius);
      const glow = clamp(0.13 * sim.alpha * (0.4 + sim.energy * 0.6), 0, 0.17);
      grad.addColorStop(0, inkCss(glow));
      grad.addColorStop(0.45, inkCss(glow * 0.35));
      grad.addColorStop(1, inkCss(0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, H - radius, W, radius);
      // 点阵山峰
      const cols = Math.floor(W / EMITTER_PITCH);
      const maxRows = Math.ceil((sim.height + 12) / EMITTER_PITCH);
      const tick = Math.floor(sim.t * 16);
      for (let c = 3; c < cols - 3; c++) {
        const x = c * EMITTER_PITCH + EMITTER_PITCH * 0.5;
        const u = x / W;
        const colH = sampleEmitterHeightAt(u, sim.cx, sim.wave, sim.height);
        if (colH < 0.9) continue;
        const core = Math.exp(-Math.pow((u - sim.cx) / 0.25, 2));
        for (let r = 0; r < maxRows; r++) {
          const d = r * EMITTER_PITCH;
          if (d > colH + 3.5) break;
          const v = clamp(1 - d / Math.max(5, colH + 3), 0, 1);
          const twinkle = 0.82 + 0.32 * hash2D(c, r, tick);
          if (v < 0.18 && twinkle < 0.95) continue;
          const intensity = clamp(Math.pow(v, 0.82) * (0.46 + 0.54 * core) * twinkle, 0, 1);
          ctx.fillStyle = inkCss(clamp((0.14 + intensity * 0.82) * sim.alpha, 0.04, 0.95));
          ctx.beginPath();
          ctx.arc(x, H - 5 - d, 0.55 + intensity * 1.95, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    let raf = 0;
    let stopped = false;
    let paused = false;
    let lastTs = null;
    const raf_ = (cb) => (win && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(cb) : setTimeout(() => cb(Date.now()), 16));
    const caf_ = (id) => (win && typeof win.cancelAnimationFrame === 'function' ? win.cancelAnimationFrame(id) : clearTimeout(id));
    let reducedMotionMql = null;
    let listenersCleaned = false;

    const releaseTransientParticles = () => {
      particles.length = 0;
      sparks.length = 0;
      try { ctx.clearRect(0, 0, W, H); } catch { }
    };

    const pauseForBackground = () => {
      if (stopped || paused) return;
      paused = true;
      if (raf) {
        caf_(raf);
        raf = 0;
      }
      lastTs = null;
      releaseTransientParticles();
    };

    const resumeFromBackground = () => {
      if (stopped || !paused) return;
      if (isDocumentHidden(doc)) return;
      if (prefersReducedMotion(win)) {
        finish(true);
        return;
      }
      if (textEl.isConnected === false || ghostEl.isConnected === false) {
        finish(false);
        return;
      }
      paused = false;
      lastTs = null;
      // 已触发过且因后台休眠释放粒子的词直接平滑凝结，避免重回前台出现缺失
      for (const idx of triggered) {
        const sp = spans[idx];
        if (sp && sp.classList) {
          sp.classList.remove('is-crystallizing');
          sp.classList.add('is-crystallized');
        }
      }
      for (let i = reveals.length - 1; i >= 0; i--) {
        if (reveals[i]?.span?.classList?.contains?.('is-crystallized')) {
          reveals.splice(i, 1);
        }
      }
      const allTriggered = triggered.size >= spans.length;
      if (sim.t >= schedule.totalSec || (allTriggered && !reveals.length)) {
        finish(true);
        return;
      }
      if (!raf) raf = raf_(frame);
    };

    const onVisibilityChange = () => {
      if (stopped) return;
      if (isDocumentHidden(doc)) {
        pauseForBackground();
      } else {
        resumeFromBackground();
      }
    };

    const onReducedMotionChange = (ev) => {
      if (stopped) return;
      const reduced = Boolean(ev && typeof ev.matches === 'boolean' ? ev.matches : prefersReducedMotion(win));
      if (reduced) {
        if (raf) { caf_(raf); raf = 0; }
        releaseTransientParticles();
        finish(true);
      }
    };

    const cleanupListeners = () => {
      if (listenersCleaned) return;
      listenersCleaned = true;
      try { doc.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      if (reducedMotionMql) {
        try {
          if (typeof reducedMotionMql.removeEventListener === 'function') {
            reducedMotionMql.removeEventListener('change', onReducedMotionChange);
          } else if (typeof reducedMotionMql.removeListener === 'function') {
            reducedMotionMql.removeListener(onReducedMotionChange);
          }
        } catch { }
        reducedMotionMql = null;
      }
    };

    try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
    try {
      if (win && typeof win.matchMedia === 'function') {
        reducedMotionMql = win.matchMedia('(prefers-reduced-motion: reduce)');
        if (reducedMotionMql) {
          if (typeof reducedMotionMql.addEventListener === 'function') {
            reducedMotionMql.addEventListener('change', onReducedMotionChange);
          } else if (typeof reducedMotionMql.addListener === 'function') {
            reducedMotionMql.addListener(onReducedMotionChange);
          }
        }
      }
    } catch { reducedMotionMql = null; }

    /**
     * 交接对齐：把幽灵层的排版 / 颜色 / 透明度对齐到真实可编辑草稿，
     * 让「幽灵文字 → 输入框草稿」在同一帧上像素级重合，消除切换瞬间的亮度与清晰度跳变。
     * 返回 true 表示正在播放颜色过渡（调用方等它走完再写入草稿）。
     */
    const alignGhostForHandoff = () => {
      try {
        let editor = opts.editorEl || null;
        if (!editor) {
          const anchorParent = ghostEl.parentElement;
          editor = anchorParent && typeof anchorParent.querySelector === 'function'
            ? anchorParent.querySelector('[data-lexical-editor="true"][contenteditable="true"], textarea, [contenteditable="true"]')
            : null;
        }
        const alignMod = win ? win.AGNextPromptAlignment : null;
        if (editor && alignMod && typeof alignMod.syncAlignedInlineGhostGeometry === 'function') {
          alignMod.syncAlignedInlineGhostGeometry(ghostEl, editor, ghostEl.parentElement, win);
        }
        if (!editor || !win || typeof win.getComputedStyle !== 'function') return false;
        const paragraph = typeof editor.querySelector === 'function'
          ? editor.querySelector('p, [data-lexical-text="true"]')
          : null;
        const cs = win.getComputedStyle(editor);
        const pcs = paragraph ? win.getComputedStyle(paragraph) : cs;
        const targetColor = String(pcs?.color || cs?.color || '').trim();
        if (!targetColor) return false;
        const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (norm(textEl.style.color || win.getComputedStyle(textEl).color) === norm(targetColor)) {
          // 颜色已经一致：只把字重 / 字距对齐，不需要过渡
          if (pcs?.fontWeight) textEl.style.fontWeight = pcs.fontWeight;
          if (pcs?.letterSpacing) textEl.style.letterSpacing = pcs.letterSpacing;
          return false;
        }
        textEl.style.transition = `color ${HANDOFF_ALIGN_MS}ms cubic-bezier(.33,.05,.28,1), opacity ${HANDOFF_ALIGN_MS}ms cubic-bezier(.33,.05,.28,1)`;
        if (pcs?.fontWeight) textEl.style.fontWeight = pcs.fontWeight;
        if (pcs?.letterSpacing) textEl.style.letterSpacing = pcs.letterSpacing;
        // 强制一次样式提交，保证颜色过渡从当前色开始而不是直接跳到目标色
        try { void textEl.offsetWidth; } catch { }
        textEl.style.color = targetColor;
        return true;
      } catch {
        return false;
      }
    };

    const finish = (completed) => {
      if (stopped) return;
      stopped = true;
      paused = false;
      if (raf) { caf_(raf); raf = 0; }
      cleanupListeners();
      releaseTransientParticles();
      reveals.length = 0;
      triggered.clear();
      // 文字一次性全部凝结清晰（未显形的词补齐），画布淡出
      for (const sp of spans) {
        sp.classList.remove('is-crystallizing');
        sp.classList.add('is-crystallized');
      }
      canvas.classList.add('ag-np-particle-fading');
      setTimeout(() => { try { canvas.remove(); } catch { } }, 210);
      if (!completed) { restoreText(); reveal(); return; }
      // 交割：先对齐幽灵层与真实草稿的排版 / 颜色，再写入草稿并撤掉幽灵层
      const handoff = () => {
        if (typeof opts.onDone === 'function') { try { opts.onDone(); } catch { } }
        setTimeout(() => {
          try {
            if (textEl.isConnected) { restoreText(); reveal(); }
          } catch { }
        }, 260);
      };
      if (!alignGhostForHandoff()) { handoff(); return; }
      setTimeout(handoff, HANDOFF_ALIGN_MS);
    };

    const frame = (ts) => {
      raf = 0;
      if (stopped || paused) return;
      if (isDocumentHidden(doc)) {
        pauseForBackground();
        return;
      }
      if (prefersReducedMotion(win)) {
        finish(true);
        return;
      }
      if (lastTs === null) lastTs = ts;
      const dt = clamp((ts - lastTs) / 1000, 0, 0.05);
      lastTs = ts;
      sim.t += dt;
      sim.wave += dt * 3.6;
      for (let i = 0; i < schedule.starts.length; i++) if (sim.t >= schedule.starts[i]) triggerToken(i);
      const env = emitterEnvelope(sim.t);
      sim.energy = lerp(sim.energy, env.energy, clamp(dt * (env.energy > sim.energy ? 9.5 : 5.5), 0, 1));
      sim.height = lerp(sim.height, env.energy * env.maxH, clamp(dt * 7.8, 0, 1));
      sim.alpha = lerp(sim.alpha, env.alpha, clamp(dt * 6.5, 0, 1));
      sim.cx = lerp(sim.cx, sim.targetCx, clamp(dt * 3.2, 0, 1));
      for (let i = reveals.length - 1; i >= 0; i--) {
        if (sim.t < reveals[i].at) continue;
        const rv = reveals[i];
        // 已显形的字不会再退回「微虚」态；两级类名都保留，CSS 过渡自然补间
        if (rv.stage === 'crystallizing') {
          if (!rv.span.classList.contains('is-crystallized')) rv.span.classList.add('is-crystallizing');
        } else {
          rv.span.classList.remove('is-crystallizing');
          rv.span.classList.add('is-crystallized');
        }
        reveals.splice(i, 1);
      }
      if (sim.alpha > 0.35 && sim.height > 14 && rnd() < dt * 15) {
        sparks.push({ x: W * sim.cx + (rnd() - 0.5) * 110, y: H - sim.height * (0.45 + rnd() * 0.45), vx: (rnd() - 0.5) * 14, vy: -(16 + rnd() * 22), age: 0, life: 0.45 + rnd() * 0.4, size: 0.65 + rnd() * 0.9 });
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age < p.delay) continue;
        const a = p.age - p.delay;
        if (a >= p.flight + p.hold + p.melt) { particles.splice(i, 1); continue; }
        p.px = p.cx; p.py = p.cy;
        if (a <= p.flight) {
          const u = clamp(a / p.flight, 0, 1);
          const pos = bezierAt(p, easeInOutCubic(u));
          p.cx = pos.x; p.cy = pos.y; p.stage = 'flight'; p.u = u;
          if (!p.started) { p.px = p.cx; p.py = p.cy; p.started = true; }
        } else if (a <= p.flight + p.hold) {
          p.cx = p.tx; p.cy = p.ty; p.px = p.tx; p.py = p.ty; p.stage = 'lock'; p.u = (a - p.flight) / p.hold;
        } else {
          p.cx = p.tx; p.cy = p.ty; p.stage = 'melt'; p.u = (a - p.flight - p.hold) / p.melt;
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.age >= s.life) sparks.splice(i, 1);
      }

      ctx.clearRect(0, 0, W, H);
      renderEmitter();
      for (const s of sparks) {
        const a = Math.sin((s.age / s.life) * Math.PI) * 0.38 * sim.alpha;
        if (a < 0.015) continue;
        ctx.fillStyle = inkCss(a);
        ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2); ctx.fill();
      }
      const tick = Math.floor(sim.t * 20);
      ctx.lineCap = 'round';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!p.started) continue;
        // 字形淡入进度：粒子据此反向衰减，亮度总和保持连续（不再出现「点很亮 + 字突然全亮」的尖峰）
        const revealAt = revealStartByToken[p.token];
        const fade = revealAt == null ? 0 : smoothstep(0, 1, clamp((sim.t - revealAt) / HANDOVER_SEC, 0, 1));
        let alpha; let radius = p.size;
        if (p.stage === 'flight') {
          // 飞行前段渐亮、后段提前柔和衰减，避免落点一瞬间最亮
          alpha = smoothstep(0, 0.16, p.u) * (0.42 + 0.44 * p.u) * (1 - 0.5 * smoothstep(0.56, 1, p.u));
          radius = p.size * (0.68 + 0.42 * p.u);
          ctx.strokeStyle = inkCss(alpha * 0.28 * (1 - 0.6 * fade));
          ctx.lineWidth = Math.max(0.7, radius * 0.7);
          ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.cx, p.cy); ctx.stroke();
        } else if (p.stage === 'lock') {
          const pulse = 0.86 + 0.14 * hash2D(p.seed, i, tick);
          alpha = 0.62 * pulse * (1 - 0.9 * fade);
          radius = (0.95 + p.weight * 0.55) * (0.94 + 0.1 * Math.sin(p.u * Math.PI)) * (1 - 0.18 * fade);
        } else {
          alpha = (1 - easeOutCubic(p.u)) * 0.9 * (1 - 0.82 * fade);
          radius = (0.95 + p.weight * 0.45) * (1 - p.u * 0.45);
        }
        if (alpha < 0.025 || radius <= 0.1) continue;
        ctx.fillStyle = inkCss(alpha);
        ctx.beginPath(); ctx.arc(p.cx, p.cy, radius, 0, Math.PI * 2); ctx.fill();
      }

      const allTriggered = triggered.size >= spans.length;
      if (sim.t >= schedule.totalSec || (allTriggered && !particles.length && !reveals.length && sim.alpha < 0.03 && sim.t > PREP_SEC + schedule.assembleSec)) {
        finish(true);
        return;
      }
      raf = raf_(frame);
    };
    raf = raf_(frame);

    return {
      cancel() { finish(false); },
      finishNow() { finish(true); },
      isRunning() { return !stopped; },
      isPaused() { return paused; },
      hasActiveFrame() { return Boolean(raf); },
      getParticleCount() { return particles.length + sparks.length; },
      tokenCount: spans.length,
      totalSec: schedule.totalSec
    };
  }

  const exported = {
    PARTICLE_STYLE_ID,
    PARTICLE_CSS,
    PREP_SEC,
    TOKEN_GAP_SEC,
    MAX_ASSEMBLE_SEC,
    FLIGHT_SEC,
    SETTLE_SEC,
    EMITTER_MAX_H,
    MAX_POINTS_PER_TOKEN,
    CRYSTAL_START_RATIO,
    CRYSTAL_FULL_RATIO,
    CRYSTAL_INITIAL_BLUR_PX,
    HANDOVER_SEC,
    HANDOFF_ALIGN_MS,
    tokenizeText,
    buildTokenSchedule,
    sampleEmitterHeightAt,
    bezierAt,
    easeOutCubic,
    easeInOutCubic,
    hashSeed,
    ensureParticleStyles,
    startParticleCompose
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (rootScope && typeof rootScope === 'object') rootScope.AGNextPromptParticles = exported;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
