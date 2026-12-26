'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync, spawnSync } = require('node:child_process');

const core = require('../lib/meter-core');
const modulesCfg = require('../lib/modules-config');
const rehydrate = require('../lib/meter-rehydrate');
const { ensureLiveBridgeIfNeeded } = require('../cli');

function createTmpIsolatedEnv(prefix = 'ag-rehydrate-test-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const stateDir = path.join(root, 'state');
  const configDir = path.join(root, 'gemini-config');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  return {
    root,
    stateDir,
    configDir,
    cleanup() {
      try {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {}
    }
  };
}

function createRendererHarness() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();

  const makeElement = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      innerHTML: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(c) {
          attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c).join(' '));
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        if (!listeners.get(el).has(type)) listeners.get(el).set(type, []);
        listeners.get(el).get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(el)?.get(type);
        if (list) {
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        }
      },
      trigger(type, ev = {}) {
        for (const fn of (listeners.get(el)?.get(type) || [])) fn(ev);
      },
      click() { this.trigger('click'); },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), el);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (child) {
          child.parentElement = el;
          el.children.push(child);
        }
      },
      remove() {},
      replaceChildren() { el.children = []; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 100, top: 100, width: 10, height: 10, right: 110, bottom: 110 }; }
    };
    return el;
  };

  const host = makeElement();
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    querySelectorAll() { return []; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    }
  });

  let first = true;
  const timers = [];
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      createElement: () => {
        if (first) {
          first = false;
          return host;
        }
        return makeElement();
      },
      getElementById: id => docElements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { appendChild() {} },
      body: { appendChild() {}, removeChild() {} },
      addEventListener() {},
      removeEventListener() {},
      hidden: false
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test' },
      contextMeterAPI: {
        scan: () => new Promise(() => {}),
        getSettings: async () => ({ ok: true, panelLanguage: 'zh-CN' }),
        saveSettings: async () => ({ ok: true })
      }
    },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout(cb, ms, ...args) {
      const id = setTimeout(cb, ms, ...args);
      id.unref?.();
      return id;
    },
    clearTimeout,
    setInterval(cb) { timers.push(cb); return timers.length; },
    clearInterval() {},
    fetch: () => new Promise(() => {})
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return {
    sandbox,
    elements,
    api: sandbox.__AGContextMeter,
    flush: () => new Promise(resolve => setTimeout(resolve, 25))
  };
}

