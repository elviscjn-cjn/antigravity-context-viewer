'use strict';
(function (rootScope) {
  const RING_CIRCUMFERENCE = 53.4071;
  const NEEDLE_MIN_DEG = -58;
  const NEEDLE_IDLE_DEG = 46;
  const NEEDLE_MAX_DEG = 64;
  const MTB_STYLE_ID = 'ag-v2-mtb-prod-style';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const QUOTA_REFRESH_THROTTLE_MS = 1500;
  const STATUS_PIN_STORAGE_KEY = 'ag_mtb_status_pin_mode';
  const VALID_STATUS_PIN_MODES = ['auto', 'ttft', 'tok-speed'];
  const VALID_CLI_COLOR_MODES = ['accent', 'mono', 'custom'];
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const HOST_THINKING_ACTIVE_ATTR = 'data-thinking-active';
  const LITE_MODE_ATTR = 'data-ag-lite-mode';
  const LITE_MODE_EVENT_NAMES = Object.freeze(['ag:lite-mode-changed', 'ag-lite-mode-change']);

  function readDomLiteModeFlag(docObj) {
    if (!docObj) return null;
    try {
      const rootVal = typeof docObj.documentElement?.getAttribute === 'function'
        ? docObj.documentElement.getAttribute(LITE_MODE_ATTR)
        : null;
      const bodyVal = typeof docObj.body?.getAttribute === 'function'
        ? docObj.body.getAttribute(LITE_MODE_ATTR)
        : null;
      if (rootVal === 'true' || bodyVal === 'true') return true;
      if (rootVal === 'false' || bodyVal === 'false') return false;
    } catch { }
    return null;
  }

  function extractLiteModeEventFlag(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const detail = ev.detail;
    if (typeof detail === 'boolean') return detail;
    if (detail && typeof detail === 'object') {
      const keys = ['enabled', 'active', 'liteMode', 'lite', 'litePerformanceMode'];
      for (let i = 0; i < keys.length; i += 1) {
        if (typeof detail[keys[i]] === 'boolean') return detail[keys[i]];
      }
    }
    return null;
  }

  function isMorphPageHidden(ownerDoc, ownerWin) {
    try {
      if (ownerDoc && (ownerDoc.hidden === true || ownerDoc.visibilityState === 'hidden')) return true;
      const win = ownerWin || ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (win) {
        const sx = Number(win.screenX);
        const sy = Number(win.screenY);
        if ((Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  const INSTANCE_MAP = new WeakMap();
  let nextToolbarInstanceSeq = 0;

  function allocateToolbarInstanceSuffix(explicitSuffix) {
    if (typeof explicitSuffix === 'string' && explicitSuffix.trim()) {
      return explicitSuffix.trim();
    }
    nextToolbarInstanceSeq += 1;
    return `i${nextToolbarInstanceSeq}`;
  }

  function resolveOutsideCloseEventType(win) {
    if (win) {
      if (typeof win.PointerEvent === 'function' || 'onpointerdown' in win) return 'pointerdown';
      if ('PointerEvent' in win && win.PointerEvent == null) return 'mousedown';
      if (typeof win.MouseEvent === 'function' || 'onmousedown' in win) return 'mousedown';
    }
    if (typeof PointerEvent === 'function') return 'pointerdown';
    if (typeof MouseEvent === 'function') return 'mousedown';
    return 'pointerdown';
  }

  const MTB_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      toolbarAria: '当前会话指标工具栏',
      quotaRingAria: '当前账号模型池额度',
      quotaRingHint: '左键切换 5H 与 7D · 右键或 Alt 左键打开额度面板',
      contextRingAria: '当前会话上下文占用',
      cacheAria: '缓存命中率',
      ttftAria: '首字等待耗时',
      speedAria: '实时生成速度',
      accountAria: '账号切换与管理',
      closeSubmenuAria: '收起工具组',
      closeStatsSubmenuAria: '收起统计工具组',
      statsAria: '用量统计入口',
      statsBarsAria: '个人 Token 用量主页',
      statsTrendAria: '周／月用量趋势',
      statsDonutAria: '缓存明细',
      mergedToolsAria: '状态与统计工具',
      retractHandleExpandAria: '展开指标胶囊',
      retractHandleCollapseAria: '收起指标胶囊',
      cliAria: '启动终端 CLI',
      sessionBtnAria: '会话绑定与锁定',
      sessionLocked: '已锁定',
      sessionFollow: '跟随',
      queuedShort: '排队',
      unknownShort: '未知',
      staleShort: '待刷新',
      noPermShort: '无权限',
      remoteShort: '远程',
      observedTag: '观测',
      pendingSyncTag: '待同步',
      concurrentTag: '并发',
      resetTag: '已重置',
      reboundedTag: '已回升',
      switchedTag: '已切号',
      missingTag: '缺样本',
      unavailableTag: '不可用',
      cacheLabel: '缓存'
    }),
    'zh-TW': Object.freeze({
      toolbarAria: '目前工作階段指標工具列',
      quotaRingAria: '目前帳號模型池額度',
      quotaRingHint: '左鍵切換 5H 與 7D · 右鍵或 Alt 左鍵開啟額度面板',
      contextRingAria: '目前工作階段上下文佔用',
      cacheAria: '快取命中率',
      ttftAria: '首字等待耗時',
      speedAria: '即時生成速度',
      accountAria: '帳號切換與管理',
      closeSubmenuAria: '收合工具組',
      closeStatsSubmenuAria: '收合統計工具組',
      statsAria: '用量統計入口',
      statsBarsAria: '個人 Token 用量主頁',
      statsTrendAria: '週／月用量趨勢',
      statsDonutAria: '快取明細',
      mergedToolsAria: '狀態與統計工具',
      retractHandleExpandAria: '展開指標膠囊',
      retractHandleCollapseAria: '收合指標膠囊',
      cliAria: '啟動終端 CLI',
      sessionBtnAria: '工作階段綁定與鎖定',
      sessionLocked: '已鎖定',
      sessionFollow: '跟隨',
      queuedShort: '排隊',
      unknownShort: '未知',
      staleShort: '待重新整理',
      noPermShort: '無權限',
      remoteShort: '遠端',
      observedTag: '觀測',
      pendingSyncTag: '待同步',
      concurrentTag: '併發',
      resetTag: '已重設',
      reboundedTag: '已回升',
      switchedTag: '已切號',
      missingTag: '缺樣本',
      unavailableTag: '不可用',
      cacheLabel: '快取'
    }),
    en: Object.freeze({
      toolbarAria: 'Active session metrics toolbar',
      quotaRingAria: 'Account pool quota',
      quotaRingHint: 'Left click switches 5H and 7D · Right click or Alt left click opens quota panel',
      contextRingAria: 'Session context usage',
      cacheAria: 'Cache hit rate',
      ttftAria: 'Time to first token',
      speedAria: 'Generation speed',
      accountAria: 'Switch account',
      closeSubmenuAria: 'Close tool group',
      closeStatsSubmenuAria: 'Close statistics group',
      statsAria: 'Usage statistics',
      statsBarsAria: 'Personal Token Usage Home',
      statsTrendAria: 'Weekly and monthly usage trends',
      statsDonutAria: 'Cache details',
      mergedToolsAria: 'Status and statistics',
      retractHandleExpandAria: 'Expand metrics capsule',
      retractHandleCollapseAria: 'Retract metrics capsule',
      cliAria: 'Launch CLI',
      sessionBtnAria: 'Session binding and lock',
      sessionLocked: 'Locked',
      sessionFollow: 'Follow',
      queuedShort: 'Queue',
      unknownShort: 'Unknown',
      staleShort: 'Stale',
      noPermShort: 'No access',
      remoteShort: 'Remote',
      observedTag: 'Obs',
      pendingSyncTag: 'Syncing',
      concurrentTag: 'Shared',
      resetTag: 'Reset',
      reboundedTag: 'Rebounded',
      switchedTag: 'Switched',
      missingTag: 'N/A',
      unavailableTag: 'Unavailable',
      cacheLabel: 'Cache'
    })
  });

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
    if (/^en/i.test(raw)) return 'en';
    return 'zh-CN';
  }

  function getMtbCopy(lang) {
    const norm = resolveLang(lang);
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, MTB_I18N, 'mtb');
    }
    return MTB_I18N[norm] || MTB_I18N['zh-CN'];
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function resolveCapsuleWidthTier(mainSessionWidthPx) {
    const w = Number(mainSessionWidthPx);
    if (!Number.isFinite(w) || w <= 0 || w >= 1100) return 'full';
    if (w >= 900) return 'compact-labels';
    if (w >= 760) return 'merged';
    return 'minimal';
  }

  function byId(root, id) {
    if (!root) return null;
    if (root.id === id) return root;
    if (typeof root.getElementById === 'function') {
      const hit = root.getElementById(id);
      if (hit) return hit;
    }
    return typeof root.querySelector === 'function' ? root.querySelector('#' + id) : null;
  }

  function setAttrIfChanged(el, name, val) {
    if (!el || typeof el.setAttribute !== 'function') return false;
    const next = String(val);
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return false;
    el.setAttribute(name, next);
    return true;
  }

  function removeAttrIfPresent(el, name) {
    if (!el || typeof el.removeAttribute !== 'function') return false;
    if (typeof el.hasAttribute === 'function' && !el.hasAttribute(name)) return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute(name) === null) return false;
    el.removeAttribute(name);
    return true;
  }

  function setTextIfChanged(el, val) {
    if (!el) return false;
    const next = String(val ?? '');
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function setStylePropIfChanged(el, prop, val) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return false;
    const next = String(val);
    if (typeof el.style.getPropertyValue === 'function' && el.style.getPropertyValue(prop) === next) return false;
    el.style.setProperty(prop, next);
    return true;
  }

  function removeStylePropIfPresent(el, prop) {
    if (!el || !el.style || typeof el.style.removeProperty !== 'function') return false;
    if (typeof el.style.getPropertyValue === 'function' && !el.style.getPropertyValue(prop)) return false;
    el.style.removeProperty(prop);
    return true;
  }

  function formatQuotaWindowBadge(windowKeyOrShort) {
    const raw = String(windowKeyOrShort || '').trim().toLowerCase();
    if (raw === '5h' || raw === 'five_hour' || raw === '5hour') return '5H';
    if (raw === '7d' || raw === 'weekly' || raw === 'week' || raw === '7day') return '7D';
    return String(windowKeyOrShort || '').trim().toUpperCase();
  }

  function formatTtftElapsedSeconds(totalSeconds) {
    if (totalSeconds == null || !Number.isFinite(Number(totalSeconds)) || Number(totalSeconds) < 0) {
      return '--';
    }
    const sec = Math.max(0, Math.floor(Number(totalSeconds)));
    if (sec < 60) return String(sec);
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function tokRateToNeedleAngle(tokPerSec, maxTokPerSec = 145) {
    if (tokPerSec == null || !Number.isFinite(Number(tokPerSec)) || Number(tokPerSec) < 0) {
      return NEEDLE_MIN_DEG;
    }
    const cap = Math.max(20, Number(maxTokPerSec) || 145);
    const rate = clamp(Number(tokPerSec), 0, cap);
    if (rate <= 100 && cap >= 100) {
      return Number((NEEDLE_MIN_DEG + (rate / 100) * (NEEDLE_IDLE_DEG - NEEDLE_MIN_DEG)).toFixed(2));
    }
    return Number((NEEDLE_IDLE_DEG + ((rate - 100) / Math.max(1, cap - 100)) * (NEEDLE_MAX_DEG - NEEDLE_IDLE_DEG)).toFixed(2));
  }

  function formatCompactTok(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num < 0) return '--';
    if (num >= 1e9) return `${(num / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
    if (num >= 1e6) return `${(num / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(num >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(Math.round(num));
  }

  function formatQuotaPct(frac) {
    if (frac == null || !Number.isFinite(Number(frac))) return '--';
    const pct = clamp(Number(frac) * 100, 0, 100);
    if (pct === 0) return '0%';
    if (pct === 100) return '100%';
    if (pct > 10 && pct < 10.5) return `${pct.toFixed(1)}%`;
    return `${Math.round(pct)}%`;
  }

  function buildComposerPermanentFiveMetrics(snapshot = {}, lang = 'zh-CN') {
    const copy = getMtbCopy(lang);
    const phase = String(snapshot.phase || 'idle');
    let speedText = '--';
    let speedKind = 'idle';
    if (phase === 'queued') {
      speedText = copy.queuedShort;
      speedKind = 'queued';
    } else if (phase === 'waiting') {
      const waitSec = snapshot.waitElapsedSec;
      speedText = waitSec != null && Number.isFinite(Number(waitSec))
        ? `${Number(waitSec) < 60 ? `${Math.floor(Number(waitSec))}s` : formatTtftElapsedSeconds(waitSec)}`
        : '--';
      speedKind = 'waiting';
    } else if (snapshot.speedUnavailableReason === 'remote') {
      speedText = copy.remoteShort;
      speedKind = 'remote';
    } else if (snapshot.tps != null && Number.isFinite(Number(snapshot.tps)) && Number(snapshot.tps) >= 0) {
      const n = Number(snapshot.tps);
      speedText = `${n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, '')} tok/s`;
      speedKind = phase === 'streaming' ? 'streaming' : 'settled';
    }

    const used = snapshot.contextUsed;
    const budget = snapshot.contextBudget;
    const hasCtx = used != null && Number.isFinite(Number(used)) && Number(used) >= 0
      && budget != null && Number.isFinite(Number(budget)) && Number(budget) > 0;
    const contextPct = hasCtx ? clamp((Number(used) / Number(budget)) * 100, 0, 100) : null;
    const contextText = hasCtx
      ? `${formatCompactTok(used)} / ${formatCompactTok(budget)}`
      : '-- / --';

    const hasCache = snapshot.cacheHitPct != null && Number.isFinite(Number(snapshot.cacheHitPct)) && Number(snapshot.cacheHitPct) >= 0;
    const cacheText = hasCache
      ? `${copy.cacheLabel} ${Number(snapshot.cacheHitPct) === 0 ? '0%' : `${Number(snapshot.cacheHitPct).toFixed(1).replace(/\.0$/, '')}%`}`
      : `${copy.cacheLabel} --`;

    const fmtBucket = (label, b) => {
      if (!b || b.status === 'no_permission') return `${label} ${copy.noPermShort}`;
      if (b.status === 'stale') return `${label} ${copy.staleShort}`;
      if (b.remainingFraction != null && Number.isFinite(Number(b.remainingFraction))) {
        return `${label} ${formatQuotaPct(b.remainingFraction)}`;
      }
      if (b.remainingPct != null && Number.isFinite(Number(b.remainingPct))) {
        return `${label} ${formatQuotaPct(Number(b.remainingPct) / 100)}`;
      }
      return `${label} ${copy.unknownShort}`;
    };

    const quota5hText = fmtBucket('5H', snapshot.quota5h);
    const quota7dText = fmtBucket('7D', snapshot.quota7d);

    return {
      items: [
        { key: 'speed', kind: speedKind, text: speedText },
        { key: 'context', pct: contextPct, text: contextText },
        { key: 'cache', pct: hasCache ? Number(snapshot.cacheHitPct) : null, text: cacheText },
        { key: 'quota5h', label: '5H', text: quota5hText },
        { key: 'quota7d', label: '7D', text: quota7dText }
      ],
      hasQuotaMoreBadge: false,
      hasSecondStatusLine: false
    };
  }

  function stripComposerQuotaMoreBadge(root) {
    if (!root) return { removedCount: 0, uppercasedCount: 0 };
    let removedCount = 0;
    let uppercasedCount = 0;
    const moreNodes = [];
    if (typeof root.getElementById === 'function') {
      const byIdNode = root.getElementById('csb-quota-more');
      if (byIdNode) moreNodes.push(byIdNode);
    }
    if (typeof root.querySelectorAll === 'function') {
      for (const n of Array.from(root.querySelectorAll('#csb-quota-more, .csb-quota-more') || [])) {
        if (!moreNodes.includes(n)) moreNodes.push(n);
      }
    }
    for (const node of moreNodes) {
      node.hidden = true;
      node.textContent = '';
      if (node.style) node.style.display = 'none';
      removedCount += 1;
    }
    if (typeof root.querySelectorAll === 'function') {
      const qTexts = Array.from(root.querySelectorAll('#csb-quota-text-5h, #csb-quota-text-7d, .csb-quota-text') || []);
      for (const el of qTexts) {
        const cur = String(el.textContent || '');
        const next = cur.replace(/\b5h\b/g, '5H').replace(/\b7d\b/g, '7D');
        if (next !== cur) {
          el.textContent = next;
          uppercasedCount += 1;
        }
      }
    }
    return { removedCount, uppercasedCount };
  }

  function formatTaskQuotaWindowCompact(windowKey, winObs, lang = 'zh-CN') {
    const copy = getMtbCopy(lang);
    const tag = formatQuotaWindowBadge(windowKey);
    if (!winObs || typeof winObs !== 'object') return `${tag} ${copy.unavailableTag}`;
    const status = String(winObs.status || 'unavailable');
    if ((status === 'observed' || status === 'reconciled_real') && winObs.deltaPp != null && Number.isFinite(Number(winObs.deltaPp))) {
      const val = Number(winObs.deltaPp);
      const formatted = val >= 10 ? val.toFixed(0)
        : (val >= 0.1 ? val.toFixed(1).replace(/\.0$/, '')
          : (val >= 0.01 ? val.toFixed(2) : '<0.01'));
      return `${tag} −${formatted}% ${copy.observedTag}`;
    }
    if (status === 'estimated') {
      if (winObs.deltaPp != null && Number.isFinite(Number(winObs.deltaPp))) {
        const val = Number(winObs.deltaPp);
        const formatted = val >= 10 ? val.toFixed(0)
          : (val >= 0.1 ? val.toFixed(1).replace(/\.0$/, '')
            : (val >= 0.01 ? val.toFixed(2) : '<0.01'));
        return `≈${tag} −${formatted}%`;
      }
      return `≈${tag} ${copy.pendingSyncTag}`;
    }
    if (status === 'observed_zero') {
      return `${tag} 0% ${copy.observedTag}`;
    }
    if (status === 'pending_sync') return `${tag} ${copy.pendingSyncTag}`;
    if (status === 'concurrent_ambiguous') return `${tag} ${copy.concurrentTag}`;
    if (status === 'reset_crossed') return `${tag} ${copy.resetTag}`;
    if (status === 'rebounded') return `${tag} ${copy.reboundedTag}`;
    if (status === 'account_switched') return `${tag} ${copy.switchedTag}`;
    if (status === 'missing_start' || status === 'missing_end' || status === 'stale_snapshot') return `${tag} ${copy.missingTag}`;
    return `${tag} ${copy.unavailableTag}`;
  }

  function formatTurnFooterCompactLine(turnData = {}, lang = 'zh-CN') {
    const copy = getMtbCopy(lang);
    const parts = [];
    if (turnData.inputTokens != null && Number.isFinite(Number(turnData.inputTokens))) {
      parts.push(`↑ ${formatCompactTok(turnData.inputTokens)}`);
    }
    if (turnData.outputTokens != null && Number.isFinite(Number(turnData.outputTokens))) {
      parts.push(`↓ ${formatCompactTok(turnData.outputTokens)}`);
    }
    if (turnData.cacheHitPct != null && Number.isFinite(Number(turnData.cacheHitPct))) {
      const c = Number(turnData.cacheHitPct);
      parts.push(`${copy.cacheLabel} ${c === 0 ? '0%' : `${c.toFixed(1).replace(/\.0$/, '')}%`}`);
    }
    const obs = turnData.taskQuotaObservation;
    if (obs && obs.isTaskTerminalReply !== false && obs.windows) {
      if (obs.windows['5h']) parts.push(formatTaskQuotaWindowCompact('5h', obs.windows['5h'], lang));
      if (obs.windows.weekly) parts.push(formatTaskQuotaWindowCompact('weekly', obs.windows.weekly, lang));
    }
    return parts.join(' · ');
  }

  const MTB_PROD_CSS = `
    .ag-v2-mtb-root {
      --ag-mtb-height: 40px;
      --ag-mtb-pad-x: 5px;
      --ag-mtb-slot: 38px;
      --ag-mtb-gap: 3px;
      --ag-mtb-sub-gap: 3px;
      --ag-mtb-step: calc(var(--ag-mtb-slot) + var(--ag-mtb-sub-gap));
      --ag-mtb-close-w: 28px;
      --ag-mtb-close-offset: calc(var(--ag-mtb-close-w) + var(--ag-mtb-sub-gap));
      --ag-mtb-radius: 13px;

      --ag-mtb-speed-mult: 1;
      --ag-mtb-ease-morph: cubic-bezier(0.2, 0.8, 0.2, 1);
      --ag-mtb-ease-flip: cubic-bezier(0.2, 0.8, 0.2, 1);
      --ag-mtb-dur-open: calc(200ms * var(--ag-mtb-speed-mult));
      --ag-mtb-dur-close: calc(200ms * var(--ag-mtb-speed-mult));
      --ag-mtb-dur-pill: calc(190ms * var(--ag-mtb-speed-mult));
      --ag-mtb-dur-flip: calc(220ms * var(--ag-mtb-speed-mult));

      --ag-mtb-micro-scale: 1;
      --ag-mtb-micro-font-size: 10px;
      --ag-mtb-metric-icon-size: 17px;
      --ag-mtb-micro-wrap-h: 12px;

      --ag-mtb-surface: var(--ag-unified-bg, var(--ag-bg-card, #181818));
      --ag-mtb-border: var(--ag-border-card, rgba(255, 255, 255, 0.09));
      --ag-mtb-border-subtle: var(--ag-border-subtle, rgba(255, 255, 255, 0.08));
      --ag-mtb-text-primary: var(--ag-host-fg, var(--ag-text-primary, #ececef));
      --ag-mtb-text-secondary: var(--ag-host-fg-secondary, var(--ag-text-secondary, #c8c8d0));
      --ag-mtb-text-muted: var(--ag-host-fg-muted, var(--ag-text-muted, #8a8a94));
      --ag-mtb-btn-bg: var(--ag-btn-bg, transparent);
      --ag-mtb-btn-hover: var(--ag-btn-hover, rgba(255, 255, 255, 0.08));
      --ag-mtb-btn-active: var(--ag-btn-active, rgba(255, 255, 255, 0.14));
      --ag-mtb-tray-bg: rgba(255, 255, 255, 0.05);
      --ag-mtb-tray-border: rgba(255, 255, 255, 0.07);
      --ag-mtb-accent: var(--ag-host-accent, var(--primary, #3274f6));
      --ag-mtb-warn: var(--ag-ring-warn, #f59e0b);
      --ag-mtb-danger: var(--ag-ring-danger, #ef4444);
      --ag-mtb-ring-track: var(--ag-border-subtle, rgba(255, 255, 255, 0.16));
      --ag-mtb-pill-blue: var(--ag-host-accent, var(--primary, #3274f6));
      --ag-mtb-pill-shadow: 0 3px 12px color-mix(in srgb, var(--ag-mtb-pill-blue) 38%, transparent), inset 0 1px 0 rgba(255, 255, 255, 0.22);
      --ag-mtb-cli-mono: #ffffff;
      --ag-mtb-cli-custom-color: var(--ag-custom-cli-icon, var(--ag-mtb-accent));

      display: inline-flex;
      align-items: center;
      justify-content: center;
      max-width: 100%;
      box-sizing: border-box;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      user-select: none;
    }
    .ag-v2-mtb-root[hidden] {
      display: none !important;
    }
    .ag-v2-mtb-root *,
    .ag-v2-mtb-root *::before,
    .ag-v2-mtb-root *::after {
      box-sizing: border-box;
    }
    .ag-v2-mtb-root[data-label-size="xs"] {
      --ag-mtb-micro-scale: 1;
      --ag-mtb-micro-font-size: 9px;
    }
    .ag-v2-mtb-root[data-label-size="sm"] {
      --ag-mtb-micro-scale: 1;
      --ag-mtb-micro-font-size: 10px;
    }
    .ag-v2-mtb-root[data-label-size="md"] {
      --ag-mtb-micro-scale: 1;
      --ag-mtb-micro-font-size: 11px;
    }
    .ag-v2-mtb-root[data-compact="true"] {
      --ag-mtb-height: 36px;
      --ag-mtb-pad-x: 4px;
      --ag-mtb-slot: 34px;
      --ag-mtb-gap: 2px;
      --ag-mtb-sub-gap: 2px;
      --ag-mtb-close-w: 24px;
      --ag-mtb-radius: 11px;
    }

    .ag-v2-mtb-root { gap: 4px; }
    .ag-v2-mtb-root[data-width-tier="full"] {
      --ag-mtb-height: 36px; --ag-mtb-pad-x: 5px; --ag-mtb-slot: 42px;
      --ag-mtb-gap: 4px; --ag-mtb-sub-gap: 3px; --ag-mtb-close-w: 26px; --ag-mtb-radius: 12px;
    }
    .ag-v2-mtb-root[data-width-tier="compact-labels"],
    .ag-v2-mtb-root[data-width-tier="merged"],
    .ag-v2-mtb-root[data-width-tier="minimal"] {
      --ag-mtb-height: 34px; --ag-mtb-pad-x: 4px; --ag-mtb-slot: 34px;
      --ag-mtb-gap: 2px; --ag-mtb-sub-gap: 2px; --ag-mtb-close-w: 24px; --ag-mtb-radius: 11px;
    }
    .ag-v2-mtb-root[data-width-tier="compact-labels"] .ag-v2-mtb-unit-label { display: none !important; }
    .ag-v2-mtb-root[data-width-tier="merged"]:not([data-merged-expanded="true"]) #ag-v2-mtb-group-ttft,
    .ag-v2-mtb-root[data-width-tier="merged"]:not([data-merged-expanded="true"]) #ag-v2-mtb-group-stats { display: none !important; }
    .ag-v2-mtb-root:not([data-width-tier="merged"]) #ag-v2-mtb-slot-merged { display: none !important; }
    .ag-v2-mtb-root[data-width-tier="minimal"] #ag-v2-mtb-slot-ring-secondary,
    .ag-v2-mtb-root[data-width-tier="minimal"] #ag-v2-mtb-group-ttft,
    .ag-v2-mtb-root[data-width-tier="minimal"] #ag-v2-mtb-group-stats,
    .ag-v2-mtb-root[data-width-tier="minimal"] #ag-v2-mtb-slot-merged { display: none !important; }

    .ag-v2-mtb-shell {
      display: inline-flex; align-items: center; justify-content: center; gap: var(--ag-mtb-gap);
      height: var(--ag-mtb-height); max-width: 480px; padding: 0 var(--ag-mtb-pad-x);
      border-radius: var(--ag-mtb-radius); background: transparent;
      border: 1px solid transparent;
      -webkit-app-region: no-drag;
      contain: layout style; overflow: visible; opacity: 1;
      transition: max-width var(--ag-mtb-dur-open) var(--ag-mtb-ease-morph), opacity var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph), padding var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph), border-width var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph);
    }
    .ag-v2-mtb-root[data-retracted="true"] .ag-v2-mtb-shell {
      max-width: 0 !important; opacity: 0 !important; padding-left: 0 !important; padding-right: 0 !important;
      border-width: 0 !important; box-shadow: none !important; pointer-events: none !important; overflow: hidden !important;
    }
    .ag-v2-mtb-retract-handle {
      appearance: none; display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 28px; padding: 0; margin: 0; border-radius: 999px;
      border: 1px solid var(--ag-mtb-border); background: var(--ag-mtb-surface); color: var(--ag-mtb-text-secondary);
      cursor: pointer; outline: none; flex: 0 0 auto;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.22, 1.12, 0.36, 1);
    }
    .ag-v2-mtb-retract-handle:hover { background: var(--ag-mtb-btn-hover); color: var(--ag-mtb-text-primary); border-color: var(--ag-mtb-accent); }
    .ag-v2-mtb-retract-handle:active:not(:disabled) { transform: scale(0.93); }
    .ag-v2-mtb-retract-handle:focus-visible { box-shadow: 0 0 0 2px var(--ag-mtb-accent); }
    .ag-v2-mtb-retract-handle[hidden] { display: none !important; }
    .ag-v2-mtb-retract-handle svg { width: 13px; height: 13px; display: block; transition: transform var(--ag-mtb-dur-open) var(--ag-mtb-ease-morph); }
    .ag-v2-mtb-root[data-retracted="false"] .ag-v2-mtb-retract-handle svg { transform: rotate(180deg); }
    .ag-v2-mtb-track { display: contents; }
    #ag-v2-mtb-slot-ring-primary { order: 1; }
    #ag-v2-mtb-slot-ring-secondary { order: 2; }
    #ag-v2-mtb-group-ttft { order: 3; }
    #ag-v2-mtb-slot-merged { order: 3; }
    #ag-v2-mtb-group-stats { order: 4; }
    #ag-v2-mtb-slot-cli { order: 5; }
    @keyframes ag-v2-mtb-popover-in {
      from {
        opacity: 0;
        transform: translate3d(0, -4px, 0) scale(0.96);
      }
      to {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }
    }
    .ag-v2-mtb-quota-preview {
      display: none; position: absolute; top: calc(100% + 5px); inset-inline-start: 0;
      z-index: 1; min-width: 86px; max-width: min(260px, calc(100vw - 16px)); padding: 6px 9px; border-radius: 8px;
      border: 1px solid var(--ag-mtb-border); background: var(--ag-mtb-surface);
      color: var(--ag-mtb-text-primary); font-size: 11px; line-height: 1.5;
      text-align: start; white-space: pre-line; pointer-events: none;
      box-shadow: 0 4px 12px rgba(0,0,0,.14);
      transform-origin: top left;
      will-change: transform, opacity;
      animation: ag-v2-mtb-popover-in 180ms cubic-bezier(0.22, 1.12, 0.36, 1) both;
    }
    .ag-v2-mtb-root:not([data-retracted="true"]) #ag-v2-mtb-slot-ring-primary:is(:hover, :focus-visible) .ag-v2-mtb-quota-preview:not([popover]):not([hidden]):not([aria-hidden="true"]):not(:empty) { display: block; }
    .ag-v2-mtb-quota-preview:popover-open { display: block; }
    .ag-v2-mtb-quota-preview[hidden],
    .ag-v2-mtb-quota-preview[aria-hidden="true"] { display: none !important; opacity: 0; }
    .ag-v2-mtb-quota-preview[popover] { position: fixed; inset: auto; margin: 0; }
    .ag-v2-mtb-ring-pct {
      position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
      font-size: 5.5px; font-weight: 500; line-height: 1; letter-spacing: -0.04em;
      font-variant-numeric: tabular-nums; color: var(--ag-mtb-text-primary); pointer-events: none;
      transition: color 160ms ease, opacity 150ms ease;
    }
    #ag-v2-mtb-context-pct {
      inset: auto;
      right: calc(50% - 12px);
      bottom: calc(50% - 12px);
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 12px; height: 9px; padding: 0 1.5px; box-sizing: border-box;
      border-radius: 3.5px;
      background: color-mix(in srgb, var(--ag-mtb-surface) 86%, transparent);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--ag-mtb-border) 92%, transparent), 0 1px 2px rgba(0, 0, 0, 0.34);
      font-size: 6.5px; font-weight: 500; line-height: 1; letter-spacing: -0.03em;
      white-space: nowrap; z-index: 3;
    }
    #ag-v2-mtb-slot-ring-secondary .ag-v2-mtb-svg--ring { width: 24px; height: 24px; }

    .ag-v2-mtb-slot {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--ag-mtb-slot);
      height: calc(var(--ag-mtb-height) - 6px);
      padding: 0;
      margin: 0;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: var(--ag-mtb-text-primary);
      cursor: pointer;
      outline: none;
      flex: 0 0 auto;
      transition: background-color 140ms ease, color 150ms ease, transform 120ms cubic-bezier(0.22, 1.12, 0.36, 1);
    }
    .ag-v2-mtb-slot:hover {
      background: var(--ag-mtb-btn-hover);
    }
    .ag-v2-mtb-slot:active:not(:disabled):not([aria-disabled="true"]) {
      background: var(--ag-mtb-btn-active);
      transform: scale(0.94);
    }
    .ag-v2-mtb-slot:focus-visible,
    .ag-v2-mtb-sub-btn:focus-visible,
    .ag-v2-mtb-close-btn:focus-visible {
      box-shadow: 0 0 0 2px rgba(50, 116, 246, 0.78);
    }
    .ag-v2-mtb-slot--accent {
      color: var(--ag-mtb-accent);
    }
    .ag-v2-mtb-slot[data-slot="cli"] {
      transition: background-color 140ms ease, color 150ms ease, transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #ag-v2-mtb-root .ag-v2-mtb-slot[data-slot="cli"]:active:not(:disabled):not([aria-disabled="true"]) {
      transform: scale(0.92);
    }
    .ag-v2-mtb-slot[data-slot="cli"][data-cli-color-mode="accent"] {
      color: var(--ag-mtb-accent);
    }
    .ag-v2-mtb-slot[data-slot="cli"][data-cli-color-mode="mono"] {
      color: var(--ag-mtb-cli-mono);
    }
    .ag-v2-mtb-slot[data-slot="cli"][data-cli-color-mode="custom"] {
      color: var(--ag-mtb-cli-custom-color);
    }
    .ag-v2-mtb-slot[data-selected="true"] {
      background: var(--ag-mtb-btn-hover);
    }

    .ag-v2-mtb-corner-tag {
      position: absolute;
      bottom: 1px;
      font-size: 7px;
      line-height: 1;
      font-weight: 500;
      letter-spacing: -0.02em;
      pointer-events: none;
      color: var(--ag-mtb-text-muted);
      opacity: 0.48;
      transition: opacity 150ms ease, color 150ms ease, transform 150ms ease;
    }
    .ag-v2-mtb-corner-tag--bl {
      left: 2px;
    }
    .ag-v2-mtb-corner-tag--br {
      right: 2px;
    }
    .ag-v2-mtb-corner-tag[data-active="true"] {
      color: var(--ag-mtb-text-primary);
      opacity: 0.96;
    }
    @keyframes ag-v2-mtb-ring-spin-pulse {
      0% { transform: rotate(0deg) scale(1); }
      45% { transform: rotate(180deg) scale(1.06); }
      100% { transform: rotate(360deg) scale(1); }
    }
    .ag-v2-mtb-slot[data-refreshing="true"] .ag-v2-mtb-svg--ring {
      animation: ag-v2-mtb-ring-spin-pulse 540ms cubic-bezier(0.22, 1, 0.36, 1) 1;
    }
    #ag-v2-mtb-root[data-page-hidden="true"] .ag-v2-mtb-slot[data-refreshing="true"] .ag-v2-mtb-svg--ring {
      animation: none !important;
    }
    .ag-v2-mtb-sub-btn[data-pinned="true"]::after {
      content: "";
      position: absolute;
      top: 3px;
      right: 3px;
      width: 4px;
      height: 4px;
      border-radius: 999px;
      background: var(--ag-mtb-accent);
      pointer-events: none;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"][data-pinned="true"]::after {
      background: #ffffff;
    }

    .ag-v2-mtb-ring-track {
      stroke: var(--ag-mtb-ring-track);
    }
    .ag-v2-mtb-ring-arc {
      transition: stroke-dashoffset 260ms var(--ag-mtb-ease-morph), stroke 180ms ease;
    }
    .ag-v2-mtb-ring-arc--primary {
      stroke: var(--ag-mtb-warn);
    }
    .ag-v2-mtb-slot[data-status="danger"] .ag-v2-mtb-ring-arc--primary {
      stroke: var(--ag-mtb-danger);
    }
    .ag-v2-mtb-slot[data-status="accent"] .ag-v2-mtb-ring-arc--primary {
      stroke: var(--ag-mtb-accent);
    }
    .ag-v2-mtb-slot[data-status="normal"] .ag-v2-mtb-ring-arc--primary {
      stroke: #22c55e;
    }
    .ag-v2-mtb-ring-arc--secondary {
      stroke: var(--ag-mtb-text-primary);
    }
    .ag-v2-mtb-slot[data-status="warn"] .ag-v2-mtb-ring-arc--secondary {
      stroke: var(--ag-mtb-warn);
    }
    .ag-v2-mtb-slot[data-status="danger"] .ag-v2-mtb-ring-arc--secondary {
      stroke: var(--ag-mtb-danger);
    }

    .ag-v2-mtb-group {
      position: relative;
      display: inline-flex;
      align-items: center;
      height: calc(var(--ag-mtb-height) - 6px);
      width: var(--ag-mtb-slot);
      flex: 0 0 auto;
      border-radius: 10px;
      background: transparent;
      box-shadow: inset 0 0 0 1px transparent;
      transition:
        width var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph),
        background-color 180ms ease,
        box-shadow 180ms ease;
    }
    .ag-v2-mtb-group[data-open="true"] {
      width: calc(
        var(--ag-mtb-close-offset) +
        var(--ag-mtb-count, 3) * var(--ag-mtb-slot) +
        (var(--ag-mtb-count, 3) - 1) * var(--ag-mtb-sub-gap)
      );
      background: var(--ag-mtb-tray-bg);
      box-shadow: inset 0 0 0 1px var(--ag-mtb-tray-border);
      transition:
        width var(--ag-mtb-dur-open) var(--ag-mtb-ease-morph),
        background-color 180ms ease,
        box-shadow 180ms ease;
    }
    .ag-v2-mtb-group-stage {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: visible;
    }

    .ag-v2-mtb-close-btn {
      position: absolute;
      left: 0;
      top: 50%;
      width: var(--ag-mtb-close-w);
      height: 100%;
      padding: 0;
      margin: 0;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--ag-mtb-text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      outline: none;
      opacity: 0;
      pointer-events: none;
      transform: translateY(-50%) scale(0.76);
      transition:
        opacity calc(180ms * var(--ag-mtb-speed-mult)) ease,
        transform var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph),
        background-color 140ms ease,
        color 140ms ease;
    }
    .ag-v2-mtb-close-btn::after {
      content: "";
      position: absolute;
      right: -2px;
      top: 22%;
      bottom: 22%;
      width: 1px;
      background: var(--ag-mtb-border-subtle);
      opacity: 0;
      transition: opacity 160ms ease;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-close-btn {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(-50%) scale(1);
      transition:
        opacity calc(200ms * var(--ag-mtb-speed-mult)) ease calc(45ms * var(--ag-mtb-speed-mult)),
        transform var(--ag-mtb-dur-open) var(--ag-mtb-ease-morph),
        background-color 140ms ease,
        color 140ms ease;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-close-btn::after {
      opacity: 1;
    }
    .ag-v2-mtb-close-btn:hover {
      background: var(--ag-mtb-btn-hover);
      color: var(--ag-mtb-text-primary);
    }
    .ag-v2-mtb-close-btn:active {
      background: var(--ag-mtb-btn-active);
    }
    #ag-v2-mtb-root .ag-v2-mtb-group[data-open="true"] button.ag-v2-mtb-close-btn:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateY(-50%) scale(0.97);
    }
    .ag-v2-mtb-close-svg {
      width: 13px;
      height: 13px;
      display: block;
    }

    .ag-v2-mtb-pill {
      position: absolute;
      top: 0;
      left: 0;
      width: var(--ag-mtb-slot);
      height: 100%;
      border-radius: 9px;
      background: var(--ag-mtb-pill-blue);
      box-shadow: var(--ag-mtb-pill-shadow);
      opacity: 0;
      pointer-events: none;
      z-index: 1;
      transform: translateX(0px) scale(0.86);
      transition:
        transform var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph),
        opacity calc(180ms * var(--ag-mtb-speed-mult)) ease;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-pill {
      opacity: 1;
      transform: translateX(
        calc(var(--ag-mtb-close-offset) + var(--ag-mtb-active-idx, 0) * var(--ag-mtb-step))
      ) scale(1);
      transition:
        transform var(--ag-mtb-dur-pill) var(--ag-mtb-ease-morph),
        opacity calc(190ms * var(--ag-mtb-speed-mult)) ease;
    }

    .ag-v2-mtb-sub-btn {
      position: absolute;
      top: 0;
      left: 0;
      width: var(--ag-mtb-slot);
      height: 100%;
      padding: 0;
      margin: 0;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: var(--ag-mtb-text-primary);
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      outline: none;
      z-index: 2;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translateX(calc((var(--ag-mtb-idx, 0) - var(--ag-mtb-active-idx, 0)) * 8px)) scale(0.76);
      transition:
        transform var(--ag-mtb-dur-close) var(--ag-mtb-ease-morph),
        opacity calc(170ms * var(--ag-mtb-speed-mult)) ease,
        background-color 140ms ease,
        color 160ms ease;
    }
    .ag-v2-mtb-sub-btn[data-active="true"] {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      z-index: 3;
      transform: translateX(0px) scale(1);
    }
    .ag-v2-mtb-group[data-open="false"] .ag-v2-mtb-sub-btn[data-active="false"] {
      visibility: hidden;
    }
    .ag-v2-mtb-group[data-open="false"] .ag-v2-mtb-sub-btn[data-active="true"]:hover {
      background: var(--ag-mtb-btn-hover);
    }
    .ag-v2-mtb-group[data-open="false"] .ag-v2-mtb-sub-btn[data-active="true"]:active {
      background: var(--ag-mtb-btn-active);
    }
    #ag-v2-mtb-root .ag-v2-mtb-group[data-open="false"] button.ag-v2-mtb-sub-btn[data-active="true"]:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateX(0px) scale(0.97);
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translateX(
        calc(var(--ag-mtb-close-offset) + var(--ag-mtb-idx, 0) * var(--ag-mtb-step))
      ) scale(1);
      transition:
        transform var(--ag-mtb-dur-open) var(--ag-mtb-ease-morph),
        opacity calc(210ms * var(--ag-mtb-speed-mult)) ease calc(25ms * var(--ag-mtb-speed-mult)),
        background-color 140ms ease,
        color 160ms ease;
    }
    #ag-v2-mtb-root .ag-v2-mtb-group[data-open="true"] button.ag-v2-mtb-sub-btn:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateX(
        calc(var(--ag-mtb-close-offset) + var(--ag-mtb-idx, 0) * var(--ag-mtb-step))
      ) scale(0.97);
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="false"]:hover {
      background: var(--ag-mtb-btn-hover);
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="false"]:active {
      background: var(--ag-mtb-btn-active);
    }
    .ag-v2-mtb-sub-btn--accent {
      color: var(--ag-mtb-accent);
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn--accent[data-active="true"],
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] {
      color: #ffffff;
    }
    #ag-v2-mtb-group-stats .ag-v2-mtb-sub-btn--accent {
      color: var(--ag-mtb-accent);
    }
    #ag-v2-mtb-group-stats .ag-v2-mtb-pill {
      background: color-mix(in srgb, var(--ag-mtb-accent) 15%, var(--ag-mtb-btn-hover));
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-mtb-accent) 30%, transparent);
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-needle-core {
      fill: #ffffff;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-micro-text {
      color: #ffffff;
    }

    .ag-v2-mtb-disclosure {
      position: absolute;
      right: 3px;
      bottom: 3px;
      width: 0;
      height: 0;
      border-style: solid;
      border-width: 0 0 4.5px 4.5px;
      border-color: transparent transparent var(--ag-mtb-text-muted) transparent;
      opacity: 0.66;
      pointer-events: none;
      z-index: 4;
      transition: opacity 150ms ease, transform 150ms ease;
    }
    .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-disclosure {
      opacity: 0;
      transform: scale(0.5);
    }

    .ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able {
      width: calc(3 * var(--ag-mtb-slot) + 2 * var(--ag-mtb-gap));
    }
    .ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able .ag-v2-mtb-close-btn,
    .ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able .ag-v2-mtb-pill,
    .ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able .ag-v2-mtb-disclosure {
      opacity: 0;
      pointer-events: none;
      visibility: hidden;
    }
    .ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able .ag-v2-mtb-sub-btn {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      z-index: 2;
      transform: translateX(
        calc(var(--ag-mtb-idx, 0) * (var(--ag-mtb-slot) + var(--ag-mtb-gap)))
      ) scale(1);
    }
    #ag-v2-mtb-root[data-layout="flat"] .ag-v2-mtb-group--flat-able button.ag-v2-mtb-sub-btn:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateX(
        calc(var(--ag-mtb-idx, 0) * (var(--ag-mtb-slot) + var(--ag-mtb-gap)))
      ) scale(0.97);
    }

    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft {
      width: calc(2 * var(--ag-mtb-slot) + var(--ag-mtb-gap));
    }
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft #ag-v2-mtb-tool-ttft,
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft #ag-v2-mtb-tool-tok-speed {
      transform: translateX(0) scale(1);
      transition: opacity 180ms ease, transform 220ms var(--ag-mtb-ease-morph, ease), visibility 0s linear 0s;
    }
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft button#ag-v2-mtb-tool-ttft:active:not(:disabled):not([aria-disabled="true"]),
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft button#ag-v2-mtb-tool-tok-speed:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateX(0) scale(0.97);
    }
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft #ag-v2-mtb-tool-account-switch {
      transform: translateX(calc(var(--ag-mtb-slot) + var(--ag-mtb-gap))) scale(1);
    }
    .ag-v2-mtb-root[data-layout="flat"] #ag-v2-mtb-group-ttft button#ag-v2-mtb-tool-account-switch:active:not(:disabled):not([aria-disabled="true"]) {
      transform: translateX(calc(var(--ag-mtb-slot) + var(--ag-mtb-gap))) scale(0.97);
    }
    .ag-v2-mtb-root[data-layout="flat"][data-status-slot="ttft"] #ag-v2-mtb-group-ttft #ag-v2-mtb-tool-tok-speed,
    .ag-v2-mtb-root[data-layout="flat"][data-status-slot="tok-speed"] #ag-v2-mtb-group-ttft #ag-v2-mtb-tool-ttft {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translateX(0) scale(.72);
      transition: opacity 140ms ease, transform 200ms ease, visibility 0s linear 200ms;
    }

    .ag-v2-mtb-svg {
      width: 19px;
      height: 19px;
      display: block;
      flex-shrink: 0;
    }
    .ag-v2-mtb-svg--account {
      width: 20px;
      height: 20px;
    }
    .ag-v2-mtb-sub-btn--metric {
      justify-content: center;
      gap: 1px;
      padding: 1px 2px;
      overflow: visible;
    }
    .ag-v2-mtb-icon-box {
      width: var(--ag-mtb-metric-icon-size, 17px);
      height: var(--ag-mtb-metric-icon-size, 17px);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      contain: layout style;
    }
    .ag-v2-mtb-svg--hg {
      width: calc(var(--ag-mtb-metric-icon-size, 17px) - 1px);
      height: calc(var(--ag-mtb-metric-icon-size, 17px) - 1px);
      transform-origin: center center;
      animation: none;
      will-change: auto;
    }
    .ag-v2-mtb-hg-sand-top {
      transform-origin: 12px 10.85px;
      animation: none;
    }
    .ag-v2-mtb-hg-sand-bot {
      transform-origin: 12px 18.25px;
      animation: none;
    }
    .ag-v2-mtb-hg-stream {
      animation: none;
    }
    .ag-v2-mtb-root[data-status-slot="ttft"] .ag-v2-mtb-svg--hg,
    #ag-v2-mtb-tool-ttft:hover .ag-v2-mtb-svg--hg {
      animation: ag-v2-mtb-hg-flip 3.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
      will-change: transform;
    }
    .ag-v2-mtb-root[data-status-slot="ttft"] .ag-v2-mtb-hg-sand-top,
    #ag-v2-mtb-tool-ttft:hover .ag-v2-mtb-hg-sand-top {
      animation: ag-v2-mtb-hg-top-drain 3.2s linear infinite;
    }
    .ag-v2-mtb-root[data-status-slot="ttft"] .ag-v2-mtb-hg-sand-bot,
    #ag-v2-mtb-tool-ttft:hover .ag-v2-mtb-hg-sand-bot {
      animation: ag-v2-mtb-hg-bot-fill 3.2s linear infinite;
    }
    .ag-v2-mtb-root[data-status-slot="ttft"] .ag-v2-mtb-hg-stream,
    #ag-v2-mtb-tool-ttft:hover .ag-v2-mtb-hg-stream {
      animation: ag-v2-mtb-hg-stream 3.2s linear infinite;
    }
    @keyframes ag-v2-mtb-hg-flip {
      0%, 68% { transform: rotate(0deg); }
      88%, 100% { transform: rotate(180deg); }
    }
    @keyframes ag-v2-mtb-hg-top-drain {
      0% { transform: scaleY(1); opacity: 0.96; }
      68%, 100% { transform: scaleY(0.14); opacity: 0.36; }
    }
    @keyframes ag-v2-mtb-hg-bot-fill {
      0% { transform: scaleY(0.16); opacity: 0.42; }
      68%, 100% { transform: scaleY(1); opacity: 0.96; }
    }
    @keyframes ag-v2-mtb-hg-stream {
      0%, 66% { opacity: 0.92; transform: translateY(0); }
      70%, 100% { opacity: 0; transform: translateY(1px); }
    }
    .ag-v2-mtb-svg--gauge {
      width: var(--ag-mtb-metric-icon-size, 17px);
      height: var(--ag-mtb-metric-icon-size, 17px);
      overflow: visible;
    }
    .ag-v2-mtb-needle-idle-sway {
      transform-origin: 12px 15.2px;
      animation: none;
      will-change: auto;
    }
    #ag-v2-mtb-tool-tok-speed:hover .ag-v2-mtb-needle-idle-sway {
      animation: ag-v2-mtb-needle-idle 3.4s ease-in-out infinite;
      will-change: transform;
    }
    .ag-v2-mtb-root[data-speed-phase="streaming"] .ag-v2-mtb-needle-idle-sway {
      animation: ag-v2-mtb-needle-live 1.6s ease-in-out infinite;
      will-change: transform;
    }
    @keyframes ag-v2-mtb-needle-idle {
      0%, 100% { transform: rotate(0deg); }
      28% { transform: rotate(6.5deg); }
      62% { transform: rotate(-5.5deg); }
      84% { transform: rotate(2.5deg); }
    }
    @keyframes ag-v2-mtb-needle-live {
      0%, 100% { transform: rotate(0deg); }
      50% { transform: rotate(2.5deg); }
    }
    .ag-v2-mtb-needle-core {
      transition: fill 160ms ease;
      animation: none;
    }
    .ag-v2-mtb-root[data-speed-phase="streaming"] .ag-v2-mtb-needle-core,
    #ag-v2-mtb-tool-tok-speed:hover .ag-v2-mtb-needle-core {
      animation: ag-v2-mtb-needle-core-breath 3.4s ease-in-out infinite;
    }
    @keyframes ag-v2-mtb-needle-core-breath {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.68; }
    }
    .ag-v2-mtb-micro-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: var(--ag-mtb-micro-wrap-h, 12px);
      min-height: var(--ag-mtb-micro-font-size, 10px);
      margin-top: 0;
      overflow: visible;
      pointer-events: none;
    }
    .ag-v2-mtb-micro-text {
      display: inline-block;
      font-size: var(--ag-mtb-micro-font-size, 10px);
      line-height: 1;
      font-weight: 450;
      letter-spacing: -0.01em;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      color: var(--ag-mtb-text-primary);
      transform: none;
      transform-origin: center center;
      transition: color 160ms ease, font-size 120ms ease;
    }
    .ag-v2-mtb-root[data-ttft-running="true"] #ag-v2-mtb-ttft-label {
      color: var(--ag-mtb-text-primary);
    }

    [data-theme="light"] .ag-v2-mtb-root,
    :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root,
    :host([data-panel-tone="light"]) .ag-v2-mtb-root {
      --ag-mtb-surface: var(--ag-panel-card, var(--ag-host-card, var(--ag-bg-card, #ffffff)));
      --ag-mtb-border: var(--ag-host-control-border, rgba(24, 24, 27, 0.12));
      --ag-mtb-border-subtle: var(--ag-host-border, rgba(24, 24, 27, 0.1));
      --ag-mtb-text-primary: var(--ag-host-fg, #18181b);
      --ag-mtb-text-secondary: var(--ag-host-fg-secondary, #52525b);
      --ag-mtb-text-muted: var(--ag-host-fg-muted, #71717a);
      --ag-mtb-btn-hover: rgba(24, 24, 27, 0.06);
      --ag-mtb-btn-active: rgba(24, 24, 27, 0.12);
      --ag-mtb-tray-bg: var(--ag-panel-row-bg, rgba(24, 24, 27, 0.045));
      --ag-mtb-tray-border: rgba(24, 24, 27, 0.09);
      --ag-mtb-ring-track: rgba(24, 24, 27, 0.14);
      --ag-mtb-cli-mono: var(--ag-host-fg, #18181b);
    }
    :host([data-founder-gold-theme="true"]) .ag-v2-mtb-root {
      --ag-mtb-border: rgba(245, 196, 81, 0.38);
      --ag-mtb-border-subtle: rgba(245, 196, 81, 0.24);
    }
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-founder-gold-theme="true"]) .ag-v2-mtb-root,
    [data-theme="light"][data-founder-gold-theme="true"] .ag-v2-mtb-root {
      --ag-mtb-surface: #FDFBF7;
      --ag-mtb-border: rgba(154, 100, 12, 0.36);
      --ag-mtb-border-subtle: rgba(154, 100, 12, 0.22);
      --ag-mtb-text-primary: #181510;
      --ag-mtb-text-secondary: #574C3A;
      --ag-mtb-text-muted: #665842;
      --ag-mtb-btn-hover: rgba(138, 90, 0, 0.07);
      --ag-mtb-btn-active: rgba(138, 90, 0, 0.13);
      --ag-mtb-tray-bg: #F5EFE2;
      --ag-mtb-tray-border: rgba(154, 100, 12, 0.20);
      --ag-mtb-ring-track: rgba(138, 90, 0, 0.18);
      --ag-mtb-cli-mono: #181510;
    }
    [data-theme="light"] .ag-v2-mtb-shell,
    :host([data-theme="light"]) .ag-v2-mtb-shell,
    :host([data-panel-tone="light"]) .ag-v2-mtb-shell {
      box-shadow:
        0 6px 18px rgba(15, 23, 42, 0.1),
        0 1px 4px rgba(15, 23, 42, 0.08);
    }
    [data-theme="light"] .ag-v2-mtb-needle-blade,
    [data-theme="light"] .ag-v2-mtb-needle-hub,
    :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-needle-blade,
    :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-needle-hub,
    :host([data-panel-tone="light"]) .ag-v2-mtb-needle-blade,
    :host([data-panel-tone="light"]) .ag-v2-mtb-needle-hub {
      fill: var(--ag-host-fg, #18181b);
    }
    [data-theme="light"] .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-needle-blade,
    [data-theme="light"] .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-needle-hub,
    :host([data-theme="light"]) .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-needle-blade,
    :host([data-theme="light"]) .ag-v2-mtb-group[data-open="true"] .ag-v2-mtb-sub-btn[data-active="true"] .ag-v2-mtb-needle-hub {
      fill: #ffffff;
    }

    :host([data-dynbg-thinking="true"]) .ag-v2-mtb-root,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .ag-v2-mtb-root {
      --ag-mtb-surface: rgba(24, 26, 34, 0.30);
      --ag-mtb-border: rgba(255, 255, 255, 0.14);
      --ag-mtb-border-subtle: rgba(255, 255, 255, 0.10);
      --ag-mtb-tray-bg: rgba(255, 255, 255, 0.08);
      --ag-mtb-tray-border: rgba(255, 255, 255, 0.14);
    }
    :host([data-dynbg-thinking="true"]) .ag-v2-mtb-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .ag-v2-mtb-shell,
    :host([data-dynbg-thinking="true"]) .ag-v2-mtb-retract-handle,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .ag-v2-mtb-retract-handle {
      background: rgba(24, 26, 34, 0.30) !important;
      border-color: rgba(255, 255, 255, 0.14) !important;
      backdrop-filter: blur(16px) saturate(1.28);
      -webkit-backdrop-filter: blur(16px) saturate(1.28);
      transition: background-color 280ms ease, border-color 280ms ease;
    }
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"]) .ag-v2-mtb-root,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .ag-v2-mtb-root {
      --ag-mtb-surface: color-mix(in srgb, var(--ag-panel-card, var(--ag-host-card, #ffffff)) 56%, transparent);
      --ag-mtb-border: var(--ag-host-control-border, rgba(15, 23, 42, 0.12));
      --ag-mtb-border-subtle: var(--ag-host-border, rgba(15, 23, 42, 0.09));
      --ag-mtb-tray-bg: color-mix(in srgb, var(--ag-panel-row-bg, var(--ag-panel-card, #ffffff)) 48%, transparent);
      --ag-mtb-tray-border: rgba(15, 23, 42, 0.09);
    }
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"]) .ag-v2-mtb-shell,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"]) .ag-v2-mtb-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .ag-v2-mtb-shell,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"]) .ag-v2-mtb-retract-handle,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"]) .ag-v2-mtb-retract-handle,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .ag-v2-mtb-retract-handle {
      background: color-mix(in srgb, var(--ag-panel-card, var(--ag-host-card, #ffffff)) 56%, transparent) !important;
      border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.12)) !important;
      backdrop-filter: blur(16px) saturate(1.28);
      -webkit-backdrop-filter: blur(16px) saturate(1.28);
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.65);
    }
    html[data-ag-thinking-active="true"] .ag-v2-mtb-root,
    :host-context(html[data-ag-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-ag-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-root,
    .ag-v2-mtb-root[data-thinking-active="true"] {
      --ag-mtb-surface: color-mix(in srgb, var(--ag-unified-bg, var(--ag-bg-card, #18181c)) 94%, rgba(24, 24, 30, 0.96));
      --ag-mtb-border: rgba(255, 255, 255, 0.14);
      --ag-mtb-border-subtle: rgba(255, 255, 255, 0.10);
      --ag-mtb-tray-bg: rgba(255, 255, 255, 0.06);
      --ag-mtb-tray-border: rgba(255, 255, 255, 0.11);
    }
    html[data-ag-thinking-active="true"] .ag-v2-mtb-shell,
    :host-context(html[data-ag-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-ag-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-shell,
    .ag-v2-mtb-root[data-thinking-active="true"] .ag-v2-mtb-shell,
    html[data-ag-thinking-active="true"] .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-ag-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    .ag-v2-mtb-root[data-thinking-active="true"] .ag-v2-mtb-retract-handle {
      background: color-mix(in srgb, var(--ag-unified-bg, var(--ag-bg-card, #18181c)) 94%, rgba(24, 24, 30, 0.96)) !important;
      border-color: rgba(255, 255, 255, 0.14) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    html[data-ag-thinking-active="true"].ag-dynbg-light .ag-v2-mtb-root,
    html[data-ag-thinking-active="true"] [data-theme="light"] .ag-v2-mtb-root,
    [data-theme="light"] .ag-v2-mtb-root[data-thinking-active="true"],
    :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .ag-v2-mtb-root,
    :host-context(html[data-ag-thinking-active="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root,
    :host-context(html[data-ag-thinking-active="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-ag-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-root {
      --ag-mtb-surface: color-mix(in srgb, var(--ag-panel-card, var(--ag-host-card, #ffffff)) 96%, rgba(250, 251, 254, 0.98));
      --ag-mtb-border: var(--ag-host-control-border, rgba(15, 23, 42, 0.14));
      --ag-mtb-border-subtle: var(--ag-host-border, rgba(15, 23, 42, 0.10));
      --ag-mtb-tray-bg: color-mix(in srgb, var(--ag-panel-row-bg, var(--ag-panel-card, #ffffff)) 92%, rgba(244, 246, 250, 0.96));
      --ag-mtb-tray-border: rgba(15, 23, 42, 0.11);
    }
    html[data-ag-thinking-active="true"].ag-dynbg-light .ag-v2-mtb-shell,
    html[data-ag-thinking-active="true"] [data-theme="light"] .ag-v2-mtb-shell,
    [data-theme="light"] .ag-v2-mtb-root[data-thinking-active="true"] .ag-v2-mtb-shell,
    :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .ag-v2-mtb-shell,
    :host-context(html[data-ag-thinking-active="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-shell,
    :host-context(html[data-ag-thinking-active="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-shell,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-panel-tone="light"][data-ag-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-panel-tone="light"][data-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-shell,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-shell,
    html[data-ag-thinking-active="true"].ag-dynbg-light .ag-v2-mtb-retract-handle,
    html[data-ag-thinking-active="true"] [data-theme="light"] .ag-v2-mtb-retract-handle,
    [data-theme="light"] .ag-v2-mtb-root[data-thinking-active="true"] .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-thinking-active="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-thinking-active="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-retract-handle,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-panel-tone="light"][data-ag-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-panel-tone="light"][data-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-retract-handle,
    :host([data-panel-tone="light"][data-dynbg-thinking="true"][data-thinking-active="true"]) .ag-v2-mtb-retract-handle {
      background: color-mix(in srgb, var(--ag-panel-card, var(--ag-host-card, #ffffff)) 96%, rgba(250, 251, 254, 0.98)) !important;
      border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.14)) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.72);
    }

    @media (max-width: 480px) {
      .ag-v2-mtb-root {
        --ag-mtb-height: 36px;
        --ag-mtb-pad-x: 4px;
        --ag-mtb-slot: 34px;
        --ag-mtb-gap: 2px;
        --ag-mtb-sub-gap: 2px;
        --ag-mtb-close-w: 24px;
        --ag-mtb-radius: 11px;
      }
      .ag-v2-mtb-svg,
      .ag-v2-mtb-icon-box {
        width: 17px;
        height: 17px;
      }
      .ag-v2-mtb-svg--hg,
      .ag-v2-mtb-svg--gauge {
        width: 17px;
        height: 17px;
      }
    }

    .ag-v2-mtb-root[data-page-hidden="true"] *,
    .ag-v2-mtb-root[data-page-hidden="true"] *::before,
    .ag-v2-mtb-root[data-page-hidden="true"] *::after {
      animation-play-state: paused !important;
      transition-duration: 0ms !important;
    }

    @media (prefers-reduced-motion: reduce) {
      .ag-v2-mtb-root { --ag-mtb-dur-open: 0ms; --ag-mtb-dur-close: 0ms; --ag-mtb-dur-pill: 0ms; --ag-mtb-dur-flip: 0ms; }
      .ag-v2-mtb-root *, .ag-v2-mtb-shell, .ag-v2-mtb-group, .ag-v2-mtb-pill, .ag-v2-mtb-sub-btn, .ag-v2-mtb-close-btn, .ag-v2-mtb-quota-preview, .ag-v2-mtb-svg--ring, .ag-v2-mtb-retract-handle { transition-duration: 0ms !important; animation: none !important; }
    }
    .ag-v2-mtb-root[data-reduced-motion="true"] { --ag-mtb-dur-open: 0ms; --ag-mtb-dur-close: 0ms; --ag-mtb-dur-pill: 0ms; --ag-mtb-dur-flip: 0ms; }
    .ag-v2-mtb-root[data-reduced-motion="true"] *, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-shell, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-group, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-pill, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-sub-btn, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-close-btn, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-quota-preview, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-svg--ring, .ag-v2-mtb-root[data-reduced-motion="true"] .ag-v2-mtb-retract-handle { transition-duration: 0ms !important; animation: none !important; }

    html[data-ag-lite-mode="true"] .ag-v2-mtb-root,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] {
      --ag-mtb-surface: #1b1d24;
      --ag-mtb-border: rgba(255, 255, 255, 0.20);
      --ag-mtb-border-subtle: rgba(255, 255, 255, 0.14);
      --ag-mtb-tray-bg: #242733;
      --ag-mtb-tray-border: rgba(255, 255, 255, 0.16);
      --ag-mtb-pill-shadow: none;
      --ag-mtb-dur-open: 0ms;
      --ag-mtb-dur-close: 0ms;
      --ag-mtb-dur-pill: 0ms;
      --ag-mtb-dur-flip: 0ms;
    }
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-shell,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-shell,
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-retract-handle,
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-quota-preview {
      background: #1b1d24 !important;
      border-color: rgba(255, 255, 255, 0.20) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }
    html[data-ag-lite-mode="true"].ag-dynbg-light .ag-v2-mtb-root,
    html[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root,
    body[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root,
    [data-theme="light"] .ag-v2-mtb-root[data-ag-lite-mode="true"],
    :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .ag-v2-mtb-root,
    :host-context(html[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root,
    :host-context(html[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root,
    :host-context(body[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root,
    :host-context(body[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-lite-mode="true"]) .ag-v2-mtb-root,
    :host([data-panel-tone="light"][data-ag-lite-mode="true"]) .ag-v2-mtb-root {
      --ag-mtb-surface: #ffffff;
      --ag-mtb-border: rgba(15, 23, 42, 0.20);
      --ag-mtb-border-subtle: rgba(15, 23, 42, 0.14);
      --ag-mtb-text-primary: #111827;
      --ag-mtb-text-secondary: #374151;
      --ag-mtb-text-muted: #4b5563;
      --ag-mtb-tray-bg: #eef2f7;
      --ag-mtb-tray-border: rgba(15, 23, 42, 0.16);
      --ag-mtb-pill-shadow: none;
    }
    html[data-ag-lite-mode="true"].ag-dynbg-light .ag-v2-mtb-root .ag-v2-mtb-shell,
    html[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-shell,
    body[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-shell,
    [data-theme="light"] .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-shell,
    :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(html[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(html[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(body[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host-context(body[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    :host([data-panel-tone="light"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-shell,
    html[data-ag-lite-mode="true"].ag-dynbg-light .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    html[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    body[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    [data-theme="light"] .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(html[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(body[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host-context(body[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    :host([data-panel-tone="light"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-retract-handle,
    html[data-ag-lite-mode="true"].ag-dynbg-light .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    html[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    body[data-ag-lite-mode="true"] [data-theme="light"] .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    [data-theme="light"] .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-quota-preview,
    :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(html[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(html[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(body[data-ag-lite-mode="true"]):host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host-context(body[data-ag-lite-mode="true"]):host([data-panel-tone="light"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host([data-theme="light"]:not([data-panel-tone="dark"])[data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview,
    :host([data-panel-tone="light"][data-ag-lite-mode="true"]) .ag-v2-mtb-root .ag-v2-mtb-quota-preview {
      background: #ffffff !important;
      border-color: rgba(15, 23, 42, 0.20) !important;
      color: #111827 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root *,
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root *::before,
    html[data-ag-lite-mode="true"] .ag-v2-mtb-root *::after,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root *,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root *::before,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-root *::after,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root *,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root *::before,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-root *::after,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root *,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root *::before,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-root *::after,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root *,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root *::before,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-root *::after,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] *,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] *::before,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] *::after {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      animation: none !important;
      animation-play-state: paused !important;
      transition: none !important;
      transition-duration: 0s !important;
      will-change: auto !important;
    }
    html[data-ag-lite-mode="true"] .ag-v2-mtb-pill,
    body[data-ag-lite-mode="true"] .ag-v2-mtb-pill,
    :host([data-ag-lite-mode="true"]) .ag-v2-mtb-pill,
    :host-context(html[data-ag-lite-mode="true"]) .ag-v2-mtb-pill,
    :host-context(body[data-ag-lite-mode="true"]) .ag-v2-mtb-pill,
    .ag-v2-mtb-root[data-ag-lite-mode="true"] .ag-v2-mtb-pill {
      box-shadow: none !important;
    }
  `;

  function svgEl(doc, tag, attrs = {}, children = []) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    for (const ch of children) {
      if (ch) node.appendChild(ch);
    }
    return node;
  }

  function buildMorphToolbarDom(doc, copy, instanceSuffix) {
    const svgScope = allocateToolbarInstanceSuffix(instanceSuffix);
    const hgCapGradId = `ag-v2-mtb-hg-cap-${svgScope}`;
    const hgSandGradId = `ag-v2-mtb-hg-sand-${svgScope}`;
    const acctMaskId = `ag-v2-mtb-acct-mask-${svgScope}`;
    const rootEl = doc.createElement('div');
    rootEl.id = 'ag-v2-mtb-root';
    rootEl.className = 'ag-v2-mtb-root';
    rootEl.setAttribute('data-ag-mtb-toolbar', 'true');
    rootEl.setAttribute('data-ag-mtb-instance', svgScope);
    rootEl.setAttribute('data-layout', 'submenu');
    rootEl.setAttribute('data-label-size', 'sm');
    rootEl.setAttribute('data-speed-multiplier', '1');
    rootEl.setAttribute('data-reduced-motion', 'false');

    const nav = doc.createElement('nav');
    nav.id = 'ag-v2-mtb-shell';
    nav.className = 'ag-v2-mtb-shell';
    nav.setAttribute('role', 'toolbar');
    nav.setAttribute('aria-label', copy.toolbarAria);

    const track = doc.createElement('div');
    track.className = 'ag-v2-mtb-track';

    const makeRingButton = (id, slotKey, arcId, arcModClass, status, ariaLabel) => {
      const btn = doc.createElement('button');
      btn.id = id;
      btn.className = 'ag-v2-mtb-slot ag-v2-mtb-slot--icon-only';
      btn.type = 'button';
      btn.setAttribute('data-slot', slotKey);
      btn.setAttribute('data-status', status);
      btn.setAttribute('aria-label', ariaLabel);
      const svg = svgEl(doc, 'svg', {
        class: 'ag-v2-mtb-svg ag-v2-mtb-svg--ring',
        viewBox: '0 0 24 24',
        'aria-hidden': 'true'
      }, [
        svgEl(doc, 'circle', {
          class: 'ag-v2-mtb-ring-track',
          cx: 12, cy: 12, r: 8.5, fill: 'none', 'stroke-width': 2.7
        }),
        svgEl(doc, 'circle', {
          id: arcId,
          class: `ag-v2-mtb-ring-arc ${arcModClass}`,
          cx: 12, cy: 12, r: 8.5, fill: 'none', 'stroke-width': 2.7,
          'stroke-linecap': 'round',
          'stroke-dasharray': String(RING_CIRCUMFERENCE),
          'stroke-dashoffset': String(RING_CIRCUMFERENCE),
          transform: 'rotate(-90 12 12)'
        })
      ]);
      btn.appendChild(svg);
      return btn;
    };

    const makeCloseBtn = (id, groupId, ariaLabel) => {
      const btn = doc.createElement('button');
      btn.id = id;
      btn.className = 'ag-v2-mtb-close-btn';
      btn.type = 'button';
      btn.setAttribute('data-group-close', groupId);
      btn.tabIndex = -1;
      btn.setAttribute('tabindex', '-1');
      if (btn.style) btn.style.visibility = 'hidden';
      btn.setAttribute('aria-label', ariaLabel);
      btn.appendChild(svgEl(doc, 'svg', {
        class: 'ag-v2-mtb-close-svg',
        viewBox: '0 0 16 16',
        'aria-hidden': 'true'
      }, [
        svgEl(doc, 'path', {
          d: 'M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5',
          fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round'
        })
      ]));
      return btn;
    };

    const primaryRingBtn = makeRingButton(
      'ag-v2-mtb-slot-ring-primary',
      'quota',
      'ag-v2-mtb-ring-primary-arc',
      'ag-v2-mtb-ring-arc--primary',
      'warn',
      copy.quotaRingAria
    );
    primaryRingBtn.setAttribute('data-quota-window', '5h');
    const badge5h = doc.createElement('span');
    badge5h.id = 'ag-v2-mtb-quota-badge-5h';
    badge5h.className = 'ag-v2-mtb-corner-tag ag-v2-mtb-corner-tag--bl';
    badge5h.setAttribute('data-window', '5h');
    badge5h.setAttribute('data-active', 'true');
    badge5h.setAttribute('aria-hidden', 'true');
    badge5h.textContent = '5H';
    const badge7d = doc.createElement('span');
    badge7d.id = 'ag-v2-mtb-quota-badge-7d';
    badge7d.className = 'ag-v2-mtb-corner-tag ag-v2-mtb-corner-tag--br';
    badge7d.setAttribute('data-window', '7d');
    badge7d.setAttribute('data-active', 'false');
    badge7d.setAttribute('aria-hidden', 'true');
    badge7d.textContent = '7D';
    primaryRingBtn.appendChild(badge5h);
    primaryRingBtn.appendChild(badge7d);
    const quotaPreview = doc.createElement('span');
    quotaPreview.id = 'ag-v2-mtb-quota-preview';
    quotaPreview.className = 'ag-v2-mtb-quota-preview';
    quotaPreview.setAttribute('aria-hidden', 'true');
    quotaPreview.hidden = true;
    if (typeof quotaPreview.showPopover === 'function') quotaPreview.setAttribute('popover', 'manual');
    primaryRingBtn.appendChild(quotaPreview);

    const secondaryRingBtn = makeRingButton(
      'ag-v2-mtb-slot-ring-secondary',
      'ring-secondary',
      'ag-v2-mtb-ring-secondary-arc',
      'ag-v2-mtb-ring-arc--secondary',
      'normal',
      copy.contextRingAria
    );
    const secondaryRingPct = doc.createElement('span');
    secondaryRingPct.id = 'ag-v2-mtb-context-pct';
    secondaryRingPct.className = 'ag-v2-mtb-ring-pct';
    secondaryRingPct.setAttribute('aria-hidden', 'true');
    secondaryRingPct.textContent = '--%';
    secondaryRingBtn.appendChild(secondaryRingPct);

    const ttftGroup = doc.createElement('div');
    ttftGroup.id = 'ag-v2-mtb-group-ttft';
    ttftGroup.className = 'ag-v2-mtb-group ag-v2-mtb-group--flat-able';
    ttftGroup.setAttribute('data-group', 'ttft-group');
    ttftGroup.setAttribute('data-open', 'false');
    ttftGroup.setAttribute('data-active-tool', 'ttft');
    ttftGroup.style.setProperty('--ag-mtb-active-idx', '0');
    ttftGroup.style.setProperty('--ag-mtb-count', '3');

    const ttftStage = doc.createElement('div');
    ttftStage.className = 'ag-v2-mtb-group-stage';
    const ttftClose = makeCloseBtn('ag-v2-mtb-close-ttft', 'ttft-group', copy.closeSubmenuAria);
    const ttftPill = doc.createElement('span');
    ttftPill.className = 'ag-v2-mtb-pill';
    ttftPill.setAttribute('aria-hidden', 'true');

    const btnTtft = doc.createElement('button');
    btnTtft.id = 'ag-v2-mtb-tool-ttft';
    btnTtft.className = 'ag-v2-mtb-sub-btn ag-v2-mtb-sub-btn--metric';
    btnTtft.type = 'button';
    btnTtft.tabIndex = 0;
    btnTtft.setAttribute('tabindex', '0');
    if (btnTtft.style) btnTtft.style.visibility = 'visible';
    btnTtft.setAttribute('data-group-item', 'ttft-group');
    btnTtft.setAttribute('data-tool', 'ttft');
    btnTtft.setAttribute('data-idx', '0');
    btnTtft.setAttribute('data-active', 'true');
    btnTtft.setAttribute('aria-pressed', 'true');
    btnTtft.setAttribute('aria-expanded', 'false');
    btnTtft.setAttribute('aria-label', copy.ttftAria);
    btnTtft.style.setProperty('--ag-mtb-idx', '0');

    const hgIconBox = doc.createElement('span');
    hgIconBox.className = 'ag-v2-mtb-icon-box';
    hgIconBox.appendChild(svgEl(doc, 'svg', {
      id: 'ag-v2-mtb-hg-svg',
      class: 'ag-v2-mtb-svg ag-v2-mtb-svg--hg',
      viewBox: '0 0 24 24',
      'aria-hidden': 'true'
    }, [
      svgEl(doc, 'defs', {}, [
        svgEl(doc, 'linearGradient', { id: hgCapGradId, x1: '0%', y1: '0%', x2: '100%', y2: '0%' }, [
          svgEl(doc, 'stop', { offset: '0%', 'stop-color': '#9ca3af' }),
          svgEl(doc, 'stop', { offset: '48%', 'stop-color': '#e5e7eb' }),
          svgEl(doc, 'stop', { offset: '100%', 'stop-color': '#7c8596' })
        ]),
        svgEl(doc, 'linearGradient', { id: hgSandGradId, x1: '0%', y1: '0%', x2: '0%', y2: '100%' }, [
          svgEl(doc, 'stop', { offset: '0%', 'stop-color': '#fde68a' }),
          svgEl(doc, 'stop', { offset: '55%', 'stop-color': '#f59e0b' }),
          svgEl(doc, 'stop', { offset: '100%', 'stop-color': '#d97706' })
        ])
      ]),
      svgEl(doc, 'path', {
        d: 'M7.2 4.6H16.8V6.2C16.8 8.7 14.9 10.6 12.8 11.75V12.25C14.9 13.4 16.8 15.3 16.8 17.8V19.4H7.2V17.8C7.2 15.3 9.1 13.4 11.2 12.25V11.75C9.1 10.6 7.2 8.7 7.2 6.2Z',
        fill: 'rgba(219, 234, 254, 0.18)', stroke: 'rgba(226, 232, 240, 0.62)', 'stroke-width': 1.2, 'stroke-linejoin': 'round'
      }),
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-hg-sand-top',
        d: 'M8.65 6.85H15.35C15.1 8.55 13.85 9.95 12 10.85C10.15 9.95 8.9 8.55 8.65 6.85Z',
        fill: `url(#${hgSandGradId})`
      }),
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-hg-sand-bot',
        d: 'M8.55 18.25C9.15 16.55 10.5 15.55 12 14.85C13.5 15.55 14.85 16.55 15.45 18.25Z',
        fill: `url(#${hgSandGradId})`
      }),
      svgEl(doc, 'line', {
        class: 'ag-v2-mtb-hg-stream',
        x1: 12, y1: 10.9, x2: 12, y2: 14.9, stroke: '#fbbf24', 'stroke-width': 1.05, 'stroke-linecap': 'round'
      }),
      svgEl(doc, 'path', {
        d: 'M8.8 6.4C8.9 7.8 9.6 8.9 10.6 9.6',
        fill: 'none', stroke: 'rgba(255,255,255,0.45)', 'stroke-width': 0.85, 'stroke-linecap': 'round'
      }),
      svgEl(doc, 'rect', { x: 6, y: 3.1, width: 12, height: 2, rx: 1, fill: `url(#${hgCapGradId})` }),
      svgEl(doc, 'rect', { x: 6, y: 18.9, width: 12, height: 2, rx: 1, fill: `url(#${hgCapGradId})` })
    ]));
    const ttftMicroWrap = doc.createElement('span');
    ttftMicroWrap.className = 'ag-v2-mtb-micro-wrap';
    const ttftLabel = doc.createElement('span');
    ttftLabel.id = 'ag-v2-mtb-ttft-label';
    ttftLabel.className = 'ag-v2-mtb-micro-text';
    ttftLabel.textContent = '--';
    ttftMicroWrap.appendChild(ttftLabel);
    btnTtft.appendChild(hgIconBox);
    btnTtft.appendChild(ttftMicroWrap);

    const btnSpeed = doc.createElement('button');
    btnSpeed.id = 'ag-v2-mtb-tool-tok-speed';
    btnSpeed.className = 'ag-v2-mtb-sub-btn ag-v2-mtb-sub-btn--metric';
    btnSpeed.type = 'button';
    btnSpeed.tabIndex = -1;
    btnSpeed.setAttribute('tabindex', '-1');
    if (btnSpeed.style) btnSpeed.style.visibility = 'hidden';
    btnSpeed.setAttribute('data-group-item', 'ttft-group');
    btnSpeed.setAttribute('data-tool', 'tok-speed');
    btnSpeed.setAttribute('data-idx', '1');
    btnSpeed.setAttribute('data-active', 'false');
    btnSpeed.setAttribute('aria-pressed', 'false');
    btnSpeed.setAttribute('aria-label', copy.speedAria);
    btnSpeed.style.setProperty('--ag-mtb-idx', '1');

    const gaugeIconBox = doc.createElement('span');
    gaugeIconBox.className = 'ag-v2-mtb-icon-box';
    gaugeIconBox.appendChild(svgEl(doc, 'svg', {
      id: 'ag-v2-mtb-gauge-svg',
      class: 'ag-v2-mtb-svg ag-v2-mtb-svg--gauge',
      viewBox: '0 0 24 24',
      'aria-hidden': 'true'
    }, [
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-gauge-outer-l',
        d: 'M 4.21 18.35 A 8.4 8.4 0 0 1 16.70 8.24',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round'
      }),
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-gauge-outer-r',
        d: 'M 19.27 11.00 A 8.4 8.4 0 0 1 19.79 18.35',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', opacity: 0.34
      }),
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-gauge-inner-l',
        d: 'M 6.93 17.05 A 5.4 5.4 0 0 1 14.70 10.52',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', opacity: 0.28
      }),
      svgEl(doc, 'path', {
        class: 'ag-v2-mtb-gauge-inner-r',
        d: 'M 16.85 12.83 A 5.4 5.4 0 0 1 17.07 17.05',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', opacity: 0.22
      }),
      svgEl(doc, 'g', {
        id: 'ag-v2-mtb-needle',
        class: 'ag-v2-mtb-needle-group',
        transform: `rotate(${NEEDLE_MIN_DEG} 12 15.2)`
      }, [
        svgEl(doc, 'g', {
          class: 'ag-v2-mtb-needle-idle-sway'
        }, [
          svgEl(doc, 'path', {
            class: 'ag-v2-mtb-needle-blade',
            d: 'M 10.25 15.15 L 11.58 5.25 C 11.68 4.72 12.32 4.72 12.42 5.25 L 13.75 15.15 A 1.85 1.85 0 0 1 10.25 15.15 Z',
            fill: '#ffffff'
          }),
          svgEl(doc, 'circle', { class: 'ag-v2-mtb-needle-hub', cx: 12, cy: 15.2, r: 2.2, fill: '#ffffff' }),
          svgEl(doc, 'circle', { class: 'ag-v2-mtb-needle-core', cx: 12, cy: 15.2, r: 0.95, fill: '#38bdf8' })
        ])
      ])
    ]));
    const tokMicroWrap = doc.createElement('span');
    tokMicroWrap.className = 'ag-v2-mtb-micro-wrap';
    const tokLabel = doc.createElement('span');
    tokLabel.id = 'ag-v2-mtb-tok-label';
    tokLabel.className = 'ag-v2-mtb-micro-text';
    const tokNumSpan = doc.createElement('span');
    tokNumSpan.id = 'ag-v2-mtb-tok-num';
    tokNumSpan.textContent = '--';
    const tokUnitSpan = doc.createElement('span');
    tokUnitSpan.id = 'ag-v2-mtb-tok-unit';
    tokUnitSpan.className = 'ag-v2-mtb-unit-label';
    tokUnitSpan.textContent = ' tok/s';
    tokLabel.appendChild(tokNumSpan);
    tokLabel.appendChild(tokUnitSpan);
    tokMicroWrap.appendChild(tokLabel);
    btnSpeed.appendChild(gaugeIconBox);
    btnSpeed.appendChild(tokMicroWrap);

    const btnAccount = doc.createElement('button');
    btnAccount.id = 'ag-v2-mtb-tool-account-switch';
    btnAccount.className = 'ag-v2-mtb-sub-btn ag-v2-mtb-sub-btn--icon-only';
    btnAccount.type = 'button';
    btnAccount.tabIndex = -1;
    btnAccount.setAttribute('tabindex', '-1');
    if (btnAccount.style) btnAccount.style.visibility = 'hidden';
    btnAccount.setAttribute('data-group-item', 'ttft-group');
    btnAccount.setAttribute('data-tool', 'account-switch');
    btnAccount.setAttribute('data-idx', '2');
    btnAccount.setAttribute('data-active', 'false');
    btnAccount.setAttribute('aria-pressed', 'false');
    btnAccount.setAttribute('aria-label', copy.accountAria);
    btnAccount.style.setProperty('--ag-mtb-idx', '2');
    btnAccount.appendChild(svgEl(doc, 'svg', {
      class: 'ag-v2-mtb-svg ag-v2-mtb-svg--account',
      viewBox: '0 0 24 24',
      'aria-hidden': 'true'
    }, [
      svgEl(doc, 'defs', {}, [
        svgEl(doc, 'mask', { id: acctMaskId }, [
          svgEl(doc, 'rect', { x: 0, y: 0, width: 24, height: 24, fill: '#ffffff' }),
          svgEl(doc, 'circle', { cx: 8.6, cy: 8.7, r: 6.55, fill: '#000000' })
        ])
      ]),
      svgEl(doc, 'g', { mask: `url(#${acctMaskId})`, opacity: 0.46 }, [
        svgEl(doc, 'circle', { cx: 15.4, cy: 8.7, r: 5.35, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.35 }),
        svgEl(doc, 'circle', { cx: 15.4, cy: 7.35, r: 1.75, fill: 'currentColor' }),
        svgEl(doc, 'path', {
          d: 'M12.1 12.75C12.75 11.15 13.95 10.35 15.4 10.35C16.85 10.35 18.05 11.15 18.7 12.75A5.3 5.3 0 0 1 12.1 12.75Z',
          fill: 'currentColor'
        })
      ]),
      svgEl(doc, 'g', {}, [
        svgEl(doc, 'circle', { cx: 8.6, cy: 8.7, r: 5.35, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.45 }),
        svgEl(doc, 'circle', { cx: 8.6, cy: 7.35, r: 1.8, fill: 'currentColor' }),
        svgEl(doc, 'path', {
          d: 'M5.25 12.8C5.9 11.15 7.15 10.35 8.6 10.35C10.05 10.35 11.3 11.15 11.95 12.8A5.3 5.3 0 0 1 5.25 12.8Z',
          fill: 'currentColor'
        })
      ]),
      svgEl(doc, 'path', {
        d: 'M7.6 19.05H16.4M9.4 17.25L7.1 19.05L9.4 20.85M14.6 17.25L16.9 19.05L14.6 20.85',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.78
      })
    ]));

    ttftStage.appendChild(ttftClose);
    ttftStage.appendChild(ttftPill);
    ttftStage.appendChild(btnTtft);
    ttftStage.appendChild(btnSpeed);
    ttftStage.appendChild(btnAccount);

    const ttftDisc = doc.createElement('span');
    ttftDisc.className = 'ag-v2-mtb-disclosure';
    ttftDisc.setAttribute('aria-hidden', 'true');
    ttftGroup.appendChild(ttftStage);
    ttftGroup.appendChild(ttftDisc);

    const statsGroup = doc.createElement('div');
    statsGroup.id = 'ag-v2-mtb-group-stats';
    statsGroup.className = 'ag-v2-mtb-group ag-v2-mtb-group--accent';
    statsGroup.setAttribute('data-group', 'stats-group');
    statsGroup.setAttribute('data-open', 'false');
    statsGroup.setAttribute('data-active-tool', 'stats-bars');
    statsGroup.style.setProperty('--ag-mtb-active-idx', '0');
    statsGroup.style.setProperty('--ag-mtb-count', '3');

    const statsStage = doc.createElement('div');
    statsStage.className = 'ag-v2-mtb-group-stage';
    const statsClose = makeCloseBtn('ag-v2-mtb-close-stats', 'stats-group', copy.closeStatsSubmenuAria);
    const statsPill = doc.createElement('span');
    statsPill.className = 'ag-v2-mtb-pill';
    statsPill.setAttribute('aria-hidden', 'true');

    const makeStatsBtn = (id, toolId, idx, active, ariaLabel, svgNode) => {
      const btn = doc.createElement('button');
      btn.id = id;
      btn.className = 'ag-v2-mtb-sub-btn ag-v2-mtb-sub-btn--accent';
      btn.type = 'button';
      btn.tabIndex = active ? 0 : -1;
      btn.setAttribute('tabindex', active ? '0' : '-1');
      if (btn.style) btn.style.visibility = active ? 'visible' : 'hidden';
      btn.setAttribute('data-group-item', 'stats-group');
      btn.setAttribute('data-tool', toolId);
      btn.setAttribute('data-idx', String(idx));
      btn.setAttribute('data-active', active ? 'true' : 'false');
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', ariaLabel);
      btn.style.setProperty('--ag-mtb-idx', String(idx));
      btn.appendChild(svgNode);
      return btn;
    };

    const btnBars = makeStatsBtn('ag-v2-mtb-tool-stats-bars', 'stats-bars', 0, true, copy.statsBarsAria,
      svgEl(doc, 'svg', { class: 'ag-v2-mtb-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
        svgEl(doc, 'rect', { x: 5.2, y: 13.2, width: 2.8, height: 6.3, rx: 1.4, fill: 'currentColor' }),
        svgEl(doc, 'rect', { x: 10.6, y: 5.5, width: 2.8, height: 14, rx: 1.4, fill: 'currentColor' }),
        svgEl(doc, 'rect', { x: 16, y: 9.8, width: 2.8, height: 9.7, rx: 1.4, fill: 'currentColor' })
      ])
    );

    const btnTrend = makeStatsBtn('ag-v2-mtb-tool-stats-trend', 'stats-trend', 1, false, copy.statsTrendAria,
      svgEl(doc, 'svg', { class: 'ag-v2-mtb-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
        svgEl(doc, 'path', {
          d: 'M4.5 16.5L9.2 11.4L13.1 14.3L19.2 7.4',
          fill: 'none', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }),
        svgEl(doc, 'path', {
          d: 'M15.6 7.2H19.4V11',
          fill: 'none', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        })
      ])
    );

    const btnDonut = makeStatsBtn('ag-v2-mtb-tool-stats-donut', 'stats-donut', 2, false, copy.statsDonutAria,
      svgEl(doc, 'svg', { class: 'ag-v2-mtb-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
        svgEl(doc, 'circle', {
          cx: 12, cy: 12, r: 6.8, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2,
          'stroke-dasharray': '26 17', 'stroke-linecap': 'round', transform: 'rotate(-90 12 12)'
        }),
        svgEl(doc, 'circle', {
          cx: 12, cy: 12, r: 6.8, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2,
          'stroke-dasharray': '10 33', 'stroke-dashoffset': '-31', 'stroke-linecap': 'round', opacity: 0.45,
          transform: 'rotate(-90 12 12)'
        })
      ])
    );

    statsStage.appendChild(statsClose);
    statsStage.appendChild(statsPill);
    statsStage.appendChild(btnBars);
    statsStage.appendChild(btnTrend);
    statsStage.appendChild(btnDonut);

    const statsDisc = doc.createElement('span');
    statsDisc.className = 'ag-v2-mtb-disclosure';
    statsDisc.setAttribute('aria-hidden', 'true');
    statsGroup.appendChild(statsStage);
    statsGroup.appendChild(statsDisc);

    const cliBtn = doc.createElement('button');
    cliBtn.id = 'ag-v2-mtb-slot-cli';
    cliBtn.className = 'ag-v2-mtb-slot ag-v2-mtb-slot--icon-only ag-v2-mtb-slot--accent';
    cliBtn.type = 'button';
    cliBtn.setAttribute('data-slot', 'cli');
    cliBtn.setAttribute('data-cli-color-mode', 'accent');
    cliBtn.setAttribute('aria-label', copy.cliAria);
    cliBtn.appendChild(svgEl(doc, 'svg', { class: 'ag-v2-mtb-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
      svgEl(doc, 'path', {
        d: 'M5.5 8.1L10.3 12.1L5.5 16.1',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }),
      svgEl(doc, 'line', {
        x1: 12.4, y1: 16.4, x2: 18.6, y2: 16.4,
        stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round'
      })
    ]));

    track.appendChild(primaryRingBtn);
    track.appendChild(secondaryRingBtn);
    track.appendChild(ttftGroup);
    track.appendChild(statsGroup);
    track.appendChild(cliBtn);
    nav.appendChild(track);

    const mergedSlotBtn = doc.createElement('button');
    mergedSlotBtn.id = 'ag-v2-mtb-slot-merged';
    mergedSlotBtn.className = 'ag-v2-mtb-slot ag-v2-mtb-slot--icon-only';
    mergedSlotBtn.type = 'button';
    mergedSlotBtn.setAttribute('data-slot', 'merged-tools');
    mergedSlotBtn.setAttribute('aria-expanded', 'false');
    mergedSlotBtn.setAttribute('aria-label', copy.mergedToolsAria);
    mergedSlotBtn.title = copy.mergedToolsAria;
    mergedSlotBtn.appendChild(svgEl(doc, 'svg', { class: 'ag-v2-mtb-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
      svgEl(doc, 'rect', { x: 4.5, y: 12.5, width: 3, height: 6.5, rx: 1.2, fill: 'currentColor', opacity: 0.72 }),
      svgEl(doc, 'rect', { x: 10.5, y: 6.5, width: 3, height: 12.5, rx: 1.2, fill: 'currentColor' }),
      svgEl(doc, 'rect', { x: 16.5, y: 9.5, width: 3, height: 9.5, rx: 1.2, fill: 'currentColor', opacity: 0.86 })
    ]));
    nav.appendChild(mergedSlotBtn);

    const retractHandle = doc.createElement('button');
    retractHandle.id = 'ag-v2-mtb-retract-handle';
    retractHandle.className = 'ag-v2-mtb-retract-handle';
    retractHandle.type = 'button';
    retractHandle.hidden = true;
    retractHandle.setAttribute('data-om-capsule-handle', 'true');
    retractHandle.setAttribute('aria-expanded', 'false');
    retractHandle.setAttribute('aria-label', copy.retractHandleExpandAria);
    retractHandle.title = copy.retractHandleExpandAria;
    retractHandle.appendChild(svgEl(doc, 'svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [
      svgEl(doc, 'path', { d: 'M10.5 3.5L6 8l4.5 4.5' })
    ]));

    rootEl.setAttribute('data-width-tier', 'full');
    rootEl.setAttribute('data-retracted', 'false');
    rootEl.appendChild(nav);
    rootEl.appendChild(retractHandle);
    return rootEl;
  }

  function getOrCreateMorphState(root) {
    let st = INSTANCE_MAP.get(root);
    if (!st) {
      st = {
        root,
        els: null,
        callbacks: {},
        initialized: false,
        layoutMode: 'submenu',
        labelSize: 'sm',
        speedMult: 1,
        reducedMotion: false,
        openGroupId: null,
        collapseTimer: null,
        activeTools: {
          'ttft-group': 'ttft',
          'stats-group': 'stats-bars'
        },
        cleanupFns: [],
        ttftRunning: false,
        ttftElapsed: null,
        ttftTurns: 0,
        lastTtftSec: -1,
        needleAngle: NEEDLE_MIN_DEG,
        tokUnit: 'tok/s',
        tokMax: 145,
        geomSig: '',
        isPageHidden: false,
        liteMode: false,
        liteModeEventState: null,
        pendingRenderOnVisible: false,
        ownerWin: null,
        interactionEpoch: 0,
        lastUiDataSig: '',
        uiRenderCount: 0,
        uiShortCircuitCount: 0,
        hiddenDeferCount: 0,
        pendingHiddenData: null,
        onVisibilityWake: null
      };
      INSTANCE_MAP.set(root, st);
    }
    return st;
  }

  function bumpMorphInteractionEpoch(st) {
    if (!st) return;
    st.interactionEpoch = (st.interactionEpoch || 0) + 1;
    st.lastUiDataSig = '';
  }

  function getCachedEl(st, root, id) {
    if (st) {
      if (!st.els || st.els.__root !== root) {
        st.els = { __root: root };
      }
      const hit = st.els[id];
      if (hit && hit.isConnected !== false) return hit;
      const resolved = byId(root, id);
      if (resolved) st.els[id] = resolved;
      return resolved;
    }
    return byId(root, id);
  }

  function mergeMorphRenderData(base, incoming) {
    if (!base) return { ...incoming };
    const merged = { ...base, ...incoming };
    for (const k of ['primaryRing', 'secondaryRing', 'ttft', 'tokSpeed', 'activeTools', 'cli']) {
      if (base[k] && typeof base[k] === 'object' && incoming[k] && typeof incoming[k] === 'object') {
        merged[k] = { ...base[k], ...incoming[k] };
      }
    }
    return merged;
  }

  function buildMorphUiSignature(st, data) {
    const pr = data.primaryRing;
    const sr = data.secondaryRing;
    const tf = data.ttft;
    const ts = data.tokSpeed;
    const at = data.activeTools;
    const cl = data.cli;
    const tfSec = tf && tf.elapsedSeconds != null && Number.isFinite(Number(tf.elapsedSeconds))
      ? Math.floor(Number(tf.elapsedSeconds))
      : '';
    const tsVal = ts && ts.value != null && Number.isFinite(Number(ts.value))
      ? Number(ts.value).toFixed(2)
      : '';
    return [
      st.interactionEpoch || 0,
      data.layoutMode ?? st.layoutMode,
      data.statusSlot ?? (st.root?.getAttribute?.('data-status-slot') || ''),
      data.labelSize ?? st.labelSize,
      data.metricFontSizePx ?? (st.metricFontSizePx || ''),
      typeof data.speedMultiplier === 'number' ? data.speedMultiplier : st.speedMult,
      typeof data.reducedMotion === 'boolean' ? (data.reducedMotion ? 1 : 0) : (st.reducedMotion ? 1 : 0),
      typeof data.compact === 'boolean' ? (data.compact ? 1 : 0) : '',
      data.widthTier ?? '',
      typeof data.retracted === 'boolean' ? (data.retracted ? 1 : 0) : '',
      typeof data.showRetractHandle === 'boolean' ? (data.showRetractHandle ? 1 : 0) : '',
      data.retractHandleLabel ?? '',
      pr ? `${Number(pr.percent || 0).toFixed(2)}:${pr.status || ''}:${pr.activeWindow || ''}:${pr.refreshing ? 1 : 0}:${pr.tooltip || ''}:${pr.preview || ''}` : '',
      sr ? `${Number(sr.percent || 0).toFixed(2)}:${sr.hasValue === false ? 0 : 1}:${sr.pctText || ''}:${sr.status || ''}:${sr.tooltip || ''}` : '',
      tf ? `${tf.running ? 1 : 0}:${tf.displayText ?? ''}:${tfSec}` : '',
      ts ? `${ts.phase || data.phase || ''}:${tsVal}:${ts.max || ''}:${ts.unit || ''}:${ts.displayText ?? ''}` : '',
      at ? `${at.ttftGroup || ''}:${at.statsGroup || ''}` : `${st.activeTools['ttft-group']}:${st.activeTools['stats-group']}`,
      cl ? `${cl.active ? 1 : 0}:${cl.colorMode || ''}:${cl.customColor ?? ''}:${cl.tooltip || ''}` : ''
    ].join('|');
  }

  function clearPendingCollapseTimer(st) {
    if (st && st.collapseTimer !== null) {
      try { clearTimeout(st.collapseTimer); } catch { }
      st.collapseTimer = null;
    }
  }

  function syncGroupAccessibility(st, groupEl) {
    if (!groupEl) return;
    removeAttrIfPresent(groupEl, 'aria-expanded');
    const isFlatGroup = Boolean(
      st.layoutMode === 'flat'
      && groupEl.classList?.contains?.('ag-v2-mtb-group--flat-able')
    );
    const isFlatSharedStatusGroup = Boolean(
      isFlatGroup
      && (groupEl.id === 'ag-v2-mtb-group-ttft' || groupEl.getAttribute?.('data-group') === 'ttft-group')
    );
    const rawStatusSlot = isFlatSharedStatusGroup ? (st.root?.getAttribute?.('data-status-slot') || '') : '';
    const enforcedStatusSlot = (rawStatusSlot === 'ttft' || rawStatusSlot === 'tok-speed') ? rawStatusSlot : '';
    const isOpen = !isFlatGroup && groupEl.getAttribute('data-open') === 'true';
    const closeBtn = groupEl.querySelector?.('.ag-v2-mtb-close-btn');
    if (closeBtn) {
      const closeTabIdx = isOpen ? 0 : -1;
      if (closeBtn.tabIndex !== closeTabIdx) closeBtn.tabIndex = closeTabIdx;
      setAttrIfChanged(closeBtn, 'tabindex', String(closeTabIdx));
      if (closeBtn.style) {
        const nextCloseVis = isOpen ? 'visible' : 'hidden';
        if (closeBtn.style.visibility !== nextCloseVis) closeBtn.style.visibility = nextCloseVis;
      }
    }
    const ownerDoc = st.root?.host ? st.root.host.ownerDocument : (st.root?.ownerDocument || (st.root?.nodeType === 9 ? st.root : null));
    const rootNode = typeof st.root?.getRootNode === 'function' ? st.root.getRootNode() : null;
    const activeEl = rootNode?.activeElement || ownerDoc?.activeElement || null;
    const items = Array.from(groupEl.querySelectorAll?.('.ag-v2-mtb-sub-btn') || []);
    let activeStatusBtn = null;
    let shouldTransferFocus = false;
    for (const btn of items) {
      const toolId = btn.getAttribute('data-tool');
      const isSharedStatusTool = isFlatSharedStatusGroup && (toolId === 'ttft' || toolId === 'tok-speed');
      if (enforcedStatusSlot && toolId === enforcedStatusSlot) {
        activeStatusBtn = btn;
      }
      const isHiddenFlatSlot = Boolean(enforcedStatusSlot && isSharedStatusTool && toolId !== enforcedStatusSlot);
      const isActive = btn.getAttribute('data-active') === 'true';
      const isInteractive = isFlatGroup ? !isHiddenFlatSlot : (isOpen || isActive);
      const nextTabIdx = isInteractive ? 0 : -1;
      if (btn.tabIndex !== nextTabIdx) btn.tabIndex = nextTabIdx;
      setAttrIfChanged(btn, 'tabindex', String(nextTabIdx));
      if (isHiddenFlatSlot) {
        setAttrIfChanged(btn, 'aria-hidden', 'true');
        if (btn.style) {
          removeStylePropIfPresent(btn, 'visibility');
          if (btn.style.visibility) btn.style.visibility = '';
        }
        if (activeEl && (activeEl === btn || btn.contains?.(activeEl))) {
          shouldTransferFocus = true;
        }
      } else {
        removeAttrIfPresent(btn, 'aria-hidden');
        if (btn.style) {
          const nextVis = isInteractive ? 'visible' : 'hidden';
          if (btn.style.visibility !== nextVis) btn.style.visibility = nextVis;
        }
      }
      if (!isFlatGroup && isActive) {
        setAttrIfChanged(btn, 'aria-expanded', isOpen ? 'true' : 'false');
      } else {
        removeAttrIfPresent(btn, 'aria-expanded');
      }
    }
    if (shouldTransferFocus && activeStatusBtn && typeof activeStatusBtn.focus === 'function') {
      try { activeStatusBtn.focus({ preventScroll: true }); } catch { try { activeStatusBtn.focus(); } catch { } }
    }
  }

  function syncAllGroupsAccessibility(st) {
    const groups = Array.from(st.root?.querySelectorAll?.('.ag-v2-mtb-group') || []);
    for (const groupEl of groups) {
      syncGroupAccessibility(st, groupEl);
    }
  }

  function setGroupOpenState(st, groupId, isOpen, emitCallback) {
    const groups = Array.from(st.root.querySelectorAll('.ag-v2-mtb-group') || []);
    let changed = false;

    for (const groupEl of groups) {
      const id = groupEl.getAttribute('data-group');
      removeAttrIfPresent(groupEl, 'aria-expanded');
      if (st.layoutMode === 'flat' && groupEl.classList?.contains?.('ag-v2-mtb-group--flat-able')) {
        setAttrIfChanged(groupEl, 'data-open', 'false');
        syncGroupAccessibility(st, groupEl);
        continue;
      }
      const shouldOpen = Boolean(isOpen && id === groupId);
      const wasOpen = groupEl.getAttribute('data-open') === 'true';
      if (wasOpen !== shouldOpen) {
        groupEl.setAttribute('data-open', shouldOpen ? 'true' : 'false');
        changed = true;
        if (emitCallback && typeof st.callbacks.onGroupToggle === 'function') {
          st.callbacks.onGroupToggle(id, shouldOpen);
        }
      }
      syncGroupAccessibility(st, groupEl);
    }

    st.openGroupId = isOpen ? groupId : null;
    if (changed) bumpMorphInteractionEpoch(st);
    return changed;
  }

  function setGroupActiveTool(st, groupEl, toolId) {
    if (!groupEl) return -1;
    const groupId = groupEl.getAttribute('data-group');
    const items = Array.from(groupEl.querySelectorAll('.ag-v2-mtb-sub-btn') || []);
    let matchedIdx = -1;
    items.forEach((btn, idx) => {
      if (btn.getAttribute('data-tool') === toolId) matchedIdx = idx;
    });
    if (matchedIdx < 0) return -1;

    if (
      groupEl.getAttribute('data-active-tool') === toolId
      && items[matchedIdx]?.getAttribute('data-active') === 'true'
      && (!groupId || st.activeTools[groupId] === toolId)
    ) {
      syncGroupAccessibility(st, groupEl);
      return matchedIdx;
    }

    items.forEach((btn, idx) => {
      const active = idx === matchedIdx;
      setAttrIfChanged(btn, 'data-active', active ? 'true' : 'false');
      setAttrIfChanged(btn, 'aria-pressed', active ? 'true' : 'false');
    });

    setAttrIfChanged(groupEl, 'data-active-tool', toolId);
    setStylePropIfChanged(groupEl, '--ag-mtb-active-idx', String(matchedIdx));
    syncGroupAccessibility(st, groupEl);
    if (groupId) st.activeTools[groupId] = toolId;
    bumpMorphInteractionEpoch(st);
    return matchedIdx;
  }

  function initMorphToolbarUI(root, callbacks = {}) {
    const st = getOrCreateMorphState(root);
    st.callbacks = callbacks || {};

    if (st.initialized) {
      return buildMorphControllerHandle(st);
    }
    st.initialized = true;

    const shell = byId(root, 'ag-v2-mtb-shell');
    if (!shell) {
      return buildMorphControllerHandle(st);
    }

    const handleShellClick = (evt) => {
      const target = evt?.target && typeof evt.target.closest === 'function' ? evt.target : null;
      if (!target) return;

      const closeBtn = target.closest('[data-group-close]');
      if (closeBtn) {
        evt.stopPropagation?.();
        clearPendingCollapseTimer(st);
        const groupId = closeBtn.getAttribute('data-group-close');
        setGroupOpenState(st, groupId, false, true);
        return;
      }

      const slotBtn = target.closest('[data-slot]');
      if (slotBtn) {
        evt.stopPropagation?.();
        clearPendingCollapseTimer(st);
        const slotId = slotBtn.getAttribute('data-slot');
        if (slotId === 'merged-tools') {
          const nextExpanded = st.root.getAttribute('data-merged-expanded') !== 'true';
          st.root.setAttribute('data-merged-expanded', nextExpanded ? 'true' : 'false');
          slotBtn.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
          if (!nextExpanded && st.openGroupId) setGroupOpenState(st, st.openGroupId, false, true);
          if (typeof st.callbacks.onSlotClick === 'function') st.callbacks.onSlotClick(slotId, { layoutMode: st.layoutMode, expanded: nextExpanded, event: evt });
          return;
        }
        if (st.openGroupId) {
          setGroupOpenState(st, st.openGroupId, false, true);
        }
        if (typeof st.callbacks.onSlotClick === 'function') {
          st.callbacks.onSlotClick(slotId, {
            layoutMode: st.layoutMode,
            altKey: Boolean(evt.altKey),
            detail: evt.detail,
            event: evt
          });
        }
        return;
      }

      const subBtn = target.closest('[data-group-item]');
      if (subBtn) {
        evt.stopPropagation?.();
        const groupId = subBtn.getAttribute('data-group-item');
        const toolId = subBtn.getAttribute('data-tool');
        const groupEl = subBtn.closest('.ag-v2-mtb-group');
        if (!groupEl) return;

        if (st.layoutMode === 'flat' && groupEl.classList?.contains?.('ag-v2-mtb-group--flat-able')) {
          clearPendingCollapseTimer(st);
          if (st.openGroupId) setGroupOpenState(st, st.openGroupId, false, true);
          if (typeof st.callbacks.onSlotClick === 'function') {
            st.callbacks.onSlotClick(toolId, { groupId, layoutMode: 'flat', event: evt });
          }
          return;
        }

        const isOpen = groupEl.getAttribute('data-open') === 'true';

        if (!isOpen) {
          clearPendingCollapseTimer(st);
          setGroupOpenState(st, groupId, true, true);
          return;
        }

        const prevTool = groupEl.getAttribute('data-active-tool');
        setGroupActiveTool(st, groupEl, toolId);

        if (typeof st.callbacks.onSubToolSelect === 'function') {
          st.callbacks.onSubToolSelect(groupId, toolId, {
            previousTool: prevTool,
            layoutMode: st.layoutMode,
            event: evt
          });
        }

        clearPendingCollapseTimer(st);
        const rawDelay = (st.reducedMotion || st.liteMode) ? 0 : Math.round((prevTool === toolId ? 85 : 165) * st.speedMult);
        if (rawDelay <= 0) {
          setGroupOpenState(st, groupId, false, true);
        } else {
          st.collapseTimer = setTimeout(() => {
            st.collapseTimer = null;
            if (st.openGroupId === groupId) {
              setGroupOpenState(st, groupId, false, true);
            }
          }, rawDelay);
        }
      }
    };

    const handleShellContextMenu = (evt) => {
      const target = evt?.target && typeof evt.target.closest === 'function' ? evt.target : null;
      if (!target) return;
      const quotaSlot = target.closest('#ag-v2-mtb-slot-ring-primary, [data-slot="ring-primary"], [data-slot="quota"]');
      if (!quotaSlot) return;
      evt.preventDefault?.();
      evt.stopPropagation?.();
      evt.stopImmediatePropagation?.();
      clearPendingCollapseTimer(st);
      if (st.openGroupId) {
        setGroupOpenState(st, st.openGroupId, false, true);
      }
      if (typeof st.callbacks.onQuotaContextMenu === 'function') {
        st.callbacks.onQuotaContextMenu(evt);
      } else if (typeof st.callbacks.onSlotClick === 'function') {
        st.callbacks.onSlotClick('ring-primary-contextmenu', { layoutMode: st.layoutMode, rightClick: true, event: evt });
      }
    };

    const handlePointerOver = (evt) => {
      if (typeof st.callbacks.onSlotHover !== 'function') return;
      const btn = evt?.target && typeof evt.target.closest === 'function'
        ? evt.target.closest('[data-slot], [data-tool]')
        : null;
      if (!btn) return;
      const id = btn.getAttribute('data-slot') || btn.getAttribute('data-tool');
      st.callbacks.onSlotHover(id, { groupId: btn.getAttribute('data-group-item') || null });
    };

    const handlePointerLeave = () => {
      if (typeof st.callbacks.onSlotHover === 'function') {
        st.callbacks.onSlotHover(null, { groupId: null });
      }
    };

    const ownerDoc = root.host ? root.host.ownerDocument : (root.ownerDocument || (root.nodeType === 9 ? root : null));

    const quotaSlot = byId(root, 'ag-v2-mtb-slot-ring-primary');
    const quotaPreview = byId(root, 'ag-v2-mtb-quota-preview');
    if (quotaSlot && quotaPreview) {
      let quotaPreviewPopoverOpen = false;
      const isQuotaPreviewOpen = () => {
        if (quotaPreviewPopoverOpen) return true;
        try {
          if (typeof quotaPreview.matches === 'function' && quotaPreview.matches(':popover-open')) return true;
        } catch { }
        return false;
      };
      const positionQuotaPreview = () => {
        const rect = quotaSlot.getBoundingClientRect();
        if (!rect || (rect.width <= 0 && rect.height <= 0)) return false;
        const viewportWidth = ownerDoc?.documentElement?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280;
        const viewportHeight = ownerDoc?.documentElement?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800) || 800;
        const previewW = quotaPreview.offsetWidth || 96;
        const previewH = quotaPreview.offsetHeight || 44;
        const clampedLeft = Math.max(8, Math.min(rect.left, viewportWidth - previewW - 8));
        let nextTop = rect.bottom + 5;
        if (nextTop + previewH > viewportHeight - 8 && rect.top - previewH - 5 >= 8) {
          nextTop = rect.top - previewH - 5;
        }
        nextTop = Math.max(8, Math.min(nextTop, viewportHeight - previewH - 8));
        quotaPreview.style.top = `${Math.round(nextTop)}px`;
        quotaPreview.style.left = `${Math.round(clampedLeft)}px`;
        return true;
      };
      const hideQuotaPreview = () => {
        const shouldCallHide = isQuotaPreviewOpen() || !quotaPreview.hidden;
        quotaPreviewPopoverOpen = false;
        try {
          if (shouldCallHide && typeof quotaPreview.hidePopover === 'function') {
            quotaPreview.hidePopover();
          }
        } catch { }
        quotaPreview.hidden = true;
        quotaPreview.setAttribute('aria-hidden', 'true');
      };
      const showQuotaPreview = () => {
        if (typeof quotaPreview.showPopover !== 'function') return;
        if (!quotaPreview.textContent || st.root.getAttribute('data-retracted') === 'true' || st.isPageHidden) {
          hideQuotaPreview();
          return;
        }
        const rootScopeNode = typeof root?.getRootNode === 'function' ? root.getRootNode() : null;
        const hoverMenuSuppressed = Boolean(
          (root && typeof root.querySelector === 'function' && root.querySelector('style[data-ag-quota-ring-hover-menu="true"]'))
          || (rootScopeNode && rootScopeNode !== root && typeof rootScopeNode.querySelector === 'function' && rootScopeNode.querySelector('style[data-ag-quota-ring-hover-menu="true"]'))
          || (ownerDoc && ownerDoc !== root && ownerDoc !== rootScopeNode && typeof ownerDoc.querySelector === 'function' && ownerDoc.querySelector('style[data-ag-quota-ring-hover-menu="true"]'))
        );
        if (hoverMenuSuppressed) {
          hideQuotaPreview();
          return;
        }
        if (!positionQuotaPreview()) {
          hideQuotaPreview();
          return;
        }
        quotaPreview.hidden = false;
        quotaPreview.setAttribute('aria-hidden', 'false');
        try {
          if (!isQuotaPreviewOpen()) quotaPreview.showPopover();
          quotaPreviewPopoverOpen = true;
        } catch { }
        positionQuotaPreview();
      };
      st.hideQuotaPreview = hideQuotaPreview;
      st.updateQuotaPreviewPosition = () => {
        if (isQuotaPreviewOpen()) {
          if (!positionQuotaPreview()) hideQuotaPreview();
        }
      };
      if (typeof quotaPreview.showPopover === 'function') {
        const listeners = [
          ['pointerenter', showQuotaPreview], ['pointerleave', hideQuotaPreview],
          ['focus', showQuotaPreview], ['blur', hideQuotaPreview],
          ['click', hideQuotaPreview], ['contextmenu', hideQuotaPreview]
        ];
        for (const [event, listener] of listeners) quotaSlot.addEventListener(event, listener);
        st.cleanupFns.push(() => {
          hideQuotaPreview();
          for (const [event, listener] of listeners) quotaSlot.removeEventListener(event, listener);
        });
      } else {
        st.cleanupFns.push(() => {
          hideQuotaPreview();
        });
      }
    }

    const retractHandle = byId(root, 'ag-v2-mtb-retract-handle');
    const handleRetractClick = (evt) => {
      evt?.stopPropagation?.();
      if (typeof st.callbacks.onRetractHandleClick === 'function') st.callbacks.onRetractHandleClick(evt);
    };
    if (retractHandle) {
      retractHandle.addEventListener('click', handleRetractClick);
      st.cleanupFns.push(() => retractHandle.removeEventListener('click', handleRetractClick));
    }
    const handleOutsidePointerDown = (evt) => {
      const mergedExpanded = st.root.getAttribute('data-merged-expanded') === 'true';
      if (!st.openGroupId && !mergedExpanded) return;
      const path = typeof evt?.composedPath === 'function' ? evt.composedPath() : [];
      const inside = path.length > 0 ? path.includes(shell) : Boolean(evt?.target && shell.contains?.(evt.target));
      if (!inside) {
        clearPendingCollapseTimer(st);
        if (st.openGroupId) setGroupOpenState(st, st.openGroupId, false, true);
        if (mergedExpanded) {
          setAttrIfChanged(st.root, 'data-merged-expanded', 'false');
          setAttrIfChanged(byId(st.root, 'ag-v2-mtb-slot-merged'), 'aria-expanded', 'false');
        }
      }
    };
    const focusSafely = (el) => {
      if (!el || typeof el.focus !== 'function') return;
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { } }
    };
    const ownerWin = st.callbacks.window || ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    st.ownerWin = ownerWin;
    const getVisualOrderWeight = (btn) => {
      const id = btn.id || '';
      if (id === 'ag-v2-mtb-slot-ring-primary') return 10;
      if (id === 'ag-v2-mtb-slot-ring-secondary') return 20;
      if (id === 'ag-v2-mtb-slot-merged') return 30;
      if (btn.closest?.('#ag-v2-mtb-group-ttft')) {
        if (btn.classList?.contains?.('ag-v2-mtb-close-btn')) return 31;
        return 32 + (Number(btn.getAttribute?.('data-idx')) || 0);
      }
      if (btn.closest?.('#ag-v2-mtb-group-stats')) {
        if (btn.classList?.contains?.('ag-v2-mtb-close-btn')) return 41;
        return 42 + (Number(btn.getAttribute?.('data-idx')) || 0);
      }
      if (id === 'ag-v2-mtb-slot-cli') return 50;
      return 60;
    };
    const getVisibleToolbarButtons = () => {
      if (st.root.hidden || st.root.getAttribute('data-retracted') === 'true') return [];
      const widthTier = st.root.getAttribute('data-width-tier') || 'full';
      const mergedExpanded = st.root.getAttribute('data-merged-expanded') === 'true';
      const rawButtons = Array.from(shell.querySelectorAll?.('button') || []);
      const visibleButtons = [];
      for (const btn of rawButtons) {
        if (!btn || btn.hidden || btn.disabled) continue;
        if (btn.getAttribute?.('aria-disabled') === 'true' || btn.getAttribute?.('aria-hidden') === 'true') continue;
        const tabAttr = btn.getAttribute?.('tabindex');
        if (tabAttr === '-1' || (typeof btn.tabIndex === 'number' && btn.tabIndex < 0)) continue;
        if (btn.style?.display === 'none' || btn.style?.visibility === 'hidden') continue;
        if (btn.id === 'ag-v2-mtb-slot-merged' && widthTier !== 'merged') continue;
        if (btn.id === 'ag-v2-mtb-slot-ring-secondary' && widthTier === 'minimal') continue;
        const ownerGroup = btn.closest?.('.ag-v2-mtb-group');
        if (ownerGroup) {
          if (widthTier === 'minimal') continue;
          if (widthTier === 'merged' && !mergedExpanded) continue;
          const isFlatGroup = Boolean(
            st.layoutMode === 'flat'
            && ownerGroup.classList?.contains?.('ag-v2-mtb-group--flat-able')
          );
          const groupOpen = !isFlatGroup && ownerGroup.getAttribute?.('data-open') === 'true';
          if (btn.classList?.contains?.('ag-v2-mtb-close-btn') && !groupOpen) continue;
          if (btn.classList?.contains?.('ag-v2-mtb-sub-btn') && !isFlatGroup && !groupOpen && btn.getAttribute?.('data-active') !== 'true') {
            continue;
          }
        }
        let hiddenAncestor = false;
        let cur = btn.parentElement;
        while (cur && cur !== shell) {
          if (cur.hidden || cur.style?.display === 'none' || cur.style?.visibility === 'hidden') {
            hiddenAncestor = true;
            break;
          }
          cur = cur.parentElement;
        }
        if (hiddenAncestor) continue;
        if (ownerWin && typeof ownerWin.getComputedStyle === 'function') {
          try {
            const cs = ownerWin.getComputedStyle(btn);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) continue;
          } catch { }
        }
        visibleButtons.push(btn);
      }
      visibleButtons.sort((a, b) => getVisualOrderWeight(a) - getVisualOrderWeight(b));
      return visibleButtons;
    };
    const handleShellKeyDown = (evt) => {
      const key = evt?.key;
      if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
      const buttons = getVisibleToolbarButtons();
      if (buttons.length === 0) return;
      const rootNode = typeof st.root.getRootNode === 'function' ? st.root.getRootNode() : null;
      const activeEl = rootNode?.activeElement || ownerDoc?.activeElement || null;
      const targetBtn = (evt?.target && typeof evt.target.closest === 'function' ? evt.target.closest('button') : null)
        || (activeEl && typeof activeEl.closest === 'function' ? activeEl.closest('button') : activeEl);
      const currentIdx = buttons.indexOf(targetBtn);
      if (currentIdx < 0) return;
      evt.preventDefault?.();
      evt.stopPropagation?.();
      let nextIdx = currentIdx;
      if (key === 'ArrowRight') nextIdx = (currentIdx + 1) % buttons.length;
      else if (key === 'ArrowLeft') nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
      else if (key === 'Home') nextIdx = 0;
      else if (key === 'End') nextIdx = buttons.length - 1;
      focusSafely(buttons[nextIdx]);
    };
    const handleKeyDown = (evt) => {
      if (evt?.key === 'Escape') {
        if (evt.isComposing || evt.keyCode === 229) return;
        st.hideQuotaPreview?.();
        const rootNode = typeof st.root.getRootNode === 'function' ? st.root.getRootNode() : null;
        const activeEl = rootNode?.activeElement || ownerDoc?.activeElement || null;
        let consumedEscape = false;
        if (st.openGroupId) {
          const closingGroupId = st.openGroupId;
          clearPendingCollapseTimer(st);
          setGroupOpenState(st, closingGroupId, false, true);
          const grpEl = st.root.querySelector?.(`.ag-v2-mtb-group[data-group="${closingGroupId}"]`);
          if (grpEl && (!activeEl || grpEl.contains?.(activeEl))) {
            const repBtn = grpEl.querySelector?.('.ag-v2-mtb-sub-btn[data-active="true"]');
            focusSafely(repBtn);
          }
          consumedEscape = true;
        }
        if (st.root.getAttribute('data-merged-expanded') === 'true') {
          setAttrIfChanged(st.root, 'data-merged-expanded', 'false');
          const mergedBtn = byId(st.root, 'ag-v2-mtb-slot-merged');
          setAttrIfChanged(mergedBtn, 'aria-expanded', 'false');
          if (!activeEl || shell.contains?.(activeEl)) {
            focusSafely(mergedBtn);
          }
          consumedEscape = true;
        }
        if (consumedEscape) {
          evt.stopPropagation?.();
        }
      }
    };
    syncAllGroupsAccessibility(st);
    shell.addEventListener('click', handleShellClick);
    shell.addEventListener('contextmenu', handleShellContextMenu);
    shell.addEventListener('pointerover', handlePointerOver);
    shell.addEventListener('pointerleave', handlePointerLeave);
    shell.addEventListener('keydown', handleShellKeyDown);
    st.cleanupFns.push(() => {
      shell.removeEventListener('click', handleShellClick);
      shell.removeEventListener('contextmenu', handleShellContextMenu);
      shell.removeEventListener('pointerover', handlePointerOver);
      shell.removeEventListener('pointerleave', handlePointerLeave);
      shell.removeEventListener('keydown', handleShellKeyDown);
    });
    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      let blurSyncTimer = null;
      const isMtbPageHidden = () => isMorphPageHidden(ownerDoc, ownerWin);
      const syncPageHidden = () => {
        try {
          const hiddenNow = isMtbPageHidden();
          const wasHidden = st.isPageHidden;
          st.isPageHidden = hiddenNow;
          const nextVal = hiddenNow ? 'true' : 'false';
          if (st.root) {
            setAttrIfChanged(st.root, 'data-page-hidden', nextVal);
          }
          if (hiddenNow) {
            st.hideQuotaPreview?.();
          }
          if (!hiddenNow && (wasHidden || st.pendingRenderOnVisible || st.pendingHiddenData)) {
            st.pendingRenderOnVisible = false;
            if (st.pendingHiddenData && st.root) {
              const deferredData = st.pendingHiddenData;
              st.pendingHiddenData = null;
              renderMorphToolbarUI(st.root, { ...deferredData, __flushingHidden: true });
            }
            st.onVisibilityWake?.();
            st.updateQuotaPreviewPosition?.();
          }
        } catch { }
      };
      const onBlurSyncHidden = () => {
        st.hideQuotaPreview?.();
        syncPageHidden();
        if (blurSyncTimer) {
          try { clearTimeout(blurSyncTimer); } catch { }
          blurSyncTimer = null;
        }
        try {
          blurSyncTimer = setTimeout(() => {
            blurSyncTimer = null;
            syncPageHidden();
          }, 80);
        } catch { }
      };
      const outsideEventType = resolveOutsideCloseEventType(ownerWin);
      let syncedThinkingHost = null;
      let syncedLiteHost = null;
      const resolveThinkingHost = () => {
        try {
          const rn = typeof st.root?.getRootNode === 'function' ? st.root.getRootNode() : null;
          if (rn && rn.host) return rn.host;
        } catch { }
        return null;
      };
      const isLiteModeNow = () => {
        const domFlag = readDomLiteModeFlag(ownerDoc);
        if (domFlag !== null) return domFlag;
        return st.liteModeEventState === true;
      };
      const syncLiteMode = (ev = null) => {
        try {
          if (ev) {
            const domFlag = readDomLiteModeFlag(ownerDoc);
            const evFlag = extractLiteModeEventFlag(ev);
            if (domFlag !== null) st.liteModeEventState = null;
            else if (evFlag !== null) st.liteModeEventState = evFlag;
            else st.liteModeEventState = null;
          }
          const active = isLiteModeNow();
          st.liteMode = active;
          const shadowHost = resolveThinkingHost();
          if (syncedLiteHost && syncedLiteHost !== shadowHost) {
            removeAttrIfPresent(syncedLiteHost, LITE_MODE_ATTR);
          }
          syncedLiteHost = shadowHost;
          if (active) {
            if (st.root) setAttrIfChanged(st.root, LITE_MODE_ATTR, 'true');
            if (shadowHost) setAttrIfChanged(shadowHost, LITE_MODE_ATTR, 'true');
          } else {
            if (st.root) removeAttrIfPresent(st.root, LITE_MODE_ATTR);
            if (shadowHost) removeAttrIfPresent(shadowHost, LITE_MODE_ATTR);
          }
        } catch { }
      };
      const syncThinkingActive = () => {
        try {
          const active = ownerDoc.documentElement?.getAttribute?.(THINKING_ACTIVE_ATTR) === 'true';
          const shadowHost = resolveThinkingHost();
          if (syncedThinkingHost && syncedThinkingHost !== shadowHost) {
            removeAttrIfPresent(syncedThinkingHost, HOST_THINKING_ACTIVE_ATTR);
          }
          syncedThinkingHost = shadowHost;
          if (active) {
            if (st.root) setAttrIfChanged(st.root, HOST_THINKING_ACTIVE_ATTR, 'true');
            if (shadowHost) setAttrIfChanged(shadowHost, HOST_THINKING_ACTIVE_ATTR, 'true');
          } else {
            if (st.root) removeAttrIfPresent(st.root, HOST_THINKING_ACTIVE_ATTR);
            if (shadowHost) removeAttrIfPresent(shadowHost, HOST_THINKING_ACTIVE_ATTR);
          }
        } catch { }
      };
      let thinkingObserver = null;
      const MutationObserverCtor = ownerWin?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if ((ownerDoc.documentElement || ownerDoc.body) && typeof MutationObserverCtor === 'function') {
        try {
          thinkingObserver = new MutationObserverCtor(() => {
            syncThinkingActive();
            syncLiteMode();
          });
          if (ownerDoc.documentElement) {
            thinkingObserver.observe(ownerDoc.documentElement, {
              attributes: true,
              attributeFilter: [THINKING_ACTIVE_ATTR, LITE_MODE_ATTR]
            });
          }
          if (ownerDoc.body && ownerDoc.body !== ownerDoc.documentElement) {
            thinkingObserver.observe(ownerDoc.body, {
              attributes: true,
              attributeFilter: [LITE_MODE_ATTR]
            });
          }
        } catch {
          thinkingObserver = null;
        }
      }
      const onLiteModeEvent = (ev) => {
        syncLiteMode(ev);
      };
      syncThinkingActive();
      syncLiteMode();
      syncPageHidden();
      ownerDoc.addEventListener('visibilitychange', syncPageHidden);
      ownerWin?.addEventListener?.('resize', syncPageHidden);
      ownerWin?.addEventListener?.('focus', syncPageHidden);
      ownerWin?.addEventListener?.('blur', onBlurSyncHidden);
      for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
        ownerWin?.addEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
        ownerDoc.addEventListener(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
      }
      ownerDoc.addEventListener(outsideEventType, handleOutsidePointerDown, true);
      ownerDoc.addEventListener('keydown', handleKeyDown);
      st.cleanupFns.push(() => {
        if (thinkingObserver) {
          try { thinkingObserver.disconnect(); } catch { }
          thinkingObserver = null;
        }
        try {
          if (st.root) {
            removeAttrIfPresent(st.root, HOST_THINKING_ACTIVE_ATTR);
            removeAttrIfPresent(st.root, LITE_MODE_ATTR);
          }
          const shadowHost = syncedThinkingHost || syncedLiteHost || resolveThinkingHost();
          if (shadowHost) {
            removeAttrIfPresent(shadowHost, HOST_THINKING_ACTIVE_ATTR);
            removeAttrIfPresent(shadowHost, LITE_MODE_ATTR);
          }
          syncedThinkingHost = null;
          syncedLiteHost = null;
          st.liteMode = false;
          st.liteModeEventState = null;
        } catch { }
        if (blurSyncTimer) {
          try { clearTimeout(blurSyncTimer); } catch { }
          blurSyncTimer = null;
        }
        for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
          ownerWin?.removeEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
          ownerDoc.removeEventListener(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
        }
        ownerDoc.removeEventListener('visibilitychange', syncPageHidden);
        ownerWin?.removeEventListener?.('resize', syncPageHidden);
        ownerWin?.removeEventListener?.('focus', syncPageHidden);
        ownerWin?.removeEventListener?.('blur', onBlurSyncHidden);
        ownerDoc.removeEventListener(outsideEventType, handleOutsidePointerDown, true);
        ownerDoc.removeEventListener('keydown', handleKeyDown);
      });
    } else if (ownerWin && typeof ownerWin.addEventListener === 'function') {
      const handleWinOnlyBlur = () => { st.hideQuotaPreview?.(); };
      ownerWin.addEventListener('keydown', handleKeyDown);
      ownerWin.addEventListener('blur', handleWinOnlyBlur);
      st.cleanupFns.push(() => {
        ownerWin.removeEventListener('keydown', handleKeyDown);
        ownerWin.removeEventListener('blur', handleWinOnlyBlur);
      });
    }

    return buildMorphControllerHandle(st);
  }

  function buildMorphControllerHandle(st) {
    return {
      openGroup(groupId) {
        clearPendingCollapseTimer(st);
        setGroupOpenState(st, groupId, true, true);
      },
      hideQuotaPreview() {
        st.hideQuotaPreview?.();
      },
      closeAll() {
        clearPendingCollapseTimer(st);
        st.hideQuotaPreview?.();
        st.root.setAttribute('data-merged-expanded', 'false');
        byId(st.root, 'ag-v2-mtb-slot-merged')?.setAttribute('aria-expanded', 'false');
        if (st.openGroupId) {
          setGroupOpenState(st, st.openGroupId, false, true);
        }
      },
      setSpeedMultiplier(mult) {
        const safe = clamp(Number(mult) || 1, 0.25, 5);
        st.speedMult = safe;
        bumpMorphInteractionEpoch(st);
        const rootEl = getCachedEl(st, st.root, 'ag-v2-mtb-root');
        if (rootEl) {
          rootEl.style?.setProperty?.('--ag-mtb-speed-mult', String(safe));
          rootEl.setAttribute('data-speed-multiplier', String(safe));
        }
      },
      getState() {
        return {
          layoutMode: st.layoutMode,
          labelSize: st.labelSize,
          speedMultiplier: st.speedMult,
          reducedMotion: st.reducedMotion,
          openGroupId: st.openGroupId,
          hasPendingCollapse: st.collapseTimer !== null,
          activeTools: {
            ttftGroup: st.activeTools['ttft-group'],
            statsGroup: st.activeTools['stats-group']
          },
          ttftElapsed: st.ttftElapsed,
          ttftRunning: st.ttftRunning,
          ttftTurns: st.ttftTurns,
          needleAngle: st.needleAngle,
          isPageHidden: st.isPageHidden,
          liteMode: Boolean(st.liteMode),
          pendingRenderOnVisible: Boolean(st.pendingRenderOnVisible),
          uiRenderCount: st.uiRenderCount,
          uiShortCircuitCount: st.uiShortCircuitCount,
          hiddenDeferCount: st.hiddenDeferCount,
          hasPendingHiddenData: Boolean(st.pendingHiddenData),
          lastSignature: st.lastUiDataSig
        };
      },
      destroy() {
        clearPendingCollapseTimer(st);
        st.cleanupFns.forEach(fn => { try { fn(); } catch { } });
        st.cleanupFns = [];
        st.initialized = false;
        INSTANCE_MAP.delete(st.root);
      }
    };
  }

  function renderMorphToolbarUI(root, data) {
    if (!root || !data || typeof data !== 'object') return { applied: false, reason: 'invalid-args' };
    const st = getOrCreateMorphState(root);
    const rootEl = getCachedEl(st, root, 'ag-v2-mtb-root');
    if (!rootEl) return { applied: false, reason: 'missing-root' };

    const ownerDoc = root.host ? root.host.ownerDocument : (root.ownerDocument || (root.nodeType === 9 ? root : null));
    const ownerWin = st.ownerWin || ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const docHiddenNow = isMorphPageHidden(ownerDoc, ownerWin);
    if (docHiddenNow && !data.__allowWhileHidden) {
      st.isPageHidden = true;
      st.pendingRenderOnVisible = true;
      st.hideQuotaPreview?.();
      setAttrIfChanged(rootEl, 'data-page-hidden', 'true');
      st.pendingHiddenData = mergeMorphRenderData(st.pendingHiddenData, data);
      st.hiddenDeferCount += 1;
      return { applied: false, deferred: true, reason: 'hidden' };
    }

    if (docHiddenNow) {
      st.isPageHidden = true;
      setAttrIfChanged(rootEl, 'data-page-hidden', 'true');
    } else if (st.isPageHidden) {
      st.isPageHidden = false;
      st.pendingRenderOnVisible = false;
      setAttrIfChanged(rootEl, 'data-page-hidden', 'false');
    } else if (st.pendingRenderOnVisible) {
      st.pendingRenderOnVisible = false;
    }

    let effectiveData = data;
    if (st.pendingHiddenData && !data.__flushingHidden) {
      effectiveData = mergeMorphRenderData(st.pendingHiddenData, data);
      st.pendingHiddenData = null;
    }
    data = effectiveData;

    const nextUiSig = buildMorphUiSignature(st, data);
    if (nextUiSig === st.lastUiDataSig) {
      st.uiShortCircuitCount += 1;
      return { applied: true, shortCircuited: true };
    }
    st.lastUiDataSig = nextUiSig;
    st.uiRenderCount += 1;

    if (data.statusSlot === 'ttft' || data.statusSlot === 'tok-speed') {
      setAttrIfChanged(rootEl, 'data-status-slot', data.statusSlot);
    }

    if (data.layoutMode === 'submenu' || data.layoutMode === 'flat') {
      if (st.layoutMode !== data.layoutMode) {
        st.layoutMode = data.layoutMode;
        setAttrIfChanged(rootEl, 'data-layout', data.layoutMode);
        if (data.layoutMode === 'flat' && st.openGroupId === 'ttft-group') {
          clearPendingCollapseTimer(st);
          setGroupOpenState(st, 'ttft-group', false, false);
        }
        syncAllGroupsAccessibility(st);
      }
    }

    if (data.labelSize === 'xs' || data.labelSize === 'sm' || data.labelSize === 'md') {
      st.labelSize = data.labelSize;
      setAttrIfChanged(rootEl, 'data-label-size', data.labelSize);
    }

    const hasCustomMetricPx = data.metricFontSizePx !== undefined && data.metricFontSizePx !== null && Number.isFinite(Number(data.metricFontSizePx));
    const effectiveMetricPx = hasCustomMetricPx
      ? clamp(Math.round(Number(data.metricFontSizePx)), 8, 14)
      : (st.metricFontSizePx || (st.labelSize === 'xs' ? 9 : (st.labelSize === 'md' ? 11 : 10)));
    const tierForGeom = (typeof data.widthTier === 'string' && ['full', 'compact-labels', 'merged', 'minimal'].includes(data.widthTier))
      ? data.widthTier
      : (rootEl.getAttribute('data-width-tier') || 'full');
    const isNarrowTier = tierForGeom !== 'full' || data.compact === true || rootEl.getAttribute('data-compact') === 'true';
    const nextGeomSig = `${effectiveMetricPx}|${isNarrowTier ? 1 : 0}`;
    if (st.geomSig !== nextGeomSig) {
      st.geomSig = nextGeomSig;
      st.metricFontSizePx = effectiveMetricPx;
      setAttrIfChanged(rootEl, 'data-metric-font-size', String(effectiveMetricPx));
      setStylePropIfChanged(rootEl, '--ag-mtb-micro-scale', '1');
      setStylePropIfChanged(rootEl, '--ag-mtb-micro-font-size', `${effectiveMetricPx}px`);
      const iconPx = effectiveMetricPx <= 10 ? 17 : (effectiveMetricPx <= 12 ? 15 : 14);
      const microWrapH = effectiveMetricPx + 2;
      setStylePropIfChanged(rootEl, '--ag-mtb-metric-icon-size', `${iconPx}px`);
      setStylePropIfChanged(rootEl, '--ag-mtb-micro-wrap-h', `${microWrapH}px`);
      const baseHeightPx = isNarrowTier ? 34 : 36;
      const minHeightForStack = iconPx + microWrapH + 10;
      const computedHeightPx = Math.max(baseHeightPx, minHeightForStack);
      const baseSlotPx = isNarrowTier ? 34 : 42;
      const extraSlotPx = effectiveMetricPx > 10 ? (effectiveMetricPx - 10) * 5 : 0;
      const computedSlotPx = baseSlotPx + extraSlotPx;
      if (effectiveMetricPx > 10 || computedHeightPx > baseHeightPx) {
        setStylePropIfChanged(rootEl, '--ag-mtb-height', `${computedHeightPx}px`);
        setStylePropIfChanged(rootEl, '--ag-mtb-slot', `${computedSlotPx}px`);
      } else {
        removeStylePropIfPresent(rootEl, '--ag-mtb-height');
        removeStylePropIfPresent(rootEl, '--ag-mtb-slot');
      }
    }

    if (typeof data.speedMultiplier === 'number' && Number.isFinite(data.speedMultiplier)) {
      const nextMult = clamp(data.speedMultiplier, 0.25, 5);
      if (st.speedMult !== nextMult || rootEl.getAttribute('data-speed-multiplier') !== String(nextMult)) {
        st.speedMult = nextMult;
        setStylePropIfChanged(rootEl, '--ag-mtb-speed-mult', String(nextMult));
        setAttrIfChanged(rootEl, 'data-speed-multiplier', String(nextMult));
      }
    }

    if (typeof data.reducedMotion === 'boolean') {
      st.reducedMotion = data.reducedMotion;
      setAttrIfChanged(rootEl, 'data-reduced-motion', data.reducedMotion ? 'true' : 'false');
    }

    if (typeof data.compact === 'boolean') {
      setAttrIfChanged(rootEl, 'data-compact', data.compact ? 'true' : 'false');
    }
    if (typeof data.widthTier === 'string' && ['full', 'compact-labels', 'merged', 'minimal'].includes(data.widthTier)) {
      const prevTier = rootEl.getAttribute('data-width-tier');
      setAttrIfChanged(rootEl, 'data-width-tier', data.widthTier);
      if (prevTier !== data.widthTier) {
        setAttrIfChanged(rootEl, 'data-merged-expanded', 'false');
        setAttrIfChanged(getCachedEl(st, root, 'ag-v2-mtb-slot-merged'), 'aria-expanded', 'false');
        if ((data.widthTier === 'merged' || data.widthTier === 'minimal') && st.openGroupId) {
          setGroupOpenState(st, st.openGroupId, false, false);
        }
      }
    }
    if (typeof data.retracted === 'boolean') {
      setAttrIfChanged(rootEl, 'data-retracted', data.retracted ? 'true' : 'false');
      if (data.retracted) st.hideQuotaPreview?.();
      if (data.retracted && st.openGroupId) { clearPendingCollapseTimer(st); setGroupOpenState(st, st.openGroupId, false, false); }
    }
    const retractHandleEl = getCachedEl(st, root, 'ag-v2-mtb-retract-handle');
    if (retractHandleEl) {
      if (typeof data.showRetractHandle === 'boolean') {
        const nextHidden = !data.showRetractHandle;
        if (retractHandleEl.hidden !== nextHidden) retractHandleEl.hidden = nextHidden;
      }
      const isRet = rootEl.getAttribute('data-retracted') === 'true';
      setAttrIfChanged(retractHandleEl, 'aria-expanded', isRet ? 'false' : 'true');
      if (typeof data.retractHandleLabel === 'string' && data.retractHandleLabel) {
        setAttrIfChanged(retractHandleEl, 'aria-label', data.retractHandleLabel);
        if (retractHandleEl.title !== data.retractHandleLabel) retractHandleEl.title = data.retractHandleLabel;
      }
    }

    if (data.primaryRing && typeof data.primaryRing === 'object') {
      const pct = clamp(Number(data.primaryRing.percent) || 0, 0, 100);
      const arc = getCachedEl(st, root, 'ag-v2-mtb-ring-primary-arc');
      const slot = getCachedEl(st, root, 'ag-v2-mtb-slot-ring-primary');
      const b5El = getCachedEl(st, root, 'ag-v2-mtb-quota-badge-5h');
      const b7El = getCachedEl(st, root, 'ag-v2-mtb-quota-badge-7d');
      if (arc) {
        setAttrIfChanged(arc, 'stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(4));
      }
      if (slot) {
        if (data.primaryRing.status) setAttrIfChanged(slot, 'data-status', String(data.primaryRing.status));
        if (typeof data.primaryRing.activeWindow === 'string') {
          const aw = data.primaryRing.activeWindow;
          setAttrIfChanged(slot, 'data-quota-window', aw);
          if (b5El) setAttrIfChanged(b5El, 'data-active', aw === '5h' || aw === 'both' ? 'true' : 'false');
          if (b7El) setAttrIfChanged(b7El, 'data-active', aw === '7d' || aw === 'weekly' || aw === 'both' ? 'true' : 'false');
        }
        if (typeof data.primaryRing.refreshing === 'boolean') {
          const pulseProtected = !data.primaryRing.refreshing && (
            Boolean(slot.__agSpinActive)
            || (Number(slot.__agPulseUntilMs || 0) > Date.now())
          );
          if (!pulseProtected) {
            setAttrIfChanged(slot, 'data-refreshing', data.primaryRing.refreshing ? 'true' : 'false');
          }
        }
        if (typeof data.primaryRing.tooltip === 'string') {
          const preview = getCachedEl(st, root, 'ag-v2-mtb-quota-preview');
          if (preview && typeof data.primaryRing.preview === 'string') {
            if (setTextIfChanged(preview, data.primaryRing.preview)) {
              st.updateQuotaPreviewPosition?.();
            }
            removeAttrIfPresent(slot, 'title');
          } else {
            setAttrIfChanged(slot, 'title', data.primaryRing.tooltip);
          }
          setAttrIfChanged(slot, 'aria-label', data.primaryRing.tooltip);
        }
      }
    }

    if (data.secondaryRing && typeof data.secondaryRing === 'object') {
      const pct = clamp(Number(data.secondaryRing.percent) || 0, 0, 100);
      const arc = getCachedEl(st, root, 'ag-v2-mtb-ring-secondary-arc');
      const slot = getCachedEl(st, root, 'ag-v2-mtb-slot-ring-secondary');
      const pctEl = getCachedEl(st, root, 'ag-v2-mtb-context-pct');
      if (arc) {
        setAttrIfChanged(arc, 'stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(4));
      }
      if (pctEl) {
        const nextPctTxt = typeof data.secondaryRing.pctText === 'string'
          ? data.secondaryRing.pctText
          : (data.secondaryRing.hasValue === false ? '--%' : `${Math.round(pct)}%`);
        setTextIfChanged(pctEl, nextPctTxt);
      }
      if (slot) {
        if (data.secondaryRing.status) setAttrIfChanged(slot, 'data-status', String(data.secondaryRing.status));
        if (typeof data.secondaryRing.tooltip === 'string') {
          setAttrIfChanged(slot, 'title', data.secondaryRing.tooltip);
          setAttrIfChanged(slot, 'aria-label', data.secondaryRing.tooltip);
        }
      }
    }

    if (data.ttft && typeof data.ttft === 'object') {
      const hgSvg = getCachedEl(st, root, 'ag-v2-mtb-hg-svg');
      const ttftLabel = getCachedEl(st, root, 'ag-v2-mtb-ttft-label');
      const running = Boolean(data.ttft.running);
      st.ttftRunning = running;
      setAttrIfChanged(rootEl, 'data-ttft-running', running ? 'true' : 'false');

      if (typeof data.ttft.displayText === 'string') {
        if (ttftLabel) setTextIfChanged(ttftLabel, data.ttft.displayText);
      } else {
        const rawSec = data.ttft.elapsedSeconds;
        const hasSec = rawSec != null && Number.isFinite(Number(rawSec)) && Number(rawSec) >= 0;
        if (running && hasSec) {
          const floored = Math.floor(Number(rawSec));
          if (st.lastTtftSec >= 0 && floored > st.lastTtftSec) {
            st.ttftTurns += 1;
          }
          st.lastTtftSec = floored;
          st.ttftElapsed = floored;
          setStylePropIfChanged(hgSvg, '--ag-mtb-hg-turns', String(st.ttftTurns));
        } else {
          if (!running) st.lastTtftSec = -1;
          st.ttftElapsed = hasSec ? Math.floor(Number(rawSec)) : null;
        }
        if (ttftLabel) {
          setTextIfChanged(ttftLabel, hasSec ? formatTtftElapsedSeconds(rawSec) : '--');
        }
      }
    }

    if (data.tokSpeed && typeof data.tokSpeed === 'object') {
      const nextPhase = typeof data.tokSpeed.phase === 'string'
        ? data.tokSpeed.phase
        : (typeof data.phase === 'string' ? data.phase : 'idle');
      setAttrIfChanged(rootEl, 'data-speed-phase', nextPhase);
      if (typeof data.tokSpeed.max === 'number' && data.tokSpeed.max > 0) {
        st.tokMax = data.tokSpeed.max;
      }
      if (typeof data.tokSpeed.unit === 'string' && data.tokSpeed.unit.trim()) {
        st.tokUnit = data.tokSpeed.unit.trim();
      }
      const needleEl = getCachedEl(st, root, 'ag-v2-mtb-needle');
      const tokLabel = getCachedEl(st, root, 'ag-v2-mtb-tok-label');
      const val = data.tokSpeed.value;
      const hasVal = val != null && Number.isFinite(Number(val)) && Number(val) >= 0;
      st.needleAngle = hasVal ? tokRateToNeedleAngle(val, st.tokMax) : NEEDLE_MIN_DEG;
      if (needleEl) {
        setAttrIfChanged(needleEl, 'transform', `rotate(${st.needleAngle} 12 15.2)`);
      }
      if (tokLabel) {
        const numSpan = getCachedEl(st, root, 'ag-v2-mtb-tok-num');
        const unitSpan = getCachedEl(st, root, 'ag-v2-mtb-tok-unit');
        if (numSpan && unitSpan) {
          if (typeof data.tokSpeed.displayText === 'string') {
            setTextIfChanged(numSpan, data.tokSpeed.displayText);
            setTextIfChanged(unitSpan, '');
          } else if (hasVal) {
            const n = Number(val);
            setTextIfChanged(numSpan, n === 0 ? '0' : String(Math.round(n)));
            setTextIfChanged(unitSpan, ` ${st.tokUnit}`);
          } else {
            setTextIfChanged(numSpan, '--');
            setTextIfChanged(unitSpan, ` ${st.tokUnit}`);
          }
        } else if (typeof data.tokSpeed.displayText === 'string') {
          setTextIfChanged(tokLabel, data.tokSpeed.displayText);
        } else if (hasVal) {
          const n = Number(val);
          setTextIfChanged(tokLabel, `${n === 0 ? '0' : Math.round(n)} ${st.tokUnit}`);
        } else {
          setTextIfChanged(tokLabel, `-- ${st.tokUnit}`);
        }
      }
    }

    if (data.activeTools && typeof data.activeTools === 'object') {
      if (typeof data.activeTools.ttftGroup === 'string') {
        setGroupActiveTool(st, getCachedEl(st, root, 'ag-v2-mtb-group-ttft'), data.activeTools.ttftGroup);
      }
      if (typeof data.activeTools.statsGroup === 'string') {
        setGroupActiveTool(st, getCachedEl(st, root, 'ag-v2-mtb-group-stats'), data.activeTools.statsGroup);
      }
    }
    if (st.layoutMode === 'flat') {
      syncGroupAccessibility(st, getCachedEl(st, root, 'ag-v2-mtb-group-ttft'));
    }

    if (data.cli && typeof data.cli === 'object') {
      const cliBtn = getCachedEl(st, root, 'ag-v2-mtb-slot-cli');
      if (cliBtn) {
        setAttrIfChanged(cliBtn, 'data-selected', data.cli.active ? 'true' : 'false');
        if (typeof data.cli.colorMode === 'string' && VALID_CLI_COLOR_MODES.includes(data.cli.colorMode)) {
          setAttrIfChanged(cliBtn, 'data-cli-color-mode', data.cli.colorMode);
        }
        if (typeof data.cli.customColor === 'string' && data.cli.customColor.trim()) {
          setStylePropIfChanged(cliBtn, '--ag-mtb-cli-custom-color', data.cli.customColor.trim());
        } else if (data.cli.customColor === '') {
          removeStylePropIfPresent(cliBtn, '--ag-mtb-cli-custom-color');
        }
        if (typeof data.cli.tooltip === 'string') {
          setAttrIfChanged(cliBtn, 'title', data.cli.tooltip);
          setAttrIfChanged(cliBtn, 'aria-label', data.cli.tooltip);
        }
      }
    }
    return { applied: true, shortCircuited: false };
  }

  function createMorphIndicatorToolbarController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    let lang = resolveLang(deps.lang);
    let activeScopeKey = String(deps.initialScopeKey || '');
    let persistedActiveTools = {
      ttftGroup: deps.initialActiveTools?.ttftGroup || 'ttft',
      statsGroup: deps.initialActiveTools?.statsGroup || 'stats-bars'
    };
    let statusPinMode = (() => {
      if (VALID_STATUS_PIN_MODES.includes(deps.initialStatusPinMode)) return deps.initialStatusPinMode;
      try {
        const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STATUS_PIN_STORAGE_KEY) : null;
        if (VALID_STATUS_PIN_MODES.includes(saved)) return saved;
      } catch { }
      return 'auto';
    })();
    let activeQuotaWindow = deps.initialQuotaWindow === '7d' || deps.initialQuotaWindow === 'weekly' ? '7d' : '5h';
    let lastQuotaRefreshAtMs = 0;
    let quotaPulseTimer = null;
    const quotaThrottleMs = Number.isFinite(Number(deps.quotaRefreshThrottleMs))
      ? Math.max(0, Number(deps.quotaRefreshThrottleMs))
      : QUOTA_REFRESH_THROTTLE_MS;
    let rootEl = null;
    let uiHandle = null;
    let currentWidthTier = 'full';
    let currentRetracted = false;
    let lastAppliedCopyLang = '';
    let lastSnapshotSig = '';
    let lastSnapshotResult = null;
    let pendingHiddenSnapshot = null;
    let pendingRenderOnVisible = false;
    let renderCount = 0;
    let shortCircuitCount = 0;
    let hiddenDeferCount = 0;
    let removeDocVisListener = null;
    let disposed = false;

    function invalidateControllerSignature() {
      lastSnapshotSig = '';
      if (rootEl) bumpMorphInteractionEpoch(getOrCreateMorphState(rootEl));
    }

    function isControllerDocHidden() {
      return isMorphPageHidden(doc, win);
    }

    function flushPendingHiddenSnapshot() {
      if (disposed || !rootEl || isControllerDocHidden()) return null;
      if (!pendingRenderOnVisible && !pendingHiddenSnapshot) return null;
      const deferred = pendingHiddenSnapshot;
      pendingHiddenSnapshot = null;
      pendingRenderOnVisible = false;
      const st = getOrCreateMorphState(rootEl);
      st.pendingRenderOnVisible = false;
      return deferred ? render(deferred) : null;
    }

    function syncStatusPinDom() {
      if (!rootEl) return;
      const st = getOrCreateMorphState(rootEl);
      const grp = getCachedEl(st, rootEl, 'ag-v2-mtb-group-ttft');
      if (grp) setAttrIfChanged(grp, 'data-status-pin-mode', statusPinMode);
      const bTtft = getCachedEl(st, rootEl, 'ag-v2-mtb-tool-ttft');
      const bSpeed = getCachedEl(st, rootEl, 'ag-v2-mtb-tool-tok-speed');
      if (bTtft) setAttrIfChanged(bTtft, 'data-pinned', statusPinMode === 'ttft' ? 'true' : 'false');
      if (bSpeed) setAttrIfChanged(bSpeed, 'data-pinned', statusPinMode === 'tok-speed' ? 'true' : 'false');
    }

    function setStatusPinMode(nextMode, opts = {}) {
      const clean = VALID_STATUS_PIN_MODES.includes(nextMode) ? nextMode : 'auto';
      statusPinMode = clean;
      invalidateControllerSignature();
      if (clean === 'ttft' || clean === 'tok-speed') {
        persistedActiveTools.ttftGroup = clean;
        if (rootEl) {
          const st = getOrCreateMorphState(rootEl);
          setGroupActiveTool(st, getCachedEl(st, rootEl, 'ag-v2-mtb-group-ttft'), clean);
        }
      }
      if (opts.persist !== false) {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(STATUS_PIN_STORAGE_KEY, clean);
        } catch { }
      }
      syncStatusPinDom();
      if (opts.emit !== false && typeof deps.onStatusPinChange === 'function') {
        deps.onStatusPinChange(clean);
      }
      return clean;
    }

    function isControllerReducedMotion() {
      try {
        if (win && typeof win.matchMedia === 'function') {
          return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
        }
        if (typeof matchMedia === 'function') {
          return Boolean(matchMedia('(prefers-reduced-motion: reduce)')?.matches);
        }
      } catch { }
      return false;
    }

    function isControllerLiteMode() {
      const domFlag = readDomLiteModeFlag(doc);
      if (domFlag !== null) return domFlag;
      return Boolean(rootEl && getOrCreateMorphState(rootEl).liteMode);
    }

    function triggerQuotaRefreshPulse(pending = null) {
      if (!rootEl) return;
      const slot = byId(rootEl, 'ag-v2-mtb-slot-ring-primary');
      if (!slot) return;
      if (isControllerDocHidden() || isControllerReducedMotion() || isControllerLiteMode()) {
        slot.setAttribute('data-refreshing', 'false');
        return;
      }
      if (quotaPulseTimer) {
        try { clearTimeout(quotaPulseTimer); } catch { }
        quotaPulseTimer = null;
      }
      const minPulseMs = 540;
      slot.__agPulseUntilMs = Date.now() + minPulseMs;
      slot.removeAttribute?.('data-refresh-error');
      const useGlobalSpin = typeof globalThis !== 'undefined' && typeof globalThis.__agSpinRefreshIcon === 'function';
      if (useGlobalSpin && slot.querySelector?.('svg')?.animate) {
        slot.setAttribute('data-refreshing', 'true');
        void globalThis.__agSpinRefreshIcon(slot, pending, { firstTurnMs: minPulseMs }).finally(() => {
          slot.__agPulseUntilMs = 0;
          if (!disposed && rootEl) {
            byId(rootEl, 'ag-v2-mtb-slot-ring-primary')?.setAttribute('data-refreshing', 'false');
          }
        });
        return;
      }
      slot.setAttribute('data-refreshing', 'true');
      quotaPulseTimer = setTimeout(() => {
        quotaPulseTimer = null;
        slot.__agPulseUntilMs = 0;
        if (!disposed && rootEl) {
          const curSlot = byId(rootEl, 'ag-v2-mtb-slot-ring-primary');
          curSlot?.setAttribute('data-refreshing', 'false');
          if (curSlot && typeof globalThis !== 'undefined' && typeof globalThis.__agFlashRefreshSuccessCheck === 'function') {
            void globalThis.__agFlashRefreshSuccessCheck(curSlot);
          }
        }
      }, minPulseMs);
    }

    function ensureStyle(styleRoot) {
      if (!doc) return;
      const target = styleRoot && styleRoot.nodeType === 11 ? styleRoot : doc.head;
      if (!target) return;
      if (target.querySelector?.(`#${MTB_STYLE_ID}`) || doc.getElementById?.(MTB_STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = MTB_STYLE_ID;
      st.textContent = MTB_PROD_CSS;
      target.appendChild(st);
    }

    function dispatchNormalizedAction(rawAction, meta = {}) {
      const normalized = rawAction === 'account-switch' ? 'account'
        : (rawAction === 'ring-primary' ? 'quota'
          : (rawAction === 'ring-secondary' ? 'context' : rawAction));
      const payload = { ...meta, scopeKey: activeScopeKey, rawAction, normalizedAction: normalized };
      if (typeof deps.onSlotAction === 'function') {
        deps.onSlotAction(rawAction, payload);
      }
      if (typeof deps.onAction === 'function') {
        deps.onAction(normalized, payload);
      }
    }

    function mount(container, styleRoot = null) {
      if (disposed || !doc || !container) return null;
      unmount();
      ensureStyle(styleRoot || (container.getRootNode ? container.getRootNode() : null));
      const copy = getMtbCopy(lang);
      rootEl = buildMorphToolbarDom(doc, copy);
      container.appendChild(rootEl);

      uiHandle = initMorphToolbarUI(rootEl, {
        window: win,
        onSlotClick: (slotId, meta) => {
          if (slotId === 'ring-primary' || slotId === 'quota') {
            if (meta?.altKey) {
              if (typeof deps.onQuotaPanelToggle === 'function') {
                deps.onQuotaPanelToggle({ source: 'alt-click', scopeKey: activeScopeKey, event: meta.event });
              } else {
                dispatchNormalizedAction('quota', { ...meta, openQuotaPanel: true });
              }
              return;
            }
            activeQuotaWindow = activeQuotaWindow === '5h' ? '7d' : '5h';
            invalidateControllerSignature();
            const nowMs = Date.now();
            const shouldRefresh = (nowMs - lastQuotaRefreshAtMs) >= quotaThrottleMs;
            if (shouldRefresh) {
              lastQuotaRefreshAtMs = nowMs;
              triggerQuotaRefreshPulse();
            }
            const quotaSlotEl = byId(rootEl, 'ag-v2-mtb-slot-ring-primary');
            if (quotaSlotEl) quotaSlotEl.setAttribute('data-quota-window', activeQuotaWindow);
            const b5El = byId(rootEl, 'ag-v2-mtb-quota-badge-5h');
            const b7El = byId(rootEl, 'ag-v2-mtb-quota-badge-7d');
            if (b5El) b5El.setAttribute('data-active', activeQuotaWindow === '5h' ? 'true' : 'false');
            if (b7El) b7El.setAttribute('data-active', activeQuotaWindow === '7d' ? 'true' : 'false');
            if (typeof deps.onQuotaCycleWindow === 'function') {
              deps.onQuotaCycleWindow({
                source: 'left-click',
                nextWindow: activeQuotaWindow,
                shouldRefresh,
                throttled: !shouldRefresh,
                scopeKey: activeScopeKey,
                event: meta?.event
              });
              return;
            }
            dispatchNormalizedAction('quota', { ...meta, cycleQuotaWindow: true, nextWindow: activeQuotaWindow, shouldRefresh });
            return;
          }
          if (slotId === 'ring-secondary') {
            dispatchNormalizedAction('context', meta);
            return;
          }
          dispatchNormalizedAction(slotId, meta);
        },
        onQuotaContextMenu: (evt) => {
          if (typeof deps.onQuotaPanelToggle === 'function') {
            deps.onQuotaPanelToggle({ source: 'contextmenu', scopeKey: activeScopeKey, event: evt });
          } else {
            dispatchNormalizedAction('quota', { source: 'contextmenu', openQuotaPanel: true, event: evt });
          }
        },
        onSubToolSelect: (groupId, toolId, meta) => {
          if (groupId === 'ttft-group') {
            persistedActiveTools.ttftGroup = toolId;
            if (toolId === 'ttft' || toolId === 'tok-speed') {
              const nextPin = statusPinMode === toolId ? 'auto' : toolId;
              setStatusPinMode(nextPin, { persist: true, emit: true });
            }
          }
          if (groupId === 'stats-group') persistedActiveTools.statsGroup = toolId;
          if (typeof deps.onSubToolSelect === 'function') {
            deps.onSubToolSelect(groupId, toolId, { ...meta, statusPinMode, scopeKey: activeScopeKey });
          }
          dispatchNormalizedAction(toolId, { ...meta, groupId, statusPinMode });
        },
        onRetractHandleClick: (evt) => {
          invalidateControllerSignature();
          if (typeof deps.onRetractHandleClick === 'function') deps.onRetractHandleClick({ retracted: currentRetracted, event: evt });
          else { currentRetracted = !currentRetracted; if (rootEl) renderMorphToolbarUI(rootEl, { retracted: currentRetracted }); }
        },
        onGroupToggle: (groupId, isOpen) => {
          invalidateControllerSignature();
          if (groupId === 'stats-group' && typeof deps.onStatsGroupToggle === 'function') deps.onStatsGroupToggle(isOpen);
          if (typeof deps.onGroupToggle === 'function') deps.onGroupToggle(groupId, isOpen);
        }
      });

      const morphSt = getOrCreateMorphState(rootEl);
      morphSt.onVisibilityWake = flushPendingHiddenSnapshot;
      const onDocVisibilityWake = () => {
        if (!isControllerDocHidden()) {
          flushPendingHiddenSnapshot();
        }
      };
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onDocVisibilityWake);
      }
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('focus', onDocVisibilityWake);
        win.addEventListener('resize', onDocVisibilityWake);
      }
      removeDocVisListener = () => {
        if (doc && typeof doc.removeEventListener === 'function') {
          try { doc.removeEventListener('visibilitychange', onDocVisibilityWake); } catch { }
        }
        if (win && typeof win.removeEventListener === 'function') {
          try { win.removeEventListener('focus', onDocVisibilityWake); } catch { }
          try { win.removeEventListener('resize', onDocVisibilityWake); } catch { }
        }
      };

      if (statusPinMode === 'ttft' || statusPinMode === 'tok-speed') {
        persistedActiveTools.ttftGroup = statusPinMode;
      }
      renderMorphToolbarUI(rootEl, {
        __allowWhileHidden: true,
        layoutMode: 'submenu',
        labelSize: deps.labelSize || 'sm',
        speedMultiplier: 1,
        primaryRing: { activeWindow: activeQuotaWindow },
        activeTools: { ...persistedActiveTools }
      });
      syncStatusPinDom();

      return rootEl;
    }

    function setActiveScope(nextScopeKey) {
      const clean = String(nextScopeKey || '');
      uiHandle?.hideQuotaPreview?.();
      if (clean !== activeScopeKey) {
        activeScopeKey = clean;
        pendingHiddenSnapshot = null;
        pendingRenderOnVisible = false;
        invalidateControllerSignature();
        uiHandle?.closeAll?.();
        if (rootEl) {
          const st = getOrCreateMorphState(rootEl);
          st.lastTtftSec = -1;
          st.ttftTurns = 0;
          st.pendingHiddenData = null;
          st.pendingRenderOnVisible = false;
        }
      }
    }

    function render(snapshot = {}) {
      if (disposed || !rootEl) return { applied: false, reason: 'unmounted' };
      const incomingScope = snapshot.scopeKey != null ? String(snapshot.scopeKey) : activeScopeKey;
      if (activeScopeKey && incomingScope && incomingScope !== activeScopeKey) {
        return { applied: false, reason: 'stale-scope', activeScopeKey, incomingScope };
      }
      const visible = snapshot.auxViewerVisible !== false;
      if (!visible) {
        if (rootEl.hidden !== true) rootEl.hidden = true;
        pendingHiddenSnapshot = null;
        pendingRenderOnVisible = false;
        invalidateControllerSignature();
        uiHandle?.closeAll?.();
        return { applied: true, visible: false };
      }

      if (isControllerDocHidden()) {
        const stHidden = getOrCreateMorphState(rootEl);
        stHidden.isPageHidden = true;
        stHidden.pendingRenderOnVisible = true;
        stHidden.hideQuotaPreview?.();
        setAttrIfChanged(rootEl, 'data-page-hidden', 'true');
        pendingRenderOnVisible = true;
        pendingHiddenSnapshot = pendingHiddenSnapshot ? { ...pendingHiddenSnapshot, ...snapshot } : { ...snapshot };
        hiddenDeferCount += 1;
        return {
          ...(lastSnapshotResult || {
            visible: true,
            scopeKey: activeScopeKey,
            layoutMode: stHidden.layoutMode || 'submenu',
            openGroupId: stHidden.openGroupId || null,
            activeTools: {
              ttftGroup: stHidden.activeTools['ttft-group'],
              statsGroup: stHidden.activeTools['stats-group']
            },
            needleAngle: stHidden.needleAngle ?? NEEDLE_MIN_DEG,
            ttftText: '--',
            quotaText: '',
            contextText: '--%',
            cacheText: '',
            speedText: ''
          }),
          applied: false,
          deferred: true,
          reason: 'hidden'
        };
      }

      if (pendingHiddenSnapshot) {
        snapshot = { ...pendingHiddenSnapshot, ...snapshot };
        pendingHiddenSnapshot = null;
      }
      pendingRenderOnVisible = false;

      const morphSt = getOrCreateMorphState(rootEl);
      morphSt.pendingRenderOnVisible = false;
      if (morphSt.isPageHidden) {
        morphSt.isPageHidden = false;
        setAttrIfChanged(rootEl, 'data-page-hidden', 'false');
      }

      const nextLang = snapshot.lang ? resolveLang(snapshot.lang) : lang;
      let nextQuotaWin = activeQuotaWindow;
      if (snapshot.quotaWindowMode === '5h') nextQuotaWin = '5h';
      else if (snapshot.quotaWindowMode === 'weekly' || snapshot.quotaWindowMode === '7d') nextQuotaWin = '7d';
      const resolvedWindowAttr = snapshot.quotaWindowMode === 'both' ? 'both' : nextQuotaWin;
      const q5 = snapshot.quota5h || null;
      const q7 = snapshot.quota7d || null;
      const phase = String(snapshot.phase || 'idle');
      const isWaiting = phase === 'waiting';
      const compact = Number.isFinite(Number(snapshot.containerWidth)) && Number(snapshot.containerWidth) > 0
        ? Number(snapshot.containerWidth) < 330
        : undefined;
      const widthTier = typeof snapshot.widthTier === 'string'
        ? snapshot.widthTier
        : (snapshot.mainSessionWidthPx != null ? resolveCapsuleWidthTier(snapshot.mainSessionWidthPx) : currentWidthTier);
      const nextRetracted = typeof snapshot.retracted === 'boolean' ? snapshot.retracted : currentRetracted;
      const showRetractHandle = typeof snapshot.showRetractHandle === 'boolean' ? snapshot.showRetractHandle : nextRetracted;
      const nextLayoutMode = snapshot.layoutMode === 'flat' ? 'flat' : 'submenu';

      const q5Key = q5 ? `${q5.status || ''}:${q5.remainingFraction != null && Number.isFinite(Number(q5.remainingFraction)) ? Number(q5.remainingFraction).toFixed(4) : ''}` : '';
      const q7Key = q7 ? `${q7.status || ''}:${q7.remainingFraction != null && Number.isFinite(Number(q7.remainingFraction)) ? Number(q7.remainingFraction).toFixed(4) : ''}` : '';
      const ctxKey = `${snapshot.contextUsed ?? ''}/${snapshot.contextBudget ?? ''}`;
      const cacheKey = snapshot.cacheHitPct != null && Number.isFinite(Number(snapshot.cacheHitPct)) ? Number(snapshot.cacheHitPct).toFixed(2) : '';
      const ttftKey = phase === 'queued'
        ? 'q'
        : `${isWaiting ? 1 : 0}:${snapshot.ttftElapsedSec != null && Number.isFinite(Number(snapshot.ttftElapsedSec)) ? Math.floor(Number(snapshot.ttftElapsedSec)) : ''}`;
      const tpsKey = snapshot.speedUnavailableReason === 'remote'
        ? 'remote'
        : `${snapshot.tps != null && Number.isFinite(Number(snapshot.tps)) ? Number(snapshot.tps).toFixed(2) : ''}:${snapshot.maxTps || 145}`;
      const reqToolsKey = snapshot.activeTools
        ? `${snapshot.activeTools.ttftGroup || ''}:${snapshot.activeTools.statsGroup || ''}`
        : '';

      const snapshotSig = [
        morphSt.interactionEpoch || 0,
        activeScopeKey,
        nextLang,
        nextLayoutMode,
        snapshot.labelSize || '',
        snapshot.metricFontSizePx ?? '',
        typeof snapshot.speedMultiplier === 'number' ? snapshot.speedMultiplier : 1,
        typeof snapshot.reducedMotion === 'boolean' ? (snapshot.reducedMotion ? 1 : 0) : '',
        compact === undefined ? '' : (compact ? 1 : 0),
        widthTier,
        nextRetracted ? 1 : 0,
        showRetractHandle ? 1 : 0,
        resolvedWindowAttr,
        snapshot.poolTitle || '',
        q5Key,
        q7Key,
        ctxKey,
        cacheKey,
        phase,
        ttftKey,
        tpsKey,
        statusPinMode,
        persistedActiveTools.ttftGroup,
        persistedActiveTools.statsGroup,
        reqToolsKey,
        snapshot.cliActive ? 1 : 0,
        snapshot.cliColorMode || '',
        snapshot.cliCustomColor ?? ''
      ].join('|');

      if (snapshotSig === lastSnapshotSig && lastSnapshotResult && rootEl.hidden === false) {
        shortCircuitCount += 1;
        return { ...lastSnapshotResult, shortCircuited: true };
      }

      lang = nextLang;
      activeQuotaWindow = nextQuotaWin;
      const copy = getMtbCopy(lang);
      if (rootEl.hidden !== false) rootEl.hidden = false;
      const q5Txt = q5?.status === 'no_permission' ? copy.noPermShort
        : (q5?.status === 'stale' ? copy.staleShort
          : (q5?.remainingFraction != null ? formatQuotaPct(q5.remainingFraction) : copy.unknownShort));
      const q7Txt = q7?.status === 'no_permission' ? copy.noPermShort
        : (q7?.status === 'stale' ? copy.staleShort
          : (q7?.remainingFraction != null ? formatQuotaPct(q7.remainingFraction) : copy.unknownShort));
      const rawPrimaryFrac = activeQuotaWindow === '7d'
        ? (q7?.remainingFraction != null ? Number(q7.remainingFraction) : (q5?.remainingFraction != null ? Number(q5.remainingFraction) : null))
        : (q5?.remainingFraction != null ? Number(q5.remainingFraction) : (q7?.remainingFraction != null ? Number(q7.remainingFraction) : null));
      const isRefreshingPrimary = Boolean(
        snapshot.refreshing
        || (byId(rootEl, 'ag-v2-mtb-slot-ring-primary')?.getAttribute?.('data-refreshing') === 'true')
      );
      const primaryFrac = (rawPrimaryFrac != null && Number.isFinite(rawPrimaryFrac))
        ? rawPrimaryFrac
        : (isRefreshingPrimary && Number.isFinite(morphSt.lastValidPrimaryFrac) ? morphSt.lastValidPrimaryFrac : null);
      if (rawPrimaryFrac != null && Number.isFinite(rawPrimaryFrac)) {
        morphSt.lastValidPrimaryFrac = rawPrimaryFrac;
      }
      const primaryPct = primaryFrac != null && Number.isFinite(primaryFrac) ? clamp(primaryFrac * 100, 0, 100) : 0;
      const primaryStatus = q5?.status === 'no_permission' || q7?.status === 'no_permission'
        ? 'accent'
        : (primaryFrac != null && primaryFrac <= 0.15 ? 'danger' : (primaryFrac != null && primaryFrac <= 0.65 ? 'warn' : 'normal'));
      const quotaSummaryText = `5H ${q5Txt} · 7D ${q7Txt}`;
      const quotaTooltip = `${snapshot.poolTitle || copy.quotaRingAria} · ${quotaSummaryText} · ${copy.quotaRingHint}`;

      const used = snapshot.contextUsed;
      const budget = snapshot.contextBudget;
      const hasCtx = used != null && Number.isFinite(Number(used)) && Number(used) >= 0 && budget != null && Number(budget) > 0;
      const ctxPct = hasCtx ? clamp((Number(used) / Number(budget)) * 100, 0, 100) : null;
      const ctxStatus = ctxPct != null && ctxPct >= 85 ? 'danger' : (ctxPct != null && ctxPct >= 65 ? 'warn' : 'normal');
      const ctxSummaryText = ctxPct != null ? `${Math.round(ctxPct)}%` : '--%';
      const ctxTooltip = hasCtx ? `${copy.contextRingAria} · ${formatCompactTok(used)} / ${formatCompactTok(budget)} · ${ctxSummaryText}` : `${copy.contextRingAria} · ${copy.unknownShort}`;

      const hasCache = snapshot.cacheHitPct != null && Number.isFinite(Number(snapshot.cacheHitPct)) && Number(snapshot.cacheHitPct) >= 0;
      const cacheSummaryText = hasCache
        ? `${copy.cacheLabel} ${Number(snapshot.cacheHitPct) === 0 ? '0%' : `${Number(snapshot.cacheHitPct).toFixed(1).replace(/\.0$/, '')}%`}`
        : `${copy.cacheLabel} --`;

      const ttftData = phase === 'queued'
        ? { running: false, displayText: copy.queuedShort }
        : { running: isWaiting, elapsedSeconds: snapshot.ttftElapsedSec };

      const tokSpeedData = snapshot.speedUnavailableReason === 'remote'
        ? { value: null, max: snapshot.maxTps || 145, displayText: copy.remoteShort, phase }
        : { value: snapshot.tps, max: snapshot.maxTps || 145, unit: 'tok/s', phase };

      currentWidthTier = widthTier;
      currentRetracted = nextRetracted;
      const retractHandleLabel = currentRetracted ? copy.retractHandleExpandAria : copy.retractHandleCollapseAria;
      if (lastAppliedCopyLang !== lang) {
        lastAppliedCopyLang = lang;
        const syncAriaOnly = (id, text) => {
          const el = getCachedEl(morphSt, rootEl, id);
          if (!el) return;
          setAttrIfChanged(el, 'aria-label', text);
        };
        const syncStaticBtnCopy = (id, text) => {
          const btn = getCachedEl(morphSt, rootEl, id);
          if (!btn) return;
          setAttrIfChanged(btn, 'aria-label', text);
          setAttrIfChanged(btn, 'title', text);
        };
        syncAriaOnly('ag-v2-mtb-shell', copy.toolbarAria);
        syncAriaOnly('ag-v2-mtb-close-ttft', copy.closeSubmenuAria);
        syncAriaOnly('ag-v2-mtb-close-stats', copy.closeStatsSubmenuAria);
        syncAriaOnly('ag-v2-mtb-tool-ttft', copy.ttftAria);
        syncAriaOnly('ag-v2-mtb-tool-tok-speed', copy.speedAria);
        syncStaticBtnCopy('ag-v2-mtb-tool-stats-bars', copy.statsBarsAria);
        syncStaticBtnCopy('ag-v2-mtb-tool-stats-trend', copy.statsTrendAria);
        syncStaticBtnCopy('ag-v2-mtb-tool-stats-donut', copy.statsDonutAria);
        syncStaticBtnCopy('ag-v2-mtb-tool-account-switch', copy.accountAria);
        syncStaticBtnCopy('ag-v2-mtb-slot-merged', copy.mergedToolsAria);
      }

      let resolvedActiveTools = snapshot.activeTools ? { ...snapshot.activeTools } : undefined;

      if (statusPinMode === 'auto' && resolvedActiveTools?.ttftGroup && (phase === 'waiting' || phase === 'queued' || phase === 'streaming')) {
        delete resolvedActiveTools.ttftGroup;
      }
      if (!resolvedActiveTools?.ttftGroup) {
        if (statusPinMode === 'ttft' || statusPinMode === 'tok-speed') {
          resolvedActiveTools = { ...(resolvedActiveTools || {}), ttftGroup: statusPinMode };
        } else if (statusPinMode === 'auto') {
          if (phase === 'waiting' || phase === 'queued') {
            persistedActiveTools.ttftGroup = 'ttft';
            resolvedActiveTools = { ...(resolvedActiveTools || {}), ttftGroup: 'ttft' };
          } else if (phase === 'streaming' || (snapshot.tps != null && Number.isFinite(Number(snapshot.tps)) && Number(snapshot.tps) > 0 && phase !== 'waiting' && phase !== 'queued')) {
            persistedActiveTools.ttftGroup = 'tok-speed';
            resolvedActiveTools = { ...(resolvedActiveTools || {}), ttftGroup: 'tok-speed' };
          }
        }
      }

      const livePhaseSlot = (phase === 'waiting' || phase === 'queued') ? 'ttft' : (phase === 'streaming' ? 'tok-speed' : null);
      const statusSlot = livePhaseSlot || (statusPinMode === 'ttft' ? 'ttft' : 'tok-speed');
      if (rootEl.getAttribute('data-status-slot') !== statusSlot) rootEl.setAttribute('data-status-slot', statusSlot);

      renderMorphToolbarUI(rootEl, {
        layoutMode: snapshot.layoutMode === 'flat' ? 'flat' : 'submenu',
        statusSlot,
        labelSize: snapshot.labelSize || undefined,
        metricFontSizePx: snapshot.metricFontSizePx,
        speedMultiplier: typeof snapshot.speedMultiplier === 'number' ? snapshot.speedMultiplier : 1,
        reducedMotion: typeof snapshot.reducedMotion === 'boolean' ? snapshot.reducedMotion : undefined,
        compact,
        widthTier,
        retracted: currentRetracted,
        showRetractHandle,
        retractHandleLabel,
        primaryRing: { percent: primaryPct, status: primaryStatus, activeWindow: resolvedWindowAttr, tooltip: quotaTooltip, preview: `7D ${q7Txt}\n5H ${q5Txt}` },
        secondaryRing: { percent: ctxPct || 0, hasValue: hasCtx, pctText: ctxSummaryText, status: ctxStatus, tooltip: ctxTooltip },
        ttft: ttftData,
        tokSpeed: tokSpeedData,
        activeTools: resolvedActiveTools,
        cli: {
          active: Boolean(snapshot.cliActive),
          colorMode: snapshot.cliColorMode,
          customColor: snapshot.cliCustomColor,
          tooltip: copy.cliAria
        }
      });
      syncStatusPinDom();

      const uiState = uiHandle?.getState?.() || {};
      const ttftLabel = getCachedEl(morphSt, rootEl, 'ag-v2-mtb-ttft-label');
      const tokLabel = getCachedEl(morphSt, rootEl, 'ag-v2-mtb-tok-label');

      renderCount += 1;
      lastSnapshotResult = {
        applied: true,
        visible: true,
        scopeKey: activeScopeKey,
        layoutMode: uiState.layoutMode || 'submenu',
        openGroupId: uiState.openGroupId || null,
        activeTools: uiState.activeTools || { ...persistedActiveTools },
        needleAngle: uiState.needleAngle ?? NEEDLE_MIN_DEG,
        ttftText: ttftLabel?.textContent || '',
        quotaText: quotaSummaryText,
        contextText: ctxSummaryText,
        cacheText: cacheSummaryText,
        speedText: tokLabel?.textContent || ''
      };
      lastSnapshotSig = [
        morphSt.interactionEpoch || 0,
        activeScopeKey,
        lang,
        nextLayoutMode,
        snapshot.labelSize || '',
        snapshot.metricFontSizePx ?? '',
        typeof snapshot.speedMultiplier === 'number' ? snapshot.speedMultiplier : 1,
        typeof snapshot.reducedMotion === 'boolean' ? (snapshot.reducedMotion ? 1 : 0) : '',
        compact === undefined ? '' : (compact ? 1 : 0),
        widthTier,
        currentRetracted ? 1 : 0,
        showRetractHandle ? 1 : 0,
        resolvedWindowAttr,
        snapshot.poolTitle || '',
        q5Key,
        q7Key,
        ctxKey,
        cacheKey,
        phase,
        ttftKey,
        tpsKey,
        statusPinMode,
        persistedActiveTools.ttftGroup,
        persistedActiveTools.statsGroup,
        reqToolsKey,
        snapshot.cliActive ? 1 : 0,
        snapshot.cliColorMode || '',
        snapshot.cliCustomColor ?? ''
      ].join('|');
      return { ...lastSnapshotResult, shortCircuited: false };
    }

    function unmount() {
      lastAppliedCopyLang = '';
      lastSnapshotSig = '';
      lastSnapshotResult = null;
      pendingHiddenSnapshot = null;
      pendingRenderOnVisible = false;
      if (removeDocVisListener) {
        removeDocVisListener();
        removeDocVisListener = null;
      }
      if (quotaPulseTimer) {
        try { clearTimeout(quotaPulseTimer); } catch { }
        quotaPulseTimer = null;
      }
      if (uiHandle) {
        try { uiHandle.destroy(); } catch { }
        uiHandle = null;
      }
      if (rootEl) {
        try { rootEl.remove?.(); } catch { }
      }
      rootEl = null;
    }

    function destroy() {
      disposed = true;
      unmount();
    }

    return {
      mount,
      render,
      setActiveScope,
      setStatusPinMode,
      openGroup: (groupId) => { invalidateControllerSignature(); return uiHandle?.openGroup?.(groupId); },
      closeAll: () => { invalidateControllerSignature(); return uiHandle?.closeAll?.(); },
      getState: () => {
        const u = uiHandle?.getState?.() || {};
        return {
          layoutMode: u.layoutMode || 'submenu',
          speedMultiplier: u.speedMultiplier ?? 1,
          labelSize: u.labelSize || 'sm',
          metricFontSizePx: rootEl?.getAttribute?.('data-metric-font-size') ? Number(rootEl.getAttribute('data-metric-font-size')) : 10,
          activeScopeKey,
          activeQuotaWindow,
          statusPinMode,
          widthTier: currentWidthTier,
          retracted: currentRetracted,
          openGroupId: u.openGroupId || null,
          statsOpen: u.openGroupId === 'stats-group',
          statusOpen: u.openGroupId === 'ttft-group',
          activeTools: u.activeTools || { ...persistedActiveTools },
          ttftTurns: u.ttftTurns ?? 0,
          lastNeedleAngle: u.needleAngle ?? NEEDLE_MIN_DEG,
          renderCount,
          shortCircuitCount,
          hiddenDeferCount,
          hasPendingHiddenSnapshot: Boolean(pendingHiddenSnapshot),
          pendingRenderOnVisible: Boolean(pendingRenderOnVisible || u.pendingRenderOnVisible),
          liteMode: Boolean(u.liteMode),
          lastSignature: lastSnapshotSig
        };
      },
      unmount,
      destroy,
      dispose: destroy
    };
  }

  const exported = {
    RING_CIRCUMFERENCE,
    NEEDLE_MIN_DEG,
    NEEDLE_IDLE_DEG,
    NEEDLE_MAX_DEG,
    MTB_STYLE_ID,
    QUOTA_REFRESH_THROTTLE_MS,
    STATUS_PIN_STORAGE_KEY,
    VALID_STATUS_PIN_MODES,
    VALID_CLI_COLOR_MODES,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    LITE_MODE_ATTR,
    isMorphPageHidden,
    MTB_I18N,
    MTB_PROD_CSS,
    getMtbCopy,
    resolveCapsuleWidthTier,
    formatQuotaWindowBadge,
    formatTtftElapsedSeconds,
    tokRateToNeedleAngle,
    buildComposerPermanentFiveMetrics,
    stripComposerQuotaMoreBadge,
    formatTaskQuotaWindowCompact,
    formatTurnFooterCompactLine,
    buildMorphToolbarDom,
    initMorphToolbarUI,
    renderMorphToolbarUI,
    createMorphIndicatorToolbarController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGMorphIndicatorToolbar = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
