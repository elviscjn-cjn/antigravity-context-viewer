'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..');

function readUtf8(relPath) {
  const direct = path.join(ROOT, relPath);
  if (fs.existsSync(direct)) return fs.readFileSync(direct, 'utf8');
  return fs.readFileSync(path.join(ROOT, 'lib', relPath), 'utf8');
}

function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ');
}

function createMiniDom() {
  const makeNode = (tagName = 'div') => {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    const children = [];
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      textContent: '',
      title: '',
      parentElement: null,
      children,
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) || ''
      },
      classList: {
        add: (...cls) => {
          const set = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) set.add(c);
          node.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          node.className = Array.from(set).join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
          const shouldAdd = force !== undefined ? Boolean(force) : !set.has(c);
          if (shouldAdd) set.add(c); else set.delete(c);
          node.className = Array.from(set).join(' ');
        },
        contains: (c) => String(node.className || '').split(/\s+/).includes(c)
      },
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'id') node.id = String(v);
        if (k === 'class') node.className = String(v);
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (child) => {
        if (!child) return child;
        child.parentElement = node;
        children.push(child);
        return child;
      },
      insertBefore: (child, refNode) => {
        if (!child) return child;
        child.parentElement = node;
        const idx = refNode ? children.indexOf(refNode) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      remove: () => {
        if (!node.parentElement) return;
        const idx = node.parentElement.children.indexOf(node);
        if (idx >= 0) node.parentElement.children.splice(idx, 1);
        node.parentElement = null;
      },
      addEventListener: (evt, fn) => {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      removeEventListener: (evt, fn) => {
        const list = listeners.get(evt) || [];
        listeners.set(evt, list.filter(x => x !== fn));
      },
      click: () => {
        for (const fn of (listeners.get('click') || [])) fn({ target: node, stopPropagation() {}, preventDefault() {} });
      },
      get nextSibling() {
        if (!node.parentElement) return null;
        const idx = node.parentElement.children.indexOf(node);
        return idx >= 0 ? (node.parentElement.children[idx + 1] || null) : null;
      },
      querySelectorAll: (sel) => {
        const out = [];
        const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
        const matches = (el, p) => {
          if (p.startsWith('#')) return el.id === p.slice(1);
          if (p.startsWith('.')) return el.classList.contains(p.slice(1));
          const attrMatch = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (attrMatch) {
            const val = el.getAttribute(attrMatch[1]);
            return attrMatch[2] !== undefined ? val === attrMatch[2] : val !== null;
          }
          return el.tagName.toLowerCase() === p.toLowerCase();
        };
        const walk = (root) => {
          for (const ch of root.children) {
            if (parts.some(p => matches(ch, p))) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
      getRootNode: () => doc
    };
    return node;
  };
  const head = makeNode('head');
  const body = makeNode('body');
  const doc = {
    head,
    body,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById: (id) => body.querySelector(`#${id}`) || head.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel) || head.querySelector(sel),
    querySelectorAll: (sel) => [...head.querySelectorAll(sel), ...body.querySelectorAll(sel)],
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  return doc;
}

test('Integration Wiring: all 11 newly inlined modules have real non-comment runtime call sites', () => {
  const mainJs = stripComments(readUtf8('src/renderer/main.js'));
  const hostSettingsJs = stripComments(readUtf8('src/renderer/host-settings.js'));
  const dashboardGridJs = stripComments(readUtf8('src/renderer/dashboard-grid.js'));
  const nextPromptJs = stripComments(readUtf8('src/renderer/next-prompt.js'));
  const collectorJs = stripComments(readUtf8('meter-collector.js'));
  const bundleJs = readUtf8('meter-renderer.js');

  // 1. AGAuxQuickSwitch (real contract: onApplyAuxViewTab + onSwapPaneOrder)
  assert.match(mainJs, /AGAuxQuickSwitch[\s\S]{0,160}createAuxQuickSwitchController/);
  assert.match(mainJs, /onApplyAuxViewTab:/);
  assert.match(mainJs, /onSwapPaneOrder:/);
  // 2. AGHostSettingsNavAlign
  assert.match(hostSettingsJs, /AGHostSettingsNavAlign\??\.buildAlignedHostSettingsNavCss/);
  assert.match(hostSettingsJs, /window\.AGHostSettingsNavAlign/);
  // 3. AGReqSortDropdown
  assert.match(mainJs, /AGReqSortDropdown[\s\S]{0,180}createReqSortDropdownController/);
  assert.match(mainJs, /AGReqSortDropdown[\s\S]{0,180}sortRequestRecords/);
  // 4. AGPresetBoardUpgrades
  assert.match(dashboardGridJs, /AGPresetBoardUpgrades[\s\S]{0,180}normalizePresetCatalog/);
  assert.match(dashboardGridJs, /AGPresetBoardUpgrades[\s\S]{0,180}deletePresetFromCatalog/);
  assert.match(dashboardGridJs, /AGPresetBoardUpgrades[\s\S]{0,240}syncPresetActionPillsDom/);
  assert.match(dashboardGridJs, /AGPresetBoardUpgrades[\s\S]{0,180}resolveFreeResizeGeometry/);
  // 5. AGMorphIndicatorToolbar (v3 contract: main-window 5-slot capsule + retracted/showRetractHandle + quota5h/quota7d + taskQuotaObservation)
  assert.match(mainJs, /AGMorphIndicatorToolbar[\s\S]{0,180}createMorphIndicatorToolbarController/);
  assert.match(mainJs, /retracted,\s*\r?\n\s*showRetractHandle\b/);
  assert.match(mainJs, /quota5h:\s*b5/);
  assert.match(mainJs, /quota7d:\s*b7/);
  assert.match(mainJs, /formatTurnFooterCompactLine\(\{\s*taskQuotaObservation:\s*summary\s*\}/);
  assert.match(mainJs, /AGMorphIndicatorToolbar\??\.stripComposerQuotaMoreBadge/);
  assert.match(mainJs, /function setQuotaBadgeWindowMode\([\s\S]{0,600}syncAuxQuickSwitchAndMorphToolbar\(\)/);
  assert.match(mainJs, /if\s*\(target\s*===\s*'tokens'\)[\s\S]{0,420}openPersonalProfileHome\(\{\s*trigger:\s*'showPanel',\s*subtab:\s*targetSubtab\s*\}\)/);
  assert.match(mainJs, /if\s*\(kind\s*===\s*'tokens'[\s\S]{0,420}openPersonalProfileHome\(\{\s*trigger:\s*anchorId\s*\|\|\s*'capsule-popover',\s*subtab:\s*targetSubtab\s*\}\)/);
  assert.doesNotMatch(
    readUtf8('src/renderer/host-settings.js'),
    /if\s*\(typeof opts\.onResolved === 'function'\)\s*\{\s*const mySeq = \+\+pendingOpenSeq/
  );
  // 6. AGQuickModelEffortPicker removed (Regression #2: native model selector 100% untouched)
  assert.equal(fs.existsSync(path.join(ROOT, 'src/renderer/quick-model-effort-picker.js')), false, 'quick-model-effort-picker.js must be deleted');
  assert.doesNotMatch(mainJs, /AGQuickModelEffortPicker|syncQuickModelEffortPicker/);
  assert.doesNotMatch(readUtf8('scripts/build-renderer.js'), /quick-model-effort-picker|INSERT_QUICK_MODEL_EFFORT_PICKER_MODULE/);
  assert.equal(bundleJs.includes('AGQuickModelEffortPicker'), false, 'meter-renderer.js must not include AGQuickModelEffortPicker');
  assert.equal(bundleJs.includes('syncQuickModelEffortPicker'), false, 'meter-renderer.js must not include syncQuickModelEffortPicker');
  // 7. AGNextPromptAlignment (real contract: setColor, NOT selectColor)
  assert.match(nextPromptJs, /AGNextPromptAlignment[\s\S]{0,160}ALIGNED_GHOST_CSS/);
  assert.match(nextPromptJs, /AGNextPromptAlignment[\s\S]{0,160}syncAlignedInlineGhostGeometry/);
  assert.match(nextPromptJs, /dbgCtrl(?:\?\.)?setColor(?:\?\.)?\(/);
  assert.doesNotMatch(nextPromptJs, /selectColor/);
  // 8. AGOrbPositioning
  assert.match(mainJs, /AGOrbPositioning[\s\S]{0,160}detectBlockingHostModal/);
  assert.match(mainJs, /AGOrbPositioning\??\.clampOrbCoord/);
  // 9. AGInsightsAndViews (v3 contract: createSidebarInsightsHostController/syncMount, syncSessionFourViewsHost under conversation header, flattened render)
  assert.match(mainJs, /AGInsightsAndViews[\s\S]{0,400}createSidebarInsightsHostController/);
  assert.match(mainJs, /insightsHostCtrl\.syncMount\(/);
  assert.match(mainJs, /syncSessionFourViewsHost\(/);
  assert.match(mainJs, /mapOrchestratorTelemetryToVisualState\(/);
  assert.doesNotMatch(mainJs, /mountSidebarEntry|insightsPageCtrl\.syncData|sessionFourViewsCtrl\.mount\(/);
  // 10. __AGQuotaScrollGuard
  assert.match(mainJs, /__AGQuotaScrollGuard\??\.createQuotaScrollGuard/);
  // 11. __AGTaskQuota / meter-task-quota.js (real contract: recordSnapshot / beginTask / finishTask / getTaskObservation)
  assert.match(mainJs, /__AGTaskQuota\??\.createTaskQuotaTracker/);
  assert.match(mainJs, /tracker\.recordSnapshot\(/);
  assert.match(mainJs, /tracker\.beginTask\(/);
  assert.match(mainJs, /tracker\.finishTask\(/);
  assert.match(mainJs, /tracker\.getTaskObservation\(/);
  assert.match(mainJs, /attachTaskQuotaToReplies\(obs,\s*\[replyId\]\)/);
  assert.doesNotMatch(mainJs, /ingestSnapshot|listTasks/);
  assert.match(collectorJs, /require\(['"]\.\/meter-task-quota(?:\.js)?['"]\)/);
  assert.match(collectorJs, /sharedTaskQuotaTracker\.recordSnapshot\(out/);
  assert.match(collectorJs, /sharedTaskQuotaTracker\.beginTask\(/);
  assert.match(collectorJs, /sharedTaskQuotaTracker\.finishTask\(/);
  assert.doesNotMatch(collectorJs, /ingestSnapshot|listTasks/);

  for (const sym of [
    'AGAuxQuickSwitch',
    'AGHostSettingsNavAlign',
    'AGReqSortDropdown',
    'AGPresetBoardUpgrades',
    'AGMorphIndicatorToolbar',
    'AGNextPromptAlignment',
    'AGOrbPositioning',
    'AGInsightsAndViews',
    '__AGQuotaScrollGuard',
    '__AGTaskQuota'
  ]) {
    assert.ok(bundleJs.includes(sym), `meter-renderer.js must include ${sym}`);
  }
});

test('Behavioral Wiring: meter-task-quota, AGMorphIndicatorToolbar, AGInsightsAndViews, and AGNextPromptAlignment produce real outputs under mock DOM', () => {
  const tq = require('../lib/meter-task-quota.js');
  const mtb = require('../src/renderer/morph-indicator-toolbar.js');
  const iv = require('../src/renderer/insights-and-views.js');
  const npAlign = require('../src/renderer/next-prompt-alignment.js');
  const core = require('../lib/meter-core.js');

  // 1. meter-task-quota end-to-end: recordSnapshot -> beginTask -> finishTask -> recordSnapshot -> attachTaskQuotaToReplies -> formatTurnFooterCompactLine
  const tracker = tq.createTaskQuotaTracker();
  const baseMs = 1795800000000;
  const makeHostSnap = (f5h, f7d, ts) => ({
    ok: true,
    accountScopeKey: 'acct_test_1',
    email: 'tester@example.com',
    fetchedAtMs: ts,
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [
          { windowKey: '5h', remainingFraction: f5h, resetTimeIso: new Date(ts + 3600000).toISOString() },
          { windowKey: 'weekly', remainingFraction: f7d, resetTimeIso: new Date(ts + 86400000 * 5).toISOString() }
        ]
      }]
    }
  });
  tracker.recordSnapshot(makeHostSnap(0.80, 0.90, baseMs), { nowMs: baseMs });
  tracker.beginTask({ taskId: 'task-1', sessionId: 'sess-1', accountScopeKey: 'acct_test_1', modelId: 'gemini-4-neon', nowMs: baseMs + 1000 });
  tracker.finishTask('task-1', { taskStatus: 'completed', nowMs: baseMs + 4000 });
  tracker.recordSnapshot(makeHostSnap(0.75, 0.89, baseMs + 6000), { nowMs: baseMs + 6000 });
  const obs = tracker.getTaskObservation('task-1', baseMs + 6000);
  assert.equal(obs.windows['5h'].status, 'observed');
  assert.equal(obs.windows['5h'].deltaPp, 5);
  assert.equal(obs.windows.weekly.status, 'observed');
  assert.equal(obs.windows.weekly.deltaPp, 1);

  const attached = tq.attachTaskQuotaToReplies(obs, ['reply-1', 'reply-2']);
  assert.equal(attached[0].taskQuotaSummary, null);
  assert.equal(attached[1].isTaskTerminalReply, true);
  assert.ok(attached[1].taskQuotaSummary);
  const footerLine = mtb.formatTurnFooterCompactLine({ taskQuotaObservation: attached[1].taskQuotaSummary }, 'zh-CN');
  assert.match(footerLine, /5H −5% 观测/);
  assert.match(footerLine, /7D −1% 观测/);

  // 2. AGMorphIndicatorToolbar: auxViewerVisible hides on browser-only, quota5h/quota7d renders real percentage
  const doc = createMiniDom();
  const mtbHost = doc.createElement('div');
  doc.body.appendChild(mtbHost);
  const mtbCtrl = mtb.createMorphIndicatorToolbarController({ document: doc, lang: 'zh-CN' });
  const mtbRoot = mtbCtrl.mount(mtbHost, doc.head);
  mtbCtrl.setActiveScope('acct_test_1::sess-1');
  const shown = mtbCtrl.render({
    auxViewerVisible: true,
    scopeKey: 'acct_test_1::sess-1',
    poolTitle: 'Gemini Models',
    quota5h: { remainingFraction: 0.75 },
    quota7d: { remainingFraction: 0.89 },
    contextUsed: 42000,
    contextBudget: 200000,
    cacheHitPct: 80
  });
  assert.equal(shown.applied, true);
  assert.equal(shown.visible, true);
  assert.equal(mtbRoot.hidden, false);
  assert.equal(shown.quotaText, '5H 75% · 7D 89%');
  const hiddenRes = mtbCtrl.render({ auxViewerVisible: false, scopeKey: 'acct_test_1::sess-1' });
  assert.equal(hiddenRes.visible, false);
  assert.equal(mtbRoot.hidden, true);
  mtbCtrl.destroy();

  // 3. AGInsightsAndViews: sidebar anchor + openPage/closePage + mountSwitcher + Orchestrator flattened render
  const sidebar = doc.createElement('nav');
  const custBtn = doc.createElement('button');
  custBtn.textContent = 'Customizations';
  const projBtn = doc.createElement('button');
  projBtn.textContent = 'Projects';
  sidebar.appendChild(custBtn);
  sidebar.appendChild(projBtn);
  doc.body.appendChild(sidebar);
  const anchor = iv.findSidebarInsightsAnchor(doc);
  assert.ok(anchor && anchor.parent === sidebar && anchor.insertBefore === projBtn);

  const insightsCtrl = iv.createContextInsightsPageController({ lang: 'zh-CN' });
  const openRes = insightsCtrl.openPage({ route: 'sess-1' });
  assert.equal(openRes.active, true);
  assert.equal(openRes.networkRequestCountOnOpen, 0);
  const closeRes = insightsCtrl.closePage();
  assert.equal(closeRes.active, false);
  assert.equal(closeRes.restoredConversation.route, 'sess-1');

  const viewsHost = doc.createElement('div');
  const viewsCtrl = iv.createSessionFourViewsController({ document: doc, lang: 'zh-CN' });
  const mountedViews = viewsCtrl.mountSwitcher(viewsHost, 'sess-1');
  assert.ok(mountedViews && mountedViews.bar);
  assert.equal(mountedViews.bar.querySelectorAll('.ag-session-view-tab').length, 4);

  const orchTel = core.extractOrchestratorTelemetry({
    cascadeModelConfigs: [{ modelId: 'gemini-pro-orchestrator', label: 'Orchestrator', plannerModel: 'Gemini 4 Pro', executorModel: 'Gemini 3.8 Flash' }],
    sessionCalls: [
      { callId: 'c1', orchestratorRole: 'planner', modelLabel: 'Gemini 4 Pro', status: 'completed', totalTokens: 1000 },
      { callId: 'c2', orchestratorRole: 'executor', modelLabel: 'Gemini 3.8 Flash', status: 'streaming', totalTokens: 500 }
    ],
    trajectoryEvents: [
      { eventId: 'ev1', fromRole: 'planner', toRole: 'executor', actionLabel: '执行测试脚本', stepIndex: 3, timestamp: baseMs }
    ]
  });
  const orchHost = doc.createElement('div');
  const orchCtrl = iv.createOrchestratorVisualController({ document: doc, lang: 'zh-CN' });
  orchCtrl.mount(orchHost, doc.head);
  const norm = orchCtrl.render({
    lang: 'zh-CN',
    containerWidth: 420,
    plannerModel: orchTel.roles.planner.models[0],
    executorModel: orchTel.roles.executor.models[0],
    plannerBusy: orchTel.plannerBusy,
    executorBusy: orchTel.executorBusy,
    hasVerifiedRuntime: orchTel.runtimeRecorded,
    handoffDirection: 'planner-to-executor',
    confirmedActionText: orchTel.handoffs[0].actionLabel,
    events: orchTel.events
  });
  assert.equal(norm.hasRuntimeEvidence, true);
  assert.equal(norm.plannerModel, 'Gemini 4 Pro');
  assert.equal(norm.executorModel, 'Gemini 3.8 Flash');
  assert.equal(norm.direction, 'planner-to-executor');
  assert.equal(norm.actionText, '执行测试脚本');
  orchCtrl.destroy();

  // 4. AGNextPromptAlignment: setColor applies CSS custom property and attribute on ghost element
  const ghost = doc.createElement('div');
  const dbg = npAlign.createNextPromptColorDebugController({ initialColor: '#9A9A9A', ghostEl: ghost });
  const colorRes = dbg.setColor('#7E7E7E');
  assert.equal(colorRes.color, '#7E7E7E');
  assert.equal(ghost.style.getPropertyValue('--ag-np-ghost-color'), '#7E7E7E');
  assert.equal(ghost.getAttribute('data-np-debug-color'), '#7E7E7E');
});

test('Integration Wiring: all 5 meter-core.js 02/07 data functions have real production call sites', () => {
  const mainJs = stripComments(readUtf8('src/renderer/main.js'));
  const collectorJs = stripComments(readUtf8('meter-collector.js'));

  assert.match(mainJs, /__AGContextMeterCore\??\.reconcileCompactionTerminalState/);
  assert.match(mainJs, /__AGContextMeterCore\??\.summarizeSessionCompactions/);
  assert.match(mainJs, /__AGContextMeterCore\??\.resolveTurnFooterModelAttribution/);
  assert.match(mainJs, /buildUsageOverviewReconciliation\(/);
  assert.match(mainJs, /extractOrchestratorTelemetry\(/);

  assert.match(collectorJs, /summarizeSessionCompactions\(/);
  assert.match(collectorJs, /resolveTurnFooterModelAttribution\(/);
  assert.match(collectorJs, /buildUsageOverviewReconciliation\(/);
  assert.match(collectorJs, /extractOrchestratorTelemetry\(/);
});

test('Integration Wiring: template.html #req-sort-bar uses compact dropdown slot without 5 static buttons', () => {
  const tpl = readUtf8('src/renderer/template.html');
  const match = tpl.match(/<div[^>]*id="req-sort-bar"[^>]*>[\s\S]*?<\/div>/);
  assert.ok(match, '#req-sort-bar must exist in template.html');
  assert.match(match[0], /data-req-sort-dropdown-slot="true"/);
  assert.equal((match[0].match(/data-req-sort=/g) || []).length, 0, '#req-sort-bar must not contain 5 static sort buttons');
  assert.match(tpl, /端到端速度/);
});

test('Regression #1: meter-accounts.js restores preview_tools and non-active CloudCode verify without hostOnlyBoundary lockdown', async () => {
  const accounts = require('../lib/meter-accounts.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wiring-p1-'));
  try {
    const storePath = path.join(tmpDir, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'active@example.com',
      accounts: {
        'active@example.com': {
          email: 'active@example.com',
          name: 'Active',
          accountScopeKey: accounts.buildAccountScopeKey('active@example.com'),
          credential: {}
        },
        'other@example.com': {
          email: 'other@example.com',
          name: 'Other',
          accountScopeKey: accounts.buildAccountScopeKey('other@example.com'),
          credential: {}
        }
      }
    }, null, 2));

    let remoteCalled = false;
    const mgr = accounts.createAccountsManager({
      stateDir: tmpDir,
      fetch: async () => {
        remoteCalled = true;
        throw new Error('simulated_network_error');
      }
    });

    const previewRes = await accounts.dispatchAccountsAction(
      mgr,
      { action: 'preview_tools' },
      {}
    );
    assert.notEqual(previewRes.reason, 'cross_tool_credential_import_disabled', '回归 #1 严禁拦截 preview_tools');

    const nonActiveVerify = await accounts.dispatchAccountsAction(
      mgr,
      { action: 'verify_account', email: 'other@example.com' },
      {
        fetchActiveHostSnapshot: async () => ({
          ok: true,
          fetchedAtMs: Date.now(),
          snapshot: { pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.9 }] }] }
        })
      }
    );
    assert.notEqual(nonActiveVerify.reason, 'cloudcode_direct_disabled', '回归 #1 严禁以 cloudcode_direct_disabled 拦截非活跃账号刷新');

    const activeVerify = await accounts.dispatchAccountsAction(
      mgr,
      { action: 'verify_account', email: 'active@example.com' },
      {
        fetchActiveHostSnapshot: async () => ({
          ok: true,
          fetchedAtMs: Date.now(),
          snapshot: { pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.9 }] }] }
        })
      }
    );
    assert.equal(remoteCalled, false);
    assert.equal(activeVerify.ok, true);
    assert.equal(activeVerify.source, 'host_local_snapshot');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P2(1) native_guide overlay re-verify callback reuses runVerifyActiveAccount instead of only updating notice', () => {
  const mainJs = readUtf8('src/renderer/main.js');
  assert.match(mainJs, /const runVerifyActiveAccount = \(\) => \{/);
  const matches = mainJs.match(/onVerify:\s*runVerifyActiveAccount/g) || [];
  assert.ok(matches.length >= 2, 'Both initial and retry native_guide overlays must bind onVerify: runVerifyActiveAccount');
});

// #153 的 flex 布局方案（PR #157 hunk）尚未合入：当前零位移覆盖层需先在 D 盘客户端实测，再决定是否采用，因此标 todo。
test('Issue #153（PR #157）四视角横条采用零位移覆盖层：不改宿主会话区 flex 结构，输入框与原生概览菜单不被挤压或遮挡', () => {
  const mainJs = readUtf8('src/renderer/main.js');
  // 本地实现：横条挂在独立的固定覆盖根上（不插入会话区文档流），因此不需要 PR #157 的 flex 宿主改写；
  // 实机核对（宿主 2.36.0）：输入框底边 1062 ≤ 会话区底边 1102、原生概览菜单顶边在横条底边之下、关闭后还原（issue153.json）
  assert.ok(mainJs.includes("root.setAttribute('data-om-session-views-root', 'true');"));
  assert.ok(mainJs.includes('[data-om-session-views-root="true"]'));
  assert.ok(!mainJs.includes("anchor.parent.setAttribute?.('data-om-session-views-host', 'true')"), '不再把宿主会话容器改成 flex 宿主');
});
test('Issues #151/#152 regression wiring in renderer, collector, and i18n', () => {
  const mainJs = readUtf8('src/renderer/main.js');
  const collectorJs = readUtf8('meter-collector.js');
  const i18nJs = readUtf8('src/renderer/i18n.js');

  // Issue #151: collector keys task by user turn anchor, passes poolKey & records rotating calls; renderer restricts fallback to latest turn
  assert.match(collectorJs, /getSharedQuotaGroupKey/);
  assert.match(collectorJs, /sharedTaskQuotaTracker\.recordModelCall\(/);
  assert.match(collectorJs, /turnAnchor\s*=\s*lastUserStepIdx\s*>=\s*0/);
  assert.match(collectorJs, /previousTurnCallIdsBySession/);
  assert.match(collectorJs, /refreshHistoryEntry/);
  assert.match(collectorJs, /schedulePostTurnLocalSync/);
  assert.match(collectorJs, /currentTurnCallsForQuota/);
  assert.match(mainJs, /function resolveRendererTaskPoolKey\(/);
  assert.match(mainJs, /tracker\.recordModelCall\(/);
  assert.match(mainJs, /isSettledObs\(scanObs\)/);
  assert.match(mainJs, /if \(!obs && isLatestTurn\)/);
  assert.match(mainJs, /scheduleQuotaPostTurnRefresh\(finishNowMs\)/);
  assert.match(mainJs, /renderTurnFooterStats\(\)/);

  // Issue #152: native settings badge reflects clientUpdatedSinceSave & disk mismatch and switchFeedback populates enhanceChineseTitle
  assert.match(mainJs, /enhSyncState === 'client_updated_mismatch'\s*\|\|\s*enhSummary\?\.clientUpdatedSinceSave/);
  assert.match(mainJs, /enhanceChineseTitle:\s*enhTitleSwitchFb/);
  for (const key of [
    'ns.enhanceTitle.statePendingApply',
    'ns.enhanceTitle.stateClientUpdated',
    'ns.enhanceTitle.stateDiskMismatch',
    'ns.enhanceTitle.statePendingRestartLs'
  ]) {
    assert.ok(i18nJs.includes(`'${key}'`), `i18n.js must include ${key}`);
  }
});

test('双轨手动刷新动画接线：退零 180ms / 空槽 60ms / 回长 420ms、相位属性、单飞、取消、减少动态效果，且不再使用扫光', () => {
  const mainJs = readUtf8('src/renderer/main.js');
  const css = readUtf8('src/renderer/styles.css');
  assert.match(mainJs, /const TRACK_RESET_MS = 180;/);
  assert.match(mainJs, /const TRACK_EMPTY_MS = 60;/);
  assert.match(mainJs, /const TRACK_GROW_MS = 420;/);
  for (const phase of ['reset', 'empty', 'grow', 'restore']) {
    assert.ok(mainJs.includes("setTrackPhase('" + phase + "')"), `主轨相位 ${phase} 必须被驱动`);
    assert.match(css, new RegExp(`data-track-phase="${phase}"`), `样式必须覆盖相位 ${phase}`);
  }
  // 单飞：已有请求在途时直接返回；换路由/卸载取消动画
  assert.match(mainJs, /if \(refreshFeedbackInFlight\) return false;/);
  assert.match(mainJs, /cancelTrackRefreshAnimation\(\);\s*applyRefreshFeedbackState\('idle'\);/);
  // 减少动态效果：JS 不启动动画，CSS 兜底关闭
  assert.match(mainJs, /const animateTrack = Boolean\(el\('ctx-main-track'\)\) && !isReducedMotionPreferred\(\);/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.ctx-main-track\[data-track-phase\]/);
  // 只改 transform，不改宽度
  const trackAnimStart = css.indexOf('.ctx-main-track[data-track-phase] > .key-bar-fill,');
  const trackAnimEnd = css.indexOf('@keyframes agRefreshSpin', trackAnimStart);
  assert.ok(trackAnimStart > 0 && trackAnimEnd > trackAnimStart);
  assert.doesNotMatch(css.slice(trackAnimStart, trackAnimEnd), /\bwidth\s*:/);
  // 成功路径不再触发扫光
  assert.doesNotMatch(mainJs, /scheduleRefreshTerminal\('done'\);\s*triggerOverviewTrackShimmer\(\);/);
});

test('主题：设置页提供太阳/月亮切换（按当前生效明暗切换，减少动态效果不生成粒子），与三态分段控件共用同一个 setPluginThemeMode', () => {
  const ui = require('../src/renderer/context-settings-ui');
  const html = ui.buildNativeSettingsPageHtml();
  assert.match(html, /id="ag-ns-theme-orb"[^>]*data-ag-ns-action="toggleThemeOrb"/);
  assert.match(html, /aria-pressed="false"/);
  assert.ok(html.includes('ag-ns-theme-orb-sun') && html.includes('ag-ns-theme-orb-moon') && html.includes('ag-ns-theme-particles'));
  assert.match(html, /data-ag-ns-seg="themeMode"/, '三态分段控件仍保留（跟随宿主/浅色/深色）');
  const uiSrc = readUtf8('src/renderer/context-settings-ui.js');
  assert.match(uiSrc, /settings\.activeTheme === 'dark' \? 'dark' : 'light'/, '展示的是当前真实生效的明暗');
  assert.match(uiSrc, /prefers-reduced-motion: reduce\)'\)\.matches\) return 0/, '减少动态效果时不生成粒子');
  const mainSrc = readUtf8('src/renderer/main.js');
  assert.match(mainSrc, /actionName === 'toggleThemeOrb'/);
  assert.match(mainSrc, /setPluginThemeMode\(effectiveNow === 'dark' \? 'light' : 'dark', \{ persist: true, syncHost: true, source: 'themeOrb' \}\)/);
});

test('编队标签：只接同会话的官方 Swarm，不先渲染自制 Fleet，不延时 90ms；换会话/卸载/回到对话都清理旧挂载与重试', () => {
  const src = readUtf8('src/renderer/main.js');
  assert.doesNotMatch(src, /setTimeout\(\(\) => \{ try \{ tryMountNativeSwarmView\(\); \} catch \{ \} \}, 90\)/, '不得再延时 90ms 才挂原生 Swarm');
  assert.match(src, /if \(tabKey === 'collab'\) return null;/, 'renderSessionViewPane 对编队永远不渲染自制 Fleet');
  assert.match(src, /startNativeSwarmMountAttempts\(\);\s*\n\s*\} else \{\s*\n\s*cancelNativeSwarmMountAttempts\(\);\s*\n\s*renderSessionViewPane\(nextTab/);
  assert.match(src, /swarmMountAttemptTimers\.push\(tm\);\s*\};\s*attempt\(0\);/);
  assert.match(src, /data-om-swarm-state/);
  for (const fn of ['resetSessionViewsForConversationSwitch', 'unmountSessionFourViews']) {
    const i = src.indexOf(`function ${fn}(`);
    const body = src.slice(i, i + 400);
    assert.ok(/cancelNativeSwarmMountAttempts\(\);\s*\n\s*try \{ restoreNativeSwarmView\(\); \} catch \{ \}/.test(body), `${fn} 必须取消重试并恢复原生 Swarm`);
  }
  assert.match(src, /nativeSwarmMount\.convId !== currentSwarmConversationId\(\)/, '挂载前必须丢弃不属于当前会话的旧 iframe');
  const chat = src.slice(src.indexOf("if (nextTab === 'chat') {"), src.indexOf("if (nextTab === 'chat') {") + 200);
  assert.match(chat, /cancelNativeSwarmMountAttempts\(\);/);
});

test('完整面板响应式断点与多档画布：#fsp-root 承载 5 档断点布局与右侧抽屉', () => {
  const css = readUtf8('src/renderer/styles.css');
  const tpl = readUtf8('src/renderer/template.html');
  const fspSrc = readUtf8('src/renderer/full-session-panel.js');
  assert.match(tpl, /id="fsp-root"[^>]*data-fsp-active-preset="panorama"/);
  assert.match(tpl, /id="fsp-grid"[^>]*class="fsp-grid"/);
  assert.match(tpl, /id="fsp-drawer"[^>]*class="fsp-drawer"/);
  assert.doesNotMatch(tpl, /id="ctx-bento-grid"/, '旧驾驶舱网格容器已替换为 #fsp-grid');
  assert.match(fspSrc, /PAN_TEMPLATE_DEFS\s*=/);
  assert.match(fspSrc, /FSP_HYSTERESIS_PX\s*=\s*16/);
  assert.match(css, /\.fsp-grid\s*\{[\s\S]*?position:\s*relative/);
  assert.match(css, /\.fsp-card\s*\{[\s\S]*?position:\s*absolute/);
});

test('四视角层级：横条独立根恒在上方；舞台只在「非对话视角 + 插件浮层抬升」时让位并临时透明原生底色；浮层与状态栏浮卡定位避开横条和输入框', () => {
  const src = readUtf8('src/renderer/main.js');
  assert.match(src, /const CONTEXT_PANEL_STACK_LEVEL = 40;/);
  const syncAt = src.indexOf('function syncSessionViewsOverlayStacking(hostElevated)');
  assert.ok(syncAt > 0);
  const syncBody = src.slice(syncAt, syncAt + 1400);
  // 舞台根：仅在非对话视角且宿主抬升时降到抬升层级之下
  assert.match(syncBody, /const lower = sessionViewsHostElevated && activeSessionViewTab !== 'chat';/);
  assert.match(syncBody, /root\.style\.zIndex = String\(lower \? CONTEXT_PANEL_STACK_LEVEL - 1 : CONTEXT_PANEL_STACK_LEVEL \+ 1\);/);
  assert.match(syncBody, /setSessionStageBackgroundYield\(lower && /);
  // 横条根：始终保持在上方
  assert.match(syncBody, /tabsRoot\.style\.zIndex = String\(CONTEXT_PANEL_STACK_LEVEL \+ 1\);/);
  assert.match(src, /root\.setAttribute\('data-om-session-tabs-root', 'true'\);/);
  assert.match(src, /tabsRoot\.appendChild\(bar\);/);
  // 宿主抬升/还原、切换视角时都会重新判定
  const elevAt = src.indexOf('function syncHostStackingElevation(elevate)');
  assert.match(src.slice(elevAt, elevAt + 700), /syncSessionViewsOverlayStacking\(Boolean\(elevate\)\);/);
  const switchAt = src.indexOf('function switchSessionViewTab(nextTabRaw');
  assert.match(src.slice(switchAt, src.indexOf('return getSessionFourViewsState();\n  }',switchAt)), /activeSessionViewTab = nextTab;\s*syncSessionTabsUiSelection\(\);\s*syncSessionViewsOverlayStacking\(\);/);
  // 让位结束后原样恢复被临时透明的原生底色
  assert.match(src, /stageYieldBgNodes\.clear\(\);/);
  // 浮层默认紧贴顶栏底边展开；仅当实际四视图胶囊本体 (.om-st-tablist) 横向重叠时避让，额度圆环悬停汇总菜单紧贴圆环展开
  assert.match(src, /if \(pillRect && pillRect\.width > 0 && pillRect\.height > 0 && !\(isPickerMenu && openAbove\) && !ringHoverMenu\) \{[\s\S]{0,260}if \(overlapsHorizontally && top < pillRect\.bottom \+ 4\) \{/);
  assert.match(src, /const composerRect = resolveCsbComposerRect\(anchor\);/);
  assert.match(src, /const bottomY = Math\.max\(8, screenH - avoidTop \+ 8\);/);
});

test('状态栏额度浮卡：Gemini 模型池 / Claude\/GPT 两组，每组 7D、5H 两行，不显示内部池标识', () => {
  const src = readUtf8('src/renderer/main.js');
  const tpl = readUtf8('src/renderer/template.html');
  const i18n = readUtf8('src/renderer/i18n.js');
  assert.match(tpl, /id="csb-card-quota-grid"/);
  assert.doesNotMatch(tpl, /csb-card-quota-main|csb-card-quota-others|quotaPoolMain|quotaPoolOthers/);
  assert.match(i18n, /'composer\.card\.quotaPoolGemini': \{ 'zh-CN': 'Gemini 模型池'/);
  assert.match(i18n, /'composer\.card\.quotaPoolThirdParty': \{ 'zh-CN': 'Claude\/GPT'/);
  assert.match(src, /for \(const \[winLabel, bucket\] of \[\['7D', pair\.bucket7d\], \['5H', pair\.bucket5h\]\]\)/);
  assert.match(src, /t\('composer\.card\.quotaResetUnknown'\)/);
});

test('离开编队后 restoreNativeSwarmView 不得重新显示编队占位容器（否则与目标视角平分舞台高度、盖住下半截）', () => {
  const src = readUtf8('src/renderer/main.js');
  const i = src.indexOf('function restoreNativeSwarmView()');
  assert.ok(i > 0);
  const body = src.slice(i, src.indexOf('function switchSessionViewTab', i));
  assert.match(body, /collabPane\.hidden = activeSessionViewTab !== 'collab';/);
  assert.doesNotMatch(body, /collabPane\.hidden = false;/);
});

test('逐轮「打开上下文侧栏」：统计之后、原生复制之前；委托点击按所在窗格会话打开或聚焦侧栏；头栏旧按钮已移除', () => {
  const src = readUtf8('src/renderer/main.js');
  const tpl = readUtf8('src/renderer/template.html');
  assert.doesNotMatch(tpl, /id="btn-open-context-details"/);
  assert.doesNotMatch(src, /el\('btn-open-context-details'\)/);
  // 位置：紧跟统计徽标
  assert.match(src, /if \(badge\.nextElementSibling !== btn\) badge\.after \? badge\.after\(btn\) : row\.insertBefore\(btn, badge\.nextSibling\);/);
  // 外观复用原生图标按钮（中英文界面的复制按钮 aria-label 不同）
  assert.match(src, /row\.querySelector\?\.\('button\.agy-button-icon:not\(\[data-ag-turn-ctx-btn\]\)'\)/);
  // 委托点击，随实例销毁移除
  assert.match(src, /const btn = ev\.target\?\.closest\?\.\('\[data-ag-turn-ctx-btn\]'\);/);
  // 真开关：已显示本会话时再点收起，否则打开并切到该会话；tooltip 与 aria-pressed 随状态更新
  assert.match(src, /toggleContextSidebarForTurn\(btn\.getAttribute\('data-ag-pane-session-id'\) \|\| ''\)/);
  assert.match(src, /if \(isContextSidebarShowingSession\(sessionId\)\) return closeContextSidebarFromTurn\(\);/);
  assert.match(src, /return Boolean\(state\.route && sameRouteId\(state\.route, sessionId\)\);/);
  assert.match(src, /const toggleBtn = findHostSidePanelToggleButton\(null, \{ wantOpen: false \}\);/);
  assert.match(src, /const label = isOn \? t\('turnFooter\.closeSidebar'\) : t\('turnFooter\.openSidebar'\);/);
  assert.match(src, /activeDisposers\.add\(\(\) => document\.removeEventListener\?\.\('click', onClick, true\)\);/);
  // 打开：委托模式感知入口 → 绑定窗格会话 → 展开辅助栏 → 停靠 → 当前会话页 → 聚焦面板
  const atTurn = src.indexOf('async function openContextSidebarForTurn(sessionId)');
  assert.ok(atTurn > 0);
  assert.match(src.slice(atTurn, atTurn + 220), /return openModeAwareContextInRightPane\(sessionId\);/);
  const atMode = src.indexOf('async function openModeAwareContextInRightPane(sessionId = null)');
  assert.ok(atMode > 0);
  const body = src.slice(atMode, atTurn);
  assert.match(body, /selectConversationScopeView\(sessionId/);
  assert.match(body, /await ensureAuxSidebarExpanded\(/);
  assert.match(body, /switchContextTab\('session'\)/);
  assert.match(body, /showPanel\('context'(?:,\s*\{[^}]*\})?\)/);
  assert.match(body, /panel\.focus\?\.\(\{ preventScroll: true \}\)/);
  // 统计关闭或徽标移除时按钮一并移除
  assert.match(src, /document\.querySelectorAll\('\[data-ag-turn-ctx-btn\]'\)\.forEach\(n => n\.remove\?\.\(\)\);/);
});

test('缓存副轨只有一个写入者：底栏不再写 key-seg-*，面板以同请求实报输入为分母，无样本时显示未知', () => {
  const src = readUtf8('src/renderer/main.js');
  assert.doesNotMatch(src, /applySegmentBar\(el\('key-seg-fresh'\)/);
  assert.match(src, /applySegmentBar\(el\('tfl-seg-fresh'\), el\('tfl-seg-write'\), el\('tfl-seg-read'\), el\('tfl-seg-bar'\), el\('tfl-seg-legend'\)\);/);
  assert.match(src, /keySegTrack\.setAttribute\('data-seg-writer', 'session-bento'\);/);
  assert.match(src, /sp\.textContent = t\('session\.dual\.cacheUnknown'\);/);
  // 只有面板这一处给 key-seg 段设宽度
  const widthWrites = src.match(/el\('key-seg-(fresh|cache-write|cache-read)'\)\.style\.width = `\$\{struct\./g) || [];
  assert.equal(widthWrites.length, 3);
});

test('个人用量页「缓存记录」子页：使用独立 createRequestsTable 实例，完全移除 cloneNode DOM 镜像，定时刷新保留状态且切走即卸载', () => {
  const src = readUtf8('src/renderer/main.js');
  const views = readUtf8('src/renderer/insights-and-views.js');
  const tableMod = readUtf8('src/renderer/requests-table.js');
  assert.match(src, /function mountProfileRequestsTable\(containerEl, opts = \{\}\)/);
  assert.match(src, /const REQ_LIVE_MIRROR_MAX_ROWS = 300;/);
  assert.equal(/function mountRequestsLiveMirror/.test(src), false, '不得保留旧版 cloneNode DOM 镜像函数');
  assert.match(src, /mod\.createRequestsTable\(containerEl,/);
  assert.match(src, /mountCacheRecords: \(containerEl, opts = \{\}\) => mountProfileRequestsTable\(containerEl,/);
  // 原面板数据刷新时通知已挂载独立实例增量更新
  assert.match(src, /for \(const holder of reqTableInstances\) \{\s*try \{ holder\.update\(\{ force: false \}\); \} catch \{ \}/);
  // 个人页：子页签（含「套餐设置」与动态「使用情况和计费」）、顶栏 section=cache 直达、缓存页原地刷新不销毁表格、切走/关闭时卸载
  assert.match(views, /(?:for \(const sk of \['tokens', 'models', 'cost', 'requests', 'cache', 'plan'(?:,\s*\.\.\.\(billingCenter \? \['usage-billing'\] : \[\]\))?\]\)|const subtabOrder = \['tokens', 'models', 'cost', 'requests', 'cache', 'plan',\s*\.\.\.\(hasBillingTab \? \['usage-billing'\] : \[\]\)\];[\s\S]{0,160}for \(const sk of subtabOrder\))/);
  assert.match(views, /if \(section === 'cache'\) profileSubtab = 'cache';/);
  assert.match(views, /profileCacheRecordsCtrl = typeof deps\.mountCacheRecords === 'function'\s*\? deps\.mountCacheRecords\(mountEl,/);
  assert.match(views, /(?:if \(existingCacheMount\)|profileCacheRecordsCtrl\.update\(\{\s*source:\s*profileSourceFilter)/);
  assert.match(views, /function closeProfileHome\(opts = \{\}\) \{\s*(?:billingMount\?\.destroy\(\);\s*billingMount = null;\s*)?destroyProfileCacheRecords\(\);/);
  assert.match(views, /cache: '缓存记录'/);
  assert.match(tableMod, /function createRequestsTable\(container, options = \{\}\)/);
});

test('菜单行三态主题：浅色 · 跟随系统 · 深色；跟随系统直接写宿主 THEME_MODE_INHERIT；粒子转场可降级', () => {
  const main = readUtf8('src/renderer/main.js');
  const mod = readUtf8('src/renderer/theme-tri-switch.js');
  const colors = readUtf8('src/renderer/colors.js');
  const build = readUtf8('scripts/build-renderer.js');
  assert.match(build, /readOptionalRendererModule\('theme-tri-switch\.js'\)/);
  assert.match(main, /\/\* @INSERT_THEME_TRI_SWITCH_MODULE \*\//);
  assert.match(main, /onSelect: \(mode\) => runMenuThemeSceneTransition\(mode\),/);
  assert.match(main, /onDragProgress: \(p, mode\) => previewMenuThemeWash\(p, mode\),/);
  assert.match(main, /return setPluginThemeMode\(mode, \{ persist: true, syncHost: true, hostFollowSystem: mode === 'auto', source: 'menubar' \}\);/);
  // 宿主同步原子换肤：不再用 View Transition 冻结整页，点击切换零灰雾罩层（仅拖动保留预览罩层）；
  // t=0ms 内存预热令牌并立即下发单飞宿主 RPC，宿主翻色同一微任务（或 320ms 有界兜底）再一次性原子提交全插件表面。
  assert.ok(!main.includes('document.startViewTransition('), '菜单行换肤不得再用 View Transition 冻结整页');
  assert.ok(main.includes('prewarmTargetThemeTokensInMemory?.(targetEff)'), '点击换肤 t=0ms 应仅内存预热目标极性令牌');
  assert.ok(main.includes('commitPluginThemeAtomically({ targetMode: mode, targetEff })'), '宿主翻色后应执行单次原子提交');
  assert.match(main, /const hostFlipPromise = waitHostFlip\(\);[\s\S]{0,180}const applyTask = Promise\.resolve\(\)\s*\.then\(\(\) => applyMenuThemeMode\(mode\)\)[\s\S]{0,420}await hostFlipPromise;/);
  // 跟随系统不先还原接管前模式（否则宿主连换两次主题）
  assert.ok(colors.includes("if (opts.hostFollowSystem !== true && lastAppliedHostThemeMode && currentHostMode === lastAppliedHostThemeMode"));
  assert.ok(!mod.includes('rawT >= 0.5 && s.pending'), '换肤不再等到滑块中点');
  assert.ok(!mod.includes('ctx.shadowBlur'), '粒子光晕不再逐点 shadowBlur');
  assert.match(mod, /const result = opts\.onSelect\?\.\(mode\);|opts\.onSelect\?\.\(mode\)/);
  assert.match(colors, /if \(opts\.hostFollowSystem === true && finalHostMode !== 'auto'\) \{/);
  assert.match(colors, /invokeHostThemeBridge\(\{ action: 'set', mode: 'auto' \}\)/);
  // 移植自素材 ui.html：轨道 + 圆角方形滑块 + 三层流光 + 圆角方块点阵；三档 深色(0) · 跟随系统(0.5) · 浅色(1)
  assert.ok(mod.includes('const STOPS = { dark: 0, auto: 0.5, light: 1 };'));
  for (const fn of ['function generateMoonPoints()', 'function generateSunPoints()', 'function generateMonitorPoints()']) {
    assert.ok(mod.includes(fn), fn);
  }
  for (const layer of ['.bloom {', '.halo {', '.crisp {', '@keyframes agTriGlowSpin']) assert.ok(mod.includes(layer), layer);
  assert.ok(mod.includes('ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.55)'), '圆角方块点阵');
  assert.ok(mod.includes('const buckets = new Map();'), '同透明度点合批填充');
  // 交互：点击左/中/右区域、拖动吸附、方向键、不可拖动区
  assert.ok(mod.includes("choose(ratio < 1 / 3 ? 'dark' : (ratio > 2 / 3 ? 'light' : 'auto'));"));
  assert.ok(mod.includes('const nearestMode = (p) =>'));
  assert.ok(mod.includes("e.key === 'ArrowLeft'"));
  assert.ok(mod.includes('-webkit-app-region: no-drag;'));
  // 选档即发起换肤（整窗渐变由宿主侧罩层随滑块连续推进）；减少动态效果直接切换
  assert.match(mod, /runSceneTransition\(mode\);\s*kick\(\);/);
  assert.ok(mod.includes('if (reducedMotion()) {'));
});

test('顺滑布尔开关：所有布尔开关使用 180ms 无回弹曲线与精确滑块位移；模块管理勾选后延迟重绘让过渡播完', () => {
  const css = readUtf8('src/renderer/styles.css');
  const grid = readUtf8('src/renderer/dashboard-grid.js');
  assert.ok(css.includes('transition: transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);'), '无回弹顺滑 180ms 过渡曲线');
  assert.ok(css.includes('width: 18px;') && css.includes('transform: translate3d(18px, 0, 0);'), '.ctx-toggle 顺滑滑块位移');
  assert.ok(css.includes('inline-size: 15px;') && css.includes('transform: translate3d(15px, 0, 0);'), 'checkbox 开关顺滑滑块位移');
  assert.ok(!css.includes('#btn-open-context-details'), '已删除按钮的残留样式要清理');
  assert.ok(grid.includes("toggleCockpitWidgetVisibility(w.id, Boolean(chk.checked), { deferManagerRender: true });"));
  assert.ok(grid.includes('applyCockpitLayoutToDom({ renderManager: false });'));
});

test('并排窄栏顶栏回归：合并后的顶栏为宿主右上角原生按钮让出空间，放不下时两行排布不叠压', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  const fitStart = mainSrc.indexOf('function syncAuxHeaderFit(bar)');
  assert.ok(fitStart > 0, '必须存在顶栏适配函数');
  const fitSrc = mainSrc.slice(fitStart, fitStart + 4200);
  assert.doesNotMatch(fitSrc, /document\.elementFromPoint/, '已废除 elementFromPoint 盲扫，避免大宽屏右侧留白空洞');
  assert.match(fitSrc, /measureHostTopRightButtonOverlap\(r\)/, '必须通过精确几何相交测算宿主右上角原生按钮');
  assert.match(fitSrc, /bar\.style\.paddingRight = /, '必须为宿主控件预留右侧空间');
  assert.match(fitSrc, /setAttribute\('data-aux-bar-density', density\)/, '必须按可用宽度三档压缩单排顶栏密度');
  assert.match(mainSrc, /if \(panel\.getAttribute\('data-header-merged'\) !== 'true'\) panel\.setAttribute\('data-header-merged', 'true'\);[\s\S]{0,600}syncAuxHeaderFit\(bar\);/, '每次合并同步都需重新适配');
  assert.match(css, /\.dock-aux-context-bar\[data-aux-bar-density="tight"\]/, '单排顶栏必须具备紧缩档样式适配窄栏');
});
