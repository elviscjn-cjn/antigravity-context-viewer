'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');

const configSync = require('../lib/meter-config-sync');
const webhook = require('../lib/meter-webhook');
const storageMod = require('../lib/meter-storage');

function makeTmpDir(prefix = 'ag-r21-pro3-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listenServer(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const onErr = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onErr);
      resolve(server.address());
    };
    server.once('error', onErr);
    server.once('listening', onListening);
    server.listen(0, host);
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function createSelfSignedHostCert(hostname) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const derLen = (len) => {
    if (len < 0x80) return Buffer.from([len]);
    const bytes = [];
    let n = len;
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n >>= 8;
    }
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...items) => tlv(0x30, Buffer.concat(items));
  const set = (...items) => tlv(0x31, Buffer.concat(items));
  const intBuf = (val) => {
    let b = Buffer.isBuffer(val) ? val : Buffer.from([val]);
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
    return tlv(0x02, b);
  };
  const bitStr = (buf) => tlv(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
  const oid = (nums) => {
    const out = [nums[0] * 40 + nums[1]];
    for (let i = 2; i < nums.length; i += 1) {
      let v = nums[i];
      const enc = [v & 0x7f];
      v >>= 7;
      while (v > 0) {
        enc.unshift((v & 0x7f) | 0x80);
        v >>= 7;
      }
      out.push(...enc);
    }
    return tlv(0x06, Buffer.from(out));
  };
  const utc = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    const str = String(d.getUTCFullYear()).slice(-2)
      + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
      + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
    return tlv(0x17, Buffer.from(str, 'ascii'));
  };

  const sha256WithRsaAlg = seq(oid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid([2, 5, 4, 3]), tlv(0x0c, Buffer.from(hostname, 'utf8')))));
  const now = new Date(Date.now() - 60000);
  const later = new Date(Date.now() + 7 * 86400 * 1000);
  const sanVal = seq(tlv(0x82, Buffer.from(hostname, 'ascii')));
  const sanExt = seq(oid([2, 5, 29, 17]), tlv(0x04, sanVal));
  const exts = tlv(0xa3, seq(sanExt));
  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) || 0x01;

  const tbs = seq(
    tlv(0xa0, intBuf(2)),
    intBuf(serial),
    sha256WithRsaAlg,
    name,
    seq(utc(now), utc(later)),
    name,
    spkiDer,
    exts
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = seq(tbs, sha256WithRsaAlg, bitStr(sig));
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
  };
}

