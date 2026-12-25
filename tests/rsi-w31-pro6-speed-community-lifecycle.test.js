'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');
const AGCommunityLounge = require('../src/renderer/community-lounge');

const ROOT = path.resolve(__dirname, '..');
const SPEED_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js'), 'utf8');
const COMMUNITY_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');

function createSpeedDomEnv(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextIntervalId = 1;
  const rafQueue = new Map();
  const intervalQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const qsaLog = [];

  function decodeHtmlEntities(raw) {
    return String(raw || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function makeStyleObj() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        props.set(key, val);
        this[key] = val;
        const camel = key.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (camel !== key) this[camel] = val;
      },
      getPropertyValue(k) {
        return props.has(String(k)) ? props.get(String(k)) : (this[k] || '');
      },
      removeProperty(k) {
        props.delete(String(k));
        delete this[k];
      }
    }, {
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') props.set(prop, String(value ?? ''));
        return true;
      }
    });
  }

  function propagateConnect(node, connected) {
    node.isConnected = connected;
    for (const ch of node.children || []) propagateConnect(ch, connected);
  }

  function matchSimpleSelector(node, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return node.id === s.slice(1);
    if (s.startsWith('.')) return s.slice(1).split('.').every((cls) => node.classList.contains(cls));
    const attrMatch = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrMatch) {
      const attrName = attrMatch[1];
      if (attrMatch[2] === undefined) {
        if (attrName === 'hidden') return node.hidden === true || node.hasAttribute('hidden');
        return node.hasAttribute(attrName);
      }
      return node.getAttribute(attrName) === attrMatch[2];
    }
    const tagCls = s.match(/^([a-zA-Z0-9-]+)((?:\.[a-zA-Z0-9_-]+)+)$/);
    if (tagCls) {
      return node.tagName.toLowerCase() === tagCls[1].toLowerCase()
        && tagCls[2].slice(1).split('.').every((cls) => node.classList.contains(cls));
    }
    return node.tagName.toLowerCase() === s.toLowerCase();
  }

  function matchesSelector(node, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const chain = part.split(/\s+/).filter(Boolean);
      if (chain.length === 1) {
        if (matchSimpleSelector(node, chain[0])) return true;
        continue;
      }
      if (!matchSimpleSelector(node, chain[chain.length - 1])) continue;
      let cur = node.parentNode;
      let idx = chain.length - 2;
      while (cur && idx >= 0) {
        if (matchSimpleSelector(cur, chain[idx])) idx -= 1;
        cur = cur.parentNode;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  function parseHtmlFragment(html, ownerDoc) {
    const roots = [];
    const stack = [];
    const tokenRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'path', 'line', 'circle', 'rect', 'stop']);
    let match;
    while ((match = tokenRe.exec(String(html || ''))) !== null) {
      const full = match[0];
      if (match[3] !== undefined) {
        const text = decodeHtmlEntities(match[3]);
        if (stack.length > 0 && text) stack[stack.length - 1]._text += text;
        continue;
      }
      const tagName = match[1];
      const attrPart = match[2] || '';
      const isClose = full.startsWith('</');
      const isSelfClose = full.endsWith('/>') || voidTags.has(tagName.toLowerCase());
      if (isClose) {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tagName.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const node = makeEl(tagName, ownerDoc);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrPart)) !== null) {
        const k = am[1];
        const rawVal = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        const val = decodeHtmlEntities(rawVal);
        if (k === 'style') {
          for (const part of val.split(';')) {
            const idx = part.indexOf(':');
            if (idx > 0) node.style.setProperty(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
          }
        } else {
          node.setAttribute(k, val);
        }
      }
      if (stack.length > 0) stack[stack.length - 1].appendChild(node);
      else roots.push(node);
      if (!isSelfClose) stack.push(node);
    }
    return roots;
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const style = makeStyleObj();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children,
      style,
      dataset: {},
      hidden: false,
      disabled: false,
      isConnected: false,
      value: '',
      title: '',
      type: '',
      clientWidth: 820,
      clientHeight: 360,
      scrollWidth: 820,
      scrollLeft: 0,
      offsetWidth: 200,
      offsetHeight: 32,
      offsetLeft: 0,
      offsetTop: 0,
      _text: '',
      _html: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const val = String(v || '');
        attrs.set('id', val);
        if (val) ownerDoc._byId.set(val, el);
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classSet.add(c); },
        remove(...cs) { for (const c of cs) classSet.delete(c); },
        contains(c) { return classSet.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c);
            return true;
          }
          if (force) classSet.add(c);
          else classSet.delete(c);
          return Boolean(force);
        }
      },
      get firstChild() { return children[0] || null; },
      get textContent() {
        if (!children.length) return el._text;
        return el._text + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
        el._html = el._text;
      },
      get innerHTML() { return el._html; },
      set innerHTML(v) {
        for (const ch of children) {
          ch.parentNode = null;
          propagateConnect(ch, false);
        }
        children.length = 0;
        el._text = '';
        el._html = String(v ?? '');
        const parsed = parseHtmlFragment(el._html, ownerDoc);
        for (const p of parsed) el.appendChild(p);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'hidden') el.hidden = true;
        if (key === 'value') el.value = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        if (el.isConnected) propagateConnect(child, true);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el) child.parentNode.removeChild(child);
        child.parentNode = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        if (el.isConnected) propagateConnect(child, true);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          propagateConnect(child, false);
        }
        return child;
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      matches(sel) {
        return matchesSelector(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        qsaLog.push({ el, sel: String(sel || '') });
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { left: 20, top: 20, width: 820, height: 360, right: 840, bottom: 380 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const set = listeners.get(type);
        if (set) set.delete(fn);
      },
      dispatchEvent(ev) {
        const e = {
          type: ev?.type || '',
          target: ev?.target || el,
          currentTarget: el,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          ...ev
        };
        const set = listeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        return e;
      },
      focus() { ownerDoc.activeElement = el; }
    };
    return el;
  }

  function addGlobalListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeGlobalListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function dispatchGlobal(store, ev) {
    const e = {
      type: ev?.type || '',
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
      stopImmediatePropagation() {},
      ...ev
    };
    for (const cap of [true, false]) {
      const set = store.get(`${e.type}:${cap}`);
      if (!set) continue;
      for (const fn of Array.from(set)) fn(e);
    }
    return e;
  }

  const doc = {
    _byId: new Map(),
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc._byId.get(String(id || '')) || null; },
    addEventListener(type, fn, capture) { addGlobalListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeGlobalListener(docListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatchGlobal(docListeners, ev); }
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    innerWidth: 1280,
    innerHeight: 860,
    performance: { now: () => nowMs },
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible'
      };
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setInterval(fn, ms) {
      const id = nextIntervalId++;
      intervalQueue.set(id, { fn, ms: Math.max(1, Number(ms) || 16), nextAt: nowMs + Math.max(1, Number(ms) || 16) });
      return id;
    },
    clearInterval(id) {
      intervalQueue.delete(id);
    },
    addEventListener(type, fn, capture) { addGlobalListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeGlobalListener(winListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatchGlobal(winListeners, ev); }
  };

  function stepClock(totalMs, frameMs = 16) {
    let rafRuns = 0;
    let intervalRuns = 0;
    const target = nowMs + totalMs;
    while (nowMs < target) {
      nowMs = Math.min(target, nowMs + frameMs);
      const pendingRafs = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, fn] of pendingRafs) {
        rafRuns += 1;
        fn(nowMs);
      }
      for (const [id, item] of Array.from(intervalQueue.entries())) {
        if (!intervalQueue.has(id)) continue;
        while (intervalQueue.has(id) && item.nextAt <= nowMs) {
          item.nextAt += item.ms;
          intervalRuns += 1;
          item.fn();
        }
      }
    }
    return { rafRuns, intervalRuns };
  }

  function advanceIntervalsOnly(totalMs) {
    let intervalRuns = 0;
    nowMs += totalMs;
    for (const [id, item] of Array.from(intervalQueue.entries())) {
      if (!intervalQueue.has(id)) continue;
      while (intervalQueue.has(id) && item.nextAt <= nowMs) {
        item.nextAt += item.ms;
        intervalRuns += 1;
        item.fn();
      }
    }
    return intervalRuns;
  }

  function getListenerCount(store) {
    let total = 0;
    for (const set of store.values()) total += set.size;
    return total;
  }

  return {
    doc,
    win,
    rafQueue,
    intervalQueue,
    qsaLog,
    stepClock,
    advanceIntervalsOnly,
    advanceNow(ms) { nowMs += ms; },
    getWinListenerCount: () => getListenerCount(winListeners),
    getDocListenerCount: () => getListenerCount(docListeners)
  };
}

