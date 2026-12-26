'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const settingsUi = require('../src/renderer/context-settings-ui');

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
  const marker = ['/', '* @INSERT_PANEL_LOCALES *', '/ {}'].join('');
  const injected = i18nSrc.replace(marker, () => JSON.stringify(bundles));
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
  const trackRootActiveElement = opts.trackRootActiveElement !== false;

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
    body: null,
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

  function setSubtreeConnected(node, connected) {
    node.isConnected = connected;
    if (!connected) {
      if (doc.activeElement === node) doc.activeElement = null;
      if (trackRootActiveElement && root && root.activeElement === node) root.activeElement = null;
    }
    for (const ch of node.children) {
      setSubtreeConnected(ch, connected);
    }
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
    let rawValue = '';
    let selStart = null;
    let selEnd = null;
    let selDir = 'none';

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
      checked: false,
      readOnly: false,
      type: '',
      maxLength: -1,
      autocomplete: '',
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 1600,
      clientHeight: 500,
      scrollWidth: 800,
      clientWidth: 600,
      get value() {
        return rawValue;
      },
      set value(v) {
        const nextStr = String(v ?? '');
        rawValue = nextStr;
        el._valueTouched = true;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          selStart = nextStr.length;
          selEnd = nextStr.length;
        }
      },
      get selectionStart() {
        return selStart;
      },
      set selectionStart(v) {
        selStart = typeof v === 'number' ? v : null;
      },
      get selectionEnd() {
        return selEnd;
      },
      set selectionEnd(v) {
        selEnd = typeof v === 'number' ? v : null;
      },
      get selectionDirection() {
        return selDir;
      },
      set selectionDirection(v) {
        selDir = String(v || 'none');
      },
      setSelectionRange(s, e, dir) {
        selStart = Number(s);
        selEnd = Number(e);
        if (dir) selDir = String(dir);
      },
      get firstChild() {
        return children[0] || null;
      },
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
        if (disabledFlag) {
          attrs.set('disabled', '');
          if (doc.activeElement === el) doc.activeElement = null;
          if (trackRootActiveElement && root && root.activeElement === el) root.activeElement = null;
        } else {
          attrs.delete('disabled');
        }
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
          el.disabled = true;
          return;
        }
        if (key === 'value' && el.tagName === 'INPUT' && !el._valueTouched) {
          rawValue = val;
          selStart = val.length;
          selEnd = val.length;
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
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete el.dataset[camel];
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        setSubtreeConnected(child, el.isConnected);
        children.push(child);
        return child;
      },
      insertBefore(child, refNode) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        setSubtreeConnected(child, el.isConnected);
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
          setSubtreeConnected(child, false);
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
        if (el.disabled) return;
        doc.activeElement = el;
        if (trackRootActiveElement && root) root.activeElement = el;
      },
      blur() {
        if (doc.activeElement === el) doc.activeElement = null;
        if (trackRootActiveElement && root && root.activeElement === el) root.activeElement = null;
        el.dispatchEvent({ type: 'blur', bubbles: false });
        el.dispatchEvent({ type: 'focusout', bubbles: true });
      },
      getRootNode() {
        return root;
      },
      _listeners: listeners
    };
    return el;
  }

  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const htmlOpenSeq = ['<', '!', '--'].join('');
  const htmlCloseSeq = ['--', '>'].join('');

  function stripMarkupNotes(input) {
    let s = String(input || '');
    while (true) {
      const a = s.indexOf(htmlOpenSeq);
      if (a < 0) break;
      const b = s.indexOf(htmlCloseSeq, a + 4);
      if (b < 0) break;
      s = s.slice(0, a) + s.slice(b + 3);
    }
    return s;
  }

  function parseIntoParent(parentEl, rawHtml) {
    const cleaned = stripMarkupNotes(rawHtml);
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
    matchMedia() {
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

  let root = null;
  root = makeElement('div');
  if (trackRootActiveElement) {
    root.activeElement = null;
  }
  doc.body = root;
  parseIntoParent(root, htmlString);

  async function flushRafs() {
    const queued = Array.from(rafs.values());
    rafs.clear();
    for (const cb of queued) cb(clockMs);
    await Promise.resolve();
  }

  return {
    root,
    doc,
    win,
    localStorage,
    flushRafs
  };
}

function scanLexicalOrdinaryComments(src, opts = {}) {
  const allowIdeDirectives = Boolean(opts.allowIdeDirectives);
  const bt = String.fromCharCode(96);
  const sq = String.fromCharCode(39);
  const dq = String.fromCharCode(34);
  const bs = String.fromCharCode(92);
  const lineTok = '/' + '/';
  const blockOpen = '/' + '*';
  const blockClose = '*' + '/';
  const htmlOpen = '<' + '!--';
  const htmlClose = '--' + '>';

  let i = 0;
  let line = 1;
  const hits = [];

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === sq || ch === dq) {
      const q = ch;
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === bs) {
          if (src[i + 1] === '\n') line += 1;
          i += 2;
        } else {
          if (src[i] === '\n') line += 1;
          i += 1;
        }
      }
      i += 1;
      continue;
    }
    if (ch === bt) {
      i += 1;
      let exprDepth = 0;
      while (i < src.length) {
        if (exprDepth === 0) {
          if (src[i] === bs) {
            if (src[i + 1] === '\n') line += 1;
            i += 2;
            continue;
          }
          if (src[i] === bt) {
            i += 1;
            break;
          }
          if (src[i] === '$' && src[i + 1] === '{') {
            exprDepth = 1;
            i += 2;
            continue;
          }
          if (src.slice(i, i + 4) === htmlOpen) {
            const endIdx = src.indexOf(htmlClose, i + 4);
            const raw = endIdx >= 0 ? src.slice(i, endIdx + 3) : src.slice(i, i + 32);
            hits.push({ line, kind: 'html', text: raw });
            if (endIdx >= 0) {
              for (const c of raw) if (c === '\n') line += 1;
              i = endIdx + 3;
              continue;
            }
          }
          if (src.slice(i, i + 2) === blockOpen) {
            const endIdx = src.indexOf(blockClose, i + 2);
            const raw = endIdx >= 0 ? src.slice(i, endIdx + 2) : src.slice(i, i + 32);
            hits.push({ line, kind: 'template_block', text: raw });
            if (endIdx >= 0) {
              for (const c of raw) if (c === '\n') line += 1;
              i = endIdx + 2;
              continue;
            }
          }
          if (src[i] === '\n') line += 1;
          i += 1;
        } else {
          if (src[i] === sq || src[i] === dq) {
            const q2 = src[i];
            i += 1;
            while (i < src.length && src[i] !== q2) {
              if (src[i] === bs) {
                if (src[i + 1] === '\n') line += 1;
                i += 2;
              } else {
                if (src[i] === '\n') line += 1;
                i += 1;
              }
            }
            i += 1;
            continue;
          }
          if (src.slice(i, i + 2) === lineTok && src[i - 1] !== ':') {
            const nl = src.indexOf('\n', i);
            const raw = nl >= 0 ? src.slice(i, nl) : src.slice(i);
            if (!(allowIdeDirectives && raw.includes('@ag-ide-exclude-'))) {
              hits.push({ line, kind: 'line', text: raw.trim() });
            }
            i = nl >= 0 ? nl : src.length;
            continue;
          }
          if (src.slice(i, i + 2) === blockOpen) {
            const endIdx = src.indexOf(blockClose, i + 2);
            const raw = endIdx >= 0 ? src.slice(i, endIdx + 2) : src.slice(i);
            const startLine = line;
            for (const c of raw) if (c === '\n') line += 1;
            if (!(allowIdeDirectives && raw.includes('@ag-'))) {
              hits.push({ line: startLine, kind: 'block', text: raw.trim() });
            }
            i = endIdx >= 0 ? endIdx + 2 : src.length;
            continue;
          }
          if (src[i] === '{') exprDepth += 1;
          else if (src[i] === '}') exprDepth -= 1;
          else if (src[i] === '\n') line += 1;
          i += 1;
        }
      }
      continue;
    }
    if (src.slice(i, i + 2) === lineTok) {
      const prevNonWs = src.slice(Math.max(0, i - 16), i).trimEnd();
      const isRegexLiteral = /(?:[=:(,[!&|?{};]|return)\s*\/[^/\n]+$/.test(prevNonWs + '/');
      if (!isRegexLiteral && src[i - 1] !== ':' && src[i - 1] !== bs) {
        const nl = src.indexOf('\n', i);
        const raw = nl >= 0 ? src.slice(i, nl) : src.slice(i);
        if (!(allowIdeDirectives && raw.includes('@ag-ide-exclude-'))) {
          hits.push({ line, kind: 'line', text: raw.trim() });
        }
        i = nl >= 0 ? nl : src.length;
        continue;
      }
    }
    if (src.slice(i, i + 2) === blockOpen && src[i - 1] !== bs) {
      const endIdx = src.indexOf(blockClose, i + 2);
      const raw = endIdx >= 0 ? src.slice(i, endIdx + 2) : src.slice(i);
      const startLine = line;
      for (const c of raw) if (c === '\n') line += 1;
      if (!(allowIdeDirectives && raw.includes('@ag-'))) {
        hits.push({ line: startLine, kind: 'block', text: raw.trim() });
      }
      i = endIdx >= 0 ? endIdx + 2 : src.length;
      continue;
    }
    i += 1;
  }
  return hits;
}

