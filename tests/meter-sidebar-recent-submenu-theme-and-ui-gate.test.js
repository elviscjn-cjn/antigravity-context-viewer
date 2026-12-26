'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const { auditUiThemeTokens, auditUiThemeDiff } = require('../scripts/check-ui-theme-tokens');
const AGSidebarRecent = require('../src/renderer/sidebar-recent');

function createMiniStyle() {
  const map = new Map();
  return {
    setProperty(k, v) { map.set(String(k), String(v)); },
    getPropertyValue(k) { return map.get(String(k)) || ''; },
    removeProperty(k) { map.delete(String(k)); },
    _map: map
  };
}

function matchSimpleToken(el, rawToken) {
  let rest = String(rawToken || '').trim();
  if (!rest) return false;
  const attrRe = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const name = m[1].trim();
    const op = m[2];
    const expected = m[3];
    const actual = el.getAttribute(name);
    if (!op) {
      if (actual === null) return false;
    } else if (op === '=') {
      if (actual !== expected) return false;
    } else if (op === '*=') {
      if (actual === null || !actual.includes(expected)) return false;
    } else if (op === '^=') {
      if (actual === null || !actual.startsWith(expected)) return false;
    } else if (op === '$=') {
      if (actual === null || !actual.endsWith(expected)) return false;
    }
  }
  rest = rest.replace(attrRe, '');
  const clsRe = /\.([a-zA-Z0-9_-]+)/g;
  let cm;
  while ((cm = clsRe.exec(rest)) !== null) {
    if (!String(el.className || '').split(/\s+/).includes(cm[1])) return false;
  }
  rest = rest.replace(clsRe, '');
  const idRe = /#([a-zA-Z0-9_-]+)/g;
  let im;
  while ((im = idRe.exec(rest)) !== null) {
    if (el.id !== im[1]) return false;
  }
  rest = rest.replace(idRe, '').trim();
  if (rest && rest !== '*') {
    if (el.tagName !== rest.toUpperCase()) return false;
  }
  return true;
}

function matchesSelector(el, selector) {
  const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
  return parts.some((part) => {
    const tokens = part.split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    if (!matchSimpleToken(el, tokens[tokens.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let ok = false;
      while (cur) {
        if (matchSimpleToken(cur, tokens[i])) {
          ok = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!ok) return false;
    }
    return true;
  });
}

function createMiniNode(tagName, ownerDocument) {
  const attrs = new Map();
  const listeners = new Map();
  const style = createMiniStyle();
  let ownText = '';
  const markConn = (el, val) => {
    el.isConnected = val;
    for (const ch of el.children || []) markConn(ch, val);
  };
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'div').toUpperCase(),
    ownerDocument,
    parentElement: null,
    parentNode: null,
    children: [],
    childNodes: [],
    className: '',
    id: '',
    hidden: false,
    disabled: false,
    tabIndex: -1,
    scrollTop: 0,
    style,
    isConnected: false,
    get firstElementChild() { return this.children[0] || null; },
    get textContent() {
      if (this.children.length === 0) return ownText;
      return `${ownText} ${this.children.map((c) => c.textContent).join(' ')}`.trim();
    },
    set textContent(v) {
      ownText = String(v == null ? '' : v);
      this.children = [];
      this.childNodes = [];
    },
    set innerHTML(v) {
      if (!v) {
        ownText = '';
        this.children = [];
        this.childNodes = [];
      }
    },
    get innerHTML() { return ''; },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      attrs.set(key, val);
      if (key === 'class') this.className = val;
      if (key === 'id') this.id = val;
    },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      this.childNodes.push(child);
      if (this.isConnected) markConn(child, true);
      return child;
    },
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentElement = this;
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      this.childNodes.splice(idx, 0, newNode);
      if (this.isConnected) markConn(newNode, true);
      return newNode;
    },
    replaceChildren(...items) {
      this.children = [];
      this.childNodes = [];
      for (const it of items) this.appendChild(it);
    },
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        const cidx = this.parentElement.childNodes.indexOf(this);
        if (cidx >= 0) this.parentElement.childNodes.splice(cidx, 1);
      }
      this.parentElement = null;
      this.parentNode = null;
      markConn(this, false);
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const ch of el.children || []) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    addEventListener(type, fn) {
      const k = String(type);
      if (!listeners.has(k)) listeners.set(k, new Set());
      listeners.get(k).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(String(type));
      if (set) set.delete(fn);
    },
    dispatchEvent(ev) {
      const set = listeners.get(String(ev?.type || ''));
      if (!set) return true;
      for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    getBoundingClientRect() {
      return { left: 20, top: 60, right: 260, bottom: 260, width: 240, height: 200 };
    },
    focus() {
      if (ownerDocument) ownerDocument.activeElement = this;
    }
  };
  return node;
}

