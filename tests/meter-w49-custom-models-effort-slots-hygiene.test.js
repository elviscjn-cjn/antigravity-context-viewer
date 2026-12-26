'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const {
  createModels,
  readConfig,
  saveConfig,
  writeConfig,
  saveQuickEffort,
  extractCustomModelBrandMeta
} = require('../lib/custom-models');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function scanJsOrdinaryComments(rawCode) {
  let code = String(rawCode || '');
  let line = 1;
  if (code.startsWith('#!')) {
    const nlIdx = code.indexOf('\n');
    if (nlIdx === -1) return [];
    code = code.slice(nlIdx + 1);
    line = 2;
  }
  const hits = [];
  const len = code.length;
  const regexPrevKeywords = new Set([
    'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
    'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield'
  ]);
  let i = 0;
  let lastTokType = 'punct';
  let lastTokVal = '';
  const tplStack = [];

  const advanceLine = (ch, nextCh) => {
    if (ch === '\r') {
      line += 1;
      return nextCh === '\n' ? 2 : 1;
    }
    if (ch === '\n') {
      line += 1;
      return 1;
    }
    return 0;
  };

  const isAllowedSpecialComment = (txt, isBlock) => {
    if (/@INSERT_|@ag-ide-exclude/.test(txt)) return true;
    if (isBlock && /Licensed under the MIT License/.test(txt)) return true;
    return false;
  };

  while (i < len) {
    if (tplStack.length > 0 && tplStack[tplStack.length - 1] === 0) {
      while (i < len) {
        const c = code[i];
        if (c === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (c === '`') {
          tplStack.pop();
          i += 1;
          lastTokType = 'val';
          lastTokVal = '`';
          break;
        }
        if (c === '$' && code[i + 1] === '{') {
          tplStack[tplStack.length - 1] = 1;
          i += 2;
          lastTokType = 'punct';
          lastTokVal = '${';
          break;
        }
        const nl = advanceLine(c, code[i + 1]);
        if (nl > 0) {
          i += nl;
          continue;
        }
        i += 1;
      }
      continue;
    }

    const ch = code[i];
    const nl = advanceLine(ch, code[i + 1]);
    if (nl > 0) {
      i += nl;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    if (ch === '\'' || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') {
          const step = advanceLine(code[i + 1], code[i + 2]);
          i += step > 0 ? (1 + step) : 2;
          continue;
        }
        if (code[i] === q) break;
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      i += 1;
      lastTokType = 'val';
      lastTokVal = q;
      continue;
    }

    if (ch === '`') {
      tplStack.push(0);
      i += 1;
      continue;
    }

    if (ch === '{' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] += 1;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '{';
      continue;
    }

    if (ch === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] -= 1;
      i += 1;
      if (tplStack[tplStack.length - 1] > 0) {
        lastTokType = 'punct';
        lastTokVal = '}';
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '/') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && code[i] !== '\n' && code[i] !== '\r') i += 1;
      const text = code.slice(start, i);
      if (!isAllowedSpecialComment(text, false)) {
        hits.push({ line: cLine, kind: 'line', preview: text.trim().slice(0, 80) });
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '*') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        const step = advanceLine(code[i], code[i + 1]);
        if (step > 0) {
          i += step;
          continue;
        }
        i += 1;
      }
      const text = code.slice(start, Math.min(len, i + 2));
      if (!isAllowedSpecialComment(text, true)) {
        hits.push({ line: cLine, kind: 'block', preview: text.slice(0, 80) });
      }
      i += 2;
      continue;
    }

    if (ch === '/') {
      const canRegex = lastTokType === 'punct'
        ? (lastTokVal !== ')' && lastTokVal !== ']' && lastTokVal !== '++' && lastTokVal !== '--')
        : (lastTokType === 'kw' && regexPrevKeywords.has(lastTokVal));
      if (canRegex) {
        let j = i + 1;
        let inCls = false;
        let valid = false;
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '[') { inCls = true; j += 1; continue; }
          if (code[j] === ']') { inCls = false; j += 1; continue; }
          if (code[j] === '/' && !inCls) {
            j += 1;
            while (j < len && /[a-z]/i.test(code[j])) j += 1;
            valid = true;
            break;
          }
          j += 1;
        }
        if (valid) {
          i = j;
          lastTokType = 'val';
          lastTokVal = 'regex';
          continue;
        }
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i += 1;
      const word = code.slice(start, i);
      lastTokType = regexPrevKeywords.has(word) ? 'kw' : 'val';
      lastTokVal = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9A-Za-z_.]/.test(code[i])) i += 1;
      lastTokType = 'val';
      lastTokVal = 'num';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      lastTokType = 'punct';
      lastTokVal = code.slice(i, i + 2);
      i += 2;
      continue;
    }

    lastTokType = 'punct';
    lastTokVal = ch;
    i += 1;
  }

  return hits;
}

