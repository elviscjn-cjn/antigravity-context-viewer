'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const settingsUi = require('../src/renderer/context-settings-ui');
const { findBrowserExecutable, CdpClient } = require('./host-settings-browser-fixture');

function loadI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const file of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
  }
  const ctx = vm.createContext({
    console,
    Intl,
    URL,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  const injected = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));
  vm.runInContext(
    injected + '\nglobalThis.__MAKE_T__ = (lang) => (key, vars, fb) => { const v = tForLang(lang, key, vars); return (v && v !== key) ? v : (fb !== undefined ? fb : key); };',
    ctx
  );
  return {
    ctx,
    makeT(lang) {
      return ctx.__MAKE_T__(lang);
    },
    installGlobalLang(lang) {
      globalThis.__AG_T__ = (key, vars) => ctx.tForLang(lang, key, vars);
      globalThis.__AG_T_FOR_LANG__ = (l, key, vars) => ctx.tForLang(l, key, vars);
      globalThis.__AG_NORMALIZE_PANEL_LANG__ = (l) => ctx.normalizePanelLanguage(l);
      globalThis.__AG_TR__ = (l, zhCn, zhTw, en, vars) => ctx.__AG_TR__(l, zhCn, zhTw, en, vars);
    }
  };
}

function createVirtualDomFromHtml(htmlString, opts = {}) {
  let clockMs = Number(opts.startMs) || Date.parse('2026-12-26T02:00:00.000Z');
  let nextTimerId = 1;
  let nextRafId = 1;
  const timers = new Map();
  const rafs = new Map();
  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const winListeners = new Map();
  const docListeners = new Map();
  let reducedMotion = Boolean(opts.reducedMotion);

  const localStorage = {
    getItem(k) {
      return storageMap.has(String(k)) ? storageMap.get(String(k)) : null;
    },
    setItem(k, v) {
      storageMap.set(String(k), String(v));
    },
    removeItem(k) {
      storageMap.delete(String(k));
    },
    clear() {
      storageMap.clear();
    }
  };

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function createStyle() {
    const bag = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) {
        bag.set(String(k), String(v));
        this[k] = String(v);
      },
      getPropertyValue(k) {
        return bag.has(String(k)) ? bag.get(String(k)) : (this[k] || '');
      },
      removeProperty(k) {
        bag.delete(String(k));
        delete this[k];
      }
    }, {
      set(target, prop, val) {
        target[prop] = val;
        if (typeof prop === 'string') bag.set(prop, String(val ?? ''));
        return true;
      }
    });
  }

  const doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: null,
    createElement(tag) {
      return makeElement(tag);
    },
    createElementNS(_ns, tag) {
      return makeElement(tag);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };

  function matchesSimpleToken(node, token) {
    if (!node || node.nodeType !== 1 || !token) return false;
    let rest = token.trim();
    if (!rest) return false;

    const notMatch = rest.match(/:not\(([^)]+)\)/g);
    let notTokens = [];
    if (notMatch) {
      notTokens = notMatch.map((m) => m.slice(5, -1));
      rest = rest.replace(/:not\(([^)]+)\)/g, '');
    }
    for (const nt of notTokens) {
      if (matchesSimpleToken(node, nt)) return false;
    }

    const attrRe = /\[([^=\]~*^$|]+)(?:([~*^$|]?=)"([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(rest)) !== null) {
      const [, attrName, op, expected] = am;
      if (attrName === 'disabled') {
        if (!node.disabled && !node.hasAttribute('disabled')) return false;
        continue;
      }
      if (attrName === 'hidden') {
        if (!node.hidden && !node.hasAttribute('hidden')) return false;
        continue;
      }
      const has = node.hasAttribute(attrName);
      if (!op) {
        if (!has) return false;
      } else {
        const actual = node.getAttribute(attrName) ?? '';
        if (op === '=' && actual !== expected) return false;
        if (op === '^=' && !actual.startsWith(expected)) return false;
        if (op === '*=' && !actual.includes(expected)) return false;
      }
    }
    rest = rest.replace(attrRe, '');

    const idMatch = rest.match(/#([A-Za-z0-9_-]+)/);
    if (idMatch && node.id !== idMatch[1]) return false;
    rest = rest.replace(/#[A-Za-z0-9_-]+/g, '');

    const classes = [];
    rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, c) => {
      classes.push(c);
      return '';
    });
    for (const c of classes) {
      if (!node.classList.contains(c)) return false;
    }

    const tag = rest.trim();
    if (tag && tag !== '*' && node.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function matchesCompoundSelector(node, selectorStr) {
    const groups = String(selectorStr || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const grp of groups) {
      const parts = grp.split(/\s+/).filter(Boolean);
      if (!parts.length) continue;
      if (!matchesSimpleToken(node, parts[parts.length - 1])) continue;
      let cur = node.parentElement;
      let pIdx = parts.length - 2;
      while (pIdx >= 0 && cur) {
        if (matchesSimpleToken(cur, parts[pIdx])) pIdx -= 1;
        cur = cur.parentElement;
      }
      if (pIdx < 0) return true;
    }
    return false;
  }

  function makeElement(tagName) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const style = createStyle();
    let textVal = '';
    let hiddenFlag = false;
    let disabledFlag = false;

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      isConnected: true,
      children,
      style,
      dataset: {},
      value: '',
      checked: false,
      type: '',
      maxLength: -1,
      autocomplete: '',
      get id() {
        return attrs.get('id') || '';
      },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get title() {
        return attrs.get('title') || '';
      },
      set title(v) {
        const s = String(v ?? '');
        if (s) attrs.set('title', s);
        else attrs.delete('title');
      },
      get placeholder() {
        return attrs.get('placeholder') || '';
      },
      set placeholder(v) {
        attrs.set('placeholder', String(v ?? ''));
      },
      get hidden() {
        return hiddenFlag;
      },
      set hidden(v) {
        hiddenFlag = Boolean(v);
        if (hiddenFlag) attrs.set('hidden', '');
        else attrs.delete('hidden');
      },
      get disabled() {
        return disabledFlag;
      },
      set disabled(v) {
        disabledFlag = Boolean(v);
        if (disabledFlag) attrs.set('disabled', '');
        else attrs.delete('disabled');
      },
      get className() {
        return Array.from(classes).join(' ');
      },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        if (classes.size) attrs.set('class', Array.from(classes).join(' '));
        else attrs.delete('class');
      },
      classList: {
        add(...cs) {
          cs.filter(Boolean).forEach((c) => classes.add(c));
        },
        remove(...cs) {
          cs.forEach((c) => classes.delete(c));
        },
        contains(c) {
          return classes.has(c);
        },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      get textContent() {
        if (!children.length) return textVal;
        return textVal + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        for (const ch of children.slice()) ch.remove();
        textVal = String(v ?? '');
      },
      get innerHTML() {
        return textVal;
      },
      set innerHTML(v) {
        for (const ch of children.slice()) ch.remove();
        textVal = '';
        if (v) parseIntoParent(el, String(v));
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        if (key === 'class') {
          el.className = val;
          return;
        }
        if (key === 'hidden') {
          hiddenFlag = true;
          attrs.set('hidden', val);
          return;
        }
        if (key === 'disabled') {
          disabledFlag = true;
          attrs.set('disabled', val);
          return;
        }
        if (key === 'value' && el.tagName === 'INPUT' && !el._valueTouched) {
          el.value = val;
        }
        if (key === 'checked' && el.tagName === 'INPUT') {
          el.checked = true;
        }
        if (key === 'type') {
          el.type = val;
        }
        attrs.set(key, val);
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          el.dataset[camel] = val;
        }
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        const key = String(k);
        if (key === 'hidden') return hiddenFlag || attrs.has('hidden');
        if (key === 'disabled') return disabledFlag || attrs.has('disabled');
        return attrs.has(key);
      },
      removeAttribute(k) {
        const key = String(k);
        if (key === 'hidden') hiddenFlag = false;
        if (key === 'disabled') disabledFlag = false;
        attrs.delete(key);
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        child.isConnected = el.isConnected;
        children.push(child);
        return child;
      },
      insertBefore(child, refNode) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        child.isConnected = el.isConnected;
        const idx = refNode ? children.indexOf(refNode) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentElement = null;
          child.parentNode = null;
          child.isConnected = false;
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) ch.remove();
        textVal = '';
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesCompoundSelector(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesCompoundSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matchesCompoundSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getElementById(id) {
        let hit = null;
        const walk = (node) => {
          for (const ch of node.children) {
            if (ch.id === id) {
              hit = ch;
              return;
            }
            walk(ch);
            if (hit) return;
          }
        };
        walk(el);
        return hit;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(rawEv) {
        const ev = Object.assign({
          target: el,
          bubbles: true,
          defaultPrevented: false,
          _stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; }
        }, rawEv);
        if (!ev.target) ev.target = el;
        let cur = el;
        while (cur) {
          ev.currentTarget = cur;
          const set = cur._listeners?.get(ev.type);
          if (set) {
            for (const fn of Array.from(set)) fn(ev);
          }
          if (!ev.bubbles || ev._stopped) break;
          cur = cur.parentElement;
        }
        return !ev.defaultPrevented;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', bubbles: true, detail: 0, isTrusted: false });
      },
      focus() {
        doc.activeElement = el;
        root.activeElement = el;
      },
      blur() {
        if (doc.activeElement === el) doc.activeElement = null;
        if (root.activeElement === el) root.activeElement = null;
      },
      getRootNode() {
        return root;
      },
      _listeners: listeners
    };
    return el;
  }

  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

  function parseIntoParent(parentEl, rawHtml) {
    const cleaned = String(rawHtml || '').replace(/<!--[\s\S]*?-->/g, '');
    const stack = [parentEl];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(cleaned)) !== null) {
      if (m[5] !== undefined) {
        const text = decodeEntities(m[5]);
        if (text.trim()) {
          const top = stack[stack.length - 1];
          if (top && !top.children.length) {
            top.textContent = (top.textContent || '') + text.trim();
          }
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2];
      const attrChunk = m[3] || '';
      const selfClose = m[4] === '/' || VOID_TAGS.has(tag.toLowerCase());
      if (isClose) {
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName.toLowerCase() === tag.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const elem = makeElement(tag);
      const attrPairRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrPairRe.exec(attrChunk)) !== null) {
        const aName = am[1];
        const aVal = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        elem.setAttribute(aName, decodeEntities(aVal));
      }
      stack[stack.length - 1].appendChild(elem);
      if (!selfClose) stack.push(elem);
    }
  }

  const win = {
    document: doc,
    localStorage,
    CustomEvent: function (type, init) {
      return { type, detail: init && init.detail, bubbles: Boolean(init && init.bubbles) };
    },
    performance: {
      now: () => clockMs
    },
    matchMedia(q) {
      if (String(q).includes('prefers-reduced-motion')) {
        return { matches: reducedMotion, addEventListener() {}, removeEventListener() {} };
      }
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, at: clockMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
    getSelection() {
      return { toString: () => '' };
    }
  };
  doc.defaultView = win;

  const root = makeElement('div');
  root.activeElement = null;
  parseIntoParent(root, htmlString);

  async function advanceTime(totalMs, stepMs = 16) {
    const target = clockMs + Math.max(0, Number(totalMs) || 0);
    while (clockMs < target) {
      clockMs = Math.min(target, clockMs + stepMs);
      for (const [id, entry] of Array.from(timers.entries())) {
        if (entry.at <= clockMs) {
          timers.delete(id);
          entry.fn();
        }
      }
      const queuedRafs = Array.from(rafs.values());
      rafs.clear();
      for (const cb of queuedRafs) cb(clockMs);
      await Promise.resolve();
    }
  }

  return {
    root,
    doc,
    win,
    localStorage,
    timers,
    rafs,
    advanceTime,
    getNow: () => clockMs,
    setReducedMotion(val) {
      reducedMotion = Boolean(val);
    }
  };
}