test('W44-01 Founders Gold / GitHub Star 解锁区块五态（未解锁、验证中、确认未 Star、未解锁瞬态限流、已解锁）属性与视觉类名自洽消歧', () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');
  const tZh = i18n.makeT('zh-CN');

  const css = settingsUi.buildNativeSettingsPageCss();
  assert.match(css, /\.ag-star-settings-card\[data-star-unlocked="false"\]/);
  assert.match(css, /\.ag-star-settings-card\.is-star-locked/);
  assert.match(css, /border:\s*1px\s+dashed/);

  const html = settingsUi.buildNativeSettingsPageHtml();
  const env = createVirtualDomFromHtml(html);

  const card = env.root.getElementById('ag-ns-star-badge-card');
  const themeRow = env.root.getElementById('ag-ns-row-founder-gold-theme');
  const lockedBtn = env.root.getElementById('ag-ns-btn-founder-theme-locked');
  const themeSw = env.root.getElementById('ag-ns-sw-founderGoldTheme');
  const subtitle = env.root.getElementById('ag-star-card-subtitle');
  const titleEl = env.root.getElementById('ag-star-card-title');
  const unclaimedBox = env.root.getElementById('ag-star-unclaimed-box');
  const claimedBox = env.root.getElementById('ag-star-claimed-box');
  const statusMsg = env.root.getElementById('ag-star-status-msg');

  assert.equal(card.getAttribute('data-star-unlocked'), 'false');
  assert.equal(card.getAttribute('data-star-state'), 'locked');
  assert.equal(card.classList.contains('is-star-locked'), true);
  assert.equal(card.classList.contains('is-star-unlocked'), false);
  assert.equal(themeRow.getAttribute('data-star-unlocked'), 'false');
  assert.equal(themeRow.classList.contains('is-star-locked'), true);

  settingsUi.initContextSettingsUI(env.root, { t: tZh });

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, cachedStars: 3820, cachedAt: Date.now() }
    },
    status: {
      starBadgeUi: { busy: false, statusMessage: '', statusTone: '' }
    }
  });

  assert.equal(card.getAttribute('data-star-unlocked'), 'false');
  assert.equal(card.getAttribute('data-star-locked'), 'true');
  assert.equal(card.getAttribute('data-star-state'), 'locked');
  assert.equal(card.classList.contains('is-star-locked'), true);
  assert.equal(card.classList.contains('is-locked'), true);
  assert.equal(card.classList.contains('is-star-unlocked'), false);
  assert.equal(subtitle.hidden, false);
  assert.equal(unclaimedBox.hidden, false);
  assert.equal(claimedBox.hidden, true);
  assert.equal(lockedBtn.hidden, false);
  assert.equal(themeSw.hidden, true);

  const uInput = env.root.getElementById('ag-star-username-input');
  const verifyBtn = env.root.getElementById('ag-star-btn-verify');
  uInput.focus();
  uInput.value = 'founder-candidate';
  uInput.setSelectionRange(7, 17);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, cachedStars: 3820, cachedAt: Date.now() }
    },
    status: {
      starBadgeUi: {
        busy: true,
        statusMessage: tZh('starBadge.card.verifying'),
        statusTone: ''
      }
    }
  });

  assert.equal(card.getAttribute('data-star-unlocked'), 'false');
  assert.equal(card.getAttribute('data-star-state'), 'verifying');
  assert.equal(card.getAttribute('aria-busy'), 'true');
  assert.equal(card.classList.contains('is-verifying'), true);
  assert.equal(card.classList.contains('is-star-locked'), true);
  assert.equal(verifyBtn.disabled, true);
  assert.equal(verifyBtn.getAttribute('aria-busy'), 'true');
  assert.equal(verifyBtn.textContent, tZh('starBadge.card.verifying'));
  assert.equal(uInput.disabled, false);
  assert.equal(uInput.readOnly, true);
  assert.equal(env.doc.activeElement, uInput);
  assert.equal(uInput.value, 'founder-candidate');
  assert.equal(uInput.selectionStart, 7);
  assert.equal(uInput.selectionEnd, 17);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, cachedStars: 3820, cachedAt: Date.now() }
    },
    status: {
      starBadgeUi: {
        busy: false,
        reason: 'not_starred'
      }
    }
  });

  assert.equal(card.getAttribute('data-star-unlocked'), 'false');
  assert.equal(card.getAttribute('data-star-state'), 'not_starred');
  assert.equal(card.classList.contains('is-not-starred'), true);
  assert.equal(card.classList.contains('is-transient-error'), false);
  assert.equal(statusMsg.hidden, false);
  assert.equal(statusMsg.getAttribute('data-star-status-kind'), 'not_starred');
  assert.equal(statusMsg.textContent, tZh('starBadge.status.notStarred'));
  assert.equal(uInput.readOnly, false);
  assert.equal(verifyBtn.disabled, false);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, cachedStars: 3820, cachedAt: Date.now() }
    },
    status: {
      starBadgeUi: {
        busy: false,
        statusCode: 429,
        reason: 'rate_limited'
      }
    }
  });

  assert.equal(card.getAttribute('data-star-unlocked'), 'false');
  assert.equal(card.getAttribute('data-star-state'), 'transient_error');
  assert.equal(card.getAttribute('data-star-transient-error'), 'true');
  assert.equal(card.classList.contains('is-transient-error'), true);
  assert.equal(card.classList.contains('is-not-starred'), false);
  assert.equal(statusMsg.getAttribute('data-star-status-kind'), 'transient_error');
  assert.equal(statusMsg.textContent, tZh('starBadge.status.rateLimited'));
  assert.equal(verifyBtn.disabled, false);

  uInput.blur();
  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: {
        claimed: true,
        username: 'founder-candidate',
        badgeNumber: 128,
        tier: 'founder',
        founderThemeActive: true,
        cachedStars: 3821,
        cachedAt: Date.now()
      }
    },
    status: {
      starBadgeUi: {
        busy: false,
        statusMessage: '',
        statusTone: ''
      }
    }
  });

  assert.equal(card.getAttribute('data-star-unlocked'), 'true');
  assert.equal(card.getAttribute('data-star-locked'), 'false');
  assert.equal(card.getAttribute('data-star-state'), 'unlocked');
  assert.equal(card.hasAttribute('data-star-transient-error'), false);
  assert.equal(card.classList.contains('is-star-unlocked'), true);
  assert.equal(card.classList.contains('is-unlocked'), true);
  assert.equal(card.classList.contains('is-founder-theme-on'), true);
  assert.equal(card.classList.contains('is-star-locked'), false);
  assert.equal(card.classList.contains('is-locked'), false);
  assert.equal(subtitle.hidden, true);
  assert.equal(subtitle.getAttribute('aria-hidden'), 'true');
  assert.equal(titleEl.querySelector('[data-i18n]').getAttribute('data-i18n'), 'starBadge.theme.rowTitle');
  assert.equal(titleEl.textContent, tZh('starBadge.theme.rowTitle'));
  assert.equal(unclaimedBox.hidden, true);
  assert.equal(unclaimedBox.querySelectorAll('input').length, 0);
  assert.equal(claimedBox.hidden, false);
  assert.equal(themeRow.getAttribute('data-star-unlocked'), 'true');
  assert.equal(themeRow.classList.contains('is-star-unlocked'), true);
  assert.equal(themeRow.classList.contains('is-star-locked'), false);
  assert.equal(lockedBtn.hidden, true);
  assert.equal(themeSw.hidden, false);
  assert.equal(themeSw.getAttribute('aria-checked'), 'true');
});

