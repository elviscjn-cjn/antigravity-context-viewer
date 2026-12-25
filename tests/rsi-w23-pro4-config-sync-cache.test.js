'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const collector = require('../lib/meter-collector');
const configSync = require('../lib/meter-config-sync');
const cbsUi = require('../src/renderer/config-backup-sync-ui.js');

function makeTmpDir(prefix = 'ag-r23-pro4-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function createMinimalBundle(overrides = {}) {
  return {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    version: 1,
    exportedAt: overrides.exportedAt || '2026-12-25T08:00:00.000Z',
    appVersion: '1.1.48',
    platform: process.platform,
    includesCredentials: false,
    sections: overrides.sections || ['settings'],
    data: overrides.data || {
      settings: {
        version: '1.1.0',
        updatedAt: '2026-12-25T08:00:00.000Z',
        lastAccount: 'default',
        accounts: {},
        uiPreferences: {
          themeMode: 'light',
          panelLanguage: 'en-US'
        },
        contextPreferences: {},
        contextScopeMode: 'unified',
        contextUnifiedPreference: { mode: 'default', limitTokens: null }
      }
    }
  };
}

function matchesSimpleSelector(el, selector) {
  const s = String(selector || '').trim();
  if (!s) return false;
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) return el.classList.contains(s.slice(1));
  const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(s);
  if (attrMatch) {
    const attrName = attrMatch[1];
    const attrVal = attrMatch[2];
    if (attrVal === undefined) return el.hasAttribute(attrName);
    return el.getAttribute(attrName) === attrVal;
  }
  return el.tagName === s.toUpperCase();
}

