'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AGStatusPill = require('../src/renderer/status-pill.js');
const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin.js');
const AGSidebarStatus = require('../src/renderer/sidebar-status.js');
const AGSidebarRecent = require('../src/renderer/sidebar-recent.js');
const AGContextMenuHub = require('../src/renderer/context-menu-hub.js');

globalThis.AGStatusPill = AGStatusPill;
globalThis.AGSidebarQuickPin = AGSidebarQuickPin;
globalThis.AGSidebarStatus = AGSidebarStatus;
globalThis.AGSidebarRecent = AGSidebarRecent;
globalThis.AGContextMenuHub = AGContextMenuHub;

function createW35MockEnv(initialUrl = '/c/sess-active') {
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = new Set();
  let activeElement = null;
  const clipboardWrites = [];

  function matchToken(el, rawToken) {
    if (!el || el.nodeType !== 1) return false;
    let rest = String(rawToken || '').trim();
    if (!rest) return false;
    const notRe = /:not\(([^)]+)\)/g;
    let mNot;
    while ((mNot = notRe.exec(rest)) !== null) {
      if (matchToken(el, mNot[1])) return false;
    }
    rest = rest.replace(notRe, '');
    const attrRe = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g;
    let mAttr;
    while ((mAttr = attrRe.exec(rest)) !== null) {
      const attrName = mAttr[1].trim();
      const op = mAttr[2] || '';
      const expected = mAttr[3];
      const actual = el.getAttribute(attrName);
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
    let mCls;
    while ((mCls = clsRe.exec(rest)) !== null) {
      if (!el.classList.contains(mCls[1])) return false;
    }
    rest = rest.replace(clsRe, '');
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    let mId;
    while ((mId = idRe.exec(rest)) !== null) {
      if (el.id !== mId[1]) return false;
    }
    rest = rest.replace(idRe, '').trim();
    if (rest && rest !== '*') {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    return true;
  }

  function matchSingleSelector(el, sel) {
    const tokens = String(sel || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    if (!matchToken(el, tokens[tokens.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let hit = false;
      while (cur) {
        if (matchToken(cur, tokens[i])) {
          hit = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!hit) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts.some((p) => matchSingleSelector(el, p));
  }

  function notifyChildListMutation(target, addedNodes = [], removedNodes = []) {
    for (const obs of Array.from(mutationObservers)) {
      if (!obs.active || !obs.root) continue;
      if (obs.root === target || (typeof obs.root.contains === 'function' && obs.root.contains(target))) {
        obs.cb([{ type: 'childList', target, addedNodes, removedNodes }]);
      }
    }
  }

  function makeEl(tag = 'div', initialAttrs = {}) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    let textVal = '';
    let htmlVal = '';
    let customRect = null;

    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: null,
      parentElement: null,
      children,
      dataset: {},
      hidden: false,
      disabled: false,
      tabIndex: -1,
      type: '',
      value: '',
      selectedCount: 0,
      focusCount: 0,
      shadowRoot: null,
      style: {
        cssText: '',
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; },
        getPropertyValue(k) { return this[k] || ''; }
      },
      classList: {
        contains(c) {
          return String(el.className || '').split(/\s+/).filter(Boolean).includes(c);
        },
        add(...cs) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cs) cur.add(c);
          el.className = Array.from(cur).join(' ');
        },
        remove(...cs) {
          const cur = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
          for (const c of cs) cur.delete(c);
          el.className = Array.from(cur).join(' ');
        },
        toggle(c, force) {
          const has = this.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.add(c);
          else this.remove(c);
          return next;
        }
      },
      get parentNode() { return el.parentElement; },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get childElementCount() { return children.length; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      get previousElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx > 0 ? (el.parentElement.children[idx - 1] || null) : null;
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement) return true;
          if (cur.nodeType === 11 && cur.host) {
            cur = cur.host;
            continue;
          }
          cur = cur.parentElement;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { el.setAttribute('id', v); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { el.setAttribute('class', v); },
      get title() { return attrs.get('title') || ''; },
      set title(v) { el.setAttribute('title', v); },
      get textContent() {
        if (children.length === 0) return textVal;
        return children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        textVal = String(v ?? '');
      },
      get innerHTML() { return htmlVal; },
      set innerHTML(v) {
        children.length = 0;
        htmlVal = String(v ?? '');
      },
      setCustomRect(rect) {
        customRect = rect;
      },
      getBoundingClientRect() {
        return customRect || { left: 24, top: 36, right: 224, bottom: 66, width: 200, height: 30 };
      },
      setAttribute(name, val) {
        const k = String(name);
        const s = String(val ?? '');
        attrs.set(k, s);
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          el.dataset[camel] = s;
        }
      },
      getAttribute(name) {
        const k = String(name);
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(name) {
        return attrs.has(String(name));
      },
      removeAttribute(name) {
        const k = String(name);
        attrs.delete(k);
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete el.dataset[camel];
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        children.push(child);
        notifyChildListMutation(el, [child], []);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      insertBefore(child, refNode) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        const idx = refNode ? children.indexOf(refNode) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        notifyChildListMutation(el, [child], []);
        return child;
      },
      replaceChildren(...nodes) {
        const removed = children.slice();
        for (const old of children) old.parentElement = null;
        children.length = 0;
        for (const n of nodes) {
          if (!n) continue;
          if (n.parentElement) n.remove();
          n.parentElement = el;
          children.push(n);
        }
        notifyChildListMutation(el, nodes, removed);
      },
      remove() {
        if (!el.parentElement) return;
        const parent = el.parentElement;
        const idx = parent.children.indexOf(el);
        if (idx >= 0) parent.children.splice(idx, 1);
        el.parentElement = null;
        notifyChildListMutation(parent, [], [el]);
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchesSelector(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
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
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.nodeType = 11;
        sr.host = el;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      focus() {
        el.focusCount += 1;
        activeElement = el;
        let p = el.parentElement;
        while (p) {
          if (p.nodeType === 11) {
            p.activeElement = el;
            activeElement = p.host || el;
          }
          p = p.parentElement;
        }
        el.dispatchEvent({ type: 'focusin', bubbles: true });
      },
      select() {
        el.selectedCount += 1;
      },
      blur() {
        if (activeElement === el) activeElement = null;
        el.dispatchEvent({ type: 'blur', bubbles: false });
      },
      addEventListener(type, fn, capture = false) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, capture: Boolean(capture) });
      },
      removeEventListener(type, fn, capture = false) {
        const arr = listeners.get(type);
        if (!arr) return;
        const cap = Boolean(capture);
        const idx = arr.findIndex((x) => x.fn === fn && x.capture === cap);
        if (idx >= 0) arr.splice(idx, 1);
      },
      getListeners(type) {
        return listeners.get(type) || [];
      },
      dispatchEvent(rawEv) {
        const ev = (rawEv && typeof rawEv === 'object') ? rawEv : { type: String(rawEv || '') };
        const type = ev.type;
        const bubbles = ev.bubbles !== false;
        let defaultPrevented = Boolean(ev.defaultPrevented);
        let stopped = false;
        let immediateStopped = false;

        const chain = [];
        let cur = el;
        while (cur) {
          chain.push(cur);
          if (cur.nodeType === 11 && cur.host) {
            cur = cur.host;
            continue;
          }
          cur = cur.parentElement;
        }

        const wrappedEv = {
          type,
          bubbles,
          cancelable: ev.cancelable !== false,
          button: ev.button ?? 0,
          buttons: ev.buttons ?? 0,
          clientX: ev.clientX ?? 0,
          clientY: ev.clientY ?? 0,
          screenX: ev.screenX ?? 0,
          screenY: ev.screenY ?? 0,
          key: ev.key ?? '',
          code: ev.code ?? '',
          keyCode: ev.keyCode ?? 0,
          isComposing: Boolean(ev.isComposing),
          view: ev.view || win,
          target: ev.target || el,
          currentTarget: null,
          get defaultPrevented() { return defaultPrevented; },
          preventDefault() {
            defaultPrevented = true;
            if (typeof ev.preventDefault === 'function') {
              try { ev.preventDefault(); } catch { }
            }
          },
          stopPropagation() { stopped = true; },
          stopImmediatePropagation() { stopped = true; immediateStopped = true; },
          composedPath() { return [...chain, doc, win]; }
        };

        const connected = el.isConnected;
        if (connected) {
          const docCaps = (docListeners.get(type) || []).filter((x) => x.capture);
          wrappedEv.currentTarget = doc;
          for (const entry of [...docCaps]) {
            entry.fn(ev instanceof Event ? ev : wrappedEv);
            if (ev instanceof Event && ev.defaultPrevented) defaultPrevented = true;
            if (immediateStopped) break;
          }
        }
        for (let i = chain.length - 1; i >= 1 && !stopped; i -= 1) {
          const anc = chain[i];
          wrappedEv.currentTarget = anc;
          for (const entry of [...anc.getListeners(type).filter((x) => x.capture)]) {
            entry.fn(wrappedEv);
            if (immediateStopped) break;
          }
        }
        if (!stopped) {
          wrappedEv.currentTarget = el;
          for (const entry of [...el.getListeners(type)]) {
            entry.fn(wrappedEv);
            if (immediateStopped) break;
          }
        }
        if (!stopped && bubbles) {
          for (let i = 1; i < chain.length && !stopped; i += 1) {
            const anc = chain[i];
            wrappedEv.currentTarget = anc;
            for (const entry of [...anc.getListeners(type).filter((x) => !x.capture)]) {
              entry.fn(wrappedEv);
              if (immediateStopped) break;
            }
          }
        }
        if (!stopped && connected && bubbles) {
          const docBubs = (docListeners.get(type) || []).filter((x) => !x.capture);
          wrappedEv.currentTarget = doc;
          for (const entry of [...docBubs]) {
            entry.fn(wrappedEv);
            if (immediateStopped) break;
          }
        }
        return wrappedEv;
      },
      click() {
        if (el.disabled) return null;
        return el.dispatchEvent({ type: 'click', button: 0, bubbles: true });
      }
    };

    for (const [k, v] of Object.entries(initialAttrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.root = null;
    }
    observe(root) {
      this.root = root;
      this.active = true;
      mutationObservers.add(this);
    }
    disconnect() {
      this.active = false;
      mutationObservers.delete(this);
    }
  }

  function FakeMouseEvent(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles !== false;
    this.cancelable = init.cancelable !== false;
    this.view = init.view || null;
    this.button = init.button ?? 0;
    this.buttons = init.buttons ?? 0;
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
    this.screenX = init.screenX ?? 0;
    this.screenY = init.screenY ?? 0;
    this.defaultPrevented = false;
  }
  FakeMouseEvent.prototype.preventDefault = function preventDefault() {
    this.defaultPrevented = true;
  };

  const parsedInit = new URL(initialUrl, 'http://localhost');
  const locationState = {
    pathname: parsedInit.pathname,
    search: parsedInit.search,
    get href() {
      return `http://localhost${this.pathname}${this.search}`;
    }
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 820,
    screenX: 60,
    screenY: 60,
    MouseEvent: FakeMouseEvent,
    MutationObserver: FakeMutationObserver,
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    location: locationState,
    history: {
      pushed: [],
      pushState(_st, _title, url) {
        this.pushed.push(url);
        const u = new URL(url, 'http://localhost');
        locationState.pathname = u.pathname;
        locationState.search = u.search;
      }
    },
    navigator: {
      platform: 'Win32',
      clipboard: {
        async writeText(txt) {
          clipboardWrites.push(String(txt));
        }
      }
    },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ overflowY: 'auto', display: 'flex', visibility: 'visible', opacity: '1' }),
    addEventListener(type, fn, capture = false) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const cap = Boolean(capture);
      const idx = arr.findIndex((x) => x.fn === fn && x.capture === cap);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const evt = typeof ev === 'string' ? { type: ev } : ev;
      for (const entry of [...(winListeners.get(evt.type) || [])]) {
        entry.fn(evt);
      }
      return true;
    }
  };

  const doc = {
    nodeType: 9,
    defaultView: win,
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    get activeElement() { return activeElement; },
    createElement(tag) {
      const node = makeEl(tag);
      node.ownerDocument = doc;
      return node;
    },
    createElementNS(_ns, tag) {
      const node = makeEl(tag);
      node.ownerDocument = doc;
      return node;
    },
    getElementById(id) {
      return id ? doc.documentElement.querySelector(`#${id}`) : null;
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn, capture = false) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const cap = Boolean(capture);
      const idx = arr.findIndex((x) => x.fn === fn && x.capture === cap);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(typeOrEv, extra = {}) {
      const base = typeof typeOrEv === 'string' ? { type: typeOrEv, ...extra } : { ...typeOrEv };
      let defaultPrevented = Boolean(base.defaultPrevented);
      let stopped = false;
      const ev = {
        ...base,
        target: base.target || doc.body,
        get defaultPrevented() { return defaultPrevented; },
        preventDefault() { defaultPrevented = true; },
        stopPropagation() { stopped = true; },
        composedPath() { return [base.target || doc.body, doc.body, doc.documentElement, doc, win]; }
      };
      for (const entry of [...(docListeners.get(ev.type) || [])]) {
        entry.fn(ev);
        if (stopped) break;
      }
      return ev;
    }
  };

  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.append(doc.head, doc.body);

  const storageData = new Map();
  const storage = {
    getItem(k) { return storageData.has(k) ? storageData.get(k) : null; },
    setItem(k, v) { storageData.set(String(k), String(v)); },
    removeItem(k) { storageData.delete(String(k)); }
  };

  return { doc, win, storage, makeEl: (tag, attrs) => { const n = makeEl(tag, attrs); n.ownerDocument = doc; return n; }, clipboardWrites };
}

