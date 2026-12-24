'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const companion = require('../lib/meter-cli-companion');

test('isNonInteractiveCliInvocation identifies T3 ACP, MCP, version/help flags, and headless non-TTY pipes', () => {
  const ttyOut = { isTTY: true, write() {} };
  const headlessOut = { isTTY: false, write() {} };

  assert.equal(
    companion.isNonInteractiveCliInvocation(
      ['acp', '--gemini-dir', 'C:\\Users\\demo\\.t3\\userdata\\providers\\antigravity\\abc'],
      { stdout: ttyOut, stderr: ttyOut }
    ),
    true
  );
  assert.equal(
    companion.isNonInteractiveCliInvocation(
      ['--model', 'gemini-4-neon', 'acp', '--gemini-dir', '/tmp/x'],
      { stdout: ttyOut, stderr: ttyOut }
    ),
    true
  );
  assert.equal(
    companion.isNonInteractiveCliInvocation(['--version'], { stdout: ttyOut, stderr: ttyOut }),
    true
  );
  assert.equal(
    companion.isNonInteractiveCliInvocation([], { stdout: headlessOut, stderr: headlessOut }),
    true
  );
  assert.equal(
    companion.isNonInteractiveCliInvocation(['--model', 'gemini-4-neon'], { stdout: ttyOut, stderr: headlessOut }),
    false
  );
});

test('runCompanion wrapper enters zero-poll passive passthrough for acp without spawning cmd.exe or scanning brain dirs', () => {
  const writes = [];
  const fakeStdout = { isTTY: false, write(chunk) { writes.push(String(chunk)); } };
  const fakeStderr = { isTTY: false, write(chunk) { writes.push(String(chunk)); } };
  let spawned = null;

  const res = companion.runCompanion({
    runTarget: 'D:\\agy\\bin\\agy.exe',
    runArgs: ['acp', '--gemini-dir', 'C:\\tmp\\provider'],
    stdout: fakeStdout,
    stderr: fakeStderr,
    noProcessExit: true,
    _spawn(cmd, args, opts) {
      const child = new EventEmitter();
      child.pid = 999991;
      child.kill = () => {};
      spawned = { cmd, args, opts, child };
      return child;
    }
  });

  assert.equal(res.passivePassthrough, true);
  assert.ok(spawned);
  assert.equal(spawned.opts.windowsHide, true);
  assert.equal(writes.length, 0);
  res.tick();
  assert.equal(writes.length, 0);
  spawned.child.emit('exit', 0, null);
  res.stop();
});

test('setTerminalTitle emits OSC sequence only on TTY streams and never spawns cmd.exe on headless streams', () => {
  const headlessWrites = [];
  companion.setTerminalTitle('Hello Headless', {
    stdout: { isTTY: false, write(s) { headlessWrites.push(s); } },
    stderr: { isTTY: false, write(s) { headlessWrites.push(s); } }
  });
  assert.equal(headlessWrites.length, 0);

  const ttyWrites = [];
  companion.setTerminalTitle('Hello TTY', {
    stdout: { isTTY: true, write(s) { ttyWrites.push(s); } },
    stderr: { isTTY: false, write() {} }
  });
  assert.equal(ttyWrites.length, 1);
  assert.ok(ttyWrites[0].includes('Hello TTY'));
});
