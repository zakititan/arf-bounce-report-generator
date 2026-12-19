/**
 * app.js — Core application logic.
 * Imports API helpers from api.js and UI helpers from ui.js.
 *
 * Improvements applied:
 *  UX:      Auto-trigger lookup from CSV, Ctrl/Cmd+Enter
 *           shortcut, "Copied ✓" button feedback, email→domain sanitisation,
 *           inline screenshots in ARF output, full-text copy (incl. screenshot labels).
 *  Quality: Unified `state` object, whoisCache invalidated on domain input change,
 *           try/catch on generate, addEventListener replacing window.* inline handlers
 *           where feasible, debounced Lookup button, per-panel generate-button gating,
 *           lastActivePanel for keyboard shortcut, confirm before clear.
 *  Perf:    10-screenshot cap with warning toast.
 */

import { fetchWhois, fetchWebsiteCheck, fetchDkimCheck, lookupMx,
         fetchLaravelCheck, fetchXmlrpcCheck, fetchWordPressCheck, fetchMailRecords } from './api.js';
import { escapeHtml as _escapeHtml, sanitiseDomainInput as _sanitiseDomainInput, sanitiseAccountInput as _sanitiseAccountInput, parseCsvRow as _parseCsvRow, shouldFinishUnsuspendTracking, completeUnsuspendResults, matchesUnsuspendRequest, matchesRequest,   consumePendingRequest, registerPendingRequest, screenshotAcceptCount, isAcceptableScreenshotSize, MAX_SCREENSHOT_BYTES, createUnsuspendRequestId, createRequestId, createRequestContextKey, isAllowedWebAppOrigin, validateExtensionResult, validateUnsuspendOutcome, validateAccountIdentifier, parseAccountList, resolveDirectUnsuspendReason, classifyPasswordCheckPill, classifyTwoFactorPill, isSafeJiraUrl, selectRecheckAccounts, shouldShowRecheckButton, classifyDomainCheck, summariseDomainChecks, adRegionParam } from './pure.js';
import { buildUnsuspendAccounts, buildPasswordCheckAccounts, cleanSheetReason, getSheetReportType, getDirectSheetReportType, parseJiraSummaryAccounts, truncateSheetText } from './report-actions.js';
import {
  showToast, showToastLink,
  clearFieldErrors, showValidationErrors,
  handleDragOver, handleDragLeave,
  handleCsvDragOver, handleCsvDragLeave,
  updateStepper,
  applyDomainAgeColor, toggleResultCard,
  renderScreenshotEmptyState, getOutputTimestamp
} from './ui.js';

// ── Re-export pure functions for backward compatibility ──────────────
export const escapeHtml = _escapeHtml;
export const sanitiseDomainInput = _sanitiseDomainInput;
export const sanitiseAccountInput = _sanitiseAccountInput;
export const parseCsvRow = _parseCsvRow;

// ── Constants ─────────────────────────────────────────────────────────
const MAX_SCREENSHOTS = 10;
const LOOKUP_DEBOUNCE_MS = 1000;
const DRAFT_DEBOUNCE_MS = 300;
const BTN_PENDING_TIMEOUT_MS = 90000;
const _lookupTimers = { arf: null, bounce: null };
const _draftTimers = {};
const _btnTimers = new WeakMap();
// FileReader pushes asynchronously: count in-flight reads per slot so rapid
// pastes can't all observe a stale length and blow past MAX_SCREENSHOTS.
const _screenshotInFlight = {};
// prefix (used in element ids/state) → tab data-tab / panel id suffix
const TAB_DATA_TAB = { arf: 'arf', bounce: 'bounce', ipspike: 'ip-spike', abusesuspend: 'abuse-suspension', direct: 'direct', domaincheck: 'domain-check' };
// Fields counted by updateReqCounter (required-field chips)
const REQ_SELECTOR = '[aria-required="true"]';

// ── State ─────────────────────────────────────────────────────────────
const state = {
  arf: {
    screenshots: [],
    assuranceScreenshots: [],
    whois: null,
    lookupInFlight: false,
    region: 'na',
  },
  bounce: {
    csvCount: null,
    csvFromDate: null,
    csvToDate: null,
    assuranceScreenshots: [],
    whois: null,
    lookupInFlight: false,
    region: 'na',
  },
  ipspike: {
    screenshots: [],
    assuranceScreenshots: [],
    whois: null,
    lookupInFlight: false,
    region: 'na',
  },
  abusesuspend: {
    whois: null,
    lookupInFlight: false,
    region: 'na',
    screenshots: [],
    assuranceScreenshots: [],
    laravelVulnerable: null,
    xmlrpcVulnerable: null,
    wordpressDetected: null,
  },
  direct: {
    region: 'na',
    whois: null,
    lookupInFlight: false,
  },
  domaincheck: {
    region: 'na',
    lookupInFlight: false,
  },
};
let lastActivePanel = null; // tracks which panel the user last interacted with (for Ctrl/Cmd+Enter)
let sheetConfig = { sheetId: '', appsScriptUrl: '' };

// ── Value crossfade ───────────────────────────────────────────────────
// Replays an element's stylesheet animation (valIn) on content updates by
// toggling inline animation off, forcing reflow, then clearing inline style.
function setValueFade(el) {
  if (!el) return;
  el.style.animation = 'none';
  void el.offsetHeight;
  el.style.animation = '';
}

// ── Tab Navigation ─────────────────────────────────────────
function initTabs() {
  const STORAGE_KEY = 'activeTab';
  const DEFAULT_TAB = 'arf';

  const tabBtns   = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  const tabOrder  = Array.from(tabBtns);

  function activateTab(targetTab) {
    tabBtns.forEach(btn => {
      const isActive = btn.dataset.tab === targetTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive);
      btn.setAttribute('tabindex', isActive ? '0' : '-1');
    });

    tabPanels.forEach(panel => {
      const isActive = panel.id === `panel-${targetTab}`;
      panel.classList.toggle('active', isActive);
    });

    try { localStorage.setItem(STORAGE_KEY, targetTab); } catch {}
  }

  // Roving focus: move focus + activate the tab at `index` (wraps around).
  function focusTab(index) {
    const btn = tabOrder[(index + tabOrder.length) % tabOrder.length];
    activateTab(btn.dataset.tab);
    btn.focus();
  }

  let savedTab = null;
  try { savedTab = localStorage.getItem(STORAGE_KEY); } catch {}
  activateTab(savedTab ?? DEFAULT_TAB);

  tabBtns.forEach((btn, index) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') focusTab(index + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') focusTab(index - 1);
      else if (e.key === 'Home') focusTab(0);
      else if (e.key === 'End') focusTab(tabOrder.length - 1);
      else return;
      e.preventDefault();
    });
  });
}

// ── Tab status dots ────────────────────────────────────────
function setTabGenerated(prefix, value) {
  const tabBtn = document.querySelector('.tab-btn[data-tab="' + TAB_DATA_TAB[prefix] + '"]');
  if (tabBtn) tabBtn.setAttribute('data-generated', value);
}

// ── Init ──────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // Dark-only console theme: no toggle to initialise.
  initTabs();
  initKeyboardShortcuts();
  initDomainInputs();
  initDomainCheckInput();
  initEventDelegation();
  initLiveErrorClear();
  initDragDrop();
  initPasteSupport();
  initDraftPersistence();
  initTextareaAutosize();
  ['arf', 'bounce', 'abusesuspend'].forEach(updateReqCounter);

  renderPreviews('arf', 'screenshots');
  renderPreviews('arf', 'assuranceScreenshots');
  renderPreviews('bounce', 'assuranceScreenshots');
  renderPreviews('abusesuspend', 'screenshots');
  fetch('/api/sheet-config').then(r => r.json()).then(d => {
    if (d.sheetId) sheetConfig.sheetId = d.sheetId;
    if (d.appsScriptUrl) sheetConfig.appsScriptUrl = d.appsScriptUrl;
  }).catch(() => {});

  window.addEventListener('message', (e) => {
    if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
        !validateExtensionResult(e.data) ||
        (e.data.type !== 'PARTNER_PANEL_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR')) return;
    // Results route by pending requestId; unknown/stale replies are ignored.
    const entry = consumePendingRequest(_pendingPartnerRequests, e.data.requestId);
    if (!entry) return;
    if (e.data && e.data.type === 'REPORT_GENERATOR_ERROR') {
      handlePartnerPanelResult(entry, { success: false, error: describeExtensionError(e.data.code) });
      return;
    }
    if (e.data && e.data.type === 'PARTNER_PANEL_RESULT') {
      handlePartnerPanelResult(entry, e.data.data);
    }
  });

});

// Each extension request owns its panel, report, and button state. Responses
// can therefore arrive in any order without stealing another request's UI.
const _pendingJiraRequests = new Map();
const _pendingPartnerRequests = new Map();
const _jiraRequestByReport = {};
const _reportContextIds = {};
let _lastUnsuspendPanel = null;
let _activeUnsuspendRequestId = null;
// Password checks run in parallel, one pending entry per mailbox;
// _pwdCheckKeys dedupes auto triggers per panel for an unchanged account set.
const _pwdCheckKeys = {};
const _pwdCheckPills = { abusesuspend: {}, ipspike: {} };
const _pwdCheckScheduleTimers = {};
const PWD_CHECK_TIMEOUT_MS = 65000;
// Assigned during init; lets top-level code (e.g. Clear) cancel an in-flight
// unsuspension tracking session for a panel.
let _cancelUnsuspendTracking = null;
// ── Extension result routing + unsuspension tracking (top level —
// unsuspendAccount/createTaeJira call these directly) ──
const PENDING_RESULT_ACTIONS = {
  REPORT_GENERATOR_JIRA_RESULT: 'create-jira',
  REPORT_GENERATOR_UNSUSPEND_RESULT: 'unsuspend',
};

function setPanelJiraLink(prefix, issueKey, url, extra) {
  const wrap = document.getElementById(prefix + '-action-results');
  const row = document.getElementById(prefix + '-jira-result');
  if (!wrap || !row) return;
  const link = document.getElementById(prefix + '-jira-link');
  const err = document.getElementById(prefix + '-jira-error');
  wrap.hidden = false;
  row.hidden = false;
  if (issueKey && isSafeJiraUrl(url)) {
    link.hidden = false;
    link.href = url;
    link.textContent = issueKey + (extra || '');
    link.title = url;
    err.hidden = true;
  } else {
    link.hidden = true;
    link.removeAttribute('href');
    err.hidden = false;
  }
}

function hideUnsuspendSection(prefix) {
  const row = document.getElementById(prefix + '-unsuspend-result');
  if (row) row.hidden = true;
}

function describeExtensionError(code) {
  if (code === 'STORAGE_UNAVAILABLE') return 'extension storage unavailable — is the extension installed and enabled?';
  if (code === 'INVALID_MESSAGE') return 'request rejected by the extension (invalid shape)';
  if (code === 'UNKNOWN_TYPE') return 'request type not supported by the installed extension — update the extension';
  return 'unknown extension error';
}

function handleExtensionError(d) {
  const detail = describeExtensionError(d.code);
  const jiraRequest = consumePendingRequest(_pendingJiraRequests, d.requestId);
  if (jiraRequest) {
    resetBtn(jiraRequest.button);
    if (jiraRequest.panel) setPanelJiraLink(jiraRequest.panel, null, null);
    showToast('Extension error: ' + detail, 'error', { durationMs: 6000 });
    return;
  }
  if (_activeUnsuspendRequestId != null && matchesUnsuspendRequest(_activeUnsuspendRequestId, d.requestId)) {
    document.querySelectorAll('[data-action="unsuspend"][data-original-html]').forEach(resetBtn);
    if (_lastUnsuspendPanel) _cancelUnsuspendTracking(_lastUnsuspendPanel);
    _activeUnsuspendRequestId = null;
    showToast('Extension error: ' + detail, 'error', { durationMs: 6000 });
  }
  // No matching pending action (stale or another tab's request) — ignore.
}

function renderUnsuspendVerdicts(prefix, accounts, results, final) {
  const wrap = document.getElementById(prefix + '-action-results');
  const row = document.getElementById(prefix + '-unsuspend-result');
  const list = document.getElementById(prefix + '-unsuspend-verdicts');
  if (!wrap || !row || !list) return;
  wrap.hidden = false;
  row.hidden = false;
  list.innerHTML = '';
  (accounts || []).forEach(account => {
    const hit = results.find(x => (x.account || '') === account);
    const chip = document.createElement('span');
    chip.className = 'verdict ' + (hit ? hit.outcome : 'pending');
    chip.textContent = hit
      ? (hit.outcome === 'confirmed' ? '\u2713 ' : hit.outcome === 'failed' ? '\u2717 ' : '? ') + account
      : '\u2026 ' + account;
    chip.title = hit ? (hit.outcome + (hit.cause ? ' — ' + hit.cause : '')) : 'waiting for Abuse Desk';
    list.appendChild(chip);
  });
  void final;
}

window.addEventListener('message', (e) => {
  if (e.source !== window || !isAllowedWebAppOrigin(e.origin) || !validateExtensionResult(e.data)) return;
  const d = e.data || {};
  // Typed extension errors (invalid payload, missing storage, unknown type)
  // resolve the matching pending action instead of hanging until timeout.
  if (d.type === 'REPORT_GENERATOR_ERROR') {
    handleExtensionError(d);
    return;
  }
  const action = PENDING_RESULT_ACTIONS[d.type];
  if (!action) return;

  if (d.type === 'REPORT_GENERATOR_JIRA_RESULT') {
    const request = consumePendingRequest(_pendingJiraRequests, d.requestId);
    if (!request) return;
    resetBtn(request.button);
    const prefix = request.panel;
    if (d.success && d.issueKey && d.url) {
      _jiraRequestByReport[createRequestContextKey(request.reportId, prefix, '')] = d.requestId;
      // One entry per generated report; cap so long sessions can't grow it forever.
      const reportKeys = Object.keys(_jiraRequestByReport);
      for (let i = 0; i < reportKeys.length - 50; i++) delete _jiraRequestByReport[reportKeys[i]];
      const imgExtra = d.imagesTotal > 0 && d.imagesUploaded < d.imagesTotal
        ? ' (' + d.imagesUploaded + '/' + d.imagesTotal + ' img)' : '';
      const dropExtra = d.imagesDropped > 0 ? ' (' + d.imagesDropped + ' img over size cap)' : '';
      if (prefix) setPanelJiraLink(prefix, d.issueKey, d.url, imgExtra + dropExtra);
      showToast('JIRA ' + d.issueKey + ' created \u2713', 'success');
    } else {
      if (prefix) setPanelJiraLink(prefix, null, null);
      showToast('JIRA creation failed', 'error', { durationMs: 5000 });
    }
    return;
  }

  // REPORT_GENERATOR_UNSUSPEND_RESULT
  if (!matchesUnsuspendRequest(_activeUnsuspendRequestId, d.requestId)) return;
  document.querySelectorAll('[data-action="' + action + '"][data-original-html]').forEach(resetBtn);
  console.log('[Report→Unsuspend][' + (d.requestId || 'legacy') + '] JIRA result received');
  const prefix = _lastUnsuspendPanel;
  const status = d.unsuspendStatus;
  if (status && status.done === false) {
    showToast('JIRA created but could not be marked Done: ' + (status.error || 'unknown error'), 'warning', { durationMs: 6000 });
  } else if (status && status.done && status.commented === false) {
    showToast('JIRA marked Done, but the "Unsuspended" comment failed: ' + (status.error || 'unknown error'), 'warning', { durationMs: 6000 });
  }
  if (d.success === false) {
    showToast('Unsuspension could not start: ' + (d.error || 'unknown error'), 'error', { durationMs: 6000 });
    if (prefix) _cancelUnsuspendTracking(prefix);
  } else if (prefix && d.issueKey && d.url) {
    setPanelJiraLink(prefix, d.issueKey, d.url);
  }
});

// ── Unsuspension confirmation (verdicts relayed from Abuse Desk tabs) ──
let _unsuspendConfirm = null;
const UNSUSPEND_HARD_TIMEOUT_MS = 90_000;
// Per-panel snapshot of the last run's accounts + verdicts, so Recheck can
// re-query whatever did not confirm.
const _lastRunVerdicts = {};

function setRecheckButtonState(prefix, results, disabled) {
  const btn = document.getElementById(prefix + '-recheck-status');
  if (!btn) return;
  if (disabled) {
    btn.disabled = true;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = 'Checking…';
    return;
  }
  btn.disabled = false;
  if (btn.dataset.label) {
    btn.textContent = btn.dataset.label;
    delete btn.dataset.label;
  }
  btn.hidden = !shouldShowRecheckButton(results);
}

