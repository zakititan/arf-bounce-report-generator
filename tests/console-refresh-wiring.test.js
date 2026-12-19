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

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

describe('dark-only console theme', () => {
  it('removes the theme toggle and head theme-init script', () => {
    assert.doesNotMatch(INDEX_HTML, /data-theme-toggle/);
    assert.doesNotMatch(INDEX_HTML, /localStorage\.getItem\('theme'\)/);
    assert.doesNotMatch(APP_JS, /initThemeToggle/);
    assert.doesNotMatch(UI_JS, /function initThemeToggle/);
  });

  it('has a single dark token set with the console palette', () => {
    assert.match(MAIN_CSS, /--color-bg: #05080c/);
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
    assert.match(MAIN_CSS, /\.panel-title \{[^}]*font-family: var\(--font-mono\)/);
  });

  it('cache-busts the stylesheet and chips the app version at 4.29', () => {
    assert.match(INDEX_HTML, /href="\/styles\/main\.css\?v=4\.29"/);
    assert.match(INDEX_HTML, /<span class="version-chip" title="App version">v4\.29<\/span>/);
  });
});

describe('console sidebar and breadcrumbs', () => {
  it('sizes the sidebar to the console rail width', () => {
    assert.match(MAIN_CSS, /\.sidebar \{[^}]*width: 188px/);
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
    assert.match(MAIN_CSS, /--color-surface-2: #0a121c/);
    assert.match(MAIN_CSS, /--radius-xl: 0\.625rem/);
    assert.match(MAIN_CSS, /input\[type="text"\][^}]*min-height: 34px/);
    assert.match(MAIN_CSS, /\.panel \{[^}]*box-shadow: none/);
  });

  it('keeps full sidebar labels at medium widths (mockup), shrinking type instead of abbreviating', () => {
    assert.match(INDEX_HTML, /data-abbr="ABUSE"/);
    assert.match(MAIN_CSS, /@media \(max-width: 1100px\)[\s\S]{0,400}width: 168px/);
    assert.doesNotMatch(MAIN_CSS, /\.sidebar-nav \.tab-label \{ font-size: 0/);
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

// The MX1 mockup (approved design): one framed console shell, plain RG_
// wordmark, muted square nav dots, hyphenated lowercase labels, flat panel
// surface (no stepper, no title dot, no ambient glow), dense cards with
// right-aligned lookup rows, tinted assurance pills, and an inset GENERATE
// row. Abuse Suspension mirrors the mockup composition directly: ACCOUNT
// left, LOOKUP + PASSWORD cards right, ASSURANCES + SCREENSHOTS bottom row.
describe('MX1 mockup fidelity', () => {
  it('frames the whole app in one bordered console shell with a flat panel surface', () => {
    assert.match(MAIN_CSS, /\.app-shell \{[^}]*margin: 12px[^}]*border: 1px solid var\(--color-border\)[^}]*border-radius: 14px/);
    assert.match(MAIN_CSS, /\.panel \{[^}]*background: transparent[^}]*border: 0[^}]*max-width: none[^}]*box-shadow: none/);
    assert.match(MAIN_CSS, /body::before \{[^}]*display: none/);
  });

  it('drops the stepper and the panel-title accent dot', () => {
    assert.match(MAIN_CSS, /\.progress-stepper \{[^}]*display: none/);
    assert.doesNotMatch(MAIN_CSS, /\.panel-title::before/);
  });

  it('uses the plain cyan RG_ wordmark and muted square dots with hyphen labels', () => {
    assert.match(MAIN_CSS, /\.logo-icon \{[^}]*display: none/);
    assert.match(MAIN_CSS, /\.logo-text \{[^}]*color: var\(--console-accent\)/);
    for (const label of ['arf', 'bounce', 'ip-spike', 'abuse-suspension', 'direct', 'domain-check']) {
      assert.match(INDEX_HTML, new RegExp('>' + label + '<'), 'missing nav label ' + label);
    }
    assert.match(INDEX_HTML, />extension</);
    assert.match(INDEX_HTML, />clear-all</);
    assert.match(MAIN_CSS, /\.sidebar-nav \.tab-btn::before \{[^}]*background: var\(--color-text-faint\)/);
    assert.doesNotMatch(MAIN_CSS, /--tab-accent:/);
    assert.match(MAIN_CSS, /\.sidebar-foot \.topbar-btn::before \{/);
  });

  it('lays out dense columns with right-aligned lookup values and tinted assurance pills', () => {
    assert.match(MAIN_CSS, /grid-template-columns: 1\.4fr 1fr/);
    assert.match(MAIN_CSS, /\.domain-result-row \{[^}]*justify-content: space-between/);
    assert.match(MAIN_CSS, /\.assurance-btn\.active \{[^}]*color: var\(--console-accent\)/);
    assert.match(MAIN_CSS, /\.conditional-field \{[^}]*background: transparent[^}]*border: 0/);
  });

  it('gives Abuse Suspension the mockup bottom row (Assurances + Screenshots cards)', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-abuse-suspension"', '<!-- DIRECT UNSUSPEND PANEL');
    assert.doesNotMatch(panel, /Password &amp; Assurances/);
    assert.match(panel, /<h3 class="section-title">Password<\/h3>/);
    assert.ok(panel.indexOf('panel-bottom-row') > panel.indexOf('abusesuspend-pwd-check-pills'), 'bottom row follows the password card');
    assert.ok(panel.indexOf('panel-bottom-row') < panel.indexOf('abusesuspend-output-section'), 'bottom row stays outside the output section');
    assert.match(panel, /class="section-card">\s*<h3 class="section-title">Assurances/);
    assert.match(panel, /class="section-card">\s*<h3 class="section-title">Screenshots<\/h3>/);
    assert.match(MAIN_CSS, /\.panel-bottom-row \{[^}]*display: grid/);
  });

  it('insets the generate row like the mockup, with a plain req counter', () => {
    assert.match(MAIN_CSS, /\.panel-actions \{[^}]*padding: 14px 0 0/);
    assert.match(MAIN_CSS, /\.req-counter::after \{[^}]*content: ' req'/);
    assert.match(MAIN_CSS, /\.panel-actions \.hint \{[^}]*display: none/);
  });
});
