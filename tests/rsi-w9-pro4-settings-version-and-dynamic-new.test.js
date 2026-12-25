'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const settingsUi = require('../src/renderer/context-settings-ui.js');
const {
  buildNativeSettingsPageCss,
  buildNativeSettingsPageHtml,
  buildHostAccountsPageHtml,
  buildComposerGlowPageHtml,
  initContextSettingsUI,
  renderContextSettingsUI,
  renderHostAccountsPage,
  renderComposerGlowPage,
  buildPluginSettingsSearchIndex,
  SETTING_SINCE_VERSIONS,
  normalizeSettingVersion,
  isSettingNewInCurrentVersion,
  resolveSettingSinceVersion,
  syncSettingVersionBadges,
  AGContextSettingsUI
} = settingsUi;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

function createClassList(node) {
  const tokens = () => String(node.className || '').split(/\s+/).filter(Boolean);
  const save = (set) => {
    node.className = Array.from(set).join(' ');
  };
  return {
    add(...names) {
      const set = new Set(tokens());
      for (const n of names) {
        if (n) set.add(n);
      }
      save(set);
    },
    remove(...names) {
      const set = new Set(tokens());
      for (const n of names) set.delete(n);
      save(set);
    },
    contains(name) {
      return tokens().includes(name);
    },
    toggle(name, force) {
      const set = new Set(tokens());
      const has = set.has(name);
      const next = force === undefined ? !has : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      save(set);
      return next;
    }
  };
}

function matchesSingleSelector(el, selector) {
  if (!el || el.nodeType !== 1) return false;
  const trimmed = selector.trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;

  let rest = trimmed;
  const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\^=|\*=|\$=|=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
      if (!m) return false;
      const attrName = m[1];
      const op = m[2];
      const expected = m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5]);
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (actual === null) {
        return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '^=') {
        if (!actual.startsWith(expected)) return false;
      } else if (op === '*=') {
        if (!actual.includes(expected)) return false;
      } else if (op === '$=') {
        if (!actual.endsWith(expected)) return false;
      }
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':not(')) {
      const end = rest.indexOf(')');
      if (end < 0) return false;
      const inner = rest.slice(5, end);
      if (matchesSingleSelector(el, inner)) return false;
      rest = rest.slice(end + 1);
    } else {
      return false;
    }
  }
  return true;
}

