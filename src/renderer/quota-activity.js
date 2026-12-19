// Local to the profile. The decimal percentage scale deliberately has no
// dependency on the Token palette editor or its M-unit storage key.
function omQuotaScale(raw) {
  const cuts = raw?.thresholdsPct;
  if (['absolute', 'quantile', 'custom'].includes(raw?.mode) && Array.isArray(cuts) && cuts.length === 3
      && cuts.every((n, i) => Number.isFinite(n) && n > 0 && n <= 100 && (!i || n > cuts[i - 1]))) {
    return { mode: raw.mode, thresholdsPct: cuts.slice() };
  }
  return { mode: 'absolute', thresholdsPct: [5, 15, 25] };
}

function omQuotaScaleForDays(map, cfg) {
  const positive = Object.values(map).map(day => day.totalPp).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  const relative = cfg.mode === 'quantile' && positive.length >= 4;
  const cuts = relative ? [1, 2, 3].map(n => positive[Math.ceil(n * positive.length / 4) - 1]) : cfg.thresholdsPct;
  const level = value => value > 0 ? 1 + cuts.filter(c => relative ? value > c : value >= c).length : 0;
  const [a, b, c] = relative ? cuts.map(n => Number(n.toFixed(6))) : cuts;
  const band = (x, y) => x === y ? '∅ %' : (relative ? '(' : '[') + x + '%, ' + y + '%' + (relative ? ']' : ')');
  return { level, labels: ['0%', (relative ? '≤ ' : '< ') + a + '%', band(a, b), band(b, c), (relative ? '> ' : '≥ ') + c + '%'] };
}