test('W39-01 社交媒体重置置顶于 #ag-ac-root 最顶部 .ag-ac-hero 之前、大标题与折叠记忆、默认关闭 0 网络请求、打开开关自动展开', async () => {
  settingsUi.resetGeminiResetAnnouncementStateForTest();
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const html = settingsUi.buildHostAccountsPageHtml();
  const env = createVirtualDomFromHtml(html);
  const acRoot = env.root.getElementById('ag-ac-root');
  assert.ok(acRoot);

  const firstChild = acRoot.children[0];
  assert.ok(firstChild);
  assert.equal(firstChild.id, 'ag-ac-social-reset-panel');

  const childIdsAndClasses = acRoot.children.map((c) => c.id || c.className);
  const socialIdx = acRoot.children.findIndex((c) => c.id === 'ag-ac-social-reset-panel');
  const heroIdx = acRoot.children.findIndex((c) => c.classList.contains('ag-ac-hero') || c.id === 'ag-ac-hero-card');
  const headerIdx = acRoot.children.findIndex((c) => c.classList.contains('ag-ns-header'));
  assert.equal(socialIdx, 0, `社交媒体重置必须位于 #ag-ac-root 第 0 位，实际: ${JSON.stringify(childIdsAndClasses)}`);
  assert.ok(heroIdx > socialIdx, '社交媒体重置必须位于 .ag-ac-hero 之前');
  assert.ok(headerIdx > socialIdx, '社交媒体重置必须位于 .ag-ns-header 之前');

  assert.equal(acRoot.querySelectorAll('#ag-ac-row-geminiResetAnnouncementEnabled').length, 1);
  assert.equal(acRoot.querySelectorAll('#ag-ac-sw-geminiResetAnnouncementEnabled').length, 1);
  assert.equal(acRoot.querySelectorAll('#ag-ac-gemini-reset-card').length, 1);

  const fixedNowMs = Date.parse('2026-12-26T02:00:00.000Z');
  const announced16hAgo = new Date(fixedNowMs - 16 * 3600 * 1000).toISOString();
  let networkCalls = 0;
  const actionsLog = [];

  settingsUi.initHostAccountsPage(env.root, {
    t: i18n.makeT('zh-CN'),
    fetchGeminiResetStatus: async () => {
      networkCalls += 1;
      return {
        ok: true,
        latest_reset: {
          announced_at: announced16hAgo,
          scope: 'all',
          days_since_last: 1,
          text: 'Gemini global quota reset completed.',
          source_url: 'https://x.com/googleai/status/20261225001'
        }
      };
    },
    onAction: (action, payload) => {
      actionsLog.push({ action, payload });
    },
    onChange: () => ({ ok: true })
  });

  settingsUi.renderHostAccountsPage(env.root, {
    lang: 'zh-CN',
    nowMs: fixedNowMs,
    accounts: [],
    geminiResetAnnouncementEnabled: false
  });

  assert.equal(networkCalls, 0, '默认关闭态必须 0 外部网络请求');
  const bigTitle = env.root.getElementById('ag-ac-title-geminiResetAnnouncementEnabled');
  assert.equal(bigTitle.textContent, '社交媒体重置');
  const summaryPill = env.root.getElementById('ag-ac-social-reset-summary-pill');
  assert.equal(summaryPill.textContent, '未开启 · 默认不发起外部请求');
  assert.equal(env.root.getElementById('ag-ac-gemini-reset-card').hidden, true);

  const chevronBtn = env.root.getElementById('ag-ac-social-reset-chevron');
  const bodyEl = env.root.getElementById('ag-ac-social-reset-body');
  assert.equal(chevronBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(bodyEl.hidden, false);

  chevronBtn.click();
  assert.equal(chevronBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(bodyEl.hidden, true);
  assert.equal(env.localStorage.getItem('ag_social_media_reset_collapsed'), 'true');
  assert.deepEqual(actionsLog[actionsLog.length - 1], {
    action: 'setSocialMediaResetCollapsed',
    payload: { collapsed: true }
  });
  assert.equal(networkCalls, 0, '折叠切换不得在关闭态触发请求');

  const envReloaded = createVirtualDomFromHtml(html, {
    initialStorage: { ag_social_media_reset_collapsed: 'true' }
  });
  settingsUi.initHostAccountsPage(envReloaded.root, { t: i18n.makeT('zh-CN') });
  settingsUi.renderHostAccountsPage(envReloaded.root, {
    lang: 'zh-CN',
    nowMs: fixedNowMs,
    accounts: [],
    geminiResetAnnouncementEnabled: false
  });
  assert.equal(envReloaded.root.getElementById('ag-ac-social-reset-body').hidden, true, '重新挂载后必须记住 localStorage 中的收起状态');
  assert.equal(envReloaded.root.getElementById('ag-ac-social-reset-chevron').getAttribute('aria-expanded'), 'false');

  const swBtn = env.root.getElementById('ag-ac-sw-geminiResetAnnouncementEnabled');
  swBtn.click();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(swBtn.getAttribute('aria-checked'), 'true');
  assert.equal(bodyEl.hidden, false, '用户主动打开开关时必须自动展开折叠面板');
  assert.equal(chevronBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(env.localStorage.getItem('ag_social_media_reset_collapsed'), 'false');
  assert.equal(networkCalls, 1, '打开开关后自动拉取一次状态');
  assert.equal(env.root.getElementById('ag-ac-gemini-reset-card').hidden, false);

  chevronBtn.click();
  assert.equal(bodyEl.hidden, true, '开启态也可自由收起');
  assert.match(summaryPill.textContent, /16 小时前/, `开启且有公告时收起态摘要丸应温和显示最近重置时间，实际: ${summaryPill.textContent}`);

  swBtn.click();
  assert.equal(swBtn.getAttribute('aria-checked'), 'false');
  assert.equal(bodyEl.hidden, true, '点击右侧独立开关关闭时不得误触折叠切换');
});

test('W39-02 formatGeminiResetRelativeTime 相对时间精确分级：16h 前显示 16 小时前而非 1 天前，支持分/秒/天与回退', () => {
  const i18n = loadI18nRuntime();
  const tZh = i18n.makeT('zh-CN');
  const tEn = i18n.makeT('en');
  const nowMs = Date.parse('2026-12-26T02:00:00.000Z');

  const iso25s = new Date(nowMs - 25 * 1000).toISOString();
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso25s, 1, tZh, nowMs), '刚刚');
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso25s, 1, tEn, nowMs), 'Just now');

  const iso18m = new Date(nowMs - 18 * 60 * 1000).toISOString();
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso18m, 1, tZh, nowMs), '18 分钟前');
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso18m, 1, tEn, nowMs), '18m ago');

  const iso16h = new Date(nowMs - 16 * 3600 * 1000).toISOString();
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso16h, 1, tZh, nowMs), '16 小时前');
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso16h, 1, tEn, nowMs), '16h ago');

  const iso3d = new Date(nowMs - 3 * 86400 * 1000 - 3600 * 1000).toISOString();
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso3d, 9, tZh, nowMs), '3 天前');
  assert.equal(settingsUi.formatGeminiResetRelativeTime(iso3d, 9, tEn, nowMs), '3 days ago');

  assert.equal(settingsUi.formatGeminiResetRelativeTime('not-a-valid-date', 0, tZh, nowMs), '今天');
  assert.equal(settingsUi.formatGeminiResetRelativeTime('', 2, tZh, nowMs), '2 天前');
});

