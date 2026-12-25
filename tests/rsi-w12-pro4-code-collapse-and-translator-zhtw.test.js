'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const collapseMod = require('../src/renderer/code-block-collapse.js');
const wsMod = require('../src/renderer/work-steps-translator.js');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createCollapseDom() {
  const docListeners = new Map();
  const observedRecords = [];
  const observers = [];

  function matchesSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
      if (part.startsWith('#')) return el.id === part.slice(1);
      if (part.startsWith('.')) return String(el.className || '').split(/\s+/).includes(part.slice(1));
      const tagAttr = part.match(/^([a-zA-Z0-9_-]+)\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
      if (tagAttr) {
        if (el.tagName !== tagAttr[1].toUpperCase()) return false;
        const val = el.getAttribute(tagAttr[2]);
        if (tagAttr[3] === undefined) return val !== null;
        if (val === null) return false;
        if (tagAttr[3] === '=') return val === tagAttr[4];
        if (tagAttr[3] === '^=') return val.startsWith(tagAttr[4]);
        if (tagAttr[3] === '*=') return val.includes(tagAttr[4]);
        if (tagAttr[3] === '$=') return val.endsWith(tagAttr[4]);
        return false;
      }
      const attrOnly = part.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
      if (attrOnly) {
        const val = el.getAttribute(attrOnly[1]);
        if (attrOnly[2] === undefined) return val !== null;
        if (val === null) return false;
        if (attrOnly[2] === '=') return val === attrOnly[3];
        if (attrOnly[2] === '^=') return val.startsWith(attrOnly[3]);
        if (attrOnly[2] === '*=') return val.includes(attrOnly[3]);
        if (attrOnly[2] === '$=') return val.endsWith(attrOnly[3]);
        return false;
      }
      if (/^[a-zA-Z0-9_-]+$/.test(part)) return el.tagName === part.toUpperCase();
      return false;
    });
  }

  function makeText(value) {
    return {
      nodeType: 3,
      nodeValue: String(value ?? ''),
      get data() { return this.nodeValue; },
      set data(v) { this.nodeValue = String(v ?? ''); },
      get textContent() { return this.nodeValue; },
      set textContent(v) { this.nodeValue = String(v ?? ''); },
      parentNode: null,
      get isConnected() {
        let cur = this.parentNode;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      }
    };
  }

  function makeElement(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const childNodes = [];
    const el = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      className: '',
      type: '',
      style: {},
      parentNode: null,
      childNodes,
      get children() {
        return childNodes.filter((n) => n.nodeType === 1);
      },
      get childElementCount() {
        let c = 0;
        for (let i = 0; i < childNodes.length; i += 1) {
          if (childNodes[i].nodeType === 1) c += 1;
        }
        return c;
      },
      get firstChild() {
        return childNodes[0] || null;
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const sibs = this.parentNode.childNodes;
        const idx = sibs.indexOf(this);
        return idx >= 0 && idx + 1 < sibs.length ? sibs[idx + 1] : null;
      },
      get nextElementSibling() {
        let cur = this.nextSibling;
        while (cur) {
          if (cur.nodeType === 1) return cur;
          cur = cur.nextSibling;
        }
        return null;
      },
      get textContent() {
        if (childNodes.length === 0) return this._rawText || '';
        return childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent)).join('');
      },
      set textContent(v) {
        childNodes.length = 0;
        this._rawText = String(v ?? '');
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') this.id = val;
        if (key === 'class') this.className = val;
      },
      getAttribute(k) {
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        attrs.delete(String(k));
      },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        childNodes.push(child);
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = childNodes.indexOf(refNode);
        if (idx < 0) return this.appendChild(newNode);
        newNode.parentNode = this;
        childNodes.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(child) {
        const idx = childNodes.indexOf(child);
        if (idx >= 0) {
          childNodes.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      click() {
        for (const fn of [...(listeners.get('click') || [])]) fn({ stopPropagation() { } });
      },
      matches(sel) {
        return matchesSelector(this, sel);
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.nodeType === 1 && matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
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
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement: makeElement,
    createTextNode: makeText,
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector(sel) {
      return doc.body ? doc.body.querySelector(sel) : null;
    },
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(type) {
      for (const fn of [...(docListeners.get(type) || [])]) fn({ type });
    }
  };
  doc.documentElement = makeElement('html');
  doc.head = makeElement('head');
  doc.body = makeElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.targets = [];
      observers.push(this);
    }
    observe(target, opts) {
      this.active = true;
      this.targets.push({ target, opts: { ...opts } });
      observedRecords.push({ observer: this, target, opts: { ...opts } });
    }
    disconnect() {
      this.active = false;
      this.targets.length = 0;
    }
  }

  const win = {
    MutationObserver: FakeMutationObserver,
    location: { href: 'http://127.0.0.1/c/split-session' }
  };

  function emitMutationFor(target, record) {
    for (const ob of observers) {
      if (!ob.active) continue;
      const matched = ob.targets.some((entry) => {
        if (record.type === 'characterData' && !entry.opts.characterData) return false;
        return entry.target === target || (typeof entry.target.contains === 'function' && entry.target.contains(target));
      });
      if (matched) ob.cb([record]);
    }
  }

  return { doc, win, observers, observedRecords, emitMutationFor };
}