function createHtmlMiniDom(htmlText) {
  const dispatchedEvents = [];
  const win = {
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      return true;
    }
  };

  const doc = {
    defaultView: win,
    elementsById: new Map(),
    body: null,
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const listeners = new Map();
      const el = {
        nodeType: 1,
        tagName: String(tag || 'DIV').toUpperCase(),
        ownerDocument: doc,
        parentElement: null,
        parentNode: null,
        children: [],
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        placeholder: '',
        title: '',
        type: '',
        files: [],
        style: {},
        _textContent: '',
        get id() { return attrs.get('id') || ''; },
        set id(v) {
          const prev = attrs.get('id');
          if (prev && doc.elementsById.get(prev) === el) doc.elementsById.delete(prev);
          attrs.set('id', String(v || ''));
          if (v) doc.elementsById.set(String(v), el);
        },
        get className() { return Array.from(classes).join(' '); },
        set className(v) {
          classes.clear();
          String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        classList: {
          add(...cs) { cs.forEach((c) => classes.add(c)); },
          remove(...cs) { cs.forEach((c) => classes.delete(c)); },
          contains(c) { return classes.has(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c); else classes.delete(c);
            return Boolean(force);
          }
        },
        get textContent() {
          if (!el.children.length) return el._textContent;
          return el._textContent + el.children.map((c) => c.textContent).join('');
        },
        set textContent(v) {
          el._textContent = String(v ?? '');
          el.children = [];
        },
        set innerHTML(v) {
          el.children = [];
          el._textContent = String(v || '').replace(/<[^>]+>/g, '');
        },
        get innerHTML() {
          return el._textContent;
        },
        setAttribute(k, v) {
          const key = String(k);
          const val = String(v);
          attrs.set(key, val);
          if (key === 'id' && val) doc.elementsById.set(val, el);
          if (key === 'class') el.className = val;
          if (key === 'hidden') el.hidden = true;
          if (key === 'type') el.type = val;
          if (key === 'placeholder') el.placeholder = val;
          if (key === 'title') el.title = val;
          if (key === 'value') el.value = val;
        },
        getAttribute(k) {
          const key = String(k);
          if (key === 'class') return el.className;
          return attrs.has(key) ? attrs.get(key) : null;
        },
        hasAttribute(k) {
          return attrs.has(String(k));
        },
        removeAttribute(k) {
          const key = String(k);
          attrs.delete(key);
          if (key === 'hidden') el.hidden = false;
        },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          child.parentNode = el;
          el.children.push(child);
          return child;
        },
        replaceChildren(...nodes) {
          for (const c of el.children) {
            c.parentElement = null;
            c.parentNode = null;
          }
          el.children = [];
          for (const n of nodes) el.appendChild(n);
        },
        remove() {
          if (!el.parentElement) return;
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
          el.parentNode = null;
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
          const event = ev || { type: '' };
          if (!event.target) event.target = el;
          if (!event.stopPropagation) event.stopPropagation = () => {};
          const list = listeners.get(event.type) || [];
          for (const fn of list) fn(event);
          return true;
        },
        click() {
          if (el.disabled) return;
          el.dispatchEvent({ type: 'click', target: el, stopPropagation() {} });
        },
        querySelectorAll(selector) {
          const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
          const out = [];
          const walk = (node) => {
            for (const c of node.children) {
              if (parts.some((sel) => matchesSimpleSelector(c, sel))) out.push(c);
              walk(c);
            }
          };
          walk(el);
          return out;
        },
        querySelector(selector) {
          return el.querySelectorAll(selector)[0] || null;
        },
        getElementById(id) {
          const hit = doc.elementsById.get(String(id));
          if (!hit) return null;
          let cur = hit;
          while (cur) {
            if (cur === el) return hit;
            cur = cur.parentElement;
          }
          return null;
        }
      };
      return el;
    },
    getElementById(id) {
      return doc.elementsById.get(String(id)) || null;
    }
  };

  const root = doc.createElement('div');
  doc.body = root;
  const voidTags = new Set(['input', 'br', 'hr', 'img', 'path', 'line', 'circle', 'rect', 'polyline', 'polygon']);
  const tokenRe = /<(\/?)([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
  const stack = [root];
  let match;
  while ((match = tokenRe.exec(String(htmlText || ''))) !== null) {
    if (match[4] !== undefined) {
      const top = stack[stack.length - 1];
      if (top) top._textContent += match[4];
      continue;
    }
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrStr = match[3] || '';
    const selfClose = /\/\s*$/.test(attrStr) || voidTags.has(tag);
    if (isClose) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = doc.createElement(tag);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const k = am[1];
      const v = am[2] === undefined ? '' : am[2];
      if (k === '/') continue;
      el.setAttribute(k, v);
    }
    stack[stack.length - 1].appendChild(el);
    if (!selfClose) stack.push(el);
  }

  return { doc, root, win, dispatchedEvents };
}