function buildSpeedRecords() {
  const models = [
    { name: 'Gemini 4 Neon (High)', streamingTps: 180, tps: 112, ttft: 1.4 },
    { name: 'Claude Sonnet 4.6 (High)', streamingTps: 132, tps: 88, ttft: 0.9 }
  ];
  const rows = [];
  const baseTs = Date.UTC(2026, 11, 20, 10, 0, 0);
  for (let m = 0; m < models.length; m += 1) {
    const spec = models[m];
    for (let i = 0; i < 8; i += 1) {
      rows.push({
        callId: `r31-${m}-${i}`,
        source: 'desktop',
        model: spec.name,
        timestamp: baseTs + (m * 100 + i) * 60000,
        date: '2026-12-20',
        hour: 10,
        outputTokens: 480 + i * 20,
        ttftSec: spec.ttft,
        streamingTps: spec.streamingTps,
        tps: spec.tps,
        costUSD: 0.015,
        isPriced: true
      });
    }
  }
  return rows;
}

function createCommunityMockEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const storageMap = new Map();

  function addListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function dispatch(store, ev) {
    const e = {
      type: ev?.type || '',
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.propagationStopped = true; },
      ...ev
    };
    for (const cap of [true, false]) {
      const set = store.get(`${e.type}:${cap}`);
      if (!set) continue;
      for (const fn of Array.from(set)) fn(e);
    }
    return e;
  }

  function matchSel(el, sel) {
    const s = String(sel || '').trim();
    if (!s || el.nodeType !== 1) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchSel(el, p));
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return s.slice(1).split('.').every((c) => el.classList.contains(c));
    const attrM = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrM) {
      if (attrM[2] === undefined) return el.hasAttribute(attrM[1]);
      return el.getAttribute(attrM[1]) === attrM[2];
    }
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

  function makeTextNode(text, ownerDoc) {
    return {
      nodeType: 3,
      ownerDocument: ownerDoc,
      parentNode: null,
      textContent: String(text ?? '')
    };
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const style = {
      setProperty(k, v) { this[k] = String(v ?? ''); },
      removeProperty(k) { delete this[k]; }
    };
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children,
      childNodes: children,
      style,
      hidden: false,
      isConnected: false,
      value: '',
      href: '',
      src: '',
      alt: '',
      title: '',
      type: '',
      target: '',
      rel: '',
      loading: '',
      decoding: '',
      referrerPolicy: '',
      _text: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const val = String(v || '');
        attrs.set('id', val);
        if (val) ownerDoc._byId.set(val, el);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force !== undefined ? Boolean(force) : !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      get firstChild() { return children[0] || null; },
      get textContent() {
        if (!children.length) return el._text;
        return el._text + children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() { return el._html || ''; },
      set innerHTML(v) {
        children.length = 0;
        el._text = '';
        el._html = String(v ?? '');
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key === 'src') el.src = val;
        if (key === 'href') el.href = val;
        if (key === 'alt') el.alt = val;
        if (key === 'hidden') el.hidden = true;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        if (key === 'src' && el.src) return el.src;
        if (key === 'href' && el.href) return el.href;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (String(k) === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el && child.parentNode.removeChild) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        children.push(child);
        if (el.isConnected && child.nodeType === 1) child.isConnected = true;
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
          if (child.nodeType === 1) child.isConnected = false;
        }
        return child;
      },
      replaceChildren(...nodes) {
        children.length = 0;
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchSel(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.nodeType === 1) {
              if (matchSel(ch, sel)) out.push(ch);
              walk(ch);
            }
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const set = listeners.get(type);
        if (set) set.delete(fn);
      },
      focus() { ownerDoc.activeElement = el; }
    };
    return el;
  }

  const doc = {
    _byId: new Map(),
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return makeEl(tag, doc); },
    createTextNode(text) { return makeTextNode(text, doc); },
    getElementById(id) { return doc._byId.get(String(id || '')) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatch(docListeners, ev); }
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    innerWidth: 1280,
    innerHeight: 860,
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(ev) { return dispatch(winListeners, ev); }
  };

  const storage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  return { doc, win, storage };
}