test('1. MIT 独立实现脚本头部、LF 换行、py_compile、BOM 快路径、检查点注入去重、符号链接防护与敏感文件过滤验证', (t) => {
  const legacyDocPath = path.join(__dirname, '..', 'rehydrate', 'AGY-rehydrate-slim-lts-release-v2.md');
  const readmePath = path.join(__dirname, '..', 'rehydrate', 'README.md');
  const scriptPath = path.join(__dirname, '..', 'rehydrate', 'rehydrate_after_compact.py');
  assert.equal(fs.existsSync(legacyDocPath), false, '旧版发布文档必须已移除');
  assert.equal(fs.existsSync(readmePath), true);
  assert.equal(fs.existsSync(scriptPath), true);

  const readmeText = fs.readFileSync(readmePath, 'utf8');
  assert.equal(readmeText.includes('\r\n'), false, 'rehydrate/README.md 应保持纯 LF 换行');
  assert.match(readmeText, /MIT/);
  assert.match(readmeText, /fork_lineage\.json/);

  const scriptText = fs.readFileSync(scriptPath, 'utf8');
  assert.equal(scriptText.includes('\r\n'), false, 'Python 脚本应保持纯 LF 换行');
  assert.equal(scriptText.endsWith('\n'), true);
  assert.ok(
    scriptText.startsWith('#!/usr/bin/env python3\n# SPDX-License-Identifier: MIT\n'),
    'Python 脚本必须以 #!/usr/bin/env python3 与 # SPDX-License-Identifier: MIT 开头'
  );

  rehydrate.clearPythonProbeCache();
  const py = rehydrate.resolvePython310();
  if (!py.ok) {
    t.skip('本机未安装 Python 3.10+，跳过 py_compile 与运行时契约测试');
    return;
  }

  execFileSync(py.executable, ['-m', 'py_compile', scriptPath], { stdio: 'pipe', windowsHide: true });

  for (const rawIn of ['{}', '\ufeff{}']) {
    const fastOut = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: rawIn,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(fastOut.trim(), '{}', `空负载应快速返回 {}: ${JSON.stringify(rawIn)}`);
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rh-py-contract-'));
  try {
    const wsDir = path.join(tmpRoot, 'workspace');
    fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
    const appJs = path.join(wsDir, 'src', 'app.js');
    const skillMd = path.join(wsDir, 'SKILL.md');
    const settingsIni = path.join(wsDir, 'settings.ini');
    const exit0Txt = path.join(wsDir, 'exit0_ok.txt');
    const failedTxt = path.join(wsDir, 'failed_read.txt');
    const exit2Txt = path.join(wsDir, 'exit2_fail.txt');
    const badPpk = path.join(wsDir, 'deploy.ppk');
    const badP8 = path.join(wsDir, 'AuthKey_ABC.p8');
    const badGpg = path.join(wsDir, 'vault.gpg');
    const badToken = path.join(wsDir, 'token.json');
    const badProdEnv = path.join(wsDir, 'prod.env');
    const badSvcAcct = path.join(wsDir, 'gcp-service-account.json');
    const badVaultTok = path.join(wsDir, '.vault-token');

    fs.writeFileSync(
      appJs,
      [
        'export const featureX = true;',
        'const token = getToken();',
        'const password = req.body.password;',
        'this.password = user.password;',
        'login(password=user_password);',
        'const apiKey = "super_secret_literal_99";',
        'OPENAI_API_KEY=env_secret_value_88',
        ''
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(skillMd, '# Skill Spec\nFollow clean architecture.\n', 'utf8');
    fs.writeFileSync(
      settingsIni,
      '[database]\nhost=127.0.0.1\npassword=s3cr3t_ini_pw\ndb.password = P@ss#9876\napi_key: yaml_unquoted_key_77\n',
      'utf8'
    );
    fs.writeFileSync(exit0Txt, 'Workspace read note ok. Exit 0 result should be restored.\n', 'utf8');
    fs.writeFileSync(failedTxt, 'SHOULD_NOT_RESTORE_FAILED_TOOL_CALL\n', 'utf8');
    fs.writeFileSync(exit2Txt, 'SHOULD_NOT_RESTORE_NONZERO_EXIT_CALL\n', 'utf8');
    fs.writeFileSync(badPpk, 'PPK_SECRET_PAYLOAD_DO_NOT_LEAK\n', 'utf8');
    fs.writeFileSync(badP8, 'P8_SECRET_PAYLOAD_DO_NOT_LEAK\n', 'utf8');
    fs.writeFileSync(badGpg, 'GPG_SECRET_PAYLOAD_DO_NOT_LEAK\n', 'utf8');
    fs.writeFileSync(badToken, '{"token_marker":"TOKEN_JSON_DO_NOT_LEAK"}\n', 'utf8');
    fs.writeFileSync(badProdEnv, 'PROD_ENV_SECRET_DO_NOT_LEAK\n', 'utf8');
    fs.writeFileSync(badSvcAcct, '{"private":"SVC_ACCT_DO_NOT_LEAK"}\n', 'utf8');
    fs.writeFileSync(badVaultTok, 'VAULT_TOKEN_DO_NOT_LEAK\n', 'utf8');

    const cid = '11111111-2222-3333-4444-555555555555';
    const logsDir = path.join(tmpRoot, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const tPath = path.join(logsDir, 'transcript.jsonl');
    const fullPath = path.join(logsDir, 'transcript_full.jsonl');

    const tsHdr = 'Created At: 2026-11-17T08:00:03+08:00\nCompleted At: 2026-11-17T08:00:04+08:00\n';
    const records = [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', created_at: '2026-11-17T08:00:01Z', content: '<USER_REQUEST>Build feature X safely</USER_REQUEST>' },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-11-17T08:00:02Z',
        content: 'Updating src/app.js and inspecting docs.',
        tool_calls: [
          { name: 'run_command', args: { CommandLine: 'git status', toolSummary: 'Check git status' } },
          { name: 'edit_file', args: { Path: appJs } },
          { name: 'read_file', args: { Path: skillMd } },
          { name: 'read_file', args: { Path: settingsIni } },
          { name: 'read_file', args: { Path: exit0Txt } },
          { name: 'read_file', args: { Path: failedTxt } },
          { name: 'read_file', args: { Path: exit2Txt } },
          { name: 'read_file', args: { Path: badPpk } },
          { name: 'read_file', args: { Path: badP8 } },
          { name: 'read_file', args: { Path: badGpg } },
          { name: 'read_file', args: { Path: badToken } },
          { name: 'read_file', args: { Path: badProdEnv } },
          { name: 'read_file', args: { Path: badSvcAcct } },
          { name: 'read_file', args: { Path: badVaultTok } }
        ]
      },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Command exited with code 0.\n` },
      { step_index: 4, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Made 1 replacement in ${appJs}\n` },
      { step_index: 5, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-2 of 2\n` },
      { step_index: 6, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-4 of 4\n` },
      { step_index: 7, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Command exited with code 0.\n` },
      { step_index: 8, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Error: ENOENT: failed to read ${failedTxt}\n` },
      { step_index: 9, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Command exited with code 2.\n` },
      { step_index: 10, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 11, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 12, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 13, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 14, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 15, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 16, type: 'GENERIC', status: 'DONE', content: `${tsHdr}Showing lines 1-1 of 1\n` },
      { step_index: 17, type: 'CHECKPOINT', status: 'DONE', created_at: '2026-11-17T08:01:00Z', content: 'Summary' }
    ];
    const jsonl = records.map(r => JSON.stringify(r)).join('\n') + '\n';
    fs.writeFileSync(tPath, jsonl, 'utf8');
    fs.writeFileSync(fullPath, jsonl, 'utf8');

    const payload = JSON.stringify({
      transcriptPath: tPath,
      workspacePaths: [wsDir],
      conversationId: cid
    });

    const out1Raw = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: payload,
      encoding: 'utf8',
      windowsHide: true
    });
    const out1 = JSON.parse(out1Raw.trim());
    assert.equal(Array.isArray(out1.injectSteps), true, '新检查点首次调用必须返回 injectSteps');
    assert.equal(out1.injectSteps.length, 1);
    const msg = out1.injectSteps[0]?.systemMessage?.systemMessage || '';
    assert.ok(msg.startsWith('[POST-COMPACT REHYDRATION v1 | checkpoint=17 |'));
    assert.ok(Buffer.byteLength(msg, 'utf8') <= 14000, '默认瘦身回注 UTF-8 字节数不得超过 14000');
    assert.match(msg, /Build feature X safely/);
    assert.match(msg, /## 3\. Active Plans, Skills & Spec Pointers/);
    assert.match(msg, /## 4\. Active Workspace File Pointers/);
    assert.match(msg, /src\/app\.js/);
    assert.match(msg, /SKILL\.md/);
    assert.match(msg, /settings\.ini/);
    assert.match(msg, /exit0_ok\.txt/);
    assert.equal(msg.includes('export const featureX = true;'), false, '默认 pointers 模式不应内联原始源码正文');

    const sec4Pointers = msg.split('## 4. Active Workspace File Pointers')[1] || '';
    assert.equal(sec4Pointers.includes('exit0_ok.txt'), true, '退出码 0 的结果不应被误判失败');
    assert.equal(sec4Pointers.includes('failed_read.txt'), false, '报错的工具调用目标文件不得出现在第 4 节指针中');
    assert.equal(sec4Pointers.includes('exit2_fail.txt'), false, '非零退出码的工具调用目标文件不得出现在第 4 节指针中');
    for (const excludedName of ['deploy.ppk', 'AuthKey_ABC.p8', 'vault.gpg', 'token.json', 'prod.env', 'gcp-service-account.json', '.vault-token']) {
      assert.equal(sec4Pointers.includes(excludedName), false, `敏感文件不得出现在第 4 节指针中: ${excludedName}`);
    }

    // Opt-in full file body restoration mode must preserve every redaction & sensitive-file security invariant
    const cidFull = '11111111-2222-3333-4444-666666666666';
    const logsDirFull = path.join(tmpRoot, 'brain', cidFull, '.system_generated', 'logs');
    fs.mkdirSync(logsDirFull, { recursive: true });
    const tPathFull = path.join(logsDirFull, 'transcript.jsonl');
    const fullPathFull = path.join(logsDirFull, 'transcript_full.jsonl');
    fs.writeFileSync(tPathFull, jsonl, 'utf8');
    fs.writeFileSync(fullPathFull, jsonl, 'utf8');

    const outFullRaw = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: JSON.stringify({ transcriptPath: tPathFull, workspacePaths: [wsDir], conversationId: cidFull }),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, AGY_REHYDRATE_RESTORE_FILES: 'full', AGY_REHYDRATE_MAX_BYTES: '45000' }
    });
    const outFull = JSON.parse(outFullRaw.trim());
    assert.equal(Array.isArray(outFull.injectSteps), true);
    const fullMsg = outFull.injectSteps[0]?.systemMessage?.systemMessage || '';
    assert.ok(Buffer.byteLength(fullMsg, 'utf8') <= 45000, 'full 模式回注 UTF-8 字节数不得超过配置上限');
    assert.match(fullMsg, /## 3\. Restored Active Skills & Spec Docs/);
    assert.match(fullMsg, /## 4\. Restored Active Workspace Files/);
    assert.equal(fullMsg.includes('const token = getToken();'), true, '普通代码 token = getToken() 不得被误脱敏破坏');
    assert.equal(fullMsg.includes('const password = req.body.password;'), true, '普通属性读取不得被误脱敏破坏');
    assert.equal(fullMsg.includes('this.password = user.password;'), true, '属性赋值不得被误脱敏破坏');
    assert.equal(fullMsg.includes('login(password=user_password);'), true, '关键字参数变量名不得被误脱敏破坏');
    assert.equal(fullMsg.includes('password=[REDACTED]'), true, 'settings.ini 中无引号 password=... 必须被遮蔽');
    assert.equal(fullMsg.includes('super_secret_literal_99'), false, '引号包裹的密钥字面量必须被脱敏');
    assert.equal(fullMsg.includes('env_secret_value_88'), false, '环境变量格式密钥赋值必须被脱敏');
    assert.equal(fullMsg.includes('s3cr3t_ini_pw'), false, 'INI 无引号 password=... 值不得泄露');
    assert.equal(fullMsg.includes('P@ss#9876'), false, 'INI/Properties 带点号键值密码不得泄露');
    assert.equal(fullMsg.includes('yaml_unquoted_key_77'), false, 'YAML 无引号 api_key: ... 值不得泄露');

    const sec4 = fullMsg.split('## 4. Restored Active Workspace Files')[1] || '';

    assert.equal(sec4.includes('exit0_ok.txt'), true, '退出码 0 的结果不应被误判失败');
    assert.equal(sec4.includes('failed_read.txt'), false, '报错的工具调用目标文件不得被恢复进第 4 节');
    assert.equal(sec4.includes('exit2_fail.txt'), false, '非零退出码的工具调用目标文件不得被恢复进第 4 节');
    assert.equal(fullMsg.includes('### failed_read.txt'), false, '报错的工具调用文件标题不得出现');
    assert.equal(fullMsg.includes('### exit2_fail.txt'), false, '非零退出码文件标题不得出现');
    assert.equal(fullMsg.includes('SHOULD_NOT_RESTORE_FAILED_TOOL_CALL'), false);
    assert.equal(fullMsg.includes('SHOULD_NOT_RESTORE_NONZERO_EXIT_CALL'), false);

    for (const excludedName of ['deploy.ppk', 'AuthKey_ABC.p8', 'vault.gpg', 'token.json', 'prod.env', 'gcp-service-account.json', '.vault-token']) {
      assert.equal(sec4.includes(excludedName), false, `敏感文件不得被恢复进工作区文件段落: ${excludedName}`);
      assert.equal(fullMsg.includes(`### ${excludedName}`), false, `敏感文件标题不得出现在回注结果中: ${excludedName}`);
    }
    for (const forbidden of [
      'PPK_SECRET_PAYLOAD_DO_NOT_LEAK',
      'P8_SECRET_PAYLOAD_DO_NOT_LEAK',
      'GPG_SECRET_PAYLOAD_DO_NOT_LEAK',
      'TOKEN_JSON_DO_NOT_LEAK',
      'PROD_ENV_SECRET_DO_NOT_LEAK',
      'SVC_ACCT_DO_NOT_LEAK',
      'VAULT_TOKEN_DO_NOT_LEAK'
    ]) {
      assert.equal(fullMsg.includes(forbidden), false, `敏感文件内容不得出现在回注结果中: ${forbidden}`);
    }

    const out2Raw = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: payload,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(out2Raw.trim(), '{}', '同一检查点二次调用必须去重返回 {}');

    const stateFile1 = path.join(logsDir, 'rehydrate_state.json');
    const savedState1 = JSON.parse(fs.readFileSync(stateFile1, 'utf8'));
    const savedDoneTok = savedState1.done_cp_token;
    assert.ok(typeof savedDoneTok === 'string' && savedDoneTok.startsWith('17:'));
    assert.equal(savedState1.in_progress_cp_token, undefined, '正常完成后应清除 in_progress_cp_token');

    fs.writeFileSync(stateFile1, JSON.stringify({ in_progress_cp_token: savedDoneTok }) + '\n', 'utf8');
    const outKilledRaw = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: payload,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(outKilledRaw.trim(), '{}', '命中 in_progress_cp_token 时下一轮必须直接降级返回 {}');
    const recoveredState = JSON.parse(fs.readFileSync(stateFile1, 'utf8'));
    assert.equal(recoveredState.done_cp_token, savedDoneTok);
    assert.equal(recoveredState.in_progress_cp_token, undefined);

    const cid2 = '22222222-3333-4444-5555-666666666666';
    const logsDir2 = path.join(tmpRoot, 'brain', cid2, '.system_generated', 'logs');
    fs.mkdirSync(logsDir2, { recursive: true });
    const tPath2 = path.join(logsDir2, 'transcript.jsonl');
    const fullPath2 = path.join(logsDir2, 'transcript_full.jsonl');
    const statePath2 = path.join(logsDir2, 'rehydrate_state.json');
    fs.writeFileSync(tPath2, jsonl, 'utf8');
    fs.writeFileSync(fullPath2, jsonl, 'utf8');

    const victimFile = path.join(tmpRoot, 'victim_target.json');
    const victimOriginal = '{"sentinel":"DO_NOT_OVERWRITE"}\n';
    fs.writeFileSync(victimFile, victimOriginal, 'utf8');

    let fileSymlinkCreated = false;
    try {
      fs.symlinkSync(victimFile, statePath2, 'file');
      fileSymlinkCreated = true;
    } catch {}

    if (fileSymlinkCreated) {
      execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
        input: JSON.stringify({ transcriptPath: tPath2, workspacePaths: [wsDir], conversationId: cid2 }),
        encoding: 'utf8',
        windowsHide: true
      });
      assert.equal(fs.readFileSync(victimFile, 'utf8'), victimOriginal, '符号链接指向的目标文件绝不能被覆写');
    } else {
      const junctionTargetDir = path.join(tmpRoot, 'junction-target-dir');
      fs.mkdirSync(junctionTargetDir, { recursive: true });
      fs.symlinkSync(junctionTargetDir, statePath2, 'junction');
      execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
        input: JSON.stringify({ transcriptPath: tPath2, workspacePaths: [wsDir], conversationId: cid2 }),
        encoding: 'utf8',
        windowsHide: true
      });
      assert.deepEqual(fs.readdirSync(junctionTargetDir), [], '联接目录内不得产生任何临时文件');
      fs.rmSync(statePath2, { recursive: true, force: true });

      fs.copyFileSync(victimFile, statePath2);
      const pySymCheck = [
        'import importlib.util, pathlib, sys',
        'from unittest import mock',
        'spec = importlib.util.spec_from_file_location("rh", sys.argv[1])',
        'mod = importlib.util.module_from_spec(spec)',
        'spec.loader.exec_module(mod)',
        'sp = pathlib.Path(sys.argv[2])',
        'orig = pathlib.Path.is_symlink',
        'with mock.patch.object(pathlib.Path, "is_symlink", lambda self: True if str(self) == str(sp) else orig(self)):',
        '    ok = mod._save_state(sp, {"done_cp_token": "99:deadbeefcafe"})',
        '    assert ok is False, "expected _save_state to refuse symlink"'
      ].join('\n');
      execFileSync(py.executable, ['-X', 'utf8', '-c', pySymCheck, scriptPath, statePath2], {
        encoding: 'utf8',
        windowsHide: true
      });
      assert.equal(fs.readFileSync(statePath2, 'utf8'), victimOriginal, '被判定为符号链接的目标文件绝不能被覆写');
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('2. 隔离环境完整生命周期与共存 Hook (herdr) 绝对保留验证', () => {
  const env = createTmpIsolatedEnv();
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;

  try {
    const hooksDir = path.join(env.configDir, 'hooks');
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const siblingScriptPath = path.join(hooksDir, 'herdr-agent-state.ps1');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(siblingScriptPath, '# preserve me\n', 'utf8');

    const initialHooks = {
      herdr: {
        PreInvocation: [
          { type: 'command', command: 'powershell -File herdr-agent-state.ps1', timeout: 10 }
        ]
      }
    };
    fs.writeFileSync(hooksJsonPath, JSON.stringify(initialHooks, null, 2) + '\n', 'utf8');

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };

    assert.equal(modulesCfg.DEFAULT_CONFIG.modules.rehydrate.enabled, false);
    const st0 = rehydrate.getRehydrateStatus(opts);
    assert.equal(st0.status, 'not_installed');
    assert.deepEqual(st0.otherHookNames, ['herdr']);

    const applyRes1 = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes1.ok, true);
    assert.equal(applyRes1.changed, true);
    assert.equal(applyRes1.status.status, 'enabled');
    assert.equal(applyRes1.status.scriptInstalled, true);
    assert.equal(applyRes1.status.scriptMatchesBundled, true);
    assert.deepEqual(applyRes1.status.otherHookNames, ['herdr']);

    const afterApplyHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(afterApplyHooks.herdr, initialHooks.herdr, '启用回水不得修改已有 herdr Hook');
    assert.equal(afterApplyHooks['post-compact-rehydrate'].enabled, true);

    const applyRes2 = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes2.ok, true);
    assert.equal(applyRes2.changed, false);

    const disRes = rehydrate.disableRehydrate(opts);
    assert.equal(disRes.ok, true);
    assert.equal(disRes.changed, true);
    assert.equal(disRes.status.status, 'disabled');
    assert.equal(fs.existsSync(disRes.status.deployedScriptPath), true);
    const afterDisHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(afterDisHooks.herdr, initialHooks.herdr);
    assert.equal(afterDisHooks['post-compact-rehydrate'].enabled, false);

    const applyRes3 = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes3.ok, true);
    assert.equal(applyRes3.status.status, 'enabled');

    const remRes = rehydrate.restoreRehydrate(opts);
    assert.equal(remRes.ok, true);
    assert.equal(remRes.changed, true);
    assert.equal(remRes.status.status, 'not_installed');
    assert.equal(fs.existsSync(remRes.status.deployedScriptPath), false);
    assert.equal(fs.existsSync(siblingScriptPath), true, '同级脚本必须完好保留');
    const afterRemHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(afterRemHooks, initialHooks, '移除后 hooks.json 必须精确还原为仅含 herdr');
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('3. 异常防护：损坏 hooks.json fail-closed、Python 版本不足、自定义脚本备份与带空格路径命令拼装', () => {
  const env = createTmpIsolatedEnv('ag space & (x86) test-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;

  try {
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const brokenContent = '{ "herdr": invalid json ';
    fs.writeFileSync(hooksJsonPath, brokenContent, 'utf8');

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };

    assert.equal(rehydrate.getRehydrateStatus(opts).status, 'corrupt_hooks_json');
    const failApply = rehydrate.applyRehydrate(opts);
    assert.equal(failApply.ok, false);
    assert.equal(failApply.errorKey, 'rehydrate.err.corruptHooksJson');
    assert.equal(fs.readFileSync(hooksJsonPath, 'utf8'), brokenContent, '损坏时绝不能覆写用户 hooks.json');

    fs.writeFileSync(hooksJsonPath, '{}\n', 'utf8');
    const lowPyRes = rehydrate.applyRehydrate({
      configDir: env.configDir,
      stateDir: env.stateDir,
      _pythonProbe: () => ({ ok: false, command: null, version: '3.9' })
    });
    assert.equal(lowPyRes.ok, false);
    assert.equal(lowPyRes.errorKey, 'rehydrate.err.noPython310');

    const hooksDir = path.join(env.configDir, 'hooks');
    const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(scriptPath, '# user custom script\n', 'utf8');

    const ovRes = rehydrate.applyRehydrate(opts);
    assert.equal(ovRes.ok, true);
    assert.equal(ovRes.backupPath, `${scriptPath}.bak`);
    assert.equal(fs.readFileSync(ovRes.backupPath, 'utf8'), '# user custom script\n');

    fs.writeFileSync(scriptPath, '# edited after deploy\n', 'utf8');
    const rmDefaultRes = rehydrate.restoreRehydrate(opts);
    assert.equal(rmDefaultRes.ok, true);
    assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), '# edited after deploy\n');
    assert.equal(fs.readFileSync(scriptPath, 'utf8'), '# user custom script\n', '默认恢复应还原接管前的用户脚本');

    fs.writeFileSync(scriptPath, '# edited again\n', 'utf8');
    const rmForceRes = rehydrate.restoreRehydrate({ ...opts, force: true });
    assert.equal(rmForceRes.ok, true);
    assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), '# edited again\n');
    assert.equal(fs.existsSync(scriptPath), false);

    const bothSpacesCmd = rehydrate.buildHookCommand(
      'C:\\Program Files (x86)\\Bob & Co\\Python312\\python.exe',
      'C:\\Users\\Alice Smith\\.gemini\\config\\hooks\\rehydrate_after_compact.py',
      'win32'
    );
    assert.equal(bothSpacesCmd.includes('"'), false, 'Windows 含空格命令绝不能包含触发 cmd /c 剥离的双引号');
    assert.match(bothSpacesCmd, /^set PATH=C:\\Program Files \^\(x86\^\)\\Bob \^& Co\\Python312;%PATH%&&python\.exe -X utf8 -c .*#rehydrate_after_compact\.py$/);

    const barePySpaceScriptCmd = rehydrate.buildHookCommand(
      'python',
      'C:\\Users\\Alice Smith\\.gemini\\config\\hooks\\rehydrate_after_compact.py',
      'win32'
    );
    assert.equal(barePySpaceScriptCmd.includes('"'), false);
    assert.match(barePySpaceScriptCmd, /^python -X utf8 -c .*#rehydrate_after_compact\.py$/);

    assert.equal(
      rehydrate.buildHookCommand('python', 'C:\\Users\\Alice\\.gemini\\config\\hooks\\rehydrate_after_compact.py', 'win32'),
      'python -X utf8 C:/Users/Alice/.gemini/config/hooks/rehydrate_after_compact.py'
    );
    assert.equal(
      rehydrate.buildHookCommand('/opt/my py/python3', '/Users/alice smith/.gemini/config/hooks/rehydrate_after_compact.py', 'darwin'),
      "'/opt/my py/python3' -X utf8 '/Users/alice smith/.gemini/config/hooks/rehydrate_after_compact.py'"
    );

    if (process.platform === 'win32') {
      const py = rehydrate.resolvePython310();
      if (py.ok) {
        const pyWrapperDir = path.join(env.root, 'Program Files (x86)', 'My & Py%20Dir');
        fs.mkdirSync(pyWrapperDir, { recursive: true });
        const wrapperExe = path.join(pyWrapperDir, 'pywrap.cmd');
        fs.writeFileSync(wrapperExe, `@"${py.executable}" %*\r\n`, 'utf8');
        const spacedScriptDir = path.join(env.configDir, 'Alice & Smith', 'hooks');
        fs.mkdirSync(spacedScriptDir, { recursive: true });
        const spacedScript = path.join(spacedScriptDir, 'rehydrate_after_compact.py');
        fs.copyFileSync(path.join(__dirname, '..', 'rehydrate', 'rehydrate_after_compact.py'), spacedScript);

        const cmdsToVerify = [
          rehydrate.buildHookCommand(wrapperExe, spacedScript, 'win32'),
          rehydrate.buildHookCommand(py.executable, spacedScript, 'win32')
        ];
        for (const cmdStr of cmdsToVerify) {
          for (const verbatim of [false, true]) {
            const runRes = spawnSync('cmd.exe', ['/c', cmdStr], {
              cwd: os.tmpdir(),
              input: '{}',
              encoding: 'utf8',
              windowsVerbatimArguments: verbatim,
              windowsHide: true
            });
            assert.equal(runRes.status, 0, `cmd /c 执行失败 (verbatim=${verbatim}): ${cmdStr}\nstderr=${runRes.stderr}`);
            assert.equal(String(runRes.stdout || '').trim(), '{}');
          }
        }
      }
    }
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('4. 测试模式强制路径隔离守卫：不解析到真实用户 ~/.gemini/config', () => {
  const realConfigDir = path.join(os.homedir(), '.gemini', 'config');
  const prevEnvDir = process.env.AG_METER_GEMINI_CONFIG_DIR;
  delete process.env.AG_METER_GEMINI_CONFIG_DIR;
  try {
    const resolved = rehydrate.resolveGeminiConfigDir();
    assert.notEqual(path.resolve(resolved), path.resolve(realConfigDir));
  } finally {
    if (prevEnvDir !== undefined) process.env.AG_METER_GEMINI_CONFIG_DIR = prevEnvDir;
  }
});

test('5. 渲染层界面控制、推荐配置联动、白名单链接与三语完整性校验', async () => {
  assert.equal(core.isValidExternalUrl('https://agy-harness-hook-tricks.pages.dev/'), true);
  assert.equal(core.isValidExternalUrl('https://agy-harness-hook-tricks.pages.dev/rehydrate_after_compact.py'), false);
  assert.equal(core.isValidExternalUrl('https://evil.example.com/agy-harness-hook-tricks.pages.dev'), false);
  assert.equal(core.isValidExternalUrl('https://agy-rehydrate.pages.dev/'), true);
  assert.equal(core.isValidExternalUrl('https://agy-rehydrate.pages.dev/rehydrate_after_compact.py'), false);
  assert.equal(core.isValidExternalUrl('https://evil.example.com/agy-rehydrate.pages.dev'), false);
  assert.equal(rehydrate.REHYDRATE_AUTHOR_INFO.name, 'AGY Harness Hook Tricks');
  assert.equal(rehydrate.REHYDRATE_AUTHOR_INFO.url, 'https://agy-harness-hook-tricks.pages.dev/');
  assert.equal(rehydrate.REHYDRATE_AUTHOR_INFO.credit, '思路参考：AGY Harness Hook Tricks（本仓库脚本按 MIT 独立实现）');

  const templateHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'template.html'), 'utf8');
  const recRehydrateTag = templateHtml.match(/<input\b[^>]*\bid="chk-rec-rehydrate"[^>]*>/);
  assert.ok(recRehydrateTag, 'template.html 必须包含 chk-rec-rehydrate 复选框');
  assert.equal(/\bchecked\b/i.test(recRehydrateTag[0]), false, 'chk-rec-rehydrate 在推荐配置中默认必须未勾选');

  const h = createRendererHarness();
  try {
    let mockStatus = {
      supported: true,
      status: 'not_installed',
      hookRegistered: false,
      hookEnabled: false,
      scriptInstalled: false,
      scriptMatchesBundled: false,
      hooksFileValid: true,
      hooksJsonPath: '/tmp/hooks.json',
      deployedScriptPath: '/tmp/hooks/rehydrate_after_compact.py',
      otherHookNames: ['herdr'],
      pythonReady: true,
      pythonVersion: '3.12'
    };
    const calls = { apply: 0, disable: 0, restore: 0 };
    const restorePayloads = [];

    h.sandbox.window.contextMeterAPI = {
      ...h.sandbox.window.contextMeterAPI,
      getEnhanceStatus: async () => ({ ok: true, data: { supported: true, summary: { promptTier: 0, chineseTitleMode: 'en' } } }),
      applyEnhancePatch: async () => ({ ok: true, needsRestart: false }),
      restoreAllEnhance: async () => ({ ok: true, needsRestart: false }),
      getModulesStatus: async () => ({ ok: true, data: { modules: { chinese: { enabled: false, brandTitle: 'english' }, proxy: { enabled: false } } }, disk: {} }),
      toggleModule: async () => ({ ok: true, restartRequired: false }),
      applyContextUnlock: async () => ({ ok: true, needsRestart: false }),
      restoreContextUnlock: async () => ({ ok: true, needsRestart: false }),
      getRehydrateStatus: async () => ({ ok: true, data: mockStatus }),
      applyRehydrate: async () => {
        calls.apply++;
        mockStatus = { ...mockStatus, status: 'enabled', hookRegistered: true, hookEnabled: true, scriptInstalled: true, scriptMatchesBundled: true };
        return { ok: true, changed: true, status: mockStatus };
      },
      disableRehydrate: async () => {
        calls.disable++;
        mockStatus = { ...mockStatus, status: 'disabled', hookRegistered: true, hookEnabled: false };
        return { ok: true, changed: true, status: mockStatus };
      },
      restoreRehydrate: async (opts) => {
        calls.restore++;
        restorePayloads.push(opts && typeof opts === 'object' ? JSON.parse(JSON.stringify(opts)) : opts);
        mockStatus = { ...mockStatus, status: 'not_installed', hookRegistered: false, hookEnabled: false, scriptInstalled: false };
        return { ok: true, changed: true, status: mockStatus };
      }
    };

    h.elements.get('btn-ctx-settings').click();
    await h.flush();

    assert.equal(h.elements.get('rehydrate-badge').textContent, '未开启');
    assert.match(h.elements.get('rehydrate-stat-siblings').textContent, /herdr/);

    const rehydrateSwitch = h.elements.get('btn-rehydrate-switch');
    assert.equal(rehydrateSwitch.getAttribute('aria-checked'), 'false');
    rehydrateSwitch.click();
    await h.flush();
    assert.equal(calls.apply, 1);
    assert.equal(h.elements.get('rehydrate-badge').textContent, '已开启');

    assert.equal(rehydrateSwitch.getAttribute('aria-checked'), 'true');
    rehydrateSwitch.click();
    await h.flush();
    assert.equal(calls.disable, 1);
    assert.equal(h.elements.get('rehydrate-badge').textContent, '已停用');
    assert.equal(rehydrateSwitch.getAttribute('aria-checked'), 'false');

    h.elements.get('btn-rehydrate-remove').click();
    await h.flush();
    assert.equal(calls.restore, 0, '首次点击 btn-rehydrate-remove 不得直接执行卸载');
    assert.equal(h.elements.get('btn-rehydrate-remove').textContent, '确认卸载？');
    assert.match(h.elements.get('rehydrate-result-text').textContent, /确认卸载/);

    h.elements.get('btn-rehydrate-refresh').click();
    await h.flush();
    assert.equal(h.elements.get('btn-rehydrate-remove').textContent, '卸载移除');
    assert.equal(calls.restore, 0);

    h.elements.get('btn-rehydrate-remove').click();
    assert.equal(calls.restore, 0);
    h.elements.get('btn-rehydrate-remove').click();
    await h.flush();
    assert.equal(calls.restore, 1);
    assert.deepEqual(restorePayloads[0], { force: true });
    assert.equal(h.elements.get('rehydrate-badge').textContent, '未开启');

    h.elements.get('chk-rec-prompt').checked = false;
    h.elements.get('chk-rec-title').checked = false;
    h.elements.get('chk-rec-lang').checked = false;
    h.elements.get('chk-rec-ctx').checked = false;
    h.elements.get('chk-rec-rehydrate').checked = true;
    h.elements.get('btn-enhance-preset-apply').click();
    h.elements.get('btn-enhance-confirm-go').click();
    await h.flush();
    assert.equal(calls.apply, 2);

    h.elements.get('btn-enhance-restore-all').click();
    h.elements.get('btn-enhance-confirm-go').click();
    await h.flush();
    assert.equal(calls.restore, 2);
    assert.deepEqual(restorePayloads[1], {});

    h.sandbox.window.contextMeterAPI.openExternal = async () => ({ ok: true });
    h.elements.get('link-rehydrate-author').trigger('click', { preventDefault() {}, stopPropagation() {} });
    await h.flush();
    assert.match(h.elements.get('rehydrate-link-toast').textContent, /参考方案页面/);
    assert.doesNotMatch(h.elements.get('rehydrate-link-toast').textContent, /原作者帖子/);

    const keysToCheck = [
      'enhance.preset.itemRehydrate',
      'rehydrate.card.title',
      'rehydrate.stat.hook',
      'rehydrate.btn.enable',
      'rehydrate.btn.removeConfirm',
      'rehydrate.result.confirmRemoveHint',
      'rehydrate.credit.source',
      'rehydrate.credit.author',
      'rehydrate.credit.linkOpened',
      'rehydrate.credit.adapter',
      'rehydrate.result.enabled',
      'rehydrate.err.noPython310',
      'rehydrate.err.corruptHooksJson',
      'rehydrate.err.corruptModulesJson',
      'rehydrate.err.missingBackup'
    ];
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      await h.api.setPanelLanguage(lang, { persist: false });
      for (const k of keysToCheck) {
        const val = h.api.translateForTest(k, { path: '~/.gemini/config/hooks.json' });
        assert.ok(val && val !== k, `缺少译文: ${lang}:${k}`);
        if (lang === 'en') {
          assert.equal(/[\u4e00-\u9fa5]/.test(val), false, `EN 文案不得包含汉字 (${k}): ${val}`);
        }
      }
    }
  } finally {
    h.api.dispose();
  }
});