function finishUnsuspendTracking() {
  const session = _unsuspendConfirm;
  _unsuspendConfirm = null;
  _activeUnsuspendRequestId = null;
  if (!session) return;
  clearTimeout(session.timer);
  // Direct panel: mark the JIRA Done + comment "Unsuspended <accounts>" once
  // the run completes — verdicts ignored by design, failures only warn.
  if (session.panel === 'direct') markDirectJiraDone(session.accounts);
  const r = completeUnsuspendResults(session.accounts, session.results);
  // Recheck is a POST-RUN action, so its snapshot can only be taken here, once
  // the run's final verdicts — including accounts that never answered — are
  // known. This has to happen before every early return below.
  //
  // When this was missing, _lastRunVerdicts stayed undefined forever:
  // recheckStatus() bails on `if (!snapshot) return`, so its own write-back was
  // unreachable dead code, and the Recheck button could never appear for anyone
  // — on any panel, for any failed run.
  _lastRunVerdicts[session.panel] = { accounts: session.accounts, results: r };
  setRecheckButtonState(session.panel, r, false);
  // Legacy extensions never send verdicts; current runs mark those accounts
  // unverified so they remain visible and retryable.
  if (r.length === 0) {
    hideUnsuspendSection(session.panel);
    return;
  }
  renderUnsuspendVerdicts(session.panel, session.accounts, r, true);
  const ok  = r.filter(x => x.outcome === 'confirmed');
  const bad = r.filter(x => x.outcome === 'failed');
  const unk = r.filter(x => x.outcome !== 'confirmed' && x.outcome !== 'failed');
  const total = session.expected;
  if (bad.length === 0 && unk.length === 0 && ok.length > 0) {
    showToast('Unsuspension verified in Abuse Desk \u2713 (' + ok.length + '/' + total + ')', 'success', { durationMs: 7000 });
    return;
  }
  const parts = [];
  if (ok.length)  parts.push(ok.length + ' verified');
  if (bad.length) parts.push(bad.length + ' failed: ' + bad.map(x => x.account || '?').join(', '));
  if (unk.length) parts.push(unk.length + ' unverified — check AD manually');
  showToast('Unsuspend result: ' + parts.join(' \u00B7 ') + ' (' + r.length + '/' + total + ' reported)',
    bad.length ? 'error' : 'warning', { durationMs: 9000 });
}

function beginUnsuspendTracking(expected, panel, accounts, requestId) {
  clearTimeout(_unsuspendConfirm && _unsuspendConfirm.timer);
  requestId = requestId || createUnsuspendRequestId();
  const deadline = Date.now() + UNSUSPEND_HARD_TIMEOUT_MS;
  _activeUnsuspendRequestId = requestId;
  _unsuspendConfirm = { expected, panel, accounts, requestId, deadline, results: [], timer: setTimeout(finishUnsuspendTracking, UNSUSPEND_HARD_TIMEOUT_MS) };
  console.log('[Report→Unsuspend][' + requestId + '] tracking ' + expected + ' account(s)');
  setRecheckButtonState(panel, [], false);
  renderUnsuspendVerdicts(panel, accounts, [], false);
}

_cancelUnsuspendTracking = function (prefix) {
  if (_unsuspendConfirm && _unsuspendConfirm.panel === prefix) {
    clearTimeout(_unsuspendConfirm.timer);
    _activeUnsuspendRequestId = null;
    _unsuspendConfirm = null;
    // An abandoned run has nothing to recheck. Leaving the previous run's
    // snapshot behind would strand it: beginUnsuspendTracking already hid the
    // button, so the stale targets could never be refreshed or cleared from the
    // UI.
    delete _lastRunVerdicts[prefix];
    setRecheckButtonState(prefix, [], false);
    hideUnsuspendSection(prefix);
  }
};

window.addEventListener('message', (e) => {
  if (e.source !== window || !isAllowedWebAppOrigin(e.origin)) return;
  const outcome = e.data && e.data.type === 'REPORT_GENERATOR_UNSUSPEND_OUTCOME' ? e.data.outcome : null;
  if (!validateUnsuspendOutcome(outcome)) return;
  if (!outcome || !_unsuspendConfirm) return;
  if (!matchesUnsuspendRequest(_unsuspendConfirm.requestId, outcome.requestId)) return;
  if (_unsuspendConfirm.results.some(x => x.account && x.account === outcome.account)) return; // dedupe
  _unsuspendConfirm.results.push(outcome);
  console.log('[Report→Unsuspend][' + _unsuspendConfirm.requestId + '] outcome for ' + (outcome.account || 'unknown') + ': ' + outcome.outcome);
  renderUnsuspendVerdicts(_unsuspendConfirm.panel, _unsuspendConfirm.accounts, _unsuspendConfirm.results, false);
  if (shouldFinishUnsuspendTracking({ resultCount: _unsuspendConfirm.results.length, expected: _unsuspendConfirm.expected, now: Date.now(), deadline: _unsuspendConfirm.deadline })) finishUnsuspendTracking();
});

// ── Delegated click handler for Recheck buttons ──
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.recheck-status-btn');
  if (!btn || btn.hidden || btn.disabled) return;
  recheckStatus(btn.id.replace('-recheck-status', ''));
});

// Asks the extension for one account's current state. Resolves to the
// outcome string, or '' when the extension could not answer.
function requestRecheck(account, region) {
  return new Promise((resolve) => {
    const requestId = createRequestId('recheck');
    const listener = (e) => {
      if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
          !validateExtensionResult(e.data) ||
          (e.data.type !== 'REPORT_GENERATOR_RECHECK_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR') ||
          !matchesRequest(requestId, e.data.requestId)) return;
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      if (e.data.type === 'REPORT_GENERATOR_ERROR') {
        resolve({ outcome: '', error: describeExtensionError(e.data.code) });
        return;
      }
      resolve({ outcome: e.data.outcome || '', error: e.data.error || '' });
    };
    window.addEventListener('message', listener);
    const timeout = setTimeout(() => {
      window.removeEventListener('message', listener);
      resolve({ outcome: '', error: 'Extension timed out — is it installed?' });
    }, 15000);
    window.postMessage({ type: 'REPORT_GENERATOR_RECHECK', panel: '', account, region, requestId }, '*');
  });
}

// Re-queries only the accounts the last run could not confirm. Never
// re-performs the unsuspension, so no JIRA comment or Abuse Desk automation
// is repeated — this only refreshes what the status APIs say now.
async function recheckStatus(prefix) {
  const snapshot = _lastRunVerdicts[prefix];
  if (!snapshot) return;
  const targets = selectRecheckAccounts(snapshot.accounts, snapshot.results);
  if (targets.length === 0) {
    setRecheckButtonState(prefix, snapshot.results, false);
    return;
  }
  setRecheckButtonState(prefix, snapshot.results, true);

  const region = (state[prefix] || state.arf).region === 'eu' ? 'eu-central-1' : 'us-east-1';
  const byAccount = new Map(snapshot.results.map(r => [String(r.account || '').trim(), r]));
  const refreshed = snapshot.results.slice();
  let verified = 0;
  let stillOpen = 0;

  for (const account of targets) {
    const res = await requestRecheck(account, region);
    const outcome = res.outcome || 'unknown';
    const existing = byAccount.get(account);
    const next = { ...(existing || {}), account, outcome };
    const idx = refreshed.findIndex(r => String(r.account || '').trim() === account);
    if (idx === -1) refreshed.push(next); else refreshed[idx] = next;
    if (outcome === 'confirmed') verified++; else stillOpen++;
  }

  _lastRunVerdicts[prefix] = { accounts: snapshot.accounts, results: refreshed };
  renderUnsuspendVerdicts(prefix, snapshot.accounts, refreshed, true);
  setRecheckButtonState(prefix, refreshed, false);

  if (stillOpen === 0) {
    showToast('Recheck complete ✓ — all accounts now verified', 'success', { durationMs: 6000 });
  } else if (verified > 0) {
    showToast('Recheck: ' + verified + ' now verified, ' + stillOpen + ' still not verified', 'warning', { durationMs: 7000 });
  } else {
    showToast('Recheck: still not verified — check Abuse Desk manually', 'warning', { durationMs: 7000 });
  }
}

// ── Clear all panels at once (single confirm, reuses each panel's clear path)
function clearAllPanels() {
  if (!confirm('Clear ALL panels (ARF, Bounce, IP Spike, Abuse Suspension, Direct Unsuspend, Domain Check)? All form data, screenshots, reports, and results will be erased. This cannot be undone.')) return;
  const skip = { skipConfirm: true };
  clearARF(skip);
  clearBounce(skip);
  clearIPspike(skip);
  clearAbuseSuspend(skip);
  clearDirect(skip);
  clearDomainCheck(skip);
  showToast('All panels cleared.', 'info');
}

// ── Keyboard shortcuts (Ctrl/Cmd + Enter) ─────────────────────────────
// Uses lastActivePanel (set on field focus) instead of a fragile DOM heuristic.
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
    if (!lastActivePanel) return; // no panel active yet
    if (lastActivePanel === 'arf') generateARF();
    else if (lastActivePanel === 'bounce') generateBounce();
    else if (lastActivePanel === 'abusesuspend') generateAbuseSuspend();
  });
}

// ── Domain input: sanitise email → domain + invalidate cache ──────────
// sanitiseDomainInput is imported from pure.js and re-exported above

function resetWhoisState(prefix) {
  state[prefix].whois = null;
  document.getElementById(prefix + '-domain-result')?.classList.remove('visible', 'error', 'open');
}

function setRegionChip(prefix) {
  const chip = document.getElementById(prefix + '-region-chip');
  if (!chip) return;
  chip.textContent = state[prefix].region === 'eu' ? 'EU' : 'NA';
  chip.hidden = false;
}

async function detectRegion(prefix, domain) {
  try {
    const result = await lookupMx(domain);
    state[prefix].region = result.region;
    setRegionChip(prefix);
  } catch {
    state[prefix].region = 'na';
    setRegionChip(prefix);
  }
  const accountInput = document.getElementById(prefix + '-account');
  if (accountInput) accountInput.dispatchEvent(new Event('regionchange'));
}

function initDomainInputs() {
  ['arf', 'bounce', 'ipspike', 'abusesuspend', 'direct'].forEach(prefix => {
    const input = document.getElementById(prefix + '-domain-input');
    if (!input) return;
    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = (e.clipboardData || window.clipboardData).getData('text');
      const sanitised = sanitiseDomainInput(pasted);
      input.value = sanitised;
      if (sanitised !== pasted.trim()) showToast('Email stripped → ' + sanitised);
      resetWhoisState(prefix);
      lookupDomain(prefix);
    });
    input.addEventListener('blur', () => {
      const original = input.value;
      const sanitised = sanitiseDomainInput(original);
      if (sanitised !== original.trim()) {
        input.value = sanitised;
        showToast('Email stripped → ' + sanitised);
        resetWhoisState(prefix);
      }
    });
    input.addEventListener('input', () => {
      if (state[prefix].whois) {
        resetWhoisState(prefix);
      }
    });
  });
}

// Account field → auto-fill domain input + trigger lookup
['arf', 'bounce', 'ipspike', 'abusesuspend'].forEach(prefix => {
  const accountInput = document.getElementById(prefix + '-account');
  if (!accountInput) return;

  // On paste: sanitise account value, push sanitised domain to Domain input
  accountInput.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    const sanitised = sanitiseAccountInput(pasted);
    accountInput.value = sanitised;
    const domainInput = document.getElementById(prefix + '-domain-input');
    if (domainInput) domainInput.value = sanitiseDomainInput(pasted);
    resetWhoisState(prefix);
    lookupDomain(prefix);
  });

  // On input: sanitise account value, sync sanitised domain and trigger lookup
  accountInput.addEventListener('input', () => {
    const raw = accountInput.value;
    const sanitised = sanitiseAccountInput(raw);
    if (sanitised !== raw) {
      const pos = accountInput.selectionStart ?? raw.length;
      const diff = raw.length - sanitised.length;
      accountInput.value = sanitised;
      const newPos = Math.max(0, Math.min(pos - diff, sanitised.length));
      try { accountInput.setSelectionRange(newPos, newPos); } catch {}
    }
    const sanitisedDomain = sanitiseDomainInput(accountInput.value);
    const domainInput = document.getElementById(prefix + '-domain-input');
    if (domainInput) domainInput.value = sanitisedDomain;
    resetWhoisState(prefix);
    lookupDomain(prefix);
  });
});

// Direct panel account field → sanitise + region chip (no domain lookup here)
(function initDirectAccountInput() {
  const accountInput = document.getElementById('direct-account');
  if (!accountInput) return;
  const sanitise = () => {
    const raw = accountInput.value;
    // Allow commas for multi-account; sanitise each segment.
    const sanitised = raw.split(',').map(part => sanitiseAccountInput(part)).join(', ');
    if (sanitised !== raw) accountInput.value = sanitised;
  };
  accountInput.addEventListener('paste', (e) => {
    e.preventDefault();
    accountInput.value = (e.clipboardData || window.clipboardData).getData('text');
    sanitise();
    accountInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  accountInput.addEventListener('input', () => {
    sanitise();
    // Same as Bounce: first account's domain auto-fills the lookup input.
    const first = (accountInput.value.split(',')[0] || '').trim();
    const domainInput = document.getElementById('direct-domain-input');
    if (domainInput) {
      const syncDomain = sanitiseDomainInput(first);
      if (syncDomain && domainInput.value !== syncDomain) {
        domainInput.value = syncDomain;
        resetWhoisState('direct');
      }
    }
    lookupDomain('direct');
  });
  accountInput.addEventListener('blur', () => {
    const first = (accountInput.value.split(',')[0] || '').trim();
    const domain = sanitiseDomainInput(first);
    if (domain) detectRegion('direct', domain);
  });
})();

// Direct panel JIRA link → auto-fill account (always overwrites) from the
// issue summary, debounced so mid-typing doesn't fire fetches.
(function initDirectJiraAutofill() {
  const jiraInput = document.getElementById('direct-jira-link');
  if (!jiraInput) return;
  let timer = null;
  let lastFetched = '';
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const jiraUrl = jiraInput.value.trim();
      if (!jiraUrl || jiraUrl === lastFetched || !isSafeJiraUrl(jiraUrl)) return;
      lastFetched = jiraUrl;
      const fetched = await fetchJiraDescription(jiraUrl);
      if (!fetched.ok) {
        showToast('JIRA fetch failed — ' + fetched.error, 'warning', { durationMs: 5000 });
        return;
      }
      const parsed = parseJiraSummaryAccounts(fetched.summary || '');
      if (!parsed) {
        showToast("Couldn't find an account in the JIRA summary — enter it manually.", 'warning');
        return;
      }
      const accountInput = document.getElementById('direct-account');
      if (accountInput) {
        accountInput.value = parsed.accounts.join(', ');
        accountInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (parsed.type === 'ARF' || parsed.type === 'Bounce') {
        const typeEl = document.getElementById('direct-susp-type');
        if (typeEl) typeEl.value = parsed.type;
      }
      const domain = sanitiseDomainInput(parsed.accounts[0] || '');
      if (domain) detectRegion('direct', domain);
      showToast('Account filled from JIRA ✓ (' + fetched.issueKey + ')', 'success');
    }, 600);
  };
  jiraInput.addEventListener('paste', () => setTimeout(schedule, 0));
  jiraInput.addEventListener('input', schedule);
})();

// ── Mailboards link href updater ─────────────────────────────────────
['arf', 'bounce'].forEach(prefix => {
  const accountInput = document.getElementById(prefix + '-account');
  const mailboardsLink = document.querySelector('#panel-' + prefix + ' .btn-mailboards');
  if (!accountInput || !mailboardsLink) return;

  function updateMailboardsHref() {
    const account = accountInput.value.trim();
    const env = state[prefix].region === 'eu' ? 'euprod' : 'prod';
    if (account) {
      const param = account.includes('@') ? 'email' : 'domain';
      mailboardsLink.href = 'https://mailboards.ops.titan.email/home?' + param + '=' + encodeURIComponent(account) + '&env=' + env;
    } else {
      mailboardsLink.href = 'https://mailboards.ops.titan.email/home?env=' + env;
    }
  }

  accountInput.addEventListener('input', updateMailboardsHref);
  accountInput.addEventListener('paste', () => setTimeout(updateMailboardsHref, 0));
  accountInput.addEventListener('regionchange', updateMailboardsHref);
  updateMailboardsHref();
});

// ── Check ARF count link updater ───────────────────────────────────
const arfAccountInput = document.getElementById('arf-account');
const arfCountLink = document.querySelector('#panel-arf .btn-abusedesk');
if (arfAccountInput && arfCountLink) {
  function updateArfCountHref() {
    const account = arfAccountInput.value.trim();
    const region = state.arf.region === 'eu' ? 'eu-central-1' : 'us-east-1';
    arfCountLink.href = account
      ? 'https://abusedesk.ops.titan.email/history.html?entity=' + encodeURIComponent(account) + '&region=' + region
      : 'https://abusedesk.ops.titan.email/history.html?entity=&region=' + region;
  }

  arfAccountInput.addEventListener('input', updateArfCountHref);
  arfAccountInput.addEventListener('paste', () => setTimeout(updateArfCountHref, 0));
  arfAccountInput.addEventListener('regionchange', updateArfCountHref);
  updateArfCountHref();
}

