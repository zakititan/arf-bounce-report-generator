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
    assert.match(INDEX_HTML, /data-tab="abuse-suspension"[^>]*>(?:<span class="tab-label"(?: [^>]*)?>)?abuse-suspension(?:<\/span>)?<\/button>/);
    assert.match(INDEX_HTML, /id="panel-abuse-suspension" class="tab-panel"/);
    assert.match(INDEX_HTML, /id="abusesuspend-title">Abuse Suspension<\/h2>/);
  });

  it('has Bounce-style other-blocked fields', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-abuse-suspension"', '<!-- DIRECT UNSUSPEND PANEL');
    assert.match(panel, /<label for="abusesuspend-other-blocked">Other Blocked Email in Domain\?<span class="req">\*<\/span><\/label>/);
    assert.match(panel, /id="abusesuspend-other-blocked"[^>]*aria-required="true"[^>]*data-action="toggle-other-blocked"[^>]*data-panel="abusesuspend"/);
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

  it('bumps the extension version floor to 4.26', () => {
    assert.match(MANIFEST, /"version": "4\.26"/);
    assert.match(MANIFEST, /Abuse Suspension/);
    assert.match(INDEX_HTML, /MIN_VERSION = '4\.26'/);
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

  it('exports a pure password-check account builder', () => {
    assert.match(REPORT_ACTIONS, /export function buildPasswordCheckAccounts\(/);
  });
});

describe('Abuse Suspension auto password check', () => {
  it('has a per-mailbox pill container in the partner results panel', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-abuse-suspension"', '<!-- DIRECT UNSUSPEND PANEL');
    assert.match(panel, /id="abusesuspend-partner-results"/);
    assert.match(panel, /id="abusesuspend-pwd-check-pills" class="pwd-check-rows"/);
    assert.doesNotMatch(panel, /abusesuspend-pwd-check-rows/);
  });

  it('launches checks in parallel with per-request pending entries and watchdogs', () => {
    assert.match(APP_JS, /function queuePasswordChecks\(prefix = 'abusesuspend', force\)/);
    assert.match(APP_JS, /const _pendingPartnerRequests = new Map\(\)/);
    assert.match(APP_JS, /registerPendingRequest\(_pendingPartnerRequests,/);
    assert.match(APP_JS, /PWD_CHECK_TIMEOUT_MS = 65000/);
    assert.match(APP_JS, /buildPasswordCheckAccounts\(/);
    assert.match(APP_JS, /if \(force\) checkPasswordChange\(prefix\);/);
    assert.match(APP_JS, /checkPasswordChange\(prefix, account, true\)/);
    assert.doesNotMatch(APP_JS, /pumpPasswordCheckQueue|advancePasswordCheckQueue|_pwdCheckInFlight/);
  });

  it('triggers from domain lookup, generate, and the manual button', () => {
    const lookup = sliceBetween(APP_JS, 'async function _doLookup(prefix)', 'async function checkWebsite(prefix, domain)');
    assert.match(lookup, /prefix === 'abusesuspend' \|\| prefix === 'ipspike'\) queuePasswordChecks\(prefix\)/);
    const generate = sliceBetween(APP_JS, 'function generateAbuseSuspend()', 'function clearAbuseSuspend(opts)');
    assert.match(generate, /queuePasswordChecks\(\)/);
    assert.match(APP_JS, /\(panel === 'abusesuspend' \|\| panel === 'ipspike'\) \? queuePasswordChecks\(panel, true\) : checkPasswordChange\(panel\)/);
  });

  it('routes each result to its pending entry, not a single active slot', () => {
    assert.match(APP_JS, /function handlePartnerPanelResult\(entry, result\)/);
    assert.match(APP_JS, /consumePendingRequest\(_pendingPartnerRequests,/);
    assert.doesNotMatch(APP_JS, /__partnerPanelPrefix|_activePartnerRequestId/);
  });

  it('auto-runs checks when the other-blocked detail is filled', () => {
    assert.match(APP_JS, /getElementById\(prefix \+ '-other-blocked-detail'\)/);
    assert.match(APP_JS, /_pwdCheckScheduleTimers\[prefix\] = setTimeout\(\(\) => queuePasswordChecks\(prefix\), 600\)/);
  });

  it('applies dropdown/assurance only for the main account and updates its pill', () => {
    const setResult = sliceBetween(APP_JS, 'function setPartnerPanelResult(prefix, account, result, queued)', '// ── Extension Modal');
    assert.match(setResult, /const queuedAccount = queued \? account : null;/);
    assert.match(setResult, /const isMain =/);
    assert.match(setResult, /if \(isMain && select\)/);
    assert.match(setResult, /updatePasswordCheckPill\(/);
    assert.match(APP_JS, /function updatePasswordCheckPill\(prefix, account, result\)/);
    assert.match(APP_JS, /function renderPasswordCheckPills\(prefix\)/);
    assert.match(APP_JS, /classifyPasswordCheckPill\(result\)/);
    assert.doesNotMatch(APP_JS, /function renderPasswordCheckRow\(/);
  });

  it('shows pending pills as soon as checks are queued', () => {
    const queue = sliceBetween(APP_JS, 'function queuePasswordChecks(prefix', 'function resetPasswordCheckButton(prefix)');
    assert.match(queue, /state: 'pending'/);
    assert.match(queue, /renderPasswordCheckPills\(prefix\)/);
    assert.match(queue, /prefix \+ '-partner-results'/);
    assert.match(queue, /style\.display = 'flex'/);
    assert.match(queue, /checkPasswordChange\(prefix, account, true\)/);
  });

  it('generalizes the queue by panel with per-panel dedupe keys', () => {
    assert.match(APP_JS, /_pwdCheckKeys\[prefix\]/);
    assert.match(APP_JS, /function cancelPasswordChecks\(prefix\)/);
    const clearIp = sliceBetween(APP_JS, 'function clearIPspike(opts)', 'function validateAbuseSuspend()');
    assert.match(clearIp, /cancelPasswordChecks\('ipspike'\)/);
  });

  it('renders pills for whichever panel queued the check', () => {
    const setResult = sliceBetween(APP_JS, 'function setPartnerPanelResult(prefix, account, result, queued)', '// ── Extension Modal');
    assert.match(setResult, /const pillAccount = queued \? account : null;/);
    assert.match(setResult, /updatePasswordCheckPill\(prefix, pillAccount, result\)/);
  });

  it('auto-runs the IP Spike check on unsuspend as a safety net', () => {
    const unsuspend = sliceBetween(APP_JS, 'function unsuspendAccount(prefix, btn)', 'function validateDirectInputs()');
    assert.match(unsuspend, /prefix === 'ipspike'\) queuePasswordChecks\('ipspike'\)/);
  });

  it('renders compact status rows (dot + word) for every mailbox state', () => {
    const render = sliceBetween(APP_JS, 'function renderPasswordCheckPills(prefix)', '// ── Extension Modal');
    assert.match(render, /pwd-check-row/);
    assert.match(render, /pwd-check-dot/);
    assert.match(render, /Password changed/);
    assert.match(render, /Not changed/);
    assert.match(render, /Check failed/);
    assert.match(render, /Checking/);
    assert.doesNotMatch(render, /'verdict (confirmed|failed|unknown|pending)'/);
  });

  it('resets pending checks, pill state, and pills on Clear', () => {
    const clear = sliceBetween(APP_JS, 'function clearAbuseSuspend(opts)', 'function setBtnPending(btn, label');
    assert.match(clear, /cancelPasswordChecks\('abusesuspend'\)/);
    assert.match(clear, /_pwdCheckPills\.abusesuspend = \{\}/);
    assert.match(clear, /abusesuspend-pwd-check-pills/);
  });

  it('drops the old text-row CSS', () => {
    assert.doesNotMatch(MAIN_CSS, /#abusesuspend-pwd-check-rows/);
  });

  it('requires the password-changed answer to be Yes before generating', () => {
    const validate = sliceBetween(APP_JS, 'function validateAbuseSuspend()', 'function generateAbuseSuspend()');
    assert.match(validate, /'abusesuspend-pwd-changed'/);
    assert.match(validate, /if \(v\('abusesuspend-pwd-changed'\) !== 'Yes'\)/);
    assert.match(validate, /label: 'Password changed after suspension \(must be Yes\)'/);
  });

  it('wraps status rows instead of overflowing narrow cards', () => {
    assert.match(MAIN_CSS, /\.pwd-check-row \{[^}]*flex-wrap: wrap/);
    assert.match(MAIN_CSS, /\.pwd-check-acct \{[^}]*min-width: 0/);
  });

  it('kicks off password checks before validating on Generate', () => {
    const generate = sliceBetween(APP_JS, 'function generateAbuseSuspend()', 'function clearAbuseSuspend(opts)');
    const queueAt = generate.indexOf('queuePasswordChecks()');
    const validateAt = generate.indexOf('validateAbuseSuspend()');
    assert.notEqual(queueAt, -1, 'generate does not queue password checks');
    assert.notEqual(validateAt, -1, 'generate does not validate');
    assert.ok(queueAt < validateAt, 'password checks must be queued before validation runs');
  });
});