function installFakeGlobalTimers(t, initialNowMs = 1_767_000_000_000) {
  let nowMs = initialNowMs;
  let nextId = 1;
  const timeouts = new Map();
  const intervals = new Map();

  const origNow = Date.now;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;

  Date.now = () => nowMs;
  globalThis.setTimeout = (fn, ms) => {
    const id = nextId++;
    const handle = { id, unref() { return handle; } };
    timeouts.set(id, { fn, at: nowMs + Math.max(0, Number(ms) || 0), ms: Math.max(0, Number(ms) || 0) });
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    const id = typeof handle === 'object' && handle ? handle.id : handle;
    timeouts.delete(id);
  };
  globalThis.setInterval = (fn, ms) => {
    const id = nextId++;
    const period = Math.max(1, Number(ms) || 1);
    const handle = { id, unref() { return handle; } };
    intervals.set(id, { fn, ms: period, nextAt: nowMs + period });
    return handle;
  };
  globalThis.clearInterval = (handle) => {
    const id = typeof handle === 'object' && handle ? handle.id : handle;
    intervals.delete(id);
  };

  t.after(() => {
    Date.now = origNow;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  });

  function advance(deltaMs) {
    const target = nowMs + deltaMs;
    while (true) {
      let earliest = Infinity;
      let kind = null;
      let chosenId = null;

      for (const [id, item] of timeouts.entries()) {
        if (item.at <= target && item.at < earliest) {
          earliest = item.at;
          kind = 'timeout';
          chosenId = id;
        }
      }
      for (const [id, item] of intervals.entries()) {
        if (item.nextAt <= target && item.nextAt < earliest) {
          earliest = item.nextAt;
          kind = 'interval';
          chosenId = id;
        }
      }
      if (!kind) break;
      nowMs = earliest;
      if (kind === 'timeout') {
        const item = timeouts.get(chosenId);
        timeouts.delete(chosenId);
        if (item) item.fn();
      } else {
        const item = intervals.get(chosenId);
        if (item) {
          item.nextAt += item.ms;
          item.fn();
        }
      }
    }
    nowMs = target;
  }

  return {
    getNow: () => nowMs,
    setNow: (v) => { nowMs = v; },
    advance,
    timeouts,
    intervals
  };
}

