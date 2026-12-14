'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createDefaultSystemCredentialStore,
  createAccountsManager,
  normalizeUnifiedWriterId,
  generateUnifiedWriterId
} = require('../lib/meter-accounts');

const WRITER_ID_RE = /^[A-Za-z0-9_-]{43}$/;

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeWinSlottedCredStore({ homeDir, appDataDir }) {
  const winSlots = new Map();
  const baseStore = createDefaultSystemCredentialStore({
    platform: 'win32',
    homeDir,
    appDataDir,
    isolateEnvAppData: true,
    disableOsKeyring: false
  });
  baseStore.readWindowsSystemCredential = (account = 'antigravity') => {
    const val = winSlots.get(account);
    return val ? JSON.parse(JSON.stringify(val)) : null;
  };
  baseStore.writeWindowsSystemCredential = (payloadObj, account = 'antigravity') => {
    const parsed = typeof payloadObj === 'string' ? JSON.parse(payloadObj) : JSON.parse(JSON.stringify(payloadObj));
    winSlots.set(account, parsed);
    return { ok: true, account };
  };
  baseStore.deleteWindowsSystemCredential = (account = 'antigravity-unified') => {
    winSlots.delete(account);
    return { ok: true, account };
  };
  return { store: baseStore, winSlots };
}