test('W39-03 公告卡原地无抽搐刷新：refreshBtn 引用 === 同一节点、旧正文在屏不清空、满圈旋转 >=520ms + 400ms 对勾反馈', async () => {
  settingsUi.resetGeminiResetAnnouncementStateForTest();
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml());
  const nowMs = Date.parse('2026-12-26T02:00:00.000Z');
  const iso16h = new Date(nowMs - 16 * 3600 * 1000).toISOString();

  let fetchSeq = 0;
  let pendingResolve = null;

  settingsUi.initHostAccountsPage(env.root, {
    t: i18n.makeT('zh-CN'),
    fetchGeminiResetStatus: () => {
      fetchSeq += 1;
      if (fetchSeq === 1) {
        return Promise.resolve({
          ok: true,
          latest_reset: {
            announced_at: iso16h,
            scope: 'all',
            days_since_last: 1,
            text: 'First announcement body stays visible while refreshing.',
            source_url: 'https://x.com/googleai/status/101'
          }
        });
      }
      return new Promise((resolve) => {
        pendingResolve = resolve;
      });
    }
  });

  settingsUi.renderHostAccountsPage(env.root, {
    lang: 'zh-CN',
    nowMs,
    accounts: [],
    geminiResetAnnouncementEnabled: true
  });
  for (let tick = 0; tick < 8; tick += 1) {
    await Promise.resolve();
  }

  const cardEl = env.root.getElementById('ag-ac-gemini-reset-card');
  assert.equal(cardEl.hidden, false);
  assert.ok(cardEl._agGrDom, '应缓存持久骨架 cardEl._agGrDom');

  const refreshBtnBefore = cardEl.querySelector('[data-gemini-reset-action="refresh"]');
  const bodyElBefore = cardEl.querySelector('[data-gemini-reset-text="true"]');
  assert.ok(refreshBtnBefore);
  assert.ok(bodyElBefore);
  assert.match(cardEl.textContent, /16 小时前/);
  assert.doesNotMatch(cardEl.textContent, /1 天前/);

  refreshBtnBefore.click();
  await Promise.resolve();

  const refreshBtnDuring = cardEl.querySelector('[data-gemini-reset-action="refresh"]');
  assert.equal(refreshBtnDuring, refreshBtnBefore, '刷新期间 refreshBtn 必须是完全同一 DOM 节点引用');
  assert.equal(cardEl.classList.contains('is-refreshing'), true, '刷新期间卡片应挂载 .is-refreshing 微光呼吸');
  assert.equal(refreshBtnBefore.classList.contains('is-spinning'), true, '刷新按钮应挂载 .is-spinning');
  assert.equal(bodyElBefore.hidden, false, '刷新期间已有旧正文必须保留在屏不隐藏不塌陷');
  assert.equal(bodyElBefore.textContent, 'First announcement body stays visible while refreshing.');

  await env.advanceTime(80);
  pendingResolve({
    ok: true,
    latest_reset: {
      announced_at: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
      scope: 'all',
      days_since_last: 0,
      text: 'Updated announcement body seamlessly in place.',
      source_url: 'https://x.com/googleai/status/102'
    }
  });
  for (let tick = 0; tick < 8; tick += 1) {
    await Promise.resolve();
  }

  assert.equal(bodyElBefore.textContent, 'Updated announcement body seamlessly in place.', '正文已原地无损更新');
  assert.equal(refreshBtnBefore.classList.contains('is-spinning'), true, '80ms 请求返回后仍须继续柔和转满整圈（>=520ms）');

  await env.advanceTime(380);
  assert.equal(refreshBtnBefore.classList.contains('is-spinning'), true, '累计 460ms 时（>=450ms）仍处于平滑满圈旋转态');

  await env.advanceTime(100);
  const refreshBtnAfterSpin = cardEl.querySelector('[data-gemini-reset-action="refresh"]');
  assert.equal(refreshBtnAfterSpin, refreshBtnBefore, '刷新完成后 refreshBtn 依然严格 === 初始 DOM 节点');
  assert.equal(refreshBtnBefore.classList.contains('is-spinning'), false, '满 540ms 后应结束旋转');
  assert.equal(cardEl.classList.contains('is-refreshing'), false);
  assert.equal(refreshBtnBefore.classList.contains('is-refresh-done'), true, '转完后应呈现轻量对勾完成反馈');
  assert.equal(refreshBtnBefore.getAttribute('data-refresh-feedback'), 'done');
  assert.equal(cardEl.querySelector('[data-gemini-reset-icon="check"]').hidden, false);
  assert.equal(cardEl.querySelector('[data-gemini-reset-icon="refresh"]').hidden, true);

  await env.advanceTime(420);
  assert.equal(refreshBtnBefore.classList.contains('is-refresh-done'), false, '400ms 后应恢复默认刷新图标');
  assert.equal(cardEl.querySelector('[data-gemini-reset-icon="check"]').hidden, true);
  assert.equal(cardEl.querySelector('[data-gemini-reset-icon="refresh"]').hidden, false);
});