test('R31-10 (1): model-speed-compare 保留 safeWeightedStatObj 并补齐 Windows -30000 离屏最小化检测与 blur/focus 暂停恢复竞速', () => {
  assert.equal(typeof AGModelSpeedCompare.safeWeightedStatObj, 'function');
  const weighted = AGModelSpeedCompare.safeWeightedStatObj([
    { value: 100, weight: 1 },
    { value: 200, weight: 9 }
  ]);
  assert.equal(weighted.n, 10);
  assert.ok(Math.abs(weighted.mean - 190) < 1e-6);
  assert.equal(weighted.p50, 200);

  const env = createSpeedDomEnv({ screenX: 120, screenY: 80 });
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records: buildSpeedRecords(),
    lang: 'en',
    theme: 'dark'
  });

  cmp.setView('crossover');
  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, true);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, true);
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.intervalQueue.size, 1);

  env.win.screenX = -11520;
  env.win.screenY = 0;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);

  env.win.screenX = -29999;
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);

  const rangeInput = host.querySelector('[data-range-key="crossTokens"]');
  assert.ok(rangeInput);
  let rangeValueWrites = 0;
  let backingVal = rangeInput.value;
  Object.defineProperty(rangeInput, 'value', {
    get() { return backingVal; },
    set(v) {
      rangeValueWrites += 1;
      backingVal = String(v);
    },
    configurable: true
  });

  env.stepClock(64, 16);
  const writesBeforeMinimize = rangeValueWrites;
  const tokensBeforeMinimize = cmp.getState().crossTokens;
  assert.ok(writesBeforeMinimize > 0);

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  env.win.dispatchEvent({ type: 'blur' });

  const minimizedDiag = cmp.getActiveDiagnostics();
  assert.equal(minimizedDiag.wfRaceRunning, false);
  assert.equal(minimizedDiag.hasWfRaf, false);
  assert.equal(minimizedDiag.hasWfWatchdog, false);
  assert.equal(minimizedDiag.pausedByVisibility, true);
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);

  const idleStep = env.stepClock(400, 16);
  assert.equal(idleStep.rafRuns, 0);
  assert.equal(idleStep.intervalRuns, 0);
  assert.equal(rangeValueWrites, writesBeforeMinimize);
  assert.equal(cmp.getState().crossTokens, tokensBeforeMinimize);

  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().pausedByVisibility, true);

  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  const resumedDiag = cmp.getActiveDiagnostics();
  assert.equal(resumedDiag.wfRaceRunning, true);
  assert.equal(resumedDiag.hasWfRaf, true);
  assert.equal(resumedDiag.hasWfWatchdog, true);
  assert.equal(resumedDiag.pausedByVisibility, false);
  assert.equal(env.rafQueue.size, 1);
  assert.equal(env.intervalQueue.size, 1);

  env.stepClock(64, 16);
  assert.ok(rangeValueWrites > writesBeforeMinimize);
  assert.ok(cmp.getState().crossTokens > tokensBeforeMinimize);

  env.win.screenY = -30000;
  env.advanceIntervalsOnly(80);
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfRaf, false);
  assert.equal(cmp.getActiveDiagnostics().hasWfWatchdog, false);
  assert.equal(cmp.getActiveDiagnostics().pausedByVisibility, true);

  cmp.setView('leaderboard');
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(cmp.getActiveDiagnostics().pausedByVisibility, false);

  cmp.destroy();
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
  assert.equal(env.getWinListenerCount(), 0);
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.intervalQueue.size, 0);
});

