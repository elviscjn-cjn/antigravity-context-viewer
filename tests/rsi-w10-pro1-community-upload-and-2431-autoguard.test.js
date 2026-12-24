'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const communitySubmit = require('../lib/meter-community-submit');
const liveHost = require('../lib/live-host');
const hostTransport = require('../src/renderer/host-transport');
const modularInstaller = require('../lib/modular-installer');
const hostGuard = require('../lib/host-guard');
const { install } = require('../lib/install');
const { builtinAsar } = require('../lib/asar-engine');
const { inspectHostRecoveryState } = require('../lib/host-recovery');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');

const ROOT = path.resolve(__dirname, '..');

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);
const JPEG_BYTES = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'binary');
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x1A, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii'),
  Buffer.from([0x0E, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9D, 0x01, 0x2A])
]);

const SAMPLE_HOST_UTILS = `"use strict";
exports.loadHubWindowUrl = loadHubWindowUrl;
async function loadHubWindowUrl(win, targetUrl, options) {
    await win.loadURL(targetUrl);
}
function setupNodeWrapper(env) {
    return env;
}
function createWindow(url, storageManager, options) {
    const windowOptions = {
        titleBarStyle: 'hidden',
    };
    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });
    return win;
}
`;

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function createHostAsarFixture(dir, version) {
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, `src-${version}-${crypto.randomBytes(3).toString('hex')}`);
  fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'utils.js'), SAMPLE_HOST_UTILS, 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
  const out = path.join(dir, 'app.asar');
  await builtinAsar.createPackage(src, out);
  fs.rmSync(src, { recursive: true, force: true });
  return out;
}

