'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  normalizeSandboxPath,
  buildConsistentSandboxEnv,
  assertSandboxEnvNoSplitBrain
} = require('../scripts/isolated-env-guard');

const MOCK_WIN_REAL_HOME = 'C:\\Users\\mock-host-user';
const MOCK_WIN_SANDBOX = 'D:\\mock-sandbox\\runner-acct-a';

const MOCK_POSIX_REAL_HOME = '/home/mock-host-user';
const MOCK_POSIX_SANDBOX = '/var/tmp/mock-sandbox/runner-acct-b';

test('buildConsistentSandboxEnv 同步对齐 Windows 沙盒全部核心路径变量并保留系统 Path', () => {
  const baseEnv = {
    Path: 'C:\\Windows\\System32;C:\\Program Files\\nodejs',
    USERPROFILE: MOCK_WIN_REAL_HOME,
    HOME: MOCK_WIN_REAL_HOME,
    LOCALAPPDATA: `${MOCK_WIN_REAL_HOME}\\AppData\\Local`,
    APPDATA: `${MOCK_WIN_REAL_HOME}\\AppData\\Roaming`,
    TEMP: `${MOCK_WIN_REAL_HOME}\\AppData\\Local\\Temp`,
    TMP: `${MOCK_WIN_REAL_HOME}\\AppData\\Local\\Temp`,
    CUSTOM_KEEP: 'ok'
  };

  const sandboxEnv = buildConsistentSandboxEnv(MOCK_WIN_SANDBOX, baseEnv, {
    realUserProfile: MOCK_WIN_REAL_HOME,
    platform: 'win32',
    prependPath: ['D:\\mock-tools\\bin']
  });

  assert.equal(sandboxEnv.USERPROFILE, MOCK_WIN_SANDBOX);
  assert.equal(sandboxEnv.HOME, MOCK_WIN_SANDBOX);
  assert.equal(sandboxEnv.LOCALAPPDATA, `${MOCK_WIN_SANDBOX}\\AppData\\Local`);
  assert.equal(sandboxEnv.APPDATA, `${MOCK_WIN_SANDBOX}\\AppData\\Roaming`);
  assert.equal(sandboxEnv.TEMP, `${MOCK_WIN_SANDBOX}\\AppData\\Local\\Temp`);
  assert.equal(sandboxEnv.TMP, `${MOCK_WIN_SANDBOX}\\AppData\\Local\\Temp`);
  assert.equal(sandboxEnv.TMPDIR, `${MOCK_WIN_SANDBOX}\\AppData\\Local\\Temp`);
  assert.equal(sandboxEnv.XDG_CONFIG_HOME, `${MOCK_WIN_SANDBOX}\\.config`);
  assert.equal(sandboxEnv.XDG_CACHE_HOME, `${MOCK_WIN_SANDBOX}\\AppData\\Local\\cache`);
  assert.equal(sandboxEnv.XDG_DATA_HOME, `${MOCK_WIN_SANDBOX}\\AppData\\Local\\share`);
  assert.equal(sandboxEnv.CUSTOM_KEEP, 'ok');

  // 确认 Windows Path/PATH 合并后仅保留规范 PATH 且包含原有系统目录
  assert.equal('Path' in sandboxEnv, false);
  assert.equal(sandboxEnv.PATH, 'D:\\mock-tools\\bin;C:\\Windows\\System32;C:\\Program Files\\nodejs');

  const summary = assertSandboxEnvNoSplitBrain(sandboxEnv, MOCK_WIN_REAL_HOME, { platform: 'win32' });
  assert.equal(summary.ok, true);
  assert.equal(summary.sandboxRoot, MOCK_WIN_SANDBOX);
});