test('W39-04 账号多元排序四档控件（默认 / 最快重置优先 / 高余量 / 低余量）梯队精度、分页重置与持久化', () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml());
  const baseNow = Date.parse('2026-12-26T02:00:00.000Z');
  const sortActions = [];

  settingsUi.initHostAccountsPage(env.root, {
    t: i18n.makeT('zh-CN'),
    onAction: (action, payload) => {
      sortActions.push({ action, payload });
    }
  });

  const makeAcc = (email, opts = {}) => ({
    accountId: email,
    email,
    name: email.split('@')[0],
    isActive: Boolean(opts.isActive),
    hasRefreshToken: true,
    tierCode: 'PRO',
    quotaSnapshot: opts.pools ? { fetchedAtMs: baseNow, pools: opts.pools } : null
  });

  const accounts = [
    makeAcc('unsynced@example.com', { pools: null }),
    makeAcc('exhausted-late@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0, resetTimeIso: new Date(baseNow + 4 * 3600 * 1000).toISOString() },
          { windowKey: 'weekly', remainingFraction: 0, resetTimeIso: new Date(baseNow + 48 * 3600 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('exhausted-soon@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0, resetTimeIso: new Date(baseNow + 30 * 60 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('active-later-95@example.com', {
      isActive: true,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.95, resetTimeIso: new Date(baseNow + 3 * 3600 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('soon-tie-40@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.40, resetTimeIso: new Date(baseNow + 20 * 60 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('soon-tie-75@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.75, resetTimeIso: new Date(baseNow + 20 * 60 * 1000 + 30 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('low-15@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.15, resetTimeIso: new Date(baseNow + 2 * 3600 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('mid-55@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.55, resetTimeIso: new Date(baseNow + 2.5 * 3600 * 1000).toISOString() }
        ]
      }]
    }),
    makeAcc('page2-tail@example.com', {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.25, resetTimeIso: new Date(baseNow + 10 * 60 * 1000).toISOString() }
        ]
      }]
    })
  ];

  const data = {
    lang: 'zh-CN',
    nowMs: baseNow,
    accounts
  };

  settingsUi.renderHostAccountsPage(env.root, data);

  const sortGroup = env.root.getElementById('ag-ac-sort-group');
  assert.ok(sortGroup);
  assert.equal(sortGroup.getAttribute('role'), 'group');
  const sortBtns = sortGroup.querySelectorAll('[data-ac-sort-mode]');
  assert.equal(sortBtns.length, 4);
  assert.deepEqual(
    sortBtns.map((b) => b.getAttribute('data-ac-sort-mode')),
    ['default', 'fastest_reset', 'high_quota', 'low_quota']
  );

  env.root.getElementById('ag-ac-page-next').click();
  assert.equal(env.root.getElementById('ag-ac-page-num').textContent, '2 / 2');

  const getRenderedEmailsAllPages = () => {
    const p1 = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item').map((n) => n.getAttribute('data-account-email'));
    env.root.getElementById('ag-ac-page-next').click();
    const p2 = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item').map((n) => n.getAttribute('data-account-email'));
    env.root.getElementById('ag-ac-page-prev').click();
    return p1.concat(p2);
  };

  env.root.getElementById('ag-ac-sort-fastest-reset').click();
  assert.equal(env.root.getElementById('ag-ac-page-num').textContent, '1 / 2', '切换排序必须重置回 page = 1');
  assert.equal(env.localStorage.getItem('ag_ac_sort_mode'), 'fastest_reset');
  assert.equal(env.root.getElementById('ag-ac-sort-fastest-reset').classList.contains('is-active'), true);
  assert.equal(env.root.getElementById('ag-ac-sort-fastest-reset').getAttribute('aria-pressed'), 'true');
  assert.equal(env.root.getElementById('ag-ac-sort-default').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(sortActions[sortActions.length - 1], {
    action: 'setAccountsSortMode',
    payload: { sortMode: 'fastest_reset' }
  });
  assert.match(env.root.getElementById('ag-ac-toast').textContent, /最快重置/);

  const fastestOrder = getRenderedEmailsAllPages();
  assert.deepEqual(fastestOrder, [
    'page2-tail@example.com',
    'soon-tie-75@example.com',
    'soon-tie-40@example.com',
    'low-15@example.com',
    'mid-55@example.com',
    'active-later-95@example.com',
    'exhausted-soon@example.com',
    'exhausted-late@example.com',
    'unsynced@example.com'
  ]);

  env.root.getElementById('ag-ac-sort-high-quota').click();
  assert.equal(env.localStorage.getItem('ag_ac_sort_mode'), 'high_quota');
  assert.equal(env.root.getElementById('ag-ac-root')._agAcLocalState.sortByHighQuota, true);
  const highOrder = getRenderedEmailsAllPages();
  assert.equal(highOrder[0], 'active-later-95@example.com');
  assert.equal(highOrder[1], 'soon-tie-75@example.com');
  assert.equal(highOrder[highOrder.length - 1], 'unsynced@example.com');

  env.root.getElementById('ag-ac-sort-low-quota').click();
  assert.equal(env.localStorage.getItem('ag_ac_sort_mode'), 'low_quota');
  assert.equal(env.root.getElementById('ag-ac-root')._agAcLocalState.sortByHighQuota, false);
  const lowOrder = getRenderedEmailsAllPages();
  assert.deepEqual(lowOrder.slice(0, 4), [
    'exhausted-late@example.com',
    'exhausted-soon@example.com',
    'low-15@example.com',
    'page2-tail@example.com'
  ]);
  assert.equal(lowOrder[lowOrder.length - 1], 'unsynced@example.com', '未知/未同步无配额账号在 low_quota 下必须排在最后');

  env.root.getElementById('ag-ac-sort-default').click();
  assert.equal(env.localStorage.getItem('ag_ac_sort_mode'), 'default');
  assert.equal(getRenderedEmailsAllPages()[0], 'unsynced@example.com');
});

