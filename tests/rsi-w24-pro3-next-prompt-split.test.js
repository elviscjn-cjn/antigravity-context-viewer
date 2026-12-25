'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const nextPrompt = require('../lib/meter-next-prompt');
const { createAccountsManager } = require('../lib/meter-accounts');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERER_NEXT_PROMPT_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js');

function createDomNode(tagName = 'DIV') {
  const attrs = new Map();
  const props = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    childNodes: [],
    children: [],
    hidden: false,
    disabled: false,
    isConnected: true,
    value: undefined,
    _ownText: '',
    style: {
      display: '',
      opacity: '',
      visibility: '',
      setProperty(k, v) { props.set(k, String(v)); },
      removeProperty(k) { props.delete(k); },
      getPropertyValue(k) { return props.get(k) || ''; }
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return attrs.get('class') || ''; },
    set className(v) { attrs.set('class', String(v || '')); },
    classList: {
      add(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
        for (const c of cs) {
          if (c && !cur.includes(c)) cur.push(c);
        }
        attrs.set('class', cur.join(' '));
      },
      remove(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && !cs.includes(x));
        attrs.set('class', cur.join(' '));
      },
      contains(c) {
        return (attrs.get('class') || '').split(/\s+/).includes(c);
      }
    },
    get textContent() {
      if (node.childNodes.length > 0) {
        return node.childNodes.map(ch => (ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || ''))).join('');
      }
      return node._ownText;
    },
    set textContent(v) {
      node._ownText = String(v ?? '');
      node.childNodes = [];
      node.children = [];
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = node;
      node.childNodes.push(child);
      if (child.nodeType !== 3) node.children.push(child);
      return child;
    },
    remove() {
      if (node.parentElement) {
        const p = node.parentElement;
        p.childNodes = p.childNodes.filter(x => x !== node);
        p.children = p.children.filter(x => x !== node);
      }
      node.parentElement = null;
      node.isConnected = false;
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    closest(selector) {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (matchesComplexSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children) {
          if (matchesComplexSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(selector) {
      return node.querySelectorAll(selector)[0] || null;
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
    dispatchEvent(ev) {
      const arr = listeners.get(ev?.type) || [];
      for (const fn of arr.slice()) fn(ev);
    },
    getBoundingClientRect() {
      return { left: 100, top: 100, width: 320, height: 42, right: 420, bottom: 142 };
    },
    focus() {}
  };
  return node;
}

function matchesSingleSimpleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel || !el || el.nodeType !== 1) return false;
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\*=|\^=|=)"([^"]*)")?\]/);
      if (!m) return false;
      const attrName = m[1];
      const op = m[2];
      const val = m[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== val) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(val)) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.startsWith(val)) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesDescendantSelector(el, rawSelector) {
  const parts = String(rawSelector || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSingleSimpleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let matched = false;
    while (cur && cur.nodeType === 1) {
      if (matchesSingleSimpleSelector(cur, parts[i])) {
        matched = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!matched) return false;
  }
  return true;
}

function matchesComplexSelectorList(el, selector) {
  const parts = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (matchesDescendantSelector(el, part)) return true;
  }
  return false;
}

