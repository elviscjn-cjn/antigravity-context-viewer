/**
 * 插件内显眼位置「提意见 · Issue」与「加功能 · PR」快速共建直达入口模块
 * (src/renderer/quick-issue-pr-portal.js)
 *
 * 职责：
 * 1. 构造严格脱敏的公开环境头（仅含版本号、运行模式与通用平台名，过滤本机路径/邮箱/用户名/Token）并生成 GitHub New Issue 链接；
 * 2. 提供 GitHub PR 贡献指南 (CONTRIBUTING.md)、发起 PR (compare)、社区留言板 (#161) 直达链接与精炼 AI 提 PR 提示词；
 * 3. 在完整工作台顶栏、精简右栏及设置页三处提供主题自适应、窄窗 (<420px) 自动精简的统一入口；
 * 4. 外链打开与剪贴板复制均提供优雅降级，离线或受限时静默处理，不抛出未捕获异常。
 */
(function (rootScope) {
  'use strict';

  const REPO_BASE_URL = 'https://github.com/elviscjn-cjn/antigravity-context-viewer';
  const ISSUE_NEW_URL = `${REPO_BASE_URL}/issues/new`;
  const PR_CONTRIBUTING_URL = `${REPO_BASE_URL}/blob/main/CONTRIBUTING.md`;
  const PR_COMPARE_URL = `${REPO_BASE_URL}/compare`;
  const GUESTBOOK_ISSUE_URL = `${REPO_BASE_URL}/issues/161`;
  const NARROW_WIDTH_PX = 420;
  const DEFAULT_COPIED_FEEDBACK_MS = 1800;

  const FALLBACK_EN_MAP = Object.freeze({
    'quickPortal.issuePill': 'Feedback · Issue',
    'quickPortal.issueShort': 'Issue',
    'quickPortal.issueTooltip': 'Share feedback, ideas, or bug reports (pre-fills sanitized version & environment)',
    'quickPortal.prPill': 'Add Feature · PR',
    'quickPortal.prShort': 'PR',
    'quickPortal.prTooltip': 'Contribute new features or code improvements via CONTRIBUTING.md & PRs',
    'quickPortal.prCompareLink': 'Open PR Compare',
    'quickPortal.prCompareTooltip': 'Open GitHub compare page to start a Pull Request',
    'quickPortal.settings.title': 'Community Feedback & PR Portal',
    'quickPortal.settings.desc': 'Spot a bug, have an idea, or want to add a feature? Jump to GitHub or copy an AI prompt to craft a compliant PR',
    'quickPortal.settings.issueBtn': 'Feedback / Report Bug (Issue)',
    'quickPortal.settings.prBtn': 'Add Feature / Code (PR)',
    'quickPortal.settings.guestbookBtn': 'Community Guestbook (#161)',
    'quickPortal.settings.guestbookTooltip': 'Visit the community guestbook thread (#161) to share wishes and discuss ideas',
    'quickPortal.settings.copyAiPromptBtn': 'Copy AI PR Prompt',
    'quickPortal.settings.copyAiPromptTooltip': 'Copy a concise prompt guiding your Antigravity Agent to build, test, and open a compliant PR',
    'quickPortal.settings.copied': 'Prompt Copied ✓',
    'quickPortal.settings.copyFailed': 'Copy failed, please retry',
    'quickPortal.issueBodyHeading': '### Your Feedback / Issue',
    'quickPortal.aiPrPrompt': 'Please help me implement a new feature and open a Pull Request for Antigravity Context Viewer ({repoUrl}) (Reference env: v{version} | {runtimeMode} | {platform}):\n1. Read AGENTS.md and CONTRIBUTING.md at the repository root first and follow all architecture, i18n, and PR guidelines.\n2. Feature request: [Describe the feature or improvement you want here].\n3. After editing src/renderer/, run npm run build:renderer and keep all 21 locale packs complete.\n4. Run node scripts/check-locales.js --check, node scripts/check-i18n-strict.js, node scripts/check-clean.js --no-release, and npm test until everything passes.\n5. Commit on a feature branch and include the Markdown task checklist (- [x]) from .github/pull_request_template.md in the PR body.'
  });

  const SENSITIVE_LEAK_RE = /(?:[A-Za-z]:\\|\/(?:Users|home|var|etc|mnt|Volumes)\/|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|gh[pousr]_[A-Za-z0-9_]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{8,})/i;

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function tr(tFn, key, params) {
    if (typeof tFn === 'function') {
      try {
        const res = tFn(key, params);
        if (typeof res === 'string' && res && res !== key) {
          return formatParams(res, params);
        }
      } catch { }
    }
    return formatParams(FALLBACK_EN_MAP[key] || key, params);
  }

  /**
   * 归一化操作系统平台名称为公开通用标签，不泄露具体版本号、主机名或完整 UserAgent。
   */
  function normalizePlatformName(rawPlatform) {
    let raw = typeof rawPlatform === 'string' ? rawPlatform.trim() : '';
    if (!raw && typeof navigator !== 'undefined') {
      raw = String(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '').trim();
    }
    if (!raw && typeof process !== 'undefined' && process && typeof process.platform === 'string') {
      raw = process.platform;
    }
    const low = raw.toLowerCase();
    if (!low) return 'Unknown';
    if (low.includes('win')) return 'Windows';
    if (low.includes('mac') || low.includes('darwin') || low.includes('os x')) return 'macOS';
    if (low.includes('linux') || low.includes('x11') || low.includes('ubuntu') || low.includes('debian') || low.includes('fedora')) return 'Linux';
    if (low.includes('web') || low.includes('browser')) return 'Web';
    return 'Unknown';
  }

  function sanitizeVersion(rawVersion) {
    const raw = String(rawVersion || '').trim().replace(/^v/i, '');
    if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'unknown';
    const cleaned = raw.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 32);
    if (!cleaned || !/^\d/.test(cleaned)) return 'unknown';
    return cleaned;
  }

  function sanitizeRuntimeMode(rawMode) {
    const raw = String(rawMode || '').trim();
    if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'desktop';
    const tokens = raw
      .split(/[|,/]+/)
      .map((seg) => seg.trim().toLowerCase().replace(/[^a-z0-9._ -]/g, '').replace(/\s+/g, '-'))
      .filter((seg) => seg && seg.length <= 24 && !/(?:token|secret|password|passwd|email|user|home|path|key|cookie|auth)/i.test(seg));
    if (!tokens.length) return 'desktop';
    return tokens.slice(0, 2).join('/');
  }

  /**
   * 仅保留公开脱敏技术字段（version / runtimeMode / platform），剔除一切本机路径与敏感凭据。
   */
  function sanitizeRuntimeMeta(meta = {}) {
    const src = (meta && typeof meta === 'object') ? meta : {};
    return {
      version: sanitizeVersion(src.version),
      runtimeMode: sanitizeRuntimeMode(src.runtimeMode),
      platform: normalizePlatformName(src.platform)
    };
  }

  /**
   * 构造预填进 GitHub New Issue 正文的脱敏环境头与标题。
   */
  function buildQuickIssueEnvHeader(meta = {}, opts = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    const heading = tr(opts.t, 'quickPortal.issueBodyHeading');
    const safeHeading = SENSITIVE_LEAK_RE.test(heading) ? FALLBACK_EN_MAP['quickPortal.issueBodyHeading'] : heading;
    return `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n${safeHeading}\n\n`;
  }

  /**
   * 生成带脱敏环境头的 GitHub New Issue 直达链接。
   */
  function buildQuickIssueUrl(meta = {}, opts = {}) {
    const body = buildQuickIssueEnvHeader(meta, opts);
    return `${ISSUE_NEW_URL}?title=&body=${encodeURIComponent(body)}`;
  }

  /**
   * 生成 GitHub PR 贡献指南或发起 PR compare 链接。
   */
  function buildQuickPrUrl(target = 'contributing') {
    if (target === 'compare') return PR_COMPARE_URL;
    if (target === 'pulls') return `${REPO_BASE_URL}/pulls`;
    return PR_CONTRIBUTING_URL;
  }

  /**
   * 生成社区留言板 (#161) 直达链接。
   */
  function buildGuestbookUrl() {
    return GUESTBOOK_ISSUE_URL;
  }

  /**
   * 生成供用户一键复制给 Antigravity Agent 的精炼提 PR 提示词。
   */
  function buildAiPrPrompt(meta = {}, opts = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    return tr(opts.t, 'quickPortal.aiPrPrompt', {
      repoUrl: REPO_BASE_URL,
      version: clean.version,
      runtimeMode: clean.runtimeMode,
      platform: clean.platform
    });
  }

  function isSafeHttpsUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    return /^https:\/\/github\.com\/elviscjn-cjn\/antigravity-context-viewer(?:[/?#]|$)/i.test(trimmed);
  }

  /**
   * 安全外链打开：优先使用宿主注入回调 / contextMeterAPI.openExternal / live HTTP bridge / window.open，
   * 离线或受限时静默优雅降级，不抛出未捕获异常。
   */
  async function openExternalUrlSafe(url, opts = {}) {
    if (!isSafeHttpsUrl(url)) {
      return { ok: false, degraded: true, reason: 'invalid_url' };
    }
    try {
      if (typeof opts.openExternal === 'function') {
        const r = await Promise.resolve(opts.openExternal(url));
        if (r === undefined || r === true || (r && r.ok !== false)) {
          return { ok: true, channel: 'custom' };
        }
      }
    } catch { }

    try {
      const api = opts.contextMeterAPI
        || (typeof window !== 'undefined' ? window.contextMeterAPI : null)
        || (typeof globalThis !== 'undefined' ? globalThis.contextMeterAPI : null);
      if (api && typeof api.openExternal === 'function') {
        const res = await Promise.resolve(api.openExternal(url));
        if (res === undefined || res === true || (res && res.ok !== false)) {
          return { ok: true, channel: 'ipc' };
        }
      }
      if (api && typeof api.openExternalUrl === 'function') {
        const res = await Promise.resolve(api.openExternalUrl(url));
        if (res === undefined || res === true || (res && res.ok !== false)) {
          return { ok: true, channel: 'ipc-url' };
        }
      }
    } catch { }

    try {
      if (typeof opts.liveOpenExternal === 'function') {
        const res = await Promise.resolve(opts.liveOpenExternal(url));
        if (res === undefined || res === true || (res && res.ok !== false)) {
          return { ok: true, channel: 'live-http' };
        }
      }
    } catch { }

    try {
      const win = opts.window || (typeof window !== 'undefined' ? window : null);
      if (win && typeof win.open === 'function') {
        const openedWin = win.open(url, '_blank', 'noopener,noreferrer');
        if (openedWin !== null && openedWin !== false) {
          return { ok: true, channel: 'window-open' };
        }
      }
    } catch { }

    return { ok: false, degraded: true, reason: 'open_unavailable' };
  }

  /**
   * 安全剪贴板复制：支持注入回调、navigator.clipboard 与 textarea execCommand 兜底。
   */
  async function copyTextSafe(text, opts = {}) {
    const content = String(text || '');
    if (!content) return false;

    try {
      if (typeof opts.copyText === 'function') {
        const r = await Promise.resolve(opts.copyText(content));
        if (r !== false) return true;
      }
    } catch { }

    try {
      const nav = opts.navigator || (typeof navigator !== 'undefined' ? navigator : null);
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(content);
        return true;
      }
    } catch { }

    try {
      const doc = opts.document || (typeof document !== 'undefined' ? document : null);
      if (doc && doc.body && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = content;
        ta.setAttribute?.('readonly', 'true');
        if (ta.style) {
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          ta.style.pointerEvents = 'none';
        }
        doc.body.appendChild(ta);
        ta.select?.();
        const ok = Boolean(doc.execCommand('copy'));
        ta.remove?.();
        if (ok) return true;
      }
    } catch { }

    return false;
  }

  /**
   * 生成图标 SVG 字符串与 DOM 节点（气泡反馈 / Git PR / 留言板 / 复制提示词）。
   */
  function buildIconSvgHtml(kind, size = 12) {
    const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 12;
    if (kind === 'issue') {
      return `<svg class="acv-qp-icon" viewBox="0 0 16 16" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H6.6L3.5 14v-2.3H2.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/><path d="M8 6.1v2.2"/><circle cx="8" cy="10" r="0.55" fill="currentColor" stroke="none"/></svg>`;
    }
    if (kind === 'pr') {
      return `<svg class="acv-qp-icon" viewBox="0 0 16 16" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="4.5" cy="3.8" r="1.6"/><circle cx="4.5" cy="12.2" r="1.6"/><circle cx="11.5" cy="12.2" r="1.6"/><path d="M4.5 5.4v5.2"/><path d="M9.4 4.2h1.1a1.2 1.2 0 0 1 1.2 1.2v5.2"/><path d="M10.4 2.8 9 4.2l1.4 1.4"/></svg>`;
    }
    if (kind === 'guestbook') {
      return `<svg class="acv-qp-icon" viewBox="0 0 16 16" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h8.2a1 1 0 0 1 1 1v4.4a1 1 0 0 1-1 1H5.6L3 11.8V9.9h-.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/><path d="M11.7 6.6h1.8a1 1 0 0 1 1 1v3.8a1 1 0 0 1-1 1H13v1.6l-2.1-1.6H7.2"/></svg>`;
    }
    return `<svg class="acv-qp-icon" viewBox="0 0 16 16" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="4.8" width="8" height="8.6" rx="1.4"/><path d="M3.4 10.6h-.6a1.2 1.2 0 0 1-1.2-1.2V3.6a1.2 1.2 0 0 1 1.2-1.2h5.8a1.2 1.2 0 0 1 1.2 1.2v.6"/></svg>`;
  }

  function createIconSvgEl(doc, kind, size = 12) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    const ns = 'http://www.w3.org/2000/svg';
    const px = String(Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 12);
    const mkSvg = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag));
    const svg = mkSvg('svg');
    svg.setAttribute('class', 'acv-qp-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (kind === 'issue') {
      const p1 = mkSvg('path');
      p1.setAttribute('d', 'M2.5 3.5h11a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H6.6L3.5 14v-2.3H2.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z');
      const p2 = mkSvg('path');
      p2.setAttribute('d', 'M8 6.1v2.2');
      const c1 = mkSvg('circle');
      c1.setAttribute('cx', '8');
      c1.setAttribute('cy', '10');
      c1.setAttribute('r', '0.55');
      c1.setAttribute('fill', 'currentColor');
      c1.setAttribute('stroke', 'none');
      svg.appendChild(p1);
      svg.appendChild(p2);
      svg.appendChild(c1);
      return svg;
    }
    const c1 = mkSvg('circle');
    c1.setAttribute('cx', '4.5');
    c1.setAttribute('cy', '3.8');
    c1.setAttribute('r', '1.6');
    const c2 = mkSvg('circle');
    c2.setAttribute('cx', '4.5');
    c2.setAttribute('cy', '12.2');
    c2.setAttribute('r', '1.6');
    const c3 = mkSvg('circle');
    c3.setAttribute('cx', '11.5');
    c3.setAttribute('cy', '12.2');
    c3.setAttribute('r', '1.6');
    const p1 = mkSvg('path');
    p1.setAttribute('d', 'M4.5 5.4v5.2');
    const p2 = mkSvg('path');
    p2.setAttribute('d', 'M9.4 4.2h1.1a1.2 1.2 0 0 1 1.2 1.2v5.2');
    const p3 = mkSvg('path');
    p3.setAttribute('d', 'M10.4 2.8 9 4.2l1.4 1.4');
    svg.appendChild(c1);
    svg.appendChild(c2);
    svg.appendChild(c3);
    svg.appendChild(p1);
    svg.appendChild(p2);
    svg.appendChild(p3);
    return svg;
  }

  /**
   * 完整工作台顶栏、精简右栏及设置页共建直通条共享样式（深碳/浅色双主题自适应，所有字重 <= 500）。
   */
  function buildQuickPortalCss() {
    return `
/* === 快速提意见 (Issue) 与加功能 (PR) 社区直达微胶囊 === */
.acv-qp-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  white-space: nowrap;
}

.acv-qp-pill {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  margin: 0;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(255, 255, 255, 0.045);
  color: var(--ag-text-secondary, #d4d4d8);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  outline: none;
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
}

.acv-qp-pill:hover,
.acv-qp-pill:focus-visible {
  color: var(--ag-text-primary, #f4f4f5);
}

.acv-qp-pill.acv-qp-issue:hover,
.acv-qp-pill.acv-qp-issue:focus-visible {
  border-color: rgba(96, 165, 250, 0.52);
  background: rgba(59, 130, 246, 0.14);
}

.acv-qp-pill.acv-qp-pr:hover,
.acv-qp-pill.acv-qp-pr:focus-visible {
  border-color: rgba(52, 211, 153, 0.50);
  background: rgba(16, 185, 129, 0.13);
}

.acv-qp-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
  opacity: 0.88;
}

.acv-qp-label-short {
  display: none;
}

.acv-qp-group[data-qp-narrow="true"] .acv-qp-label-full {
  display: none;
}

.acv-qp-group[data-qp-narrow="true"] .acv-qp-label-short {
  display: inline;
}

.acv-qp-group[data-qp-narrow="true"] .acv-qp-pill {
  padding: 0 7px;
}

@media (max-width: 420px) {
  .acv-qp-group .acv-qp-label-full {
    display: none;
  }
  .acv-qp-group .acv-qp-label-short {
    display: inline;
  }
  .acv-qp-group .acv-qp-pill {
    padding: 0 7px;
  }
}

@container (max-width: 420px) {
  .acv-qp-group .acv-qp-label-full {
    display: none;
  }
  .acv-qp-group .acv-qp-label-short {
    display: inline;
  }
  .acv-qp-group .acv-qp-pill {
    padding: 0 7px;
  }
}

.acv-qp-compact .acv-qp-pill {
  height: 22px;
  padding: 0 7px;
  font-size: 10.5px;
}

.ag-cp-community-strip {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 5px;
  margin-left: auto;
  max-width: 100%;
}

/* 设置页顶部「社区共建与意见直通车」紧凑横排操作条 */
.acv-qp-settings-bar {
  flex: 1 0 100%;
  width: 100%;
  box-sizing: border-box;
  margin-top: 6px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card, rgba(255, 255, 255, 0.11));
  background: var(--ag-ns-bg-card, rgba(255, 255, 255, 0.03));
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.acv-qp-settings-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.acv-qp-settings-title-wrap {
  min-width: 0;
  flex: 1 1 220px;
}

.acv-qp-settings-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--ag-ns-text-primary, #f4f4f5);
}

.acv-qp-settings-desc {
  margin-top: 2px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--ag-ns-text-secondary, #a1a1aa);
}

.acv-qp-compare-link {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--ag-ns-text-secondary, #a1a1aa);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease;
}

.acv-qp-compare-link:hover,
.acv-qp-compare-link:focus-visible {
  border-color: rgba(52, 211, 153, 0.48);
  background: rgba(16, 185, 129, 0.10);
  color: var(--ag-ns-text-primary, #f4f4f5);
}

.acv-qp-settings-actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 760px) {
  .acv-qp-settings-actions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 420px) {
  .acv-qp-settings-actions {
    grid-template-columns: minmax(0, 1fr);
  }
}

.acv-qp-action-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-card, rgba(255, 255, 255, 0.13));
  background: rgba(255, 255, 255, 0.04);
  color: var(--ag-ns-text-primary, #ececef);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.25;
  text-align: center;
  cursor: pointer;
  outline: none;
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
}

.acv-qp-action-btn:hover,
.acv-qp-action-btn:focus-visible {
  border-color: rgba(255, 255, 255, 0.26);
  background: rgba(255, 255, 255, 0.085);
}

.acv-qp-action-btn.is-primary-issue {
  border-color: rgba(96, 165, 250, 0.42);
  background: rgba(59, 130, 246, 0.14);
  color: #dbeafe;
}

.acv-qp-action-btn.is-primary-issue:hover,
.acv-qp-action-btn.is-primary-issue:focus-visible {
  border-color: rgba(96, 165, 250, 0.68);
  background: rgba(59, 130, 246, 0.22);
}

.acv-qp-action-btn.is-primary-pr {
  border-color: rgba(52, 211, 153, 0.40);
  background: rgba(16, 185, 129, 0.13);
  color: #d1fae5;
}

.acv-qp-action-btn.is-primary-pr:hover,
.acv-qp-action-btn.is-primary-pr:focus-visible {
  border-color: rgba(52, 211, 153, 0.66);
  background: rgba(16, 185, 129, 0.21);
}

.acv-qp-action-btn.is-copied {
  border-color: rgba(52, 211, 153, 0.56);
  background: rgba(16, 185, 129, 0.18);
  color: #a7f3d0;
}

/* 浅色主题自适应 */
:host([data-theme="light"]) .acv-qp-pill,
:host([data-panel-tone="light"]) .acv-qp-pill,
[data-theme="light"] .acv-qp-pill,
[data-ag-theme="light"] .acv-qp-pill {
  border-color: rgba(15, 23, 42, 0.14);
  background: rgba(15, 23, 42, 0.04);
  color: #3f3f46;
}

:host([data-theme="light"]) .acv-qp-pill:hover,
:host([data-panel-tone="light"]) .acv-qp-pill:hover,
[data-theme="light"] .acv-qp-pill:hover,
[data-ag-theme="light"] .acv-qp-pill:hover {
  color: #18181b;
}

:host([data-theme="light"]) .acv-qp-pill.acv-qp-issue:hover,
:host([data-panel-tone="light"]) .acv-qp-pill.acv-qp-issue:hover,
[data-theme="light"] .acv-qp-pill.acv-qp-issue:hover,
[data-ag-theme="light"] .acv-qp-pill.acv-qp-issue:hover {
  border-color: rgba(37, 99, 235, 0.42);
  background: rgba(37, 99, 235, 0.10);
  color: #1d4ed8;
}

:host([data-theme="light"]) .acv-qp-pill.acv-qp-pr:hover,
:host([data-panel-tone="light"]) .acv-qp-pill.acv-qp-pr:hover,
[data-theme="light"] .acv-qp-pill.acv-qp-pr:hover,
[data-ag-theme="light"] .acv-qp-pill.acv-qp-pr:hover {
  border-color: rgba(5, 150, 105, 0.42);
  background: rgba(5, 150, 105, 0.10);
  color: #047857;
}

:host([data-theme="light"]) .acv-qp-settings-bar,
:host([data-panel-tone="light"]) .acv-qp-settings-bar,
[data-theme="light"] .acv-qp-settings-bar {
  border-color: rgba(15, 23, 42, 0.11);
  background: rgba(15, 23, 42, 0.025);
}

:host([data-theme="light"]) .acv-qp-compare-link,
:host([data-panel-tone="light"]) .acv-qp-compare-link,
[data-theme="light"] .acv-qp-compare-link {
  border-color: rgba(15, 23, 42, 0.14);
  color: #52525b;
}

:host([data-theme="light"]) .acv-qp-action-btn,
:host([data-panel-tone="light"]) .acv-qp-action-btn,
[data-theme="light"] .acv-qp-action-btn {
  border-color: rgba(15, 23, 42, 0.13);
  background: rgba(255, 255, 255, 0.82);
  color: #27272a;
}

:host([data-theme="light"]) .acv-qp-action-btn:hover,
:host([data-panel-tone="light"]) .acv-qp-action-btn:hover,
[data-theme="light"] .acv-qp-action-btn:hover {
  border-color: rgba(15, 23, 42, 0.24);
  background: #ffffff;
}

:host([data-theme="light"]) .acv-qp-action-btn.is-primary-issue,
:host([data-panel-tone="light"]) .acv-qp-action-btn.is-primary-issue,
[data-theme="light"] .acv-qp-action-btn.is-primary-issue {
  border-color: rgba(37, 99, 235, 0.36);
  background: rgba(37, 99, 235, 0.09);
  color: #1d4ed8;
}

:host([data-theme="light"]) .acv-qp-action-btn.is-primary-pr,
:host([data-panel-tone="light"]) .acv-qp-action-btn.is-primary-pr,
[data-theme="light"] .acv-qp-action-btn.is-primary-pr {
  border-color: rgba(5, 150, 105, 0.36);
  background: rgba(5, 150, 105, 0.09);
  color: #047857;
}

:host([data-theme="light"]) .acv-qp-action-btn.is-copied,
:host([data-panel-tone="light"]) .acv-qp-action-btn.is-copied,
[data-theme="light"] .acv-qp-action-btn.is-copied {
  border-color: rgba(5, 150, 105, 0.50);
  background: rgba(5, 150, 105, 0.14);
  color: #065f46;
}
`;
  }

  function createQuickPillPair(doc, opts = {}) {
    const tFn = opts.t;
    const isCompact = Boolean(opts.compact);
    const getMeta = () => (typeof opts.getRuntimeMeta === 'function' ? (opts.getRuntimeMeta() || {}) : (opts.runtimeMeta || {}));
    const widthHint = Number(opts.containerWidth);
    const isNarrow = Boolean(opts.narrow === true || (Number.isFinite(widthHint) && widthHint > 0 && widthHint < NARROW_WIDTH_PX));

    const group = doc.createElement('div');
    group.className = `acv-qp-group${isCompact ? ' acv-qp-compact' : ' acv-qp-topbar'}`;
    group.setAttribute('data-testid', isCompact ? 'acv-quick-portal-compact' : 'acv-quick-portal-topbar');
    if (isNarrow) group.setAttribute('data-qp-narrow', 'true');

    const issueBtn = doc.createElement('button');
    issueBtn.type = 'button';
    issueBtn.className = 'acv-qp-pill acv-qp-issue';
    issueBtn.setAttribute('data-testid', 'acv-quick-issue-btn');
    const issueTip = tr(tFn, 'quickPortal.issueTooltip');
    issueBtn.title = issueTip;
    issueBtn.setAttribute('aria-label', issueTip);
    const issueIcon = createIconSvgEl(doc, 'issue', 12);
    if (issueIcon) issueBtn.appendChild(issueIcon);
    const issueFull = doc.createElement('span');
    issueFull.className = 'acv-qp-label-full';
    issueFull.textContent = tr(tFn, 'quickPortal.issuePill');
    const issueShort = doc.createElement('span');
    issueShort.className = 'acv-qp-label-short';
    issueShort.textContent = tr(tFn, 'quickPortal.issueShort');
    issueBtn.appendChild(issueFull);
    issueBtn.appendChild(issueShort);
    issueBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      const targetUrl = buildQuickIssueUrl(getMeta(), { t: tFn });
      if (typeof opts.onOpenIssue === 'function') {
        try { opts.onOpenIssue(targetUrl); } catch { }
      } else {
        void openExternalUrlSafe(targetUrl, opts);
      }
    });

    const prBtn = doc.createElement('button');
    prBtn.type = 'button';
    prBtn.className = 'acv-qp-pill acv-qp-pr';
    prBtn.setAttribute('data-testid', 'acv-quick-pr-btn');
    const prTip = tr(tFn, 'quickPortal.prTooltip');
    prBtn.title = prTip;
    prBtn.setAttribute('aria-label', prTip);
    const prIcon = createIconSvgEl(doc, 'pr', 12);
    if (prIcon) prBtn.appendChild(prIcon);
    const prFull = doc.createElement('span');
    prFull.className = 'acv-qp-label-full';
    prFull.textContent = tr(tFn, 'quickPortal.prPill');
    const prShort = doc.createElement('span');
    prShort.className = 'acv-qp-label-short';
    prShort.textContent = tr(tFn, 'quickPortal.prShort');
    prBtn.appendChild(prFull);
    prBtn.appendChild(prShort);
    prBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      const targetUrl = buildQuickPrUrl('contributing');
      if (typeof opts.onOpenPr === 'function') {
        try { opts.onOpenPr(targetUrl); } catch { }
      } else {
        void openExternalUrlSafe(targetUrl, opts);
      }
    });

    group.appendChild(issueBtn);
    group.appendChild(prBtn);
    return group;
  }

  /**
   * 位置 A：完整工作台顶栏微胶囊控制器（紧邻求 Star 胶囊，自动随 aux/page/popover 顶栏同步）。
   */
  function createQuickPortalPanelController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    const shadow = opts.shadow || null;
    const getT = () => (typeof opts.t === 'function' ? opts.t : null);
    const getMeta = () => (typeof opts.getRuntimeMeta === 'function' ? (opts.getRuntimeMeta() || {}) : (opts.runtimeMeta || {}));
    let groupEl = null;
    let disposed = false;

    const resolveHeaderActions = () => {
      if (!shadow) return null;
      return shadow.querySelector?.('#panel .panel-header-actions')
        || shadow.querySelector?.('.panel-header-actions.ctx-header-actions')
        || shadow.querySelector?.('#dock-aux-context-bar .panel-header-actions')
        || null;
    };

    const resolveAnchorHostWidth = (actions) => {
      try {
        const panelEl = shadow?.getElementById?.('panel') || shadow?.querySelector?.('#panel');
        const panelRect = panelEl?.getBoundingClientRect?.();
        if (panelRect && Number.isFinite(panelRect.width) && panelRect.width > 0) return panelRect.width;
        const barRect = actions?.parentElement?.getBoundingClientRect?.();
        if (barRect && Number.isFinite(barRect.width) && barRect.width > 0) return barRect.width;
      } catch { }
      if (typeof opts.getContainerWidth === 'function') {
        const w = Number(opts.getContainerWidth());
        if (Number.isFinite(w) && w > 0) return w;
      }
      return 0;
    };

    function render(extra = {}) {
      if (disposed || !doc || !shadow) return false;
      const actions = resolveHeaderActions();
      if (!actions) return false;

      const tFn = typeof extra.t === 'function' ? extra.t : getT();
      const widthNow = extra.containerWidth !== undefined ? Number(extra.containerWidth) : resolveAnchorHostWidth(actions);
      const nextGroup = createQuickPillPair(doc, {
        ...opts,
        t: tFn,
        compact: false,
        containerWidth: widthNow,
        narrow: extra.narrow === true || (Number.isFinite(widthNow) && widthNow > 0 && widthNow < NARROW_WIDTH_PX),
        getRuntimeMeta: () => ({ ...getMeta(), ...(extra.runtimeMeta || {}) })
      });
      nextGroup.id = 'acv-quick-portal-topbar';

      if (groupEl && groupEl.parentElement) {
        try { groupEl.remove(); } catch { }
      }
      groupEl = nextGroup;

      const starPill = actions.querySelector?.('#ag-star-corner-pill') || actions.querySelector?.('[data-testid="ag-star-corner-pill"]');
      const ghBtn = actions.querySelector?.('#btn-github-repo');
      if (starPill && starPill.parentElement === actions) {
        if (starPill.nextSibling) actions.insertBefore(groupEl, starPill.nextSibling);
        else actions.appendChild(groupEl);
      } else if (ghBtn && ghBtn.parentElement === actions) {
        actions.insertBefore(groupEl, ghBtn);
      } else {
        actions.appendChild(groupEl);
      }
      return true;
    }

    function dispose() {
      disposed = true;
      try { groupEl?.remove?.(); } catch { }
      groupEl = null;
    }

    return {
      render,
      getElement: () => groupEl,
      dispose
    };
  }

  /**
   * 位置 B：精简右栏微胶囊 DOM 节点（与求 Star 胶囊同排紧邻，窄宽自动精简为图标 + Issue / PR）。
   */
  function buildCompactQuickPortalEl(doc, opts = {}) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    return createQuickPillPair(doc, {
      ...opts,
      compact: true
    });
  }

  /**
   * 位置 C：设置页「社区共建与意见直通车」紧凑横排操作条 HTML。
   */
  function buildQuickPortalSettingsBarHtml() {
    const issueIcon = buildIconSvgHtml('issue', 13);
    const prIcon = buildIconSvgHtml('pr', 13);
    const guestbookIcon = buildIconSvgHtml('guestbook', 13);
    const copyIcon = buildIconSvgHtml('copy', 13);
    return `
    <div id="ag-ns-quick-portal-bar" class="acv-qp-settings-bar" data-quick-portal-bar="true" data-testid="acv-quick-portal-settings">
      <div class="acv-qp-settings-head">
        <div class="acv-qp-settings-title-wrap">
          <div id="acv-settings-qp-title" class="acv-qp-settings-title" data-i18n="quickPortal.settings.title">Community Feedback &amp; PR Portal</div>
          <div id="acv-settings-qp-desc" class="acv-qp-settings-desc" data-i18n="quickPortal.settings.desc">Spot a bug, have an idea, or want to add a feature? Jump to GitHub or copy an AI prompt to craft a compliant PR</div>
        </div>
        <button type="button" id="acv-settings-pr-compare-btn" class="acv-qp-compare-link" data-testid="acv-quick-pr-compare-btn" data-qp-action="openPrCompare" data-i18n-title="quickPortal.prCompareTooltip" data-i18n-aria="quickPortal.prCompareTooltip" title="Open GitHub compare page to start a Pull Request" aria-label="Open GitHub compare page to start a Pull Request">
          ${prIcon}<span id="acv-settings-pr-compare-label" data-i18n="quickPortal.prCompareLink">Open PR Compare</span>
        </button>
      </div>
      <div class="acv-qp-settings-actions">
        <button type="button" id="acv-settings-quick-issue-btn" class="acv-qp-action-btn is-primary-issue" data-testid="acv-quick-issue-btn" data-qp-action="openIssue" data-i18n-title="quickPortal.issueTooltip" data-i18n-aria="quickPortal.issueTooltip" title="Share feedback, ideas, or bug reports (pre-fills sanitized version &amp; environment)" aria-label="Share feedback, ideas, or bug reports (pre-fills sanitized version &amp; environment)">
          ${issueIcon}<span id="acv-settings-quick-issue-label" data-i18n="quickPortal.settings.issueBtn">Feedback / Report Bug (Issue)</span>
        </button>
        <button type="button" id="acv-settings-quick-pr-btn" class="acv-qp-action-btn is-primary-pr" data-testid="acv-quick-pr-btn" data-qp-action="openPr" data-i18n-title="quickPortal.prTooltip" data-i18n-aria="quickPortal.prTooltip" title="Contribute new features or code improvements via CONTRIBUTING.md &amp; PRs" aria-label="Contribute new features or code improvements via CONTRIBUTING.md &amp; PRs">
          ${prIcon}<span id="acv-settings-quick-pr-label" data-i18n="quickPortal.settings.prBtn">Add Feature / Code (PR)</span>
        </button>
        <button type="button" id="acv-settings-guestbook-btn" class="acv-qp-action-btn" data-testid="acv-quick-guestbook-btn" data-qp-action="openGuestbook" data-i18n-title="quickPortal.settings.guestbookTooltip" data-i18n-aria="quickPortal.settings.guestbookTooltip" title="Visit the community guestbook thread (#161) to share wishes and discuss ideas" aria-label="Visit the community guestbook thread (#161) to share wishes and discuss ideas">
          ${guestbookIcon}<span id="acv-settings-guestbook-label" data-i18n="quickPortal.settings.guestbookBtn">Community Guestbook (#161)</span>
        </button>
        <button type="button" id="acv-settings-copy-ai-prompt-btn" class="acv-qp-action-btn" data-testid="acv-quick-copy-ai-prompt-btn" data-qp-action="copyAiPrompt" data-i18n-title="quickPortal.settings.copyAiPromptTooltip" data-i18n-aria="quickPortal.settings.copyAiPromptTooltip" title="Copy a concise prompt guiding your Antigravity Agent to build, test, and open a compliant PR" aria-label="Copy a concise prompt guiding your Antigravity Agent to build, test, and open a compliant PR">
          ${copyIcon}<span id="acv-settings-copy-ai-prompt-label" data-i18n="quickPortal.settings.copyAiPromptBtn">Copy AI PR Prompt</span>
        </button>
      </div>
    </div>`;
  }

  function byId(root, id) {
    if (!root || !id) return null;
    if (typeof root.getElementById === 'function') {
      const n = root.getElementById(id);
      if (n) return n;
    }
    if (typeof root.querySelector === 'function') {
      return root.querySelector('#' + id);
    }
    return null;
  }

  /**
   * 绑定设置页「社区共建与意见直通车」按钮事件与 1.8s 原地“已复制”轻量状态反馈。
   */
  function initQuickPortalSettings(root, callbacks = {}) {
    if (!root) return null;
    const bar = byId(root, 'ag-ns-quick-portal-bar');
    if (!bar || bar.__acvQuickPortalBound) return bar?.__acvQuickPortalCtrl || null;
    bar.__acvQuickPortalBound = true;

    let copiedTimer = null;
    let currentT = typeof callbacks.t === 'function' ? callbacks.t : null;
    let latestRuntimeMeta = callbacks.runtimeMeta || null;
    const feedbackMs = Number.isFinite(Number(callbacks.copiedFeedbackMs)) && Number(callbacks.copiedFeedbackMs) > 0
      ? Number(callbacks.copiedFeedbackMs)
      : DEFAULT_COPIED_FEEDBACK_MS;

    const getMeta = () => {
      const fromCb = typeof callbacks.getRuntimeMeta === 'function' ? (callbacks.getRuntimeMeta() || {}) : {};
      return { ...(latestRuntimeMeta || {}), ...fromCb };
    };
    const issueBtn = byId(root, 'acv-settings-quick-issue-btn');
    const prBtn = byId(root, 'acv-settings-quick-pr-btn');
    const prCompareBtn = byId(root, 'acv-settings-pr-compare-btn');
    const guestbookBtn = byId(root, 'acv-settings-guestbook-btn');
    const copyBtn = byId(root, 'acv-settings-copy-ai-prompt-btn');
    const copyLabel = byId(root, 'acv-settings-copy-ai-prompt-label');

    const restoreCopyBtnState = () => {
      if (copiedTimer) {
        clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      if (copyBtn) {
        copyBtn.classList?.remove?.('is-copied');
        copyBtn.setAttribute?.('data-copied', 'false');
      }
      if (copyLabel) {
        copyLabel.textContent = tr(currentT, 'quickPortal.settings.copyAiPromptBtn');
      }
    };

    const showCopiedState = (ok) => {
      if (copiedTimer) {
        clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      if (copyBtn) {
        copyBtn.classList?.toggle?.('is-copied', Boolean(ok));
        copyBtn.setAttribute?.('data-copied', ok ? 'true' : 'false');
      }
      if (copyLabel) {
        copyLabel.textContent = ok
          ? tr(currentT, 'quickPortal.settings.copied')
          : tr(currentT, 'quickPortal.settings.copyFailed');
      }
      copiedTimer = setTimeout(() => {
        copiedTimer = null;
        restoreCopyBtnState();
      }, feedbackMs);
    };

    issueBtn?.addEventListener?.('click', () => {
      const url = buildQuickIssueUrl(getMeta(), { t: currentT });
      if (typeof callbacks.onOpenIssue === 'function') {
        try { callbacks.onOpenIssue(url); } catch { }
      } else {
        void openExternalUrlSafe(url, callbacks);
      }
    });

    prBtn?.addEventListener?.('click', () => {
      const url = buildQuickPrUrl('contributing');
      if (typeof callbacks.onOpenPr === 'function') {
        try { callbacks.onOpenPr(url); } catch { }
      } else {
        void openExternalUrlSafe(url, callbacks);
      }
    });

    prCompareBtn?.addEventListener?.('click', () => {
      const url = buildQuickPrUrl('compare');
      if (typeof callbacks.onOpenPrCompare === 'function') {
        try { callbacks.onOpenPrCompare(url); } catch { }
      } else if (typeof callbacks.onOpenPr === 'function') {
        try { callbacks.onOpenPr(url); } catch { }
      } else {
        void openExternalUrlSafe(url, callbacks);
      }
    });

    guestbookBtn?.addEventListener?.('click', () => {
      const url = buildGuestbookUrl();
      if (typeof callbacks.onOpenGuestbook === 'function') {
        try { callbacks.onOpenGuestbook(url); } catch { }
      } else {
        void openExternalUrlSafe(url, callbacks);
      }
    });

    copyBtn?.addEventListener?.('click', () => {
      const promptText = buildAiPrPrompt(getMeta(), { t: currentT });
      const runCopy = async () => {
        let ok = false;
        if (typeof callbacks.onCopyAiPrompt === 'function') {
          try {
            const res = await Promise.resolve(callbacks.onCopyAiPrompt(promptText));
            ok = res !== false;
          } catch {
            ok = false;
          }
        } else {
          ok = await copyTextSafe(promptText, callbacks);
        }
        showCopiedState(ok);
        return ok;
      };
      void runCopy();
    });

    const ctrl = {
      setTranslator(tFn) {
        if (typeof tFn === 'function') currentT = tFn;
      },
      setRuntimeMeta(meta) {
        if (meta && typeof meta === 'object') latestRuntimeMeta = { ...meta };
      },
      isCopiedActive() {
        return Boolean(copiedTimer);
      },
      dispose() {
        restoreCopyBtnState();
      }
    };
    bar.__acvQuickPortalCtrl = ctrl;
    return ctrl;
  }

  /**
   * 增量同步设置页共建直通条多语言文案与 tooltip。
   */
  function renderQuickPortalSettings(root, opts = {}) {
    if (!root) return false;
    const bar = byId(root, 'ag-ns-quick-portal-bar');
    if (!bar) return false;
    const tFn = typeof opts.t === 'function' ? opts.t : null;
    if (bar.__acvQuickPortalCtrl && typeof bar.__acvQuickPortalCtrl.setTranslator === 'function') {
      bar.__acvQuickPortalCtrl.setTranslator(tFn);
    }
    if (opts.runtimeMeta && bar.__acvQuickPortalCtrl && typeof bar.__acvQuickPortalCtrl.setRuntimeMeta === 'function') {
      bar.__acvQuickPortalCtrl.setRuntimeMeta(opts.runtimeMeta);
    }

    const setText = (id, key) => {
      const el = byId(root, id);
      if (el) el.textContent = tr(tFn, key);
    };
    const setTip = (id, key) => {
      const el = byId(root, id);
      if (!el) return;
      const tip = tr(tFn, key);
      el.title = tip;
      el.setAttribute?.('aria-label', tip);
    };

    setText('acv-settings-qp-title', 'quickPortal.settings.title');
    setText('acv-settings-qp-desc', 'quickPortal.settings.desc');
    setText('acv-settings-quick-issue-label', 'quickPortal.settings.issueBtn');
    setText('acv-settings-quick-pr-label', 'quickPortal.settings.prBtn');
    setText('acv-settings-pr-compare-label', 'quickPortal.prCompareLink');
    setText('acv-settings-guestbook-label', 'quickPortal.settings.guestbookBtn');

    if (!bar.__acvQuickPortalCtrl?.isCopiedActive?.()) {
      setText('acv-settings-copy-ai-prompt-label', 'quickPortal.settings.copyAiPromptBtn');
    }

    setTip('acv-settings-quick-issue-btn', 'quickPortal.issueTooltip');
    setTip('acv-settings-quick-pr-btn', 'quickPortal.prTooltip');
    setTip('acv-settings-pr-compare-btn', 'quickPortal.prCompareTooltip');
    setTip('acv-settings-guestbook-btn', 'quickPortal.settings.guestbookTooltip');
    setTip('acv-settings-copy-ai-prompt-btn', 'quickPortal.settings.copyAiPromptTooltip');
    return true;
  }

  const exportedApi = {
    REPO_BASE_URL,
    ISSUE_NEW_URL,
    PR_CONTRIBUTING_URL,
    PR_COMPARE_URL,
    GUESTBOOK_ISSUE_URL,
    NARROW_WIDTH_PX,
    DEFAULT_COPIED_FEEDBACK_MS,
    normalizePlatformName,
    sanitizeRuntimeMeta,
    buildQuickIssueEnvHeader,
    buildQuickIssueUrl,
    buildQuickPrUrl,
    buildGuestbookUrl,
    buildAiPrPrompt,
    openExternalUrlSafe,
    copyTextSafe,
    buildQuickPortalCss,
    createQuickPortalPanelController,
    buildCompactQuickPortalEl,
    buildQuickPortalSettingsBarHtml,
    initQuickPortalSettings,
    renderQuickPortalSettings
  };

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGQuickIssuePrPortal = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