async function waitForZeroSockets(socketSet, maxWaitMs = 600) {
  const deadline = Date.now() + maxWaitMs;
  while (socketSet.size > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
}

async function startConnectForwardProxy(upstreamPort, mode = 'forward') {
  const connectTargets = [];
  const openClientSockets = new Set();
  const openUpstreamSockets = new Set();

  const server = net.createServer((clientSock) => {
    openClientSockets.add(clientSock);
    clientSock.on('close', () => openClientSockets.delete(clientSock));
    clientSock.on('error', () => { });

    let headerBuf = '';
    let upgraded = false;
    const onData = (chunk) => {
      if (upgraded) return;
      headerBuf += chunk.toString('latin1');
      const endIdx = headerBuf.indexOf('\r\n\r\n');
      if (endIdx === -1) return;
      upgraded = true;
      clientSock.removeListener('data', onData);
      const firstLine = headerBuf.slice(0, endIdx).split('\r\n')[0] || '';
      const target = firstLine.split(' ')[1] || '';
      connectTargets.push(target);

      const leftover = Buffer.from(headerBuf.slice(endIdx + 4), 'latin1');

      if (mode === 'hang_after_connect') {
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        return;
      }

      if (mode === 'reset_after_connect') {
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        setTimeout(() => {
          try { clientSock.destroy(); } catch { }
        }, 15);
        return;
      }

      const upstreamSock = net.connect({ host: '127.0.0.1', port: upstreamPort }, () => {
        openUpstreamSockets.add(upstreamSock);
        upstreamSock.on('close', () => openUpstreamSockets.delete(upstreamSock));
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (leftover.length > 0) upstreamSock.write(leftover);
        clientSock.pipe(upstreamSock);
        upstreamSock.pipe(clientSock);
      });
      upstreamSock.on('error', () => {
        try { clientSock.destroy(); } catch { }
      });
      upstreamSock.on('close', () => {
        try { clientSock.destroy(); } catch { }
      });
      clientSock.on('close', () => {
        try { upstreamSock.destroy(); } catch { }
      });
    };
    clientSock.on('data', onData);
  });

  const addr = await listenServer(server, '127.0.0.1');
  return {
    port: addr.port,
    proxyUrl: `http://127.0.0.1:${addr.port}`,
    connectTargets,
    openClientSockets,
    openUpstreamSockets,
    close: async () => {
      for (const s of openClientSockets) { try { s.destroy(); } catch { } }
      for (const s of openUpstreamSockets) { try { s.destroy(); } catch { } }
      await closeServer(server);
    }
  };
}

async function startSocks5ForwardProxy(upstreamPort) {
  const targetHosts = [];
  const openClientSockets = new Set();
  const openUpstreamSockets = new Set();

  const server = net.createServer((clientSock) => {
    openClientSockets.add(clientSock);
    clientSock.on('close', () => openClientSockets.delete(clientSock));
    clientSock.on('error', () => { });

    let stage = 'greeting';
    let buf = Buffer.alloc(0);

    const onData = (chunk) => {
      if (stage === 'piped') return;
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nmethods = buf[1];
        if (buf.length < 2 + nmethods) return;
        buf = buf.subarray(2 + nmethods);
        stage = 'request';
        clientSock.write(Buffer.from([0x05, 0x00]));
      }
      if (stage === 'request') {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let host = '';
        let need = 0;
        if (atyp === 0x01) {
          need = 4 + 4 + 2;
          if (buf.length < need) return;
          host = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
        } else if (atyp === 0x03) {
          if (buf.length < 5) return;
          const dlen = buf[4];
          need = 4 + 1 + dlen + 2;
          if (buf.length < need) return;
          host = buf.subarray(5, 5 + dlen).toString('utf8');
        } else if (atyp === 0x04) {
          need = 4 + 16 + 2;
          if (buf.length < need) return;
          host = 'ipv6';
        }
        const port = buf.readUInt16BE(need - 2);
        const leftover = buf.subarray(need);
        buf = Buffer.alloc(0);
        targetHosts.push(`${host}:${port}`);
        stage = 'piped';
        clientSock.removeListener('data', onData);

        const upstreamSock = net.connect({ host: '127.0.0.1', port: upstreamPort }, () => {
          openUpstreamSockets.add(upstreamSock);
          upstreamSock.on('close', () => openUpstreamSockets.delete(upstreamSock));
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (leftover.length > 0) upstreamSock.write(leftover);
          clientSock.pipe(upstreamSock);
          upstreamSock.pipe(clientSock);
        });
        upstreamSock.on('error', () => {
          try { clientSock.destroy(); } catch { }
        });
        upstreamSock.on('close', () => {
          try { clientSock.destroy(); } catch { }
        });
        clientSock.on('close', () => {
          try { upstreamSock.destroy(); } catch { }
        });
      }
    };
    clientSock.on('data', onData);
  });

  const addr = await listenServer(server, '127.0.0.1');
  return {
    port: addr.port,
    proxyUrl: `socks5://127.0.0.1:${addr.port}`,
    targetHosts,
    openClientSockets,
    openUpstreamSockets,
    close: async () => {
      for (const s of openClientSockets) { try { s.destroy(); } catch { } }
      for (const s of openUpstreamSockets) { try { s.destroy(); } catch { } }
      await closeServer(server);
    }
  };
}

