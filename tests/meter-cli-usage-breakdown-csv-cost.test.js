'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');
const cliMonitor = require('../lib/meter-cli-monitor');
const cliModule = require('../cli.js');

const CLI_PATH = path.join(__dirname, '..', 'cli.js');

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function createUsageFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-usage-breakdown-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const scopeAlice = collector.buildAccountScopeKey('alice@example.com');
  const scopeBob = collector.buildAccountScopeKey('bob@example.com');
  fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
    version: 1,
    accounts: {
      [scopeAlice]: { accountScopeKey: scopeAlice, email: 'alice@example.com' },
      [scopeBob]: { accountScopeKey: scopeBob, email: 'bob@example.com' }
    }
  }));

  const now = new Date('2026-12-24T12:00:00Z');
  const dDec24 = '2026-12-24';
  const dDec20 = '2026-12-20';
  const dDec10 = '2026-12-10';
  const dNov15 = '2026-11-15';

  const calls = {
    c_today_opus: {
      callId: 'c_today_opus',
      cascadeId: '11111111-1111-4111-8111-111111111111',
      stepIndex: 1,
      source: 'desktop',
      model: 'claude-opus-5-5',
      modelLabel: 'Claude Opus 5.5',
      inputTokens: 80000,
      cacheCreationInputTokens: 15000,
      cacheReadTokens: 300000,
      outputTokens: 10000,
      totalTokens: 405000,
      date: dDec24,
      created_at: '2026-12-24T09:00:00Z',
      accountScopeKey: scopeAlice,
      accountAttributionConfidence: 'explicit_account_email',
      attributionRepairVersion: 'elv89-v3'
    },
    c_week_sonnet: {
      callId: 'c_week_sonnet',
      cascadeId: '22222222-2222-4222-8222-222222222222',
      stepIndex: 1,
      source: 'cli',
      model: 'claude-sonnet-5-5',
      modelLabel: 'Claude Sonnet 5.5',
      inputTokens: 50000,
      cacheCreationInputTokens: 5000,
      cacheReadTokens: 200000,
      outputTokens: 8000,
      totalTokens: 263000,
      date: dDec20,
      created_at: '2026-12-20T10:00:00Z',
      accountScopeKey: scopeAlice,
      accountAttributionConfidence: 'explicit_account_email',
      attributionRepairVersion: 'elv89-v3'
    },
    c_dec10_gemini: {
      callId: 'c_dec10_gemini',
      cascadeId: '33333333-3333-4333-8333-333333333333',
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-4-hydrogen',
      modelLabel: 'Gemini 4 Hydrogen',
      inputTokens: 120000,
      cacheCreationInputTokens: 0,
      cacheReadTokens: 100000,
      outputTokens: 12000,
      totalTokens: 232000,
      date: dDec10,
      created_at: '2026-12-10T08:00:00Z',
      accountScopeKey: scopeBob,
      accountAttributionConfidence: 'explicit_account_email',
      attributionRepairVersion: 'elv89-v3'
    },
    c_nov15_opus: {
      callId: 'c_nov15_opus',
      cascadeId: '44444444-4444-4444-8444-444444444444',
      stepIndex: 1,
      source: 'cli',
      model: 'claude-opus-5-5',
      modelLabel: 'Claude Opus 5.5',
      inputTokens: 60000,
      cacheCreationInputTokens: 0,
      cacheReadTokens: 150000,
      outputTokens: 6000,
      totalTokens: 216000,
      date: dNov15,
      created_at: '2026-11-15T11:00:00Z',
      accountScopeKey: scopeAlice,
      accountAttributionConfidence: 'explicit_account_email',
      attributionRepairVersion: 'elv89-v3'
    }
  };

  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({ version: 1, calls }, null, 2));
  const ledgerBefore = fs.readFileSync(ledgerPath, 'utf8');

  return {
    tmpDir,
    agDir,
    cliDir,
    stateDir,
    ledgerPath,
    ledgerBefore,
    now,
    calls,
    scopeAlice,
    scopeBob,
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true })
  };
}

