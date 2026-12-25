'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AGModelSpeedCompare = require('../src/renderer/model-speed-compare');
const insightsMod = require('../src/renderer/insights-and-views');

const ROOT = path.resolve(__dirname, '..');

function createSpeedDomEnv(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const rectCallsByEl = new WeakMap();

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

  function dispatchStore(store, ev, captureFilter) {
    const e = {
      type: ev?.type || '',
      defaultPrevented: false,
      propagationStopped: false,
      immediatePropagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() {
        this.propagationStopped = true;
        this.immediatePropagationStopped = true;
      },
      ...ev
    };
    const phases = captureFilter === undefined ? [true, false] : [Boolean(captureFilter)];
    for (const cap of phases) {
      const set = store.get(`${e.type}:${cap}`);
      if (!set) continue;
      for (const fn of Array.from(set)) {
        if (e.immediatePropagationStopped) break;
        fn(e);
      }
      if (e.propagationStopped) break;
    }
    return e;
  }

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

  function matchesSimple(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el) return false;
    if (s.includes(',')) return s.split(',').some((part) => matchesSimple(el, part));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      const last = parts[parts.length - 1];
      if (!matchesSimple(el, last)) return false;
      let cur = el.parentElement;
      for (let idx = parts.length - 2; idx >= 0; idx -= 1) {
        while (cur && !matchesSimple(cur, parts[idx])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    }
    let rest = parts[0];
    const notMatches = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      notMatches.push(inner);
      return '';
    });
    for (const nm of notMatches) {
      if (matchesSimple(el, nm)) return false;
    }
    const attrChecks = [];
    rest = rest.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, v1, v2, v3) => {
      const expected = v1 !== undefined ? v1 : (v2 !== undefined ? v2 : v3);
      attrChecks.push([k.trim(), expected]);
      return '';
    });
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    const classMatches = Array.from(rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
    const tagPart = rest.replace(/#[a-zA-Z0-9_-]+/g, '').replace(/\.[a-zA-Z0-9_-]+/g, '').trim();
    if (tagPart && tagPart !== '*' && String(el.tagName || '').toLowerCase() !== tagPart.toLowerCase()) return false;
    if (idMatch && el.id !== idMatch[1]) return false;
    for (const c of classMatches) {
      if (!el.classList.contains(c)) return false;
    }
    for (const [k, expected] of attrChecks) {
      if (k === 'hidden') {
        const isHidden = Boolean(el.hidden || el.hasAttribute('hidden'));
        if (!isHidden) return false;
        continue;
      }
      if (!el.hasAttribute(k)) return false;
      if (expected !== undefined && String(el.getAttribute(k)) !== String(expected)) return false;
    }
    return true;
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
    const classes = new Set();
    const listeners = new Map();
    const capturedIds = new Set();
    const captureCalls = [];
    const releaseCalls = [];
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      ownerDocument: ownerDoc,
      parentElement: null,
      children: [],
      hidden: false,
      disabled: false,
      value: '',
      _text: '',
      _isConnectedOverride: null,
      _rect: { left: 100, top: 40, width: 640, height: 220, right: 740, bottom: 260 },
      scrollLeft: 0,
      scrollTop: 0,
      scrollWidth: 640,
      clientWidth: 640,
      offsetWidth: 200,
      offsetHeight: 32,
      offsetLeft: 0,
      offsetTop: 0,
      style: makeStyleObj(),
      _captureCalls: captureCalls,
      _releaseCalls: releaseCalls,
      get isConnected() {
        if (el._isConnectedOverride !== null) return el._isConnectedOverride;
        let cur = el;
        while (cur) {
          if (cur === ownerDoc.body || cur === ownerDoc.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      set isConnected(v) {
        el._isConnectedOverride = Boolean(v);
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
        attrs.set('class', Array.from(classes).join(' '));
      },
      classList: {
        add(...items) { for (const c of items) if (c) classes.add(c); attrs.set('class', Array.from(classes).join(' ')); },
        remove(...items) { for (const c of items) classes.delete(c); attrs.set('class', Array.from(classes).join(' ')); },
        toggle(c, force) {
          const next = force !== undefined ? Boolean(force) : !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          attrs.set('class', Array.from(classes).join(' '));
          return next;
        },
        contains(c) { return classes.has(c); }
      },
      get firstChild() { return el.children[0] || null; },
      get childNodes() { return el.children; },
      get textContent() {
        if (el.children.length) return el._text + el.children.map((c) => c.textContent).join('');
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        for (const c of el.children) c.parentElement = null;
        el.children = [];
      },
      get innerHTML() { return el._rawHtml || ''; },
      set innerHTML(v) {
        el._rawHtml = String(v ?? '');
        el._text = '';
        for (const c of el.children) c.parentElement = null;
        el.children = [];
        for (const node of parseHtmlFragment(el._rawHtml, ownerDoc)) el.appendChild(node);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        if (key === 'class') {
          el.className = val;
          return;
        }
        if (key === 'hidden') {
          el.hidden = true;
          attrs.set('hidden', val);
          return;
        }
        if (key === 'value') el.value = val;
        attrs.set(key, val);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        if (k === 'hidden') return Boolean(el.hidden || attrs.has('hidden'));
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        if (k === 'hidden') el.hidden = false;
        attrs.delete(String(k));
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) { return matchesSimple(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSimple(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (matchesSimple(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        const all = el.querySelectorAll(sel);
        return all[0] || null;
      },
      getBoundingClientRect() {
        rectCallsByEl.set(el, (rectCallsByEl.get(el) || 0) + 1);
        return { ...el._rect };
      },
      setPointerCapture(pid) {
        capturedIds.add(pid);
        captureCalls.push(pid);
      },
      releasePointerCapture(pid) {
        capturedIds.delete(pid);
        releaseCalls.push(pid);
      },
      hasPointerCapture(pid) {
        return capturedIds.has(pid);
      },
      focus() {
        ownerDoc.activeElement = el;
      },
      addEventListener(type, fn, capture) {
        addListener(listeners, type, fn, typeof capture === 'object' ? capture?.capture : capture);
      },
      removeEventListener(type, fn, capture) {
        removeListener(listeners, type, fn, typeof capture === 'object' ? capture?.capture : capture);
      },
      dispatchEvent(ev) {
        const eventObj = {
          target: el,
          currentTarget: el,
          defaultPrevented: false,
          propagationStopped: false,
          immediatePropagationStopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          stopImmediatePropagation() {
            this.propagationStopped = true;
            this.immediatePropagationStopped = true;
          },
          ...ev
        };
        const chain = [];
        let cur = el;
        while (cur) {
          chain.push(cur);
          cur = cur.parentElement;
        }
        for (let i = chain.length - 1; i >= 0; i -= 1) {
          if (eventObj.propagationStopped) break;
          const set = chain[i]._listeners?.get(`${eventObj.type}:true`);
          if (!set) continue;
          for (const fn of Array.from(set)) {
            if (eventObj.immediatePropagationStopped) break;
            fn(eventObj);
          }
        }
        for (let i = 0; i < chain.length; i += 1) {
          if (eventObj.propagationStopped) break;
          const set = chain[i]._listeners?.get(`${eventObj.type}:false`);
          if (!set) continue;
          for (const fn of Array.from(set)) {
            if (eventObj.immediatePropagationStopped) break;
            fn(eventObj);
          }
        }
        return eventObj;
      },
      click() {
        return el.dispatchEvent({ type: 'click', button: 0 });
      },
      _listeners: listeners
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    dispatchEvent(ev) { return dispatchStore(docListeners, ev); }
  };
  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storage = new Map();
  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    performance: { now: () => nowMs },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: (k) => { storage.delete(k); }
    },
    getComputedStyle(el) {
      return {
        display: el?.hidden ? 'none' : (el?.style?.display || 'block'),
        visibility: el?.style?.visibility || 'visible'
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb) {
      return nextTimerId++;
    },
    clearTimeout() {},
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    dispatchEvent(ev) { return dispatchStore(winListeners, ev); }
  };

  function flushRaf() {
    const items = Array.from(rafQueue.entries());
    rafQueue.clear();
    nowMs += 16;
    for (const [, cb] of items) cb(nowMs);
    return items.length;
  }

  function countStoreByType(store, type) {
    let n = 0;
    for (const [k, set] of store.entries()) {
      if (!type || k.startsWith(`${type}:`)) n += set.size;
    }
    return n;
  }

  return {
    doc,
    win,
    flushRaf,
    advanceMs(ms) { nowMs += ms; },
    getRectCalls(el) { return rectCallsByEl.get(el) || 0; },
    resetRectCalls(el) { rectCallsByEl.set(el, 0); },
    countWinListeners(type) { return countStoreByType(winListeners, type); },
    countDocListeners(type) { return countStoreByType(docListeners, type); }
  };
}

function buildSpeedRecords(extraModelCount = 0) {
  const models = [
    { model: 'gemini-3.1-pro-high', tps: 120, ttft: 0.7 },
    { model: 'claude-sonnet-4-6', tps: 90, ttft: 0.9 }
  ];
  for (let i = 0; i < extraModelCount; i += 1) {
    models.push({ model: `gemini-3-flash-${i}`, tps: 150 + i * 10, ttft: 0.45 });
  }
  const records = [];
  for (const m of models) {
    for (let k = 0; k < 6; k += 1) {
      const outputTokens = 400 + k * 80;
      const genMs = Math.round((outputTokens / m.tps) * 1000);
      const ttftMs = Math.round(m.ttft * 1000);
      records.push({
        callId: `${m.model}-${k}`,
        model: m.model,
        date: '2026-12-20',
        timestamp: Date.UTC(2026, 11, 20, 10, k, 0),
        outputTokens,
        inputTokens: 1200,
        ttftMs,
        durationMs: ttftMs + genMs,
        genDurationMs: genMs,
        streamTps: m.tps,
        e2eTps: outputTokens / ((ttftMs + genMs) / 1000),
        source: 'desktop'
      });
    }
  }
  return records;
}

function createInsightsDomEnv() {
  const docListeners = new Map();
  const winListeners = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  const rafQueue = new Map();
  let nextRafId = 1;
  let winPointerMoveDispatches = 0;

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

  function countStore(store, type) {
    let total = 0;
    for (const [k, set] of store.entries()) {
      if (!type || k.startsWith(`${type}:`)) total += set.size;
    }
    return total;
  }

  function matchesSel(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchesSel(el, p));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchesSel(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        while (cur && !matchesSel(cur, parts[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    }
    let rest = parts[0];
    const nots = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => { nots.push(inner); return ''; });
    for (const n of nots) if (matchesSel(el, n)) return false;
    const attrs = [];
    rest = rest.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, v1, v2, v3) => {
      attrs.push([k.trim(), v1 !== undefined ? v1 : (v2 !== undefined ? v2 : v3)]);
      return '';
    });
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    const clsMatches = Array.from(rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
    const tagPart = rest.replace(/#[a-zA-Z0-9_-]+/g, '').replace(/\.[a-zA-Z0-9_-]+/g, '').trim();
    if (tagPart && tagPart !== '*' && String(el.tagName || '').toLowerCase() !== tagPart.toLowerCase()) return false;
    if (idMatch && el.id !== idMatch[1]) return false;
    for (const c of clsMatches) if (!el.classList.contains(c)) return false;
    for (const [k, v] of attrs) {
      if (k === 'hidden') {
        if (!el.hidden && !el.hasAttribute('hidden')) return false;
        continue;
      }
      if (!el.hasAttribute(k)) return false;
      if (v !== undefined && String(el.getAttribute(k)) !== String(v)) return false;
    }
    return true;
  }

  function mkEl(tag, docRef) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleObj = new Proxy({}, {
      set(t, p, v) { t[p] = String(v); return true; },
      get(t, p) {
        if (p === 'setProperty') return (k, v) => { t[k] = String(v); };
        if (p === 'removeProperty') return (k) => { delete t[k]; };
        if (p === 'getPropertyValue') return (k) => t[k] || '';
        return t[p] || '';
      }
    });
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      ownerDocument: docRef,
      parentElement: null,
      children: [],
      hidden: false,
      disabled: false,
      value: '',
      title: '',
      scrollTop: 0,
      scrollHeight: 600,
      clientHeight: 600,
      offsetTop: 0,
      offsetHeight: 32,
      offsetWidth: 180,
      dataset: {},
      style: styleObj,
      _rect: { left: 220, top: 36, right: 1200, bottom: 820, width: 980, height: 784 },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === docRef.body || cur === docRef.documentElement) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
        attrs.set('class', Array.from(classes).join(' '));
      },
      classList: {
        add(...list) { for (const c of list) if (c) classes.add(c); attrs.set('class', Array.from(classes).join(' ')); },
        remove(...list) { for (const c of list) classes.delete(c); attrs.set('class', Array.from(classes).join(' ')); },
        toggle(c, f) {
          const next = f !== undefined ? Boolean(f) : !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          attrs.set('class', Array.from(classes).join(' '));
          return next;
        },
        contains(c) { return classes.has(c); }
      },
      get firstChild() { return el.children[0] || null; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get textContent() {
        if (el.children.length) return el.children.map((c) => c.textContent).join('');
        return textVal;
      },
      set textContent(v) {
        textVal = String(v ?? '');
        for (const c of el.children) c.parentElement = null;
        el.children = [];
      },
      set innerHTML(v) {
        textVal = String(v ?? '');
        for (const c of el.children) c.parentElement = null;
        el.children = [];
      },
      get innerHTML() { return textVal; },
      setAttribute(k, v) {
        if (k === 'class') { el.className = String(v ?? ''); return; }
        if (k === 'hidden') { el.hidden = true; attrs.set('hidden', String(v ?? '')); return; }
        attrs.set(String(k), String(v ?? ''));
      },
      getAttribute(k) {
        if (k === 'class') return el.className;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        if (k === 'hidden') return Boolean(el.hidden || attrs.has('hidden'));
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        if (k === 'hidden') el.hidden = false;
        attrs.delete(String(k));
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) { return matchesSel(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSel(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchesSel(ch, sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() { return { ...el._rect }; },
      focus() { docRef.activeElement = el; },
      scrollIntoView() {},
      addEventListener(type, fn, capture) { addListener(listeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
      removeEventListener(type, fn, capture) { removeListener(listeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
      dispatchEvent(ev) {
        const e = {
          target: el,
          currentTarget: el,
          defaultPrevented: false,
          propagationStopped: false,
          immediatePropagationStopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          stopImmediatePropagation() {
            this.propagationStopped = true;
            this.immediatePropagationStopped = true;
          },
          ...ev
        };
        for (const cap of [true, false]) {
          const set = listeners.get(`${e.type}:${cap}`);
          if (!set) continue;
          for (const fn of Array.from(set)) {
            if (e.immediatePropagationStopped) break;
            fn(e);
          }
          if (e.propagationStopped) break;
        }
        return e;
      },
      click() { return el.dispatchEvent({ type: 'click', button: 0 }); }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
    }
    observe(target, opts) {
      this._target = target;
      this._opts = opts;
      this._active = true;
      activeMutationObservers.add(this);
    }
    disconnect() {
      this._active = false;
      activeMutationObservers.delete(this);
    }
    trigger(records) {
      if (!this._active) return;
      this._cb(records || []);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
    }
    observe() {
      this._active = true;
      activeResizeObservers.add(this);
    }
    disconnect() {
      this._active = false;
      activeResizeObservers.delete(this);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return mkEl(tag, doc); },
    createElementNS(_ns, tag) { return mkEl(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture) { addListener(docListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    removeEventListener(type, fn, capture) { removeListener(docListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    dispatchEvent(ev) {
      const e = {
        defaultPrevented: false,
        propagationStopped: false,
        immediatePropagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() {
          this.propagationStopped = true;
          this.immediatePropagationStopped = true;
        },
        ...ev
      };
      for (const cap of [true, false]) {
        const set = docListeners.get(`${e.type}:${cap}`);
        if (!set) continue;
        for (const fn of Array.from(set)) {
          if (e.immediatePropagationStopped) break;
          fn(e);
        }
        if (e.propagationStopped) break;
      }
      return e;
    }
  };
  doc.documentElement = mkEl('html', doc);
  doc.head = mkEl('head', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    getComputedStyle(el) {
      return {
        display: el?.hidden ? 'none' : (el?.style?.display || 'block'),
        visibility: el?.style?.visibility || 'visible',
        backgroundColor: 'rgb(20, 22, 26)',
        color: 'rgb(235, 238, 245)',
        fontSize: '13px',
        height: '32px'
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb) {
      return setTimeout(cb, 0);
    },
    clearTimeout(id) {
      clearTimeout(id);
    },
    addEventListener(type, fn, capture) { addListener(winListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    removeEventListener(type, fn, capture) { removeListener(winListeners, type, fn, typeof capture === 'object' ? capture?.capture : capture); },
    dispatchEvent(ev) {
      const e = {
        defaultPrevented: false,
        propagationStopped: false,
        immediatePropagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() {
          this.propagationStopped = true;
          this.immediatePropagationStopped = true;
        },
        ...ev
      };
      for (const cap of [true, false]) {
        const set = winListeners.get(`${e.type}:${cap}`);
        if (!set) continue;
        for (const fn of Array.from(set)) {
          if (e.immediatePropagationStopped) break;
          if (e.type === 'pointermove') winPointerMoveDispatches += 1;
          fn(e);
        }
        if (e.propagationStopped) break;
      }
      return e;
    }
  };

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'sidebar');
  sidebar._rect = { left: 0, top: 36, right: 220, bottom: 900, width: 220, height: 864 };
  const navGroup = doc.createElement('div');
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.textContent = 'Plugins';
  const customBtn = doc.createElement('button');
  customBtn.textContent = 'Customizations';
  navGroup.appendChild(pluginsBtn);
  navGroup.appendChild(customBtn);
  sidebar.appendChild(navGroup);
  const sash = doc.createElement('div');
  sash.setAttribute('data-testid', 'sidebar-sash');
  sidebar.appendChild(sash);
  doc.body.appendChild(sidebar);

  return {
    doc,
    win,
    sidebar,
    sash,
    activeMutationObservers,
    activeResizeObservers,
    countWinListeners: (type) => countStore(winListeners, type),
    countDocListeners: (type) => countStore(docListeners, type),
    getWinPointerMoveDispatches: () => winPointerMoveDispatches,
    resetWinPointerMoveDispatches: () => { winPointerMoveDispatches = 0; },
    flushRaf() {
      const items = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of items) cb(Date.now());
      return items.length;
    }
  };
}

function buildInsightsDataset() {
  return {
    summary: { totalTokens: 50000, sessionCount: 2, activeDays: 2 },
    allDailyMap: {
      '2026-12-19': { tokens: 20000, totalTokens: 20000, cost: 0.2 },
      '2026-12-20': { tokens: 30000, totalTokens: 30000, cost: 0.3 }
    },
    sessions: [
      {
        id: 'sess-1',
        title: 'Session Alpha',
        project: 'Alpha',
        totalTokens: 30000,
        contextTokens: 12000,
        updatedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
        date: '2026-12-20',
        archived: false,
        source: 'desktop'
      },
      {
        id: 'sess-2',
        title: 'Session Beta',
        project: 'Beta',
        totalTokens: 20000,
        contextTokens: 8000,
        updatedAt: Date.UTC(2026, 11, 19, 12, 0, 0),
        date: '2026-12-19',
        archived: true,
        source: 'cli'
      }
    ],
    crossSessionInsights: {
      topTools: [{ name: 'read_file', count: 5 }],
      topSkills: [],
      topCommands: []
    }
  };
}

test('R20-09: renderRace drag self-heals on lostpointercapture, pointercancel, window blur, and mouse buttons===0 without blocking update()', () => {
  const env = createSpeedDomEnv();
  const hostWrap = env.doc.createElement('div');
  env.doc.body.appendChild(hostWrap);
  const ctrl = AGModelSpeedCompare.mount(hostWrap, {
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    records: buildSpeedRecords(0)
  });

  ctrl.setView('crossover');
  const chartHost = hostWrap.querySelector('[data-plot]');
  assert.ok(chartHost);
  const baseGlobalListeners = ctrl.getActiveDiagnostics().activeGlobalListeners;

  chartHost.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 11, clientX: 250 });
  assert.equal(ctrl.isInteracting(), true);
  assert.equal(ctrl.getActiveDiagnostics().hasCrossDragCleanup, true);
  assert.equal(chartHost._captureCalls[chartHost._captureCalls.length - 1], 11);

  chartHost.dispatchEvent({ type: 'lostpointercapture', pointerId: 11 });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().hasCrossDragCleanup, false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  chartHost.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientX: 280 });
  assert.equal(ctrl.isInteracting(), true);
  chartHost.dispatchEvent({ type: 'pointercancel', pointerId: 12 });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  chartHost.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientX: 300 });
  assert.equal(ctrl.isInteracting(), true);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  chartHost.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 14, clientX: 320 });
  assert.equal(ctrl.isInteracting(), true);
  chartHost.dispatchEvent({ type: 'pointermove', pointerId: 14, pointerType: 'mouse', buttons: 0, isTrusted: false, clientX: 360 });
  assert.equal(ctrl.isInteracting(), true);
  chartHost.dispatchEvent({ type: 'pointermove', pointerId: 14, pointerType: 'mouse', buttons: 0, isTrusted: true, clientX: 380 });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  ctrl.update({ records: buildSpeedRecords(1) });
  assert.equal(ctrl.getState().modelCount, 3);

  ctrl.destroy();
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, 0);
});

test('R20-09: bindReadoutBar inspecting self-heals on lostpointercapture, pointercancel, window blur, and mouse buttons===0', () => {
  const env = createSpeedDomEnv();
  const hostWrap = env.doc.createElement('div');
  env.doc.body.appendChild(hostWrap);
  const ctrl = AGModelSpeedCompare.mount(hostWrap, {
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    records: buildSpeedRecords(0)
  });

  const barEl = hostWrap.querySelector('[data-spd-readout-bar]');
  assert.ok(barEl);
  const baseGlobalListeners = ctrl.getActiveDiagnostics().activeGlobalListeners;

  barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 21, clientX: 160, clientY: 50 });
  assert.equal(barEl.classList.contains('is-inspecting'), true);
  assert.equal(barEl._captureCalls[barEl._captureCalls.length - 1], 21);

  barEl.dispatchEvent({ type: 'lostpointercapture', pointerId: 21 });
  assert.equal(barEl.classList.contains('is-inspecting'), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 22, clientX: 180, clientY: 50 });
  assert.equal(barEl.classList.contains('is-inspecting'), true);
  barEl.dispatchEvent({ type: 'pointercancel', pointerId: 22 });
  assert.equal(barEl.classList.contains('is-inspecting'), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 23, clientX: 190, clientY: 50 });
  assert.equal(barEl.classList.contains('is-inspecting'), true);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(barEl.classList.contains('is-inspecting'), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 24, clientX: 200, clientY: 50 });
  assert.equal(barEl.classList.contains('is-inspecting'), true);
  barEl.dispatchEvent({ type: 'pointermove', pointerId: 24, pointerType: 'mouse', buttons: 0, isTrusted: true, clientX: 210, clientY: 50 });
  assert.equal(barEl.classList.contains('is-inspecting'), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  ctrl.destroy();
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, 0);
});

test('R20-09: connectSlider rangeDragging self-heals on lostpointercapture, pointercancel, window blur, and mouse buttons===0 and unblocks update()', () => {
  const env = createSpeedDomEnv();
  const hostWrap = env.doc.createElement('div');
  env.doc.body.appendChild(hostWrap);
  const ctrl = AGModelSpeedCompare.mount(hostWrap, {
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    records: buildSpeedRecords(0)
  });

  ctrl.setView('crossover');
  const rangeInput = hostWrap.querySelector('[data-range-key="crossTokens"]');
  assert.ok(rangeInput);
  const baseGlobalListeners = ctrl.getActiveDiagnostics().activeGlobalListeners;

  rangeInput.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 31 });
  assert.equal(ctrl.isInteracting(), true);
  rangeInput.dispatchEvent({ type: 'lostpointercapture', pointerId: 31 });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  rangeInput.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 32 });
  assert.equal(ctrl.isInteracting(), true);
  rangeInput.dispatchEvent({ type: 'pointercancel', pointerId: 32 });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  rangeInput.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 33 });
  assert.equal(ctrl.isInteracting(), true);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  rangeInput.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 34 });
  assert.equal(ctrl.isInteracting(), true);
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 34, pointerType: 'mouse', buttons: 0, isTrusted: true });
  assert.equal(ctrl.isInteracting(), false);
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, baseGlobalListeners);

  ctrl.update({ records: buildSpeedRecords(2) });
  assert.equal(ctrl.getState().modelCount, 4);

  ctrl.destroy();
  assert.equal(ctrl.getActiveDiagnostics().activeGlobalListeners, 0);
});