function matchesCompoundSelector(el, compound) {
  const parts = compound.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSingleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchesSingleSelector(cur, parts[i])) {
        found = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function matchesSelectorList(el, selectorList) {
  return String(selectorList || '').split(',').some((part) => matchesCompoundSelector(el, part));
}

function createHtmlDom(htmlString, options = {}) {
  const storageMap = new Map(Object.entries(options.localStorage || {}));
  const dispatchedEvents = [];
  const winListeners = new Map();

  const localStorageMock = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); },
    clear() { storageMap.clear(); }
  };

  class HtmlElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.parentElement = null;
      this.children = [];
      this.childNodes = [];
      this.attrs = new Map();
      this.dataset = {};
      this.listeners = new Map();
      this.className = '';
      this.id = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.title = '';
      this.type = '';
      this.isConnected = true;
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
        removeProperty(k) { this._props.delete(k); }
      };
      this.classList = createClassList(this);
    }
    get textContent() {
      return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    }
    set textContent(v) {
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      const str = String(v ?? '');
      if (str.length > 0) {
        this.childNodes.push({ nodeType: 3, nodeValue: str, parentNode: this, parentElement: this });
      }
    }
    get innerHTML() {
      return this._innerHTML || '';
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      if (this._innerHTML) {
        parseHtmlInto(this._innerHTML, this, this.ownerDocument);
      }
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
      if (k === 'hidden') this.hidden = true;
      if (k === 'disabled') this.disabled = true;
      if (k === 'value') this.value = val;
      if (k === 'type') this.type = val;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (k === 'class') return this.className || null;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.getAttribute(k) !== null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.remove === 'function') child.remove();
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode && typeof child.remove === 'function') child.remove();
      child.parentNode = this;
      child.parentElement = this;
      const cIdx = this.childNodes.indexOf(ref);
      if (cIdx >= 0) this.childNodes.splice(cIdx, 0, child);
      else this.childNodes.push(child);
      if (child.nodeType === 1) {
        const eIdx = this.children.indexOf(ref);
        if (eIdx >= 0) this.children.splice(eIdx, 0, child);
        else this.children.push(child);
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.children = [];
      this.childNodes = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const eIdx = this.parentNode.children.indexOf(this);
      if (eIdx >= 0) this.parentNode.children.splice(eIdx, 1);
      const cIdx = this.parentNode.childNodes.indexOf(this);
      if (cIdx >= 0) this.parentNode.childNodes.splice(cIdx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getElementById(id) {
      const target = String(id || '');
      if (!target) return null;
      if (this.id === target) return this;
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.id === target) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const eventObj = ev || {};
      eventObj.target = eventObj.target || this;
      const arr = this.listeners.get(eventObj.type) || [];
      for (const fn of arr.slice()) fn(eventObj);
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, isTrusted: true, detail: 1, preventDefault() {}, stopPropagation() {} });
    }
    focus() {}
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 120, bottom: 32, width: 120, height: 32 };
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
  }

  function parseHtmlInto(html, parent, doc) {
    const clean = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
    const stack = [parent];
    let skipUntil = null;
    let m;
    while ((m = tokenRe.exec(clean)) !== null) {
      if (m[5] !== undefined) {
        if (skipUntil) continue;
        const txt = m[5];
        if (txt) {
          const top = stack[stack.length - 1];
          top.childNodes.push({ nodeType: 3, nodeValue: txt, parentNode: top, parentElement: top });
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const rawAttrs = m[3] || '';
      const selfClose = m[4] === '/' || VOID_TAGS.has(tag);

      if (skipUntil) {
        if (isClose && tag === skipUntil) skipUntil = null;
        continue;
      }
      if (isClose) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.splice(i);
            break;
          }
        }
        continue;
      }
      if (tag === 'style' || tag === 'script') {
        if (!selfClose) skipUntil = tag;
        continue;
      }
      const el = new HtmlElement(tag, doc);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  const win = {
    localStorage: localStorageMock,
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      const arr = winListeners.get(ev.type) || [];
      for (const fn of arr.slice()) fn(ev);
      return true;
    },
    requestAnimationFrame(fn) {
      if (typeof fn === 'function') fn();
      return 1;
    },
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    }
  };

  const doc = {
    nodeType: 9,
    defaultView: win,
    documentElement: null,
    body: null,
    createElement(tag) {
      return new HtmlElement(tag, doc);
    },
    getElementById(id) {
      return doc.documentElement.getElementById(id);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    }
  };

  doc.documentElement = new HtmlElement('html', doc);
  doc.body = new HtmlElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  if (options.docMeterVersion) {
    doc.documentElement.setAttribute('data-ag-meter-version', options.docMeterVersion);
  }
  if (options.hostMeterVersion) {
    const meterHost = doc.createElement('div');
    meterHost.setAttribute('id', 'ag-context-meter');
    meterHost.setAttribute('data-meter-version', options.hostMeterVersion);
    doc.body.appendChild(meterHost);
  }

  const root = doc.createElement('div');
  root.setAttribute('id', 'test-settings-mount');
  doc.body.appendChild(root);
  parseHtmlInto(htmlString, root, doc);

  return { doc, win, root, storageMap, dispatchedEvents };
}

function simulateApplyStaticTranslations(root, langTag) {
  const nodes = root.querySelectorAll('[data-i18n]');
  for (const el of nodes) {
    const key = el.getAttribute('data-i18n');
    el.textContent = '[' + langTag + '] ' + key;
  }
}

test('normalizeSettingVersion & isSettingNewInCurrentVersion handle v-prefix and dynamic version transitions', () => {
  assert.equal(normalizeSettingVersion('v1.1.35'), '1.1.35');
  assert.equal(normalizeSettingVersion('V1.0.95 '), '1.0.95');
  assert.equal(normalizeSettingVersion('1.1.35'), '1.1.35');
  assert.equal(normalizeSettingVersion(''), '');
  assert.equal(normalizeSettingVersion(null), '');

  assert.equal(isSettingNewInCurrentVersion('1.1.35', '1.1.35'), true);
  assert.equal(isSettingNewInCurrentVersion('v1.1.35', '1.1.35'), true);
  assert.equal(isSettingNewInCurrentVersion('1.1.35', 'v1.1.35'), true);
  assert.equal(isSettingNewInCurrentVersion('1.1.35', '1.1.36'), false);
  assert.equal(isSettingNewInCurrentVersion('1.1.29', '1.1.35'), false);
  assert.equal(isSettingNewInCurrentVersion('', '1.1.35'), false);
  assert.equal(isSettingNewInCurrentVersion('1.1.35', ''), false);
});