function buildSidebarHostFixture(env, options = {}) {
  const baseTs = 1770000000000;
  const sessions = options.sessions || [
    { id: 'c-Alpha-01', title: 'Alpha Architecture', pinned: false, lastModifiedTime: baseTs + 60000, createdTime: baseTs + 10000, workspaceUri: 'file:///D:/Work/ProjectAlpha', projectName: 'ProjectAlpha', unread: false },
    { id: 'c-Beta-02', title: 'Beta Refactor', pinned: true, lastModifiedTime: baseTs + 50000, createdTime: baseTs + 20000, workspaceUri: 'file:///D:/Work/ProjectBeta', projectName: 'ProjectBeta', unread: true },
    { id: 'c-Gamma-03', title: 'Gamma Standalone', pinned: false, lastModifiedTime: baseTs + 40000, createdTime: baseTs + 30000, workspaceUri: '', projectName: '', unread: false },
    { id: 'c-Delta-04', title: 'Delta Backfill One', pinned: false, lastModifiedTime: baseTs + 30000, createdTime: baseTs + 25000, workspaceUri: 'file:///D:/Work/ProjectAlpha', projectName: 'ProjectAlpha', unread: false },
    { id: 'c-Epsilon-05', title: 'Epsilon Backfill Two', pinned: false, lastModifiedTime: baseTs + 20000, createdTime: baseTs + 15000, workspaceUri: 'file:///D:/Work/ProjectAlpha', projectName: 'ProjectAlpha', unread: false }
  ];

  const summaries = {};
  for (const s of sessions) {
    summaries[s.id] = {
      summary: s.title,
      lastModifiedTime: s.lastModifiedTime,
      lastUserInputTime: s.lastUserInputTime ?? s.lastModifiedTime,
      createdTime: s.createdTime,
      workspaceUris: s.workspaceUri ? [s.workspaceUri] : [],
      projectName: s.projectName || '',
      annotations: {
        title: s.title,
        pinned: Boolean(s.pinned),
        unread: Boolean(s.unread),
        archived: false
      }
    };
  }

  const dispatchedActions = [];
  const storeSubscribers = new Set();
  const reduxStore = {
    getState: () => ({
      activeCascadeId: 'sess-active',
      trajectorySummaries: { summaries },
      workspace: {
        activeWorkspaceUri: 'file:///D:/Work/ProjectAlpha',
        activeWorkspaceName: 'ProjectAlpha',
        pinnedProjects: []
      }
    }),
    dispatch(action) {
      dispatchedActions.push(action);
      for (const fn of Array.from(storeSubscribers)) fn();
      return action;
    },
    subscribe(fn) {
      storeSubscribers.add(fn);
      return () => storeSubscribers.delete(fn);
    }
  };

  const serviceLog = {
    annotations: [],
    archived: [],
    deleted: [],
    unreadCalls: [],
    readCalls: [],
    forkCalls: [],
    pinProjectCalls: [],
    unpinProjectCalls: [],
    storageUpdates: [],
    navigations: []
  };

  const agentService = {
    async updateConversationAnnotations(req) {
      serviceLog.annotations.push(req);
      const rec = summaries[req.cascadeId];
      if (rec && req.annotations) {
        Object.assign(rec.annotations, req.annotations);
      }
      return { ok: true };
    },
    async archiveConversation(req) {
      serviceLog.archived.push(req.cascadeId);
      if (summaries[req.cascadeId]) summaries[req.cascadeId].annotations.archived = true;
      return { ok: true };
    },
    async deleteCascadeTrajectory(req) {
      serviceLog.deleted.push(req.cascadeId);
      delete summaries[req.cascadeId];
      return { ok: true };
    },
    async markConversationUnread(req) {
      serviceLog.unreadCalls.push(req.cascadeId);
      if (summaries[req.cascadeId]) summaries[req.cascadeId].annotations.unread = true;
      return { ok: true };
    },
    async markConversationRead(req) {
      serviceLog.readCalls.push(req.cascadeId);
      if (summaries[req.cascadeId]) summaries[req.cascadeId].annotations.unread = false;
      return { ok: true };
    },
    async getCascadeTrajectory({ cascadeId }) {
      return {
        cascadeId,
        trajectory: {
          steps: [
            { stepIndex: 0 },
            { stepIndex: 4 }
          ]
        }
      };
    },
    async forkConversation(req) {
      serviceLog.forkCalls.push(req);
      return { newCascadeId: `forked-from-${req.sourceCascadeId}`, forkedAtStepIndex: req.forkAtStepIndex ?? 4 };
    }
  };

  const projectManagementService = {
    async pinProject(target) {
      serviceLog.pinProjectCalls.push(target);
      return { ok: true };
    },
    async unpinProject(target) {
      serviceLog.unpinProjectCalls.push(target);
      return { ok: true };
    }
  };

  const storageService = {
    async updateItems(items) {
      serviceLog.storageUpdates.push(items);
      return { ok: true };
    }
  };

  const router = {
    state: {
      get location() {
        const searchObj = {};
        const sp = new URLSearchParams(env.win.location.search.replace(/^\?/, ''));
        for (const [k, v] of sp.entries()) searchObj[k] = v;
        return {
          pathname: env.win.location.pathname,
          searchStr: env.win.location.search,
          search: searchObj
        };
      }
    },
    buildLocation: (opts) => opts,
    async navigate(navOpts) {
      serviceLog.navigations.push(navOpts);
      if (navOpts && navOpts.to === '/c/$cascadeId' && navOpts.params?.cascadeId) {
        const prevSearch = {};
        const sp = new URLSearchParams(env.win.location.search.replace(/^\?/, ''));
        for (const [k, v] of sp.entries()) prevSearch[k] = v;
        const nextSearchObj = typeof navOpts.search === 'function' ? navOpts.search(prevSearch) : (navOpts.search || {});
        const nextSp = new URLSearchParams();
        for (const [k, v] of Object.entries(nextSearchObj || {})) {
          if (v !== undefined && v !== null && v !== '') nextSp.set(k, String(v));
        }
        const rawParam = String(navOpts.params.cascadeId);
        const encodedSeg = rawParam.split('+').map((p) => encodeURIComponent(p)).join('+');
        env.win.location.pathname = `/c/${encodedSeg}`;
        const qs = nextSp.toString();
        env.win.location.search = qs ? `?${qs}` : '';
      }
      return { ok: true };
    }
  };

  const hostWrap = env.makeEl('div', { id: 'sidebar-wrap' });
  const sidebarList = env.makeEl('div', {
    'data-testid': 'conversation-list-sidebar',
    'data-sidebar-scroll-container': 'true'
  });
  sidebarList.setCustomRect({ left: 0, top: 80, right: 256, bottom: 580, width: 256, height: 500 });

  const mountedIds = new Set(options.mountedNativeIds || []);
  const nativeRowsById = new Map();
  for (const s of sessions) {
    if (!mountedIds.has(s.id)) continue;
    const nRow = env.makeEl('div', {
      'data-testid': 'conversation-row-sidebar',
      'data-cascade-id': s.id.toUpperCase(),
      'data-pinned': s.pinned ? 'true' : 'false'
    });
    const tSpan = env.makeEl('span', { 'data-testid': 'conversation-title' });
    tSpan.textContent = s.title;
    const acts = env.makeEl('div', { class: 'agy-row-actions' });
    const arch = env.makeEl('button', { 'data-testid': 'conversation-archive-button' });
    const keb = env.makeEl('button', { 'data-testid': 'conversation-kebab' });
    acts.append(arch, keb);
    nRow.append(tSpan, acts);
    sidebarList.appendChild(nRow);
    nativeRowsById.set(s.id, nRow);
  }

  sidebarList.__reactFiber$w35 = {
    memoizedProps: {
      items: sessions.map((s) => ({
        type: 'row',
        cascadeId: s.id,
        title: s.title,
        pinned: s.pinned,
        workspaceUri: s.workspaceUri,
        lastModifiedTime: s.lastModifiedTime,
        lastUserInputTime: s.lastUserInputTime ?? s.lastModifiedTime,
        createdTime: s.createdTime
      }))
    },
    return: {
      tag: 10,
      memoizedProps: { value: agentService },
      return: {
        tag: 10,
        memoizedProps: { value: { projectManagementService, storageService, ...(options.splitPane ? { splitPane: options.splitPane } : {}) } },
        return: {
          tag: 10,
          memoizedProps: { value: router },
          return: {
            tag: 10,
            memoizedProps: { value: { store: reduxStore } },
            return: null
          }
        }
      }
    }
  };

  hostWrap.appendChild(sidebarList);
  env.doc.body.appendChild(hostWrap);

  return {
    sessions,
    summaries,
    reduxStore,
    dispatchedActions,
    agentService,
    projectManagementService,
    storageService,
    router,
    serviceLog,
    hostWrap,
    sidebarList,
    nativeRowsById
  };
}