function loadRendererNextPromptHarness({
  pathname = '/c/11111111-1111-1111-1111-111111111111+22222222-2222-2222-2222-222222222222',
  search = '?focused=22222222-2222-2222-2222-222222222222',
  predictNextPromptImpl = null,
  activeAccountEmail = 'alpha@example.com'
} = {}) {
  const src = fs.readFileSync(RENDERER_NEXT_PROMPT_PATH, 'utf8');
  const html = createDomNode('HTML');
  const head = createDomNode('HEAD');
  const body = createDomNode('BODY');
  html.appendChild(head);
  html.appendChild(body);
  const docListeners = new Map();
  let activeEl = body;
  const predictCalls = [];

  const doc = {
    head,
    body,
    documentElement: html,
    hidden: false,
    get activeElement() { return activeEl; },
    setActiveElement(el) { activeEl = el; },
    createElement(tag) { return createDomNode(tag); },
    getElementById(id) { return html.querySelector(`#${id}`); },
    querySelector(sel) { return html.querySelector(sel); },
    querySelectorAll(sel) { return html.querySelectorAll(sel); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of (docListeners.get(ev.type) || [])) fn(ev);
    }
  };

  const loc = { protocol: 'https:', hostname: '127.0.0.1', pathname, search };
  const state = {
    disposed: false,
    route: '11111111-1111-1111-1111-111111111111',
    livePendingRequest: false,
    compacting: false,
    lastDomCompactingActive: false,
    awaitingAutoRecovery: false,
    count: 1,
    latest: null,
    sessionCalls: [],
    sessionTimeline: null,
    timelineData: null
  };
  const accountsUiState = {
    overview: {
      activeAccountEmail,
      activeAccountScopeKey: activeAccountEmail ? `acct:${activeAccountEmail}` : ''
    }
  };
  const quotaState = {
    accountScopeKey: activeAccountEmail ? `acct:${activeAccountEmail}` : '',
    snapshot: null
  };
  const win = {
    location: loc,
    addEventListener: doc.addEventListener,
    removeEventListener: doc.removeEventListener,
    getComputedStyle: () => ({ position: 'static', display: 'block', visibility: 'visible', opacity: '1' }),
    contextMeterAPI: {
      predictNextPrompt: async (payload) => {
        predictCalls.push(payload);
        if (typeof predictNextPromptImpl === 'function') {
          return predictNextPromptImpl(payload, predictCalls.length);
        }
        return { ok: true, suggestion: `suggestion-${predictCalls.length}`, model: 'gemini-3-flash' };
      }
    }
  };

  const sandbox = {
    window: win,
    document: doc,
    location: loc,
    globalThis: {},
    state,
    accountsUiState,
    quotaState,
    lastComputedQuotaView: null,
    ANTIGRAVITY_TOKEN_DATA: { rawPayload: {}, planStatus: {} },
    currentPanelLanguage: 'zh-CN',
    activeDisposers: new Set(),
    sameRouteId: (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(),
    t: (k) => k,
    Date,
    setTimeout,
    clearTimeout,
    queueMicrotask
  };
  sandbox.globalThis = sandbox;

  const wrapper = `${src}
  this.__exports = {
    setEnabled(v) { nextPromptEnabled = Boolean(v); },
    getState() { return nextPromptState; },
    buildRendererNextPromptSignature,
    resolveRendererActiveAccountKey,
    hasPendingHostApprovalOrQueue,
    extractRecentTurnsFromActiveSession,
    maybeRequestNextPromptPrediction,
    dismissNextPromptSuggestion,
    disposeNextPrompt
  };`;
  vm.createContext(sandbox);
  vm.runInContext(wrapper, sandbox);

  return {
    exports: sandbox.__exports,
    doc,
    body,
    state,
    accountsUiState,
    quotaState,
    loc,
    predictCalls
  };
}

test('backend: local OAuth store LRU isolates predictions per active account without leaking email', async () => {
  nextPrompt.resetNextPromptCacheForTest();
  let activeEmail = 'alpha.user@example.com';
  const mockMgr = {
    getOverviewState: () => ({
      activeAccountEmail: activeEmail,
      activeAccountScopeKey: `scope:${activeEmail}`
    }),
    loadStore: () => ({
      activeAccountEmail: activeEmail,
      accounts: {
        'alpha.user@example.com': {
          projectId: 'proj-alpha',
          credential: { accessToken: 'ya29.alpha-token-123456' }
        },
        'beta.user@example.com': {
          projectId: 'proj-beta',
          credential: { accessToken: 'ya29.beta-token-654321' }
        }
      }
    })
  };

  const input = {
    cascadeId: 'sess-iso-1',
    turnId: 'turn-1',
    turns: [
      { role: 'user', sourceType: 'user', text: 'Run the test suite now', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: 'All tests passed cleanly.', status: 'completed' }
    ]
  };
  const ctx = nextPrompt.buildPredictionContext(input);

  const keyAlpha = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', { accountsManager: mockMgr });
  assert.ok(!keyAlpha.includes('alpha.user@example.com'));

  let genCalls = 0;
  const generateFn = async () => {
    genCalls += 1;
    return {
      ok: true,
      rawText: activeEmail.startsWith('alpha') ? 'Commit the changes for alpha' : 'Deploy the build for beta',
      model: 'gemini-3-flash',
      transport: 'mock'
    };
  };

  const rAlpha1 = await nextPrompt.predictNextPromptAsync(input, { accountsManager: mockMgr, generateFn });
  assert.equal(rAlpha1.suggestion, 'Commit the changes for alpha');
  assert.equal(genCalls, 1);

  const rAlpha2 = await nextPrompt.predictNextPromptAsync(input, { accountsManager: mockMgr, generateFn });
  assert.equal(rAlpha2.cacheHit, true);
  assert.equal(rAlpha2.suggestion, 'Commit the changes for alpha');
  assert.equal(genCalls, 1);

  activeEmail = 'beta.user@example.com';
  const keyBeta = nextPrompt.buildNextPromptCacheKey(ctx, 'enhanced', { accountsManager: mockMgr });
  assert.notEqual(keyAlpha, keyBeta);
  assert.ok(!keyBeta.includes('beta.user@example.com'));

  const rBeta = await nextPrompt.predictNextPromptAsync(input, { accountsManager: mockMgr, generateFn });
  assert.equal(Boolean(rBeta.cacheHit), false);
  assert.equal(rBeta.suggestion, 'Deploy the build for beta');
  assert.equal(genCalls, 2);

  nextPrompt.resetNextPromptCacheForTest();
});