test('R23-08 (1a): Gist truncated=true 拉取 raw_url 时不附带 Authorization 头并完整导入配置', async () => {
  const stateDir = makeTmpDir('ag-r23-gist-ok-');
  try {
    const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
    writeJson(settingsPath, { uiPreferences: { themeMode: 'dark', panelLanguage: 'zh-CN' } });

    const gistId = 'a1b2c3d4e5f6a1b2c3d4';
    const rawUrl = `https://gist.githubusercontent.com/elvis/a1b2c3d4e5f6a1b2c3d4/raw/deadbeef1234/${configSync.SYNC_BACKUP_FILENAME}`;
    const fullBundle = createMinimalBundle({
      exportedAt: '2026-12-25T09:10:00.000Z',
      data: {
        settings: {
          version: '1.1.0',
          updatedAt: '2026-12-25T09:10:00.000Z',
          lastAccount: 'default',
          accounts: {},
          uiPreferences: {
            themeMode: 'light',
            panelLanguage: 'ja-JP',
            marker: 'from-complete-raw-url'
          },
          contextPreferences: {},
          contextScopeMode: 'unified',
          contextUnifiedPreference: { mode: 'default', limitTokens: null }
        }
      }
    });
    const fullJson = JSON.stringify(fullBundle, null, 2);
    const truncatedHalfJson = fullJson.slice(0, Math.floor(fullJson.length / 2));

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId,
      gistToken: 'ghp_truncatedRawTestSecret123456'
    }, { stateDir, settingsPath });

    const requests = [];
    const transport = async (req) => {
      requests.push(req);
      if (req.url === `https://api.github.com/gists/${gistId}`) {
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            id: gistId,
            public: false,
            updated_at: '2026-12-25T09:10:00.000Z',
            files: {
              [configSync.SYNC_BACKUP_FILENAME]: {
                filename: configSync.SYNC_BACKUP_FILENAME,
                truncated: true,
                raw_url: rawUrl,
                content: truncatedHalfJson
              }
            }
          })
        };
      }
      if (req.url === rawUrl) {
        const headerKeysLower = Object.keys(req.headers || {}).map((k) => k.toLowerCase());
        if (headerKeysLower.includes('authorization')) {
          return { status: 400, headers: {}, body: 'unexpected Authorization header on signed raw_url' };
        }
        return { status: 200, headers: { 'content-type': 'text/plain' }, body: fullJson };
      }
      return { status: 404, headers: {}, body: 'not found' };
    };

    const pullRes = await configSync.runConfigSync({ action: 'pull' }, {
      stateDir,
      settingsPath,
      transport
    });

    assert.equal(pullRes.ok, true);
    assert.equal(requests.length, 2);
    assert.ok(requests[0].headers.Authorization && requests[0].headers.Authorization.startsWith('Bearer '));
    const rawHeaderKeys = Object.keys(requests[1].headers || {}).map((k) => k.toLowerCase());
    assert.equal(rawHeaderKeys.includes('authorization'), false);
    assert.equal(requests[1].url, rawUrl);

    const diskSettings = readJson(settingsPath);
    assert.equal(diskSettings.uiPreferences.marker, 'from-complete-raw-url');
    assert.equal(diskSettings.uiPreferences.panelLanguage, 'ja-JP');
  } finally {
    rmDirSafe(stateDir);
  }
});

test('R23-08 (1b): Gist truncated=true 在 raw_url 缺失、非法域名、非 HTTPS 或非 2xx 失败时返回 ERR_GIST_RAW_FETCH_FAILED 且不回退残缺内容', async () => {
  const stateDir = makeTmpDir('ag-r23-gist-fail-');
  try {
    const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
    writeJson(settingsPath, { uiPreferences: { themeMode: 'dark', keepIntact: true } });

    const gistId = 'b1b2c3d4e5f6b1b2c3d4';
    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId,
      gistToken: 'ghp_truncatedFailSecret123456'
    }, { stateDir, settingsPath });

    const invalidCases = [
      { label: 'missing-raw-url', raw_url: '', expectRawHit: false },
      { label: 'http-downgrade', raw_url: 'http://gist.githubusercontent.com/u/g/raw/f.json', expectRawHit: false },
      { label: 'evil-domain', raw_url: 'https://evil.example.com/u/g/raw/f.json', expectRawHit: false },
      { label: 'embedded-creds', raw_url: 'https://user:pass@gist.githubusercontent.com/u/g/raw/f.json', expectRawHit: false },
      { label: 'http-503', raw_url: 'https://gist.githubusercontent.com/u/g/raw/rev1/f.json', expectRawHit: true, rawStatus: 503 },
      { label: 'http-403', raw_url: 'https://raw.githubusercontent.com/u/g/raw/rev2/f.json', expectRawHit: true, rawStatus: 403 },
      { label: 'network-throw', raw_url: 'https://gist.githubusercontent.com/u/g/raw/rev3/f.json', expectRawHit: true, rawThrow: true }
    ];

    for (const item of invalidCases) {
      const requestedUrls = [];
      const transport = async (req) => {
        requestedUrls.push(req.url);
        if (req.url === `https://api.github.com/gists/${gistId}`) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              id: gistId,
              public: false,
              files: {
                [configSync.SYNC_BACKUP_FILENAME]: {
                  filename: configSync.SYNC_BACKUP_FILENAME,
                  truncated: true,
                  raw_url: item.raw_url,
                  content: '{"schema":"ag-config-backup/v1","data":{"settings":'
                }
              }
            })
          };
        }
        if (item.rawThrow) {
          throw new Error('simulated raw_url reset');
        }
        return { status: item.rawStatus || 500, headers: {}, body: 'upstream error' };
      };

      const res = await configSync.runConfigSync({ action: 'pull' }, {
        stateDir,
        settingsPath,
        transport
      });

      assert.equal(res.ok, false, `case ${item.label} must fail`);
      assert.equal(res.code, 'ERR_GIST_RAW_FETCH_FAILED', `case ${item.label} must return ERR_GIST_RAW_FETCH_FAILED`);
      assert.notEqual(res.code, 'ERR_INVALID_BUNDLE', `case ${item.label} must not pass truncated content to importer`);
      assert.equal(requestedUrls.length, item.expectRawHit ? 2 : 1, `case ${item.label} request count mismatch`);
      assert.equal(readJson(settingsPath).uiPreferences.keepIntact, true);
    }
  } finally {
    rmDirSafe(stateDir);
  }
});

