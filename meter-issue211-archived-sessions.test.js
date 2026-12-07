'use strict';
// Issue #211: manually archived sessions must be detected via
// annotations/<conversation_id>.pbtxt (archived:true), because the host
// leaves killed=0 in conversation_summaries.db after a manual archive.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadConversationSummariesIndex } = require('./meter-collector');

function buildFixture(t) {
  let DatabaseSync = null;
  try { DatabaseSync = require('node:sqlite').DatabaseSync; } catch { }
  if (!DatabaseSync) {
    t.skip('node:sqlite unavailable in current Node runtime');
    return null;
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue211-'));
  t.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { } });
  const agDir = path.join(tmpRoot, 'ag');
  fs.mkdirSync(agDir, { recursive: true });
  const dbPath = path.join(agDir, 'conversation_summaries.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER)');
    const insert = db.prepare('INSERT INTO conversation_summaries (conversation_id, title, preview, workspace_uris, project_id, step_count, status, killed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    // killed=0 + annotations archived:true -> archived
    insert.run('sess-manual', 'Manual archived', '', '', '', 3, '', 0);
    // killed=1 -> archived (existing behaviour)
    insert.run('sess-killed', 'Killed', '', '', '', 1, '', 1);
    // killed=0, no annotation file -> not archived
    insert.run('sess-active', 'Active', '', '', '', 2, '', 0);
    // killed=0 + annotations archived:false -> not archived
    insert.run('sess-explicit-false', 'Explicit false', '', '', '', 1, '', 0);
    // killed=0 + annotation filename in different case -> archived
    insert.run('sess-upper', 'Upper case file', '', '', '', 1, '', 0);
  } finally {
    db.close();
  }
  const annDir = path.join(agDir, 'annotations');
  fs.mkdirSync(annDir, { recursive: true });
  fs.writeFileSync(path.join(annDir, 'sess-manual.pbtxt'), 'conversation_id: "sess-manual"\narchived: true\n', 'utf8');
  fs.writeFileSync(path.join(annDir, 'sess-explicit-false.pbtxt'), 'archived: false\n', 'utf8');
  fs.writeFileSync(path.join(annDir, 'SESS-UPPER.pbtxt'), 'archived:true\n', 'utf8');
  // Annotation for a conversation id absent from the DB must be ignored, not crash.
  fs.writeFileSync(path.join(annDir, 'sess-unknown.pbtxt'), 'archived: true\n', 'utf8');
  // Non-pbtxt files must be ignored.
  fs.writeFileSync(path.join(annDir, 'notes.txt'), 'archived: true\n', 'utf8');
  return { agDir, annDir };
}

test('Issue #211: manual archive via annotations/*.pbtxt is detected (killed stays 0)', (t) => {
  const fx = buildFixture(t);
  if (!fx) return;
  const idx = loadConversationSummariesIndex([fx.agDir]);
  assert.equal(idx.get('sess-manual')?.archived, true, 'killed=0 + annotations archived:true must be archived');
  assert.equal(idx.get('sess-killed')?.archived, true, 'killed=1 stays archived');
  assert.equal(idx.get('sess-active')?.archived, false, 'no annotation must stay unarchived');
  assert.equal(idx.get('sess-explicit-false')?.archived, false, 'annotations archived:false must stay unarchived');
  assert.equal(idx.get('sess-upper')?.archived, true, 'annotation filename case must not matter');
  assert.equal(idx.has('sess-unknown'), false, 'annotation without a DB row must not create an index entry');
});

test('Issue #211: archive applied after first load is picked up (annotations are not cached)', (t) => {
  const fx = buildFixture(t);
  if (!fx) return;
  const first = loadConversationSummariesIndex([fx.agDir]);
  assert.equal(first.get('sess-active')?.archived, false, 'active session unarchived on first load');
  fs.writeFileSync(path.join(fx.annDir, 'sess-active.pbtxt'), 'archived: true\n', 'utf8');
  const second = loadConversationSummariesIndex([fx.agDir]);
  assert.equal(second.get('sess-active')?.archived, true, 'archiving after first load must be visible on next load');
});

test('Issue #211: missing annotations directory is safe (killed-only behaviour)', (t) => {
  let DatabaseSync = null;
  try { DatabaseSync = require('node:sqlite').DatabaseSync; } catch { }
  if (!DatabaseSync) {
    t.skip('node:sqlite unavailable in current Node runtime');
    return;
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue211-noann-'));
  t.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { } });
  const agDir = path.join(tmpRoot, 'ag');
  fs.mkdirSync(agDir, { recursive: true });
  const db = new DatabaseSync(path.join(agDir, 'conversation_summaries.db'));
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER)');
    db.prepare('INSERT INTO conversation_summaries (conversation_id, title, preview, workspace_uris, project_id, step_count, status, killed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('sess-only', 'Only', '', '', '', 1, '', 0);
  } finally {
    db.close();
  }
  const idx = loadConversationSummariesIndex([agDir]);
  assert.equal(idx.get('sess-only')?.archived, false, 'without annotations dir the killed flag still decides');
});