test('backend: OAuth token pre-refresh and 401 refresh re-read latest store to preserve concurrent account add and switch', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-np-oauth-race-'));
  try {
    const mgr = createAccountsManager({ stateDir: tmpDir });
    const initialStore = mgr.loadStore();
    initialStore.activeAccountEmail = 'acct-a@example.com';
    initialStore.accounts['acct-a@example.com'] = {
      email: 'acct-a@example.com',
      projectId: 'proj-a',
      credential: {
        accessToken: 'ya29.expired-token-a',
        refreshToken: '1//refresh-token-a',
        expiresAt: Date.now() - 120000
      }
    };
    mgr.saveStore(initialStore);

    const prompts = { systemPrompt: 'sys', userPrompt: 'usr' };
    let refreshCount = 0;
    const preRefreshRes = await nextPrompt.callCloudCodeGenerateContent(prompts, {
      directGoogleInternalApiEnabled: true,
      accountsManager: {
        getOverviewState: () => mgr.getOverviewState(),
        loadStore: () => mgr.loadStore(),
        saveStore: (st) => mgr.saveStore(st)
      },
      refreshOAuthAccessToken: async () => {
        refreshCount += 1;
        const concurrentStore = mgr.loadStore();
        concurrentStore.accounts['acct-b@example.com'] = {
          email: 'acct-b@example.com',
          projectId: 'proj-b',
          credential: {
            accessToken: 'ya29.concurrent-token-b',
            refreshToken: '1//refresh-token-b',
            expiresAt: Date.now() + 3600000
          }
        };
        concurrentStore.activeAccountEmail = 'acct-b@example.com';
        mgr.saveStore(concurrentStore);
        return {
          accessToken: 'ya29.fresh-token-a-1',
          expiresAt: Date.now() + 3600000
        };
      },
      fetch: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          response: {
            candidates: [{ content: { parts: [{ text: 'Check logs now' }] } }]
          }
        })
      })
    });

    assert.equal(preRefreshRes.ok, true);
    assert.equal(preRefreshRes.authRefreshed, true);
    assert.equal(refreshCount, 1);

    const afterPreStore = mgr.loadStore();
    assert.equal(afterPreStore.activeAccountEmail, 'acct-b@example.com');
    assert.ok(afterPreStore.accounts['acct-b@example.com']);
    assert.equal(afterPreStore.accounts['acct-b@example.com'].credential.accessToken, 'ya29.concurrent-token-b');
    assert.equal(afterPreStore.accounts['acct-a@example.com'].credential.accessToken, 'ya29.fresh-token-a-1');

    let fetchAttempt = 0;
    const retry401Res = await nextPrompt.callCloudCodeGenerateContent(prompts, {
      directGoogleInternalApiEnabled: true,
      accountsManager: {
        getOverviewState: () => mgr.getOverviewState(),
        loadStore: () => mgr.loadStore(),
        saveStore: (st) => mgr.saveStore(st)
      },
      refreshOAuthAccessToken: async () => {
        const concurrentStore = mgr.loadStore();
        concurrentStore.accounts['acct-c@example.com'] = {
          email: 'acct-c@example.com',
          projectId: 'proj-c',
          credential: {
            accessToken: 'ya29.concurrent-token-c',
            refreshToken: '1//refresh-token-c',
            expiresAt: Date.now() + 3600000
          }
        };
        concurrentStore.activeAccountEmail = 'acct-c@example.com';
        mgr.saveStore(concurrentStore);
        return {
          accessToken: 'ya29.fresh-token-b-401',
          expiresAt: Date.now() + 3600000
        };
      },
      fetch: async () => {
        fetchAttempt += 1;
        if (fetchAttempt === 1) {
          return { ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'unauthorized' } }) };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            response: {
              candidates: [{ content: { parts: [{ text: 'Verify retry output' }] } }]
            }
          })
        };
      }
    });

    assert.equal(retry401Res.ok, true);
    assert.equal(retry401Res.authRefreshed, true);
    const after401Store = mgr.loadStore();
    assert.equal(after401Store.activeAccountEmail, 'acct-c@example.com');
    assert.ok(after401Store.accounts['acct-c@example.com']);
    assert.equal(after401Store.accounts['acct-b@example.com'].credential.accessToken, 'ya29.fresh-token-b-401');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('backend: extractTurnsFromRawSteps supports Antigravity 2.43.1 CORTEX_STEP_TYPE_* enums and structured items', () => {
  const rawSteps = [
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      userInput: {
        items: [
          { text: 'Check split pane isolation' },
          { item: { case: 'text', value: 'for right composer' } }
        ]
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      toolName: 'run_command',
      content: 'npm test passed'
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 'CORTEX_STEP_STATUS_DONE',
      plannerResponse: {
        items: [
          { thought: true, text: 'internal reasoning hidden' },
          { text: 'Scoped stop-button lookup to the active conversation-view.' }
        ]
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      source: 'CORTEX_STEP_SOURCE_BACKGROUND_NOTIFICATION',
      userInput: {
        items: [{ text: 'Background job finished' }]
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      plannerResponse: {
        response: 'Streaming partial output'
      }
    }
  ];

  const turns = nextPrompt.extractTurnsFromRawSteps(rawSteps, 8);
  assert.equal(turns.length, 4);
  assert.equal(turns[0].role, 'user');
  assert.equal(turns[0].sourceType, 'user');
  assert.equal(turns[0].text, 'Check split pane isolation for right composer');
  assert.equal(turns[1].role, 'assistant');
  assert.equal(turns[1].status, 'completed');
  assert.equal(turns[1].text, 'Scoped stop-button lookup to the active conversation-view.');
  assert.match(turns[1].toolSummary, /run_command: npm test passed/);
  assert.equal(turns[2].sourceType, 'background_notification');
  assert.equal(turns[3].status, 'streaming');
});

test('backend: external native gemini protocol resolves generateContent endpoint, sends native payload and parses response', async () => {
  nextPrompt.resetNextPromptCacheForTest();
  const customModelsConfig = {
    providers: [
      {
        id: 'gemini-native',
        name: 'Gemini Native',
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIzaSyTestKey1234567890',
        enabled: true,
        models: [
          { id: 'gemini-2.5-flash', upstreamId: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', enabled: true }
        ]
      }
    ]
  };

  const resolved = nextPrompt.resolveExternalModelProviderCandidate({
    customModelsConfig,
    predictExternalModel: 'auto'
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.candidate.protocol, 'gemini');
  assert.equal(
    resolved.candidate.url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );

  let capturedUrl = '';
  let capturedHeaders = null;
  let capturedBody = null;
  const res = await nextPrompt.predictNextPromptAsync(
    {
      cascadeId: 'sess-gem-1',
      turnId: 'turn-gem-1',
      turns: [
        { role: 'user', sourceType: 'user', text: 'Build the bundle', status: 'completed' },
        { role: 'assistant', sourceType: 'assistant', text: 'Bundle built successfully.', status: 'completed' }
      ]
    },
    {
      predictBackend: 'external_models',
      customModelsConfig,
      fetch: async (url, init) => {
        capturedUrl = url;
        capturedHeaders = init.headers;
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: 'thinking block should be ignored' },
                    { text: 'Run the regression tests next' }
                  ]
                }
              }
            ],
            usageMetadata: {
              promptTokenCount: 42,
              candidatesTokenCount: 8,
              totalTokenCount: 50
            }
          })
        };
      }
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.suggestion, 'Run the regression tests next');
  assert.equal(capturedUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(capturedHeaders['x-goog-api-key'], 'AIzaSyTestKey1234567890');
  assert.equal(capturedHeaders.Authorization, undefined);
  assert.ok(capturedBody.systemInstruction?.parts?.[0]?.text);
  assert.ok(capturedBody.contents?.[0]?.parts?.[0]?.text);
  assert.equal(res.usage.totalTokens, 50);

  const compatResolved = nextPrompt.resolveExternalModelProviderCandidate({
    customModelsConfig: {
      providers: [
        {
          id: 'gemini-openai-compat',
          protocol: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          apiKey: 'AIzaSyCompatKey123',
          enabled: true,
          models: [{ id: 'gemini-2.5-flash', enabled: true }]
        }
      ]
    }
  });
  assert.equal(compatResolved.ok, true);
  assert.equal(compatResolved.candidate.protocol, 'chat');
  assert.equal(
    compatResolved.candidate.url,
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  );
  nextPrompt.resetNextPromptCacheForTest();
});

