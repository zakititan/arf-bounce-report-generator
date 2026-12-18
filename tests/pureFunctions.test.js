import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  parseCsvRow,
  sanitiseDomainInput,
  sanitiseAccountInput,
  completeUnsuspendResults,
  selectRecheckAccounts,
  shouldShowRecheckButton,
  matchesUnsuspendRequest,
  shouldFinishUnsuspendTracking,
  createUnsuspendRequestId,
  consumePendingRequest,
  registerPendingRequest,
  PENDING_REQUEST_TTL_MS,
  screenshotAcceptCount,
  isAcceptableScreenshotSize,
  MAX_SCREENSHOT_BYTES,
  createRequestContextKey,
  svgMarkup,
  validateAccountIdentifier,
  parseAccountList,
  resolveDirectUnsuspendReason,
  classifyPasswordCheckPill,
  classifyTwoFactorPill,
  validateExtensionResult,
} from '../scripts/pure.js';
import { describeReason, getCached, setCache } from '../scripts/api.js';
import { parseAgeToDays } from '../scripts/ui.js';
import {
  buildUnsuspendAccounts,
  buildPasswordCheckAccounts,
  parseJiraSummaryAccounts,
  cleanSheetReason,
  getSheetReportType,
  getDirectSheetReportType,
  truncateSheetText,
} from '../scripts/report-actions.js';

// ── escapeHtml ────────────────────────────────────────────────────────
describe('escapeHtml', () => {
  it('escapes ampersands', () => {
    assert.equal(escapeHtml('a & b'), 'a &amp; b');
  });

  it('escapes angle brackets', () => {
    assert.equal(escapeHtml('<div>'), '&lt;div&gt;');
  });

  it('converts newlines to <br>', () => {
    assert.equal(escapeHtml('line1\nline2'), 'line1<br>line2');
  });

  it('handles string with no special characters', () => {
    assert.equal(escapeHtml('hello world'), 'hello world');
  });

  it('handles empty string', () => {
    assert.equal(escapeHtml(''), '');
  });

  it('escapes multiple special characters in sequence', () => {
    assert.equal(escapeHtml('<&>'), '&lt;&amp;&gt;');
  });
});

// ── parseCsvRow ───────────────────────────────────────────────────────
describe('parseCsvRow', () => {
  it('parses simple comma-separated values', () => {
    assert.deepEqual(parseCsvRow('a,b,c'), ['a', 'b', 'c']);
  });

  it('handles quoted fields containing commas', () => {
    assert.deepEqual(parseCsvRow('"hello, world",b,c'), ['hello, world', 'b', 'c']);
  });

  it('handles escaped quotes inside quoted fields', () => {
    assert.deepEqual(parseCsvRow('"say ""hello""",b'), ['say "hello"', 'b']);
  });

  it('handles empty fields', () => {
    assert.deepEqual(parseCsvRow('a,,c'), ['a', '', 'c']);
  });

  it('trims whitespace', () => {
    assert.deepEqual(parseCsvRow(' a , b , c '), ['a', 'b', 'c']);
  });

  it('handles single field (no commas)', () => {
    assert.deepEqual(parseCsvRow('hello'), ['hello']);
  });

  it('handles mixed quoted and unquoted fields', () => {
    assert.deepEqual(parseCsvRow('a,"b,c",d'), ['a', 'b,c', 'd']);
  });

  it('handles empty string', () => {
    assert.deepEqual(parseCsvRow(''), ['']);
  });
});

// ── sanitiseDomainInput ───────────────────────────────────────────────
describe('sanitiseDomainInput', () => {
  it('strips http:// protocol', () => {
    assert.equal(sanitiseDomainInput('http://example.com'), 'example.com');
  });

  it('strips https:// protocol', () => {
    assert.equal(sanitiseDomainInput('https://example.com'), 'example.com');
  });

  it('strips email user part', () => {
    assert.equal(sanitiseDomainInput('user@example.com'), 'example.com');
  });

  it('strips path', () => {
    assert.equal(sanitiseDomainInput('example.com/some/path'), 'example.com');
  });

  it('strips query string', () => {
    assert.equal(sanitiseDomainInput('example.com?foo=bar'), 'example.com');
  });

  it('strips hash', () => {
    assert.equal(sanitiseDomainInput('example.com#section'), 'example.com');
  });

  it('strips port', () => {
    assert.equal(sanitiseDomainInput('example.com:8080'), 'example.com');
  });

  it('lowercases result', () => {
    assert.equal(sanitiseDomainInput('EXAMPLE.COM'), 'example.com');
  });

  it('trims whitespace', () => {
    assert.equal(sanitiseDomainInput('  example.com  '), 'example.com');
  });

  it('strips email with https', () => {
    assert.equal(sanitiseDomainInput('https://user@example.com/path'), 'example.com');
  });
});

