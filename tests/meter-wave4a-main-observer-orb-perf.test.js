'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const AGOrbPositioning = require('../src/renderer/orb-positioning.js');
const AGAuxQuickSwitch = require('../src/renderer/aux-quick-switch.js');

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function createInstrumentableMockDom(opts = {}) {
  let rafSeq = 0;
  const rafQueue = new Map();
  let viewportW = Number(opts.width || 1280);
  let viewportH = Number(opts.height || 800);
  let reducedMotion = Boolean(opts.reducedMotion);
  let visibilityState = opts.visibilityState || 'visible';
  const winListeners = new Map();
  const docListeners = new Map();

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...cls) {
      for (const c of cls) if (c) this._set.add(c);
      this._syncTo();
    }
    remove(...cls) {
      for (const c of cls) this._set.delete(c);
      this._syncTo();
    }
    toggle(c, force) {
      this._el.writeStats.classToggle += 1;
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) {
      return this._set.has(c);
    }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._hidden = false;
      this._disabled = false;
      this._title = '';
      this._rect = { left: 0, top: 0, width: 46, height: 46, right: 46, bottom: 46 };
      this.listeners = new Map();
      this.writeStats = {
        setAttribute: 0,
        removeAttribute: 0,
        classToggle: 0,
        textContent: 0,
        hidden: 0,
        disabled: 0,
        title: 0,
        styleLeft: 0,
        styleTop: 0,
        styleTransform: 0
      };
      this.classList = new MockClassList(this);
      const styleBacking = {};
      const elRef = this;
      this.style = new Proxy(styleBacking, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[String(k)] = String(v); };
          if (prop === 'getPropertyValue') return (k) => target[String(k)] || '';
          if (prop === 'removeProperty') return (k) => { delete target[String(k)]; };
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          const sVal = val == null ? '' : String(val);
          if (prop === 'left') elRef.writeStats.styleLeft += 1;
          if (prop === 'top') elRef.writeStats.styleTop += 1;
          if (prop === 'transform') elRef.writeStats.styleTransform += 1;
          target[prop] = sVal;
          return true;
        }
      });
    }
    resetWriteStats() {
      for (const k of Object.keys(this.writeStats)) this.writeStats[k] = 0;
      for (const ch of this.children) ch.resetWriteStats();
    }
    totalDomWrites() {
      let sum = this.writeStats.setAttribute
        + this.writeStats.removeAttribute
        + this.writeStats.classToggle
        + this.writeStats.textContent
        + this.writeStats.hidden
        + this.writeStats.disabled
        + this.writeStats.title;
      for (const ch of this.children) sum += ch.totalDomWrites();
      return sum;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this._attrs.set('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFrom(this._className); this._attrs.set('class', this._className); }
    get hidden() { return this._hidden; }
    set hidden(v) { this.writeStats.hidden += 1; this._hidden = Boolean(v); }
    get disabled() { return this._disabled; }
    set disabled(v) { this.writeStats.disabled += 1; this._disabled = Boolean(v); }
    get title() { return this._title; }
    set title(v) { this.writeStats.title += 1; this._title = String(v ?? ''); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.writeStats.textContent += 1;
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx > 0 ? (this.parentNode.children[idx - 1] || null) : null;
    }
    setAttribute(k, v) {
      this.writeStats.setAttribute += 1;
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) {
      this.writeStats.removeAttribute += 1;
      this._attrs.delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this;
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      child.parentNode = this;
      child.parentElement = this;
      return child;
    }
    after(node) {
      if (!this.parentNode || !node) return;
      const idx = this.parentNode.children.indexOf(this);
      if (node.parentNode) node.remove();
      this.parentNode.children.splice(idx + 1, 0, node);
      node.parentNode = this.parentNode;
      node.parentElement = this.parentNode;
    }
    remove() {
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    }
    setRect(r) {
      this._rect = {
        left: r.left ?? 0,
        top: r.top ?? 0,
        width: r.width ?? 46,
        height: r.height ?? 46,
        right: (r.left ?? 0) + (r.width ?? 46),
        bottom: (r.top ?? 0) + (r.height ?? 46)
      };
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this._id === p.slice(1)) return true;
        if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
        const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]^$*]+)(?:(\^|\$|\*)?="([^"]*)")?\])?$/);
        if (m && (m[1] || m[2])) {
          const [, tag, attr, op, val] = m;
          if (tag && this.tagName !== tag.toUpperCase()) continue;
          if (!attr) return true;
          const got = this.getAttribute(attr);
          if (val === undefined) {
            if (got !== null) return true;
          } else if (op === '^') {
            if (got !== null && got.startsWith(val)) return true;
          } else if (op === '*') {
            if (got !== null && got.includes(val)) return true;
          } else if (got === val) {
            return true;
          }
        }
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const eventObj = { target: this, stopPropagation() {}, preventDefault() {}, ...ev };
      for (const fn of Array.from(this.listeners.get(eventObj.type) || [])) {
        fn(eventObj);
      }
      if (eventObj.type === 'click' && this.parentElement) {
        let cur = this.parentElement;
        while (cur) {
          for (const fn of Array.from(cur.listeners.get('click') || [])) fn(eventObj);
          cur = cur.parentElement;
        }
      }
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
  }

  const doc = {
    activeElement: null,
    get visibilityState() { return visibilityState; },
    set visibilityState(v) { visibilityState = v; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`); },
    querySelector(sel) { return doc.body.querySelector(sel) || doc.head.querySelector(sel); },
    querySelectorAll(sel) { return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)]; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    get innerWidth() { return viewportW; },
    set innerWidth(v) { viewportW = v; },
    get innerHeight() { return viewportH; },
    set innerHeight(v) { viewportH = v; },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    matchMedia(query) {
      return {
        matches: /prefers-reduced-motion:\s*reduce/i.test(String(query || '')) ? reducedMotion : false,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };

  function flushRaf(max = 10) {
    let count = 0;
    while (rafQueue.size > 0 && count < max) {
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) {
        count += 1;
        cb(16 * count);
      }
    }
    return count;
  }

  return {
    doc,
    win,
    rafQueue,
    flushRaf,
    setReducedMotion(val) { reducedMotion = Boolean(val); },
    setViewport(w, h) { viewportW = w; viewportH = h; }
  };
}

test('W4-A 1: 悬浮球拖拽 rAF 合并、GPU 合成层 translate3d 跟手移动与终帧零丢帧', () => {
  const { doc, win, rafQueue, flushRaf } = createInstrumentableMockDom({ width: 1280, height: 800 });
  const orb = doc.createElement('button');
  orb.id = 'ctx-radial-orb';
  orb.setRect({ left: 600, top: 400, width: 46, height: 46 });
  doc.body.appendChild(orb);

  const persisted = [];
  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: doc,
    window: win,
    initialAnchor: { x: 600, y: 400 },
    edgeSnapMode: 'magnet',
    onPersistAnchor: (pos) => persisted.push(pos)
  });
  ctrl.attach(orb);
  orb.resetWriteStats();

  // 按下开始拖拽，同一帧内高频派发 12 次 pointermove
  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 620, clientY: 420, timeStamp: 100 });
  const leftWritesAfterDown = orb.writeStats.styleLeft;
  const topWritesAfterDown = orb.writeStats.styleTop;

  for (let i = 1; i <= 12; i += 1) {
    win.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 620 - i * 10,
      clientY: 420 - i * 5,
      timeStamp: 100 + i
    });
  }

  // 12 次高频移动只排队 1 个 rAF，尚未刷帧前零 transform 写入
  assert.equal(rafQueue.size, 1, '同帧内多次 pointermove 必须合并为单个 rAF');
  assert.equal(orb.writeStats.styleTransform, 0, 'rAF 未执行前不应同步改写 DOM transform');

  // 执行单帧刷新 -> 仅写入 1 次 GPU 合成层 translate3d，不触碰 left/top（零 Layout 回流）
  const ran = flushRaf();
  assert.equal(ran, 1);
  assert.equal(orb.writeStats.styleLeft, leftWritesAfterDown, '拖拽跟手期间不得修改 style.left 触发回流');
  assert.equal(orb.writeStats.styleTop, topWritesAfterDown, '拖拽跟手期间不得修改 style.top 触发回流');
  assert.equal(orb.writeStats.styleTransform, 1, '同帧 12 次 pointermove 必须合并为 1 次 transform 写入');
  assert.equal(orb.style.transform, 'translate3d(-120px, -60px, 0)', '必须使用 GPU 合成层 translate3d 定位');
  assert.equal(orb.style.willChange, 'transform');
  assert.deepEqual(ctrl.getState().displayPos, { x: 480, y: 340 });
  assert.equal(ctrl.getState().metrics.pointerMoveEvents, 12);
  assert.equal(ctrl.getState().metrics.dragFrameFlushes, 1);

  // 未等 rAF 执行就平稳松手（慢速微调 +20px / 90ms，不触发高速轻拂） -> 终帧立即合入零丢失
  win.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 520, clientY: 380, timeStamp: 202 });
  assert.equal(rafQueue.size, 1);
  win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 520, clientY: 380, timeStamp: 210 });
  assert.equal(rafQueue.size, 0, '松手后必须取消残留 rAF 并立即合并终帧');
  assert.deepEqual(ctrl.getState().userAnchor, { x: 500, y: 360 });
  assert.equal(persisted.length, 1);
  assert.equal(orb.style.transform, '', '松手落定后应清理临时合成层 transform');
  assert.equal(orb.style.willChange, '', '松手落定后应释放 will-change');
  ctrl.destroy();
});

test('W4-A 2: 极小视口四边防出界夹紧与窗口缩放 rAF 重定位', () => {
  const orbSize = AGOrbPositioning.ORB_SIZE_PX; // 46

  // 1. 常规视口保持向后兼容安全边距 (left/right/bottom=12, top=48)
  const normalBounds = AGOrbPositioning.computeSafeOrbBounds(1280, 800, orbSize);
  assert.equal(normalBounds.minX, 12);
  assert.equal(normalBounds.maxX, 1280 - orbSize - 12);
  assert.equal(normalBounds.minY, 48);
  assert.equal(normalBounds.maxY, 800 - orbSize - 12);

  // 2. 多种极小视口（含小于常规边距和、接近或小于球体本身尺寸）严格四边不越界
  const tinyCases = [
    { vw: 320, vh: 88 },
    { vw: 120, vh: 80 },
    { vw: 60, vh: 56 },
    { vw: 48, vh: 48 },
    { vw: 40, vh: 40 }
  ];
  for (const { vw, vh } of tinyCases) {
    for (const raw of [
      { x: -500, y: -500 },
      { x: 9999, y: 9999 },
      { x: vw / 2, y: vh / 2 },
      null
    ]) {
      const clamped = AGOrbPositioning.clampOrbCoord(raw, vw, vh, orbSize);
      assert.ok(clamped.x >= 0, `vw=${vw} 时 x 不得为负: ${clamped.x}`);
      assert.ok(clamped.y >= 0, `vh=${vh} 时 y 不得为负: ${clamped.y}`);
      if (vw >= orbSize) {
        assert.ok(clamped.x + orbSize <= vw, `vw=${vw} 时右缘不得越界: x=${clamped.x}`);
      } else {
        assert.equal(clamped.x, 0, `vw < orbSize 时 x 必须贴 0`);
      }
      if (vh >= orbSize) {
        assert.ok(clamped.y + orbSize <= vh, `vh=${vh} 时底缘不得越界: y=${clamped.y}`);
      } else {
        assert.equal(clamped.y, 0, `vh < orbSize 时 y 必须贴 0`);
      }
    }
  }

  // 3. 控制器窗口缩放到极小视口 -> rAF 合并重定位夹紧；隐藏态跳过 resize
  const { doc, win, rafQueue, flushRaf, setViewport } = createInstrumentableMockDom({ width: 1280, height: 800 });
  const orb = doc.createElement('button');
  doc.body.appendChild(orb);
  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: doc,
    window: win,
    initialAnchor: { x: 1180, y: 700 }
  });
  ctrl.attach(orb);

  // 隐藏态不调度 resize 重定位
  doc.visibilityState = 'hidden';
  setViewport(100, 72);
  win.dispatchEvent({ type: 'resize' });
  assert.equal(rafQueue.size, 0, 'document.visibilityState === hidden 时 resize 不应调度重排');

  // 恢复可见后连续触发 4 次 resize -> 单帧 rAF 合并并四边夹紧至 100x72 内
  doc.visibilityState = 'visible';
  for (let i = 0; i < 4; i += 1) win.dispatchEvent({ type: 'resize' });
  assert.equal(rafQueue.size, 1, '连续 resize 必须合并为单个 rAF');
  flushRaf();
  const posAfter = ctrl.getState().displayPos;
  assert.ok(posAfter.x >= 0 && posAfter.x + orbSize <= 100, `缩放后 x=${posAfter.x} 必须严格位于 100px 视口内`);
  assert.ok(posAfter.y >= 0 && posAfter.y + orbSize <= 72, `缩放后 y=${posAfter.y} 必须严格位于 72px 视口内`);
  assert.equal(ctrl.getState().metrics.resizeRelayouts, 1);
  ctrl.destroy();
});

test('W4-A 3: 松手靠边吸附弹性曲线与 prefers-reduced-motion: reduce 直切降级', () => {
  // 1. 常规动效模式：靠近左边磁吸区松手触发弹性吸附动画
  const env1 = createInstrumentableMockDom({ width: 1280, height: 800, reducedMotion: false });
  const orb1 = env1.doc.createElement('button');
  orb1.setRect({ left: 300, top: 300, width: 46, height: 46 });
  env1.doc.body.appendChild(orb1);

  const ctrl1 = AGOrbPositioning.createOrbPositioningController({
    document: env1.doc,
    window: env1.win,
    initialAnchor: { x: 300, y: 300 },
    edgeSnapMode: 'magnet',
    edgeSnapThresholdPx: 56
  });
  ctrl1.attach(orb1);

  orb1.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 320, clientY: 320, timeStamp: 10 });
  env1.win.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 62, clientY: 320, timeStamp: 40 });
  env1.flushRaf();
  env1.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 62, clientY: 320, timeStamp: 60 });

  assert.equal(ctrl1.getState().userAnchor.x, 12, '进入左侧 56px 磁吸区后必须吸附至左安全边距 12px');
  assert.equal(ctrl1.getState().lastDragTrace.snapped, true);
  assert.equal(ctrl1.getState().lastDragTrace.snapEdge, 'left');
  assert.equal(ctrl1.getState().metrics.snapAnimations, 1);
  assert.equal(orb1.classList.contains('is-snapping'), true, '常规动效吸附中必须挂载 .is-snapping');
  assert.ok(orb1.style.transition.includes(AGOrbPositioning.SPRING_EASING), '吸附过渡必须使用弹性曲线');
  assert.match(orb1.style.transform, /^translate3d\(-288px, 0px, 0\)$/);

  // transitionend 结束后提交最终 left/top 并清空临时 transform/willChange
  orb1.dispatchEvent({ type: 'transitionend', propertyName: 'transform' });
  assert.equal(orb1.classList.contains('is-snapping'), false);
  assert.equal(orb1.style.left, '12px');
  assert.equal(orb1.style.transform, '');
  assert.equal(orb1.style.willChange, '');
  ctrl1.destroy();

  // 2. prefers-reduced-motion: reduce 模式：同款吸附零过渡动画直切落地
  const env2 = createInstrumentableMockDom({ width: 1280, height: 800, reducedMotion: true });
  const orb2 = env2.doc.createElement('button');
  orb2.setRect({ left: 300, top: 300, width: 46, height: 46 });
  env2.doc.body.appendChild(orb2);

  const ctrl2 = AGOrbPositioning.createOrbPositioningController({
    document: env2.doc,
    window: env2.win,
    initialAnchor: { x: 300, y: 300 },
    edgeSnapMode: 'magnet',
    edgeSnapThresholdPx: 56
  });
  ctrl2.attach(orb2);

  orb2.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 2, clientX: 320, clientY: 320, timeStamp: 10 });
  env2.win.dispatchEvent({ type: 'pointermove', pointerId: 2, clientX: 62, clientY: 320, timeStamp: 40 });
  env2.flushRaf();
  env2.win.dispatchEvent({ type: 'pointerup', pointerId: 2, clientX: 62, clientY: 320, timeStamp: 60 });

  assert.equal(ctrl2.getState().userAnchor.x, 12);
  assert.equal(ctrl2.getState().metrics.snapAnimations, 0, 'reduced-motion 下不得启动弹性吸附动画');
  assert.equal(ctrl2.getState().metrics.reducedMotionDirectSnaps, 1);
  assert.equal(orb2.classList.contains('is-snapping'), false, 'reduced-motion 下不得挂载 .is-snapping');
  assert.equal(orb2.style.transition, 'none');
  assert.equal(orb2.style.transform, '');
  assert.equal(orb2.style.left, '12px');

  const normalProfile = AGOrbPositioning.buildRadialMotionProfile(env1.win);
  const reducedProfile = AGOrbPositioning.buildRadialMotionProfile(env2.win);
  assert.equal(normalProfile.reducedMotion, false);
  assert.equal(normalProfile.snapDurationMs, AGOrbPositioning.SNAP_DURATION_MS);
  assert.equal(normalProfile.radialStaggerMs, 34);
  assert.equal(reducedProfile.reducedMotion, true);
  assert.equal(reducedProfile.snapDurationMs, 0);
  assert.equal(reducedProfile.radialStaggerMs, 0);
  ctrl2.destroy();
});

test('W4-A 4: 辅助栏切换与原生页签幂等挂载、状态未变零冗余属性写入及微交互样式校验', () => {
  const { doc } = createInstrumentableMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const ctrl = AGAuxQuickSwitch.createAuxQuickSwitchController({
    document: doc,
    initialMode: 'plugin',
    initialLayoutMode: 'tab',
    initialPaneOrder: 'plugin-first',
    availableWidth: 960,
    lang: 'zh-CN'
  });
  const bar = ctrl.mount(container);
  assert.ok(bar);

  // 清零写计数后，连续重复 mount 与同态 sync 10 次 -> 必须严格 0 次 DOM 属性/文本/类名写入
  bar.resetWriteStats();
  for (let i = 0; i < 10; i += 1) {
    const reused = ctrl.mount(container);
    assert.equal(reused, bar, '已存活挂载的切换条必须幂等复用同一 DOM 节点');
    ctrl.sync({
      mode: 'plugin',
      layoutMode: 'tab',
      paneOrder: 'plugin-first',
      lang: 'zh-CN',
      visible: true,
      canSwap: true
    });
  }
  assert.equal(bar.totalDomWrites(), 0, '已挂载且状态未变时必须做到零冗余 DOM 写属性');

  // 真实切换至并排态 -> 产生精准更新；稳态后再次同态 sync -> 再次回归 0 写入
  ctrl.sync({ layoutMode: 'split', mode: 'both', canSwap: true });
  assert.ok(bar.totalDomWrites() > 0, '状态变化时应正常更新属性');
  assert.equal(container.querySelector('#ag-aux-qs-mode-split').getAttribute('aria-selected'), 'true');
  bar.resetWriteStats();
  ctrl.sync({ layoutMode: 'split', mode: 'both', canSwap: true });
  ctrl.mount(container);
  assert.equal(bar.totalDomWrites(), 0, '切换后稳态重复同步同样必须零冗余写属性');
  ctrl.destroy();

  // 原生页签共存控制器同样验证幂等同步零冗余写属性
  const scope = doc.createElement('div');
  scope.setAttribute('data-side-panel-focus-scope', 'true');
  const strip = doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  strip.setAttribute('data-active-tab-id', 'browser-1');
  const browserTab = doc.createElement('button');
  browserTab.setAttribute('data-tab-id', 'browser-1');
  browserTab.textContent = 'Browser';
  const plusBtn = doc.createElement('button');
  plusBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
  strip.appendChild(browserTab);
  strip.appendChild(plusBtn);
  const body = doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  const browserView = doc.createElement('div');
  body.appendChild(browserView);
  scope.appendChild(strip);
  scope.appendChild(body);
  doc.body.appendChild(scope);
  const pluginHost = doc.createElement('div');
  pluginHost.id = 'ag-context-meter';

  const nativeCtrl = AGAuxQuickSwitch.createNativeAuxTabCoexistenceController({
    document: doc,
    lang: 'zh-CN',
    initialActive: true,
    getPluginHost: () => pluginHost
  });
  nativeCtrl.sync(scope, pluginHost);
  const tabWrap = strip.querySelector('#ag-aux-native-tab-wrap');
  assert.ok(tabWrap);

  tabWrap.resetWriteStats();
  pluginHost.resetWriteStats();
  browserView.resetWriteStats();
  for (let i = 0; i < 5; i += 1) {
    nativeCtrl.sync(scope, pluginHost);
  }
  assert.equal(tabWrap.totalDomWrites(), 0, '原生页签已挂载且激活态未变时必须零冗余写属性');
  assert.equal(pluginHost.totalDomWrites(), 0, '插件宿主节点稳态重复 sync 时必须零冗余写属性');
  assert.equal(browserView.totalDomWrites(), 0, '已遮罩的宿主视图稳态重复 sync 时必须零冗余写属性');
  nativeCtrl.destroy();

  // 校验微交互与无障碍 CSS（:active / :focus-visible / reduced-motion）
  assert.match(AGAuxQuickSwitch.AUX_QS_CSS, /\.ag-aux-qs-btn:active:not\(:disabled\)/);
  assert.match(AGAuxQuickSwitch.AUX_QS_CSS, /\.ag-aux-qs-btn:focus-visible[\s\S]{0,160}outline:\s*1\.5px solid/);
  assert.match(AGAuxQuickSwitch.AUX_QS_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(AGAuxQuickSwitch.AUX_NATIVE_TAB_CSS, /\.ag-aux-native-tab-btn:active/);
  assert.match(AGAuxQuickSwitch.AUX_NATIVE_TAB_CSS, /\.ag-aux-native-tab-btn:focus-visible[\s\S]{0,160}outline:\s*1\.5px solid/);
  assert.match(AGAuxQuickSwitch.AUX_NATIVE_TAB_CSS, /\.ag-aux-native-tab-close:active/);
  assert.match(AGAuxQuickSwitch.AUX_NATIVE_TAB_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('W4-A 5: 主入口 main.js 隐藏态休眠降噪、整数像素未变短路、恢复单帧合并补刷与 reduced-motion 兜底', () => {
  const bundlePath = path.join(ROOT, 'lib/meter-renderer.js');
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');

  let visibilityState = 'visible';
  let reducedMotion = false;
  let rafSeq = 0;
  const rafQueue = new Map();
  const resizeObservers = [];
  const mutationObservers = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const timeouts = new Set();
  const intervals = new Set();

  function makeNode(tag = 'div', id = '') {
    const attrs = new Map();
    const cls = new Set();
    const listeners = new Map();
    const style = new Proxy({}, {
      get(t, p) {
        if (p === 'setProperty') return (k, v) => { t[String(k)] = String(v); };
        if (p === 'getPropertyValue') return (k) => t[String(k)] || '';
        if (p === 'removeProperty') return (k) => { delete t[String(k)]; };
        return t[p] ?? '';
      },
      set(t, p, v) { t[p] = v == null ? '' : String(v); return true; }
    });
    const node = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      textContent: '',
      innerHTML: '',
      clientWidth: 1280,
      clientHeight: 800,
      offsetWidth: 1280,
      offsetHeight: 800,
      scrollHeight: 800,
      children: [],
      parentElement: null,
      parentNode: null,
      dataset: {},
      style,
      get isConnected() { return true; },
      get className() { return Array.from(cls).join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((x) => cls.add(x)); },
      classList: {
        add(...xs) { xs.forEach((x) => x && cls.add(x)); },
        remove(...xs) { xs.forEach((x) => cls.delete(x)); },
        toggle(x, f) { const n = f === undefined ? !cls.has(x) : Boolean(f); if (n) cls.add(x); else cls.delete(x); return n; },
        contains(x) { return cls.has(x); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v ?? '')); if (k === 'id') node.id = String(v ?? ''); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(c) {
        if (!c) return c;
        c.parentElement = node;
        c.parentNode = node;
        node.children.push(c);
        return c;
      },
      append(...xs) { xs.forEach((x) => node.appendChild(x)); },
      prepend(...xs) { xs.reverse().forEach((x) => { if (x) { x.parentElement = node; x.parentNode = node; node.children.unshift(x); } }); },
      replaceChildren(...xs) {
        node.children.forEach((c) => { c.parentElement = null; c.parentNode = null; });
        node.children = [];
        xs.forEach((x) => { if (x && typeof x === 'object') node.appendChild(x); });
      },
      insertBefore(c) { return node.appendChild(c); },
      removeChild(c) { node.children = node.children.filter((x) => x !== c); return c; },
      remove() {
        if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((x) => x !== node);
        node.parentNode = null;
        node.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === node) return true; cur = cur.parentElement; }
        return false;
      },
      matches() { return false; },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: node.clientWidth, height: node.clientHeight, right: node.clientWidth, bottom: node.clientHeight }; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
      attachShadow() {
        const byId = new Map();
        const defaultHiddenIds = new Set(['panel', 'panel-tokens', 'panel-quota', 'overflow-menu', 'ctx-radial-layer', 'token-five-line-card']);
        const ensureById = (elId) => {
          if (!byId.has(elId)) {
            const created = makeNode('div', elId);
            if (defaultHiddenIds.has(elId)) created.hidden = true;
            byId.set(elId, created);
          }
          return byId.get(elId);
        };
        const sr = {
          host: node,
          innerHTML: '',
          children: [],
          getElementById: (elId) => ensureById(elId),
          querySelector: (sel) => {
            if (sel && sel.startsWith('#')) return ensureById(sel.slice(1));
            if (sel === 'style') return makeNode('style');
            return null;
          },
          querySelectorAll: () => [],
          appendChild(c) {
            if (c?.id) byId.set(c.id, c);
            sr.children.push(c);
            return c;
          },
          addEventListener() {},
          removeEventListener() {}
        };
        node.shadowRoot = sr;
        return sr;
      }
    };
    return node;
  }

  const docEl = makeNode('html');
  const headEl = makeNode('head');
  const bodyEl = makeNode('body');
  docEl.appendChild(headEl);
  docEl.appendChild(bodyEl);
  const titlebarEl = makeNode('header', 'host-titlebar');
  bodyEl.appendChild(titlebarEl);

  const mockDocument = {
    documentElement: docEl,
    head: headEl,
    body: bodyEl,
    activeElement: null,
    get visibilityState() { return visibilityState; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById: (id) => (id === 'host-titlebar' ? titlebarEl : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); }
  };

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      resizeObservers.push(this);
    }
    observe(t) { this.targets.add(t); }
    unobserve(t) { this.targets.delete(t); }
    disconnect() { this.targets.clear(); }
    trigger(entries) { this.cb(entries, this); }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      mutationObservers.push(this);
    }
    observe(t) { this.targets.add(t); }
    disconnect() { this.targets.clear(); }
    trigger(records) { this.cb(records, this); }
  }

  const meterCore = require('../lib/meter-core.js');
  const storageMap = new Map();
  const sandbox = {
    __AGContextMeterCore: meterCore,
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    RegExp,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Symbol,
    URL,
    URLSearchParams,
    Event: function Event(type) { this.type = type; },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init?.detail; },
    performance: { now: () => Date.now() },
    location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1/', pathname: '/', hash: '' },
    navigator: { language: 'zh-CN', userAgent: 'Mozilla/5.0' },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    document: mockDocument,
    ResizeObserver: MockResizeObserver,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(fn, ms) {
      const id = setTimeout(() => { timeouts.delete(id); fn(); }, Math.min(Number(ms) || 0, 10000));
      timeouts.add(id);
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); clearTimeout(id); },
    setInterval(fn, ms) {
      const id = setInterval(fn, Math.max(Number(ms) || 50, 50));
      intervals.add(id);
      return id;
    },
    clearInterval(id) { intervals.delete(id); clearInterval(id); },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', overflowY: 'visible', backgroundColor: 'transparent' })
  };

  sandbox.window = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    screenX: 0,
    screenY: 0,
    location: sandbox.location,
    navigator: sandbox.navigator,
    document: mockDocument,
    localStorage: sandbox.localStorage,
    requestAnimationFrame: sandbox.requestAnimationFrame,
    cancelAnimationFrame: sandbox.cancelAnimationFrame,
    matchMedia: (q) => ({
      matches: /prefers-reduced-motion:\s*reduce/i.test(String(q || '')) ? reducedMotion : false,
      addEventListener() {},
      removeEventListener() {}
    }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev); }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const flushSandboxRaf = () => {
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of batch) cb(16);
    return batch.length;
  };

  try {
    vm.runInNewContext(bundleCode, sandbox, { filename: 'lib/meter-renderer.js' });
    const meter = sandbox.__AGContextMeter;
    assert.ok(meter && typeof meter.getObserverSleepStatsForTest === 'function', '主渲染入口必须暴露观察器降噪诊断接口');

    // 找到观察 document.body 的主 ResizeObserver 与主 MutationObserver 集合
    const bodyResizeObsList = resizeObservers.filter((o) => o.targets.has(bodyEl));
    assert.ok(bodyResizeObsList.length >= 1, '必须挂载观察 document.body 的主 ResizeObserver');
    const bodyMutObsList = mutationObservers.filter((o) => o.targets.has(bodyEl));
    assert.ok(bodyMutObsList.length >= 1, '必须挂载观察 document.body 的主 MutationObserver');

    // 清空启动阶段的 rAF
    flushSandboxRaf();

    // 1. 可见态：首帧记录 1280x800，随后亚像素抖动（1280.2x799.8 -> 1280.4x800.1）必须整数像素短路，不排队 rAF
    for (const obs of bodyResizeObsList) obs.trigger([{ target: bodyEl, contentRect: { width: 1280, height: 800 } }]);
    flushSandboxRaf();
    const beforeShortCircuit = meter.getObserverSleepStatsForTest().intBoxShortCircuits;
    for (const obs of bodyResizeObsList) {
      obs.trigger([{ target: bodyEl, contentRect: { width: 1280.2, height: 799.8 } }]);
      obs.trigger([{ target: bodyEl, contentRect: { width: 1280.4, height: 800.1 } }]);
    }
    assert.equal(rafQueue.size, 0, '整数像素未变时 ResizeObserver 必须短路不排队 rAF');
    assert.ok(meter.getObserverSleepStatsForTest().intBoxShortCircuits >= beforeShortCircuit + 2);

    // 2. 切入隐藏态：多次 ResizeObserver / MutationObserver / window.resize 均休眠跳过，仅标记脏态
    visibilityState = 'hidden';
    mockDocument.dispatchEvent({ type: 'visibilitychange' });
    flushSandboxRaf();
    const skippedBefore = meter.getObserverSleepStatsForTest().skippedWhileHidden;

    for (const obs of bodyResizeObsList) obs.trigger([{ target: bodyEl, contentRect: { width: 1024, height: 768 } }]);
    for (const obs of bodyMutObsList) obs.trigger([{ type: 'childList', target: bodyEl, addedNodes: [makeNode('div')], removedNodes: [] }]);
    assert.equal(rafQueue.size, 0, '隐藏态下主入口 ResizeObserver 与 MutationObserver 不得触发视觉几何重算 rAF');
    sandbox.window.dispatchEvent({ type: 'resize' });
    // 清空外部独立子模块（如 plan-wizard）可能排入的 rAF，仅聚焦主入口 main.js 自身休眠与单帧合并补刷
    const mainResizeRafs = Array.from(rafQueue.values()).filter((fn) => /updateResponsiveLayout|flushHiddenVisualSyncOnce|applyOrbPositionToDom|syncRadialOrbVisibility/.test(String(fn)));
    assert.equal(mainResizeRafs.length, 0, '隐藏态期间 main.js 不得排入任何视觉几何或悬浮球重定位 rAF');
    rafQueue.clear();

    const hiddenStats = meter.getObserverSleepStatsForTest();
    assert.ok(hiddenStats.skippedWhileHidden >= skippedBefore + 3, '隐藏态事件必须被休眠拦截计数');
    assert.equal(hiddenStats.pendingVisualSync.responsiveLayout, true);
    assert.equal(hiddenStats.pendingVisualSync.hostDomFlush, true);
    assert.equal(hiddenStats.pendingVisualSync.orbPosition, true);

    // 3. 恢复 visible：通过单个 rAF 合并补刷所有挂起的视觉几何任务并清空脏标记
    visibilityState = 'visible';
    mockDocument.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(rafQueue.size, 1, '恢复可见时必须将全部挂起视觉补刷合并进单个 rAF');
    flushSandboxRaf();

    const resumedStats = meter.getObserverSleepStatsForTest();
    assert.equal(resumedStats.resumeMergedFlushes, 1, '恢复可见后应精确完成 1 次单帧合并补刷');
    assert.equal(resumedStats.pendingVisualSync.responsiveLayout, false);
    assert.equal(resumedStats.pendingVisualSync.hostDomFlush, false);
    assert.equal(resumedStats.pendingVisualSync.orbPosition, false);

    // 4. prefers-reduced-motion: reduce 兜底：径向菜单打开/关闭直切无过渡延时
    reducedMotion = true;
    assert.equal(meter.getObserverSleepStatsForTest().reducedMotion, true);
    const radialLayer = sandbox.__AGContextMeter && mockDocument.body.children
      .map((n) => n?.shadowRoot?.getElementById?.('ctx-radial-layer'))
      .find(Boolean);
    meter.openRadialMenuForTest('floating');
    if (radialLayer) {
      assert.equal(radialLayer.getAttribute('data-state'), 'open', 'reduced-motion 下径向菜单必须直达 open 态');
    }
    meter.closeRadialMenuForTest(false);
    if (radialLayer) {
      assert.equal(radialLayer.getAttribute('data-state'), 'closed', 'reduced-motion 下径向菜单关闭必须直切 closed 态');
      assert.equal(radialLayer.hidden, true);
    }

    meter.dispose?.();
  } finally {
    for (const id of timeouts) clearTimeout(id);
    for (const id of intervals) clearInterval(id);
  }
});

test('W4-A 6: 全局红线静态审计（零亮紫硬编码、零 font-weight>=600、零禁用词）', () => {
  const orbSrc = readRel('src/renderer/orb-positioning.js');
  const auxSrc = readRel('src/renderer/aux-quick-switch.js');
  const mainSrc = readRel('src/renderer/main.js');

  for (const [name, src] of [
    ['src/renderer/orb-positioning.js', orbSrc],
    ['src/renderer/aux-quick-switch.js', auxSrc]
  ]) {
    assert.equal(/#a78bfa|#c084fc|#9333ea|#a855f7|#8b5cf6/i.test(src), false, `${name} 不得包含刺眼亮紫色硬编码`);
    assert.equal(/font-weight\s*:\s*(?:600|700|800|900|bold)\b/i.test(src), false, `${name} 不得包含 font-weight >= 600`);
    assert.equal(/\u9a7e\u9a76\u8231|\u5168\u666f\u9a7e\u9a76\u8231|cock\x70it|\u5723\u8bde/i.test(src), false, `${name} 不得包含禁用词`);
  }

  // 检查 main.js 中 extractRadialTopLayerCss 新增合成层样式块与 reduced-motion 兜底
  assert.match(mainSrc, /\.ctx-radial-orb\.is-dragging\s*\{[\s\S]{0,160}will-change:\s*transform/);
  assert.match(mainSrc, /\.ctx-radial-orb\.is-snapping\s*\{[\s\S]{0,160}cubic-bezier\(0\.22,\s*1\.28,\s*0\.36,\s*1\)/);
  assert.match(mainSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]{0,180}\.ctx-radial-orb\.is-snapping/);
  assert.match(mainSrc, /function hasResizeEntriesIntBoxChanged\(/);
  assert.match(mainSrc, /function scheduleVisibilityResumeFlush\(/);
});