test('renderer: account key is included in prediction signature and isolates LRU and attempted turns across account switches', async () => {
  const harness = loadRendererNextPromptHarness({
    pathname: '/c/11111111-1111-1111-1111-111111111111',
    search: '',
    activeAccountEmail: 'alpha@example.com',
    predictNextPromptImpl: async (_payload, callIdx) => ({
      ok: true,
      suggestion: callIdx === 1 ? 'Alpha follow up step' : 'Beta follow up step',
      model: 'gemini-3-flash'
    })
  });
  try {
    harness.exports.setEnabled(true);
    const conv = createDomNode('DIV');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-cascade-id', '11111111-1111-1111-1111-111111111111');
    const comp = createDomNode('DIV');
    comp.classList.add('surface-composer');
    const ed = createDomNode('DIV');
    ed.setAttribute('data-lexical-editor', 'true');
    ed.setAttribute('contenteditable', 'true');
    comp.appendChild(ed);
    conv.appendChild(comp);
    harness.body.appendChild(conv);
    harness.doc.setActiveElement(ed);

    const turns = [
      { role: 'user', sourceType: 'user', text: 'Check lint status', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: 'Zero lint issues found.', status: 'completed' }
    ];

    const sigAlpha = harness.exports.buildRendererNextPromptSignature({ turns, model: 'gemini-3-flash', lang: 'en' });
    const r1 = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: '11111111-1111-1111-1111-111111111111',
      composer: comp,
      turnKey: 'turn-same',
      turns
    });
    assert.equal(r1.suggestion, 'Alpha follow up step');
    assert.equal(harness.predictCalls.length, 1);

    const r1Again = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: '11111111-1111-1111-1111-111111111111',
      composer: comp,
      turnKey: 'turn-same-2',
      turns
    });
    assert.equal(r1Again.cacheHit, true);
    assert.equal(r1Again.suggestion, 'Alpha follow up step');
    assert.equal(harness.predictCalls.length, 1);

    harness.accountsUiState.overview.activeAccountEmail = 'beta@example.com';
    harness.accountsUiState.overview.activeAccountScopeKey = 'acct:beta@example.com';
    harness.quotaState.accountScopeKey = 'acct:beta@example.com';

    const sigBeta = harness.exports.buildRendererNextPromptSignature({ turns, model: 'gemini-3-flash', lang: 'en' });
    assert.notEqual(sigAlpha, sigBeta);
    assert.ok(!sigBeta.includes('beta@example.com'));

    const r2 = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: '11111111-1111-1111-1111-111111111111',
      composer: comp,
      turnKey: 'turn-same',
      turns
    });
    assert.equal(Boolean(r2.cacheHit), false);
    assert.equal(r2.suggestion, 'Beta follow up step');
    assert.equal(harness.predictCalls.length, 2);
  } finally {
    harness.exports.disposeNextPrompt();
  }
});