// ── Check User Agent link updater ─────────────────────────────────
function updateUserAgentHref() {
  const accountInput = document.getElementById('bounce-account');
  const userAgentLink = document.querySelector('#panel-bounce .btn-user-agent');
  if (!accountInput || !userAgentLink) return;
  const account = accountInput.value.trim();
  const fromDate = state.bounce.csvFromDate || '';
  const toDate = state.bounce.csvToDate || '';
  const env = state.bounce.region === 'eu' ? 'euprod' : 'prod';
  userAgentLink.href = 'https://mailboards.ops.titan.email/mail_analytics?env=' + env + '&mail_type=outgoing&mail_status=&sender=' +
    encodeURIComponent(account) + '&recipient=&from_date=' + encodeURIComponent(fromDate) + '&to_date=' + encodeURIComponent(toDate);
}
{
  const uaAccountInput = document.getElementById('bounce-account');
  const userAgentLink = document.querySelector('#panel-bounce .btn-user-agent');
  if (uaAccountInput && userAgentLink) {
    uaAccountInput.addEventListener('input', updateUserAgentHref);
    uaAccountInput.addEventListener('paste', () => setTimeout(updateUserAgentHref, 0));
    uaAccountInput.addEventListener('regionchange', updateUserAgentHref);
    updateUserAgentHref();
  }
}

// ── Copy with visual button feedback ──────────────────────────────────
function copyOutputWithFeedback(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const outputArea = el.closest('.output-area');
  const text = (outputArea && outputArea.dataset.copyText) || el.textContent;
  if (!text.trim()) return;
  if (!navigator.clipboard) { showToast('Copy not supported in this browser context.', 'warning'); return; }

  const doCopy = (writePromise) => {
    writePromise.then(() => {
      showToast('Copied to clipboard!');
      const btn = outputArea?.querySelector('.copy-btn-wrap button');
      if (btn) {
        const originalHtml = btn.innerHTML;
        btn.innerHTML = '<span aria-hidden="true">✓</span> Copied';
        btn.style.color = 'var(--color-success)';
        setTimeout(() => { btn.innerHTML = originalHtml; btn.style.color = ''; }, 2000);
      }
    }).catch(() => showToast('Copy failed — please copy manually.'));
  };

  // Build rich clipboard with embedded screenshots
  const grids = outputArea?.querySelectorAll('.output-screenshots-inline');
  if (grids && grids.length > 0 && typeof ClipboardItem !== 'undefined') {
    // Strip screenshot filename lists from HTML text (images with labels below replace them)
    const textForHtml = text.split('\n── ')[0];
    let html = '<div style="font-family:DM Mono,Courier New,monospace;font-size:12px;line-height:1.9;">';
    html += escapeHtml(textForHtml);
    html += '</div>';
    let imgCount = 0;
    grids.forEach(grid => {
      const divider = grid.previousElementSibling;
      if (divider && divider.classList.contains('output-inline-divider')) {
        html += '<div style="font-family:DM Mono,Courier New,monospace;font-size:11px;color:#7a7974;margin-top:12px;letter-spacing:0.05em;">';
        html += escapeHtml(divider.textContent);
        html += '</div>';
      }
      html += '<div style="margin-top:8px">';
      grid.querySelectorAll('img').forEach(img => {
        imgCount++;
        html += '<div style="margin-bottom:12px">';
        html += '<img src="' + img.src + '" alt="' + img.alt.replace(/"/g, '&quot;') + '" style="max-width:400px;height:auto;border-radius:6px;border:1px solid #d4d1ca;display:block;margin-bottom:4px">';
        html += '<span style="font-family:DM Mono,Courier New,monospace;font-size:11px;color:#7a7974">' + imgCount + '. ' + img.alt.replace(/"/g, '&quot;') + '</span>';
        html += '</div>';
      });
      html += '</div>';
    });
    const item = new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    });
    doCopy(navigator.clipboard.write([item]));
  } else {
    const html = '<div style="font-family:DM Mono,Courier New,monospace;font-size:12px;line-height:1.9;">' +
      escapeHtml(text) +
      '</div>';
    if (typeof ClipboardItem !== 'undefined') {
      const item = new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      });
      doCopy(navigator.clipboard.write([item]));
    } else {
      doCopy(navigator.clipboard.writeText(text));
    }
  }
}

// ── Event delegation (replaces inline onclick/onchange handlers) ──────
function initEventDelegation() {
  // Track which panel user last interacted with (for Ctrl/Cmd+Enter shortcut).
  // Runs on every focusin that bubbles from an input or select inside a .panel.
  const shell = document.querySelector('.app-shell');
  shell.addEventListener('focusin', (e) => {
    const panel = e.target.closest('[id^="panel-"]');
    if (!panel) return;
    if (panel.id === 'panel-arf') lastActivePanel = 'arf';
    else if (panel.id === 'panel-bounce') lastActivePanel = 'bounce';
    else if (panel.id === 'panel-ip-spike') lastActivePanel = 'ipspike';
    else if (panel.id === 'panel-abuse-suspension') lastActivePanel = 'abusesuspend';
    else if (panel.id === 'panel-direct') lastActivePanel = 'direct';
  });

  shell.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    const panel = target.getAttribute('data-panel');

    switch (action) {
      case 'generate':
        if (panel === 'arf') generateARF();
        else if (panel === 'bounce') generateBounce();
        else if (panel === 'abusesuspend') generateAbuseSuspend();
        break;
      case 'clear':
        if (panel === 'arf') clearARF();
        else if (panel === 'bounce') clearBounce();
        else if (panel === 'ipspike') clearIPspike();
        else if (panel === 'abusesuspend') clearAbuseSuspend();
        else if (panel === 'direct') clearDirect();
        else if (panel === 'domain-check') clearDomainCheck();
        break;
      case 'domain-check':
        runDomainCheck(target);
        break;
      case 'lookup':
        if (panel) lookupDomainImmediate(panel);
        break;
      case 'create-jira':
        createTaeJira(panel, target);
        break;
      case 'unsuspend':
        if (panel === 'direct') unsuspendDirect(target);
        else unsuspendAccount(panel, target);
        break;
      case 'log-sheet':
        if (panel === 'direct') logDirectToSheet(target);
        else if (panel) logToSheet(panel);
        break;
      case 'copy': {
        const copyTarget = target.getAttribute('data-target');
        if (copyTarget) copyOutputWithFeedback(copyTarget);
        break;
      }
      case 'clear-csv':
        clearCsv();
        break;
      case 'clear-all':
        clearAllPanels();
        break;
      case 'toggle-assurance':
        if (panel) toggleAssurance(target, panel);
        break;
      case 'toggle-contact-form':
        toggleContactFormAssurance(target);
        break;
      case 'toggle-suboption':
        toggleContactFormSuboption(target);
        break;
      case 'toggle-result-card':
        toggleResultCard(target.closest('.result-card').id.replace('-domain-result', ''));
        break;
      case 'check-password':
        (panel === 'abusesuspend' || panel === 'ipspike') ? queuePasswordChecks(panel, true) : checkPasswordChange(panel);
        break;
      case 'remove-screenshot': {
        const idx = parseInt(target.getAttribute('data-index'), 10);
        if (!isNaN(idx)) removeScreenshot(idx, target.getAttribute('data-panel'), target.getAttribute('data-key'));
        break;
      }
    }
  });

  shell.addEventListener('change', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'toggle-other-blocked') {
      toggleOtherBlockedField(target.value, target.getAttribute('data-panel') || 'bounce');
    }
  });

  // File inputs need special handling (change events on file inputs)
  document.getElementById('arf-screenshot-input')?.addEventListener('change', (e) => handleFileSelect(e, 'arf', 'screenshots'));
  document.getElementById('arf-assurance-screenshot-input')?.addEventListener('change', (e) => handleFileSelect(e, 'arf', 'assuranceScreenshots'));
  document.getElementById('bounce-assurance-screenshot-input')?.addEventListener('change', (e) => handleFileSelect(e, 'bounce', 'assuranceScreenshots'));
  document.getElementById('bounce-csv-input')?.addEventListener('change', (e) => handleCsvSelect(e));
}

// ── Live validation-error clearing ────────────────────────────────────
function initLiveErrorClear() {
  ['arf', 'bounce', 'ipspike', 'abusesuspend', 'direct'].forEach(prefix => {
    const panel = document.getElementById('panel-' + TAB_DATA_TAB[prefix]);
    if (!panel) return;
    ['input', 'change'].forEach(evt => panel.addEventListener(evt, (e) => {
      const el = e.target.closest('input, select, textarea');
      if (!el || !el.classList.contains('field-error')) return;
      el.classList.remove('field-error');
      const list = document.getElementById(prefix + '-validation-list');
      if (!list) return;
      list.querySelectorAll('li[data-target-id="' + el.id + '"]').forEach(li => li.remove());
      if (list.children.length === 0) {
        document.getElementById(prefix + '-validation-banner')?.classList.remove('visible');
      }
    }));
  });
}

// ── Drag-and-drop init ───────────────────────────────────────────────
function initDragDrop() {
  const emailZone = document.getElementById('arf-upload-zone');
  if (emailZone) {
    emailZone.addEventListener('dragover', (e) => handleDragOver(e, 'arf-upload-zone'));
    emailZone.addEventListener('dragleave', (e) => handleDragLeave(e, 'arf-upload-zone'));
    emailZone.addEventListener('drop', (e) => handleDrop(e, 'arf', 'screenshots'));
  }
  const arfAssuranceZone = document.getElementById('arf-assurance-upload-zone');
  if (arfAssuranceZone) {
    arfAssuranceZone.addEventListener('dragover', (e) => handleDragOver(e, 'arf-assurance-upload-zone'));
    arfAssuranceZone.addEventListener('dragleave', (e) => handleDragLeave(e, 'arf-assurance-upload-zone'));
    arfAssuranceZone.addEventListener('drop', (e) => handleDrop(e, 'arf', 'assuranceScreenshots'));
  }
  const bounceAssuranceZone = document.getElementById('bounce-assurance-upload-zone');
  if (bounceAssuranceZone) {
    bounceAssuranceZone.addEventListener('dragover', (e) => handleDragOver(e, 'bounce-assurance-upload-zone'));
    bounceAssuranceZone.addEventListener('dragleave', (e) => handleDragLeave(e, 'bounce-assurance-upload-zone'));
    bounceAssuranceZone.addEventListener('drop', (e) => handleDrop(e, 'bounce', 'assuranceScreenshots'));
  }
  const smtpZone = document.getElementById('abusesuspend-upload-zone');
  if (smtpZone) {
    smtpZone.addEventListener('dragover', (e) => handleDragOver(e, 'abusesuspend-upload-zone'));
    smtpZone.addEventListener('dragleave', (e) => handleDragLeave(e, 'abusesuspend-upload-zone'));
    smtpZone.addEventListener('drop', (e) => handleDrop(e, 'abusesuspend', 'screenshots'));
  }
  const csvZone = document.getElementById('bounce-csv-zone');
  if (csvZone) {
    csvZone.addEventListener('dragover', handleCsvDragOver);
    csvZone.addEventListener('dragleave', handleCsvDragLeave);
    csvZone.addEventListener('drop', handleCsvDrop);
  }
}

// ── Paste images from clipboard ───────────────────────────────────────
let _pasteZone = null; // { prefix, key } of zone under mouse

function initPasteSupport() {
  const zones = [
    { id: 'arf-upload-zone',            prefix: 'arf',   key: 'screenshots' },
    { id: 'arf-assurance-upload-zone',  prefix: 'arf',   key: 'assuranceScreenshots' },
    { id: 'bounce-assurance-upload-zone', prefix: 'bounce', key: 'assuranceScreenshots' },
    { id: 'abusesuspend-upload-zone', prefix: 'abusesuspend', key: 'screenshots' },
  ];
  zones.forEach(({ id, prefix, key }) => {
    const zone = document.getElementById(id);
    if (!zone) return;
    zone.addEventListener('mouseenter', () => { _pasteZone = { prefix, key }; });
    zone.addEventListener('mouseleave', () => { if (_pasteZone?.prefix === prefix && _pasteZone?.key === key) _pasteZone = null; });
  });
  document.addEventListener('paste', (e) => {
    if (!_pasteZone) return;
    const images = Array.from(e.clipboardData.items)
      .filter(item => item.type.startsWith('image/'))
      .map(item => item.getAsFile())
      .filter(Boolean);
    if (images.length === 0) return;
    e.preventDefault();
    processFiles(images, _pasteZone.prefix, _pasteZone.key);
  });
}





// ── Generate-button state (per-panel only) ────────────────────────────
// Each panel's generate button is only gated by its own lookup being in
// flight. Previously both were gated by either panel's lookupInFlight,
// which unnecessarily blocked the other panel during an unrelated lookup.
function setGenerateBtnState(prefix) {
  const btn = document.getElementById(prefix + '-generate-btn');
  if (!btn) return;
  const isLocked = state[prefix].lookupInFlight;
  btn.disabled = isLocked;
  const label = isLocked ? 'Lookup in progress…' : (prefix === 'arf' ? 'Generate ARF Report' : prefix === 'abusesuspend' ? 'Generate Abuse Suspension Report' : 'Generate Bounce Report');
  if (isLocked) {
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin 0.8s linear infinite"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> ' + label;
  } else {
    const icon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
    btn.innerHTML = icon + ' ' + label;
  }
  btn.title = isLocked ? 'Domain lookup is still in progress — please wait' : '';
}

// ── CSV helpers ───────────────────────────────────────────────────────
// parseCsvRow is imported from pure.js and re-exported above

