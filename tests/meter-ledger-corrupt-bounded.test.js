'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPricingLedger, savePricingLedger } = require('../lib/meter-collector.js');

const ledger154TmpDirs = new Set();
process.once('exit', () => {
  for (const dir of ledger154TmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
  }
  ledger154TmpDirs.clear();
});
function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-ledger154-'));
  ledger154TmpDirs.add(dir);
  return dir;
}
const corruptFiles = (d) => fs.readdirSync(d).filter((n) => n.includes('.corrupt.'));

test('#154 主备双损坏：50 次轮询只留 1 份隔离副本，原文件与备份不被覆盖', () => {
  const dir = tmpDir();
  const main = path.join(dir, 'pricing_ledger_v1.json');
  const bak = path.join(dir, 'pricing_ledger_v1.bak.json');
  fs.writeFileSync(main, '{"calls": {"a":');
  fs.writeFileSync(bak, '{"calls": {"b":');
  for (let i = 0; i < 50; i++) {
    const l = loadPricingLedger(dir);
    assert.equal(l.__corrupted, true);
    assert.equal(savePricingLedger(l, dir).ok, false);
  }
  assert.equal(corruptFiles(dir).length, 1);
  assert.equal(fs.readFileSync(main, 'utf8'), '{"calls": {"a":');
  assert.equal(fs.readFileSync(bak, 'utf8'), '{"calls": {"b":');
});

test('#154 不同损坏内容的隔离副本受份数上限约束', () => {
  const dir = tmpDir();
  const main = path.join(dir, 'pricing_ledger_v1.json');
  for (let i = 0; i < 8; i++) {
    fs.writeFileSync(main, `{"calls": {"x${i}":`);
    loadPricingLedger(dir);
  }
  assert.ok(corruptFiles(dir).length <= 3);
});

test('#154 好备份可恢复，且重启（清缓存）后行为一致', () => {
  const dir = tmpDir();
  const main = path.join(dir, 'pricing_ledger_v1.json');
  const bak = path.join(dir, 'pricing_ledger_v1.bak.json');
  fs.writeFileSync(bak, JSON.stringify({ version: '1.0.0', calls: { ok1: { totalTokens: 5 } } }));
  fs.writeFileSync(main, 'garbage');
  for (let i = 0; i < 10; i++) {
    const l = loadPricingLedger(dir);
    assert.ok(l.calls.ok1);
    assert.ok(!l.__corrupted);
  }
  assert.equal(corruptFiles(dir).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(bak, 'utf8')).calls.ok1.totalTokens, 5);
});