test('W44-02 已解锁后遭遇网络超时、代理不可达、GitHub API 403 / 429 限流或局部缺省轮询时保持已解锁状态不降级', () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');
  const tZh = i18n.makeT('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildNativeSettingsPageHtml());
  settingsUi.initContextSettingsUI(env.root, { t: tZh });

  const unlockedBadge = {
    claimed: true,
    username: 'gold-keeper',
    badgeNumber: 512,
    tier: 'founder',
    founderThemeActive: true,
    cachedStars: 4100,
    cachedAt: Date.now()
  };

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: { panelLanguage: 'zh-CN', starBadge: unlockedBadge },
    status: { starBadgeUi: { busy: false } }
  });

  const card = env.root.getElementById('ag-ns-star-badge-card');
  const themeRow = env.root.getElementById('ag-ns-row-founder-gold-theme');
  const themeSw = env.root.getElementById('ag-ns-sw-founderGoldTheme');
  const lockedBtn = env.root.getElementById('ag-ns-btn-founder-theme-locked');
  const claimedBox = env.root.getElementById('ag-star-claimed-box');
  const unclaimedBox = env.root.getElementById('ag-star-unclaimed-box');
  const subtitle = env.root.getElementById('ag-star-card-subtitle');
  const serialEl = env.root.getElementById('ag-star-nameplate-serial');
  const statusMsg = env.root.getElementById('ag-star-status-msg');

  const transientFaultCases = [
    { label: '403 rate limit', badgeInPayload: { claimed: false }, ui: { statusCode: 403, reason: 'rate_limited' } },
    { label: '429 secondary limit', badgeInPayload: null, ui: { httpStatus: 429, errorCode: 'http_429' } },
    { label: 'network timeout', badgeInPayload: { claimed: false }, ui: { reason: 'ETIMEDOUT' } },
    { label: 'proxy unreachable', badgeInPayload: null, ui: { error: 'ECONNREFUSED proxy_unreachable' } },
    { label: 'translated rate limit msg', badgeInPayload: { claimed: false }, ui: { statusTone: 'warn', statusMessage: tZh('starBadge.status.rateLimited') } }
  ];

  for (const fault of transientFaultCases) {
    settingsUi.renderContextSettingsUI(env.root, {
      lang: 'zh-CN',
      t: tZh,
      settings: {
        panelLanguage: 'zh-CN',
        starBadge: fault.badgeInPayload
      },
      status: {
        starBadgeUi: fault.ui
      }
    });

    assert.equal(card.getAttribute('data-star-unlocked'), 'true', `${fault.label} 不得撤销 data-star-unlocked`);
    assert.equal(card.getAttribute('data-star-state'), 'unlocked', `${fault.label} 必须保持 unlocked 状态`);
    assert.equal(card.getAttribute('data-star-transient-error'), 'true', `${fault.label} 应标记瞬态错误属性`);
    assert.equal(card.classList.contains('is-star-unlocked'), true);
    assert.equal(card.classList.contains('is-star-locked'), false);
    assert.equal(card.classList.contains('is-founder-theme-on'), true);
    assert.equal(claimedBox.hidden, false);
    assert.equal(unclaimedBox.hidden, true);
    assert.equal(subtitle.hidden, true);
    assert.equal(serialEl.textContent, 'NO. 0512 / 5000');
    assert.equal(themeRow.getAttribute('data-star-unlocked'), 'true');
    assert.equal(themeSw.hidden, false);
    assert.equal(themeSw.getAttribute('aria-checked'), 'true');
    assert.equal(lockedBtn.hidden, true);
    assert.equal(statusMsg.hidden, false);
    assert.equal(statusMsg.getAttribute('data-star-status-kind'), 'transient_error');
  }

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      proxyEnabled: true
    },
    status: {}
  });
  assert.equal(card.getAttribute('data-star-unlocked'), 'true');
  assert.equal(themeSw.hidden, false);

  const cgEnv = createVirtualDomFromHtml(settingsUi.buildComposerGlowPageHtml());
  settingsUi.initComposerGlowPage(cgEnv.root, {});
  const cgFoundersBtn = cgEnv.root.getElementById('ag-cg-preset-founders-gold');
  assert.equal(cgFoundersBtn.getAttribute('data-star-unlocked'), 'false');
  assert.equal(cgFoundersBtn.getAttribute('data-star-locked'), 'true');

  settingsUi.renderComposerGlowPage(cgEnv.root, {
    t: tZh,
    config: { enabled: true, colorPreset: 'founders-gold' },
    starBadge: unlockedBadge
  });
  assert.equal(cgFoundersBtn.getAttribute('data-star-unlocked'), 'true');
  assert.equal(cgFoundersBtn.getAttribute('data-star-locked'), 'false');
  assert.equal(cgFoundersBtn.classList.contains('is-star-unlocked'), true);
  assert.equal(cgFoundersBtn.classList.contains('ag-cg-preset-founders-locked'), false);

  settingsUi.renderComposerGlowPage(cgEnv.root, {
    t: tZh,
    config: { enabled: true, colorPreset: 'founders-gold' },
    starBadge: { claimed: false },
    starBadgeUi: { statusCode: 429, reason: 'rate_limited' }
  });
  assert.equal(cgFoundersBtn.getAttribute('data-star-unlocked'), 'true');
  assert.equal(cgFoundersBtn.getAttribute('data-star-locked'), 'false');
  assert.equal(cgFoundersBtn.getAttribute('aria-checked'), 'true');
});

