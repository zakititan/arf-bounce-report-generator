import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// MX1 console refresh (dark-only): single dark token set, no light theme or
// theme toggle, console sidebar width/accent, per-panel breadcrumb eyebrows,
// stylesheet cache-bust bumped with the app version. Asserted statically.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const INDEX_HTML = read('index.html');
const APP_JS = read('scripts', 'app.js');
const UI_JS = read('scripts', 'ui.js');
const MAIN_CSS = read('styles', 'main.css');

describe('dark-only console theme', () => {
  it('removes the theme toggle and head theme-init script', () => {
    assert.doesNotMatch(INDEX_HTML, /data-theme-toggle/);
    assert.doesNotMatch(INDEX_HTML, /localStorage\.getItem\('theme'\)/);
    assert.doesNotMatch(APP_JS, /initThemeToggle/);
    assert.doesNotMatch(UI_JS, /function initThemeToggle/);
  });

  it('has a single dark token set with the console palette', () => {
    assert.match(MAIN_CSS, /--color-bg: #07090c/);
    assert.match(MAIN_CSS, /--console-accent: #38bdf8/);
    assert.doesNotMatch(MAIN_CSS, /\[data-theme="light"\]/);
    assert.doesNotMatch(MAIN_CSS, /prefers-color-scheme: light/);
  });

  it('rolls DM Mono through labels, nav, buttons, and field values', () => {
    assert.match(MAIN_CSS, /\.field label \{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.field label \{[^}]*text-transform: uppercase/);
    assert.match(MAIN_CSS, /\.tab-btn \{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.logo-text \{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /input\[type="text"\][^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.btn \{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.assurance-btn \{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.section-title \{[^}]*font-family: var\(--font-mono\)/);
  });

  it('cache-busts the stylesheet and chips the app version at 4.27', () => {
    assert.match(INDEX_HTML, /href="\/styles\/main\.css\?v=4\.27"/);
    assert.match(INDEX_HTML, /<span class="version-chip" title="App version">v4\.27<\/span>/);
  });
});

describe('console sidebar and breadcrumbs', () => {
  it('sizes the sidebar to the console rail width', () => {
    assert.match(MAIN_CSS, /\.sidebar \{[^}]*width: 196px/);
  });

  it('gives every panel a mono breadcrumb eyebrow', () => {
    for (const crumb of ['ARF', 'BOUNCE', 'IP-SPIKE', 'ABUSE-SUSPENSION', 'DIRECT', 'DOMAIN-CHECK']) {
      assert.match(INDEX_HTML, new RegExp('REPORT-GEN / PANELS / ' + crumb), 'missing crumb ' + crumb);
    }
    assert.match(MAIN_CSS, /\.panel-crumb \{/);
  });
});

describe('MX1 console identity details', () => {
  it('uses the RG_ wordmark and lowercase square-marked cyan-active nav', () => {
    assert.match(INDEX_HTML, /<span class="logo-text">RG_<\/span>/);
    assert.match(MAIN_CSS, /\.tab-btn \{[^}]*text-transform: lowercase/);
    assert.match(MAIN_CSS, /\.sidebar-nav \.tab-btn::before \{[^}]*border-radius: 2px/);
    assert.match(MAIN_CSS, /\.sidebar-nav \.tab-btn\.active \{[^}]*var\(--console-accent\)/);
  });

  it('rolls DM Mono through the remaining label and button classes', () => {
    assert.match(MAIN_CSS, /\.domain-lookup-wrap label[^{]*\{[^}]*font-family: var\(--font-mono\)/);
    assert.match(MAIN_CSS, /\.btn-lookup[^{]*\{[^}]*font-family: var\(--font-mono\)/);
  });

  it('uses compact flat fields and the 10px radius token', () => {
    assert.match(MAIN_CSS, /--color-surface-2: #12202e/);
    assert.match(MAIN_CSS, /--radius-xl: 0\.625rem/);
    assert.match(MAIN_CSS, /input\[type="text"\][^}]*min-height: 34px/);
    assert.match(MAIN_CSS, /\.panel \{[^}]*box-shadow: none/);
  });

  it('abbreviates slim-rail labels via data-abbr instead of hiding them', () => {
    assert.match(INDEX_HTML, /data-abbr="ABUSE"/);
    assert.match(MAIN_CSS, /attr\(data-abbr\)/);
  });

  it('uses segmented Yes/No controls synced to hidden selects', () => {
    assert.match(INDEX_HTML, /data-seg-for="bounce-other-blocked"/);
    assert.match(INDEX_HTML, /data-seg-for="abusesuspend-other-blocked"/);
    assert.match(INDEX_HTML, /data-seg-for="ipspike-other-blocked"/);
    assert.match(APP_JS, /function initSegYnControls\(\)/);
    assert.match(APP_JS, /function syncSegYnGroup\(prefix\)/);
    assert.match(MAIN_CSS, /\.seg-yn \{/);
  });
});