test('R20-09: onScrollInvalidate short-circuits when hidden or disconnected and IME composition guards Escape and preset Enter', () => {
  const env = createSpeedDomEnv();
  const pageShell = env.doc.createElement('section');
  const hostWrap = env.doc.createElement('div');
  pageShell.appendChild(hostWrap);
  env.doc.body.appendChild(pageShell);

  const ctrl = AGModelSpeedCompare.mount(hostWrap, {
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    records: buildSpeedRecords(0)
  });

  const barEl = hostWrap.querySelector('[data-spd-readout-bar]');
  assert.ok(barEl);

  barEl.dispatchEvent({ type: 'pointerenter' });
  env.resetRectCalls(barEl);

  pageShell.hidden = true;
  for (let i = 0; i < 10; i += 1) {
    env.doc.dispatchEvent({ type: 'scroll' });
  }
  pageShell.hidden = false;
  barEl.dispatchEvent({ type: 'pointermove', clientX: 160, clientY: 50 });
  env.flushRaf();
  assert.equal(env.getRectCalls(barEl), 0);

  hostWrap.isConnected = false;
  for (let i = 0; i < 5; i += 1) {
    env.doc.dispatchEvent({ type: 'scroll' });
  }
  hostWrap._isConnectedOverride = null;
  barEl.dispatchEvent({ type: 'pointermove', clientX: 180, clientY: 50 });
  env.flushRaf();
  assert.equal(env.getRectCalls(barEl), 0);

  env.doc.dispatchEvent({ type: 'scroll' });
  barEl.dispatchEvent({ type: 'pointermove', clientX: 200, clientY: 50 });
  env.flushRaf();
  assert.equal(env.getRectCalls(barEl), 1);

  const newPresetBtn = hostWrap.querySelector('[data-spd-act="new-preset"]');
  assert.ok(newPresetBtn);
  newPresetBtn.click();
  const nameInput = hostWrap.querySelector('[data-preset-name]');
  assert.ok(nameInput);
  nameInput.value = 'IME Draft';

  nameInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  assert.ok(hostWrap.querySelector('[data-preset-name]'));
  nameInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  assert.ok(hostWrap.querySelector('[data-preset-name]'));

  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.ok(hostWrap.querySelector('[data-preset-name]'));
  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.ok(hostWrap.querySelector('[data-preset-name]'));

  env.win.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(hostWrap.querySelector('[data-preset-name]'), null);

  ctrl.destroy();
});