function createMockGithubUploadServer(state = {}) {
  const ctx = {
    login: state.login || 'alice-dev',
    repoExists: Boolean(state.repoExists),
    repoPrivate: Boolean(state.repoPrivate),
    defaultBranch: state.defaultBranch || 'main',
    calls: [],
    createdRepos: [],
    uploadedFiles: []
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsedBody = null;
      try { parsedBody = rawBody ? JSON.parse(rawBody) : null; } catch { parsedBody = null; }
      const urlPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      ctx.calls.push({ method: req.method, path: urlPath, auth: req.headers.authorization || '', body: parsedBody });

      if (req.method === 'GET' && urlPath === '/user') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ login: ctx.login }));
        return;
      }

      const repoMatch = /^\/repos\/([^/]+)\/([^/]+)$/.exec(urlPath);
      if (req.method === 'GET' && repoMatch) {
        if (!ctx.repoExists) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: repoMatch[2],
          full_name: `${repoMatch[1]}/${repoMatch[2]}`,
          private: ctx.repoPrivate,
          default_branch: ctx.defaultBranch
        }));
        return;
      }

      if (req.method === 'POST' && urlPath === '/user/repos') {
        ctx.repoExists = true;
        ctx.repoPrivate = Boolean(parsedBody?.private);
        ctx.createdRepos.push(parsedBody);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: parsedBody?.name || 'acv-community-assets',
          full_name: `${ctx.login}/${parsedBody?.name || 'acv-community-assets'}`,
          private: ctx.repoPrivate,
          default_branch: ctx.defaultBranch
        }));
        return;
      }

      const putMatch = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(urlPath);
      if (req.method === 'PUT' && putMatch) {
        const objectPath = putMatch[3];
        ctx.uploadedFiles.push({
          owner: putMatch[1],
          repo: putMatch[2],
          path: objectPath,
          message: parsedBody?.message || '',
          contentLength: typeof parsedBody?.content === 'string' ? parsedBody.content.length : 0
        });
        const downloadUrl = `https://raw.githubusercontent.com/${putMatch[1]}/${putMatch[2]}/${ctx.defaultBranch}/${objectPath}`;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          content: {
            name: path.basename(objectPath),
            path: objectPath,
            download_url: downloadUrl
          }
        }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  return {
    ctx,
    server,
    start: async () => {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      return `http://127.0.0.1:${server.address().port}`;
    },
    stop: async () => {
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

function createMockReqRes({ method = 'POST', url = '/runtime-info', headers = {}, body = '{}' } = {}) {
  const listeners = {};
  const req = {
    method,
    url,
    headers,
    on(ev, cb) {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    destroy() {}
  };
  let statusCode = 200;
  const resHeaders = {};
  let bodyText = '';
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const res = {
    headersSent: false,
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    writeHead(code, hdrs) {
      statusCode = code;
      this.headersSent = true;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[String(k).toLowerCase()] = v;
        }
      }
    },
    end(chunk = '') {
      if (chunk) bodyText += String(chunk);
      this.headersSent = true;
      resolveDone({ statusCode, headers: resHeaders, bodyText });
    }
  };
  const emit = () => {
    for (const cb of (listeners.data || [])) cb(Buffer.from(body, 'utf8'));
    for (const cb of (listeners.end || [])) cb();
  };
  return { req, res, emit, done };
}

function createMiniDomHarness() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    toString() {
      return Array.from(this._set).join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._el._className = this.toString();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._el._className = this.toString();
    }
    contains(name) {
      return this._set.has(name);
    }
    toggle(name, force) {
      const next = force !== undefined ? Boolean(force) : !this._set.has(name);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._el._className = this.toString();
      return next;
    }
  }

  class MiniNode {
    constructor(nodeType, tagName = '') {
      this.nodeType = nodeType;
      this.tagName = String(tagName || '').toUpperCase();
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.childNodes = [];
      this.attrs = {};
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(String(k), String(v)); this[k] = String(v); },
        removeProperty(k) { this._props.delete(String(k)); delete this[k]; },
        getPropertyValue(k) { return this._props.get(String(k)) || this[k] || ''; }
      };
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.accept = '';
      this.multiple = false;
      this.files = [];
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.listeners = new Map();
      this._textContent = '';
      this._className = '';
      this.classList = new MiniClassList(this);
      this.clickCount = 0;
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val || '');
      this.classList.syncFromString(this._className);
    }
    get textContent() {
      if (this.nodeType === 3) return this._textContent;
      if (this.childNodes.length === 0) return this._textContent;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
      this.childNodes = [];
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs[key] = val;
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'src') this.src = val;
      if (key === 'alt') this.alt = val;
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const sub of child.childNodes.slice()) {
          this.appendChild(sub);
        }
        child.childNodes = [];
        child.children = [];
        return child;
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!refNode) return this.appendChild(child);
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(child);
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.splice(idx, 0, child);
      if (child.nodeType === 1) {
        const eIdx = this.children.indexOf(refNode);
        if (eIdx >= 0) this.children.splice(eIdx, 0, child);
        else this.children.push(child);
      }
      return child;
    }
    removeChild(child) {
      const i1 = this.childNodes.indexOf(child);
      if (i1 >= 0) this.childNodes.splice(i1, 1);
      const i2 = this.children.indexOf(child);
      if (i2 >= 0) this.children.splice(i2, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.childNodes) {
        c.parentNode = null;
        c.parentElement = null;
      }
      this.childNodes = [];
      this.children = [];
      for (const n of nodes) {
        if (typeof n === 'string') {
          const tn = new MiniNode(3, '');
          tn._textContent = n;
          this.appendChild(tn);
        } else if (n) {
          this.appendChild(n);
        }
      }
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    removeEventListener(ev, fn) {
      const list = this.listeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const list = this.listeners.get(ev.type) || [];
      for (const fn of list.slice()) {
        fn(ev);
      }
      if (ev.bubbles && this.parentElement) {
        this.parentElement.dispatchEvent(ev);
      }
      return !ev.defaultPrevented;
    }
    focus() {
      doc.activeElement = this;
    }
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
    click() {
      this.clickCount += 1;
      this.dispatchEvent(makeEvent('click'));
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700 };
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((p) => matchesSelectorChain(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
  }

  function matchesSimpleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    const tagMatch = /^([a-zA-Z0-9_-]+)/.exec(sel);
    if (tagMatch && el.tagName !== tagMatch[1].toUpperCase()) return false;
    const idMatches = sel.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idM of idMatches) {
      if (el.id !== idM.slice(1)) return false;
    }
    const clsMatches = sel.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsM of clsMatches) {
      if (!el.classList.contains(clsM.slice(1))) return false;
    }
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(sel)) !== null) {
      const key = am[1].trim();
      const val = am[2];
      const actual = el.getAttribute(key);
      if (actual === null) return false;
      if (val !== undefined && actual !== val) return false;
    }
    return true;
  }

  function matchesSelectorChain(el, chain) {
    const tokens = String(chain || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    if (!matchesSimpleSelector(el, tokens[tokens.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let found = false;
      while (cur) {
        if (matchesSimpleSelector(cur, tokens[i])) {
          found = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!found) return false;
    }
    return true;
  }

  function makeEvent(type, extra = {}) {
    return {
      type,
      bubbles: Boolean(extra.bubbles),
      cancelable: Boolean(extra.cancelable),
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
      ...extra
    };
  }

  const head = new MiniNode(1, 'head');
  const body = new MiniNode(1, 'body');
  const htmlEl = new MiniNode(1, 'html');
  htmlEl.appendChild(head);
  htmlEl.appendChild(body);

  const sidebar = new MiniNode(1, 'aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const insightsRow = new MiniNode(1, 'div');
  insightsRow.setAttribute('data-ag-sidebar-insights-row', 'true');
  const insightsBtn = new MiniNode(1, 'button');
  insightsBtn.setAttribute('id', 'ag-sidebar-insights-btn');
  insightsRow.appendChild(insightsBtn);
  sidebar.appendChild(insightsRow);
  const mainView = new MiniNode(1, 'main');
  mainView.setAttribute('data-testid', 'conversation-view');
  body.appendChild(sidebar);
  body.appendChild(mainView);

  const doc = {
    documentElement: htmlEl,
    head,
    body,
    activeElement: null,
    visibilityState: 'visible',
    createElement: (tag) => new MiniNode(1, tag),
    createElementNS: (_ns, tag) => new MiniNode(1, tag),
    createTextNode: (txt) => {
      const n = new MiniNode(3, '');
      n._textContent = String(txt ?? '');
      return n;
    },
    createDocumentFragment: () => new MiniNode(11, ''),
    getElementById: (id) => htmlEl.querySelector(`#${id}`),
    querySelector: (sel) => htmlEl.querySelector(sel),
    querySelectorAll: (sel) => htmlEl.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };

  const storageMap = new Map();
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 820,
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', language: 'zh-CN' },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
      removeItem: (k) => { storageMap.delete(k); }
    },
    getComputedStyle: () => ({
      backgroundColor: 'rgb(20, 21, 23)',
      color: 'rgb(235, 237, 240)',
      fontFamily: 'system-ui',
      getPropertyValue: () => ''
    }),
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64')
  };

  return { doc, win, makeEvent };
}

test('任务 A-1: 后端 uploadCommunityImage 合规直传、自动建公开仓、魔数防 XSS、8MB 限流、私有仓拦截与零敏感泄露', async (t) => {
  assert.equal(communitySubmit.COMMUNITY_LOUNGE_COMMENT_MAX_LEN, 4000);
  assert.equal(communitySubmit.COMMUNITY_IMAGE_MAX_BYTES, 8 * 1024 * 1024);

  communitySubmit.clearCommunityImageUploadCache();
  const mockGh = createMockGithubUploadServer({ login: 'dev-alice', repoExists: false, defaultBranch: 'main' });
  const apiBaseUrl = await mockGh.start();
  t.after(async () => {
    communitySubmit.clearCommunityImageUploadCache();
    await mockGh.stop();
  });

  const secretToken = 'ghp_TestSecretToken1234567890abcdef';
  const pngRes = await communitySubmit.uploadCommunityImage(
    {
      dataUrl: `data:image/png;base64,${PNG_BYTES.toString('base64')}`,
      fileName: 'C:\\Users\\alice\\Desktop\\screen-shot.png',
      altText: 'capture-1'
    },
    {
      apiBaseUrl,
      githubToken: secretToken,
      skipGhAuthLookup: true,
      disableOAuthFileStore: true
    }
  );
  assert.equal(pngRes.ok, true);
  assert.equal(pngRes.mimeType, 'image/png');
  assert.equal(pngRes.sizeBytes, PNG_BYTES.length);
  assert.equal(pngRes.repo, 'dev-alice/acv-community-assets');
  assert.match(pngRes.path, /^uploads\/\d{6}\/\d{8}-\d+-[0-9a-f]{8}\.png$/);
  assert.equal(pngRes.path.includes('Desktop'), false);
  assert.equal(pngRes.url, `https://raw.githubusercontent.com/dev-alice/acv-community-assets/main/${pngRes.path}`);
  assert.equal(pngRes.markdown, `![capture-1](${pngRes.url})`);
  assert.equal(JSON.stringify(pngRes).includes(secretToken), false);
  assert.equal(mockGh.ctx.createdRepos.length, 1);
  assert.equal(mockGh.ctx.createdRepos[0].private, false);
  assert.equal(mockGh.ctx.createdRepos[0].auto_init, false);
  assert.equal(mockGh.ctx.createdRepos[0].has_issues, false);

  const callsAfterFirst = mockGh.ctx.calls.length;
  const jpgRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: JPEG_BYTES.toString('base64'), fileName: 'photo.jpg' },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(jpgRes.ok, true);
  assert.equal(jpgRes.mimeType, 'image/jpeg');
  assert.match(jpgRes.path, /\.jpg$/);
  assert.equal(mockGh.ctx.calls.length - callsAfterFirst, 1);

  const gifRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: GIF_BYTES.toString('base64'), fileName: 'anim.gif' },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(gifRes.ok, true);
  assert.equal(gifRes.mimeType, 'image/gif');
  assert.match(gifRes.path, /\.gif$/);

  const webpRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: WEBP_BYTES.toString('base64'), fileName: 'clip.webp' },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(webpRes.ok, true);
  assert.equal(webpRes.mimeType, 'image/webp');
  assert.match(webpRes.path, /\.webp$/);

  const svgAttack = await communitySubmit.uploadCommunityImage(
    {
      dataUrl: `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`,
      fileName: 'fake.png'
    },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(svgAttack.ok, false);
  assert.equal(svgAttack.errorCode, 'unsupported_image_format');

  const htmlAttack = await communitySubmit.uploadCommunityImage(
    { dataBase64: Buffer.from('<!doctype html><html><body>xss</body></html>').toString('base64'), fileName: 'x.jpg' },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(htmlAttack.ok, false);
  assert.equal(htmlAttack.errorCode, 'unsupported_image_format');

  const oversizedBuf = Buffer.concat([PNG_BYTES, Buffer.alloc(8 * 1024 * 1024 + 32)]);
  const tooLargeRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: oversizedBuf.toString('base64'), fileName: 'huge.png' },
    { apiBaseUrl, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(tooLargeRes.ok, false);
  assert.equal(tooLargeRes.errorCode, 'image_too_large');
  assert.equal(tooLargeRes.maxBytes, 8388608);

  const noAuthRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: PNG_BYTES.toString('base64'), fileName: 'shot.png' },
    { apiBaseUrl, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(noAuthRes.ok, false);
  assert.equal(noAuthRes.errorCode, 'auth_required');
  assert.equal(noAuthRes.requiresAuth, true);

  communitySubmit.clearCommunityImageUploadCache();
  const privateGh = createMockGithubUploadServer({ login: 'bob-priv', repoExists: true, repoPrivate: true });
  const privateBase = await privateGh.start();
  t.after(async () => { await privateGh.stop(); });
  const privateRes = await communitySubmit.uploadCommunityImage(
    { dataBase64: PNG_BYTES.toString('base64'), fileName: 'shot.png' },
    { apiBaseUrl: privateBase, githubToken: secretToken, skipGhAuthLookup: true, disableOAuthFileStore: true }
  );
  assert.equal(privateRes.ok, false);
  assert.equal(privateRes.errorCode, 'assets_repo_private');
});

test('任务 A-2: 三条宿主传输通道接线完整，仅 /community-upload-image 放宽至 14MB，其余路由严守 1MB 上限', async (t) => {
  assert.equal(hostTransport.HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-upload-image'], 'communitySubmit');
  assert.equal(liveHost.ALLOWED_ROUTES.includes('/community-upload-image'), true);

  const preloadCode = modularInstaller.generateMeterPreloadCode();
  assert.ok(preloadCode.includes('uploadCommunityImage: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-upload-image", payload)'));

  const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  assert.ok(meterMainSrc.includes("ipcMain.handle('context-meter:community-upload-image'"));

  communitySubmit.clearCommunityImageUploadCache();
  const mockGh = createMockGithubUploadServer({ login: 'channel-tester', repoExists: true, defaultBranch: 'main' });
  const apiBaseUrl = await mockGh.start();
  t.after(async () => {
    communitySubmit.clearCommunityImageUploadCache();
    await mockGh.stop();
  });

  const secret = 'test-secret-upload-channel-0123456789';
  const handler = liveHost.createLiveRequestHandler({
    api: { origin: 'http://127.0.0.1:58875', origins: ['http://127.0.0.1:58875'] },
    secret,
    getAllowedOrigins: () => ['http://127.0.0.1:58875']
  });

  const largePngBuf = Buffer.concat([PNG_BYTES, Buffer.alloc(1.2 * 1024 * 1024)]);
  const largeUploadBody = JSON.stringify({
    dataBase64: largePngBuf.toString('base64'),
    fileName: 'big-capture.png',
    githubToken: 'ghp_ChannelUploadToken1234567890',
    apiBaseUrl,
    skipGhAuthLookup: true
  });
  assert.ok(Buffer.byteLength(largeUploadBody, 'utf8') > 1024 * 1024);

  const reqUpload = createMockReqRes({
    url: '/community-upload-image',
    headers: { origin: 'http://127.0.0.1:58875', 'x-ag-context-token': secret },
    body: largeUploadBody
  });
  const pUpload = handler(reqUpload.req, reqUpload.res);
  reqUpload.emit();
  await pUpload;
  const resUpload = await reqUpload.done;
  assert.equal(resUpload.statusCode, 200);
  const parsedUpload = JSON.parse(resUpload.bodyText);
  assert.equal(parsedUpload.ok, true);
  assert.equal(parsedUpload.mimeType, 'image/png');

  const largeOtherBody = JSON.stringify({ number: 161, body: 'a'.repeat(1.1 * 1024 * 1024) });
  const reqOther = createMockReqRes({
    url: '/community-lounge-comment',
    headers: { origin: 'http://127.0.0.1:58875', 'x-ag-context-token': secret },
    body: largeOtherBody
  });
  const pOther = handler(reqOther.req, reqOther.res);
  reqOther.emit();
  await pOther;
  const resOther = await reqOther.done;
  assert.equal(resOther.statusCode, 413);

  const panelMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  assert.equal(panelMod.ALLOWED_SIDECAR_INVOKE_ROUTES.has('/community-upload-image'), true);

  const tmpState = makeTempDir('ag-w10-sidecar-upload-');
  const invokedRoutes = [];
  const fakeEmbeddedHost = {
    port: 0,
    stop: async () => {},
    invokeLocal: async (route, body) => {
      invokedRoutes.push({ route, bodyBytes: JSON.stringify(body || {}).length });
      return {
        ok: true,
        url: 'https://raw.githubusercontent.com/channel-tester/acv-community-assets/main/uploads/202612/demo.png',
        markdown: '![demo](https://raw.githubusercontent.com/channel-tester/acv-community-assets/main/uploads/202612/demo.png)'
      };
    }
  };
  const rt = await panelMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    stateDir: tmpState,
    embeddedHost: fakeEmbeddedHost,
    skipAutoLauncherSync: true
  });
  t.after(async () => {
    await rt.shutdown({ disposeWindows: false });
    fs.rmSync(tmpState, { recursive: true, force: true });
  });

  const postStandalone = (pathname, rawJson) => new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: rt.webPort,
      path: pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(rawJson, 'utf8'),
        'X-Sidecar-Token': rt.standaloneToken
      }
    }, (res) => {
      const ch = [];
      res.on('data', (c) => ch.push(c));
      res.on('end', () => resolve({ statusCode: res.statusCode, text: Buffer.concat(ch).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(rawJson);
  });

  const scUpload = await postStandalone('/api/community-upload-image', JSON.stringify({
    dataBase64: 'A'.repeat(1.3 * 1024 * 1024)
  }));
  assert.equal(scUpload.statusCode, 200);
  assert.equal(JSON.parse(scUpload.text).ok, true);
  assert.equal(invokedRoutes[0].route, '/community-upload-image');

  const scOtherBig = await postStandalone('/api/community-lounge-comment', JSON.stringify({
    body: 'B'.repeat(1.2 * 1024 * 1024)
  }));
  assert.equal(scOtherBig.statusCode, 413);
});