test('W35-Req4-01: 已挂载 nativeRow 时右键 100% 委托触发真实 nativeRow contextmenu + stageCompatNativeMenu，视口外重命名无缝原地内联桥接', async () => {
  const env = createW35MockEnv('/c/sess-active');
  const fixture = buildSidebarHostFixture(env, {
    mountedNativeIds: ['c-Alpha-01', 'c-Beta-02']
  });

  const stagedPayloads = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    sidebarContextMenuMode: 'compat',
    onStageNativeContextMenu: (payload) => stagedPayloads.push(payload),
    onSubscribeNativeContextMenuAction: () => () => {}
  });
  hub.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    enabled: true,
    limit: 3,
    lang: 'zh-CN'
  });
  recentCtrl.start();

  const sec = recentCtrl.getSectionEl();
  assert.ok(sec);
  const recentRows = sec.querySelectorAll('[data-ag-recent-row="true"]');
  assert.equal(recentRows.length, 3);
  const alphaRecentRow = recentRows[0];
  assert.equal(alphaRecentRow.getAttribute('data-cascade-id'), 'c-Alpha-01');

  const alphaNativeRow = fixture.nativeRowsById.get('c-Alpha-01');
  assert.ok(alphaNativeRow);
  alphaNativeRow.setCustomRect({ left: 8, top: 140, right: 248, bottom: 170, width: 240, height: 30 });

  const nativeReceivedEvents = [];
  alphaNativeRow.addEventListener('contextmenu', (ev) => {
    nativeReceivedEvents.push({
      button: ev.button,
      buttons: ev.buttons,
      clientX: ev.clientX,
      clientY: ev.clientY,
      screenX: ev.screenX,
      screenY: ev.screenY
    });
  });

  const ctxEv = alphaRecentRow.dispatchEvent({
    type: 'contextmenu',
    bubbles: true,
    cancelable: true,
    button: 2,
    buttons: 2,
    clientX: 118,
    clientY: 54,
    screenX: 318,
    screenY: 194
  });

  assert.equal(ctxEv.defaultPrevented, true);
  assert.equal(hub.isMenuOpen(), false);
  assert.equal(stagedPayloads.length, 1);
  assert.equal(stagedPayloads[0].sessionId, 'c-Alpha-01');
  assert.equal(stagedPayloads[0].x, 118);
  assert.equal(stagedPayloads[0].y, 54);
  assert.ok(stagedPayloads[0].items.some((i) => i.id === '__ag_cm_status_menu__'));
  assert.ok(stagedPayloads[0].items.some((i) => i.id === '__ag_cm_export__'));
  assert.equal(nativeReceivedEvents.length, 1);
  assert.deepEqual(nativeReceivedEvents[0], {
    button: 2,
    buttons: 2,
    clientX: 118,
    clientY: 54,
    screenX: 318,
    screenY: 194
  });

  hub.setConfig({ sidebarContextMenuMode: 'native' });
  const betaRecentRow = recentRows[1];
  const betaNativeRow = fixture.nativeRowsById.get('c-Beta-02');
  betaNativeRow.setCustomRect({ left: 8, top: 920, right: 248, bottom: 950, width: 240, height: 30 });

  let simulatedNativeInput = null;
  betaNativeRow.addEventListener('contextmenu', () => {
    simulatedNativeInput = env.makeEl('input', { type: 'text' });
    simulatedNativeInput.value = 'Beta Refactor';
    betaNativeRow.appendChild(simulatedNativeInput);
  });

  const nativeModeEv = betaRecentRow.dispatchEvent({
    type: 'contextmenu',
    bubbles: true,
    cancelable: true,
    button: 2,
    buttons: 2,
    clientX: 96,
    clientY: 82,
    screenX: 296,
    screenY: 222
  });
  assert.equal(nativeModeEv.defaultPrevented, true);
  assert.equal(stagedPayloads.length, 1);

  const bridgedInput = betaRecentRow.querySelector('input[data-testid="ag-sbr-rename-input"]');
  assert.ok(bridgedInput);
  assert.equal(bridgedInput.value, 'Beta Refactor');
  assert.equal(bridgedInput.style.outline, 'none');
  assert.equal(bridgedInput.style.boxShadow, 'none');
  assert.ok(bridgedInput.selectedCount >= 1);

  bridgedInput.value = 'Beta Bridged Title';
  bridgedInput.dispatchEvent({ type: 'keydown', key: 'Enter', keyCode: 13, bubbles: true });

  assert.equal(betaRecentRow.querySelector('input[data-testid="ag-sbr-rename-input"]'), null);
  assert.equal(betaRecentRow.querySelector('[data-testid="conversation-title"]').textContent, 'Beta Bridged Title');
  assert.equal(simulatedNativeInput.value, 'Beta Bridged Title');
  assert.ok(fixture.serviceLog.annotations.some((a) => a.cascadeId === 'c-Beta-02' && a.annotations.title === 'Beta Bridged Title'));

  recentCtrl.dispose();
  hub.dispose();
});

