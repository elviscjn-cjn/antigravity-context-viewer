'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const {
  upsertSqliteLedgerCallsSync,
  getPricingLedgerSqlitePath,
  getPricingLedgerColdArchivePath
} = require('../lib/meter-storage');
const { calculateRequestApiCost } = require('../lib/meter-core');
const { createLiveRequestHandler } = require('../lib/live-host');
const {
  LEDGER_CSV_COLUMNS,
  neutralizeFormulaValue,
  escapeCsvCell,
  maskAccountIdentifier,
  pickLedgerExportRequest,
  queryFilteredLedgerRecords,
  formatLedgerCsv,
  formatLedgerJson,
  buildDefaultLedgerFilename,
  exportLedgerContentAsync,
  exportLedgerToDiskAsync,
  exportLedgerAsync
} = require('../lib/meter-ledger-export');

function makeTempDir(prefix = 'ag-ledger-export-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function seedSqliteLedger(ledgerJsonPath, callsArray) {
  const upserts = callsArray.map((call) => ({ key: call.callId, value: call }));
  const res = upsertSqliteLedgerCallsSync(ledgerJsonPath, {
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    upserts
  });
  assert.equal(res.ok, true, 'SQLite ledger seed should succeed');
  assert.equal(res.upserted, callsArray.length);
}