test('R21-05 (1): WebDAV IP 黑名单拦截 AWS IPv6 元数据段与 IPv4-mapped IPv6，且代理隧道建立前强制执行 DNS SSRF 预检', async () => {
  const blockedIps = [
    'fd00:ec2::254',
    'fd00:0ec2:0000:0000:0000:0000:0000:0254',
    'fd00:ec2::1',
    '::ffff:169.254.169.254',
    '0:0:0:0:0:ffff:169.254.169.254',
    '0:0:0:0:0:ffff:a9fe:a9fe',
    '::ffff:127.0.0.1',
    '0:0:0:0:0:ffff:7f00:1',
    '::ffff:100.100.100.200',
    '0:0:0:0:0:ffff:6464:64c8',
    '::ffff:0.0.0.0',
    '::ffff:0:169.254.169.254',
    '::169.254.169.254',
    '64:ff9b::169.254.169.254',
    'fec0::1',
    'fe80::1%eth0'
  ];
  for (const ip of blockedIps) {
    assert.equal(configSync.isBlockedWebDavSsrfIp(ip, false), true, `必须拦截受限 IP: ${ip}`);
  }
  assert.equal(configSync.isBlockedWebDavSsrfIp('fd00:ec2::254', true), true);
  assert.equal(configSync.isBlockedWebDavSsrfIp('0:0:0:0:0:ffff:169.254.169.254', true), true);
  assert.equal(configSync.isBlockedWebDavSsrfIp('2606:4700:4700::1111', false), false);
  assert.equal(configSync.isBlockedWebDavSsrfIp('192.168.1.50', false), false);

  for (const badUrl of [
    'https://[fd00:ec2::254]/dav/',
    'https://[fd00:ec2::1]/dav/',
    'https://[0:0:0:0:0:ffff:169.254.169.254]/dav/',
    'https://[::ffff:127.0.0.1]/dav/',
    'https://[64:ff9b::169.254.169.254]/dav/',
    'https://metadata.azure.internal/dav/',
    'https://metadata.google.internal./dav/',
    'https://instance-data.ec2.internal/dav/'
  ]) {
    const check = configSync.validateWebDavUrl(badUrl);
    assert.equal(check.ok, false, `WebDAV URL 校验必须拦截: ${badUrl}`);
    assert.equal(check.code, 'ERR_WEBDAV_SSRF_BLOCKED');
  }
  assert.equal(configSync.validateWebDavUrl('https://192.168.1.50:5006/dav/sync').ok, true);

  const workDir = makeTmpDir('ag-r21-dav-ssrf-');
  try {
    writeJson(path.join(workDir, 'modules.json'), {
      schemaVersion: 2,
      modules: {
        proxy: {
          enabled: true,
          proxyUrl: 'http://127.0.0.1:7897',
          bypassList: 'localhost,127.0.0.1,::1'
        }
      }
    });
    configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      webdavUrl: 'https://rebind-dav.example.test/dav/acv',
      webdavUsername: 'davuser',
      webdavPassword: 'davpassword'
    }, { stateDir: workDir });

    const ssrfDnsCases = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '169.254.169.254', family: 4 }],
      [{ address: 'fe80::1', family: 6 }],
      [{ address: 'fd00:ec2::254', family: 6 }],
      [{ address: '0:0:0:0:0:ffff:169.254.169.254', family: 6 }],
      [{ address: '93.184.216.34', family: 4 }, { address: '::ffff:127.0.0.1', family: 6 }]
    ];

    for (const resolvedRecords of ssrfDnsCases) {
      let tunnelInvoked = 0;
      const syncRes = await configSync.runConfigSync({ action: 'test' }, {
        stateDir: workDir,
        dnsLookup: (_host, _opts, cb) => cb(null, resolvedRecords),
        requestWithProxyTunnel: async () => {
          tunnelInvoked += 1;
          return { ok: true, status: 200, headers: {}, text: '' };
        }
      });
      assert.equal(syncRes.ok, false);
      assert.equal(syncRes.code, 'ERR_WEBDAV_SSRF_BLOCKED');
      assert.equal(tunnelInvoked, 0, '命中受限 DNS 记录时绝不允许调用代理隧道');
    }

    let safeTunnelInvoked = 0;
    const publicDnsRes = await configSync.runConfigSync({ action: 'test' }, {
      stateDir: workDir,
      dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }]),
      requestWithProxyTunnel: async () => {
        safeTunnelInvoked += 1;
        return { ok: true, status: 200, headers: { dav: '1, 2' }, text: '' };
      }
    });
    assert.equal(publicDnsRes.ok, true);
    assert.equal(safeTunnelInvoked, 1);

    let proxyOnlyDnsInvoked = 0;
    const enotfoundRes = await configSync.runConfigSync({ action: 'test' }, {
      stateDir: workDir,
      dnsLookup: (_host, _opts, cb) => {
        const err = new Error('getaddrinfo ENOTFOUND');
        err.code = 'ENOTFOUND';
        cb(err);
      },
      requestWithProxyTunnel: async () => {
        proxyOnlyDnsInvoked += 1;
        return { ok: true, status: 200, headers: { dav: '1, 2' }, text: '' };
      }
    });
    assert.equal(enotfoundRes.ok, true);
    assert.equal(proxyOnlyDnsInvoked, 1);
  } finally {
    rmDirSafe(workDir);
  }
});