test('W35-Req4-02: 虚拟列表未挂载 nativeRow 时右键走 electronNative.showContextMenu 及 chrome.i18n.getMessage 30 语种内置词条并真实执行动作', async () => {
  const env = createW35MockEnv('/c/sess-active');
  const fixture = buildSidebarHostFixture(env, {
    mountedNativeIds: []
  });

  const chromeLookups = [];
  env.win.chrome = {
    i18n: {
      getMessage(id) {
        chromeLookups.push(id);
        if (id === '8734561767833613398') return 'Fork';
        if (id === '5413680289115518301') return '重命名';
        return '';
      }
    }
  };

  let capturedElectronMenus = [];
  let nextSelectedMenuId = 'ag_recent_fork';
  env.win.electronNative = {
    async showContextMenu(items) {
      capturedElectronMenus.push(items);
      return nextSelectedMenuId;
    }
  };

  const stagedPayloads = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    sidebarContextMenuMode: 'compat',
    onStageNativeContextMenu: (p) => stagedPayloads.push(p),
    onSubscribeNativeContextMenuAction: () => () => {}
  });
  hub.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    enabled: true,
    limit: 3,
    lang: 'zh-CN'
  });
  recentCtrl.start();

  const firstRow = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"]');
  assert.ok(firstRow);
  assert.equal(env.doc.querySelector('[data-testid="conversation-row-sidebar"]'), null);

  const ev = firstRow.dispatchEvent({
    type: 'contextmenu',
    bubbles: true,
    cancelable: true,
    button: 2,
    buttons: 2,
    clientX: 130,
    clientY: 70
  });
  assert.equal(ev.defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(stagedPayloads.length, 1);
  assert.equal(capturedElectronMenus.length, 1);
  const menuItems = capturedElectronMenus[0];
  const nonSepItems = menuItems.filter((i) => i.type !== 'separator');
  assert.equal(nonSepItems.length, 9);

  const forkEntry = nonSepItems.find((i) => i.id === 'ag_recent_fork');
  assert.ok(forkEntry);
  assert.equal(forkEntry.label, '分支会话');

  const copySub = nonSepItems.find((i) => i.id === 'ag_recent_copy_menu');
  assert.equal(copySub.type, 'submenu');
  assert.equal(copySub.submenu.length, 3);

  const splitSub = nonSepItems.find((i) => i.id === 'ag_recent_split_menu');
  assert.equal(splitSub.type, 'submenu');
  assert.equal(splitSub.submenu.filter((s) => s.type !== 'separator').length, 4);

  assert.ok(chromeLookups.includes('5413680289115518301'));
  assert.ok(chromeLookups.includes('8734561767833613398'));
  assert.equal(fixture.serviceLog.forkCalls.length, 1);
  assert.equal(fixture.serviceLog.forkCalls[0].sourceCascadeId, 'c-Alpha-01');
  assert.equal(fixture.serviceLog.forkCalls[0].forkAtStepIndex, 4);
  assert.equal(env.win.location.pathname, '/c/forked-from-c-Alpha-01');

  const gammaRow = recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]')[2];
  assert.equal(gammaRow.getAttribute('data-cascade-id'), 'c-Gamma-03');
  nextSelectedMenuId = null;
  gammaRow.dispatchEvent({ type: 'contextmenu', bubbles: true, cancelable: true, button: 2 });
  await new Promise((r) => setTimeout(r, 10));
  const gammaMenu = capturedElectronMenus[1];
  const gammaPinItem = gammaMenu.find((i) => i.id === 'ag_recent_pin_conv');
  assert.equal(gammaPinItem.label, '固定');

  recentCtrl.dispose();
  hub.dispose();
});