test('assertSandboxEnvNoSplitBrain 拦截 LOCALAPPDATA / APPDATA / TEMP / TMP 指向真实宿主目录的半隔离错位', () => {
  const validEnv = buildConsistentSandboxEnv(MOCK_WIN_SANDBOX, {}, {
    realUserProfile: MOCK_WIN_REAL_HOME,
    platform: 'win32'
  });

  const splitBrainCases = [
    {
      name: 'LOCALAPPDATA 指向真实宿主反斜杠路径',
      patch: { LOCALAPPDATA: `${MOCK_WIN_REAL_HOME}\\AppData\\Local` },
      expectedKey: 'LOCALAPPDATA'
    },
    {
      name: 'LOCALAPPDATA 指向真实宿主正斜杠且大小写混合路径',
      patch: { LOCALAPPDATA: 'c:/USERS/Mock-Host-User/AppData/Local' },
      expectedKey: 'LOCALAPPDATA'
    },
    {
      name: 'APPDATA 指向真实宿主 Roaming 目录',
      patch: { APPDATA: `${MOCK_WIN_REAL_HOME}\\AppData\\Roaming` },
      expectedKey: 'APPDATA'
    },
    {
      name: 'TEMP 指向真实宿主 Temp 目录',
      patch: { TEMP: `${MOCK_WIN_REAL_HOME}\\AppData\\Local\\Temp` },
      expectedKey: 'TEMP'
    },
    {
      name: 'TMP 指向真实宿主 Temp 目录',
      patch: { TMP: `${MOCK_WIN_REAL_HOME}\\AppData\\Local\\Temp` },
      expectedKey: 'TMP'
    },
    {
      name: 'XDG_CONFIG_HOME 泄漏回真实宿主目录',
      patch: { XDG_CONFIG_HOME: `${MOCK_WIN_REAL_HOME}\\.config` },
      expectedKey: 'XDG_CONFIG_HOME'
    },
    {
      name: 'XDG_CACHE_HOME 泄漏回真实宿主目录',
      patch: { XDG_CACHE_HOME: `${MOCK_WIN_REAL_HOME}\\AppData\\Local\\cache` },
      expectedKey: 'XDG_CACHE_HOME'
    }
  ];

  for (const tc of splitBrainCases) {
    const brokenEnv = { ...validEnv, ...tc.patch };
    assert.throws(
      () => assertSandboxEnvNoSplitBrain(brokenEnv, MOCK_WIN_REAL_HOME, { platform: 'win32' }),
      err => {
        assert.equal(err.code, 'ERR_SANDBOX_ENV_SPLIT_BRAIN', `用例失败: ${tc.name}`);
        assert.match(err.message, new RegExp(tc.expectedKey));
        return true;
      },
      `预期拦截用例未抛错: ${tc.name}`
    );
  }
});

test('assertSandboxEnvNoSplitBrain 拦截缺失变量、USERPROFILE/HOME 不一致、逃逸目录与大小写重复键', () => {
  const validEnv = buildConsistentSandboxEnv(MOCK_WIN_SANDBOX, {}, {
    realUserProfile: MOCK_WIN_REAL_HOME,
    platform: 'win32'
  });

  // 1. 缺失 LOCALAPPDATA
  const missingLocal = { ...validEnv };
  delete missingLocal.LOCALAPPDATA;
  assert.throws(
    () => assertSandboxEnvNoSplitBrain(missingLocal, MOCK_WIN_REAL_HOME, { platform: 'win32' }),
    { code: 'ERR_SANDBOX_ENV_SPLIT_BRAIN' }
  );

  // 2. USERPROFILE 与 HOME 不一致
  assert.throws(
    () => assertSandboxEnvNoSplitBrain(
      { ...validEnv, HOME: 'D:\\mock-sandbox\\other-home' },
      MOCK_WIN_REAL_HOME,
      { platform: 'win32' }
    ),
    { code: 'ERR_SANDBOX_ENV_SPLIT_BRAIN' }
  );

  // 3. 沙盒根目录直接等于真实宿主目录
  assert.throws(
    () => buildConsistentSandboxEnv(MOCK_WIN_REAL_HOME, {}, {
      realUserProfile: MOCK_WIN_REAL_HOME,
      platform: 'win32'
    }),
    { code: 'ERR_SANDBOX_ENV_REAL_HOST' }
  );

  // 4. LOCALAPPDATA 逃逸到未受控目录
  assert.throws(
    () => assertSandboxEnvNoSplitBrain(
      { ...validEnv, LOCALAPPDATA: 'E:\\unmanaged-dir\\AppData\\Local' },
      MOCK_WIN_REAL_HOME,
      { platform: 'win32' }
    ),
    { code: 'ERR_SANDBOX_ENV_OUT_OF_SANDBOX' }
  );

  // 5. 大小写重复键（同时含 LOCALAPPDATA 与 LocalAppData）
  assert.throws(
    () => assertSandboxEnvNoSplitBrain(
      { ...validEnv, LocalAppData: `${MOCK_WIN_REAL_HOME}\\AppData\\Local` },
      MOCK_WIN_REAL_HOME,
      { platform: 'win32' }
    ),
    { code: 'ERR_SANDBOX_ENV_DUPLICATE_KEY' }
  );
});