test('W39-04B fastest_reset 严格按 shared_gemini_main 7D 周重置排序：排除 shared_gemini_carbon 子池与 5H 假抢跑、同批次 <=60s 先比 7D 余量再比 <100% 5H 兜底', () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml(), {
    initialStorage: { ag_ac_sort_mode: 'fastest_reset' }
  });
  const baseNow = Date.parse('2026-12-26T00:00:00.000Z');

  settingsUi.initHostAccountsPage(env.root, {
    t: i18n.makeT('zh-CN'),
    onAction: () => {}
  });

  const make7dAcc = (email, opts) => ({
    accountId: email,
    email,
    name: email.split('@')[0],
    isActive: Boolean(opts.isActive),
    hasRefreshToken: true,
    tierCode: opts.tierCode || 'PRO',
    quotaSnapshot: {
      fetchedAtMs: baseNow,
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [
            {
              windowKey: '5h',
              windowShort: '5h',
              remainingFraction: opts.rem5h,
              resetTimeIso: opts.reset5h
            },
            {
              windowKey: 'weekly',
              windowShort: '7d',
              remainingFraction: opts.rem7d,
              resetTimeIso: opts.reset7d
            }
          ]
        },
        ...(opts.carbonResetIso ? [{
          poolKey: 'shared_gemini_carbon',
          title: 'Gemini 4 Carbon',
          buckets: [
            {
              windowKey: 'weekly',
              windowShort: '7d',
              remainingFraction: 0.85,
              resetTimeIso: opts.carbonResetIso
            }
          ]
        }] : [])
      ]
    }
  });

  const real7Accounts = [
    make7dAcc('elvistryoneofthemail1129@gmail.com', {
      rem7d: 0.999,
      reset7d: '2027-01-01T18:44:54.000Z',
      rem5h: 0.82,
      reset5h: '2026-12-26T00:36:00.000Z',
      carbonResetIso: '2026-12-26T00:36:00.000Z'
    }),
    make7dAcc('qq2049313189@gmail.com', {
      rem7d: 0.999,
      reset7d: '2027-01-01T18:50:07.000Z',
      rem5h: 0.88,
      reset5h: '2026-12-26T00:37:00.000Z',
      carbonResetIso: '2026-12-26T00:37:00.000Z'
    }),
    make7dAcc('qq2049323189@gmail.com', {
      rem7d: 0.442,
      reset7d: '2026-12-29T17:45:00.000Z',
      rem5h: 1.0,
      reset5h: '2026-12-26T05:00:00.000Z'
    }),
    make7dAcc('jpchen0319@gmail.com', {
      rem7d: 0.309,
      reset7d: '2026-12-28T07:42:25.000Z',
      rem5h: 0.60,
      reset5h: '2026-12-26T01:10:00.000Z'
    }),
    make7dAcc('1213811112222elvis@gmail.com', {
      rem7d: 0.302,
      reset7d: '2026-12-28T10:17:00.000Z',
      rem5h: 1.0,
      reset5h: '2026-12-26T05:00:00.000Z'
    }),
    make7dAcc('echenge0209@gmail.com', {
      isActive: true,
      tierCode: 'ULTRA',
      rem7d: 0.559,
      reset7d: '2026-12-27T07:18:00.000Z',
      rem5h: 0.913,
      reset5h: '2026-12-26T04:56:00.000Z',
      carbonResetIso: '2026-12-26T04:56:00.000Z'
    }),
    make7dAcc('elvisbeiyong123@gmail.com', {
      rem7d: 0.657,
      reset7d: '2026-12-28T07:42:05.000Z',
      rem5h: 1.0,
      reset5h: '2026-12-26T05:00:00.000Z'
    })
  ];

  settingsUi.renderHostAccountsPage(env.root, {
    lang: 'zh-CN',
    nowMs: baseNow,
    accountsSortMode: 'fastest_reset',
    accounts: real7Accounts
  });

  const ordered7 = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item').map((n) => n.getAttribute('data-account-email'));

  assert.deepEqual(ordered7, [
    'echenge0209@gmail.com',
    'elvisbeiyong123@gmail.com',
    'jpchen0319@gmail.com',
    '1213811112222elvis@gmail.com',
    'qq2049323189@gmail.com',
    'elvistryoneofthemail1129@gmail.com',
    'qq2049313189@gmail.com'
  ]);

  const tieAccounts = [
    make7dAcc('tie-100pct-fake5h@example.com', {
      rem7d: 0.50,
      reset7d: '2026-12-27T10:00:00.000Z',
      rem5h: 1.0,
      reset5h: '2026-12-26T01:00:00.000Z'
    }),
    make7dAcc('tie-active5h-sooner@example.com', {
      rem7d: 0.50,
      reset7d: '2026-12-27T10:00:20.000Z',
      rem5h: 0.70,
      reset5h: '2026-12-26T02:00:00.000Z'
    }),
    make7dAcc('weekly-zero-but-5h-fake@example.com', {
      rem7d: 0,
      reset7d: '2026-12-27T04:00:00.000Z',
      rem5h: 0,
      reset5h: '2026-12-26T00:15:00.000Z'
    })
  ];

  settingsUi.renderHostAccountsPage(env.root, {
    lang: 'zh-CN',
    nowMs: baseNow,
    accountsSortMode: 'fastest_reset',
    accounts: tieAccounts
  });
  const tieOrder = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item').map((n) => n.getAttribute('data-account-email'));
  assert.deepEqual(tieOrder, [
    'tie-active5h-sooner@example.com',
    'tie-100pct-fake5h@example.com',
    'weekly-zero-but-5h-fake@example.com'
  ]);
});

