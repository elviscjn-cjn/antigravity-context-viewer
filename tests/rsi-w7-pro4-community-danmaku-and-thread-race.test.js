'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const AGCommunityLounge = require('../src/renderer/community-lounge.js');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockCommunityEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();

  function makeStyleObj() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) { props.set(String(k), String(v)); this[k] = String(v); },
      getPropertyValue(k) { return props.has(String(k)) ? props.get(String(k)) : (this[k] || ''); },
      removeProperty(k) { props.delete(String(k)); delete this[k]; }
    }, {
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') props.set(prop, String(value ?? ''));
        return true;
      }
    });
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const style = makeStyleObj();
    const tagUpper = String(tag || 'DIV').toUpperCase();
    let explicitTabIndex = null;

    const el = {
      nodeType: tagUpper === '#TEXT' ? 3 : (tagUpper === '#FRAGMENT' ? 11 : 1),
      tagName: tagUpper,
      ownerDocument: ownerDoc,
      parentElement: null,
      parentNode: null,
      children,
      style,
      dataset: {},
      hidden: false,
      disabled: false,
      isConnected: false,
      value: '',
      title: '',
      placeholder: '',
      type: '',
      scrollTop: 0,
      scrollHeight: 0,
      clientHeight: 600,
      clientWidth: 1200,
      _textContent: '',
      get tabIndex() {
        if (explicitTabIndex !== null) return explicitTabIndex;
        if (tagUpper === 'BUTTON' || tagUpper === 'INPUT' || tagUpper === 'TEXTAREA' || tagUpper === 'SELECT' || tagUpper === 'A') {
          return 0;
        }
        return -1;
      },
      set tabIndex(v) {
        const n = Number(v);
        explicitTabIndex = Number.isFinite(n) ? Math.trunc(n) : -1;
        attrs.set('tabindex', String(explicitTabIndex));
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const prev = attrs.get('id');
        if (prev && ownerDoc._byId.get(prev) === el) ownerDoc._byId.delete(prev);
        attrs.set('id', String(v || ''));
        if (v) ownerDoc._byId.set(String(v), el);
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => classSet.add(c)); },
        remove(...cs) { cs.forEach((c) => classSet.delete(c)); },
        contains(c) { return classSet.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c); return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return Boolean(force);
        }
      },
      get textContent() {
        if (!children.length) return el._textContent;
        return el._textContent + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._textContent = String(v ?? '');
        children.length = 0;
      },
      get firstChild() { return children[0] || null; },
      get childElementCount() { return children.length; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
        if (key.toLowerCase() === 'tabindex') {
          const n = Number(val);
          explicitTabIndex = Number.isFinite(n) ? Math.trunc(n) : -1;
        }
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key.toLowerCase() === 'tabindex') explicitTabIndex = null;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const sub of child.children.slice()) el.appendChild(sub);
          return child;
        }
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        const propagate = (node, connected) => {
          node.isConnected = connected;
          for (const ch of node.children || []) propagate(ch, connected);
        };
        propagate(child, el.isConnected);
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        const propagate = (node, connected) => {
          node.isConnected = connected;
          for (const ch of node.children || []) propagate(ch, connected);
        };
        propagate(child, el.isConnected);
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) ch.remove();
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentElement) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
        }
        el.parentElement = null;
        el.parentNode = null;
        el.isConnected = false;
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) { listeners.get(ev)?.delete(fn); },
      dispatchEvent(ev) {
        const eventObj = ev && typeof ev === 'object' ? ev : { type: String(ev) };
        if (!eventObj.target) eventObj.target = el;
        if (typeof eventObj.preventDefault !== 'function') eventObj.preventDefault = () => {};
        if (typeof eventObj.stopPropagation !== 'function') eventObj.stopPropagation = () => {};
        const list = listeners.get(eventObj.type);
        if (list) for (const fn of Array.from(list)) fn(eventObj);
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el, stopPropagation() {}, preventDefault() {} });
      },
      focus() { ownerDoc.activeElement = el; },
      blur() {},
      contains(node) {
        if (!node) return false;
        if (node === el) return true;
        return children.some((c) => c.contains?.(node));
      },
      matches(sel) {
        const s = String(sel || '').trim();
        if (!s) return false;
        let rest = s;
        const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
        if (tagMatch) {
          if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
          rest = rest.slice(tagMatch[1].length);
        }
        while (rest.length > 0) {
          if (rest.startsWith('#')) {
            const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
            if (!m || el.id !== m[1]) return false;
            rest = rest.slice(m[0].length);
            continue;
          }
          if (rest.startsWith('.')) {
            const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
            if (!m || !classSet.has(m[1])) return false;
            rest = rest.slice(m[0].length);
            continue;
          }
          if (rest.startsWith('[')) {
            const m = rest.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
            if (!m) return false;
            const ok = m[2] === undefined ? attrs.has(m[1]) : attrs.get(m[1]) === m[2];
            if (!ok) return false;
            rest = rest.slice(m[0].length);
            continue;
          }
          return false;
        }
        return true;
      },
      closest(sel) {
        const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        let cur = el;
        while (cur) {
          if (parts.some((p) => cur.matches?.(p))) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const results = [];
        const groups = String(sel || '').split(',').map((g) => g.trim()).filter(Boolean);
        const matchesChain = (node, chain) => {
          const tokens = chain.split(/\s+/).filter(Boolean);
          if (!tokens.length) return false;
          if (!node.matches(tokens[tokens.length - 1])) return false;
          let cur = node.parentElement;
          for (let i = tokens.length - 2; i >= 0; i -= 1) {
            let found = false;
            while (cur) {
              if (cur.matches?.(tokens[i])) {
                found = true;
                cur = cur.parentElement;
                break;
              }
              cur = cur.parentElement;
            }
            if (!found) return false;
          }
          return true;
        };
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.nodeType === 1 && groups.some((g) => matchesChain(ch, g))) results.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return results;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
      },
      getAnimations() { return []; }
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _byId: new Map(),
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    createTextNode(text) {
      const n = makeEl('#TEXT', doc);
      n._textContent = String(text ?? '');
      return n;
    },
    createDocumentFragment() { return makeEl('#FRAGMENT', doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storageMap = new Map();
  const storage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };

  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: opts.screenX ?? 0,
    screenY: opts.screenY ?? 0,
    navigator: { platform: 'Win32', clipboard: { writeText: async () => {} } },
    getComputedStyle: () => ({
      backgroundColor: 'rgb(24, 24, 24)',
      color: 'rgb(244, 244, 245)',
      getPropertyValue: () => ''
    }),
    requestAnimationFrame(cb) {
      const id = setTimeout(() => cb(Date.now()), 0);
      return id;
    },
    cancelAnimationFrame(id) { clearTimeout(id); },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.defaultView = win;

  return { doc, win, storage };
}

