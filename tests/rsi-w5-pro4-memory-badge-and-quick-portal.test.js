'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const starBadgeUi = require('../src/renderer/star-founder-badge.js');
const portalMod = require('../src/renderer/quick-issue-pr-portal.js');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createInteractiveMiniDom() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    elementsById: new Map(),
    documentElement: null,
    head: null,
    body: null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(type, extra = {}) {
      let defaultPrevented = false;
      const ev = {
        type,
        target: extra.target || doc.activeElement || doc.body,
        defaultPrevented: false,
        stopPropagation() {},
        preventDefault() {
          defaultPrevented = true;
          ev.defaultPrevented = true;
        },
        ...extra
      };
      for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
      return !defaultPrevented;
    },
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const listeners = new Map();
      const el = {
        nodeType: 1,
        tagName: String(tag || 'DIV').toUpperCase(),
        ownerDocument: doc,
        parentElement: null,
        children: [],
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        placeholder: '',
        title: '',
        type: '',
        style: {},
        _textContent: '',
        get isConnected() {
          let cur = el;
          while (cur) {
            if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        focus() { doc.activeElement = el; },
        select() {},
        scrollIntoView() {},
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
        get innerHTML() { return el._innerHTML || ''; },
        set innerHTML(v) {
          el._innerHTML = String(v ?? '');
          el.children = [];
          el._textContent = '';
        },
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        setAttribute(k, v) {
          attrs.set(String(k), String(v));
          if (k === 'id' && v) doc.elementsById.set(String(v), el);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        hasAttribute(k) { return attrs.has(String(k)); },
        removeAttribute(k) { attrs.delete(String(k)); },
        contains(other) {
          let cur = other;
          while (cur) {
            if (cur === el) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        matches(sel) {
          return String(sel || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .some((s) => {
              if (s.startsWith('#')) return el.id === s.slice(1);
              if (s.startsWith('.')) return s.split('.').filter(Boolean).every((c) => el.classList.contains(c));
              const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
              if (attrMatch) return el.getAttribute(attrMatch[1]) === attrMatch[2];
              if (s === 'input.ag-star-input') return el.tagName === 'INPUT' && el.classList.contains('ag-star-input');
              if (/^[a-zA-Z]+$/.test(s)) return el.tagName === s.toUpperCase();
              return false;
            });
        },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          el.children.push(child);
          return child;
        },
        insertBefore(child, ref) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          const idx = ref ? el.children.indexOf(ref) : -1;
          if (idx >= 0) el.children.splice(idx, 0, child);
          else el.children.push(child);
          return child;
        },
        replaceChildren(...nodes) {
          for (const c of el.children) c.parentElement = null;
          el.children = [];
          el._textContent = '';
          for (const n of nodes) el.appendChild(n);
        },
        remove() {
          if (!el.parentElement) return;
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        },
        addEventListener(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
          const list = listeners.get(ev);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
        dispatchEvent(type, extra = {}) {
          let stopped = false;
          let defaultPrevented = false;
          const ev = {
            type,
            target: extra.target || el,
            defaultPrevented: false,
            stopPropagation() { stopped = true; },
            preventDefault() {
              defaultPrevented = true;
              ev.defaultPrevented = true;
            },
            ...extra
          };
          for (const fn of (listeners.get(type) || []).slice()) fn(ev);
          if (!stopped && extra.bubbles) {
            let p = el.parentElement;
            while (p && !stopped) {
              for (const fn of (p._getListeners?.(type) || []).slice()) fn(ev);
              p = p.parentElement;
            }
            if (!stopped) {
              for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
            }
          }
          return !defaultPrevented;
        },
        _getListeners(type) {
          return listeners.get(type) || [];
        },
        click() {
          if (el.disabled) return;
          el.dispatchEvent('click', { target: el, bubbles: true });
        },
        querySelectorAll(sel) {
          const all = [];
          const walk = (n) => {
            for (const c of n.children || []) {
              all.push(c);
              walk(c);
            }
          };
          walk(el);
          const groups = String(sel || '').split(',').map((g) => g.trim()).filter(Boolean);
          return all.filter((node) => groups.some((g) => {
            const parts = g.split(/\s+/).filter(Boolean);
            if (!parts.length) return false;
            if (!node.matches(parts[parts.length - 1])) return false;
            let idx = parts.length - 2;
            let cur = node.parentElement;
            while (cur && idx >= 0) {
              if (cur.matches(parts[idx])) idx -= 1;
              cur = cur.parentElement;
            }
            return idx < 0;
          }));
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        }
      };
      return el;
    },
    createElementNS(_ns, tag) { return doc.createElement(tag); },
    getElementById(id) { return doc.elementsById.get(id) || null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; }
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('R5-07: project-memory preserves live textarea draft and selection across setLang/render, and drops stale slow read responses via opEpoch', t => {
  const browser = [
    process.env.AG_CM_TEST_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find((p) => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-r5-07-memory-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3 }));
  const file = path.join(tmp, 'r5-07.html');
  const html = '<section id="env"></section><div data-testid="settings-sidebar"><button data-testid="settings-nav-item-General">General</button></div><section id="agent-permissions"></section>';

  const driver = async function () {
    const q = (s) => document.querySelector(s);
    const assert = (v, k) => { if (!v) throw new Error(k); };
    const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
    const defer = () => {
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      return { promise, resolve };
    };

    const dicts = {
      en: {
        'projMem.title': 'Project memory',
        'projMem.save': 'Save',
        'projMem.cancel': 'Cancel',
        'projMem.edit': 'Edit',
        'projMem.delete': 'Delete',
        'projMem.confirmDelete': 'Confirm deletion',
        'projMem.manage': 'Manage memory',
        'projMem.autoOn': 'Automatic memory is on'
      },
      'zh-CN': {
        'projMem.title': '项目记忆',
        'projMem.save': '保存草稿',
        'projMem.cancel': '取消编辑',
        'projMem.edit': '编辑',
        'projMem.delete': '删除',
        'projMem.confirmDelete': '确认删除',
        'projMem.manage': '管理记忆',
        'projMem.autoOn': '自动记忆已开启'
      }
    };

    let lang = 'en';
    let enabled = true;
    let slowSettingRead = null;
    let slowEnvRead = null;
    let readCounter = 0;
    const notes = [
      { id: 'note-1', source: 'agent', day: '2026-12-20', at: 20, title: 'Primary note', text: 'Original primary content' },
      { id: 'note-2', source: 'agent', day: '2026-12-19', at: 10, title: 'Secondary note', text: 'Secondary content' }
    ];

    const controller = createProjectMemory({
      language: () => lang,
      dateLocale: () => (lang === 'zh-CN' ? 'zh-CN' : 'en-US'),
      t: (k) => (dicts[lang] && dicts[lang][k]) || PROJECT_MEMORY_FALLBACK_COPY[k] || k,
      isPluginMode: () => false,
      conversation: () => 'conv-r507',
      openSettings() {},
      request: async (r) => {
        if (r.action === 'read') {
          readCounter += 1;
          if (slowSettingRead && slowSettingRead.armed) {
            slowSettingRead.armed = false;
            return await slowSettingRead.deferred.promise;
          }
          if (slowEnvRead && slowEnvRead.armed) {
            slowEnvRead.armed = false;
            return await slowEnvRead.deferred.promise;
          }
        }
        if (r.action === 'toggle') {
          enabled = Boolean(r.enabled);
        }
        if (r.action === 'edit') {
          const target = notes.find((n) => n.id === r.id);
          assert(target && target.text === r.previous, 'previous content must match original text');
          target.text = r.text;
        }
        if (r.action === 'delete') {
          const idx = notes.findIndex((n) => n.id === r.id);
          if (idx >= 0) notes.splice(idx, 1);
        }
        return {
          ok: true,
          enabled,
          project: 'DemoRepo',
          workspacePath: '/tmp/demo-repo',
          notes: enabled ? notes.map((n) => ({ ...n })) : []
        };
      }
    });

    await tick(30);
    const manageBtn = [...q('#ag-ws-memory-setting').querySelectorAll('button')].find((b) => b.textContent === 'Manage memory');
    assert(manageBtn, 'manage button present');
    manageBtn.click();
    await tick(30);

    const detailBtn = (label) => [...document.querySelectorAll('.ag-ws-detail button')].find((b) => b.textContent === label);
    detailBtn('Edit').click();
    const textareaBefore = q('.ag-ws-detail textarea');
    assert(textareaBefore, 'textarea rendered on edit');
    textareaBefore.value = 'Unsaved critical user draft 12345';
    textareaBefore.focus();
    textareaBefore.setSelectionRange(8, 16);

    lang = 'zh-CN';
    controller.setLang();
    await tick(20);

    const textareaAfterLang = q('.ag-ws-detail textarea');
    assert(textareaAfterLang === textareaBefore, 'setLang must not recreate textarea via detail.replaceChildren');
    assert(textareaAfterLang.value === 'Unsaved critical user draft 12345', 'unsaved draft must survive setLang');
    assert(textareaAfterLang.selectionStart === 8 && textareaAfterLang.selectionEnd === 16, 'caret selection must survive setLang');
    assert(document.activeElement === textareaBefore, 'textarea focus must survive setLang');
    assert(q('dialog header h3').textContent === '项目记忆', 'outer modal title updated in place');
    assert(detailBtn('保存草稿') && detailBtn('取消编辑'), 'edit action labels updated in place');

    controller.setLang();
    await tick(20);
    assert(q('.ag-ws-detail textarea') === textareaBefore, 'repeated setLang must keep same textarea');
    assert(textareaBefore.value === 'Unsaved critical user draft 12345', 'repeated setLang must preserve draft');

    const sameNoteLink = document.querySelector('[data-note-id="note-1"]');
    sameNoteLink.click();
    await tick(15);
    assert(q('.ag-ws-detail textarea') === textareaBefore, 'clicking same note must not destroy active edit draft');

    const otherNoteLink = document.querySelector('[data-note-id="note-2"]');
    otherNoteLink.click();
    await tick(15);
    assert(!q('.ag-ws-detail textarea'), 'switching to another note exits edit mode');
    assert(q('.ag-ws-note-body').textContent.includes('Secondary content'), 'other note body rendered');

    detailBtn('删除').click();
    lang = 'en';
    controller.setLang();
    await tick(15);
    assert(detailBtn('Confirm deletion') && detailBtn('Cancel'), 'delete confirmation survives setLang with updated labels');
    detailBtn('Cancel').click();
    await tick(15);
    assert(detailBtn('Edit') && detailBtn('Delete'), 'cancel exits delete mode');

    detailBtn('Edit').click();
    const ta2 = q('.ag-ws-detail textarea');
    ta2.value = 'Saved secondary update';
    detailBtn('Save').click();
    await tick(30);
    assert(!q('.ag-ws-detail textarea'), 'save exits edit mode');
    assert(q('.ag-ws-note-body').textContent.includes('Saved secondary update'), 'saved content displayed');

    q('dialog header button').click();
    await tick(20);

    const settingToggle = q('#ag-ws-memory-setting input[type="checkbox"]');
    assert(settingToggle && settingToggle.checked === true, 'setting toggle initially enabled');

    slowSettingRead = { armed: true, deferred: defer() };
    lang = 'zh-CN';
    controller.setLang();
    await tick(15);

    settingToggle.checked = false;
    settingToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(25);
    assert(enabled === false && settingToggle.checked === false, 'fast toggle updated setting switch to false');

    slowSettingRead.deferred.resolve({
      ok: true,
      enabled: true,
      project: 'DemoRepo',
      workspacePath: '/tmp/demo-repo',
      notes: []
    });
    await tick(25);
    assert(settingToggle.checked === false, 'stale slow read must not revert setting switch back to true');

    slowEnvRead = { armed: true, deferred: defer() };
    document.dispatchEvent(new CustomEvent('ag-conversation-environment', {
      detail: { container: q('#env'), conversation: 'conv-r507', close() {} }
    }));
    await tick(15);

    const envToggle = q('#env input[type="checkbox"]');
    assert(envToggle, 'env toggle mounted');
    envToggle.disabled = false;
    envToggle.checked = true;
    envToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(25);
    assert(enabled === true && envToggle.checked === true, 'env fast toggle enabled memory');

    slowEnvRead.deferred.resolve({
      ok: true,
      enabled: false,
      project: 'DemoRepo',
      workspacePath: '/tmp/demo-repo',
      notes: []
    });
    await tick(25);
    assert(envToggle.checked === true, 'stale slow read must not revert environment switch back to false');

    controller.dispose();
    assert(readCounter >= 2, 'read requests observed');
  };

  const ui = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/project-memory.js'), 'utf8');
  fs.writeFileSync(
    file,
    html + '<script>' + ui + '\n;(' + driver.toString() + ')().then(()=>document.body.textContent="R5_07_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>'
  );
  const run = spawnSync(
    browser,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=5000', '--dump-dom', require('node:url').pathToFileURL(file).href],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 }
  );
  assert.match(run.stdout || '', /<body>R5_07_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-1200));
});

test('R5-08A: quick-issue-pr-portal blocks stale refreshStatus responses after disconnect, token clear, auth completion, and out-of-order probes', async () => {
  const doc = createInteractiveMiniDom();
  const statusQueue = [];

  const ctrl = portalMod.createQuickSubmitModalController({
    document: doc,
    getStatus: () => {
      const d = createDeferred();
      statusQueue.push(d);
      return d.promise;
    },
    disconnectAuth: async () => ({ ok: true }),
    clearSavedToken: async () => ({ ok: true }),
    startBrowserAuth: async () => ({
      ok: true,
      sessionId: 'sess-fresh',
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
      intervalSec: 60,
      openedInBrowser: true
    }),
    pollBrowserAuth: async () => ({
      status: 'authorized',
      login: 'fresh-dev',
      engine: 'device-flow'
    }),
    openExternal: async () => ({ ok: true }),
    copyText: async () => true
  });

  ctrl.open('issue');
  assert.equal(statusQueue.length, 1);
  const staleAfterDisconnect = statusQueue.shift();

  await ctrl.disconnectGithubAuth();
  staleAfterDisconnect.resolve({
    ok: true,
    oauthAuthenticated: true,
    oauthLogin: 'zombie-user',
    hasSavedToken: true,
    connectedLogin: 'zombie-user',
    authSource: 'oauth-browser'
  });
  await new Promise((r) => setTimeout(r, 10));

  let st = ctrl.getState();
  assert.equal(st.capability.oauthAuthenticated, false);
  assert.equal(st.capability.hasSavedToken, false);
  assert.equal(st.capability.connectedLogin, '');
  assert.equal(st.checkingStatus, false);

  const slowBeforeTokenClearPromise = ctrl.refreshStatus(true);
  assert.equal(statusQueue.length, 1);
  const staleAfterTokenClear = statusQueue.shift();

  const modal = ctrl.getModalElement();
  const clearBtn = modal.querySelector('[data-testid="acv-submit-token-clear"]');
  clearBtn.hidden = false;
  clearBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  staleAfterTokenClear.resolve({
    ok: true,
    hasSavedToken: true,
    oauthAuthenticated: false,
    authSource: 'token'
  });
  await slowBeforeTokenClearPromise;

  st = ctrl.getState();
  assert.equal(st.capability.hasSavedToken, false);
  assert.equal(st.checkingStatus, false);

  const slowBeforeAuthPromise = ctrl.refreshStatus(true);
  assert.equal(statusQueue.length, 1);
  const staleBeforeAuth = statusQueue.shift();

  await ctrl.startBrowserAuthFlow();
  await ctrl.pollBrowserAuthOnce();

  staleBeforeAuth.resolve({
    ok: true,
    oauthAuthenticated: false,
    oauthLogin: '',
    hasSavedToken: false,
    connectedLogin: ''
  });
  await slowBeforeAuthPromise;

  st = ctrl.getState();
  assert.equal(st.capability.oauthAuthenticated, true);
  assert.equal(st.capability.oauthLogin, 'fresh-dev');
  assert.equal(st.capability.hasSavedToken, true);

  const p1 = ctrl.refreshStatus(true);
  const p2 = ctrl.refreshStatus(true);
  assert.equal(statusQueue.length, 2);
  const req1 = statusQueue.shift();
  const req2 = statusQueue.shift();

  req2.resolve({
    ok: true,
    oauthAuthenticated: false,
    oauthLogin: '',
    hasSavedToken: false,
    connectedLogin: ''
  });
  await p2;

  req1.resolve({
    ok: true,
    oauthAuthenticated: true,
    oauthLogin: 'older-probe',
    hasSavedToken: true,
    connectedLogin: 'older-probe'
  });
  await p1;

  st = ctrl.getState();
  assert.equal(st.capability.oauthAuthenticated, false);
  assert.equal(st.capability.connectedLogin, '');

  ctrl.dispose();
});

test('R5-08A: quick-issue-pr-portal remembers trigger focus, restores focus on close, and traps Tab / Shift+Tab focus loop', () => {
  const doc = createInteractiveMiniDom();
  const triggerBtn = doc.createElement('button');
  triggerBtn.id = 'external-trigger-btn';
  doc.body.appendChild(triggerBtn);
  triggerBtn.focus();
  assert.equal(doc.activeElement, triggerBtn);

  const ctrl = portalMod.createQuickSubmitModalController({ document: doc });
  ctrl.open('issue');

  const modal = ctrl.getModalElement();
  const closeBtn = modal.querySelector('[data-testid="acv-quick-submit-close"]');
  const issueTitleInput = modal.querySelector('[data-testid="acv-issue-title-input"]');
  const issueXBtn = modal.querySelector('[data-testid="acv-issue-x-channel-btn"]');

  assert.equal(doc.activeElement, issueTitleInput);

  issueXBtn.focus();
  const tabForwardAllowed = doc.dispatchEvent('keydown', { key: 'Tab', shiftKey: false });
  assert.equal(tabForwardAllowed, false);
  assert.equal(doc.activeElement, closeBtn);

  closeBtn.focus();
  const tabBackwardAllowed = doc.dispatchEvent('keydown', { key: 'Tab', shiftKey: true });
  assert.equal(tabBackwardAllowed, false);
  assert.equal(doc.activeElement, issueXBtn);

  triggerBtn.focus();
  const tabFromOutsideAllowed = doc.dispatchEvent('keydown', { key: 'Tab', shiftKey: false });
  assert.equal(tabFromOutsideAllowed, false);
  assert.equal(doc.activeElement, closeBtn);

  doc.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(ctrl.isOpen(), false);
  assert.equal(doc.activeElement, triggerBtn);

  ctrl.dispose();
});

test('R5-08B: star-founder-badge syncs aria-expanded, closes on Escape with focus return, sets progressbar/input ARIA, and strips @ or GitHub URL on verify', () => {
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('octocat'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('  @octocat  '), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('@@Octo-Cat'), 'Octo-Cat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('https://github.com/octocat'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('https://github.com/octocat/'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('http://www.github.com/octocat?tab=stars'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('github.com/octocat#readme'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('https://github.com/@octocat/repo'), 'octocat');
  assert.equal(starBadgeUi.sanitizeGithubUsernameInput('https://github.com/'), '');

  const doc = createInteractiveMiniDom();
  const shadow = doc.createElement('div');
  const panel = doc.createElement('section');
  panel.id = 'panel';
  const hdr = doc.createElement('div');
  hdr.className = 'panel-header-bar';
  const actions = doc.createElement('div');
  actions.className = 'panel-header-actions';
  const ghBtn = doc.createElement('button');
  ghBtn.id = 'btn-github-repo';
  actions.appendChild(ghBtn);
  hdr.appendChild(actions);
  panel.appendChild(hdr);
  shadow.appendChild(panel);
  doc.body.appendChild(shadow);
  shadow.getElementById = (id) => doc.getElementById(id);

  const verifiedUsernames = [];
  const ctrl = starBadgeUi.createStarBadgePanelController({
    document: doc,
    shadow,
    initialBadge: { cachedStars: 2500, cachedAt: Date.now() },
    onVerify: (p) => { verifiedUsernames.push(p.username); }
  });

  ctrl.render({ cachedStars: 2500, cachedAt: Date.now() });
  const claimBtn = panel.querySelector('[data-testid="ag-star-corner-claim-btn"]');
  const inlineBar = doc.getElementById('ag-star-inline-bar');
  assert.ok(claimBtn && inlineBar);
  assert.equal(claimBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(claimBtn.getAttribute('aria-controls'), 'ag-star-inline-bar');

  claimBtn.click();
  assert.equal(inlineBar.hidden, false);
  assert.equal(claimBtn.getAttribute('aria-expanded'), 'true');

  const progressBar = inlineBar.querySelector('.ag-star-progress-track');
  assert.ok(progressBar);
  assert.equal(progressBar.getAttribute('role'), 'progressbar');
  assert.equal(progressBar.getAttribute('aria-valuemin'), '0');
  assert.equal(progressBar.getAttribute('aria-valuemax'), '100');
  assert.equal(progressBar.getAttribute('aria-valuenow'), '50');
  assert.ok(progressBar.getAttribute('aria-label'));

  const inlineInput = inlineBar.querySelector('[data-testid="ag-star-inline-username"]');
  const inlineVerify = inlineBar.querySelector('[data-testid="ag-star-inline-verify"]');
  assert.ok(inlineInput && inlineVerify);
  assert.equal(inlineInput.getAttribute('aria-label'), 'GitHub Username');

  inlineInput.value = '  @alice-dev  ';
  inlineVerify.click();
  assert.equal(verifiedUsernames.at(-1), 'alice-dev');

  inlineInput.value = 'https://github.com/bob-builder/';
  inlineInput.dispatchEvent('keydown', { key: 'Enter' });
  assert.equal(verifiedUsernames.at(-1), 'bob-builder');

  inlineInput.focus();
  assert.equal(doc.activeElement, inlineInput);
  inlineInput.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(inlineBar.hidden, true);
  assert.equal(claimBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, claimBtn);

  ctrl.render({
    claimed: true,
    username: 'bob-builder',
    badgeNumber: 1200,
    tier: 'founder',
    founderThemeActive: true,
    cachedStars: 2500,
    cachedAt: Date.now()
  });
  const badgeBtn = panel.querySelector('[data-testid="ag-star-corner-badge-btn"]');
  assert.equal(badgeBtn.getAttribute('aria-expanded'), 'false');
  badgeBtn.click();
  assert.equal(badgeBtn.getAttribute('aria-expanded'), 'true');
  inlineBar.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(inlineBar.hidden, true);
  assert.equal(badgeBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, badgeBtn);

  ctrl.dispose();

  const sDoc = createInteractiveMiniDom();
  const sRoot = sDoc.createElement('div');
  const card = sDoc.createElement('div');
  card.id = 'ag-ns-star-badge-card';
  const track = sDoc.createElement('div');
  track.id = 'ag-star-progress-track';
  const uInput = sDoc.createElement('input');
  uInput.id = 'ag-star-username-input';
  const vBtn = sDoc.createElement('button');
  vBtn.id = 'ag-star-btn-verify';
  card.appendChild(track);
  card.appendChild(uInput);
  card.appendChild(vBtn);
  sRoot.appendChild(card);
  sDoc.body.appendChild(sRoot);
  sRoot.getElementById = (id) => sDoc.getElementById(id);

  let settingsVerified = '';
  starBadgeUi.initStarBadgeSettings(sRoot, {
    onVerify: (p) => { settingsVerified = p.username; }
  });
  starBadgeUi.renderStarBadgeSettings(sRoot, { claimed: false, cachedStars: 2000, cachedAt: Date.now() });
  assert.equal(track.getAttribute('role'), 'progressbar');
  assert.ok(track.getAttribute('aria-label'));
  assert.equal(uInput.getAttribute('aria-label'), 'GitHub Username');

  uInput.value = 'https://github.com/carol-coder?tab=overview';
  vBtn.click();
  assert.equal(settingsVerified, 'carol-coder');
});