// ── describeReason ────────────────────────────────────────────────────
describe('describeReason', () => {
  it('returns correct message for timeout', () => {
    const result = describeReason('timeout', 'fallback');
    assert.equal(result, 'Lookup timed out — try again in a moment.');
  });

  it('returns correct message for auth', () => {
    const result = describeReason('auth', 'fallback');
    assert.equal(result, 'API key is invalid or misconfigured.');
  });

  it('returns correct message for misconfigured', () => {
    const result = describeReason('misconfigured', 'fallback');
    assert.equal(result, 'API key is not configured — contact the administrator.');
  });

  it('returns correct message for upstream_rate_limit', () => {
    const result = describeReason('upstream_rate_limit', 'fallback');
    assert.equal(result, 'Upstream rate limit reached — wait a moment and retry.');
  });

  it('returns correct message for upstream_error', () => {
    const result = describeReason('upstream_error', 'fallback');
    assert.equal(result, 'The lookup service is temporarily unavailable.');
  });

  it('returns correct message for network', () => {
    const result = describeReason('network', 'fallback');
    assert.equal(result, 'Could not reach the lookup service — check your connection.');
  });

  it('returns fallback for unknown reason', () => {
    const result = describeReason('unknown_reason', 'custom fallback');
    assert.equal(result, 'custom fallback');
  });
});

// ── parseAgeToDays ────────────────────────────────────────────────────
describe('parseAgeToDays', () => {
  it('parses "2 years 3 months"', () => {
    assert.equal(parseAgeToDays('2 years 3 months'), 2 * 365 + 3 * 30);
  });

  it('parses "1 year"', () => {
    assert.equal(parseAgeToDays('1 year'), 365);
  });

  it('parses "6 months"', () => {
    assert.equal(parseAgeToDays('6 months'), 180);
  });

  it('parses "15 days"', () => {
    assert.equal(parseAgeToDays('15 days'), 15);
  });

  it('parses "30 days"', () => {
    assert.equal(parseAgeToDays('30 days'), 30);
  });

  it('parses "1 year 0 months"', () => {
    assert.equal(parseAgeToDays('1 year 0 months'), 365);
  });

  it('parses plain number string', () => {
    assert.equal(parseAgeToDays('42'), 42);
  });

  it('returns null for unparseable string', () => {
    assert.equal(parseAgeToDays('no numbers here'), null);
  });

  it('returns null for empty string', () => {
    assert.equal(parseAgeToDays(''), null);
  });
});

// ── sanitiseAccountInput ──────────────────────────────────────────────
describe('sanitiseAccountInput', () => {
  it('trims whitespace', () => {
    assert.equal(sanitiseAccountInput('  user@example.com  '), 'user@example.com');
  });

  it('preserves email as-is', () => {
    assert.equal(sanitiseAccountInput('user@example.com'), 'user@example.com');
  });

  it('preserves email with plus addressing', () => {
    assert.equal(sanitiseAccountInput('user+tag@example.com'), 'user+tag@example.com');
  });

  it('preserves email with subdomain', () => {
    assert.equal(sanitiseAccountInput('user@mail.example.com'), 'user@mail.example.com');
  });

  it('strips HTML tags from domain', () => {
    assert.equal(sanitiseAccountInput('<b>example.com</b>'), 'example.com');
  });

  it('strips javascript: protocol from domain', () => {
    assert.equal(sanitiseAccountInput('javascript:alert(1)'), 'alert(1)');
  });

  it('strips control characters from domain', () => {
    assert.equal(sanitiseAccountInput('exam\x00ple.com'), 'example.com');
  });

  it('limits length to 254 characters', () => {
    const long = 'a'.repeat(300) + '.com';
    assert.equal(sanitiseAccountInput(long).length, 254);
  });

  it('returns empty string for empty input', () => {
    assert.equal(sanitiseAccountInput(''), '');
  });

  it('returns empty string for null input', () => {
    assert.equal(sanitiseAccountInput(null), '');
  });

  it('returns empty string for undefined input', () => {
    assert.equal(sanitiseAccountInput(undefined), '');
  });

  it('preserves domain with hyphens', () => {
    assert.equal(sanitiseAccountInput('my-domain.com'), 'my-domain.com');
  });

  it('strips http:// protocol from domain', () => {
    assert.equal(sanitiseAccountInput('http://titan.email/'), 'titan.email');
  });

  it('strips https:// protocol from domain', () => {
    assert.equal(sanitiseAccountInput('https://example.com'), 'example.com');
  });

  it('preserves email with http:// prefix', () => {
    assert.equal(sanitiseAccountInput('http://user@example.com'), 'http://user@example.com');
  });

  it('does not lowercase domain (unlike sanitiseDomainInput)', () => {
    assert.equal(sanitiseAccountInput('Example.COM'), 'Example.COM');
  });
});