test('daily and monthly breakdowns render aligned tables with per-row USD costs and totals footer', async () => {
  const fx = createUsageFixture();
  try {
    const dailyRes = await cliMonitor.queryCliUsage({
      mode: 'daily',
      period: 'all',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(dailyRes.ok, true);
    assert.equal(dailyRes.mode, 'daily');
    assert.equal(dailyRes.rows.length, 4);
    assert.deepEqual(
      dailyRes.rows.map((r) => r.date),
      ['2026-11-15', '2026-12-10', '2026-12-20', '2026-12-24']
    );
    for (const row of dailyRes.rows) {
      assert.equal(typeof row.costUSD, 'number');
      assert.ok(row.costUSD > 0);
      assert.ok(Array.isArray(row.models) && row.models.length >= 1);
      assert.equal(typeof row.models[0].costUSD, 'number');
    }

    const dailyText = cliMonitor.formatCliUsageText(dailyRes);
    assert.match(dailyText, /Date\s+Input\s+Cache W\s+Cache R\s+Output\s+Total\s+Steps\s+Cost \(USD\)/);
    assert.match(dailyText, /2026-11-15/);
    assert.match(dailyText, /2026-12-24/);
    assert.match(dailyText, /\n\s+Total\s+.*\$\d+\.\d{4}/);

    const monthlyRes = await cliMonitor.queryCliUsage({
      mode: 'monthly',
      period: 'all',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(monthlyRes.ok, true);
    assert.equal(monthlyRes.mode, 'monthly');
    assert.deepEqual(monthlyRes.rows.map((r) => r.month), ['2026-11', '2026-12']);
    assert.equal(monthlyRes.rows[0].activeDays, 1);
    assert.equal(monthlyRes.rows[1].activeDays, 3);
    const sumMonthlyCost = monthlyRes.rows.reduce((s, r) => s + r.costUSD, 0);
    assert.ok(Math.abs(sumMonthlyCost - monthlyRes.referenceCostUSD) < 1e-4);

    const monthlyText = cliMonitor.formatCliUsageText(monthlyRes);
    assert.match(monthlyText, /Month\s+Input\s+Cache W\s+Cache R\s+Output\s+Total\s+Steps\s+Cost \(USD\)/);
    assert.match(monthlyText, /2026-11/);
    assert.match(monthlyText, /2026-12/);
    assert.match(monthlyText, /\n\s+Total\s+.*\$\d+\.\d{4}/);

    // Strictly read-only
    assert.equal(fs.readFileSync(fx.ledgerPath, 'utf8'), fx.ledgerBefore);
    assert.equal(fs.readdirSync(fx.agDir).filter((f) => f.includes('.bak') || f.includes('archive')).length, 0);
  } finally {
    fx.cleanup();
  }
});

test('--since and --until filter totals, rows, models, and costs inclusively and reject invalid ranges', async () => {
  const fx = createUsageFixture();
  try {
    const filtered = await cliMonitor.queryCliUsage({
      mode: 'daily',
      since: '2026-12-10',
      until: '2026-12-20',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(filtered.ok, true);
    assert.deepEqual(filtered.dateRange, { since: '2026-12-10', until: '2026-12-20' });
    assert.deepEqual(filtered.rows.map((r) => r.date), ['2026-12-10', '2026-12-20']);
    assert.equal(filtered.totals.totalTokens, 232000 + 263000);
    assert.equal(filtered.totals.activeDays, 2);
    assert.equal(typeof filtered.referenceCostUSD, 'number');
    assert.ok(filtered.referenceCostUSD > 0);
    const expectedCost = core.calculateRequestApiCost(fx.calls.c_dec10_gemini).costUSD
      + core.calculateRequestApiCost(fx.calls.c_week_sonnet).costUSD;
    assert.ok(Math.abs(filtered.referenceCostUSD - expectedCost) < 1e-4);

    // Invalid calendar date (Feb 30)
    const badDate = await cliMonitor.queryCliUsage({
      since: '2026-02-30',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: []
    });
    assert.equal(badDate.ok, false);
    assert.equal(badDate.code, 'INVALID_DATE');

    // Inverted range (--since > --until)
    const inverted = await cliMonitor.queryCliUsage({
      since: '2026-12-24',
      until: '2026-12-10',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: []
    });
    assert.equal(inverted.ok, false);
    assert.equal(inverted.code, 'INVALID_DATE_RANGE');

    // CLI exits with code 1 on inverted range
    const procBad = spawnSync(process.execPath, [
      CLI_PATH, 'usage', 'daily', '--since', '2026-12-24', '--until', '2026-12-10',
      '--ag-dir', fx.agDir, '--cli-dir', fx.cliDir, '--state-dir', fx.stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procBad.status, 1);
  } finally {
    fx.cleanup();
  }
});

test('--today, --week, and --model queries populate granular USD costs, cache savings, and per-model costs', async () => {
  const fx = createUsageFixture();
  try {
    const todayRes = await cliMonitor.queryCliUsage({
      period: 'today',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(todayRes.ok, true);
    const expectedToday = core.calculateRequestApiCost(fx.calls.c_today_opus);
    assert.equal(typeof todayRes.referenceCostUSD, 'number');
    assert.ok(Math.abs(todayRes.referenceCostUSD - expectedToday.costUSD) < 1e-4);
    assert.ok(Math.abs(todayRes.cacheSavingsUSD - expectedToday.cacheSavingsUSD) < 1e-4);
    assert.equal(todayRes.topModels.length, 1);
    assert.ok(Math.abs(todayRes.topModels[0].costUSD - expectedToday.costUSD) < 1e-4);

    // Summary text displays per-model USD cost next to model entry
    const todayText = cliMonitor.formatCliUsageText(todayRes);
    assert.match(todayText, /模型分布 \(Top\):/);
    assert.match(todayText, /- .*:\s+[\d.]+[KMB]?\s+\(\$\d+\.\d{4}\)/);

    const weekRes = await cliMonitor.queryCliUsage({
      period: 'week',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(weekRes.ok, true);
    const expectedWeekCost = expectedToday.costUSD + core.calculateRequestApiCost(fx.calls.c_week_sonnet).costUSD;
    assert.ok(Math.abs(weekRes.referenceCostUSD - expectedWeekCost) < 1e-4);
    assert.ok(weekRes.cacheSavingsUSD > 0);

    const modelRes = await cliMonitor.queryCliUsage({
      period: 'all',
      model: 'opus',
      agDir: fx.agDir,
      agCliDir: fx.cliDir,
      stateDir: fx.stateDir,
      wslRoots: [],
      now: fx.now
    });
    assert.equal(modelRes.ok, true);
    const expectedOpusCost = expectedToday.costUSD + core.calculateRequestApiCost(fx.calls.c_nov15_opus).costUSD;
    assert.ok(Math.abs(modelRes.referenceCostUSD - expectedOpusCost) < 1e-4);
    assert.ok(modelRes.cacheSavingsUSD > 0);
    assert.equal(modelRes.topModels.length, 1);
    assert.ok(Math.abs(modelRes.topModels[0].costUSD - expectedOpusCost) < 1e-4);
  } finally {
    fx.cleanup();
  }
});

test('CLI CSV treats account and model text as literals and preserves numeric columns', () => {
  const model = { label: '  =SUM(1,2)', inputTokens: 1, costUSD: -0.125 };
  for (const mode of ['daily', 'monthly', 'summary']) {
    const csv = cliMonitor.formatCliUsageCsv({
      ok: true, mode, accountEmail: '\t+account', models: [model],
      rows: [{ date: '2026-12-24', month: '2026-12', models: [model] }]
    });
    const cols = parseCsvLine(csv.split('\n')[1]);
    assert.equal(cols[1], "'\t+account");
    assert.equal(cols[2], "'  =SUM(1,2)");
    assert.equal(cols[9], '-0.125000');
    assert.equal(model.label, '  =SUM(1,2)');
  }
  const filtered = cliMonitor.formatCliUsageCsv({ ok: true, modelFilter: '@model', account: '-account' });
  assert.deepEqual(parseCsvLine(filtered.split('\n')[1]).slice(1, 3), ["'-account", "'@model"]);
});

test('CSV export produces valid RFC 4180 CSV with no banners/ANSI and rejects --json + --csv', async () => {
  const fx = createUsageFixture();
  try {
    // End-to-end CLI daily --csv
    const procDaily = spawnSync(process.execPath, [
      CLI_PATH, 'usage', 'daily', '--since', '2026-12-10', '--until', '2026-12-24', '--csv',
      '--ag-dir', fx.agDir, '--cli-dir', fx.cliDir, '--state-dir', fx.stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procDaily.status, 0, procDaily.stderr);
    assert.doesNotMatch(procDaily.stdout, /\x1b\[/, 'CSV output must not contain ANSI escape codes');
    assert.doesNotMatch(procDaily.stdout, /Antigravity 用量统计/, 'CSV output must not contain banner text');
    const dailyLines = procDaily.stdout.trim().split('\n');
    assert.equal(
      dailyLines[0],
      'date,account,model,input_tokens,cache_write_tokens,cache_read_tokens,output_tokens,total_tokens,steps,cost_usd,cache_savings_usd'
    );
    assert.equal(dailyLines.length, 4); // header + 3 rows
    const firstRow = parseCsvLine(dailyLines[1]);
    assert.equal(firstRow[0], '2026-12-10');
    assert.equal(firstRow[1], 'all');
    assert.equal(Number(firstRow[7]), 232000);
    assert.ok(Number(firstRow[9]) > 0);

    // End-to-end CLI monthly --account alice@example.com --csv
    const procMonthly = spawnSync(process.execPath, [
      CLI_PATH, 'usage', 'monthly', '--account', 'alice@example.com', '--csv',
      '--ag-dir', fx.agDir, '--cli-dir', fx.cliDir, '--state-dir', fx.stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procMonthly.status, 0, procMonthly.stderr);
    const monthlyLines = procMonthly.stdout.trim().split('\n');
    assert.equal(
      monthlyLines[0],
      'month,account,model,input_tokens,cache_write_tokens,cache_read_tokens,output_tokens,total_tokens,steps,cost_usd,cache_savings_usd'
    );
    assert.ok(monthlyLines.length >= 3);
    const novRow = parseCsvLine(monthlyLines[1]);
    assert.equal(novRow[0], '2026-11');
    assert.equal(novRow[1], 'alice@example.com');

    // RFC 4180 escaping for fields containing commas and quotes
    const escapedCsv = cliMonitor.formatCliUsageCsv({
      ok: true,
      mode: 'daily',
      account: 'all',
      rows: [{
        date: '2026-12-24',
        inputTokens: 100,
        cacheCreationTokens: 0,
        cacheTokens: 50,
        outputTokens: 20,
        totalTokens: 170,
        steps: 1,
        costUSD: 0.012345,
        cacheSavingsUSD: 0.001,
        models: [{
          modelKey: 'custom',
          label: 'Model, "Pro" Edition',
          inputTokens: 100,
          cacheCreationTokens: 0,
          cacheTokens: 50,
          outputTokens: 20,
          totalTokens: 170,
          steps: 1,
          costUSD: 0.012345,
          cacheSavingsUSD: 0.001
        }]
      }]
    });
    const escapedLine = escapedCsv.split('\n')[1];
    assert.ok(escapedLine.includes('"Model, ""Pro"" Edition"'));
    assert.equal(parseCsvLine(escapedLine)[2], 'Model, "Pro" Edition');

    // Reject --json + --csv
    const procConflict = spawnSync(process.execPath, [
      CLI_PATH, 'usage', 'daily', '--json', '--csv',
      '--ag-dir', fx.agDir, '--cli-dir', fx.cliDir, '--state-dir', fx.stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procConflict.status, 1);
    assert.match(procConflict.stderr, /--json.*--csv/);
    assert.equal(procConflict.stdout.trim(), '');

    // Error in --csv mode writes error to stderr and leaves stdout empty
    const procCsvErr = spawnSync(process.execPath, [
      CLI_PATH, 'usage', 'daily', '--since', '2026-12-30', '--until', '2026-12-01', '--csv',
      '--ag-dir', fx.agDir, '--cli-dir', fx.cliDir, '--state-dir', fx.stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procCsvErr.status, 1);
    assert.equal(procCsvErr.stdout.trim(), '');
    assert.ok(procCsvErr.stderr.trim().length > 0);
  } finally {
    fx.cleanup();
  }
});

test('request-level prompt-length pricing tiers are preserved in daily cost totals', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-usage-tier-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const dayKey = '2026-12-24';
    // Two calls on the same day for gemini-3.1-pro-preview:
    // Call 1: small prompt (50k total prompt -> <= 200k tier: $2/1M in, $12/1M out)
    // Call 2: large prompt (300k total prompt -> > 200k tier: $4/1M in, $18/1M out)
    const callSmall = {
      callId: 'c_tier_small',
      cascadeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3.1-pro-preview',
      modelLabel: 'Gemini 3.1 Pro',
      inputTokens: 50000,
      cacheReadTokens: 0,
      outputTokens: 5000,
      totalTokens: 55000,
      date: dayKey,
      created_at: '2026-12-24T08:00:00Z'
    };
    const callLarge = {
      callId: 'c_tier_large',
      cascadeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3.1-pro-preview',
      modelLabel: 'Gemini 3.1 Pro',
      inputTokens: 300000,
      cacheReadTokens: 0,
      outputTokens: 10000,
      totalTokens: 310000,
      date: dayKey,
      created_at: '2026-12-24T09:00:00Z'
    };
    fs.writeFileSync(
      path.join(agDir, 'pricing_ledger_v1.json'),
      JSON.stringify({ version: 1, calls: { c_tier_small: callSmall, c_tier_large: callLarge } }, null, 2)
    );

    const expectedSmall = core.calculateRequestApiCost(callSmall);
    const expectedLarge = core.calculateRequestApiCost(callLarge);
    const expectedTotal = Number((expectedSmall.costUSD + expectedLarge.costUSD).toFixed(6));

    // Rolled-up single-request cost would put all 350k prompt into >200k tier (higher than actual sum)
    const rolledUpWrong = core.calculateRequestApiCost({
      model: 'gemini-3.1-pro-preview',
      inputTokens: 350000,
      cacheReadTokens: 0,
      outputTokens: 15000,
      date: dayKey
    }).costUSD;
    assert.ok(rolledUpWrong > expectedTotal, 'fixture must exercise distinct prompt-length pricing tiers');

    const res = await cliMonitor.queryCliUsage({
      mode: 'daily',
      period: 'today',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now: new Date('2026-12-24T12:00:00Z')
    });
    assert.equal(res.ok, true);
    assert.equal(res.rows.length, 1);
    assert.ok(Math.abs(res.rows[0].costUSD - expectedTotal) < 1e-4, `daily cost ${res.rows[0].costUSD} must match request-level tier sum ${expectedTotal}`);
    assert.ok(Math.abs(res.referenceCostUSD - expectedTotal) < 1e-4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseCliArgs accepts usage daily/monthly, --since, --until, --csv and rejects invalid submodes', () => {
  const { parseCliArgs } = cliModule;
  for (const argv of [
    ['usage', 'daily'],
    ['usage', 'monthly', '--csv'],
    ['usage', 'daily', '--since', '2026-12-10', '--until', '2026-12-24', '--account', 'alice@example.com'],
    ['usage', '--today', '--model', 'opus', '--json']
  ]) {
    const r = parseCliArgs(argv);
    assert.equal(r.cmd, 'usage', `expected usage for ${JSON.stringify(argv)}`);
    assert.equal(r.exitCode, 0);
  }
  const badSub = parseCliArgs(['usage', 'weekly']);
  assert.equal(badSub.cmd, 'unknown');
  assert.equal(badSub.reason, 'unexpected_arg');
  assert.equal(badSub.exitCode, 1);

  const missingSince = parseCliArgs(['usage', '--since']);
  assert.equal(missingSince.cmd, 'unknown');
  assert.equal(missingSince.reason, 'missing_value');
  assert.equal(missingSince.exitCode, 1);
});

test('summary, daily, and monthly CSV exports include all models beyond top 10 and match token/cost totals', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-usage-many-models-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 12 distinct models (all priced) spanning 2 months / 3 days so summary, daily, and monthly
    // exports each aggregate differently while summing to the exact same token and USD cost totals.
    const modelSpecs = [
      { model: 'claude-opus-5-5', label: 'Claude Opus 5.5', date: '2026-12-24', input: 12000, cw: 1000, cr: 20000, out: 2000 },
      { model: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', date: '2026-12-24', input: 11000, cw: 500, cr: 18000, out: 1800 },
      { model: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', date: '2026-12-24', input: 10000, cw: 0, cr: 15000, out: 1500 },
      { model: 'gemini-4-hydrogen-tiered-high', label: 'Gemini 4 Hydrogen (High)', date: '2026-12-24', input: 9500, cw: 0, cr: 14000, out: 1400 },
      { model: 'gemini-4-hydrogen-tiered-xhigh', label: 'Gemini 4 Hydrogen (XHigh)', date: '2026-12-20', input: 9000, cw: 0, cr: 13000, out: 1300 },
      { model: 'gemini-4-neon', label: 'Gemini 4 Neon', date: '2026-12-20', input: 8500, cw: 0, cr: 12000, out: 1200 },
      { model: 'gemini-4-carbon', label: 'Gemini 4 Carbon', date: '2026-12-20', input: 8000, cw: 0, cr: 11000, out: 1100 },
      { model: 'gemini-4-argon', label: 'Gemini 4 Argon', date: '2026-12-20', input: 7500, cw: 0, cr: 10000, out: 1000 },
      { model: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', date: '2026-11-15', input: 7000, cw: 0, cr: 9000, out: 900 },
      { model: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', date: '2026-11-15', input: 6500, cw: 0, cr: 8000, out: 800 },
      { model: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', date: '2026-11-15', input: 6000, cw: 0, cr: 7000, out: 700 },
      { model: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', date: '2026-11-15', input: 5500, cw: 0, cr: 6000, out: 600 }
    ];

    const calls = {};
    let expectedTotalTokens = 0;
    let expectedCostUSD = 0;
    let expectedCacheSavingsUSD = 0;

    modelSpecs.forEach((spec, idx) => {
      const total = spec.input + spec.cw + spec.cr + spec.out;
      const call = {
        callId: `c_many_${idx + 1}`,
        cascadeId: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
        stepIndex: 1,
        source: idx % 2 === 0 ? 'desktop' : 'cli',
        model: spec.model,
        modelLabel: spec.label,
        inputTokens: spec.input,
        cacheCreationInputTokens: spec.cw,
        cacheReadTokens: spec.cr,
        outputTokens: spec.out,
        totalTokens: total,
        date: spec.date,
        created_at: `${spec.date}T10:00:00Z`
      };
      calls[call.callId] = call;
      expectedTotalTokens += total;
      const reqCost = core.calculateRequestApiCost(call);
      assert.ok(Number.isFinite(reqCost?.costUSD) && reqCost.costUSD > 0, `model ${spec.model} must be priced`);
      expectedCostUSD += reqCost.costUSD;
      expectedCacheSavingsUSD += reqCost.cacheSavingsUSD;
    });

    fs.writeFileSync(
      path.join(agDir, 'pricing_ledger_v1.json'),
      JSON.stringify({ version: 1, calls }, null, 2)
    );

    const commonOpts = {
      period: 'all',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now: new Date('2026-12-24T12:00:00Z')
    };

    const summaryRes = await cliMonitor.queryCliUsage({ ...commonOpts, mode: 'summary' });
    const dailyRes = await cliMonitor.queryCliUsage({ ...commonOpts, mode: 'daily' });
    const monthlyRes = await cliMonitor.queryCliUsage({ ...commonOpts, mode: 'monthly' });

    assert.equal(summaryRes.ok, true);
    assert.equal(summaryRes.models.length, 12, 'queryCliUsage must retain all 12 filtered models');
    assert.equal(summaryRes.topModels.length, 10, 'topModels remains capped at 10 for backward compatibility');
    assert.equal(summaryRes.totals.totalTokens, expectedTotalTokens);

    // Screen display stays capped at top 6 models
    const screenText = cliMonitor.formatCliUsageText(summaryRes);
    const renderedModelLines = screenText.split('\n').filter((line) => line.startsWith('    - '));
    assert.equal(renderedModelLines.length, 6, 'screen display must remain capped at 6 models');

    const sumCsvTotals = (csvText) => {
      const lines = csvText.trim().split('\n').slice(1);
      const out = {
        rows: lines.length,
        inputTokens: 0,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        steps: 0,
        costUSD: 0,
        cacheSavingsUSD: 0
      };
      for (const line of lines) {
        const cols = parseCsvLine(line);
        out.inputTokens += Number(cols[3]);
        out.cacheWriteTokens += Number(cols[4]);
        out.cacheReadTokens += Number(cols[5]);
        out.outputTokens += Number(cols[6]);
        out.totalTokens += Number(cols[7]);
        out.steps += Number(cols[8]);
        out.costUSD += Number(cols[9]);
        out.cacheSavingsUSD += Number(cols[10]);
      }
      return out;
    };

    // Verify both direct formatCliUsageCsv and end-to-end CLI --csv
    const summaryCsv = cliMonitor.formatCliUsageCsv(summaryRes);
    const dailyCsv = cliMonitor.formatCliUsageCsv(dailyRes);
    const monthlyCsv = cliMonitor.formatCliUsageCsv(monthlyRes);

    const procSummary = spawnSync(process.execPath, [
      CLI_PATH, 'usage', '--csv',
      '--ag-dir', agDir, '--cli-dir', cliDir, '--state-dir', stateDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.equal(procSummary.status, 0, procSummary.stderr);

    const summaryTotals = sumCsvTotals(summaryCsv);
    const cliSummaryTotals = sumCsvTotals(procSummary.stdout);
    const dailyTotals = sumCsvTotals(dailyCsv);
    const monthlyTotals = sumCsvTotals(monthlyCsv);

    assert.equal(summaryTotals.rows, 12, 'summary CSV must emit all 12 model rows');
    assert.equal(cliSummaryTotals.rows, 12, 'CLI usage --csv must emit all 12 model rows');
    assert.equal(dailyTotals.rows, 12, 'daily CSV must emit all 12 model rows');
    assert.equal(monthlyTotals.rows, 12, 'monthly CSV must emit all 12 model rows');

    for (const [label, totals] of [
      ['summary CSV', summaryTotals],
      ['CLI summary CSV', cliSummaryTotals],
      ['daily CSV', dailyTotals],
      ['monthly CSV', monthlyTotals]
    ]) {
      assert.equal(totals.totalTokens, expectedTotalTokens, `${label} total_tokens must match`);
      assert.equal(totals.inputTokens, summaryRes.totals.inputTokens, `${label} input_tokens must match`);
      assert.equal(totals.cacheWriteTokens, summaryRes.totals.cacheCreationTokens, `${label} cache_write_tokens must match`);
      assert.equal(totals.cacheReadTokens, summaryRes.totals.cacheTokens, `${label} cache_read_tokens must match`);
      assert.equal(totals.outputTokens, summaryRes.totals.outputTokens, `${label} output_tokens must match`);
      assert.equal(totals.steps, 12, `${label} steps must match`);
      assert.ok(Math.abs(totals.costUSD - summaryRes.referenceCostUSD) < 1e-5, `${label} cost_usd (${totals.costUSD}) must match queryCliUsage referenceCostUSD (${summaryRes.referenceCostUSD})`);
      assert.ok(Math.abs(totals.cacheSavingsUSD - summaryRes.cacheSavingsUSD) < 1e-5, `${label} cache_savings_usd (${totals.cacheSavingsUSD}) must match queryCliUsage cacheSavingsUSD (${summaryRes.cacheSavingsUSD})`);
      assert.ok(Math.abs(totals.costUSD - expectedCostUSD) < 1e-3, `${label} cost_usd (${totals.costUSD}) must match expected (${expectedCostUSD})`);
      assert.ok(Math.abs(totals.cacheSavingsUSD - expectedCacheSavingsUSD) < 1e-3, `${label} cache_savings_usd (${totals.cacheSavingsUSD}) must match expected (${expectedCacheSavingsUSD})`);
    }

    assert.equal(summaryTotals.totalTokens, dailyTotals.totalTokens);
    assert.equal(summaryTotals.totalTokens, monthlyTotals.totalTokens);
    assert.ok(Math.abs(summaryTotals.costUSD - dailyTotals.costUSD) < 1e-5);
    assert.ok(Math.abs(summaryTotals.costUSD - monthlyTotals.costUSD) < 1e-5);
    assert.ok(Math.abs(summaryTotals.cacheSavingsUSD - dailyTotals.cacheSavingsUSD) < 1e-5);
    assert.ok(Math.abs(summaryTotals.cacheSavingsUSD - monthlyTotals.cacheSavingsUSD) < 1e-5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('usage accepts normalized dates, aliases and submodes with upstream flag parsing', () => {
  const { parseCliArgs, getParsedFlagValue } = require('../cli');
  const args = parseCliArgs(['--lang=en', 'usage', '--account=old', 'DAILY', '-a', 'new',
    '--since=2026-01-01', '--until', '2026-01-31', '--csv']);
  assert.equal(args.cmd, 'usage');
  assert.deepEqual(args.positionals, ['daily']);
  assert.equal(getParsedFlagValue(args, '--lang'), 'en');
  assert.equal(getParsedFlagValue(args, '--account', '-a'), 'new');
  assert.equal(getParsedFlagValue(args, '--since'), '2026-01-01');
  assert.equal(getParsedFlagValue(args, '--until'), '2026-01-31');
  assert.equal(args.booleanFlags['--csv'], true);
  assert.equal(parseCliArgs(['usage', '--since=  ']).reason, 'missing_flag_value');
});