// ── CSV Bounce List ───────────────────────────────────────────────────
function handleCsvDrop(e) {
  e.preventDefault();
  document.getElementById('bounce-csv-zone').classList.remove('dragover');
  const file = Array.from(e.dataTransfer.files).find(f => f.name.endsWith('.csv') || f.type === 'text/csv');
  if (file) processCsv(file); else showToast('Please drop a .csv file');
}
function handleCsvSelect(e) { const file = e.target.files[0]; if (file) processCsv(file); e.target.value = ''; }
function processCsv(file) {
  const reader = new FileReader();
  reader.onload = function (e) {
    const lines = e.target.result.split(/\r?\n/).filter(l => l.trim() !== '');
    const dataRows = Math.max(0, lines.length - 1);
    const firstDataRow = lines.length >= 2 ? parseCsvRow(lines[1]) : null;
    state.bounce.csvCount = dataRows;
    document.getElementById('bounce-csv-count').textContent = dataRows + ' bounce' + (dataRows !== 1 ? 's' : '');
    document.getElementById('bounce-csv-name').textContent = file.name;
    const badge = document.getElementById('bounce-lt40-badge');
    if (dataRows < 40) { badge.textContent = '< 40 ✓'; badge.className = 'csv-lt40-badge ok'; }
    else { badge.textContent = '≥ 40 ⚠'; badge.className = 'csv-lt40-badge warn'; }
    document.getElementById('bounce-csv-result').classList.add('visible');
    // Extract date range from 1st column (index 0) of CSV
    if (lines.length >= 2) {
      const firstRow = firstDataRow;
      const lastRow = parseCsvRow(lines[lines.length - 1]);
      const rawFirst = (firstRow[0] || '').trim();
      const rawLast = (lastRow[0] || '').trim();
      state.bounce.csvToDate = rawFirst ? rawFirst.substring(0, 10) : null;
      state.bounce.csvFromDate = rawLast ? rawLast.substring(0, 10) : null;
      updateUserAgentHref();
    }
    const datesEl = document.getElementById('bounce-csv-dates');
    if (datesEl) datesEl.textContent = (state.bounce.csvFromDate && state.bounce.csvToDate) ? state.bounce.csvFromDate + ' → ' + state.bounce.csvToDate : '';
    if (lines.length >= 2) {
      // Domain is taken from the 2nd column (index 1) if it yields a valid
      // domain/email, otherwise falls back to the 3rd column (index 2).
      const cols = firstDataRow;
      const col2Value = cols[1] || '';
      const col3Value = cols[2] || '';
      const detectedDomain = sanitiseDomainInput(col2Value) || sanitiseDomainInput(col3Value);
      const domainInput = document.getElementById('bounce-domain-input');
      if (detectedDomain && domainInput) {
        domainInput.value = detectedDomain;
        const accountInput = document.getElementById('bounce-account');
        if (accountInput && !accountInput.value.trim()) {
          const col2Values = lines.slice(1).map(line => {
            const c = parseCsvRow(line);
            return (c[1] || '').trim();
          }).filter(v => v !== '');
          const allSame = col2Values.length > 0 && col2Values.every(v => v === col2Values[0]);
          accountInput.value = allSame ? col2Values[0] : detectedDomain;
          accountInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        showToast('Domain auto-detected: ' + detectedDomain + ' — running lookup…');
        lookupDomain('bounce');
      } else showToast(dataRows + ' bounce rows counted from ' + file.name);
    } else showToast(dataRows + ' bounce rows counted from ' + file.name);
  };
  reader.readAsText(file);
}
function clearCsv() {
  state.bounce.csvCount = null;
  state.bounce.csvFromDate = null;
  state.bounce.csvToDate = null;
  document.getElementById('bounce-csv-result').classList.remove('visible');
  document.getElementById('bounce-csv-count').textContent = '—';
  document.getElementById('bounce-csv-name').textContent = '';
  document.getElementById('bounce-lt40-badge').textContent = '';
  const datesEl = document.getElementById('bounce-csv-dates');
  if (datesEl) datesEl.textContent = '';
  document.getElementById('bounce-csv-input').value = '';
  updateUserAgentHref();
}

// ── Domain Lookup (debounced) ─────────────────────────────────────────
// Debounced — use for auto-triggers (paste, CSV detection)
function lookupDomain(prefix) {
  clearTimeout(_lookupTimers[prefix]);
  _lookupTimers[prefix] = setTimeout(() => _doLookup(prefix), LOOKUP_DEBOUNCE_MS);
}

// Immediate — use for explicit user button clicks
function lookupDomainImmediate(prefix) {
  clearTimeout(_lookupTimers[prefix]);
  _doLookup(prefix);
}

async function _doLookup(prefix) {
  const input = document.getElementById(prefix + '-domain-input');
  if (input) input.value = sanitiseDomainInput(input.value);
  const domain = input ? input.value.trim() : '';
  if (!domain) { showToast('Please enter a domain name.'); return; }

  const btn = document.getElementById(prefix + '-lookup-btn');
  const card = document.getElementById(prefix + '-domain-result');
  const createdEl = document.getElementById(prefix + '-result-created');
  const ageEl = document.getElementById(prefix + '-result-age');
  const websiteEl = document.getElementById(prefix + '-result-website');
  const dkimEl = document.getElementById(prefix + '-result-dkim');
  const sourceEl = document.getElementById(prefix + '-result-source');

  state[prefix].lookupInFlight = true;
  setGenerateBtnState(prefix);
  btn.disabled = true;
  btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin 0.8s linear infinite"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Looking up…';
  card.classList.remove('visible', 'error', 'open');
  if (websiteEl) websiteEl.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  if (dkimEl) dkimEl.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  if (sourceEl) sourceEl.textContent = '—';
  if (prefix === 'abusesuspend') {
    ['laravel', 'xmlrpc', 'wordpress'].forEach(name => {
      const el = document.getElementById(prefix + '-result-' + name);
      if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
    });
  }

  try {
    const data = await fetchWhois(domain);
    state[prefix].whois = { creation_date: data.creation_date, domain_age: data.domain_age, source: data.source };
    createdEl.textContent = data.creation_date;
    ageEl.textContent = data.domain_age || '—';
    setValueFade(createdEl);
    setValueFade(ageEl);
    if (sourceEl) sourceEl.textContent = data.source === 'rdap' ? 'RDAP' : 'WhoisJSON';
    card.classList.remove('error');
    card.classList.add('visible', 'open');
    const summaryEl = document.getElementById(prefix + '-result-summary');
    if (summaryEl) summaryEl.textContent = data.domain_age ? data.creation_date + ' — ' + data.domain_age : data.creation_date;
    setValueFade(summaryEl);
    updateStepper(prefix, '1');
    applyDomainAgeColor(prefix);
  } catch (err) {
    state[prefix].whois = null;
    createdEl.textContent = err.message || 'Lookup failed';
    ageEl.textContent = '—';
    setValueFade(createdEl);
    setValueFade(ageEl);
    if (sourceEl) sourceEl.textContent = '—';
    card.classList.add('visible', 'error', 'open');
    const summaryEl = document.getElementById(prefix + '-result-summary');
    if (summaryEl) summaryEl.textContent = err.message || 'Lookup failed';
    setValueFade(summaryEl);
    updateStepper(prefix, '1');
    showToast('WHOIS lookup failed — still checking website & DKIM…');
  } finally {
    await Promise.allSettled([
      checkWebsite(prefix, domain),
      checkDkim(prefix, domain),
      detectRegion(prefix, domain),
      ...(prefix === 'abusesuspend' ? [
        checkLaravelVuln(domain),
        checkXmlrpcVuln(domain),
        checkWordPressVuln(domain),
      ] : []),
    ]);
    if (prefix === 'abusesuspend' || prefix === 'ipspike') queuePasswordChecks(prefix);
    btn.disabled = false;
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Lookup';
    state[prefix].lookupInFlight = false;
    setGenerateBtnState(prefix);
  }
}

async function checkWebsite(prefix, domain) {
  const websiteEl = document.getElementById(prefix + '-result-website');
  const websiteSelect = document.getElementById(prefix + '-website');
  const hintEl = document.getElementById(prefix + '-website-hint');
  try {
    const data = await fetchWebsiteCheck(domain);
    const verdict = data.verdict || 'No website';
    const reason = data.reason || '';
    const bc = verdict === 'Valid Website' ? 'legit' : 'nosite';
    if (websiteEl) {
      websiteEl.innerHTML = '<span class="website-badge ' + bc + '"></span>';
      websiteEl.firstChild.textContent = verdict;
      setValueFade(websiteEl);
    }
    if (websiteSelect && websiteSelect.value === '') {
      const mapped = verdict === 'Valid Website' ? 'Valid Website' : 'No website';
      websiteSelect.value = mapped;
      if (hintEl) hintEl.textContent = 'Auto-detected: ' + reason;
    }
    updateStepper(prefix, '2');
    showToast('Website: ' + verdict);
  } catch {
    if (websiteEl) websiteEl.innerHTML = '<span class="website-badge nosite">Check failed</span>';
    setValueFade(websiteEl);
    updateStepper(prefix, '2');
  }
}

async function checkDkim(prefix, domain) {
  const dkimEl = document.getElementById(prefix + '-result-dkim');
  try {
    const data = await fetchDkimCheck(domain);
    const status = data.status || 'Not Set';
    const selectors = data.selectors_found || [];
    if (status === 'Set') {
      if (dkimEl) {
        dkimEl.innerHTML = '<span class="dkim-badge set"></span>';
        dkimEl.firstChild.textContent = 'Set — ' + selectors.join(', ');
        setValueFade(dkimEl);
      }
      showToast('DKIM: Set (' + selectors.join(', ') + ')');
    } else {
      if (dkimEl) dkimEl.innerHTML = '<span class="dkim-badge notset">Not Set</span>';
      setValueFade(dkimEl);
      showToast('DKIM: Not Set');
    }
    updateStepper(prefix, '3');
  } catch {
    if (dkimEl) dkimEl.innerHTML = '<span class="dkim-badge notset">Check failed</span>';
    setValueFade(dkimEl);
    updateStepper(prefix, '3');
  }
}

async function checkLaravelVuln(domain) {
  const el = document.getElementById('abusesuspend-result-laravel');
  if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  try {
    const data = await fetchLaravelCheck(domain);
    state.abusesuspend.laravelVulnerable = data.vulnerable;
    if (el) {
      const cls = data.vulnerable ? 'vuln-badge exposed' : 'vuln-badge safe';
      const label = data.vulnerable ? '⚠ Exposed' : '✓ Not Found';
      el.innerHTML = `<span class="${cls}" title="${escapeHtml(data.reason)}">${label}</span>`;
      setValueFade(el);
    }
    showToast('Laravel .env: ' + (data.vulnerable ? 'Exposed!' : 'Not found'));
  } catch {
    state.abusesuspend.laravelVulnerable = null;
    if (el) el.innerHTML = '<span class="vuln-badge unknown">Check failed</span>';
    setValueFade(el);
  }
}

async function checkXmlrpcVuln(domain) {
  const el = document.getElementById('abusesuspend-result-xmlrpc');
  if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  try {
    const data = await fetchXmlrpcCheck(domain);
    state.abusesuspend.xmlrpcVulnerable = data.vulnerable;
    if (el) {
      const cls = data.vulnerable ? 'vuln-badge exposed' : 'vuln-badge safe';
      const label = data.vulnerable ? '⚠ Accessible' : '✓ Not Found';
      el.innerHTML = `<span class="${cls}" title="${escapeHtml(data.reason)}">${label}</span>`;
      setValueFade(el);
    }
    showToast('XML-RPC: ' + (data.vulnerable ? 'Accessible!' : 'Not found'));
  } catch {
    state.abusesuspend.xmlrpcVulnerable = null;
    if (el) el.innerHTML = '<span class="vuln-badge unknown">Check failed</span>';
    setValueFade(el);
  }
}

async function checkWordPressVuln(domain) {
  const el = document.getElementById('abusesuspend-result-wordpress');
  if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  try {
    const data = await fetchWordPressCheck(domain);
    state.abusesuspend.wordpressDetected = data.detected;
    if (el) {
      const cls = data.detected ? 'vuln-badge exposed' : 'vuln-badge safe';
      const label = data.detected ? '⚠ Detected' : '✓ Not Found';
      el.innerHTML = `<span class="${cls}" title="${escapeHtml(data.reason)}">${label}</span>`;
      setValueFade(el);
    }
    showToast('WordPress: ' + (data.detected ? 'Detected!' : 'Not found'));
  } catch {
    state.abusesuspend.wordpressDetected = null;
    if (el) el.innerHTML = '<span class="vuln-badge unknown">Check failed</span>';
    setValueFade(el);
  }
}

// ── Domain Check panel (read-only diagnostics) ─────────────────────────
//
// One field in, one report out. Every check runs independently and renders
// its own row as soon as it resolves, so one slow or failing check never
// blocks the others.
//
// Abuse Desk is the ONLY authority on suspension (the user's decision). The
// other checks report their own findings and feed the issue count; they never
// flip the suspended verdict. See classifyDomainCheck / summariseDomainChecks
// in pure.js, which is where that rule is implemented and tested.
const DOMAINCHECK_ROWS = [
  { id: 'whois', label: 'WHOIS' },
  { id: 'website', label: 'Website' },
  { id: 'mx', label: 'MX Records' },
  { id: 'spf', label: 'SPF' },
  { id: 'dmarc', label: 'DMARC' },
  { id: 'dkim', label: 'DKIM' },
  { id: 'laravel', label: 'Laravel .env' },
  { id: 'xmlrpc', label: 'XML-RPC' },
  { id: 'wordpress', label: 'WordPress' },
];

// The Abuse Desk readings each get their own field rather than being folded
// into one combined line, so a suspended customer is visible on its own and
// not hidden behind a shared "Domain active · Customer active" string.
//
// The order puts what the user actually asked about first: an email's own
// mailbox status leads, a domain's own record leads otherwise.
function domainCheckAdRows(isEmail) {
  return isEmail
    ? [
        { id: 'ad-user', label: 'Email Status' },
        { id: 'ad-domain', label: 'Domain Status' },
        { id: 'ad-customer', label: 'Customer Status' },
      ]
    : [
        { id: 'ad-domain', label: 'Domain Status' },
        { id: 'ad-customer', label: 'Customer Status' },
      ];
}

const DOMAINCHECK_BADGE_TEXT = {
  suspended: 'Suspended', active: 'Active', issue: 'Issue', warn: 'Warning',
  info: 'Info', ok: 'OK', unknown: 'Unknown',
};

// Asks the extension for one account's Abuse Desk status. The status APIs are
// only reachable from the extension (host permission + session cookie), so
// this goes over the same bridge the unsuspension flow uses.
function requestDomainStatus(account, region) {
  return new Promise((resolve) => {
    const requestId = createRequestId('domainstatus');
    const listener = (e) => {
      if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
          !validateExtensionResult(e.data) ||
          e.data.type !== 'REPORT_GENERATOR_DOMAIN_STATUS_RESULT' ||
          !matchesRequest(requestId, e.data.requestId)) return;
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      resolve(e.data);
    };
    window.addEventListener('message', listener);
    const timeout = setTimeout(() => {
      window.removeEventListener('message', listener);
      resolve({ success: false, error: 'Extension did not respond — is it installed?' });
    }, 15000);
    window.postMessage({
      type: 'REPORT_GENERATOR_DOMAIN_STATUS',
      panel: 'domain-check',
      account, region, requestId,
    }, '*');
  });
}

// Renders one check row. Detail text is inserted as TEXT, never as HTML, so a
// hostile API string cannot inject markup into the report.
function renderDomainCheckRow(id, label, result) {
  const rows = document.getElementById('domaincheck-rows');
  if (!rows) return;
  let row = document.getElementById('domaincheck-row-' + id);
  if (!row) {
    row = document.createElement('div');
    row.className = 'domaincheck-row';
    row.id = 'domaincheck-row-' + id;
    const labelEl = document.createElement('span');
    labelEl.className = 'domaincheck-row-label';
    labelEl.textContent = label;
    const badgeEl = document.createElement('span');
    badgeEl.className = 'domaincheck-row-badge';
    const detailEl = document.createElement('span');
    detailEl.className = 'domaincheck-row-detail';
    row.append(labelEl, badgeEl, detailEl);
    rows.appendChild(row);
  }
  const badge = row.querySelector('.domaincheck-row-badge');
  const detail = row.querySelector('.domaincheck-row-detail');
  if (badge) {
    badge.className = 'domaincheck-row-badge ' + result.state;
    badge.textContent = DOMAINCHECK_BADGE_TEXT[result.state] || 'Unknown';
  }
  if (detail) detail.textContent = result.detail || '';
}

function setDomainCheckPending(id, label) {
  renderDomainCheckRow(id, label, { state: 'unknown', detail: 'Checking…' });
}

function updateDomainCheckSummary(results) {
  const summary = summariseDomainChecks(results);
  const headlineEl = document.getElementById('domaincheck-headline');
  if (headlineEl) {
    headlineEl.textContent = summary.headline;
    headlineEl.className = 'domaincheck-headline ' +
      (summary.suspended === true ? 'suspended' : summary.suspended === false ? 'active' : 'unknown');
  }
  return summary;
}

async function runDomainCheck(btn) {
  const input = document.getElementById('domaincheck-account');
  const raw = (input?.value || '').trim();
  if (!raw) {
    showToast('Please enter a domain or email address.', 'warning');
    return;
  }
  const account = sanitiseAccountInput(raw);
  if (!validateAccountIdentifier(account)) {
    showToast('Please enter a valid email address or domain.', 'warning');
    return;
  }

  // A domain check needs a domain; an email contributes its own domain part.
  const isEmail = account.indexOf('@') !== -1;
  const domain = isEmail ? account.slice(account.indexOf('@') + 1) : account;

  const report = document.getElementById('domaincheck-report');
  const rows = document.getElementById('domaincheck-rows');
  if (rows) rows.innerHTML = '';
  if (report) report.hidden = false;

  state.domaincheck.lookupInFlight = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin 0.8s linear infinite"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Checking…';
  }
  const adRows = domainCheckAdRows(isEmail);
  const visibleRows = adRows.concat(DOMAINCHECK_ROWS);
  visibleRows.forEach(row => setDomainCheckPending(row.id, row.label));

  const results = {};
  const settle = (id, payload, visible = true) => {
    const result = classifyDomainCheck(id, payload);
    results[id] = result;
    if (visible) {
      const row = visibleRows.find(r => r.id === id);
      renderDomainCheckRow(id, row ? row.label : id, result);
    }
    updateDomainCheckSummary(results);
  };

  // The region is required by the status APIs, so the Abuse Desk check waits
  // for it; every other check runs immediately.
  //
  // lookupMx returns the app's internal token ('na'/'eu'); the API needs the
  // real region name ('us-east-1'/'eu-central-1'). Passing the token through
  // makes the API answer with a valid but EMPTY body, which reads as a bare
  // "Unknown" — so the conversion is explicit here.
  const regionPromise = lookupMx(domain).then(r => {
    state.domaincheck.region = r.region;
    setRegionChip('domaincheck');
    return adRegionParam(r.region);
  }).catch(() => {
    state.domaincheck.region = 'na';
    setRegionChip('domaincheck');
    return adRegionParam('na');
  });

  try {
    await Promise.allSettled([
      // Abuse Desk — the authoritative suspension source. The overall verdict
      // is settled under 'ad' (not rendered as its own row: the headline
      // already states it), and each reading gets its own field.
      regionPromise.then(region => requestDomainStatus(account, region))
        .then(res => {
          const payload = res.success ? res : { error: res.error || 'Could not read Abuse Desk status' };
          settle('ad', payload, false);
          adRows.forEach(row => settle(row.id, payload, true));
        }),

      fetchWhois(domain).then(data => settle('whois', data))
        .catch(err => settle('whois', { error: err.message || 'WHOIS lookup failed' })),

      fetchWebsiteCheck(domain).then(data => settle('website', data))
        .catch(err => settle('website', { error: err.message || 'Website check failed' })),

      fetchMailRecords(domain).then(data => {
        settle('mx', data);
        settle('spf', data);
        settle('dmarc', data);
      }).catch(err => {
        const msg = { error: err.message || 'Mail records lookup failed' };
        settle('mx', msg);
        settle('spf', msg);
        settle('dmarc', msg);
      }),

      fetchDkimCheck(domain).then(data => settle('dkim', data))
        .catch(err => settle('dkim', { error: err.message || 'DKIM check failed' })),

      fetchLaravelCheck(domain).then(data => settle('laravel', data))
        .catch(err => settle('laravel', { error: err.message || 'Laravel check failed' })),

      fetchXmlrpcCheck(domain).then(data => settle('xmlrpc', data))
        .catch(err => settle('xmlrpc', { error: err.message || 'XML-RPC check failed' })),

      fetchWordPressCheck(domain).then(data => settle('wordpress', data))
        .catch(err => settle('wordpress', { error: err.message || 'WordPress check failed' })),
    ]);
  } finally {
    state.domaincheck.lookupInFlight = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Run checks';
    }
    updateDomainCheckSummary(results);
  }
}