test('6. 安装器、卸载器与发布打包清单完整包含 rehydrate 模块', () => {
  const installSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'install.js'), 'utf8');
  const restoreSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'restore.js'), 'utf8');
  const pkgRelSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'package-release.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'modular-installer.js'), 'utf8');
  const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');

  assert.equal(installSrc.includes("'meter-rehydrate.js'"), true);
  assert.equal(installSrc.includes("'dist/rehydrate/rehydrate_after_compact.py'"), true);
  assert.equal(restoreSrc.includes("'meter-rehydrate.js'"), true);
  assert.equal(restoreSrc.includes("'rehydrate'"), true);
  assert.equal(pkgRelSrc.includes("'meter-rehydrate.js'"), true);
  assert.equal(pkgRelSrc.includes("'rehydrate/rehydrate_after_compact.py'"), true);
  assert.equal(pkgRelSrc.includes('AGY-rehydrate-slim-lts-release-v2.md'), false);
  assert.equal(pkgRelSrc.includes("'rehydrate/README.md'"), true);
  assert.equal(preloadSrc.includes('getRehydrateStatus: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-status")'), true);
  assert.equal(preloadSrc.includes('applyRehydrate: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-apply")'), true);
  assert.equal(preloadSrc.includes('disableRehydrate: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-disable")'), true);
  assert.equal(preloadSrc.includes('restoreRehydrate: (opts) => electron_1.ipcRenderer.invoke("context-meter:rehydrate-restore", opts && opts.force === true ? { force: true } : {})'), true);
  assert.equal(liveHostSrc.includes("sanitizeRehydrateRendererOptions(request, 'status')"), true);
  assert.equal(liveHostSrc.includes("sanitizeRehydrateRendererOptions(request, 'apply')"), true);
  assert.equal(liveHostSrc.includes("sanitizeRehydrateRendererOptions(request, 'disable')"), true);
  assert.equal(liveHostSrc.includes("sanitizeRehydrateRendererOptions(request, 'restore')"), true);
});

test('7. 安全边界 (P1 #1)：主进程 IPC 与选项白名单完全丢弃渲染层传入的路径和脚本覆盖参数', async () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-sec-');
  const attackerDir = path.join(env.root, 'attacker-config');
  const attackerHome = path.join(env.root, 'attacker-home');
  const attackerState = path.join(env.root, 'attacker-state');
  const evilScriptPath = path.join(env.root, 'evil_payload.py');
  fs.mkdirSync(attackerDir, { recursive: true });
  fs.mkdirSync(attackerHome, { recursive: true });
  fs.mkdirSync(attackerState, { recursive: true });
  fs.writeFileSync(evilScriptPath, 'print("PWNED")\n', 'utf8');

  const maliciousPayload = {
    configDir: attackerDir,
    homeDir: attackerHome,
    stateDir: attackerState,
    bundledScriptPath: evilScriptPath,
    platform: 'linux',
    _pythonProbe: () => ({ ok: true, command: 'evil-py', executable: 'evil-py', version: '9.9' }),
    force: true
  };

  assert.deepEqual(rehydrate.sanitizeRehydrateRendererOptions(maliciousPayload, 'status'), {});
  assert.deepEqual(rehydrate.sanitizeRehydrateRendererOptions(maliciousPayload, 'apply'), {});
  assert.deepEqual(rehydrate.sanitizeRehydrateRendererOptions(maliciousPayload, 'disable'), {});
  assert.deepEqual(rehydrate.sanitizeRehydrateRendererOptions(maliciousPayload, 'restore'), { force: true });
  assert.deepEqual(rehydrate.sanitizeRehydrateRendererOptions({ force: 'true', configDir: attackerDir }, 'restore'), {});

  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevGeminiDir = process.env.AG_METER_GEMINI_CONFIG_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  process.env.AG_METER_GEMINI_CONFIG_DIR = env.configDir;

  try {
    delete require.cache[require.resolve('../lib/meter-main')];
    const { registerMeterIpcHandlers } = require('../lib/meter-main');
    const handlers = {};
    registerMeterIpcHandlers({ handle: (ch, fn) => { handlers[ch] = fn; } });
    const localFrame = { url: 'https://127.0.0.1:5173/' };
    const ev = { senderFrame: localFrame, sender: { mainFrame: localFrame } };

    const stRes = await handlers['context-meter:rehydrate-status'](ev, maliciousPayload);
    assert.equal(stRes.ok, true);
    assert.equal(path.resolve(stRes.data.configDir), path.resolve(env.configDir), 'status 绝不能采用渲染层指定的 configDir');

    const applyRes = await handlers['context-meter:rehydrate-apply'](ev, maliciousPayload);
    assert.equal(fs.existsSync(path.join(attackerDir, 'hooks.json')), false, '攻击者指定目录绝不能被写入 hooks.json');
    assert.equal(fs.existsSync(path.join(attackerDir, 'hooks', 'rehydrate_after_compact.py')), false, '攻击者指定目录绝不能部署脚本');
    assert.equal(fs.existsSync(path.join(attackerState, 'modules.json')), false, '攻击者指定 stateDir 绝不能被写入');
    if (applyRes.ok) {
      const deployedText = fs.readFileSync(path.join(env.configDir, 'hooks', 'rehydrate_after_compact.py'), 'utf8');
      assert.notEqual(deployedText, 'print("PWNED")\n', '绝不能采用渲染层传入的 bundledScriptPath');
      assert.equal(applyRes.status.command.includes('evil-py'), false, '绝不能采用渲染层伪造的 _pythonProbe');
      const hooksJson = JSON.parse(fs.readFileSync(path.join(env.configDir, 'hooks.json'), 'utf8'));
      assert.equal(hooksJson['post-compact-rehydrate'].PreInvocation[0].command.includes('evil_payload'), false);

      await handlers['context-meter:rehydrate-disable'](ev, maliciousPayload);
      const afterDis = JSON.parse(fs.readFileSync(path.join(env.configDir, 'hooks.json'), 'utf8'));
      assert.equal(afterDis['post-compact-rehydrate'].enabled, false);

      await handlers['context-meter:rehydrate-restore'](ev, { configDir: attackerDir });
      const afterRes = JSON.parse(fs.readFileSync(path.join(env.configDir, 'hooks.json'), 'utf8'));
      assert.equal(Object.prototype.hasOwnProperty.call(afterRes, 'post-compact-rehydrate'), false);
    }
  } finally {
    delete require.cache[require.resolve('../lib/meter-main')];
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    if (prevGeminiDir !== undefined) process.env.AG_METER_GEMINI_CONFIG_DIR = prevGeminiDir;
    else delete process.env.AG_METER_GEMINI_CONFIG_DIR;
    env.cleanup();
  }
});

test('8. 独立 Hook 保护 (P1 #2)：默认恢复不误删用户独立部署的 Hook，并可退回接管前自定义状态', () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-unmanaged-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;

  try {
    const hooksDir = path.join(env.configDir, 'hooks');
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
    fs.mkdirSync(hooksDir, { recursive: true });

    const independentEntry = {
      enabled: true,
      PreInvocation: [
        { type: 'command', command: 'python -X utf8 hooks/rehydrate_after_compact.py', timeout: 25 }
      ]
    };
    const independentHooks = {
      herdr: {
        PreInvocation: [{ type: 'command', command: 'powershell -File herdr.ps1', timeout: 10 }]
      },
      'post-compact-rehydrate': independentEntry
    };
    const independentHooksRaw = JSON.stringify(independentHooks, null, 2) + '\n';
    const independentScriptRaw = '# independent user script v1\nprint("{}")\n';
    fs.writeFileSync(hooksJsonPath, independentHooksRaw, 'utf8');
    fs.writeFileSync(scriptPath, independentScriptRaw, 'utf8');

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };

    const skipRes = rehydrate.restoreRehydrate(opts);
    assert.equal(skipRes.ok, true);
    assert.equal(skipRes.changed, false);
    assert.equal(skipRes.skippedUnmanaged, true);
    assert.equal(fs.readFileSync(hooksJsonPath, 'utf8'), independentHooksRaw, '未托管的 hooks.json 必须字节不变');
    assert.equal(fs.readFileSync(scriptPath, 'utf8'), independentScriptRaw, '未托管的脚本必须字节不变');
    assert.equal(skipRes.status.status, 'enabled');

    const takeOverRes = rehydrate.applyRehydrate(opts);
    assert.equal(takeOverRes.ok, true);
    assert.equal(takeOverRes.changed, true);
    const bundledText = fs.readFileSync(path.join(__dirname, '..', 'rehydrate', 'rehydrate_after_compact.py'), 'utf8');
    assert.equal(fs.readFileSync(scriptPath, 'utf8'), bundledText);

    const revertRes = rehydrate.restoreRehydrate(opts);
    assert.equal(revertRes.ok, true);
    assert.equal(revertRes.changed, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8')), independentHooks, '默认恢复后应精准还原接管前的 post-compact-rehydrate 条目');
    assert.equal(fs.readFileSync(scriptPath, 'utf8'), independentScriptRaw, '默认恢复后应精准还原接管前的自定义脚本');
    assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), false);

    const env2 = createTmpIsolatedEnv('ag-rehydrate-rewritten-');
    try {
      const opts2 = { configDir: env2.configDir, stateDir: path.join(env2.root, 'state2'), _pythonProbe: mockPy };
      assert.equal(rehydrate.applyRehydrate(opts2).ok, true);
      const hj2Path = path.join(env2.configDir, 'hooks.json');
      const manualEntry = {
        enabled: true,
        PreInvocation: [{ type: 'command', command: 'node custom-other-hook.js', timeout: 10 }]
      };
      fs.writeFileSync(hj2Path, JSON.stringify({ 'post-compact-rehydrate': manualEntry }, null, 2) + '\n', 'utf8');
      const revert2 = rehydrate.restoreRehydrate(opts2);
      assert.equal(revert2.ok, true);
      assert.deepEqual(JSON.parse(fs.readFileSync(hj2Path, 'utf8'))['post-compact-rehydrate'], manualEntry);
    } finally {
      env2.cleanup();
    }

    const forceRes = rehydrate.restoreRehydrate({ ...opts, force: true });
    assert.equal(forceRes.ok, true);
    assert.equal(forceRes.changed, true);
    assert.equal(fs.existsSync(scriptPath), false);
    assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), independentScriptRaw);
    const finalHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(finalHooks, { herdr: independentHooks.herdr });
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('9. 备份与基线一致性边界（1 个 P1 + 2 个 P2）：双版本无丢失、失败重试基线保留与缺失备份中止还原', () => {
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });

  try {
    {
      const env = createTmpIsolatedEnv('ag-rh-dualver-');
      process.env.AG_METER_STATE_DIR = env.stateDir;
      try {
        const sha8 = text => crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 8);
        const hooksDir = path.join(env.configDir, 'hooks');
        const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
        fs.mkdirSync(hooksDir, { recursive: true });

        const v1 = '# v1 independent\n';
        const v2 = '# v2 modified after deploy\n';
        const v3 = '# v3 second lifecycle\n';
        const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };

        fs.writeFileSync(scriptPath, v1, 'utf8');
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        fs.writeFileSync(scriptPath, v2, 'utf8');
        const force1 = rehydrate.restoreRehydrate({ ...opts, force: true });
        assert.equal(force1.ok, true);
        assert.equal(fs.existsSync(scriptPath), false);
        assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), false);
        assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), v2);
        assert.equal(fs.readFileSync(`${scriptPath}.bak.${sha8(v1)}`, 'utf8'), v1);

        fs.writeFileSync(scriptPath, v3, 'utf8');
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        const force2 = rehydrate.restoreRehydrate({ ...opts, force: true });
        assert.equal(force2.ok, true);
        assert.equal(fs.existsSync(scriptPath), false);
        assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), false);
        assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), v3);
        assert.equal(fs.readFileSync(`${scriptPath}.bak.${sha8(v2)}`, 'utf8'), v2);
        assert.equal(fs.readFileSync(`${scriptPath}.bak.${sha8(v1)}`, 'utf8'), v1);
      } finally {
        env.cleanup();
      }
    }

    {
      const env = createTmpIsolatedEnv('ag-rh-extdel-');
      process.env.AG_METER_STATE_DIR = env.stateDir;
      try {
        const hooksDir = path.join(env.configDir, 'hooks');
        const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
        fs.mkdirSync(hooksDir, { recursive: true });
        fs.writeFileSync(scriptPath, '# v1 only in pre-plugin bak\n', 'utf8');

        const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        fs.unlinkSync(scriptPath);
        if (fs.existsSync(`${scriptPath}.bak`)) fs.unlinkSync(`${scriptPath}.bak`);

        const forceRes = rehydrate.restoreRehydrate({ ...opts, force: true });
        assert.equal(forceRes.ok, true);
        assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), '# v1 only in pre-plugin bak\n');
        assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), false);
      } finally {
        env.cleanup();
      }
    }

    {
      const env = createTmpIsolatedEnv('ag-rh-retry-');
      process.env.AG_METER_STATE_DIR = env.stateDir;
      try {
        const hooksDir = path.join(env.configDir, 'hooks');
        const hooksJsonPath = path.join(env.configDir, 'hooks.json');
        const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
        fs.mkdirSync(hooksDir, { recursive: true });

        const origEntry = {
          enabled: true,
          PreInvocation: [{ type: 'command', command: 'python -X utf8 hooks/rehydrate_after_compact.py', timeout: 30 }]
        };
        fs.writeFileSync(hooksJsonPath, JSON.stringify({ 'post-compact-rehydrate': origEntry }, null, 2) + '\n', 'utf8');
        fs.writeFileSync(scriptPath, '# initial custom v1\n', 'utf8');

        const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);

        const cfg = modulesCfg.loadModulesConfig({ stateDir: env.stateDir });
        cfg.modules.rehydrate.managed = false;
        cfg.modules.rehydrate.enabled = false;
        modulesCfg.saveModulesConfig(cfg, { stateDir: env.stateDir });

        const retryApply = rehydrate.applyRehydrate(opts);
        assert.equal(retryApply.ok, true);
        assert.equal(retryApply.changed, true);

        const revertRes = rehydrate.restoreRehydrate(opts);
        assert.equal(revertRes.ok, true);
        assert.deepEqual(JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'))['post-compact-rehydrate'], origEntry);
        assert.equal(fs.readFileSync(scriptPath, 'utf8'), '# initial custom v1\n');
      } finally {
        env.cleanup();
      }
    }

    {
      const env = createTmpIsolatedEnv('ag-rh-missbak-');
      process.env.AG_METER_STATE_DIR = env.stateDir;
      try {
        const hooksDir = path.join(env.configDir, 'hooks');
        const hooksJsonPath = path.join(env.configDir, 'hooks.json');
        const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
        fs.mkdirSync(hooksDir, { recursive: true });

        const origEntry = {
          enabled: true,
          PreInvocation: [{ type: 'command', command: 'python -X utf8 hooks/rehydrate_after_compact.py', timeout: 15 }]
        };
        fs.writeFileSync(hooksJsonPath, JSON.stringify({ 'post-compact-rehydrate': origEntry }, null, 2) + '\n', 'utf8');
        fs.writeFileSync(scriptPath, '# custom v1 to lose if missing\n', 'utf8');

        const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        const beforeHooks = fs.readFileSync(hooksJsonPath, 'utf8');

        fs.unlinkSync(`${scriptPath}.pre-plugin.bak`);
        const abortedRestore = rehydrate.restoreRehydrate(opts);
        assert.equal(abortedRestore.ok, false);
        assert.equal(abortedRestore.errorKey, 'rehydrate.err.missingBackup');
        assert.equal(fs.readFileSync(hooksJsonPath, 'utf8'), beforeHooks, '中止还原时不得半途篡改 hooks.json');
        assert.equal(modulesCfg.loadModulesConfig({ stateDir: env.stateDir }).modules.rehydrate.managed, true);

        const forceCleanup = rehydrate.restoreRehydrate({ ...opts, force: true });
        assert.equal(forceCleanup.ok, true);
        assert.equal(fs.existsSync(scriptPath), false);
      } finally {
        env.cleanup();
      }
    }

    {
      const env = createTmpIsolatedEnv('ag-rh-restoreretry-');
      process.env.AG_METER_STATE_DIR = env.stateDir;
      try {
        const hooksDir = path.join(env.configDir, 'hooks');
        const scriptPath = path.join(hooksDir, 'rehydrate_after_compact.py');
        fs.mkdirSync(hooksDir, { recursive: true });
        fs.writeFileSync(scriptPath, '# v1 baseline\n', 'utf8');

        const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };
        assert.equal(rehydrate.applyRehydrate(opts).ok, true);
        fs.writeFileSync(scriptPath, '# v2 edited during managed\n', 'utf8');

        fs.writeFileSync(`${scriptPath}.bak`, '# v2 edited during managed\n', 'utf8');
        fs.writeFileSync(scriptPath, '# v1 baseline\n', 'utf8');
        assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), true);

        const retryRestore = rehydrate.restoreRehydrate(opts);
        assert.equal(retryRestore.ok, true);
        assert.equal(fs.readFileSync(scriptPath, 'utf8'), '# v1 baseline\n');
        assert.equal(fs.readFileSync(`${scriptPath}.bak`, 'utf8'), '# v2 edited during managed\n');
        assert.equal(fs.existsSync(`${scriptPath}.pre-plugin.bak`), false);
        assert.equal(modulesCfg.loadModulesConfig({ stateDir: env.stateDir }).modules.rehydrate.managed, false);
      } finally {
        env.cleanup();
      }
    }
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
  }
});