test('R20-10: insights sash drag binds zero idle window listeners, mounts on pointerdown, and tears down on pointerup, blur, or mouse buttons===0', () => {
  const env = createInsightsDomEnv();
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => buildInsightsDataset()
  });

  ctrl.syncMount('zh-CN');
  ctrl.openContextDetails();

  assert.equal(env.countWinListeners('pointermove'), 0);
  assert.equal(env.countWinListeners('pointerup'), 0);
  assert.equal(env.countWinListeners('pointercancel'), 0);
  assert.equal(env.countWinListeners('blur'), 0);

  env.resetWinPointerMoveDispatches();
  for (let i = 0; i < 60; i += 1) {
    env.win.dispatchEvent({ type: 'pointermove', pointerType: 'mouse', buttons: 0, clientX: i * 10 });
  }
  assert.equal(env.getWinPointerMoveDispatches(), 0);

  env.doc.dispatchEvent({ type: 'pointerdown', target: env.sash, button: 0 });
  assert.equal(env.countWinListeners('pointermove'), 1);
  assert.equal(env.countWinListeners('pointerup'), 1);
  assert.equal(env.countWinListeners('pointercancel'), 1);
  assert.equal(env.countWinListeners('blur'), 1);

  env.win.dispatchEvent({ type: 'pointerup', pointerType: 'mouse' });
  assert.equal(env.countWinListeners('pointermove'), 0);
  assert.equal(env.countWinListeners('pointerup'), 0);
  assert.equal(env.countWinListeners('pointercancel'), 0);
  assert.equal(env.countWinListeners('blur'), 0);

  env.doc.dispatchEvent({ type: 'pointerdown', target: env.sash, button: 0 });
  assert.equal(env.countWinListeners('pointermove'), 1);
  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(env.countWinListeners('pointermove'), 0);
  assert.equal(env.countWinListeners('blur'), 0);

  env.doc.dispatchEvent({ type: 'pointerdown', target: env.sash, button: 0 });
  assert.equal(env.countWinListeners('pointermove'), 1);
  env.win.dispatchEvent({ type: 'pointermove', pointerType: 'mouse', buttons: 0, isTrusted: true });
  assert.equal(env.countWinListeners('pointermove'), 0);

  ctrl.destroy();
  assert.equal(env.countDocListeners(), 0);
  assert.equal(env.countWinListeners(), 0);
});

