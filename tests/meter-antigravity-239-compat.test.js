'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const meterCore = require('../lib/meter-core');
const meterCollector = require('../lib/meter-collector');
const meterAccounts = require('../lib/meter-accounts');
const meterTaskQuota = require('../lib/meter-task-quota');
const cloudCodeProxy = require('../lib/cloudcode-proxy');
const modularInstaller = require('../lib/modular-installer');
const turnBranch = require('../src/renderer/turn-branch');
const { builtinAsar } = require('../lib/asar-engine');
const { install } = require('../lib/install');
const { restore } = require('../lib/restore');

test('2.39 适配 1: 权限菜单兼容 2.39.0 合并预设 (3 项) 与 2.38.0 (4 项)，auto 排序和模板兜底正确', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  assert.match(
    mainSrc,
    /permissions-preset-option-auto["']\]\s*\{\s*order:\s*15;/,
    '2.39.0 权限菜单必须为 permissions-preset-option-auto 显式指定 order 避免掉到末尾'
  );
  assert.match(
    mainSrc,
    /const defaultOpt = optionsBox\.querySelector\?\.\(\s*['"]\[data-testid="permissions-preset-option-default"\]['"]\s*\)/,
    '权限菜单模板按钮查找必须兼容缺少 request_review 仅剩 default 的 2.39.0 结构'
  );
});

test('2.39 适配 2: 对话分支按实际原生入口自动隐显 (2.39 隐藏 / 2.38 显示) + 分支会话用量不重复计算', async (t) => {
  assert.equal(typeof turnBranch.hasNativeTurnForkOrMore, 'function', 'turn-branch 必须导出 hasNativeTurnForkOrMore');

  // 2.39.0 真实回复工具栏结构（含各种语言的原生分支按钮或 data-agy-original-aria-label）
  const makeMockRow = (buttons) => ({
    querySelector: (sel) => {
      for (const b of buttons) {
        for (const part of sel.split(',').map(s => s.trim())) {
          const mAria = part.match(/aria-label="([^"]+)"/);
          if (mAria && b.ariaLabel === mAria[1]) return b;
          const mOrig = part.match(/data-agy-original-aria-label="([^"]+)"/);
          if (mOrig && b.origAria === mOrig[1]) return b;
          const mTid = part.match(/data-testid="([^"]+)"/);
          if (mTid && b.testId === mTid[1]) return b;
        }
      }
      return null;
    },
    querySelectorAll: () => buttons
  });

  // 2.39.0 英文 / 中文新译名 / 阿拉伯语但保留 original-aria-label
  const row239ZhNew = makeMockRow([
    { ariaLabel: '复制', getAttribute: (k) => k === 'aria-label' ? '复制' : null },
    { ariaLabel: '分支会话', origAria: 'Fork Conversation', getAttribute: (k) => k === 'aria-label' ? '分支会话' : (k === 'data-agy-original-aria-label' ? 'Fork Conversation' : null) }
  ]);
  const row239Ar = makeMockRow([
    { ariaLabel: 'نسخ', getAttribute: (k) => k === 'aria-label' ? 'نسخ' : null },
    { ariaLabel: 'تفريع المحادثة', origAria: 'Fork Conversation', getAttribute: (k) => k === 'aria-label' ? 'تفريع المحادثة' : (k === 'data-agy-original-aria-label' ? 'Fork Conversation' : null) }
  ]);
  // 2.38.0 真实回复工具栏结构（无原生分支按钮）
  const row238 = makeMockRow([
    { ariaLabel: '复制', getAttribute: (k) => k === 'aria-label' ? '复制' : null },
    { ariaLabel: '优质回答', getAttribute: (k) => k === 'aria-label' ? '优质回答' : null }
  ]);

  assert.equal(turnBranch.hasNativeTurnForkOrMore(row239ZhNew).hasNativeFork, true, '2.39.0 中文新译名分支按钮必须被识别');
  assert.equal(turnBranch.hasNativeTurnForkOrMore(row239Ar).hasNativeFork, true, '2.39.0 其他语种通过 original-aria-label 必须被识别');
  assert.equal(turnBranch.hasNativeTurnForkOrMore(row238).hasNativeFork, false, '2.38.0 无原生分支按钮时必须保持显示插件入口');

  // 分支会话用量防重复计算测试
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-fork-dedup-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const agDir = path.join(tmpRoot, 'ag');
  const brainA = path.join(agDir, 'brain', '11111111-1111-4111-8111-111111111111', '.system_generated', 'logs');
  const brainB = path.join(agDir, 'brain', '22222222-2222-4222-8222-222222222222', '.system_generated', 'logs');
  fs.mkdirSync(brainA, { recursive: true });
  fs.mkdirSync(brainB, { recursive: true });

  const sharedTurn1 = {
    created_at: '2026-12-08T10:00:00.123Z',
    model: 'gemini-3.5-pro',
    input_tokens: 1000,
    output_tokens: 500,
    cache_read_tokens: 2000
  };
  const turn2Parent = {
    created_at: '2026-12-08T10:05:00.456Z',
    model: 'gemini-3.5-pro',
    input_tokens: 300,
    output_tokens: 200,
    cache_read_tokens: 500
  };
  const turn2Fork = {
    created_at: '2026-12-08T10:06:00.789Z',
    model: 'gemini-3.5-pro',
    input_tokens: 400,
    output_tokens: 100,
    cache_read_tokens: 600
  };

  // 父会话：sharedTurn1 + turn2Parent
  fs.writeFileSync(path.join(brainA, 'transcript.jsonl'), [
    JSON.stringify({ ...sharedTurn1, cascadeId: '11111111-1111-4111-8111-111111111111' }),
    JSON.stringify({ ...turn2Parent, cascadeId: '11111111-1111-4111-8111-111111111111' })
  ].join('\n') + '\n', 'utf8');

  // 分支会话：复制了 sharedTurn1 + 新增 turn2Fork
  fs.writeFileSync(path.join(brainB, 'transcript.jsonl'), [
    JSON.stringify({ ...sharedTurn1, cascadeId: '22222222-2222-4222-8222-222222222222', forkedFromCascadeId: '11111111-1111-4111-8111-111111111111' }),
    JSON.stringify({ ...turn2Fork, cascadeId: '22222222-2222-4222-8222-222222222222' })
  ].join('\n') + '\n', 'utf8');

  const hist = await meterCollector.collectTokenHistoryAsync({
    agDir,
    extraAgDirs: [],
    includeCliDirs: false,
    skipLedger: true,
    skipArchive: true,
    force: true
  });
  // 总量应等于 sharedTurn1 (3500) + turn2Parent (1000) + turn2Fork (1100) = 5600，绝不能是 9100
  const actualTotal = hist?.summary?.allTime?.total ?? hist?.summary?.total ?? hist?.dailyMap?.['2026-12-08']?.total;
  assert.equal(actualTotal, 5600, `分支前的历史用量不得重复计算 (actual=${actualTotal}, summary=${JSON.stringify(hist?.summary)})`);
});

