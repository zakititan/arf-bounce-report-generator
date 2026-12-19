import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Whole-app visual refresh (Option B1+B3): the topbar/tab-bar shell becomes
// an expanded sidebar present in both themes, panels lay out in a two-column
// grid on wide screens, the rail slims at <=1100px and collapses to a top
// strip at <=760px. The wiring lives in index.html / styles / app.js, which
// have no DOM harness — assert structure and CSS hooks statically.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const INDEX_HTML = read('index.html');
const APP_JS = read('scripts', 'app.js');
const MAIN_CSS = read('styles', 'main.css');

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

describe('sidebar shell markup', () => {
  it('houses the logo, tab nav, and utility actions in an aside', () => {
    const sidebar = sliceBetween(INDEX_HTML, '<aside class="sidebar">', '</aside>');
    for (const tab of ['arf', 'bounce', 'ip-spike', 'abuse-suspension', 'direct', 'domain-check']) {
      assert.match(sidebar, new RegExp('data-tab="' + tab + '"'), 'sidebar missing tab ' + tab);
    }
    assert.match(sidebar, /id="ext-download-btn"/);
    assert.match(sidebar, /id="clear-all-btn"/);
    assert.doesNotMatch(sidebar, /data-theme-toggle/);
    assert.match(sidebar, /class="logo-text"/);
  });

  it('moves the tab nav out of the report panel section', () => {
    assert.doesNotMatch(INDEX_HTML, /<header class="topbar">/);
    const section = sliceBetween(INDEX_HTML, '<main class="main-content">', '<div class="tab-content">');
    assert.doesNotMatch(section, /tab-btn/);
  });

  it('wraps main and footer in the content column', () => {
    assert.match(INDEX_HTML, /<div class="content-col">/);
    const between = sliceBetween(INDEX_HTML, '<div class="content-col">', '<footer class="site-footer"');
    assert.match(between, /<main class="main-content">/);
  });
});

describe('sidebar layout CSS', () => {
  it('defines the sidebar surface token', () => {
    assert.ok((MAIN_CSS.match(/--sidebar-bg/g) || []).length >= 2, 'expected --sidebar-bg definition and use');
    assert.match(MAIN_CSS, /\.sidebar \{/);
  });

  it('widens panels and grids panel bodies on wide screens', () => {
    assert.match(MAIN_CSS, /\.panel \{[^}]*max-width: none/);
    assert.match(MAIN_CSS, /@media \(min-width: 761px\)/);
    assert.match(MAIN_CSS, /grid-template-columns: 1\.4fr 1fr/);
  });

  it('keeps the labelled sidebar at medium widths and collapses to a top strip on small screens', () => {
    assert.match(MAIN_CSS, /@media \(max-width: 1100px\)/);
    assert.match(MAIN_CSS, /@media \(max-width: 1100px\)[\s\S]{0,300}width: 168px/);
    assert.match(MAIN_CSS, /@media \(max-width: 760px\)/);
  });

  it('cache-busts the stylesheet by app version so CSS updates cannot go stale', () => {
    assert.match(INDEX_HTML, /href="\/styles\/main\.css\?v=4\.29"/);
  });
});

describe('sidebar tab keyboard navigation', () => {
  it('supports vertical arrow keys in the rail', () => {
    assert.match(APP_JS, /ArrowDown/);
    assert.match(APP_JS, /ArrowUp/);
  });
});