test('R20-10: installSessionTopbarTabOrderObserver short-circuits streaming nodes inside connected conversation-view with zero querySelector calls', async () => {
  const env = createInsightsDomEnv();
  const convView = env.doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const scrollViewport = env.doc.createElement('div');
  scrollViewport.setAttribute('data-testid', 'autoscroll-viewport');
  convView.appendChild(scrollViewport);
  env.doc.body.appendChild(convView);

  const guard = insightsMod.installSessionTopbarTabOrderObserver(env.doc, env.win);
  assert.equal(env.activeMutationObservers.size, 1);
  const [mo] = Array.from(env.activeMutationObservers);

  let querySelectorCalls = 0;
  const records = [];
  for (let i = 0; i < 40; i += 1) {
    const chunk = env.doc.createElement('div');
    chunk.className = 'prose';
    const origQs = chunk.querySelector.bind(chunk);
    chunk.querySelector = (sel) => {
      querySelectorCalls += 1;
      return origQs(sel);
    };
    scrollViewport.appendChild(chunk);
    records.push({ type: 'childList', target: scrollViewport, addedNodes: [chunk] });
  }

  mo.trigger(records);
  assert.equal(querySelectorCalls, 0);

  const topbarHost = env.doc.createElement('header');
  env.doc.body.appendChild(topbarHost);
  const tablist = env.doc.createElement('div');
  tablist.className = 'om-st-tablist';
  const tStudio = env.doc.createElement('button');
  tStudio.className = 'om-st-tab';
  tStudio.setAttribute('data-om-tab', 'studio');
  const tChat = env.doc.createElement('button');
  tChat.className = 'om-st-tab';
  tChat.setAttribute('data-om-tab', 'chat');
  tablist.appendChild(tStudio);
  tablist.appendChild(tChat);
  topbarHost.appendChild(tablist);

  mo.trigger([{ type: 'childList', target: topbarHost, addedNodes: [tablist] }]);
  await new Promise((r) => queueMicrotask(r));
  assert.equal(tablist.children[0].getAttribute('data-om-tab'), 'chat');

  guard.disconnect();
  assert.equal(env.activeMutationObservers.size, 0);
});