test('W49-2-01: saveConfig 多档重锚、孤儿槽位修剪、多档转单档清理残留字段与转单档后稳态重锚', (t) => {
  const tmpDir = makeTempDir('acv-w49-savecfg-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'custom-models.json');

  const panelStep1 = saveConfig({
    enabled: true,
    providers: [
      {
        id: 'p_w49',
        name: 'W49 Provider',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-w49-key',
        enabled: true,
        models: [
          {
            id: 'w49-grouped-a',
            slot: 1610,
            effort: 'low',
            levels: ['low', 'medium', 'high']
          },
          {
            id: 'w49-grouped-b',
            slot: 1611,
            effort: 'medium',
            levels: ['none', 'medium', 'high', 'max']
          }
        ]
      }
    ]
  }, cfgFile);

  const diskStep1A = readConfig(cfgFile).providers[0].models[0];
  const diskStep1B = readConfig(cfgFile).providers[0].models[1];
  assert.equal(diskStep1A.baseEffort, 'low');
  assert.deepEqual(Object.keys(diskStep1A.levelSlots).sort(), ['high', 'medium']);
  const preservedHighSlotA = diskStep1A.levelSlots.high;
  assert.equal(diskStep1B.baseEffort, 'medium');
  assert.deepEqual(Object.keys(diskStep1B.levelSlots).sort(), ['high', 'max', 'none']);

  const step2Input = structuredClone(panelStep1);
  step2Input.providers[0].models[0].levels = ['medium', 'high'];
  step2Input.providers[0].models[0].effort = 'medium';
  step2Input.providers[0].models[1].levels = [];
  step2Input.providers[0].models[1].effort = 'high';
  const panelStep2 = saveConfig(step2Input, cfgFile);

  const diskStep2A = readConfig(cfgFile).providers[0].models[0];
  const diskStep2B = readConfig(cfgFile).providers[0].models[1];
  assert.equal(diskStep2A.baseEffort, 'medium');
  assert.deepEqual(Object.keys(diskStep2A.levelSlots), ['high']);
  assert.equal(diskStep2A.levelSlots.high, preservedHighSlotA);
  assert.equal('baseEffort' in diskStep2B, false);
  assert.equal('levelSlots' in diskStep2B, false);
  assert.equal('levels' in diskStep2B, false);
  assert.equal(diskStep2B.effort, 'high');

  const step3Input = structuredClone(panelStep2);
  delete step3Input.providers[0].models[0].levels;
  step3Input.providers[0].models[0].effort = 'high';
  saveConfig(step3Input, cfgFile);

  const diskStep3A = readConfig(cfgFile).providers[0].models[0];
  assert.equal('baseEffort' in diskStep3A, false);
  assert.equal('levelSlots' in diskStep3A, false);
  assert.equal(diskStep3A.effort, 'high');

  const steadySingleSlug = createModels(readConfig(cfgFile)).select({ model: 'MODEL_PLACEHOLDER_M1610' }).slug;
  saveQuickEffort(1610, 'low', cfgFile);
  saveQuickEffort(1610, 'none', cfgFile);
  const diskAfterQuickOnConverted = readConfig(cfgFile);
  assert.equal(diskAfterQuickOnConverted.providers[0].models[0].baseEffort, 'high');
  assert.equal('levelSlots' in diskAfterQuickOnConverted.providers[0].models[0], false);
  const selectedAfterQuick = createModels(diskAfterQuickOnConverted).select({ model: steadySingleSlug });
  assert.ok(selectedAfterQuick);
  assert.equal(selectedAfterQuick.slug, steadySingleSlug);
  assert.equal(selectedAfterQuick.effort, 'none');

  const legacyGroupedFile = path.join(tmpDir, 'legacy-grouped.json');
  writeConfig({
    enabled: true,
    providers: [
      {
        id: 'p_leg_grp',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-leg-grp',
        enabled: true,
        models: [
          {
            id: 'leg-grp-model',
            slot: 1630,
            effort: 'low',
            levels: ['low', 'medium', 'high'],
            levelSlots: { medium: 1629, high: 1628 }
          }
        ]
      }
    ]
  }, legacyGroupedFile);
  const initialFamily = createModels(readConfig(legacyGroupedFile)).select({ model: 'MODEL_PLACEHOLDER_M1630' }).family;
  saveConfig({
    enabled: true,
    providers: [
      {
        id: 'p_leg_grp',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        models: [
          {
            id: 'leg-grp-model',
            slot: 1630,
            effort: 'high',
            levels: ['low', 'medium', 'high']
          }
        ]
      }
    ]
  }, legacyGroupedFile);
  const savedLegacyGrp = readConfig(legacyGroupedFile).providers[0].models[0];
  assert.equal(savedLegacyGrp.baseEffort, 'low');
  assert.equal(savedLegacyGrp.levelSlots.high, 1628);
  assert.equal(savedLegacyGrp.levelSlots.medium, 1629);
  assert.equal(createModels(readConfig(legacyGroupedFile)).select({ model: initialFamily }).effort, 'high');
});

test('W49-2-02: saveQuickEffort 与 saveConfig 自愈越界/冲突脏槽位，清理单模型残留字段且优先匹配主槽模型', (t) => {
  const tmpDir = makeTempDir('acv-w49-dirty-slots-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const dirtyGroupedFile = path.join(tmpDir, 'dirty-grouped.json');
  writeConfig({
    enabled: true,
    retiredSlots: [1645],
    providers: [
      {
        id: 'p_dirty',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-dirty',
        enabled: true,
        models: [
          {
            id: 'grp-corrupt',
            slot: 1620,
            effort: 'medium',
            baseEffort: 'minimal',
            levels: ['low', 'medium', 'high', 'max'],
            levelSlots: {
              low: 1620,
              medium: 1645,
              high: 1619,
              max: 9999,
              xhigh: -3
            }
          }
        ]
      }
    ]
  }, dirtyGroupedFile);

  saveQuickEffort('1620', 'high', dirtyGroupedFile);
  const directHealedGrp = readConfig(dirtyGroupedFile).providers[0].models[0];
  assert.equal(directHealedGrp.effort, 'high');
  assert.equal(directHealedGrp.baseEffort, 'high');
  assert.deepEqual(Object.keys(directHealedGrp.levelSlots).sort(), ['low', 'max', 'medium']);
  for (const assignedSlot of Object.values(directHealedGrp.levelSlots)) {
    assert.equal(Number.isInteger(assignedSlot) && assignedSlot >= 0 && assignedSlot <= 1650, true);
    assert.notEqual(assignedSlot, 1620);
    assert.notEqual(assignedSlot, 1645);
  }
  assert.equal(new Set(Object.values(directHealedGrp.levelSlots)).size, 3);
  assert.equal(createModels(readConfig(dirtyGroupedFile)).select({ model: 'MODEL_PLACEHOLDER_M1620' }).effort, 'high');

  const dirtyGrouped2File = path.join(tmpDir, 'dirty-grouped-2.json');
  writeConfig({
    enabled: true,
    retiredSlots: [1645],
    providers: [
      {
        id: 'p_dirty2',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-dirty2',
        enabled: true,
        models: [
          {
            id: 'neighbor-owner',
            slot: 1621,
            effort: 'low',
            baseEffort: 'low',
            levelSlots: { high: 1620 }
          },
          {
            id: 'grp-target',
            slot: 1620,
            effort: 'medium',
            baseEffort: 'minimal',
            levels: ['low', 'medium', 'high', 'max'],
            levelSlots: {
              low: 1620,
              medium: 1645,
              high: 1621,
              max: 2048,
              minimal: 1618
            }
          }
        ]
      }
    ]
  }, dirtyGrouped2File);

  saveQuickEffort(1621, 'high', dirtyGrouped2File);
  const afterMainPriority = readConfig(dirtyGrouped2File).providers[0].models;
  assert.equal(afterMainPriority[0].effort, 'high');
  assert.equal('baseEffort' in afterMainPriority[0], false);
  assert.equal('levelSlots' in afterMainPriority[0], false);
  assert.equal(afterMainPriority[1].effort, 'medium');
  assert.equal(afterMainPriority[1].baseEffort, 'medium');
  assert.deepEqual(Object.keys(afterMainPriority[1].levelSlots).sort(), ['high', 'low', 'max']);
  for (const assignedSlot of Object.values(afterMainPriority[1].levelSlots)) {
    assert.equal(Number.isInteger(assignedSlot) && assignedSlot >= 0 && assignedSlot <= 1650, true);
    assert.notEqual(assignedSlot, 1620);
    assert.notEqual(assignedSlot, 1621);
    assert.notEqual(assignedSlot, 1645);
  }
  const cmHealed = createModels(readConfig(dirtyGrouped2File));
  assert.equal(cmHealed.select({ model: 'MODEL_PLACEHOLDER_M1621' }).effort, 'high');
  assert.equal(cmHealed.select({ model: 'MODEL_PLACEHOLDER_M1620' }).effort, 'medium');

  const degenerateSingleFile = path.join(tmpDir, 'degenerate-single.json');
  writeConfig({
    enabled: true,
    providers: [
      {
        id: 'p_deg',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-deg',
        enabled: true,
        models: [
          {
            id: 'deg-single',
            slot: 0,
            effort: 'low',
            baseEffort: 'low',
            levels: ['low'],
            levelSlots: { high: 1615 }
          }
        ]
      }
    ]
  }, degenerateSingleFile);

  for (const badSlot of [null, undefined, '', '   ', false, true, []]) {
    assert.throws(
      () => saveQuickEffort(badSlot, 'high', degenerateSingleFile),
      /Invalid quick effort parameters/
    );
  }
  assert.equal(readConfig(degenerateSingleFile).providers[0].models[0].effort, 'low');

  saveQuickEffort(1615, 'max', degenerateSingleFile);
  const cleanedDeg = readConfig(degenerateSingleFile).providers[0].models[0];
  assert.equal(cleanedDeg.effort, 'max');
  assert.equal('baseEffort' in cleanedDeg, false);
  assert.equal('levelSlots' in cleanedDeg, false);
  assert.equal('levels' in cleanedDeg, false);
  assert.throws(() => saveQuickEffort(1699, 'low', degenerateSingleFile), /Model slot not found/);
});

test('W49-2-03: 单槽位模型内联切至 none 与面板再保存保持 baseEffort、slug 及 supportsEffort 稳定', (t) => {
  const tmpDir = makeTempDir('acv-w49-single-anchor-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'single-anchor.json');

  const panel0 = saveConfig({
    enabled: true,
    providers: [
      {
        id: 'p_custom_relay',
        name: 'Custom Relay',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-relay',
        enabled: true,
        models: [
          { id: 'custom-reasoner-v1', label: 'Custom Reasoner', slot: 1610, effort: 'high', thinking: true },
          { id: 'custom-plain-v1', label: 'Custom Plain', slot: 1611 }
        ]
      }
    ]
  }, cfgFile);

  assert.equal(panel0.providers[0].models[0].baseEffort, 'high');
  assert.equal(panel0.providers[0].models[1].baseEffort, 'none');

  const initialCm = createModels(readConfig(cfgFile));
  const reasonerSlug = initialCm.select({ model: 'MODEL_PLACEHOLDER_M1610' }).slug;
  const plainSlug = initialCm.select({ model: 'MODEL_PLACEHOLDER_M1611' }).slug;

  saveQuickEffort(1610, 'none', cfgFile);
  const diskAtNone = readConfig(cfgFile);
  assert.equal(diskAtNone.providers[0].models[0].effort, 'none');
  assert.equal(diskAtNone.providers[0].models[0].baseEffort, 'high');
  assert.equal(diskAtNone.providers[0].models[0].thinking, false);
  assert.equal('levelSlots' in diskAtNone.providers[0].models[0], false);

  const metaAtNone = extractCustomModelBrandMeta(diskAtNone);
  const reasonerMeta = metaAtNone.find((m) => m.slot === 1610);
  assert.ok(reasonerMeta);
  assert.equal(reasonerMeta.effort, 'none');
  assert.equal(reasonerMeta.supportsEffort, true);

  const cmAtNone = createModels(diskAtNone);
  assert.equal(cmAtNone.select({ model: reasonerSlug }).effort, 'none');
  assert.equal(cmAtNone.select({ model: reasonerSlug }).thinking, false);

  const panelAfterRestore = saveQuickEffort(1610, 'medium', cfgFile);
  panelAfterRestore.providers[0].models[0].label = 'Custom Reasoner Pro';
  panelAfterRestore.providers[0].models[0].effort = 'max';
  saveConfig(panelAfterRestore, cfgFile);

  const diskFinal = readConfig(cfgFile);
  assert.equal(diskFinal.providers[0].models[0].baseEffort, 'high');
  assert.equal(diskFinal.providers[0].models[0].effort, 'max');
  assert.equal(diskFinal.providers[0].models[0].thinking, true);
  assert.equal('levelSlots' in diskFinal.providers[0].models[0], false);

  const cmFinal = createModels(diskFinal);
  assert.equal(cmFinal.select({ model: reasonerSlug }).slug, reasonerSlug);
  assert.equal(cmFinal.select({ model: reasonerSlug }).effort, 'max');
  assert.equal(cmFinal.select({ model: plainSlug }).slug, plainSlug);
});

test('W49-2-04: lib/custom-models.js 与本测试文件的词法级 JS 普通注释数严格等于 0', () => {
  const sampleLine = ['const x = 1; ', '/', '/ trailing'].join('');
  const sampleBlock = ['const y = ', '/', '* mid *', '/ 2;'].join('');
  const sampleClean = 'const u = "https://example.org/a/*b*/"; const re = /^cv-[a-f0-9]{20}$/i;';
  assert.equal(scanJsOrdinaryComments(sampleLine).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleBlock).length, 1);
  assert.equal(scanJsOrdinaryComments(sampleClean).length, 0);

  for (const rel of [
    'lib/custom-models.js',
    'tests/meter-w49-custom-models-effort-slots-hygiene.test.js'
  ]) {
    const abs = path.join(ROOT_DIR, rel);
    const content = fs.readFileSync(abs, 'utf8');
    const comments = scanJsOrdinaryComments(content);
    assert.deepEqual(comments, [], `${rel} ordinary JS comment count must equal 0`);
  }
});