describe('validateExtensionResult URL security', () => {
  it('rejects unsafe JIRA and Sheets URLs, including HTML payloads', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_RESULT', requestId: 'jira_1', success: true,
      issueKey: 'NEW-1', url: 'javascript:alert(1)',
    }), false);
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_LOG_SHEET_RESULT', requestId: 'sheet_1', success: true,
      cellUrl: 'data:text/html,<img src=x onerror=alert(1)>',
    }), false);
  });

  it('accepts expected HTTPS result URLs', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_RESULT', requestId: 'jira_1', success: true,
      issueKey: 'NEW-1', url: 'https://jira.directi.com/browse/NEW-1',
    }), true);
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_LOG_SHEET_RESULT', requestId: 'sheet_1', success: true,
      cellUrl: 'https://docs.google.com/spreadsheets/d/abc/edit#gid=1&range=A1',
    }), true);
  });
  it('accepts typed extension error replies with known codes', () => {
    for (const code of ['INVALID_MESSAGE', 'STORAGE_UNAVAILABLE', 'UNKNOWN_TYPE']) {
      assert.equal(validateExtensionResult({
        type: 'REPORT_GENERATOR_ERROR', requestId: 'jira_1', code,
      }), true);
    }
    assert.equal(validateExtensionResult({ type: 'REPORT_GENERATOR_ERROR', requestId: 'jira_1' }), false);
    assert.equal(validateExtensionResult({ type: 'REPORT_GENERATOR_ERROR', requestId: 'jira_1', code: 42 }), false);
  });
});

describe('svgMarkup', () => {
  it('builds an escaped attribute wrapper around trusted icon content', () => {
    assert.equal(
      svgMarkup('<path/>', { width: '16', 'aria-hidden': 'true' }),
      '<svg width="16" aria-hidden="true"><path/></svg>',
    );
  });

  it('omits attributes whose names are not allowed', () => {
    assert.equal(
      svgMarkup('<path/>', { width: '16', onload: 'alert(1)' }),
      '<svg width="16"><path/></svg>',
    );
  });
});

describe('account validation', () => {
  it('accepts email and domain account identifiers', () => {
    assert.equal(validateAccountIdentifier('user+tag@example.com'), true);
    assert.equal(validateAccountIdentifier('sub.example.co.uk'), true);
    assert.equal(validateAccountIdentifier('example.xn--p1ai'), true);
  });

  it('rejects malformed account identifiers', () => {
    assert.equal(validateAccountIdentifier('example.x'), false);
    assert.equal(validateAccountIdentifier('user@example.x'), false);
    assert.equal(validateAccountIdentifier('user@@example.com'), false);
    assert.equal(validateAccountIdentifier('bad domain.example'), false);
    assert.equal(validateAccountIdentifier('javascript:alert(1)'), false);
    assert.equal(validateAccountIdentifier('example.xn--'), false);
  });

  it('parses valid comma-separated account lists', () => {
    assert.deepEqual(
      parseAccountList('one@example.com, sub.example.com, two@example.com'),
      ['one@example.com', 'sub.example.com', 'two@example.com'],
    );
  });

  it('rejects malformed comma-separated account lists', () => {
    assert.equal(parseAccountList('one@example.com, not an account'), null);
    assert.equal(parseAccountList('one@example.com,,two@example.com'), null);
  });
});

