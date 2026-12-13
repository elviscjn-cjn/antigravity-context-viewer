'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');
const accountsMod = require('../lib/meter-accounts');
const taskQuota = require('../lib/meter-task-quota');
const dailyCompare = require('../src/renderer/daily-usage-compare');
const nextPrompt = require('../lib/meter-next-prompt');

function makeQuotaSnap({
  accountScopeKey = 'acct_main',
  email = 'main@example.com',
  fetchedAtMs,
  frac5h = 0.9,
  frac7d = 0.96,
  reset5hMs,
  reset7dMs
}) {
  return {
    ok: true,
    email,
    accountScopeKey,
    identityVerified: true,
    fetchedAtMs,
    lastSuccessAtMs: fetchedAtMs,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs,
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          sourceType: 'quota_summary_and_configs',
          buckets: [
            {
              bucketId: 'gemini_5h',
              windowKey: '5h',
              windowShort: '5h',
              remainingFraction: frac5h,
              resetAtMs: reset5hMs,
              resetTimeIso: reset5hMs ? new Date(reset5hMs).toISOString() : null
            },
            {
              bucketId: 'gemini_7d',
              windowKey: 'weekly',
              windowShort: '7d',
              remainingFraction: frac7d,
              resetAtMs: reset7dMs,
              resetTimeIso: reset7dMs ? new Date(reset7dMs).toISOString() : null
            }
          ]
        }
      ]
    }
  };
}

