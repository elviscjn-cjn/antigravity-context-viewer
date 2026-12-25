'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const core = require('../lib/meter-core');
const {
  upsertSqliteLedgerCallsSync,
  getPricingLedgerSqlitePath,
  getPricingLedgerColdArchivePath
} = require('../lib/meter-storage');
const ledgerExport = require('../lib/meter-ledger-export');
const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');
const requestsTable = require('../src/renderer/requests-table.js');

function makeTempDir(prefix = 'ag-r32-pro1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function seedSqliteLedger(ledgerJsonPath, callsArray) {
  const upserts = callsArray.map((call) => ({ key: call.callId, value: call }));
  const res = upsertSqliteLedgerCallsSync(ledgerJsonPath, {
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    upserts
  });
  assert.equal(res.ok, true);
  assert.equal(res.upserted, callsArray.length);
}

function createMockDom() {
  class MockClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cls) { cls.forEach((c) => c && this.set.add(c)); this.sync(); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); this.sync(); }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) { return this.set.has(c); }
    sync() { this.el._className = Array.from(this.set).join(' '); }
    setFromString(s) {
      this.set = new Set(String(s || '').split(/\s+/).filter(Boolean));
      this.el._className = Array.from(this.set).join(' ');
    }
  }

  function matchSimple(el, sel) {
    let rem = sel;
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const [, attr, expected] = m;
      const actual = el.getAttribute(attr);
      if (actual == null) return false;
      if (expected !== undefined && actual !== expected) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (cur && !matchSimple(cur, parts[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  class MockNode {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || '').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 1200;
      this.shadowRoot = null;
      this.host = null;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this.classList.setFromString(v); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) { this.attrs.delete(k); }
    attachShadow() {
      const sh = new MockNode('#shadow-root', this.ownerDocument, 11);
      sh.host = this;
      this.shadowRoot = sh;
      return sh;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    getBoundingClientRect() {
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0 };
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11 && !child.host) {
        for (const ch of child.children.slice()) this.appendChild(ch);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() { this.ownerDocument.activeElement = this; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        composedPath() {
          const p = [];
          let cur = this.target;
          while (cur) { p.push(cur); cur = cur.parentNode || cur.host || null; }
          return p;
        }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) fn(event);
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    matches(selector) {
      return String(selector).split(',').map((s) => s.trim()).some((sel) => matchSingle(this, sel));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const docListeners = new Map();
  const doc = {
    nodeType: 9,
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockNode(tag, doc, 1); },
    createDocumentFragment() { return new MockNode('#fragment', doc, 11); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.head = new MockNode('head', doc, 1);
  doc.body = new MockNode('body', doc, 1);
  return { doc, win: { navigator: { clipboard: { writeText: async () => {} } } } };
}

test('R32-01: meter-ledger-export preserves ide source allowlist, filtering, and three-way source isolation across hot and cold SQLite', async () => {
  assert.deepEqual([...ledgerExport.VALID_SOURCE_FILTERS], ['all', 'desktop', 'cli', 'ide']);
  assert.equal(ledgerExport.normalizeSourceFilter('ide'), 'ide');
  assert.equal(ledgerExport.normalizeSourceFilter('  IDE  '), 'ide');
  assert.equal(ledgerExport.normalizeSourceFilter('desktop'), 'desktop');
  assert.equal(ledgerExport.normalizeSourceFilter('cli'), 'cli');
  assert.equal(ledgerExport.normalizeSourceFilter('unknown'), 'all');

  assert.equal(ledgerExport.resolveRecordSource({ source: 'ide' }), 'ide');
  assert.equal(ledgerExport.resolveRecordSource({ source: 'IDE' }), 'ide');
  assert.equal(ledgerExport.resolveRecordSource({ source: 'cli' }), 'cli');
  assert.equal(ledgerExport.resolveRecordSource({ source: 'desktop' }), 'desktop');
  assert.equal(ledgerExport.resolveRecordSource({}), 'desktop');

  const picked = ledgerExport.pickLedgerExportRequest({ format: 'json', source: 'IDE' }, { allowUsageHistory: false });
  assert.equal(picked.source, 'ide');

  const tmpDir = makeTempDir();
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const coldSeedPath = path.join(tmpDir, 'cold_seed.json');
    const baseTs = Date.UTC(2026, 11, 20, 8, 0, 0);

    seedSqliteLedger(ledgerJsonPath, [
      {
        callId: 'desk-1',
        cascadeId: 'sess-d1',
        sessionTitle: 'Desktop Session',
        source: 'desktop',
        model: 'claude-opus-5-5',
        outcomeStatus: 'final',
        inputTokens: 1000,
        cacheReadTokens: 2000,
        outputTokens: 300,
        timestamp: baseTs + 3000
      },
      {
        callId: 'cli-1',
        cascadeId: 'sess-c1',
        sessionTitle: 'CLI Session',
        source: 'cli',
        model: 'claude-opus-5-5',
        outcomeStatus: 'final',
        inputTokens: 800,
        cacheReadTokens: 1200,
        outputTokens: 200,
        timestamp: baseTs + 2000
      },
      {
        callId: 'ide-hot-1',
        cascadeId: 'sess-i1',
        sessionTitle: 'IDE Bridge Hot Session',
        source: 'ide',
        model: 'claude-opus-5-5',
        outcomeStatus: 'final',
        inputTokens: 1500,
        cacheReadTokens: 3500,
        outputTokens: 400,
        timestamp: baseTs + 4000
      }
    ]);

    seedSqliteLedger(coldSeedPath, [
      {
        callId: 'ide-cold-1',
        cascadeId: 'sess-i2',
        sessionTitle: 'IDE Bridge Cold Session',
        source: 'IDE',
        model: 'claude-opus-5-5',
        outcomeStatus: 'final',
        inputTokens: 600,
        cacheReadTokens: 1400,
        outputTokens: 150,
        timestamp: baseTs + 1000
      }
    ]);
    fs.copyFileSync(getPricingLedgerSqlitePath(coldSeedPath), getPricingLedgerColdArchivePath(ledgerJsonPath));

    const allRes = ledgerExport.queryFilteredLedgerRecords({ source: 'all' }, { ledgerJsonPath });
    assert.equal(allRes.records.length, 4);
    assert.deepEqual(
      allRes.records.map((r) => [r.callId, r.source]),
      [
        ['ide-hot-1', 'ide'],
        ['desk-1', 'desktop'],
        ['cli-1', 'cli'],
        ['ide-cold-1', 'ide']
      ]
    );

    const ideRes = ledgerExport.queryFilteredLedgerRecords({ source: 'ide' }, { ledgerJsonPath });
    assert.equal(ideRes.filters.source, 'ide');
    assert.equal(ideRes.records.length, 2);
    assert.ok(ideRes.records.every((r) => r.source === 'ide'));
    assert.deepEqual(ideRes.records.map((r) => r.callId), ['ide-hot-1', 'ide-cold-1']);

    const deskRes = ledgerExport.queryFilteredLedgerRecords({ source: 'desktop' }, { ledgerJsonPath });
    assert.equal(deskRes.filters.source, 'desktop');
    assert.equal(deskRes.records.length, 1);
    assert.equal(deskRes.records[0].callId, 'desk-1');
    assert.equal(deskRes.records[0].source, 'desktop');

    const cliRes = ledgerExport.queryFilteredLedgerRecords({ source: 'cli' }, { ledgerJsonPath });
    assert.equal(cliRes.records.length, 1);
    assert.equal(cliRes.records[0].callId, 'cli-1');

    const exportedIde = await ledgerExport.exportLedgerContentAsync({ format: 'json', source: 'ide' }, { ledgerJsonPath });
    assert.equal(exportedIde.ok, true);
    assert.equal(exportedIde.count, 2);
    const parsedJson = JSON.parse(exportedIde.content);
    assert.equal(parsedJson.filters.source, 'ide');
    assert.ok(parsedJson.records.every((r) => r.source === 'ide'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R32-01: requests-table filters ide independently, renders IDE badge/detail source label, and forwards source=ide on export', async () => {
  assert.equal(requestsTable.normalizeSourceFilter('IDE'), 'ide');
  assert.equal(requestsTable.resolveRecordSource({ source: 'ide' }), 'ide');
  assert.equal(requestsTable.resolveRecordSource({ source: 'cli' }), 'cli');
  assert.equal(requestsTable.resolveRecordSource({ source: 'desktop' }), 'desktop');

  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);
  const now = Date.now();
  const exportPayloads = [];

  const records = [
    {
      callId: 'req-ide-1',
      cascadeId: 'sess-ide',
      sessionTitle: 'IDE Chat',
      timestamp: now - 1000,
      source: 'ide',
      modelKey: 'claude-opus-5-5',
      inputTokens: 2000,
      cacheReadTokens: 8000,
      outputTokens: 500,
      durationSec: 2.0,
      status: 'final',
      outcomeStatus: 'success'
    },
    {
      callId: 'req-desk-1',
      cascadeId: 'sess-desk',
      sessionTitle: 'Desktop Chat',
      timestamp: now - 2000,
      source: 'desktop',
      modelKey: 'claude-opus-5-5',
      inputTokens: 3000,
      cacheReadTokens: 7000,
      outputTokens: 400,
      durationSec: 2.0,
      status: 'final',
      outcomeStatus: 'success'
    },
    {
      callId: 'req-cli-1',
      cascadeId: 'sess-cli',
      sessionTitle: 'CLI Chat',
      timestamp: now - 3000,
      source: 'cli',
      modelKey: 'claude-opus-5-5',
      inputTokens: 1000,
      cacheReadTokens: 4000,
      outputTokens: 300,
      durationSec: 2.0,
      status: 'final',
      outcomeStatus: 'success'
    }
  ];

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    lang: 'en',
    getRecords: () => records,
    calculateCost: (r) => core.calculateRequestApiCost(r),
    onExport: async (payload) => {
      exportPayloads.push(payload);
      return { ok: true, count: 1 };
    }
  });

  const allRows = t.shadow.querySelectorAll('tr.rt-row');
  assert.equal(allRows.length, 3);
  assert.equal(allRows[0].querySelector('.rt-tag-ide')?.textContent, 'IDE');
  assert.equal(allRows[1].querySelector('.rt-tag-ide'), null);
  assert.equal(allRows[1].querySelector('.rt-tag-cli'), null);
  assert.equal(allRows[2].querySelector('.rt-tag-cli')?.textContent, 'CLI');

  allRows[0].click();
  const detailTextEn = t.shadow.querySelector('tr.rt-detail-row').textContent;
  assert.match(detailTextEn, /SourceIDE/);

  t.setScope({ source: 'desktop', accountScope: 'all' });
  assert.deepEqual(
    t.shadow.querySelectorAll('tr.rt-row').map((r) => r.getAttribute('data-rt-row-key')),
    ['req-desk-1']
  );

  t.setScope({ source: 'ide', accountScope: 'all' });
  assert.equal(t.getState().sourceFilter, 'ide');
  assert.deepEqual(
    t.shadow.querySelectorAll('tr.rt-row').map((r) => r.getAttribute('data-rt-row-key')),
    ['req-ide-1']
  );
  assert.match(t.shadow.querySelector('[data-rt-summary="true"]').textContent, /1 requests/);
  assert.match(t.shadow.querySelector('[data-rt-summary="true"]').textContent, /10\.5K/);

  await t.triggerExport('csv');
  assert.equal(exportPayloads.length, 1);
  assert.equal(exportPayloads[0].source, 'ide');

  t.setLang('zh-CN');
  t.shadow.querySelector('tr.rt-row').click();
  const detailTextZh = t.shadow.querySelector('tr.rt-detail-row')?.textContent || '';
  if (detailTextZh) {
    assert.match(detailTextZh, /IDE/);
  }

  t.destroy();
});

test('R32-02: meter-ledger-export strips included cache read/write, prevents double billing, computes 100% cache hit, and sorts accurately', () => {
  const capturedCalcInputs = [];
  const spyCalc = (req) => {
    capturedCalcInputs.push(req);
    return core.calculateRequestApiCost(req);
  };

  const pureCachedRec = {
    callId: 'pure-cache-100',
    source: 'ide',
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 100000,
    cacheReadTokens: 100000,
    cacheCreationInputTokens: 0,
    outputTokens: 2000,
    inputIncludesCache: true,
    cacheReadPct: 50,
    timestamp: Date.UTC(2026, 11, 20, 10, 0, 0)
  };
  const pureRow = ledgerExport.buildExportLedgerRow(pureCachedRec, pureCachedRec.callId, { calculateCost: spyCalc });
  const expectedPureCost = core.calculateRequestApiCost({
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 0,
    cacheReadTokens: 100000,
    cacheCreationInputTokens: 0,
    outputTokens: 2000
  });
  assert.equal(expectedPureCost.isPriced, true);

  assert.equal(pureRow.inputTokens, 0);
  assert.equal(pureRow.cacheReadTokens, 100000);
  assert.equal(pureRow.cacheWriteTokens, 0);
  assert.equal(pureRow.outputTokens, 2000);
  assert.equal(pureRow._totalTokens, 102000);
  assert.equal(pureRow.cacheHitRate, 100);
  assert.equal(pureRow.costUsd, 0.06);
  assert.equal(pureRow.costUsd, expectedPureCost.costUSD);
  assert.equal(pureRow.cacheSavedUsd, expectedPureCost.cacheSavingsUSD);
  assert.equal(capturedCalcInputs[0].inputTokens, 0);
  assert.equal(capturedCalcInputs[0].inputIncludesCache, false);
  assert.equal(capturedCalcInputs[0].cacheCreationTokensIncluded, false);

  const bothIncludedRec = {
    callId: 'both-included',
    source: 'desktop',
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 150000,
    cacheReadTokens: 100000,
    cacheCreationInputTokens: 30000,
    outputTokens: 1000,
    inputIncludesCache: true,
    cacheCreationTokensIncluded: true,
    timestamp: Date.UTC(2026, 11, 20, 10, 1, 0)
  };
  const bothRow = ledgerExport.buildExportLedgerRow(bothIncludedRec, bothIncludedRec.callId);
  const expectedBothCost = core.calculateRequestApiCost({
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 20000,
    cacheReadTokens: 100000,
    cacheCreationInputTokens: 30000,
    outputTokens: 1000
  });
  assert.equal(expectedBothCost.isPriced, true);
  assert.equal(bothRow.inputTokens, 20000);
  assert.equal(bothRow.cacheWriteTokens, 30000);
  assert.equal(bothRow.cacheReadTokens, 100000);
  assert.equal(bothRow._totalTokens, 151000);
  assert.equal(bothRow.cacheHitRate, 66.7);
  assert.equal(bothRow.costUsd, 0.27);
  assert.equal(bothRow.costUsd, expectedBothCost.costUSD);

  const writeOnlyIncludedRec = {
    callId: 'write-included-only',
    source: 'cli',
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 50000,
    cacheCreationInputTokens: 30000,
    cacheReadTokens: 100000,
    outputTokens: 1000,
    inputIncludesCache: false,
    cacheCreationTokensIncluded: true,
    timestamp: Date.UTC(2026, 11, 20, 10, 2, 0)
  };
  const writeOnlyRow = ledgerExport.buildExportLedgerRow(writeOnlyIncludedRec, writeOnlyIncludedRec.callId);
  assert.equal(writeOnlyRow.inputTokens, 20000);
  assert.equal(writeOnlyRow.cacheWriteTokens, 30000);
  assert.equal(writeOnlyRow.cacheReadTokens, 100000);
  assert.equal(writeOnlyRow._totalTokens, 151000);
  assert.equal(writeOnlyRow.cacheHitRate, 66.7);
  assert.equal(writeOnlyRow.costUsd, expectedBothCost.costUSD);

  const explicitUncachedRec = {
    callId: 'explicit-uncached',
    source: 'ide',
    model: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 100000,
    uncachedInputTokens: 0,
    cacheReadTokens: 100000,
    outputTokens: 500,
    timestamp: Date.UTC(2026, 11, 20, 10, 3, 0)
  };
  const explicitRow = ledgerExport.buildExportLedgerRow(explicitUncachedRec, explicitUncachedRec.callId);
  assert.equal(explicitRow.inputTokens, 0);
  assert.equal(explicitRow._totalTokens, 100500);
  assert.equal(explicitRow.cacheHitRate, 100);

  const geminiTierBoundaryRec = {
    callId: 'gemini-tier-safe',
    source: 'ide',
    model: 'gemini-2.5-pro',
    date: '2026-12-20',
    inputTokens: 150000,
    cacheReadTokens: 120000,
    outputTokens: 1000,
    inputIncludesCache: true,
    timestamp: Date.UTC(2026, 11, 20, 10, 3, 30)
  };
  const geminiRow = ledgerExport.buildExportLedgerRow(geminiTierBoundaryRec, geminiTierBoundaryRec.callId);
  const expectedGeminiCost = core.calculateRequestApiCost({
    model: 'gemini-2.5-pro',
    date: '2026-12-20',
    inputTokens: 30000,
    cacheReadTokens: 120000,
    outputTokens: 1000
  });
  assert.equal(geminiRow.inputTokens, 30000);
  assert.equal(geminiRow.cacheHitRate, 80);
  assert.equal(geminiRow.costUsd, expectedGeminiCost.costUSD);

  const clampedRec = {
    callId: 'clamp-non-neg',
    source: 'desktop',
    model: 'claude-opus-5-5',
    inputTokens: 1000,
    cacheReadTokens: 5000,
    cacheCreationInputTokens: 2000,
    outputTokens: 100,
    inputIncludesCache: true,
    cacheCreationTokensIncluded: true,
    timestamp: Date.UTC(2026, 11, 20, 10, 4, 0)
  };
  const clampedRow = ledgerExport.buildExportLedgerRow(clampedRec, clampedRec.callId);
  assert.equal(clampedRow.inputTokens, 0);
  assert.equal(clampedRow._totalTokens, 7100);

  const tmpDir = makeTempDir();
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const normalLargerRec = {
      callId: 'normal-140k',
      source: 'desktop',
      model: 'claude-opus-5-5',
      date: '2026-12-20',
      inputTokens: 40000,
      cacheReadTokens: 95000,
      outputTokens: 5000,
      timestamp: Date.UTC(2026, 11, 20, 10, 5, 0)
    };
    seedSqliteLedger(ledgerJsonPath, [pureCachedRec, normalLargerRec]);

    const byTokens = ledgerExport.queryFilteredLedgerRecords({ sortBy: 'tokens_desc' }, { ledgerJsonPath });
    assert.deepEqual(byTokens.records.map((r) => r.callId), ['normal-140k', 'pure-cache-100']);
    assert.equal(byTokens.summary.totalTokens, 140000 + 102000);

    const byCost = ledgerExport.queryFilteredLedgerRecords({ sortBy: 'cost_desc' }, { ledgerJsonPath });
    assert.deepEqual(byCost.records.map((r) => r.callId), ['normal-140k', 'pure-cache-100']);

    const byHitAsc = ledgerExport.queryFilteredLedgerRecords({ sortBy: 'cache_hit_asc' }, { ledgerJsonPath });
    assert.deepEqual(byHitAsc.records.map((r) => r.callId), ['normal-140k', 'pure-cache-100']);
    assert.equal(byHitAsc.records[1].cacheHitRate, 100);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R32-02: requests-table aligns cost, summary, detail view, cache hit %, tokens_desc, cost_desc, and cache_hit_asc with stripped cache accounting', () => {
  const calcCalls = [];
  const calcCost = (req) => {
    calcCalls.push(req);
    return core.calculateRequestApiCost(req);
  };

  const now = Date.now();
  const pureCached = {
    callId: 'rt-pure-100',
    cascadeId: 'sess-rt-1',
    sessionTitle: 'Pure Cache Hit',
    source: 'ide',
    model: 'claude-opus-5-5',
    modelKey: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 100000,
    cacheReadTokens: 100000,
    cacheCreationInputTokens: 0,
    outputTokens: 2000,
    inputIncludesCache: true,
    cacheReadPct: 50,
    durationSec: 4.0,
    ttftSec: 0.5,
    timestamp: now - 1000,
    status: 'final',
    outcomeStatus: 'success'
  };

  const writeIncluded = {
    callId: 'rt-write-inc',
    cascadeId: 'sess-rt-2',
    sessionTitle: 'Write Included',
    source: 'desktop',
    model: 'claude-opus-5-5',
    modelKey: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 50000,
    cacheCreationInputTokens: 30000,
    cacheReadTokens: 100000,
    outputTokens: 1000,
    inputIncludesCache: false,
    cacheCreationTokensIncluded: true,
    durationSec: 5.0,
    ttftSec: 0.6,
    timestamp: now - 2000,
    status: 'final',
    outcomeStatus: 'success'
  };

  const normalRec = {
    callId: 'rt-normal-140k',
    cascadeId: 'sess-rt-3',
    sessionTitle: 'Normal 140K',
    source: 'cli',
    model: 'claude-opus-5-5',
    modelKey: 'claude-opus-5-5',
    date: '2026-12-20',
    inputTokens: 40000,
    cacheReadTokens: 95000,
    cacheCreationInputTokens: 0,
    outputTokens: 5000,
    durationSec: 6.0,
    ttftSec: 0.7,
    timestamp: now - 3000,
    status: 'final',
    outcomeStatus: 'success'
  };

  const pureDetail = requestsTable.computeRecordCostDetail(pureCached, { calculateCost: calcCost });
  const pureExportRow = ledgerExport.buildExportLedgerRow(pureCached, pureCached.callId);
  assert.equal(pureDetail.isPriced, true);
  assert.equal(pureDetail.inp, 0);
  assert.equal(pureDetail.cacheRead, 100000);
  assert.equal(pureDetail.costUSD, 0.06);
  assert.equal(pureDetail.costUSD, pureExportRow.costUsd);
  assert.ok(Math.abs((pureDetail.inputCost + pureDetail.cacheWriteCost + pureDetail.cacheCost + pureDetail.outputCost) - pureDetail.costUSD) < 1e-6);
  assert.equal(calcCalls[0].inputTokens, 0);
  assert.equal(calcCalls[0].inputIncludesCache, false);
  assert.equal(calcCalls[0].cacheCreationTokensIncluded, false);

  const pureHit = requestsTable.resolveCacheHitInfo(pureCached);
  assert.equal(pureHit.known, true);
  assert.equal(pureHit.pct, 100);
  assert.equal(pureHit.text, '100%');
  assert.equal(pureHit.tone, 'green');

  const writeDetail = requestsTable.computeRecordCostDetail(writeIncluded, { calculateCost: calcCost });
  const writeExportRow = ledgerExport.buildExportLedgerRow(writeIncluded, writeIncluded.callId);
  assert.equal(writeDetail.isPriced, true);
  assert.equal(writeDetail.inp, 20000);
  assert.equal(writeDetail.cacheWrite, 30000);
  assert.equal(writeDetail.cacheRead, 100000);
  assert.equal(writeDetail.costUSD, 0.27);
  assert.equal(writeDetail.costUSD, writeExportRow.costUsd);

  const explicitHit = requestsTable.resolveCacheHitInfo({
    inputTokens: 80000,
    uncachedInputTokens: 10000,
    cacheReadTokens: 70000,
    cacheCreationInputTokens: 0
  });
  assert.equal(explicitHit.pct, 87.5);
  assert.equal(explicitHit.text, '88%');

  const { doc, win } = createMockDom();
  const box = doc.createElement('div');
  doc.body.appendChild(box);
  const allRecs = [pureCached, writeIncluded, normalRec];

  const t = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    lang: 'en',
    getRecords: () => allRecs,
    calculateCost: calcCost
  });

  const firstRow = t.shadow.querySelector('tr.rt-row');
  assert.equal(firstRow.getAttribute('data-rt-row-key'), 'rt-pure-100');
  assert.equal(firstRow.querySelector('td[data-col="input"] .rt-cell-main').textContent, '100.0K');
  assert.match(firstRow.querySelector('td[data-col="input"] .rt-cell-sub').textContent, /100\.0K.*0/);
  assert.equal(firstRow.querySelector('td[data-col="cacheHit"] .rt-cache-pct').textContent, '100%');
  assert.equal(firstRow.querySelector('td[data-col="cacheHit"] .rt-cache-pct').classList.contains('is-green'), true);
  assert.equal(firstRow.querySelector('td[data-col="cost"]').textContent, '$0.060');

  firstRow.click();
  const detailText = t.shadow.querySelector('tr.rt-detail-row').textContent;
  assert.match(detailText, /New input0/);
  assert.match(detailText, /Cache read100,000/);

  t.setScope({ source: 'ide', accountScope: 'all' });
  const ideSummary = t.shadow.querySelector('[data-rt-summary="true"]').textContent;
  assert.match(ideSummary, /102\.0K/);
  assert.match(ideSummary, /Avg cache hit 100%/);
  assert.match(ideSummary, /\$0\.060/);

  t.setScope({ source: 'all', accountScope: 'all' });
  const getOrder = () => t.shadow.querySelectorAll('tr.rt-row').map((r) => r.getAttribute('data-rt-row-key'));

  t.setSortBy('tokens_desc');
  assert.deepEqual(getOrder(), ['rt-write-inc', 'rt-normal-140k', 'rt-pure-100']);

  t.setSortBy('cache_hit_asc');
  assert.deepEqual(getOrder(), ['rt-write-inc', 'rt-normal-140k', 'rt-pure-100']);

  t.setSortBy('cost_desc');
  assert.deepEqual(getOrder(), ['rt-normal-140k', 'rt-write-inc', 'rt-pure-100']);

  t.destroy();
});