function appendLongCodeBlock(doc, parent, lineCount, opts = {}) {
  const pre = doc.createElement('pre');
  if (opts.native) {
    const surface = doc.createElement('div');
    surface.className = 'md-code-surface';
    const block = doc.createElement('div');
    block.className = 'code-block';
    for (let i = 1; i <= lineCount; i += 1) {
      const line = doc.createElement('div');
      line.className = 'code-line';
      line.textContent = `const v${i} = ${i};`;
      block.appendChild(line);
    }
    surface.appendChild(block);
    pre.appendChild(surface);
    parent.appendChild(pre);
    return { pre, block };
  }
  const code = doc.createElement('code');
  const lines = [];
  for (let i = 1; i <= lineCount; i += 1) {
    lines.push(`line_${i}`);
  }
  const textNode = doc.createTextNode(lines.join('\n'));
  code.appendChild(textNode);
  pre.appendChild(code);
  parent.appendChild(pre);
  return { pre, code, textNode };
}

function createTranslatorDom(storageInit = {}) {
  const storageMap = new Map(Object.entries(storageInit));
  const getItemCalls = [];
  const winListeners = new Map();

  const localStorage = {
    getItem(k) {
      getItemCalls.push(String(k));
      return storageMap.has(String(k)) ? storageMap.get(String(k)) : null;
    },
    setItem(k, v) {
      storageMap.set(String(k), String(v));
    },
    removeItem(k) {
      storageMap.delete(String(k));
    }
  };

  class MiniNode {
    constructor(nodeType, doc) {
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.childNodes = [];
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
  }

  class MiniText extends MiniNode {
    constructor(text, doc) {
      super(3, doc);
      this.nodeValue = String(text ?? '');
    }
  }

  class MiniElement extends MiniNode {
    constructor(tagName, doc) {
      super(1, doc);
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.attributes = new Map();
      this.children = [];
      this.isContentEditable = false;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) {
      return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null;
    }
    hasAttribute(k) {
      return this.attributes.has(String(k));
    }
    removeAttribute(k) {
      this.attributes.delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      child.parentNode = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    matches(selector) {
      return String(selector || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        const attrMatch = part.match(/^\[([a-zA-Z0-9_-]+)(?:([*^]?=)"([^"]*)")?(?:\s+i)?\]$/);
        if (attrMatch) {
          const val = this.getAttribute(attrMatch[1]);
          if (val === null) return false;
          if (!attrMatch[2]) return true;
          const lhs = part.endsWith(' i]') ? val.toLowerCase() : val;
          const rhs = part.endsWith(' i]') ? attrMatch[3].toLowerCase() : attrMatch[3];
          if (attrMatch[2] === '=') return lhs === rhs;
          if (attrMatch[2] === '*=') return lhs.includes(rhs);
          if (attrMatch[2] === '^=') return lhs.startsWith(rhs);
        }
        return this.tagName === part.toUpperCase();
      });
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    body: null,
    documentElement: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createTextNode(text) { return new MiniText(text, doc); },
    createTreeWalker(rootNode) {
      const nodes = [];
      const walk = (n) => {
        if (!n) return;
        if (n.nodeType === 3) {
          nodes.push(n);
          return;
        }
        for (const ch of n.childNodes || []) walk(ch);
      };
      walk(rootNode);
      let idx = 0;
      return {
        nextNode() {
          return idx < nodes.length ? nodes[idx++] : null;
        }
      };
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    localStorage,
    location: { href: 'http://127.0.0.1/c/w12-pro4' },
    requestAnimationFrame(fn) {
      const t = setTimeout(fn, 0);
      t.unref?.();
      return t;
    },
    cancelAnimationFrame(id) {
      clearTimeout(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of Array.from(winListeners.get(type) || [])) {
        fn({ type, ...ev });
      }
    },
    getListenerCount(type) {
      return (winListeners.get(type) || new Set()).size;
    }
  };

  return { doc, win, localStorage, getItemCalls };
}

test('R12-07-1: pruneDetachedBars >600 capacity eviction strips collapse attributes on connected nodes and restores full code display', () => {
  const { doc, win } = createCollapseDom();
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const totalCount = collapseMod.MAX_BAR_MAP_ENTRIES + 5;
  const entries = [];
  for (let i = 0; i < totalCount; i += 1) {
    const isNative = i < 3;
    const item = appendLongCodeBlock(doc, chat, 16, { native: isNative });
    if (i === 0) {
      const extBar = doc.createElement('div');
      extBar.setAttribute('data-ag-cb-bar', 'true');
      chat.appendChild(extBar);
      item.extBar = extBar;
    }
    entries.push(item);
  }

  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });

  ctrl.scanOnce({ onlyPres: entries.map((e) => e.pre), force: true });

  assert.equal(ctrl.getStats().barMapSize, collapseMod.MAX_BAR_MAP_ENTRIES);

  for (let i = 0; i < 5; i += 1) {
    const evicted = entries[i];
    assert.equal(evicted.pre.isConnected, true);
    assert.equal(evicted.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), null);
    assert.equal(evicted.pre.getAttribute(collapseMod.CODE_COLLAPSE_ENHANCED_ATTR), null);
    assert.equal(evicted.pre.getAttribute('data-ag-code-plain'), null);
    assert.equal(evicted.pre.getAttribute(collapseMod.CODE_COLLAPSE_USER_ATTR), null);
    assert.equal(evicted.pre.getAttribute('data-ag-code-lines'), null);
    if (evicted.block) {
      assert.equal(evicted.block.getAttribute(collapseMod.CODE_COLLAPSE_TARGET_ATTR), null);
    }
    const nextEl = evicted.pre.nextElementSibling;
    assert.notEqual(nextEl && nextEl.getAttribute(collapseMod.CODE_COLLAPSE_BAR_ATTR), 'true');
  }

  assert.equal(entries[0].extBar.parentNode, chat);
  assert.equal(entries[0].extBar.getAttribute('data-ag-cb-placement'), 'fallback-bar');

  for (let i = 5; i < totalCount; i += 1) {
    const kept = entries[i];
    assert.equal(kept.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
    assert.equal(kept.pre.getAttribute(collapseMod.CODE_COLLAPSE_ENHANCED_ATTR), 'true');
    const bar = kept.pre.nextElementSibling;
    assert.ok(bar && bar.getAttribute(collapseMod.CODE_COLLAPSE_BAR_ATTR) === 'true');
  }

  ctrl.dispose();
});

test('R12-07-2: MutationObserver enables characterData and collapses streaming plain text growth inside pre without false triggers outside', async () => {
  const { doc, win, observedRecords, emitMutationFor } = createCollapseDom();
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const paragraph = doc.createElement('p');
  const proseText = doc.createTextNode('streaming prose');
  paragraph.appendChild(proseText);
  chat.appendChild(paragraph);

  const { pre, textNode } = appendLongCodeBlock(doc, chat, 5);

  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });
  ctrl.start();

  assert.equal(observedRecords.length, 1);
  assert.equal(observedRecords[0].opts.childList, true);
  assert.equal(observedRecords[0].opts.subtree, true);
  assert.equal(observedRecords[0].opts.characterData, true);
  assert.equal(pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), null);

  proseText.nodeValue += '\nmore prose';
  emitMutationFor(proseText, { type: 'characterData', target: proseText, addedNodes: [], removedNodes: [] });
  await sleep(260);
  assert.equal(pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), null);

  const grownLines = Array.from({ length: 16 }, (_, idx) => `stream_line_${idx + 1}`).join('\n');
  textNode.nodeValue = grownLines;
  emitMutationFor(textNode, { type: 'characterData', target: textNode, addedNodes: [], removedNodes: [] });

  await sleep(700);
  assert.equal(pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(pre.getAttribute('data-ag-code-lines'), '16');
  const bar = pre.nextElementSibling;
  assert.ok(bar && bar.getAttribute(collapseMod.CODE_COLLAPSE_BAR_ATTR) === 'true');
  assert.ok(bar.querySelector('.ag-cc-meta').textContent.includes('16'));

  textNode.nodeValue = Array.from({ length: 22 }, (_, idx) => `stream_line_${idx + 1}`).join('\n');
  emitMutationFor(textNode, { type: 'characterData', target: textNode, addedNodes: [], removedNodes: [] });
  await sleep(700);
  assert.equal(pre.getAttribute('data-ag-code-lines'), '22');
  assert.ok(bar.querySelector('.ag-cc-meta').textContent.includes('22'));

  ctrl.dispose();
});

