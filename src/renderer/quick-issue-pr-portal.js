(function (rootScope) {
  'use strict';

  const REPO_BASE_URL = 'https://github.com/elviscjn-cjn/antigravity-context-viewer';
  const ISSUE_NEW_URL = `${REPO_BASE_URL}/issues/new`;
  const PR_CONTRIBUTING_URL = `${REPO_BASE_URL}/blob/main/CONTRIBUTING.md`;
  const PR_COMPARE_URL = `${REPO_BASE_URL}/compare`;
  const GUESTBOOK_ISSUE_URL = `${REPO_BASE_URL}/issues/161`;
  const GITHUB_DEVICE_VERIFICATION_URL = 'https://github.com/login/device';
  const AUTHOR_X_HANDLE = '@nan_elvis';
  const AUTHOR_X_URL = 'https://x.com/nan_elvis';
  const AUTHOR_X_INTENT_URL = 'https://x.com/intent/tweet';
  const NARROW_WIDTH_PX = 420;
  const DEFAULT_COPIED_FEEDBACK_MS = 1800;

  const TITLE_MIN_LEN = 3;
  const TITLE_MAX_LEN = 200;
  const BODY_MIN_LEN = 3;
  const BODY_MAX_LEN = 15000;

  const ISSUE_CATEGORY_PREFIX = Object.freeze({
    feedback: '[Feedback]',
    bug: '[Bug]',
    feature: '[Feature]'
  });

  const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
  const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
  const CHECKLIST_ITEM_RE = /^\s*-\s*\[[ xX]\]\s+\S/m;
  const PR_DEFAULT_CHECKLIST_LINES = Object.freeze([
    'Read `AGENTS.md` and `CONTRIBUTING.md`, confirming changes match repository conventions',
    'Added or updated automated tests in `tests/*.test.js` and verified locally',
    'Verified i18n, theme contrast, build output, and clean checks where applicable'
  ]);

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
    'quickPortal.aiPrPrompt': 'Please help me implement a new feature and open a Pull Request for Antigravity Context Viewer ({repoUrl}) (Reference env: v{version} | {runtimeMode} | {platform}):\n1. Read AGENTS.md and CONTRIBUTING.md at the repository root first and follow all architecture, i18n, and PR guidelines.\n2. Feature request: [Describe the feature or improvement you want here].\n3. After editing src/renderer/, run npm run build:renderer and keep all 21 locale packs complete.\n4. Run node scripts/check-locales.js --check, node scripts/check-i18n-strict.js, node scripts/check-clean.js --no-release, and npm test until everything passes.\n5. Commit on a feature branch and include the Markdown task checklist (- [x]) from .github/pull_request_template.md in the PR body.',
    'quickPortal.modal.title': 'Community Submission Studio',
    'quickPortal.modal.closeAria': 'Close community submission studio',
    'quickPortal.modal.tabIssue': 'Feedback · Issue',
    'quickPortal.modal.tabPr': 'Add Feature · PR',
    'quickPortal.modal.statusChecking': 'Checking local GitHub direct submission channel...',
    'quickPortal.modal.statusGhReady': 'Connected to local GitHub (@{login}) · Direct in-app submit ready',
    'quickPortal.modal.statusGhReadyAnon': 'Connected to local GitHub CLI · Direct in-app submit ready',
    'quickPortal.modal.statusOAuthReady': '✓ Connected @{login} · Direct in-app submit ready',
    'quickPortal.modal.statusOAuthReadyAnon': '✓ Verified GitHub via browser · Direct in-app submit ready',
    'quickPortal.modal.statusTokenReady': 'Local GitHub Token enabled · Direct in-app submit ready',
    'quickPortal.modal.statusFallback': 'Not connected yet · Use one-click browser auth for passwordless in-app sending, or submit via GitHub Web / X below',
    'quickPortal.modal.refreshStatus': 'Recheck',
    'quickPortal.modal.browserAuthBtn': 'One-click Browser Auth with GitHub (Passwordless, send in-app forever)',
    'quickPortal.modal.browserAuthStarting': 'Requesting one-time device code from GitHub...',
    'quickPortal.modal.browserAuthTitle': 'Paste this code in your signed-in browser and click Continue -> Authorize',
    'quickPortal.modal.browserAuthCodeCopied': '✓ Code copied automatically; waiting for browser authorization...',
    'quickPortal.modal.browserAuthWaiting': 'Copy the code and authorize in your browser; connection updates automatically',
    'quickPortal.modal.browserAuthCopyCode': 'Copy Code',
    'quickPortal.modal.browserAuthCopied': '✓ Copied',
    'quickPortal.modal.browserAuthOpenPage': 'Open GitHub Auth Page',
    'quickPortal.modal.browserAuthCancel': 'Cancel',
    'quickPortal.modal.browserAuthSuccess': '✓ GitHub verified (@{login}). You can now submit directly in-app',
    'quickPortal.modal.browserAuthExpired': 'Verification code expired. Click one-click browser auth to retry',
    'quickPortal.modal.browserAuthDenied': 'Browser authorization was cancelled. Retry anytime or submit via Web / X',
    'quickPortal.modal.browserAuthFailed': 'Could not start GitHub browser auth. Your draft is safe; submit via GitHub Web or X',
    'quickPortal.modal.disconnectAuth': 'Disconnect',
    'quickPortal.modal.disconnectedHint': 'Disconnected local GitHub browser authorization',
    'quickPortal.modal.tokenToggle': 'Optional: Direct submit with GitHub Token',
    'quickPortal.modal.tokenPlaceholder': 'Enter GitHub PAT (local-only or one-time use; requires public_repo / issues scope)',
    'quickPortal.modal.tokenSaveLabel': 'Save locally in settings',
    'quickPortal.modal.tokenClearBtn': 'Clear saved Token',
    'quickPortal.modal.catFeedback': 'Feedback',
    'quickPortal.modal.catBug': 'Bug Report',
    'quickPortal.modal.catFeature': 'Feature Idea',
    'quickPortal.modal.issueTitleLabel': 'Title',
    'quickPortal.modal.issueTitlePlaceholder': 'Summarize your suggestion or issue (3-200 chars)',
    'quickPortal.modal.issueBodyLabel': 'Details',
    'quickPortal.modal.issueBodyPlaceholder': 'Add context, steps to reproduce, or expected behavior (sanitized env signature attached automatically)',
    'quickPortal.modal.envBadgeLabel': 'Sanitized env',
    'quickPortal.modal.issueSubmitDirect': 'Send Issue in App',
    'quickPortal.modal.issueSubmitWeb': 'Open Pre-filled GitHub Issue',
    'quickPortal.modal.openInBrowser': 'Open Pre-filled GitHub Web',
    'quickPortal.modal.xChannelBtn': 'Request on X (@nan_elvis)',
    'quickPortal.modal.xOpenedHint': 'Opened X (@nan_elvis) so you can post or reply with your request',
    'quickPortal.modal.submitting': 'Sending to GitHub...',
    'quickPortal.modal.issueSuccessTitle': 'Sent successfully #{num}',
    'quickPortal.modal.prSuccessTitle': 'PR created successfully #{num}',
    'quickPortal.modal.openCreated': 'View on GitHub',
    'quickPortal.modal.submitAnother': 'Submit Another',
    'quickPortal.modal.prHeadLabel': 'Your Fork & Branch',
    'quickPortal.modal.prHeadPlaceholder': 'e.g. yourname:feat/my-feature',
    'quickPortal.modal.prBaseLabel': 'Target base',
    'quickPortal.modal.prTitleLabel': 'PR Title',
    'quickPortal.modal.prTitlePlaceholder': 'e.g. feat(ui): add inline community composer',
    'quickPortal.modal.prBodyLabel': 'Changes & Verification',
    'quickPortal.modal.prBodyPlaceholder': 'Describe key changes, scope, and local verification results',
    'quickPortal.modal.prChecklistHint': 'Automatically append .github/pull_request_template.md task checklist (- [x])',
    'quickPortal.modal.prSubmitDirect': 'Create PR in App',
    'quickPortal.modal.prSubmitWeb': 'Open Pre-filled PR Compare',
    'quickPortal.modal.prWebCompareLink': 'Open Compare in Browser',
    'quickPortal.modal.aiHelperHeading': 'No code yet? Let AI build and prepare a compliant PR',
    'quickPortal.modal.copyAiCodePrompt': 'Copy AI Code & PR Prompt',
    'quickPortal.modal.viewContributing': 'View CONTRIBUTING Guide',
    'quickPortal.modal.errTitleRange': 'Title must be between 3 and 200 characters',
    'quickPortal.modal.errBodyRange': 'Description must be between 3 and 15,000 characters',
    'quickPortal.modal.errHeadFormat': 'Enter a valid fork and branch like yourname:feat/my-feature',
    'quickPortal.modal.errDirectFallback': 'Direct submit did not succeed. Your text is preserved; click Open in Browser to continue',
    'quickPortal.modal.webOpenedHint': 'Opened GitHub submission page with your draft pre-filled',
    'quickPortal.modal.tokenCleared': 'Cleared locally saved GitHub Token'
  });

  const SENSITIVE_LEAK_RE = /(?:[A-Za-z]:\\|\/(?:Users|home|var|etc|mnt|Volumes)\/|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{8,})/i;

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

  function sanitizeRuntimeMeta(meta = {}) {
    const src = (meta && typeof meta === 'object') ? meta : {};
    return {
      version: sanitizeVersion(src.version),
      runtimeMode: sanitizeRuntimeMode(src.runtimeMode),
      platform: normalizePlatformName(src.platform)
    };
  }

  function formatRuntimeMetaCompact(meta = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    return `v${clean.version} | ${clean.runtimeMode} | ${clean.platform}`;
  }

  function formatQuickIssueTitle(rawTitle, category = 'feedback') {
    const cleaned = String(rawTitle || '').replace(/[\r\n\0]+/g, ' ').trim();
    if (!cleaned) return '';
    if (/^\[[^\]\r\n]{1,24}\]\s*/.test(cleaned)) return cleaned.slice(0, TITLE_MAX_LEN);
    const catKey = Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY_PREFIX, String(category || '').toLowerCase())
      ? String(category).toLowerCase()
      : 'feedback';
    return `${ISSUE_CATEGORY_PREFIX[catKey]} ${cleaned}`.slice(0, TITLE_MAX_LEN);
  }

  function validatePrHeadSpec(rawHead) {
    const trimmed = String(rawHead || '').trim();
    if (!trimmed || trimmed.length > 160) return { ok: false, head: '' };
    if (trimmed.startsWith('-') || trimmed.includes('..') || /[\s\r\n\0`$|;&<>'"\\]/.test(trimmed)) {
      return { ok: false, head: '' };
    }
    if (!SAFE_PR_HEAD_RE.test(trimmed)) return { ok: false, head: '' };
    const idx = trimmed.indexOf(':');
    const owner = trimmed.slice(0, idx);
    const branch = trimmed.slice(idx + 1);
    if (!owner || !branch || owner.startsWith('-') || owner.endsWith('-') || branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/') || branch.includes('//')) {
      return { ok: false, head: '' };
    }
    return { ok: true, head: trimmed, owner, branch };
  }

  function validatePrBaseSpec(rawBase = 'main') {
    const trimmed = String(rawBase === undefined || rawBase === null || rawBase === '' ? 'main' : rawBase).trim();
    if (!trimmed || trimmed.length > 80 || trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('..') || trimmed.includes('//')) {
      return { ok: false, base: 'main' };
    }
    if (!SAFE_PR_BASE_RE.test(trimmed)) return { ok: false, base: 'main' };
    return { ok: true, base: trimmed };
  }

  function ensurePrChecklist(body, checklistConfirmed = true) {
    const trimmed = String(body || '').trim();
    if (CHECKLIST_ITEM_RE.test(trimmed)) return trimmed;
    const mark = checklistConfirmed === false ? ' ' : 'x';
    const block = [
      '## Checklist',
      '',
      ...PR_DEFAULT_CHECKLIST_LINES.map((line) => `- [${mark}] ${line}`)
    ].join('\n');
    return trimmed ? `${trimmed}\n\n${block}` : block;
  }

  function buildQuickIssueEnvHeader(meta = {}, opts = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    const heading = tr(opts.t, 'quickPortal.issueBodyHeading');
    const safeHeading = SENSITIVE_LEAK_RE.test(heading) ? FALLBACK_EN_MAP['quickPortal.issueBodyHeading'] : heading;
    return `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n${safeHeading}\n\n`;
  }

  function buildQuickIssueUrl(meta = {}, opts = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    const userTitle = typeof opts.title === 'string' && opts.title.trim()
      ? formatQuickIssueTitle(opts.title, opts.category || 'feedback')
      : '';
    const userBody = typeof opts.body === 'string' ? opts.body.trim() : '';

    let bodyText;
    if (userBody) {
      const envLine = `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n_Environment: v${clean.version} | ${clean.runtimeMode} | ${clean.platform}_`;
      bodyText = userBody.includes(`v${clean.version} | ${clean.runtimeMode} | ${clean.platform}`)
        ? userBody
        : `${userBody}\n\n---\n${envLine}`;
    } else {
      bodyText = buildQuickIssueEnvHeader(clean, opts);
    }
    return `${ISSUE_NEW_URL}?title=${encodeURIComponent(userTitle)}&body=${encodeURIComponent(bodyText)}`;
  }

  function buildQuickPrComparePrefillUrl(opts = {}) {
    const headRaw = typeof opts.head === 'string' ? opts.head.trim() : '';
    const headValid = validatePrHeadSpec(headRaw);
    const baseValid = validatePrBaseSpec(opts.base || 'main');
    const safeBase = baseValid.ok ? baseValid.base : 'main';
    const title = typeof opts.title === 'string' ? opts.title.replace(/[\r\n\0]+/g, ' ').trim().slice(0, TITLE_MAX_LEN) : '';
    const rawBody = typeof opts.body === 'string' ? opts.body.trim() : '';
    const cleanMeta = sanitizeRuntimeMeta(opts.runtimeMeta || {});

    let finalBody = rawBody;
    if (finalBody) {
      finalBody = ensurePrChecklist(finalBody, opts.checklistConfirmed !== false);
      const compactTag = formatRuntimeMetaCompact(cleanMeta);
      if (!finalBody.includes(compactTag)) {
        finalBody = `${finalBody}\n\n---\n<!-- Environment: Antigravity Context Viewer v${cleanMeta.version} | Mode: ${cleanMeta.runtimeMode} | Platform: ${cleanMeta.platform} -->`;
      }
    }

    const basePath = headValid.ok
      ? `${PR_COMPARE_URL}/${encodeURIComponent(safeBase)}...${encodeURIComponent(headValid.head)}`
      : PR_COMPARE_URL;
    const params = [`expand=1`];
    if (title) params.push(`title=${encodeURIComponent(title)}`);
    if (finalBody) params.push(`body=${encodeURIComponent(finalBody)}`);
    return `${basePath}?${params.join('&')}`;
  }

  function buildQuickPrUrl(target = 'contributing') {
    if (target === 'compare') return PR_COMPARE_URL;
    if (target === 'pulls') return `${REPO_BASE_URL}/pulls`;
    return PR_CONTRIBUTING_URL;
  }

  function buildGuestbookUrl() {
    return GUESTBOOK_ISSUE_URL;
  }

  function buildAuthorXRequestUrl(opts = {}) {
    const src = (opts && typeof opts === 'object') ? opts : {};
    const rawTitle = String(src.title || '').replace(/[\r\n\0]+/g, ' ').trim();
    const rawBody = String(src.body || '').replace(/[\r\n\0]+/g, ' ').trim();
    const rawParts = [rawTitle, rawBody].filter(Boolean);
    if (!rawParts.length) {
      return AUTHOR_X_URL;
    }
    const sanitized = rawParts
      .join(' - ')
      .replace(/(?:[A-Za-z]:\\[^\s]+|\/(?:Users|home|var|etc|mnt|Volumes)\/[^\s]+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|Bearer\s+[A-Za-z0-9._-]+|sk-[A-Za-z0-9]+)/gi, '[redacted]')
      .replace(/\s+/g, ' ')
      .trim();
    if (!sanitized) {
      return AUTHOR_X_URL;
    }
    const maxSummaryLen = 210;
    const summary = sanitized.length > maxSummaryLen
      ? `${sanitized.slice(0, maxSummaryLen - 3).trimEnd()}...`
      : sanitized;
    const tweetText = `${AUTHOR_X_HANDLE} ${summary}`;
    return `${AUTHOR_X_INTENT_URL}?text=${encodeURIComponent(tweetText)}`;
  }

  function buildAiPrPrompt(meta = {}, opts = {}) {
    const clean = sanitizeRuntimeMeta(meta);
    let prompt = tr(opts.t, 'quickPortal.aiPrPrompt', {
      repoUrl: REPO_BASE_URL,
      version: clean.version,
      runtimeMode: clean.runtimeMode,
      platform: clean.platform
    });
    const featureTitle = typeof opts.featureTitle === 'string' ? opts.featureTitle.replace(/[\r\n]+/g, ' ').trim() : '';
    if (featureTitle) {
      const replaced = prompt.replace(/\[[^\]\n]{4,120}\]/, featureTitle);
      prompt = replaced !== prompt ? replaced : `${prompt}\n\nTarget feature: ${featureTitle}`;
    }
    return prompt;
  }

  function isSafeHttpsUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'https:') return false;
      if (u.hostname === 'github.com') {
        const p = u.pathname.replace(/\/+$/, '');
        return (
          p === '/elvisc06/antigravity-context-viewer'
          || p.startsWith('/elvisc06/antigravity-context-viewer/')
          || p === '/elviscjn-cjn/antigravity-context-viewer'
          || p.startsWith('/elviscjn-cjn/antigravity-context-viewer/')
          || p === '/login/device'
        );
      }
      if (u.hostname === 'x.com') {
        const p = u.pathname.replace(/\/+$/, '');
        if (p === '/nan_elvis' || p.startsWith('/nan_elvis/')) return true;
        if (p === '/intent/tweet') {
          return /@nan_elvis\b/i.test(String(u.searchParams.get('text') || ''));
        }
        return false;
      }
      return false;
    } catch {
      return false;
    }
  }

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

  function createIconSvgEl(doc, kind, size = 13) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    const ns = 'http://www.w3.org/2000/svg';
    const px = String(Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 13);
    const mkSvg = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag));
    const svg = mkSvg('svg');
    svg.setAttribute('class', 'acv-qp-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('aria-hidden', 'true');

    if (kind === 'x') {
      svg.setAttribute('fill', 'currentColor');
      svg.setAttribute('stroke', 'none');
      const p = mkSvg('path');
      p.setAttribute('d', 'M12.6 1.5h2.2l-4.8 5.5 5.6 7.5h-4.4L7.7 10l-3.9 4.5H1.6l5.1-5.9L1.3 1.5h4.5l3.1 4.1 3.7-4.1zm-.8 11.7h1.2L5.1 2.7H3.8l8 10.5z');
      svg.appendChild(p);
      return svg;
    }

    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.45');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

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
    if (kind === 'key') {
      const c = mkSvg('circle');
      c.setAttribute('cx', '5.3');
      c.setAttribute('cy', '8');
      c.setAttribute('r', '2.8');
      const p = mkSvg('path');
      p.setAttribute('d', 'M8.1 8h6.1M12 8v2.2M14.2 8v1.6');
      svg.appendChild(c);
      svg.appendChild(p);
      return svg;
    }
    if (kind === 'globe') {
      const c = mkSvg('circle');
      c.setAttribute('cx', '8');
      c.setAttribute('cy', '8');
      c.setAttribute('r', '5.8');
      const p = mkSvg('path');
      p.setAttribute('d', 'M2.4 8h11.2M8 2.2c1.8 1.6 2.6 3.6 2.6 5.8S9.8 12.2 8 13.8C6.2 12.2 5.4 10.2 5.4 8S6.2 3.8 8 2.2z');
      svg.appendChild(c);
      svg.appendChild(p);
      return svg;
    }
    if (kind === 'copy') {
      const r = mkSvg('rect');
      r.setAttribute('x', '5.2');
      r.setAttribute('y', '4.8');
      r.setAttribute('width', '8');
      r.setAttribute('height', '8.6');
      r.setAttribute('rx', '1.4');
      const p = mkSvg('path');
      p.setAttribute('d', 'M3.4 10.6h-.6a1.2 1.2 0 0 1-1.2-1.2V3.6a1.2 1.2 0 0 1 1.2-1.2h5.8a1.2 1.2 0 0 1 1.2 1.2v.6');
      svg.appendChild(r);
      svg.appendChild(p);
      return svg;
    }
    if (kind === 'external') {
      const p = mkSvg('path');
      p.setAttribute('d', 'M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12.5 9.2v3a1.3 1.3 0 0 1-1.3 1.3H3.8a1.3 1.3 0 0 1-1.3-1.3V4.8a1.3 1.3 0 0 1 1.3-1.3h3');
      svg.appendChild(p);
      return svg;
    }
    if (kind === 'check') {
      const p = mkSvg('path');
      p.setAttribute('d', 'M3.2 8.4 6.5 11.6 13 4.8');
      svg.appendChild(p);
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
  min-height: 24px;
  max-height: 24px;
  padding: 0 7px;
  margin: 0;
  border-radius: 6px;
  border: 1px solid var(--ag-border-subtle, rgba(255, 255, 255, 0.13));
  background: var(--ag-surface-hover, rgba(255, 255, 255, 0.045));
  color: var(--ag-text-secondary, #d4d4d8);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 22px;
  white-space: nowrap;
  flex-shrink: 0;
  box-sizing: border-box;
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
  padding: 0 6px;
}

#dock-aux-context-bar[data-aux-bar-density="compact"] .acv-qp-label-full,
#dock-aux-context-bar[data-aux-bar-density="tight"] .acv-qp-label-full {
  display: none !important;
}
#dock-aux-context-bar[data-aux-bar-density="compact"] .acv-qp-label-short,
#dock-aux-context-bar[data-aux-bar-density="tight"] .acv-qp-label-short {
  display: inline !important;
}
#dock-aux-context-bar[data-aux-bar-density="compact"] .acv-qp-pill {
  padding: 0 6px;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .acv-qp-pill {
  padding: 0 5px;
  gap: 3px;
}
#dock-aux-context-bar[data-aux-bar-density="tight"] .acv-qp-icon {
  width: 11px;
  height: 11px;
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

/* === 原生内嵌 Issue / PR 提交工作台模态框 (acv-quick-submit-modal)：纯正深碳 / 清爽纯白原生体系 === */
.acv-qsm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  background: rgba(9, 9, 11, 0.62);
  font-family: var(--ag-host-font-family, var(--ag-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif));
  --acv-qsm-bg: var(--ag-panel-card, #18181b);
  --acv-qsm-surface: rgba(255, 255, 255, 0.035);
  --acv-qsm-surface-hover: rgba(255, 255, 255, 0.075);
  --acv-qsm-border: rgba(255, 255, 255, 0.09);
  --acv-qsm-text: var(--ag-text-primary, #f4f4f5);
  --acv-qsm-muted: var(--ag-text-secondary, #a1a1aa);
  --acv-qsm-input-bg: rgba(255, 255, 255, 0.035);
  --acv-qsm-input-border: rgba(255, 255, 255, 0.09);
  --acv-qsm-input-focus: rgba(255, 255, 255, 0.24);
  --acv-qsm-seg-track-bg: rgba(255, 255, 255, 0.045);
  --acv-qsm-seg-hover-bg: rgba(255, 255, 255, 0.065);
  --acv-qsm-seg-active-bg: rgba(255, 255, 255, 0.11);
  --acv-qsm-seg-active-border: rgba(255, 255, 255, 0.10);
  --acv-qsm-seg-active-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  --acv-qsm-primary-bg: #ececef;
  --acv-qsm-primary-hover: #ffffff;
  --acv-qsm-primary-fg: #141417;
  --acv-qsm-primary-border: rgba(255, 255, 255, 0.18);
  --acv-qsm-btn-bg: rgba(255, 255, 255, 0.04);
  --acv-qsm-btn-border: rgba(255, 255, 255, 0.10);
  --acv-qsm-btn-hover: rgba(255, 255, 255, 0.08);
  --acv-qsm-btn-hover-border: rgba(255, 255, 255, 0.18);
  --acv-qsm-chk-bg: rgba(255, 255, 255, 0.025);
  --acv-qsm-chk-border: rgba(255, 255, 255, 0.24);
  --acv-qsm-chk-hover-border: rgba(255, 255, 255, 0.42);
  --acv-qsm-chk-checked-bg: #ececef;
  --acv-qsm-chk-checked-border: #ececef;
  --acv-qsm-chk-tick-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23141417' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
  --acv-qsm-dot-ready: #22c55e;
  --acv-qsm-dot-ready-ring: rgba(34, 197, 94, 0.18);
  --acv-qsm-dot-fallback: #a1a1aa;
  --acv-qsm-dot-checking: #71717a;
  --acv-qsm-ok-bg: rgba(255, 255, 255, 0.04);
  --acv-qsm-ok-border: rgba(34, 197, 94, 0.32);
  --acv-qsm-ok-text: #d1fae5;
  --acv-qsm-info-bg: rgba(255, 255, 255, 0.045);
  --acv-qsm-info-border: rgba(255, 255, 255, 0.14);
  --acv-qsm-info-text: #e4e4e7;
  --acv-qsm-err-bg: rgba(239, 68, 68, 0.10);
  --acv-qsm-err-border: rgba(248, 113, 113, 0.34);
  --acv-qsm-err-text: #fecaca;
  --acv-qsm-scrollbar-thumb: rgba(255, 255, 255, 0.16);
  --acv-qsm-scrollbar-thumb-hover: rgba(255, 255, 255, 0.26);
  --acv-qsm-resizer-grip: rgba(255, 255, 255, 0.16);
}

.acv-qsm-backdrop[hidden] {
  display: none !important;
}

.acv-qsm-card {
  width: min(552px, calc(100vw - 24px));
  max-height: min(88vh, 720px);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-bg);
  color: var(--acv-qsm-text);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.24);
  overflow: hidden;
  box-sizing: border-box;
}

.acv-qsm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 16px 11px;
  border-bottom: 1px solid var(--acv-qsm-border);
  user-select: none;
  -webkit-user-select: none;
}

.acv-qsm-title-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.acv-qsm-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--acv-qsm-text);
}

.acv-qsm-close {
  appearance: none;
  -webkit-appearance: none;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--acv-qsm-muted);
  font-size: 16px;
  font-weight: 400;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.acv-qsm-close:hover,
.acv-qsm-close:focus-visible {
  background: var(--acv-qsm-btn-hover);
  border-color: var(--acv-qsm-border);
  color: var(--acv-qsm-text);
  outline: none;
}

/* 顶部 [提意见 · Issue | 加功能 · PR] 紧凑单槽磁吸分段滑块轨道 */
.acv-qsm-tabs-bar {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 32px;
  margin: 11px 16px 0;
  padding: 3px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-seg-track-bg);
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
  --ag-seg-hover-bg: var(--acv-qsm-seg-hover-bg);
  --ag-seg-active-bg: var(--acv-qsm-seg-active-bg);
  --ag-seg-active-border: var(--acv-qsm-seg-active-border);
  --ag-seg-active-shadow: var(--acv-qsm-seg-active-shadow);
  --ag-seg-hover-bg-light: var(--acv-qsm-seg-hover-bg);
  --ag-seg-active-bg-light: var(--acv-qsm-seg-active-bg);
  --ag-seg-active-border-light: var(--acv-qsm-seg-active-border);
  --ag-seg-active-shadow-light: var(--acv-qsm-seg-active-shadow);
}

.acv-qsm-tab {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  z-index: 2;
  flex: 1 1 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  padding: 0 12px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--acv-qsm-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: color 0.14s ease, background-color 0.14s ease, border-color 0.14s ease;
}

.acv-qsm-tab:hover {
  color: var(--acv-qsm-text);
}

.acv-qsm-tab.is-active {
  background: var(--acv-qsm-seg-active-bg);
  border-color: var(--acv-qsm-seg-active-border);
  color: var(--acv-qsm-text);
  box-shadow: var(--acv-qsm-seg-active-shadow);
}

/* 自包含磁吸滑块底块规则（兼容独立挂载与宿主 Light DOM） */
.acv-qsm-backdrop [data-ag-magnetic-seg="true"] {
  position: relative;
  isolation: isolate;
}

.acv-qsm-backdrop [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
.acv-qsm-backdrop [data-ag-magnetic-active="true"] > .ag-seg-active-pill {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  border-radius: 6px;
  pointer-events: none;
  box-sizing: border-box;
  opacity: 0;
  transform: translate3d(0, 0, 0);
  will-change: transform, opacity;
}

.acv-qsm-backdrop [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill {
  z-index: 0;
  background: var(--acv-qsm-seg-hover-bg);
  transition: transform 135ms cubic-bezier(0.22, 1, 0.36, 1), opacity 135ms cubic-bezier(0.22, 1, 0.36, 1);
}

.acv-qsm-backdrop [data-ag-magnetic-active="true"] > .ag-seg-active-pill {
  z-index: 1;
  background: var(--acv-qsm-seg-active-bg);
  border: 1px solid var(--acv-qsm-seg-active-border);
  box-shadow: var(--acv-qsm-seg-active-shadow);
  transition: transform 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.acv-qsm-backdrop [data-ag-magnetic-active="true"][data-glider-ready="true"] > button.is-active,
.acv-qsm-backdrop [data-ag-magnetic-active="true"][data-glider-ready="true"] > [role="tab"][aria-selected="true"],
.acv-qsm-backdrop [data-ag-magnetic-active="true"][data-glider-ready="true"] > [role="tab"].is-active {
  background: transparent !important;
  background-color: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}

.acv-qsm-body-scroll {
  padding: 12px 16px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 11px;
  scrollbar-width: thin;
  scrollbar-color: var(--acv-qsm-scrollbar-thumb) transparent;
}

.acv-qsm-body-scroll::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.acv-qsm-body-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.acv-qsm-body-scroll::-webkit-scrollbar-thumb {
  background: var(--acv-qsm-scrollbar-thumb);
  border-radius: 999px;
}

.acv-qsm-body-scroll::-webkit-scrollbar-thumb:hover {
  background: var(--acv-qsm-scrollbar-thumb-hover);
}

/* 状态横幅：精致克制中性微边卡片 + 左侧 6px 状态圆点（零大面积墨绿底） */
.acv-qsm-status-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.4;
  color: var(--acv-qsm-muted);
}

.acv-qsm-status-lead {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}

.acv-qsm-status-dot {
  width: 6px;
  height: 6px;
  min-width: 6px;
  min-height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--acv-qsm-dot-checking);
  transition: background-color 140ms ease, box-shadow 140ms ease;
}

.acv-qsm-status-row[data-tone="ready"] {
  border-color: var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  color: var(--acv-qsm-text);
}

.acv-qsm-status-row[data-tone="ready"] .acv-qsm-status-dot {
  background: var(--acv-qsm-dot-ready);
  box-shadow: 0 0 0 2px var(--acv-qsm-dot-ready-ring);
}

.acv-qsm-status-row[data-tone="fallback"] {
  border-color: var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  color: var(--acv-qsm-muted);
}

.acv-qsm-status-row[data-tone="fallback"] .acv-qsm-status-dot {
  background: var(--acv-qsm-dot-fallback);
}

.acv-qsm-status-text {
  min-width: 0;
  flex: 1 1 auto;
}

.acv-qsm-recheck-btn {
  appearance: none;
  -webkit-appearance: none;
  flex-shrink: 0;
  height: 23px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--acv-qsm-btn-border);
  background: var(--acv-qsm-btn-bg);
  color: var(--acv-qsm-muted);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.acv-qsm-recheck-btn:hover {
  background: var(--acv-qsm-btn-hover);
  border-color: var(--acv-qsm-btn-hover-border);
  color: var(--acv-qsm-text);
}

.acv-qsm-status-ops {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.acv-qsm-browser-auth-cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.acv-qsm-browser-auth-cta[hidden] {
  display: none !important;
}

.acv-qsm-browser-auth-btn {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 34px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-btn-hover-border);
  background: var(--acv-qsm-btn-bg);
  color: var(--acv-qsm-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: border-color 0.14s ease, background-color 0.14s ease, opacity 0.14s ease;
}

.acv-qsm-browser-auth-btn:hover {
  background: var(--acv-qsm-btn-hover);
  border-color: var(--acv-qsm-input-focus);
}

.acv-qsm-browser-auth-btn:disabled {
  opacity: 0.56;
  cursor: wait;
}

.acv-qsm-auth-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border-radius: 9px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  color: var(--acv-qsm-text);
}

.acv-qsm-auth-card[hidden] {
  display: none !important;
}

.acv-qsm-auth-card-title {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--acv-qsm-text);
  line-height: 1.4;
}

.acv-qsm-auth-code-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.acv-qsm-auth-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 19px;
  font-weight: 500;
  letter-spacing: 0.14em;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-btn-hover-border);
  background: var(--acv-qsm-bg);
  color: var(--acv-qsm-text);
  user-select: all;
}

.acv-qsm-auth-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.acv-qsm-auth-card-status {
  font-size: 11px;
  color: var(--acv-qsm-muted);
  line-height: 1.4;
}

.acv-qsm-token-box {
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  padding: 7px 11px;
}

.acv-qsm-token-toggle {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--acv-qsm-muted);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  user-select: none;
  -webkit-user-select: none;
}

.acv-qsm-token-toggle:hover {
  color: var(--acv-qsm-text);
}

.acv-qsm-token-panel {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.acv-qsm-token-panel[hidden] {
  display: none !important;
}

.acv-qsm-token-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

/* 原生级定制圆角复选框：彻底消灭浏览器默认亮蓝方块与点击文字误选高亮 */
.acv-qsm-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.4;
  color: var(--acv-qsm-muted);
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: color 140ms ease;
}

.acv-qsm-checkbox-label:hover {
  color: var(--acv-qsm-text);
}

.acv-qsm-backdrop input[type="checkbox"],
.acv-qsm-checkbox {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  min-width: 15px;
  min-height: 15px;
  margin: 0;
  padding: 0;
  border-radius: 4px;
  border: 1px solid var(--acv-qsm-chk-border);
  background-color: var(--acv-qsm-chk-bg);
  display: inline-grid;
  place-content: center;
  flex-shrink: 0;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  box-sizing: border-box;
  vertical-align: middle;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}

.acv-qsm-backdrop input[type="checkbox"]:hover:not(:disabled),
.acv-qsm-checkbox:hover:not(:disabled) {
  border-color: var(--acv-qsm-chk-hover-border);
}

.acv-qsm-backdrop input[type="checkbox"]:checked,
.acv-qsm-checkbox:checked {
  background-color: var(--acv-qsm-chk-checked-bg);
  border-color: var(--acv-qsm-chk-checked-border);
  background-image: var(--acv-qsm-chk-tick-svg);
  background-repeat: no-repeat;
  background-position: center;
  background-size: 10.5px 10.5px;
}

.acv-qsm-backdrop input[type="checkbox"]:focus-visible,
.acv-qsm-checkbox:focus-visible {
  outline: 2px solid var(--acv-qsm-input-focus);
  outline-offset: 2px;
}

.acv-qsm-backdrop input[type="checkbox"]:disabled,
.acv-qsm-checkbox:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.acv-qsm-mini-link {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--acv-qsm-btn-border);
  background: var(--acv-qsm-btn-bg);
  color: var(--acv-qsm-muted);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.acv-qsm-mini-link:hover {
  color: var(--acv-qsm-text);
  background: var(--acv-qsm-btn-hover);
  border-color: var(--acv-qsm-btn-hover-border);
}

.acv-qsm-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.acv-qsm-panel[hidden] {
  display: none !important;
}

/* Issue 分类单槽磁吸胶囊条 */
.acv-qsm-seg-group {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 2px;
  height: 30px;
  padding: 3px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-seg-track-bg);
  box-sizing: border-box;
  flex-wrap: nowrap;
  max-width: 100%;
  user-select: none;
  -webkit-user-select: none;
  --ag-seg-hover-bg: var(--acv-qsm-seg-hover-bg);
  --ag-seg-active-bg: var(--acv-qsm-seg-active-bg);
  --ag-seg-active-border: var(--acv-qsm-seg-active-border);
  --ag-seg-active-shadow: var(--acv-qsm-seg-active-shadow);
}

.acv-qsm-seg-btn {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  z-index: 2;
  height: 100%;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--acv-qsm-muted);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.acv-qsm-seg-btn:hover {
  color: var(--acv-qsm-text);
}

.acv-qsm-seg-btn.is-active {
  border-color: var(--acv-qsm-seg-active-border);
  background: var(--acv-qsm-seg-active-bg);
  color: var(--acv-qsm-text);
  box-shadow: var(--acv-qsm-seg-active-shadow);
}

.acv-qsm-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.acv-qsm-field-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 118px;
  gap: 8px;
}

@media (max-width: 460px) {
  .acv-qsm-field-row {
    grid-template-columns: minmax(0, 1fr);
  }
}

.acv-qsm-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--acv-qsm-muted);
  user-select: none;
  -webkit-user-select: none;
}

.acv-qsm-input,
.acv-qsm-textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-input-border);
  background: var(--acv-qsm-input-bg);
  color: var(--acv-qsm-text);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.48;
  padding: 7px 10px;
  outline: none;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.acv-qsm-input::placeholder,
.acv-qsm-textarea::placeholder {
  color: var(--acv-qsm-muted);
  opacity: 0.72;
}

.acv-qsm-textarea {
  min-height: 104px;
  resize: vertical;
  scrollbar-width: thin;
  scrollbar-color: var(--acv-qsm-scrollbar-thumb) transparent;
}

.acv-qsm-textarea::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.acv-qsm-textarea::-webkit-scrollbar-track,
.acv-qsm-textarea::-webkit-scrollbar-corner {
  background: transparent;
}

.acv-qsm-textarea::-webkit-scrollbar-thumb {
  background: var(--acv-qsm-scrollbar-thumb);
  border-radius: 999px;
}

.acv-qsm-textarea::-webkit-scrollbar-thumb:hover {
  background: var(--acv-qsm-scrollbar-thumb-hover);
}

.acv-qsm-textarea::-webkit-resizer {
  background-color: transparent;
  background-image: linear-gradient(
    135deg,
    transparent 62%,
    var(--acv-qsm-resizer-grip) 62%,
    var(--acv-qsm-resizer-grip) 69%,
    transparent 69%,
    transparent 79%,
    var(--acv-qsm-resizer-grip) 79%,
    var(--acv-qsm-resizer-grip) 86%,
    transparent 86%
  );
}

.acv-qsm-input:focus,
.acv-qsm-textarea:focus {
  outline: none;
  box-shadow: none;
  border-color: var(--acv-qsm-input-focus);
}

.acv-qsm-env-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border-radius: 7px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  color: var(--acv-qsm-muted);
  font-size: 11px;
  font-weight: 400;
  align-self: flex-start;
}

.acv-qsm-alert {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.45;
}

.acv-qsm-alert[hidden] {
  display: none !important;
}

.acv-qsm-alert.is-error {
  border: 1px solid var(--acv-qsm-err-border);
  background: var(--acv-qsm-err-bg);
  color: var(--acv-qsm-err-text);
}

.acv-qsm-alert.is-info {
  border: 1px solid var(--acv-qsm-info-border);
  background: var(--acv-qsm-info-bg);
  color: var(--acv-qsm-info-text);
}

.acv-qsm-success {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-ok-border);
  background: var(--acv-qsm-ok-bg);
  color: var(--acv-qsm-ok-text);
  font-size: 12px;
  font-weight: 500;
}

.acv-qsm-success[hidden] {
  display: none !important;
}

.acv-qsm-success-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* 三渠道操作栏：高对比原生实心主按钮 + 同高 8px 圆角克制中性微边次按钮 */
.acv-qsm-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.acv-qsm-btn-primary,
.acv-qsm-btn-primary.is-pr {
  appearance: none;
  -webkit-appearance: none;
  flex: 1.25 1 172px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-primary-border);
  background: var(--acv-qsm-primary-bg);
  color: var(--acv-qsm-primary-fg);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}

.acv-qsm-btn-primary:hover:not(:disabled),
.acv-qsm-btn-primary.is-pr:hover:not(:disabled) {
  background: var(--acv-qsm-primary-hover);
}

.acv-qsm-btn-primary:disabled {
  opacity: 0.56;
  cursor: wait;
}

.acv-qsm-btn-secondary,
.acv-qsm-btn-x {
  appearance: none;
  -webkit-appearance: none;
  flex: 1 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-btn-border);
  background: var(--acv-qsm-btn-bg);
  color: var(--acv-qsm-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.acv-qsm-btn-secondary:hover,
.acv-qsm-btn-x:hover {
  background: var(--acv-qsm-btn-hover);
  border-color: var(--acv-qsm-btn-hover-border);
}

.acv-qsm-ai-box {
  margin-top: 4px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-border);
  background: var(--acv-qsm-surface);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.acv-qsm-ai-heading {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--acv-qsm-muted);
  user-select: none;
  -webkit-user-select: none;
}

.acv-qsm-ai-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.acv-qsm-ai-btn {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--acv-qsm-btn-border);
  background: var(--acv-qsm-btn-bg);
  color: var(--acv-qsm-text);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.acv-qsm-ai-btn:hover {
  border-color: var(--acv-qsm-btn-hover-border);
  background: var(--acv-qsm-btn-hover);
}

.acv-qsm-ai-btn.is-copied {
  border-color: var(--acv-qsm-ok-border);
  background: var(--acv-qsm-ok-bg);
  color: var(--acv-qsm-ok-text);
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
  background: #fafafa;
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

.acv-qsm-backdrop[data-theme="light"],
[data-theme="light"] .acv-qsm-backdrop,
[data-ag-theme="light"] .acv-qsm-backdrop {
  background: rgba(9, 9, 11, 0.28);
  --acv-qsm-bg: #ffffff;
  --acv-qsm-surface: #f4f4f5;
  --acv-qsm-surface-hover: rgba(0, 0, 0, 0.06);
  --acv-qsm-border: rgba(0, 0, 0, 0.10);
  --acv-qsm-text: #18181b;
  --acv-qsm-muted: #52525b;
  --acv-qsm-input-bg: #f4f4f5;
  --acv-qsm-input-border: rgba(0, 0, 0, 0.10);
  --acv-qsm-input-focus: rgba(0, 0, 0, 0.26);
  --acv-qsm-seg-track-bg: #f4f4f5;
  --acv-qsm-seg-hover-bg: rgba(0, 0, 0, 0.048);
  --acv-qsm-seg-active-bg: #ffffff;
  --acv-qsm-seg-active-border: rgba(0, 0, 0, 0.09);
  --acv-qsm-seg-active-shadow: 0 1px 2px rgba(0, 0, 0, 0.07);
  --acv-qsm-primary-bg: #18181b;
  --acv-qsm-primary-hover: #27272a;
  --acv-qsm-primary-fg: #fafafa;
  --acv-qsm-primary-border: #18181b;
  --acv-qsm-btn-bg: rgba(0, 0, 0, 0.03);
  --acv-qsm-btn-border: rgba(0, 0, 0, 0.10);
  --acv-qsm-btn-hover: rgba(0, 0, 0, 0.065);
  --acv-qsm-btn-hover-border: rgba(0, 0, 0, 0.18);
  --acv-qsm-chk-bg: #ffffff;
  --acv-qsm-chk-border: rgba(0, 0, 0, 0.26);
  --acv-qsm-chk-hover-border: rgba(0, 0, 0, 0.44);
  --acv-qsm-chk-checked-bg: #18181b;
  --acv-qsm-chk-checked-border: #18181b;
  --acv-qsm-chk-tick-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
  --acv-qsm-dot-ready: #16a34a;
  --acv-qsm-dot-ready-ring: rgba(22, 163, 74, 0.18);
  --acv-qsm-dot-fallback: #71717a;
  --acv-qsm-dot-checking: #a1a1aa;
  --acv-qsm-ok-bg: #f4f4f5;
  --acv-qsm-ok-border: rgba(22, 163, 74, 0.34);
  --acv-qsm-ok-text: #166534;
  --acv-qsm-info-bg: #f4f4f5;
  --acv-qsm-info-border: rgba(0, 0, 0, 0.12);
  --acv-qsm-info-text: #27272a;
  --acv-qsm-err-bg: rgba(220, 38, 38, 0.07);
  --acv-qsm-err-border: rgba(220, 38, 38, 0.30);
  --acv-qsm-err-text: #b91c1c;
  --acv-qsm-scrollbar-thumb: rgba(0, 0, 0, 0.18);
  --acv-qsm-scrollbar-thumb-hover: rgba(0, 0, 0, 0.28);
  --acv-qsm-resizer-grip: rgba(0, 0, 0, 0.20);
}
`;
  }

  function resolveMagneticSegmentedGlider() {
    if (typeof globalThis !== 'undefined' && typeof globalThis.attachMagneticSegmentedGlider === 'function') {
      return globalThis.attachMagneticSegmentedGlider;
    }
    if (typeof window !== 'undefined' && typeof window.attachMagneticSegmentedGlider === 'function') {
      return window.attachMagneticSegmentedGlider;
    }
    if (typeof require === 'function') {
      try {
        const fb = require('./ui-feedback.js');
        if (fb && typeof fb.attachMagneticSegmentedGlider === 'function') {
          return fb.attachMagneticSegmentedGlider;
        }
      } catch { }
    }
    return null;
  }

  function ensureQuickPortalDocumentStyle(doc, mountRoot) {
    if (!doc || typeof doc.createElement !== 'function') return;
    const styleId = 'acv-quick-issue-pr-portal-doc-style';
    try {
      const isShadowMount = Boolean(mountRoot && mountRoot.nodeType === 11 && typeof mountRoot.appendChild === 'function');
      if (isShadowMount) {
        const existingInShadow = typeof mountRoot.getElementById === 'function'
          ? mountRoot.getElementById(styleId)
          : mountRoot.querySelector?.(`#${styleId}`);
        if (!existingInShadow) {
          const st = doc.createElement('style');
          st.id = styleId;
          st.textContent = buildQuickPortalCss();
          mountRoot.appendChild(st);
        }
        return;
      }
      if (doc.head && typeof doc.head.appendChild === 'function') {
        const existing = typeof doc.getElementById === 'function'
          ? doc.getElementById(styleId)
          : doc.head.querySelector?.(`#${styleId}`);
        if (!existing) {
          const st = doc.createElement('style');
          st.id = styleId;
          st.textContent = buildQuickPortalCss();
          doc.head.appendChild(st);
        }
      }
    } catch { }
  }

  function detectThemeFromDocument(doc, getTheme) {
    if (typeof getTheme === 'function') {
      try {
        const res = String(getTheme() || '').trim().toLowerCase();
        if (res === 'light' || res === 'dark') return res;
      } catch { }
    }
    try {
      const rootEl = doc?.documentElement;
      const bodyEl = doc?.body;
      const attrs = [
        rootEl?.getAttribute?.('data-theme'),
        rootEl?.getAttribute?.('data-ag-theme'),
        bodyEl?.getAttribute?.('data-theme'),
        bodyEl?.getAttribute?.('data-ag-theme')
      ];
      for (const a of attrs) {
        const s = String(a || '').trim().toLowerCase();
        if (s === 'light' || s === 'dark') return s;
      }
      const cls = `${rootEl?.className || ''} ${bodyEl?.className || ''}`.toLowerCase();
      if (/\blight\b/.test(cls)) return 'light';
    } catch { }
    return 'dark';
  }

  function createQuickSubmitModalController(opts = {}) {
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    let currentT = typeof opts.t === 'function' ? opts.t : null;
    const getMeta = () => (typeof opts.getRuntimeMeta === 'function' ? (opts.getRuntimeMeta() || {}) : (opts.runtimeMeta || {}));
    const feedbackMs = Number.isFinite(Number(opts.copiedFeedbackMs)) && Number(opts.copiedFeedbackMs) > 0
      ? Number(opts.copiedFeedbackMs)
      : DEFAULT_COPIED_FEEDBACK_MS;

    const state = {
      open: false,
      activeTab: 'issue',
      issueCategory: 'feedback',
      checkingStatus: false,
      submitting: false,
      tokenExpanded: false,
      capability: {
        ghAvailable: false,
        ghAuthenticated: false,
        ghLogin: '',
        oauthAuthenticated: false,
        oauthLogin: '',
        hasSavedToken: false,
        authSource: '',
        connectedLogin: ''
      },
      browserAuth: {
        starting: false,
        active: false,
        sessionId: '',
        engine: '',
        userCode: '',
        verificationUri: GITHUB_DEVICE_VERIFICATION_URL,
        intervalSec: 5,
        codeCopied: false
      },
      lastCreated: null
    };

    let backdropEl = null;
    let refs = null;
    let tabGliderCtrl = null;
    let catGliderCtrl = null;
    let escListenerBound = false;
    let aiCopiedTimer = null;
    let authCodeCopiedTimer = null;
    let authPollTimer = null;
    let disposed = false;
    let lastStaticLabelsT = undefined;
    let lastChannelUiSig = '';
    let lastDirectChannelReady = null;
    let authMutationEpoch = 0;
    let statusReqSeq = 0;
    let previousFocusEl = null;
    const handledKeyEvents = typeof WeakSet === 'function' ? new WeakSet() : null;

    const resolveMountRoot = () => {
      if (opts.mountRoot && typeof opts.mountRoot.appendChild === 'function') return opts.mountRoot;
      return doc?.body || null;
    };

    const getDeepActiveElement = (rootDoc) => {
      let cur = rootDoc?.activeElement || null;
      let guard = 0;
      while (cur && cur.shadowRoot && cur.shadowRoot.activeElement && guard < 10) {
        cur = cur.shadowRoot.activeElement;
        guard += 1;
      }
      return cur;
    };

    const isNodeInside = (ancestor, node) => {
      if (!ancestor || !node) return false;
      if (typeof ancestor.contains === 'function') {
        try { return Boolean(ancestor.contains(node)); } catch { }
      }
      let cur = node;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return false;
    };

    const isNodeHidden = (node) => {
      if (!node) return true;
      if (node.hidden === true) return true;
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('hidden') !== null) return true;
        if (node.getAttribute('aria-hidden') === 'true') return true;
      }
      const st = node.style;
      if (st && (st.display === 'none' || st.visibility === 'hidden')) return true;
      return false;
    };

    const isFocusableNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      if (node.disabled === true || node.getAttribute?.('disabled') !== null) return false;
      const tabAttr = node.getAttribute?.('tabindex');
      if (tabAttr !== null && tabAttr !== undefined && Number(tabAttr) < 0) return false;
      if (typeof node.tabIndex === 'number' && node.tabIndex < 0) return false;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'INPUT' && String(node.type || '').toLowerCase() === 'hidden') return false;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'A' && node.getAttribute?.('href') !== null) return true;
      if (tabAttr !== null && tabAttr !== undefined && Number.isFinite(Number(tabAttr)) && Number(tabAttr) >= 0) return true;
      return false;
    };

    const collectFocusableElements = (rootEl) => {
      const list = [];
      if (!rootEl) return list;
      const walk = (node) => {
        if (!node || isNodeHidden(node)) return;
        if (node !== rootEl && isFocusableNode(node)) {
          list.push(node);
        }
        const children = node.children || [];
        for (let i = 0; i < children.length; i += 1) {
          walk(children[i]);
        }
      };
      walk(rootEl);
      return list;
    };

    const bumpAuthMutationEpoch = () => {
      authMutationEpoch += 1;
      state.checkingStatus = false;
      return authMutationEpoch;
    };

    const hasInlineDirectChannel = () => {
      const typedToken = String(refs?.tokenInput?.value || '').trim();
      return Boolean(
        state.capability.ghAuthenticated
        || state.capability.oauthAuthenticated
        || state.capability.hasSavedToken
        || typedToken.length >= 10
      );
    };

    const stopAuthPolling = () => {
      if (authPollTimer) {
        clearTimeout(authPollTimer);
        authPollTimer = null;
      }
    };

    const resetBrowserAuthState = () => {
      stopAuthPolling();
      state.browserAuth.starting = false;
      state.browserAuth.active = false;
      state.browserAuth.sessionId = '';
      state.browserAuth.engine = '';
      state.browserAuth.userCode = '';
      state.browserAuth.verificationUri = GITHUB_DEVICE_VERIFICATION_URL;
      state.browserAuth.intervalSec = 5;
      state.browserAuth.codeCopied = false;
    };

    const onKeyDown = (ev) => {
      if (!state.open || disposed) return;
      if (ev && (ev.isComposing || ev.keyCode === 229)) return;
      if (ev && handledKeyEvents) {
        if (handledKeyEvents.has(ev)) return;
        handledKeyEvents.add(ev);
      }
      const k = ev?.key || ev?.code || '';
      if (k === 'Escape' || k === 'Esc') {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        close();
        return;
      }
      if (k === 'Tab') {
        const focusables = collectFocusableElements(refs?.card || backdropEl);
        if (!focusables.length) {
          ev?.preventDefault?.();
          return;
        }
        const activeEl = getDeepActiveElement(doc);
        const firstEl = focusables[0];
        const lastEl = focusables[focusables.length - 1];
        const idx = focusables.indexOf(activeEl);
        if (ev?.shiftKey) {
          if (idx <= 0) {
            ev?.preventDefault?.();
            lastEl.focus?.();
          }
        } else if (idx === -1 || idx === focusables.length - 1) {
          ev?.preventDefault?.();
          firstEl.focus?.();
        }
      }
    };

    const bindEscListener = () => {
      if (escListenerBound || !doc || typeof doc.addEventListener !== 'function') return;
      doc.addEventListener('keydown', onKeyDown);
      escListenerBound = true;
    };

    const unbindEscListener = () => {
      if (!escListenerBound || !doc || typeof doc.removeEventListener !== 'function') return;
      try { doc.removeEventListener('keydown', onKeyDown); } catch { }
      escListenerBound = false;
    };

    const clearAlerts = () => {
      if (!refs) return;
      if (refs.alertEl) {
        refs.alertEl.hidden = true;
        refs.alertEl.textContent = '';
        refs.alertEl.className = 'acv-qsm-alert';
      }
      if (refs.successEl) {
        refs.successEl.hidden = true;
      }
    };

    const showAlert = (msg, kind = 'error') => {
      if (!refs || !refs.alertEl) return;
      refs.alertEl.className = `acv-qsm-alert ${kind === 'info' ? 'is-info' : 'is-error'}`;
      refs.alertEl.textContent = String(msg || '');
      refs.alertEl.hidden = !msg;
    };

    const showSuccessBanner = (kind, num, url) => {
      if (!refs || !refs.successEl) return;
      state.lastCreated = { kind, number: num, url };
      const key = kind === 'pr' ? 'quickPortal.modal.prSuccessTitle' : 'quickPortal.modal.issueSuccessTitle';
      if (refs.successText) {
        refs.successText.textContent = tr(currentT, key, { num: num || '' });
      }
      if (refs.successOpenBtn) {
        refs.successOpenBtn.setAttribute('data-created-url', String(url || ''));
        refs.successOpenBtn.hidden = !url;
      }
      refs.successEl.hidden = false;
      if (refs.alertEl) refs.alertEl.hidden = true;
    };

    const syncTheme = () => {
      if (!backdropEl) return;
      const theme = detectThemeFromDocument(doc, opts.getTheme);
      backdropEl.setAttribute('data-theme', theme);
    };

    const syncChannelStatusAndSubmitState = (force = false) => {
      if (!refs) return;
      const tFn = currentT;
      const ready = hasInlineDirectChannel();
      lastDirectChannelReady = ready;
      const sig = [
        tFn ? 'fn' : 'en',
        state.checkingStatus ? 1 : 0,
        state.submitting ? 1 : 0,
        ready ? 1 : 0,
        state.capability.ghAuthenticated ? 1 : 0,
        state.capability.ghLogin || '',
        state.capability.oauthAuthenticated ? 1 : 0,
        state.capability.oauthLogin || '',
        state.capability.connectedLogin || '',
        state.capability.hasSavedToken ? 1 : 0,
        state.browserAuth.starting ? 1 : 0,
        state.browserAuth.active ? 1 : 0,
        state.browserAuth.userCode || '',
        state.browserAuth.codeCopied ? 1 : 0
      ].join('|');
      if (!force && sig === lastChannelUiSig) return;
      lastChannelUiSig = sig;

      refs.disconnectBtn.hidden = !(state.capability.oauthAuthenticated || state.capability.hasSavedToken);
      refs.tokenClearBtn.hidden = !state.capability.hasSavedToken;
      refs.browserAuthBtnText.textContent = state.browserAuth.starting
        ? tr(tFn, 'quickPortal.modal.browserAuthStarting')
        : tr(tFn, 'quickPortal.modal.browserAuthBtn');
      refs.browserAuthBtn.disabled = state.browserAuth.starting;
      refs.authCodeEl.textContent = state.browserAuth.userCode || '----';
      refs.authCardStatus.textContent = state.browserAuth.codeCopied
        ? tr(tFn, 'quickPortal.modal.browserAuthCodeCopied')
        : tr(tFn, 'quickPortal.modal.browserAuthWaiting');

      if (state.checkingStatus) {
        refs.statusRow.setAttribute('data-tone', 'checking');
        refs.statusText.textContent = tr(tFn, 'quickPortal.modal.statusChecking');
      } else if (state.capability.ghAuthenticated) {
        refs.statusRow.setAttribute('data-tone', 'ready');
        refs.statusText.textContent = state.capability.ghLogin
          ? tr(tFn, 'quickPortal.modal.statusGhReady', { login: state.capability.ghLogin })
          : tr(tFn, 'quickPortal.modal.statusGhReadyAnon');
      } else if (state.capability.oauthAuthenticated) {
        refs.statusRow.setAttribute('data-tone', 'ready');
        const login = state.capability.oauthLogin || state.capability.connectedLogin || '';
        refs.statusText.textContent = login
          ? tr(tFn, 'quickPortal.modal.statusOAuthReady', { login })
          : tr(tFn, 'quickPortal.modal.statusOAuthReadyAnon');
      } else if (ready) {
        refs.statusRow.setAttribute('data-tone', 'ready');
        refs.statusText.textContent = tr(tFn, 'quickPortal.modal.statusTokenReady');
      } else {
        refs.statusRow.setAttribute('data-tone', 'fallback');
        refs.statusText.textContent = tr(tFn, 'quickPortal.modal.statusFallback');
      }

      refs.browserAuthCta.hidden = Boolean(ready || state.browserAuth.active);
      refs.authCard.hidden = !state.browserAuth.active;

      refs.issueSubmitBtn.disabled = state.submitting;
      refs.prSubmitBtn.disabled = state.submitting;
      if (state.submitting) {
        refs.issueSubmitBtn.textContent = tr(tFn, 'quickPortal.modal.submitting');
        refs.prSubmitBtn.textContent = tr(tFn, 'quickPortal.modal.submitting');
      } else {
        refs.issueSubmitBtn.textContent = ready
          ? tr(tFn, 'quickPortal.modal.issueSubmitDirect')
          : tr(tFn, 'quickPortal.modal.issueSubmitWeb');
        refs.prSubmitBtn.textContent = ready
          ? tr(tFn, 'quickPortal.modal.prSubmitDirect')
          : tr(tFn, 'quickPortal.modal.prSubmitWeb');
      }
    };

    const syncDynamicLabels = (forceStatic = false) => {
      if (!refs) return;
      const tFn = currentT;
      if (forceStatic || lastStaticLabelsT !== tFn) {
        lastStaticLabelsT = tFn;
        refs.titleEl.textContent = tr(tFn, 'quickPortal.modal.title');
        const closeAria = tr(tFn, 'quickPortal.modal.closeAria');
        refs.closeBtn.title = closeAria;
        refs.closeBtn.setAttribute('aria-label', closeAria);
        refs.tabIssueBtn.textContent = tr(tFn, 'quickPortal.modal.tabIssue');
        refs.tabPrBtn.textContent = tr(tFn, 'quickPortal.modal.tabPr');
        refs.recheckBtn.textContent = tr(tFn, 'quickPortal.modal.refreshStatus');
        refs.disconnectBtn.textContent = tr(tFn, 'quickPortal.modal.disconnectAuth');
        refs.authCardTitle.textContent = tr(tFn, 'quickPortal.modal.browserAuthTitle');
        if (!authCodeCopiedTimer) {
          refs.authCopyBtnText.textContent = tr(tFn, 'quickPortal.modal.browserAuthCopyCode');
        }
        refs.authOpenPageBtnText.textContent = tr(tFn, 'quickPortal.modal.browserAuthOpenPage');
        refs.authCancelBtn.textContent = tr(tFn, 'quickPortal.modal.browserAuthCancel');

        refs.tokenToggleLabel.textContent = tr(tFn, 'quickPortal.modal.tokenToggle');
        refs.tokenInput.placeholder = tr(tFn, 'quickPortal.modal.tokenPlaceholder');
        refs.tokenSaveText.textContent = tr(tFn, 'quickPortal.modal.tokenSaveLabel');
        refs.tokenClearBtn.textContent = tr(tFn, 'quickPortal.modal.tokenClearBtn');

        refs.catFeedbackBtn.textContent = tr(tFn, 'quickPortal.modal.catFeedback');
        refs.catBugBtn.textContent = tr(tFn, 'quickPortal.modal.catBug');
        refs.catFeatureBtn.textContent = tr(tFn, 'quickPortal.modal.catFeature');
        refs.issueTitleLabel.textContent = tr(tFn, 'quickPortal.modal.issueTitleLabel');
        refs.issueTitleInput.placeholder = tr(tFn, 'quickPortal.modal.issueTitlePlaceholder');
        refs.issueBodyLabel.textContent = tr(tFn, 'quickPortal.modal.issueBodyLabel');
        refs.issueBodyInput.placeholder = tr(tFn, 'quickPortal.modal.issueBodyPlaceholder');
        refs.issueWebBtn.textContent = tr(tFn, 'quickPortal.modal.openInBrowser');
        refs.issueXBtnText.textContent = tr(tFn, 'quickPortal.modal.xChannelBtn');

        refs.prHeadLabel.textContent = tr(tFn, 'quickPortal.modal.prHeadLabel');
        refs.prHeadInput.placeholder = tr(tFn, 'quickPortal.modal.prHeadPlaceholder');
        refs.prBaseLabel.textContent = tr(tFn, 'quickPortal.modal.prBaseLabel');
        refs.prTitleLabel.textContent = tr(tFn, 'quickPortal.modal.prTitleLabel');
        refs.prTitleInput.placeholder = tr(tFn, 'quickPortal.modal.prTitlePlaceholder');
        refs.prBodyLabel.textContent = tr(tFn, 'quickPortal.modal.prBodyLabel');
        refs.prBodyInput.placeholder = tr(tFn, 'quickPortal.modal.prBodyPlaceholder');
        refs.prChecklistText.textContent = tr(tFn, 'quickPortal.modal.prChecklistHint');
        refs.prWebBtn.textContent = tr(tFn, 'quickPortal.modal.prWebCompareLink');
        refs.prXBtnText.textContent = tr(tFn, 'quickPortal.modal.xChannelBtn');

        refs.aiHeading.textContent = tr(tFn, 'quickPortal.modal.aiHelperHeading');
        if (!aiCopiedTimer) {
          refs.aiCopyBtn.textContent = tr(tFn, 'quickPortal.modal.copyAiCodePrompt');
        }
        refs.aiContributingBtn.textContent = tr(tFn, 'quickPortal.modal.viewContributing');
        refs.aiGuestbookBtn.textContent = tr(tFn, 'quickPortal.settings.guestbookBtn');

        refs.successOpenBtn.textContent = tr(tFn, 'quickPortal.modal.openCreated');
        refs.successAnotherBtn.textContent = tr(tFn, 'quickPortal.modal.submitAnother');
      }

      refs.tokenToggle.setAttribute('aria-expanded', state.tokenExpanded ? 'true' : 'false');
      refs.tokenToggleChevron.textContent = state.tokenExpanded ? '▾' : '▸';
      const metaTag = formatRuntimeMetaCompact(getMeta());
      const nextEnvText = `${tr(tFn, 'quickPortal.modal.envBadgeLabel')}: ${metaTag}`;
      if (refs.envBadgeEl.textContent !== nextEnvText) {
        refs.envBadgeEl.textContent = nextEnvText;
      }

      syncChannelStatusAndSubmitState(forceStatic);

      if (state.lastCreated && !refs.successEl.hidden) {
        const key = state.lastCreated.kind === 'pr' ? 'quickPortal.modal.prSuccessTitle' : 'quickPortal.modal.issueSuccessTitle';
        refs.successText.textContent = tr(tFn, key, { num: state.lastCreated.number || '' });
      }
    };

    const syncCategoryVisualsOnly = (immediate = false) => {
      if (!refs) return;
      const cats = [
        ['feedback', refs.catFeedbackBtn],
        ['bug', refs.catBugBtn],
        ['feature', refs.catFeatureBtn]
      ];
      for (const [k, btn] of cats) {
        const active = state.issueCategory === k;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (state.activeTab !== 'pr' && catGliderCtrl && typeof catGliderCtrl.sync === 'function') {
        try { catGliderCtrl.sync({ immediate }); } catch { }
      }
    };

    const syncTabAndCategoryVisuals = (syncOpts = {}) => {
      if (!refs) return;
      const isIssue = state.activeTab !== 'pr';
      refs.tabIssueBtn.classList.toggle('is-active', isIssue);
      refs.tabIssueBtn.setAttribute('aria-selected', isIssue ? 'true' : 'false');
      refs.tabIssueBtn.tabIndex = isIssue ? 0 : -1;
      refs.tabIssueBtn.setAttribute('tabindex', isIssue ? '0' : '-1');
      refs.tabPrBtn.classList.toggle('is-active', !isIssue);
      refs.tabPrBtn.setAttribute('aria-selected', !isIssue ? 'true' : 'false');
      refs.tabPrBtn.tabIndex = !isIssue ? 0 : -1;
      refs.tabPrBtn.setAttribute('tabindex', !isIssue ? '0' : '-1');
      refs.issuePanel.hidden = !isIssue;
      refs.prPanel.hidden = isIssue;

      refs.tokenPanel.hidden = !state.tokenExpanded;
      refs.tokenToggle.setAttribute('aria-expanded', state.tokenExpanded ? 'true' : 'false');

      const immediate = Boolean(syncOpts && syncOpts.immediate);
      if (tabGliderCtrl && typeof tabGliderCtrl.sync === 'function') {
        try { tabGliderCtrl.sync({ immediate }); } catch { }
      }
      syncCategoryVisualsOnly(immediate);
    };

    const openWebIssueFallback = async () => {
      if (disposed || !refs) return null;
      const title = String(refs?.issueTitleInput?.value || '');
      const body = String(refs?.issueBodyInput?.value || '');
      const url = buildQuickIssueUrl(getMeta(), {
        t: currentT,
        title,
        category: state.issueCategory,
        body
      });
      await openExternalUrlSafe(url, opts);
      if (disposed || !refs) return { ok: true, channel: 'web-fallback', url };
      showAlert(tr(currentT, 'quickPortal.modal.webOpenedHint'), 'info');
      return { ok: true, channel: 'web-fallback', url };
    };

    const openWebPrFallback = async () => {
      if (disposed || !refs) return null;
      const head = String(refs?.prHeadInput?.value || '');
      const base = String(refs?.prBaseInput?.value || 'main');
      const title = String(refs?.prTitleInput?.value || '');
      const body = String(refs?.prBodyInput?.value || '');
      const checklistConfirmed = refs?.prChecklistCheckbox ? refs.prChecklistCheckbox.checked !== false : true;
      const url = buildQuickPrComparePrefillUrl({
        head,
        base,
        title,
        body,
        checklistConfirmed,
        runtimeMeta: getMeta(),
        t: currentT
      });
      await openExternalUrlSafe(url, opts);
      if (disposed || !refs) return { ok: true, channel: 'web-fallback', url };
      showAlert(tr(currentT, 'quickPortal.modal.webOpenedHint'), 'info');
      return { ok: true, channel: 'web-fallback', url };
    };

    const openAuthorXChannel = async () => {
      if (disposed || !refs) return null;
      const isPr = state.activeTab === 'pr';
      const title = String((isPr ? refs?.prTitleInput?.value : refs?.issueTitleInput?.value) || '');
      const body = String((isPr ? refs?.prBodyInput?.value : refs?.issueBodyInput?.value) || '');
      const url = buildAuthorXRequestUrl({ title, body });
      await openExternalUrlSafe(url, opts);
      if (disposed || !refs) return { ok: true, channel: 'x-channel', url };
      showAlert(tr(currentT, 'quickPortal.modal.xOpenedHint'), 'info');
      return { ok: true, channel: 'x-channel', url };
    };

    const scheduleNextAuthPoll = (delayMs) => {
      stopAuthPolling();
      if (disposed || !refs || !state.open || !state.browserAuth.active || !state.browserAuth.sessionId) return;
      const ms = Number.isFinite(Number(opts.authPollIntervalMs)) && Number(opts.authPollIntervalMs) > 0
        ? Number(opts.authPollIntervalMs)
        : Math.max(25, Math.round(Number(delayMs) || (state.browserAuth.intervalSec * 1000) || 5000));
      authPollTimer = setTimeout(() => {
        authPollTimer = null;
        void pollBrowserAuthOnce();
      }, ms);
    };

    const pollBrowserAuthOnce = async () => {
      if (disposed || !refs || !state.browserAuth.active || !state.browserAuth.sessionId) return null;
      if (typeof opts.pollBrowserAuth !== 'function') return null;
      const sessionId = state.browserAuth.sessionId;
      const pollEpoch = authMutationEpoch;
      try {
        const res = await Promise.resolve(opts.pollBrowserAuth({ sessionId }));
        if (disposed || !refs || state.browserAuth.sessionId !== sessionId || authMutationEpoch !== pollEpoch) return res;
        if (res && res.status === 'authorized') {
          bumpAuthMutationEpoch();
          const login = typeof res.login === 'string' ? res.login.trim() : '';
          const isGh = res.engine === 'gh-web' || res.ghAuthenticated === true;
          resetBrowserAuthState();
          if (isGh) {
            state.capability.ghAuthenticated = true;
            state.capability.ghLogin = login || state.capability.ghLogin;
            state.capability.authSource = 'gh-cli';
          } else {
            state.capability.oauthAuthenticated = true;
            state.capability.oauthLogin = login || state.capability.oauthLogin;
            state.capability.hasSavedToken = true;
            state.capability.authSource = 'oauth-browser';
          }
          if (login) {
            state.capability.connectedLogin = login;
            if (refs?.prHeadInput && !String(refs.prHeadInput.value || '').trim()) {
              refs.prHeadInput.placeholder = `${login}:feat/my-feature`;
            }
          }
          syncDynamicLabels();
          showAlert(
            login
              ? tr(currentT, 'quickPortal.modal.browserAuthSuccess', { login })
              : tr(currentT, 'quickPortal.modal.statusOAuthReadyAnon'),
            'info'
          );
          return res;
        }
        if (res && res.status === 'expired') {
          resetBrowserAuthState();
          syncDynamicLabels();
          showAlert(tr(currentT, 'quickPortal.modal.browserAuthExpired'), 'error');
          return res;
        }
        if (res && res.status === 'denied') {
          resetBrowserAuthState();
          syncDynamicLabels();
          showAlert(tr(currentT, 'quickPortal.modal.browserAuthDenied'), 'info');
          return res;
        }
        if (res && res.status === 'cancelled') {
          resetBrowserAuthState();
          syncDynamicLabels();
          return res;
        }
        if (res && res.status === 'error') {
          resetBrowserAuthState();
          syncDynamicLabels();
          showAlert(tr(currentT, 'quickPortal.modal.browserAuthFailed'), 'error');
          return res;
        }
        if (res && Number.isFinite(Number(res.intervalSec)) && Number(res.intervalSec) > 0) {
          state.browserAuth.intervalSec = Number(res.intervalSec);
        }
        scheduleNextAuthPoll(state.browserAuth.intervalSec * 1000);
        return res;
      } catch {
        if (disposed || !refs) return null;
        scheduleNextAuthPoll(Math.max(2000, state.browserAuth.intervalSec * 1000));
        return null;
      }
    };

    const startBrowserAuthFlow = async () => {
      if (disposed || !refs || state.browserAuth.starting) return null;
      if (typeof opts.startBrowserAuth !== 'function') {
        await openExternalUrlSafe(GITHUB_DEVICE_VERIFICATION_URL, opts);
        if (disposed || !refs) return { ok: false, fallbackManual: true };
        showAlert(tr(currentT, 'quickPortal.modal.browserAuthFailed'), 'info');
        return { ok: false, fallbackManual: true };
      }
      clearAlerts();
      stopAuthPolling();
      const startEpoch = bumpAuthMutationEpoch();
      state.browserAuth.starting = true;
      syncDynamicLabels();
      try {
        const res = await Promise.resolve(opts.startBrowserAuth({ force: false }));
        if (disposed || !refs || authMutationEpoch !== startEpoch) {
          state.browserAuth.starting = false;
          return res;
        }
        state.browserAuth.starting = false;

        if (res && res.ok && res.status === 'authorized') {
          bumpAuthMutationEpoch();
          const login = typeof res.login === 'string' ? res.login.trim() : '';
          if (res.engine === 'gh-cli' || res.engine === 'gh-web') {
            state.capability.ghAuthenticated = true;
            state.capability.ghLogin = login;
            state.capability.authSource = 'gh-cli';
          } else {
            state.capability.oauthAuthenticated = true;
            state.capability.oauthLogin = login;
            state.capability.hasSavedToken = true;
            state.capability.authSource = 'oauth-browser';
          }
          state.capability.connectedLogin = login;
          syncDynamicLabels();
          return res;
        }

        if (res && res.ok && res.userCode) {
          const verifyUri = typeof res.verificationUri === 'string' && res.verificationUri.trim()
            ? res.verificationUri.trim()
            : GITHUB_DEVICE_VERIFICATION_URL;
          state.browserAuth.active = true;
          state.browserAuth.sessionId = String(res.sessionId || '');
          state.browserAuth.engine = String(res.engine || 'device-flow');
          state.browserAuth.userCode = String(res.userCode || '').trim().toUpperCase();
          state.browserAuth.verificationUri = verifyUri;
          state.browserAuth.intervalSec = Number.isFinite(Number(res.intervalSec)) && Number(res.intervalSec) > 0
            ? Number(res.intervalSec)
            : 5;
          const copied = await copyTextSafe(state.browserAuth.userCode, { ...opts, document: doc });
          if (disposed || !refs || authMutationEpoch !== startEpoch) return res;
          state.browserAuth.codeCopied = Boolean(copied);
          syncDynamicLabels();
          if (res.openedInBrowser !== true) {
            await openExternalUrlSafe(verifyUri, opts);
          }
          if (disposed || !refs || authMutationEpoch !== startEpoch) return res;
          scheduleNextAuthPoll(state.browserAuth.intervalSec * 1000);
          return res;
        }

        resetBrowserAuthState();
        syncDynamicLabels();
        const detail = res?.message ? ` (${res.message})` : '';
        showAlert(`${tr(currentT, 'quickPortal.modal.browserAuthFailed')}${detail}`, 'error');
        return res || { ok: false, fallbackManual: true };
      } catch (err) {
        if (disposed || !refs || authMutationEpoch !== startEpoch) {
          state.browserAuth.starting = false;
          return { ok: false, fallbackManual: true };
        }
        resetBrowserAuthState();
        syncDynamicLabels();
        showAlert(`${tr(currentT, 'quickPortal.modal.browserAuthFailed')}${err?.message ? ` (${err.message})` : ''}`, 'error');
        return { ok: false, fallbackManual: true };
      }
    };

    const cancelBrowserAuthFlow = async () => {
      const sid = state.browserAuth.sessionId;
      const hadAuthFlow = Boolean(sid || state.browserAuth.active || state.browserAuth.starting);
      if (hadAuthFlow) bumpAuthMutationEpoch();
      resetBrowserAuthState();
      if (!disposed && refs) syncDynamicLabels();
      if (sid && typeof opts.cancelBrowserAuth === 'function') {
        try { await Promise.resolve(opts.cancelBrowserAuth({ sessionId: sid })); } catch { }
      }
      if (disposed || !refs) return { ok: true, cancelled: Boolean(sid) };
      return { ok: true, cancelled: Boolean(sid) };
    };

    const disconnectGithubAuth = async () => {
      if (disposed || !refs) return null;
      bumpAuthMutationEpoch();
      await cancelBrowserAuthFlow();
      if (disposed || !refs) return null;
      if (typeof opts.disconnectAuth === 'function') {
        try { await Promise.resolve(opts.disconnectAuth({ clearPat: true })); } catch { }
      } else if (typeof opts.clearSavedToken === 'function') {
        try { await Promise.resolve(opts.clearSavedToken()); } catch { }
      }
      if (disposed || !refs) return null;
      bumpAuthMutationEpoch();
      state.capability.oauthAuthenticated = false;
      state.capability.oauthLogin = '';
      state.capability.hasSavedToken = false;
      if (!state.capability.ghAuthenticated) {
        state.capability.authSource = '';
        state.capability.connectedLogin = '';
      }
      if (refs?.tokenInput) refs.tokenInput.value = '';
      showAlert(tr(currentT, 'quickPortal.modal.disconnectedHint'), 'info');
      syncDynamicLabels();
      return { ok: true };
    };

    const handleSubmitIssue = async () => {
      if (disposed || !refs || state.submitting) return null;
      const rawTitle = String(refs.issueTitleInput.value || '').trim();
      const rawBody = String(refs.issueBodyInput.value || '').trim();

      if (!hasInlineDirectChannel()) {
        return await openWebIssueFallback();
      }
      if (rawTitle.length < TITLE_MIN_LEN || rawTitle.length > TITLE_MAX_LEN) {
        showAlert(tr(currentT, 'quickPortal.modal.errTitleRange'), 'error');
        return { ok: false, reason: 'invalid_title' };
      }
      if (rawBody.length < BODY_MIN_LEN || rawBody.length > BODY_MAX_LEN) {
        showAlert(tr(currentT, 'quickPortal.modal.errBodyRange'), 'error');
        return { ok: false, reason: 'invalid_body' };
      }

      if (typeof opts.submitIssue !== 'function') {
        return await openWebIssueFallback();
      }

      clearAlerts();
      state.submitting = true;
      syncDynamicLabels();
      try {
        const typedToken = String(refs.tokenInput.value || '').trim();
        const saveToken = Boolean(typedToken && refs.tokenSaveCheckbox?.checked === true);
        const res = await Promise.resolve(opts.submitIssue({
          title: rawTitle,
          category: state.issueCategory,
          body: rawBody,
          runtimeMeta: sanitizeRuntimeMeta(getMeta()),
          githubToken: typedToken,
          saveToken
        }));
        state.submitting = false;
        if (disposed || !refs) return res;
        if (res && res.ok) {
          if (saveToken) {
            bumpAuthMutationEpoch();
            state.capability.hasSavedToken = true;
            refs.tokenInput.value = '';
          }
          showSuccessBanner('issue', res.issueNumber, res.issueUrl);
          syncDynamicLabels();
          return res;
        }
        const detail = res?.message ? ` (${res.message})` : '';
        showAlert(`${tr(currentT, 'quickPortal.modal.errDirectFallback')}${detail}`, 'error');
        syncDynamicLabels();
        return res || { ok: false, fallbackWeb: true };
      } catch (err) {
        state.submitting = false;
        if (disposed || !refs) return { ok: false, fallbackWeb: true, reason: 'submit_exception' };
        showAlert(`${tr(currentT, 'quickPortal.modal.errDirectFallback')}${err?.message ? ` (${err.message})` : ''}`, 'error');
        syncDynamicLabels();
        return { ok: false, fallbackWeb: true, reason: 'submit_exception' };
      }
    };

    const handleSubmitPr = async () => {
      if (disposed || !refs || state.submitting) return null;
      const rawHead = String(refs.prHeadInput.value || '').trim();
      const rawBase = String(refs.prBaseInput.value || 'main').trim() || 'main';
      const rawTitle = String(refs.prTitleInput.value || '').trim();
      const rawBody = String(refs.prBodyInput.value || '').trim();
      const checklistConfirmed = refs.prChecklistCheckbox ? refs.prChecklistCheckbox.checked !== false : true;

      if (!hasInlineDirectChannel()) {
        return await openWebPrFallback();
      }
      const headCheck = validatePrHeadSpec(rawHead);
      if (!headCheck.ok) {
        showAlert(tr(currentT, 'quickPortal.modal.errHeadFormat'), 'error');
        return { ok: false, reason: 'invalid_head' };
      }
      if (rawTitle.length < TITLE_MIN_LEN || rawTitle.length > TITLE_MAX_LEN) {
        showAlert(tr(currentT, 'quickPortal.modal.errTitleRange'), 'error');
        return { ok: false, reason: 'invalid_title' };
      }
      if (rawBody.length < BODY_MIN_LEN || rawBody.length > BODY_MAX_LEN) {
        showAlert(tr(currentT, 'quickPortal.modal.errBodyRange'), 'error');
        return { ok: false, reason: 'invalid_body' };
      }

      if (typeof opts.submitPr !== 'function') {
        return await openWebPrFallback();
      }

      clearAlerts();
      state.submitting = true;
      syncDynamicLabels();
      try {
        const typedToken = String(refs.tokenInput.value || '').trim();
        const saveToken = Boolean(typedToken && refs.tokenSaveCheckbox?.checked === true);
        const res = await Promise.resolve(opts.submitPr({
          title: rawTitle,
          head: headCheck.head,
          base: rawBase,
          body: rawBody,
          checklistConfirmed,
          runtimeMeta: sanitizeRuntimeMeta(getMeta()),
          githubToken: typedToken,
          saveToken
        }));
        state.submitting = false;
        if (disposed || !refs) return res;
        if (res && res.ok) {
          if (saveToken) {
            bumpAuthMutationEpoch();
            state.capability.hasSavedToken = true;
            refs.tokenInput.value = '';
          }
          showSuccessBanner('pr', res.prNumber, res.prUrl);
          syncDynamicLabels();
          return res;
        }
        const detail = res?.message ? ` (${res.message})` : '';
        showAlert(`${tr(currentT, 'quickPortal.modal.errDirectFallback')}${detail}`, 'error');
        syncDynamicLabels();
        return res || { ok: false, fallbackWeb: true };
      } catch (err) {
        state.submitting = false;
        if (disposed || !refs) return { ok: false, fallbackWeb: true, reason: 'submit_exception' };
        showAlert(`${tr(currentT, 'quickPortal.modal.errDirectFallback')}${err?.message ? ` (${err.message})` : ''}`, 'error');
        syncDynamicLabels();
        return { ok: false, fallbackWeb: true, reason: 'submit_exception' };
      }
    };

    const ensureDom = () => {
      if (backdropEl || !doc) return backdropEl;
      const mountRoot = resolveMountRoot();
      if (!mountRoot) return null;
      ensureQuickPortalDocumentStyle(doc, mountRoot);

      backdropEl = doc.createElement('div');
      backdropEl.id = 'acv-quick-submit-modal';
      backdropEl.className = 'acv-qsm-backdrop';
      backdropEl.setAttribute('data-testid', 'acv-quick-submit-modal');
      backdropEl.setAttribute('role', 'dialog');
      backdropEl.setAttribute('aria-modal', 'true');
      backdropEl.setAttribute('aria-labelledby', 'acv-submit-modal-title');
      backdropEl.hidden = true;

      backdropEl.addEventListener('click', (e) => {
        if (e && e.target === backdropEl) close();
      });
      backdropEl.addEventListener('keydown', onKeyDown);

      const card = doc.createElement('div');
      card.className = 'acv-qsm-card';
      card.setAttribute('data-testid', 'acv-quick-submit-card');
      card.addEventListener('click', (e) => { e?.stopPropagation?.(); });

      const header = doc.createElement('div');
      header.className = 'acv-qsm-header';
      const titleRow = doc.createElement('div');
      titleRow.className = 'acv-qsm-title-row';
      const titleEl = doc.createElement('h3');
      titleEl.id = 'acv-submit-modal-title';
      titleEl.className = 'acv-qsm-title';
      titleEl.setAttribute('data-testid', 'acv-submit-modal-title');
      titleRow.appendChild(titleEl);
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'acv-qsm-close';
      closeBtn.setAttribute('data-testid', 'acv-quick-submit-close');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => close());
      header.appendChild(titleRow);
      header.appendChild(closeBtn);
      card.appendChild(header);

      const tabsBar = doc.createElement('div');
      tabsBar.className = 'acv-qsm-tabs-bar';
      tabsBar.setAttribute('role', 'tablist');
      tabsBar.setAttribute('data-testid', 'acv-submit-tablist');

      const tabIssueBtn = doc.createElement('button');
      tabIssueBtn.type = 'button';
      tabIssueBtn.id = 'acv-submit-tab-issue';
      tabIssueBtn.className = 'acv-qsm-tab';
      tabIssueBtn.setAttribute('role', 'tab');
      tabIssueBtn.setAttribute('data-tab', 'issue');
      tabIssueBtn.setAttribute('data-testid', 'acv-submit-tab-issue');
      tabIssueBtn.setAttribute('aria-controls', 'acv-submit-panel-issue');
      tabIssueBtn.setAttribute('aria-selected', 'true');
      tabIssueBtn.tabIndex = 0;
      tabIssueBtn.setAttribute('tabindex', '0');
      tabIssueBtn.addEventListener('click', () => setTab('issue'));

      const tabPrBtn = doc.createElement('button');
      tabPrBtn.type = 'button';
      tabPrBtn.id = 'acv-submit-tab-pr';
      tabPrBtn.className = 'acv-qsm-tab';
      tabPrBtn.setAttribute('role', 'tab');
      tabPrBtn.setAttribute('data-tab', 'pr');
      tabPrBtn.setAttribute('data-testid', 'acv-submit-tab-pr');
      tabPrBtn.setAttribute('aria-controls', 'acv-submit-panel-pr');
      tabPrBtn.setAttribute('aria-selected', 'false');
      tabPrBtn.tabIndex = -1;
      tabPrBtn.setAttribute('tabindex', '-1');
      tabPrBtn.addEventListener('click', () => setTab('pr'));

      const onTabKeyDown = (ev) => {
        if (disposed || !refs) return;
        if (ev && (ev.isComposing || ev.keyCode === 229)) return;
        const k = ev?.key || ev?.code || '';
        if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
        if (ev && handledKeyEvents) {
          if (handledKeyEvents.has(ev)) return;
          handledKeyEvents.add(ev);
        }
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        const orderedTabs = ['issue', 'pr'];
        const curIdx = ev?.target === tabPrBtn
          ? 1
          : (ev?.target === tabIssueBtn ? 0 : (state.activeTab === 'pr' ? 1 : 0));
        let nextIdx = curIdx;
        if (k === 'ArrowRight') nextIdx = (curIdx + 1) % orderedTabs.length;
        else if (k === 'ArrowLeft') nextIdx = (curIdx - 1 + orderedTabs.length) % orderedTabs.length;
        else if (k === 'Home') nextIdx = 0;
        else if (k === 'End') nextIdx = orderedTabs.length - 1;
        setTab(orderedTabs[nextIdx], { focusTab: true });
      };

      tabsBar.addEventListener('keydown', onTabKeyDown);
      tabIssueBtn.addEventListener('keydown', onTabKeyDown);
      tabPrBtn.addEventListener('keydown', onTabKeyDown);

      tabsBar.appendChild(tabIssueBtn);
      tabsBar.appendChild(tabPrBtn);
      card.appendChild(tabsBar);

      const bodyScroll = doc.createElement('div');
      bodyScroll.className = 'acv-qsm-body-scroll';

      const statusRow = doc.createElement('div');
      statusRow.className = 'acv-qsm-status-row';
      statusRow.setAttribute('data-testid', 'acv-submit-channel-badge');
      const statusLead = doc.createElement('div');
      statusLead.className = 'acv-qsm-status-lead';
      const statusDot = doc.createElement('span');
      statusDot.className = 'acv-qsm-status-dot';
      statusDot.setAttribute('data-testid', 'acv-submit-status-dot');
      statusDot.setAttribute('aria-hidden', 'true');
      const statusText = doc.createElement('span');
      statusText.className = 'acv-qsm-status-text';
      statusLead.appendChild(statusDot);
      statusLead.appendChild(statusText);
      const statusOps = doc.createElement('div');
      statusOps.className = 'acv-qsm-status-ops';
      const disconnectBtn = doc.createElement('button');
      disconnectBtn.type = 'button';
      disconnectBtn.className = 'acv-qsm-recheck-btn';
      disconnectBtn.setAttribute('data-testid', 'acv-github-auth-disconnect-btn');
      disconnectBtn.hidden = true;
      disconnectBtn.addEventListener('click', () => { void disconnectGithubAuth(); });
      const recheckBtn = doc.createElement('button');
      recheckBtn.type = 'button';
      recheckBtn.className = 'acv-qsm-recheck-btn';
      recheckBtn.setAttribute('data-testid', 'acv-submit-recheck-btn');
      recheckBtn.addEventListener('click', () => { void refreshStatus(true); });
      statusOps.appendChild(disconnectBtn);
      statusOps.appendChild(recheckBtn);
      statusRow.appendChild(statusLead);
      statusRow.appendChild(statusOps);
      bodyScroll.appendChild(statusRow);

      const browserAuthCta = doc.createElement('div');
      browserAuthCta.className = 'acv-qsm-browser-auth-cta';
      browserAuthCta.setAttribute('data-testid', 'acv-github-browser-auth-cta');
      browserAuthCta.hidden = true;
      const browserAuthBtn = doc.createElement('button');
      browserAuthBtn.type = 'button';
      browserAuthBtn.className = 'acv-qsm-browser-auth-btn';
      browserAuthBtn.setAttribute('data-testid', 'acv-github-browser-auth-btn');
      const keyIco = createIconSvgEl(doc, 'key', 14);
      if (keyIco) browserAuthBtn.appendChild(keyIco);
      const browserAuthBtnText = doc.createElement('span');
      browserAuthBtn.appendChild(browserAuthBtnText);
      browserAuthBtn.addEventListener('click', () => { void startBrowserAuthFlow(); });
      browserAuthCta.appendChild(browserAuthBtn);
      bodyScroll.appendChild(browserAuthCta);

      const authCard = doc.createElement('div');
      authCard.className = 'acv-qsm-auth-card';
      authCard.setAttribute('data-testid', 'acv-browser-auth-code-card');
      authCard.hidden = true;
      const authCardTitle = doc.createElement('div');
      authCardTitle.className = 'acv-qsm-auth-card-title';
      authCardTitle.setAttribute('data-testid', 'acv-browser-auth-title');
      const authCodeRow = doc.createElement('div');
      authCodeRow.className = 'acv-qsm-auth-code-row';
      const authCodeEl = doc.createElement('div');
      authCodeEl.className = 'acv-qsm-auth-code';
      authCodeEl.setAttribute('data-testid', 'acv-browser-auth-user-code');
      const authCardActions = doc.createElement('div');
      authCardActions.className = 'acv-qsm-auth-card-actions';

      const authCopyBtn = doc.createElement('button');
      authCopyBtn.type = 'button';
      authCopyBtn.className = 'acv-qsm-mini-link';
      authCopyBtn.setAttribute('data-testid', 'acv-browser-auth-copy-btn');
      const copyCodeIco = createIconSvgEl(doc, 'copy', 13);
      if (copyCodeIco) authCopyBtn.appendChild(copyCodeIco);
      const authCopyBtnText = doc.createElement('span');
      authCopyBtn.appendChild(authCopyBtnText);
      authCopyBtn.addEventListener('click', async () => {
        if (disposed || !refs) return;
        const ok = await copyTextSafe(state.browserAuth.userCode, { ...opts, document: doc });
        if (disposed || !refs) return;
        if (ok) {
          if (authCodeCopiedTimer) clearTimeout(authCodeCopiedTimer);
          authCopyBtnText.textContent = tr(currentT, 'quickPortal.modal.browserAuthCopied');
          authCodeCopiedTimer = setTimeout(() => {
            authCodeCopiedTimer = null;
            if (disposed || !refs) return;
            authCopyBtnText.textContent = tr(currentT, 'quickPortal.modal.browserAuthCopyCode');
          }, feedbackMs);
        }
      });

      const authOpenPageBtn = doc.createElement('button');
      authOpenPageBtn.type = 'button';
      authOpenPageBtn.className = 'acv-qsm-mini-link';
      authOpenPageBtn.setAttribute('data-testid', 'acv-browser-auth-open-btn');
      const openAuthIco = createIconSvgEl(doc, 'external', 13);
      if (openAuthIco) authOpenPageBtn.appendChild(openAuthIco);
      const authOpenPageBtnText = doc.createElement('span');
      authOpenPageBtn.appendChild(authOpenPageBtnText);
      authOpenPageBtn.addEventListener('click', () => {
        void openExternalUrlSafe(state.browserAuth.verificationUri || GITHUB_DEVICE_VERIFICATION_URL, opts);
      });

      const authCancelBtn = doc.createElement('button');
      authCancelBtn.type = 'button';
      authCancelBtn.className = 'acv-qsm-mini-link';
      authCancelBtn.setAttribute('data-testid', 'acv-browser-auth-cancel-btn');
      authCancelBtn.addEventListener('click', () => { void cancelBrowserAuthFlow(); });

      authCardActions.appendChild(authCopyBtn);
      authCardActions.appendChild(authOpenPageBtn);
      authCardActions.appendChild(authCancelBtn);
      authCodeRow.appendChild(authCodeEl);
      authCodeRow.appendChild(authCardActions);

      const authCardStatus = doc.createElement('div');
      authCardStatus.className = 'acv-qsm-auth-card-status';
      authCardStatus.setAttribute('data-testid', 'acv-browser-auth-status');

      authCard.appendChild(authCardTitle);
      authCard.appendChild(authCodeRow);
      authCard.appendChild(authCardStatus);
      bodyScroll.appendChild(authCard);

      const tokenBox = doc.createElement('div');
      tokenBox.className = 'acv-qsm-token-box';
      const tokenToggle = doc.createElement('button');
      tokenToggle.type = 'button';
      tokenToggle.className = 'acv-qsm-token-toggle';
      tokenToggle.setAttribute('data-testid', 'acv-submit-token-toggle');
      tokenToggle.setAttribute('aria-expanded', 'false');
      tokenToggle.setAttribute('aria-controls', 'acv-submit-token-panel');
      const tokenToggleLabel = doc.createElement('span');
      const tokenToggleChevron = doc.createElement('span');
      tokenToggle.appendChild(tokenToggleLabel);
      tokenToggle.appendChild(tokenToggleChevron);
      tokenToggle.addEventListener('click', () => {
        if (disposed || !refs) return;
        state.tokenExpanded = !state.tokenExpanded;
        refs.tokenPanel.hidden = !state.tokenExpanded;
        refs.tokenToggle.setAttribute('aria-expanded', state.tokenExpanded ? 'true' : 'false');
        refs.tokenToggleChevron.textContent = state.tokenExpanded ? '▾' : '▸';
      });

      const tokenPanel = doc.createElement('div');
      tokenPanel.id = 'acv-submit-token-panel';
      tokenPanel.className = 'acv-qsm-token-panel';
      tokenPanel.hidden = true;
      const tokenInput = doc.createElement('input');
      tokenInput.type = 'password';
      tokenInput.className = 'acv-qsm-input';
      tokenInput.setAttribute('data-testid', 'acv-submit-token-input');
      tokenInput.setAttribute('autocomplete', 'off');
      tokenInput.addEventListener('input', () => {
        const nextReady = hasInlineDirectChannel();
        if (nextReady !== lastDirectChannelReady) {
          syncChannelStatusAndSubmitState();
        }
      });

      const tokenMeta = doc.createElement('div');
      tokenMeta.className = 'acv-qsm-token-meta';
      const tokenSaveLabel = doc.createElement('label');
      tokenSaveLabel.className = 'acv-qsm-checkbox-label';
      const tokenSaveCheckbox = doc.createElement('input');
      tokenSaveCheckbox.type = 'checkbox';
      tokenSaveCheckbox.className = 'acv-qsm-checkbox';
      tokenSaveCheckbox.setAttribute('data-testid', 'acv-submit-token-save');
      const tokenSaveText = doc.createElement('span');
      tokenSaveLabel.appendChild(tokenSaveCheckbox);
      tokenSaveLabel.appendChild(tokenSaveText);

      const tokenClearBtn = doc.createElement('button');
      tokenClearBtn.type = 'button';
      tokenClearBtn.className = 'acv-qsm-mini-link';
      tokenClearBtn.setAttribute('data-testid', 'acv-submit-token-clear');
      tokenClearBtn.hidden = true;
      tokenClearBtn.addEventListener('click', async () => {
        if (disposed || !refs) return;
        bumpAuthMutationEpoch();
        if (typeof opts.clearSavedToken === 'function') {
          try { await Promise.resolve(opts.clearSavedToken()); } catch { }
        }
        if (disposed || !refs) return;
        bumpAuthMutationEpoch();
        state.capability.hasSavedToken = false;
        if (!state.capability.ghAuthenticated && !state.capability.oauthAuthenticated) {
          state.capability.authSource = '';
          state.capability.connectedLogin = '';
        }
        tokenInput.value = '';
        showAlert(tr(currentT, 'quickPortal.modal.tokenCleared'), 'info');
        syncDynamicLabels();
      });

      tokenMeta.appendChild(tokenSaveLabel);
      tokenMeta.appendChild(tokenClearBtn);
      tokenPanel.appendChild(tokenInput);
      tokenPanel.appendChild(tokenMeta);
      tokenBox.appendChild(tokenToggle);
      tokenBox.appendChild(tokenPanel);
      bodyScroll.appendChild(tokenBox);

      const alertEl = doc.createElement('div');
      alertEl.className = 'acv-qsm-alert';
      alertEl.setAttribute('data-testid', 'acv-submit-error');
      alertEl.hidden = true;
      bodyScroll.appendChild(alertEl);

      const successEl = doc.createElement('div');
      successEl.className = 'acv-qsm-success';
      successEl.setAttribute('data-testid', 'acv-submit-success');
      successEl.hidden = true;
      const successText = doc.createElement('span');
      successText.setAttribute('data-testid', 'acv-submit-success-text');
      const successActions = doc.createElement('div');
      successActions.className = 'acv-qsm-success-actions';
      const successOpenBtn = doc.createElement('button');
      successOpenBtn.type = 'button';
      successOpenBtn.className = 'acv-qsm-mini-link';
      successOpenBtn.setAttribute('data-testid', 'acv-submit-success-open');
      successOpenBtn.addEventListener('click', () => {
        const u = successOpenBtn.getAttribute('data-created-url') || state.lastCreated?.url || '';
        if (u) void openExternalUrlSafe(u, opts);
      });
      const successAnotherBtn = doc.createElement('button');
      successAnotherBtn.type = 'button';
      successAnotherBtn.className = 'acv-qsm-mini-link';
      successAnotherBtn.setAttribute('data-testid', 'acv-submit-success-another');
      successAnotherBtn.addEventListener('click', () => {
        clearAlerts();
        if (state.activeTab === 'pr') {
          prTitleInput.value = '';
          prBodyInput.value = '';
          prTitleInput.focus?.();
        } else {
          issueTitleInput.value = '';
          issueBodyInput.value = '';
          issueTitleInput.focus?.();
        }
      });
      successActions.appendChild(successOpenBtn);
      successActions.appendChild(successAnotherBtn);
      successEl.appendChild(successText);
      successEl.appendChild(successActions);
      bodyScroll.appendChild(successEl);

      const issuePanel = doc.createElement('div');
      issuePanel.id = 'acv-submit-panel-issue';
      issuePanel.className = 'acv-qsm-panel';
      issuePanel.setAttribute('role', 'tabpanel');
      issuePanel.setAttribute('aria-labelledby', 'acv-submit-tab-issue');
      issuePanel.setAttribute('data-testid', 'acv-submit-panel-issue');

      const segGroup = doc.createElement('div');
      segGroup.className = 'acv-qsm-seg-group';
      const mkCatBtn = (cat) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'acv-qsm-seg-btn';
        b.setAttribute('data-category', cat);
        b.setAttribute('data-testid', `acv-issue-cat-${cat}`);
        b.addEventListener('click', () => {
          if (state.issueCategory === cat) return;
          state.issueCategory = cat;
          syncCategoryVisualsOnly(false);
        });
        return b;
      };
      const catFeedbackBtn = mkCatBtn('feedback');
      const catBugBtn = mkCatBtn('bug');
      const catFeatureBtn = mkCatBtn('feature');
      segGroup.appendChild(catFeedbackBtn);
      segGroup.appendChild(catBugBtn);
      segGroup.appendChild(catFeatureBtn);
      issuePanel.appendChild(segGroup);

      const issueTitleField = doc.createElement('div');
      issueTitleField.className = 'acv-qsm-field';
      const issueTitleLabel = doc.createElement('label');
      issueTitleLabel.className = 'acv-qsm-label';
      const issueTitleInput = doc.createElement('input');
      issueTitleInput.type = 'text';
      issueTitleInput.className = 'acv-qsm-input';
      issueTitleInput.setAttribute('data-testid', 'acv-issue-title-input');
      issueTitleInput.setAttribute('maxlength', String(TITLE_MAX_LEN));
      issueTitleField.appendChild(issueTitleLabel);
      issueTitleField.appendChild(issueTitleInput);
      issuePanel.appendChild(issueTitleField);

      const issueBodyField = doc.createElement('div');
      issueBodyField.className = 'acv-qsm-field';
      const issueBodyLabel = doc.createElement('label');
      issueBodyLabel.className = 'acv-qsm-label';
      const issueBodyInput = doc.createElement('textarea');
      issueBodyInput.className = 'acv-qsm-textarea';
      issueBodyInput.setAttribute('data-testid', 'acv-issue-body-input');
      issueBodyInput.setAttribute('maxlength', String(BODY_MAX_LEN));
      issueBodyField.appendChild(issueBodyLabel);
      issueBodyField.appendChild(issueBodyInput);
      issuePanel.appendChild(issueBodyField);

      const envBadgeEl = doc.createElement('div');
      envBadgeEl.className = 'acv-qsm-env-tag';
      envBadgeEl.setAttribute('data-testid', 'acv-submit-env-badge');
      issuePanel.appendChild(envBadgeEl);

      const issueActions = doc.createElement('div');
      issueActions.className = 'acv-qsm-actions';
      const issueSubmitBtn = doc.createElement('button');
      issueSubmitBtn.type = 'button';
      issueSubmitBtn.className = 'acv-qsm-btn-primary';
      issueSubmitBtn.setAttribute('data-testid', 'acv-issue-submit-btn');
      issueSubmitBtn.addEventListener('click', () => { void handleSubmitIssue(); });

      const issueWebBtn = doc.createElement('button');
      issueWebBtn.type = 'button';
      issueWebBtn.className = 'acv-qsm-btn-secondary';
      issueWebBtn.setAttribute('data-testid', 'acv-issue-web-fallback-btn');
      issueWebBtn.addEventListener('click', () => { void openWebIssueFallback(); });

      const issueXBtn = doc.createElement('button');
      issueXBtn.type = 'button';
      issueXBtn.className = 'acv-qsm-btn-x';
      issueXBtn.setAttribute('data-testid', 'acv-issue-x-channel-btn');
      const issueXIco = createIconSvgEl(doc, 'x', 13);
      if (issueXIco) issueXBtn.appendChild(issueXIco);
      const issueXBtnText = doc.createElement('span');
      issueXBtn.appendChild(issueXBtnText);
      issueXBtn.addEventListener('click', () => { void openAuthorXChannel(); });

      issueActions.appendChild(issueSubmitBtn);
      issueActions.appendChild(issueWebBtn);
      issueActions.appendChild(issueXBtn);
      issuePanel.appendChild(issueActions);
      bodyScroll.appendChild(issuePanel);

      const prPanel = doc.createElement('div');
      prPanel.id = 'acv-submit-panel-pr';
      prPanel.className = 'acv-qsm-panel';
      prPanel.setAttribute('role', 'tabpanel');
      prPanel.setAttribute('aria-labelledby', 'acv-submit-tab-pr');
      prPanel.setAttribute('data-testid', 'acv-submit-panel-pr');
      prPanel.hidden = true;

      const prBranchRow = doc.createElement('div');
      prBranchRow.className = 'acv-qsm-field-row';

      const prHeadField = doc.createElement('div');
      prHeadField.className = 'acv-qsm-field';
      const prHeadLabel = doc.createElement('label');
      prHeadLabel.className = 'acv-qsm-label';
      const prHeadInput = doc.createElement('input');
      prHeadInput.type = 'text';
      prHeadInput.className = 'acv-qsm-input';
      prHeadInput.setAttribute('data-testid', 'acv-pr-head-input');
      prHeadField.appendChild(prHeadLabel);
      prHeadField.appendChild(prHeadInput);

      const prBaseField = doc.createElement('div');
      prBaseField.className = 'acv-qsm-field';
      const prBaseLabel = doc.createElement('label');
      prBaseLabel.className = 'acv-qsm-label';
      const prBaseInput = doc.createElement('input');
      prBaseInput.type = 'text';
      prBaseInput.className = 'acv-qsm-input';
      prBaseInput.value = 'main';
      prBaseInput.setAttribute('data-testid', 'acv-pr-base-input');
      prBaseField.appendChild(prBaseLabel);
      prBaseField.appendChild(prBaseInput);

      prBranchRow.appendChild(prHeadField);
      prBranchRow.appendChild(prBaseField);
      prPanel.appendChild(prBranchRow);

      const prTitleField = doc.createElement('div');
      prTitleField.className = 'acv-qsm-field';
      const prTitleLabel = doc.createElement('label');
      prTitleLabel.className = 'acv-qsm-label';
      const prTitleInput = doc.createElement('input');
      prTitleInput.type = 'text';
      prTitleInput.className = 'acv-qsm-input';
      prTitleInput.setAttribute('data-testid', 'acv-pr-title-input');
      prTitleInput.setAttribute('maxlength', String(TITLE_MAX_LEN));
      prTitleField.appendChild(prTitleLabel);
      prTitleField.appendChild(prTitleInput);
      prPanel.appendChild(prTitleField);

      const prBodyField = doc.createElement('div');
      prBodyField.className = 'acv-qsm-field';
      const prBodyLabel = doc.createElement('label');
      prBodyLabel.className = 'acv-qsm-label';
      const prBodyInput = doc.createElement('textarea');
      prBodyInput.className = 'acv-qsm-textarea';
      prBodyInput.setAttribute('data-testid', 'acv-pr-body-input');
      prBodyInput.setAttribute('maxlength', String(BODY_MAX_LEN));
      prBodyField.appendChild(prBodyLabel);
      prBodyField.appendChild(prBodyInput);
      prPanel.appendChild(prBodyField);

      const prChecklistLabel = doc.createElement('label');
      prChecklistLabel.className = 'acv-qsm-checkbox-label';
      const prChecklistCheckbox = doc.createElement('input');
      prChecklistCheckbox.type = 'checkbox';
      prChecklistCheckbox.className = 'acv-qsm-checkbox';
      prChecklistCheckbox.checked = true;
      prChecklistCheckbox.setAttribute('data-testid', 'acv-pr-checklist-checkbox');
      const prChecklistText = doc.createElement('span');
      prChecklistLabel.appendChild(prChecklistCheckbox);
      prChecklistLabel.appendChild(prChecklistText);
      prPanel.appendChild(prChecklistLabel);

      const prActions = doc.createElement('div');
      prActions.className = 'acv-qsm-actions';
      const prSubmitBtn = doc.createElement('button');
      prSubmitBtn.type = 'button';
      prSubmitBtn.className = 'acv-qsm-btn-primary is-pr';
      prSubmitBtn.setAttribute('data-testid', 'acv-pr-submit-btn');
      prSubmitBtn.addEventListener('click', () => { void handleSubmitPr(); });

      const prWebBtn = doc.createElement('button');
      prWebBtn.type = 'button';
      prWebBtn.className = 'acv-qsm-btn-secondary';
      prWebBtn.setAttribute('data-testid', 'acv-pr-web-fallback-btn');
      prWebBtn.addEventListener('click', () => { void openWebPrFallback(); });

      const prXBtn = doc.createElement('button');
      prXBtn.type = 'button';
      prXBtn.className = 'acv-qsm-btn-x';
      prXBtn.setAttribute('data-testid', 'acv-pr-x-channel-btn');
      const prXIco = createIconSvgEl(doc, 'x', 13);
      if (prXIco) prXBtn.appendChild(prXIco);
      const prXBtnText = doc.createElement('span');
      prXBtn.appendChild(prXBtnText);
      prXBtn.addEventListener('click', () => { void openAuthorXChannel(); });

      prActions.appendChild(prSubmitBtn);
      prActions.appendChild(prWebBtn);
      prActions.appendChild(prXBtn);
      prPanel.appendChild(prActions);

      const aiBox = doc.createElement('div');
      aiBox.className = 'acv-qsm-ai-box';
      const aiHeading = doc.createElement('div');
      aiHeading.className = 'acv-qsm-ai-heading';
      const aiActions = doc.createElement('div');
      aiActions.className = 'acv-qsm-ai-actions';

      const aiCopyBtn = doc.createElement('button');
      aiCopyBtn.type = 'button';
      aiCopyBtn.className = 'acv-qsm-ai-btn';
      aiCopyBtn.setAttribute('data-testid', 'acv-modal-copy-ai-prompt-btn');
      aiCopyBtn.addEventListener('click', () => {
        const draftFeature = String(prTitleInput.value || issueTitleInput.value || '').trim();
        const promptText = buildAiPrPrompt(getMeta(), { t: currentT, featureTitle: draftFeature });
        const runCopy = async () => {
          if (disposed || !refs) return;
          const ok = await copyTextSafe(promptText, { ...opts, document: doc });
          if (disposed || !refs) return;
          if (aiCopiedTimer) clearTimeout(aiCopiedTimer);
          aiCopyBtn.classList.toggle('is-copied', Boolean(ok));
          aiCopyBtn.textContent = ok
            ? tr(currentT, 'quickPortal.settings.copied')
            : tr(currentT, 'quickPortal.settings.copyFailed');
          aiCopiedTimer = setTimeout(() => {
            aiCopiedTimer = null;
            if (disposed || !refs) return;
            aiCopyBtn.classList.remove('is-copied');
            aiCopyBtn.textContent = tr(currentT, 'quickPortal.modal.copyAiCodePrompt');
          }, feedbackMs);
        };
        void runCopy();
      });

      const aiContributingBtn = doc.createElement('button');
      aiContributingBtn.type = 'button';
      aiContributingBtn.className = 'acv-qsm-ai-btn';
      aiContributingBtn.setAttribute('data-testid', 'acv-modal-contributing-btn');
      aiContributingBtn.addEventListener('click', () => {
        void openExternalUrlSafe(buildQuickPrUrl('contributing'), opts);
      });

      const aiGuestbookBtn = doc.createElement('button');
      aiGuestbookBtn.type = 'button';
      aiGuestbookBtn.className = 'acv-qsm-ai-btn';
      aiGuestbookBtn.setAttribute('data-testid', 'acv-modal-guestbook-btn');
      aiGuestbookBtn.addEventListener('click', () => {
        void openExternalUrlSafe(buildGuestbookUrl(), opts);
      });

      aiActions.appendChild(aiCopyBtn);
      aiActions.appendChild(aiContributingBtn);
      aiActions.appendChild(aiGuestbookBtn);
      aiBox.appendChild(aiHeading);
      aiBox.appendChild(aiActions);
      prPanel.appendChild(aiBox);
      bodyScroll.appendChild(prPanel);

      card.appendChild(bodyScroll);
      backdropEl.appendChild(card);
      mountRoot.appendChild(backdropEl);

      const attachGlider = resolveMagneticSegmentedGlider();
      if (typeof attachGlider === 'function') {
        try { tabGliderCtrl = attachGlider(tabsBar, '.acv-qsm-tab', { immediate: true }); } catch { }
        try { catGliderCtrl = attachGlider(segGroup, '.acv-qsm-seg-btn', { immediate: true }); } catch { }
      }

      refs = {
        card,
        titleEl,
        closeBtn,
        tabsBar,
        tabIssueBtn,
        tabPrBtn,
        statusRow,
        statusDot,
        statusText,
        disconnectBtn,
        recheckBtn,
        browserAuthCta,
        browserAuthBtn,
        browserAuthBtnText,
        authCard,
        authCardTitle,
        authCodeEl,
        authCopyBtn,
        authCopyBtnText,
        authOpenPageBtn,
        authOpenPageBtnText,
        authCancelBtn,
        authCardStatus,
        tokenToggle,
        tokenToggleLabel,
        tokenToggleChevron,
        tokenPanel,
        tokenInput,
        tokenSaveCheckbox,
        tokenSaveText,
        tokenClearBtn,
        alertEl,
        successEl,
        successText,
        successOpenBtn,
        successAnotherBtn,
        issuePanel,
        catFeedbackBtn,
        catBugBtn,
        catFeatureBtn,
        issueTitleLabel,
        issueTitleInput,
        issueBodyLabel,
        issueBodyInput,
        envBadgeEl,
        issueSubmitBtn,
        issueWebBtn,
        issueXBtn,
        issueXBtnText,
        prPanel,
        prHeadLabel,
        prHeadInput,
        prBaseLabel,
        prBaseInput,
        prTitleLabel,
        prTitleInput,
        prBodyLabel,
        prBodyInput,
        prChecklistCheckbox,
        prChecklistText,
        prSubmitBtn,
        prWebBtn,
        prXBtn,
        prXBtnText,
        aiHeading,
        aiCopyBtn,
        aiContributingBtn,
        aiGuestbookBtn
      };
      return backdropEl;
    };

    async function refreshStatus(force = false) {
      if (disposed) return null;
      if (typeof opts.getStatus !== 'function') {
        state.checkingStatus = false;
        syncChannelStatusAndSubmitState();
        return { ...state.capability };
      }
      const reqSeq = ++statusReqSeq;
      const reqEpoch = authMutationEpoch;
      state.checkingStatus = true;
      syncChannelStatusAndSubmitState();
      try {
        const res = await Promise.resolve(opts.getStatus({ force: Boolean(force) }));
        if (disposed || reqSeq !== statusReqSeq || reqEpoch !== authMutationEpoch) {
          return { ...state.capability };
        }
        if (res && typeof res === 'object') {
          const ghLogin = typeof res.ghLogin === 'string' ? res.ghLogin.trim() : '';
          const oauthLogin = typeof res.oauthLogin === 'string' ? res.oauthLogin.trim() : '';
          const connectedLogin = typeof res.connectedLogin === 'string' && res.connectedLogin.trim()
            ? res.connectedLogin.trim()
            : (ghLogin || oauthLogin);
          state.capability = {
            ghAvailable: Boolean(res.ghAvailable),
            ghAuthenticated: Boolean(res.ghAuthenticated),
            ghLogin,
            oauthAuthenticated: Boolean(res.oauthAuthenticated),
            oauthLogin,
            hasSavedToken: Boolean(res.hasSavedToken),
            authSource: typeof res.authSource === 'string' ? res.authSource : '',
            connectedLogin
          };
          if (connectedLogin && refs?.prHeadInput && !String(refs.prHeadInput.value || '').trim()) {
            refs.prHeadInput.placeholder = `${connectedLogin}:feat/my-feature`;
          }
        }
      } catch {
      } finally {
        if (!disposed && reqSeq === statusReqSeq && reqEpoch === authMutationEpoch) {
          state.checkingStatus = false;
          syncChannelStatusAndSubmitState();
        }
      }
      return { ...state.capability };
    }

    function setTab(tab, tabOpts = {}) {
      if (disposed) return;
      const nextTab = tab === 'pr' ? 'pr' : 'issue';
      const focusTab = Boolean(tabOpts && tabOpts.focusTab);
      if (state.activeTab === nextTab) {
        if (focusTab && state.open && refs) {
          (nextTab === 'pr' ? refs.tabPrBtn : refs.tabIssueBtn)?.focus?.();
        }
        return;
      }
      state.activeTab = nextTab;
      syncTabAndCategoryVisuals();
      clearAlerts();
      if (state.open && refs) {
        if (focusTab) {
          (state.activeTab === 'pr' ? refs.tabPrBtn : refs.tabIssueBtn)?.focus?.();
        } else if (state.activeTab === 'pr') {
          refs.prHeadInput?.focus?.();
        } else {
          refs.issueTitleInput?.focus?.();
        }
      }
    }

    function open(tab = 'issue', prefill = {}) {
      if (disposed) return false;
      const modal = ensureDom();
      if (!modal || !refs) return false;
      if (!state.open) {
        const explicitTrigger = prefill && prefill.triggerElement && typeof prefill.triggerElement.focus === 'function'
          ? prefill.triggerElement
          : null;
        const activeBefore = getDeepActiveElement(doc);
        const candidate = explicitTrigger || activeBefore;
        previousFocusEl = (candidate && !isNodeInside(modal, candidate)) ? candidate : null;
      }
      state.open = true;
      state.activeTab = tab === 'pr' ? 'pr' : 'issue';

      if (prefill && typeof prefill === 'object') {
        if (typeof prefill.category === 'string' && Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY_PREFIX, prefill.category)) {
          state.issueCategory = prefill.category;
        }
        if (typeof prefill.title === 'string') {
          if (state.activeTab === 'pr') refs.prTitleInput.value = prefill.title;
          else refs.issueTitleInput.value = prefill.title;
        }
        if (typeof prefill.body === 'string') {
          if (state.activeTab === 'pr') refs.prBodyInput.value = prefill.body;
          else refs.issueBodyInput.value = prefill.body;
        }
        if (typeof prefill.head === 'string') refs.prHeadInput.value = prefill.head;
        if (typeof prefill.base === 'string' && prefill.base.trim()) refs.prBaseInput.value = prefill.base.trim();
      }

      syncTheme();
      syncDynamicLabels();
      modal.hidden = false;
      syncTabAndCategoryVisuals({ immediate: true });
      clearAlerts();
      bindEscListener();
      if (state.activeTab === 'pr') {
        refs.prHeadInput?.focus?.();
      } else {
        refs.issueTitleInput?.focus?.();
      }
      try { opts.onOpenChange?.(true, state.activeTab); } catch { }
      if (typeof opts.getStatus === 'function') {
        void refreshStatus(false);
      }
      return true;
    }

    function close() {
      if (!state.open && (!backdropEl || backdropEl.hidden)) return false;
      state.open = false;
      if (backdropEl) backdropEl.hidden = true;
      unbindEscListener();
      if (state.browserAuth.active || state.browserAuth.starting) {
        void cancelBrowserAuthFlow();
      } else {
        stopAuthPolling();
      }
      const restoreTarget = previousFocusEl;
      previousFocusEl = null;
      if (restoreTarget && typeof restoreTarget.focus === 'function' && restoreTarget.isConnected !== false) {
        try { restoreTarget.focus({ preventScroll: true }); } catch { try { restoreTarget.focus(); } catch { } }
      }
      try { opts.onOpenChange?.(false, state.activeTab); } catch { }
      return true;
    }

    function setTranslator(tFn) {
      if (typeof tFn === 'function') currentT = tFn;
      if (refs) {
        syncDynamicLabels(true);
        syncTabAndCategoryVisuals({ immediate: true });
      }
    }

    function render() {
      if (!refs) return false;
      syncTheme();
      syncDynamicLabels(true);
      syncTabAndCategoryVisuals({ immediate: true });
      return true;
    }

    function dispose() {
      disposed = true;
      stopAuthPolling();
      if (state.browserAuth.sessionId && typeof opts.cancelBrowserAuth === 'function') {
        try { void Promise.resolve(opts.cancelBrowserAuth({ sessionId: state.browserAuth.sessionId })); } catch { }
      }
      resetBrowserAuthState();
      unbindEscListener();
      if (aiCopiedTimer) {
        clearTimeout(aiCopiedTimer);
        aiCopiedTimer = null;
      }
      if (authCodeCopiedTimer) {
        clearTimeout(authCodeCopiedTimer);
        authCodeCopiedTimer = null;
      }
      try { tabGliderCtrl?.destroy?.(); } catch { }
      try { catGliderCtrl?.destroy?.(); } catch { }
      tabGliderCtrl = null;
      catGliderCtrl = null;
      try { backdropEl?.remove?.(); } catch { }
      backdropEl = null;
      refs = null;
      previousFocusEl = null;
      state.open = false;
    }

    return {
      open,
      close,
      setTab,
      refreshStatus,
      setTranslator,
      syncTheme,
      render,
      isOpen: () => state.open,
      getActiveTab: () => state.activeTab,
      getState: () => ({
        ...state,
        capability: { ...state.capability },
        browserAuth: { ...state.browserAuth },
        lastCreated: state.lastCreated ? { ...state.lastCreated } : null
      }),
      getModalElement: () => backdropEl,
      startBrowserAuthFlow,
      pollBrowserAuthOnce,
      cancelBrowserAuthFlow,
      disconnectGithubAuth,
      submitIssue: handleSubmitIssue,
      submitPr: handleSubmitPr,
      openWebIssueFallback,
      openWebPrFallback,
      openAuthorXChannel,
      dispose
    };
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
      } else if (opts.composerController && typeof opts.composerController.open === 'function') {
        try { opts.composerController.open('issue', { triggerElement: issueBtn }); } catch { }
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
      } else if (opts.composerController && typeof opts.composerController.open === 'function') {
        try { opts.composerController.open('pr', { triggerElement: prBtn }); } catch { }
      } else {
        void openExternalUrlSafe(targetUrl, opts);
      }
    });

    group.appendChild(issueBtn);
    group.appendChild(prBtn);
    return group;
  }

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

  function buildCompactQuickPortalEl(doc, opts = {}) {
    if (!doc || typeof doc.createElement !== 'function') return null;
    return createQuickPillPair(doc, {
      ...opts,
      compact: true
    });
  }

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

  function initQuickPortalSettings(root, callbacks = {}) {
    if (!root) return null;
    const bar = byId(root, 'ag-ns-quick-portal-bar');
    if (!bar || bar.__acvQuickPortalBound) return bar?.__acvQuickPortalCtrl || null;
    bar.__acvQuickPortalBound = true;

    let copiedTimer = null;
    let disposed = false;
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
      } else if (callbacks.composerController && typeof callbacks.composerController.open === 'function') {
        try { callbacks.composerController.open('issue', { triggerElement: issueBtn }); } catch { }
      } else {
        void openExternalUrlSafe(url, callbacks);
      }
    });

    prBtn?.addEventListener?.('click', () => {
      const url = buildQuickPrUrl('contributing');
      if (typeof callbacks.onOpenPr === 'function') {
        try { callbacks.onOpenPr(url); } catch { }
      } else if (callbacks.composerController && typeof callbacks.composerController.open === 'function') {
        try { callbacks.composerController.open('pr', { triggerElement: prBtn }); } catch { }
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
        if (disposed) return false;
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
        if (disposed) return false;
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
        disposed = true;
        restoreCopyBtnState();
      }
    };
    bar.__acvQuickPortalCtrl = ctrl;
    return ctrl;
  }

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
    GITHUB_DEVICE_VERIFICATION_URL,
    AUTHOR_X_HANDLE,
    AUTHOR_X_URL,
    AUTHOR_X_INTENT_URL,
    NARROW_WIDTH_PX,
    DEFAULT_COPIED_FEEDBACK_MS,
    ISSUE_CATEGORY_PREFIX,
    normalizePlatformName,
    sanitizeRuntimeMeta,
    formatRuntimeMetaCompact,
    formatQuickIssueTitle,
    validatePrHeadSpec,
    validatePrBaseSpec,
    ensurePrChecklist,
    buildQuickIssueEnvHeader,
    buildQuickIssueUrl,
    buildQuickPrComparePrefillUrl,
    buildQuickPrUrl,
    buildGuestbookUrl,
    buildAuthorXRequestUrl,
    buildAiPrPrompt,
    isSafeHttpsUrl,
    openExternalUrlSafe,
    copyTextSafe,
    buildQuickPortalCss,
    createQuickSubmitModalController,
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