describe('concurrent request state', () => {
  it('consumes only the matching request and ignores completed or unknown responses', () => {
    const pending = new Map([
      ['jira-one', { panel: 'arf' }],
      ['jira-two', { panel: 'bounce' }],
    ]);

    assert.deepEqual(consumePendingRequest(pending, 'jira-two'), { panel: 'bounce' });
    assert.deepEqual(consumePendingRequest(pending, 'jira-one'), { panel: 'arf' });
    assert.equal(consumePendingRequest(pending, 'jira-two'), null);
    assert.equal(consumePendingRequest(pending, 'unknown'), null);
    assert.equal(pending.size, 0);
  });

  it('evicts unanswered requests older than the TTL on register', () => {    const pending = new Map();
    registerPendingRequest(pending, 'jira-old', { panel: 'arf' }, 1_000);
    registerPendingRequest(pending, 'jira-new', { panel: 'bounce' }, 1_000 + PENDING_REQUEST_TTL_MS - 1);
    assert.equal(pending.size, 2);
    registerPendingRequest(pending, 'jira-now', { panel: 'arf' }, 1_000 + PENDING_REQUEST_TTL_MS + 1);
    assert.equal(pending.has('jira-old'), false);
    assert.equal(pending.has('jira-new'), true);
    assert.equal(pending.has('jira-now'), true);
  });

  it('counts in-flight reads so rapid pastes cannot bypass the cap', () => {
    assert.equal(screenshotAcceptCount(0, 0, 10, 10), 10);
    assert.equal(screenshotAcceptCount(0, 10, 10, 10), 0);
    assert.equal(screenshotAcceptCount(8, 0, 10, 10), 2);
    assert.equal(screenshotAcceptCount(8, 5, 10, 10), 0);
    assert.equal(screenshotAcceptCount(10, 0, 5, 10), 0);
  });

  it('rejects absurdly large single files', () => {
    assert.equal(isAcceptableScreenshotSize(1024, MAX_SCREENSHOT_BYTES), true);
    assert.equal(isAcceptableScreenshotSize(MAX_SCREENSHOT_BYTES, MAX_SCREENSHOT_BYTES), true);
    assert.equal(isAcceptableScreenshotSize(MAX_SCREENSHOT_BYTES + 1, MAX_SCREENSHOT_BYTES), false);
    assert.equal(isAcceptableScreenshotSize(-1, MAX_SCREENSHOT_BYTES), false);
  });

  it('creates distinct storage keys for each report and request context', () => {
    assert.notEqual(
      createRequestContextKey('report-1', 'arf', 'jira-one'),
      createRequestContextKey('report-1', 'arf', 'jira-two'),
    );
    assert.notEqual(
      createRequestContextKey('report-1', 'arf', 'jira-one'),
      createRequestContextKey('report-2', 'arf', 'jira-one'),
    );
  });
});

describe('shouldFinishUnsuspendTracking', () => {
  it('finishes as soon as every expected account reports', () => {
    assert.equal(shouldFinishUnsuspendTracking({ resultCount: 2, expected: 2, now: 10, deadline: 100 }), true);
  });

  it('does not finish incomplete tracking at the soft 45-second point', () => {
    assert.equal(shouldFinishUnsuspendTracking({ resultCount: 1, expected: 2, now: 45_000, deadline: 90_000 }), false);
  });

  it('finishes incomplete tracking at the hard deadline', () => {
    assert.equal(shouldFinishUnsuspendTracking({ resultCount: 1, expected: 2, now: 90_000, deadline: 90_000 }), true);
  });
});

describe('completeUnsuspendResults', () => {
  it('adds unverified results for accounts that did not report', () => {
    assert.deepEqual(
      completeUnsuspendResults(['one@example.com', 'two@example.com'], [
        { account: 'one@example.com', outcome: 'confirmed' },
      ]),
      [
        { account: 'one@example.com', outcome: 'confirmed' },
        { account: 'two@example.com', outcome: 'unverified' },
      ],
    );
  });
});