test('2.39 适配 3: 个人 Gemini API 密钥来源识别、不计账号额度、不触发切号，未知来源不猜 + 5 小时滚动限额新提示', async (t) => {
  assert.equal(typeof meterCore.detectRequestBillingSource, 'function', 'meter-core 必须导出 detectRequestBillingSource');
  assert.equal(meterCore.detectRequestBillingSource({ authMode: 'api_key' }), 'personal_api_key');
  assert.equal(meterCore.detectRequestBillingSource({ endpoint: 'https://generativelanguage.googleapis.com/v1beta/models' }), 'personal_api_key');
  assert.equal(meterCore.detectRequestBillingSource({ personalApiKeyUsed: true }), 'personal_api_key');
  assert.equal(meterCore.detectRequestBillingSource({ endpoint: 'https://daily-cloudcode-pa.googleapis.com' }), 'account_quota');
  assert.equal(meterCore.detectRequestBillingSource({ model: 'gemini-3.5-pro' }), 'unknown', '无法分辨来源时必须返回 unknown，不能猜测');

  // 走个人 API 密钥时，自动切号必须被阻断
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-apikey-switch-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const mgr = meterAccounts.createAccountsManager({ stateDir: root, agDir: root });
  mgr.updateAutoSwitchConfig({ enabled: true, targets: ['shared_gemini_main:5h'], thresholdPct: 20 });
  const swRes = await mgr.evaluateAutoSwitch({
    activeEmail: 'user@example.com',
    syncState: 'fresh',
    billingSource: 'personal_api_key',
    activeSnapshot: {
      pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0 }] }]
    }
  });
  assert.equal(swRes.action, 'blocked');
  assert.equal(swRes.reason, 'personal_api_key_active', '走个人 API 密钥时绝不可触发自动切号');

  // 走个人 API 密钥时，单轮额度归因不得算进账号额度
  const tracker = meterTaskQuota.createTaskQuotaTracker();
  const attr = tracker.evaluateApiKeyIsolation
    ? tracker.evaluateApiKeyIsolation({ billingSource: 'personal_api_key' })
    : null;
  assert.ok(attr && attr.countsAgainstAccountQuota === false, '个人 API 密钥请求不得计入账号额度消耗');

  // 5 小时滚动限额新提示必须识别为 quota_exhausted 且标记 5h 窗口
  const errClass1 = meterCore.classifyRequestError({
    error: 'You have reached your rolling 5-hour usage limit. Your limit resets at 14:30.'
  });
  assert.equal(errClass1.kind, 'quota_exhausted');
  assert.equal(errClass1.quotaWindow, '5h');

  const errClass2 = meterCore.classifyRequestError({
    error: '已达到 5 小时滚动限额，将于 14:30 重置'
  });
  assert.equal(errClass2.kind, 'quota_exhausted');
  assert.equal(errClass2.quotaWindow, '5h');
});