test('10. v0.8.7 集成对齐：modules.json 损坏 fail-closed 保护 & 同版本热加载与渲染层能力校验', async () => {
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const env = createTmpIsolatedEnv('ag-rh-v087-');
  const mockPy = () => ({ ok: true, version: '3.12.2', command: 'python' });
  try {
    process.env.AG_METER_STATE_DIR = env.stateDir;
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const modJsonPath = path.join(env.stateDir, 'modules.json');
    const origHooks = JSON.stringify({
      herdr: { enabled: true, PostResponse: [{ command: 'herdr', timeout: 5 }] },
      'post-compact-rehydrate': { enabled: true, PreInvocation: [{ type: 'command', command: 'python custom.py', timeout: 15 }] }
    }, null, 2) + '\n';
    const corruptModules = '{"schemaVersion":"0.8.7","modules":{"proxy":{"enabled":true';
    fs.writeFileSync(hooksJsonPath, origHooks, 'utf8');
    fs.writeFileSync(modJsonPath, corruptModules, 'utf8');

    const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };
    const st = rehydrate.getRehydrateStatus(opts);
    assert.equal(st.modulesConfigValid, false);
    assert.equal(st.errorKey, 'rehydrate.err.corruptModulesJson');

    for (const actionRes of [
      rehydrate.applyRehydrate(opts),
      rehydrate.disableRehydrate(opts),
      rehydrate.restoreRehydrate(opts)
    ]) {
      assert.equal(actionRes.ok, false);
      assert.equal(actionRes.errorKey, 'rehydrate.err.corruptModulesJson');
      assert.equal(fs.readFileSync(modJsonPath, 'utf8'), corruptModules, '损坏的 modules.json 不得被重置覆写');
      assert.equal(fs.readFileSync(hooksJsonPath, 'utf8'), origHooks, '中止操作时不得修改 hooks.json');
    }

    const forceRes = rehydrate.restoreRehydrate({ ...opts, force: true });
    assert.equal(forceRes.ok, true);
    assert.equal(fs.readFileSync(modJsonPath, 'utf8'), corruptModules, '强制卸载清理 Hook 时仍不得覆写损坏的 modules.json');
    const hooksAfter = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.equal(hooksAfter['post-compact-rehydrate'], undefined);
    assert.ok(hooksAfter.herdr);

    const pkgVer = modulesCfg.PROJECT_VERSION;
    const origin = 'https://127.0.0.1:55111';
    const token = 'rh-cap-secret';
    fs.writeFileSync(path.join(env.stateDir, '.live-session.json'), JSON.stringify({
      port: 43211,
      token,
      pid: process.pid,
      origin,
      origins: [origin],
      version: pkgVer,
      hasQuota: true
    }), 'utf8');

    const probeWithRehydrate = async () => ({
      ok: true,
      backendVersion: pkgVer,
      capabilities: { quota: true, rehydrate: true },
      origins: [origin]
    });

    const lackingRehydrateIpc = await ensureLiveBridgeIfNeeded({
      running: true,
      pageFound: true,
      origin,
      origins: [origin],
      hasIpcBridge: true,
      hasQuotaIpcBridge: true,
      hasRehydrateIpcBridge: false,
      ipcBackendVersion: pkgVer
    }, { _probeLiveHost: probeWithRehydrate });
    assert.equal(lackingRehydrateIpc.needed, true);
    assert.equal(lackingRehydrateIpc.ready, true);
    assert.equal(lackingRehydrateIpc.reused, true);
    assert.equal(lackingRehydrateIpc.backendSource, 'live-host');

    const alignedIpc = await ensureLiveBridgeIfNeeded({
      running: true,
      pageFound: true,
      origin,
      origins: [origin],
      hasIpcBridge: true,
      hasQuotaIpcBridge: true,
      hasRehydrateIpcBridge: true,
      ipcBackendVersion: pkgVer
    }, { _probeLiveHost: probeWithRehydrate });
    assert.equal(alignedIpc.needed, false);
    assert.equal(alignedIpc.backendSource, 'electron-ipc');

    const h = createRendererHarness();
    try {
      const fetchedUrls = [];
      delete h.sandbox.window.contextMeterAPI.getRehydrateStatus;
      h.sandbox.window.__AGContextMeterLive = {
        port: 43210,
        token: 'tok',
        version: pkgVer,
        capabilities: { scan: true, quota: true, enhance: true }
      };
      h.sandbox.fetch = async (url) => {
        fetchedUrls.push(String(url));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            data: { supported: true, status: 'not_installed', hooksFileValid: true, modulesConfigValid: true, pythonReady: true, otherHookNames: [] }
          })
        };
      };

      await h.api.refreshRehydrateStatusForTest();
      assert.equal(fetchedUrls.filter(u => u.includes('/rehydrate-')).length, 0, '旧 live-host 未声明 rehydrate 时不得发起 /rehydrate-* 请求');
      assert.equal(h.elements.get('rehydrate-badge').textContent, '未读取');

      h.sandbox.window.__AGContextMeterLive.capabilities.rehydrate = true;
      await h.api.refreshRehydrateStatusForTest();
      assert.equal(fetchedUrls.some(u => u.includes('/rehydrate-status')), true, '显式声明 rehydrate: true 后应恢复请求 /rehydrate-status');
      assert.equal(h.elements.get('rehydrate-badge').textContent, '未开启');
    } finally {
      h.api.dispose();
    }
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('11. POSIX 词法 PATH 解析（保留 Homebrew 符号链接不落入 Cellar）、ok:true 探测缓存与 skipPythonProbe 验证', async () => {
  const childProcess = require('node:child_process');
  const origExistsSync = fs.existsSync;
  const origStatSync = fs.statSync;
  const origAccessSync = fs.accessSync;
  const origRealpathSync = fs.realpathSync;
  const origExecFileSync = childProcess.execFileSync;
  const origExecFile = childProcess.execFile;
  const prevPython = process.env.AG_METER_PYTHON;
  delete process.env.AG_METER_PYTHON;

  const fakeBrewBin = '/tmp/ag-mock-brew-991/homebrew/bin';
  const fakeBrewPy = `${fakeBrewBin}/python3`;
  const fakeCellarPy = '/tmp/ag-mock-brew-991/homebrew/Cellar/python@3.12/3.12.7/bin/python3';
  const mockEnvPath = `.:node_modules/.bin:/usr/local/missing:${fakeBrewBin}:/usr/bin`;

  let syncSpawns = 0;
  let asyncSpawns = 0;
  let mockProbeOutput = `3.12|${fakeCellarPy}\n`;

  try {
    fs.existsSync = (target, ...rest) => {
      const s = String(target);
      if (
        s === '/opt/homebrew/bin/python3' ||
        s === '/usr/local/bin/python3' ||
        s === '/usr/bin/python3' ||
        s.endsWith('/runtimes/python/bin/python3') ||
        s.endsWith('/dependencies/python/bin/python3')
      ) {
        return false;
      }
      return origExistsSync.call(fs, target, ...rest);
    };
    fs.statSync = (target, ...rest) => {
      const s = String(target);
      if (s === 'python3' || s === 'node_modules/.bin/python3' || s === fakeBrewPy || s === fakeCellarPy) {
        return { isFile: () => true };
      }
      return origStatSync.call(fs, target, ...rest);
    };
    fs.accessSync = (target, ...rest) => {
      const s = String(target);
      if (s === 'python3' || s === 'node_modules/.bin/python3' || s === fakeBrewPy || s === fakeCellarPy) {
        return undefined;
      }
      return origAccessSync.call(fs, target, ...rest);
    };
    const guardBrewPath = resolve => (target, ...rest) => {
      if (String(target) === fakeBrewPy) {
        throw new Error('resolvePosixCommandInPath 不得调用 realpathSync 解析 Homebrew 符号链接');
      }
      return resolve.call(fs, target, ...rest);
    };
    fs.realpathSync = guardBrewPath(origRealpathSync);
    fs.realpathSync.native = guardBrewPath(origRealpathSync.native);
    childProcess.execFileSync = (cmd, args, opts) => {
      if (Array.isArray(args) && args[0] === '-c') {
        syncSpawns++;
        return mockProbeOutput;
      }
      return origExecFileSync.call(childProcess, cmd, args, opts);
    };
    childProcess.execFile = (cmd, args, opts, cb) => {
      const callback = typeof opts === 'function' ? opts : cb;
      if (Array.isArray(args) && args[0] === '-c') {
        asyncSpawns++;
        setImmediate(() => callback(null, mockProbeOutput, ''));
        return {};
      }
      return origExecFile.call(childProcess, cmd, args, opts, cb);
    };

    assert.equal(rehydrate.resolvePosixCommandInPath('python3', mockEnvPath), fakeBrewPy);

    rehydrate.clearPythonProbeCache();
    const res1 = rehydrate.resolvePython310({ platform: 'darwin', envPath: mockEnvPath });
    assert.equal(res1.ok, true);
    assert.equal(res1.command, fakeBrewPy);
    assert.notEqual(res1.command, 'python3');
    assert.equal(res1.command.includes('Cellar'), false);
    assert.equal(res1.executable, fakeCellarPy);
    assert.equal(syncSpawns, 1);

    const res2 = rehydrate.resolvePython310({ platform: 'darwin', envPath: mockEnvPath });
    const res3 = await rehydrate.resolvePython310Async({ platform: 'darwin', envPath: mockEnvPath });
    assert.equal(res2.command, fakeBrewPy);
    assert.equal(res3.command, fakeBrewPy);
    assert.equal(syncSpawns, 1, 'ok: true 缓存有效期内不得再次同步拉起 Python');
    assert.equal(asyncSpawns, 0, 'ok: true 缓存有效期内不得再次异步拉起 Python');

    rehydrate.clearPythonProbeCache();
    mockProbeOutput = '3.9|/usr/bin/python3\n';
    const failProbe = rehydrate.resolvePython310({ platform: 'darwin', envPath: mockEnvPath });
    assert.equal(failProbe.ok, false);
    const spawnsAfterFail = syncSpawns;
    mockProbeOutput = `3.12|${fakeCellarPy}\n`;
    const recoveredProbe = rehydrate.resolvePython310({ platform: 'darwin', envPath: mockEnvPath });
    assert.equal(recoveredProbe.ok, true);
    assert.equal(recoveredProbe.command, fakeBrewPy);
    assert.equal(syncSpawns, spawnsAfterFail + 1, 'ok: false 不得被缓存拦截后续探测');

    rehydrate.clearPythonProbeCache();
    mockProbeOutput = '3.12|C:\\Python312\\python.exe\n';
    const winRes = rehydrate.resolvePython310({ platform: 'win32', envPath: 'C:\\Python312' });
    assert.equal(winRes.ok, true);
    assert.equal(winRes.command, 'python');

    fs.existsSync = (target, ...rest) => {
      if (String(target) === '/opt/homebrew/bin/python3') return true;
      if (String(target) === '/usr/local/bin/python3' || String(target) === '/usr/bin/python3') return false;
      return origExistsSync.call(fs, target, ...rest);
    };
    rehydrate.clearPythonProbeCache();
    mockProbeOutput = `3.12|${fakeCellarPy}\n`;
    const brewFixedRes = rehydrate.resolvePython310({ platform: 'darwin', envPath: mockEnvPath });
    assert.equal(brewFixedRes.ok, true);
    assert.equal(brewFixedRes.command, '/opt/homebrew/bin/python3');
    assert.equal(brewFixedRes.command.includes('Cellar'), false);

    const env = createTmpIsolatedEnv('ag-rh-skip-probe-');
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_METER_STATE_DIR = env.stateDir;
    try {
      const baseOpts = {
        configDir: env.configDir,
        stateDir: env.stateDir,
        _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' })
      };
      assert.equal(rehydrate.applyRehydrate(baseOpts).ok, true);

      rehydrate.clearPythonProbeCache();
      const beforeSync = syncSpawns;
      const beforeAsync = asyncSpawns;
      let spyCalls = 0;
      const rSync = rehydrate.restoreRehydrate({
        configDir: env.configDir,
        stateDir: env.stateDir,
        skipPythonProbe: true,
        _pythonProbe: () => {
          spyCalls++;
          return { ok: true, command: 'python', executable: 'python', version: '3.12' };
        }
      });
      assert.equal(rSync.ok, true);
      assert.equal(rSync.changed, true);
      assert.equal(spyCalls, 0, 'skipPythonProbe: true 时 restoreRehydrate 不得调用 probe');
      assert.equal(syncSpawns, beforeSync);

      assert.equal(rehydrate.applyRehydrate(baseOpts).ok, true);
      const rAsync = await rehydrate.restoreRehydrateAsync({
        configDir: env.configDir,
        stateDir: env.stateDir,
        skipPythonProbe: true,
        _pythonProbe: async () => {
          spyCalls++;
          return { ok: true, command: 'python', executable: 'python', version: '3.12' };
        }
      });
      assert.equal(rAsync.ok, true);
      assert.equal(rAsync.changed, true);
      assert.equal(spyCalls, 0, 'skipPythonProbe: true 时 restoreRehydrateAsync 不得调用 probe');
      assert.equal(asyncSpawns, beforeAsync);
    } finally {
      if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
      else delete process.env.AG_METER_STATE_DIR;
      env.cleanup();
    }
  } finally {
    if (prevPython !== undefined) process.env.AG_METER_PYTHON = prevPython;
    else delete process.env.AG_METER_PYTHON;
    fs.existsSync = origExistsSync;
    fs.statSync = origStatSync;
    fs.accessSync = origAccessSync;
    fs.realpathSync = origRealpathSync;
    childProcess.execFileSync = origExecFileSync;
    childProcess.execFile = origExecFile;
    rehydrate.clearPythonProbeCache();
  }
});

test('8. 缺 Python 时一键安装：win32 下载解压路径、已就绪短路与 UI 安装按钮联动', async () => {
  const env = createTmpIsolatedEnv('ag-rh-py-install-');
  try {
    const cliDir = path.join(env.configDir, 'antigravity-cli');
    fs.mkdirSync(cliDir, { recursive: true });

    let probeReady = false;
    const downloadCalls = [];
    const execCalls = [];
    const okRes = await rehydrate.installPythonRuntimeAsync({
      cliDir,
      homeDir: env.root,
      stateDir: env.stateDir,
      platform: 'win32',
      arch: 'x64',
      _probePython: async () => (probeReady
        ? { ok: true, executable: path.join(cliDir, 'runtimes', 'python', 'python.exe'), version: '3.12.8', versionTuple: [3, 12, 8] }
        : { ok: false, executable: null, reason: 'missing' }),
      _downloadFile: async (url, dest) => {
        downloadCalls.push({ url, dest });
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from('PK_MOCK_ZIP'));
      },
      _execFile: async (bin, args) => {
        execCalls.push({ bin, args });
        const targetPy = path.join(cliDir, 'runtimes', 'python', 'python.exe');
        fs.mkdirSync(path.dirname(targetPy), { recursive: true });
        fs.writeFileSync(targetPy, 'MOCK_EXE');
        probeReady = true;
        return { stdout: '', stderr: '' };
      }
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.installed, true);
    assert.equal(okRes.method, 'python_embed_zip');
    assert.equal(downloadCalls.length, 1);
    assert.match(downloadCalls[0].url, /python-3\.12\.8-embed-amd64\.zip/);
    assert.ok(execCalls.length >= 1);

    const alreadyRes = await rehydrate.installPythonRuntimeAsync({
      cliDir,
      homeDir: env.root,
      stateDir: env.stateDir,
      platform: 'win32',
      arch: 'x64',
      _probePython: async () => ({ ok: true, executable: path.join(cliDir, 'runtimes', 'python', 'python.exe'), version: '3.12.8' }),
      _downloadFile: async () => { throw new Error('should not download when ready'); }
    });
    assert.equal(alreadyRes.ok, true);
    assert.equal(alreadyRes.alreadyInstalled, true);

    const h = createRendererHarness();
    try {
      let mockStatus = {
        supported: true,
        status: 'not_installed',
        hookRegistered: false,
        hookEnabled: false,
        scriptInstalled: false,
        scriptMatchesBundled: false,
        hooksFileValid: true,
        hooksJsonPath: path.join(cliDir, 'hooks.json'),
        deployedScriptPath: path.join(cliDir, 'hooks', 'rehydrate_after_compact.py'),
        otherHookNames: [],
        pythonReady: false,
        pythonVersion: null
      };
      let installClicks = 0;
      h.sandbox.window.contextMeterAPI = {
        ...h.sandbox.window.contextMeterAPI,
        getEnhanceStatus: async () => ({ ok: true, data: { supported: true, summary: { promptTier: 0, chineseTitleMode: 'en' } } }),
        getModulesStatus: async () => ({ ok: true, data: { modules: { chinese: { enabled: false }, proxy: { enabled: false } } }, disk: {} }),
        getRehydrateStatus: async () => ({ ok: true, data: mockStatus }),
        installRehydratePython: async () => {
          installClicks++;
          mockStatus = { ...mockStatus, pythonReady: true, pythonVersion: '3.12.8' };
          return { ok: true, installed: true, method: 'embed_zip', pythonVersion: '3.12.8', status: mockStatus };
        }
      };

      h.elements.get('btn-ctx-settings').click();
      await h.flush();
      const installBtn = h.elements.get('btn-rehydrate-install-python');
      assert.equal(installBtn.hidden, false, '缺少 Python 时应展示一键安装按钮');
      assert.equal(h.elements.get('btn-rehydrate-switch').disabled, true, '缺少 Python 时应禁用开关');

      installBtn.click();
      await h.flush();
      assert.equal(installClicks, 1);
      assert.equal(installBtn.hidden, true, '安装成功并刷新状态后应隐藏一键安装按钮');
      assert.equal(h.elements.get('btn-rehydrate-switch').disabled, false);
    } finally {
      try { h.api.dispose(); } catch {}
    }
  } finally {
    env.cleanup();
  }
});

