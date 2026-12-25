'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const installer = require('../lib/native-plugin-installer');
const swarmBridge = require('../lib/swarm-native-bridge');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256Of(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function createMinimalDom() {
  const listenersByDoc = new Map();
  class ElementNode {
    constructor(tagName, ownerDocument, ns = null) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.namespaceURI = ns;
      this.nodeType = 1;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.style = {};
      this.listeners = new Map();
      this.hidden = false;
      this.value = '';
      this.title = '';
      this.placeholder = '';
      this.type = '';
      this.scrollTop = 0;
      this._textContent = '';
      this.className = '';
      this.classList = {
        add: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) if (c) set.add(c);
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = Array.from(set).join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          const has = set.has(c);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) set.add(c);
          else set.delete(c);
          this.className = Array.from(set).join(' ');
          return next;
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }

    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }

    get id() {
      return this.attributes.get('id') || '';
    }

    set id(v) {
      this.attributes.set('id', String(v || ''));
    }

    setAttribute(k, v) {
      this.attributes.set(String(k), String(v));
      if (k === 'class') this.className = String(v);
    }

    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null;
    }

    removeAttribute(k) {
      this.attributes.delete(String(k));
    }

    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const items = child.children.slice();
        child.children = [];
        for (const it of items) this.appendChild(it);
        return child;
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = '';
      for (const n of nodes) this.appendChild(n);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    dispatchEvent(ev) {
      const fns = this.listeners.get(ev.type) || [];
      for (const fn of fns) fn(ev);
    }

    click() {
      this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    getRootNode() {
      return this.ownerDocument;
    }

    _matchesSimpleSelector(sel) {
      const s = String(sel || '').trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const attrEq = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
      const attrHas = s.match(/^\[([^=\]]+)\]$/);
      if (attrHas) return this.getAttribute(attrHas[1]) !== null;
      return this.tagName === s.toUpperCase();
    }

    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch._matchesSimpleSelector(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  class FragmentNode {
    constructor(ownerDocument) {
      this.ownerDocument = ownerDocument;
      this.nodeType = 11;
      this.children = [];
    }

    appendChild(child) {
      if (!child) return child;
      this.children.push(child);
      return child;
    }
  }

  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) {
      return new ElementNode(tag, doc);
    },
    createElementNS(ns, tag) {
      return new ElementNode(tag, doc, ns);
    },
    createDocumentFragment() {
      return new FragmentNode(doc);
    },
    addEventListener(type, fn) {
      if (!listenersByDoc.has(type)) listenersByDoc.set(type, []);
      listenersByDoc.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listenersByDoc.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`);
    }
  };
  doc.head = new ElementNode('head', doc);
  doc.body = new ElementNode('body', doc);
  return doc;
}

test('R12-11: runPendingAsarRestoreWorker streams hashes once before polling, probes target lock without reading ASAR, and recomputes only on backup change', async (t) => {
  const tmp = makeTmpDir('rsi-w12-pro6-restore-stream-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const backupPath = path.join(tmp, 'app.asar.bak');
  const targetAsar = path.join(tmp, 'app.asar');
  const manifestPath = path.join(tmp, 'installation.json');
  const backupBuf = Buffer.alloc(1024 * 600, 0x41);
  const patchedBuf = Buffer.alloc(1024 * 700, 0x42);
  fs.writeFileSync(backupPath, backupBuf);
  fs.writeFileSync(targetAsar, patchedBuf);
  const expectedSha = sha256Of(backupBuf);
  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: targetAsar,
    targets: { k1: { installed: targetAsar, uninstalled: false } }
  }, null, 2), 'utf8');

  let readFileSyncCalls = 0;
  let backupStreamCalls = 0;
  let targetStreamCalls = 0;
  let openProbeCalls = 0;
  let copyCallsDuringLock = 0;
  let lockedPollsRemaining = 3;

  const trackedRawFs = {
    existsSync: (p) => fs.existsSync(p),
    statSync: (p) => fs.statSync(p),
    readFileSync: (...args) => {
      readFileSyncCalls += 1;
      return fs.readFileSync(...args);
    },
    createReadStream: (p, opts) => {
      const resolved = path.resolve(String(p));
      if (resolved === backupPath) backupStreamCalls += 1;
      if (resolved === targetAsar) targetStreamCalls += 1;
      return fs.createReadStream(p, opts);
    },
    openSync: (p, flags) => {
      const resolved = path.resolve(String(p));
      if (resolved === targetAsar && flags === 'r+') {
        openProbeCalls += 1;
        if (lockedPollsRemaining > 0) {
          lockedPollsRemaining -= 1;
          const err = new Error('EBUSY locked');
          err.code = 'EBUSY';
          throw err;
        }
      }
      return fs.openSync(p, flags);
    },
    closeSync: (fd) => fs.closeSync(fd),
    copyFileSync: (src, dest) => {
      if (lockedPollsRemaining > 0) copyCallsDuringLock += 1;
      return fs.copyFileSync(src, dest);
    },
    renameSync: (src, dest) => fs.renameSync(src, dest),
    unlinkSync: (p) => fs.unlinkSync(p)
  };

  const res = await installer.runPendingAsarRestoreWorker({
    targetAsar,
    backupPath,
    expectedSha256: expectedSha,
    stateDir: tmp,
    manifestPath,
    targetKey: 'k1',
    maxWaitMs: 3000,
    pollIntervalMs: 30,
    _rawFs: trackedRawFs
  });

  assert.equal(res.ok, true);
  assert.equal(res.restored, true);
  assert.equal(res.restoredSha256, expectedSha);
  assert.equal(readFileSyncCalls, 0);
  assert.equal(backupStreamCalls, 1);
  assert.equal(openProbeCalls, 4);
  assert.equal(copyCallsDuringLock, 0);
  assert.equal(targetStreamCalls, 1);
  assert.equal(sha256Of(fs.readFileSync(targetAsar)), expectedSha);

  const tamperedTarget = path.join(tmp, 'app-tamper.asar');
  const tamperedBackup = path.join(tmp, 'app-tamper.asar.bak');
  fs.writeFileSync(tamperedBackup, backupBuf);
  fs.writeFileSync(tamperedTarget, patchedBuf);

  let tamperLocks = 2;
  let tamperBackupStreamCount = 0;
  const tamperRawFs = {
    existsSync: (p) => fs.existsSync(p),
    statSync: (p) => fs.statSync(p),
    createReadStream: (p, opts) => {
      if (path.resolve(String(p)) === tamperedBackup) tamperBackupStreamCount += 1;
      return fs.createReadStream(p, opts);
    },
    openSync: (p, flags) => {
      if (path.resolve(String(p)) === tamperedTarget && flags === 'r+') {
        if (tamperLocks > 0) {
          tamperLocks -= 1;
          if (tamperLocks === 0) {
            const mutated = Buffer.concat([backupBuf, Buffer.from('corrupt')]);
            fs.writeFileSync(tamperedBackup, mutated);
          }
          const err = new Error('EBUSY');
          err.code = 'EBUSY';
          throw err;
        }
      }
      return fs.openSync(p, flags);
    },
    closeSync: (fd) => fs.closeSync(fd),
    copyFileSync: (s, d) => fs.copyFileSync(s, d),
    renameSync: (s, d) => fs.renameSync(s, d),
    unlinkSync: (p) => fs.unlinkSync(p)
  };

  const tamperRes = await installer.runPendingAsarRestoreWorker({
    targetAsar: tamperedTarget,
    backupPath: tamperedBackup,
    expectedSha256: expectedSha,
    stateDir: tmp,
    manifestPath,
    maxWaitMs: 3000,
    pollIntervalMs: 30,
    _rawFs: tamperRawFs
  });

  assert.equal(tamperRes.ok, false);
  assert.equal(tamperRes.code, 'backup_checksum_mismatch');
  assert.equal(tamperBackupStreamCount, 2);
  assert.equal(sha256Of(fs.readFileSync(tamperedTarget)), sha256Of(patchedBuf));
});

test('R12-11: isAlivePid handles Windows EPERM boundary via tasklist verification without false positives', () => {
  const epermKill = () => {
    const err = new Error('operation not permitted');
    err.code = 'EPERM';
    throw err;
  };
  const esrchKill = () => {
    const err = new Error('no such process');
    err.code = 'ESRCH';
    throw err;
  };

  assert.equal(
    installer.isAlivePid(4321, {
      platform: 'win32',
      killFn: epermKill,
      execFileSyncFn: () => 'INFO: No tasks are running which match the specified criteria.\r\n'
    }),
    false
  );
  assert.equal(
    installer.isAlivePid(4321, {
      platform: 'win32',
      killFn: epermKill,
      execFileSyncFn: () => '"node.exe","4321","Console","1","18,200 K"\r\n'
    }),
    true
  );
  assert.equal(
    installer.isAlivePid(4321, {
      platform: 'win32',
      killFn: epermKill,
      execFileSyncFn: () => { throw new Error('tasklist unavailable'); }
    }),
    true
  );
  assert.equal(
    installer.isAlivePid(4321, {
      platform: 'linux',
      killFn: epermKill
    }),
    true
  );
  assert.equal(
    installer.isAlivePid(4321, {
      platform: 'win32',
      killFn: esrchKill
    }),
    false
  );
});

test('R12-11: REQUIRED_NATIVE_PLUGIN_FILES enforces core subdirectory assets and inspectNativePluginIntegrity is read-only by default', async (t) => {
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('i18n/zh-CN.json'));
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('i18n/i18n-runtime.js'));
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('assets/logo.png'));
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('autoguard/auto_guard_hook.js'));
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('rehydrate/rehydrate_after_compact.py'));
  assert.ok(installer.REQUIRED_NATIVE_PLUGIN_FILES.includes('rehydrate/silent_turn_nudge.py'));

  const tmp = makeTmpDir('rsi-w12-pro6-integrity-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const homeDir = path.join(tmp, 'home');
  const stateDir = path.join(tmp, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  await installer.installNativePlugin({
    sourceDir: ROOT,
    pluginDir,
    homeDir,
    stateDir,
    version: pkg.version,
    skipLegacyFolderMigration: true,
    configureLauncher: false,
    disableLegacyAutostart: false,
    allowNonIsolatedInTest: true
  });

  const healthyRes = installer.inspectNativePluginIntegrity(pluginDir);
  assert.equal(healthyRes.healthy, true);

  const markerPath = path.join(pluginDir, installer.NATIVE_PLUGIN_MARKER_FILE);
  const staleMarker = {
    managedBy: 'antigravity-context-viewer',
    edition: 'native-plugin',
    pluginName: 'context-viewer',
    version: '1.1.11',
    rendererVersion: '1.1.11',
    fileDigests: {
      'plugin.json': { size: 1, sha256: '0'.repeat(64) }
    }
  };
  const staleRaw = JSON.stringify(staleMarker, null, 2);
  fs.writeFileSync(markerPath, staleRaw, 'utf8');

  const readOnlyCheck = installer.inspectNativePluginIntegrity(pluginDir);
  assert.equal(readOnlyCheck.markerReconciled, undefined);
  assert.equal(readOnlyCheck.healthy, false);
  assert.equal(fs.readFileSync(markerPath, 'utf8'), staleRaw);

  const reconcileCheck = installer.inspectNativePluginIntegrity(pluginDir, { autoReconcileStaleMarker: true });
  assert.equal(reconcileCheck.markerReconciled, true);
  assert.equal(reconcileCheck.healthy, true);
  const reconciledMarker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  assert.equal(reconciledMarker.version, pkg.version);
  assert.ok(reconciledMarker.fileDigests['i18n/zh-CN.json']?.sha256);
  assert.ok(reconciledMarker.fileDigests['i18n/i18n-runtime.js']?.sha256);

  fs.unlinkSync(path.join(pluginDir, 'i18n', 'zh-CN.json'));
  const missingI18nCheck = installer.inspectNativePluginIntegrity(pluginDir);
  assert.equal(missingI18nCheck.healthy, false);
  assert.equal(missingI18nCheck.repairNeeded, true);
  assert.ok(missingI18nCheck.missingFiles.includes('i18n/zh-CN.json'));
});

test('R12-12: loadSwarmTopologyFromDisk reads tail window on >16MB board.jsonl while preserving first record metadata and latest completion state', (t) => {
  const tmp = makeTmpDir('rsi-w12-pro6-large-board-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const swarmDir = path.join(tmp, 'brain', 'coord-large', '.system_generated', 'swarm');
  fs.mkdirSync(swarmDir, { recursive: true });
  fs.writeFileSync(path.join(swarmDir, 'members.json'), JSON.stringify({
    members: [
      { name: 'coordinator', role: 'coordinator', conversation_id: 'coord-large', status: 'active' },
      { name: 'worker-alpha', role: 'worker', conversation_id: 'cid-alpha', status: 'completed' },
      { name: 'worker-omega', role: 'worker', conversation_id: 'cid-omega', status: 'completed' }
    ]
  }), 'utf8');

  const boardFile = path.join(swarmDir, 'board.jsonl');
  const fd = fs.openSync(boardFile, 'w');
  try {
    const firstMetaLine = JSON.stringify({
      type: 'swarm_meta',
      swarmId: 'coord-large',
      title: 'Large Board Swarm Title',
      coordinatorId: 'coord-large',
      sender: 'coordinator',
      recipient: 'worker-alpha',
      timestampMs: 1700000000000,
      text: 'init'
    }) + '\n';
    fs.writeSync(fd, firstMetaLine);

    const fillerPayload = '中文数据块'.repeat(800);
    const fillerLine = JSON.stringify({
      sender: 'worker-alpha',
      recipient: 'coordinator',
      timestampMs: 1700000001000,
      status: 'running',
      body: fillerPayload
    }) + '\n';
    const fillerBuf = Buffer.from(fillerLine, 'utf8');
    const targetBytes = 17 * 1024 * 1024;
    let written = Buffer.byteLength(firstMetaLine, 'utf8');
    while (written < targetBytes) {
      fs.writeSync(fd, fillerBuf);
      written += fillerBuf.length;
    }

    for (let i = 1; i <= 10; i += 1) {
      const tailLine = JSON.stringify({
        sender: 'worker-omega',
        recipient: 'coordinator',
        timestampMs: 1700000900000 + i * 1000,
        status: i === 10 ? 'completed' : 'running',
        text: `最新完成事件-${i}`
      }) + '\n';
      fs.writeSync(fd, tailLine);
    }
  } finally {
    fs.closeSync(fd);
  }

  const fileSize = fs.statSync(boardFile).size;
  assert.ok(fileSize > 16 * 1024 * 1024);

  const topo = swarmBridge.loadSwarmTopologyFromDisk(swarmDir, { maxMessages: 25, chunkBytes: 4096 });
  assert.equal(topo.title, 'Large Board Swarm Title');
  assert.equal(topo.coordinatorId, 'coord-large');
  assert.equal(topo.messageCount, 25);

  const omegaNode = topo.nodes.find((n) => n.id === 'cid-omega');
  assert.ok(omegaNode);
  assert.equal(omegaNode.sentCount, 10);
  assert.equal(omegaNode.lastMessageAtMs, 1700000910000);

  const alphaNode = topo.nodes.find((n) => n.id === 'cid-alpha');
  assert.ok(alphaNode);
  assert.equal(alphaNode.receivedCount, 1);
});

test('R12-12: brain directory swarm index caches unchanged subdirectories by mtimeMs and only re-reads changed subdirectories', (t) => {
  const tmp = makeTmpDir('rsi-w12-pro6-brain-cache-');
  t.after(() => {
    swarmBridge.clearSwarmDiskCacheForTest();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const brainDir = path.join(tmp, 'brain');
  const writeSwarm = (coordId, members) => {
    const sDir = path.join(brainDir, coordId, '.system_generated', 'swarm');
    fs.mkdirSync(sDir, { recursive: true });
    fs.writeFileSync(path.join(sDir, 'swarm.json'), JSON.stringify({ title: coordId }), 'utf8');
    fs.writeFileSync(path.join(sDir, 'members.json'), JSON.stringify({ members }), 'utf8');
    return path.join(sDir, 'members.json');
  };

  const membersA = writeSwarm('coord-a', [{ name: 'w-a1', conversation_id: 'conv-a1' }]);
  const membersB = writeSwarm('coord-b', [{ name: 'w-b1', conversation_id: 'conv-b1' }]);
  const membersC = writeSwarm('coord-c', [{ name: 'w-c1', conversation_id: 'conv-c1' }]);

  swarmBridge.clearSwarmDiskCacheForTest();
  const readCounts = new Map();
  const origReadFileSync = fs.readFileSync;
  fs.readFileSync = function wrappedReadFileSync(filePath, ...rest) {
    const resolved = path.resolve(String(filePath));
    if (resolved.endsWith('members.json')) {
      readCounts.set(resolved, (readCounts.get(resolved) || 0) + 1);
    }
    return origReadFileSync.call(this, filePath, ...rest);
  };

  try {
    const st1 = swarmBridge.inspectConversationSwarmDiskState({
      conversationId: 'conv-a1',
      appDataDir: tmp
    });
    assert.equal(st1.hasSwarm, true);
    assert.equal(st1.swarmId, 'coord-a');

    const countABefore = readCounts.get(path.resolve(membersA)) || 0;
    const countBBefore = readCounts.get(path.resolve(membersB)) || 0;
    const countCBefore = readCounts.get(path.resolve(membersC)) || 0;
    assert.equal(countBBefore, 1);
    assert.equal(countCBefore, 1);

    const nextMtime = new Date(Date.now() + 5000);
    fs.writeFileSync(membersB, JSON.stringify({
      members: [
        { name: 'w-b1', conversation_id: 'conv-b1' },
        { name: 'w-b2', conversation_id: 'conv-b2' }
      ]
    }), 'utf8');
    fs.utimesSync(membersB, nextMtime, nextMtime);
    fs.mkdirSync(path.join(brainDir, 'plain-conv-no-swarm'), { recursive: true });

    const st2 = swarmBridge.inspectConversationSwarmDiskState({
      conversationId: 'conv-b2',
      appDataDir: tmp,
      force: true
    });
    assert.equal(st2.hasSwarm, true);
    assert.equal(st2.swarmId, 'coord-b');
    assert.equal(st2.member, 'w-b2');

    assert.equal(readCounts.get(path.resolve(membersA)) || 0, countABefore);
    assert.equal(readCounts.get(path.resolve(membersC)) || 0, countCBefore);
    assert.ok((readCounts.get(path.resolve(membersB)) || 0) > countBBefore);
  } finally {
    fs.readFileSync = origReadFileSync;
  }
});

test('R12-12: discoverAndRegisterNativeSwarmSidecar custom fetchFn honors lsUseHttps protocol', async () => {
  const seenUrls = [];
  const makeFetch = () => async (url) => {
    seenUrls.push(url);
    return {
      async json() {
        return {
          sidecars: [
            { sidecarId: 'swarm/swarm_board', webPort: 45123, baseUrl: 'http://127.0.0.1:45123/' }
          ]
        };
      }
    };
  };

  const resHttps = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    lsPort: 44321,
    lsUseHttps: true,
    lsCsrfToken: 'tok-https',
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(resHttps.sidecarFound, true);
  assert.equal(seenUrls[0], 'https://127.0.0.1:44321/exa.language_server_pb.LanguageServerService/GetSidecars');

  const resHttp = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    lsPort: 44322,
    lsUseHttps: false,
    lsCsrfToken: 'tok-http',
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(resHttp.sidecarFound, true);
  assert.equal(seenUrls[1], 'http://127.0.0.1:44322/exa.language_server_pb.LanguageServerService/GetSidecars');

  const resSenderHttps = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
    senderUrl: 'https://127.0.0.1:44323/jetski',
    lsCsrfToken: 'tok-sender',
    customSchemeModule: null,
    fetchFn: makeFetch()
  });
  assert.equal(resSenderHttps.sidecarFound, true);
  assert.equal(seenUrls[2], 'https://127.0.0.1:44323/exa.language_server_pb.LanguageServerService/GetSidecars');
});

test('R12-12: agent-collab-hub uses unique selectedAgentId, full event status signatures, and deduplicated active agent counts', () => {
  const collabSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
  const doc = createMinimalDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const widgetIds = [
    'ctx-collab-count-pill',
    'ctx-collab-summary-strip',
    'ctx-collab-empty',
    'ctx-collab-workspace',
    'ctx-collab-topology-list',
    'ctx-collab-swimlane',
    'ctx-collab-tasks',
    'ctx-collab-receipt-stream',
    'ctx-collab-receipt-detail'
  ];
  const widgetMap = new Map();
  for (const wid of widgetIds) {
    const node = doc.createElement('div');
    node.id = wid;
    doc.body.appendChild(node);
    widgetMap.set(wid, node);
  }

  const sandbox = {
    window: {},
    document: doc,
    globalThis: {},
    state: { collabSelectedAgent: null, collabSelectedReceiptId: null },
    el: (id) => widgetMap.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    currentPanelLanguage: 'zh-CN',
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Math,
    Boolean,
    RegExp
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(collabSrc, sandbox);

  const sampleData = {
    agentCollabHub: {
      mainAgent: {
        title: 'Coordinator',
        status: 'running',
        totalTokens: 50000,
        inputTokens: 30000,
        cacheReadTokens: 15000,
        outputTokens: 5000,
        callCount: 6,
        turnCount: 3
      },
      subagents: [
        {
          childCid: 'cid-worker-1',
          role: 'worker',
          title: 'Worker Alpha',
          status: 'running',
          totalTokens: 12000,
          inputTokens: 7000,
          cacheReadTokens: 3000,
          outputTokens: 2000,
          callCount: 3,
          turnCount: 1
        },
        {
          childCid: 'cid-worker-2',
          role: 'worker',
          title: 'Worker Beta',
          status: 'running',
          totalTokens: 24000,
          inputTokens: 14000,
          cacheReadTokens: 6000,
          outputTokens: 4000,
          callCount: 5,
          turnCount: 2
        },
        {
          role: 'reviewer',
          title: 'Reviewer One',
          status: 'completed',
          totalTokens: 3000,
          callCount: 1
        },
        {
          role: 'reviewer',
          title: 'Reviewer Two',
          status: 'completed',
          totalTokens: 4000,
          callCount: 1
        }
      ],
      collaborationTimeline: [
        { stepIndex: 1, kind: 'delegate', role: 'worker', childCid: 'cid-worker-1', status: 'running', detail: 'Alpha task' },
        { stepIndex: 2, kind: 'delegate', role: 'worker', childCid: 'cid-worker-2', status: 'running', detail: 'Beta task' },
        { stepIndex: 3, kind: 'report', role: 'worker', childCid: 'cid-worker-1', status: 'completed', detail: 'Final summary' }
      ],
      delegatedTasks: [
        { id: 't1', childCid: 'cid-worker-1', role: 'worker', type: 'impl', status: 'in_progress', summary: 'Alpha work' },
        { id: 't2', role: 'worker', type: 'impl', status: 'in_progress', summary: 'Shared worker pool task' },
        { id: 't3', role: 'tester', type: 'test', status: 'in_progress', summary: 'Independent tester task' },
        { id: 't4', childCid: 'cid-worker-2', role: 'worker', type: 'impl', status: 'in_progress', summary: 'Beta work' }
      ],
      interactionReceipts: [
        { id: 'rc-1', stepIndex: 1, kind: 'delegate', fromAgent: 'main', toAgent: 'worker', toAgentId: 'cid-worker-1', status: 'running', summary: 'To Alpha', detail: 'alpha-v1' },
        { id: 'rc-2', stepIndex: 2, kind: 'delegate', fromAgent: 'main', toAgent: 'worker', toAgentId: 'cid-worker-2', status: 'running', summary: 'To Beta', detail: 'beta-v1' }
      ]
    }
  };

  const ctrl = sandbox.renderAgentCollabInto(host, sampleData, { lang: 'zh-CN' });
  const statVals = host.querySelectorAll('.om-collab-stat-val').map((elNode) => elNode.textContent);
  assert.equal(statVals[0], '5');
  assert.equal(statVals[1], '4');

  const nodeCards = host.querySelectorAll('.om-collab-node');
  const nodeIds = nodeCards.map((c) => c.getAttribute('data-om-collab-node'));
  assert.equal(new Set(nodeIds).size, 5);
  assert.ok(nodeIds.includes('cid-worker-1'));
  assert.ok(nodeIds.includes('cid-worker-2'));

  const secondWorkerCard = host.querySelector('[data-om-collab-node="cid-worker-2"]');
  assert.ok(secondWorkerCard);
  secondWorkerCard.click();

  assert.equal(ctrl.getState().selectedAgentId, 'cid-worker-2');
  const selectedNodes = host.querySelectorAll('.om-collab-node').filter((n) => n.classList.contains('is-selected'));
  assert.equal(selectedNodes.length, 1);
  assert.equal(selectedNodes[0].getAttribute('data-om-collab-node'), 'cid-worker-2');
  const inspectorEl = host.querySelector('[data-om-collab-inspector="cid-worker-2"]');
  assert.ok(inspectorEl);
  assert.ok(inspectorEl.textContent.includes('Worker Beta'));

  const swimlaneEl = host.querySelector('[data-om-collab-swimlane="true"]');
  assert.ok(swimlaneEl.textContent.includes('Beta task'));
  assert.equal(swimlaneEl.textContent.includes('Alpha task'), false);

  const tasksEl = host.querySelector('[data-om-collab-tasks="true"]');
  assert.ok(tasksEl.textContent.includes('Beta work'));
  assert.equal(tasksEl.textContent.includes('Alpha work'), false);

  const eventsEl = host.querySelector('[data-om-collab-events="true"]');
  assert.ok(eventsEl.textContent.includes('To Beta'));
  assert.equal(eventsEl.textContent.includes('To Alpha'), false);

  const renderCountBeforeSame = ctrl.getState().renderCount;
  ctrl.update(JSON.parse(JSON.stringify(sampleData)), { lang: 'zh-CN' });
  assert.equal(ctrl.getState().renderCount, renderCountBeforeSame);

  const midEventMutated = JSON.parse(JSON.stringify(sampleData));
  midEventMutated.agentCollabHub.collaborationTimeline[0].status = 'completed';
  ctrl.update(midEventMutated, { lang: 'zh-CN' });
  assert.equal(ctrl.getState().renderCount, renderCountBeforeSame + 1);

  const midReceiptMutated = JSON.parse(JSON.stringify(midEventMutated));
  midReceiptMutated.agentCollabHub.interactionReceipts[0].detail = 'alpha-v2-updated';
  ctrl.update(midReceiptMutated, { lang: 'zh-CN' });
  assert.equal(ctrl.getState().renderCount, renderCountBeforeSame + 2);

  const midTaskMutated = JSON.parse(JSON.stringify(midReceiptMutated));
  midTaskMutated.agentCollabHub.delegatedTasks[0].summary = 'Alpha work revised';
  ctrl.update(midTaskMutated, { lang: 'zh-CN' });
  assert.equal(ctrl.getState().renderCount, renderCountBeforeSame + 3);

  sandbox.renderAgentCollabHubWidget(sampleData);
  const stripText = widgetMap.get('ctx-collab-summary-strip').textContent;
  assert.ok(stripText.includes('session.collab.agentsActive4'));
  const widgetCards = widgetMap.get('ctx-collab-topology-list').querySelectorAll('.ctx-collab-node-card');
  const widgetSecond = widgetCards.find((c) => c.getAttribute('data-collab-agent') === 'cid-worker-2');
  assert.ok(widgetSecond);
  widgetSecond.click();
  assert.equal(sandbox.state.collabSelectedAgent, 'cid-worker-2');
  const widgetSelected = widgetMap.get('ctx-collab-topology-list').querySelectorAll('.ctx-collab-node-card').filter((c) => c.classList.contains('is-selected'));
  assert.equal(widgetSelected.length, 1);
  assert.equal(widgetSelected[0].getAttribute('data-collab-agent'), 'cid-worker-2');
});