test('R23-08 (1c): Gist push 远端冲突检查同样兼容 truncated=true 抓取完整内容、不带 Authorization 头并在失败时阻断覆盖', async () => {
  const stateDir = makeTmpDir('ag-r23-gist-push-');
  try {
    const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
    writeJson(settingsPath, { uiPreferences: { themeMode: 'dark' } });

    const gistId = 'c1c2c3d4e5f6c1c2c3d4';
    const rawUrl = `https://gist.githubusercontent.com/elvis/${gistId}/raw/rev999/${configSync.SYNC_BACKUP_FILENAME}`;

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId,
      gistToken: 'ghp_pushConflictSecret123456'
    }, { stateDir, settingsPath });

    const paths = configSync.resolveConfigPaths({ stateDir, settingsPath });
    configSync.mergeAndPersistSyncState(paths, { remoteUpdatedAt: '2026-12-25T08:00:00.000Z' });

    const newerRemoteBundle = createMinimalBundle({ exportedAt: '2026-12-25T10:30:00.000Z' });
    const newerJson = JSON.stringify(newerRemoteBundle, null, 2);
    let patchCalls = 0;
    const rawHeadersSeen = [];

    const conflictTransport = async (req) => {
      if (req.method === 'PATCH') {
        patchCalls += 1;
        return { status: 200, headers: {}, body: JSON.stringify({ id: gistId }) };
      }
      if (req.url === `https://api.github.com/gists/${gistId}`) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: gistId,
            updated_at: '2026-12-25T07:00:00.000Z',
            files: {
              [configSync.SYNC_BACKUP_FILENAME]: {
                filename: configSync.SYNC_BACKUP_FILENAME,
                truncated: true,
                raw_url: rawUrl,
                content: '{"schema":"ag-config-backup/v1"'
              }
            }
          })
        };
      }
      if (req.url === rawUrl) {
        rawHeadersSeen.push(req.headers || {});
        return { status: 200, headers: {}, body: newerJson };
      }
      return { status: 404, headers: {}, body: '' };
    };

    const pushConflictRes = await configSync.runConfigSync({ action: 'push' }, {
      stateDir,
      settingsPath,
      transport: conflictTransport
    });
    assert.equal(pushConflictRes.ok, false);
    assert.equal(pushConflictRes.code, 'ERR_REMOTE_NEWER');
    assert.equal(pushConflictRes.remoteExportedAt, '2026-12-25T10:30:00.000Z');
    assert.equal(patchCalls, 0);
    assert.equal(rawHeadersSeen.length, 1);
    assert.equal(
      Object.keys(rawHeadersSeen[0]).some((k) => k.toLowerCase() === 'authorization'),
      false
    );

    const failRawTransport = async (req) => {
      if (req.method === 'PATCH') {
        patchCalls += 1;
        return { status: 200, headers: {}, body: JSON.stringify({ id: gistId }) };
      }
      if (req.url === `https://api.github.com/gists/${gistId}`) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: gistId,
            files: {
              [configSync.SYNC_BACKUP_FILENAME]: {
                filename: configSync.SYNC_BACKUP_FILENAME,
                truncated: true,
                raw_url: rawUrl,
                content: '{"schema":"ag-config-backup/v1"'
              }
            }
          })
        };
      }
      return { status: 502, headers: {}, body: 'bad gateway' };
    };

    const pushRawFailRes = await configSync.runConfigSync({ action: 'push' }, {
      stateDir,
      settingsPath,
      transport: failRawTransport
    });
    assert.equal(pushRawFailRes.ok, false);
    assert.equal(pushRawFailRes.code, 'ERR_GIST_RAW_FETCH_FAILED');
    assert.equal(patchCalls, 0);

    const forcePushRes = await configSync.runConfigSync({ action: 'push', force: true }, {
      stateDir,
      settingsPath,
      transport: failRawTransport
    });
    assert.equal(forcePushRes.ok, true);
    assert.equal(patchCalls, 1);
  } finally {
    rmDirSafe(stateDir);
  }
});