// ── selectRecheckAccounts ────────────────────────────────────────────
describe('selectRecheckAccounts', () => {
  it('selects nothing when every account is confirmed', () => {
    assert.deepEqual(
      selectRecheckAccounts(['one@example.com', 'two@example.com'], [
        { account: 'one@example.com', outcome: 'confirmed' },
        { account: 'two@example.com', outcome: 'confirmed' },
      ]),
      [],
    );
  });

  it('selects only the failed accounts from a mixed run', () => {
    assert.deepEqual(
      selectRecheckAccounts(['one@example.com', 'two@example.com', 'three@example.com'], [
        { account: 'one@example.com', outcome: 'confirmed' },
        { account: 'two@example.com', outcome: 'failed', cause: 'still suspended' },
        { account: 'three@example.com', outcome: 'confirmed' },
      ]),
      ['two@example.com'],
    );
  });

  it('treats every outcome other than confirmed as needing a recheck', () => {
    assert.deepEqual(
      selectRecheckAccounts(['one@example.com', 'two@example.com', 'three@example.com'], [
        { account: 'one@example.com', outcome: 'confirmed' },
        { account: 'two@example.com', outcome: 'failed' },
        { account: 'three@example.com', outcome: 'unknown' },
      ]),
      ['two@example.com', 'three@example.com'],
    );
  });

  it('selects an account that never reported and matches results on the trimmed string', () => {
    assert.deepEqual(
      selectRecheckAccounts(['one@example.com', 'two@example.com'], [
        { account: '  one@example.com  ', outcome: 'confirmed' },
        { account: 'two@example.com', outcome: 'Confirmed' },
      ]),
      ['two@example.com'],
    );
  });

  it('collapses duplicate accounts and keeps first-occurrence order', () => {
    assert.deepEqual(
      selectRecheckAccounts(
        ['two@example.com', 'one@example.com', 'two@example.com', 'three@example.com'],
        [
          { account: 'one@example.com', outcome: 'confirmed' },
          { account: 'three@example.com', outcome: 'failed' },
        ],
      ),
      ['two@example.com', 'three@example.com'],
    );
  });

  it('ignores results without an account instead of matching them to every account', () => {
    assert.deepEqual(
      selectRecheckAccounts(['one@example.com'], [
        null,
        { outcome: 'confirmed' },
        { account: '   ', outcome: 'confirmed' },
        { account: 'one@example.com', outcome: 'failed' },
      ]),
      ['one@example.com'],
    );
  });

  it('drops blank and whitespace-only accounts', () => {
    assert.deepEqual(
      selectRecheckAccounts(['', '   ', 'one@example.com'], []),
      ['one@example.com'],
    );
  });

  it('returns an empty list for missing or non-array input', () => {
    assert.deepEqual(selectRecheckAccounts(null, null), []);
    assert.deepEqual(selectRecheckAccounts(undefined, undefined), []);
    assert.deepEqual(selectRecheckAccounts('one@example.com', [{ account: 'one@example.com', outcome: 'failed' }]), []);
    assert.deepEqual(selectRecheckAccounts([{ account: 'one@example.com' }], []), []);
    assert.deepEqual(selectRecheckAccounts(['one@example.com'], 'failed'), []);
  });
});

// ── shouldShowRecheckButton ──────────────────────────────────────────
describe('shouldShowRecheckButton', () => {
  it('hides the button when every account is confirmed', () => {
    assert.equal(shouldShowRecheckButton([
      { account: 'one@example.com', outcome: 'confirmed' },
      { account: 'two@example.com', outcome: 'confirmed' },
    ]), false);
  });

  it('shows the button when an account failed', () => {
    assert.equal(shouldShowRecheckButton([
      { account: 'one@example.com', outcome: 'confirmed' },
      { account: 'two@example.com', outcome: 'failed' },
    ]), true);
  });

  it('shows the button for unverified or unknown outcomes', () => {
    assert.equal(shouldShowRecheckButton([
      { account: 'one@example.com', outcome: 'unverified' },
    ]), true);
    assert.equal(shouldShowRecheckButton([
      { account: 'one@example.com', outcome: 'confirmed' },
      { account: 'two@example.com', outcome: 'unknown' },
    ]), true);
  });

  it('hides the button when there are no results to recheck', () => {
    assert.equal(shouldShowRecheckButton([]), false);
    assert.equal(shouldShowRecheckButton(null), false);
    assert.equal(shouldShowRecheckButton(undefined), false);
    assert.equal(shouldShowRecheckButton('confirmed'), false);
  });

  it('shows the button when a result entry is missing', () => {
    assert.equal(shouldShowRecheckButton([null]), true);
    assert.equal(shouldShowRecheckButton([
      { account: 'one@example.com', outcome: 'confirmed' },
      undefined,
    ]), true);
  });
});

describe('matchesUnsuspendRequest', () => {
  it('requires a request ID when an active request has one', () => {
    assert.equal(matchesUnsuspendRequest('current', undefined), false);
    assert.equal(matchesUnsuspendRequest('current', 'old'), false);
    assert.equal(matchesUnsuspendRequest('current', 'current'), true);
  });

  it('accepts legacy responses when no correlated request is active', () => {
    assert.equal(matchesUnsuspendRequest(null, undefined), true);
    assert.equal(matchesUnsuspendRequest(null, 'legacy-compatible'), true);
  });
});

describe('matchesRequest', () => {
  it('uses legacy compatibility only when no request is active', async () => {
    const { matchesRequest } = await import('../scripts/pure.js');
    assert.equal(matchesRequest(null, undefined), true);
    assert.equal(matchesRequest('current', undefined), false);
    assert.equal(matchesRequest('current', 'old'), false);
    assert.equal(matchesRequest('current', 'current'), true);
  });
});