test('R21-05 (2): 开启自动同步且包含敏感凭据时无可用加密口令立即阻断保存并返回 ERR_PASSPHRASE_REQUIRED', () => {
  const workDir = makeTmpDir('ag-r21-pass-guard-');
  const syncFolder = makeTmpDir('ag-r21-pass-folder-');
  try {
    const blockedInitial = configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: true,
      includeCredentials: true,
      folderPath: syncFolder
    }, { stateDir: workDir });
    assert.equal(blockedInitial.ok, false);
    assert.equal(blockedInitial.code, 'ERR_PASSPHRASE_REQUIRED');
    assert.equal(fs.existsSync(path.join(workDir, configSync.SYNC_SETTINGS_FILENAME)), false);

    const blockedMaskedPlaceholder = configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: true,
      includeCredentials: true,
      passphrase: '••••',
      folderPath: syncFolder
    }, { stateDir: workDir });
    assert.equal(blockedMaskedPlaceholder.ok, false);
    assert.equal(blockedMaskedPlaceholder.code, 'ERR_PASSPHRASE_REQUIRED');

    const manualCredAllowed = configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: false,
      includeCredentials: true,
      folderPath: syncFolder
    }, { stateDir: workDir });
    assert.equal(manualCredAllowed.ok, true);
    assert.equal(manualCredAllowed.config.hasEncryptionPassphrase, false);

    const toggleAutoWithoutPass = configSync.saveSyncSettings({
      autoSync: true
    }, { stateDir: workDir });
    assert.equal(toggleAutoWithoutPass.ok, false);
    assert.equal(toggleAutoWithoutPass.code, 'ERR_PASSPHRASE_REQUIRED');
    assert.equal(configSync.getSyncStatus({ stateDir: workDir }).config.autoSync, false);

    const savedWithPass = configSync.saveSyncSettings({
      autoSync: true,
      includeCredentials: true,
      passphrase: 'StrongAutoSync#Pass2026'
    }, { stateDir: workDir });
    assert.equal(savedWithPass.ok, true);
    assert.equal(savedWithPass.config.autoSync, true);
    assert.equal(savedWithPass.config.includeCredentials, true);
    assert.equal(savedWithPass.config.hasEncryptionPassphrase, true);

    const updateOtherFieldKeepPass = configSync.saveSyncSettings({
      webdavUsername: 'alice'
    }, { stateDir: workDir });
    assert.equal(updateOtherFieldKeepPass.ok, true);
    assert.equal(updateOtherFieldKeepPass.config.hasEncryptionPassphrase, true);

    const clearWhileAutoCredEnabled = configSync.saveSyncSettings({
      clearPassphrase: true
    }, { stateDir: workDir });
    assert.equal(clearWhileAutoCredEnabled.ok, false);
    assert.equal(clearWhileAutoCredEnabled.code, 'ERR_PASSPHRASE_REQUIRED');
    assert.equal(configSync.getSyncStatus({ stateDir: workDir }).config.hasEncryptionPassphrase, true);

    const clearWhileDisablingAuto = configSync.saveSyncSettings({
      autoSync: false,
      clearPassphrase: true
    }, { stateDir: workDir });
    assert.equal(clearWhileDisablingAuto.ok, true);
    assert.equal(clearWhileDisablingAuto.config.hasEncryptionPassphrase, false);
  } finally {
    rmDirSafe(workDir);
    rmDirSafe(syncFolder);
  }
});