function omCreateQuotaActivity({ doc, wrap, st, renderAll, notifyNavState, createSvgNode }) {
  const key = 'ag_quota_heat_threshold_config_v1';
  let config;
  try { config = JSON.parse(localStorage.getItem(key)); } catch { }
  const prior = st.opts.navState?.activityChart || {};
  const today = omHmParseYmd(st.opts.todayStr || st.data?.todayStr) || new Date();
  const lastDate = omHmFormatYmd(omHmAddDays(today, -2));
  const comparisons = [...new Set(Array.isArray(prior.comparisons) ? prior.comparisons : [])].filter(key => {
    const date = omHmParseYmd(key);
    return date && omHmFormatYmd(date) === key && key <= lastDate;
  }).slice(0, 4);
  const lineMode = prior.lineMode === 'trend' ? 'trend' : 'compare';
  const ids = lineMode === 'trend' ? ['0', '1', '2', '3'] : ['today', 'yesterday', 'mean', ...comparisons];
  const state = {
    metric: st.opts.navState?.activityMetric === 'quota' ? 'quota' : 'tokens',
    pool: st.opts.navState?.activityPool || '', config: omQuotaScale(st.opts.quotaHeatThresholdConfig || config),
    lineMode, dayCount: [7, 14, 30].includes(prior.dayCount) ? prior.dayCount : 7, comparisons,
    hidden: new Set(ids.filter(id => Array.isArray(prior.hidden) && prior.hidden.includes(id))),
    capacityOpen: prior.capacityOpen === true
  };
  const t = (key, vars) => {
    const full = 'quotaActivity.' + key;
    return globalThis.__AG_T_FOR_LANG__?.(st.lang, full, vars) || key;
  };
  const isolate = s => st.lang === 'ar' ? '\u2066' + s + '\u2069' : s;
  const pct = n => Number.isFinite(n) ? isolate(Number(n.toFixed(6)) + '%') : '—';
  const period = i => [t('night'), t('morning'), t('afternoon'), t('evening')][i];
  const times = () => ['00–06', '06–12', '12–18', '18–24'].map(isolate);
  const dayKey = (dt, i) => omHmFormatYmd(omHmAddDays(dt, i));
  const data = () => st.data?.quotaLedger || {};
  const isQuota = () => state.metric === 'quota';
  const availablePools = () => Array.isArray(data().pools) ? data().pools.filter(k => !!data().byPool?.[k]) : [];
  const choosePool = () => {
    const pools = availablePools();
    if (!pools.length) return '';
    if (!pools.includes(state.pool)) {
      state.pool = pools.includes('shared_gemini_main') ? 'shared_gemini_main' : pools[0] || '';
    }
    return state.pool;
  };
  const daily = () => data().byPool?.[state.pool]?.dailyMap || {};
  const isLine = () => st.range === 'day' && st.subviews.day === 'daily_slots_line';
  const value = n => isQuota() ? pct(n) : Number.isFinite(n) ? n.toLocaleString(st.lang) : '—';
  function node(parent, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function button(parent, label, attr, id, pressed, fn) {
    const n = node(parent, 'button', 'om-qa-btn', label);
    n.type = 'button';
    n.setAttribute(attr, id);
    if (pressed != null) n.setAttribute('aria-pressed', String(pressed));
    n.addEventListener('click', fn);
    return n;
  }
  function repaint(selector) {
    notifyNavState();
    renderAll();
    if (selector) wrap.querySelector(selector)?.focus?.({ preventScroll: true });
  }
  function nav() {
    const { lineMode, dayCount, capacityOpen, comparisons, hidden } = state;
    return {
      activityMetric: state.metric, activityPool: state.pool,
      activityChart: { lineMode, dayCount, capacityOpen, comparisons: comparisons.slice(), hidden: [...hidden] }
    };
  }
  function bounds(norm) {
    if (!isQuota()) return norm;
    choosePool();
    const first = Object.keys(daily()).filter(key => key <= norm.todayStr).sort()[0];
    return { ...norm, earliestDate: first || norm.todayStr, hasFirstUse: Boolean(first) };
  }
  function dayWindow(today, first, firstDate) {
    if (!isQuota() || st.range !== 'day' || isLine()) return null;
    const calendar = st.subviews.day === 'daily_2';
    const days = st.subviews.day === 'daily_1' ? 133 : 364;
    const month = today.getMonth();
    const year = today.getFullYear();
    const dateIndex = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
    const periods = calendar ? ((year - firstDate.getFullYear()) * 12 + month - firstDate.getMonth()) / 4
      : (dateIndex(today) - dateIndex(firstDate)) / days;
    // A remount may have navigation state before it has the asynchronous ledger.
    const offset = Math.min(0, Math.max(st.pageOffset, -Math.floor(periods)));
    if (st.data?.quotaLedger) st.pageOffset = offset;
    const winEnd = calendar && offset ? new Date(year, month + offset * 4 + 1, 0) : omHmAddDays(today, days * offset);
    const winStart = calendar ? new Date(year, month + offset * 4 - 3, 1) : omHmAddDays(winEnd, 1 - days);
    return {
      today, todayKey: omHmFormatYmd(today), firstDate, firstStr: first, winStart, winEnd, activeEnd: winEnd,
      canPrev: winStart > firstDate, canNext: offset < 0,
      rangeText: omHmIsolateRtl(omHmFormatDotYmd(winStart) + ' – ' + omHmFormatDotYmd(winEnd), st.lang)
    };
  }
  function header(hdr, winNav, title, firstBadge) {
    if (isQuota()) {
      title.textContent = t('quota');
      firstBadge.hidden = true;
    }
    wrap.setAttribute('data-activity-metric', state.metric);
    const controls = node(hdr, 'div', 'om-qa-tools');
    for (const id of ['tokens', 'quota']) {
      button(controls, t(id), 'data-om-metric', id, state.metric === id, () => {
        if (state.metric === id) return;
        state.metric = id;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-metric="' + id + '"]');
      });
    }
    if (isQuota()) {
      const select = node(controls, 'select', 'om-qa-pool');
      select.setAttribute('data-om-quota-pool', 'true');
      select.setAttribute('aria-label', t('pool'));
      const names = { shared_gemini_main: t('main'), shared_3p_pool: t('third'), shared_gemini_carbon: 'Gemini Carbon', shared_gemini_argon: 'Gemini Argon' };
      for (const k of availablePools()) node(select, 'option', '', names[k] || k).value = k;
      select.value = choosePool();
      if (!select.value) {
        node(select, 'option', '', t('empty'));
        select.disabled = true;
      }
      select.addEventListener('change', () => {
        state.pool = select.value;
        st.pageOffset = st.monthOffset = st.yearOffset = 0;
        repaint('[data-om-quota-pool]');
      });
    }
    if (isLine() || (isQuota() && ['all', 'week'].includes(st.range))) winNav.hidden = true;
  }

  function scaleEditor(parent, scale) {
    const row = node(parent, 'div', 'om-qa-toolbar');
    const legend = node(row, 'div', 'om-qa-tools');
    for (const [i, label] of scale.labels.entries()) {
      const item = node(legend, 'span', 'om-qa-key', label);
      item.style.setProperty('--qa-key', 'var(--om-hm-lvl-' + i + ')');
      item.setAttribute('data-quota-range', String(i));
    }
    const controls = node(row, 'div', 'om-qa-tools');
    const save = (mode, cuts, focus) => {
      state.config = { mode, thresholdsPct: cuts };
      try { localStorage.setItem(key, JSON.stringify(state.config)); } catch { }
      repaint(focus);
    };
    for (const mode of ['absolute', 'quantile', 'custom']) {
      button(controls, t(mode), 'data-quota-scale', mode, state.config.mode === mode, () => {
        const cuts = mode === 'absolute' ? [5, 15, 25] : state.config.thresholdsPct;
        save(mode, cuts, '[data-quota-scale="' + mode + '"]');
      });
    }
    if (state.config.mode !== 'custom') return;
    const form = node(parent, 'div', 'om-qa-tools');
    const inputs = state.config.thresholdsPct.map((cut, i) => {
      const label = node(form, 'label', 'om-qa-key-field', 'L' + (i + 1) + ' / L' + (i + 2));
      const input = node(label, 'input', 'om-qa-number');
      input.type = 'number';
      input.min = '0';
      input.max = '100';
      input.step = 'any';
      input.value = String(cut);
      input.setAttribute('data-quota-cut', String(i));
      node(label, 'span', '', '%');
      return input;
    });
    const apply = () => {
      const numbers = inputs.map(i => Number(i.value));
      const valid = omQuotaScale({ mode: 'custom', thresholdsPct: numbers }).mode === 'custom';
      for (const input of inputs) input.setAttribute('aria-invalid', String(!valid));
      if (valid) save('custom', numbers, '[data-quota-apply]');
      else message.textContent = t('invalid');
    };
    button(form, t('apply'), 'data-quota-apply', 'true', null, apply);
    const message = node(form, 'span', 'om-qa-error');
    message.setAttribute('role', 'alert');
    form.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
  }

  // The profile only fetches the latest 30 days of raw calls upfront.
  // Keep requests scoped to this account/filter, including across teardown.
  const pendingDays = new WeakMap();
  function requestDay(date) {
    const d = data();
    if (typeof d.loadDay !== 'function' || !(date < d.tokenStartDayYmd)) return;
    if (!pendingDays.has(d)) pendingDays.set(d, new Set());
    const requested = pendingDays.get(d);
    if (requested.has(date)) return;
    requested.add(date);
    Promise.resolve().then(() => d.loadDay(date)).then(row => {
      if (st.disposed || data() !== d) return;
      if (!row || row.accountScopeKey !== d.accountScopeKey
          || row.tokenStartDayYmd !== date || row.tokenEndDayYmd !== date) {
        requested.delete(date);
        return;
      }
      d.tokenSlots ||= {};
      d.tokenSlots[date] = row.tokenSlots?.[date] || [0, 0, 0, 0];
      for (const pool of availablePools()) {
        const day = d.byPool[pool].dailyMap?.[date];
        const split = row.byPool?.[pool]?.dailyMap?.[date]?.subagentTokenSharePct;
        if (day && Number.isFinite(split)) day.subagentTokenSharePct = split;
      }
      if (isLine() && !isQuota() && state.lineMode === 'compare' && state.comparisons.includes(date)) {
        renderAll();
      } else if (st.selectedDate === date) {
        // Keep the calendar, the keyboard focus and any newer preview in place.
        const card = wrap.querySelector('[data-quota-detail="' + date + '"]');
        if (card) fillDetail(card, date);
      }
    }).catch(() => { requested.delete(date); });
  }
  function slots(date) {
    const d = data();
    if (!isQuota()) {
      const idle = date >= d.tokenStartDayYmd && date <= d.tokenEndDayYmd ? 0 : null;
      const now = new Date();
      const current = date === omHmFormatYmd(now) ? Math.floor(now.getHours() / 6) : 3;
      return Array.from({ length: 4 }, (_, i) => {
        const n = d.tokenSlots?.[date]?.[i] ?? idle;
        return i > current && !(n > 0) ? null : n;
      });
    }
    const day = daily()[date];
    return Array.from({ length: 4 }, (_, i) => {
      const slot = day?.slots?.find(s => s.slotIdx === i);
      return slot && (slot.samples > 0 || slot.estimated || slot.pp > 0) && Number.isFinite(slot.pp) ? slot.pp : null;
    });
  }
  function detail(parent, date, selected = true) {
    if (selected && (!isQuota() || daily()[date])) requestDay(date);
    const card = node(parent, 'section', 'om-qa-detail');
    card.setAttribute('data-quota-detail', date);
    fillDetail(card, date);
  }
  function fillDetail(card, date) {
    card.replaceChildren();
    const week = isQuota();
    const day = week ? daily()[date] : null;
    const vals = slots(date);
    const ranges = times();
    if (!week && data().activeOnly) node(card, 'div', 'om-qa-note', t('activeOnly'));
    const head = node(card, 'div', 'om-qa-tools');
    node(head, 'strong', '', date);
    const amount = week ? day?.totalPp : vals.some(Number.isFinite) ? vals.reduce((sum, v) => sum + (v || 0), 0) : null;
    node(head, 'strong', '', value(amount));
    if (day?.estimated) node(head, 'span', 'om-qa-note', t('estimated')).setAttribute('data-quota-estimated', 'true');
    if (day?.resetCrossed) node(head, 'span', 'om-qa-note', t('reset')).setAttribute('data-quota-reset', 'true');
    const peak = Math.max(0, ...vals);
    const list = node(card, 'div', 'om-qa-slots');
    vals.forEach((v, i) => {
      const slot = node(list, 'div', 'om-qa-slot');
      slot.setAttribute('data-quota-slot', String(i));
      node(slot, 'span', '', period(i) + ' ' + ranges[i]);
      const meta = day?.slots?.find(s => s.slotIdx === i);
      node(slot, 'strong', '', (meta?.estimated ? '≈ ' : '') + value(v) + (meta?.resetCrossed ? ' · ' + t('reset') : ''));
      const track = node(slot, 'div', 'om-qa-track');
      node(track, 'i').style.width = (peak && v ? v * 100 / peak : 0) + '%';
    });
    if (!vals.some(Number.isFinite)) node(card, 'span', 'om-qa-note', t('missing'));
    if (Number.isFinite(day?.subagentTokenSharePct)) {
      const sub = day.subagentTokenSharePct;
      const label = t('split') + ' · ' + t('primary') + ' ' + pct(100 - sub) + ' · ' + t('child') + ' ' + pct(sub);
      node(card, 'div', 'om-qa-note', label).setAttribute('data-quota-share', 'true');
    }
  }

  function heatmap(parent, view, win, colors) {
    // A clock change may leave future rows in storage. Keep them out of
    // both the visible cells and the sample used to compute the legend.
    const map = Object.fromEntries(Object.entries(daily()).filter(([day]) => day <= win.todayKey));
    const scale = omQuotaScaleForDays(map, state.config);
    const panel = node(parent, 'div', 'om-qa-heat');
    panel.setAttribute('data-om-v-active-subview', view);
    panel.setAttribute('dir', 'ltr');
    const cells = new Map();
    const inspector = node(null, 'div', 'om-qa-inspector');
    function show(dk, selected = false) {
      inspector.replaceChildren();
      if (dk) detail(inspector, dk, selected);
    }
    function select(dk) {
      st.selectedDate = dk;
      cells.forEach((cell, date) => cell.setAttribute('aria-pressed', String(dk === date)));
      show(dk, true);
      st.opts.onSelectDate?.(dk, dk ? map[dk] || null : null);
    }
    st.syncSelectionInPlace = select;
    const bind = (cell, dk) => {
      cell.title = dk + ' · ' + (map[dk] ? pct(map[dk].totalPp) : t('missing'));
      cell.setAttribute('aria-label', cell.title);
      cell.addEventListener('mouseenter', () => show(dk));
      cell.addEventListener('mouseleave', () => show(st.selectedDate));
      cell.addEventListener('focus', () => show(dk));
      cell.addEventListener('blur', () => show(st.selectedDate));
      cell.addEventListener('click', () => select(dk === st.selectedDate ? null : dk));
    };
    const cellFor = (box, dt, calendar) => {
      const dk = omHmFormatYmd(dt);
      const record = map[dk];
      const level = scale.level(record?.totalPp);
      const cell = node(box, 'button', 'om-qa-cell', calendar ? String(dt.getDate()) : '');
      cell.type = 'button';
      cell.tabIndex = -1;
      cell.setAttribute('data-date', dk);
      cell.setAttribute('data-om-hm-cell', 'true');
      cell.setAttribute('data-level', level);
      cell.setAttribute('data-observed', Boolean(record));
      cell.setAttribute('aria-pressed', String(st.selectedDate === dk));
      cell.setAttribute('data-heat-color', colors[level]);
      if (record) {
        cell.style.backgroundColor = colors[level];
        if (calendar) cell.style.color = omQuotaCellText(colors[level]);
      }
      if (dk > win.todayKey) cell.disabled = true;
      else bind(cell, dk);
      cells.set(dk, cell);
      return cell;
    };
    if (view === 'daily_2') {
      const months = node(panel, 'div', 'om-qa-months');
      for (let m = -3; m <= 0; m++) {
        const dt = new Date(win.activeEnd.getFullYear(), win.activeEnd.getMonth() + m, 1);
        const month = omHmFormatYmd(dt).slice(0, 7);
        const card = node(months, 'div', 'om-qa-month');
        const days = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
        const totals = Object.keys(map).filter(d => d.startsWith(month) && d <= win.todayKey && Number.isFinite(map[d]?.totalPp))
          .map(d => map[d]);
        const title = node(card, 'div', 'om-qa-toolbar');
        node(title, 'strong', '', month);
        const approx = totals.some(day => day.estimated) ? '≈ ' : '';
        node(title, 'span', '', totals.length ? approx + pct(totals.reduce((n, day) => n + day.totalPp, 0)) : '—')
          .setAttribute('data-qa-month-total', month);
        const grid = node(card, 'div', 'om-qa-month-grid');
        for (let i = 0; i < 7; i++) {
          const monday = new Date(2024, 0, 1 + i);
          node(grid, 'span', '', monday.toLocaleDateString(st.lang, { weekday: 'narrow' }));
        }
        for (let i = 1; i < omHmGetIsoWeekday(dt); i++) node(grid, 'span');
        for (let i = 0; i < days; i++) cellFor(grid, omHmAddDays(dt, i), true);
      }
    } else {
      const compact = view === 'daily_1';
      const count = compact ? 19 : 52;
      const first = win.winStart;
      const axis = node(panel, 'div', 'om-qa-month-axis');
      axis.setAttribute('aria-hidden', 'true');
      axis.style.setProperty('--qa-count', count);
      for (let col = 0; col < count;) {
        const dt = omHmAddDays(first, col * 7);
        let end = col + 1;
        while (end < count && omHmAddDays(first, end * 7).getMonth() === dt.getMonth()) end++;
        if (end - col >= 2) {
          const name = dt.toLocaleDateString(st.lang, { month: 'short' });
          node(axis, 'span', '', name).style.gridColumn = (col + 1) + ' / span ' + (end - col);
        }
        col = end;
      }
      const grid = node(panel, 'div', 'om-qa-grid');
      grid.setAttribute('data-om-hm-grid', 'true');
      grid.setAttribute('data-col-count', count);
      grid.style.setProperty('--qa-count', count);
      for (let i = 0; i < count * 7; i++) cellFor(grid, omHmAddDays(first, i), false);
      if (compact) {
        const bars = node(panel, 'div', 'om-qa-bars');
        const max = Math.max(.01, ...Array.from(cells.keys(), k => map[k]?.totalPp || 0));
        for (const dk of cells.keys()) {
          const bar = node(bars, 'button', 'om-qa-bar');
          bar.type = 'button';
          bar.tabIndex = -1;
          bar.setAttribute('data-om-quota-bar', dk);
          const pp = map[dk]?.totalPp || 0;
          const fill = node(bar, 'span');
          fill.style.height = pp * 100 / max + '%';
          fill.style.backgroundColor = colors[scale.level(pp)];
          bind(bar, dk);
        }
      }
    }
    const focusable = [...cells.values()].filter(c => !c.disabled);
    let current = cells.get(st.selectedDate);
    if (!current || current.disabled) current = focusable.at(-1);
    if (current) current.tabIndex = 0;
    const moves = view === 'daily_2'
      ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
      : { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    focusable.forEach((cell, i) => {
      cell.addEventListener('focus', () => {
        current.tabIndex = -1;
        cell.tabIndex = 0;
        current = cell;
      });
      cell.addEventListener('keydown', e => {
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? focusable.length - 1 : i + moves[e.key];
        if (focusable[next]) {
          e.preventDefault();
          focusable[next].focus();
        }
      });
    });
    scaleEditor(parent, scale);
    if (!Object.keys(map).length) node(parent, 'p', 'om-qa-note', t('empty'));
    parent.appendChild(inspector);
    show(st.selectedDate, true);
  }


  function aggregate(parent, win) {
    const range = st.range;
    const rows = new Map();
    for (const [key, day] of Object.entries(daily()).sort(([a], [b]) => b.localeCompare(a))) {
      const dt = omHmParseYmd(key);
      if (!dt || key > win.todayKey || !Number.isFinite(day.totalPp)) continue;
      if (range === 'year' && dt.getFullYear() !== win.targetYear) continue;
      if (range === 'month' && (dt.getFullYear() !== win.targetYear || dt.getMonth() !== win.targetMonth)) continue;
      const label = range === 'week' ? dayKey(dt, 1 - omHmGetIsoWeekday(dt))
        : range === 'year' ? key.slice(0, 7) : range === 'all' ? key.slice(0, 4) : key;
      if (!rows.has(label)) rows.set(label, { total: 0, estimated: false, reset: false });
      const group = rows.get(label);
      group.total += day.totalPp;
      group.estimated ||= day.estimated;
      group.reset ||= day.resetCrossed;
    }
    const panel = node(parent, 'div', 'om-qa-aggregate');
    panel.setAttribute('data-qa-period', range);
    if (!rows.size) return node(panel, 'p', 'om-qa-note', t('empty'));
    const values = [...rows.values()];
    const peak = Math.max(.01, ...values.map(r => r.total));
    const approx = values.some(item => item.estimated) ? '≈ ' : '';
    node(panel, 'strong', '', t('total') + ' · ' + approx + pct(values.reduce((s, v) => s + v.total, 0)))
      .setAttribute('data-qa-period-total', 'true');
    for (const [key, item] of rows) {
      const line = node(panel, 'div', 'om-qa-period');
      node(line, 'span', '', key);
      const track = node(line, 'div', 'om-qa-track');
      node(track, 'i').style.width = (item.total * 100 / peak) + '%';
      node(line, 'span', '', (item.estimated ? '≈ ' : '') + pct(item.total) + (item.reset ? ' · ' + t('reset') : ''));
    }
  }

  function seriesFor(today) {
    const ranges = times();
    if (state.lineMode === 'trend') {
      const dates = Array.from({ length: state.dayCount }, (_, i) => dayKey(today, i + 1 - state.dayCount));
      const records = dates.map(slots);
      return {
        labels: dates,
        lines: ranges.map((time, i) => ({ id: String(i), label: period(i) + ' ' + time, points: records.map(r => r[i]) }))
      };
    }
    if (!isQuota()) state.comparisons.forEach(requestDay);
    const days = Array.from({ length: 7 }, (_, i) => slots(dayKey(today, -i)));
    const means = ranges.map((_, i) => {
      const values = days.map(d => d[i]).filter(Number.isFinite);
      return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null;
    });
    return {
      labels: ranges,
      lines: [
        { id: 'today', label: t('today'), points: days[0] },
        { id: 'yesterday', label: t('yesterday'), points: days[1] },
        { id: 'mean', label: t('average'), points: means },
        ...state.comparisons.map(key => ({ id: key, label: key, points: slots(key) }))
      ]
    };
  }

  function drawLines(parent, win, isLight) {
    const trend = state.lineMode === 'trend';
    const controls = node(parent, 'div', 'om-qa-toolbar');
    const modes = node(controls, 'div', 'om-qa-tools');
    const changeMode = mode => {
      state.lineMode = mode;
      state.hidden = new Set(mode === 'compare' ? state.comparisons.slice(1) : []);
      repaint('[data-qa-mode="' + mode + '"]');
    };
    for (const mode of ['compare', 'trend']) {
      button(modes, t(mode), 'data-qa-mode', mode, state.lineMode === mode, () => changeMode(mode));
    }
    const { labels, lines } = seriesFor(win.today);
    const active = lines.filter(line => !state.hidden.has(line.id)).slice(0, 4);
    const actions = node(controls, 'div', 'om-qa-tools');
    if (trend) {
      for (const n of [7, 14, 30]) button(actions, String(n) + 'D', 'data-qa-span', n, n === state.dayCount, () => {
        state.dayCount = n;
        repaint('[data-qa-span="' + n + '"]');
      });
    } else {
      const date = node(actions, 'input', 'om-qa-date');
      date.type = 'date';
      date.max = dayKey(win.today, -2);
      date.value = date.max;
      date.setAttribute('data-qa-compare-date', 'true');
      date.setAttribute('aria-label', t('addDate'));
      const add = button(actions, t('addDate'), 'data-qa-add-date', 'true', null, () => {
        if (!/^\d{4}-\d\d-\d\d$/.test(date.value) || date.value > date.max) return;
        if (state.comparisons.includes(date.value)) return;
        state.comparisons.push(date.value);
        repaint('[data-qa-compare-date]');
      });
      add.disabled = active.length >= 4 || state.comparisons.length >= 4;
      if (add.disabled) node(actions, 'span', 'om-qa-note', t('limit'));
    }

    const ink = ['fresh', 'cacheWrite', 'cache', 'thinking'].map(key =>
      globalThis.__AGChartPalette?.getVizToken(key, 'strong', isLight) || 'currentColor');
    const legend = node(parent, 'div', 'om-qa-tools');
    lines.forEach((line, i) => {
      const enabled = active.includes(line);
      const toggle = button(legend, line.label, 'data-qa-toggle', line.id, enabled, () => {
        if (enabled) state.hidden.add(line.id);
        else state.hidden.delete(line.id);
        repaint('[data-qa-toggle="' + line.id + '"]');
      });
      toggle.disabled = !enabled && active.length >= 4;
      toggle.style.setProperty('--qa-key', ink[trend ? i : active.indexOf(line)] || 'currentColor');
      if (state.comparisons.includes(line.id)) {
        button(legend, '×', 'data-qa-remove', line.id, null, () => {
          state.comparisons = state.comparisons.filter(date => date !== line.id);
          state.hidden.delete(line.id);
          repaint('[data-qa-compare-date]');
        }).setAttribute('aria-label', t('remove') + ' ' + line.id);
      }
    });
    const all = active.flatMap(line => line.points).filter(Number.isFinite);
    if (!all.length) {
      const message = node(parent, 'p', 'om-qa-note', !active.length ? t('select') : isQuota() ? t('empty') : t('missing'));
      message.setAttribute('data-qa-empty', 'true');
      return;
    }
    const max = Math.max(...all, isQuota() ? 1 : 10);
    const unit = 10 ** Math.floor(Math.log10(max));
    const tick = Math.ceil(2.5 * max / unit) * unit / 10;
    const top = 4 * tick;
    const width = Math.max(360, Math.min(1320, Math.round(wrap.getBoundingClientRect?.().width || 800)));
    const left = 68;
    const right = width - 32;
    const step = (right - left) / (labels.length - 1);
    const x = idx => left + idx * step;
    const y = v => 199 - 178 * v / top;
    const svgNode = (parent, tag, attrs, text) => {
      const n = createSvgNode(tag);
      for (const [name, value] of Object.entries(attrs)) n.setAttribute(name, value);
      if (text != null) n.textContent = text;
      parent.appendChild(n);
      return n;
    };
    const svg = svgNode(parent, 'svg', {
      viewBox: '0 0 ' + width + ' 235', class: 'om-qa-chart', role: 'group',
      'aria-label': t(state.lineMode) + ' · ' + t(state.metric), 'data-qa-chart': state.lineMode
    });
    for (let i = 0; i <= 4; i++) {
      const v = i * top / 4;
      svgNode(svg, 'line', { x1: left, x2: right, y1: y(v), y2: y(v), stroke: 'var(--om-hm-border)' });
      svgNode(svg, 'text', { x: left - 10, y: y(v) + 4, 'text-anchor': 'end' }, isQuota() ? pct(v) : omHmShortTok(v));
    }
    const every = Math.max(1, Math.ceil(49 / step));
    labels.forEach((key, i) => {
      if (trend && i !== labels.length - 1 && (i % every || labels.length - 1 - i < every)) return;
      svgNode(svg, 'text', { x: x(i), y: 223, 'text-anchor': 'middle' }, trend ? key.slice(5) : key);
    });

    // Separate subpaths preserve gaps. A measured zero still has a point.
    active.forEach((line, idx) => {
      const stroke = ink[trend ? Number(line.id) : idx];
      const parts = [];
      let run = [];
      const flush = () => {
        if (run.length) parts.push(omHmMonotoneSplinePath(run));
        run = [];
      };
      for (let i = 0; i < line.points.length; i++) {
        const n = line.points[i];
        if (!Number.isFinite(n)) { flush(); continue; }
        const point = { x: x(i), y: y(n) };
        run.push(point);
        svgNode(svg, 'circle', {
          cx: point.x, cy: point.y, r: line.id === 'today' ? 4 : 3, fill: stroke, 'data-qa-point': line.id
        });
      }
      flush();
      if (parts.length) svgNode(svg, 'path', {
        d: parts.join(' '), stroke, fill: 'none', 'data-qa-line': line.id,
        'stroke-width': line.id === 'today' ? 3 : 2, 'stroke-linecap': 'round',
        'stroke-dasharray': line.id === 'yesterday' ? '7 5' : line.id === 'mean' ? '2 4' : 'none',
        opacity: line.id === 'mean' ? .7 : 1
      });
    });

    const cross = svgNode(svg, 'line', {
      y1: 12, y2: 207, stroke: 'currentColor', 'stroke-dasharray': '3 3', 'pointer-events': 'none'
    });
    const readout = node(parent, 'div', 'om-qa-readout');
    readout.setAttribute('role', 'status');
    readout.setAttribute('aria-atomic', 'true');
    const last = labels.length - 1;
    const targets = [];
    const inspect = i => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      readout.replaceChildren();
      node(readout, 'strong', '', labels[i]);
      let total = null;
      for (const line of trend ? lines : active) {
        const n = line.points[i];
        if (Number.isFinite(n)) total = (total || 0) + n;
        const text = line.label + ' · ' + value(n);
        node(readout, 'span', '', text).setAttribute('data-qa-reading', line.id);
      }
      if (trend) {
        node(readout, 'strong', '', t('total') + ' · ' + value(total)).setAttribute('data-qa-total', i);
        const day = isQuota() ? daily()[labels[i]] : null;
        if (day?.estimated) node(readout, 'span', 'om-qa-note', t('estimated'));
        if (day?.resetCrossed) node(readout, 'span', 'om-qa-note', t('reset'));
      }
    };
    const start = trend ? last : 0;
    labels.forEach((label, i) => {
      const half = Math.min(step / 2, 18);
      const target = svgNode(svg, 'rect', {
        x: x(i) - (i ? step / 2 : half), y: 10, height: 197,
        width: i === 0 || i === last ? half + step / 2 : step,
        fill: 'transparent', tabindex: i === start ? 0 : -1,
        'aria-label': label, 'data-qa-inspect': i
      });
      targets.push(target);
      for (const event of ['mouseenter', 'click', 'focus']) target.addEventListener(event, () => inspect(i));
      target.addEventListener('keydown', event => {
        const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }[event.key];
        if (!targets[next]) return;
        event.preventDefault();
        for (const t of targets) t.setAttribute('tabindex', t === targets[next] ? 0 : -1);
        targets[next].focus();
      });
    });
    inspect(start);
  }

  function capacity(parent) {
    const c = data().byPool?.[state.pool]?.weeklyCapacity;
    if (!c) return;
    const format = (n, approximate = false) => Number.isFinite(n)
      ? isolate(n.toLocaleString(st.lang, approximate ? { maximumSignificantDigits: 3 } : {})) : '—';
    const points = n => Number.isFinite(n) ? isolate(n.toLocaleString(st.lang, { maximumFractionDigits: 6 })) : '—';
    const box = node(parent, 'details', 'om-qa-capacity');
    box.setAttribute('data-qa-capacity', state.pool);
    box.open = !!state.capacityOpen;
    box.addEventListener('toggle', () => {
      if (state.capacityOpen === box.open || wrap.querySelector('[data-qa-capacity]') !== box) return;
      state.capacityOpen = box.open;
      notifyNavState();
    });
    const unit = ' ' + (globalThis.__AG_T_FOR_LANG__?.(st.lang, 'composer.daily.rowTokens') || 'Token');
    const title = node(box, 'summary', '', t('capacity'));
    const available = Number.isFinite(c.approxTotalTokens) && c.approxTotalTokens > 0;
    if (available) {
      node(title, 'strong', '', ' ≈ ' + format(c.approxTotalTokens, true) + unit).setAttribute('data-qa-capacity-total', 'true');
    } else {
      node(title, 'span', 'om-qa-note', t('insufficient')).setAttribute('data-qa-insufficient', 'true');
    }
    if (c.unmatchedPp > 0) {
      node(title, 'span', 'om-qa-note', t('unmatched', { pp: points(c.unmatchedPp) })).setAttribute('data-qa-excluded', 'true');
    }
    const end = c.endDayYmd || c.priceDate;
    if (c.startDayYmd && end) {
      node(title, 'span', 'om-qa-note', isolate(c.startDayYmd + ' – ' + end) + ' · ' + t('sample', {
        count: format(c.intervals), pp: points(c.matchedPp), tokens: format(c.matchedTokens)
      })).setAttribute('data-qa-sample', 'true');
    }
    if (c.priorIntervals > 0) {
      node(title, 'span', 'om-qa-note', t('prior', { count: format(c.priorIntervals) }))
        .setAttribute('data-qa-prior', c.priorIntervals);
    }
    if (!available) {
      node(box, 'p', 'om-qa-note', t('capacityCaveat'));
      return;
    }
    node(box, 'div', 'om-qa-rate', t('perPoint', { tokens: format(c.tokensPerPp, true) }));
    const names = {
      'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
      'gemini-4-neon': 'Gemini 4 Neon', 'gemini-4-argon': 'Gemini 4 Argon', 'gemini-4-carbon': 'Gemini 4 Carbon',
      'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5'
    };
    if (c.models?.length) {
      // Coverage is a ratio. The sum of the declines can span multiple weeks.
      const observed = c.matchedPp + (c.unmatchedPp || 0);
      const coverage = Number.isFinite(observed) && observed > 0 && Number.isFinite(c.pricedPp)
        && c.pricedPp >= 0 && c.pricedPp <= observed + 1e-9 ? Math.round(1000 * c.pricedPp / observed) / 10 : null;
      node(box, 'div', 'om-qa-note', t('equivalent', { pp: pct(coverage), date: isolate(c.priceDate) }))
        .setAttribute('data-qa-coverage', coverage ?? '');
      const grid = node(box, 'div', 'om-qa-models');
      for (const row of c.models) {
        const cell = node(grid, 'div', 'om-qa-model');
        node(cell, 'bdi', '', names[row.modelKey] || row.modelKey);
        const value = node(cell, 'strong', '', '≈ ' + format(row.equivalentTokens, true) + unit);
        value.setAttribute('data-qa-equiv', row.modelKey);
      }
    } else {
      node(box, 'div', 'om-qa-note', t('unpriced'));
    }
    node(parent, 'p', 'om-qa-note', t('capacityCaveat')).setAttribute('data-qa-caveat', 'true');
  }

  function render(parent, view, win, colors, isLight) {
    if (!isQuota() && !isLine()) return false;
    st.syncSelectionInPlace = null;
    st.onMonthSelectionChange = null;
    const shell = node(parent, 'div', 'om-qa');
    if (data().activeOnly) node(shell, 'div', 'om-qa-note', t('activeOnly')).setAttribute('data-qa-active-only', 'true');
    if (isQuota() && data().tokenSource && data().tokenSource !== 'all') node(shell, 'div', 'om-qa-note', t('allSources'));
    if (isLine()) drawLines(shell, win, isLight);
    else if (st.range === 'day') heatmap(shell, view, win, colors);
    else aggregate(shell, win);
    if (isQuota() && (st.range !== 'day' || view === 'daily_2') && Object.keys(daily()).length) {
      node(shell, 'p', 'om-qa-note', t('accrual')).setAttribute('data-qa-accrual', 'true');
    }
    if (isQuota()) capacity(shell);
    return true;
  }

  return { header, bounds, nav, render, isQuota, isLine, detail, dayWindow };
}