describe('createUnsuspendRequestId', () => {
  it('creates a stable, traceable ID from supplied time and entropy', () => {
    assert.equal(createUnsuspendRequestId(1234, 0.5), 'unsuspend-ya-89oqgw');
  });
});

describe('buildUnsuspendAccounts', () => {
  it('includes blocked accounts while filtering the main account', () => {
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'bounce', 'Yes', 'other@example.com, main@example.com, third@example.com'),
      ['main@example.com', 'other@example.com', 'third@example.com'],
    );
  });

  it('includes blocked accounts for the abusesuspend panel', () => {
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'abusesuspend', 'Yes', 'other@example.com, main@example.com, third@example.com'),
      ['main@example.com', 'other@example.com', 'third@example.com'],
    );
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'abusesuspend', 'No', 'other@example.com'),
      ['main@example.com'],
    );
    assert.equal(buildUnsuspendAccounts('main@example.com', 'abusesuspend', 'Yes', 'bad account'), null);
  });

  it('includes blocked accounts for the ipspike panel', () => {
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'ipspike', 'Yes', 'other@example.com, main@example.com, third@example.com'),
      ['main@example.com', 'other@example.com', 'third@example.com'],
    );
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'ipspike', 'No', 'other@example.com'),
      ['main@example.com'],
    );
    assert.equal(buildUnsuspendAccounts('main@example.com', 'ipspike', 'Yes', 'bad account'), null);
  });

  it('does not add blocked accounts for non-bounce panels', () => {
    assert.deepEqual(
      buildUnsuspendAccounts('main@example.com', 'arf', 'Yes', 'other@example.com'),
      ['main@example.com'],
    );
  });

  it('rejects malformed main or comma-separated accounts', () => {
    assert.equal(buildUnsuspendAccounts('not an account', 'bounce', 'No', ''), null);
    assert.equal(buildUnsuspendAccounts('main@example.com', 'bounce', 'Yes', 'bad account'), null);
  });
});

describe('buildPasswordCheckAccounts', () => {
  it('includes the main mailbox and additional blocked mailboxes, deduped', () => {
    assert.deepEqual(
      buildPasswordCheckAccounts('main@example.com', 'Yes', 'other@example.com, main@example.com, other@example.com, third@example.com'),
      ['main@example.com', 'other@example.com', 'third@example.com'],
    );
  });

  it('checks only the main mailbox when no other blocked email is flagged', () => {
    assert.deepEqual(buildPasswordCheckAccounts('main@example.com', 'No', 'other@example.com'), ['main@example.com']);
    assert.deepEqual(buildPasswordCheckAccounts('main@example.com', '', ''), ['main@example.com']);
  });

  it('skips bare domains — the Partner Panel check needs a mailbox', () => {
    assert.deepEqual(buildPasswordCheckAccounts('example.com', 'No', ''), []);
    assert.deepEqual(
      buildPasswordCheckAccounts('main@example.com', 'Yes', 'other.example.org, other@example.com'),
      ['main@example.com', 'other@example.com'],
    );
  });

  it('degrades to the main mailbox when the blocked detail is malformed', () => {
    assert.deepEqual(buildPasswordCheckAccounts('main@example.com', 'Yes', 'bad account'), ['main@example.com']);
  });

  it('builds the IP Spike mailbox set when given the ipspike prefix', () => {
    assert.deepEqual(
      buildPasswordCheckAccounts('main@example.com', 'Yes', 'other@example.com, main@example.com', 'ipspike'),
      ['main@example.com', 'other@example.com'],
    );
    assert.deepEqual(buildPasswordCheckAccounts('main@example.com', 'No', '', 'ipspike'), ['main@example.com']);
    assert.deepEqual(buildPasswordCheckAccounts('example.com', 'Yes', 'other@example.com', 'ipspike'), ['other@example.com']);
  });
});

describe('getSheetReportType', () => {
  it('maps panel prefixes to sheet report types', () => {
    assert.equal(getSheetReportType('arf'), 'ARF');
    assert.equal(getSheetReportType('abusesuspend'), 'ABUSE');
    assert.equal(getSheetReportType('bounce'), 'BOUNCE');
    assert.equal(getSheetReportType('direct'), 'DIRECT');
  });
});