function makeFakeDomEnv() {
  class FakeElement {
    constructor(tag) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.style = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this._text = '';
      this._listeners = new Map();
      this._classSet = new Set();
      this.classList = {
        add: (...cls) => cls.forEach(c => c && this._classSet.add(c)),
        remove: (...cls) => cls.forEach(c => this._classSet.delete(c)),
        contains: (c) => this._classSet.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !this._classSet.has(c) : Boolean(force);
          if (on) this._classSet.add(c);
          else this._classSet.delete(c);
          return on;
        }
      };
      this.ownerDocument = null;
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return Array.from(this._classSet).join(' '); }
    set className(v) {
      this._classSet = new Set(String(v || '').split(/\s+/).filter(Boolean));
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v == null ? '' : v);
      this.children = [];
    }
    set innerHTML(v) {
      this._html = String(v == null ? '' : v);
      this.children = [];
    }
    get innerHTML() { return this._html || ''; }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.className = val;
      if (key === 'hidden') this.hidden = true;
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument;
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      const list = this._listeners.get(ev.type) || [];
      for (const fn of list) fn(ev);
    }
    click() {
      let cur = this;
      const ev = { type: 'click', target: this, preventDefault() {}, stopPropagation() {} };
      while (cur) {
        cur.dispatchEvent(ev);
        cur = cur.parentNode;
      }
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (matchesSimpleSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getElementById(id) {
      if (this.id === id) return this;
      const out = this.querySelector(`#${id}`);
      return out;
    }
  }

  function matchesSimpleSelector(el, sel) {
    if (!el || !sel) return false;
    const s = String(sel).trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    const attrEq = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
    if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
    const attrHas = s.match(/^\[([^=\]]+)\]$/);
    if (attrHas) return el.getAttribute(attrHas[1]) !== null;
    const clsAttr = s.match(/^\.([a-zA-Z0-9_-]+)\[([^=\]]+)\]$/);
    if (clsAttr) return el.classList.contains(clsAttr[1]) && el.getAttribute(clsAttr[2]) !== null;
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    return el.tagName === s.toUpperCase();
  }

  const doc = {
    createElement(tag) {
      const el = new FakeElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    createElementNS(_ns, tag) {
      const el = new FakeElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    _listeners: new Map(),
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
  };
  return { doc, FakeElement };
}

test('4 验证1：默认设置下 30 分钟模拟时钟，插件直接发出的 googleapis.com 请求数为 0，并记录 language_server 请求日志', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-supp34-sim30-'));
  try {
    const directGoogleApiCalls = [];
    const languageServerCalls = [];

    const spyFetch = async (url) => {
      directGoogleApiCalls.push({ url: String(url), at: Date.now() });
      return { ok: true, status: 200, text: async () => '{}' };
    };

    // 默认设置：#161 极简默认关闭自动与每轮查询；本用例显式开启自动查额度后检验 30 分钟内 googleapis.com 零直连请求
    const settings = collector.getPluginSettings(tmpDir);
    assert.equal(settings.autoQuotaRefreshEnabled, false);
    assert.equal(settings.autoQuotaRefreshIntervalMin, 15);
    assert.equal(settings.perTurnQuotaStatsEnabled, false);
    assert.equal(settings.directBackupAccountQuotaQueryEnabled, false);

    const gate = core.createAutoQuotaGate({ ...settings, autoQuotaRefreshEnabled: true, perTurnQuotaStatsEnabled: true });
    const futureIso = new Date(Date.now() + 7200000).toISOString();
    const pastIso = new Date(Date.now() - 3600000).toISOString();
    const mockCredStore = {
      captureSnapshot: () => ({ snap: 1 }),
      restoreSnapshot: () => ({ ok: true }),
      applyCredential: () => ({ ok: true })
    };
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      credentialStore: mockCredStore,
      restartLanguageServers: async () => ({ ok: true }),
      getHostUserStatus: async () => ({ email: 'backup@example.com' }),
      fetch: spyFetch,
      autoQuotaGate: (req) => gate.checkAndConsume({ manual: false, source: req.source, nowMs: req.nowMs })
    });
    mgr.addAccountWithCredential({ email: 'active@example.com', accessToken: 'a1', refreshToken: 'r1', expiresAt: futureIso });
    mgr.addAccountWithCredential({ email: 'backup@example.com', accessToken: 'b1', refreshToken: 'r2', expiresAt: futureIso });
    const st = mgr.loadStore();
    st.activeAccountEmail = 'active@example.com';
    st.accounts['backup@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.2, resetTimeIso: pastIso }] }]
    };
    st.accounts['backup@example.com'].lastQuotaUpdatedAtMs = Date.now() - 3 * 3600000;
    st.autoSwitch = { enabled: true, poolKey: 'shared_gemini_main', windowKey: '5h', metricMode: 'remaining_pct', thresholdPct: 20, debounceSec: 0, cooldownSec: 60, candidates: ['active@example.com', 'backup@example.com'] };
    mgr.saveStore(st);

    const baseT = Date.UTC(2026, 11, 2, 10, 0, 0);
    // 模拟 30 分钟运行：每 5 分钟空闲轮询 + 第 6/16/26 分钟发生 3 轮对话（轮前 + 轮后，其中第 1 轮极短 20s 触发 60s 保护）+ 备用账号点击刷新 + 自动切号 + 下一句预测 + OAuth 添加
    for (let sec = 0; sec <= 30 * 60; sec += 20) {
      const tNow = baseT + sec * 1000;
      if (sec % (5 * 60) === 0) {
        const r = gate.checkAndConsume({ source: 'auto_poll', nowMs: tNow, channel: 'language_server', directGoogleApi: false });
        if (r.allowed) languageServerCalls.push({ min: Number((sec / 60).toFixed(2)), source: 'auto_poll', rpc: 'GetUserStatus + RetrieveUserQuotaSummary' });
      }
      if (sec === 6 * 60 || sec === 16 * 60 || sec === 26 * 60) {
        const pre = gate.checkAndConsume({ source: 'pre_turn_submit', nowMs: tNow, channel: 'language_server', directGoogleApi: false });
        if (pre.allowed) languageServerCalls.push({ min: Number((sec / 60).toFixed(2)), source: 'pre_turn_submit', rpc: 'GetUserStatus + RetrieveUserQuotaSummary(forceRefresh:true)' });
      }
      // 第 1 轮只用了 20 秒（应被 60s 最小间隔拦下，随后在 +60s 补刷）；第 2/3 轮用了 80 秒（直接放行）
      if (sec === 6 * 60 + 20) {
        const blockedPost = gate.checkAndConsume({ source: 'post_turn', nowMs: tNow, channel: 'language_server', directGoogleApi: false });
        assert.equal(blockedPost.allowed, false);
        assert.equal(blockedPost.reason, 'per_turn_rate_limited');
      }
      if (sec === 7 * 60 || sec === 17 * 60 + 20 || sec === 27 * 60 + 20) {
        const post = gate.checkAndConsume({ source: 'post_turn', nowMs: tNow, channel: 'language_server', directGoogleApi: false });
        if (post.allowed) languageServerCalls.push({ min: Number((sec / 60).toFixed(2)), source: 'post_turn', rpc: 'GetUserStatus + RetrieveUserQuotaSummary(forceRefresh:true)' });
      }
    }

    // 期间用户尝试点击备用账号刷新、触发自动切号、尝试 OAuth 添加、尝试下一句预测：全部 0 次 googleapis.com 请求
    const backupRef = await mgr.refreshAccountQuota('backup@example.com');
    assert.equal(backupRef.ok, false);
    assert.equal(backupRef.blockedByPolicy, true);
    assert.equal(backupRef.error, '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号');

    const oauthRes = await mgr.startOAuthLogin();
    assert.equal(oauthRes.ok, false);
    assert.equal(oauthRes.blockedByPolicy, true);

    await mgr.evaluateAutoSwitch({
      activeEmail: 'active@example.com',
      activeSnapshot: makeQuotaSnap({ fetchedAtMs: baseT + 1000, frac5h: 0.1 }).snapshot,
      syncState: 'fresh',
      nowMs: baseT + 60000
    });

    const npRes = await nextPrompt.predictNextPromptAsync({
      cascadeId: 'sim-1',
      turns: [
        { role: 'user', sourceType: 'user', text: '帮我查一下配置' },
        { role: 'assistant', sourceType: 'assistant', text: '已完成检查，结果正常。' }
      ]
    }, { stateDir: tmpDir, fetch: spyFetch, accessToken: 'fake-tok' });
    assert.equal(npRes.ok, false);
    assert.equal(npRes.reason, 'direct_query_disabled');

    // 核验核心硬指标：插件自己直接发出的 *.googleapis.com 请求数为 0
    assert.equal(directGoogleApiCalls.length, 0, '默认设置下插件自己直接发出的 googleapis.com 请求必须严格为 0');
    // 核验 language_server 通道调用间隔：空闲 auto_poll 至少 15 分钟一次，所有对话前后调用任意两次间隔 >= 60s
    const idlePolls = languageServerCalls.filter(c => c.source === 'auto_poll');
    assert.equal(idlePolls.length, 3, '0 / 15 / 30 分钟触发 3 次空闲轮询');
    for (let i = 1; i < idlePolls.length; i++) {
      assert.ok((idlePolls[i].min - idlePolls[i - 1].min) >= 15, '空闲轮询间隔 >= 15 分钟');
    }
    const turnCalls = languageServerCalls.filter(c => c.source === 'pre_turn_submit' || c.source === 'post_turn');
    assert.equal(turnCalls.length, 6, '3 轮对话各触发轮前 + 轮后共 6 次 language_server 刷新');
    for (let i = 1; i < turnCalls.length; i++) {
      assert.ok((turnCalls[i].min - turnCalls[i - 1].min) * 60 >= 60, '对话前后任意两次刷新间隔 >= 60 秒');
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('对话前后 60s 限速、每轮精确算出 5H/7D 百分比、关闭每轮统计或关闭总开关后停用', () => {
  const gate = core.createAutoQuotaGate({
    autoQuotaRefreshEnabled: true,
    autoQuotaRefreshIntervalMin: 15,
    perTurnQuotaStatsEnabled: true
  });
  const t0 = Date.UTC(2026, 11, 2, 11, 0, 0);
  // 轮前允许，30 秒后轮后被 60s 限速挡住，60 秒后放行
  assert.equal(gate.checkAndConsume({ source: 'pre_turn_submit', nowMs: t0 }).allowed, true);
  const tooSoon = gate.checkAndConsume({ source: 'post_turn', nowMs: t0 + 30000 });
  assert.equal(tooSoon.allowed, false);
  assert.equal(tooSoon.reason, 'per_turn_rate_limited');
  assert.equal(tooSoon.retryAfterMs, 30000);
  assert.equal(gate.checkAndConsume({ source: 'post_turn', nowMs: t0 + 60000 }).allowed, true);

  // 空闲仍保持 15 分钟一次
  assert.equal(gate.checkAndConsume({ source: 'auto_poll', nowMs: t0 + 61000 }).allowed, true);
  assert.equal(gate.checkAndConsume({ source: 'auto_poll', nowMs: t0 + 10 * 60000 }).allowed, false);
  assert.equal(gate.checkAndConsume({ source: 'auto_poll', nowMs: t0 + 16 * 60000 + 1000 }).allowed, true);

  // 关闭「每轮额度统计」：对话前后返回 per_turn_stats_disabled
  gate.updateSettings({ perTurnQuotaStatsEnabled: false });
  const offPerTurn = gate.checkAndConsume({ source: 'pre_turn_submit', nowMs: t0 + 25 * 60000 });
  assert.equal(offPerTurn.allowed, false);
  assert.equal(offPerTurn.reason, 'per_turn_stats_disabled');

  // 关闭「自动查询额度」总开关：即使每轮统计为 true 也一并停用
  gate.updateSettings({ autoQuotaRefreshEnabled: false, perTurnQuotaStatsEnabled: true });
  const offMaster = gate.checkAndConsume({ source: 'post_turn', nowMs: t0 + 40 * 60000 });
  assert.equal(offMaster.allowed, false);
  assert.equal(offMaster.reason, 'auto_quota_disabled');

  // 每轮真实消耗计算（5H 和 7D 精确百分比）
  const tracker = taskQuota.createTaskQuotaTracker();
  const reset5h = t0 + 4 * 3600000;
  const reset7d = t0 + 6 * 86400000;
  tracker.recordSnapshot(makeQuotaSnap({ fetchedAtMs: t0, frac5h: 0.85, frac7d: 0.94, reset5hMs: reset5h, reset7dMs: reset7d }), { nowMs: t0 });
  tracker.beginTask({ taskId: 'sess-1::turn-1', sessionId: 'sess-1', accountScopeKey: 'acct_main', poolKey: 'shared_gemini_main', modelId: 'gemini-4-neon', nowMs: t0 + 5000 });
  tracker.finishTask('sess-1::turn-1', { taskStatus: 'completed', nowMs: t0 + 65000 });
  tracker.recordSnapshot(makeQuotaSnap({ fetchedAtMs: t0 + 66000, frac5h: 0.825, frac7d: 0.936, reset5hMs: reset5h, reset7dMs: reset7d }), { nowMs: t0 + 66000 });

  const obs = tracker.getTaskObservation('sess-1::turn-1', t0 + 67000);
  assert.equal(obs.windows['5h'].status, 'observed');
  assert.equal(obs.windows['5h'].deltaPp, 2.5);
  assert.equal(obs.windows.weekly.status, 'observed');
  assert.equal(obs.windows.weekly.deltaPp, 0.4);
  const compact = taskQuota.formatTaskQuotaCompact(obs, 'zh-CN');
  assert.match(compact, /5H −2\.5% 观测/);
  assert.match(compact, /7D −0\.4% 观测/);
});

test('中间 3 轮拿不到真实数据 -> ≈估算过渡 -> 拿到真实数据按比例精确重算、和等于真实差值、今日用量与校准值同步更新，且跨重置时间分开计算', () => {
  const t0 = new Date(2026, 11, 2, 14, 0, 0).getTime();
  const reset5h = t0 + 4 * 3600000;
  const reset7d = t0 + 6 * 86400000;
  const prevReal = makeQuotaSnap({ fetchedAtMs: t0, frac5h: 0.90, frac7d: 0.96, reset5hMs: reset5h, reset7dMs: reset7d });

  // 初始校准表：5H 100k tok/1%，7D 500k tok/1%
  const calStore = {};
  taskQuota.updateTokensPerPpCalibration(calStore, {
    accountScopeKey: 'acct_main', poolKey: 'shared_gemini_main', windowKey: '5h',
    deltaTokens: 200000, deltaPp: 2, nowMs: t0 - 600000, source: 'seed'
  });
  taskQuota.updateTokensPerPpCalibration(calStore, {
    accountScopeKey: 'acct_main', poolKey: 'shared_gemini_main', windowKey: 'weekly',
    deltaTokens: 500000, deltaPp: 1, nowMs: t0 - 600000, source: 'seed'
  });

  // 初始化今日用量状态并喂入起始真实快照
  const dailyState = dailyCompare.createEmptyState();
  dailyCompare.applyQuotaSnapshot(dailyState, taskQuota.normalizeHostQuotaSnapshot(prevReal, { nowMs: t0 }));

  // 中间 3 轮拿不到真实数据：100k / 300k / 600k tokens（总计 1,000,000）
  const turnTokensList = [100000, 300000, 600000];
  const estTurns = turnTokensList.map((tok, i) => {
    const est = taskQuota.createEstimatedTurnQuotaObservation({
      taskId: `sess-est::turn-${i + 1}`,
      sessionId: 'sess-est',
      accountScopeKey: 'acct_main',
      poolKey: 'shared_gemini_main',
      turnTokens: tok,
      startedAtMs: t0 + (i + 1) * 60000,
      endedAtMs: t0 + (i + 1) * 60000 + 25000,
      calibrationStore: calStore,
      anchorSnapshot: taskQuota.normalizeHostQuotaSnapshot(prevReal, { nowMs: t0 }),
      nowMs: t0 + (i + 1) * 60000 + 25000
    });
    dailyCompare.applyEstimatedTurnQuota(dailyState, { accountKey: 'acct_main', poolKey: 'shared_gemini_main', windowKey: '5h', pp: est.windows['5h'].deltaPp, ts: est.endedAtMs });
    dailyCompare.applyEstimatedTurnQuota(dailyState, { accountKey: 'acct_main', poolKey: 'shared_gemini_main', windowKey: 'weekly', pp: est.windows.weekly.deltaPp, ts: est.endedAtMs });
    return est;
  });

  // 验证 3 轮先显示 ≈ 估算值（1% + 3% + 6% = 10% 估算）
  assert.equal(estTurns[0].windows['5h'].status, 'estimated');
  assert.match(taskQuota.formatTaskQuotaCompact(estTurns[0], 'zh-CN'), /^≈5H −1% · ≈7D −0\.2%/);
  const cmpBefore = dailyCompare.buildDailyComparison(dailyState, 'acct_main', t0 + 4 * 60000, {});
  assert.equal(cmpBefore.today.q5, 10);
  assert.equal(cmpBefore.today.estimated, true);

  // 点击「获取真实数据」拿到真实读数：5H 90% -> 82%（真实差值 8.00pp），7D 96% -> 94.5%（真实差值 1.50pp）
  const nextReal = makeQuotaSnap({ fetchedAtMs: t0 + 5 * 60000, frac5h: 0.82, frac7d: 0.945, reset5hMs: reset5h, reset7dMs: reset7d });
  const rec = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevReal,
    nextRealSnap: nextReal,
    estimatedTurns: estTurns,
    calibrationStore: calStore,
    nowMs: t0 + 5 * 60000
  });
  assert.equal(rec.ok, true);
  assert.equal(rec.turns.length, 3);
  const sum5h = Number(rec.turns.reduce((s, x) => s + x.windows['5h'].deltaPp, 0).toFixed(2));
  const sum7d = Number(rec.turns.reduce((s, x) => s + x.windows.weekly.deltaPp, 0).toFixed(2));
  assert.equal(sum5h, 8.0, '3 轮 5H 重算之和必须严格等于前后两次真实读数差值 8.00pp');
  assert.equal(sum7d, 1.5, '3 轮 7D 重算之和必须严格等于前后两次真实读数差值 1.50pp');
  assert.deepEqual(rec.turns.map(x => x.windows['5h'].deltaPp), [0.8, 2.4, 4.8]);
  assert.deepEqual(rec.turns.map(x => x.windows.weekly.deltaPp), [0.15, 0.45, 0.9]);
  for (const t of rec.turns) {
    assert.equal(t.isEstimated, false);
    assert.equal(t.windows['5h'].status, 'reconciled_real');
    assert.doesNotMatch(taskQuota.formatTaskQuotaCompact(t, 'zh-CN'), /≈/);
  }

  // 验证今日用量同步重算为真实值 8.00 / 1.50 且不再标 estimated
  dailyCompare.reconcileDailyUsageFromRealSnapshot(
    dailyState,
    taskQuota.normalizeHostQuotaSnapshot(nextReal, { nowMs: t0 + 5 * 60000 }),
    { adjustments: rec.dailyAdjustments, tokensNow: { total: 1000000 } }
  );
  const cmpAfter = dailyCompare.buildDailyComparison(dailyState, 'acct_main', t0 + 5 * 60000, {});
  assert.equal(cmpAfter.today.q5, 8);
  assert.equal(cmpAfter.today.q7, 1.5);
  assert.equal(cmpAfter.today.estimated, false);

  // 验证校准值已被本次真实样本更新（1,000,000 / 8 = 125,000，均值从 100,000 上调为 112,500）
  const updatedRate5h = taskQuota.getEffectiveTokensPerPp(calStore, 'acct_main', 'shared_gemini_main', '5h', t0 + 5 * 60000);
  assert.ok(updatedRate5h > 100000 && updatedRate5h <= 125000, `5H 校准值应更新，实际=${updatedRate5h}`);

  // 跨过额度重置时间场景：reset5h 在 t0 + 10m；前 2 轮在重置前，后 2 轮在重置后（200k / 600k）
  const resetBoundary = t0 + 10 * 60000;
  const preResetSnap = makeQuotaSnap({ fetchedAtMs: t0, frac5h: 0.20, frac7d: 0.80, reset5hMs: resetBoundary, reset7dMs: reset7d });
  const postResetSnap = makeQuotaSnap({ fetchedAtMs: t0 + 20 * 60000, frac5h: 0.92, frac7d: 0.78, reset5hMs: resetBoundary + 5 * 3600000, reset7dMs: reset7d });
  const mkEst = (id, sMin, eMin, tok) => taskQuota.createEstimatedTurnQuotaObservation({
    taskId: id, sessionId: 'sess-cross', accountScopeKey: 'acct_main', poolKey: 'shared_gemini_main',
    turnTokens: tok, startedAtMs: t0 + sMin * 60000, endedAtMs: t0 + eMin * 60000,
    calibrationStore: calStore, nowMs: t0 + eMin * 60000
  });
  const crossTurns = [
    mkEst('pre-1', 2, 3, 150000),
    mkEst('pre-2', 6, 7, 250000),
    mkEst('post-1', 12, 13, 200000),
    mkEst('post-2', 15, 16, 600000)
  ];
  const crossRes = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: preResetSnap,
    nextRealSnap: postResetSnap,
    estimatedTurns: crossTurns,
    calibrationStore: calStore,
    nowMs: t0 + 20 * 60000,
    lang: 'zh-CN'
  });
  // 重置前 2 轮 5H 保留 ≈ 并附原因说明
  assert.equal(crossRes.turns[0].windows['5h'].status, 'estimated');
  assert.equal(crossRes.turns[0].windows['5h'].reconcileBlockedReason, 'reset_boundary_crossed');
  assert.match(crossRes.turns[0].windows['5h'].reconcileBlockedHint, /重置/);
  assert.equal(crossRes.turns[1].windows['5h'].status, 'estimated');
  // 重置后 2 轮 5H 按新周期满额 100% -> 92% = 8.00pp 按 1:3 分摊成 2.00 + 6.00 = 8.00pp
  assert.equal(crossRes.turns[2].windows['5h'].status, 'reconciled_real');
  assert.equal(crossRes.turns[3].windows['5h'].status, 'reconciled_real');
  assert.equal(crossRes.turns[2].windows['5h'].deltaPp, 2.0);
  assert.equal(crossRes.turns[3].windows['5h'].deltaPp, 6.0);
  // 未跨重置的 7D 窗口（80% -> 78% = 2.00pp）仍可对全部 4 轮精确分摊
  const sumCross7d = Number(crossRes.turns.reduce((s, x) => s + x.windows.weekly.deltaPp, 0).toFixed(2));
  assert.equal(sumCross7d, 2.0);
});

