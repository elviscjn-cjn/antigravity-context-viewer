'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const storage = require(path.join(ROOT, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT, 'lib', 'meter-collector'));
const localApi = require(path.join(ROOT, 'lib', 'local-api'));
const hostTransport = require(path.join(ROOT, 'src', 'renderer', 'host-transport'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-pro6-${prefix}-`));
}

function listResidualArtifacts(dir) {
  if (!fs.existsSync(dir)) return { tmpFiles: [], lockFiles: [] };
  const names = fs.readdirSync(dir);
  return {
    tmpFiles: names.filter(n => n.endsWith('.tmp')),
    lockFiles: names.filter(n => n.endsWith('.lock'))
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('Pro6-1: safeWriteJsonAsync 正常原子替换、validate 失败保留原文件、瞬态 EBUSY 异步退避且零 .tmp 残留', async () => {
  const dir = makeSandboxDir('safe-write-async');
  try {
    storage.resetJsonReadCacheForTest();
    const targetPath = path.join(dir, 'settings.json');

    const r1 = await storage.safeWriteJsonAsync(targetPath, { version: 1, lang: 'zh-CN', flag: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.path, path.resolve(targetPath));
    assert.ok(r1.bytesWritten > 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { version: 1, lang: 'zh-CN', flag: true });
    assert.deepEqual(listResidualArtifacts(dir).tmpFiles, []);

    const rInvalid = await storage.safeWriteJsonAsync(
      targetPath,
      { version: 2, lang: 'broken' },
      { validate: (d) => d && d.version === 1 }
    );
    assert.equal(rInvalid.ok, false);
    assert.equal(rInvalid.phase, 'pre_verify');
    assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { version: 1, lang: 'zh-CN', flag: true });
    assert.deepEqual(listResidualArtifacts(dir).tmpFiles, [], 'validate 失败后不得残留 .tmp 文件');

    let renameTries = 0;
    let eventLoopTicksDuringRetry = 0;
    const tickTimer = setInterval(() => {
      eventLoopTicksDuringRetry += 1;
    }, 5);
    const flakyFs = {
      promises: {
        ...fs.promises,
        async rename(src, dst) {
          renameTries += 1;
          if (renameTries <= 2) {
            const err = new Error('EBUSY: transient lock');
            err.code = renameTries === 1 ? 'EBUSY' : 'EPERM';
            throw err;
          }
          return fs.promises.rename(src, dst);
        }
      }
    };
    let rRetry;
    try {
      rRetry = await storage.safeWriteJsonAsync(
        targetPath,
        { version: 3, lang: 'en', recovered: true },
        { fs: flakyFs, renameRetryDelaysMs: [15, 20] }
      );
    } finally {
      clearInterval(tickTimer);
    }
    assert.equal(rRetry.ok, true);
    assert.equal(renameTries, 3);
    assert.ok(eventLoopTicksDuringRetry >= 1, '异步退避重试期间事件循环必须保持可调度，禁止 Atomics.wait 阻塞');
    assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { version: 3, lang: 'en', recovered: true });
    assert.deepEqual(listResidualArtifacts(dir).tmpFiles, []);

    const permFailFs = {
      promises: {
        ...fs.promises,
        async rename() {
          const err = new Error('EPERM: permanent lock');
          err.code = 'EPERM';
          throw err;
        }
      }
    };
    const rPermFail = await storage.safeWriteJsonAsync(
      targetPath,
      { version: 4, broken: true },
      { fs: permFailFs, renameRetryDelaysMs: [2, 2] }
    );
    assert.equal(rPermFail.ok, false);
    assert.equal(rPermFail.phase, 'rename');
    assert.equal(rPermFail.code, 'EPERM');
    assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { version: 3, lang: 'en', recovered: true });
    assert.deepEqual(listResidualArtifacts(dir).tmpFiles, []);

    const dirTarget = path.join(dir, 'sub-dir');
    fs.mkdirSync(dirTarget);
    const rDir = await storage.safeWriteJsonAsync(dirTarget, { ok: true });
    assert.equal(rDir.ok, false);
    assert.equal(rDir.phase, 'validate_target');
    assert.equal(rDir.code, 'EISDIR');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pro6-2: savePluginSettingsAsync 返回值结构与同步 savePluginSettings 100% 一致（覆盖全部核心场景）', async () => {
  const dirSync = makeSandboxDir('parity-sync');
  const dirAsync = makeSandboxDir('parity-async');
  try {
    const steps = [
      { panelLanguage: 'en', hoverCardsEnabled: false, uiPreferences: { barFontScale: 'large', themeMode: 'dark' } },
      { quotaAutoStartPatch: { weeklyEnabled: true } },
      { quotaAutoStartPatch: { fiveHourEnabled: true } },
      { quotaAutoStartPatch: { selected: true, poolKey: 'shared_3p_pool' } },
      { panelLanguage: 'ja', showTurnFooterStats: false },
      {
        email: 'pro6-user@example.com',
        customPlan: {
          planTierOverride: 'pro',
          currency: 'USD',
          actualPricePaid: 20,
          country: 'US',
          subscriptionRegion: 'US'
        }
      },
      { email: 'pro6-user@example.com', clearPlan: true }
    ];

    for (let i = 0; i < steps.length; i++) {
      const payload = steps[i];
      const syncRes = collector.savePluginSettings(payload, { targetDir: dirSync });
      const asyncRes = await collector.savePluginSettingsAsync(payload, { targetDir: dirAsync });

      assert.deepEqual(
        Object.keys(asyncRes).sort(),
        Object.keys(syncRes).sort(),
        `步骤 #${i} 异步与同步返回字段键集合必须 100% 一致`
      );
      assert.equal(asyncRes.ok, syncRes.ok);
      assert.equal(asyncRes.partial, syncRes.partial);
      assert.equal(asyncRes.warning, syncRes.warning);
      assert.equal(asyncRes.archiveSynced, syncRes.archiveSynced);
      assert.equal(asyncRes.contextScopeMode, syncRes.contextScopeMode);
      assert.deepEqual(asyncRes.contextPreferences, syncRes.contextPreferences);
      const normUnified = (u) => {
        if (!u) return u;
        const copy = { ...u };
        delete copy.updatedAt;
        return copy;
      };
      assert.deepEqual(
        normUnified(asyncRes.contextUnifiedPreference),
        normUnified(syncRes.contextUnifiedPreference),
        `步骤 #${i} contextUnifiedPreference 必须完全一致`
      );
      assert.equal(typeof asyncRes.savedAt, 'string');
      assert.ok(asyncRes.path.endsWith('custom_plan_v1.json'));

      const normUi = (u) => {
        const copy = { ...(u || {}) };
        delete copy.updatedAt;
        return copy;
      };
      assert.deepEqual(normUi(asyncRes.uiPreferences), normUi(syncRes.uiPreferences), `步骤 #${i} uiPreferences 必须完全一致`);

      const normPlan = (p) => {
        if (!p) return p;
        const copy = { ...p };
        delete copy.updatedAt;
        return copy;
      };
      assert.deepEqual(normPlan(asyncRes.customPlan), normPlan(syncRes.customPlan), `步骤 #${i} customPlan 必须完全一致`);
    }

    const diskSync = JSON.parse(fs.readFileSync(path.join(dirSync, 'custom_plan_v1.json'), 'utf8'));
    const diskAsync = JSON.parse(fs.readFileSync(path.join(dirAsync, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(diskAsync.uiPreferences.panelLanguage, diskSync.uiPreferences.panelLanguage);
    assert.equal(diskAsync.uiPreferences.hoverCardsEnabled, diskSync.uiPreferences.hoverCardsEnabled);
    assert.equal(diskAsync.uiPreferences.showTurnFooterStats, diskSync.uiPreferences.showTurnFooterStats);
    assert.deepEqual(diskAsync.uiPreferences.quotaAutoStart, diskSync.uiPreferences.quotaAutoStart);
    assert.deepEqual(diskAsync.accounts, diskSync.accounts);
    assert.deepEqual(listResidualArtifacts(dirAsync), { tmpFiles: [], lockFiles: [] });
  } finally {
    fs.rmSync(dirSync, { recursive: true, force: true });
    fs.rmSync(dirAsync, { recursive: true, force: true });
  }
});