describe('getDirectSheetReportType', () => {
  it('maps the suspension-type dropdown to the Unsuspension Type column value', () => {
    assert.equal(getDirectSheetReportType('Bounce'), 'BOUNCE');
    assert.equal(getDirectSheetReportType('ARF'), 'ARF');
  });

  it('returns null for empty or unknown selections', () => {
    assert.equal(getDirectSheetReportType(''), null);
    assert.equal(getDirectSheetReportType(null), null);
    assert.equal(getDirectSheetReportType('SMTP'), null);
  });
});

describe('resolveDirectUnsuspendReason', () => {
  const jiraLink = 'https://jira.directi.com/browse/TAE-12345';

  it('uses the trimmed custom reason when one is provided', () => {
    assert.equal(resolveDirectUnsuspendReason('  Password already changed  ', jiraLink), 'Password already changed');
    assert.equal(resolveDirectUnsuspendReason('Customer confirmed cleanup', jiraLink), 'Customer confirmed cleanup');
  });

  it('falls back to the JIRA link when the custom reason is blank', () => {
    assert.equal(resolveDirectUnsuspendReason('', jiraLink), jiraLink);
    assert.equal(resolveDirectUnsuspendReason('   ', jiraLink), jiraLink);
  });

  it('falls back to the JIRA link for nullish custom reasons', () => {
    assert.equal(resolveDirectUnsuspendReason(null, jiraLink), jiraLink);
    assert.equal(resolveDirectUnsuspendReason(undefined, jiraLink), jiraLink);
  });

  it('uses the custom reason when there is no JIRA link', () => {
    assert.equal(resolveDirectUnsuspendReason('Customer confirmed cleanup', ''), 'Customer confirmed cleanup');
    assert.equal(resolveDirectUnsuspendReason('  Customer confirmed  ', ''), 'Customer confirmed');
  });

  it('returns empty when both the custom reason and the JIRA link are blank', () => {
    assert.equal(resolveDirectUnsuspendReason('', ''), '');
    assert.equal(resolveDirectUnsuspendReason('   ', ''), '');
    assert.equal(resolveDirectUnsuspendReason(null, ''), '');
  });
});

describe('classifyPasswordCheckPill', () => {
  it('maps successful results to changed / not-changed', () => {
    assert.equal(classifyPasswordCheckPill({ success: true, passwordChanged: true }), 'changed');
    assert.equal(classifyPasswordCheckPill({ success: true, passwordChanged: false }), 'not-changed');
  });

  it('maps failures and missing results to failed', () => {
    assert.equal(classifyPasswordCheckPill({ success: false, error: 'boom' }), 'failed');
    assert.equal(classifyPasswordCheckPill(null), 'failed');
    assert.equal(classifyPasswordCheckPill(undefined), 'failed');
    assert.equal(classifyPasswordCheckPill({}), 'failed');
  });
});

describe('classifyTwoFactorPill', () => {
  it('maps the flag to enabled / disabled', () => {
    assert.equal(classifyTwoFactorPill({ success: true, twoFactorEnabled: true }), 'enabled');
    assert.equal(classifyTwoFactorPill({ success: true, twoFactorEnabled: false }), 'disabled');
  });

  it('honours a flag carried on a failed password-history result', () => {
    assert.equal(classifyTwoFactorPill({ success: false, error: 'boom', twoFactorEnabled: true }), 'enabled');
    assert.equal(classifyTwoFactorPill({ success: false, error: 'boom', twoFactorEnabled: false }), 'disabled');
  });

  it('falls back to unknown when the flag is absent or malformed', () => {
    assert.equal(classifyTwoFactorPill({ success: true }), 'unknown');
    assert.equal(classifyTwoFactorPill({ success: true, twoFactorEnabled: null }), 'unknown');
    assert.equal(classifyTwoFactorPill({ success: true, twoFactorEnabled: 'yes' }), 'unknown');
    assert.equal(classifyTwoFactorPill(null), 'unknown');
    assert.equal(classifyTwoFactorPill(undefined), 'unknown');
  });
});

describe('cleanSheetReason', () => {
  it('removes report markers and screenshot labels while preserving report content', () => {
    assert.equal(
      cleanSheetReason('#ARF\nReason line\n── Screenshots ──\n1. proof.PNG\n#Bounce'),
      'Reason line',
    );
  });

  it('removes Abuse Suspension headers, including legacy SMTP Suspension ones', () => {
    assert.equal(cleanSheetReason('#Abuse Suspension\nReason line'), 'Reason line');
    assert.equal(cleanSheetReason('#SMTP Suspension\nReason line'), 'Reason line');
  });
});