test('备用账号重置后显示 ≈ 已重置、刷新给出提示、开启直接查询必须先弹窗确认、开启后受统一关卡限速且更新日志完整', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-supp4-ui-'));
  try {
    // 1. 后端备用账号已过重置时间按已重置处理，且自动切号不发外网请求即可选中该候选
    const nowMs = Date.now();
    const expiredResetIso = new Date(nowMs - 2 * 3600000).toISOString();
    const futureResetIso = new Date(nowMs + 3 * 3600000).toISOString();
    let directFetchCalls = 0;
    const mgrOff = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      fetch: async () => { directFetchCalls += 1; return { ok: true, status: 200, text: async () => '{}' }; }
    });
    mgrOff.addAccountWithCredential({ email: 'cur@example.com', accessToken: 't1', refreshToken: 'r1', expiresAt: futureResetIso });
    mgrOff.addAccountWithCredential({ email: 'bak@example.com', accessToken: 't2', refreshToken: 'r2', expiresAt: futureResetIso });
    const st = mgrOff.loadStore();
    st.activeAccountEmail = 'cur@example.com';
    st.accounts['bak@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.05, resetTimeIso: expiredResetIso },
          { windowKey: 'weekly', remainingFraction: 0.65, resetTimeIso: futureResetIso }
        ]
      }]
    };
    st.accounts['bak@example.com'].lastQuotaUpdatedAtMs = nowMs - 4 * 3600000;
    st.autoSwitch = { enabled: true, poolKey: 'shared_gemini_main', windowKey: '5h', metricMode: 'remaining_pct', thresholdPct: 20, debounceSec: 0, cooldownSec: 60, candidates: ['cur@example.com', 'bak@example.com'] };
    mgrOff.saveStore(st);

    const ov = mgrOff.getOverviewState();
    assert.equal(ov.autoSwitchReadiness.switchableCount, 1, '备用账号 5H 重置时间已过时应按 ≈ 已重置判定为可用候选');
    assert.deepEqual(ov.autoSwitchReadiness.eligibleEmails, ['bak@example.com']);
    assert.equal(directFetchCalls, 0);

    // 2. 加载 context-settings-ui.js 实测：备用账号显示「≈ 已重置」与「4 小时前 · 切换到该账号后更新」、点击刷新提示、开启直查必须先确认
    const uiApi = require('../src/renderer/context-settings-ui');
    assert.ok(uiApi && typeof uiApi.renderHostAccountsPage === 'function');

    const { doc } = makeFakeDomEnv();
    const root = doc.createElement('section');
    root.id = 'ag-ac-root';
    const makeChild = (id, tag = 'div', attrs = {}) => {
      const el = doc.createElement(tag);
      if (id) el.id = id;
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      root.appendChild(el);
      return el;
    };
    makeChild('ag-ac-rows');
    makeChild('ag-ac-toast').hidden = true;
    makeChild('ag-ac-sw-perTurnQuotaStatsEnabled', 'button', { 'aria-checked': 'true', 'data-ag-ac-switch': 'perTurnQuotaStatsEnabled' });
    const dqSw = makeChild('ag-ac-sw-directBackupAccountQuotaQueryEnabled', 'button', { 'aria-checked': 'false', 'data-ag-ac-switch': 'directBackupAccountQuotaQueryEnabled' });
    const dqModal = makeChild('ag-ac-direct-query-confirm', 'div', { role: 'dialog' });
    dqModal.hidden = true;
    const dqCancel = doc.createElement('button'); dqCancel.id = 'ag-ac-dq-confirm-cancel'; dqModal.appendChild(dqCancel);
    const dqOk = doc.createElement('button'); dqOk.id = 'ag-ac-dq-confirm-ok'; dqModal.appendChild(dqOk);

    const changes = [];
    const actions = [];
    uiApi.initHostAccountsPage(root, {
      onChange: (k, v, meta) => changes.push({ k, v, meta }),
      onAction: (a, p) => actions.push({ a, p })
    });
    uiApi.renderHostAccountsPage(root, {
      lang: 'zh-CN',
      nowMs,
      autoQuotaRefreshEnabled: true,
      perTurnQuotaStatsEnabled: true,
      directBackupAccountQuotaQueryEnabled: false,
      accounts: [
        { email: 'cur@example.com', maskedEmail: 'cu***@example.com', isActive: true, hasRefreshToken: true, lastQuotaUpdatedAtMs: nowMs - 30000, quotaSnapshot: makeQuotaSnap({ fetchedAtMs: nowMs - 30000, frac5h: 0.75, frac7d: 0.88, reset5hMs: nowMs + 3600000, reset7dMs: nowMs + 86400000 }).snapshot },
        { email: 'bak@example.com', maskedEmail: 'ba***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: nowMs - 4 * 3600000, quotaSnapshot: st.accounts['bak@example.com'].quotaSnapshot }
      ]
    }, { forceRows: true });

    const rowsText = root.getElementById('ag-ac-rows').textContent;
    assert.match(rowsText, /≈ 已重置/, '备用账号已过重置时间必须显示 ≈ 已重置');
    assert.match(rowsText, /4 小时前 · 切换到该账号后更新/, '备用账号必须显示上次更新时间与切换后更新提示');

    // 点击备用账号刷新按钮 -> 不调用 onAction，直接弹 toast 提示
    const bakRow = root.querySelectorAll('.ag-ac-item').find(el => el.getAttribute('data-account-email') === 'bak@example.com');
    const bakRefreshBtn = bakRow.querySelector('[data-ac-op="refresh"]');
    bakRefreshBtn.click();
    assert.equal(actions.length, 0, '关闭直查时点备用账号刷新不得触发网络刷新动作');
    assert.match(root.getElementById('ag-ac-toast').textContent, /允许插件直接请求 Google 接口（有封号风险）/);

    // 点击「直接查询」开关 -> 必须先弹出确认框，不直接生效
    dqSw.click();
    assert.equal(dqModal.hidden, false, '第一次点击开启直接查询必须先弹出确认框');
    assert.equal(changes.length, 0, '确认前绝不能直接生效');
    // 点取消 -> 关闭弹窗仍保持关闭
    dqCancel.click();
    assert.equal(dqModal.hidden, true);
    assert.equal(changes.length, 0);
    // 再次点击后点确认 -> 真正触发开启
    dqSw.click();
    assert.equal(dqModal.hidden, false);
    dqOk.click();
    assert.equal(dqModal.hidden, true);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].k, 'directBackupAccountQuotaQueryEnabled');
    assert.equal(changes[0].v, true);

    // 3. 开启直接查询后：行为与任务 9 一致（antigravity/hub UA）且受统一关卡限速
    const sentHeaders = [];
    const gate = core.createAutoQuotaGate({ autoQuotaRefreshEnabled: true, autoQuotaRefreshIntervalMin: 15, directBackupAccountQuotaQueryEnabled: true });
    const mgrOn = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      directBackupAccountQuotaQueryEnabled: true,
      autoQuotaGate: (req) => gate.checkAndConsume({ manual: false, source: req.source, nowMs: req.nowMs }),
      fetch: async (url, init) => {
        sentHeaders.push({ url: String(url), ua: init?.headers?.['User-Agent'] || '' });
        if (String(url).includes('loadCodeAssist')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'p1', currentTier: { id: 'g1-pro-tier' } }) };
        }
        return {
          ok: true, status: 200, text: async () => JSON.stringify({
            models: {},
            groups: [{ groupId: 'g1', displayName: 'Gemini', buckets: [{ bucketId: 'b5', window: '5h', remainingFraction: 0.88, resetTime: futureResetIso }] }]
          })
        };
      }
    });
    const manualOnRes = await mgrOn.refreshAccountQuota('bak@example.com', { manual: true, nowMs });
    assert.equal(manualOnRes.ok, true);
    assert.ok(sentHeaders.some(h => /^antigravity\/hub\//.test(h.ua)), '开启直接查询后须保持任务 9 一致的 antigravity/hub UA');
    // 消耗一次自动额度后，自动切号补查必须受统一关卡限速
    assert.equal(gate.checkAndConsume({ source: 'auto_poll', nowMs }).allowed, true);
    const stOn = mgrOn.loadStore();
    stOn.accounts['bak@example.com'].lastQuotaUpdatedAtMs = nowMs - 20 * 60000; // 让候选过旧触发自动补查
    mgrOn.saveStore(stOn);
    const beforeLen = sentHeaders.length;
    await mgrOn.evaluateAutoSwitch({
      activeEmail: 'cur@example.com',
      activeSnapshot: makeQuotaSnap({ fetchedAtMs: nowMs + 10000, frac5h: 0.05 }).snapshot,
      syncState: 'fresh',
      nowMs: nowMs + 10000,
      directBackupAccountQuotaQueryEnabled: true
    });
    assert.equal(sentHeaders.length, beforeLen, '开启直接查询后自动补查仍必须受任务 7 统一关卡限速');

    // 4. 校验 RELEASE_NOTES.md、风控提示与三语 i18n
    const pkgMeta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const rn = fs.readFileSync(path.join(__dirname, '..', 'docs', 'RELEASE_NOTES.md'), 'utf8');
    const escapedVer = String(pkgMeta.version || '').replace(/\./g, '\\.');
    assert.match(rn, new RegExp(`# v${escapedVer}`));
    assert.match(rn, /English/i);
    const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
    assert.match(settingsUiSrc, /允许插件直接请求 Google 接口（有封号风险）/);
    assert.match(settingsUiSrc, /账号与额度/);
    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
    for (const key of ['ns.perTurnQuota.title', 'ns.perTurnQuota.desc', 'ns.directBackupQuota.title', 'ns.directBackupQuota.desc', 'accounts.backupAssumedReset', 'accounts.backupRefreshNeedDirect', 'accounts.autoSwitchBackupNote']) {
      assert.ok(i18nSrc.includes(`'${key}'`), `i18n 必须包含三语键 ${key}`);
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('无重置时间的备用账号记录：超过窗口时长（5H 加 5 小时 / 7D 加 7 天）显示 ≈ 已重置且自动切号视为可用，未超过仍显示旧百分比', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-no-reset-win-'));
  try {
    const nowMs = Date.UTC(2026, 11, 2, 11, 30, 0);
    const futureExpIso = new Date(nowMs + 7200000).toISOString();
    const nineHoursAgo = nowMs - 9 * 3600 * 1000;
    const twoHoursAgo = nowMs - 2 * 3600 * 1000;
    const eightDaysAgo = nowMs - 8 * 24 * 3600 * 1000;
    const threeDaysAgo = nowMs - 3 * 24 * 3600 * 1000;

    let directCalls = 0;
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      directBackupAccountQuotaQueryEnabled: false,
      fetch: async () => { directCalls += 1; return { ok: true, status: 200, text: async () => '{}' }; }
    });
    mgr.addAccountWithCredential({ email: 'active@example.com', accessToken: 'a0', refreshToken: 'r0', expiresAt: futureExpIso });
    mgr.addAccountWithCredential({ email: 'old9h@example.com', accessToken: 'a1', refreshToken: 'r1', expiresAt: futureExpIso });
    mgr.addAccountWithCredential({ email: 'recent2h@example.com', accessToken: 'a2', refreshToken: 'r2', expiresAt: futureExpIso });
    mgr.addAccountWithCredential({ email: 'old8d@example.com', accessToken: 'a3', refreshToken: 'r3', expiresAt: futureExpIso });
    mgr.addAccountWithCredential({ email: 'recent3d@example.com', accessToken: 'a4', refreshToken: 'r4', expiresAt: futureExpIso });

    const st = mgr.loadStore();
    st.activeAccountEmail = 'active@example.com';
    // 构造 9 小时前、无重置时间、5H 剩 12% 的记录
    st.accounts['old9h@example.com'].lastQuotaUpdatedAtMs = nineHoursAgo;
    st.accounts['old9h@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      fetchedAtMs: nineHoursAgo,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: 0.12, resetTimeIso: null, resetAtMs: null },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.45, resetTimeIso: null, resetAtMs: null }
        ]
      }]
    };
    // 构造 2 小时前、无重置时间、5H 剩 12% 的同样记录
    st.accounts['recent2h@example.com'].lastQuotaUpdatedAtMs = twoHoursAgo;
    st.accounts['recent2h@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      fetchedAtMs: twoHoursAgo,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: 0.12, resetTimeIso: null, resetAtMs: null },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.45, resetTimeIso: null, resetAtMs: null }
        ]
      }]
    };
    // 构造 8 天前与 3 天前、无重置时间、7D 剩 10% 的记录
    st.accounts['old8d@example.com'].lastQuotaUpdatedAtMs = eightDaysAgo;
    st.accounts['old8d@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      fetchedAtMs: eightDaysAgo,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [{ windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.10, resetTimeIso: null, resetAtMs: null }]
      }]
    };
    st.accounts['recent3d@example.com'].lastQuotaUpdatedAtMs = threeDaysAgo;
    st.accounts['recent3d@example.com'].quotaSnapshot = {
      schemaVersion: 1,
      syncState: 'fresh',
      fetchedAtMs: threeDaysAgo,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [{ windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.10, resetTimeIso: null, resetAtMs: null }]
      }]
    };
    mgr.saveStore(st);

    // 1. 自动切号评估（5H 阈值 20%）：9 小时前无重置时间 -> 按已重置视为可用；2 小时前无重置时间 -> 仍按 12% 判定不足
    const ready5h = mgr.evaluateAutoSwitchCandidateReadiness(st.accounts, {
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      metricMode: 'remaining_pct',
      thresholdPct: 20,
      candidates: ['active@example.com', 'old9h@example.com', 'recent2h@example.com']
    }, { activeEmail: 'active@example.com', nowMs, assumeResetWhenExpired: true });
    assert.deepEqual(ready5h.eligible.map(e => e.email), ['old9h@example.com'], '9 小时前无重置时间的 5H 12% 必须视为已重置可用');
    assert.equal(ready5h.eligible[0].assumedReset, true);
    assert.equal(ready5h.eligible[0].remainingPct, 100);
    assert.deepEqual(ready5h.belowThresholdEmails, ['recent2h@example.com'], '2 小时前无重置时间的 5H 12% 仍须按 12% 判定低于阈值');

    // 2. 自动切号评估（7D 阈值 20%）：8 天前 -> 视为已重置可用；3 天前 -> 仍按 10% 判定低于阈值
    const ready7d = mgr.evaluateAutoSwitchCandidateReadiness(st.accounts, {
      poolKey: 'shared_gemini_main',
      windowKey: '7d',
      metricMode: 'remaining_pct',
      thresholdPct: 20,
      candidates: ['active@example.com', 'old8d@example.com', 'recent3d@example.com']
    }, { activeEmail: 'active@example.com', nowMs, assumeResetWhenExpired: true });
    assert.deepEqual(ready7d.eligible.map(e => e.email), ['old8d@example.com'], '8 天前无重置时间的 7D 10% 必须视为已重置可用');
    assert.deepEqual(ready7d.belowThresholdEmails, ['recent3d@example.com'], '3 天前无重置时间的 7D 10% 仍须按 10% 判定低于阈值');

    // 3. 前端账号与额度页渲染验收
    const uiApi = require('../src/renderer/context-settings-ui');
    const { doc } = makeFakeDomEnv();
    const root = doc.createElement('section');
    root.id = 'ag-ac-root';
    const rowsEl = doc.createElement('div');
    rowsEl.id = 'ag-ac-rows';
    root.appendChild(rowsEl);
    uiApi.renderHostAccountsPage(root, {
      lang: 'zh-CN',
      nowMs,
      autoQuotaRefreshEnabled: true,
      perTurnQuotaStatsEnabled: true,
      directBackupAccountQuotaQueryEnabled: false,
      accounts: [
        { email: 'old9h@example.com', maskedEmail: 'ol***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: nineHoursAgo, quotaSnapshot: st.accounts['old9h@example.com'].quotaSnapshot },
        { email: 'recent2h@example.com', maskedEmail: 're***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: twoHoursAgo, quotaSnapshot: st.accounts['recent2h@example.com'].quotaSnapshot },
        { email: 'old8d@example.com', maskedEmail: 'o8***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: eightDaysAgo, quotaSnapshot: st.accounts['old8d@example.com'].quotaSnapshot },
        { email: 'recent3d@example.com', maskedEmail: 'r3***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: threeDaysAgo, quotaSnapshot: st.accounts['recent3d@example.com'].quotaSnapshot }
      ]
    }, { forceRows: true });

    const rowByEmail = (email) => root.querySelectorAll('.ag-ac-item').find(el => el.getAttribute('data-account-email') === email);
    const old9hRow = rowByEmail('old9h@example.com');
    const old9h5h = old9hRow.querySelector('[data-bar-key="gemini:5h"]');
    const old9h7d = old9hRow.querySelector('[data-bar-key="gemini:7d"]');
    assert.equal(old9h5h.getAttribute('data-assumed-reset'), 'true', '9 小时前无重置时间 5H 必须标记为已重置');
    assert.match(old9h5h.textContent, /≈ 已重置/, '9 小时前无重置时间 5H 必须显示 ≈ 已重置');
    assert.doesNotMatch(old9h5h.textContent, /12%/, '9 小时前无重置时间 5H 不应继续显示 12%');
    assert.equal(old9h7d.getAttribute('data-assumed-reset'), null, '9 小时前 7D 未超 7 天，不应误标已重置');
    assert.match(old9h7d.textContent, /45%/);

    const recent2hRow = rowByEmail('recent2h@example.com');
    const recent2h5h = recent2hRow.querySelector('[data-bar-key="gemini:5h"]');
    assert.equal(recent2h5h.getAttribute('data-assumed-reset'), null, '2 小时前 5H 未超 5 小时，不应标已重置');
    assert.match(recent2h5h.textContent, /12%/, '2 小时前 5H 仍须显示 12%');
    assert.match(recent2hRow.textContent, /2 小时前/, '2 小时前仍须显示 2 小时前');

    const old8d7d = rowByEmail('old8d@example.com').querySelector('[data-bar-key="gemini:7d"]');
    assert.equal(old8d7d.getAttribute('data-assumed-reset'), 'true');
    assert.match(old8d7d.textContent, /≈ 已重置/);
    const recent3d7d = rowByEmail('recent3d@example.com').querySelector('[data-bar-key="gemini:7d"]');
    assert.equal(recent3d7d.getAttribute('data-assumed-reset'), null);
    assert.match(recent3d7d.textContent, /10%/);
    assert.equal(directCalls, 0);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('备用账号重置时间已过时，无论直查开关开启还是关闭均显示 ≈ 已重置且自动切号视为可用', () => {
  const uiApi = require('../src/renderer/context-settings-ui');
  const beforeResetMs = Date.parse('2026-12-02T04:10:00Z'); // 重置前（北京时间 2026-12-02 12:10:00）
  const afterResetMs = Date.parse('2026-12-02T08:31:00Z');  // 重置后（北京时间 2026-12-02 16:31:00，晚于 16:30:00）
  const recordedAtMs = Date.parse('2026-12-01T18:15:00Z'); // 约 10 小时前
  const expiredResetIso = '2026-12-01T21:21:18Z'; // 已过近 7 小时
  const futureResetIso = '2026-12-02T08:30:00Z';  // fresh-low 的 5H 重置边界（北京时间 2026-12-02 16:30:00）

  for (const directEnabled of [false, true]) {
    let clockNowMs = beforeResetMs;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-backup-reset-both-'));
    try {
      const mgr = accountsMod.createAccountsManager({
        stateDir: tmpDir,
        directBackupAccountQuotaQueryEnabled: directEnabled,
        now: () => clockNowMs,
        fetch: async () => { throw new Error('unexpected_network_call'); }
      });
      const st = mgr.loadStore();
      st.activeAccountEmail = 'active@example.com';
      st.accounts['active@example.com'] = {
        email: 'active@example.com',
        credential: { refreshToken: 'rt-a' },
        lastQuotaUpdatedAtMs: beforeResetMs - 60_000,
        quotaSnapshot: {
          schemaVersion: 1,
          fetchedAtMs: beforeResetMs - 60_000,
          pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: 0.05, resetTimeIso: futureResetIso }] }]
        }
      };
      // 1) 有明确重置时间且已过期
      st.accounts['expired-with-iso@example.com'] = {
        email: 'expired-with-iso@example.com',
        credential: { refreshToken: 'rt-b' },
        lastQuotaUpdatedAtMs: recordedAtMs,
        quotaSnapshot: {
          schemaVersion: 1,
          fetchedAtMs: recordedAtMs,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [
              { windowKey: '5h', windowShort: '5h', remainingFraction: 0.12, resetTimeIso: expiredResetIso, resetAtMs: Date.parse(expiredResetIso) },
              { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.51, resetTimeIso: '2026-12-08T06:18:38Z', resetAtMs: Date.parse('2026-12-08T06:18:38Z') }
            ]
          }]
        }
      };
      // 2) 无重置时间但记录时间超过 5 小时窗口
      st.accounts['expired-by-window@example.com'] = {
        email: 'expired-by-window@example.com',
        credential: { refreshToken: 'rt-c' },
        lastQuotaUpdatedAtMs: recordedAtMs,
        quotaSnapshot: {
          schemaVersion: 1,
          fetchedAtMs: recordedAtMs,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: 0.05, resetTimeIso: null, resetAtMs: null }]
          }]
        }
      };
      // 3) 刚拉回的新数据（重置时间在 2026-12-02T08:30:00Z，剩余 12% 仍不足）
      st.accounts['fresh-low@example.com'] = {
        email: 'fresh-low@example.com',
        credential: { refreshToken: 'rt-d' },
        lastQuotaUpdatedAtMs: beforeResetMs - 30_000,
        quotaSnapshot: {
          schemaVersion: 1,
          fetchedAtMs: beforeResetMs - 30_000,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: 0.12, resetTimeIso: futureResetIso, resetAtMs: Date.parse(futureResetIso) }]
          }]
        }
      };
      st.autoSwitch = {
        enabled: true,
        poolKey: 'shared_gemini_main',
        windowKey: '5h',
        metricMode: 'remaining_pct',
        thresholdPct: 20,
        candidates: ['expired-with-iso@example.com', 'expired-by-window@example.com', 'fresh-low@example.com']
      };
      mgr.saveStore(st);

      // ===== 阶段 A：重置前（clockNowMs = 2026-12-02T04:10:00Z）=====
      const readinessBefore = mgr.evaluateAutoSwitchCandidateReadiness(st.accounts, st.autoSwitch, {
        activeEmail: 'active@example.com',
        nowMs: clockNowMs,
        enforceMaxAge: directEnabled
      });
      assert.deepEqual(
        readinessBefore.eligible.map(e => e.email).sort(),
        ['expired-by-window@example.com', 'expired-with-iso@example.com'],
        `directEnabled=${directEnabled} 重置前：过期记录应视为已重置可用`
      );
      assert.ok(readinessBefore.eligible.every(e => e.assumedReset === true && e.remainingPct === 100));
      assert.deepEqual(readinessBefore.belowThresholdEmails, ['fresh-low@example.com'], '重置前 fresh-low 未过期应按 12% 判定低于阈值');

      // 概览里的 autoSwitchReadiness 复用同一个可控时钟，不再依赖电脑真实时间
      const overviewBefore = mgr.getOverviewState();
      assert.deepEqual(
        overviewBefore.autoSwitchReadiness.eligibleEmails.slice().sort(),
        ['expired-by-window@example.com', 'expired-with-iso@example.com'],
        `directEnabled=${directEnabled} 重置前：getOverviewState 可切候选不应包含 fresh-low`
      );
      assert.deepEqual(overviewBefore.autoSwitchReadiness.belowThresholdEmails, ['fresh-low@example.com']);

      // 前端渲染账号与额度页（重置前）：过期条显示 ≈ 已重置，未过期 fresh-low 显示 12%
      const { doc } = makeFakeDomEnv();
      const root = doc.createElement('section');
      root.id = 'ag-ac-root';
      const rowsEl = doc.createElement('div');
      rowsEl.id = 'ag-ac-rows';
      root.appendChild(rowsEl);
      const renderAt = (tsMs) => {
        uiApi.renderHostAccountsPage(root, {
          lang: 'zh-CN',
          nowMs: tsMs,
          autoQuotaRefreshEnabled: true,
          perTurnQuotaStatsEnabled: true,
          directBackupAccountQuotaQueryEnabled: directEnabled,
          accounts: [
            { email: 'expired-with-iso@example.com', maskedEmail: 'ex1***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: recordedAtMs, quotaSnapshot: st.accounts['expired-with-iso@example.com'].quotaSnapshot },
            { email: 'expired-by-window@example.com', maskedEmail: 'ex2***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: recordedAtMs, quotaSnapshot: st.accounts['expired-by-window@example.com'].quotaSnapshot },
            { email: 'fresh-low@example.com', maskedEmail: 'fr***@example.com', isActive: false, hasRefreshToken: true, lastQuotaUpdatedAtMs: beforeResetMs - 30_000, quotaSnapshot: st.accounts['fresh-low@example.com'].quotaSnapshot }
          ]
        }, { forceRows: true });
      };
      const findBar = (email, key) => root.querySelectorAll('.ag-ac-item')
        .find(el => el.getAttribute('data-account-email') === email)
        ?.querySelector(`[data-bar-key="${key}"]`);

      renderAt(clockNowMs);
      const barIso5h = findBar('expired-with-iso@example.com', 'gemini:5h');
      const barIso7d = findBar('expired-with-iso@example.com', 'gemini:7d');
      assert.equal(barIso5h.getAttribute('data-assumed-reset'), 'true');
      assert.match(barIso5h.textContent, /≈ 已重置/);
      assert.doesNotMatch(barIso5h.textContent, /12%/);
      assert.equal(barIso7d.getAttribute('data-assumed-reset'), null);
      assert.match(barIso7d.textContent, /51%/);

      const barWin5h = findBar('expired-by-window@example.com', 'gemini:5h');
      assert.equal(barWin5h.getAttribute('data-assumed-reset'), 'true');
      assert.match(barWin5h.textContent, /≈ 已重置/);

      const barFresh5hBefore = findBar('fresh-low@example.com', 'gemini:5h');
      assert.equal(barFresh5hBefore.getAttribute('data-assumed-reset'), null);
      assert.match(barFresh5hBefore.textContent, /12%/);

      // ===== 阶段 B：推进可控时钟到重置后（clockNowMs = 2026-12-02T08:31:00Z）=====
      clockNowMs = afterResetMs;
      const readinessAfter = mgr.evaluateAutoSwitchCandidateReadiness(st.accounts, st.autoSwitch, {
        activeEmail: 'active@example.com',
        nowMs: clockNowMs,
        enforceMaxAge: directEnabled
      });
      assert.deepEqual(
        readinessAfter.eligible.map(e => e.email).sort(),
        ['expired-by-window@example.com', 'expired-with-iso@example.com', 'fresh-low@example.com'],
        `directEnabled=${directEnabled} 重置后：fresh-low 应进入可切候选`
      );
      assert.ok(readinessAfter.eligible.every(e => e.assumedReset === true && e.remainingPct === 100));
      assert.deepEqual(readinessAfter.belowThresholdEmails, []);

      const overviewAfter = mgr.getOverviewState();
      assert.deepEqual(
        overviewAfter.autoSwitchReadiness.eligibleEmails.slice().sort(),
        ['expired-by-window@example.com', 'expired-with-iso@example.com', 'fresh-low@example.com'],
        `directEnabled=${directEnabled} 重置后：getOverviewState 可切候选应包含 fresh-low`
      );
      assert.deepEqual(overviewAfter.autoSwitchReadiness.belowThresholdEmails, []);

      renderAt(clockNowMs);
      const barFresh5hAfter = findBar('fresh-low@example.com', 'gemini:5h');
      assert.equal(barFresh5hAfter.getAttribute('data-assumed-reset'), 'true');
      assert.match(barFresh5hAfter.textContent, /≈ 已重置/);
      assert.doesNotMatch(barFresh5hAfter.textContent, /12%/);
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
    }
  }
});