test('W39-05 账号备注与 4 种纯线条 SVG 小标签：内联编辑、IME 保护、失败回滚、防 XSS 纯文本、hideEmail 掩码无泄露、搜索联动', async () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml());
  const savedNoteCalls = [];
  let shouldFailSave = false;

  settingsUi.initHostAccountsPage(env.root, {
    t: i18n.makeT('zh-CN'),
    onAction: async (action, payload) => {
      if (action === 'saveAccountNote') {
        savedNoteCalls.push(payload);
        if (shouldFailSave) return { ok: false, error: 'WRITE_FAIL' };
        return { ok: true };
      }
      return { ok: true };
    }
  });

  const xssPayload = '<img src=x onerror=alert(1)>主力开发号';
  const pageData = {
    lang: 'zh-CN',
    hideEmail: false,
    accounts: [
      {
        accountId: 'acc-1',
        email: 'dev1@example.com',
        maskedEmail: 'de***@example.com',
        name: 'Dev One',
        isActive: true,
        hasRefreshToken: true,
        tierCode: 'ULTRA',
        note: xssPayload,
        noteTag: 'primary'
      },
      {
        accountId: 'acc-2',
        email: 'ops2@example.com',
        maskedEmail: 'op***@example.com',
        name: 'Ops Two',
        isActive: false,
        hasRefreshToken: true,
        tierCode: 'PRO',
        note: '',
        noteTag: 'backup'
      }
    ]
  };

  settingsUi.renderHostAccountsPage(env.root, pageData);

  const row1 = env.root.querySelector('.ag-ac-item[data-account-email="dev1@example.com"]');
  assert.ok(row1);
  assert.equal(row1.querySelectorAll('img').length, 0, '严禁解析备注中的 <img> XSS 标签');
  const notePill1 = row1.querySelector('[data-ac-note-pill="true"]');
  assert.ok(notePill1);
  assert.equal(notePill1.textContent, xssPayload);
  assert.equal(notePill1.title, xssPayload);

  const tagPill1 = row1.querySelector('[data-ac-note-tag="primary"]');
  assert.ok(tagPill1);
  assert.ok(tagPill1.querySelector('svg'), '小标签必须包含纯线条 SVG 图标');
  assert.equal(tagPill1.textContent, '主力');

  pageData.hideEmail = true;
  settingsUi.renderHostAccountsPage(env.root, pageData);
  const maskedRow1 = env.root.querySelector('.ag-ac-item[data-account-email="dev1@example.com"]');
  const maskedPill = maskedRow1.querySelector('[data-ac-note-pill="true"]');
  assert.equal(maskedPill.getAttribute('data-note-masked'), 'true');
  assert.equal(maskedPill.textContent, '备注已隐藏');
  assert.equal(maskedPill.title, '', 'hideEmail 掩码态下 title 绝不能泄露备注明文');
  assert.doesNotMatch(maskedRow1.textContent, /主力开发号/);

  maskedRow1.querySelector('[data-ac-email-btn]').click();
  const revealedRow1 = env.root.querySelector('.ag-ac-item[data-account-email="dev1@example.com"]');
  assert.equal(revealedRow1.querySelector('[data-ac-note-pill="true"]').textContent, xssPayload, '点击临时显露后应展示明文备注');

  pageData.hideEmail = false;
  settingsUi.renderHostAccountsPage(env.root, pageData);

  const row2 = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"]');
  row2.querySelector('[data-ac-op="edit-note"]').click();

  let editor2 = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"] [data-ac-note-editor="true"]');
  assert.ok(editor2, '点击 edit-note 应原地展开内联编辑条');
  const tagOpts = editor2.querySelectorAll('[data-ac-note-tag-opt]');
  assert.equal(tagOpts.length, 5);
  const noteInp = editor2.querySelector('[data-ac-note-input="true"]');
  assert.equal(noteInp.getAttribute('maxlength'), '48');

  editor2.querySelector('[data-ac-note-tag-opt="work"]').click();
  noteInp.value = '夜间批跑任务';
  noteInp.dispatchEvent({ type: 'input', bubbles: true });

  noteInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, bubbles: true });
  assert.equal(savedNoteCalls.length, 0, '中文输入法 isComposing 期间按 Enter 不得误提交');
  noteInp.dispatchEvent({ type: 'keydown', key: 'Enter', keyCode: 229, bubbles: true });
  assert.equal(savedNoteCalls.length, 0, 'keyCode 229 选词期间按 Enter 不得误提交');

  noteInp.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13, bubbles: true });
  await Promise.resolve();

  assert.equal(savedNoteCalls.length, 1);
  assert.deepEqual(savedNoteCalls[0], {
    email: 'ops2@example.com',
    note: '夜间批跑任务',
    noteTag: 'work'
  });

  const updatedRow2 = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"]');
  assert.equal(updatedRow2.querySelector('[data-ac-note-tag="work"]').textContent, '工作');
  assert.equal(updatedRow2.querySelector('[data-ac-note-pill="true"]').textContent, '夜间批跑任务');

  env.root.querySelector('[data-ac-view="cards"]').click();
  const cardViewRow2 = env.root.querySelector('#ag-ac-rows.is-cards .ag-ac-item[data-account-email="ops2@example.com"]');
  assert.ok(cardViewRow2);
  assert.equal(cardViewRow2.querySelector('[data-ac-note-tag="work"]').textContent, '工作');
  assert.equal(cardViewRow2.querySelector('[data-ac-note-pill="true"]').textContent, '夜间批跑任务');

  const searchInp = env.root.getElementById('ag-ac-search');
  searchInp.value = '夜间批跑';
  searchInp.dispatchEvent({ type: 'input', bubbles: true });
  await env.advanceTime(20);
  let matchedRows = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item');
  assert.equal(matchedRows.length, 1);
  assert.equal(matchedRows[0].getAttribute('data-account-email'), 'ops2@example.com');

  searchInp.value = '主力';
  searchInp.dispatchEvent({ type: 'input', bubbles: true });
  await env.advanceTime(20);
  matchedRows = env.root.querySelectorAll('#ag-ac-rows .ag-ac-item');
  assert.equal(matchedRows.length, 1);
  assert.equal(matchedRows[0].getAttribute('data-account-email'), 'dev1@example.com');

  searchInp.value = '';
  searchInp.dispatchEvent({ type: 'input', bubbles: true });
  await env.advanceTime(20);

  shouldFailSave = true;
  const targetRowForFail = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"]');
  targetRowForFail.querySelector('[data-ac-note-pill="true"]').click();
  editor2 = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"] [data-ac-note-editor="true"]');
  editor2.querySelector('[data-ac-note-action="clear"]').click();
  await Promise.resolve();
  await Promise.resolve();

  const rolledBackRow2 = env.root.querySelector('.ag-ac-item[data-account-email="ops2@example.com"]');
  assert.equal(rolledBackRow2.querySelector('[data-ac-note-pill="true"]').textContent, '夜间批跑任务', 'saveAccountNote 失败时必须回滚乐观修改');
  assert.equal(rolledBackRow2.querySelector('[data-ac-note-tag="work"]').textContent, '工作');
});