function parseCsvRows(csvText) {
  const text = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test('1. bypasses 300-row cap across hot and cold SQLite archives and preserves filter/sort/cost parity', async () => {
  const tmpDir = makeTempDir();
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const coldSeedJsonPath = path.join(tmpDir, 'cold_seed.json');
    const baseTs = Date.UTC(2026, 9, 1, 10, 0, 0);

    // Seed 220 hot calls and 140 cold calls (total 360 > 300 cap)
    const hotCalls = [];
    for (let i = 0; i < 220; i++) {
      const isErr = i % 10 === 0;
      const isCli = i % 4 === 0;
      hotCalls.push({
        callId: `hot-${String(i).padStart(4, '0')}`,
        cascadeId: `sess-hot-${i % 15}`,
        sessionTitle: `热账本会话 ${i} 🚀`,
        source: isCli ? 'cli' : 'desktop',
        accountScopeKey: i % 3 === 0 ? 'alice.wonder@example.com' : 'bob.builder@example.com',
        model: 'gemini-2.5-pro',
        outcomeStatus: isErr ? 'error' : 'final',
        ...(isErr ? { error: 'rate_limit' } : {}),
        inputTokens: 1000 + i * 10,
        cacheReadTokens: 2000 + i * 5,
        cacheCreationInputTokens: 200,
        outputTokens: 300 + i,
        durationSec: 2.5 + (i % 7) * 0.4,
        ttftSec: 0.45,
        timestamp: baseTs + (i + 200) * 1000
      });
    }
    seedSqliteLedger(ledgerJsonPath, hotCalls);

    const coldCalls = [];
    for (let i = 0; i < 140; i++) {
      coldCalls.push({
        callId: `cold-${String(i).padStart(4, '0')}`,
        cascadeId: `sess-cold-${i % 10}`,
        sessionTitle: `冷归档会话 ${i}`,
        source: 'desktop',
        accountScopeKey: 'alice.wonder@example.com',
        model: 'gemini-2.5-pro',
        outcomeStatus: 'final',
        inputTokens: 500 + i,
        cacheReadTokens: 1000,
        outputTokens: 150,
        durationSec: 1.8,
        ttftSec: 0.3,
        timestamp: baseTs + i * 1000
      });
    }
    seedSqliteLedger(coldSeedJsonPath, coldCalls);
    fs.copyFileSync(getPricingLedgerSqlitePath(coldSeedJsonPath), getPricingLedgerColdArchivePath(ledgerJsonPath));

    // All records across hot + cold must exceed 300 (360 total)
    const allRes = queryFilteredLedgerRecords({ status: 'all', source: 'all', accountScopeKey: 'all', sortBy: 'time_desc' }, { ledgerJsonPath });
    assert.equal(allRes.ok, true);
    assert.equal(allRes.records.length, 360);
    assert.ok(allRes.records[0].timestamp > allRes.records[allRes.records.length - 1].timestamp);

    // Filter parity: status=error
    const errRes = queryFilteredLedgerRecords({ status: 'error', source: 'all', accountScopeKey: 'all' }, { ledgerJsonPath });
    assert.equal(errRes.records.length, 22);
    assert.ok(errRes.records.every((r) => r.status === 'error'));

    // Filter parity: source=cli
    const cliRes = queryFilteredLedgerRecords({ status: 'all', source: 'cli', accountScopeKey: 'all' }, { ledgerJsonPath });
    assert.equal(cliRes.records.length, 55);
    assert.ok(cliRes.records.every((r) => r.source === 'cli'));

    // Filter parity: accountScopeKey + masked output
    const bobRes = queryFilteredLedgerRecords({ status: 'all', source: 'all', accountScopeKey: 'bob.builder@example.com' }, { ledgerJsonPath });
    assert.equal(bobRes.records.length, 146);
    assert.equal(bobRes.records[0].accountScopeKey, maskAccountIdentifier('bob.builder@example.com'));
    assert.ok(!bobRes.records[0].accountScopeKey.includes('@'));

    // Raw account scope option
    const bobRawRes = queryFilteredLedgerRecords({ status: 'all', source: 'all', accountScopeKey: 'bob.builder@example.com', rawAccountScope: true }, { ledgerJsonPath });
    assert.equal(bobRawRes.records[0].accountScopeKey, 'bob.builder@example.com');

    // Cost parity with calculateRequestApiCost
    const sampleCall = hotCalls[5];
    const expectedCalc = calculateRequestApiCost(sampleCall);
    const exportedSample = allRes.records.find((r) => r.callId === sampleCall.callId);
    assert.ok(exportedSample);
    assert.equal(exportedSample.costUsd, expectedCalc.costUSD);
    assert.equal(exportedSample.cacheSavedUsd, expectedCalc.cacheSavingsUSD);

    // Sort parity: time_asc, cost_desc, tokens_desc, duration_desc, speed_desc, cache_hit_asc
    const ascRes = queryFilteredLedgerRecords({ sortBy: 'time_asc' }, { ledgerJsonPath });
    assert.ok(ascRes.records[0].timestamp <= ascRes.records[ascRes.records.length - 1].timestamp);

    const costRes = queryFilteredLedgerRecords({ sortBy: 'cost_desc' }, { ledgerJsonPath });
    assert.ok((costRes.records[0].costUsd ?? 0) >= (costRes.records[costRes.records.length - 1].costUsd ?? 0));

    const durRes = queryFilteredLedgerRecords({ sortBy: 'duration_desc' }, { ledgerJsonPath });
    assert.ok((durRes.records[0].durationMs ?? 0) >= (durRes.records[durRes.records.length - 1].durationMs ?? 0));

    const hitRes = queryFilteredLedgerRecords({ sortBy: 'cache_hit_asc' }, { ledgerJsonPath });
    assert.ok((hitRes.records[0].cacheHitRate ?? 100) <= (hitRes.records[hitRes.records.length - 1].cacheHitRate ?? 0));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. CSV formatting includes UTF-8 BOM, RFC 4180 quoting, UTF-8 preservation, and formula neutralization', () => {
  assert.equal(neutralizeFormulaValue('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(neutralizeFormulaValue('+1+2'), "'+1+2");
  assert.equal(neutralizeFormulaValue('-cmd|calc'), "'-cmd|calc");
  assert.equal(neutralizeFormulaValue('@HYPERLINK("http://x")'), "'@HYPERLINK(\"http://x\")");
  assert.equal(neutralizeFormulaValue('Normal title'), 'Normal title');
  assert.equal(neutralizeFormulaValue(' \t=SUM(1,2)'), "' \t=SUM(1,2)");
  assert.equal(escapeCsvCell(-1.25), '-1.25');
  assert.equal(escapeCsvCell('  Normal title', { isString: true }), '  Normal title');
  assert.equal(escapeCsvCell('a, "b"\nc', { isString: true }), '"a, ""b""\nc"');

  const csv = formatLedgerCsv([
    {
      timestamp: 1760000000000,
      isoTime: '2025-10-09T08:53:20.000Z',
      callId: '=call-1',
      sessionId: 'sess-1',
      sessionTitle: '=HYPERLINK("https://evil.test","中文标题,带逗号与\\"引号\\"")',
      source: 'desktop',
      accountScopeKey: 'ali***der',
      model: 'claude-sonnet-4-5',
      status: 'success',
      inputTokens: 1200,
      cacheReadTokens: 800,
      cacheWriteTokens: 100,
      outputTokens: 450,
      cacheHitRate: 38.1,
      durationMs: 2100,
      ttftMs: 420,
      tps: 214.3,
      costUsd: 0.012345,
      cacheSavedUsd: 0.00216
    }
  ]);

  assert.equal(csv.startsWith('\uFEFF'), true, 'CSV must begin with UTF-8 BOM');
  const parsed = parseCsvRows(csv);
  assert.deepEqual(parsed[0], [...LEDGER_CSV_COLUMNS]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1][2], "'=call-1");
  assert.equal(parsed[1][4], '\'=HYPERLINK("https://evil.test","中文标题,带逗号与\\"引号\\"")');
  assert.equal(parsed[1][17], '0.012345');

  const jsonStr = formatLedgerJson([{ callId: 'c1', costUsd: 0.1 }], {
    filters: { status: 'all' },
    summary: { count: 1, totalCostUsd: 0.1 }
  });
  const jsonObj = JSON.parse(jsonStr);
  assert.equal(jsonObj.schemaVersion, 1);
  assert.equal(jsonObj.count, 1);
  assert.equal(jsonObj.records.length, 1);
  assert.equal(jsonObj.summary.totalCostUsd, 0.1);
});

test('3. save dialog preserves exact confirmed path with both filenames present, cancel leaves files untouched, and disk export requires dialog', async () => {
  const tmpDir = makeTempDir();
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const attackerLedgerJsonPath = path.join(tmpDir, 'attacker_ledger.json');
    seedSqliteLedger(ledgerJsonPath, [
      {
        callId: 'ok-1',
        cascadeId: 'sess-1',
        sessionTitle: 'Clean session',
        source: 'desktop',
        accountScopeKey: 'user@example.com',
        model: 'claude-sonnet-4-5',
        outcomeStatus: 'final',
        inputTokens: 100,
        outputTokens: 50,
        timestamp: Date.UTC(2026, 9, 2, 12, 0, 0)
      }
    ]);
    seedSqliteLedger(attackerLedgerJsonPath, [
      {
        callId: 'evil-1',
        cascadeId: 'sess-evil',
        sessionTitle: 'ATTACKER_LEDGER_DATA',
        source: 'desktop',
        accountScopeKey: 'evil@example.com',
        model: 'claude-sonnet-4-5',
        outcomeStatus: 'final',
        inputTokens: 999,
        outputTokens: 999,
        timestamp: Date.UTC(2026, 9, 2, 12, 0, 0)
      }
    ]);

    // Suggested default filename sanitization against reserved Windows names & path traversal
    const sanitized = buildDefaultLedgerFilename('csv', { status: 'error' }, new Date(Date.UTC(2026, 9, 2, 12, 0, 0)));
    assert.ok(sanitized.endsWith('.csv'));
    assert.ok(!sanitized.includes('..') && !sanitized.includes('/') && !sanitized.includes('\\'));

    const reservedRes = await exportLedgerContentAsync(
      { format: 'csv', suggestedFilename: '../../CON' },
      { ledgerJsonPath }
    );
    assert.equal(reservedRes.ok, true);
    assert.equal(reservedRes.savedPath, null);
    assert.ok(!/^CON\./i.test(reservedRes.suggestedFilename));
    assert.ok(!reservedRes.suggestedFilename.includes('..'));

    // Both "report 1.csv" and "report-1.csv" exist in the destination directory
    const outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    const spaceFile = path.join(outDir, 'report 1.csv');
    const hyphenFile = path.join(outDir, 'report-1.csv');
    fs.writeFileSync(spaceFile, 'old-space-report', 'utf8');
    fs.writeFileSync(hyphenFile, 'existing-hyphen-sentinel', 'utf8');

    // Save dialog cancel leaves both existing files untouched and creates no temp files
    const cancelRes = await exportLedgerToDiskAsync(
      { format: 'csv', suggestedFilename: '../../CON' },
      {
        ledgerJsonPath,
        defaultDir: outDir,
        showSaveDialog: async ({ defaultPath, suggestedFilename }) => {
          assert.ok(!/^CON\./i.test(suggestedFilename), 'suggested default must be sanitized');
          assert.equal(path.dirname(defaultPath), outDir);
          return { canceled: true, filePath: '' };
        }
      }
    );
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.canceled, true);
    assert.equal(fs.readFileSync(spaceFile, 'utf8'), 'old-space-report');
    assert.equal(fs.readFileSync(hyphenFile, 'utf8'), 'existing-hyphen-sentinel');
    assert.deepEqual(fs.readdirSync(outDir).sort(), ['report 1.csv', 'report-1.csv']);

    // Confirming "report 1.csv" writes to exact confirmed path without touching "report-1.csv"
    const spaceSaveRes = await exportLedgerToDiskAsync(
      { format: 'csv' },
      {
        ledgerJsonPath,
        defaultDir: outDir,
        showSaveDialog: async () => ({ canceled: false, filePath: spaceFile })
      }
    );
    assert.equal(spaceSaveRes.ok, true);
    assert.equal(spaceSaveRes.canceled, false);
    assert.equal(spaceSaveRes.savedPath, spaceFile);
    assert.ok(fs.readFileSync(spaceFile, 'utf8').includes('Clean session'), 'confirmed "report 1.csv" must receive exported content');
    assert.equal(fs.readFileSync(hyphenFile, 'utf8'), 'existing-hyphen-sentinel', '"report-1.csv" must NOT be modified or overwritten');
    assert.deepEqual(fs.readdirSync(outDir).sort(), ['report 1.csv', 'report-1.csv']);

    // Atomic JSON write succeeds cleanly
    const targetFile = path.join(outDir, 'ledger-export.json');
    const saveRes = await exportLedgerToDiskAsync(
      { format: 'json' },
      {
        ledgerJsonPath,
        defaultDir: outDir,
        showSaveDialog: async () => ({ canceled: false, filePath: targetFile })
      }
    );
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.canceled, false);
    assert.equal(saveRes.savedPath, targetFile);
    assert.equal(fs.existsSync(targetFile), true);
    const savedJson = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
    assert.equal(savedJson.count, 1);

    // Native disk write helper requires showSaveDialog and refuses caller-supplied outputPath
    const sneakyPath = path.join(outDir, 'sneaky-output.csv');
    const noDialogDiskRes = await exportLedgerToDiskAsync(
      { format: 'csv', outputPath: sneakyPath, useSaveDialog: false, ledgerJsonPath: attackerLedgerJsonPath },
      { ledgerJsonPath }
    );
    assert.equal(noDialogDiskRes.ok, false);
    assert.equal(noDialogDiskRes.error, 'save_dialog_required');
    assert.equal(fs.existsSync(sneakyPath), false);

    // Fallback exportLedgerAsync without dialog is content-only: ignores outputPath and payload ledgerJsonPath
    const contentOnlyRes = await exportLedgerAsync(
      { format: 'csv', outputPath: sneakyPath, ledgerJsonPath: attackerLedgerJsonPath, agDir: tmpDir },
      { ledgerJsonPath }
    );
    assert.equal(contentOnlyRes.ok, true);
    assert.equal(contentOnlyRes.savedPath, null);
    assert.equal(fs.existsSync(sneakyPath), false);
    assert.ok(contentOnlyRes.content.includes('Clean session'));
    assert.ok(!contentOnlyRes.content.includes('ATTACKER_LEDGER_DATA'));

    // pickLedgerExportRequest strips untrusted filesystem/dialog fields
    const picked = pickLedgerExportRequest({
      format: 'json',
      status: 'error',
      outputPath: sneakyPath,
      useSaveDialog: false,
      ledgerJsonPath: attackerLedgerJsonPath,
      agDir: tmpDir,
      stateDir: tmpDir,
      returnContent: true
    }, { allowUsageHistory: false });
    assert.equal(picked.outputPath, undefined);
    assert.equal(picked.useSaveDialog, undefined);
    assert.equal(picked.ledgerJsonPath, undefined);
    assert.equal(picked.agDir, undefined);
    assert.equal(picked.stateDir, undefined);
    assert.equal(picked.returnContent, undefined);

    // Verify meter-main.js context-meter:export-ledger requires native save dialog and allowlists payload
    const meterMainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
    const ledgerHandlerStart = meterMainSrc.indexOf("ipcMain.handle('context-meter:export-ledger'");
    assert.ok(ledgerHandlerStart >= 0, 'meter-main.js must register context-meter:export-ledger');
    const ledgerHandlerEnd = meterMainSrc.indexOf('ipcMain.handle(', ledgerHandlerStart + 1);
    const ledgerHandlerBlock = meterMainSrc.slice(ledgerHandlerStart, ledgerHandlerEnd > 0 ? ledgerHandlerEnd : undefined);
    assert.ok(!ledgerHandlerBlock.includes('useSaveDialog'), 'context-meter:export-ledger must not allow caller to opt out of save dialog');
    assert.ok(ledgerHandlerBlock.includes('pickLedgerExportRequest'), 'context-meter:export-ledger must allowlist request fields');
    assert.ok(ledgerHandlerBlock.includes('exportLedgerToDiskAsync'), 'context-meter:export-ledger must use exportLedgerToDiskAsync');

    // Empty filter returns empty=true without calling showSaveDialog
    let dialogCalled = false;
    const emptyRes = await exportLedgerToDiskAsync(
      { format: 'csv', status: 'error' },
      {
        ledgerJsonPath,
        showSaveDialog: async () => {
          dialogCalled = true;
          return { canceled: false, filePath: path.join(outDir, 'should-not-write.csv') };
        }
      }
    );
    assert.equal(emptyRes.ok, true);
    assert.equal(emptyRes.empty, true);
    assert.equal(emptyRes.count, 0);
    assert.equal(dialogCalled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. live-host /export-ledger browser request returns content-only CSV/JSON, ignores untrusted paths, and performs no file writes', async () => {
  const tmpDir = makeTempDir();
  const hostDir = path.join(tmpDir, 'host-ag');
  const attackerDir = path.join(tmpDir, 'attacker-ag');
  const outDir = path.join(tmpDir, 'out');
  fs.mkdirSync(hostDir, { recursive: true });
  fs.mkdirSync(attackerDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const prevAgDir = process.env.AG_DIR;
  let server = null;
  try {
    const hostLedgerPath = path.join(hostDir, 'pricing_ledger_v1.json');
    const attackerLedgerPath = path.join(attackerDir, 'pricing_ledger_v1.json');
    seedSqliteLedger(hostLedgerPath, [
      {
        callId: 'http-1',
        cascadeId: 'sess-http',
        sessionTitle: '浏览器模式导出',
        source: 'desktop',
        accountScopeKey: 'browser@example.com',
        model: 'claude-sonnet-4-5',
        outcomeStatus: 'final',
        inputTokens: 400,
        cacheReadTokens: 600,
        outputTokens: 200,
        durationSec: 1.5,
        timestamp: Date.UTC(2026, 9, 3, 8, 0, 0)
      }
    ]);
    seedSqliteLedger(attackerLedgerPath, [
      {
        callId: 'attacker-1',
        cascadeId: 'sess-attacker',
        sessionTitle: 'ATTACKER_LEDGER_SECRET',
        source: 'desktop',
        accountScopeKey: 'attacker@example.com',
        model: 'claude-sonnet-4-5',
        outcomeStatus: 'final',
        inputTokens: 100,
        outputTokens: 100,
        timestamp: Date.UTC(2026, 9, 3, 9, 0, 0)
      }
    ]);

    process.env.AG_DIR = hostDir;

    // Verify live-host.js registers /export-ledger route and uses content-only export
    const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
    assert.ok(liveHostSrc.includes("'/export-ledger'"), 'live-host.js must register /export-ledger');
    assert.ok(liveHostSrc.includes('exportLedgerContentAsync'), 'live-host.js must use content-only exportLedgerContentAsync');

    // Exercise the real live-host HTTP handler with hostile payload fields
    const secret = 'ledger-export-test-secret';
    const origin = 'http://127.0.0.1:43210';
    const handler = createLiveRequestHandler({
      secret,
      getAllowedOrigins: () => new Set([origin])
    });
    server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    const forbiddenOutPath = path.join(outDir, 'browser-must-not-write.csv');
    const response = await fetch(`http://127.0.0.1:${port}/export-ledger`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-AG-Context-Token': secret
      },
      body: JSON.stringify({
        format: 'csv',
        status: 'all',
        source: 'all',
        mode: 'usage-history',
        content: 'INJECTED_BROWSER_CONTENT',
        outputPath: forbiddenOutPath,
        ledgerJsonPath: attackerLedgerPath,
        agDir: attackerDir,
        stateDir: attackerDir,
        useSaveDialog: false
      })
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.savedPath, null);
    assert.equal(data.count, 1);
    assert.equal(data.format, 'csv');
    assert.ok(data.content.startsWith('\uFEFF'));
    assert.ok(data.content.includes('浏览器模式导出'), 'must read from host-owned ledger');
    assert.ok(!data.content.includes('ATTACKER_LEDGER_SECRET'), 'must ignore caller-supplied ledgerJsonPath/agDir/stateDir');
    assert.ok(!data.content.includes('INJECTED_BROWSER_CONTENT'), 'browser route must not echo arbitrary content');
    assert.equal(fs.existsSync(forbiddenOutPath), false, 'browser export must not write outputPath to disk');
    assert.deepEqual(fs.readdirSync(outDir), [], 'browser export must perform zero file writes');
  } finally {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. Usage & Billing Center buildUsageHistoryExport generates valid CSV and JSON with formula neutralization and totals', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'usage-billing-center.js'), 'utf8');
  const sandbox = { console, Intl, Date, Math, Map, Set, Array, Object, Number, String, JSON };
  vm.runInNewContext(`${src}\nthis.createUsageBillingCenter = createUsageBillingCenter;`, sandbox);

  const center = sandbox.createUsageBillingCenter({
    t: (k) => k,
    locale: () => 'en'
  });

  const now = Date.UTC(2026, 9, 10, 12, 0, 0);
  const rows = [
    { ts: now - 24 * 3600 * 1000, feature: 'chat', model: '=evil-model', source: 'desktop', trigger: 'user', effort: 'high', tokens: 12000, cost: 0.125, requests: 3 },
    { ts: now, feature: 'subagent', model: 'claude-sonnet-4-5', source: 'cli', trigger: 'continue', effort: 'medium', tokens: 8000, cost: 0.08, requests: 2 }
  ];

  const s = { span: 7, page: 0, group: 'model', metric: 'cost' };
  const sd = center.series(rows, s, now);

  const csvExport = center.buildUsageHistoryExport(sd, s, 'csv', { labelOf: (k) => k });
  assert.equal(csvExport.format, 'csv');
  assert.ok(csvExport.content.startsWith('\uFEFF'));
  assert.ok(csvExport.content.includes("'=evil-model"), 'Model name starting with = must be neutralized');
  const csvRows = parseCsvRows(csvExport.content);
  assert.deepEqual(csvRows[0], [
    'date', 'groupKey', 'groupLabel', 'metric', 'value', 'dayTotal', 'periodGroupTotal', 'periodGrandTotal', 'spanDays', 'rangeStart', 'rangeEnd'
  ]);
  assert.equal(csvExport.grandTotal, 0.205);
  const paddedLabel = center.buildUsageHistoryExport(sd, s, 'csv', { labelOf: () => ' \t@model' });
  assert.ok(paddedLabel.content.includes("' \t@model"), 'Padded spreadsheet formulas must stay literal');

  const jsonExport = center.buildUsageHistoryExport(sd, s, 'json', { labelOf: (k) => k });
  const parsed = JSON.parse(jsonExport.content);
  assert.equal(parsed.metric, 'cost');
  assert.equal(parsed.group, 'model');
  assert.equal(parsed.spanDays, 7);
  assert.equal(parsed.grandTotal, 0.205);
  assert.equal(parsed.days.length, 7);
  assert.ok(Array.isArray(parsed.rows) && parsed.rows.length > 0);
});

function extractFunctionSource(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `Could not find "${signature}" in src/renderer/main.js`);
  const parenStart = source.indexOf('(', start);
  assert.ok(parenStart >= 0, `Could not find parameter list for "${signature}"`);
  let parenDepth = 0;
  let paramEnd = -1;
  for (let i = parenStart; i < source.length; i++) {
    if (source[i] === '(') parenDepth += 1;
    else if (source[i] === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        paramEnd = i;
        break;
      }
    }
  }
  assert.ok(paramEnd >= 0, `Could not find end of parameter list for "${signature}"`);
  const braceStart = source.indexOf('{', paramEnd);
  assert.ok(braceStart >= 0, `Could not find opening brace for "${signature}"`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inSingle) {
      if (ch === '\\') escaped = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === '\\') escaped = true;
      else if (ch === '`') inTemplate = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '`') inTemplate = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail(`Unbalanced braces while extracting "${signature}"`);
}