test('W44-03 设置页后台轮询刷新时保护设置搜索框、Star 用户名框与配置输入框焦点、IME 组词、光标选区及滚动位置', () => {
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');
  const tZh = i18n.makeT('zh-CN');

  const hostHtml = '<div id="ag-host-search-bar"><input type="search" id="ag-hs-search" data-settings-search="true" value="" /></div>'
    + settingsUi.buildNativeSettingsPageHtml();
  const env = createVirtualDomFromHtml(hostHtml, { trackRootActiveElement: false });
  assert.equal('activeElement' in env.root, false);

  settingsUi.initContextSettingsUI(env.root, { t: tZh });
  settingsUi.setContextSettingsView(env.root, { view: 'flat', subpage: 'about' });

  const nsContainer = env.root.getElementById('ag-ns-root');
  nsContainer.scrollTop = 260;

  const settingsSearchInput = env.root.getElementById('ag-hs-search');
  settingsSearchInput.focus();
  settingsSearchInput.dispatchEvent({ type: 'compositionstart', bubbles: true });
  settingsSearchInput.value = '流光jin';
  settingsSearchInput.setSelectionRange(2, 5, 'forward');

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      proxyEnabled: true,
      proxyUrl: 'http://127.0.0.1:7890',
      starBadge: { claimed: false, cachedStars: 3900, cachedAt: Date.now() }
    },
    status: { starBadgeUi: { busy: false } }
  });

  assert.equal(env.doc.activeElement, settingsSearchInput);
  assert.equal(settingsSearchInput.value, '流光jin');
  assert.equal(settingsSearchInput.selectionStart, 2);
  assert.equal(settingsSearchInput.selectionEnd, 5);
  assert.equal(settingsSearchInput._agImeComposing, true);
  assert.equal(nsContainer.scrollTop, 260);
  settingsSearchInput.dispatchEvent({ type: 'compositionend', bubbles: true });
  assert.equal(settingsSearchInput._agImeComposing, false);

  const starUserInput = env.root.getElementById('ag-star-username-input');
  starUserInput.focus();
  starUserInput.dispatchEvent({ type: 'compositionstart', bubbles: true });
  starUserInput.value = 'octo-draft';
  starUserInput.setSelectionRange(4, 4);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, username: 'persisted-other', cachedStars: 3905, cachedAt: Date.now() }
    },
    status: { starBadgeUi: { busy: false } }
  });

  assert.equal(env.doc.activeElement, starUserInput);
  assert.equal(starUserInput.value, 'octo-draft');
  assert.equal(starUserInput.selectionStart, 4);
  assert.equal(starUserInput.selectionEnd, 4);
  assert.equal(nsContainer.scrollTop, 260);

  starUserInput.dispatchEvent({ type: 'compositionend', bubbles: true });
  starUserInput.value = '';
  starUserInput.setSelectionRange(0, 0);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      starBadge: { claimed: false, username: 'persisted-other', cachedStars: 3906, cachedAt: Date.now() }
    },
    status: { starBadgeUi: { busy: false } }
  });

  assert.equal(env.doc.activeElement, starUserInput);
  assert.equal(starUserInput.value, '');

  settingsUi.setContextSettingsView(env.root, { view: 'flat', subpage: 'kernel' });
  const proxyInput = env.root.getElementById('ag-ns-input-proxyUrl');
  proxyInput.focus();
  proxyInput.value = 'http://127.0.0.1:10808';
  proxyInput.setSelectionRange(7, 16);

  settingsUi.renderContextSettingsUI(env.root, {
    lang: 'zh-CN',
    t: tZh,
    settings: {
      panelLanguage: 'zh-CN',
      proxyUrl: 'http://127.0.0.1:7890',
      starBadge: { claimed: false }
    },
    status: {}
  });

  assert.equal(env.doc.activeElement, proxyInput);
  assert.equal(proxyInput.value, 'http://127.0.0.1:10808');
  assert.equal(proxyInput.selectionStart, 7);
  assert.equal(proxyInput.selectionEnd, 16);
});

