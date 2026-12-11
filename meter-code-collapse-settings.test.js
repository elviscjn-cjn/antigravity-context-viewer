'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CODE_COLLAPSE_BAR_ATTR,
  CODE_COLLAPSE_STATE_ATTR,
  CODE_COLLAPSE_STORAGE_KEY,
  readStoredPrefs,
  createCodeBlockCollapseController
} = require('./src/renderer/code-block-collapse');

test('设置界面控件与 20 语标记: template.html、context-settings-ui.js 和 main.js 均接入开关与行数设置', () => {
  const tplSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/template.html'), 'utf8');
  const uiSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/context-settings-ui.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/main.js'), 'utf8');

  assert.match(tplSrc, /id="chk-code-block-collapse"/, 'template.html 必须包含开关 chk-code-block-collapse');
  assert.match(tplSrc, /id="inp-code-collapse-threshold"/, 'template.html 必须包含行数输入 inp-code-collapse-threshold');
  assert.match(tplSrc, /data-i18n="settings\.codeCollapse\.title"/, 'template.html 必须走 data-i18n');

  assert.match(uiSrc, /id="ag-ns-row-code-collapse-enabled"/, 'context-settings-ui.js 必须包含长代码块折叠开关行');
  assert.match(uiSrc, /id="ag-ns-sw-codeCollapseEnabled"/, 'context-settings-ui.js 必须包含开关按钮');
  assert.match(uiSrc, /id="ag-ns-row-code-collapse-threshold"/, 'context-settings-ui.js 必须包含折叠行数设置行');
  assert.match(uiSrc, /id="ag-ns-input-codeCollapseThreshold"/, 'context-settings-ui.js 必须包含折叠行数输入框');
  assert.match(uiSrc, /data-i18n="settings\.codeCollapse\.title"/, '新设置 UI 标题必须绑定 data-i18n');
  assert.match(uiSrc, /data-i18n="settings\.codeCollapse\.thresholdTitle"/, '新设置 UI 行数标题必须绑定 data-i18n');

  assert.match(mainSrc, /codeCollapseEnabled/, 'main.js 必须同步 codeCollapseEnabled 设置状态');
  assert.match(mainSrc, /codeCollapseThresholdLines/, 'main.js 必须同步 codeCollapseThresholdLines 设置状态');
  assert.match(mainSrc, /ag_code_collapse_prefs_v1|CODE_COLLAPSE_STORAGE_KEY/, 'main.js 必须读写 ag_code_collapse_prefs_v1');
});

test('设置热更新行为: 默认开启 12 行，关闭立刻恢复原样，调高阈值立刻展开对应代码块并持久化', () => {
  const storageMap = new Map();
  const fakeWin = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
      removeItem: (k) => { storageMap.delete(k); }
    }
  };

  function makeEl(tag, doc) {
    const attrs = new Map();
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(), id: '', className: '', textContent: '', style: {},
      parentNode: null, children: [], ownerDocument: doc,
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null;
      },
      get nextElementSibling() { return this.nextSibling; },
      setAttribute(k, v) { attrs.set(String(k), String(v)); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; },
      insertBefore(n, ref) { if (!ref) return this.appendChild(n); if (n.parentNode) n.parentNode.removeChild(n); const i = this.children.indexOf(ref); if (i < 0) return this.appendChild(n); n.parentNode = this; this.children.splice(i, 0, n); return n; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; },
      addEventListener() {}, removeEventListener() {},
      closest() { return null; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if ((sel === 'pre' && ch.tagName === 'PRE') || (sel === 'code' && ch.tagName === 'CODE') || (sel === '.code-line' && ch.className === 'code-line') || (sel === '.ag-cc-meta' && ch.className === 'ag-cc-meta') || (sel === 'button[data-ag-cc-action="toggle"]' && ch.getAttribute('data-ag-cc-action') === 'toggle') || (sel === 'button[data-ag-cc-action="copy"]' && ch.getAttribute('data-ag-cc-action') === 'copy')) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  }
  const doc = {
    hidden: false, visibilityState: 'visible', head: null, body: null,
    createElement(t) { return makeEl(t, doc); },
    getElementById(id) {
      const find = (n) => { if (!n) return null; if (n.id === id) return n; for (const c of n.children) { const h = find(c); if (h) return h; } return null; };
      return find(doc.head) || find(doc.body);
    },
    querySelector() { return null; },
    querySelectorAll(s) { return doc.body.querySelectorAll(s); },
    addEventListener() {}, removeEventListener() {}
  };
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);

  const makePre = (n) => {
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    code.textContent = Array.from({ length: n }, (_, i) => `row ${i + 1}`).join('\n');
    pre.appendChild(code);
    doc.body.appendChild(pre);
    return pre;
  };

  const pre15 = makePre(15);
  const pre25 = makePre(25);

  const ctrl = createCodeBlockCollapseController({ document: doc, window: fakeWin, lang: 'zh-CN' });
  ctrl.start();
  // #161 极简默认关闭，开启后默认 12 行生效
  assert.equal(ctrl.getPrefs().enabled, false);
  assert.equal(ctrl.getPrefs().thresholdLines, 12);
  assert.equal(pre15.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);
  ctrl.setPrefs({ enabled: true, thresholdLines: 12 }, { persist: true });
  assert.equal(ctrl.getPrefs().enabled, true);
  assert.equal(pre15.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(pre25.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');

  // 调整阈值到 20 并持久化：15 行立即恢复原样，25 行保持折叠
  ctrl.setPrefs({ enabled: true, thresholdLines: 20 }, { persist: true });
  assert.equal(readStoredPrefs(fakeWin).thresholdLines, 20);
  assert.equal(pre15.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(pre15.nextElementSibling, pre25);
  assert.equal(pre25.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');

  // 关闭开关并持久化：25 行也立即恢复原样，移除底部操作栏
  ctrl.setPrefs({ enabled: false, thresholdLines: 20 }, { persist: true });
  assert.equal(readStoredPrefs(fakeWin).enabled, false);
  assert.equal(pre25.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(pre25.nextElementSibling, null);

  // 重新开启且改回 12 行：两者均立即恢复折叠
  ctrl.setPrefs({ enabled: true, thresholdLines: 12 }, { persist: true });
  assert.equal(pre15.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(pre25.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(pre25.nextElementSibling.getAttribute(CODE_COLLAPSE_BAR_ATTR), 'true');

  ctrl.dispose();
});