test('R31-10 (2): model-speed-compare 全局 window keydown 入口前置隐藏与 IME 短路守卫，隐藏态按 Escape 不清 pinned 且零 DOM 查询', () => {
  const keydownIdx = SPEED_SRC.indexOf('function onKeyDown(ev)');
  assert.ok(keydownIdx >= 0);
  const keydownSlice = SPEED_SRC.slice(keydownIdx, keydownIdx + 260);
  assert.match(keydownSlice, /ev\.isComposing\s*\|\|\s*ev\.keyCode\s*===\s*229/);
  assert.match(keydownSlice, /isViewportOrPanelHidden\(\)/);

  const env = createSpeedDomEnv({ screenX: 100, screenY: 100 });
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);

  const cmp = AGModelSpeedCompare.mount(host, {
    document: env.doc,
    window: env.win,
    records: buildSpeedRecords(),
    lang: 'en',
    theme: 'dark'
  });

  cmp.setView('crossover');
  const legendBtn = host.querySelector('[data-spd-legend] [data-series]');
  const wsEl = host.querySelector('[data-spd-workspace]');
  assert.ok(legendBtn);
  assert.ok(wsEl);

  wsEl.dispatchEvent({ type: 'click', target: legendBtn });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(legendBtn.classList.contains('is-lit'), true);

  const countSeriesQsa = () => env.qsaLog.filter((item) => item.sel === '[data-series]').length;

  const qsaBeforeIme = countSeriesQsa();
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(countSeriesQsa(), qsaBeforeIme);

  host.hidden = true;
  env.advanceNow(10);
  const qsaBeforeHiddenEsc = countSeriesQsa();
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(countSeriesQsa(), qsaBeforeHiddenEsc);

  host.hidden = false;
  env.win.screenX = -32000;
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(countSeriesQsa(), qsaBeforeHiddenEsc);

  env.win.screenX = 100;
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(countSeriesQsa(), qsaBeforeHiddenEsc);

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(legendBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(legendBtn.classList.contains('is-lit'), false);
  assert.ok(countSeriesQsa() > qsaBeforeHiddenEsc);

  cmp.destroy();
  assert.equal(cmp.getActiveDiagnostics().activeGlobalListeners, 0);
});

