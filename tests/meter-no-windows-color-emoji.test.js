'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT_DIR, 'src', 'renderer');

const SCANNED_EXTENSIONS = new Set(['.js', '.html', '.css', '.json']);

// Supplemental color emoji block + explicit Windows color/plastic emoji & variation selector list
const FORBIDDEN_EMOJI_RE = /[\u{1F000}-\u{1FAFF}\uFE0F🔄💬📈📊💾🧾⚡📋🌐🖥🔍🎨👤🧠✨📦🖊🟢⚪⏳🚀✅💰🌏❌🎉🩹🛡💡🧊📄📂🔒🔓🧲💎🌗🌓📡🔥⚠⚙✎☀🌙⭐✔✖]/gu;

function collectRendererFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      collectRendererFiles(fullPath, out);
    } else if (SCANNED_EXTENSIONS.has(path.extname(ent.name).toLowerCase())) {
      out.push(fullPath);
    }
  }
  return out;
}

test('src/renderer (.js/.html/.css/locales/*.json) contains zero Windows color emojis or variation selectors', () => {
  const files = collectRendererFiles(RENDERER_DIR);
  assert.ok(files.length >= 25, 'Expected renderer sources and 21 locale bundles to be scanned');

  const violations = [];
  for (const fullPath of files) {
    const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const matches = line.match(FORBIDDEN_EMOJI_RE);
      if (matches && matches.length > 0) {
        violations.push({
          file: relPath,
          line: idx + 1,
          chars: [...new Set(matches)],
          snippet: line.trim().slice(0, 120)
        });
      }
    }
  }

  assert.equal(
    violations.length,
    0,
    `Found forbidden Windows color emojis in src/renderer:\n${violations
      .slice(0, 20)
      .map((v) => `  ${v.file}:${v.line} [${v.chars.join(' ')}] -> ${v.snippet}`)
      .join('\n')}`
  );
});

test('#overflow-menu items use crisp monochrome stroke SVGs and strictly preserve the >_ CLI icon', () => {
  const tplPath = path.join(RENDERER_DIR, 'template.html');
  const html = fs.readFileSync(tplPath, 'utf8');

  const menuStart = html.indexOf('<div id="overflow-menu"');
  assert.ok(menuStart >= 0, '#overflow-menu container must exist in template.html');
  const menuEnd = html.indexOf('</div>', menuStart);
  assert.ok(menuEnd > menuStart, '#overflow-menu closing tag must exist');
  const menuHtml = html.slice(menuStart, menuEnd + 6);

  const svgRequiredButtons = [
    { id: 'overflow-quota-btn', i18nKey: 'overflow.quota' },
    { id: 'overflow-context-btn', i18nKey: 'overflow.context' },
    { id: 'overflow-context-detail-btn', i18nKey: 'overflow.contextDetail' },
    { id: 'overflow-tokens-btn', i18nKey: 'overflow.tokens' },
    { id: 'overflow-cache-btn', i18nKey: 'overflow.cacheHit' },
    { id: 'overflow-requests-btn', i18nKey: 'overflow.requests' }
  ];

  for (const item of svgRequiredButtons) {
    const btnRe = new RegExp(`<button[^>]*id="${item.id}"[\\s\\S]*?<\\/button>`);
    const match = menuHtml.match(btnRe);
    assert.ok(match, `Button #${item.id} must exist inside #overflow-menu`);
    const btnHtml = match[0];
    assert.ok(btnHtml.includes(`data-i18n="${item.i18nKey}"`), `#${item.id} must keep data-i18n="${item.i18nKey}"`);
    assert.match(btnHtml, /<svg\b[^>]*viewBox="0 0 16 16"[^>]*>/, `#${item.id} must render a 16x16 monochrome SVG icon`);
    assert.match(btnHtml, /stroke="currentColor"/, `#${item.id} SVG must use stroke="currentColor"`);
    assert.match(btnHtml, /fill="none"/, `#${item.id} SVG must use fill="none"`);
  }

  const cliMatch = menuHtml.match(/<button[^>]*id="overflow-cli-btn"[\s\S]*?<\/button>/);
  assert.ok(cliMatch, 'Button #overflow-cli-btn must exist inside #overflow-menu');
  const cliHtml = cliMatch[0];
  assert.ok(cliHtml.includes('data-i18n="overflow.cli"'), '#overflow-cli-btn must keep data-i18n="overflow.cli"');
  assert.match(cliHtml, /<span[^>]*class="cli-icon"[^>]*>\s*(?:&gt;_|>_)\s*<\/span>/, '#overflow-cli-btn must preserve the >_ CLI icon unchanged');
});