test('R20-10: global Escape guards IME composition and closes only topmost sub-overlay without closing insights or profile page', () => {
  const env = createInsightsDomEnv();
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => buildInsightsDataset()
  });

  ctrl.syncMount('zh-CN');
  ctrl.openContextDetails();
  assert.equal(ctrl.getState().pageVisible, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(ctrl.getState().pageVisible, true);
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.getState().pageVisible, true);

  const pageEl = ctrl.getPageEl();
  const dateChip = pageEl.querySelector('[data-om-date-range-chip="true"]');
  const customRange = pageEl.querySelector('[data-ag-ci-custom-range="true"]');
  assert.ok(dateChip && customRange);
  dateChip.click();
  assert.equal(customRange.hidden, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(customRange.hidden, true);
  assert.equal(ctrl.getState().pageVisible, true);

  const archiveBtn = pageEl.querySelector('.ag-ci-archive-trigger');
  if (archiveBtn) {
    archiveBtn.click();
    assert.ok(env.doc.getElementById('ag-ci-archive-menu'));
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(env.doc.getElementById('ag-ci-archive-menu'), null);
    assert.equal(ctrl.getState().pageVisible, true);
  }

  const selectTrigger = pageEl.querySelector('.ag-ph-select-trigger');
  if (selectTrigger) {
    selectTrigger.click();
    assert.ok(env.doc.getElementById('ag-themed-select-menu'));
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
    assert.equal(env.doc.getElementById('ag-themed-select-menu'), null);
    assert.equal(ctrl.getState().pageVisible, true);
  }

  const subModal = env.doc.createElement('div');
  subModal.setAttribute('role', 'dialog');
  subModal.setAttribute('aria-modal', 'true');
  pageEl.appendChild(subModal);
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(subModal.hidden, true);
  assert.equal(ctrl.getState().pageVisible, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.getState().pageVisible, false);

  ctrl.openProfileHome();
  assert.equal(ctrl.getState().profileVisible, true);
  const profileEl = ctrl.getProfilePageEl();
  const profileModal = env.doc.createElement('div');
  profileModal.setAttribute('role', 'dialog');
  profileEl.appendChild(profileModal);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(profileModal.hidden, false);
  assert.equal(ctrl.getState().profileVisible, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(profileModal.hidden, true);
  assert.equal(ctrl.getState().profileVisible, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.getState().profileVisible, false);

  ctrl.destroy();
  assert.equal(env.countDocListeners(), 0);
  assert.equal(env.countWinListeners(), 0);
});

test('R20-09 & R20-10: changed files stay clean of prohibited labels', () => {
  const forbidden = new RegExp('Pro\\s+Max', 'i');
  for (const rel of [
    'src/renderer/model-speed-compare.js',
    'src/renderer/insights-and-views.js',
    'tests/rsi-w20-pro4-speed-insights-perf.test.js'
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(forbidden.test(content), false, `Forbidden label found in ${rel}`);
  }
});