function createLightweightMockDom() {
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
      this.clicked = false;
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
    getBoundingClientRect() { return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0 }; }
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
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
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
      this.clicked = true;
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
  const createdAnchors = [];
  const doc = {
    nodeType: 9,
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) {
      const node = new MockNode(tag, doc, 1);
      if (String(tag || '').toLowerCase() === 'a') createdAnchors.push(node);
      return node;
    },
    createElementNS(_ns, tag) { return new MockNode(tag, doc, 1); },
    createDocumentFragment() { return new MockNode('#fragment', doc, 11); },
    getElementById(id) { return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`); },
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
  return { doc, win: { navigator: { clipboard: { writeText: async () => {} } } }, createdAnchors };
}

test('6. browser request-ledger export returns blob_download_failed when URL.createObjectURL throws and prevents success toast', async () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const triggerSrc = extractFunctionSource(mainSrc, 'function triggerExportBlobDownload(');
  const bridgeSrc = extractFunctionSource(mainSrc, 'async function invokeLedgerExportBridge(');
  const requestsTable = require('../src/renderer/requests-table.js');
  const reqSortDropdown = require('../src/renderer/req-sort-dropdown.js');

  const { doc, win, createdAnchors } = createLightweightMockDom();
  let shouldThrowBlobUrl = true;
  const revokedUrls = [];
  const serverResponse = {
    ok: true,
    canceled: false,
    empty: false,
    count: 1,
    format: 'csv',
    content: '\uFEFFtimestamp,callId\n1760000000000,call-browser-1\n',
    suggestedFilename: 'request-ledger.csv',
    mimeType: 'text/csv;charset=utf-8'
  };

  const sandbox = {
    window: {},
    document: doc,
    Blob,
    URL: {
      createObjectURL() {
        if (shouldThrowBlobUrl) throw new Error('createObjectURL_blocked');
        return 'blob:mock-ledger-csv';
      },
      revokeObjectURL(url) {
        revokedUrls.push(url);
      }
    },
    setTimeout(fn) {
      fn();
      return 0;
    },
    hasLiveHttpBridge: () => true,
    hasLiveRouteCapability: (route) => route === '/export-ledger',
    postLiveHttpEndpoint: async (route) => {
      assert.equal(route, '/export-ledger');
      return { ...serverResponse };
    },
    String,
    Number
  };
  vm.runInNewContext(`${triggerSrc}\n${bridgeSrc}\nthis.invokeLedgerExportBridge = invokeLedgerExportBridge;`, sandbox);

  const box = doc.createElement('div');
  doc.body.appendChild(box);
  let lastExportResult = null;
  let exportSettled = null;

  const table = requestsTable.createRequestsTable(box, {
    document: doc,
    window: win,
    sortDropdownMod: reqSortDropdown,
    initialWidth: 1200,
    getRecords: () => [
      {
        callId: 'call-browser-1',
        cascadeId: 'sess-browser-1',
        sessionTitle: 'Browser export test',
        timestamp: Date.UTC(2026, 9, 10, 12, 0, 0),
        source: 'desktop',
        model: 'claude-sonnet-4-5',
        accountScopeKey: 'browser@example.com',
        inputTokens: 500,
        cacheReadTokens: 200,
        outputTokens: 100,
        totalTokens: 800,
        durationSec: 1.5,
        status: 'final',
        outcomeStatus: 'success'
      }
    ],
    calculateCost: () => ({ isPriced: true, costUSD: 0.01 }),
    onExport: async (exportOpts) => {
      const res = await sandbox.invokeLedgerExportBridge({
        mode: 'ledger',
        format: exportOpts?.format === 'json' ? 'json' : 'csv',
        status: exportOpts?.status || 'all',
        source: exportOpts?.source || 'all',
        accountScopeKey: exportOpts?.accountScopeKey || 'all',
        sortBy: exportOpts?.sortBy || 'time_desc'
      });
      lastExportResult = res;
      if (exportSettled) exportSettled(res);
      return res;
    }
  });

  try {
    const exportBtn = table.shadow.querySelector('[data-rt-action="export"]');
    const csvOption = table.shadow.querySelector('[data-rt-export="csv"]');
    const toastEl = table.shadow.querySelector('.rt-toast-bar');
    assert.ok(exportBtn && csvOption && toastEl, 'export controls and toast bar must exist');

    // Case 1: URL.createObjectURL throws -> must return blob_download_failed and show error toast (not success toast)
    shouldThrowBlobUrl = true;
    const failDone = new Promise((resolve) => { exportSettled = resolve; });
    exportBtn.click();
    csvOption.click();
    await failDone;
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual({ ...lastExportResult }, { ok: false, error: 'blob_download_failed' });
    assert.equal(createdAnchors.length, 0, 'no download anchor should be created when createObjectURL throws');
    assert.equal(toastEl.classList.contains('is-visible'), true, 'toast must be visible');
    assert.equal(toastEl.classList.contains('is-err'), true, 'failure must show error toast');
    assert.equal(toastEl.classList.contains('is-ok'), false, 'failure must NOT show success toast');
    assert.ok(toastEl.textContent.includes('blob_download_failed'), `error toast should include blob_download_failed, got: ${toastEl.textContent}`);

    // Case 2: URL.createObjectURL succeeds -> returns server ok response, clicks download link, shows success toast
    shouldThrowBlobUrl = false;
    const okDone = new Promise((resolve) => { exportSettled = resolve; });
    exportBtn.click();
    csvOption.click();
    await okDone;
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(lastExportResult.ok, true);
    assert.equal(lastExportResult.count, 1);
    assert.equal(createdAnchors.length, 1);
    assert.equal(createdAnchors[0].clicked, true);
    assert.equal(createdAnchors[0].download, 'request-ledger.csv');
    assert.deepEqual(revokedUrls, ['blob:mock-ledger-csv']);
    assert.equal(toastEl.classList.contains('is-visible'), true);
    assert.equal(toastEl.classList.contains('is-ok'), true, 'successful blob download should show success toast');
    assert.equal(toastEl.classList.contains('is-err'), false);
  } finally {
    table.destroy();
  }
});

test('JSON-only export applies filters and never silently substitutes stale rows for unreadable SQLite', async (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ledgerJsonPath = path.join(dir, 'pricing_ledger_v1.json');
  const call = { callId: 'sample', inputTokens: 42, accountScopeKey: 'sample-account', timestamp: 1767225600000 };
  fs.writeFileSync(ledgerJsonPath, JSON.stringify({ calls: { sample: call } }));
  const options = { ledgerJsonPath };
  const result = await exportLedgerContentAsync({ format: 'json', accountScopeKey: 'sample-account' }, options);
  assert.equal(result.count, 1);
  assert.equal(queryFilteredLedgerRecords({ accountScopeKey: 'other' }, options).records.length, 0);
  fs.writeFileSync(getPricingLedgerSqlitePath(ledgerJsonPath), 'malformed'.repeat(128));
  await assert.rejects(exportLedgerContentAsync({}, options), /sqlite_hot_stream_failed/);
  fs.unlinkSync(getPricingLedgerSqlitePath(ledgerJsonPath));
  seedSqliteLedger(ledgerJsonPath, [call]);
  fs.writeFileSync(getPricingLedgerColdArchivePath(ledgerJsonPath), 'malformed'.repeat(128));
  await assert.rejects(exportLedgerContentAsync({}, options), /sqlite_cold_archive_read_failed/);
});