test('R23-08 (2): 导入、云拉取与快照回滚后即时失效 meter-collector 内存缓存且无需重启读取最新配置', async () => {
  const stateDir = makeTmpDir('ag-r23-cache-');
  const syncFolder = makeTmpDir('ag-r23-sync-folder-');
  try {
    const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
    const sessionStatusPath = path.join(stateDir, 'session_status_v1.json');

    writeJson(settingsPath, {
      version: '1.1.0',
      updatedAt: '2026-12-25T01:00:00.000Z',
      lastAccount: 'default',
      accounts: {},
      uiPreferences: { themeMode: 'dark', panelLanguage: 'zh-CN', tag: 'v001' },
      contextPreferences: {},
      contextScopeMode: 'unified',
      contextUnifiedPreference: { mode: 'default', limitTokens: null }
    });
    writeJson(sessionStatusPath, {
      version: '1.0.0',
      updatedAt: '2026-12-25T01:00:00.000Z',
      entries: {
        'conv-alpha': 'todo'
      }
    });

    assert.equal(typeof collector.invalidateConfigCaches, 'function');
    assert.equal(collector.invalidateConfigCaches(), true);
    assert.equal(collector.invalidateConfigCaches(settingsPath), true);

    const initialSettings = collector.loadCustomPlanSettings(settingsPath);
    const initialAsync = await collector.loadCustomPlanSettingsAsync(settingsPath);
    const initialStatus = collector.loadSessionStatusStore(sessionStatusPath);
    assert.equal(initialSettings.uiPreferences.tag, 'v001');
    assert.equal(initialAsync.uiPreferences.tag, 'v001');
    assert.equal(initialStatus.map['conv-alpha']?.status, 'todo');

    const revBeforeImport = collector.getSessionSummaryHotCacheStats().configRev;
    const importBundle = createMinimalBundle({
      exportedAt: '2026-12-25T02:00:00.000Z',
      sections: ['settings', 'userMetadata'],
      data: {
        settings: {
          version: '1.1.0',
          updatedAt: '2026-12-25T02:00:00.000Z',
          lastAccount: 'default',
          accounts: {},
          uiPreferences: { themeMode: 'lite', panelLanguage: 'en-US', tag: 'v002' },
          contextPreferences: {},
          contextScopeMode: 'unified',
          contextUnifiedPreference: { mode: 'default', limitTokens: null }
        },
        userMetadata: {
          sessionStatus: {
            version: '1.0.0',
            updatedAt: '2026-12-25T02:00:00.000Z',
            entries: {
              'conv-alpha': 'completed'
            }
          }
        }
      }
    });

    const importRes = await configSync.importConfigBundleAsync(importBundle, {
      stateDir,
      settingsPath
    });
    assert.equal(importRes.ok, true);
    assert.ok(importRes.snapshotId);

    const revAfterImport = collector.getSessionSummaryHotCacheStats().configRev;
    assert.ok(revAfterImport > revBeforeImport);

    const afterImportSync = collector.loadCustomPlanSettings(settingsPath);
    const afterImportAsync = await collector.loadCustomPlanSettingsAsync(settingsPath);
    const afterImportStatus = collector.loadSessionStatusStore(sessionStatusPath);
    assert.equal(afterImportSync.uiPreferences.tag, 'v002');
    assert.equal(afterImportAsync.uiPreferences.tag, 'v002');
    assert.equal(afterImportStatus.map['conv-alpha']?.status, 'completed');

    const pullBundle = createMinimalBundle({
      exportedAt: '2026-12-25T03:00:00.000Z',
      sections: ['settings', 'userMetadata'],
      data: {
        settings: {
          version: '1.1.0',
          updatedAt: '2026-12-25T03:00:00.000Z',
          lastAccount: 'default',
          accounts: {},
          uiPreferences: { themeMode: 'dark', panelLanguage: 'ko-KR', tag: 'v003' },
          contextPreferences: {},
          contextScopeMode: 'unified',
          contextUnifiedPreference: { mode: 'default', limitTokens: null }
        },
        userMetadata: {
          sessionStatus: {
            version: '1.0.0',
            updatedAt: '2026-12-25T03:00:00.000Z',
            entries: {
              'conv-alpha': 'in_progress'
            }
          }
        }
      }
    });
    writeJson(path.join(syncFolder, configSync.SYNC_BACKUP_FILENAME), pullBundle);
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      folderPath: syncFolder
    }, { stateDir, settingsPath });

    const pullRes = await configSync.runConfigSync({ action: 'pull' }, {
      stateDir,
      settingsPath
    });
    assert.equal(pullRes.ok, true);

    const afterPullSync = collector.loadCustomPlanSettings(settingsPath);
    const afterPullAsync = await collector.loadCustomPlanSettingsAsync(settingsPath);
    const afterPullStatus = collector.loadSessionStatusStore(sessionStatusPath);
    assert.equal(afterPullSync.uiPreferences.tag, 'v003');
    assert.equal(afterPullAsync.uiPreferences.tag, 'v003');
    assert.equal(afterPullStatus.map['conv-alpha']?.status, 'in_progress');

    const restoreRes = configSync.restoreConfigSnapshot(importRes.snapshotId, {
      stateDir,
      settingsPath
    });
    assert.equal(restoreRes.ok, true);

    const afterRestoreSync = collector.loadCustomPlanSettings(settingsPath);
    const afterRestoreAsync = await collector.loadCustomPlanSettingsAsync(settingsPath);
    const afterRestoreStatus = collector.loadSessionStatusStore(sessionStatusPath);
    assert.equal(afterRestoreSync.uiPreferences.tag, 'v001');
    assert.equal(afterRestoreAsync.uiPreferences.tag, 'v001');
    assert.equal(afterRestoreStatus.map['conv-alpha']?.status, 'todo');
  } finally {
    rmDirSafe(stateDir);
    rmDirSafe(syncFolder);
  }
});

