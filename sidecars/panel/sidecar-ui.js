(function () {
  'use strict';

  const els = {
    subtitle: document.getElementById('ag-sc-subtitle'),
    modePill: document.getElementById('ag-sc-mode-pill'),
    refreshBtn: document.getElementById('ag-sc-refresh-btn'),
    banner: document.getElementById('ag-sc-banner'),
    migrationBanner: document.getElementById('ag-sc-migration-banner'),
    ctxModel: document.getElementById('ag-sc-ctx-model'),
    ctxPct: document.getElementById('ag-sc-ctx-pct'),
    ctxRatio: document.getElementById('ag-sc-ctx-ratio'),
    ctxBar: document.getElementById('ag-sc-ctx-bar'),
    ctxLegend: document.getElementById('ag-sc-ctx-legend'),
    planTag: document.getElementById('ag-sc-plan-tag'),
    quotaRows: document.getElementById('ag-sc-quota-rows'),
    accCount: document.getElementById('ag-sc-acc-count'),
    accList: document.getElementById('ag-sc-acc-list'),
    versionTag: document.getElementById('ag-sc-version-tag'),
    dualDesc: document.getElementById('ag-sc-dual-desc'),
    toggleDualBtn: document.getElementById('ag-sc-toggle-dual'),
    proxyDesc: document.getElementById('ag-sc-proxy-desc'),
    toggleProxyBtn: document.getElementById('ag-sc-toggle-proxy'),
    proxyUrlInput: document.getElementById('ag-sc-proxy-url'),
    saveProxyBtn: document.getElementById('ag-sc-save-proxy'),
    ccDesc: document.getElementById('ag-sc-cc-desc'),
    toggleCcBtn: document.getElementById('ag-sc-toggle-cc'),
    ccLimitInput: document.getElementById('ag-sc-cc-limit'),
    saveCcBtn: document.getElementById('ag-sc-save-cc'),
    syncShortcutBtn: document.getElementById('ag-sc-sync-shortcut'),
    relaunchBtn: document.getElementById('ag-sc-relaunch-btn'),
    toast: document.getElementById('ag-sc-toast')
  };

  const DEFAULT_CC_OVERRIDE_SPEC = 'dynamic';
  let latestSnapshot = null;
  let toastTimer = null;
  let activeI18n = {};
  let activeLang = 'zh-CN';

  function st(key, vars = null, fallback = '') {
    let text = Object.prototype.hasOwnProperty.call(activeI18n, key) ? activeI18n[key] : (fallback || key);
    if (vars && typeof vars === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return String(text);
  }

  function applyStaticSidecarI18n(snap) {
    if (snap && snap.i18n && typeof snap.i18n === 'object') {
      activeI18n = snap.i18n;
    }
    if (snap && snap.panelLanguage) {
      activeLang = String(snap.panelLanguage);
      document.documentElement.lang = activeLang;
      document.documentElement.dir = snap.isRtl ? 'rtl' : 'ltr';
    }
    for (const node of document.querySelectorAll('[data-i18n]')) {
      const k = node.getAttribute('data-i18n');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.textContent = st(k);
    }
    for (const node of document.querySelectorAll('[data-i18n-title]')) {
      const k = node.getAttribute('data-i18n-title');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.setAttribute('title', st(k));
    }
    for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
      const k = node.getAttribute('data-i18n-placeholder');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.setAttribute('placeholder', st(k));
    }
  }

  function getSidecarToken() {
    try {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.token === 'string' && injected.token) return injected.token;
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('token') || '';
    } catch {
      return '';
    }
  }

  function getConversationId() {
    try {
      if (window.sidecar && typeof window.sidecar.conversationId === 'string' && window.sidecar.conversationId) {
        return window.sidecar.conversationId;
      }
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.conversationId === 'string' && injected.conversationId) {
        return injected.conversationId;
      }
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('conversationId') || '';
    } catch {
      return '';
    }
  }

  async function apiPost(path, body) {
    const token = getSidecarToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-sidecar-token'] = token;
    const fetchFn = (window.sidecar && typeof window.sidecar.fetch === 'function')
      ? window.sidecar.fetch
      : fetch;
    const res = await fetchFn(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    let data = null;
    try { data = await res.json(); } catch { }
    if (!res.ok) {
      return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
    }
    return data || { ok: false, error: st('common.emptyResponse', null, 'Empty response') };
  }

  function bindActionButton(btn, fn) {
    if (!btn) return;
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await fn();
      } catch (err) {
        showToast(st('sidecar.opFailed', { err: err?.message || err }, `Error: ${err?.message || err}`));
      } finally {
        btn.disabled = false;
      }
    };
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = String(msg || '');
    els.toast.hidden = !msg;
    if (toastTimer) clearTimeout(toastTimer);
    if (msg) {
      toastTimer = setTimeout(() => { els.toast.hidden = true; }, 4500);
    }
  }

  function fmtNum(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return '--';
    if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function maskEmail(email) {
    const s = String(email || '');
    const at = s.indexOf('@');
    if (at <= 2) return s || st('sidecar.notSignedIn', null, 'Not signed in');
    return `${s.slice(0, 2)}***${s.slice(at)}`;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function renderContext(scan) {
    const latest = scan?.latest || scan || {};
    const used = Number(
      latest?.used ?? latest?.actual ?? latest?.inp ?? latest?.input
      ?? latest?.contextTokens ?? latest?.usedTokens ?? latest?.totalTokens ?? 0
    );
    const limit = Number(
      latest?.budget ?? latest?.cap ?? latest?.contextLimit
      ?? latest?.serviceLimit ?? latest?.maxTokens ?? latest?.windowLimit ?? 0
    );
    const pctRaw = Number(latest?.percent);
    const pct = limit > 0
      ? Math.min(100, Math.max(0, Number.isFinite(pctRaw) ? pctRaw : (used / limit) * 100))
      : 0;
    els.ctxModel.textContent = latest?.modelLabel || latest?.model || st('sidecar.waitingSession', null, 'Waiting for active session');
    els.ctxPct.textContent = limit > 0 ? `${pct.toFixed(1)}%` : '--%';
    els.ctxRatio.textContent = limit > 0 ? `${fmtNum(used)} / ${fmtNum(limit)}` : '-- / --';

    clearChildren(els.ctxBar);
    clearChildren(els.ctxLegend);

    const sessionTotal = scan?.session?.total || null;
    const sessionGroups = scan?.session?.groups || null;
    const groupEst = (g) => {
      if (!g || typeof g !== 'object') return 0;
      const low = Number(g.low);
      const high = Number(g.high);
      if (Number.isFinite(low) && Number.isFinite(high) && (low > 0 || high > 0)) {
        return Math.round((low + high) / 2);
      }
      return Number(g.tokens || g.high || g.low || 0) || 0;
    };
    const rawSegs = [];
    if (sessionTotal && typeof sessionTotal === 'object') {
      const msgVal = Number(sessionTotal.user || 0) + Number(sessionTotal.assistant || 0);
      const sysToolVal = Number(sessionTotal.tools || sessionTotal.toolOutput || 0);
      const mcpVal = Number(sessionTotal.mcp || 0);
      const sysPromptVal = Number(sessionTotal.system || sessionTotal.systemPrompt || 0);
      if (msgVal > 0) rawSegs.push({ label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#3b82f6' });
      if (sysToolVal > 0) rawSegs.push({ label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#f97316' });
      if (mcpVal > 0) rawSegs.push({ label: 'MCP', val: mcpVal, color: '#14b8a6' });
      if (sysPromptVal > 0) rawSegs.push({ label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#eab308' });
    }
    if (rawSegs.length === 0 && sessionGroups && typeof sessionGroups === 'object') {
      const msgVal = groupEst(sessionGroups.user) + groupEst(sessionGroups.assistant) + groupEst(sessionGroups.thinking);
      const sysToolVal = groupEst(sessionGroups.tools);
      const defVal = groupEst(sessionGroups.definitions);
      const sysPromptVal = groupEst(sessionGroups.system);
      if (msgVal > 0) rawSegs.push({ label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#3b82f6' });
      if (sysToolVal > 0) rawSegs.push({ label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#f97316' });
      if (defVal > 0) rawSegs.push({ label: 'MCP', val: defVal, color: '#14b8a6' });
      if (sysPromptVal > 0) rawSegs.push({ label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#eab308' });
    }
    const segments = rawSegs.length > 0
      ? rawSegs
      : (used > 0 ? [{ label: st('sidecar.segUsed', null, 'Used'), val: used, color: '#3b82f6' }] : []);
    const segSum = segments.reduce((acc, s) => acc + s.val, 0);
    const denom = limit > 0 ? Math.max(limit, segSum) : Math.max(1, segSum);
    for (const seg of segments) {
      const div = document.createElement('div');
      div.className = 'ag-sc-bar-seg';
      div.style.width = `${Math.min(100, (seg.val / denom) * 100)}%`;
      div.style.background = seg.color;
      els.ctxBar.appendChild(div);

      const item = document.createElement('span');
      item.className = 'ag-sc-legend-item';
      const dot = document.createElement('span');
      dot.className = 'ag-sc-dot';
      dot.style.background = seg.color;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(`${seg.label} ${fmtNum(seg.val)}`));
      els.ctxLegend.appendChild(item);
    }
  }

  function renderQuota(quota) {
    clearChildren(els.quotaRows);
    const view = quota?.snapshot || quota || {};
    const planLabel = view?.planTierName || quota?.planTierSummary?.label || quota?.planName || quota?.planStatus?.tier || st('sidecar.unknownPlan', null, 'Unknown plan');
    els.planTag.textContent = String(planLabel);
    const pools = Array.isArray(view?.pools) && view.pools.length
      ? view.pools
      : (Array.isArray(quota?.pools) ? quota.pools : []);

    const flatRows = [];
    for (const pool of pools) {
      if (!pool) continue;
      const poolTitle = pool.title || pool.label || pool.key || st('sidecar.quotaPool', null, 'Quota pool');
      if (Array.isArray(pool.buckets) && pool.buckets.length > 0) {
        for (const b of pool.buckets) {
          if (!b) continue;
          const winTag = b.windowShort || (b.windowKey === '5h' ? '5H' : (b.windowKey === 'weekly' ? '7D' : (b.windowKey || '')));
          const pctRaw = b.remainingPercent ?? (Number.isFinite(Number(b.remainingFraction)) ? Number(b.remainingFraction) * 100 : null);
          flatRows.push({
            label: winTag ? `${poolTitle} · ${winTag}` : poolTitle,
            pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
            resetText: b.resetText || ''
          });
        }
      } else {
        const pctRaw = pool.remainingPercent ?? pool.remainingPct ?? (Number.isFinite(Number(pool.remainingFraction)) ? Number(pool.remainingFraction) * 100 : null);
        flatRows.push({
          label: poolTitle,
          pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
          resetText: pool.resetText || ''
        });
      }
    }

    if (flatRows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = quota?.error ? String(quota.error) : st('sidecar.waitingQuota', null, 'Waiting for quota snapshot');
      els.quotaRows.appendChild(empty);
      return;
    }
    for (const item of flatRows.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = 'ag-sc-quota-item';
      const head = document.createElement('div');
      head.className = 'ag-sc-quota-head';
      const left = document.createElement('span');
      left.textContent = item.label;
      const right = document.createElement('span');
      right.className = 'ag-sc-mono';
      right.textContent = `${item.pct !== null ? `${item.pct.toFixed(0)}%` : '--'}${item.resetText ? ` · ${item.resetText}` : ''}`;
      head.appendChild(left);
      head.appendChild(right);
      const bar = document.createElement('div');
      bar.className = 'ag-sc-bar';
      const seg = document.createElement('div');
      seg.className = 'ag-sc-bar-seg';
      const color = item.pct === null ? '#64748b' : (item.pct <= 10 ? '#ef4444' : (item.pct <= 30 ? '#f59e0b' : '#10b981'));
      seg.style.width = `${item.pct ?? 0}%`;
      seg.style.background = color;
      bar.appendChild(seg);
      row.appendChild(head);
      row.appendChild(bar);
      els.quotaRows.appendChild(row);
    }
  }

  function renderAccounts(accountsRes) {
    clearChildren(els.accList);
    const list = Array.isArray(accountsRes?.accounts)
      ? accountsRes.accounts
      : (Array.isArray(accountsRes?.data?.accounts) ? accountsRes.data.accounts : []);
    const activeEmail = accountsRes?.activeAccountEmail || accountsRes?.data?.activeAccountEmail || '';
    els.accCount.textContent = st('sidecar.accCount', { n: list.length }, `${list.length}`);
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = st('sidecar.noAccounts', null, 'No registered accounts detected');
      els.accList.appendChild(empty);
      return;
    }
    for (const acc of list.slice(0, 8)) {
      const email = acc.email || '';
      const isActive = Boolean(activeEmail && email.toLowerCase() === activeEmail.toLowerCase());
      const item = document.createElement('div');
      item.className = `ag-sc-acc-item${isActive ? ' active' : ''}`;
      const info = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'ag-sc-row-title';
      titleEl.textContent = `${maskEmail(email)}${isActive ? ` · ${st('sidecar.current', null, 'Current')}` : ''}`;
      const descEl = document.createElement('div');
      descEl.className = 'ag-sc-row-desc';
      descEl.textContent = String(acc.planLabel || acc.tier || st('sidecar.authorized', null, 'Authorized'));
      info.appendChild(titleEl);
      info.appendChild(descEl);
      item.appendChild(info);
      if (!isActive) {
        const btn = document.createElement('button');
        btn.className = 'ag-sc-btn ag-sc-btn-ghost';
        btn.textContent = st('sidecar.switch', null, 'Switch');
        bindActionButton(btn, async () => {
          const out = await apiPost('/api/invoke', { route: '/accounts-action', body: { action: 'switch', email } });
          showToast(out?.ok ? st('sidecar.switchingTo', { email: maskEmail(email) }, maskEmail(email)) : st('sidecar.opFailed', { err: out?.error || '' }));
          await refreshSnapshot(true);
        });
        item.appendChild(btn);
      }
      els.accList.appendChild(item);
    }
  }

  function renderControls(snap) {
    const bridge = snap?.nativeBridgeState || {};
    const isDual = bridge.mountMode !== 'sidecar-only';
    const cdpOk = Boolean(bridge.cdpConnected);
    const winCnt = Number(bridge.injectedWindowCount || 0);

    els.versionTag.textContent = `v${snap?.version || '--'}`;
    els.modePill.className = `ag-sc-pill ${isDual ? (cdpOk ? 'ok' : 'warn') : 'ok'}`;
    els.modePill.textContent = isDual
      ? (cdpOk ? st('sidecar.hostMounted', { n: winCnt }, `Mounted · ${winCnt}`) : st('sidecar.pendingRestart', null, 'Restart required'))
      : st('sidecar.sidebarOnly', null, 'Sidebar only');
    els.subtitle.textContent = st('sidecar.subtitle', null, 'Context & quota monitor');

    els.toggleDualBtn.textContent = isDual ? st('sidecar.switchSidebarOnly', null, 'Sidebar only') : st('sidecar.enableHostUi', null, 'Enable main window UI');
    els.dualDesc.textContent = isDual
      ? (cdpOk
        ? st('sidecar.hostMountedDesc', { n: winCnt })
        : st('sidecar.shortcutReadyDesc'))
      : st('sidecar.sidebarOnlyDesc');

    if (isDual && !cdpOk) {
      els.banner.hidden = false;
      clearChildren(els.banner);
      const bannerTxt = document.createElement('span');
      bannerTxt.textContent = st('sidecar.noDebugBanner');
      els.banner.appendChild(bannerTxt);
      const quickBtn = document.createElement('button');
      quickBtn.className = 'ag-sc-btn ag-sc-btn-primary';
      quickBtn.textContent = st('sidecar.relaunch');
      bindActionButton(quickBtn, async () => {
        showToast(st('sidecar.relaunching'));
        const res = await apiPost('/api/relaunch', { cdpEnabled: true });
        showToast(res?.ok ? st('sidecar.relaunchTriggered') : st('sidecar.opFailed', { err: res?.error || '' }));
      });
      els.banner.appendChild(quickBtn);
    } else {
      els.banner.hidden = true;
      clearChildren(els.banner);
    }

    const mig = snap?.migration || {};
    if (mig.legacyAsarPatched) {
      els.migrationBanner.hidden = false;
      clearChildren(els.migrationBanner);
      const migTxt = document.createElement('span');
      migTxt.textContent = mig.restoreScheduled
        ? st('sidecar.restoreAsarScheduledBanner')
        : st('sidecar.legacyAsarBanner');
      els.migrationBanner.appendChild(migTxt);
      if (!mig.restoreScheduled) {
        const cleanBtn = document.createElement('button');
        cleanBtn.className = 'ag-sc-btn';
        cleanBtn.textContent = st('sidecar.restoreAsar');
        bindActionButton(cleanBtn, async () => {
          const res = await apiPost('/api/invoke', { route: '/native-migration-restore-asar', body: {} });
          if (res?.restored) {
            showToast(st('sidecar.restoreAsarSuccess'));
          } else if (res?.scheduledAfterExit) {
            showToast(st('sidecar.restoreAsarScheduled'));
          } else if (res?.code === 'backup_missing') {
            showToast(st('sidecar.restoreAsarNoBackup'));
          } else if (res?.code === 'backup_checksum_mismatch') {
            showToast(st('sidecar.restoreAsarBackupCorrupt'));
          } else if (res?.code === 'backup_version_mismatch') {
            showToast(st('sidecar.restoreAsarVersionMismatch', {
              backupVer: res.backupHostVer || '--',
              targetVer: res.targetHostVer || '--'
            }));
          } else if (res?.code === 'file_in_use') {
            showToast(st('sidecar.restoreAsarNeedExit'));
          } else {
            showToast(st('sidecar.opFailed', { err: res?.error || '' }));
          }
          await refreshSnapshot(true);
        });
        els.migrationBanner.appendChild(cleanBtn);
      }
    } else {
      els.migrationBanner.hidden = true;
      clearChildren(els.migrationBanner);
    }

    const proxyMod = snap?.modules?.data?.modules?.proxy || {};
    els.toggleProxyBtn.textContent = proxyMod.enabled ? st('sidecar.on') : st('sidecar.off');
    if (document.activeElement !== els.proxyUrlInput && proxyMod.proxyUrl) {
      els.proxyUrlInput.value = proxyMod.proxyUrl;
    }
    const launchProxyStatus = snap?.modules?.launchProxyStatus || null;
    if (launchProxyStatus && launchProxyStatus.bypassed) {
      const safeProxyAddr = launchProxyStatus.proxyUrlRedacted || '';
      els.proxyDesc.textContent = st('sidecar.proxyBypassedNotice', { url: safeProxyAddr });
      if (els.banner && els.banner.hidden) {
        els.banner.textContent = st('sidecar.proxyBypassedNotice', { url: safeProxyAddr });
        els.banner.hidden = false;
      }
    } else {
      els.proxyDesc.textContent = proxyMod.enabled
        ? st('sidecar.localProxyOn', { url: proxyMod.proxyUrl || '127.0.0.1' })
        : st('sidecar.localProxyDesc');
    }

    const cc = snap?.cloudCodeContext || {};
    const ccRunning = Boolean(cc.enabled && cc.running);
    const ccTempPaused = Boolean(cc.savedEnabled && !cc.enabled);
    els.toggleCcBtn.textContent = ccRunning
      ? st('sidecar.on')
      : (ccTempPaused ? st('sidecar.ctxProxyPaused', null, 'Paused') : st('sidecar.off'));
    const savedStar = cc.savedOverrides?.['*'] ?? cc.overrides?.['*'] ?? '';
    if (document.activeElement !== els.ccLimitInput) {
      if (savedStar !== '') {
        els.ccLimitInput.value = String(savedStar);
      } else if (!els.ccLimitInput.value.trim()) {
        els.ccLimitInput.value = DEFAULT_CC_OVERRIDE_SPEC;
      }
    }
    const formatCcErrorReason = (code, httpStatus, fallbackErr) => {
      if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, fallbackErr || 'Untrusted upstream TLS certificate');
      if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, fallbackErr || 'Upstream request timed out');
      if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus || 502 }, fallbackErr || `Upstream returned HTTP ${httpStatus || 502}`);
      if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, fallbackErr || 'Failed to connect to upstream');
      return fallbackErr || '';
    };
    const ccReason = formatCcErrorReason(cc.lastErrorCode, cc.lastErrorHttpStatus, cc.lastError);
    if (ccRunning) {
      els.ccDesc.textContent = ccReason
        ? `${st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 })} · ${ccReason}`
        : st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 });
    } else if (cc.restoreFailed) {
      const detail = ccReason || cc.lastRestoreError || '';
      els.ccDesc.textContent = st('sidecar.ctxProxyRestoreFailed', { reason: detail }, detail);
    } else if (ccTempPaused && cc.bootRetryPending) {
      els.ccDesc.textContent = st('sidecar.ctxProxyBootRetrying', { reason: ccReason }, ccReason);
    } else if (ccTempPaused) {
      els.ccDesc.textContent = st('sidecar.ctxProxyTempPaused', { reason: ccReason }, ccReason || st('sidecar.ctxProxyPaused'));
    } else if (ccReason) {
      els.ccDesc.textContent = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${ccReason}`;
    } else {
      els.ccDesc.textContent = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${st('sidecar.ctxProxyDesc')}`;
    }
  }

  async function refreshSnapshot(force = false) {
    try {
      const snap = await apiPost('/api/snapshot', {
        conversationId: getConversationId(),
        force
      });
      if (!snap || snap.ok === false) {
        if (force) showToast(st('sidecar.opFailed', { err: snap?.error || '' }));
        return;
      }
      latestSnapshot = snap;
      applyStaticSidecarI18n(snap);
      renderContext(snap.scan);
      renderQuota(snap.quota);
      renderAccounts(snap.accounts);
      renderControls(snap);
    } catch (err) {
      showToast(st('sidecar.opFailed', { err: err?.message || err }));
    }
  }

  bindActionButton(els.refreshBtn, () => refreshSnapshot(true));

  bindActionButton(els.toggleDualBtn, async () => {
    const curMode = latestSnapshot?.nativeBridgeState?.mountMode === 'sidecar-only' ? 'sidecar-only' : 'dual';
    const nextMode = curMode === 'dual' ? 'sidecar-only' : 'dual';
    const res = await apiPost('/api/mount-mode', { mode: nextMode });
    showToast(res?.ok ? (nextMode === 'dual' ? st('sidecar.enableHostUi') : st('sidecar.switchSidebarOnly')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.toggleProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim() || latestSnapshot?.modules?.data?.modules?.proxy?.proxyUrl || 'http://127.0.0.1:7897';
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: !cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? (cur ? st('sidecar.off') : st('sidecar.on')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim();
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? st('sidecar.saveProxy') : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  function formatCcSaveError(res) {
    const code = res?.errorCode || res?.lastErrorCode || '';
    const httpStatus = res?.httpStatus || res?.lastErrorHttpStatus || 502;
    if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, res?.error || '');
    if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, res?.error || '');
    if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus }, res?.error || '');
    if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, res?.error || '');
    return res?.error || '';
  }

  function parseCcInputSpec(rawVal) {
    const s = String(rawVal ?? '').trim();
    if (!s) return null;
    const lower = s.toLowerCase();
    if (lower === 'dynamic' || lower === 'auto') return 'dynamic';
    const pctMatch = lower.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      return Number.isFinite(pct) && pct >= 10 && pct <= 100 ? `${Number(pct.toFixed(2))}%` : null;
    }
    const unitMatch = lower.replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (unitMatch) {
      const mult = unitMatch[2] === 'm' ? 1000000 : (unitMatch[2] === 'k' ? 1000 : 1);
      const tokens = Math.round(Number(unitMatch[1]) * mult);
      return Number.isSafeInteger(tokens) && tokens >= 32000 && tokens <= 2000000 ? tokens : null;
    }
    return null;
  }

  function buildMergedCcOverrides(starSpec) {
    const prev = latestSnapshot?.cloudCodeContext?.savedOverrides;
    const base = (prev && typeof prev === 'object' && !Array.isArray(prev)) ? { ...prev } : {};
    if (starSpec !== null) base['*'] = starSpec;
    return base;
  }

  bindActionButton(els.toggleCcBtn, async () => {
    const cur = Boolean(latestSnapshot?.cloudCodeContext?.savedEnabled || latestSnapshot?.cloudCodeContext?.enabled);
    const rawCandidate = els.ccLimitInput.value.trim()
      || latestSnapshot?.cloudCodeContext?.savedOverrides?.['*']
      || latestSnapshot?.cloudCodeContext?.overrides?.['*']
      || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawCandidate);
    if (!cur && spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: !cur, overrides: buildMergedCcOverrides(spec ?? DEFAULT_CC_OVERRIDE_SPEC) }
    });
    showToast(res?.ok ? (!cur ? st('sidecar.on') : st('sidecar.off')) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveCcBtn, async () => {
    const rawInput = els.ccLimitInput.value.trim() || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawInput);
    if (spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    els.ccLimitInput.value = String(spec);
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: true, overrides: buildMergedCcOverrides(spec) }
    });
    const appliedLabel = res?.savedOverrides?.['*'] ?? spec;
    showToast(res?.ok ? st('sidecar.limitApplied', { val: appliedLabel }) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.syncShortcutBtn, async () => {
    const res = await apiPost('/api/configure-launcher', { cdpEnabled: true });
    showToast(res?.ok ? st('sidecar.shortcutSynced', { n: res.updated?.length || 0 }) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.relaunchBtn, async () => {
    const res = await apiPost('/api/relaunch', { cdpEnabled: true });
    showToast(res?.ok ? st('sidecar.relaunching') : st('sidecar.opFailed', { err: res?.error || '' }));
  });

  const SIDECAR_POLL_INTERVAL_MS = 20000;
  let snapshotPollTimer = null;
  let lastViewportVisible = false;

  function isPanelViewportVisible() {
    return !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
  }

  function stopSnapshotPolling() {
    if (snapshotPollTimer) {
      clearInterval(snapshotPollTimer);
      snapshotPollTimer = null;
    }
  }

  function startSnapshotPolling() {
    if (snapshotPollTimer || !isPanelViewportVisible()) return;
    snapshotPollTimer = setInterval(() => {
      if (!isPanelViewportVisible()) {
        stopSnapshotPolling();
        return;
      }
      void refreshSnapshot(false);
    }, SIDECAR_POLL_INTERVAL_MS);
  }

  function syncSnapshotPollingVisibility() {
    const visible = isPanelViewportVisible();
    if (!visible) {
      lastViewportVisible = false;
      stopSnapshotPolling();
      return;
    }
    if (!lastViewportVisible) {
      lastViewportVisible = true;
      void refreshSnapshot(false);
    }
    startSnapshotPolling();
  }

  document.addEventListener('visibilitychange', syncSnapshotPollingVisibility);
  window.addEventListener('resize', syncSnapshotPollingVisibility, { passive: true });
  if (typeof ResizeObserver === 'function' && document.documentElement) {
    try {
      const ro = new ResizeObserver(syncSnapshotPollingVisibility);
      ro.observe(document.documentElement);
    } catch { }
  }

  syncSnapshotPollingVisibility();
})();