test('2.39 适配 4: 系统代理兼容 — 免 TUN 强制放行本地回环且 CloudCode 代理防两层自循环', async () => {
  const proxySnippet = modularInstaller.generateProxyUtilsCode();
  assert.match(proxySnippet, /127\.0\.0\.1/, '免 TUN 注入代码必须包含 127.0.0.1 本地放行');
  assert.match(proxySnippet, /<-loopback>/, '免 TUN 注入代码必须过滤 <-loopback> 防止本地回环被送进代理');

  // cloudcode-proxy 对回环地址和自身端口必须返回 null 直连
  const sockLoop = await cloudCodeProxy.openUpstreamProxySocket(
    new URL('http://127.0.0.1:51234/v1'),
    { proxyUrl: 'http://127.0.0.1:7897' }
  );
  assert.equal(sockLoop, null, '本地回环目标绝不可走代理');

  const sockSelf = await cloudCodeProxy.openUpstreamProxySocket(
    new URL('https://daily-cloudcode-pa.googleapis.com/v1'),
    { proxyUrl: 'http://127.0.0.1:51532', selfPort: 51532 }
  );
  assert.equal(sockSelf, null, '上游代理指向自身监听端口时必须拒绝两层自循环代理');
});

test('2.39 适配 5: PreToolUse Hook 失败时 2.39.0 会放行工具 — auto_guard_hook 开启时异常/非法输入必须主动返回 deny', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-hook-failclosed-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'modules.json'), JSON.stringify({
    schemaVersion: '0.8.8',
    modules: { autoguard: { enabled: true, mode: 'smart', protectOutsideWorkspace: true } }
  }), 'utf8');

  const hookPath = path.join(__dirname, '..', 'autoguard', 'auto_guard_hook.js');
  // 传入损坏 JSON，2.39.0 中若靠崩溃拦截会被放行，因此必须 exit 0 且主动返回 deny
  const outBadJson = execFileSync(process.execPath, [hookPath], {
    input: '{not valid json',
    encoding: 'utf8',
    env: { ...process.env, AG_METER_STATE_DIR: root }
  });
  const parsed = JSON.parse(outBadJson.trim());
  assert.equal(parsed.decision, 'deny', '开启 Auto Guard 时非法输入必须主动返回 deny（fail-closed）而非 allow');

  // 护栏关闭时仍返回 allow
  fs.writeFileSync(path.join(root, 'modules.json'), JSON.stringify({
    schemaVersion: '0.8.8',
    modules: { autoguard: { enabled: false, mode: 'smart' } }
  }), 'utf8');
  const outDisabled = execFileSync(process.execPath, [hookPath], {
    input: '{not valid json',
    encoding: 'utf8',
    env: { ...process.env, AG_METER_STATE_DIR: root }
  });
  assert.equal(JSON.parse(outDisabled.trim()).decision, 'allow', '护栏关闭时应返回 allow');
});