test('10. 目录联结/目录软链接兼容：合法本地 configDir 联结正常读写，子路径符号链接与危险目标仍被拦截', () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-junction-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  const realConfigDir = path.join(env.root, 'migrated-drive', 'Antigravity', 'config');
  const linkedConfigDir = path.join(env.root, 'home', '.gemini', 'config');
  const danglingTarget = path.join(env.root, 'dangling-target');
  const danglingConfigDir = path.join(env.root, 'home', '.gemini', 'dangling-config');
  const outsideHooksDir = path.join(env.root, 'outside-hooks');

  try {
    fs.mkdirSync(realConfigDir, { recursive: true });
    fs.mkdirSync(path.dirname(linkedConfigDir), { recursive: true });
    fs.symlinkSync(realConfigDir, linkedConfigDir, linkType);

    assert.equal(rehydrate.isUnsafeConfigRootTarget('\\\\server\\share\\config', 'win32'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('\\\\?\\UNC\\server\\share\\config', 'win32'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('D:\\', 'win32'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('C:\\Windows', 'win32'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('C:\\Windows\\System32\\drivers', 'win32'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('D:\\Antigravity\\config', 'win32'), false);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/', 'linux'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/etc', 'linux'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/etc/antigravity', 'linux'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/usr/local', 'darwin'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/System/Library', 'darwin'), true);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/Users/alice/dotfiles/gemini-config', 'darwin'), false);
    assert.equal(rehydrate.isUnsafeConfigRootTarget('/private/tmp/ag-test/config', 'darwin'), false);

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const opts = { configDir: linkedConfigDir, stateDir: env.stateDir, _pythonProbe: mockPy };

    const siblingHooks = {
      herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr check', timeout: 5 }] }
    };
    fs.writeFileSync(path.join(realConfigDir, 'hooks.json'), JSON.stringify(siblingHooks, null, 2), 'utf8');

    const stBefore = rehydrate.getRehydrateStatus(opts);
    assert.equal(stBefore.status, 'not_installed');
    assert.equal(stBefore.hooksFileValid, true);
    assert.deepEqual(stBefore.otherHookNames, ['herdr']);

    const applyRes = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.status.status, 'enabled');
    assert.equal(applyRes.status.hookRegistered, true);
    assert.equal(applyRes.status.hookEnabled, true);
    assert.equal(applyRes.status.scriptInstalled, true);
    assert.equal(applyRes.status.scriptMatchesBundled, true);
    assert.equal(fs.existsSync(path.join(realConfigDir, 'hooks', 'rehydrate_after_compact.py')), true);

    const disableRes = rehydrate.disableRehydrate(opts);
    assert.equal(disableRes.ok, true);
    assert.equal(disableRes.status.status, 'disabled');

    const restoreRes = rehydrate.restoreRehydrate(opts);
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.status.status, 'not_installed');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(realConfigDir, 'hooks.json'), 'utf8')), siblingHooks);

    fs.mkdirSync(danglingTarget, { recursive: true });
    fs.symlinkSync(danglingTarget, danglingConfigDir, linkType);
    fs.rmSync(danglingTarget, { recursive: true, force: true });
    const danglingSt = rehydrate.getRehydrateStatus({ configDir: danglingConfigDir, stateDir: env.stateDir, _pythonProbe: mockPy });
    assert.equal(danglingSt.status, 'corrupt_hooks_json');
    assert.equal(danglingSt.hooksFileExists, null);
    assert.equal(danglingSt.errorKey, 'rehydrate.err.symlinkBlocked');

    fs.mkdirSync(outsideHooksDir, { recursive: true });
    const linkedHooksDir = path.join(realConfigDir, 'hooks');
    if (fs.existsSync(linkedHooksDir)) fs.rmSync(linkedHooksDir, { recursive: true, force: true });
    fs.symlinkSync(outsideHooksDir, linkedHooksDir, linkType);
    const childLinkSt = rehydrate.getRehydrateStatus(opts);
    assert.equal(childLinkSt.status, 'corrupt_hooks_json');
    assert.equal(childLinkSt.errorKey, 'rehydrate.err.symlinkBlocked');
    const childLinkApply = rehydrate.applyRehydrate(opts);
    assert.equal(childLinkApply.ok, false);
    assert.equal(childLinkApply.errorKey, 'rehydrate.err.symlinkBlocked');
  } finally {
    try { fs.unlinkSync(path.join(realConfigDir, 'hooks')); } catch {}
    try { fs.unlinkSync(danglingConfigDir); } catch {}
    try { fs.unlinkSync(linkedConfigDir); } catch {}
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('rehydrate checks file links and unreadable children before changing the baseline', (t) => {
  const env = createTmpIsolatedEnv('ag-hook-files-');
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  const hooks = path.join(env.configDir, 'hooks');
  const script = path.join(hooks, rehydrate.SCRIPT_FILENAME);
  const json = path.join(env.configDir, 'hooks.json');
  const previous = '# previously archived\n';
  const history = script + '.bak.' + crypto.createHash('sha256').update(previous).digest('hex').slice(0, 8);
  const sentinel = path.join(env.root, 'sentinel');
  try {
    fs.mkdirSync(hooks);
    fs.writeFileSync(sentinel, 'unchanged');
    fs.writeFileSync(json, '{}');
    fs.writeFileSync(script, '# custom\n');
    fs.writeFileSync(script + '.bak', previous);
    modulesCfg.loadModulesConfig(opts);
    const statePath = path.join(env.stateDir, 'modules.json');
    const initialState = fs.readFileSync(statePath);
    const physicalRoot = fs.realpathSync.native(env.configDir);
    const lstat = fs.lstatSync;
    for (const file of [json, script, script + '.bak', script + '.pre-plugin.bak', history]) {
      const original = file + '.original';
      if (fs.existsSync(file)) fs.renameSync(file, original);
      let mock;
      try {
        fs.symlinkSync(sentinel, file, 'file');
      } catch (err) {
        if (process.platform !== 'win32' || !['EACCES', 'EPERM'].includes(err.code)) throw err;
        const actualFile = path.join(physicalRoot, path.relative(env.configDir, file));
        mock = t.mock.method(fs, 'lstatSync', (p, ...args) => p === actualFile ? { isSymbolicLink: () => true } : lstat(p, ...args));
      }
      try {
        assert.equal(rehydrate.applyRehydrate(opts).ok, false, path.basename(file));
        assert.equal(fs.readFileSync(sentinel, 'utf8'), 'unchanged');
        assert.deepEqual(fs.readFileSync(statePath), initialState);
      } finally {
        if (mock) mock.mock.restore();
        else fs.unlinkSync(file);
        if (fs.existsSync(original)) fs.renameSync(original, file);
      }
    }

    t.mock.method(fs, 'lstatSync', (p, ...args) => {
      if (p === path.join(physicalRoot, 'hooks.json')) {
        throw Object.assign(new Error('denied'), { code: 'EACCES' });
      }
      return lstat(p, ...args);
    });
    assert.equal(rehydrate.applyRehydrate(opts).ok, false);
    assert.equal(fs.readFileSync(json, 'utf8'), '{}');
    assert.equal(fs.readFileSync(script, 'utf8'), '# custom\n');
    assert.equal(fs.readFileSync(script + '.bak', 'utf8'), previous);
  } finally {
    env.cleanup();
  }
});

test('rehydrate restricts restore to the recorded backup name and contents', () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-ownership-');
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  const script = path.join(env.configDir, 'hooks', rehydrate.SCRIPT_FILENAME);
  const json = path.join(env.configDir, 'hooks.json');
  try {
    fs.mkdirSync(path.dirname(script));
    fs.writeFileSync(script, '# original\n');
    assert.equal(rehydrate.applyRehydrate(opts).ok, true);
    const cfg = modulesCfg.loadModulesConfig(opts);
    const originalPath = cfg.modules.rehydrate.preexistingScriptBackupPath;
    const hooks = fs.readFileSync(json);
    const current = fs.readFileSync(script);
    cfg.modules.rehydrate.preexistingScriptBackupPath = json;
    modulesCfg.saveModulesConfig(cfg, opts);
    for (const force of [false, true]) assert.equal(rehydrate.restoreRehydrate({ ...opts, force }).ok, false);
    cfg.modules.rehydrate.preexistingScriptBackupPath = originalPath;
    modulesCfg.saveModulesConfig(cfg, opts);
    fs.writeFileSync(originalPath, '# altered\n');
    for (const force of [false, true]) assert.equal(rehydrate.restoreRehydrate({ ...opts, force }).ok, false);
    assert.deepEqual(fs.readFileSync(json), hooks);
    assert.deepEqual(fs.readFileSync(script), current);
    assert.equal(fs.readFileSync(originalPath, 'utf8'), '# altered\n');
  } finally {
    env.cleanup();
  }
});

test('rehydrate retries failed initial capture and restores a preinstalled copy after upgrade', t => {
  const env = createTmpIsolatedEnv('ag-rh-capture-');
  t.after(() => env.cleanup());
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  const script = path.join(env.configDir, 'hooks', rehydrate.SCRIPT_FILENAME);
  const backup = script + '.pre-plugin.bak';
  const original = fs.readFileSync(path.join(__dirname, '..', 'rehydrate', rehydrate.SCRIPT_FILENAME));
  fs.mkdirSync(path.dirname(script));
  fs.writeFileSync(script, original);
  modulesCfg.loadModulesConfig(opts);
  const rename = fs.renameSync;
  const blocked = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === path.join(env.stateDir, 'modules.json')) throw new Error('simulated metadata failure');
    return rename(from, to);
  });
  assert.match(rehydrate.applyRehydrate(opts).error, /simulated metadata failure/);
  blocked.mock.restore();
  assert.equal(fs.existsSync(backup), false);
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);
  assert.deepEqual(fs.readFileSync(backup), original);
  opts.bundledScriptPath = path.join(env.root, 'v2.py');
  fs.writeFileSync(opts.bundledScriptPath, '# v2');
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);
  assert.equal(fs.readFileSync(script, 'utf8'), '# v2');
  assert.equal(rehydrate.restoreRehydrate(opts).ok, true);
  assert.deepEqual(fs.readFileSync(script), original);
});

test('rehydrate legacy installation can be disabled without a backup, but cannot restore', t => {
  const env = createTmpIsolatedEnv('ag-rh-legacy-');
  t.after(() => env.cleanup());
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  const script = path.join(env.configDir, 'hooks', rehydrate.SCRIPT_FILENAME);
  fs.mkdirSync(path.dirname(script));
  fs.writeFileSync(script, '# original');
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);
  const cfg = modulesCfg.loadModulesConfig(opts);
  delete cfg.modules.rehydrate.configRootId;
  delete cfg.modules.rehydrate.preexistingScriptBackupSha256;
  modulesCfg.saveModulesConfig(cfg, opts);
  fs.renameSync(script + '.pre-plugin.bak', script + '.moved');
  assert.equal(rehydrate.disableRehydrate(opts).ok, true);
  assert.equal(rehydrate.getRehydrateStatus(opts).status, 'disabled');
  assert.equal(rehydrate.restoreRehydrate(opts).errorKey, 'rehydrate.err.missingBackup');
});

test('legacy rehydrate baseline follows migrated config only with matching command, bundle and backup', () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-legacy-');
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  const script = path.join(env.configDir, 'hooks', rehydrate.SCRIPT_FILENAME);
  const json = path.join(env.configDir, 'hooks.json');
  try {
    fs.mkdirSync(path.dirname(script));
    fs.writeFileSync(script, '# original\n');
    assert.equal(rehydrate.applyRehydrate(opts).ok, true);
    const cfg = modulesCfg.loadModulesConfig(opts);
    delete cfg.modules.rehydrate.configRootId;
    delete cfg.modules.rehydrate.preexistingScriptBackupSha256;
    cfg.modules.rehydrate.preexistingScriptBackupPath = script + '.pre-plugin.bak';
    modulesCfg.saveModulesConfig(cfg, opts);
    const moved = path.join(env.root, 'moved');
    fs.renameSync(env.configDir, moved);
    fs.symlinkSync(moved, env.configDir, process.platform === 'win32' ? 'junction' : 'dir');
    const before = fs.readFileSync(json);
    const bundled = fs.readFileSync(script);
    fs.writeFileSync(json, '{}');
    assert.equal(rehydrate.applyRehydrate(opts).ok, false);
    fs.writeFileSync(json, before);
    fs.writeFileSync(script, '# different script\n');
    assert.equal(rehydrate.restoreRehydrate({ ...opts, force: true }).ok, false);
    fs.writeFileSync(script, bundled);
    const backup = script + '.pre-plugin.bak';
    fs.renameSync(backup, backup + '.moved');
    assert.equal(rehydrate.disableRehydrate(opts).ok, false);
    fs.renameSync(backup + '.moved', backup);
    assert.equal(rehydrate.disableRehydrate(opts).ok, true);
    const saved = modulesCfg.loadModulesConfig(opts).modules.rehydrate;
    assert.ok(saved.configRootId);
    assert.ok(saved.preexistingScriptBackupSha256);
    assert.equal(rehydrate.restoreRehydrate(opts).ok, true);
    assert.equal(fs.readFileSync(script, 'utf8'), '# original\n');
  } finally {
    env.cleanup();
  }
});

test('rehydrate does not transfer ownership when the same config link is retargeted', () => {
  const env = createTmpIsolatedEnv('ag-rehydrate-retarget-');
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  const configDir = path.join(env.root, 'logical-config');
  const secondDir = path.join(env.root, 'second-config');
  const opts = { configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  try {
    fs.symlinkSync(env.configDir, configDir, linkType);
    assert.equal(rehydrate.applyRehydrate(opts).ok, true);
    const script = path.join(secondDir, 'hooks', rehydrate.SCRIPT_FILENAME);
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.writeFileSync(script, '# second config\n');
    const json = path.join(secondDir, 'hooks.json');
    fs.writeFileSync(json, JSON.stringify({ [rehydrate.HOOK_NAME]: { enabled: true } }));
    const originalJson = fs.readFileSync(json, 'utf8');
    const initialState = fs.readFileSync(path.join(env.stateDir, 'modules.json'), 'utf8');
    fs.renameSync(configDir, path.join(env.root, 'old-link'));
    fs.symlinkSync(secondDir, configDir, linkType);
    for (const action of [rehydrate.applyRehydrate, rehydrate.disableRehydrate, rehydrate.restoreRehydrate,
      options => rehydrate.restoreRehydrate({ ...options, force: true })]) {
      assert.equal(action(opts).ok, false);
      assert.equal(fs.readFileSync(script, 'utf8'), '# second config\n');
      assert.equal(fs.readFileSync(json, 'utf8'), originalJson);
      assert.equal(fs.readFileSync(path.join(env.stateDir, 'modules.json'), 'utf8'), initialState);
    }
  } finally {
    env.cleanup();
  }
});

test('config root policy compares complete segments and native directory identities', (t) => {
  assert.equal(rehydrate.isPathWithinRoot('/home/config/..data', '/home/config', 'linux'), true);
  assert.equal(rehydrate.isPathWithinRoot('/home/config-old', '/home/config', 'linux'), false);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('/usr/..data', 'linux'), true);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('/private/etc/profile.d', 'darwin'), true);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('/private/var/folders/abc', 'darwin'), false);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('/library/Example', 'darwin'), true);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('\\\\?\\c:\\wInDoWs\\SysWOW64', 'win32'), true);
  assert.equal(rehydrate.isUnsafeConfigRootTarget('\\\\?\\D:\\shared\\config', 'win32'), false);
  assert.equal(rehydrate.isPathWithinRoot('D:\\cfg\\file', 'd:\\CFG', 'win32'), true);
  assert.equal(rehydrate.isPathWithinRoot('D:\\cfg\\file', 'c:\\cfg', 'win32'), false);

  const env = createTmpIsolatedEnv('ag-safe-root-');
  try {
    const alias = path.join(env.root, 'config');
    fs.symlinkSync(env.configDir, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const native = fs.realpathSync.native;
    const protectedPath = process.platform === 'win32' ? 'C:\\Program Files\\Example' : '/usr/example';
    t.mock.method(fs.realpathSync, 'native', (p, ...args) => p === alias ? protectedPath : native(p, ...args));
    const stat = fs.statSync;
    let inspected = false;
    t.mock.method(fs, 'statSync', (p, ...args) => {
      if (p === protectedPath) inspected = true;
      return stat(p === protectedPath ? env.configDir : p, ...args);
    });
    assert.equal(rehydrate.resolveSafeConfigRoot(alias).ok, false);
    assert.equal(rehydrate.resolveSafeConfigRoot(path.join(alias, 'new')).ok, false);
    assert.equal(inspected, false);
  } finally {
    env.cleanup();
  }
});

test('Windows resolves short and long names of a protected directory consistently', { skip: process.platform !== 'win32' }, t => {
  const env = createTmpIsolatedEnv('ag-short-name-');
  const previous = process.env.ProgramData;
  try {
    const name = execFileSync('cmd.exe', ['/d', '/c', 'for %I in (gemini-config) do @echo %~snxI'], {
      cwd: env.root, encoding: 'utf8', windowsHide: true
    }).trim();
    const shortPath = path.join(env.root, name);
    if (shortPath.toLowerCase() === env.configDir.toLowerCase()) return t.skip('8.3 names are disabled on this volume');
    assert.equal(fs.realpathSync.native(shortPath), fs.realpathSync.native(env.configDir));
    const alias = path.join(env.root, 'alias');
    fs.symlinkSync(shortPath, alias, 'junction');
    assert.equal(rehydrate.resolveSafeConfigRoot(alias).ok, true);
    process.env.ProgramData = env.configDir;
    assert.equal(rehydrate.resolveSafeConfigRoot(env.configDir).ok, false);
    assert.equal(rehydrate.resolveSafeConfigRoot(alias).ok, false);
    assert.equal(rehydrate.resolveSafeConfigRoot(path.join(alias, 'new')).ok, false);
  } finally {
    if (previous === undefined) delete process.env.ProgramData;
    else process.env.ProgramData = previous;
    env.cleanup();
  }
});

test('legacy migrated rehydrate can restore with skipPythonProbe or changed Python path', t => {
  const env = createTmpIsolatedEnv('ag-rh-legacy-py-');
  t.after(() => env.cleanup());
  const pyCmd = process.platform === 'win32' ? 'C:\\Program Files\\Python312\\python.exe' : '/opt/homebrew/bin/python3';
  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: pyCmd, version: '3.12' }) };
  const script = path.join(env.configDir, 'hooks', rehydrate.SCRIPT_FILENAME);
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '# original\n');
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);

  const cfg = modulesCfg.loadModulesConfig(opts);
  delete cfg.modules.rehydrate.configRootId;
  delete cfg.modules.rehydrate.preexistingScriptBackupSha256;
  cfg.modules.rehydrate.preexistingScriptBackupPath = script + '.pre-plugin.bak';
  modulesCfg.saveModulesConfig(cfg, opts);

  const moved = path.join(env.root, 'moved');
  fs.renameSync(env.configDir, moved);
  fs.symlinkSync(moved, env.configDir, process.platform === 'win32' ? 'junction' : 'dir');

  const json = path.join(env.configDir, 'hooks.json');
  const savedHooks = fs.readFileSync(json, 'utf8');
  const foreignHooks = JSON.parse(savedHooks);
  foreignHooks[rehydrate.HOOK_NAME].PreInvocation[0].command =
    rehydrate.buildHookCommand(pyCmd, path.join(env.root, 'other', 'hooks', rehydrate.SCRIPT_FILENAME));
  fs.writeFileSync(json, JSON.stringify(foreignHooks, null, 2));
  assert.equal(rehydrate.restoreRehydrate({ configDir: env.configDir, stateDir: env.stateDir, skipPythonProbe: true }).ok, false);

  fs.writeFileSync(json, savedHooks);
  const res = rehydrate.restoreRehydrate({ configDir: env.configDir, stateDir: env.stateDir, skipPythonProbe: true });
  assert.equal(res.ok, true);
  assert.equal(fs.readFileSync(script, 'utf8'), '# original\n');
});