test('Issue #275: 标准 unified 账号切换写入 unified: true 与 43 字符 base64url writer_id，并正确处理预设与非法 writerId', () => {
  const tmpDir = makeTempDir('ag-issue275-std-');
  const homeDir = path.join(tmpDir, 'home');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(path.join(homeDir, '.gemini'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });

  try {
    const { store: credStore, winSlots } = createFakeWinSlottedCredStore({ homeDir, appDataDir });

    // 1. 未传 writerId 时自动生成 43 字符 base64url writer_id
    const resAuto = credStore.applyCredential({
      email: 'unified-auto@example.com',
      name: 'Unified Auto',
      accessToken: 'acc_u_auto',
      refreshToken: 'ref_u_auto',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'unified',
      oauthClientKey: 'antigravity_enterprise'
    });
    assert.equal(resAuto.ok, true);
    assert.equal(resAuto.targetSlot, 'unified');
    const writtenAuto = winSlots.get('antigravity-unified');
    assert.ok(writtenAuto, '应写入 antigravity-unified 槽位');
    assert.equal(writtenAuto.unified, true);
    assert.equal(writtenAuto.auth_method, 'consumer');
    assert.equal(writtenAuto.id_token_email, 'unified-auto@example.com');
    assert.match(String(writtenAuto.writer_id || ''), WRITER_ID_RE);

    // 2. 传入合法 43 字符 base64url writerId 时原样保留
    const customWriterId = generateUnifiedWriterId();
    assert.match(customWriterId, WRITER_ID_RE);
    assert.equal(normalizeUnifiedWriterId(customWriterId), customWriterId);
    const resPreset = credStore.applyCredential({
      email: 'unified-preset@example.com',
      name: 'Unified Preset',
      accessToken: 'acc_u_preset',
      refreshToken: 'ref_u_preset',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'unified',
      writerId: customWriterId
    });
    assert.equal(resPreset.ok, true);
    const writtenPreset = winSlots.get('antigravity-unified');
    assert.equal(writtenPreset.unified, true);
    assert.equal(writtenPreset.writer_id, customWriterId);

    // 3. 传入非法 writerId 时自动生成合规 43 字符 base64url writer_id
    assert.equal(normalizeUnifiedWriterId('invalid short id!'), '');
    const resInvalid = credStore.applyCredential({
      email: 'unified-invalid@example.com',
      name: 'Unified Invalid',
      accessToken: 'acc_u_invalid',
      refreshToken: 'ref_u_invalid',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'unified',
      writerId: 'bad-writer-id'
    });
    assert.equal(resInvalid.ok, true);
    const writtenInvalid = winSlots.get('antigravity-unified');
    assert.equal(writtenInvalid.unified, true);
    assert.match(String(writtenInvalid.writer_id || ''), WRITER_ID_RE);
    assert.notEqual(writtenInvalid.writer_id, 'bad-writer-id');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #275: Windows 超长 id_token (>2500B) 触发裁剪回退分支时仍完整保留 unified: true、id_token_email 与 writer_id', () => {
  const tmpDir = makeTempDir('ag-issue275-win-trim-');
  const homeDir = path.join(tmpDir, 'home');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(path.join(homeDir, '.gemini'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });

  try {
    const { store: credStore, winSlots } = createFakeWinSlottedCredStore({ homeDir, appDataDir });
    const hugeIdToken = `eyJhbGciOiJSUzI1NiJ9.${'A'.repeat(2700)}.sig`;
    const presetWriterId = 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2H1g0F-_';

    const res = credStore.applyCredential({
      email: 'unified-long-jwt@example.com',
      name: 'Long JWT User',
      accessToken: 'acc_long_jwt',
      refreshToken: 'ref_long_jwt',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      idToken: hugeIdToken,
      oauthSlot: 'unified',
      oauthClientKey: 'antigravity_enterprise',
      writerId: presetWriterId
    });
    assert.equal(res.ok, true);
    const written = winSlots.get('antigravity-unified');
    assert.ok(written, '应写入 antigravity-unified 槽位');
    assert.equal(Object.prototype.hasOwnProperty.call(written, 'id_token'), false, '超过 2500 字节时应裁剪冗余 id_token');
    assert.equal(written.unified, true, '裁剪 id_token 回退分支必须保留 unified: true');
    assert.equal(written.id_token_email, 'unified-long-jwt@example.com', '裁剪回退分支必须保留 id_token_email');
    assert.equal(written.auth_method, 'consumer', '裁剪回退分支必须保留 auth_method');
    assert.equal(written.writer_id, presetWriterId, '裁剪回退分支必须保留合法 writer_id');
    assert.match(String(written.writer_id || ''), WRITER_ID_RE);
    assert.ok(Buffer.byteLength(JSON.stringify(written), 'utf8') <= 2500, '裁剪后 payload 必须满足 Windows CredMan 2500B 上限');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #275: 抓取已有 unified 系统凭据并经历 classic 往返切回时正确保留合规 unified / writer_id（含旧凭据补生成）', async () => {
  const tmpDir = makeTempDir('ag-issue275-roundtrip-');
  const homeDir = path.join(tmpDir, 'home');
  const appDataDir = path.join(tmpDir, 'appdata');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(path.join(homeDir, '.gemini'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const unifiedFlagPath = path.join(homeDir, '.gemini', 'antigravity-unified-session');
    fs.writeFileSync(unifiedFlagPath, '', 'utf8');
    const { store: credStore, winSlots } = createFakeWinSlottedCredStore({ homeDir, appDataDir });

    const nativeWriterId = 'qW3eR5tY7uI9oP1aS3dF5gH7jK9lZ1xC3vB5nM7-_12';
    winSlots.set('antigravity-unified', {
      token: {
        access_token: 'acc_native_u1',
        token_type: 'Bearer',
        refresh_token: 'ref_native_u1',
        expiry: new Date(Date.now() + 3600000).toISOString()
      },
      auth_method: 'consumer',
      unified: true,
      id_token_email: 'u1@example.com',
      writer_id: nativeWriterId
    });

    let activeEmail = 'u1@example.com';
    let hostPid = 52001;
    let fakeNowMs = 1797200000000;

    const mgr = createAccountsManager({
      stateDir,
      credentialStore: credStore,
      now: () => fakeNowMs,
      getHostProcessPid: () => hostPid,
      getHostUserStatus: async () => ({ email: activeEmail, name: activeEmail.split('@')[0] })
    });

    // 1. 导入带有原生 writer_id 的 unified 账号 u1
    const impU1 = await mgr.importFromCurrentClient();
    assert.equal(impU1.ok, true);
    assert.equal(impU1.account.oauthSlot, 'unified');

    // 2. 导入一个 classic 账号 c1 并切至 c1
    const impC1 = mgr.importFromCockpitBackupJson({
      schema: 'cockpit-tools.data-transfer',
      accounts: {
        platforms: {
          antigravity: {
            exported_data: [{
              email: 'c1@example.com',
              name: 'Classic One',
              access_token: 'acc_c1',
              refresh_token: 'ref_c1',
              expiry: new Date(Date.now() + 3600000).toISOString(),
              oauth_client_key: 'antigravity_default'
            }]
          }
        }
      }
    });
    assert.equal(impC1.ok, true);

    const swToC1 = await mgr.switchActiveAccount('c1@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid,
      nowMs: fakeNowMs
    });
    assert.equal(swToC1.ok, true);
    assert.equal(winSlots.has('antigravity-unified'), false);
    const writtenC1 = winSlots.get('antigravity');
    assert.equal(writtenC1?.id_token_email, 'c1@example.com');
    assert.equal(Object.prototype.hasOwnProperty.call(writtenC1, 'unified'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(writtenC1, 'writer_id'), false);

    // 模拟重启进入 c1
    hostPid = 52002;
    activeEmail = 'c1@example.com';
    fakeNowMs += 5000;
    await mgr.detectCurrentActiveAccount();

    // 3. 切回 u1，验证保留原生 writer_id 且写入 unified: true
    const swBackU1 = await mgr.switchActiveAccount('u1@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid,
      nowMs: fakeNowMs
    });
    assert.equal(swBackU1.ok, true);
    const writtenU1 = winSlots.get('antigravity-unified');
    assert.equal(writtenU1?.id_token_email, 'u1@example.com');
    assert.equal(writtenU1?.unified, true);
    assert.equal(writtenU1?.writer_id, nativeWriterId);
    assert.match(String(writtenU1?.writer_id || ''), WRITER_ID_RE);

    // 4. 再测试一个缺失 writer_id 的旧 unified 系统凭据导入与切回：自动补齐合法 43 字符 base64url writer_id
    hostPid = 52003;
    activeEmail = 'u2-legacy@example.com';
    fakeNowMs += 5000;
    winSlots.set('antigravity-unified', {
      token: {
        access_token: 'acc_legacy_u2',
        token_type: 'Bearer',
        refresh_token: 'ref_legacy_u2',
        expiry: new Date(Date.now() + 3600000).toISOString()
      },
      auth_method: 'consumer',
      id_token_email: 'u2-legacy@example.com'
    });
    const impU2 = await mgr.importFromCurrentClient();
    assert.equal(impU2.ok, true);
    assert.equal(impU2.account.oauthSlot, 'unified');

    await mgr.switchActiveAccount('c1@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid,
      nowMs: fakeNowMs
    });
    hostPid = 52004;
    activeEmail = 'c1@example.com';
    fakeNowMs += 5000;
    await mgr.detectCurrentActiveAccount();

    const swBackU2 = await mgr.switchActiveAccount('u2-legacy@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid,
      nowMs: fakeNowMs
    });
    assert.equal(swBackU2.ok, true);
    const writtenU2 = winSlots.get('antigravity-unified');
    assert.equal(writtenU2?.unified, true);
    assert.equal(writtenU2?.id_token_email, 'u2-legacy@example.com');
    assert.match(String(writtenU2?.writer_id || ''), WRITER_ID_RE);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #275: classic 槽位账号切换（含超长 id_token 回退）绝不附加 unified 或 writer_id', () => {
  const tmpDir = makeTempDir('ag-issue275-classic-');
  const homeDir = path.join(tmpDir, 'home');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(path.join(homeDir, '.gemini'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });

  try {
    const { store: credStore, winSlots } = createFakeWinSlottedCredStore({ homeDir, appDataDir });

    const resNormal = credStore.applyCredential({
      email: 'classic-normal@example.com',
      name: 'Classic Normal',
      accessToken: 'acc_c_normal',
      refreshToken: 'ref_c_normal',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'classic',
      oauthClientKey: 'antigravity_default',
      writerId: generateUnifiedWriterId()
    });
    assert.equal(resNormal.ok, true);
    assert.equal(resNormal.targetSlot, 'classic');
    const writtenNormal = winSlots.get('antigravity');
    assert.ok(writtenNormal);
    assert.equal(writtenNormal.id_token_email, 'classic-normal@example.com');
    assert.equal(writtenNormal.auth_method, 'consumer');
    assert.equal(Object.prototype.hasOwnProperty.call(writtenNormal, 'unified'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(writtenNormal, 'writer_id'), false);

    // Windows 超长 id_token 裁剪回退分支同样不附加 unified / writer_id
    const resTrimmed = credStore.applyCredential({
      email: 'classic-trimmed@example.com',
      name: 'Classic Trimmed',
      accessToken: 'acc_c_trim',
      refreshToken: 'ref_c_trim',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      idToken: `eyJhbGciOiJSUzI1NiJ9.${'B'.repeat(2700)}.sig`,
      oauthSlot: 'classic',
      oauthClientKey: 'antigravity_default',
      writerId: generateUnifiedWriterId()
    });
    assert.equal(resTrimmed.ok, true);
    const writtenTrimmed = winSlots.get('antigravity');
    assert.ok(writtenTrimmed);
    assert.equal(writtenTrimmed.id_token_email, 'classic-trimmed@example.com');
    assert.equal(Object.prototype.hasOwnProperty.call(writtenTrimmed, 'id_token'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(writtenTrimmed, 'unified'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(writtenTrimmed, 'writer_id'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