test('R21-05 (3): 配置导入与快照恢复对核心配置文件加文件锁保护，且标签摘要统计兼容新旧映射结构', () => {
  const workDir = makeTmpDir('ag-r21-lock-tags-');
  try {
    const lockedTargets = [];
    const spyStorageMod = {
      withFileLockSync(targetPath, fn, lockOpts) {
        lockedTargets.push(path.basename(targetPath));
        return storageMod.withFileLockSync(targetPath, fn, lockOpts);
      }
    };

    const fullBundle = {
      schema: configSync.CONFIG_BACKUP_SCHEMA,
      exportedAt: '2026-12-25T08:00:00.000Z',
      appVersion: '1.1.46',
      platform: process.platform,
      includesCredentials: true,
      encrypted: false,
      sections: ['settings', 'modulesConfig', 'userMetadata', 'credentials'],
      data: {
        settings: { version: '1.0.0', uiPreferences: { themeMode: 'dark' } },
        modulesConfig: { schemaVersion: 2, modules: { meter: { enabled: true } } },
        userMetadata: {
          sessionTags: {
            schemaVersion: 1,
            version: 1,
            sessions: {
              'conv-new-1': ['arch'],
              'conv-shared': ['release']
            },
            tagsBySession: {
              'conv-shared': ['release'],
              'conv-legacy-1': ['hotfix']
            }
          }
        },
        credentials: {
          customModels: { providers: [{ id: 'p1', apiKey: 'sk-test-lock-key' }] },
          accounts: { version: 1, accounts: [{ email: 'u@example.com' }] }
        }
      }
    };

    const imported = configSync.importConfigBundle(fullBundle, {
      stateDir: workDir,
      includeCredentials: true,
      storageMod: spyStorageMod
    });
    assert.equal(imported.ok, true);
    assert.ok(lockedTargets.includes('custom_plan_v1.json'));
    assert.ok(lockedTargets.includes('modules.json'));
    assert.ok(lockedTargets.includes('session_user_tags_v1.json'));
    assert.ok(lockedTargets.includes('context-viewer-models.json'));
    assert.ok(lockedTargets.includes('accounts_v1.json'));

    const settingsPath = path.join(workDir, 'custom_plan_v1.json');
    const activeLockPath = `${settingsPath}.lock`;
    fs.writeFileSync(activeLockPath, JSON.stringify({ pid: process.pid, createdAtMs: Date.now() }), 'utf8');
    try {
      const blockedByLock = configSync.importConfigBundle({
        ...fullBundle,
        data: {
          settings: { version: '1.0.0', uiPreferences: { themeMode: 'light' } }
        }
      }, {
        stateDir: workDir,
        createSnapshot: false,
        fileLockOptions: { timeoutMs: 80, pollMs: 10, staleMs: 60000 }
      });
      assert.equal(blockedByLock.ok, false);
      assert.equal(blockedByLock.code, 'ERR_IMPORT_WRITE_FAILED');
      assert.equal(readJson(settingsPath).uiPreferences.themeMode, 'dark');
    } finally {
      try { fs.unlinkSync(activeLockPath); } catch { }
    }

    const previewDual = configSync.previewConfigBundle(fullBundle);
    assert.equal(previewDual.ok, true);
    assert.equal(previewDual.sectionsSummary.userMetadata.sessionTagsCount, 3);

    const previewSessionsOnly = configSync.previewConfigBundle({
      ...fullBundle,
      data: {
        userMetadata: {
          sessionTags: {
            schemaVersion: 1,
            sessions: {
              'conv-a': ['alpha'],
              'conv-b': ['beta'],
              'conv-empty': []
            }
          }
        }
      }
    });
    assert.equal(previewSessionsOnly.ok, true);
    assert.equal(previewSessionsOnly.sectionsSummary.userMetadata.sessionTagsCount, 2);

    const previewTagsBySessionOnly = configSync.previewConfigBundle({
      ...fullBundle,
      data: {
        userMetadata: {
          sessionTags: {
            version: 1,
            tagsBySession: {
              'conv-1': ['legacy']
            }
          }
        }
      }
    });
    assert.equal(previewTagsBySessionOnly.ok, true);
    assert.equal(previewTagsBySessionOnly.sectionsSummary.userMetadata.sessionTagsCount, 1);

    const previewFlatLegacy = configSync.previewConfigBundle({
      ...fullBundle,
      data: {
        userMetadata: {
          sessionTags: {
            version: 1,
            updatedAt: '2026-12-25T00:00:00.000Z',
            tagIndex: { work: ['conv-flat-1'] },
            'conv-flat-1': ['work'],
            'conv-flat-2': ['docs']
          }
        }
      }
    });
    assert.equal(previewFlatLegacy.ok, true);
    assert.equal(previewFlatLegacy.sectionsSummary.userMetadata.sessionTagsCount, 2);
  } finally {
    rmDirSafe(workDir);
  }
});