test('AGContextSettingsUI exports syncSettingVersionBadges and authoritative mapping covers all categories', () => {
  assert.equal(typeof AGContextSettingsUI, 'object');
  assert.equal(typeof AGContextSettingsUI.syncSettingVersionBadges, 'function');
  assert.equal(AGContextSettingsUI.syncSettingVersionBadges, syncSettingVersionBadges);
  assert.equal(globalThis.AGContextSettingsUI.syncSettingVersionBadges, syncSettingVersionBadges);

  const expectedSamples = {
    'ag-ns-row-auto-check-update': '0.8.0',
    'check-auto-update': '0.8.0',
    'ag-ns-row-proxy-url': '0.8.1',
    'ag-ns-row-client-lang': '0.8.3',
    'chk-enhance-chinese-title': '0.8.3',
    'ag-ns-row-display-mode': '0.8.4',
    'row-panel-display-mode': '0.8.4',
    'ag-ac-row-autoSwitchCandidates': '0.8.8',
    'ag-ns-row-beta-channel': '0.8.9',
    'check-allow-beta-updates': '0.8.9',
    'ag-ns-row-rehydrate': '0.9.0',
    'row-palette': '0.9.0',
    'ag-ns-row-radial-orb': '0.9.1',
    'row-panel-dock-mode': '0.9.1',
    'ag-ns-row-panel-lang': '1.1.66',
    'ag-ac-row-autoSwitchRule': '0.9.3',
    'ag-ns-row-cli-icon-color': '0.9.4',
    'ag-ac-row-directBackupAccountQuotaQueryEnabled': '0.9.4',
    'ag-ns-row-topbar-usage-style': '0.9.6',
    'ag-cg-row-enabled': '0.9.9',
    'ag-cg-row-speed': '1.0.0',
    'ag-ns-row-export-session': '1.0.2',
    'ag-tfx-row-enabled': '1.0.2',
    'ag-dbg-row-enabled': '1.0.2',
    'ag-dbg-row-thinking-mode': '1.0.3',
    'ag-dbg-row-keep-in-settings': '1.0.4',
    'ag-ns-row-share-button-position': '1.0.5',
    'ag-ns-row-mode-presets': '1.0.7',
    'ag-ns-row-show-topbar-theme-switch': '1.0.9',
    'ag-ns-row-proxy-reset-direct': '1.0.15',
    'ag-ns-row-code-collapse-enabled': '1.0.16',
    'ag-ns-row-turn-branch-enabled': '1.0.17',
    'ag-tfx-row-params-toggle': '1.0.19',
    'ag-dbg-row-params-toggle': '1.0.19',
    'ag-ac-row-webhookEnabled': '1.0.21',
    'ag-ns-row-anti-silence-nudge': '1.0.37',
    'ag-ns-row-work-steps-i18n': '1.0.42',
    'ag-tfx-row-predict-backend': '1.0.52',
    'ag-ns-row-hover-cards': '1.0.64',
    'ag-ns-quota-probe': '1.0.67',
    'ag-ns-row-visual-explain': '1.0.95',
    'ag-ns-row-founder-gold-theme': '1.0.96',
    'ag-star-card-theme-row': '1.0.96',
    'ag-ns-row-cc-auto-rebind': '1.1.0',
    'ag-ns-row-question-nav-capsule-enabled': '1.1.21',
    'ag-ns-row-classic-topbar-show-quota': '1.1.22',
    'ag-cbs-row-auto-sync': '1.1.24',
    'ag-cbs-block-backup': '1.1.24',
    'ag-ns-row-update-proxy': '1.1.29',
    'update-proxy-settings-block': '1.1.29',
    'ag-ns-row-show-setting-version-tags': '1.1.35',
    'ag-dbg-row-perf-policy': '1.1.67'
  };

  for (const [key, expectedVer] of Object.entries(expectedSamples)) {
    assert.equal(resolveSettingSinceVersion(key), expectedVer, `Expected ${key} -> ${expectedVer}`);
    assert.equal(SETTING_SINCE_VERSIONS[key], expectedVer, `Expected SETTING_SINCE_VERSIONS[${key}] -> ${expectedVer}`);
  }
  assert.equal(resolveSettingSinceVersion('ag-tfx-row-future-beam-param'), '1.0.2');
  assert.equal(resolveSettingSinceVersion('ag-dbg-row-future-bg-param'), '1.0.2');
  assert.equal(resolveSettingSinceVersion('ag-cbs-block-custom-extra'), '1.1.24');
});

