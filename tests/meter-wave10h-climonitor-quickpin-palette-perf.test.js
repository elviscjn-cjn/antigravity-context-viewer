'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const cliMonitor = require('../lib/meter-cli-monitor');
const quickPinMod = require('../src/renderer/sidebar-quick-pin');
const chartPalette = require('../src/renderer/chart-palette');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeCliSessionTranscript(cliDir, sessionId, lines, mtimeMs = null) {
  const logDir = path.join(cliDir, 'brain', sessionId, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const filePath = path.join(logDir, 'transcript.jsonl');
  const payload = lines.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n') + '\n';
  fs.writeFileSync(filePath, payload, 'utf8');
  if (Number.isFinite(mtimeMs) && mtimeMs > 0) {
    const dt = new Date(mtimeMs);
    fs.utimesSync(filePath, dt, dt);
  }
  return filePath;
}

function createQuickPinHarness({ visibilityState = 'visible' } = {}) {
  let rafSeq = 1;
  let timerSeq = 1;
  let nowMs = 1000;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const docListeners = new Map();
  const mutationObservers = [];
  let rowQueryCalls = 0;

  function createDatasetProxy(attrsMap) {
    const toAttr = (prop) => `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
    return new Proxy({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        return attrsMap.get(toAttr(prop));
      },
      set(_target, prop, value) {
        attrsMap.set(toAttr(prop), String(value));
        return true;
      },
      has(_target, prop) {
        return attrsMap.has(toAttr(prop));
      },
      deleteProperty(_target, prop) {
        attrsMap.delete(toAttr(prop));
        return true;
      }
    });
  }

  function createNode(tagName, ownerDoc) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: ownerDoc,
      parentElement: null,
      children,
      dataset: createDatasetProxy(attrs),
      tabIndex: -1,
      type: '',
      _text: '',
      _html: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classes.add(tok);
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        contains(c) { return classes.has(c); }
      },
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v ?? ''); },
      get innerHTML() { return el._html; },
      set innerHTML(v) { el._html = String(v ?? ''); },
      get firstElementChild() { return children[0] || null; },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === ownerDoc.documentElement || cur === ownerDoc.head || cur === ownerDoc.body) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'class') el.className = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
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
        return String(sel || '').split(',').some((rawPart) => {
          let s = rawPart.trim();
          if (!s) return false;
          let notClause = null;
          const notMatch = s.match(/:not\(([^)]+)\)$/);
          if (notMatch) {
            notClause = notMatch[1].trim();
            s = s.slice(0, notMatch.index).trim();
          }
          if (notClause && el.matches(notClause)) return false;
          if (s.startsWith('#')) return el.id === s.slice(1);
          if (s.startsWith('.')) return s.split('.').filter(Boolean).every((c) => classes.has(c));
          const tagAndAttrs = s.match(/^([a-zA-Z0-9_-]+)?((?:\[[^\]]+\])+)$/);
          if (tagAndAttrs) {
            if (tagAndAttrs[1] && el.tagName !== tagAndAttrs[1].toUpperCase()) return false;
            const parts = tagAndAttrs[2].match(/\[[^\]]+\]/g) || [];
            return parts.every((part) => {
              const inner = part.slice(1, -1);
              const eq = inner.indexOf('=');
              if (eq < 0) return attrs.has(inner.trim());
              const key = inner.slice(0, eq).trim();
              const val = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
              return attrs.get(key) === val;
            });
          }
          return el.tagName === s.toUpperCase();
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        if (attrs.get('data-testid') === 'conversation-row-sidebar') {
          rowQueryCalls += 1;
        }
        const out = [];
        const walk = (parent) => {
          for (const ch of parent.children || []) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        if (attrs.get('data-testid') === 'conversation-row-sidebar') {
          rowQueryCalls += 1;
        }
        const hits = [];
        const walk = (parent) => {
          for (const ch of parent.children || []) {
            if (ch.matches && ch.matches(sel)) {
              hits.push(ch);
              return;
            }
            walk(ch);
            if (hits.length > 0) return;
          }
        };
        walk(el);
        return hits[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const eventObj = ev || {};
        if (!eventObj.target) eventObj.target = el;
        for (const fn of Array.from(listeners.get(eventObj.type) || [])) fn(eventObj);
        return true;
      }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe() { }
    disconnect() { this.disconnected = true; }
    trigger(records) {
      if (!this.disconnected) this.cb(records);
    }
  }

  let totalRafCalls = 0;
  let totalTimerCalls = 0;

  const doc = {
    hidden: visibilityState === 'hidden',
    visibilityState,
    activeElement: null,
    createElement(tag) { return createNode(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
      return true;
    },
    querySelectorAll(sel) {
      return doc.head.querySelectorAll(sel).concat(doc.body.querySelectorAll(sel));
    },
    querySelector(sel) {
      return doc.querySelectorAll(sel)[0] || null;
    },
    getElementById(id) {
      return doc.querySelector(`#${id}`);
    }
  };
  doc.documentElement = createNode('html', doc);
  doc.head = createNode('head', doc);
  doc.body = createNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      totalRafCalls += 1;
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, delay = 0) {
      totalTimerCalls += 1;
      const id = timerSeq++;
      timerQueue.set(id, { cb, fireAt: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    }
  };

  function makeRow(id, pinned = false) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    row.setAttribute('data-pinned', pinned ? 'true' : 'false');
    const title = doc.createElement('span');
    title.className = 'truncate';
    title.textContent = `Session ${id}`;
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    const archiveBtn = doc.createElement('button');
    archiveBtn.setAttribute('data-testid', 'conversation-archive-button');
    actions.appendChild(archiveBtn);
    row.appendChild(title);
    row.appendChild(actions);
    return { row, actions, archiveBtn };
  }

  function setVisibility(state) {
    doc.visibilityState = state;
    doc.hidden = state === 'hidden';
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  function stepRaf() {
    nowMs += 16;
    const batch = Array.from(rafQueue.values());
    rafQueue.clear();
    for (const cb of batch) cb(nowMs);
    return batch.length;
  }

  return {
    doc,
    win,
    rafQueue,
    timerQueue,
    docListeners,
    mutationObservers,
    makeRow,
    setVisibility,
    stepRaf,
    getCounters: () => ({
      totalRafCalls,
      totalTimerCalls,
      rowQueryCalls
    }),
    resetRowQueryCalls: () => { rowQueryCalls = 0; }
  };
}

