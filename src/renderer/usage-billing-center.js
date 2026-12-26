function createUsageBillingCenter(deps) {
  const hour = 3600000, day = 24 * hour;
  const spans = { five: 5 * hour, week: 7 * day };
  const colors = ['#5CAEFF', '#F59E56', '#6EE787', '#F472B6', '#A78BFA', '#34D399'];
  const SKY = '#63B3FF', SKY_DIM = 'rgba(99,179,255,0.32)';
  const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const FEATURES = ['chat', 'subagent', 'memory', 'suggest', 'terminal', 'browser'];
  const TRIGGERS = ['user', 'continue', 'memory', 'suggest'];
  const TOOL_KEYS = ['file', 'terminal', 'browser', 'mcp'];
  const tr = key => deps.t('usageBilling.' + key);
  const tAny = (key, fallback) => {
    const out = deps.t?.(key);
    return out && out !== key ? out : fallback;
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const pad = n => String(n).padStart(2, '0');
  const yearOf = ms => (Number.isFinite(ms) ? new Date(ms).getFullYear() : NaN);
  const differsYear = (a, b) => Number.isFinite(a) && Number.isFinite(b) && yearOf(a) !== yearOf(b);
  const date = (ms, year = false) => {
    const d = new Date(ms);
    return (year ? d.getFullYear() + '/' : '') + pad(d.getMonth() + 1) + '/' + pad(d.getDate());
  };
  const clock = ms => pad(new Date(ms).getHours()) + ':' + pad(new Date(ms).getMinutes());
  const stamp = (ms, now) => {
    const sameDay = date(ms, true) === date(now, true);
    return (sameDay ? tr('today') : date(ms, differsYear(ms, now))) + ' ' + clock(ms);
  };
  const locale = () => deps.locale?.() || 'en';
  const amount = n => {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    return num.toLocaleString(locale(), { maximumFractionDigits: 2 });
  };
  const compactTokens = n => {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    const abs = Math.abs(num);
    if (abs >= 999_995_000_000) return Number((num / 1e12).toFixed(2)) + 'T';
    if (abs >= 999_995_000) return Number((num / 1e9).toFixed(2)) + 'B';
    if (abs >= 999_950) return Number((num / 1e6).toFixed(2)) + 'M';
    if (abs >= 1e3) return Number((num / 1e3).toFixed(1)) + 'K';
    return amount(num);
  };
  const usd = n => {
    if (n == null || n === '') return '—';
    const num = Number(n);
    if (!Number.isFinite(num)) return '—';
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';
    return sign + '$' + abs.toFixed(abs > 0 && abs < .01 ? 5 : 2);
  };
  const pct = (a, b) => {
    const na = Number(a), nb = Number(b);
    return Number.isFinite(na) && Number.isFinite(nb) && nb > 0 ? (na * 100 / nb).toFixed(1) + '%' : '—';
  };
  const share = (a, b) => {
    const na = Number(a), nb = Number(b);
    if (!Number.isFinite(na) || !Number.isFinite(nb) || nb <= 0) return '—';
    const v = na * 100 / nb;
    if (!Number.isFinite(v)) return '—';
    return na > 0 && v < .1 ? '<0.1%' : v.toFixed(1) + '%';
  };
  const pctText = v => {
    if (v == null || v === '') return '—';
    const num = Number(v);
    if (!Number.isFinite(num)) return '—';
    return num > 0 && num < .1 ? '<0.1%' : num.toFixed(1) + '%';
  };
  const MAX_SAFE_FEE = 10000000;
  const sanitizeFee = v => {
    if (v == null || v === '') return null;
    const num = Number(v);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.min(num, MAX_SAFE_FEE);
  };
  const sanitizeNonNeg = v => {
    const num = Number(v);
    return Number.isFinite(num) && num > 0 ? num : 0;
  };
  const dtf = (opts) => { try { return new Intl.DateTimeFormat(locale(), opts); } catch { return new Intl.DateTimeFormat('en', opts); } };
  const monthDay = (ms, withYear = false) => (withYear ? date(ms, true) : dtf({ month: 'short', day: 'numeric' }).format(ms));
  const monthDayTime = (ms, withYear = false) => (withYear ? date(ms, true) + ' ' + clock(ms) : dtf({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms));
  const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  const shift = (ms, n) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  };
  const buildDayBounds = (start, span) => {
    const count = Math.max(0, Math.floor(Number(span) || 0));
    const bounds = new Array(count + 1);
    for (let i = 0; i <= count; i++) bounds[i] = shift(start, i);
    return bounds;
  };
  const findDayBucket = (bounds, ts) => {
    const last = bounds.length - 1;
    if (last <= 0 || !Number.isFinite(ts) || ts < bounds[0] || ts >= bounds[last]) return -1;
    let lo = 0, hi = last - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bounds[mid] <= ts) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rafSchedule = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : (fn(), 0));
  const rafCancel = (id) => { if (id && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); };
  function countdown(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return new Intl.NumberFormat(locale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(0);
    const minutes = Math.max(1, Math.ceil(ms / 60000));
    const units = [[Math.floor(minutes / 1440), 'day'], [Math.floor(minutes / 60) % 24, 'hour'], [minutes % 60, 'minute']];
    return units.filter(([n]) => n).slice(0, 2).map(([n, unit]) =>
      new Intl.NumberFormat(locale(), { style: 'unit', unit, unitDisplay: 'short' }).format(n)
    ).join(locale().startsWith('zh') ? '' : ' ');
  }

  function spin(btn, pending, opts = {}) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__agSpinRefreshIcon === 'function') {
      return globalThis.__agSpinRefreshIcon(btn, pending, opts);
    }
    const svg = btn?.querySelector?.('svg');
    const ownerDoc = btn?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const ownerWin = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const isHidden = Boolean(
      (ownerDoc && (ownerDoc.hidden === true || ownerDoc.visibilityState === 'hidden'))
      || (ownerWin && (Number(ownerWin.screenX) <= -30000 || Number(ownerWin.screenY) <= -30000))
    );
    let settled = false;
    let failed = false;
    Promise.resolve(pending).then((res) => {
      if (res && res.ok === false) failed = true;
      settled = true;
    }, () => {
      failed = true;
      settled = true;
    });
    if (reduced() || isHidden) {
      return Promise.resolve(pending).catch(() => {}).then(() => {});
    }
    btn?.classList?.add('is-spin-once');
    return new Promise(resolve => {
      let finished = false;
      const done = (cancelled = false) => {
        if (finished) return;
        finished = true;
        btn?.classList?.remove('is-spin-once');
        const hasErr = failed || btn?.getAttribute?.('data-refresh-error') === 'true';
        if (!cancelled && !hasErr && opts?.showDoneCheck !== false && btn?.classList) {
          btn.classList.add('is-ag-refresh-done');
          if (btn.__ubDoneTimer) clearTimeout(btn.__ubDoneTimer);
          btn.__ubDoneTimer = setTimeout(() => {
            btn.__ubDoneTimer = null;
            btn.classList?.remove?.('is-ag-refresh-done');
          }, 400);
        }
        resolve();
      };
      if (!svg?.animate) {
        const startedAt = Date.now();
        const wait = () => {
          const remain = 540 - (Date.now() - startedAt);
          if (remain > 0) setTimeout(wait, remain);
          else if (!settled) setTimeout(wait, 120);
          else done(false);
        };
        setTimeout(wait, 540);
        return;
      }
      let turns = 0;
      const turn = () => {
        const a = svg.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
          { duration: turns ? 640 : 540, easing: turns ? 'linear' : EASE });
        turns++;
        a.onfinish = () => (settled || turns > 40 ? done(false) : turn());
        a.oncancel = () => done(true);
      };
      turn();
    });
  }

  function windows(snapshot, now) {
    const result = [];
    const core = globalThis.__AGContextMeterCore;
    for (const pool of snapshot?.pools || []) {
      if (pool.noPermission) continue;
      const key = pool.poolKey;
      const label = key === 'shared_gemini_main' ? 'Gemini'
        : key === 'shared_3p_pool' ? 'Claude / GPT'
        : key === 'shared_gemini_helium' ? 'Gemini Helium'
        : pool.poolLabel || pool.label || (key === 'shared_gemini_carbon' ? 'Gemini Carbon' : key === 'shared_gemini_argon' ? 'Gemini Argon' : key);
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
        const fullUnstarted = core?.isQuotaAutoStartDisplayTarget?.(pool, b, now);
        const row = { pool: poolId, key, label, kind, remaining, end, start, valid: end > now && start <= now, fullUnstarted };
        const index = result.findIndex(w => w.pool === poolId);
        if (index < 0) result.push(row);
        else if (remaining < result[index].remaining || (remaining === result[index].remaining && !fullUnstarted)) result[index] = row;
      }
    }
    return result;
  }

  const books = new Map();
  function remember(scope, limits, now, rows, intervals = [], rawTimelineByWindow = null) {
    if (!scope || scope === 'anonymous') return { last: {}, events: [] };
    const key = 'ag-usage-resets-v1:' + scope;
    let changed = false;
    if (!books.has(key)) {
      let saved;
      try { saved = JSON.parse(deps.storage?.getItem(key)); } catch {}
      const initial = saved?.last && Array.isArray(saved.events) ? saved : { last: {}, events: [] };
      const cleaned = initial.events.filter(e => e && e.estimated !== true && Number.isFinite(e.resetAtMs));
      if (cleaned.length !== initial.events.length) {
        initial.events = cleaned;
        changed = true;
      }
      books.set(key, initial);
    }
    const book = books.get(key);
    const oldest = now - 30 * day;
    const beforeSanitizeLen = book.events.length;
    if (beforeSanitizeLen) {
      book.events = book.events.filter(e => e && e.estimated !== true && Number.isFinite(e.resetAtMs));
      if (book.events.length !== beforeSanitizeLen) changed = true;
    }
    function add(pool, resetAtMs, prevRemainingPct, nextResetAtMs, estimated = false) {
      if (estimated === true) return;
      if (!Number.isFinite(resetAtMs) || resetAtMs < oldest || resetAtMs > now) return;
      const existing = book.events.find(e => e.pool === pool && Math.abs(e.resetAtMs - resetAtMs) < 60000);
      if (existing) {
        let updated = false;
        if (existing.prevRemainingPct == null && Number.isFinite(prevRemainingPct)) {
          existing.prevRemainingPct = prevRemainingPct;
          updated = true;
        }
        if (existing.nextResetAtMs == null && Number.isFinite(nextResetAtMs)) {
          existing.nextResetAtMs = nextResetAtMs;
          updated = true;
        }
        if (updated) changed = true;
        return;
      }
      book.events.push({
        pool,
        resetAtMs,
        prevRemainingPct: Number.isFinite(prevRemainingPct) ? prevRemainingPct : null,
        nextResetAtMs: Number.isFinite(nextResetAtMs) ? nextResetAtMs : null,
        estimated: false
      });
      changed = true;
    }
    if (rawTimelineByWindow && typeof rawTimelineByWindow === 'object') {
      for (const [windowKey, kind] of [['weekly', 'week'], ['5h', 'five']]) {
        const winPools = rawTimelineByWindow[windowKey];
        if (!winPools || typeof winPools !== 'object') continue;
        for (const [poolKey, tl] of Object.entries(winPools)) {
          const verifiedList = Array.isArray(tl?.verifiedResets) ? tl.verifiedResets : [];
          for (const vr of verifiedList) {
            if (!vr || !Number.isFinite(vr.resetAtMs)) continue;
            add(poolKey + ':' + kind, vr.resetAtMs, vr.prevPct ?? null, vr.nextResetAtMs ?? null, false);
          }
        }
      }
    }
    const scopeLow = String(scope).trim().toLowerCase();
    for (const iv of intervals || []) {
      const ivScope = String(iv?.accountScopeKey || '').trim().toLowerCase();
      if (!iv || (ivScope && ivScope !== scopeLow && iv.email?.toLowerCase() !== scopeLow) || iv.endAtMs < oldest || iv.endAtMs > now) continue;
      for (const [windowKey, sample] of Object.entries(iv.bucketDeltas || {})) {
        const kind = /^(weekly|7d)$/i.test(windowKey) ? 'week' : /^(5h|5hour)$/i.test(windowKey) ? 'five' : null;
        if (!kind || !sample?.resetDetected) continue;
        const end = Number(sample.resetAtMs) || Date.parse(sample.resetTimeIso || sample.resetTime);
        const start = Number.isFinite(end) ? end - spans[kind] : NaN;
        if (Number.isFinite(start) && start >= iv.startAtMs && start <= iv.endAtMs) {
          add(iv.poolKey + ':' + kind, start, sample.startRemainingPct ?? null, end, false);
        } else if (Number.isFinite(iv.endAtMs)) {
          add(iv.poolKey + ':' + kind, iv.endAtMs, sample.startRemainingPct ?? null, Number.isFinite(end) ? end : null, false);
        }
      }
    }
    for (const w of limits || []) {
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
    }
    if (changed || book.events.at(-1)?.resetAtMs < oldest) {
      book.events = book.events.filter(e => !e.estimated && e.resetAtMs >= oldest).sort((a, b) => b.resetAtMs - a.resetAtMs).slice(0, 60);
      try { deps.storage?.setItem(key, JSON.stringify(book)); } catch {}
    }
    return book;
  }

  function computeFastCallsSig(dataObj, accountObj) {
    const raw = dataObj?.usageBilling ? dataObj : (dataObj?.raw || dataObj || {});
    const ub = raw?.usageBilling;
    const calls = Array.isArray(ub?.calls) ? ub.calls : null;
    const entries = !calls && Array.isArray(raw?.entries)
      ? raw.entries
      : (!calls && Array.isArray(ub?.entries) ? ub.entries : (!calls && Array.isArray(dataObj?.entries) ? dataObj.entries : null));
    const labels = Array.isArray(ub?.labels) ? ub.labels : null;
    const archives = raw?.crossSessionInsights?.sessionArchives;
    const titleCount = ub?.titles && typeof ub.titles === 'object' ? Object.keys(ub.titles).length : 0;
    const scopeKey = [accountObj?.accountScopeKey, accountObj?.email, accountObj?.accountId]
      .filter(Boolean).map(v => String(v).toLowerCase()).join(',');
    const sumObj = raw?.summary || ub?.summary || dataObj?.summary || null;
    const sumPart = sumObj
      ? `${sumObj.grandTotalTokens ?? sumObj.totalTokens ?? ''}:${sumObj.totalCostUSD ?? sumObj.totalCost ?? ''}:${sumObj.revision ?? sumObj.updatedAt ?? ''}`
      : '';
    if (calls) {
      const len = calls.length;
      const lblLen = labels ? labels.length : 0;
      const lblEdge = lblLen > 0 ? `${labels[0] || ''}/${labels[lblLen - 1] || ''}` : '';
      let samplePart = '';
      if (len > 0) {
        const idxs = len <= 5
          ? Array.from({ length: len }, (_, i) => i)
          : [0, len >> 2, len >> 1, (len * 3) >> 2, len - 1];
        const parts = [];
        for (let k = 0; k < idxs.length; k++) {
          const c = calls[idxs[k]];
          if (!Array.isArray(c)) {
            parts.push('x');
          } else {
            parts.push(`${c[0] || 0},${c[1] || 0},${c[2] || 0},${c[3] || 0},${c[7] || 0},${c[8] || 0},${c[9] || 0},${c[10] ?? ''},${c[11] || 0}`);
          }
        }
        samplePart = parts.join(';');
      }
      return `c:${scopeKey}|${len}|${lblLen}:${lblEdge}|${titleCount}|${Array.isArray(archives) ? archives.length : 0}|${sumPart}|${samplePart}`;
    }
    if (entries) {
      const len = entries.length;
      let samplePart = '';
      if (len > 0) {
        const idxs = len <= 5
          ? Array.from({ length: len }, (_, i) => i)
          : [0, len >> 2, len >> 1, (len * 3) >> 2, len - 1];
        const parts = [];
        for (let k = 0; k < idxs.length; k++) {
          const e = entries[idxs[k]];
          if (!e || typeof e !== 'object') {
            parts.push('x');
          } else {
            const ts = e.ts ?? e.timestamp ?? e.date ?? 0;
            const tok = e.tokens ?? e.total ?? ((Number(e.input) || 0) + (Number(e.output) || 0) + (Number(e.cache) || 0) + (Number(e.cacheWrite) || 0));
            const cost = e.cost ?? e.costUSD ?? '';
            parts.push(`${ts},${tok},${cost},${e.model || ''},${e.id || e.sessionId || ''}`);
          }
        }
        samplePart = parts.join(';');
      }
      return `e:${scopeKey}|${len}|${titleCount}|${Array.isArray(archives) ? archives.length : 0}|${sumPart}|${samplePart}`;
    }
    return `0:${scopeKey}|${titleCount}|${Array.isArray(archives) ? archives.length : 0}|${sumPart}`;
  }

  function ledger(data, account) {
    const raw = data?.usageBilling;
    const labels = raw?.labels || [];
    const scopes = new Set([account?.accountScopeKey, account?.email, account?.accountId].filter(Boolean).map(v => String(v).toLowerCase()));
    const titles = new Map();
    for (const s of data?.crossSessionInsights?.sessionArchives || []) {
      if (s?.cascadeId && s?.title) titles.set(String(s.cascadeId).toLowerCase(), String(s.title));
    }
    if (raw?.titles && typeof raw.titles === 'object') {
      for (const [k, v] of Object.entries(raw.titles)) {
        if (k && v) titles.set(String(k).toLowerCase(), String(v));
      }
    }
    const resolveEffort = (levelText, modelText) => {
      const rawEffortMatch = String((levelText || '') + ' ' + (modelText || '')).replace(/_/g, ' ')
        .match(/\b(x-?high|extra[ -]?high|max|non[ -]?thinking|minimal|high|medium|low|none)\b|(\u6700\u9ad8)/i);
      const rawEffort = (rawEffortMatch?.[1] || rawEffortMatch?.[2] || '').toLowerCase();
      return (rawEffort === 'xhigh' || rawEffort === 'x-high' || rawEffort === 'max' || rawEffort === '\u6700\u9ad8' || rawEffort.startsWith('extra'))
        ? 'xhigh'
        : (rawEffort === 'low' || rawEffort === 'minimal' || rawEffort.startsWith('non') || rawEffort === 'none')
          ? 'light'
          : (rawEffort || 'standard');
    };
    const effortCache = new Map();
    const modelFeatCache = new Map();
    const resolveModelFeat = (name) => {
      const key = name || '';
      if (modelFeatCache.has(key)) return modelFeatCache.get(key);
      const val = /memory|compact|rehydrat|summar/i.test(key) ? 'memory'
        : /suggest|predict/i.test(key) ? 'suggest' : 'chat';
      modelFeatCache.set(key, val);
      return val;
    };
    const rows = [];
    const calls = Array.isArray(raw?.calls) ? raw.calls : null;
    if (calls && calls.length > 0) {
      for (let i = 0; i < calls.length; i++) {
        const call = calls[i];
        const [ts, scope, session, model, level, pool, source, cache, input, output, cost, cacheWrite = 0, exact, tools, tps, feature] = call;
        if (!scopes.has(labels[scope])) continue;
        const id = labels[session], name = labels[model];
        const effKey = `${level ?? ''}|${model ?? ''}`;
        let effort = effortCache.get(effKey);
        if (effort === undefined) {
          effort = resolveEffort(labels[level], name);
          effortCache.set(effKey, effort);
        }
        const src = ['cli', 'desktop', 'agent'][source];
        const toolCounts = Array.isArray(tools) ? TOOL_KEYS.map((_, idx) => Math.max(0, Number(tools[idx]) || 0)) : tools === 0 ? [0, 0, 0, 0] : null;
        const tagged = labels[feature];
        const feat = FEATURES.includes(tagged) ? tagged : src === 'agent' ? 'subagent' : toolCounts?.[2] ? 'browser' :
          toolCounts?.[1] ? 'terminal' : resolveModelFeat(name);
        const safeCache = sanitizeNonNeg(cache);
        const safeInput = sanitizeNonNeg(input);
        const safeOutput = sanitizeNonNeg(output);
        const safeCacheWrite = sanitizeNonNeg(cacheWrite);
        const safeCost = cost == null ? null : (Number.isFinite(Number(cost)) && Number(cost) >= 0 ? Number(cost) : null);
        rows.push({ ts, id, title: titles.get(String(id).toLowerCase()), model: name, exact: labels[exact] || name, cacheWrite: safeCacheWrite, pool: labels[pool],
          effort,
          source: src, cache: safeCache, input: safeInput, output: safeOutput, cost: safeCost, tokens: safeCache + safeInput + safeOutput + safeCacheWrite, requests: 1,
          tools: toolCounts, tps: Number(tps) > 0 && Number.isFinite(Number(tps)) ? Number(tps) : null, feature: feat });
      }
    } else {
      const entries = Array.isArray(data?.entries) ? data.entries : (Array.isArray(raw?.entries) ? raw.entries : []);
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (!e || typeof e !== 'object') continue;
        const eScope = e.accountScopeKey || e.scope || e.email || e.accountId;
        if (eScope && scopes.size > 0 && !scopes.has(String(eScope).toLowerCase())) continue;
        const tsRaw = e.ts ?? e.timestamp ?? (typeof e.date === 'string' ? Date.parse(e.date) : NaN);
        const ts = Number(tsRaw);
        if (!Number.isFinite(ts)) continue;
        const id = e.id || e.sessionId || e.cascadeId || '';
        const name = e.model || 'Unknown';
        const effKey = `${e.effort || e.level || ''}|${name}`;
        let effort = effortCache.get(effKey);
        if (effort === undefined) {
          effort = resolveEffort(e.effort || e.level, name);
          effortCache.set(effKey, effort);
        }
        const src = e.source || 'desktop';
        const toolCounts = Array.isArray(e.tools) ? TOOL_KEYS.map((_, idx) => Math.max(0, Number(e.tools[idx]) || 0)) : null;
        const feat = FEATURES.includes(e.feature) ? e.feature : src === 'agent' ? 'subagent' : toolCounts?.[2] ? 'browser' :
          toolCounts?.[1] ? 'terminal' : resolveModelFeat(name);
        const safeCache = sanitizeNonNeg(e.cache);
        const safeInput = sanitizeNonNeg(e.input);
        const safeOutput = sanitizeNonNeg(e.output);
        const safeCacheWrite = sanitizeNonNeg(e.cacheWrite);
        const explicitTot = sanitizeNonNeg(e.tokens ?? e.total);
        const sumParts = safeCache + safeInput + safeOutput + safeCacheWrite;
        const tokens = Math.max(explicitTot, sumParts);
        const costRaw = e.cost ?? e.costUSD;
        const safeCost = costRaw == null ? null : (Number.isFinite(Number(costRaw)) && Number(costRaw) >= 0 ? Number(costRaw) : null);
        rows.push({
          ts,
          id,
          title: e.title || (id ? titles.get(String(id).toLowerCase()) : undefined),
          model: name,
          exact: e.exact || name,
          cacheWrite: safeCacheWrite,
          pool: e.pool || 'shared_gemini_main',
          effort,
          source: src,
          cache: safeCache,
          input: safeInput || (sumParts === 0 ? tokens : 0),
          output: safeOutput,
          cost: safeCost,
          tokens,
          requests: 1,
          tools: toolCounts,
          tps: Number(e.tps) > 0 && Number.isFinite(Number(e.tps)) ? Number(e.tps) : null,
          feature: feat
        });
      }
    }
    const last = new Map();
    const sorted = rows.length > 1 ? [...rows].sort((a, b) => a.ts - b.ts) : rows;
    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i];
      const prev = last.get(r.id);
      r.trigger = r.feature === 'memory' ? 'memory' : r.feature === 'suggest' ? 'suggest' :
        prev == null || r.ts - prev > 120000 ? 'user' : 'continue';
      last.set(r.id, r.ts);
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
    if (metric === 'tokens') return [r.cache, r.input + sanitizeNonNeg(r.cacheWrite), r.output];
    if (metric === 'requests') {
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

  const FAMILY_EFFORT_UNIT = '(?:extra[\\s_-]?high|x[\\s_-]?high|max|non[\\s_-]?thinking|thinking|minimal|high|medium|low|none)';
  const FAMILY_TRAILING_PAREN_RE = new RegExp(`\\s*[(\\uff08]\\s*${FAMILY_EFFORT_UNIT}(?:[\\s,;/\\uff0c\\uff1b·_-]+${FAMILY_EFFORT_UNIT})*\\s*[)\\uff09]\\s*$`, 'i');
  const FAMILY_TRAILING_BARE_RE = new RegExp(`[\\s_-]+${FAMILY_EFFORT_UNIT}\\s*$`, 'i');
  const family = model => {
    let out = String(model || '—').trim();
    if (!out) return '—';
    for (;;) {
      const strippedParen = out.replace(FAMILY_TRAILING_PAREN_RE, '').trim();
      if (strippedParen && strippedParen !== out) {
        out = strippedParen;
        continue;
      }
      const strippedBare = out.replace(FAMILY_TRAILING_BARE_RE, '').trim();
      if (strippedBare && strippedBare !== out) {
        out = strippedBare;
        continue;
      }
      break;
    }
    return out;
  };
  function groupKey(row, group) {
    if (group === 'model') return family(row.model);
    return row[group === 'surface' ? 'source' : group];
  }

  function series(rows, state, now) {
    const { span, page, group, metric } = state;
    const start = shift(now, 1 - span * (page + 1));
    const bounds = buildDayBounds(start, span);
    const end = bounds[bounds.length - 1];
    const days = Array.from({ length: span }, (_, i) => ({ ts: bounds[i], values: new Map() }));
    const keys = group === 'source' ? ['desktop', 'cli', 'agent'] : group === 'effort' ?
      ['xhigh', 'high', 'medium', 'light', 'standard'] : group === 'parts' ? ['cache', 'input', 'output'] :
        group === 'feature' ? FEATURES : group === 'trigger' ? TRIGGERS : [];
    const totals = new Map(keys.map(k => [k, 0]));
    for (const row of rows) {
      const idx = findDayBucket(bounds, row.ts);
      if (idx < 0) continue;
      const d = days[idx];
      const add = (key, value) => {
        d.values.set(key, (d.values.get(key) || 0) + value);
        totals.set(key, (totals.get(key) || 0) + value);
      };
      if (group === 'parts') parts(row, metric).forEach((v, i) => add(keys[i] || 'other', v));
      else add(groupKey(row, group), metric === 'cost' ? row.cost || 0 : row[metric] || 0);
    }
    return { days, bounds, totals, start, end, keys: [...totals.keys()] };
  }

  function formatIsoYmd(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function escapeUsageCsvCell(value, isString = false) {
    if (value === null || value === undefined) return '';
    let str = String(value);
    if (isString && /^[\s\u0000-\u001f]*[=+\-@]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildUsageHistoryExport(seriesObj, state = {}, format = 'csv', opts = {}) {
    const fmt = String(format || 'csv').trim().toLowerCase() === 'json' ? 'json' : 'csv';
    const data = seriesObj || { days: [], totals: new Map(), start: 0, end: 0, keys: [] };
    const keys = Array.isArray(data.keys) ? data.keys : [];
    const days = Array.isArray(data.days) ? data.days : [];
    const totalsMap = data.totals instanceof Map ? data.totals : new Map();
    const metric = String(state.metric || 'tokens');
    const group = String(state.group || 'feature');
    const spanDays = Number(state.span) || days.length || 7;
    const rangeStart = data.start ? formatIsoYmd(data.start) : '';
    const rangeEnd = data.end ? formatIsoYmd(data.end - 1) : '';
    const labelOf = typeof opts.labelOf === 'function' ? opts.labelOf : (k => String(k || ''));
    const roundVal = (v) => {
      const n = Number(v || 0);
      if (!Number.isFinite(n)) return 0;
      return metric === 'cost' ? Number(n.toFixed(6)) : Math.round(n);
    };

    const totalsObj = {};
    let grandTotal = 0;
    for (const k of keys) {
      const val = roundVal(totalsMap.get(k) || 0);
      totalsObj[k] = val;
      grandTotal += val;
    }
    grandTotal = roundVal(grandTotal);

    const flatRows = [];
    const daySummaries = [];
    for (const d of days) {
      const ymd = formatIsoYmd(d.ts);
      let dayTotal = 0;
      const dayValues = {};
      for (const k of keys) {
        const val = roundVal(d.values?.get?.(k) || 0);
        dayValues[k] = val;
        dayTotal += val;
      }
      dayTotal = roundVal(dayTotal);
      daySummaries.push({ date: ymd, total: dayTotal, values: dayValues });
      for (const k of keys) {
        const val = dayValues[k];
        flatRows.push({
          date: ymd,
          groupKey: String(k),
          groupLabel: String(labelOf(k) || k),
          metric,
          value: val,
          dayTotal,
          periodGroupTotal: totalsObj[k] ?? 0,
          periodGrandTotal: grandTotal,
          spanDays,
          rangeStart,
          rangeEnd
        });
      }
    }

    const baseName = `usage-history-${metric}-${group}-${spanDays}d-${rangeStart || 'export'}`
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'usage-history';
    const suggestedFilename = `${baseName}.${fmt}`;

    if (fmt === 'json') {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: 1,
        spanDays,
        metric,
        group,
        rangeStart,
        rangeEnd,
        grandTotal,
        totals: totalsObj,
        days: daySummaries,
        rows: flatRows
      };
      return {
        format: 'json',
        mimeType: 'application/json;charset=utf-8',
        suggestedFilename,
        count: flatRows.length,
        grandTotal,
        content: JSON.stringify(payload, null, 2),
        data: payload
      };
    }

    const header = [
      'date',
      'groupKey',
      'groupLabel',
      'metric',
      'value',
      'dayTotal',
      'periodGroupTotal',
      'periodGrandTotal',
      'spanDays',
      'rangeStart',
      'rangeEnd'
    ];
    const stringCols = new Set(['date', 'groupKey', 'groupLabel', 'metric', 'rangeStart', 'rangeEnd']);
    const lines = [header.join(',')];
    for (const row of flatRows) {
      lines.push(header.map(col => escapeUsageCsvCell(row[col], stringCols.has(col))).join(','));
    }
    return {
      format: 'csv',
      mimeType: 'text/csv;charset=utf-8',
      suggestedFilename,
      count: flatRows.length,
      grandTotal,
      content: `\uFEFF${lines.join('\r\n')}`,
      data: { rows: flatRows, totals: totalsObj, grandTotal }
    };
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
    .ub { --ink:var(--ag-host-fg,var(--foreground,#ececef)); --surface:var(--ag-custom-panel-bg,var(--ag-host-bg,var(--ag-hs-surface,var(--background,#191919))));
      --dim:color-mix(in srgb,var(--ink) 62%,var(--surface)); --line:color-mix(in srgb,var(--ink) 11%,transparent);
      --fill:#ececef; --track:rgba(255,255,255,.10); --warn:#edaf65; --ease:cubic-bezier(.23,1,.32,1);
      --pill-bg:rgba(255,255,255,.06); --pill-bd:rgba(255,255,255,.10); --seg-bg:rgba(255,255,255,.05);
      --thumb:rgba(255,255,255,.13); --thumb-shadow:0 1px 2px rgba(0,0,0,.28); --menu:var(--ag-panel-popover-bg,#252528); --menu-bd:var(--ag-host-control-border,rgba(255,255,255,.10)); --menu-hover:var(--ag-panel-row-bg,rgba(255,255,255,.06));
      --menu-shadow:0 14px 36px rgba(0,0,0,.42),0 2px 8px rgba(0,0,0,.28); --hover:rgba(255,255,255,.06); --card:rgba(255,255,255,.025);
      color:var(--ink); background:var(--surface); font:400 14px/1.5 var(--ag-host-font-family,system-ui,sans-serif);
      font-variant-numeric:tabular-nums; max-width:960px; margin:auto; padding:30px 6% 56px; container-type:inline-size;
      overflow-wrap:anywhere; color-scheme:dark; }
    :host([data-theme=light]:not([data-panel-tone=dark])) .ub,:host([data-panel-tone=light]) .ub,
    :host(:not([data-panel-tone]):not([data-theme])) .ub.light {
      --ink:var(--ag-host-fg,var(--foreground,#232329)); --surface:var(--ag-custom-panel-bg,var(--ag-host-bg,var(--ag-hs-surface,var(--background,#fff))));
      --fill:#292930; --track:rgba(0,0,0,.09); --warn:#b75622; --pill-bg:rgba(0,0,0,.04); --pill-bd:rgba(0,0,0,.10);
      --seg-bg:rgba(0,0,0,.05); --thumb:#fff; --thumb-shadow:0 1px 3px rgba(0,0,0,.14),0 0 0 .5px rgba(0,0,0,.06);
      --menu:var(--ag-panel-popover-bg,#FFFFFF); --menu-bd:var(--ag-host-control-border,rgba(0,0,0,.09)); --menu-hover:var(--ag-panel-row-bg,rgba(0,0,0,.05)); --menu-shadow:0 14px 36px rgba(0,0,0,.12),0 2px 8px rgba(0,0,0,.06);
      --hover:rgba(0,0,0,.05); --card:rgba(0,0,0,.018); color-scheme:light; }
    .ub,.ub * {box-sizing:border-box;min-width:0}
    .ub h1,.ub h2,.ub p {margin:0;line-height:1.5;font-weight:450}
    .ub h1 {font-size:26px;letter-spacing:-.02em;text-wrap:balance}
    .ub h2 {font-size:18px;font-weight:500;text-wrap:balance}
    .ub p,.ub small {font-size:13px;color:var(--dim);font-weight:400;text-wrap:pretty}
    .ub section {margin-top:40px}
    .ub button {max-width:100%;min-height:28px;padding:4px 10px;border:0;border-radius:12px;font:inherit;font-size:13px;
      color:inherit;background:transparent;cursor:pointer;
      transition:transform 150ms var(--ease),background-color 150ms ease,color 150ms ease,opacity 150ms ease}
    .ub button:active:not(:disabled){transform:scale(.97)}
    .ub button:disabled {opacity:.38;cursor:default}
    .ub :focus-visible,.ub button:focus-visible,.ub input[type="checkbox"]:focus-visible,.ub label:focus-visible,.ub canvas:focus-visible {outline:2px solid var(--ink);outline-offset:2px}
    .ub .row,.ub .set {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .ub .row {justify-content:space-between}
    .ub .set {gap:8px}
    .ub .tabs {margin:26px 0 8px}
    .ub .rule {border-top:1px solid var(--line);padding-top:14px;margin-top:12px}
    .ub .grow {flex:1 1 200px}
    .ub svg {flex:none;vertical-align:middle}
    .ub .pill {display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;min-height:32px;padding:0 14px;
      border-radius:999px;background:var(--pill-bg);border:1px solid var(--pill-bd);white-space:nowrap}
    .ub .bare {color:var(--dim)}
    .ub .icon-btn {width:32px;height:32px;padding:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;color:var(--dim)}
    .ub .icon-btn:active:not(:disabled){transform:scale(.93)}
    @media (hover:hover) and (pointer:fine) {
      .ub .pill:hover:not(:disabled),.ub .dd-trigger:hover {background:color-mix(in srgb,var(--ink) 10%,transparent)}
      .ub .bare:hover:not(:disabled),.ub .icon-btn:hover:not(:disabled),.ub .info:hover:not(:disabled) {background:var(--hover);color:var(--ink)}
      .ub .seg button:hover {color:var(--ink)}
      .ub .dd-opt:hover {background:var(--menu-hover)}
      .ub .lg:hover {background:var(--hover)}
      .ub .chat-row:hover,.ub .cy-row:hover {background:var(--hover)}
      .ub .chip:hover {background:var(--hover)}
      .ub label:hover,.ub input[type="checkbox"]:hover:not(:disabled) {opacity:.92}
      .ub canvas:hover {opacity:.99}
    }
    .ub .seg {position:relative;display:inline-flex;align-items:center;padding:3px;border-radius:999px;background:var(--seg-bg);isolation:isolate;--ag-seg-inactive-fg:var(--dim);--ag-seg-inactive-fg-light:var(--dim);--ag-seg-active-fg:var(--ink);--ag-seg-active-fg-light:var(--ink)}
    .ub .seg button {position:relative;z-index:2;appearance:none !important;-webkit-appearance:none !important;height:28px;min-height:28px;padding:0 13px;border-radius:999px;border:0 !important;background:transparent !important;background-color:transparent !important;box-shadow:none !important;color:var(--dim) !important;white-space:nowrap}
    .ub .seg button[aria-pressed=true] {color:var(--ink) !important}
    .ub .seg button:active:not(:disabled) {transform:scale(.965)}
    .ub .seg > .ag-seg-hover-pill {position:absolute;z-index:0;left:0;top:0;width:0;height:0;border-radius:999px;background:var(--hover);opacity:0;pointer-events:none;transform:translate3d(0,0,0);will-change:transform,opacity;transition:transform 135ms cubic-bezier(0.22,1,0.36,1),opacity 135ms cubic-bezier(0.22,1,0.36,1)}
    .ub .ub-seg-thumb {position:absolute;z-index:1;left:0;top:3px;bottom:3px;width:0;border-radius:999px;background:var(--thumb);
      box-shadow:var(--thumb-shadow);pointer-events:none;transition:transform 185ms cubic-bezier(0.22,1,0.36,1),width 185ms cubic-bezier(0.22,1,0.36,1)}
    .ub .ub-seg-thumb.ub-seg-no-anim {transition:none}
    .ub .dd {position:relative;display:inline-block}
    .ub .dd-trigger {display:inline-flex;align-items:center;gap:6px;height:32px;min-height:32px;padding:0 10px 0 14px;border-radius:999px;
      background:var(--pill-bg);border:1px solid var(--pill-bd);max-width:min(100%,280px)}
    .ub .dd-trigger:active {transform:scale(.97)}
    .ub .dd-trigger:disabled {opacity:.48;cursor:not-allowed;transform:none}
    .ub .ub-export-toast {margin-top:8px;padding:7px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);font-size:12px;color:var(--ink)}
    .ub .ub-export-toast[data-tone=ok] {border-color:color-mix(in srgb,#34D399 40%,var(--line));color:var(--ink)}
    .ub .ub-export-toast[data-tone=err] {border-color:color-mix(in srgb,#F87171 45%,var(--line));color:var(--warn)}
    .ub .dd-text {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ub .dd-chev {color:var(--dim);transition:transform 160ms var(--ease)}
    .ub .dd[data-open] .dd-chev {transform:rotate(180deg)}
    .ub .dd-menu {position:absolute;z-index:40;top:calc(100% + 6px);right:0;min-width:max(100%,188px);max-width:min(320px,92cqw);
      max-height:320px;overflow:auto;padding:6px;border-radius:16px;background:var(--menu);border:1px solid var(--menu-bd);
      box-shadow:var(--menu-shadow);transform-origin:top right;opacity:0;transform:scale(.96);visibility:hidden;pointer-events:none;
      transition:opacity 150ms var(--ease),transform 150ms var(--ease),visibility 0s linear 150ms}
    .ub .dd[data-open] .dd-menu {opacity:1;transform:none;visibility:visible;pointer-events:auto;transition-delay:0s}
    .ub .dd-opt {display:flex;align-items:center;justify-content:space-between;gap:14px;width:100%;height:34px;min-height:34px;
      padding:0 10px;border-radius:10px;text-align:start;white-space:nowrap}
    .ub .dd-opt span {overflow:hidden;text-overflow:ellipsis}
    .ub .dd-opt:focus-visible {outline:none;background:var(--menu-hover)}
    .ub .dd-opt svg {opacity:0}
    .ub .dd-opt[aria-selected=true] svg {opacity:1}
    .ub .notice {gap:14px;margin:30px 0 4px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:var(--card)}
    .ub .sync {display:flex;align-items:center;gap:8px;margin-inline-start:auto}
    .ub .refresh {width:32px;padding:0}
    .ub .refresh:active:not(:disabled) {transform:scale(.94)}
    .ub .refresh svg {transform-origin:50% 50%;transform-box:fill-box}
    .ub .card {background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 18px;margin-top:12px}
    .ub .limit+.limit {margin-top:22px}
    .ub .limit .row+.row {margin-top:2px}
    .ub .meter {margin-top:8px;height:7px;border-radius:12px;background:var(--track);overflow:hidden}
    .ub .meter i {display:block;background:var(--fill);height:100%;border-radius:12px;transition:width 240ms var(--ease)}
    .ub .limit .bare {padding:0 6px;min-height:24px}
    .ub .limit-meta {display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:100%}
    .ub .ub-cap-hint {font-size:12px;color:var(--dim);max-width:100%;overflow-wrap:anywhere}
    .ub .ub-as-chip {--ub-as-tone:#34D399;display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:999px;
      font-size:11.5px;line-height:1.45;color:var(--ink);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;
      background:color-mix(in srgb,var(--ub-as-tone) 14%,transparent);
      border:1px solid color-mix(in srgb,var(--ub-as-tone) 38%,var(--line))}
    .ub .ub-as-chip i {display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--ub-as-tone);flex:none}
    .ub .ub-as-chip[data-ub-autostart-state=in_flight] {--ub-as-tone:#63B3FF}
    .ub .ub-as-chip[data-ub-autostart-state=cooldown] {--ub-as-tone:#edaf65}
    .ub .ub-as-chip[data-ub-autostart-state=paused] {--ub-as-tone:#F87171}
    :host([data-theme=light]:not([data-panel-tone=dark])) .ub .ub-as-chip,:host([data-panel-tone=light]) .ub .ub-as-chip,
    :host(:not([data-panel-tone]):not([data-theme])) .ub.light .ub-as-chip {--ub-as-tone:#15803D}
    :host([data-theme=light]:not([data-panel-tone=dark])) .ub .ub-as-chip[data-ub-autostart-state=in_flight],
    :host([data-panel-tone=light]) .ub .ub-as-chip[data-ub-autostart-state=in_flight],
    :host(:not([data-panel-tone]):not([data-theme])) .ub.light .ub-as-chip[data-ub-autostart-state=in_flight] {--ub-as-tone:#1D4ED8}
    :host([data-theme=light]:not([data-panel-tone=dark])) .ub .ub-as-chip[data-ub-autostart-state=cooldown],
    :host([data-panel-tone=light]) .ub .ub-as-chip[data-ub-autostart-state=cooldown],
    :host(:not([data-panel-tone]):not([data-theme])) .ub.light .ub-as-chip[data-ub-autostart-state=cooldown] {--ub-as-tone:#b75622}
    :host([data-theme=light]:not([data-panel-tone=dark])) .ub .ub-as-chip[data-ub-autostart-state=paused],
    :host([data-panel-tone=light]) .ub .ub-as-chip[data-ub-autostart-state=paused],
    :host(:not([data-panel-tone]):not([data-theme])) .ub.light .ub-as-chip[data-ub-autostart-state=paused] {--ub-as-tone:#B91C1C}
    .ub .bh-read {margin-top:2px}
    .ub .bh-sub-row {display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .ub .ub-trend-cap {font-size:12px;color:var(--dim);max-width:100%;overflow-wrap:anywhere}
    .ub .big {font-size:28px;font-weight:500;line-height:1.25;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
    .ub .bh-plot {position:relative;margin-top:10px}
    .ub .bh-canvas {display:block;width:100%;height:168px;cursor:pointer}
    .ub .axis {margin-top:6px;flex-wrap:nowrap}
    .ub .axis small {font-size:12px;white-space:nowrap}
    .ub .bh-axis {padding-inline-end:40px}
    .ub label {cursor:pointer;padding-block:7px}
    .ub label:active,.ub input[type="checkbox"]:active:not(:disabled),.ub canvas:active {opacity:.95}
    .ub input {appearance:none;width:34px;height:20px;border-radius:12px;background:var(--dim);padding:3px;margin:0;cursor:pointer;
      transition:background-color 150ms ease}
    .ub input:checked {background:var(--ink)}
    .ub input:before {content:"";display:block;width:14px;height:14px;border-radius:50%;background:var(--surface);will-change:transform;transition:transform 200ms var(--ease)}
    .ub input:checked:before {transform:translateX(14px)}
    .ub .more {margin-top:14px}
    .ub .hist-row {padding-block:10px}
    .ub .toolbar {margin-top:16px}
    .ub .datebar {margin-top:18px}
    .ub .date-label {font-size:14px;font-variant-numeric:tabular-nums}
    .ub .plot-wrap {overflow:hidden;direction:ltr}
    .ub .ub-usage-plot {margin-top:12px}
    .ub .st-canvas {display:block;width:100%;height:160px;cursor:pointer}
    .ub .legend {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:16px}
    .ub .lg {display:flex;gap:10px;align-items:stretch;padding:8px 10px;border-radius:12px;text-align:start;min-height:52px}
    .ub .lg.is-focus {background:var(--hover)}
    .ub .lg i {display:block;width:4px;flex:none;border-radius:4px}
    .ub .lg .name {display:block;font-size:13px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ub .lg .lg-pct {display:block;font-size:18px;font-weight:500;line-height:1.3}
    .ub .lg[aria-pressed=false] {opacity:.45}
    .ub .lg[aria-pressed=false] .name {text-decoration:line-through}
    .ub .chat-grid {display:grid;grid-template-columns:minmax(0,1fr) 112px 112px 104px;align-items:center;gap:8px}
    .ub .chat-head {font-size:12px;color:var(--dim);padding:8px 10px 6px 36px;margin-top:14px}
    .ub .chat-head span:not(:first-child),.ub .chat-row .num {text-align:end}
    .ub .chat-row {width:100%;min-height:44px;padding:8px 10px;border-radius:0;border-top:1px solid var(--line);text-align:start;
      transition:background-color 140ms var(--ease),transform 120ms var(--ease)}
    .ub .chat-row:active:not(:disabled) {transform:scale(.995);background:var(--hover)}
    .ub .chat-row[aria-expanded=true] {background:color-mix(in srgb,var(--ink) 3%,transparent)}
    .ub .chat-name {display:flex;align-items:center;gap:8px;min-width:0}
    .ub .chat-name span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ub .chev-r {color:var(--dim);will-change:transform;transition:transform 200ms var(--ease)}
    .ub [aria-expanded=true] .chev-r {transform:rotate(90deg)}
    .ub .chat-detail,.ub .cy-detail {margin:2px 10px 10px 36px;padding:12px 14px;border-radius:12px;background:color-mix(in srgb,var(--ink) 4%,transparent);
      will-change:transform,opacity}
    .ub .kv {display:grid;grid-template-columns:72px minmax(0,1fr);gap:6px 12px;font-size:13px}
    .ub .kv dt {color:var(--dim)}
    .ub .kv dd {margin:0;display:flex;flex-wrap:wrap;gap:4px 16px}
    .ub .kv dd b {font-weight:400;color:var(--dim);margin-inline-start:6px}
    .ub .open-chat {margin-top:12px;height:28px;min-height:28px;padding:0 12px;will-change:transform;
      transition:transform 140ms var(--ease),background-color 150ms ease,border-color 150ms ease}
    .ub .open-chat svg {transition:transform 160ms var(--ease)}
    @media (hover:hover) and (pointer:fine) {
      .ub .open-chat:hover svg {transform:translate3d(2px,-2px,0)}
    }
    .ub .open-chat:active:not(:disabled) {transform:scale(.96)}
    .ub .more {margin-top:14px;will-change:transform;transition:transform 140ms var(--ease),background-color 150ms ease,border-color 150ms ease}
    .ub .more:active:not(:disabled) {transform:scale(.96)}
    .ub .info {width:22px;height:22px;min-height:22px;padding:0;border-radius:999px;color:var(--dim);display:inline-flex;align-items:center;justify-content:center}
    .ub .lh-cols {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;margin-top:14px}
    .ub .lh-head {display:grid;grid-template-columns:minmax(0,1fr) auto;font-size:12px;color:var(--dim);padding:8px 10px 6px 32px}
    .ub .cy-row {display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:8px;align-items:center;width:100%;min-height:44px;
      padding:8px 10px;border-radius:0;border-top:1px solid var(--line);text-align:start;
      transition:background-color 140ms var(--ease),transform 120ms var(--ease)}
    .ub .cy-row:active:not(:disabled) {transform:scale(.995);background:var(--hover)}
    .ub .cy-row small {display:block;font-size:12px}
    .ub .cy-detail {margin:2px 0 10px 32px}
    .ub .cy-item {display:flex;justify-content:space-between;gap:12px;font-size:13px;padding-block:3px}
    .ub .cy-item span:last-child {color:var(--dim)}
    .ub .lc {position:relative;margin-top:12px}
    .ub .lc-canvas {display:block;width:100%;height:176px;cursor:pointer}
    .ub .lc-axis {padding-inline-start:30px}
    .ub .tip {position:absolute;left:0;top:0;pointer-events:none;z-index:5;background:var(--menu);border:1px solid var(--menu-bd);
      border-radius:12px;padding:10px 12px;font-size:12px;min-width:150px;max-width:min(260px,100%);box-shadow:var(--menu-shadow);
      will-change:transform,opacity;opacity:1;transition:transform 120ms var(--ease),opacity 130ms var(--ease)}
    .ub .tip[hidden] {display:none !important;opacity:0}
    .ub .tip .row {flex-wrap:nowrap;gap:14px}
    .ub .tip i,.ub .chip i {display:inline-block;width:8px;height:8px;border-radius:50%;margin-inline-end:6px}
    .ub .chips {display:flex;flex-wrap:wrap;gap:4px 6px;margin-top:12px}
    .ub .chip {display:inline-flex;align-items:center;height:28px;min-height:28px;padding:0 10px;border-radius:999px;font-size:12px;color:var(--dim)}
    .ub .chip[aria-pressed=false] {opacity:.42;text-decoration:line-through}
    @container (max-width:640px) { .ub .lh-cols {grid-template-columns:minmax(0,1fr)} }
    @container (max-width:560px) {
      .ub h1 {font-size:22px} .ub .card {padding:12px}
      .ub .chat-grid {grid-template-columns:minmax(0,1fr) 62px 62px 70px;gap:6px} .ub .chat-head {padding-inline-start:30px}
      .ub .chat-detail {margin-inline-start:10px}
      .ub .legend {grid-template-columns:repeat(3,minmax(0,1fr))} .ub .lg {padding:6px;gap:6px}
      .ub .lg .lg-pct {font-size:15px} .ub .notice svg.gauge {display:none}
    }
    @media (prefers-reduced-motion:reduce) {
      .ub button,.ub .ub-seg-thumb,.ub .dd-menu,.ub .dd-chev,.ub .chev-r,.ub input,.ub input:before,
      .ub .meter i,.ub .tip,.ub .open-chat,.ub .open-chat svg,.ub .more,.ub .chat-row,.ub .cy-row {transition:none !important}
      .ub button:active:not(:disabled),.ub .seg button:active:not(:disabled),.ub .dd-trigger:active,
      .ub .open-chat:active:not(:disabled),.ub .open-chat:hover svg,.ub .more:active:not(:disabled),
      .ub .chat-row:active:not(:disabled),.ub .cy-row:active:not(:disabled) {transform:none !important}
      .ub .dd-menu {transform:none !important}
    }
  `;
  const icon = (path, size = 22, extra = '') => `<svg aria-hidden="true" ${extra} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const gauge = icon('M4 19a10 10 0 1 1 16 0M13.5 10.5 19 5M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0', 22, 'class="gauge"');
  const refreshIcon = icon('M20 11a8 8 0 1 0-2.3 5.7M20 4.5V11h-6.5', 16);
  const chev = icon('m6 9 6 6 6-6', 14, 'class="dd-chev"');
  const chevRight = icon('m9 6 6 6-6 6', 14, 'class="chev-r"');
  const check = icon('m5 12.5 4.5 4.5L19 7.5', 15);
  const external = icon('M7 17 17 7M9 7h8v8', 13);
  const infoIcon = icon('M12 16.5v-5M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', 15);
  const keyLabel = (k, group) => {
    if (k === 'cli') return 'CLI';
    if (k === 'agent' || (group === 'feature' && k === 'subagent')) return tr('f_subagent');
    if (group === 'feature') return tr('f_' + k);
    if (group === 'trigger') return tr('t_' + k);
    if (group === 'tools') return tr('k_' + k);
    if (group === 'model') return k;
    return tr(k);
  };
  const button = (action, label, extra = '') => `<button type="button" data-action="${esc(action)}" ${extra}>${label}</button>`;
  const meter = (n, warn = false) => `<div class="meter"><i style="width:${Math.max(0, Math.min(n, 100))}%;${warn ? 'background:var(--warn)' : ''}"></i></div>`;
  const empty = () => `<p class="rule">${tr('empty')}</p>`;

  const readCanvasDpr = (canvasEl) => {
    const viewDpr = Number(canvasEl?.ownerDocument?.defaultView?.devicePixelRatio);
    if (Number.isFinite(viewDpr) && viewDpr > 0) return viewDpr;
    const winDpr = typeof window !== 'undefined' ? Number(window.devicePixelRatio) : NaN;
    return Number.isFinite(winDpr) && winDpr > 0 ? winDpr : 1;
  };

  function drawStacked(c, sd, state, hooks = {}) {
    const { days, keys } = sd;
    const data = days.map(d => keys.map(k => state.hidden.has(k) ? 0 : d.values.get(k) || 0));
    const sums = data.map(v => v.reduce((a, b) => a + b, 0));
    const ctx = c.getContext('2d');
    let hover = -1, selected = -1, lastViaKeyboard = false;
    let paintRaf = 0, cachedRect = null, cachedRectTs = 0, cachedInk = null, cachedW = 0, cachedH = 0, cachedDpr = 1, cachedBars = null;
    const perf = { paintCount: 0, rectReads: 0, styleReads: 0, layoutReads: 0 };
    c.pg = { bars: [], hoverBox: null, selBox: null, hover: -1, perf };
    const getRect = (force = false) => {
      const tNow = Date.now();
      if (!force && cachedRect && cachedRect.width > 0 && (tNow - cachedRectTs) < 250) return cachedRect;
      cachedRect = c.getBoundingClientRect();
      cachedRectTs = tNow;
      perf.rectReads += 1;
      return cachedRect;
    };
    const invalidateCache = () => { cachedRect = null; cachedInk = null; cachedBars = null; };
    function paint(forceStyle = false) {
      if (!c.isConnected) return;
      rafCancel(paintRaf);
      paintRaf = 0;
      let dpr = cachedDpr;
      let W = cachedW;
      let H = cachedH;
      if (forceStyle || !cachedBars || W <= 0 || H <= 0) {
        dpr = cachedDpr = readCanvasDpr(c);
        perf.layoutReads += 1;
        W = Math.max(1, Math.round(c.clientWidth * dpr));
        H = Math.max(1, Math.round(c.clientHeight * dpr));
        if (W !== cachedW || H !== cachedH) {
          c.width = cachedW = W;
          c.height = cachedH = H;
          cachedRect = null;
        }
        cachedBars = geometry(W, H - 2, sums);
      }
      const bars = cachedBars;
      Object.assign(c.pg, { bars, hoverBox: null, selBox: null, hover });
      if (forceStyle || !cachedInk) {
        cachedInk = getComputedStyle(c).color;
        perf.styleReads += 1;
      }
      const ink = cachedInk;
      perf.paintCount += 1;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = ink;
      ctx.globalAlpha = .085;
      for (let i = 0; i <= 3; i++) ctx.fillRect(0, Math.round((H - 4) * i / 3) + 1, W, 1);
      ctx.globalAlpha = 1;
      const focus = state.focusKey == null ? -1 : keys.indexOf(state.focusKey);
      bars.forEach((b, i) => {
        if (!b.h) {
          if (i !== selected && i !== hover) return;
          const minH = Math.max(2, Math.round(3 * dpr));
          const barY = Math.max(0, b.botY - minH);
          const r = Math.min(minH / 2, b.w / 3);
          ctx.save();
          ctx.fillStyle = ink;
          ctx.globalAlpha = i === selected ? .85 : .55;
          ctx.beginPath();
          ctx.roundRect(b.x, barY, b.w, minH, [r, r, 0, 0]);
          ctx.fill();
          if (i === selected) {
            ctx.globalAlpha = 1;
            ctx.strokeStyle = ink;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
          ctx.restore();
          const box = { x: b.x - .5, y: barY - .5, w: b.w + 1, h: minH + 1, baseline: true };
          if (i === hover) c.pg.hoverBox = box;
          if (i === selected) c.pg.selBox = box;
          return;
        }
        const radius = Math.min(b.w / 3, 6 * dpr, b.h / 2);
        const dimBar = hover >= 0 && i !== hover;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(b.x, b.topY, b.w, b.h, [radius, radius, 0, 0]);
        ctx.clip();
        let sum = 0, y = b.botY;
        data[i].forEach((v, index) => {
          sum += v;
          const top = b.botY - Math.round(sum / sums[i] * b.h);
          ctx.globalAlpha = dimBar || (focus >= 0 && index !== focus) ? .28 : 1;
          ctx.fillStyle = colors[index % colors.length];
          ctx.fillRect(b.x, top, b.w, y - top);
          y = top;
        });
        ctx.restore();
        ctx.globalAlpha = 1;
        if (i !== selected && i !== hover) return;
        const box = { x: b.x - .5, y: b.topY - .5, w: b.w + 1, h: b.h + 1 };
        if (i === hover) c.pg.hoverBox = box;
        if (i !== selected) return;
        c.pg.selBox = box;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, [radius, radius, 0, 0]);
        ctx.stroke();
      });
    }
    function schedulePaint() {
      if (paintRaf) return;
      paintRaf = rafSchedule(() => { paintRaf = 0; paint(false); });
    }
    function setHover(i, immediate = false, viaKeyboard = false) {
      if (hover === i && lastViaKeyboard === viaKeyboard) return;
      hover = i;
      lastViaKeyboard = viaKeyboard;
      c.pg.hover = i;
      if (immediate) paint(false);
      else schedulePaint();
      hooks.hover?.(i, { immediate, viaKeyboard });
    }
    const pick = (e, forceRect = false) => {
      const rect = getRect(forceRect);
      if (!rect || !rect.width) return -1;
      const x = (e.clientX - rect.left) * c.width / rect.width;
      const bars = c.pg.bars;
      return bars.findIndex((b, j) => !bars[j + 1] || x < (b.x + b.w / 2 + bars[j + 1].x + bars[j + 1].w / 2) / 2);
    };
    c.onpointerenter = () => { cachedRect = null; };
    c.onpointermove = e => setHover(pick(e), Boolean(e && e.isTrusted === false), false);
    c.onpointerleave = e => { cachedRect = null; setHover(-1, Boolean(e && e.isTrusted === false), false); };
    c.onblur = () => { cachedRect = null; setHover(-1, true, false); };
    c.onclick = e => { setHover(pick(e, true), true, false); selected = selected === hover ? -1 : hover; paint(false); };
    c.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        if (selected >= 0 || hover >= 0) {
          selected = -1;
          setHover(-1, true, false);
          paint(false);
          e.preventDefault?.();
          e.stopPropagation?.();
        }
        return;
      }
      else if (['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        if (!days.length) return;
        const base = hover < 0 ? days.length - 1 : hover;
        const step = hover < 0 ? 0 : (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0);
        const i = Math.max(0, Math.min(days.length - 1, base + step));
        if (e.key === 'Enter' || e.key === ' ') selected = selected === i ? -1 : i;
        setHover(i, true, true);
        paint(false);
      }
    };
    paint(true);
    const repaint = (force = true) => { if (force) invalidateCache(); paint(force); };
    repaint.schedule = () => schedulePaint();
    repaint.cancel = () => { rafCancel(paintRaf); paintRaf = 0; };
    return repaint;
  }

  function drawBalance(c, m, hooks = {}) {
    const ctx = c.getContext('2d');
    let hover = -1, selected = -1;
    let paintRaf = 0, cachedRect = null, cachedRectTs = 0, cachedInk = null, cachedFont = null, cachedW = 0, cachedH = 0;
    const perf = { paintCount: 0, rectReads: 0 };
    c.pg = { bars: [], hover: -1, selected: -1, selBox: null, resets: [], hatch: null, perf };
    const getRect = (force = false) => {
      const tNow = Date.now();
      if (!force && cachedRect && cachedRect.width > 0 && (tNow - cachedRectTs) < 250) return cachedRect;
      cachedRect = c.getBoundingClientRect();
      cachedRectTs = tNow;
      perf.rectReads += 1;
      return cachedRect;
    };
    const invalidateCache = () => { cachedRect = null; cachedInk = null; cachedFont = null; };
    function paint(forceStyle = false) {
      if (!c.isConnected) return;
      rafCancel(paintRaf);
      paintRaf = 0;
      const dpr = readCanvasDpr(c);
      const W = Math.max(1, Math.round(c.clientWidth * dpr));
      const H = Math.max(1, Math.round(c.clientHeight * dpr));
      if (W !== cachedW || H !== cachedH) {
        c.width = cachedW = W;
        c.height = cachedH = H;
        cachedRect = null;
      }
      const R = Math.round(40 * dpr), T = Math.round(22 * dpr), B = H - 1;
      const plotW = W - R, plotH = B - T;
      const n = m.bins.length, step = plotW / n;
      const bw = Math.max(2, Math.floor(step) - Math.max(Math.round(3 * dpr), Math.round(step * .3)));
      const bars = m.bins.map((b, i) => {
        const x = Math.round(i * step + (step - bw) / 2);
        const h = b.pct == null ? 0 : Math.max(1, Math.round(plotH * b.pct / 100));
        return { x, w: bw, topY: B - h, botY: B, h, pct: b.pct, start: b.start, end: b.end };
      });
      Object.assign(c.pg, { bars, hover, selected, selBox: null, resets: [], hatch: null, plotW, top: T, base: B });
      if (forceStyle || !cachedInk || !cachedFont) {
        const cs = getComputedStyle(c);
        cachedInk = cs.color;
        cachedFont = cs.fontFamily || 'system-ui';
      }
      const ink = cachedInk;
      const font = cachedFont;
      perf.paintCount += 1;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = ink;
      ctx.globalAlpha = .09;
      for (const p of [0, 50, 100]) ctx.fillRect(0, Math.round(B - plotH * p / 100), plotW, 1);
      ctx.globalAlpha = .58;
      ctx.font = `${Math.round(11 * dpr)}px ${font}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const p of [0, 50, 100]) ctx.fillText(p + '%', W - 2 * dpr, Math.min(B - 6 * dpr, Math.max(T + 6 * dpr, B - plotH * p / 100)));
      const tx = t => (t - m.start) / (m.end - m.start) * plotW;
      if (m.hatchFrom != null && m.hatchFrom < m.end) {
        const x0 = Math.max(0, Math.floor(tx(m.hatchFrom)));
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, T, plotW - x0, plotH);
        ctx.clip();
        ctx.globalAlpha = .2;
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, dpr);
        const g = 8 * dpr;
        ctx.beginPath();
        for (let x = x0 - plotH; x < plotW + g; x += g) { ctx.moveTo(x, B); ctx.lineTo(x + plotH, T); }
        ctx.stroke();
        ctx.restore();
        c.pg.hatch = { x: x0, w: plotW - x0 };
      }
      const active = hover >= 0 ? hover : selected;
      ctx.globalAlpha = 1;
      bars.forEach((b, i) => {
        if (!b.h) return;
        ctx.fillStyle = active >= 0 && i !== active ? SKY_DIM : SKY;
        const r = Math.min(2 * dpr, b.w / 2, b.h);
        ctx.beginPath();
        ctx.roundRect(b.x, b.topY, b.w, b.h, [r, r, 0, 0]);
        ctx.fill();
        if (i === selected) {
          const box = { x: b.x - .5, y: b.topY - .5, w: b.w + 1, h: b.h + 1 };
          c.pg.selBox = box;
          ctx.strokeStyle = ink;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(box.x, box.y, box.w, box.h, [r, r, 0, 0]);
          ctx.stroke();
        }
      });
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1, dpr);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const drawnResetIdx = new Set();
      for (const t of m.resets) {
        const idx = bars.findIndex(b => b.end > t);
        if (idx <= 0 || drawnResetIdx.has(idx)) continue;
        drawnResetIdx.add(idx);
        const gapMid = (bars[idx - 1].x + bars[idx - 1].w + bars[idx].x) / 2;
        const x = Math.floor(gapMid) + .5;
        c.pg.resets.push(x);
        ctx.globalAlpha = .5;
        ctx.beginPath();
        ctx.moveTo(x, T - 2 * dpr);
        ctx.lineTo(x, B);
        ctx.stroke();
        ctx.globalAlpha = .62;
        ctx.fillText(tr('resetMark'), Math.min(plotW - 14 * dpr, Math.max(14 * dpr, x)), T - 7 * dpr);
      }
      ctx.setLineDash([]);
      if (active >= 0 && bars[active]) {
        const b = bars[active];
        ctx.globalAlpha = .5;
        ctx.fillStyle = ink;
        ctx.fillRect(Math.round(b.x + b.w / 2), T, Math.max(1, Math.round(dpr)), plotH);
      }
      ctx.globalAlpha = 1;
    }
    function schedulePaint() {
      if (paintRaf) return;
      paintRaf = rafSchedule(() => { paintRaf = 0; paint(false); });
    }
    function notifyActive() {
      const active = hover >= 0 ? hover : selected;
      hooks.hover?.(active, active >= 0 ? m.bins[active] : null);
    }
    function setHover(i, immediate = false, forceNotify = false) {
      if (hover === i && !forceNotify) return;
      hover = i;
      c.pg.hover = i;
      c.pg.selected = selected;
      if (immediate) paint(false);
      else schedulePaint();
      notifyActive();
    }
    function findLastValidBin() {
      for (let i = m.bins.length - 1; i >= 0; i--) {
        if (m.bins[i]?.pct != null) return i;
      }
      return -1;
    }
    const pick = (e, forceRect = false) => {
      const rect = getRect(forceRect);
      if (!rect || !rect.width) return -1;
      const x = (e.clientX - rect.left) * c.width / rect.width;
      const bars = c.pg.bars;
      if (!bars.length || x > (c.pg.plotW || c.width)) return -1;
      const i = bars.findIndex((b, j) => !bars[j + 1] || x < (b.x + b.w / 2 + bars[j + 1].x + bars[j + 1].w / 2) / 2);
      return bars[i]?.pct == null ? -1 : i;
    };
    c.onpointerenter = () => { cachedRect = null; };
    c.onpointermove = e => setHover(pick(e, false), false);
    c.onpointerleave = c.onblur = () => { cachedRect = null; setHover(-1, false, true); };
    c.onclick = e => {
      const idx = pick(e, true);
      if (idx < 0) return;
      if (selected === idx) {
        selected = -1;
        setHover(-1, true, true);
      } else {
        selected = idx;
        setHover(idx, true, true);
      }
    };
    c.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        if (selected >= 0 || hover >= 0) {
          selected = -1;
          setHover(-1, true, true);
          e.preventDefault?.();
          e.stopPropagation?.();
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const targetIdx = hover >= 0 ? hover : (selected >= 0 ? selected : findLastValidBin());
        if (targetIdx < 0 || m.bins[targetIdx]?.pct == null) return;
        if (selected === targetIdx) {
          selected = -1;
          setHover(-1, true, true);
        } else {
          selected = targetIdx;
          setHover(targetIdx, true, true);
        }
        return;
      }
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      let i = hover >= 0 ? hover : (selected >= 0 ? selected : m.bins.length);
      do i += e.key === 'ArrowLeft' ? -1 : 1; while (i >= 0 && i < m.bins.length && m.bins[i].pct == null);
      if (i >= 0 && i < m.bins.length) setHover(i, true);
    };
    paint(true);
    const repaint = (force = true) => { if (force) invalidateCache(); paint(force); };
    repaint.cancel = () => { rafCancel(paintRaf); paintRaf = 0; };
    return repaint;
  }

  function drawLines(c, cfg, hooks = {}) {
    const ctx = c.getContext('2d');
    let hover = -1;
    let paintRaf = 0, cachedRect = null, cachedRectTs = 0, cachedInk = null, cachedFont = null, cachedSurface = null, cachedW = 0, cachedH = 0;
    const perf = { paintCount: 0, rectReads: 0 };
    c.pg = { xs: [], ticks: [], hover: -1, perf };
    const getRect = (force = false) => {
      const tNow = Date.now();
      if (!force && cachedRect && cachedRect.width > 0 && (tNow - cachedRectTs) < 250) return cachedRect;
      cachedRect = c.getBoundingClientRect();
      cachedRectTs = tNow;
      perf.rectReads += 1;
      return cachedRect;
    };
    const invalidateCache = () => { cachedRect = null; cachedInk = null; cachedFont = null; cachedSurface = null; };
    function paint(forceStyle = false) {
      if (!c.isConnected) return;
      rafCancel(paintRaf);
      paintRaf = 0;
      const dpr = readCanvasDpr(c);
      const W = Math.max(1, Math.round(c.clientWidth * dpr));
      const H = Math.max(1, Math.round(c.clientHeight * dpr));
      if (W !== cachedW || H !== cachedH) {
        c.width = cachedW = W;
        c.height = cachedH = H;
        cachedRect = null;
      }
      const L = Math.round(30 * dpr), T = Math.round(10 * dpr), B = H - Math.round(4 * dpr), Rm = Math.round(6 * dpr);
      const plotW = W - L - Rm, plotH = B - T;
      const visible = cfg.keys.filter(k => !cfg.hidden.has(k));
      const max = Math.max(0, ...visible.flatMap(k => cfg.values.get(k)));
      const step = Math.max(1, Math.ceil(max / 3));
      const ticks = [0, step, step * 2, step * 3];
      const n = cfg.days.length;
      const xs = cfg.days.map((_, i) => Math.round(L + (n === 1 ? plotW / 2 : i * plotW / (n - 1))));
      const y = v => Math.round(B - plotH * v / ticks[3]);
      Object.assign(c.pg, { xs, ticks, hover });
      const isLocalLight = () => {
        const surf = c.closest?.('[data-panel-tone],[data-ag-page-theme],[data-theme]');
        const tone = surf?.getAttribute?.('data-panel-tone')
          || surf?.getAttribute?.('data-ag-page-theme')
          || surf?.getAttribute?.('data-theme');
        if (tone) return tone === 'light';
        if (c.closest?.('.ub.light')) return true;
        return document.documentElement?.getAttribute?.('data-theme') === 'light';
      };
      if (forceStyle || !cachedInk || !cachedFont) {
        const cs = getComputedStyle(c);
        cachedInk = cs.color;
        cachedFont = cs.fontFamily || 'system-ui';
        const rawBg = cs.backgroundColor;
        const cssVar = k => (typeof cs?.getPropertyValue === 'function' ? cs.getPropertyValue(k).trim() : '');
        const resolvedCard = cssVar('--ag-panel-card')
          || cssVar('--ag-host-card')
          || cssVar('--card')
          || cssVar('--ag-host-bg');
        cachedSurface = (rawBg && rawBg !== 'rgba(0, 0, 0, 0)' && rawBg !== 'transparent')
          ? rawBg
          : (resolvedCard || (isLocalLight() ? '#ffffff' : '#141418'));
      }
      const ink = cachedInk;
      const font = cachedFont;
      perf.paintCount += 1;
      ctx.clearRect(0, 0, W, H);
      ctx.font = `${Math.round(11 * dpr)}px ${font}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const t of ticks) {
        ctx.globalAlpha = .08;
        ctx.fillStyle = ink;
        ctx.fillRect(L, y(t), plotW, 1);
        ctx.globalAlpha = .55;
        ctx.fillText(String(t), L - 8 * dpr, Math.max(T, y(t)));
      }
      ctx.globalAlpha = 1;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.lineWidth = 1.75 * dpr;
      cfg.keys.forEach((k, j) => {
        if (cfg.hidden.has(k)) return;
        const vals = cfg.values.get(k);
        ctx.strokeStyle = colors[j % colors.length];
        ctx.beginPath();
        vals.forEach((v, i) => (i ? ctx.lineTo(xs[i], y(v)) : ctx.moveTo(xs[i], y(v))));
        ctx.stroke();
      });
      if (hover >= 0) {
        ctx.globalAlpha = .4;
        ctx.fillStyle = ink;
        ctx.fillRect(xs[hover], T, Math.max(1, Math.round(dpr)), plotH);
        ctx.globalAlpha = 1;
        const surface = cachedSurface;
        cfg.keys.forEach((k, j) => {
          if (cfg.hidden.has(k)) return;
          ctx.beginPath();
          ctx.arc(xs[hover], y(cfg.values.get(k)[hover]), 3.5 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = colors[j % colors.length];
          ctx.fill();
          ctx.lineWidth = 1.5 * dpr;
          const fallbackSurface = isLocalLight() ? '#ffffff' : '#141418';
          ctx.strokeStyle = surface && surface !== 'rgba(0, 0, 0, 0)' && surface !== 'transparent' ? surface : fallbackSurface;
          ctx.stroke();
        });
      }
    }
    function schedulePaint() {
      if (paintRaf) return;
      paintRaf = rafSchedule(() => { paintRaf = 0; paint(false); });
    }
    function setHover(i, clientX, hostWidth, immediate = false) {
      if (hover === i) return;
      hover = i;
      c.pg.hover = i;
      if (immediate) paint(false);
      else schedulePaint();
      hooks.hover?.(i, clientX, hostWidth, immediate);
    }
    c.onpointerenter = () => { cachedRect = null; };
    c.onpointermove = e => {
      const rect = getRect(false);
      if (!rect || !rect.width) return;
      const x = (e.clientX - rect.left) * c.width / rect.width;
      const xs = c.pg.xs;
      let best = 0;
      xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(xs[best] - x)) best = i; });
      setHover(xs.length ? best : -1, xs[best] * rect.width / c.width, rect.width, false);
    };
    c.onpointerleave = c.onblur = () => { cachedRect = null; setHover(-1, 0, 0, false); };
    c.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        if (hover >= 0) {
          setHover(-1, 0, 0, true);
          e.preventDefault?.();
          e.stopPropagation?.();
        }
        return;
      }
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const i = Math.max(0, Math.min(cfg.days.length - 1, (hover < 0 ? cfg.days.length : hover) + (e.key === 'ArrowLeft' ? -1 : 1)));
      const w = cachedRect?.width || c.clientWidth;
      setHover(i, c.pg.xs[i] * w / c.width, w, true);
    };
    paint(true);
    const repaint = (force = true) => { if (force) invalidateCache(); paint(force); };
    repaint.cancel = () => { rafCancel(paintRaf); paintRaf = 0; };
    return repaint;
  }

  function classifyTier(planObj, accountObj) {
    const p = planObj || {};
    const a = accountObj || {};
    const text = [
      p.tierKey, p.tierSpecKey, p.tierCode, p.tierId, p.teamsTier, p.tierName, p.planName, p.planLabel,
      a.tierKey, a.tierSpecKey, a.tierCode, a.tierId, a.teamsTier, a.tierName, a.planName, a.planLabel
    ].filter(Boolean).join(' ').toLowerCase();
    const rawMult = Number(p.multiplier ?? p.planMultiplier ?? a.multiplier ?? a.planMultiplier);
    const textMult = Number((text.match(/(\d+(?:\.\d+)?)\s*[x×]/) || [])[1]);
    const mult = (Number.isFinite(rawMult) && rawMult > 0) ? rawMult : (Number.isFinite(textMult) && textMult > 0 ? textMult : null);
    if (/\bultra\b|pro_ultimate|teams_tier_ultra/.test(text)) {
      return { tier: 'ultra', multiplier: mult && mult > 1 ? mult : 20 };
    }
    if (/\bteam[\s_-]*premium\b|teams_tier_premium|gemini\s+for\s+business\s+premium/.test(text)) {
      return { tier: 'team_premium', multiplier: mult && mult > 1 ? mult : 5 };
    }
    if (/\benterprise\b|enterprise[\s_-]*tier|teams_tier_enterprise|cloudaicompanion[\s_-]*enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(text)) {
      return { tier: 'enterprise', multiplier: mult && mult > 1 ? mult : 5 };
    }
    if (mult != null && mult >= 10) {
      return { tier: 'ultra', multiplier: mult };
    }
    if (/\bfree\b|gratis|individual_free|免费|starter[\s_-]*quota/.test(text)) {
      return { tier: 'free', multiplier: 1 };
    }
    if (/\bplus\b|g1[\s_-]*plus[\s_-]*tier|teams_tier_plus/.test(text)) {
      return { tier: 'plus', multiplier: mult && mult > 1 ? mult : 1 };
    }
    return { tier: 'pro', multiplier: mult && mult > 1 ? mult : 1 };
  }
  function tierBaseCapacity(tierInfo, kind) {
    const isWeek = kind === 'week';
    if (tierInfo.tier === 'free') return isWeek ? 15000000 : 3000000;
    const proBase = isWeek ? 75000000 : 15000000;
    if (tierInfo.tier === 'ultra') return proBase * (tierInfo.multiplier > 1 ? tierInfo.multiplier : 20);
    if (tierInfo.tier === 'team_premium' || tierInfo.tier === 'enterprise') {
      return proBase * (tierInfo.multiplier > 1 ? tierInfo.multiplier : 5);
    }
    return proBase * (tierInfo.multiplier > 1 ? tierInfo.multiplier : 1);
  }
  function isPlausibleRate(rate) {
    if (!Number.isFinite(rate) || rate <= 0) return false;
    const cap = 100 / rate;
    return cap >= 50000 && cap <= 5e10;
  }
  function quotaScope(value) {
    const scope = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return /^acct_[0-9a-f]{16}$/.test(scope) ? scope : '';
  }
  function quotaLedgerMatchesScope(ql, scope) {
    return Boolean(scope && ql && ql.ok !== false
      && ((ql.byPool && typeof ql.byPool === 'object') || (ql.rawTimelineByWindow && typeof ql.rawTimelineByWindow === 'object'))
      && (ql.windowKey == null || ql.windowKey === 'weekly') && quotaScope(ql.accountScopeKey) === scope);
  }
  function ledgerWeeklyCapacity(quotaLedger, poolKey, scope) {
    if (!poolKey || !quotaLedgerMatchesScope(quotaLedger, scope)) return null;
    const wc = quotaLedger.byPool?.[poolKey]?.weeklyCapacity;
    if (!wc || typeof wc !== 'object') return null;
    const rawTpp = wc.tokensPerPp;
    const rawApprox = wc.approxTotalTokens;
    const tokensPerPp = (Number.isFinite(rawTpp) && rawTpp > 0)
      ? rawTpp
      : ((Number.isFinite(rawApprox) && rawApprox > 0) ? rawApprox / 100 : NaN);
    if (!Number.isFinite(tokensPerPp) || tokensPerPp <= 0) return null;
    const rate = 1 / tokensPerPp;
    if (!isPlausibleRate(rate)) return null;
    const approxTotalTokens = (Number.isFinite(rawApprox) && rawApprox > 0) ? rawApprox : Math.round(tokensPerPp * 100);
    return { rate, tokensPerPp, approxTotalTokens, raw: wc };
  }
  function collectLedgerBalanceSamples(poolLedger, minTs, maxTs) {
    if (!poolLedger || typeof poolLedger !== 'object') return [];
    const out = [];
    const addPoint = (ts, pct) => {
      if (!Number.isFinite(ts) || ts < minTs || ts > maxTs) return;
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return;
      out.push({ ts, pct });
    };
    if (Array.isArray(poolLedger.recentSnapshots)) {
      for (const snap of poolLedger.recentSnapshots) {
        if (!snap || typeof snap !== 'object' || snap.estimated === true) continue;
        const pctVal = Number.isFinite(snap.remainingPct)
          ? snap.remainingPct
          : (Number.isFinite(snap.remainingFraction) ? snap.remainingFraction * 100 : NaN);
        addPoint(snap.ts ?? snap.sampledAtMs, pctVal);
      }
    }
    if (poolLedger.dailyMap && typeof poolLedger.dailyMap === 'object') {
      for (const dayRec of Object.values(poolLedger.dailyMap)) {
        if (!dayRec || !Array.isArray(dayRec.slots)) continue;
        for (const sl of dayRec.slots) {
          if (!sl || !Number.isFinite(sl.samples) || sl.samples <= 0 || sl.estimated === true) continue;
          if (Number.isFinite(sl.startFraction)) addPoint(sl.firstTsMs, sl.startFraction * 100);
          if (Number.isFinite(sl.endFraction)) addPoint(sl.lastTsMs, sl.endFraction * 100);
        }
      }
    }
    return out;
  }
  function observedIntervalRate(intervalsList, scopeSet, poolKey, kind) {
    if (!Array.isArray(intervalsList) || !intervalsList.length || !scopeSet?.size || !poolKey) return null;
    const isWeek = kind === 'week';
    let sumDrop = 0, sumTokens = 0;
    for (const iv of intervalsList) {
      if (!iv || typeof iv !== 'object') continue;
      if (iv.isReliableContinuous === false || iv.hasSamplingGap === true || iv.splitReason) continue;
      if (iv.poolKey !== poolKey) continue;
      const ivScopes = [iv.accountScopeKey, iv.email, iv.accountId].filter(Boolean).map(v => String(v).trim().toLowerCase());
      if (!ivScopes.some(sc => scopeSet.has(sc))) continue;
      const ivTokens = Number(iv.totalTokens);
      if (!Number.isFinite(ivTokens) || ivTokens <= 0) continue;
      let dropPp = NaN;
      if (iv.bucketDeltas && typeof iv.bucketDeltas === 'object') {
        const bd = isWeek
          ? (iv.bucketDeltas.weekly || iv.bucketDeltas['7d'] || iv.bucketDeltas['7D'])
          : (iv.bucketDeltas['5h'] || iv.bucketDeltas['5hour'] || iv.bucketDeltas['5H']);
        if (bd && typeof bd === 'object' && !bd.resetDetected) {
          if (Number.isFinite(bd.startRemainingPct) && Number.isFinite(bd.endRemainingPct)) {
            dropPp = bd.startRemainingPct - bd.endRemainingPct;
          } else if (Number.isFinite(bd.startRemainingFraction) && Number.isFinite(bd.endRemainingFraction)) {
            dropPp = (bd.startRemainingFraction - bd.endRemainingFraction) * 100;
          } else if (Number.isFinite(bd.deltaPp)) {
            dropPp = -bd.deltaPp;
          }
        }
      } else if (!iv.resetDetected) {
        const wk = String(iv.windowKey || iv.windowShort || '');
        const matchWin = isWeek ? /^(weekly|7d)$/i.test(wk) : /^(5h|5hour)$/i.test(wk);
        if (matchWin) {
          if (Number.isFinite(iv.startRemainingPct) && Number.isFinite(iv.endRemainingPct)) {
            dropPp = iv.startRemainingPct - iv.endRemainingPct;
          } else if (Number.isFinite(iv.deltaPp)) {
            dropPp = -iv.deltaPp;
          }
        }
      }
      if (!Number.isFinite(dropPp) || dropPp <= 0 || dropPp > 100) continue;
      const sampleRate = dropPp / ivTokens;
      if (!isPlausibleRate(sampleRate)) continue;
      sumDrop += dropPp;
      sumTokens += ivTokens;
    }
    if (sumDrop > 0 && sumTokens > 0) {
      const rate = sumDrop / sumTokens;
      if (isPlausibleRate(rate)) return rate;
    }
    return null;
  }
  function resolveWindowRate(ctx, w) {
    if (!w?.valid || w.shared) return { rate: null, level: 0 };
    const { rows: acctRows = [], now: curNow, intervals: ivs = [], active: curAcct = {}, accounts: allAccts = [],
      price: curPrice = {}, raw: rawPayload = null, planFor, quotaLedger = null } = ctx || {};
    if (w.remaining < 100) {
      let winTokens = 0;
      for (const r of acctRows) if (r.pool === w.key && r.ts >= w.start && r.ts <= curNow) winTokens += r.tokens;
      if (winTokens > 0) {
        const r1 = (100 - w.remaining) / winTokens;
        if (isPlausibleRate(r1)) return { rate: r1, level: 1 };
      }
    }
    const myScopes = new Set([curAcct.accountScopeKey, curAcct.email, curAcct.accountId, ctx?.scope]
      .filter(Boolean).map(v => String(v).trim().toLowerCase()));
    if (w.kind === 'week') {
      const ql = quotaLedger || rawPayload?.quotaLedger || null;
      const lCap = ledgerWeeklyCapacity(ql, w.key, quotaScope(curAcct.accountScopeKey || ctx?.scope));
      if (lCap) return { rate: lCap.rate, level: 2, source: 'quota_ledger' };
    }
    const r2 = observedIntervalRate(ivs, myScopes, w.key, w.kind);
    if (r2 != null) return { rate: r2, level: 2 };
    const myTier = classifyTier(curPrice, curAcct);
    const peerList = (Array.isArray(allAccts) ? allAccts : []).filter(a => {
      if (!a) return false;
      const aScopes = [a.accountScopeKey, a.email, a.accountId].filter(Boolean).map(v => String(v).trim().toLowerCase());
      if (aScopes.some(sc => myScopes.has(sc))) return false;
      const peerPlan = a.planStatus || a.quotaSnapshot?.planStatus || planFor?.(a) || a;
      return classifyTier(peerPlan, a).tier === myTier.tier;
    });
    if (peerList.length) {
      const peerRateSamples = [];
      for (const peer of peerList) {
        const peerPlan = peer.planStatus || peer.quotaSnapshot?.planStatus || planFor?.(peer) || peer;
        const peerTier = classifyTier(peerPlan, peer);
        const peerScopes = new Set([peer.accountScopeKey, peer.email, peer.accountId].filter(Boolean).map(v => String(v).trim().toLowerCase()));
        const pr = observedIntervalRate(ivs, peerScopes, w.key, w.kind);
        if (pr != null) {
          const scaled = pr * (peerTier.multiplier / myTier.multiplier);
          if (isPlausibleRate(scaled)) peerRateSamples.push(scaled);
        }
      }
      if (peerRateSamples.length) {
        peerRateSamples.sort((a, b) => a - b);
        const mid = Math.floor(peerRateSamples.length / 2);
        const med = peerRateSamples.length % 2 ? peerRateSamples[mid] : (peerRateSamples[mid - 1] + peerRateSamples[mid]) / 2;
        return { rate: med, level: 3 };
      }
      const estRates = [];
      for (const peer of peerList) {
        const peerPlan = peer.planStatus || peer.quotaSnapshot?.planStatus || planFor?.(peer) || peer;
        const peerTier = classifyTier(peerPlan, peer);
        const snapPools = peer.quotaSnapshot?.pools || [];
        for (const pl of snapPools) {
          if (pl?.poolKey !== w.key) continue;
          for (const b of pl.buckets || []) {
            const bkKind = /^(5h|5hour)$/i.test(b.windowKey || b.windowShort) ? 'five' : /^(weekly|7d)$/i.test(b.windowKey || b.windowShort) ? 'week' : null;
            if (bkKind !== w.kind) continue;
            const te = b.tokenEstimate;
            const estTot = Number(te?.estTotalTokens);
            if (te && te.estSource !== 'tier_ref' && te.estSource !== 'unreliable_cached' && Number.isFinite(estTot) && estTot > 0) {
              const scaled = (100 / estTot) * (peerTier.multiplier / myTier.multiplier);
              if (isPlausibleRate(scaled)) estRates.push(scaled);
            }
          }
        }
      }
      if (estRates.length) {
        estRates.sort((a, b) => a - b);
        const mid = Math.floor(estRates.length / 2);
        const med = estRates.length % 2 ? estRates[mid] : (estRates[mid - 1] + estRates[mid]) / 2;
        return { rate: med, level: 3 };
      }
      if (rawPayload?.usageBilling?.calls?.length) {
        const livePeerRates = [];
        for (const peer of peerList) {
          const peerWins = windows(peer.quotaSnapshot, curNow);
          const pw = peerWins.find(x => x.valid && !x.shared && x.key === w.key && x.kind === w.kind && x.remaining < 100);
          if (!pw) continue;
          const peerPlan = peer.planStatus || peer.quotaSnapshot?.planStatus || planFor?.(peer) || peer;
          const peerTier = classifyTier(peerPlan, peer);
          const pRows = ledger(rawPayload, peer);
          let pTokens = 0;
          for (const r of pRows) if (r.pool === pw.key && r.ts >= pw.start && r.ts <= curNow) pTokens += r.tokens;
          if (pTokens > 0) {
            const scaled = ((100 - pw.remaining) / pTokens) * (peerTier.multiplier / myTier.multiplier);
            if (isPlausibleRate(scaled)) livePeerRates.push(scaled);
          }
        }
        if (livePeerRates.length) {
          livePeerRates.sort((a, b) => a - b);
          const mid = Math.floor(livePeerRates.length / 2);
          const med = livePeerRates.length % 2 ? livePeerRates[mid] : (livePeerRates[mid - 1] + livePeerRates[mid]) / 2;
          return { rate: med, level: 3 };
        }
      }
    }
    const baseCap = tierBaseCapacity(myTier, w.kind);
    return { rate: 100 / baseCap, level: 4 };
  }

  function mount(host, options = {}) {
    const target = host.shadowRoot || host.attachShadow({ mode: 'open' });
    target.innerHTML = `<style>${css}</style><main class="ub"></main>`;
    const root = target.querySelector('.ub');
    const doc = host.ownerDocument || document;
    const s = { tab: 'overview', span: 7, group: 'feature', metric: 'tokens', page: 0, hidden: new Set(), focusKey: null,
      period: 'five', schedule: 'upcoming', account: options.account || '', limitGroup: 'feature', toolSpan: 7, msgSpan: 7,
      msgGroup: 'model', toolHidden: new Set(), msgHidden: new Set(), expandedChat: null, cycleToggled: new Set(), open: null };
    const dd = (key, choices, labelOf, aria) => {
      const current = choices.some(k => String(k) === String(s[key])) ? s[key] : choices[0];
      return `<div class="dd" data-dd="${key}"><button type="button" class="dd-trigger" data-dd-toggle="${key}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(aria)}: ${esc(labelOf(current))}"><span class="dd-text">${esc(labelOf(current))}</span>${chev}</button>
        <div class="dd-menu" role="listbox" aria-label="${esc(aria)}">${choices.map(k => `<button type="button" role="option" class="dd-opt" tabindex="-1" data-dd-pick="${key}" data-value="${esc(k)}" aria-selected="${String(k) === String(current)}"><span>${esc(labelOf(k))}</span>${check}</button>`).join('')}</div></div>`;
    };
    const seg = (key, choices, labelOf) => `<div class="seg" data-seg="${key}" role="group"><span class="ub-seg-thumb" aria-hidden="true"></span>${
      choices.map(k => button(key + ':' + k, esc(labelOf(k)), `aria-pressed="${String(s[key]) === String(k)}"`)).join('')}</div>`;
    const more = (key, count, n) => count > n ? button(key, tr(s[key] ? 'less' : 'more'), `class="pill more" aria-expanded="${!!s[key]}"`) : '';
    const spanSeg = key => seg(key, [7, 30], k => tr('days' + k));
    let cachedLedgerSig = '', cachedScope = '';
    let rowsByPool = new Map();
    const quotaLedgerCache = new Map();
    let quotaLedgerRev = 0, repaintPending = false;
    let active, accounts, rows, limits, book, now, price, synced, intervals, rawData, seriesData, timer, clickTimer, disposed;
    let lastRecent = [];
    let activeQuotaLedger = null, activeAutoStart = null, activeIsLive = false, activeScope = '';
    let paints = [];
    let lineChartPaints = { tools: null, messages: null };
    let lastRenderedHtml = '', lastRenderSig = '', lastPreRenderSig = '', scrollRestoreRaf = 0;
    const prefOptimistic = new Map();

    function collectScrollAncestors() {
      const list = [];
      const seen = new Set();
      let cur = host;
      let hops = 0;
      while (cur && hops < 24) {
        if (!seen.has(cur) && cur.nodeType === 1) {
          seen.add(cur);
          const st = Number(cur.scrollTop || 0);
          const sl = Number(cur.scrollLeft || 0);
          const sh = Number(cur.scrollHeight || 0);
          const ch = Number(cur.clientHeight || 0);
          const sw = Number(cur.scrollWidth || 0);
          const cw = Number(cur.clientWidth || 0);
          if (st > 0 || sl > 0 || (sh > ch && ch > 0) || (sw > cw && cw > 0)) {
            list.push(cur);
          }
        }
        let next = cur.parentElement || null;
        if (!next && typeof cur.getRootNode === 'function') {
          const rn = cur.getRootNode();
          if (rn && rn !== cur && rn.host) next = rn.host;
        }
        cur = next;
        hops += 1;
      }
      return list;
    }

    function captureUbScrollSnapshot() {
      const ancestors = [];
      for (const el of collectScrollAncestors()) {
        const scrollTop = Math.max(0, Number(el.scrollTop) || 0);
        const scrollLeft = Math.max(0, Number(el.scrollLeft) || 0);
        const sh = Number(el.scrollHeight || 0);
        const ch = Number(el.clientHeight || 0);
        const sw = Number(el.scrollWidth || 0);
        const cw = Number(el.clientWidth || 0);
        const prevMaxTop = sh > ch ? Math.max(0, sh - ch) : 0;
        const prevMaxLeft = sw > cw ? Math.max(0, sw - cw) : 0;
        if (scrollTop > 0 || scrollLeft > 0) {
          ancestors.push({
            el,
            scrollTop,
            scrollLeft,
            prevMaxTop,
            prevMaxLeft,
            atBottom: prevMaxTop > 0 && (prevMaxTop - scrollTop) <= 4
          });
        }
      }
      const innerMenus = [];
      if (root && typeof root.querySelectorAll === 'function') {
        root.querySelectorAll('.dd[data-dd]').forEach(ddEl => {
          const menuEl = ddEl.querySelector?.('.dd-menu');
          if (!menuEl) return;
          const st = Math.max(0, Number(menuEl.scrollTop) || 0);
          const sl = Math.max(0, Number(menuEl.scrollLeft) || 0);
          if (st > 0 || sl > 0) {
            innerMenus.push({ key: ddEl.dataset.dd, scrollTop: st, scrollLeft: sl });
          }
        });
      }
      return { ancestors, innerMenus };
    }

    function applyUbScrollEntry(el, entry, onlyIfResetToZero = false) {
      if (!el || !entry) return;
      const sh = Number(el.scrollHeight || 0);
      const ch = Number(el.clientHeight || 0);
      const curMaxTop = sh > ch ? Math.max(0, sh - ch) : -1;
      let targetTop = entry.scrollTop;
      if (curMaxTop > 0) {
        targetTop = (entry.atBottom && curMaxTop >= entry.prevMaxTop)
          ? curMaxTop
          : Math.min(entry.scrollTop, curMaxTop);
      }
      if (targetTop > 0) {
        const curTop = Number(el.scrollTop || 0);
        if (!onlyIfResetToZero || curTop === 0) {
          if (curTop !== targetTop) {
            try { el.scrollTop = targetTop; } catch { }
          }
        }
      }
      if (entry.scrollLeft > 0) {
        const sw = Number(el.scrollWidth || 0);
        const cw = Number(el.clientWidth || 0);
        const curMaxLeft = sw > cw ? Math.max(0, sw - cw) : -1;
        const targetLeft = curMaxLeft > 0 ? Math.min(entry.scrollLeft, curMaxLeft) : entry.scrollLeft;
        const curLeft = Number(el.scrollLeft || 0);
        if (!onlyIfResetToZero || curLeft === 0) {
          if (curLeft !== targetLeft) {
            try { el.scrollLeft = targetLeft; } catch { }
          }
        }
      }
    }

    function restoreUbScrollSnapshot(snap) {
      if (!snap || (!snap.ancestors.length && !snap.innerMenus.length)) return;
      for (const entry of snap.ancestors) {
        applyUbScrollEntry(entry.el, entry, false);
      }
      for (const item of snap.innerMenus) {
        const menuEl = root.querySelector?.(`.dd[data-dd="${item.key}"] .dd-menu`);
        if (menuEl) applyUbScrollEntry(menuEl, item, false);
      }
      rafCancel(scrollRestoreRaf);
      scrollRestoreRaf = rafSchedule(() => {
        scrollRestoreRaf = 0;
        if (disposed) return;
        for (const entry of snap.ancestors) {
          applyUbScrollEntry(entry.el, entry, true);
        }
        for (const item of snap.innerMenus) {
          const menuEl = root.querySelector?.(`.dd[data-dd="${item.key}"] .dd-menu`);
          if (menuEl) applyUbScrollEntry(menuEl, item, true);
        }
      });
    }
    const inFlightPrefs = new Set();
    let prefSeq = 0;
    let lastPrefToggleAtMs = 0;
    const current = () => limits.filter(w => w.valid && w.kind === s.period);
    const label = w => esc(w.label) + ' · ' + tr(w.kind);
    const preferences = () => deps.preferences?.() || {};
    const resolvePrefChecked = k => {
      const opt = prefOptimistic.get(k);
      if (opt && Date.now() < opt.untilMs) return Boolean(opt.value);
      if (opt) prefOptimistic.delete(k);
      return Boolean(preferences()['usageBilling_' + k]);
    };
    const syncErrorBanner = () => {
      const errEl = root.querySelector('.ub-err');
      if (!errEl) return;
      errEl.hidden = !s.error;
      errEl.textContent = s.error ? tr('error') : '';
    };
    const stats = a => `<span title="${esc(amount(a.tokens))} Token">${compactTokens(a.tokens)} Token</span> · ` + (a.missing && a.cost != null ? '≥ ' : '') + usd(a.cost);
    const groupLabel = g => tr(g === 'source' ? 'source' : g);
    const isUnstartedFull = w => !w.shared && w.fullUnstarted === true;
    function capHintFor(poolKey) {
      const cap = ledgerWeeklyCapacity(activeQuotaLedger, poolKey, activeScope);
      if (!cap || !(cap.approxTotalTokens > 0)) return null;
      const tokUnit = tAny('composer.daily.rowTokens', 'Token');
      const tokens = cap.approxTotalTokens;
      const compact = typeof omQuotaFormatTokenMillions === 'function'
        ? omQuotaFormatTokenMillions(tokens, locale())
        : tokens < 1 ? '<0.000001M' : (tokens / 1e6).toLocaleString(locale(), {
          useGrouping: false, maximumFractionDigits: tokens < 1e6 ? 6 : 2
        }) + 'M';
      const heading = tAny('quotaActivity.capacity', 'Tokens per full weekly quota (unofficial estimate)');
      const caveat = tAny('quotaActivity.capacityCaveat', 'Unofficial estimate.');
      return {
        approxTotalTokens: cap.approxTotalTokens,
        shortText: `≈ ${compact} ${tokUnit} / 100%`,
        trendText: `${heading}: ≈ ${compact} ${tokUnit}`,
        title: `${heading} · ≈ ${cap.approxTotalTokens.toLocaleString(locale())} ${tokUnit} · ${caveat}`
      };
    }
    function autoStartChip(w) {
      if (!isUnstartedFull(w) || !activeAutoStart || typeof activeAutoStart !== 'object') return '';
      const sumScope = typeof activeAutoStart.accountScopeKey === 'string' ? activeAutoStart.accountScopeKey.trim().toLowerCase() : '';
      if (!activeIsLive || !activeScope || (sumScope && sumScope !== activeScope)) return '';
      const winKey = w.kind === 'week' ? 'weekly' : '5h';
      const poolSummary = activeAutoStart.pools?.[w.key];
      const st = poolSummary?.windows?.[winKey] || poolSummary?.[winKey];
      if (!st || !st.enabled || !st.state || st.state === 'off') return '';
      const titlePrefix = tAny(w.kind === 'week' ? 'ns.qStart.title' : 'ns.qFive.title', 'Auto-start timer');
      let text = '', detail = '';
      if (st.state === 'armed') {
        text = tAny('quota.board.autoStartArmed', tAny('accounts.status.watching', 'Auto-start armed'));
        detail = tAny('quota.board.autoStartArmedTip', 'Armed for unstarted window');
      } else if (st.state === 'in_flight') {
        text = tAny('quota.board.autoStartChecking', 'Checking…');
        detail = tAny('quota.board.autoStartCheckingTip', text);
      } else if (st.state === 'cooldown') {
        const rem = Number.isFinite(st.untilMs) && st.untilMs > now ? countdown(st.untilMs - now) : '';
        text = tAny('ns.qProbe.inCooldown', 'Cooling down') + (rem ? ' · ' + rem : '');
        detail = Number.isFinite(st.untilMs) && st.untilMs > now
          ? tAny('ns.qProbe.cooldown', 'Cooldown until') + ' ' + stamp(st.untilMs, now)
          : tAny('ns.qProbe.inCooldown', 'Cooling down');
      } else if (st.state === 'paused') {
        text = tAny('quota.board.autoStartPaused', 'Paused');
        detail = tAny('quota.board.autoStartPausedTip', text);
      } else {
        return '';
      }
      const chipTitle = detail && detail !== titlePrefix ? `${titlePrefix} · ${detail}` : titlePrefix;
      return `<span class="ub-as-chip" data-ub-autostart-state="${esc(st.state)}" data-ub-autostart-pool="${esc(w.pool)}" title="${esc(chipTitle)}"><i aria-hidden="true"></i>${esc(text)}</span>`;
    }

    function flushQuotaUpdate() {
      if (!repaintPending || disposed || !host.isConnected || s.loading || s.open || s.hovering) return;
      if (inFlightPrefs.size > 0 || (Date.now() - lastPrefToggleAtMs) < 350) return;
      if (!isBillingHostVisible()) return;
      render();
    }
    function refreshQuotaStatus() {
      repaintPending = true;
      flushQuotaUpdate();
    }
    function setHovering(hovering) {
      s.hovering = hovering;
      if (!hovering && repaintPending) queueMicrotask(flushQuotaUpdate);
    }
    function requestQuotaLedgerFor(scope) {
      if (typeof deps.getQuotaLedger !== 'function' || !scope || disposed) return;
      const rev = [quotaLedgerRev, deps.getQuotaLedgerRevision?.(), synced].join('/');
      const hit = quotaLedgerCache.get(scope);
      if (hit?.rev === rev && (!hit.retryAt || now < hit.retryAt)) return;
      const entry = { rev, data: hit?.data || null };
      quotaLedgerCache.set(scope, entry);
      Promise.resolve().then(() => {
        if (!disposed && quotaLedgerCache.get(scope) === entry) return deps.getQuotaLedger(scope);
      }).catch(() => null).then(res => {
        if (disposed || quotaLedgerCache.get(scope) !== entry) return;
        if (!quotaLedgerMatchesScope(res, scope)) {
          entry.retryAt = (deps.now?.() || Date.now()) + 30000;
          return;
        }
        entry.data = res;
        if (activeScope === scope) refreshQuotaStatus();
      });
    }
    function limit(w) {
      if (w.shared) {
        const recent = summarize(rows.filter(r => r.ts <= now && r.ts >= now - 7 * day && r.pool === w.key));
        return `<div class="limit row"><span>${esc(w.label)} · ${tr('pool')} · 7D</span>${stats(recent.requests ? recent :
          { tokens: w.estimate?.cycleTokensUsed || 0, cost: w.estimate?.cycleCostUsd })}</div>`;
      }
      const value = s.used ? 100 - w.remaining : w.remaining;
      const reset = w.valid ? fill(tr('resetsIn'), { time: countdown(w.end - now) }) + ' (' + stamp(w.end, now) + ')' : '—';
      const capHint = w.kind === 'week' ? capHintFor(w.key) : null;
      const chipHtml = autoStartChip(w);
      const metaHtml = (capHint || chipHtml)
        ? `<span class="limit-meta">${chipHtml}${capHint ? `<span class="ub-cap-hint" data-ub-weekly-cap="${esc(w.key)}" title="${esc(capHint.title)}">${esc(capHint.shortText)}</span>` : ''}</span>`
        : '';
      return `<div class="limit" data-limit-pool="${esc(w.pool)}"><div class="row"><span>${label(w)}</span>${metaHtml}</div>
        <div class="row"><small>${reset} · ${tr('last')} ${w.valid ? stamp(w.start, now) : '—'}</small>
        ${button('used', tr(s.used ? 'used' : 'remaining') + ' ' + value + '%', `class="bare" title="${tr(s.used ? 'remaining' : 'used')} ${100 - value}%"`)}</div>
        ${meter(value, w.remaining <= 15)}</div>`;
    }

    function rateFor(w) {
      return resolveWindowRate({
        rows, now, intervals, active, accounts, price, raw: rawData, scope: activeScope || s.account, planFor: deps.planFor,
        quotaLedger: activeQuotaLedger
      }, w).rate;
    }

    function collectRealWindowTimeline(w, minTs) {
      const windowKey = w.kind === 'week' ? 'weekly' : '5h';
      const span = spans[w.kind];
      const scopeSet = new Set([s.account, active?.accountScopeKey, active?.email, active?.accountId]
        .filter(Boolean).map(v => String(v).trim().toLowerCase()));
      const rawPoints = [];
      const rawResets = [];
      const pushPoint = (ts, pct, resetAtMs, priority) => {
        if (!Number.isFinite(ts) || ts < minTs || ts > now) return;
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) return;
        const cleanReset = Number.isFinite(resetAtMs) && resetAtMs > 0 ? resetAtMs : null;
        rawPoints.push({ ts, pct: Math.max(0, Math.min(100, pct)), resetAtMs: cleanReset, priority });
      };
      const pushReset = (ts) => {
        if (Number.isFinite(ts) && ts >= minTs && ts <= now) rawResets.push(ts);
      };

      let hasAuthoritativeTimeline = false;
      if (quotaLedgerMatchesScope(activeQuotaLedger, activeScope)) {
        const tl = activeQuotaLedger.rawTimelineByWindow?.[windowKey]?.[w.key];
        if (tl && typeof tl === 'object') {
          if (Array.isArray(tl.snapshots) && tl.snapshots.length) {
            hasAuthoritativeTimeline = true;
            for (const sp of tl.snapshots) {
              if (!sp || typeof sp !== 'object') continue;
              const pctVal = Number.isFinite(sp.pct)
                ? sp.pct
                : (Number.isFinite(sp.remainingPct) ? sp.remainingPct : NaN);
              pushPoint(sp.ts ?? sp.sampledAtMs, pctVal, sp.resetAtMs, 1);
            }
          }
          if (Array.isArray(tl.verifiedResets)) {
            for (const vr of tl.verifiedResets) {
              if (vr && Number.isFinite(vr.resetAtMs)) pushReset(vr.resetAtMs);
            }
          }
        }
        if (!hasAuthoritativeTimeline && (w.kind === 'week' || activeQuotaLedger.windowKey === windowKey)) {
          const poolLedger = activeQuotaLedger.byPool?.[w.key];
          const ledgerSamples = collectLedgerBalanceSamples(poolLedger, minTs, now);
          for (const ls of ledgerSamples) pushPoint(ls.ts, ls.pct, null, 2);
        }
      }

      for (const iv of intervals || []) {
        const ivScopes = [iv?.accountScopeKey, iv?.email, iv?.accountId].filter(Boolean).map(v => String(v).trim().toLowerCase());
        if (!ivScopes.some(sc => scopeSet.has(sc)) || iv.poolKey !== w.key) continue;
        const d = iv.bucketDeltas?.[windowKey]
          || (w.kind === 'week' ? (iv.bucketDeltas?.['7d'] || iv.bucketDeltas?.['7D']) : (iv.bucketDeltas?.['5hour'] || iv.bucketDeltas?.['5H']));
        if (!d || iv.endAtMs < minTs) continue;
        const ivResetMs = Number(d.resetAtMs) || Date.parse(d.resetTimeIso || d.resetTime) || null;
        if (Number.isFinite(d.startRemainingPct)) {
          pushPoint(iv.startAtMs, d.startRemainingPct, d.resetDetected ? null : ivResetMs, 3);
        }
        if (Number.isFinite(d.endRemainingPct)) {
          pushPoint(iv.endAtMs, d.endRemainingPct, ivResetMs, 3);
        }
        if (d.resetDetected) {
          const derived = Number.isFinite(ivResetMs) ? ivResetMs - span : NaN;
          if (Number.isFinite(derived) && derived >= iv.startAtMs && derived <= iv.endAtMs) pushReset(derived);
          else if (Number.isFinite(iv.endAtMs)) pushReset(iv.endAtMs);
        }
      }

      if (w.valid && Number.isFinite(w.remaining)) {
        const liveTs = Math.min(now, Number.isFinite(synced) && synced > 0 ? synced : now);
        pushPoint(liveTs, w.remaining, Number.isFinite(w.end) ? w.end : null, 1);
      }

      rawPoints.sort((a, b) => a.ts - b.ts || a.priority - b.priority);
      const samples = [];
      for (const p of rawPoints) {
        const prev = samples[samples.length - 1];
        if (prev && Math.abs(p.ts - prev.ts) < 1000) {
          if (p.priority < prev.priority || (p.priority === prev.priority && p.resetAtMs && !prev.resetAtMs)) {
            samples[samples.length - 1] = p;
          }
          continue;
        }
        samples.push(p);
      }

      const firstObservedTs = samples.length ? samples[0].ts : null;
      const lastObservedTs = samples.length ? samples[samples.length - 1].ts : null;

      for (const ev of book?.events || []) {
        if (!ev || ev.estimated === true || ev.pool !== w.pool) continue;
        pushReset(ev.resetAtMs);
      }

      for (let i = 1; i < samples.length; i++) {
        const prev = samples[i - 1];
        const cur = samples[i];
        const prevReset = prev.resetAtMs;
        const curReset = cur.resetAtMs;
        const advanced = Boolean(prevReset && curReset && curReset > prevReset + 60000);
        const expiredJump = Boolean(prevReset && prevReset <= cur.ts && (!curReset || Math.abs(curReset - prevReset) > 60000 || cur.pct > prev.pct + 5));
        if (advanced || expiredJump) {
          let at = cur.ts;
          if (prevReset && prevReset >= prev.ts && prevReset <= cur.ts) at = prevReset;
          else if (curReset && (curReset - span) >= prev.ts && (curReset - span) <= cur.ts) at = curReset - span;
          else if (prevReset && prevReset <= cur.ts) at = prevReset;
          pushReset(at);
        }
      }

      rawResets.sort((a, b) => a - b);
      const verifiedResetTimes = [];
      for (const t of rawResets) {
        if (firstObservedTs == null || t <= firstObservedTs || t > now) continue;
        const last = verifiedResetTimes[verifiedResetTimes.length - 1];
        if (last != null && Math.abs(t - last) < 60000) continue;
        verifiedResetTimes.push(t);
      }

      return { samples, verifiedResetTimes, firstObservedTs, lastObservedTs };
    }

    function balanceModel(w) {
      const range = w.kind === 'five' ? day : 30 * day;
      const end = now, start = now - range, N = 64, binW = range / N;
      const span = spans[w.kind];
      const { samples, verifiedResetTimes, firstObservedTs, lastObservedTs } = collectRealWindowTimeline(w, start - span);
      const asOf = Math.min(now, Math.max(lastObservedTs || 0, synced || 0) || now);
      const effectiveAsOf = Math.max(start + binW, Math.min(now, asOf));

      const hasResetBetween = (fromTs, toTs) => verifiedResetTimes.some(r => r > fromTs && r <= toTs);

      const bins = Array.from({ length: N }, (_, i) => {
        const bs = start + i * binW, be = Math.min(now, bs + binW);
        if (firstObservedTs == null || bs >= effectiveAsOf || be < firstObservedTs) {
          return { start: bs, end: be, pct: null, directSample: false };
        }
        let direct = null;
        let prevSample = null;
        let nextSample = null;
        for (const p of samples) {
          if (p.ts < bs) {
            prevSample = p;
          } else if (p.ts <= be) {
            direct = p;
          } else {
            nextSample = p;
            break;
          }
        }
        if (direct != null) {
          return { start: bs, end: be, pct: direct.pct, directSample: true, sampleTs: direct.ts };
        }
        if (prevSample != null && bs >= firstObservedTs) {
          const cycleLimit = prevSample.resetAtMs || (prevSample.ts + span);
          const crossesReset = hasResetBetween(prevSample.ts, be);
          const exceedsReset = prevSample.resetAtMs ? be > prevSample.resetAtMs : be > cycleLimit;
          if (!crossesReset && !exceedsReset && be <= cycleLimit) {
            const supportedByNext = Boolean(
              nextSample
              && !hasResetBetween(prevSample.ts, nextSample.ts)
              && nextSample.ts <= cycleLimit
              && (!prevSample.resetAtMs || !nextSample.resetAtMs || Math.abs(nextSample.resetAtMs - prevSample.resetAtMs) <= 60000)
            );
            const inActiveCurrentCycle = Boolean(
              w.valid
              && Number.isFinite(w.start)
              && bs >= w.start
              && prevSample.ts >= w.start - 60000
              && (!prevSample.resetAtMs || !Number.isFinite(w.end) || Math.abs(prevSample.resetAtMs - w.end) <= 60000)
            );
            if (supportedByNext || inActiveCurrentCycle) {
              return { start: bs, end: be, pct: prevSample.pct, directSample: false, sampleTs: prevSample.ts };
            }
          }
        }
        return { start: bs, end: be, pct: null, directSample: false };
      });

      const resets = verifiedResetTimes.filter(t => t > start && t <= now);
      return {
        bins,
        resets,
        start,
        end,
        binW,
        hatchFrom: Math.min(effectiveAsOf, now - binW),
        asOf,
        firstObservedTs,
        lastObservedTs,
        observedSampleCount: samples.length
      };
    }

    const isBalanceCrossYear = m => differsYear(m.start, m.end)
      || differsYear(m.asOf, now)
      || (m.firstObservedTs != null && differsYear(m.firstObservedTs, now));

    function balanceCaption(m) {
      const showYear = isBalanceCrossYear(m);
      const through = fill(tr('historyThrough'), { time: monthDayTime(m.asOf, showYear) });
      if (m.firstObservedTs != null && m.firstObservedTs > m.start + m.binW) {
        return `${through} · ${monthDay(m.firstObservedTs, showYear)} – ${monthDay(m.asOf, showYear)}`;
      }
      return through;
    }

    function realCyclesOf(w, from) {
      const span = spans[w.kind];
      const list = [];
      if (w.valid && Number.isFinite(w.start) && Number.isFinite(w.end)) {
        list.push({
          start: w.start,
          end: Math.min(w.end, now),
          fullEnd: w.end,
          current: true,
          endPct: w.remaining
        });
      }
      const { samples, verifiedResetTimes } = collectRealWindowTimeline(w, Math.max(0, from - span));
      const seenEnds = new Set(list.map(c => Math.round(c.fullEnd / 60000)));
      const addCycle = (cyStart, cyFullEnd, endPct) => {
        if (!Number.isFinite(cyStart) || !Number.isFinite(cyFullEnd) || cyFullEnd <= from) return;
        const bucketEnd = Math.round(cyFullEnd / 60000);
        if (seenEnds.has(bucketEnd)) return;
        seenEnds.add(bucketEnd);
        list.push({
          start: cyStart,
          end: Math.min(cyFullEnd, now),
          fullEnd: cyFullEnd,
          current: false,
          endPct: Number.isFinite(endPct) ? endPct : null
        });
      };
      const historicalSamples = samples.filter(p => !w.valid || p.ts < w.start - 60000);
      if (historicalSamples.length) {
        let group = [historicalSamples[0]];
        const flushGroup = (grp) => {
          if (!grp.length) return;
          const last = grp[grp.length - 1];
          const first = grp[0];
          const fullEnd = last.resetAtMs
            || verifiedResetTimes.find(r => r >= last.ts && r <= last.ts + span)
            || (first.ts + span);
          const cyStart = fullEnd - span;
          const resetEv = book?.events?.find(e => !e.estimated && e.pool === w.pool && Math.abs(e.resetAtMs - fullEnd) < 60000);
          const endPct = Number.isFinite(resetEv?.prevRemainingPct) ? resetEv.prevRemainingPct : last.pct;
          addCycle(cyStart, fullEnd, endPct);
        };
        for (let i = 1; i < historicalSamples.length; i++) {
          const prev = historicalSamples[i - 1];
          const cur = historicalSamples[i];
          const splitByReset = verifiedResetTimes.some(r => r > prev.ts && r <= cur.ts)
            || (prev.resetAtMs && cur.resetAtMs && Math.abs(cur.resetAtMs - prev.resetAtMs) > 60000);
          if (splitByReset) {
            flushGroup(group);
            group = [cur];
          } else {
            group.push(cur);
          }
        }
        flushGroup(group);
      }
      for (const ev of book?.events || []) {
        if (!ev || ev.estimated === true || ev.pool !== w.pool) continue;
        if (!Number.isFinite(ev.resetAtMs) || ev.resetAtMs <= from) continue;
        addCycle(ev.resetAtMs - span, ev.resetAtMs, ev.prevRemainingPct);
      }
      return list.sort((a, b) => b.start - a.start);
    }

    function trend() {
      const pools = current();
      if (!pools.length) return empty();
      const w = pools.find(w => w.pool === s.trend) || pools[0];
      s.trend = w.pool;
      const m = balanceModel(w);
      const capHint = w.kind === 'week' ? capHintFor(w.key) : null;
      const obsAttrs = m.firstObservedTs != null
        ? ` data-observed-from="${m.firstObservedTs}" data-observed-to="${m.asOf}"`
        : '';
      const showYear = isBalanceCrossYear(m);
      return { w, m, html: `<div class="card bh"><div class="bh-read"><div class="big bh-v">${w.remaining}%</div>
        <div class="bh-sub-row"><small class="bh-c"${obsAttrs}>${esc(balanceCaption(m))}</small>${
          capHint ? `<small class="ub-trend-cap" data-ub-trend-cap="${esc(w.key)}" title="${esc(capHint.title)}">${esc(capHint.trendText)}</small>` : ''
        }</div></div>
        <div class="bh-plot"><canvas class="bh-canvas" tabindex="0" aria-label="${tr('trend')}"></canvas></div>
        <div class="row axis bh-axis"><small>${esc(monthDay(m.start, showYear))}</small><small>${esc(monthDay((m.start + m.end) / 2, showYear))}</small><small>${tr('now')}</small></div></div>` };
    }
    function historyListHtml() {
      const past = s.schedule === 'past';
      const list = past ? book.events : limits.filter(w => w.valid).sort((a, b) => a.end - b.end);
      const hasCrossYear = list.some(e => differsYear(past ? e.resetAtMs : e.end, now));
      return (list.slice(0, s.allHistory ? undefined : 4).map(e => {
        const at = past ? e.resetAtMs : e.end;
        const w = limits.find(w => w.pool === e.pool);
        const weekday = new Date(at).toLocaleDateString(locale(), { weekday: 'short' });
        return `<div class="row rule hist-row"><span>${w ? label(w) : esc(e.pool)}</span><small>${e.estimated ? tr('estimate') + ' · ' : ''}${date(at, hasCrossYear || differsYear(at, now))} ${weekday} ${clock(at)}</small></div>`;
      }).join('') || empty()) + more('allHistory', list.length, 4);
    }
    function history() {
      return `<section><div class="row"><h2>${tr('history')}</h2>${seg('schedule', ['upcoming', 'past'], k => tr(k))}</div>` +
        `<div data-ub-list="allHistory">${historyListHtml()}</div>` +
        `<div class="rule">${['low', 'full'].map(k => {
          const checked = resolvePrefChecked(k);
          return `<label class="row"><span class="grow">${tr(k)}</span>
          <input type="checkbox" role="switch" data-pref="${k}" aria-checked="${checked}" ${checked ? 'checked' : ''}></label>`;
        }).join('')}</div></section>`;
    }
    function overview(recent) {
      const p = price || {};
      const annual = /year|annual|yr|\u5e74/i.test(p.billingCycle);
      const rawPaid = sanitizeFee(p.actualPricePaid);
      const rawOfficial = sanitizeFee(p.officialPriceMonthly);
      const paid = rawPaid != null ? rawPaid : rawOfficial;
      const rawCurrency = rawPaid == null ? 'USD' : (p.currency || p.subscriptionCurrency || 'USD');
      const currency = /^[a-z]{3}$/i.test(String(rawCurrency || '')) ? String(rawCurrency).toUpperCase() : 'USD';
      const monthlyPaid = paid == null ? null : paid / (annual && rawPaid != null ? 12 : 1);
      let fee = '—';
      if (monthlyPaid != null && Number.isFinite(monthlyPaid)) {
        try {
          fee = new Intl.NumberFormat(locale(), { style: 'currency', currency }).format(monthlyPaid);
        } catch {
          fee = '$' + monthlyPaid.toFixed(2);
        }
      }
      const rawPaidUsd = sanitizeFee(p.actualPricePaidUSD);
      const dollars = rawPaid == null
        ? rawOfficial
        : (rawPaidUsd != null ? rawPaidUsd : (currency === 'USD' ? rawPaid : null)) != null
          ? (rawPaidUsd != null ? rawPaidUsd : rawPaid) / (annual ? 12 : 1)
          : null;
      const sum = summarize(recent);
      const safeRatio = (dollars != null && Number.isFinite(dollars) && dollars > 0 && sum.cost != null && Number.isFinite(sum.cost) && !sum.missing)
        ? Math.min(9999, sum.cost / dollars)
        : null;
      const title = p.tierName || p.planName || active.tierName || active.tierCode || '—';
      const pools = current();
      const t = trend();
      const charts = [];
      if (t.m) charts.push(() => mountBalance(t.w, t.m));
      const syncStampText = `${tr('sync')} · ${synced ? stamp(synced, now) : '—'}`;
      const planHeadHtml = `${esc(title)}${p.multiplier && !/\d+x/i.test(title) ? ' (' + esc(p.multiplier) + '×)' : ''}<p>${tr('month')} ${esc(fee)}</p>`;
      const planValueHtml = `${tr('value')} · Est. ${sum.missing && sum.cost != null ? '≥ ' : ''}${usd(sum.cost)}${safeRatio != null && Number.isFinite(safeRatio) ? ' · ' + tr('ratio') + ' ' + safeRatio.toFixed(2) + '×' : ''}`;
      const limitsHtml = limits.map(limit).join('') || empty();
      return {
        charts,
        overviewPatch: {
          syncStampText,
          planHeadHtml,
          planValueHtml,
          limitsHtml,
          trendObj: typeof t === 'object' ? t : null,
          historyHtml: historyListHtml()
        },
        html: `<div class="row notice">${gauge}<div class="grow"><div>${tr('shared')}</div><p>${tr('detail')}</p></div>
          <div class="sync"><small data-ub-slot="sync-stamp">${syncStampText}</small>
          ${button('refresh', refreshIcon, `class="pill refresh ub-refresh-btn" data-ub-action="refresh" data-ag-refresh-spin="true" title="${tr('refresh')}" aria-label="${tr('refresh')}"${s.loading ? ' aria-busy="true"' : ''}`)}</div></div>
        <section><h2>${tr('plan')}</h2><div class="row rule"><div data-ub-slot="plan-head">${planHeadHtml}</div>${button('plan', tr('view'), 'class="pill"')}</div>
          <p data-ub-slot="plan-value">${planValueHtml}</p></section>
        <section><h2>${tr('limits')}</h2><div class="card limits" data-ub-slot="limits-card">${limitsHtml}</div></section>
        <section><div class="row"><div><h2>${tr('trend')}</h2><p>${tr('trendSub')}</p></div><div class="set">
          ${pools.length > 1 ? dd('trend', pools.map(p => p.pool), k => pools.find(p => p.pool === k)?.label || k, tr('poolPick')) : ''}
          ${seg('period', ['five', 'week'], k => tr(k + 'Short'))}</div></div>${typeof t === 'string' ? t : t.html}</section>${history()}`
      };
    }
    function mountBalance(w, m) {
      const c = root.querySelector('.bh-canvas');
      if (!c) return null;
      const v = root.querySelector('.bh-v'), cap = root.querySelector('.bh-c');
      const showYear = isBalanceCrossYear(m);
      const idle = () => { v.textContent = w.remaining + '%'; cap.textContent = balanceCaption(m); };
      return drawBalance(c, m, {
        hover: (i, bin) => {
          setHovering(i >= 0);
          if (i < 0 || !bin || bin.pct == null) return idle();
          const sampleTs = bin.sampleTs || bin.end;
          v.textContent = bin.pct.toFixed(1) + '%';
          cap.textContent = monthDayTime(sampleTs, showYear || differsYear(sampleTs, now));
        }
      });
    }

    function usageHistory() {
      seriesData = series(rows, s, now);
      const { keys, totals, days, start, end } = seriesData;
      const sum = [...totals.values()].reduce((a, b) => a + b, 0);
      const nav = (action, path, disabled = false) => button(action, icon(path, 18),
        `class="icon-btn" aria-label="${tr(action)}" title="${tr(action)}" ${disabled ? 'disabled' : ''}`);
      const range = date(start, true) + ' – ' + date(end - 1, true);
      const showYear = differsYear(start, end - 1) || differsYear(start, now) || differsYear(end - 1, now);
      const exportDisabled = sum <= 0;
      const exportDd = `<div class="dd" data-dd="usageExport"><button type="button" class="dd-trigger" data-dd-toggle="usageExport" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(tAny('usageBilling.exportMenu', 'Export'))}" title="${esc(exportDisabled ? tAny('usageBilling.exportEmpty', 'No usage data in the active range') : tAny('usageBilling.exportMenu', 'Export'))}"${exportDisabled ? ' disabled' : ''}><span class="dd-text">${esc(tAny('usageBilling.exportMenu', 'Export'))}</span>${chev}</button>
        <div class="dd-menu" role="menu" aria-label="${esc(tAny('usageBilling.exportMenu', 'Export'))}"><button type="button" role="menuitem" class="dd-opt" tabindex="-1" data-action="exportUsage:csv"><span>${esc(tAny('usageBilling.exportCsv', 'Export CSV'))}</span></button><button type="button" role="menuitem" class="dd-opt" tabindex="-1" data-action="exportUsage:json"><span>${esc(tAny('usageBilling.exportJson', 'Export JSON'))}</span></button></div></div>`;
      return `<section class="mod"><h2>${tr('usage')}</h2><p>${tr('usageSub')}</p>
        <div class="row toolbar">${spanSeg('span')}<div class="set">
        ${dd('metric', ['tokens', 'cost', 'requests'], k => tr(k), tr('metric'))}
        ${dd('group', ['feature', 'model', 'source', 'trigger', 'effort'], groupLabel, tr('groupBy'))}
        ${exportDd}</div></div>
        <div class="ub-export-toast" data-ub-export-toast role="status" aria-live="polite" hidden></div>
        <div class="row datebar"><span id="ub-usage-date-label" class="date-label" data-range="${esc(range)}" aria-live="off">${esc(range)}</span>
        <div class="set">${nav('prev', 'm15 6-6 6 6 6')}${nav('forward', 'm9 6 6 6-6 6', !s.page)}</div></div>
        <div class="plot-wrap"><div class="ub-usage-plot"><canvas class="st-canvas" tabindex="0" aria-label="${tr('usage')}"></canvas>
        <div class="row axis">${[0, Math.floor(days.length / 2), days.length - 1].map(i => `<small>${esc(monthDay(days[i].ts, showYear))}</small>`).join('')}</div></div></div>
        ${sum ? '' : empty()}<div class="legend">${keys.map((k, i) => button('legend:' + i,
          `<i style="background:${colors[i % colors.length]}"></i><div><span class="name">${esc(keyLabel(k, s.group))}</span><span class="lg-pct" data-i="${i}">${share(totals.get(k), sum)}</span></div>`,
          `class="lg${s.focusKey === k ? ' is-focus' : ''}" title="${tr('legend')}" aria-pressed="${!s.hidden.has(k)}"`)).join('')}</div></section>`;
    }
    function mountUsage() {
      const c = root.querySelector('.st-canvas');
      if (!c) return null;
      const { keys, totals, days, start, end } = seriesData;
      const sum = [...totals.values()].reduce((a, b) => a + b, 0);
      const showYear = differsYear(start, end - 1) || differsYear(start, now) || differsYear(end - 1, now);
      const labelEl = root.querySelector('#ub-usage-date-label');
      const pctEls = [...root.querySelectorAll('.lg-pct')].map(el => ({ el, j: Number(el.dataset.i) }));
      let hoverTextRaf = 0;
      let pendingHover = null;
      let lastAppliedHover = -2;
      const applyHoverText = (i, viaKeyboard) => {
        if (!c.isConnected) return;
        if (labelEl) {
          const liveMode = viaKeyboard && i >= 0 ? 'polite' : 'off';
          if (labelEl.getAttribute('aria-live') !== liveMode) labelEl.setAttribute('aria-live', liveMode);
          const nextText = i < 0 ? labelEl.dataset.range : monthDay(days[i].ts, showYear || differsYear(days[i].ts, now));
          if (labelEl.textContent !== nextText) labelEl.textContent = nextText;
        }
        if (lastAppliedHover === i) return;
        lastAppliedHover = i;
        const vals = i < 0 ? null : keys.map(k => days[i].values.get(k) || 0);
        const daySum = vals?.reduce((a, b) => a + b, 0);
        for (const item of pctEls) {
          const nextPct = i < 0 ? share(totals.get(keys[item.j]), sum) : share(vals[item.j], daySum);
          if (item.el.textContent !== nextPct) item.el.textContent = nextPct;
        }
      };
      const paint = drawStacked(c, seriesData, s, {
        hover: (i, meta = {}) => {
          setHovering(i >= 0);
          const viaKeyboard = Boolean(meta.viaKeyboard);
          if (meta.immediate) {
            rafCancel(hoverTextRaf);
            hoverTextRaf = 0;
            pendingHover = null;
            applyHoverText(i, viaKeyboard);
            return;
          }
          pendingHover = { i, viaKeyboard };
          if (hoverTextRaf) return;
          hoverTextRaf = rafSchedule(() => {
            hoverTextRaf = 0;
            const job = pendingHover;
            pendingHover = null;
            if (job) applyHoverText(job.i, job.viaKeyboard);
          });
        }
      });
      const origCancel = paint.cancel;
      paint.cancel = () => {
        rafCancel(hoverTextRaf);
        hoverTextRaf = 0;
        pendingHover = null;
        origCancel?.();
      };
      root.querySelectorAll('.lg').forEach(btn => {
        const k = keys[Number(btn.dataset.action.split(':')[1])];
        btn.onpointerenter = () => { s.focusKey = k; btn.classList.add('is-focus'); paint.schedule(); };
        btn.onpointerleave = () => { if (s.focusKey === k) s.focusKey = null; btn.classList.remove('is-focus'); paint.schedule(); };
        btn.onfocus = () => { s.focusKey = k; btn.classList.add('is-focus'); paint(false); };
        btn.onblur = () => { if (s.focusKey === k) s.focusKey = null; btn.classList.remove('is-focus'); paint(false); };
      });
      return paint;
    }

    function rankingListHtml(recent) {
      const sessions = new Map();
      for (const row of recent) {
        if (!row.id) continue;
        if (!sessions.has(row.id)) sessions.set(row.id, []);
        sessions.get(row.id).push(row);
      }
      const rates = {};
      for (const w of limits) if (w.valid && !w.shared) (rates[w.kind] ||= {})[w.key] = rateFor(w);
      const pctOf = (calls, kind) => {
        let v = 0, known = false;
        for (const r of calls) {
          const rate = rates[kind]?.[r.pool];
          if (rate != null) { v += r.tokens * rate; known = true; }
        }
        return known ? v : null;
      };
      const list = [...sessions.entries()].map(([id, calls]) => ({ ...summarize(calls), id, calls, title: calls.find(c => c.title)?.title }))
        .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.tokens - a.tokens || b.ts - a.ts);
      const shares = (calls, keyOf, labelOf) => {
        const map = new Map();
        let total = 0;
        for (const r of calls) { const k = keyOf(r); map.set(k, (map.get(k) || 0) + r.tokens); total += r.tokens; }
        return [...map].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(labelOf(k))}<b>${Math.round(v * 100 / (total || 1))}%</b></span>`).join('');
      };
      const speed = calls => {
        const tps = calls.map(r => r.tps).filter(Boolean);
        if (!tps.length) return esc(tr('stdSpeed'));
        const avg = tps.reduce((a, b) => a + b, 0) / tps.length;
        return esc((avg >= 120 ? tr('fast') : tr('stdSpeed')) + ' · ' + Math.round(avg) + ' tok/s');
      };
      const visible = list.slice(0, s.moreChats ? undefined : 4);
      return `${visible.map(a => {
        const open = s.expandedChat === a.id;
        return `<div class="chat" data-chat="${esc(a.id)}"><button type="button" class="chat-row chat-grid" data-action="chat:${esc(a.id)}" aria-expanded="${open}">
          <span class="chat-name">${chevRight}<span>${esc(a.title || tr('untitled'))}</span></span>
          <span class="num">${pctText(pctOf(a.calls, 'five'))}</span><span class="num">${pctText(pctOf(a.calls, 'week'))}</span>
          <span class="num"${a.cost == null ? ` title="${esc(amount(a.tokens))} Token"` : ''}>${a.cost != null ? (a.missing ? '≥ ' : '') + usd(a.cost) : compactTokens(a.tokens) + ' Token'}</span></button>
          <div class="chat-detail" ${open ? '' : 'hidden'}><dl class="kv">
            <dt>${tr('models')}</dt><dd>${shares(a.calls, r => family(r.model), k => k)}</dd>
            <dt>${tr('reasoning')}</dt><dd>${shares(a.calls, r => r.effort, k => tr(k))}</dd>
            <dt>${tr('speed')}</dt><dd><span>${speed(a.calls)}</span></dd></dl>
            ${button('openChat:' + a.id, esc(tr('openChat')) + ' ' + external, 'class="pill open-chat"')}</div></div>`;
      }).join('') || empty()}${more('moreChats', list.length, 4)}`;
    }

    function ranking(recent) {
      return `<section class="mod"><h2>${tr('ranking')}</h2><p>${tr('rankSub')}</p>
        <div class="chat-grid chat-head"><span>${tr('chat')}</span><span>${tr('ofFive')}</span><span>${tr('ofWeek')}</span><span>${tr('spent')}</span></div>
        <div data-ub-list="moreChats">${rankingListHtml(recent)}</div></section>`;
    }

    function limitHistoryColListHtml(kind) {
      const list = [];
      for (const w of limits) {
        if (!w.valid || w.shared || w.kind !== kind) continue;
        const rate = rateFor(w);
        const poolRows = rowsByPool.get(w.key) || [];
        for (const cy of realCyclesOf(w, now - 30 * day)) {
          const calls = [];
          let tokens = 0;
          for (let ri = 0; ri < poolRows.length; ri++) {
            const r = poolRows[ri];
            if (r.ts >= cy.start && r.ts < cy.end) {
              calls.push(r);
              tokens += r.tokens;
            }
          }
          if (!cy.current && !tokens && cy.endPct == null) continue;
          const used = cy.endPct != null ? 100 - cy.endPct : rate != null ? Math.min(100, rate * tokens) : null;
          list.push({ key: kind + '|' + w.pool + '|' + cy.start, w, cy, calls, tokens, used, estimated: cy.endPct == null });
        }
      }
      list.sort((a, b) => b.cy.start - a.cy.start);
      const multi = new Set(limits.filter(w => w.valid && !w.shared).map(w => w.key)).size > 1;
      const breakdown = item => {
        const map = new Map();
        for (const r of item.calls) { const k = groupKey(r, s.limitGroup); map.set(k, (map.get(k) || 0) + r.tokens); }
        if (!item.tokens || item.used == null) return `<p>${tr('noBreakdown')}</p>`;
        return [...map].sort((a, b) => b[1] - a[1]).map(([k, v]) =>
          `<div class="cy-item"><span>${esc(keyLabel(k, s.limitGroup))}</span><span>${pctText(item.used * v / item.tokens)}</span></div>`).join('');
      };
      const hasCrossYear = list.some(({ cy }) => differsYear(cy.start, now) || differsYear(cy.fullEnd, now) || differsYear(cy.start, cy.fullEnd));
      const moreKey = kind === 'five' ? 'moreFive' : 'moreWeek';
      return `${list.slice(0, s[moreKey] ? undefined : 4).map((item, i) => {
        const open = (i === 0) !== s.cycleToggled.has(item.key);
        const { cy } = item;
        const showYear = hasCrossYear || differsYear(cy.start, now) || differsYear(cy.fullEnd, now) || differsYear(cy.start, cy.fullEnd);
        return `<div class="cy"><button type="button" class="cy-row" data-action="cycle:${esc(item.key)}" aria-expanded="${open}">${chevRight}
          <span><span>${date(cy.start, showYear)} ${clock(cy.start)} – ${date(cy.fullEnd, showYear)} ${clock(cy.fullEnd)}</span>
          <small>${cy.current ? tr('current') : ''}${multi ? (cy.current ? ' · ' : '') + esc(item.w.label) : ''}</small></span>
          <span>${item.used == null ? '—' : (item.estimated && !cy.current ? '≈ ' : '') + pctText(item.used)}</span></button>
          <div class="cy-detail" ${open ? '' : 'hidden'}>${breakdown(item)}</div></div>`;
      }).join('') || empty()}${more(moreKey, list.length, 4)}`;
    }

    function limitHistory() {
      const col = kind => {
        const moreKey = kind === 'five' ? 'moreFive' : 'moreWeek';
        return `<div class="lh-col" data-col="${kind}"><h3 style="margin:0;font-size:14px;font-weight:500">${tr(kind)}</h3>
          <div class="lh-head"><span>${tr('period')}</span><span>${tr('pctUsed')}</span></div>
          <div data-ub-list="${moreKey}">${limitHistoryColListHtml(kind)}</div></div>`;
      };
      return `<section class="mod"><div class="row"><div class="set" style="gap:6px"><h2>${tr('limitHistory')}</h2>
        <button type="button" class="info" title="${esc(tr('limitHint'))}" aria-label="${esc(tr('info'))}: ${esc(tr('limitHint'))}">${infoIcon}</button></div>
        ${dd('limitGroup', ['feature', 'model', 'source', 'trigger'], groupLabel, tr('groupBy'))}</div>
        <div class="lh-cols">${['five', 'week'].map(col).join('')}</div></section>`;
    }

    function dailyCounts(span, keysOf, count) {
      const start = shift(now, 1 - span);
      const bounds = buildDayBounds(start, span);
      const end = bounds[bounds.length - 1];
      const days = bounds.slice(0, span);
      const values = new Map();
      for (const r of rows) {
        const i = findDayBucket(bounds, r.ts);
        if (i < 0) continue;
        for (const [k, n] of count(r)) {
          if (!values.has(k)) values.set(k, Array(span).fill(0));
          values.get(k)[i] += n;
        }
      }
      const keys = keysOf ? keysOf.filter(k => values.has(k)) : [...values.keys()].sort((a, b) =>
        values.get(b).reduce((x, y) => x + y, 0) - values.get(a).reduce((x, y) => x + y, 0)).slice(0, 6);
      for (const k of keys) if (!values.has(k)) values.set(k, Array(span).fill(0));
      const total = keys.reduce((a, k) => a + values.get(k).reduce((x, y) => x + y, 0), 0);
      return { days, bounds, start, end, keys, values, total };
    }
    const toolCount = r => r.tools ? TOOL_KEYS.map((k, i) => [k, r.tools[i]]).filter(([, n]) => n) :
      [[r.feature === 'terminal' || r.source === 'cli' ? 'terminal' : r.feature === 'browser' ? 'browser' : r.feature === 'subagent' ? 'mcp' : 'file', 1]];
    function lineModule(kind) {
      const isTools = kind === 'tools';
      const spanKey = isTools ? 'toolSpan' : 'msgSpan';
      const groupKind = isTools ? 'tools' : s.msgGroup === 'model' ? 'model' : 'surface';
      const d = isTools ? dailyCounts(s.toolSpan, TOOL_KEYS, toolCount) :
        dailyCounts(s.msgSpan, groupKind === 'surface' ? ['desktop', 'cli', 'agent'] : null,
          r => r.trigger === 'user' ? [[groupKind === 'model' ? family(r.model) : r.source, 1]] : []);
      const hidden = isTools ? s.toolHidden : s.msgHidden;
      const visibleTotal = () => d.keys.reduce((acc, key) => {
        if (hidden.has(key)) return acc;
        const vals = d.values.get(key);
        if (!vals) return acc;
        return acc + vals.reduce((x, y) => x + y, 0);
      }, 0);
      const labelOf = k => isTools ? keyLabel(k, 'tools') : groupKind === 'model' ? k : k === 'desktop' ? tr('desktopEnd') : keyLabel(k);
      const updated = rows.reduce((a, r) => Math.max(a, r.ts), 0) || synced;
      const sub = isTools ? tr('toolsSub') + (updated ? ' · ' + tr('updated') + ' ' + stamp(updated, now) : '') : tr('messagesSub');
      const controls = isTools ? spanSeg(spanKey) : spanSeg(spanKey) + seg('msgGroup', ['model', 'surface'], k => tr(k === 'model' ? 'model' : 'bySurface'));
      const showYear = differsYear(d.start, d.end - 1) || differsYear(d.start, now) || differsYear(d.end - 1, now);
      const html = `<section class="mod" data-lc="${kind}"><div class="row"><div><h2>${tr(isTools ? 'tools' : 'messages')}</h2><p>${esc(sub)}</p></div>
        <div class="set">${controls}</div></div>
        <div style="margin-top:14px"><small>${tr(isTools ? 'toolCalls' : 'messages')}</small><div class="big lc-total">${amount(visibleTotal())}</div></div>
        <div class="lc"><canvas class="lc-canvas" data-lc-canvas="${kind}" tabindex="0" aria-label="${tr(isTools ? 'tools' : 'messages')}"></canvas>
        <div class="tip" role="status" hidden></div></div>
        <div class="row axis lc-axis">${[0, Math.floor(d.days.length / 2), d.days.length - 1].map(i => `<small>${esc(monthDay(d.days[i], showYear))}</small>`).join('')}</div>
        ${d.total ? '' : empty()}<div class="chips">${d.keys.map((k, j) => button((isTools ? 'toolKey:' : 'msgKey:') + k,
          `<i style="background:${colors[j % colors.length]}"></i>${esc(labelOf(k))}`, `class="chip" aria-pressed="${!hidden.has(k)}"`)).join('')}</div></section>`;
      const mountFn = () => {
        const c = root.querySelector(`[data-lc-canvas="${kind}"]`);
        if (!c) return null;
        const totalEl = root.querySelector(`[data-lc="${kind}"] .lc-total`);
        const syncTotal = () => {
          if (!totalEl || !totalEl.isConnected) return;
          const nextText = amount(visibleTotal());
          if (totalEl.textContent !== nextText) totalEl.textContent = nextText;
        };
        syncTotal();
        const tip = c.parentElement.querySelector('.tip');
        let cachedTipW = 0;
        let tipRaf = 0;
        let pendingTip = null;
        let lastTipSig = '';
        let lastTipTransform = '';
        const applyTipFrame = (i, x, hostW) => {
          if (!tip || !c.isConnected) return;
          if (i < 0) {
            if (!tip.hidden) tip.hidden = true;
            lastTipSig = '';
            return;
          }
          const hiddenSig = hidden.size ? [...hidden].sort().join(',') : '';
          const tipSig = `${i}|${hiddenSig}`;
          const sigChanged = tipSig !== lastTipSig;
          if (sigChanged) {
            lastTipSig = tipSig;
            tip.innerHTML = `<div style="margin-bottom:4px">${esc(monthDay(d.days[i], showYear || differsYear(d.days[i], now)))}</div>` + d.keys.map((k, j) => hidden.has(k) ? '' :
              `<div class="row"><span><i style="background:${colors[j % colors.length]}"></i>${esc(labelOf(k))}</span><span>${amount(d.values.get(k)[i])}</span></div>`).join('');
          }
          if (tip.hidden) tip.hidden = false;
          if (sigChanged || !cachedTipW) {
            const measuredW = Number(tip.offsetWidth);
            cachedTipW = (Number.isFinite(measuredW) && measuredW > 0) ? measuredW : (cachedTipW || 168);
          }
          const cw = hostW || c.clientWidth || 320;
          const maxLeft = Math.max(0, cw - cachedTipW);
          const rawLeft = x + 14 + cachedTipW > cw ? x - 14 - cachedTipW : x + 14;
          const left = Math.max(0, Math.min(maxLeft, rawLeft));
          const nextTransform = `translate3d(${Math.round(left)}px,4px,0)`;
          if (nextTransform !== lastTipTransform) {
            lastTipTransform = nextTransform;
            tip.style.transform = nextTransform;
          }
        };
        const paint = drawLines(c, { days: d.days, keys: d.keys, values: d.values, hidden }, {
          hover: (i, x, hostW, immediate = false) => {
            setHovering(i >= 0);
            if (immediate || (i >= 0 && tip && tip.hidden)) {
              rafCancel(tipRaf);
              tipRaf = 0;
              pendingTip = null;
              applyTipFrame(i, x, hostW);
              return;
            }
            pendingTip = { i, x, hostW };
            if (tipRaf) return;
            tipRaf = rafSchedule(() => {
              tipRaf = 0;
              const job = pendingTip;
              pendingTip = null;
              if (job) applyTipFrame(job.i, job.x, job.hostW);
            });
          }
        });
        const origCancel = paint.cancel;
        paint.cancel = () => {
          rafCancel(tipRaf);
          tipRaf = 0;
          pendingTip = null;
          origCancel?.();
        };
        paint.syncTotal = syncTotal;
        lineChartPaints[kind] = paint;
        return paint;
      };
      return { html, mountFn };
    }
    function analytics(recent) {
      const tools = lineModule('tools'), msgs = lineModule('messages');
      return { html: usageHistory() + ranking(recent) + limitHistory() + tools.html + msgs.html,
        charts: [mountUsage, tools.mountFn, msgs.mountFn] };
    }

    let thumbRaf = 0;
    function placeThumbs(prev) {
      rafCancel(thumbRaf);
      thumbRaf = 0;
      const attachUbGlider = (typeof attachMagneticSegmentedGlider === 'function' && attachMagneticSegmentedGlider)
        || globalThis?.attachMagneticSegmentedGlider
        || null;
      const isReduced = reduced();
      const segEls = [...root.querySelectorAll('.seg')];
      const entries = [];
      for (const segEl of segEls) {
        const thumb = segEl.querySelector('.ub-seg-thumb');
        if (!thumb) continue;
        const on = segEl.querySelector('button[aria-pressed=true]');
        const w = on ? on.offsetWidth : 0;
        const x = on ? on.offsetLeft : 0;
        entries.push({ segEl, thumb, on, x, w, old: prev?.get(segEl.dataset.seg) || null });
      }
      if (attachUbGlider) {
        for (const segEl of segEls) {
          attachUbGlider(segEl, 'button[aria-pressed]', { activePill: false });
        }
      }
      const toAnimate = [];
      for (const item of entries) {
        const { thumb, on, x, w, old } = item;
        if (!on || !w) {
          thumb.style.opacity = on ? '' : '0';
          continue;
        }
        thumb.style.opacity = '';
        if (!old || isReduced || (old.x === x && old.w === w)) {
          thumb.classList.add('ub-seg-no-anim');
          thumb.style.transform = `translate3d(${x}px,0,0)`;
          thumb.style.width = w + 'px';
          thumb.dataset.x = x;
          thumb.dataset.w = w;
          toAnimate.push({ thumb, x, w, snapOnly: true });
        } else {
          thumb.classList.add('ub-seg-no-anim');
          thumb.style.transform = `translate3d(${old.x}px,0,0)`;
          thumb.style.width = old.w + 'px';
          thumb.dataset.x = x;
          thumb.dataset.w = w;
          toAnimate.push({ thumb, x, w, snapOnly: false });
        }
      }
      if (toAnimate.length > 0) {
        thumbRaf = rafSchedule(() => {
          thumbRaf = 0;
          if (disposed) return;
          for (const item of toAnimate) {
            if (item.thumb.isConnected === false) continue;
            item.thumb.classList.remove('ub-seg-no-anim');
            if (!item.snapOnly) {
              item.thumb.style.transform = `translate3d(${item.x}px,0,0)`;
              item.thumb.style.width = item.w + 'px';
              item.thumb.dataset.x = item.x;
              item.thumb.dataset.w = item.w;
            }
          }
        });
      }
    }

    function applySegOptimisticInPlace(clickedBtn) {
      const segEl = clickedBtn?.closest?.('.seg');
      if (!segEl) return;
      segEl.querySelectorAll('button[aria-pressed]').forEach(btn => {
        btn.setAttribute('aria-pressed', btn === clickedBtn ? 'true' : 'false');
      });
      const thumb = segEl.querySelector('.ub-seg-thumb');
      if (thumb && clickedBtn.offsetWidth) {
        const x = clickedBtn.offsetLeft, w = clickedBtn.offsetWidth;
        thumb.style.transform = `translate3d(${x}px,0,0)`;
        thumb.style.width = w + 'px';
        thumb.dataset.x = x;
        thumb.dataset.w = w;
      }
    }
    function closeMenus(except) {
      root.querySelectorAll('.dd[data-open]').forEach(el => {
        if (el === except) return;
        el.removeAttribute('data-open');
        el.querySelector('.dd-trigger')?.setAttribute('aria-expanded', 'false');
      });
      if (!except) {
        s.open = null;
        if (repaintPending) queueMicrotask(flushQuotaUpdate);
      }
    }
    function setOpen(el, open, focus = false) {
      closeMenus(open ? el : null);
      el.toggleAttribute('data-open', open);
      el.querySelector('.dd-trigger').setAttribute('aria-expanded', String(open));
      s.open = open ? el.dataset.dd : null;
      if (open && focus) (el.querySelector('.dd-opt[aria-selected=true]') || el.querySelector('.dd-opt'))?.focus({ preventScroll: true });
    }

    function buildBillingPreRenderSig(meta) {
      const { fastCallsSig, todayYmd, nowMinuteBucket, light, accountsList, curLimits, curPrice, curIntervals, curQuotaLedger, curAutoStart } = meta;
      const acctSig = accountsList.map(a => `${a.accountScopeKey || a.email || a.accountId || ''}:${a.email || a.name || ''}:${a.isActive ? 1 : 0}`).join(',');
      const p = curPrice || {};
      const priceSig = [
        p.currency || '',
        p.subscriptionCurrency || '',
        p.actualPricePaid ?? '',
        p.actualPricePaidUSD ?? '',
        p.officialPriceMonthly ?? '',
        p.billingCycle || '',
        p.tierName || p.planName || '',
        p.multiplier ?? ''
      ].join(':');
      const ivLen = Array.isArray(curIntervals) ? curIntervals.length : 0;
      const ivLast = ivLen > 0 ? curIntervals[ivLen - 1] : null;
      const ivSig = ivLen > 0 ? `${ivLen}:${ivLast?.endAtMs || 0}:${ivLast?.totalTokens || 0}` : '0';
      const qlSig = curQuotaLedger
        ? `${curQuotaLedger.accountScopeKey || ''}:${curQuotaLedger.updatedAtMs || curQuotaLedger.revision || quotaLedgerRev}:${curQuotaLedger.byPool ? Object.keys(curQuotaLedger.byPool).length : 0}`
        : '';
      let asSig = '';
      if (curAutoStart && typeof curAutoStart === 'object') {
        const poolsObj = curAutoStart.pools || {};
        asSig = Object.keys(poolsObj).sort().map(pk => {
          const ps = poolsObj[pk];
          const w5 = ps?.windows?.['5h'] || ps?.['5h'];
          const w7 = ps?.windows?.weekly || ps?.weekly;
          return `${pk}:${w5?.state || ''}:${w5?.untilMs || 0}:${w7?.state || ''}:${w7?.untilMs || 0}`;
        }).join(',');
      }
      const langSig = `${locale()}:${tr('title')}:${tr('today')}:${tr('usage')}`;
      return [
        fastCallsSig,
        todayYmd,
        nowMinuteBucket,
        langSig,
        light ? '1' : '0',
        s.tab,
        s.account,
        acctSig,
        priceSig,
        s.error ? '1' : '0',
        s.period,
        s.trend || '',
        s.schedule,
        s.span,
        s.page,
        s.group,
        s.metric,
        s.limitGroup,
        s.toolSpan,
        s.msgSpan,
        s.msgGroup,
        s.used ? '1' : '0',
        s.allHistory ? '1' : '0',
        s.moreChats ? '1' : '0',
        s.moreFive ? '1' : '0',
        s.moreWeek ? '1' : '0',
        resolvePrefChecked('low') ? '1' : '0',
        resolvePrefChecked('full') ? '1' : '0',
        [...s.hidden].sort().join(','),
        [...s.toolHidden].sort().join(','),
        [...s.msgHidden].sort().join(','),
        synced || 0,
        activeScope,
        activeIsLive ? '1' : '0',
        curLimits.map(w => `${w.pool}:${w.remaining}:${w.end || 0}:${w.start || 0}:${w.fullUnstarted ? 1 : 0}:${w.shared ? 1 : 0}`).join(';'),
        ivSig,
        qlSig,
        asSig
      ].join('|');
    }

    function render(opts = {}) {
      if (disposed) return;
      if (!opts.force && root.firstElementChild && !isBillingHostVisible()) {
        dirtyHiddenRender = true;
        return;
      }
      repaintPending = false;
      dirtyHiddenRender = false;
      const data = deps.read();
      now = deps.now?.() || Date.now();
      intervals = data.intervals;
      rawData = data.raw || null;
      accounts = [...(data.accounts || [])];
      const key = a => a.accountScopeKey || a.email || a.accountId || '';
      if (!accounts.some(a => a.isActive)) accounts.unshift({ isActive: true, accountScopeKey: data.scope, email: data.plan?.email });
      active = accounts.find(a => key(a) === s.account && s.account) || accounts.find(a => a.isActive);
      s.account = key(active);
      const live = active.isActive && (!active.accountScopeKey || !data.scope || active.accountScopeKey === data.scope);
      activeIsLive = live;
      activeScope = quotaScope(active.accountScopeKey || (live && data.scope));
      activeAutoStart = data.quotaAutoStart || data.raw?.quotaAutoStart || null;
      const snapshot = live && data.snapshot?.pools?.length ? data.snapshot : active.quotaSnapshot;
      synced = snapshot?.fetchedAtMs || active.lastQuotaUpdatedAtMs;
      const directLedger = data.quotaLedger || data.raw?.quotaLedger || null;
      const cached = quotaLedgerCache.get(activeScope)?.data;
      activeQuotaLedger = quotaLedgerMatchesScope(cached, activeScope)
        ? cached : (quotaLedgerMatchesScope(directLedger, activeScope) ? directLedger : null);
      requestQuotaLedgerFor(activeScope);
      price = (live && data.plan) || active.planStatus || snapshot?.planStatus || deps.planFor?.(active) || active;
      limits = windows({ pools: snapshot?.pools?.map(p => deps.normalize?.(p, price, now) || p) }, now);
      if (s.tab === 'overview') {
        const curPools = limits.filter(w => w.valid && w.kind === s.period);
        if (curPools.length && !curPools.some(w => w.pool === s.trend)) {
          s.trend = curPools[0].pool;
        }
      }
      const surface = host.closest('[data-panel-tone],[data-theme],[data-ag-page-theme]');
      const tone = surface?.getAttribute('data-panel-tone') || surface?.getAttribute('data-ag-page-theme')
        || surface?.getAttribute('data-theme');
      const light = tone ? tone === 'light' : options.light?.();
      root.classList.toggle('light', !!light);
      const fastCallsSig = computeFastCallsSig(data.raw || data, active);
      const todayYmd = formatIsoYmd(now);
      const nowMinuteBucket = s.tab === 'overview' && limits.some(w => w.valid) ? Math.floor(now / 60000) : 0;
      const preRenderSig = buildBillingPreRenderSig({
        fastCallsSig,
        todayYmd,
        nowMinuteBucket,
        light,
        accountsList: accounts,
        curLimits: limits,
        curPrice: price,
        curIntervals: intervals,
        curQuotaLedger: activeQuotaLedger,
        curAutoStart: activeAutoStart
      });
      if (!opts.force && !opts.slide && !opts.tabChanged && !opts.accountChanged && root.firstElementChild && lastPreRenderSig === preRenderSig) {
        dirtyPollRender = false;
        if (dirtyThemePaint && isBillingHostVisible()) {
          dirtyThemePaint = false;
          paints.forEach(p => p(true));
        }
        return;
      }
      const prevThumbs = new Map([...root.querySelectorAll('.seg')].map(el => {
        const t = el.querySelector('.ub-seg-thumb');
        return [el.dataset.seg, t?.dataset.x != null ? { x: Number(t.dataset.x), w: Number(t.dataset.w) } : null];
      }));
      const savedFocus = target.activeElement;
      const focusKey = ['action', 'ddToggle', 'pref'].find(k => savedFocus?.dataset?.[k]);
      if (!rows || cachedLedgerSig !== fastCallsSig || cachedScope !== s.account) {
        cachedLedgerSig = fastCallsSig;
        cachedScope = s.account;
        rows = ledger(data.raw || data || {}, active);
        rowsByPool = new Map();
        for (let ri = 0; ri < rows.length; ri++) {
          const r = rows[ri];
          const pk = r.pool || '';
          let bucket = rowsByPool.get(pk);
          if (!bucket) {
            bucket = [];
            rowsByPool.set(pk, bucket);
          }
          bucket.push(r);
        }
      }
      const cutoff = shift(now, -29);
      const recent = rows.filter(r => r.ts >= cutoff && r.ts <= now);
      lastRecent = recent;
      book = remember(s.account, limits, now, recent, intervals, activeQuotaLedger?.rawTimelineByWindow || null);
      const name = k => {
        const a = accounts.find(a => key(a) === k);
        return a?.email || a?.name || k || tr('account');
      };
      const body = s.tab === 'overview' ? overview(recent) : analytics(recent);
      const nextHtml = `<div class="row"><div><h1>${tr('title')}</h1><p>${tr('subtitle')}</p></div>
        ${dd('account', accounts.map(key), name, tr('account'))}</div><div class="tabs">${seg('tab', ['overview', 'analytics'], k => tr(k))}</div>
        <p class="ub-err" role="alert"${s.error ? '' : ' hidden'}>${s.error ? tr('error') : ''}</p>${body.html}`;
      const renderSig = [
        preRenderSig,
        recent.length,
        seriesData ? [...seriesData.totals.entries()].map(([k, v]) => `${k}=${v}`).join(',') : ''
      ].join('|');
      if (!opts.force && !opts.slide && !opts.tabChanged && !opts.accountChanged && root.firstElementChild && lastRenderedHtml === nextHtml && lastRenderSig === renderSig) {
        dirtyPollRender = false;
        lastPreRenderSig = preRenderSig;
        if (dirtyThemePaint && isBillingHostVisible()) {
          dirtyThemePaint = false;
          paints.forEach(p => p(true));
        }
        return;
      }
      if (opts.inPlaceRefresh === true && !opts.tabChanged && !opts.accountChanged && s.tab === 'overview' && body.overviewPatch && root.firstElementChild) {
        const stampEl = root.querySelector('[data-ub-slot="sync-stamp"]');
        const limitsEl = root.querySelector('[data-ub-slot="limits-card"]');
        const refreshBtnEl = root.querySelector('[data-action="refresh"]');
        if (stampEl && limitsEl && refreshBtnEl) {
          syncErrorBanner();
          if (stampEl.textContent !== body.overviewPatch.syncStampText) {
            stampEl.textContent = body.overviewPatch.syncStampText;
          }
          const planHeadEl = root.querySelector('[data-ub-slot="plan-head"]');
          if (planHeadEl && planHeadEl.innerHTML !== body.overviewPatch.planHeadHtml) {
            planHeadEl.innerHTML = body.overviewPatch.planHeadHtml;
          }
          const planValueEl = root.querySelector('[data-ub-slot="plan-value"]');
          if (planValueEl && planValueEl.innerHTML !== body.overviewPatch.planValueHtml) {
            planValueEl.innerHTML = body.overviewPatch.planValueHtml;
          }
          const existingLimitNodes = Array.from(limitsEl.querySelectorAll('.limit[data-limit-pool]'));
          const nonSharedLimits = limits.filter(w => !w.shared);
          const samePools = existingLimitNodes.length === nonSharedLimits.length
            && nonSharedLimits.length === limits.length
            && nonSharedLimits.length > 0
            && existingLimitNodes.every((n, i) => n.dataset.limitPool === nonSharedLimits[i].pool);
          if (samePools) {
            for (let i = 0; i < nonSharedLimits.length; i++) {
              const w = nonSharedLimits[i];
              const node = existingLimitNodes[i];
              const value = s.used ? 100 - w.remaining : w.remaining;
              const reset = w.valid ? tr('reset') + ' ' + countdown(w.end - now) : tr('resetSoon');
              const smallEl = node.querySelector('small');
              const nextSmall = `${reset} · ${tr('last')} ${w.valid ? stamp(w.start, now) : '—'}`;
              if (smallEl && smallEl.textContent !== nextSmall) smallEl.textContent = nextSmall;
              const usedBtn = node.querySelector('[data-action="used"]');
              if (usedBtn) {
                const nextBtnTxt = tr(s.used ? 'used' : 'remaining') + ' ' + value + '%';
                if (usedBtn.textContent !== nextBtnTxt) usedBtn.textContent = nextBtnTxt;
                usedBtn.title = tr(s.used ? 'remaining' : 'used') + ' ' + (100 - value) + '%';
              }
              const bar = node.querySelector('.meter i');
              if (bar) {
                bar.style.width = `${Math.max(0, Math.min(value, 100))}%`;
                bar.classList?.toggle?.('low', w.remaining <= 15);
              }
            }
          } else {
            limitsEl.innerHTML = body.overviewPatch.limitsHtml;
          }
          const tObj = body.overviewPatch.trendObj;
          const bhCanvas = root.querySelector('.bh-canvas');
          if (tObj && tObj.m && bhCanvas) {
            paints.forEach(p => p?.cancel?.());
            const vEl = root.querySelector('.bh-v');
            const cEl = root.querySelector('.bh-c');
            if (vEl) vEl.textContent = tObj.w.remaining + '%';
            if (cEl) cEl.textContent = balanceCaption(tObj.m);
            const axisSmalls = root.querySelectorAll('.bh-axis small');
            if (axisSmalls.length >= 2) {
              const showYear = isBalanceCrossYear(tObj.m);
              axisSmalls[0].textContent = monthDay(tObj.m.start, showYear);
              axisSmalls[1].textContent = monthDay((tObj.m.start + tObj.m.end) / 2, showYear);
            }
            const nextPaint = mountBalance(tObj.w, tObj.m);
            paints = nextPaint ? [nextPaint] : [];
          }
          const histBox = root.querySelector('[data-ub-list="allHistory"]');
          if (histBox) histBox.innerHTML = body.overviewPatch.historyHtml;
          dirtyPollRender = false;
          dirtyThemePaint = false;
          lastRenderedHtml = nextHtml;
          lastRenderSig = renderSig;
          lastPreRenderSig = preRenderSig;
          return;
        }
      }
      const preserveScroll = !opts.resetScroll && !opts.tabChanged && !opts.accountChanged;
      const scrollSnap = preserveScroll ? captureUbScrollSnapshot() : null;
      s.open = null;
      s.hovering = false;
      dirtyPollRender = false;
      dirtyThemePaint = false;
      paints.forEach(p => p?.cancel?.());
      lineChartPaints.tools = null;
      lineChartPaints.messages = null;
      lastRenderedHtml = nextHtml;
      lastRenderSig = renderSig;
      lastPreRenderSig = preRenderSig;
      root.innerHTML = nextHtml;
      placeThumbs(prevThumbs);
      paints = body.charts.map(fn => fn()).filter(Boolean);
      if (scrollSnap) restoreUbScrollSnapshot(scrollSnap);
      if (focusKey) {
        const attr = focusKey === 'ddToggle' ? 'dd-toggle' : focusKey;
        root.querySelector(`[data-${attr}="${CSS.escape(savedFocus.dataset[focusKey])}"]`)?.focus({ preventScroll: true });
      }
      if (opts.slide && !reduced()) {
        root.querySelector('.ub-usage-plot')?.animate([
          { transform: `translate3d(${opts.slide * 28}px,0,0)`, opacity: .3 }, { transform: 'translate3d(0,0,0)', opacity: 1 }
        ], { duration: 180, easing: EASE });
      }
    }
    root.addEventListener('change', async event => {
      const input = event.target;
      const pref = input?.dataset?.pref;
      if (!pref) return;
      const nextVal = Boolean(input.checked);
      const prevVal = !nextVal;
      const seq = ++prefSeq;
      lastPrefToggleAtMs = Date.now();
      input.setAttribute('aria-checked', String(nextVal));
      prefOptimistic.set(pref, { value: nextVal, seq, untilMs: Date.now() + 1800 });
      inFlightPrefs.add(pref);
      try {
        const result = await deps.persist('usageBilling_' + pref, nextVal);
        const latest = prefOptimistic.get(pref);
        if (latest && latest.seq !== seq) return;
        if (result?.ok === false) {
          s.error = true;
          prefOptimistic.delete(pref);
          if (input.isConnected) {
            input.checked = prevVal;
            input.setAttribute('aria-checked', String(prevVal));
          }
        } else {
          s.error = false;
          prefOptimistic.set(pref, { value: nextVal, seq, untilMs: Date.now() + 600 });
        }
        syncErrorBanner();
      } catch {
        const latest = prefOptimistic.get(pref);
        if (latest && latest.seq !== seq) return;
        s.error = true;
        prefOptimistic.delete(pref);
        if (input.isConnected) {
          input.checked = prevVal;
          input.setAttribute('aria-checked', String(prevVal));
        }
        syncErrorBanner();
      } finally {
        const latest = prefOptimistic.get(pref);
        if (!latest || latest.seq === seq) inFlightPrefs.delete(pref);
      }
    });
    function syncLegendAriaPressed() {
      if (!seriesData?.keys) return;
      root.querySelectorAll('[data-action^="legend:"]').forEach(btn => {
        const idx = Number(String(btn.dataset.action || '').split(':')[1]);
        const key = seriesData.keys[idx];
        if (key !== undefined) btn.setAttribute('aria-pressed', String(!s.hidden.has(key)));
      });
    }
    function legend(index, isolate) {
      const k = seriesData.keys[index];
      if (isolate) {
        const solo = !s.hidden.has(k) && s.hidden.size === seriesData.keys.length - 1;
        s.hidden = new Set(solo ? [] : seriesData.keys.filter(v => v !== k));
      } else if (!s.hidden.delete(k)) s.hidden.add(k);
      syncLegendAriaPressed();
      render();
    }
    function toggleDetail(btn, open) {
      btn.setAttribute('aria-expanded', String(open));
      const panel = btn.nextElementSibling;
      panel.hidden = !open;
      if (open && !reduced()) panel.animate([{ opacity: 0, transform: 'translate3d(0,-4px,0)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
    }
    root.addEventListener('dblclick', e => {
      const action = e.target.closest('button')?.dataset.action || '';
      if (!action.startsWith('legend:')) return;
      clearTimeout(clickTimer);
      legend(Number(action.split(':')[1]), true);
    });
    async function triggerRefresh(btnEl = null, opts = {}) {
      if (disposed) return { ok: false, disposed: true };
      if (s.loading) return { ok: false, busy: true };
      s.loading = true;
      const targetBtn = btnEl || (opts.spinButton === false ? null : root.querySelector('[data-action="refresh"]'));
      targetBtn?.removeAttribute?.('data-refresh-error');
      targetBtn?.setAttribute?.('aria-busy', 'true');
      let result = { ok: true };
      const pending = Promise.resolve()
        .then(() => deps.refresh?.(active))
        .then(res => {
          result = res === undefined ? { ok: true } : res;
          s.error = result?.ok === false;
          if (s.error) targetBtn?.setAttribute?.('data-refresh-error', 'true');
          return result;
        }, (err) => {
          s.error = true;
          targetBtn?.setAttribute?.('data-refresh-error', 'true');
          result = { ok: false, error: err?.message || String(err || 'refresh_failed') };
          return result;
        });
      try {
        if (targetBtn) await spin(targetBtn, pending);
        await pending;
      } finally {
        s.loading = false;
        targetBtn?.removeAttribute?.('aria-busy');
      }
      if (!disposed) {
        quotaLedgerRev += 1;
        if (activeScope) quotaLedgerCache.delete(activeScope);
        render({ inPlaceRefresh: true });
      }
      return result;
    }
    function patchUsedLimitsInPlace() {
      const limitNodes = root.querySelectorAll('.card.limits .limit[data-limit-pool]');
      if (!limitNodes.length || !Array.isArray(limits)) return false;
      const byPool = new Map(limits.filter(w => !w.shared).map(w => [w.pool, w]));
      let patched = 0;
      limitNodes.forEach(node => {
        const w = byPool.get(node.dataset.limitPool);
        if (!w) return;
        const value = s.used ? 100 - w.remaining : w.remaining;
        const btn = node.querySelector('[data-action="used"]');
        if (btn) {
          btn.textContent = tr(s.used ? 'used' : 'remaining') + ' ' + value + '%';
          btn.title = tr(s.used ? 'remaining' : 'used') + ' ' + (100 - value) + '%';
        }
        const bar = node.querySelector('.meter i');
        if (bar) {
          bar.style.width = `${Math.max(0, Math.min(value, 100))}%`;
        }
        patched += 1;
      });
      if (!patched) return false;
      lastRenderedHtml = '';
      lastRenderSig = '';
      lastPreRenderSig = '';
      return true;
    }

    function patchListSectionInPlace(key) {
      const box = root.querySelector(`[data-ub-list="${key}"]`);
      if (!box) return false;
      const hadFocus = target.activeElement?.dataset?.action === key;
      if (key === 'allHistory') {
        box.innerHTML = historyListHtml();
      } else if (key === 'moreChats') {
        box.innerHTML = rankingListHtml(lastRecent);
      } else if (key === 'moreFive') {
        box.innerHTML = limitHistoryColListHtml('five');
      } else if (key === 'moreWeek') {
        box.innerHTML = limitHistoryColListHtml('week');
      } else {
        return false;
      }
      lastRenderedHtml = '';
      lastRenderSig = '';
      lastPreRenderSig = '';
      if (hadFocus) {
        box.querySelector(`[data-action="${key}"]`)?.focus({ preventScroll: true });
      }
      return true;
    }

    root.addEventListener('click', async e => {
      const toggle = e.target.closest('[data-dd-toggle]');
      if (toggle) {
        const el = toggle.closest('.dd');
        return setOpen(el, !el.hasAttribute('data-open'), e.detail === 0);
      }
      const option = e.target.closest('[data-dd-pick]');
      if (option) {
        const k = option.dataset.ddPick, value = option.dataset.value;
        closeMenus();
        if (String(s[k]) === value) return root.querySelector(`[data-dd-toggle="${k}"]`)?.focus({ preventScroll: true });
        clearTimeout(clickTimer);
        s[k] = value;
        if (k === 'group' || k === 'account') { s.hidden.clear(); s.focusKey = null; }
        if (k === 'account') { s.page = 0; s.expandedChat = null; s.cycleToggled.clear(); }
        render({ accountChanged: k === 'account' });
        return root.querySelector(`[data-dd-toggle="${k}"]`)?.focus({ preventScroll: true });
      }
      const el = e.target.closest('[data-action]');
      const action = el?.dataset.action;
      if (!action) return;
      const cut = action.indexOf(':');
      const k = cut < 0 ? action : action.slice(0, cut), v = cut < 0 ? '' : action.slice(cut + 1);
      if (k === 'legend') {
        clearTimeout(clickTimer);
        const idx = Number(v);
        if (e.detail === 0) legend(idx, e.shiftKey);
        else {
          const targetKey = seriesData?.keys?.[idx];
          if (targetKey !== undefined) {
            el.setAttribute('aria-pressed', String(s.hidden.has(targetKey)));
          }
          clickTimer = setTimeout(() => legend(idx, false), 270);
        }
        return;
      }
      clearTimeout(clickTimer);
      if (k === 'plan') return options.plan?.(active);
      if (k === 'openChat') {
        const title = rows.find(r => r.id === v && r.title)?.title || '';
        return options.openChat?.({ sessionId: v, cascadeId: v, title });
      }
      if (k === 'chat') {
        const open = el.getAttribute('aria-expanded') !== 'true';
        root.querySelectorAll('.chat-row[aria-expanded=true]').forEach(b => b !== el && toggleDetail(b, false));
        s.expandedChat = open ? v : null;
        return toggleDetail(el, open);
      }
      if (k === 'cycle') {
        if (!s.cycleToggled.delete(v)) s.cycleToggled.add(v);
        return toggleDetail(el, el.getAttribute('aria-expanded') !== 'true');
      }
      if (k === 'refresh') {
        return triggerRefresh(el);
      }
      if (k === 'exportUsage') {
        closeMenus();
        const fmt = v === 'json' ? 'json' : 'csv';
        const showExportToast = (tone, msg) => {
          const toast = root.querySelector('[data-ub-export-toast]');
          if (!toast) return;
          toast.dataset.tone = tone;
          toast.textContent = String(msg || '');
          toast.hidden = !msg;
          clearTimeout(toast._t);
          toast._t = setTimeout(() => { toast.hidden = true; }, 3200);
        };
        const currentSeries = seriesData || series(rows || [], s, now);
        const totalSum = [...(currentSeries?.totals?.values?.() || [])].reduce((a, b) => a + b, 0);
        if (!currentSeries || totalSum <= 0) {
          showExportToast('err', tAny('usageBilling.exportEmpty', 'No usage data in the active range'));
          return;
        }
        const built = buildUsageHistoryExport(currentSeries, s, fmt, {
          labelOf: key => keyLabel(key, s.group)
        });
        try {
          let res = null;
          if (typeof deps.exportUsageHistory === 'function') {
            res = await deps.exportUsageHistory({
              mode: 'usage-history',
              format: built.format,
              content: built.content,
              mimeType: built.mimeType,
              suggestedFilename: built.suggestedFilename,
              count: built.count
            });
          } else {
            const blob = new Blob([built.content], { type: built.mimeType });
            const url = URL.createObjectURL(blob);
            const a = doc.createElement('a');
            a.href = url;
            a.download = built.suggestedFilename;
            a.style.display = 'none';
            (doc.body || doc.documentElement)?.appendChild?.(a);
            a.click?.();
            a.remove?.();
            setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 4000);
            res = { ok: true, canceled: false, count: built.count, format: built.format };
          }
          if (res?.canceled) return;
          if (!res || res.ok === false) {
            showExportToast('err', fill(tAny('usageBilling.exportFail', 'Export failed: {err}'), { err: res?.error || 'unknown' }));
          } else {
            showExportToast('ok', fill(tAny('usageBilling.exportOk', 'Exported {n} rows ({format})'), { n: built.count, format: fmt.toUpperCase() }));
          }
        } catch (err) {
          showExportToast('err', fill(tAny('usageBilling.exportFail', 'Export failed: {err}'), { err: err?.message || String(err) }));
        }
        return;
      }
      let slide = 0;
      if (k === 'toolKey' || k === 'msgKey') {
        const isTools = k === 'toolKey';
        const set = isTools ? s.toolHidden : s.msgHidden;
        if (!set.delete(v)) set.add(v);
        el.setAttribute('aria-pressed', String(!set.has(v)));
        const targetPaint = isTools ? lineChartPaints.tools : lineChartPaints.messages;
        if (typeof targetPaint === 'function') {
          lastRenderedHtml = '';
          lastRenderSig = '';
          lastPreRenderSig = '';
          targetPaint.syncTotal?.();
          targetPaint(false);
          return;
        }
        render();
        return;
      }
      if (k === 'used') {
        s.used = !s.used;
        if (!patchUsedLimitsInPlace()) render();
        return;
      }
      if (k === 'allHistory' || k === 'moreChats' || k === 'moreFive' || k === 'moreWeek') {
        s[k] = !s[k];
        if (!patchListSectionInPlace(k)) render();
        return;
      }
      if (el.closest?.('.seg')) {
        applySegOptimisticInPlace(el);
      }
      if (k === 'span') { s.span = Number(v); s.page = 0; }
      else if (k === 'prev') { s.page++; slide = -1; }
      else if (k === 'forward') { s.page = Math.max(0, s.page - 1); slide = 1; }
      else if (k === 'toolSpan' || k === 'msgSpan') s[k] = Number(v);
      else if (v) s[k] = v;
      else s[k] = !s[k];
      render({ slide, tabChanged: k === 'tab' });
    });
    root.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      const opt = e.target.closest?.('.dd-opt');
      const menuDd = e.target.closest?.('.dd');
      if (e.key === 'Escape') {
        if (s.open) {
          const el = root.querySelector('.dd[data-open]');
          closeMenus();
          el?.querySelector('.dd-trigger')?.focus({ preventScroll: true });
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const detailEl = e.target.closest?.('.chat-detail,.cy-detail');
        const rowBtn = detailEl
          ? detailEl.previousElementSibling
          : e.target.closest?.('.chat-row[aria-expanded="true"],.cy-row[aria-expanded="true"]');
        if (rowBtn?.matches?.('.chat-row,.cy-row') && (detailEl || rowBtn.getAttribute('aria-expanded') === 'true')) {
          if (rowBtn.dataset.action?.startsWith('chat:')) s.expandedChat = null;
          else if (rowBtn.dataset.action?.startsWith('cycle:')) {
            const cid = rowBtn.dataset.action.slice(6);
            if (!s.cycleToggled.delete(cid)) s.cycleToggled.add(cid);
          }
          toggleDetail(rowBtn, false);
          rowBtn.focus({ preventScroll: true });
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      if (opt && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        const list = [...menuDd.querySelectorAll('.dd-opt')];
        const i = list.indexOf(opt);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        list[next].focus({ preventScroll: true });
        return;
      }
      if (opt && e.key === 'Tab') { closeMenus(); return; }
      if (e.target.matches?.('.dd-trigger') && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        setOpen(menuDd, true, true);
        return;
      }
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !e.target.matches?.('.seg button[aria-pressed]')) return;
      const next = e.key === 'ArrowLeft' ? e.target.previousElementSibling : e.target.nextElementSibling;
      if (next?.matches('button')) { e.preventDefault(); next.focus({ preventScroll: true }); next.click(); }
    });
    const outside = e => {
      if (!s.open) return;
      const path = e.composedPath?.() || [];
      if (!path.some(n => n?.classList?.contains?.('dd') && root.contains(n))) closeMenus();
    };
    doc.addEventListener('pointerdown', outside, true);
    let dirtyThemePaint = false;
    let dirtyPollRender = false;
    let dirtyHiddenRender = false;
    let themePaintRaf = 0;
    const winRef = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const isBillingHostVisible = () => {
      if (doc.hidden || doc.visibilityState === 'hidden') return false;
      const view = doc.defaultView || winRef || (typeof window !== 'undefined' ? window : null);
      if (view && (Number(view.screenX) <= -30000 || Number(view.screenY) <= -30000)) return false;
      if (!host || !host.isConnected) return false;
      if (typeof host.clientWidth === 'number' && typeof host.clientHeight === 'number' && host.clientWidth === 0 && host.clientHeight === 0) {
        return false;
      }
      let cur = host;
      const seen = new Set();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        if (cur.hidden || cur.getAttribute?.('hidden') != null || cur.closest?.('[hidden]')) return false;
        if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
        let next = cur.parentElement || cur.parentNode || null;
        if (next && (next.nodeType === 11 || !next.parentNode) && next.host) {
          next = next.host;
        } else if (!next && typeof cur.getRootNode === 'function') {
          const rn = cur.getRootNode();
          if (rn && rn !== cur && rn.host) next = rn.host;
        }
        if (next === doc) break;
        cur = next;
      }
      return true;
    };
    const syncHostLightClass = () => {
      const surface = host.closest?.('[data-panel-tone],[data-theme],[data-ag-page-theme]');
      const tone = surface?.getAttribute?.('data-panel-tone') || surface?.getAttribute?.('data-ag-page-theme')
        || surface?.getAttribute?.('data-theme');
      const light = tone ? tone === 'light' : options.light?.();
      const prevLight = root.classList.contains('light');
      root.classList.toggle('light', !!light);
      return prevLight !== !!light;
    };
    const onThemePaletteChange = (ev) => {
      if (disposed || !host.isConnected) return;
      syncHostLightClass();
      if (!isBillingHostVisible()) {
        dirtyThemePaint = true;
        return;
      }
      dirtyThemePaint = false;
      if (ev?.detail?.deferHeavy) {
        if (!themePaintRaf) {
          themePaintRaf = rafSchedule(() => {
            themePaintRaf = 0;
            if (!disposed && isBillingHostVisible()) paints.forEach(p => p(true));
          });
        }
        return;
      }
      paints.forEach(p => p(true));
    };
    winRef?.addEventListener?.('ag-host-theme-palette-change', onThemePaletteChange);
    let dprMql = null;
    let dprRaf = 0;
    const getCurrentDpr = () => {
      const raw = Number(winRef?.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1));
      return Number.isFinite(raw) && raw > 0 ? raw : 1;
    };
    const detachDprListener = () => {
      if (!dprMql) return;
      try {
        if (typeof dprMql.removeEventListener === 'function') dprMql.removeEventListener('change', onDprChange);
        else if (typeof dprMql.removeListener === 'function') dprMql.removeListener(onDprChange);
      } catch {}
      dprMql = null;
    };
    const bindDprListener = () => {
      detachDprListener();
      if (disposed) return;
      const mm = typeof winRef?.matchMedia === 'function'
        ? winRef.matchMedia.bind(winRef)
        : (typeof matchMedia === 'function' ? matchMedia : null);
      if (!mm) return;
      try {
        const mql = mm(`(resolution: ${getCurrentDpr()}dppx)`);
        if (!mql) return;
        dprMql = mql;
        if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onDprChange);
        else if (typeof mql.addListener === 'function') mql.addListener(onDprChange);
      } catch {}
    };
    function onDprChange() {
      if (disposed) {
        detachDprListener();
        return;
      }
      bindDprListener();
      if (!host.isConnected) return;
      if (!isBillingHostVisible()) {
        dirtyThemePaint = true;
        return;
      }
      if (dprRaf) return;
      dprRaf = rafSchedule(() => {
        dprRaf = 0;
        if (disposed || !host.isConnected || !isBillingHostVisible()) return;
        dirtyThemePaint = false;
        paints.forEach(p => p(true));
      });
    }
    bindDprListener();
    let resizeRaf = 0;
    const observer = new ResizeObserver(() => {
      if (disposed || !isBillingHostVisible() || resizeRaf) return;
      resizeRaf = rafSchedule(() => {
        resizeRaf = 0;
        if (disposed || !isBillingHostVisible()) return;
        if (dirtyHiddenRender) {
          dirtyHiddenRender = false;
          render();
          return;
        }
        dirtyThemePaint = false;
        placeThumbs();
        paints.forEach(p => p(true));
      });
    });
    observer.observe(root);
    const onVisibilityChange = () => {
      if (disposed || !isBillingHostVisible()) return;
      if (syncHostLightClass()) dirtyThemePaint = true;
      if (dirtyHiddenRender) {
        dirtyHiddenRender = false;
        render();
        return;
      }
      if (repaintPending) flushQuotaUpdate();
      flushDirtyThemePaintIfVisible();
    };
    const onWindowFocus = () => {
      if (disposed || !isBillingHostVisible()) return;
      if (syncHostLightClass()) dirtyThemePaint = true;
      if (dirtyHiddenRender) {
        dirtyHiddenRender = false;
        render();
        return;
      }
      if (repaintPending) {
        flushQuotaUpdate();
      } else if (dirtyPollRender) {
        if (inFlightPrefs.size === 0 && (Date.now() - lastPrefToggleAtMs) >= 1200 && host.clientWidth && s.tab === 'overview' && !s.open && !s.loading && !s.hovering) {
          dirtyPollRender = false;
          render();
        }
      }
      flushDirtyThemePaintIfVisible();
    };
    doc.addEventListener?.('visibilitychange', onVisibilityChange);
    winRef?.addEventListener?.('focus', onWindowFocus);
    function destroy() {
      disposed = true;
      rafCancel(thumbRaf);
      thumbRaf = 0;
      rafCancel(resizeRaf);
      resizeRaf = 0;
      rafCancel(themePaintRaf);
      themePaintRaf = 0;
      rafCancel(dprRaf);
      dprRaf = 0;
      rafCancel(scrollRestoreRaf);
      scrollRestoreRaf = 0;
      detachDprListener();
      paints.forEach(p => p?.cancel?.());
      quotaLedgerCache.clear();
      clearInterval(timer);
      clearTimeout(clickTimer);
      observer.disconnect();
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener?.('visibilitychange', onVisibilityChange);
      winRef?.removeEventListener?.('focus', onWindowFocus);
      winRef?.removeEventListener?.('ag-host-theme-palette-change', onThemePaletteChange);
      mounts.delete(host);
    }
    timer = setInterval(() => {
      if (!isBillingHostVisible()) {
        if (s.tab === 'overview') dirtyPollRender = true;
        return;
      }
      if (inFlightPrefs.size > 0 || (Date.now() - lastPrefToggleAtMs) < 1200) return;
      if (host.clientWidth && s.tab === 'overview' && !s.open && !s.loading && !s.hovering) render();
    }, 30000);
    const flushDirtyThemePaintIfVisible = () => {
      if (!dirtyThemePaint || disposed || !isBillingHostVisible()) return;
      dirtyThemePaint = false;
      paints.forEach(p => p(true));
    };
    const origRefreshQuotaStatus = refreshQuotaStatus;
    const refreshQuotaStatusWithThemeSync = (...args) => {
      flushDirtyThemePaintIfVisible();
      return origRefreshQuotaStatus(...args);
    };
    const origRender = render;
    const renderWithThemeClear = (...args) => {
      dirtyThemePaint = false;
      return origRender(...args);
    };
    mounts.set(host, {
      render: renderWithThemeClear,
      destroy,
      isHostVisible: isBillingHostVisible,
      refreshQuotaStatus: refreshQuotaStatusWithThemeSync,
      flushDirtyThemePaintIfVisible,
      refresh: (refreshOpts = {}) => triggerRefresh(null, refreshOpts),
      hasRefreshHandler: typeof deps.refresh === 'function',
      state: s
    });
    render();
    deps.load?.()?.then?.(() => {
      if (disposed || !host.isConnected || s.loading) return;
      if (!isBillingHostVisible()) {
        repaintPending = true;
        return;
      }
      render();
    });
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
  return { mount, windows, remember, ledger, computeFastCallsSig, family, parts, series, buildUsageHistoryExport, geometry, summarize, observe, spin,
    buildDayBounds, findDayBucket, stamp, monthDay, monthDayTime,
    classifyTier, tierBaseCapacity, resolveWindowRate, ledgerWeeklyCapacity, collectLedgerBalanceSamples,
    refreshQuotaStatus: () => mounts.forEach(m => m.refreshQuotaStatus()),
    dispose: () => [...mounts.values()].forEach(m => m.destroy()) };
}