test('renderContextSettingsUI renders real version tags, shows dynamic New only in 1.1.35, auto-clears in 1.1.36, and survives applyStaticTranslations', () => {
  const html = buildNativeSettingsPageHtml();
  const { root } = createHtmlDom(html, { docMeterVersion: '1.1.35' });

  initContextSettingsUI(root, { onChange() {} });
  renderContextSettingsUI(root, {
    rendererVersion: '1.1.35',
    lang: 'zh-CN',
    settings: {
      panelLanguage: 'zh-CN'
    }
  });

  const newRow = root.getElementById('ag-ns-row-show-setting-version-tags');
  assert.ok(newRow, 'New setting row should exist');
  const newRowVer = newRow.querySelector('[data-ag-setting-ver="true"]');
  assert.ok(newRowVer, 'New setting row should have version tag');
  assert.equal(newRowVer.textContent, 'v1.1.35');
  assert.equal(newRowVer.parentElement.classList.contains('ag-ns-row-text'), true);

  const newBadge = newRow.querySelector('[data-ag-setting-new="true"]');
  assert.ok(newBadge, 'New setting row should render dynamic New badge in 1.1.35');
  assert.equal(newBadge.textContent, 'New');
  assert.equal(newBadge.getAttribute('aria-hidden'), 'true');
  assert.equal(newBadge.className, 'ag-setting-new-badge');

  const visualExplainRow = root.getElementById('ag-ns-row-visual-explain');
  assert.equal(visualExplainRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.95');
  assert.equal(visualExplainRow.querySelector('[data-ag-setting-new="true"]'), null);

  const updateProxyRow = root.getElementById('ag-ns-row-update-proxy');
  assert.equal(updateProxyRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.29');
  assert.equal(updateProxyRow.querySelector('[data-ag-setting-new="true"]'), null);

  const autoCheckRow = root.getElementById('ag-ns-row-auto-check-update');
  assert.equal(autoCheckRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.0');

  const allNewBadgesAt1135 = root.querySelectorAll('[data-ag-setting-new="true"]');
  assert.equal(allNewBadgesAt1135.length, 7);

  const allNativeRows = root.querySelectorAll('[id^="ag-ns-row-"], #ag-ns-quota-probe');
  for (const r of allNativeRows) {
    assert.equal(r.querySelectorAll('[data-ag-setting-ver="true"]').length, 1, `Row ${r.id} must have exactly one version tag`);
  }

  simulateApplyStaticTranslations(root, 'en');
  assert.equal(visualExplainRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.95');
  assert.equal(updateProxyRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.29');
  assert.equal(autoCheckRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.0');
  assert.equal(newRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.35');
  assert.equal(visualExplainRow.querySelector('[data-i18n="visualExplain.title"]').textContent, '[en] visualExplain.title');
  assert.equal(visualExplainRow.querySelector('[data-ag-setting-ver="true"]').hasAttribute('data-i18n'), false);

  renderContextSettingsUI(root, {
    rendererVersion: '1.1.35',
    lang: 'en',
    settings: { panelLanguage: 'en' }
  });
  assert.equal(visualExplainRow.querySelectorAll('[data-ag-setting-ver="true"]').length, 1);
  assert.equal(newRow.querySelectorAll('[data-ag-setting-new="true"]').length, 1);
  assert.equal(root.getElementById('ag-ns-title-showSettingVersionTags').textContent, 'Show introduced version tag on settings');

  renderContextSettingsUI(root, {
    rendererVersion: '1.1.36',
    lang: 'zh-CN',
    settings: { panelLanguage: 'zh-CN' }
  });
  assert.equal(newRow.querySelector('[data-ag-setting-new="true"]'), null, 'New badge must auto-disappear when upgraded to 1.1.36');
  assert.equal(root.querySelectorAll('[data-ag-setting-new="true"]').length, 0);
  assert.equal(newRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.35');
});

test('currentVersion fallback order reads explicit -> data.rendererVersion -> documentElement -> #ag-context-meter', () => {
  const html = buildNativeSettingsPageHtml();
  const env1 = createHtmlDom(html, { docMeterVersion: '1.1.29', hostMeterVersion: '1.1.21' });
  const r1 = syncSettingVersionBadges(env1.root, {});
  assert.equal(r1.currentVersion, '1.1.29');
  assert.equal(env1.root.getElementById('ag-ns-row-update-proxy').querySelector('[data-ag-setting-new="true"]').textContent, 'New');
  assert.equal(env1.root.getElementById('ag-ns-row-question-nav-capsule-enabled').querySelector('[data-ag-setting-new="true"]'), null);

  const env2 = createHtmlDom(html, { hostMeterVersion: 'v1.1.21' });
  const r2 = syncSettingVersionBadges(env2.root, {});
  assert.equal(r2.currentVersion, '1.1.21');
  assert.equal(env2.root.getElementById('ag-ns-row-question-nav-capsule-enabled').querySelector('[data-ag-setting-new="true"]').textContent, 'New');

  const r3 = syncSettingVersionBadges(env2.root, { data: { rendererVersion: 'v1.1.35' } });
  assert.equal(r3.currentVersion, '1.1.35');
  assert.equal(env2.root.getElementById('ag-ns-row-question-nav-capsule-enabled').querySelector('[data-ag-setting-new="true"]'), null);
  assert.equal(env2.root.getElementById('ag-ns-row-show-setting-version-tags').querySelector('[data-ag-setting-new="true"]').textContent, 'New');

  const r4 = syncSettingVersionBadges(env2.root, { currentVersion: '1.1.36', data: { rendererVersion: '1.1.35' } });
  assert.equal(r4.currentVersion, '1.1.36');
  assert.equal(r4.newCount, 0);
});

test('toggling showSettingVersionTags switch hides and restores version tags immediately and persists to localStorage', () => {
  const html = buildNativeSettingsPageHtml();
  const { root, storageMap, dispatchedEvents } = createHtmlDom(html, { docMeterVersion: '1.1.35' });
  const changedCalls = [];

  initContextSettingsUI(root, {
    onChange(k, v) { changedCalls.push([k, v]); }
  });
  renderContextSettingsUI(root, {
    rendererVersion: '1.1.35',
    lang: 'zh-CN',
    settings: { panelLanguage: 'zh-CN' }
  });

  const sw = root.getElementById('ag-ns-sw-showSettingVersionTags');
  assert.equal(sw.getAttribute('aria-checked'), 'true');
  assert.ok(root.querySelectorAll('[data-ag-setting-ver="true"]').length > 50);

  sw.click();
  assert.equal(sw.getAttribute('aria-checked'), 'false');
  assert.equal(storageMap.get('ag_show_setting_version_tags'), 'false');
  assert.equal(root.querySelectorAll('[data-ag-setting-ver="true"]').length, 0);
  assert.deepEqual(changedCalls[0], ['showSettingVersionTags', false]);
  assert.ok(dispatchedEvents.some((ev) => ev.type === 'ag:setting-version-tags-toggle' && ev.detail.enabled === false));

  sw.click();
  assert.equal(sw.getAttribute('aria-checked'), 'true');
  assert.equal(storageMap.get('ag_show_setting_version_tags'), 'true');
  assert.ok(root.querySelectorAll('[data-ag-setting-ver="true"]').length > 50);
  assert.deepEqual(changedCalls[1], ['showSettingVersionTags', true]);
});

test('renderHostAccountsPage and renderComposerGlowPage automatically sync version tags and dynamic New badges', () => {
  const acEnv = createHtmlDom(buildHostAccountsPageHtml(), { docMeterVersion: '1.0.21' });
  renderHostAccountsPage(acEnv.root, {
    rendererVersion: '1.0.21',
    accounts: [],
    autoSwitch: {}
  });
  assert.equal(acEnv.root.getElementById('ag-ac-row-autoSwitchCandidates').querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.8');
  assert.equal(acEnv.root.getElementById('ag-ac-row-autoSwitchRule').querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.9.3');
  assert.equal(acEnv.root.getElementById('ag-ac-row-webhookEnabled').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.21');
  assert.equal(acEnv.root.getElementById('ag-ac-row-webhookEnabled').querySelector('[data-ag-setting-new="true"]').textContent, 'New');

  renderHostAccountsPage(acEnv.root, {
    rendererVersion: '1.1.35',
    accounts: [],
    autoSwitch: {}
  });
  assert.equal(acEnv.root.getElementById('ag-ac-row-webhookEnabled').querySelector('[data-ag-setting-new="true"]'), null);

  const cgEnv = createHtmlDom(buildComposerGlowPageHtml(), { docMeterVersion: '1.0.2' });
  renderComposerGlowPage(cgEnv.root, {
    rendererVersion: '1.0.2',
    config: { enabled: true }
  });
  assert.equal(cgEnv.root.getElementById('ag-cg-row-enabled').querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.9.9');
  assert.equal(cgEnv.root.getElementById('ag-cg-row-speed').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.0');
  assert.equal(cgEnv.root.getElementById('ag-cg-row-brightness').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.2');
  assert.equal(cgEnv.root.getElementById('ag-cg-row-brightness').querySelector('[data-ag-setting-new="true"]').textContent, 'New');

  renderComposerGlowPage(cgEnv.root, {
    rendererVersion: '1.1.35',
    config: { enabled: true }
  });
  assert.equal(cgEnv.root.getElementById('ag-cg-row-brightness').querySelector('[data-ag-setting-new="true"]'), null);
});

test('template.html full panel setting rows mount version tags cleanly outside data-i18n nodes and survive translation', () => {
  const templateHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'template.html'), 'utf8');
  const { root } = createHtmlDom(templateHtml, { hostMeterVersion: '1.1.29' });

  const stats = AGContextSettingsUI.syncSettingVersionBadges(root, {});
  assert.equal(stats.currentVersion, '1.1.29');
  assert.ok(stats.taggedCount >= 18);

  const displayModeRow = root.getElementById('row-panel-display-mode');
  assert.equal(displayModeRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.4');
  assert.equal(displayModeRow.querySelector('[data-ag-setting-ver="true"]').parentElement.classList.contains('ctx-prefs-row-main'), true);

  const hoverCardsRow = root.getElementById('row-hover-cards');
  assert.equal(hoverCardsRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.64');

  const updateProxyBlock = root.getElementById('update-proxy-settings-block');
  assert.equal(updateProxyBlock.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.29');
  assert.equal(updateProxyBlock.querySelector('[data-ag-setting-new="true"]').textContent, 'New');

  const autoUpdateRow = root.getElementById('row-auto-update');
  assert.equal(autoUpdateRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.0');
  assert.equal(autoUpdateRow.querySelector('[data-ag-setting-ver="true"]').parentElement.classList.contains('ctx-toggle-row-text'), true);

  const betaRow = root.getElementById('row-allow-beta-updates');
  assert.equal(betaRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.9');

  const titlePatchCtrl = root.getElementById('chk-enhance-chinese-title');
  const titlePatchRow = titlePatchCtrl.closest('.ctx-toggle-row');
  assert.equal(titlePatchRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.3');
  assert.equal(titlePatchRow.querySelector('[data-ag-setting-ver="true"]').parentElement.classList.contains('ctx-toggle-row-text'), true);

  const recPromptRow = root.getElementById('chk-rec-prompt').closest('.ctx-preset-check-item');
  assert.equal(recPromptRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.3');
  assert.equal(recPromptRow.querySelector('[data-ag-setting-ver="true"]').parentElement.classList.contains('ctx-preset-check-meta'), true);

  simulateApplyStaticTranslations(root, 'ja');
  assert.equal(displayModeRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.4');
  assert.equal(updateProxyBlock.querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.29');
  assert.equal(autoUpdateRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.0');
  assert.equal(titlePatchRow.querySelector('[data-ag-setting-ver="true"]').textContent, 'v0.8.3');

  const nextStats = AGContextSettingsUI.syncSettingVersionBadges(root, { currentVersion: '1.1.35' });
  assert.equal(nextStats.newCount, 0);
  assert.equal(updateProxyBlock.querySelector('[data-ag-setting-new="true"]'), null);
});

test('inline subcards (tfx/dbg/cbs/founder-star) resolve exact versions and styles stay clean without infinite animations', () => {
  const inlineHtml = `
    <div id="ag-tfx-row-enabled" class="ag-ns-row" data-ag-tfx-switch-row="enabled"><div class="ag-ns-row-text"><div class="ag-ns-row-title" data-i18n="tfx.enabled">TFX</div></div></div>
    <div id="ag-tfx-row-params-toggle" class="ag-ns-collapse-toggle-row"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Params</div></div></div>
    <div id="ag-tfx-row-predict-backend" class="ag-ns-row"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Backend</div></div></div>
    <div id="ag-dbg-row-enabled" class="ag-ns-row" data-ag-dbg-switch-row="dynamicBgEnabled"><div class="ag-ns-row-text"><div class="ag-ns-row-title">DBG</div></div></div>
    <div id="ag-dbg-row-thinking-mode" class="ag-ns-row"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Thinking</div></div></div>
    <div id="ag-dbg-row-keep-in-settings" class="ag-ns-row" data-ag-dbg-switch-row="dynamicBgKeepInSettings"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Keep</div></div></div>
    <div id="ag-cbs-block-backup" class="ag-cbs-block"><div class="ag-cbs-block-head"><div class="ag-cbs-block-title-wrap"><span class="ag-cbs-block-icon"></span><div><div class="ag-cbs-block-title" data-i18n="cfgSync.blockBackupTitle">Backup</div><div class="ag-cbs-block-desc" data-i18n="cfgSync.blockBackupDesc">Desc</div></div></div></div><div id="ag-cbs-row-auto-sync" class="ag-cbs-inline-switch-row"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Auto Sync</div></div></div></div>
    <div class="ag-ns-row ag-star-card-theme-row"><div class="ag-ns-row-text"><div class="ag-ns-row-title">Founder Gold</div></div></div>
  `;
  const { root } = createHtmlDom(inlineHtml, { docMeterVersion: '1.1.24' });
  syncSettingVersionBadges(root, {});

  assert.equal(root.getElementById('ag-tfx-row-enabled').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.2');
  assert.equal(root.getElementById('ag-tfx-row-params-toggle').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.19');
  assert.equal(root.getElementById('ag-tfx-row-predict-backend').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.52');
  assert.equal(root.getElementById('ag-dbg-row-enabled').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.2');
  assert.equal(root.getElementById('ag-dbg-row-thinking-mode').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.3');
  assert.equal(root.getElementById('ag-dbg-row-keep-in-settings').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.0.4');
  assert.equal(root.getElementById('ag-cbs-row-auto-sync').querySelector('[data-ag-setting-ver="true"]').textContent, 'v1.1.24');
  assert.equal(root.getElementById('ag-cbs-row-auto-sync').querySelector('[data-ag-setting-new="true"]').textContent, 'New');
  assert.equal(root.querySelector('.ag-star-card-theme-row [data-ag-setting-ver="true"]').textContent, 'v1.0.96');

  const css = buildNativeSettingsPageCss();
  assert.match(css, /\.ag-setting-ver-tag\s*\{[\s\S]*font-size:\s*9\.5px;[\s\S]*opacity:\s*0\.44;/);
  assert.match(css, /\.ag-setting-new-badge\s*\{[\s\S]*position:\s*absolute;[\s\S]*top:\s*5px;[\s\S]*right:\s*12px;/);
  assert.doesNotMatch(css.slice(css.indexOf('.ag-setting-ver-tag'), css.indexOf('.ag-setting-new-badge') + 400), /infinite/i);

  const searchEntries = buildPluginSettingsSearchIndex({ lang: 'zh-CN' });
  const hit = searchEntries.find((e) => e.targetId === 'ag-ns-row-show-setting-version-tags');
  assert.ok(hit, 'Search index should include ag-ns-row-show-setting-version-tags');
  assert.equal(hit.label, '设置项显示引入版本标签');
});