test('任务 A-3: 前端回帖框/话题框/PR框/紧凑框支持粘贴、拖放、选图即时占位、并发打字零丢失、预览渲染与未授权回退', async () => {
  const { doc, win, makeEvent } = createMiniDomHarness();
  const loungeSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');

  const sandbox = {
    window: win,
    document: doc,
    Event: function Event(type, opts = {}) { return makeEvent(type, opts); },
    CustomEvent: function CustomEvent(type, opts = {}) { return makeEvent(type, opts); },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Buffer,
    Uint8Array
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(loungeSrc, sandbox);

  const pendingUploads = [];
  let nextUploadBehavior = 'defer';
  const uploadedPayloads = [];

  const mockThread = {
    number: 161,
    kind: 'issue',
    state: 'open',
    rawState: 'open',
    title: 'Community General Lounge',
    body: 'Opening body',
    markdownBody: 'Opening body',
    author: 'elviscjn-cjn',
    authorAssociation: 'OWNER',
    labels: [],
    commentsCount: 0,
    reactionsCount: 0,
    reactions: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
  };

  sandbox.__AGContextMeterHostTransport = {
    invoke: async (route, payload) => {
      if (route === '/community-lounge-feed') {
        if (payload?.mode === 'thread') {
          return { ok: true, thread: mockThread, comments: [], authReady: true, authLogin: 'tester' };
        }
        return {
          ok: true,
          threads: [mockThread],
          recentComments: [],
          openIssuesCount: 1,
          openPrsCount: 0,
          authReady: true,
          authLogin: 'tester'
        };
      }
      if (route === '/community-upload-image') {
        uploadedPayloads.push(payload);
        if (nextUploadBehavior === 'auth_required') {
          return { ok: false, errorCode: 'auth_required', requiresAuth: true, error: 'Auth required' };
        }
        if (nextUploadBehavior === 'immediate') {
          const url = `https://raw.githubusercontent.com/tester/acv-community-assets/main/uploads/202612/${payload.fileName || 'img.png'}`;
          return { ok: true, url, markdown: `![${payload.altText || 'img'}](${url})` };
        }
        return await new Promise((resolve) => {
          pendingUploads.push({ payload, resolve });
        });
      }
      return { ok: true };
    }
  };

  const ctrl = sandbox.AGCommunityLounge.createCommunityLoungeController({
    win,
    doc,
    lang: 'zh-CN'
  });
  ctrl.syncMount();
  ctrl.openFullPage();
  await new Promise((r) => setTimeout(r, 30));

  const pageEl = doc.getElementById('ag-community-lounge-page');
  assert.ok(pageEl);
  const textarea = pageEl.querySelector('textarea.ag-cl-md-editor');
  assert.ok(textarea);

  textarea.value = 'Prefix ';
  textarea.selectionStart = textarea.value.length;
  textarea.selectionEnd = textarea.value.length;

  const pasteEv = makeEvent('paste', {
    clipboardData: {
      items: [{
        kind: 'file',
        type: 'image/png',
        getAsFile: () => ({
          name: 'clip-1.png',
          type: 'image/png',
          size: PNG_BYTES.length,
          dataUrl: `data:image/png;base64,${PNG_BYTES.toString('base64')}`
        })
      }]
    }
  });
  textarea.dispatchEvent(pasteEv);
  assert.equal(pasteEv.defaultPrevented, true);
  assert.match(textarea.value, /^Prefix !\[Uploading clip-1\.png\.\.\.\]\(\)$/);

  textarea.value = `${textarea.value} typing-while-uploading`;
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(pendingUploads.length, 1);

  const previewTabBtn = pageEl.querySelector('[data-composer-mode="preview"]');
  previewTabBtn.click();

  const uploadedUrl = 'https://raw.githubusercontent.com/tester/acv-community-assets/main/uploads/202612/clip-1.png';
  pendingUploads.shift().resolve({
    ok: true,
    url: uploadedUrl,
    markdown: `![clip-1.png](${uploadedUrl})`
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(textarea.value, `Prefix ![clip-1.png](${uploadedUrl}) typing-while-uploading`);
  const previewImgs = pageEl.querySelectorAll('[data-ag-composer-preview="true"] img.ag-cl-md-media');
  assert.equal(previewImgs.length, 1);
  assert.equal(previewImgs[0].src, uploadedUrl);

  nextUploadBehavior = 'immediate';
  const composerForm = pageEl.querySelector('form.ag-cl-composer');
  const dropEv = makeEvent('drop', {
    dataTransfer: {
      types: ['Files'],
      files: [{
        name: 'dropped.webp',
        type: 'image/webp',
        size: WEBP_BYTES.length,
        dataBase64: WEBP_BYTES.toString('base64')
      }]
    }
  });
  composerForm.dispatchEvent(dropEv);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(textarea.value.includes('dropped.webp'));

  const pickBtn = pageEl.querySelector('[data-ag-insert-media-pop="true"] [data-action="pick-local-image"]');
  const fileInput = pageEl.querySelector('[data-ag-insert-media-pop="true"] input[data-ag-image-file-input="true"]');
  assert.ok(pickBtn);
  assert.ok(fileInput);
  assert.equal(fileInput.accept, 'image/png,image/jpeg,image/gif,image/webp');
  assert.equal(fileInput.multiple, true);
  pickBtn.click();
  assert.equal(fileInput.clickCount, 1);

  nextUploadBehavior = 'auth_required';
  const beforeAuthFail = textarea.value;
  fileInput.files = [{
    name: 'need-auth.png',
    type: 'image/png',
    size: PNG_BYTES.length,
    dataBase64: PNG_BYTES.toString('base64')
  }];
  fileInput.dispatchEvent(makeEvent('change'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(textarea.value, beforeAuthFail);
  const feedbackBar = pageEl.querySelector('[data-ag-upload-feedback="true"]');
  assert.ok(feedbackBar && feedbackBar.hidden === false);
  const connectBtn = feedbackBar.querySelector('[data-action="upload-connect-github"]');
  assert.ok(connectBtn && connectBtn.hidden === false);

  const newTopicBtn = pageEl.querySelector('[data-action="open-new-issue-drawer"]');
  assert.ok(newTopicBtn);
  newTopicBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  const issueBodyArea = pageEl.querySelector('textarea[data-field="issue-body"]');
  assert.ok(issueBodyArea);
  nextUploadBehavior = 'immediate';
  issueBodyArea.dispatchEvent(makeEvent('paste', {
    clipboardData: {
      files: [{
        name: 'issue-shot.png',
        type: 'image/png',
        size: PNG_BYTES.length,
        dataBase64: PNG_BYTES.toString('base64')
      }]
    }
  }));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(issueBodyArea.value.includes('issue-shot.png'));

  const newPrBtn = pageEl.querySelector('[data-action="open-new-pr-drawer"]');
  assert.ok(newPrBtn);
  newPrBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  const prBodyArea = pageEl.querySelector('textarea[data-field="pr-body"]');
  assert.ok(prBodyArea);
  prBodyArea.dispatchEvent(makeEvent('paste', {
    clipboardData: {
      files: [{
        name: 'pr-shot.png',
        type: 'image/png',
        size: PNG_BYTES.length,
        dataBase64: PNG_BYTES.toString('base64')
      }]
    }
  }));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(prBodyArea.value.includes('pr-shot.png'));

  ctrl.detachToFloatingCard();
  await new Promise((r) => setTimeout(r, 20));
  const fc = doc.getElementById('ag-community-floating-card');
  const compactInput = fc.querySelector('.ag-cl-composer input.ag-cl-input');
  assert.ok(compactInput);
  compactInput.dispatchEvent(makeEvent('paste', {
    clipboardData: {
      files: [{
        name: 'compact-shot.png',
        type: 'image/png',
        size: PNG_BYTES.length,
        dataBase64: PNG_BYTES.toString('base64')
      }]
    }
  }));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(compactInput.value.includes('compact-shot.png'));

  ctrl.dispose();
});

test('任务 B: Windows ASAR 安装自动武装 hostGuard + Sidecar 启动不仅不杀反而自愈武装 + 2.43.1 --updated 覆盖后自动恢复', async (t) => {
  const root = makeTempDir('ag-2431-autoguard-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const hostResourcesDir = path.join(root, 'antigravity-test', 'resources');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });

  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(path.join(pluginDir, 'sidecars', 'panel'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, '.context-meter-native-plugin.json'), JSON.stringify({ installed: true }), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'sidecars', 'panel', 'main.mjs'), 'export {};', 'utf8');
  fs.writeFileSync(path.join(stateDir, '.sidecar-lease.json'), JSON.stringify({
    pid: process.pid,
    version: '1.1.35',
    role: 'sidecar'
  }), 'utf8');

  const regStore = { value: '' };
  const execStub = (file, args) => {
    if (file === 'reg' && args[0] === 'query') {
      if (!regStore.value) throw new Error('not found');
      return `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    AntigravityContextMeter    REG_SZ    ${regStore.value}\r\n`;
    }
    if (file === 'reg' && args[0] === 'add') {
      const dIdx = args.indexOf('/d');
      regStore.value = dIdx >= 0 ? String(args[dIdx + 1] || '') : 'registered';
      return '';
    }
    if (file === 'reg' && args[0] === 'delete') {
      regStore.value = '';
      return '';
    }
    return '';
  };

  const overviewWithProbe = hostGuard.getHostGuardOverview({
    stateDir,
    homeDir,
    platform: 'win32',
    exec: execStub
  });
  assert.equal(overviewWithProbe.nativePluginMode, true);
  assert.equal(overviewWithProbe.sidecarLeaseAlive, true);
  assert.equal(overviewWithProbe.sidecarPid, process.pid);
  assert.equal(overviewWithProbe.sidecarVersion, '1.1.35');

  const preInstallCfg = loadModulesConfig({ stateDir, platform: 'win32' });
  preInstallCfg.modules.hostGuard.enabled = false;
  preInstallCfg.modules.hostGuard.preference = 'disabled';
  preInstallCfg.modules.hostGuard.disabledBy = 'native_sidecar_takeover';
  saveModulesConfig(preInstallCfg, { stateDir });

  const asarPath = await createHostAsarFixture(hostResourcesDir, '2.43.0');
  let spawnedPidCounter = 51000;
  const installRes = await install({
    path: asarPath,
    stateDir,
    _platform: 'win32',
    noHotInject: true,
    pureMeterOnly: true,
    skipPluginRegistration: true,
    autoEnableHostGuard: true,
    homeDir,
    exec: execStub,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => ++spawnedPidCounter,
    _execFileSync: () => ''
  });
  assert.equal(installRes.guardSync?.autoEnable?.ok, true);
  assert.equal(loadModulesConfig({ stateDir, platform: 'win32' }).modules.hostGuard.enabled, true);
  assert.equal(fs.existsSync(path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME)), true);
  assert.ok(regStore.value.includes('wscript.exe'));

  const activeInfo = hostGuard.readActiveDesktopAsarInstallation(stateDir, 'win32');
  assert.equal(activeInfo.active, true);
  assert.equal(activeInfo.asarPath, path.resolve(asarPath));
  assert.equal(hostGuard.readActiveDesktopAsarInstallation(stateDir, 'darwin').active, false);

  const cfgBroken = loadModulesConfig({ stateDir, platform: 'win32' });
  cfgBroken.modules.hostGuard.enabled = false;
  cfgBroken.modules.hostGuard.disabledBy = null;
  saveModulesConfig(cfgBroken, { stateDir });
  fs.rmSync(path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME), { force: true });
  regStore.value = '';

  const staleLiveSessionPath = path.join(stateDir, '.live-session.json');
  fs.writeFileSync(staleLiveSessionPath, JSON.stringify({ pid: 999999, port: 59991, token: 'stale-tok' }), 'utf8');

  const panelMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const healRes = await panelMod.reconcileConflictingExternalHostGuard({
    testMode: true,
    reconcileHostGuardInTest: true,
    autoArmAsarHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: 'win32',
    autostartExec: execStub,
    _execFileSync: () => '',
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => ++spawnedPidCounter
  });
  assert.equal(healRes.ok, true);
  assert.equal(healRes.reason, 'native_sidecar_coexist_asar_guard');
  assert.equal(healRes.armedHostGuard, true);
  assert.equal(healRes.liveSessionCleaned, true);
  assert.equal(fs.existsSync(staleLiveSessionPath), false);
  assert.equal(loadModulesConfig({ stateDir, platform: 'win32' }).modules.hostGuard.enabled, true);
  assert.equal(fs.existsSync(path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME)), true);
  assert.ok(regStore.value.includes('wscript.exe'));

  await createHostAsarFixture(hostResourcesDir, '2.43.1');
  const clean2431Sha = sha256File(asarPath);
  const tracker = hostGuard.createGuardTracker();

  const tickRunning2431 = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: asarPath,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    _isHostRunning: async () => true
  });
  assert.equal(tickRunning2431.action, 'defer_until_host_exit');
  assert.equal(sha256File(asarPath), clean2431Sha);

  const tickRecovered2431 = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: asarPath,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    _isHostRunning: async () => false
  });
  assert.equal(tickRecovered2431.ok, true);
  assert.equal(tickRecovered2431.action, 'recovered');
  assert.equal(tickRecovered2431.lastRecovery.hostVersion, '2.43.1');

  const finalInspect = inspectHostRecoveryState({ asarPath, stateDir });
  assert.equal(finalInspect.state, 'healthy');
  assert.equal(finalInspect.hostVersion, '2.43.1');
  assert.equal(finalInspect.disk.meterReady, true);

  const cfgUserOff = loadModulesConfig({ stateDir, platform: 'win32' });
  cfgUserOff.modules.hostGuard.enabled = false;
  cfgUserOff.modules.hostGuard.preference = 'disabled';
  cfgUserOff.modules.hostGuard.disabledBy = 'user';
  saveModulesConfig(cfgUserOff, { stateDir });
  fs.rmSync(path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME), { force: true });
  regStore.value = '';

  const userOffRes = await panelMod.reconcileConflictingExternalHostGuard({
    testMode: true,
    reconcileHostGuardInTest: true,
    autoArmAsarHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: 'win32',
    autostartExec: execStub,
    _execFileSync: () => '',
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => ++spawnedPidCounter
  });
  assert.equal(userOffRes.armedHostGuard, false);
  assert.equal(loadModulesConfig({ stateDir, platform: 'win32' }).modules.hostGuard.enabled, false);
});