test('W44-04 账号页后台配额与公告异步刷新时，账号搜索框与备注编辑输入框（含 IME isComposing）原节点零卸载且焦点光标草稿滚动不丢', async () => {
  settingsUi.resetGeminiResetAnnouncementStateForTest();
  const i18n = loadI18nRuntime();
  i18n.installGlobalLang('zh-CN');
  const tZh = i18n.makeT('zh-CN');

  const env = createVirtualDomFromHtml(settingsUi.buildHostAccountsPageHtml(), {
    trackRootActiveElement: false
  });
  const nowMs = Date.parse('2026-12-26T04:00:00.000Z');
  let resolveResetFetch = null;
  const savedNotes = [];

  settingsUi.initHostAccountsPage(env.root, {
    t: tZh,
    fetchGeminiResetStatus: () => new Promise((resolve) => {
      resolveResetFetch = resolve;
    }),
    onAction: (action, payload) => {
      if (action === 'saveAccountNote') {
        savedNotes.push(payload);
      }
      return { ok: true };
    },
    onChange: () => ({ ok: true })
  });

  const buildAccountsSnapshot = (pctA, pctB, resetEnabled = false, pctG = 70) => ({
    lang: 'zh-CN',
    nowMs,
    accountsSortMode: 'high_quota',
    directBackupAccountQuotaQueryEnabled: true,
    geminiResetAnnouncementEnabled: resetEnabled,
    accounts: [
      {
        accountId: 'acc-alpha',
        email: 'alpha@example.com',
        name: 'Alpha',
        isActive: true,
        hasRefreshToken: true,
        tierName: 'Pro',
        note: '日常开发',
        noteTag: 'primary',
        lastQuotaUpdatedAtMs: nowMs - 20000,
        quotaSnapshot: {
          pools: [
            {
              poolKey: 'shared_gemini_main',
              buckets: [{ windowKey: '5h', remainingFraction: pctA / 100, resetAtMs: nowMs + 3600000 }]
            }
          ]
        }
      },
      {
        accountId: 'acc-gamma',
        email: 'gamma@example.com',
        name: 'Gamma',
        isActive: false,
        hasRefreshToken: true,
        tierName: 'Pro',
        note: '备用一号',
        noteTag: 'work',
        lastQuotaUpdatedAtMs: nowMs - 18000,
        quotaSnapshot: {
          pools: [
            {
              poolKey: 'shared_gemini_main',
              buckets: [{ windowKey: '5h', remainingFraction: pctG / 100, resetAtMs: nowMs + 5400000 }]
            }
          ]
        }
      },
      {
        accountId: 'acc-beta',
        email: 'beta@example.com',
        name: 'Beta',
        isActive: false,
        hasRefreshToken: true,
        tierName: 'Ultra',
        note: '备用二号',
        noteTag: 'backup',
        lastQuotaUpdatedAtMs: nowMs - 15000,
        quotaSnapshot: {
          pools: [
            {
              poolKey: 'shared_gemini_main',
              buckets: [{ windowKey: '5h', remainingFraction: pctB / 100, resetAtMs: nowMs + 7200000 }]
            }
          ]
        }
      }
    ]
  });

  settingsUi.renderHostAccountsPage(env.root, buildAccountsSnapshot(80, 50, false, 70));

  const acContainer = env.root.getElementById('ag-ac-root');
  const rowsBox = env.root.getElementById('ag-ac-rows');
  acContainer.scrollTop = 195;
  rowsBox.scrollTop = 84;

  const acSearch = env.root.getElementById('ag-ac-search');
  acSearch.focus();
  acSearch.dispatchEvent({ type: 'compositionstart', bubbles: true });
  acSearch.value = 'beta Pinyin';
  acSearch.setSelectionRange(2, 6);
  acSearch.dispatchEvent({ type: 'input', bubbles: true, isComposing: true });

  settingsUi.renderHostAccountsPage(env.root, buildAccountsSnapshot(72, 65, true));
  assert.equal(env.doc.activeElement, acSearch);
  assert.equal(acSearch.value, 'beta Pinyin');
  assert.equal(acSearch.selectionStart, 2);
  assert.equal(acSearch.selectionEnd, 6);
  assert.equal(acSearch._agImeComposing, true);
  assert.equal(acContainer.scrollTop, 195);
  assert.equal(rowsBox.scrollTop, 84);
  assert.equal(rowsBox.querySelectorAll('.ag-ac-item').length, 3);

  if (resolveResetFetch) {
    resolveResetFetch({
      ok: true,
      latest_reset: {
        announced_at: new Date(nowMs - 3600000).toISOString(),
        scope: 'all',
        days_since_last: 0,
        text: 'Global quota reset arrived asynchronously.'
      }
    });
    await Promise.resolve();
    await Promise.resolve();
  }
  assert.equal(env.doc.activeElement, acSearch);
  assert.equal(acSearch.value, 'beta Pinyin');
  assert.equal(acSearch.selectionStart, 2);
  assert.equal(acSearch.selectionEnd, 6);

  acSearch.value = '';
  acSearch.dispatchEvent({ type: 'compositionend', bubbles: true });
  await env.flushRafs();
  acSearch.blur();

  const betaRowBefore = rowsBox.querySelector('.ag-ac-item[data-account-id="acc-beta"]');
  assert.ok(betaRowBefore);
  const editNoteBtn = betaRowBefore.querySelector('[data-ac-op="edit-note"]');
  assert.ok(editNoteBtn);
  editNoteBtn.click();

  const noteInputBefore = rowsBox.querySelector('.ag-ac-item[data-account-id="acc-beta"] [data-ac-note-input]');
  assert.ok(noteInputBefore);
  assert.equal(env.doc.activeElement, noteInputBefore);

  noteInputBefore.dispatchEvent({ type: 'compositionstart', bubbles: true });
  noteInputBefore.value = '主力推理hao';
  noteInputBefore.setSelectionRange(2, 5);
  noteInputBefore.dispatchEvent({ type: 'input', bubbles: true, isComposing: true });

  settingsUi.renderHostAccountsPage(env.root, buildAccountsSnapshot(30, 95, true, 40));

  const orderedIds = rowsBox.querySelectorAll('.ag-ac-item').map((n) => n.getAttribute('data-account-id'));
  assert.deepEqual(orderedIds, ['acc-beta', 'acc-gamma', 'acc-alpha']);

  const noteInputAfter = rowsBox.querySelector('.ag-ac-item[data-account-id="acc-beta"] [data-ac-note-input]');
  assert.strictEqual(noteInputAfter, noteInputBefore);
  assert.equal(env.doc.activeElement, noteInputBefore);
  assert.equal(noteInputAfter.value, '主力推理hao');
  assert.equal(noteInputAfter.selectionStart, 2);
  assert.equal(noteInputAfter.selectionEnd, 5);
  assert.equal(noteInputAfter._agImeComposing, true);
  assert.equal(acContainer.scrollTop, 195);
  assert.equal(rowsBox.scrollTop, 84);

  const betaPctEl = rowsBox.querySelector('.ag-ac-item[data-account-id="acc-beta"] .ag-ac-pool-pct');
  assert.equal(betaPctEl.textContent, '95%');

  noteInputAfter.value = '主力推理号';
  noteInputAfter.dispatchEvent({ type: 'compositionend', bubbles: true });
  noteInputAfter.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
  assert.equal(savedNotes.length, 1);
  assert.deepEqual(savedNotes[0], {
    email: 'beta@example.com',
    note: '主力推理号',
    noteTag: 'backup'
  });
});