function omQuotaCellText(color) {
  const match = /^#([\da-f]{6})$/i.exec(color);
  if (!match) return 'var(--om-hm-text)';
  const channels = match[1].match(/../g).map(h => {
    const s = parseInt(h, 16) / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722 > .179 ? '#000' : '#fff';
}

function omQuotaActivityStyles() {
  return `
    .om-hm-wrap [hidden].om-hm-win-nav, .om-hm-wrap [hidden].om-hm-first-badge { display:none !important }
    .om-qa { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; color:var(--om-hm-text); font-size:12px; font-variant-numeric:tabular-nums }
    .om-qa-tools, .om-qa-toolbar, .om-qa-readout, .om-qa-key-field, .om-qa-key {
      display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0
    }
    .om-qa-toolbar { justify-content:space-between; gap:8px }
    .om-qa-btn, .om-qa-date, .om-qa-number, .om-qa-pool {
      appearance:auto; box-sizing:border-box; font:inherit; font-size:12px; color:var(--om-hm-text); line-height:1.35;
      border:1px solid var(--om-hm-border); border-radius:7px; background:var(--om-hm-surface); min-height:28px;
      max-width:100%; padding:4px 8px; cursor:pointer
    }
    .om-qa-number { width:75px }
    .om-qa-date, .om-qa-number { cursor:text }
    .om-qa-pool option { background:var(--card,#1c1c21) }
    .om-hm-wrap[data-theme=light] .om-qa-pool option { background:var(--card,#fff) }
    .om-qa-btn[aria-pressed=true] {
      font-weight:550; border-color:var(--om-hm-accent);
      background:color-mix(in srgb,var(--om-hm-accent) 13%,var(--om-hm-surface))
    }
    .om-qa-btn:not(:disabled):hover, .om-qa-pool:hover { border-color:var(--om-hm-text) }
    .om-qa-btn:disabled, .om-qa-pool:disabled { opacity:.62; cursor:default }
    .om-qa-btn[data-qa-toggle]::before, .om-qa-key::before {
      display:inline-block; content:''; width:10px; height:10px; border-radius:3px;
      background:var(--qa-key); box-shadow:0 0 0 1px var(--om-hm-border)
    }
    .om-qa-btn[data-qa-toggle]::before { margin-inline-end:6px; border-radius:50% }
    .om-qa-btn[data-qa-toggle][aria-pressed=false]::before { background:transparent; box-shadow:0 0 0 1px currentColor }
    .om-qa strong { font-weight:550 }
    .om-qa-key { gap:4px; font-size:11px; direction:ltr; unicode-bidi:isolate }
    .om-qa-key + .om-qa-key { margin-inline-start:4px }
    .om-qa-grid, .om-qa-month-grid, .om-qa-months, .om-qa-slots, .om-qa-bars { display:grid; gap:4px }
    .om-qa-heat { overflow-x:auto; padding:4px; scrollbar-width:thin }
    .om-qa-month-axis { display:grid; grid-template-columns:repeat(var(--qa-count),minmax(8px,1fr)); gap:3px;
      font-size:11px; color:var(--om-hm-muted); margin-bottom:4px }
    .om-qa-month-axis span { white-space:nowrap; overflow:hidden }
    .om-qa-grid {
      grid-template-columns:repeat(var(--qa-count),minmax(8px,1fr));
      grid-template-rows:repeat(7,minmax(10px,auto)); grid-auto-flow:column; gap:3px
    }
    .om-qa-cell, .om-qa-bar {
      appearance:none; padding:0; margin:0; border:0; border-radius:3px; background:none;
      color:var(--om-hm-muted); font:inherit; cursor:pointer; box-sizing:border-box;
      height:100%; width:100%; min-width:0
    }
    .om-qa-cell { aspect-ratio:1; max-height:22px; min-height:10px; overflow:hidden }
    .om-qa-cell[data-observed=false] { border:1px dashed var(--om-hm-border) }
    .om-qa-cell:disabled { opacity:.4; cursor:default }
    .om-qa-cell[aria-pressed=true], .om-qa-cell:not(:disabled):hover { outline:1px solid var(--om-hm-text); outline-offset:1px }
    .om-qa :focus-visible, .om-qa-tools :focus-visible {
      outline:2px solid var(--om-hm-text); outline-offset:2px; position:relative; z-index:1
    }
    .om-qa-bars { grid-template-columns:repeat(133,minmax(1px,1fr)); gap:1px; margin-top:10px; height:62px; border-bottom:1px solid var(--om-hm-border) }
    .om-qa-bar { display:flex; align-items:end }
    .om-qa-bar span { width:100%; border-radius:2px 2px 0 0 }
    .om-qa-months { grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr)); gap:12px }
    .om-qa-month, .om-qa-detail, .om-qa-readout {
      border:1px solid var(--om-hm-border); border-radius:10px; padding:12px; background:var(--om-hm-surface)
    }
    .om-qa-month-grid { grid-template-columns:repeat(7,minmax(0,1fr)); font-size:11px; text-align:center; margin-top:8px }
    .om-qa-month-grid .om-qa-cell { min-height:21px; max-height:30px }
    .om-qa-month-grid .om-qa-cell[data-observed=true] { font-weight:550 }
    .om-qa-detail, .om-qa-aggregate, .om-qa-slot { display:grid; gap:10px }
    .om-qa-slots { grid-template-columns:repeat(auto-fit,minmax(min(100%,136px),1fr)); gap:12px }
    .om-qa-slot { gap:5px; overflow-wrap:anywhere }
    .om-qa-readout { gap:8px 16px }
    .om-qa-track { width:100%; height:5px; border-radius:4px; background:var(--om-hm-border); overflow:hidden }
    .om-qa-track i { display:block; height:100%; border-radius:inherit; background:var(--om-hm-accent) }
    .om-qa-chart { display:block; width:100%; height:auto; max-height:360px; overflow:visible; direction:ltr }
    .om-qa-chart text { font:inherit; font-size:11px; fill:var(--om-hm-text) }
    .om-qa-chart rect { cursor:crosshair; touch-action:pan-y }
    .om-qa-aggregate { max-height:430px; overflow:auto; padding:4px }
    .om-qa-period { display:grid; grid-template-columns:6.5em 1fr minmax(4em,auto); align-items:center; gap:10px }
    .om-qa-capacity { padding:10px 0 2px; border-top:1px solid var(--om-hm-border); overflow-wrap:anywhere; line-height:1.5 }
    .om-qa-capacity > summary { cursor:pointer; color:var(--om-hm-text); width:fit-content; max-width:100% }
    .om-qa-capacity > summary:focus-visible { outline:2px solid var(--om-hm-accent); outline-offset:2px }
    .om-qa-capacity > summary strong { margin-inline-start:6px }
    .om-qa-capacity > summary .om-qa-note { display:block; margin-top:3px }
    .om-qa-capacity[open] > summary, .om-qa-rate { margin-bottom:5px }
    .om-qa-rate { margin-top:4px }
    .om-qa-models { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr)); gap:8px; margin:8px 0 }
    .om-qa-model { display:grid; gap:2px; padding:8px 12px; border-radius:7px; background:var(--om-hm-surface); border:1px solid var(--om-hm-border) }
    .om-qa-model strong { font-size:14px; direction:ltr; unicode-bidi:isolate; text-align:match-parent }
    .om-qa-note { font-size:12px; color:var(--om-hm-muted); line-height:1.5; margin:0 }
    .om-qa-error { color:var(--om-hm-text); font-weight:550 }
    .om-qa-number[aria-invalid=true] { border:2px solid currentColor }
    @media (forced-colors:active) {
      .om-qa-cell[data-observed=true], .om-qa-btn[aria-pressed=true] { border:2px solid Highlight }
      .om-qa-chart path, .om-qa-chart circle { stroke:CanvasText }
    }
  `;
}