function createMiniEnv(computedMap) {
  const winListeners = new Map();
  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    activeElement: null,
    createElement(tag) { return createMiniNode(tag, doc); },
    getElementById(id) {
      const find = (root) => {
        for (const ch of root.children || []) {
          if (ch.id === id) return ch;
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const s = docListeners.get(type);
      if (s) s.delete(fn);
    }
  };
  doc.documentElement = createMiniNode('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = createMiniNode('head', doc);
  doc.head.isConnected = true;
  doc.body = createMiniNode('body', doc);
  doc.body.isConnected = true;

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle(el) {
      if (computedMap && computedMap.has(el)) return computedMap.get(el);
      return {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        color: '',
        borderTopColor: '',
        borderColor: '',
        borderTopWidth: '0px',
        boxShadow: 'none',
        getPropertyValue(prop) {
          return el?.style?.getPropertyValue?.(prop) || '';
        }
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const s = winListeners.get(type);
      if (s) s.delete(fn);
    },
    dispatchEvent(ev) {
      const s = winListeners.get(String(ev?.type || ''));
      if (!s) return true;
      for (const fn of Array.from(s)) fn(ev);
      return true;
    },
    _winListeners: winListeners
  };
  return { doc, win };
}

function mountMockNativeCustomizerMenu(doc, wrapInnerCard = false) {
  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('data-radix-popover-content', 'true');
  const container = wrapInnerCard ? doc.createElement('div') : menu;
  if (wrapInnerCard) menu.appendChild(container);
  for (const label of ['分组方式 项目', '排序方式 最近更新', '筛选条件', '仅限已归档', '高级']) {
    const item = doc.createElement('button');
    item.setAttribute('role', 'menuitem');
    item.textContent = label;
    container.appendChild(item);
  }
  doc.body.appendChild(menu);
  return { menu, container };
}

test('1. sidebar-recent submenu CSS consumes colors.js theme-engine tokens and has zero bare --popover declarations', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'sidebar-recent.js'), 'utf8');
  assert.doesNotMatch(src, /(?:background|color|border)[^;\n]*:\s*var\(--popover(?:-foreground)?\b/);
  assert.match(src, /\.ag-sbr-submenu\s*\{[\s\S]*?var\(--ag-sbr-native-popover-bg,\s*var\(--ag-panel-popover-bg/);
  assert.match(src, /\.ag-sbr-submenu\s*\{[\s\S]*?var\(--ag-sbr-native-popover-fg,\s*var\(--ag-panel-popover-fg,\s*var\(--ag-host-fg/);
  assert.match(src, /\.ag-sbr-submenu\s*\{[\s\S]*?var\(--ag-sbr-native-popover-border,\s*var\(--ag-host-control-border/);
  assert.match(src, /\.ag-sbr-sub-switch\[aria-checked="true"\][\s\S]*?var\(--ag-host-accent/);
  assert.match(src, /\.ag-sbr-preset-btn\[aria-pressed="true"\][\s\S]*?var\(--ag-host-accent-soft-bg/);
  assert.match(src, /\.ag-sbr-sub-switch:focus-visible[\s\S]*?outline:\s*2px solid var\(--ag-host-accent-border/);
  assert.match(src, /\.ag-sbr-radio-item:focus-visible[\s\S]*?outline:\s*2px solid var\(--ag-host-accent-border/);
});

test('2. Submenu samples adjacent native menu surface in native themes (including transparent outer wrapper)', () => {
  const computedMap = new Map();
  const { doc, win } = createMiniEnv(computedMap);
  const { menu, container } = mountMockNativeCustomizerMenu(doc, true);

  computedMap.set(menu, {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: 'rgba(0, 0, 0, 0)',
    color: 'rgb(209, 215, 224)',
    borderTopColor: 'rgba(0, 0, 0, 0)',
    borderTopWidth: '0px',
    boxShadow: 'none'
  });
  computedMap.set(container, {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: 'rgb(49, 55, 66)',
    color: 'rgb(209, 215, 224)',
    borderTopColor: 'rgb(74, 83, 98)',
    borderTopWidth: '1px',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.36)'
  });

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    theme: 'dark',
    lang: 'zh-CN',
    enabled: true,
    limit: 10
  });
  ctrl.start();
  ctrl.scanNativeCustomizerMenus();

  const entry = menu.querySelector(`[${AGSidebarRecent.MENU_ENTRY_ATTR}="true"]`);
  assert.ok(entry, 'injected Recent Sessions menu entry should exist');
  entry.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} });

  const submenu = ctrl.getSubmenuEl();
  assert.ok(submenu, 'submenu should mount');
  assert.equal(submenu.getAttribute('data-surface-source'), 'native-menu');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-bg'), 'rgb(49, 55, 66)');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-fg'), 'rgb(209, 215, 224)');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-border'), 'rgb(74, 83, 98)');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-shadow'), '0 10px 28px rgba(0, 0, 0, 0.36)');

  ctrl.dispose();
});

test('3. Custom panel background yields to colors.js theme engine and reacts live to ag-host-theme-palette-change', () => {
  const computedMap = new Map();
  const { doc, win } = createMiniEnv(computedMap);
  const { menu } = mountMockNativeCustomizerMenu(doc, false);

  computedMap.set(menu, {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: 'rgb(49, 55, 66)',
    color: 'rgb(209, 215, 224)',
    borderTopColor: 'rgb(74, 83, 98)',
    borderTopWidth: '1px',
    boxShadow: 'none'
  });

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    theme: 'dark',
    lang: 'zh-CN',
    enabled: true,
    limit: 10
  });
  ctrl.start();
  assert.equal(win._winListeners.get('ag-host-theme-palette-change')?.size, 1);

  ctrl.scanNativeCustomizerMenus();
  const entry = menu.querySelector(`[${AGSidebarRecent.MENU_ENTRY_ATTR}="true"]`);
  assert.ok(entry);
  entry.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} });

  const submenu = ctrl.getSubmenuEl();
  assert.ok(submenu);
  assert.equal(submenu.getAttribute('data-surface-source'), 'native-menu');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-bg'), 'rgb(49, 55, 66)');

  doc.documentElement.style.setProperty('--ag-custom-panel-bg', '#231942');
  win.dispatchEvent({ type: 'ag-host-theme-palette-change' });
  assert.equal(submenu.getAttribute('data-surface-source'), 'theme-engine');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-bg'), '');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-fg'), '');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-border'), '');

  doc.documentElement.style.removeProperty('--ag-custom-panel-bg');
  win.dispatchEvent({ type: 'ag-host-theme-palette-change' });
  assert.equal(submenu.getAttribute('data-surface-source'), 'native-menu');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-bg'), 'rgb(49, 55, 66)');

  ctrl.dispose();
  assert.equal(win._winListeners.get('ag-host-theme-palette-change')?.size || 0, 0);
});