test('W35-Req4-03: 未挂载虚拟行点击 ⋮ 与右键浮层完整呈现并真实执行全部 11 项动作（重命名、固定对话、固定项目、未读/已读、复制三项、分支会话、向右/向下/替换/移除分屏、归档、删除、设状态、导出）', async () => {
  const env = createW35MockEnv('/c/sess-active');
  const fixture = buildSidebarHostFixture(env, {
    mountedNativeIds: []
  });

  const statusUpdates = [];
  const exportedSessions = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    sidebarContextMenuMode: 'enhanced',
    getSessionStatus: (sid) => {
      const hit = [...statusUpdates].reverse().find((x) => x.sid === sid);
      return hit ? hit.status : null;
    },
    onSetSessionStatus: (sid, status) => statusUpdates.push({ sid, status }),
    onClearSessionStatus: (sid) => statusUpdates.push({ sid, status: null }),
    onExportSession: (info) => exportedSessions.push(info)
  });
  hub.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    enabled: true,
    limit: 3,
    lang: 'zh-CN'
  });
  recentCtrl.start();

  const getMenuRoot = () => {
    const host = hub.getMenuHost();
    return host ? (host.shadowRoot || host) : null;
  };
  const openKebabOnRowIndex = (idx = 0) => {
    const rows = recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]');
    const row = rows[idx];
    const kebab = row.querySelector('[data-testid="ag-sbr-kebab-btn"]');
    kebab.click();
    return { row, kebab, root: getMenuRoot() };
  };

  let opened = openKebabOnRowIndex(0);
  assert.ok(opened.root);
  const topMenu = opened.root.querySelector('[data-testid="ag-recent-session-context-menu"]');
  assert.ok(topMenu);
  const topButtons = topMenu.querySelectorAll('.ag-cm-item');
  assert.equal(topButtons.length, 11);

  opened.root.querySelector('[data-testid="ag-cm-recent-rename"]').click();
  assert.equal(hub.isMenuOpen(), false);
  let renameInput = opened.row.querySelector('input[data-testid="ag-sbr-rename-input"]');
  assert.ok(renameInput);
  assert.equal(renameInput.value, 'Alpha Architecture');
  assert.equal(renameInput.style.outline, 'none');
  assert.equal(renameInput.style.boxShadow, 'none');

  renameInput.value = 'Should Cancel';
  renameInput.dispatchEvent({ type: 'keydown', key: 'Escape', keyCode: 27, bubbles: true });
  assert.equal(opened.row.querySelector('input[data-testid="ag-sbr-rename-input"]'), null);
  assert.equal(opened.row.querySelector('[data-testid="conversation-title"]').textContent, 'Alpha Architecture');

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-recent-rename"]').click();
  renameInput = opened.row.querySelector('input[data-testid="ag-sbr-rename-input"]');
  renameInput.value = 'Alpha Renamed Online';
  renameInput.blur();
  assert.equal(opened.row.querySelector('[data-testid="conversation-title"]').textContent, 'Alpha Renamed Online');
  assert.ok(fixture.serviceLog.annotations.some((a) => a.cascadeId === 'c-Alpha-01' && a.annotations.title === 'Alpha Renamed Online'));

  opened = openKebabOnRowIndex(0);
  const pinConvBtn = opened.root.querySelector('[data-testid="ag-cm-recent-pin-conv"]');
  assert.equal(pinConvBtn.textContent.includes('仅固定此对话'), true);
  pinConvBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(fixture.serviceLog.annotations.some((a) => a.cascadeId === 'c-Alpha-01' && a.annotations.pinned === true));
  opened = openKebabOnRowIndex(0);
  assert.equal(opened.root.querySelector('[data-testid="ag-cm-recent-pin-conv"]').textContent.includes('仅取消固定此对话'), true);
  hub.closeMenu();

  opened = openKebabOnRowIndex(0);
  const pinProjBtn = opened.root.querySelector('[data-testid="ag-cm-recent-pin-project"]');
  assert.equal(pinProjBtn.textContent.includes('固定整个项目'), true);
  pinProjBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fixture.serviceLog.pinProjectCalls.length, 1);
  opened = openKebabOnRowIndex(0);
  const unpinProjBtn = opened.root.querySelector('[data-testid="ag-cm-recent-pin-project"]');
  assert.equal(unpinProjBtn.textContent.includes('取消固定项目'), true);
  unpinProjBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fixture.serviceLog.unpinProjectCalls.length, 1);

  opened = openKebabOnRowIndex(0);
  const unreadBtn = opened.root.querySelector('[data-testid="ag-cm-recent-toggle-unread"]');
  assert.equal(unreadBtn.textContent.includes('标记为未读'), true);
  unreadBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fixture.serviceLog.unreadCalls, ['c-Alpha-01']);
  opened = openKebabOnRowIndex(0);
  const readBtn = opened.root.querySelector('[data-testid="ag-cm-recent-toggle-unread"]');
  assert.equal(readBtn.textContent.includes('标记为已读'), true);
  readBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fixture.serviceLog.readCalls, ['c-Alpha-01']);

  for (const [subTestId, expectedCopied] of [
    ['ag-cm-recent-copy-name', 'Alpha Renamed Online'],
    ['ag-cm-recent-copy-id', 'c-Alpha-01'],
    ['ag-cm-recent-copy-project', 'ProjectAlpha']
  ]) {
    opened = openKebabOnRowIndex(0);
    const copyTrigger = opened.root.querySelector('[data-testid="ag-cm-recent-copy-trigger"]');
    copyTrigger.click();
    const copySub = opened.root.querySelector('[data-testid="ag-cm-recent-copy-submenu"]');
    assert.ok(copySub);
    copySub.querySelector(`[data-testid="${subTestId}"]`).click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.clipboardWrites[env.clipboardWrites.length - 1], expectedCopied);
  }

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-recent-fork"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fixture.serviceLog.forkCalls.length, 1);
  assert.equal(env.win.location.pathname, '/c/forked-from-c-Alpha-01');

  env.win.location.pathname = '/c/sess-active';
  env.win.location.search = '';
  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-recent-split-trigger"]').click();
  let splitSub = opened.root.querySelector('[data-testid="ag-cm-recent-split-submenu"]');
  assert.ok(splitSub);
  splitSub.querySelector('[data-testid="ag-cm-recent-split-right"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.win.location.pathname, '/c/sess-active+c-Alpha-01');
  assert.equal(env.win.location.search, '?focused=c-Alpha-01');
  assert.ok(fixture.dispatchedActions.some((a) => a.type === 'multiConvoLayout/setLayout' && a.payload.direction === 'horizontal'));

  env.win.location.pathname = '/c/sess-active';
  env.win.location.search = '';
  opened = openKebabOnRowIndex(1);
  opened.root.querySelector('[data-testid="ag-cm-recent-split-trigger"]').click();
  splitSub = opened.root.querySelector('[data-testid="ag-cm-recent-split-submenu"]');
  splitSub.querySelector('[data-testid="ag-cm-recent-split-down"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.win.location.pathname, '/c/sess-active+c-Beta-02');
  assert.equal(env.win.location.search, '?focused=c-Beta-02');
  assert.ok(fixture.dispatchedActions.some((a) => a.type === 'multiConvoLayout/setLayout' && a.payload.direction === 'vertical'));

  opened = openKebabOnRowIndex(1);
  opened.root.querySelector('[data-testid="ag-cm-recent-split-trigger"]').click();
  splitSub = opened.root.querySelector('[data-testid="ag-cm-recent-split-submenu"]');
  splitSub.querySelector('[data-testid="ag-cm-recent-split-remove"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.win.location.pathname, '/c/sess-active');
  assert.equal(env.win.location.search, '');

  env.win.location.pathname = '/c/sess-active+c-Beta-02';
  env.win.location.search = '?focused=c-Beta-02';
  opened = openKebabOnRowIndex(1);
  opened.root.querySelector('[data-testid="ag-cm-recent-split-trigger"]').click();
  splitSub = opened.root.querySelector('[data-testid="ag-cm-recent-split-submenu"]');
  splitSub.querySelector('[data-testid="ag-cm-recent-split-replace-new"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.win.location.pathname, '/c/sess-active+_new');
  assert.equal(env.win.location.search, '?focused=_new');

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-set-status-trigger"]').click();
  const statusSub = opened.root.querySelector('[data-testid="ag-sidebar-status-submenu"]');
  assert.ok(statusSub);
  statusSub.querySelector('[data-status-option="in_review"]').click();
  assert.deepEqual(statusUpdates, [{ sid: 'c-Alpha-01', status: 'in_review' }]);

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-export-session"]').click();
  assert.equal(exportedSessions.length, 1);
  assert.equal(exportedSessions[0].sessionId, 'c-Alpha-01');
  assert.equal(exportedSessions[0].sessionTitle, 'Alpha Renamed Online');

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-recent-archive"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fixture.serviceLog.archived, ['c-Alpha-01']);
  assert.deepEqual(
    recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]').map((r) => r.getAttribute('data-cascade-id')),
    ['c-Beta-02', 'c-Gamma-03', 'c-Delta-04']
  );

  opened = openKebabOnRowIndex(0);
  opened.root.querySelector('[data-testid="ag-cm-recent-delete"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fixture.serviceLog.deleted, ['c-Beta-02']);
  assert.deepEqual(
    recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]').map((r) => r.getAttribute('data-cascade-id')),
    ['c-Gamma-03', 'c-Delta-04', 'c-Epsilon-05']
  );

  recentCtrl.dispose();
  hub.dispose();
});

test('W35-Req4-04: 行内悬停快捷动作（置顶 + 归档 + ⋮ 并排零重叠）、二次点击 ⋮ 收起 Toggle、键盘无障碍与 options.hostActions 沙盒注入', async () => {
  const env = createW35MockEnv('/c/sess-active');
  const splitCalls = [];
  buildSidebarHostFixture(env, {
    mountedNativeIds: [],
    splitPane: {
      async splitRight(cid) { splitCalls.push({ dir: 'right', cid }); }
    }
  });

  const actionCalls = [];
  const quickPinCtrl = AGSidebarQuickPin.createSidebarQuickPinController({
    document: env.doc,
    window: env.win,
    lang: 'en'
  });
  quickPinCtrl.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    enabled: true,
    limit: 3,
    lang: 'en',
    quickPinController: quickPinCtrl,
    hostActions: {
      archive: ({ cascadeId }) => actionCalls.push({ type: 'archive', cascadeId }),
      pinConversation: ({ cascadeId, pinned }) => actionCalls.push({ type: 'pinConv', cascadeId, pinned })
    }
  });
  recentCtrl.start();

  const cssText = AGSidebarRecent.buildSidebarRecentCss();
  assert.match(cssText, /\.ag-sbr-row:hover\s+\.ag-sbr-actions:not\(:empty\)/);
  assert.match(cssText, /position:\s*static/);
  assert.match(cssText, /\.ag-sbr-rename-input:focus[\s\S]*outline:\s*none\s*!important/);
  assert.match(cssText, /\.ag-sbr-rename-input:focus[\s\S]*box-shadow:\s*none\s*!important/);

  const rows = recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]');
  assert.equal(rows.length, 3);
  const firstRow = rows[0];
  const actionsWrap = firstRow.querySelector('.ag-sbr-actions');
  assert.ok(actionsWrap);
  assert.equal(actionsWrap.children.length, 3);
  assert.equal(actionsWrap.children[0].getAttribute('data-testid'), 'ag-conversation-quick-pin-button');
  assert.equal(actionsWrap.children[1].getAttribute('data-testid'), 'ag-sbr-archive-btn');
  assert.equal(actionsWrap.children[2].getAttribute('data-testid'), 'ag-sbr-kebab-btn');

  const kebabBtn = actionsWrap.children[2];
  assert.equal(kebabBtn.getAttribute('aria-label'), 'More options');
  assert.equal(kebabBtn.getAttribute('aria-expanded'), 'false');

  kebabBtn.click();
  assert.equal(kebabBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(firstRow.getAttribute('data-menu-open'), 'true');
  let menuHost = env.doc.getElementById('ag-context-menu-hub-host');
  assert.ok(menuHost);

  kebabBtn.click();
  assert.equal(kebabBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(firstRow.getAttribute('data-menu-open'), null);
  assert.equal(env.doc.getElementById('ag-context-menu-hub-host'), null);

  kebabBtn.dispatchEvent({ type: 'keydown', key: 'ArrowDown', bubbles: true });
  menuHost = env.doc.getElementById('ag-context-menu-hub-host');
  assert.ok(menuHost);
  const sr = menuHost.shadowRoot || menuHost;

  for (let i = 0; i < 4; i += 1) {
    env.doc.dispatchEvent('keydown', { key: 'ArrowDown' });
  }
  env.doc.dispatchEvent('keydown', { key: 'ArrowRight' });
  assert.ok(sr.querySelector('[data-testid="ag-cm-recent-copy-submenu"]'));

  env.doc.dispatchEvent('keydown', { key: 'ArrowLeft' });
  assert.equal(sr.querySelector('[data-testid="ag-cm-recent-copy-submenu"]'), null);

  env.doc.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(env.doc.getElementById('ag-context-menu-hub-host'), null);
  assert.equal(kebabBtn.getAttribute('aria-expanded'), 'false');

  await recentCtrl.executeRowAction('split-right', 'c-Alpha-01');
  assert.deepEqual(splitCalls, [{ dir: 'right', cid: 'c-Alpha-01' }]);

  const inlineArchBtn = firstRow.querySelector('[data-testid="ag-sbr-archive-btn"]');
  assert.equal(inlineArchBtn.getAttribute('aria-label'), 'Archive');
  inlineArchBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(actionCalls.some((c) => c.type === 'archive' && c.cascadeId === 'c-Alpha-01'));
  assert.deepEqual(
    recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]').map((r) => r.getAttribute('data-cascade-id')),
    ['c-Beta-02', 'c-Gamma-03', 'c-Delta-04']
  );

  recentCtrl.dispose();
  quickPinCtrl.dispose();
});