describe('truncateSheetText', () => {
  it('returns short text unchanged', () => {
    assert.equal(truncateSheetText('hello'), 'hello');
    assert.equal(truncateSheetText(''), '');
  });

  it('truncates over-long JIRA descriptions with an ellipsis marker', () => {
    const long = 'x'.repeat(50000);
    const out = truncateSheetText(long);
    assert.ok(out.length < long.length);
    assert.equal(out, 'x'.repeat(45000) + '…[truncated]');
  });

  it('tolerates non-string input', () => {
    assert.equal(truncateSheetText(null), '');
    assert.equal(truncateSheetText(undefined), '');
  });
});

describe('parseJiraSummaryAccounts', () => {
  it('extracts type and accounts from tool-written summaries', () => {
    assert.deepEqual(
      parseJiraSummaryAccounts('ARF unsuspension request: user@example.com'),
      { type: 'ARF', accounts: ['user@example.com'] }
    );
    assert.deepEqual(
      parseJiraSummaryAccounts('Bounce unsuspension request: a@x.com, b@x.com'),
      { type: 'Bounce', accounts: ['a@x.com', 'b@x.com'] }
    );
    assert.deepEqual(
      parseJiraSummaryAccounts('Abuse unsuspension request: example.com'),
      { type: 'Abuse', accounts: ['example.com'] }
    );
    // Legacy summaries written before the Abuse Suspension rename still sniff.
    assert.deepEqual(
      parseJiraSummaryAccounts('SMTP Compromised unsuspension request: example.com'),
      { type: 'Abuse', accounts: ['example.com'] }
    );
  });

  it('finds accounts anywhere in free-form summaries', () => {
    assert.deepEqual(
      parseJiraSummaryAccounts('Suspension request- credeerp@cleanhandsaudit.com'),
      { type: null, accounts: ['credeerp@cleanhandsaudit.com'] }
    );
    assert.deepEqual(
      parseJiraSummaryAccounts('Please unsuspend user@example.com urgently (ARF)'),
      { type: 'ARF', accounts: ['user@example.com'] }
    );
    assert.deepEqual(
      parseJiraSummaryAccounts('Investigate example.com abuse'),
      { type: null, accounts: ['example.com'] }
    );
  });

  it('dedupes, strips trailing punctuation and drops invalid tokens', () => {
    assert.deepEqual(
      parseJiraSummaryAccounts('Unsuspend a@x.com. Also a@x.com, and b@x.com!'),
      { type: null, accounts: ['a@x.com', 'b@x.com'] }
    );
  });

  it('does not sniff types from inside account names', () => {
    assert.deepEqual(
      parseJiraSummaryAccounts('Suspension request- darf@example.com'),
      { type: null, accounts: ['darf@example.com'] }
    );
  });

  it('returns null when no valid account is present', () => {
    assert.equal(parseJiraSummaryAccounts('Some manual ticket title'), null);
    assert.equal(parseJiraSummaryAccounts('Need help with suspension please'), null);
    assert.equal(parseJiraSummaryAccounts(''), null);
    assert.equal(parseJiraSummaryAccounts(null), null);
    assert.equal(parseJiraSummaryAccounts(undefined), null);
  });
});

describe('validateExtensionResult JIRA done', () => {
  it('accepts done results with done/commented flags', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DONE_RESULT',
      requestId: 'done-1',
      success: true,
      issueKey: 'TAE-123',
      done: true,
      commented: true,
    }), true);
  });

  it('accepts a failed done result with an error string', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DONE_RESULT',
      requestId: 'done-1',
      success: false,
      error: 'Transition failed (400)',
    }), true);
  });

  it('rejects malformed done results', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DONE_RESULT',
      requestId: 'done-1',
      success: true,
      done: 'yes',
    }), false);
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DONE_RESULT',
      requestId: 'done-1',
    }), false);
  });
});

describe('validateExtensionResult JIRA description', () => {
  it('accepts a successful description result with issue key and text', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DESCRIPTION_RESULT',
      requestId: 'desc-1',
      success: true,
      issueKey: 'TAE-123',
      description: 'Some description',
      summary: 'ARF unsuspension request: user@example.com',
    }), true);
  });

  it('accepts a failed description result with an error string', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DESCRIPTION_RESULT',
      requestId: 'desc-1',
      success: false,
      error: 'Issue not found',
    }), true);
  });

  it('rejects malformed description results', () => {
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DESCRIPTION_RESULT',
      requestId: 'desc-1',
      success: true,
      issueKey: 42,
    }), false);
    assert.equal(validateExtensionResult({
      type: 'REPORT_GENERATOR_JIRA_DESCRIPTION_RESULT',
      requestId: 'desc-1',
    }), false);
  });
});