test('4. Transparent / non-opaque native container falls back cleanly to theme-engine tokens', () => {
  const computedMap = new Map();
  const { doc, win } = createMiniEnv(computedMap);
  const { menu } = mountMockNativeCustomizerMenu(doc, false);

  computedMap.set(menu, {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: 'rgba(0, 0, 0, 0)',
    color: '',
    borderTopColor: '',
    borderTopWidth: '0px',
    boxShadow: 'none'
  });

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    theme: 'light',
    lang: 'en',
    enabled: true,
    limit: 5
  });
  ctrl.start();
  ctrl.scanNativeCustomizerMenus();
  const entry = menu.querySelector(`[${AGSidebarRecent.MENU_ENTRY_ATTR}="true"]`);
  assert.ok(entry);
  entry.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} });

  const submenu = ctrl.getSubmenuEl();
  assert.ok(submenu);
  assert.equal(submenu.getAttribute('data-theme'), 'light');
  assert.equal(submenu.getAttribute('data-surface-source'), 'theme-engine');
  assert.equal(submenu.style.getPropertyValue('--ag-sbr-native-popover-bg'), '');

  ctrl.dispose();
});

test('5. check-ui-theme-tokens gate passes on real repo and catches regressions cleanly', () => {
  const repoReport = auditUiThemeTokens({ rootDir: REPO_ROOT, checkDocs: true });
  assert.equal(repoReport.ok, true, `unexpected repo violations: ${JSON.stringify(repoReport.violations)}`);
  assert.ok(repoReport.filesScanned >= 40);
  assert.ok(repoReport.fixedOverlaysChecked >= 5);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-ui-theme-gate-'));
  try {
    const rendererDir = path.join(tmpDir, 'src', 'renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'bad-bare-popover.js'), `
      const css = \`
        .bad-submenu {
          position: fixed;
          background: var(--popover, #1e1f22);
          color: var(--popover-foreground, #f4f4f5);
        }
      \`;
    `);
    fs.writeFileSync(path.join(rendererDir, 'bad-hardcoded-overlay.js'), `
      const css = \`
        .bad-floating-menu {
          position: fixed;
          background: #1c1d20;
        }
      \`;
    `);
    fs.writeFileSync(path.join(rendererDir, 'good-aliased-overlay.js'), `
      const css = \`
        :root { --my-pop-bg: var(--ag-panel-popover-bg, #1c1d20); }
        .good-popover {
          position: fixed;
          background: var(--my-pop-bg);
        }
      \`;
    `);

    const badReport = auditUiThemeTokens({ rootDir: tmpDir, rendererDir, checkDocs: false });
    assert.equal(badReport.ok, false);
    const rules = badReport.violations.map((v) => `${v.rule}:${v.file}`);
    assert.ok(rules.includes('BARE_HOST_POPOVER_VAR:src/renderer/bad-bare-popover.js'));
    assert.ok(rules.includes('UNTHEMED_FIXED_OVERLAY_SURFACE:src/renderer/bad-hardcoded-overlay.js'));
    assert.equal(badReport.violations.some((v) => v.file.includes('good-aliased-overlay.js')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6. CLI npm script check:ui-theme and precondition docs contract stay wired', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['check:ui-theme'], 'node scripts/check-ui-theme-tokens.js');

  const out = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'check-ui-theme-tokens.js'), '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true
  });
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.violations.length, 0);
});