function clearDomainCheck(opts) {
  if (!(opts && opts.skipConfirm) && !confirm('Clear Domain Check input and results? This cannot be undone.')) return;
  const input = document.getElementById('domaincheck-account');
  if (input) input.value = '';
  const report = document.getElementById('domaincheck-report');
  if (report) report.hidden = true;
  const rows = document.getElementById('domaincheck-rows');
  if (rows) rows.innerHTML = '';
  state.domaincheck.region = 'na';
  const chip = document.getElementById('domaincheck-region-chip');
  if (chip) chip.hidden = true;
  try { localStorage.removeItem(draftKey('domaincheck')); } catch {}
}

// Domain Check input: sanitise on paste and on input, matching the other
// panels' account fields. No lookup is triggered — the panel runs its checks
// only when the user presses "Run checks".
function initDomainCheckInput() {
  const input = document.getElementById('domaincheck-account');
  if (!input) return;
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    input.value = sanitiseAccountInput(pasted);
  });
  input.addEventListener('input', () => {
    const raw = input.value;
    const sanitised = sanitiseAccountInput(raw);
    if (sanitised === raw) return;
    const pos = input.selectionStart ?? raw.length;
    const diff = raw.length - sanitised.length;
    input.value = sanitised;
    const newPos = Math.max(0, Math.min(pos - diff, sanitised.length));
    try { input.setSelectionRange(newPos, newPos); } catch {}
  });
}

// ── Screenshots (capped at MAX_SCREENSHOTS) ───────────────────────────
function handleDrop(e, prefix, key) {
  e.preventDefault();
  const zoneId = prefix + (key === 'assuranceScreenshots' ? '-assurance' : '') + '-upload-zone';
  const zone = document.getElementById(zoneId);
  if (zone) zone.classList.remove('dragover');
  processFiles(Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/')), prefix, key);
}
function handleFileSelect(e, prefix, key) { processFiles(Array.from(e.target.files), prefix, key); e.target.value = ''; }
function processFiles(files, prefix, key) {
  const target = state[prefix][key];
  const slot = prefix + ':' + key;
  const inFlight = _screenshotInFlight[slot] || 0;
  const imageFiles = files.filter(f => f.type.startsWith('image/'));
  const acceptable = [];
  let skippedOversize = 0;
  for (const file of imageFiles) {
    if (isAcceptableScreenshotSize(file.size, MAX_SCREENSHOT_BYTES)) acceptable.push(file);
    else skippedOversize++;
  }
  if (skippedOversize > 0) showToast(skippedOversize + ' file(s) skipped — over the 20MB per-image limit.');
  const available = screenshotAcceptCount(target.length, inFlight, acceptable.length, MAX_SCREENSHOTS);
  if (available <= 0) { showToast('Maximum ' + MAX_SCREENSHOTS + ' screenshots allowed.'); return; }
  const toProcess = acceptable.slice(0, available);
  if (acceptable.length > available) showToast('Only ' + available + ' more screenshot(s) allowed (max ' + MAX_SCREENSHOTS + '). ' + (acceptable.length - available) + ' file(s) skipped.');
  _screenshotInFlight[slot] = inFlight + toProcess.length;
  toProcess.forEach(file => {
    const reader = new FileReader();
    reader.onload = ev => {
      _screenshotInFlight[slot] = Math.max(0, (_screenshotInFlight[slot] || 1) - 1);
      // Re-check at push time: with concurrent reads the synchronous check
      // above can still over-admit, so overflow is dropped, never stored.
      if (target.length >= MAX_SCREENSHOTS) { renderPreviews(prefix, key); return; }
      target.push({ dataUrl: ev.target.result, name: file.name });
      renderPreviews(prefix, key);
    };
    reader.onerror = () => { _screenshotInFlight[slot] = Math.max(0, (_screenshotInFlight[slot] || 1) - 1); };
    reader.readAsDataURL(file);
  });
}
function renderPreviews(prefix, key) {
  const containerId = prefix + (key === 'assuranceScreenshots' ? '-assurance' : '') + '-previews';
  const container = document.getElementById(containerId);
  if (!container) return;
  const target = state[prefix][key];
  container.innerHTML = '';
  if (target.length === 0) {
    renderScreenshotEmptyState(containerId, state[prefix][key].length);
    return;
  }
  target.forEach((s, i) => {
    const thumb = document.createElement('div');
    thumb.className = 'screenshot-thumb';
    const img = document.createElement('img');
    img.src = s.dataUrl;
    img.alt = s.name;
    img.loading = 'lazy';
    img.width = 72;
    img.height = 72;
    thumb.appendChild(img);

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.setAttribute('data-action', 'remove-screenshot');
    removeBtn.setAttribute('data-panel', prefix);
    removeBtn.setAttribute('data-key', key);
    removeBtn.setAttribute('data-index', String(i));
    removeBtn.title = 'Remove';
    removeBtn.setAttribute('aria-label', 'Remove screenshot');
    removeBtn.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    thumb.appendChild(removeBtn);
    container.appendChild(thumb);
  });
  if (target.length > 0) {
    const c = document.createElement('span');
    c.className = 'screenshot-count';
    c.textContent = target.length + ' / ' + MAX_SCREENSHOTS + ' screenshot' + (target.length > 1 ? 's' : '') + ' attached';
    container.appendChild(c);
  }
}
function removeScreenshot(idx, prefix, key) { state[prefix][key].splice(idx, 1); renderPreviews(prefix, key); }

function renderInlineScreenshots(outputArea, screenshots, dividerLabel) {
  if (screenshots.length === 0) return;
  const divider = document.createElement('div');
  divider.className = 'output-inline-divider';
  divider.textContent = dividerLabel;
  outputArea.appendChild(divider);
  const grid = document.createElement('div');
  grid.className = 'output-screenshots-inline';
  screenshots.forEach((s, i) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'output-screenshot-item';
    const img = document.createElement('img');
    img.src = s.dataUrl; img.alt = s.name; img.title = s.name; img.loading = 'lazy';
    const label = document.createElement('span');
    label.className = 'output-screenshot-label';
    label.textContent = (i + 1) + '. ' + s.name;
    wrapper.appendChild(img); wrapper.appendChild(label);
    grid.appendChild(wrapper);
  });
  outputArea.appendChild(grid);
}

// ── Conditional fields ────────────────────────────────────────────────
function toggleOtherBlockedField(val, prefix = 'bounce') {
  const wrap = document.getElementById(prefix + '-other-blocked-detail-wrap');
  if (!wrap) return;
  if (val === 'Yes') wrap.classList.add('visible');
  else { wrap.classList.remove('visible'); document.getElementById(prefix + '-other-blocked-detail').value = ''; }
  syncSegYnGroup(prefix);
}