test('R12-07-3: split view observes and scans all active conversation-view panes simultaneously and adapts to dynamic second pane', async () => {
  const { doc, win, observedRecords, emitMutationFor } = createCollapseDom();

  function buildSplitPane(paneName) {
    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    const msgWrap = doc.createElement('div');
    msgWrap.className = 'overflow-y-auto';
    const turn = doc.createElement('div');
    turn.setAttribute('data-turn-index', paneName);
    msgWrap.appendChild(turn);
    const compWrap = doc.createElement('div');
    const comp = doc.createElement('div');
    comp.setAttribute('contenteditable', 'true');
    compWrap.appendChild(comp);
    conv.appendChild(msgWrap);
    conv.appendChild(compWrap);
    doc.body.appendChild(conv);
    return { conv, msgWrap, turn, comp };
  }

  const leftPane = buildSplitPane('left');
  const rightPane = buildSplitPane('right');

  const leftInitial = appendLongCodeBlock(doc, leftPane.turn, 15, { native: true });
  const rightInitial = appendLongCodeBlock(doc, rightPane.turn, 18, { native: true });

  const roots = collapseMod.resolveChatObserveRoots(doc);
  assert.equal(roots.length, 2);
  assert.equal(roots[0], leftPane.msgWrap);
  assert.equal(roots[1], rightPane.msgWrap);
  assert.equal(roots[0].contains(leftPane.comp), false);
  assert.equal(roots[1].contains(rightPane.comp), false);

  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });
  ctrl.start();

  assert.equal(ctrl.getStats().observedTargetCount, 2);
  assert.equal(observedRecords.length, 2);
  assert.equal(observedRecords[0].target, leftPane.msgWrap);
  assert.equal(observedRecords[1].target, rightPane.msgWrap);
  assert.equal(observedRecords[0].opts.characterData, true);
  assert.equal(observedRecords[1].opts.characterData, true);

  assert.equal(leftInitial.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(rightInitial.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.ok(leftInitial.pre.nextElementSibling.getAttribute(collapseMod.CODE_COLLAPSE_BAR_ATTR) === 'true');
  assert.ok(rightInitial.pre.nextElementSibling.getAttribute(collapseMod.CODE_COLLAPSE_BAR_ATTR) === 'true');

  const rightAdded = appendLongCodeBlock(doc, rightPane.turn, 14);
  emitMutationFor(rightPane.turn, {
    type: 'childList',
    target: rightPane.turn,
    addedNodes: [rightAdded.pre],
    removedNodes: []
  });
  await sleep(300);
  assert.equal(rightAdded.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');

  const thirdPane = buildSplitPane('third');
  const thirdCode = appendLongCodeBlock(doc, thirdPane.turn, 17);
  ctrl.scanOnce();
  assert.equal(ctrl.getStats().observedTargetCount, 3);
  assert.equal(thirdCode.pre.getAttribute(collapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');

  ctrl.dispose();
});

test('R12-08-1: all four local dictionaries provide idiomatic zh-TW mappings with full key parity and runtime switching', () => {
  const tables = [
    wsMod.ACTION_PREFIX_MAP,
    wsMod.FIXED_SUMMARY_CLAUSE_MAP,
    wsMod.SUBAGENT_TYPE_MAP,
    wsMod.WORK_STEPS_ZH_DICT
  ];
  for (const tbl of tables) {
    assert.ok(tbl && tbl['zh-CN'] && tbl['zh-TW']);
    assert.deepEqual(Object.keys(tbl['zh-TW']).sort(), Object.keys(tbl['zh-CN']).sort());
  }

  assert.equal(wsMod.ACTION_PREFIX_MAP['zh-TW'].running, '正在執行');
  assert.equal(wsMod.ACTION_PREFIX_MAP['zh-TW'].ran, '已執行');
  assert.equal(wsMod.FIXED_SUMMARY_CLAUSE_MAP['zh-TW']['read file'], '讀取檔案');
  assert.equal(wsMod.SUBAGENT_TYPE_MAP['zh-TW'].research, '研究代理');
  assert.equal(wsMod.SUBAGENT_TYPE_MAP['zh-TW'].reviewer, '審查代理');
  assert.equal(wsMod.WORK_STEPS_ZH_DICT['zh-TW'].thinking, '思考中');
  assert.equal(wsMod.WORK_STEPS_ZH_DICT['zh-TW'].lessThanOneMin, '不到 1 分鐘');
  assert.equal(wsMod.formatDurationZh('< 1m', 'zh-TW'), '不到 1 分鐘');
  assert.equal(wsMod.formatDurationZh('1h 2m 3s', 'zh-TW'), '1 小時 2 分 3 秒');
  assert.equal(wsMod.translateFixedSummaryPhrases('Read file, ran command, explored codebase', 'zh-TW'), '讀取檔案、執行命令、已探索程式碼庫');

  const { doc, win } = createTranslatorDom();
  const scope = doc.createElement('div');
  scope.setAttribute('data-testid', 'agent-response');
  doc.body.appendChild(scope);

  const makeRow = (text) => {
    const span = doc.createElement('span');
    const tn = doc.createTextNode(text);
    span.appendChild(tn);
    scope.appendChild(span);
    return tn;
  };

  const tAction = makeRow('Running build');
  const tFixed = makeRow('Read file, edited files');
  const tThought = makeRow('Thinking for < 1m');
  const tMsg = makeRow('Message from Scout (reviewer)');
  const tStarted = makeRow('Started Worker');

  let activeLang = 'zh-TW';
  const ctrl = wsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    getTargetLang: () => activeLang
  });

  ctrl.start();
  assert.equal(tAction.nodeValue, '正在執行 build');
  assert.equal(tFixed.nodeValue, '讀取檔案、編輯檔案');
  assert.equal(tThought.nodeValue, '思考中 不到 1 分鐘');
  assert.equal(tMsg.nodeValue, '來自 Scout (審查代理) 的訊息');
  assert.equal(tStarted.nodeValue, '已啟動 Worker');

  activeLang = 'zh-CN';
  ctrl.notifyLanguageChange('zh-CN');
  assert.equal(tAction.nodeValue, '正在运行 build');
  assert.equal(tFixed.nodeValue, '读取文件、编辑文件');
  assert.equal(tThought.nodeValue, '思考中 不到 1 分钟');
  assert.equal(tMsg.nodeValue, '来自 Scout (审查代理) 的消息');
  assert.equal(tStarted.nodeValue, '已启动 Worker');

  ctrl.dispose();
});

test('R12-08-2: flushMicroBatch clears queuedSnapshotByNode and processedStateByNode when dropping cross-locale queued items', async () => {
  const { doc, win } = createTranslatorDom();
  const scope = doc.createElement('div');
  scope.setAttribute('data-testid', 'agent-response');
  const thoughtWrap = doc.createElement('div');
  thoughtWrap.setAttribute('data-ag-thought-body', 'true');
  const p = doc.createElement('p');
  const textNode = doc.createTextNode('Inspecting split pane renderer lifecycle carefully');
  p.appendChild(textNode);
  thoughtWrap.appendChild(p);
  scope.appendChild(thoughtWrap);
  doc.body.appendChild(scope);

  let activeLang = 'zh-CN';
  const batchCalls = [];
  const ctrl = wsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    microBatchDelayMs: 30,
    getTargetLang: () => activeLang,
    translateBatch: async ({ texts, targetLang }) => {
      batchCalls.push({ texts: texts.slice(), targetLang });
      const translations = {};
      for (const txt of texts) {
        translations[txt] = targetLang === 'zh-TW'
          ? '仔細檢查分割視窗渲染生命週期'
          : '仔细检查分屏渲染生命周期';
      }
      return { ok: true, translations };
    }
  });

  ctrl.start();
  assert.equal(ctrl.getStats().pendingCount, 1);

  activeLang = 'zh-TW';
  await sleep(60);
  assert.equal(batchCalls.length, 0);
  assert.equal(ctrl.getStats().pendingCount, 0);
  assert.equal(textNode.nodeValue, 'Inspecting split pane renderer lifecycle carefully');

  activeLang = 'zh-CN';
  ctrl.scanNow(scope);
  await sleep(60);
  assert.equal(batchCalls.length, 1);
  assert.equal(batchCalls[0].targetLang, 'zh-CN');
  assert.equal(textNode.nodeValue, '仔细检查分屏渲染生命周期');

  const p2 = doc.createElement('p');
  const textNode2 = doc.createTextNode('Verifying cross locale queue eviction behavior');
  p2.appendChild(textNode2);
  thoughtWrap.appendChild(p2);

  ctrl.scanNow(p2);
  assert.equal(ctrl.getStats().pendingCount, 1);
  activeLang = 'zh-TW';
  await sleep(60);
  assert.equal(batchCalls.length, 1);

  ctrl.scanNow(p2);
  await sleep(60);
  assert.equal(batchCalls.length, 2);
  assert.equal(batchCalls[1].targetLang, 'zh-TW');
  assert.equal(textNode2.nodeValue, '仔細檢查分割視窗渲染生命週期');

  ctrl.dispose();
});