test('7. Incremental diff gate catches added bare --popover, hardcoded hex bg, inline style bg, and raw <select> without false positives', () => {
  const sampleDiff = [
    'diff --git a/src/renderer/new-widget.js b/src/renderer/new-widget.js',
    '+++ b/src/renderer/new-widget.js',
    '@@ -10,0 +11,12 @@',
    '+  background: var(--popover, #1e1f22);',
    '+  background: #1c1d20;',
    '+  el.style.backgroundColor = "#18181b";',
    '+  const html = `<div style="background: #202124">hi</div>`;',
    '+  const picker = `<select class="raw-sel"><option>A</option></select>`;',
    '+  background: var(--ag-panel-popover-bg, #1e1f22);',
    '+  background: rgba(255, 255, 255, 0.08);',
    '+  background: #ffffff;',
    '+  // background: #123456;',
    '+  const okSel = `<select data-ag-themed-select="true"></select>`;'
  ].join('\n');

  const report = auditUiThemeDiff({ diffText: sampleDiff });
  assert.equal(report.ok, false);
  const byRule = new Set(report.violations.map((v) => v.rule));
  assert.ok(byRule.has('DIFF_BARE_HOST_POPOVER_VAR'));
  assert.ok(byRule.has('DIFF_HARDCODED_SURFACE_BG'));
  assert.ok(byRule.has('DIFF_INLINE_HARDCODED_STYLE_BG'));
  assert.ok(byRule.has('DIFF_RAW_SELECT_ELEMENT'));
  assert.equal(report.violations.length, 5, `expected exactly 5 violations, got ${JSON.stringify(report.violations)}`);
});

test('8. Incremental diff gate passes cleanly on current branch diff against origin/main when available', () => {
  let hasOriginMain = false;
  try {
    execFileSync('git', ['rev-parse', '--verify', 'origin/main'], { cwd: REPO_ROOT, stdio: 'ignore', windowsHide: true });
    hasOriginMain = true;
  } catch { }
  if (!hasOriginMain) return;

  const out = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'check-ui-theme-tokens.js'), '--diff-base', 'origin/main', '--json'],
    { cwd: REPO_ROOT, encoding: 'utf8', windowsHide: true }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true, `unexpected diff violations: ${JSON.stringify(parsed.violations)}`);
  assert.equal(parsed.violations.length, 0);
});

test('9. build-renderer exposes non-blocking CLI UI theme advisory without aborting builds', () => {
  const buildSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'build-renderer.js'), 'utf8');
  assert.match(buildSrc, /function runNonBlockingUiThemeAdvisory\(/);
  assert.match(buildSrc, /AG_SKIP_UI_THEME_WARN/);
  assert.match(buildSrc, /if \(!isIdeArg\)\s*\{\s*runNonBlockingUiThemeAdvisory\(/);

  const buildMod = require('../scripts/build-renderer');
  assert.equal(typeof buildMod.runNonBlockingUiThemeAdvisory, 'function');
  const prevExit = process.exitCode;
  try {
    const res = buildMod.runNonBlockingUiThemeAdvisory({ strict: false });
    assert.equal(res.ok, true);
    assert.equal(process.exitCode, prevExit);
  } finally {
    process.exitCode = prevExit;
  }
});