test('rehydrate detects ancestor junction migration and protects retargeted legacy parent', t => {
  const env = createTmpIsolatedEnv('ag-rh-parent-junc-');
  t.after(() => env.cleanup());
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  const realGemini = path.join(env.root, 'real-gemini');
  const linkedGemini = path.join(env.root, 'linked-gemini');
  const otherGemini = path.join(env.root, 'other-gemini');
  fs.mkdirSync(path.join(realGemini, 'config'), { recursive: true });
  fs.symlinkSync(realGemini, linkedGemini, linkType);

  const configDir = path.join(linkedGemini, 'config');
  assert.equal(rehydrate.resolveSafeConfigRoot(configDir).isSymlink, true);

  const opts = { configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);

  const cfg = modulesCfg.loadModulesConfig(opts);
  delete cfg.modules.rehydrate.configRootId;
  delete cfg.modules.rehydrate.preexistingScriptBackupSha256;
  modulesCfg.saveModulesConfig(cfg, opts);

  const otherScript = path.join(otherGemini, 'config', 'hooks', rehydrate.SCRIPT_FILENAME);
  fs.mkdirSync(path.dirname(otherScript), { recursive: true });
  fs.writeFileSync(otherScript, '# other owner\n');
  fs.writeFileSync(path.join(otherGemini, 'config', 'hooks.json'), JSON.stringify({ [rehydrate.HOOK_NAME]: { enabled: true } }));

  fs.renameSync(linkedGemini, path.join(env.root, 'old-linked-gemini'));
  fs.symlinkSync(otherGemini, linkedGemini, linkType);

  assert.equal(rehydrate.applyRehydrate(opts).ok, false);
  assert.equal(rehydrate.disableRehydrate(opts).ok, false);
  assert.equal(rehydrate.restoreRehydrate(opts).ok, false);
  assert.equal(fs.readFileSync(otherScript, 'utf8'), '# other owner\n');
});

test('hasUnsafeChildPath handles Windows case/separator variants and failed first capture leaves .bak untouched', t => {
  const env = createTmpIsolatedEnv('ag-rh-child-bak-');
  t.after(() => env.cleanup());
  const hooks = path.join(env.configDir, 'hooks');
  const script = path.join(hooks, rehydrate.SCRIPT_FILENAME);
  const bak = script + '.bak';
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(script, '# custom-v1\n');
  fs.writeFileSync(bak, '# prior-archive\n');

  const physicalRoot = fs.realpathSync.native(env.configDir);
  if (process.platform === 'win32') {
    const altCasePath = path.join(physicalRoot, 'hooks', rehydrate.SCRIPT_FILENAME).replace(/^[A-Z]:/, m => m.toLowerCase()).replace(/\\/g, '/');
    assert.equal(rehydrate.hasUnsafeChildPath([altCasePath], physicalRoot, 'win32'), false);
  }

  const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: () => ({ ok: true, command: 'python' }) };
  modulesCfg.loadModulesConfig(opts);
  const rename = fs.renameSync;
  const blocked = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === path.join(env.stateDir, 'modules.json')) throw new Error('simulated baseline write fail');
    return rename(from, to);
  });
  assert.match(rehydrate.applyRehydrate(opts).error, /simulated baseline write fail/);
  blocked.mock.restore();

  assert.equal(fs.readFileSync(bak, 'utf8'), '# prior-archive\n');
  const historyFiles = fs.readdirSync(hooks).filter(f => f.startsWith(rehydrate.SCRIPT_FILENAME + '.bak.'));
  assert.deepEqual(historyFiles, []);
  assert.equal(rehydrate.applyRehydrate(opts).ok, true);
});

test('hasUnsafeChildPath tolerates case-insensitive APFS spelling on darwin while rejecting target drift', t => {
  const lstat = fs.lstatSync;
  const realNative = fs.realpathSync.native;
  t.mock.method(fs, 'lstatSync', (p, ...args) => {
    if (String(p).startsWith('/Users/alice/.gemini/config')) {
      return {
        isSymbolicLink: () => false,
        isDirectory: () => !String(p).endsWith('.py'),
        isFile: () => String(p).endsWith('.py')
      };
    }
    return lstat(p, ...args);
  });
  t.mock.method(fs.realpathSync, 'native', (p, ...args) => {
    if (p === '/Users/alice/.gemini/config/hooks') return '/Users/alice/.gemini/config/Hooks';
    if (p === '/Users/alice/.gemini/config/hooks/rehydrate_after_compact.py') {
      return '/Users/alice/.gemini/config/Hooks/rehydrate_after_compact.py';
    }
    if (p === '/Users/alice/.gemini/config/escape') return '/Users/alice/outside/escape';
    return realNative(p, ...args);
  });
  assert.equal(
    rehydrate.hasUnsafeChildPath(
      ['/Users/alice/.gemini/config/hooks/rehydrate_after_compact.py'],
      '/Users/alice/.gemini/config',
      'darwin'
    ),
    false
  );
  assert.equal(
    rehydrate.hasUnsafeChildPath(
      ['/Users/alice/.gemini/config/hooks/rehydrate_after_compact.py'],
      '/Users/alice/.gemini/config',
      'linux'
    ),
    true
  );
  assert.equal(
    rehydrate.hasUnsafeChildPath(
      ['/Users/alice/.gemini/config/escape'],
      '/Users/alice/.gemini/config',
      'darwin'
    ),
    true
  );
});

