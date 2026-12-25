'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const accountsMod = require('../lib/meter-accounts');
const collectorMod = require('../lib/meter-collector');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMockCredStore() {
  const mem = new Map();
  return {
    get: (k) => mem.get(k) || null,
    set: (k, v) => { mem.set(k, v); return true; },
    delete: (k) => mem.delete(k)
  };
}

function createMockClassList() {
  const set = new Set();
  return {
    add: (...names) => { for (const n of names) if (n) set.add(n); },
    remove: (...names) => { for (const n of names) set.delete(n); },
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) { set.delete(name); return false; }
        set.add(name);
        return true;
      }
      if (force) { set.add(name); return true; }
      set.delete(name);
      return false;
    },
    contains: (name) => set.has(name),
    toArray: () => Array.from(set)
  };
}

function loadHostSettingsContext({ windowObj = {}, documentObj = undefined, onSetTimeout = null } = {}) {
  const hostSettingsSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'),
    'utf8'
  );
  const trackedSetTimeout = (fn, delay, ...args) => {
    if (typeof onSetTimeout === 'function') onSetTimeout(delay);
    return setTimeout(fn, delay, ...args);
  };
  const ctx = {
    console,
    setTimeout: trackedSetTimeout,
    clearTimeout,
    Date,
    Math,
    RegExp,
    Object,
    Array,
    Map,
    Set,
    WeakSet,
    WeakMap,
    Symbol,
    Promise,
    Number,
    String,
    Boolean,
    window: windowObj,
    document: documentObj
  };
  vm.createContext(ctx);
  vm.runInContext(hostSettingsSrc, ctx, { filename: 'host-settings.js' });
  return ctx;
}

test('W39-A4-1: account note sanitization, control char strip, 48-codepoint truncation, tag whitelist, and XSS plain-text storage', () => {
  assert.deepEqual(
    Array.from(accountsMod.ALLOWED_ACCOUNT_NOTE_TAGS).sort(),
    ['', 'backup', 'primary', 'temp', 'work']
  );

  assert.equal(accountsMod.sanitizeAccountNoteText(null), '');
  assert.equal(accountsMod.sanitizeAccountNoteText(undefined), '');
  assert.equal(accountsMod.sanitizeAccountNoteText('   \r\n\t  '), '');

  const cleanedCtrl = accountsMod.sanitizeAccountNoteText('  主号\x00\x07\x1B\x7F\r\n\t  用于   主力开发  ');
  assert.equal(cleanedCtrl, '主号 用于 主力开发');

  const xssRaw = '<img src=x onerror=alert(1)>\n<script>x</script>';
  const xssClean = accountsMod.sanitizeAccountNoteText(xssRaw);
  assert.equal(xssClean, '<img src=x onerror=alert(1)> <script>x</script>');
  assert.equal(Array.from(xssClean).length <= 48, true);

  const overLimitAscii = 'a'.repeat(80);
  assert.equal(accountsMod.sanitizeAccountNoteText(overLimitAscii).length, 48);

  const emojiNote = '🚀'.repeat(55);
  const truncatedEmoji = accountsMod.sanitizeAccountNoteText(emojiNote);
  assert.equal(Array.from(truncatedEmoji).length, 48);
  assert.equal(truncatedEmoji, '🚀'.repeat(48));
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(truncatedEmoji), false);

  assert.equal(accountsMod.sanitizeAccountNoteTag(' PRIMARY '), 'primary');
  assert.equal(accountsMod.sanitizeAccountNoteTag('Backup'), 'backup');
  assert.equal(accountsMod.sanitizeAccountNoteTag('TEMP'), 'temp');
  assert.equal(accountsMod.sanitizeAccountNoteTag('work'), 'work');
  assert.equal(accountsMod.sanitizeAccountNoteTag(''), '');
  assert.equal(accountsMod.sanitizeAccountNoteTag('admin'), '');
  assert.equal(accountsMod.sanitizeAccountNoteTag('<script>'), '');
  assert.equal(accountsMod.sanitizeAccountNoteTag(null), '');
});

