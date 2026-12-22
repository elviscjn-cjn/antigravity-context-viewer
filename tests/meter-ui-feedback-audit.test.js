'use strict';
/**
 * 任务 13（v0.9.4 发布前）自动化交互反馈测试套件：
 * 1. 公共异步反馈函数 runWithFeedback 单元测试（<100ms 加载态、防重入、成功/无变化/失败 3 秒提示与失败恢复）；
 * 2. 开关关闭时「导入当前账号」正常可用且向 *.googleapis.com 发出 0 次真实请求；
 * 3. 普通窗口（1280x860）与最大化窗口（1920x1080）双状态下，全插件 21 个页面/视图 1,100+ 可交互元素全量盘点与动态点击检查（0 失败、0 真实请求）。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const uiFeedback = require('../src/renderer/ui-feedback');
const accountsMod = require('../lib/meter-accounts');
const contextSettingsUi = require('../src/renderer/context-settings-ui');

test('公共异步函数 runWithFeedback: <100ms 加载态、防重复点击、成功/无变化/失败 3 秒提示与失败恢复', async () => {
  const toasts = [];
  const makeFakeBtn = (text) => {
    const attrs = new Map();
    const cls = new Set();
    return {
      textContent: text,
      disabled: false,
      dataset: {},
      children: [],
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      classList: {
        add(c) { cls.add(c); },
        remove(c) { cls.delete(c); },
        contains(c) { return cls.has(c); }
      }
    };
  };

  // 1) 成功 + 防重入
  const btn = makeFakeBtn('刷新数据');
  let resolveFn = null;
  let callCount = 0;
  const p1 = uiFeedback.runWithFeedback(btn, () => {
    callCount += 1;
    return new Promise((resolve) => { resolveFn = resolve; });
  }, {
    loadingText: '刷新中…',
    successText: (r) => r.added > 0 ? `已刷新 · 新增 ${r.added} 条` : '已经是最新',
    showToast: (msg, tone) => toasts.push({ msg, tone })
  });
  // 同步（0ms，远小于 100ms）进入加载态且禁用
  assert.equal(btn.disabled, true);
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  assert.equal(btn.getAttribute('data-ag-fb-loading'), 'true');
  assert.equal(btn.classList.contains('ag-fb-loading'), true);
  assert.equal(btn.textContent, '刷新中…');

  // 并发二次点击必须被拦截
  const p2 = await uiFeedback.runWithFeedback(btn, async () => { callCount += 1; return { ok: true }; });
  assert.equal(p2.busy, true);
  assert.equal(callCount, 1);

  resolveFn({ ok: true, added: 3 });
  await p1;
  assert.equal(btn.disabled, false);
  assert.equal(btn.getAttribute('aria-busy'), null);
  assert.equal(btn.textContent, '刷新数据');
  assert.deepEqual(toasts[toasts.length - 1], { msg: '已刷新 · 新增 3 条', tone: 'ok' });

  // 2) 无变化也要明确提示
  await uiFeedback.runWithFeedback(btn, async () => ({ ok: true, unchanged: true }), {
    loadingText: '刷新中…',
    unchangedText: '已经是最新',
    showToast: (msg, tone) => toasts.push({ msg, tone })
  });
  assert.deepEqual(toasts[toasts.length - 1], { msg: '已经是最新', tone: 'ok' });

  // 3) 失败后恢复可点击，并提示明确原因
  await uiFeedback.runWithFeedback(btn, async () => ({ ok: false, error: '网络超时' }), {
    loadingText: '同步中…',
    errorPrefix: '同步价格失败',
    showToast: (msg, tone) => toasts.push({ msg, tone })
  });
  assert.equal(btn.disabled, false, '失败后按钮必须恢复可再点状态');
  assert.equal(btn.textContent, '刷新数据');
  assert.deepEqual(toasts[toasts.length - 1], { msg: '同步价格失败：网络超时', tone: 'err' });
});

test('关闭「允许插件直接请求 Google 接口」时导入当前账号正常成功且发出 0 次 googleapis.com 请求', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-task13-import-'));
  try {
    const fetchCalls = [];
    const mockCredStore = {
      getPaths: () => ({
        desktopDbPath: path.join(tmpDir, 'nonexistent.vscdb'),
        oauthCredsPath: path.join(tmpDir, 'nonexistent-oauth.json'),
        googleAccountsPath: path.join(tmpDir, 'nonexistent-ga.json')
      }),
      readWindowsSystemCredential: () => ({
        token: {
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          expiry: new Date(Date.now() + 3600000).toISOString()
        },
        id_token: ''
      }),
      readMacKeychainCredential: () => null,
      captureSnapshot: () => ({}),
      restoreSnapshot: () => ({ ok: true }),
      applyCredential: () => ({ ok: true })
    };
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      directBackupAccountQuotaQueryEnabled: false,
      credentialStore: mockCredStore,
      getHostUserStatus: async () => ({ email: 'local-active@example.com', name: 'Local Active' }),
      fetch: async (url) => {
        fetchCalls.push(String(url));
        return { ok: true, status: 200, text: async () => '{}' };
      }
    });
    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, true, '关闭直接请求开关时导入当前账号必须成功');
    assert.equal(res.account?.email, 'local-active@example.com');
    assert.equal(fetchCalls.length, 0, '导入当前账号不得向 *.googleapis.com 发出任何请求');
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('全页面自动交互反馈检查：普通窗口与最大化窗口双状态全部通过（失败数为 0，真实请求为 0）', { timeout: 90000 }, async (t) => {
  const modUrl = pathToFileURL(path.join(__dirname, '..', 'scripts', 'audit-ui-interactions.mjs')).href;
  const { runFullUiAudit } = await import(modUrl);

  for (const mode of ['normal', 'maximized']) {
    const res = await runFullUiAudit({ windowMode: mode });
    assert.equal(res.realFetchCount, 0, `[${mode}] 测试期间真实接口请求数必须为 0`);
    assert.ok(res.totalCount >= 900, `[${mode}] 全量盘点元素总数应覆盖所有页面 (actual=${res.totalCount})`);
    assert.equal(res.summary.deadPointerCount, 0, `[${mode}] 不得存在看起来能点但无事件的元素: ${JSON.stringify(res.deadPointerItems)}`);
    assert.equal(res.summary.missingActiveCount, 0, `[${mode}] 所有可交互元素必须有纯 CSS :active 按压反馈`);
    assert.equal(res.summary.missingFocusCount, 0, `[${mode}] 所有可交互元素必须有 :focus-visible 焦点框`);
    assert.equal(res.summary.missingHoverCount, 0, `[${mode}] 所有可交互元素必须有悬停样式反馈`);
    assert.equal(res.summary.missingNoDragCount, 0, `[${mode}] 顶部覆层交互元素必须全部声明 no-drag: ${JSON.stringify(res.missingNoDrag)}`);
    assert.equal(res.summary.missingDisabledHintCount, 0, `[${mode}] 所有禁用按钮必须有原因提示: ${JSON.stringify(res.missingDisabledHint)}`);
    assert.ok(res.cssIntegrity.totalStyleCount >= 10, `[${mode}] 应覆盖全部插件注入 style 含 Shadow DOM (actual=${res.cssIntegrity.totalStyleCount})`);
    assert.ok(res.cssIntegrity.shadowStyleCount >= 5, `[${mode}] 应覆盖 Shadow DOM 内 style (actual=${res.cssIntegrity.shadowStyleCount})`);
    assert.equal(res.summary.cssFailedStyleCount, 0, `[${mode}] 所有插件注入 CSS 经 CSSStyleSheet.replaceSync 解析不得有语法损坏或丢规则: ${JSON.stringify(res.cssIntegrity.failedStyles)}`);
    assert.equal(res.summary.cssDroppedRuleCount, 0, `[${mode}] 插件注入 CSS 丢弃规则数必须为 0: ${JSON.stringify(res.cssIntegrity.failedStyles)}`);
    assert.equal(res.summary.settingsNavCheckTotal, 5, `[${mode}] 设置弹窗三项导航与切回宿主连续校验应为 5 步`);
    assert.equal(res.summary.settingsNavCheckFailed, 0, `[${mode}] 设置弹窗点击每个插件导航项必须可见且 hidden 时 computed display 必须为 none: ${JSON.stringify(res.settingsNavChecks.filter(x => !x.ok))}`);
    assert.equal(res.summary.dynamicCheckFailed, 0, `[${mode}] 动态自动点击检查必须全通过: ${JSON.stringify(res.failedDynamicChecks)}`);
  }
});

test('原生设置页 CSS :host 块完整且无块外残留，:host([hidden]) 规则保持有效', () => {
  const css = contextSettingsUi.buildNativeSettingsPageCss();
  assert.ok(css.includes(':host([hidden]) {\n  display: none !important;\n}'), ':host([hidden]) 隐藏规则必须完整存在');
  const hostMatch = css.match(/:host\s*\{([\s\S]*?)\}/);
  assert.ok(hostMatch, '必须存在 :host 规则块');
  assert.ok(hostMatch[1].includes('line-height: 1.45;'), 'line-height: 1.45 必须在 :host 块内部');
  assert.ok(hostMatch[1].includes('-webkit-font-smoothing: antialiased;'), '-webkit-font-smoothing: antialiased 必须在 :host 块内部');
  assert.ok(hostMatch[1].includes('-webkit-app-region: no-drag;'), ':host 块内部必须包含 no-drag');

  // 花括号平衡与块外无残留声明检查
  let depth = 0;
  let inComment = false;
  let inStr = null;
  let outsideBuf = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (inComment) {
      if (ch === '*' && next === '/') { inComment = false; i++; }
      continue;
    }
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '*') { inComment = true; i++; continue; }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === '{') {
      if (depth === 0) {
        assert.equal(outsideBuf.includes(';'), false, `选择器前发现块外残留声明: ${outsideBuf.trim().slice(0, 120)}`);
        outsideBuf = '';
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, '检测到多余的闭合花括号 }');
    } else if (depth === 0) {
      outsideBuf += ch;
    }
  }
  assert.equal(depth, 0, '检测到未闭合的花括号 {');
});

test('全插件所有文本输入框与文本域聚焦态无外圈强调色选定框（无 outline、无强调色 box-shadow 与强调色聚焦边框）', () => {
  const feedbackCss = uiFeedback.AG_UI_FEEDBACK_CSS;
  assert.doesNotMatch(
    feedbackCss,
    /(?:^|,\s*)(?:input|textarea):focus-visible\s*\{[^}]*outline:\s*2px\s+solid/m,
    'ui-feedback 公共样式不得将通用 input/textarea 纳入 2px 强调色 outline 规则'
  );
  assert.match(
    feedbackCss,
    /input:not\(\[type="checkbox"\]\)[^\{]*:focus-visible[\s\S]*?outline:\s*none\s*!important;[\s\S]*?box-shadow:\s*none\s*!important;/,
    'ui-feedback 公共样式应为文本类输入框提供统一的无选定框兜底规则'
  );
  assert.match(
    feedbackCss,
    /textarea:focus-visible[\s\S]*?outline:\s*none\s*!important;[\s\S]*?box-shadow:\s*none\s*!important;/,
    'ui-feedback 公共样式应为 textarea 提供统一的无选定框兜底规则'
  );

  const rendererDir = path.join(__dirname, '..', 'src', 'renderer');
  const files = fs.readdirSync(rendererDir).filter((f) => /\.(js|css)$/.test(f)).sort();
  const inputRuleRe = /([^{}\n]*(?:input(?!\[type=["'](?:checkbox|radio|range)["']\])|textarea|search|filter-input|unlock-input|fmt-input|px-input|sub-input|compact-input|custom-input|date-input|range-input|pb-url|ag-se-num|ag-se-text-input|ag-cp-input|ag-spd-input|om-collab-input|om-ctx-input|ag-plan-price-inline-input)[^{}\n]*:focus(?:-visible|-within)?[^{}]*)\{([^}]*)\}/gi;
  const violations = [];
  let matchedRules = 0;

  for (const file of files) {
    const src = fs.readFileSync(path.join(rendererDir, file), 'utf8');
    let m;
    while ((m = inputRuleRe.exec(src)) !== null) {
      const sel = m[1].trim().replace(/\s+/g, ' ');
      // 排除仅针对 checkbox/radio/range 滑块圆钮的选择器
      if (/\.ctx-toggle-input\b|input\[type=["'](?:checkbox|radio|range)["']\]|::-webkit-slider-thumb/.test(sel)) continue;
      // 排除搜索结果按钮等非文本输入元素（仅校验实际输入框选择器）
      if (/\.ag-search-result\b|data-ag-search-result/.test(sel)) continue;
      matchedRules += 1;
      const body = m[2].trim().replace(/\s+/g, ' ');
      const decls = body.split(';').map((s) => s.trim()).filter(Boolean);
      const hasBadOutline = decls.some((d) => {
        const kv = d.match(/^outline\s*:\s*(.+)$/i);
        if (!kv) return false;
        const val = kv[1].replace(/!important/i, '').trim().toLowerCase();
        return val !== 'none' && val !== '0' && val !== '0px';
      });
      const hasBadShadow = decls.some((d) => {
        const kv = d.match(/^box-shadow\s*:\s*(.+)$/i);
        if (!kv) return false;
        const val = kv[1].replace(/!important/i, '').trim().toLowerCase();
        return val !== 'none';
      });
      const hasAccentBorder = /border-color\s*:\s*[^;]*(?:accent|primary|3274f6|4f8cff|2563eb|10b981|60a5fa|ac-check)/i.test(body);
      if (hasBadOutline || hasBadShadow || hasAccentBorder) {
        violations.push({ file, sel, body, hasBadOutline, hasBadShadow, hasAccentBorder });
      }
    }
  }

  assert.ok(matchedRules >= 20, `应覆盖全插件各模块的文本输入框聚焦规则 (actual=${matchedRules})`);
  assert.deepEqual(violations, [], `以下文本输入框仍存在强调色选定框或外圈聚焦样式: ${JSON.stringify(violations, null, 2)}`);
});
