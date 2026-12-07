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

  let latestSnapshot = null;
  let toastTimer = null;

  function getSidecarToken() {
    try {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.token === 'string' && injected.token) return injected.token;
      const params = new URLSearchParams(window.location.search || '');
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
      const params = new URLSearchParams(window.location.search || '');
      return params.get('conversationId') || '';
    } catch {
      return '';
    }
  }

  async function apiPost(path, body) {
    const token = getSidecarToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-sidecar-token'] = token;
    const res = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    let data = null;
    try { data = await res.json(); } catch { }
    if (!res.ok) {
      return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
    }
    return data || { ok: false, error: '空响应' };
  }

  function bindActionButton(btn, fn) {
    if (!btn) return;
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await fn();
      } catch (err) {
        showToast(`操作失败: ${err?.message || err}`);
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
    if (at <= 2) return s || '未登录';
    return `${s.slice(0, 2)}***${s.slice(at)}`;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function renderContext(scan) {
    const latest = scan?.latest || scan || {};
    const used = Number(latest?.inp ?? latest?.contextTokens ?? latest?.usedTokens ?? latest?.totalTokens ?? 0);
    const limit = Number(latest?.cap ?? latest?.contextLimit ?? latest?.maxTokens ?? latest?.windowLimit ?? 0);
    const pct = limit > 0 ? Math.min(100, Math.max(0, (used / limit) * 100)) : 0;
    els.ctxModel.textContent = latest?.modelLabel || latest?.model || '等待活跃会话';
    els.ctxPct.textContent = limit > 0 ? `${pct.toFixed(1)}%` : '--%';
    els.ctxRatio.textContent = limit > 0 ? `${fmtNum(used)} / ${fmtNum(limit)}` : '-- / --';

    clearChildren(els.ctxBar);
    clearChildren(els.ctxLegend);

    const sessionTotal = scan?.session?.total || null;
    const rawSegs = [];
    if (sessionTotal && typeof sessionTotal === 'object') {
      const msgVal = Number(sessionTotal.user || 0) + Number(sessionTotal.assistant || 0);
      const sysToolVal = Number(sessionTotal.tools || sessionTotal.toolOutput || 0);
      const mcpVal = Number(sessionTotal.mcp || 0);
      const sysPromptVal = Number(sessionTotal.system || sessionTotal.systemPrompt || 0);
      if (msgVal > 0) rawSegs.push({ label: '消息', val: msgVal, color: '#3b82f6' });
      if (sysToolVal > 0) rawSegs.push({ label: '工具', val: sysToolVal, color: '#f97316' });
      if (mcpVal > 0) rawSegs.push({ label: 'MCP', val: mcpVal, color: '#14b8a6' });
      if (sysPromptVal > 0) rawSegs.push({ label: '系统提示', val: sysPromptVal, color: '#eab308' });
    }
    const segments = rawSegs.length > 0
      ? rawSegs
      : (used > 0 ? [{ label: '当前已用', val: used, color: '#3b82f6' }] : []);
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
    const planLabel = view?.planTierName || quota?.planTierSummary?.label || quota?.planName || quota?.planStatus?.tier || '未知套餐';
    els.planTag.textContent = String(planLabel);
    const pools = Array.isArray(view?.pools) && view.pools.length
      ? view.pools
      : (Array.isArray(quota?.pools) ? quota.pools : []);

    const flatRows = [];
    for (const pool of pools) {
      if (!pool) continue;
      const poolTitle = pool.title || pool.label || pool.key || '配额池';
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
      empty.textContent = quota?.error ? `读取提示：${quota.error}` : '等待配额快照返回';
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
    els.accCount.textContent = `${list.length} 个账号`;
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = '尚未检测到已登记账号';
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
      titleEl.textContent = `${maskEmail(email)}${isActive ? ' · 当前' : ''}`;
      const descEl = document.createElement('div');
      descEl.className = 'ag-sc-row-desc';
      descEl.textContent = String(acc.planLabel || acc.tier || '已授权');
      info.appendChild(titleEl);
      info.appendChild(descEl);
      item.appendChild(info);
      if (!isActive) {
        const btn = document.createElement('button');
        btn.className = 'ag-sc-btn ag-sc-btn-ghost';
        btn.textContent = '切换';
        bindActionButton(btn, async () => {
          const out = await apiPost('/api/invoke', { route: '/accounts-action', body: { action: 'switch', email } });
          showToast(out?.ok ? `正在切换至 ${maskEmail(email)}` : (out?.error || '切换失败'));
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
      ? (cdpOk ? `已挂载 · ${winCnt} 窗` : '待重启生效')
      : '仅侧栏';
    els.subtitle.textContent = '上下文与配额监控';

    els.toggleDualBtn.textContent = isDual ? '切换为仅侧栏' : '开启主窗口界面';
    els.dualDesc.textContent = isDual
      ? (cdpOk
        ? `已挂载主窗口界面（共 ${winCnt} 个窗口）`
        : '快捷方式已就绪，点击下方「重启客户端」以启用主窗口界面')
      : '当前仅使用右侧辅助栏与 Plugins 面板';

    if (isDual && !cdpOk) {
      els.banner.hidden = false;
      clearChildren(els.banner);
      const bannerTxt = document.createElement('span');
      bannerTxt.textContent = '当前未开启调试端口，主窗口顶栏与概览面板尚未挂载';
      els.banner.appendChild(bannerTxt);
      const quickBtn = document.createElement('button');
      quickBtn.className = 'ag-sc-btn ag-sc-btn-primary';
      quickBtn.textContent = '重启客户端';
      bindActionButton(quickBtn, async () => {
        showToast('正在同步快捷方式并重启 Antigravity...');
        const res = await apiPost('/api/relaunch', { cdpEnabled: true });
        showToast(res?.ok ? '已触发重启，请稍候窗口恢复' : (res?.error || '重启失败'));
      });
      els.banner.appendChild(quickBtn);
    } else {
      els.banner.hidden = true;
    }

    const mig = snap?.migration || {};
    if (mig.legacyAsarPatched) {
      els.migrationBanner.hidden = false;
      clearChildren(els.migrationBanner);
      const migTxt = document.createElement('span');
      migTxt.textContent = '检测到旧版补丁文件，可恢复为原始文件';
      els.migrationBanner.appendChild(migTxt);
      const cleanBtn = document.createElement('button');
      cleanBtn.className = 'ag-sc-btn';
      cleanBtn.textContent = '恢复原始 app.asar';
      bindActionButton(cleanBtn, async () => {
        const res = await apiPost('/api/invoke', { route: '/native-migration-restore-asar', body: {} });
        showToast(res?.restored ? '已恢复原始 app.asar，重启后生效' : (res?.error || '当前未执行恢复'));
        await refreshSnapshot(true);
      });
      els.migrationBanner.appendChild(cleanBtn);
    } else {
      els.migrationBanner.hidden = true;
    }

    const proxyMod = snap?.modules?.data?.modules?.proxy || {};
    els.toggleProxyBtn.textContent = proxyMod.enabled ? '已开启' : '已关闭';
    if (document.activeElement !== els.proxyUrlInput && proxyMod.proxyUrl) {
      els.proxyUrlInput.value = proxyMod.proxyUrl;
    }
    els.proxyDesc.textContent = proxyMod.enabled
      ? `已启用本地代理 (${proxyMod.proxyUrl || '默认'})`
      : '开启后通过启动器传入本地代理地址';

    const cc = snap?.cloudCodeContext || {};
    const ccEnabled = Boolean(cc.savedEnabled || cc.enabled);
    els.toggleCcBtn.textContent = ccEnabled ? '已开启' : '已关闭';
    const starVal = cc.savedOverrides?.['*'] || cc.overrides?.['*'] || '';
    if (document.activeElement !== els.ccLimitInput && starVal) {
      els.ccLimitInput.value = String(starVal);
    }
    els.ccDesc.textContent = ccEnabled
      ? `本地代理运行中${cc.port ? ` (127.0.0.1:${cc.port})` : ''} · 已生效 ${cc.rewriteCount || 0} 次`
      : '通过本地代理动态设置模型上下文上限';
  }

  async function refreshSnapshot(force = false) {
    try {
      const snap = await apiPost('/api/snapshot', {
        conversationId: getConversationId(),
        force
      });
      if (!snap || snap.ok === false) {
        if (force) showToast(`刷新失败: ${snap?.error || '状态异常'}`);
        return;
      }
      latestSnapshot = snap;
      renderContext(snap.scan);
      renderQuota(snap.quota);
      renderAccounts(snap.accounts);
      renderControls(snap);
    } catch (err) {
      showToast(`刷新失败: ${err?.message || err}`);
    }
  }

  bindActionButton(els.refreshBtn, () => refreshSnapshot(true));

  bindActionButton(els.toggleDualBtn, async () => {
    const curMode = latestSnapshot?.nativeBridgeState?.mountMode === 'sidecar-only' ? 'sidecar-only' : 'dual';
    const nextMode = curMode === 'dual' ? 'sidecar-only' : 'dual';
    const res = await apiPost('/api/mount-mode', { mode: nextMode });
    showToast(res?.ok ? (nextMode === 'dual' ? '已开启主窗口界面挂载' : '已切换为仅侧栏模式') : (res?.error || '切换失败'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.toggleProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim() || latestSnapshot?.modules?.data?.modules?.proxy?.proxyUrl || 'http://127.0.0.1:7897';
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: !cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? (res.message || '已更新本地代理配置') : (res?.error || '更新失败'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim();
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? (res.message || '代理地址已保存') : (res?.error || '地址无效'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.toggleCcBtn, async () => {
    const cur = Boolean(latestSnapshot?.cloudCodeContext?.savedEnabled || latestSnapshot?.cloudCodeContext?.enabled);
    const lim = Number(els.ccLimitInput.value || latestSnapshot?.cloudCodeContext?.savedOverrides?.['*'] || 512000);
    const overrides = Number.isFinite(lim) && lim >= 32000 ? { '*': lim } : {};
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: !cur, overrides }
    });
    showToast(res?.ok ? (!cur ? '已开启上下文上限代理' : '已关闭并恢复默认上游') : (res?.error || '操作失败'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveCcBtn, async () => {
    const lim = Number(els.ccLimitInput.value || 0);
    if (!Number.isSafeInteger(lim) || lim < 32000 || lim > 2000000) {
      showToast('请输入 32000 至 2000000 之间的上下文上限数值');
      return;
    }
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: true, overrides: { '*': lim } }
    });
    showToast(res?.ok ? `已应用全局上下文上限 ${lim}` : (res?.error || '应用失败'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.syncShortcutBtn, async () => {
    const res = await apiPost('/api/configure-launcher', { cdpEnabled: true });
    showToast(res?.ok ? `已同步快捷方式（更新 ${res.updated?.length || 0} 项）` : (res?.error || '同步失败'));
    await refreshSnapshot(true);
  });

  bindActionButton(els.relaunchBtn, async () => {
    const res = await apiPost('/api/relaunch', { cdpEnabled: true });
    showToast(res?.ok ? '正在重启 Antigravity...' : (res?.error || '重启失败'));
  });

  void refreshSnapshot(false);
  setInterval(() => {
    if (!document.hidden) void refreshSnapshot(false);
  }, 6000);
})();
