'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let helperPromise = null;
function loadHelpers() {
  if (!helperPromise) helperPromise = import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'verify-rework-v3.mjs')).href);
  return helperPromise;
}

const OUT_DIR = process.env.AG_PCT_SHOT_DIR || path.join(require('node:os').tmpdir(), 'ag-context-pct-shots');

async function measurePct(cdp, text) {
  return cdp.evaluate(`(async () => {
    const host = document.querySelector('[data-om-main-capsule-host]');
    const sr = host?.shadowRoot;
    const pct = sr?.getElementById('ag-v2-mtb-context-pct');
    const slot = sr?.getElementById('ag-v2-mtb-slot-ring-secondary');
    const ring = slot?.querySelector('.ag-v2-mtb-svg--ring');
    if (!pct || !slot || !ring) return { found: false };
    pct.textContent = ${JSON.stringify(text)};
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
    const pctRect = r(pct);
    const slotRect = r(slot);
    const ringRect = r(ring);
    const shell = sr.querySelector('.ag-v2-mtb-shell');
    const shellRect = shell ? r(shell) : null;
    const siblings = Array.from(sr.querySelectorAll('[data-slot], #ag-v2-mtb-group-ttft, #ag-v2-mtb-group-stats, #ag-v2-mtb-slot-cli, #ag-v2-mtb-slot-merged'))
      .filter(el => el !== slot && !el.hidden)
      .map(el => ({ id: el.id || el.getAttribute('data-slot') || el.className, rect: (() => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })() }))
      .filter(s => s.rect.width > 0 && s.rect.height > 0);
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const csPct = getComputedStyle(pct);
    const csSlot = getComputedStyle(slot);
    const overlaps = siblings
      .map(s => ({ id: s.id, area: Number(overlap(pctRect, s.rect).toFixed(2)) }))
      .filter(x => x.area > 0);
    return {
      found: true,
      text: pct.textContent,
      id: pct.id,
      className: pct.className,
      pctRect, slotRect, ringRect, shellRect,
      ringCenterX: (ringRect.left + ringRect.right) / 2,
      ringCenterY: (ringRect.top + ringRect.bottom) / 2,
      position: csPct.position,
      right: csPct.right,
      bottom: csPct.bottom,
      fontSize: csPct.fontSize,
      background: csPct.backgroundColor,
      color: csPct.color,
      whiteSpace: csPct.whiteSpace,
      slotOverflow: csSlot.overflow,
      overlaps,
      slotClickable: csSlot.pointerEvents !== 'none'
    };
  })()`);
}