test('R21-06 (1): Webhook 目标主机黑名单完整拦截 Azure/GCP/AWS 云元数据主机名与 IPv6 元数据地址', () => {
  const blockedMetadataUrls = [
    'https://metadata.azure.internal/metadata/instance',
    'https://sub.metadata.azure.internal/metadata/instance',
    'https://metadata.azure.com/metadata/instance',
    'https://metadata.azure.cn/metadata/instance',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://metadata.google.internal./computeMetadata/v1/',
    'https://metadata.goog/computeMetadata/v1/',
    'https://metadata.nic.google/computeMetadata/v1/',
    'https://instance-data/latest/meta-data/',
    'https://instance-data.ec2.internal/latest/meta-data/',
    'https://metadata.aws.internal/latest/meta-data/',
    'https://metadata/latest/meta-data/',
    'https://metadata.internal/latest/meta-data/',
    'https://metadata.tencentyun.com/latest/meta-data/',
    'https://metadata.aliyun.com/latest/meta-data/'
  ];
  for (const url of blockedMetadataUrls) {
    const res = webhook.validateWebhookTargetUrl(url);
    assert.equal(res.ok, false, `必须拦截云元数据主机: ${url}`);
    assert.equal(res.code, 'metadata_host_forbidden');
  }

  const blockedIpv6Urls = [
    'https://[fd00:ec2::254]/latest/meta-data/',
    'https://[fd00:ec2::1]/latest/meta-data/',
    'https://[fd00:0ec2:0000:0000:0000:0000:0000:0254]/latest/meta-data/',
    'https://[64:ff9b::169.254.169.254]/latest/meta-data/',
    'https://[64:ff9b::100.100.100.200]/latest/meta-data/',
    'https://[ff02::1]/hook',
    'https://[::ffff:169.254.169.254]/hook',
    'https://[fe80::1]/hook'
  ];
  for (const url of blockedIpv6Urls) {
    const res = webhook.validateWebhookTargetUrl(url);
    assert.equal(res.ok, false, `必须拦截 IPv6 元数据或受限地址: ${url}`);
    assert.equal(res.code, 'ssrf_blocked_ip');
  }

  assert.equal(webhook.validateWebhookTargetUrl('https://api.telegram.org/bot123:abc/sendMessage').ok, true);
  assert.equal(webhook.validateWebhookTargetUrl('https://discord.com/api/webhooks/1/tok').ok, true);
  assert.equal(webhook.validateWebhookTargetUrl('https://hooks.slack.com/services/T1/B1/X1').ok, true);
  assert.equal(webhook.validateWebhookTargetUrl('https://[2606:4700:4700::1111]/hook').ok, true);
});