test('W10-H 1: meter-cli-monitor 扫描多 CLI 会话二次轮询命中 (mtimeMs, size) 缓存且零重复开盘、隔离外部篡改', (t) => {
  const tmpDir = makeTempDir('acm-w10h-cli-hit-');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  const wsDir = path.join(tmpDir, 'workspace-alpha');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(wsDir, { recursive: true });

  t.after(() => {
    cliMonitor.clearCliMonitorScanCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  cliMonitor.clearCliMonitorScanCacheForTest();
  const baseMs = Date.UTC(2026, 11, 21, 9, 0, 0);
  const transcriptPaths = [];
  for (let i = 0; i < 6; i += 1) {
    const sid = `sess-hit-000${i}`;
    const p = writeCliSessionTranscript(cliDir, sid, [
      { type: 'USER_INPUT', step_index: 0, content: `Command Working Directory: ${wsDir}` },
      {
        step_index: 1,
        responseId: `resp-${i}`,
        model: 'gemini-4-carbon',
        chatModel: { modelDisplayName: 'Gemini 4 Carbon' },
        input_tokens: 1000 + i * 100,
        cache_read_tokens: 500,
        output_tokens: 200,
        created_at: new Date(baseMs - i * 1000).toISOString()
      }
    ], baseMs - i * 1000);
    transcriptPaths.push(path.resolve(p));
  }

  const trackedSet = new Set(transcriptPaths.map((p) => (process.platform === 'win32' ? p.toLowerCase() : p)));
  let transcriptOpenCount = 0;
  const origOpenSync = fs.openSync;
  fs.openSync = function patchedOpenSync(targetPath, ...rest) {
    const norm = process.platform === 'win32'
      ? path.resolve(String(targetPath)).toLowerCase()
      : path.resolve(String(targetPath));
    if (trackedSet.has(norm)) {
      transcriptOpenCount += 1;
    }
    return origOpenSync.call(fs, targetPath, ...rest);
  };
  t.after(() => {
    fs.openSync = origOpenSync;
  });

  const firstScan = cliMonitor.scanCliSessions({ agDir, agCliDir: cliDir, stateDir, nowMs: baseMs + 5000 });
  assert.equal(firstScan.sessionCount, 6);
  const opensAfterFirst = transcriptOpenCount;
  assert.ok(opensAfterFirst >= 6, '首次冷扫描应开盘读取全部会话日志');

  const statsAfterFirst = cliMonitor.getCliMonitorScanCacheStats();
  assert.equal(statsAfterFirst.misses, 6);
  assert.equal(statsAfterFirst.hits, 0);
  assert.equal(statsAfterFirst.size, 6);
  assert.equal(statsAfterFirst.maxEntries, 512);

  // 原地篡改首次扫描输出，确认缓存快照不受外部修改污染
  firstScan.sessions[0].contextUsedTokens = 999999;
  firstScan.sessions[0].cwd = '/tampered/path';
  if (firstScan.sessions[0].latestCallMetrics) {
    firstScan.sessions[0].latestCallMetrics.outputTokens = 888888;
  }

  for (let round = 0; round < 5; round += 1) {
    const cliDirVariant = (process.platform === 'win32' && round % 2 === 1)
      ? cliDir.toUpperCase()
      : cliDir;
    const hitScan = cliMonitor.scanCliSessions({ agDir, agCliDir: cliDirVariant, stateDir, nowMs: baseMs + 6000 + round });
    assert.equal(hitScan.sessionCount, 6);
    const s0 = hitScan.sessions.find((s) => s.sessionId === 'sess-hit-0000');
    assert.ok(s0);
    assert.equal(s0.contextUsedTokens, 1700);
    assert.equal(s0.cwd, path.resolve(wsDir));
    assert.equal(s0.latestCallMetrics.outputTokens, 200);
  }

  assert.equal(transcriptOpenCount, opensAfterFirst, '文件未变更的后续 5 轮轮询必须 0 次开盘读取 transcript.jsonl');
  const statsAfterHits = cliMonitor.getCliMonitorScanCacheStats();
  assert.equal(statsAfterHits.misses, 6);
  assert.equal(statsAfterHits.hits, 30);
});

test('W10-H 2: meter-cli-monitor 会话文件追加写入增长与 bypassCache 强制刷新即时重解析', (t) => {
  const tmpDir = makeTempDir('acm-w10h-cli-grow-');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  t.after(() => {
    cliMonitor.clearCliMonitorScanCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  cliMonitor.clearCliMonitorScanCacheForTest();
  const t0 = Date.UTC(2026, 11, 21, 10, 0, 0);
  const tPath = writeCliSessionTranscript(cliDir, 'sess-grow-01', [
    { type: 'USER_INPUT', step_index: 0, content: 'initial prompt' },
    { step_index: 1, model: 'gemini-4-carbon', input_tokens: 2000, cache_read_tokens: 1000, output_tokens: 300 }
  ], t0);

  const scan1 = cliMonitor.scanCliSessions({ agDir, agCliDir: cliDir, stateDir, nowMs: t0 + 1000 });
  assert.equal(scan1.sessions[0].contextUsedTokens, 3300);
  assert.equal(scan1.sessions[0].turnCount, 1);

  // 二次未变更扫描命中缓存
  cliMonitor.scanCliSessions({ agDir, agCliDir: cliDir, stateDir, nowMs: t0 + 2000 });
  assert.equal(cliMonitor.getCliMonitorScanCacheStats().hits, 1);

  // 追加新一轮对话与用量（即便故意保持相同 mtimeMs，仅 size 增长也必须立即穿透缓存）
  fs.appendFileSync(
    tPath,
    JSON.stringify({ type: 'USER_INPUT', step_index: 2, content: 'follow-up prompt' }) + '\n' +
    JSON.stringify({ step_index: 3, model: 'gemini-4-neon', input_tokens: 4500, cache_read_tokens: 3000, output_tokens: 500 }) + '\n',
    'utf8'
  );
  fs.utimesSync(tPath, new Date(t0), new Date(t0));

  const scanAfterAppend = cliMonitor.scanCliSessions({ agDir, agCliDir: cliDir, stateDir, nowMs: t0 + 3000 });
  assert.equal(scanAfterAppend.sessions[0].contextUsedTokens, 8000);
  assert.equal(scanAfterAppend.sessions[0].model, 'gemini-4-neon');
  assert.equal(scanAfterAppend.sessions[0].turnCount, 2);
  assert.ok(cliMonitor.getCliMonitorScanCacheStats().invalidations >= 1);

  // bypassCache: true 显式跳过缓存重读
  const missesBeforeBypass = cliMonitor.getCliMonitorScanCacheStats().misses;
  const hitsBeforeBypass = cliMonitor.getCliMonitorScanCacheStats().hits;
  const bypassRes = cliMonitor.scanCliSessions({
    agDir,
    agCliDir: cliDir,
    stateDir,
    nowMs: t0 + 4000,
    bypassCache: true
  });
  assert.equal(bypassRes.sessions[0].contextUsedTokens, 8000);
  assert.equal(cliMonitor.getCliMonitorScanCacheStats().misses, missesBeforeBypass + 1);
  assert.equal(cliMonitor.getCliMonitorScanCacheStats().hits, hitsBeforeBypass);
});

test('W10-H 3: meter-cli-monitor 有界 LRU 容量 512 上界淘汰与 clearCliMonitorScanCacheForTest 重置', (t) => {
  const tmpDir = makeTempDir('acm-w10h-cli-lru-');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  t.after(() => {
    cliMonitor.clearCliMonitorScanCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  cliMonitor.clearCliMonitorScanCacheForTest();
  const baseMs = Date.UTC(2026, 11, 21, 11, 0, 0);
  const totalSessions = 524;
  for (let i = 0; i < totalSessions; i += 1) {
    const sid = `sess-lru-${String(i).padStart(4, '0')}`;
    writeCliSessionTranscript(cliDir, sid, [
      { step_index: 1, model: 'gemini-4-carbon', input_tokens: 500 + i, output_tokens: 50 }
    ], baseMs - (totalSessions - i) * 1000);
  }

  const scanRes = cliMonitor.scanCliSessions({ agDir, agCliDir: cliDir, stateDir, nowMs: baseMs + 1000 });
  assert.equal(scanRes.sessionCount, totalSessions);

  const stats = cliMonitor.getCliMonitorScanCacheStats();
  assert.equal(stats.maxEntries, 512);
  assert.equal(stats.size, 512, 'CLI 扫描摘要缓存条目数不得超出上限 512');
  assert.equal(stats.misses, totalSessions);
  assert.equal(stats.evictions, totalSessions - 512);

  // 重置缓存后所有指标归零
  cliMonitor.clearCliMonitorScanCacheForTest();
  const cleared = cliMonitor.getCliMonitorScanCacheStats();
  assert.deepEqual(cleared, {
    size: 0,
    maxEntries: 512,
    hits: 0,
    misses: 0,
    invalidations: 0,
    evictions: 0
  });
});

test('W10-H 4: sidebar-quick-pin 在 visibilityState === "hidden" 下连续 DOM 突变 0 rAF 唤醒，恢复 visible 单帧合并补刷', () => {
  const h = createQuickPinHarness({ visibilityState: 'visible' });
  const sidebar = h.doc.createElement('div');
  h.doc.body.appendChild(sidebar);

  const r1 = h.makeRow('conv-1', false);
  const r2 = h.makeRow('conv-2', false);
  sidebar.appendChild(r1.row);
  sidebar.appendChild(r2.row);

  const ctrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  ctrl.start();
  assert.ok(r1.actions.querySelector('[data-ag-quick-pin="true"]'));
  assert.ok(r2.actions.querySelector('[data-ag-quick-pin="true"]'));

  // 切入后台隐藏态
  h.setVisibility('hidden');
  h.resetRowQueryCalls();
  const countersAtHidden = h.getCounters();

  // 连续触发 25 次 childList 新增行突变与 data-pinned 属性翻转突变
  const hiddenAddedRows = [];
  for (let i = 3; i <= 22; i += 1) {
    const nr = h.makeRow(`conv-${i}`, i % 2 === 0);
    sidebar.appendChild(nr.row);
    hiddenAddedRows.push(nr);
    h.mutationObservers[0].trigger([{
      type: 'childList',
      target: sidebar,
      addedNodes: [nr.row],
      removedNodes: []
    }]);
  }
  r1.row.setAttribute('data-pinned', 'true');
  for (let k = 0; k < 5; k += 1) {
    h.mutationObservers[0].trigger([{
      type: 'attributes',
      attributeName: 'data-pinned',
      target: r1.row
    }]);
  }

  const countersDuringHidden = h.getCounters();
  assert.equal(countersDuringHidden.totalRafCalls, countersAtHidden.totalRafCalls, '隐藏态连续 DOM 突变必须保持 0 次 rAF 唤醒');
  assert.equal(countersDuringHidden.totalTimerCalls, countersAtHidden.totalTimerCalls, '隐藏态连续 DOM 突变不得启动回退定时器');
  assert.equal(countersDuringHidden.rowQueryCalls, 0, '隐藏态不得扫描行子树 DOM');
  assert.equal(h.rafQueue.size, 0);
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);
  assert.equal(ctrl.getPerfStats().rafScheduled, false);

  // 恢复可见：仅调度单个 requestAnimationFrame 合并补刷一次
  h.setVisibility('visible');
  assert.equal(h.rafQueue.size, 1, '恢复可见时应仅调度单帧 rAF');
  assert.equal(h.getCounters().totalRafCalls, countersAtHidden.totalRafCalls + 1);

  const flushBefore = ctrl.getPerfStats().batchFlushCount;
  h.stepRaf();
  assert.equal(ctrl.getPerfStats().batchFlushCount, flushBefore + 1, '单帧到达后精确合并补刷 1 次');
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, false);

  // 验证隐藏期间的属性翻转与全部新增行均已完整同步
  const r1Pin = r1.actions.querySelector('[data-ag-quick-pin="true"]');
  assert.equal(r1Pin.getAttribute('data-pinned-state'), 'true');
  assert.equal(r1Pin.getAttribute('aria-label'), '取消置顶');
  for (const nr of hiddenAddedRows) {
    assert.ok(nr.actions.querySelector('[data-ag-quick-pin="true"]'), '隐藏期间新增会话行恢复可见后应全部补齐图钉');
  }

  ctrl.dispose();
});

test('W10-H 5: sidebar-quick-pin 挂起 rAF 切后台取消、挂载脏检查自愈与 dispose 零监听器残留', () => {
  const h = createQuickPinHarness({ visibilityState: 'visible' });
  const sidebar = h.doc.createElement('div');
  h.doc.body.appendChild(sidebar);

  const r1 = h.makeRow('conv-dirty-1', false);
  sidebar.appendChild(r1.row);

  const ctrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  ctrl.start();

  // 1) 前台产生突变已挂起 rAF，但帧触发前窗口即切入后台 -> 立即取消挂起 rAF 并转为 pendingHiddenSync
  const r2 = h.makeRow('conv-dirty-2', false);
  sidebar.appendChild(r2.row);
  h.mutationObservers[0].trigger([{
    type: 'childList',
    target: sidebar,
    addedNodes: [r2.row],
    removedNodes: []
  }]);
  assert.equal(h.rafQueue.size, 1);

  h.setVisibility('hidden');
  assert.equal(h.rafQueue.size, 0, '切入后台时必须立即取消未执行的挂起 rAF');
  assert.equal(ctrl.getPerfStats().pendingHiddenSync, true);

  // 隐藏期间切换语言 + 宿主替换已有行的 .agy-row-actions 容器（挂载状态脏检查场景）
  ctrl.setLang('en');
  r1.actions.remove();
  const freshActions = h.doc.createElement('div');
  freshActions.className = 'agy-row-actions';
  const freshArchive = h.doc.createElement('button');
  freshArchive.setAttribute('data-testid', 'conversation-archive-button');
  freshActions.appendChild(freshArchive);
  r1.row.appendChild(freshActions);

  assert.equal(h.rafQueue.size, 0, '隐藏态 setLang 不得触发同步重排或 rAF');

  // 切回前台单帧补刷，验证新语种与被替换的动作容器均自愈挂载
  h.setVisibility('visible');
  assert.equal(h.rafQueue.size, 1);
  h.stepRaf();

  const repairedPin1 = freshActions.querySelector('[data-ag-quick-pin="true"]');
  const mountedPin2 = r2.actions.querySelector('[data-ag-quick-pin="true"]');
  assert.ok(repairedPin1, '动作区被宿主替换后脏检查应自动重新挂载图钉');
  assert.ok(mountedPin2, '切后台前挂起的新行恢复前台后应完成挂载');
  assert.equal(repairedPin1.getAttribute('aria-label'), 'Pin conversation');
  assert.equal(mountedPin2.getAttribute('aria-label'), 'Pin conversation');

  // 2) 再次挂起一帧后直接 dispose：确认 rAF 取消、visibilitychange 监听清零、Observer 断开
  const r3 = h.makeRow('conv-dirty-3', false);
  sidebar.appendChild(r3.row);
  h.mutationObservers[0].trigger([{
    type: 'childList',
    target: sidebar,
    addedNodes: [r3.row],
    removedNodes: []
  }]);
  assert.equal(h.rafQueue.size, 1);

  ctrl.dispose();
  assert.equal(h.rafQueue.size, 0, 'dispose 必须取消所有挂起 rAF');
  assert.equal(h.timerQueue.size, 0, 'dispose 必须清空所有挂起定时器');
  assert.equal(h.docListeners.get('visibilitychange')?.size || 0, 0, 'dispose 后 visibilitychange 监听器必须零残留');
  assert.equal(h.mutationObservers.every((mo) => mo.disconnected), true, 'dispose 后 MutationObserver 必须断开');

  // dispose 后再派发 visibilitychange 绝不唤醒任何回调
  const rafBeforePostDispose = h.getCounters().totalRafCalls;
  h.setVisibility('hidden');
  h.setVisibility('visible');
  assert.equal(h.getCounters().totalRafCalls, rafBeforePostDispose);
});

test('W10-H 6: sidebar-quick-pin 样式表门禁（GPU 合成层微动效、:active、:focus-visible、reduced-motion，禁 transition:all / 粗字重 / 刺眼紫）', () => {
  const h = createQuickPinHarness({ visibilityState: 'visible' });
  const ctrl = quickPinMod.createSidebarQuickPinController({
    document: h.doc,
    window: h.win,
    lang: 'zh-CN'
  });
  ctrl.start();

  const css = h.doc.getElementById(quickPinMod.QUICK_PIN_STYLE_ID)?.textContent || '';
  assert.ok(css.length > 200, '快捷置顶样式表应正常注入');
  assert.equal(css, quickPinMod.buildQuickPinStyleSheet());

  // 正向微动效与无障碍门禁
  assert.match(css, /translate3d\(0,\s*0,\s*0\)/, '应启用 GPU 合成层 translate3d 提升');
  assert.match(css, /transition:\s*[\s\S]*?transform\s+140ms[\s\S]*?opacity\s+140ms/, '应具备显式 transform 与 opacity 微过渡');
  assert.match(css, /button\[data-ag-quick-pin="true"\]:active\s*\{[\s\S]*?scale\(0\.88\)/, '应包含 :active 按压反馈');
  assert.match(css, /button\[data-ag-quick-pin="true"\]:focus-visible\s*\{[\s\S]*?outline:/, '应包含 :focus-visible 键盘聚焦高亮');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition:\s*none\s*!important/, '应包含 prefers-reduced-motion 无动画降级');

  // 负向红线门禁
  assert.equal(/transition\s*:\s*all\b/i.test(css), false, '严禁使用 transition: all');
  assert.equal(/font-weight\s*:\s*(?:[6-9]00|bold|bolder)\b/i.test(css), false, '严禁使用 font-weight >= 600');
  assert.equal(/#(?:7c3aed|8b5cf6|9333ea|a855f7|6d28d9|c026d3)\b|\b(?:purple|violet|magenta|fuchsia)\b/i.test(css), false, '严禁引入刺眼紫色值');

  ctrl.dispose();
});

test('W10-H 7: chart-palette 按「主题 + 调色板键 + 参数签名」记忆化命中一致性与深浅主题严格隔离', () => {
  chartPalette.clearPaletteCacheForTest();
  assert.equal(chartPalette.PALETTE_LRU_MAX, 128);

  const aLight1 = chartPalette.getVizAlphaColor('fresh', 0.24, 'mid', 'light');
  const aLight2 = chartPalette.getVizAlphaColor('fresh', 0.24000000001, 'mid', 'light');
  const aDark1 = chartPalette.getVizAlphaColor('fresh', 0.24, 'mid', 'dark');
  assert.equal(aLight1, 'rgba(91, 141, 239, 0.24)');
  assert.equal(aLight2, aLight1, '相同参数二次调用（含浮点尾差归一）应直接命中缓存');
  assert.equal(aDark1, 'rgba(95, 141, 232, 0.24)', '深浅主题必须产出独立派生 rgba');

  const gLight1 = chartPalette.getVizGradientStops('cache', { tier: 'strong', topAlpha: 0.32, bottomAlpha: 0.04 }, 'light');
  const gLight2 = chartPalette.getVizGradientStops('cache', { tier: 'strong', topAlpha: 0.32, bottomAlpha: 0.04 }, 'light');
  const gDark1 = chartPalette.getVizGradientStops('cache', { tier: 'strong', topAlpha: 0.32, bottomAlpha: 0.04 }, 'dark');
  assert.strictEqual(gLight1, gLight2, '相同主题+键+渐变参数应复用同一冻结对象引用');
  assert.notStrictEqual(gLight1, gDark1);
  assert.equal(gLight1.stops.length, 2);
  assert.equal(gLight1.topColor, 'rgba(35, 118, 108, 0.32)');
  assert.equal(gLight1.bottomColor, 'rgba(35, 118, 108, 0.04)');

  const d1 = chartPalette.getVizDerivedTokens('thinking', { fillAlpha: 0.18, strokeAlpha: 0.9 }, 'dark');
  const d2 = chartPalette.getVizDerivedTokens('thinking', { fillAlpha: 0.18, strokeAlpha: 0.9 }, 'dark');
  assert.strictEqual(d1, d2, '完整派生色包二次调用应直接命中缓存');
  assert.equal(d1.theme, 'dark');
  assert.equal(d1.semantic, 'thinking');

  const t1 = chartPalette.getVizToken('output', 'strong', 'light');
  const t2 = chartPalette.getVizToken('output', 'strong', 'light');
  assert.equal(t1, t2);

  const stats = chartPalette.getPaletteCacheStats();
  assert.equal(stats.maxEntries, 128);
  assert.ok(stats.caches.derivedColor.hits >= 3);
  assert.ok(stats.caches.token.hits >= 1);
});

test('W10-H 8: chart-palette 防外部篡改守卫（深冻结派生对象与隔离拷贝）', () => {
  chartPalette.clearPaletteCacheForTest();

  const pal = chartPalette.getVizPalette('light');
  assert.equal(Object.isFrozen(pal), true);
  assert.equal(Object.isFrozen(pal.semantics), true);
  assert.equal(Object.isFrozen(pal.semantics.fresh), true);
  assert.throws(() => { pal.semantics.fresh.mid = '#000000'; }, TypeError);

  const grad = chartPalette.getVizGradientStops('fresh', { topAlpha: 0.3, midAlpha: 0.12, bottomAlpha: 0 }, 'dark');
  assert.equal(Object.isFrozen(grad), true);
  assert.equal(Object.isFrozen(grad.stops), true);
  assert.equal(Object.isFrozen(grad.stops[0]), true);
  assert.throws(() => { grad.topColor = 'rgba(0,0,0,1)'; }, TypeError);
  assert.throws(() => { grad.stops[0].color = 'rgba(0,0,0,1)'; }, TypeError);

  const derived = chartPalette.getVizDerivedTokens('user', { fillAlpha: 0.2 }, 'light');
  assert.equal(Object.isFrozen(derived), true);
  assert.equal(Object.isFrozen(derived.gradient), true);
  assert.equal(Object.isFrozen(derived.gradient.stops), true);
  assert.throws(() => { derived.fill = '#ffffff'; }, TypeError);

  const rgb = chartPalette.parseColorRgb('rgba(56, 154, 139, 0.12)');
  assert.deepEqual(rgb, { r: 56, g: 154, b: 139 });
  assert.equal(Object.isFrozen(rgb), true);
  assert.throws(() => { rgb.r = 255; }, TypeError);

  const vars1 = chartPalette.buildVizCssVarsMap('dark');
  const origVal = vars1['--ag-viz-fresh-strong'];
  vars1['--ag-viz-fresh-strong'] = '#123456';
  const vars2 = chartPalette.buildVizCssVarsMap('dark');
  assert.equal(vars2['--ag-viz-fresh-strong'], origVal, '修改 buildVizCssVarsMap 返回拷贝不得污染内部缓存');
});

test('W10-H 9: chart-palette 有界 LRU 容量 128 上界守卫与 clearPaletteCacheForTest 重置', () => {
  chartPalette.clearPaletteCacheForTest();

  // 向 derivedColor 连续压入 170 组不同参数签名，验证严格受限于 128 容量
  for (let i = 1; i <= 170; i += 1) {
    const alpha = Math.round((i / 200) * 10000) / 10000;
    const sem = chartPalette.VIZ_SEMANTIC_KEYS[i % chartPalette.VIZ_SEMANTIC_KEYS.length];
    const rgba = chartPalette.getVizAlphaColor(sem, alpha, i % 2 === 0 ? 'mid' : 'strong', i % 3 === 0 ? 'light' : 'dark');
    assert.match(rgba, /^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
  }

  // 向 token / categoryColor / colorRgb 同样压入超过 128 组不同键
  for (let i = 0; i < 150; i += 1) {
    chartPalette.getVizToken(`custom_sem_${i}`, 'mid', i % 2 === 0);
    chartPalette.resolveContextCategoryColor(`custom_cat_${i}`, i % 2 === 0, 'strong');
    const hex = `#${((i * 977) & 0xffffff).toString(16).padStart(6, '0')}`;
    chartPalette.parseColorRgb(hex);
  }

  const stats = chartPalette.getPaletteCacheStats();
  assert.equal(stats.maxEntries, 128);
  for (const [bucketName, bucketStats] of Object.entries(stats.caches)) {
    assert.equal(bucketStats.maxEntries, 128, `${bucketName} maxEntries 必须为 128`);
    assert.ok(bucketStats.size <= 128, `${bucketName} 实际条目数 (${bucketStats.size}) 不得超过 128`);
  }
  assert.equal(stats.caches.derivedColor.size, 128);
  assert.equal(stats.caches.derivedColor.evictions, 170 - 128);
  assert.equal(stats.caches.token.size, 128);
  assert.equal(stats.caches.categoryColor.size, 128);
  assert.equal(stats.caches.colorRgb.size, 128);

  chartPalette.clearPaletteCacheForTest();
  const afterClear = chartPalette.getPaletteCacheStats();
  assert.equal(afterClear.totalSize, 0);
  assert.equal(afterClear.hits, 0);
  assert.equal(afterClear.misses, 0);
  assert.equal(afterClear.evictions, 0);
});

test('W10-H 10: 四个边界文件字重、过渡属性与零永久禁用词清洁度门禁', () => {
  const bannedA = String.fromCharCode(0x9a7e, 0x9a76, 0x8231);
  const bannedB = String.fromCharCode(99, 111, 99, 107, 112, 105, 116);
  const bannedC = String.fromCharCode(0x5723, 0x8bde);
  const bannedRe = new RegExp(`${bannedA}|${bannedB}|${bannedC}`, 'i');

  const boundaryFiles = [
    'lib/meter-cli-monitor.js',
    'src/renderer/sidebar-quick-pin.js',
    'src/renderer/chart-palette.js',
    'tests/meter-wave10h-climonitor-quickpin-palette-perf.test.js'
  ];

  for (const rel of boundaryFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(bannedRe.test(src), false, `${rel} 不得包含任何永久禁用词`);
  }

  const quickPinSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-quick-pin.js'), 'utf8');
  const paletteSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/chart-palette.js'), 'utf8');
  assert.equal(/transition\s*:\s*all\b/i.test(quickPinSrc), false, 'sidebar-quick-pin.js 不得使用 transition: all');
  assert.equal(/font-weight['"\s:=]+(?:[6-9]00|bold)\b/i.test(quickPinSrc), false, 'sidebar-quick-pin.js 不得使用 font-weight >= 600');
  assert.equal(/font-weight['"\s:=]+(?:[6-9]00|bold)\b/i.test(paletteSrc), false, 'chart-palette.js 不得使用 font-weight >= 600');
});