function makeSampleThreads(count = 20) {
  const baseMs = Date.UTC(2026, 11, 24, 12, 0, 0);
  const threads = [
    {
      number: 161,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      isPinned: true,
      title: 'Community General Hall #161',
      body: 'Pinned hub thread.',
      author: 'elviscjn-cjn',
      authorAssociation: 'OWNER',
      labels: [],
      commentsCount: 1,
      reactions: { '+1': 2, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 2,
      createdMs: baseMs - 86400_000,
      updatedMs: baseMs - 60_000,
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    },
    {
      number: 463,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      isPinned: false,
      title: 'Thread #463 Concurrency Case',
      body: 'Thread 463 opening post.',
      author: 'alice',
      authorAssociation: 'NONE',
      labels: [],
      commentsCount: 1,
      reactions: { '+1': 1, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 1,
      createdMs: baseMs - 7200_000,
      updatedMs: baseMs - 30_000,
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463'
    },
    {
      number: 471,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      isPinned: false,
      title: 'Thread #471 Secondary Case',
      body: 'Thread 471 opening post.',
      author: 'bob',
      authorAssociation: 'NONE',
      labels: [],
      commentsCount: 1,
      reactions: { '+1': 0, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 0,
      createdMs: baseMs - 3600_000,
      updatedMs: baseMs - 15_000,
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/471'
    }
  ];

  for (let i = 3; i < count; i += 1) {
    const num = 500 + i;
    threads.push({
      number: num,
      kind: i % 3 === 0 ? 'pr' : 'issue',
      state: 'open',
      rawState: 'open',
      isPinned: false,
      title: `Topic #${num} live ticker sample`,
      body: `Body #${num}`,
      author: `dev_${num}`,
      authorAssociation: 'NONE',
      labels: [],
      commentsCount: 0,
      reactions: { '+1': 0, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 0,
      createdMs: baseMs - i * 120_000,
      updatedMs: baseMs - i * 60_000,
      htmlUrl: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`
    });
  }
  return threads;
}

test('R7-06A：按帖隔离 threadLoadSeqByNum，后台刷 #161 与筛选搜索绝不作废前台 #463 加载卡死骨架屏，同帖后发先至正确淘汰旧请求', async () => {
  const env = createMockCommunityEnv();
  const threads = makeSampleThreads(5);
  const deferredByKey = new Map();
  const callCounts = new Map();

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    fetchLoungeFeed: async (payload) => {
      if (payload.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          authReady: true,
          authLogin: 'elviscjn-cjn',
          threads,
          recentComments: []
        };
      }
      if (payload.mode === 'thread') {
        const num = Number(payload.number);
        const seq = (callCounts.get(num) || 0) + 1;
        callCounts.set(num, seq);
        const key = `${num}#${seq}`;
        const d = createDeferred();
        deferredByKey.set(key, d);
        return await d.promise;
      }
      return { ok: true };
    }
  });

  await ctrl.syncHubIndex({ force: true });
  if (deferredByKey.has('161#1')) {
    deferredByKey.get('161#1').resolve({
      ok: true,
      mode: 'thread',
      number: 161,
      syncedAt: Date.now(),
      thread: threads[0],
      comments: [],
      totalComments: 0
    });
    await Promise.resolve();
  }

  ctrl.openFullPage();
  const pageEl = ctrl.getFullPageEl();

  ctrl.selectThread(463);
  assert.equal(ctrl.getState().activeThreadNumber, 463);
  assert.equal(ctrl.getState().activeThreadStatus, 'loading');
  assert.ok(pageEl.querySelector('.ag-cl-state-card[data-state="loading"]'));

  const bg161Promise = ctrl.loadThread(161, { force: true, silent: true });
  const searchInput = pageEl.querySelector('[data-action="search-threads"]');
  searchInput.value = '463';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });

  deferredByKey.get('161#2').resolve({
    ok: true,
    mode: 'thread',
    number: 161,
    syncedAt: Date.now(),
    thread: threads[0],
    comments: [{
      id: 'gh-161001',
      commentId: 161001,
      threadNumber: 161,
      floor: 1,
      author: 'elviscjn-cjn',
      createdMs: Date.now(),
      body: 'Background 161 reply'
    }],
    totalComments: 1
  });
  const bg161Res = await bg161Promise;
  assert.equal(bg161Res.ok, true);
  assert.equal(ctrl.getState().activeThreadNumber, 463);
  assert.equal(ctrl.getState().activeThreadStatus, 'loading');

  deferredByKey.get('463#1').resolve({
    ok: true,
    mode: 'thread',
    number: 463,
    syncedAt: Date.now(),
    thread: threads[1],
    comments: [{
      id: 'gh-463001',
      commentId: 463001,
      threadNumber: 463,
      floor: 1,
      author: 'alice',
      createdMs: Date.now(),
      body: 'Loaded 463 floor 1'
    }],
    totalComments: 1
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(ctrl.getState().activeThreadStatus, 'synced');
  assert.equal(pageEl.querySelector('.ag-cl-state-card[data-state="loading"]'), null);
  assert.ok(pageEl.textContent.includes('Loaded 463 floor 1'));

  const slow463 = ctrl.loadThread(463, { force: true });
  const fast463 = ctrl.loadThread(463, { force: true });

  deferredByKey.get('463#3').resolve({
    ok: true,
    mode: 'thread',
    number: 463,
    syncedAt: Date.now(),
    thread: threads[1],
    comments: [{
      id: 'gh-463002',
      commentId: 463002,
      threadNumber: 463,
      floor: 2,
      author: 'alice',
      createdMs: Date.now(),
      body: 'Newest 463 snapshot'
    }],
    totalComments: 1
  });
  const fastRes = await fast463;
  assert.equal(fastRes.ok, true);

  deferredByKey.get('463#2').resolve({
    ok: true,
    mode: 'thread',
    number: 463,
    syncedAt: Date.now() - 5000,
    thread: threads[1],
    comments: [{
      id: 'gh-463000',
      commentId: 463000,
      threadNumber: 463,
      floor: 1,
      author: 'alice',
      createdMs: Date.now() - 5000,
      body: 'Stale 463 snapshot'
    }],
    totalComments: 1
  });
  const slowRes = await slow463;
  assert.equal(slowRes.ok, false);
  assert.equal(slowRes.stale, true);
  assert.ok(pageEl.textContent.includes('Newest 463 snapshot'));
  assert.equal(pageEl.textContent.includes('Stale 463 snapshot'), false);

  ctrl.destroy();
});

test('R7-06B：threadMutationEpochByNum 保护在途旧 loadThread 返回时不抹除刚发送回帖与最新乐观反应', async () => {
  const env = createMockCommunityEnv();
  const threads = makeSampleThreads(4);
  const baseMs = Date.UTC(2026, 11, 24, 12, 0, 0);
  const initialComment = {
    id: 'gh-463101',
    commentId: 463101,
    threadNumber: 463,
    floor: 1,
    author: 'alice',
    createdMs: baseMs - 60_000,
    body: 'Initial floor 1 on #463',
    reactions: { '+1': 1, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
    reactionsCount: 1
  };
  let staleLoadDeferred = null;
  let threadFetchCount = 0;

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    fetchLoungeFeed: async (payload) => {
      if (payload.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          authReady: true,
          authLogin: 'elviscjn-cjn',
          threads,
          recentComments: []
        };
      }
      if (payload.mode === 'thread' && Number(payload.number) === 463) {
        threadFetchCount += 1;
        if (threadFetchCount === 1) {
          return {
            ok: true,
            mode: 'thread',
            number: 463,
            syncedAt: Date.now(),
            thread: threads[1],
            comments: [initialComment],
            totalComments: 1
          };
        }
        staleLoadDeferred = createDeferred();
        return await staleLoadDeferred.promise;
      }
      return { ok: true, mode: 'thread', number: payload.number, syncedAt: Date.now(), thread: threads[0], comments: [], totalComments: 0 };
    },
    postLoungeComment: async (payload) => {
      if (payload.action === 'react') {
        return { ok: true };
      }
      return {
        ok: true,
        number: payload.number,
        comment: {
          id: 'gh-463102',
          commentId: 463102,
          threadNumber: payload.number,
          floor: 2,
          author: 'elviscjn-cjn',
          authorAssociation: 'OWNER',
          createdMs: baseMs,
          body: payload.body,
          reactions: { '+1': 0, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
          reactionsCount: 0
        }
      };
    }
  });

  await ctrl.syncHubIndex({ force: true });
  ctrl.openFullPage();
  await ctrl.loadThread(463, { force: true });
  ctrl.selectThread(463, { force: true });
  assert.ok(staleLoadDeferred);

  const postRes = await ctrl.postMessage({ number: 463, body: 'Fresh reply sent during inflight load' });
  assert.equal(postRes.ok, true);

  const reactCommentRes = await ctrl.sendReaction({
    targetType: 'comment',
    number: 463,
    commentId: 463101,
    content: '+1'
  });
  assert.equal(reactCommentRes.ok, true);

  const reactIssueRes = await ctrl.sendReaction({
    targetType: 'issue',
    number: 463,
    content: 'heart'
  });
  assert.equal(reactIssueRes.ok, true);

  staleLoadDeferred.resolve({
    ok: true,
    mode: 'thread',
    number: 463,
    syncedAt: Date.now(),
    thread: {
      ...threads[1],
      commentsCount: 1,
      reactions: { '+1': 1, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 1
    },
    comments: [{
      ...initialComment,
      reactions: { '+1': 1, heart: 0, hooray: 0, rocket: 0, eyes: 0 },
      reactionsCount: 1
    }],
    totalComments: 1
  });

  await new Promise((r) => setTimeout(r, 20));

  const pageEl = ctrl.getFullPageEl();
  assert.ok(pageEl.textContent.includes('Fresh reply sent during inflight load'));
  assert.ok(pageEl.textContent.includes('Initial floor 1 on #463'));

  const cachedAfter = JSON.parse(env.storage.getItem('ag_community_hub_threads_cache_v4'));
  const entry463 = cachedAfter['463'];
  assert.ok(entry463);
  assert.equal(entry463.comments.length, 2);
  assert.equal(entry463.totalComments, 2);
  assert.ok(entry463.comments.some((c) => c.id === 'gh-463102'));
  const mergedC1 = entry463.comments.find((c) => c.id === 'gh-463101');
  assert.equal(mergedC1.reactions['+1'], 2);
  assert.equal(mergedC1.reactionsCount, 2);
  assert.equal(entry463.thread.reactions.heart, 1);
  assert.ok(entry463.thread.reactionsCount >= 2);

  ctrl.destroy();
});

test('R7-06C：replayPendingActionAfterAuth 完整透传 fromDanmaku 并于发送成功后清空 danmakuDraft 且不误清普通回帖草稿', async () => {
  const env = createMockCommunityEnv();
  const threads = makeSampleThreads(5);
  let isAuthed = false;
  const postedCalls = [];

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    lang: 'zh-CN',
    fetchLoungeFeed: async (payload) => {
      if (payload.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          authReady: isAuthed,
          authLogin: isAuthed ? 'elviscjn-cjn' : '',
          threads,
          recentComments: []
        };
      }
      return {
        ok: true,
        mode: 'thread',
        number: payload.number,
        syncedAt: Date.now(),
        thread: threads[0],
        comments: [],
        totalComments: 0
      };
    },
    postLoungeComment: async (payload) => {
      postedCalls.push(payload);
      if (!isAuthed) {
        return { ok: false, reason: 'auth_required', message: 'need auth' };
      }
      return {
        ok: true,
        number: payload.number,
        comment: {
          id: 'gh-999001',
          commentId: 999001,
          threadNumber: payload.number,
          floor: 1,
          author: 'elviscjn-cjn',
          createdMs: Date.now(),
          body: payload.body
        }
      };
    },
    startGithubAuth: async () => {
      isAuthed = true;
      return { ok: true, status: 'authorized', login: 'elviscjn-cjn' };
    }
  });

  await ctrl.syncHubIndex({ force: true });
  ctrl.openFullPage();
  const pageEl = ctrl.getFullPageEl();

  const replyTextarea = pageEl.querySelector('textarea[data-composer-thread]');
  replyTextarea.value = 'Keep this normal reply draft intact';
  replyTextarea.dispatchEvent({ type: 'input', target: replyTextarea });

  const danmakuInput = pageEl.querySelector('[data-action="danmaku-input"]');
  danmakuInput.value = 'Pending danmaku after auth';
  danmakuInput.dispatchEvent({ type: 'input', target: danmakuInput });
  assert.equal(ctrl.getState().danmakuDraft, 'Pending danmaku after auth');

  const danmakuForm = pageEl.querySelector('[data-ag-danmaku-bar="true"]');
  danmakuForm.dispatchEvent({ type: 'submit', target: danmakuForm });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(postedCalls.length, 1);
  assert.equal(ctrl.getState().danmakuDraft, 'Pending danmaku after auth');

  const authBtn = pageEl.querySelector('[data-action="start-github-auth"]');
  assert.ok(authBtn);
  authBtn.click();
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(postedCalls.length, 2);
  assert.equal(postedCalls[1].number, 161);
  assert.equal(postedCalls[1].body, 'Pending danmaku after auth');
  assert.equal(ctrl.getState().danmakuDraft, '');
  assert.equal(danmakuInput.value, '');

  const replyTextareaAfter = pageEl.querySelector('textarea[data-composer-thread]');
  assert.equal(replyTextareaAfter.value, 'Keep this normal reply draft intact');

  const toastEl = pageEl.querySelector('.ag-cl-toast');
  assert.ok(toastEl.textContent.includes('#161'));

  ctrl.destroy();
});