test('W39-A4-1: updateAccountNote & dispatchAccountsAction persist notes and survive quota refresh + re-import merges', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w39-note-'));
  const stateDir = path.join(tmpRoot, 'state');
  const agDir = path.join(tmpRoot, 'ag');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });

  const nowMs = Date.now();
  const futureExpIso = new Date(nowMs + 3600 * 1000).toISOString();
  const email = 'note-owner@example.com';

  fs.writeFileSync(path.join(stateDir, 'plugin_settings.json'), JSON.stringify({
    directBackupAccountQuotaQueryEnabled: true
  }, null, 2), 'utf8');

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes(':loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanionProject: 'proj-note-1',
          paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }
        })
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          models: {
            'gemini-4-neon-high': { displayName: 'Gemini Neon', model: 'gemini-4-neon-high', quotaInfo: { remainingFraction: 0.72 } }
          }
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            {
              groupId: 'gemini-main',
              displayName: 'Gemini',
              buckets: [
                { bucketId: '5h', window: '5h', remainingFraction: 0.72, resetTime: new Date(nowMs + 7200 * 1000).toISOString() }
              ]
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  try {
    const mgr = accountsMod.createAccountsManager({
      agDir,
      stateDir,
      credentialStore: makeMockCredStore(),
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret',
      fetch: mockFetch
    });

    const notFound = mgr.updateAccountNote('missing@example.com', { note: 'hello', noteTag: 'primary' });
    assert.equal(notFound.ok, false);
    assert.equal(notFound.error, 'Account not found');

    const added = mgr.addAccountWithCredential({
      email,
      name: 'Note Owner',
      accessToken: 'acc-tok-1',
      refreshToken: 'ref-tok-1',
      expiresAt: futureExpIso,
      source: 'oauth'
    });
    assert.equal(added.ok, true);
    assert.equal(added.account.note, '');
    assert.equal(added.account.noteTag, '');
    assert.equal(added.account.noteUpdatedAtMs, null);

    const updated = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'update_note',
      email,
      note: '  主力号\x00\n<script>alert(1)</script>  ',
      noteTag: 'PRIMARY'
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.email, email);
    assert.equal(updated.note, '主力号 <script>alert(1)</script>');
    assert.equal(updated.noteTag, 'primary');
    assert.equal(updated.account.note, '主力号 <script>alert(1)</script>');
    assert.equal(updated.account.noteTag, 'primary');
    assert.equal(typeof updated.account.noteUpdatedAtMs, 'number');
    assert.ok(updated.overview && Array.isArray(updated.overview.accounts));
    const ovAcc1 = updated.overview.accounts.find((a) => a.email === email);
    assert.equal(ovAcc1.note, '主力号 <script>alert(1)</script>');
    assert.equal(ovAcc1.noteTag, 'primary');
    const savedUpdatedAt = ovAcc1.noteUpdatedAtMs;

    const aliasRes = await accountsMod.dispatchAccountsAction(mgr, {
      action: 'save_note',
      email,
      note: '工作日专用 🚀',
      noteTag: 'work'
    });
    assert.equal(aliasRes.ok, true);
    assert.equal(aliasRes.note, '工作日专用 🚀');
    assert.equal(aliasRes.noteTag, 'work');
    const updatedAtAfterAlias = aliasRes.account.noteUpdatedAtMs;
    assert.ok(updatedAtAfterAlias >= savedUpdatedAt);

    const refreshRes = await mgr.refreshAccountQuota(email, {
      force: true,
      manual: true,
      directBackupAccountQuotaQueryEnabled: true
    });
    assert.equal(refreshRes.ok, true);

    const reimported = mgr.addAccountWithCredential({
      email,
      name: 'Note Owner Updated',
      accessToken: 'acc-tok-2',
      refreshToken: 'ref-tok-2',
      expiresAt: futureExpIso,
      source: 'oauth'
    });
    assert.equal(reimported.ok, true);
    assert.equal(reimported.account.note, '工作日专用 🚀');
    assert.equal(reimported.account.noteTag, 'work');
    assert.equal(reimported.account.noteUpdatedAtMs, updatedAtAfterAlias);

    const backupRes = mgr.importFromCockpitBackupJson({
      schema: 'cockpit-tools.data-transfer',
      accounts: {
        platforms: {
          antigravity: {
            exported_data: [
              {
                email,
                name: 'Cockpit Name',
                refresh_token: 'ref-tok-3',
                access_token: 'acc-tok-3'
              }
            ]
          }
        }
      }
    });
    assert.equal(backupRes.ok, true);

    const coldMgr = accountsMod.createAccountsManager({
      agDir,
      stateDir,
      credentialStore: makeMockCredStore()
    });
    const coldOv = coldMgr.getOverviewState({ bypassCache: true });
    const coldAcc = coldOv.accounts.find((a) => a.email === email);
    assert.ok(coldAcc);
    assert.equal(coldAcc.note, '工作日专用 🚀');
    assert.equal(coldAcc.noteTag, 'work');
    assert.equal(coldAcc.noteUpdatedAtMs, updatedAtAfterAlias);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('W39-A4-1: meter-collector persists accountsSortMode whitelist and socialMediaResetCollapsed boolean', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w39-settings-'));
  try {
    const initial = collectorMod.getPluginSettings({ targetDir: tmpRoot });
    assert.equal(initial.accountsSortMode, 'default');
    assert.equal(initial.uiPreferences.accountsSortMode, 'default');
    assert.equal(initial.socialMediaResetCollapsed, false);
    assert.equal(initial.uiPreferences.socialMediaResetCollapsed, false);

    for (const mode of ['fastest_reset', 'high_quota', 'low_quota', 'default']) {
      const saved = collectorMod.savePluginSettings({
        accountsSortMode: mode,
        socialMediaResetCollapsed: mode !== 'default'
      }, { targetDir: tmpRoot });
      assert.equal(saved.ok, true);
      const reloaded = collectorMod.getPluginSettings({ targetDir: tmpRoot });
      assert.equal(reloaded.accountsSortMode, mode);
      assert.equal(reloaded.uiPreferences.accountsSortMode, mode);
      assert.equal(reloaded.socialMediaResetCollapsed, mode !== 'default');
      assert.equal(reloaded.uiPreferences.socialMediaResetCollapsed, mode !== 'default');
    }

    const asyncSaved = await collectorMod.savePluginSettingsAsync({
      uiPreferences: {
        accountsSortMode: 'HIGH_QUOTA',
        socialMediaResetCollapsed: true
      }
    }, { targetDir: tmpRoot });
    assert.equal(asyncSaved.ok, true);
    const afterAsync = collectorMod.getPluginSettings({ targetDir: tmpRoot });
    assert.equal(afterAsync.accountsSortMode, 'high_quota');
    assert.equal(afterAsync.socialMediaResetCollapsed, true);

    const invalidSaved = collectorMod.savePluginSettings({
      accountsSortMode: 'invalid_mode_drop_me',
      uiPreferences: {
        accountsSortMode: 'another_invalid',
        socialMediaResetCollapsed: false
      }
    }, { targetDir: tmpRoot });
    assert.equal(invalidSaved.ok, true);
    const afterInvalid = collectorMod.getPluginSettings({ targetDir: tmpRoot });
    assert.equal(afterInvalid.accountsSortMode, 'high_quota');
    assert.equal(afterInvalid.socialMediaResetCollapsed, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('W39-A4-1: native plugin mode (no window.contextMeterAPI) refreshAllAccounts reaches 4 & 5 concurrency with stagger and button animation lifecycle', async () => {
  const scheduledDelaysZero = [];
  const ctxZero = loadHostSettingsContext({
    windowObj: {},
    onSetTimeout: (delay) => scheduledDelaysZero.push(delay)
  });

  const eightAccounts = Array.from({ length: 8 }, (_, i) => ({
    email: `native${i}@example.com`,
    isActive: i === 0,
    hasRefreshToken: true,
    suspended: false
  }));

  const gates4 = new Map(eightAccounts.map((a) => [a.email, createDeferred()]));
  let inFlight4 = 0;
  let maxInFlight4 = 0;
  const started4 = [];

  const ctrl4 = ctxZero.createHostSettingsController({
    getAccountsPageSnapshot: () => ({ lang: 'en', accounts: eightAccounts }),
    refreshAllConcurrency: 4,
    refreshAllThrottleMs: 0,
    refreshSingleAccountForAll: async (acc) => {
      started4.push(acc.email);
      inFlight4 += 1;
      if (inFlight4 > maxInFlight4) maxInFlight4 = inFlight4;
      await gates4.get(acc.email).promise;
      inFlight4 -= 1;
      return { ok: true };
    }
  });

  const p4 = ctrl4.refreshAllAccounts();
  for (let tick = 0; tick < 100 && started4.length < 4; tick++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(started4.length, 4);
  assert.equal(inFlight4, 4);
  assert.equal(maxInFlight4, 4);
  assert.deepEqual(scheduledDelaysZero.slice(0, 3), [5, 10, 15]);
  for (const a of eightAccounts) gates4.get(a.email).resolve();
  const r4 = await p4;
  assert.equal(r4.ok, true);
  assert.equal(r4.okCount, 8);
  assert.equal(maxInFlight4, 4);

  const scheduledDelays5 = [];
  const ctx5 = loadHostSettingsContext({
    windowObj: {},
    onSetTimeout: (delay) => scheduledDelays5.push(delay)
  });
  const gates5 = new Map(eightAccounts.map((a) => [a.email, createDeferred()]));
  let inFlight5 = 0;
  let maxInFlight5 = 0;
  const started5 = [];
  const ctrl5 = ctx5.createHostSettingsController({
    getAccountsPageSnapshot: () => ({ lang: 'en', accounts: eightAccounts }),
    refreshAllConcurrency: 5,
    refreshAllThrottleMs: 0,
    refreshSingleAccountForAll: async (acc) => {
      started5.push(acc.email);
      inFlight5 += 1;
      if (inFlight5 > maxInFlight5) maxInFlight5 = inFlight5;
      await gates5.get(acc.email).promise;
      inFlight5 -= 1;
      return { ok: true };
    }
  });
  const p5 = ctrl5.refreshAllAccounts();
  for (let tick = 0; tick < 100 && started5.length < 5; tick++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(started5.length, 5);
  assert.equal(maxInFlight5, 5);
  assert.deepEqual(scheduledDelays5.slice(0, 4), [5, 10, 15, 20]);
  for (const a of eightAccounts) gates5.get(a.email).resolve();
  const r5 = await p5;
  assert.equal(r5.ok, true);
  assert.equal(r5.okCount, 8);

  const rfBtn = {
    id: 'ag-ac-btn-refresh-all',
    title: '',
    attrs: {},
    classList: createMockClassList(),
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector: () => null
  };
  const fakeAcRoot = {
    getElementById: (id) => (id === 'ag-ac-btn-refresh-all' ? rfBtn : null),
    querySelector: (sel) => (sel === '#ag-ac-btn-refresh-all' ? rfBtn : null)
  };
  const animDelays = [];
  const ctxAnim = loadHostSettingsContext({
    windowObj: { matchMedia: () => ({ matches: false }) },
    documentObj: {
      createElement: () => ({ style: {}, classList: createMockClassList(), setAttribute() {}, appendChild() {}, querySelector: () => null })
    },
    onSetTimeout: (delay) => animDelays.push(delay)
  });

  const hostSettingsSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'),
    'utf8'
  );
  assert.match(hostSettingsSrc, /\.ag-ac-refresh-progress-btn\.is-spinning\s+svg/);
  assert.match(hostSettingsSrc, /\.ag-ac-refresh-progress-btn\.is-refresh-done/);
  assert.match(hostSettingsSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  const fastBtnRef = ctxAnim.createHostSettingsController({
    getAccountsPageSnapshot: () => ({ lang: 'en', accounts: [eightAccounts[0]] }),
    refreshAllThrottleMs: 0,
    refreshSingleAccountForAll: async () => ({ ok: true })
  });
  assert.equal(typeof fastBtnRef.refreshAllAccounts, 'function');

  const btnTestSrc = hostSettingsSrc.replace(
    'getRefreshAllStateForTest: () => ({',
    'setAccountsPageRootForTest: (root) => { accountsPageEl = root; accountsPageShadow = root; }, getRefreshAllStateForTest: () => ({'
  );
  const ctxBtn = {
    console,
    setTimeout: (fn, delay, ...args) => { animDelays.push(delay); return setTimeout(fn, delay, ...args); },
    clearTimeout,
    Date,
    Math,
    RegExp,
    Object,
    Array,
    Map,
    Set,
    WeakSet,
    WeakMap,
    Symbol,
    Promise,
    Number,
    String,
    Boolean,
    window: { matchMedia: () => ({ matches: false }) },
    document: {}
  };
  vm.createContext(ctxBtn);
  vm.runInContext(btnTestSrc, ctxBtn, { filename: 'host-settings-anim-test.js' });

  const ctrlAnim = ctxBtn.createHostSettingsController({
    getAccountsPageSnapshot: () => ({ lang: 'en', accounts: [eightAccounts[0]] }),
    refreshAllThrottleMs: 0,
    refreshSingleAccountForAll: async () => ({ ok: true })
  });
  ctrlAnim.setAccountsPageRootForTest(fakeAcRoot);

  const animRes = await ctrlAnim.refreshAllAccounts();
  assert.equal(animRes.ok, true);
  assert.equal(rfBtn.classList.contains('is-spinning'), true);
  assert.equal(rfBtn.classList.contains('is-refresh-done'), false);
  assert.ok(animDelays.some((d) => d >= 450 && d <= 500));

  await new Promise((r) => setTimeout(r, 560));
  assert.equal(rfBtn.classList.contains('is-spinning'), false);
  assert.equal(rfBtn.classList.contains('is-refresh-done'), true);
  assert.ok(animDelays.includes(400));

  await new Promise((r) => setTimeout(r, 460));
  assert.equal(rfBtn.classList.contains('is-spinning'), false);
  assert.equal(rfBtn.classList.contains('is-refresh-done'), false);
  ctrlAnim.dispose();
});

test('W39-A4-1: src/renderer/main.js wires refreshSingleAccountForAll, 4-way concurrency, snapshot fields, and note/sort/collapse actions', () => {
  const mainSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'renderer', 'main.js'),
    'utf8'
  );

  assert.match(mainSrc, /refreshAllConcurrency:\s*4/);
  assert.match(mainSrc, /refreshSingleAccountForAll:\s*async\s*\(acc\)\s*=>/);
  assert.match(mainSrc, /performAccountAction\('refresh_quota',\s*\{\s*email:\s*acc\.email,\s*force:\s*true,\s*manual:\s*true,\s*allowConcurrent:\s*true\s*\}\)/);
  assert.match(mainSrc, /if\s*\(action === 'refresh_quota' && extraPayload\?\.allowConcurrent === true\)/);

  assert.match(mainSrc, /accountsSortMode:\s*state\.pluginSettings\?\.accountsSortMode\s*\|\|\s*'default'/);
  assert.match(mainSrc, /socialMediaResetCollapsed:\s*Boolean\(state\.pluginSettings\?\.socialMediaResetCollapsed\)/);

  assert.match(mainSrc, /actionName === 'saveAccountNote'/);
  assert.match(mainSrc, /performAccountAction\('update_note'/);
  assert.match(mainSrc, /accountsPage\.noteSavedToast/);
  assert.match(mainSrc, /accountsPage\.noteClearedToast/);

  assert.match(mainSrc, /actionName === 'setAccountsSortMode'/);
  assert.match(mainSrc, /actionName === 'setSocialMediaResetCollapsed'/);
});
