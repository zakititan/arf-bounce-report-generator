import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// IP Spike gained Abuse Suspension's other-blocked field and multi-mailbox
// parallel password checks (with per-account pills). The wiring lives in
// index.html / scripts/app.js, which have no DOM harness — assert the
// markup and wiring statically, as the other wiring tests do. The account
// building itself is unit-tested in pureFunctions.test.js.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const INDEX_HTML = read('index.html');
const APP_JS = read('scripts', 'app.js');
const REPORT_ACTIONS = read('scripts', 'report-actions.js');
const PARTNER_CONTENT = read('extension', 'content-partner-panel.js');
const BACKGROUND = read('extension', 'background.js');

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

describe('IP Spike other-blocked markup', () => {
  const panel = sliceBetween(INDEX_HTML, 'id="panel-ip-spike"', '<!-- ABUSE SUSPENSION PANEL');

  it('has Bounce/Abuse-style other-blocked fields', () => {
    assert.match(panel, /<label for="ipspike-other-blocked">Other Blocked Email in Domain\?<span class="req">\*<\/span><\/label>/);
    assert.match(panel, /id="ipspike-other-blocked"[^>]*aria-required="true"[^>]*data-action="toggle-other-blocked"[^>]*data-panel="ipspike"/);
    assert.match(panel, /id="ipspike-other-blocked-detail-wrap"/);
    assert.match(panel, /<label for="ipspike-other-blocked-detail">Blocked Email Account\(s\) in Same Domain<span class="req">\*<\/span><\/label>/);
    assert.match(panel, /id="ipspike-other-blocked-detail" placeholder=/);
  });

  it('has a pills container in its Partner Panel results card', () => {
    assert.match(panel, /id="ipspike-partner-results"/);
    assert.match(panel, /id="ipspike-pwd-check-pills" class="pwd-check-rows"/);
  });
});

describe('IP Spike other-blocked wiring', () => {
  it('extends the account builders to the ipspike prefix', () => {
    assert.match(REPORT_ACTIONS, /prefix === 'bounce' \|\| prefix === 'abusesuspend' \|\| prefix === 'ipspike'/);
    assert.match(REPORT_ACTIONS, /export function buildPasswordCheckAccounts\(account, otherBlocked, blockedDetail, prefix = 'abusesuspend'\)/);
  });

  it('validates the other-blocked fields before IP Spike unsuspend', () => {
    const unsuspend = sliceBetween(APP_JS, 'function unsuspendAccount(prefix, btn)', 'function validateDirectInputs()');
    assert.match(unsuspend, /prefix === 'ipspike' && !otherBlocked/);
    assert.match(unsuspend, /other emails are blocked in this domain/);
    assert.match(unsuspend, /prefix === 'ipspike' && otherBlocked === 'Yes' && !\(blockedDetail \|\| ''\)\.trim\(\)/);
    assert.match(unsuspend, /other blocked email account\(s\) in this domain/);
  });

  it('feeds the IP Spike other-blocked fields into the password queue', () => {
    const queue = sliceBetween(APP_JS, 'function queuePasswordChecks(prefix', 'function resetPasswordCheckButton(prefix)');
    assert.match(queue, /v\('ipspike-account'\), v\('ipspike-other-blocked'\), v\('ipspike-other-blocked-detail'\), 'ipspike'/);
  });

  it('auto-runs checks when either panel\'s other-blocked detail is filled', () => {
    assert.match(APP_JS, /\['abusesuspend', 'ipspike'\]\.forEach/);
    assert.match(APP_JS, /getElementById\(prefix \+ '-other-blocked-detail'\)/);
    assert.match(APP_JS, /_pwdCheckScheduleTimers\[prefix\] = setTimeout\(\(\) => queuePasswordChecks\(prefix\), 600\)/);
  });

  it('renders pills per panel', () => {
    assert.match(APP_JS, /function updatePasswordCheckPill\(prefix, account, result\)/);
    assert.match(APP_JS, /function renderPasswordCheckPills\(prefix\)/);
    assert.match(APP_JS, /getElementById\(prefix \+ '-pwd-check-pills'\)/);
    const setResult = sliceBetween(APP_JS, 'function setPartnerPanelResult(prefix, account, result, queued)', '// ── Extension Modal');
    assert.match(setResult, /const pillAccount = queued \? account : null;/);
  });

  it('clears the other-blocked fields on Clear (and thus Clear all)', () => {
    const clear = sliceBetween(APP_JS, 'function clearIPspike(opts)', 'function validateAbuseSuspend()');
    assert.match(clear, /'ipspike-other-blocked'/);
    assert.match(clear, /'ipspike-other-blocked-detail'/);
    assert.match(APP_JS, /toggleOtherBlockedField\('', 'ipspike'\)/);
  });

  it('resets IP Spike pill state on Clear', () => {
    const clear = sliceBetween(APP_JS, 'function clearIPspike(opts)', 'function validateAbuseSuspend()');
    assert.match(clear, /cancelPasswordChecks\('ipspike'\)/);
    assert.match(clear, /_pwdCheckPills\.ipspike = \{\}/);
    assert.match(clear, /ipspike-pwd-check-pills/);
  });
});

describe('IP Spike 2FA pills', () => {
  it('records the 2FA classification per pill', () => {
    assert.match(APP_JS, /twoFa: classifyTwoFactorPill\(result\)/);
    assert.match(APP_JS, /classifyTwoFactorPill/);
  });

  it('renders 2FA status only for IP Spike, alongside the password status', () => {
    const render = sliceBetween(APP_JS, 'function renderPasswordCheckPills(prefix)', '// ── Extension Modal');
    assert.match(render, /prefix === 'ipspike'/);
    assert.match(render, /2FA on/);
    assert.match(render, /2FA missing/);
    assert.match(render, /pwd-check-dot/);
    assert.doesNotMatch(render, /verdict (confirmed|failed|unknown|pending)/);
  });

  it('shows 2FA missing (red dot) when 2FA was not found, not a ? pill', () => {
    const render = sliceBetween(APP_JS, 'function renderPasswordCheckPills(prefix)', '// ── Extension Modal');
    assert.match(render, /2FA missing/);
    assert.match(render, /2FA not found/);
    assert.doesNotMatch(render, /'\? 2FA '/);
    assert.doesNotMatch(render, /2FA status unknown/);
  });

  it('scrapes the 2FA flag before opening Account History', () => {
    const scrapeAt = PARTNER_CONTENT.indexOf('detectTwoFactorEnabled');
    const historyAt = PARTNER_CONTENT.indexOf('viewHistoryBtn.click()');
    assert.notEqual(scrapeAt, -1, 'partner content never reads the 2FA flag');
    assert.notEqual(historyAt, -1, 'partner content never opens Account History');
    assert.ok(scrapeAt < historyAt, '2FA flag must be read before the Account History click');
    assert.match(PARTNER_CONTENT, /twoFactorEnabled/);
  });

  it('passes the 2FA flag through the background lookup response', () => {
    assert.match(BACKGROUND, /twoFactorEnabled/);
    assert.match(BACKGROUND, /result\.twoFactorEnabled/);
  });
});
