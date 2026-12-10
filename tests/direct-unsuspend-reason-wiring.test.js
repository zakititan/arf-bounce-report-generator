import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Direct Unsuspend custom reason: the field + bridge wiring lives in
// index.html / scripts/app.js, which have no DOM harness — so, like the
// Domain Check wiring tests, assert the markup and the message shape
// statically. The fallback logic itself is unit-tested in
// pureFunctions.test.js (resolveDirectUnsuspendReason).

const APP_JS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'app.js'),
  'utf8'
);
const INDEX_HTML = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'),
  'utf8'
);

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'missing marker: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'missing marker: ' + endMarker);
  return text.slice(start, end);
}

describe('Direct Unsuspend reason field markup', () => {
  it('has an optional reason field inside the direct panel', () => {
    const panel = sliceBetween(INDEX_HTML, 'id="panel-direct"', '<!-- DOMAIN CHECK PANEL');
    assert.match(panel, /<label for="direct-reason">/);
    assert.match(panel, /id="direct-reason"/);
  });

  it('does not mark the reason field required, so the required counter is unchanged', () => {
    const field = sliceBetween(INDEX_HTML, 'for="direct-reason"', '</div>');
    assert.doesNotMatch(field, /aria-required="true"/);
    assert.doesNotMatch(field, /class="req"/);
  });

  it('does not mark the JIRA link required — a filled reason can replace it', () => {
    const field = sliceBetween(INDEX_HTML, 'for="direct-jira-link"', '</div>');
    assert.doesNotMatch(field, /aria-required="true"/);
    assert.doesNotMatch(field, /class="req"/);
  });
});

describe('Direct Unsuspend reason wiring in scripts/app.js', () => {
  const unsuspendDirect = sliceBetween(
    APP_JS,
    'function unsuspendDirect(btn)',
    'function fetchJiraDescription(jiraUrl)'
  );
  const validateDirectInputs = sliceBetween(
    APP_JS,
    'function validateDirectInputs()',
    'function unsuspendDirect(btn)'
  );
  const clearDirect = sliceBetween(
    APP_JS,
    'function clearDirect(opts)',
    'function logToSheet(prefix)'
  );
  const logDirectToSheet = sliceBetween(
    APP_JS,
    'async function logDirectToSheet(btn)',
    'function markDirectJiraDone(accounts)'
  );

  it('resolves the posted reason from the custom field, falling back to the JIRA link', () => {
    assert.match(validateDirectInputs, /getElementById\('direct-reason'\)/);
    assert.match(validateDirectInputs, /resolveDirectUnsuspendReason\(/);
    assert.match(unsuspendDirect, /reason: reason,/);
    assert.doesNotMatch(unsuspendDirect, /reason: jiraLink,/);
  });

  it('validates the JIRA URL only when one is entered, and rejects both-blank', () => {
    assert.match(validateDirectInputs, /if \(jiraLink && !isSafeJiraUrl\(jiraLink\)\)/);
    assert.match(validateDirectInputs, /if \(!reason\) \{/);
    assert.match(validateDirectInputs, /Please enter a JIRA link or an unsuspension reason/);
  });

  it('still sends the JIRA link as zdLink', () => {
    assert.match(unsuspendDirect, /zdLink: jiraLink,/);
  });

  it('clears the reason field with the rest of the direct form', () => {
    assert.match(clearDirect, /getElementById\('direct-reason'\)/);
  });

  it('does not feed the custom reason into Log to Sheet', () => {
    assert.doesNotMatch(logDirectToSheet, /direct-reason/);
    assert.doesNotMatch(logDirectToSheet, /resolveDirectUnsuspendReason/);
  });

  it('still requires a JIRA link to log to the sheet', () => {
    assert.match(logDirectToSheet, /if \(!jiraLink\) \{/);
    assert.match(logDirectToSheet, /Log to Sheet needs a JIRA link/);
  });
});