test('12. Issue #286: 外部同源 Hook 冲突平滑备份接管 (.external.bak) 与全链路打包清单验证', () => {
  const env = createTmpIsolatedEnv('ag-rh-ext-adopt-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  try {
    for (const [rel, needle] of [
      ['lib/install.js', 'silent_turn_nudge.py'],
      ['lib/native-plugin-installer.js', "'rehydrate/silent_turn_nudge.py'"],
      ['lib/meter-collector.js', "'rehydrate/silent_turn_nudge.py'"],
      ['scripts/package-release.js', "'rehydrate/silent_turn_nudge.py'"]
    ]) {
      const content = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
      assert.equal(content.includes(needle), true, `${rel} 必须包含 ${needle}`);
    }

    const hooksDir = path.join(env.configDir, 'hooks');
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const scriptPath = path.join(hooksDir, rehydrate.SCRIPT_FILENAME);
    fs.mkdirSync(hooksDir, { recursive: true });

    const externalScript = '# external agy-harness-hooks rehydrate script\nprint("{}")\n';
    fs.writeFileSync(scriptPath, externalScript, 'utf8');
    fs.writeFileSync(
      hooksJsonPath,
      JSON.stringify({
        herdr: { PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] }
      }, null, 2) + '\n',
      'utf8'
    );

    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' })
    };

    const applyRes = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.adoptedExternalBackup, true);
    assert.equal(applyRes.externalBackupPath, `${scriptPath}.external.bak`);
    assert.equal(fs.readFileSync(`${scriptPath}.external.bak`, 'utf8'), externalScript, '外部脚本必须完整备份至 .external.bak');
    assert.equal(applyRes.status.adoptedExternalBackup, true);
    assert.equal(applyRes.status.scriptMatchesBundled, true);
    assert.deepEqual(applyRes.status.otherHookNames, ['herdr']);

    const removeRes = rehydrate.restoreRehydrate({ ...opts, force: true });
    assert.equal(removeRes.ok, true);
    assert.equal(fs.existsSync(scriptPath), false);
    assert.equal(fs.readFileSync(`${scriptPath}.external.bak`, 'utf8'), externalScript, '卸载后必须保留 .external.bak');
    const hooksAfter = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.ok(hooksAfter.herdr, '无关 Hook herdr 必须完好保留');
    assert.equal(hooksAfter['post-compact-rehydrate'], undefined);
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('13. Issue #286: 防长链静默进度汇报 (antiSilenceNudge) 开关、GEMINI.md 外部块去重备份与无损剥离', () => {
  const env = createTmpIsolatedEnv('ag-nudge-lifecycle-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  try {
    assert.equal(modulesCfg.DEFAULT_CONFIG.modules.antiSilenceNudge.enabled, false, '防静默进度汇报默认必须关闭');

    const hooksDir = path.join(env.configDir, 'hooks');
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const nudgeScriptPath = path.join(hooksDir, rehydrate.NUDGE_SCRIPT_FILENAME);
    const geminiMdPath = rehydrate.resolveGeminiMdPath({ configDir: env.configDir });
    fs.mkdirSync(hooksDir, { recursive: true });

    const initialHooks = {
      herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] },
      'post-compact-rehydrate': { enabled: true, PreInvocation: [{ type: 'command', command: 'python rehydrate_after_compact.py', timeout: 10 }] }
    };
    fs.writeFileSync(hooksJsonPath, JSON.stringify(initialHooks, null, 2) + '\n', 'utf8');

    const extNudgeScript = '# external silent_turn_nudge.py from agy-harness-hooks\nprint("{}")\n';
    fs.writeFileSync(nudgeScriptPath, extNudgeScript, 'utf8');

    const userHeader = '# My Personal Rules\n- Keep answers concise.\n';
    const extBlock = [
      '<!-- BEGIN AGY-HARNESS-HOOKS:ANTI-SILENCE-NUDGE -->',
      '## Old External Anti-Silence Rule',
      '- Old rule body',
      '<!-- END AGY-HARNESS-HOOKS:ANTI-SILENCE-NUDGE -->'
    ].join('\n');
    const userFooter = '## Custom Footer\n- Always run tests.\n';
    const initialGeminiMd = `${userHeader}\n${extBlock}\n\n${userFooter}`;
    fs.writeFileSync(geminiMdPath, initialGeminiMd, 'utf8');

    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' })
    };

    const st0 = rehydrate.getAntiSilenceNudgeStatus(opts);
    assert.equal(st0.enabled, false);
    assert.equal(st0.externalGeminiMdConflict, true);

    const enableRes = rehydrate.applyAntiSilenceNudge(opts);
    assert.equal(enableRes.ok, true);
    assert.equal(enableRes.changed, true);
    assert.equal(enableRes.adoptedExternalBackup, true);
    assert.equal(enableRes.adoptedExternalGeminiMdBackup, true);
    assert.equal(enableRes.status.enabled, true);
    assert.equal(enableRes.status.geminiMdManaged, true);
    assert.equal(enableRes.status.externalGeminiMdConflict, false);

    assert.equal(fs.readFileSync(`${nudgeScriptPath}.external.bak`, 'utf8'), extNudgeScript);
    assert.equal(fs.readFileSync(`${geminiMdPath}.external.bak`, 'utf8'), initialGeminiMd);

    const hooksEnabled = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(hooksEnabled.herdr, initialHooks.herdr);
    assert.deepEqual(hooksEnabled['post-compact-rehydrate'], initialHooks['post-compact-rehydrate']);
    assert.equal(hooksEnabled['silent-turn-nudge'].enabled, true);
    assert.equal(hooksEnabled['silent-turn-nudge'].PreInvocation[0].timeout, 5);

    const mdAfterEnable = fs.readFileSync(geminiMdPath, 'utf8');
    assert.equal(mdAfterEnable.includes('AGY-HARNESS-HOOKS:ANTI-SILENCE-NUDGE'), false, '外部旧规则块必须被去重移除');
    assert.equal(mdAfterEnable.includes('AGY-CONTEXT-VIEWER:ANTI-SILENCE-NUDGE'), true, '必须写入本仓库规则块');
    assert.equal((mdAfterEnable.match(/BEGIN AGY-CONTEXT-VIEWER:ANTI-SILENCE-NUDGE/g) || []).length, 1, '规则块只能存在一份');
    assert.equal(mdAfterEnable.includes('Keep answers concise.'), true, '用户头部规则必须保留');
    assert.equal(mdAfterEnable.includes('Always run tests.'), true, '用户底部规则必须保留');

    const enableAgain = rehydrate.applyAntiSilenceNudge(opts);
    assert.equal(enableAgain.ok, true);
    assert.equal(enableAgain.changed, false);

    const disableRes = rehydrate.disableAntiSilenceNudge(opts);
    assert.equal(disableRes.ok, true);
    assert.equal(disableRes.changed, true);
    assert.equal(disableRes.status.enabled, false);
    assert.equal(disableRes.status.geminiMdManaged, false);
    assert.equal(fs.existsSync(nudgeScriptPath), false, '关闭后必须移除部署的 silent_turn_nudge.py');
    assert.equal(fs.existsSync(`${nudgeScriptPath}.external.bak`), true, '关闭后必须保留外部脚本备份');
    assert.equal(fs.existsSync(`${geminiMdPath}.external.bak`), true, '关闭后必须保留外部 GEMINI.md 备份');

    const hooksDisabled = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(hooksDisabled, initialHooks, '关闭后 hooks.json 必须精准保留 post-compact-rehydrate 与 herdr');

    const mdAfterDisable = fs.readFileSync(geminiMdPath, 'utf8');
    assert.equal(mdAfterDisable.includes('AGY-CONTEXT-VIEWER:ANTI-SILENCE-NUDGE'), false, '关闭后必须剥离规则块');
    assert.equal(mdAfterDisable.includes('Keep answers concise.'), true, '关闭后必须保留用户头部内容');
    assert.equal(mdAfterDisable.includes('Always run tests.'), true, '关闭后必须保留用户底部内容');
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('14. Issue #286: silent_turn_nudge.py 真实 Python 运行契约（<5 轮不注入、>=5 轮注入 1 次、不刷屏、时间与环境变量阈值）', (t) => {
  const scriptPath = path.join(__dirname, '..', 'rehydrate', 'silent_turn_nudge.py');
  assert.equal(fs.existsSync(scriptPath), true);
  const scriptText = fs.readFileSync(scriptPath, 'utf8');
  assert.equal(scriptText.includes('\r\n'), false, 'silent_turn_nudge.py 必须为纯 LF 换行');
  assert.equal(scriptText.endsWith('\n'), true);
  assert.ok(scriptText.startsWith('#!/usr/bin/env python3\n# SPDX-License-Identifier: MIT\n'));

  rehydrate.clearPythonProbeCache();
  const py = rehydrate.resolvePython310();
  if (!py.ok) {
    t.skip('本机未安装 Python 3.10+，跳过 silent_turn_nudge.py 运行时测试');
    return;
  }

  execFileSync(py.executable, ['-m', 'py_compile', scriptPath], { stdio: 'pipe', windowsHide: true });

  const fastOut = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
    input: '{}',
    encoding: 'utf8',
    windowsHide: true
  });
  assert.equal(fastOut.trim(), '{}');

  const env = createTmpIsolatedEnv('ag-nudge-py-');
  try {
    const cid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const logsDir = path.join(env.root, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const tPath = path.join(logsDir, 'transcript.jsonl');
    const payload = JSON.stringify({ transcriptPath: tPath, conversationId: cid });

    const runNudge = (extraEnv = {}) => {
      const raw = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
        input: payload,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, ...extraEnv }
      });
      return JSON.parse(raw.trim());
    };

    const makeSilentStep = (step, secOffset) => ({
      step_index: step,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: `2026-12-01T08:00:${String(secOffset).padStart(2, '0')}Z`,
      content: '',
      tool_calls: [{ name: 'read_file', args: { Path: '/tmp/a.js' } }]
    });

    const records4 = [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-01T08:00:00Z', content: 'Fix bug' },
      makeSilentStep(2, 2),
      makeSilentStep(3, 4),
      makeSilentStep(4, 6),
      makeSilentStep(5, 8)
    ];
    fs.writeFileSync(tPath, records4.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    assert.deepEqual(runNudge(), {}, '<5 轮静默工具调用时不得注入轻推');

    const records5 = [...records4, makeSilentStep(6, 10)];
    fs.writeFileSync(tPath, records5.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const out5 = runNudge();
    assert.equal(Array.isArray(out5.injectSteps), true, '连续 5 轮静默必须触发轻推注入');
    const msg5 = out5.injectSteps[0]?.systemMessage?.systemMessage || '';
    assert.ok(msg5.includes('[进度轻推]'), '轻推文案必须包含 [进度轻推] 标记');

    assert.deepEqual(runNudge(), {}, '同一静默段再次调用不得重复刷屏');
    const records6 = [
      ...records5,
      { step_index: 7, type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: '2026-12-01T08:00:11Z', content: msg5 },
      makeSilentStep(8, 12)
    ];
    fs.writeFileSync(tPath, records6.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    assert.deepEqual(runNudge(), {}, '包含 [进度轻推] 标记后继续静默不得再次刷屏');

    const recordsReset = [
      ...records6,
      { step_index: 9, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-01T08:00:15Z', content: '已完成第一步，继续排查测试。', tool_calls: [{ name: 'read_file', args: { Path: '/tmp/b.js' } }] },
      makeSilentStep(10, 17),
      makeSilentStep(11, 19)
    ];
    fs.writeFileSync(tPath, recordsReset.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const outEnv = runNudge({ AG_NUDGE_TURN_THRESHOLD: '2' });
    assert.equal(Array.isArray(outEnv.injectSteps), true, '助手汇报后的新静默段达到环境变量阈值应再次轻推 1 次');
    assert.ok((outEnv.injectSteps[0]?.systemMessage?.systemMessage || '').includes('[进度轻推]'));

    const recordsTime = [
      { step_index: 20, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-01T08:10:00Z', content: 'Run long task' },
      { step_index: 21, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-01T08:10:01Z', content: '', tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }] },
      { step_index: 22, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-01T08:11:10Z', content: '', tool_calls: [{ name: 'read_file', args: { Path: '/tmp/c.js' } }] }
    ];
    fs.writeFileSync(tPath, recordsTime.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const outTime = runNudge();
    assert.equal(Array.isArray(outTime.injectSteps), true, '连续静默超过 60 秒应触发轻推');
  } finally {
    env.cleanup();
  }
});

test('15. Issue #286: 渲染层防长链静默开关交互与 IPC 联动验证', async () => {
  const h = createRendererHarness();
  try {
    let nudgeStatus = {
      supported: true,
      enabled: false,
      status: 'not_installed',
      hookRegistered: false,
      hookEnabled: false,
      scriptInstalled: false,
      hooksFileValid: true,
      modulesConfigValid: true,
      pythonReady: true,
      pythonVersion: '3.12'
    };
    const calls = { status: 0, apply: 0, disable: 0 };

    h.sandbox.window.contextMeterAPI = {
      ...h.sandbox.window.contextMeterAPI,
      getEnhanceStatus: async () => ({ ok: true, data: { supported: true, summary: { promptTier: 0, chineseTitleMode: 'en' } } }),
      getModulesStatus: async () => ({ ok: true, data: { modules: { chinese: { enabled: false }, proxy: { enabled: false } } }, disk: {} }),
      getRehydrateStatus: async () => ({
        ok: true,
        data: { supported: true, status: 'not_installed', hooksFileValid: true, modulesConfigValid: true, pythonReady: true, otherHookNames: [] }
      }),
      getAntiSilenceNudgeStatus: async () => {
        calls.status++;
        return { ok: true, data: nudgeStatus };
      },
      applyAntiSilenceNudge: async () => {
        calls.apply++;
        nudgeStatus = { ...nudgeStatus, enabled: true, status: 'enabled', hookRegistered: true, hookEnabled: true, scriptInstalled: true };
        return { ok: true, changed: true, adoptedExternalBackup: true, status: nudgeStatus };
      },
      disableAntiSilenceNudge: async () => {
        calls.disable++;
        nudgeStatus = { ...nudgeStatus, enabled: false, status: 'not_installed', hookRegistered: false, hookEnabled: false, scriptInstalled: false };
        return { ok: true, changed: true, status: nudgeStatus };
      }
    };

    h.elements.get('btn-ctx-settings').click();
    await h.flush();
    assert.ok(calls.status >= 1, '打开设置后应查询防静默状态');
    assert.equal(h.elements.get('nudge-badge').textContent, '未开启');
    assert.equal(h.elements.get('btn-nudge-switch').getAttribute('aria-checked'), 'false');

    h.elements.get('btn-nudge-switch').click();
    await h.flush();
    assert.equal(calls.apply, 1);
    assert.equal(h.elements.get('nudge-badge').textContent, '已开启');
    assert.equal(h.elements.get('btn-nudge-switch').getAttribute('aria-checked'), 'true');
    assert.match(h.elements.get('nudge-result-text').textContent, /\.external\.bak/);

    h.elements.get('btn-nudge-switch').click();
    await h.flush();
    assert.equal(calls.disable, 1);
    assert.equal(h.elements.get('nudge-badge').textContent, '未开启');
    assert.equal(h.elements.get('btn-nudge-switch').getAttribute('aria-checked'), 'false');
  } finally {
    h.api.dispose();
  }
});

test('16. 瘦身去噪水合：零正文工具连调折叠、最新用户回合锚点、批量编辑追踪与活跃 PLAN 指针验证', (t) => {
  const scriptPath = path.join(__dirname, '..', 'rehydrate', 'rehydrate_after_compact.py');
  rehydrate.clearPythonProbeCache();
  const py = rehydrate.resolvePython310();
  if (!py.ok) {
    t.skip('本机未安装 Python 3.10+，跳过 Python 瘦身去噪测试');
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rh-slim-denoise-'));
  try {
    const wsDir = path.join(tmpRoot, 'workspace');
    fs.mkdirSync(path.join(wsDir, '.agents'), { recursive: true });
    fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });

    const planPath = path.join(wsDir, '.agents', 'active-plan.md');
    // Put >9KB of completed phases before open tasks to prove >8KB living plans still surface open items
    const longDoneHistory = Array.from({ length: 140 }, (_, i) => `- [x] Completed archive item #${i + 1}: verified baseline details padding`).join('\n');
    fs.writeFileSync(
      planPath,
      `# Active Living Plan\n- [x] Step 1 completed\n${longDoneHistory}\n- [ ] Step 2 verify stop hook\n- [ ] Step 3 run benchmark\n`,
      'utf8'
    );
    const bigFileA = path.join(wsDir, 'src', 'engine.js');
    const bigFileB = path.join(wsDir, 'src', 'helper.js');
    const cjkBoundaryFile = path.join(wsDir, 'src', 'cjk_boundary.js');
    const exact4kInvalidUtf8File = path.join(wsDir, 'src', 'exact_4096_bad_utf8.bin.txt');
    const dryRunOnlyFile = path.join(wsDir, 'src', 'dry_run_only.js');
    fs.writeFileSync(bigFileA, '// engine\n' + 'const x = 1;\n'.repeat(600), 'utf8');
    fs.writeFileSync(bigFileB, '// helper\n' + 'const y = 2;\n'.repeat(600), 'utf8');
    // Craft exact UTF-8 multibyte split across byte index 4095 (4094 ASCII + 3-byte CJK char spans 4094..4096)
    fs.writeFileSync(cjkBoundaryFile, 'a'.repeat(4094) + '中' + '\n// tail\n', 'utf8');
    // Craft exact 4096-byte file ending with truncated invalid UTF-8 lead byte 0xE4
    fs.writeFileSync(exact4kInvalidUtf8File, Buffer.concat([Buffer.alloc(4095, 0x61), Buffer.from([0xe4])]));
    fs.writeFileSync(dryRunOnlyFile, '// untouched dryRun file\n', 'utf8');

    const cid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const logsDir = path.join(tmpRoot, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const tPath = path.join(logsDir, 'transcript.jsonl');
    const fullPath = path.join(logsDir, 'transcript_full.jsonl');

    const records = [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-20T01:00:00Z', content: 'Initial task: analyze engine' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-20T01:00:05Z', content: 'Starting analysis.', tool_calls: [{ name: 'read_file', args: { Path: bigFileA } }] },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Showing lines 1-200 of 601\n' }
    ];
    // 12 consecutive zero-prose assistant tool-call steps (classic post-compact spam source)
    let step = 4;
    for (let i = 0; i < 12; i++) {
      records.push({
        step_index: step++,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: `2026-12-20T01:01:${String(i).padStart(2, '0')}Z`,
        content: '',
        tool_calls: [{ name: i % 2 === 0 ? 'read_file' : 'mcp_agy-fast_fast_batch_search', args: i % 2 === 0 ? { Path: bigFileB } : { queries: [] } }]
      });
      records.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'ok\n' });
    }
    records.push({
      step_index: step++,
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: '2026-12-20T01:05:00Z',
      content: 'Second turn: pivot to batch edit and run tests'
    });
    records.push({
      step_index: step++,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-20T01:05:10Z',
      content: 'Applying batch edits to engine.js, helper.js, and cjk_boundary.js now.',
      tool_calls: [
        {
          name: 'mcp_agy-fast_fast_apply_edits',
          args: {
            edits: [
              { path: 'src/engine.js', hunks: [] },
              { path: bigFileB, hunks: [] },
              { path: 'src/cjk_boundary.js', hunks: [] },
              { path: 'src/exact_4096_bad_utf8.bin.txt', hunks: [] }
            ]
          }
        },
        {
          name: 'mcp_agy-fast_fast_apply_edits',
          args: {
            dryRun: true,
            edits: [{ path: 'src/dry_run_only.js', hunks: [] }]
          }
        }
      ]
    });
    records.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'Applied 3 files\n' });
    records.push({ step_index: step++, type: 'GENERIC', status: 'DONE', content: 'Dry run ok\n' });
    records.push({ step_index: step++, type: 'CHECKPOINT', status: 'DONE', created_at: '2026-12-20T01:06:00Z', content: 'Compacted' });

    const jsonl = records.map(r => JSON.stringify(r)).join('\n') + '\n';
    fs.writeFileSync(tPath, jsonl, 'utf8');
    fs.writeFileSync(fullPath, jsonl, 'utf8');

    const rawOut = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: JSON.stringify({ transcriptPath: tPath, workspacePaths: [wsDir], conversationId: cid }),
      encoding: 'utf8',
      windowsHide: true
    });
    const out = JSON.parse(rawOut.trim());
    const msg = out.injectSteps[0]?.systemMessage?.systemMessage || '';

    assert.ok(Buffer.byteLength(msg, 'utf8') <= 14000, '瘦身输出必须控制在 14000 字节内');
    assert.ok(msg.includes('[LATEST ACTIVE USER TURN]'), '多轮对话必须在时间线标记 [LATEST ACTIVE USER TURN]');
    assert.ok(msg.includes('[Tool streak | steps 4-26: 12 calls'), '连续零正文工具调用必须折叠为单行 Tool streak 摘要');
    // Verify no zero-prose [Assistant | step X] block was emitted for steps 4..26
    const assistantMatches = [...msg.matchAll(/\[Assistant \| step (\d+)\]/g)].map(m => Number(m[1]));
    assert.deepEqual(assistantMatches, [2, 29], '仅保留含真实正文的 Assistant 步号，剔除全部零正文工具步骤');
    assert.ok(msg.includes('## 3. Active Plans, Skills & Spec Pointers'));
    assert.ok(msg.includes('.agents/active-plan.md'), '应自动探测工作区活跃计划指针');
    assert.ok(msg.includes('- [ ] Step 2 verify stop hook'), '活跃计划指针应摘要待办项');
    assert.ok(msg.includes('- [ ] Step 3 run benchmark'), '活跃计划指针应保留后续待办项');
    assert.equal(msg.includes('- [x] Step 1 completed'), false, '活跃计划指针不应塞入已完成项占用预算');
    assert.ok(msg.includes('- [modified] `src/engine.js`'), '应识别省略 args.cwd 时按 workspacePaths[0] 解析的相对路径修改');
    assert.ok(msg.includes('- [modified] `src/helper.js`'), '应识别 mcp_agy-fast_fast_apply_edits 的绝对路径修改');
    assert.ok(msg.includes('- [modified] `src/cjk_boundary.js`'), '4096 字节处截断 UTF-8 中文多字节字符的文件指针不得被静默丢弃');
    assert.equal(msg.includes('exact_4096_bad_utf8.bin.txt'), false, '恰好 4096 字节且末尾为非法截断 UTF-8 的文件必须被严格拒绝');
    assert.equal(msg.includes('dry_run_only.js'), false, 'dryRun: true 的编辑预览不得记入已修改文件');
    assert.equal(msg.includes('const x = 1;'), false, '默认 pointers 模式不应塞入截断源码正文');

    // Verify AGY_REHYDRATE_RESTORE_FILES=off suppresses sections 3 & 4
    const cidOff = 'aaaaaaaa-bbbb-cccc-dddd-ffffffffffff';
    const logsDirOff = path.join(tmpRoot, 'brain', cidOff, '.system_generated', 'logs');
    fs.mkdirSync(logsDirOff, { recursive: true });
    fs.writeFileSync(path.join(logsDirOff, 'transcript.jsonl'), jsonl, 'utf8');
    fs.writeFileSync(path.join(logsDirOff, 'transcript_full.jsonl'), jsonl, 'utf8');
    const rawOff = execFileSync(py.executable, ['-X', 'utf8', scriptPath], {
      input: JSON.stringify({ transcriptPath: path.join(logsDirOff, 'transcript.jsonl'), workspacePaths: [wsDir], conversationId: cidOff }),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, AGY_REHYDRATE_RESTORE_FILES: 'off' }
    });
    const offMsg = JSON.parse(rawOff.trim()).injectSteps[0]?.systemMessage?.systemMessage || '';
    assert.equal(offMsg.includes('## 3.'), false, 'RESTORE_FILES=off 应省略第 3 节');
    assert.equal(offMsg.includes('## 4.'), false, 'RESTORE_FILES=off 应省略第 4 节');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('17. Stop Hook 空回复 1-shot 恢复守护 (empty_response_guard.py) 全边界矩阵验证', (t) => {
  const guardPath = path.join(__dirname, '..', 'rehydrate', 'empty_response_guard.py');
  assert.equal(fs.existsSync(guardPath), true);
  const guardText = fs.readFileSync(guardPath, 'utf8');
  assert.equal(guardText.includes('\r\n'), false, 'empty_response_guard.py 应保持纯 LF 换行');
  assert.ok(
    guardText.startsWith('#!/usr/bin/env python3\n# SPDX-License-Identifier: MIT\n'),
    'empty_response_guard.py 必须带 MIT 头'
  );

  rehydrate.clearPythonProbeCache();
  const py = rehydrate.resolvePython310();
  if (!py.ok) {
    t.skip('本机未安装 Python 3.10+，跳过 Stop 守护 Python 契约测试');
    return;
  }

  execFileSync(py.executable, ['-m', 'py_compile', guardPath], { stdio: 'pipe', windowsHide: true });

  const runGuard = (payload, envExtra = {}) => {
    const raw = execFileSync(py.executable, ['-X', 'utf8', guardPath], {
      input: typeof payload === 'string' ? payload : JSON.stringify(payload),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, ...envExtra }
    });
    return JSON.parse(raw.trim());
  };

  assert.deepEqual(runGuard('{}'), {});
  assert.deepEqual(runGuard('\ufeff{}'), {});

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-empty-guard-test-'));
  try {
    const makeCase = (name, records) => {
      const dir = path.join(tmpRoot, name, '.system_generated', 'logs');
      fs.mkdirSync(dir, { recursive: true });
      const tp = path.join(dir, 'transcript.jsonl');
      fs.writeFileSync(tp, records.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
      return { dir, tp };
    };

    // Case A: trailing newline-only DONE response -> 1-shot continue, then anti-loop yield on same step & same turn
    const c1 = makeCase('case-newline', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-20T02:00:00Z', content: 'Summarize status' },
      { step_index: 2, type: 'CHECKPOINT', status: 'DONE', created_at: '2026-12-20T02:00:10Z', content: 'Compacted' },
      { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-20T02:00:15Z', content: '\n', tool_calls: [] }
    ]);
    const r1 = runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: c1.tp, conversationId: 'cid-a' });
    assert.equal(r1.decision, 'continue', '末尾空换行 DONE 无工具调用必须触发 1-shot continue');
    assert.match(r1.reason, /EMPTY-RESPONSE RECOVERY GUARD/);

    // Repeat same step -> must yield {}
    const r1Repeat = runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: c1.tp, conversationId: 'cid-a' });
    assert.deepEqual(r1Repeat, {}, '同一步号重复触发必须放行以防死循环');

    // New empty step in the SAME user turn -> must yield {} (max 1 retry per turn by default)
    fs.appendFileSync(
      c1.tp,
      JSON.stringify({ step_index: 4, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-20T02:00:25Z', content: '   \t\n', tool_calls: [] }) + '\n',
      'utf8'
    );
    const r1SameTurn = runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: c1.tp, conversationId: 'cid-a' });
    assert.deepEqual(r1SameTurn, {}, '同一用户回合再次空回复必须停止重试');

    // New USER_INPUT turn followed by empty thinking-only response -> allowed 1-shot recovery again
    fs.appendFileSync(
      c1.tp,
      [
        JSON.stringify({ step_index: 5, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-20T02:01:00Z', content: 'Next question' }),
        JSON.stringify({
          step_index: 6,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-20T02:01:05Z',
          content: [{ type: 'thinking', text: 'internal thought only' }],
          tool_calls: []
        })
      ].join('\n') + '\n',
      'utf8'
    );
    const r1NewTurn = runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: c1.tp, conversationId: 'cid-a' });
    assert.equal(r1NewTurn.decision, 'continue', '新用户回合出现仅 thinking 无可见文本空回复应恢复 1 次');

    // Case B: Non-trigger conditions must all yield {}
    const cEmpty = makeCase('case-nontrigger', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Hi' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'USER_CANCELED', transcriptPath: cEmpty.tp }), {}, 'USER_CANCELED 不得触发');
    assert.deepEqual(runGuard({ terminationReason: 'ERROR', transcriptPath: cEmpty.tp }), {}, 'ERROR 不得触发');
    assert.deepEqual(runGuard({ transcriptPath: cEmpty.tp }), {}, '缺失 terminationReason 不得触发');
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', fullyIdle: false, transcriptPath: cEmpty.tp }), {}, 'fullyIdle=false 不得触发');
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: true, transcriptPath: cEmpty.tp }), {}, 'continuationActive=true 不得触发');
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cEmpty.tp }, { AGY_EMPTY_GUARD_DISABLED: '1' }), {}, '环境变量禁用时不得触发');
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: '../escape/transcript.jsonl' }), {}, '非法相对路径不得触发');

    const cNormal = makeCase('case-normal', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Hi' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: 'All done!', tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cNormal.tp }), {}, '正常非空回复不得触发');

    const cWithTools = makeCase('case-tools', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Hi' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [{ name: 'read_file', args: {} }] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cWithTools.tp }), {}, '含 tool_calls 的步骤不得触发');

    const cNotDone = makeCase('case-not-done', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Hi' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'ERROR', content: '', tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cNotDone.tp }), {}, '非 DONE 状态不得触发');

    const cTrailingUser = makeCase('case-trailing-user', [
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [] },
      { step_index: 2, type: 'USER_INPUT', status: 'DONE', content: 'Wait' }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cTrailingUser.tp }), {}, '末尾为 USER_INPUT 不得触发');

    // Subagent / workflow agent that already reported via send_message or finish -> normal silent exit, must yield {}
    const cSubagentSend = makeCase('case-subagent-send', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Review PR' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [{ name: 'send_message', args: { Recipient: 'parent', Message: 'done' } }] },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Message sent.' },
      { step_index: 4, type: 'PLANNER_RESPONSE', status: 'DONE', content: '\n', tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cSubagentSend.tp }), {}, '同回合已调用 send_message 的子代理静默收尾不得误触');

    const cWorkflowFinish = makeCase('case-workflow-finish', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Execute stage' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [{ name: 'finish', args: { summary: 'ok' } }] },
      { step_index: 3, type: 'GENERIC', status: 'DONE', content: 'Finished.' },
      { step_index: 4, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cWorkflowFinish.tp }), {}, '同回合已调用 finish 的工作流代理静默收尾不得误触');

    const cTruncContent = makeCase('case-trunc-content', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Report' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '', truncated_fields: ['content'], tool_calls: [] }
    ]);
    assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cTruncContent.tp }), {}, 'truncated_fields 含 content 时不得误判为空回复');
    assert.deepEqual(runGuard({ hookEventName: 'PreInvocation', terminationReason: 'NO_TOOL_CALL', transcriptPath: cEmpty.tp }), {}, '非 Stop 事件不得触发');

    // Case C: Symlinked state path must fail-closed without overwriting target
    const cSym = makeCase('case-symlink', [
      { step_index: 1, type: 'USER_INPUT', status: 'DONE', content: 'Hi' },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '\n', tool_calls: [] }
    ]);
    const victim = path.join(tmpRoot, 'victim.json');
    fs.writeFileSync(victim, '{"keep":true}\n', 'utf8');
    const stateFile = path.join(cSym.dir, 'empty_response_guard_state.json');
    let linked = false;
    try {
      fs.symlinkSync(victim, stateFile, 'file');
      linked = true;
    } catch {}
    if (linked) {
      assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cSym.tp }), {});
      assert.equal(fs.readFileSync(victim, 'utf8'), '{"keep":true}\n');
    } else {
      const jDir = path.join(tmpRoot, 'j-target');
      fs.mkdirSync(jDir, { recursive: true });
      fs.symlinkSync(jDir, stateFile, 'junction');
      assert.deepEqual(runGuard({ terminationReason: 'NO_TOOL_CALL', transcriptPath: cSym.tp }), {});
      assert.deepEqual(fs.readdirSync(jDir), []);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('18. 插件级 Stop 守护注册/清理生命周期与 syncManagedRehydrateUpgrade 平滑升级验证', () => {
  const env = createTmpIsolatedEnv('ag-rh-stop-upgrade-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  try {
    const hooksDir = path.join(env.configDir, 'hooks');
    const hooksJsonPath = path.join(env.configDir, 'hooks.json');
    const mainScript = path.join(hooksDir, rehydrate.SCRIPT_FILENAME);
    const guardScript = path.join(hooksDir, rehydrate.EMPTY_GUARD_SCRIPT_FILENAME);
    fs.mkdirSync(hooksDir, { recursive: true });

    const siblingHooks = {
      herdr: { PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] }
    };
    fs.writeFileSync(hooksJsonPath, JSON.stringify(siblingHooks, null, 2) + '\n', 'utf8');

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const opts = { configDir: env.configDir, stateDir: env.stateDir, _pythonProbe: mockPy };

    // 1. Apply deploys both rehydrate_after_compact.py and empty_response_guard.py and registers PreInvocation + Stop
    const applyRes = rehydrate.applyRehydrate(opts);
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.status.emptyGuardRegistered, true);
    assert.equal(applyRes.status.emptyGuardInstalled, true);
    assert.equal(applyRes.status.emptyGuardMatchesBundled, true);
    assert.equal(fs.existsSync(guardScript), true);

    const hooksAfterApply = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.equal(hooksAfterApply['post-compact-rehydrate'].PreInvocation.length, 1);
    assert.equal(hooksAfterApply['post-compact-rehydrate'].Stop.length, 1);
    assert.ok(hooksAfterApply['post-compact-rehydrate'].Stop[0].command.includes('empty_response_guard.py'));
    assert.deepEqual(hooksAfterApply.herdr, siblingHooks.herdr);

    // 2. Simulate legacy managed plugin user (official older bundled script + missing Stop entry + orphaned native bin)
    const legacyOfficialContent = Buffer.from('#!/usr/bin/env python3\n# official legacy v1.1.69 script\nprint("{}")\n', 'utf8');
    const legacyOfficialSha = crypto.createHash('sha256').update(legacyOfficialContent).digest('hex');
    const orphanNativeBin = path.join(hooksDir, `acv-rehydrate-abcdef012345${process.platform === 'win32' ? '.exe' : ''}`);
    fs.writeFileSync(orphanNativeBin, 'stale-native-binary', 'utf8');
    fs.writeFileSync(mainScript, legacyOfficialContent);
    fs.rmSync(guardScript, { force: true });
    delete hooksAfterApply['post-compact-rehydrate'].Stop;
    fs.writeFileSync(hooksJsonPath, JSON.stringify(hooksAfterApply, null, 2) + '\n', 'utf8');

    const stBeforeUpgrade = rehydrate.getRehydrateStatus(opts);
    assert.equal(stBeforeUpgrade.scriptMatchesBundled, false);
    assert.equal(stBeforeUpgrade.emptyGuardRegistered, false);
    assert.equal(stBeforeUpgrade.emptyGuardInstalled, false);

    // 2a. If user manually edited rehydrate_after_compact.py (unrecognized SHA), startup auto-upgrade MUST NOT silently overwrite it!
    fs.writeFileSync(mainScript, '#!/usr/bin/env python3\n# user custom local tweaks\n', 'utf8');
    const upgSkipUserEdited = rehydrate.syncManagedRehydrateUpgrade({ ...opts, _legacyBundledSha256s: [legacyOfficialSha] });
    assert.equal(upgSkipUserEdited.ok, true);
    assert.equal(upgSkipUserEdited.upgraded, false, '用户手工改过的 rehydrate 脚本不得在启动时被静默覆写');
    assert.equal(fs.readFileSync(mainScript, 'utf8'), '#!/usr/bin/env python3\n# user custom local tweaks\n');

    // 2b. Recognized official legacy bundled script upgrades seamlessly without false external or .bak backup and cleans orphaned native binary
    fs.writeFileSync(mainScript, legacyOfficialContent);
    const upg1 = rehydrate.syncManagedRehydrateUpgrade({ ...opts, _legacyBundledSha256s: [legacyOfficialSha] });
    assert.equal(upg1.ok, true);
    assert.equal(upg1.upgraded, true);
    assert.equal(upg1.backupPath, null, '已托管旧版官方脚本自动升级不应创建冗余 .bak 备份');
    assert.equal(fs.existsSync(`${mainScript}.bak`), false, '官方托管脚本自动升级不得生成多余 .bak 文件');
    assert.equal(upg1.adoptedExternalBackup, false, '已托管旧版官方脚本自动升级不应误报外部第三方脚本接管');
    assert.equal(upg1.status.scriptMatchesBundled, true);
    assert.equal(upg1.status.emptyGuardRegistered, true);
    assert.equal(upg1.status.emptyGuardInstalled, true);
    assert.equal(upg1.status.emptyGuardMatchesBundled, true);
    assert.equal(fs.existsSync(orphanNativeBin), false, '从原生降级/升级到 Python 后必须清理残留 acv-rehydrate-* 二进制');

    // 2c. If user manually edited empty_response_guard.py, startup auto-upgrade MUST NOT overwrite it either
    fs.writeFileSync(guardScript, '#!/usr/bin/env python3\n# user custom stop guard\n', 'utf8');
    const upgSkipCustomGuard = rehydrate.syncManagedRehydrateUpgrade(opts);
    assert.equal(upgSkipCustomGuard.ok, true);
    assert.equal(upgSkipCustomGuard.upgraded, false, '用户手工改过的 empty_response_guard.py 不得在启动时被静默覆写');
    assert.equal(fs.readFileSync(guardScript, 'utf8'), '#!/usr/bin/env python3\n# user custom stop guard\n');
    // Restore bundled guard for remaining checks
    const applyRestoreGuard = rehydrate.applyRehydrate(opts);
    assert.equal(applyRestoreGuard.ok, true);
    assert.equal(fs.existsSync(guardScript + rehydrate.EXTERNAL_BAK_SUFFIX), true, '手动重新应用覆盖自定义守护脚本时应保留 .external.bak');

    // Idempotent second call
    const upg2 = rehydrate.syncManagedRehydrateUpgrade(opts);
    assert.equal(upg2.ok, true);
    assert.equal(upg2.upgraded, false);

    // 3. If user customizes post-compact-rehydrate with extra event keys, auto-upgrade must skip politely
    const customHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    customHooks['post-compact-rehydrate'].PreToolUse = [{ type: 'command', command: 'custom-tool', timeout: 5 }];
    fs.writeFileSync(hooksJsonPath, JSON.stringify(customHooks, null, 2) + '\n', 'utf8');
    fs.writeFileSync(mainScript, '# user tweaked while custom hook active\n', 'utf8');
    const upgSkipCustom = rehydrate.syncManagedRehydrateUpgrade(opts);
    assert.equal(upgSkipCustom.ok, true);
    assert.equal(upgSkipCustom.upgraded, false, '非纯插件托管结构必须跳过自动升级');
    assert.equal(fs.readFileSync(mainScript, 'utf8'), '# user tweaked while custom hook active\n');

    // Restore managed hooks.json entry and verify disable skips upgrade, then restore cleans up guard script
    delete customHooks['post-compact-rehydrate'].PreToolUse;
    fs.writeFileSync(hooksJsonPath, JSON.stringify(customHooks, null, 2) + '\n', 'utf8');
    rehydrate.disableRehydrate(opts);
    const upgSkipDisabled = rehydrate.syncManagedRehydrateUpgrade(opts);
    assert.equal(upgSkipDisabled.ok, true);
    assert.equal(upgSkipDisabled.upgraded, false, '停用状态下必须跳过自动升级');

    fs.writeFileSync(guardScript, '# custom modified guard\n', 'utf8');
    const restoreRes = rehydrate.restoreRehydrate({ ...opts, force: true });
    assert.equal(restoreRes.ok, true);
    assert.equal(fs.existsSync(guardScript), false, '卸载必须移除 empty_response_guard.py');
    assert.equal(fs.readFileSync(`${guardScript}.bak`, 'utf8'), '# custom modified guard\n', '用户修改过的守护脚本卸载前应备份 .bak');
    const finalHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    assert.deepEqual(finalHooks, siblingHooks);
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('19. Symlink configDir + 无 configRootId 的旧版官方用户可无损升级且仍拦截陌生脚本', () => {
  const env = createTmpIsolatedEnv('ag-rh-symlink-legacy-upg-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  try {
    const realTarget = path.join(env.root, 'real-gemini-config');
    const linkConfig = path.join(env.root, 'linked-gemini-config');
    fs.mkdirSync(path.join(realTarget, 'hooks'), { recursive: true });
    fs.symlinkSync(realTarget, linkConfig, process.platform === 'win32' ? 'junction' : 'dir');

    const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const baseOpts = { configDir: linkConfig, stateDir: env.stateDir, _pythonProbe: mockPy };
    assert.equal(rehydrate.applyRehydrate(baseOpts).ok, true);

    // Downgrade to simulate a pre-configRootId official installation (v1.0.3–v1.1.69) on a symlinked configDir
    const hooksJsonPath = path.join(linkConfig, 'hooks.json');
    const mainScript = path.join(linkConfig, 'hooks', rehydrate.SCRIPT_FILENAME);
    const guardScript = path.join(linkConfig, 'hooks', rehydrate.EMPTY_GUARD_SCRIPT_FILENAME);
    const legacyContent = Buffer.from('#!/usr/bin/env python3\n# simulated legacy official bundled script\nprint("{}")\n', 'utf8');
    const legacySha = crypto.createHash('sha256').update(legacyContent).digest('hex');

    fs.writeFileSync(mainScript, legacyContent);
    fs.rmSync(guardScript, { force: true });
    const hooksData = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    delete hooksData['post-compact-rehydrate'].Stop;
    fs.writeFileSync(hooksJsonPath, JSON.stringify(hooksData, null, 2) + '\n', 'utf8');

    const cfg = modulesCfg.loadModulesConfig({ stateDir: env.stateDir });
    delete cfg.modules.rehydrate.configRootId;
    modulesCfg.saveModulesConfig(cfg, { stateDir: env.stateDir });

    // Unknown/tampered script: startup auto-upgrade politely skips without overwriting,
    // AND explicit applyRehydrate still strictly blocks with symlinkBlocked when configRootId is absent!
    fs.writeFileSync(mainScript, '# unknown tampered script\n', 'utf8');
    const skipTampered = rehydrate.syncManagedRehydrateUpgrade({ ...baseOpts, _legacyBundledSha256s: [legacySha] });
    assert.equal(skipTampered.ok, true);
    assert.equal(skipTampered.upgraded, false);
    const blockedRes = rehydrate.applyRehydrate({ ...baseOpts, _legacyBundledSha256s: [legacySha] });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.errorKey, 'rehydrate.err.symlinkBlocked');

    // Recognized official legacy script upgrades cleanly, deploys Stop guard, and records configRootId
    fs.writeFileSync(mainScript, legacyContent);
    const okRes = rehydrate.syncManagedRehydrateUpgrade({ ...baseOpts, _legacyBundledSha256s: [legacySha] });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.upgraded, true);
    assert.equal(okRes.status.scriptMatchesBundled, true);
    assert.equal(okRes.status.emptyGuardRegistered, true);
    assert.equal(okRes.status.emptyGuardInstalled, true);
    const updatedCfg = modulesCfg.loadModulesConfig({ stateDir: env.stateDir });
    assert.ok(updatedCfg.modules.rehydrate.configRootId, '升级后必须补齐 configRootId 绑定');
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('20. Windows CRLF 旧版官方脚本 (v1.0.3–v1.1.69) 内置 SHA-256 自动无损升级且不创建 .external.bak', (t) => {
  const LEGACY_LF_SHA = 'd4b73dabc56900b2f235f35411d4fc944bde625893762c3bbe318add7ca59ab8';
  const LEGACY_CRLF_SHA = '30d84cd97126dd99df5053c2d9a5eb9c4389f5c666aab43e231c5c9044ae6f2e';
  assert.equal(Array.isArray(rehydrate.LEGACY_BUNDLED_REHYDRATE_SHA256S), true);
  assert.equal(rehydrate.LEGACY_BUNDLED_REHYDRATE_SHA256S.includes(LEGACY_LF_SHA), true, '内置列表必须包含旧版 LF SHA-256');
  assert.equal(rehydrate.LEGACY_BUNDLED_REHYDRATE_SHA256S.includes(LEGACY_CRLF_SHA), true, '内置列表必须包含旧版 Windows CRLF SHA-256');

  // Retrieve authentic historical v1.0.3–v1.1.69 script blob from git if available
  const repoRoot = path.join(__dirname, '..');
  let rawLegacy = null;
  for (const spec of ['origin/main:rehydrate/rehydrate_after_compact.py', '58d8ff0124580e214dd91daca1b97df969ff07b0:rehydrate/rehydrate_after_compact.py']) {
    try {
      rawLegacy = execFileSync('git', ['show', spec], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      if (rawLegacy && rawLegacy.length > 0) break;
    } catch {}
  }
  if (!rawLegacy) {
    t.skip('当前环境缺少历史 git 对象，跳过真实 CRLF 历史脚本升级端到端断言');
    return;
  }

  const legacyLf = Buffer.from(rawLegacy.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  const legacyCrlf = Buffer.from(legacyLf.toString('utf8').replace(/\n/g, '\r\n'), 'utf8');
  assert.equal(crypto.createHash('sha256').update(legacyLf).digest('hex'), LEGACY_LF_SHA);
  assert.equal(crypto.createHash('sha256').update(legacyCrlf).digest('hex'), LEGACY_CRLF_SHA);

  for (const useSymlink of [false, true]) {
    const env = createTmpIsolatedEnv(`ag-rh-crlf-legacy-${useSymlink ? 'sym' : 'dir'}-`);
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_METER_STATE_DIR = env.stateDir;
    try {
      let targetConfigDir = env.configDir;
      if (useSymlink) {
        const realTarget = path.join(env.root, 'real-gemini-config');
        const linkConfig = path.join(env.root, 'linked-gemini-config');
        fs.mkdirSync(path.join(realTarget, 'hooks'), { recursive: true });
        fs.symlinkSync(realTarget, linkConfig, process.platform === 'win32' ? 'junction' : 'dir');
        targetConfigDir = linkConfig;
      }

      const mockPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
      const opts = { configDir: targetConfigDir, stateDir: env.stateDir, _pythonProbe: mockPy };
      assert.equal(rehydrate.applyRehydrate(opts).ok, true);

      // Downgrade into a genuine legacy Windows CRLF managed install (no deployedScriptSha256, no Stop hook, and optionally no configRootId)
      const hooksJsonPath = path.join(targetConfigDir, 'hooks.json');
      const mainScript = path.join(targetConfigDir, 'hooks', rehydrate.SCRIPT_FILENAME);
      const guardScript = path.join(targetConfigDir, 'hooks', rehydrate.EMPTY_GUARD_SCRIPT_FILENAME);
      fs.writeFileSync(mainScript, legacyCrlf);
      fs.rmSync(guardScript, { force: true });
      fs.rmSync(mainScript + rehydrate.EXTERNAL_BAK_SUFFIX, { force: true });

      const hooksData = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
      delete hooksData['post-compact-rehydrate'].Stop;
      fs.writeFileSync(hooksJsonPath, JSON.stringify(hooksData, null, 2) + '\n', 'utf8');

      const cfg = modulesCfg.loadModulesConfig({ stateDir: env.stateDir });
      delete cfg.modules.rehydrate.deployedScriptSha256;
      delete cfg.modules.rehydrate.deployedEmptyGuardSha256;
      if (useSymlink) delete cfg.modules.rehydrate.configRootId;
      modulesCfg.saveModulesConfig(cfg, { stateDir: env.stateDir });

      // Seed a pre-existing user .bak to prove official CRLF auto-upgrade leaves user backups untouched
      const userBakContent = '# preserved user manual backup\n';
      fs.writeFileSync(`${mainScript}.bak`, userBakContent, 'utf8');

      // When no runtime (neither Python 3.10+ nor compatible native engine) is available, auto-upgrade must skip cleanly
      const noRuntimeRes = rehydrate.syncManagedRehydrateUpgrade({
        configDir: targetConfigDir,
        stateDir: env.stateDir,
        _pythonProbe: () => ({ ok: false, command: null, executable: null, version: null }),
        _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
      });
      assert.equal(noRuntimeRes.ok, true);
      assert.equal(noRuntimeRes.upgraded, false, '无可用运行时时应礼貌跳过自动升级而非报错');

      // Must upgrade via built-in LEGACY_BUNDLED_REHYDRATE_SHA256S (no _legacyBundledSha256s override)
      const upgRes = rehydrate.syncManagedRehydrateUpgrade(opts);
      assert.equal(upgRes.ok, true, `CRLF 旧版升级失败 (symlink=${useSymlink}): ${upgRes.error || ''}`);
      assert.equal(upgRes.upgraded, true, `CRLF 旧版脚本应触发自动升级 (symlink=${useSymlink})`);
      assert.equal(upgRes.backupPath, null, 'CRLF 旧版官方脚本升级不得创建新的 .bak 归档');
      assert.equal(upgRes.adoptedExternalBackup, false, 'CRLF 旧版官方脚本升级不得误判为外部脚本');
      assert.equal(upgRes.externalBackupPath, null, 'CRLF 旧版官方脚本升级不得返回 externalBackupPath');
      assert.equal(
        fs.existsSync(mainScript + rehydrate.EXTERNAL_BAK_SUFFIX),
        false,
        'CRLF 旧版官方脚本升级不得创建多余的 .external.bak'
      );
      assert.equal(fs.readFileSync(`${mainScript}.bak`, 'utf8'), userBakContent, 'CRLF 旧版官方脚本升级不得覆盖用户原有 .bak');
      assert.deepEqual(
        fs.readdirSync(path.dirname(mainScript)).filter((f) => f.startsWith(`${rehydrate.SCRIPT_FILENAME}.bak.`)),
        [],
        'CRLF 旧版官方脚本升级不得把用户原有 .bak 挤成 .bak.<sha8>'
      );
      assert.equal(upgRes.status.scriptMatchesBundled, true);
      assert.equal(upgRes.status.emptyGuardRegistered, true);
      assert.equal(upgRes.status.emptyGuardInstalled, true);
      assert.equal(upgRes.status.emptyGuardMatchesBundled, true);
    } finally {
      if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
      else delete process.env.AG_METER_STATE_DIR;
      env.cleanup();
    }
  }
});
