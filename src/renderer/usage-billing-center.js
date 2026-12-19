// Shared by the settings shadow root and the personal usage page.
function createUsageBillingCenter(deps) {
  const hour = 3600000, day = 24 * hour;
  const spans = { five: 5 * hour, week: 7 * day };
  const colors = ['#56B2FF', '#F59B52', '#45C97A', '#C49CDB', '#DE7881', '#70C6C6'];
  const tr = key => deps.t('usageBilling.' + key);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const pad = n => String(n).padStart(2, '0');
  const date = (ms, year = false) => {
    const d = new Date(ms);
    return (year ? d.getFullYear() + '/' : '') + pad(d.getMonth() + 1) + '/' + pad(d.getDate());
  };
  const clock = ms => pad(new Date(ms).getHours()) + ':' + pad(new Date(ms).getMinutes());
  const stamp = (ms, now) => (date(ms, true) === date(now, true) ? tr('today') : date(ms)) + ' ' + clock(ms);
  const locale = () => deps.locale?.() || 'en';
  const amount = n => Number(n).toLocaleString(locale(), { maximumFractionDigits: 2 });
  const usd = n => n == null ? '—' : '$' + n.toFixed(n > 0 && n < .01 ? 5 : 2);
  const pct = (a, b) => b ? (a * 100 / b).toFixed(1) + '%' : '—';
  const shift = (ms, n) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  };
  function countdown(ms) {
    const minutes = Math.ceil(ms / 60000);
    const units = [[Math.floor(minutes / 1440), 'day'], [Math.floor(minutes / 60) % 24, 'hour'], [minutes % 60, 'minute']];
    return units.filter(([n]) => n).slice(0, 2).map(([n, unit]) =>
      new Intl.NumberFormat(locale(), { style: 'unit', unit, unitDisplay: 'short' }).format(n)
    ).join(locale().startsWith('zh') ? '' : ' ');
  }

  function windows(snapshot, now) {
    const result = [];
    for (const pool of snapshot?.pools || []) {
      if (pool.noPermission) continue;
      const key = pool.poolKey;
      const label = key === 'shared_gemini_main' ? 'Gemini' : key === 'shared_3p_pool' ? 'Claude / GPT' : pool.poolLabel || pool.label || key;
      if (pool.isEnterpriseShared) {
        result.push({ key, label, shared: true, estimate: pool.tokenEstimate || pool.primaryBucket?.tokenEstimate });
        continue;
      }
      for (const b of pool.buckets || []) {
        const kind = /^(5h|5hour)$/i.test(b.windowKey || b.windowShort) ? 'five' :
          /^(weekly|7d)$/i.test(b.windowKey || b.windowShort) ? 'week' : null;
        if (!kind || b.remainingFraction == null) continue;
        const end = Number(b.resetAtMs) || Date.parse(b.resetTimeIso || b.resetTime);
        const start = end - spans[kind];
        const poolId = key + ':' + kind;
        const remaining = Math.round(Math.min(1, Math.max(0, b.remainingFraction)) * 100);
        const row = { pool: poolId, key, label, kind, remaining, end, start, valid: end > now && start <= now };
        const index = result.findIndex(w => w.pool === poolId);
        if (index < 0) result.push(row);
        else if (remaining < result[index].remaining) result[index] = row;
      }
    }
    return result;
  }

  const books = new Map();
  function remember(scope, limits, now, rows, intervals = []) {
    if (!scope || scope === 'anonymous') return { last: {}, events: [] };
    const key = 'ag-usage-resets-v1:' + scope;
    if (!books.has(key)) {
      let saved;
      try { saved = JSON.parse(deps.storage?.getItem(key)); } catch {}
      books.set(key, saved?.last && Array.isArray(saved.events) ? saved : { last: {}, events: [] });
    }
    const book = books.get(key);
    let changed = false;
    const oldest = now - 30 * day;
    function add(pool, resetAtMs, prevRemainingPct, nextResetAtMs, estimated) {
      if (resetAtMs < oldest || resetAtMs > now) return;
      const existing = book.events.find(e => e.pool === pool && Math.abs(e.resetAtMs - resetAtMs) < 60000);
      if (existing && (!existing.estimated || estimated)) return;
      const entry = { pool, resetAtMs, prevRemainingPct, nextResetAtMs, estimated };
      if (existing) Object.assign(existing, entry);
      else book.events.push(entry);
      changed = true;
    }
    // Verify older boundaries using per-account quota comparisons, even if this
    // window was closed when the reset was observed by the collector.
    for (const iv of intervals) {
      if (iv.accountScopeKey !== scope || iv.endAtMs < oldest || iv.endAtMs > now) continue;
      for (const [windowKey, sample] of Object.entries(iv.bucketDeltas || {})) {
        const kind = windowKey === 'weekly' ? 'week' : windowKey === '5h' ? 'five' : null;
        if (!kind || !sample.resetDetected) continue;
        const end = Date.parse(sample.resetTimeIso);
        const start = end - spans[kind];
        if (start >= iv.startAtMs && start <= iv.endAtMs) {
          add(iv.poolKey + ':' + kind, start, sample.startRemainingPct, end, false);
        }
      }
    }
    for (const w of limits) {
      if (!w.valid) continue;
      const prev = book.last[w.pool];
      if (prev && prev.end > w.end) continue;
      const advanced = prev && prev.end < w.end && prev.end <= now;
      const recovered = prev && prev.pct <= 15 && w.remaining >= 95;
      if (advanced || recovered) {
        const at = advanced ? prev.end : now;
        const skipped = w.start - at > 60000;
        add(w.pool, at, prev.pct, skipped ? at + spans[w.kind] : w.end, false);
        if (w.remaining === 100) book.restored = now;
      }
      if (!prev || prev.end !== w.end || prev.pct !== w.remaining) {
        book.last[w.pool] = { end: w.end, pct: w.remaining };
        changed = true;
      }
      const verified = book.events.find(e => !e.estimated && e.pool === w.pool && e.nextResetAtMs === w.end && e.resetAtMs >= w.start - 60000);
      if (verified) w.start = verified.resetAtMs;
      else add(w.pool, w.start, null, w.end, true);
      if (rows) {
        const duration = spans[w.kind];
        const seen = new Set();
        for (const row of rows) {
          if (row.pool !== w.key || row.ts < oldest || row.ts >= w.start) continue;
          const at = w.start - Math.ceil((w.start - row.ts) / duration) * duration;
          if (!seen.has(at)) add(w.pool, at, null, at + duration, true);
          seen.add(at);
        }
      }
    }
    if (changed || book.events.at(-1)?.resetAtMs < oldest) {
      book.events = book.events.filter(e => e.resetAtMs >= oldest).sort((a, b) => b.resetAtMs - a.resetAtMs).slice(0, 60);
      try { deps.storage?.setItem(key, JSON.stringify(book)); } catch {}
    }
    return book;
  }

  function ledger(data, account) {
    const raw = data.usageBilling;
    const labels = raw?.labels || [];
    const scopes = new Set([account.accountScopeKey, account.email, account.accountId].filter(Boolean).map(v => String(v).toLowerCase()));
    const titles = new Map((data.crossSessionInsights?.sessionArchives || []).map(s => [String(s.cascadeId).toLowerCase(), s.title]));
    const rows = [];
    for (const call of raw?.calls || []) {
      const [ts, scope, session, model, level, pool, source, cache, input, output, cost, cacheWrite = 0, exact] = call;
      if (!scopes.has(labels[scope])) continue;
      const id = labels[session], name = labels[model];
      const effort = (labels[level] + ' ' + name).replace(/_/g, ' ').match(/\b(xhigh|extra[ -]?high|high|medium|low)\b/i)?.[1]?.toLowerCase();
      rows.push({ ts, id, title: titles.get(id.toLowerCase()), model: name, exact: labels[exact] || name, cacheWrite, pool: labels[pool],
        effort: effort?.startsWith('extra') ? 'xhigh' : effort === 'low' ? 'light' : effort || 'standard',
        source: ['cli', 'desktop', 'agent'][source], cache, input, output, cost, tokens: cache + input + output, requests: 1 });
    }
    return rows;
  }

  function summarize(rows) {
    let tokens = 0, cost = 0, missing = 0, ts = 0;
    const sources = new Map(), models = new Map();
    for (const r of rows) {
      tokens += r.tokens;
      if (r.cost == null) missing++;
      else cost += r.cost;
      ts = Math.max(ts, r.ts);
      for (const [map, key] of [[sources, r.source], [models, r.model]]) map.set(key, (map.get(key) || 0) + r.tokens);
    }
    const top = map => [...map].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { tokens, cost: missing && missing === rows.length ? null : cost, missing, requests: rows.length,
      source: top(sources), model: top(models), ts };
  }

  function parts(r, metric) {
    if (metric === 'tokens') return [r.cache, r.input, r.output];
    if (metric === 'requests') {
      // Assign each request once, to its largest component.
      const values = parts(r, 'tokens');
      const dominant = values.indexOf(Math.max(...values));
      return values.map((_, i) => +(i === dominant));
    }
    if (r.cost == null) return [0, 0, 0];
    const price = r.price ??= deps.price?.(r);
    const values = [price?.cacheReadCostUSD || 0, (price?.inputCostUSD || 0) + (price?.cacheWriteCostUSD || 0), price?.outputCostUSD || 0];
    const sum = values.reduce((a, b) => a + b, 0);
    return sum ? values.map(v => v * r.cost / sum) : [0, 0, 0, r.cost];
  }

  function series(rows, state, now) {
    const { span, page, group, metric } = state;
    const start = shift(now, 1 - span * (page + 1));
    const end = shift(start, span);
    const days = Array.from({ length: span }, (_, i) => ({ ts: shift(start, i), values: new Map() }));
    const keys = group === 'source' ? ['cli', 'desktop', 'agent'] : group === 'effort' ?
      ['xhigh', 'high', 'medium', 'light', 'standard'] : group === 'parts' ? ['cache', 'input', 'output'] : [];
    const totals = new Map(keys.map(k => [k, 0]));
    for (const row of rows) {
      if (row.ts < start || row.ts >= end) continue;
      const d = days[Math.round((shift(row.ts, 0) - start) / day)];
      const add = (key, value) => {
        d.values.set(key, (d.values.get(key) || 0) + value);
        totals.set(key, (totals.get(key) || 0) + value);
      };
      if (group === 'parts') parts(row, metric).forEach((v, i) => add(keys[i] || 'other', v));
      else {
        const family = row.model.replace(/[ (\-_]+(xhigh|high|low|medium|thinking)\)?$/i, '');
        add(group === 'model' ? family : row[group], row[metric] || 0);
      }
    }
    return { days, totals, start, end, keys: [...totals.keys()] };
  }

  function geometry(width, height, values) {
    const step = width / values.length;
    const w = Math.max(2, Math.min(Math.floor(step) - 2, Math.round(step * (values.length > 10 ? .62 : .39))));
    const max = Math.max(...values, 0);
    return values.map((v, i) => {
      const h = v && max ? Math.max(1, Math.round((height - 3) * v / max)) : 0;
      return { x: Math.round(step * (i + .5) - w / 2), w, topY: height - h, botY: height, h };
    });
  }


  const css = `
    .ub { --ink:var(--ag-host-fg,var(--foreground,#ececef)); --surface:var(--ag-host-bg,var(--ag-hs-surface,var(--background,#191919)));
      --dim:color-mix(in srgb,var(--ink) 73%,var(--surface)); --line:color-mix(in srgb,var(--ink) 11%,transparent);
      --fill:#ececef; --track:rgba(255,255,255,.10); --warn:#edaf65;
      color:var(--ink); background:var(--surface); font:400 14px/1.5 var(--ag-host-font-family,system-ui,sans-serif);
      font-variant-numeric:tabular-nums; max-width:960px; margin:auto; padding:30px 6% 56px; container-type:inline-size;
      overflow-wrap:anywhere; color-scheme:dark; }
    :host([data-theme=light]) .ub,:host([data-panel-tone=light]) .ub,.ub.light {
      --ink:var(--ag-host-fg,var(--foreground,#232329)); --surface:var(--ag-host-bg,var(--ag-hs-surface,var(--background,#fff)));
      --fill:#292930; --track:rgba(0,0,0,.09); --warn:#b75622; color-scheme:light; }
    .ub,.ub * {box-sizing:border-box;min-width:0}
    .ub h1,.ub h2,.ub p {margin:0;line-height:1.5;font-weight:450}
    .ub h1 {font-size:26px;letter-spacing:-.02em}
    .ub h2 {font-size:18px;font-weight:500}
    .ub p,.ub small {font-size:13px;color:var(--dim);font-weight:400}
    .ub section {margin-top:36px}
    .ub button,.ub select {max-width:100%;min-height:32px;padding:5px 12px;border:0;border-radius:12px;
      font:inherit;font-size:13px;color:inherit;background:color-mix(in srgb,var(--ink) 6%,transparent);cursor:pointer;
      transition:transform 150ms cubic-bezier(.23,1,.32,1)}
    .ub select {border:1px solid var(--line);max-width:min(100%,260px);text-overflow:ellipsis}
    .ub option {background:var(--surface);color:var(--ink)}
    .ub button:hover,.ub select:hover {background:var(--line)}
    .ub button:active:not(:disabled){transform:scale(.97)}
    .ub button:disabled {opacity:.35;cursor:default}
    .ub :focus-visible {outline:2px solid var(--ink);outline-offset:2px}
    .ub .row,.ub .set {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .ub .row {justify-content:space-between}
    .ub .tabs {margin:30px 0}
    .ub .set {gap:3px}
    .ub .set button,.ub .bare {background:transparent;color:var(--dim)}
    .ub .set button[aria-pressed=true],.ub .bare:hover,.ub .set button:hover {background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--ink)}
    .ub .rule {border-top:1px solid var(--line);padding-top:14px;margin-top:12px}
    .ub .grow {flex:1 1 200px}
    .ub .notice {gap:14px;margin:34px 0 42px}
    .ub svg {flex:none;vertical-align:middle}
    .ub .limits {background:color-mix(in srgb,var(--ink) 4%,transparent);border:1px solid var(--line);border-radius:16px;padding:16px 18px;margin-top:12px}
    .ub .limit+.limit {margin-top:23px}
    .ub .meter {margin-top:7px;height:7px;border-radius:12px;background:var(--track);overflow:hidden}
    .ub .meter i {display:block;background:var(--fill);height:100%}
    .ub .limit button {padding:0 4px;min-height:26px}
    .ub .mini {display:flex;align-items:end;gap:3px;height:74px;margin:18px 0 8px;border-bottom:1px solid var(--line)}
    .ub .mini i {flex:1;background:var(--dim);border-radius:3px 3px 0 0}
    .ub label {cursor:pointer;padding-block:7px}
    .ub input {appearance:none;width:34px;height:20px;border-radius:12px;background:var(--dim);padding:3px;margin:0;cursor:pointer}
    .ub input:checked {background:var(--ink)}
    .ub input:before {content:"";display:block;width:14px;height:14px;border-radius:50%;background:var(--surface)}
    .ub input:checked:before {margin-inline-start:auto}
    .ub .chart {position:relative;direction:ltr;margin:26px 1.8% 0}
    .ub canvas {display:block;width:100%;height:154px;cursor:crosshair}
    .ub .tip {position:absolute;pointer-events:none;z-index:5;background:var(--surface);border:1px solid var(--line);
      border-radius:12px;padding:12px;font-size:12px;width:min(310px,100%);box-shadow:0 5px 20px #0002}
    .ub .legend {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr));gap:6px;margin-top:16px}
    .ub .legend button {display:flex;gap:10px;text-align:start;align-items:stretch;padding:7px;background:transparent}
    .ub .legend button:hover {background:var(--line)}
    .ub .legend i {display:block;width:5px;flex:none;border-radius:5px}
    .ub .legend span {display:block;font-size:18px;font-weight:500}
    .ub .legend [aria-pressed=false] {text-decoration:line-through;opacity:.6}
    .ub .tag {display:inline-block;background:var(--line);padding:1px 7px;border-radius:6px;font-size:12px;margin-inline:5px}
    .ub .rank {display:grid;grid-template-columns:24px 1fr auto;align-items:center;gap:10px}
    .ub .number {text-align:end}
    .ub .rank .meter,.ub .cycle .meter {height:4px}
    .ub .more {display:block;margin:18px auto}
    @container (max-width:500px) {
      .ub h1 {font-size:22px} .ub .limits {padding:12px}
      .ub .rank {grid-template-columns:18px 1fr} .ub .number {grid-column:2;text-align:start}
      .ub .legend {grid-template-columns:repeat(3,minmax(0,1fr))} .ub .legend button {padding:3px;gap:5px}
      .ub .legend span {font-size:15px} .ub .notice svg {display:none}
    }
    @media(prefers-reduced-motion:reduce){.ub button,.ub select{transition:none}.ub button:active:not(:disabled){transform:none}}
  `;
  const icon = path => `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const gauge = icon('M4 19a10 10 0 1 1 16 0M13.5 10.5 19 5M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0');
  const keyLabel = k => k === 'cli' ? 'CLI' : tr(k);
  const button = (action, label, extra = '') => `<button type="button" data-action="${action}" ${extra}>${label}</button>`;
  const meter = (n, warn = false) => `<div class="meter"><i style="width:${Math.max(0, Math.min(n, 100))}%;${warn ? 'background:var(--warn)' : ''}"></i></div>`;
  const empty = () => `<p class="rule">${tr('empty')}</p>`;
  function drawChart(root, seriesData, state) {
    const c = root.querySelector('canvas');
    const tip = root.querySelector('.tip');
    const { days, keys } = seriesData;
    const display = k => state.group === 'model' ? esc(k) : keyLabel(k);
    const fmt = n => state.metric === 'cost' ? usd(n) : amount(n);
    const data = days.map(d => keys.map(k => state.hidden.has(k) ? 0 : d.values.get(k) || 0));
    const sums = data.map(v => v.reduce((a, b) => a + b, 0));
    const total = sums.reduce((a, b) => a + b, 0);
    const ctx = c.getContext('2d');
    let hover = -1, selected = -1;
    function paint() {
      const dpr = window.devicePixelRatio || 1;
      const W = c.width = Math.round(c.clientWidth * dpr);
      const H = c.height = Math.round(c.clientHeight * dpr);
      const bars = geometry(W, H - 2, sums);
      c.pg = { bars, hoverBox: null, selBox: null };
      ctx.fillStyle = getComputedStyle(root).getPropertyValue('--ink').trim();
      ctx.globalAlpha = .085;
      for (let i = 0; i <= 3; i++) ctx.fillRect(0, Math.round((H - 4) * i / 3) + 1, W, 1);
      ctx.globalAlpha = 1;
      bars.forEach((b, i) => {
        if (!b.h) return;
        const radius = Math.min(b.w / 3, 6 * dpr, b.h / 2);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(b.x, b.topY, b.w, b.h, [radius, radius, 0, 0]);
        ctx.clip();
        let sum = 0, y = b.botY;
        data[i].forEach((v, index) => {
          sum += v;
          const top = b.botY - Math.round(sum / sums[i] * b.h);
          ctx.fillStyle = colors[index % colors.length];
          ctx.fillRect(b.x, top, b.w, y - top);
          y = top;
        });
        ctx.restore();
        if (i !== selected && i !== hover) return;
        const box = { x: b.x - .5, y: b.topY - .5, w: b.w + 1, h: b.h + 1 };
        if (i === selected) c.pg.selBox = box;
        if (i === hover) c.pg.hoverBox = box;
        ctx.strokeStyle = getComputedStyle(root).color;
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, [radius, radius, 0, 0]);
        ctx.stroke();
      });
    }
    function show(i, x, y) {
      if (hover !== i) { hover = i; paint(); }
      tip.hidden = false;
      tip.innerHTML = `<div class="row">${date(days[i].ts, true)} · ${tr('total')} ${fmt(sums[i])}</div>
        <small>${tr('dayShare')} / ${tr('periodShare')}</small>` +
        keys.map((k, j) => state.hidden.has(k) ? '' :
          `<div class="row"><span>${display(k)}</span><span>${fmt(data[i][j])} · ${pct(data[i][j], sums[i])} / ${pct(data[i][j], total)}</span></div>`).join('');
      tip.style.left = Math.max(0, Math.min(x + 10, c.clientWidth - tip.offsetWidth)) + 'px';
      tip.style.top = (y - tip.offsetHeight - 10) + 'px';
    }
    c.onpointermove = e => {
      const rect = c.getBoundingClientRect();
      const x = (e.clientX - rect.left) * c.width / rect.width;
      const bars = c.pg.bars;
      const i = bars.findIndex((b, j) => !bars[j + 1] || x < (b.x + b.w / 2 + bars[j + 1].x + bars[j + 1].w / 2) / 2);
      show(i, x * c.clientWidth / c.width, (e.clientY - rect.top) * c.clientHeight / rect.height);
    };
    c.onpointerleave = c.onblur = () => { hover = -1; tip.hidden = true; paint(); };
    c.onclick = e => { c.onpointermove(e); selected = selected === hover ? -1 : hover; paint(); };
    c.onkeydown = e => {
      if (e.key === 'Escape') { selected = -1; c.onblur(); }
      else if (['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        const i = Math.max(0, Math.min(days.length - 1, hover + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)));
        if (e.key === 'Enter' || e.key === ' ') selected = selected === i ? -1 : i;
        show(i, c.pg.bars[i].x * c.clientWidth / c.width, 50);
        paint();
      }
    };
    paint();
    return paint;
  }


  function mount(host, options = {}) {
    const target = host.shadowRoot || host.attachShadow({ mode: 'open' });
    target.innerHTML = `<style>${css}</style><main class="ub"></main>`;
    const root = target.querySelector('.ub');
    const s = { tab: 'overview', span: 7, group: 'source', metric: 'tokens', page: 0,
      hidden: new Set(), sort: 'cost', period: 'five', schedule: 'upcoming', account: options.account || '' };
    const select = (key, choices, labels = keyLabel) => `<select data-select="${key}" aria-label="${esc(labels(s[key]))}">${
      choices.map(k => `<option value="${esc(k)}" ${s[key] === k ? 'selected' : ''}>${esc(labels(k))}</option>`).join('')
    }</select>`;
    const pills = (key, choices) => `<div class="set">${choices.map(k => button(key + ':' + k,
      tr(key === 'span' ? 'days' + k : k), `aria-pressed="${s[key] === k}"`)).join('')}</div>`;
    const more = (key, count, n) => count > n ? button(key, tr(s[key] ? 'less' : 'more'), `class="more" aria-expanded="${!!s[key]}"`) : '';
    const period = () => pills('period', ['five', 'week']);
    let cachedLedger, cachedScope;
    let active, accounts, rows, limits, book, now, price, seriesData, repaint, timer, clickTimer, disposed;
    const current = () => limits.filter(w => w.valid && w.kind === s.period);
    const label = w => esc(w.label) + ' · ' + tr(w.kind);
    const preferences = () => deps.preferences?.() || {};
    const modelText = r => esc(r.model || '—');
    const stats = a => amount(a.tokens) + ' Token · ' + (a.missing && a.cost != null ? '≥ ' : '') + usd(a.cost);
    function limit(w) {
      if (w.shared) {
        const recent = summarize(rows.filter(r => r.ts <= now && r.ts >= now - 7 * day && r.pool === w.key));
        return `<div class="limit row"><span>${esc(w.label)} · ${tr('pool')} · 7D</span>${stats(recent.requests ? recent :
          { tokens: w.estimate?.cycleTokensUsed || 0, cost: w.estimate?.cycleCostUsd })}</div>`;
      }
      const value = s.used ? 100 - w.remaining : w.remaining;
      return `<div class="limit"><div class="row"><span>${label(w)}</span>
        ${button('used', tr(s.used ? 'used' : 'remaining') + ' ' + value + '%', `class="bare" title="${tr(s.used ? 'remaining' : 'used')} ${100 - value}%"`)}</div>
        <div class="row"><small>${tr('next')} ${w.valid ? countdown(w.end - now) + ' (' + stamp(w.end, now) + ')' : '—'}</small>
        <small>${tr('last')} · ${w.valid ? stamp(w.start, now) : '—'}</small></div>
        ${meter(value, w.remaining <= 15)}</div>`;
    }
    function trend() {
      const pools = current();
      if (!pools.length) return empty();
      const w = pools.find(w => w.pool === s.trend) || pools[0];
      s.trend = w.pool;
      const bins = Array(36).fill(0);
      for (const r of rows) {
        if (r.pool !== w.key || r.ts < w.start || r.ts > now) continue;
        bins[Math.min(35, Math.floor((r.ts - w.start) * 36 / Math.max(1, now - w.start)))] += r.tokens;
      }
      const max = Math.max(1, ...bins);
      return `<div class="row rule">${select('trend', pools.map(p => p.pool), k => pools.find(p => p.pool === k)?.label)}
        <small>${tr('tokens')} · ${amount(bins.reduce((a, b) => a + b))}</small></div>
        <div class="mini">${bins.map((v, i) => `<i title="${stamp(w.start + i * (now - w.start) / 36, now)} · ${amount(v)} Token" style="height:${v / max * 100}%"></i>`).join('')}</div>
        <div class="row"><small>↺ ${tr('last')} (${stamp(w.start, now)})</small><small>${tr('now')}</small></div>`;
    }
    function history() {
      const past = s.schedule === 'past';
      const list = past ? book.events : limits.filter(w => w.valid).sort((a, b) => a.end - b.end);
      return `<section><h2>${tr('history')}</h2><div class="rule">${pills('schedule', ['upcoming', 'past'])}</div>` +
        (list.slice(0, s.allHistory ? undefined : 4).map(e => {
          const at = past ? e.resetAtMs : e.end;
          const w = limits.find(w => w.pool === e.pool);
          const weekday = new Date(at).toLocaleDateString(locale(), { weekday: 'short' });
          return `<div class="row rule"><span>${w ? label(w) : esc(e.pool)}</span><small>${e.estimated ? tr('estimate') + ' · ' : ''}${date(at)} ${weekday} ${clock(at)}</small></div>`;
        }).join('') || empty()) + more('allHistory', list.length, 4) +
        `<div class="rule">${['low', 'full'].map(k => `<label class="row"><span class="grow">${tr(k)}</span>
          <input type="checkbox" role="switch" data-pref="${k}" ${preferences()['usageBilling_' + k] ? 'checked' : ''}></label>`).join('')}</div></section>`;
    }
    function overview(recent, synced) {
      const p = price || {};
      const annual = /year|annual|yr|\u5e74/i.test(p.billingCycle);
      const paid = p.actualPricePaid ?? p.officialPriceMonthly;
      const currency = p.actualPricePaid == null ? 'USD' : p.currency || p.subscriptionCurrency || 'USD';
      const fee = paid == null ? '—' : new Intl.NumberFormat(locale(), { style: 'currency', currency: /^[a-z]{3}$/i.test(currency) ? currency : 'USD' })
        .format(paid / (annual && p.actualPricePaid != null ? 12 : 1));
      const dollars = p.actualPricePaid == null ? p.officialPriceMonthly : (p.actualPricePaidUSD ?? (currency === 'USD' ? paid : null)) / (annual ? 12 : 1);
      const sum = summarize(recent);
      const title = p.tierName || p.planName || active.tierName || active.tierCode || '—';
      return `<div class="notice row">${gauge}<div class="grow">${tr('shared')}<p>${tr('detail')}</p></div>
          <small>${tr('sync')} · ${synced ? stamp(synced, now) : '—'}</small>
          ${button('refresh', icon('M20 11a8 8 0 1 0-2 6M20 5v6h-6'), `title="${tr('refresh')}" aria-label="${tr('refresh')}" ${s.loading ? 'disabled' : ''}`)}</div>
        <section><h2>${tr('plan')}</h2><div class="row rule"><div>${esc(title)}${p.multiplier && !/\d+x/i.test(title) ? ' (' + esc(p.multiplier) + '×)' : ''}
          <p>${tr('month')} ${esc(fee)}</p></div>${button('plan', tr('view'))}</div>
          <p>${tr('value')} · Est. ${sum.missing && sum.cost != null ? '≥ ' : ''}${usd(sum.cost)}
          ${dollars > 0 && sum.cost != null && !sum.missing ? ' · ' + tr('ratio') + ' ' + (sum.cost / dollars).toFixed(2) + '×' : ''}</p></section>
        <section><h2>${tr('limits')}</h2><div class="limits">${limits.map(limit).join('') || empty()}</div></section>
        <section><div class="row"><h2>${tr('trend')}</h2>${period()}</div>${trend()}</section>${history()}`;
    }

    function cycles(recent) {
      const list = [];
      for (const w of current()) {
        const entries = book.events.filter(e => e.pool === w.pool && e.resetAtMs < w.start);
        const buckets = new Map();
        const span = spans[s.period];
        for (const r of recent) {
          if (r.pool !== w.key) continue;
          const event = entries.find(e => r.ts >= e.resetAtMs && r.ts < e.nextResetAtMs);
          const at = event?.resetAtMs ?? w.start + Math.floor((r.ts - w.start) / span) * span;
          if (!buckets.has(at)) buckets.set(at, []);
          buckets.get(at).push(r);
        }
        buckets.set(w.start, buckets.get(w.start) || []);
        for (const e of entries) if (!buckets.has(e.resetAtMs)) buckets.set(e.resetAtMs, []);
        for (const [at, calls] of buckets) {
          const end = at === w.start ? w.end : entries.find(e => e.resetAtMs === at)?.nextResetAtMs || at + span;
          const before = at === w.start ? w.remaining : book.events.find(e => e.pool === w.pool && e.resetAtMs === end)?.prevRemainingPct;
          const status = at === w.start ? tr('current') : end === w.start ? tr('prev') : '';
          const a = summarize(calls);
          list.push({ at, html: `<div class="rule cycle"><div class="row">
              <span>${date(at)} ${clock(at)} – ${date(end)} ${clock(end)} · ${esc(w.label)} ${status}</span>
              <span>${tr('used')} ${before == null ? '—' : (100 - before) + '%'}</span></div>
              <div class="row"><small>${stats(a)}</small><small>${a.source ? keyLabel(a.source) + ' · ' + modelText(a) : ''}</small></div>
              ${before == null ? '' : meter(100 - before)}</div>` });
        }
      }
      list.sort((a, b) => b.at - a.at);
      return `<section><div class="row"><h2>${tr('cycles')}</h2>${period()}</div>${list.slice(0, s.allCycles ? undefined : 3).map(r => r.html).join('') || empty()}${more('allCycles', list.length, 3)}</section>`;
    }
    function ranking(recent) {
      const sessions = new Map();
      for (const row of recent) {
        if (!row.id) continue;
        if (!sessions.has(row.id)) sessions.set(row.id, []);
        sessions.get(row.id).push(row);
      }
      const list = [...sessions.values()].map(calls => ({ ...summarize(calls), title: calls[0].title }))
        .sort((a, b) => b[s.sort] - a[s.sort] || b.ts - a.ts);
      const total = list.reduce((a, b) => a + b[s.sort], 0);
      return `<section><div class="row"><h2>${tr('ranking')}</h2>${select('sort', ['cost', 'tokens', 'requests'])}</div>
        <p>${tr('rankHint')}</p>${list.slice(0, s.allChats ? undefined : 8).map((a, i) =>
          `<div class="rank rule"><small>${i + 1}</small><div>${esc(a.title || tr('untitled'))}<span class="tag">${keyLabel(a.source)}</span>
          <p>${modelText(a)} · ${stamp(a.ts, now)}</p>${meter(total ? 100 * a[s.sort] / total : 0)}</div>
          <div class="number">${stats(a)}<p>${tr('requests')} ${amount(a.requests)} · ${pct(a[s.sort], total)}</p></div></div>`
        ).join('') || empty()}${more('allChats', list.length, 8)}</section>`;
    }
    function analytics(recent) {
      seriesData = series(rows, s, now);
      const { keys, totals, days, start, end } = seriesData;
      const sum = [...totals.values()].reduce((a, b) => a + b, 0);
      const nav = (action, path, disabled = false) => button(action, icon(path),
        `class="bare" aria-label="${tr(action)}" title="${tr(action)}" ${disabled ? 'disabled' : ''}`);
      return `<section><h2>${tr('usage')}</h2><p>${tr('detail')}</p>
        <div class="row rule">${pills('span', [7, 30])}<div class="set">${select('metric', ['tokens', 'cost', 'requests'])}
        ${select('group', ['source', 'model', 'effort', 'parts'])}</div></div>
        <div class="chart"><div class="row">${date(start, true)} – ${date(end - 1, true)}<div class="set">
        ${nav('prev', 'm15 6-6 6 6 6')}${nav('forward', 'm9 6 6 6-6 6', !s.page)}</div></div>
        <div style="position:relative;margin-top:24px"><canvas tabindex="0" aria-label="${tr('usage')}"></canvas><div class="tip" role="status" hidden></div></div>
        <div class="row">${[0, Math.floor(days.length / 2), days.length - 1].map(i => `<small>${date(days[i].ts)}</small>`).join('')}</div>
        ${sum ? '' : empty()}<div class="legend">${keys.map((k, i) => button('legend:' + i,
          `<i style="background:${colors[i % colors.length]}"></i><div>${s.group === 'model' ? esc(k) : keyLabel(k)}<span>${pct(totals.get(k), sum)}</span></div>`,
          `title="${tr('legend')}" aria-pressed="${!s.hidden.has(k)}"`)).join('')}</div></div></section>${ranking(recent)}${cycles(recent)}`;
    }


    function render() {
      if (disposed) return;
      const savedFocus = target.activeElement;
      const focusKey = ['action', 'select', 'pref'].find(k => savedFocus?.dataset?.[k]);
      const data = deps.read();
      now = deps.now?.() || Date.now();
      accounts = [...(data.accounts || [])];
      const key = a => a.accountScopeKey || a.email || a.accountId || '';
      if (!accounts.some(a => a.isActive)) accounts.unshift({ isActive: true, accountScopeKey: data.scope, email: data.plan?.email });
      active = accounts.find(a => key(a) === s.account && s.account) || accounts.find(a => a.isActive);
      s.account = key(active);
      const live = active.isActive && (!active.accountScopeKey || !data.scope || active.accountScopeKey === data.scope);
      const snapshot = live && data.snapshot?.pools?.length ? data.snapshot : active.quotaSnapshot;
      const synced = snapshot?.fetchedAtMs || active.lastQuotaUpdatedAtMs;
      price = (live && data.plan) || active.planStatus || snapshot?.planStatus || deps.planFor?.(active) || active;
      if (!rows || cachedLedger !== data.raw || cachedScope !== s.account) {
        cachedLedger = data.raw;
        cachedScope = s.account;
        rows = ledger(data.raw || {}, active);
      }
      const cutoff = shift(now, -29);
      const recent = rows.filter(r => r.ts >= cutoff && r.ts <= now);
      limits = windows({ pools: snapshot?.pools?.map(p => deps.normalize?.(p, price, now) || p) }, now);
      book = remember(s.account, limits, now, recent, data.intervals);
      const light = host.closest('[data-theme=light],[data-panel-tone=light]') || options.light?.();
      root.classList.toggle('light', !!light);
      const name = k => {
        const a = accounts.find(a => key(a) === k);
        return a?.email || a?.name || k || tr('account');
      };
      root.innerHTML = `<div class="row"><div><h1>${tr('title')}</h1><p>${tr('subtitle')}</p></div>
        ${select('account', accounts.map(key), name)}</div><div class="tabs">${pills('tab', ['overview', 'analytics'])}</div>
        ${s.error ? '<p role="alert">' + tr('error') + '</p>' : ''}
        ${s.tab === 'overview' ? overview(recent, synced) : analytics(recent)}`;
      repaint = s.tab === 'analytics' ? drawChart(root, seriesData, s) : null;
      if (focusKey) root.querySelector(`[data-${focusKey}="${savedFocus.dataset[focusKey]}"]`)?.focus({ preventScroll: true });
    }
    root.onchange = async event => {
      const { select, pref } = event.target.dataset;
      if (select) {
        clearTimeout(clickTimer);
        s[select] = event.target.value;
        if (select === 'group' || select === 'account') s.hidden.clear();
        if (select === 'account') s.page = 0;
      }
      if (pref) {
        event.target.disabled = true;
        const result = await deps.persist('usageBilling_' + pref, event.target.checked);
        s.error = result?.ok === false;
      }
      render();
    };
    function legend(index, isolate) {
      const k = seriesData.keys[index];
      if (isolate) {
        const solo = !s.hidden.has(k) && s.hidden.size === seriesData.keys.length - 1;
        s.hidden = new Set(solo ? [] : seriesData.keys.filter(v => v !== k));
      } else if (!s.hidden.delete(k)) s.hidden.add(k);
      render();
    }
    root.ondblclick = e => {
      const action = e.target.closest('button')?.dataset.action || '';
      if (!action.startsWith('legend:')) return;
      clearTimeout(clickTimer);
      legend(Number(action.split(':')[1]), true);
    };
    root.onclick = async e => {
      const action = e.target.closest('button')?.dataset.action;
      if (!action) return;
      const [k, v] = action.split(':');
      if (k === 'legend') {
        clearTimeout(clickTimer);
        if (e.detail === 0) legend(Number(v), e.shiftKey);
        else clickTimer = setTimeout(() => legend(Number(v), false), 270);
        return;
      }
      clearTimeout(clickTimer);
      if (k === 'plan') return options.plan?.(active);
      if (k === 'refresh') {
        s.loading = true;
        render();
        try { s.error = (await deps.refresh(active))?.ok === false; }
        catch { s.error = true; }
        finally { s.loading = false; }
      } else if (k === 'span') { s.span = Number(v); s.page = 0; }
      else if (k === 'prev') s.page++;
      else if (k === 'forward') s.page = Math.max(0, s.page - 1);
      else if (v) s[k] = v;
      else s[k] = !s[k];
      render();
    };
    root.onkeydown = e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !e.target.matches('.set button[aria-pressed]')) return;
      const next = e.key === 'ArrowLeft' ? e.target.previousElementSibling : e.target.nextElementSibling;
      if (next) { e.preventDefault(); next.focus(); next.click(); }
    };
    const observer = new ResizeObserver(() => { if (host.clientWidth) repaint?.(); });
    observer.observe(root);
    function destroy() {
      disposed = true;
      clearInterval(timer);
      clearTimeout(clickTimer);
      observer.disconnect();
      mounts.delete(host);
    }
    timer = setInterval(() => {
      if (!host.isConnected) return;
      if (host.clientWidth && s.tab === 'overview' && !target.activeElement?.matches('select')) render();
    }, 30000);
    mounts.set(host, { render, destroy });
    render();
    deps.load?.()?.then?.(() => { if (!disposed && host.isConnected) render(); });
    return mounts.get(host);
  }
  const mounts = new Map();
  function observe(scope, snapshot, now) {
    const limits = windows(snapshot, now);
    const book = remember(scope, limits, now);
    const prefs = deps.preferences();
    return { low: prefs.usageBilling_low && limits.some(w => w.valid && w.remaining < 15),
      full: prefs.usageBilling_full && now - book.restored < 10 * 60000 };
  }
  return { mount, windows, remember, ledger, series, geometry, summarize, observe,
    dispose: () => [...mounts.values()].forEach(m => m.destroy()) };
}

