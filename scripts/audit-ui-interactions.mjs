/**
 * 全量可交互元素盘点与自动反馈检查脚本
 *
 * 覆盖全部页面（普通窗口 1280x860 与最大化窗口 1920x1080 双状态）：
 * - 顶栏徽章、主窗五槽位胶囊、会话标签栏（含"…"菜单）、状态胶囊、辅助栏快捷切换、主题三态开关、侧栏账号卡
 * - 对话底部状态栏与回复底部汇总微标
 * - 上下文面板（当前会话 / 速度对比 / 模型设置 / 兜底设置页）
 * - Token 面板（Token 统计含热力图 / 按模型 / API 参考金额 / 实时请求）
 * - 额度面板
 * - 会话内视角（时间线 / 上下文）
 * - 详细上下文全页（含顶部工具栏全按钮、下拉、热力图、排行、会话归档下拉）
 * - 个人用量主页（全部子页：总览 / Token 与热力图 / 缓存记录含刷新+同步价格+排序下拉 等）
 * - 设置 → Context Meter / 压缩进度 / 账号与额度（含全部开关、分段器、下拉、弹窗）
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  createAntigravityHostFixtureHtml,
  launchReworkBrowserSession,
  seedRichSessionForStage4,
  openDetailedContextFullpage,
  openProfileHomeFullpage
} from './verify-rework-v3.mjs';

const AUDIT_HELPER_SCRIPT = `(() => {
  if (window.__agAuditHookInstalled) return;
  window.__agAuditHookInstalled = true;
  const listenerMap = new WeakMap();
  const origAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    try {
      if (this && typeof type === 'string' && listener) {
        let set = listenerMap.get(this);
        if (!set) { set = new Set(); listenerMap.set(this, set); }
        set.add(type);
      }
    } catch {}
    return origAdd.call(this, type, listener, options);
  };
  window.__agGetListeners = (node) => {
    const s = listenerMap.get(node);
    return s ? Array.from(s) : [];
  };
  window.__agAuditRealFetchCount = 0;
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (url, init) {
      const u = String(url || '');
      if (!/^https?:\\/\\/(127\\.0\\.0\\.1|localhost)(:|\\/)/i.test(u) && !u.startsWith('/')) {
        window.__agAuditRealFetchCount += 1;
        return Promise.resolve({ ok: false, status: 403, text: async () => 'blocked_in_audit_fixture' });
      }
      return origFetch.call(this, url, init);
    };
  }
})();`;

function buildAuditFixtureHtml(opts = {}) {
  let html = createAntigravityHostFixtureHtml(opts);
  html = html.replace('<head>', `<head>\n<script>${AUDIT_HELPER_SCRIPT}</script>`);
  html = html.replace(
    '[data-testid="title-menu-bar"] {',
    '[data-testid="title-menu-bar"] {\n    -webkit-app-region: drag;\n    app-region: drag;'
  );
  const extraMockPatch = `
  <script>
  (() => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const api = window.contextMeterAPI || {};
    const now = Date.now();
    const mockAccountsState = {
      activeAccountEmail: 'active@example.com',
      accounts: [
        {
          email: 'active@example.com',
          maskedEmail: 'ac***@example.com',
          name: 'Active User',
          tier: 'PRO',
          isActive: true,
          hasRefreshToken: true,
          authInvalid: false,
          loginMode: 'imported',
          lastUsedAtMs: now - 60000,
          lastQuotaUpdatedAtMs: now - 30000,
          capabilities: ['Gemini 4 Neon', 'Claude 5.5'],
          quotaSnapshot: {
            schemaVersion: 1,
            syncState: 'fresh',
            fetchedAtMs: now - 30000,
            pools: [
              {
                poolKey: 'shared_gemini_main',
                title: 'Gemini',
                sourceType: 'quota_summary_and_configs',
                buckets: [
                  { bucketId: 'g5', windowKey: '5h', windowShort: '5h', remainingFraction: 0.72, fractionSource: 'fraction', resetTimeIso: new Date(now + 3 * 3600000).toISOString() },
                  { bucketId: 'g7', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.85, fractionSource: 'fraction', resetTimeIso: new Date(now + 5 * 86400000).toISOString() }
                ]
              },
              {
                poolKey: 'shared_3p_pool',
                title: 'Claude / GPT',
                sourceType: 'quota_summary_and_configs',
                buckets: [
                  { bucketId: 'c5', windowKey: '5h', windowShort: '5h', remainingFraction: 0.90, fractionSource: 'fraction', resetTimeIso: new Date(now + 4 * 3600000).toISOString() }
                ]
              }
            ]
          }
        },
        {
          email: 'backup@example.com',
          maskedEmail: 'ba***@example.com',
          name: 'Backup User',
          tier: 'PRO',
          isActive: false,
          hasRefreshToken: true,
          authInvalid: false,
          loginMode: 'oauth',
          lastUsedAtMs: now - 4 * 3600000,
          lastQuotaUpdatedAtMs: now - 4 * 3600000,
          capabilities: ['Gemini 4 Neon', 'Claude 5.5'],
          quotaSnapshot: {
            schemaVersion: 1,
            syncState: 'fresh',
            fetchedAtMs: now - 4 * 3600000,
            pools: [
              {
                poolKey: 'shared_gemini_main',
                title: 'Gemini',
                sourceType: 'quota_summary_and_configs',
                buckets: [
                  { bucketId: 'bg5', windowKey: '5h', windowShort: '5h', remainingFraction: 0.96, fractionSource: 'fraction', resetTimeIso: new Date(now - 600000).toISOString() },
                  { bucketId: 'bg7', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.91, fractionSource: 'fraction', resetTimeIso: new Date(now + 6 * 86400000).toISOString() }
                ]
              }
            ]
          }
        }
      ],
      autoSwitch: {
        enabled: false,
        poolKey: 'shared_gemini_main',
        windowKey: '5h',
        metricMode: 'remaining_pct',
        thresholdPct: 20,
        candidates: ['active@example.com', 'backup@example.com']
      },
      autoSwitchStatus: { state: 'disabled', candidateCount: 1 },
      autoSwitchReadiness: { switchableCount: 1, eligibleEmails: ['backup@example.com'], reauthEmails: [], missingWindowEmails: [] },
      quotaLedgerComparisons: [
        { accountEmail: 'active@example.com', poolTitle: 'Gemini 5H', deltaPct: 3.2, totalTokens: 194779, turns: 3 }
      ]
    };
    const origAccountsAction = api.accountsAction;
    api.accountsAction = async (payload) => {
      await wait(45);
      const act = payload?.action || '';
      if (act === 'overview') return { ok: true, ...mockAccountsState };
      if (act === 'import_current') {
        return { ok: true, message: '已导入当前账号 active@example.com', account: mockAccountsState.accounts[0], overview: mockAccountsState };
      }
      if (act === 'refresh_quota') {
        return { ok: true, unchanged: false, message: '已刷新最新额度快照', overview: mockAccountsState };
      }
      if (act === 'save_auto_switch') {
        return { ok: true, message: '已保存切号规则', overview: mockAccountsState };
      }
      if (act === 'switch') {
        return { ok: true, message: '模拟切换完成', overview: mockAccountsState };
      }
      if (typeof origAccountsAction === 'function') return origAccountsAction(payload);
      return { ok: true, overview: mockAccountsState };
    };
    api.syncPricing = async () => {
      await wait(45);
      return { ok: true, updatedCount: 3, message: '已同步 3 项价格配置' };
    };
    const origGetQuota = api.getQuota;
    api.getQuota = async (opts) => {
      await wait(45);
      if (typeof origGetQuota === 'function') {
        const res = await origGetQuota(opts);
        if (res && res.ok) return res;
      }
      return {
        ok: true,
        email: 'active@example.com',
        fetchedAtMs: Date.now(),
        snapshot: mockAccountsState.accounts[0].quotaSnapshot
      };
    };
    api.checkUpdate = async () => {
      await wait(45);
      return { ok: true, hasUpdate: false, currentVersion: '0.9.4', latestVersion: '0.9.4', message: '已是最新版本' };
    };
    api.copyDiagnostics = async () => {
      await wait(30);
      return { ok: true, message: '诊断信息已复制' };
    };
    api.exportDiagnostics = async () => {
      await wait(40);
      return { ok: true, filePath: 'mock-diag.json', message: '诊断包已导出' };
    };
    api.clearCache = async () => {
      await wait(40);
      return { ok: true, message: '缓存已清理' };
    };
    api.manualCompact = async () => {
      await wait(45);
      return { ok: true, message: '已触发压缩检查' };
    };
    window.__agAuditMockAccounts = mockAccountsState;
    window.contextMeterAPI = api;
  })();
  </script>
  `;
  html = html.replace('</body>', `${extraMockPatch}\n</body>`);
  return html;
}

const SCAN_INTERACTIVE_FN = `function scanInteractiveElements(pageName, rootContainer) {
  const INTERACTIVE_SEL = [
    'button', 'a', 'input', 'select', 'textarea', 'summary',
    '[role="button"]', '[role="tab"]', '[role="menuitem"]', '[role="switch"]',
    '[role="option"]', '[role="combobox"]', '[role="checkbox"]', '[role="radio"]',
    '[tabindex]:not([tabindex="-1"])', '[draggable="true"]',
    '[data-resize]', '[data-resize-handle]', '.resize-handle', '.resizer'
  ].join(',');

  const results = [];
  const seen = new Set();

  function collectRootCssRules(rootNode) {
    const sheets = [];
    try {
      if (rootNode.styleSheets) sheets.push(...Array.from(rootNode.styleSheets));
      if (rootNode.adoptedStyleSheets) sheets.push(...Array.from(rootNode.adoptedStyleSheets));
    } catch {}
    const activeSelectors = [];
    const focusSelectors = [];
    const hoverSelectors = [];
    const walkRules = (rules) => {
      if (!rules) return;
      for (const r of Array.from(rules)) {
        if (r.type === 1 && r.selectorText) {
          const sel = r.selectorText;
          if (sel.includes(':active')) activeSelectors.push(sel);
          if (sel.includes(':focus-visible') || sel.includes(':focus')) focusSelectors.push(sel);
          if (sel.includes(':hover')) hoverSelectors.push(sel);
        } else if (r.cssRules) {
          walkRules(r.cssRules);
        }
      }
    };
    for (const s of sheets) {
      try { walkRules(s.cssRules); } catch {}
    }
    return { activeSelectors, focusSelectors, hoverSelectors };
  }

  function selectorMatchesBase(el, pseudoSelector, pseudo) {
    const parts = pseudoSelector.split(',');
    for (const rawPart of parts) {
      if (!rawPart.includes(pseudo)) continue;
      let stripped = rawPart
        .replace(/:active\\b/g, '')
        .replace(/:hover\\b/g, '')
        .replace(/:focus-visible\\b/g, '')
        .replace(/:focus-within\\b/g, '')
        .replace(/:focus\\b/g, '')
        .replace(/::[a-zA-Z0-9_-]+/g, '')
        .trim();
      if (!stripped || stripped === ':host') continue;
      stripped = stripped.replace(/:host\\([^)]*\\)\\s*/g, '').replace(/:host\\s*/g, '').trim();
      if (!stripped) continue;
      try {
        if (el.matches(stripped)) return true;
      } catch {}
    }
    return false;
  }

  function buildSelector(el, rootPrefix) {
    const tag = el.tagName.toLowerCase();
    if (el.id) return rootPrefix + '#' + el.id;
    const attrs = ['data-ag-ac-action', 'data-ag-ns-action', 'data-ag-ns-switch', 'data-ag-ac-switch', 'data-ag-ns-select', 'data-rt-action', 'data-ac-op', 'data-om-tab', 'data-om-more-action', 'data-ctx-tab', 'data-om-ph-subtab', 'data-val', 'data-testid'];
    for (const a of attrs) {
      const v = el.getAttribute(a);
      if (v) return rootPrefix + tag + '[' + a + '="' + v + '"]';
    }
    const cls = typeof el.className === 'string'
      ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.')
      : '';
    return rootPrefix + tag + (cls ? '.' + cls : '');
  }

  function isVisible(el) {
    if (!el || el.hidden) return false;
    const cs = getComputedStyle(el);
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width < 2 || rect.height < 2) return false;
    return true;
  }

  function hasEventOrBehavior(el, rootNode) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'summary') {
      return { bound: true, via: 'native_' + tag };
    }
    if (tag === 'a' && el.getAttribute('href')) {
      return { bound: true, via: 'native_href' };
    }
    if (el.onclick || el.onmousedown || el.onpointerdown || el.onchange || el.oninput) {
      return { bound: true, via: 'inline_handler' };
    }
    const own = window.__agGetListeners(el);
    if (own.some(t => ['click', 'pointerdown', 'mousedown', 'change', 'input', 'keydown', 'dragstart'].includes(t))) {
      return { bound: true, via: 'own:' + own.join(',') };
    }
    if (tag === 'label' && (el.htmlFor || el.querySelector('input,select,textarea,button'))) {
      return { bound: true, via: 'label_for_control' };
    }
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const anc = window.__agGetListeners(cur);
      if (anc.some(t => ['click', 'pointerdown', 'mousedown', 'change', 'input', 'dragstart'].includes(t))) {
        return { bound: true, via: 'delegated:' + (cur.id || cur.className || cur.tagName) };
      }
      cur = cur.parentElement;
    }
    if (rootNode && rootNode !== document) {
      const rl = window.__agGetListeners(rootNode);
      if (rl.some(t => ['click', 'pointerdown', 'mousedown', 'change'].includes(t))) {
        return { bound: true, via: 'shadowRoot_delegated' };
      }
    }
    return { bound: false, via: 'none' };
  }

  function classifyActionKind(el, hasEv) {
    if (!hasEv.bound) return '无事件';
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || '';
    const txt = (el.textContent || el.getAttribute('aria-label') || el.title || '').trim();
    const selHint = (el.id + ' ' + (el.className || '') + ' ' + (el.getAttribute('data-ag-ac-action') || '') + ' ' + (el.getAttribute('data-ag-ns-action') || '') + ' ' + (el.getAttribute('data-rt-action') || '') + ' ' + (el.getAttribute('data-ac-op') || '')).toLowerCase();
    if (tag === 'input' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) return '输入';
    if (tag === 'textarea') return '输入';
    if (el.getAttribute('draggable') === 'true' || /resize|resizer|drag|splitter/.test(selHint)) return '拖拽调整';
    if (el.getAttribute('aria-haspopup') || tag === 'select' || role === 'combobox' || /dropdown|select-trigger|dd-trigger|more-btn/.test(selHint)) return '打开菜单';
    if (role === 'switch' || el.type === 'checkbox' || el.type === 'radio' || role === 'tab' || tag === 'summary' || /toggle|switch|tab|seg-btn/.test(selHint)) return '切换状态';
    if (/刷新|同步|获取真实|检查更新|更新|导入|添加账号|切换|保存|清理|导出|压缩|验证|refresh|sync|fetch|import|switch|save|clear|export|compact|update|verify/.test(txt + ' ' + selHint)) return '异步请求';
    if (/返回|打开|主页|设置|详情|支持|open|goto|back|profile|settings|support/.test(txt + ' ' + selHint)) return '跳转';
    return '立即生效';
  }

  function walkNodeList(rootNode, containerNode, rootPrefix) {
    const cssInfo = collectRootCssRules(rootNode);
    const allEls = Array.from(containerNode.querySelectorAll('*'));
    if (containerNode !== rootNode && containerNode.nodeType === 1) allEls.unshift(containerNode);
    for (const el of allEls) {
      if (el.shadowRoot) {
        const hostId = el.id ? ('#' + el.id) : (el.getAttribute('data-testid') || el.tagName.toLowerCase());
        walkNodeList(el.shadowRoot, el.shadowRoot, rootPrefix + hostId + ' >> ');
      }
      if (!isVisible(el)) continue;
      // 跳过纯只读容器（如 section/main/article 或图表聚焦容器带 tabindex="0" 但非交互按钮）
      const tag = el.tagName.toLowerCase();
      if ((tag === 'section' || tag === 'main' || tag === 'article') && el.getAttribute('tabindex') === '0' && !el.getAttribute('role')?.match(/button|tab|menuitem|switch|option/)) {
        continue;
      }
      if (tag === 'div' && el.getAttribute('tabindex') === '0' && ['ctx-trend-card'].includes(el.id) || (tag === 'div' && (el.classList?.contains('om-trace-swimlane-wrap') || el.classList?.contains('om-ctx-timeline-chart') || el.classList?.contains('dial-wrapper')))) {
        continue;
      }
      const cs = getComputedStyle(el);
      const cursor = String(cs.cursor || '');
      // 跳过纯只读图表悬停提示锚点（带 data-ag-chart-hover 且无 pointer 光标、非按钮/链接）
      if (el.hasAttribute('data-ag-chart-hover') && cursor !== 'pointer' && !['button', 'a'].includes(tag) && !['button', 'tab', 'menuitem', 'switch', 'option'].includes(el.getAttribute('role') || '')) {
        continue;
      }
      const matchesCore = el.matches(INTERACTIVE_SEL);
      const isPointerLike = cursor === 'pointer' || cursor.includes('resize') || cursor === 'grab';
      if (!matchesCore && !isPointerLike) continue;
      const ownL = window.__agGetListeners(el);
      // 跳过纯展示子元素（继承父级可交互容器的 cursor: pointer / grab / resize 但自身非原生控件且无独立事件）
      if (!matchesCore && ownL.length === 0 && el.parentElement && el.parentElement.closest('button, a, summary, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="option"], label, #panel-quota > .panel-header-bar, .ag-quota-win-resizer, .ag-ns-row.is-switch-row, .ag-ns-shortcut-row.is-switch-row, .ctx-ext-header, .ag-dropdown-trigger, .ag-ns-dd-trigger, .plan-summary-price-badge, .ctx-trend-quick-row, .ag-ns-color-item, tr.rt-row, tr.r, .wb-t, .sgd.fsp-seg, #heat-legend-scale, .fsp-k > div, .fsp-tbl tbody tr[data-fsp-f], .fsp-tbl th, .fsp-catpill, .fsp-ppill, .fsp-ag-card, .fsp-wchip, .fsp-dnode, .fsp-droot, .fsp-dc, .fsp-qitem, .fsp-lk, .fsp-h, .fsp-sumb, .fsp-pbtn')) {
        continue;
      }
      if (seen.has(el)) continue;
      seen.add(el);

      const rect = el.getBoundingClientRect();
      const hasEv = hasEventOrBehavior(el, rootNode);
      const isDisabled = Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true');
      const appRegion = String(cs.getPropertyValue('-webkit-app-region') || cs.webkitAppRegion || '').trim();
      const label = (
        el.getAttribute('aria-label') ||
        el.textContent?.replace(/\\s+/g, ' ').trim() ||
        el.title ||
        el.getAttribute('placeholder') ||
        el.id ||
        tag
      ).slice(0, 64);
      const selector = buildSelector(el, rootPrefix);
      const actionKind = classifyActionKind(el, hasEv);
      const isInputLike = (tag === 'input' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) || tag === 'textarea';
      const activeCssOk = cssInfo.activeSelectors.some(s => selectorMatchesBase(el, s, ':active')) || isInputLike || isDisabled;
      const focusCssOk = cssInfo.focusSelectors.some(s => selectorMatchesBase(el, s, ':focus-visible') || selectorMatchesBase(el, s, ':focus')) || isDisabled;
      const hoverCssOk = cssInfo.hoverSelectors.some(s => selectorMatchesBase(el, s, ':hover')) || isInputLike || isDisabled;
      const hoverStyleOk = (cursor === 'pointer' || cursor.includes('resize') || cursor === 'grab' || isInputLike || isDisabled) && hoverCssOk;
      const disabledHintOk = !isDisabled || Boolean(el.title || el.getAttribute('data-disabled-hint') || el.getAttribute('aria-describedby'));

      results.push({
        page: pageName,
        label,
        selector,
        tag,
        role: el.getAttribute('role') || '',
        type: el.type || '',
        cursor,
        disabled: isDisabled,
        hasEvent: hasEv.bound,
        eventVia: hasEv.via,
        actionKind,
        noDragOk: appRegion === 'no-drag' || rect.top > 68,
        appRegion: appRegion || '(unset)',
        hoverStyleOk,
        activeCssOk,
        focusCssOk,
        disabledHintOk,
        rect: { x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) }
      });
    }
  }

  const rootDoc = rootContainer.getRootNode ? rootContainer.getRootNode() : document;
  walkNodeList(rootDoc, rootContainer, rootContainer.id ? ('#' + rootContainer.id + ' ') : '');
  return results;
}`;

const AUDIT_CSS_INTEGRITY_FN = `function auditAllInjectedCss() {
  function splitSourceRules(cssText) {
    const issues = [];
    const topRules = [];
    let i = 0;
    const n = cssText.length;
    let depth = 0;
    let inStr = null;
    let inComment = false;
    let curStart = 0;
    let curHeader = '';
    let line = 1;
    let ruleStartLine = 1;

    while (i < n) {
      const ch = cssText[i];
      const next = cssText[i + 1];
      if (ch === '\\n') line++;

      if (inComment) {
        if (ch === '*' && next === '/') { inComment = false; i += 2; continue; }
        i++; continue;
      }
      if (inStr) {
        if (ch === '\\\\') { i += 2; continue; }
        if (ch === inStr) inStr = null;
        if (depth === 0) curHeader += ch;
        i++; continue;
      }
      if (ch === '/' && next === '*') { inComment = true; i += 2; continue; }
      if (ch === '"' || ch === "'") {
        inStr = ch;
        if (depth === 0) {
          if (!curHeader.trim()) { curStart = i; ruleStartLine = line; }
          curHeader += ch;
        }
        i++; continue;
      }

      if (ch === '{') {
        if (depth === 0) {
          const trimmed = curHeader.trim();
          if (!trimmed) {
            issues.push({ line, type: 'empty_selector', snippet: cssText.slice(Math.max(0, i - 40), i + 40).replace(/\\s+/g, ' ') });
          } else if (trimmed.includes(';')) {
            issues.push({ line: ruleStartLine, type: 'stray_semicolon_in_selector', snippet: trimmed.slice(0, 140) });
          }
        }
        depth++;
        i++; continue;
      }
      if (ch === '}') {
        depth--;
        if (depth < 0) {
          issues.push({ line, type: 'extra_closing_brace', snippet: cssText.slice(Math.max(0, i - 60), i + 60).replace(/\\s+/g, ' ') });
          depth = 0;
          curHeader = '';
          curStart = i + 1;
          ruleStartLine = line;
          i++; continue;
        }
        if (depth === 0) {
          const rawRule = cssText.slice(curStart, i + 1).trim();
          if (rawRule) {
            topRules.push({ line: ruleStartLine, header: curHeader.trim().slice(0, 120), text: rawRule });
          }
          curHeader = '';
          curStart = i + 1;
          ruleStartLine = line;
        }
        i++; continue;
      }
      if (ch === ';' && depth === 0) {
        const trimmed = curHeader.trim();
        if (/^@(import|charset|namespace|layer)\\b/i.test(trimmed)) {
          const rawRule = cssText.slice(curStart, i + 1).trim();
          topRules.push({ line: ruleStartLine, header: trimmed.slice(0, 120), text: rawRule, isAtStmt: true });
        } else if (trimmed.length > 0) {
          issues.push({ line, type: 'stray_declaration_outside_block', snippet: trimmed.slice(0, 140) });
        }
        curHeader = '';
        curStart = i + 1;
        ruleStartLine = line;
        i++; continue;
      }
      if (depth === 0) {
        if (!curHeader.trim() && /\\S/.test(ch)) {
          curStart = i;
          ruleStartLine = line;
        }
        curHeader += ch;
      }
      i++;
    }
    if (depth !== 0) {
      issues.push({ line, type: 'unclosed_brace', depth });
    }
    const tail = curHeader.trim();
    if (tail) {
      issues.push({ line: ruleStartLine, type: 'trailing_garbage', snippet: tail.slice(0, 140) });
    }
    return { topRules, issues };
  }

  function countNestedSourceBlocks(ruleText) {
    // 针对 @media / @supports / @container / @layer 块，统计其内部直接子规则块数
    const openIdx = ruleText.indexOf('{');
    const closeIdx = ruleText.lastIndexOf('}');
    if (openIdx < 0 || closeIdx <= openIdx) return 0;
    const inner = ruleText.slice(openIdx + 1, closeIdx);
    return splitSourceRules(inner).topRules.length;
  }

  function isGroupAtRule(header) {
    return /^@(media|supports|container|layer)\\b/i.test(header || '');
  }

  function countParsedNestedRules(ruleList) {
    let total = 0;
    for (const r of Array.from(ruleList || [])) {
      if (r && r.cssRules && (r.type === 4 || r.type === 12 || r.constructor?.name === 'CSSContainerRule' || r.constructor?.name === 'CSSLayerBlockRule')) {
        total += r.cssRules.length;
      }
    }
    return total;
  }

  function collectStyleElements() {
    const out = [];
    const visitedRoots = new Set();
    function walk(root, scopeLabel, isShadow) {
      if (!root || visitedRoots.has(root)) return;
      visitedRoots.add(root);
      const styles = Array.from(root.querySelectorAll('style'));
      styles.forEach((st, idx) => {
        const text = String(st.textContent || '');
        if (!text.trim()) return;
        const id = st.id || '';
        const isFixtureBaseStyle = !isShadow && !id && !st.hasAttribute('data-ag-ws-owned') && text.includes('[data-testid="title-menu-bar"]');
        if (isFixtureBaseStyle) return;
        out.push({
          scope: scopeLabel,
          id: id || ('style#' + idx),
          isShadow,
          text
        });
      });
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.shadowRoot) {
          const hostLabel = el.id ? ('#' + el.id) : (el.getAttribute('data-testid') || el.tagName.toLowerCase());
          walk(el.shadowRoot, scopeLabel + ' >> ' + hostLabel, true);
        }
      }
    }
    walk(document, 'document', false);
    return out;
  }

  const styles = collectStyleElements();
  const reports = [];
  let totalSourceRules = 0;
  let totalParsedRules = 0;
  let totalDroppedRules = 0;

  for (const item of styles) {
    const { topRules, issues } = splitSourceRules(item.text);
    const nonImportTopRules = topRules.filter(r => !/^@import\\b/i.test(r.header));
    let parsedTopRules = 0;
    let parsedNestedRules = 0;
    let sourceNestedRules = 0;
    let parseError = '';
    const droppedRules = [];

    for (const r of nonImportTopRules) {
      if (isGroupAtRule(r.header)) {
        sourceNestedRules += countNestedSourceBlocks(r.text);
      }
    }

    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(item.text);
      parsedTopRules = sheet.cssRules.length;
      parsedNestedRules = countParsedNestedRules(sheet.cssRules);
    } catch (e) {
      parseError = e && e.message ? e.message : String(e);
    }

    const topDropped = Math.max(0, nonImportTopRules.length - parsedTopRules);
    const nestedDropped = Math.max(0, sourceNestedRules - parsedNestedRules);

    if (topDropped > 0 || nestedDropped > 0 || issues.length > 0 || parseError) {
      // 逐条定位被浏览器丢弃的具体规则
      for (const r of nonImportTopRules) {
        try {
          const s = new CSSStyleSheet();
          s.replaceSync(r.text);
          if (s.cssRules.length === 0) {
            droppedRules.push({ line: r.line, header: r.header });
          } else if (isGroupAtRule(r.header)) {
            const expectedInner = countNestedSourceBlocks(r.text);
            const actualInner = s.cssRules[0]?.cssRules?.length ?? 0;
            if (actualInner < expectedInner) {
              droppedRules.push({ line: r.line, header: r.header + ' (nested ' + actualInner + '/' + expectedInner + ')' });
            }
          }
        } catch (err) {
          droppedRules.push({ line: r.line, header: r.header, error: err?.message || String(err) });
        }
      }
    }

    const droppedCount = topDropped + nestedDropped;
    totalSourceRules += nonImportTopRules.length + sourceNestedRules;
    totalParsedRules += parsedTopRules + parsedNestedRules;
    totalDroppedRules += droppedCount;

    const ok = !parseError && issues.length === 0 && parsedTopRules === nonImportTopRules.length && parsedNestedRules === sourceNestedRules;
    reports.push({
      scope: item.scope,
      id: item.id,
      isShadow: item.isShadow,
      sourceTopRules: nonImportTopRules.length,
      parsedTopRules,
      sourceNestedRules,
      parsedNestedRules,
      droppedCount,
      issues,
      droppedRules: droppedRules.slice(0, 12),
      parseError,
      ok
    });
  }

  const failedStyles = reports.filter(r => !r.ok);
  return {
    totalStyleCount: reports.length,
    shadowStyleCount: reports.filter(r => r.isShadow).length,
    totalSourceRules,
    totalParsedRules,
    totalDroppedRules,
    failedStyleCount: failedStyles.length,
    failedStyles,
    styles: reports.map(r => ({
      scope: r.scope,
      id: r.id,
      sourceTopRules: r.sourceTopRules,
      parsedTopRules: r.parsedTopRules,
      sourceNestedRules: r.sourceNestedRules,
      parsedNestedRules: r.parsedNestedRules,
      ok: r.ok
    }))
  };
}`;

export async function runFullUiAudit({ windowMode = 'normal' } = {}) {
  const dims = windowMode === 'maximized' ? { width: 1920, height: 1080 } : { width: 1280, height: 860 };
  const customHtml = buildAuditFixtureHtml({
    width: dims.width,
    height: dims.height,
    auxWidthPx: windowMode === 'maximized' ? 760 : 540
  });
  const session = await launchReworkBrowserSession({
    width: dims.width,
    height: dims.height,
    customHtml,
    dockPosition: 'aux',
    auxCoexistMode: 'tab',
    auxViewTab: 'plugin'
  });

  try {
    const { cdp } = session;
    await seedRichSessionForStage4(cdp);
    await new Promise((r) => setTimeout(r, 260));
    await cdp.evaluate(`window.__agScanInteractive = ${SCAN_INTERACTIVE_FN}; window.__agAuditCssIntegrity = ${AUDIT_CSS_INTEGRITY_FN}; true;`);

    const pageReports = {};

    // 1. 顶栏、主窗胶囊、会话标签栏（含"…"菜单）、状态胶囊、侧栏账号、对话底栏
    pageReports['顶栏与会话头/底栏'] = await cdp.evaluate(`(() => {
      const moreBtn = document.querySelector('#ag-om-session-tabs-host .om-st-more-btn') || document.querySelector('.om-st-more-btn');
      if (moreBtn && moreBtn.getAttribute('aria-expanded') !== 'true') moreBtn.click();
      const targets = [
        '#ag-om-main-capsule-host',
        '#ag-om-session-tabs-host',
        '#ag-om-aux-quick-switch-host',
        '#ag-topbar-ws-controls',
        '#ag-session-status-pill-host',
        '#ag-theme-tri-switch-host',
        '#ag-sidebar-account-host',
        '#composer-status-bar'
      ];
      const out = [];
      for (const sel of targets) {
        const node = document.querySelector(sel);
        if (node) out.push(...window.__agScanInteractive('顶栏与会话头/底栏', node));
      }
      // 扫 #ag-context-meter 的顶栏徽章（非 panel）
      const cmHost = document.getElementById('ag-context-meter');
      if (cmHost?.shadowRoot) {
        for (const id of ['badge', 'badge-tokens', 'badge-quota', 'btn-cli']) {
          const b = cmHost.shadowRoot.getElementById(id);
          if (b) out.push(...window.__agScanInteractive('顶栏与会话头/底栏', b));
        }
      }
      if (moreBtn && moreBtn.getAttribute('aria-expanded') === 'true') moreBtn.click();
      return out;
    })()`);

    // 2. 上下文面板 4 个子页（当前会话 / 速度对比 / 模型设置 / 兜底设置页）
    for (const [subKey, subLabel, btnSel] of [
      ['session', '上下文面板-当前会话', '[data-ctx-tab="session"]'],
      ['speed', '上下文面板-速度对比', '[data-ctx-tab="speed"]'],
      ['models', '上下文面板-模型设置', '[data-ctx-tab="models"]'],
      ['settings', '上下文面板-兜底设置页', '#btn-ctx-settings']
    ]) {
      pageReports[subLabel] = await cdp.evaluate(`(async () => {
        window.__AGContextMeter.showPanel('context');
        const sr = document.getElementById('ag-context-meter')?.shadowRoot;
        if (!sr) return [];
        const b = sr.querySelector(${JSON.stringify(btnSel)});
        if (b) b.click();
        await new Promise(r => setTimeout(r, 90));
        const panel = sr.getElementById('panel-context') || sr.querySelector('.ag-panel:not([hidden])');
        return panel ? window.__agScanInteractive(${JSON.stringify(subLabel)}, panel) : [];
      })()`);
    }

    // 3. Token 面板 4 个子视图（Token 统计 / 按模型 / API 参考金额 / 实时请求）
    for (const [viewKey, viewLabel] of [
      ['tokens', 'Token面板-Token统计'],
      ['models', 'Token面板-按模型'],
      ['cost', 'Token面板-API参考金额'],
      ['requests', 'Token面板-实时请求']
    ]) {
      pageReports[viewLabel] = await cdp.evaluate(`(async () => {
        const sr = document.getElementById('ag-context-meter')?.shadowRoot;
        const panel = sr?.getElementById('panel-tokens');
        if (!panel) return [];
        const ctxP = sr.getElementById('panel-context');
        const qP = sr.getElementById('panel-quota');
        if (ctxP) ctxP.hidden = true;
        if (qP) qP.hidden = true;
        panel.hidden = false;
        window.__AGContextMeter.switchTokenView(${JSON.stringify(viewKey)});
        await new Promise(r => setTimeout(r, 90));
        return window.__agScanInteractive(${JSON.stringify(viewLabel)}, panel);
      })()`);
    }

    // 4. 额度面板（独立居中悬浮窗：扫描完毕后显式关闭，避免遮挡后续全页视图顶部按钮）
    pageReports['额度面板'] = await cdp.evaluate(`(async () => {
      window.__AGContextMeter.showPanel('quota');
      await new Promise(r => setTimeout(r, 90));
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const panel = sr?.getElementById('panel-quota');
      if (panel) panel.hidden = false;
      const items = panel ? window.__agScanInteractive('额度面板', panel) : [];
      if (typeof window.__AGContextMeter.showQuotaPanelForTest === 'function') {
        window.__AGContextMeter.showQuotaPanelForTest(false);
      } else if (panel) {
        panel.hidden = true;
      }
      return items;
    })()`);

    // 5. 会话内四视角（时间线 / 上下文）
    for (const [tabId, tabLabel] of [['trace', '会话视角-时间线'], ['context', '会话视角-上下文']]) {
      pageReports[tabLabel] = await cdp.evaluate(`(async () => {
        window.__AGContextMeter?.switchSessionViewTab?.(${JSON.stringify(tabId)});
        await new Promise(r => setTimeout(r, 160));
        const viewEl = document.querySelector('[data-om-session-view="' + ${JSON.stringify(tabId)} + '"]');
        return viewEl ? window.__agScanInteractive(${JSON.stringify(tabLabel)}, viewEl) : [];
      })()`);
    }
    await cdp.evaluate(`(() => { window.__AGContextMeter?.switchSessionViewTab?.('chat'); })()`);

    // 6. 详细上下文全页
    await openDetailedContextFullpage(cdp);
    await new Promise((r) => setTimeout(r, 180));
    pageReports['详细上下文全页'] = await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-context-insights-page');
      return pg ? window.__agScanInteractive('详细上下文全页', pg) : [];
    })()`);

    // 7. 个人用量主页（自动遍历全部 [data-om-ph-subtab] 子页，包括缓存记录页）
    await openProfileHomeFullpage(cdp);
    await new Promise((r) => setTimeout(r, 180));
    const phSubtabs = await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-profile-home-page');
      if (!pg) return [];
      return Array.from(pg.querySelectorAll('[data-om-ph-subtab]')).map(b => ({
        key: b.getAttribute('data-om-ph-subtab'),
        text: (b.textContent || '').trim()
      }));
    })()`);
    for (const st of phSubtabs) {
      const label = '个人详情页-' + (st.text || st.key);
      pageReports[label] = await cdp.evaluate(`(async () => {
        const pg = document.getElementById('ag-profile-home-page');
        const btn = pg?.querySelector('[data-om-ph-subtab=' + JSON.stringify(${JSON.stringify(st.key)}) + ']');
        if (btn) btn.click();
        await new Promise(r => setTimeout(r, 150));
        return pg ? window.__agScanInteractive(${JSON.stringify(label)}, pg) : [];
      })()`);
    }

    // 8. 宿主原生设置弹窗（Context Meter / 压缩进度 / 账号与额度）
    await cdp.evaluate(`(async () => {
      document.getElementById('ag-profile-home-page')?.setAttribute('hidden', '');
      document.getElementById('ag-context-insights-page')?.setAttribute('hidden', '');
      const bd = document.getElementById('host-settings-backdrop');
      if (bd) bd.hidden = false;
      if (window.__agAuditMockAccounts) {
        window.__AGContextMeter?.setAccountsOverviewForTest?.(window.__agAuditMockAccounts);
      }
      window.__AGContextMeter?.openContextSettingsForTest?.({ autoOpenHost: false });
      await new Promise(r => setTimeout(r, 380));
    })()`);

    for (const [navId, pageId, label] of [
      ['ag-cm-host-settings-nav', 'ag-cm-host-settings-page', '设置-Context Meter'],
      ['ag-cm-host-settings-accounts-nav', 'ag-cm-host-accounts-page', '设置-账号与额度'],
      ['ag-cm-host-settings-models-nav', 'ag-cm-host-models-page', '设置-模型设置']
    ]) {
      pageReports[label] = await cdp.evaluate(`(async () => {
        const nav = document.getElementById(${JSON.stringify(navId)});
        if (nav) nav.click();
        await new Promise(r => setTimeout(r, 180));
        const pg = document.getElementById(${JSON.stringify(pageId)});
        // 如果是账号页，同时展开底部两个 <details> 以便盘点自动切号规则区与对照区里的所有交互元素
        if (pg && pg.shadowRoot && ${JSON.stringify(pageId)} === 'ag-cm-host-accounts-page') {
          for (const d of pg.shadowRoot.querySelectorAll('details')) d.open = true;
          await new Promise(r => setTimeout(r, 60));
        }
        return pg ? window.__agScanInteractive(${JSON.stringify(label)}, pg) : [];
      })()`);
    }

    // 8.5 全量注入 CSS 完整性检查（含所有 Shadow DOM 的 style，经 CSSStyleSheet.replaceSync 逐段比对规则数）
    const cssIntegrity = await cdp.evaluate(`window.__agAuditCssIntegrity()`);

    // 8.6 设置弹窗三项插件页 hidden 计算样式与逐项点击切换可见性检查
    const settingsNavChecks = await cdp.evaluate(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const allPageIds = [
        'ag-cm-host-settings-page',
        'ag-cm-host-accounts-page',
        'ag-cm-host-models-page'
      ];
      const navCases = [
        { navId: 'ag-cm-host-settings-nav', expectedPageId: 'ag-cm-host-settings-page', label: '点击 Context Meter 导航项' },
        { navId: 'ag-cm-host-settings-models-nav', expectedPageId: 'ag-cm-host-models-page', label: '点击 模型设置 导航项' },
        { navId: 'ag-cm-host-settings-accounts-nav', expectedPageId: 'ag-cm-host-accounts-page', label: '点击 账号与额度 导航项' },
        { navId: '__HOST__', expectedPageId: null, label: '切回宿主原生设置项' },
        { navId: 'ag-cm-host-settings-accounts-nav', expectedPageId: 'ag-cm-host-accounts-page', label: '再次点回 账号与额度 导航项' }
      ];

      function snapPages() {
        return allPageIds.map(id => {
          const el = document.getElementById(id);
          if (!el) return { id, exists: false };
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          const inViewport = r.width > 80 && r.height > 80 && r.top >= 0 && r.top < window.innerHeight && r.bottom > 0 && r.left >= 0 && r.left < window.innerWidth;
          return {
            id,
            exists: true,
            hidden: Boolean(el.hidden),
            computedDisplay: cs.display,
            rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
            inViewport
          };
        });
      }

      const results = [];
      for (const tc of navCases) {
        if (tc.navId === '__HOST__') {
          const hostBtn = document.querySelector('#settings-nav-item-Browser, #settings-nav-item-General, button[id^="settings-nav-item-"], button[data-testid^="settings-nav-item-"]');
          if (hostBtn) hostBtn.click();
        } else {
          const navBtn = document.getElementById(tc.navId);
          if (navBtn) navBtn.click();
        }
        await sleep(160);
        const snap = snapPages();
        const failures = [];
        for (const p of snap) {
          if (!p.exists) {
            failures.push(p.id + ' 未挂载');
            continue;
          }
          if (tc.expectedPageId && p.id === tc.expectedPageId) {
            if (p.hidden) failures.push(p.id + ' 仍带 hidden');
            if (p.computedDisplay === 'none') failures.push(p.id + ' computed display 为 none');
            if (!p.inViewport) failures.push(p.id + ' 不在可视区 rect=' + JSON.stringify(p.rect));
          } else {
            if (!p.hidden) failures.push(p.id + ' 应为 hidden 但实际未隐藏');
            if (p.computedDisplay !== 'none') failures.push(p.id + ' hidden 时 computed display=' + p.computedDisplay + '（必须为 none）');
            if (p.rect.h !== 0) failures.push(p.id + ' hidden 时高度不为 0 (h=' + p.rect.h + ')');
          }
        }
        results.push({
          name: '设置弹窗切换与hidden校验-' + tc.label,
          ok: failures.length === 0,
          detail: failures.length ? failures.join('; ') : JSON.stringify(snap.map(x => ({ id: x.id, hidden: x.hidden, display: x.computedDisplay, y: x.rect?.y, h: x.rect?.h })))
        });
      }
      return results;
    })()`);

    // 9. 动态自动点击检查（100ms 视觉变化、异步加载态与 3 秒提示、下拉菜单可视无遮挡、热力图不收回、第零部分全项）
    const dynamicChecks = await cdp.evaluate(`(async () => {
      const checks = [];
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const record = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: detail || '' });

      // 9.1 会话标签栏 "…" 菜单（应仅 2 项、无 menuDetails、可视且无遮挡、Esc 关闭）
      {
        const bd = document.getElementById('host-settings-backdrop');
        if (bd) bd.hidden = true;
        const moreBtn = document.querySelector('#ag-om-session-tabs-host .om-st-more-btn') || document.querySelector('.om-st-more-btn');
        if (moreBtn) {
          moreBtn.click();
          await sleep(40);
          const menu = document.querySelector('#ag-om-session-tabs-host .om-st-more-menu') || document.querySelector('.om-st-more-menu');
          const items = menu ? Array.from(menu.querySelectorAll('.om-st-more-item')) : [];
          const acts = items.map(i => i.getAttribute('data-om-more-action'));
          const rect = menu ? menu.getBoundingClientRect() : null;
          const inView = Boolean(rect && rect.width > 60 && rect.height > 30 && rect.height < 110 && rect.left >= 0 && rect.top >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight);
          record('标签栏更多菜单仅保留2项且无空行', acts.length === 2 && acts.includes('refresh') && acts.includes('settings') && !acts.includes('details') && inView, JSON.stringify({ acts, h: rect ? Math.round(rect.height) : 0 }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(30);
          if (moreBtn.getAttribute('aria-expanded') === 'true') moreBtn.click();
        }
      }

      // 9.2 详细上下文全页：顶部每一个按钮在当前窗口状态均可点（no-drag + elementFromPoint 命中 + 100ms 变化）
      {
        window.__agContextMeterViews?.openContextDetails?.({ source: 'audit' });
        await sleep(160);
        const pg = document.getElementById('ag-context-insights-page');
        const header = pg?.querySelector('.ag-ci-header');
        const topBtns = header ? Array.from(header.querySelectorAll('button')).filter(b => !b.hidden && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0) : [];
        let allNoDragAndHit = topBtns.length >= 9;
        const hitInfo = [];
        for (const b of topBtns) {
          const r = b.getBoundingClientRect();
          const cx = Math.min(window.innerWidth - 2, Math.max(2, r.left + r.width / 2));
          const cy = Math.min(window.innerHeight - 2, Math.max(2, r.top + r.height / 2));
          const topEl = document.elementFromPoint(cx, cy);
          const hitSelf = Boolean(topEl && (topEl === b || b.contains(topEl)));
          const appReg = String(getComputedStyle(b).getPropertyValue('-webkit-app-region') || '').trim();
          const ok = hitSelf && appReg === 'no-drag';
          if (!ok) allNoDragAndHit = false;
          hitInfo.push({ text: (b.textContent || '').trim(), ok, appReg, y: Math.round(r.top) });
        }
        record('详细上下文顶栏全部按钮no-drag且可点命中', allNoDragAndHit, JSON.stringify({ count: topBtns.length, failed: hitInfo.filter(x => !x.ok) }));

        // 点击「近 7 天」-> 100ms 内 aria-pressed 变为 true
        const btn7d = topBtns.find(b => /7/.test(b.textContent || ''));
        if (btn7d) {
          btn7d.click();
          await sleep(60);
          const fresh7d = pg.querySelector('.ag-ci-header button[aria-pressed="true"]');
          record('详细上下文点击近7天100ms内生效', Boolean(fresh7d && /7/.test(fresh7d.textContent || '')), fresh7d?.textContent || '');
        }

        // 点击「全部账号」下拉 -> 100ms 内 #ag-themed-select-menu 在可视区内且有选中标记，按 Esc 关闭
        const accTrigger = pg?.querySelector('.ag-ph-select-trigger');
        if (accTrigger) {
          accTrigger.click();
          await sleep(60);
          const menu = document.getElementById('ag-themed-select-menu');
          const mr = menu?.getBoundingClientRect();
          const inView = Boolean(menu && mr && mr.width > 80 && mr.height > 24 && mr.left >= 0 && mr.top >= 0 && mr.right <= window.innerWidth && mr.bottom <= window.innerHeight);
          const hasSelected = Boolean(menu?.querySelector('[aria-selected="true"]'));
          record('详细上下文账号下拉100ms内可视弹出且有选中标记', inView && hasSelected, JSON.stringify({ inView, hasSelected }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(40);
          record('详细上下文账号下拉按Esc关闭', !document.getElementById('ag-themed-select-menu'), '');
        }

        // 点击热力图有效格 -> 100ms 内展开明细条，600ms 后不自动收回
        const heatBtn = pg?.querySelector('button.ag-ci-heat-cell:not([disabled])');
        if (heatBtn) {
          heatBtn.click();
          await sleep(70);
          const barNow = pg?.querySelector('.ag-ci-heat-detail-bar');
          await sleep(600);
          const barStill = pg?.querySelector('.ag-ci-heat-detail-bar');
          record('热力图明细点击展开且600ms内不自动收回', Boolean(barNow && barStill), barStill?.textContent?.slice(0, 48) || '');
        }

        // 点击「刷新数据」异步按钮 -> 100ms 内进入加载态且 3 秒内弹成功提示
        const refBtn = pg?.querySelector('[data-ag-ci-action="refresh"]');
        if (refBtn) {
          refBtn.click();
          const loadingIn100ms = Boolean(refBtn.disabled || refBtn.getAttribute('data-ag-fb-loading') === 'true' || /刷新中/.test(refBtn.textContent || ''));
          await sleep(220);
          const toast = document.getElementById('ag-global-feedback-toast');
          const toastVisible = Boolean(toast && !toast.hidden && (toast.textContent || '').trim().length > 0);
          record('详细上下文刷新按钮100ms加载态与结果提示', loadingIn100ms && toastVisible, JSON.stringify({ loadingIn100ms, toastText: toast?.textContent || '' }));
        }
      }

      // 9.3 个人详情页-缓存记录：刷新、同步价格、排序下拉三大已知痛点
      {
        window.__agContextMeterViews?.openProfileHome?.({ source: 'audit', subtab: 'cache' });
        await sleep(160);
        const pg = document.getElementById('ag-profile-home-page');
        const cacheTab = pg?.querySelector('[data-om-ph-subtab="cache"]');
        if (cacheTab) { cacheTab.click(); await sleep(150); }
        const rtHost = pg ? Array.from(pg.querySelectorAll('*')).find(n => n.shadowRoot && n.shadowRoot.querySelector('[data-rt-action="sync-pricing"]')) : null;
        const rtShadow = rtHost?.shadowRoot || null;
        if (rtShadow) {
          const rtRefresh = rtShadow.querySelector('[data-rt-action="refresh"]');
          if (rtRefresh) {
            rtRefresh.click();
            const loadOk = Boolean(rtRefresh.disabled && rtRefresh.getAttribute('data-ag-fb-loading') === 'true');
            await sleep(260);
            const rtToast = rtShadow.querySelector('.rt-toast-bar.is-visible');
            const restored = !rtRefresh.disabled;
            record('缓存记录页刷新按钮加载态与结果提示', loadOk && Boolean(rtToast) && restored, rtToast?.textContent || '');
          }
          const rtSync = rtShadow.querySelector('[data-rt-action="sync-pricing"]');
          if (rtSync) {
            rtSync.click();
            const loadOk = Boolean(rtSync.disabled && /同步中/.test(rtSync.textContent || ''));
            await sleep(260);
            const rtToast = rtShadow.querySelector('.rt-toast-bar.is-visible');
            const restored = !rtSync.disabled;
            record('缓存记录页同步价格加载态与结果提示', loadOk && Boolean(rtToast) && restored, rtToast?.textContent || '');
          }
          const sortTrig = rtShadow.querySelector('.ag-req-sort-trigger');
          if (sortTrig) {
            sortTrig.click();
            await sleep(60);
            const sortMenu = rtShadow.querySelector('.ag-req-sort-menu:not([hidden])');
            const mr = sortMenu?.getBoundingClientRect();
            const inView = Boolean(sortMenu && mr && mr.width > 80 && mr.height > 40 && mr.left >= 0 && mr.top >= 0 && mr.right <= window.innerWidth && mr.bottom <= window.innerHeight);
            const hasSel = Boolean(sortMenu?.querySelector('[aria-selected="true"], .is-selected, .is-active'));
            record('缓存记录页排序下拉可视弹出且有选中标记', inView && hasSel, JSON.stringify({ inView, hasSel, w: mr ? Math.round(mr.width) : 0, h: mr ? Math.round(mr.height) : 0 }));
            const opt = sortMenu?.querySelector('.ag-req-sort-option:not([aria-selected="true"])') || sortMenu?.querySelector('button');
            if (opt) { opt.click(); await sleep(50); }
          } else {
            record('缓存记录页排序下拉存在', false, '未找到 .ag-req-sort-trigger');
          }
        } else {
          record('缓存记录页Shadow挂载', false, '未找到 requests-table shadowRoot');
        }
      }

      // 9.4 Token 面板 #plan-summary-price-badge 与 额度面板 #quota-basis-help
      {
        document.getElementById('ag-profile-home-page')?.setAttribute('hidden', '');
        document.getElementById('ag-context-insights-page')?.setAttribute('hidden', '');
        const sr = document.getElementById('ag-context-meter')?.shadowRoot;
        const pTok = sr?.getElementById('panel-tokens');
        if (pTok) {
          pTok.hidden = false;
          window.__AGContextMeter.switchTokenView('tokens');
          await sleep(60);
          const beforeExp = Boolean(window.__AGContextMeter.getPlanDetailExpanded?.());
          sr.getElementById('plan-summary-price-badge')?.click?.();
          await sleep(40);
          const afterExp = Boolean(window.__AGContextMeter.getPlanDetailExpanded?.());
          record('Token面板套餐价格胶囊点击100ms内展开收起', afterExp !== beforeExp, beforeExp + ' -> ' + afterExp);
          sr.getElementById('plan-summary-price-badge')?.click?.();
        }
        window.__AGContextMeter.showPanel('quota');
        await sleep(60);
        sr?.getElementById('quota-basis-help')?.click?.();
        await sleep(40);
        const toast = document.getElementById('ag-global-feedback-toast');
        record('额度面板问号帮助按钮点击弹出口径说明', Boolean(toast && !toast.hidden && (toast.textContent || '').length > 5), toast?.textContent?.slice(0, 40) || '');
      }

      // 9.5 设置 → Context Meter（所有开关 100ms 内状态变化 + 下一句预测拦截风险确认框 + 下拉菜单）
      {
        const bd = document.getElementById('host-settings-backdrop');
        if (bd) bd.hidden = false;
        window.__AGContextMeter?.openContextSettingsForTest?.({ autoOpenHost: false });
        await sleep(220);
        const nav = document.getElementById('ag-cm-host-settings-nav');
        if (nav) { nav.click(); await sleep(120); }
        const nsPg = document.getElementById('ag-cm-host-settings-page');
        const nsRoot = nsPg?.shadowRoot;
        if (nsRoot) {
          // 测试下一句预测在总开关关闭时弹出风险确认框
          const npSw = nsRoot.getElementById('ag-ns-sw-nextPromptEnabled');
          if (npSw) {
            npSw.click();
            await sleep(50);
            const dqModal = nsRoot.getElementById('ag-ns-direct-query-confirm');
            const modalShown = Boolean(dqModal && !dqModal.hidden);
            const stillOff = npSw.getAttribute('aria-checked') === 'false';
            nsRoot.getElementById('ag-ns-dq-confirm-cancel')?.click?.();
            await sleep(40);
            const closedAfterCancel = Boolean(dqModal && dqModal.hidden && npSw.getAttribute('aria-checked') === 'false');
            record('下一句预测在总开关关闭时弹出风险确认框且取消双关', modalShown && stillOff && closedAfterCancel, JSON.stringify({ modalShown, stillOff, closedAfterCancel }));
          }
          // 测试所有其他可用开关点击 100ms 内切换状态（测完复位）
          const allSw = Array.from(nsRoot.querySelectorAll('[data-ag-ns-switch]')).filter(sw => !sw.disabled && sw.id !== 'ag-ns-sw-nextPromptEnabled' && sw.id !== 'ag-ns-sw-hostGuardEnabled' && sw.id !== 'ag-ns-sw-proxyEnabled');
          let swPass = 0;
          const swFailed = [];
          for (const sw of allSw) {
            const before = sw.getAttribute('aria-checked');
            sw.click();
            await sleep(45);
            const after = sw.getAttribute('aria-checked');
            if (after !== before) {
              swPass += 1;
              sw.click();
              await sleep(30);
            } else {
              swFailed.push(sw.id);
            }
          }
          record('设置页全部普通开关100ms内切换生效', swFailed.length === 0 && swPass > 0, JSON.stringify({ passed: swPass, failed: swFailed }));

          // 测试设置页自定义下拉菜单弹出可见与 Esc 关闭（如在分类目录页则先进入包含下拉菜单的子页；跳过内层条件折叠面板 hidden 内的触发器）
          const ddTrig = Array.from(nsRoot.querySelectorAll('.ag-ns-dd-trigger')).find(el => {
            if (el.disabled) return false;
            let p = el.parentElement;
            while (p && p !== nsRoot) {
              if (p.hidden && !p.hasAttribute('data-ag-ns-flat-tab') && !p.hasAttribute('data-ag-ns-subpage')) return false;
              p = p.parentElement;
            }
            return true;
          }) || nsRoot.querySelector('.ag-ns-dd-trigger');
          if (ddTrig) {
            const subpageEl = ddTrig.closest('[data-ag-ns-flat-tab], [data-ag-ns-subpage]');
            const flatTabKey = subpageEl?.getAttribute?.('data-ag-ns-flat-tab') || '';
            const subpageKey = subpageEl?.getAttribute?.('data-ag-ns-subpage') || '';
            let openedSubpage = false;
            if (subpageEl && subpageEl.hidden) {
              const tabBtn = flatTabKey
                ? nsRoot.querySelector('[data-ag-ns-flat-trigger="' + flatTabKey + '"]')
                : (subpageKey ? nsRoot.querySelector('[data-ag-ns-cat="' + subpageKey + '"]') : null);
              if (tabBtn) {
                tabBtn.click();
                await sleep(60);
                openedSubpage = true;
              }
            }
            ddTrig.click();
            await sleep(50);
            const ddWrap = ddTrig.closest('.ag-ns-dd-wrap');
            const ddMenu = ddWrap?.querySelector('.ag-ns-dd-menu');
            const mr = ddMenu?.getBoundingClientRect();
            const ok = Boolean(ddWrap?.classList.contains('is-open') && mr && mr.width > 60 && mr.height > 30);
            const hasSel = Boolean(ddMenu?.querySelector('.is-selected, [aria-selected="true"]'));
            record('设置页下拉菜单100ms内弹出可见且有选中标记', ok && hasSel, JSON.stringify({ ok, hasSel, subpageKey }));
            const ddSearch = ddMenu?.querySelector('.ag-ns-dd-search-input');
            if (ddSearch) {
              ddSearch.focus();
              await sleep(20);
              const cs = getComputedStyle(ddSearch);
              const noRing = cs.outlineStyle === 'none' && cs.boxShadow === 'none';
              record('设置页下拉搜索框聚焦无外圈选定框', noRing, JSON.stringify({ outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow }));
            }
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await sleep(30);
            if (openedSubpage) {
              nsRoot.querySelector('[data-ag-ns-back-hub]')?.click?.();
              await sleep(40);
            }
          }
        }
      }

      // 9.6 设置 → 账号与额度（新开关名、添加账号拦截弹窗、导入当前账号成功且0真实请求、整行开关联动）
      {
        const accNav = document.getElementById('ag-cm-host-settings-accounts-nav');
        if (accNav) { accNav.click(); await sleep(150); }
        const acPg = document.getElementById('ag-cm-host-accounts-page');
        const acRoot = acPg?.shadowRoot;
        if (acRoot) {
          // 校验设置与账号页文本输入框聚焦无外圈选定框
          const textInputsToCheck = [
            ...Array.from(acRoot.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="color"]), textarea'))
          ];
          const badFocusInputs = [];
          for (const inp of textInputsToCheck) {
            if (inp.disabled) continue;
            inp.focus();
            await sleep(10);
            const cs = getComputedStyle(inp);
            if (cs.outlineStyle !== 'none' || cs.boxShadow !== 'none') {
              badFocusInputs.push({ id: inp.id || inp.className, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow });
            }
          }
          record('账号页所有文本输入框聚焦无外圈选定框', textInputsToCheck.length > 0 && badFocusInputs.length === 0, JSON.stringify({ checked: textInputsToCheck.length, bad: badFocusInputs }));

          const titleTxt = (acRoot.getElementById('ag-ac-title-directBackupAccountQuotaQueryEnabled')?.textContent || '').trim();
          const descTxt = (acRoot.getElementById('ag-ac-desc-directBackupAccountQuotaQueryEnabled')?.textContent || '').trim();
          record('总开关改名与说明文案完全一致', titleTxt === '允许插件直接请求 Google 接口（有封号风险）' && descTxt.includes('查询备用账号额度、用 Google 登录添加账号、下一句预测'), titleTxt);

          // 点击「添加账号」在总开关关闭时弹引导框且含两个可点按钮
          const addBtn = acRoot.getElementById('ag-ac-btn-add');
          if (addBtn) {
            addBtn.click();
            await sleep(50);
            const modal = acRoot.getElementById('ag-ac-add-blocked-modal');
            const btnImp = acRoot.getElementById('ag-ac-add-blocked-import');
            const btnEn = acRoot.getElementById('ag-ac-add-blocked-enable');
            const modalOk = Boolean(modal && !modal.hidden && btnImp && btnEn);
            record('总开关关闭时点添加账号弹出明确引导与双按钮', modalOk, modal?.textContent?.slice(0, 60) || '');
            // 直接点引导框内的「导入当前账号」-> 验证异步加载态与成功提示，且 0 真实请求
            if (btnImp) {
              btnImp.click();
              await sleep(220);
              const toast = acRoot.getElementById('ag-ac-toast');
              record('总开关关闭时导入当前账号正常成功且0真实请求', Boolean(toast && !toast.hidden && (window.__agAuditRealFetchCount || 0) === 0), toast?.textContent || '');
            }
          }

          // 测试账号页整行 .is-switch-row 点击联动
          const rowDirect = acRoot.getElementById('ag-ac-row-directBackupAccountQuotaQueryEnabled');
          const titleDirect = acRoot.getElementById('ag-ac-title-directBackupAccountQuotaQueryEnabled');
          if (rowDirect && titleDirect) {
            titleDirect.click();
            await sleep(50);
            const dqModal = acRoot.getElementById('ag-ac-direct-query-confirm');
            const opened = Boolean(dqModal && !dqModal.hidden);
            acRoot.getElementById('ag-ac-dq-confirm-cancel')?.click?.();
            await sleep(30);
            record('账号页开关文字行点击联动弹出风险确认框', opened, '');
          }

          // 测试账号页刷新按钮与切号按钮（使用模拟数据，0 真实请求）
          const rowRefreshBtn = acRoot.querySelector('.ag-ac-item[data-account-email="active@example.com"] [data-ac-op="refresh"]') || acRoot.querySelector('[data-ac-op="refresh"]');
          if (rowRefreshBtn) {
            rowRefreshBtn.click();
            await sleep(50);
            const hasSpinOrToast = Boolean(rowRefreshBtn.disabled || rowRefreshBtn.classList.contains('is-spinning') || !acRoot.getElementById('ag-ac-toast')?.hidden);
            await sleep(200);
            record('账号页刷新按钮点击有即时反馈', hasSpinOrToast, '');
          }
          const bakSwitchBtn = acRoot.querySelector('.ag-ac-item[data-account-email="backup@example.com"] [data-ac-op="switch"]') || acRoot.querySelector('[data-ac-op="switch"]');
          if (bakSwitchBtn) {
            bakSwitchBtn.click();
            await sleep(60);
            const toast = acRoot.getElementById('ag-ac-toast');
            const overlay = document.getElementById('ag-account-switch-overlay-host');
            const ok = Boolean((toast && !toast.hidden) || (overlay && !overlay.hidden) || bakSwitchBtn.classList.contains('is-spinning'));
            record('账号页切号按钮点击有即时反馈', ok, toast?.textContent || '');
          }
        }
      }

      return checks;
    })()`);

    const realFetchCount = await cdp.evaluate(`window.__agAuditRealFetchCount || 0`);

    // 将 CSS 完整性与设置弹窗导航/hidden 校验一并纳入动态检查总表
    const allDynamicChecks = [
      {
        name: '全量插件注入CSS经CSSStyleSheet.replaceSync解析无丢规则',
        ok: cssIntegrity.totalStyleCount > 0 && cssIntegrity.failedStyleCount === 0 && cssIntegrity.totalDroppedRules === 0,
        detail: JSON.stringify({
          styles: cssIntegrity.totalStyleCount,
          shadowStyles: cssIntegrity.shadowStyleCount,
          sourceRules: cssIntegrity.totalSourceRules,
          parsedRules: cssIntegrity.totalParsedRules,
          dropped: cssIntegrity.totalDroppedRules,
          failed: cssIntegrity.failedStyles
        })
      },
      ...settingsNavChecks,
      ...dynamicChecks
    ];

    // 汇总与去重统计
    const allItems = [];
    const byPage = {};
    for (const [k, list] of Object.entries(pageReports)) {
      byPage[k] = list.length;
      allItems.push(...list);
    }
    const deadPointerItems = allItems.filter(it => !it.hasEvent);
    const missingActive = allItems.filter(it => it.hasEvent && !it.activeCssOk);
    const missingFocus = allItems.filter(it => it.hasEvent && !it.focusCssOk);
    const missingHover = allItems.filter(it => it.hasEvent && !it.hoverStyleOk);
    const missingNoDrag = allItems.filter(it => !it.noDragOk);
    const missingDisabledHint = allItems.filter(it => it.disabled && !it.disabledHintOk);
    const failedDynamicChecks = allDynamicChecks.filter(c => !c.ok);
    const failedSettingsNavChecks = settingsNavChecks.filter(c => !c.ok);

    return {
      windowMode,
      dims,
      realFetchCount,
      totalCount: allItems.length,
      byPage,
      cssIntegrity,
      settingsNavChecks,
      summary: {
        deadPointerCount: deadPointerItems.length,
        missingActiveCount: missingActive.length,
        missingFocusCount: missingFocus.length,
        missingHoverCount: missingHover.length,
        missingNoDragCount: missingNoDrag.length,
        missingDisabledHintCount: missingDisabledHint.length,
        cssStyleCount: cssIntegrity.totalStyleCount,
        cssFailedStyleCount: cssIntegrity.failedStyleCount,
        cssDroppedRuleCount: cssIntegrity.totalDroppedRules,
        settingsNavCheckTotal: settingsNavChecks.length,
        settingsNavCheckFailed: failedSettingsNavChecks.length,
        dynamicCheckTotal: allDynamicChecks.length,
        dynamicCheckFailed: failedDynamicChecks.length
      },
      dynamicChecks: allDynamicChecks,
      failedDynamicChecks,
      deadPointerItems,
      missingActiveByPage: Object.fromEntries(Object.entries(pageReports).map(([k, l]) => [k, l.filter(it => it.hasEvent && !it.activeCssOk).length])),
      missingFocusByPage: Object.fromEntries(Object.entries(pageReports).map(([k, l]) => [k, l.filter(it => it.hasEvent && !it.focusCssOk).length])),
      missingHoverByPage: Object.fromEntries(Object.entries(pageReports).map(([k, l]) => [k, l.filter(it => it.hasEvent && !it.hoverStyleOk).length])),
      missingNoDrag,
      missingDisabledHint,
      allItems
    };
  } finally {
    await session.close();
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const mode = process.argv.includes('--maximized') ? 'maximized' : 'normal';
  const outPath = process.argv.find(a => a.startsWith('--out='))?.slice(6);
  const res = await runFullUiAudit({ windowMode: mode });
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(res, null, 2), 'utf8');
  }
  console.log(JSON.stringify({
    windowMode: res.windowMode,
    dims: res.dims,
    realFetchCount: res.realFetchCount,
    totalCount: res.totalCount,
    byPage: res.byPage,
    summary: res.summary,
    cssIntegrity: {
      totalStyleCount: res.cssIntegrity.totalStyleCount,
      shadowStyleCount: res.cssIntegrity.shadowStyleCount,
      totalSourceRules: res.cssIntegrity.totalSourceRules,
      totalParsedRules: res.cssIntegrity.totalParsedRules,
      totalDroppedRules: res.cssIntegrity.totalDroppedRules,
      failedStyleCount: res.cssIntegrity.failedStyleCount,
      failedStyles: res.cssIntegrity.failedStyles
    },
    settingsNavChecks: res.settingsNavChecks,
    dynamicChecks: res.dynamicChecks,
    failedDynamicChecks: res.failedDynamicChecks,
    deadPointerItems: res.deadPointerItems.map(x => ({ page: x.page, label: x.label, selector: x.selector, tag: x.tag, cursor: x.cursor })),
    missingNoDrag: res.missingNoDrag.map(x => ({ page: x.page, label: x.label, selector: x.selector, y: x.rect.y, appRegion: x.appRegion })),
    missingDisabledHint: res.missingDisabledHint.map(x => ({ page: x.page, label: x.label, selector: x.selector }))
  }, null, 2));
  const hasAnyFailure =
    res.realFetchCount > 0 ||
    res.summary.deadPointerCount > 0 ||
    res.summary.missingActiveCount > 0 ||
    res.summary.missingFocusCount > 0 ||
    res.summary.missingHoverCount > 0 ||
    res.summary.missingNoDragCount > 0 ||
    res.summary.missingDisabledHintCount > 0 ||
    res.summary.cssFailedStyleCount > 0 ||
    res.summary.cssDroppedRuleCount > 0 ||
    res.summary.settingsNavCheckFailed > 0 ||
    res.summary.dynamicCheckFailed > 0;
  if (hasAnyFailure) {
    process.exitCode = 1;
  }
}