function syncSegYnGroup(prefix) {
  const select = document.getElementById(prefix + '-other-blocked');
  if (!select) return;
  const group = document.querySelector('[data-seg-for="' + select.id + '"]');
  if (!group) return;
  group.querySelectorAll('.seg-yn-btn').forEach(btn => {
    const on = btn.dataset.segValue === select.value;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function initSegYnControls() {
  document.querySelectorAll('.seg-yn[data-seg-for]').forEach(group => {
    const select = document.getElementById(group.dataset.segFor);
    if (!select) return;
    group.querySelectorAll('.seg-yn-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        select.value = btn.dataset.segValue;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    select.addEventListener('change', () => syncSegYnGroup(select.id.replace(/-other-blocked$/, '')));
    syncSegYnGroup(select.id.replace(/-other-blocked$/, ''));
  });
}
initSegYnControls();

// Filling either panel's other-blocked detail auto-runs password checks for
// the newly listed mailboxes (debounced so typing doesn't open Partner Panel
// tabs per keystroke; draft restore dispatches only 'change', so reloads
// stay quiet).
(function initOtherBlockedPasswordChecks() {
  ['abusesuspend', 'ipspike'].forEach(prefix => {
    const el = document.getElementById(prefix + '-other-blocked-detail');
    if (!el) return;
    el.addEventListener('input', () => {
      clearTimeout(_pwdCheckScheduleTimers[prefix]);
      _pwdCheckScheduleTimers[prefix] = setTimeout(() => queuePasswordChecks(prefix), 600);
    });
  });
})();
function toggleAssurance(btn, prefix) {
  btn.classList.toggle('active');
  btn.setAttribute('aria-pressed', btn.classList.contains('active'));
  if (btn.getAttribute('data-value') === 'Other') {
    const f = document.getElementById(prefix + '-other-field');
    if (!f) return;
    if (btn.classList.contains('active')) { f.classList.add('visible'); document.getElementById(prefix + '-other-text').focus(); }
    else { f.classList.remove('visible'); document.getElementById(prefix + '-other-text').value = ''; }
  }
}

// ── Contact Form Assurance ────────────────────────────────────────────
function toggleContactFormAssurance(btn) {
  btn.classList.toggle('active');
  btn.setAttribute('aria-pressed', btn.classList.contains('active'));
  const panel = document.getElementById('bounce-contact-form-suboptions');
  if (!panel) return;
  if (btn.classList.contains('active')) panel.classList.add('visible');
  else { panel.classList.remove('visible'); panel.querySelectorAll('.website-suboption-btn').forEach(b => b.classList.remove('active')); }
}
function toggleContactFormSuboption(btn) { btn.classList.toggle('active'); btn.setAttribute('aria-pressed', btn.classList.contains('active')); }
function getActiveContactFormSuboptions() {
  const vals = [];
  document.querySelectorAll('#bounce-contact-form-suboptions .website-suboption-btn.active').forEach(b => vals.push(b.getAttribute('data-value')));
  return vals;
}
function getActiveAssurances(prefix) {
  const vals = [];
  document.querySelectorAll('[id^="' + prefix + '-assurance-btns-"] .assurance-btn.active, [id="' + prefix + '-assurance-btns"] .assurance-btn.active').forEach(b => {
    const dataVal = b.getAttribute('data-value');
    if (dataVal === 'Other') { const t = document.getElementById(prefix + '-other-text').value.trim(); vals.push(t || 'Other'); }
    else if (dataVal === 'Contact Form' && prefix === 'bounce') { const subs = getActiveContactFormSuboptions(); vals.push(subs.length > 0 ? 'Contact Form (' + subs.join(', ') + ')' : 'Contact Form'); }
    else vals.push(dataVal);
  });
  return vals;
}
function clearAssurances(prefix) {
  document.querySelectorAll('[id^="' + prefix + '-assurance-btns-"] .assurance-btn').forEach(b => b.classList.remove('active'));
  const otherField = document.getElementById(prefix + '-other-field');
  if (otherField) otherField.classList.remove('visible');
  const ot = document.getElementById(prefix + '-other-text'); if (ot) ot.value = '';
  if (prefix === 'bounce') {
    const panel = document.getElementById('bounce-contact-form-suboptions');
    if (panel) { panel.classList.remove('visible'); panel.querySelectorAll('.website-suboption-btn').forEach(b => b.classList.remove('active')); }
  }
}

// ── Validation ────────────────────────────────────────────────────────
function v(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }

// DKIM is auto-checked via Domain Lookup — never user-settable (all panels)
function dkimLookupText(prefix) {
  return document.getElementById(prefix + '-result-dkim')?.textContent?.trim() || '';
}
function dkimFromLookup(prefix) {
  const t = dkimLookupText(prefix);
  return t.startsWith('Set') ? 'Set' : (t || '-');
}
function dkimLookupError(prefix) {
  const t = dkimLookupText(prefix);
  if (t.startsWith('Set')) return null;
  const id = prefix + '-domain-input';
  return t.includes('Not Set')
    ? { id, label: 'DKIM Status is Not Set — report cannot be generated' }
    : { id, label: 'DKIM unverified — run Domain Lookup before generating' };
}

function validateARF() {
  const fieldIds = ['arf-account','arf-zd-link','arf-complaints','arf-prev-unblock','arf-blocked-lt2','arf-email-type','arf-website','arf-domain-input'];
  clearFieldErrors(fieldIds);
  const errors = [];
  if (!v('arf-account')) errors.push({ id: 'arf-account', label: 'Account' });
  if (!v('arf-zd-link')) errors.push({ id: 'arf-zd-link', label: 'Zendesk Ticket Link' });
  if (!v('arf-complaints'))   errors.push({ id: 'arf-complaints',   label: 'No. of ARF Complaints' });
  if (!v('arf-prev-unblock')) errors.push({ id: 'arf-prev-unblock', label: 'Previous Unblock Request' });
  if (!v('arf-blocked-lt2'))  errors.push({ id: 'arf-blocked-lt2',  label: 'Blocked Email Accounts < 2' });
  if (!v('arf-email-type'))   errors.push({ id: 'arf-email-type',   label: 'Email Content Type' });
  if (!v('arf-website'))      errors.push({ id: 'arf-website',      label: 'Valid Website' });
  const dkimErr = dkimLookupError('arf');
  if (dkimErr) errors.push(dkimErr);
  const arfAssurances = getActiveAssurances('arf');
  if (arfAssurances.length === 0)
    errors.push({ id: null, label: 'Assurances (select at least one)' });
  return errors;
}

function validateBounce() {
  const fieldIds = ['bounce-account','bounce-zd-link','bounce-prev-unblock','bounce-other-blocked','bounce-website','bounce-domain-input','bounce-other-blocked-detail'];
  clearFieldErrors(fieldIds);
  const errors = [];
  if (!v('bounce-account')) errors.push({ id: 'bounce-account', label: 'Account' });
  if (!v('bounce-zd-link')) errors.push({ id: 'bounce-zd-link', label: 'Zendesk Ticket Link' });
  if (!v('bounce-prev-unblock'))  errors.push({ id: 'bounce-prev-unblock',  label: 'Previous Unblock Request' });
  if (state.bounce.csvCount === null) errors.push({ id: null,               label: 'Bounce List CSV (upload a CSV file)' });
  if (!v('bounce-other-blocked')) errors.push({ id: 'bounce-other-blocked', label: 'Other Blocked Email in Domain' });
  if (v('bounce-other-blocked') === 'Yes' && !v('bounce-other-blocked-detail'))
    errors.push({ id: 'bounce-other-blocked-detail', label: 'Blocked Email Account(s) in Same Domain' });
  if (!v('bounce-website'))       errors.push({ id: 'bounce-website',       label: 'Valid Website' });
  const dkimErr = dkimLookupError('bounce');
  if (dkimErr) errors.push(dkimErr);
  const bounceAssurances = getActiveAssurances('bounce');
  if (bounceAssurances.length === 0)
    errors.push({ id: null, label: 'Assurances (select at least one)' });
  return errors;
}

// ── ARF Generate / Clear ──────────────────────────────────────────────
function renderReportOutput(prefix, lines, fullCopyText, inlineScreenshots) {
  _reportContextIds[prefix] = createUnsuspendRequestId();
  const outputSection = document.getElementById(prefix + '-output-section');
  const outputArea = outputSection.querySelector('.output-area');
  const copyBtn = outputArea.querySelector('.copy-btn-wrap');
  outputArea.innerHTML = '';
  if (copyBtn) outputArea.appendChild(copyBtn);
  outputArea.dataset.copyText = fullCopyText;
  const ts = document.getElementById(prefix + '-output-timestamp');
  if (ts) ts.textContent = 'Generated: ' + getOutputTimestamp();
  const pre = document.createElement('pre');
  pre.id = prefix + '-output-text';
  pre.className = 'output-text';
  pre.textContent = lines.join('\n');
  outputArea.appendChild(pre);
  inlineScreenshots.forEach(({ screenshots, label }) => {
    renderInlineScreenshots(outputArea, screenshots, label);
  });
  outputSection.style.display = 'block';
  setTabGenerated(prefix, 'true');
  const logSheetBtn = outputSection.querySelector('.btn-log-sheet');
  if (logSheetBtn) logSheetBtn.disabled = false;
  outputSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function generateARF() {
  try {
    const errors = validateARF();
    if (showValidationErrors('arf', errors)) return;
    document.getElementById('arf-validation-banner').classList.remove('visible');

    const assurances = getActiveAssurances('arf');
    const whois = state.arf.whois;
    const hasScreenshots = state.arf.screenshots.length > 0;

    const lines = [
      'No of ARF complaints = ' + (v('arf-complaints') || '-'),
      'No previous unblock request for the domain name : ' + (v('arf-prev-unblock') || '-'),
      'No. of blocked email accounts < 2 : ' + (v('arf-blocked-lt2') || '-'),
      'Email Content Type: ' + (v('arf-email-type') || '-'),
      'Screenshot of the Email Content: ' + (hasScreenshots ? state.arf.screenshots.length + ' screenshot(s) attached (see below)' : '-'),
      'Domain Creation Date : ' + (whois ? whois.creation_date : '-'),
      'Domain Age : ' + (whois ? whois.domain_age : '-'),
      'Valid Website or not : ' + (v('arf-website') || '-'),
      'DKIM: ' + dkimFromLookup('arf'),
      'Assurances : ' + (assurances.length > 0 ? assurances.join(', ') : '-'),
    ];

    const fullCopyText = lines.join('\n\n');

    renderReportOutput('arf', lines, fullCopyText, [
      { screenshots: state.arf.screenshots, label: '── Screenshots ──' },
      { screenshots: state.arf.assuranceScreenshots, label: '── Assurance Screenshots ──' },
    ]);
    showToast('ARF report generated!');
  } catch (err) {
    showToast('Failed to generate report — please try again.');
    console.error('generateARF error:', err);
  }
}

// clearARF/clearBounce: confirm before destroying form data
function clearPanel(prefix, fieldIds, clearFieldErrorIds, { clearScreenshots, afterClear, skipConfirm }) {
  const label = prefix === 'arf' ? 'ARF' : prefix === 'bounce' ? 'Bounce' : prefix === 'ipspike' ? 'IP Spike' : 'Abuse Suspension';
  if (!skipConfirm && !confirm('Clear all ' + label + ' form data? This cannot be undone.')) return;

  fieldIds.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });

  if (clearScreenshots) {
    state[prefix].screenshots.forEach(s => { s.dataUrl = null; });
    state[prefix].screenshots.length = 0;
  }
  state[prefix].assuranceScreenshots.forEach(s => { s.dataUrl = null; });
  state[prefix].assuranceScreenshots.length = 0;
  renderPreviews(prefix, 'screenshots');
  renderPreviews(prefix, 'assuranceScreenshots');

  if (prefix === 'bounce') { clearCsv(); toggleOtherBlockedField(''); }
  if (prefix === 'ipspike') toggleOtherBlockedField('', 'ipspike');
  if (prefix === 'abusesuspend') {
    toggleOtherBlockedField('', 'abusesuspend');
    state.abusesuspend.laravelVulnerable = null;
    state.abusesuspend.xmlrpcVulnerable  = null;
    state.abusesuspend.wordpressDetected = null;
    const laravelEl = document.getElementById('abusesuspend-result-laravel');
    const xmlrpcEl  = document.getElementById('abusesuspend-result-xmlrpc');
    const wpEl      = document.getElementById('abusesuspend-result-wordpress');
    if (laravelEl) laravelEl.innerHTML = '—';
    if (xmlrpcEl)  xmlrpcEl.innerHTML  = '—';
    if (wpEl)      wpEl.innerHTML      = '—';
  }
  clearAssurances(prefix);
  state[prefix].whois = null;
  state[prefix].lookupInFlight = false;
  resetWhoisState(prefix);
  ['website-hint', 'dkim-hint'].forEach(suffix => {
    const el = document.getElementById(prefix + '-' + suffix);
    if (el) el.textContent = '';
  });

  // Reset Domain Lookup result card — DKIM/WHOIS must be re-verified after Clear
  ['result-summary', 'result-created', 'result-age', 'result-source'].forEach(s => {
    const el = document.getElementById(prefix + '-' + s);
    if (el) el.textContent = '—';
  });
  ['result-website', 'result-dkim'].forEach(s => {
    const el = document.getElementById(prefix + '-' + s);
    if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  });
  const resultCard = document.getElementById(prefix + '-domain-result');
  if (resultCard) resultCard.classList.remove('open');

  const outputSection = document.getElementById(prefix + '-output-section');
  if (outputSection) {
    outputSection.style.display = 'none';
    const logSheetBtn = outputSection.querySelector('.btn-log-sheet');
    if (logSheetBtn) logSheetBtn.disabled = true;
    const outputArea = outputSection.querySelector('.output-area');
    const copyBtn = outputArea.querySelector('.copy-btn-wrap');
    outputArea.innerHTML = '';
    delete outputArea.dataset.copyText;
    if (copyBtn) outputArea.appendChild(copyBtn);
    const pre = document.createElement('pre');
    pre.id = prefix + '-output-text';
    pre.className = 'output-text';
    outputArea.appendChild(pre);
  }

  // Reset the action-results section (JIRA link + unsuspension verdicts)
  if (_cancelUnsuspendTracking) _cancelUnsuspendTracking(prefix);
  const actionResults = document.getElementById(prefix + '-action-results');
  if (actionResults) actionResults.hidden = true;
  const jiraRow = document.getElementById(prefix + '-jira-result');
  if (jiraRow) jiraRow.hidden = true;
  const jiraLink = document.getElementById(prefix + '-jira-link');
  if (jiraLink) { jiraLink.textContent = ''; jiraLink.removeAttribute('href'); jiraLink.title = ''; }
  const jiraErr = document.getElementById(prefix + '-jira-error');
  if (jiraErr) jiraErr.hidden = true;
  const unsRow = document.getElementById(prefix + '-unsuspend-result');
  if (unsRow) unsRow.hidden = true;
  const verdicts = document.getElementById(prefix + '-unsuspend-verdicts');
  if (verdicts) verdicts.innerHTML = '';
  delete _lastRunVerdicts[prefix];
  setRecheckButtonState(prefix, [], false);

  const banner = document.getElementById(prefix + '-validation-banner');
  if (banner) banner.classList.remove('visible');
  clearFieldErrors(clearFieldErrorIds);
  updateStepper(prefix, '0');
  setTabGenerated(prefix, 'false');
  try { localStorage.removeItem(draftKey(prefix)); } catch {}
  if (afterClear) afterClear();
}

function clearARF(opts) {
  clearPanel('arf',
    ['arf-account','arf-complaints','arf-prev-unblock','arf-blocked-lt2','arf-email-type','arf-website','arf-domain-input','arf-zd-link'],
    ['arf-complaints','arf-prev-unblock','arf-blocked-lt2','arf-email-type','arf-website'],
    { clearScreenshots: true, skipConfirm: !!(opts && opts.skipConfirm) }
  );
}

// ── Bounce Generate / Clear ───────────────────────────────────────────
function generateBounce() {
  try {
    const errors = validateBounce();
    if (showValidationErrors('bounce', errors)) return;
    document.getElementById('bounce-validation-banner').classList.remove('visible');

    const count = state.bounce.csvCount;
    const otherBlocked = v('bounce-other-blocked');
    const lt40 = count !== null ? (count < 40 ? 'Yes' : 'No') : '-';
    const countDisplay = count !== null ? ' (' + count + ')' : '';
    const assurances = getActiveAssurances('bounce');
    const whois = state.bounce.whois;
    const lines = [
      'Previous unblock request for the same account : ' + (v('bounce-prev-unblock') || '-'),
      'Total bounce count at the time of last block < 40 : ' + lt40 + countDisplay,
      'Other blocked email account in the same domain : ' + (otherBlocked || '-'),
    ];
    if (otherBlocked === 'Yes') lines.push('Blocked account(s) in same domain : ' + (v('bounce-other-blocked-detail') || '-'));
    lines.push(
      'Domain Creation Date : ' + (whois ? whois.creation_date : '-'),
      'Domain Age : ' + (whois ? whois.domain_age : '-'),
      'Valid Website or not : ' + (v('bounce-website') || '-'),
      'DKIM: ' + dkimFromLookup('bounce'),
      'Assurances : ' + (assurances.length > 0 ? assurances.join(', ') : '-')
    );

    const fullCopyText = lines.join('\n\n');

    renderReportOutput('bounce', lines, fullCopyText, [
      { screenshots: state.bounce.assuranceScreenshots, label: '── Assurance Screenshots ──' },
    ]);
    showToast('Bounce report generated!');
  } catch (err) {
    showToast('Failed to generate report — please try again.');
    console.error('generateBounce error:', err);
  }
}

// clearBounce: confirm before destroying form data
function clearBounce(opts) {
  clearPanel('bounce',
    ['bounce-account','bounce-prev-unblock','bounce-other-blocked','bounce-website','bounce-domain-input','bounce-other-blocked-detail','bounce-zd-link'],
    ['bounce-prev-unblock','bounce-other-blocked','bounce-website','bounce-other-blocked-detail'],
    { clearScreenshots: false, skipConfirm: !!(opts && opts.skipConfirm) }
  );
}

function clearIPspike(opts) {
  clearPanel('ipspike',
    ['ipspike-account', 'ipspike-domain-input', 'ipspike-pwd-changed', 'ipspike-other-blocked', 'ipspike-other-blocked-detail'],
    [],
    { clearScreenshots: false, skipConfirm: !!(opts && opts.skipConfirm), afterClear: () => {
      cancelPasswordChecks('ipspike');
      resetPasswordCheckButton('ipspike');
      _pwdCheckPills.ipspike = {};
      const pwdPills = document.getElementById('ipspike-pwd-check-pills');
      if (pwdPills) pwdPills.innerHTML = '';
      const results = document.getElementById('ipspike-partner-results');
      if (results) results.style.display = 'none';
      const createdEl = document.getElementById('ipspike-result-created');
      const ageEl = document.getElementById('ipspike-result-age');
      const websiteEl = document.getElementById('ipspike-result-website');
      const dkimEl = document.getElementById('ipspike-result-dkim');
      const sourceEl = document.getElementById('ipspike-result-source');
      const summaryEl = document.getElementById('ipspike-result-summary');
      if (createdEl) createdEl.textContent = '—';
      if (ageEl) ageEl.textContent = '—';
      if (websiteEl) websiteEl.innerHTML = '<div class="skeleton skeleton-sm"></div>';
      if (dkimEl) dkimEl.innerHTML = '<div class="skeleton skeleton-sm"></div>';
      if (sourceEl) sourceEl.textContent = '—';
      if (summaryEl) summaryEl.textContent = '—';
    }}
  );
}

// ── Abuse Suspension Generate / Clear ──────────────────────────────────
function validateAbuseSuspend() {
  const fieldIds = ['abusesuspend-account', 'abusesuspend-zd-link', 'abusesuspend-domain-input', 'abusesuspend-other-blocked', 'abusesuspend-other-blocked-detail', 'abusesuspend-pwd-changed'];
  clearFieldErrors(fieldIds);
  const errors = [];
  if (!v('abusesuspend-account')) errors.push({ id: 'abusesuspend-account', label: 'Account' });
  if (!v('abusesuspend-zd-link')) errors.push({ id: 'abusesuspend-zd-link', label: 'Zendesk Ticket Link' });
  if (!v('abusesuspend-other-blocked')) errors.push({ id: 'abusesuspend-other-blocked', label: 'Other Blocked Email in Domain' });
  if (v('abusesuspend-other-blocked') === 'Yes' && !v('abusesuspend-other-blocked-detail'))
    errors.push({ id: 'abusesuspend-other-blocked-detail', label: 'Blocked Email Account(s) in Same Domain' });
  if (v('abusesuspend-pwd-changed') !== 'Yes')
    errors.push({ id: 'abusesuspend-pwd-changed', label: 'Password changed after suspension (must be Yes)' });
  const abuseDkimErr = dkimLookupError('abusesuspend');
  if (abuseDkimErr) errors.push(abuseDkimErr);
  const assurances = getActiveAssurances('abusesuspend');
  if (assurances.length === 0)
    errors.push({ id: null, label: 'Assurances (select at least one)' });
  return errors;
}

function generateAbuseSuspend() {
  try {
    queuePasswordChecks();
    const errors = validateAbuseSuspend();
    if (showValidationErrors('abusesuspend', errors)) return;
    document.getElementById('abusesuspend-validation-banner').classList.remove('visible');

    const assurances = getActiveAssurances('abusesuspend');
    const whois = state.abusesuspend.whois;
    const hasScreenshots = state.abusesuspend.screenshots.length > 0;

    const laravelStatus = state.abusesuspend.laravelVulnerable === true
      ? 'Vulnerable (Exposed .env)'
      : state.abusesuspend.laravelVulnerable === false
      ? 'Not Found'
      : 'Not Checked';

    const xmlrpcStatus = state.abusesuspend.xmlrpcVulnerable === true
      ? 'Vulnerable (xmlrpc.php accessible)'
      : state.abusesuspend.xmlrpcVulnerable === false
      ? 'Not Found'
      : 'Not Checked';

    const wordpressStatus = state.abusesuspend.wordpressDetected === true
      ? 'Yes'
      : state.abusesuspend.wordpressDetected === false
      ? 'No'
      : 'Not Checked';

    const otherBlocked = v('abusesuspend-other-blocked');
    const lines = [
      'Other blocked email account in the same domain : ' + (otherBlocked || '-'),
    ];
    if (otherBlocked === 'Yes') lines.push('Blocked account(s) in same domain : ' + (v('abusesuspend-other-blocked-detail') || '-'));
    lines.push(
      'Domain Creation Date : ' + (whois ? whois.creation_date : '-'),
      'Domain Age : ' + (whois ? whois.domain_age : '-'),
      'DKIM: ' + dkimFromLookup('abusesuspend'),
      'Laravel SMTP Compromise : ' + laravelStatus,
      'XML-RPC SMTP Vulnerability : ' + xmlrpcStatus,
      'Hosted on WordPress : ' + wordpressStatus,
      'Assurances : ' + (assurances.length > 0 ? assurances.join(', ') : '-'),
    );

    const fullCopyText = lines.join('\n\n');

    renderReportOutput('abusesuspend', lines, fullCopyText, [
      { screenshots: state.abusesuspend.screenshots, label: '── Screenshots ──' },
    ]);
    showToast('Abuse Suspension report generated!');
  } catch (err) {
    showToast('Failed to generate report — please try again.');
    console.error('generateAbuseSuspend error:', err);
  }
}

function clearAbuseSuspend(opts) {
  clearPanel('abusesuspend',
    ['abusesuspend-account', 'abusesuspend-zd-link', 'abusesuspend-domain-input', 'abusesuspend-pwd-changed', 'abusesuspend-other-blocked', 'abusesuspend-other-blocked-detail'],
    [],
    { clearScreenshots: true, skipConfirm: !!(opts && opts.skipConfirm), afterClear: () => {
      cancelPasswordChecks('abusesuspend');
      clearTimeout(_pwdCheckScheduleTimers.abusesuspend);
      _pwdCheckPills.abusesuspend = {};
      const pwdPills = document.getElementById('abusesuspend-pwd-check-pills');
      if (pwdPills) pwdPills.innerHTML = '';
      resetPasswordCheckButton('abusesuspend');
      const results = document.getElementById('abusesuspend-partner-results');
      if (results) results.style.display = 'none';
      const pwdBtn = document.querySelector('[data-value="Password changed"][data-panel="abusesuspend"]');
      if (pwdBtn) {
        pwdBtn.style.display = 'none';
        if (pwdBtn.classList.contains('active')) toggleAssurance(pwdBtn, 'abusesuspend');
      }
    }}
  );
}

// ── Pending-button helpers (double-click protection) ──────────────────
function setBtnPending(btn, label, timeoutMs = BTN_PENDING_TIMEOUT_MS) {
  if (!btn || btn.disabled || btn.dataset.originalHtml !== undefined) return;
  btn.dataset.originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin 0.8s linear infinite"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> ' + label;
  _btnTimers.set(btn, setTimeout(() => resetBtn(btn), timeoutMs));
}

function resetBtn(btn) {
  if (!btn || btn.dataset.originalHtml === undefined) return;
  clearTimeout(_btnTimers.get(btn));
  _btnTimers.delete(btn);
  btn.innerHTML = btn.dataset.originalHtml;
  delete btn.dataset.originalHtml;
  btn.disabled = false;
}

// ── Draft autosave/persistence (protects long-form work) ─────────────
const DRAFT_FIELDS_SELECTOR = 'input[type=text], input[type=url], input[type=number], select, textarea';

function draftKey(prefix) { return 'rg_draft_' + prefix; }

function collectDraft(prefix) {
  const panel = document.getElementById('panel-' + TAB_DATA_TAB[prefix]);
  if (!panel) return null;
  const body = panel.querySelector('.panel-body');
  if (!body) return null;
  const outputSection = document.getElementById(prefix + '-output-section');
  const fields = {};
  body.querySelectorAll(DRAFT_FIELDS_SELECTOR).forEach(el => {
    if (!el.id || el.disabled || el.type === 'file' || el.type === 'password' || el.type === 'hidden') return;
    if (outputSection && outputSection.contains(el)) return;
    fields[el.id] = el.value;
  });
  const pwdAutoBtn = panel.querySelector('[data-value="Password changed"][data-panel="' + prefix + '"]');
  const toggles = {};
  const assurance = [];
  panel.querySelectorAll('.assurance-btn.active').forEach(b => {
    if (b === pwdAutoBtn) return;
    assurance.push(b.getAttribute('data-value'));
  });
  if (assurance.length > 0) toggles.assurance = assurance;
  const suboptions = [];
  panel.querySelectorAll('.website-suboption-btn.active').forEach(b => suboptions.push(b.getAttribute('data-value')));
  if (suboptions.length > 0) toggles.suboptions = suboptions;
  return { fields, toggles };
}

function saveDraft(prefix) {
  clearTimeout(_draftTimers[prefix]);
  _draftTimers[prefix] = setTimeout(() => {
    try {
      const data = collectDraft(prefix);
      if (!data) return;
      const empty = Object.keys(data.fields).length === 0 && Object.keys(data.toggles).length === 0;
      if (empty) localStorage.removeItem(draftKey(prefix));
      else localStorage.setItem(draftKey(prefix), JSON.stringify(data));
    } catch {}
  }, DRAFT_DEBOUNCE_MS);
}

// Mirror toggleAssurance's activation state without stealing focus.
function pressAssuranceBtn(btn, prefix) {
  if (!btn || btn.classList.contains('active')) return;
  btn.classList.add('active');
  btn.setAttribute('aria-pressed', 'true');
  if (btn.getAttribute('data-value') === 'Other') {
    const f = document.getElementById(prefix + '-other-field');
    if (f) f.classList.add('visible');
  } else if (btn.getAttribute('data-value') === 'Contact Form' && prefix === 'bounce') {
    const sub = document.getElementById('bounce-contact-form-suboptions');
    if (sub) sub.classList.add('visible');
  }
}

function restoreDraft(prefix) {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(draftKey(prefix))); } catch { return; }
  if (!data || typeof data !== 'object') return;
  const panel = document.getElementById('panel-' + TAB_DATA_TAB[prefix]);
  if (!panel) return;

  Object.keys(data.fields || {}).forEach(id => {
    const el = document.getElementById(id);
    if (!el || el.disabled || el.type === 'password' || el.type === 'hidden') return;
    if (el.tagName === 'SELECT' && !Array.from(el.options).some(o => o.value === data.fields[id])) return;
    if (el.value === data.fields[id]) return;
    el.value = data.fields[id];
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });

  (data.toggles?.assurance || []).forEach(val => {
    // Abuse Suspension "Password changed" button is auto-managed by partner-panel checks
    if (prefix === 'abusesuspend' && val === 'Password changed') return;
    pressAssuranceBtn(panel.querySelector('.assurance-btn[data-value="' + val + '"]'), prefix);
  });
  (data.toggles?.suboptions || []).forEach(val => {
    const btn = panel.querySelector('.website-suboption-btn[data-value="' + val + '"]');
    if (!btn || btn.classList.contains('active')) return;
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  });
}

// ── Required-fields counter (per-panel sticky-row chip) ───────────────
function updateReqCounter(prefix) {
  const chip = document.getElementById(prefix + '-req-counter');
  if (!chip) return;
  const panel = document.getElementById('panel-' + TAB_DATA_TAB[prefix]);
  if (!panel) return;
  const body = panel.querySelector('.panel-body');
  const output = document.getElementById(prefix + '-output-section');
  let fields = [];
  if (body) fields = Array.from(body.querySelectorAll(REQ_SELECTOR))
    .filter(el => !(output && output.contains(el)));
  const filled = fields.filter(el => {
    const v = (el.value || '').trim();
    return v !== '' && v !== 'Select...';
  }).length;
  chip.textContent = filled + '/' + fields.length;
  chip.hidden = fields.length === 0;
  chip.classList.toggle('done', fields.length > 0 && filled === fields.length);
}

function initDraftPersistence() {
  ['arf', 'bounce', 'ipspike', 'abusesuspend', 'direct', 'domaincheck'].forEach(prefix => {
    const panel = document.getElementById('panel-' + TAB_DATA_TAB[prefix]);
    if (!panel) return;
    ['input', 'change', 'click'].forEach(evt => panel.addEventListener(evt, () => {
      saveDraft(prefix);
      updateReqCounter(prefix);
    }));
    restoreDraft(prefix);
    updateReqCounter(prefix);
  });
}

// ── Textarea auto-grow ("Other assurance" notes) ──────────────────────
function resizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}
function initTextareaAutosize() {
  ['arf-other-text', 'bounce-other-text', 'abusesuspend-other-text'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const onResize = () => resizeTextarea(el);
    el.addEventListener('input', onResize);
    // Normalize height after draft restore / clear resets the value.
    setTimeout(onResize, 0);
  });
}