test('2.39 适配 6: 设置搜索兼容 2.39.0 统一搜索/命令面板 fastpick-input 且不重复', () => {
  const hsSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/host-settings.js'), 'utf8');
  assert.match(hsSrc, /fastpick-input/, 'host-settings.js 必须适配 2.39.0 统一搜索与命令面板的 fastpick-input');
});

test('2.39 适配 7: Windows 外置 icon.ico 重打包与还原保持 unpacked 包外状态', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-icon-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const src = path.join(root, 'src');
  const resDir = path.join(root, 'resources');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.39.0' }), 'utf8');
  fs.writeFileSync(path.join(src, 'icon.ico'), Buffer.from('0000010001001010', 'hex'));
  fs.writeFileSync(path.join(src, 'dist', 'utils.js'), [
    '"use strict";',
    'exports.loadHubWindowUrl = loadHubWindowUrl;',
    'async function loadHubWindowUrl(win, targetUrl, options) { await win.loadURL(targetUrl); }',
    'function setupNodeWrapper(env) { return env; }',
    'function createWindow(url, storageManager, options) {',
    '  const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);',
    '  void loadHubWindowUrl(win, url, { skipBootstrapMint });',
    '  return win;',
    '}'
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'preload.js'), 'const { contextBridge } = require("electron");\n', 'utf8');

  const asarPath = path.join(resDir, 'app.asar');
  await builtinAsar.createPackageWithOptions(src, asarPath, { unpackedPaths: new Set(['icon.ico']) });
  fs.mkdirSync(path.join(resDir, 'app.asar.unpacked'), { recursive: true });
  fs.copyFileSync(path.join(src, 'icon.ico'), path.join(resDir, 'app.asar.unpacked', 'icon.ico'));

  const beforeStat = builtinAsar.statFile(asarPath, 'icon.ico');
  assert.equal(beforeStat.unpacked, true);

  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true, skipPluginRegistration: true });
  const afterInstallStat = builtinAsar.statFile(asarPath, 'icon.ico');
  assert.equal(afterInstallStat.unpacked, true, '重新打包 app.asar 后 icon.ico 必须保持 unpacked 包外状态');
  assert.equal(fs.existsSync(path.join(resDir, 'app.asar.unpacked', 'icon.ico')), true);

  await restore({ path: asarPath, stateDir, skipPluginUnregistration: true });
  const afterRestoreStat = builtinAsar.statFile(asarPath, 'icon.ico');
  assert.equal(afterRestoreStat.unpacked, true, '还原后 icon.ico 必须保持 unpacked 包外状态');
});

