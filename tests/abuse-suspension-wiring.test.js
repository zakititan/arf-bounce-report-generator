import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The SMTP Suspension panel was fully renamed to Abuse Suspension
// (prefix smtpsuspend -> abusesuspend) and gained Bounce's
// other-blocked-email flow. The panel wiring lives in index.html /
// scripts/app.js, which have no DOM harness — so, like the other
// wiring tests, assert markup and wiring statically, and assert the
// old tokens are gone where they must not survive. Legacy-only
// strings intentionally remain in scripts/report-actions.js (the
// pre-rename JIRA-summary sniff and sheet-header strip).

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const INDEX_HTML = read('index.html');
const APP_JS = read('scripts', 'app.js');
const REPORT_ACTIONS = read('scripts', 'report-actions.js');
const MAIN_CSS = read('styles', 'main.css');
const RG_LIB = read('extension', 'rg-lib.js');
const CONTENT_WEBAPP = read('extension', 'content-webapp.js');
const MANIFEST = read('extension', 'manifest.json');

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

describe('Abuse Suspension panel markup', () => {
  it('has a tab and title under the new name', () => {
    assert.match(INDEX_HTML, /data-tab="abuse-suspension"[^>]*>Abuse Suspension<\/button>/);
    assert.match(INDEX_HTML, /id="panel-abuse-suspension" class="tab-panel"/);
    assert.match(INDEX_HTML, /id="abusesuspend-title">Abuse Suspension<\/h2>/);
  });

  it('has Bounce-style other-blocked fields', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-abuse-suspension"', '<!-- DIRECT UNSUSPEND PANEL');
    assert.match(panel, /<label for="abusesuspend-other-blocked">Other Blocked Email in Domain\?<span class="req">\*<\/span><\/label>/);
    assert.match(panel, /id="abusesuspend-other-blocked" aria-required="true" data-action="toggle-other-blocked" data-panel="abusesuspend"/);
    assert.match(panel, /id="abusesuspend-other-blocked-detail-wrap"/);
    assert.match(panel, /<label for="abusesuspend-other-blocked-detail">Blocked Email Account\(s\) in Same Domain<span class="req">\*<\/span><\/label>/);
    assert.match(panel, /id="abusesuspend-other-blocked-detail" placeholder=/);
  });
});

describe('old SMTP Suspension tokens are gone', () => {
  const oldToken = /smtpsuspend|SMTPSuspend|smtp-suspension|SMTP Suspension|SMTP_unsuspension|SMTP Compromised/;

  it('leaves no old token in the webapp UI, styles, or extension bridge', () => {
    for (const [name, text] of [
      ['index.html', INDEX_HTML],
      ['scripts/app.js', APP_JS],
      ['styles/main.css', MAIN_CSS],
      ['extension/rg-lib.js', RG_LIB],
      ['extension/content-webapp.js', CONTENT_WEBAPP],
    ]) {
      assert.doesNotMatch(text, oldToken, name + ' still contains an old SMTP Suspension token');
    }
  });

  it('bumps the extension version floor to 4.25', () => {
    assert.match(MANIFEST, /"version": "4\.25"/);
    assert.match(MANIFEST, /Abuse Suspension/);
    assert.match(INDEX_HTML, /MIN_VERSION = '4\.25'/);
  });
});

describe('other-blocked wiring in scripts/app.js', () => {
  it('generalizes the toggle to the field\'s panel', () => {
    assert.match(APP_JS, /toggleOtherBlockedField\(target\.value, target\.getAttribute\('data-panel'\) \|\| 'bounce'\)/);
    const toggle = sliceBetween(APP_JS, 'function toggleOtherBlockedField(val, prefix', 'function toggleAssurance(btn, prefix)');
    assert.match(toggle, /prefix \+ '-other-blocked-detail-wrap'/);
    assert.match(toggle, /prefix \+ '-other-blocked-detail'/);
  });

  it('validates the other-blocked fields when generating', () => {
    const validate = sliceBetween(APP_JS, 'function validateAbuseSuspend()', 'function generateAbuseSuspend()');
    assert.match(validate, /abusesuspend-other-blocked/);
    assert.match(validate, /AbuseSuspend/);
    assert.match(validate, /if \(v\('abusesuspend-other-blocked'\) === 'Yes' && !v\('abusesuspend-other-blocked-detail'\)\)/);
  });

  it('puts the blocked accounts into the generated report like Bounce', () => {
    const generate = sliceBetween(APP_JS, 'function generateAbuseSuspend()', 'function clearAbuseSuspend(opts)');
    assert.match(generate, /'Other blocked email account in the same domain : '/);
    assert.match(generate, /if \(otherBlocked === 'Yes'\) lines\.push\('Blocked account\(s\) in same domain : '/);
  });

  it('reads the other-blocked fields for unsuspend by prefix, not Bounce-only', () => {
    const unsuspend = sliceBetween(APP_JS, 'function unsuspendAccount(prefix, btn)', 'function validateDirectInputs()');
    assert.match(unsuspend, /getElementById\(prefix \+ '-other-blocked'\)/);
    assert.match(unsuspend, /getElementById\(prefix \+ '-other-blocked-detail'\)/);
    assert.doesNotMatch(unsuspend, /prefix === 'bounce' \? document\.getElementById\('bounce-other-blocked'\)/);
  });

  it('clears the other-blocked fields and hides the conditional wrap on Clear', () => {
    const clear = sliceBetween(APP_JS, 'function clearAbuseSuspend(opts)', 'function setBtnPending(btn, label');
    assert.match(clear, /'abusesuspend-other-blocked'/);
    assert.match(clear, /'abusesuspend-other-blocked-detail'/);
    assert.match(APP_JS, /toggleOtherBlockedField\('', 'abusesuspend'\)/);
  });
});

describe('rename seams in scripts/report-actions.js', () => {
  it('maps the new prefix to the ABUSE sheet type', () => {
    assert.match(REPORT_ACTIONS, /prefix === 'abusesuspend'\) return 'ABUSE'/);
    assert.doesNotMatch(REPORT_ACTIONS, /smtpsuspend/);
  });

  it('extends buildUnsuspendAccounts to abusesuspend', () => {
    assert.match(REPORT_ACTIONS, /prefix === 'bounce' \|\| prefix === 'abusesuspend'/);
  });

  it('keeps legacy SMTP sniff/strip aliases next to the new Abuse ones', () => {
    assert.match(REPORT_ACTIONS, /'Abuse', \/\\babuse unsuspension\\b\/i/);
    assert.match(REPORT_ACTIONS, /'Abuse', \/\\bsmtp compromised\\b\/i/);
    assert.match(REPORT_ACTIONS, /!line\.startsWith\('#Abuse Suspension'\)/);
    assert.match(REPORT_ACTIONS, /!line\.startsWith\('#SMTP Suspension'\)/);
  });
});