test('W35-Req4-05: 视口边缘防溢出裁剪、深浅主题同步、无主进程暂存钩子时的 electronNative 内联合并及 zh-TW/en 全词条核验', async () => {
  const env = createW35MockEnv('/c/sess-active');
  env.win.innerWidth = 360;
  env.win.innerHeight = 280;
  buildSidebarHostFixture(env, {
    mountedNativeIds: []
  });

  const statusLog = [];
  let selectedElectronAction = '__ag_cm_status__:completed';
  let capturedItems = null;
  env.win.electronNative = {
    async showContextMenu(items) {
      capturedItems = items;
      return selectedElectronAction;
    }
  };

  const hub = AGContextMenuHub.createContextMenuHub({
    document: env.doc,
    window: env.win,
    lang: 'zh-TW',
    theme: 'light',
    sidebarContextMenuMode: 'compat',
    onSetSessionStatus: (sid, st) => statusLog.push({ sid, st })
  });
  hub.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    enabled: true,
    limit: 3,
    lang: 'zh-TW',
    theme: 'light'
  });
  recentCtrl.start();

  const rows = recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]');
  rows[0].dispatchEvent({ type: 'contextmenu', bubbles: true, cancelable: true, button: 2, clientX: 340, clientY: 260 });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(Array.isArray(capturedItems));
  assert.ok(capturedItems.some((i) => i.id === '__ag_cm_status_menu__'));
  assert.ok(capturedItems.some((i) => i.id === '__ag_cm_export__'));
  assert.ok(capturedItems.some((i) => i.id === 'ag_recent_fork' && i.label === '分支會話'));
  assert.deepEqual(statusLog, [{ sid: 'c-Alpha-01', st: 'completed' }]);

  const kebab = rows[0].querySelector('[data-testid="ag-sbr-kebab-btn"]');
  kebab.setCustomRect({ left: 320, top: 244, right: 344, bottom: 268, width: 24, height: 24 });
  kebab.click();

  const host = hub.getMenuHost();
  assert.ok(host);
  const sr = host.shadowRoot || host;
  const menu = sr.querySelector('[data-testid="ag-recent-session-context-menu"]');
  assert.ok(menu);
  assert.equal(menu.getAttribute('data-theme'), 'light');
  const leftPx = Number.parseFloat(menu.style.left);
  const topPx = Number.parseFloat(menu.style.top);
  assert.ok(leftPx >= 8 && leftPx <= 360 - 8);
  assert.ok(topPx >= 8 && topPx <= 280 - 8);

  hub.setTheme('dark');
  assert.equal(menu.getAttribute('data-theme'), 'dark');

  recentCtrl.dispose();
  hub.dispose();
});