test('W39-06 额度条刷新全程不归零平滑过渡：保持真实宽度 + .is-refreshing-shimmer，单行刷新旋转 >=500ms，340ms 平滑插值与对勾反馈', async () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml());
  const nowMs = Date.parse('2026-12-26T02:00:00.000Z');

  settingsUi.initHostAccountsPage(env.root, { t: i18n.makeT('zh-CN') });

  const buildDataWithPct = (pctFrac, tsOffsetMs) => ({
    lang: 'zh-CN',
    nowMs: nowMs + tsOffsetMs,
    directBackupAccountQuotaQueryEnabled: true,
    accounts: [
      {
        accountId: 'acc-smooth',
        email: 'smooth@example.com',
        name: 'Smooth User',
        isActive: true,
        hasRefreshToken: true,
        tierCode: 'PRO',
        lastQuotaUpdatedAtMs: nowMs + tsOffsetMs,
        quotaSnapshot: {
          fetchedAtMs: nowMs + tsOffsetMs,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [
              { windowKey: '5h', remainingFraction: pctFrac, resetTimeIso: new Date(nowMs + 3 * 3600 * 1000).toISOString() }
            ]
          }]
        }
      }
    ]
  });

  settingsUi.renderHostAccountsPage(env.root, buildDataWithPct(0.76, 0));

  const getCapsuleAndWidth = () => {
    const row = env.root.querySelector('.ag-ac-item[data-account-email="smooth@example.com"]');
    const cap = row.querySelector('.ag-ac-pool-capsule[data-bar-key="gemini:5h"]');
    const fill = cap.querySelector('.ag-ac-pool-fill');
    const rfBtn = row.querySelector('[data-ac-op="refresh"]');
    return {
      row,
      cap,
      fill,
      rfBtn,
      widthNum: Number.parseFloat(fill.style.width)
    };
  };

  assert.equal(getCapsuleAndWidth().widthNum, 76);

  const motion = settingsUi.beginAccountQuotaRefreshMotion(env.root, 'smooth@example.com');
  assert.ok(motion);
  assert.equal(motion.phase, 'waiting', '不得存在 draining 归零阶段');

  const sampledWaitingWidths = [];
  for (let step = 0; step < 6; step++) {
    await env.advanceTime(40);
    const snap = getCapsuleAndWidth();
    sampledWaitingWidths.push(snap.widthNum);
    assert.equal(snap.cap.classList.contains('is-refreshing-shimmer'), true, '刷新等待期间胶囊应挂 .is-refreshing-shimmer');
    assert.equal(snap.rfBtn.classList.contains('is-spinning'), true);
  }
  assert.deepEqual(sampledWaitingWidths, [76, 76, 76, 76, 76, 76], '刷新等待期间进度条必须 100% 保持原真实宽度不变，绝不暴降归零');

  settingsUi.completeAccountQuotaRefreshMotion(env.root, 'smooth@example.com', {
    ok: true,
    data: buildDataWithPct(0.44, 5000)
  });

  const transitionWidths = [];
  for (let t = 0; t < 360; t += 34) {
    const snap = getCapsuleAndWidth();
    transitionWidths.push(snap.widthNum);
    assert.ok(snap.widthNum >= 44 && snap.widthNum <= 76, `插值宽度必须平滑落在 [44, 76] 区间内，严禁跌零，实测: ${snap.widthNum}`);
    assert.equal(snap.cap.classList.contains('is-refreshing-shimmer'), false);
    await env.advanceTime(34);
  }

  assert.ok(transitionWidths.some((w) => w > 44.5 && w < 75.5), `应存在平滑缓动中间插值帧: ${JSON.stringify(transitionWidths)}`);
  assert.equal(getCapsuleAndWidth().widthNum, 44);
  assert.equal(getCapsuleAndWidth().rfBtn.classList.contains('is-refresh-done'), true, '满 520ms 旋转并完成插值后单行刷新按钮应短暂呈现对勾反馈');
  assert.equal(getCapsuleAndWidth().rfBtn.getAttribute('data-icon-kind'), 'check');

  await env.advanceTime(420);
  assert.equal(getCapsuleAndWidth().rfBtn.classList.contains('is-refresh-done'), false);
  assert.equal(getCapsuleAndWidth().rfBtn.getAttribute('data-icon-kind'), 'refresh');
});