test('顶栏上下文圆环百分比移到圆环右下角：四种数值 × 深/浅主题零裁切、零重叠、ID 不变', async (t) => {
  const helpers = await loadHelpers();
  const session = await helpers.launchReworkBrowserSession({ auxCoexistMode: 'tab', auxViewTab: 'plugin' });
  const { cdp } = session;
  try {
    const seeded = await cdp.evaluate(`(async () => {
      window.__setMainSessionWidthForTest && window.__setMainSessionWidthForTest(1160);
      await new Promise(r => setTimeout(r, 600));
      const host = document.querySelector('[data-om-main-capsule-host]');
      return { hasHost: Boolean(host), hasShadow: Boolean(host && host.shadowRoot) };
    })()`);
    assert.equal(seeded.hasHost, true, '必须挂载主窗会话头胶囊');
    assert.equal(seeded.hasShadow, true, '胶囊必须有 shadow root');

    const themes = [
      { mode: 'dark', label: '深色' },
      { mode: 'light', label: '浅色' }
    ];
    const texts = ['67%', '100%', '--%', '0%'];
    const report = [];
    fs.mkdirSync(OUT_DIR, { recursive: true });

    for (const theme of themes) {
      await cdp.evaluate(`(async () => {
        try { window.__AGContextMeter?.setThemeModeAndSyncForTest?.(${JSON.stringify(theme.mode)}); } catch (e) { }
        const root = document.documentElement;
        const light = ${theme.mode === 'light' ? 'true' : 'false'};
        root.setAttribute('data-theme', light ? 'light' : 'dark');
        root.classList.toggle('light', light);
        root.classList.toggle('dark', !light);
        root.style.setProperty('--background', light ? '#ffffff' : '#181818');
        root.style.setProperty('--sidebar', light ? '#f4f4f5' : '#1b1b1d');
        root.style.setProperty('--foreground', light ? '#18181b' : '#f4f4f5');
        root.style.setProperty('--border', light ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)');
        document.body && (document.body.style.background = light ? '#ffffff' : '#181818');
        await new Promise(r => setTimeout(r, 1500));
      })()`);
      for (const text of texts) {
        const m = await measurePct(cdp, text);
        assert.equal(m.found, true, '必须存在上下文百分比角标');
        assert.equal(m.id, 'ag-v2-mtb-context-pct', 'DOM ID 必须保持不变');
        assert.ok(String(m.className).includes('ag-v2-mtb-ring-pct'), '类名 .ag-v2-mtb-ring-pct 必须保留');
        assert.equal(m.position, 'absolute');
        const cx = (m.pctRect.left + m.pctRect.right) / 2;
        const cy = (m.pctRect.top + m.pctRect.bottom) / 2;
        assert.ok(cx > m.ringCenterX, `${theme.label} ${text}: 角标中心必须位于圆环中心右侧 (${cx.toFixed(2)} > ${m.ringCenterX.toFixed(2)})`);
        assert.ok(cy > m.ringCenterY, `${theme.label} ${text}: 角标中心必须位于圆环中心下方 (${cy.toFixed(2)} > ${m.ringCenterY.toFixed(2)})`);
        assert.ok(Math.abs(m.pctRect.right - m.ringRect.right) <= 3, `${theme.label} ${text}: 右边缘应贴合圆环 (${m.pctRect.right.toFixed(2)} vs ${m.ringRect.right.toFixed(2)})`);
        assert.ok(Math.abs(m.pctRect.bottom - m.ringRect.bottom) <= 3, `${theme.label} ${text}: 下边缘应贴合圆环 (${m.pctRect.bottom.toFixed(2)} vs ${m.ringRect.bottom.toFixed(2)})`);
        assert.ok(m.pctRect.left >= m.slotRect.left - 0.51, `${theme.label} ${text}: 不得超出槽位左边界`);
        assert.ok(m.pctRect.right <= m.slotRect.right + 0.51, `${theme.label} ${text}: 不得超出槽位右边界 (${m.pctRect.right.toFixed(2)} vs ${m.slotRect.right.toFixed(2)})`);
        assert.ok(m.pctRect.top >= m.slotRect.top - 0.51, `${theme.label} ${text}: 不得超出槽位上边界`);
        assert.ok(m.pctRect.bottom <= m.slotRect.bottom + 0.51, `${theme.label} ${text}: 不得超出槽位下边界 (${m.pctRect.bottom.toFixed(2)} vs ${m.slotRect.bottom.toFixed(2)})`);
        if (m.shellRect) {
          assert.ok(m.pctRect.right <= m.shellRect.right + 0.51 && m.pctRect.left >= m.shellRect.left - 0.51, `${theme.label} ${text}: 不得超出胶囊外壳`);
        }
        assert.deepEqual(m.overlaps, [], `${theme.label} ${text}: 角标不得与相邻槽位重叠 (${JSON.stringify(m.overlaps)})`);
        assert.match(m.background, /^(rgba?\(|color\()/, `${theme.label} ${text}: 角标必须有底色（压在进度弧上仍可读）`);
        assert.notEqual(m.background, 'rgba(0, 0, 0, 0)', `${theme.label} ${text}: 角标底色不得透明`);
        assert.notEqual(m.background, 'transparent', `${theme.label} ${text}: 角标底色不得透明`);
        assert.notEqual(m.color, m.background, `${theme.label} ${text}: 文字颜色不得与底色相同`);
        assert.equal(m.whiteSpace, 'nowrap', '不得换行');
        assert.ok(m.slotClickable, '槽位点击区域必须保留');
        report.push({ theme: theme.mode, text, pct: m.pctRect, ring: m.ringRect, slot: m.slotRect, fontSize: m.fontSize, background: m.background, color: m.color });
      }
      try {
        const clipInfo = await cdp.evaluate(`(() => {
          const host = document.querySelector('[data-om-main-capsule-host]');
          const slot = host?.shadowRoot?.getElementById('ag-v2-mtb-slot-ring-secondary');
          if (!slot) return null;
          const r = slot.getBoundingClientRect();
          return { x: Math.max(0, r.left - 12), y: Math.max(0, r.top - 12), width: Math.min(220, r.width + 90), height: r.height + 24 };
        })()`);
        if (clipInfo) {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...clipInfo, scale: 4 } });
          fs.writeFileSync(path.join(OUT_DIR, `context-pct-${theme.mode}.png`), Buffer.from(shot.data, 'base64'));
        }
      } catch { }
    }
    console.log('[context-pct] ' + JSON.stringify(report, null, 0));

    await cdp.evaluate(`(async () => {
      window.__setMainSessionWidthForTest && window.__setMainSessionWidthForTest(820);
      await new Promise(r => setTimeout(r, 900));
    })()`);
    const narrow = await measurePct(cdp, '100%');
    if (narrow.found && narrow.slotRect.width > 0) {
      assert.ok(narrow.pctRect.right <= narrow.slotRect.right + 0.51, `紧凑档: 不得超出槽位右边界 (${narrow.pctRect.right.toFixed(2)} vs ${narrow.slotRect.right.toFixed(2)})`);
      assert.ok(narrow.pctRect.bottom <= narrow.slotRect.bottom + 0.51, `紧凑档: 不得超出槽位下边界 (${narrow.pctRect.bottom.toFixed(2)} vs ${narrow.slotRect.bottom.toFixed(2)})`);
      assert.ok(narrow.pctRect.left >= narrow.slotRect.left - 0.51, '紧凑档: 不得超出槽位左边界');
      assert.deepEqual(narrow.overlaps, [], `紧凑档: 角标不得与相邻槽位重叠 (${JSON.stringify(narrow.overlaps)})`);
      console.log('[context-pct-narrow] ' + JSON.stringify({ text: '100%', pct: narrow.pctRect, slot: narrow.slotRect, ring: narrow.ringRect, background: narrow.background }));
    } else {
      console.log('[context-pct-narrow] 该宽度档位未渲染上下文圆环，跳过');
    }
    console.log('[context-pct] screenshots: ' + OUT_DIR);
  } finally {
    await session.close();
  }
});