test('R7-07A & R7-07B：injectLiveDanmakuBubble 双点对称插入 + 单轨上限成对裁剪 + 同步悬浮卡 + 克隆气泡及按钮 tabIndex=-1', async () => {
  const env = createMockCommunityEnv();
  const threads = makeSampleThreads(34);
  const recentComments = Array.from({ length: 28 }, (_, idx) => ({
    id: `gh-800${idx}`,
    commentId: 8000 + idx,
    threadNumber: 161,
    floor: idx + 1,
    author: `user_${idx}`,
    createdMs: Date.UTC(2026, 11, 24, 12, 0, 0) - idx * 1000,
    body: `Ticker message ${idx}`
  }));

  let commentDeferred = null;

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    fetchLoungeFeed: async (payload) => {
      if (payload.mode === 'index') {
        return {
          ok: true,
          mode: 'index',
          syncedAt: Date.now(),
          authReady: true,
          authLogin: 'elviscjn-cjn',
          threads,
          recentComments
        };
      }
      return {
        ok: true,
        mode: 'thread',
        number: payload.number,
        syncedAt: Date.now(),
        thread: threads[0],
        comments: [],
        totalComments: 0
      };
    },
    postLoungeComment: async () => {
      commentDeferred = createDeferred();
      return await commentDeferred.promise;
    }
  });

  await ctrl.syncHubIndex({ force: true });
  ctrl.openFullPage();
  const pageEl = ctrl.getFullPageEl();

  const assertTrackSymmetricAndAccessible = (track, expectedPerHalf, expectedHeadText = null) => {
    const nodes = Array.from(track.children || []);
    assert.equal(nodes.length, expectedPerHalf * 2);
    const firstHalf = nodes.slice(0, expectedPerHalf);
    const secondHalf = nodes.slice(expectedPerHalf);

    for (let i = 0; i < expectedPerHalf; i += 1) {
      const orig = firstHalf[i];
      const clone = secondHalf[i];
      assert.equal(orig.getAttribute('aria-hidden'), null);
      assert.equal(orig.getAttribute('data-ag-ticker-clone'), null);
      assert.equal(clone.getAttribute('aria-hidden'), 'true');
      assert.equal(clone.getAttribute('data-ag-ticker-clone'), 'true');
      assert.equal(clone.tabIndex, -1);
      assert.equal(clone.getAttribute('tabindex'), '-1');

      const origButtons = orig.querySelectorAll('button');
      const cloneButtons = clone.querySelectorAll('button');
      assert.ok(origButtons.length >= 2);
      assert.equal(cloneButtons.length, origButtons.length);
      for (const ob of origButtons) {
        assert.notEqual(ob.tabIndex, -1);
      }
      for (const cb of cloneButtons) {
        assert.equal(cb.tabIndex, -1);
        assert.equal(cb.getAttribute('tabindex'), '-1');
      }

      assert.equal(
        clone.querySelector('.ag-cl-b-text')?.textContent,
        orig.querySelector('.ag-cl-b-text')?.textContent
      );
      assert.equal(
        clone.getAttribute('data-bubble-thread'),
        orig.getAttribute('data-bubble-thread')
      );
    }

    if (expectedHeadText !== null) {
      assert.equal(firstHalf[0].querySelector('.ag-cl-b-text')?.textContent, expectedHeadText);
      assert.equal(secondHalf[0].querySelector('.ag-cl-b-text')?.textContent, expectedHeadText);
    }
  };

  const pageTrack = pageEl.querySelector('.ag-cl-b-lane .ag-cl-marquee-track');
  assert.ok(pageTrack);
  assertTrackSymmetricAndAccessible(pageTrack, 14);

  const pendingFullDanmaku = ctrl.postMessage({ number: 161, body: 'Paired live shot #1', fromDanmaku: true }, pageEl);
  assertTrackSymmetricAndAccessible(pageTrack, 14, 'Paired live shot #1');

  commentDeferred.resolve({
    ok: true,
    number: 161,
    comment: {
      id: 'gh-990001',
      commentId: 990001,
      threadNumber: 161,
      floor: 29,
      author: 'elviscjn-cjn',
      createdMs: Date.now(),
      body: 'Paired live shot #1'
    }
  });
  await pendingFullDanmaku;

  ctrl.detachToFloatingCard({ collapsed: false });
  const floatingEl = ctrl.getFloatingCardEl();
  const floatingTrack = floatingEl.querySelector('.ag-cl-b-lane .ag-cl-marquee-track');
  assert.ok(floatingTrack);
  assertTrackSymmetricAndAccessible(floatingTrack, 14);

  const pendingFloatDanmaku = ctrl.postMessage({ number: 161, body: 'Paired floating shot #2', fromDanmaku: true }, floatingEl);
  assertTrackSymmetricAndAccessible(floatingTrack, 14, 'Paired floating shot #2');

  commentDeferred.resolve({
    ok: true,
    number: 161,
    comment: {
      id: 'gh-990002',
      commentId: 990002,
      threadNumber: 161,
      floor: 30,
      author: 'elviscjn-cjn',
      createdMs: Date.now(),
      body: 'Paired floating shot #2'
    }
  });
  await pendingFloatDanmaku;

  ctrl.destroy();
});

test('R7-07C：isCommunityDocHidden 将负坐标最小化阈值收紧至 <= -30000，兼容主屏左侧三联 4K 副屏', () => {
  const env = createMockCommunityEnv({ screenX: -11520, screenY: 0 });
  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    storage: env.storage,
    fetchLoungeFeed: async () => ({ ok: true, mode: 'index', syncedAt: Date.now(), threads: [], recentComments: [] })
  });

  ctrl.openFullPage();
  const pageEl = ctrl.getFullPageEl();
  assert.equal(pageEl.hasAttribute('data-cl-page-hidden'), false);

  env.win.screenX = -29999;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.hasAttribute('data-cl-page-hidden'), false);

  env.win.screenX = -30000;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.getAttribute('data-cl-page-hidden'), 'true');

  env.win.screenX = 0;
  env.win.screenY = -32000;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.getAttribute('data-cl-page-hidden'), 'true');

  env.win.screenX = -11520;
  env.win.screenY = 0;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.hasAttribute('data-cl-page-hidden'), false);

  ctrl.destroy();
});