test('W39-07 真实浏览器计算样式与 IDE 精简构建兼容性：备注输入框聚焦 0 outline / 0 box-shadow 且 stripIdeExcludedBlocks 零语法错误', async (t) => {
  const rawSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const startTags = (rawSrc.match(/\/\/\s*@ag-ide-exclude-start:gemini-reset-announcement/g) || []).length;
  const endTags = (rawSrc.match(/\/\/\s*@ag-ide-exclude-end:gemini-reset-announcement/g) || []).length;
  assert.ok(startTags >= 4, '必须保留 @ag-ide-exclude-start:gemini-reset-announcement 标记');
  assert.equal(startTags, endTags, '@ag-ide-exclude-start 与 @ag-ide-exclude-end 必须严格成对匹配');

  const strippedIdeSrc = rawSrc.replace(/\/\/\s*@ag-ide-exclude-start:[^\n]*\n[\s\S]*?\/\/\s*@ag-ide-exclude-end:[^\n]*(?:\n|$)/g, '');
  const ideSandbox = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    RegExp,
    String,
    Number,
    Boolean,
    Promise,
    URL,
    Intl,
    setTimeout,
    clearTimeout
  });
  ideSandbox.globalThis = ideSandbox;
  ideSandbox.window = ideSandbox;
  ideSandbox.module = { exports: {} };
  ideSandbox.exports = ideSandbox.module.exports;
  vm.runInContext(strippedIdeSrc, ideSandbox);
  const ideExports = ideSandbox.module.exports;
  assert.equal(typeof ideExports.buildHostAccountsPageHtml, 'function');
  const ideAccountsHtml = ideExports.buildHostAccountsPageHtml();
  assert.equal(ideAccountsHtml.includes('ag-ac-social-reset-panel'), false, 'IDE 精简构建剥离后不应残留社交媒体重置面板');
  assert.equal(ideAccountsHtml.includes('@ag-ide-exclude'), false, '模板输出不得泄漏 exclude 注释文本');

  const browserProbe = findBrowserExecutable();
  if (!browserProbe.path) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实浏览器计算样式断言');
    return;
  }

  const cssText = settingsUi.buildNativeSettingsPageCss();
  const accountsHtml = settingsUi.buildHostAccountsPageHtml();
  const fixtureHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><style>${cssText}</style></head>
<body>
  <div id="host">${accountsHtml}</div>
  <input id="probe-note-input" type="text" class="ag-ac-note-input" maxlength="48" value="focus check" />
</body>
</html>`;

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcv-w39-browser-'));
  const chromeProc = spawn(browserProbe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`CDP timeout: ${buf}`)), 10000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });
    const pages = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')).then((r) => r.json());
    const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.connect();

    let styleCheck = null;
    for (let attempt = 0; attempt < 40 && !styleCheck; attempt += 1) {
      try {
        const res = await cdp.evaluate(`(() => {
          const social = document.getElementById('ag-ac-social-reset-panel');
          const hero = document.getElementById('ag-ac-hero-card');
          const inp = document.getElementById('probe-note-input');
          if (!social || !hero || !inp) return null;
          inp.focus();
          const cs = getComputedStyle(inp);
          return {
            socialTop: social.getBoundingClientRect().top,
            heroTop: hero.getBoundingClientRect().top,
            outlineStyle: cs.outlineStyle,
            outlineWidth: cs.outlineWidth,
            boxShadow: cs.boxShadow
          };
        })()`);
        if (res) styleCheck = res;
      } catch (err) {
        if (!/Execution context was destroyed|Cannot find context/i.test(String(err?.message || err))) {
          throw err;
        }
      }
      if (!styleCheck) await new Promise((r) => setTimeout(r, 40));
    }
    assert.ok(styleCheck, '必须成功读取真实浏览器计算样式');

    assert.ok(styleCheck.socialTop < styleCheck.heroTop, '真实布局中社交媒体重置面板必须位于当前账号卡上方');
    assert.equal(styleCheck.outlineStyle, 'none', '备注文本输入框聚焦时严禁出现 outline');
    assert.equal(styleCheck.boxShadow, 'none', '备注文本输入框聚焦时严禁出现强调色 box-shadow');
  } finally {
    try { cdp?.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