test('R23-08 (3): 口令框输入不标记 syncDirty，单次立即拉取不发多余保存请求，显式保存与真云同步字段变更仍正常工作', async () => {
  const html = cbsUi.buildConfigBackupSyncCardHtml({
    t: (k) => k
  });
  const { root, doc } = createHtmlMiniDom(html);
  const apiCalls = [];
  let remoteFolderPath = 'D:/CloudSync/Alpha';

  const ctrl = cbsUi.initConfigBackupSyncSettings(root, {
    t: (k) => k,
    lang: 'zh-CN',
    document: doc,
    autoLoad: false,
    request: async (route, body) => {
      apiCalls.push({ route, body });
      if (route === '/config-sync-status') {
        return {
          ok: true,
          config: {
            provider: 'gist',
            enabled: true,
            autoSync: false,
            includeCredentials: false,
            hasEncryptionPassphrase: false,
            folderPath: remoteFolderPath,
            gistId: '112233445566778899aa',
            hasGistToken: true,
            maskedGistToken: 'ghp_***9999',
            canReuseCommunityGithubToken: false,
            webdavUrl: '',
            webdavUsername: '',
            hasWebdavPassword: false
          },
          state: {
            lastPushAt: null,
            lastPullAt: null,
            lastError: null,
            remoteUpdatedAt: null
          }
        };
      }
      if (route === '/config-sync-save') {
        return {
          ok: true,
          config: {
            provider: body.provider || 'gist',
            enabled: true,
            autoSync: Boolean(body.autoSync),
            includeCredentials: Boolean(body.includeCredentials),
            hasEncryptionPassphrase: Boolean(body.encryptionPassphrase),
            folderPath: body.folderPath || remoteFolderPath,
            gistId: body.gistId || '112233445566778899aa',
            hasGistToken: true,
            maskedGistToken: 'ghp_***9999',
            canReuseCommunityGithubToken: false,
            webdavUrl: body.webdavUrl || '',
            webdavUsername: body.webdavUsername || '',
            hasWebdavPassword: false
          },
          state: {
            lastPushAt: null,
            lastPullAt: null,
            lastError: null,
            remoteUpdatedAt: null
          }
        };
      }
      if (route === '/config-sync-run') {
        return {
          ok: true,
          action: body.action,
          state: {
            lastPushAt: body.action === 'push' ? '2026-12-25T09:30:00.000Z' : null,
            lastPullAt: body.action === 'pull' ? '2026-12-25T09:31:00.000Z' : null,
            lastError: null,
            remoteUpdatedAt: '2026-12-25T09:31:00.000Z'
          }
        };
      }
      if (route === '/config-backup-snapshots') {
        return { ok: true, snapshots: [] };
      }
      return { ok: true };
    }
  });

  await ctrl.refresh();
  assert.equal(ctrl.getState().syncDirty, false);

  const passInp = root.getElementById('ag-cbs-inp-passphrase');
  passInp.value = 'OneTimeDecrypt#2026';
  passInp.dispatchEvent({ type: 'input', target: passInp });
  assert.equal(ctrl.getState().syncDirty, false);

  apiCalls.length = 0;
  const pullRes = await ctrl.handleRunSyncAction('pull');
  assert.equal(pullRes.ok, true);
  assert.equal(apiCalls.filter((c) => c.route === '/config-sync-save').length, 0);
  const runCalls = apiCalls.filter((c) => c.route === '/config-sync-run');
  assert.equal(runCalls.length, 1);
  assert.deepEqual(runCalls[0].body, {
    action: 'pull',
    passphrase: 'OneTimeDecrypt#2026'
  });

  remoteFolderPath = 'D:/CloudSync/RefreshedFromServer';
  await ctrl.loadSyncStatus();
  assert.equal(root.getElementById('ag-cbs-inp-folder-path').value, 'D:/CloudSync/RefreshedFromServer');
  assert.equal(passInp.value, 'OneTimeDecrypt#2026');
  assert.equal(ctrl.getState().syncDirty, false);

  apiCalls.length = 0;
  const explicitSaveRes = await ctrl.handleSaveSyncConfig();
  assert.equal(explicitSaveRes.ok, true);
  const explicitSaveCall = apiCalls.find((c) => c.route === '/config-sync-save');
  assert.ok(explicitSaveCall);
  assert.equal(explicitSaveCall.body.encryptionPassphrase, 'OneTimeDecrypt#2026');
  assert.equal(explicitSaveCall.body.passphrase, 'OneTimeDecrypt#2026');

  const gistIdInp = root.getElementById('ag-cbs-inp-gist-id');
  gistIdInp.value = 'fedcba9876543210abcd';
  gistIdInp.dispatchEvent({ type: 'input', target: gistIdInp });
  assert.equal(ctrl.getState().syncDirty, true);

  apiCalls.length = 0;
  const pushRes = await ctrl.handleRunSyncAction('push');
  assert.equal(pushRes.ok, true);
  assert.equal(apiCalls.filter((c) => c.route === '/config-sync-save').length, 1);
  assert.equal(apiCalls.filter((c) => c.route === '/config-sync-run').length, 1);
  assert.equal(apiCalls[0].route, '/config-sync-save');
  assert.equal(apiCalls[1].route, '/config-sync-run');
  assert.equal(ctrl.getState().syncDirty, false);
});