test('Pro6-3: 并发突发 20 次 savePluginSettingsAsync 主线程入队 < 15ms、自动微批写合并、按序零丢数据、无 .tmp 残留', async () => {
  const dir = makeSandboxDir('burst-20');
  try {
    let diskWriteCount = 0;
    const countedFs = {
      promises: {
        ...fs.promises,
        async rename(src, dst) {
          if (String(dst).endsWith('custom_plan_v1.json')) {
            diskWriteCount += 1;
          }
          return fs.promises.rename(src, dst);
        }
      }
    };

    const payloads = [
      { panelLanguage: 'en' },
      { hoverCardsEnabled: false },
      { showTurnFooterStats: false },
      { showComposerQuotaSummary: false },
      { simplifiedModelPickerEnabled: true },
      { nextPromptEnabled: true },
      { workStepsTranslateEnabled: false },
      { sessionFourViewsEnabled: true },
      { profileHomeEnabled: false },
      { codeCollapseEnabled: false },
      { turnBranchEnabled: true },
      { sidebarQuickPinEnabled: false },
      { sidebarAccountWidgetEnabled: false },
      { quotaAutoStartPatch: { weeklyEnabled: true } },
      { quotaAutoStartPatch: { fiveHourEnabled: true } },
      { quotaAutoStartPatch: { selected: true, poolKey: 'shared_gemini_main' } },
      { uiPreferences: { barFontScale: 'compact', footerContrast: 'high' } },
      { email: 'burst@example.com', customPlan: { planTierOverride: 'ultra', currency: 'USD', actualPricePaid: 249.99 } },
      { panelLanguage: 'zh-CN', themeMode: 'dark' },
      { displayMode: 'compact', hideAccountEmail: true }
    ];
    assert.equal(payloads.length, 20);

    const t0 = performance.now();
    const promises = payloads.map(p => collector.savePluginSettingsAsync(p, { targetDir: dir, fs: countedFs }));
    const syncEnqueueMs = performance.now() - t0;

    assert.ok(syncEnqueueMs < 15, `并发 20 次主线程同步入队耗时应 < 15ms，实测 ${syncEnqueueMs.toFixed(2)}ms`);

    const results = await Promise.all(promises);
    assert.equal(results.length, 20);
    for (let i = 0; i < results.length; i++) {
      assert.equal(results[i].ok, true, `第 ${i} 条返回 ok 应为 true`);
      assert.equal(results[i].uiPreferences.panelLanguage, 'zh-CN');
      assert.equal(results[i].uiPreferences.displayMode, 'compact');
      assert.equal(results[i].uiPreferences.hideAccountEmail, true);
    }

    assert.equal(diskWriteCount, 1, `同 tick 并发 20 次应微批合并为 1 次磁盘写入，实际写入 ${diskWriteCount} 次`);

    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(onDisk.uiPreferences.panelLanguage, 'zh-CN');
    assert.equal(onDisk.uiPreferences.hoverCardsEnabled, false);
    assert.equal(onDisk.uiPreferences.showTurnFooterStats, false);
    assert.equal(onDisk.uiPreferences.showComposerQuotaSummary, false);
    assert.equal(onDisk.uiPreferences.simplifiedModelPickerEnabled, true);
    assert.equal(onDisk.uiPreferences.nextPromptEnabled, true);
    assert.equal(onDisk.uiPreferences.workStepsTranslateEnabled, false);
    assert.equal(onDisk.uiPreferences.sessionFourViewsEnabled, true);
    assert.equal(onDisk.uiPreferences.profileHomeEnabled, false);
    assert.equal(onDisk.uiPreferences.codeCollapseEnabled, false);
    assert.equal(onDisk.uiPreferences.turnBranchEnabled, true);
    assert.equal(onDisk.uiPreferences.sidebarQuickPinEnabled, false);
    assert.equal(onDisk.uiPreferences.sidebarAccountWidgetEnabled, false);
    assert.equal(onDisk.uiPreferences.barFontScale, 'compact');
    assert.equal(onDisk.uiPreferences.footerContrast, 'high');
    assert.equal(onDisk.uiPreferences.themeMode, 'dark');
    assert.equal(onDisk.uiPreferences.displayMode, 'compact');
    assert.equal(onDisk.uiPreferences.hideAccountEmail, true);
    assert.equal(onDisk.uiPreferences.quotaAutoStart.weeklyEnabled, true);
    assert.equal(onDisk.uiPreferences.quotaAutoStart.fiveHourEnabled, true);
    assert.ok(onDisk.uiPreferences.quotaAutoStart.enabledPools.includes('shared_gemini_main'));
    assert.equal(onDisk.accounts['burst@example.com'].planTierOverride, 'ultra');
    assert.equal(onDisk.accounts['burst@example.com'].actualPricePaid, 249.99);

    assert.deepEqual(listResidualArtifacts(dir), { tmpFiles: [], lockFiles: [] });

    const rCache = await collector.savePluginSettingsAsync({ panelLanguage: 'fr' }, { targetDir: dir });
    assert.equal(rCache.ok, true);
    const loadedNow = collector.getPluginSettings({ targetDir: dir });
    assert.equal(loadedNow.panelLanguage, 'fr');
    assert.deepEqual(listResidualArtifacts(dir), { tmpFiles: [], lockFiles: [] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pro6-4: savePluginSettingsAsync 写入失败、锁忙超时与单条参数非法均准确返回 { ok: false, error } 支撑前端回滚', async () => {
  const dir = makeSandboxDir('rollback-errors');
  try {
    const initRes = await collector.savePluginSettingsAsync(
      { panelLanguage: 'zh-CN', hoverCardsEnabled: true },
      { targetDir: dir }
    );
    assert.equal(initRes.ok, true);

    const failingFs = {
      promises: {
        ...fs.promises,
        async rename() {
          const err = new Error('EACCES: read-only disk');
          err.code = 'EACCES';
          throw err;
        }
      }
    };
    const failWriteRes = await collector.savePluginSettingsAsync(
      { panelLanguage: 'de', hoverCardsEnabled: false },
      { targetDir: dir, fs: failingFs, writeOptions: { renameRetryDelaysMs: [1] } }
    );
    assert.equal(failWriteRes.ok, false);
    assert.equal(typeof failWriteRes.error, 'string');
    assert.ok(failWriteRes.error.length > 0);
    const afterFailDisk = JSON.parse(fs.readFileSync(path.join(dir, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(afterFailDisk.uiPreferences.panelLanguage, 'zh-CN');
    assert.equal(afterFailDisk.uiPreferences.hoverCardsEnabled, true);
    assert.deepEqual(listResidualArtifacts(dir), { tmpFiles: [], lockFiles: [] });

    const [okItem1, badItem, okItem2] = await Promise.all([
      collector.savePluginSettingsAsync({ panelLanguage: 'ko' }, { targetDir: dir }),
      collector.savePluginSettingsAsync({ uiPreferences: { autoCompactThreshold: 10 } }, { targetDir: dir }),
      collector.savePluginSettingsAsync({ turnBranchEnabled: true }, { targetDir: dir })
    ]);
    assert.equal(okItem1.ok, true);
    assert.equal(badItem.ok, false);
    assert.match(badItem.error, /50|99|自动压缩/);
    assert.equal(okItem2.ok, true);
    const afterMixedDisk = JSON.parse(fs.readFileSync(path.join(dir, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(afterMixedDisk.uiPreferences.panelLanguage, 'ko');
    assert.equal(afterMixedDisk.uiPreferences.turnBranchEnabled, true);
    assert.equal(afterMixedDisk.uiPreferences.autoCompactThreshold, undefined);

    const settingsPath = path.join(dir, 'custom_plan_v1.json');
    const lockFile = `${settingsPath}.lock`;
    fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, createdAtMs: Date.now(), nonce: 'held-by-test' }), 'utf8');
    try {
      const busyRes = await collector.savePluginSettingsAsync(
        { panelLanguage: 'es' },
        { targetDir: dir, lockTimeoutMs: 40 }
      );
      assert.equal(busyRes.ok, false);
      assert.equal(busyRes.error, 'settings_busy');
    } finally {
      if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
    }

    const nullRes = await collector.savePluginSettingsAsync(null, { targetDir: dir });
    assert.equal(nullRes.ok, false);
    assert.ok(nullRes.error);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pro6-5: host-transport /save-settings 不阻塞只读查询、写后失效陈旧只读单飞槽、支持无 timer 单飞衔接', async () => {
  const prevTransport = globalThis.__AGContextMeterHostTransport;
  const invokeLog = [];
  const pendingCalls = [];

  globalThis.__AGContextMeterHostTransport = {
    capabilities: { ...hostTransport.DEFAULT_DESKTOP_HOST_CAPABILITIES },
    invoke(route, body, opts) {
      const d = createDeferred();
      invokeLog.push({ route, body, opts });
      pendingCalls.push(d);
      return d.promise;
    }
  };

  try {
    const saveSlow = hostTransport.invokeHostTransport('/save-settings', { panelLanguage: 'en' });
    const scanFast = hostTransport.invokeHostTransport('/scan', { id: 's-1' });
    assert.equal(invokeLog.length, 2);
    assert.equal(invokeLog[0].route, '/save-settings');
    assert.equal(invokeLog[1].route, '/scan');
    assert.equal(invokeLog[0].opts?.signal, undefined, '无取消/超时守卫的写直通不应分配无谓 AbortController');

    pendingCalls[1].resolve({ ok: true, fast: true });
    assert.deepEqual(await scanFast, { ok: true, fast: true });
    pendingCalls[0].resolve({ ok: true, saved: true });
    assert.deepEqual(await saveSlow, { ok: true, saved: true });

    const preWriteRead = hostTransport.invokeHostTransport('/get-settings', {});
    const midWrite = hostTransport.invokeHostTransport('/save-settings', { panelLanguage: 'ja' });
    const postWriteRead = hostTransport.invokeHostTransport('/get-settings', {});
    assert.equal(invokeLog.length, 5, '写后新发起的 /get-settings 不得复用写前在途单飞请求');
    pendingCalls[2].resolve({ ok: true, panelLanguage: 'en' });
    pendingCalls[3].resolve({ ok: true, panelLanguage: 'ja' });
    pendingCalls[4].resolve({ ok: true, panelLanguage: 'ja' });
    assert.deepEqual(await preWriteRead, { ok: true, panelLanguage: 'en' });
    assert.deepEqual(await midWrite, { ok: true, panelLanguage: 'ja' });
    assert.deepEqual(await postWriteRead, { ok: true, panelLanguage: 'ja' });

    const beforeCoalesceLen = invokeLog.length;
    const c1 = hostTransport.invokeHostTransport('/save-settings', { panelLanguage: 'en' }, { coalesceSettingsPatch: true });
    const c2 = hostTransport.invokeHostTransport('/save-settings', { hoverCardsEnabled: false, uiPreferences: { barFontScale: 'large' } }, { coalesceSettingsPatch: true });
    const c3 = hostTransport.invokeHostTransport('/save-settings', { themeMode: 'dark', uiPreferences: { footerContrast: 'high' } }, { coalesceSettingsPatch: true });
    assert.equal(invokeLog.length, beforeCoalesceLen + 1);
    const readDuringCoalesce = hostTransport.invokeHostTransport('/quota', {});
    assert.equal(invokeLog.length, beforeCoalesceLen + 2, '单飞衔接写操作绝不能阻塞只读 /quota 查询');
    pendingCalls[beforeCoalesceLen + 1].resolve({ ok: true, quota: 99 });
    assert.deepEqual(await readDuringCoalesce, { ok: true, quota: 99 });

    pendingCalls[beforeCoalesceLen].resolve({ ok: true, batch: 1 });
    assert.deepEqual(await c1, { ok: true, batch: 1 });
    await Promise.resolve();
    assert.equal(invokeLog.length, beforeCoalesceLen + 3);
    assert.deepEqual(invokeLog[beforeCoalesceLen + 2].body, {
      hoverCardsEnabled: false,
      themeMode: 'dark',
      uiPreferences: { barFontScale: 'large', footerContrast: 'high' }
    });
    pendingCalls[beforeCoalesceLen + 2].resolve({ ok: true, batch: 2 });
    assert.deepEqual(await Promise.all([c2, c3]), [{ ok: true, batch: 2 }, { ok: true, batch: 2 }]);
  } finally {
    hostTransport.clearHostTransportInFlight();
    if (prevTransport === undefined) delete globalThis.__AGContextMeterHostTransport;
    else globalThis.__AGContextMeterHostTransport = prevTransport;
  }
});

test('Pro6-6: local-api.readHostThemeConfigAsync 与同步版等价，且 meter-main.js 主进程 IPC 已接入异步非阻塞保存与主题读取', async () => {
  const dir = makeSandboxDir('host-theme-async');
  try {
    const cfgPath = path.join(dir, 'config.json');
    const pluginsDir = path.join(dir, 'plugins');
    const themeDir = path.join(pluginsDir, 'my-theme', 'themes');
    fs.mkdirSync(themeDir, { recursive: true });
    fs.writeFileSync(
      path.join(themeDir, 'midnight.json'),
      JSON.stringify({
        name: 'Midnight Pro',
        mode: 'dark',
        seeds: { background: '#111827', foreground: '#f3f4f6', primary: '#3b82f6' }
      }),
      'utf8'
    );
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        userSettings: {
          themeMode: 'THEME_MODE_DARK',
          conversationWidth: 'CONVERSATION_WIDTH_WIDE',
          customThemeSeedsDark: { preset: 'Midnight Pro' }
        }
      }),
      'utf8'
    );

    const syncTheme = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir, appStoragePath: false });
    const asyncTheme = await localApi.readHostThemeConfigAsync({ configPath: cfgPath, pluginsDir, appStoragePath: false });
    assert.deepEqual(asyncTheme, syncTheme);
    assert.equal(asyncTheme.mode, 'dark');
    assert.equal(asyncTheme.seedsDark.background, '#111827');

    const mainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
    assert.match(mainSrc, /ipcMain\.handle\('context-meter:save-settings'[\s\S]{0,400}await savePluginSettingsAsync\(/);
    assert.match(mainSrc, /ipcMain\.handle\('context-meter:get-settings'[\s\S]{0,600}await localApiMod\.readHostThemeConfigAsync\(/);
    assert.match(mainSrc, /ipcMain\.handle\('context-meter:host-theme'[\s\S]{0,1200}await readHostThemeConfigAsync\(/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