// ── JIRA integration ──────────────────────────────────────────────
function createTaeJira(prefix, btn) {
  const outputSection = document.getElementById(prefix + '-output-section');
  if (!outputSection || outputSection.style.display === 'none') {
    showToast('Please generate the report first.', 'warning');
    return;
  }

  copyOutputWithFeedback(prefix + '-output-text');

  const account = document.getElementById(prefix + '-account')?.value.trim() || '';
  if (!validateAccountIdentifier(account)) {
    showToast('Please enter a valid email address or domain.', 'warning');
    return;
  }
  const zdLink = document.getElementById(prefix + '-zd-link')?.value.trim() || '';
  const typeLabel = prefix === 'arf' ? 'ARF' : prefix === 'abusesuspend' ? 'Abuse' : 'Bounce';
  const summary = encodeURIComponent(typeLabel + ' unsuspension request: ' + account);
  const label = prefix === 'arf' ? 'ARF_unsuspension' : prefix === 'abusesuspend' ? 'Abuse_unsuspension' : 'Bounce_unsuspension';
  const jiraUrl = 'https://jira.directi.com/secure/CreateIssueDetails!init.jspa?pid=12900&issuetype=10902&priority=10000&labels=' + label + '&summary=' + summary;

  // Send report data to browser extension (if installed)
  const outputArea = outputSection.querySelector('.output-area');
  const reportText = (outputArea?.dataset.copyText) || document.getElementById(prefix + '-output-text')?.textContent || '';
  // Capture the actual rendered HTML including base64 <img> elements
  const reportHtml = outputArea ? Array.from(outputArea.childNodes)
    .filter(el => !el.classList?.contains('copy-btn-wrap'))
    .map(el => el.outerHTML).join('') : '';
  const region = (state[prefix] || state.arf).region === 'eu' ? 'eu-central-1' : 'us-east-1';
  setBtnPending(btn, 'Creating…');
  const reportId = _reportContextIds[prefix] || (_reportContextIds[prefix] = createUnsuspendRequestId());
  const requestId = createRequestId('jira');
  registerPendingRequest(_pendingJiraRequests, requestId, { panel: prefix, reportId, button: btn });
  window.postMessage({
    type: 'REPORT_GENERATOR_JIRA',
    text: reportText,
    html: reportHtml,
    panel: prefix,
    account: account,
    zdLink: zdLink,
    region: region,
    timestamp: Date.now(),
    requestId,
    reportId,
  }, '*');

  showToast('Creating JIRA ticket...', 'info');
}

function unsuspendAccount(prefix, btn) {
  const outputSection = document.getElementById(prefix + '-output-section');
  if (outputSection && outputSection.style.display === 'none') {
    showToast('Please generate the report first.', 'warning');
    return;
  }

  const account = document.getElementById(prefix + '-account')?.value.trim() || '';
  if (!validateAccountIdentifier(account)) {
    showToast('Please enter a valid email address or domain.', 'warning');
    return;
  }

  // Build accounts array: main account + blocked accounts (if any)
  const otherBlocked = document.getElementById(prefix + '-other-blocked')?.value;
  const blockedDetail = document.getElementById(prefix + '-other-blocked-detail')?.value;
  if (prefix === 'ipspike' && !otherBlocked) {
    showToast('Please select whether other emails are blocked in this domain.', 'warning');
    return;
  }
  if (prefix === 'ipspike' && otherBlocked === 'Yes' && !(blockedDetail || '').trim()) {
    showToast('Please list the other blocked email account(s) in this domain.', 'warning');
    return;
  }
  const accounts = buildUnsuspendAccounts(account, prefix, otherBlocked, blockedDetail);
  if (!accounts) {
    showToast('Please enter valid comma-separated email addresses or domains.', 'warning');
    return;
  }
  if (prefix === 'ipspike') queuePasswordChecks('ipspike');

  const zdLink = document.getElementById(prefix + '-zd-link')?.value.trim() || '';
  const region = (state[prefix] || state.arf).region === 'eu' ? 'eu-central-1' : 'us-east-1';
  const requestId = createUnsuspendRequestId();
  const reportId = _reportContextIds[prefix] || createUnsuspendRequestId();

  let reason;
  if (prefix === 'ipspike') {
    reason = 'Password Changed';
  } else {
    reason = zdLink || 'no jira created';
  }

  const outputArea = outputSection?.querySelector('.output-area');
  const reportText = (outputArea?.dataset.copyText) || document.getElementById(prefix + '-output-text')?.textContent || '';
  const reportHtml = outputArea ? Array.from(outputArea.childNodes)
    .filter(el => !el.classList?.contains('copy-btn-wrap'))
    .map(el => el.outerHTML).join('') : '';

  setBtnPending(btn, 'Working…');
  _lastUnsuspendPanel = prefix;
  window.postMessage({
    type: prefix === 'ipspike' ? 'REPORT_GENERATOR_UNSUSPEND_NO_JIRA' : 'REPORT_GENERATOR_UNSUSPEND',
    accounts: accounts,
    account: accounts[0],
    region: region,
    reason: reason,
    text: reportText,
    html: reportHtml,
    panel: prefix,
    zdLink: zdLink,
    requestId: requestId,
    reportId: reportId,
  }, '*');

  const msg = accounts.length > 1
    ? 'Opening Abuse Desk for ' + accounts.length + ' accounts...'
    : 'Opening Abuse Desk to unsuspend ' + account + '...';
  showToast(msg, 'info');
  beginUnsuspendTracking(accounts.length, prefix, accounts, requestId);
}

// ── Direct Unsuspend panel (no report — account + JIRA link and/or reason) ──
function validateDirectInputs() {
  const accounts = parseAccountList(document.getElementById('direct-account')?.value.trim() || '');
  if (!accounts) {
    showToast('Please enter valid comma-separated email addresses or domains.', 'warning');
    return null;
  }
  const jiraLink = document.getElementById('direct-jira-link')?.value.trim() || '';
  if (jiraLink && !isSafeJiraUrl(jiraLink)) {
    showToast('Please enter a valid JIRA link (https://jira.directi.com/browse/…).', 'warning');
    return null;
  }
  const reason = resolveDirectUnsuspendReason(
    document.getElementById('direct-reason')?.value || '',
    jiraLink
  );
  if (!reason) {
    showToast('Please enter a JIRA link or an unsuspension reason.', 'warning');
    return null;
  }
  const suspType = getDirectSheetReportType(document.getElementById('direct-susp-type')?.value || '');
  if (!suspType) {
    showToast('Please select a suspension type.', 'warning');
    return null;
  }
  return { accounts, jiraLink, suspType, reason };
}

function unsuspendDirect(btn) {
  const inputs = validateDirectInputs();
  if (!inputs) return;
  const { accounts, jiraLink, reason } = inputs;

  const region = (state.direct || state.arf).region === 'eu' ? 'eu-central-1' : 'us-east-1';
  const requestId = createUnsuspendRequestId();
  const reportId = _reportContextIds.direct || createUnsuspendRequestId();

  setBtnPending(btn, 'Working…');
  _lastUnsuspendPanel = 'direct';
  window.postMessage({
    type: 'REPORT_GENERATOR_UNSUSPEND_NO_JIRA',
    accounts: accounts,
    account: accounts[0],
    region: region,
    reason: reason,
    text: '',
    html: '',
    panel: 'direct',
    zdLink: jiraLink,
    requestId: requestId,
    reportId: reportId,
  }, '*');

  const msg = accounts.length > 1
    ? 'Opening Abuse Desk for ' + accounts.length + ' accounts...'
    : 'Opening Abuse Desk to unsuspend ' + accounts[0] + '...';
  showToast(msg, 'info');
  beginUnsuspendTracking(accounts.length, 'direct', accounts, requestId);
}

// Fetches a JIRA issue description through the extension (session auth).
function fetchJiraDescription(jiraUrl) {
  return new Promise((resolve) => {
    const requestId = createRequestId('desc');
    const listener = (e) => {
      if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
          !validateExtensionResult(e.data) ||
          (e.data.type !== 'REPORT_GENERATOR_JIRA_DESCRIPTION_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR') ||
          !matchesRequest(requestId, e.data.requestId)) return;
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      if (e.data.type === 'REPORT_GENERATOR_ERROR') {
        resolve({ ok: false, error: describeExtensionError(e.data.code) });
        return;
      }
      if (!e.data.success) {
        resolve({ ok: false, error: e.data.error || 'Failed fetching JIRA description' });
        return;
      }
      resolve({ ok: true, issueKey: e.data.issueKey || '', description: e.data.description || '', summary: e.data.summary || '' });
    };
    window.addEventListener('message', listener);
    const timeout = setTimeout(() => {
      window.removeEventListener('message', listener);
      resolve({ ok: false, error: 'Extension timed out — is it installed?' });
    }, 15000);
    window.postMessage({ type: 'REPORT_GENERATOR_JIRA_DESCRIPTION', panel: 'direct', jiraUrl, requestId }, '*');
  });
}

// Direct panel sheet logging: JIRA description → reason, one row per account.
async function logDirectToSheet(btn) {
  const inputs = validateDirectInputs();
  if (!inputs) return;
  const { accounts, jiraLink, suspType } = inputs;

  if (!jiraLink) {
    showToast('Log to Sheet needs a JIRA link.', 'warning');
    return;
  }

  setBtnPending(btn, 'Fetching JIRA…', 30000);
  const fetched = await fetchJiraDescription(jiraLink);
  if (!fetched.ok) {
    resetBtn(btn);
    showToast('JIRA fetch failed — ' + fetched.error, 'error', { durationMs: 5000 });
    return;
  }
  const reason = truncateSheetText(cleanSheetReason(fetched.description || ''));
  if (!reason) {
    resetBtn(btn);
    showToast('JIRA ' + (fetched.issueKey || 'issue') + ' has an empty description — nothing to log.', 'warning');
    return;
  }

  const type = suspType;
  const date = new Date().toLocaleDateString('en-US');
  const reportId = _reportContextIds.direct || createUnsuspendRequestId();
  let pending = accounts.length;
  let logged = 0;
  let failed = 0;
  const finish = () => {
    if (--pending > 0) return;
    resetBtn(btn);
    if (failed === 0) showToast('Logged ' + logged + ' row(s) to Sheet ✓', 'success');
    else if (logged === 0) showToast('Sheet logging failed for all ' + failed + ' account(s).', 'error', { durationMs: 5000 });
    else showToast('Logged ' + logged + ' row(s); ' + failed + ' failed.', 'warning', { durationMs: 6000 });
  };

  setBtnPending(btn, 'Logging…', 30000);
  showToast('Logging ' + accounts.length + ' row(s) to Sheet…');
  accounts.forEach((account) => {
    const requestId = createRequestId('sheet');
    const listener = (e) => {
      if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
          !validateExtensionResult(e.data) ||
          (e.data.type !== 'REPORT_GENERATOR_LOG_SHEET_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR') ||
          !matchesRequest(requestId, e.data.requestId)) return;
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      if (e.data.type === 'REPORT_GENERATOR_ERROR') failed++;
      else if (e.data.success) logged++;
      else failed++;
      finish();
    };
    window.addEventListener('message', listener);
    const timeout = setTimeout(() => {
      window.removeEventListener('message', listener);
      failed++;
      finish();
    }, 15000);
    window.postMessage({
      type: 'REPORT_GENERATOR_LOG_SHEET',
      date,
      zdLink: jiraLink,
      domainEmail: account,
      reportType: type,
      reason: reason,
      jiraLink: jiraLink,
      sheetId: sheetConfig.sheetId,
      appsScriptUrl: sheetConfig.appsScriptUrl,
      panel: 'direct',
      reportId,
      jiraRequestId: '',
      requestId,
    }, '*');
  });
}