test('renderer: 2.43.1 split pane scopes stop-button and approval checks to each conversation-view container', async () => {
  const leftRoute = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const rightRoute = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const harness = loadRendererNextPromptHarness({
    pathname: `/c/${leftRoute}+${rightRoute}`,
    search: `?focused=${rightRoute}`,
    predictNextPromptImpl: async () => ({
      ok: true,
      suggestion: 'Run the right pane tests',
      model: 'gemini-3-flash'
    })
  });
  try {
    harness.exports.setEnabled(true);
    harness.state.route = leftRoute;
    harness.state.livePendingRequest = true;
    harness.state.latest = { cascadeId: leftRoute };

    const leftConv = createDomNode('DIV');
    leftConv.setAttribute('data-testid', 'conversation-view');
    leftConv.setAttribute('data-focused', 'false');
    const leftApproval = createDomNode('DIV');
    leftApproval.setAttribute('data-testid', 'tool-approval-card');
    const leftComp = createDomNode('DIV');
    leftComp.classList.add('surface-composer');
    const leftEd = createDomNode('DIV');
    leftEd.setAttribute('data-lexical-editor', 'true');
    leftEd.setAttribute('contenteditable', 'true');
    const leftStopBtn = createDomNode('BUTTON');
    leftStopBtn.setAttribute('data-testid', 'stop-button');
    leftComp.appendChild(leftEd);
    leftComp.appendChild(leftStopBtn);
    leftConv.appendChild(leftApproval);
    leftConv.appendChild(leftComp);

    const rightConv = createDomNode('DIV');
    rightConv.setAttribute('data-testid', 'conversation-view');
    rightConv.setAttribute('data-focused', 'true');
    const rightComp = createDomNode('DIV');
    rightComp.classList.add('surface-composer');
    const rightEd = createDomNode('DIV');
    rightEd.setAttribute('data-lexical-editor', 'true');
    rightEd.setAttribute('contenteditable', 'true');
    rightComp.appendChild(rightEd);
    rightConv.appendChild(rightComp);

    harness.body.appendChild(leftConv);
    harness.body.appendChild(rightConv);
    harness.doc.setActiveElement(rightEd);

    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(leftComp), true);
    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(rightComp), false);
    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(null), false);

    const leftSkip = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: leftRoute,
      composer: leftComp,
      turnKey: 'left-turn-1',
      turns: [
        { role: 'user', sourceType: 'user', text: 'Start left task', status: 'completed' },
        { role: 'assistant', sourceType: 'assistant', text: 'Working on left task', status: 'completed' }
      ]
    });
    assert.equal(leftSkip.skipped, true);
    assert.equal(leftSkip.reason, 'busy_approval_or_queue');

    const rightRes = await harness.exports.maybeRequestNextPromptPrediction({
      routeId: rightRoute,
      composer: rightComp,
      turnKey: 'right-turn-1',
      turns: [
        { role: 'user', sourceType: 'user', text: 'Fix right pane bug', status: 'completed' },
        { role: 'assistant', sourceType: 'assistant', text: 'Right pane fix applied.', status: 'completed' }
      ]
    });
    assert.equal(rightRes.ok, true);
    assert.equal(rightRes.suggestion, 'Run the right pane tests');
    assert.equal(harness.predictCalls.length, 1);

    rightConv.setAttribute('data-focused', 'false');
    leftConv.setAttribute('data-focused', 'true');
    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(null), true);

    leftConv.setAttribute('data-focused', 'false');
    rightConv.setAttribute('data-focused', 'true');
    const globalDialog = createDomNode('DIV');
    globalDialog.setAttribute('role', 'alertdialog');
    harness.body.appendChild(globalDialog);
    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(rightComp), true);
    globalDialog.remove();
    assert.equal(harness.exports.hasPendingHostApprovalOrQueue(rightComp), false);
  } finally {
    harness.exports.disposeNextPrompt();
  }
});