test('2.39 适配 8: 2.38.0 与 2.39.0 真实脱敏 DOM 结构双版本选择器兼容校验', () => {
  const DOM_STRUCTURES = {
    '2.38.0': {
      sidebar: [
        'sidebar-navigation-items',
        'new-conversation-button',
        'plugins-button',
        'conversation-list-sidebar',
        'pinned-section-header',
        'customize-sidebar-button',
        'conversation-row-sidebar',
        'sidebar-row-shortcut-badge',
        'settings-button'
      ],
      permissionsMenu: [
        'permissions-menu',
        'permissions-project-options',
        'permissions-preset-option-request_review',
        'permissions-preset-option-default',
        'permissions-preset-option-auto',
        'permissions-preset-option-turbo'
      ],
      settingsSearch: [
        'settings-sidebar',
        'settings-search-input',
        'settings-search-results',
        'settings-nav-item-Browser',
        'settings-nav-item-Models'
      ],
      titlebar: [
        'custom-window-controls',
        'window-control-minimize',
        'window-control-maximize',
        'window-control-close'
      ]
    },
    '2.39.0': {
      sidebar: [
        'sidebar-navigation-items',
        'new-conversation-button',
        'plugins-button',
        'conversation-list-sidebar',
        'pinned-section-header',
        'customize-sidebar-button',
        'conversation-row-sidebar',
        'sidebar-row-shortcut-badge',
        'settings-button'
      ],
      permissionsMenu: [
        'permissions-menu',
        'permissions-project-options',
        'permissions-preset-option-default',
        'permissions-preset-option-auto',
        'permissions-preset-option-turbo'
      ],
      settingsSearch: [
        'settings-sidebar',
        'settings-search-input',
        'settings-search-results',
        'settings-nav-item-Browser',
        'settings-nav-item-Models',
        'fastpick-input'
      ],
      titlebar: [
        'custom-window-controls',
        'window-control-minimize',
        'window-control-maximize',
        'window-control-close'
      ]
    }
  };

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  const sidebarSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/sidebar-status.js'), 'utf8');
  const hsSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/host-settings.js'), 'utf8');

  for (const [ver, struct] of Object.entries(DOM_STRUCTURES)) {
    // 侧栏锚点在 2.38.0 与 2.39.0 均可命中
    assert.ok(
      struct.sidebar.includes('pinned-section-header') && sidebarSrc.includes('pinned-section-header'),
      `${ver} 侧栏状态条兜底锚点 pinned-section-header 必须可用`
    );
    // 权限菜单模板按钮兜底顺序必须能命中两版共同存在的 preset
    const hasTemplateFallback = struct.permissionsMenu.some((id) =>
      id === 'permissions-preset-option-turbo' ||
      id === 'permissions-preset-option-request_review' ||
      id === 'permissions-preset-option-default' ||
      id === 'permissions-preset-option-auto'
    );
    assert.equal(hasTemplateFallback, true, `${ver} 权限菜单必须命中至少一个原生模板选项`);
    assert.ok(mainSrc.includes('permissions-preset-option-auto'), `${ver} main.js 必须保留 auto 预设兼容`);
    assert.ok(mainSrc.includes('permissions-preset-option-default'), `${ver} main.js 必须保留 default 预设兼容`);

    // 设置搜索和导航挂载锚点
    assert.ok(struct.settingsSearch.includes('settings-search-input') && hsSrc.includes('settings-search-input'), `${ver} 设置搜索输入锚点必须存在`);
    assert.ok(struct.settingsSearch.includes('settings-nav-item-Browser') && hsSrc.includes('settings-nav-item-Browser'), `${ver} 设置导航 Browser 锚点必须存在`);
    assert.ok(struct.titlebar.includes('custom-window-controls'), `${ver} 标题栏窗口控制容器必须存在`);
  }
  assert.ok(
    DOM_STRUCTURES['2.39.0'].settingsSearch.includes('fastpick-input') && hsSrc.includes('fastpick-input'),
    '2.39.0 统一搜索 fastpick-input 必须由 host-settings.js 覆盖'
  );
});