test('R12-08-3: agy_i18n_enabled is cached in memory to eliminate synchronous localStorage reads on streaming hot path', () => {
  const { doc, win, localStorage, getItemCalls } = createTranslatorDom({
    agy_i18n_enabled: 'true'
  });

  const scope = doc.createElement('div');
  scope.setAttribute('data-testid', 'agent-response');
  doc.body.appendChild(scope);

  for (let i = 0; i < 60; i += 1) {
    const span = doc.createElement('span');
    span.appendChild(doc.createTextNode(`Read file`));
    scope.appendChild(span);
  }

  const ctrl = wsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    getTargetLang: () => 'zh-TW'
  });

  ctrl.start();
  for (let round = 0; round < 10; round += 1) {
    ctrl.scanNow(scope);
  }

  const agyReadsAfterHotPath = getItemCalls.filter((k) => k === 'agy_i18n_enabled').length;
  assert.equal(agyReadsAfterHotPath, 1);
  assert.equal(scope.children[0].childNodes[0].nodeValue, '讀取檔案');
  assert.equal(win.getListenerCount('storage'), 1);

  localStorage.setItem('agy_i18n_enabled', 'false');
  win.dispatchEvent('storage', { key: 'agy_i18n_enabled', newValue: 'false' });
  assert.equal(ctrl.getStats().active, false);
  const agyReadsAfterStorageEvent = getItemCalls.filter((k) => k === 'agy_i18n_enabled').length;
  assert.equal(agyReadsAfterStorageEvent, 2);

  localStorage.setItem('agy_i18n_enabled', 'true');
  ctrl.notifyLanguageChange('zh-CN');
  assert.equal(ctrl.getStats().active, true);
  assert.equal(scope.children[0].childNodes[0].nodeValue, '读取文件');

  ctrl.dispose();
  assert.equal(win.getListenerCount('storage'), 0);

  const envMem = createTranslatorDom({ agy_i18n_enabled: 'true' });
  assert.equal(
    wsMod.isChineseClientOrPanelActive({
      window: envMem.win,
      getPanelLanguage: () => 'zh-TW'
    }),
    true
  );
  assert.equal(envMem.getItemCalls.length, 0);
});