test('renderer: extractRecentTurnsFromActiveSession handles 2.43.1 CORTEX_STEP_TYPE_* rawSteps with items', () => {
  const routeId = '33333333-3333-3333-3333-333333333333';
  const harness = loadRendererNextPromptHarness({
    pathname: `/c/${routeId}`,
    search: ''
  });
  try {
    harness.state.route = routeId;
    harness.state.sessionTimeline = {
      cascadeId: routeId,
      rawSteps: [
        {
          type: 'CORTEX_STEP_TYPE_USER_INPUT',
          userInput: { items: [{ text: 'Check 2.43.1 step parsing' }] }
        },
        {
          type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          status: 'CORTEX_STEP_STATUS_DONE',
          plannerResponse: {
            items: [
              { thought: true, text: 'hidden' },
              { text: 'Parsed 2.43.1 structured items cleanly.' }
            ]
          }
        }
      ]
    };
    const conv = createDomNode('DIV');
    conv.setAttribute('data-testid', 'conversation-view');
    const comp = createDomNode('DIV');
    comp.classList.add('surface-composer');
    const ed = createDomNode('DIV');
    ed.setAttribute('data-lexical-editor', 'true');
    comp.appendChild(ed);
    conv.appendChild(comp);
    harness.body.appendChild(conv);

    const turns = harness.exports.extractRecentTurnsFromActiveSession({ editorEl: ed, composerEl: comp, routeId });
    assert.equal(turns.length, 2);
    assert.equal(turns[0].text, 'Check 2.43.1 step parsing');
    assert.equal(turns[1].text, 'Parsed 2.43.1 structured items cleanly.');
    assert.equal(turns[1].status, 'completed');
  } finally {
    harness.exports.disposeNextPrompt();
  }
});