// Marks the direct panel's JIRA Done with an "Unsuspended <accounts>" comment
// once a run completes. Fire-and-forget: failures warn, successes stay silent.
function markDirectJiraDone(accounts) {
  const jiraUrl = document.getElementById('direct-jira-link')?.value.trim() || '';
  if (!jiraUrl) return;
  const accountList = (Array.isArray(accounts) ? accounts : [accounts])
    .map(entry => String(entry == null ? '' : entry).trim())
    .filter(Boolean)
    .join(', ');
  if (!accountList) return;
  const requestId = createRequestId('done');
  const listener = (e) => {
    if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
        !validateExtensionResult(e.data) ||
        (e.data.type !== 'REPORT_GENERATOR_JIRA_DONE_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR') ||
        !matchesRequest(requestId, e.data.requestId)) return;
    window.removeEventListener('message', listener);
    clearTimeout(timeout);
    if (e.data.type === 'REPORT_GENERATOR_ERROR') {
      showToast('Unsuspension ran, but JIRA update failed: ' + describeExtensionError(e.data.code), 'warning', { durationMs: 6000 });
      return;
    }
    if (!e.data.success || !e.data.done) {
      showToast('Unsuspension ran, but marking JIRA Done failed' + (e.data.error ? ' — ' + e.data.error : ''), 'warning', { durationMs: 6000 });
    } else if (!e.data.commented) {
      showToast('JIRA marked Done, but the "Unsuspended" comment failed' + (e.data.error ? ' — ' + e.data.error : ''), 'warning', { durationMs: 6000 });
    }
  };
  window.addEventListener('message', listener);
  const timeout = setTimeout(() => window.removeEventListener('message', listener), 15000);
  window.postMessage({ type: 'REPORT_GENERATOR_JIRA_DONE', panel: 'direct', jiraUrl, accounts: accountList, requestId }, '*');
}

function clearDirect(opts) {
  if (!(opts && opts.skipConfirm) && !confirm('Clear Direct Unsuspend form data? This cannot be undone.')) return;
  const accountEl = document.getElementById('direct-account');
  const jiraEl = document.getElementById('direct-jira-link');
  const reasonEl = document.getElementById('direct-reason');
  const typeEl = document.getElementById('direct-susp-type');
  if (accountEl) accountEl.value = '';
  if (jiraEl) jiraEl.value = '';
  if (reasonEl) reasonEl.value = '';
  if (typeEl) typeEl.value = '';
  // Reset the domain lookup card.
  state.direct.whois = null;
  state.direct.lookupInFlight = false;
  resetWhoisState('direct');
  const domainInput = document.getElementById('direct-domain-input');
  if (domainInput) domainInput.value = '';
  ['result-summary', 'result-created', 'result-age', 'result-source'].forEach(s => {
    const el = document.getElementById('direct-' + s);
    if (el) el.textContent = '—';
  });
  ['result-website', 'result-dkim'].forEach(s => {
    const el = document.getElementById('direct-' + s);
    if (el) el.innerHTML = '<div class="skeleton skeleton-sm"></div>';
  });
  if (_cancelUnsuspendTracking) _cancelUnsuspendTracking('direct');
  const actionResults = document.getElementById('direct-action-results');
  if (actionResults) actionResults.hidden = true;
  const unsRow = document.getElementById('direct-unsuspend-result');
  if (unsRow) unsRow.hidden = true;
  const verdicts = document.getElementById('direct-unsuspend-verdicts');
  if (verdicts) verdicts.innerHTML = '';
  delete _lastRunVerdicts.direct;
  setRecheckButtonState('direct', [], false);
  state.direct.region = 'na';
  const chip = document.getElementById('direct-region-chip');
  if (chip) chip.hidden = true;
  try { localStorage.removeItem(draftKey('direct')); } catch {}
}

function logToSheet(prefix) {
  const outputSection = document.getElementById(prefix + '-output-section');
  if (!outputSection || outputSection.style.display === 'none') {
    showToast('Please generate the report first.', 'warning');
    return;
  }
  const btn = document.querySelector('[data-action="log-sheet"][data-panel="' + prefix + '"]');

  const account   = document.getElementById(prefix + '-account')?.value.trim() || '';
  const zdLink    = document.getElementById(prefix + '-zd-link')?.value.trim() || '';
  const outputArea = outputSection.querySelector('.output-area');
  const reportText = (outputArea?.dataset.copyText) ||
                     document.getElementById(prefix + '-output-text')?.textContent || '';
  const type = getSheetReportType(prefix);
  const date = new Date().toLocaleDateString('en-US');
  const reportId = _reportContextIds[prefix] || createUnsuspendRequestId();
  const requestId = createRequestId('sheet');
  const jiraRequestId = _jiraRequestByReport[createRequestContextKey(reportId, prefix, '')] || '';

  const cleanedReason = cleanSheetReason(reportText);

  const listener = (e) => {
    if (e.source !== window || !isAllowedWebAppOrigin(e.origin) ||
        !validateExtensionResult(e.data) ||
        (e.data.type !== 'REPORT_GENERATOR_LOG_SHEET_RESULT' && e.data.type !== 'REPORT_GENERATOR_ERROR') ||
        !matchesRequest(requestId, e.data.requestId)) return;
    if (e.data && e.data.type === 'REPORT_GENERATOR_ERROR') {
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      resetBtn(btn);
      showToast('Extension error: ' + describeExtensionError(e.data.code), 'error', { durationMs: 6000 });
      return;
    }
    if (e.data && e.data.type === 'REPORT_GENERATOR_LOG_SHEET_RESULT') {
      window.removeEventListener('message', listener);
      clearTimeout(timeout);
      resetBtn(btn);
      if (e.data.success) {
        if (e.data.cellUrl) {
          showToastLink('Logged to Sheet ✓ ', 'View row', e.data.cellUrl, 'success', 8000);
        } else if (e.data.unverified) {
          showToast('Sent to Sheet (delivery unverified — open the sheet to confirm)', 'warning', { durationMs: 8000 });
        } else {
          showToast('Logged to Sheet ✓', 'success');
        }
      } else {
        showToast('Sheet logging failed' + (e.data.error ? ' — ' + e.data.error : ''), 'error', { durationMs: 5000 });
      }
    }
  };
  window.addEventListener('message', listener);
  const timeout = setTimeout(() => window.removeEventListener('message', listener), 15000);

  setBtnPending(btn, 'Logging…', 15000);
  window.postMessage({
    type: 'REPORT_GENERATOR_LOG_SHEET',
    date,
    zdLink,
    domainEmail: account,
    reportType: type,
    reason: cleanedReason,
    jiraLink: document.getElementById(prefix + '-jira-link')?.href || '',
    sheetId: sheetConfig.sheetId,
    appsScriptUrl: sheetConfig.appsScriptUrl,
    panel: prefix,
    reportId,
    jiraRequestId,
    requestId,
  }, '*');

  showToast('Logging to Sheet…');
}

function queuePasswordChecks(prefix = 'abusesuspend', force) {
  const accounts = prefix === 'ipspike'
    ? buildPasswordCheckAccounts(v('ipspike-account'), v('ipspike-other-blocked'), v('ipspike-other-blocked-detail'), 'ipspike')
    : buildPasswordCheckAccounts(
        v('abusesuspend-account'),
        v('abusesuspend-other-blocked'),
        v('abusesuspend-other-blocked-detail')
      );
  if (!accounts.length) {
    // Auto triggers stay silent for domain-only accounts, but an explicit
    // Auto-check click keeps its legacy behaviour (searches what was typed).
    if (force) checkPasswordChange(prefix);
    return;
  }
  const key = accounts.join(',').toLowerCase();
  if (!force && key === _pwdCheckKeys[prefix]) return;
  _pwdCheckKeys[prefix] = key;
  _pwdCheckPills[prefix] = {};
  accounts.forEach(account => {
    _pwdCheckPills[prefix][account] = { state: 'pending' };
  });
  accounts.forEach(account => {
    if (!isPasswordCheckPending(account)) checkPasswordChange(prefix, account, true);
  });
  const resultsPanel = document.getElementById(prefix + '-partner-results');
  if (resultsPanel) resultsPanel.style.display = 'flex';
  renderPasswordCheckPills(prefix);
}

function cancelPasswordChecks(prefix) {
  _pendingPartnerRequests.forEach((entry, requestId) => {
    if (entry.prefix === prefix) {
      clearTimeout(entry.timer);
      _pendingPartnerRequests.delete(requestId);
    }
  });
  delete _pwdCheckKeys[prefix];
}

function isPasswordCheckPending(account) {
  return Array.from(_pendingPartnerRequests.values()).some(entry => entry.account === account);
}

function handlePartnerPanelResult(entry, result) {
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  setPartnerPanelResult(entry.prefix, entry.account, result, entry.queued);
}

function resetPasswordCheckButton(prefix) {
  const btn = document.querySelector('[data-action="check-password"][data-panel="' + prefix + '"]');
  if (!btn) return;
  btn.disabled = false;
  btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Auto-check';
}

function checkPasswordChange(prefix, accountOverride, queued) {
  const account = accountOverride || document.getElementById(prefix + '-account')?.value.trim() || '';
  if (!account) {
    showToast('Please enter an account first.', 'warning');
    return;
  }

  const btn = document.querySelector('[data-action="check-password"][data-panel="' + prefix + '"]');
  const requestId = createUnsuspendRequestId();
  registerPendingRequest(_pendingPartnerRequests, requestId, { prefix, account, queued: !!queued });
  const stored = _pendingPartnerRequests.get(requestId);
  stored.timer = setTimeout(() => {
    const timedOut = consumePendingRequest(_pendingPartnerRequests, requestId);
    if (!timedOut) return;
    handlePartnerPanelResult(timedOut, { success: false, error: 'Partner Panel check timed out', account });
  }, PWD_CHECK_TIMEOUT_MS);
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin 0.8s linear infinite"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Checking…';
  }

  window.postMessage({
    type: 'REPORT_GENERATOR_PARTNER_PANEL_LOOKUP',
    account: account,
    requestId: requestId,
  }, '*');

  if (!queued) showToast('Opening Partner Panel to check password change…', 'info');
}

function setPartnerPanelResult(prefix, account, result, queued) {
  const select = document.getElementById(prefix + '-pwd-changed');
  const resultsPanel = document.getElementById(prefix + '-partner-results');
  const suspDateEl = document.getElementById(prefix + '-suspension-date');
  const pwdDateEl = document.getElementById(prefix + '-pwd-changed-date');
  // Queued Abuse Suspension checks report per mailbox; only the main
  // account's result may touch the dropdown, dates, assurance, and toasts.
  const queuedAccount = queued ? account : null;
  const pillAccount = queued ? account : null;
  const resultAccount = (result && result.account) || queuedAccount || '';
  const mainAccount = document.getElementById(prefix + '-account')?.value.trim() || '';
  const isMain = !queuedAccount || !resultAccount || resultAccount.toLowerCase() === mainAccount.toLowerCase();

  const stillPending = Array.from(_pendingPartnerRequests.values()).some(entry => entry.prefix === prefix);
  if (!stillPending) resetPasswordCheckButton(prefix);

  if (!result.success) {
    if (pillAccount) updatePasswordCheckPill(prefix, pillAccount, result);
    if (isMain) showToast('Partner Panel check failed: ' + (result.error || 'Unknown error'), 'error');
    return;
  }

  if (isMain && select) {
    select.value = result.passwordChanged ? 'Yes' : 'No';
  }

  if (prefix === 'abusesuspend' && isMain) {
    const pwdBtn = document.querySelector('[data-value="Password changed"][data-panel="abusesuspend"]');
    if (pwdBtn) {
      if (result.passwordChanged) {
        pwdBtn.style.display = '';
        if (!pwdBtn.classList.contains('active')) toggleAssurance(pwdBtn, prefix);
      } else {
        pwdBtn.style.display = 'none';
        if (pwdBtn.classList.contains('active')) toggleAssurance(pwdBtn, prefix);
      }
    }
  }

  if (resultsPanel) {
    resultsPanel.style.display = 'flex';
    if (isMain) {
      if (suspDateEl) suspDateEl.textContent = result.suspensionDate || 'N/A';
      if (pwdDateEl) pwdDateEl.textContent = result.lastPasswordResetDate || 'N/A';
      setValueFade(suspDateEl);
      setValueFade(pwdDateEl);
    }
  }

  if (pillAccount) {
    updatePasswordCheckPill(prefix, resultAccount || pillAccount, result);
    if (resultsPanel) resultsPanel.style.display = 'flex';
  }

  if (isMain) {
    const msg = result.passwordChanged
      ? 'Password WAS changed after suspension'
      : 'Password was NOT changed after suspension';
    showToast(msg, result.passwordChanged ? 'success' : 'warning');
  }
}

function updatePasswordCheckPill(prefix, account, result) {
  if (!prefix || !account) return;
  if (!_pwdCheckPills[prefix]) _pwdCheckPills[prefix] = {};
  _pwdCheckPills[prefix][account] = {
    state: classifyPasswordCheckPill(result),
    twoFa: classifyTwoFactorPill(result),
    resetDate: result && result.lastPasswordResetDate ? result.lastPasswordResetDate : '',
    error: result && result.error ? result.error : '',
  };
  renderPasswordCheckPills(prefix);
}

function renderPasswordCheckPills(prefix) {
  const wrap = document.getElementById(prefix + '-pwd-check-pills');
  if (!wrap) return;
  wrap.innerHTML = '';
  Object.keys(_pwdCheckPills[prefix] || {}).forEach(account => {
    const pill = _pwdCheckPills[prefix][account];
    const row = document.createElement('div');
    row.className = 'pwd-check-row';
    const acctEl = document.createElement('span');
    acctEl.className = 'pwd-check-acct';
    acctEl.textContent = account;
    row.appendChild(acctEl);
    const addStat = (dotClass, text, title) => {
      const stat = document.createElement('span');
      stat.className = 'pwd-check-stat' + (dotClass === 'neu' ? '' : ' ' + dotClass);
      stat.title = title;
      const dot = document.createElement('span');
      dot.className = 'pwd-check-dot ' + dotClass;
      const label = document.createElement('span');
      label.textContent = text;
      stat.appendChild(dot);
      stat.appendChild(label);
      row.appendChild(stat);
    };
    if (pill.state === 'changed') {
      addStat('ok', 'Password changed', 'Password changed' + (pill.resetDate ? ' (reset ' + pill.resetDate + ')' : ''));
    } else if (pill.state === 'not-changed') {
      addStat('bad', 'Not changed', 'Password not changed after suspension');
    } else if (pill.state === 'failed') {
      addStat('bad', 'Check failed', 'Check failed' + (pill.error ? ' \u2014 ' + pill.error : ''));
    } else {
      addStat('neu', 'Checking\u2026', 'Checking password change\u2026');
    }
    if (prefix === 'ipspike') {
      const twoFaState = pill.twoFa || (pill.state === 'pending' ? 'pending' : 'unknown');
      if (twoFaState === 'enabled') {
        addStat('ok', '2FA on', '2FA enabled \u2014 ' + account);
      } else if (twoFaState === 'disabled') {
        addStat('bad', '2FA missing', '2FA not enabled \u2014 ' + account);
      } else if (twoFaState === 'pending') {
        addStat('neu', '2FA checking\u2026', 'Checking 2FA\u2026 \u2014 ' + account);
      } else {
        addStat('bad', '2FA missing', '2FA not found \u2014 ' + account);
      }
    }
    if (pill.state === 'changed' && pill.resetDate) {
      const when = document.createElement('span');
      when.className = 'pwd-check-when';
      when.textContent = pill.resetDate;
      row.appendChild(when);
    }
    wrap.appendChild(row);
  });
}

// ── Extension Modal ───────────────────────────────────────
(function () {
  const openBtn  = document.getElementById('ext-download-btn');
  const modal    = document.getElementById('ext-modal');
  const closeBtn = document.getElementById('ext-modal-close');
  if (!openBtn || !modal || !closeBtn) return;

  function openModal() {
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn.focus();
  }

  function closeModal() {
    modal.hidden = true;
    document.body.style.overflow = '';
    openBtn.focus();
  }

  openBtn.addEventListener('click', openModal);
  closeBtn.addEventListener('click', closeModal);

  // Close on overlay backdrop click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  // Close on Escape key + Tab focus trap while open
  document.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    const focusables = Array.from(modal.querySelectorAll('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'))
      .filter(el => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();