test('R31-11 (1): community-lounge 自动同步与限流倒计时统一使用 isCommunityDocHidden，Windows 最小化期间零后台请求且 focus 按冷却温和唤醒', async (t) => {
  const timerStartIdx = COMMUNITY_SRC.indexOf('function ensureRateLimitCountdownLoop()');
  const timerEndIdx = COMMUNITY_SRC.indexOf('async function invokeCommentChannelPayload');
  assert.ok(timerStartIdx >= 0 && timerEndIdx > timerStartIdx);
  const timerSlice = COMMUNITY_SRC.slice(timerStartIdx, timerEndIdx);
  assert.equal(timerSlice.includes('visibilityState'), false);
  assert.match(timerSlice, /if\s*\(\s*!isCommunityDocHidden\(\)\s*\)/);
  assert.match(timerSlice, /if\s*\(\s*isCommunityDocHidden\(\)\s*\)/);

  const timers = installFakeGlobalTimers(t, 1_767_000_000_000);
  const env = createCommunityMockEnv({ screenX: 120, screenY: 80 });

  let fetchCalls = 0;
  let forceFlags = [];
  let mode = 'ok';
  let rateLimitResetSec = 0;

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    random: () => 0,
    fetchLoungeFeed: async (opts = {}) => {
      if (opts.mode === 'thread') {
        return {
          ok: true,
          status: 200,
          syncedAt: timers.getNow(),
          thread: { number: opts.number || 161, title: 'T', state: 'open', comments: 0 },
          comments: [],
          totalComments: 0
        };
      }
      fetchCalls += 1;
      forceFlags.push(Boolean(opts.force));
      if (mode === 'rate_limited') {
        return {
          ok: false,
          status: 403,
          reason: 'rate_limited',
          errorCategory: 'rate_limited',
          rateLimit: {
            remaining: 0,
            limit: 60,
            resetEpochSec: rateLimitResetSec
          }
        };
      }
      return {
        ok: true,
        status: 200,
        syncedAt: timers.getNow(),
        threads: [],
        recentComments: []
      };
    }
  });
  t.after(() => ctrl.destroy());

  ctrl.openFullPage();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCalls, 1);
  assert.ok(timers.timeouts.size >= 1);

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.win.screenX = -32000;
  env.win.screenY = -32000;

  timers.advance(40_000);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCalls, 1);
  assert.equal(timers.timeouts.size, 0);

  env.win.dispatchEvent({ type: 'blur' });
  timers.advance(100);
  assert.equal(ctrl.getFullPageEl().getAttribute('data-cl-page-hidden'), 'true');
  assert.equal(timers.timeouts.size, 0);

  timers.setNow(1_767_000_002_000);
  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ctrl.getFullPageEl().hasAttribute('data-cl-page-hidden'), false);
  assert.equal(fetchCalls, 1);
  assert.ok(timers.timeouts.size >= 1);

  timers.setNow(1_767_000_008_000);
  env.win.dispatchEvent({ type: 'focus' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCalls, 2);

  mode = 'rate_limited';
  rateLimitResetSec = Math.floor(timers.getNow() / 1000) + 3;
  await ctrl.syncHubIndex({ force: true, silent: true });
  assert.equal(fetchCalls, 3);
  assert.equal(ctrl.getState().errorCategory, 'rate_limited');
  assert.equal(timers.intervals.size, 1);

  env.win.screenX = -30000;
  env.win.screenY = 0;
  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  timers.advance(5_000);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCalls, 3);
  assert.equal(timers.intervals.size, 0);

  mode = 'ok';
  timers.advance(6_000);
  env.win.screenX = 120;
  env.win.screenY = 80;
  env.win.dispatchEvent({ type: 'focus' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCalls, 4);
  assert.equal(forceFlags[3], true);
  assert.equal(ctrl.getState().errorCategory, null);
});