test('R21-06 (2): Webhook 投递支持环境变量代理、系统代理与 SOCKS5 隧道，遵守 NO_PROXY，执行代理前 DNS SSRF 拦截并全路径销毁 tunnelSocket', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const targetHost = 'api.telegram.org';
  const certPair = createSelfSignedHostCert(targetHost);
  const receivedWebhookHits = [];

  const upstreamHttpsServer = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      receivedWebhookHits.push({
        method: req.method,
        url: req.url,
        sni: req.socket?.servername || '',
        body: Buffer.concat(chunks).toString('utf8')
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const upstreamAddr = await listenServer(upstreamHttpsServer, '127.0.0.1');
  t.after(() => closeServer(upstreamHttpsServer));

  const envProxy = await startConnectForwardProxy(upstreamAddr.port, 'forward');
  t.after(() => envProxy.close());

  const isolatedHome = makeTmpDir('ag-r21-wh-home-');
  t.after(() => rmDirSafe(isolatedHome));
  const realProxyMod = require('../lib/meter-proxy');
  const createdTunnelSockets = [];
  const trackingProxyMod = {
    ...realProxyMod,
    openHttpConnectTunnel: async (...args) => {
      const sock = await realProxyMod.openHttpConnectTunnel(...args);
      createdTunnelSockets.push(sock);
      return sock;
    },
    openSocks5Tunnel: async (...args) => {
      const sock = await realProxyMod.openSocks5Tunnel(...args);
      createdTunnelSockets.push(sock);
      return sock;
    }
  };
  const isolatedProxyOpts = {
    homeDir: isolatedHome,
    proxyConfigOptions: { candidates: [] },
    _proxyMod: trackingProxyMod
  };

  const envRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot123456:secretToken999/sendMessage`,
    telegramChatId: '-10012345'
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 3000,
    env: { HTTPS_PROXY: envProxy.proxyUrl },
    ca: certPair.cert,
    // The proxy now requires a successful DNS preflight. R33-02 covers lookup failures.
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(envRes.ok, true);
  assert.equal(envRes.statusCode, 200);
  assert.equal(envProxy.connectTargets.length, 1);
  assert.equal(envProxy.connectTargets[0], `${targetHost}:443`);
  assert.equal(receivedWebhookHits.length, 1);
  assert.equal(receivedWebhookHits[0].sni, targetHost);

  await waitForZeroSockets(envProxy.openClientSockets);
  assert.equal(envProxy.openClientSockets.size, 0, '成功投递后必须销毁 HTTP CONNECT tunnelSocket');

  const sysProxyRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot123456:secretToken999/sendMessage`,
    telegramChatId: '-10012345'
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 3000,
    env: {},
    platform: 'win32',
    execFileSync: () => `
      ProxyEnable    REG_DWORD    0x1
      ProxyServer    REG_SZ       127.0.0.1:${envProxy.port}
      ProxyOverride  REG_SZ       localhost;127.0.0.1
    `,
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(sysProxyRes.ok, true);
  assert.equal(envProxy.connectTargets.length, 2);

  await waitForZeroSockets(envProxy.openClientSockets);
  assert.equal(envProxy.openClientSockets.size, 0);

  const socksProxy = await startSocks5ForwardProxy(upstreamAddr.port);
  t.after(() => socksProxy.close());

  const socksRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `https://${targetHost}/bot123456:secretToken999/sendMessage`,
    telegramChatId: '-10012345'
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 3000,
    env: { ALL_PROXY: socksProxy.proxyUrl },
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(socksRes.ok, true);
  assert.equal(socksProxy.targetHosts[0], `${targetHost}:443`);

  await waitForZeroSockets(socksProxy.openClientSockets);
  assert.equal(socksProxy.openClientSockets.size, 0, 'SOCKS5 投递结束后必须销毁 tunnelSocket');

  const connectCountBeforeNoProxy = envProxy.connectTargets.length;
  let directDnsCalledForBypass = false;
  const noProxyRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: 'https://hooks.slack.com/services/T1/B1/SecretBypass'
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 2000,
    env: {
      HTTPS_PROXY: envProxy.proxyUrl,
      NO_PROXY: 'hooks.slack.com'
    },
    dnsLookup: (host, _opts, cb) => {
      directDnsCalledForBypass = host === 'hooks.slack.com';
      const err = new Error('DIRECT_BYPASS_VERIFIED');
      err.code = 'ENOTFOUND';
      cb(err);
    }
  });
  assert.equal(noProxyRes.ok, false);
  assert.equal(directDnsCalledForBypass, true, '命中 NO_PROXY 时必须绕过代理走直连');
  assert.equal(envProxy.connectTargets.length, connectCountBeforeNoProxy, '命中 NO_PROXY 时代理服务器不得收到 CONNECT 请求');

  const connectCountBeforeSsrf = envProxy.connectTargets.length;
  const ssrfBlockedRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'generic',
    url: 'https://rebind-webhook.example.test/notify'
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 2000,
    env: { HTTPS_PROXY: envProxy.proxyUrl },
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: 'fd00:ec2::254', family: 6 }])
  });
  assert.equal(ssrfBlockedRes.ok, false);
  assert.equal(ssrfBlockedRes.code, 'ssrf_blocked_ip');
  assert.equal(envProxy.connectTargets.length, connectCountBeforeSsrf, '代理前 DNS SSRF 预检命中时必须拦截且不得发起代理 CONNECT');

  const hangProxy = await startConnectForwardProxy(upstreamAddr.port, 'hang_after_connect');
  t.after(() => hangProxy.close());

  const timeoutRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'discord',
    url: `https://${targetHost}/api/webhooks/1/hang`
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 160,
    env: { HTTPS_PROXY: hangProxy.proxyUrl },
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.code, 'timeout');
  await waitForZeroSockets(hangProxy.openClientSockets);
  assert.equal(hangProxy.openClientSockets.size, 0, '超时路径必须无条件销毁 tunnelSocket');

  const resetProxy = await startConnectForwardProxy(upstreamAddr.port, 'reset_after_connect');
  t.after(() => resetProxy.close());

  const errorRes = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'discord',
    url: `https://${targetHost}/api/webhooks/1/reset`
  }, { event: 'test_ping' }, {
    ...isolatedProxyOpts,
    maxRetries: 0,
    timeoutMs: 1500,
    env: { HTTPS_PROXY: resetProxy.proxyUrl },
    ca: certPair.cert,
    dnsLookup: (_host, _opts, cb) => cb(null, [{ address: '149.154.167.220', family: 4 }])
  });
  assert.equal(errorRes.ok, false);
  assert.equal(errorRes.code, 'network_error');
  await waitForZeroSockets(resetProxy.openClientSockets);
  assert.equal(resetProxy.openClientSockets.size, 0, '异常断连路径必须无条件销毁 tunnelSocket');
  assert.equal(createdTunnelSockets.length, 5, '应累计建立 5 条真实代理隧道');
  for (let i = 0; i < createdTunnelSockets.length; i += 1) {
    assert.equal(createdTunnelSockets[i].destroyed, true, `第 ${i + 1} 条隧道的客户端 tunnelSocket 必须处于 destroyed 状态`);
  }
});
