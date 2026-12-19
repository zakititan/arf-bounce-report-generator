import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Option B full layout (beyond the sidebar shell): each dense panel's main
// .panel-body groups its fields into section cards inside a two-column
// .panel-cols wrapper on wide screens. Below the breakpoint the columns use
// display:contents so the single-column flow is preserved. Domain Check
// stays single-column. Asserted statically (no DOM harness).

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const INDEX_HTML = read('index.html');
const MAIN_CSS = read('styles', 'main.css');

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

const panels = [
  ['arf', 'id="panel-arf"', 'id="panel-bounce"'],
  ['bounce', 'id="panel-bounce"', 'id="panel-ip-spike"'],
  ['ipspike', 'id="panel-ip-spike"', 'id="id="panel-abuse-suspension"'.replace('id="id="', 'id="')],
  ['abusesuspend', 'id="panel-abuse-suspension"', 'id="panel-direct"'],
  ['direct', 'id="panel-direct"', 'id="panel-domain-check"'],
];

describe('panel card layout', () => {
  for (const [name, start, end] of panels) {
    it(name + ' groups its fields into section cards in panel columns', () => {
      const panel = sliceBetween(INDEX_HTML, start, end);
      assert.match(panel, /class="panel-cols"/, name + ' missing panel-cols');
      assert.match(panel, /class="panel-col"/, name + ' missing panel-col');
      assert.match(panel, /class="section-card"/, name + ' missing section-card');
      assert.match(panel, /class="section-title"/, name + ' missing section-title');
    });
  }

  it('gives Bounce other-blocked a full-width field, with Valid Website in the Domain card', () => {
    const bounce = sliceBetween(INDEX_HTML, 'id="panel-bounce"', 'id="panel-ip-spike"');
    assert.doesNotMatch(bounce, /field-row[\s\S]{0,200}bounce-other-blocked/);
    assert.ok(
      bounce.indexOf('id="bounce-website"') > bounce.indexOf('id="bounce-domain-result"'),
      'Valid Website should sit in the Domain card after the lookup results'
    );
  });

  it('keeps Domain Check single-column (no panel-cols)', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-domain-check"', '</section>');
    assert.doesNotMatch(panel, /panel-cols/);
  });

  it('wraps the Domain Check input in a section card like every other panel', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-domain-check"', 'id="domaincheck-report"');
    assert.match(panel, /class="section-card"/);
    assert.match(panel, /class="section-title"/);
    assert.ok(
      panel.indexOf('class="section-card"') < panel.indexOf('id="domaincheck-account"'),
      'Domain Check input should sit inside a section card'
    );
  });

  it('keeps output sections outside the card columns', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-abuse-suspension"', 'id="panel-direct"');
    assert.ok(
      panel.indexOf('panel-cols') < panel.indexOf('abusesuspend-output-section'),
      'output section must come after (outside) the panel-cols grid'
    );
  });
});

describe('panel card layout CSS', () => {
  it('grids the columns on wide screens and flows single-column below', () => {
    assert.match(MAIN_CSS, /\.panel-cols \{/);
    assert.match(MAIN_CSS, /grid-template-columns: 1\.4fr 1fr/);
    assert.match(MAIN_CSS, /\.panel-col \{[^}]*display: contents/);
    assert.match(MAIN_CSS, /\.section-card \{[^}]*display: flex/);
    assert.match(MAIN_CSS, /\.section-title \{/);
  });

  it('caps the outer panel for Domain Check and insets the sticky action bar (mockup generate row)', () => {
    assert.match(MAIN_CSS, /section\.panel:has\(#panel-domain-check\.active\) \{ max-width: 880px/);
    assert.doesNotMatch(MAIN_CSS, /#panel-domain-check \{ max-width/);
    assert.doesNotMatch(MAIN_CSS, /#panel-domain-check \.panel-body/);
    assert.match(MAIN_CSS, /\.tab-panel > \.panel-actions\.sticky \{[^}]*width: auto/);
    assert.doesNotMatch(MAIN_CSS, /width: calc\(100% \+ 2 \* var\(--space-6\)\)/);
  });
});