test('R31-11 (2): community-lounge SAFE_MEDIA_URL_RE 与 BARE_MEDIA_URL_RE 及 GFM 渲染完整放行 IPv6 [::1] 本地回环媒体并拦截非法地址', () => {
  const safeAllowed = [
    'https://example.com/demo.png',
    'http://127.0.0.1:43123/preview.png',
    'http://localhost:3000/img/demo.webp?v=1',
    'http://[::1]:43123/preview.png',
    'http://[::1]/local/shot.jpg?token=abc#frag',
    'http://[::1]:54321/api/media/stream-1'
  ];
  for (const url of safeAllowed) {
    assert.equal(AGCommunityLounge.isSafeMediaUrl(url), true, url);
  }

  const safeBlocked = [
    'http://[::2]:43123/preview.png',
    'http://[::1].evil.com/preview.png',
    'http://[::1]:43123@evil.com/preview.png',
    'http://192.168.1.10/preview.png',
    'http://example.com/preview.png',
    'javascript:alert(1)'
  ];
  for (const url of safeBlocked) {
    assert.equal(AGCommunityLounge.isSafeMediaUrl(url), false, url);
    assert.equal(AGCommunityLounge.isBareMediaUrl(url), false, url);
  }

  const bareAllowed = [
    'http://127.0.0.1:43123/shot.png',
    'http://localhost:8080/pic.jpeg?w=400',
    'http://[::1]:43123/shot.png',
    'http://[::1]/assets/demo.webp?v=2',
    'http://[::1]:9000/a.svg#icon'
  ];
  for (const url of bareAllowed) {
    assert.equal(AGCommunityLounge.isBareMediaUrl(url), true, url);
  }
  assert.equal(AGCommunityLounge.isBareMediaUrl('http://[::1]:54321/api/media/stream-1'), false);

  const sanitized = AGCommunityLounge.sanitizeMarkdownSource(
    '<img src="http://[::1]:43123/ok.png" alt="ok"><img src="http://[::2]:43123/bad.png" alt="bad">'
  );
  assert.ok(sanitized.includes('http://[::1]:43123/ok.png'));
  assert.equal(sanitized.includes('[::2]'), false);

  const env = createCommunityMockEnv();
  const rendered = AGCommunityLounge.renderGfmToElement(
    env.doc,
    [
      '![v6md](http://[::1]:43123/md.png)',
      '',
      'http://[::1]:43123/bare.webp',
      '',
      'inline http://[::1]:43123/inline.jpg end',
      '',
      '![blocked](http://[::2]:43123/blocked.png)'
    ].join('\n'),
    {}
  );
  const imgs = rendered.querySelectorAll('img');
  const srcs = imgs.map((img) => img.src || img.getAttribute('src'));
  assert.deepEqual(srcs, [
    'http://[::1]:43123/md.png',
    'http://[::1]:43123/bare.webp',
    'http://[::1]:43123/inline.jpg'
  ]);
});