test('buildConsistentSandboxEnv 支持受控临时目录白名单、局部受控命令变量透传及 POSIX 路径', () => {
  const controlledTemp = 'D:\\mock-temp-disk\\work\\tmp-1';
  const winEnvWithTempWhitelist = buildConsistentSandboxEnv(MOCK_WIN_SANDBOX, {}, {
    realUserProfile: MOCK_WIN_REAL_HOME,
    platform: 'win32',
    allowedTempRoots: ['D:\\mock-temp-disk'],
    extraEnv: {
      TEMP: controlledTemp,
      TMP: controlledTemp,
      GIT_SSH_COMMAND: 'ssh -i /mock/key -o IdentitiesOnly=yes'
    }
  });
  assert.equal(winEnvWithTempWhitelist.TEMP, controlledTemp);
  assert.equal(winEnvWithTempWhitelist.GIT_SSH_COMMAND, 'ssh -i /mock/key -o IdentitiesOnly=yes');

  // 即使配置了临时目录白名单，LOCALAPPDATA 仍不允许脱离沙盒根目录
  assert.throws(
    () => buildConsistentSandboxEnv(MOCK_WIN_SANDBOX, {}, {
      realUserProfile: MOCK_WIN_REAL_HOME,
      platform: 'win32',
      allowedTempRoots: ['D:\\mock-temp-disk'],
      extraEnv: { LOCALAPPDATA: controlledTemp }
    }),
    { code: 'ERR_SANDBOX_ENV_OUT_OF_SANDBOX' }
  );

  // POSIX 路径正反向契约
  const posixEnv = buildConsistentSandboxEnv(
    MOCK_POSIX_SANDBOX,
    { PATH: '/usr/bin:/bin', HOME: MOCK_POSIX_REAL_HOME, USERPROFILE: MOCK_POSIX_REAL_HOME },
    { realUserProfile: MOCK_POSIX_REAL_HOME, platform: 'posix' }
  );
  assert.equal(posixEnv.USERPROFILE, MOCK_POSIX_SANDBOX);
  assert.equal(posixEnv.HOME, MOCK_POSIX_SANDBOX);
  assert.equal(posixEnv.LOCALAPPDATA, `${MOCK_POSIX_SANDBOX}/AppData/Local`);
  assert.equal(posixEnv.APPDATA, `${MOCK_POSIX_SANDBOX}/AppData/Roaming`);
  assert.equal(posixEnv.XDG_CONFIG_HOME, `${MOCK_POSIX_SANDBOX}/.config`);
  assert.equal(posixEnv.XDG_CACHE_HOME, `${MOCK_POSIX_SANDBOX}/AppData/Local/cache`);
  assert.equal(normalizeSandboxPath(`${MOCK_POSIX_SANDBOX}/`, { platform: 'posix' }), MOCK_POSIX_SANDBOX);

  assert.throws(
    () => assertSandboxEnvNoSplitBrain(
      { ...posixEnv, LOCALAPPDATA: `${MOCK_POSIX_REAL_HOME}/AppData/Local` },
      MOCK_POSIX_REAL_HOME,
      { platform: 'posix' }
    ),
    { code: 'ERR_SANDBOX_ENV_SPLIT_BRAIN' }
  );
});

test('scripts/isolated-env-guard.js 不包含任何硬编码宿主机个人路径', () => {
  const guardSource = fs.readFileSync(
    path.resolve(__dirname, '..', 'scripts', 'isolated-env-guard.js'),
    'utf8'
  );
  assert.equal(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/i.test(guardSource), false);
  assert.equal(/\/Users\/[A-Za-z0-9._-]+/.test(guardSource), false);
});
