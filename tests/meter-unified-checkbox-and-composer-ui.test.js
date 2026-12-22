'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
const portalMod = require('../src/renderer/quick-issue-pr-portal.js');
const uiFeedbackMod = require('../src/renderer/ui-feedback.js');

function createGliderMiniDom() {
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
        offsetLeft: 0,
        offsetTop: 0,
        offsetWidth: 160,
        offsetHeight: 26,
        _textContent: '',
        focus() { doc.activeElement = el; },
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
              if (/^[a-zA-Z]+$/.test(s)) return el.tagName === s.toUpperCase();
              return false;
            });
        },
        closest(sel) {
          let cur = el;
          while (cur) {
            if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
            cur = cur.parentElement;
          }
          return null;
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
          const ev = { type, target: extra.target || el, stopPropagation() {}, preventDefault() {}, ...extra };
          for (const fn of (listeners.get(type) || []).slice()) fn(ev);
        },
        click() {
          if (el.disabled) return;
          el.dispatchEvent('click', { target: el });
          let p = el.parentElement;
          while (p) {
            p.dispatchEvent('click', { target: el });
            p = p.parentElement;
          }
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
  return doc;
}

test('1. 社区直通提交工作台 CSS 100% 对齐原生深碳/纯白设计语言：零毛玻璃模糊、零旧版墨绿/亮蓝框、定制复选框与禁止误选', () => {
  const css = portalMod.buildQuickPortalCss();
  const modalSliceStart = css.indexOf('.acv-qsm-backdrop {');
  assert.ok(modalSliceStart >= 0, 'buildQuickPortalCss 必须包含 .acv-qsm-backdrop 样式段');
  const modalCss = css.slice(modalSliceStart);

  // 1a. 深碳/纯白表面、宿主字体继承与零 backdrop-filter 模糊
  assert.match(modalCss, /--acv-qsm-bg:\s*var\(--ag-panel-card,\s*#18181b\)/, '深色弹窗主底色必须对齐原生深碳 #18181b');
  assert.match(modalCss, /--acv-qsm-input-bg:\s*rgba\(255,\s*255,\s*255,\s*0\.035\)/, '深色内凹输入框必须采用 rgba(255,255,255,0.035)');
  assert.match(modalCss, /--acv-qsm-border:\s*rgba\(255,\s*255,\s*255,\s*0\.09\)/, '深色极细边框必须采用 rgba(255,255,255,0.09)');
  assert.match(modalCss, /--acv-qsm-input-focus:\s*rgba\(255,\s*255,\s*255,\s*0\.24\)/, '深色聚焦边框必须采用克制中性亮边 rgba(255,255,255,0.24)');
  assert.match(modalCss, /font-family:\s*var\(--ag-host-font-family,/, '弹窗字体必须优先继承 --ag-host-font-family');
  assert.doesNotMatch(modalCss, /backdrop-filter:\s*blur\(/, '必须移除拖慢帧率的 backdrop-filter: blur');
  assert.doesNotMatch(modalCss, /#131820|#181b21/i, '严禁残留偏青蓝冷灰底色 #131820 / #181b21');

  // 浅色模式纯白底色与 #f4f4f5 内凹区
  assert.match(modalCss, /--acv-qsm-bg:\s*#ffffff/, '浅色模式主底色必须为清爽纯白 #ffffff');
  assert.match(modalCss, /--acv-qsm-input-bg:\s*#f4f4f5/, '浅色模式内凹区必须为 #f4f4f5');
  assert.match(modalCss, /--acv-qsm-border:\s*rgba\(0,\s*0,\s*0,\s*0\.10\)/, '浅色模式边框必须为 rgba(0,0,0,0.10)');

  // 1b. 彻底移除旧版刺眼墨绿/亮蓝硬编码强调框变量
  assert.doesNotMatch(
    modalCss,
    /--acv-qsm-accent-pr\b|--acv-qsm-accent-issue\b/,
    '工作台模态框不得再使用旧版刺眼大面积绿框/亮蓝框变量'
  );

  // 1c. 状态横幅保持克制中性微边卡片 + 6px 状态绿点，不再整条刷绿
  assert.match(modalCss, /\.acv-qsm-status-dot\s*\{[\s\S]*?width:\s*6px;[\s\S]*?height:\s*6px;/, '状态横幅必须包含左侧 6px 状态圆点');
  assert.match(
    modalCss,
    /\.acv-qsm-status-row\[data-tone="ready"\]\s*\{[\s\S]*?border-color:\s*var\(--acv-qsm-border\);[\s\S]*?background:\s*var\(--acv-qsm-surface\);/,
    '已连接状态条必须保持克制中性微边底色，严禁整条刷成墨绿底'
  );

  // 1d. 主/次操作按钮高质感实心与同高 8px 圆角中性微边
  assert.match(modalCss, /--acv-qsm-primary-bg:\s*#ececef/, '深色主提交按钮必须采用高质感浅亮实心 #ececef');
  assert.match(modalCss, /--acv-qsm-primary-fg:\s*#141417/, '深色主提交按钮文字必须采用高对比深碳 #141417');
  assert.match(modalCss, /--acv-qsm-btn-bg:\s*rgba\(255,\s*255,\s*255,\s*0\.04\)/, '次操作按钮背景必须采用 rgba(255,255,255,0.04)');
  assert.match(modalCss, /--acv-qsm-btn-border:\s*rgba\(255,\s*255,\s*255,\s*0\.10\)/, '次操作按钮边框必须采用 rgba(255,255,255,0.10)');
  assert.match(modalCss, /--acv-qsm-btn-hover:\s*rgba\(255,\s*255,\s*255,\s*0\.08\)/, '次操作按钮悬停必须采用 rgba(255,255,255,0.08)');
  assert.match(
    modalCss,
    /\.acv-qsm-btn-secondary,\s*\.acv-qsm-btn-x\s*\{[\s\S]*?height:\s*34px;[\s\S]*?border-radius:\s*8px;/,
    '次操作按钮必须统一为同高 34px、8px 圆角'
  );

  // 1e. 定制原生级圆角复选框（appearance: none + 15x15 + 4px 圆角 + 140ms 过渡 + 单色矢量勾）与外层 label user-select: none
  assert.match(
    modalCss,
    /\.acv-qsm-checkbox-label\s*\{[\s\S]*?cursor:\s*pointer;[\s\S]*?user-select:\s*none;[\s\S]*?-webkit-user-select:\s*none;/,
    '复选框外层 label 必须具备 user-select: none 防止点击选中出高亮色块'
  );
  assert.match(
    modalCss,
    /\.acv-qsm-backdrop input\[type="checkbox"\],\s*\.acv-qsm-checkbox\s*\{[\s\S]*?appearance:\s*none;[\s\S]*?-webkit-appearance:\s*none;[\s\S]*?width:\s*15px;[\s\S]*?height:\s*15px;[\s\S]*?border-radius:\s*4px;[\s\S]*?140ms/,
    '工作台复选框必须强制清除系统默认外观并采用 15x15px / 4px 圆角 / 140ms 过渡'
  );
  assert.match(modalCss, /--acv-qsm-chk-tick-svg:\s*url\("data:image\/svg\+xml,/, '选中态必须使用精致单色矢量 SVG 对勾');

  // 1f. textarea 窄细暗色滚动条与隐藏默认刺眼灰白三角块
  assert.match(modalCss, /\.acv-qsm-textarea\s*\{[\s\S]*?scrollbar-width:\s*thin;/, 'textarea 必须定制窄细滚动条');
  assert.match(modalCss, /\.acv-qsm-textarea::-webkit-resizer\s*\{[\s\S]*?background-color:\s*transparent;/, 'textarea 必须隐藏刺眼的系统灰白默认 resizer 块');
});

test('2. 顶部 [提意见 · Issue | 加功能 · PR] 单槽轨道接入 attachMagneticSegmentedGlider 磁吸追随与平滑切换，且自包含注入样式', async () => {
  const prevGlider = globalThis.attachMagneticSegmentedGlider;
  globalThis.attachMagneticSegmentedGlider = uiFeedbackMod.attachMagneticSegmentedGlider;
  const doc = createGliderMiniDom();

  try {
    const ctrl = portalMod.createQuickSubmitModalController({
      document: doc,
      getStatus: async () => ({ ok: true, ghAvailable: true, ghAuthenticated: true, ghLogin: 'elvis', hasSavedToken: false })
    });

    ctrl.open('issue');
    await new Promise((r) => setTimeout(r, 15));

    // 自包含样式表已自动注入 document.head
    const injectedStyle = doc.getElementById('acv-quick-issue-pr-portal-doc-style');
    assert.ok(injectedStyle, '打开内嵌工作台时应确保宿主 document.head 挂载样式表');

    const modal = ctrl.getModalElement();
    const tablist = modal.querySelector('[data-testid="acv-submit-tablist"]');
    assert.ok(tablist, '应渲染单槽分段轨道容器 acv-submit-tablist');
    assert.equal(tablist.getAttribute('data-ag-magnetic-seg'), 'true', '顶部页签栏必须挂载磁吸分段滑块标记');
    assert.equal(tablist.getAttribute('data-ag-magnetic-active'), 'true', '顶部页签栏必须启用磁吸激活底块');

    const hoverPill = tablist.querySelector('.ag-seg-hover-pill');
    const activePill = tablist.querySelector('.ag-seg-active-pill');
    assert.ok(hoverPill && activePill, '单槽轨道内必须生成 .ag-seg-hover-pill 与 .ag-seg-active-pill');
    assert.equal(activePill.getAttribute('data-active-index'), '0', '初始打开 Issue 页签时滑块索引应为 0');

    const tabIssue = modal.querySelector('[data-testid="acv-submit-tab-issue"]');
    const tabPr = modal.querySelector('[data-testid="acv-submit-tab-pr"]');
    tabIssue.offsetLeft = 3;
    tabIssue.offsetTop = 3;
    tabPr.offsetLeft = 263;
    tabPr.offsetTop = 3;

    // 鼠标指针悬停至 PR 页签 -> hoverPill 实时追随到索引 1
    tablist.dispatchEvent('pointerover', { target: tabPr });
    assert.equal(hoverPill.getAttribute('data-hover-active'), 'true');
    assert.equal(hoverPill.getAttribute('data-hover-index'), '1');
    assert.equal(hoverPill.style.transform, 'translate3d(263px, 3px, 0)');

    // 鼠标移出轨道 -> hoverPill 消隐
    tablist.dispatchEvent('pointerleave', { target: tablist });
    assert.equal(hoverPill.getAttribute('data-hover-active'), 'false');
    assert.equal(hoverPill.style.opacity, '0');

    // 点击切换到 PR 页签 -> activePill 平滑切换到索引 1，且复选框与状态绿点挂载完整
    tabPr.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ctrl.getActiveTab(), 'pr');
    assert.equal(activePill.getAttribute('data-active-index'), '1');
    assert.equal(activePill.style.transform, 'translate3d(263px, 3px, 0)');

    const prCheckbox = modal.querySelector('[data-testid="acv-pr-checklist-checkbox"]');
    const tokenCheckbox = modal.querySelector('[data-testid="acv-submit-token-save"]');
    const statusDot = modal.querySelector('[data-testid="acv-submit-status-dot"]');
    assert.ok(prCheckbox.classList.contains('acv-qsm-checkbox'), 'PR 任务清单复选框必须挂载 acv-qsm-checkbox 类');
    assert.ok(tokenCheckbox.classList.contains('acv-qsm-checkbox'), 'Token 保存复选框必须挂载 acv-qsm-checkbox 类');
    assert.equal(prCheckbox.parentElement.classList.contains('acv-qsm-checkbox-label'), true);
    assert.ok(statusDot, '状态横幅必须渲染 6px 状态绿点节点');

    ctrl.dispose();
  } finally {
    if (prevGlider === undefined) delete globalThis.attachMagneticSegmentedGlider;
    else globalThis.attachMagneticSegmentedGlider = prevGlider;
  }
});

test('3. 全项目清零浏览器裸原生复选框与单选框：所有样式域均提供 appearance: none 定制基线，零裸 accent-color 复选框', () => {
  const stylesCss = fs.readFileSync(path.join(RENDERER_DIR, 'styles.css'), 'utf8');
  const uiFeedbackSrc = fs.readFileSync(path.join(RENDERER_DIR, 'ui-feedback.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(RENDERER_DIR, 'context-settings-ui.js'), 'utf8');
  const hostSettingsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'host-settings.js'), 'utf8');
  const sessionExportSrc = fs.readFileSync(path.join(RENDERER_DIR, 'session-export.js'), 'utf8');
  const composerDraftsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'composer-drafts.js'), 'utf8');
  const portalSrc = fs.readFileSync(path.join(RENDERER_DIR, 'quick-issue-pr-portal.js'), 'utf8');

  // 3a. 主面板 styles.css 必须同时提供全局 input[type="checkbox"] 与 input[type="radio"] 的 appearance: none 定制基线
  assert.match(stylesCss, /input\[type="checkbox"\]\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(stylesCss, /input\[type="radio"\]\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(stylesCss, /\.ctx-speed-rank-check\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(stylesCss, /\.dock-aux-autofold-check input\s*\{[\s\S]{0,120}?appearance:\s*none;/);

  // 3b. 公共交互层 ui-feedback.js 必须覆盖 #acv-quick-submit-modal 并提供零优先级 checkbox/radio 兜底基线
  assert.ok(uiFeedbackSrc.includes("'#acv-quick-submit-modal '"), 'ui-feedback LIGHT_SCOPES 应覆盖 #acv-quick-submit-modal');
  assert.match(uiFeedbackSrc, /:where\(\$\{scopePrefix\}input\[type="checkbox"\][\s\S]*?appearance:\s*none;/);
  assert.match(uiFeedbackSrc, /:where\(\$\{scopePrefix\}input\[type="radio"\]\)/);

  // 3c. 各独立 Shadow DOM / 浮层模块（设置页、账号页、会话导出、草稿附件恢复、社区提交工作台）均彻底清除裸复选框
  assert.match(settingsUiSrc, /:where\(input\[type="checkbox"\]:not\(\.ag-ac-autoswitch-toggle\)\)[\s\S]*?appearance:\s*none;/);
  assert.match(hostSettingsSrc, /\.ag-ac-autoswitch-toggle\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(sessionExportSrc, /\.ag-se-chk input\[type="checkbox"\],\s*\.ag-se-radio input\[type="radio"\]\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(composerDraftsSrc, /\.ag-cd-files input\[type="checkbox"\]\s*\{[\s\S]{0,120}?appearance:\s*none;/);
  assert.match(portalSrc, /\.acv-qsm-backdrop input\[type="checkbox"\],\s*\.acv-qsm-checkbox\s*\{[\s\S]{0,120}?appearance:\s*none;/);

  // 3d. 扫描全项目 src/renderer/：任何包含 accent-color 的规则只允许用于 input[type="range"] / 音量进度滑条，绝不允许残留裸 checkbox/radio accent-color
  const files = fs.readdirSync(RENDERER_DIR).filter((f) => /\.(?:js|css|html)$/.test(f));
  for (const fname of files) {
    const content = fs.readFileSync(path.join(RENDERER_DIR, fname), 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes('accent-color')) continue;
      const windowSlice = lines.slice(Math.max(0, i - 8), Math.min(lines.length, i + 3)).join('\n');
      assert.equal(
        /checkbox|ag-se-radio|ag-se-chk|ag-cd-files\s+input\b|ag-ac-autoswitch-toggle|ctx-speed-rank-check|dock-aux-autofold-check/i.test(windowSlice),
        false,
        `${fname}:${i + 1} 不得对复选框/单选框使用裸浏览器 accent-color:\n${windowSlice}`
      );
    }
  }
});