test('W44-05 零普通注释门禁自检：新建测试文件与 context-settings-ui.js 改动区块普通注释数均为 0', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const selfHits = scanLexicalOrdinaryComments(selfSrc, { allowIdeDirectives: false });
  assert.deepEqual(selfHits, []);

  const targetRel = 'src/renderer/context-settings-ui.js';
  const uiSrc = fs.readFileSync(path.join(ROOT, targetRel), 'utf8');
  const allNonDirectiveHits = scanLexicalOrdinaryComments(uiSrc, { allowIdeDirectives: true });

  let diffOut = execFileSync('git', ['diff', '-U0', '--', targetRel], {
    cwd: ROOT,
    encoding: 'utf8'
  });
  if (!diffOut.trim()) {
    diffOut = execFileSync('git', ['show', '-U0', '--format=', 'HEAD', '--', targetRel], {
      cwd: ROOT,
      encoding: 'utf8'
    });
  }
  const touchedRanges = [];
  for (const line of diffOut.split(/\r?\n/)) {
    const m = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?\s+@@/);
    if (m) {
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      if (count > 0) touchedRanges.push([start, start + count - 1]);
    }
  }
  const changedLineHits = allNonDirectiveHits.filter((h) => (
    touchedRanges.some(([s, e]) => h.line >= s && h.line <= e)
  ));
  assert.deepEqual(changedLineHits, []);

  const nativeHtmlFnStart = uiSrc.indexOf('function buildNativeSettingsPageHtml()');
  const nativeHtmlFnEnd = uiSrc.indexOf('function enhanceNativeSelect(', nativeHtmlFnStart);
  assert.ok(nativeHtmlFnStart > 0 && nativeHtmlFnEnd > nativeHtmlFnStart);
  const startLn = uiSrc.slice(0, nativeHtmlFnStart).split('\n').length;
  const endLn = uiSrc.slice(0, nativeHtmlFnEnd).split('\n').length;
  const nativeHtmlHits = allNonDirectiveHits.filter((h) => h.line >= startLn && h.line <= endLn);
  assert.deepEqual(nativeHtmlHits, []);
});