test('生产目录分离场景（AG_DIR 与 AG_METER_STATE_DIR 不同）开启直连开关后 startOAuthLogin 正确放行，关闭后正确拦截', async () => {
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-direct-agdir-'));
  const meterStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-direct-statedir-'));
  const prevAgDir = process.env.AG_DIR;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_DIR = agDir;
  process.env.AG_METER_STATE_DIR = meterStateDir;
  try {
    // 1. 模拟生产环境：savePluginSettings() 写入 AG_DIR/custom_plan_v1.json，而 meterStateDir 下无配置文件
    const saveOn = collector.savePluginSettings({
      directBackupAccountQuotaQueryEnabled: true,
      uiPreferences: { directBackupAccountQuotaQueryEnabled: true }
    });
    assert.equal(saveOn.ok, true);
    assert.equal(fs.existsSync(path.join(agDir, 'custom_plan_v1.json')), true);
    assert.equal(fs.existsSync(path.join(meterStateDir, 'custom_plan_v1.json')), false);

    let openedAuthUrl = '';
    // 2. 模拟生产环境调用方式（不显式传 stateDir，由默认 getStateDir() -> AG_METER_STATE_DIR 解析）
    const mgr = accountsMod.createAccountsManager({
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret',
      openExternal: (url) => {
        openedAuthUrl = String(url || '');
        setTimeout(() => { mgr.cancelOAuthLogin(); }, 20);
        return true;
      }
    });

    const onRes = await mgr.startOAuthLogin({ timeoutMs: 2000 });
    assert.notEqual(onRes.blockedByPolicy, true, '开启直连开关后不得再被 direct_query_disabled 拦截');
    assert.notEqual(onRes.reason, 'direct_query_disabled');
    assert.match(openedAuthUrl, /^https:\/\/accounts\.google\.com\/o\/oauth2\/(?:v2\/)?auth\?/);

    // 3. 关闭开关后，重新拦截
    const saveOff = collector.savePluginSettings({
      directBackupAccountQuotaQueryEnabled: false,
      uiPreferences: { directBackupAccountQuotaQueryEnabled: false }
    });
    assert.equal(saveOff.ok, true);
    const offRes = await mgr.startOAuthLogin({ timeoutMs: 2000 });
    assert.equal(offRes.ok, false);
    assert.equal(offRes.blockedByPolicy, true);
    assert.equal(offRes.reason, 'direct_query_disabled');
  } finally {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    try { fs.rmSync(agDir, { recursive: true, force: true }); } catch { }
    try { fs.rmSync(meterStateDir, { recursive: true, force: true }); } catch { }
  }
});
